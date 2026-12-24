#!/usr/bin/env node
'use strict';
// Deterministic stress of the no-op geometry repaint ACK race.
// The disposable test add-on delays exactly duplicate nonempty paint ACKs;
// production assets on disk are not edited. Native keyboard, synthetic data.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {startStaticServer}=require('./run_e2e');
const {launchFirefox,withFirefoxSettings}=require('./firefox');
const {privateFrame,privateText}=require('./private_display');
const dist=path.resolve(process.argv[2]||path.join(__dirname,'../../dist/firefox'));
const ghost='#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word';

function replaceOnce(source,old,next){
  assert.equal(source.split(old).length,2,'instrumentation target must be unique: '+old);
  return source.replace(old,next);
}
async function instrumentedLaunch(dir){
  // Count invocations, including deduplicated paint attempts. Only numbers
  // are made available in the synthetic page, and only in this test copy.
  const content=path.join(dir,'content.js');
  const source=await fs.readFile(content,'utf8');
  await fs.writeFile(content,replaceOnce(source,'function paintProtectedDisplay(){',
    'function paintProtectedDisplay(){if(popupEl)popupEl.dataset.testPaintCalls=String(1+Number(popupEl.dataset.testPaintCalls||0));'));
  const renderer=path.join(dir,'privacy-display.js');
  let script=await fs.readFile(renderer,'utf8');
  script=replaceOnce(script,'let serial = -1;','let serial = -1; let priorPayload = null;');
  script=replaceOnce(script,"port.postMessage({ kind: 'painted', revision, serial });",`
    const payload = JSON.stringify([revision,data.labels,data.announcement]);
    const duplicate = payload === priorPayload && data.labels.length > 0;
    priorPayload = payload;
    const ack = {kind:'painted',revision,serial};
    view.dataset.testSerial = String(serial);
    view.dataset.testDuplicate = String(duplicate);
    const send = () => { view.dataset.testAckSerial = String(ack.serial); port.postMessage(ack); };
    if (duplicate || view.dataset.testDelayAll==='true') setTimeout(send,1200);
    else send();`);
  await fs.writeFile(renderer,script);
  return launchFirefox(dir);
}
async function run(context,baseUrl,host,mode){
  const page=await context.newPage();
  try{
    await page.goto(baseUrl+'/textarea.html');
    const url=new URL('/textarea.html',baseUrl);url.hostname=host;
    await page.evaluate(src=>new Promise(resolve=>{
      const iframe=document.createElement('iframe');iframe.width='600';iframe.height='250';
      iframe.src=src;iframe.onload=()=>resolve();document.body.prepend(iframe);
    }),url.href);
    const child=page.frames().find(f=>f.parentFrame()&&f.url()===url.href);
    assert.ok(child);
    const editor=child.locator('#editor'), kb=page.keyboard;
    const popup=child.locator('#ru-t9-extension-host .t9-popup');
    await editor.click(); await page.waitForTimeout(350);
    await kb.insertText('прогр');
    await child.locator(ghost).waitFor({state:'visible',timeout:20000});
    await child.waitForFunction(()=>document.querySelector('#ru-t9-extension-host')?.shadowRoot?.querySelector('.t9-popup')?.getAttribute('data-t9-privacy-ready')==='true');
    const rendered=privateFrame(child);assert.ok(rendered);
    const readRenderer=()=>rendered.evaluate(()=>{
      const view=document.querySelector('#t9-private-view');
      return {serial:view.dataset.testSerial,ackSerial:view.dataset.testAckSerial,duplicate:view.dataset.testDuplicate,
        revision:view.getAttribute('data-t9-privacy-revision')};
    });
    const readParent=()=>popup.evaluate(el=>({calls:Number(el.dataset.testPaintCalls||0),
      ready:el.getAttribute('data-t9-privacy-ready'),revision:el.getAttribute('data-t9-privacy-revision'),
      visibility:getComputedStyle(el.getRootNode().querySelector('.t9-private-display')).visibility}));
    await child.waitForFunction(()=>document.querySelector('#ru-t9-extension-host')?.shadowRoot?.querySelector('.t9-popup')?.getAttribute('data-t9-privacy-ready')==='true');
    // Allow any initial duplicate ACKs to settle; this is only setup for
    // controlled stress, not a change to the original frames-only test.
    await page.waitForTimeout(1600);
    const before=await readParent(), first=await readRenderer();
    assert.equal(before.ready,'true');assert.equal(before.visibility,'visible');
    assert.equal(first.revision,before.revision);assert.equal(first.ackSerial,first.serial);
    const word=await privateText(child,ghost);
    // Geometry observer receives a class mutation with no associated CSS.
    // The paint attempt must occur, but its payload should be unchanged.
    if(mode==='noop'){
      await editor.evaluate(el=>el.parentElement.classList.add('t9-test-noop-layout'));
    }else{
      // Trusted renderer automation delays a genuinely changed geometry ACK.
      // No page access to the renderer or candidate text is granted.
      await rendered.evaluate(()=>{document.querySelector('#t9-private-view').dataset.testDelayAll='true';});
      await editor.evaluate(el=>{el.parentElement.style.marginLeft='50px';});
    }
    await child.waitForFunction(calls=>Number(document.querySelector('#ru-t9-extension-host')?.shadowRoot?.querySelector('.t9-popup')?.dataset.testPaintCalls||0)>calls,before.calls);
    const after=await readParent();
    if(mode!=='noop') await rendered.waitForFunction(serial=>
      document.querySelector('#t9-private-view').dataset.testSerial!==serial, first.serial);
    const second=await readRenderer();
    assert.equal(after.revision,before.revision);
    if(mode==='noop' && second.serial!==first.serial) assert.equal(second.duplicate,'true','stress must be no-op payload');
    if(mode!=='noop'){
      assert.notEqual(second.serial,first.serial,'changed geometry requires fresh serial');
      assert.equal(second.duplicate,'false');
      assert.notEqual(second.ackSerial,second.serial,'stress requires outstanding ACK');
      if(mode==='changed-ready'){
        await rendered.waitForFunction(serial=>document.querySelector('#t9-private-view').dataset.testAckSerial===serial,second.serial);
        await page.waitForTimeout(100);
      }
    }
    await kb.press('Tab');
    const actual=await editor.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,document.activeElement===el]);
    console.log(JSON.stringify({host,mode,before,first,after,second,accepted:actual[0]===word+' ',actual}));
    if(mode==='changed-pending'){
      assert.deepEqual(actual.slice(0,3),['прогр',5,5],'Unacknowledged changed geometry must not accept');
    }else{
      assert.deepEqual(actual,[word+' ',word.length+1,word.length+1,true]);
      if(mode==='noop') assert.equal(second.serial,first.serial,'Identical payload must not advance serial');
      await kb.press('Backspace');
      assert.equal(await editor.inputValue(),'прогр');
    }
  }finally{await page.close();}
}
async function main(){
  const {server,baseUrl}=await startStaticServer();
  const failed=[];
  try{
    await withFirefoxSettings(dist,{learningEnabled:false},async context=>{
      for(const host of ['127.0.0.1','localhost']) for(const mode of ['noop','changed-pending','changed-ready']){
        try{await run(context,baseUrl,host,mode);}
        catch(e){failed.push(host+':'+mode);console.error(host,mode,e.stack);}
      }
    },instrumentedLaunch);
  }finally{server.close();}
  assert.deepEqual(failed,[]);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
