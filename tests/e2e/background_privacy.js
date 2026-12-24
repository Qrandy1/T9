#!/usr/bin/env node
'use strict';

// Real Firefox sender/permission smoke test for 18.5-B. Requires the Playwright
// Firefox binary and `node build.js firefox`. The shipped dist is never edited:
// test-only message plumbing is appended to a disposable copy, and private
// browsing access is seeded ONLY in a new disposable Firefox profile.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const net = require('node:net');
const { once } = require('node:events');
const { firefox } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const MARKER = 'syntheticprivatecanaryzz';

// Runs in the actual background context. All host messages below traverse the
// browser's runtime channel from the respective tab, not a fabricated sender.
async function probe(host, marker, accepted) {
  const result = {};
  const check = (condition, label) => { if (!condition) throw Error(label); };
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const send = (tab, message) => browser.tabs.sendMessage(tab, { type: '__T9_TEST_QUERY', message });
  const ready = async tab => {
    for (let i = 0; i < 80; i += 1) {
      try {
        const response = await send(tab, { type: 'T9_GET_SITE_POLICY' });
        if (response && response.ok) return response;
      } catch (_) {}
      await sleep(250);
    }
    throw Error('Content probe not ready');
  };
  try {
    result.allowed = await browser.extension.isAllowedIncognitoAccess();
    check(result.allowed, 'Firefox private access not granted in disposable profile');
    const normalWin = await browser.windows.create({ url: host, incognito: false });
    const normal = normalWin.tabs[0].id;
    const privateWin = await browser.windows.create({ url: host, incognito: true });
    const first = privateWin.tabs[0].id;
    const second = (await browser.tabs.create({ windowId: privateWin.id, url: host })).id;
    for (const tab of [normal, first, second]) {
      let response;
      for(let n=0;n<80 && !response;n++){
        try { response=await send(tab,{type:'T9_QUERY',prefix:marker}); } catch (_) {}
        if(!response) await sleep(100);
      }
      check(response?.reason === 'disclosure_required', 'Fresh sender must be blocked');
    }
    result.freshBlocked = true;
    await browser.storage.local.set({ ...accepted(), learningEnabled: true, adaptiveAutocorrect: true, uiStyleVersion: 2 });
    result.modes = [(await ready(normal)).incognito, (await ready(first)).incognito, (await ready(second)).incognito];
    check(JSON.stringify(result.modes) === '[false,true,true]', 'Unexpected real sender metadata');
    const index = await ensureReady();
    if (index.symSpellPromise) await index.symSpellPromise;
    const query = { type: 'T9_QUERY', prefix: 'прог', prevWord: marker, limit: 5, waitSymSpell: true };
    const cacheBefore = queryCache.getStats();
    const q1 = await send(first, query);
    const q2 = await send(second, query);
    result.privateCache = [q1.cached, q2.cached];
    check(q1.ok && q2.ok && !q1.cached && !q2.cached, 'Private query cache hit');
    check(JSON.stringify(cacheBefore) === JSON.stringify(queryCache.getStats()), 'Private query changed normal cache');
    const learn = await send(first, { type: 'T9_LEARN_WORD', word: marker, source: 'undo' });
    const ignore = await send(first, { type: 'T9_IGNORED_ADD', word: 'автомобиль' });
    result.privateLearn = learn.added;
    result.privateIgnore = ignore.temporary;
    check(!learn.added && ignore.temporary, 'Private learning/exclusion mismatch');
    const excluded = await send(first, { type: 'T9_QUERY', prefix: 'автомо', limit: 5 });
    const unaffected = await send(second, { type: 'T9_QUERY', prefix: 'автомо', limit: 5 });
    check(!excluded.suggestions.includes('автомобиль') && unaffected.suggestions.includes('автомобиль'), 'Private tab scopes mixed');
    await browser.windows.remove(privateWin.id);
    await sleep(300);
    const nq1 = await send(normal, query);
    const nq2 = await send(normal, query);
    result.normalCache = [nq1.cached, nq2.cached];
    check(nq1.ok && nq2.ok && !nq1.cached && nq2.cached, 'Normal cache not isolated or stopped working');
    const reopened = await browser.windows.create({ url: host, incognito: true });
    const again = reopened.tabs[0].id;
    await ready(again);
    const restored = await send(again, { type: 'T9_QUERY', prefix: 'автомо', limit: 5, waitSymSpell: true });
    check(restored.suggestions.includes('автомобиль'), 'Private override survived closed window');
    await browser.windows.remove(reopened.id);
    const denied = await send(normal, { type: 'T9_STATS' });
    result.adminDenied = denied.ok === false && denied.reason === 'forbidden_sender';
    check(result.adminDenied, 'Web content obtained administrative diagnostics');
    const deniedPolicy = await send(normal, {type:'T9_WORD_STORAGE_POLICY',storeOriginalWords:false});
    result.wordStorageAdminDenied = deniedPolicy.ok === false && deniedPolicy.reason === 'forbidden_sender' &&
      bgStoreOriginalWords === true;
    check(result.wordStorageAdminDenied, 'Web content changed the word storage preference');
    await sleep(1400);
    const beforeReset = await browser.storage.local.get(null);
    result.markerBeforeReset = JSON.stringify(beforeReset).includes(marker);
    check(!result.markerBeforeReset, 'Private text persisted before cleanup');
    // Also exercise the B2 aggregate-only boundary with real *normal* content
    // sender metadata, not a mock. No UI toggle is added by this test.
    const optOutMarker = 'syntheticaggregateoptoutzz';
    const resumeMarker = 'syntheticnormalresumezz';
    const setWordStorage = async enabled => {
      await browser.storage.local.set(accepted(enabled));
      await ready(normal);
      for (let i=0; i<30 && bgStoreOriginalWords !== enabled; i++) await sleep(100);
      check(bgStoreOriginalWords === enabled, 'Background opt-out setting not observed');
    };
    await setWordStorage(false);
    const optLearn = await send(normal, {type:'T9_LEARN_WORD',word:optOutMarker,source:'undo'});
    const optCommit = await send(normal, {type:'T9_COMMIT_WORD',word:optOutMarker,prevWord:optOutMarker,
      autoLearnThreshold:1,actionId:optOutMarker});
    const optLog = await send(normal, {type:'T9_LOG_AUTOCORRECT',id:'ac-'+Date.now()+'-1',
      original:optOutMarker,replaced:optOutMarker+'fix',reason:'typo',timestamp:Date.now()});
    const optQuery = {...query,prevWord:optOutMarker};
    const optQ1 = await send(normal,optQuery), optQ2 = await send(normal,optQuery);
    result.optOutNoLearning = optLearn.added === false && optCommit.learned === false;
    result.optOutNoLog = optLog.ok === true && optLog.entry === null;
    result.optOutCache = [optQ1.cached,optQ2.cached];
    check(result.optOutNoLearning && result.optOutNoLog, 'Normal opt-out retained automatic lexical data');
    check(optQ1.ok && optQ2.ok && !optQ1.cached && !optQ2.cached, 'Normal opt-out populated query cache');
    await sleep(1600);
    result.optOutMarkerInStorage = JSON.stringify(await browser.storage.local.get(null)).includes(optOutMarker);
    check(!result.optOutMarkerInStorage, 'Opt-out marker persisted');
    await setWordStorage(true);
    const resumed = await send(normal,{type:'T9_LEARN_WORD',word:resumeMarker,source:'undo'});
    await sleep(1600);
    result.normalLearningResumed = resumed.added === true &&
      JSON.stringify(await browser.storage.local.get(null)).includes(resumeMarker);
    check(result.normalLearningResumed, 'Normal learning did not resume');
    // The counterpart must remain usable from the real extension origin.
    const adminReply = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Extension-owned admin probe timed out')), 10000);
      const listener = (message, sender) => {
        if (!message || message.type !== '__T9_TEST_ADMIN_RESULT' ||
            sender.url !== browser.runtime.getURL('test-admin.html')) return false;
        clearTimeout(timer);
        browser.runtime.onMessage.removeListener(listener);
        resolve({ stats: message.stats === true, added: message.added === true, cleared: message.cleared === true, reset: message.reset === true });
        return false;
      };
      browser.runtime.onMessage.addListener(listener);
    });
    const adminTab = await browser.tabs.create({ windowId: normalWin.id, url: browser.runtime.getURL('test-admin.html') });
    const admin = await adminReply;
    result.adminTrusted = admin.stats;
    result.adminCleanup = admin.added && admin.cleared && admin.reset;
    check(result.adminTrusted, 'Extension-owned admin request denied');
    check(result.adminCleanup, 'Extension-owned add, clear or full reset failed');
    await browser.tabs.remove(adminTab.id);
    await sleep(1400);
    const data = await browser.storage.local.get(null);
    result.markerInStorage = JSON.stringify(data).includes(marker);
    check(!result.markerInStorage, 'Private text persisted');
    check(!JSON.stringify(data).includes('syntheticnormalcleanupzz'), 'Normal cleanup marker persisted after verified reset');
    check(!JSON.stringify(data).includes(resumeMarker), 'Resumed normal learning survived full reset');
    result.ok = true;
  } catch (error) {
    result.error = String(error);
    result.ok = false;
  } finally {
    // Test harness only: booleans/error to its own loopback server, never part of dist.
    await fetch(host + '/result', { method: 'POST', body: JSON.stringify(result) });
  }
}

