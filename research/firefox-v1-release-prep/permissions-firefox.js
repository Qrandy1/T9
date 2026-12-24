#!/usr/bin/env node
'use strict';
// Bounded Firefox A/B permission test, no personal profiles, no account, no
// external marker destination. The only A/B runtime delta is manifest.activeTab.
// Driver transport pattern adapted from prior test-only firefox_egress.js.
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
const ADDON='ru-t9@dev.local';
const WIDGET='ru-t9_dev_local-browser-action', BUTTON='ru-t9_dev_local-BAP';
const KEY='127.0.0.1';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function until(fn,label,timeout=20000){const t=Date.now()+timeout;let err;while(Date.now()<t){try{const x=await fn();if(x)return x;}catch(e){err=e;}await wait(100);}throw Error('Timed out: '+label+(err?' ('+err.message.slice(0,120)+')':''));}
async function openPort(){const s=net.createServer().listen(0,KEY);await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;}
async function inventory(dir,relative=''){const rows={};for(const e of (await fs.readdir(path.join(dir,relative),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const rel=path.join(relative,e.name);if(e.isDirectory())Object.assign(rows,await inventory(dir,rel));else if(e.isFile()){const buf=await fs.readFile(path.join(dir,rel));rows[rel]={size:buf.length,sha256:sha(buf)};}else throw Error('unexpected package entry type');}return rows;}
class BiDi{
 constructor(ws){this.ws=ws;this.seq=0;this.pending=new Map();ws.addEventListener('message',({data})=>{const r=JSON.parse(data);if(r.id&&this.pending.has(r.id)){const {resolve,reject,timer}=this.pending.get(r.id);this.pending.delete(r.id);clearTimeout(timer);r.type==='success'?resolve(r.result):reject(new Error('BiDi '+r.error+': '+r.message));}});}
 send(method,params={}){return new Promise((resolve,reject)=>{const id=++this.seq;const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('BiDi timeout '+method));},40000);this.pending.set(id,{resolve,reject,timer});this.ws.send(JSON.stringify({id,method,params}));});}
}
class Marionette{
 constructor(socket){this.socket=socket;this.seq=0;this.pending=new Map();let buf=Buffer.alloc(0);socket.on('data',d=>{buf=Buffer.concat([buf,d]);while(buf.length){const k=buf.indexOf(58);if(k<0)return;const n=Number(buf.subarray(0,k).toString());if(!Number.isSafeInteger(n)||n<0||n>20_000_000)throw Error('Marionette message length');if(buf.length<k+1+n)return;const r=JSON.parse(buf.subarray(k+1,k+1+n));buf=buf.subarray(k+1+n);if(Array.isArray(r)&&this.pending.has(r[1])){const {resolve,reject,timer}=this.pending.get(r[1]);this.pending.delete(r[1]);clearTimeout(timer);r[2]?reject(Error('Marionette '+r[2].error+': '+r[2].message)):resolve(r[3]);}}});}
 send(method,params={}){return new Promise((resolve,reject)=>{const id=++this.seq,encoded=JSON.stringify([0,id,method,params]);const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('Marionette timeout '+method));},40000);this.pending.set(id,{resolve,reject,timer});this.socket.write(Buffer.byteLength(encoded)+':'+encoded);});}
 async chrome(fn,args=[]){const r=await this.send('WebDriver:ExecuteScript',{script:'return ('+fn.toString()+')(...arguments);',args,newSandbox:true});return r.value;}
}
async function localEndpoints(){
 const sockets=new Set();
 const track=s=>{s.on('connection',q=>{sockets.add(q);q.on('close',()=>sockets.delete(q));});return s;};
 const receiver=track(http.createServer((req,res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end('<!doctype html><meta charset=utf-8><title>Synthetic permission fixture</title><textarea id="editor" style="width:400px;height:120px"></textarea>');})).listen(0,KEY);
 await once(receiver,'listening');const origin='http://'+KEY+':'+receiver.address().port;
 const proxy=track(http.createServer((req,res)=>{let u;try{u=new URL(req.url);}catch{}if(!u||u.origin!==origin||req.method!=='GET'){res.writeHead(403);res.end();return;}const q=http.request({hostname:KEY,port:receiver.address().port,path:u.pathname+u.search,method:'GET'},rr=>{res.writeHead(rr.statusCode,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});rr.pipe(res);});q.on('error',()=>{res.writeHead(502);res.end();});q.end();}));proxy.on('connect',(_r,s)=>s.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'));proxy.on('upgrade',(_r,s)=>s.destroy());proxy.listen(0,KEY);await once(proxy,'listening');
 return {origin,url:origin+'/fixture',proxyPort:proxy.address().port,close:async()=>{for(const s of sockets)s.destroy();await Promise.all([receiver,proxy].map(s=>new Promise(r=>s.close(r))));}};
}
async function launch(exe,extensionDir,profile,ep){
 const uuid=randomUUID(),marPort=await openPort(),port=await openPort();
 await fs.mkdir(profile,{recursive:true});
 // Browser test opt-in only, not product storage. Actual allowed-private API and
 // privateBrowsingId are asserted before the private-window actions.
 await fs.writeFile(path.join(profile,'extension-preferences.json'),JSON.stringify({[ADDON]:{permissions:['internal:privateBrowsingAllowed'],origins:[],data_collection:[]}}));
 const prefs={'marionette.port':marPort,'extensions.webextensions.uuids':JSON.stringify({[ADDON]:uuid}),'network.proxy.type':1,'network.proxy.http':KEY,'network.proxy.http_port':ep.proxyPort,'network.proxy.ssl':KEY,'network.proxy.ssl_port':ep.proxyPort,'network.proxy.no_proxies_on':'','network.proxy.allow_hijacking_localhost':true,'network.trr.mode':5,'network.http.http3.enable':false,'network.prefetch-next':false,'network.dns.disablePrefetch':true,'network.http.speculative-parallel-limit':0,'app.update.enabled':false,'browser.safebrowsing.downloads.enabled':false,'browser.safebrowsing.malware.enabled':false,'browser.safebrowsing.phishing.enabled':false,'datareporting.healthreport.uploadEnabled':false,'toolkit.telemetry.enabled':false,'browser.newtabpage.enabled':false,'browser.startup.homepage':'about:blank','browser.startup.page':0};
 await fs.writeFile(path.join(profile,'user.js'),Object.entries(prefs).map(([k,v])=>'user_pref('+JSON.stringify(k)+','+JSON.stringify(v)+');').join('\n'));
 let child,mar,ws,bidi;
 async function close(){try{if(mar)await mar.chrome(function(){Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);return true;},[]);}catch{}if(ws)ws.close();if(mar)mar.socket.destroy();if(child&&child.exitCode===null&&child.signalCode===null){await Promise.race([once(child,'exit').catch(()=>{}),wait(6000)]);if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM');await Promise.race([once(child,'exit').catch(()=>{}),wait(2000)]);if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');}}
 try{
 child=spawn(path.resolve(exe),['--headless','--marionette','--profile',profile,'--remote-debugging-port='+port,'about:blank'],{env:{...process.env,MOZ_REMOTE_ALLOW_SYSTEM_ACCESS:'1'},stdio:['ignore','ignore','pipe']});
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Firefox no WebDriver listener')),30000);let stderr='';child.stderr.on('data',d=>{stderr=(stderr+String(d)).slice(-8192);if(stderr.includes('WebDriver BiDi listening')){clearTimeout(timer);resolve();}});child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',(c,s)=>{clearTimeout(timer);reject(Error('Firefox exited '+c+' '+s));});});
 const sock=await until(async()=>{const s=net.connect(marPort,KEY);try{await once(s,'connect');return s;}catch{s.destroy();return null;}},'Marionette listener',10000);
 mar=new Marionette(sock);const session=await mar.send('WebDriver:NewSession',{webSocketUrl:true});
 const wsURL=new URL(session.capabilities.webSocketUrl);assert.equal(wsURL.hostname,KEY);
 ws=new WebSocket(wsURL);await once(ws,'open');bidi=new BiDi(ws);
 await mar.send('Marionette:SetContext',{value:'chrome'});
 const absent=await mar.chrome(async function(id){const {AddonManager}=ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');return (await AddonManager.getAddonByID(id))===null;},[ADDON]);assert(absent);
 const installed=await bidi.send('webExtension.install',{extensionData:{type:'path',path:extensionDir}});assert.equal(installed.extension,ADDON);
 return {mar,bidi,uuid,version:session.capabilities.browserVersion,buildID:session.capabilities['moz:buildID'],close};
 }catch(e){await close();throw e;}
}
async function evalPage(b,ctx,fn,arg){const expr='(async()=>JSON.stringify({value:await ('+fn.toString()+')('+JSON.stringify(arg??null)+')}))()';const r=await b.bidi.send('script.evaluate',{expression:expr,target:{context:ctx},awaitPromise:true});assert.equal(r.type,'success','page evaluation');return JSON.parse(r.result.value).value;}
async function goto(b,ctx,url){
 if(!url.startsWith('http://127.0.0.1:')&&url!=='about:preferences')throw Error('Non-fixture navigation refused');
 if(url==='about:preferences'||b.privilegedContext===ctx){
  // BiDi denies privileged about: navigation/activation; use the actual
  // selected browser's ordinary chrome loadURI, not a fake content tab.
  await b.mar.send('WebDriver:SwitchToWindow',{handle:ctx,focus:true});
  await b.mar.chrome(function(u){const w=Services.wm.getMostRecentWindow('navigator:browser');w.gBrowser.selectedBrowser.loadURI(Services.io.newURI(u),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});return true;},[url]);
  await until(()=>b.mar.chrome(function(u){const w=Services.wm.getMostRecentWindow('navigator:browser');return w.gBrowser.selectedBrowser.currentURI.spec.startsWith(u);},[url]),'actual chrome navigation');
  b.privilegedContext=url==='about:preferences'?ctx:null;
  if(url!=='about:preferences')await until(()=>evalPage(b,ctx,()=>!!document.getElementById('editor')),'fixture after restricted page');
  await wait(350);return;
 }
 await b.bidi.send('browsingContext.navigate',{context:ctx,url,wait:'complete'});
 await b.bidi.send('browsingContext.activate',{context:ctx});await b.mar.send('WebDriver:SwitchToWindow',{handle:ctx,focus:true});
}
async function newTab(b){return (await b.bidi.send('browsingContext.create',{type:'tab'})).context;}
async function closePopup(b){await b.mar.chrome(function(){const w=Services.wm.getMostRecentWindow('navigator:browser');for(const p of w.document.querySelectorAll('panel'))if(p.querySelector('browser[webextension-view-type="popup"]'))p.hidePopup();return true;});await wait(200);}
async function browserPolicy(b){return b.mar.chrome(async function(id){const w=Services.wm.getMostRecentWindow('navigator:browser'),tab=w.gBrowser.selectedTab,p=WebExtensionPolicy.getByID(id);
 const {OriginControls}=ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs');const {PrivateBrowsingUtils}=ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs');
 const u=w.gBrowser.selectedBrowser.currentURI;
 const state=OriginControls.getState(p,tab);
 return {allUrls:p.allowedOrigins.matchesAllWebUrls,hasActiveTabManifest:p.permissions.includes('activeTab'),hostGranted:p.allowedOrigins.matches(u),policyCanAccess:p.canAccessURI(u),temporaryTabAccess:!!p.extension.tabManager.getWrapper(tab)?.hasActiveTabPermission,originState:state,urlScheme:u.scheme,privateWindow:PrivateBrowsingUtils.isWindowPrivate(w),privateBrowsingId:w.gBrowser.selectedBrowser.browsingContext.originAttributes.privateBrowsingId};
 },[ADDON]);}
