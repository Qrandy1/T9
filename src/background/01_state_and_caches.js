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
const USAGE_METRICS_VERSION = 2;
const USAGE_AUTOCORRECT_TYPES = ['typo', 'layout', 'lookback', 'split/merge', 'ru-morph', 'snippet', 'punctuation'];
const USAGE_AUTOCORRECT_TYPE_SET = new Set(USAGE_AUTOCORRECT_TYPES);
const USAGE_CORE_AUTOCORRECT_TYPES = ['typo', 'layout', 'lookback', 'split/merge', 'ru-morph'];
const USAGE_CORE_AUTOCORRECT_TYPE_SET = new Set(USAGE_CORE_AUTOCORRECT_TYPES);
const VIEW_TYPES = ['inline', 'chip', 'popup'];
const VIEW_EVENTS = ['shown', 'accepted', 'closed', 'continued'];
const USAGE_SUGGESTION_SOURCES = ['neural', 'ngram', 'morph', 'userDict', 'session'];
const USAGE_SUGGESTION_SOURCE_SET = new Set(USAGE_SUGGESTION_SOURCES);
const USAGE_LATENCY_BOUNDS_MS = [0.5, 1, 2, 4, 8, 16, 32, 64, 128];
const USAGE_LATENCY_BUCKET_COUNT = USAGE_LATENCY_BOUNDS_MS.length + 1;
const USAGE_LATENCY_STAGES = ['ready', 'engine', 'client', 'render'];
const USAGE_LATENCY_STAGE_SET = new Set(USAGE_LATENCY_STAGES);
const USAGE_LATENCY_MSG_TYPES = ['T9_QUERY', 'T9_NEXT_WORD', 'T9_AUTOCORRECT'];
const USAGE_LATENCY_MSG_TYPE_SET = new Set(USAGE_LATENCY_MSG_TYPES);
const MAX_RECENT_AC_METRIC_IDS = 120;
const MAX_LEARNING_ACTION_LEDGER = 200;
const MAX_UNDONE_ACTION_IDS = 300;
const FULL_RESET_USER_KEYS = [
  'userDict',
  'ignoredWords',
  'suppressedAutocorrects',
  'userBoosts',
  'userBoostTimestamps',
  'userBigrams',
  'userTrigrams',
  'unknownCounts',
  'userSnippets',
  'autocorrectLog',
  'punctuationUndoCounts',
  'suggestionDismissals',
  'typingStats',
  'usageMetrics'
];
const SYMSPELL_CHUNK_SIZE = 2500;
const INDEX_CACHE_DB_NAME = 't9-index-cache';
const INDEX_CACHE_STORE_NAME = 'snapshots';
const INDEX_CACHE_DB_VERSION = 1;
const INDEX_SNAPSHOT_SCHEMA = 'v100-2';
// Embedded by build.js (build/check and the independent package gate validate
// actual bytes). No resource hashing or migration of personal storage on startup.
// A missing/malformed identity disables persistent cache reads/writes; normal
// packaged-resource loading still works. A legacy static key is never read.
const resourceFingerprint = (() => {
  const value = typeof T9_RESOURCE_FINGERPRINT === 'undefined' ? null : T9_RESOURCE_FINGERPRINT;
  const isSha = sha => typeof sha === 'string' && /^[0-9a-f]{64}$/.test(sha);
  if (!value || value.version !== 1 || !isSha(value.digest) || !value.files) return null;
  const required = ['data/bigrams.json', 'data/en_dict.txt.gz', 'data/modern_dict.json',
    'data/neural_lm.bin.gz', 'data/ngrams.bin.gz', 'data/ru_dict.txt.gz',
    'data/ru_morph.bin.gz', 'data/slang_dict.json', 'data/starter_trigrams.json', 'engine.js', 'languages.js'];
  if (Object.keys(value.files).length !== required.length || !required.every(rel =>
    Object.prototype.hasOwnProperty.call(value.files, rel) && isSha(value.files[rel]))) return null;
  return Object.freeze({ digest: value.digest, files: Object.freeze({ ...value.files }) });
})();

