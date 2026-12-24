'use strict';

// Unpacked builds only. No user profile or preassigned Chromium ID is accepted.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const now = Date.now();
const seed = {
  enabled: false, enabledLanguages: ['en'], popupLayout: 'vertical', theme: 'dark', autoYo: false,
  acceptWithTab: false, acceptWithEnter: true, acceptWithDigits: true, smartRussianCommas: false,
  siteFilterMode: 'blacklist', disabledSites: ['private.example'], allowedSites: ['allowed.example'],
  storeOriginalWords: false, futureKey: { keep: [true, 42] }, futureFlag: false,
  userDict: { synthetic: { word: 'synthetic', count: 3, source: 'manual', addedAt: now } },
  ignoredWords: { skipped: { word: 'skipped', addedAt: now } },
  userBoosts: { synthetic: 2 }, userBoostTimestamps: { synthetic: now },
  userBigrams: [['one', 'two', 4, now]], userTrigrams: [['one', 'two', 'three', 3, now]],
  typingStats: { totalCharsSaved: 45 }, unknownCounts: { token: 1 },
  autocorrectLog: [{ id: 'legacy', original: 'wrod', replaced: 'word', timestamp: now }]
};
const stale = ['v100-1:en=data/en_dict.txt.gz', 'ngrams:v199-1', 'ru-morph:v103-1', 'neural-lm:v199-1'];
const current = ['v100-2:en=data/en_dict.txt.gz', 'ngrams:v200-1', 'ru-morph:v104-1', 'neural-lm:v200-1'];

// Appended only to disposable copies. Observe the original listener's promise,
// never dispatch an event or invoke migration ourselves.
function observe(stage, fault) {
  const trace = globalThis.stage20 = { stage, writes: [], reads: [], warnings: [] };
  const local = chrome.storage.local;
  const set = local.set.bind(local);
  local.set = (patch, ...args) => {
    trace.writes.push(Object.keys(patch));
    if (fault === 'partial' && 'acceptKey' in patch) {
      trace.injected = true;
      return set({ yoMode: patch.yoMode }, ...args);
    }
    return set(patch, ...args);
  };
  const read = IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.get = function(key) {
    if (this.name === 'snapshots') trace.reads.push(key);
    return read.call(this, key);
  };
  if (fault) {
    const warn = console.warn;
    console.warn = (...args) => { trace.warnings.push(args); warn(...args); };
    const get = local.get.bind(local);
    local.get = (keys, cb) => {
      if (keys?.acceptWithEnter !== null) return get(keys, cb);
      if ('userDict' in keys || trace.injected || fault === 'partial') return get(keys, cb);
      trace.injected = true;
      return get(keys, data => {
        if (fault === 'read') cb({ theme: data.theme });
        else trace.release = () => cb(data);
      });
    };
  }
  if (stage !== 'old') {
    const migrate = migrateInstalledSettings;
    migrateInstalledSettings = () => {
      const pending = migrate();
      pending.then(() => { trace.done = true; }, err => { trace.error = err.message; });
      return pending;
    };
  }
  chrome.runtime.onInstalled.addListener(event => { trace.event = event; });
}

