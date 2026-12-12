'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const assert = require('assert');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const sources = {};
for (const f of ['languages.js', 'settings.js', 'engine.js', 'background.js']) {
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
  const storageListeners = [];
  const bgMessageListeners = [];

  const makeChrome = (isBg) => ({
    runtime: {
      lastError: null,
      getURL: (r) => path.join(ROOT, r),
      onMessage: { addListener: (fn) => { if (isBg) bgMessageListeners.push(fn); } },
      onInstalled: { addListener() {} },
      sendMessage(msg, cb) {
        return new Promise((resolve) => {
          let settled = false;
          const finish = (resp) => {
            if (settled) return;
            settled = true;
            const out = clone(resp);
            if (typeof cb === 'function') cb(out);
            resolve(out);
          };
          for (const fn of bgMessageListeners) fn(msg, {}, finish);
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
    Float64Array, Float32Array, Int32Array, Int8Array, Uint16Array, Uint8Array, DataView,
    Blob, Response, DecompressionStream,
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
  // 1. Validate binary format & budget of data/ru_morph.bin.gz
  const morphGzPath = path.join(ROOT, 'data', 'ru_morph.bin.gz');
  assert(fs.existsSync(morphGzPath), 'data/ru_morph.bin.gz must exist');
  const gzBuf = fs.readFileSync(morphGzPath);
  assert(gzBuf.byteLength <= 250 * 1024, `ru_morph.bin.gz must be <= 250 KB, got ${(gzBuf.byteLength / 1024).toFixed(1)} KB`);

  const rawBuf = zlib.gunzipSync(gzBuf);
  assert(rawBuf.byteLength <= 3 * 1024 * 1024, `Uncompressed morph buffer must be <= 3 MB, got ${(rawBuf.byteLength / 1024).toFixed(1)} KB`);
  assert.strictEqual(rawBuf.slice(0, 4).toString('ascii'), 'T9RM', 'Header magic must be T9RM');

  const dv = new DataView(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
  const version = dv.getUint16(4, true);
  const paradigmCount = dv.getUint16(6, true);
  const nounCount = dv.getInt32(8, true);
  const adjCount = dv.getInt32(12, true);
  const verbStemCount = dv.getInt32(16, true);
  const exactVerbCount = dv.getInt32(20, true);
  const stringsByteLen = dv.getInt32(24, true);

  assert.strictEqual(version, 1, 'Morph version must be 1');
  assert(paradigmCount >= 200, `Expected >= 200 paradigms, got ${paradigmCount}`);
  assert(nounCount >= 20000, `Expected >= 20,000 noun lemmas, got ${nounCount}`);
  assert(adjCount >= 5000, `Expected >= 5,000 adj lemmas, got ${adjCount}`);
  assert(verbStemCount >= 1500, `Expected >= 1,500 verb stems, got ${verbStemCount}`);
  assert.strictEqual(
    32 + stringsByteLen + nounCount * 4 + adjCount + verbStemCount * 3 + exactVerbCount * 3,
    rawBuf.byteLength,
    'Binary section lengths must sum to total size'
  );
  assert(!/\bUint32Array\b/.test(sources['engine.js']) && !/\bUint32Array\b/.test(sources['background.js']), 'No Uint32Array allowed in runtime');
  console.log(`✓ Binary format verified (${(gzBuf.byteLength / 1024).toFixed(1)} KB gz, ${(rawBuf.byteLength / 1024).toFixed(1)} KB raw, nouns=${nounCount}, adjs=${adjCount}, verbStems=${verbStemCount})`);

  // 2. IndexedDB cold-start cache verification
  const sharedStorage = {
    learningEnabled: true,
    yoMode: 'force',
    suggestMinChars: 1,
    nextWordPrediction: true,
    semanticRerank: true,
    autocorrectTypos: true,
    autocorrectAggressiveness: 'normal'
  };
  const sharedIDB = createMockIndexedDB();
  const fetch1 = { count: 0, gzCount: 0 };

  const bg1 = createBgEnv(sharedStorage, sharedIDB, fetch1);
  const st1 = await bg1.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true });
  assert.strictEqual(st1.ok, true);
  assert.strictEqual(st1.ruMorphNounCount, nounCount);
  assert.strictEqual(st1.ruMorphAdjCount, adjCount);
  assert.strictEqual(st1.ruMorphVerbStemCount, verbStemCount);
  assert.strictEqual(st1.ruMorphLoadedFromCache, false);

  await new Promise((r) => setTimeout(r, 120));
  assert.strictEqual(fetch1.gzCount, 5, 'Cold boot must fetch 5 .gz files (ru, en, ngrams, embeddings, ru_morph)');

  const fetch2 = { count: 0, gzCount: 0 };
  const bg2 = createBgEnv(sharedStorage, sharedIDB, fetch2);
  const st2 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true });
  assert.strictEqual(st2.ok, true);
  assert.strictEqual(fetch2.gzCount, 0, 'Warm IDB wake-up must fetch 0 .gz files');
  assert.strictEqual(st2.ruMorphLoadedFromCache, true, 'ruMorph must restore from IndexedDB cache');
  assert.strictEqual(st2.ruMorphNounCount, nounCount);
  console.log(`✓ IndexedDB cold-start cache verified (${st2.ruMorphNounCount} nouns, 0 .gz fetches)`);

  // 3. Unit tests for inferRuTargetSlot
  const ENG = vm.runInContext('ENGINE', bg2.bgCtx);
  const ruMorph = vm.runInContext('ruMorph', bg2.bgCtx);
  const searchIndex = vm.runInContext('searchIndex', bg2.bgCtx);
  const foldCfg = vm.runInContext('FOLD_CFG', bg2.bgCtx);
  const engineCtx = vm.runInContext('getEngineContext()', bg2.bgCtx);

  // Strict prepositions
  assert.strictEqual(ENG.inferRuTargetSlot('', 'без', ruMorph).primaryCase, ENG.RU_CASE_GEN);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'для', ruMorph).primaryCase, ENG.RU_CASE_GEN);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'к', ruMorph).primaryCase, ENG.RU_CASE_DAT);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'при', ruMorph).primaryCase, ENG.RU_CASE_PRE);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'над', ruMorph).primaryCase, ENG.RU_CASE_INS);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'про', ruMorph).primaryCase, ENG.RU_CASE_ACC);

  // Double prepositions disambiguated by prev2
  assert.strictEqual(ENG.inferRuTargetSlot('лежит', 'на', ruMorph).primaryCase, ENG.RU_CASE_PRE);
  assert.strictEqual(ENG.inferRuTargetSlot('поставить', 'на', ruMorph).primaryCase, ENG.RU_CASE_ACC);
  assert.strictEqual(ENG.inferRuTargetSlot('играть', 'на', ruMorph).primaryCase, ENG.RU_CASE_PRE);
  assert.strictEqual(ENG.inferRuTargetSlot('открыть', 'в', ruMorph).primaryCase, ENG.RU_CASE_PRE);
  assert.strictEqual(ENG.inferRuTargetSlot('успеть', 'на', ruMorph).primaryCase, ENG.RU_CASE_ACC);
  assert.strictEqual(ENG.inferRuTargetSlot('спасибо', 'за', ruMorph).primaryCase, ENG.RU_CASE_ACC);
  assert.strictEqual(ENG.inferRuTargetSlot('сидеть', 'за', ruMorph).primaryCase, ENG.RU_CASE_INS);
  assert.strictEqual(ENG.inferRuTargetSlot('лежит', 'под', ruMorph).primaryCase, ENG.RU_CASE_INS);
  assert.strictEqual(ENG.inferRuTargetSlot('поставить', 'под', ruMorph).primaryCase, ENG.RU_CASE_ACC);

  // Verbs across tenses/persons & predicatives
  for (const v of ['купить', 'купил', 'куплю', 'покупаю']) {
    const sl = ENG.inferRuTargetSlot('', v, ruMorph);
    assert(sl && (sl.caseMask & ENG.RU_CASE_ACC), `Expected ACC for verb "${v}"`);
  }
  for (const v of ['оплатить', 'оплатил', 'оплачу']) {
    const sl = ENG.inferRuTargetSlot('', v, ruMorph);
    assert(sl && (sl.caseMask & ENG.RU_CASE_ACC) && (sl.caseMask & ENG.RU_CASE_INS), `Expected ACC|INS for "${v}"`);
  }
  for (const v of ['помочь', 'помог', 'помогу']) {
    const sl = ENG.inferRuTargetSlot('', v, ruMorph);
    assert(sl && sl.primaryCase === ENG.RU_CASE_DAT, `Expected DAT for "${v}"`);
  }
  for (const v of ['заниматься', 'занимаюсь', 'занимался']) {
    const sl = ENG.inferRuTargetSlot('', v, ruMorph);
    assert(sl && sl.primaryCase === ENG.RU_CASE_INS, `Expected INS for "${v}"`);
  }
  assert.strictEqual(ENG.inferRuTargetSlot('', 'нужен', ruMorph).genderMask & ENG.RU_GENDER_M, ENG.RU_GENDER_M);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'нужна', ruMorph).genderMask & ENG.RU_GENDER_F, ENG.RU_GENDER_F);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'нужно', ruMorph).isInfinitive, true);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'нужны', ruMorph).numberMask & ENG.RU_NUM_PL, ENG.RU_NUM_PL);

  // Adjectives & ambiguous -ой vs non-ox -ой
  const chistuyu = ENG.inferRuTargetSlot('', 'чистую', ruMorph);
  assert.strictEqual(chistuyu.caseMask, ENG.RU_CASE_ACC);
  assert.strictEqual(chistuyu.genderMask, ENG.RU_GENDER_F);
  assert.strictEqual(chistuyu.numberMask, ENG.RU_NUM_SG);

  const bankovskoy = ENG.inferRuTargetSlot('', 'банковской', ruMorph);
  assert.strictEqual(bankovskoy.genderMask, ENG.RU_GENDER_F);
  assert.strictEqual(bankovskoy.numberMask, ENG.RU_NUM_SG);
  assert.strictEqual(bankovskoy.caseMask & ENG.RU_CASE_NOM, 0, 'Non-ox "банковской" must NOT allow NOM');

  const bolshoy = ENG.inferRuTargetSlot('', 'большой', ruMorph);
  assert((bolshoy.caseMask & ENG.RU_CASE_NOM) && (bolshoy.genderMask & ENG.RU_GENDER_M), 'Ox "большой" allows M NOM');
  assert((bolshoy.caseMask & ENG.RU_CASE_INS) && (bolshoy.genderMask & ENG.RU_GENDER_F), 'Ox "большой" allows F INS');

  // Numerals
  assert.strictEqual(ENG.inferRuTargetSlot('', 'два', ruMorph).genderMask, ENG.RU_GENDER_M | ENG.RU_GENDER_N);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'две', ruMorph).genderMask, ENG.RU_GENDER_F);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'пять', ruMorph).numberMask, ENG.RU_NUM_PL);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'пять', ruMorph).caseMask, ENG.RU_CASE_GEN);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'много', ruMorph).preferPl, true);

  // Intersections prev2 + prev
  const interBank = ENG.inferRuTargetSlot('оплатить', 'банковской', ruMorph);
  assert.strictEqual(interBank.caseMask, ENG.RU_CASE_INS);
  assert.strictEqual(interBank.genderMask, ENG.RU_GENDER_F);
  assert.strictEqual(interBank.numberMask, ENG.RU_NUM_SG);

  const interKHor = ENG.inferRuTargetSlot('к', 'хорошему', ruMorph);
  assert.strictEqual(interKHor.caseMask, ENG.RU_CASE_DAT);
  assert.strictEqual(interKHor.genderMask, ENG.RU_GENDER_M | ENG.RU_GENDER_N);

  const interNaChist = ENG.inferRuTargetSlot('на', 'чистую', ruMorph);
  assert.strictEqual(interNaChist.caseMask, ENG.RU_CASE_ACC);
  assert.strictEqual(interNaChist.genderMask, ENG.RU_GENDER_F);

  const interKNov = ENG.inferRuTargetSlot('к', 'новым', ruMorph);
  assert.strictEqual(interKNov.caseMask, ENG.RU_CASE_DAT);
  assert.strictEqual(interKNov.numberMask, ENG.RU_NUM_PL);

  const interSNov = ENG.inferRuTargetSlot('с', 'новым', ruMorph);
  assert.strictEqual(interSNov.caseMask, ENG.RU_CASE_INS);
  assert.strictEqual(interSNov.genderMask, ENG.RU_GENDER_M | ENG.RU_GENDER_N);

  const interNuzhna = ENG.inferRuTargetSlot('нужна', 'свободная', ruMorph);
  assert.strictEqual(interNuzhna.caseMask, ENG.RU_CASE_NOM);
  assert.strictEqual(interNuzhna.genderMask, ENG.RU_GENDER_F);

  const interVyst = ENG.inferRuTargetSlot('оплатить', 'выставленный', ruMorph);
  assert.strictEqual(interVyst.caseMask, ENG.RU_CASE_ACC);
  assert.strictEqual(interVyst.genderMask, ENG.RU_GENDER_M);

  const interDvaNov = ENG.inferRuTargetSlot('два', 'новых', ruMorph);
  assert.strictEqual(interDvaNov.caseMask, ENG.RU_CASE_GEN);
  assert.strictEqual(interDvaNov.numberMask, ENG.RU_NUM_SG);
  assert.strictEqual(interDvaNov.genderMask, ENG.RU_GENDER_M | ENG.RU_GENDER_N);

  // Plain nouns must return null
  assert.strictEqual(ENG.inferRuTargetSlot('на', 'столе', ruMorph), null);
  assert.strictEqual(ENG.inferRuTargetSlot('у', 'ноутбука', ruMorph), null);
  assert.strictEqual(ENG.inferRuTargetSlot('', 'дом', ruMorph), null);
  console.log('✓ inferRuTargetSlot unit tests passed');

  // 4. Unit tests for inflectRuToSlot
  const slotOf = (cMask, gMask, nMask, extra = {}) => ({
    caseMask: cMask,
    primaryCase: cMask,
    genderMask: gMask || ENG.RU_GENDER_ALL,
    numberMask: nMask || ENG.RU_NUM_SG,
    animacyHint: 3,
    readings: [{ caseMask: cMask, genderMask: gMask || ENG.RU_GENDER_ALL, numberMask: nMask || ENG.RU_NUM_SG, animMask: 3 }],
    useLoc2: Boolean(extra.useLoc2),
    preferPl: Boolean(extra.preferPl)
  });

  const inflectArr = (...args) => Array.from(ENG.inflectRuToSlot(...args));

  // All 6 cases sg & pl for программа
  assert.deepStrictEqual(inflectArr('программа', slotOf(ENG.RU_CASE_NOM, ENG.RU_GENDER_F, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['программа']);
  assert.deepStrictEqual(inflectArr('программа', slotOf(ENG.RU_CASE_GEN, ENG.RU_GENDER_F, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['программы']);
  assert.deepStrictEqual(inflectArr('программа', slotOf(ENG.RU_CASE_DAT, ENG.RU_GENDER_F, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['программе']);
  assert.deepStrictEqual(inflectArr('программа', slotOf(ENG.RU_CASE_ACC, ENG.RU_GENDER_F, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['программу']);
  assert.strictEqual(inflectArr('программа', slotOf(ENG.RU_CASE_INS, ENG.RU_GENDER_F, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx)[0], 'программой');
  assert.deepStrictEqual(inflectArr('программа', slotOf(ENG.RU_CASE_PRE, ENG.RU_GENDER_F, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['программе']);
  assert.deepStrictEqual(inflectArr('программа', slotOf(ENG.RU_CASE_GEN, ENG.RU_GENDER_ALL, ENG.RU_NUM_PL), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['программ']);
  assert.deepStrictEqual(inflectArr('программа', slotOf(ENG.RU_CASE_DAT, ENG.RU_GENDER_ALL, ENG.RU_NUM_PL), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['программам']);
  assert.deepStrictEqual(inflectArr('программа', slotOf(ENG.RU_CASE_INS, ENG.RU_GENDER_ALL, ENG.RU_NUM_PL), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['программами']);
  assert.deepStrictEqual(inflectArr('программа', slotOf(ENG.RU_CASE_PRE, ENG.RU_GENDER_ALL, ENG.RU_NUM_PL), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['программах']);

  // Animacy (врач vs стол)
  assert.deepStrictEqual(inflectArr('врач', slotOf(ENG.RU_CASE_ACC, ENG.RU_GENDER_M, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['врача']);
  assert.deepStrictEqual(inflectArr('врач', slotOf(ENG.RU_CASE_ACC, ENG.RU_GENDER_ALL, ENG.RU_NUM_PL), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['врачей']);
  assert.deepStrictEqual(inflectArr('стол', slotOf(ENG.RU_CASE_ACC, ENG.RU_GENDER_M, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['стол']);
  assert.deepStrictEqual(inflectArr('стол', slotOf(ENG.RU_CASE_ACC, ENG.RU_GENDER_ALL, ENG.RU_NUM_PL), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['столы']);

  // Fleeting vowels
  assert.deepStrictEqual(inflectArr('отец', slotOf(ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['отца']);
  assert.deepStrictEqual(inflectArr('день', slotOf(ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['дня']);
  assert.deepStrictEqual(inflectArr('окно', slotOf(ENG.RU_CASE_GEN, ENG.RU_GENDER_ALL, ENG.RU_NUM_PL), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['окон']);
  assert.deepStrictEqual(inflectArr('чашка', slotOf(ENG.RU_CASE_GEN, ENG.RU_GENDER_ALL, ENG.RU_NUM_PL), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['чашек']);

  // Loc2
  assert.strictEqual(inflectArr('год', ENG.inferRuTargetSlot('в', 'этом', ruMorph), ruMorph, searchIndex, foldCfg, {}, engineCtx)[0], 'году');
  assert.strictEqual(inflectArr('шкаф', ENG.inferRuTargetSlot('в', 'новом', ruMorph), ruMorph, searchIndex, foldCfg, {}, engineCtx)[0], 'шкафу');
  assert.strictEqual(inflectArr('пол', ENG.inferRuTargetSlot('лежит', 'на', ruMorph), ruMorph, searchIndex, foldCfg, {}, engineCtx)[0], 'полу');

  // Indeclinable & Plurale tantum
  assert.deepStrictEqual(inflectArr('кофе', slotOf(ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['кофе']);
  assert.deepStrictEqual(inflectArr('метро', slotOf(ENG.RU_CASE_PRE, ENG.RU_GENDER_N, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['метро']);
  assert.deepStrictEqual(inflectArr('такси', slotOf(ENG.RU_CASE_INS, ENG.RU_GENDER_N, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['такси']);
  assert.deepStrictEqual(inflectArr('деньги', slotOf(ENG.RU_CASE_GEN, ENG.RU_GENDER_ALL, ENG.RU_NUM_PL), ruMorph, searchIndex, foldCfg, {}, engineCtx), ['денег']);

  // Index validation, ignoredWords filtering & strictYoMap restoration
  assert.deepStrictEqual(inflectArr('несуществующееслово', slotOf(ENG.RU_CASE_GEN), ruMorph, searchIndex, foldCfg, {}, engineCtx), []);
  assert.deepStrictEqual(
    inflectArr('тарелка', slotOf(ENG.RU_CASE_ACC, ENG.RU_GENDER_F, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, { ...engineCtx, ignoredWordsSet: new Set(['тарелку']) }),
    []
  );
  const yoInflected = inflectArr('ребенок', slotOf(ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, { yoMode: 'force' }, engineCtx);
  assert.strictEqual(yoInflected[0], 'ребёнка', `Expected yo restoration for ребенок -> ребёнка, got ${JSON.stringify(yoInflected)}`);
  console.log('✓ inflectRuToSlot unit tests passed');

  // 5. Micro-benchmark (< 0.05 ms per operation)
  const warmupSlot = ENG.inferRuTargetSlot('оплатить', 'банковской', ruMorph);
  for (let i = 0; i < 300; i += 1) {
    ENG.inferRuTargetSlot('оплатить', 'банковской', ruMorph);
    ENG.inflectRuToSlot('карта', warmupSlot, ruMorph, searchIndex, foldCfg, {}, engineCtx);
    ENG.scoreRuSlotAgreement('картой', warmupSlot, ruMorph);
  }
  const tPerf0 = performance.now();
  for (let i = 0; i < 3000; i += 1) {
    const sl = ENG.inferRuTargetSlot('оплатить', 'банковской', ruMorph);
    ENG.inflectRuToSlot('карта', sl, ruMorph, searchIndex, foldCfg, {}, engineCtx);
    ENG.scoreRuSlotAgreement('картой', sl, ruMorph);
  }
  const avgMorphMs = (performance.now() - tPerf0) / 3000;
  assert(avgMorphMs < 0.05, `Expected morph layer < 0.05 ms/op, got ${avgMorphMs.toFixed(4)} ms`);
  console.log(`✓ Morph performance verified: ${avgMorphMs.toFixed(4)} ms/op (< 0.05 ms)`);

  // 6. E2E T9_QUERY tests
  const e2eQueries = [
    { prefix: 'пр', prev2Word: 'написать', prevWord: 'новую', topicWords: ['сервере', 'код', 'ошибка', 'система'], expected: ['программу'] },
    { prefix: 'та', prev2Word: 'поставить', prevWord: 'чистую', topicWords: ['кухня', 'обед', 'ложка', 'вилка'], expected: ['тарелку'] },
    { prefix: 'ка', prev2Word: 'оплатить', prevWord: 'банковской', topicWords: ['банк', 'счет', 'деньги', 'магазин'], expected: ['картой', 'карточкой'] },
    { prefix: 'вр', prev2Word: 'записаться', prevWord: 'к', topicWords: ['больница', 'лечение', 'таблетки', 'анализы'], expected: ['врачу'] },
    { prefix: 'вс', prev2Word: 'назначить', prevWord: 'рабочую', topicWords: ['офис', 'проект', 'команда', 'звонок'], expected: ['встречу'] },
    { prefix: 'би', prev2Word: 'купить', prevWord: 'пять', topicWords: ['аэропорт', 'рейс', 'чемодан', 'отель'], expected: ['билетов'] },
    { prefix: 'ча', prev2Word: 'принести', prevWord: 'две', topicWords: ['кофе', 'завтрак', 'кухня', 'блюдце'], expected: ['чашки'] },
    { prefix: 'ст', prev2Word: 'лежит', prevWord: 'на', topicWords: ['кухня', 'завтрак', 'чашка', 'тарелка'], expected: ['столе'], topK: 1 },
    { prefix: 'ст', prev2Word: 'поставить', prevWord: 'на', topicWords: ['кухня', 'завтрак', 'чашка', 'тарелка'], expected: ['стол'], topK: 3 },
    { prefix: 'ро', prev2Word: 'нужна', prevWord: 'свободная', topicWords: ['кабель', 'адаптер', 'зарядка', 'ноутбуком'], expected: ['розетка'], topK: 1 }
  ];
  for (const q of e2eQueries) {
    const res = await bg2.clientChrome.runtime.sendMessage({
      type: 'T9_QUERY',
      prefix: q.prefix,
      prev2Word: q.prev2Word,
      prevWord: q.prevWord,
      topicWords: q.topicWords,
      semanticRerank: true,
      limit: 5
    });
    assert.strictEqual(res.ok, true);
    const slice = res.suggestions.slice(0, q.topK || 1);
    assert(
      slice.some((w) => q.expected.includes(w)),
      `E2E T9_QUERY "${q.prev2Word} ${q.prevWord} ${q.prefix}" expected Top-${q.topK || 1} in ${JSON.stringify(q.expected)}, got ${JSON.stringify(res.suggestions)}`
    );
  }
  console.log(`✓ E2E T9_QUERY inflection tests passed (${e2eQueries.length}/${e2eQueries.length})`);

  // 7. E2E T9_NEXT_WORD tests
  const e2eNext = [
    { prev2Word: 'поставить', prevWord: 'чистую', topicWords: ['кухня', 'обед', 'ложка', 'вилка'], expected: ['тарелку', 'чашку', 'посуду'] },
    { prev2Word: 'оплатить', prevWord: 'банковской', topicWords: ['банк', 'счет', 'деньги', 'магазин'], expected: ['картой', 'карточкой'] },
    { prev2Word: 'записаться', prevWord: 'к', topicWords: ['больница', 'лечение', 'таблетки', 'анализы'], expected: ['врачу', 'доктору'] },
    { prev2Word: 'купить', prevWord: 'пять', topicWords: ['аэропорт', 'рейс', 'чемодан', 'отель'], expected: ['билетов'] },
    { prev2Word: 'нужна', prevWord: 'свободная', topicWords: ['кабель', 'адаптер', 'зарядка', 'ноутбуком'], expected: ['розетка', 'клавиатура', 'батарейка'] }
  ];
  for (const n of e2eNext) {
    const res = await bg2.clientChrome.runtime.sendMessage({
      type: 'T9_NEXT_WORD',
      prev2Word: n.prev2Word,
      prevWord: n.prevWord,
      topicWords: n.topicWords,
      semanticRerank: true,
      limit: 5
    });
    assert.strictEqual(res.ok, true);
    const top3 = res.suggestions.slice(0, 3);
    assert(
      top3.some((w) => n.expected.includes(w)),
      `E2E T9_NEXT_WORD "${n.prev2Word} ${n.prevWord}" expected one of ${JSON.stringify(n.expected)} in Top-3, got ${JSON.stringify(res.suggestions)}`
    );
    const slot = ENG.inferRuTargetSlot(n.prev2Word, n.prevWord, ruMorph);
    for (const w of top3) {
      assert(
        ENG.scoreRuSlotAgreement(w, slot, ruMorph) >= 2.0,
        `E2E T9_NEXT_WORD "${n.prev2Word} ${n.prevWord}" top-3 word "${w}" must agree with slot`
      );
    }
  }
  const nwPrivet = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_NEXT_WORD', prevWord: 'привет', limit: 5 });
  assert.deepStrictEqual(nwPrivet.suggestions.slice(0, 3), ['как', 'что', 'ты']);
  console.log('✓ E2E T9_NEXT_WORD inflection tests passed');

  // 8. Graceful degradation on missing and corrupted ru_morph.bin.gz
  const missingBg = createBgEnv(
    sharedStorage,
    createMockIndexedDB(),
    { count: 0, gzCount: 0 },
    (p) => (String(p).endsWith('ru_morph.bin.gz') ? Promise.resolve({ ok: false, status: 404 }) : null)
  );
  const stMissing = await missingBg.clientChrome.runtime.sendMessage({ type: 'T9_STATS' });
  assert.strictEqual(stMissing.ok, true);
  assert.strictEqual(stMissing.ruMorphNounCount, 0);
  const qMissing = await missingBg.clientChrome.runtime.sendMessage({ type: 'T9_QUERY', prefix: 'прив', limit: 5 });
  assert.strictEqual(qMissing.ok, true);
  assert(qMissing.suggestions.includes('привет'));

  const badGz = zlib.gzipSync(Buffer.from('BADMORPHHEADER01234567890123456789'));
  const corruptBg = createBgEnv(
    sharedStorage,
    createMockIndexedDB(),
    { count: 0, gzCount: 0 },
    (p) => {
      if (!String(p).endsWith('ru_morph.bin.gz')) return null;
      return Promise.resolve({
        ok: true,
        body: new Blob([badGz]).stream(),
        arrayBuffer: () => Promise.resolve(badGz.buffer.slice(badGz.byteOffset, badGz.byteOffset + badGz.byteLength))
      });
    }
  );
  const stCorrupt = await corruptBg.clientChrome.runtime.sendMessage({ type: 'T9_STATS' });
  assert.strictEqual(stCorrupt.ok, true);
  assert.strictEqual(stCorrupt.ruMorphNounCount, 0);
  console.log('✓ Graceful degradation verified on missing and corrupted ru_morph.bin.gz');

  console.log('\nALL RU MORPHOLOGY TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
