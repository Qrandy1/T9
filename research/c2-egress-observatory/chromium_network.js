#!/usr/bin/env node
'use strict';
// Isolated derivative of c2-network-acceptance/chromium_network.js at 3377cad.
// Previous control/scenario assertions preserved; added OS/socket and differential coverage.
// Dedicated real Chromium C2 network acceptance. All controls use loopback.
// Never navigate a real profile/account or forward a non-loopback destination.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');
const {chromium}=require('playwright');
const {startObserver}=require('./observer');
const {startChromiumCDP}=require('../c2-network-acceptance/chromium_cdp');
const {readAndRemoveNetLog}=require('./chromium_socket_netlog');
const {configureFixture,runScenarios,MARKERS}=require('../c2-network-acceptance/scenarios');
const {configureFinalSensitiveFixture,runFinalSensitiveProbe}=require('./final_sensitive_probe');
const {runBaselineScenarios}=require('./differential');

const ROOT=path.resolve(__dirname,'../..');
const DIST=path.join(ROOT,'dist/chrome');
const CONTROL_ROLES=Object.freeze({ordinary:'ordinary-page',worker:'extension-worker',options:'extension-page',
  content:'extension-content',renderer:'extension-iframe',webframe:'ordinary-page'});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function files(dir,rel=''){
  const output={};
  for(const entry of (await fs.readdir(path.join(dir,rel),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
    const p=rel?rel+'/'+entry.name:entry.name;
    if(entry.isSymbolicLink())throw Error('distribution symlink');
    if(entry.isDirectory())Object.assign(output,await files(dir,p));
    else if(entry.isFile())output[p]=sha(await fs.readFile(path.join(dir,p)));
    else throw Error('unexpected distribution file');
  }
  return output;
}
async function until(fn,label,timeout=20000){
  const end=Date.now()+timeout;
  do {const r=await Promise.resolve().then(fn).catch(()=>null);if(r)return r;await wait(100);} while(Date.now()<end);
  throw Error('Timed out: '+label);
}
function safeError(e){
  const message=e?.message||'';
  if(message.startsWith('Timed out: ')||message.startsWith('CDP target unavailable: '))return message.slice(0,120);
  if(e?.code==='ERR_ASSERTION')return (message.split('\n')[0]||'assertion').slice(0,150);
  return [e?.name||'Error',e?.code||''].join(' ').trim();
}
function createControlPlan(observer) {
  const values={}, lookup=new Map();
  for(const generation of ['before','after']){
    const phase='controls-'+generation;
    values[generation]={};
    for(const [name,source] of Object.entries(CONTROL_ROLES)){
      const id=generation+'-'+name;
      const url=observer.expectControl({id,source,phase});
      values[generation][name]=url;lookup.set(url,id);
    }
    for(const [name,source,direct] of [['directordinary','ordinary-page',true],['directworker','extension-worker',true],['cycleworker','extension-worker',false],['cycledirectworker','extension-worker',true]]){
      const id=generation+'-'+name,url=observer.expectControl({id,source,phase,direct});
      values[generation][name]=url;lookup.set(url,id);
    }
  }
  return {values,lookup};
}
function helper(urls){
  // Test-copy-only function. It rejects every argument not one of its two
  // pre-registered exact loopback control URLs.
  return '\n;globalThis.__c2LocalProbe=async function(url){if(!'+JSON.stringify(urls)+'.includes(url))throw Error("control not allowed");const r=await fetch(url,{cache:"no-store",credentials:"omit"});return r.ok&&await r.text()==="c2-loopback-control-ok";};\n';
}
async function controlCopy(target,plan,observer){
  await fs.cp(DIST,target,{recursive:true});
  for(const [file,role] of [['background.js','worker'],['options.js','options'],['privacy-display.js','renderer']])
    await fs.appendFile(path.join(target,file),(role==='worker'?'\n;globalThis.__c2WorkerInstance=crypto.randomUUID();\n':'')+helper(['before','after'].flatMap(g=>[plan.values[g][role],...(role==='worker'?[plan.values[g].directworker,plan.values[g].cycleworker,plan.values[g].cycledirectworker]:[])])));
  const file=path.join(target,'privacy-display.html'), original=await fs.readFile(file,'utf8');
  assert(original.includes("connect-src 'none'"),'actual renderer CSP contains connect-src none');
  await fs.writeFile(file,original.replace("connect-src 'none'","connect-src "+observer.loopbackURL));
  const map=Object.fromEntries(['before','after'].map(g=>['#'+g,plan.values[g].content]));
  // Content isolated world control runs only in the exact synthetic host
  // fixture; its own script initiates the fetch, not the ordinary page.
  await fs.appendFile(path.join(target,'content.js'),
    '\n;(()=>{const urls='+JSON.stringify(map)+';const u=urls[location.hash];if(location.origin==='+JSON.stringify(observer.loopbackURL)+'&&location.pathname==="/chromium-control-host"&&u)setTimeout(()=>fetch(u,{cache:"no-store",credentials:"omit"}).catch(()=>{}),3500);})();\n');
}
async function currentWorker(context){
  return until(async()=>{
    for(const w of context.serviceWorkers()){
      if(/^chrome-extension:\/\/[a-p]{32}\/background\.js$/.test(w.url())&&
        await w.evaluate(()=>typeof chrome?.runtime?.id==='string').catch(()=>false))return w;
    }
    return null;
  },'extension service worker',30000);
}
function browserArgs(observer,dir,directControls=false){
  if(directControls&&(!Number.isInteger(observer.directPort)||observer.directPort<1||observer.directPort>65535))throw Error('direct control requires own loopback port');
  return [
    '--headless=new','--no-first-run','--no-default-browser-check','--disable-quic',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
    '--proxy-server='+observer.proxyURL,'--proxy-bypass-list=<-loopback>'+(directControls?';127.0.0.1:'+observer.directPort:''),
    // Separate web/extension frame targets where Chromium supports OOPIF.
    '--site-per-process',
    ...(dir?['--disable-extensions-except='+dir,'--load-extension='+dir]:['--disable-extensions']),
  ];
}
async function launch(profile,dir,observer,plan,phase,origins,observerOriginMs,directControls=false){
  // Same proven bundled Chromium persistent-context launch mode as A3 CI.
  // Never branded Chrome or an existing user profile.
  const netLogFile=profile+'-netlog.json',launchMs=Date.now();
  // Default capture mode only; raw NetLog is local temp and deleted immediately
  // after parse. Never enable IncludeSensitive/Everything or upload raw bytes.
  const context=await chromium.launchPersistentContext(profile,{
    headless:false,acceptDownloads:true,args:[...browserArgs(observer,dir,directControls),'--log-net-log='+netLogFile]
  });
  let cdp;
  try{
    cdp=await startChromiumCDP(context,observer,{phase,controlURLs:plan.lookup,fixtureOrigins:origins});
    const cdpReadyMs=Date.now();
    const worker=dir?await currentWorker(context):null;
    const extId=worker?new URL(worker.url()).hostname:null;
    if(extId)cdp.setExtensionId(extId);
    let browserPid=null;try{const p=await cdp.root.send('SystemInfo.getProcessInfo');const b=p.processInfo.filter(x=>x.type==='browser'&&Number.isInteger(x.id));if(b.length===1)browserPid=b[0].id;}catch{}
    return {context,cdp,extId,worker,browserPid,version:context.browser().version(),netLogFile,launchMs,cdpReadyMs,observer,observerOriginMs,controlURLs:plan.lookup};
  }catch(e){if(cdp)await cdp.close().catch(()=>{});await context.close().catch(()=>{});throw e;}
}
async function stop(run,records,generation){
  if(!run)return;
  // Keep the deny proxy active through browser shutdown. Closing browser first
  // lets CDP record last live target events, then snapshot and detach safely.
  const closeRequestedMs=Date.now();
  await run.context.close().catch(()=>{});
  await wait(120); // allow receiver/proxy connection-close callbacks after process close
  const stopMs=Date.now();
  const observed=run.observer.getReport();
  const inGeneration=e=>{const t=run.observerOriginMs+(e.elapsedMs??e.openedMs);return t>=run.launchMs&&t<=stopMs;};
  const proxyEvents=observed.proxy.events.filter(inGeneration),serverEvents=observed.loopbackServer.events.filter(inGeneration);
  const connections=[...observed.proxy.connectionObservations,...observed.loopbackServer.connectionObservations.filter(c=>c.kind==='direct-fixture')].filter(inGeneration);
  const netlog=await readAndRemoveNetLog(run.netLogFile,{
    observer:run.observer,extensionId:run.extId,controlURLs:run.controlURLs,launchMs:run.launchMs,
    stopMs,observerOriginMs:run.observerOriginMs,proxyEvents,serverEvents,connections,version:run.version,cdpReadyMs:run.cdpReadyMs,closeRequestedMs
  });
  const proxyBoundaryCounts={};for(const e of proxyEvents){const t=run.observerOriginMs+e.elapsedMs;const k=t<run.cdpReadyMs?'before-cdp-root-ready':t>=closeRequestedMs?'after-close-request':'during-main-window';proxyBoundaryCounts[k]=(proxyBoundaryCounts[k]||0)+1;}
  records.push({generation,version:run.version,launchMs:run.launchMs,cdpReadyMs:run.cdpReadyMs,closeRequestedMs,stopMs,browserPidObserved:run.browserPid!==null,proxyBoundaryCounts,...run.cdp.report(),netlog});
  await run.cdp.close().catch(()=>{});
}
async function fetchProbe(page,url){
  return page.evaluate(async u=>{const r=await fetch(u,{cache:'no-store',credentials:'omit'});
    return r.ok&&await r.text()==='c2-loopback-control-ok';},url);
}
const validWorkerInstance=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const freshWorkerInstance=(before,after)=>validWorkerInstance(before)&&validWorkerInstance(after)&&before!==after;
async function forcedWorkerCycle(run,options,oldTarget,oldWorker){
  // Test-only forced termination, not a natural idle-lifetime measurement. A
  // CDP registration/target may reuse its ID; fresh background-global nonce
  // is stronger evidence of script reinitialisation. Never export the nonce.
  const result={stopped:false,woke:false,newTarget:false,instanceChanged:false,cdpTargetObserved:false,method:null,stopEvidence:null,reason:null};
  const old=oldTarget.info.targetId;
  try{
    const beforeNonce=await oldWorker.evaluate(()=>globalThis.__c2WorkerInstance);
    assert(validWorkerInstance(beforeNonce),'test worker instance observed');
    const gone=()=>run.cdp.root.send('Target.getTargets').then(x=>!x.targetInfos.some(t=>t.targetId===old));
    // Prefer ServiceWorker.stopWorker with actual running version ID, exactly
    // this extension script. If unavailable, Target.closeTarget plus proved
    // disappearance remains a control-only attempt, not native idle proof.
    let versionStopped=false;
    try{
      const pageTarget=await run.cdp.waitTarget(t=>t.type==='page'&&t.url===options.url(),'worker-cycle extension options');
      let versionId=null;const listener=e=>{if(e.sessionId!==pageTarget.sessionId)return;try{const m=JSON.parse(e.message);if(m.method==='ServiceWorker.workerVersionUpdated'){
        const v=m.params.versions.filter(x=>x.scriptURL===oldTarget.info.url&&x.runningStatus==='running');if(v.length===1&&!versionId)versionId=v[0].versionId;
        if(versionId&&m.params.versions.some(x=>x.versionId===versionId&&x.runningStatus==='stopped'))versionStopped=true;
      }}catch{}};
      run.cdp.root.on('Target.receivedMessageFromTarget',listener);
      try{await pageTarget.send('ServiceWorker.enable');await until(()=>versionId,'worker version ID',2500);await pageTarget.send('ServiceWorker.stopWorker',{versionId});result.method='ServiceWorker.stopWorker';await until(async()=>versionStopped||await gone(),'native version stopped or old target gone',3500);}
      finally{run.cdp.root.off('Target.receivedMessageFromTarget',listener);}
    }catch{}
    if(versionStopped){result.stopped=true;result.stopEvidence='serviceworker-version-stopped';}
    else if(await gone().catch(()=>false)){result.stopped=true;result.stopEvidence='old-target-disappeared';}
    else{
      const x=await run.cdp.root.send('Target.closeTarget',{targetId:old});if(x.success!==false)result.method='Target.closeTarget';
      await until(gone,'old worker target disappears',3500);result.stopped=true;result.stopEvidence='old-target-disappeared';
    }
    result.optionsMessageResponse=await options.evaluate(async()=>{const r=await chrome.runtime.sendMessage({type:'T9_STATS',waitSymSpell:false});return !!r;});
    const w=await until(async()=>{for(const worker of run.context.serviceWorkers()){
      const candidate=await worker.evaluate(()=>globalThis.__c2WorkerInstance).catch(()=>null);
      if(freshWorkerInstance(beforeNonce,candidate))return worker;
    }return null;},'fresh worker global after forced stop',12000);
    result.woke=true;result.instanceChanged=true;
    const target=await run.cdp.waitTarget(t=>t.type==='service_worker'&&t.url===w.url(),'forced-wake worker target',8000).catch(()=>null);
    if(target){result.cdpTargetObserved=true;result.newTarget=target.info.targetId!==old;}
    return {result,worker:w};
  }catch(e){result.reason=safeError(e);return {result,worker:null};}
}
async function actualRuntimeWorkerCycle(run,scenarioAdapter,setPhase){
  // Additional *unmodified runtime* forced-cycle check. No test nonce/script
  // injection and no Target.closeTarget fallback. The exact registration's
  // running→stopped→running version events establish the observed lifecycle,
  // independently of CDP target ID. This is not a natural idle-lifetime test.
  const out={status:'FAIL',nativeStop:false,stoppedVersion:false,runningAfterStop:false,
    wakeBeforeRequest:false,statsOk:false,manualPreserved:false,normalRetention:false};let options,pageTarget,listener;
  try{
    setPhase('runtime-main-final-worker-precondition');
    options=await scenarioAdapter.extensionPage();
    const manual=()=>options.evaluate(async word=>!!(await chrome.storage.local.get(['userDict'])).userDict?.[word],MARKERS.manual);
    assert(await manual(),'actual manual marker stored before forced runtime worker stop');
    const worker=await currentWorker(run.context);
    pageTarget=await run.cdp.waitTarget(t=>t.type==='page'&&t.url===options.url(),'runtime-cycle extension options');
    let versionId=null,wakeRequested=false;
    listener=e=>{if(e.sessionId!==pageTarget.sessionId)return;try{
      const m=JSON.parse(e.message);if(m.method!=='ServiceWorker.workerVersionUpdated')return;
      const v=m.params.versions.filter(x=>x.scriptURL===worker.url());
      const running=v.filter(x=>x.runningStatus==='running');
      if(!versionId&&running.length===1)versionId=running[0].versionId;
      if(!versionId)return;
      if(v.some(x=>x.versionId===versionId&&x.runningStatus==='stopped'))out.stoppedVersion=true;
      if(out.stoppedVersion&&v.some(x=>x.versionId===versionId&&x.runningStatus==='running')){
        out.runningAfterStop=true;if(!wakeRequested)out.wakeBeforeRequest=true;
      }
    }catch{}};
    run.cdp.root.on('Target.receivedMessageFromTarget',listener);
    await pageTarget.send('ServiceWorker.enable');await until(()=>versionId,'running actual runtime worker version ID',3500);
    setPhase('runtime-main-final-worker-stop');
    await pageTarget.send('ServiceWorker.stopWorker',{versionId});out.nativeStop=true;
    await until(()=>out.stoppedVersion,'actual runtime worker version stopped',5000);
    setPhase('runtime-main-final-worker-wake');wakeRequested=true;
    const stats=await options.evaluate(async()=>{const r=await chrome.runtime.sendMessage({type:'T9_STATS',waitSymSpell:true});return {ok:r?.ok===true,localWords:r?.totalWords>100000,symSpellReady:r?.symSpellReady===true};});
    out.statsOk=stats?.ok===true&&stats.localWords===true&&stats.symSpellReady===true;
    assert(out.statsOk,'actual runtime wake delivered local-engine T9_STATS');
    await until(()=>out.runningAfterStop,'same actual runtime version observed running after stop',5000);
    out.manualPreserved=await manual();assert(out.manualPreserved,'manual marker persisted through actual runtime worker cycle');
    out.normalRetention=await options.evaluate(async()=>{const r=await chrome.runtime.sendMessage({type:'T9_WORD_STORAGE_POLICY'});return r?.ok===true&&r.storeOriginalWords===true;});
    assert(out.normalRetention,'actual normal retention acknowledged after worker wake');
    assert(!out.wakeBeforeRequest,'no earlier auto-wake before explicit options request');
    out.status='PASS';
  }catch(e){out.reason=safeError(e);}
  finally{if(listener)run.cdp.root.off('Target.receivedMessageFromTarget',listener);if(options)await options.close().catch(()=>{});}
  return out;
}
async function phaseControls(run,plan,generation,observer,results){
  const u=plan.values[generation], one=url=>new URL(url).href;
  const worker=await currentWorker(run.context);
  const target=await run.cdp.waitTarget(t=>t.type==='service_worker'&&t.url===worker.url(),'MV3 worker');
  const r={generation,executed:{},workerTarget:target.info.targetId,browserPid:run.browserPid,rendererOOPIF:false,webFrameOOPIF:false,errors:[]};
  // Target ID retained only in process to compare generations, omitted report.
  results.push(r);
  let page,opt;
  async function check(name,fn){try{assert(await fn(),'loopback control response');r.executed[name]=true;}
    catch(e){r.executed[name]=false;r.errors.push({name,reason:safeError(e)});}}
  try{
    await check('worker',()=>worker.evaluate(url=>globalThis.__c2LocalProbe(url),u.worker));
    page=await run.context.newPage();
    await page.goto(observer.url('/chromium-control-host')+'#'+generation);
    await run.cdp.waitTarget(t=>t.type==='page'&&t.url===page.url(),'ordinary control page');
    await check('ordinary',()=>fetchProbe(page,u.ordinary));
    // New direct probes in the control-only profile. The bypass rule is exact
    // 127.0.0.1:directPort; all older control endpoints remain proxied.
    await check('directworker',()=>worker.evaluate(url=>globalThis.__c2LocalProbe(url),u.directworker));
    await check('directordinary',()=>fetchProbe(page,u.directordinary));
    // The content control is asynchronous from the real content script.
    await check('content',()=>until(()=>observer.getReport().controls.find(x=>x.id===generation+'-content')?.observedViaProxy,'content isolated-world loopback receipt',12000));
    opt=await run.context.newPage();await opt.goto('chrome-extension://'+run.extId+'/options.html');
    await run.cdp.waitTarget(t=>t.type==='page'&&t.url===opt.url(),'extension options control');
    await check('options',()=>opt.evaluate(url=>globalThis.__c2LocalProbe(url),u.options));
    // Force a separate HTTP site (IP host vs localhost) and the true extension-
    // origin renderer iframe. CDP target type is evidence, not an assumption.
    const webURL='http://localhost:'+observer.loopbackPort+'/chromium-control-frame';
    const renderURL='chrome-extension://'+run.extId+'/privacy-display.html';
    await page.evaluate(({webURL,renderURL})=>{
      for(const src of [webURL,renderURL]){const f=document.createElement('iframe');f.src=src;document.body.appendChild(f);}
    },{webURL,renderURL});
    const web=await until(()=>page.frames().find(f=>f.url()===one(webURL)),'cross-site fixture frame');
    const renderer=await until(()=>page.frames().find(f=>f.url()===renderURL),'extension renderer frame');
    // OOPIF targets should be attached before probes; if a platform keeps a
    // local frame in parent target, keep going and explicitly report that.
    await run.cdp.waitTarget(t=>t.type==='iframe'&&t.url===webURL,'cross-site OOPIF',5000)
      .then(()=>{r.webFrameOOPIF=true;}).catch(()=>{});
    await run.cdp.waitTarget(t=>t.type==='iframe'&&t.url===renderURL,'extension OOPIF',5000)
      .then(()=>{r.rendererOOPIF=true;}).catch(()=>{});
    await check('webframe',()=>fetchProbe(web,u.webframe));
    await check('renderer',()=>renderer.evaluate(url=>globalThis.__c2LocalProbe(url),u.renderer));
    await wait(400);
    const cycle=await forcedWorkerCycle(run,opt,target,worker);r.workerCycle=cycle.result;
    if(cycle.worker&&cycle.result.instanceChanged){
      await check('cycleworker',()=>cycle.worker.evaluate(url=>globalThis.__c2LocalProbe(url),u.cycleworker));
      await check('cycledirectworker',()=>cycle.worker.evaluate(url=>globalThis.__c2LocalProbe(url),u.cycledirectworker));
    }else{r.executed.cycleworker=false;r.executed.cycledirectworker=false;}
  }finally{if(opt)await opt.close().catch(()=>{});if(page)await page.close().catch(()=>{});}
  return r;
}
async function allowPrivate(run){
  const page=await run.context.newPage();
  try{
    await page.goto('chrome://extensions/?id='+run.extId,{waitUntil:'domcontentloaded'});
    await until(()=>page.evaluate(()=>{
      function findDeep(root,selector){const found=root.querySelector(selector);if(found)return found;
        for(const e of root.querySelectorAll('*'))if(e.shadowRoot){const f=findDeep(e.shadowRoot,selector);if(f)return f;}return null;}
      const t=findDeep(document,'#allow-incognito');if(!t)return false;
      const inner=t.shadowRoot?.querySelector('cr-toggle');
      if(!inner?.checked)(inner||t).click();
      return !!(inner?inner.checked:true);
    }),'native Allow in incognito toggle');
    // Existing A3 restart required before relying on this permission.
    return true;
  }finally{await page.close().catch(()=>{});}
}
function keyboardKey(name){
  const parts=name.split('+'), key=parts.pop();
  let modifiers=0;for(const mod of parts){if(mod==='Alt')modifiers|=1;else if(mod==='Control'||mod==='Ctrl')modifiers|=2;
    else if(mod==='Meta')modifiers|=4;else if(mod==='Shift')modifiers|=8;else throw Error('Unsupported key modifier');}
  const keys={Backspace:8,Tab:9,Enter:13,Escape:27,Space:32,End:35,Home:36,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,Delete:46};
  const text=key==='Space'?' ':key.length===1?key:undefined;
  const code=key==='Space'?'Space':key.length===1?'Key'+key.toUpperCase():key;
  const windowsVirtualKeyCode=keys[key]||key.toUpperCase().charCodeAt(0);
  return {key:key==='Space'?' ':key,code,windowsVirtualKeyCode,modifiers,text:modifiers&7?undefined:text};
}
async function realPrivatePage(run,origin){
  const worker=await currentWorker(run.context);
  assert(await worker.evaluate(()=>chrome.extension.isAllowedIncognitoAccess()),'actual incognito permission');
  const normal=await run.context.newPage();
  let windowId;
  try{
    const normalURL=origin+'/chromium-private-normal';
    const privateURL=origin+'/chromium-private-start';
    await normal.goto(normalURL);
    const normalTarget=await run.cdp.waitTarget(t=>t.type==='page'&&t.url===normalURL,'normal context proof');
    const created=await worker.evaluate(url=>chrome.windows.create({url,incognito:true}),privateURL);
    windowId=created.id;
    assert.equal(created.incognito,true,'native private window');
    assert.equal(created.tabs?.[0]?.incognito,true,'native private tab');
    const tab=await worker.evaluate(id=>chrome.tabs.get(id),created.tabs[0].id);
    assert.equal(tab.incognito,true);assert.equal(tab.windowId,windowId);
    const target=await run.cdp.waitTarget(t=>t.type==='page'&&t.url===privateURL,'real private CDP target');
    assert(target.info.browserContextId&&normalTarget.info.browserContextId,'browser context ids available');
    assert.notEqual(target.info.browserContextId,normalTarget.info.browserContextId,'private and ordinary context differ');
    return await privateFacade(target,async()=>{await (await currentWorker(run.context)).evaluate(id=>chrome.windows.remove(id),windowId).catch(()=>{});await normal.close().catch(()=>{});});
  }catch(e){if(windowId!==undefined)await worker.evaluate(id=>chrome.windows.remove(id),windowId).catch(()=>{});
    await normal.close().catch(()=>{});throw e;}
}
async function privateFacade(target,closePrivate){
    const send=target.send;
    await send('Page.enable');
    const evalExpr=async(expression)=>{
      const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(r.exceptionDetails)throw Error('private CDP evaluate failed');
      return r.result?.value;
    };
    const evaluate=(fn,arg)=>evalExpr(typeof fn==='function'?'('+fn.toString()+')('+JSON.stringify(arg)+')':String(fn));
    const goto=async url=>{
      const expected=new URL(url).href;await send('Page.navigate',{url:expected});
      await until(()=>evalExpr('location.href==='+JSON.stringify(expected)+' && !!document.querySelector("#editor")'),'real private page navigation');
      await send('Page.bringToFront');await wait(200);
    };
    const click=async selector=>{
      const p=await evaluate(sel=>{const e=document.querySelector(sel);if(!e)return null;e.scrollIntoView();
        const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};},selector);
      assert(p,'private click target');
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button:'left',clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x,y:p.y,button:'left',clickCount:1});
    };
    const press=async name=>{
      const {text,...k}=keyboardKey(name);
      await send('Input.dispatchKeyEvent',{type:text===undefined?'rawKeyDown':'keyDown',...k,...(text===undefined?{}:{text})});
      await send('Input.dispatchKeyEvent',{type:'keyUp',...k});
    };
    const type=async (text,{delay=0}={})=>{
      for(const ch of text){await send('Input.insertText',{text:ch});if(delay)await wait(delay);}
    };
    return {__privateProof:{incognito:true,contextDistinct:true},evaluate,goto,click,keyboard:{press,type},
      bringToFront:()=>send('Page.bringToFront'),
      close:closePrivate};
}
async function baselinePrivatePage(run,origin){
  const normal=await run.context.newPage();let privateId;
  try{
    const normalURL=origin+'/chromium-private-normal',privateURL=origin+'/chromium-private-start';
    await normal.goto(normalURL);
    const normalTarget=await run.cdp.waitTarget(t=>t.type==='page'&&t.url===normalURL,'baseline normal context proof');
    privateId=(await run.cdp.root.send('Target.createBrowserContext',{disposeOnDetach:true})).browserContextId;
    assert(privateId&&normalTarget.info.browserContextId&&privateId!==normalTarget.info.browserContextId,'native CDP off-the-record context differs');
    const created=await run.cdp.root.send('Target.createTarget',{url:privateURL,browserContextId:privateId});
    const target=await run.cdp.waitTarget(t=>t.targetId===created.targetId&&t.type==='page','baseline private target');
    assert.equal(target.info.browserContextId,privateId,'actual CDP target in off-the-record context');
    return await privateFacade(target,async()=>{await run.cdp.root.send('Target.disposeBrowserContext',{browserContextId:privateId}).catch(()=>{});await normal.close().catch(()=>{});});
  }catch(e){if(privateId)await run.cdp.root.send('Target.disposeBrowserContext',{browserContextId:privateId}).catch(()=>{});await normal.close().catch(()=>{});throw e;}
}
function baselineAdapter(run,origin,restartProof,noExtensionProof){
  return {restartProof,noExtensionProof,newPage:({privateMode=false}={})=>privateMode?baselinePrivatePage(run,origin):run.context.newPage()};
}
function adapter(run,origin,restartProof=false){
  return {
    privateSupported:true,restartProof,
    activeConfigEvidence:async expected=>{
      // Direct read-only evaluation in the actual background worker. Report
      // only counts/booleans, never export unrelated profile or settings data.
      // No setting write, no new startup order, no polling a failed assertion.
      const worker=await currentWorker(run.context);
      return worker.evaluate(async expected=>{
        const keys=Object.keys(expected),stored=await chrome.storage.local.get(keys);
        return {checkedSettings:keys.length,
          activeMatched:typeof bgSettings==='object'&&keys.every(k=>bgSettings[k]===expected[k]),
          persistedMatched:keys.every(k=>stored[k]===expected[k])};
      },expected);
    },
    newPage:({privateMode=false}={})=>privateMode?realPrivatePage(run,origin):run.context.newPage(),
    extensionPage:async()=>{const p=await run.context.newPage();await p.goto('chrome-extension://'+run.extId+'/options.html');return p;},
    exportBackup:async p=>{
      await p.click('#btn-export-json');
      assert(await p.evaluate(()=>document.getElementById('backup-feedback').textContent.includes('Нажмите ещё раз')),'export privacy warning');
      const pending=p.waitForEvent('download',{timeout:15000});
      await p.click('#btn-export-json');
      const download=await pending;
      const file=await download.path();
      if(!file)throw Error('download bytes unavailable');
      const bytes=await fs.readFile(file);await download.delete();
      return bytes;
    },
    importBackup:async(p,bytes)=>{
      // Use the real native file-input mechanism (Playwright), not storage
      // seeding. An explicit import confirmation if production requests one.
      await p.locator('#input-import-json').setInputFiles({name:'c2-synthetic-backup.json',mimeType:'application/json',buffer:Buffer.from(bytes)});
      await wait(200);
      const confirm=p.locator('#btn-import-confirm');
      if(await confirm.isVisible().catch(()=>false))await confirm.click();
      return {fileInput:'native Playwright setInputFiles'};
    },
  };
}
function aggregateCDP(cdp,controls){
  const combined={counts:{},control:{},externalByDestination:{},targetCoverage:{},networkFailures:{},attachFailures:{}};
  const add=(dest,src)=>{for(const [k,v] of Object.entries(src||{}))dest[k]=(dest[k]||0)+v;};
  for(const row of cdp){
    add(combined.counts,row.counts);add(combined.externalByDestination,row.externalByDestination);
    add(combined.targetCoverage,row.seenTargets);add(combined.networkFailures,row.networkFailures);add(combined.attachFailures,row.attachFailures);
    for(const [id,c] of Object.entries(row.control||{})){const d=combined.control[id]||={events:0,sources:{},targetTypes:{},phaseSources:{}};
      d.events+=c.events;add(d.sources,c.sources);add(d.targetTypes,c.targetTypes);add(d.phaseSources,c.phaseSources);}
  }
  return combined;
}
function outputPath(){
  const p=process.argv.find(a=>a.startsWith('--output='));
  return p?p.slice('--output='.length):null;
}
async function main(){
  const report={schema:'c2-egress-chromium-v2',status:'INCOMPLETE',errors:[],controls:[],scenarios:[],cdpGenerations:[],
    notes:['Fresh disposable profiles; deny proxy forwards registered loopback HTTP only, no HTTPS interception.',
      'Browser flags disable QUIC and nonproxied WebRTC UDP and deny ordinary host resolution; these are containment settings, not claims about production.',
      'Proxy covers configured browser networking from launch through shutdown; CDP begins post-launch. Not host firewall/packet capture; direct sockets/DNS/UDP/bypass remain outside this proof.',
      'Control-only copy modifies four scripts and renderer CSP for loopback. Baseline runtime never modified. CDP debugger attachment may alter worker lifetime. Whole-browser process restart tested separately.',
      'External proxy events cannot be attributed from timing/destination alone; keep unknown. Browser baseline is corroboration, not proof. Raw URLs/payloads/headers are not emitted.',
      'Additional direct loopback controls use exact test-only bypass port; old 12 controls remain proxied and assertions unchanged. TCP tuple HMAC is shared only within this run. No raw endpoints are emitted.',
      'New browser-only baseline runs comparable fixture actions; extension-owned operations are N/A, not simulated.']};
  let o,tmp,run,phase='setup',controlRecords=[];
  const setPhase=p=>{phase=p;o.setPhase(p);};
  try{
    const before=await files(DIST);report.distribution={files:Object.keys(before).length,sha256:sha(JSON.stringify(before))};
    const executable=chromium.executablePath();
    const st=await fs.stat(executable).catch(()=>null);
    if(!st?.isFile()){report.status='BLOCKED';report.errors.push({phase:'launch',reason:'Pinned bundled Chromium executable absent'});return report;}
    tmp=await fs.mkdtemp(path.join(os.tmpdir(),'t9-c2-chromium-'));
    o=await startObserver();const observerOriginMs=o.originMs;report.observerOriginMs=observerOriginMs;report.socketKeyShared=o.socketKeyShared;
    const base=configureFixture(o),origin=new URL(base).origin;
    const finalSensitiveURL=configureFinalSensitiveFixture(o);
    report.finalSensitiveProbeRows=[];report.finalRuntimeWorkerCycle=null;
    const alternate='http://localhost:'+o.loopbackPort;
    const plan=createControlPlan(o);
    const origins=[origin,alternate,o.directURL];
    o.route('/favicon.ico',(_req,res)=>{res.writeHead(204,{'cache-control':'no-store'});res.end();});
    for(const p of ['/chromium-control-host','/chromium-control-frame','/chromium-empty','/chromium-private-normal','/chromium-private-start'])
      o.route(p,(_req,res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end('<!doctype html><meta charset="utf-8"><title>Local C2 network control</title><textarea id="editor"></textarea>');});
    const controlDir=path.join(tmp,'control-extension'),controlProfile=path.join(tmp,'control-profile');
    const mainProfile=path.join(tmp,'main-profile');
    await controlCopy(controlDir,plan,o);
    const controlHashes=await files(controlDir);
    report.controlCopyChanged=Object.keys(before).filter(k=>before[k]!==controlHashes[k]).sort();
    assert.deepEqual(report.controlCopyChanged,['background.js','content.js','options.js','privacy-display.html','privacy-display.js']);
    // No-extension browser control: proves baseline/browser-origin possibilities
    // when destination keys recur; cannot reassign unknown production events.
    report.baselineScenarios=[];report.baselineGenerations=[];
    let baselinePid=null,baselineStopped=false;
    for(const generation of ['main','restart']){
      setPhase('baseline-'+generation+'-bootstrap');
      try{
        run=await launch(path.join(tmp,'browser-only-profile'),null,o,plan,()=>phase,origins,observerOriginMs);
        const infos=(await run.cdp.root.send('Target.getTargets')).targetInfos||[];
        const extensionTargets=infos.filter(t=>/^chrome-extension:\/\//.test(t.url||'')).length;
        const noExtensionProof=extensionTargets===0&&run.context.serviceWorkers().every(w=>!w.url().startsWith('chrome-extension:'));
        const restartProof=generation==='restart'&&baselineStopped&&baselinePid!==null&&run.browserPid!==null&&baselinePid!==run.browserPid;
        if(generation==='main')baselinePid=run.browserPid;
        report.baselineGenerations.push({generation,noExtensionProof,extensionTargets,browserPidObserved:run.browserPid!==null,...(generation==='restart'?{restartProof}:{})});
        report.baselineScenarios.push(...await runBaselineScenarios(baselineAdapter(run,origin,restartProof,noExtensionProof),{baseUrl:base,phase:generation,onPhase:name=>setPhase('baseline-'+name)}));
      }catch(e){report.errors.push({phase,reason:safeError(e)});}
      finally{if(run){await stop(run,report.cdpGenerations,'browser-only-'+generation);if(generation==='main')baselineStopped=true;}run=null;}
    }
    report.browserOnly={completed:report.baselineScenarios.length===24,extensionWorkerTargets:report.baselineGenerations.reduce((n,g)=>n+g.extensionTargets,0)};
    // Browser process restarts with the same control profile. Distinct URL
    // controls for each generation; worker target IDs must change.
    for(const generation of ['before','after']){
      setPhase('controls-'+generation);
      try{
        run=await launch(controlProfile,controlDir,o,plan,()=>phase,origins,observerOriginMs,true);
        await phaseControls(run,plan,generation,o,controlRecords);
      }catch(e){report.errors.push({phase,reason:safeError(e)});}
      finally{if(run)await stop(run,report.cdpGenerations,'controls-'+generation);run=null;}
    }
    setPhase('runtime-private-setup');
    try{
      run=await launch(mainProfile,DIST,o,plan,()=>phase,origins,observerOriginMs);
      report.privatePermissionSet=await allowPrivate(run);
    }catch(e){report.errors.push({phase,reason:safeError(e)});}
    finally{if(run)await stop(run,report.cdpGenerations,'runtime-private-setup');run=null;}
    let mainClosed=false;let prevExt=null;let mainWorkerId=null,mainBrowserPid=null;
    for(const generation of ['main','restart']){
      setPhase('runtime-'+generation+'-bootstrap');
      try{
        run=await launch(mainProfile,DIST,o,plan,()=>phase,origins,observerOriginMs);
        const t=await run.cdp.waitTarget(x=>x.type==='service_worker'&&x.url===run.worker.url(),'runtime worker');
        const restartProof=generation==='restart'&&mainClosed&&prevExt===run.extId&&mainWorkerId!==t.info.targetId;
        if(generation==='main'){prevExt=run.extId;mainWorkerId=t.info.targetId;mainBrowserPid=run.browserPid;}
        else{ report.runtimeRestartProof=restartProof;report.runtimeBrowserPidChanged=mainBrowserPid!==null&&run.browserPid!==null&&mainBrowserPid!==run.browserPid;}
        if(generation==='restart')assert(restartProof,'same profile restarted with new worker target');
        const scenarioAdapter=adapter(run,origin,restartProof);
        report.scenarios.push(...await runScenarios(scenarioAdapter,{
          baseUrl:base,phase:generation,onPhase:name=>setPhase('runtime-'+name)}));
        if(generation==='main'){
          report.finalSensitiveProbeRows=await runFinalSensitiveProbe(scenarioAdapter,{url:finalSensitiveURL,onPhase:name=>setPhase('runtime-main-'+name)});
          report.finalRuntimeWorkerCycle=await actualRuntimeWorkerCycle(run,scenarioAdapter,setPhase);
        }
      }catch(e){report.errors.push({phase,reason:safeError(e)});}
      finally{if(run){await stop(run,report.cdpGenerations,'runtime-'+generation);if(generation==='main')mainClosed=true;}run=null;}
    }
    assert.deepEqual(await files(DIST),before,'untouched distribution byte identity');
    report.distribution.unchanged=true;
    report.cdp=aggregateCDP(report.cdpGenerations,controlRecords);
    const netlogGenerations=report.cdpGenerations.map(r=>({generation:r.generation,...r.netlog}));
    report.netlogGenerations=netlogGenerations;report.netlogCleanupAllVerified=netlogGenerations.length>0&&netlogGenerations.every(g=>g.cleanupVerified===true);
    const netlogControls={};
    for(const g of netlogGenerations)for(const [id,c] of Object.entries(g.controls||{}))netlogControls[id]={...c,generation:g.generation};
    report.netlogControls=netlogControls;
    const observed=o.getReport();
    report.observer=observed;
    report.controlRestartProof=controlRecords.length===2&&controlRecords[0].workerTarget!==controlRecords[1].workerTarget;
    report.controlBrowserPidChanged=controlRecords.length===2&&controlRecords.every(r=>r.browserPid!==null)&&controlRecords[0].browserPid!==controlRecords[1].browserPid;
    for(const record of controlRecords){
      report.controls.push({generation:record.generation,executed:record.executed,errors:record.errors,
        rendererOOPIF:record.rendererOOPIF,webFrameOOPIF:record.webFrameOOPIF,workerCycle:record.workerCycle});
    }
    report.controlEvidence=observed.controls.map(c=>{
      const d=report.cdp.control[c.id]||{events:0,sources:{},targetTypes:{},phaseSources:{}};
      const execution=controlRecords.find(x=>c.id.startsWith(x.generation+'-'))?.executed[c.id.split('-').slice(1).join('-')]===true;
      return {...c,execution,cdp:d,expectedCDPSourceSeen:!!d.phaseSources[c.expectedPhase+'/'+c.expectedSource],
        netlog:netlogControls[c.id]||null,
        independentlyObserved:execution&&c.observedViaProxy&&!!d.phaseSources[c.expectedPhase+'/'+c.expectedSource]};
    });
    const essential=new Set(['ordinary','worker','options']);
    report.requiredControlPass=report.controlRestartProof&&report.controlEvidence.filter(c=>essential.has(c.id.split('-')[1])).length===6&&
      report.controlEvidence.filter(c=>essential.has(c.id.split('-')[1])).every(c=>c.independentlyObserved);
    const cycleControls=report.controlEvidence.filter(c=>c.id.includes('-cycle'));
    const oldControls=report.controlEvidence.filter(c=>!c.direct&&!c.id.includes('-cycle')),directControls=report.controlEvidence.filter(c=>c.direct&&!c.id.includes('-cycle'));
    report.additionalControlPass=oldControls.length===12&&oldControls.every(c=>c.independentlyObserved);
    report.directControlEvidence=directControls.map(c=>{const generation=netlogGenerations.find(r=>r.generation===c.expectedPhase);const socket=generation?.socketCorrelation?.directControls?.[c.id]||null;const transportObserved=!!(c.execution&&c.observedDirect&&c.expectedCDPSourceSeen&&socket?.exactTcpSocketLinks===1);return {...c,socket,transportObserved,passed:transportObserved&&socket?.exactRequestSocketLinks===1};});
    report.directControlPass=report.directControlEvidence.length===4&&report.directControlEvidence.every(c=>c.passed);
    report.workerCycleControls=cycleControls.map(c=>{const generation=netlogGenerations.find(r=>r.generation===c.expectedPhase);const socket=generation?.socketCorrelation?.directControls?.[c.id]||null;return {...c,socket,passed:c.direct?!!(c.execution&&c.observedDirect&&c.expectedCDPSourceSeen&&socket?.exactTcpSocketLinks===1&&socket?.exactRequestSocketLinks===1):!!(c.independentlyObserved&&c.netlog?.calibratedProxyReceipts>0)};});
    report.workerCyclePass=controlRecords.length===2&&controlRecords.every(c=>c.workerCycle?.stopped&&c.workerCycle?.instanceChanged)&&report.workerCycleControls.length===4&&report.workerCycleControls.every(c=>c.passed);
    report.baselineCounts=Object.fromEntries(['PASS','FAIL','BLOCKED','N/A'].map(k=>[k,report.baselineScenarios.filter(x=>x.status===k).length]));
    const sumCounts=(predicate)=>Object.entries(report.cdp.counts).reduce((sum,[k,v])=>sum+(predicate(k)?v:0),0);
    report.runtimeExternalExtensionCDP=sumCounts(k=>k.startsWith('runtime-')&&k.includes('/external-extension/'));
    report.runtimeExternalUnknownCDP=sumCounts(k=>k.startsWith('runtime-')&&k.includes('/external-unknown/'));
    report.runtimeUnparsedProxyConnections=observed.proxy.connectionObservations.filter(e=>e.phase.startsWith('runtime-')&&!e.parsedRequests).length;
    report.runtimeMarkerOnExternalProxy=observed.proxy.events.filter(e=>e.phase.startsWith('runtime-')&&e.category==='external-destination-unattributed'&&(e.markerMatches||[]).length).length;
    report.runtimeMarkerOnAnyObservedRequest=[...observed.proxy.events,...observed.loopbackServer.events].filter(e=>e.phase.startsWith('runtime-')&&(e.markerMatches||[]).length).length;
    report.runtimeUnrecognizedLoopbackPaths=observed.proxy.events.filter(e=>e.phase.startsWith('runtime-')&&e.endpoint==='unrecognized-loopback-path').length;
    report.runtimeProxyParserErrors=observed.proxy.connectionObservations.filter(e=>e.phase.startsWith('runtime-')&&e.parseError).length;
    report.runtimeProxyUnattributed=observed.proxy.events.filter(e=>e.phase.startsWith('runtime-')&&
      (e.category==='external-destination-unattributed'||e.category==='unknown'||e.category==='unregistered-loopback')).length;
    // Do not call a partially observed or merely attempted workflow a pass.
    const failures=report.scenarios.filter(s=>s.status!=='PASS');
    report.scenarioCounts=Object.fromEntries(['PASS','FAIL','BLOCKED'].map(k=>[k,report.scenarios.filter(s=>s.status===k).length]));
    const runtimeGenerations=report.cdpGenerations.filter(r=>r.generation.startsWith('runtime-'));
    const runtimeNetlogs=runtimeGenerations.map(r=>r.netlog||{});
    const netSum=(prefix)=>runtimeNetlogs.reduce((n,r)=>n+Object.entries(r.externalRequests||{}).reduce((a,[k,v])=>a+(k.startsWith(prefix+'/')?v:0),0),0);
    report.runtimeNetlogExtensionExternal=netSum('extension-origin');
    report.runtimeNetlogBrowserUIExternal=netSum('browser-ui-origin');
    report.runtimeNetlogUnknownExternal=netSum('unknown')+netSum('ordinary-loopback-origin');
    const mandatoryNetlogControls=report.controlEvidence.filter(c=>essential.has(c.id.split('-')[1]));
    report.netlogEssentialControlPass=mandatoryNetlogControls.length===6&&mandatoryNetlogControls.every(c=>{
      const expected=c.expectedSource==='ordinary-page'?'ordinary-loopback-origin':'extension-origin';
      return c.netlog?.calibratedProxyReceipts>0&&!!c.netlog?.sources[expected];
    });
    const runtimeExternalProxyIds=new Set(observed.proxy.events.filter(e=>e.phase.startsWith('runtime-')&&e.category==='external-destination-unattributed').map(e=>e.seq));
    const provedLinks=runtimeNetlogs.flatMap(r=>r.linkedProxyEvents||[]).filter(x=>x.explicitDependency&&runtimeExternalProxyIds.has(x.proxyEventId)&&['extension-origin','browser-ui-origin'].includes(x.source));
    const repeatedLinkIds=new Set(provedLinks.filter((x,i,a)=>a.findIndex(y=>y.proxyEventId===x.proxyEventId)!==i).map(x=>x.proxyEventId));
    const definiteLinks=provedLinks.filter(x=>!repeatedLinkIds.has(x.proxyEventId));
    report.runtimeProxyNetlogLinkedBrowser=definiteLinks.filter(x=>x.source==='browser-ui-origin').length;
    report.runtimeProxyNetlogLinkedExtension=definiteLinks.filter(x=>x.source==='extension-origin').length;
    report.runtimeProxyStillUnknown=report.runtimeProxyUnattributed-(report.netlogEssentialControlPass?report.runtimeProxyNetlogLinkedBrowser+report.runtimeProxyNetlogLinkedExtension:0);
    // Browser-only same destination AND numeric annotation is corroboration,
    // never origin evidence and never used to subtract unknown transports.
    const baseline={};for(const g of netlogGenerations.filter(r=>r.generation.startsWith('browser-only-')))for(const [k,v] of Object.entries(g.externalRequests||{}))baseline[k]=(baseline[k]||0)+v;
    const baselinePairs=new Set(Object.keys(baseline).map(k=>k.split('/').slice(1).join('/')).filter(k=>!k.endsWith('/no-annotation')));
    report.runtimeNetlogBaselineCorroborated=runtimeNetlogs.reduce((n,r)=>n+Object.entries(r.externalRequests||{}).reduce((m,[k,v])=>m+(baselinePairs.has(k.split('/').slice(1).join('/'))?v:0),0),0);
    const sumTargetFailures=key=>runtimeGenerations.reduce((n,r)=>n+Object.entries(r[key]||{}).reduce((a,[type,v])=>a+(['page','iframe','service_worker','background_page'].includes(type)?v:0),0),0);
    const exactLinks=runtimeNetlogs.flatMap(r=>r.socketCorrelation?.exactTunnelLinks||[]);
    report.runtimeExactSocketTunnelLinks=exactLinks.length;
    report.runtimeExactSocketTunnelBrowserAnnotation=exactLinks.filter(x=>x.browserAnnotation==='browser-autofill-annotation'&&x.source!=='extension-origin').length;
    report.runtimeExactSocketTunnelExtension=exactLinks.filter(x=>x.source==='extension-origin').length;
    report.runtimeUnparsedConnectionsDetailed={};for(const r of runtimeNetlogs)for(const [k,v] of Object.entries(r.socketCorrelation?.unparsedConnections||{}))report.runtimeUnparsedConnectionsDetailed[k]=(report.runtimeUnparsedConnectionsDetailed[k]||0)+v;
    report.runtimeTargetAttachFailures=sumTargetFailures('attachFailures');
    report.runtimeTargetNetworkFailures=sumTargetFailures('networkFailures');
    report.finalSensitiveProbePass=report.finalSensitiveProbeRows?.length===4&&report.finalSensitiveProbeRows.every(r=>r.status==='PASS');
    report.finalRuntimeWorkerCyclePass=report.finalRuntimeWorkerCycle?.status==='PASS';
    report.status=!report.cdpGenerations.length?'BLOCKED':report.runtimeExternalExtensionCDP>0||report.runtimeNetlogExtensionExternal>0||report.runtimeProxyNetlogLinkedExtension>0||report.runtimeExactSocketTunnelExtension>0?'FAIL_EXTERNAL_EXTENSION':
      report.runtimeMarkerOnExternalProxy>0?'FAIL_EXTERNAL_MARKER_ATTEMPT_UNATTRIBUTED':
      !report.requiredControlPass||!report.additionalControlPass||!report.directControlPass||!report.workerCyclePass||!report.finalSensitiveProbePass||!report.finalRuntimeWorkerCyclePass||!report.netlogCleanupAllVerified||!report.runtimeRestartProof||!report.runtimeBrowserPidChanged||!report.controlBrowserPidChanged||report.baselineScenarios.length!==24||report.baselineScenarios.some(r=>['FAIL','BLOCKED'].includes(r.status))||!report.scenarios.length||
      failures.length||report.errors.length||report.runtimeExternalUnknownCDP||report.runtimeProxyStillUnknown||report.runtimeNetlogUnknownExternal||
      report.runtimeMarkerOnAnyObservedRequest||report.runtimeUnrecognizedLoopbackPaths||report.runtimeProxyParserErrors||report.runtimeUnparsedProxyConnections||
      report.runtimeTargetAttachFailures||report.runtimeTargetNetworkFailures?'INCOMPLETE':'PASS_PROXY_AND_CDP_SCOPE';
  }catch(e){
    report.errors.push({phase,reason:safeError(e)});
    if(!report.cdpGenerations.length&&phase.includes('baseline'))report.status='BLOCKED';
  }finally{
    if(run)await stop(run,report.cdpGenerations,phase).catch(()=>{});
    if(o){if(!report.observer)report.observer=o.getReport();await o.close().catch(()=>{});}
    if(tmp){let cleanup=false;try{await fs.rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});try{await fs.lstat(tmp);}catch(e){cleanup=e.code==='ENOENT';}}catch{}
      report.tempCleanupVerified=cleanup;if(!cleanup){report.errors.push({phase:'cleanup',reason:'temporary profile absence not verified'});if(report.status==='PASS_PROXY_AND_CDP_SCOPE')report.status='INCOMPLETE';}}
  }
  return report;
}
if(require.main===module)main().then(async r=>{
  const json=JSON.stringify(r);
  const output=outputPath();if(output)await fs.writeFile(output,json+'\n');
  // Aggregated report only; no external markers, paths, request headers/body,
  // raw browser protocol or console dumps. CI retains even incomplete evidence.
  const summary={...r,observer:r.observer?{controls:r.observer.controls,markerMatchCounts:r.observer.markerMatchCounts,proxy:{counts:r.observer.proxy.counts,endpointCounts:r.observer.proxy.endpointCounts,acceptedConnections:r.observer.proxy.acceptedConnections,unparsedConnections:r.observer.proxy.unparsedConnections,parserErrors:r.observer.proxy.parserErrors},loopbackServer:{counts:r.observer.loopbackServer.counts,endpointCounts:r.observer.loopbackServer.endpointCounts}}:null};
  // Separate log lines avoid runner truncation of one enormous JSON record.
  console.log('[C2-CHROMIUM-SUMMARY] '+JSON.stringify({...summary,scenarios:undefined,cdpGenerations:undefined,netlogGenerations:undefined,netlogControls:undefined,observer:undefined,cdp:undefined,controlEvidence:undefined,directControlEvidence:undefined,workerCycleControls:undefined,baselineScenarios:undefined}));
  console.log('[C2-CHROMIUM-CONTROLS] '+JSON.stringify(r.controlEvidence||[]));
  console.log('[C2-CHROMIUM-SCENARIOS] '+JSON.stringify(r.scenarios||[]));
  console.log('[C2-EGRESS-CHROMIUM-DIRECT] '+JSON.stringify(r.directControlEvidence||[]));
  console.log('[C2-EGRESS-CHROMIUM-CYCLE] '+JSON.stringify(r.workerCycleControls||[]));
  console.log('[C2-EGRESS-CHROMIUM-BASELINE] '+JSON.stringify(r.baselineScenarios||[]));
  console.log('[C2-CHROMIUM-CDP] '+JSON.stringify(r.cdp||{}));
  console.log('[C2-CHROMIUM-NETLOG] '+JSON.stringify(r.netlogGenerations||[]));
  console.log('[C2-CHROMIUM-PROXY] '+JSON.stringify(summary.observer||{}));
  process.exitCode=r.status==='PASS_PROXY_AND_CDP_SCOPE'?0:1;
}).catch(e=>{console.error('[C2-CHROMIUM-FATAL] '+safeError(e));process.exitCode=1;});
module.exports={browserArgs,keyboardKey,controlCopy,createControlPlan,aggregateCDP,until,freshWorkerInstance};