async function inspect({ seed, stale }) {
  const trace = globalThis.stage20;
  const api = globalThis.browser || chrome;
  const local = api.storage.local;
  const wait = async check => {
    for (let i = 0; i < 600; i++) {
      if (await check()) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error('Timed out waiting for installation or migration: ' + JSON.stringify(trace));
  };
  await wait(() => trace.event && (trace.done || trace.error || trace.stage === 'old'));
  const identity = { id: api.runtime.id, version: api.runtime.getManifest().version };
  if (trace.stage === 'old') {
    await wait(async () => (await local.get('acceptKey')).acceptKey);
    await local.clear();
    await local.set(seed);
    // In 12c2ed5 changing the language starts an asynchronous index build.
    // Drain it before replacing snapshots, or a late write warms the first read.
    await wait(() => indexPromise && indexPromiseLangKey === seed.enabledLanguages.join(','));
    await indexPromise;
    await Promise.all([...pendingIdbWrites]);
    const db = await openIndexCacheDB();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('snapshots', 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        const store = tx.objectStore('snapshots');
        store.clear();
        for (const cacheKey of stale) store.put({ cacheKey, stale: true });
      });
    } finally { db.close(); }
  }
  const data = await local.get(null);
  const result = { ...identity, ...trace, data };
  delete result.release;
  if (trace.stage === 'reviewed') {
    result.decision = await readDisclosure();
    return result;
  }
  if (trace.stage === 'clean') result.defaults = SETTINGS_MOD.mergeSettings({});
  const snapshotKeys = async () => {
    const db = await openIndexCacheDB();
    try {
      return await new Promise((resolve, reject) => {
        const req = db.transaction('snapshots').objectStore('snapshots').getAllKeys();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } finally { db.close(); }
  };
  if (trace.stage === 'old' || trace.stage === 'reset') result.keys = await snapshotKeys();
  if (trace.stage === 'old' || trace.stage === 'clean' || trace.error) return result;
  const idx = await ensureReady();
  await waitForProfileStorageWrites();
  await Promise.all([...pendingIdbWrites]);
  result.keys = await snapshotKeys();
  result.data = await local.get(null);
  result.hits = [idx.loadedFromCache, corpusNgramsFromCache, ruMorphFromCache, neuralLmFromCache];
  result.settings = bgSettings;
  result.policy = bgStoreOriginalWords;
  result.loaded = { userDict, ignoredWords, userBoosts, userBoostTimestamps,
    userBigrams: serializeBigrams(), userTrigrams: serializeTrigrams() };
  result.saved = typingStats.totalCharsSaved;
  result.history = autocorrectLog[0]?.original;
  return result;
}

function prepare(source, dir, stage, version, fault) {
  fs.cpSync(source, dir, { recursive: true });
  const file = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(manifest.version, '0.9.9');
  if (version !== manifest.version) fs.writeFileSync(file, JSON.stringify({ ...manifest, version }));
  fs.appendFileSync(path.join(dir, 'background.js'),
    '\n;(' + observe.toString() + ')(' + JSON.stringify(stage) + ',' + JSON.stringify(fault) + ');\n');
}

function includes(data, subset) {
  for (const [key, value] of Object.entries(subset)) assert.deepEqual(data[key], value, key);
}

function verify(result, id, version, previousVersion, snapshot) {
  const { stage, event, data, writes, error } = result;
  console.log(stage, result.id, version, JSON.stringify(event), 'local.set calls:', writes.length);
  assert.equal(result.id, id);
  assert.equal(result.version, version);
  assert.equal(event.reason, previousVersion ? 'update' : 'install');
  assert.equal(event.previousVersion, previousVersion);
  if (stage === 'old') {
    assert.deepEqual(result.keys.sort(), [...stale].sort());
    console.log('verified stale-only IDB', JSON.stringify(result.keys));
    return assert.deepEqual(data, seed);
  }
  if (stage === 'reviewed') {
    assert(result.done && !error && snapshot);
    assert.deepEqual(writes, []);
    assert.equal(result.decision.mode,'personal');
    assert.equal(result.decision.token,snapshot);
    assert(result.decision.page && result.decision.privateWindows && data.storeOriginalWords);
    console.log('PASS native update preserved explicit revision and preferences');
    return;
  }
  if (stage === 'repeat' || stage === 'restart') assert(snapshot, 'missing migrated profile');
  assert(writes.length || snapshot || result.injected, 'expected observable local.set');
  if (['read', 'partial', 'reset'].includes(stage)) {
    assert(result.injected && error);
    assert.deepEqual(result.warnings, [['T9: settings migration incomplete']]);
    if (stage === 'read') {
      assert.match(error, /Incomplete profile read/);
      assert.deepEqual(writes, []);
      assert.deepEqual(data, seed);
    } else if (stage === 'partial') {
      assert.match(error, /verification failed/);
      assert.deepEqual(data, { ...seed, yoMode: 'smart' });
    } else {
      assert.equal(stage, 'reset');
      assert.match(error, /superseded/);
      assert.deepEqual(data, snapshot);
      for (const key of stale) assert(!result.keys.includes(key), key);
    }
    return;
  }
  assert.equal(error, undefined);
  assert.equal(result.done, true);
  if (stage === 'clean') return assert.deepEqual(data, result.defaults);
  const expected = { enabled: false, popupLayout: 'vertical', acceptKey: 'enter', yoMode: 'smart',
    digitSelectionMode: 'digits', punctuationMode: 'off', theme: 'dark',
    ...(stage === 'options' ? { acceptKey: 'both', yoMode: 'off' } : {}) };
  includes(data, { ...seed, ...expected, uiStyleVersion: 2 });
  includes(result.settings, expected);
  assert.equal(result.policy, false);
  assert(!('privacyDisclosureDecision' in data || 'privacyDisclosureCommit' in data));
  for (const key of ['userDict', 'ignoredWords', 'userBoosts', 'userBoostTimestamps', 'userBigrams', 'userTrigrams']) {
    assert.deepEqual(result.loaded[key], seed[key], key);
  }
  assert.equal(result.saved, 45);
  assert.equal(result.history, 'wrod');
  if (snapshot) {
    assert.deepEqual(data, snapshot);
    assert.deepEqual(writes, []);
  }
  for (const key of [...stale, ...current]) assert(result.keys.includes(key), key);
  for (const key of stale) assert(!result.reads.includes(key), key);
  for (const key of current) assert(result.reads.includes(key), key);
  assert.deepEqual(result.hits, Array(4).fill(Boolean(snapshot)));
  console.log('IDB reads', JSON.stringify(result.reads), 'cache hits', result.hits);
}

async function concurrentOptions(context, worker, id, fault) {
  await worker.evaluate(async () => {
    for (let i = 0; i < 300; i++) {
      if (globalThis.stage20.release) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error('Migration read was not held');
  });
  const pages = await Promise.all([context.newPage(), context.newPage()]);
  for (const page of pages) {
    await page.goto('chrome-extension://' + id + '/options.html');
    await page.waitForFunction(() => document.querySelector('#word-storage-status').textContent.includes('Подтверждено')
      && !document.querySelector('#opt-store-original-words').checked);
  }
  let reset;
  if (fault === 'options') {
    for (const [index, selector, value] of [[0, '#opt-accept-key', 'both'], [1, '#opt-yo-mode', 'off']]) {
      await pages[index].selectOption(selector, value, { force: true });
      await pages[1 - index].waitForFunction(([s, v]) => document.querySelector(s).value === v, [selector, value]);
    }
    const before = await worker.evaluate(() => chrome.storage.local.get(['acceptKey', 'yoMode']));
    assert.deepEqual(before, { acceptKey: 'both', yoMode: 'off' });
    console.log('options before releasing migration', before);
  } else {
    const page = pages[0];
    await page.click('[data-tab="data"]');
    await page.click('#btn-reset-all');
    assert.equal((await worker.evaluate(() => chrome.storage.local.get('storeOriginalWords'))).storeOriginalWords, false);
    await page.click('#btn-reset-all');
    await page.waitForFunction(() => document.querySelector('#reset-feedback').textContent.includes('Выполнен полный сброс'));
    // Policy reads during maintenance may be refused. The other tab must
    // never present the pre-reset opt-out as a confirmed state.
    const other = pages[1];
    await other.waitForFunction(() => {
      const status = document.querySelector('#word-storage-status').textContent;
      return status.includes('не подтверждено') || status.includes('отключены');
    });
    const status = await other.textContent('#word-storage-status');
    console.log('second options after reset:', status);
    if (status.includes('не подтверждено')) {
      assert(await other.isDisabled('#opt-store-original-words'));
      assert.match(await other.textContent('#word-storage-feedback'), /profile_maintenance/);
      await other.click('[data-tab="privacy"]');
      await other.click('#btn-refresh-word-storage');
    }
    for (const tab of pages) {
      await tab.waitForFunction(() => !document.querySelector('#opt-store-original-words').checked &&
        document.querySelector('#word-storage-status').textContent.includes('отключены'));
    }
    reset = await worker.evaluate(() => chrome.storage.local.get(null));
    includes(reset, { enabled: true, storeOriginalWords: false, userDict: {}, userBigrams: [], userTrigrams: [],
      autocorrectLog: [], disabledSites: [] });
    assert(!('futureKey' in reset));
  }
  await worker.evaluate(() => globalThis.stage20.release());
  return reset;
}

async function wakeWorker(context, worker, id, snapshot) {
  const page = await context.newPage();
  await page.goto('chrome-extension://' + id + '/icons/icon-48.png');
  const cdp = await context.newCDPSession(page);
  const versions = new Map();
  cdp.on('ServiceWorker.workerVersionUpdated', event => {
    for (const version of event.versions) versions.set(version.versionId, version);
  });
  await cdp.send('ServiceWorker.enable');
  const running = () => [...versions.values()].find(v =>
    v.scriptURL === worker.url() && v.runningStatus === 'running' && v.status === 'activated');
  for (let i = 0; i < 100 && !running(); i++) await page.waitForTimeout(50);
  const version = running();
  assert(version, 'expected active extension service worker');
  await cdp.send('ServiceWorker.stopWorker', { versionId: version.versionId });
  for (let i = 0; i < 200 && versions.get(version.versionId).runningStatus !== 'stopped'; i++) {
    await page.waitForTimeout(50);
  }
  assert.equal(versions.get(version.versionId).runningStatus, 'stopped');
  const reply = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'T9_QUERY', prefix: 'test', limit: 3 }));
  assert.equal(reply.ok, false);
  assert.equal(reply.reason, 'disclosure_required');
  const active = context.serviceWorkers().find(w => w.url() === worker.url());
  assert(active);
  const state = await active.evaluate(async () => {
    const idx = await ensureReady();
    return {
      data: await chrome.storage.local.get(null), policy: bgStoreOriginalWords, id: chrome.runtime.id,
      event: globalThis.stage20.event, writes: globalThis.stage20.writes,
      hits: [idx.loadedFromCache, corpusNgramsFromCache, ruMorphFromCache, neuralLmFromCache]
    };
  });
  assert.equal(state.id, id);
  assert.equal(state.event, undefined);
  assert.deepEqual(state.data, snapshot);
  assert.deepEqual(state.writes, []);
  assert.equal(state.policy, false);
  assert.deepEqual(state.hits, [true, true, true, true]);
  console.log('MV3 worker stopped and woken without onInstalled, profile unchanged, 4 cache hits');
  await page.close();
}

