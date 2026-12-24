#!/usr/bin/env node
'use strict';
// C2 supplemental independent Firefox acceptance. Synthetic data only;
// disposable copies, original distribution unchanged. Not an OS packet capture.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {once} = require('node:events');
const {createHash} = require('node:crypto');
const {setTimeout: wait} = require('node:timers/promises');
const ROOT = path.resolve(__dirname,'../..');
const marker='zzprivacycanaryexample', prefix='zzprivacy', tail=marker.slice(prefix.length);
const hostId='ru-t9-extension-host';
const frameSelector='#ru-t9-extension-host .t9-private-display';
const LOOPBACK=new Set(['127.0.0.1','localhost','[::1]']);

async function makeServer(reports) {
  const s=http.createServer((req,res)=>{
    if(req.url==='/report'&&req.method==='POST') {
      let body='';
      req.on('data',chunk=>{body+=chunk;if(body.length>10000)req.destroy();});
      req.on('end',()=>{try{reports.push(JSON.parse(body));res.end('ok');}catch{res.writeHead(400);res.end();}});
    } else if(req.url==='/page-control') {
      res.writeHead(200,{'Content-Type':'text/plain'});res.end('control');
    } else {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
      res.end('<!doctype html><meta charset="utf-8"><style>body{margin:40px}textarea,input{display:block;width:480px;padding:12px;font:18px monospace}textarea{height:110px}</style><button id="blur">Leave</button><textarea id="editor"></textarea><input id="otp" autocomplete="one-time-code">');
    }
  });
  s.listen(0,'127.0.0.1');await once(s,'listening');
  return {s,url:'http://127.0.0.1:'+s.address().port};
}
async function painted(page) {
  const end=Date.now()+10000;
  while(Date.now()<end) {
    const visible=await page.evaluate(()=>{const f=document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.t9-private-display');return Boolean(f&&f.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&f.getBoundingClientRect().width>0);});
    if(visible && await page.frameLocator(frameSelector).evaluate(({marker,tail})=>Array.from(document.querySelectorAll('.t9-private-text')).some(el=>el.textContent.includes(marker)||el.textContent.includes(tail)),{marker,tail}).catch(()=>false))return;
    await wait(100);
  }
  throw Error('private marker never visibly painted');
}
async function clear(page) {
  await page.click('#blur');await wait(300);
  const state=await page.evaluate(()=>{const f=document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.t9-private-display');return f?{present:true,visible:f.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&f.getBoundingClientRect().width>0}:{present:false,visible:false};});
  assert.equal(state.visible,false,'renderer hidden after blur');
  if(state.present)assert(await page.frameLocator(frameSelector).evaluate(()=>!document.getElementById('t9-private-view').textContent&&!document.getElementById('t9-private-announcement').textContent));
}
async function main(){
  const executable=process.env.T9_FIREFOX_ESR_PATH,adapter=process.env.T9_FIREFOX_BIDI_ADAPTER;
  if(!executable||!adapter)throw Error('Set T9_FIREFOX_ESR_PATH and T9_FIREFOX_BIDI_ADAPTER');
  const {launchFirefoxBiDi}=require(path.resolve(adapter));
  const dist=process.env.T9_FIREFOX_DIST||path.join(ROOT,'dist/firefox');
  const source=await fs.readFile(path.join(__dirname,'content_privacy.js'),'utf8');
  const from=source.indexOf('function installHostProbe('),to=source.indexOf('async function serverFixture(',from);
  assert(from>=0&&to>from);
  const probe=vm.runInNewContext('('+source.slice(from,to).trim()+')');
  const reports=[],a=await makeServer(reports),b=await makeServer(reports);
  const outcomes=[];
  try {
    for(const popupLayout of ['horizontal','ghost']){
      const dir=await fs.mkdtemp(path.join(os.tmpdir(),'t9-c2-network-'));
      let browser;
      const events=[],result={popupLayout,origins:[],errors:[]};
      outcomes.push(result);
      try {
        await fs.cp(dist,dir,{recursive:true});
        const bg=path.join(dir,'background.js');
        const original=await fs.readFile(bg,'utf8');
        result.backgroundSha256=createHash('sha256').update(original).digest('hex');
        // Observe production background fetch destinations without inspecting
        // URL paths, payloads, headers or returned data. Preserve strict mode
        // at the beginning of the generated bundle. Only reports are bypassed.
        // The adapter's own settings seed calls loopback via the wrapper.
        const hook=`
          const __c2OriginalFetch=globalThis.fetch.bind(globalThis);
          const __c2FetchCounts={packaged:0,loopback:0,external:0,other:0};
          globalThis.fetch=function(resource,...args){
            try {const u=new URL(typeof resource==='string'?resource:resource.url);
              if(u.protocol==='moz-extension:')__c2FetchCounts.packaged++;
              else if(['http:','https:'].includes(u.protocol))__c2FetchCounts[['127.0.0.1','localhost','[::1]'].includes(u.hostname)?'loopback':'external']++;
              else __c2FetchCounts.other++;
            } catch{__c2FetchCounts.other++;}
            return __c2OriginalFetch(resource,...args);
          };
        `;
        await fs.writeFile(bg,"'use strict';\n"+hook+'\n'+original+`
          ;setTimeout(async()=>{
            await browser.storage.local.set({userDict:{${JSON.stringify(marker)}:{word:${JSON.stringify(marker)},count:100,source:'manual',addedAt:Date.now()}}});
            await new Promise(r=>setTimeout(r,1200));const idx=await ensureReady();
            if(idx.symSpellPromise)await idx.symSpellPromise;
            const candidate=querySuggestions(idx,${JSON.stringify(prefix)},5,{}).suggestions.includes(${JSON.stringify(marker)});
            const report=()=>__c2OriginalFetch(${JSON.stringify(a.url+'/report')},{method:'POST',body:JSON.stringify({layout:${JSON.stringify(popupLayout)},candidate,counts:__c2FetchCounts})}).catch(()=>{});
            await report();setInterval(report,1000);
          },3000);
        `);
        const settings={enabled:true,popupLayout,ghostDisplay:'inline',showSuggestions:true,popupDelayMs:0,learningEnabled:false,typingSpeedEnabled:false,autoCapitalize:false,insertSpaceAfterAccept:true,sessionVocabulary:false};
        browser=await launchFirefoxBiDi({executable,extensionDir:dir,settings});
        result.browser=browser.metadata.version;
        // The adapter already blocks external HTTP/S, even if a test fails.
        // Observe events delivered to its browser protocol *from now on*.
        const protocol=browser.context.protocol;
        assert(protocol&&Array.isArray(protocol.listeners),'network event listener unavailable');
        protocol.listeners.push((method,p)=>{
          if(method!=='network.beforeRequestSent')return;
          const u=new URL(p.request.url);
          if(!['http:','https:'].includes(u.protocol))return;
          let group=LOOPBACK.has(u.hostname)?'loopback':'external';
          if(u.pathname==='/page-control'&&[a.url,b.url].includes(u.origin))group='page-control';
          if(u.pathname==='/report'&&u.origin===a.url)group='observer-report';
          events.push({group,context:p.context||null,blocked:Boolean(p.isBlocked)});
        });
        const deadline=Date.now()+30000;
        while(!reports.some(r=>r.layout===popupLayout&&r.candidate)&&Date.now()<deadline)await wait(100);
        assert(reports.some(r=>r.layout===popupLayout&&r.candidate),'actual engine marker');
        for(const [i,origin] of [a.url,b.url].entries()){
          const page=await browser.context.newPage();
          const record={origin:i+1};
          result.origins.push(record);
          try {
            await page.goto(origin);await page.bringToFront();
            await page.evaluate(probe,{marker,tail,hostId});
            assert.equal(await page.evaluate(async()=>await (await fetch('/page-control')).text()),'control');
            await page.click('#editor');await wait(1000);await page.keyboard.type(prefix,{delay:50});
            await painted(page);
            record.positivePaint=true;
            record.layout=await page.evaluate(()=>{const popup=document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.t9-popup.is-open');return popup?{layout:popup.dataset.layout,ghostMode:popup.dataset.ghostMode||null}:null;});
            assert.equal(record.layout?.layout,popupLayout,'actual visible layout');
            if(popupLayout==='ghost')assert.equal(record.layout.ghostMode,'inline','actual inline Ghost');
            const snapshot=await page.evaluate(()=>window.__t9PrivacyProbe.snapshot());
            assert(snapshot.snapshots>0);assert.deepEqual(snapshot.hits,[]);
            assert.equal((await page.evaluate(()=>window.__t9PrivacyProbe.inaccessibleRenderer())).readable,0);
            record.directObservationsClean=true;
            // Do not skip the search-oracle check merely because ordinary DOM
            // observations passed. Record failures but still test acceptance.
            record.find=await page.evaluate(()=>window.__t9PrivacyProbe.findProbe());
            if(record.find.found===true||record.find.readableSelection)result.errors.push('origin '+(i+1)+': page search oracle');
            await painted(page);
            await page.keyboard.press('Tab');
            assert.equal(await page.locator('#editor').inputValue(),marker+' ');
            record.explicitAccept=true;
            await page.keyboard.press('Backspace');
            assert.equal(await page.locator('#editor').inputValue(),prefix);
            record.undo=true;
            await clear(page);
            await page.evaluate(()=>window.__t9PrivacyProbe.reset());
            await page.click('#otp');await page.keyboard.type(prefix,{delay:40});await wait(350);
            assert.equal(await page.locator('#otp').inputValue(),prefix);
            assert.deepEqual((await page.evaluate(()=>window.__t9PrivacyProbe.snapshot())).hits,[]);
            await clear(page);record.sensitiveField=true;
          } catch(e){result.errors.push('origin '+(i+1)+': '+e.message);}
          finally {await page.close();}
        }
        await wait(1500);
        result.observedEvents=Object.fromEntries(['page-control','loopback','observer-report','external'].map(k=>[k,events.filter(e=>e.group===k).length]));
        result.contextlessExternal=events.filter(e=>e.group==='external'&&!e.context).length;
        result.backgroundFetch=reports.filter(r=>r.layout===popupLayout).at(-1)?.counts;
        assert(result.observedEvents['page-control']>=2,'positive page network observation controls');
        assert(result.backgroundFetch?.packaged>0,'positive packaged-fetch observation');
        // Browser protocol events without a context are unattributed, not
        // evidence of T9 transmission. Never silently discard them.
        assert.equal(result.backgroundFetch.external,0,'external background fetch detected');
        assert.equal(result.backgroundFetch.other,0,'unclassified background fetch');
        assert.equal(result.observedEvents.external,0,'external HTTP/S observed; determine origin before attributing to T9');
      }catch(e){result.errors.push(e.message);}
      finally{if(browser)await browser.close();await fs.rm(dir,{recursive:true,force:true});}
      console.log(JSON.stringify(result));
    }
  }finally{for(const {s} of [a,b])await new Promise(r=>s.close(r));}
  assert(outcomes.every(r=>!r.errors.length),'C2 supplemental audit failed; inspect outcomes');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
