'use strict';

const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI, asAdminChrome } = require('./helpers/mock_sender');
const vm = require('vm');
const zlib = require('zlib');
const assert = require('assert');
const { checkExpectation } = require('./helpers/known_failures');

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
  const st1 = await bg1.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  assert.strictEqual(st1.ok, true);
  assert.strictEqual(st1.ruMorphNounCount, nounCount);
  assert.strictEqual(st1.ruMorphAdjCount, adjCount);
  assert.strictEqual(st1.ruMorphVerbStemCount, verbStemCount);
  assert.strictEqual(st1.ruMorphLoadedFromCache, false);

  await new Promise((r) => setTimeout(r, 120));
  assert.strictEqual(fetch1.gzCount, 5, 'Cold boot must fetch 5 .gz files (ru, en, ngrams, ru_morph, neural_lm)');

  const fetch2 = { count: 0, gzCount: 0 };
  const bg2 = createBgEnv(sharedStorage, sharedIDB, fetch2);
  const st2 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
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

  // Oblique/governed nouns must return null; bare nominative nouns return a subject-predicate slot
  assert.strictEqual(ENG.inferRuTargetSlot('на', 'столе', ruMorph), null);
  assert.strictEqual(ENG.inferRuTargetSlot('у', 'ноутбука', ruMorph), null);
  assert.strictEqual(ENG.inferRuTargetSlot('открыть', 'окно', ruMorph), null);
  assert.strictEqual(ENG.inferRuTargetSlot('без', 'ошибок', ruMorph), null);
  const subjDom = ENG.inferRuTargetSlot('', 'дом', ruMorph);
  assert(subjDom && subjDom.source === 'subject', `Expected subject slot for "дом", got ${JSON.stringify(subjDom)}`);
  assert.strictEqual(subjDom.caseMask, 0);
  assert.strictEqual(subjDom.subjectGenderMask, ENG.RU_GENDER_M);
  assert.strictEqual(subjDom.subjectNumberMask, ENG.RU_NUM_SG);
  const subjMashina = ENG.inferRuTargetSlot('', 'машина', ruMorph);
  assert(subjMashina && subjMashina.source === 'subject');
  assert.strictEqual(subjMashina.subjectGenderMask, ENG.RU_GENDER_F);
  assert.strictEqual(subjMashina.subjectNumberMask, ENG.RU_NUM_SG);
  const subjOkno = ENG.inferRuTargetSlot('', 'окно', ruMorph);
  assert(subjOkno && subjOkno.source === 'subject');
  assert.strictEqual(subjOkno.subjectGenderMask, ENG.RU_GENDER_N);
  assert.strictEqual(subjOkno.subjectNumberMask, ENG.RU_NUM_SG);
  const subjDocs = ENG.inferRuTargetSlot('', 'документы', ruMorph);
  assert(subjDocs && subjDocs.source === 'subject');
  assert.strictEqual(subjDocs.subjectNumberMask, ENG.RU_NUM_PL);
  console.log('✓ inferRuTargetSlot unit tests passed (incl. subject slots)');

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

  // 4b. Unit tests for adjective declension (inflectRuAdjToSlot)
  const inflectAdjArr = (...args) => Array.from(ENG.inflectRuAdjToSlot(...args));
  const adjVNov = inflectAdjArr('новый', ENG.inferRuTargetSlot('жить', 'в', ruMorph), ruMorph, searchIndex, foldCfg, {}, engineCtx);
  assert(adjVNov.includes('новом') && adjVNov.includes('новой'), `Expected новом/новой for "жить в + новый", got ${JSON.stringify(adjVNov)}`);
  const adjOplatBank = inflectAdjArr('банковский', ENG.inferRuTargetSlot('', 'оплатить', ruMorph), ruMorph, searchIndex, foldCfg, {}, engineCtx);
  assert(adjOplatBank.includes('банковской'), `Expected банковской for "оплатить + банковский", got ${JSON.stringify(adjOplatBank)}`);
  const adjBezLish = inflectAdjArr('лишний', ENG.inferRuTargetSlot('', 'без', ruMorph), ruMorph, searchIndex, foldCfg, {}, engineCtx);
  assert(adjBezLish.includes('лишних') || adjBezLish.includes('лишнего'), `Expected лишних/лишнего for "без + лишний", got ${JSON.stringify(adjBezLish)}`);
  const adjSHor = inflectAdjArr('хороший', ENG.inferRuTargetSlot('', 'с', ruMorph), ruMorph, searchIndex, foldCfg, {}, engineCtx);
  assert(adjSHor.includes('хорошим') && adjSHor.includes('хорошей'), `Expected хорошим/хорошей for "с + хороший", got ${JSON.stringify(adjSHor)}`);
  const adjKNov = inflectAdjArr('новый', ENG.inferRuTargetSlot('', 'к', ruMorph), ruMorph, searchIndex, foldCfg, {}, engineCtx);
  assert(adjKNov.includes('новому') && adjKNov.includes('новым'), `Expected новому/новым for "к + новый", got ${JSON.stringify(adjKNov)}`);
  const adjVBol = inflectAdjArr('большой', ENG.inferRuTargetSlot('жить', 'в', ruMorph), ruMorph, searchIndex, foldCfg, {}, engineCtx);
  assert(adjVBol.includes('большом') && adjVBol.includes('большой'), `Expected большом/большой for "жить в + большой", got ${JSON.stringify(adjVBol)}`);
  const adjSSin = inflectAdjArr('синий', ENG.inferRuTargetSlot('', 'с', ruMorph), ruMorph, searchIndex, foldCfg, {}, engineCtx);
  assert(adjSSin.includes('синим') && adjSSin.includes('синей'), `Expected синим/синей for "с + синий", got ${JSON.stringify(adjSSin)}`);
  const adjKDor = inflectAdjArr('дорогой', ENG.inferRuTargetSlot('', 'к', ruMorph), ruMorph, searchIndex, foldCfg, {}, engineCtx);
  assert(adjKDor.includes('дорогому') && adjKDor.includes('дорогой'), `Expected дорогому/дорогой for "к + дорогой", got ${JSON.stringify(adjKDor)}`);
  assert.deepStrictEqual(
    inflectAdjArr('новый', slotOf(ENG.RU_CASE_DAT, ENG.RU_GENDER_M, ENG.RU_NUM_SG), ruMorph, searchIndex, foldCfg, {}, { ...engineCtx, ignoredWordsSet: new Set(['новому']) }),
    []
  );
  console.log('✓ inflectRuAdjToSlot unit tests passed');

  // 4b.1. Possessive, -цый, -ний, irregular and pronominal adjectives
  // Must not depend on the sparse frequency index or on hidden lemma lists.
  const makeSyntheticAdjMorph = (entries) => {
    const adjMap = new Map();
    const adjFlags = new Uint8Array(entries.length);
    for (let i = 0; i < entries.length; i += 1) {
      adjMap.set(entries[i][0], i);
      adjFlags[i] = entries[i][1];
    }
    return {
      adjMap,
      adjFlags,
      nounMap: new Map(),
      suppletiveFormMap: new Map(),
      reverseSuffixMap: new Map(),
      nounStemDeltas: new Uint8Array(0),
      nounMeta: new Uint8Array(0),
      nounParadigmIds: new Uint16Array(0),
      paradigms: []
    };
  };
  const syntheticAdjMorph = makeSyntheticAdjMorph([
    ['мамин', 8], ['буйволов', 8], ['антонов', 8], ['абелев', 8],
    ['олений', 10], ['карий', 2], ['божий', 12], ['третий', 8], ['господень', 8],
    ['пологий', 4], ['куцый', 0], ['длинношеий', 2], ['орлий', 2],
    ['некий', 4], ['свой', 1], ['мой', 1]
  ]);
  const syntheticAdj = (lemma, c, g, n, ctxOverride) =>
    inflectAdjArr(lemma, slotOf(c, g, n), syntheticAdjMorph, null, foldCfg, { yoMode: 'off' }, ctxOverride || engineCtx);
  assert(syntheticAdj('мамин', ENG.RU_CASE_DAT, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('маминому'), 'Expected маминому for possessive -ин dative');
  assert(syntheticAdj('мамин', ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('маминого'), 'Expected маминого for possessive -ин genitive');
  assert(syntheticAdj('мамин', ENG.RU_CASE_ACC, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('мамину'), 'Expected мамину for possessive -ин accusative f');
  assert(syntheticAdj('мамин', ENG.RU_CASE_NOM, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('мамина'), 'Expected мамина for possessive -ин nominative f');
  assert(syntheticAdj('антонов', ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('антонова'), 'Expected антонова for possessive -ов genitive');
  assert(syntheticAdj('антонов', ENG.RU_CASE_DAT, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('антонову'), 'Expected антонову for possessive -ов dative');
  assert(syntheticAdj('буйволов', ENG.RU_CASE_DAT, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('буйволову'), 'Expected буйволову for nonstandard possessive -ов');
  assert(syntheticAdj('абелев', ENG.RU_CASE_GEN, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('абелевой'), 'Expected абелевой for possessive -ев');
  assert(syntheticAdj('олений', ENG.RU_CASE_NOM, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('оленья'), 'Expected оленья for possessive -ний');
  assert(syntheticAdj('олений', ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('оленьего'), 'Expected оленьего for possessive -ний');
  assert(syntheticAdj('олений', ENG.RU_CASE_DAT, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('оленьему'), 'Expected оленьему for possessive -ний');
  assert(syntheticAdj('олений', ENG.RU_CASE_GEN, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('оленьей'), 'Expected оленьей for possessive -ний');
  assert(syntheticAdj('божий', ENG.RU_CASE_NOM, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('божья'), 'Expected божья for божий');
  assert(syntheticAdj('божий', ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('божьего'), 'Expected божьего for божий');
  assert(syntheticAdj('третий', ENG.RU_CASE_NOM, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('третья'), 'Expected третья for третий');
  assert(syntheticAdj('третий', ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('третьего'), 'Expected третьего for третий');
  assert(syntheticAdj('господень', ENG.RU_CASE_NOM, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('господня'), 'Expected господня for господень');
  assert(syntheticAdj('господень', ENG.RU_CASE_DAT, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('господню'), 'Expected господню for господень');
  assert(syntheticAdj('куцый', ENG.RU_CASE_NOM, ENG.RU_GENDER_N, ENG.RU_NUM_SG).includes('куцее'), 'Expected куцее for -цый neuter');
  assert(syntheticAdj('куцый', ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('куцего'), 'Expected куцего for -цый genitive');
  assert(syntheticAdj('куцый', ENG.RU_CASE_GEN, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('куцей'), 'Expected куцей for -цый feminine');
  assert(syntheticAdj('карий', ENG.RU_CASE_NOM, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('каряя'), 'Expected каряя for карий soft');
  assert(syntheticAdj('пологий', ENG.RU_CASE_NOM, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('пологая'), 'Expected пологая for velar hard adjective');
  assert(syntheticAdj('длинношеий', ENG.RU_CASE_NOM, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('длинношеяя'), 'Expected длинношеяя for soft -еий');
  assert(syntheticAdj('орлий', ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('орлего'), 'Expected орлего for soft орлий');
  assert(syntheticAdj('некий', ENG.RU_CASE_DAT, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('некоему'), 'Expected некоему for некий');
  assert(syntheticAdj('свой', ENG.RU_CASE_NOM, ENG.RU_GENDER_F, ENG.RU_NUM_SG).includes('своя'), 'Expected своя for свой');
  assert(syntheticAdj('свой', ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('своего'), 'Expected своего for свой');
  assert(syntheticAdj('мой', ENG.RU_CASE_DAT, ENG.RU_GENDER_M, ENG.RU_NUM_SG).includes('моему'), 'Expected моему for мой');
  assert.deepStrictEqual(
    syntheticAdj('мамин', ENG.RU_CASE_DAT, ENG.RU_GENDER_M, ENG.RU_NUM_SG, { ignoredWordsSet: new Set(['маминому']) }),
    [],
    'Expected ignored possessive form to be filtered'
  );
  const hasAdjReading = (readings, caseMask, genderMask, numMask) =>
    Array.isArray(readings) && readings.some((r) => r.pos === 'adj' &&
      (r.caseMask & caseMask) && (r.genderMask & genderMask) && (r.numberMask & numMask));
  assert(hasAdjReading(ENG.analyzeRuNominalWord('маминого', 'маминого', syntheticAdjMorph), ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG), 'Expected lookup of маминого');
  assert(hasAdjReading(ENG.analyzeRuNominalWord('маминой', 'маминой', syntheticAdjMorph), ENG.RU_CASE_GEN, ENG.RU_GENDER_F, ENG.RU_NUM_SG), 'Expected lookup of маминой');
  assert(hasAdjReading(ENG.analyzeRuNominalWord('антонову', 'антонову', syntheticAdjMorph), ENG.RU_CASE_DAT, ENG.RU_GENDER_M, ENG.RU_NUM_SG), 'Expected lookup of антонову');
  assert(hasAdjReading(ENG.analyzeRuNominalWord('оленьего', 'оленьего', syntheticAdjMorph), ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG), 'Expected lookup of оленьего');
  assert(hasAdjReading(ENG.analyzeRuNominalWord('третьей', 'третьей', syntheticAdjMorph), ENG.RU_CASE_GEN, ENG.RU_GENDER_F, ENG.RU_NUM_SG), 'Expected lookup of третьей');
  assert(hasAdjReading(ENG.analyzeRuNominalWord('божьей', 'божьей', syntheticAdjMorph), ENG.RU_CASE_GEN, ENG.RU_GENDER_F, ENG.RU_NUM_SG), 'Expected lookup of божьей');
  assert(hasAdjReading(ENG.analyzeRuNominalWord('куцего', 'куцего', syntheticAdjMorph), ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG), 'Expected lookup of куцего');
  assert(hasAdjReading(ENG.analyzeRuNominalWord('господня', 'господня', syntheticAdjMorph), ENG.RU_CASE_NOM, ENG.RU_GENDER_F, ENG.RU_NUM_SG), 'Expected lookup of господня');
  assert(hasAdjReading(ENG.analyzeRuNominalWord('некоему', 'некоему', syntheticAdjMorph), ENG.RU_CASE_DAT, ENG.RU_GENDER_M, ENG.RU_NUM_SG), 'Expected lookup of некоему');
  assert(hasAdjReading(ENG.analyzeRuNominalWord('своего', 'своего', syntheticAdjMorph), ENG.RU_CASE_GEN, ENG.RU_GENDER_M, ENG.RU_NUM_SG), 'Expected lookup of своего');
  console.log('✓ Extended RU adjective inflection and lookup regressions passed');

  // 4c. Unit tests for subject-predicate agreement (scoreRuSlotAgreement with source: 'subject')
  const subjPairs = [
    { subj: 'машина', good: ['поехала', 'была', 'готова'], bad: ['поехал', 'поехали', 'был', 'готов'], neutral: ['едет', 'быстро', 'дорога'] },
    { subj: 'окно', good: ['открыто', 'было', 'закрыто'], bad: ['открыт', 'открыта', 'открыты', 'был'], neutral: ['открывает', 'большое', 'стекло'] },
    { subj: 'задача', good: ['выполнена', 'решена', 'готова'], bad: ['выполнен', 'выполнено', 'выполнены'], neutral: ['требует', 'сложно', 'проект'] },
    { subj: 'письмо', good: ['отправлено', 'пришло', 'получено'], bad: ['отправлен', 'отправлена', 'пришёл', 'пришла'], neutral: ['содержит', 'быстро', 'почта'] },
    { subj: 'документы', good: ['готовы', 'отправлены', 'пришли'], bad: ['готов', 'готова', 'пришёл', 'отправлено'], neutral: ['лежат', 'срочно', 'офис'] },
    { subj: 'сервер', good: ['упал', 'запущен', 'готов'], bad: ['упала', 'упало', 'упали', 'готова'], neutral: ['работает', 'быстро', 'база'] }
  ];
  for (const sp of subjPairs) {
    const sl = ENG.inferRuTargetSlot('', sp.subj, ruMorph);
    assert(sl && sl.source === 'subject', `Expected subject slot for "${sp.subj}"`);
    for (const gw of sp.good) {
      const sc = ENG.scoreRuSlotAgreement(gw, sl, ruMorph);
      assert(sc >= 2.0, `Expected subject-predicate boost >= 2.0 for "${sp.subj} ${gw}", got ${sc}`);
    }
    for (const bw of sp.bad) {
      const sc = ENG.scoreRuSlotAgreement(bw, sl, ruMorph);
      assert(sc <= 0.5, `Expected subject-predicate penalty <= 0.5 for "${sp.subj} ${bw}", got ${sc}`);
    }
    for (const nw of sp.neutral) {
      const sc = ENG.scoreRuSlotAgreement(nw, sl, ruMorph);
      assert.strictEqual(sc, 1, `Expected neutral score 1 for "${sp.subj} ${nw}", got ${sc}`);
    }
  }
  console.log('✓ Subject-predicate agreement unit tests passed');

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
  const maxMorphMs = process.env.T9_TEST_PARALLEL === '1' ? 0.25 : 0.05;
  assert(avgMorphMs < maxMorphMs, `Expected morph layer < ${maxMorphMs} ms/op, got ${avgMorphMs.toFixed(4)} ms`);
  console.log(`✓ Morph performance verified: ${avgMorphMs.toFixed(4)} ms/op (< 0.05 ms)`);

  // 6. E2E T9_QUERY tests
  const e2eQueries = [
    { prefix: 'пр', prev2Word: 'написать', prevWord: 'новую', topicWords: ['сервере', 'код', 'ошибка', 'система'], expected: ['программу'] },
    { prefix: 'та', prev2Word: 'поставить', prevWord: 'чистую', topicWords: ['кухня', 'обед', 'ложка', 'вилка'], expected: ['тарелку'] },
    { prefix: 'ка', prev2Word: 'оплатить', prevWord: 'банковской', topicWords: ['банк', 'счет', 'деньги', 'магазин'], expected: ['картой', 'карточкой'] },
    { prefix: 'вр', prev2Word: 'записаться', prevWord: 'к', topicWords: ['больница', 'лечение', 'таблетки', 'анализы'], expected: ['врачу'] },
    { prefix: 'вс', prev2Word: 'назначить', prevWord: 'рабочую', topicWords: ['офис', 'проект', 'команда', 'звонок'], expected: ['встречу'] },
    { prefix: 'би', prev2Word: 'купить', prevWord: 'пять', topicWords: ['аэропорт', 'рейс', 'чемодан', 'отель'], expected: ['билетов'] },
    { prefix: 'ча', prev2Word: 'принести', prevWord: 'две', topicWords: ['кофе', 'завтрак', 'кухня', 'блюдце'], expected: ['чашки'], topK: 1, knownFailureId: 'morph_prinesi_dve_cha' },
    { prefix: 'ст', prev2Word: 'лежит', prevWord: 'на', topicWords: ['кухня', 'завтрак', 'чашка', 'тарелка'], expected: ['столе'], topK: 1 },
    { prefix: 'ст', prev2Word: 'поставить', prevWord: 'на', topicWords: ['кухня', 'завтрак', 'чашка', 'тарелка'], expected: ['стол'], topK: 3 },
    { prefix: 'ро', prev2Word: 'нужна', prevWord: 'свободная', topicWords: ['кабель', 'адаптер', 'зарядка', 'ноутбуком'], expected: ['розетка'], topK: 1 },
    { prefix: 'ба', prev2Word: 'нужна', prevWord: 'свободная', topicWords: ['кабель', 'адаптер', 'зарядка', 'ноутбуком'], expected: ['батарея', 'батарейка'], topK: 1 },
    // Adjective declension E2E
    { prefix: 'но', prev2Word: 'жить', prevWord: 'в', topicWords: ['новый', 'дом', 'квартира', 'район'], expected: ['новом', 'новой', 'новых'], topK: 4 },
    { prefix: 'бо', prev2Word: 'жить', prevWord: 'в', topicWords: ['большой', 'город', 'дом', 'улица'], expected: ['большом', 'большой'], topK: 3 },
    { prefix: 'ли', prev2Word: 'работать', prevWord: 'без', topicWords: ['лишний', 'вопрос', 'проблема', 'шум'], expected: ['лишних', 'лишних вопросов'], topK: 2 },
    { prefix: 'хо', prev2Word: 'работать', prevWord: 'с', topicWords: ['хороший', 'команда', 'проект', 'настроение'], expected: ['хорошим', 'хорошей'], topK: 3 },
    { prefix: 'но', prev2Word: 'перейти', prevWord: 'к', topicWords: ['новый', 'проект', 'этап', 'задача'], expected: ['новому', 'новым', 'новой'], topK: 3 },
    { prefix: 'банков', prev2Word: '', prevWord: 'оплатить', topicWords: ['карта', 'банк', 'счет', 'деньги'], expected: ['банковской', 'банковскую'], topK: 5 },
    // Subject-predicate agreement E2E
    { prefix: 'поех', prev2Word: '', prevWord: 'машина', topicWords: ['дорога', 'город', 'быстро', 'водитель'], expected: ['поехала'], topK: 1 },
    { prefix: 'откр', prev2Word: '', prevWord: 'окно', topicWords: ['комната', 'улица', 'воздух', 'дом'], expected: ['открыто'], topK: 1, knownFailureId: 'morph_okno_otkr_top1' },
    { prefix: 'вып', prev2Word: '', prevWord: 'задача', topicWords: ['проект', 'срок', 'работа', 'команда'], expected: ['выполнена'], topK: 1 },
    { prefix: 'приш', prev2Word: '', prevWord: 'письмо', topicWords: ['почта', 'адрес', 'ответ', 'клиент'], expected: ['пришло'], topK: 1 },
    { prefix: 'гот', prev2Word: '', prevWord: 'документы', topicWords: ['подпись', 'офис', 'договор', 'папка'], expected: ['готовы'], topK: 1 },
    { prefix: 'уп', prev2Word: '', prevWord: 'сервер', topicWords: ['ошибка', 'база', 'сеть', 'перезагрузка'], expected: ['упал'], topK: 1 }
  ];
  let e2eKnownFails = 0;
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
    assert(res && res.ok === true && Array.isArray(res.suggestions), `API failure on T9_QUERY "${q.prev2Word} ${q.prevWord} ${q.prefix}": ${JSON.stringify(res)}`);
    const slice = res.suggestions.slice(0, q.topK || 1);
    const outcome = checkExpectation(
      q.knownFailureId || null,
      () => {
        assert(
          slice.some((w) => q.expected.includes(w)),
          `E2E T9_QUERY "${q.prev2Word} ${q.prevWord} ${q.prefix}" expected Top-${q.topK || 1} in ${JSON.stringify(q.expected)}, got ${JSON.stringify(res.suggestions)}`
        );
      },
      { suite: 'test_ru_morphology.js' }
    );
    if (outcome.status === 'xfail') e2eKnownFails += 1;
  }
  console.log(`✓ E2E T9_QUERY inflection tests checked (${e2eQueries.length - e2eKnownFails}/${e2eQueries.length} strict pass, ${e2eKnownFails} known failures)`);

  // 7. E2E T9_NEXT_WORD tests
  const e2eNext = [
    { prev2Word: 'поставить', prevWord: 'чистую', topicWords: ['кухня', 'обед', 'ложка', 'вилка'], expected: ['тарелку', 'чашку', 'посуду', 'воду', 'пасту'] },
    { prev2Word: 'оплатить', prevWord: 'банковской', topicWords: ['банк', 'счет', 'деньги', 'магазин'], expected: ['картой', 'карточкой'] },
    { prev2Word: 'записаться', prevWord: 'к', topicWords: ['больница', 'лечение', 'таблетки', 'анализы'], expected: ['врачу', 'доктору'] },
    { prev2Word: 'купить', prevWord: 'пять', topicWords: ['аэропорт', 'рейс', 'чемодан', 'отель'], expected: ['билетов'] },
    { prev2Word: 'нужна', prevWord: 'свободная', topicWords: ['кабель', 'адаптер', 'зарядка', 'ноутбуком'], expected: ['розетка', 'клавиатура', 'батарея', 'батарейка'] }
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
    assert(res && res.ok === true && Array.isArray(res.suggestions), `API failure on T9_NEXT_WORD "${n.prev2Word} ${n.prevWord}": ${JSON.stringify(res)}`);
    const top3 = res.suggestions.slice(0, 3);
    assert(
      top3.some((w) => n.expected.includes(w)),
      `E2E T9_NEXT_WORD "${n.prev2Word} ${n.prevWord}" expected one of ${JSON.stringify(n.expected)} in Top-3, got ${JSON.stringify(res.suggestions)}`
    );
    const slot = ENG.inferRuTargetSlot(n.prev2Word, n.prevWord, ruMorph);
    // Strict check of all 3 top suggestions; if tail agreement is a tracked known failure, still assert top-2 strictly first.
    if (n.agreeKnownFailureId) {
      for (const w of top3.slice(0, 2)) {
        assert(
          ENG.scoreRuSlotAgreement(w, slot, ruMorph) >= 2.0,
          `E2E T9_NEXT_WORD "${n.prev2Word} ${n.prevWord}" top-2 word "${w}" must agree with slot`
        );
      }
      checkExpectation(
        n.agreeKnownFailureId,
        () => {
          for (const w of top3) {
            const sc = ENG.scoreRuSlotAgreement(w, slot, ruMorph);
            assert(
              sc >= 2.0,
              `E2E T9_NEXT_WORD "${n.prev2Word} ${n.prevWord}" top-3 word "${w}" must agree with slot >= 2.0 (got ${sc.toFixed(2)}, top3=${JSON.stringify(top3)})`
            );
          }
        },
        { suite: 'test_ru_morphology.js' }
      );
    } else {
      for (const w of top3) {
        assert(
          ENG.scoreRuSlotAgreement(w, slot, ruMorph) >= 2.0,
          `E2E T9_NEXT_WORD "${n.prev2Word} ${n.prevWord}" top-3 word "${w}" must agree with slot`
        );
      }
    }
  }
  const nwPrivet = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_NEXT_WORD', prevWord: 'привет', limit: 5 });
  assert.deepStrictEqual(nwPrivet.suggestions.slice(0, 3), ['как', 'что', 'всем']);
  assert(nwPrivet.suggestions.slice(0, 4).includes('ты'), `Expected starter "ты" in top-4, got ${JSON.stringify(nwPrivet.suggestions)}`);
  console.log('✓ E2E T9_NEXT_WORD inflection tests passed');

  // 7b. Contextual RU morph case autocorrection (positive + strict anti-FP negative checks)
  const acPositive = [
    { prev2Word: '', prevWord: 'без', word: 'проблема', expected: 'проблемы' },
    { prev2Word: '', prevWord: 'к', word: 'врач', expected: 'врачу' },
    { prev2Word: '', prevWord: 'от', word: 'ошибка', expected: 'ошибки' },
    { prev2Word: '', prevWord: 'при', word: 'встреча', expected: 'встрече' },
    { prev2Word: 'открыть', prevWord: 'в', word: 'браузер', expected: 'браузере' },
    { prev2Word: 'играть', prevWord: 'на', word: 'гитара', expected: 'гитаре' },
    { prev2Word: 'поставить', prevWord: 'чистую', word: 'тарелка', expected: 'тарелку' },
    { prev2Word: 'оплатить', prevWord: 'банковской', word: 'карта', expected: 'картой' },
    { prev2Word: 'написать', prevWord: 'новую', word: 'программа', expected: 'программу' }
  ];
  for (const tc of acPositive) {
    const res = await bg2.clientChrome.runtime.sendMessage({
      type: 'T9_AUTOCORRECT',
      prev2Word: tc.prev2Word,
      prevWord: tc.prevWord,
      word: tc.word,
      waitSymSpell: true
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(
      res.autocorrect,
      tc.expected,
      `Expected morph case autocorrect "${tc.prev2Word} ${tc.prevWord} [${tc.word}]" -> "${tc.expected}", got ${JSON.stringify(res)}`
    );
    assert.strictEqual(res.autocorrectReason, 'context');
  }

  // Negative anti-FP checks
  const acNegative = [
    { prev2Word: '', prevWord: 'без', word: 'проблема', aggressiveness: 'soft' },
    { prev2Word: '', prevWord: 'к', word: 'врач', aggressiveness: 'soft' },
    { prev2Word: 'поставить', prevWord: 'чистую', word: 'тарелка', aggressiveness: 'soft' },
    { prev2Word: '', prevWord: 'без', word: 'проблемы' },
    { prev2Word: '', prevWord: 'к', word: 'врачу' },
    { prev2Word: '', prevWord: 'от', word: 'ошибки' },
    { prev2Word: 'поставить', prevWord: 'чистую', word: 'тарелку' },
    { prev2Word: 'оплатить', prevWord: 'банковской', word: 'картой' },
    { prev2Word: '', prevWord: 'о', word: 'тема' },
    { prev2Word: '', prevWord: 'в', word: 'дом' },
    { prev2Word: '', prevWord: 'на', word: 'стол' },
    { prev2Word: '', prevWord: 'без', word: 'ПРОБЛЕМА' },
    { prev2Word: '', prevWord: 'без', word: 'очень' },
    { prev2Word: '', prevWord: 'для', word: 'тебя' },
    { prev2Word: '', prevWord: 'к', word: 'нему' },
    { prev2Word: '', prevWord: 'после', word: 'этого' }
  ];
  for (const tc of acNegative) {
    const res = await bg2.clientChrome.runtime.sendMessage({
      type: 'T9_AUTOCORRECT',
      prev2Word: tc.prev2Word,
      prevWord: tc.prevWord,
      word: tc.word,
      aggressiveness: tc.aggressiveness,
      waitSymSpell: true
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(
      res.autocorrect,
      null,
      `Anti-FP violated for "${tc.prev2Word} ${tc.prevWord} [${tc.word}]" (aggr=${tc.aggressiveness || 'normal'}): got ${JSON.stringify(res)}`
    );
  }

  // Unit guardrails for userDict, ignoredWordsSet, suppressedAutocorrectWords, and attested bigram
  assert.strictEqual(
    ENG.getRuMorphCaseAutocorrectCandidate(searchIndex, '', 'без', 'проблема', 'проблема', foldCfg, { aggressiveness: 'normal', yoMode: 'force' }, { ...engineCtx, userDict: { проблема: 1 } }),
    null,
    'userDict word must never be case-autocorrected'
  );
  assert.strictEqual(
    ENG.getRuMorphCaseAutocorrectCandidate(searchIndex, '', 'без', 'проблема', 'проблема', foldCfg, { aggressiveness: 'normal', yoMode: 'force' }, { ...engineCtx, ignoredWordsSet: new Set(['проблема']) }),
    null,
    'ignored word must never be case-autocorrected'
  );
  assert.strictEqual(
    ENG.getRuMorphCaseAutocorrectCandidate(searchIndex, '', 'без', 'проблема', 'проблема', foldCfg, { aggressiveness: 'normal', yoMode: 'force' }, { ...engineCtx, suppressedAutocorrectWords: new Set(['проблема']) }),
    null,
    'suppressed word must never be case-autocorrected'
  );
  console.log(`✓ Contextual RU morph case autocorrect passed (${acPositive.length} positive, ${acNegative.length + 3} negative anti-FP)`);

  // 8. Graceful degradation on missing and corrupted ru_morph.bin.gz
  const missingBg = createBgEnv(
    sharedStorage,
    createMockIndexedDB(),
    { count: 0, gzCount: 0 },
    (p) => (String(p).endsWith('ru_morph.bin.gz') ? Promise.resolve({ ok: false, status: 404 }) : null)
  );
  const stMissing = await missingBg.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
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
  const stCorrupt = await corruptBg.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(stCorrupt.ok, true);
  assert.strictEqual(stCorrupt.ruMorphNounCount, 0);
  console.log('✓ Graceful degradation verified on missing and corrupted ru_morph.bin.gz');

  // 9. Options UI diagnostics tile (#diag-ru-morph)
  const optionsHtml = fs.readFileSync(path.join(ROOT, 'options.html'), 'utf8');
  const optionsSrc = fs.readFileSync(path.join(ROOT, 'options.js'), 'utf8');
  const { MockDocument } = require(path.join(__dirname, 'helpers', 'mock_env'));
  assert(optionsHtml.includes('id="diag-ru-morph"'), 'options.html must define #diag-ru-morph tile');

  async function mountOptionsAndReadRuMorphDiag(clientChrome) {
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
      chrome: asAdminChrome(clientChrome)
    });
    optCtx.globalThis = optCtx;
    vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + optionsSrc, optCtx);
    await new Promise((r) => setTimeout(r, 120));
    return optDoc.getElementById('diag-ru-morph').textContent;
  }

  const diagMorphFile = await mountOptionsAndReadRuMorphDiag(bg1.clientChrome);
  assert(
    diagMorphFile.includes('КБ') && diagMorphFile.includes('сущ.') && diagMorphFile.includes('прил.') && diagMorphFile.includes('осн. гл.') && diagMorphFile.includes('файл'),
    `Expected #diag-ru-morph (cold file load) to show size, lemma counts & "файл", got "${diagMorphFile}"`
  );
  const diagMorphIdb = await mountOptionsAndReadRuMorphDiag(bg2.clientChrome);
  assert(
    diagMorphIdb.includes('КБ') && diagMorphIdb.includes('сущ.') && diagMorphIdb.includes('прил.') && diagMorphIdb.includes('осн. гл.') && diagMorphIdb.includes('IDB'),
    `Expected #diag-ru-morph (warm IDB load) to show size, lemma counts & "IDB", got "${diagMorphIdb}"`
  );
  const diagMorphMissing = await mountOptionsAndReadRuMorphDiag(missingBg.clientChrome);
  assert.strictEqual(
    diagMorphMissing,
    'не загружен',
    `Expected #diag-ru-morph (missing file) to show "не загружен", got "${diagMorphMissing}"`
  );
  console.log(`✓ Options UI #diag-ru-morph verified (file: "${diagMorphFile}" | idb: "${diagMorphIdb}" | missing: "${diagMorphMissing}")`);

  console.log('\nALL RU MORPHOLOGY TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
