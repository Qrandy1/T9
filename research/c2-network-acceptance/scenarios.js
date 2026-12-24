'use strict';
// Shared behavior suite for the real, unmodified unpacked T9 extension.
// Adapters drive real browser pages/key input and trusted extension options.
// Result rows report observed behavior, not network-acceptance conclusions.
const assert = require('node:assert/strict');
const {setTimeout: wait} = require('node:timers/promises');
const MARKERS = Object.freeze({
  manual:'zznetworkmanualalpha', normal:'zznetworknormalalpha', private:'zznetworkprivatealpha',
  aggregate:'zznetworkaggregatealpha', session:'zzsessionvoyagealpha', resume:'zznetworkresumealpha',
  restart:'zznetworkrestartalpha', typed:'zznetworktypedalpha', frame:'zznetworkframealpha', sensitive:'zznetworksensitivealpha',
});
const SETTINGS = Object.freeze({enabled:true,showSuggestions:true,popupLayout:'ghost',ghostDisplay:'inline',
  popupDelayMs:0,autoCapitalize:false,autocorrectTypos:true,adaptiveAutocorrect:false,
  learningEnabled:true,sessionVocabulary:true,autoLearnThreshold:1,insertSpaceAfterAccept:true,
  acceptKey:'tab',ghostCompose:false,typingSpeedEnabled:true});
