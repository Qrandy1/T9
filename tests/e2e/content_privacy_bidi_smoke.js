#!/usr/bin/env node
'use strict';
// Scoped real-Firefox check using the existing hostile page-world probe.
// This is not a replacement for the full Playwright A3 matrix.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {once} = require('node:events');
const {createHash} = require('node:crypto');
const vm = require('node:vm');
const ROOT = path.resolve(__dirname, '../..');
const marker = 'zzprivacycanaryexample', prefix = 'zzprivacy', tail = marker.slice(prefix.length);
const hostId = 'ru-t9-extension-host';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const source = fs.readFileSync(path.join(__dirname, 'content_privacy.js'), 'utf8');
const from = source.indexOf('function installHostProbe(');
const to = source.indexOf('async function serverFixture(', from);
assert(from >= 0 && to > from, 'reuse full existing page-world probe');
const probe = vm.runInNewContext('(' + source.slice(from, to).trim() + ')');

async function main() {
  const executable = process.env.T9_FIREFOX_ESR_PATH, adapter = process.env.T9_FIREFOX_BIDI_ADAPTER;
  if (!executable || !adapter) throw Error('Set T9_FIREFOX_ESR_PATH and T9_FIREFOX_BIDI_ADAPTER');
  const {launchFirefoxBiDi} = require(path.resolve(adapter));
  const dist = process.env.T9_FIREFOX_DIST || path.join(ROOT,'dist/firefox');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'t9-private-bidi-'));
  let receive, browser;
  const seed = new Promise(resolve => {receive=resolve;});
  const server = http.createServer((req,res)=>{
    if(req.url==='/seed' && req.method==='POST') {
      let body='';
      req.on('data', chunk=>{body+=chunk;if(body.length>10000)req.destroy();});
      req.on('end',()=>{res.end('ok');receive(JSON.parse(body));});return;
    }
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    res.end(`<!doctype html><meta charset="utf-8">
      <style>body{margin:40px}textarea,input{display:block;width:480px;padding:12px;font:18px monospace}textarea{height:110px}</style>
      <button id="blur">Leave field</button><textarea id="editor"></textarea><input id="otp" autocomplete="one-time-code">`);
  });
  let seedTimer;
  try {
    fs.cpSync(dist,tmp,{recursive:true});
    const sha256=createHash('sha256').update(fs.readFileSync(path.join(tmp,'content.js'))).digest('hex');
    server.listen(0,'127.0.0.1');await once(server,'listening');
    const base=`http://127.0.0.1:${server.address().port}`;
    const settings={enabled:true,popupLayout:'horizontal',showSuggestions:true,popupDelayMs:0,
      learningEnabled:false,typingSpeedEnabled:false,autoCapitalize:false,insertSpaceAfterAccept:true,sessionVocabulary:false};
    // Test-only seed in the disposable background copy; verify a genuine
    // engine candidate before a negative page-world observation can pass.
    fs.appendFileSync(path.join(tmp,'background.js'),`\n;setTimeout(async()=>{try{
      await chrome.storage.local.set({userDict:{${JSON.stringify(marker)}:{word:${JSON.stringify(marker)},count:100,source:'manual',addedAt:Date.now()}}});
      await new Promise(r=>setTimeout(r,1200));const idx=await ensureReady();if(idx.symSpellPromise)await idx.symSpellPromise;
      const result=querySuggestions(idx,${JSON.stringify(prefix)},5,{});
      await fetch(${JSON.stringify(base+'/seed')},{method:'POST',body:JSON.stringify({ok:true,suggestions:result.suggestions})});
    }catch(e){await fetch(${JSON.stringify(base+'/seed')},{method:'POST',body:JSON.stringify({ok:false,error:String(e)})});}},3000);\n`);
    browser=await launchFirefoxBiDi({executable,extensionDir:tmp,settings});
    const seeded=await Promise.race([seed,new Promise((_,reject)=>{seedTimer=setTimeout(()=>reject(Error('synthetic seed timeout')),45000);seedTimer.unref();})]);
    clearTimeout(seedTimer);
    assert(seeded.ok && seeded.suggestions.includes(marker),'actual engine must return synthetic private marker');
    console.log(JSON.stringify({sha256,metadata:browser.metadata,engineMarker:true}));
    const page=await browser.context.newPage();
    try {
      await page.goto(base);
      assert.equal(await page.evaluate(()=>Boolean(document.getElementById('ru-t9-extension-host'))),false,'probe must precede lazy host creation');
      await page.evaluate(probe,{marker,tail,hostId});
      await page.click('#editor');await pause(1500);
      await page.keyboard.type(prefix,{delay:50});
      await page.waitForFunction(()=>Boolean(document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.t9-private-display')),null,{timeout:12000});
      const frame=page.frameLocator('#ru-t9-extension-host .t9-private-display');
      let painted=false;
      for(let n=0;n<40&&!painted;n++){
        painted=await frame.evaluate(({marker,tail})=>Array.from(document.querySelectorAll('.t9-private-text')).some(el=>el.textContent.includes(marker)||el.textContent.includes(tail)),{marker,tail}).catch(()=>false);
        if(!painted)await pause(100);
      }
      assert(painted,'trusted frame must contain the actual synthetic candidate');
      const rendererState=()=>page.evaluate(()=>{
        const f=document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.t9-private-display');
        if(!f)return {present:false,visible:false};
        const style=getComputedStyle(f),rect=f.getBoundingClientRect();
        return {present:true,visible:style.display!=='none'&&style.visibility!=='hidden'&&Number(style.opacity)>0&&rect.width>0&&rect.height>0};
      });
      assert((await rendererState()).visible,'real marker must be visible to the user');
      const assertCleared=async label=>{
        const state=await rendererState();
        assert(!state.visible,label+': renderer hidden');
        if(state.present) {
          const cleared=await frame.evaluate(()=>!document.getElementById('t9-private-view').textContent&&!document.getElementById('t9-private-announcement').textContent);
          assert(cleared,label+': no retained renderer text/announcement');
        }
      };
      const read=()=>page.evaluate(()=>window.__t9PrivacyProbe.snapshot());
      const initial=await read();assert(initial.snapshots>0);assert.deepEqual(initial.hits,[]);
      const boundary=await page.evaluate(()=>window.__t9PrivacyProbe.inaccessibleRenderer());
      assert(boundary.seen>0 && boundary.readable===0,'page cannot read extension origin frame');
      assert(await page.evaluate(()=>window.__t9PrivacyProbe.forgeRendererChannel()),'forged channel attempted');
      await pause(600);assert.deepEqual((await read()).hits,[]);
      assert(await frame.evaluate(({marker,tail})=>Array.from(document.querySelectorAll('.t9-private-text')).some(el=>el.textContent.includes(marker)||el.textContent.includes(tail)),{marker,tail}),'forged channel must not evict real candidate');
      console.log('PASS: actual rendered candidate hidden from hostile page, forged channel rejected');
      await page.click('#blur');await pause(250);
      assert.deepEqual((await read()).hits,[]);
      await assertCleared('blur');
      await page.click('#otp');await page.keyboard.type(prefix,{delay:50});await pause(350);
      assert.deepEqual((await read()).hits,[]);
      assert.equal(await page.locator('#otp').inputValue(),prefix);
      await assertCleared('OTP');
      console.log('PASS: blur and sensitive OTP field');
    } finally {await page.close();}
  } finally {
    clearTimeout(seedTimer);
    if(browser)await browser.close();
    if(server.listening)await new Promise(resolve=>server.close(resolve));
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
