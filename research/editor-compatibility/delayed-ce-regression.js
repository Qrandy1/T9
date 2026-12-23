#!/usr/bin/env node
'use strict';
/* Instrumented real Firefox browser regression for EDC-02. A disposable extension
 * copy delays only the runtime transport callbacks for T9_QUERY/T9_AUTOCORRECT;
 * neither repository files, dist, ranking nor replacement logic are changed.
 * Synthetic fixture text only. Positive control must work before a FAIL is a
 * meaningful reproduction. */
const assert=require('node:assert/strict');
const os=require('node:os');const fs=require('node:fs');const path=require('node:path');const http=require('node:http');
const {execFileSync}=require('node:child_process');
const {launchFirefoxBiDi}=require('./firefox-bidi-adapter');
const root=path.resolve(__dirname,'../..');const pause=ms=>new Promise(r=>setTimeout(r,ms));
function state(){const read=id=>document.getElementById(id).textContent.replace(/\u00a0/g,' ');const sel=getSelection(),node=sel.focusNode;return {p1:read('p1'),p2:read('p2'),caretParagraph:node?.parentElement?.closest('p')?.id||node?.id||null,offset:sel.focusOffset,collapsed:sel.isCollapsed,html:document.getElementById('editor').innerHTML};}
function instrument(dir){const p=path.join(dir,'content.js');let source=fs.readFileSync(p,'utf8');const begin=source.indexOf('function sendBackgroundMessage');const end=source.indexOf('function flushClientLatency',begin);const hit=source.slice(begin,end).match(/callback\(\s*response\s*\|\|\s*null\s*\);?/);const needle=hit?.[0];const pos=hit?begin+hit.index:-1;if(begin<0||end<0||pos<0)throw Error('Transport hook anchor not found in current bundle');
const replacement=`        if (payload.type === 'T9_QUERY') {
          setTimeout(() => callback(response || null), 1500); return;
        }
        if (payload.type === 'T9_AUTOCORRECT' && payload.word === 'првиет') {
          document.documentElement.setAttribute('data-t9-audit-queued', JSON.stringify({word:payload.word, result:response && response.autocorrect, reason:response && response.autocorrectReason}));
          setTimeout(() => { callback(response || null); document.documentElement.setAttribute('data-t9-audit-delivered','true'); }, 900); return;
        }
        callback(response || null);`;
source=source.slice(0,pos)+replacement+source.slice(pos+needle.length);fs.writeFileSync(p,source);}
async function main(){const exe=process.env.T9_FIREFOX_ESR_PATH;if(!exe)throw Error('Set T9_FIREFOX_ESR_PATH');const temp=fs.mkdtempSync(path.join(os.tmpdir(),'t9-delayed-ce-'));const result={baseCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),mode:'real Firefox BiDi; disposable content-script transport delays only (T9_QUERY 1500ms, T9_AUTOCORRECT 900ms)',rows:[]};let browser,server;
try{fs.cpSync(path.join(root,'dist/firefox'),temp,{recursive:true});instrument(temp);server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><meta charset="utf-8"><style>body{padding:30px;font:18px sans-serif}#editor{width:500px;min-height:180px;border:1px solid;white-space:pre-wrap}p{margin:8px}</style><div id="editor" contenteditable="true"><p id="p1">один првие</p><p id="p2">два првиет&nbsp;</p></div>');});await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
browser=await launchFirefoxBiDi({executable:exe,extensionDir:temp,settings:{learningEnabled:false,learnOnUndo:false,adaptiveAutocorrect:false,autoCapitalize:false,popupLayout:'ghost'}});result.metadata=browser.metadata;const url=`http://127.0.0.1:${server.address().port}/case`;
let control=false;
for(const move of [false,true]){const id=move?'EDC-02-browser-caret-moved':'EDC-02-browser-same-node-control';const page=await browser.context.newPage();let before,queued,moved,after;
 try{await page.goto(url);await page.click('#p1');await page.keyboard.press('End');await pause(1500);await page.keyboard.type('т');await page.keyboard.press('Space');await page.waitForFunction(()=>document.documentElement.hasAttribute('data-t9-audit-queued'),null,{timeout:12000});queued=await page.evaluate(()=>JSON.parse(document.documentElement.getAttribute('data-t9-audit-queued')));assert.deepEqual(queued,{word:'првиет',result:'привет',reason:'typo'},'expected actual typo reply');before=await page.evaluate(state);assert.equal(before.p1,'один првиет ');assert.equal(before.p2,'два првиет ');assert.equal(before.caretParagraph,'p1');
  if(move){await page.click('#p2');await page.keyboard.press('End');moved=await page.evaluate(state);assert.equal(moved.caretParagraph,'p2');assert.equal(moved.p2,'два првиет ');}
  await page.waitForFunction(()=>document.documentElement.getAttribute('data-t9-audit-delivered')==='true',null,{timeout:12000});await pause(200);after=await page.evaluate(state);
  if(!move){assert.equal(after.p1,'один привет ');assert.equal(after.p2,'два првиет ');control=true;}
  else{assert.ok(control,'positive control not established');assert.equal(after.p1,'один првиет ');assert.equal(after.p2,'два првиет ','a delayed response must not change another paragraph');}
  result.rows.push({id,outcome:'PASS',queued,before,moved,after});
 }catch(error){if(!after)try{after=await page.evaluate(state);}catch{}const outcome=move&&control&&queued&&before&&moved?'FAIL':'BLOCKED';result.rows.push({id,outcome,queued,before,moved,after,error:error.message,expected:error.expected,actual:error.actual});}
 finally{await page.close();}}
} catch(e){result.rows.push({id:'launch/setup',outcome:'BLOCKED',error:e.message});}finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
result.totals=Object.fromEntries(['PASS','FAIL','BLOCKED'].map(x=>[x,result.rows.filter(r=>r.outcome===x).length]));const json=JSON.stringify(result,null,2);const i=process.argv.indexOf('--out');if(i!==-1)fs.writeFileSync(process.argv[i+1],json+'\n');console.log(json);process.exitCode=result.totals.FAIL?1:result.totals.BLOCKED?2:0;
}
main().catch(e=>{console.error(e);process.exitCode=2});
