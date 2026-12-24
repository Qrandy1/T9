#!/usr/bin/env node
'use strict';
// Usage: node firefox_release_smoke.js OLD_DIST NEW_DIST FIREFOX_BIN EVIDENCE_JSON
// Native Firefox WebDriver BiDi, unmodified unpacked runtime; synthetic local pages only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const {once} = require('node:events');
const {spawn} = require('node:child_process');
const {createHash} = require('node:crypto');
const {setTimeout: delay} = require('node:timers/promises');
const [oldInput,newInput,firefox,output] = process.argv.slice(2);
assert(oldInput && newInput && firefox && output, 'OLD_DIST NEW_DIST FIREFOX_BIN EVIDENCE_JSON required');
const oldDir=path.resolve(oldInput), newDir=path.resolve(newInput);
function sha(bytes){return createHash('sha256').update(bytes).digest('hex');}
function receipt(dir){const entries=fs.readdirSync(dir,{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>path.relative(dir,path.join(x.parentPath||x.path,x.name))).sort(); return Object.fromEntries(entries.map(f=>[f,sha(fs.readFileSync(path.join(dir,f)))]));}
const evidence={runtime:{old:receipt(oldDir),candidate:receipt(newDir)},browserVersions:[],results:[],limitations:['Earlier attempts used spellcheck=false, an intentional sensitive-field exclusion in src/content/02_dom_and_tokens.js:116. They do not prove ordinary functionality or consent-dependent suppression; preserved separately. The final ordinary textarea lacks sensitive hints.', 'Temporary unsigned add-on installation/update via native WebDriver BiDi; not signed AMO install/update. No broad C2 or Chromium. Firefox BiDi rejects native activation of privileged extension tabs; actual options DOM controls invoked via script clicks, with real browser API and storage readback. Synthetic webpage typing uses native BiDi key input.']};
function pass(name,details={}){evidence.results.push({name,status:'PASS',...details});console.log('PASS',name);}
async function waitFor(fn,label,ms=45000){const end=Date.now()+ms;let last;while(Date.now()<end){try{last=await fn();if(last)return last;}catch(e){last=String(e);}await delay(200);}throw Error('Timed out '+label+' last='+JSON.stringify(last));}
async function launch(profile){
  const child=spawn(firefox,['-headless','-no-remote','-profile',profile,'--remote-debugging-port=0','about:blank'],{env:{...process.env,MOZ_REMOTE_ALLOW_SYSTEM_ACCESS:'1'},stdio:['ignore','ignore','pipe']});
  let ws, serial=0, stderr='';const exited=once(child,'exit');
  child.stderr.on('data',d=>{stderr=(stderr+String(d)).slice(-16000);});
  const close=async()=>{if(ws?.readyState===1){try{ws.send(JSON.stringify({id:++serial,method:'browser.close',params:{}}));}catch{}}if(child.exitCode===null){await Promise.race([exited,delay(2500)]);if(child.exitCode===null)child.kill();}ws?.close();await exited;};
  try{
    const endpoint=await waitFor(()=>/WebDriver BiDi listening on (ws:\/\/127\.0\.0\.1:\d+)/.exec(stderr)?.[1], 'Firefox startup',30000);
    ws=new WebSocket(endpoint+'/session');await once(ws,'open',{signal:AbortSignal.timeout(10000)});
    async function send(method,params={}){const id=++serial;ws.send(JSON.stringify({id,method,params}));while(true){const [event]=await once(ws,'message',{signal:AbortSignal.timeout(30000)});const reply=JSON.parse(event.data);if(reply.id!==id)continue;assert.equal(reply.type,'success',event.data);return reply.result;}}
    const {capabilities}=await send('session.new',{capabilities:{}});evidence.browserVersions.push(capabilities.browserVersion);
    const getTree=()=>send('browsingContext.getTree',{}).then(r=>r.contexts);
    async function ev(context,expr){const res=await send('script.evaluate',{target:{context},awaitPromise:true,expression:`(async()=>JSON.stringify(await (${expr})))()`});assert(!res.exceptionDetails,JSON.stringify(res.exceptionDetails));return JSON.parse(res.result.value??'null');}
    async function install(dir){const r=await send('webExtension.install',{extensionData:{type:'path',path:dir}});assert.equal(r.extension,'ru-t9@dev.local');return r.extension;}
    async function click(context,selector){const ext=await ev(context,`location.protocol==='moz-extension:'`);if(ext){assert(await ev(context,`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled||!e.getBoundingClientRect().width)return false;e.click();return true;})()`),'unavailable UI control '+selector);return;}await send('browsingContext.activate',{context});const pt=await ev(context,`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();if(!r.width||!r.height)return null;return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`);assert(pt,'missing/disabled '+selector);await send('input.performActions',{context,actions:[{type:'pointer',id:'mouse',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',x:pt.x,y:pt.y,duration:20},{type:'pointerDown',button:0},{type:'pointerUp',button:0}]}]});}
    async function keys(context,...values){for(const value of values){await send('input.performActions',{context,actions:[{type:'key',id:'keyboard',actions:[{type:'keyDown',value},{type:'keyUp',value}]}]});await delay(35);}}
    async function tab(url){const {context}=await send('browsingContext.create',{type:'tab'});await send('browsingContext.navigate',{context,url,wait:'complete'});return context;}
    async function disclosure(){return waitFor(async()=>{const t=(await getTree()).find(x=>/^moz-extension:.*\/options\.html#disclosure$/.test(x.url));return t&&await ev(t.context,`!!document.querySelector('#disclosure-basic:enabled')`)&&t;},'first-run disclosure');}
    const state=context=>ev(context,`browser.runtime.sendMessage({type:'T9_DISCLOSURE_STATE'})`);
    async function choose(context,mode){await waitFor(()=>ev(context,`!!document.querySelector('#disclosure-${mode}:enabled')`),'choice enabled');await click(context,'#disclosure-'+mode);return waitFor(async()=>{const s=await state(context);return s.mode===mode&&s.ok&&s;},'disclosure '+mode);}
    return {send,ev,getTree,install,click,keys,tab,disclosure,state,choose,close};
  }catch(e){await close();throw e;}
}
const KEY={tab:'\uE004',enter:'\uE007',backspace:'\uE003',ctrl:'\uE009'};
async function field(b,context,selector,text){await b.click(context,selector);await b.keys(context,...text);}
async function edit(b,url,word){const p=await b.tab(url);await delay(350);await field(b,p,'#editor',word);return p;}
async function editor(b,p){return b.ev(p,`(()=>{const e=document.querySelector('#editor');return {value:e.value,start:e.selectionStart,end:e.selectionEnd};})()`);}
async function correction(b,url,active){const p=await edit(b,url,active?'это првиет ':'првиет ');if(active){let last;let val;try{val=await waitFor(async()=>{const r=await editor(b,p);last=r;return r.value.toLowerCase()==='это привет '&&r;},'live mid-sentence autocorrection');}catch(e){throw Error(e.message+' final editor='+JSON.stringify(last));}assert.equal(val.start,val.value.length);assert.equal(val.end,val.value.length);return val;}await delay(1200);const val=await editor(b,p);assert.equal(val.value,'првиет ');return val;}
async function ghost(b,url){const prefix='прогр',p=await edit(b,url,prefix);let last;let hint;try{hint=await waitFor(async()=>{const t=(await b.getTree()).find(x=>x.context===p);const open=await b.ev(p,`(()=>{const h=document.getElementById('ru-t9-extension-host');const popup=h?.shadowRoot?.querySelector('.t9-popup.is-open[data-ghost-mode="inline"]');const frame=h?.shadowRoot?.querySelector('.t9-private-display');return !!(popup&&frame&&frame.getBoundingClientRect().width>0&&frame.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));})()`);last={open,text:(await editor(b,p)).value,children:t?.children?.map(c=>c.url)};if(!open)return false;const renderer=t?.children?.find(x=>/^moz-extension:.*\/privacy-display\.html/.test(x.url));if(!renderer)return false;const s=await b.ev(renderer.context,`document.getElementById('t9-private-announcement')?.textContent||''`);return s&&s.toLowerCase().startsWith(prefix)&&s.length>prefix.length&&s;},'Ghost renderer '+prefix);}catch(e){throw Error(e.message+' observation='+JSON.stringify(last));}await b.keys(p,KEY.tab);const val=await waitFor(async()=>{const r=await editor(b,p);return r.value.toLowerCase()===hint.toLowerCase()+' '&&r;},'Ghost accept');assert.equal(val.start,val.value.length);assert.equal(val.end,val.value.length);return {hint,accepted:val.value,caret:val.start};}
const marker='zzreleasechainsmoke';
async function dictionary(b,p){await b.click(p,'[data-tab="dictionaries"]');assert(await b.ev(p,`(()=>{const e=document.querySelector('#input-add-word');e.value=${JSON.stringify(marker)};e.dispatchEvent(new Event('input',{bubbles:true}));return e.value;})()`));await b.click(p,'#add-word-form button');await waitFor(async()=>{const d=await b.ev(p,`browser.storage.local.get('userDict')`);return d.userDict&&d.userDict[marker];},'manual word persisted');}
async function main(){
  const oldManifest=JSON.parse(fs.readFileSync(path.join(oldDir,'manifest.json'))),newManifest=JSON.parse(fs.readFileSync(path.join(newDir,'manifest.json')));
  assert.equal(oldManifest.version,'0.9.9');assert.equal(newManifest.version,'1.0.0');assert.equal(newManifest.browser_specific_settings.gecko.strict_min_version,'153.9.0');assert(newManifest.permissions.includes('activeTab'));
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'t9-release-chain-smoke-'));
  const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><meta charset="utf-8"><style>body{margin:40px}textarea{width:680px;height:130px;padding:12px;font:18px monospace}</style><textarea id="editor"></textarea><textarea id="protected" spellcheck="false"></textarea>');});
  let b;
  try{
    server.listen(0,'127.0.0.1');await once(server,'listening');const url='http://127.0.0.1:'+server.address().port+'/synthetic';
    const fresh=path.join(temp,'fresh');fs.mkdirSync(fresh);b=await launch(fresh);await b.install(newDir);
    const disclosure=await b.disclosure();const s=await b.state(disclosure.context);assert(!s.active);pass('fresh 1.0.0 disclosure pending');
    const before=await correction(b,url,false);pass('no correction before consent',{value:before.value});
    const later=await b.choose(disclosure.context,'later');assert(!later.active);const denied=await correction(b,url,false);pass('explicit Not now leaves typing unchanged',{value:denied.value});
    const basic=await b.choose(disclosure.context,'basic');assert(basic.active);const activePolicy=await b.ev(disclosure.context,`browser.runtime.sendMessage({type:'T9_WORD_STORAGE_POLICY'})`);assert.equal(activePolicy.storeOriginalWords,false);pass('basic consent active, automatic word storage off');
    const ready=await b.ev(disclosure.context,`browser.runtime.sendMessage({type:'T9_STATS',waitSymSpell:true})`);assert(ready.ok&&ready.symSpellReady);pass('normal dictionary/SymSpell readiness',{ruWords:ready.ruWords,enWords:ready.enWords});
    const protectedPage=await b.tab(url);await delay(400);await field(b,protectedPage,'#protected','првиет ');await delay(1000);assert.equal(await b.ev(protectedPage,`document.getElementById('protected').value`),'првиет ');pass('active consent still respects explicit spellcheck=false field');
    for(const [name,fn] of [['ordinary private-renderer Ghost and Tab accept',()=>ghost(b,url)],['ordinary mid-sentence autocorrection after consent',()=>correction(b,url,true)]]){try{pass(name,await fn());}catch(e){evidence.results.push({name,status:'FAIL',error:String(e)});console.error(name,String(e));process.exitCode=1;}}
    await b.close();b=null;
    const update=path.join(temp,'update');fs.mkdirSync(update);b=await launch(update);await b.install(oldDir);
    const oldDisclosure=await b.disclosure();const personal=await b.choose(oldDisclosure.context,'personal');assert(personal.active);const optionsURL=oldDisclosure.url.split('#')[0];const oldOptions=await b.tab(optionsURL);
    assert.equal(await b.ev(oldOptions,`browser.runtime.getManifest().version`),'0.9.9');await dictionary(b,oldOptions);pass('old 0.9.9 actual consent and manually added synthetic word');
    await b.install(newDir);const newOptions=await b.tab(optionsURL);await waitFor(async()=>await b.ev(newOptions,`browser.runtime.getManifest().version`)==='1.0.0','updated version');
    const after=await waitFor(async()=>{const s=await b.state(newOptions);const data=await b.ev(newOptions,`browser.storage.local.get(['userDict','storeOriginalWords'])`);return s.mode==='personal'&&s.active&&data.storeOriginalWords===true&&data.userDict?.[marker]&&{mode:s.mode,wordPresent:true};},'update preserved consent + options data');pass('native same-ID 0.9.9 to 1.0.0 temporary update',after);
    await b.click(newOptions,'[data-tab="data"]');await b.click(newOptions,'#btn-reset-all');const beforeReset=await b.state(newOptions);assert(beforeReset.active);await b.click(newOptions,'#btn-reset-all');
    const reset=await waitFor(async()=>{const s=await b.state(newOptions);const data=await b.ev(newOptions,`browser.storage.local.get(['userDict','storeOriginalWords','autocorrectLog'])`);return !s.active&&data.storeOriginalWords===false&&!Object.keys(data.userDict||{}).length&&!(data.autocorrectLog||[]).length&&{mode:s.mode,active:s.active,wordCount:0,storeOriginalWords:false};},'full reset verified');pass('confirmed full reset clears dictionary/history and revokes consent',reset);
    pass('typing unchanged after reset',await correction(b,url,false));
  }finally{if(b)await b.close();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true,maxRetries:5});}
}
main().catch(e=>{evidence.results.push({name:'last scenario',status:'FAIL',error:String(e),stack:e.stack});console.error(e);process.exitCode=1;}).finally(()=>{try{assert.deepEqual(receipt(oldDir),evidence.runtime.old);assert.deepEqual(receipt(newDir),evidence.runtime.candidate);evidence.runtimeUnchanged=true;}catch(e){evidence.runtimeUnchanged=false;process.exitCode=1;}fs.writeFileSync(output,JSON.stringify(evidence,null,2)+'\n');});
