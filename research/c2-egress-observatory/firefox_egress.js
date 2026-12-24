#!/usr/bin/env node
'use strict';
// Actual stock Firefox + native BiDi/Marionette, independent parent HTTP-channel observer,
// and the shared deny-and-observe loopback proxy. No account or real-user profile.
// Privileged browser automation used only in this isolated disposable profile; baseline
// extension files are never patched. Controls use separately instrumented temp copies.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const http = require('node:http');
const {once} = require('node:events');
const {spawn} = require('node:child_process');
const {createHash,randomUUID} = require('node:crypto');
const {setTimeout: wait} = require('node:timers/promises');
const {startObserver} = require('./observer');
const {configureFixture,runScenarios} = require('../c2-network-acceptance/scenarios');
const {configureFinalSensitiveFixture,runFinalSensitiveProbe} = require('./final_sensitive_probe');
const {runBaselineScenarios} = require('./differential');
const {correlateFirefox} = require('./firefox_correlation');
const ROOT=path.resolve(__dirname,'../..');
const ADDON='ru-t9@dev.local';
const LOOPBACK=new Set(['127.0.0.1','127.0.0.2','localhost','[::1]','::1']);
const KEY={Backspace:'\uE003',Tab:'\uE004',Enter:'\uE007',Shift:'\uE008',Control:'\uE009',Alt:'\uE00A',Escape:'\uE00C',Space:' ',End:'\uE010',Home:'\uE011',ArrowLeft:'\uE012',ArrowUp:'\uE013',ArrowRight:'\uE014',ArrowDown:'\uE015',Delete:'\uE017',Meta:'\uE03D'};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function openPort(){const s=net.createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;}
async function until(fn,label,timeout=30000){const deadline=Date.now()+timeout;while(Date.now()<deadline){const result=await fn();if(result)return result;await wait(100);}throw Error('Timed out: '+label);}
async function fileInventory(dir,relative=''){const rows={};for(const entry of (await fs.readdir(path.join(dir,relative),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const rel=path.join(relative,entry.name);if(entry.isDirectory())Object.assign(rows,await fileInventory(dir,rel));else if(entry.isFile()){const b=await fs.readFile(path.join(dir,rel));rows[rel]={bytes:b.length,sha256:sha(b)};}else throw Error('unexpected package entry type');}return rows;}
class BiDi {
  constructor(ws){this.ws=ws;this.seq=0;this.pending=new Map();this.listeners=[];ws.addEventListener('message',({data})=>{const r=JSON.parse(data);if(r.id&&this.pending.has(r.id)){const {resolve,reject,timer}=this.pending.get(r.id);this.pending.delete(r.id);clearTimeout(timer);r.type==='success'?resolve(r.result):reject(new Error('BiDi '+r.error+': '+r.message));}else if(r.type==='event'){for(const cb of this.listeners)cb(r.method,r.params);}});}
  send(method,params={}){return new Promise((resolve,reject)=>{const id=++this.seq;const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('BiDi timeout '+method));},40000);this.pending.set(id,{resolve,reject,timer});this.ws.send(JSON.stringify({id,method,params}));});}
}
class Marionette {
  constructor(socket){this.socket=socket;this.seq=0;this.pending=new Map();let buf=Buffer.alloc(0);socket.on('data',d=>{buf=Buffer.concat([buf,d]);while(buf.length){const k=buf.indexOf(58);if(k<0)return;const n=Number(buf.subarray(0,k).toString());if(!Number.isSafeInteger(n)||n<0||n>20_000_000)throw Error('Marionette message length');if(buf.length<k+1+n)return;const r=JSON.parse(buf.subarray(k+1,k+1+n));buf=buf.subarray(k+1+n);if(Array.isArray(r)&&this.pending.has(r[1])){const {resolve,reject,timer}=this.pending.get(r[1]);this.pending.delete(r[1]);clearTimeout(timer);r[2]?reject(Error('Marionette '+r[2].error+': '+r[2].message)):resolve(r[3]);}}});}
  send(method,params={}){return new Promise((resolve,reject)=>{const id=++this.seq,encoded=JSON.stringify([0,id,method,params]);const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('Marionette timeout '+method));},40000);this.pending.set(id,{resolve,reject,timer});this.socket.write(Buffer.byteLength(encoded)+':'+encoded);});}
  async chrome(fn,args=[]){const result=await this.send('WebDriver:ExecuteScript',{script:`return (${fn.toString()})(...arguments);`,args,newSandbox:true});return result.value;}
}
function deepFind(sel){const p='#ru-t9-extension-host ';if(sel.startsWith(p))return document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector(sel.slice(p.length))||null;return document.querySelector(sel);}
class Page {
  constructor(browser,context){this.browser=browser;this.context=context;this.keyboard={type:(text,opts)=>this.type(text,opts),press:key=>this.press(key)};}
  async evalExpression(expression){const r=await this.browser.bidi.send('script.evaluate',{expression:`(async()=>JSON.stringify({value:await (${expression})}))()`,target:{context:this.context},awaitPromise:true});if(r.type!=='success')throw Error('page evaluate exception: '+r.exceptionDetails?.text);return JSON.parse(r.result.value).value;}
  async evaluate(fn,arg){return this.evalExpression(`(${fn.toString()})(${JSON.stringify(arg)??'undefined'})`);}
  async goto(url){const u=new URL(url);if(u.protocol!=='http:'||!LOOPBACK.has(u.hostname))throw Error('Only local synthetic fixtures may be navigated');await this.browser.bidi.send('browsingContext.navigate',{context:this.context,url,wait:'complete'});}
  async bringToFront(){if(this.browser.optionsPage===this){await this.browser.mar.chrome(function(u){const e=Services.wm.getEnumerator('navigator:browser');while(e.hasMoreElements()){const w=e.getNext();const t=Array.from(w.gBrowser.tabs).find(t=>t.linkedBrowser.currentURI.spec===u);if(t){w.gBrowser.selectedTab=t;w.focus();return true;}}return false;},['moz-extension://'+this.browser.uuid+'/options.html']);return;}await this.browser.bidi.send('browsingContext.activate',{context:this.context});}
  async click(sel){await until(()=>this.evaluate(s=>{const el=document.querySelector(s);return !!el&&el.getBoundingClientRect().width>0&&el.getBoundingClientRect().height>0;},sel),'click target');await this.evaluate(s=>document.querySelector(s).scrollIntoView({block:'center',inline:'center'}),sel);const r=await this.browser.bidi.send('script.evaluate',{expression:`(${deepFind.toString()})(${JSON.stringify(sel)})`,target:{context:this.context},awaitPromise:false});if(r.type!=='success'||!r.result?.sharedId)throw Error('No BiDi element reference');await this.browser.bidi.send('input.performActions',{context:this.context,actions:[{type:'pointer',id:'mouse',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',x:0,y:0,duration:0,origin:{type:'element',element:{sharedId:r.result.sharedId}}},{type:'pointerDown',button:0},{type:'pointerUp',button:0}]}]});}
  async type(text,{delay=0}={}){const actions=[];for(const value of text){actions.push({type:'keyDown',value},{type:'keyUp',value});if(delay>0)actions.push({type:'pause',duration:delay});}if(actions.length)await this.actions(actions);}
  async press(key){const parts=key.split('+').map(x=>KEY[x]??x);await this.actions([...parts.map(value=>({type:'keyDown',value})),...parts.slice().reverse().map(value=>({type:'keyUp',value}))]);}
  async actions(actions){await this.browser.bidi.send('input.performActions',{context:this.context,actions:[{type:'key',id:'keyboard',actions}]});}
  async close(){if(this.privateWindowId!=null){try{const p=await this.browser.extensionPage();await p.evaluate(async id=>browser.windows.remove(id),this.privateWindowId);}catch{await this.browser.bidi.send('browsingContext.close',{context:this.context}).catch(()=>{});}}else await this.browser.bidi.send('browsingContext.close',{context:this.context}).catch(()=>{});if(this.browser.optionsPage===this)this.browser.optionsPage=null;}
}
// Executed in real browser parent chrome via Marionette; channel principal evidence
// (not timing or host-name inference) and category only. Collect no raw URL/path/query/
// payload. Destination host/port transiently transferred to Node for private HMAC key.
function installNativeObserver(uuid,controlPaths){
  const w=Services.wm.getMostRecentWindow('navigator:browser');
  const state={rows:[],errorCount:0,overflow:0,phase:'startup',activity:{samples:[],callbacks:0,nonChannel:0,unsafeId:0,notYetAvailable:0,errorCount:0,overflow:0,installed:false},ids:new Map(),nextId:0};
  const origin='moz-extension://'+uuid;
  // nsIIdentChannel channelId is used only when representable without precision
  // loss, and mapped to local ordinals. Never store raw IDs or activity strings.
  const channelOrdinal=c=>{let id;try{id=c.channelId;}catch{return null;}if(typeof id==='number'&&!Number.isSafeInteger(id)||id===undefined||id===null)return null;const k=String(id);if(!state.ids.has(k))state.ids.set(k,++state.nextId);return state.ids.get(k);};
  const principal=p=>{
    if(!p)return 'null';
    try{if(p.addonPolicy?.id==='ru-t9@dev.local'||p.originNoSuffix===origin)return 't9-addon';}catch{}
    try{if(p.isSystemPrincipal)return 'system';}catch{}
    try{const u=p.URI;if(u&&(u.scheme==='http'||u.scheme==='https')&&['127.0.0.1','127.0.0.2','localhost','::1'].includes(u.host))return 'loopback-page';}catch{}
    return 'unknown-principal';
  };
  const sample=(c,kind,subtype)=>{
    let ch;try{ch=c.QueryInterface(Ci.nsIHttpChannel);}catch{state.activity.nonChannel++;return;}
    let ordinal;try{ordinal=channelOrdinal(ch);}catch{state.activity.unsafeId++;return;}
    if(ordinal===null){state.activity.unsafeId++;return;}
    let tuple;try{const i=ch.QueryInterface(Ci.nsIHttpChannelInternal);tuple={localAddress:i.localAddress,localPort:i.localPort,remoteAddress:i.remoteAddress,remotePort:i.remotePort};if(!tuple.localAddress||!tuple.remoteAddress||tuple.localPort<=0||tuple.remotePort<=0){state.activity.notYetAvailable++;return;}}catch{state.activity.notYetAvailable++;return;}
    if(state.activity.samples.length>=40000){state.activity.overflow++;return;}
    state.activity.samples.push({ordinal,kind,subtype,...tuple});
  };
  state.observer={observe(subject,topic){try{
    if(topic!=='http-on-modify-request'){sample(subject,topic,null);return;}
    const c=subject.QueryInterface(Ci.nsIHttpChannel), u=c.URI, l=c.loadInfo;
    if(state.rows.length>=20000){state.overflow++;return;}
    const loading=principal(l?.loadingPrincipal), trigger=principal(l?.triggeringPrincipal);
    const ps=[loading,trigger];
    const attribution=ps.includes('t9-addon')?'t9-extension':ps.includes('loopback-page')?'loopback-page':ps.includes('system')&&ps.every(x=>['system','null'].includes(x))?'browser-system-principal':'unknown';
    const host=u.host, port=u.port!==-1?u.port:u.scheme==='https'?443:80;
    const local=['127.0.0.1','127.0.0.2','localhost','::1'].includes(host);
    const pathname=local?String(u.pathQueryRef||'').split(/[?#]/,1)[0]:'';
    const match=local?controlPaths[pathname]||null:null;
    state.rows.push({ordinal:channelOrdinal(c),phase:state.phase,scheme:u.scheme,host,port,local,attribution,loadingPrincipal:loading,triggeringPrincipal:trigger,method:c.requestMethod,control:match});
  }catch{state.errorCount++;}}};
  // Mozilla DevTools uses the same parent-side activity distributor. Enable
  // endpoint discovery without ever looking at payload/headers/extraStringData.
  try{
    state.activityObserver={observeActivity(subject,type,subtype){state.activity.callbacks++;try{sample(subject,'activity-'+type,subtype);}catch{state.activity.errorCount++;}},observeConnectionActivity(){},QueryInterface:ChromeUtils.generateQI(['nsIHttpActivityObserver'])};
    state.distributor=Cc['@mozilla.org/network/http-activity-distributor;1'].getService(Ci.nsIHttpActivityDistributor);
    state.oldObserveProxyResponse=state.distributor.observeProxyResponse;
    state.distributor.addObserver(state.activityObserver);state.distributor.observeProxyResponse=true;state.activity.installed=true;
  }catch{state.activity.errorCount++;}
  w.__t9c2NativeNet=state;
  for(const topic of ['http-on-modify-request','http-on-examine-response','http-on-stop-request'])Services.obs.addObserver(state.observer,topic);
  return true;
}
function nativeObserverPhase(phase){const e=Services.wm.getEnumerator('navigator:browser');while(e.hasMoreElements()){const w=e.getNext();if(w.__t9c2NativeNet){w.__t9c2NativeNet.phase=phase;return true;}}return false;}
function stopNativeObserver(){const e=Services.wm.getEnumerator('navigator:browser');while(e.hasMoreElements()){const w=e.getNext();const s=w.__t9c2NativeNet;if(s){for(const topic of ['http-on-modify-request','http-on-examine-response','http-on-stop-request'])Services.obs.removeObserver(s.observer,topic);if(s.activity.installed){try{s.distributor.removeObserver(s.activityObserver);s.distributor.observeProxyResponse=s.oldObserveProxyResponse;}catch{s.activity.errorCount++;}}delete w.__t9c2NativeNet;return {rows:s.rows,errorCount:s.errorCount,overflow:s.overflow,activity:s.activity};}}return null;}
function protocolEvidence(o,rows,contexts,controlMap,phase){return (method,p)=>{
  if(method==='browsingContext.contextCreated'||method==='browsingContext.navigationStarted'){const context=p.context,url=p.url;if(typeof url==='string'){let kind='unknown';try{const u=new URL(url);kind=u.protocol==='moz-extension:'?'extension-page':LOOPBACK.has(u.hostname)?'loopback-page':['about:','chrome:'].includes(u.protocol)?'browser-page':'unknown-page';}catch{}contexts.set(context,kind);}return;}
  if(method==='browsingContext.contextDestroyed'){contexts.delete(p.context);return;}
  if(method!=='network.beforeRequestSent')return;
  try{const u=new URL(p.request.url);rows.push({phase:phase(),category:u.protocol==='moz-extension:'?'local-extension-resource':u.protocol==='http:'||u.protocol==='https:'?LOOPBACK.has(u.hostname)?'loopback':'external-destination-unattributed':'unknown-resource',attribution:contexts.get(p.context)||'unknown',contextPresent:!!p.context,method:p.request.method,control:controlMap[u.pathname]||null,destinationKey:o.keyForUrl(u.href)});}catch{rows.push({phase:phase(),category:'unknown-resource',attribution:'unknown',contextPresent:!!p.context});}
};}
function makePrefs(o,profile,uuid,marPort,bypass){return {
  'marionette.port':marPort,'extensions.webextensions.uuids':JSON.stringify({[ADDON]:uuid}),
  'network.proxy.type':1,'network.proxy.http':'127.0.0.1','network.proxy.http_port':o.proxyPort,'network.proxy.ssl':'127.0.0.1','network.proxy.ssl_port':o.proxyPort,
  'network.proxy.no_proxies_on':bypass||'','network.proxy.allow_hijacking_localhost':true,
  'network.trr.mode':5,'network.http.http3.enable':false,'network.prefetch-next':false,'network.dns.disablePrefetch':true,'network.http.speculative-parallel-limit':0,
  'app.update.enabled':false,'browser.safebrowsing.downloads.enabled':false,'browser.safebrowsing.malware.enabled':false,'browser.safebrowsing.phishing.enabled':false,
  'datareporting.healthreport.uploadEnabled':false,'toolkit.telemetry.enabled':false,'browser.newtabpage.enabled':false,'browser.startup.homepage':'about:blank','browser.startup.page':0,
  'browser.download.folderList':2,'browser.download.dir':path.join(profile,'downloads'),'browser.download.useDownloadDir':true,
  'browser.helperApps.neverAsk.saveToDisk':'application/json,application/octet-stream','browser.download.alwaysOpenPanel':false,
};}
async function launch({exe,profile,uuid,extensionDir,o,label,controlMap={},restart=false,previousRun=null,bypass=null}){
  let child,mar,ws,bidi,phase=label+'-startup',observerActive=false;const rows=[],contexts=new Map(),startupErrors=[];
  o.setPhase(phase);await fs.mkdir(profile,{recursive:true});await fs.mkdir(path.join(profile,'downloads'),{recursive:true});
  // User's actual profile is never read. Permit extension only in this disposable
  // profile's private windows, and prove that permission via the real browser API.
  if(!restart)await fs.writeFile(path.join(profile,'extension-preferences.json'),JSON.stringify({[ADDON]:{permissions:['internal:privateBrowsingAllowed'],origins:[],data_collection:[]}}));
  let port=await openPort(),marPort=await openPort();
  await fs.writeFile(path.join(profile,'user.js'),Object.entries(makePrefs(o,profile,uuid,marPort,bypass)).map(([k,v])=>`user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
  async function cleanup(){if(ws)ws.close();if(mar)mar.socket.destroy();if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([once(child,'exit').catch(()=>{}),wait(6000)]);if(child.exitCode===null)child.kill('SIGKILL');}}
  try{
    child=spawn(path.resolve(exe),['--headless','--marionette','--profile',profile,`--remote-debugging-port=${port}`,'about:blank'],{env:{...process.env,MOZ_REMOTE_ALLOW_SYSTEM_ACCESS:'1'},stdio:['ignore','ignore','pipe']});
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Firefox no Marionette listener')),25000);let stderr='';child.stderr.on('data',d=>{stderr=(stderr+String(d)).slice(-8192);if(stderr.includes('WebDriver BiDi listening')){clearTimeout(timer);resolve();}});child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',(c,s)=>{clearTimeout(timer);reject(Error('Firefox exited '+c+' '+s));});});
    const sock=await until(async()=>{const s=net.connect(marPort,'127.0.0.1');try{await once(s,'connect');return s;}catch{s.destroy();return null;}},'Marionette listener',10000);mar=new Marionette(sock);
    const session=await mar.send('WebDriver:NewSession',{webSocketUrl:true});
    const wsURL=new URL(session.capabilities.webSocketUrl);assert(LOOPBACK.has(wsURL.hostname),'local WebDriver socket only');
    ws=new WebSocket(wsURL);await once(ws,'open');bidi=new BiDi(ws);
    bidi.listeners.push(protocolEvidence(o,rows,contexts,controlMap,()=>phase));
    await bidi.send('session.subscribe',{events:['network.beforeRequestSent','browsingContext.contextCreated','browsingContext.contextDestroyed','browsingContext.navigationStarted']});
    const tree=await bidi.send('browsingContext.getTree',{maxDepth:2});for(const c of tree.contexts)contexts.set(c.context,'browser-page');
    await mar.send('Marionette:SetContext',{value:'chrome'});
    // Temporary add-ons are not persistent signed installations. Independently
    // prove absence immediately before our install, including same-profile restart.
    const addonAbsentBeforeInstall=await mar.chrome(async function(id){const {AddonManager}=ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');return (await AddonManager.getAddonByID(id))===null;},[ADDON]);assert(addonAbsentBeforeInstall===true,'actual pre-install AddonManager absence of T9');
    observerActive=await mar.chrome(installNativeObserver,[uuid,controlMap]);assert(observerActive,'native observer active');
    await nativePhase(label+'-installed');
    let extension=null, noExtensionProof=!extensionDir&&addonAbsentBeforeInstall;
    if(extensionDir){const installed=await bidi.send('webExtension.install',{extensionData:{type:'path',path:extensionDir}});extension=installed.extension;assert.equal(extension,ADDON);}
    async function nativePhase(name){phase=name;o.setPhase(name);if(observerActive)assert(await mar.chrome(nativeObserverPhase,[name]),'native observer phase');}
    const browser={bidi,mar,uuid,profile,version:session.capabilities.browserVersion,buildID:session.capabilities['moz:buildID'],processID:session.capabilities['moz:processID'],extension,noExtensionProof,addonAbsentBeforeInstall,optionsPage:null,restartProof:!!(restart&&previousRun?.gracefulExit&&previousRun.processID!==session.capabilities['moz:processID']),
      async phase(name){await nativePhase(name);},
      async extensionPage(){if(this.optionsPage)return this.optionsPage;const url='moz-extension://'+uuid+'/options.html';
        // BiDi refuses direct extension URL navigation. Browser-chrome automation
        // opens the actual packaged page with system principal, as browser UI would.
        await mar.chrome(function(u){const w=Services.wm.getMostRecentWindow('navigator:browser');const tab=w.gBrowser.addTab(u,{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});w.gBrowser.selectedTab=tab;return true;},[url]);
        const ctx=await until(async()=>{const t=await bidi.send('browsingContext.getTree',{maxDepth:1});return t.contexts.find(c=>c.url===url)?.context;},'genuine extension options');
        contexts.set(ctx,'extension-page');const p=new Page(this,ctx);await until(()=>p.evaluate(()=>typeof browser==='object'&&!!document.getElementById('btn-export-json')).catch(()=>false),'extension options loaded');this.optionsPage=p;return p;},
      async framePage(p,sel){const src=await p.evaluate(s=>document.querySelector(s)?.src,sel);const id=await until(async()=>{const t=await bidi.send('browsingContext.getTree',{root:p.context,maxDepth:1});return t.contexts[0]?.children?.find(c=>c.url===src)?.context;},'cross-origin child context');contexts.set(id,'loopback-page');const frame=new Page(this,id);frame.bringToFront=()=>p.bringToFront();frame.close=async()=>{};return frame;},
      async newPage({privateMode=false}={}){if(!privateMode){const r=await bidi.send('browsingContext.create',{type:'tab'});contexts.set(r.context,'loopback-page');return new Page(this,r.context);}
        if(!extension){const before=(await bidi.send('browsingContext.getTree',{maxDepth:1})).contexts.map(c=>c.context);const proof=await mar.chrome(function(){const w=Services.wm.getMostRecentWindow('navigator:browser');const p=w.OpenBrowserWindow({private:true});return !!p;});assert(proof,'private browser window requested');const id=await until(async()=>{const t=await bidi.send('browsingContext.getTree',{maxDepth:1});return t.contexts.find(c=>!before.includes(c.context))?.context;},'baseline private context');assert(await mar.chrome(function(){const w=Services.wm.getMostRecentWindow('navigator:browser');return ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs').PrivateBrowsingUtils.isWindowPrivate(w);}), 'actual baseline private window');const p=new Page(this,id);p.__privateProof={incognito:true,contextDistinct:true,cookieStoreId:'firefox-private'};contexts.set(id,'loopback-page');return p;}
        const opt=await this.extensionPage();assert(await opt.evaluate(()=>browser.extension.isAllowedIncognitoAccess()),'actual incognito permission');
        const before=(await bidi.send('browsingContext.getTree',{maxDepth:1})).contexts.map(c=>c.context);
        const proof=await opt.evaluate(async()=>{const w=await browser.windows.create({url:'about:blank',incognito:true});return {id:w.id,incognito:w.incognito,tabs:w.tabs.map(t=>({incognito:t.incognito,cookieStoreId:t.cookieStoreId}))};});
        assert(proof.incognito&&proof.tabs.some(t=>t.incognito&&t.cookieStoreId==='firefox-private'),'actual private window/cookie store');
        const id=await until(async()=>{const t=await bidi.send('browsingContext.getTree',{maxDepth:1});return t.contexts.find(c=>!before.includes(c.context))?.context;},'actual private context');
        const p=new Page(this,id);p.privateWindowId=proof.id;p.__privateProof={incognito:true,contextDistinct:true,cookieStoreId:'firefox-private'};contexts.set(id,'loopback-page');return p;},
      async addWordViaOptionsUI(p,word){await until(()=>p.evaluate(()=>{const e=document.getElementById('input-add-word');return !!e&&e.getBoundingClientRect().width>0&&!e.disabled;}),'dictionary form visible');await p.evaluate(w=>{const input=document.getElementById('input-add-word'),form=document.getElementById('add-word-form');input.value=w;input.dispatchEvent(new Event('input',{bubbles:true}));form.requestSubmit();},word);return {inputMethod:'synthetic DOM input/requestSubmit on actual options form'};},
      async exportBackup(p){await p.evaluate(()=>document.getElementById('btn-export-json').click());assert(await p.evaluate(()=>document.getElementById('backup-feedback').textContent.includes('Нажмите ещё раз')),'export privacy warning');await p.evaluate(()=>document.getElementById('btn-export-json').click());const dir=path.join(profile,'downloads');const name=await until(async()=>{const names=await fs.readdir(dir);return names.find(n=>/^t9-backup-.*\.json$/.test(n)&&!names.some(x=>x.endsWith('.part')));},'actual local backup download',20000);return await fs.readFile(path.join(dir,name));},
      async importBackup(p,bytes){const file=path.join(profile,'downloads','c2-import-fixture.json');await fs.writeFile(file,bytes);const r=await bidi.send('script.evaluate',{expression:'document.getElementById("input-import-json")',target:{context:p.context},awaitPromise:false});assert(r.type==='success'&&r.result?.sharedId,'actual file input node');let fileInput='native BiDi input.setFiles';try{await bidi.send('input.setFiles',{context:p.context,element:{sharedId:r.result.sharedId},files:[file]});}catch(error){if(!String(error.message).includes('unsupported operation'))throw error;fileInput='synthetic DataTransfer File on actual options input (BiDi privileged input unsupported)';await p.evaluate(data=>{const input=document.getElementById('input-import-json');const transfer=new DataTransfer();transfer.items.add(new File([Uint8Array.from(data)],'c2-import-fixture.json',{type:'application/json'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));},Array.from(bytes));}await wait(500);if(await p.evaluate(()=>!document.getElementById('import-confirm-box').hidden))await p.evaluate(()=>document.getElementById('btn-import-confirm').click());return {fileInput};},
      async finish(){let native=null;await nativePhase(label+'-shutdown');try{native=await mar.chrome(stopNativeObserver,[]);observerActive=false;}catch{startupErrors.push('native observer final snapshot unavailable');}
        const nativeActivity=native?.activity?{...native.activity,samples:native.activity.samples.map(({localAddress,localPort,remoteAddress,remotePort,...row})=>({...row,clientSocketKey:o.socketTupleKey(localAddress,localPort,remoteAddress,remotePort)}))}:null;
        const nativeRows=(native?.rows||[]).map(({host,port,scheme,...r})=>({...r,scheme,destinationKey:o.keyForUrl(`${scheme}://${host.includes(':')?'['+host+']':host}:${port}/`)}));
        // Quit through browser chrome, then wait for the real process to exit before
        // reusing the profile. Temporary add-on is explicitly reinstalled at restart.
        try{await mar.chrome(function(){Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);return true;},[]);}catch{}
        if(child.exitCode===null)await Promise.race([once(child,'exit').catch(()=>{}),wait(15000)]);const gracefulExit=child.exitCode!==null;
        await cleanup();return {browser:'Firefox',version:this.version,buildID:this.buildID,processID:this.processID,extensionInstalled:extension===ADDON,noExtensionProof,addonAbsentBeforeInstall,temporaryAddon:Boolean(extension),restartProof:this.restartProof,gracefulExit,native:{rows:nativeRows,errorCount:native?.errorCount??null,overflow:native?.overflow??null,available:!!native,activity:nativeActivity},bidi:{rows},errors:startupErrors};},
      close:cleanup};
    return browser;
  }catch(e){await cleanup();throw e;}
}
function controlMapFor(urls){return Object.fromEntries(Object.entries(urls).map(([id,url])=>[new URL(url).pathname,id]));}
async function instrumentControlCopy(source,dir,urls,fixtureURL,directBackground){await fs.cp(source,dir,{recursive:true});
  // Loopback-only test signals. Nothing from typing or user data is sent.
  const fetchCode=url=>`void fetch(${JSON.stringify(url)},{cache:'no-store'}).catch(()=>{});`;
  await fs.appendFile(path.join(dir,'background.js'),'\n;'+fetchCode(urls.background)+fetchCode(directBackground)+'\n');
  await fs.appendFile(path.join(dir,'options.js'),'\n;'+fetchCode(urls.options)+'\n');
  const fixtureOrigin=new URL(fixtureURL).origin;
  await fs.appendFile(path.join(dir,'content.js'),`\n;if(location.origin===${JSON.stringify(fixtureOrigin)}&&location.pathname==='/ff-control-fixture'){${fetchCode(urls.content)}}else if(location.hostname==='localhost'&&location.pathname==='/ff-control-frame'){${fetchCode(urls.frameContent)}}\n`);
  // Production iframe forbids all network via connect-src none. To exercise the
  // observer in that specific origin, relax only the disposable control copy.
  const html=path.join(dir,'privacy-display.html');const text=await fs.readFile(html,'utf8');assert(text.includes("connect-src 'none'"));await fs.writeFile(html,text.replace("connect-src 'none'",`connect-src ${fixtureOrigin}`));
  await fs.appendFile(path.join(dir,'privacy-display.js'),'\n;'+fetchCode(urls.extensionIframe)+'\n');
}
// Registered literal loopback only; control-only profile bypass setting. No
// marker, body, raw URL, external forwarding or retained raw tuple.
async function startDirectReceiver(o){
  const rows=[],expected=new Set();let serial=Promise.resolve();
  const s=http.createServer((req,res)=>{
    const id=typeof req.url==='string'&&req.url.startsWith('/egress-direct/')?req.url.slice('/egress-direct/'.length):'';
    if(!expected.has(id)||req.method!=='GET'){req.resume();res.writeHead(404);res.end();return;}
    const firstMs=Date.now(),clientAddress=req.socket.remoteAddress,clientPort=req.socket.remotePort,serverAddress=req.socket.localAddress,serverPort=req.socket.localPort;
    req.resume();setTimeout(async()=>{
      if(!req.complete||req.aborted||res.destroyed){rows.push({id,error:'direct request aborted before response'});return;}
      const lastMs=Date.now();const row={id,kind:'tcp',serverAddress,serverPort,clientAddress,clientPort,firstMs,lastMs};
      try{if(process.env.C2_OS_CONTROL_SIDECAR){serial=serial.then(()=>fs.appendFile(process.env.C2_OS_CONTROL_SIDECAR,JSON.stringify(row)+'\n',{mode:0o600}));await serial;}}
      catch{rows.push({id,error:'sidecar-write-failed'});res.writeHead(500);res.end();return;}
      res.once('finish',()=>rows.push({id,destinationKey:o.keyForUrl('http://127.0.0.2:'+serverPort+'/'),clientSocketKey:o.socketTupleKey(clientAddress,clientPort,serverAddress,serverPort),heldMs:lastMs-firstMs,complete:true}));
      res.writeHead(200,{'content-type':'text/plain','access-control-allow-origin':'*','cache-control':'no-store','connection':'close'});res.end('c2-direct-loopback-ok');
    },1100);
  });
  s.listen(0,'127.0.0.2');await once(s,'listening');const port=s.address().port;
  return {port,rows,register(id){assert(/^[a-z0-9-]+$/.test(id)&&!expected.has(id));expected.add(id);return 'http://127.0.0.2:'+port+'/egress-direct/'+id;},close(){return new Promise(r=>s.close(r));}};
}
async function main(){
  const exe=process.env.T9_FIREFOX_PATH||process.env.T9_FIREFOX_ESR_PATH;assert(exe,'Set T9_FIREFOX_PATH to a real Firefox executable');
  const dist=path.resolve(process.env.T9_FIREFOX_DIST||path.join(ROOT,'dist/firefox'));const before=await fileInventory(dist);
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'t9-c2-firefox-network-'));const o=await startObserver();const baseUrl=configureFixture(o),finalSensitiveUrl=configureFinalSensitiveFixture(o),runs=[];const direct=await startDirectReceiver(o);
  const markerSources=['page','background','options','content','frameContent','extensionIframe'];
  o.route('/ff-control-fixture',(_req,res)=>{res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});res.end(`<!doctype html><meta charset=utf-8><title>Local control</title><textarea id="editor"></textarea><iframe src="http://localhost:${o.loopbackPort}/ff-control-frame"></iframe>`);});
  o.route('/ff-control-frame',(_req,res)=>{res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});res.end('<!doctype html><title>Synthetic cross-origin content control</title>');});
  async function browserReference(restart){const label=restart?'baseline-restart':'baseline-initial',profile=path.join(tmp,'browser-reference');let b;try{b=await launch({exe,profile,uuid:baselineUUID,o,label,restart,previousRun:runs.find(r=>r.label==='baseline-initial')});const actions=await runBaselineScenarios(b,{baseUrl,phase:restart?'restart':'main',onPhase:async name=>b.phase(label+'-'+name)});await wait(1000);runs.push({kind:'no-extension-reference',label,actions,...await b.finish()});b=null;}finally{if(b)await b.close();}}
  async function controls(restart){const label=restart?'control-restart':'control-initial',phase=label+'-installed';const profile=path.join(tmp,'control-profile');const controlCopy=path.join(tmp,label+'-copy');const urls={};for(const source of markerSources)urls[source]=o.expectControl({id:label+'-'+source,source,phase});const mapping=Object.fromEntries(Object.entries(urls).map(([k,v])=>[new URL(v).pathname,label+'-'+k]));const directBg=direct.register(label+'-direct-background'), directPage=direct.register(label+'-direct-page');mapping[new URL(directBg).pathname]=label+'-direct-background';mapping[new URL(directPage).pathname]=label+'-direct-page';await instrumentControlCopy(dist,controlCopy,urls,o.loopbackURL,directBg);
    let b;try{b=await launch({exe,profile,uuid:controlUUID,extensionDir:controlCopy,o,label,controlMap:mapping,restart,previousRun:runs.find(r=>r.label==='control-initial'),bypass:'127.0.0.2:'+direct.port});const p=await b.newPage();await p.goto(o.url('/ff-control-fixture'));const pageOK=await p.evaluate(async u=>(await(await fetch(u,{cache:'no-store'})).text())==='c2-loopback-control-ok',urls.page);assert(pageOK,'ordinary page control response');const directPageOK=await p.evaluate(async u=>(await(await fetch(u,{cache:'no-store'})).text())==='c2-direct-loopback-ok',directPage);assert(directPageOK,'direct ordinary page control response');await until(()=>direct.rows.some(x=>x.id===label+'-direct-background'&&x.complete),'actual direct background receiver',15000);
      // Actual packaged renderer iframe loaded as a cross-origin child, with
      // disposable control-only CSP relaxation; no runtime edit in main runs.
      await p.evaluate(u=>{const f=document.createElement('iframe');f.src=u;document.body.appendChild(f);},`moz-extension://${controlUUID}/privacy-display.html`);
      await b.extensionPage();await until(()=>o.getReport().controls.filter(x=>x.id.startsWith(label+'-')).every(x=>x.observedViaProxy),'all source-specific proxy/server control receipts',20000).catch(()=>{});await wait(1000);
      await p.close();runs.push({kind:'positive-controls',label,actualPageFetchResponse:pageOK,directPageFetchResponse:directPageOK,expectedSources:markerSources,...await b.finish()});b=null;
    }finally{if(b)await b.close();}}
  async function runtime(restart){const label=restart?'runtime-restart':'runtime-initial';const profile=path.join(tmp,'runtime-profile');let b;
    try{b=await launch({exe,profile,uuid:runtimeUUID,extensionDir:dist,o,label,restart,previousRun:runs.find(r=>r.label==='runtime-initial')});const actions=await runScenarios(b,{baseUrl,phase:restart?'restart':'main',onPhase:async name=>b.phase(label+'-'+name)});let finalSensitiveProbeRows=[];if(!restart){try{finalSensitiveProbeRows=await runFinalSensitiveProbe(b,{url:finalSensitiveUrl,onPhase:name=>b.phase(label+'-'+name)});}catch(e){finalSensitiveProbeRows=[{name:'supplemental-probe-setup',status:'BLOCKED',reason:'Supplemental setup unavailable'}];}}await wait(1000);runs.push({kind:'unmodified-runtime',label,actions,finalSensitiveProbeRows,...await b.finish()});b=null;}finally{if(b)await b.close();}}
  const controlUUID=randomUUID(),runtimeUUID=randomUUID(),baselineUUID=randomUUID();const errors=[];
  try{for(const [name,fn] of [['baseline-initial',()=>browserReference(false)],['baseline-restart',()=>browserReference(true)],['controls-initial',()=>controls(false)],['controls-restart',()=>controls(true)],['runtime-initial',()=>runtime(false)],['runtime-restart',()=>runtime(true)]]){const firstMs=Date.now();try{console.error('Firefox phase start: '+name);await fn();console.error('Firefox phase end: '+name);}catch(e){const safeReason=e?.code==='ERR_ASSERTION'?'assertion failed':String(e?.message||'').startsWith('Timed out: ')?String(e.message).slice(0,140):'browser/runner error ('+String(e?.name||'Error').slice(0,48)+')';errors.push({run:name,error:safeReason});console.error('Firefox phase error: '+name+' '+safeReason);}finally{if(process.env.C2_OS_PHASE_SIDECAR)try{await fs.appendFile(process.env.C2_OS_PHASE_SIDECAR,JSON.stringify({phase:name,firstMs,lastMs:Date.now()})+'\n',{mode:0o600});}catch{errors.push({run:name,error:'phase sidecar write failed'});}}}}
  finally{const after=await fileInventory(dist);await direct.close();await o.close();await wait(30);const report=o.getReport();if(process.env.C2_OS_PROXY_SIDECAR){try{assert(o.socketKeyShared,'shared ephemeral socket key for OS correlation');const records=report.proxy.connectionObservations.map(c=>({id:'proxy-'+c.id,phase:c.phase,tupleKey:c.clientSocketKey,firstMs:o.originMs+c.openedMs,lastMs:c.closed===true?o.originMs+c.closedMs:null,classification:c.classification}));await fs.writeFile(process.env.C2_OS_PROXY_SIDECAR,records.map(r=>JSON.stringify(r)).join('\n')+'\n',{mode:0o600});}catch{errors.push({run:'collector',error:'proxy tuple sidecar failed'});}}await fs.rm(tmp,{recursive:true,force:true});
    const counts=(items,key)=>Object.fromEntries([...new Set(items.map(x=>x[key]))].map(k=>[k,items.filter(x=>x[key]===k).length]));
    const controlRows=report.controls.map(c=>{const native=runs.filter(r=>r.kind==='positive-controls').flatMap(r=>r.native.rows).filter(x=>x.control===c.id&&x.method==='GET'&&x.phase===c.expectedPhase);
      const bidi=runs.filter(r=>r.kind==='positive-controls').flatMap(r=>r.bidi.rows).filter(x=>x.control===c.id&&x.method==='GET'&&x.phase===c.expectedPhase);
      const expected=c.expectedSource==='page'?['loopback-page']:['background','options','extensionIframe'].includes(c.expectedSource)?['t9-extension']:['t9-extension','loopback-page'];
      return {...c,nativeObserved:native.length,nativeAttribution:counts(native,'attribution'),nativeLoadingPrincipal:counts(native,'loadingPrincipal'),nativeTriggeringPrincipal:counts(native,'triggeringPrincipal'),nativeExpectedAttribution:expected,nativeExpectedObserved:native.some(x=>expected.includes(x.attribution)),bidiObserved:bidi.length,bidiAttribution:counts(bidi,'attribution')};});
    const allControls=controlRows.length===12&&controlRows.every(c=>c.observedViaProxy&&c.directOrUnlinkedReceipts===0&&c.nativeExpectedObserved);
    const runtimeRows=runs.filter(r=>r.kind==='unmodified-runtime'),controlRuns=runs.filter(r=>r.kind==='positive-controls');
    const runtimeNativeExternal=runtimeRows.flatMap(r=>r.native.rows).filter(x=>!x.local);
    const classified={extension:runtimeNativeExternal.filter(x=>x.attribution==='t9-extension').length,browserSystemPrincipal:runtimeNativeExternal.filter(x=>x.attribution==='browser-system-principal').length,unknown:runtimeNativeExternal.filter(x=>!['t9-extension','browser-system-principal'].includes(x.attribution)).length};
    const rtProxy=report.proxy.events.filter(r=>r.phase.startsWith('runtime-'));
    const externalProxy=rtProxy.filter(x=>x.category==='external-destination-unattributed');
    const browserNativeKeys=new Set(runtimeNativeExternal.filter(x=>x.attribution==='browser-system-principal').map(x=>x.destinationKey));
    const refKeys=new Set(runs.filter(r=>r.kind==='no-extension-reference').flatMap(r=>r.native.rows).filter(x=>!x.local&&x.attribution==='browser-system-principal').map(x=>x.destinationKey));
    // Destination matching is only corroboration; it cannot assign a proxy
    // event to a principal. Keep every external proxy event unattributed.
    const proxyRuntime={externalUnattributed:externalProxy.length,externalAtBrowserPrincipalObservedDestination:externalProxy.filter(x=>browserNativeKeys.has(x.destinationKey)).length,externalAtNoExtensionReferenceDestination:externalProxy.filter(x=>refKeys.has(x.destinationKey)).length,unregisteredLoopback:rtProxy.filter(x=>x.category==='unregistered-loopback').length,unknown:rtProxy.filter(x=>x.category==='unknown').length,unparsedConnections:report.proxy.connectionObservations?.filter(x=>x.phase?.startsWith('runtime-')&&!x.parsedRequests).length??null,directOrUnlinkedReceipts:report.loopbackServer.events.filter(x=>x.phase.startsWith('runtime-')&&x.linkedProxyEvent===null).length,unrecognizedLoopbackRoutes:rtProxy.filter(x=>x.endpoint==='unrecognized-loopback-path').length};
    const intact=JSON.stringify(before)===JSON.stringify(after);const exactCorrelation=correlateFirefox({runs,proxy:report.proxy,directRows:direct.rows});
    const nativeCoverage=runtimeRows.length===2&&controlRuns.length===2&&[...runtimeRows,...controlRuns].every(r=>r.native.available&&r.native.errorCount===0&&r.native.overflow===0);
    const restarts=runtimeRows.some(r=>r.label==='runtime-restart'&&r.restartProof)&&controlRuns.some(r=>r.label==='control-restart'&&r.restartProof);
    const completeActions=runtimeRows.length===2&&runtimeRows.every((r,i)=>r.actions.length===(r.label==='runtime-restart'?5:19)&&r.actions.every(a=>a.status==='PASS'));
    const baselineRows=runs.filter(r=>r.kind==='no-extension-reference');const baselineActionsComplete=baselineRows.length===2&&baselineRows.every(r=>r.noExtensionProof===true&&r.actions.length===(r.label==='baseline-restart'?5:19)&&r.actions.every(a=>['PASS','N/A'].includes(a.status)))&&baselineRows.some(r=>r.label==='baseline-restart'&&r.restartProof);
    const directControlComplete=exactCorrelation.directControls.length===4&&exactCorrelation.directControls.every(r=>r.exactDirectNative);const nativeActivityCoverage=runs.length===6&&runs.every(r=>r.native.activity?.installed===true&&r.native.activity.errorCount===0&&r.native.activity.overflow===0);
    const directReceiverComplete=direct.rows.length===4&&direct.rows.every(r=>r.complete);
    const runtimeCorrelations=exactCorrelation.connectRows.filter(r=>r.label.startsWith('runtime-'));const runtimeCorrelationSummary=counts(runtimeCorrelations,'status');const proxyBySeq=new Map(report.proxy.events.map(e=>[e.seq,e]));const runtimeCorrelationByPhase={};for(const r of runtimeCorrelations){const phase=proxyBySeq.get(r.seq)?.phase||'unknown';const key=phase.endsWith('-startup')?'startup-before-explicit-temporary-install':phase.endsWith('-shutdown')?'shutdown':'other';runtimeCorrelationByPhase[key]??={};runtimeCorrelationByPhase[key][r.status]=(runtimeCorrelationByPhase[key][r.status]||0)+1;}
    const markerHits=rtProxy.reduce((n,r)=>n+(r.markerMatches?.length||0),0);
    const finalSensitiveProbeRows=runtimeRows.flatMap(r=>r.finalSensitiveProbeRows||[]);const finalSensitiveProbeComplete=finalSensitiveProbeRows.length===4&&finalSensitiveProbeRows.every(r=>r.status==='PASS');
    const networkStatus=errors.length||!allControls||!nativeCoverage||!nativeActivityCoverage||!restarts||!intact||!directReceiverComplete||!baselineActionsComplete||!finalSensitiveProbeComplete?'BLOCKED-OR-INCOMPLETE':classified.extension||markerHits?'EXTENSION-OR-MARKER-OBSERVED':classified.unknown||proxyRuntime.externalUnattributed||proxyRuntime.unknown||proxyRuntime.unregisteredLoopback||proxyRuntime.unparsedConnections||proxyRuntime.directOrUnlinkedReceipts?'PARTIAL-UNATTRIBUTED':'SCOPED-HTTP-NEGATIVE';
    const output={schema:'c2-firefox-egress-v1',browser:'Firefox',runtimePackage:before,unchangedRuntime:intact,controls:controlRows,proxyNativeControlsComplete:allControls,nativeCoverage,nativeActivityCoverage,restarts,completeActions,baselineActionsComplete,finalSensitiveProbeRows,finalSensitiveProbeComplete,directReceiverComplete,directControlComplete,runtimeCorrelationSummary,runtimeCorrelationByPhase,networkStatus,externalNativeChannels:classified,proxyRuntime,exactCorrelation,registeredMarkerRuntimeProxyHits:markerHits,runs,observations:report,errors,limitations:['Proxy denies external HTTP/TLS forwarding; no packet-level proof against proxy bypass, DNS or non-HTTP sockets.','Parent http-on-modify-request observes HTTP channel principals after WebDriver startup, not arbitrary OS network.','Native HTTP attribution is principal evidence, not proof of process origin for unknown/mixed principals. BiDi contexts do not cover all background requests. Every unattributed proxy event is retained even if its destination has browser-owned channels.','True browser process restart in same disposable profile; temporary add-on explicitly reinstalled, not persistent installed extension restart.','Control copy changes only temporary background/options/content/renderer scripts and renderer CSP to allow loopback; main runtime files unchanged.','No account or external test marker destination.','Active nsIHttpActivityDistributor endpoint samples use channel IDs only when exact and map to opaque tuples; CONNECT linkage requires one-to-one same-generation socket+channel and matching destination, never host/time alone. Endpoint unavailable/ambiguous stays unknown.','Startup phase precedes actual AddonManager absence check and explicit temporary add-on installation in this harness. This does not resolve source of startup CONNECTs, prove permanent signed-startup behavior, or exclude effects of previously retained profile state.','Direct HTTP controls use explicit literal 127.0.0.2:port passthrough in separate disposable control profiles only; baseline/runtime have no direct bypass. OS sampler result is a separate polling evidence layer.']};
    process.stdout.write(JSON.stringify(output,null,2)+'\n');if(networkStatus!=='SCOPED-HTTP-NEGATIVE'||!completeActions)process.exitCode=1;
  }
}
module.exports={launch};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
