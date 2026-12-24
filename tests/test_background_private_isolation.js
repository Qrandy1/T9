'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { clone, tick } = require('./helpers/mock_env');

// Background-only harness. Use the actual generated bundle and shipped model artifacts;
// no page scripts, accounts or real user text.
const ROOT = process.argv[2] || path.resolve(__dirname, '..');

function createWorker(initialStorage = {}, sharedIdb = new Map(), split = false) {
  const storage = clone({...require('./helpers/disclosure').accepted(), ...initialStorage});
  const storageListeners = [];
  const removalListeners = [];
  const messageListeners = [];
  const storageWrites = [];
  function fakeIndexedDB() {
    return {
      open() {
        const req = {};
        setTimeout(() => {
          req.result = {
            objectStoreNames: { contains: () => true },
            close() {},
            transaction() {
              const tx = { objectStore() { return {
                get(key) {
                  const r = { result: sharedIdb.get(key) };
                  setTimeout(() => r.onsuccess && r.onsuccess(), 0);
                  return r;
                },
                put(value) {
                  sharedIdb.set(value.cacheKey, value);
                  setTimeout(() => tx.oncomplete && tx.oncomplete(), 0);
                  return {};
                }
              }; } };
              return tx;
            }
          };
          req.onsuccess();
        }, 0);
        return req;
      }
    };
  }
  const runtime = {
    id: 'test-ext-id',
    lastError: null,
    getURL: (file) => file ? path.join(ROOT, file) : 'chrome-extension://test-ext-id/',
    onMessage: { addListener: fn => messageListeners.push(fn) },
    onInstalled: { addListener() {} }
  };
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, performance, URL, Date, Math, Map, Set,
    RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    indexedDB: fakeIndexedDB(),
    chrome: {
      runtime, extension: { inIncognitoContext: split },
      tabs: { onRemoved: { addListener: fn => removalListeners.push(fn) } },
      storage: {
        local: {
          get(keys, cb) {
            const out = {};
            if (keys == null) Object.assign(out, clone(storage));
            else if (typeof keys === 'string') { if (keys in storage) out[keys] = clone(storage[keys]); }
            else if (Array.isArray(keys)) {
              for (const key of keys) if (key in storage) out[key] = clone(storage[key]);
            } else for (const key of Object.keys(keys)) out[key] = clone(key in storage ? storage[key] : keys[key]);
            if (cb) cb(out);
            return Promise.resolve(out);
          },
          set(items, cb) {
            storageWrites.push(clone(items));
            const changes = {};
            for (const key of Object.keys(items)) {
              changes[key] = { oldValue: clone(storage[key]), newValue: clone(items[key]) };
              storage[key] = clone(items[key]);
            }
            for (const fn of storageListeners) fn(changes, 'local');
            if (cb) cb();
            return Promise.resolve();
          }
        },
        onChanged: { addListener: fn => storageListeners.push(fn) }
      }
    },
    fetch(file) {
      const buf = fs.readFileSync(file);
      return Promise.resolve({ ok: true, body: new Blob([buf]).stream(),
        arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
        text: () => Promise.resolve(buf.toString('utf8')), json: () => Promise.resolve(JSON.parse(buf.toString('utf8'))) });
    },
    importScripts(...files) {
      for (const file of files) vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
    }
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });
  return {
    eval: code => vm.runInContext(code, ctx),
    storage, storageWrites, sharedIdb,
    closeTab(id) { for (const fn of removalListeners) fn(id); },
    send(sender, msg) {
      return new Promise((resolve, reject) => {
        let settled = false;
        const reply = result => { settled = true; resolve(clone(result)); };
        let handled = false;
        for (const fn of messageListeners) if (fn(require('./helpers/disclosure').editorMessage(storage, msg), sender, reply) === true) handled = true;
        if (!handled && !settled) reject(new Error('Unhandled message: ' + msg.type));
      });
    }
  };
}