// Optional stock Firefox ESR path for an environment without Playwright's
// patched Firefox. The probe, sender checks, temporary extension and profile
// are identical; only the browser launch method differs.
async function launchStockFirefox(profileDir, port, executable) {
  const { spawn } = require('node:child_process');
  const bin = path.resolve(executable);
  await fs.writeFile(path.join(profileDir, 'user.js'), [
    'app.update.enabled', 'toolkit.telemetry.enabled', 'datareporting.healthreport.uploadEnabled',
    'browser.safebrowsing.downloads.enabled', 'browser.safebrowsing.malware.enabled',
    'browser.safebrowsing.phishing.enabled'
  ].map(key => `user_pref(${JSON.stringify(key)}, false);`).join('\n'));
  const child = spawn(bin, ['--headless', '--profile', profileDir, `--remote-debugging-port=${port}`, 'about:blank'], {
    env: { ...process.env, LD_LIBRARY_PATH: [path.dirname(bin), process.env.LD_LIBRARY_PATH].filter(Boolean).join(path.delimiter) },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  async function close() {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit').catch(() => {});
    child.kill();
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 2000))]);
  }
  try {
    await new Promise((resolve, reject) => {
      let stderr = '';
      const timer = setTimeout(() => reject(Error('Firefox native BiDi startup timed out: '+stderr.slice(-1000))), 20000);
      child.stderr.on('data', chunk => {
        stderr = (stderr + chunk.toString()).slice(-4000);
        if (stderr.includes('WebDriver BiDi listening')) { clearTimeout(timer); resolve(); }
      });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', (code, signal) => { clearTimeout(timer); reject(Error(`Firefox exited ${code}/${signal}: ${stderr}`)); });
    });
    return { close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function main() {
  const extensionDir = await fs.mkdtemp(path.join(os.tmpdir(), 't9-private-extension-'));
  const profileDir = await fs.mkdtemp(path.join(os.tmpdir(), 't9-private-profile-'));
  let context, server, ws;
  try {
    await fs.cp(process.env.T9_FIREFOX_DIST || path.join(ROOT, 'dist/firefox'), extensionDir, { recursive: true });
    const manifest = JSON.parse(await fs.readFile(path.join(extensionDir, 'manifest.json'), 'utf8'));
    const id = manifest.browser_specific_settings.gecko.id;
    // Firefox migrates its legacy permission file into the current permission
    // store on a new profile. No actual user settings or profile are accessed.
    await fs.writeFile(path.join(profileDir, 'extension-preferences.json'), JSON.stringify({
      [id]: { permissions: ['internal:privateBrowsingAllowed'], origins: [], data_collection: [] }
    }));
    let reportResult;
    const report = new Promise(resolve => { reportResult = resolve; });
    server = http.createServer((req, res) => {
      if (req.url === '/result' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => { res.end('ok'); reportResult(JSON.parse(body)); });
      } else {
        res.setHeader('content-type', 'text/html');
        res.end('<!doctype html><title>Synthetic privacy probe</title><textarea></textarea>');
      }
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const host = `http://127.0.0.1:${server.address().port}`;
    await fs.appendFile(path.join(extensionDir, 'content.js'), `\nchrome.runtime.onMessage.addListener((message, sender, reply) => {
      if (!message || message.type !== '__T9_TEST_QUERY') return false;
      chrome.runtime.sendMessage({type:'T9_DISCLOSURE_STATE'}, state =>
        chrome.runtime.sendMessage({...message.message,disclosureToken:state.token}, reply));
      return true;
    });\n`);
    await fs.writeFile(path.join(extensionDir, 'test-admin.html'), '<!doctype html><script src="test-admin.js"></script>');
    await fs.writeFile(path.join(extensionDir, 'test-admin.js'), `(async () => {
      const marker = 'syntheticnormalcleanupzz';
      const stats = await browser.runtime.sendMessage({type:'T9_STATS'});
      const added = await browser.runtime.sendMessage({type:'T9_USER_DICT_ADD', word:marker});
      const cleared = await browser.runtime.sendMessage({type:'T9_USER_DICT_CLEAR'});
      if (cleared && cleared.ok) await browser.runtime.sendMessage({type:'T9_USER_DICT_ADD', word:marker});
      const reset = await browser.runtime.sendMessage({type:'T9_FULL_RESET'});
      await browser.runtime.sendMessage({type:'__T9_TEST_ADMIN_RESULT', stats:stats?.ok, added:added?.ok, cleared:cleared?.ok, reset:reset?.ok});
    })();`);
    await fs.appendFile(path.join(extensionDir, 'background.js'), `\n(${probe.toString()})(${JSON.stringify(host)}, ${JSON.stringify(MARKER)}, ${require('../helpers/disclosure').accepted.toString()});\n`);
    const listener = net.createServer().listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const port = listener.address().port;
    await new Promise(resolve => listener.close(resolve));
    context = process.env.T9_FIREFOX_ESR_PATH
      ? await launchStockFirefox(profileDir, port, process.env.T9_FIREFOX_ESR_PATH)
      : await firefox.launchPersistentContext(profileDir, { args: ['--remote-debugging-port=' + port] });
    ws = new WebSocket(`ws://127.0.0.1:${port}/session`);
    await once(ws, 'open');
    async function bidi(id, method, params) {
      ws.send(JSON.stringify({ id, method, params }));
      for (;;) {
        const [message] = await once(ws, 'message', { signal: AbortSignal.timeout(15000) });
        const reply = JSON.parse(message.data);
        if (reply.id !== id) continue;
        assert.strictEqual(reply.type, 'success', message.data);
        return reply;
      }
    }
    await bidi(1, 'session.new', { capabilities: {} });
    await bidi(2, 'webExtension.install', { extensionData: { type: 'path', path: extensionDir } });
    const timeout = new Promise((_, reject) => setTimeout(() => reject(Error('Firefox privacy probe timed out')), 60000).unref());
    const result = await Promise.race([report, timeout]);
    console.log(JSON.stringify(result));
    assert.strictEqual(result.ok, true, result.error || 'Firefox privacy probe failed');
  } finally {
    ws?.close();
    await context?.close();
    server?.close();
    await fs.rm(extensionDir, { recursive: true, force: true });
    await fs.rm(profileDir, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
