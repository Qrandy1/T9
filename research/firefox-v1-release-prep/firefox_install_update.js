#!/usr/bin/env node
'use strict';
// Targeted real Firefox temporary install/update/restart checks. No AMO,
// signing bypass, account, personal profile, or external test endpoint.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const net=require('node:net');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createHash,randomUUID}=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');
const {PACKAGE_FILES}=require('../../scripts/check_release_package');
const ID='ru-t9@dev.local';
const MIN='153.9.0';
const EXPECT_OLD='51ba3cee303b5c7677437756e398240f9357b97ca7ce352d1168dfacd229e18c';
const hash=x=>createHash('sha256').update(x).digest('hex');
async function inventory(dir){
  const files={};
  async function walk(rel=''){
    for(const e of await fs.readdir(path.join(dir,rel),{withFileTypes:true})){
      const name=path.posix.join(rel,e.name);
      assert(!e.isSymbolicLink(),'symlink in package');
      if(e.isDirectory()){assert(['data','icons'].includes(name),'unexpected directory');await walk(name);}
      else{assert(e.isFile()&&PACKAGE_FILES.includes(name),'unexpected package entry');const bytes=await fs.readFile(path.join(dir,name));files[name]={sha256:hash(bytes),bytes:bytes.length};}
    }
  } await walk();
  assert.deepEqual(Object.keys(files).sort(),[...PACKAGE_FILES].sort());
  return {files,inventorySha256:hash(Object.entries(files).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([name,value])=>`${value.sha256}  ${name}\n`).join(''))};
}
async function until(fn,label,timeout=45000){const limit=Date.now()+timeout;let last;while(Date.now()<limit){try{const r=await fn();if(r)return r;}catch(e){last=e.message;}await wait(150);}throw Error('Timed out: '+label+(last?' ('+last+')':''));}
async function listen(s){s.listen(0,'127.0.0.1');await once(s,'listening');return s.address().port;}
async function freePort(){const s=net.createServer();const p=await listen(s);await new Promise(r=>s.close(r));return p;}
class Marionette {
  constructor(socket){this.socket=socket;this.seq=0;this.pending=new Map();let buf=Buffer.alloc(0);socket.on('data',d=>{buf=Buffer.concat([buf,d]);while(buf.length){const k=buf.indexOf(58);if(k<0)return;const n=Number(buf.subarray(0,k).toString());if(!Number.isSafeInteger(n)||n<0||n>20_000_000)throw Error('Marionette message length');if(buf.length<k+1+n)return;const r=JSON.parse(buf.subarray(k+1,k+1+n));buf=buf.subarray(k+1+n);if(Array.isArray(r)&&this.pending.has(r[1])){const {resolve,reject,timer}=this.pending.get(r[1]);this.pending.delete(r[1]);clearTimeout(timer);r[2]?reject(Error('Marionette '+r[2].error+': '+r[2].message)):resolve(r[3]);}}});}
  send(method,params={}){return new Promise((resolve,reject)=>{const id=++this.seq,encoded=JSON.stringify([0,id,method,params]);const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('Marionette timeout '+method));},60000);this.pending.set(id,{resolve,reject,timer});this.socket.write(Buffer.byteLength(encoded)+':'+encoded);});}
  async chrome(fn,args=[]){return (await this.send('WebDriver:ExecuteScript',{script:`return (${fn.toString()})(...arguments);`,args,newSandbox:true})).value;}
}
class BiDi {
  constructor(ws){this.ws=ws;this.seq=0;this.pending=new Map();ws.addEventListener('message',({data})=>{const r=JSON.parse(data);if(r.id&&this.pending.has(r.id)){const {resolve,reject,timer}=this.pending.get(r.id);this.pending.delete(r.id);clearTimeout(timer);r.type==='success'?resolve(r.result):reject(new Error('BiDi '+r.error+': '+r.message));}});}
  send(method,params={}){return new Promise((resolve,reject)=>{const id=++this.seq;const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('BiDi timeout '+method));},60000);this.pending.set(id,{resolve,reject,timer});this.ws.send(JSON.stringify({id,method,params}));});}
}
async function launch(exe,profile,uuid,proxyPort){
  let child,sock,ws,mar,bidi;const port=await freePort(),marPort=await freePort();
  await fs.mkdir(path.join(profile,'downloads'),{recursive:true});
  // Deny HTTP/HTTPS proxy excludes all external test requests. This is not an
  // OS firewall or a new C2 egress claim.
  const prefs={'marionette.port':marPort,'extensions.webextensions.uuids':JSON.stringify({[ID]:uuid}),'network.proxy.type':1,'network.proxy.http':'127.0.0.1','network.proxy.http_port':proxyPort,'network.proxy.ssl':'127.0.0.1','network.proxy.ssl_port':proxyPort,'network.proxy.no_proxies_on':'','network.proxy.allow_hijacking_localhost':true,'network.trr.mode':5,'network.http.http3.enable':false,'network.prefetch-next':false,'network.dns.disablePrefetch':true,'network.http.speculative-parallel-limit':0,'app.update.enabled':false,'browser.safebrowsing.downloads.enabled':false,'browser.safebrowsing.malware.enabled':false,'browser.safebrowsing.phishing.enabled':false,'datareporting.healthreport.uploadEnabled':false,'toolkit.telemetry.enabled':false,'browser.newtabpage.enabled':false,'browser.startup.homepage':'about:blank','browser.startup.page':0,'browser.download.folderList':2,'browser.download.dir':path.join(profile,'downloads'),'browser.download.useDownloadDir':true,'browser.helperApps.neverAsk.saveToDisk':'application/json,application/octet-stream','browser.download.alwaysOpenPanel':false};
  await fs.writeFile(path.join(profile,'user.js'),Object.entries(prefs).map(([k,v])=>`user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
  async function cleanup(){ws?.close();sock?.destroy();if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([once(child,'exit').catch(()=>{}),wait(6000)]);if(child.exitCode===null)child.kill('SIGKILL');}}
  try{
    child=spawn(path.resolve(exe),['--headless','--marionette','--profile',profile,`--remote-debugging-port=${port}`,'about:blank'],{env:{...process.env,MOZ_REMOTE_ALLOW_SYSTEM_ACCESS:'1'},stdio:['ignore','ignore','pipe']});
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Firefox no listener')),30000);let stderr='';child.stderr.on('data',d=>{stderr=(stderr+String(d)).slice(-8192);if(stderr.includes('WebDriver BiDi listening')){clearTimeout(timer);resolve();}});child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',(c,s)=>{clearTimeout(timer);reject(Error('Firefox exited '+c+' '+s));});});
    sock=await until(async()=>{const s=net.connect(marPort,'127.0.0.1');try{await once(s,'connect');return s;}catch{s.destroy();return null;}},'Marionette listener',10000);
    mar=new Marionette(sock);const sess=await mar.send('WebDriver:NewSession',{webSocketUrl:true});
    const wsURL=new URL(sess.capabilities.webSocketUrl);assert.equal(wsURL.hostname,'127.0.0.1');
    ws=new WebSocket(wsURL);await once(ws,'open');bidi=new BiDi(ws);await mar.send('Marionette:SetContext',{value:'chrome'});
    const manager=async()=>await mar.chrome(async id=>{const {AddonManager}=ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');const addon=await AddonManager.getAddonByID(id);return addon?{id:addon.id,version:addon.version,isActive:addon.isActive,temporarilyInstalled:addon.temporarilyInstalled}:null;},[ID]);
    async function install(dir,version){assert.equal((await bidi.send('webExtension.install',{extensionData:{type:'path',path:dir}})).extension,ID);const a=await until(async()=>{const a=await manager();return a?.isActive&&a.version===version?a:null;},'active AddonManager version '+version);assert.equal(a.id,ID);assert.equal(a.temporarilyInstalled,true);return a;}
    async function options(){const url='moz-extension://'+uuid+'/options.html';await mar.chrome(u=>{const w=Services.wm.getMostRecentWindow('navigator:browser');const tab=w.gBrowser.addTab(u,{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});w.gBrowser.selectedTab=tab;return true;},[url]);const context=await until(async()=>{const t=await bidi.send('browsingContext.getTree',{maxDepth:1});return t.contexts.filter(c=>c.url===url).at(-1)?.context;},'extension options context');
      async function evaluate(fn,arg){const expression=`(async()=>JSON.stringify({value:await ((${fn.toString()})(${JSON.stringify(arg)??'undefined'}))}))()`;const r=await bidi.send('script.evaluate',{expression,target:{context},awaitPromise:true});if(r.type!=='success')throw Error('options script failed: '+r.exceptionDetails?.text);return JSON.parse(r.result.value).value;}
      await until(()=>evaluate(()=>typeof browser==='object'&&!!document.querySelector('#word-storage-status')),'actual options loaded');
      return {evaluate,close:()=>bidi.send('browsingContext.close',{context})};
    }
    async function stop(){try{await mar.chrome(()=>{Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);return true;});}catch{}if(child.exitCode===null)await Promise.race([once(child,'exit').catch(()=>{}),wait(15000)]);const graceful=child.exitCode!==null;await cleanup();assert(graceful,'Firefox graceful exit');}
    return {version:sess.capabilities.browserVersion,buildID:sess.capabilities['moz:buildID'],manager,install,options,stop,cleanup};
  }catch(e){await cleanup();throw e;}
}
async function state(page,version,expectedWord=false){
  let observed;
  const actual=await until(()=>page.evaluate(async()=>{const policy=await browser.runtime.sendMessage({type:'T9_WORD_STORAGE_POLICY'});const storage=await browser.storage.local.get(['storeOriginalWords','uiStyleVersion','userDict']);const checkbox=document.getElementById('opt-store-original-words');const status=document.getElementById('word-storage-status');return {id:browser.runtime.id,version:browser.runtime.getManifest().version,min:browser.runtime.getManifest().browser_specific_settings.gecko.strict_min_version,policy:policy?.ok?policy.storeOriginalWords:null,stored:storage.storeOriginalWords??null,effectiveStored:storage.storeOriginalWords!==false,style:storage.uiStyleVersion??null,wordPresent:!!storage.userDict?.tndsyntheticupdate,checkbox:checkbox?.checked,confirmed:!checkbox.disabled&&status.textContent.startsWith('Подтверждено'),badge:document.querySelector('.badge')?.textContent};}).then(x=>{observed=x;return x.confirmed&&x.policy===x.effectiveStored&&x.style===2?x:null;}),'confirmed migration/profile policy').catch(e=>{throw Error(e.message+' observed='+JSON.stringify(observed));});
  assert.equal(actual.id,ID);assert.equal(actual.version,version);assert.equal(actual.wordPresent,expectedWord);assert.equal(actual.checkbox,actual.policy);if(expectedWord)assert.equal(actual.stored,false,'explicit opt-out persisted');
  if(version==='1.0.0'){assert.equal(actual.badge,'v1.0.0');assert.equal(actual.min,MIN);}
  const stats=await page.evaluate(async()=>{const s=await browser.runtime.sendMessage({type:'T9_STATS',waitSymSpell:true});return {ok:s?.ok===true,totalWords:s?.totalWords,userDictCount:s?.userDictCount};});assert(stats.ok&&stats.totalWords>0&&(!expectedWord||stats.userDictCount>=1));
  return {...actual,stats};
}
async function seedOptions(page){
  // Genuine options handlers through DOM automation, not injected storage
  // values. Synthetic form operations are intentionally identified as such.
  await page.evaluate(()=>document.querySelector('[data-tab="dictionaries"]').click());
  await page.evaluate(()=>{const e=document.getElementById('input-add-word');const f=document.getElementById('add-word-form');e.value='tndsyntheticupdate';e.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();});
  await until(()=>page.evaluate(async()=>!!(await browser.storage.local.get('userDict')).userDict?.tndsyntheticupdate),'manual word readback');
  await page.evaluate(()=>document.querySelector('[data-tab="privacy"]').click());
  await page.evaluate(()=>{const e=document.getElementById('opt-store-original-words');assertCheckbox(e);function assertCheckbox(el){if(!el.checked||el.disabled)throw Error('retention checkbox not active and true');el.click();}});
  await until(()=>page.evaluate(async()=>{const p=await browser.runtime.sendMessage({type:'T9_WORD_STORAGE_POLICY'});const s=await browser.storage.local.get('storeOriginalWords');const e=document.getElementById('opt-store-original-words');return p?.ok&&p.storeOriginalWords===false&&s.storeOriginalWords===false&&!e.checked&&!e.disabled;}),'opt-out active and stored');
}
async function exportVersion(page,profile){
  await page.evaluate(()=>document.querySelector('[data-tab="data"]').click());
  await page.evaluate(()=>document.getElementById('btn-export-json').click());
  assert(await page.evaluate(()=>document.getElementById('backup-feedback').textContent.includes('Нажмите ещё раз')),'privacy export warning');
  await page.evaluate(()=>document.getElementById('btn-export-json').click());
  const dir=path.join(profile,'downloads');const name=await until(async()=>{const names=await fs.readdir(dir);return names.find(n=>/^t9-backup-.*\.json$/.test(n)&&!names.some(x=>x.endsWith('.part')));},'actual backup download',20000);
  const bytes=await fs.readFile(path.join(dir,name));const data=JSON.parse(bytes);assert.equal(data.appVersion,'1.0.0');return {bytes:bytes.length,appVersion:data.appVersion};
}
async function testVersion(exe,expected,{oldBuild,newBuild,tmp,proxyPort}){
  const out={expected,rows:[]};let b;
  const clean=path.join(tmp,'clean'),upgrade=path.join(tmp,'upgrade'),uuidClean=randomUUID(),uuidUpgrade=randomUUID();
  try{
    b=await launch(exe,clean,uuidClean,proxyPort);out.browser=b.version;out.buildID=b.buildID;assert.equal(b.version,expected);
    assert.equal(await b.manager(),null);const add=await b.install(newBuild,'1.0.0');let page=await b.options();const fresh=await state(page,'1.0.0');assert.equal(fresh.policy,true);out.rows.push({name:'fresh-install',status:'PASS',add,state:fresh});await b.stop();b=null;
    b=await launch(exe,upgrade,uuidUpgrade,proxyPort);assert.equal(b.version,expected);assert.equal(await b.manager(),null);const old=await b.install(oldBuild,'0.9.9');page=await b.options();await state(page,'0.9.9');await seedOptions(page);const seeded=await state(page,'0.9.9',true);assert.equal(seeded.policy,false);out.rows.push({name:'old-install-manual-opt-out',status:'PASS',add:old,state:seeded,inputMethod:'genuine options DOM form/requestSubmit and checkbox click; readback'});
    await page.close();
    const updated=await b.install(newBuild,'1.0.0');page=await b.options();const next=await state(page,'1.0.0',true);assert.equal(next.policy,false);const backup=await exportVersion(page,upgrade);out.rows.push({name:'same-id-upgrade',status:'PASS',sameProfile:true,previousVersion:old.version,add:updated,state:next,backup});await b.stop();b=null;
    b=await launch(exe,upgrade,uuidUpgrade,proxyPort);assert.equal(await b.manager(),null,'temporary addon absent after actual quit');const restarted=await b.install(newBuild,'1.0.0');page=await b.options();const retained=await state(page,'1.0.0',true);assert.equal(retained.policy,false);out.rows.push({name:'actual-quit-reinstall-same-profile',status:'PASS',temporaryAbsentBeforeReinstall:true,add:restarted,state:retained});await b.stop();b=null;
  }catch(e){out.rows.push({name:'failed-step',status:'FAIL',reason:String(e.message).slice(0,200)});}
  finally{if(b)await b.cleanup();}
  return {...out,pass:out.rows.length===4&&out.rows.every(r=>r.status==='PASS')};
}
async function main(){
  const [oldInput,newInput,exe,expected,resultPath]=process.argv.slice(2);
  assert(oldInput&&newInput&&exe&&expected&&resultPath,'usage: node firefox_install_update.js oldDist newDist officialBrowser expectedBrowserVersion output.json');
  const oldDir=path.resolve(oldInput),newDir=path.resolve(newInput);const oldInventory=await inventory(oldDir),newInventory=await inventory(newDir);assert.equal(oldInventory.inventorySha256,EXPECT_OLD,'old build prior exact verified candidate');
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'t9-amo-install-update-'));
  const proxy=http.createServer((req,res)=>{req.resume();res.writeHead(403,{'Connection':'close'});res.end('denied');});
  proxy.on('connect',(_req,socket)=>socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'));
  try{
    const proxyPort=await listen(proxy);const candidate=path.join(tmp,'candidate');await fs.cp(newDir,candidate,{recursive:true});
    const manifestFile=path.join(candidate,'manifest.json'),manifest=JSON.parse(await fs.readFile(manifestFile,'utf8'));assert.equal(manifest.browser_specific_settings.gecko.id,ID);assert.equal(manifest.version,'1.0.0');
    // Candidate minimum is the only test-only manifest change, not persisted in production by this script.
    manifest.browser_specific_settings.gecko.strict_min_version=MIN;await fs.writeFile(manifestFile,JSON.stringify(manifest,null,2)+'\n');
    const testedInventory=await inventory(candidate);const changes=PACKAGE_FILES.filter(f=>newInventory.files[f].sha256!==testedInventory.files[f].sha256);
    assert.deepEqual(changes,['manifest.json']);
    const result=await testVersion(exe,expected,{oldBuild:oldDir,newBuild:candidate,tmp,proxyPort});
    assert.deepEqual(await inventory(oldDir),oldInventory);assert.deepEqual(await inventory(newDir),newInventory);assert.deepEqual(await inventory(candidate),testedInventory);
    const report={oldInventorySha256:oldInventory.inventorySha256,versionOnlyInventorySha256:newInventory.inventorySha256,testedInventorySha256:testedInventory.inventorySha256,testedManifestSha256:testedInventory.files['manifest.json'].sha256,testedMin:MIN,manifestOnlyTestChange:changes,inputPackagesUnchanged:true,temporaryAddonNotSigned:true,...result};
    await fs.writeFile(resultPath,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify(report));process.exitCode=result.pass?0:1;
  }finally{await new Promise(r=>proxy.close(r));await fs.rm(tmp,{recursive:true,force:true});}
}
main().catch(e=>{console.error(String(e.message));process.exitCode=2;});
