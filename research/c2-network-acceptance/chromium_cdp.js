'use strict';
// Browser-root CDP discovery + per-target Network domain. Browser-level HTTP proxy
// starts before launch; this observer is complementary and begins after launch.
// No request bodies, URL paths, headers, stack strings or hostnames are retained.
const {setTimeout: delay} = require('node:timers/promises');
const TYPES = new Set(['page','iframe','service_worker','background_page','worker','shared_worker','webview']);
const safeType = t => TYPES.has(t) ? t : 'other';
const extensionOrigin = value => {
  try {
    const u = new URL(value);
    return u.protocol === 'chrome-extension:' && /^[a-p]{32}$/.test(u.hostname) ? u.hostname : null;
  } catch {return null;}
};
function initiatorExtensionIds(initiator) {
  const values = [initiator?.url];
  let stack = initiator?.stack;
  for (let depth=0; stack && depth<16; depth++, stack=stack.parent)
    for (const f of (stack.callFrames || []).slice(0,200)) values.push(f.url);
  return [...new Set(values.map(extensionOrigin).filter(Boolean))];
}
function schemeGroup(value) {
  try {
    const u = new URL(value);
    if (['http:','https:','ws:','wss:'].includes(u.protocol))
      return ['127.0.0.1','localhost','[::1]'].includes(u.hostname) ? 'loopback' : 'external';
    if (u.protocol === 'chrome-extension:') return 'packaged-resource';
    if (['data:','blob:','about:','file:','chrome:','devtools:','chrome-untrusted:'].includes(u.protocol)) return 'local-internal';
    return 'unknown';
  } catch {return 'unknown';}
}
function sourceFor(row, extId) {
  if (extId && row.targetExt === extId) {
    if (row.type === 'service_worker' || row.type === 'background_page') return 'extension-worker';
    if (row.type === 'iframe') return 'extension-iframe';
    if (row.type === 'page') return 'extension-page';
    return 'extension-other';
  }
  if (extId && row.documentExt === extId) return 'extension-iframe';
  if (extId && row.initiatorExt.includes(extId)) return 'extension-content';
  if (row.browserUI && !row.targetExt && !row.documentExt && !row.initiatorExt.length) return 'browser-ui';
  if ((row.type === 'page' || row.type === 'iframe') && row.fixturePage && !row.initiatorExt.length)
    return 'ordinary-page';
  return 'unknown';
}
function categoryFor(row, extId) {
  if (row.destination !== 'external') return row.destination;
  const source = sourceFor(row, extId);
  if (source.startsWith('extension-')) return 'external-extension';
  if (source === 'browser-ui') return 'external-browser';
  // A page-world event can be the side effect of a content script (e.g. DOM
  // insertion). Don't attribute an external request merely from a web target.
  return 'external-unknown';
}

