'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { clone, tick } = require('./helpers/mock_env');

// Uses the shipped background bundle and all real local model/dictionary
// resources. Browser sender metadata and storage/IDB failures are synthetic.
const ROOT = process.argv[2] || path.resolve(__dirname, '..');

function createFakeIndexedDB(state) {
  const storeMap = state.idbStore || (state.idbStore = new Map());
  return {
    open(_name, _version) {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      setTimeout(() => {
        if (state.failIdbOpen) {
          req.error = new Error('Simulated IDB open failure');
          if (typeof req.onerror === 'function') req.onerror();
          return;
        }
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => ({}),
          close() {},
          transaction(_storeName, _mode) {
            const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
            tx.objectStore = () => ({
              get(k) {
                const r = { result: storeMap.has(k) ? storeMap.get(k) : undefined, onsuccess: null, onerror: null };
                setTimeout(() => { if (typeof r.onsuccess === 'function') r.onsuccess(); }, 0);
                return r;
              },
              put(val) {
                if (state.idbWriteDelayMs) {
                  setTimeout(() => {
                    storeMap.set(val.cacheKey, val);
                    if (typeof tx.oncomplete === 'function') tx.oncomplete();
                  }, state.idbWriteDelayMs);
                } else {
                  storeMap.set(val.cacheKey, val);
                  setTimeout(() => { if (typeof tx.oncomplete === 'function') tx.oncomplete(); }, 0);
                }
                return {};
              },
              clear() {
                setTimeout(() => {
                  if (state.failIdbClear) {
                    tx.error = new Error('Simulated IDB clear failure');
                    if (typeof tx.onerror === 'function') tx.onerror();
                    return;
                  }
                  storeMap.clear();
                  state.idbClearCount = (state.idbClearCount || 0) + 1;
                  if (typeof tx.oncomplete === 'function') tx.oncomplete();
                }, state.idbClearDelayMs || 0);
                return {};
              }
            });
            return tx;
          }
        };
        req.result = db;
        if (typeof req.onsuccess === 'function') req.onsuccess();
      }, 0);
      return req;
    }
  };
}

