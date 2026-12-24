'use strict';
// CRO-01: instrument only the disposable built extension and restore it. No candidate,
// field text, URL, slot ID, or production source is logged by the trace.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { startStaticServer } = require('./run_e2e');
const { resizedFrameCases } = require('./frames');
const { privateFrame, privateText } = require('./private_display');

function replaceOnce(source, old, next) {
  assert.equal(source.split(old).length, 2, 'unique diagnostic insertion point: ' + old);
  return source.replace(old, next);
}

function instrument(source) {
  // Avoid layout reads, logging, or guard re-evaluation before native key
  // processing. Record only actual guard results, then log after dispatch.
  for(const [name,args,callArgs] of [
    ['protectedSuggestionViewReady','index=selectedIndex','index'],
    ['ghostStillVisible','target','target'],
    ['canAcceptSuggestion','target,index=selectedIndex','target,index'],
    ['applySuggestion','index,options={}','index,options']
  ]) {
    const original='cro01Original_'+name;
    source=replaceOnce(source,'function '+name+'('+args+'){',`
function ${name}(${args}){
  const result=${original}(${callArgs});
  if(cro01Trace) cro01Trace.guards.push(['${name}',!!result]);
  return result;
}
function ${original}(${args}){`);
  }
  return replaceOnce(source,'function handleKeyDown(event){',`
let cro01Trace=null;
function cro01State(event){
  const el=activeTarget?.el;
  return {trusted:event.isTrusted,nested:window!==window.top,settingsReady,composing,
    programmatic:isProgrammaticEdit,open:isOpen,suggestionCount:suggestions.length,
    request:latestRequestId,selection:el?.selectionStart===undefined?null:[el.selectionStart,el.selectionEnd],
    inputLength:typeof el?.value==='string'?el.value.length:null,
    revision:protectedRevision,paintedRevision:privateDisplayPainted,serial:protectedPaintSerial,
    ackSerial:paintedProtectedSerial,pendingSlots:pendingProtectedSlots.size,paintedSlots:paintedProtectedSlots.size,
    frameVisible:privateDisplayFrame?.style.visibility==='visible',channelReady:privateDisplayReady,
    hasContext:!!suggestionContext,defaultPrevented:event.defaultPrevented};
}
function handleKeyDown(event){
  if(event.key!=='Tab')return cro01OriginalKeyDown(event);
  const trace={before:cro01State(event),guards:[]};cro01Trace=trace;
  try{return cro01OriginalKeyDown(event);}
  finally{
    cro01Trace=null;trace.after=cro01State(event);
    queueMicrotask(()=>console.log('[CRO01-KEY] '+JSON.stringify(trace)));
  }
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
  const dir=path.resolve(__dirname,'../../dist/chrome');
  const file=path.join(dir,'content.js'), original=await fs.readFile(file,'utf8');
  try {
    await fs.writeFile(file,instrument(original));
    context=await chromium.launchPersistentContext(path.join(temp,'profile'),{
      headless:false,args:['--headless=new','--disable-extensions-except='+dir,'--load-extension='+dir,
        '--no-first-run','--no-default-browser-check']
    });
    context.on('page',page=>page.on('console',msg=>{
      if(msg.text().startsWith('[CRO01-KEY] ')) console.log(msg.text());
    }));
    const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:20000});
    const ready=await worker.evaluate(async()=>{
      const idx=await ensureReady();
      if(idx?.symSpellPromise && !idx.symSpellReady) await idx.symSpellPromise;
      return Boolean(idx && idx.totalWords>100000);
    });
    assert.equal(ready,true,'dictionary ready');
    await worker.evaluate(()=>chrome.storage.local.set({learningEnabled:false}));
    await resizedFrameCases(context,baseUrl,mode==='matched'?waitMatched:null,mode==='original'?privateText:undefined);
  }finally{
    try{if(context) await context.close();}finally{await fs.writeFile(file,original);await fs.rm(temp,{recursive:true,force:true});}
  }
}

async function main(){
  const {server,baseUrl}=await startStaticServer();
  const results={original:[],matched:[]};
  try{
    for(let i=0;i<8;i++) for(const mode of ['original','matched']){
      console.log('[CRO01-START]',i,mode);
      try{await run(baseUrl,mode);results[mode].push('PASS');}
      catch(e){results[mode].push('FAIL');console.error('[CRO01-RESULT]',i,mode,e.stack);}
    }
  }finally{server.close();}
  console.log('[CRO01-TOTAL]',JSON.stringify(results));
  assert.deepEqual(results.matched,Array(8).fill('PASS'));
  // Original results are diagnostic; separate untouched frames-only
  // command still fails if any original strict assertion fails.
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={instrument};
