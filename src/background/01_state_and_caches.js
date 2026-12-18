'use strict';

if (typeof globalThis.T9_LANGUAGE_REGISTRY === 'undefined' && typeof importScripts === 'function') {
  importScripts('languages.js');
}
if (typeof globalThis.T9_SETTINGS === 'undefined' && typeof importScripts === 'function') {
  importScripts('settings.js');
}
if (typeof globalThis.T9_ENGINE === 'undefined' && typeof importScripts === 'function') {
  importScripts('engine.js');
}

const REGISTRY = globalThis.T9_LANGUAGE_REGISTRY;
const SETTINGS_MOD = globalThis.T9_SETTINGS;
const ENGINE = globalThis.T9_ENGINE;
const T9_WEIGHTS = ENGINE.T9_WEIGHTS;
const COMBINED_PATTERNS = REGISTRY.buildCombinedPatterns(REGISTRY.languages);
const FOLD_CFG = ENGINE.buildFoldConfig(REGISTRY);

const DEFAULT_LIMIT = ENGINE.DEFAULT_LIMIT;
const MAX_LIMIT = ENGINE.MAX_LIMIT;
const MAX_BIGRAMS = 2000;
const MAX_TRIGRAMS = 1500;
const MAX_UNKNOWN_CACHE = 500;
const MAX_AUTOCORRECT_LOG = 50;
const MAX_SUPPRESSED_AUTOCORRECTS = 300;
const MAX_SUGGESTION_DISMISSALS = 300;
const MAX_TYPING_STATS_DAYS = 30;
const MAX_TYPO_PAIRS = 100;
const MAX_SPEED_SAMPLES = 30;
const USAGE_AUTOCORRECT_TYPES = ['typo', 'layout', 'lookback', 'split/merge', 'ru-morph', 'snippet'];
const USAGE_AUTOCORRECT_TYPE_SET = new Set(USAGE_AUTOCORRECT_TYPES);
const USAGE_SUGGESTION_SOURCES = ['neural', 'ngram', 'morph', 'userDict', 'session'];
const USAGE_SUGGESTION_SOURCE_SET = new Set(USAGE_SUGGESTION_SOURCES);
const USAGE_LATENCY_BOUNDS_MS = [0.5, 1, 2, 4, 8, 16, 32, 64, 128];
const USAGE_LATENCY_BUCKET_COUNT = USAGE_LATENCY_BOUNDS_MS.length + 1;
const MAX_RECENT_AC_METRIC_IDS = 120;
const SYMSPELL_CHUNK_SIZE = 2500;
const INDEX_CACHE_DB_NAME = 't9-index-cache';
const INDEX_CACHE_STORE_NAME = 'snapshots';
const INDEX_CACHE_DB_VERSION = 1;
const INDEX_SNAPSHOT_SCHEMA = 'v100-2';
const MODERN_DICT_PATH = 'data/modern_dict.json';
const SLANG_DICT_PATH = 'data/slang_dict.json';
const STARTER_TRIGRAMS_PATH = 'data/starter_trigrams.json';
const NGRAMS_PATH = 'data/ngrams.txt.gz';
const NGRAMS_CACHE_KEY = 'ngrams:v102-1';
const NGRAMS_CACHE_SCHEMA = 'ngrams-v102-1';
const SEMANTIC_EMBEDDINGS_PATH = 'data/embeddings.bin.gz';
const SEMANTIC_EMBEDDINGS_CACHE_KEY = 'embeddings:v103-1';
const SEMANTIC_EMBEDDINGS_CACHE_SCHEMA = 'embeddings-v103-1';
const RU_MORPH_PATH = 'data/ru_morph.bin.gz';
const RU_MORPH_CACHE_KEY = 'ru-morph:v104-1';
const RU_MORPH_CACHE_SCHEMA = 'ru-morph-v104-1';
const NEURAL_LM_PATH = 'data/neural_lm.bin.gz';
const NEURAL_LM_CACHE_KEY = 'neural-lm:v105-1';
const NEURAL_LM_CACHE_SCHEMA = 'neural-lm-v105-1';

const PURE_LEARNABLE_RE = COMBINED_PATTERNS.learnableWordRe;
const ALNUM_LEARNABLE_RE = new RegExp(
  `^[${COMBINED_PATTERNS.lowerClass}0-9]+(?:${COMBINED_PATTERNS.hasApostrophe ? "[-']" : '-'}[${COMBINED_PATTERNS.lowerClass}0-9]+)*$`
);

