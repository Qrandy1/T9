#!/usr/bin/env node
'use strict';
// Controlled real-browser regression: delay the actual engine's response in
// a disposable copy, leaving production decisions and all original tests intact.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {startStaticServer}=require('./run_e2e');
const {withFirefoxSettings,launchFirefox}=require('./firefox');
const {privateText}=require('./private_display');
const dist=path.resolve(process.argv[2]||path.join(__dirname,'../../dist/firefox'));
const ghost='#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word';
async function instrumentedLaunch(dir){
  const filename=path.join(dir,'content.js');
  const source=await fs.readFile(filename,'utf8');
  const anchor='function sendBackgroundMessage(payload,callback){';
  assert.equal(source.split(anchor).length,2);
  await fs.writeFile(filename,source.replace(anchor,anchor+`if(payload.type==="T9_QUERY"){const e=document.documentElement;
const n=Number(e.dataset.testQuery||0)+1;e.dataset.testQuery=String(n);
const original=callback;callback=response=>setTimeout(()=>{original(response);e.dataset.testReply=String(n);},1000);}`));
  return launchFirefox(dir);
}
async function run(context,baseUrl,kind,mode){
  const page=await context.newPage();
  try{
    await page.goto(baseUrl+'/'+kind+'.html');
    await page.waitForTimeout(300);
    await page.evaluate(()=>{
      const el=document.getElementById('editor');
      el.style.cssText='display:block;box-sizing:border-box;width:30ch;height:96px;min-height:0;overflow:auto;font:16px/24px monospace;padding:7px;border:2px solid;white-space:pre-wrap';
      const ancestor=document.createElement('section');ancestor.id='ancestor';ancestor.style.cssText='height:160px;width:620px;overflow:auto';
      const spacer=document.createElement('div');spacer.style.cssText='padding:10px 0 300px';ancestor.append(spacer);document.body.append(ancestor);spacer.append(el);
      const outside=document.createElement('div');outside.id='outside';outside.style.cssText='height:50px;width:200px;overflow:auto';
      const inner=document.createElement('div');inner.style.height='300px';outside.append(inner);document.body.append(outside);
      const next=document.createElement('input');next.id='other';document.body.append(next);
      window.__testScrolls=[];
      document.addEventListener('scroll',event=>window.__testScrolls.push(event.target.id||''),true);
      el.focus();
    });
    const editor=page.locator('#editor');
    await page.waitForTimeout(400);
    await editor.evaluate(el=>{
      const text=('я'.repeat(24)+' ').repeat(9)+'про';
      if(el.isContentEditable){el.textContent=text;getSelection().collapse(el.firstChild,text.length);}
      else{el.value=text;el.setSelectionRange(text.length,text.length);}
      el.scrollTop=el.scrollHeight;
    });
    await page.waitForTimeout(150);
    await page.evaluate(()=>{window.__testScrolls=[];});
    await page.keyboard.insertText('гр');
    const before=await editor.evaluate(el=>el.value??el.textContent);
    assert.ok(before.endsWith('прогр'));
    await page.waitForFunction(()=>Number(document.documentElement.dataset.testQuery||0)>0);
    const query=await page.evaluate(()=>Number(document.documentElement.dataset.testQuery));
    assert.equal(await page.evaluate(()=>Number(document.documentElement.dataset.testReply||0)),0);
    if(mode==='internal'){
      await editor.evaluate(el=>{el.scrollTop=0;});
      await page.waitForFunction(()=>window.__testScrolls.includes('editor'));
      await editor.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    }else if(mode==='ancestor'||mode==='ancestor-offscreen'){
      await page.locator('#ancestor').evaluate(el=>{el.scrollTop=el.scrollHeight;});
      await page.waitForFunction(()=>window.__testScrolls.includes('ancestor'));
      if(mode==='ancestor') await page.locator('#ancestor').evaluate(el=>{el.scrollTop=0;});
    }else if(mode==='offscreen'){
      await editor.evaluate(el=>{el.scrollTop=0;});
      await page.waitForFunction(()=>window.__testScrolls.includes('editor'));
    }else if(mode==='external'){
      await page.locator('#outside').evaluate(el=>{el.scrollTop=100;});
      await page.waitForFunction(()=>window.__testScrolls.includes('outside'));
    }else{
      await page.locator('#other').focus();
    }
    await page.waitForFunction(n=>Number(document.documentElement.dataset.testReply||0)===n,query,{timeout:15000});
    if(mode==='internal'||mode==='ancestor'){
      await page.locator(ghost).waitFor({state:'visible',timeout:5000});
      await page.waitForFunction(()=>document.querySelector('#ru-t9-extension-host')?.shadowRoot?.querySelector('.t9-popup')?.getAttribute('data-t9-privacy-ready')==='true');
      const word=await privateText(page,ghost);assert.match(word,/^прогр.+/);
      await page.keyboard.press('Tab');
      const after=await editor.evaluate(el=>el.value??el.textContent);
      assert.equal(after.replace(/\u00a0/g,' '),before.slice(0,-5)+word+' ');
      await page.keyboard.press('Backspace');
      assert.equal(await editor.evaluate(el=>el.value??el.textContent),before);
    }else{
      await page.waitForTimeout(150);
      assert.equal(await page.locator(ghost).count(),0,'No visible stale/offscreen suggestion');
      await page.keyboard.press('Tab');
      assert.equal(await editor.evaluate(el=>el.value??el.textContent),before,'No undesired text insertion');
    }
    console.log('[PASS]',kind,mode);
  }finally{await page.close();}
}
async function main(){
  const {server,baseUrl}=await startStaticServer();
  const fail=[];
  try{
    await withFirefoxSettings(dist,{popupLayout:'ghost',ghostDisplay:'inline',learningEnabled:false,autoCapitalize:false},async context=>{
      for(const kind of ['textarea','contenteditable'])for(const mode of ['internal','ancestor','offscreen','ancestor-offscreen','external','blur']){
        try{await run(context,baseUrl,kind,mode);}catch(e){fail.push(kind+':'+mode);console.error('[FAIL]',kind,mode,e.stack);}
      }
    },instrumentedLaunch);
  }finally{server.close();}
  assert.deepEqual(fail,[]);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