const opts = { url: 'chrome-extension://test-ext-id/options.html', id: 'test-ext-id' };
const sender = (id, incognito) => ({
  id: 'test-ext-id', tab: { id, incognito, url: 'https://privacy-test.example.invalid/' },
  url: 'https://privacy-test.example.invalid/', frameId: 0
});
const mark = 'auditprivateuniquemarker';
const query = { type: 'T9_QUERY', prefix: 'прог', prevWord: mark, limit: 5, waitSymSpell: true };

function cacheSnapshot(w) {
  // Compare keys AND values (including model context vector/KV activations).
  // Static language tables are intentionally shared; they contain the shipped
  // dictionary/model, not private query strings or computed context.
  return w.eval(`JSON.stringify((() => {
    const entries = m => m ? [...m.entries()] : null;
    const qKeys = [];
    queryCache.deleteWhere(k => { qKeys.push(k); return false; });
    return {
      qKeys, stats: queryCache.getStats(),
      ctx: entries(neuralLm.ctxCache), kv: entries(neuralLm.kvCache),
      scratch: neuralLm.scratch,
      morphology: entries(ruMorph._analysisCache), slots: entries(ruMorph._slotCache),
      rows: entries(ruMorph._semRowCache), index: entries(searchIndex._ruNormIdxCache),
      semantic: entries(semanticEmbeddings._rowCache), domain: semanticEmbeddings._domainProfiles
    };
  })())`);
}