async function chromiumRun(oldBuild, candidate, mode) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 't9-stage20-'));
  const extension = path.join(temp, 'extension');
  let id, snapshot;
  async function session(profile, stages) {
    let reviewedToken; // This belongs only to the clean install, never to the legacy profile.
    const context = await chromium.launchPersistentContext(path.join(temp, profile), {
      channel: 'chromium', headless: true,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--enable-unsafe-extension-debugging']
    });
    try {
      const cdp = await context.browser().newBrowserCDPSession();
      console.log('Chromium', context.browser().version(), profile);
      for (const [stage, version, previousVersion, fault] of stages) {
        if (stage !== 'restart') prepare(stage === 'old' ? oldBuild : candidate, extension, stage, version, fault);
        const previous = context.serviceWorkers();
        const loaded = await cdp.send('Extensions.loadUnpacked', { path: extension });
        if (stage === 'old' || stage === 'clean') id = loaded.id;
        assert.equal(loaded.id, id);
        const match = worker => !previous.includes(worker) && worker.url() === 'chrome-extension://' + id + '/background.js';
        const worker = context.serviceWorkers().find(match) ||
          await context.waitForEvent('serviceworker', { predicate: match, timeout: 30000 });
        if (fault === 'options' || fault === 'reset') snapshot = await concurrentOptions(context, worker, id, fault);
        const result = await worker.evaluate(inspect, { seed, stale });
        assert.equal(result.stage, stage === 'restart' ? 'repeat' : stage);
        if (stage === 'restart') console.log('browser restart, reattaching unchanged 0.9.11');
        if (fault) assert.equal(result.injected, true);
        verify(result, id, version, previousVersion, stage === 'reviewed' ? reviewedToken : snapshot);
        if (stage === 'clean') {
          await require('./consent_fixture').consent(context,worker);
          reviewedToken = await worker.evaluate(async ()=>(await readDisclosure()).token);
        }
        if (stage === 'update') snapshot = result.data;
        if (stage === 'repeat') await wakeWorker(context, worker, id, snapshot);
        if (stage === 'restart' || stage === 'options') {
          const pages = stage === 'options'
            ? context.pages().filter(p => p.url().endsWith('/options.html'))
            : await Promise.all([context.newPage(), context.newPage()]);
          assert.equal(pages.length, 2);
          for (const page of pages) {
            if (stage === 'restart') await page.goto('chrome-extension://' + id + '/options.html');
            await page.waitForFunction(settings =>
              document.querySelector('#opt-accept-key').value === settings.acceptKey &&
              document.querySelector('#opt-yo-mode').value === settings.yoMode &&
              document.querySelector('#opt-popup-layout').value === 'vertical' &&
              !document.querySelector('#opt-enabled').checked &&
              !document.querySelector('#opt-store-original-words').checked &&
              document.querySelector('#word-storage-status').textContent.includes('отключены'),
            result.settings);
          }
          assert.deepEqual(await worker.evaluate(() => chrome.storage.local.get(null)), result.data);
          console.log('both options pages agree with background and storage');
        }
      }
    } finally { await context.close(); }
  }
  try {
    const old = ['old', '0.9.9'];
    if (mode === 'native') {
      await session('clean', [['clean', '0.9.9'], ['reviewed', '0.9.10', '0.9.9']]);
      await session('upgrade', [old, ['update', '0.9.10', '0.9.9'], ['repeat', '0.9.11', '0.9.10']]);
      // CDP registrations are session-only. Reattach the same unpacked path
      // after a full browser restart. Chromium 161 reports install here.
      await session('upgrade', [['restart', '0.9.11']]);
    } else {
      assert(['read', 'partial', 'options', 'reset'].includes(mode));
      const stages = [old, [mode, '0.9.10', '0.9.9', mode]];
      if (mode === 'read' || mode === 'partial') stages.push(['retry', '0.9.11', '0.9.10']);
      await session('fault-' + mode, stages);
    }
    console.log('PASS Chromium', mode);
  } finally { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 }); }
}

module.exports = { prepare, inspect, verify, seed, stale };
if (require.main === module) {
  const [oldBuild, candidate, mode = 'native'] = process.argv.slice(2);
  chromiumRun(oldBuild, candidate, mode).catch(err => { console.error(err); process.exitCode = 1; });
}