async function startChromiumCDP(context, observer, {phase, controlURLs, fixtureOrigins}) {
  const root = await context.browser().newBrowserCDPSession();
  const targets = new Map(), sessions = new Map(), pending = new Map(), rows = [];
  const attempt = new Set(), retries = new Map(), attachFailures = {}, networkFailures = {}, seenTargets = {}, detachments = {};
  const requestIDs = new Set();
  let extId=null, seq=0, closing=false, stopped=false, scanBusy=false;
  const count = (obj,k) => {obj[k]=(obj[k]||0)+1;};
  const getInfo = session => targets.get(session.targetId) || session.info;
  function send(sessionId, method, params={}) {
    if (closing) return Promise.reject(Error('CDP session closed'));
    return new Promise((resolve,reject) => {
      const id=++seq, key=sessionId+':'+id;
      const timer=setTimeout(()=>{pending.delete(key);reject(Error('CDP response timeout: '+method));},10000);
      pending.set(key,{resolve,reject,timer});
      root.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})})
        .catch(err=>{const p=pending.get(key);if(!p)return;pending.delete(key);clearTimeout(p.timer);reject(err);});
    });
  }
  function record(s, method, params) {
    const info=getInfo(s), p=params||{};
    const url = method==='Network.requestWillBeSent' ? p.request?.url : p.url;
    if (!url) return;
    // One observer row per target/request/hop; repeated attachements are deduped.
    // Redirect hops are distinct when their URL changes; only hop identity is
    // transiently hashed by the same destination key/path-free context below.
    const group=schemeGroup(url);
    const dedupe=s.targetId+':'+method+':'+(p.requestId||'')+':'+(p.timestamp||'');
    if(requestIDs.has(dedupe))return;
    requestIDs.add(dedupe);
    const fixture = value => { try {return fixtureOrigins.includes(new URL(value).origin);}catch{return false;} };
    const browserUI = value => /^chrome(?:-untrusted)?:\/\//.test(value||'');
    const control=method==='Network.requestWillBeSent'&&String(p.request?.method||'').toUpperCase()!=='OPTIONS'?controlURLs.get(url):null;
    rows.push({phase:phase(), method:method.replace('Network.',''), type:safeType(info.type),
      destination:group, targetExt:extensionOrigin(info.url), documentExt:extensionOrigin(p.documentURL),
      initiatorExt:initiatorExtensionIds(p.initiator),
      browserUI:browserUI(info.url)||browserUI(p.documentURL),
      fixturePage:fixture(info.url)||fixture(p.documentURL),
      control:control||null, destinationKey:group==='external'?observer.keyForUrl(url):null});
  }
  root.on('Target.targetCreated', e=>{targets.set(e.targetInfo.targetId,e.targetInfo);void attach(e.targetInfo);});
  root.on('Target.targetInfoChanged', e=>{targets.set(e.targetInfo.targetId,e.targetInfo);void attach(e.targetInfo);});
  root.on('Target.targetDestroyed', e=>targets.delete(e.targetId));
  root.on('Target.attachedToTarget', e=>{targets.set(e.targetInfo.targetId,e.targetInfo);void setup(e.sessionId,e.targetInfo,e.waitingForDebugger);});
  root.on('Target.detachedFromTarget', e=>{
    const prior=sessions.get(e.sessionId);
    if(prior){count(detachments,safeType(prior.info.type));attempt.delete(prior.targetId);}
    sessions.delete(e.sessionId);
    for(const [key,p] of pending)if(key.startsWith(e.sessionId+':')){
      pending.delete(key);clearTimeout(p.timer);p.reject(Error('CDP target detached'));
    }
  });
  root.on('Target.receivedMessageFromTarget', event=>{
    let msg;try{msg=JSON.parse(event.message);}catch{return;}
    if(msg.id!==undefined){
      const key=event.sessionId+':'+msg.id,p=pending.get(key);
      if(!p)return;pending.delete(key);clearTimeout(p.timer);
      if(msg.error)p.reject(Error('CDP command rejected: '+(msg.error.code||'unknown')));else p.resolve(msg.result);
    }else if(['Network.requestWillBeSent','Network.webSocketCreated','Network.webTransportCreated'].includes(msg.method)){
      const s=sessions.get(event.sessionId);
      if(s && s.capture) record(s,msg.method,msg.params);
    }
  });
  async function setup(sessionId, info, waiting) {
    if(sessions.has(sessionId)||closing)return;
    const duplicate=[...sessions.values()].some(s=>s.targetId===info.targetId&&s.capture);
    const s={sessionId,targetId:info.targetId, info, capture:TYPES.has(info.type)&&!duplicate,network:false};
    sessions.set(sessionId,s);
    if(s.capture)try{
      await send(sessionId,'Network.enable');
      s.network=true;count(seenTargets,safeType(info.type));
    }catch{count(networkFailures,safeType(info.type));s.capture=false;attempt.delete(info.targetId);
      if(!closing)await root.send('Target.detachFromTarget',{sessionId}).catch(()=>{});}
    // waitForDebuggerOnStart is intentionally false (automatic attachment must
    // not perturb production execution), but tolerate a paused target.
    if(waiting)await send(sessionId,'Runtime.runIfWaitingForDebugger').catch(()=>{});
  }
  async function attach(info) {
    if(closing||!TYPES.has(info.type)||attempt.has(info.targetId)||(retries.get(info.targetId)||0)>=4||[...sessions.values()].some(s=>s.targetId===info.targetId&&s.capture))return;
    attempt.add(info.targetId);retries.set(info.targetId,(retries.get(info.targetId)||0)+1);
    try{
      const a=await root.send('Target.attachToTarget',{targetId:info.targetId,flatten:false});
      await setup(a.sessionId,info,false);
    }catch{
      if(!closing)count(attachFailures,safeType(info.type));
    }finally{attempt.delete(info.targetId);}
  }
  async function scan() {
    if(scanBusy||closing)return;
    scanBusy=true;
    try{
      const r=await root.send('Target.getTargets');
      for(const info of r.targetInfos){targets.set(info.targetId,info);void attach(info);}
    }catch{}finally{scanBusy=false;}
  }
  await root.send('Target.setDiscoverTargets',{discover:true});
  // Browser-root automatic attachment plus explicit discovery of OOPIFs/workers.
  // Some browser builds attach only tab/page children automatically; poll/attach
  // discovers live worker and frame targets independently.
  let autoAttach=true;
  try {await root.send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:false,flatten:false});}
  catch {autoAttach=false;}
  await scan();
  const poll=setInterval(()=>{void scan();},200);
  async function waitTarget(predicate, label, timeout=15000) {
    const end=Date.now()+timeout;
    do{
      await scan();
      const session=[...sessions.values()].find(s=>s.network&&predicate(getInfo(s)));
      if(session)return {sessionId:session.sessionId,info:getInfo(session),send:(m,p)=>send(session.sessionId,m,p)};
      await delay(50);
    }while(Date.now()<end);
    throw Error('CDP target unavailable: '+label);
  }
  function setExtensionId(id){if(!/^[a-p]{32}$/.test(id))throw Error('invalid extension id');extId=id;}
  function report() {
    const counts={}, control={}, externalByDestination={};
    for(const row of rows){
      const source=sourceFor(row,extId),category=categoryFor(row,extId);
      count(counts,[row.phase,category,source,row.type,row.method].join('/'));
      if(row.control){
        const c=control[row.control]||={events:0,sources:{},targetTypes:{},phaseSources:{}};
        c.events++;count(c.sources,source);count(c.targetTypes,row.type);count(c.phaseSources,row.phase+'/'+source);
      }
      if(row.destination==='external'){
        const dest=row.destinationKey||'unmatched';
        const k=[row.phase,category,source,dest].join('/');
        count(externalByDestination,k);
      }
    }
    return {autoAttach,counts,control,externalByDestination,seenTargets,attachFailures,networkFailures,detachments,
      note:'CDP attached after launch; startup pre-attach covered by deny proxy only. Events are scoped to discovered targets; proxy external attempts without certain CDP attribution remain unknown.'};
  }
  async function close(){
    if(stopped)return;stopped=true;closing=true;clearInterval(poll);
    for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP observer closed'));}pending.clear();
    // Closing observer connection removes its debugger attachments. The browser
    // itself is closed separately; do not close arbitrary targets.
    await root.detach().catch(()=>{});
  }
  return {setExtensionId,waitTarget,report,close,root, send};
}
module.exports={startChromiumCDP,schemeGroup,sourceFor,categoryFor,extensionOrigin,initiatorExtensionIds};
