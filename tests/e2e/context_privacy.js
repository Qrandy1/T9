#!/usr/bin/env node
'use strict';

// A2 real Firefox test: capture content->background query payloads from ONLY
// synthetic loopback pages in a disposable extension/profile. No production
// bundle is edited: the test-specific background listener is appended to a copy.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const { launchFirefox } = require('./firefox');

const ROOT = path.resolve(__dirname, '../..');
const EXT = process.argv[2] || path.join(ROOT, 'dist/firefox');
const marker = (name) => `synthetic${name}`;
const contexts = [];
let topOrigin = '', frameOrigin = '';

function html(isFrame) {
  const visible = isFrame ? marker('framevisible') : marker('topvisible');
  return `<!doctype html><meta charset="utf-8"><style>
    .css-hide { display:none } .css-invisible { visibility:hidden }
    .opacity-hide { opacity:0 } iframe { width:650px; height:230px; }
    textarea {width:300px;height:60px} input{display:block}
  </style>
  <div id="visible">${visible} ${visible}</div>
  <div class="css-hide">synthetichiddencss synthetichiddencss</div>
  <div class="css-invisible">synthetichiddenvisibility synthetichiddenvisibility</div>
  <div hidden>synthetichiddenattr synthetichiddenattr</div>
  <div aria-hidden="true">synthetichiddenaria synthetichiddenaria</div>
  <div class="opacity-hide"><span>syntheticancestor syntheticancestor</span></div>
  <div data-t9-ignore="true"><span>syntheticprivateignored syntheticprivateignored</span></div>
  <div aria-label="Verification code">syntheticprivatehint syntheticprivatehint</div>
  <details><summary>closed section</summary><span>synthetichiddendetails synthetichiddendetails</span></details>
  <textarea id="normal"></textarea>
  <input id="otp" type="text" placeholder="Enter recovery code">
  <input id="dynamic" type="text">
  <div id="parent"><textarea id="ancestorField"></textarea></div>
  <div id="ce" contenteditable="true">synthetictopicbefore <span class="css-hide">syntheticprivateembedded syntheticprivateembedded</span><span id="ce-active">synthetictopiccurrent synthetic</span></div>
  ${isFrame ? '' : `<iframe id="child" src="${frameOrigin}/frame"></iframe>`}`;
}