const DEFAULT_SETTINGS = SETTINGS_MOD.DEFAULT_SETTINGS;

let bgSettings = SETTINGS_MOD.mergeSettings({});
let activeLanguageIds = bgSettings.enabledLanguages.slice();
let indexGeneration = 0;
let indexPromise = null;
let indexPromiseLangKey = '';
let searchIndex = null;
let activeBuildingIndex = null;
const queryCache = ENGINE.createQueryCache(1500);

function invalidateQueryCache() {
  queryCache.clear();
}

function invalidateQueryCacheForWord(rawWord) {
  if (!rawWord) return;
  const w = String(rawWord).trim().toLowerCase();
  if (!w) return;
  const n = normalizeForSearch(w);
  const c1 = w[0];
  const c2 = n[0];
  const q1 = `q|${c1}`;
  const a1 = `a|${c1}`;
  const q2 = c2 && c2 !== c1 ? `q|${c2}` : '';
  const a2 = c2 && c2 !== c1 ? `a|${c2}` : '';
  if (typeof queryCache.deleteWhere === 'function') {
    queryCache.deleteWhere(
      (key) =>
        key.startsWith(q1) ||
        key.startsWith(a1) ||
        (q2 && (key.startsWith(q2) || key.startsWith(a2)))
    );
  } else {
    queryCache.clear();
  }
}

function invalidateQueryCacheForPair(rawPrev, rawNext) {
  const prev = rawPrev ? String(rawPrev).trim().toLowerCase() : '';
  const next = rawNext ? String(rawNext).trim().toLowerCase() : '';
  const prevNorm = prev ? normalizeForSearch(prev) : '';
  const prevNeedle = prev ? `|${prev}|` : '';
  const prevNormNeedle = prevNorm && prevNorm !== prev ? `|${prevNorm}|` : '';
  const nextQPrefix = next ? `q|${next}|` : '';
  const nextAPrefix = next ? `a|${next}|` : '';
  if (!prevNeedle && !nextQPrefix) return;

  if (typeof queryCache.deleteWhere === 'function') {
    queryCache.deleteWhere(
      (key) =>
        (prevNeedle && key.indexOf(prevNeedle) !== -1) ||
        (prevNormNeedle && key.indexOf(prevNormNeedle) !== -1) ||
        (nextQPrefix && (key.startsWith(nextQPrefix) || key.startsWith(nextAPrefix)))
    );
  } else {
    queryCache.clear();
  }
}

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
let userDictEntries = []; // [{ word, norm, langId, count, addedAt }]
let userDictByFirstChar = new Map(); // norm[0] -> Array<entry>
let ignoredWords = Object.create(null); // { [word]: { word, addedAt } }
let ignoredWordsSet = new Set();
let suppressedAutocorrects = Object.create(null); // key: `${orig}\t${replOrStar}` -> { original, replaced, undoCount, suppressed, source, updatedAt }
let suppressedAutocorrectWords = new Set();
let suppressedAutocorrectPairs = new Set();
let suggestionDismissals = Object.create(null); // key: `${prefixNorm}\t${wordLower}` -> { prefix, word, count, updatedAt }
let dismissalsByPrefix = new Map(); // prefixNorm -> Map<wordLower, { count, updatedAt }>
let userBoosts = Object.create(null); // { [word]: number }
let userBoostTimestamps = Object.create(null); // { [word]: number }
let userBoostsByFirstChar = new Map(); // norm[0] -> Array<{ word, norm, boost, langId, updatedAt }>
let unknownCounts = Object.create(null); // { [word]: number }
let flatBigrams = new Map(); // key: `${prev}\t${next}` -> { prev, next, count, updatedAt }
let bigramsByPrev = new Map(); // key: prev -> Array<{ prev, next, count, updatedAt }>
let flatTrigrams = new Map(); // key: `${prev2}\t${prev1}\t${next}` -> { prev2, prev1, next, count, updatedAt }
let trigramsByPair = new Map(); // key: `${prev2}\t${prev1}` -> Array<{ prev2, prev1, next, count, updatedAt }>
let starterBigramsByPrev = new Map(); // key: prev -> Array<string>
let starterBigramsByNorm = new Map(); // key: normPrev -> Array<string>
let starterTrigramsByPair = new Map(); // key: `${prev2}\t${prev1}` -> Array<string>
let starterTrigramsByNorm = new Map(); // key: `${normPrev2}\t${normPrev1}` -> Array<string>
let starterBigramsPromise = null;
let corpusBigramsByPrev = new Map(); // key: prev -> Array<{ word, norm, freq, lang }>
let corpusBigramsByNorm = new Map(); // key: normPrev -> Array<{ word, norm, freq, lang }>
let corpusTrigramsByPair = new Map(); // key: `${prev2}\t${prev1}` -> Array<{ word, norm, freq, lang }>
let corpusTrigramsByNorm = new Map(); // key: `${normPrev2}\t${normPrev1}` -> Array<{ word, norm, freq, lang }>
let corpusNgramsPromise = null;
let corpusNgramsBytes = 0;
let corpusBigramPairsCount = 0;
let corpusTrigramPairsCount = 0;
let semanticEmbeddings = null;
let semanticEmbeddingsPromise = null;
let semanticEmbeddingsBytes = 0;
let semanticEmbeddingsFromCache = false;
let ruMorph = null;
let ruMorphPromise = null;
let ruMorphBytes = 0;
let ruMorphFromCache = false;
let neuralLm = null;
let neuralLmPromise = null;
let neuralLmBytes = 0;
let neuralLmFromCache = false;
let neuralLmLoadMs = 0;
let slangWordsSet = new Set();
let slangWordsNormSet = new Set();
let slangDictPromise = null;
let autocorrectLog = []; // Кольцевой буфер последних MAX_AUTOCORRECT_LOG автозамен.
let typingStats = createEmptyTypingStats();
let usageMetrics = createEmptyUsageMetrics();
let recentAutocorrectMetricMap = new Map(); // RAM-only dedup: logId -> { type, undone, lateEdited }
let personalKeyDiscounts = null; // { [typedChar]: { [expectedChar]: discount } } | null
let personalKeyVersion = 0;
let personalKeyPairsCount = 0;
let personalKeySignature = '';
let personalKeyActiveList = [];
let engineLatencySumMs = 0;
let engineLatencyCount = 0;
let e2eLatencySumMs = 0;
let e2eLatencyCount = 0;

