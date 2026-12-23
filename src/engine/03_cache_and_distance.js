  /**
   * Компактный O(1) LRU-кеш результатов поиска/автокоррекции.
   */
  function createQueryCache(maxSize) {
    const cap = Math.max(Number(maxSize) || DEFAULT_LRU_CAPACITY, 50);
    const map = new Map();
    let hits = 0;
    let misses = 0;

    return {
      capacity: cap,
      get(key) {
        if (!map.has(key)) {
          misses += 1;
          return null;
        }
        const val = map.get(key);
        map.delete(key);
        map.set(key, val);
        hits += 1;
        return val;
      },
      set(key, value) {
        if (map.has(key)) {
          map.delete(key);
        } else if (map.size >= cap) {
          const oldestKey = map.keys().next().value;
          map.delete(oldestKey);
        }
        map.set(key, value);
      },
      clear() {
        map.clear();
      },
      deleteWhere(predicate) {
        if (typeof predicate !== 'function' || map.size === 0) return 0;
        let removed = 0;
        for (const k of map.keys()) {
          if (predicate(k)) {
            map.delete(k);
            removed += 1;
          }
        }
        return removed;
      },
      getStats() {
        const total = hits + misses;
        return {
          size: map.size,
          capacity: cap,
          hits,
          misses,
          hitRate: total > 0 ? (hits / total) * 100 : 0
        };
      },
      resetStats() {
        hits = 0;
        misses = 0;
      }
    };
  }

  function buildCacheKey(kind, lowerOrRaw, prevWord, limit, opts, settings, index, personalKeyVersion, nowMs) {
    const agg = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const yo = opts.yoMode || settings.yoMode || 'force';
    const langsKey = index && index.activeLangIds ? index.activeLangIds.join(',') : '';
    const adaptiveEnabled =
      opts.adaptiveAutocorrect !== undefined
        ? opts.adaptiveAutocorrect !== false
        : settings.adaptiveAutocorrect !== false;
    const flags =
      (opts.allowAutocorrect !== false ? 1 : 0) |
      (opts.allowTypos !== false ? 2 : 0) |
      (opts.allowLayout !== false ? 4 : 0) |
      ((opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false) ? 8 : 0) |
      ((opts.keyboardProximity !== undefined ? opts.keyboardProximity !== false : settings.keyboardProximity !== false) ? 16 : 0) |
      ((opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false) ? 32 : 0) |
      ((opts.protectSlang !== undefined ? opts.protectSlang !== false : settings.protectSlang !== false) ? 64 : 0) |
      ((opts.translitSuggestions !== undefined ? opts.translitSuggestions !== false : settings.translitSuggestions !== false) ? 128 : 0) |
      (adaptiveEnabled ? 256 : 0) |
      ((opts.semanticRerank !== undefined ? opts.semanticRerank !== false : settings.semanticRerank !== false) ? 512 : 0) |
      (opts.isBOS ? 1024 : 0) |
      ((opts.neuralRerank !== undefined ? opts.neuralRerank !== false : settings.neuralRerank !== false) ? 2048 : 0) |
      (opts.ghostCompose ? 4096 : 0) |
      ((opts.siteStyleAdaptation !== undefined ? opts.siteStyleAdaptation !== false : settings.siteStyleAdaptation !== false) ? 8192 : 0) |
      (opts.autoYo !== false ? 16384 : 0);
    const minLen = Math.min(Math.max(Number(opts.minAutocorrectLength) || settings.minAutocorrectLength || 3, 2), 5);
    const prio = opts.priorityLanguage || settings.priorityLanguage || 'auto';
    const dir = opts.layoutDirection || settings.layoutDirection || 'both';
    const pkVer = adaptiveEnabled ? (Number(personalKeyVersion) || 0) : 0;
    const domainTag =
      (opts.siteStyleAdaptation !== undefined ? opts.siteStyleAdaptation !== false : settings.siteStyleAdaptation !== false) &&
      opts.siteHost &&
      typeof classifySiteDomain === 'function'
        ? classifySiteDomain(opts.siteHost)
        : '';
    const prev2Lower = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const prev3Lower = opts.prev3Word ? String(opts.prev3Word).trim().toLowerCase() : '';
    const prev4Lower = opts.prev4Word ? String(opts.prev4Word).trim().toLowerCase() : '';
    const prevPunct = opts.prevPunct ? String(opts.prevPunct).trim() : '';
    const prevClauseLower = opts.prevClauseWord ? String(opts.prevClauseWord).trim().toLowerCase() : '';
    let leftCtxHash = 0;
    const leftCtx = opts.leftContext;
    if (Array.isArray(leftCtx) && leftCtx.length > 0) {
      leftCtxHash = 2166136261 | 0;
      const capL = Math.min(leftCtx.length, 10);
      for (let i = 0; i < capL; i += 1) {
        const w = String(leftCtx[i] || '').toLowerCase();
        for (let c = 0; c < w.length; c += 1) {
          leftCtxHash = Math.imul(leftCtxHash ^ w.charCodeAt(c), 16777619);
        }
        leftCtxHash = Math.imul(leftCtxHash ^ 13, 16777619);
      }
    }
    let topicHash = 0;
    const topicWords = opts.topicWords;
    if (Array.isArray(topicWords) && topicWords.length > 0) {
      topicHash = 2166136261 | 0;
      const cap = Math.min(topicWords.length, 32);
      for (let i = 0; i < cap; i += 1) {
        const w = String(topicWords[i] || '');
        for (let c = 0; c < w.length; c += 1) {
          topicHash = Math.imul(topicHash ^ w.charCodeAt(c), 16777619);
        }
        topicHash = Math.imul(topicHash ^ 9, 16777619);
      }
    }
    let sessionHash = 0;
    const sessionWords = opts.sessionWords;
    if (Array.isArray(sessionWords) && sessionWords.length > 0) {
      sessionHash = 2166136261 | 0;
      const capS = Math.min(sessionWords.length, 24);
      for (let i = 0; i < capS; i += 1) {
        const item = sessionWords[i];
        const word = typeof item === 'string' ? item : (item && item.word ? String(item.word) : '');
        const count = Number(item && item.count) || 1;
        const proper = item && item.isProper !== undefined ? Boolean(item.isProper) : /^[А-ЯЁA-Z]/.test(word.trim());
        const w = JSON.stringify([word, count, proper]);
        for (let c = 0; c < w.length; c += 1) {
          sessionHash = Math.imul(sessionHash ^ w.charCodeAt(c), 16777619);
        }
        sessionHash = Math.imul(sessionHash ^ 11, 16777619);
      }
    }
    const extraCtxTag =
      prev3Lower || prev4Lower || prevPunct || prevClauseLower
        ? `|x${prev4Lower}\t${prev3Lower}\t${prevPunct}\t${prevClauseLower}`
        : '';
    const leftCtxTag = leftCtxHash !== 0 ? `|l${leftCtxHash >>> 0}` : '';
    const sessTag = sessionHash !== 0 ? `|s${sessionHash >>> 0}` : '';
    const domTag = domainTag ? `|d${domainTag}` : '';
    const nowTag = Number.isFinite(nowMs) ? `|n${nowMs}` : '';
    // Keep normalized fields for pair invalidation, preserve case for lookback rules.
    const rawPrev = JSON.stringify([opts.prevWord || '', opts.prev2Word || '']);
    return `${kind}|${lowerOrRaw}|${prev2Lower}|${prevWord}|${agg}|${yo}|${langsKey}|${limit}|${flags}|${minLen}|${prio}|${dir}|t${topicHash >>> 0}|pk${pkVer}${extraCtxTag}${leftCtxTag}${sessTag}${domTag}${nowTag}|r${rawPrev}`;
  }

  function isRussianSilentInsert(target, pos) {
    const ch = target[pos];
    const prev = pos > 0 ? target[pos - 1] : '';
    const next = pos + 1 < target.length ? target[pos + 1] : '';
    const next2 = pos + 2 < target.length ? target[pos + 2] : '';
    if (ch === 'ь' && (prev === 'т' || next === 'с')) return true;
    if (ch === 'д' && (next === 'ц' || (prev === 'з' && next === 'н'))) return true;
    if (ch === 'т' && prev === 'с' && next === 'н') return true;
    if (ch === 'л' && next === 'н' && next2 === 'ц') return true;
    if (ch === 'в' && (next === 'с' || prev === 'а') && (next === 'с' || next2 === 'т')) return true;
    if (ch === 'й' && /[аеёиоуыэюя]/.test(prev) && next !== '') return true;
    return false;
  }

  // The keyboard geometry is fixed per registry layout. Quantize once,
  // outside the word-pair DP. Never cache query text or personal discounts.
  const keyCostTables = new WeakMap();
  function getKeyCostTable(lang) {
    const positions = lang.keyPositions;
    if (!positions) return null;
    let table = keyCostTables.get(positions);
    if (table) return table;
    table = Object.create(null);
    const keys = Object.keys(positions);
    for (const a of keys) {
      const row = table[a] = Object.create(null);
      for (const b of keys) {
        const d = getKeyDistance(a, b, lang);
        row[b] = d <= 1.45 ? 0.35 : d <= 2.35 ? 0.75 : 1.20;
      }
    }
    keyCostTables.set(positions, table);
    return table;
  }

  function computeWeightedDamerauLevenshtein(query, target, lang, keyboardProximity, maxEdits, personalKeyDiscounts) {
    const m = query.length;
    const n = target.length;
    if (m === 0 || n === 0 || m > MAX_DP_LEN || n > MAX_DP_LEN || Math.abs(m - n) > maxEdits) {
      return { cost: 99, edits: 99 };
    }

    const isRu = Boolean(lang && lang.id === 'ru');
    const keyCosts = keyboardProximity && lang ? getKeyCostTable(lang) : null;
    const fallbackCost = keyboardProximity && lang ? 1.20 : 0.75;
    const personalOmitRow = personalKeyDiscounts ? personalKeyDiscounts._omit : null;
    const costBuf = DP_COST_BUF;
    const editBuf = DP_EDIT_BUF;
    const stride = DP_STRIDE;

    costBuf[0] = 0;
    editBuf[0] = 0;
    for (let i = 1; i <= m; i += 1) {
      const qChar = query[i - 1];
      const stepCost = i >= 2 && qChar === query[i - 2] ? 0.42 : 0.80;
      costBuf[i * stride] = costBuf[(i - 1) * stride] + stepCost;
      editBuf[i * stride] = i;
    }
    for (let j = 1; j <= n; j += 1) {
      const tChar = target[j - 1];
      let stepCost = 0.65;
      if (tChar === "'") stepCost = 0.20;
      else if (tChar === '-') stepCost = 0.25;
      else if (j >= 2 && tChar === target[j - 2]) stepCost = 0.42;
      else if (isRu && isRussianSilentInsert(target, j - 1)) stepCost = 0.35;
      if (personalOmitRow && stepCost > PERSONAL_OMIT_MIN_INS_COST) {
        const rawOmit = personalOmitRow[tChar];
        if (rawOmit > 0) {
          const clampedOmit = rawOmit > PERSONAL_OMIT_MAX_DISCOUNT ? PERSONAL_OMIT_MAX_DISCOUNT : rawOmit;
          stepCost = Math.max(PERSONAL_OMIT_MIN_INS_COST, stepCost - clampedOmit);
        }
      }
      costBuf[j] = costBuf[j - 1] + stepCost;
      editBuf[j] = j;
    }

    for (let i = 1; i <= m; i += 1) {
      const qChar = query[i - 1];
      const qPrev = i >= 2 ? query[i - 2] : '';
      const qNext = i < m ? query[i] : '';
      const keyRow = keyCosts && keyCosts[qChar];
      const personalRow = personalKeyDiscounts ? personalKeyDiscounts[qChar] : null;
      const rowOff = i * stride;
      const prevRowOff = (i - 1) * stride;

      let delCost = 0.85;
      if (qChar === qPrev || qChar === qNext) {
        delCost = 0.42;
      } else if (isRu && (qChar === 'ь' || qChar === 'ъ') && qPrev === 'т') {
        delCost = 0.32;
      } else if (keyRow && (keyRow[qPrev] === 0.35 || keyRow[qNext] === 0.35)) {
        delCost = 0.60;
      }

      for (let j = 1; j <= n; j += 1) {
        const tChar = target[j - 1];
        let subStepCost = 0;
        let subEdits = 0;
        if (qChar !== tChar) {
          subEdits = 1;
          const keyCost = keyRow?.[tChar] ?? fallbackCost;
          if (isRu) {
            const subRow = RU_SUB_COST_MAP[qChar];
            const phonCost = (subRow && subRow[tChar]) || 99;
            subStepCost = Math.min(keyCost, phonCost);
          } else {
            subStepCost = keyCost;
          }
          if (personalRow) {
            const rawDisc = personalRow[tChar];
            if (rawDisc > 0) {
              const clampedDisc = rawDisc > PERSONAL_KEY_MAX_DISCOUNT ? PERSONAL_KEY_MAX_DISCOUNT : rawDisc;
              subStepCost = Math.max(PERSONAL_KEY_MIN_SUB_COST, subStepCost - clampedDisc);
            }
          }
        }

        let bestCost = costBuf[prevRowOff + (j - 1)] + subStepCost;
        let bestEdits = editBuf[prevRowOff + (j - 1)] + subEdits;

        const dCost = costBuf[prevRowOff + j] + delCost;
        const dEdits = editBuf[prevRowOff + j] + 1;
        if (dCost < bestCost || (dCost === bestCost && dEdits < bestEdits)) {
          bestCost = dCost;
          bestEdits = dEdits;
        }

        let insStepCost = 0.65;
        if (tChar === "'") insStepCost = 0.20;
        else if (tChar === '-') insStepCost = 0.25;
        else if ((j >= 2 && tChar === target[j - 2]) || (j < n && tChar === target[j])) insStepCost = 0.42;
        else if (isRu && isRussianSilentInsert(target, j - 1)) insStepCost = 0.35;
        if (personalOmitRow && insStepCost > PERSONAL_OMIT_MIN_INS_COST) {
          const rawOmit = personalOmitRow[tChar];
          if (rawOmit > 0) {
            const clampedOmit = rawOmit > PERSONAL_OMIT_MAX_DISCOUNT ? PERSONAL_OMIT_MAX_DISCOUNT : rawOmit;
            insStepCost = Math.max(PERSONAL_OMIT_MIN_INS_COST, insStepCost - clampedOmit);
          }
        }

        const iCost = costBuf[rowOff + (j - 1)] + insStepCost;
        const iEdits = editBuf[rowOff + (j - 1)] + 1;
        if (iCost < bestCost || (iCost === bestCost && iEdits < bestEdits)) {
          bestCost = iCost;
          bestEdits = iEdits;
        }

        if (i >= 2 && j >= 2 && qChar === target[j - 2] && qPrev === tChar && qChar !== qPrev) {
          const tCost = costBuf[(i - 2) * stride + (j - 2)] + 0.40;
          const tEdits = editBuf[(i - 2) * stride + (j - 2)] + 1;
          if (tCost < bestCost || (tCost === bestCost && tEdits < bestEdits)) {
            bestCost = tCost;
            bestEdits = tEdits;
          }
        }

        costBuf[rowOff + j] = bestCost;
        editBuf[rowOff + j] = bestEdits;
      }
    }

    return {
      cost: costBuf[m * stride + n],
      edits: editBuf[m * stride + n]
    };
  }

  function computePersonalAdjacentTieBonus(query, target, lang, keyboardProximity, personalKeyDiscounts) {
    if (!personalKeyDiscounts || !query || !target || query.length !== target.length) {
      return 0;
    }
    let diffIdx = -1;
    for (let k = 0; k < query.length; k += 1) {
      if (query[k] !== target[k]) {
        if (diffIdx !== -1) return 0;
        diffIdx = k;
      }
    }
    if (diffIdx === -1) return 0;

    const qChar = query[diffIdx];
    const tChar = target[diffIdx];
    const row = personalKeyDiscounts[qChar];
    const rawDisc = row ? row[tChar] : 0;
    if (!(rawDisc > 0)) return 0;

    const clampedDisc = rawDisc > PERSONAL_KEY_MAX_DISCOUNT ? PERSONAL_KEY_MAX_DISCOUNT : rawDisc;
    let keyCost = 0.75;
    if (keyboardProximity && lang) {
      const dist = getKeyDistance(qChar, tChar, lang);
      if (dist <= 1.45) keyCost = 0.35;
      else if (dist <= 2.35) keyCost = 0.75;
      else keyCost = 1.20;
    }
    let baseSubCost = keyCost;
    if (lang && lang.id === 'ru') {
      const subRow = RU_SUB_COST_MAP[qChar];
      const phonCost = (subRow && subRow[tChar]) || 99;
      baseSubCost = Math.min(keyCost, phonCost);
    }

    const appliedInCost = baseSubCost - Math.max(PERSONAL_KEY_MIN_SUB_COST, baseSubCost - clampedDisc);
    const unusedDisc = clampedDisc - appliedInCost;
    if (unusedDisc <= 1e-9) return 0;
    return Math.min(PERSONAL_ADJ_MAX_BONUS, Math.round(unusedDisc * 1.35 * 1000) / 1000);
  }

  function isOneCharShift2(a, b) {
    if (a.length !== b.length || a.length < 4) return false;
    const len = a.length;
    let l = 0;
    while (l < len && a[l] === b[l]) l += 1;
    let r = len - 1;
    while (r >= 0 && a[r] === b[r]) r -= 1;
    if (r - l !== 2) return false;
    return (
      (a[l] === b[l + 1] && a[l + 1] === b[l + 2] && a[l + 2] === b[l]) ||
      (a[l] === b[l + 2] && a[l + 1] === b[l] && a[l + 2] === b[l + 1])
    );
  }

  function isIgnored(word, ignoredWordsSet) {
    if (!word || !ignoredWordsSet || ignoredWordsSet.size === 0) return false;
    return ignoredWordsSet.has(String(word).trim().toLowerCase());
  }

  function resolveWordLangPriorityWeight(wordLang, priorityLang) {
    if (!priorityLang || priorityLang === 'auto' || !wordLang) return 1;
    return wordLang === priorityLang ? 1.85 : 1;
  }

  function computeRecencyDecay(updatedAt, halfLifeDays, floor, nowMs) {
    if (!updatedAt || updatedAt <= 0) return 1;
    const now = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
    const ageDays = Math.max(0, (now - updatedAt) / 86400000);
    if (ageDays <= 0.01) return 1;
    return floor + (1 - floor) * Math.pow(0.5, ageDays / halfLifeDays);
  }

  function computeDismissalMultiplier(dismissalRec, nowMs) {
    if (!dismissalRec || !(dismissalRec.count > 0)) return 1;
    const count = Number(dismissalRec.count) || 0;
    const targetMult = count === 1 ? 0.55 : count === 2 ? 0.25 : 0.14;
    const recency = computeRecencyDecay(dismissalRec.updatedAt, 14, 0, nowMs);
    if (recency <= 0.02) return 1;
    return 1 - (1 - targetMult) * recency;
  }

  function computeEffectiveBoostScore(boostCount, updatedAt, nowMs) {
    if (!boostCount || boostCount <= 0) return 0;
    const raw = Math.min(450000, Math.round(95000 * Math.log2(boostCount + 1)));
    return Math.round(raw * computeRecencyDecay(updatedAt, 30, 0.35, nowMs));
  }

  function computeUserDictScore(entryCount, addedAt, nowMs) {
    const cnt = Math.max(1, Number(entryCount) || 1);
    const raw = Math.min(350000, Math.round(65000 + 85000 * Math.log2(cnt + 1)));
    return Math.round(raw * computeRecencyDecay(addedAt, 45, 0.55, nowMs));
  }

  function detectWordLangIdForUserEntry(word, registry, foldCfg) {
    const reg = getRegistry(registry);
    const norm = normalizeWithFold(word, foldCfg);
    for (let i = 0; i < reg.languages.length; i += 1) {
      if (reg.languages[i].singleLangLowerRe.test(norm)) {
        return reg.languages[i].id;
      }
    }
    return '';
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

  function detectLayoutSourceLanguage(rawToken, lowerQuery, langList) {
    const sample = rawToken || lowerQuery;
    if (!sample) return null;
    const langs = Array.isArray(langList) ? langList : [];
    for (let i = 0; i < langs.length; i += 1) {
      const lang = langs[i];
      if (!lang.layoutSwitchTarget || !lang.layoutLowerMap) continue;
      const lowerMap = lang.layoutLowerMap;
      const upperMap = lang.layoutUpperMap;
      let allMapped = true;
      let hasNonHyphen = false;
      for (let c = 0; c < sample.length; c += 1) {
        const ch = sample[c];
        if (ch === '-') continue;
        if (lowerMap[ch] || (upperMap && upperMap[ch])) {
          hasNonHyphen = true;
        } else {
          allMapped = false;
          break;
        }
      }
      if (allMapped && hasNonHyphen) {
        return lang;
      }
    }
    return null;
  }

  function convertLayoutCaseAware(rawToken, lowerQuery, lang, reg) {
    if (!lang || !lang.layoutLowerMap) return null;
    const src = rawToken || lowerQuery;
    if (!src) return null;
    const lowerMap = lang.layoutLowerMap;
    const upperMap = lang.layoutUpperMap;
    let out = '';
    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (ch === '-') {
        out += '-';
        continue;
      }
      const mapped = (upperMap && upperMap[ch]) || lowerMap[ch];
      if (!mapped) {
        return reg && typeof reg.convertByLanguageMap === 'function'
          ? reg.convertByLanguageMap(lowerQuery, lowerMap)
          : null;
      }
      out += mapped;
    }
    return out.toLowerCase();
  }

  function pickBestIndexedWordForLang(
    index,
    targetNorm,
    langId,
    strictYoEnabled,
    yoMode,
    ignoredWordsSet,
    hyphenSupport,
    foldCfg,
    userDict
  ) {
    const idxs = lookupNormIndices(index, targetNorm);
    if (!idxs || idxs.length === 0) return null;
    let bestWord = null;
    let bestFreq = 0;
    for (let i = 0; i < idxs.length; i += 1) {
      const idx = idxs[i];
      if (langId && getWordLangId(index, idx) !== langId) continue;
      let w = index.words[idx];
      if (yoMode === 'off' && w !== targetNorm) continue;
      if (!hyphenSupport && w.indexOf('-') !== -1) continue;
      if (
        strictYoEnabled &&
        normalizeWithFold(w, foldCfg) === w &&
        (!userDict || !Object.prototype.hasOwnProperty.call(userDict, w))
      ) {
        const yoV = index.strictYoMap.get(targetNorm);
        if (yoV) w = yoV;
      }
      if (isIgnored(w, ignoredWordsSet)) continue;
      const f = index.freqs[idx];
      if (!bestWord || f > bestFreq) {
        bestWord = w;
        bestFreq = f;
      }
    }
    return bestWord ? { word: bestWord, freq: bestFreq } : null;
  }

  // Scratch matrices and candidate indices can retain the last query even
  // though they are not caches. No result depends on their previous contents.
  function clearQueryScratch() {
    DP_COST_BUF.fill(0);
    DP_EDIT_BUF.fill(0);
    DEL_BUCKET_BUF.fill(0);
    CODE_BUF_A.fill(0);
  }