function resourceSha(relPath) {
  return resourceFingerprint && Object.prototype.hasOwnProperty.call(resourceFingerprint.files, relPath)
    ? resourceFingerprint.files[relPath] : null;
}

function resourceCacheKey(schemaPrefix, relPath) {
  const sha = resourceSha(relPath);
  return sha ? `${schemaPrefix}:sha256:${sha}` : null;
}

function indexResourceCacheKey(activeLangs) {
  const overlay = resourceSha(MODERN_DICT_PATH);
  const registry = resourceSha('languages.js');
  const implementation = resourceSha('engine.js');
  if (!overlay || !registry || !implementation || !activeLangs.length || activeLangs.some(lang => !resourceSha(lang.dictPath))) return null;
  return `${INDEX_SNAPSHOT_SCHEMA}:sha256:${overlay}:${registry}:${implementation}:${activeLangs.map(lang =>
    `${lang.id}=${lang.dictPath}@${resourceSha(lang.dictPath)}`).join('|')}`;
}

const MODERN_DICT_PATH = 'data/modern_dict.json';
const SLANG_DICT_PATH = 'data/slang_dict.json';
const STARTER_TRIGRAMS_PATH = 'data/starter_trigrams.json';
const NGRAMS_PATH = 'data/ngrams.bin.gz';
const NGRAMS_CACHE_KEY = resourceCacheKey('ngrams:v200-1', NGRAMS_PATH);
const NGRAMS_CACHE_SCHEMA = 'ngrams-v200-1';
const RU_MORPH_PATH = 'data/ru_morph.bin.gz';
const RU_MORPH_CACHE_KEY = resourceCacheKey('ru-morph:v104-1', RU_MORPH_PATH);
const RU_MORPH_CACHE_SCHEMA = 'ru-morph-v104-1';
const NEURAL_LM_PATH = 'data/neural_lm.bin.gz';
const NEURAL_LM_CACHE_KEY = resourceCacheKey('neural-lm:v200-1', NEURAL_LM_PATH);
const NEURAL_LM_CACHE_SCHEMA = 'neural-lm-v200-1';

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
let corpusNgrams = null; // Бинарная языковая модель T9NG v2 (Int32Array + Uint8Array)
let corpusNgramsPromise = null;
let corpusNgramsBytes = 0;
let corpusNgramsFromCache = false;
let corpusNgramsLoadMs = 0;
let semanticEmbeddings = null; // Унифицированный тематический слой поверх neuralLm (без дублирования матриц)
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

let storageResetEpoch = 0;
const pendingStorageWrites = new Set();
const pendingIdbWrites = new Set();
const learningActionLedger = new Map(); // actionId -> { rolledBack, mutations }
const undoneActionIds = new Set();
const cancelledActionIds = new Set();
const incognitoIgnoredByScope = new Map(); // scopeKey -> Set<word> (RAM-only)
const incognitoSuppressedWordsByScope = new Map(); // scopeKey -> Set<orig> (RAM-only)
const incognitoSuppressedPairsByScope = new Map(); // scopeKey -> Set<orig\trepl> (RAM-only)
let activeIncognitoOverrides = null;

function cancelAllPendingPersistTimers() {
  if (saveBoostsTimer) {
    clearTimeout(saveBoostsTimer);
    saveBoostsTimer = null;
  }
  if (saveBigramsTimer) {
    clearTimeout(saveBigramsTimer);
    saveBigramsTimer = null;
  }
  if (saveTrigramsTimer) {
    clearTimeout(saveTrigramsTimer);
    saveTrigramsTimer = null;
  }
  if (saveUnknownTimer) {
    clearTimeout(saveUnknownTimer);
    saveUnknownTimer = null;
  }
  if (saveDismissalsTimer) {
    clearTimeout(saveDismissalsTimer);
    saveDismissalsTimer = null;
  }
  if (saveTypingStatsTimer) {
    clearTimeout(saveTypingStatsTimer);
    saveTypingStatsTimer = null;
  }
  if (saveUsageMetricsTimer) {
    clearTimeout(saveUsageMetricsTimer);
    saveUsageMetricsTimer = null;
  }
}

