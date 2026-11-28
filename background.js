'use strict';

if (typeof globalThis.T9_LANGUAGE_REGISTRY === 'undefined' && typeof importScripts === 'function') {
  importScripts('languages.js');
}
if (typeof globalThis.T9_SETTINGS === 'undefined' && typeof importScripts === 'function') {
  importScripts('settings.js');
}

const REGISTRY = globalThis.T9_LANGUAGE_REGISTRY;
const SETTINGS_MOD = globalThis.T9_SETTINGS;
const COMBINED_PATTERNS = REGISTRY.buildCombinedPatterns(REGISTRY.languages);

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
const BUCKET1_CAP = 32;
const MAX_BIGRAMS = 2000;
const MAX_UNKNOWN_CACHE = 500;
const BOOST_FREQ_WEIGHT = 300000;
const USER_DICT_BASE_WEIGHT = 250000;
const USER_DICT_COUNT_WEIGHT = 100000;

const PURE_LEARNABLE_RE = COMBINED_PATTERNS.learnableWordRe;
const ALNUM_LEARNABLE_RE = new RegExp(`^[${COMBINED_PATTERNS.lowerClass}0-9]+(?:-[${COMBINED_PATTERNS.lowerClass}0-9]+)*$`);

const ALL_FOLD_MAP = Object.create(null);
for (let i = 0; i < REGISTRY.languages.length; i += 1) {
  const fm = REGISTRY.languages[i].foldMap;
  if (fm) {
    for (const k of Object.keys(fm)) {
      ALL_FOLD_MAP[k] = fm[k];
    }
  }
}
const ALL_FOLD_KEYS = Object.keys(ALL_FOLD_MAP);
const ALL_FOLD_RE = ALL_FOLD_KEYS.length > 0 ? new RegExp(`[${ALL_FOLD_KEYS.join('')}]`, 'g') : null;

const DEFAULT_SETTINGS = SETTINGS_MOD.DEFAULT_SETTINGS;

let bgSettings = SETTINGS_MOD.mergeSettings({});
let activeLanguageIds = bgSettings.enabledLanguages.slice();
let indexGeneration = 0;
let indexPromise = null;
let indexPromiseLangKey = '';
let searchIndex = null;

function debugLog(...args) {
  if (bgSettings.debug) {
    console.info('[T9:bg]', ...args);
  }
}
function debugError(...args) {
  if (bgSettings.debug) {
    console.error('[T9:bg]', ...args);
  }
}

// Персональное состояние пользователя (синхронизируется с chrome.storage.local).
let userDataReadyPromise = null;
let userDict = Object.create(null); // { [word]: { word, count, source, addedAt } }
let userDictEntries = []; // [{ word, norm, count, addedAt }]
let ignoredWords = Object.create(null); // { [word]: { word, addedAt } }
let ignoredWordsSet = new Set();
let userBoosts = Object.create(null); // { [word]: number }
let unknownCounts = Object.create(null); // { [word]: number }
let flatBigrams = new Map(); // key: `${prev}\t${next}` -> { prev, next, count, updatedAt }
let bigramsByPrev = new Map(); // key: prev -> Array<{ prev, next, count, updatedAt }>

let saveBoostsTimer = null;
let saveBigramsTimer = null;
let saveUnknownTimer = null;

function rebuildIgnoredWordsCache() {
  const nextSet = new Set();
  const keys = Object.keys(ignoredWords);
  for (let i = 0; i < keys.length; i += 1) {
    const entry = ignoredWords[keys[i]];
    const w = entry && typeof entry.word === 'string' ? entry.word.trim().toLowerCase() : keys[i].trim().toLowerCase();
    if (w) nextSet.add(w);
  }
  ignoredWordsSet = nextSet;
}

function isIgnoredWord(word) {
  if (!word || ignoredWordsSet.size === 0) return false;
  return ignoredWordsSet.has(String(word).trim().toLowerCase());
}

function isLearnableWord(word, allowDigits) {
  if (!word) return false;
  if (!bgSettings.hyphenSupport && word.indexOf('-') !== -1) return false;
  if (allowDigits) return ALNUM_LEARNABLE_RE.test(word);
  return PURE_LEARNABLE_RE.test(word);
}

function getKeyDistance(chA, chB, lang) {
  const map = lang && lang.keyPositions ? lang.keyPositions : null;
  if (!map) return 5;
  const pA = map[chA];
  const pB = map[chB];
  if (!pA || !pB) return 5;
  return Math.hypot(pA[0] - pB[0], pA[1] - pB[1]);
}

function normalizeForSearch(str) {
  if (!ALL_FOLD_RE) return str;
  return str.replace(ALL_FOLD_RE, (ch) => ALL_FOLD_MAP[ch] || ch);
}

function addToIndexMap(map, key, idx) {
  const existing = map.get(key);
  if (existing === undefined) {
    map.set(key, idx);
  } else if (typeof existing === 'number') {
    map.set(key, [existing, idx]);
  } else {
    existing.push(idx);
  }
}

function parseDictionaryText(text, pattern, wordMap, langId, wordLangMap) {
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    const sepIdx = rawLine.lastIndexOf(' ');
    if (sepIdx <= 0) continue;

    const word = rawLine.slice(0, sepIdx).trim().toLowerCase();
    if (!pattern.test(word)) continue;

    const freq = Number(rawLine.slice(sepIdx + 1));
    if (!Number.isFinite(freq) || freq <= 0) continue;

    const prevFreq = wordMap.get(word);
    if (prevFreq === undefined || freq > prevFreq) {
      wordMap.set(word, freq);
      if (wordLangMap && langId) {
        wordLangMap.set(word, langId);
      }
    }
  }
}

function buildSearchIndex(wordMap, activeLangs, wordLangMap) {
  const entries = Array.from(wordMap.entries());
  entries.sort((a, b) => b[1] - a[1]);

  const totalWords = entries.length;
  const words = new Array(totalWords);
  const norms = new Array(totalWords);
  const freqs = new Float64Array(totalWords);
  const wordLangs = new Array(totalWords);
  const exactWordSet = new Set();

  const buckets1 = new Map();
  const buckets2 = new Map();
  const buckets3 = new Map();
  const normToIndices = new Map();
  const del1Map = new Map();
  const strictYoMap = new Map();

  const langsWithFold = (activeLangs || []).filter((lang) => lang.foldRe);
  const ambiguousSet = new Set();
  for (let l = 0; l < langsWithFold.length; l += 1) {
    for (const form of langsWithFold[l].ambiguousFoldSet) {
      ambiguousSet.add(form);
    }
  }

  for (let i = 0; i < totalWords; i += 1) {
    const word = entries[i][0];
    const norm = normalizeForSearch(word);
    words[i] = word;
    norms[i] = norm;
    freqs[i] = entries[i][1];
    wordLangs[i] = wordLangMap ? (wordLangMap.get(word) || '') : '';
    exactWordSet.add(word);

    addToIndexMap(normToIndices, norm, i);

    if (langsWithFold.length > 0 && word !== norm && !ambiguousSet.has(norm)) {
      const eFreq = wordMap.get(norm) || 0;
      const yoFreq = freqs[i];
      if (!strictYoMap.has(norm) && (eFreq === 0 || yoFreq >= eFreq * 0.25)) {
        strictYoMap.set(norm, word);
      }
    }

    const p1 = norm[0];
    let b1 = buckets1.get(p1);
    if (!b1) {
      b1 = [];
      buckets1.set(p1, b1);
    }
    if (b1.length < BUCKET1_CAP) {
      b1.push(i);
    }

    const p2 = norm.slice(0, 2);
    let b2 = buckets2.get(p2);
    if (!b2) {
      b2 = [];
      buckets2.set(p2, b2);
    }
    b2.push(i);

    if (norm.length >= 3) {
      const p3 = norm.slice(0, 3);
      let b3 = buckets3.get(p3);
      if (!b3) {
        b3 = [];
        buckets3.set(p3, b3);
      }
      b3.push(i);
    }

    for (let j = 0; j < norm.length; j += 1) {
      if (j > 0 && norm[j] === norm[j - 1]) continue;
      const delKey = norm.slice(0, j) + norm.slice(j + 1);
      addToIndexMap(del1Map, delKey, i);
    }
  }

  for (let l = 0; l < langsWithFold.length; l += 1) {
    const curated = langsWithFold[l].curatedStrictFoldForms || [];
    for (let i = 0; i < curated.length; i += 1) {
      const strictWord = curated[i];
      const baseForm = normalizeForSearch(strictWord);
      if (!ambiguousSet.has(baseForm)) {
        strictYoMap.set(baseForm, strictWord);
      }
    }
  }

  return {
    totalWords,
    words,
    norms,
    freqs,
    wordLangs,
    exactWordSet,
    buckets1,
    buckets2,
    buckets3,
    normToIndices,
    del1Map,
    strictYoMap
  };
}

