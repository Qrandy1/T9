#!/usr/bin/env node
'use strict';
// Actual stock Firefox WITHOUT T9, for native-editor behavior comparisons.
// This is not an extension test and must never increase the T9 pass count.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {launchFirefoxBiDi}=require('./firefox-bidi-adapter');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const executable=process.env.T9_FIREFOX_ESR_PATH;
  if(!executable)throw Error('Set T9_FIREFOX_ESR_PATH');
  const outfile=process.argv[2];
  const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');const file=req.url==='/native-frame.html'?'native-frame.html':'native.html';res.end(fs.readFileSync(path.join(__dirname,file)));});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;const rows=[];
  try{
    browser=await launchFirefoxBiDi({executable,extensionDir:null,settings:{}});
    async function run(name,fn){let page;try{page=await browser.context.newPage();await page.goto('http://127.0.0.1:'+server.address().port+'/native.html');const actual=await fn(page);rows.push({name,outcome:'PASS',actual});}catch(e){rows.push({name,outcome:'FAIL',error:String(e.message||e)});}finally{if(page)await page.close();}}
    await run('EDC-03 baseline: actual native Space with synchronous input formatter',async page=>{
      const field=page.locator('#input');await field.click();
      await field.evaluate(el=>{el.__trace=[];el.addEventListener('input',e=>{el.__trace.push({value:el.value,type:e.inputType,trusted:e.isTrusted});if(el.value==='привет '){el.value='ПРИВЕТ ';el.setSelectionRange(el.value.length,el.value.length);}});});
      // Type the already-correct word (no T9 present), then ONE actual Space.
      await page.keyboard.type('привет',{delay:15});await page.keyboard.press('Space');await pause(350);
      const actual=await field.evaluate(el=>({text:el.value,selection:[el.selectionStart,el.selectionEnd],trace:el.__trace}));
      assert.equal(actual.text,'ПРИВЕТ ');assert.deepEqual(actual.selection,[7,7]);assert.equal(actual.trace.at(-1).trusted,true);return actual;
    });
    await run('Contenteditable native execCommand insertion, Undo and Redo selection control',async page=>{
      const field=page.locator('#rich');await field.click();await page.keyboard.type('alpha прогр',{delay:15});await pause(1300);
      const get=()=>page.evaluate(()=>{const el=document.querySelector('#rich'),s=getSelection();const off=(n,i)=>{const r=document.createRange();r.selectNodeContents(el);r.setEnd(n,i);return r.toString().length};return {text:el.textContent,selection:[off(s.anchorNode,s.anchorOffset),off(s.focusNode,s.focusOffset)].sort((a,b)=>a-b),collapsed:s.isCollapsed};});
      const before=await get();
      await field.evaluate(el=>{const sel=getSelection(),r=document.createRange();r.setStart(el.firstChild,6);r.setEnd(el.firstChild,11);sel.removeAllRanges();sel.addRange(r);});
      // Native browser transaction analogous to extension execCommand path.
      const command=await page.evaluate(()=>document.execCommand('insertText',false,'программу для '));await pause(300);const applied=await get();
      await page.keyboard.press('Control+z');await pause(250);const undone=await get();
      await page.keyboard.press('Control+Shift+z');await pause(250);const redone=await get();
      assert.equal(before.text,'alpha прогр');assert.equal(applied.text,'alpha программу для ');assert.equal(undone.text,before.text);assert.equal(redone.text,applied.text);
      return {command,before,applied,undone,redone};
    });
    const result={kind:'native-browser-no-extension-control',metadata:browser.metadata,rows};
    if(outfile)fs.writeFileSync(outfile,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
    process.exitCode=rows.some(r=>r.outcome!=='PASS')?1:0;
  }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=2;});