function trackIdbWritePromise(promise) {
  if (!promise || typeof promise.then !== 'function') return promise;
  pendingIdbWrites.add(promise);
  const cleanup = () => pendingIdbWrites.delete(promise);
  promise.then(cleanup, cleanup);
  return promise;
}

function storageLocalSetAsync(patch, expectedEpoch) {
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) {
    return Promise.resolve({ skipped: true });
  }
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local || typeof chrome.storage.local.set !== 'function') {
    return Promise.resolve();
  }
  const p = new Promise((resolve, reject) => {
    let settled = false;
    const ok = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err || 'Storage write failed')));
    };
    try {
      const ret = chrome.storage.local.set(patch, () => {
        const lastErr = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError;
        if (lastErr) fail(lastErr.message || lastErr);
        else ok();
      });
      if (ret && typeof ret.then === 'function') {
        ret.then(ok, fail);
      }
    } catch (err) {
      fail(err);
    }
  });
  pendingStorageWrites.add(p);
  const cleanup = () => pendingStorageWrites.delete(p);
  p.then(cleanup, cleanup);
  return p;
}

function storageLocalClearAsync() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local || typeof chrome.storage.local.clear !== 'function') {
    return Promise.resolve();
  }
  const p = new Promise((resolve, reject) => {
    let settled = false;
    const ok = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err || 'Storage clear failed')));
    };
    try {
      const ret = chrome.storage.local.clear(() => {
        const lastErr = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError;
        if (lastErr) fail(lastErr.message || lastErr);
        else ok();
      });
      if (ret && typeof ret.then === 'function') {
        ret.then(ok, fail);
      }
    } catch (err) {
      fail(err);
    }
  });
  pendingStorageWrites.add(p);
  const cleanup = () => pendingStorageWrites.delete(p);
  p.then(cleanup, cleanup);
  return p;
}

function getIncognitoScopeKey(sender) {
  if (sender && sender.tab && Number.isInteger(sender.tab.id) && sender.tab.id >= 0) {
    return `tab:${sender.tab.id}`;
  }
  // An unscoped private message cannot be tied to a tab-close event.
  // Never keep a session-wide fallback containing user words.
  return null;
}

function clearIncognitoScope(scopeKey) {
  if (!scopeKey) return;
  incognitoIgnoredByScope.get(scopeKey)?.clear();
  incognitoSuppressedWordsByScope.get(scopeKey)?.clear();
  incognitoSuppressedPairsByScope.get(scopeKey)?.clear();
  incognitoIgnoredByScope.delete(scopeKey);
  incognitoSuppressedWordsByScope.delete(scopeKey);
  incognitoSuppressedPairsByScope.delete(scopeKey);
}

function addIncognitoIgnoredWord(sender, rawWord) {
  const word = String(rawWord || '').trim().toLowerCase();
  if (!word || /\s/.test(word)) {
    return { added: false, reason: 'invalid' };
  }
  const scopeKey = getIncognitoScopeKey(sender);
  if (!scopeKey) return { added: false, reason: 'incognito_scope_unavailable', persisted: false };
  let set = incognitoIgnoredByScope.get(scopeKey);
  if (!set) {
    set = new Set();
    incognitoIgnoredByScope.set(scopeKey, set);
  }
  const existed = set.has(word);
  set.add(word);
  return { added: true, alreadyExisted: existed, temporary: true, persisted: false, scope: 'incognito', word };
}

function addIncognitoSuppressedAutocorrect(sender, rawOriginal, rawReplaced, mode) {
  const orig = String(rawOriginal || '').trim().toLowerCase();
  const repl = String(rawReplaced || '').trim().toLowerCase();
  if (!orig) return null;
  const scopeKey = getIncognitoScopeKey(sender);
  if (!scopeKey) return null;
  const usePair = mode === 'pair' && repl && repl !== '*' && repl !== orig;
  if (usePair) {
    let pairs = incognitoSuppressedPairsByScope.get(scopeKey);
    if (!pairs) {
      pairs = new Set();
      incognitoSuppressedPairsByScope.set(scopeKey, pairs);
    }
    const key = `${orig}\t${repl}`;
    pairs.add(key);
    return { key, temporary: true, persisted: false, scope: 'incognito' };
  }
  let words = incognitoSuppressedWordsByScope.get(scopeKey);
  if (!words) {
    words = new Set();
    incognitoSuppressedWordsByScope.set(scopeKey, words);
  }
  words.add(orig);
  return { key: `${orig}\t*`, temporary: true, persisted: false, scope: 'incognito' };
}