function createProfileEnv(sources, initialStorage = {}, opts = {}) {
  const storageData = clone({...(!opts.pending && require('./helpers/disclosure').accepted()), ...initialStorage});
  const storageListeners = [];
  const bgMessageListeners = [];
  const tabRemovedListeners = [];
  const faultState = {
    failSetMessage: null,
    storageSetDelayMs: 0,
    setOperations: 0,
    failClearMessage: null,
    corruptReadbackKey: null,
    failIdbOpen: false,
    failIdbClear: false,
    idbClearDelayMs: 0,
    idbWriteDelayMs: 0,
    idbClearCount: 0,
    idbStore: opts.sharedIdbStore || new Map()
  };

  function makeChrome(isBg, defaultSender = {}) {
    const runtime = {
      lastError: null,
      id: 'test-ext-id',
      getURL: (rel) => {
        if (rel === '') return opts.extensionBase || 'chrome-extension://test-ext-id/';
        return path.join(ROOT, rel);
      },
      onMessage: {
        addListener: (fn) => {
          if (isBg) bgMessageListeners.push(fn);
        }
      },
      onInstalled: { addListener() {} },
      sendMessage(msg, cb, senderOverride) {
        msg = require('./helpers/disclosure').editorMessage(storageData, msg);
        return new Promise((resolve, reject) => {
          let settled = false;
          const finish = (resp) => {
            if (settled) return;
            settled = true;
            const out = clone(resp);
            runtime.lastError = null;
            if (typeof cb === 'function') cb(out);
            resolve(out);
          };
          let handled = false;
          const sender = senderOverride !== undefined ? senderOverride : defaultSender;
          for (const fn of bgMessageListeners) {
            if (fn(msg, sender, finish) === true) handled = true;
          }
          if (!handled && !settled) {
            reject(new Error('Unhandled message: ' + msg.type));
          }
        });
      }
    };

    return {
      runtime,
      tabs: {
        onRemoved: {
          addListener: (fn) => {
            if (isBg) tabRemovedListeners.push(fn);
          }
        }
      },
      storage: {
        local: {
          get(keys, cb) {
            const out = {};
            if (keys == null) {
              for (const k of Object.keys(storageData)) out[k] = clone(storageData[k]);
            } else if (typeof keys === 'string') {
              if (keys in storageData) out[keys] = clone(storageData[keys]);
            } else if (Array.isArray(keys)) {
              for (const k of keys) if (k in storageData) out[k] = clone(storageData[k]);
            } else if (typeof keys === 'object') {
              for (const k of Object.keys(keys)) {
                out[k] = k in storageData ? clone(storageData[k]) : clone(keys[k]);
              }
            }
            if (faultState.corruptReadbackKey && faultState.corruptReadbackKey in out) {
              out[faultState.corruptReadbackKey] = { __corrupted: true };
            }
            runtime.lastError = null;
            if (typeof cb === 'function') cb(out);
            return Promise.resolve(out);
          },
          set(items, cb) {
            if (faultState.failSetMessage) {
              const errMsg = faultState.failSetMessage;
              runtime.lastError = { message: errMsg };
              if (typeof cb === 'function') cb();
              runtime.lastError = null;
              return Promise.reject(new Error(errMsg));
            }
            faultState.setOperations += 1;
            return new Promise((resolve) => {
              const commit = () => {
                const changes = {};
                for (const k of Object.keys(items)) {
                  changes[k] = { oldValue: clone(storageData[k]), newValue: clone(items[k]) };
                  storageData[k] = clone(items[k]);
                }
                runtime.lastError = null;
                for (const fn of [...storageListeners]) fn(clone(changes), 'local');
                if (typeof cb === 'function') cb();
                resolve();
              };
              if (faultState.storageSetDelayMs) setTimeout(commit, faultState.storageSetDelayMs);
              else commit();
            });
          },
          clear(cb) {
            if (faultState.failClearMessage) {
              const errMsg = faultState.failClearMessage;
              runtime.lastError = { message: errMsg };
              if (typeof cb === 'function') cb();
              runtime.lastError = null;
              return Promise.reject(new Error(errMsg));
            }
            const changes = {};
            for (const k of Object.keys(storageData)) {
              changes[k] = { oldValue: clone(storageData[k]), newValue: undefined };
              delete storageData[k];
            }
            runtime.lastError = null;
            for (const fn of [...storageListeners]) fn(clone(changes), 'local');
            if (typeof cb === 'function') cb();
            return Promise.resolve();
          },
          getBytesInUse(_k, cb) {
            if (typeof cb === 'function') cb(Buffer.byteLength(JSON.stringify(storageData), 'utf8'));
          }
        },
        onChanged: { addListener: (fn) => storageListeners.push(fn) }
      }
    };
  }

  const bgObj = {
    crypto,
    console, setTimeout, clearTimeout, performance: globalThis.performance, URL,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    indexedDB: createFakeIndexedDB(faultState),
    chrome: makeChrome(true),
    fetch(p) {
      const buf = fs.readFileSync(p);
      return Promise.resolve({
        ok: true,
        body: new Blob([buf]).stream(),
        arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
        text: () => Promise.resolve(buf.toString('utf8')),
        json: () => Promise.resolve(JSON.parse(buf.toString('utf8')))
      });
    },
    importScripts(...files) {
      for (const f of files) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), bgCtx, { filename: f });
      }
    }
  };
  bgObj.globalThis = bgObj;
  bgObj.self = bgObj;
  const bgCtx = vm.createContext(bgObj);
  vm.runInContext(sources['background.js'], bgCtx, { filename: 'background.js' });

  const optionsClient = makeChrome(false, { url: (opts.extensionBase || 'chrome-extension://test-ext-id/') + 'options.html', id: 'test-ext-id' });

  return {
    storageData,
    faultState,
    bgCtx,
    makeChrome,
    optionsClient,
    emitTabRemoved: (tabId) => {
      for (const fn of tabRemovedListeners) fn(tabId);
    },
    sendFrom: (sender, msg) => makeChrome(false, sender).runtime.sendMessage(msg),
    sendOptions: (msg) => optionsClient.runtime.sendMessage(msg)
  };
}

