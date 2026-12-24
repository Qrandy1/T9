'use strict';

const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI } = require('./helpers/mock_sender');
const vm = require('vm');
const assert = require('assert');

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

function createBgEnv(sharedStorage, sharedIDB) {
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
  const sharedStorage = {
    autocorrectAggressiveness: 'normal',
    yoMode: 'force',
    keyboardProximity: true,
    hyphenSupport: true,
    ignoreUppercase: true,
    minAutocorrectLength: 3,
    learningEnabled: true,
    userBoosts: {
      проблемочка: 6,
      приветосик: 3
    },
    userBoostTimestamps: {
      проблемочка: Date.now() - 180 * 86400000, // 180 days ago (stale)
      приветосик: Date.now() - 1000 // just now (fresh)
    },
    userBigrams: [
      ['доброго', 'вечерочка', 1, Date.now() - 120 * 86400000]
    ]
  };
  const sharedIDB = createMockIndexedDB();
  const env = createBgEnv(sharedStorage, sharedIDB);
  const send = (m, sender) => env.clientChrome.runtime.sendMessage(m, undefined, sender);

  const stats = await send({ type: 'T9_STATS', waitSymSpell: true }, ADMIN_UI);
  assert.strictEqual(stats.ok, true);

  // 1. Modal infinitive & Russian case ranking
  const modalQ = await send({ type: 'T9_QUERY', prefix: 'сд', prevWord: 'хочу', limit: 5 });
  assert.strictEqual(modalQ.suggestions[0], 'сделать', `Expected 'сделать' top-1 after 'хочу', got ${modalQ.suggestions}`);

  const genQ = await send({ type: 'T9_QUERY', prefix: 'про', prevWord: 'без', limit: 5 });
  assert(genQ.suggestions.slice(0, 2).includes('проблем'), `Expected 'проблем' in top-2 after 'без', got ${genQ.suggestions}`);

  const ctxQ = await send({ type: 'T9_QUERY', prefix: 'г', prev2Word: 'в', prevWord: 'новом', limit: 5 });
  assert(ctxQ.suggestions.slice(0, 3).includes('году'), `Expected 'году' in top-3 after 'в новом', got ${ctxQ.suggestions}`);

  // 2. Grammar helper & T9_WEIGHTS frozen sanity check directly on engine
  const eng = env.bgCtx.T9_ENGINE;
  assert(eng.T9_WEIGHTS && Object.isFrozen(eng.T9_WEIGHTS), 'T9_ENGINE.T9_WEIGHTS must be a frozen weights registry');
  assert(env.bgCtx.T9_WEIGHTS === eng.T9_WEIGHTS, 'globalThis.T9_WEIGHTS must match T9_ENGINE.T9_WEIGHTS');
  assert(Object.keys(eng.T9_WEIGHTS).length >= 300, 'T9_WEIGHTS must contain centralized scoring weights');
  assert(eng.getRuGrammarCaseMultiplier('', 'хочу', 'сделать') > 2.0, 'Modal infinitive trigger must boost сделать');
  const datProj = eng.getRuGrammarCaseMultiplier('', 'по', 'проекту');
  const nomProj = eng.getRuGrammarCaseMultiplier('', 'по', 'проект');
  assert(datProj > nomProj, `Expected dative 'по проекту' (${datProj}) > 'по проект' (${nomProj})`);

  // 3. Sublinear boost + recency decay check (deterministic via ctx.nowMs)
  const fixedNow = 1700000000000;
  const decayNow = eng.computeRecencyDecay(fixedNow, 30, 0.35, fixedNow);
  const decayOld = eng.computeRecencyDecay(fixedNow - 180 * 86400000, 30, 0.35, fixedNow);
  assert(decayNow > 0.99 && decayOld < 0.40, `Expected recency decay drop: now=${decayNow}, old=${decayOld}`);

  // Verify ctx.nowMs controls recency scoring deterministically inside collectPrefixMatches
  const baseIdx = vm.runInContext('searchIndex', env.bgCtx);
  const baseCtx = vm.runInContext('getEngineContext()', env.bgCtx);
  const tsBoost = sharedStorage.userBoostTimestamps['проблемочка'];
  const getWordScore = (res, w) => {
    const idxW = res.words.indexOf(w);
    return idxW >= 0 ? res.scores[idxW] : 0;
  };
  const freshRes = eng.collectPrefixMatches(baseIdx, 'проблем', 'проблем', 10, {}, { ...baseCtx, nowMs: tsBoost });
  const staleRes = eng.collectPrefixMatches(baseIdx, 'проблем', 'проблем', 10, {}, { ...baseCtx, nowMs: tsBoost + 180 * 86400000 });
  const freshRes2 = eng.collectPrefixMatches(baseIdx, 'проблем', 'проблем', 10, {}, { ...baseCtx, nowMs: tsBoost });
  const freshBoostScore = getWordScore(freshRes, 'проблемочка');
  const staleBoostScore = getWordScore(staleRes, 'проблемочка');
  const freshBoostScore2 = getWordScore(freshRes2, 'проблемочка');
  assert(
    freshBoostScore > staleBoostScore && freshBoostScore === freshBoostScore2,
    `ctx.nowMs must deterministically control boost recency: fresh=${freshBoostScore}, stale=${staleBoostScore}, repeat=${freshBoostScore2}`
  );

  // Stale boost (6 hits, 180 days ago) should NOT beat high-frequency case-matched 'проблем' after 'без'
  assert.notStrictEqual(genQ.suggestions[0], 'проблемочка', 'Stale boost should decay and not overpower "без проблем"');

  // 4. Unified queryNextWordSuggestions: stale count=1 bigram must NOT beat "доброго -> времени суток"
  const nextStale = await send({ type: 'T9_NEXT_WORD', prevWord: 'доброго', limit: 5 });
  assert(nextStale.suggestions.length >= 2, 'Expected next-word suggestions');
  assert.strictEqual(
    nextStale.suggestions[0],
    'времени суток',
    `Expected stale count=1 bigram not to beat 'времени суток', got ${JSON.stringify(nextStale.suggestions)}`
  );

  // Repeat fresh user bigram -> now repeated fresh user bigram should win top spot
  await send({ type: 'T9_COMMIT_WORD', word: 'вечерочка', prevWord: 'доброго' });
  await send({ type: 'T9_COMMIT_WORD', word: 'вечерочка', prevWord: 'доброго' });
  const nextFresh = await send({ type: 'T9_NEXT_WORD', prevWord: 'доброго', limit: 5 });
  assert.strictEqual(
    nextFresh.suggestions[0],
    'вечерочка',
    `Expected repeated fresh user bigram 'вечерочка' at top-1, got ${JSON.stringify(nextFresh.suggestions)}`
  );

  // 5. Targeted cache invalidation: unrelated queries stay cached when unrelated bigram is committed
  const warmA = await send({ type: 'T9_QUERY', prefix: 'при', limit: 5 });
  assert.strictEqual(warmA.cached, false);
  const hitA = await send({ type: 'T9_QUERY', prefix: 'при', limit: 5 });
  assert.strictEqual(hitA.cached, true);

  const warmRel = await send({ type: 'T9_QUERY', prefix: 'мо', prevWord: 'как', limit: 5 });
  assert.strictEqual(warmRel.cached, false);

  await send({ type: 'T9_COMMIT_WORD', word: 'дела', prevWord: 'как' });

  const afterUnrelated = await send({ type: 'T9_QUERY', prefix: 'при', limit: 5 });
  assert.strictEqual(afterUnrelated.cached, true, 'Unrelated query "при" should stay cached after committing "как дела"!');

  const afterRelated = await send({ type: 'T9_QUERY', prefix: 'мо', prevWord: 'как', limit: 5 });
  assert.strictEqual(afterRelated.cached, false, 'Query involving prevWord="как" should be evicted after "как дела"!');

  // 6. queryAutocorrectOnly fast-path & real-word/yo/split preservation
  const acCommon = await send({ type: 'T9_AUTOCORRECT', word: 'привет', prevWord: '' });
  assert.strictEqual(acCommon.autocorrect, null);
  const acYo = await send({ type: 'T9_AUTOCORRECT', word: 'еще', prevWord: '' });
  assert.strictEqual(acYo.autocorrect, 'ещё');
  const acReal = await send({ type: 'T9_AUTOCORRECT', word: 'кок', prevWord: 'привет' });
  assert.strictEqual(acReal.autocorrect, 'как');
  const acSplit = await send({ type: 'T9_AUTOCORRECT', word: 'незнаю', prevWord: '' });
  assert.strictEqual(acSplit.autocorrect, 'не знаю');

  // 7. Topic stop-word filtering in content.js
  assert(sources['content.js'].includes('TOPIC_STOP_WORDS'), 'Expected TOPIC_STOP_WORDS in content.js');
  assert(/\bcontextKey\s*===\s*ctxKey\b/.test(sources['content.js']), 'Expected contextKey-stabilized topicCacheState');

  // 8. Modern dict layer & livelier RU/EN starter bigrams/trigrams
  assert(stats.totalWords > 570000, `Expected modern_dict overlay to grow totalWords > 570000, got ${stats.totalWords}`);
  assert(stats.starterBigramKeys >= 1000, `Expected >= 1000 starter bigrams, got ${stats.starterBigramKeys}`);
  assert(stats.starterTrigramKeys >= 200, `Expected >= 200 starter trigrams, got ${stats.starterTrigramKeys}`);

  for (const modWord of ['браузер', 'ютуб', 'госуслуги', 'фича', 'автозамена', 'скриншот', 'чекни', 'кубернетес', 'typescript', 'kubernetes', 'autocorrect']) {
    const q = await send({ type: 'T9_QUERY', prefix: modWord.slice(0, -1), limit: 10 });
    assert(q.suggestions.includes(modWord), `Expected modern word '${modWord}' in prefix results for '${modWord.slice(0, -1)}', got ${JSON.stringify(q.suggestions)}`);
  }

  const qBrauz = await send({ type: 'T9_QUERY', prefix: 'брауз', limit: 5 });
  assert(qBrauz.suggestions.includes('браузер'), `Expected boosted 'браузер' in top-5 for 'брауз', got ${JSON.stringify(qBrauz.suggestions)}`);

  const nwSlushay = await send({ type: 'T9_NEXT_WORD', prevWord: 'слушай', limit: 5 });
  assert(nwSlushay.suggestions.includes('тут'), `Expected 'тут' for 'слушай', got ${JSON.stringify(nwSlushay.suggestions)}`);

  const nwQuick = await send({ type: 'T9_NEXT_WORD', prevWord: 'quick', limit: 5 });
  assert(nwQuick.suggestions.includes('question'), `Expected 'question' for 'quick', got ${JSON.stringify(nwQuick.suggestions)}`);

  const nwBrowser = await send({ type: 'T9_NEXT_WORD', prevWord: 'browser', limit: 5 });
  assert(nwBrowser.suggestions.includes('extension'), `Expected 'extension' for 'browser', got ${JSON.stringify(nwBrowser.suggestions)}`);

  const triSk = await send({ type: 'T9_NEXT_WORD', prev2Word: 'скинь', prevWord: 'мне', limit: 5 });
  assert(triSk.suggestions.includes('ссылку'), `Expected starter trigram 'ссылку' for 'скинь мне', got ${JSON.stringify(triSk.suggestions)}`);

  const triLet = await send({ type: 'T9_NEXT_WORD', prev2Word: 'let', prevWord: 'me', limit: 5 });
  assert.strictEqual(triLet.suggestions[0], 'know', `Expected starter trigram 'know' at top-1 for 'let me', got ${JSON.stringify(triLet.suggestions)}`);

  const triPrefix = await send({ type: 'T9_QUERY', prefix: 'д', prev2Word: 'у', prevWord: 'тебя', limit: 5 });
  assert.strictEqual(triPrefix.suggestions[0], 'дела', `Expected starter trigram prefix 'дела' top-1 for 'у тебя д', got ${JSON.stringify(triPrefix.suggestions)}`);

  const triEnPrefix = await send({ type: 'T9_QUERY', prefix: 'k', prev2Word: 'let', prevWord: 'me', limit: 5 });
  assert.strictEqual(triEnPrefix.suggestions[0], 'know', `Expected starter trigram prefix 'know' top-1 for 'let me k', got ${JSON.stringify(triEnPrefix.suggestions)}`);

  // 9. Named scorer registry & disabledScorers ablation isolation (does not pollute queryCache)
  assert.strictEqual(typeof eng.listRegisteredScorers, 'function', 'Expected T9_ENGINE.listRegisteredScorers');
  const regScorers = eng.listRegisteredScorers();
  const pipelines = new Set(regScorers.map((s) => s.pipeline));
  assert(pipelines.has('prefix') && pipelines.has('fuzzy') && pipelines.has('next_word'), `Expected prefix/fuzzy/next_word pipelines, got ${Array.from(pipelines)}`);
  assert(regScorers.length >= 20, `Expected >= 20 registered scorers, got ${regScorers.length}`);

  const baseGrammarQ = await send({ type: 'T9_QUERY', prefix: 'сд', prevWord: 'хочу', limit: 5 });
  assert.strictEqual(baseGrammarQ.suggestions[0], 'сделать');
  const ablatedQ = await send({
    type: 'T9_QUERY',
    prefix: 'сд',
    prevWord: 'хочу',
    limit: 5,
    disabledScorers: ['prefix.grammar_morph', 'prefix.ngram_context', 'prefix.neural_rerank']
  });
  assert.strictEqual(ablatedQ.cached, false, 'Queries with disabledScorers must bypass queryCache');
  const afterAblatedQ = await send({ type: 'T9_QUERY', prefix: 'сд', prevWord: 'хочу', limit: 5 });
  assert.strictEqual(afterAblatedQ.suggestions[0], 'сделать', 'Ablated query must not pollute cached production ranking');

  // 10. Holdout dataset schema & train_neural_lm.py >=5-gram decontamination filter check
  const holdKsr = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'holdout', 'ksr.json'), 'utf8'));
  const holdPred = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'holdout', 'predict.json'), 'utf8'));
  assert(Array.isArray(holdKsr.sentences) && holdKsr.sentences.length >= 150, `Expected >= 150 holdout KSR sentences, got ${holdKsr.sentences && holdKsr.sentences.length}`);
  assert(Array.isArray(holdPred.cases) && holdPred.cases.length >= 300, `Expected >= 300 holdout Predict cases, got ${holdPred.cases && holdPred.cases.length}`);
  assert.strictEqual(holdKsr.decontamination && holdKsr.decontamination.devOverlapCount, 0, 'Holdout KSR must have 0 dev 5-gram overlaps');
  assert.strictEqual(holdPred.decontamination && holdPred.decontamination.devOverlapCount, 0, 'Holdout Predict must have 0 dev 5-gram overlaps');
  const trainPy = fs.readFileSync(path.join(ROOT, 'scripts', 'train_neural_lm.py'), 'utf8');
  assert(
    trainPy.includes('load_benchmark_5grams') && trainPy.includes('filter_benchmark_contaminated_sentences'),
    'train_neural_lm.py must include >=5-gram dev+holdout decontamination filter'
  );

  console.log('✓ Modal infinitives, Russian cases & sublinear recency decay verified');
  console.log('✓ Unified queryNextWordSuggestions scoring (stale count=1 vs repeated fresh) verified');
  console.log('✓ Targeted queryCache invalidation (unrelated preserved, pair evicted) verified');
  console.log('✓ queryAutocorrectOnly fast-path + ё/real-word/split preserved');
  console.log('✓ content.js topic stop-words and word-boundary topic caching verified');
  console.log('✓ Modern word overlay, expanded bigrams, and starter trigrams verified');
  console.log(`✓ Named scorer pipeline registry (${regScorers.length} scorers) & ablation cache isolation verified`);
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exitCode = 1;
});