function makeServer() {
  return http.createServer((req,res)=>{
    if (req.url === '/capture' && req.method === 'POST') {
      let body=''; req.on('data', chunk=>{body+=chunk;});
      req.on('end',()=>{
        try { const data=JSON.parse(body); if (data.url.startsWith(topOrigin+'/') || data.url.startsWith(frameOrigin+'/')) contexts.push(data); }
        catch (_) {}
        res.end('ok');
      });
    } else {
      res.setHeader('content-type','text/html; charset=utf-8'); res.end(html(req.url==='/frame'));
    }
  });
}
async function waitFor(pred, label, timeout=8000) {
  const until=Date.now()+timeout;
  while(Date.now()<until){const hit=contexts.find(pred);if(hit)return hit;await new Promise(r=>setTimeout(r,40));}
  throw Error(`Missing query: ${label} (captured ${contexts.length})`);
}
function wordList(rec) { return (rec.sessionWords||[]).map(w=>String(w.word).toLowerCase()); }
function assertNoHidden(rec) {
  assert(!JSON.stringify(rec).match(/synthetic(?:hidden|ancestor|private)/i),'Protected context entered background payload');
}
async function query(locator, origin, after, prefix='synthetic') {
  await locator.fill('', {timeout:8000}); await locator.fill(prefix, {timeout:8000});
  return waitFor((r,i)=>i>=after&&r.url.startsWith(origin+'/')&&r.prefix===prefix,`${origin} / ${prefix}`);
}
async function useExtension(settings, run) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'t9-context-probe-'));
  let context;
  try {
    await fs.cp(EXT,dir,{recursive:true});
    const seed={enabled:true,showSuggestions:true,popupDelayMs:0,sessionVocabulary:true,learningEnabled:false,adaptiveAutocorrect:false,debug:false,uiStyleVersion:2,...settings};
    const runId = `run-${Date.now()}-${contexts.length}`;
    const hook=`\nbrowser.storage.local.set(${JSON.stringify(seed)}).then(()=>fetch(${JSON.stringify(topOrigin+'/capture')},{method:'POST',body:JSON.stringify({url:${JSON.stringify(topOrigin+'/ready')},ready:${JSON.stringify(runId)}})}));\nbrowser.runtime.onMessage.addListener((message,sender)=>{
      if(!['T9_QUERY','T9_AUTOCORRECT','T9_NEXT_WORD'].includes(message?.type)||!sender?.url)return false;
      if(!sender.url.startsWith(${JSON.stringify(topOrigin+'/')})&&!sender.url.startsWith(${JSON.stringify(frameOrigin+'/')}))return false;
      fetch(${JSON.stringify(topOrigin+'/capture')},{method:'POST',body:JSON.stringify({url:sender.url,prefix:message.prefix||message.word||'',sessionWords:message.sessionWords||[],topicWords:message.topicWords||[],leftContext:message.leftContext||[],prevWord:message.prevWord||''})}).catch(()=>{});
      return false;
    });\n`;
    await fs.appendFile(path.join(dir,'background.js'),hook);
    context=await launchFirefox(dir);
    await waitFor(r=>r.ready===runId,'settings seed committed');
    await run(context);
  } finally { try { await context?.close(); } finally {await fs.rm(dir,{recursive:true,force:true});} }
}
async function main(){
  const a=makeServer(), b=makeServer(), b6=makeServer();
  a.listen(0,'127.0.0.1'); await once(a,'listening'); topOrigin=`http://127.0.0.1:${a.address().port}`;
  b.listen(0,'127.0.0.1'); await once(b,'listening'); frameOrigin=`http://localhost:${b.address().port}`;
  // localhost may resolve to IPv6 first; both listeners remain on loopback.
  try { b6.listen({port:b.address().port,host:'::1',ipv6Only:true}); await once(b6,'listening'); } catch (_) {}
  try {
    await useExtension({},async context=>{
      const page=await context.newPage();await page.goto(topOrigin+'/',{waitUntil:'domcontentloaded'});
      const normal=page.locator('#normal');
      let r=await query(normal,topOrigin,contexts.length);
      assert(wordList(r).includes('synthetictopvisible'),'Visible page term must still participate'); assertNoHidden(r);
      assert(!wordList(r).includes('syntheticframevisible'),'Top context must not scan iframe documents');
      // Direct CSSOM change has no mutation-observer record. Old 4s cached
      // vocabulary could send a now-invisible term on the next query.
      await page.evaluate(()=>document.styleSheets[0].insertRule('#visible {display:none}',0));
      r=await query(normal,topOrigin,contexts.length);
      assert(!wordList(r).includes('synthetictopvisible'),'Hidden term must not survive previous scan cache'); assertNoHidden(r);
      await page.evaluate(()=>document.styleSheets[0].deleteRule(0));
      r=await query(normal,topOrigin,contexts.length);assert(wordList(r).includes('synthetictopvisible'),'Visible term restored');
      // A real cross-origin frame has its own body scope.
      const frame=page.frameLocator('#child');
      r=await query(frame.locator('#normal'),frameOrigin,contexts.length);
      assert(wordList(r).includes('syntheticframevisible'));assert(!wordList(r).includes('synthetictopvisible'));assertNoHidden(r);
      // Explicitly recognized and dynamically changed sensitive fields.
      const otp=page.locator('#otp');let start=contexts.length;
      await otp.fill('syntheticprivateotp');await page.waitForTimeout(250);
      assert(!contexts.slice(start).some(x=>x.prefix.startsWith('syntheticprivateotp')),'OTP emitted a query');
      const dynamic=page.locator('#dynamic');await query(dynamic,topOrigin,contexts.length,'syntheticdynamic');
      await dynamic.evaluate(el=>{el.type='password';});start=contexts.length;
      await dynamic.fill('syntheticprivatepassword');await page.waitForTimeout(250);
      assert(!contexts.slice(start).some(x=>x.prefix.startsWith('syntheticprivatepassword')),'Dynamic password emitted a query');
      const ancestor=page.locator('#ancestorField');await query(ancestor,topOrigin,contexts.length,'syntheticdynamic');
      start=contexts.length;
      await ancestor.evaluate(el=>{el.parentElement.setAttribute('aria-hidden','true');el.value='syntheticprivateancestor';el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'r'}));});
      await page.waitForTimeout(250);
      assert(!contexts.slice(start).some(x=>x.prefix.startsWith('syntheticprivateancestor')),'Field in excluded ancestor emitted query');
      // A CE hidden inline subtree must not enter topic or adjacent token words.
      const ce=page.locator('#ce');start=contexts.length;
      await ce.evaluate(el=>{el.focus();const t=el.querySelector('#ce-active').firstChild;const range=document.createRange();range.setStart(t,t.length);range.collapse(true);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'c'}));});
      r=await waitFor((x,i)=>i>=start&&x.url.startsWith(topOrigin+'/')&&x.prefix==='synthetic'&&(x.topicWords||[]).includes('synthetictopiccurrent'),'CE payload');
      assertNoHidden(r);assert(!r.leftContext.includes('synthetictopicbefore'),'Adjacent CE context crossed protected inline subtree');
      console.log('✓ Real Firefox: computed CSS/ancestor/ARIA, CSSOM changes, frame-local scope, OTP/password/CE');
    });
    await useExtension({siteFilterMode:'whitelist',allowedSites:['127.0.0.1']},async context=>{
      const page=await context.newPage();await page.goto(topOrigin+'/',{waitUntil:'domcontentloaded'});
      const r=await query(page.locator('#normal'),topOrigin,contexts.length);
      assert(wordList(r).includes('synthetictopvisible'),'Allowed top origin positive control');
      const start=contexts.length;const frame=page.frameLocator('#child');await frame.locator('#normal').fill('syntheticblockedframe');await page.waitForTimeout(450);
      assert(!contexts.slice(start).some(x=>x.url.startsWith(frameOrigin+'/')),'Disallowed child origin emitted context: '+JSON.stringify(contexts.slice(start)));
      console.log('✓ Real Firefox: whitelist allows top host, blocks child origin');
    });
  } finally {await Promise.all([a,b,b6].map(server=>new Promise(r=>server.close(r))));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
