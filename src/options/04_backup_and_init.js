  function sanitizeUserDict(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    const allowDigits = !currentSettings.ignoreWordsWithDigits;
    const re = allowDigits ? ALNUM_LEARNABLE_RE : PURE_LEARNABLE_RE;
    for (const k of Object.keys(raw)) {
      const entry = raw[k];
      if (!isPlainObject(entry) || typeof entry.word !== 'string') continue;
      const word = entry.word.trim().toLowerCase();
      if (!re.test(word)) continue;
      const count = Number(entry.count);
      const addedAt = Number(entry.addedAt);
      const source = typeof entry.source === 'string' && entry.source.trim() ? entry.source.trim() : 'manual';
      out[word] = {
        word,
        count: Number.isFinite(count) && count >= 1 ? Math.round(count) : 1,
        source,
        addedAt: Number.isFinite(addedAt) && addedAt > 0 ? addedAt : Date.now()
      };
    }
    return out;
  }

  function sanitizeIgnoredWords(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const k of Object.keys(raw)) {
      const entry = raw[k];
      const rawWord = isPlainObject(entry) && typeof entry.word === 'string' ? entry.word : k;
      const word = String(rawWord || '').trim().toLowerCase();
      if (!word || /\s/.test(word)) continue;
      const addedAt = isPlainObject(entry) ? Number(entry.addedAt) : 0;
      out[word] = { word, addedAt: Number.isFinite(addedAt) && addedAt > 0 ? addedAt : Date.now() };
    }
    return out;
  }

  function sanitizeSuppressedAutocorrects(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const k of Object.keys(raw)) {
      const entry = raw[k];
      if (!isPlainObject(entry)) continue;
      const orig = String(entry.original || '').trim().toLowerCase();
      const repl = String(entry.replaced || '').trim().toLowerCase();
      if (!orig || !repl || orig === repl) continue;
      const key = `${orig}\t${repl}`;
      const undoCount = Math.max(0, Math.min(999, Math.round(Number(entry.undoCount) || 0)));
      const updatedAt = Number(entry.updatedAt);
      out[key] = {
        original: orig,
        replaced: repl,
        undoCount,
        suppressed: Boolean(entry.suppressed),
        source:
          entry.source === 'undo' || entry.source === 'toast' || entry.source === 'popup'
            ? entry.source
            : 'manual',
        updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now()
      };
    }
    return out;
  }

  function sanitizeUserBoosts(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const k of Object.keys(raw)) {
      const word = String(k || '').trim().toLowerCase();
      if (!word || /\s/.test(word)) continue;
      const val = Number(raw[k]);
      if (Number.isFinite(val) && val > 0) {
        out[word] = Math.min(Math.round(val), 10000);
      }
    }
    return out;
  }

  function sanitizeUserBigrams(raw) {
    if (!Array.isArray(raw)) return [];
    const dedup = new Map();
    for (let i = 0; i < raw.length; i += 1) {
      const item = raw[i];
      if (!Array.isArray(item) || item.length < 2) continue;
      const prev = String(item[0] || '').trim().toLowerCase();
      const next = String(item[1] || '').trim().toLowerCase();
      if (!ALNUM_LEARNABLE_RE.test(prev) || !ALNUM_LEARNABLE_RE.test(next)) continue;
      const count = Number(item[2]);
      const updatedAt = Number(item[3]);
      const safeCount = Number.isFinite(count) && count > 0 ? Math.round(count) : 1;
      const safeUpdated = Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now();
      const key = `${prev}\t${next}`;
      const existing = dedup.get(key);
      if (!existing || safeCount > existing[2]) {
        dedup.set(key, [prev, next, safeCount, safeUpdated]);
      }
    }
    const list = Array.from(dedup.values());
    if (list.length > MAX_BIGRAMS) {
      list.sort((a, b) => b[2] - a[2] || b[3] - a[3]);
      list.length = MAX_BIGRAMS;
    }
    return list;
  }

  function sanitizeUserTrigrams(raw) {
    if (!Array.isArray(raw)) return [];
    const dedup = new Map();
    for (let i = 0; i < raw.length; i += 1) {
      const item = raw[i];
      if (!Array.isArray(item) || item.length < 3) continue;
      const prev2 = String(item[0] || '').trim().toLowerCase();
      const prev1 = String(item[1] || '').trim().toLowerCase();
      const next = String(item[2] || '').trim().toLowerCase();
      if (!ALNUM_LEARNABLE_RE.test(prev2) || !ALNUM_LEARNABLE_RE.test(prev1) || !ALNUM_LEARNABLE_RE.test(next)) {
        continue;
      }
      const count = Number(item[3]);
      const updatedAt = Number(item[4]);
      const safeCount = Number.isFinite(count) && count > 0 ? Math.round(count) : 1;
      const safeUpdated = Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now();
      const key = `${prev2}\t${prev1}\t${next}`;
      const existing = dedup.get(key);
      if (!existing || safeCount > existing[3]) {
        dedup.set(key, [prev2, prev1, next, safeCount, safeUpdated]);
      }
    }
    const list = Array.from(dedup.values());
    if (list.length > MAX_TRIGRAMS) {
      list.sort((a, b) => b[3] - a[3] || b[4] - a[4]);
      list.length = MAX_TRIGRAMS;
    }
    return list;
  }

  function sanitizeUserSnippets(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const k of Object.keys(raw)) {
      const item = raw[k];
      if (!isPlainObject(item) || typeof item.trigger !== 'string' || typeof item.expansion !== 'string') {
        continue;
      }
      const trigger = item.trigger.trim();
      const expansion = item.expansion.trim();
      if (!trigger || /\s/.test(trigger) || !expansion) continue;
      const updatedAt = Number(item.updatedAt);
      const caseSensitive = item.caseSensitive === true;
      const mapKey = caseSensitive ? trigger : trigger.toLowerCase();
      out[mapKey] = {
        trigger,
        expansion,
        caseSensitive,
        updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now()
      };
    }
    return out;
  }

  function sanitizeKeyMisses(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const ch of Object.keys(raw)) {
      if (ch.length !== 1) continue;
      const item = raw[ch];
      if (!isPlainObject(item) || !isPlainObject(item.wrong)) continue;
      const wrongOut = {};
      let sumWrong = 0;
      for (const wKey of Object.keys(item.wrong)) {
        if (wKey !== '_omit' && wKey.length !== 1) continue;
        const wCnt = Number(item.wrong[wKey]);
        if (!Number.isFinite(wCnt) || wCnt < 1) continue;
        const cleanCnt = Math.min(100000, Math.round(wCnt));
        wrongOut[wKey] = cleanCnt;
        sumWrong += cleanCnt;
      }
      if (sumWrong <= 0) continue;
      const rawTotal = Number(item.count);
      const cleanTotal =
        Number.isFinite(rawTotal) && rawTotal >= 1
          ? Math.min(1000000, Math.max(sumWrong, Math.round(rawTotal)))
          : sumWrong;
      out[ch] = { count: cleanTotal, wrong: wrongOut };
    }
    return out;
  }

  const BACKUP_USAGE_AC_TYPES = ['typo', 'layout', 'lookback', 'split/merge', 'ru-morph', 'snippet'];
  const BACKUP_USAGE_SOURCES = ['neural', 'ngram', 'morph', 'userDict', 'session'];
  const BACKUP_USAGE_LATENCY_BUCKETS = 10;

  function sanitizeUsageMetrics(raw) {
    const safeInt = (v) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.min(1000000000, Math.floor(n)) : 0;
    };
    const suggestions = {
      shown: 0,
      acceptedRank1: 0,
      acceptedRank2: 0,
      acceptedRank3Plus: 0,
      dismissed: 0
    };
    const sources = {};
    for (const s of BACKUP_USAGE_SOURCES) sources[s] = 0;
    const autocorrect = {};
    for (const t of BACKUP_USAGE_AC_TYPES) autocorrect[t] = { applied: 0, undone: 0, lateEdited: 0 };
    const latency = {
      buckets: new Array(BACKUP_USAGE_LATENCY_BUCKETS).fill(0),
      count: 0,
      sumMs: 0
    };

    if (!isPlainObject(raw)) {
      return { version: 1, suggestions, sources, autocorrect, latency };
    }
    if (isPlainObject(raw.suggestions)) {
      suggestions.shown = safeInt(raw.suggestions.shown);
      suggestions.acceptedRank1 = safeInt(raw.suggestions.acceptedRank1);
      suggestions.acceptedRank2 = safeInt(raw.suggestions.acceptedRank2);
      suggestions.acceptedRank3Plus = safeInt(raw.suggestions.acceptedRank3Plus);
      suggestions.dismissed = safeInt(raw.suggestions.dismissed);
    }
    if (isPlainObject(raw.sources)) {
      for (const s of BACKUP_USAGE_SOURCES) sources[s] = safeInt(raw.sources[s]);
    }
    if (isPlainObject(raw.autocorrect)) {
      for (const t of BACKUP_USAGE_AC_TYPES) {
        if (isPlainObject(raw.autocorrect[t])) {
          autocorrect[t] = {
            applied: safeInt(raw.autocorrect[t].applied),
            undone: safeInt(raw.autocorrect[t].undone),
            lateEdited: safeInt(raw.autocorrect[t].lateEdited)
          };
        }
      }
    }
    if (isPlainObject(raw.latency)) {
      let sumBuckets = 0;
      if (Array.isArray(raw.latency.buckets)) {
        for (let i = 0; i < BACKUP_USAGE_LATENCY_BUCKETS; i += 1) {
          const c = safeInt(raw.latency.buckets[i]);
          latency.buckets[i] = c;
          sumBuckets += c;
        }
      }
      latency.count = Math.max(safeInt(raw.latency.count), sumBuckets);
      const rawSum = Number(raw.latency.sumMs);
      latency.sumMs = Number.isFinite(rawSum) && rawSum >= 0 ? Math.round(rawSum * 100) / 100 : 0;
    }
    return { version: 1, suggestions, sources, autocorrect, latency };
  }

  function parseAndValidateBackup(rawText) {
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (_) {
      return { ok: false, error: 'Некорректный JSON-файл (ошибка синтаксиса)' };
    }

    if (!isPlainObject(parsed)) {
      return { ok: false, error: 'Неверная структура файла: ожидается JSON-объект' };
    }
    if (parsed.format !== 'ru-en-t9-backup') {
      return { ok: false, error: 'Файл не является резервной копией T9 (неверный формат)' };
    }
    if (
      typeof parsed.schemaVersion !== 'number' ||
      !Number.isFinite(parsed.schemaVersion) ||
      parsed.schemaVersion < 1
    ) {
      return { ok: false, error: 'Неподдерживаемая версия схемы резервной копии' };
    }
    if (!isPlainObject(parsed.data)) {
      return { ok: false, error: 'Отсутствует раздел data в резервной копии' };
    }

    const data = parsed.data;
    const hasAnyKnownSection =
      'settings' in data ||
      'disabledSites' in data ||
      'allowedSites' in data ||
      'siteFilterMode' in data ||
      'userDict' in data ||
      'ignoredWords' in data ||
      'suppressedAutocorrects' in data ||
      'userBoosts' in data ||
      'userBigrams' in data ||
      'userTrigrams' in data ||
      'userSnippets' in data ||
      'personalKeyMisses' in data ||
      'usageMetrics' in data;
    if (!hasAnyKnownSection) {
      return { ok: false, error: 'В резервной копии нет поддерживаемых разделов данных' };
    }

    if ('settings' in data && !isPlainObject(data.settings)) {
      return { ok: false, error: 'Повреждён раздел settings' };
    }
    if ('disabledSites' in data && !Array.isArray(data.disabledSites)) {
      return { ok: false, error: 'Повреждён раздел disabledSites' };
    }
    if ('allowedSites' in data && !Array.isArray(data.allowedSites)) {
      return { ok: false, error: 'Повреждён раздел allowedSites' };
    }
    if ('userDict' in data && !isPlainObject(data.userDict)) {
      return { ok: false, error: 'Повреждён раздел userDict' };
    }
    if ('ignoredWords' in data && !isPlainObject(data.ignoredWords)) {
      return { ok: false, error: 'Повреждён раздел ignoredWords' };
    }
    if ('suppressedAutocorrects' in data && !isPlainObject(data.suppressedAutocorrects)) {
      return { ok: false, error: 'Повреждён раздел suppressedAutocorrects' };
    }
    if ('userBoosts' in data && !isPlainObject(data.userBoosts)) {
      return { ok: false, error: 'Повреждён раздел userBoosts' };
    }
    if ('userBigrams' in data && !Array.isArray(data.userBigrams)) {
      return { ok: false, error: 'Повреждён раздел userBigrams' };
    }
    if ('userTrigrams' in data && !Array.isArray(data.userTrigrams)) {
      return { ok: false, error: 'Повреждён раздел userTrigrams' };
    }
    if ('userSnippets' in data && !isPlainObject(data.userSnippets)) {
      return { ok: false, error: 'Повреждён раздел userSnippets' };
    }
    if ('personalKeyMisses' in data && !isPlainObject(data.personalKeyMisses)) {
      return { ok: false, error: 'Повреждён раздел personalKeyMisses' };
    }
    if ('usageMetrics' in data && !isPlainObject(data.usageMetrics)) {
      return { ok: false, error: 'Повреждён раздел usageMetrics' };
    }

    const patchToSave = {};
    const summaryParts = [];

    if ('settings' in data) {
      const merged = normalizeSettings({ ...currentSettings, ...data.settings });
      // Если сайты не включены в выборочный экспорт, не затираем их случайными значениями из settings.
      if (!('disabledSites' in data) && !('disabledSites' in data.settings)) {
        merged.disabledSites = currentSettings.disabledSites;
      }
      if (!('allowedSites' in data) && !('allowedSites' in data.settings)) {
        merged.allowedSites = currentSettings.allowedSites;
      }
      if (!('siteFilterMode' in data) && !('siteFilterMode' in data.settings)) {
        merged.siteFilterMode = currentSettings.siteFilterMode;
      }
      Object.assign(patchToSave, merged);
      summaryParts.push('настройки');
    }

    if ('siteFilterMode' in data) {
      patchToSave.siteFilterMode = data.siteFilterMode === 'whitelist' ? 'whitelist' : 'blacklist';
    }
    if ('disabledSites' in data) {
      patchToSave.disabledSites = SETTINGS_MOD
        ? SETTINGS_MOD.sanitizeSiteList(data.disabledSites)
        : data.disabledSites;
    }
    if ('allowedSites' in data) {
      patchToSave.allowedSites = SETTINGS_MOD
        ? SETTINGS_MOD.sanitizeSiteList(data.allowedSites)
        : data.allowedSites;
    }
    if ('disabledSites' in data || 'allowedSites' in data || 'siteFilterMode' in data) {
      summaryParts.push('сайты');
    }

    if ('userDict' in data) {
      patchToSave.userDict = sanitizeUserDict(data.userDict);
      patchToSave.unknownCounts = {};
      summaryParts.push(`слов: ${Object.keys(patchToSave.userDict).length}`);
    }
    if ('ignoredWords' in data) {
      patchToSave.ignoredWords = sanitizeIgnoredWords(data.ignoredWords);
      summaryParts.push(`исключений: ${Object.keys(patchToSave.ignoredWords).length}`);
    }
    if ('suppressedAutocorrects' in data) {
      patchToSave.suppressedAutocorrects = sanitizeSuppressedAutocorrects(data.suppressedAutocorrects);
      summaryParts.push(`правил: ${Object.keys(patchToSave.suppressedAutocorrects).length}`);
    }
    if ('userBoosts' in data) {
      patchToSave.userBoosts = sanitizeUserBoosts(data.userBoosts);
    }
    if ('userBigrams' in data) {
      patchToSave.userBigrams = sanitizeUserBigrams(data.userBigrams);
      summaryParts.push(`биграмм: ${patchToSave.userBigrams.length}`);
    }
    if ('userTrigrams' in data) {
      patchToSave.userTrigrams = sanitizeUserTrigrams(data.userTrigrams);
      summaryParts.push(`триграмм: ${patchToSave.userTrigrams.length}`);
    }
    if ('userSnippets' in data) {
      patchToSave.userSnippets = sanitizeUserSnippets(data.userSnippets);
      summaryParts.push(`сниппетов: ${Object.keys(patchToSave.userSnippets).length}`);
    }
    let importedKeyMisses;
    if ('personalKeyMisses' in data) {
      importedKeyMisses = sanitizeKeyMisses(data.personalKeyMisses);
      summaryParts.push(`модель клавиш: ${Object.keys(importedKeyMisses).length}`);
    }
    if ('usageMetrics' in data) {
      patchToSave.usageMetrics = sanitizeUsageMetrics(data.usageMetrics);
      summaryParts.push('метрики полезности');
    }

    return {
      ok: true,
      payload: patchToSave,
      importedKeyMisses,
      summaryText: summaryParts.join(', ')
    };
  }

  function loadInitial() {
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(
        {
          ...DEFAULT_SETTINGS,
          userDict: {},
          ignoredWords: {},
          suppressedAutocorrects: {},
          userBigrams: [],
          userTrigrams: [],
          userSnippets: {},
          autocorrectLog: []
        },
        (items) => {
          currentSettings = normalizeSettings(items);
          currentUserDict = isPlainObject(items && items.userDict) ? items.userDict : {};
          currentIgnoredWords = isPlainObject(items && items.ignoredWords) ? items.ignoredWords : {};
          currentSuppressedAutocorrects = isPlainObject(items && items.suppressedAutocorrects)
            ? items.suppressedAutocorrects
            : {};
          currentUserBigrams = Array.isArray(items && items.userBigrams) ? items.userBigrams : [];
          currentUserTrigrams = Array.isArray(items && items.userTrigrams) ? items.userTrigrams : [];
          currentSnippets = isPlainObject(items && items.userSnippets) ? items.userSnippets : {};
          currentAutocorrectLog = Array.isArray(items && items.autocorrectLog) ? items.autocorrectLog : [];
          renderAll();
          renderAutocorrectLog();
          renderTypingStats(currentTypingStats);
          fetchStats(currentSettings.enabledLanguages);
          updateStorageUsage();
        }
      );
    } else {
      fetchStats();
    }
  }

  // Navigation
  for (let i = 0; i < tabBtns.length; i += 1) {
    tabBtns[i].addEventListener('click', () => {
      switchTab(tabBtns[i].dataset.tab);
    });
  }

  // Quick Presets
  for (let i = 0; i < presetBtns.length; i += 1) {
    presetBtns[i].addEventListener('click', () => {
      const presetKey = presetBtns[i].dataset.preset;
      const preset = SETTING_PRESETS[presetKey];
      if (!preset) return;
      savePatch(preset.patch);
      if (presetFeedbackEl) {
        presetFeedbackEl.textContent = `Применён пресет «${preset.label}»`;
      }
    });
  }

