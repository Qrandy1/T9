// Retention contract: false pauses automatic lexical writes, including RAM rollback
// mutations. Existing data is not erased; explicit extension-owned edits and
// numeric aggregates remain independent. Missing receipt closes the gate.
// The processing boundary is loadUserData/onChanged: events processed before
// the observed opt-out are valid prior-profile operations and pending writes may
// finish; events processed after it must not add lexical mutations to any timer.
let bgStoreOriginalWords = false;

// The same application path is used by observed storage changes and the
// extension-owned, readback-verified settings control.
function applyWordStoragePreference(value) {
  const next = value === true;
  if (next === bgStoreOriginalWords) return;
  bgStoreOriginalWords = next;
  if (!next) {
    learningActionLedger.clear();
    cancelledActionIds.clear();
    undoneActionIds.clear();
    recentAutocorrectMetricMap.clear();
    clearAllQueryContextCaches();
  }
}

// Serialize read-modify-write across tabs. Keep only capped counters for known rules.
let punctuationWrite = Promise.resolve();
function countPunctuationUndo(rule) {
  const rules = globalThis.T9_PUNCTUATION_RULES;
  if (!rules.ruleIds.includes(rule) || !bgSettings.adaptiveAutocorrect || !bgSettings.learningEnabled) return;
  const epoch = storageResetEpoch;
  punctuationWrite = punctuationWrite.catch(() => {}).then(async () => {
    const stored = await new Promise((resolve, reject) => {
      chrome.storage.local.get({ punctuationUndoCounts: {} }, data => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(data.punctuationUndoCounts || {});
      });
    });
    const counts = {};
    for (const id of rules.ruleIds) {
      const n = stored[id];
      if (Number.isInteger(n) && n > 0) counts[id] = Math.min(n, rules.suppressionLimit);
    }
    if (counts[rule] >= rules.suppressionLimit) return;
    counts[rule] = (counts[rule] || 0) + 1;
    await storageLocalSetAsync({ punctuationUndoCounts: counts }, epoch);
  });
  return punctuationWrite;
}

function persistAutocorrectLog() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();
  return storageLocalSetAsync({ autocorrectLog: autocorrectLog.slice() }, storageResetEpoch).catch(() => {});
}

