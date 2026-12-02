function persistAutocorrectLog() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  chrome.storage.local.set({ autocorrectLog: autocorrectLog.slice() });
}

function appendAutocorrectLog(entry) {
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
  }
  return record;
}

function markAutocorrectLogUndone(id, rawOriginal, rawReplaced) {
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

function persistSuppressedAutocorrects() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  chrome.storage.local.set({ suppressedAutocorrects: { ...suppressedAutocorrects } });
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

function addSuppressedAutocorrect(rawOriginal, rawReplaced, mode, source) {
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
  persistSuppressedAutocorrects();
  return { key, entry: suppressedAutocorrects[key] };
}

function removeSuppressedAutocorrect(rawKey, rawOriginal) {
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
    persistSuppressedAutocorrects();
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
        uiStyleVersion: 0,
        userDict: {},
        ignoredWords: {},
        userBoosts: {},
        userBoostTimestamps: {},
        userBigrams: [],
        userTrigrams: [],
        unknownCounts: {},
        autocorrectLog: [],
        suppressedAutocorrects: {},
        typingStats: {}
      },
      (items) => {
        bgSettings = SETTINGS_MOD.mergeSettings(items);
        if ((Number(items && items.uiStyleVersion) || 0) < 2) {
          const stylePatch = { uiStyleVersion: 2 };
          if (!items || !items.popupLayout || items.popupLayout === 'vertical') {
            bgSettings.popupLayout = 'ghost';
            stylePatch.popupLayout = 'ghost';
          }
          chrome.storage.local.set(stylePatch);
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
        typingStats = normalizeTypingStats(items ? items.typingStats : {});
        rebuildPersonalKeyDiscounts();
        rebuildUserDictCache();
        rebuildUserBoostsCache();
        rebuildIgnoredWordsCache();
        rebuildSuppressedAutocorrectsCache();
        rebuildBigramCache(items ? items.userBigrams : []);
        rebuildTrigramCache(items ? items.userTrigrams : []);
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
    chrome.storage.local.set({
      userBoosts: { ...userBoosts },
      userBoostTimestamps: { ...userBoostTimestamps }
    });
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
  saveTrigramsTimer = setTimeout(() => {
    saveTrigramsTimer = null;
    chrome.storage.local.set({ userTrigrams: serializeTrigrams() });
  }, 250);
}