function getIncognitoOverrides(sender) {
  if (!isIncognitoSender(sender)) return null;
  const scopeKey = getIncognitoScopeKey(sender);
  const ignoredSet = incognitoIgnoredByScope.get(scopeKey) || null;
  const suppressedWordsSet = incognitoSuppressedWordsByScope.get(scopeKey) || null;
  const suppressedPairsSet = incognitoSuppressedPairsByScope.get(scopeKey) || null;
  // An empty override set is still a private request, not the normal context.
  return { ignoredSet, suppressedWordsSet, suppressedPairsSet };
}

function getEffectiveIgnoredWordsSet(overrides) {
  const ov = overrides !== undefined ? overrides : activeIncognitoOverrides;
  if (!ov || !ov.ignoredSet || ov.ignoredSet.size === 0) return ignoredWordsSet;
  const merged = new Set(ignoredWordsSet);
  for (const w of ov.ignoredSet) merged.add(w);
  return merged;
}

// Query-context state (including negative lexical lookups) is potentially
// personal even if it is derived from static dictionaries. Do not retain it in
// the normal model/index. Shared immutable language resources remain intact.
function clearAllQueryContextCaches() {
  invalidateQueryCache();
  ENGINE.clearQueryScratch();
  searchIndex?._ruNormIdxCache?.clear();
  ruMorph?._analysisCache?.clear();
  ruMorph?._slotCache?.clear();
  ruMorph?._semRowCache?.clear();
  semanticEmbeddings?._rowCache?.clear();
  if (semanticEmbeddings) {
    semanticEmbeddings._domainProfiles = null;
    semanticEmbeddings._ruIso = null;
    semanticEmbeddings._enIso = null;
  }
  if (neuralLm) {
    // Query-dependent lazy readiness (including negative prefix lookups) is
    // reset together with the other query-context caches.
    neuralLm.ruByPrefix1 = null;
    neuralLm.ruByPrefix2 = null;
    neuralLm.enByPrefix1 = null;
    neuralLm.enByPrefix2 = null;
    ENGINE.clearNeuralContextCache(neuralLm);
    for (const array of Object.values(neuralLm.scratch || {})) array.fill(0);
  }
}

