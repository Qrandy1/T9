#!/usr/bin/env node
'use strict';

/**
 * Node-side contract checks for the experimental no-neural Firefox package.
 * It uses only the copied package under dist/firefox-no-neural and in-memory
 * mocks; no real browser profile or personal data is used.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const PKG = path.join(ROOT, 'dist', 'firefox-no-neural');
const NEURAL = 'neural_lm.bin.gz';

function listFiles(dir, prefix = '') {
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    const st = fs.lstatSync(p);
    if (st.isSymbolicLink()) throw new Error('symlink in package: ' + rel);
    if (st.isDirectory()) out.push(...listFiles(p, rel));
    else out.push(rel);
  }
  return out;
}

function checkPackage() {
  assert.ok(fs.existsSync(PKG), 'missing dist/firefox-no-neural; run build_firefox_no_neural.js');
  const files = listFiles(PKG);
  assert.strictEqual(files.filter((f) => path.posix.basename(f) === NEURAL).length, 0,
    'neural_lm.bin.gz must be physically absent');
  assert.ok(!files.includes('data/' + NEURAL));
  assert.ok(files.includes('data/ngrams.bin.gz'));
  assert.ok(files.includes('data/ru_dict.txt.gz'));
  assert.ok(files.includes('data/en_dict.txt.gz'));
  assert.ok(files.includes('data/ru_morph.bin.gz'));
  assert.ok(fs.existsSync(path.join(ROOT, 'data', NEURAL)),
    'source checkout must still retain the original neural file for comparison');
  const html = fs.readFileSync(path.join(PKG, 'options.html'), 'utf8');
  for (const id of ['opt-semantic-rerank', 'opt-neural-rerank', 'opt-ghost-compose', 'opt-site-style-adaptation']) {
    assert.ok(!html.includes(`id="${id}"`), `fallback options must not expose ${id}`);
  }
  assert.ok(html.includes('id="savant-neural-fallback-note"'));
  const js = fs.readFileSync(path.join(PKG, 'options.js'), 'utf8');
  assert.ok(js.includes("diagSemanticEl.textContent = 'исключена из сборки';"));
  assert.ok(js.includes("diagNeuralEl.textContent = 'исключён из сборки';"));
  const bg = fs.readFileSync(path.join(PKG, 'background.js'), 'utf8');
  assert.ok(bg.includes('savantNoNeuralLm'));
  return files;
}

function createMockIndexedDB(tracker) {
  const dbs = new Map();
  return {
    open(name) {
      const req = {result: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null};
      setTimeout(() => {
        let storeMap = dbs.get(name);
        const isNew = !storeMap;
        if (!storeMap) {
          storeMap = new Map();
          dbs.set(name, storeMap);
          tracker.stores.add(name);
        }
        // Simulate an upgrade from the full build: a neural cache entry exists,
        // but the fallback build must not even look it up.
        const db = {
          objectStoreNames: {contains: (s) => storeMap.has(s)},
          createObjectStore(s) {
            if (!storeMap.has(s)) storeMap.set(s, new Map());
          },
          transaction(storeName) {
            const map = storeMap.get(storeName) || new Map();
            // Simulate an upgrade from the full build: a neural cache entry
            // exists, but the fallback must not even look it up.
            if (storeName === 'snapshots' && !map.has('__seed_done__')) {
              map.set('__seed_done__', true);
              map.set('neural-lm:v200-1', {
                cacheKey: 'neural-lm:v200-1',
                schema: 'neural-lm-v200-1',
                buffer: new ArrayBuffer(1024),
                compressedBytes: 1024
              });
            }
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore() {
                return {
                  get(key) {
                    if (key === 'neural-lm:v200-1') tracker.neuralIdbReads += 1;
                    const gr = {result: undefined, onsuccess: null, onerror: null};
                    setTimeout(() => {
                      gr.result = map.get(key);
                      if (gr.onsuccess) gr.onsuccess();
                    }, 0);
                    return gr;
                  },
                  put(val) {
                    if (val && val.cacheKey === 'neural-lm:v200-1') tracker.neuralIdbWrites += 1;
                    map.set(val.cacheKey, val);
                    setTimeout(() => {
                      if (tx.oncomplete) tx.oncomplete();
                    }, 0);
                  },
                  clear() {
                    map.clear();
                    setTimeout(() => {
                      if (tx.oncomplete) tx.oncomplete();
                    }, 0);
                  }
                };
              }
            };
            return tx;
          },
          close() {}
        };
        req.result = db;
        if (isNew && req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      }, 0);
      return req;
    }
  };
}

async function createBgEnv() {
  const tracker = {
    neuralFetches: 0,
    allFetches: 0,
    neuralIdbReads: 0,
    neuralIdbWrites: 0,
    stores: new Set()
  };
  const listeners = [];
  const sharedIDB = createMockIndexedDB(tracker);
  const makeChrome = () => ({
    runtime: {
      lastError: null,
      getURL: (rel) => rel === '' ? 'moz-extension://savant-test/' : path.join(PKG, rel),
      onMessage: {addListener: (fn) => listeners.push(fn)},
      onInstalled: {addListener() {}},
      sendMessage(msg, cb, senderOverride) {
        return new Promise((resolve) => {
          let settled = false;
          const finish = (resp) => {
            if (settled) return;
            settled = true;
            const out = resp === undefined ? undefined : JSON.parse(JSON.stringify(resp));
            if (typeof cb === 'function') cb(out);
            resolve(out);
          };
          for (const fn of listeners) fn(msg, senderOverride || {}, finish);
        });
      }
    },
    storage: {
      local: {
        get(defaults, cb) {
          const out = typeof defaults === 'object' && defaults !== null && !Array.isArray(defaults)
            ? JSON.parse(JSON.stringify(defaults)) : {};
          if (cb) cb(out);
          return Promise.resolve(out);
        },
        set(items, cb) {
          if (cb) cb();
          return Promise.resolve();
        }
      },
      onChanged: {addListener() {}}
    }
  });
  const consoleErrors = [];
  const fakeConsole = {
    log() {}, warn() {},
    error(...args) { consoleErrors.push(args.map(String).join(' ')); }
  };
  const bgObj = {
    console: fakeConsole, setTimeout, clearTimeout, performance: globalThis.performance, URL,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    indexedDB: sharedIDB,
    chrome: makeChrome(),
    fetch(p) {
      const s = String(p);
      tracker.allFetches += 1;
      if (s.endsWith(NEURAL)) {
        tracker.neuralFetches += 1;
        return Promise.resolve({ok: false, status: 404});
      }
      if (!fs.existsSync(s)) return Promise.resolve({ok: false, status: 404});
      const buf = fs.readFileSync(s);
      return Promise.resolve({
        ok: true,
        status: 200,
        body: new Blob([buf]).stream(),
        arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
        text: () => Promise.resolve(buf.toString('utf8')),
        json: () => Promise.resolve(JSON.parse(buf.toString('utf8')))
      });
    },
    importScripts(...files) {
      for (const f of files) {
        vm.runInContext(fs.readFileSync(path.join(PKG, f), 'utf8'), bgCtx, {filename: f});
      }
    }
  };
  bgObj.globalThis = bgObj;
  bgObj.self = bgObj;
  const bgCtx = vm.createContext(bgObj);
  vm.runInContext(fs.readFileSync(path.join(PKG, 'background.js'), 'utf8'), bgCtx, {filename: 'background.js'});
  const clientChrome = makeChrome();
  return {
    send: (msg, sender) => clientChrome.runtime.sendMessage(msg, undefined, sender),
    tracker,
    consoleErrors
  };
}

async function main() {
  const files = checkPackage();
  const {send, tracker, consoleErrors} = await createBgEnv();
  const admin = {url: 'moz-extension://savant-test/options.html', tab: {}};
  const stats = await send({type: 'T9_STATS', waitSymSpell: false}, admin);
  assert.strictEqual(stats.ok, true);
  assert.strictEqual(stats.neuralVocabSize, 0);
  assert.strictEqual(stats.semanticVectorsCount, 0);
  assert.strictEqual(stats.neuralBytes, 0);
  assert.strictEqual(stats.semanticSource, '');
  assert.ok(stats.ngramsBytes > 0, 'binary N-grams must still load');
  assert.ok(stats.ruMorphNounCount > 0, 'RU morphology must still load');
  assert.ok(stats.totalWords > 500000, 'dictionaries must still load');

  const query = await send({type: 'T9_QUERY', prefix: 'прив', prevWord: 'сказал', limit: 5});
  assert.strictEqual(query.ok, true);
  assert.ok(query.suggestions.includes('привет'), 'normal prefix suggestions must work');
  assert.ok(!query.suggestionSources.includes('neural'), 'no neural source may be reported');
  assert.ok(!query.composePhrase, 'neural two-word Ghost Compose must be absent');

  const ac = await send({type: 'T9_AUTOCORRECT', word: 'првиет'});
  assert.strictEqual(ac.ok, true);
  assert.strictEqual(ac.autocorrect, 'привет', 'autocorrect must work without neural model');

  const next = await send({
    type: 'T9_NEXT_WORD', prevWord: 'доброе', prev2Word: '', topicWords: [],
    limit: 5, semanticRerank: true, neuralRerank: true, ghostCompose: true,
    leftContext: ['доброе']
  });
  assert.strictEqual(next.ok, true);
  assert.ok(next.suggestions.includes('утро'), 'next-word N-grams must work without neural model');
  assert.ok(!next.composePhrase, 'neural next-word Ghost Compose must be absent');

  assert.strictEqual(tracker.neuralFetches, 0, 'must not fetch missing neural_lm.bin.gz');
  assert.strictEqual(tracker.neuralIdbReads, 0, 'must not read cached neural weights from IndexedDB');
  assert.strictEqual(tracker.neuralIdbWrites, 0, 'must not write neural weights to IndexedDB');
  assert.deepStrictEqual(consoleErrors, [], 'no background console errors expected');

  console.log(JSON.stringify({
    status: 'fallback-profile-contract-ok',
    package: 'dist/firefox-no-neural',
    fileCount: files.length,
    neuralPresent: false,
    neuralFetches: tracker.neuralFetches,
    neuralIdbReads: tracker.neuralIdbReads,
    neuralIdbWrites: tracker.neuralIdbWrites,
    stats: {
      totalWords: stats.totalWords,
      ngramsBytes: stats.ngramsBytes,
      ruMorphNounCount: stats.ruMorphNounCount,
      neuralVocabSize: stats.neuralVocabSize,
      semanticVectorsCount: stats.semanticVectorsCount
    },
    queryTop: query.suggestions.slice(0, 5),
    autocorrect: ac.autocorrect,
    nextTop: next.suggestions.slice(0, 5),
    consoleErrors
  }, null, 2));
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exitCode = 1;
});