async function hostPermission(b,grant){return b.mar.chrome(async function(id,grant){const {ExtensionPermissions}=ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs');const p=WebExtensionPolicy.getByID(id);await ExtensionPermissions[grant?'add':'remove'](id,{permissions:[],origins:['<all_urls>']},p.extension);return {allUrls:p.allowedOrigins.matchesAllWebUrls};},[ADDON,grant]);}
async function findPopup(b){return b.mar.chrome(function(){const w=Services.wm.getMostRecentWindow('navigator:browser'),p=Array.from(w.document.querySelectorAll('browser')).find(q=>q.currentURI?.spec?.endsWith('/popup.html'));return !!(p&&p.browsingContext.currentWindowGlobal&&p.closest('panel')?.state==='open');});}
async function openPopup(b,ctx,expectedButton=null){
 if(b.privilegedContext!==ctx)await b.bidi.send('browsingContext.activate',{context:ctx});await b.mar.send('WebDriver:SwitchToWindow',{handle:ctx,focus:true});
 const located=await b.mar.chrome(function(wid,button){const w=Services.wm.getMostRecentWindow('navigator:browser');let C;try{C=ChromeUtils.importESModule('moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs').CustomizableUI;}catch{C=ChromeUtils.importESModule('resource:///modules/CustomizableUI.sys.mjs').CustomizableUI;}
 C.addWidgetToArea(wid,C.AREA_NAVBAR);const x=w.document.getElementById(button);return !!x&&x.getBoundingClientRect().width>0;
 },[WIDGET,BUTTON]);assert(located,'actual toolbar action button');
 const r=await b.mar.send('WebDriver:FindElement',{using:'css selector',value:'#'+BUTTON});await b.mar.send('WebDriver:ElementClick',{id:Object.values(r.value)[0]});
 await until(()=>findPopup(b),'visible actual extension popup');
 await until(async()=>{const s=await popupState(b);return s.domain!=='—'&&s.badge==='v1.0.0';},'actual popup loaded');
 // Actual popup renders once from tabs.query and again when async storage
 // arrives. Require the exact prior stored preference, with bounded timeout;
 // an incorrect or permanently stale popup still fails.
 if(expectedButton!==null)await until(async()=>{const s=await popupState(b);return !s.disabled&&s.button.includes(expectedButton);},'popup stored preference rendered',5000);
 return await popupState(b);
}
async function popupState(b){return b.mar.chrome(async function(){const w=Services.wm.getMostRecentWindow('navigator:browser');const p=Array.from(w.document.querySelectorAll('browser')).find(q=>q.currentURI?.spec?.endsWith('/popup.html'));if(!p)throw Error('popup unavailable');const a=p.browsingContext.currentWindowGlobal.getActor('MarionetteCommands');
 return a.executeScript("return ({domain:document.getElementById('site-domain').textContent,disabled:document.getElementById('btn-toggle-site').disabled,button:document.getElementById('btn-toggle-site').textContent,status:document.getElementById('status-pill').textContent,badge:document.querySelector('.version').textContent,dict:document.getElementById('dict-meta').textContent});",[],{newSandbox:true});
 });}
async function popupClickSite(b){await b.mar.chrome(async function(){const w=Services.wm.getMostRecentWindow('navigator:browser');const p=Array.from(w.document.querySelectorAll('browser')).find(q=>q.currentURI?.spec?.endsWith('/popup.html'));if(!p)throw Error('popup unavailable');const a=p.browsingContext.currentWindowGlobal.getActor('MarionetteCommands');const found=await a.findElements('css selector','#btn-toggle-site',{all:false,timeout:1000});const caps=new Map([['moz:accessibilityChecks',false],['moz:webdriverClick',true]]);caps.toJSON=()=>Object.fromEntries(caps);await a.clickElement(found[0],caps);return true;});await wait(450);return popupState(b);}
async function openOptions(b){const url='moz-extension://'+b.uuid+'/options.html';await b.mar.chrome(function(u){const w=Services.wm.getMostRecentWindow('navigator:browser');const t=w.gBrowser.addTab(u,{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});w.gBrowser.selectedTab=t;return true;},[url]);return until(async()=>{const t=await b.bidi.send('browsingContext.getTree',{maxDepth:1});return t.contexts.find(c=>c.url===url)?.context;},'actual options');}
async function readProductState(b,opt){return evalPage(b,opt,async()=>{const api=globalThis.browser||globalThis.chrome;const x=await api.storage.local.get(['siteFilterMode','disabledSites','allowedSites','enabled']);return {mode:x.siteFilterMode??'blacklist',disabledSites:[...(x.disabledSites||[])],allowedSites:[...(x.allowedSites||[])],enabled:x.enabled!==false};});}
async function dictReady(b,opt){return evalPage(b,opt,async()=>{const api=globalThis.browser||globalThis.chrome;const r=await api.runtime.sendMessage({type:'T9_STATS',waitSymSpell:true});return {ok:r?.ok,totalWords:r?.totalWords,privateAllowed:await api.extension.isAllowedIncognitoAccess()};});}
async function typeCorrection(b,ctx,wanted,{allowMismatch=false}={}){
 const domBefore=await evalPage(b,ctx,()=>({readyState:document.readyState,extensionHost:!!document.getElementById('ru-t9-extension-host')}));
 const r=await b.bidi.send('script.evaluate',{expression:'document.getElementById("editor")',target:{context:ctx},awaitPromise:false});assert(r.result?.sharedId);
 await b.bidi.send('input.performActions',{context:ctx,actions:[{type:'pointer',id:'mouse',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',x:0,y:0,duration:0,origin:{type:'element',element:{sharedId:r.result.sharedId}}},{type:'pointerDown',button:0},{type:'pointerUp',button:0}]}]});
 // Real input; earlier runtime checks use this known typo. Compare normalized
 // case only (default capitalization is independent of permission toggling).
 const actions=[];for(const value of 'првиет'){actions.push({type:'keyDown',value},{type:'keyUp',value},{type:'pause',duration:40});}
 actions.push({type:'keyDown',value:' '},{type:'keyUp',value:' '});
 await b.bidi.send('input.performActions',{context:ctx,actions:[{type:'key',id:'keyboard',actions}]});
 await wait(1000);const value=await evalPage(b,ctx,()=>document.getElementById('editor').value);
 const corrected=value.toLowerCase()==='привет ',raw=value.toLowerCase()==='првиет ';
 const domAfter=await evalPage(b,ctx,()=>({readyState:document.readyState,extensionHost:!!document.getElementById('ru-t9-extension-host')}));
 const matches=wanted?corrected:raw;if(!allowMismatch)assert(matches,'effective content: expected '+(wanted?'corrected':'unaltered')+', got '+JSON.stringify(value));
 return {corrected,raw,matches,domBefore,domAfter};
}
async function privateTab(b,opt){
 const before=(await b.bidi.send('browsingContext.getTree',{maxDepth:1})).contexts.map(c=>c.context);
 const proof=await evalPage(b,opt,async()=>{const api=globalThis.browser||globalThis.chrome;const w=await api.windows.create({url:'about:blank',incognito:true});return {incognito:w.incognito,tabs:w.tabs.map(t=>({incognito:t.incognito,cookieStoreId:t.cookieStoreId})),allowed:await api.extension.isAllowedIncognitoAccess()};});
 assert(proof.allowed&&proof.incognito&&proof.tabs.some(t=>t.incognito&&t.cookieStoreId==='firefox-private'));
 const ctx=await until(async()=>{const t=await b.bidi.send('browsingContext.getTree',{maxDepth:1});return t.contexts.find(c=>!before.includes(c.context))?.context;},'actual private tab');
 return {ctx,proof};
}
async function runCase(exe,dist,ep,root,variant){
 let b,opt,p,seq=0;const rows=[];
 const row=(name,data)=>{rows.push({name,status:'PASS',...data});console.error('PASS '+variant+' '+name);};
 let phase='launch';
 const run={variant,rows,status:'INCOMPLETE'};
 try{
 b=await launch(exe,dist,path.join(root,'profile-'+variant+'-'+randomUUID()),ep);
 run.browser=b.version;run.buildID=b.buildID;
 opt=await openOptions(b);const ready=await dictReady(b,opt);assert(ready.ok&&ready.totalWords>0&&ready.privateAllowed);row('actual-engine-ready',ready);
 p=await newTab(b);const fresh=async()=>goto(b,p,ep.url+'?case='+(++seq));
 let pol,s;
 phase='granted-content';await fresh();pol=await browserPolicy(b);assert(pol.allUrls&&pol.hostGranted&&pol.policyCanAccess&&!pol.privateWindow&&pol.hasActiveTabManifest===(variant==='with-activeTab'));row(phase,{policy:pol,...await typeCorrection(b,p,true)});
 phase='granted-toggle-disable';s=await openPopup(b,p);assert.equal(s.domain,KEY);assert(!s.disabled&&s.button.includes('Отключить'));s=await popupClickSite(b);assert(s.button.includes('Включить'));await closePopup(b);const storedDisable=await until(async()=>{const x=await readProductState(b,opt);return x.disabledSites.includes(KEY)&&x;},'native disabledSites persisted');await fresh();row(phase,{popup:s,storage:storedDisable,...await typeCorrection(b,p,false)});
 phase='granted-toggle-enable';s=await openPopup(b,p,'Включить');assert.equal(s.domain,KEY);assert(!s.disabled&&s.button.includes('Включить'));s=await popupClickSite(b);assert(s.button.includes('Отключить'));await closePopup(b);const storedEnable=await until(async()=>{const x=await readProductState(b,opt);return !x.disabledSites.includes(KEY)&&x;},'native disabledSites removed');await fresh();
 if(process.env.T9_PERMISSION_GRANT_DIAGNOSTIC==='1'){
  const policy=await browserPolicy(b);const immediate=await typeCorrection(b,p,true,{allowMismatch:true});
  if(immediate.matches)row(phase,{popup:s,storage:storedEnable,policy,immediate});
  else {rows.push({name:phase,status:'FAIL',popup:s,storage:storedEnable,policy,immediate});console.error('FAIL '+variant+' '+phase+' immediate correction mismatch');}
  // Diagnostic evidence only: wait; don't turn an immediate failure green.
  await wait(2000);const late=await evalPage(b,p,()=>({valueClass:document.getElementById('editor').value.toLowerCase()==='привет '?'corrected':document.getElementById('editor').value.toLowerCase()==='првиет '?'raw':'other',extensionHost:!!document.getElementById('ru-t9-extension-host')}));
  await b.bidi.send('input.performActions',{context:p,actions:[{type:'key',id:'keyboard',actions:[{type:'keyDown',value:'\uE009'},{type:'keyDown',value:'a'},{type:'keyUp',value:'a'},{type:'keyUp',value:'\uE009'},{type:'keyDown',value:'\uE003'},{type:'keyUp',value:'\uE003'}]}]});
  const settled=await typeCorrection(b,p,true,{allowMismatch:true});rows.push({name:'same-page-settled-diagnostic-not-retroactive-pass',status:'DIAGNOSTIC',late,settled,policy:await browserPolicy(b),storage:await readProductState(b,opt)});
  run.status=immediate.matches?'PASS-TARGETED':'INCOMPLETE';return run;
 }
 row(phase,{popup:s,storage:storedEnable,...await typeCorrection(b,p,true)});
 phase='restricted-page';await goto(b,p,'about:preferences');s=await openPopup(b,p);assert(s.disabled&&s.domain==='Системная страница'&&s.button==='Недоступно на этой странице');await closePopup(b);row(phase,{popup:s,policy:await browserPolicy(b),storage:await readProductState(b,opt)});
 phase='host-revoke';assert.equal((await hostPermission(b,false)).allUrls,false);await fresh();pol=await browserPolicy(b);assert(!pol.hostGranted&&!pol.allUrls&&!pol.policyCanAccess&&!pol.temporaryTabAccess);row(phase,{policy:pol,...await typeCorrection(b,p,false)});
 phase='revoked-host-popup-user-action';await fresh();const beforeGrant=await browserPolicy(b);assert(!beforeGrant.hostGranted&&!beforeGrant.temporaryTabAccess);s=await openPopup(b,p);assert.equal(s.domain,KEY);assert(!s.disabled&&s.button.includes('Отключить'));const afterGrant=await browserPolicy(b);assert(!afterGrant.hostGranted&&!afterGrant.allUrls&&afterGrant.temporaryTabAccess);s=await popupClickSite(b);assert(s.button.includes('Включить'));await closePopup(b);const storedRevoked=await until(async()=>{const x=await readProductState(b,opt);return x.disabledSites.includes(KEY)&&x;},'revoked-host stored toggle');row(phase,{beforeGrant,afterGrant,popup:s,storage:storedRevoked,explicitTemporaryAccess:true});
 phase='revoked-host-popup-restore';s=await openPopup(b,p,'Включить');assert.equal(s.domain,KEY);assert(!s.disabled&&s.button.includes('Включить'));s=await popupClickSite(b);assert(s.button.includes('Отключить'));await closePopup(b);const storedRestore=await until(async()=>{const x=await readProductState(b,opt);return !x.disabledSites.includes(KEY)&&x;},'revoked-host stored restore');await fresh();pol=await browserPolicy(b);assert(!pol.hostGranted&&!pol.temporaryTabAccess);row(phase,{popup:s,storage:storedRestore,afterNavigation:pol,...await typeCorrection(b,p,false)});
 phase='host-regrant';assert.equal((await hostPermission(b,true)).allUrls,true);await fresh();pol=await browserPolicy(b);assert(pol.hostGranted&&pol.policyCanAccess);s=await openPopup(b,p);assert.equal(s.domain,KEY);assert(!s.disabled&&s.button.includes('Отключить'));await closePopup(b);row(phase,{policy:pol,popup:s,...await typeCorrection(b,p,true)});
 phase='private-granted';const priv=await privateTab(b,opt);p=priv.ctx;await fresh();pol=await browserPolicy(b);assert(pol.privateWindow&&pol.privateBrowsingId===1&&pol.hostGranted);s=await openPopup(b,p);assert.equal(s.domain,KEY);assert(!s.disabled&&s.button.includes('Отключить'));await closePopup(b);row(phase,{privateProof:priv.proof,policy:pol,popup:s,...await typeCorrection(b,p,true)});
 phase='private-toggle-disable';s=await openPopup(b,p);s=await popupClickSite(b);assert(s.button.includes('Включить'));await closePopup(b);const privDisable=await until(async()=>{const x=await readProductState(b,opt);return x.disabledSites.includes(KEY)&&x;},'private explicit site preference stored');await fresh();row(phase,{popup:s,storage:privDisable,policy:await browserPolicy(b),...await typeCorrection(b,p,false)});
 phase='private-toggle-enable';s=await openPopup(b,p,'Включить');s=await popupClickSite(b);assert(s.button.includes('Отключить'));await closePopup(b);const privEnable=await until(async()=>{const x=await readProductState(b,opt);return !x.disabledSites.includes(KEY)&&x;},'private explicit site preference restored');await fresh();row(phase,{popup:s,storage:privEnable,policy:await browserPolicy(b),...await typeCorrection(b,p,true)});
 run.status='PASS';
 }catch(e){rows.push({name:phase,status:'FAIL',reason:String(e.message||e).slice(0,260)});console.error('FAIL '+variant+' '+phase+': '+String(e.message||e));}
 finally{if(b)await b.close();}
 return run;
}
(async()=>{
 const dist=path.resolve(process.env.T9_FIREFOX_DIST||path.join(__dirname,'../../dist/firefox'));
 const paths=process.argv.slice(2);assert(paths.length,'Pass one or more official Firefox executable paths');
 const expected=await inventory(dist);const manifestText=await fs.readFile(path.join(dist,'manifest.json'),'utf8');const manifest=JSON.parse(manifestText);
 assert.equal(manifest.version,'1.0.0');assert(manifest.permissions.includes('activeTab'));
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'t9-amo-permissions-')),ep=await localEndpoints(),runs=[];
 try{
 const candidate=path.join(tmp,'without-activeTab');await fs.cp(dist,candidate,{recursive:true});const m={...manifest,permissions:manifest.permissions.filter(x=>x!=='activeTab')};const candidateText=process.env.T9_PERMISSION_SERIALIZED_AB==='1'?JSON.stringify(m,null,2)+'\n':manifestText.replace('"storage",\n    "activeTab"','"storage"');assert.deepEqual(JSON.parse(candidateText),m,'exact semantic activeTab-only delta');await fs.writeFile(path.join(candidate,'manifest.json'),candidateText);
 const candidateInventory=await inventory(candidate);const changes=Object.keys(expected).filter(k=>expected[k].sha256!==candidateInventory[k]?.sha256);assert.deepEqual(changes,['manifest.json']);
 for(const exe of paths){console.error('Firefox path selected: '+path.basename(path.dirname(path.dirname(exe))));for(const [variant,source] of [['with-activeTab',dist],['without-activeTab',candidate]])runs.push(await runCase(exe,source,ep,tmp,variant));}
 const after=await inventory(dist);assert.deepEqual(after,expected,'original package bytes unchanged');const candidateAfter=await inventory(candidate);assert.deepEqual(candidateAfter,candidateInventory,'candidate package bytes unchanged');
 const result={schema:'t9-firefox-v1-permissions-probe-1',baseline:manifest.permissions,candidate:m.permissions,delta:changes,baselineManifestSha256:expected['manifest.json'].sha256,candidateManifestSha256:candidateInventory['manifest.json'].sha256,package:expected,packageUntouched:true,variants:runs,limitations:['Temporary add-on in disposable profile only; not signed AMO install or update.','Native headless WebDriver toolbar action and remote popup Marionette actor perform actual popup handler click. Browser host grant/revoke uses native ExtensionPermissions service and actual policy readback, not human click in about:addons.','Private access opt-in initialized in disposable browser profile; actual browser private state and allow flag verified.','Loopback HTTP fixture with deny external HTTP/CONNECT/upgrade; not a new whole-network audit. Firefox origin controls and tabs access behavior may differ on other versions, managed policies or unsupported URI schemes.']};
 process.stdout.write(JSON.stringify(result,null,2)+'\n');if(runs.some(r=>!['PASS','PASS-TARGETED'].includes(r.status)))process.exitCode=1;
 }finally{await ep.close();await fs.rm(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