function rebuildUserDictCache() {
  const list = [];
  const keys = Object.keys(userDict);
  for (let i = 0; i < keys.length; i += 1) {
    const entry = userDict[keys[i]];
    if (!entry || typeof entry.word !== 'string') continue;
    list.push({
      word: entry.word,
      norm: normalizeForSearch(entry.word),
      count: Number(entry.count) || 1,
      source: entry.source || 'manual',
      addedAt: Number(entry.addedAt) || 0
    });
  }
  userDictEntries = list;
}

function rebuildBigramCache(rawList) {
  flatBigrams = new Map();
  bigramsByPrev = new Map();

  if (!Array.isArray(rawList)) return;

  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!Array.isArray(item) || item.length < 3) continue;
    const prev = String(item[0] || '').toLowerCase();
    const next = String(item[1] || '').toLowerCase();
    const count = Number(item[2]) || 1;
    const updatedAt = Number(item[3]) || 0;
    if (!prev || !next || count <= 0) continue;

    const record = { prev, next, count, updatedAt };
    flatBigrams.set(`${prev}\t${next}`, record);
    let bucket = bigramsByPrev.get(prev);
    if (!bucket) {
      bucket = [];
      bigramsByPrev.set(prev, bucket);
    }
    bucket.push(record);
  }

  for (const bucket of bigramsByPrev.values()) {
    bucket.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
  }
}

function loadUserData() {
  if (userDataReadyPromise) {
    return userDataReadyPromise;
  }

  userDataReadyPromise = new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      resolve();
      return;
    }

    chrome.storage.local.get(
      {
        ...DEFAULT_SETTINGS,
        userDict: {},
        ignoredWords: {},
        userBoosts: {},
        userBigrams: [],
        unknownCounts: {}
      },
      (items) => {
        bgSettings = SETTINGS_MOD.mergeSettings(items);
        activeLanguageIds = bgSettings.enabledLanguages.slice();
        if (items && typeof items.userDict === 'object' && !Array.isArray(items.userDict)) {
          userDict = { ...items.userDict };
        }
        if (items && typeof items.ignoredWords === 'object' && !Array.isArray(items.ignoredWords)) {
          ignoredWords = { ...items.ignoredWords };
        }
        if (items && typeof items.userBoosts === 'object' && !Array.isArray(items.userBoosts)) {
          userBoosts = { ...items.userBoosts };
        }
        if (items && typeof items.unknownCounts === 'object' && !Array.isArray(items.unknownCounts)) {
          unknownCounts = { ...items.unknownCounts };
        }
        rebuildUserDictCache();
        rebuildIgnoredWordsCache();
        rebuildBigramCache(items ? items.userBigrams : []);
        resolve();
      }
    );
  });

  return userDataReadyPromise;
}

function persistUserDictImmediate() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  chrome.storage.local.set({ userDict: { ...userDict } });
}

function schedulePersistBoosts() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveBoostsTimer) clearTimeout(saveBoostsTimer);
  saveBoostsTimer = setTimeout(() => {
    saveBoostsTimer = null;
    chrome.storage.local.set({ userBoosts: { ...userBoosts } });
  }, 200);
}

function schedulePersistUnknown() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveUnknownTimer) clearTimeout(saveUnknownTimer);
  saveUnknownTimer = setTimeout(() => {
    saveUnknownTimer = null;
    const keys = Object.keys(unknownCounts);
    if (keys.length > MAX_UNKNOWN_CACHE) {
      const trimmed = Object.create(null);
      const keep = keys.slice(keys.length - MAX_UNKNOWN_CACHE);
      for (let i = 0; i < keep.length; i += 1) {
        trimmed[keep[i]] = unknownCounts[keep[i]];
      }
      unknownCounts = trimmed;
    }
    chrome.storage.local.set({ unknownCounts: { ...unknownCounts } });
  }, 250);
}

function serializeBigrams() {
  const arr = [];
  for (const rec of flatBigrams.values()) {
    arr.push([rec.prev, rec.next, rec.count, rec.updatedAt]);
  }
  return arr;
}

function schedulePersistBigrams() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveBigramsTimer) clearTimeout(saveBigramsTimer);
  saveBigramsTimer = setTimeout(() => {
    saveBigramsTimer = null;
    chrome.storage.local.set({ userBigrams: serializeBigrams() });
  }, 250);
}

async function loadDictionaries(targetLangIds) {
  const startedAt = performance.now();
  const cleanIds = REGISTRY.normalizeEnabledLanguages(targetLangIds);
  const activeLangs = REGISTRY.getActiveLanguages(cleanIds);

  const texts = await Promise.all(
    activeLangs.map(async (lang) => {
      const resp = await fetch(chrome.runtime.getURL(lang.dictPath));
      if (!resp.ok) {
        throw new Error(`Failed to fetch dictionary ${lang.id} (${lang.dictPath}): ${resp.status}`);
      }
      return resp.text();
    })
  );

  const wordMap = new Map();
  const wordLangMap = new Map();
  const langCounts = Object.create(null);
  let prevTotal = 0;

  for (let i = 0; i < activeLangs.length; i += 1) {
    const lang = activeLangs[i];
    parseDictionaryText(texts[i], lang.wordPattern, wordMap, lang.id, wordLangMap);
    langCounts[lang.id] = wordMap.size - prevTotal;
    prevTotal = wordMap.size;
  }

  const index = buildSearchIndex(wordMap, activeLangs, wordLangMap);
  index.activeLangIds = cleanIds.slice();
  index.activeLangSet = new Set(cleanIds);
  index.activeLangs = activeLangs;
  index.langCounts = langCounts;
  index.ruWords = langCounts.ru || 0;
  index.enWords = langCounts.en || 0;
  index.loadTimeMs = performance.now() - startedAt;

  debugLog(
    `[T9] Индекс готов (${cleanIds.join(',')}): ${index.totalWords} слов, SymSpell ключей: ${index.del1Map.size}, за ${index.loadTimeMs.toFixed(1)} мс`
  );

  return index;
}

