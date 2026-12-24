'use strict';

const { visualText } = require('./helpers/mock_private_display');
const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI, asAdminChrome } = require('./helpers/mock_sender');
const vm = require('vm');
const zlib = require('zlib');
const assert = require('assert');
const { createRuntimeHarness, MockDocument, MockEvent } = require('./helpers/mock_env');
const { checkExpectation } = require('./helpers/known_failures');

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
      if (String(p).endsWith('neural_lm.bin.gz')) fetchCounter.neuralGzCount += 1;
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
  // 1. Validate data/neural_lm.bin.gz binary format, size budget, and parser
  const gzPath = path.join(ROOT, 'data', 'neural_lm.bin.gz');
  assert(fs.existsSync(gzPath), 'Missing data/neural_lm.bin.gz');
  const gzBuf = fs.readFileSync(gzPath);
  assert(
    gzBuf.byteLength >= 3_500_000 && gzBuf.byteLength <= 11_000_000,
    `Expected neural_lm.bin.gz between 3.5 MB and 11 MB, got ${(gzBuf.byteLength / 1e6).toFixed(2)} MB`
  );
  const rawBuf = zlib.gunzipSync(gzBuf);
  assert.strictEqual(rawBuf.slice(0, 4).toString('ascii'), 'T9NL', 'Invalid T9NL magic');

  const engSandbox = {
    console, Date, Math, Map, Set, RegExp, Array, Object, JSON, Number, String, Boolean, Error, URL,
    performance: globalThis.performance
  };
  engSandbox.globalThis = engSandbox;
  engSandbox.self = engSandbox;
  const engCtx = vm.createContext(engSandbox);
  vm.runInContext(sources['languages.js'], engCtx);
  vm.runInContext(sources['settings.js'], engCtx);
  vm.runInContext(sources['engine.js'], engCtx);
  const ENG = engCtx.T9_ENGINE;

  const tParse0 = performance.now();
  const model = ENG.parseNeuralLmBuffer(rawBuf);
  const parseMs = performance.now() - tParse0;
  assert(model, 'parseNeuralLmBuffer must succeed on real data/neural_lm.bin.gz');
  assert.strictEqual(model.version, 1);
  assert(model.dim >= 96 && model.dim <= 128, `Unexpected dim=${model.dim}`);
  assert.strictEqual(model.numLayers, 4, `Expected 4 layers (v2), got ${model.numLayers}`);
  assert.strictEqual(model.ffnDim, 512, `Expected ffnDim=512 (v2), got ${model.ffnDim}`);
  assert.strictEqual(model.topicHiddenDim, 128, `Expected topicHiddenDim=128 (v2), got ${model.topicHiddenDim}`);
  assert(
    model.vocabSize >= 55000 && model.vocabSize <= 65000,
    `Expected vocab in [55000, 65000], got ${model.vocabSize}`
  );
  assert(model.ruCount >= 35000, `Expected ruCount >= 35000, got ${model.ruCount}`);
  assert(model.enCount >= 20000, `Expected enCount >= 20000, got ${model.enCount}`);
  assert.strictEqual(ENG.parseNeuralLmBuffer(Buffer.from('BADMAGIC12345678')), null, 'Must reject bad magic');
  console.log(
    `✓ Binary T9NL v1 valid: ${(gzBuf.byteLength / 1e6).toFixed(2)} MB gz, vocab=${model.vocabSize} ` +
      `(RU=${model.ruCount}, EN=${model.enCount}), dim=${model.dim}, parse=${parseMs.toFixed(1)} ms`
  );

  // 2. Sequence order sensitivity, topic conditioning, ruMorph OOV fallback & cold/warm latency
  const ruMorphRaw = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'data', 'ru_morph.bin.gz')));
  const ruMorph = ENG.parseRuMorphBuffer(ruMorphRaw);
  assert(ruMorph, 'ruMorph must load');

  const idsA = ENG.buildNeuralContextIds(model, ['отправить', 'подробный'], '', '', false, 'ru', ruMorph);
  const idsB = ENG.buildNeuralContextIds(model, ['подробный', 'отправить'], '', '', false, 'ru', ruMorph);
  assert(idsA && idsB && idsA.length === 2 && idsB.length === 2);
  const qA = ENG.computeNeuralContextQuery(model, idsA, [], 'ru', ruMorph, { bypassCache: true });
  const qB = ENG.computeNeuralContextQuery(model, idsB, [], 'ru', ruMorph, { bypassCache: true });
  assert(qA && qB && qA.length === model.dim);
  let diffSum = 0;
  for (let d = 0; d < model.dim; d += 1) {
    assert(Number.isFinite(qA[d]) && Number.isFinite(qB[d]), 'Query vector must be finite');
    diffSum += Math.abs(qA[d] - qB[d]);
  }
  assert(diffSum > 1.0, `Expected order-sensitive difference between reversed contexts, got L1=${diffSum.toFixed(4)}`);

  // RU+EN code-switching context lookup must resolve cross-script tokens instead of <unk>
  const csEnWord = model.enIndexMap.has('docker') ? 'docker' : (model.enIndexMap.has('server') ? 'server' : 'code');
  const csEnId = model.enIndexMap.get(csEnWord);
  assert(csEnId !== undefined && csEnId >= model.specialCount, `Expected EN vocab word "${csEnWord}"`);
  const csRuIds = ENG.buildNeuralContextIds(model, ['открыл', csEnWord, 'и'], '', '', false, 'ru', ruMorph);
  assert(csRuIds && csRuIds[1] === csEnId, `Expected cross-script EN token "${csEnWord}" -> ${csEnId}, got ${JSON.stringify(csRuIds)}`);
  const csRuWord = model.ruIndexMap.has('проект') ? 'проект' : 'работа';
  const csRuId = model.ruIndexMap.get(csRuWord);
  assert(csRuId !== undefined && csRuId >= model.specialCount, `Expected RU vocab word "${csRuWord}"`);
  const csEnIds = ENG.buildNeuralContextIds(model, ['open', csRuWord, 'in'], '', '', false, 'en', ruMorph);
  assert(csEnIds && csEnIds[1] === csRuId, `Expected cross-script RU token "${csRuWord}" -> ${csRuId}, got ${JSON.stringify(csEnIds)}`);

  // Mixed RU+EN docker context & topic probe (must resolve EN "docker" and rank "порт" above "привет"/"проблема")
  const csDockerId = model.enIndexMap.get('docker');
  assert(csDockerId !== undefined && csDockerId >= model.specialCount, 'Expected EN vocab word "docker"');
  const csMixIds = ENG.buildNeuralContextIds(model, ['настроил', 'docker', 'и', 'открыл'], '', '', false, 'ru', ruMorph);
  assert(csMixIds && csMixIds[1] === csDockerId, `Expected "docker" -> ${csDockerId} (not <unk>), got ${JSON.stringify(csMixIds)}`);
  const qMixDocker = ENG.computeNeuralContextQuery(
    model,
    csMixIds,
    ['сервер', 'проект', 'code', 'api'],
    'ru',
    ruMorph,
    { bypassCache: true }
  );
  const mixLogits = ENG.scoreNeuralCandidates(model, qMixDocker, ['порт', 'проект', 'проблема', 'привет'], 'ru', ruMorph);
  assert(
    mixLogits[0] > mixLogits[2] && mixLogits[0] > mixLogits[3],
    `Expected mixed RU+EN logit("порт") > "проблема"/"привет", got ${Array.from(mixLogits).map((v) => v.toFixed(2))}`
  );

  // Contextual prefix disambiguation directly from neural logits
  const qRuReport = ENG.computeNeuralContextQuery(
    model,
    ENG.buildNeuralContextIds(model, ['нужно', 'отправить', 'подробный'], '', '', false, 'ru', ruMorph),
    ['офис', 'проект', 'работа', 'задача'],
    'ru',
    ruMorph,
    { bypassCache: true }
  );
  const ruLogits = ENG.scoreNeuralCandidates(model, qRuReport, ['отчет', 'отдел', 'открыть', 'отель'], 'ru', ruMorph);
  assert(
    ruLogits[0] > ruLogits[1] && ruLogits[0] > ruLogits[3],
    `Expected neural logit("отчет") > "отдел"/"отель" after "нужно отправить подробный", got ${Array.from(ruLogits).map((v) => v.toFixed(2))}`
  );

  const qEnInvoice = ENG.computeNeuralContextQuery(
    model,
    ENG.buildNeuralContextIds(model, ['the', 'client', 'needs', 'to', 'pay', 'the'], '', '', false, 'en', null),
    ['bank', 'payment', 'client', 'account'],
    'en',
    null,
    { bypassCache: true }
  );
  const enLogits = ENG.scoreNeuralCandidates(model, qEnInvoice, ['invoice', 'income', 'information', 'island'], 'en', null);
  assert(
    enLogits[0] > enLogits[2] && enLogits[0] > enLogits[3],
    `Expected neural logit("invoice") > "information"/"island" after "pay the", got ${Array.from(enLogits).map((v) => v.toFixed(2))}`
  );

  // Cold inference latency (6-8 tokens + 16 candidates, bypassCache: true)
  const benchCtxs = [
    { lang: 'ru', words: ['мы', 'должны', 'срочно', 'отправить', 'подробный', 'рабочий'], topic: ['проект', 'офис', 'клиент'], cands: ['отчет', 'отдел', 'ответ', 'отпуск', 'открыть', 'отель', 'отзыв', 'отказ', 'отбор', 'отдых', 'отток', 'отсек', 'отряд', 'отрыв', 'отвод', 'откуп'] },
    { lang: 'en', words: ['please', 'review', 'the', 'code', 'and', 'fix', 'this', 'critical'], topic: ['server', 'software', 'error'], cands: ['bug', 'build', 'button', 'buffer', 'budget', 'bundle', 'backup', 'business', 'bucket', 'branch', 'browser', 'bridge', 'broken', 'bullet', 'burden', 'burger'] }
  ];
  // JIT warmup
  for (let w = 0; w < 12; w += 1) {
    const b = benchCtxs[w % 2];
    const cIds = ENG.buildNeuralContextIds(model, b.words, '', '', false, b.lang, b.lang === 'ru' ? ruMorph : null);
    const qv = ENG.computeNeuralContextQuery(model, cIds, b.topic, b.lang, b.lang === 'ru' ? ruMorph : null, { bypassCache: true });
    ENG.scoreNeuralCandidates(model, qv, b.cands, b.lang, b.lang === 'ru' ? ruMorph : null);
  }
  const N_COLD = 40;
  const coldSamples = new Array(N_COLD);
  let coldTotalMs = 0;
  for (let i = 0; i < N_COLD; i += 1) {
    const b = benchCtxs[i % 2];
    const iterStart = performance.now();
    const cIds = ENG.buildNeuralContextIds(model, b.words, '', '', false, b.lang, b.lang === 'ru' ? ruMorph : null);
    const qv = ENG.computeNeuralContextQuery(model, cIds, b.topic, b.lang, b.lang === 'ru' ? ruMorph : null, { bypassCache: true });
    ENG.scoreNeuralCandidates(model, qv, b.cands, b.lang, b.lang === 'ru' ? ruMorph : null);
    const dt = performance.now() - iterStart;
    coldSamples[i] = dt;
    coldTotalMs += dt;
  }
  const coldAvgMs = coldTotalMs / N_COLD;
  coldSamples.sort((a, b) => a - b);
  const coldP50Ms = coldSamples[N_COLD >> 1];
  const parallelPerfScale = process.env.T9_TEST_PARALLEL === '1' ? 4 : 1;
  const maxColdP50Ms = 10.0 * parallelPerfScale;
  const maxColdAvgMs = 12.0 * parallelPerfScale;
  const maxIncKvAvgMs = 3.5 * parallelPerfScale;
  const maxWarmAvgMs = 0.25 * parallelPerfScale;
  // Для 4-слойного трансформера (ffn=512) холодный полный прогон без KV-кэша <= 10.0 мс (p50)
  assert(
    coldP50Ms <= maxColdP50Ms,
    `Expected cold 6-8 word neural inference p50 <= ${maxColdP50Ms} ms, got ${coldP50Ms.toFixed(3)} ms (avg=${coldAvgMs.toFixed(3)} ms)`
  );
  assert(coldAvgMs <= maxColdAvgMs, `Expected cold 6-8 word neural inference avg <= ${maxColdAvgMs} ms, got ${coldAvgMs.toFixed(3)} ms`);

  // Incremental KV-cache +1 token step latency (realistic typing flow)
  ENG.clearNeuralContextCache(model);
  const kvBench = benchCtxs[1];
  const kvBaseIds = ENG.buildNeuralContextIds(model, kvBench.words.slice(0, 7), '', '', false, 'en', null);
  const kvFullIds = ENG.buildNeuralContextIds(model, kvBench.words, '', '', false, 'en', null);
  const kvFullKey = kvFullIds.join(',');
  ENG.computeNeuralContextQuery(model, kvBaseIds, kvBench.topic, 'en', null);
  let incKvTotalMs = 0;
  const N_INC = 20;
  for (let i = 0; i < N_INC; i += 1) {
    if (model.ctxCache) model.ctxCache.clear();
    if (model.kvCache) model.kvCache.delete(kvFullKey);
    const tInc0 = performance.now();
    ENG.computeNeuralContextQuery(model, kvFullIds, kvBench.topic, 'en', null);
    incKvTotalMs += performance.now() - tInc0;
  }
  const incAvgMs = incKvTotalMs / N_INC;
  assert(
    incAvgMs <= maxIncKvAvgMs,
    `Expected incremental KV-cache +1 token avg <= ${maxIncKvAvgMs} ms, got ${incAvgMs.toFixed(3)} ms`
  );

  // Warm cached context latency
  ENG.clearNeuralContextCache(model);
  const b0 = benchCtxs[0];
  const ids0 = ENG.buildNeuralContextIds(model, b0.words, '', '', false, b0.lang, ruMorph);
  ENG.computeNeuralContextQuery(model, ids0, b0.topic, b0.lang, ruMorph);
  const tWarm0 = performance.now();
  for (let i = 0; i < 100; i += 1) {
    const qv = ENG.computeNeuralContextQuery(model, ids0, b0.topic, b0.lang, ruMorph);
    ENG.scoreNeuralCandidates(model, qv, b0.cands, b0.lang, ruMorph);
  }
  const warmAvgMs = (performance.now() - tWarm0) / 100;
  assert(warmAvgMs < maxWarmAvgMs, `Expected warm cached neural scoring < ${maxWarmAvgMs} ms, got ${warmAvgMs.toFixed(3)} ms`);
  console.log(
    `✓ Sequence sensitivity, RU/EN disambiguation & latency verified (cold p50=${coldP50Ms.toFixed(3)} ms, avg=${coldAvgMs.toFixed(3)} ms, incKv=${incAvgMs.toFixed(3)} ms, cached=${warmAvgMs.toFixed(4)} ms)`
  );

  // 3. Background SW loading + IndexedDB snapshot cache wakeup
  const sharedStorage = {
    enabled: true,
    learningEnabled: true,
    yoMode: 'force',
    hyphenSupport: true,
    bigramSuggestions: true,
    semanticRerank: true,
    neuralRerank: true,
    sessionVocabulary: true,
    showSuggestions: true,
    maxSuggestions: 5
  };
  const sharedIDB = createMockIndexedDB();
  const fc1 = { count: 0, neuralGzCount: 0 };
  const bg1 = createBgEnv(sharedStorage, sharedIDB, fc1);
  const st1 = await bg1.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  assert.strictEqual(st1.ok, true);
  assert.strictEqual(st1.neuralVocabSize, model.vocabSize);
  assert.strictEqual(st1.neuralDim, model.dim);
  assert.strictEqual(st1.neuralLayers, 4);
  assert.strictEqual(st1.neuralLoadedFromCache, false);
  assert.strictEqual(fc1.neuralGzCount, 1);
  await new Promise((r) => setTimeout(r, 80));

  const fc2 = { count: 0, neuralGzCount: 0 };
  const bg2 = createBgEnv(sharedStorage, sharedIDB, fc2);
  const st2 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(st2.ok, true);
  assert.strictEqual(st2.neuralVocabSize, model.vocabSize);
  assert.strictEqual(st2.neuralLayers, 4);
  assert.strictEqual(st2.neuralLoadedFromCache, true, 'Second boot must restore neural LM from IndexedDB');
  assert.strictEqual(fc2.neuralGzCount, 0, 'Second boot must not re-fetch neural_lm.bin.gz');
  const maxNeuralWakeupMs = 120 * parallelPerfScale;
  assert(st2.neuralLoadMs <= maxNeuralWakeupMs, `Expected fast IDB wakeup <= ${maxNeuralWakeupMs} ms, got ${st2.neuralLoadMs.toFixed(1)} ms`);
  console.log(`✓ IndexedDB snapshot caching verified (wakeup=${st2.neuralLoadMs.toFixed(1)} ms, gzFetch=${fc2.neuralGzCount})`);

  // 4. Unconditional priority of userDict, userTrigrams & Session Vocabulary
  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_USER_DICT_ADD', word: 'отбивочка' }, undefined, ADMIN_UI);
  const qUser = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'отб',
    prev2Word: 'отправить',
    prevWord: 'подробный',
    topicWords: ['офис', 'проект'],
    neuralRerank: true,
    limit: 5
  });
  assert(qUser.suggestions.includes('отбивочка'), `userDict word must stay surfaced, got ${JSON.stringify(qUser.suggestions)}`);

  for (let k = 0; k < 3; k += 1) {
    await bg2.clientChrome.runtime.sendMessage({
      type: 'T9_RECORD_SELECTION',
      word: 'телеграмму',
      prev2Word: 'отправить',
      prevWord: 'подробный'
    });
  }
  const qTri = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'те',
    prev2Word: 'отправить',
    prevWord: 'подробный',
    topicWords: ['офис', 'проект'],
    neuralRerank: true,
    limit: 5
  });
  assert.strictEqual(qTri.suggestions[0], 'телеграмму', `userTrigram must dominate neural reranker, got ${JSON.stringify(qTri.suggestions)}`);

  const qSess = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'cli',
    prev2Word: 'migrate',
    prevWord: 'to',
    sessionWords: [{ word: 'ClickHouse', count: 3, isProper: true }],
    neuralRerank: true,
    limit: 5
  });
  assert.strictEqual(qSess.suggestions[0], 'ClickHouse', `Session Vocabulary must stay #1 over "client", got ${JSON.stringify(qSess.suggestions)}`);
  console.log('✓ Unconditional priority of userDict, userTrigrams & Session Vocabulary verified');

  // 5. neuralRerank toggle isolation & query cache separation
  const qOff = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'in',
    prev2Word: 'pay',
    prevWord: 'the',
    topicWords: ['bank', 'payment', 'client', 'account'],
    semanticRerank: true,
    neuralRerank: false,
    limit: 5
  });
  const qOn = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'in',
    prev2Word: 'pay',
    prevWord: 'the',
    topicWords: ['bank', 'payment', 'client', 'account'],
    semanticRerank: true,
    neuralRerank: true,
    limit: 5
  });
  assert.strictEqual(qOff.ok, true);
  assert.strictEqual(qOn.ok, true);
  assert.strictEqual(qOn.cached, false, 'neuralRerank=true must not hit neuralRerank=false cache entry');
  assert(qOn.suggestions.includes('invoice'), `Expected "invoice" in suggestions, got ${JSON.stringify(qOn.suggestions)}`);
  console.log('✓ neuralRerank toggle & cache-key isolation verified');

  // 6. Content script 8-word leftContext extraction & verified initialStorage propagation
  const harness = createRuntimeHarness(ROOT, {
    initialStorage: { ...sharedStorage, neuralRerank: true }
  });
  await harness.flush(40);
  const storedCfg1 = await harness.clientChrome.storage.local.get(['neuralRerank', 'semanticRerank']);
  assert.strictEqual(storedCfg1.neuralRerank, true, 'initialStorage must apply neuralRerank=true');
  assert.strictEqual(storedCfg1.semanticRerank, true, 'initialStorage must apply semanticRerank=true');

  const ta = harness.doc.createElement('textarea');
  harness.doc.body.appendChild(ta);
  ta.focus();
  ta.value = 'we really need to deploy the new server up';
  ta.selectionStart = ta.selectionEnd = ta.value.length;

  const captured = [];
  const origSend = harness.clientChrome.runtime.sendMessage;
  harness.clientChrome.runtime.sendMessage = (msg, cb) => {
    if (msg && msg.type === 'T9_QUERY') captured.push(msg);
    return origSend(msg, cb);
  };
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await harness.flush(90);
  const lastQ = captured[captured.length - 1];
  assert(lastQ && Array.isArray(lastQ.leftContext), 'content.js must send leftContext array');
  assert.deepStrictEqual(
    Array.from(lastQ.leftContext),
    ['we', 'really', 'need', 'to', 'deploy', 'the', 'new', 'server'],
    `Expected 8 ordered leftContext words, got ${JSON.stringify(lastQ.leftContext)}`
  );
  assert.strictEqual(lastQ.neuralRerank, true, 'content.js must forward neuralRerank=true setting');

  // Verify toggling neuralRerank=false via storage actually changes the observable request path
  await harness.clientChrome.storage.local.set({ neuralRerank: false });
  await harness.flush(30);
  const storedCfg2 = await harness.clientChrome.storage.local.get(['neuralRerank']);
  assert.strictEqual(storedCfg2.neuralRerank, false, 'storage.set must persist neuralRerank=false');
  ta.value = 'we really need to deploy the new server upd';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await harness.flush(90);
  const lastQOff = captured[captured.length - 1];
  assert(lastQOff && lastQOff.prefix === 'upd', 'Expected fresh T9_QUERY after prefix update');
  assert.strictEqual(lastQOff.neuralRerank, false, 'Toggling neuralRerank=false must change forwarded T9_QUERY flag');
  console.log('✓ Content script 8-word leftContext extraction & initialStorage toggle propagation verified');

  // 7. Graceful degradation on missing & corrupted neural_lm.bin.gz
  const missingBg = createBgEnv(
    sharedStorage,
    createMockIndexedDB(),
    { count: 0, neuralGzCount: 0 },
    (p) => (String(p).endsWith('neural_lm.bin.gz') ? Promise.resolve({ ok: false, status: 404 }) : null)
  );
  const stMissing = await missingBg.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(stMissing.ok, true);
  assert.strictEqual(stMissing.neuralVocabSize, 0);
  const qMissing = await missingBg.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'прив',
    prevWord: 'сказал',
    limit: 5
  });
  assert.strictEqual(qMissing.ok, true);
  assert(qMissing.suggestions.includes('привет'));

  const badGz = zlib.gzipSync(Buffer.from('CORRUPT_NEURAL_HEADER_123456789012345678901234567890'));
  const corruptBg = createBgEnv(
    sharedStorage,
    createMockIndexedDB(),
    { count: 0, neuralGzCount: 0 },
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
  assert.strictEqual(stCorrupt.neuralVocabSize, 0);
  console.log('✓ Graceful degradation verified on missing and corrupted neural_lm.bin.gz');

  // 8. Options UI toggle (#opt-neural-rerank) & diagnostics tile (#diag-neural)
  const optionsHtml = fs.readFileSync(path.join(ROOT, 'options.html'), 'utf8');
  const optionsSrc = fs.readFileSync(path.join(ROOT, 'options.js'), 'utf8');
  assert(optionsHtml.includes('id="opt-neural-rerank"'), 'options.html missing #opt-neural-rerank');
  assert(optionsHtml.includes('id="diag-neural"'), 'options.html missing #diag-neural');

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

  const diagNeuralOn = optDoc.getElementById('diag-neural').textContent;
  assert(
    diagNeuralOn.includes('слов') && diagNeuralOn.includes(`dim=${model.dim}`) && diagNeuralOn.includes('IDB'),
    `Expected #diag-neural to show vocab, dim & IDB, got "${diagNeuralOn}"`
  );
  const neuralToggle = optDoc.getElementById('opt-neural-rerank');
  assert.strictEqual(neuralToggle.checked, true);
  neuralToggle.checked = false;
  neuralToggle.dispatchEvent(new MockEvent('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(sharedStorage.neuralRerank, false, '#opt-neural-rerank must persist neuralRerank=false');
  assert(
    optDoc.getElementById('diag-neural').textContent.includes('выключено'),
    `Expected #diag-neural to reflect disabled state, got "${optDoc.getElementById('diag-neural').textContent}"`
  );
  console.log(`✓ Options UI #opt-neural-rerank & #diag-neural verified ("${diagNeuralOn}")`);

  // Restore neuralRerank=true for Stage 15 tests
  neuralToggle.checked = true;
  neuralToggle.dispatchEvent(new MockEvent('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 40));

  // 9. Incremental KV-cache equivalence & clear
  ENG.clearNeuralContextCache(model);
  assert.strictEqual(model.kvCache.size, 0, 'kvCache must be empty after clearNeuralContextCache');
  const seqWords = ['мы', 'должны', 'срочно', 'отправить', 'подробный', 'рабочий', 'отчет'];
  let maxKvDiff = 0;
  for (let len = 4; len <= seqWords.length; len += 1) {
    const slice = seqWords.slice(0, len);
    const ids = ENG.buildNeuralContextIds(model, slice, '', '', false, 'ru', ruMorph);
    const qKv = ENG.computeNeuralContextQuery(model, ids, ['проект', 'офис'], 'ru', ruMorph);
    const qFull = ENG.computeNeuralContextQuery(model, ids, ['проект', 'офис'], 'ru', ruMorph, { bypassCache: true });
    assert(qKv && qFull && qKv.length === qFull.length);
    for (let d = 0; d < qKv.length; d += 1) {
      const diff = Math.abs(qKv[d] - qFull[d]);
      if (diff > maxKvDiff) maxKvDiff = diff;
    }
  }
  assert(maxKvDiff < 1e-4, `Expected incremental KV-cache maxAbsDiff < 1e-4, got ${maxKvDiff}`);
  assert(model.kvCache.size >= 4, `Expected kvCache to store sequential prefixes, got size=${model.kvCache.size}`);
  ENG.clearNeuralContextCache(model);
  assert.strictEqual(model.kvCache.size, 0, 'clearNeuralContextCache must clear kvCache');
  console.log(`✓ Incremental KV-cache equivalence verified (maxAbsDiff=${maxKvDiff.toExponential(2)})`);

  // 10. next_word Neural v2 + post-comma neural rerank + 1-char guard
  const qBuy = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'нужно',
    prevWord: 'купить',
    topicWords: ['аэропорт', 'рейс', 'чемодан', 'поездка'],
    semanticRerank: true,
    neuralRerank: true,
    limit: 5
  });
  assert.strictEqual(qBuy.ok, true);
  assert(qBuy.suggestions.length > 0 && qBuy.suggestions[0] !== 'в', `1-char preposition "в" must not hijack #1 in open slot, got ${JSON.stringify(qBuy.suggestions)}`);

  const qComma = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prevWord: '',
    prevPunct: ',',
    prevClauseWord: 'машина',
    leftContext: ['я', 'видел', 'новую', 'машина'],
    semanticRerank: true,
    neuralRerank: true,
    limit: 5
  });
  assert.strictEqual(qComma.ok, true);
  assert(qComma.suggestions.includes('которая'), `Post-comma neural rerank must keep morph-agreed "которая", got ${JSON.stringify(qComma.suggestions)}`);

  for (let k = 0; k < 3; k += 1) {
    await bg2.clientChrome.runtime.sendMessage({
      type: 'T9_RECORD_SELECTION',
      word: 'телеграмму',
      prev2Word: 'нужно',
      prevWord: 'купить'
    });
  }
  const qNextTri = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'нужно',
    prevWord: 'купить',
    topicWords: ['аэропорт', 'рейс'],
    semanticRerank: true,
    neuralRerank: true,
    limit: 5
  });
  assert.strictEqual(qNextTri.suggestions[0], 'телеграмму', `userTrigram must dominate next_word neural reranker, got ${JSON.stringify(qNextTri.suggestions)}`);
  console.log('✓ next_word Neural v2, 1-char guard, post-comma rerank & userTrigram priority verified');

  // 11. 2-Word Ghost Compose & Ctrl+ArrowRight / Tab acceptance
  const qComposeOff = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'me',
    prev2Word: 'schedule',
    prevWord: 'a',
    topicWords: ['office', 'project', 'team', 'calendar'],
    ghostCompose: false,
    limit: 5
  });
  assert(!qComposeOff.composePhrase, `Expected no composePhrase when ghostCompose=false, got ${qComposeOff.composePhrase}`);

  const qComposeOn = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'me',
    prev2Word: 'schedule',
    prevWord: 'a',
    topicWords: ['office', 'project', 'team', 'calendar'],
    ghostCompose: true,
    limit: 5
  });
  assert.strictEqual(qComposeOn.cached, false, 'ghostCompose=true must not hit ghostCompose=false cache entry');
  assert(qComposeOn.composePhrase && qComposeOn.composePhrase.indexOf(' ') > 0, `Expected 2-word composePhrase for "schedule a me", got ${JSON.stringify(qComposeOn)}`);

  const nComposeNext = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'looking',
    prevWord: 'forward',
    leftContext: ['looking', 'forward'],
    ghostCompose: true,
    limit: 5
  });
  assert(nComposeNext.composePhrase && nComposeNext.composePhrase.indexOf(' ') > 0, `Expected 2-word composePhrase for "looking forward", got ${JSON.stringify(nComposeNext)}`);

  const nComposeNextPlease = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'please',
    prevWord: 'send',
    leftContext: ['please', 'send'],
    ghostCompose: true,
    limit: 5
  });
  assert(nComposeNextPlease && nComposeNextPlease.ok === true, `API failure on T9_NEXT_WORD "please send": ${JSON.stringify(nComposeNextPlease)}`);
  checkExpectation(
    'neural_compose_please_send',
    () => {
      assert(
        nComposeNextPlease.composePhrase && nComposeNextPlease.composePhrase.indexOf(' ') > 0,
        `Expected 2-word composePhrase for "please send", got ${JSON.stringify(nComposeNextPlease)}`
      );
    },
    { suite: 'test_neural_reranker.js' }
  );

  const nComposeNext2 = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'let',
    prevWord: 'me',
    leftContext: ['let', 'me'],
    ghostCompose: true,
    limit: 5
  });
  assert(nComposeNext2 && nComposeNext2.ok === true, `API failure on T9_NEXT_WORD "let me": ${JSON.stringify(nComposeNext2)}`);
  assert(nComposeNext2.composePhrase && nComposeNext2.composePhrase.indexOf(' ') > 0, `Expected 2-word composePhrase for "let me", got ${JSON.stringify(nComposeNext2)}`);

  const ghostHarness = createRuntimeHarness(ROOT, {
    initialStorage: { ...sharedStorage, popupLayout: 'ghost', ghostCompose: true, insertSpaceAfterAccept: true, learningEnabled: false }
  });
  await ghostHarness.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  const ghostCfg1 = await ghostHarness.clientChrome.storage.local.get(['popupLayout', 'ghostCompose', 'insertSpaceAfterAccept', 'learningEnabled']);
  assert.strictEqual(ghostCfg1.popupLayout, 'ghost', 'ghostHarness must apply popupLayout=ghost');
  assert.strictEqual(ghostCfg1.ghostCompose, true, 'ghostHarness must apply ghostCompose=true');
  assert.strictEqual(ghostCfg1.insertSpaceAfterAccept, true, 'ghostHarness must apply insertSpaceAfterAccept=true');
  assert.strictEqual(ghostCfg1.learningEnabled, false, 'ghostHarness must apply learningEnabled=false');

  const stBeforeGhost1 = await ghostHarness.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  const gTa = ghostHarness.doc.createElement('textarea');
  ghostHarness.doc.body.appendChild(gTa);
  gTa.focus();
  gTa.value = 'schedule a me';
  gTa.selectionStart = gTa.selectionEnd = gTa.value.length;
  gTa.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await ghostHarness.flush(150);
  const gHost = ghostHarness.doc.getElementById('ru-t9-extension-host');
  assert(gHost && gHost.shadowRoot, 'Ghost popup host must exist');
  const tailEl = gHost.shadowRoot.querySelector('.t9-rest-tail');
  assert(tailEl && visualText(tailEl).trim().length > 0, 'Expected .t9-rest-tail for 2-word Ghost Compose phrase');
  const firstComposeWord = qComposeOn.composePhrase.split(' ')[0];
  gTa.dispatchEvent(new MockEvent('keydown', { key: 'ArrowRight', ctrlKey: true, cancelable: true, bubbles: true }));
  await ghostHarness.flush(40);
  assert.strictEqual(gTa.value, `schedule a ${firstComposeWord} `, `Ctrl+ArrowRight must accept only word 1 + space, got "${gTa.value}"`);
  const stAfterGhost1 = await ghostHarness.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(
    stAfterGhost1.boostCount,
    stBeforeGhost1.boostCount,
    'learningEnabled=false in initialStorage must not add new userBoosts entries'
  );
  assert(
    !(ghostHarness.storageData.userBoosts && ghostHarness.storageData.userBoosts[firstComposeWord.toLowerCase()]),
    `learningEnabled=false must not boost accepted word "${firstComposeWord}"`
  );

  // Verify disabling ghostCompose changes observable DOM path (no .t9-rest-tail)
  const noComposeHarness = createRuntimeHarness(ROOT, {
    initialStorage: { ...sharedStorage, popupLayout: 'ghost', ghostCompose: false, insertSpaceAfterAccept: true, learningEnabled: false }
  });
  await noComposeHarness.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  const ncCfg = await noComposeHarness.clientChrome.storage.local.get(['ghostCompose']);
  assert.strictEqual(ncCfg.ghostCompose, false, 'noComposeHarness must apply ghostCompose=false');
  const ncTa = noComposeHarness.doc.createElement('textarea');
  noComposeHarness.doc.body.appendChild(ncTa);
  ncTa.focus();
  ncTa.value = 'schedule a me';
  ncTa.selectionStart = ncTa.selectionEnd = ncTa.value.length;
  ncTa.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await noComposeHarness.flush(150);
  const ncHost = noComposeHarness.doc.getElementById('ru-t9-extension-host');
  assert(ncHost && ncHost.shadowRoot, 'Ghost popup host must exist when ghostCompose=false');
  const ncTail = ncHost.shadowRoot.querySelector('.t9-rest-tail');
  assert(!ncTail || !visualText(ncTail).trim(), `ghostCompose=false must NOT render 2-word .t9-rest-tail, got "${ncTail && visualText(ncTail)}"`);

  // Tab accepts full 2-word compose phrase (fresh harness without sessionTopicWords['meeting'])
  const ghostHarness2 = createRuntimeHarness(ROOT, {
    initialStorage: { ...sharedStorage, popupLayout: 'ghost', ghostCompose: true, insertSpaceAfterAccept: true, learningEnabled: false }
  });
  await ghostHarness2.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  const ghostCfg2 = await ghostHarness2.clientChrome.storage.local.get(['popupLayout', 'ghostCompose', 'learningEnabled']);
  assert.strictEqual(ghostCfg2.popupLayout, 'ghost');
  assert.strictEqual(ghostCfg2.ghostCompose, true);
  assert.strictEqual(ghostCfg2.learningEnabled, false);
  const gTa2 = ghostHarness2.doc.createElement('textarea');
  ghostHarness2.doc.body.appendChild(gTa2);
  gTa2.focus();
  gTa2.value = 'schedule a me';
  gTa2.selectionStart = gTa2.selectionEnd = gTa2.value.length;
  gTa2.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await ghostHarness2.flush(150);
  gTa2.dispatchEvent(new MockEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true }));
  await ghostHarness2.flush(40);
  assert.strictEqual(gTa2.value, `schedule a ${qComposeOn.composePhrase} `, `Tab must accept full 2-word compose phrase, got "${gTa2.value}"`);
  console.log(`✓ 2-word Ghost Compose & Ctrl+→ / Tab acceptance verified ("${qComposeOn.composePhrase}", "${nComposeNext.composePhrase}", "${nComposeNext2.composePhrase}")`);

  // 12. On-device domain/site style adaptation, cache isolation & 0 FP on autocorrect
  assert.strictEqual(ENG.classifySiteDomain('https://github.com/org/repo'), 'tech');
  assert.strictEqual(ENG.classifySiteDomain('mail.google.com'), 'work');
  assert.strictEqual(ENG.classifySiteDomain('web.telegram.org'), 'chat');
  assert.strictEqual(ENG.classifySiteDomain('example.org'), '');
  const semView = ENG.createSemanticViewFromNeuralLm(model);
  const techBias = ENG.computeDomainStyleLogitBias(semView, 'tech', 'bug', 'en', null);
  const workBias = ENG.computeDomainStyleLogitBias(semView, 'work', 'invoice', 'en', null);
  const chatBias = ENG.computeDomainStyleLogitBias(semView, 'chat', 'awesome', 'en', null);
  assert(techBias > 0 && techBias <= ENG.T9_WEIGHTS.DOMAIN_STYLE_MAX_LOGIT_BIAS, `Invalid techBias=${techBias}`);
  assert(workBias > 0 && workBias <= ENG.T9_WEIGHTS.DOMAIN_STYLE_MAX_LOGIT_BIAS, `Invalid workBias=${workBias}`);
  assert(chatBias > 0 && chatBias <= ENG.T9_WEIGHTS.DOMAIN_STYLE_MAX_LOGIT_BIAS, `Invalid chatBias=${chatBias}`);

  const qDomOff = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 're',
    prev2Word: 'send',
    prevWord: 'the',
    leftContext: ['please', 'send', 'the'],
    siteHost: 'mail.google.com',
    siteStyleAdaptation: false,
    limit: 5
  });
  const qDomWork = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 're',
    prev2Word: 'send',
    prevWord: 'the',
    leftContext: ['please', 'send', 'the'],
    siteHost: 'mail.google.com',
    siteStyleAdaptation: true,
    limit: 5
  });
  const qDomTech = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 're',
    prev2Word: 'send',
    prevWord: 'the',
    leftContext: ['please', 'send', 'the'],
    siteHost: 'github.com',
    siteStyleAdaptation: true,
    limit: 5
  });
  assert.strictEqual(qDomWork.cached, false, 'siteStyleAdaptation=true must not hit false cache entry');
  assert.strictEqual(qDomTech.cached, false, 'Different domain profile must use distinct cache key');
  assert(qDomWork.suggestions.includes('report'), `Expected mail.google.com style to surface "report", got ${JSON.stringify(qDomWork.suggestions)}`);
  assert.strictEqual(qDomOff.ok, true);

  const acDomain = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_AUTOCORRECT',
    word: 'form',
    prevWord: 'the',
    siteHost: 'github.com',
    siteStyleAdaptation: true
  });
  assert.strictEqual(acDomain.autocorrect, null, 'Domain style adaptation must never affect T9_AUTOCORRECT');
  console.log(`✓ Domain style adaptation & cache isolation verified (tech=${techBias.toFixed(2)}, work=${workBias.toFixed(2)}, chat=${chatBias.toFixed(2)})`);

  // 13. Session Vocabulary & userDict synergy in T9_NEXT_WORD
  const nSess = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'документацию',
    prevWord: 'для',
    sessionWords: [{ word: 'Константин', count: 3, isProper: true }],
    limit: 5
  });
  const sessIdx = nSess.suggestions.indexOf('Константина');
  assert(sessIdx !== -1, `Expected Session Vocab declension "Константина" in T9_NEXT_WORD, got ${JSON.stringify(nSess.suggestions)}`);
  assert.strictEqual(nSess.suggestionSources[sessIdx], 'session', 'Expected source tag "session"');

  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_USER_DICT_ADD', word: 'промптинг' }, undefined, ADMIN_UI);
  const nUd = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'нужно',
    prevWord: 'изучить',
    topicWords: ['промптинг', 'модель'],
    limit: 5
  });
  const udIdx = nUd.suggestions.indexOf('промптинг');
  assert(udIdx !== -1, `Expected userDict word "промптинг" in T9_NEXT_WORD, got ${JSON.stringify(nUd.suggestions)}`);
  assert.strictEqual(nUd.suggestionSources[udIdx], 'userDict', 'Expected source tag "userDict"');
  console.log('✓ Session Vocabulary & userDict synergy in T9_NEXT_WORD verified');

  // 14. Options UI toggles (#opt-ghost-compose & #opt-site-style-adaptation)
  assert(optionsHtml.includes('id="opt-ghost-compose"'), 'options.html missing #opt-ghost-compose');
  assert(optionsHtml.includes('id="opt-site-style-adaptation"'), 'options.html missing #opt-site-style-adaptation');
  const ghostToggle = optDoc.getElementById('opt-ghost-compose');
  const styleToggle = optDoc.getElementById('opt-site-style-adaptation');
  assert.strictEqual(ghostToggle.checked, true);
  assert.strictEqual(styleToggle.checked, true);
  ghostToggle.checked = false;
  ghostToggle.dispatchEvent(new MockEvent('change', { bubbles: true }));
  styleToggle.checked = false;
  styleToggle.dispatchEvent(new MockEvent('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(sharedStorage.ghostCompose, false, '#opt-ghost-compose must persist ghostCompose=false');
  assert.strictEqual(sharedStorage.siteStyleAdaptation, false, '#opt-site-style-adaptation must persist siteStyleAdaptation=false');
  console.log('✓ Options UI #opt-ghost-compose & #opt-site-style-adaptation verified');

  console.log('\nALL NEURAL RERANKER TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('NEURAL RERANKER TEST FAILED:', err);
  process.exitCode = 1;
});