async function main() {
  const w = createWorker({ enabled: true, learningEnabled: true, adaptiveAutocorrect: true });
  const ready = await w.send(opts, { type: 'T9_STATS', waitSymSpell: true });
  assert(ready.ok);
  const normal = sender(1, false);
  const private1 = sender(9, true);
  const private2 = sender(10, true);
  assert(ready.neuralVocabSize > 0 && ready.ruMorphNounCount > 0, 'test requires real neural/morphology resources');
  const normalSeed = { type: 'T9_QUERY', prefix: 'отб', prev2Word: 'отправить',
    prevWord: 'подробный', topicWords: ['офис', 'проект'], neuralRerank: true, limit: 5 };
  assert.strictEqual((await w.send(normal, normalSeed)).cached, false);
  assert.strictEqual((await w.send(normal, normalSeed)).cached, true);
  assert(w.eval('neuralLm.ctxCache.size > 0 && neuralLm.kvCache.size > 0'), 'neural caches actually active');
  const firstSnapshot = cacheSnapshot(w);
  const first = await w.send(private1, query);
  assert(first.ok);
  const keysAfter = w.eval(`(() => { const out = []; queryCache.deleteWhere(k => { out.push(k); return false; }); return out; })()`);
  w.closeTab(9);
  const privateSnapshot = cacheSnapshot(w);
  const normalAfter = await w.send(normal, query);
  if (keysAfter.some(k => k.includes(mark)) || normalAfter.cached) {
    console.error('Reproduced private query pollution: raw marker in shared cache =', keysAfter.some(k => k.includes(mark)), 'normal cache hit after close =', normalAfter.cached);
  }
  assert(!keysAfter.some(k => k.includes(mark)), 'private raw marker must not enter shared queryCache');
  assert.strictEqual(normalAfter.cached, false, 'normal must not hit private cache after close');
  assert.strictEqual(privateSnapshot, firstSnapshot, 'private query must not mutate normal cache state or scratch');
  assert.deepStrictEqual(first.suggestions, normalAfter.suggestions, 'cache-only fix does not alter suggestions');
  assert.strictEqual((await w.send(normal, query)).cached, true, 'normal repeat remains cached');
  assert.strictEqual((await w.send(private1, query)).cached, false, 'private never hits normal cache');
  assert.strictEqual((await w.send(private2, query)).cached, false, 'second private tab never hits normal or first private tab cache');
  console.log('✓ empty overrides private -> close -> normal cache miss');

  // Exercise all request handlers, including ghost composition, post-comma
  // prediction, selected text and layout correction; ensure neural inference
  // actually runs for a distinct context that would populate the normal cache.
  const next = { type: 'T9_NEXT_WORD', prev2Word: 'нужно', prevWord: 'купить',
    topicWords: ['аэропорт', 'рейс', mark], semanticRerank: true, neuralRerank: true,
    ghostCompose: true, limit: 5 };
  const requests = [
    { type: 'T9_QUERY', prefix: 'авто', prevWord: 'новый', prev2Word: 'нужен',
      leftContext: [mark, 'нужен', 'новый'], topicWords: ['машина', mark], neuralRerank: true },
    next,
    { type: 'T9_NEXT_WORD', prevWord: '', prevPunct: ',', prevClauseWord: 'машина',
      leftContext: ['я', 'видел', mark, 'машина'], neuralRerank: true, limit: 5 },
    { type: 'T9_AUTOCORRECT', word: 'првиет', prevWord: mark, neuralRerank: true },
    { type: 'T9_FIX_SELECTION', text: 'првиет ' + mark + ' машына' },
    { type: 'T9_TRANSLIT_SELECTION', text: 'privet ' + mark },
    { type: 'T9_FIND_LAYOUT_SPAN', lineText: 'ghbdtn ' + mark }
  ];
  const warm = cacheSnapshot(w);
  for (const msg of requests) {
    const result = await w.send(private1, msg);
    assert(result.ok, msg.type + ': ' + JSON.stringify(result));
    assert.strictEqual(cacheSnapshot(w), warm, msg.type + ': normal context state changed');
    assert.strictEqual(w.eval('activeIncognitoOverrides'), null, 'scope must be restored');
  }
  const countBefore = w.eval('neuralLm.ctxCache.size');
  assert((await w.send(normal, next)).ok);
  assert(w.eval('neuralLm.ctxCache.size') > countBefore, 'same next-word route actually populated normal neural cache');
  assert.strictEqual((await w.send(normal, normalSeed)).cached, true, 'normal seed survives all private routes');
  console.log('✓ all private request handlers preserve normal neural/morphology/cache state');

  // Forced exception during a synchronous private query must restore all
  // ordinary references, not merely discard them or leave an override active.
  const saved = cacheSnapshot(w);
  assert.throws(() => w.eval(`runWithIncognitoOverrides({tab:{id:9,incognito:true}}, searchIndex, () => {
    if (getEngineContext().queryCache !== null || neuralLm.ctxCache !== null || neuralLm.kvCache !== null) throw new Error('not bypassed');
    neuralLm.scratch.hLast.fill(12345);
    ruMorph._analysisCache.set('exceptionprivatecanary', null);
    searchIndex._ruNormIdxCache.set('exceptionprivatecanary', -1);
    throw new Error('synthetic private failure');
  })`), /synthetic private failure/);
  assert.strictEqual(cacheSnapshot(w), saved);
  assert.strictEqual(w.eval('activeIncognitoOverrides'), null);
  console.log('✓ restoration on private query failure');

  const autoQuery = { type: 'T9_QUERY', prefix: 'автомо', limit: 5 };
  assert((await w.send(private1, { type: 'T9_IGNORED_ADD', word: 'автомобиль' })).temporary);
  assert(!(await w.send(private1, autoQuery)).suggestions.includes('автомобиль'));
  assert((await w.send(private2, autoQuery)).suggestions.includes('автомобиль'));
  assert((await w.send(normal, autoQuery)).suggestions.includes('автомобиль'));
  assert((await w.send(private1, { type: 'T9_SUPPRESS_AUTOCORRECT', original: 'првиет',
    replaced: 'привет', mode: 'word' })).temporary);
  const acQuery = { type: 'T9_AUTOCORRECT', word: 'првиет' };
  assert.strictEqual((await w.send(private1, acQuery)).autocorrect, null);
  assert.strictEqual((await w.send(private2, acQuery)).autocorrect, 'привет');
  assert.strictEqual((await w.send(normal, acQuery)).autocorrect, 'привет');

  // Close while ensureReady() is still in-flight. The response is synthetic;
  // the real browser may destroy the receiving port. No old set is captured.
  const pending = w.send(private1, autoQuery);
  w.closeTab(9);
  assert((await pending).suggestions.includes('автомобиль'));
  assert.strictEqual(w.eval('incognitoIgnoredByScope.size + incognitoSuppressedWordsByScope.size + incognitoSuppressedPairsByScope.size'), 0);
  assert((await w.send(private1, autoQuery)).suggestions.includes('автомобиль'));
  assert.strictEqual((await w.send(private1, acQuery)).autocorrect, 'привет');
  console.log('✓ private tab scopes and late close/reopen do not retain exclusions');

  // Tab-less private sender has no provable lifetime. Process requests on the
  // bypass path, but do not store a session-global temporary exclusion.
  const tabless = { incognito: true, id: 'test-ext-id', url: 'https://privacy-test.example.invalid/' };
  assert.strictEqual((await w.send(tabless, query)).cached, false);
  assert.strictEqual((await w.send(tabless, { type: 'T9_IGNORED_ADD', word: mark })).ok, false);
  assert.strictEqual(w.eval('incognitoIgnoredByScope.size'), 0);
  for (const msg of [
    { type: 'T9_COMMIT_WORD', word: mark, prevWord: 'синтетический', autoLearnThreshold: 1 },
    { type: 'T9_LEARN_WORD', word: mark, source: 'undo' },
    { type: 'T9_RECORD_SELECTION', word: mark, prevWord: 'синтетический' },
    { type: 'T9_LOG_AUTOCORRECT', original: mark, replaced: 'привет' },
    { type: 'T9_RECORD_DISMISSAL', prefix: mark, word: 'привет' }
  ]) {
    const r = await w.send(private2, msg);
    assert(r.reason === 'incognito' || r.skipped === 'incognito', msg.type + ': not explicitly rejected/skipped for private sender');
  }
  await tick(1300);
  assert(!JSON.stringify(w.storage).includes(mark), 'private marker absent from persistent storage');
  assert(!JSON.stringify(w.storageWrites).includes(mark), 'private marker absent from all storage write payloads');
  // IDB snapshots are static model/index artifacts only.
  assert([...w.sharedIdb.keys()].every(k => !String(k).includes(mark)));
  console.log('✓ tab-less privacy and no private text in storage writes');

  // Simulate fresh background process with same storage and IDB artifacts.
  const restarted = createWorker(w.storage, w.sharedIdb);
  const restartStats = await restarted.send(opts, { type: 'T9_STATS', waitSymSpell: true });
  assert(restartStats.ok);
  assert.strictEqual((await restarted.send(normal, query)).cached, false);
  assert.strictEqual((await restarted.send(private1, query)).cached, false);
  assert((await restarted.send(private1, autoQuery)).suggestions.includes('автомобиль'));
  console.log('✓ process restart restores no private context');

  // Split worker signal is sufficient even with no tab incognito property.
  const split = createWorker(w.storage, w.sharedIdb, true);
  assert((await split.send(opts, { type: 'T9_STATS', waitSymSpell: true })).ok);
  const splitSender = sender(3, undefined);
  assert.strictEqual((await split.send(splitSender, query)).cached, false);
  assert.strictEqual((await split.send(splitSender, query)).cached, false);
  assert.strictEqual(split.eval('queryCache.getStats().size'), 0);
  assert.strictEqual(split.eval('neuralLm.ctxCache.size + neuralLm.kvCache.size'), 0);
  assert(!JSON.stringify(split.storageWrites).includes(mark));
  console.log('✓ split private worker without per-tab flag bypasses caches');

  const noStore = createWorker({ ...w.storage, ...require('./helpers/disclosure').accepted(false) }, w.sharedIdb);
  assert((await noStore.send(opts, { type: 'T9_STATS', waitSymSpell: true })).ok);
  assert.strictEqual((await noStore.send(normal, query)).cached, false);
  assert.strictEqual((await noStore.send(normal, query)).cached, false);
  const noStoreSnapshot = cacheSnapshot(noStore);
  assert((await noStore.send(normal, next)).ok);
  assert.strictEqual(cacheSnapshot(noStore), noStoreSnapshot, 'explicit no-store setting bypasses normal contextual caches');
  console.log('✓ no-original-words mode also bypasses lexical query context caches');
}
main().catch(err => { console.error(err); process.exitCode = 1; });
