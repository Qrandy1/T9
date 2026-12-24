#!/usr/bin/env node
'use strict';
// EDC-01: real Firefox + native key input, actual engine response. Only the
// native CE execCommand result is forced false in a disposable package copy.
// Not a claim that stock Firefox normally declines execCommand on these pages.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');
const {createHash}=require('node:crypto');
const ROOT=path.resolve(__dirname,'../..');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function instrument(dir){
  const file=path.join(dir,'content.js'),source=fs.readFileSync(file,'utf8');
  const from=source.indexOf('function replaceContentEditableText'),to=source.indexOf('const afterExecNorm',from);
  const hits=[...source.slice(from,to).matchAll(/executed\s*=\s*document\.execCommand\(\s*["']insertText["']\s*,\s*(?:false|!1)\s*,\s*replacement\s*\)/g)];
  assert(from>=0&&to>from&&hits.length===1,'exactly one forced fallback anchor');
  const i=from+hits[0].index;
  const forced = "(document.documentElement.getAttribute('data-t9-audit-mode')==='cancel-undo'&&replacement==='привет '?document.execCommand('insertText',false,replacement):(document.documentElement.setAttribute('data-t9-audit-forced-fallback','true'),false))";
  let patched=source.slice(0,i)+'executed='+forced+source.slice(i+hits[0][0].length);
  // Synthetic clipboard access differs across browsers/realms. Observe only a
  // boolean for our test text, never route it through a production channel.
  const guard=/if\(payload!==replacement\)return declineEdit\(\)/;
  if(guard.test(patched)){
    patched=patched.replace(guard,"document.documentElement.setAttribute('data-t9-audit-paste-own',String(payload===replacement));$&");
  }else{
    const dispatch=/root\.dispatchEvent\(\s*pasteEv\s*\)/g;
    assert.equal([...patched.matchAll(dispatch)].length,1);
    patched=patched.replace(dispatch,"(document.documentElement.setAttribute('data-t9-audit-paste-own',String(pasteEv.clipboardData?.getData('text/plain')===replacement)),root.dispatchEvent(pasteEv))");
  }
  fs.writeFileSync(file,patched);
  return createHash('sha256').update(source).digest('hex');
}
function snapshot(){
  const el=document.querySelector('#editor'),sel=getSelection();
  let caret=null;
  if(sel.focusNode&&el.contains(sel.focusNode)){
    const r=document.createRange();r.selectNodeContents(el);r.setEnd(sel.focusNode,sel.focusOffset);caret=r.toString().replace(/[\u200B-\u200D\uFEFF]/g,'').length;
  }
  return {text:el.textContent.replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/\u00a0/g,' '),raw:el.textContent,caret,collapsed:sel.isCollapsed,focused:document.activeElement?.id,
    trace:window.trace,pasteOwn:document.documentElement.getAttribute('data-t9-audit-paste-own'),forced:document.documentElement.hasAttribute('data-t9-audit-forced-fallback')};
}
async function main(){
  const executable=process.env.T9_FIREFOX_ESR_PATH,adapter=process.env.T9_FIREFOX_BIDI_ADAPTER;
  if(!executable||!adapter)throw Error('Set T9_FIREFOX_ESR_PATH and T9_FIREFOX_BIDI_ADAPTER');
  const {launchFirefoxBiDi}=require(path.resolve(adapter));
  const dist=process.env.T9_FIREFOX_DIST||path.join(ROOT,'dist/firefox');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'t9-edc01-'));
  const server=http.createServer((req,res)=>{
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    res.end('<!doctype html><meta charset="utf-8"><style>body{padding:30px;font:18px sans-serif}#editor{width:500px;min-height:100px;border:1px solid;white-space:pre-wrap}</style><div id="editor" contenteditable="true"></div><input id="next">');
  });
  const rows=[];let browser;
  try{
    fs.cpSync(dist,temp,{recursive:true});
    const sha256=instrument(temp);
    server.listen(0,'127.0.0.1');await once(server,'listening');
    browser=await launchFirefoxBiDi({executable,extensionDir:temp,settings:{learningEnabled:false,learnOnUndo:false,adaptiveAutocorrect:false,autoCapitalize:false,popupLayout:'ghost'}});
    console.log(JSON.stringify({sha256,metadata:browser.metadata,forcedNativeFallback:true}));
    for(const mode of ['handled-first','cancel-first','handled-second','cancel-second','paste-if-readable','cancel-paste','invisible-only','cancel-tab','cancel-undo']){
      const page=await browser.context.newPage();let before,after;
      try{
        await page.goto(`http://127.0.0.1:${server.address().port}/case`);
        await page.click('#editor');await pause(1500);
        await page.evaluate(mode=>{
          const el=document.querySelector('#editor');window.trace=[];document.documentElement.setAttribute('data-t9-audit-mode',mode);
          for(const name of ['beforeinput','input','paste'])el.addEventListener(name,e=>{
            if(!e.isTrusted&&(name==='beforeinput'||name==='paste')){
              const kind=name==='paste'?'paste':e.inputType;
              const data=e.data??e.clipboardData?.getData('text/plain');
              const first=kind==='insertReplacementText',second=kind==='insertText',paste=kind==='paste';
              const deny=(mode==='cancel-first'&&first)||(mode==='cancel-second'&&second)||(mode==='cancel-paste'&&paste)||
                (mode==='cancel-tab'&&first)||(mode==='invisible-only'&&first)||(mode==='cancel-undo'&&data==='првиет '&&first)||(mode==='paste-if-readable'&&paste&&!data);
              const accept=(mode==='handled-first'&&first)||(mode==='handled-second'&&second)||(mode==='paste-if-readable'&&paste&&Boolean(data));
              if(deny||accept)e.preventDefault();
              if(mode==='invisible-only'&&first)el.firstChild.data='\u200B'+el.firstChild.data;
              if(accept){el.textContent=data;const selection=getSelection(),r=document.createRange();r.selectNodeContents(el);r.collapse(false);selection.removeAllRanges();selection.addRange(r);}
            }
            window.trace.push({event:name,type:e.inputType??null,data:e.data??e.clipboardData?.getData('text/plain')??null,
              trusted:e.isTrusted,cancelled:e.defaultPrevented,text:el.textContent.replace(/\u00a0/g,' ')});
          });
        },mode);
        const tab=mode==='cancel-tab';
        await page.keyboard.type(tab?'прогр':'првиет');
        await page.waitForFunction(mode=>Boolean(document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open[data-ghost-mode="'+mode+'"]')),tab?'inline':'chip',{timeout:12000});
        before=await page.evaluate(snapshot);
        assert.equal(before.text,tab?'прогр':'првиет');assert.equal(before.caret,tab?5:6);
        await page.keyboard.press(tab?'Tab':'Space');
        await pause(350);
        if(mode==='cancel-undo'){
          const corrected=await page.evaluate(snapshot);assert.equal(corrected.text,'привет ');
          await page.keyboard.press('Backspace');await pause(350);
        }
        after=await page.evaluate(snapshot);
        assert(after.forced,'forced fallback must execute');
        const synth=after.trace.filter(e=>!e.trusted&&(e.event==='beforeinput'||e.event==='paste'));
        const pasteCase=mode.endsWith('paste')||mode==='paste-if-readable';
        if(pasteCase&&after.pasteOwn==='false'){
          assert(!synth.some(e=>e.event==='paste'),'unreadable clipboard payload must never be dispatched');
          assert.equal(synth.length,2,'only the two ignored beforeinput events');
        }else{
          assert(synth.some(e=>e.cancelled),'actual editor cancellation must be observed');
          const expectedEvents=mode.endsWith('first')||mode==='invisible-only'||tab?1:mode.endsWith('second')?2:pasteCase?3:1;
          assert.equal(synth.length,expectedEvents,'do not dispatch another fallback after cancellation/handling');
        }
        if(tab){
          assert.equal(after.text,'прогр','declined completion must not edit text');assert.equal(after.focused,'next','native Tab must not be swallowed');
        }else{
          const pasteReadable=mode==='paste-if-readable'&&synth.some(e=>e.event==='paste'&&e.data==='привет ');
          const expected=mode==='cancel-undo'?'привет':(mode.startsWith('cancel-')||mode==='invisible-only'||(mode==='paste-if-readable'&&!pasteReadable))?'првиет ':'привет ';
          assert.equal(after.text,expected,'decline must preserve native key, handled must not duplicate it');assert.equal(after.caret,expected.length);
          assert.equal(after.collapsed,true);
          if(mode==='invisible-only')assert.equal(after.raw,'\u200Bпрвиет ','preserve invisible editor decoration and visible caret');
        }
        rows.push({mode,outcome:'PASS',before,after});
      }catch(e){rows.push({mode,outcome:'FAIL',before,after:after||await page.evaluate(snapshot).catch(()=>null),error:e.message});}
      finally{await page.close();}
    }
    console.log(JSON.stringify(rows,null,2));
    assert(rows.every(r=>r.outcome==='PASS'),'EDC-01 browser regression failed');
  }finally{if(browser)await browser.close();if(server.listening)await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
