'use strict';
// CRO-01: use a disposable copy of the exact built extension. No candidate,
// field text, URL, slot ID, or production source is logged by the trace.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { startStaticServer } = require('./run_e2e');
const { resizedFrameCases } = require('./frames');
const { privateFrame } = require('./private_display');

function replaceOnce(source, old, next) {
  assert.equal(source.split(old).length, 2, 'unique diagnostic insertion point: ' + old);
  return source.replace(old, next);
}

function instrument(source) {
  source=replaceOnce(source,'function ghostStillVisible(target){',`
function ghostStillVisible(target){
  const result=cro01OriginalGhostVisible(target);
  if(cro01TraceKey) console.log('[CRO01] '+JSON.stringify({phase:'ghost-guard',result}));
  return result;
}
function cro01OriginalGhostVisible(target){`);
  source=replaceOnce(source,'function canAcceptSuggestion(target,index=selectedIndex){',`
function canAcceptSuggestion(target,index=selectedIndex){
  const result=cro01OriginalCanAccept(target,index);
  if(cro01TraceKey) console.log('[CRO01] '+JSON.stringify({phase:'accept-guard',result:!!result}));
  return result;
}
function cro01OriginalCanAccept(target,index=selectedIndex){`);
  source=replaceOnce(source,'function applySuggestion(index,options={}){',`
function applySuggestion(index,options={}){
  const result=cro01OriginalApply(index,options);
  if(cro01TraceKey) console.log('[CRO01] '+JSON.stringify({phase:'apply',result:!!result}));
  return result;
}
function cro01OriginalApply(index,options={}){`);
  return replaceOnce(source, 'function handleKeyDown(event){', `
let cro01TraceKey=false;
function cro01State(event, target = activeTarget) {
  const el = target?.el;
  const row = listEl && Array.from(listEl.children || []).find(node => privateRowIndex.get(node) === selectedIndex);
  return {key:event.key, shift:event.shiftKey, trusted:event.isTrusted,
    nested:window !== window.top, settingsReady, composing, programmatic:isProgrammaticEdit,
    open:isOpen, suggestionCount:suggestions.length, selectedIndex, request:latestRequestId,
    targetFocused:!!(target && isTargetFocused(target)), targetMatches:!!(target && activeTarget?.el === el),
    selection:el?.selectionStart === undefined ? null : [el.selectionStart,el.selectionEnd],
    inputLength:typeof el?.value === 'string' ? el.value.length : null,
    contextValid:!!(suggestionContext && suggestionContext()), revision:protectedRevision,
    paintedRevision:privateDisplayPainted, serial:protectedPaintSerial,
    ackSerial:paintedProtectedSerial, labelCount:protectedLabels.size,
    pendingSlots:pendingProtectedSlots.size, paintedSlots:paintedProtectedSlots.size,
    selectedPainted:!!(row && Array.from(protectedLabels).some(([node,record])=>row.contains(node)&&paintedProtectedSlots.has(record.slot))),
    frameIntact:protectedFrameIntact(), frameVisible:privateDisplayFrame?.style.visibility === 'visible',
    channelReady:privateDisplayReady, viewReady:protectedSuggestionViewReady(),
    popupReady:popupEl?.getAttribute('data-t9-privacy-ready') === 'true',
    popupOpacity:popupEl ? Number(getComputedStyle(popupEl).opacity) : null,
    documentFocus:document.hasFocus(), observedAt:Math.round(performance.now()),
    defaultPrevented:event.defaultPrevented};
}
function handleKeyDown(event){
  const trace = event.key === 'Tab' || event.key === 'End' || (event.shiftKey && event.key === 'ArrowLeft');
  if(!trace) return cro01OriginalKeyDown(event);
  console.log('[CRO01] '+JSON.stringify({phase:'before',...cro01State(event)}));
  cro01TraceKey=true;
  try {return cro01OriginalKeyDown(event);}
  finally {cro01TraceKey=false;console.log('[CRO01] '+JSON.stringify({phase:'after',...cro01State(event)}));}
}
function cro01OriginalKeyDown(event){`);
}

// Match both parent ACK and renderer revision, not just public placeholder
// visibility. No test asserts less than the existing native keyboard suite.
async function waitMatched(frame, site) {
  const deadline = Date.now() + 5000;
  let last;
  do {
    const parent = await frame.evaluate(() => {
      const r=document.querySelector('#ru-t9-extension-host')?.shadowRoot;
      const p=r?.querySelector('.t9-popup'), f=r?.querySelector('.t9-private-display');
      return {ready:p?.getAttribute('data-t9-privacy-ready')==='true',
        revision:p?.getAttribute('data-t9-privacy-revision'),
        visible:!!(f && getComputedStyle(f).visibility==='visible'),
        open:p?.classList.contains('is-open')};
    });
    const renderer=privateFrame(frame);
    const painted=renderer && await renderer.evaluate(()=>({
      revision:document.querySelector('#t9-private-view')?.getAttribute('data-t9-privacy-revision'),
      slots:document.querySelectorAll('.t9-private-text[data-t9-private-slot]').length
    })).catch(()=>null);
    last={parent,painted};
    if(parent.ready && parent.visible && parent.open && painted?.slots>0 && parent.revision===painted.revision){
      console.log('[CRO01-MATCH] '+JSON.stringify({site,...last}));
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,20));
  }while(Date.now()<deadline);
  throw Error('Matching renderer ACK not observed: '+JSON.stringify(last));
}

async function run(baseUrl, mode) {
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'t9-cro01-'));
  let context;
  try {
    const dir=path.join(temp,'extension');
    await fs.cp(path.resolve(__dirname,'../../dist/chrome'),dir,{recursive:true});
    const file=path.join(dir,'content.js');
    await fs.writeFile(file,instrument(await fs.readFile(file,'utf8')));
    context=await chromium.launchPersistentContext(path.join(temp,'profile'),{
      headless:false,args:['--headless=new','--disable-extensions-except='+dir,'--load-extension='+dir,
        '--no-first-run','--no-default-browser-check']
    });
    context.on('page',page=>page.on('console',msg=>{
      if(msg.text().startsWith('[CRO01] ')) console.log(msg.text());
    }));
    const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:20000});
    const ready=await worker.evaluate(async()=>{
      await chrome.storage.local.set({learningEnabled:false});
      const idx=await ensureReady();
      if(idx?.symSpellPromise && !idx.symSpellReady) await idx.symSpellPromise;
      return Boolean(idx && idx.totalWords>100000);
    });
    assert.equal(ready,true,'dictionary ready');
    await resizedFrameCases(context,baseUrl,mode==='matched'?waitMatched:null);
  }finally{
    try{if(context) await context.close();}finally{await fs.rm(temp,{recursive:true,force:true});}
  }
}

async function main(){
  const {server,baseUrl}=await startStaticServer();
  const results={original:[],matched:[]};
  try{
    for(let i=0;i<5;i++) for(const mode of ['original','matched']){
      console.log('[CRO01-START]',i,mode);
      try{await run(baseUrl,mode);results[mode].push('PASS');}
      catch(e){results[mode].push('FAIL');console.error('[CRO01-RESULT]',i,mode,e.stack);}
    }
  }finally{server.close();}
  console.log('[CRO01-TOTAL]',JSON.stringify(results));
  assert.deepEqual(results.matched,Array(5).fill('PASS'));
  // Original results are diagnostic; separate untouched frames-only
  // command still fails if any original strict assertion fails.
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={instrument};