async function rebuildActiveIndex(targetIds) {
  const cleanIds = REGISTRY.normalizeEnabledLanguages(targetIds);
  const langKey = cleanIds.join(',');
  const gen = ++indexGeneration;
  activeLanguageIds = cleanIds;

  const p = loadDictionaries(cleanIds)
    .then((idx) => {
      if (gen === indexGeneration) {
        searchIndex = idx;
      }
      return searchIndex || idx;
    })
    .catch((err) => {
      if (gen === indexGeneration && indexPromise === p) {
        indexPromise = null;
        indexPromiseLangKey = '';
      }
      throw err;
    });

  indexPromise = p;
  indexPromiseLangKey = langKey;
  return p;
}

async function ensureReady() {
  await loadUserData();
  const desiredKey = activeLanguageIds.join(',');
  if (!indexPromise || indexPromiseLangKey !== desiredKey) {
    return rebuildActiveIndex(activeLanguageIds);
  }
  const idx = await indexPromise;
  if (activeLanguageIds.join(',') !== desiredKey) {
    return ensureReady();
  }
  return idx;
}

function getBucketItems(map, key) {
  const val = map.get(key);
  if (val === undefined) return null;
  return typeof val === 'number' ? [val] : val;
}

function getBaseFrequency(index, lowerWord) {
  const norm = normalizeForSearch(lowerWord);
  const indices = getBucketItems(index.normToIndices, norm);
  if (!indices || indices.length === 0) return 0;
  return index.freqs[indices[0]];
}

function isKnownWord(index, lowerWord, normWord, yoMode) {
  if (yoMode === 'off') {
    if (index.exactWordSet.has(lowerWord)) return true;
    return Object.prototype.hasOwnProperty.call(userDict, lowerWord);
  }
  if (index.normToIndices.has(normWord)) return true;
  if (Object.prototype.hasOwnProperty.call(userDict, lowerWord)) return true;
  for (let i = 0; i < userDictEntries.length; i += 1) {
    if (userDictEntries[i].norm === normWord) return true;
  }
  return false;
}

function resolveWordLangPriorityWeight(wordLang, priorityLang) {
  if (!priorityLang || priorityLang === 'auto' || !wordLang) return 1;
  return wordLang === priorityLang ? 1.85 : 1;
}

function detectWordLangIdForUserEntry(word) {
  const norm = normalizeForSearch(word);
  for (let i = 0; i < REGISTRY.languages.length; i += 1) {
    if (REGISTRY.languages[i].singleLangLowerRe.test(norm)) {
      return REGISTRY.languages[i].id;
    }
  }
  return '';
}

function collectPrefixMatches(index, normPrefix, lowerPrefix, limit, options = {}) {
  const yoMode = options.yoMode || bgSettings.yoMode || 'force';
  const hyphenSupport = options.hyphenSupport !== undefined ? options.hyphenSupport !== false : bgSettings.hyphenSupport;
  const priorityLang = options.priorityLanguage || bgSettings.priorityLanguage || 'auto';
  const strictYoEnabled = yoMode === 'force';
  const foldEquivalence = yoMode !== 'off';

  const len = normPrefix.length;
  let candidates;
  if (len === 1) {
    candidates = index.buckets1.get(normPrefix);
  } else if (len === 2) {
    candidates = index.buckets2.get(normPrefix);
  } else {
    candidates = index.buckets3.get(normPrefix.slice(0, 3));
  }

  const scoredMap = new Map();

  function pickDisplayWord(word) {
    if (strictYoEnabled && normalizeForSearch(word) === word) {
      const yoForm = index.strictYoMap.get(word);
      if (yoForm && !Object.prototype.hasOwnProperty.call(userDict, word) && !isIgnoredWord(yoForm)) {
        return yoForm;
      }
    }
    return word;
  }

  if (candidates) {
    const needPrefixCheck = len > 3;
    let addedStatic = 0;
    for (let i = 0; i < candidates.length; i += 1) {
      const idx = candidates[i];
      const rawWord = index.words[idx];
      if (!hyphenSupport && rawWord.indexOf('-') !== -1) continue;
      if (!foldEquivalence) {
        if (!rawWord.startsWith(lowerPrefix)) continue;
      } else if (needPrefixCheck && !index.norms[idx].startsWith(normPrefix)) {
        continue;
      }

      const displayWord = pickDisplayWord(rawWord);
      if (displayWord === lowerPrefix || isIgnoredWord(displayWord) || isIgnoredWord(rawWord)) continue;

      const baseFreq = index.freqs[idx];
      const boost = bgSettings.learningEnabled ? (userBoosts[displayWord] || userBoosts[rawWord] || 0) : 0;
      const prioMult = resolveWordLangPriorityWeight(index.wordLangs[idx], priorityLang);
      const score = (baseFreq + boost * BOOST_FREQ_WEIGHT) * prioMult;
      const prevScore = scoredMap.get(displayWord) || 0;
      if (score > prevScore) {
        scoredMap.set(displayWord, score);
      }
      addedStatic += 1;
      if (addedStatic >= limit * 3) break;
    }
  }

  // Подмешиваем слова с повышенным пользовательским весом (userBoosts).
  if (bgSettings.learningEnabled) {
    const boostKeys = Object.keys(userBoosts);
    for (let i = 0; i < boostKeys.length; i += 1) {
      const word = boostKeys[i];
      const boost = userBoosts[word];
      if (!boost || boost <= 0) continue;
      if (!hyphenSupport && word.indexOf('-') !== -1) continue;
      const displayWord = pickDisplayWord(word);
      if (displayWord === lowerPrefix || isIgnoredWord(displayWord)) continue;
      const norm = normalizeForSearch(displayWord);
      if (foldEquivalence ? !norm.startsWith(normPrefix) : !displayWord.startsWith(lowerPrefix)) continue;

      const baseFreq = getBaseFrequency(index, word);
      const prevScore = scoredMap.get(displayWord) || 0;
      const prioMult = resolveWordLangPriorityWeight(detectWordLangIdForUserEntry(displayWord), priorityLang);
      const nextScore = (baseFreq + boost * BOOST_FREQ_WEIGHT) * prioMult;
      if (nextScore > prevScore) {
        scoredMap.set(displayWord, nextScore);
      }
    }
  }

  // Подмешиваем слова из личного словаря (userDict).
  for (let i = 0; i < userDictEntries.length; i += 1) {
    const entry = userDictEntries[i];
    if (entry.word === lowerPrefix || isIgnoredWord(entry.word)) continue;
    if (!hyphenSupport && entry.word.indexOf('-') !== -1) continue;
    if (foldEquivalence ? !entry.norm.startsWith(normPrefix) : !entry.word.startsWith(lowerPrefix)) continue;

    const boost = bgSettings.learningEnabled ? (userBoosts[entry.word] || 0) : 0;
    const prioMult = resolveWordLangPriorityWeight(detectWordLangIdForUserEntry(entry.word), priorityLang);
    const score =
      (USER_DICT_BASE_WEIGHT + entry.count * USER_DICT_COUNT_WEIGHT + boost * BOOST_FREQ_WEIGHT) *
      prioMult;
    const prevScore = scoredMap.get(entry.word) || 0;
    if (score > prevScore) {
      scoredMap.set(entry.word, score);
    }
  }

  const ranked = Array.from(scoredMap.entries()).sort((a, b) => b[1] - a[1]);
  const words = [];
  for (let i = 0; i < ranked.length && i < limit; i += 1) {
    words.push(ranked[i][0]);
  }

  const bestFreq = ranked.length > 0 ? ranked[0][1] : 0;
  return { words, bestFreq };
}