function runWithIncognitoOverrides(sender, index, fn) {
  // Resolve sets at execution time, after all asynchronous readiness work. A
  // tab closed during ensureReady() must not keep an old set alive.
  const overrides = getIncognitoOverrides(sender);
  if (!overrides && bgStoreOriginalWords) return fn();
  const prev = activeIncognitoOverrides;
  const restore = [];
  function replace(object, key, value) {
    if (!object) return;
    const hadKey = Object.prototype.hasOwnProperty.call(object, key);
    const old = object[key];
    restore.push(() => {
      if (hadKey) object[key] = old;
      else delete object[key];
    });
    object[key] = value;
  }
  let scratch = null;
  activeIncognitoOverrides = overrides;
  try {
    // All callers perform synchronous ranking/transliteration inside this
    // callback. No await can expose the swapped objects to another request.
    // Private/no-store requests have no shared query or neural KV/context-cache hits.
    replace(neuralLm, 'ctxCache', null);
    replace(neuralLm, 'kvCache', null);
    // Prefix buckets (positive and negative) are lazily created by queries;
    // keep them in a per-request map and restore ordinary maps untouched.
    for (const key of ['ruByPrefix1', 'ruByPrefix2', 'enByPrefix1', 'enByPrefix2']) {
      replace(neuralLm, key, null);
    }
    if (semanticEmbeddings) {
      const scratchRuIso = semanticEmbeddings._ruIso
        ? ENGINE.createNeuralSemanticScratchIso(semanticEmbeddings._ruIso)
        : null;
      const scratchEnIso = semanticEmbeddings._enIso
        ? ENGINE.createNeuralSemanticScratchIso(semanticEmbeddings._enIso)
        : null;
      replace(semanticEmbeddings, '_ruIso', scratchRuIso);
      replace(semanticEmbeddings, '_enIso', scratchEnIso);
    }
    if (neuralLm && neuralLm.scratch) {
      // Separate work arrays also prevent residual activation data in normal RAM.
      scratch = Object.fromEntries(Object.entries(neuralLm.scratch).map(
        ([key, array]) => [key, new array.constructor(array.length)]
      ));
      replace(neuralLm, 'scratch', scratch);
    }
    for (const key of ['_analysisCache', '_slotCache', '_semRowCache']) {
      replace(ruMorph, key, new Map());
    }
    replace(ruMorph, '_semRowCacheEmb', null);
    replace(semanticEmbeddings, '_rowCache', new Map());
    replace(semanticEmbeddings, '_domainProfiles', null);
    replace(index, '_ruNormIdxCache', new Map());
    if (searchIndex !== index) replace(searchIndex, '_ruNormIdxCache', new Map());
    return fn();
  } finally {
    if (scratch) for (const array of Object.values(scratch)) array.fill(0);
    ENGINE.clearQueryScratch();
    for (let i = restore.length - 1; i >= 0; i -= 1) restore[i]();
    activeIncognitoOverrides = prev;
  }
}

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
  if (!word) return false;
  const low = String(word).trim().toLowerCase();
  if (!low) return false;
  if (ignoredWordsSet.size > 0 && ignoredWordsSet.has(low)) return true;
  if (activeIncognitoOverrides && activeIncognitoOverrides.ignoredSet && activeIncognitoOverrides.ignoredSet.has(low)) {
    return true;
  }
  return false;
}

function isLearnableWord(word, allowDigits) {
  if (!word) return false;
  if (!bgSettings.hyphenSupport && word.indexOf('-') !== -1) return false;
  if (allowDigits) return ALNUM_LEARNABLE_RE.test(word);
  return PURE_LEARNABLE_RE.test(word);
}

function getEngineContext(nowMs, overrides) {
  const ov = overrides !== undefined ? overrides : activeIncognitoOverrides;
  let effectiveIgnored = ignoredWordsSet;
  let effectiveSupWords = suppressedAutocorrectWords;
  let effectiveSupPairs = suppressedAutocorrectPairs;
  let effectiveCache = bgStoreOriginalWords ? queryCache : null;

  if (ov) {
    if (ov.ignoredSet && ov.ignoredSet.size > 0) {
      effectiveIgnored = new Set(ignoredWordsSet);
      for (const w of ov.ignoredSet) effectiveIgnored.add(w);
    }
    if (ov.suppressedWordsSet && ov.suppressedWordsSet.size > 0) {
      effectiveSupWords = new Set(suppressedAutocorrectWords);
      for (const w of ov.suppressedWordsSet) effectiveSupWords.add(w);
    }
    if (ov.suppressedPairsSet && ov.suppressedPairsSet.size > 0) {
      effectiveSupPairs = new Set(suppressedAutocorrectPairs);
      for (const p of ov.suppressedPairsSet) effectiveSupPairs.add(p);
    }
    effectiveCache = null;
  }

  return {
    registry: REGISTRY,
    foldCfg: FOLD_CFG,
    settings: bgSettings,
    userDict,
    userDictEntries,
    userDictByFirstChar,
    ignoredWordsSet: effectiveIgnored,
    slangWordsSet,
    slangWordsNormSet,
    suppressedAutocorrectWords: effectiveSupWords,
    suppressedAutocorrectPairs: effectiveSupPairs,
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
    corpusNgrams,
    personalKeyDiscounts,
    personalKeyVersion,
    semanticEmbeddings,
    ruMorph,
    neuralLm,
    queryCache: effectiveCache,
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
      lateEdited: item.lateEdited === true,
      timestamp: Number(item.timestamp) || Date.now()
    });
  }
  if (clean.length > MAX_AUTOCORRECT_LOG) {
    return clean.slice(clean.length - MAX_AUTOCORRECT_LOG);
  }
  return clean;
}

