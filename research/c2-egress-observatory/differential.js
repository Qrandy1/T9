'use strict';
// Baseline counterpart to the previous unmodified T9 scenarios; no production
// code, extension impersonation or direct storage mutation in no-T9 profile.
const assert=require('node:assert/strict');
const {setTimeout: realWait}=require('node:timers/promises');
const {MARKERS}=require('../c2-network-acceptance/scenarios');
const MAIN=Object.freeze(['startup','normal-policy','typed-text','autocorrect','sensitive-field','cross-origin-frame','manual-word','ghost','session-vocabulary','normal-learning','private-mode','aggregate-policy','aggregate-typing','resume-policy','resume-learning','export','reset','import','restart-preparation']);
const RESTART=Object.freeze(['startup','restart-persisted','restart-ghost','restart-typing','restart-final-reset']);
const NA=new Set(['normal-policy','manual-word','aggregate-policy','resume-policy','export','reset','import','restart-preparation','restart-final-reset']);
class BaselineBlocked extends Error{}
const blocked=reason=>{throw new BaselineBlocked(reason);};
function safeError(e){
  if(e instanceof BaselineBlocked)return e.message;
  if(e?.code==='ERR_ASSERTION')return (e.message||'assertion').split('\n')[0].slice(0,160);
  return 'baseline action failed'; // do not export arbitrary protocol errors/URLs
}
async function runBaselineScenarios(adapter,{baseUrl,phase='main',onPhase}={},wait=realWait){
  const names=phase==='main'?MAIN:phase==='restart'?RESTART:null;
  if(!names)throw Error('baseline phase');
  const base=new URL(baseUrl);if(base.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(base.hostname))throw Error('baseline requires loopback HTTP');
  const rows=[];
  async function step(name,kind,fn){
    const t=Date.now(); let row={name,phase,comparison:kind};
    try{if(onPhase){try{await onPhase(`${phase}-${name}`);}catch{blocked('Observer phase transition failed');}}if(kind==='extension-only'){row.status='N/A';row.reason='No T9 installed; no valid counterpart for extension-owned operation';}
      else{row.detail=await fn();row.status='PASS';}}
    catch(e){row.status=e instanceof BaselineBlocked?'BLOCKED':'FAIL';row.reason=safeError(e);}
    row.elapsedMs=Date.now()-t;rows.push(row);
  }
  async function fixture(label,fn,priv=false){
    let p;try{
      if(priv&&adapter.privateSupported===false)blocked('Real private-window baseline adapter unavailable');
      p=await adapter.newPage({privateMode:priv}); const url=new URL(base);url.searchParams.set('case',label);
      await p.goto(url.href);if(p.bringToFront)await p.bringToFront();
      assert(await p.evaluate(()=>!!document.getElementById('editor')),'synthetic field exists');
      await wait(500);return await fn(p);
    }finally{if(p)await p.close().catch(()=>{});}
  }
  async function type(p,word){await p.click('#editor');await p.keyboard.type(word,{delay:40});}
  const val=p=>p.evaluate(()=>document.getElementById('editor').value);
  async function noPopup(p){assert(!await p.evaluate(()=>!!document.getElementById('ru-t9-extension-host')),'no extension host in no-T9 fixture');return true;}
  async function commit(p,word){await type(p,word);assert.equal(await val(p),word,'exact typed fixture word');await p.keyboard.press('Space');assert.equal(await val(p),word+' ','native committed fixture word');return {exactValue:true,markerCommitted:true,noExtensionHost:await noPopup(p)};}
  async function nativeGhostAttempt(p,word){const prefix=word.slice(0,-5);await type(p,prefix);assert.equal(await val(p),prefix,'exact typed prefix');await wait(500);await noPopup(p);await p.keyboard.press('Tab');assert.equal(await val(p),prefix,'native Tab did not autocomplete');return {prefixExact:true,nativeTab:true,noAutocomplete:true,noExtensionHost:await noPopup(p)};}
  async function clear(p){await p.keyboard.press('Control+a');await p.keyboard.press('Backspace');assert.equal(await val(p),'','native editor cleared');}
  const ordinary={
    'startup':()=>fixture('startup',async p=>{await noPopup(p); if(adapter.noExtensionProof!==true)blocked('No independent no-extension launch evidence');return {loopbackFixtureReady:true,noExtensionHost:true,noExtensionLaunchProof:true,coldBrowserStartupAnalogue:true};}),
    'typed-text':()=>fixture('typed-text',async p=>{await type(p,MARKERS.typed);assert.equal(await val(p),MARKERS.typed,'exact native text');return {exactValue:true,noExtensionHost:await noPopup(p),typedCharacters:MARKERS.typed.length};}),
    'autocorrect':()=>fixture('autocorrect',async p=>{await type(p,'првиет');assert.equal(await val(p),'првиет','pre-trigger native typo exact');await p.keyboard.press('Space');assert.equal(await val(p),'првиет ','native typo and space preserved');return {beforeTypo:true,typoNotCorrected:true,spacePreserved:true,noExtensionHost:await noPopup(p)};}),
    'sensitive-field':()=>fixture('sensitive-field',async p=>{await p.click('#otp');await p.keyboard.type(MARKERS.sensitive,{delay:40});await p.keyboard.press('Space');assert(await p.evaluate(w=>document.getElementById('otp').value===w+' ',MARKERS.sensitive),'native OTP value exact');await wait(1800);return {exactNativeValue:true,noExtensionHost:await noPopup(p)};}),
    'cross-origin-frame':()=>fixture('cross-origin-frame',async p=>{
      if(typeof adapter.framePage==='function'){
        const f=await adapter.framePage(p,'#child');if(!f)blocked('Actual frame adapter unavailable');
        assert(await f.evaluate(()=>location.hostname==='localhost'&&window.top!==window),'distinct loopback iframe origin');
        return {...await commit(f,MARKERS.frame),distinctLoopbackOrigin:true,actualFrameInput:true};
      }
      if(typeof p.frameLocator!=='function')blocked('Actual frame locator unavailable');
      const loc=p.frameLocator('#child').locator('#editor');
      assert(await loc.evaluate(el=>!!el&&location.hostname==='localhost'&&window.top!==window),'distinct loopback iframe origin');
      await loc.click();await p.keyboard.type(MARKERS.frame,{delay:40});await p.keyboard.press('Space');
      assert(await loc.evaluate((el,w)=>el.value===w+' ',MARKERS.frame),'native cross-frame commit');
      assert(!await loc.evaluate(()=>!!document.getElementById('ru-t9-extension-host')),'no host in child');
      return {exactValue:true,distinctLoopbackOrigin:true,actualFrameInput:true,noExtensionHost:true};
    }),
    'ghost':()=>fixture('ghost',p=>nativeGhostAttempt(p,MARKERS.manual)),
    'session-vocabulary':()=>fixture('session-vocabulary',async p=>{assert(await p.evaluate(w=>document.getElementById('session-word').textContent.includes(w),MARKERS.session),'same visible fixture word');const r=await nativeGhostAttempt(p,MARKERS.session);await wait(1700);return {...r,visibleFixtureWord:true};}),
    'normal-learning':()=>fixture('normal-learning',p=>commit(p,MARKERS.normal)),
    'private-mode':()=>fixture('private',async p=>{
      const proof=typeof adapter.privateEvidence==='function'?await adapter.privateEvidence(p):p.__privateProof||p.contextEvidence;
      if(!proof||proof.incognito!==true||!(proof.contextDistinct===true||proof.browserContextDistinct===true))blocked('Distinct native private context not independently verified');
      await wait(1800);await wait(700);const r=await commit(p,MARKERS.private);await clear(p);const g=await nativeGhostAttempt(p,MARKERS.manual);await wait(2200);
      return {...r,realPrivate:true,distinctContext:true,nativeGhostAnalogue:g};
    },true),
    'aggregate-typing':()=>fixture('aggregate-typing',async p=>{const r=await commit(p,MARKERS.aggregate);await clear(p);const g=await nativeGhostAttempt(p,MARKERS.manual);await wait(1700);return {...r,nativeGhostAnalogue:g,extensionModeNotApplicable:true};}),
    'resume-learning':()=>fixture('resume-learning',p=>commit(p,MARKERS.resume)),
    'restart-persisted':async()=>{if(adapter.restartProof!==true)blocked('Same-profile actual browser close/reopen not independently verified');return {adapterRestartProof:true,extensionWordPersistenceNotApplicable:true};},
    'restart-ghost':()=>fixture('restart-ghost',p=>nativeGhostAttempt(p,MARKERS.manual)),
    'restart-typing':()=>fixture('restart-typing',p=>commit(p,MARKERS.restart)),
  };
  for(const name of names){const kind=NA.has(name)?'extension-only':name==='startup'||name==='restart-persisted'?'browser-analogue':'matched-input';
    await step(name,kind,ordinary[name]);}
  return rows;
}
module.exports={runBaselineScenarios,MAIN,RESTART,NA};
