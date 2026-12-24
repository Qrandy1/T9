#!/usr/bin/env node
'use strict';
// Diagnostic, not a replacement for frames.js. No page script reads renderer
// labels. Only the trusted test driver resolves the extension-origin slots.
// Run after node build.js all:
// node tests/e2e/c2_iframe_readiness.js [--dist=/absolute/dist/firefox] [--runs=3]
const assert = require('node:assert/strict');
const path = require('node:path');
const {startStaticServer} = require('./run_e2e');
const {withFirefoxSettings} = require('./firefox');
const {privateFrame, privateText} = require('./private_display');

const arg = (name, fallback) => process.argv.find(v => v.startsWith('--' + name + '='))?.split('=').slice(1).join('=') || fallback;
const dist = path.resolve(arg('dist', path.join(__dirname, '../../dist/firefox')));
const runs = Number(arg('runs', '3'));
const ghostSelector = '#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word';

// Executed in the page: only public slot geometry, revision, readiness,
// selection and focus. Never private renderer text.
function snapshot() {
  const editor = document.querySelector('#editor');
  const root = document.querySelector('#ru-t9-extension-host')?.shadowRoot;
  const popup = root?.querySelector('.t9-popup');
  const view = root?.querySelector('.t9-private-display');
  const word = popup?.querySelector('.is-active .t9-word');
  const box = view?.getBoundingClientRect();
  const style = view && getComputedStyle(view);
  return {
    revision:popup?.getAttribute('data-t9-privacy-revision'),
    ready:popup?.getAttribute('data-t9-privacy-ready'),
    open:popup?.classList.contains('is-open') || false,
    visible:!!(box?.width && box?.height && style.visibility === 'visible' &&
      style.display !== 'none' && style.opacity !== '0'),
    popupOpacity:popup && getComputedStyle(popup).opacity,
    slots:Array.from(word?.querySelectorAll('[data-t9-private-slot]') || [],
      node=>node.getAttribute('data-t9-private-slot')),
    focus:document.activeElement===editor,
    selection:[editor.selectionStart,editor.selectionEnd]
  };
}
async function inspect(frame) {
  const parent = await frame.evaluate(snapshot);
  const renderer = privateFrame(frame);
  const painted = renderer && await renderer.evaluate(() => ({
    revision:document.querySelector('#t9-private-view')?.getAttribute('data-t9-privacy-revision'),
    slots:Array.from(document.querySelectorAll('.t9-private-text[data-t9-private-slot]'), el=>el.getAttribute('data-t9-private-slot'))
  })).catch(()=>null);
  return {parent,painted};
}
function ready(s) {
  const p = s.parent, r = s.painted;
  return !!(p.ready==='true' && p.visible && p.open && p.popupOpacity!=='0' &&
    p.focus && p.selection[0]===p.selection[1] && p.revision && r?.revision===p.revision &&
    p.slots.some(slot=>r.slots.includes(slot)));
}
async function waitReady(frame) {
  const deadline=Date.now()+5000;
  let state;
  do {
    state=await inspect(frame);
    if(ready(state)) return state;
    await new Promise(resolve=>setTimeout(resolve,20));
  } while(Date.now()<deadline);
  throw Error('Matching visible renderer not ready: '+JSON.stringify(state));
}
async function scenario(context, baseUrl, host, matched) {
  const page=await context.newPage();
  try {
    await page.addInitScript({content:'window.__t9Snapshot = '+snapshot.toString()+';'});
    await page.goto(baseUrl+'/textarea.html');
    const url=new URL('/textarea.html',baseUrl);
    url.hostname=host;
    await page.evaluate(src=>new Promise(resolve=>{
      const iframe=document.createElement('iframe');
      iframe.width='1'; iframe.height='250'; iframe.src=src;
      iframe.onload=()=>resolve(); document.body.prepend(iframe);
    }),url.href);
    const child=page.frames().find(frame=>frame.parentFrame() && frame.url()===url.href);
    assert.ok(child);
    await page.waitForTimeout(300);
    assert.equal(await child.evaluate(()=>innerWidth),1);
    assert.equal(await child.locator('#ru-t9-extension-host').count(),0);
    await page.locator('iframe').evaluate(el=>{el.width='600';});
    await child.waitForFunction(()=>innerWidth===600);
    const editor=child.locator('#editor'), kb=page.keyboard;
    const ghost=child.locator(ghostSelector);
    const read=()=>editor.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,document.activeElement===el]);
    const verify=async(text,start=text.length,end=start)=>assert.deepEqual(await read(),[text,start,end,true]);
    const type=async text=>{
      await kb.press('Control+a'); await kb.press('Backspace'); await kb.insertText(text);
      await ghost.waitFor({state:'visible',timeout:10000}); await verify(text);
    };
    await editor.click(); await page.waitForTimeout(350);
    await kb.insertText('прогр'); await ghost.waitFor({state:'visible',timeout:20000});
    if(matched) await waitReady(child);
    const initial=await privateText(child,ghost);
    await kb.press('Tab'); await verify(initial+' ');
    await kb.press('Control+z'); await verify('прогр');
    await kb.press('Control+Shift+z'); await verify(initial+' ');
    await type('прогр'); await kb.press('Escape');
    await ghost.waitFor({state:'hidden',timeout:2000}); await verify('прогр');
    await type('прогр'); await kb.press('Shift+ArrowLeft'); await verify('прогр',4,5);
    await ghost.waitFor({state:'hidden',timeout:2000});
    // Install capture listener before End. Window capture precedes the
    // extension's document-level capture handler, avoiding an extra roundtrip
    // between reading the label and the original Tab.
    await child.evaluate(() => {
      window.addEventListener('keydown', function observe(event){
        if(event.key!=='Tab') return;
        window.__t9TestTabState=window.__t9Snapshot();
        window.removeEventListener('keydown',observe,true);
      },true);
    });
    await kb.press('End');
    await ghost.waitFor({state:'visible',timeout:5000});
    const before=matched ? await waitReady(child) : null;
    const word=await privateText(child,ghost);
    await kb.press('Tab');
    const atKey=await child.evaluate(()=>window.__t9TestTabState);
    const actual=await read();
    const accepted=JSON.stringify(actual)===JSON.stringify([word+' ',word.length+1,word.length+1,true]);
    if(!accepted) assert.equal(actual[0],'прогр','No loss/duplication on declined Tab');
    console.log(JSON.stringify({host,matched,accepted,before,atKey,actual}));
    if(accepted){
      await kb.press('Backspace'); await verify('прогр');
      await type('доброго '); if(matched) await waitReady(child);
      assert.equal(await privateText(child,ghost),'времени суток');
      await kb.press('Control+ArrowRight'); await verify('доброго времени ');
    }
    return accepted;
  } finally {await page.close();}
}
async function main(){
  assert.ok(Number.isInteger(runs)&&runs>0&&runs<=20);
  const {server,baseUrl}=await startStaticServer();
  const totals={immediate:{pass:0,fail:0,error:0},matched:{pass:0,fail:0,error:0}};
  try {
    for(let i=0;i<runs;i++) for(const matched of [false,true]) {
      const t=totals[matched?'matched':'immediate'];
      try {
        await withFirefoxSettings(dist,{learningEnabled:false},async context=>{
          for(const host of ['127.0.0.1','localhost']) {
            try {const pass=await scenario(context,baseUrl,host,matched); t[pass?'pass':'fail']++;}
            catch(e){t.error++;console.error('Scenario error',host,matched,e.stack);}
          }
        });
      } catch(e){t.error++;console.error('Profile error',matched,e.stack);}
    }
  } finally {server.close();}
  console.log('TOTAL',JSON.stringify(totals));
  // Matched-ready path is strict; immediate results are separately reported
  // as diagnostics (the original strict E2E is unchanged).
  assert.equal(totals.matched.pass,runs*2);
  assert.equal(totals.matched.fail+totals.matched.error,0);
  assert.equal(totals.immediate.error,0);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