let saveBoostsTimer = null;
let saveBigramsTimer = null;
let saveTrigramsTimer = null;
let saveUnknownTimer = null;
let saveDismissalsTimer = null;
let saveTypingStatsTimer = null;
let pendingSelfTypingStatsWrites = 0;
let saveUsageMetricsTimer = null;
let pendingSelfUsageMetricsWrites = 0;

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

function getEngineContext(nowMs) {
  return {
    registry: REGISTRY,
    foldCfg: FOLD_CFG,
    settings: bgSettings,
    userDict,
    userDictEntries,
    userDictByFirstChar,
    ignoredWordsSet,
    slangWordsSet,
    slangWordsNormSet,
    suppressedAutocorrectWords,
    suppressedAutocorrectPairs,
    dismissalsByPrefix,
    userBoosts,
    userBoostTimestamps,
    userBoostsByFirstChar,
    bigramsByPrev,
    trigramsByPair,
    starterBigramsByPrev,
    starterBigramsByNorm,
    starterTrigramsByPair,
    starterTrigramsByNorm,
    corpusBigramsByPrev,
    corpusBigramsByNorm,
    corpusTrigramsByPair,
    corpusTrigramsByNorm,
    personalKeyDiscounts,
    personalKeyVersion,
    semanticEmbeddings,
    ruMorph,
    neuralLm,
    queryCache,
    nowMs: Number.isFinite(nowMs) ? nowMs : undefined
  };
}

function normalizeForSearch(str) {
  return ENGINE.normalizeWithFold(str, FOLD_CFG);
}

function parseDictionaryText(text, pattern, wordMap, langId, wordLangMap, options) {
  return ENGINE.parseDictionaryText(text, pattern, wordMap, langId, wordLangMap, options);
}

function buildSearchIndex(wordMap, activeLangs, wordLangMap, options = {}) {
  return ENGINE.buildSearchIndex(wordMap, activeLangs, wordLangMap, FOLD_CFG, options);
}

function detectWordLangIdForUserEntry(word) {
  return ENGINE.detectWordLangIdForUserEntry(word, REGISTRY, FOLD_CFG);
}

