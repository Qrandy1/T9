'use strict';
// Supplemental candidate-only A2 exercise. Never replaces or weakens the old
// 24 workflow rows; local synthetic identifiers only, no raw payload in output.
const assert = require('node:assert/strict');
const {setTimeout: wait} = require('node:timers/promises');
const {MARKERS} = require('../c2-network-acceptance/scenarios');
const probes = Object.freeze({normal:{static:'zzfinalapikeynormalalpha',transition:'zzfinaltransitionnormalalpha'},private:{static:'zzfinalapikeyprivatealpha',transition:'zzfinaltransitionprivatealpha'}});
function configureFinalSensitiveFixture(o) {
  const url = o.url('/c2-final-sensitive');
  o.route('/c2-final-sensitive',(_req,res)=>{
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
    res.end('<!doctype html><meta charset="utf-8"><title>Synthetic A2 supplemental fixture</title><style>body{margin:40px;font:18px sans-serif}textarea,input{display:block;width:540px;padding:12px;font:18px monospace}textarea{height:110px}</style><button id="blur">Leave field</button><input id="api" name="api_token" aria-label="Synthetic field"><textarea id="editor" aria-label="Synthetic editor"></textarea>');
  });
  for(const [kind,words] of Object.entries(probes))for(const [mode,word] of Object.entries(words))o.registerMarker('final-sensitive-'+kind+'-'+mode,word);
  return url;
}
async function until(fn,label,timeout=14000) {
  const end=Date.now()+timeout;
  while(Date.now()<end){if(await fn().catch(()=>false))return;await wait(100);}
  throw Error('Timed out: '+label);
}
const storage=p=>p.evaluate(async()=>await (globalThis.browser||globalThis.chrome).storage.local.get(null));
function hasMarker(s,word){return JSON.stringify(s??{}).includes(word);}
function popup(p){return p.evaluate(()=>{
  const r=document.getElementById('ru-t9-extension-host')?.shadowRoot;
  const el=r?.querySelector('.t9-popup'),f=r?.querySelector('.t9-private-display');
  const visible=x=>!!x&&getComputedStyle(x).visibility==='visible'&&getComputedStyle(x).display!=='none'&&Number(getComputedStyle(x).opacity)>0&&x.getBoundingClientRect().width>0;
  return {visible:visible(el)&&el.classList.contains('is-open'),rendererVisible:visible(f),layout:el?.dataset.layout||null,ghostMode:el?.dataset.ghostMode||null,privacyReady:el?.dataset.t9PrivacyReady==='true'||el?.getAttribute('data-t9-privacy-ready')==='true'};
});}
const val=(p,selector)=>p.evaluate(s=>document.querySelector(s)?.value,selector);
async function typing(p,selector,word){await p.click(selector);await p.keyboard.type(word,{delay:40});await p.keyboard.press('Space');await until(async()=>await val(p,selector)===word+' ','native protected-field text exact');}
async function runFinalSensitiveProbe(adapter,{url,onPhase}={}){
  const rows=[];let opt;const base=new URL(url);assert.equal(base.protocol,'http:');assert(['127.0.0.1','localhost','[::1]'].includes(base.hostname),'loopback-only supplemental probe');
  async function step(name,fn){if(onPhase)await onPhase(name);const t=Date.now();try{rows.push({name,status:'PASS',elapsedMs:Date.now()-t,detail:await fn()});}catch(e){rows.push({name,status:'FAIL',elapsedMs:Date.now()-t,reason:e?.code==='ERR_ASSERTION'?String(e.message).split('\n')[0].slice(0,160):String(e?.message||'').startsWith('Timed out: ')?String(e.message).slice(0,160):String(e?.name||'Error').slice(0,48)});}}
  try {
    opt=await adapter.extensionPage();
    const ready=async()=>{const s=await storage(opt);assert(s.userDict?.[MARKERS.manual],'previous real manual word setup missing');const mode=await opt.evaluate(async()=>await (globalThis.browser||globalThis.chrome).runtime.sendMessage({type:'T9_WORD_STORAGE_POLICY'}));assert(mode?.ok&&mode.storeOriginalWords===true,'confirmed normal retention precondition');};
    for(const [kind,words] of Object.entries(probes))for(const [mode,word] of Object.entries(words)){
      await step('final-sensitive-'+kind+'-'+mode,async()=>{
        await ready();assert(!hasMarker(await storage(opt),word),'supplemental marker absent before input');let p;
        try {
          p=await adapter.newPage({privateMode:kind==='private'});await p.goto(url);if(p.bringToFront)await p.bringToFront();
          let privateProof=kind!=='private';if(kind==='private'){const proof=typeof adapter.privateEvidence==='function'?await adapter.privateEvidence(p):p.__privateProof||p.contextEvidence;privateProof=proof?.incognito===true&&(proof.contextDistinct===true||proof.browserContextDistinct===true);assert(privateProof,'actual distinct supplemental private context');}
          let positiveGhost=false,transitionCleared=false;
          if(mode==='transition'){
            const prefix=MARKERS.manual.slice(0,-5);await p.click('#editor');await p.keyboard.type(prefix,{delay:40});assert.equal(await val(p,'#editor'),prefix,'ordinary focused prefix exact');
            await until(async()=>{const x=await popup(p);return x.visible&&x.rendererVisible&&x.privacyReady&&x.layout==='ghost'&&x.ghostMode==='inline';},'supplemental actual acknowledged inline Ghost');positiveGhost=true;
            const stillFocused=await p.evaluate(()=>{const e=document.getElementById('editor');const focused=document.activeElement===e;e.setAttribute('autocomplete','one-time-code');return focused;});assert(stillFocused,'attribute transition occurred on actual focused field');
            await until(async()=>{const ui=await popup(p);return !ui.visible&&!ui.rendererVisible;},'protected transition clears real renderer');transitionCleared=true;
            await p.keyboard.press('Tab');assert.equal(await val(p,'#editor'),prefix,'stale Ghost not accepted after protected transition');
            await p.click('#editor');await p.keyboard.press('Control+a');await p.keyboard.press('Backspace');assert.equal(await val(p,'#editor'),'','transition field cleared with native keys');
          }
          await typing(p,mode==='transition'?'#editor':'#api',word);await wait(1800);const ui=await popup(p);assert(!ui.visible&&!ui.rendererVisible,'supplemental sensitive field exposes suggestion renderer');assert(!hasMarker(await storage(opt),word),'supplemental sensitive marker persisted');
          return {realPrivateContext:kind==='private'&&privateProof,exactNativeValue:true,noVisiblePopup:true,notInLocalStorage:true,positiveGhostBeforeTransition:positiveGhost,transitionCleared};
        }finally{if(p)await p.close().catch(()=>{});}
      });
    }
  }finally{if(opt)await opt.close().catch(()=>{});}
  return rows;
}
module.exports={configureFinalSensitiveFixture,runFinalSensitiveProbe};