function classifySameLengthEdit(query, target) {
  let diff0 = -1;
  let diff1 = -1;

  for (let i = 0; i < query.length; i += 1) {
    if (query[i] !== target[i]) {
      if (diff0 === -1) {
        diff0 = i;
      } else if (diff1 === -1) {
        diff1 = i;
      } else {
        return null;
      }
    }
  }

  if (diff0 !== -1 && diff1 === -1) {
    return {
      kind: 'sub',
      pos: diff0,
      charA: query[diff0],
      charB: target[diff0]
    };
  }

  if (
    diff1 === diff0 + 1 &&
    query[diff0] === target[diff1] &&
    query[diff1] === target[diff0]
  ) {
    return {
      kind: 'transpose',
      pos: diff0
    };
  }

  return null;
}

function detectQueryLanguage(normQuery, langList) {
  const langs = Array.isArray(langList) ? langList : [];
  for (let i = 0; i < langs.length; i += 1) {
    if (langs[i].singleLangLowerRe.test(normQuery)) {
      return langs[i];
    }
  }
  return null;
}

function isLayoutDirectionAllowed(fromId, toId, direction) {
  if (!fromId || !toId) return false;
  if (direction === 'en_to_ru') return fromId === 'en' && toId === 'ru';
  if (direction === 'ru_to_en') return fromId === 'ru' && toId === 'en';
  return true;
}

function getAggressivenessThresholds(level) {
  if (level === 'soft') {
    return {
      minFreq: 1000,
      minBonusNoBoost: 2.2,
      farKeyMinFreq: Number.POSITIVE_INFINITY,
      farKeyBonus: -3.0,
      prefixDominanceFactor: 25
    };
  }
  if (level === 'strict') {
    return {
      minFreq: 50,
      minBonusNoBoost: 1.0,
      farKeyMinFreq: 800,
      farKeyBonus: -0.4,
      prefixDominanceFactor: 3
    };
  }
  return {
    minFreq: 200,
    minBonusNoBoost: 2.0,
    farKeyMinFreq: 5000,
    farKeyBonus: -1.5,
    prefixDominanceFactor: 10
  };
}