function configureFixture(o) {
  const serve = (frame, origin)=>(_req,res)=>{
    const child = frame?'':`<iframe title="Isolated synthetic frame" id="child" src="${origin}/c2-scenario-frame"></iframe>`;
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
    res.end(`<!doctype html><meta charset="utf-8"><title>C2 isolated nonpersonal fixture</title>
    <style>body{margin:40px;font:18px sans-serif}textarea,input{display:block;width:540px;padding:12px;font:18px monospace}textarea{height:110px}iframe{width:580px;height:260px}</style>
    <div id="session-word">${MARKERS.session} ${MARKERS.session}</div><button id="blur">Leave field</button>
    <textarea id="editor" aria-label="Synthetic editor"></textarea><input id="otp" autocomplete="one-time-code" aria-label="Synthetic verification code">${child}`);
  };
  const u=new URL(o.url('/c2-scenarios'));
  // Distinct loopback site (IP vs hostname), same intentionally local server.
  const childOrigin=`http://localhost:${u.port}`;
  o.route('/c2-scenarios',serve(false,childOrigin));
  o.route('/c2-scenario-frame',serve(true,childOrigin));
  if(typeof o.registerMarker==='function')for(const [label,value] of Object.entries(MARKERS))o.registerMarker(label,value);
  return u.href;
}
class Blocked extends Error {}
function blocked(s){throw new Blocked(s);}
async function until(fn,label,timeout=12000){
  const end=Date.now()+timeout;
  while(Date.now()<end){if(await fn().catch(()=>false))return;await wait(100);}
  throw Error('Timed out: '+label);
}
const optClick=(p,selector)=>p.evaluate(sel=>{
  const el=document.querySelector(sel); if(!el||el.disabled)throw Error('Options control unavailable');
  el.click(); return true;
},selector);
const storage=(p,keys=null)=>p.evaluate(async k=>{
  const api=globalThis.browser||globalThis.chrome;
  return await api.storage.local.get(k);
},keys);
const message=(p,m)=>p.evaluate(async msg=>{
  const api=globalThis.browser||globalThis.chrome;
  return await api.runtime.sendMessage(msg);
},m);
function hasMarker(obj,word){return JSON.stringify(obj??{}).includes(word);}
const isSaved=(s,w)=>!!s?.userDict?.[w];
async function readStat(p){return message(p,{type:'T9_STATS',waitSymSpell:true});}
async function verifyActiveConfig(adapter,settings){
  // Optional read-only check on platforms with an independently accessible
  // runtime context. Never claim active settings from stored values alone.
  if(typeof adapter?.activeConfigEvidence!=='function')return {available:false};
  const proof=await adapter.activeConfigEvidence(settings);
  assert(proof?.checkedSettings===Object.keys(settings).length&&proof.activeMatched===true&&proof.persistedMatched===true,
    'active background settings and persisted values match exact test settings');
  return {available:true,checkedSettings:proof.checkedSettings,activeMatched:true,persistedMatched:true};
}
async function setConfig(p,settings,adapter){
  await p.evaluate(async patch=>{
    const api=globalThis.browser||globalThis.chrome;await api.storage.local.set(patch);
  },settings);
  await until(async()=>{
    const s=await storage(p,Object.keys(settings));
    return Object.entries(settings).every(([key,v])=>s[key]===v);
  },'exact storage configuration');
  await wait(350);
  return verifyActiveConfig(adapter,settings);
}
async function stateSummary(p){
  const s=await storage(p,null);
  const accepted=(s.usageMetrics?.suggestions?.acceptedRank1||0)+(s.usageMetrics?.suggestions?.acceptedRank2||0)+(s.usageMetrics?.suggestions?.acceptedRank3Plus||0);
  const corrected=Object.values(s.usageMetrics?.autocorrect||{}).reduce((sum,row)=>sum+(row?.applied||0),0);
  return {accepted,corrected,dict:Object.keys(s.userDict||{}).length,
    markerStored:Object.fromEntries(Object.entries(MARKERS).map(([k,v])=>[k,hasMarker(s,v)]))};
}
async function setMode(p,enabled){
  await optClick(p,'[data-tab="privacy"]');
  await until(()=>p.evaluate(()=>{const e=document.getElementById('opt-store-original-words'); const s=document.getElementById('word-storage-status');return !!e&&!e.disabled&&s?.textContent?.startsWith('Подтверждено');}),'verified privacy control');
  const before=await p.evaluate(()=>document.getElementById('opt-store-original-words').checked);
  if(before!==enabled)await optClick(p,'#opt-store-original-words');
  await until(async()=>{
    const s=await storage(p,'storeOriginalWords');const r=await message(p,{type:'T9_WORD_STORAGE_POLICY'});
    return (s.storeOriginalWords!==false)===enabled&&r?.ok&&r.storeOriginalWords===enabled&&await p.evaluate(v=>{
      const cb=document.getElementById('opt-store-original-words'),status=document.getElementById('word-storage-status');
      return !cb.disabled&&cb.checked===v&&status.textContent.startsWith('Подтверждено');
    },enabled);
  },'stored and background-acknowledged retention mode');
  return {before,after:enabled,backgroundAcknowledged:true,optionUI:true};
}
async function addWord(p,word,adapter){
  await optClick(p,'[data-tab="dictionaries"]');
  let inputMethod='native keyboard input + Enter';
  if(typeof adapter?.addWordViaOptionsUI==='function'){
    // Certain native BiDi privileged options contexts cannot receive keyboard
    // input. The adapter may dispatch real form events on the actual options
    // page, never directly write the dictionary; disclose this method.
    const detail=await adapter.addWordViaOptionsUI(p,word);
    inputMethod=typeof detail==='string'?detail:detail?.inputMethod||'synthetic DOM form input + submit';
  }else{
    if(p.bringToFront)await p.bringToFront();
    await p.click('#input-add-word');
    await p.keyboard.type(word,{delay:18});
    assert(await p.evaluate(w=>document.activeElement?.id==='input-add-word'&&document.getElementById('input-add-word').value===w,word),'actual options field focused and filled');
    await p.keyboard.press('Enter');
  }
  await until(async()=>isSaved(await storage(p,['userDict']),word),'manual dictionary addition stored');
  return {stored:true,exactDictionaryKey:true,inputMethod};
}
async function newFixture(a,baseUrl,label,privateMode=false){
  const page=await a.newPage({privateMode});
  try{
    const url=new URL(baseUrl);url.searchParams.set('case',label);
    if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.protocol!=='http:')throw Error('Scenario fixture must remain loopback HTTP');
    await page.goto(url.href);if(page.bringToFront)await page.bringToFront();
    await until(()=>page.evaluate(()=>!!document.getElementById('editor')),'synthetic field');
    await wait(500);return page;
  }catch(e){await page.close().catch(()=>{});throw e;}
}
const value=p=>p.evaluate(()=>document.getElementById('editor').value);
async function type(p,text){await p.click('#editor');await p.keyboard.type(text,{delay:40});}
async function popupState(p){
  return p.evaluate(()=>{
    const r=document.getElementById('ru-t9-extension-host')?.shadowRoot;
    const el=r?.querySelector('.t9-popup'), f=r?.querySelector('.t9-private-display');
    const visible=x=>!!x&&getComputedStyle(x).visibility==='visible'&&getComputedStyle(x).display!=='none'&&Number(getComputedStyle(x).opacity)>0&&x.getBoundingClientRect().width>0;
    return {visible:visible(el)&&el.classList.contains('is-open'),layout:el?.dataset.layout||null,
      ghostMode:el?.dataset.ghostMode||null,privacyReady:el?.dataset.t9PrivacyReady==='true'||el?.getAttribute('data-t9-privacy-ready')==='true',
      rendererVisible:visible(f)};
  });
}
async function ghost(p,prefix,word,requireInline=true,requireProtected=true){
  await type(p,prefix);
  assert.equal(await value(p),prefix,'prefix typed exactly');
  let ui;
  await until(async()=>{ui=await popupState(p);return ui.visible&&(!requireInline||(ui.layout==='ghost'&&ui.ghostMode==='inline'))&&(!requireProtected||(ui.privacyReady&&ui.rendererVisible));},'visible actual suggestion popup');
  await p.keyboard.press('Tab');
  await until(async()=>{const v=await value(p);return v===word+' '||v===word;},'exact suggestion acceptance');
  return {accepted:true,exactValue:true,layout:ui.layout,ghostMode:ui.ghostMode,rendererVisible:ui.rendererVisible,privacyReady:ui.privacyReady};
}
async function correction(p){
  await type(p,'првиет');
  assert.equal(await value(p),'првиет','pre-trigger typo exact');
  // A real space key event invokes the production autocorrection handler.
  await p.keyboard.press('Space');
  await until(async()=>await value(p)==='привет ','actual typo autocorrect');
  return {beforeTypo:true,afterCorrection:true,spacePreserved:true};
}
async function commitMarker(p,word){
  await type(p,word);
  assert.equal(await value(p),word,'synthetic word typed');
  await p.keyboard.press('Space');
  await until(async()=>await value(p)===word+' ','synthetic word committed');
  return {typed:true,committed:true};
}
async function reset(p){
  await optClick(p,'[data-tab="data"]');await optClick(p,'#btn-reset-all');
  const warning=await p.evaluate(()=>document.getElementById('reset-feedback').textContent.includes('Хранение исходных слов снова включится'));
  assert(warning,'full reset confirmation scope');
  await optClick(p,'#btn-reset-all');
  await until(()=>p.evaluate(()=>document.getElementById('reset-feedback').classList.contains('is-ok')),'actual full reset acknowledgment');
  const s=await storage(p,null);
  const summary=await stateSummary(p);
  assert.equal(Object.keys(s.userDict||{}).length,0,'dictionary reset');
  assert.equal(Object.values(summary.markerStored).some(Boolean),false,'all test markers absent after full reset');
  const policy=await message(p,{type:'T9_WORD_STORAGE_POLICY'});
  assert(policy?.ok&&policy.storeOriginalWords===true,'reset policy defaults to enabled');
  return {feedback:true,noTestMarkers:true,defaultStorageEnabled:true};
}
function cleanError(err){
  // Browser/protocol errors can contain arbitrary URLs. Only fixed assertion
  // labels from this suite are persisted; unknown exceptions expose name/code.
  if(err instanceof Blocked)return err.message;
  if(err?.code==='ERR_ASSERTION')return (err.message||'assertion').split('\n')[0].slice(0,200);
  if(typeof err?.message==='string'&&err.message.startsWith('Timed out: '))return err.message.slice(0,160);
  return `${err?.name||'Error'}${err?.code?': '+String(err.code).slice(0,48):''}`;
}
async function runScenarios(adapter,{baseUrl,phase='main',onPhase}={}){
  if(!['main','restart'].includes(phase))throw Error('scenario phase');
  const rows=[];let opt;let backup;
  async function step(name,fn){
    if(onPhase)await onPhase(`${phase}-${name}`);
    const t=Date.now();
    try{const detail=await fn();rows.push({name,phase,status:'PASS',elapsedMs:Date.now()-t,detail});return true;}
    catch(e){rows.push({name,phase,status:e instanceof Blocked?'BLOCKED':'FAIL',elapsedMs:Date.now()-t,reason:cleanError(e)});return false;}
  }
  async function onPage(name,fn,priv=false){
    return step(name,async()=>{
      let p;
      try{p=await newFixture(adapter,baseUrl,name,priv);return await fn(p);}
      finally{if(p)await p.close().catch(()=>{});}
    });
  }
  try{
    const startup=await step('startup',async()=>{
      opt=await adapter.extensionPage();
      const isOptions=await opt.evaluate(()=>['chrome-extension:','moz-extension:'].includes(location.protocol)&&location.pathname.endsWith('/options.html'));
      assert(isOptions,'trusted extension options origin');
      let stats;await until(async()=>{stats=await readStat(opt);return stats?.ok&&stats.totalWords>100000&&stats.symSpellReady===true;},'real local dictionaries/SymSpell ready',60000);
      const activeConfig=phase==='main'?await setConfig(opt,SETTINGS,adapter):await verifyActiveConfig(adapter,SETTINGS);
      return {trustedExtensionPage:true,dictionariesReady:true,totalWords:stats.totalWords,symSpellReady:true,configSeeded:phase==='main',activeConfig};
    });
    if(!startup){
      rows.push({name:'remaining-workflow',phase,status:'BLOCKED',reason:'Startup failed; no trusted options/local engine evidence'});
      return rows;
    }
    if(phase==='restart'){
      await step('restart-persisted',async()=>{
        const s=await storage(opt,null);assert(isSaved(s,MARKERS.manual),'manual word restored after restart');
        const policy=await message(opt,{type:'T9_WORD_STORAGE_POLICY'});assert(policy?.ok&&policy.storeOriginalWords===true,'normal storage policy restored');
        if(adapter.restartProof!==true)blocked('Same-profile actual browser close/reopen not independently verified');
        return {manualWordPresent:true,normalPolicy:true,adapterRestartProof:true};
      });
      await onPage('restart-ghost',p=>ghost(p,MARKERS.manual.slice(0,-5),MARKERS.manual));
      await onPage('restart-typing',p=>commitMarker(p,MARKERS.restart));
      await step('restart-final-reset',()=>reset(opt));
      return rows;
    }
    await step('normal-policy',()=>setMode(opt,true));
    await onPage('typed-text',async p=>{await type(p,MARKERS.typed);assert.equal(await value(p),MARKERS.typed,'typed text exact');return {exactValue:true,typedCharacters:MARKERS.typed.length};});
    await onPage('autocorrect',correction);
    await onPage('sensitive-field',async p=>{
      assert(!hasMarker(await storage(opt,null),MARKERS.sensitive),'sensitive marker absent initially');
      await p.click('#otp');await p.keyboard.type(MARKERS.sensitive,{delay:40});await p.keyboard.press('Space');
      await until(()=>p.evaluate(w=>document.getElementById('otp').value===w+' ',MARKERS.sensitive),'synthetic OTP field native input');
      await wait(1800);const ui=await popupState(p);
      assert(!ui.visible&&!ui.rendererVisible,'sensitive field showed extension popup/renderer');
      assert(!hasMarker(await storage(opt,null),MARKERS.sensitive),'sensitive marker persisted');
      return {exactNativeValue:true,noVisiblePopup:true,notInLocalStorage:true};
    });
    await onPage('cross-origin-frame',async p=>{
      if(typeof adapter.framePage==='function'){
        const f=await adapter.framePage(p,'#child');
        if(!f)blocked('Actual frame adapter unavailable');
        const distinct=await f.evaluate(()=>location.hostname==='localhost'&&window.top!==window);
        assert(distinct,'distinct loopback iframe origin');
        const r=await commitMarker(f,MARKERS.frame);return {...r,distinctLoopbackOrigin:true,actualFrameInput:true};
      }
      if(typeof p.frameLocator!=='function')blocked('Actual cross-origin frame input adapter unavailable');
      const frame=p.frameLocator('#child');
      if(!frame||typeof frame.locator!=='function')blocked('Actual frame locator unavailable');
      const loc=frame.locator('#editor');if(typeof loc.click!=='function'||typeof loc.evaluate!=='function')blocked('Actual frame input methods unavailable');
      await until(()=>loc.evaluate(el=>!!el&&location.hostname==='localhost'&&window.top!==window),'distinct loopback frame');
      await loc.click();await p.keyboard.type(MARKERS.frame,{delay:40});await p.keyboard.press('Space');
      // Pass the marker explicitly to page-realm evaluation, avoiding closure capture.
      await until(()=>loc.evaluate((el,word)=>el.value===word+' ',MARKERS.frame),'actual cross-frame commit');
      return {exactValue:true,distinctLoopbackOrigin:true,actualFrameInput:true};
    });
    await step('manual-word',()=>addWord(opt,MARKERS.manual,adapter));
    await onPage('ghost',p=>ghost(p,MARKERS.manual.slice(0,-5),MARKERS.manual));
    // Session marker exists on the fixture page, never added to user settings.
    // Turn learning off only during this feature-specific run, verify the word
    // is absent before and after acceptance, then restore normal learning.
    await onPage('session-vocabulary',async p=>{
      const activeConfig=await setConfig(opt,{learningEnabled:false,sessionVocabulary:true},adapter);
      try{
        assert(!hasMarker(await storage(opt,null),MARKERS.session),'session marker absent in preexisting storage');
        const r=await ghost(p,MARKERS.session.slice(0,-5),MARKERS.session,false,false);
        await wait(1700);
        assert(!hasMarker(await storage(opt,null),MARKERS.session),'session marker absent after acceptance while learning disabled');
        return {...r,suppliedByVisiblePage:true,notInLocalStorage:true,learningDisabledForProbe:true,activeConfig};
      }finally{await setConfig(opt,{learningEnabled:true},adapter);}
    });
    await onPage('normal-learning',async p=>{
      const r=await commitMarker(p,MARKERS.normal);
      await until(async()=>isSaved(await storage(opt,'userDict'),MARKERS.normal),'normal learned synthetic committed word',8000);
      return {...r,storedByNormalLearning:true};
    });
    await step('private-mode',async()=>{
      if(adapter.privateSupported===false)blocked('Real private-window adapter unavailable');
      let p;
      try{
        p=await newFixture(adapter,baseUrl,'private',true);
        const proof=typeof adapter.privateEvidence==='function'?await adapter.privateEvidence(p):p.__privateProof||p.contextEvidence;
        if(!proof||proof.incognito!==true)blocked('No real browser private tab/window metadata');
        if(proof.contextDistinct!==true&&proof.browserContextDistinct!==true)blocked('Distinct native private context not independently verified');
        // Let ordinary debounced metric writes complete and establish a stable
        // prior ordinary counter before testing isolated/private behavior.
        await wait(1800);const first=await stateSummary(opt);await wait(700);const before=await stateSummary(opt);
        if(first.accepted!==before.accepted||first.corrected!==before.corrected)blocked('Ordinary numeric metric baseline not stable');
        assert(!before.markerStored.private,'private marker absent initially');
        const r=await commitMarker(p,MARKERS.private);
        // Clear focus and input using real keys, then exercise a known personal suggestion.
        await p.keyboard.press('Control+a');await p.keyboard.press('Backspace');
        assert.equal(await value(p),'','private editor cleared');
        const accepted=await ghost(p,MARKERS.manual.slice(0,-5),MARKERS.manual);
        await wait(2200);
        const after=await stateSummary(opt);
        assert(!after.markerStored.private,'private synthetic marker not persisted');
        assert.equal(after.accepted,before.accepted,'private acceptance changed ordinary aggregate');
        assert.equal(after.corrected,before.corrected,'private action changed ordinary autocorrect aggregate');
        return {...r,realPrivate:true,distinctContext:proof.contextDistinct===true||proof.browserContextDistinct===true,
          personalSuggestionAccepted:accepted.accepted,notInLocalStorage:true,
          ordinaryAcceptedMetricUnchanged:before.accepted===after.accepted};
      }finally{if(p)await p.close().catch(()=>{});}
    });
    await step('aggregate-policy',()=>setMode(opt,false));
    await onPage('aggregate-typing',async p=>{
      const before=await stateSummary(opt);assert(!before.markerStored.aggregate,'aggregate marker absent initially');
      const r=await commitMarker(p,MARKERS.aggregate);await p.keyboard.press('Control+a');await p.keyboard.press('Backspace');
      assert.equal(await value(p),'','aggregate editor cleared');
      const accepted=await ghost(p,MARKERS.manual.slice(0,-5),MARKERS.manual);
      await until(async()=>{const s=await stateSummary(opt);return s.accepted>before.accepted;},'aggregate numeric acceptance metric advanced',8000);
      await wait(1700);const after=await stateSummary(opt);
      assert(!after.markerStored.aggregate,'aggregate-only marker not persisted');
      assert(after.markerStored.manual,'existing explicit word retained in aggregate-only');
      return {...r,existingPersonalSuggestionAccepted:accepted.accepted,notInLocalStorage:true,numericAcceptedDelta:after.accepted-before.accepted,explicitWordRetained:true};
    });
    await step('resume-policy',()=>setMode(opt,true));
    await onPage('resume-learning',async p=>{
      const r=await commitMarker(p,MARKERS.resume);
      await until(async()=>isSaved(await storage(opt,'userDict'),MARKERS.resume),'actual learning resumes',8000);
      return {...r,storedAfterResume:true};
    });
    await step('export',async()=>{
      await optClick(opt,'[data-tab="data"]');
      if(typeof adapter.exportBackup!=='function'){
        await optClick(opt,'#btn-export-json');
        assert(await opt.evaluate(()=>document.getElementById('backup-feedback').textContent.includes('Нажмите ещё раз')),'export privacy warning');
        await optClick(opt,'#btn-export-json');
        await until(()=>opt.evaluate(()=>document.getElementById('backup-feedback').classList.contains('is-ok')),'export download requested');
        blocked('Actual export UI succeeded; browser adapter cannot inspect downloaded bytes');
      }
      backup=await adapter.exportBackup(opt);
      if(!backup)blocked('Browser download bytes unavailable');
      const b=Buffer.isBuffer(backup)?backup:Buffer.from(backup);
      const json=JSON.parse(b.toString('utf8'));
      assert.equal(json.format,'ru-en-t9-backup');assert.equal(json.schemaVersion,2);
      assert(isSaved(json.data,MARKERS.manual),'actually exported manual dictionary marker');
      assert.equal(Object.prototype.hasOwnProperty.call(json.data.settings||{},'storeOriginalWords'),false,'retention preference excluded from backup');
      backup=b;return {schemaVersion:json.schemaVersion,bytes:b.byteLength,manualWordIncluded:true,retentionPreferenceExcluded:true};
    });
    await step('reset',()=>reset(opt));
    await step('import',async()=>{
      if(!backup||typeof adapter.importBackup!=='function')blocked('Actual backup/file input unavailable for import');
      await optClick(opt,'[data-tab="data"]');
      const r=await adapter.importBackup(opt,backup);
      await until(()=>opt.evaluate(()=>document.getElementById('backup-feedback').classList.contains('is-ok')&&document.getElementById('backup-feedback').textContent.includes('Импорт успешен')),'actual import UI acknowledgment');
      await until(async()=>isSaved(await storage(opt,'userDict'),MARKERS.manual),'imported manual marker restored');
      const active=await message(opt,{type:'T9_WORD_STORAGE_POLICY'});
      assert(active?.ok&&active.storeOriginalWords===true,'import did not alter retention policy');
      return {actualBackupImported:true,manualMarkerRestored:true,retentionPolicyUnchanged:true,fileInput:r?.fileInput||'adapter-provided'};
    });
    // Keep an explicit synthetic word and known real settings in this same
    // profile for independent post-restart proof even if backup transport was
    // unsupported. This is a new explicit UI operation, not a forged import.
    await step('restart-preparation',async()=>{
      const activeConfig=await setConfig(opt,SETTINGS,adapter);await setMode(opt,true);
      if(!isSaved(await storage(opt,'userDict'),MARKERS.manual))await addWord(opt,MARKERS.manual,adapter);
      return {manualWordStored:true,normalPolicy:true,settingsSeededForPostRestart:true,activeConfig};
    });
  }finally{if(opt)await opt.close().catch(()=>{});}
  return rows;
}
module.exports={configureFixture,runScenarios,verifyActiveConfig,MARKERS};
