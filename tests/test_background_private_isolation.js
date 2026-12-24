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
const lazyBase = { type: 'T9_QUERY', neuralRerank: true, semanticRerank: true, limit: 5 };
const lazyQueries = {
  ru2Positive: { ...lazyBase, prefix: 'ко', prevWord: 'сформировать' },
  ru2PositiveTopics: { ...lazyBase, prefix: 'ко', prevWord: 'сформировать', topicWords: ['кухня'] },
  ru1Positive: { ...lazyBase, prefix: 'к', prevWord: 'сформировать', topicWords: ['кухня'] },
  ru2Negative: { ...lazyBase, prefix: 'цъ', prevWord: 'сформировать' },
  ru1Negative: { ...lazyBase, prefix: 'ъ', prevWord: 'сформировать' },
  en2Positive: { ...lazyBase, prefix: 're', prevWord: 'please' },
  en2PositiveTopics: { ...lazyBase, prefix: 're', prevWord: 'please', topicWords: ['report'] },
  en1Positive: { ...lazyBase, prefix: 'r', prevWord: 'please', topicWords: ['report'] },
  en2Negative: { ...lazyBase, prefix: 'qx', prevWord: 'please' }
};
const lazyNext = { type: 'T9_NEXT_WORD', prev2Word: 'нужно', prevWord: 'купить',
  topicWords: ['аэропорт', 'рейс'], semanticRerank: true, neuralRerank: true, limit: 5 };

function cacheSnapshot(w) {
  // Compare keys AND values (including model context vector/KV activations).
  // Static language tables are intentionally shared; they contain the shipped
  // dictionary/model, not private query strings or computed context.
  // Query-dependent lazy structures are included: positive/negative prefix
  // buckets, iso invCen/canonical readiness and object identities.
  return w.eval(`JSON.stringify((() => {
    const entries = m => m ? [...m.entries()] : null;
    const refState = globalThis.__t9TestRefIds || (globalThis.__t9TestRefIds = { next: 1, ids: new WeakMap() });
    const refId = o => {
      if (!o || typeof o !== 'object') return 0;
      let id = refState.ids.get(o);
      if (!id) { id = refState.next++; refState.ids.set(o, id); }
      return id;
    };
    const hashTyped = arr => {
      if (!ArrayBuffer.isView(arr)) return null;
      const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
      let h = 2166136261 >>> 0;
      for (let i = 0; i < bytes.length; i += 1) { h ^= bytes[i]; h = Math.imul(h, 16777619) >>> 0; }
      return { length: arr.length, bytes: bytes.length, hash: h.toString(16).padStart(8, '0') };
    };
    const countNonZero = arr => {
      if (!arr) return 0;
      let n = 0;
      for (let i = 0; i < arr.length; i += 1) if (arr[i] !== 0) n += 1;
      return n;
    };
    const prefixMapSnapshot = m => {
      if (m === null) return { state: 'null', ref: 0 };
      if (m === undefined) return { state: 'undefined', ref: 0 };
      if (!(m instanceof Map)) return { state: 'non-map', ref: refId(m) };
      const entries = [];
      for (const [key, value] of m.entries()) {
        entries.push([key, value === null ? null : Array.from(value)]);
      }
      return { state: 'map', ref: refId(m), size: m.size, entries };
    };
    const isoSnapshot = iso => {
      if (!iso) return null;
      const readyRows = [];
      if (iso.invCen) for (let i = 0; i < iso.invCen.length; i += 1) if (iso.invCen[i] !== 0) readyRows.push(i);
      return {
        ref: refId(iso),
        start: iso.start,
        count: iso.count,
        modelIsNeuralLm: iso.model === neuralLm,
        invRaw: hashTyped(iso.invRaw),
        mean: hashTyped(iso.mean),
        invCen: iso.invCen ? { ...hashTyped(iso.invCen), nonzero: readyRows.length, readyRows } : null,
        ruCanonicalMask: iso.ruCanonicalMask ? {
          ...hashTyped(iso.ruCanonicalMask), nonzero: countNonZero(iso.ruCanonicalMask)
        } : null,
        canonicalRows: iso.canonicalRows ? hashTyped(iso.canonicalRows) : null,
        canonicalRowsMorphIsRuMorph: Boolean(iso.canonicalRows && iso.canonicalRowsMorph === ruMorph)
      };
    };
    const qKeys = [];
    queryCache.deleteWhere(k => { qKeys.push(k); return false; });
    return {
      qKeys, stats: queryCache.getStats(),
      ctx: entries(neuralLm.ctxCache), kv: entries(neuralLm.kvCache),
      scratch: neuralLm.scratch,
      morphology: entries(ruMorph._analysisCache), slots: entries(ruMorph._slotCache),
      rows: entries(ruMorph._semRowCache), semRowCacheEmb: refId(ruMorph._semRowCacheEmb),
      index: entries(searchIndex._ruNormIdxCache),
      semantic: entries(semanticEmbeddings._rowCache), domain: semanticEmbeddings._domainProfiles,
      prefix1ru: prefixMapSnapshot(neuralLm.ruByPrefix1),
      prefix2ru: prefixMapSnapshot(neuralLm.ruByPrefix2),
      prefix1en: prefixMapSnapshot(neuralLm.enByPrefix1),
      prefix2en: prefixMapSnapshot(neuralLm.enByPrefix2),
      ruIso: isoSnapshot(semanticEmbeddings._ruIso),
      enIso: isoSnapshot(semanticEmbeddings._enIso),
      semanticRowCacheRef: refId(semanticEmbeddings._rowCache),
      domainProfilesRef: refId(semanticEmbeddings._domainProfiles),
      ruMorphAnalysisRef: refId(ruMorph._analysisCache),
      ruMorphSlotRef: refId(ruMorph._slotCache),
      ruMorphSemRowRef: refId(ruMorph._semRowCache),
      indexNormRef: refId(searchIndex._ruNormIdxCache),
      ctxCacheRef: refId(neuralLm.ctxCache),
      kvCacheRef: refId(neuralLm.kvCache),
      scratchRef: refId(neuralLm.scratch)
    };
  })())`);
}

