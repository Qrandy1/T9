'use strict';

const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI, asAdminChrome } = require('./helpers/mock_sender');
const vm = require('vm');
const zlib = require('zlib');
const assert = require('assert');
const { createRuntimeHarness } = require('./helpers/mock_env');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const sources = {};
for (const f of ['languages.js', 'settings.js', 'engine.js', 'emoji.js', 'background.js', 'content.js']) {
  sources[f] = fs.readFileSync(path.join(ROOT, f), 'utf8');
}

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function createMockIndexedDB() {
  const dbs = new Map();
  return {
    open(name) {
      const req = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      setTimeout(() => {
        let storeMap = dbs.get(name);
        const isNew = !storeMap;
        if (!storeMap) {
          storeMap = new Map();
          dbs.set(name, storeMap);
        }
        const db = {
          objectStoreNames: { contains: (s) => storeMap.has(s) },
          createObjectStore(s) {
            if (!storeMap.has(s)) storeMap.set(s, new Map());
          },
          transaction(s) {
            const tx = {
              oncomplete: null,
              onerror: null,
              objectStore() {
                const map = storeMap.get(s) || new Map();
                return {
                  get(key) {
                    const gr = { result: undefined, onsuccess: null, onerror: null };
                    setTimeout(() => {
                      gr.result = map.get(key);
                      if (gr.onsuccess) gr.onsuccess();
                    }, 0);
                    return gr;
                  },
                  put(val) {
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

function createBgEnv(sharedStorage, sharedIDB, fetchCounter, customFetchOverride) {
  if (!sharedStorage.privacyDisclosureDecision) Object.assign(sharedStorage, require('./helpers/disclosure').accepted());
  const storageListeners = [];
  const bgMessageListeners = [];

  const makeChrome = (isBg) => ({
    runtime: {
      lastError: null,
      getURL: (r) => r === '' ? EXTENSION_BASE : path.join(ROOT, r),
      onMessage: { addListener: (fn) => { if (isBg) bgMessageListeners.push(fn); } },
      onInstalled: { addListener() {} },
      sendMessage(msg, cb, senderOverride) {
        msg = require('./helpers/disclosure').editorMessage(sharedStorage, msg);
        return new Promise((resolve) => {
          let settled = false;
          const finish = (resp) => {
            if (settled) return;
            settled = true;
            const out = clone(resp);
            if (typeof cb === 'function') cb(out);
            resolve(out);
          };
          for (const fn of bgMessageListeners) fn(msg, senderOverride || {}, finish);
        });
      }
    },
    storage: {
      local: {
        get(keys, cb) {
          const out = {};
          if (keys == null) {
            for (const k of Object.keys(sharedStorage)) out[k] = clone(sharedStorage[k]);
          } else if (typeof keys === 'object' && !Array.isArray(keys)) {
            for (const k of Object.keys(keys)) out[k] = k in sharedStorage ? clone(sharedStorage[k]) : clone(keys[k]);
          }
          if (typeof cb === 'function') cb(out);
          return Promise.resolve(out);
        },
        set(items, cb) {
          const changes = {};
          for (const k of Object.keys(items)) {
            changes[k] = { oldValue: clone(sharedStorage[k]), newValue: clone(items[k]) };
            sharedStorage[k] = clone(items[k]);
          }
          for (const fn of [...storageListeners]) fn(clone(changes), 'local');
          if (typeof cb === 'function') cb();
          return Promise.resolve();
        }
      },
      onChanged: { addListener: (fn) => storageListeners.push(fn) }
    }
  });

  const bgObj = {
    console, setTimeout, clearTimeout, performance: globalThis.performance, URL,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    indexedDB: sharedIDB,
    chrome: makeChrome(true),
    fetch(p) {
      fetchCounter.count += 1;
      if (String(p).endsWith('.gz')) fetchCounter.gzCount += 1;
      if (typeof customFetchOverride === 'function') {
        const custom = customFetchOverride(p);
        if (custom) return custom;
      }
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
      for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), bgCtx, { filename: f });
    }
  };
  bgObj.globalThis = bgObj;
  bgObj.self = bgObj;
  const bgCtx = vm.createContext(bgObj);
  vm.runInContext(sources['background.js'], bgCtx, { filename: 'background.js' });
  return { clientChrome: makeChrome(false), bgCtx };
}

async function runTests() {
  // 1. Verify unified semantic layer over data/neural_lm.bin.gz (retired duplicate data/embeddings.bin.gz)
  const legacyEmbPath = path.join(ROOT, 'data', 'embeddings.bin.gz');
  assert(!fs.existsSync(legacyEmbPath), 'Retired duplicate data/embeddings.bin.gz must not exist');
  const nlGzPath = path.join(ROOT, 'data', 'neural_lm.bin.gz');
  assert(fs.existsSync(nlGzPath), 'data/neural_lm.bin.gz must exist');
  const rawBuf = zlib.gunzipSync(fs.readFileSync(nlGzPath));
  assert.strictEqual(rawBuf.slice(0, 4).toString('ascii'), 'T9NL', 'Header magic must be T9NL');

  const dv = new DataView(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
  const dim = dv.getUint16(6, true);
  const ruCount = dv.getInt32(24, true);
  const enCount = dv.getInt32(28, true);

  assert(dim >= 32 && dim <= 512, `Dynamic neural dim must be in [32, 512], got ${dim}`);
  assert(ruCount >= 30000, `Expected >= 30,000 RU vectors in neural_lm, got ${ruCount}`);
  assert(enCount >= 15000, `Expected >= 15,000 EN vectors in neural_lm, got ${enCount}`);
  assert(!/\bUint32Array\b/.test(sources['engine.js']) && !/\bUint32Array\b/.test(sources['background.js']), 'No Uint32Array allowed in runtime');
  console.log(`✓ Unified neural_lm thematic space verified (no duplicate embeddings.bin.gz, RU=${ruCount}, EN=${enCount}, dynamic dim=${dim})`);

  // 2. Unit tests for buildSemanticContextVector & computeSemanticBoost
  const engineCtx = vm.createContext({
    console, Date, Math, Map, Set, RegExp, Array, Object, JSON, Number, String, Boolean, Error,
    Float64Array, Float32Array, Int32Array, Int8Array, Uint8Array, performance: globalThis.performance
  });
  engineCtx.globalThis = engineCtx;
  engineCtx.self = engineCtx;
  vm.runInContext(sources['languages.js'], engineCtx, { filename: 'languages.js' });
  vm.runInContext(sources['engine.js'], engineCtx, { filename: 'engine.js' });
  const ENGINE = engineCtx.T9_ENGINE;

  const syntheticDim = 32;
  const makeUnitInt8 = (primaryIdx, secondaryIdx = -1, secWeight = 0) => {
    const arr = new Float64Array(syntheticDim);
    arr[primaryIdx] = 1.0;
    if (secondaryIdx >= 0) arr[secondaryIdx] = secWeight;
    const norm = Math.hypot(...arr);
    const out = new Int8Array(syntheticDim);
    for (let i = 0; i < syntheticDim; i += 1) {
      out[i] = Math.round((arr[i] / norm) * 127);
    }
    return out;
  };

  const ruMap = new Map([
    ['ноутбук', 0],
    ['батарея', 1],
    ['самолет', 2],
    ['шум', 3],
    ['ортогональ', 4]
  ]);
  const enMap = new Map([
    ['server', 5],
    ['database', 6]
  ]);
  const synVecs = new Int8Array(7 * syntheticDim);
  synVecs.set(makeUnitInt8(0), 0 * syntheticDim); // ноутбук
  synVecs.set(makeUnitInt8(0, 1, 0.2), 1 * syntheticDim); // батарея (cos ~0.98 with ноутбук)
  synVecs.set(makeUnitInt8(2), 2 * syntheticDim); // самолет (orthog)
  synVecs.set(makeUnitInt8(0, 3, 4.9), 3 * syntheticDim); // шум (cos ~0.20 <= 0.22)
  synVecs.set(makeUnitInt8(4), 4 * syntheticDim); // ортогональ
  synVecs.set(makeUnitInt8(0), 5 * syntheticDim); // server (EN space, same coords as RU idx 0, must NOT leak to RU)
  synVecs.set(makeUnitInt8(0), 6 * syntheticDim); // database (EN space)

  const synEmb = { version: 1, dim: syntheticDim, ruCount: 5, enCount: 2, totalCount: 7, ruIndexMap: ruMap, enIndexMap: enMap, vectors: synVecs };

  assert.strictEqual(ENGINE.buildSemanticContextVector(['ноутбук'], '', '', null, 'ru'), null, 'Null embeddings must return null');
  assert.strictEqual(ENGINE.buildSemanticContextVector(['oovword'], '', '', synEmb, 'ru'), null, 'All-OOV context must return null');
  assert.strictEqual(ENGINE.computeSemanticBoost(null, 'батарея', synEmb, 'ru'), 1, 'Null ctxVec must return 1');

  const ruCtx = ENGINE.buildSemanticContextVector(['ноутбук'], '', '', synEmb, 'ru');
  assert(ruCtx instanceof engineCtx.Float32Array && ruCtx.length === syntheticDim, 'Context vector must be Float32Array(32)');

  // Separate RU/EN spaces
  assert.strictEqual(ENGINE.computeSemanticBoost(ruCtx, 'server', synEmb, 'ru'), 1, 'EN word in RU space must return 1');
  const enCtxFromRuWords = ENGINE.buildSemanticContextVector(['ноутбук'], '', '', synEmb, 'en');
  assert.strictEqual(enCtxFromRuWords, null, 'RU words must not match EN embedding space');
  const enCtx = ENGINE.buildSemanticContextVector(['server'], '', '', synEmb, 'en');
  assert(ENGINE.computeSemanticBoost(enCtx, 'database', synEmb, 'en') > 1.8, 'EN context must boost EN candidate in EN space');
  assert.strictEqual(ENGINE.computeSemanticBoost(enCtx, 'ноутбук', synEmb, 'en'), 1, 'RU word in EN space must return 1');

  // Threshold <= 0.22 -> 1.0 & hard cap <= 1.9
  assert.strictEqual(ENGINE.computeSemanticBoost(ruCtx, 'шум', synEmb, 'ru'), 1, 'cosSim <= 0.22 must yield 1.0');
  assert.strictEqual(ENGINE.computeSemanticBoost(ruCtx, 'ортогональ', synEmb, 'ru'), 1, 'Orthogonal vector must yield 1.0');
  const selfBoost = ENGINE.computeSemanticBoost(ruCtx, 'ноутбук', synEmb, 'ru');
  assert(selfBoost > 1.8 && selfBoost <= 1.9, `Self-similarity boost must be capped <= 1.9, got ${selfBoost}`);
  const nearBoost = ENGINE.computeSemanticBoost(ruCtx, 'батарея', synEmb, 'ru');
  assert(nearBoost > 1.5 && nearBoost <= 1.9, `High similarity boost must be in (1.5, 1.9], got ${nearBoost}`);

  // ё/е folding in RU embedding lookup
  const planeCtx = ENGINE.buildSemanticContextVector(['самолёт'], '', '', synEmb, 'ru');
  assert(planeCtx !== null, 'RU ё->е fallback must match самолет in ruIndexMap');
  assert(ENGINE.computeSemanticBoost(planeCtx, 'самолёт', synEmb, 'ru') > 1.8, 'computeSemanticBoost must support ё->е');

  // Proximity weighting: closer word dominates distant word
  const proxClose = ENGINE.buildSemanticContextVector(['ноутбук', 'ортогональ'], '', '', synEmb, 'ru');
  const proxFar = ENGINE.buildSemanticContextVector(['ортогональ', 'ноутбук'], '', '', synEmb, 'ru');
  assert(
    ENGINE.computeSemanticBoost(proxClose, 'батарея', synEmb, 'ru') >
    ENGINE.computeSemanticBoost(proxFar, 'батарея', synEmb, 'ru'),
    'Closer topicWord (index 0) must receive higher weight than distant topicWord (index 1)'
  );
  console.log('✓ Unit tests for buildSemanticContextVector & computeSemanticBoost passed');

  // 2b. Unit tests for getEnGrammarMultiplier (a/an, exceptions, infinitive/modals, determiners)
  assert(ENGINE.getEnGrammarMultiplier('', 'a', 'book') > 1, 'a + consonant must be > 1');
  assert(ENGINE.getEnGrammarMultiplier('', 'a', 'apple') < 0.5, 'a + vowel must be penalized');
  assert(ENGINE.getEnGrammarMultiplier('', 'an', 'apple') > 1, 'an + vowel must be boosted');
  assert(ENGINE.getEnGrammarMultiplier('', 'an', 'book') < 0.5, 'an + consonant must be penalized');
  assert(ENGINE.getEnGrammarMultiplier('', 'an', 'hour') > 1, 'an + silent-h hour must be boosted');
  assert(ENGINE.getEnGrammarMultiplier('', 'an', 'honest') > 1, 'an + silent-h honest must be boosted');
  assert(ENGINE.getEnGrammarMultiplier('', 'a', 'hour') < 0.5, 'a + silent-h hour must be penalized');
  assert(ENGINE.getEnGrammarMultiplier('', 'a', 'user') > 1, 'a + /ju/ user must be > 1');
  assert(ENGINE.getEnGrammarMultiplier('', 'a', 'university') > 1, 'a + /ju/ university must be > 1');
  assert(ENGINE.getEnGrammarMultiplier('', 'a', 'unit') > 1, 'a + /ju/ unit must be > 1');
  assert(ENGINE.getEnGrammarMultiplier('', 'a', 'one') > 1, 'a + /w/ one must be > 1');
  assert(ENGINE.getEnGrammarMultiplier('', 'an', 'user') < 0.5, 'an + /ju/ user must be penalized');
  assert(ENGINE.getEnGrammarMultiplier('', 'an', 'university') < 0.5, 'an + /ju/ university must be penalized');
  assert(ENGINE.getEnGrammarMultiplier('want', 'to', 'deploy') > 1.2, 'to + base verb must be boosted');
  assert(ENGINE.getEnGrammarMultiplier('we', 'should', 'fix') > 1.2, 'should + base verb must be boosted');
  assert(ENGINE.getEnGrammarMultiplier('we', 'can', 'check') > 1.2, 'can + base verb must be boosted');
  assert(ENGINE.getEnGrammarMultiplier('it', 'will', 'work') > 1.2, 'will + base verb must be boosted');
  assert(ENGINE.getEnGrammarMultiplier('', 'should', 'was') < 0.5, 'should + finite past must be penalized');
  assert(ENGINE.getEnGrammarMultiplier('', 'the', "don't") < 0.3, 'the + contraction must be penalized');
  assert(ENGINE.getEnGrammarMultiplier('', 'the', 'were') < 0.3, 'the + finite verb must be penalized');
  assert(ENGINE.getEnGrammarMultiplier('', 'my', 'did') < 0.3, 'my + did must be penalized');
  assert.strictEqual(ENGINE.getEnGrammarMultiplier('', 'the', 'server'), 1, 'the + noun stays neutral 1');
  assert.strictEqual(ENGINE.getEnGrammarMultiplier('', 'my', 'laptop'), 1, 'my + noun stays neutral 1');
  assert(ENGINE.getEnGrammarMultiplier('', 'a', 'meetings') < 0.6, 'a + plural noun must be penalized');
  assert(ENGINE.getEnGrammarMultiplier('', 'a', 'meeting') > 1, 'a + singular noun stays boosted');
  console.log('✓ Unit tests for getEnGrammarMultiplier passed');

  // 3. IndexedDB cold-start caching + real runtime boot
  const sharedStorage = {
    learningEnabled: true,
    yoMode: 'force',
    suggestMinChars: 1,
    nextWordPrediction: true,
    autocorrectTypos: true,
    autocorrectAggressiveness: 'normal'
  };
  const sharedIDB = createMockIndexedDB();
  const fetch1 = { count: 0, gzCount: 0 };

  const bg1 = createBgEnv(sharedStorage, sharedIDB, fetch1);
  const st1 = await bg1.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  assert.strictEqual(st1.ok, true);
  assert.strictEqual(st1.semanticDim, dim);
  assert.strictEqual(st1.semanticDim, st1.neuralDim);
  assert.strictEqual(st1.semanticSource, 'neural_lm');
  assert.strictEqual(st1.semanticBytes, 0, 'Unified semantic layer must not double-count neural_lm bytes');
  assert.strictEqual(st1.semanticVectorsCount, ruCount + enCount);
  assert.strictEqual(st1.semanticRuVectors, ruCount);
  assert.strictEqual(st1.semanticEnVectors, enCount);
  assert.strictEqual(st1.semanticLoadedFromCache, false);

  await new Promise((r) => setTimeout(r, 120));
  assert.strictEqual(fetch1.gzCount, 5, 'Cold boot must fetch 5 .gz files (no separate embeddings.bin.gz)');

  // Boot #2 from IndexedDB
  const fetch2 = { count: 0, gzCount: 0 };
  const bg2 = createBgEnv(sharedStorage, sharedIDB, fetch2);
  const st2 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  assert.strictEqual(st2.ok, true);
  assert.strictEqual(fetch2.gzCount, 0, 'Warm IDB wake-up must fetch 0 .gz files');
  assert.strictEqual(st2.semanticLoadedFromCache, true, 'Embeddings must restore from IndexedDB cache');
  assert.strictEqual(st2.semanticVectorsCount, st1.semanticVectorsCount);
  console.log(`✓ IndexedDB cold-start cache verified (${st2.semanticVectorsCount} vectors, 0 .gz fetches)`);

  // 4b. RU & EN morphological fallback & lemma canonicalization on unified neural_lm semantic view
  const realEmb = vm.runInContext('semanticEmbeddings', bg2.bgCtx);
  const realMorph = vm.runInContext('ruMorph', bg2.bgCtx);
  const realEng = vm.runInContext('ENGINE', bg2.bgCtx);
  assert.strictEqual(realEmb.isNeuralView, true, 'semanticEmbeddings must be a zero-copy view over neuralLm');
  assert.strictEqual(realEmb.vectors, vm.runInContext('neuralLm.embQ', bg2.bgCtx), 'Must share neuralLm.embQ without duplicating matrix');

  const ruLaptopInflectedCtx = realEng.buildSemanticContextVector(
    ['ноутбуком', 'клавиатурой', 'батарею'],
    '',
    'аккумулятором',
    realEmb,
    'ru',
    realMorph
  );
  assert(ruLaptopInflectedCtx !== null, 'RU oblique forms must resolve via morphological fallback');
  assert(
    realEng.computeSemanticBoost(ruLaptopInflectedCtx, 'аккумулятором', realEmb, 'ru', realMorph) > 1.3,
    'RU oblique candidate "аккумулятором" must resolve and receive boost'
  );
  assert(
    realEng.computeSemanticBoost(ruLaptopInflectedCtx, 'клавиатурой', realEmb, 'ru', realMorph) > 1.2,
    'RU oblique candidate "клавиатурой" must resolve and receive boost'
  );

  const ruServerInflectedCtx = realEng.buildSemanticContextVector(
    ['серверах', 'программой'],
    '',
    'сервером',
    realEmb,
    'ru',
    realMorph
  );
  assert(ruServerInflectedCtx !== null, 'RU server oblique forms must resolve');
  assert(
    realEng.computeSemanticBoost(ruServerInflectedCtx, 'программой', realEmb, 'ru', realMorph) > 1.3,
    'RU oblique candidate "программой" must match server context'
  );

  const ruKitchenInflectedCtx = realEng.buildSemanticContextVector(
    ['завтраком', 'чашкой', 'тарелкой'],
    '',
    '',
    realEmb,
    'ru',
    realMorph
  );
  assert(ruKitchenInflectedCtx !== null, 'RU kitchen oblique forms must resolve');
  assert(
    realEng.computeSemanticBoost(ruKitchenInflectedCtx, 'тарелкой', realEmb, 'ru', realMorph) > 1.3,
    'RU oblique candidate "тарелкой" must match kitchen context'
  );

  const enInflectedCtx = realEng.buildSemanticContextVector(
    ['servers', 'databases', 'deploying'],
    '',
    '',
    realEmb,
    'en'
  );
  assert(enInflectedCtx !== null, 'EN inflected forms must resolve via morphological fallback');
  assert(
    realEng.computeSemanticBoost(enInflectedCtx, 'databases', realEmb, 'en') > 1.4,
    'EN plural candidate "databases" must resolve and boost'
  );
  assert(
    realEng.computeSemanticBoost(enInflectedCtx, 'deploying', realEmb, 'en') > 1.3,
    'EN -ing candidate "deploying" must resolve and boost'
  );
  const enLaptopInflectedCtx = realEng.buildSemanticContextVector(['laptops', 'chargers'], '', '', realEmb, 'en');
  assert(enLaptopInflectedCtx !== null, 'EN laptops/chargers must resolve');
  assert(
    realEng.computeSemanticBoost(enLaptopInflectedCtx, 'chargers', realEmb, 'en') > 1.4,
    'EN plural candidate "chargers" must resolve and boost'
  );
  console.log('✓ RU/EN morphological fallback in lookupSemanticVectorRow verified');

  // 4. Performance micro-benchmark (< 0.1 ms per semantic scoring)
  const tPerfStart = performance.now();
  let sumBoost = 0;
  for (let i = 0; i < 1000; i += 1) {
    const cv = realEng.buildSemanticContextVector(
      ['ноутбук', 'экран', 'клавиатура', 'кабель', 'зарядка', 'программа'],
      'быстро',
      'садится',
      realEmb,
      'ru'
    );
    sumBoost += realEng.computeSemanticBoost(cv, 'аккумулятор', realEmb, 'ru');
    sumBoost += realEng.computeSemanticBoost(cv, 'солнце', realEmb, 'ru');
    const scList = realEng.findSemanticPrefixCandidates(cv, 'ак', realEmb, 'ru', 4);
    sumBoost += scList.length;
    sumBoost += realEng.computePhraseSemanticBoost(cv, 'разрядился аккумулятор', realEmb, 'ru');
  }
  const avgSemanticMs = (performance.now() - tPerfStart) / 1000;
  const maxSemanticMs = process.env.T9_TEST_PARALLEL === '1' ? 1.5 : 0.35;
  assert(sumBoost > 0);
  assert(avgSemanticMs < maxSemanticMs, `Expected semantic rerank avg < ${maxSemanticMs} ms, got ${avgSemanticMs.toFixed(4)} ms`);
  console.log(`✓ Unified dim=${realEmb.dim} semantic rerank + prefix-bucket latency: ${avgSemanticMs.toFixed(4)} ms/query (< ${maxSemanticMs} ms target)`);

  // 4c. Unit & E2E tests for short-prefix semantic injection & topic-aware phrase completions
  const laptopSemVec = realEng.buildSemanticContextVector(['ноутбук', 'экран', 'разрядился'], 'быстро', 'садится', realEmb, 'ru');
  const akCands = realEng.findSemanticPrefixCandidates(laptopSemVec, 'ак', realEmb, 'ru', 4);
  assert(akCands.some((c) => c.word === 'аккумулятор'), `findSemanticPrefixCandidates("ак") must surface "аккумулятор", got ${JSON.stringify(akCands)}`);
  assert.strictEqual(realEng.findSemanticPrefixCandidates(laptopSemVec, 'акк', realEmb, 'ru', 4).length, 0, 'Only 1-2 char prefixes allowed');

  const qShortAkOff = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'ак',
    prevWord: 'садится',
    topicWords: ['ноутбук', 'экран', 'разрядился'],
    semanticRerank: false,
    limit: 5
  });
  const qShortAkOn = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'ак',
    prevWord: 'садится',
    topicWords: ['ноутбук', 'экран', 'разрядился'],
    semanticRerank: true,
    limit: 5
  });
  assert(!qShortAkOff.suggestions.includes('аккумулятор'), `Expected "аккумулятор" absent without semantic injection, got ${JSON.stringify(qShortAkOff.suggestions)}`);
  assert(qShortAkOn.suggestions.slice(0, 3).includes('аккумулятор'), `Short-prefix semantic injection must surface "аккумулятор" in Top-3, got ${JSON.stringify(qShortAkOn.suggestions)}`);

  const qShortDaOn = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'da',
    prevWord: 'new',
    topicWords: ['server', 'deploy', 'cloud', 'software'],
    semanticRerank: true,
    limit: 5
  });
  assert(
    qShortDaOn.suggestions.includes('data') || qShortDaOn.suggestions.includes('database'),
    `EN short-prefix semantic injection on "da" must surface data/database, got ${JSON.stringify(qShortDaOn.suggestions)}`
  );

  // Topic-aware phrase completions ("в ко..." -> "конце недели" vs "конце концов")
  const phraseDeadline = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'ко',
    prevWord: 'в',
    topicWords: ['неделя', 'месяц', 'понедельник', 'пятница'],
    semanticRerank: true,
    limit: 5
  });
  const phraseArgument = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'ко',
    prevWord: 'в',
    topicWords: ['спор', 'итог', 'история', 'разговор'],
    semanticRerank: true,
    limit: 5
  });
  assert.strictEqual(phraseDeadline.suggestions[0], 'конце недели', `Schedule context must rank "конце недели" #1, got ${JSON.stringify(phraseDeadline.suggestions)}`);
  assert.strictEqual(phraseArgument.suggestions[0], 'конце концов', `Argument context must keep "конце концов" #1, got ${JSON.stringify(phraseArgument.suggestions)}`);

  // Curated EN phrase completions & no phrase-steal on single-word Top-1 queries
  const enPhraseAs = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'so',
    prevWord: 'as',
    topicWords: ['today', 'please'],
    limit: 5
  });
  assert(enPhraseAs.suggestions.includes('soon as possible'), `Expected "soon as possible" for "as + so", got ${JSON.stringify(enPhraseAs.suggestions)}`);

  const enPhraseByThe = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'w',
    prev2Word: 'by',
    prevWord: 'the',
    topicWords: ['hello', 'question'],
    limit: 5
  });
  assert(enPhraseByThe.suggestions.includes('way'), `Expected "way" for "by the + w", got ${JSON.stringify(enPhraseByThe.suggestions)}`);

  const enPhraseLooking = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'fo',
    prevWord: 'looking',
    topicWords: ['meeting', 'tomorrow'],
    limit: 5
  });
  assert(enPhraseLooking.suggestions.includes('forward to'), `Expected "forward to" for "looking + fo", got ${JSON.stringify(enPhraseLooking.suggestions)}`);

  const qReviewCo = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'co',
    prev2Word: 'review',
    prevWord: 'the',
    topicWords: ['software', 'server', 'function', 'bug'],
    semanticRerank: true,
    limit: 5
  });
  assert.strictEqual(qReviewCo.suggestions[0], 'code', `Expected "code" #1 without phrase-steal on "review the co", got ${JSON.stringify(qReviewCo.suggestions)}`);

  const qCleanKi = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'ki',
    prev2Word: 'clean',
    prevWord: 'the',
    topicWords: ['coffee', 'breakfast', 'cooking', 'dinner'],
    semanticRerank: true,
    limit: 5
  });
  assert.strictEqual(qCleanKi.suggestions[0], 'kitchen', `Expected "kitchen" #1 without phrase-steal on "clean the ki", got ${JSON.stringify(qCleanKi.suggestions)}`);
  console.log('✓ Short-prefix semantic injection & topic-aware phrase completions verified');

  // 5. E2E Semantic Reranking via T9_QUERY and T9_NEXT_WORD
  // 5a. RU travel: "новый би..." without topic prefers "бизнес", with airport/flight/luggage/hotel lifts "билет" to #1
  const qTravelNo = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'би',
    prevWord: 'новый',
    topicWords: [],
    limit: 5
  });
  const qTravelYes = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'би',
    prevWord: 'новый',
    topicWords: ['аэропорт', 'рейс', 'чемодан', 'отель'],
    limit: 5
  });
  assert.strictEqual(qTravelNo.suggestions[0], 'бизнес');
  assert.strictEqual(qTravelYes.suggestions[0], 'билет', `Travel context should rank "билет" #1, got ${JSON.stringify(qTravelYes.suggestions)}`);

  // 5b. RU IT/programming: "написать прог..." with server/code/bug/database keeps ACC "программу" #1 and promotes "программе"
  const qItNo = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'прог',
    prevWord: 'написать',
    topicWords: [],
    limit: 6
  });
  const qItYes = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'прог',
    prevWord: 'написать',
    topicWords: ['сервер', 'код', 'ошибка', 'база'],
    limit: 6
  });
  assert.strictEqual(qItYes.suggestions[0], 'программу', `IT context should keep ACC "программу" #1, got ${JSON.stringify(qItYes.suggestions)}`);
  assert(
    qItYes.suggestions.indexOf('программе') !== -1 &&
    qItYes.suggestions.indexOf('программе') < qItNo.suggestions.indexOf('программе'),
    `IT context should promote "программе": ${JSON.stringify(qItYes.suggestions)} vs ${JSON.stringify(qItNo.suggestions)}`
  );

  // 5c. RU food/coffee: T9_NEXT_WORD after "хороший" with coffee/breakfast/kitchen/cup lifts food/drink word ("чай"/"ресторан"/"кофе") to #1
  const nwFood = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prevWord: 'хороший',
    topicWords: ['кофе', 'завтрак', 'кухня', 'чашка'],
    limit: 6
  });
  assert(
    ['чай', 'ресторан', 'кофе', 'завтрак'].includes(nwFood.suggestions[0]),
    `Food context should rank a food/drink word #1 after "хороший", got ${JSON.stringify(nwFood.suggestions)}`
  );

  // 5d. EN IT/server: T9_NEXT_WORD after "new" with server/deploy/cloud/database lifts IT words (project/network/feature) above york
  const nwEnNo = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prevWord: 'new',
    topicWords: [],
    limit: 6
  });
  const nwEnIt = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prevWord: 'new',
    topicWords: ['server', 'deploy', 'cloud', 'database'],
    limit: 6
  });
  assert.strictEqual(nwEnNo.suggestions[0], 'year');
  const yorkItIdx = nwEnIt.suggestions.indexOf('york');
  assert.strictEqual(nwEnIt.suggestions[0], 'project', `EN IT context should rank "project" #1 after "new", got ${JSON.stringify(nwEnIt.suggestions)}`);
  assert(
    yorkItIdx === -1 || nwEnIt.suggestions.indexOf('project') < yorkItIdx,
    `EN IT context should lift project above york, got ${JSON.stringify(nwEnIt.suggestions)}`
  );
  assert(
    nwEnIt.suggestions.some((w) => w === 'network' || w === 'version' || w === 'feature' || w === 'web'),
    `EN IT context should surface IT terms in Top-6, got ${JSON.stringify(nwEnIt.suggestions)}`
  );

  // 5e. EN food/kitchen: T9_QUERY "bre" after "morning" with coffee/kitchen/milk/toast boosts breakfast & bread
  const qEnFood = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'bre',
    prevWord: 'morning',
    topicWords: ['coffee', 'kitchen', 'milk', 'toast'],
    limit: 5
  });
  assert(
    qEnFood.suggestions.slice(0, 3).includes('breakfast') && qEnFood.suggestions.slice(0, 3).includes('bread'),
    `EN kitchen context should lift breakfast & bread into top 3, got ${JSON.stringify(qEnFood.suggestions)}`
  );

  // 5f. EN laptop/battery: T9_QUERY "cha" after "need" with laptop/battery/cable/power promotes "charge"
  const qEnBatNo = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'cha',
    prevWord: 'need',
    topicWords: [],
    limit: 6
  });
  const qEnBatYes = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'cha',
    prevWord: 'need',
    topicWords: ['laptop', 'battery', 'cable', 'power'],
    limit: 6
  });
  assert(
    qEnBatYes.suggestions.indexOf('charge') < qEnBatNo.suggestions.indexOf('charge'),
    `Laptop context should promote "charge": ${JSON.stringify(qEnBatYes.suggestions)} vs ${JSON.stringify(qEnBatNo.suggestions)}`
  );

  // 5f-bis. Zero-shot semantic T9_NEXT_WORD injection (before seeding user bigrams for "садится")
  const nwColdLaptop = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'быстро',
    prevWord: 'садится',
    topicWords: ['ноутбук', 'экран', 'гаснет', 'новый', 'купил'],
    limit: 5
  });
  const laptopHits = nwColdLaptop.suggestions.filter((w) => w === 'аккумулятор' || w === 'зарядка' || w === 'батарея');
  assert(
    laptopHits.length >= 1,
    `Cold semantic T9_NEXT_WORD after "быстро садится" must surface battery/charger words, got ${JSON.stringify(nwColdLaptop.suggestions)}`
  );
  const sunIdx = nwColdLaptop.suggestions.indexOf('солнце');
  const firstHitIdx = nwColdLaptop.suggestions.indexOf(laptopHits[0]);
  assert(
    sunIdx === -1 || firstHitIdx < sunIdx,
    `Battery/charger word "${laptopHits[0]}" must outrank "солнце" in laptop context, got ${JSON.stringify(nwColdLaptop.suggestions)}`
  );

  const nwDeployNew = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'deploy',
    prevWord: 'new',
    topicWords: ['server', 'cloud', 'database', 'software'],
    limit: 5
  });
  assert(
    nwDeployNew.suggestions.slice(0, 3).some((w) => w === 'application' || w === 'software' || w === 'project' || w === 'version' || w === 'feature'),
    `EN "deploy new ..." must surface application/software/project/version/feature in Top-3, got ${JSON.stringify(nwDeployNew.suggestions)}`
  );

  const nwFixThe = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'fix',
    prevWord: 'the',
    topicWords: ['server', 'code', 'software', 'error'],
    limit: 5
  });
  assert(
    nwFixThe.suggestions.slice(0, 3).some((w) => w === 'problem' || w === 'bug' || w === 'issue'),
    `EN "fix the ..." must surface problem/bug/issue in Top-3, got ${JSON.stringify(nwFixThe.suggestions)}`
  );

  const nwWriteClean = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'write',
    prevWord: 'clean',
    topicWords: ['server', 'software', 'database', 'deploy'],
    limit: 5
  });
  assert(
    nwWriteClean.suggestions.includes('code'),
    `EN "write clean ..." must surface "code" in Top-5, got ${JSON.stringify(nwWriteClean.suggestions)}`
  );

  const nwDrinkHot = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'drink',
    prevWord: 'hot',
    topicWords: ['morning', 'breakfast', 'kitchen', 'cup'],
    limit: 5
  });
  assert(
    nwDrinkHot.suggestions.includes('coffee') || nwDrinkHot.suggestions.includes('tea'),
    `EN "drink hot ..." must surface coffee/tea in Top-5, got ${JSON.stringify(nwDrinkHot.suggestions)}`
  );

  const nwGuardHi = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prevWord: 'привет',
    limit: 5
  });
  assert.deepStrictEqual(
    nwGuardHi.suggestions.slice(0, 3),
    ['как', 'что', 'всем'],
    `Standalone "привет" must stay untouched, got ${JSON.stringify(nwGuardHi.suggestions)}`
  );

  // 5g. RU laptop/battery vs sunset flip on T9_NEXT_WORD ("быстро садится ...")
  // Seed equal-count user bigrams for "садится" -> ["солнце", "аккумулятор", "зарядка"]
  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_COMMIT_WORD', prevWord: 'садится', word: 'солнце' });
  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_COMMIT_WORD', prevWord: 'садится', word: 'аккумулятор' });
  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_COMMIT_WORD', prevWord: 'садится', word: 'зарядка' });

  const nwLaptop = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'быстро',
    prevWord: 'садится',
    topicWords: ['ноутбук', 'купил', 'экран', 'разрядился'],
    limit: 6
  });
  const nwSunset = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'быстро',
    prevWord: 'садится',
    topicWords: ['закат', 'небо', 'горизонт', 'вечер'],
    limit: 6
  });
  const lapAccIdx = nwLaptop.suggestions.indexOf('аккумулятор');
  const lapSunIdx = nwLaptop.suggestions.indexOf('солнце');
  assert(
    lapAccIdx !== -1 && (lapSunIdx === -1 || lapAccIdx < lapSunIdx),
    `Laptop context must rank "аккумулятор" above "солнце", got ${JSON.stringify(nwLaptop.suggestions)}`
  );
  const sunSunIdx = nwSunset.suggestions.indexOf('солнце');
  const sunAccIdx = nwSunset.suggestions.indexOf('аккумулятор');
  assert(
    sunSunIdx !== -1 && (sunAccIdx === -1 || sunSunIdx < sunAccIdx),
    `Sunset context must flip "солнце" above "аккумулятор", got ${JSON.stringify(nwSunset.suggestions)}`
  );

  // 5h. Personal trigram dominance: strong personal trigram stays #1 even under unrelated semantic topic
  await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_COMMIT_WORD',
    prev2Word: 'быстро',
    prevWord: 'работает',
    word: 'скрипт'
  });
  await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_COMMIT_WORD',
    prev2Word: 'быстро',
    prevWord: 'работает',
    word: 'скрипт'
  });
  const nwTriDom = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'быстро',
    prevWord: 'работает',
    topicWords: ['кофе', 'завтрак', 'кухня', 'чашка'],
    limit: 5
  });
  assert.strictEqual(nwTriDom.suggestions[0], 'скрипт', `Personal trigram must dominate semantic topic, got ${JSON.stringify(nwTriDom.suggestions)}`);

  // 5i. semanticRerank: false disables reranking in both T9_QUERY and T9_NEXT_WORD & isolates cache keys
  const qTravelOff = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'би',
    prevWord: 'новый',
    topicWords: ['аэропорт', 'рейс', 'чемодан', 'отель'],
    semanticRerank: false,
    limit: 5
  });
  assert.strictEqual(
    qTravelOff.suggestions[0],
    'бизнес',
    `With semanticRerank=false, "бизнес" must remain #1 (cache isolated), got ${JSON.stringify(qTravelOff.suggestions)}`
  );
  const qTravelOnAgain = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'би',
    prevWord: 'новый',
    topicWords: ['аэропорт', 'рейс', 'чемодан', 'отель'],
    semanticRerank: true,
    limit: 5
  });
  assert.strictEqual(qTravelOnAgain.suggestions[0], 'билет');

  const nwEnOff = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prevWord: 'new',
    topicWords: ['server', 'deploy', 'cloud', 'database'],
    semanticRerank: false,
    limit: 6
  });
  assert.strictEqual(
    nwEnOff.suggestions[0],
    'year',
    `With semanticRerank=false, T9_NEXT_WORD must fall back to "year", got ${JSON.stringify(nwEnOff.suggestions)}`
  );

  // 5j. Autocorrect FP safety under semantic context
  const acSafe = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_AUTOCORRECT',
    word: 'дом',
    prevWord: 'мой',
    topicWords: ['ноутбук', 'сервер', 'аккумулятор']
  });
  assert.strictEqual(acSafe.autocorrect, null, 'Semantic context must NOT trigger autocorrect FP on valid words');
  console.log('✓ E2E semantic reranking (RU/EN T9_QUERY & T9_NEXT_WORD, trigram dominance, FP safety) passed');

  // 6. Content-script collectTopicWords proximity ordering check via live DOM input event
  const harness2 = createRuntimeHarness(ROOT);
  const ta = harness2.doc.createElement('textarea');
  harness2.doc.body.appendChild(ta);
  ta.focus();
  // Repeat "аэропорт" and "чемодан" far back so frequency would put them first unless proximity wins
  ta.value =
    'аэропорт аэропорт аэропорт чемодан чемодан чемодан ' +
    'вчера купил новый ноутбук экран клавиатура разрядился аккумулятор быстро садится б';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  const capturedQueries = [];
  const origBgSend = harness2.ctCtx.chrome.runtime.sendMessage;
  harness2.ctCtx.chrome.runtime.sendMessage = (msg, cb) => {
    if (msg && msg.type === 'T9_QUERY') capturedQueries.push(msg);
    return origBgSend(msg, cb);
  };
  ta.dispatchEvent(new (require('./helpers/mock_env').MockEvent)('input', { bubbles: true }));
  await harness2.flush(90);
  const lastTopicQ = capturedQueries[capturedQueries.length - 1];
  assert(lastTopicQ && Array.isArray(lastTopicQ.topicWords), 'Content script must send topicWords with T9_QUERY');
  const topicOrdered = lastTopicQ.topicWords;
  assert(topicOrdered.length >= 8, `Expected >= 8 topicWords, got ${JSON.stringify(topicOrdered)}`);
  assert.strictEqual(topicOrdered[0], 'садится', `Expected closest word "садится" at index 0, got ${JSON.stringify(topicOrdered)}`);
  assert.strictEqual(topicOrdered[1], 'быстро', `Expected second closest "быстро" at index 1, got ${JSON.stringify(topicOrdered)}`);
  assert.strictEqual(topicOrdered[2], 'аккумулятор', `Expected third closest "аккумулятор" at index 2, got ${JSON.stringify(topicOrdered)}`);
  assert.strictEqual(topicOrdered[3], 'разрядился', `Expected fourth closest "разрядился" at index 3, got ${JSON.stringify(topicOrdered)}`);
  console.log('✓ Content collectTopicWords proximity ordering verified');

  // 7. Graceful degradation when neural_lm.bin.gz is missing or corrupted (unified semantic layer)
  const missingBg = createBgEnv(
    sharedStorage,
    createMockIndexedDB(),
    { count: 0, gzCount: 0 },
    (p) => (String(p).endsWith('neural_lm.bin.gz') ? Promise.resolve({ ok: false, status: 404 }) : null)
  );
  const stMissing = await missingBg.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(stMissing.ok, true);
  assert.strictEqual(stMissing.semanticVectorsCount, 0);
  const qMissing = await missingBg.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'прив',
    topicWords: ['ноутбук'],
    limit: 5
  });
  assert.strictEqual(qMissing.ok, true);
  assert(qMissing.suggestions.includes('привет'));

  const badGz = zlib.gzipSync(Buffer.from('BADHEADER1234567890'));
  const corruptBg = createBgEnv(
    sharedStorage,
    createMockIndexedDB(),
    { count: 0, gzCount: 0 },
    (p) => {
      if (!String(p).endsWith('neural_lm.bin.gz')) return null;
      return Promise.resolve({
        ok: true,
        body: new Blob([badGz]).stream(),
        arrayBuffer: () => Promise.resolve(badGz.buffer.slice(badGz.byteOffset, badGz.byteOffset + badGz.byteLength))
      });
    }
  );
  const stCorrupt = await corruptBg.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(stCorrupt.ok, true);
  assert.strictEqual(stCorrupt.semanticVectorsCount, 0);
  console.log('✓ Graceful degradation verified on missing and corrupted neural_lm.bin.gz (unified semantic layer)');

  // 8. Options UI toggle (#opt-semantic-rerank) & diagnostics tile (#diag-semantic)
  const optionsHtml = fs.readFileSync(path.join(ROOT, 'options.html'), 'utf8');
  const optionsSrc = fs.readFileSync(path.join(ROOT, 'options.js'), 'utf8');
  const { MockDocument, MockEvent } = require('./helpers/mock_env');
  const optDoc = new MockDocument();
  const htmlIds = [...optionsHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  for (const id of htmlIds) {
    let tag = 'div';
    const attrs = {};
    if (id.startsWith('opt-')) {
      if (['opt-aggressiveness', 'opt-yo-mode', 'opt-accept-key', 'opt-digit-mode', 'opt-priority-language', 'opt-layout-direction', 'opt-popup-layout', 'opt-popup-placement', 'opt-popup-density', 'opt-snippet-trigger', 'opt-site-mode'].includes(id)) {
        tag = 'select';
      } else if (['opt-min-prefix', 'opt-min-autocorrect', 'opt-max-suggestions', 'opt-popup-delay', 'opt-popup-font-size', 'opt-popup-radius', 'opt-popup-opacity', 'opt-toast-duration', 'opt-learn-threshold'].includes(id)) {
        tag = 'input'; attrs.type = 'range';
      } else if (id === 'opt-accent-color') {
        tag = 'input'; attrs.type = 'color';
      } else {
        tag = 'input'; attrs.type = 'checkbox';
      }
    } else if (id.startsWith('exp-')) {
      tag = 'input'; attrs.type = 'checkbox'; attrs.checked = true;
    } else if (id.startsWith('btn-')) {
      tag = 'button';
    } else if (id === 'input-bulk-words' || id === 'input-snippet-expansion') {
      tag = 'textarea';
    } else if (id === 'input-snippet-case-sensitive' || id === 'filter-undone-only') {
      tag = 'input'; attrs.type = 'checkbox';
    } else if (id === 'input-import-json') {
      tag = 'input'; attrs.type = 'file';
    } else if (id.startsWith('input-')) {
      tag = 'input'; attrs.type = 'text';
    } else if (id.endsWith('-form')) {
      tag = 'form';
    } else if (id === 'snippets-table-body' || id === 'autocorrect-log-body') {
      tag = 'tbody';
    } else if (id.endsWith('-list')) {
      tag = 'ul';
    }
    const el = optDoc.createElement(tag);
    el.setAttribute('id', id);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'checked') el.checked = Boolean(v);
      else el.setAttribute(k, v);
    }
    optDoc.body.appendChild(el);
  }
  const optCtx = vm.createContext({
    console, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, Number, String, Boolean, parseFloat, parseInt, isNaN,
    URL, performance: globalThis.performance, setTimeout, clearTimeout, requestAnimationFrame: (f) => f(),
    navigator: { userAgent: 'Chrome/130' },
    window: { location: { href: 'chrome-extension://id/options.html', protocol: 'chrome-extension:', hostname: 'id' }, innerWidth: 1200, innerHeight: 800, scrollX: 0, scrollY: 0, getSelection: () => optDoc.getSelection(), getComputedStyle: () => ({}), addEventListener() {}, matchMedia: () => ({ matches: false }) },
    document: optDoc,
    chrome: asAdminChrome(bg2.clientChrome)
  });
  optCtx.globalThis = optCtx;
  vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + optionsSrc, optCtx);
  await new Promise((r) => setTimeout(r, 120));

  const diagSemTextOn = optDoc.getElementById('diag-semantic').textContent;
  assert(
    diagSemTextOn.includes('вект.') && diagSemTextOn.includes('IDB'),
    `Expected #diag-semantic to show vector count & IDB source, got "${diagSemTextOn}"`
  );
  const semToggle = optDoc.getElementById('opt-semantic-rerank');
  assert.strictEqual(semToggle.checked, true);
  semToggle.checked = false;
  semToggle.dispatchEvent(new MockEvent('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(sharedStorage.semanticRerank, false, '#opt-semantic-rerank toggle must persist semanticRerank=false');
  assert(
    optDoc.getElementById('diag-semantic').textContent.includes('выключено'),
    `Expected #diag-semantic to reflect disabled state, got "${optDoc.getElementById('diag-semantic').textContent}"`
  );
  console.log(`✓ Options UI #opt-semantic-rerank & #diag-semantic verified ("${diagSemTextOn}")`);

  console.log('\nALL SEMANTIC EMBEDDING TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