function findFuzzyAndLayoutCandidates(
  index,
  lowerQuery,
  normQuery,
  bestPrefixFreq,
  options = {}
) {
  const allowTypos = options.allowTypos !== false;
  const allowLayout = options.allowLayout !== false;
  const yoMode = options.yoMode || bgSettings.yoMode || 'force';
  const strictYoEnabled = yoMode === 'force' && options.autoYo !== false;
  const minAutoLen = Math.min(
    Math.max(Number(options.minAutocorrectLength) || bgSettings.minAutocorrectLength || 3, 2),
    5
  );
  const keyboardProximity =
    options.keyboardProximity !== undefined
      ? options.keyboardProximity !== false
      : bgSettings.keyboardProximity;
  const hyphenSupport =
    options.hyphenSupport !== undefined
      ? options.hyphenSupport !== false
      : bgSettings.hyphenSupport;
  const priorityLang = options.priorityLanguage || bgSettings.priorityLanguage || 'auto';
  const layoutDirection = options.layoutDirection || bgSettings.layoutDirection || 'both';
  const thresholds = getAggressivenessThresholds(
    options.aggressiveness || bgSettings.autocorrectAggressiveness
  );

  if (
    (!allowTypos && !allowLayout && !strictYoEnabled) ||
    normQuery.length < minAutoLen ||
    isIgnoredWord(lowerQuery)
  ) {
    return { autocorrect: null, extras: [] };
  }

  // Опция «Принудительное авто-ё»: заменяет «е» на «ё» для однозначных слов.
  if (
    strictYoEnabled &&
    normalizeForSearch(lowerQuery) === lowerQuery &&
    !Object.prototype.hasOwnProperty.call(userDict, lowerQuery)
  ) {
    const strictYoWord = index.strictYoMap.get(normQuery);
    if (strictYoWord && strictYoWord !== lowerQuery && !isIgnoredWord(strictYoWord)) {
      return {
        autocorrect: { word: strictYoWord, reason: 'yo', freq: USER_DICT_BASE_WEIGHT },
        extras: []
      };
    }
  }

  // Строгое правило: слово уже есть в основном или личном словаре — никогда не заменяем.
  if (isKnownWord(index, lowerQuery, normQuery, yoMode)) {
    return { autocorrect: null, extras: [] };
  }

  const activeMatch = detectQueryLanguage(normQuery, index.activeLangs);
  const anyMatch = activeMatch || detectQueryLanguage(normQuery, REGISTRY.languages);
  if (!anyMatch) {
    return { autocorrect: null, extras: [] };
  }

  let layoutWord = null;
  let layoutPrefixWords = [];

  if (
    allowLayout &&
    anyMatch.layoutSwitchTarget &&
    index.activeLangSet &&
    index.activeLangSet.has(anyMatch.layoutSwitchTarget) &&
    isLayoutDirectionAllowed(anyMatch.id, anyMatch.layoutSwitchTarget, layoutDirection) &&
    anyMatch.layoutLowerMap
  ) {
    const converted = REGISTRY.convertByLanguageMap(lowerQuery, anyMatch.layoutLowerMap);
    if (converted && !isIgnoredWord(converted)) {
      const convNorm = normalizeForSearch(converted);
      const exactLayoutIndices = getBucketItems(index.normToIndices, convNorm);
      if (exactLayoutIndices && exactLayoutIndices.length > 0) {
        const idx = exactLayoutIndices[0];
        let layoutCandidateWord = index.words[idx];
        if (
          strictYoEnabled &&
          normalizeForSearch(layoutCandidateWord) === layoutCandidateWord &&
          index.strictYoMap.has(convNorm)
        ) {
          layoutCandidateWord = index.strictYoMap.get(convNorm);
        }
        if (!isIgnoredWord(layoutCandidateWord) && (hyphenSupport || layoutCandidateWord.indexOf('-') === -1)) {
          layoutWord = {
            word: layoutCandidateWord,
            freq: index.freqs[idx],
            reason: 'layout'
          };
        }
      } else {
        const userEntry = userDict[converted];
        if (userEntry && !isIgnoredWord(userEntry.word)) {
          layoutWord = {
            word: userEntry.word,
            freq: USER_DICT_BASE_WEIGHT,
            reason: 'layout'
          };
        } else if (bestPrefixFreq === 0) {
          const layoutPrefixes = collectPrefixMatches(index, convNorm, converted, 4, {
            yoMode,
            hyphenSupport,
            priorityLanguage: priorityLang
          });
          layoutPrefixWords = layoutPrefixes.words;
        }
      }
    }
  }

  const seen = new Set();
  const fuzzyCandidates = [];
  const canFuzzyForLang = Boolean(activeMatch);

  function evaluateCandidate(idx, kind, detail) {
    if (seen.has(idx)) return;
    seen.add(idx);

    const rawWord = index.words[idx];
    if (!hyphenSupport && rawWord.indexOf('-') !== -1) return;
    const freq = index.freqs[idx];
    let word = rawWord;
    if (
      strictYoEnabled &&
      normalizeForSearch(word) === word &&
      !Object.prototype.hasOwnProperty.call(userDict, word)
    ) {
      const yoVariant = index.strictYoMap.get(index.norms[idx]);
      if (yoVariant) word = yoVariant;
    }
    if (isIgnoredWord(word) || isIgnoredWord(rawWord)) return;

    const boost = bgSettings.learningEnabled ? (userBoosts[word] || 0) : 0;
    let bonus = 0;

    if (kind === 'sub') {
      if (keyboardProximity) {
        const dist = getKeyDistance(detail.charA, detail.charB, activeMatch);
        if (dist <= 1.45) {
          bonus = 3.0;
        } else if (dist <= 2.3) {
          bonus = 1.0;
        } else {
          if (freq < thresholds.farKeyMinFreq && boost === 0) return;
          bonus = thresholds.farKeyBonus;
        }
      } else {
        bonus = 1.5;
      }
      if (detail.pos > 0) bonus += 0.5;
    } else if (kind === 'transpose') {
      bonus = 2.6 + (detail.pos > 0 ? 0.4 : 0);
    } else if (kind === 'omit') {
      bonus = detail.doubled ? 2.4 : 1.6;
    } else if (kind === 'insert') {
      bonus = detail.adjacent ? 2.4 : 1.0;
    }

    if (freq < thresholds.minFreq && boost === 0 && bonus < thresholds.minBonusNoBoost) return;

    const prioBonus =
      priorityLang !== 'auto' && index.wordLangs[idx] === priorityLang ? 0.65 : 0;
    const effectiveFreq = freq + boost * BOOST_FREQ_WEIGHT;
    fuzzyCandidates.push({
      word,
      freq: effectiveFreq,
      score: Math.log10(effectiveFreq + 1) + bonus + prioBonus
    });
  }

  if (allowTypos && canFuzzyForLang) {
    const omitMatches = getBucketItems(index.del1Map, normQuery);
    if (omitMatches) {
      for (let i = 0; i < omitMatches.length; i += 1) {
        const idx = omitMatches[i];
        const w = index.norms[idx];
        let doubled = false;
        for (let k = 0; k < w.length; k += 1) {
          if (w.slice(0, k) + w.slice(k + 1) === normQuery) {
            if ((k > 0 && w[k] === w[k - 1]) || (k + 1 < w.length && w[k] === w[k + 1])) {
              doubled = true;
            }
            break;
          }
        }
        evaluateCandidate(idx, 'omit', { doubled });
      }
    }

    for (let i = 0; i < normQuery.length; i += 1) {
      if (i > 0 && normQuery[i] === normQuery[i - 1]) continue;
      const sub = normQuery.slice(0, i) + normQuery.slice(i + 1);

      const insertMatches = getBucketItems(index.normToIndices, sub);
      if (insertMatches) {
        const ch = normQuery[i];
        const left = i > 0 ? normQuery[i - 1] : null;
        const right = i + 1 < normQuery.length ? normQuery[i + 1] : null;
        const adjacent = keyboardProximity
          ? (left !== null && (left === ch || getKeyDistance(ch, left, activeMatch) <= 1.45)) ||
            (right !== null && (right === ch || getKeyDistance(ch, right, activeMatch) <= 1.45))
          : false;

        for (let m = 0; m < insertMatches.length; m += 1) {
          evaluateCandidate(insertMatches[m], 'insert', { adjacent });
        }
      }

      const subMatches = getBucketItems(index.del1Map, sub);
      if (subMatches) {
        for (let m = 0; m < subMatches.length; m += 1) {
          const idx = subMatches[m];
          const target = index.norms[idx];
          if (target.length !== normQuery.length || target === normQuery) continue;
          const edit = classifySameLengthEdit(normQuery, target);
          if (edit) {
            evaluateCandidate(idx, edit.kind, edit);
          }
        }
      }
    }

    for (let i = 0; i < normQuery.length - 1; i += 1) {
      if (normQuery[i] === normQuery[i + 1]) continue;
      const swapped =
        normQuery.slice(0, i) + normQuery[i + 1] + normQuery[i] + normQuery.slice(i + 2);
      const transMatches = getBucketItems(index.normToIndices, swapped);
      if (transMatches) {
        for (let m = 0; m < transMatches.length; m += 1) {
          evaluateCandidate(transMatches[m], 'transpose', { pos: i });
        }
      }
    }

    fuzzyCandidates.sort((a, b) => b.score - a.score);
  }

  let autocorrect = null;
  const bestFuzzy = fuzzyCandidates[0] || null;

  if (layoutWord) {
    if (!bestFuzzy || layoutWord.freq >= bestFuzzy.freq * 0.25) {
      autocorrect = { word: layoutWord.word, reason: 'layout', freq: layoutWord.freq };
    }
  }

  if (!autocorrect && bestFuzzy) {
    if (bestPrefixFreq === 0 || bestFuzzy.freq >= bestPrefixFreq * thresholds.prefixDominanceFactor) {
      autocorrect = { word: bestFuzzy.word, reason: 'typo', freq: bestFuzzy.freq };
    }
  }

  const extras = [];
  for (let i = 0; i < fuzzyCandidates.length && extras.length < DEFAULT_LIMIT; i += 1) {
    extras.push(fuzzyCandidates[i].word);
  }
  for (let i = 0; i < layoutPrefixWords.length && extras.length < DEFAULT_LIMIT; i += 1) {
    if (!extras.includes(layoutPrefixWords[i])) {
      extras.push(layoutPrefixWords[i]);
    }
  }

  return { autocorrect, extras };
}