const MARK = 'syntheticcleanupmarker';
const missing = 'syntheticunknownmarker';
const NOW = 1712345678000;
const web = { id: 'test-ext-id', tab: { id: 8, url: 'https://test.invalid/', incognito: false }, url: 'https://test.invalid/', frameId: 0 };
const privateWeb = { ...web, tab: { ...web.tab, incognito: true } };
const own = { id: 'test-ext-id', url: 'chrome-extension://test-ext-id/options.html' };
const adminTypes = [
  'T9_STATS', 'T9_USER_DICT_ADD', 'T9_USER_DICT_BULK_ADD',
  'T9_USER_DICT_REMOVE', 'T9_USER_DICT_CLEAR', 'T9_IGNORED_REMOVE',
  'T9_IGNORED_CLEAR', 'T9_NGRAM_REMOVE', 'T9_NGRAMS_CLEAR',
  'T9_UNSUPPRESS_AUTOCORRECT', 'T9_CLEAR_SUPPRESSED_AUTOCORRECTS',
  'T9_CLEAR_AUTOCORRECT_LOG', 'T9_CLEAR_USAGE_METRICS', 'T9_CLEAR_TYPING_STATS',
  'T9_REMOVE_PERSONAL_KEY_PAIR', 'T9_CLEAR_STATS', 'T9_FULL_RESET', 'T9_WORD_STORAGE_POLICY'
];

function storageFixture() {
  return {
    enabled: true,
    learningEnabled: true,
    adaptiveAutocorrect: true,
    userDict: { [MARK]: { word: MARK, source: 'manual', count: 2, addedAt: NOW } },
    ignoredWords: { [MARK]: { word: MARK, addedAt: NOW } },
    suppressedAutocorrects: {
      [MARK + '\t*']: { original: MARK, replaced: '*', suppressed: true, source: 'manual', undoCount: 2, updatedAt: NOW }
    },
    unknownCounts: { [missing]: 1 },
    userBigrams: [['hello', MARK, 1, NOW]],
    userTrigrams: [['hello', 'world', MARK, 1, NOW]],
    userBoosts: { [MARK]: 3 },
    userBoostTimestamps: { [MARK]: NOW },
    autocorrectLog: [{ id: 'ac-1712345678000-1', original: MARK, replaced: 'world', timestamp: NOW }],
    usageMetrics: { version: 2, suggestions: { shown: 3 } },
    typingStats: { version: 2, keyMisses: { a: { count: 7, wrong: { s: 7 } } }, totalCorrections: 2 },
    legacyStrayKey: MARK
  };
}

async function expectError(env, msg, corruptKey) {
  env.faultState.failSetMessage = 'Synthetic storage failure';
  const failure = await env.sendOptions(msg);
  assert.strictEqual(failure.ok, false, msg.type + ': storage write failure cannot report success');
  env.faultState.failSetMessage = null;
  env.faultState.corruptReadbackKey = corruptKey;
  const corrupt = await env.sendOptions(msg);
  assert.strictEqual(corrupt.ok, false, msg.type + ': readback mismatch cannot report success');
  env.faultState.corruptReadbackKey = null;
  const retry = await env.sendOptions(msg);
  assert.strictEqual(retry.ok, true, msg.type + ': explicit retry must persist and verify');
}