function rebuildUserDictCache() {
  const list = [];
  const byFirst = new Map();
  const keys = Object.keys(userDict);
  for (let i = 0; i < keys.length; i += 1) {
    const entry = userDict[keys[i]];
    if (!entry || typeof entry.word !== 'string') continue;
    const norm = normalizeForSearch(entry.word);
    const rec = {
      word: entry.word,
      norm,
      langId: detectWordLangIdForUserEntry(entry.word),
      count: Number(entry.count) || 1,
      source: entry.source || 'manual',
      addedAt: Number(entry.addedAt) || 0
    };
    list.push(rec);
    const first = norm[0];
    if (first) {
      let bucket = byFirst.get(first);
      if (!bucket) {
        bucket = [];
        byFirst.set(first, bucket);
      }
      bucket.push(rec);
    }
  }
  userDictEntries = list;
  userDictByFirstChar = byFirst;
}

function rebuildUserBoostsCache() {
  const byFirst = new Map();
  const keys = Object.keys(userBoosts);
  for (let i = 0; i < keys.length; i += 1) {
    const word = keys[i];
    const boost = Number(userBoosts[word]) || 0;
    if (boost <= 0) continue;
    const norm = normalizeForSearch(word);
    const first = norm[0];
    if (!first) continue;
    let bucket = byFirst.get(first);
    if (!bucket) {
      bucket = [];
      byFirst.set(first, bucket);
    }
    bucket.push({
      word,
      norm,
      boost,
      langId: detectWordLangIdForUserEntry(word),
      updatedAt: Number(userBoostTimestamps[word]) || 0
    });
  }
  userBoostsByFirstChar = byFirst;
}

function updateUserBoostCacheEntry(word, nextBoost, updatedAt) {
  const norm = normalizeForSearch(word);
  const first = norm[0];
  if (!first) return;
  let bucket = userBoostsByFirstChar.get(first);
  if (!nextBoost || nextBoost <= 0) {
    if (!bucket) return;
    for (let i = 0; i < bucket.length; i += 1) {
      if (bucket[i].word === word) {
        bucket.splice(i, 1);
        break;
      }
    }
    if (bucket.length === 0) userBoostsByFirstChar.delete(first);
    return;
  }
  if (!bucket) {
    bucket = [];
    userBoostsByFirstChar.set(first, bucket);
  }
  for (let i = 0; i < bucket.length; i += 1) {
    if (bucket[i].word === word) {
      bucket[i].boost = nextBoost;
      bucket[i].updatedAt = updatedAt;
      return;
    }
  }
  bucket.push({
    word,
    norm,
    boost: nextBoost,
    langId: detectWordLangIdForUserEntry(word),
    updatedAt
  });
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

function rebuildTrigramCache(rawList) {
  flatTrigrams = new Map();
  trigramsByPair = new Map();

  if (!Array.isArray(rawList)) return;

  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!Array.isArray(item) || item.length < 4) continue;
    const prev2 = String(item[0] || '').toLowerCase();
    const prev1 = String(item[1] || '').toLowerCase();
    const next = String(item[2] || '').toLowerCase();
    const count = Number(item[3]) || 1;
    const updatedAt = Number(item[4]) || 0;
    if (!prev2 || !prev1 || !next || count <= 0) continue;

    const record = { prev2, prev1, next, count, updatedAt };
    flatTrigrams.set(`${prev2}\t${prev1}\t${next}`, record);
    const pairKey = `${prev2}\t${prev1}`;
    let bucket = trigramsByPair.get(pairKey);
    if (!bucket) {
      bucket = [];
      trigramsByPair.set(pairKey, bucket);
    }
    bucket.push(record);
  }

  for (const bucket of trigramsByPair.values()) {
    bucket.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
  }
}

function normalizeAutocorrectLogList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const clean = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const original = String(item.original || '').trim();
    const replaced = String(item.replaced || '').trim();
    if (!original || !replaced) continue;
    clean.push({
      id: item.id ? String(item.id) : `ac-${Number(item.timestamp) || Date.now()}-${i}`,
      original,
      replaced,
      prevWord: item.prevWord ? String(item.prevWord) : '',
      undoneByBackspace: Boolean(item.undoneByBackspace),
      timestamp: Number(item.timestamp) || Date.now()
    });
  }
  if (clean.length > MAX_AUTOCORRECT_LOG) {
    return clean.slice(clean.length - MAX_AUTOCORRECT_LOG);
  }
  return clean;
}