function assertSnapshotEqual(actual, expected, message) {
  if (actual === expected) return;
  let detail = '';
  try {
    const a = JSON.parse(actual);
    const b = JSON.parse(expected);
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    for (const key of keys) {
      const av = JSON.stringify(a[key]);
      const bv = JSON.stringify(b[key]);
      if (av !== bv) detail += `${key}: before=${av.slice(0, 260)} after=${bv.slice(0, 260)}; `;
    }
  } catch (_) {}
  assert.fail(message + (detail ? ' | ' + detail : ''));
}

async function main() {
  const w = createWorker({ enabled: true, learningEnabled: true, adaptiveAutocorrect: true });
  const ready = await w.send(opts, { type: 'T9_STATS', waitSymSpell: true });
  assert(ready.ok);
  const normal = sender(1, false);
  const private1 = sender(9, true);
  const private2 = sender(10, true);
  assert(ready.neuralVocabSize > 0 && ready.ruMorphNounCount > 0, 'test requires real neural/morphology resources');

  // E4 private isolation: fresh worker, normal «прог» then private contextual
  // «ко»+«сформировать» must not materialize or mutate ordinary lazy structures.
  const lazyW = createWorker({ enabled: true, learningEnabled: true, adaptiveAutocorrect: true });
  assert((await lazyW.send(opts, { type: 'T9_STATS', waitSymSpell: true })).ok);
  const lazyNormal = sender(21, false);
  const lazyPrivate = sender(22, true);
  const lazyPrivate2 = sender(23, true);
  assert(lazyW.eval('neuralLm.ruByPrefix1 === null && neuralLm.ruByPrefix2 === null && neuralLm.enByPrefix1 === null && neuralLm.enByPrefix2 === null && semanticEmbeddings._ruIso === null && semanticEmbeddings._enIso === null'));
  assert((await lazyW.send(lazyNormal, { type: 'T9_QUERY', prefix: 'прог', limit: 5 })).ok);
  const lazyAfterNormalProg = cacheSnapshot(lazyW);
  assert(lazyW.eval('neuralLm.ruByPrefix1 === null && neuralLm.ruByPrefix2 === null && neuralLm.enByPrefix1 === null && neuralLm.enByPrefix2 === null && semanticEmbeddings._ruIso === null && semanticEmbeddings._enIso === null'), 'normal prefix >2 without context leaves lazy structures untouched');
  assert((await lazyW.send(lazyPrivate, lazyQueries.ru2Positive)).ok);
  assertSnapshotEqual(cacheSnapshot(lazyW), lazyAfterNormalProg, 'curator regression: private ко+сформировать must not mutate ordinary lazy structures');
  assert(lazyW.eval('neuralLm.ruByPrefix2 === null && semanticEmbeddings._ruIso === null'), 'curator regression: ordinary prefix bucket/iso must remain null');
  assert.strictEqual(lazyW.eval('activeIncognitoOverrides'), null);
  const lazyMessages = Object.entries(lazyQueries).concat([['nextWord', lazyNext]]);
  for (const [name, msg] of Object.entries(lazyQueries)) {
    const result = await lazyW.send(lazyPrivate, msg);
    assert(result.ok, 'lazy private ' + name + ': ' + JSON.stringify(result));
    assertSnapshotEqual(cacheSnapshot(lazyW), lazyAfterNormalProg, 'lazy private ' + name + ': ordinary lazy structures changed');
    assert.strictEqual(lazyW.eval('activeIncognitoOverrides'), null);
  }
  assert((await lazyW.send(lazyPrivate, lazyNext)).ok);
  assertSnapshotEqual(cacheSnapshot(lazyW), lazyAfterNormalProg, 'lazy private nextWord: ordinary lazy structures changed');
  assert((await lazyW.send(lazyNormal, lazyQueries.ru2PositiveTopics)).ok);
  const lazyAfterNormalCtx = cacheSnapshot(lazyW);
  assert(lazyW.eval('neuralLm.ruByPrefix2 instanceof Map && neuralLm.ruByPrefix2.has("ко") && neuralLm.ruByPrefix2.get("ко").length > 0'), 'normal context built its own RU prefix bucket');
  assert(lazyW.eval('semanticEmbeddings._ruIso && semanticEmbeddings._ruIso.invCen && [...semanticEmbeddings._ruIso.invCen].some(v => v !== 0)'), 'normal context built its own iso readiness');
  assert((await lazyW.send(lazyNormal, lazyNext)).ok);
  const lazyAfterNext = cacheSnapshot(lazyW);
  assert(lazyAfterNext.includes('"ruIso":{'), 'normal next-word context keeps iso state');
  assert(lazyAfterNext.includes('"ruCanonicalMask":{'), 'normal next-word populated canonical mask readiness');
  assert(lazyAfterNext.includes('"canonicalRows":{'), 'normal next-word populated canonical rows cache');
  for (const [name, msg] of lazyMessages) {
    const result = await lazyW.send(lazyPrivate, msg);
    assert(result.ok, 'normal→private→normal ' + name + ': ' + JSON.stringify(result));
    assertSnapshotEqual(cacheSnapshot(lazyW), lazyAfterNext, 'normal→private→normal ' + name + ': ordinary lazy snapshot changed');
  }
  const lazyNormalAgain = await lazyW.send(lazyNormal, lazyQueries.ru2PositiveTopics);
  assert(lazyNormalAgain.ok, 'normal query after private requests still works');
  const stripStats = s => { const o = JSON.parse(s); delete o.stats; return JSON.stringify(o); };
  assert.strictEqual(stripStats(cacheSnapshot(lazyW)), stripStats(lazyAfterNext), 'normal request after private preserves ordinary lazy snapshot');
  const lazyAfterNormalAgain = cacheSnapshot(lazyW);
  lazyW.closeTab(22);
  assertSnapshotEqual(cacheSnapshot(lazyW), lazyAfterNormalAgain, 'closing private tab preserves ordinary lazy snapshot');
  assert.strictEqual(lazyW.eval('incognitoIgnoredByScope.size + incognitoSuppressedWordsByScope.size + incognitoSuppressedPairsByScope.size'), 0);
  assert((await lazyW.send(lazyPrivate2, lazyQueries.ru2Positive)).ok);
  assert.strictEqual(lazyW.eval('activeIncognitoOverrides'), null);
  assertSnapshotEqual(cacheSnapshot(lazyW), lazyAfterNormalAgain, 'second private tab preserves ordinary lazy snapshot');
  lazyW.eval('applyWordStoragePreference(false)');
  assert(lazyW.eval('bgStoreOriginalWords === false && neuralLm.ruByPrefix1 === null && neuralLm.ruByPrefix2 === null && neuralLm.enByPrefix1 === null && neuralLm.enByPrefix2 === null && semanticEmbeddings._ruIso === null && semanticEmbeddings._enIso === null && (semanticEmbeddings._rowCache === null || semanticEmbeddings._rowCache.size === 0) && semanticEmbeddings._domainProfiles === null && ruMorph._semRowCache.size === 0'), 'switching to aggregate-only clears query-dependent lazy structures');
  console.log('- E4 lazy structures isolated for private senders (prefixes/iso/canonical/close)');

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
    assertSnapshotEqual(cacheSnapshot(w), warm, msg.type + ': normal context state changed');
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
    if (neuralLm.ruByPrefix1 !== null || neuralLm.ruByPrefix2 !== null || neuralLm.enByPrefix1 !== null || neuralLm.enByPrefix2 !== null) throw new Error('prefix scratch not isolated');
    neuralLm.scratch.hLast.fill(12345);
    neuralLm.ruByPrefix2 = new Map([['ко', new Uint16Array([1])], ['цъ', null]]);
    neuralLm.enByPrefix1 = new Map([['qx', null]]);
    const scratchIso = semanticEmbeddings._ruIso;
    if (scratchIso) {
      scratchIso.invCen[0] = 123;
      scratchIso.ruCanonicalMask = new Int8Array(scratchIso.count);
      scratchIso.ruCanonicalMask[0] = 1;
      scratchIso.canonicalRows = new Int32Array([0, 1]);
      scratchIso.canonicalRowsMorph = ruMorph;
    } else {
      semanticEmbeddings._ruIso = { start: 0, count: 1, invRaw: new Float32Array(1), invCen: new Float32Array([123]), mean: new Float32Array(1), model: neuralLm };
    }
    ruMorph._analysisCache.set('exceptionprivatecanary', null);
    ruMorph._semRowCache.set('exceptionprivatecanary', 0);
    semanticEmbeddings._rowCache.set('exceptionprivatecanary', 0);
    searchIndex._ruNormIdxCache.set('exceptionprivatecanary', -1);
    throw new Error('synthetic private failure');
  })`), /synthetic private failure/);
  assertSnapshotEqual(cacheSnapshot(w), saved);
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
  const splitSnapshot = cacheSnapshot(split);
  for (const [name, msg] of Object.entries(lazyQueries)) {
    const result = await split.send(splitSender, msg);
    assert(result.ok, 'split ' + name + ': ' + JSON.stringify(result));
    assertSnapshotEqual(cacheSnapshot(split), splitSnapshot, 'split ' + name + ' changed ordinary lazy structures');
  }
  assert(split.eval('neuralLm.ruByPrefix1 === null && neuralLm.ruByPrefix2 === null && neuralLm.enByPrefix1 === null && neuralLm.enByPrefix2 === null'), 'split private worker keeps ordinary prefix maps null');
  assert(split.eval('semanticEmbeddings._ruIso === null && semanticEmbeddings._enIso === null'), 'split private worker keeps ordinary iso null');
  assert(!JSON.stringify(split.storageWrites).includes(mark));
  console.log('✓ split private worker without per-tab flag bypasses caches and lazy structures');

  const noStore = createWorker({ ...w.storage, ...require('./helpers/disclosure').accepted(false) }, w.sharedIdb);
  assert((await noStore.send(opts, { type: 'T9_STATS', waitSymSpell: true })).ok);
  assert(noStore.eval('neuralLm.ruByPrefix1 === null && neuralLm.ruByPrefix2 === null && neuralLm.enByPrefix1 === null && neuralLm.enByPrefix2 === null && semanticEmbeddings._ruIso === null && semanticEmbeddings._enIso === null'), 'no-store starts without ordinary lazy structures');
  assert.strictEqual((await noStore.send(normal, query)).cached, false);
  assert.strictEqual((await noStore.send(normal, query)).cached, false);
  const noStoreSnapshot = cacheSnapshot(noStore);
  assert((await noStore.send(normal, next)).ok);
  assertSnapshotEqual(cacheSnapshot(noStore), noStoreSnapshot, 'explicit no-store setting bypasses normal contextual caches');
  for (const [name, msg] of Object.entries(lazyQueries)) {
    const result = await noStore.send(normal, msg);
    assert(result.ok, 'no-store ' + name + ': ' + JSON.stringify(result));
    assertSnapshotEqual(cacheSnapshot(noStore), noStoreSnapshot, 'no-store ' + name + ' changed ordinary lazy structures');
  }
  assert((await noStore.send(normal, lazyNext)).ok);
  assertSnapshotEqual(cacheSnapshot(noStore), noStoreSnapshot, 'no-store next-word changed ordinary lazy structures');
  assert(noStore.eval('neuralLm.ruByPrefix1 === null && neuralLm.ruByPrefix2 === null && neuralLm.enByPrefix1 === null && neuralLm.enByPrefix2 === null && semanticEmbeddings._ruIso === null && semanticEmbeddings._enIso === null'), 'aggregate-only keeps ordinary lazy structures null');
  console.log('✓ no-original-words mode also bypasses lexical query context caches and lazy structures');
}
main().catch(err => { console.error(err); process.exitCode = 1; });