function appendAutocorrectLog(entry) {
  if (!bgStoreOriginalWords) return null;
  if (!entry || typeof entry !== 'object') return null;
  const original = String(entry.original || '').trim();
  const replaced = String(entry.replaced || '').trim();
  if (!original || !replaced) return null;
  const record = {
    id: entry.id ? String(entry.id) : `ac-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    original,
    replaced,
    prevWord: entry.prevWord ? String(entry.prevWord) : '',
    undoneByBackspace: Boolean(entry.undoneByBackspace),
    timestamp: Number(entry.timestamp) || Date.now()
  };
  autocorrectLog.push(record);
  if (autocorrectLog.length > MAX_AUTOCORRECT_LOG) {
    autocorrectLog = autocorrectLog.slice(autocorrectLog.length - MAX_AUTOCORRECT_LOG);
  }
  persistAutocorrectLog();
  if (!record.undoneByBackspace) {
    recordAutocorrectToStats(record.original, record.replaced, record.timestamp);
    recordUsageAutocorrectApplied(record.id, entry.reason, false, record.original, record.replaced);
  }
  return record;
}

function markAutocorrectLogUndone(id, rawOriginal, rawReplaced, rawReason) {
  const targetId = id ? String(id) : '';
  let orig = rawOriginal ? String(rawOriginal).trim() : '';
  let repl = rawReplaced ? String(rawReplaced).trim() : '';
  let undoTs = Date.now();
  let updated = false;

  if (targetId) {
    for (let i = autocorrectLog.length - 1; i >= 0; i -= 1) {
      if (autocorrectLog[i].id === targetId) {
        if (autocorrectLog[i].undoneByBackspace) {
          return false;
        }
        if (!orig) orig = autocorrectLog[i].original;
        if (!repl) repl = autocorrectLog[i].replaced;
        undoTs = autocorrectLog[i].timestamp || undoTs;
        autocorrectLog[i] = { ...autocorrectLog[i], undoneByBackspace: true };
        updated = true;
        break;
      }
    }
  }

  if (!updated && orig && repl) {
    for (let i = autocorrectLog.length - 1; i >= 0; i -= 1) {
      if (autocorrectLog[i].original === orig && autocorrectLog[i].replaced === repl && !autocorrectLog[i].undoneByBackspace) {
        undoTs = autocorrectLog[i].timestamp || undoTs;
        autocorrectLog[i] = { ...autocorrectLog[i], undoneByBackspace: true };
        updated = true;
        break;
      }
    }
  }

  if (updated) {
    persistAutocorrectLog();
    recordAutocorrectUndoToStats(orig, repl, undoTs);
    recordUsageAutocorrectUndone(targetId, rawReason, false, orig, repl);
  }
  return updated;
}

function normalizeSuppressedAutocorrects(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return Object.create(null);
  }
  const cleanList = [];
  const rawKeys = Object.keys(raw);
  for (let i = 0; i < rawKeys.length; i += 1) {
    const rawKey = rawKeys[i];
    const entry = raw[rawKey];
    if (!entry || typeof entry !== 'object') continue;
    const orig = String(entry.original || '').trim().toLowerCase();
    const replRaw = String(entry.replaced || '').trim().toLowerCase();
    const repl = replRaw === '*' ? '*' : replRaw;
    if (!orig || !repl || orig === repl) continue;
    const key = `${orig}\t${repl}`;
    const undoCount = Math.max(0, Math.min(999, Number(entry.undoCount) || 0));
    const suppressed = Boolean(entry.suppressed);
    const source =
      entry.source === 'undo' || entry.source === 'toast' || entry.source === 'popup'
        ? entry.source
        : 'manual';
    const updatedAt = Number(entry.updatedAt) || Date.now();
    cleanList.push({ key, original: orig, replaced: repl, undoCount, suppressed, source, updatedAt });
  }
  if (cleanList.length > MAX_SUPPRESSED_AUTOCORRECTS) {
    cleanList.sort((a, b) => b.updatedAt - a.updatedAt);
    cleanList.length = MAX_SUPPRESSED_AUTOCORRECTS;
  }
  const out = Object.create(null);
  for (let i = 0; i < cleanList.length; i += 1) {
    const item = cleanList[i];
    out[item.key] = {
      original: item.original,
      replaced: item.replaced,
      undoCount: item.undoCount,
      suppressed: item.suppressed,
      source: item.source,
      updatedAt: item.updatedAt
    };
  }
  return out;
}

function rebuildSuppressedAutocorrectsCache() {
  const nextWords = new Set();
  const nextPairs = new Set();
  const keys = Object.keys(suppressedAutocorrects);
  for (let i = 0; i < keys.length; i += 1) {
    const entry = suppressedAutocorrects[keys[i]];
    if (!entry || !entry.suppressed || !entry.original) continue;
    if (entry.replaced === '*') {
      nextWords.add(entry.original);
    } else if (entry.replaced) {
      nextPairs.add(`${entry.original}\t${entry.replaced}`);
    }
  }
  suppressedAutocorrectWords = nextWords;
  suppressedAutocorrectPairs = nextPairs;
}

function isAutocorrectUndoDuplicate(id) {
  const targetId = id ? String(id) : '';
  if (!targetId) return false;
  if (undoneActionIds.has(targetId)) return true;
  for (let i = autocorrectLog.length - 1; i >= 0; i -= 1) {
    if (autocorrectLog[i].id === targetId && autocorrectLog[i].undoneByBackspace) {
      return true;
    }
  }
  return false;
}

function markUndoIdProcessed(id) {
  const targetId = id ? String(id) : '';
  if (!targetId) return;
  undoneActionIds.add(targetId);
  if (undoneActionIds.size > MAX_UNDONE_ACTION_IDS) {
    const oldest = undoneActionIds.values().next().value;
    if (oldest !== undefined) undoneActionIds.delete(oldest);
  }
}

function getCurrentAdaptiveState(rawOriginal, rawReplaced) {
  const orig = String(rawOriginal || '').trim().toLowerCase();
  const repl = String(rawReplaced || '').trim().toLowerCase();
  if (!orig || !repl || orig === repl) {
    return { suppressedNow: false, undoCount: 0, key: '' };
  }
  const wordKey = `${orig}\t*`;
  const existingWord = suppressedAutocorrects[wordKey];
  if (existingWord && existingWord.suppressed) {
    return { suppressedNow: false, undoCount: existingWord.undoCount || 1, key: wordKey };
  }
  const pairKey = `${orig}\t${repl}`;
  const prev = suppressedAutocorrects[pairKey];
  return {
    suppressedNow: false,
    undoCount: prev ? Number(prev.undoCount) || 0 : 0,
    key: prev ? pairKey : ''
  };
}

function persistSuppressedAutocorrects() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();
  return storageLocalSetAsync({ suppressedAutocorrects: { ...suppressedAutocorrects } }, storageResetEpoch).catch(() => {});
}

function trimSuppressedAutocorrectsIfNeeded() {
  const keys = Object.keys(suppressedAutocorrects);
  if (keys.length <= MAX_SUPPRESSED_AUTOCORRECTS) return;
  keys.sort((a, b) => (suppressedAutocorrects[b].updatedAt || 0) - (suppressedAutocorrects[a].updatedAt || 0));
  const next = Object.create(null);
  for (let i = 0; i < MAX_SUPPRESSED_AUTOCORRECTS; i += 1) {
    const k = keys[i];
    next[k] = suppressedAutocorrects[k];
  }
  suppressedAutocorrects = next;
}

function recordAutocorrectUndoAdaptive(rawOriginal, rawReplaced) {
  if (!bgStoreOriginalWords) return { suppressedNow: false, undoCount: 0, key: '' };
  const orig = String(rawOriginal || '').trim().toLowerCase();
  const repl = String(rawReplaced || '').trim().toLowerCase();
  if (!orig || !repl || orig === repl) {
    return { suppressedNow: false, undoCount: 0, key: '' };
  }
  const wordKey = `${orig}\t*`;
  const existingWord = suppressedAutocorrects[wordKey];
  if (existingWord && existingWord.suppressed) {
    return { suppressedNow: false, undoCount: existingWord.undoCount || 1, key: wordKey };
  }
  const pairKey = `${orig}\t${repl}`;
  const prev = suppressedAutocorrects[pairKey];
  const nextCount = (prev ? Number(prev.undoCount) || 0 : 0) + 1;
  const wasSuppressed = Boolean(prev && prev.suppressed);
  const suppressed = wasSuppressed || nextCount >= 2;
  const suppressedNow = suppressed && !wasSuppressed;

  suppressedAutocorrects[pairKey] = {
    original: orig,
    replaced: repl,
    undoCount: nextCount,
    suppressed,
    source: prev && prev.source && prev.source !== 'undo' ? prev.source : 'undo',
    updatedAt: Date.now()
  };
  trimSuppressedAutocorrectsIfNeeded();
  if (suppressedNow) {
    rebuildSuppressedAutocorrectsCache();
    invalidateQueryCache();
  }
  persistSuppressedAutocorrects();
  return { suppressedNow, undoCount: nextCount, key: pairKey };
}

function addSuppressedAutocorrect(rawOriginal, rawReplaced, mode, source, deferPersist = false) {
  const orig = String(rawOriginal || '').trim().toLowerCase();
  const repl = String(rawReplaced || '').trim().toLowerCase();
  if (!orig) return null;
  const usePair = mode === 'pair' && repl && repl !== '*' && repl !== orig;
  const key = usePair ? `${orig}\t${repl}` : `${orig}\t*`;

  if (!usePair) {
    const keys = Object.keys(suppressedAutocorrects);
    for (let i = 0; i < keys.length; i += 1) {
      if (keys[i].startsWith(`${orig}\t`) && keys[i] !== key) {
        delete suppressedAutocorrects[keys[i]];
      }
    }
  }

  const prev = suppressedAutocorrects[key];
  suppressedAutocorrects[key] = {
    original: orig,
    replaced: usePair ? repl : '*',
    undoCount: Math.max(2, prev ? Number(prev.undoCount) || 0 : 0),
    suppressed: true,
    source:
      source === 'toast' || source === 'popup' || source === 'undo' || source === 'manual'
        ? source
        : 'manual',
    updatedAt: Date.now()
  };
  trimSuppressedAutocorrectsIfNeeded();
  rebuildSuppressedAutocorrectsCache();
  invalidateQueryCache();
  if (!deferPersist) persistSuppressedAutocorrects();
  return { key, entry: suppressedAutocorrects[key] };
}

function removeSuppressedAutocorrect(rawKey, rawOriginal, deferPersist = false) {
  let removed = false;
  const targetKey = typeof rawKey === 'string' ? rawKey.trim().toLowerCase() : '';
  if (targetKey && Object.prototype.hasOwnProperty.call(suppressedAutocorrects, targetKey)) {
    delete suppressedAutocorrects[targetKey];
    removed = true;
  }
  const orig = typeof rawOriginal === 'string' ? rawOriginal.trim().toLowerCase() : '';
  if (orig) {
    const keys = Object.keys(suppressedAutocorrects);
    for (let i = 0; i < keys.length; i += 1) {
      if (keys[i] === `${orig}\t*` || keys[i].startsWith(`${orig}\t`)) {
        delete suppressedAutocorrects[keys[i]];
        removed = true;
      }
    }
  }
  if (removed) {
    rebuildSuppressedAutocorrectsCache();
    invalidateQueryCache();
    if (!deferPersist) persistSuppressedAutocorrects();
  }
  return removed;
}

function normalizeSuggestionDismissals(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return Object.create(null);
  }
  const cleanList = [];
  const rawKeys = Object.keys(raw);
  for (let i = 0; i < rawKeys.length; i += 1) {
    const entry = raw[rawKeys[i]];
    if (!entry || typeof entry !== 'object') continue;
    const prefix = normalizeForSearch(String(entry.prefix || '').trim().toLowerCase());
    const word = String(entry.word || '').trim().toLowerCase();
    if (!prefix || !word || prefix.length > 32 || word.length > 48) continue;
    const count = Math.max(1, Math.min(50, Math.round(Number(entry.count) || 1)));
    const updatedAt = Number(entry.updatedAt) || Date.now();
    cleanList.push({ key: `${prefix}\t${word}`, prefix, word, count, updatedAt });
  }
  if (cleanList.length > MAX_SUGGESTION_DISMISSALS) {
    cleanList.sort((a, b) => b.updatedAt - a.updatedAt);
    cleanList.length = MAX_SUGGESTION_DISMISSALS;
  }
  const out = Object.create(null);
  for (let i = 0; i < cleanList.length; i += 1) {
    const item = cleanList[i];
    out[item.key] = {
      prefix: item.prefix,
      word: item.word,
      count: item.count,
      updatedAt: item.updatedAt
    };
  }
  return out;
}

function rebuildSuggestionDismissalsCache() {
  const next = new Map();
  const keys = Object.keys(suggestionDismissals);
  for (let i = 0; i < keys.length; i += 1) {
    const entry = suggestionDismissals[keys[i]];
    if (!entry || !entry.prefix || !entry.word || !(entry.count > 0)) continue;
    let bucket = next.get(entry.prefix);
    if (!bucket) {
      bucket = new Map();
      next.set(entry.prefix, bucket);
    }
    bucket.set(entry.word, { count: entry.count, updatedAt: entry.updatedAt || 0 });
  }
  dismissalsByPrefix = next;
}

function schedulePersistDismissals() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveDismissalsTimer) clearTimeout(saveDismissalsTimer);
  const epoch = storageResetEpoch;
  saveDismissalsTimer = setTimeout(() => {
    saveDismissalsTimer = null;
    if (epoch !== storageResetEpoch) return;
    storageLocalSetAsync({ suggestionDismissals: { ...suggestionDismissals } }, epoch).catch(() => {});
  }, 250);
}

function recordSuggestionDismissal(rawPrefix, rawWord) {
  if (!bgStoreOriginalWords) return { recorded: false, count: 0, key: '' };
  const rawLower = String(rawPrefix || '').trim().toLowerCase();
  const prefixNorm = normalizeForSearch(rawLower);
  const wordLower = String(rawWord || '').trim().toLowerCase();
  if (!prefixNorm || !wordLower || prefixNorm.length > 32 || wordLower.length > 48) {
    return { recorded: false, count: 0, key: '' };
  }

  const key = `${prefixNorm}\t${wordLower}`;
  const prev = suggestionDismissals[key];
  const nextCount = Math.min(50, (prev ? Number(prev.count) || 0 : 0) + 1);
  const now = Date.now();
  suggestionDismissals[key] = {
    prefix: prefixNorm,
    word: wordLower,
    count: nextCount,
    updatedAt: now
  };

  const keys = Object.keys(suggestionDismissals);
  if (keys.length > MAX_SUGGESTION_DISMISSALS) {
    keys.sort((a, b) => (suggestionDismissals[b].updatedAt || 0) - (suggestionDismissals[a].updatedAt || 0));
    const trimmed = Object.create(null);
    for (let i = 0; i < MAX_SUGGESTION_DISMISSALS; i += 1) {
      trimmed[keys[i]] = suggestionDismissals[keys[i]];
    }
    suggestionDismissals = trimmed;
    rebuildSuggestionDismissalsCache();
  } else {
    let bucket = dismissalsByPrefix.get(prefixNorm);
    if (!bucket) {
      bucket = new Map();
      dismissalsByPrefix.set(prefixNorm, bucket);
    }
    bucket.set(wordLower, { count: nextCount, updatedAt: now });
  }

  invalidateQueryCacheForWord(prefixNorm);
  if (rawLower && rawLower[0] !== prefixNorm[0]) {
    invalidateQueryCacheForWord(rawLower);
  }
  schedulePersistDismissals();
  return { recorded: true, count: nextCount, key };
}

function clearDismissalsForWord(rawWord) {
  const wordLower = String(rawWord || '').trim().toLowerCase();
  if (!wordLower) return false;
  let removed = false;
  const keys = Object.keys(suggestionDismissals);
  for (let i = 0; i < keys.length; i += 1) {
    const entry = suggestionDismissals[keys[i]];
    if (entry && entry.word === wordLower) {
      delete suggestionDismissals[keys[i]];
      removed = true;
    }
  }
  if (removed) {
    rebuildSuggestionDismissalsCache();
    invalidateQueryCache();
    schedulePersistDismissals();
  }
  return removed;
}

function recordEngineLatency(tookMs) {
  const v = Number(tookMs);
  if (Number.isFinite(v) && v >= 0 && v < 60000) {
    engineLatencySumMs += v;
    engineLatencyCount += 1;
  }
}

function recordE2ELatency(ms) {
  const v = Number(ms);
  if (Number.isFinite(v) && v >= 0 && v < 60000) {
    e2eLatencySumMs += v;
    e2eLatencyCount += 1;
  }
}

// Object defaults let us distinguish a missing setting from a truncated
// response. Keep absent modern keys out of mergeSettings so aliases still work.
async function readMigrationSettings(extra = {}) {
  const keys = [...SETTINGS_MOD.SETTING_KEYS, 'autoYo', 'acceptWithTab', 'acceptWithEnter', 'acceptWithDigits'];
  const request = { ...Object.fromEntries(keys.map(key => [key, null])), ...extra };
  const items = await readProfileStorage(request);
  if (!items || Object.keys(request).some(key => !Object.prototype.hasOwnProperty.call(items, key))) {
    throw new Error('Incomplete profile read');
  }
  for (const key of keys) {
    if (items[key] === null) delete items[key];
  }
  return items;
}

// An options page can save a modern key while the legacy snapshot is in flight.
// Retry once on an observed change. Never commit a second stale snapshot.
let migrationSettingsRevision = 0;

async function migrateInstalledSettings() {
  const epoch = storageResetEpoch;
  let revision = migrationSettingsRevision;
  let items = await readMigrationSettings();
  if (revision !== migrationSettingsRevision && epoch === storageResetEpoch) {
    revision = migrationSettingsRevision;
    items = await readMigrationSettings();
  }
  if (epoch !== storageResetEpoch || revision !== migrationSettingsRevision) {
    throw new Error('Profile migration superseded');
  }
  const merged = SETTINGS_MOD.mergeSettings(items);
  const patch = {};
  for (const key of SETTINGS_MOD.SETTING_KEYS) {
    if (!equivalentProfileValue(items[key], merged[key])) patch[key] = merged[key];
  }
  if (Object.keys(patch).length) await persistVerifiedProfilePatch(patch, epoch);
}

function loadUserData() {
  if (userDataReadyPromise) return userDataReadyPromise;
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();

  const epoch = storageResetEpoch;
  userDataReadyPromise = readMigrationSettings({
    uiStyleVersion: 0,
    ...disclosureKeys,
    userDict: {},
    ignoredWords: {},
    userBoosts: {},
    userBoostTimestamps: {},
    userBigrams: [],
    userTrigrams: [],
    unknownCounts: {},
    autocorrectLog: [],
    suppressedAutocorrects: {},
    suggestionDismissals: {},
    typingStats: {},
    usageMetrics: {}
  }).then((items) => {
    bgSettings = SETTINGS_MOD.mergeSettings(items);
    bgStoreOriginalWords = !disclosureBusy && !disclosureFailed && verifiedDisclosure(items)?.mode === 'personal';
    if ((Number(items.uiStyleVersion) || 0) < 2) {
      // Preserve explicit layouts. The marker is safe to retry on next startup.
      const stylePatch = { uiStyleVersion: 2 };
      if (!items.popupLayout) stylePatch.popupLayout = bgSettings.popupLayout;
      storageLocalSetAsync(stylePatch, epoch).catch(() => {});
    }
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
    if (items && typeof items.userBoostTimestamps === 'object' && !Array.isArray(items.userBoostTimestamps)) {
      userBoostTimestamps = { ...items.userBoostTimestamps };
    }
    if (items && typeof items.unknownCounts === 'object' && !Array.isArray(items.unknownCounts)) {
      unknownCounts = { ...items.unknownCounts };
    }
    autocorrectLog = normalizeAutocorrectLogList(items ? items.autocorrectLog : []);
    suppressedAutocorrects = normalizeSuppressedAutocorrects(items ? items.suppressedAutocorrects : {});
    suggestionDismissals = normalizeSuggestionDismissals(items ? items.suggestionDismissals : {});
    typingStats = normalizeTypingStats(items ? items.typingStats : {});
    usageMetrics = normalizeUsageMetrics(items ? items.usageMetrics : {});
    rebuildPersonalKeyDiscounts();
    rebuildUserDictCache();
    rebuildUserBoostsCache();
    rebuildIgnoredWordsCache();
    rebuildSuppressedAutocorrectsCache();
    rebuildSuggestionDismissalsCache();
    rebuildBigramCache(items ? items.userBigrams : []);
    rebuildTrigramCache(items ? items.userTrigrams : []);
  }).catch((err) => {
    userDataReadyPromise = null;
    throw err;
  });

  return userDataReadyPromise;
}

function persistUserDictImmediate() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();
  return storageLocalSetAsync({ userDict: { ...userDict } }, storageResetEpoch).catch(() => {});
}

function schedulePersistBoosts() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveBoostsTimer) clearTimeout(saveBoostsTimer);
  const epoch = storageResetEpoch;
  saveBoostsTimer = setTimeout(() => {
    saveBoostsTimer = null;
    if (epoch !== storageResetEpoch) return;
    storageLocalSetAsync(
      {
        userBoosts: { ...userBoosts },
        userBoostTimestamps: { ...userBoostTimestamps }
      },
      epoch
    ).catch(() => {});
  }, 200);
}

function schedulePersistUnknown() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveUnknownTimer) clearTimeout(saveUnknownTimer);
  const epoch = storageResetEpoch;
  saveUnknownTimer = setTimeout(() => {
    saveUnknownTimer = null;
    if (epoch !== storageResetEpoch) return;
    const keys = Object.keys(unknownCounts);
    if (keys.length > MAX_UNKNOWN_CACHE) {
      const trimmed = Object.create(null);
      const keep = keys.slice(keys.length - MAX_UNKNOWN_CACHE);
      for (let i = 0; i < keep.length; i += 1) {
        trimmed[keep[i]] = unknownCounts[keep[i]];
      }
      unknownCounts = trimmed;
    }
    storageLocalSetAsync({ unknownCounts: { ...unknownCounts } }, epoch).catch(() => {});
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
  const epoch = storageResetEpoch;
  saveBigramsTimer = setTimeout(() => {
    saveBigramsTimer = null;
    if (epoch !== storageResetEpoch) return;
    storageLocalSetAsync({ userBigrams: serializeBigrams() }, epoch).catch(() => {});
  }, 250);
}

function serializeTrigrams() {
  const arr = [];
  for (const rec of flatTrigrams.values()) {
    arr.push([rec.prev2, rec.prev1, rec.next, rec.count, rec.updatedAt]);
  }
  return arr;
}

function schedulePersistTrigrams() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveTrigramsTimer) clearTimeout(saveTrigramsTimer);
  const epoch = storageResetEpoch;
  saveTrigramsTimer = setTimeout(() => {
    saveTrigramsTimer = null;
    if (epoch !== storageResetEpoch) return;
    storageLocalSetAsync({ userTrigrams: serializeTrigrams() }, epoch).catch(() => {});
  }, 250);
}

// Drain prior writes before mutating a category. Dedicated verified writes are
// used by explicit profile operations; automatic debounced updates retain their
// existing asynchronous behaviour.
async function waitForProfileStorageWrites() {
  while (pendingStorageWrites.size) {
    await Promise.allSettled([...pendingStorageWrites]);
  }
}

function readProfileStorage(keys) {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local ||
      typeof chrome.storage.local.get !== 'function') {
    return Promise.reject(new Error('Profile storage unavailable'));
  }
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('Profile storage read failed'));
    try {
      const ret = chrome.storage.local.get(keys, (items) => {
        if (chrome.runtime.lastError) fail();
        else resolve(items);
      });
      if (ret && typeof ret.then === 'function') ret.then(resolve, fail);
    } catch (_) {
      fail();
    }
  });
}

function equivalentProfileValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' ||
      Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  return keysA.length === keysB.length && keysA.every((k, i) =>
    k === keysB[i] && equivalentProfileValue(a[k], b[k]));
}

async function verifyProfileStoragePatch(patch, verifyNoOtherKeys = false) {
  // Object defaults allow older browser-compatible test doubles to exercise the
  // same readback path, and a missing key must not pass as an empty collection.
  const defaults = Object.fromEntries(Object.keys(patch).map((key) => [key, null]));
  const actual = await readProfileStorage(verifyNoOtherKeys ? null : defaults);
  for (const key of Object.keys(patch)) {
    if (!Object.prototype.hasOwnProperty.call(actual || {}, key) ||
        !equivalentProfileValue(actual[key], patch[key])) {
      throw new Error('Profile storage verification failed: ' + key);
    }
  }
  if (verifyNoOtherKeys && Object.keys(actual).some((k) =>
      !Object.prototype.hasOwnProperty.call(patch, k))) {
    throw new Error('Profile reset verification failed: unexpected storage key');
  }
}

async function persistVerifiedProfilePatch(patch, expectedEpoch = storageResetEpoch) {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local ||
      typeof chrome.storage.local.set !== 'function') throw new Error('Profile storage unavailable');
  const result = await storageLocalSetAsync(patch, expectedEpoch);
  if (result && result.skipped) throw new Error('Profile storage write superseded');
  await verifyProfileStoragePatch(patch);
}

// A category deletion must invalidate matching historical rollback mutations,
// but should keep rollback support for unaffected categories and action ids.
function forgetLearningMutations(matches) {
  for (const entry of learningActionLedger.values()) {
    entry.mutations = (entry.mutations || []).filter((mutation) => !matches(mutation));
  }
}

function isDictionaryLearningMutation(mutation) {
  return mutation && ['userDict_inc', 'userDict_add', 'unknown_inc'].includes(mutation.kind);
}

function isNgramLearningMutation(mutation) {
  return mutation && (mutation.kind === 'bigram' || mutation.kind === 'trigram');
}

function buildFullResetPayload() {
  const freshSettings = SETTINGS_MOD.mergeSettings({});
  const emptyStats = createEmptyTypingStats();
  const emptyMetrics = createEmptyUsageMetrics();
  return {
    freshSettings,
    payload: {
      ...freshSettings,
      uiStyleVersion: 2,
      storeOriginalWords: false,
      userDict: {},
      ignoredWords: {},
      suppressedAutocorrects: {},
      userBoosts: {},
      userBoostTimestamps: {},
      userBigrams: [],
      userTrigrams: [],
      unknownCounts: {},
      userSnippets: {},
      autocorrectLog: [],
      punctuationUndoCounts: {},
      suggestionDismissals: {},
      typingStats: {
        version: emptyStats.version,
        totalCorrections: 0,
        totalSuggestionsAccepted: 0,
        totalCharsSaved: 0,
        totalUndos: 0,
        daily: {},
        typoPairs: {},
        keyMisses: {},
        speedWindow: []
      },
      usageMetrics: serializeUsageMetrics(emptyMetrics)
    }
  };
}

let profileResetInProgress = false;

function resetProfileMemory(freshSettings) {
  userDict = Object.create(null);
  ignoredWords = Object.create(null);
  suppressedAutocorrects = Object.create(null);
  userBoosts = Object.create(null);
  userBoostTimestamps = Object.create(null);
  unknownCounts = Object.create(null);
  flatBigrams = new Map();
  bigramsByPrev = new Map();
  flatTrigrams = new Map();
  trigramsByPair = new Map();
  suggestionDismissals = Object.create(null);
  dismissalsByPrefix = new Map();
  autocorrectLog = [];
  typingStats = createEmptyTypingStats();
  resetUsageMetricsState();
  learningActionLedger.clear();
  undoneActionIds.clear();
  cancelledActionIds.clear();
  incognitoIgnoredByScope.clear();
  incognitoSuppressedWordsByScope.clear();
  incognitoSuppressedPairsByScope.clear();
  engineLatencySumMs = 0;
  engineLatencyCount = 0;
  e2eLatencySumMs = 0;
  e2eLatencyCount = 0;
  bgSettings = freshSettings;
  bgStoreOriginalWords = false;
  // Clear the old index's query-derived caches before dropping its reference.
  clearAllQueryContextCaches();
  // Do not write a new snapshot merely because settings reverted to defaults.
  // The next normal request can lazily build a static index for those languages.
  if (activeLanguageIds.join(',') !== freshSettings.enabledLanguages.join(',')) {
    indexGeneration += 1;
    if (activeBuildingIndex) activeBuildingIndex._cancelled = true;
    if (searchIndex) searchIndex._cancelled = true;
    indexPromise = null;
    indexPromiseLangKey = '';
    searchIndex = null;
  }
  activeLanguageIds = freshSettings.enabledLanguages.slice();

  rebuildPersonalKeyDiscounts({ resetVersion: true });
  rebuildUserDictCache();
  rebuildUserBoostsCache();
  rebuildIgnoredWordsCache();
  rebuildSuppressedAutocorrectsCache();
  rebuildSuggestionDismissalsCache();
  clearAllQueryContextCaches();
  queryCache.resetStats();
}

async function performFullReset() {
  invalidateDisclosure();
  const resetEpoch = ++storageResetEpoch;
  cancelAllPendingPersistTimers();

  const inflight = [...pendingStorageWrites, ...pendingIdbWrites];
  if (inflight.length > 0) await Promise.allSettled(inflight);
  cancelAllPendingPersistTimers();

  const { freshSettings, payload } = buildFullResetPayload();
  if (!chrome.storage || !chrome.storage.local ||
      typeof chrome.storage.local.clear !== 'function' ||
      typeof chrome.storage.local.set !== 'function') throw new Error('Profile storage unavailable');

  pendingSelfTypingStatsWrites += 1;
  pendingSelfUsageMetricsWrites += 1;
  profileResetInProgress = true;
  try {
    await storageLocalClearAsync();
    resetProfileMemory(freshSettings);
    let storageError;
    try {
      await storageLocalSetAsync(payload, resetEpoch);
      await verifyProfileStoragePatch(payload, true);
    } catch (err) {
      // The old profile has already been cleared. Keep memory empty even if
      // repopulating default settings fails, and still attempt to clear IDB.
      storageError = err;
    }
    const idbResult = await clearIndexSnapshotsIDB();
    if (storageError) throw storageError;
    if (idbResult && idbResult.ok === false) {
      throw new Error(idbResult.error || 'Failed to clear IndexedDB cache');
    }
    return { ok: true, settings: freshSettings, storeOriginalWords: false, idbCleared: Boolean(idbResult && idbResult.cleared) };
  } finally {
    pendingSelfTypingStatsWrites = Math.max(0, pendingSelfTypingStatsWrites - 1);
    pendingSelfUsageMetricsWrites = Math.max(0, pendingSelfUsageMetricsWrites - 1);
    profileResetInProgress = false;
  }
}
