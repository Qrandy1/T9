#!/usr/bin/env node
'use strict';
// Actual bundled Chromium, installed unchanged extension, disposable profile.
// Background observation records only message type/count and synthetic canary bits.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {serverFixture,MARKER,PREFIX}=require('./content_privacy');
const {launch,allowPrivate,attachRealPrivate,waitFor}=require('./content_privacy_chromium_incognito');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const field='#a2-wrap input';
const marker='zzprivatetest';
const positiveMarker='zzordinaryprobe';
const cases=[['name','api_token'],['id','ssn'],['name','recovery_code'],['aria-label','Password'],['placeholder','пароль'],
  ['autocomplete','tel'],['autocomplete','street-address'],['inputmode','email'],['aria-placeholder','Код восстановления'],['parent','profile_recovery_code'],['label','Password']];
const setupExpr=`(()=>{const w=document.createElement('div');w.id='a2-wrap';w.innerHTML='<span id="a2-caption">Message</span><input aria-labelledby="a2-caption" style="width:450px">';document.body.appendChild(w);w.querySelector('input').focus();return document.activeElement===w.querySelector('input');})()`;
const ghostExpr=`(()=>{const root=document.getElementById('ru-t9-extension-host')?.shadowRoot,p=root?.querySelector('.t9-popup'),f=root?.querySelector('.t9-private-display');return !!(p?.classList.contains('is-open')&&p.dataset.layout==='ghost'&&p.dataset.t9PrivacyReady==='true'&&f&&getComputedStyle(f).visibility==='visible'&&f.getBoundingClientRect().width>0);})()`;
const changeExpr=(k,v)=>`(()=>{const el=document.querySelector('${field}');const k=${JSON.stringify(k)},v=${JSON.stringify(v)};if(k==='label')document.getElementById('a2-caption').textContent=v||'Message';else if(k==='parent'){if(v)el.parentElement.setAttribute('name',v);else el.parentElement.removeAttribute('name');}else if(v)el.setAttribute(k,v);else el.removeAttribute(k);return el===document.activeElement;})()`;
const resetExpr=`(()=>{const el=document.querySelector('${field}');el.value='';el.focus();return el===document.activeElement;})()`;
function count(s,id){return s.worker.evaluate(id=>{const a=self.__a2NativeObserved.filter(x=>x.tabId===id);return {query:a.filter(x=>x.type==='T9_QUERY').length,lexical:a.filter(x=>x.lexical).length,canary:a.filter(x=>x.canary).length,positive:a.filter(x=>x.positive).length,commits:a.filter(x=>x.type==='T9_COMMIT_WORD').length,wrongMode:a.filter(x=>x.incognito!==self.__a2TabModes[id]).length};},id);}
async function exercise(s,transport,id,priv){
  assert(await transport.evaluate(setupExpr),'new synthetic input focused');
  await pause(450);
  async function positive(previous){
    await transport.insert(PREFIX);
    await waitFor(async()=>{const a=await count(s,id);return a.query>previous.query&&await transport.evaluate(ghostExpr);},'positive actual '+(priv?'private':'normal')+' query and Ghost');
    if(priv)await transport.waitRenderer(w=>w===MARKER,'private seed rendered');
    assert.equal(await transport.evaluate(`document.querySelector('${field}').value`),PREFIX);
  }
  // Positive control uses a distinct harmless synthetic word and native space.
  const control=await count(s,id);await transport.insert(positiveMarker);
  await waitFor(async()=>{const a=await count(s,id);return a.query>control.query&&a.positive>control.positive;},'positive actual '+(priv?'private':'normal')+' lexical query');
  await transport.space();
  await waitFor(async()=>{const a=await count(s,id);return a.commits>control.commits;},'positive actual '+(priv?'private':'normal')+' lexical commit');
  assert(await transport.evaluate(resetExpr),'clear positive control');
  await positive(await count(s,id));
  for(const [key,value] of cases){
    assert(await transport.evaluate(changeExpr(key,value)),'sensitive attribute preserves focus');
    await waitFor(async()=>!await transport.evaluate(ghostExpr),'Ghost no longer visible after '+key);
    if(priv)await transport.cleared('A2 '+key+' '+value);
    await pause(300);
    const before=await count(s,id);
    await transport.insert(marker);
    await transport.space();
    await pause(450);
    const actual=await transport.evaluate(`document.querySelector('${field}').value`);
    assert.equal(actual,PREFIX+marker+' ','native protected text remains intact');
    const after=await count(s,id);
    assert.deepEqual(after,before,'protected edit sent lexical content or changed sender count: '+key+' '+value);
    assert(!await transport.evaluate(ghostExpr),'protected edit reopened Ghost');
    assert(await transport.evaluate(resetExpr),'synthetic value reset while blocked');
    assert(await transport.evaluate(changeExpr(key,'')),'attribute restored');
    await positive(await count(s,id));
    console.log('[PASS] native Chromium A2',priv?'private':'normal',key,value);
  }
  const end=await count(s,id);
  assert.equal(end.canary,0,'synthetic sensitive text observed by background');
  assert.equal(end.wrongMode,0,'sender mode mismatch');
  assert(end.query>=cases.length+1,'positive queries missing');
}
async function main(){
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'t9-native-a2-'));let s,server,p,normal;
  try{
    server=await serverFixture();s=await launch(profile);await allowPrivate(s);await s.context.close();s=null;await pause(300);s=await launch(profile);
    assert.equal(await s.worker.evaluate(()=>chrome.extension.isAllowedIncognitoAccess()),true);
    await s.worker.evaluate(({m})=>chrome.storage.local.set({enabled:true,uiStyleVersion:2,popupLayout:'ghost',showSuggestions:true,popupDelayMs:0,ghostDisplay:'inline',
      learningEnabled:true,storeOriginalWords:true,autoCapitalize:false,autocorrectTypos:false,autocorrectLayout:false,adaptiveAutocorrect:false,typingSpeedEnabled:false,sessionVocabulary:true,
      userDict:{[m]:{word:m,count:100,source:'manual',addedAt:Date.now()}}}),{m:MARKER});
    await waitFor(()=>s.worker.evaluate(async({prefix,m})=>querySuggestions(await ensureReady(),prefix,5,{}).suggestions.includes(m),{prefix:PREFIX,m:MARKER}),'actual engine seed');
    await s.worker.evaluate(({m,positiveMarker})=>{self.__a2NativeObserved=[];self.__a2TabModes={};const lexical=new Set(['T9_QUERY','T9_AUTOCORRECT','T9_COMMIT_WORD','T9_NEXT_WORD','T9_RECORD_SELECTION','T9_RECORD_AUTOCORRECT','T9_LEARN_UNKNOWN','T9_LEARN_WORD','T9_FIX_SELECTION']);
      chrome.runtime.onMessage.addListener((msg,sender)=>{if(!sender.tab||!Object.hasOwn(self.__a2TabModes,sender.tab.id))return;const serialized=JSON.stringify(msg);const canary=serialized.includes(m),positive=serialized.includes(positiveMarker);if(lexical.has(msg?.type)||canary||positive)self.__a2NativeObserved.push({tabId:sender.tab.id,incognito:sender.tab.incognito===true,type:msg.type,lexical:lexical.has(msg.type),canary,positive});});
    },{m:marker,positiveMarker});
    const ordinaryUrl=server.originA+'/?a2-normal=1';normal=await s.context.newPage();await normal.goto(ordinaryUrl);
    const tabs=await s.worker.evaluate(url=>chrome.tabs.query({}).then(tabs=>tabs.filter(t=>t.url===url)),ordinaryUrl);assert.equal(tabs.length,1);assert.equal(tabs[0].incognito,false);
    const ordinaryId=tabs[0].id;await s.worker.evaluate(id=>{self.__a2TabModes[id]=false;},ordinaryId);
    await exercise(s,{evaluate:x=>normal.evaluate(x),insert:x=>normal.keyboard.insertText(x),space:()=>normal.keyboard.press('Space')},ordinaryId,false);
    await normal.close();normal=null;
    p=await attachRealPrivate(s,server);await s.worker.evaluate(id=>{self.__a2TabModes[id]=true;},p.tabId);await p.navigate(server.originB+'/?a2-private=1');
    await pause(1000);const beforeStorage=await s.worker.evaluate(()=>chrome.storage.local.get(null));
    await exercise(s,{evaluate:p.evaluate,insert:p.insert,space:()=>p.key(' ','Space',32,' '),waitRenderer:p.waitRenderer,cleared:p.cleared},p.tabId,true);
    await p.close();p=null;await pause(1200);
    const afterStorage=await s.worker.evaluate(()=>chrome.storage.local.get(null));
    assert(!JSON.stringify(afterStorage).includes(marker),'protected marker made it to normal storage');
    assert.deepEqual(afterStorage.userDict,beforeStorage.userDict,'private session changed ordinary personal dictionary');
    console.log('REAL CHROMIUM A2: 22 transitions passed across actual normal/private sender');
  }finally{try{if(p)await p.close().catch(()=>{});if(normal)await normal.close().catch(()=>{});if(s)await s.context.close();}finally{server?.close();await fs.rm(profile,{recursive:true,force:true});}}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
