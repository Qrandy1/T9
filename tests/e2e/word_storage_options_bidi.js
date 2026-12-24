#!/usr/bin/env node
'use strict';
// Real Firefox extension-owned options page in a disposable profile. The
// embedded test-only script clicks actual DOM controls (synthetic clicks,
// not WebDriver pointer input); the extension and browser APIs are real.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');
const {createHash}=require('node:crypto');
const ROOT=path.resolve(__dirname,'../..');

async function optionsProbe(endpoint){
  const check=(condition,label)=>{if(!condition)throw Error(label);};
  const wait=async (fn,label)=>{
    for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,100));}
    throw Error('Timed out: '+label);
  };
  const id=name=>document.getElementById(name);
  if(location.hash==='#disclosure')return;
  const result={};
  try{
    document.querySelector('[data-tab="privacy"]').click();
    const cb=id('opt-store-original-words'), status=id('word-storage-status');
    async function verify(enabled){
      result.checking=enabled;
      await wait(()=>!cb.disabled&&cb.checked===enabled&&status.textContent.startsWith('Подтверждено'),'verified control');
      const stored=await browser.storage.local.get({storeOriginalWords:true});
      const active=await browser.runtime.sendMessage({type:'T9_WORD_STORAGE_POLICY'});
      check(stored.storeOriginalWords===enabled&&active.ok&&active.storeOriginalWords===enabled,'actual stored and active policy');
    }
    await wait(()=>!id('disclosure-actions').disabled,'review');
    if (!(await browser.runtime.sendMessage({type:'T9_WORD_STORAGE_POLICY'})).storeOriginalWords) {
      id('disclosure-personal').click();
    }
    await verify(true);
    cb.click();
    await verify(false);
    check(status.textContent.includes('отключены'),'opt-out status');
    result.toggleVerified=true;
    document.querySelector('[data-tab="data"]').click();
    id('btn-export-json').click();
    check(id('backup-feedback').textContent.includes('Нажмите ещё раз')&&id('btn-export-json').textContent.includes('Подтвердить'),'export privacy warning');
    result.exportWarning=true;
    // Do not download or copy anything; only verify the pre-action warning.
    id('btn-reset-all').click();
    check(id('reset-feedback').textContent.includes('T9 будет ждать нового согласия'),'reset scope warning');
    check((await browser.storage.local.get('storeOriginalWords')).storeOriginalWords===false,'first reset click must not re-enable storage');
    result.resetWarning=true;
    id('btn-reset-all').click();
    await wait(()=>id('reset-feedback').classList.contains('is-ok'),'verified full reset');
    document.querySelector('[data-tab="privacy"]').click();
    await verify(false);
    result.resetDefaultVerified=true;
    result.ok=true;
  }catch(e){
    result.error=String(e);
    result.status=id('word-storage-status').textContent;
    result.disclosure=id('disclosure-status').textContent;
    result.ok=false;
  }
  finally{await fetch(endpoint,{method:'POST',body:JSON.stringify(result)});}
}
async function main(){
  const executable=process.env.T9_FIREFOX_ESR_PATH,adapter=process.env.T9_FIREFOX_BIDI_ADAPTER;
  if(!executable||!adapter)throw Error('Set T9_FIREFOX_ESR_PATH and T9_FIREFOX_BIDI_ADAPTER');
  const {launchFirefoxBiDi}=require(path.resolve(adapter));
  const dist=process.env.T9_FIREFOX_DIST||path.join(ROOT,'dist/firefox');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'t9-word-storage-options-'));
  let receive,browser,timer;
  const report=new Promise(resolve=>{receive=resolve;});
  const server=http.createServer((req,res)=>{
    if(req.url!=='/result'||req.method!=='POST'){res.writeHead(404);res.end();return;}
    let body='';req.on('data',chunk=>{body+=chunk;if(body.length>10000)req.destroy();});
    req.on('end',()=>{res.end('ok');receive(JSON.parse(body));});
  });
  try {
    fs.cpSync(dist,temp,{recursive:true});
    const hashes=Object.fromEntries(['background.js','options.js','options.html'].map(f=>[f,createHash('sha256').update(fs.readFileSync(path.join(temp,f))).digest('hex')]));
    server.listen(0,'127.0.0.1');await once(server,'listening');
    const endpoint=`http://127.0.0.1:${server.address().port}/result`;
    const html=path.join(temp,'options.html');
    const original=fs.readFileSync(html,'utf8');
    assert(original.includes('</body>'));
    fs.writeFileSync(html,original.replace('</body>','<script src="test-retention-options.js"></script></body>'));
    fs.writeFileSync(path.join(temp,'test-retention-options.js'),`(${optionsProbe.toString()})(${JSON.stringify(endpoint)});`);
    fs.appendFileSync(path.join(temp,'background.js'),`\n;setTimeout(()=>browser.tabs.create({url:browser.runtime.getURL('options.html')}),4000);\n`);
    browser=await launchFirefoxBiDi({executable,extensionDir:temp,settings:{learningEnabled:true,autoCapitalize:true}});
    const result=await Promise.race([report,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('options probe timed out')),60000);timer.unref();})]);
    clearTimeout(timer);
    console.log(JSON.stringify({hashes,metadata:browser.metadata,syntheticDomClicks:true,result}));
    assert(result.ok,result.error);
  } finally {
    clearTimeout(timer);
    if(browser) await browser.close();
    if(server.listening) await new Promise(resolve=>server.close(resolve));
    fs.rmSync(temp,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
