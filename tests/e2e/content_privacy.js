#!/usr/bin/env node
'use strict';

// 18.5-A: real, hostile page-world DOM probe. Only a disposable profile and a
// test copy of the unpacked add-on are used. Build the target first; --dist DIR
// permits running the exact same probe on a historical package. --baseline
// expects the pre-fix disclosure and does not imply a release acceptance pass.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const net = require('node:net');
const { once } = require('node:events');
const { firefox, chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const MARKER = 'zzprivacycanaryexample';
const PREFIX = 'zzprivacy';
const TAIL = MARKER.slice(PREFIX.length);
const HOST_ID = 'ru-t9-extension-host';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const browserName = process.argv.includes('--chromium') ? 'chrome' : 'firefox';
const baseline = process.argv.includes('--baseline');
const distArg = process.argv.indexOf('--dist');
const dist = distArg >= 0 ? path.resolve(process.argv[distArg + 1]) : path.join(ROOT, 'dist', browserName);

// Runs as ordinary page JavaScript (not extension content script, not a
// privileged Playwright DOM piercer). Captures a candidate in readable text,
// attributes, DOM mutations, accessible same-origin frame documents and page
// message/event payloads, including its untyped suffix. Hooks attachShadow in
// the page's realm: if an implementation actually shares that realm, simply
// closing Shadow DOM does not defeat this probe. It does NOT claim to cover
// render/timing/OCR side channels, browser internals or compromised extensions.
function installHostProbe({marker, tail, hostId}) {
  if (!/^https?:$/.test(location.protocol)) return;
  const roots = new Set();
  const observed = new WeakSet();
  let hits = new Set(), snapshots = 0;
  const test = (value, label) => {
    if (typeof value !== 'string') return;
    const str = value.toLowerCase();
    if (str.includes(marker) || str.includes(tail)) hits.add(label);
  };
  const nativeAttach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (options) {
    const root = nativeAttach.call(this, options);
    roots.add(root); // includes any closed roots obtained by the page itself
    observe(root);
    return root;
  };
  function scan(root, label, visited = new WeakSet()) {
    if (!root || visited.has(root)) return;
    visited.add(root);
    snapshots += 1;
    test(root.textContent, label + ':text');
    if (root.nodeType === 1) {
      test(root.outerHTML, label + ':html');
      test(root.value, label + ':value');
      for (const attr of root.attributes || []) test(attr.value, label + ':attr:' + attr.name);
      if (root.shadowRoot) { observe(root.shadowRoot); scan(root.shadowRoot, 'open-shadow', visited); }
      if (root.localName === 'iframe') {
        try { if (root.contentDocument) scan(root.contentDocument.documentElement, 'readable-frame', visited); } catch (_) {}
      }
    }
    for (const child of root.children || []) scan(child, label, visited);
  }
  function snapshot() {
    scan(document.documentElement, 'document');
    for (const root of roots) scan(root, 'captured-shadow');
  }
  function observe(root) {
    if (!root || observed.has(root)) return;
    observed.add(root);
    new MutationObserver(records => {
      for (const record of records) {
        test(record.oldValue, 'mutation-old');
        if (record.type === 'characterData') test(record.target.nodeValue, 'mutation-text');
        if (record.type === 'attributes') test(record.target.getAttribute(record.attributeName), 'mutation-attribute');
        for (const node of record.addedNodes) scan(node, 'mutation-added');
        for (const node of record.removedNodes) scan(node, 'mutation-removed');
      }
      snapshot();
    }).observe(root, { subtree: true, childList: true, attributes: true, characterData: true,
      characterDataOldValue: true, attributeOldValue: true });
  }
  observe(document);
  addEventListener('message', event => { try { test(JSON.stringify(event.data), 'window-message'); } catch (_) {} });
  for (const name of ['focusin','focusout','input','beforeinput','pointerdown','click','keydown']) {
    addEventListener(name, event => {
      for (const n of event.composedPath()) if (n && n.nodeType === 1) scan(n, 'event-path');
      try { test(JSON.stringify(event.detail), 'event-detail'); } catch (_) {}
    }, true);
  }
  setInterval(snapshot, 40);
  window.__t9PrivacyProbe = {
    snapshot() { snapshot(); return { hits: [...hits], snapshots }; },
    reset() { hits = new Set(); snapshots = 0; },
    findProbe() {
      if (typeof window.find !== 'function') return { supported:false };
      const target = document.activeElement;
      const selection = target && typeof target.selectionStart === 'number' ? [target.selectionStart,target.selectionEnd] : null;
      let found=null, findError=null, selectionError=null, readable='';
      try {found=window.find(tail,false,false,true,false,true,false);}catch(error){findError=String(error);}
      try {readable=String(window.getSelection()||'');}catch(error){selectionError=String(error);}
      test(readable,'window-find-selection');
      const visit = roots => {
        for (const root of roots) for (const el of root.querySelectorAll('iframe')) {
          try { if (el.contentDocument) test(String(el.contentWindow.getSelection() || ''),'readable-frame-selection'); } catch (_) {}
        }
      };
      visit([document,...roots]);
      try{window.getSelection()?.removeAllRanges();}catch(_){}
      try{target?.focus();if(selection&&target.setSelectionRange)target.setSelectionRange(...selection);}catch(_){}
      return {supported:true,found,findError,selectionError,readableSelection:readable.includes(marker)||readable.includes(tail)};
    },
    forgeRendererChannel() {
      let frame=null;
      function visit(root) {
        for (const el of root.querySelectorAll('*')) {
          if(el.shadowRoot) visit(el.shadowRoot);
          if(el.localName==='iframe' && el.classList.contains('t9-private-display')) frame=el;
        }
      }
      visit(document);
      if(!frame) return false;
      const channel=new MessageChannel();
      channel.port1.onmessage=event=>{try{test(JSON.stringify(event.data),'forged-channel-response')}catch(_){}};
      const origin=(frame.src.match(/^(?:moz|chrome)-extension:\/\/[^/]+/)||[])[0];
      if(!origin)return false;
      frame.contentWindow.postMessage({kind:'t9-protected-view-bind'},origin,[channel.port2]);
      channel.port1.postMessage({kind:'paint',revision:2147483647,labels:[{slot:1,text:'attacker-forged-ui',x:10,y:10,width:100,height:20}],announcement:'attacker-forged-ui'});
      setTimeout(()=>channel.port1.close(),500);
      return true;
    },
    inaccessibleRenderer() {
      let seen=0, readable=0;
      const visit = root => {
        for (const el of root.querySelectorAll('*')) {
          if (el.shadowRoot) visit(el.shadowRoot);
          if (el.localName==='iframe' && el.classList.contains('t9-private-display')) {
            seen++; try { if (el.contentDocument) readable++; } catch (_) {}
          }
        }
      };
      visit(document); return {seen,readable};
    },
    fakePristine() {
      const fake = window.__t9FakeHost;
      return !fake || (fake.shadowRoot && fake.shadowRoot.textContent === 'page-owned sentinel' &&
        fake.shadowRoot.childElementCount === 1 && !fake.querySelector('iframe'));
    }
  };
  if (new URL(location.href).searchParams.has('spoof')) {
    addEventListener('DOMContentLoaded', () => {
      const fake = document.createElement('div'); fake.id = hostId;
      const shadow = fake.attachShadow({ mode: 'open' });
      const markerNode = document.createElement('span'); markerNode.textContent = 'page-owned sentinel';
      shadow.appendChild(markerNode);
      document.body.prepend(fake);
      window.__t9FakeHost = fake;
    }, { once: true });
  }
}

async function serverFixture() {
  let report, controlSeq = 0;
  const pending = new Map(), queue = [];
  const seed = new Promise(resolve => { report = resolve; });
  const handler = (req, res) => {
    if (req.method === 'POST' && req.url === '/seed') {
      let body = ''; req.on('data', chunk => body += chunk);
      req.on('end', () => { res.end('ok'); report(JSON.parse(body)); });
      return;
    }
    if (req.url === '/control' && req.method === 'GET') {
      res.setHeader('content-type','application/json'); res.end(JSON.stringify(queue.shift() || null)); return;
    }
    if (req.url === '/control-result' && req.method === 'POST') {
      let body = ''; req.on('data', chunk => body += chunk);
      req.on('end', () => { const result=JSON.parse(body); res.end('ok'); const cb=pending.get(result.id); pending.delete(result.id); cb?.(result); }); return;
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(`<!doctype html><meta charset="utf-8"><title>T9 synthetic privacy fixture</title>
      <style>body{margin:40px;font:16px/1.5 system-ui} textarea,input{display:block;width:480px;padding:12px;font:16px/1.5 monospace} textarea{height:110px} section{height:250px;overflow:auto} .spacer{height:550px}</style>
      <button id="blur">Leave field</button><section><textarea id="editor"></textarea><input id="next"><div class="spacer"></div></section><input id="otp" name="otp_code" autocomplete="one-time-code" type="text">`);
  };
  const server = http.createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  // Two distinct origins and distinct hostnames (the local server is never
  // exposed outside loopback). A second IPv6 socket supports localhost first.
  const port = server.address().port;
  let server6;
  try {
    server6 = http.createServer(handler).listen({ host: '::1', port, ipv6Only: true });
    await once(server6, 'listening');
  } catch (_) { server6?.close(); server6 = null; }
  return { originA: `http://127.0.0.1:${port}`, originB: `http://localhost:${port}`,
    seed, async command(op, value) {
      const id = ++controlSeq;
      const answer = new Promise(resolve => pending.set(id, resolve));
      queue.push({id,op,value});
      const result = await Promise.race([answer,new Promise((_,reject)=>setTimeout(()=>reject(Error('Control timed out: '+op)),10000).unref())]);
      assert(result.ok, 'Control operation failed: '+JSON.stringify(result)); return result.value;
    }, close() { server.close(); server6?.close(); } };
}

async function launchFirefox(dir, profile) {
  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port; await new Promise(resolve => listener.close(resolve));
  const context = await firefox.launchPersistentContext(profile, { args: ['--remote-debugging-port=' + port] });
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/session');
  try {
    await once(ws, 'open');
    async function send(id, method, params) {
      ws.send(JSON.stringify({id, method, params}));
      for (;;) {
        const [message] = await once(ws, 'message', { signal: AbortSignal.timeout(15000) });
        const reply = JSON.parse(message.data);
        if (reply.id !== id) continue;
        assert.equal(reply.type, 'success', message.data); return reply;
      }
    }
    await send(1, 'session.new', {capabilities:{}});
    await send(2, 'webExtension.install', {extensionData:{type:'path',path:dir}});
    return context;
  } catch (e) { await context.close(); throw e; }
  finally { ws.close(); }
}

async function launchChromium(dir, profile) {
  return chromium.launchPersistentContext(profile, { headless: false,
    args: ['--headless=new', '--disable-extensions-except=' + dir, '--load-extension=' + dir,
      '--no-first-run', '--no-default-browser-check'] });
}

async function reported(page) { return page.evaluate(() => window.__t9PrivacyProbe.snapshot()); }
async function probeClean(page, label) {
  const result = await reported(page);
  assert(result.snapshots > 0, 'Host probe did not execute');
  if (baseline) assert(result.hits.length > 0, `${label}: expected baseline disclosure, none detected`);
  else assert.deepEqual(result.hits, [], `${label}: unaccepted marker readable in page realm`);
  console.log(`[${baseline ? 'REPRODUCED' : 'PASS'}] ${label} (${result.hits.join(',') || 'no marker'})`);
}
async function typePrefix(page, selector, text) {
  await page.locator(selector).focus();
  await page.waitForFunction(selector=>document.activeElement===document.querySelector(selector),selector);
  // Give the focus/site-policy listener its own event turn before native input;
  // this avoids collapsing the fixture's focus and first typed event together.
  await page.waitForTimeout(100);
  await page.keyboard.insertText(text);
  await page.waitForTimeout(1000);
  assert.equal(await page.locator(selector).inputValue(), text);
}
// The positive UI observation uses the privileged browser automation inspector
// on the extension-owned frame. It is intentionally not exposed to the page
// through page.evaluate or a test hook in the shipped content script.
async function waitRenderer(page, needle, label) {
  const deadline=Date.now()+7000;
  while(Date.now()<deadline) {
    const frame=page.frames().find(frame=>/^(moz|chrome)-extension:\/\/[^/]+\/privacy-display\.html(?:[?#]|$)/.test(frame.url()));
    if(frame) {
      const frameElement=await frame.frameElement();
      const frameVisible=await frameElement.isVisible() && await frameElement.evaluate(el=>Number(getComputedStyle(el).opacity)>0).catch(()=>false);
      if(!frameVisible){await pause(80);continue;}
      const evidence=await frame.evaluate(needle=>Array.from(document.querySelectorAll('.t9-private-text')).some(el=>{
        const r=el.getBoundingClientRect();const style=getComputedStyle(el);
        return r.width>0&&r.height>0&&style.display!=='none'&&style.visibility!=='hidden'&&Number(style.opacity)>0&&(!needle||el.textContent.toLowerCase().includes(needle));
      }),needle).catch(()=>false);
      if(evidence) return frame;
    }
    await pause(80);
  }
  const pageState=await page.evaluate(()=>({active:document.activeElement?.id,
    field:document.activeElement?.value,
    hosts:[...document.querySelectorAll('#ru-t9-extension-host')].map(host=>{const p=host.shadowRoot?.querySelector('.t9-popup');return {open:p?.classList.contains('is-open'),mode:p?.dataset.ghostMode,rect:p?.getBoundingClientRect().toJSON(),frame:host.shadowRoot?.querySelector('iframe')?.getAttribute('src')}})})).catch(()=>null);
  const frameState=await Promise.all(page.frames().filter(f=>/privacy-display\.html/.test(f.url())).map(f=>f.evaluate(()=>({rev:document.getElementById('t9-private-view')?.dataset.t9PrivacyRevision,slots:document.querySelectorAll('.t9-private-text').length})).catch(()=>null)));
  throw Error(label+': no actual visible private renderer text '+JSON.stringify({pageState,frameState}));
}
async function assertPrivateDisplayCleared(page,label) {
  const frames=page.frames().filter(frame=>/^(moz|chrome)-extension:\/\/[^/]+\/privacy-display\.html(?:[?#]|$)/.test(frame.url()));
  const states=await Promise.all(frames.map(async frame=>{
    const el=await frame.frameElement();
    return {visible:await el.isVisible(),text:await frame.locator('#t9-private-view').textContent(),announcement:await frame.locator('#t9-private-announcement').textContent()};
  }));
  assert(states.every(state=>!state.visible && !state.text && !state.announcement),label+': sensitive/disabled field retained a renderer preview '+JSON.stringify(states));
}
async function ordinaryAcceptance(page, label) {
  const field = page.locator('#next');
  await typePrefix(page, '#next', 'прогр');
  await waitRenderer(page,null,label+' ordinary');
  await page.keyboard.press('Tab');
  const accepted = await field.inputValue();
  assert.match(accepted, /^прогр.+ $/, `${label}: ordinary suggestion must remain accept-able`);
  await page.keyboard.press('Backspace');
  assert.equal(await field.inputValue(), 'прогр', `${label}: Backspace undo must restore original prefix`);
  console.log('[PASS] ordinary Tab and undo', label);
}
async function scenario(page, url, label, checkOrdinary = true) {
  await page.goto(url); await page.waitForFunction(() => window.__t9PrivacyProbe);
  await page.bringToFront();
  await page.waitForTimeout(250);
  await typePrefix(page, '#editor', PREFIX);
  if(!baseline) {
    await waitRenderer(page,TAIL,label+' personal');
    const boundary=await page.evaluate(()=>window.__t9PrivacyProbe.inaccessibleRenderer());
    assert(boundary.seen>0 && boundary.readable===0,label+': extension-origin renderer not isolated from host');
    assert(await page.evaluate(()=>window.__t9PrivacyProbe.forgeRendererChannel()),label+': could not run forged channel attempt');
    await page.waitForTimeout(100);
    const stillVisible=await waitRenderer(page,TAIL,label+' after forged channel');
    assert(!await stillVisible.locator('body').textContent().then(text=>text.includes('attacker-forged-ui')),label+': hostile page replaced private renderer text');
  }
  await probeClean(page, label + ' focused');
  await page.setViewportSize({width:980,height:700});
  await page.locator('section').evaluate(el => {el.scrollTop = 15;});
  await page.waitForTimeout(150);
  await probeClean(page, label + ' resize/scroll');
  if(!baseline) {
    const result=await page.evaluate(()=>window.__t9PrivacyProbe.findProbe());
    console.log('[PROBE] window.find',label,JSON.stringify(result));
    assert(!result.readableSelection,label+': selection exposed private completion');
    // Even a true/false search oracle can reveal a guessed secret substring.
    // A cross-origin access denial or false is acceptable, a true result isn't.
    assert.notEqual(result.found,true,label+': page find-in-frames exposed the private suffix as a search oracle');
    await probeClean(page,label+' find/selection');
  }
  await page.locator('#blur').focus();
  await page.waitForTimeout(150);
  await probeClean(page, label + ' after blur');
  await page.evaluate(() => window.__t9PrivacyProbe.reset());
  await probeClean(page, label + ' stale DOM scan');
  if(!baseline) await assertPrivateDisplayCleared(page,label+' blur');
  if (!baseline && checkOrdinary) {
    assert(await page.evaluate(() => window.__t9PrivacyProbe.fakePristine()), `${label}: extension reused page-owned spoof host`);
    await page.locator('section').evaluate(el => {el.scrollTop = 0;});
    await page.locator('#editor').focus(); await page.keyboard.press('End');
    await page.keyboard.press('Backspace'); await page.keyboard.insertText(PREFIX.slice(-1));
    await waitRenderer(page,TAIL,label+' explicit personal acceptance');
    await probeClean(page,label+' just before explicit acceptance');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('#editor').inputValue(),MARKER+' ',label+': visible personal hint must still be accepted');
    await page.keyboard.press('Backspace');
    assert.equal(await page.locator('#editor').inputValue(),PREFIX,label+': personal undo');
    await page.locator('#blur').focus(); await page.waitForTimeout(100);
    // The host is allowed to see the explicit accepted insertion, and could
    // retain it forever. Only freshly observable stale UI is tested after undo.
    await page.evaluate(()=>window.__t9PrivacyProbe.reset());
    await probeClean(page,label+' no stale UI after explicit acceptance/undo');
    await assertPrivateDisplayCleared(page,label+' explicit undo/blur');
    if(label.includes('/ list')) {
      await page.locator('#editor').focus(); await page.keyboard.press('End');
      await page.keyboard.press('Backspace'); await page.keyboard.insertText(PREFIX.slice(-1));
      await waitRenderer(page,TAIL,label+' list pointer acceptance');
      const row=page.locator('#ru-t9-extension-host .t9-popup.is-open .t9-item.is-active');
      // A host page can alter public row attributes and dispatch synthetic
      // input; neither may redirect the actual candidate or accept it blindly.
      await row.evaluate(el=>{el.dataset.index='99999';el.click();});
      assert.equal(await page.locator('#editor').inputValue(),PREFIX,label+': synthetic click accepted candidate');
      await probeClean(page,label+' forged index/click');
      await row.click();
      assert.equal(await page.locator('#editor').inputValue(),MARKER+' ',label+': trusted click must accept its actual displayed row, not a forged index');
      await page.keyboard.press('Backspace'); assert.equal(await page.locator('#editor').inputValue(),PREFIX);
      await page.locator('#blur').focus(); await page.waitForTimeout(100);
      await page.evaluate(()=>window.__t9PrivacyProbe.reset()); await probeClean(page,label+' pointer undo stale scan');
    }
    await ordinaryAcceptance(page, label);
    await page.locator('#blur').focus();
    await probeClean(page, label + ' after ordinary undo');
  }
}

async function main() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 't9-a3-extension-'));
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 't9-a3-profile-'));
  let context, server;
  try {
    await fs.cp(dist, dir, {recursive:true});
    server = await serverFixture();
    const manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8'));
    if (browserName === 'firefox') {
      const id = manifest.browser_specific_settings.gecko.id;
      await fs.writeFile(path.join(profile, 'extension-preferences.json'), JSON.stringify({
        [id]: {permissions:['internal:privateBrowsingAllowed'], origins:[], data_collection:[]}
      }));
    }
    const settings = {enabled:true, uiStyleVersion:2, popupLayout:'horizontal', showSuggestions:true,
      popupDelayMs:0, learningEnabled:false, typingSpeedEnabled:false, autoCapitalize:false,
      insertSpaceAfterAccept:true, ghostDisplay:'inline', sessionVocabulary:false,
      userDict:{[MARKER]:{word:MARKER,count:100,source:'manual',addedAt:Date.now()}}};
    // Test-only seed. Verify the actual model returned the marker before running
    // the negative observation, so an unavailable dictionary cannot fake PASS.
    await fs.appendFile(path.join(dir,'background.js'), `\n(async()=>{try{
      await chrome.storage.local.set(${JSON.stringify(settings)});
      const idx=await ensureReady(); if(idx.symSpellPromise) await idx.symSpellPromise;
      const result=querySuggestions(idx,${JSON.stringify(PREFIX)},5,{});
      await fetch(${JSON.stringify(server.originA + '/seed')},{method:'POST',body:JSON.stringify({ok:true,suggestions:result.suggestions,privateAllowed:await chrome.extension.isAllowedIncognitoAccess()})});
      }catch(e){await fetch(${JSON.stringify(server.originA + '/seed')},{method:'POST',body:JSON.stringify({ok:false,error:String(e)})});}
      // Test-only loopback controller; limited to disposable settings and opening
      // a disposable private window. Never included in the shipped package.
      const controlBase=${JSON.stringify(server.originA)};
      for(;;){try{const cmd=await (await fetch(controlBase+'/control')).json();if(cmd){let value;let error;
        try{if(cmd.op==='settings') value=await chrome.storage.local.set(cmd.value);
        else if(cmd.op==='private'){const win=await chrome.windows.create({url:cmd.value,incognito:true});value={id:win.id,incognito:win.incognito===true};}
        else throw Error('Unsupported test command');}catch(e){error=String(e)}
        await fetch(controlBase+'/control-result',{method:'POST',body:JSON.stringify({id:cmd.id,ok:!error,value,error})});}}
        catch(_){} await new Promise(resolve=>setTimeout(resolve,150));}})();\n`);
    context = browserName === 'firefox' ? await launchFirefox(dir,profile) : await launchChromium(dir,profile);
    await require('./consent_fixture').consent(context, context.serviceWorkers()[0]);
    await context.addInitScript(installHostProbe,{marker:MARKER,tail:TAIL,hostId:HOST_ID});
    const seeded = await Promise.race([server.seed, new Promise((_,reject)=>setTimeout(()=>reject(Error('Synthetic seed timed out')),45000).unref())]);
    assert(seeded.ok && seeded.suggestions.includes(MARKER), `Engine marker precondition failed: ${JSON.stringify(seeded)}`);
    console.log('[PASS] actual engine supplies synthetic marker', browserName, seeded.privateAllowed);
    const page = await context.newPage();
    await scenario(page, server.originA, 'origin A / list');
    await server.command('settings',{popupLayout:'ghost',ghostDisplay:'inline'});
    await scenario(page, server.originB, 'origin B / Ghost');
    if (!baseline) {
      await scenario(page, server.originA+'/?spoof=1', 'origin A / spoofed host');
      await page.goto(server.originA); await page.bringToFront(); await page.waitForTimeout(350);
      await typePrefix(page, '#otp', PREFIX);
      await probeClean(page, 'OTP field');
      await assertPrivateDisplayCleared(page,'OTP field');
      await page.keyboard.press('Tab'); assert.equal(await page.locator('#otp').inputValue(), PREFIX);
      await typePrefix(page, '#next', PREFIX);
      await waitRenderer(page,TAIL,'before dynamic password transition');
      await page.locator('#next').evaluate(el=>{el.type='password';el.autocomplete='current-password';});
      await page.waitForTimeout(150); await probeClean(page, 'dynamic password field');
      await assertPrivateDisplayCleared(page,'dynamic password field');
      await page.keyboard.press('Tab'); assert.equal(await page.locator('#next').inputValue(), PREFIX);
      await server.command('settings',{disabledSites:['localhost']});
      await page.goto(server.originB); await page.waitForTimeout(350);
      await typePrefix(page,'#editor','прогр'); await page.keyboard.press('Tab');
      assert.equal(await page.locator('#editor').inputValue(),'прогр','Disabled host unexpectedly accepted suggestion');
      await probeClean(page,'disabled origin B');
      await assertPrivateDisplayCleared(page,'disabled origin B');
      await server.command('settings',{disabledSites:[]});
      if (seeded.privateAllowed && browserName === 'firefox') {
        const [privatePage,privateWindow]=await Promise.all([
          context.waitForEvent('page',{timeout:8000}),server.command('private',server.originB+'/?private=1')
        ]);
        assert(privateWindow.incognito,'Browser did not open an actual private window');
        await privatePage.waitForLoadState('domcontentloaded');
        await scenario(privatePage, server.originB+'/?private=1', 'private origin B / Ghost');
        await privatePage.close();
      } else console.log('[NOT VERIFIED] real private window unavailable for this browser');
    }
    console.log(baseline ? 'BASELINE DISCLOSURE REPRODUCED' : 'HOST DOM PRIVACY CHECKS PASSED');
  } finally {
    await context?.close(); server?.close();
    await fs.rm(dir,{recursive:true,force:true}); await fs.rm(profile,{recursive:true,force:true});
  }
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={installHostProbe,serverFixture,MARKER,PREFIX,TAIL,HOST_ID};
