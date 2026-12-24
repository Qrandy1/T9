#!/usr/bin/env node
'use strict';

// EDC-03: real Firefox, normal native edit and one input listener acting as a
// synchronous formatter. No T9 content-code instrumentation or synthetic reply.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {once} = require('node:events');
const {createHash} = require('node:crypto');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const ROOT = path.resolve(__dirname, '../..');

async function main() {
  const executable = process.env.T9_FIREFOX_ESR_PATH;
  const adapter = process.env.T9_FIREFOX_BIDI_ADAPTER;
  if (!executable || !adapter) throw Error('Set T9_FIREFOX_ESR_PATH and T9_FIREFOX_BIDI_ADAPTER');
  const {launchFirefoxBiDi} = require(path.resolve(adapter));
  const dist = process.env.T9_FIREFOX_DIST || path.join(ROOT, 'dist/firefox');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 't9-edc03-'));
  const server = http.createServer((req,res) => {
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
    res.end('<!doctype html><meta charset="utf-8"><style>input,textarea{width:480px;font:18px sans-serif}</style><input id="input"><textarea id="textarea"></textarea>');
  });
  const rows = [];
  let browser;
  try {
    fs.cpSync(dist, temp, {recursive:true});
    const sha256 = createHash('sha256').update(fs.readFileSync(path.join(temp,'content.js'))).digest('hex');
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    browser = await launchFirefoxBiDi({executable,extensionDir:temp,settings:{
      learningEnabled:false, learnOnUndo:false, adaptiveAutocorrect:false, autoCapitalize:false, popupLayout:'ghost'
    }});
    console.log(JSON.stringify({sha256,metadata:browser.metadata}));
    const cases = [
      {field:'input', mode:'ordinary', expected:'привет '},
      {field:'input', mode:'uppercase', expected:'ПРИВЕТ '},
      {field:'textarea', mode:'uppercase', expected:'ПРИВЕТ '},
      {field:'input', mode:'wrap', expected:'[привет] '},
      {field:'input', mode:'strip-space', expected:'ПРИВЕТ '},
      {field:'input', mode:'reject', expected:'првиет '},
      {field:'input', mode:'prefix-suffix', expected:'alpha ПРИВЕТ  omega'}
    ];
    for (const spec of cases) {
      const page = await browser.context.newPage();
      let observed;
      try {
        await page.goto(`http://127.0.0.1:${server.address().port}/case`);
        await page.click('#'+spec.field);
        await pause(1500);
        const kb = page.keyboard;
        if (spec.mode === 'prefix-suffix') {
          await page.evaluate(field => {const e=document.getElementById(field);e.value='alpha  omega';e.setSelectionRange(6,6);}, spec.field);
        }
        await page.evaluate(({field,mode}) => {
          const el=document.getElementById(field);
          el.__events=[];
          let formatted=false;
          el.addEventListener('input',e=>{
            el.__events.push({value:el.value, type:e.inputType, trusted:e.isTrusted});
            if (formatted || mode==='ordinary') return;
            if (mode==='prefix-suffix' && el.value==='alpha привет  omega') {
              formatted=true;el.value='alpha ПРИВЕТ  omega';el.setSelectionRange(13,13);return;
            }
            if (el.value!=='привет ') return;
            formatted=true;
            const output={uppercase:'ПРИВЕТ ',wrap:'[привет] ','strip-space':'ПРИВЕТ',reject:'првиет'}[mode];
            if (output!==undefined) {el.value=output;el.setSelectionRange(output.length,output.length);}
          });
        },spec);
        await kb.insertText('првиет');
        await page.waitForFunction(()=>Boolean(document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open[data-ghost-mode="chip"]')),null,{timeout:12000});
        await kb.press('Space');
        await pause(420);
        observed=await page.evaluate(field=>{const el=document.getElementById(field);return {value:el.value,selection:[el.selectionStart,el.selectionEnd],events:el.__events};},spec.field);
        const nativeCorrected = spec.mode==='prefix-suffix'?'alpha привет  omega':'привет ';
        assert(observed.events.some(event=>event.value===nativeCorrected),'actual correction not observed by formatter');
        assert.equal(observed.value,spec.expected);
        const caret=spec.mode==='prefix-suffix'?13:spec.expected.length;
        assert.deepEqual(observed.selection,[caret,caret]);
        const insertions=observed.events.slice(6);
        assert.equal(insertions.length, ['strip-space','reject'].includes(spec.mode)?2:1, 'one native trigger only when the formatter did not retain it');
        rows.push({...spec,outcome:'PASS',observed});
      } catch(error) {
        rows.push({...spec,outcome:'FAIL',observed,error:error.message});
      } finally {await page.close();}
    }
    console.log(JSON.stringify(rows,null,2));
    assert(rows.every(row=>row.outcome==='PASS'),'EDC-03 cases failed');
  } finally {
    if(browser) await browser.close();
    if(server.listening) await new Promise(resolve=>server.close(resolve));
    fs.rmSync(temp,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