async function main() {
  const sources = { 'background.js': fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8') };
  const env = createProfileEnv(sources, storageFixture());
  for (const invalid of [
    web,
    privateWeb,
    {},
    { ...own, id: 'foreign-extension' },
    { url: 'chrome-extension://foreign-extension/options.html' },
    { url: 'chrome-extension://test-ext-id-other/options.html' },
    { url: 'moz-extension://test-ext-id/options.html' },
    { ...web, tab: { ...web.tab, url: own.url } }
  ]) {
    for (const type of adminTypes) {
      const result = await env.sendFrom(invalid, { type, word: MARK });
      assert.strictEqual(result.ok, false, type + ' must reject a non-own sender');
      assert(!('autocorrectLog' in result));
      assert(!('userDict' in result));
      assert(!('usageMetrics' in result));
    }
  }
  assert.strictEqual(env.faultState.setOperations, 0, 'unauthorized messages never write storage');
  assert.strictEqual(env.storageData.userDict[MARK].count, 2);
  const moz = createProfileEnv(sources, { enabled: true }, { extensionBase: 'moz-extension://synthetic-uuid/' });
  assert.strictEqual((await moz.sendFrom({ url: 'chrome-extension://synthetic-uuid/options.html' }, { type: 'T9_STATS' })).ok, false);
  assert.strictEqual((await moz.sendOptions({ type: 'T9_CLEAR_AUTOCORRECT_LOG' })).ok, true, 'Firefox own URL without URL.origin supported');
  const ready = await env.sendOptions({ type: 'T9_STATS', waitSymSpell: true });
  assert(ready.ok);
  const trustedPrivateUi = { ...own, tab: { incognito: true } };
  assert.strictEqual((await env.sendFrom(trustedPrivateUi, { type: 'T9_STATS' })).ok, true, 'explicit extension-owned settings remain usable');
  console.log('✓ sender authority: normal, incognito, missing, foreign, lookalike and web subframe blocked; Chrome/Firefox UI allowed');
  // C1: only own extension pages can read/write the retention preference.
  // Readback failure is not a successful policy update; existing text is not
  // erased by opt-out, and an explicitly requested reset reverts to defaults.
  const key = 'T9_WORD_STORAGE_POLICY';
  assert.strictEqual((await env.sendOptions({type:key})).storeOriginalWords,true);
  assert.strictEqual((await env.sendFrom(web,{type:key,storeOriginalWords:false})).ok,false);
  assert.strictEqual((await env.sendOptions({type:key,storeOriginalWords:'false'})).ok,false);
  const opted = await env.sendOptions({type:key,storeOriginalWords:false,expected:env.storageData.privacyDisclosureCommit});
  assert(opted.ok && opted.storeOriginalWords===false);
  assert.strictEqual(env.storageData.storeOriginalWords,false);
  assert.strictEqual((await env.sendOptions({type:key})).storeOriginalWords,false);
  assert(env.storageData.userDict[MARK], 'opt-out must not silently erase existing dictionary');
  assert.strictEqual((await env.sendFrom(web,{type:'T9_LEARN_WORD',word:'syntheticpolicyoptoutzz',source:'undo'})).added,false);
  assert.equal((await env.sendOptions({type:key,storeOriginalWords:true})).ok,false);
  const {choose} = require('./helpers/disclosure');
  env.faultState.corruptReadbackKey = 'storeOriginalWords';
  assert.equal((await env.sendOptions(choose('personal',opted.expected))).ok,false);
  env.faultState.corruptReadbackKey = null;
  assert((await env.sendOptions(choose('personal',(await env.sendOptions({type:key})).expected))).ok);
  assert.strictEqual((await env.sendOptions({type:key})).storeOriginalWords,true);
  console.log('✓ C1 retention preference: own sender, boolean validation, readback and retry');

  // User-initiated content actions stay usable but cannot request all profile
  // entries in their response.
  let response = await env.sendFrom(web, { type: 'T9_IGNORED_ADD', word: 'syntheticignorednew' });
  assert(response.ok && response.persisted && !('ignoredWords' in response));
  response = await env.sendFrom(web, { type: 'T9_SUPPRESS_AUTOCORRECT', original: 'syntheticsuppressnew', replaced: 'hello', mode: 'word', source: 'toast' });
  assert(response.ok && response.persisted && !('suppressedAutocorrects' in response));
  assert(Object.keys(env.storageData.ignoredWords).includes('syntheticignorednew'));
  assert(Object.keys(env.storageData.suppressedAutocorrects).some(k => k.startsWith('syntheticsuppressnew')));
  console.log('✓ content commands retained without bulk profile data disclosure');

  for (const [msg, corruptKey, empty] of [
    [{ type: 'T9_USER_DICT_REMOVE', word: MARK }, 'userDict', () => !env.storageData.userDict[MARK]],
    [{ type: 'T9_USER_DICT_CLEAR' }, 'unknownCounts', () => !Object.keys(env.storageData.userDict).length && !Object.keys(env.storageData.unknownCounts).length],
    [{ type: 'T9_IGNORED_REMOVE', word: MARK }, 'ignoredWords', () => !env.storageData.ignoredWords[MARK]],
    [{ type: 'T9_IGNORED_CLEAR' }, 'ignoredWords', () => !Object.keys(env.storageData.ignoredWords).length],
    [{ type: 'T9_NGRAM_REMOVE', prev: 'hello', next: MARK }, 'userBigrams', () => !env.storageData.userBigrams.length],
    [{ type: 'T9_NGRAMS_CLEAR' }, 'userTrigrams', () => !env.storageData.userTrigrams.length],
    [{ type: 'T9_UNSUPPRESS_AUTOCORRECT', original: MARK }, 'suppressedAutocorrects', () => !env.storageData.suppressedAutocorrects[MARK + '\t*']],
    [{ type: 'T9_CLEAR_SUPPRESSED_AUTOCORRECTS' }, 'suppressedAutocorrects', () => !Object.keys(env.storageData.suppressedAutocorrects).length],
    [{ type: 'T9_CLEAR_AUTOCORRECT_LOG' }, 'autocorrectLog', () => !env.storageData.autocorrectLog.length],
    [{ type: 'T9_REMOVE_PERSONAL_KEY_PAIR', typed: 's', expected: 'a' }, 'typingStats', () => !env.storageData.typingStats.keyMisses.a],
    [{ type: 'T9_CLEAR_TYPING_STATS' }, 'typingStats', () => !env.storageData.typingStats.totalCorrections],
    [{ type: 'T9_CLEAR_USAGE_METRICS' }, 'usageMetrics', () => !env.storageData.usageMetrics.suggestions.shown],
    [{ type: 'T9_CLEAR_STATS' }, 'userBoosts', () => !Object.keys(env.storageData.userBoosts).length]
  ]) {
    await expectError(env, msg, corruptKey);
    assert(empty(), msg.type + ': durable category deletion');
  }
  console.log('✓ 13 explicit deletion operations report both write/readback failures, retry and verify durable state');
  const cachedQuery = { type: 'T9_QUERY', prefix: 'прог', prevWord: MARK, limit: 5, waitSymSpell: true };
  await env.sendFrom(web, cachedQuery);
  await env.sendFrom(web, cachedQuery);
  assert(vm.runInContext('queryCache.getStats().hits > 0', env.bgCtx));
  assert.strictEqual((await env.sendOptions({ type: 'T9_CLEAR_STATS' })).ok, true);
  assert.strictEqual(vm.runInContext('queryCache.getStats().hits + queryCache.getStats().misses', env.bgCtx), 0);


  // Force pending writes and a queued clear. New editor writes cannot race
  // with the clear, and old undo data must not reintroduce deleted categories.
  const learn = 'syntheticrollbackword';
  await env.sendFrom(web, { type: 'T9_COMMIT_WORD', word: learn, prevWord: 'hello', learningEnabled: true, autoLearnThreshold: 2, actionId: 'commit-1' });
  env.faultState.storageSetDelayMs = 80;
  await env.sendFrom(web, { type: 'T9_COMMIT_WORD', word: learn, prevWord: 'hello', learningEnabled: true, autoLearnThreshold: 2, actionId: 'commit-2' });
  await env.sendFrom(web, { type: 'T9_RECORD_SELECTION', word: learn, prevWord: 'hello', prev2Word: 'world', actionId: 'sel-1' });
  const clearing = env.sendOptions({ type: 'T9_USER_DICT_CLEAR' });
  const during = await env.sendFrom(web, { type: 'T9_COMMIT_WORD', word: MARK, learningEnabled: true, autoLearnThreshold: 1 });
  assert.strictEqual(during.ok, false);
  assert.strictEqual(during.reason, 'profile_maintenance');
  assert.strictEqual((await clearing).ok, true);
  assert.strictEqual((await env.sendOptions({ type: 'T9_NGRAMS_CLEAR' })).ok, true);
  await env.sendFrom(web, { type: 'T9_ROLLBACK_SELECTION', actionId: 'sel-1', word: learn, prevWord: 'hello', prev2Word: 'world' });
  await env.sendFrom(web, { type: 'T9_ROLLBACK_SELECTION', actionId: 'commit-2', word: learn });
  await tick(450);
  assert(!Object.keys(env.storageData.userDict).length);
  assert(!Object.keys(env.storageData.unknownCounts).length);
  assert(!env.storageData.userBigrams.length && !env.storageData.userTrigrams.length);
  console.log('✓ pending writes drained; concurrent editor request blocked; category deletion not resurrected by old rollback');

  // Failure before storage clear keeps durable data and reports failure.
  await env.sendOptions({ type: 'T9_USER_DICT_ADD', word: MARK });
  env.faultState.storageSetDelayMs = 0;
  env.faultState.failClearMessage = 'Synthetic clear failure';
  assert.strictEqual((await env.sendOptions({ type: 'T9_FULL_RESET' })).ok, false);
  assert(env.storageData.userDict[MARK]);
  env.faultState.failClearMessage = null;
  // Failure restoring defaults after successful clear: old RAM profile must
  // still be gone. A retry should leave all data stores clean.
  env.faultState.failSetMessage = 'Synthetic reset default write failure';
  assert.strictEqual((await env.sendOptions({ type: 'T9_FULL_RESET' })).ok, false);
  assert.strictEqual(vm.runInContext('Object.keys(userDict).length', env.bgCtx), 0);
  assert.strictEqual(vm.runInContext('learningActionLedger.size', env.bgCtx), 0);
  assert(!JSON.stringify(env.storageData).includes(MARK));
  env.faultState.failSetMessage = null;
  await env.sendOptions({ type: 'T9_USER_DICT_ADD', word: MARK });
  env.faultState.failIdbClear = true;
  assert.strictEqual((await env.sendOptions({ type: 'T9_FULL_RESET' })).ok, false);
  assert.strictEqual(vm.runInContext('Object.keys(userDict).length', env.bgCtx), 0);
  assert(!JSON.stringify(env.storageData).includes(MARK));
  env.faultState.failIdbClear = false;
  assert((await env.sendOptions(choose('personal'))).ok);
  await env.sendFrom(web, cachedQuery);
  await env.sendFrom(web, cachedQuery);
  assert(vm.runInContext('queryCache.getStats().hits > 0', env.bgCtx));
  assert.strictEqual((await env.sendOptions({ type: 'T9_FULL_RESET' })).ok, true);
  assert.strictEqual(vm.runInContext('queryCache.getStats().hits + queryCache.getStats().misses', env.bgCtx), 0);
  assert.strictEqual(env.faultState.idbStore.size, 0);
  const restarted = createProfileEnv(sources, env.storageData, { sharedIdbStore: env.faultState.idbStore });
  await restarted.sendOptions({ type: 'T9_CLEAR_AUTOCORRECT_LOG' });
  assert(!JSON.stringify(restarted.storageData).includes(MARK));
  console.log('✓ reset reports clear/default-write/IDB failures, scrubbed RAM after partial success, durable empty restart');
}
main().catch((err) => { console.error(err); process.exitCode = 1; });
