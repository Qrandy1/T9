#!/usr/bin/env node
'use strict';
/* Real Firefox WebDriver BiDi controls for extension-triggered replacement
 * in existing rich markup. No mutation to checked-out source or dist. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {execFileSync}=require('node:child_process');
const {launchFirefoxBiDi}=require('./firefox-bidi-adapter');
const root=path.resolve(__dirname,'../..');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const host='#ru-t9-extension-host .is-open[data-ghost-mode] .is-active .t9-word';
const settings={learningEnabled:false,learnOnUndo:false,adaptiveAutocorrect:false,autoCapitalize:false,popupLayout:'ghost'};
function snapshot(){
 const el=document.getElementById('editor'),sel=getSelection();
 const r=document.createRange();r.selectNodeContents(el);r.setEnd(sel.focusNode,sel.focusOffset);
 return {raw:el.textContent,text:el.textContent.replace(/\u00a0/g,' '),html:el.innerHTML,strong:el.querySelector('strong')?.outerHTML,em:el.querySelector('em')?.textContent.replace(/\u00a0/g,' '),focused:document.activeElement===el,caret:r.toString().length,collapsed:sel.isCollapsed};
}
async function verify(page,text,em){
 await pause(250);
 const s=await page.evaluate(snapshot);
 assert.equal(s.text,text);assert.equal(s.strong,'<strong data-keep="1">alpha</strong>');assert.equal(s.focused,true);assert.equal(s.collapsed,true);assert.equal(s.caret,text.length);
 // The altered token remains italic: trailing browser whitespace may be outside
 // the mark, so do not insist that the delimiter itself carries italic styling.
 if(em!==null)assert.equal(s.em?.trimEnd(),em,'edited token lost italic formatting');return s;
}
async function run(){
 const executable=process.env.T9_FIREFOX_ESR_PATH;if(!executable)throw Error('Set T9_FIREFOX_ESR_PATH');
 const server=http.createServer((req,res)=>{if(req.url!=='/rich'){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><meta charset="utf-8"><style>body{padding:30px;font:18px sans-serif}#editor{min-height:100px;border:1px solid;width:500px;white-space:pre-wrap}</style><div id="editor" contenteditable="true"></div>');});
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
 const base=`http://127.0.0.1:${server.address().port}/rich`;
 const result={baseCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),mode:'real Firefox BiDi; synthetic rich DOM fixture only; trusted key actions',rows:[]};let browser;
 try {
  browser=await launchFirefoxBiDi({executable,extensionDir:path.join(root,'dist/firefox'),settings});result.metadata=browser.metadata;
  for(const [id,partial,last,trigger] of [['rich-ghost-mark','прог','р','Tab'],['rich-autocorrect-mark','првие','т','Space']]){
   const page=await browser.context.newPage();let hint;
   try{
    await page.goto(base);await page.click('#editor');await pause(1500);
    await page.evaluate(prefix=>{const el=document.querySelector('#editor');el.innerHTML='<strong data-keep="1">alpha</strong> <em>'+prefix+'</em>';const range=document.createRange();range.selectNodeContents(el.querySelector('em'));range.collapse(false);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);},partial);
    await page.keyboard.type(last);await page.locator(host).waitFor({state:'visible',timeout:12000});hint=await page.locator(host).textContent();
    const prefix=partial+last;const before=await verify(page,'alpha '+prefix,prefix);
    const corrected=trigger==='Tab'?hint:'привет';assert.ok(trigger==='Tab'?hint.startsWith(prefix):hint==='привет','unexpected candidate '+hint);
    await page.keyboard.press(trigger);const after=await verify(page,'alpha '+corrected+' ',corrected);
    await page.keyboard.press('Backspace');const back=await verify(page,'alpha '+prefix+(trigger==='Space'?' ':''),prefix);
    result.rows.push({id,outcome:'PASS',hint,before,after,back});
   }catch(error){let observed;try{observed=await page.evaluate(snapshot);}catch{}result.rows.push({id,outcome:'FAIL',hint,error:error.message,expected:error.expected,actual:error.actual,observed});}
   finally{await page.close();}
  }
 } catch(e){result.rows.push({id:'launch',outcome:'BLOCKED',error:e.message});}
 finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
 result.totals=Object.fromEntries(['PASS','FAIL','BLOCKED'].map(x=>[x,result.rows.filter(r=>r.outcome===x).length]));
 const output=JSON.stringify(result,null,2);const i=process.argv.indexOf('--out');if(i!==-1)fs.writeFileSync(process.argv[i+1],output+'\n');console.log(output);
 process.exitCode=result.totals.FAIL?1:result.totals.BLOCKED?2:0;
}
run().catch(e=>{console.error(e);process.exitCode=2;});