function querySuggestions(index, rawPrefix, requestedLimit, options = {}) {
  const startedAt = performance.now();
  const limit = Math.min(Math.max(Number(requestedLimit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const lowerQuery = String(rawPrefix || '').trim().toLowerCase();

  if (!lowerQuery || isIgnoredWord(lowerQuery)) {
    return {
      ok: true,
      suggestions: [],
      autocorrect: null,
      autocorrectReason: null,
      tookMs: performance.now() - startedAt,
      totalWords: index.totalWords
    };
  }

  const allowAutocorrect = options.allowAutocorrect !== false;
  const allowTypos = allowAutocorrect && options.allowTypos !== false;
  const allowLayout = allowAutocorrect && options.allowLayout !== false;
  const yoMode = options.yoMode || bgSettings.yoMode || 'force';
  const minAutoLen = Math.min(
    Math.max(Number(options.minAutocorrectLength) || bgSettings.minAutocorrectLength || 3, 2),
    5
  );
  const hyphenSupport =
    options.hyphenSupport !== undefined ? options.hyphenSupport !== false : bgSettings.hyphenSupport;
  const priorityLanguage = options.priorityLanguage || bgSettings.priorityLanguage || 'auto';
  const layoutDirection = options.layoutDirection || bgSettings.layoutDirection || 'both';
  const aggressiveness = options.aggressiveness || bgSettings.autocorrectAggressiveness || 'normal';
  const keyboardProximity =
    options.keyboardProximity !== undefined
      ? options.keyboardProximity !== false
      : bgSettings.keyboardProximity;

  const normQuery = normalizeForSearch(lowerQuery);
  const prefixRes = collectPrefixMatches(index, normQuery, lowerQuery, limit, {
    yoMode,
    hyphenSupport,
    priorityLanguage
  });

  let autocorrect = null;
  let extras = [];

  if ((allowTypos || allowLayout || yoMode === 'force') && normQuery.length >= minAutoLen) {
    const fuzzyRes = findFuzzyAndLayoutCandidates(
      index,
      lowerQuery,
      normQuery,
      prefixRes.bestFreq,
      {
        allowTypos,
        allowLayout,
        autoYo: allowAutocorrect && options.autoYo !== false,
        yoMode,
        minAutocorrectLength: minAutoLen,
        aggressiveness,
        keyboardProximity,
        hyphenSupport,
        priorityLanguage,
        layoutDirection
      }
    );
    autocorrect = fuzzyRes.autocorrect;
    extras = fuzzyRes.extras;
  }

  const merged = [];
  const added = new Set();

  if (autocorrect && !isIgnoredWord(autocorrect.word)) {
    merged.push(autocorrect.word);
    added.add(autocorrect.word);
  }

  for (let i = 0; i < prefixRes.words.length && merged.length < limit; i += 1) {
    const w = prefixRes.words[i];
    if (!added.has(w) && !isIgnoredWord(w)) {
      merged.push(w);
      added.add(w);
    }
  }

  for (let i = 0; i < extras.length && merged.length < limit; i += 1) {
    const w = extras[i];
    if (!added.has(w) && !isIgnoredWord(w)) {
      merged.push(w);
      added.add(w);
    }
  }

  return {
    ok: true,
    suggestions: merged,
    autocorrect: autocorrect ? autocorrect.word : null,
    autocorrectReason: autocorrect ? autocorrect.reason : null,
    tookMs: performance.now() - startedAt,
    totalWords: index.totalWords
  };
}

function queryAutocorrectOnly(index, rawWord, options = {}) {
  const startedAt = performance.now();
  const lowerQuery = String(rawWord || '').trim().toLowerCase();
  const allowTypos = options.allowTypos !== false;
  const allowLayout = options.allowLayout !== false;
  const yoMode = options.yoMode || bgSettings.yoMode || 'force';
  const minAutoLen = Math.min(
    Math.max(Number(options.minAutocorrectLength) || bgSettings.minAutocorrectLength || 3, 2),
    5
  );

  if (
    (!allowTypos && !allowLayout && yoMode !== 'force') ||
    lowerQuery.length < minAutoLen ||
    isIgnoredWord(lowerQuery)
  ) {
    return { ok: true, autocorrect: null, autocorrectReason: null, tookMs: performance.now() - startedAt };
  }

  const normQuery = normalizeForSearch(lowerQuery);
  const hyphenSupport =
    options.hyphenSupport !== undefined ? options.hyphenSupport !== false : bgSettings.hyphenSupport;
  const priorityLanguage = options.priorityLanguage || bgSettings.priorityLanguage || 'auto';
  const prefixRes = collectPrefixMatches(index, normQuery, lowerQuery, 1, {
    yoMode,
    hyphenSupport,
    priorityLanguage
  });
  const fuzzyRes = findFuzzyAndLayoutCandidates(
    index,
    lowerQuery,
    normQuery,
    prefixRes.bestFreq,
    {
      allowTypos,
      allowLayout,
      autoYo: options.autoYo !== false,
      yoMode,
      minAutocorrectLength: minAutoLen,
      aggressiveness: options.aggressiveness || bgSettings.autocorrectAggressiveness,
      keyboardProximity:
        options.keyboardProximity !== undefined
          ? options.keyboardProximity !== false
          : bgSettings.keyboardProximity,
      hyphenSupport,
      priorityLanguage,
      layoutDirection: options.layoutDirection || bgSettings.layoutDirection
    }
  );

  return {
    ok: true,
    autocorrect: fuzzyRes.autocorrect ? fuzzyRes.autocorrect.word : null,
    autocorrectReason: fuzzyRes.autocorrect ? fuzzyRes.autocorrect.reason : null,
    tookMs: performance.now() - startedAt
  };
}

// Умное определение границы переключения раскладки для фрагмента текста перед курсором.
function findLayoutSwitchStart(index, lineText, direction) {
  const trimmedEnd = lineText.replace(/[ \t]+$/, '');
  if (!trimmedEnd) return -1;

  const tokens = [];
  const re = /[^\s]+/g;
  let m;
  while ((m = re.exec(trimmedEnd)) !== null) {
    tokens.push({ text: m[0], index: m.index });
  }
  if (tokens.length === 0) return -1;

  const dir = direction || bgSettings.layoutDirection || 'both';
  const lastToken = tokens[tokens.length - 1];
  const switchLangs = REGISTRY.languages.filter(
    (lang) =>
      lang.layoutSwitchTarget &&
      index.activeLangSet &&
      index.activeLangSet.has(lang.layoutSwitchTarget) &&
      isLayoutDirectionAllowed(lang.id, lang.layoutSwitchTarget, dir)
  );
  if (switchLangs.length === 0) return -1;

  let dominantLang = switchLangs[0];
  let bestCount = -1;
  for (let l = 0; l < switchLangs.length; l += 1) {
    const matches = lastToken.text.match(switchLangs[l].singleLangLayoutTokensRe);
    const cnt = matches ? matches.length : 0;
    if (cnt > bestCount) {
      bestCount = cnt;
      dominantLang = switchLangs[l];
    }
  }

  let startIdx = lastToken.index;

  for (let i = tokens.length - 2; i >= 0; i -= 1) {
    const tok = tokens[i];
    const cleanTok = tok.text.replace(/^[(["'«]+|[.,!?;:)"'»]+$/g, '');
    if (!cleanTok) break;

    if (/[.!?]$/.test(tok.text)) break;
    let hasDifferentLangLetters = false;
    for (let l = 0; l < REGISTRY.languages.length; l += 1) {
      const lang = REGISTRY.languages[l];
      if (lang.id !== dominantLang.id && lang.singleLangAnyRe.test(cleanTok)) {
        hasDifferentLangLetters = true;
        break;
      }
    }
    if (hasDifferentLangLetters) break;

    const lowerTok = cleanTok.toLowerCase();
    const normTok = normalizeForSearch(lowerTok);
    if (isKnownWord(index, lowerTok, normTok, bgSettings.yoMode)) {
      break;
    }

    startIdx = tok.index;
  }

  return startIdx;
}

function addWordToUserDict(rawWord, source, allowDigits) {
  const word = String(rawWord || '').trim().toLowerCase();
  if (!isLearnableWord(word, allowDigits)) {
    return { added: false, reason: 'invalid' };
  }
  if (isIgnoredWord(word)) {
    return { added: false, reason: 'ignored' };
  }

  const existing = userDict[word];
  if (existing) {
    existing.count = (Number(existing.count) || 1) + 1;
    existing.addedAt = Date.now();
  } else {
    userDict[word] = {
      word,
      count: source === 'auto' ? 2 : 1,
      source: source || 'manual',
      addedAt: Date.now()
    };
  }

  if (Object.prototype.hasOwnProperty.call(unknownCounts, word)) {
    delete unknownCounts[word];
    schedulePersistUnknown();
  }

  rebuildUserDictCache();
  persistUserDictImmediate();
  return { added: true, alreadyExisted: Boolean(existing), word };
}

function addIgnoredWord(rawWord) {
  const word = String(rawWord || '').trim().toLowerCase();
  if (!word || /\s/.test(word)) {
    return { added: false, reason: 'invalid' };
  }
  const existed = Object.prototype.hasOwnProperty.call(ignoredWords, word);
  ignoredWords[word] = { word, addedAt: Date.now() };
  rebuildIgnoredWordsCache();
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.set({ ignoredWords: { ...ignoredWords } });
  }
  return { added: true, alreadyExisted: existed, word };
}

function recordSelectionBoost(rawWord) {
  if (!bgSettings.learningEnabled) return;
  const word = String(rawWord || '').trim().toLowerCase();
  if (!isLearnableWord(word, !bgSettings.ignoreWordsWithDigits) || isIgnoredWord(word)) return;

  userBoosts[word] = (userBoosts[word] || 0) + 1;
  schedulePersistBoosts();

  if (userDict[word]) {
    userDict[word].count = (Number(userDict[word].count) || 1) + 1;
    rebuildUserDictCache();
    persistUserDictImmediate();
  }
}

function recordBigramPair(rawPrev, rawNext) {
  if (!bgSettings.learningEnabled) return;
  const prev = String(rawPrev || '').trim().toLowerCase();
  const next = String(rawNext || '').trim().toLowerCase();
  const allowDigits = !bgSettings.ignoreWordsWithDigits;
  if (
    !isLearnableWord(prev, allowDigits) ||
    !isLearnableWord(next, allowDigits) ||
    isIgnoredWord(prev) ||
    isIgnoredWord(next)
  ) {
    return;
  }

  const key = `${prev}\t${next}`;
  const now = Date.now();
  let rec = flatBigrams.get(key);

  if (rec) {
    rec.count += 1;
    rec.updatedAt = now;
  } else {
    rec = { prev, next, count: 1, updatedAt: now };
    flatBigrams.set(key, rec);
    let bucket = bigramsByPrev.get(prev);
    if (!bucket) {
      bucket = [];
      bigramsByPrev.set(prev, bucket);
    }
    bucket.push(rec);

    if (flatBigrams.size > MAX_BIGRAMS) {
      const all = Array.from(flatBigrams.values());
      // Удаляем самые старые/редкие пары, чтобы размер оставался в пределах ~2000.
      all.sort((a, b) => a.count - b.count || a.updatedAt - b.updatedAt);
      const excess = all.length - MAX_BIGRAMS;
      for (let i = 0; i < excess; i += 1) {
        const victim = all[i];
        flatBigrams.delete(`${victim.prev}\t${victim.next}`);
        const b = bigramsByPrev.get(victim.prev);
        if (b) {
          const idx = b.indexOf(victim);
          if (idx !== -1) b.splice(idx, 1);
          if (b.length === 0) bigramsByPrev.delete(victim.prev);
        }
      }
    }
  }

  const bucket = bigramsByPrev.get(prev);
  if (bucket) {
    bucket.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
  }

  schedulePersistBigrams();
}

function handleCommittedWord(index, rawWord, rawPrevWord, skipBoostAndBigram, options = {}) {
  const word = String(rawWord || '').trim().toLowerCase();
  const allowDigits = !bgSettings.ignoreWordsWithDigits;
  if (!isLearnableWord(word, allowDigits) || isIgnoredWord(word)) return { learned: false };

  const learningEnabled =
    options.learningEnabled !== undefined ? options.learningEnabled !== false : bgSettings.learningEnabled;
  if (!learningEnabled) return { learned: false };

  if (rawPrevWord && !skipBoostAndBigram) {
    recordBigramPair(rawPrevWord, word);
  }

  const threshold = Math.min(
    Math.max(Number(options.autoLearnThreshold) || bgSettings.autoLearnThreshold || 2, 1),
    5
  );

  // Автозапоминание неизвестных слов (> 2 букв) после N ручных наборов.
  if (word.length > 2) {
    const norm = normalizeForSearch(word);
    if (!isKnownWord(index, word, norm, bgSettings.yoMode)) {
      const nextCount = (unknownCounts[word] || 0) + 1;
      if (nextCount >= threshold) {
        addWordToUserDict(word, 'auto', allowDigits);
        return { learned: true, word };
      }
      unknownCounts[word] = nextCount;
      schedulePersistUnknown();
    }
  }

  return { learned: false };
}

function queryNextWordSuggestions(rawPrevWord, requestedLimit) {
  const startedAt = performance.now();
  const limit = Math.min(Math.max(Number(requestedLimit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const prev = String(rawPrevWord || '').trim().toLowerCase();

  if (!prev || isIgnoredWord(prev)) {
    return { ok: true, suggestions: [], tookMs: performance.now() - startedAt };
  }

  const bucket = bigramsByPrev.get(prev);
  const suggestions = [];
  if (bucket) {
    for (let i = 0; i < bucket.length && suggestions.length < limit; i += 1) {
      const candidate = bucket[i].next;
      if (!isIgnoredWord(candidate) && (bgSettings.hyphenSupport || candidate.indexOf('-') === -1)) {
        suggestions.push(candidate);
      }
    }
  }

  return {
    ok: true,
    suggestions,
    tookMs: performance.now() - startedAt
  };
}

if (chrome.runtime.onInstalled && typeof chrome.runtime.onInstalled.addListener === 'function') {
  chrome.runtime.onInstalled.addListener(() => {
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(null, (items) => {
        const merged = SETTINGS_MOD.mergeSettings(items || {});
        chrome.storage.local.set(merged);
      });
    }
  });
}

if (chrome.storage && chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === 'function') {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;

    const settingsPatch = {};
    let hasSettingChange = false;
    for (let i = 0; i < SETTINGS_MOD.SETTING_KEYS.length; i += 1) {
      const k = SETTINGS_MOD.SETTING_KEYS[i];
      if (Object.prototype.hasOwnProperty.call(changes, k)) {
        settingsPatch[k] = changes[k].newValue;
        hasSettingChange = true;
      }
    }
    if (hasSettingChange) {
      bgSettings = SETTINGS_MOD.mergeSettings({ ...bgSettings, ...settingsPatch });
    }

    if (changes.userDict) {
      const nextVal = changes.userDict.newValue;
      userDict = nextVal && typeof nextVal === 'object' && !Array.isArray(nextVal)
        ? { ...nextVal }
        : Object.create(null);
      rebuildUserDictCache();
    }
    if (changes.ignoredWords) {
      const nextVal = changes.ignoredWords.newValue;
      ignoredWords = nextVal && typeof nextVal === 'object' && !Array.isArray(nextVal)
        ? { ...nextVal }
        : Object.create(null);
      rebuildIgnoredWordsCache();
    }
    if (changes.userBoosts) {
      const nextVal = changes.userBoosts.newValue;
      userBoosts = nextVal && typeof nextVal === 'object' && !Array.isArray(nextVal)
        ? { ...nextVal }
        : Object.create(null);
    }
    if (changes.userBigrams) {
      rebuildBigramCache(changes.userBigrams.newValue);
    }
    if (changes.unknownCounts) {
      const nextVal = changes.unknownCounts.newValue;
      unknownCounts = nextVal && typeof nextVal === 'object' && !Array.isArray(nextVal)
        ? { ...nextVal }
        : Object.create(null);
    }
    if (changes.enabledLanguages) {
      const nextIds = REGISTRY.normalizeEnabledLanguages(changes.enabledLanguages.newValue);
      if (nextIds.join(',') !== activeLanguageIds.join(',')) {
        rebuildActiveIndex(nextIds).catch((err) => {
          debugError('Не удалось пересобрать языковой индекс:', err);
        });
      }
    }
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') {
    return false;
  }

  if (message.type === 'T9_QUERY') {
    ensureReady()
      .then((index) => {
        const res = querySuggestions(index, message.prefix, message.limit, {
          allowAutocorrect: message.allowAutocorrect,
          allowTypos: message.allowTypos,
          allowLayout: message.allowLayout,
          autoYo: message.autoYo,
          yoMode: message.yoMode,
          minAutocorrectLength: message.minAutocorrectLength,
          aggressiveness: message.aggressiveness,
          keyboardProximity: message.keyboardProximity,
          hyphenSupport: message.hyphenSupport,
          priorityLanguage: message.priorityLanguage,
          layoutDirection: message.layoutDirection
        });
        debugLog('T9_QUERY', message.prefix, '-> suggestions:', res.suggestions, 'autocorrect:', res.autocorrect);
        sendResponse(res);
      })
      .catch((err) => {
        debugError('Ошибка поиска:', err);
        sendResponse({ ok: false, suggestions: [], autocorrect: null, tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_AUTOCORRECT') {
    ensureReady()
      .then((index) => {
        const res = queryAutocorrectOnly(index, message.word, {
          allowTypos: message.allowTypos,
          allowLayout: message.allowLayout,
          autoYo: message.autoYo,
          yoMode: message.yoMode,
          minAutocorrectLength: message.minAutocorrectLength,
          aggressiveness: message.aggressiveness,
          keyboardProximity: message.keyboardProximity,
          hyphenSupport: message.hyphenSupport,
          priorityLanguage: message.priorityLanguage,
          layoutDirection: message.layoutDirection
        });
        debugLog('T9_AUTOCORRECT', message.word, '->', res.autocorrect, res.autocorrectReason);
        sendResponse(res);
      })
      .catch((err) => {
        sendResponse({ ok: false, autocorrect: null, tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_FIND_LAYOUT_SPAN') {
    ensureReady()
      .then((index) => {
        const startIdx = findLayoutSwitchStart(
          index,
          String(message.lineText || ''),
          message.layoutDirection
        );
        sendResponse({ ok: true, startIdx });
      })
      .catch((err) => {
        sendResponse({ ok: false, startIdx: -1, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_NEXT_WORD') {
    ensureReady()
      .then(() => {
        sendResponse(queryNextWordSuggestions(message.prevWord, message.limit));
      })
      .catch((err) => {
        sendResponse({ ok: false, suggestions: [], tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_LEARN_WORD') {
    ensureReady()
      .then(() => {
        const res = addWordToUserDict(message.word, message.source || 'undo', !bgSettings.ignoreWordsWithDigits);
        sendResponse({ ok: res.added, ...res });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_RECORD_SELECTION') {
    ensureReady()
      .then(() => {
        recordSelectionBoost(message.word);
        if (message.prevWord) {
          recordBigramPair(message.prevWord, message.word);
        }
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_COMMIT_WORD') {
    ensureReady()
      .then((index) => {
        const res = handleCommittedWord(
          index,
          message.word,
          message.prevWord,
          Boolean(message.skipBoostAndBigram),
          {
            learningEnabled: message.learningEnabled,
            autoLearnThreshold: message.autoLearnThreshold
          }
        );
        sendResponse({ ok: true, ...res });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_ADD') {
    ensureReady()
      .then(() => {
        const res = addWordToUserDict(message.word, 'manual', !bgSettings.ignoreWordsWithDigits || Boolean(message.allowDigits));
        sendResponse({ ok: res.added, ...res, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_BULK_ADD') {
    ensureReady()
      .then(() => {
        const rawList = Array.isArray(message.words) ? message.words : [];
        let addedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;
        const allowDigits = !bgSettings.ignoreWordsWithDigits || Boolean(message.allowDigits);
        for (let i = 0; i < rawList.length; i += 1) {
          const w = String(rawList[i] || '').trim().toLowerCase();
          if (!w) continue;
          if (!isLearnableWord(w, allowDigits) || isIgnoredWord(w)) {
            skippedCount += 1;
            continue;
          }
          const existing = userDict[w];
          if (existing) {
            existing.count = (Number(existing.count) || 1) + 1;
            existing.addedAt = Date.now();
            updatedCount += 1;
          } else {
            userDict[w] = { word: w, count: 1, source: 'bulk', addedAt: Date.now() };
            addedCount += 1;
          }
        }
        rebuildUserDictCache();
        persistUserDictImmediate();
        sendResponse({ ok: true, addedCount, updatedCount, skippedCount, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_REMOVE') {
    ensureReady()
      .then(() => {
        const word = String(message.word || '').trim().toLowerCase();
        delete userDict[word];
        rebuildUserDictCache();
        persistUserDictImmediate();
        sendResponse({ ok: true, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_CLEAR') {
    ensureReady()
      .then(() => {
        userDict = Object.create(null);
        unknownCounts = Object.create(null);
        rebuildUserDictCache();
        persistUserDictImmediate();
        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ unknownCounts: {} });
        }
        sendResponse({ ok: true, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_ADD') {
    ensureReady()
      .then(() => {
        const res = addIgnoredWord(message.word);
        sendResponse({ ok: res.added, ...res, ignoredWords });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_REMOVE') {
    ensureReady()
      .then(() => {
        const word = String(message.word || '').trim().toLowerCase();
        delete ignoredWords[word];
        rebuildIgnoredWordsCache();
        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ ignoredWords: { ...ignoredWords } });
        }
        sendResponse({ ok: true, ignoredWords });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_CLEAR') {
    ensureReady()
      .then(() => {
        ignoredWords = Object.create(null);
        rebuildIgnoredWordsCache();
        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ ignoredWords: {} });
        }
        sendResponse({ ok: true, ignoredWords });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_STATS') {
    ensureReady()
      .then(() => {
        userBoosts = Object.create(null);
        unknownCounts = Object.create(null);
        flatBigrams = new Map();
        bigramsByPrev = new Map();
        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ userBoosts: {}, unknownCounts: {}, userBigrams: [] });
        }
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_FULL_RESET') {
    ensureReady()
      .then(() => {
        userDict = Object.create(null);
        ignoredWords = Object.create(null);
        userBoosts = Object.create(null);
        unknownCounts = Object.create(null);
        flatBigrams = new Map();
        bigramsByPrev = new Map();
        rebuildUserDictCache();
        rebuildIgnoredWordsCache();
        bgSettings = SETTINGS_MOD.mergeSettings({});
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_STATS') {
    const syncAndRespond = async () => {
      await loadUserData();
      if (Array.isArray(message.enabledLanguages)) {
        const requestedIds = REGISTRY.normalizeEnabledLanguages(message.enabledLanguages);
        if (requestedIds.join(',') !== activeLanguageIds.join(',')) {
          await rebuildActiveIndex(requestedIds);
        }
      }
      return ensureReady();
    };
    syncAndRespond()
      .then((index) => {
        sendResponse({
          ok: true,
          totalWords: index.totalWords,
          ruWords: index.ruWords,
          enWords: index.enWords,
          langCounts: index.langCounts || {},
          enabledLanguages: index.activeLangIds || activeLanguageIds,
          userDictCount: userDictEntries.length,
          ignoredCount: ignoredWordsSet.size,
          boostCount: Object.keys(userBoosts).length,
          bigramCount: flatBigrams.size,
          del1Keys: index.del1Map.size,
          loadTimeMs: index.loadTimeMs
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  return false;
});
// Словари загружаются лениво при первом обращении через ensureReady(),
// чтобы корректно переживать сон service worker в Chrome/Edge/Яндекс Браузере.
