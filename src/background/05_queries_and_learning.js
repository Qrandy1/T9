function getBaseFrequency(index, lowerWord) {
  return ENGINE.getBaseFrequency(index, lowerWord, FOLD_CFG);
}

function isKnownWord(index, lowerWord, normWord, yoMode) {
  return ENGINE.isKnownWord(index, lowerWord, normWord, yoMode, getEngineContext());
}

function collectPrefixMatches(index, normPrefix, lowerPrefix, limit, options = {}) {
  return ENGINE.collectPrefixMatches(index, normPrefix, lowerPrefix, limit, options, getEngineContext(options && options.nowMs));
}

function findFuzzyAndLayoutCandidates(index, lowerQuery, normQuery, bestPrefixFreq, options = {}) {
  return ENGINE.findFuzzyAndLayoutCandidates(
    index,
    lowerQuery,
    normQuery,
    bestPrefixFreq,
    options,
    getEngineContext(options && options.nowMs)
  );
}

function querySuggestions(index, rawPrefix, requestedLimit, options = {}) {
  return ENGINE.querySuggestions(index, rawPrefix, requestedLimit, options, getEngineContext(options && options.nowMs));
}

function queryAutocorrectOnly(index, rawWord, options = {}) {
  return ENGINE.queryAutocorrectOnly(index, rawWord, options, getEngineContext(options && options.nowMs));
}

function findLayoutSwitchStart(index, lineText, direction) {
  return ENGINE.findLayoutSwitchStart(index, lineText, direction, getEngineContext());
}

function applyCaseForSelection(replacement, source) {
  if (!replacement || !source) return replacement || '';
  const letters = source.replace(/[^a-zA-Zа-яА-ЯёЁ]/g, '');
  if (
    letters.length >= 2 &&
    letters === letters.toUpperCase() &&
    letters !== letters.toLowerCase()
  ) {
    return replacement.toUpperCase();
  }
  const firstLetter = letters.charAt(0);
  if (
    firstLetter &&
    firstLetter === firstLetter.toUpperCase() &&
    firstLetter !== firstLetter.toLowerCase()
  ) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function buildPunctuationRuleOptions(opts) {
  const o = opts || {};
  return {
    punctuationMode: bgSettings.punctuationMode,
    typographySpaces: o.typographySpaces !== undefined ? Boolean(o.typographySpaces) : bgSettings.typographySpaces !== false,
    typographyQuotes: o.typographyQuotes !== undefined ? Boolean(o.typographyQuotes) : bgSettings.typographyQuotes !== false,
    typographyEllipsis: o.typographyEllipsis !== undefined ? Boolean(o.typographyEllipsis) : bgSettings.typographyEllipsis !== false,
    typographyDash: o.typographyDash !== undefined ? Boolean(o.typographyDash) : bgSettings.typographyDash !== false,
    typographyRanges: o.typographyRanges !== undefined ? Boolean(o.typographyRanges) : bgSettings.typographyRanges !== false,
    isFiniteVerb: (word) => {
      if (!ruMorph) return null;
      if (ENGINE.lookupRuVerb(word, ruMorph)) return true;
      if (ruMorph.nounMap.has(word) || ruMorph.adjMap.has(word)) return false;
      return null;
    },
    nominalReadings: (word) => ruMorph ? ENGINE.analyzeRuNominalWord(word, word.toLocaleLowerCase('ru').replace(/ё/g, 'е'), ruMorph) : null,
    nominalListCompatible: (items) => {
      if (!ruMorph || !Array.isArray(items) || items.length < 3) return false;
      const lists = items.map((word) => ENGINE.analyzeRuNominalWord(
        word,
        word.toLocaleLowerCase('ru').replace(/ё/g, 'е'),
        ruMorph
      ));
      if (lists.some((list) => !Array.isArray(list))) return false;
      let common = 0x7fffffff;
      for (const list of lists) {
        let wordCases = 0;
        for (const reading of list) {
          if (reading.pos === 'noun') wordCases |= reading.caseMask;
        }
        common &= wordCases;
      }
      return Boolean(common & ~ENGINE.RU_CASE_NOM);
    }
  };
}

function fixSelectedText(index, rawText, opts = {}) {
  if (typeof rawText !== 'string' || !rawText || rawText.length > 4000) {
    return { fixedText: typeof rawText === 'string' ? rawText : '', changedCount: 0, edits: [] };
  }

  const enableSmartCommas =
    opts.smartRussianCommas !== undefined
      ? Boolean(opts.smartRussianCommas)
      : bgSettings.smartRussianCommas !== false;
  const enabledLanguages = Array.isArray(opts.enabledLanguages) ? opts.enabledLanguages : bgSettings.enabledLanguages;
  const canUsePunctuationRules =
    enableSmartCommas &&
    (!Array.isArray(enabledLanguages) || enabledLanguages.includes('ru')) &&
    typeof T9_PUNCTUATION_RULES !== 'undefined';

  // Явное действие «Пунктуация» в мини-панели: только знаки и типографика,
  // слова, разметка и абзацы не меняются. Превью возвращает список правок.
  if (opts.punctuationOnly) {
    if (!canUsePunctuationRules) return { fixedText: rawText, changedCount: 0, edits: [] };
    const punctuation = T9_PUNCTUATION_RULES.apply(rawText, buildPunctuationRuleOptions(opts));
    return {
      fixedText: punctuation.text,
      changedCount: punctuation.edits.length,
      edits: punctuation.edits.map((edit) => ({
        start: edit.start,
        end: edit.end,
        original: edit.original,
        replacement: edit.replacement,
        reason: edit.reason,
        category: edit.category,
        subtype: edit.subtype || ''
      }))
    };
  }

  const parts = rawText.split(/(\s+)/);
  let changedCount = 0;
  let prevWord = '';
  let prev2Word = '';
  let prev3Word = '';
  let prev4Word = '';
  let prevPunct = '';
  let prevClauseWord = '';
  let isBOS = true;
  let prevTokenPartIdx = -1;
  let prevLead = '';
  let prevRawCore = '';
  let prevTrail = '';
  const sentenceTopicWords = [];

  const pushTopicWord = (w) => {
    if (!w) return;
    const toks = String(w).trim().toLowerCase().split(/\s+/);
    for (let t = 0; t < toks.length; t += 1) {
      const tk = toks[t];
      if (tk.length >= 3) {
        sentenceTopicWords.push(tk);
        if (sentenceTopicWords.length > 20) sentenceTopicWords.shift();
      }
    }
  };

  const resetPrev = (nextIsBOS) => {
    prevWord = '';
    prev2Word = '';
    prev3Word = '';
    prev4Word = '';
    prevPunct = '';
    prevClauseWord = '';
    isBOS = nextIsBOS !== false;
    prevTokenPartIdx = -1;
    prevLead = '';
    prevRawCore = '';
    prevTrail = '';
  };

  const advanceWordHistory = (wordText, partIdx, leadStr, trailStr) => {
    const tokens = String(wordText || '').trim().split(/\s+/).filter(Boolean);
    for (let t = 0; t < tokens.length; t += 1) {
      prev4Word = prev3Word;
      prev3Word = prev2Word;
      prev2Word = prevWord;
      prevWord = tokens[t].toLowerCase();
      pushTopicWord(prevWord);
    }
    prevPunct = '';
    prevClauseWord = '';
    isBOS = false;
    prevTokenPartIdx = partIdx;
    prevLead = leadStr;
    prevRawCore = tokens.length > 0 ? tokens[tokens.length - 1] : wordText;
    prevTrail = trailStr;
  };

  const makeQueryOpts = () => ({
    ...opts,
    prevWord: prevRawCore || prevWord,
    prev2Word,
    prev3Word,
    prev4Word,
    prevPunct,
    prevClauseWord,
    isBOS,
    topicWords: sentenceTopicWords.slice(-16)
  });

  for (let i = 0; i < parts.length; i += 2) {
    const chunk = parts[i];
    if (!chunk) continue;

    const trimmedChunk = chunk.trim();
    const isIgnoredToken =
      /^https?:\/\//i.test(trimmedChunk) ||
      /^www\./i.test(trimmedChunk) ||
      /\S+@\S+\.\S+/.test(trimmedChunk) ||
      /^[@#]/.test(trimmedChunk) ||
      /^\/[a-zA-Zа-яА-ЯёЁ0-9_-]+$/.test(trimmedChunk) ||
      /^:[a-zA-Z0-9_+-]+:?$/.test(trimmedChunk);
    if (isIgnoredToken) {
      resetPrev(false);
      continue;
    }

    let lead = '';
    let core = '';
    let trail = '';
    let res = null;
    const qOpts = makeQueryOpts();

    const hasLatin = /[a-zA-Z]/.test(chunk);
    const hasCyr = /[а-яА-ЯёЁ]/.test(chunk);
    const hasLayoutPunct = /[\[\]{};':",.<>`~]/.test(chunk);

    if (hasLatin && !hasCyr && hasLayoutPunct) {
      const mLayout = chunk.match(/^([«"(\s]*)(.*?)([»")!?]*)$/);
      if (mLayout && mLayout[2]) {
        lead = mLayout[1];
        core = mLayout[2];
        trail = mLayout[3];
        if (!/\d/.test(core) || opts.ignoreWordsWithDigits === false) {
          res = queryAutocorrectOnly(index, core, qOpts);
        }
        if (/[.,;:!?)]$/.test(core)) {
          const mTrim = core.match(/^(.*?)([.,;:!?)]+)$/);
          if (mTrim && mTrim[1]) {
            const altCore = mTrim[1];
            const altTrail = mTrim[2] + trail;
            if (!/\d/.test(altCore) || opts.ignoreWordsWithDigits === false) {
              const altRes = queryAutocorrectOnly(index, altCore, qOpts);
              if (
                altRes &&
                altRes.autocorrect &&
                (!res || !res.autocorrect || res.autocorrect === altRes.autocorrect)
              ) {
                core = altCore;
                trail = altTrail;
                res = altRes;
              }
            }
          }
        }
      }
    }

    if (!core) {
      const mWord = chunk.match(/^([^a-zA-Zа-яА-ЯёЁ0-9]*)([a-zA-Zа-яА-ЯёЁ0-9'-]+)([^a-zA-Zа-яА-ЯёЁ0-9]*)$/);
      if (!mWord) {
        resetPrev(false);
        continue;
      }
      lead = mWord[1];
      core = mWord[2];
      trail = mWord[3];
    }

    if (!core || (opts.ignoreWordsWithDigits !== false && /\d/.test(core))) {
      resetPrev(false);
      continue;
    }

    if (!res) {
      res = queryAutocorrectOnly(index, core, qOpts);
    }

    if (res && res.ok && res.autocorrect) {
      if (res.replacePrevWord) {
        // Ответ относится к паре целиком. При несовпадении границ пропускаем
        // его, сохраняя текущее слово в истории для следующего запроса.
        const canEditPair = i >= 2 && prevTokenPartIdx === i - 2 &&
          !prevTrail && !lead && parts[i - 1] === ' ' &&
          parts[prevTokenPartIdx] === prevLead + prevRawCore;
        if (canEditPair && res.prevReplacement) {
          const fixedPrev = applyCaseForSelection(res.prevReplacement, prevRawCore);
          if (fixedPrev !== prevRawCore) {
            parts[prevTokenPartIdx] = prevLead + fixedPrev;
            prevWord = fixedPrev.toLowerCase();
            prevRawCore = fixedPrev;
            changedCount += 1;
          }
        } else if (canEditPair) {
          const mergedWord = applyCaseForSelection(res.autocorrect, prevRawCore);
          parts.splice(prevTokenPartIdx, 3, prevLead + mergedWord + trail);
          i = prevTokenPartIdx;
          changedCount += 1;
          if (/[.!?…\n]/.test(trail) || (i + 1 < parts.length && /\n/.test(parts[i + 1]))) {
            resetPrev(true);
          } else if (trail.indexOf(',') !== -1) {
            const clauseTok = mergedWord.toLowerCase();
            resetPrev(false);
            prevPunct = ',';
            prevClauseWord = clauseTok;
          } else {
            prevWord = res.autocorrect.toLowerCase();
            prevRawCore = mergedWord;
            prevTrail = trail;
            pushTopicWord(prevWord);
          }
          continue;
        }
      } else if (res.autocorrect.toLowerCase() !== core.toLowerCase()) {
        const replaced = applyCaseForSelection(res.autocorrect, core);
        if (replaced !== core) {
          // После split следующая правка должна затрагивать только последнее
          // слово. Сохраняем чередование слов и разделителей и для прохода запятых.
          const fragments = replaced.split(/(\s+)/);
          fragments[0] = lead + fragments[0];
          fragments[fragments.length - 1] += trail;
          parts.splice(i, 1, ...fragments);
          i += fragments.length - 1;
          if (fragments.length > 1) lead = '';
          changedCount += 1;
          core = replaced;
        }
      }
    }

    if (/[.!?…\n]/.test(trail) || (i + 1 < parts.length && /\n/.test(parts[i + 1]))) {
      resetPrev(true);
    } else if (trail.indexOf(',') !== -1) {
      const clauseTok = core.toLowerCase();
      pushTopicWord(clauseTok);
      resetPrev(false);
      prevPunct = ',';
      prevClauseWord = clauseTok;
    } else {
      advanceWordHistory(core, i, lead, trail);
    }
  }

  if (canUsePunctuationRules && (!opts.aggressiveness || opts.aggressiveness !== 'soft')) {
    const punctuation = T9_PUNCTUATION_RULES.apply(parts.join(''), buildPunctuationRuleOptions(opts));
    if (punctuation.edits.length) {
      changedCount += punctuation.edits.length;
      return { fixedText: punctuation.text, changedCount };
    }
  }

  return { fixedText: parts.join(''), changedCount };
}

function addWordToUserDict(rawWord, source, allowDigits, mutations, deferPersist = false) {
  if (!bgStoreOriginalWords && source !== 'manual') return { added: false, reason: 'word_storage_disabled' };
  const word = String(rawWord || '').trim().toLowerCase();
  if (!isLearnableWord(word, allowDigits)) {
    return { added: false, reason: 'invalid' };
  }
  if (isIgnoredWord(word)) {
    return { added: false, reason: 'ignored' };
  }

  const existing = userDict[word];
  const hadUnknown = Object.prototype.hasOwnProperty.call(unknownCounts, word);
  const prevUnknownCount = hadUnknown ? Number(unknownCounts[word]) || 0 : 0;
  if (existing) {
    const prevCount = Number(existing.count) || 1;
    const prevAddedAt = Number(existing.addedAt) || 0;
    existing.count = prevCount + 1;
    existing.addedAt = Date.now();
    if (Array.isArray(mutations)) {
      mutations.push({ kind: 'userDict_inc', word, delta: 1, prevCount, prevAddedAt });
    }
  } else {
    const initialCount = source === 'auto' ? 2 : 1;
    userDict[word] = {
      word,
      count: initialCount,
      source: source || 'manual',
      addedAt: Date.now()
    };
    if (Array.isArray(mutations)) {
      mutations.push({ kind: 'userDict_add', word, initialCount, hadUnknown, prevUnknownCount });
    }
  }

  if (hadUnknown) {
    delete unknownCounts[word];
    if (!deferPersist) schedulePersistUnknown();
  }

  rebuildUserDictCache();
  invalidateQueryCache();
  if (!deferPersist) persistUserDictImmediate();
  return { added: true, alreadyExisted: Boolean(existing), word };
}

function addIgnoredWord(rawWord, deferPersist = false) {
  const word = String(rawWord || '').trim().toLowerCase();
  if (!word || /\s/.test(word)) {
    return { added: false, reason: 'invalid' };
  }
  const existed = Object.prototype.hasOwnProperty.call(ignoredWords, word);
  ignoredWords[word] = { word, addedAt: Date.now() };
  rebuildIgnoredWordsCache();

  const storagePatch = { ignoredWords: { ...ignoredWords } };

  if (Object.prototype.hasOwnProperty.call(userDict, word)) {
    delete userDict[word];
    rebuildUserDictCache();
    storagePatch.userDict = { ...userDict };
  }
  if (Object.prototype.hasOwnProperty.call(userBoosts, word) || Object.prototype.hasOwnProperty.call(userBoostTimestamps, word)) {
    delete userBoosts[word];
    delete userBoostTimestamps[word];
    rebuildUserBoostsCache();
    storagePatch.userBoosts = { ...userBoosts };
    storagePatch.userBoostTimestamps = { ...userBoostTimestamps };
  }
  if (Object.prototype.hasOwnProperty.call(unknownCounts, word)) {
    delete unknownCounts[word];
    storagePatch.unknownCounts = { ...unknownCounts };
  }

  const deadBiKeys = [];
  for (const [key, rec] of flatBigrams.entries()) {
    if (rec && (rec.prev === word || rec.next === word)) {
      deadBiKeys.push(key);
    }
  }
  if (deadBiKeys.length > 0) {
    for (let i = 0; i < deadBiKeys.length; i += 1) {
      flatBigrams.delete(deadBiKeys[i]);
    }
    const nextBigrams = serializeBigrams();
    rebuildBigramCache(nextBigrams);
    storagePatch.userBigrams = nextBigrams;
  }

  const deadTriKeys = [];
  for (const [key, rec] of flatTrigrams.entries()) {
    if (rec && (rec.prev2 === word || rec.prev1 === word || rec.next === word)) {
      deadTriKeys.push(key);
    }
  }
  if (deadTriKeys.length > 0) {
    for (let i = 0; i < deadTriKeys.length; i += 1) {
      flatTrigrams.delete(deadTriKeys[i]);
    }
    const nextTrigrams = serializeTrigrams();
    rebuildTrigramCache(nextTrigrams);
    storagePatch.userTrigrams = nextTrigrams;
  }

  invalidateQueryCache();
  if (!deferPersist && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    storageLocalSetAsync(storagePatch, storageResetEpoch).catch(() => {});
  }
  return { added: true, alreadyExisted: existed, word, ...(deferPersist ? { storagePatch } : {}) };
}

function recordSelectionBoost(rawWord, mutations) {
  if (!bgSettings.learningEnabled || !bgStoreOriginalWords) return false;
  const word = String(rawWord || '').trim().toLowerCase();
  if (!isLearnableWord(word, !bgSettings.ignoreWordsWithDigits) || isIgnoredWord(word)) return false;

  const now = Date.now();
  const hadBoost = Object.prototype.hasOwnProperty.call(userBoosts, word);
  const prevBoost = hadBoost ? Number(userBoosts[word]) || 0 : 0;
  const hadTimestamp = Object.prototype.hasOwnProperty.call(userBoostTimestamps, word);
  const prevTimestamp = hadTimestamp ? Number(userBoostTimestamps[word]) || 0 : 0;
  const nextBoost = prevBoost + 1;
  userBoosts[word] = nextBoost;
  userBoostTimestamps[word] = now;
  updateUserBoostCacheEntry(word, nextBoost, now);
  schedulePersistBoosts();

  if (Array.isArray(mutations)) {
    mutations.push({
      kind: 'boost',
      word,
      delta: 1,
      hadBoost,
      prevBoost,
      hadTimestamp,
      prevTimestamp
    });
  }

  if (userDict[word]) {
    const prevCount = Number(userDict[word].count) || 1;
    const prevAddedAt = Number(userDict[word].addedAt) || 0;
    userDict[word].count = prevCount + 1;
    userDict[word].addedAt = now;
    if (Array.isArray(mutations)) {
      mutations.push({ kind: 'userDict_inc', word, delta: 1, prevCount, prevAddedAt });
    }
    rebuildUserDictCache();
    persistUserDictImmediate();
  }
  invalidateQueryCacheForWord(word);
  return true;
}

function markActionCancelled(actionId) {
  const id = actionId ? String(actionId) : '';
  if (!id) return;
  cancelledActionIds.add(id);
  if (cancelledActionIds.size > MAX_UNDONE_ACTION_IDS) {
    const oldest = cancelledActionIds.values().next().value;
    if (oldest !== undefined) cancelledActionIds.delete(oldest);
  }
}

function storeLearningAction(actionId, mutations) {
  if (!bgStoreOriginalWords) return;
  const id = actionId ? String(actionId) : '';
  if (!id) return;
  learningActionLedger.set(id, {
    rolledBack: false,
    mutations: Array.isArray(mutations) ? mutations : []
  });
  if (learningActionLedger.size > MAX_LEARNING_ACTION_LEDGER) {
    const oldest = learningActionLedger.keys().next().value;
    if (oldest !== undefined) learningActionLedger.delete(oldest);
  }
}

function rollbackLearningAction(actionId) {
  if (!bgStoreOriginalWords) return { found: false, rolledBack: false, revertedCount: 0 };
  const id = actionId ? String(actionId) : '';
  if (!id) return { found: false, rolledBack: false, revertedCount: 0 };
  markActionCancelled(id);
  const entry = learningActionLedger.get(id);
  if (!entry) {
    return { found: false, rolledBack: false, revertedCount: 0 };
  }
  if (entry.rolledBack) {
    return { found: true, rolledBack: false, duplicate: true, revertedCount: 0 };
  }
  entry.rolledBack = true;

  const list = entry.mutations || [];
  let revertedCount = 0;
  let dirtyBoosts = false;
  let dirtyDict = false;
  let dirtyUnknown = false;
  let dirtyBigrams = false;
  let dirtyTrigrams = false;

  for (let i = list.length - 1; i >= 0; i -= 1) {
    const m = list[i];
    if (!m) continue;
    if (m.kind === 'trigram') {
      const pairKey = `${m.prev2}\t${m.prev1}`;
      const triKey = `${pairKey}\t${m.next}`;
      const triRec = flatTrigrams.get(triKey);
      if (triRec) {
        triRec.count = (Number(triRec.count) || 1) - (m.delta || 1);
        const tBucket = trigramsByPair.get(pairKey);
        if (triRec.count <= 0) {
          flatTrigrams.delete(triKey);
          if (tBucket) {
            const idx = tBucket.indexOf(triRec);
            if (idx !== -1) tBucket.splice(idx, 1);
            if (tBucket.length === 0) trigramsByPair.delete(pairKey);
          }
        } else {
          if (triRec.count === m.prevCount && m.prevUpdatedAt) {
            triRec.updatedAt = m.prevUpdatedAt;
          }
          if (tBucket) tBucket.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
        }
        dirtyTrigrams = true;
        revertedCount += 1;
        invalidateQueryCacheForPair(m.prev1, m.next);
      }
    } else if (m.kind === 'bigram') {
      const biKey = `${m.prev}\t${m.next}`;
      const biRec = flatBigrams.get(biKey);
      if (biRec) {
        biRec.count = (Number(biRec.count) || 1) - (m.delta || 1);
        const bucket = bigramsByPrev.get(m.prev);
        if (biRec.count <= 0) {
          flatBigrams.delete(biKey);
          if (bucket) {
            const idx = bucket.indexOf(biRec);
            if (idx !== -1) bucket.splice(idx, 1);
            if (bucket.length === 0) bigramsByPrev.delete(m.prev);
          }
        } else {
          if (biRec.count === m.prevCount && m.prevUpdatedAt) {
            biRec.updatedAt = m.prevUpdatedAt;
          }
          if (bucket) bucket.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
        }
        dirtyBigrams = true;
        revertedCount += 1;
        invalidateQueryCacheForPair(m.prev, m.next);
      }
    } else if (m.kind === 'boost') {
      if (Object.prototype.hasOwnProperty.call(userBoosts, m.word)) {
        const nextBoost = (Number(userBoosts[m.word]) || 0) - (m.delta || 1);
        if (nextBoost <= 0) {
          delete userBoosts[m.word];
          delete userBoostTimestamps[m.word];
          updateUserBoostCacheEntry(m.word, 0, 0);
        } else {
          userBoosts[m.word] = nextBoost;
          if (nextBoost === m.prevBoost && m.hadTimestamp) {
            userBoostTimestamps[m.word] = m.prevTimestamp;
          }
          updateUserBoostCacheEntry(m.word, nextBoost, Number(userBoostTimestamps[m.word]) || 0);
        }
        dirtyBoosts = true;
        revertedCount += 1;
        invalidateQueryCacheForWord(m.word);
      }
    } else if (m.kind === 'userDict_inc') {
      const rec = userDict[m.word];
      if (rec) {
        const curCount = Number(rec.count) || 1;
        const nextCount = Math.max(1, curCount - (m.delta || 1));
        rec.count = nextCount;
        if (nextCount === m.prevCount && m.prevAddedAt) {
          rec.addedAt = m.prevAddedAt;
        }
        dirtyDict = true;
        revertedCount += 1;
        invalidateQueryCacheForWord(m.word);
      }
    } else if (m.kind === 'userDict_add') {
      const rec = userDict[m.word];
      if (rec) {
        const curCount = Number(rec.count) || 1;
        if (curCount <= (m.initialCount || 1)) {
          delete userDict[m.word];
          if (m.hadUnknown && m.prevUnknownCount > 0) {
            unknownCounts[m.word] = m.prevUnknownCount;
            dirtyUnknown = true;
          }
        } else {
          rec.count = Math.max(1, curCount - (m.initialCount || 1));
        }
        dirtyDict = true;
        revertedCount += 1;
        invalidateQueryCache();
      }
    } else if (m.kind === 'unknown_inc') {
      if (Object.prototype.hasOwnProperty.call(unknownCounts, m.word)) {
        const nextUnknown = (Number(unknownCounts[m.word]) || 0) - (m.delta || 1);
        if (nextUnknown <= 0) {
          delete unknownCounts[m.word];
        } else {
          unknownCounts[m.word] = nextUnknown;
        }
        dirtyUnknown = true;
        revertedCount += 1;
      }
    }
  }

  if (dirtyBoosts) schedulePersistBoosts();
  if (dirtyDict) {
    rebuildUserDictCache();
    persistUserDictImmediate();
  }
  if (dirtyUnknown) schedulePersistUnknown();
  if (dirtyBigrams) schedulePersistBigrams();
  if (dirtyTrigrams) schedulePersistTrigrams();

  return { found: true, rolledBack: revertedCount > 0, revertedCount };
}

function rollbackSingleTokenLearning(word, prev, prev2) {
  if (!word) return;

  if (Object.prototype.hasOwnProperty.call(userBoosts, word)) {
    const nextBoost = (Number(userBoosts[word]) || 0) - 1;
    if (nextBoost <= 0) {
      delete userBoosts[word];
      delete userBoostTimestamps[word];
      updateUserBoostCacheEntry(word, 0, 0);
    } else {
      userBoosts[word] = nextBoost;
      updateUserBoostCacheEntry(word, nextBoost, userBoostTimestamps[word] || 0);
    }
    schedulePersistBoosts();
  }

  if (userDict[word]) {
    const curCount = Number(userDict[word].count) || 1;
    if (curCount > 1) {
      userDict[word].count = curCount - 1;
      rebuildUserDictCache();
      persistUserDictImmediate();
    }
  }

  if (prev) {
    const biKey = `${prev}\t${word}`;
    const biRec = flatBigrams.get(biKey);
    if (biRec) {
      biRec.count = (Number(biRec.count) || 1) - 1;
      const bucket = bigramsByPrev.get(prev);
      if (biRec.count <= 0) {
        flatBigrams.delete(biKey);
        if (bucket) {
          const idx = bucket.indexOf(biRec);
          if (idx !== -1) bucket.splice(idx, 1);
          if (bucket.length === 0) bigramsByPrev.delete(prev);
        }
      } else if (bucket) {
        bucket.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
      }
      schedulePersistBigrams();
    }

    if (prev2) {
      const pairKey = `${prev2}\t${prev}`;
      const triKey = `${pairKey}\t${word}`;
      const triRec = flatTrigrams.get(triKey);
      if (triRec) {
        triRec.count = (Number(triRec.count) || 1) - 1;
        const tBucket = trigramsByPair.get(pairKey);
        if (triRec.count <= 0) {
          flatTrigrams.delete(triKey);
          if (tBucket) {
            const idx = tBucket.indexOf(triRec);
            if (idx !== -1) tBucket.splice(idx, 1);
            if (tBucket.length === 0) trigramsByPair.delete(pairKey);
          }
        } else if (tBucket) {
          tBucket.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
        }
        schedulePersistTrigrams();
      }
    }
  }
}

function rollbackSelectionLearning(rawWord, rawPrev, rawPrev2) {
  if (!bgStoreOriginalWords) return;
  const tokens = String(rawWord || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return;

  let p2 = String(rawPrev2 || '').trim().toLowerCase();
  let p1 = String(rawPrev || '').trim().toLowerCase();
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    rollbackSingleTokenLearning(tok, p1, p2);
    invalidateQueryCacheForPair(p1, tok);
    p2 = p1;
    p1 = tok;
  }
}

function recordBigramPair(rawPrev, rawNext, mutations) {
  if (!bgSettings.learningEnabled || !bgStoreOriginalWords) return false;
  const prev = String(rawPrev || '').trim().toLowerCase();
  const next = String(rawNext || '').trim().toLowerCase();
  const allowDigits = !bgSettings.ignoreWordsWithDigits;
  if (
    !isLearnableWord(prev, allowDigits) ||
    !isLearnableWord(next, allowDigits) ||
    isIgnoredWord(prev) ||
    isIgnoredWord(next)
  ) {
    return false;
  }

  const key = `${prev}\t${next}`;
  const now = Date.now();
  let rec = flatBigrams.get(key);
  const existed = Boolean(rec);
  const prevCount = existed ? Number(rec.count) || 0 : 0;
  const prevUpdatedAt = existed ? Number(rec.updatedAt) || 0 : 0;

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

  if (Array.isArray(mutations)) {
    mutations.push({ kind: 'bigram', prev, next, delta: 1, existed, prevCount, prevUpdatedAt });
  }

  schedulePersistBigrams();
  invalidateQueryCacheForPair(prev, next);
  return true;
}

function recordTrigramTriple(rawPrev2, rawPrev1, rawNext, mutations) {
  if (!bgSettings.learningEnabled || !bgStoreOriginalWords) return false;
  const prev2 = String(rawPrev2 || '').trim().toLowerCase();
  const prev1 = String(rawPrev1 || '').trim().toLowerCase();
  const next = String(rawNext || '').trim().toLowerCase();
  const allowDigits = !bgSettings.ignoreWordsWithDigits;
  if (
    !isLearnableWord(prev2, allowDigits) ||
    !isLearnableWord(prev1, allowDigits) ||
    !isLearnableWord(next, allowDigits) ||
    isIgnoredWord(prev2) ||
    isIgnoredWord(prev1) ||
    isIgnoredWord(next)
  ) {
    return false;
  }

  const pairKey = `${prev2}\t${prev1}`;
  const key = `${pairKey}\t${next}`;
  const now = Date.now();
  let rec = flatTrigrams.get(key);
  const existed = Boolean(rec);
  const prevCount = existed ? Number(rec.count) || 0 : 0;
  const prevUpdatedAt = existed ? Number(rec.updatedAt) || 0 : 0;

  if (rec) {
    rec.count += 1;
    rec.updatedAt = now;
  } else {
    rec = { prev2, prev1, next, count: 1, updatedAt: now };
    flatTrigrams.set(key, rec);
    let bucket = trigramsByPair.get(pairKey);
    if (!bucket) {
      bucket = [];
      trigramsByPair.set(pairKey, bucket);
    }
    bucket.push(rec);

    if (flatTrigrams.size > MAX_TRIGRAMS) {
      const all = Array.from(flatTrigrams.values());
      all.sort((a, b) => a.count - b.count || a.updatedAt - b.updatedAt);
      const excess = all.length - MAX_TRIGRAMS;
      for (let i = 0; i < excess; i += 1) {
        const victim = all[i];
        const vPair = `${victim.prev2}\t${victim.prev1}`;
        flatTrigrams.delete(`${vPair}\t${victim.next}`);
        const b = trigramsByPair.get(vPair);
        if (b) {
          const idx = b.indexOf(victim);
          if (idx !== -1) b.splice(idx, 1);
          if (b.length === 0) trigramsByPair.delete(vPair);
        }
      }
    }
  }

  const bucket = trigramsByPair.get(pairKey);
  if (bucket) {
    bucket.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
  }

  if (Array.isArray(mutations)) {
    mutations.push({ kind: 'trigram', prev2, prev1, next, delta: 1, existed, prevCount, prevUpdatedAt });
  }

  schedulePersistTrigrams();
  invalidateQueryCacheForPair(prev1, next);
  return true;
}

function handleCommittedWord(index, rawWord, rawPrevWord, skipBoostAndBigram, options = {}) {
  if (!bgStoreOriginalWords) return { learned: false, skipped: 'word_storage_disabled' };
  const actionId = options && options.actionId ? String(options.actionId) : '';
  if (actionId) {
    if (cancelledActionIds.has(actionId)) return { learned: false, cancelled: true };
    if (learningActionLedger.has(actionId)) return { learned: false, duplicate: true };
  }

  const word = String(rawWord || '').trim().toLowerCase();
  const allowDigits = !bgSettings.ignoreWordsWithDigits;
  const learningEnabled = bgSettings.learningEnabled && options.learningEnabled !== false;
  const mutations = actionId ? [] : null;

  if (!learningEnabled || !isLearnableWord(word, allowDigits) || isIgnoredWord(word)) {
    if (actionId) storeLearningAction(actionId, mutations);
    return { learned: false };
  }

  if (rawPrevWord && !skipBoostAndBigram) {
    recordBigramPair(rawPrevWord, word, mutations);
    if (options.prev2Word) {
      recordTrigramTriple(options.prev2Word, rawPrevWord, word, mutations);
    }
  }

  const threshold = Math.min(
    Math.max(Number(options.autoLearnThreshold) || bgSettings.autoLearnThreshold || 2, 1),
    5
  );

  // Автозапоминание неизвестных слов (> 2 букв) после N ручных наборов.
  if (word.length > 2) {
    const norm = normalizeForSearch(word);
    if (!isKnownWord(index, word, norm, bgSettings.yoMode)) {
      const hadUnknown = Object.prototype.hasOwnProperty.call(unknownCounts, word);
      const prevUnknown = hadUnknown ? Number(unknownCounts[word]) || 0 : 0;
      const nextCount = prevUnknown + 1;
      if (nextCount >= threshold) {
        addWordToUserDict(word, 'auto', allowDigits, mutations);
        if (actionId) storeLearningAction(actionId, mutations);
        return { learned: true, word };
      }
      unknownCounts[word] = nextCount;
      if (Array.isArray(mutations)) {
        mutations.push({ kind: 'unknown_inc', word, delta: 1, hadUnknown, prevCount: prevUnknown });
      }
      schedulePersistUnknown();
    }
  }

  if (actionId) storeLearningAction(actionId, mutations);
  return { learned: false };
}

const SEMANTIC_NEXT_OPEN_PREV_RU = new Set([
  'садится', 'разрядился', 'разряжается', 'купить', 'купил', 'купила', 'проверить', 'проверил',
  'открыть', 'открыл', 'закрыть', 'настроить', 'исправить', 'починить', 'обновить', 'установить',
  'скачать', 'запустить', 'перезагрузить', 'подключить', 'отправить', 'написать', 'приготовить',
  'заказать', 'забронировать', 'взять', 'найти', 'выбрать', 'получить', 'оплатить', 'подписать',
  'сдать', 'посмотреть', 'прочитать', 'поставить', 'убрать', 'добавить', 'ввести', 'поднялась',
  'упала', 'работать', 'работает', 'нужен', 'нужна', 'нужно', 'нужны', 'хочу', 'хочет',
  'новый', 'новая', 'новое', 'новые', 'нового', 'новую', 'хороший', 'хорошая', 'хорошее',
  'большой', 'большая', 'большое', 'маленький', 'свежий', 'свежая', 'свежее',
  'вкусный', 'вкусная', 'вкусное', 'горячий', 'горячая', 'горячее', 'холодный',
  'чистый', 'чистая', 'чистое', 'чистую', 'свободный', 'свободная', 'рабочий', 'рабочая', 'рабочую',
  'главный', 'основной', 'старый', 'другой', 'последний', 'следующий',
  'мой', 'моя', 'моё', 'мое', 'свой', 'своя', 'свою', 'наш', 'наша', 'ваш', 'ваша',
  'этот', 'эта', 'это', 'столе', 'экране'
]);

const SEMANTIC_NEXT_OPEN_PREV_EN = new Set([
  'the', 'a', 'an', 'my', 'your', 'our', 'their', 'his', 'her', 'this', 'that', 'some', 'more', 'another',
  'fix', 'check', 'deploy', 'book', 'need', 'needs', 'open', 'close', 'buy', 'get', 'find', 'send',
  'write', 'read', 'install', 'update', 'restart', 'clean', 'cook', 'drink', 'eat', 'pack', 'bring',
  'schedule', 'finish', 'sign', 'pay', 'visit', 'review', 'follow', 'create', 'build', 'run', 'start',
  'use', 'make', 'take', 'have', 'want', 'forgot', 'missed', 'broken', 'cracked',
  'new', 'good', 'great', 'best', 'hot', 'cold', 'warm', 'fresh', 'fast', 'slow', 'big', 'small',
  'old', 'next', 'last', 'free', 'full', 'empty', 'weekly', 'daily', 'morning', 'team', 'company',
  'laptop', 'server', 'mobile', 'main', 'local', 'public', 'private'
]);

const RU_NEXT_VERB_BLOCK_PREV = new Set([
  'садится', 'столе', 'экране',
  'новый', 'новая', 'новое', 'новые', 'нового', 'новую', 'хороший', 'хорошая', 'хорошее',
  'большой', 'большая', 'большое', 'маленький', 'свежий', 'свежая', 'свежее',
  'вкусный', 'вкусная', 'вкусное', 'горячий', 'горячая', 'горячее', 'холодный',
  'чистый', 'чистая', 'чистое', 'чистую', 'свободный', 'свободная', 'рабочий', 'рабочая', 'рабочую',
  'главный', 'основной', 'старый', 'другой', 'последний', 'следующий',
  'мой', 'моя', 'моё', 'мое', 'свой', 'своя', 'свою', 'наш', 'наша', 'ваш', 'ваша',
  'этот', 'эта', 'это'
]);

const RU_NEXT_VERB_END_RE = /(?:ать|ять|еть|ить|ыть|уть|оть|ться|ти|ешь|ёшь|ишь|ете|ёте|ите|ут|ют|ят|ал|ала|али|или|ели|ает|яет|ует|юет)$/;
const RU_ARCHAIC_VERB_HOMONYM_NOUNS = new Set(['подать', 'стать', 'знать', 'печь', 'мочь', 'есть', 'быть']);
const NEXT_TOPIC_STOPWORDS = new Set([
  'очень', 'просто', 'прямо', 'уже', 'ещё', 'еще', 'так', 'как', 'вот', 'тут', 'там',
  'really', 'very', 'just', 'also', 'too', 'now', 'then', 'here', 'there'
]);

const EN_NEXT_SKIP_MODIFIERS = new Set([
  'the', 'a', 'an', 'my', 'your', 'our', 'their', 'his', 'her', 'this', 'that', 'some', 'more', 'another',
  'new', 'good', 'great', 'best', 'hot', 'cold', 'warm', 'fresh', 'clean', 'fast', 'slow', 'big', 'small',
  'old', 'next', 'last', 'free', 'full', 'empty', 'weekly', 'daily', 'morning', 'team', 'company',
  'laptop', 'server', 'mobile', 'main', 'local', 'public', 'private'
]);

const EN_SKIP_IGNORE_TARGETS = new Set([
  'the', 'a', 'an', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'about', 'into',
  'and', 'or', 'but', 'if', 'that', 'this', 'it', 'you', 'me', 'my', 'your', 'his', 'her', 'our',
  'their', 'is', 'are', 'was', 'were', 'be', 'been', 'will', 'would', 'can', 'could', 'has', 'have',
  'had', 'up', 'out', 'down', 'off', 'now', 'more', 'some', 'any'
]);

const NEXT_W_TOPIC_NO_SEM_MULT = T9_WEIGHTS.NEXT_TOPIC_NO_SEM_MULT;
const NEXT_W_SKIP_PREV2_MULT = T9_WEIGHTS.NEXT_SKIP_PREV2_MULT;
const NEXT_W_RU_GRAM_STRONG_W = T9_WEIGHTS.NEXT_RU_GRAMMAR_STRONG_W;
const NEXT_W_RU_GRAM_NORMAL_W = T9_WEIGHTS.NEXT_RU_GRAMMAR_NORMAL_W;
const NEXT_W_RU_GRAM_NEG_FLOOR = T9_WEIGHTS.NEXT_RU_GRAMMAR_NEG_FLOOR;
const NEXT_W_EN_GRAM_POS_W = T9_WEIGHTS.NEXT_EN_GRAMMAR_POS_W;
const NEXT_W_EN_GRAM_NEG_FLOOR = T9_WEIGHTS.NEXT_EN_GRAMMAR_NEG_FLOOR;
const NEXT_W_SEM_PERS_TRI_DAMP = T9_WEIGHTS.NEXT_SEM_PERSONAL_TRI_DAMP;
const NEXT_W_SEM_GLUE_DAMP = T9_WEIGHTS.NEXT_SEM_GLUE_DAMP;
const NEXT_W_SEM_CORPUS_TRI_BASE_W = T9_WEIGHTS.NEXT_SEM_CORPUS_TRI_BASE_W;
const NEXT_W_SEM_CORPUS_TRI_DEC = T9_WEIGHTS.NEXT_SEM_CORPUS_TRI_LOG10_DEC;
const NEXT_W_SEM_CORPUS_TRI_MIN_W = T9_WEIGHTS.NEXT_SEM_CORPUS_TRI_MIN_W;
const NEXT_W_SEM_INJ_CMP_CAP = T9_WEIGHTS.NEXT_SEM_INJECT_CMP_CAP;
const NEXT_W_SEM_OV_SLOT_MIN = T9_WEIGHTS.NEXT_SEM_OVERRIDE_SLOT_MIN;
const NEXT_W_SEM_OV_SLOT_MARGIN = T9_WEIGHTS.NEXT_SEM_OVERRIDE_SLOT_MARGIN;
const NEXT_W_SEM_OV_VERB_MIN = T9_WEIGHTS.NEXT_SEM_OVERRIDE_VERB_MIN;
const NEXT_W_SEM_OV_VERB_MARGIN = T9_WEIGHTS.NEXT_SEM_OVERRIDE_VERB_MARGIN;
const NEXT_W_SEM_INJ_CAP_MARGIN = T9_WEIGHTS.NEXT_SEM_INJECT_CAP_MARGIN;
const NEXT_W_SEM_INJ_CAP_RATIO = T9_WEIGHTS.NEXT_SEM_INJECT_CAP_RATIO;
const NEXT_W_PHRASE_SEM_PERS_DAMP = T9_WEIGHTS.NEXT_PHRASE_SEM_PERSONAL_DAMP;
const NEXT_W_PHRASE_SEM_PLAIN_DAMP = T9_WEIGHTS.NEXT_PHRASE_SEM_PLAIN_DAMP;

const NEXT_WORD_SCORERS = ENGINE.registerPipelineScorers('next_word', [
  {
    id: 'next.topic_no_sem',
    pipeline: 'next_word',
    stage: 'scoring',
    description: 'Прямое совпадение next-word кандидата с темой документа без эмбеддингов',
    score(cand, state) {
      if (state.hasTopic && state.topicSet.has(cand.word) && !NEXT_TOPIC_STOPWORDS.has(cand.word) && !cand.isInjected && !state.semanticCtxVec) {
        return cand.score * NEXT_W_TOPIC_NO_SEM_MULT - cand.score;
      }
      return 0;
    }
  },
  {
    id: 'next.skip_prev2',
    pipeline: 'next_word',
    stage: 'scoring',
    description: 'Skip-биграмма от управляющего слова prev2 через модификатор',
    score(cand) {
      if (!cand.isSkipPrev2) return 0;
      return cand.score * NEXT_W_SKIP_PREV2_MULT - cand.score;
    }
  },
  {
    id: 'next.ru_grammar',
    pipeline: 'next_word',
    stage: 'scoring',
    description: 'Русская морфология и падежное согласование следующего слова',
    score(cand, state) {
      if (cand.isPhrase) return 0;
      const gMult = cand.ruGramMult;
      if (gMult === 1) return 0;
      if (gMult > 1) {
        return cand.score * (1 + (gMult - 1) * state.wNextRuGramW) - cand.score;
      }
      if (!cand.isPersonalTri) {
        return cand.score * Math.max(NEXT_W_RU_GRAM_NEG_FLOOR, gMult) - cand.score;
      }
      return 0;
    }
  },
  {
    id: 'next.en_grammar',
    pipeline: 'next_word',
    stage: 'scoring',
    description: 'Английская грамматика следующего слова',
    score(cand) {
      if (cand.isPhrase) return 0;
      const enG = cand.enGramMult;
      if (enG === 1) return 0;
      const mult = enG > 1 ? 1 + (enG - 1) * NEXT_W_EN_GRAM_POS_W : Math.max(NEXT_W_EN_GRAM_NEG_FLOOR, enG);
      return cand.score * mult - cand.score;
    }
  },
  {
    id: 'next.semantic_boost',
    pipeline: 'next_word',
    stage: 'scoring',
    description: 'Семантический буст эмбеддингов следующего слова/фразы + cap для инъекций',
    score(cand, state) {
      if (!state.semanticCtxVec) return 0;
      const s = cand.score;
      let next = s;
      if (!cand.isPhrase) {
        const semMult = cand.semMult;
        if (semMult > 1) {
          if (cand.isPersonalTri) {
            next = s * (1 + (semMult - 1) * NEXT_W_SEM_PERS_TRI_DAMP);
          } else if (state.isProtectedGluePrev && cand.word !== state.corpusBiTop1Word) {
            next = s * (1 + (semMult - 1) * NEXT_W_SEM_GLUE_DAMP);
          } else if (cand.corpusTriFreq > 0) {
            const triSemW = Math.max(
              NEXT_W_SEM_CORPUS_TRI_MIN_W,
              NEXT_W_SEM_CORPUS_TRI_BASE_W - Math.log10(cand.corpusTriFreq + 1) * NEXT_W_SEM_CORPUS_TRI_DEC
            );
            next = s * (1 + (semMult - 1) * triSemW);
          } else {
            next = s * semMult;
          }
        }
        const semMultCapCmp = Math.min(NEXT_W_SEM_INJ_CMP_CAP, semMult);
        const bestAttCapCmp = Math.min(NEXT_W_SEM_INJ_CMP_CAP, state.bestAttestedSemMult);
        const ruTargetSlot = state.ruTargetSlot;
        const allowStrongSlotOverride =
          (ruTargetSlot &&
            (ruTargetSlot.source === 'num' || ruTargetSlot.source === 'intersect' || ruTargetSlot.source === 'prep') &&
            semMultCapCmp >= NEXT_W_SEM_OV_SLOT_MIN &&
            semMultCapCmp > bestAttCapCmp + NEXT_W_SEM_OV_SLOT_MARGIN) ||
          ((!ruTargetSlot || ruTargetSlot.source === 'verb') &&
            semMultCapCmp >= NEXT_W_SEM_OV_VERB_MIN &&
            semMultCapCmp > bestAttCapCmp + NEXT_W_SEM_OV_VERB_MARGIN);
        if (
          cand.isInjected &&
          Number.isFinite(state.minAttestedSemFinal) &&
          semMultCapCmp < bestAttCapCmp + NEXT_W_SEM_INJ_CAP_MARGIN &&
          !allowStrongSlotOverride
        ) {
          const injectedCap = Math.floor(state.minAttestedSemFinal * NEXT_W_SEM_INJ_CAP_RATIO);
          if (next > injectedCap) next = injectedCap;
        }
      } else if (cand.phraseSemMult > 1) {
        next = s * (cand.isPersonalTri
          ? 1 + (cand.phraseSemMult - 1) * NEXT_W_PHRASE_SEM_PERS_DAMP
          : 1 + (cand.phraseSemMult - 1) * NEXT_W_PHRASE_SEM_PLAIN_DAMP);
      }
      return next - s;
    }
  }
]);

ENGINE.registerPipelineScorers('next_word', [
  {
    id: 'next.semantic_inject',
    pipeline: 'next_word',
    stage: 'candidate_gen',
    description: 'Семантическая и skip-инъекция кандидатов следующего слова'
  },
  {
    id: 'next.neural_inject',
    pipeline: 'next_word',
    stage: 'neural',
    description: 'Нейро-подкачка кандидатов следующего слова при многословном контексте'
  },
  {
    id: 'next.neural_rerank',
    pipeline: 'next_word',
    stage: 'neural',
    description: 'Локальный нейрореранкер следующего слова (2-layer Transformer)'
  },
  {
    id: 'next.neural_override_floor',
    pipeline: 'next_word',
    stage: 'neural',
    description: 'Порог выхода уверенного нейро-лидера на #1 в next-word'
  },
  {
    id: 'next.domain_style',
    pipeline: 'next_word',
    stage: 'neural',
    description: 'Локальная адаптация стиля домена/сайта (on-device centroid bias)'
  },
  {
    id: 'next.session_user_synergy',
    pipeline: 'next_word',
    stage: 'candidate_gen',
    description: 'Интеграция Session Vocabulary и userDict с нейро-кандидатами в next-word'
  }
]);

function createNextWordState(prev, prev2, limit, rawTopicWords, rawSemanticRerank, extraCtx, prevPunct, prevClauseWord, activeLangSet) {
  const topicSet = new Set();
  if (Array.isArray(rawTopicWords)) {
    for (let i = 0; i < rawTopicWords.length; i += 1) {
      const tw = String(rawTopicWords[i] || '').trim().toLowerCase();
      if (tw && !isIgnoredWord(tw)) topicSet.add(tw);
    }
  }
  const hasValidPrev2 = Boolean(prev2) && !isIgnoredWord(prev2);
  const normPrev = bgSettings.yoMode !== 'off' ? normalizeForSearch(prev) : prev;
  const normPrev2 = hasValidPrev2 && bgSettings.yoMode !== 'off' ? normalizeForSearch(prev2) : prev2;
  const effectivePrev2 = hasValidPrev2 ? prev2 : '';
  const prevLangId = detectWordLangIdForUserEntry(prev);
  const ruTargetSlot =
    prevLangId === 'ru' && ruMorph && typeof ENGINE.inferRuTargetSlot === 'function'
      ? ENGINE.inferRuTargetSlot(effectivePrev2, prev, ruMorph, extraCtx || null)
      : null;

  let distinctTopicCount = 0;
  for (const tw of topicSet) {
    if (tw !== prev) distinctTopicCount += 1;
  }
  const semanticEnabled =
    rawSemanticRerank !== undefined ? rawSemanticRerank !== false : bgSettings.semanticRerank !== false;
  const hasBroaderContext = Boolean(effectivePrev2) || distinctTopicCount >= 3;
  const semanticCtxVec =
    semanticEnabled &&
    hasBroaderContext &&
    semanticEmbeddings &&
    (prevLangId === 'ru' || prevLangId === 'en') &&
    typeof ENGINE.buildSemanticContextVector === 'function' &&
    typeof ENGINE.computeSemanticBoost === 'function'
      ? ENGINE.buildSemanticContextVector(
          rawTopicWords, effectivePrev2, prev, semanticEmbeddings, prevLangId, prevLangId === 'ru' ? ruMorph : null
        )
      : null;

  const wSemCosMin = T9_WEIGHTS.NEXT_SEM_COS_MIN;
  const wSemCosKnee = T9_WEIGHTS.NEXT_SEM_COS_KNEE;
  const wSemMidGain = T9_WEIGHTS.NEXT_SEM_MID_GAIN;
  const wSemMidSpan = T9_WEIGHTS.NEXT_SEM_MID_SPAN;
  const wSemHighBase = T9_WEIGHTS.NEXT_SEM_HIGH_BASE;
  const wSemHighSlope = T9_WEIGHTS.NEXT_SEM_HIGH_SLOPE;
  const wNextCombineSecondary = T9_WEIGHTS.NEXT_COMBINE_SECONDARY_WEIGHT;
  const validLangCache = new Map();
  const candScores = new Map();

  const canSuggestNext = (candidate, knownLangId) => {
    if (!candidate) return false;
    const cached = validLangCache.get(candidate);
    if (cached !== undefined) return cached;
    if (isIgnoredWord(candidate) || (!bgSettings.hyphenSupport && candidate.indexOf('-') !== -1)) {
      validLangCache.set(candidate, false);
      return false;
    }
    if (activeLangSet) {
      const langId = knownLangId || detectWordLangIdForUserEntry(candidate);
      if (langId && !activeLangSet.has(langId)) {
        validLangCache.set(candidate, false);
        return false;
      }
    }
    validLangCache.set(candidate, true);
    return true;
  };

  const addNextScore = (candidate, baseScore, knownLangId) => {
    if (!canSuggestNext(candidate, knownLangId) || !(baseScore > 0)) return;
    const prevScore = candScores.get(candidate) || 0;
    const combined =
      prevScore > 0
        ? Math.max(prevScore, baseScore) + Math.min(prevScore, baseScore) * wNextCombineSecondary
        : baseScore;
    candScores.set(candidate, combined);
  };

  const ruGrammarFn = typeof ENGINE.getRuGrammarCaseMultiplier === 'function' ? ENGINE.getRuGrammarCaseMultiplier : null;
  const enGrammarFn = typeof ENGINE.getEnGrammarMultiplier === 'function' ? ENGINE.getEnGrammarMultiplier : null;
  const getRuNextGrammarMult = (cand) => {
    if (ruTargetSlot && ruMorph && typeof ENGINE.scoreRuSlotAgreement === 'function') {
      const m = ENGINE.scoreRuSlotAgreement(cand, ruTargetSlot, ruMorph);
      if (m !== 1) return m;
    }
    return ruGrammarFn ? ruGrammarFn(effectivePrev2, prev, cand) : 1;
  };

  const computeNextSemMult = (word) => {
    if (typeof ENGINE.computeSemanticCosSim === 'function') {
      const cosSim = ENGINE.computeSemanticCosSim(
        semanticCtxVec, word, semanticEmbeddings, prevLangId, prevLangId === 'ru' ? ruMorph : null
      );
      if (!(cosSim > wSemCosMin)) return 1;
      if (cosSim <= wSemCosKnee) return 1 + wSemMidGain * ((cosSim - wSemCosMin) / wSemMidSpan);
      return wSemHighBase + (cosSim - wSemCosKnee) * wSemHighSlope;
    }
    return ENGINE.computeSemanticBoost(
      semanticCtxVec, word, semanticEmbeddings, prevLangId, prevLangId === 'ru' ? ruMorph : null
    );
  };

  const lemmaSemBoost = (cosSim) => {
    if (!(cosSim > wSemCosMin)) return 1;
    if (cosSim <= wSemCosKnee) return 1 + wSemMidGain * ((cosSim - wSemCosMin) / wSemMidSpan);
    return wSemHighBase + (cosSim - wSemCosKnee) * wSemHighSlope;
  };

  const siteStyleEnabled =
    extraCtx && extraCtx.siteStyleAdaptation !== undefined
      ? extraCtx.siteStyleAdaptation !== false
      : bgSettings.siteStyleAdaptation !== false;
  const domainProfile =
    siteStyleEnabled && extraCtx && extraCtx.siteHost && typeof ENGINE.classifySiteDomain === 'function'
      ? ENGINE.classifySiteDomain(extraCtx.siteHost)
      : '';

  return {
    prev,
    prev2,
    normPrev,
    normPrev2,
    hasValidPrev2,
    effectivePrev2,
    prevPunct,
    prevClauseWord,
    limit,
    rawTopicWords,
    rawSemanticRerank,
    extraCtx,
    activeLangSet,
    prevLangId,
    ruTargetSlot,
    topicSet,
    hasTopic: topicSet.size > 0,
    distinctTopicCount,
    hasDistinctTopicWord: distinctTopicCount > 0,
    semanticCtxVec,
    siteStyleEnabled,
    domainProfile,
    nowMs: extraCtx && Number.isFinite(extraCtx.nowMs) ? extraCtx.nowMs : Date.now(),
    decayFn: typeof ENGINE.computeRecencyDecay === 'function' ? ENGINE.computeRecencyDecay : () => 1,
    disabledScorers: ENGINE.normalizeDisabledScorers(extraCtx && extraCtx.disabledScorers),
    candScores,
    personalTriSet: new Set(),
    personalBiSet: new Set(),
    starterSet: new Set(),
    corpusTriFreqMap: new Map(),
    nextWordSourceMap: new Map(),
    sessionUserNextSet: new Set(),
    skipPrev2Set: new Set(),
    injectedSet: new Set(),
    semMultCache: new Map(),
    minAttestedSemFinal: Infinity,
    bestAttestedSemMult: 1,
    corpusBiTop1Word: '',
    corpusBiTop1Freq: 0,
    corpusBiTop2Freq: 0,
    corpusBiTotalFreq: 0,
    hasDominantPhraseOrPersonalTri: false,
    isOpenSemanticPrev: false,
    isStrongGluePrev: false,
    isProtectedGluePrev: false,
    isSkipModifierPrev: false,
    isPrev2RuVerb: false,
    wNextRuGramW: ruTargetSlot && ruTargetSlot.strength === 'strong' ? NEXT_W_RU_GRAM_STRONG_W : NEXT_W_RU_GRAM_NORMAL_W,
    ruGrammarFn,
    enGrammarFn,
    canSuggestNext,
    addNextScore,
    getRuNextGrammarMult,
    computeNextSemMult,
    lemmaSemBoost
  };
}

// Этап 1A: генерация базовых N-граммных и фразовых кандидатов + оценка glue-концентрации
function generateNextWordBaseCandidates(state) {
  const { prev, prev2, normPrev, normPrev2, hasValidPrev2, activeLangSet, nowMs, decayFn, candScores, addNextScore, canSuggestNext } = state;
  const wNextRecencyHalfLife = T9_WEIGHTS.NEXT_RECENCY_HALF_LIFE_DAYS;
  const wNextRecencyFloor = T9_WEIGHTS.NEXT_RECENCY_FLOOR;
  const wNextUserTriBase = T9_WEIGHTS.NEXT_USER_TRI_BASE;
  const wNextUserTriLog2 = T9_WEIGHTS.NEXT_USER_TRI_LOG2;
  const wNextPairPhraseBase = T9_WEIGHTS.NEXT_PAIR_PHRASE_BASE;
  const wNextPairPhraseStep = T9_WEIGHTS.NEXT_PAIR_PHRASE_STEP;
  const wNextPairPhraseFloor = T9_WEIGHTS.NEXT_PAIR_PHRASE_FLOOR;
  const wNextStarterTriBase = T9_WEIGHTS.NEXT_STARTER_TRI_BASE;
  const wNextStarterTriStep = T9_WEIGHTS.NEXT_STARTER_TRI_STEP;
  const wNextStarterTriFloor = T9_WEIGHTS.NEXT_STARTER_TRI_FLOOR;
  const wNextCorpusTriBase = T9_WEIGHTS.NEXT_CORPUS_TRI_BASE;
  const wNextCorpusTriLog10 = T9_WEIGHTS.NEXT_CORPUS_TRI_LOG10;
  const wNextCorpusTriCap = T9_WEIGHTS.NEXT_CORPUS_TRI_CAP;
  const wNextUserBiRepeatBase = T9_WEIGHTS.NEXT_USER_BI_REPEAT_BASE;
  const wNextUserBiSingleBase = T9_WEIGHTS.NEXT_USER_BI_SINGLE_BASE;
  const wNextUserBiLog2 = T9_WEIGHTS.NEXT_USER_BI_LOG2;
  const wNextUserBiStrongRecency = T9_WEIGHTS.NEXT_USER_BI_STRONG_RECENCY;
  const wNextPrevPhraseBase = T9_WEIGHTS.NEXT_PREV_PHRASE_BASE;
  const wNextPrevPhraseStep = T9_WEIGHTS.NEXT_PREV_PHRASE_STEP;
  const wNextPrevPhraseFloor = T9_WEIGHTS.NEXT_PREV_PHRASE_FLOOR;
  const wNextStarterBiBase = T9_WEIGHTS.NEXT_STARTER_BI_BASE;
  const wNextStarterBiStep = T9_WEIGHTS.NEXT_STARTER_BI_STEP;
  const wNextStarterBiFloor = T9_WEIGHTS.NEXT_STARTER_BI_FLOOR;
  const wNextCorpusBiBase = T9_WEIGHTS.NEXT_CORPUS_BI_BASE;
  const wNextCorpusBiLog10 = T9_WEIGHTS.NEXT_CORPUS_BI_LOG10;
  const wNextCorpusBiCap = T9_WEIGHTS.NEXT_CORPUS_BI_CAP;
  const wNextCorpusBiStarterBlend = T9_WEIGHTS.NEXT_CORPUS_BI_STARTER_BLEND;

  const nextPhrases =
    typeof ENGINE.getNextPhraseSuggestions === 'function'
      ? ENGINE.getNextPhraseSuggestions(
          hasValidPrev2 ? prev2 : '', prev,
          { yoMode: bgSettings.yoMode, hyphenSupport: bgSettings.hyphenSupport },
          getEngineContext(), activeLangSet
        )
      : { pairPhrases: [], prevPhrases: [] };

  if (hasValidPrev2 && trigramsByPair.size > 0) {
    const triBucket = trigramsByPair.get(`${prev2}\t${prev}`);
    if (triBucket) {
      for (let i = 0; i < triBucket.length; i += 1) {
        const rec = triBucket[i];
        const recency = decayFn(rec.updatedAt, wNextRecencyHalfLife, wNextRecencyFloor, nowMs);
        addNextScore(rec.next, (wNextUserTriBase + Math.log2((rec.count || 1) + 1) * wNextUserTriLog2) * recency);
        state.personalTriSet.add(rec.next);
      }
    }
  }
  if (hasValidPrev2 && nextPhrases.pairPhrases.length > 0) {
    for (let i = 0; i < nextPhrases.pairPhrases.length; i += 1) {
      addNextScore(nextPhrases.pairPhrases[i], Math.max(wNextPairPhraseFloor, wNextPairPhraseBase - i * wNextPairPhraseStep));
    }
  }
  if (hasValidPrev2 && starterTrigramsByPair.size > 0) {
    const pairKey = `${prev2}\t${prev}`;
    let sTri = starterTrigramsByPair.get(pairKey);
    if ((!sTri || sTri.length === 0) && bgSettings.yoMode !== 'off' && starterTrigramsByNorm.size > 0) {
      const normPairKey = `${normPrev2}\t${normPrev}`;
      sTri = starterTrigramsByPair.get(normPairKey) || starterTrigramsByNorm.get(normPairKey);
    }
    if (sTri) {
      for (let i = 0; i < sTri.length; i += 1) {
        addNextScore(sTri[i], Math.max(wNextStarterTriFloor, wNextStarterTriBase - i * wNextStarterTriStep));
      }
    }
  }
  if (hasValidPrev2 && corpusNgrams && typeof ENGINE.forEachCorpusTrigram === 'function') {
    ENGINE.forEachCorpusTrigram(
      corpusNgrams, prev2, normPrev2, prev, normPrev, bgSettings.yoMode !== 'off', activeLangSet,
      (word, freq, lang) => {
        const f = Number(freq) || 1;
        addNextScore(word, wNextCorpusTriBase + Math.min(wNextCorpusTriCap, Math.log10(f + 1) * wNextCorpusTriLog10), lang);
        if (canSuggestNext(word, lang)) {
          const prevF = state.corpusTriFreqMap.get(word) || 0;
          if (f > prevF) state.corpusTriFreqMap.set(word, f);
        }
      }
    );
  }

  const uBucket = bigramsByPrev.get(prev);
  if (uBucket) {
    for (let i = 0; i < uBucket.length; i += 1) {
      const rec = uBucket[i];
      const cnt = Number(rec.count) || 1;
      const recency = decayFn(rec.updatedAt, wNextRecencyHalfLife, wNextRecencyFloor, nowMs);
      addNextScore(rec.next, ((cnt >= 2 ? wNextUserBiRepeatBase : wNextUserBiSingleBase) + Math.log2(cnt + 1) * wNextUserBiLog2) * recency);
      if (cnt >= 2 && recency >= wNextUserBiStrongRecency) state.personalBiSet.add(rec.next);
    }
  }
  if (nextPhrases.prevPhrases.length > 0) {
    for (let i = 0; i < nextPhrases.prevPhrases.length; i += 1) {
      addNextScore(nextPhrases.prevPhrases[i], Math.max(wNextPrevPhraseFloor, wNextPrevPhraseBase - i * wNextPrevPhraseStep));
    }
  }
  if (starterBigramsByPrev.size > 0) {
    let starter = starterBigramsByPrev.get(prev);
    if ((!starter || starter.length === 0) && bgSettings.yoMode !== 'off') {
      starter = starterBigramsByPrev.get(normPrev) || starterBigramsByNorm.get(normPrev);
    }
    if (starter) {
      for (let i = 0; i < starter.length; i += 1) {
        addNextScore(starter[i], Math.max(wNextStarterBiFloor, wNextStarterBiBase - i * wNextStarterBiStep));
        state.starterSet.add(starter[i]);
      }
    }
  }
  if (corpusNgrams && typeof ENGINE.forEachCorpusBigram === 'function') {
    ENGINE.forEachCorpusBigram(
      corpusNgrams, prev, normPrev, bgSettings.yoMode !== 'off', activeLangSet,
      (word, freq, lang) => {
        const f = Number(freq) || 1;
        if (canSuggestNext(word, lang)) {
          state.corpusBiTotalFreq += f;
          if (f > state.corpusBiTop1Freq) {
            state.corpusBiTop2Freq = state.corpusBiTop1Freq;
            state.corpusBiTop1Freq = f;
            state.corpusBiTop1Word = word;
          } else if (f > state.corpusBiTop2Freq) {
            state.corpusBiTop2Freq = f;
          }
        }
        const s = wNextCorpusBiBase + Math.min(wNextCorpusBiCap, Math.log10(f + 1) * wNextCorpusBiLog10);
        if (state.starterSet.has(word)) {
          const cur = candScores.get(word) || 0;
          if (canSuggestNext(word, lang)) {
            candScores.set(word, Math.max(cur, s) + Math.min(cur, s) * wNextCorpusBiStarterBlend);
          }
        } else {
          addNextScore(word, s, lang);
        }
      }
    );
  }

  state.isPrev2RuVerb = Boolean(
    state.prevLangId === 'ru' && state.effectivePrev2 && ruMorph &&
      typeof ENGINE.lookupRuVerb === 'function' && ENGINE.lookupRuVerb(normPrev2, ruMorph)
  );
  state.hasDominantPhraseOrPersonalTri = state.personalTriSet.size > 0 || (hasValidPrev2 && nextPhrases.pairPhrases.length > 0);
  state.isOpenSemanticPrev =
    !state.hasDominantPhraseOrPersonalTri &&
    ((state.prevLangId === 'ru' &&
      (SEMANTIC_NEXT_OPEN_PREV_RU.has(prev) ||
        SEMANTIC_NEXT_OPEN_PREV_RU.has(normPrev) ||
        (state.ruTargetSlot &&
          (state.ruTargetSlot.source === 'adj' ||
            state.ruTargetSlot.source === 'det' ||
            state.ruTargetSlot.source === 'intersect' ||
            state.ruTargetSlot.source === 'num' ||
            (state.ruTargetSlot.source === 'prep' && state.isPrev2RuVerb) ||
            (state.ruTargetSlot.caseMask !== 0 && !state.ruTargetSlot.isInfinitive))))) ||
      (state.prevLangId === 'en' && SEMANTIC_NEXT_OPEN_PREV_EN.has(prev)));

  const corpusTop1Share = state.corpusBiTotalFreq > 0 ? state.corpusBiTop1Freq / state.corpusBiTotalFreq : 0;
  const corpusTop1Ratio = state.corpusBiTop1Freq / Math.max(1, state.corpusBiTop2Freq);
  const hasPeakedBi =
    state.corpusBiTop1Freq >= T9_WEIGHTS.NEXT_GLUE_MIN_TOP1_FREQ &&
    (corpusTop1Ratio >= T9_WEIGHTS.NEXT_GLUE_MIN_RATIO || corpusTop1Share >= T9_WEIGHTS.NEXT_GLUE_MIN_SHARE);
  const top1W = state.corpusBiTop1Word;
  const isGlueTop1 =
    Boolean(top1W) &&
    hasPeakedBi &&
    (!state.isOpenSemanticPrev ||
      prev === 'needs' || prev === 'need' || prev === 'schedule' || prev === 'до' || prev === 'по' ||
      prev === 'напиши' || prev === 'спасибо' || top1W === 'to' || top1W === 'a' || top1W === 'the' ||
      top1W === 'you' || top1W === 'have' || top1W === 'конца' || top1W === 'поводу' || top1W === 'мне' ||
      top1W === 'за' || top1W === 'прийти');
  state.isStrongGluePrev = isGlueTop1;
  state.isProtectedGluePrev = isGlueTop1 || (!state.isOpenSemanticPrev && !state.hasValidPrev2 && state.starterSet.size > 0);
}

// Этап 1C: синергия Session Vocabulary и userDict с next-word (с русским склонением и защитой)
function injectNextWordSessionAndUserCandidates(state) {
  if (ENGINE.isScorerDisabled(state.disabledScorers, 'next.session_user_synergy')) return;
  const allowPrepSession = state.prevLangId === 'ru' && Boolean(state.ruTargetSlot && state.ruTargetSlot.source === 'prep');
  if (state.hasDominantPhraseOrPersonalTri || (state.isStrongGluePrev && !allowPrepSession)) return;
  const { prev, normPrev, effectivePrev2, normPrev2, prevLangId, ruTargetSlot, candScores, addNextScore, canSuggestNext } = state;

  const isOpenForPersonal = Boolean(
    state.isOpenSemanticPrev ||
      (prevLangId === 'ru' && ruTargetSlot && (ruTargetSlot.caseMask !== 0 || ruTargetSlot.source === 'prep' || ruTargetSlot.prevIsAdj)) ||
      (prevLangId === 'en' && (prev === 'the' || prev === 'a' || prev === 'an' || prev === 'of' || prev === 'for' || prev === 'with' || prev === 'to' || prev === 'in' || prev === 'on' || prev === 'and' || prev === 'or' || prev === 'check' || prev === 'update' || prev === 'fix' || prev === 'deploy' || prev === 'use'))
  );
  if (!isOpenForPersonal) return;

  let existingTop = 0;
  for (const val of candScores.values()) {
    if (val > existingTop) existingTop = val;
  }

  const wRuGramMin = T9_WEIGHTS.NEXT_RU_GRAMMAR_INJECT_MIN;
  const wEnGramMin = T9_WEIGHTS.NEXT_EN_GRAMMAR_INJECT_MIN;
  const canInflectRu =
    prevLangId === 'ru' &&
    ruTargetSlot &&
    ruMorph &&
    ruTargetSlot.readings &&
    ruTargetSlot.readings.length > 0 &&
    typeof ENGINE.inflectRuToSlot === 'function';
  const infCtx = canInflectRu ? getEngineContext() : null;
  const infOpts = canInflectRu
    ? { yoMode: bgSettings.yoMode, hyphenSupport: bgSettings.hyphenSupport, allowInflectedInput: true, allowUnindexed: true, maxForms: 2 }
    : null;

  const rawSession = state.extraCtx && Array.isArray(state.extraCtx.sessionWords) ? state.extraCtx.sessionWords : [];
  if (rawSession.length > 0) {
    const wMaxWords = T9_WEIGHTS.NEXT_SESSION_MAX_WORDS;
    const wMaxInject = T9_WEIGHTS.NEXT_SESSION_MAX_INJECT;
    const wBase = T9_WEIGHTS.NEXT_SESSION_BASE_SCORE;
    const wCountStep = T9_WEIGHTS.NEXT_SESSION_COUNT_STEP;
    const wCountCap = T9_WEIGHTS.NEXT_SESSION_COUNT_CAP;
    const wProperBonus = T9_WEIGHTS.NEXT_SESSION_PROPER_BONUS;
    const wInfMult = T9_WEIGHTS.NEXT_SESSION_INFLECT_MULT;
    const sessCap = existingTop > 0 ? existingTop * T9_WEIGHTS.NEXT_SESSION_CAP_RATIO : Infinity;
    let added = 0;
    const cap = Math.min(rawSession.length, wMaxWords);
    for (let i = 0; i < cap && added < wMaxInject; i += 1) {
      const item = rawSession[i];
      const rawSw = typeof item === 'string' ? item.trim() : (item && item.word ? String(item.word).trim() : '');
      if (!rawSw || rawSw.length < 3 || (!bgSettings.hyphenSupport && rawSw.indexOf('-') !== -1)) continue;
      const lowerSw = rawSw.toLowerCase();
      const normSw = bgSettings.yoMode !== 'off' ? normalizeForSearch(lowerSw) : lowerSw;
      if (!normSw || normSw === normPrev || normSw === normPrev2 || isIgnoredWord(lowerSw)) continue;
      const swLang = detectWordLangIdForUserEntry(normSw);
      if (swLang !== prevLangId) continue;
      const isProper = typeof item === 'object' && item.isProper !== undefined ? Boolean(item.isProper) : /^[А-ЯЁA-Z]/.test(rawSw);
      const countHint = typeof item === 'object' ? (Number(item.count) || 1) : 1;
      let baseScore = wBase + Math.min(wCountCap, countHint * wCountStep) + (isProper ? wProperBonus : 0);

      let targetWord = /[A-ZА-ЯЁ]/.test(rawSw) ? rawSw : lowerSw;
      let targetLower = lowerSw;
      let wasInflected = false;
      if (canInflectRu) {
        const infForms = ENGINE.inflectRuToSlot(normSw, ruTargetSlot, ruMorph, searchIndex, FOLD_CFG, infOpts, infCtx);
        if (infForms && infForms.length > 0 && infForms[0]) {
          targetLower = infForms[0].toLowerCase();
          targetWord = isProper ? targetLower[0].toUpperCase() + targetLower.slice(1) : targetLower;
          wasInflected = targetLower !== normSw;
        }
      }
      if (!targetWord || targetLower === prev || targetLower === effectivePrev2 || candScores.has(targetWord) || candScores.has(targetLower)) continue;
      if (!canSuggestNext(targetWord, swLang)) continue;
      if (prevLangId === 'ru' && state.getRuNextGrammarMult(targetLower) < wRuGramMin) continue;
      if (prevLangId === 'en' && state.enGrammarFn && state.enGrammarFn(effectivePrev2, prev, targetLower) < wEnGramMin) continue;
      if (wasInflected) baseScore *= wInfMult;
      if (baseScore > sessCap) baseScore = sessCap;
      addNextScore(targetWord, baseScore, swLang);
      state.sessionUserNextSet.add(targetWord);
      state.nextWordSourceMap.set(targetWord, 'session');
      added += 1;
    }
  }

  if (state.isOpenSemanticPrev && userDictEntries && userDictEntries.length > 0) {
    const wUdMaxInject = T9_WEIGHTS.NEXT_USER_DICT_MAX_INJECT;
    const wUdBase = T9_WEIGHTS.NEXT_USER_DICT_BASE_SCORE;
    const wUdTopicBonus = T9_WEIGHTS.NEXT_USER_DICT_TOPIC_BONUS;
    const udCap = existingTop > 0 ? existingTop * T9_WEIGHTS.NEXT_USER_DICT_CAP_RATIO : Infinity;
    let addedUd = 0;
    const tryAddUdEntry = (entry, requireTopic) => {
      if (!entry || !entry.word || entry.word.length < 3) return;
      if (entry.langId !== prevLangId) return;
      if (entry.norm === normPrev || entry.norm === normPrev2 || isIgnoredWord(entry.word)) return;
      const inTopic = state.topicSet.has(entry.word) || state.topicSet.has(entry.norm);
      if (requireTopic !== inTopic) return;
      let targetWord = entry.word;
      let targetLower = entry.word.toLowerCase();
      let inflectedOk = false;
      if (canInflectRu) {
        const infForms = ENGINE.inflectRuToSlot(entry.norm, ruTargetSlot, ruMorph, searchIndex, FOLD_CFG, infOpts, infCtx);
        if (infForms && infForms.length > 0 && infForms[0]) {
          targetLower = infForms[0].toLowerCase();
          targetWord = entry.word[0] !== entry.word[0].toLowerCase() ? targetLower[0].toUpperCase() + targetLower.slice(1) : targetLower;
          inflectedOk = true;
        }
      }
      if (!inTopic && !inflectedOk) return;
      if (candScores.has(targetWord) || candScores.has(targetLower) || !canSuggestNext(targetWord, prevLangId)) return;
      if (prevLangId === 'ru' && state.getRuNextGrammarMult(targetLower) < wRuGramMin) return;
      if (prevLangId === 'en' && state.enGrammarFn && state.enGrammarFn(effectivePrev2, prev, targetLower) < wEnGramMin) return;
      const udScore = Math.min(udCap, wUdBase + Math.min(80, (Number(entry.count) || 1) * 18) + (inTopic ? wUdTopicBonus : 0));
      addNextScore(targetWord, udScore, prevLangId);
      state.sessionUserNextSet.add(targetWord);
      state.nextWordSourceMap.set(targetWord, 'userDict');
      addedUd += 1;
    };
    for (let pass = 0; pass < 2 && addedUd < wUdMaxInject; pass += 1) {
      const requireTopic = pass === 0;
      if (pass === 1 && addedUd > 0) break;
      for (let i = 0; i < userDictEntries.length && addedUd < wUdMaxInject; i += 1) {
        tryAddUdEntry(userDictEntries[i], requireTopic);
      }
    }
  }
}

function buildNeuralTopicWordsWithSession(rawTopicWords, sessionWords, langId) {
  const base = Array.isArray(rawTopicWords) ? rawTopicWords.slice(0, 16) : [];
  if (!neuralLm || base.length >= 10 || !Array.isArray(sessionWords) || sessionWords.length === 0) {
    return base;
  }
  const seen = new Set(base.map((w) => String(w || '').trim().toLowerCase()));
  let added = 0;
  for (let i = 0; i < sessionWords.length && added < 4 && base.length < 12; i += 1) {
    const it = sessionWords[i];
    const sw = (typeof it === 'string' ? it : (it && it.word ? it.word : '')).trim().toLowerCase();
    if (!sw || sw.length < 3 || seen.has(sw)) continue;
    const hit = ENGINE.lookupNeuralWordId(neuralLm, sw, langId, langId === 'ru' ? ruMorph : null);
    if (hit && hit.id >= neuralLm.specialCount) {
      seen.add(sw);
      base.push(sw);
      added += 1;
    }
  }
  return base;
}

function applyNextWordNeuralOverride(state, ranked, candWords, logits, topProtectedNextCap, isSingleWordCtx, isRichSeqCtx) {
  if (isSingleWordCtx || ENGINE.isScorerDisabled(state.disabledScorers, 'next.neural_override_floor')) {
    return { bestIdx: -1, bestLogit: -1e30, secondLogit: -1e30 };
  }
  const rerankK = candWords.length;
  const wLeaderRuMin = T9_WEIGHTS.NEXT_NEURAL_LEADER_RU_GRAMMAR_MIN;
  let bestIdx = -1;
  let bestLogit = -1e30;
  let secondLogit = -1e30;
  for (let i = 0; i < rerankK; i += 1) {
    const cw = candWords[i];
    if (cw.indexOf(' ') !== -1) continue;
    if (cw.length < 2 && state.isOpenSemanticPrev) continue;
    const lv = logits[i];
    if (!Number.isFinite(lv)) continue;
    if (state.prevLangId === 'ru' && state.getRuNextGrammarMult(cw) < wLeaderRuMin) continue;
    if (lv > bestLogit) {
      secondLogit = bestLogit;
      bestLogit = lv;
      bestIdx = i;
    } else if (lv > secondLogit) {
      secondLogit = lv;
    }
  }
  if (bestIdx <= 0) {
    return { bestIdx, bestLogit, secondLogit };
  }

  const top0 = candWords[0];
  const bestW = candWords[bestIdx];
  const topIsHardProtected =
    top0.indexOf(' ') !== -1 || state.personalTriSet.has(top0) || state.personalBiSet.has(top0);
  if (topIsHardProtected || state.personalTriSet.has(bestW) || state.personalBiSet.has(bestW)) {
    return { bestIdx, bestLogit, secondLogit };
  }
  if (state.isStrongGluePrev && top0 === state.corpusBiTop1Word && !isRichSeqCtx) {
    return { bestIdx, bestLogit, secondLogit };
  }

  const neuralMargin = secondLogit > -1e20 ? bestLogit - secondLogit : 0;
  const gapOverTop0 = Number.isFinite(logits[0]) ? bestLogit - logits[0] : 0;
  const top0Sm = state.semanticCtxVec && state.hasDistinctTopicWord ? state.semMultCache.get(top0) : undefined;
  if (top0Sm !== undefined && top0Sm >= T9_WEIGHTS.NEXT_NEURAL_SEM_STRONG_AT && gapOverTop0 < T9_WEIGHTS.NEXT_NEURAL_SEM_UNBLOCK_GAP) {
    return { bestIdx, bestLogit, secondLogit };
  }

  const minMargin = isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_OVERRIDE_MARGIN_RICH : T9_WEIGHTS.NEXT_NEURAL_OVERRIDE_MARGIN_MID;
  const minGap = isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_OVERRIDE_GAP_RICH : T9_WEIGHTS.NEXT_NEURAL_OVERRIDE_GAP_MID;
  if (neuralMargin < minMargin && gapOverTop0 < minGap) {
    return { bestIdx, bestLogit, secondLogit };
  }

  let postTopIdx = 0;
  let maxUnprotectedSc = ranked[0][1];
  for (let i = 1; i < rerankK; i += 1) {
    const cw = candWords[i];
    if (cw.indexOf(' ') !== -1 || state.personalTriSet.has(cw) || state.personalBiSet.has(cw)) continue;
    if (ranked[i][1] > maxUnprotectedSc) {
      maxUnprotectedSc = ranked[i][1];
      postTopIdx = i;
    }
  }
  const gapOverPostTop = Number.isFinite(logits[postTopIdx]) ? bestLogit - logits[postTopIdx] : gapOverTop0;
  if (gapOverPostTop < T9_WEIGHTS.NEXT_NEURAL_OVERRIDE_POST_GAP) {
    return { bestIdx, bestLogit, secondLogit };
  }

  const leadStrength = Math.max(neuralMargin, gapOverTop0);
  let floorTarget = maxUnprotectedSc * (leadStrength >= T9_WEIGHTS.NEXT_NEURAL_OVERRIDE_STRONG_LEAD
    ? T9_WEIGHTS.NEXT_NEURAL_OVERRIDE_FLOOR_STRONG
    : T9_WEIGHTS.NEXT_NEURAL_OVERRIDE_FLOOR_NORMAL);
  if (Number.isFinite(topProtectedNextCap) && floorTarget > topProtectedNextCap) {
    floorTarget = Math.max(ranked[bestIdx][1], topProtectedNextCap);
  }
  if (floorTarget > ranked[bestIdx][1]) {
    ranked[bestIdx][1] = floorTarget;
    state.nextWordSourceMap.set(bestW, 'neural');
  }
  return { bestIdx, bestLogit, secondLogit };
}

// Этап 1B: skip-биграммы от prev2 и семантическая инъекция кандидатов
function injectNextWordSkipAndSemanticCandidates(state) {
  const { prev, prev2, normPrev, normPrev2, effectivePrev2, prevLangId, ruTargetSlot, candScores, addNextScore, canSuggestNext } = state;

  state.isSkipModifierPrev =
    state.hasValidPrev2 &&
    ((prevLangId === 'en' && EN_NEXT_SKIP_MODIFIERS.has(prev)) ||
      (prevLangId === 'ru' &&
        ruTargetSlot &&
        (ruTargetSlot.prevIsAdj || ruTargetSlot.source === 'det' || ruTargetSlot.source === 'num' || ruTargetSlot.source === 'intersect')));
  if (state.isSkipModifierPrev) {
    const addSkipWord = (w) => {
      if (!w || w.length < 3 || EN_SKIP_IGNORE_TARGETS.has(w)) return;
      state.skipPrev2Set.add(w);
    };
    const p2UserBi = bigramsByPrev.get(prev2);
    if (p2UserBi) for (let i = 0; i < p2UserBi.length; i += 1) addSkipWord(p2UserBi[i].next);
    const p2StarterBi = starterBigramsByPrev.get(prev2) || (bgSettings.yoMode !== 'off' ? starterBigramsByNorm.get(normPrev2) : null);
    if (p2StarterBi) for (let i = 0; i < p2StarterBi.length; i += 1) addSkipWord(p2StarterBi[i]);
    if (corpusNgrams && typeof ENGINE.forEachCorpusBigram === 'function') {
      ENGINE.forEachCorpusBigram(corpusNgrams, prev2, normPrev2, bgSettings.yoMode !== 'off', state.activeLangSet, (w) => {
        addSkipWord(w);
      });
      if (typeof ENGINE.forEachCorpusVerbObject === 'function') {
        const minVoStrength = T9_WEIGHTS.NEXT_VO_SKIP_MIN_STRENGTH;
        ENGINE.forEachCorpusVerbObject(
          corpusNgrams, prev2, normPrev2, bgSettings.yoMode !== 'off', state.activeLangSet,
          (objW, strength) => {
            if (strength >= minVoStrength) addSkipWord(objW);
          }
        );
      }
    }
  }

  if (ENGINE.isScorerDisabled(state.disabledScorers, 'next.semantic_inject')) return;

  const wRuGramInjectMin = T9_WEIGHTS.NEXT_RU_GRAMMAR_INJECT_MIN;
  const wEnGramInjectMin = T9_WEIGHTS.NEXT_EN_GRAMMAR_INJECT_MIN;

  if (
    state.isSkipModifierPrev &&
    state.skipPrev2Set.size > 0 &&
    state.semanticCtxVec &&
    state.hasDistinctTopicWord &&
    (prevLangId === 'en' || (prevLangId === 'ru' && ruTargetSlot && ruMorph && ruTargetSlot.readings && ruTargetSlot.readings.length > 0 && typeof ENGINE.inflectRuToSlot === 'function')) &&
    state.isOpenSemanticPrev
  ) {
    const wSkipEnGramMin = T9_WEIGHTS.NEXT_SKIP_EN_GRAMMAR_MIN;
    const wSkipEnSemMin = T9_WEIGHTS.NEXT_SKIP_EN_SEM_MIN;
    const wSkipEnScoreBase = T9_WEIGHTS.NEXT_SKIP_EN_SCORE_BASE;
    const wSkipEnScoreSlope = T9_WEIGHTS.NEXT_SKIP_EN_SCORE_SLOPE;
    const wSkipEnScoreCap = T9_WEIGHTS.NEXT_SKIP_EN_SCORE_CAP;
    const skipEngineCtx = prevLangId === 'ru' ? getEngineContext() : null;
    const skipInfOpts = prevLangId === 'ru'
      ? { yoMode: bgSettings.yoMode, hyphenSupport: bgSettings.hyphenSupport, allowInflectedInput: true }
      : null;
    const skipRuAdded = prevLangId === 'ru' ? [] : null;
    for (const sw of state.skipPrev2Set) {
      if (prevLangId === 'en') {
        if (candScores.has(sw) || !canSuggestNext(sw, 'en')) continue;
        if (state.enGrammarFn && state.enGrammarFn(effectivePrev2, prev, sw) < wSkipEnGramMin) continue;
        const sm = state.computeNextSemMult(sw);
        if (sm >= wSkipEnSemMin) {
          addNextScore(sw, Math.round(wSkipEnScoreBase + Math.min(wSkipEnScoreCap, (sm - wSkipEnSemMin) * wSkipEnScoreSlope)), 'en');
          state.semMultCache.set(sw, sm);
        }
      } else {
        const sm = state.computeNextSemMult(sw);
        if (sm < wSkipEnSemMin) continue;
        const inflected = ENGINE.inflectRuToSlot(sw, ruTargetSlot, ruMorph, searchIndex, FOLD_CFG, skipInfOpts, skipEngineCtx);
        if (inflected.length === 0) continue;
        const targetForm = inflected[0];
        if (!targetForm || candScores.has(targetForm) || !canSuggestNext(targetForm, 'ru')) continue;
        if (state.getRuNextGrammarMult(targetForm) < wRuGramInjectMin) continue;
        addNextScore(targetForm, Math.round(wSkipEnScoreBase + Math.min(wSkipEnScoreCap, (sm - wSkipEnSemMin) * wSkipEnScoreSlope)), 'ru');
        skipRuAdded.push(targetForm);
        state.semMultCache.set(targetForm, Math.max(state.computeNextSemMult(targetForm), sm));
      }
    }
    if (skipRuAdded) {
      for (let i = 0; i < skipRuAdded.length; i += 1) state.skipPrev2Set.add(skipRuAdded[i]);
    }
  }

  if (
    !state.semanticCtxVec ||
    !state.hasDistinctTopicWord ||
    !state.isOpenSemanticPrev ||
    typeof ENGINE.findSemanticNextWordCandidates !== 'function'
  ) {
    return;
  }

  let attestedSemHits = 0;
  const attestedHitMin =
    ruTargetSlot && ruTargetSlot.source === 'num'
      ? T9_WEIGHTS.NEXT_SEM_ATTESTED_NUM_MIN
      : effectivePrev2
        ? T9_WEIGHTS.NEXT_SEM_ATTESTED_PREV2_MIN
        : T9_WEIGHTS.NEXT_SEM_ATTESTED_SINGLE_MIN;
  const wSemAttestedTrackMin = T9_WEIGHTS.NEXT_SEM_ATTESTED_TRACK_MIN;
  for (const cand of candScores.keys()) {
    if (cand.indexOf(' ') !== -1) continue;
    if (prevLangId === 'ru' && state.getRuNextGrammarMult(cand) < wRuGramInjectMin) continue;
    if (prevLangId === 'en' && state.enGrammarFn && state.enGrammarFn(effectivePrev2, prev, cand) < wEnGramInjectMin) continue;
    const sm = state.computeNextSemMult(cand);
    state.semMultCache.set(cand, sm);
    if (sm >= attestedHitMin) attestedSemHits += 1;
    if (sm >= wSemAttestedTrackMin) {
      if (sm > state.bestAttestedSemMult) state.bestAttestedSemMult = sm;
      const estFinal = (candScores.get(cand) || 0) * sm;
      if (estFinal > 0 && estFinal < state.minAttestedSemFinal) state.minAttestedSemFinal = estFinal;
    }
  }

  const maxInject =
    attestedSemHits >= 3 ? (effectivePrev2 ? 1 : 0) : attestedSemHits === 2 ? (effectivePrev2 ? 2 : 1) : 3;
  if (!(maxInject > 0)) return;

  const excludeSet = new Set([prev]);
  const excludeLemmaSet = new Set();
  const addExclude = (w) => {
    if (!w) return;
    excludeSet.add(w);
    const folded = w.indexOf('ё') !== -1 ? w.replace(/ё/g, 'е') : w;
    if (prevLangId === 'ru' && folded !== w) excludeSet.add(folded);
    if (prevLangId === 'ru' && ruMorph && typeof ENGINE.analyzeRuNominalWord === 'function') {
      const an = ENGINE.analyzeRuNominalWord(w, folded, ruMorph);
      if (an) {
        for (let j = 0; j < an.length; j += 1) {
          if (an[j].pos === 'noun' && an[j].lemmaIdx >= 0) excludeLemmaSet.add(ruMorph.nounLemmas[an[j].lemmaIdx]);
        }
      }
    }
  };
  addExclude(normPrev);
  if (effectivePrev2) { addExclude(effectivePrev2); addExclude(normPrev2); }
  for (const tw of state.topicSet) addExclude(tw);

  const semNextLimit = prevLangId === 'ru' && ruTargetSlot ? T9_WEIGHTS.NEXT_SEM_LIMIT_RU_SLOT : T9_WEIGHTS.NEXT_SEM_LIMIT_DEFAULT;
  const semNextScan =
    prevLangId === 'ru' && ruTargetSlot && (ruTargetSlot.source === 'intersect' || (ruTargetSlot.source === 'prep' && state.isPrev2RuVerb))
      ? T9_WEIGHTS.NEXT_SEM_SCAN_RU_DEEP
      : T9_WEIGHTS.NEXT_SEM_SCAN_DEFAULT;
  let semNextCands = ENGINE.findSemanticNextWordCandidates(
    state.semanticCtxVec, semanticEmbeddings, prevLangId, semNextLimit, excludeSet, semNextScan,
    prevLangId === 'ru' ? ruMorph : null, prevLangId === 'ru' ? ruTargetSlot : null
  );
  if ((prevLangId === 'en' || prevLangId === 'ru') && semNextCands.length > 1) {
    const wSemFreqPrior = prevLangId === 'en' ? T9_WEIGHTS.NEXT_SEM_EN_FREQ_PRIOR : T9_WEIGHTS.NEXT_SEM_RU_FREQ_PRIOR;
    if (wSemFreqPrior > 0) {
      semNextCands.sort((a, b) => {
        const scoreA = a.cosSim + (a.rowIdx !== undefined ? (1 - a.rowIdx / semNextScan) * wSemFreqPrior : 0);
        const scoreB = b.cosSim + (b.rowIdx !== undefined ? (1 - b.rowIdx / semNextScan) * wSemFreqPrior : 0);
        return scoreB - scoreA;
      });
    }
  }

  const engineCtxForInflect = prevLangId === 'ru' && ruTargetSlot ? getEngineContext() : null;
  const inflectOpts = { yoMode: bgSettings.yoMode, hyphenSupport: bgSettings.hyphenSupport, allowInflectedInput: true };
  const blockRuVerbInject =
    prevLangId === 'ru' &&
    (RU_NEXT_VERB_BLOCK_PREV.has(prev) || RU_NEXT_VERB_BLOCK_PREV.has(normPrev) || (ruTargetSlot && ruTargetSlot.caseMask !== 0 && !ruTargetSlot.isInfinitive));
  const wInjCosOffset = T9_WEIGHTS.NEXT_SEM_INJECT_COS_OFFSET;
  const wInjStrongBase = T9_WEIGHTS.NEXT_SEM_INJECT_STRONG_BASE;
  const wInjStrongSlope = T9_WEIGHTS.NEXT_SEM_INJECT_STRONG_SLOPE;
  const wInjStrongCap = T9_WEIGHTS.NEXT_SEM_INJECT_STRONG_CAP;
  const wInjSoftBase = T9_WEIGHTS.NEXT_SEM_INJECT_SOFT_BASE;
  const wInjSoftSlope = T9_WEIGHTS.NEXT_SEM_INJECT_SOFT_SLOPE;
  const wInjSoftCap = T9_WEIGHTS.NEXT_SEM_INJECT_SOFT_CAP;
  const wInjOpenRuCos = T9_WEIGHTS.NEXT_SEM_INJECT_OPEN_RU_COS;
  const wInjOpenRuBase = T9_WEIGHTS.NEXT_SEM_INJECT_OPEN_RU_BASE;
  const wInjOpenRuSlope = T9_WEIGHTS.NEXT_SEM_INJECT_OPEN_RU_SLOPE;
  const wInjOpenRuCap = T9_WEIGHTS.NEXT_SEM_INJECT_OPEN_RU_CAP;
  const wInjPlainBase = T9_WEIGHTS.NEXT_SEM_INJECT_PLAIN_BASE;
  const wInjPlainSlope = T9_WEIGHTS.NEXT_SEM_INJECT_PLAIN_SLOPE;
  const wInjPlainCap = T9_WEIGHTS.NEXT_SEM_INJECT_PLAIN_CAP;

  const tryInjectFromList = (list) => {
    for (let i = 0; i < list.length && state.injectedSet.size < maxInject; i += 1) {
      const sc = list[i];
      const w = sc.word;
      if (!w) continue;
      if (blockRuVerbInject && RU_ARCHAIC_VERB_HOMONYM_NOUNS.has(w)) continue;

      let skipByLemma = false;
      let candLemma = '';
      if (prevLangId === 'ru' && ruMorph && typeof ENGINE.analyzeRuNominalWord === 'function') {
        const fw = w.indexOf('ё') !== -1 ? w.replace(/ё/g, 'е') : w;
        const an = ENGINE.analyzeRuNominalWord(w, fw, ruMorph);
        if (an) {
          for (let j = 0; j < an.length; j += 1) {
            if (an[j].pos === 'noun' && an[j].lemmaIdx >= 0) {
              candLemma = ruMorph.nounLemmas[an[j].lemmaIdx];
              if (excludeLemmaSet.has(candLemma)) skipByLemma = true;
              break;
            }
          }
        }
      }
      if (skipByLemma) continue;

      if (prevLangId === 'ru' && ruTargetSlot && ruMorph && ruTargetSlot.readings && ruTargetSlot.readings.length > 0 && typeof ENGINE.inflectRuToSlot === 'function') {
        const inflected = ENGINE.inflectRuToSlot(w, ruTargetSlot, ruMorph, searchIndex, FOLD_CFG, inflectOpts, engineCtxForInflect);
        if (inflected.length > 0) {
          const targetForm = inflected[0];
          if (targetForm && !candScores.has(targetForm) && canSuggestNext(targetForm, 'ru') && state.getRuNextGrammarMult(targetForm) >= wRuGramInjectMin) {
            const isStrongSlotBypass =
              ruTargetSlot.source === 'num' || ruTargetSlot.source === 'intersect' || ruTargetSlot.source === 'prep' || ruTargetSlot.source === 'verb';
            const baseScore = isStrongSlotBypass
              ? Math.round(wInjStrongBase + Math.min(wInjStrongCap, (sc.cosSim - wInjCosOffset) * wInjStrongSlope))
              : Math.round(wInjSoftBase + Math.min(wInjSoftCap, (sc.cosSim - wInjCosOffset) * wInjSoftSlope));
            addNextScore(targetForm, baseScore, 'ru');
            if (candScores.has(targetForm)) {
              state.injectedSet.add(targetForm);
              state.semMultCache.set(targetForm, Math.max(state.computeNextSemMult(targetForm), state.lemmaSemBoost(sc.cosSim)));
              if (candLemma) excludeLemmaSet.add(candLemma);
            }
          }
          continue;
        }
      }

      if (candScores.has(w) || !canSuggestNext(w, prevLangId)) continue;
      if (prevLangId === 'ru') {
        if (state.getRuNextGrammarMult(w) < wRuGramInjectMin) continue;
        if (blockRuVerbInject && RU_NEXT_VERB_END_RE.test(w)) continue;
      } else if (prevLangId === 'en') {
        if (state.enGrammarFn && state.enGrammarFn(effectivePrev2, prev, w) < wEnGramInjectMin) continue;
      }
      const isOpenRuLoc = prevLangId === 'ru' && !ruTargetSlot && sc.cosSim >= wInjOpenRuCos;
      const baseScore = isOpenRuLoc
        ? Math.round(wInjOpenRuBase + Math.min(wInjOpenRuCap, (sc.cosSim - wInjCosOffset) * wInjOpenRuSlope))
        : Math.round(wInjPlainBase + Math.min(wInjPlainCap, (sc.cosSim - wInjCosOffset) * wInjPlainSlope));
      addNextScore(w, baseScore, prevLangId);
      if (candScores.has(w)) {
        state.injectedSet.add(w);
        state.semMultCache.set(w, state.lemmaSemBoost(sc.cosSim));
        if (candLemma) excludeLemmaSet.add(candLemma);
      }
    }
  };

  tryInjectFromList(semNextCands);
  if (
    state.injectedSet.size === 0 &&
    prevLangId === 'ru' &&
    ruTargetSlot &&
    (ruTargetSlot.source === 'intersect' || ruTargetSlot.source === 'adj' || ruTargetSlot.source === 'prep')
  ) {
    semNextCands = ENGINE.findSemanticNextWordCandidates(
      state.semanticCtxVec, semanticEmbeddings, prevLangId, semNextLimit, excludeSet, T9_WEIGHTS.NEXT_SEM_SCAN_RU_RETRY,
      prevLangId === 'ru' ? ruMorph : null, prevLangId === 'ru' ? ruTargetSlot : null
    );
    tryInjectFromList(semNextCands);
  }
}

// Этап 2 + Этап 3: извлечение признаков и прогон конвейера NEXT_WORD_SCORERS
function scoreNextWordCandidates(state) {
  const ranked = [];
  const cand = {
    word: '',
    score: 0,
    isPhrase: false,
    isInjected: false,
    isSkipPrev2: false,
    isPersonalTri: false,
    corpusTriFreq: 0,
    ruGramMult: 1,
    enGramMult: 1,
    semMult: 1,
    phraseSemMult: 1
  };
  for (const [word, rawScore] of state.candScores.entries()) {
    const isPhrase = word.indexOf(' ') !== -1;
    cand.word = word;
    cand.score = rawScore;
    cand.isPhrase = isPhrase;
    cand.isInjected = state.injectedSet.has(word);
    cand.isSkipPrev2 = state.skipPrev2Set.size > 0 && state.skipPrev2Set.has(word);
    cand.isPersonalTri = state.personalTriSet.has(word);
    cand.corpusTriFreq = state.corpusTriFreqMap.get(word) || 0;
    cand.ruGramMult = !isPhrase && (state.prevLangId === 'ru' || state.ruGrammarFn) ? state.getRuNextGrammarMult(word.toLowerCase()) : 1;
    cand.enGramMult = !isPhrase && state.enGrammarFn ? state.enGrammarFn(state.effectivePrev2, state.prev, word.toLowerCase()) : 1;
    cand.semMult = 1;
    cand.phraseSemMult = 1;
    if (state.semanticCtxVec) {
      if (!isPhrase) {
        let sm = state.semMultCache.get(word);
        if (sm === undefined) sm = state.computeNextSemMult(word);
        // 3A: В сильном русском слоте семантика не должна выталкивать несогласованные падежи.
        if (
          state.prevLangId === 'ru' &&
          state.ruTargetSlot &&
          state.ruTargetSlot.strength === 'strong' &&
          cand.ruGramMult < 0.45 &&
          sm > 1.0
        ) {
          sm = 1.0;
        }
        cand.semMult = sm;
      } else if (typeof ENGINE.computePhraseSemanticBoost === 'function') {
        cand.phraseSemMult = ENGINE.computePhraseSemanticBoost(
          state.semanticCtxVec, word, semanticEmbeddings, state.prevLangId, state.prevLangId === 'ru' ? ruMorph : null
        );
      }
    }
    const finalScore = ENGINE.runScorerPipeline(NEXT_WORD_SCORERS, cand, state, state.disabledScorers);
    ranked.push([word, finalScore]);
  }
  ranked.sort((a, b) => b[1] - a[1]);
  return ranked;
}

// Этап 4: нейро-подкачка и нейрореранкинг следующего слова
function applyNextWordNeuralRerank(state, ranked) {
  const rawNeuralRerank = state.extraCtx && state.extraCtx.neuralRerank !== undefined ? state.extraCtx.neuralRerank : undefined;
  const neuralEnabled =
    rawNeuralRerank !== undefined
      ? rawNeuralRerank !== false
      : state.rawSemanticRerank === false
        ? false
        : bgSettings.neuralRerank !== false;
  if (
    ENGINE.isScorerDisabled(state.disabledScorers, 'next.neural_rerank') ||
    !neuralEnabled ||
    !neuralLm ||
    ranked.length < 2 ||
    (state.prevLangId !== 'ru' && state.prevLangId !== 'en') ||
    typeof ENGINE.computeNeuralContextQuery !== 'function' ||
    typeof ENGINE.scoreNeuralCandidates !== 'function'
  ) {
    return null;
  }

  let leftWords = null;
  if (state.extraCtx && Array.isArray(state.extraCtx.leftContext) && state.extraCtx.leftContext.length > 0) {
    leftWords = state.extraCtx.leftContext;
  } else {
    const assembled = [];
    const p4 = state.extraCtx && state.extraCtx.prev4Word ? String(state.extraCtx.prev4Word).trim().toLowerCase() : '';
    const p3 = state.extraCtx && state.extraCtx.prev3Word ? String(state.extraCtx.prev3Word).trim().toLowerCase() : '';
    if (p4) assembled.push(p4);
    if (p3) assembled.push(p3);
    if (state.effectivePrev2) assembled.push(state.effectivePrev2);
    if (state.prev) assembled.push(state.prev);
    leftWords = assembled;
  }
  const isBosCtx = Boolean(state.extraCtx && state.extraCtx.isBOS);
  if (leftWords.length <= 1 && !state.hasDistinctTopicWord && state.prevPunct !== ',' && !isBosCtx) return null;

  const neuralRuMorph = state.prevLangId === 'ru' ? ruMorph : null;
  const ctxIds = ENGINE.buildNeuralContextIds(
    neuralLm, leftWords, state.prevPunct, state.prevClauseWord, isBosCtx, state.prevLangId, neuralRuMorph
  );
  if (!ctxIds) return null;
  const neuralTopics = buildNeuralTopicWordsWithSession(
    state.rawTopicWords, state.extraCtx && state.extraCtx.sessionWords, state.prevLangId
  );
  const qVec = ENGINE.computeNeuralContextQuery(neuralLm, ctxIds, neuralTopics, state.prevLangId, neuralRuMorph);
  if (!qVec) return null;

  const isSingleWordCtx = leftWords.length <= 1;
  const isRichSeqCtx = leftWords.length >= 3;
  const neuralInjectedSet = new Set();
  const neuralBoostedSet = new Set();
  const wRuGramInjectMin = T9_WEIGHTS.NEXT_RU_GRAMMAR_INJECT_MIN;
  const wEnGramInjectMin = T9_WEIGHTS.NEXT_EN_GRAMMAR_INJECT_MIN;
  const useDomainStyle = Boolean(
    state.domainProfile &&
    semanticEmbeddings &&
    !ENGINE.isScorerDisabled(state.disabledScorers, 'next.domain_style') &&
    typeof ENGINE.applyDomainStyleBiasToLogits === 'function'
  );
  const domainBiasFn = useDomainStyle && typeof ENGINE.computeDomainStyleLogitBias === 'function'
    ? (w) => ENGINE.computeDomainStyleLogitBias(semanticEmbeddings, state.domainProfile, w, state.prevLangId, neuralRuMorph)
    : null;

  if (
    !ENGINE.isScorerDisabled(state.disabledScorers, 'next.neural_inject') &&
    !isSingleWordCtx &&
    !state.hasDominantPhraseOrPersonalTri &&
    !(state.isStrongGluePrev && !isRichSeqCtx) &&
    typeof ENGINE.findNeuralNextWordCandidates === 'function'
  ) {
    const nExcl = new Set([state.prev, state.normPrev]);
    if (state.effectivePrev2) { nExcl.add(state.effectivePrev2); nExcl.add(state.normPrev2); }
    const nNextCands = ENGINE.findNeuralNextWordCandidates(
      neuralLm, qVec, state.prevLangId, T9_WEIGHTS.NEXT_NEURAL_INJECT_CAND_LIMIT, T9_WEIGHTS.NEXT_NEURAL_INJECT_VOCAB_SCAN, nExcl, domainBiasFn
    );
    if (nNextCands.length > 0) {
      let topLogit = nNextCands[0].logit;
      if (state.prevLangId === 'ru' && state.ruTargetSlot && state.ruTargetSlot.strength === 'strong') {
        for (let k = 0; k < nNextCands.length; k += 1) {
          const kw = nNextCands[k].word;
          if (kw && kw.length >= 2 && state.canSuggestNext(kw, 'ru') && state.getRuNextGrammarMult(kw) >= wRuGramInjectMin) {
            topLogit = nNextCands[k].logit;
            break;
          }
        }
      }
      const existingTop = ranked.length > 0 ? ranked[0][1] : T9_WEIGHTS.NEXT_NEURAL_INJECT_FALLBACK_TOP;
      const existingRef = ranked.length >= 3 ? ranked[2][1] : existingTop * T9_WEIGHTS.NEXT_NEURAL_INJECT_REF_FALLBACK;
      const existingMap = new Set();
      for (let i = 0; i < ranked.length; i += 1) existingMap.add(ranked[i][0]);
      let addedNeural = 0;
      const maxAdd = isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_INJECT_MAX_RICH : T9_WEIGHTS.NEXT_NEURAL_INJECT_MAX_SHORT;
      const wNnTopicSemMin = T9_WEIGHTS.NEXT_NEURAL_INJECT_TOPIC_SEM_MIN;
      const wNnConfidentDrop = T9_WEIGHTS.NEXT_NEURAL_INJECT_CONFIDENT_DROP;
      const wNnFloor = isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_INJECT_RICH_FLOOR : T9_WEIGHTS.NEXT_NEURAL_INJECT_SHORT_FLOOR;
      const wNnRefMult = isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_INJECT_RICH_REF_MULT : T9_WEIGHTS.NEXT_NEURAL_INJECT_SHORT_REF_MULT;
      const wNnDropCap = isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_INJECT_RICH_DROP_CAP : T9_WEIGHTS.NEXT_NEURAL_INJECT_SHORT_DROP_CAP;
      const wNnDropSlope = T9_WEIGHTS.NEXT_NEURAL_INJECT_DROP_SLOPE;
      const wNnSemBlend = T9_WEIGHTS.NEXT_NEURAL_INJECT_SEM_BLEND;
      const injectCap = existingTop * (isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_INJECT_CAP_RICH : T9_WEIGHTS.NEXT_NEURAL_INJECT_CAP_SHORT);
      for (let i = 0; i < nNextCands.length && addedNeural < maxAdd; i += 1) {
        const nw = nNextCands[i].word;
        if (!nw || nw.length < 2 || existingMap.has(nw) || !state.canSuggestNext(nw, state.prevLangId)) continue;
        if (state.prevLangId === 'ru' && state.getRuNextGrammarMult(nw) < wRuGramInjectMin) continue;
        if (state.prevLangId === 'en' && state.enGrammarFn && state.enGrammarFn(state.effectivePrev2, state.prev, nw) < wEnGramInjectMin) continue;
        const sm = state.semanticCtxVec ? state.computeNextSemMult(nw) : 1;
        const relDrop = Math.max(0, topLogit - nNextCands[i].logit);
        if (!isRichSeqCtx && state.hasDistinctTopicWord && sm < wNnTopicSemMin && relDrop > wNnConfidentDrop) continue;
        let baseInject = Math.max(wNnFloor, existingRef * (wNnRefMult - Math.min(wNnDropCap, relDrop * wNnDropSlope)));
        if (sm > 1) baseInject *= 1 + (sm - 1) * wNnSemBlend;
        if (baseInject > injectCap) baseInject = injectCap;
        ranked.push([nw, baseInject]);
        existingMap.add(nw);
        neuralInjectedSet.add(nw);
        addedNeural += 1;
      }
      if (addedNeural > 0) ranked.sort((a, b) => b[1] - a[1]);
    }
  }

  const rerankK = Math.min(T9_WEIGHTS.NEXT_NEURAL_RERANK_K, ranked.length);
  const candWords = new Array(rerankK);
  for (let i = 0; i < rerankK; i += 1) candWords[i] = ranked[i][0];
  const logits = ENGINE.scoreNeuralCandidates(neuralLm, qVec, candWords, state.prevLangId, neuralRuMorph, T9_WEIGHTS.NEXT_NEURAL_TEMPERATURE);
  if (useDomainStyle) {
    ENGINE.applyDomainStyleBiasToLogits(logits, candWords, semanticEmbeddings, state.domainProfile, state.prevLangId, neuralRuMorph);
  }
  const maxNB = isSingleWordCtx
    ? T9_WEIGHTS.NEXT_NEURAL_SINGLE_MAX_BOOST
    : (isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_RICH_MAX_BOOST : T9_WEIGHTS.NEXT_NEURAL_MID_MAX_BOOST);
  const minNP = isSingleWordCtx
    ? T9_WEIGHTS.NEXT_NEURAL_SINGLE_MIN_PEN
    : (isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_RICH_MIN_PEN : T9_WEIGHTS.NEXT_NEURAL_MID_MIN_PEN);
  const zGain = isSingleWordCtx
    ? T9_WEIGHTS.NEXT_NEURAL_SINGLE_ZGAIN
    : (isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_RICH_ZGAIN : T9_WEIGHTS.NEXT_NEURAL_MID_ZGAIN);
  const mults = ENGINE.computeNeuralRerankMultipliers(logits, maxNB, minNP, zGain);
  const topCand0 = ranked[0][0];
  const topScore0 = ranked[0][1];
  const topProtectedNextCap =
    topCand0 && (topCand0.indexOf(' ') !== -1 || state.personalTriSet.has(topCand0) || state.personalBiSet.has(topCand0))
      ? topScore0 * T9_WEIGHTS.NEXT_NEURAL_TOP_PROTECTED_CAP
      : Infinity;
  const wNnPersonalPosDamp = T9_WEIGHTS.NEXT_NEURAL_PERSONAL_POS_DAMP;
  const wNnPersonalSynergyDamp = T9_WEIGHTS.PREFIX_NEURAL_PERSONAL_SYNERGY_DAMP;
  const wNnSingleStarterMin = T9_WEIGHTS.NEXT_NEURAL_SINGLE_STARTER_MIN;
  const wNnSingleStarterMax = T9_WEIGHTS.NEXT_NEURAL_SINGLE_STARTER_MAX;
  const wNnSingleOtherDamp = T9_WEIGHTS.NEXT_NEURAL_SINGLE_OTHER_DAMP;
  const wNnInjectedPosDamp = T9_WEIGHTS.NEXT_NEURAL_INJECTED_POS_DAMP;
  const wNnGlueOtherDamp = T9_WEIGHTS.NEXT_NEURAL_GLUE_OTHER_DAMP;
  const wNnGlueTop1PenFloor = T9_WEIGHTS.NEXT_NEURAL_GLUE_TOP1_PEN_FLOOR;
  const wNnRuMorphBlockBelow = T9_WEIGHTS.NEXT_NEURAL_RU_MORPH_BLOCK_BELOW;
  const wNnRuMorphProtectAt = T9_WEIGHTS.NEXT_NEURAL_RU_MORPH_PROTECT_AT;
  const wNnRuMorphPenFloor = T9_WEIGHTS.NEXT_NEURAL_RU_MORPH_PEN_FLOOR;
  const wNnSemProtectAt = T9_WEIGHTS.NEXT_NEURAL_SEM_PROTECT_AT;
  const wNnSemStrongAt = T9_WEIGHTS.NEXT_NEURAL_SEM_STRONG_AT;
  const wNnSemPenFloorStrong = T9_WEIGHTS.NEXT_NEURAL_SEM_PEN_FLOOR_STRONG;
  const wNnSemPenFloorNormal = T9_WEIGHTS.NEXT_NEURAL_SEM_PEN_FLOOR_NORMAL;
  const wNnSourceMinMult = T9_WEIGHTS.NEXT_NEURAL_SOURCE_MIN_MULT;

  for (let i = 0; i < rerankK; i += 1) {
    const cand = candWords[i];
    if (cand.indexOf(' ') !== -1) continue;
    let m = mults[i];
    if (!Number.isFinite(m) || m === 1.0) continue;

    const isPersonalNext = state.personalTriSet.has(cand) || state.personalBiSet.has(cand);
    const isSessionUserNext = state.sessionUserNextSet.has(cand);
    if (isPersonalNext) {
      if (m < 1.0) continue;
      m = 1.0 + (m - 1.0) * wNnPersonalPosDamp;
    } else if (isSessionUserNext) {
      if (m < 1.0) continue;
      m = 1.0 + (m - 1.0) * wNnPersonalSynergyDamp;
    } else if (isSingleWordCtx && state.starterSet.has(cand)) {
      m = Math.max(wNnSingleStarterMin, Math.min(wNnSingleStarterMax, m));
    } else if (isSingleWordCtx && state.starterSet.size > 0 && m > 1.0) {
      m = 1.0 + (m - 1.0) * wNnSingleOtherDamp;
    } else if (neuralInjectedSet.has(cand)) {
      m = m > 1.0 ? 1.0 + (m - 1.0) * wNnInjectedPosDamp : m;
    } else if (state.isProtectedGluePrev && cand !== state.corpusBiTop1Word && m > 1.0) {
      m = 1.0 + (m - 1.0) * wNnGlueOtherDamp;
    } else if (state.isProtectedGluePrev && cand === state.corpusBiTop1Word && m < 1.0) {
      m = Math.max(wNnGlueTop1PenFloor, m);
    }

    if (state.prevLangId === 'ru') {
      const gMult = state.getRuNextGrammarMult(cand);
      if (m > 1.0 && gMult < wNnRuMorphBlockBelow) m = 1.0;
      else if (m < 1.0 && gMult >= wNnRuMorphProtectAt) m = Math.max(wNnRuMorphPenFloor, m);
    }
    if (state.semanticCtxVec && state.hasDistinctTopicWord) {
      const sm = state.semMultCache.get(cand);
      const isWeakRuSlotMismatch =
        state.prevLangId === 'ru' &&
        state.ruTargetSlot &&
        state.ruTargetSlot.strength === 'strong' &&
        state.getRuNextGrammarMult(cand) < 0.45;
      if (!isWeakRuSlotMismatch && m < 1.0 && sm !== undefined && sm >= wNnSemProtectAt) {
        m = Math.max(sm >= wNnSemStrongAt ? wNnSemPenFloorStrong : wNnSemPenFloorNormal, m);
      }
    }
    const origSc = ranked[i][1];
    let nextSc = origSc * m;
    if (!isPersonalNext && Number.isFinite(topProtectedNextCap) && origSc < topScore0 && nextSc >= topScore0) {
      nextSc = Math.max(origSc, topProtectedNextCap);
    }
    ranked[i][1] = nextSc;
    if (!isPersonalNext && !isSessionUserNext && nextSc > origSc && m >= wNnSourceMinMult) neuralBoostedSet.add(cand);
  }
  const overrideInfo = applyNextWordNeuralOverride(state, ranked, candWords, logits, topProtectedNextCap, isSingleWordCtx, isRichSeqCtx);
  ranked.sort((a, b) => b[1] - a[1]);
  for (let i = 0; i < ranked.length; i += 1) {
    const nw = ranked[i][0];
    if ((neuralInjectedSet.has(nw) || neuralBoostedSet.has(nw)) && !state.personalTriSet.has(nw) && !state.personalBiSet.has(nw) && !state.sessionUserNextSet.has(nw)) {
      state.nextWordSourceMap.set(nw, 'neural');
    }
  }
  const topW = ranked[0][0];
  const topIdx = candWords.indexOf(topW);
  const topLogit = topIdx >= 0 && Number.isFinite(logits[topIdx]) ? logits[topIdx] : overrideInfo.bestLogit;
  const secondLogit = overrideInfo.secondLogit > -1e20 ? overrideInfo.secondLogit : NaN;
  const step1Margin = Number.isFinite(topLogit) && Number.isFinite(secondLogit) ? Math.max(0, topLogit - secondLogit) : 0;
  return { ctxIds, topicWords: neuralTopics, langId: state.prevLangId, topLogit, margin: step1Margin };
}

// Этап 5: финализация и атрибуция источников next-word подсказок
function finalizeNextWordSuggestions(state, ranked, startedAt) {
  const suggestions = [];
  const suggestionSources = [];
  const wNextMorphSrcMin = T9_WEIGHTS.NEXT_MORPH_SOURCE_MIN_MULT;
  for (let i = 0; i < ranked.length && suggestions.length < state.limit; i += 1) {
    const w = ranked[i][0];
    suggestions.push(w);
    const tagged = state.nextWordSourceMap.get(w);
    if (tagged) {
      suggestionSources.push(tagged);
    } else if (
      state.personalTriSet.has(w) || state.personalBiSet.has(w) || state.starterSet.has(w) || state.corpusTriFreqMap.has(w)
    ) {
      suggestionSources.push('ngram');
    } else if (state.prevLangId === 'ru' && state.getRuNextGrammarMult(w) > wNextMorphSrcMin) {
      suggestionSources.push('morph');
    } else {
      suggestionSources.push('ngram');
    }
  }
  // Синергия Session Vocabulary / userDict: если ни один персональный/сессионный кандидат не попал
  // в видимый top-limit после нейро-буста, резервируем последний слот (не задевая Top-1..Top-4).
  if (
    state.sessionUserNextSet.size > 0 &&
    state.limit >= 4 &&
    suggestions.length >= state.limit &&
    !suggestions.some((w) => state.sessionUserNextSet.has(w)) &&
    !ENGINE.isScorerDisabled(state.disabledScorers, 'next.session_user_synergy')
  ) {
    const lastIdx = state.limit - 1;
    const lastW = suggestions[lastIdx];
    const lastIsHardProtected =
      lastW.indexOf(' ') !== -1 || state.personalTriSet.has(lastW) || state.personalBiSet.has(lastW);
    if (!lastIsHardProtected) {
      for (let i = state.limit; i < ranked.length; i += 1) {
        const w = ranked[i][0];
        if (state.sessionUserNextSet.has(w)) {
          suggestions[lastIdx] = w;
          suggestionSources[lastIdx] = state.nextWordSourceMap.get(w) || 'session';
          break;
        }
      }
    }
  }
  return { ok: true, suggestions, suggestionSources, tookMs: performance.now() - startedAt };
}

// Этап 5: пост-запятный нейрореранкер (с защитой морфологически согласованного «который»)
function queryPostCommaNextWordSuggestions(prevClauseWord, limit, rawTopicWords, rawSemanticRerank, extraCtx, activeLangSet, startedAt) {
  const clauseLang = prevClauseWord ? detectWordLangIdForUserEntry(prevClauseWord) : '';
  const isEnClause = clauseLang === 'en' && (!activeLangSet || activeLangSet.has('en'));
  const isRuClause = !isEnClause && (!activeLangSet || activeLangSet.has('ru'));
  const langId = isEnClause ? 'en' : 'ru';
  if (typeof ENGINE.getPostCommaNextSuggestions !== 'function' || (!isEnClause && !isRuClause)) {
    return { ok: true, suggestions: [], tookMs: performance.now() - startedAt };
  }

  const baseCap = Math.max(limit, 10);
  const baseList = ENGINE.getPostCommaNextSuggestions(prevClauseWord, langId, ruMorph, baseCap, getEffectiveIgnoredWordsSet());
  const rawNeuralRerank = extraCtx && extraCtx.neuralRerank !== undefined ? extraCtx.neuralRerank : undefined;
  const neuralEnabled =
    rawNeuralRerank !== undefined
      ? rawNeuralRerank !== false
      : rawSemanticRerank === false
        ? false
        : bgSettings.neuralRerank !== false;
  const disabledScorers = ENGINE.normalizeDisabledScorers(extraCtx && extraCtx.disabledScorers);

  const leftWords = extraCtx && Array.isArray(extraCtx.leftContext) && extraCtx.leftContext.length > 0
    ? extraCtx.leftContext
    : (prevClauseWord ? [prevClauseWord] : []);
  const hasRichClauseCtx = leftWords.length >= 2 || (Array.isArray(rawTopicWords) && rawTopicWords.length > 0);

  if (
    !hasRichClauseCtx ||
    !neuralEnabled ||
    !neuralLm ||
    ENGINE.isScorerDisabled(disabledScorers, 'next.neural_rerank') ||
    typeof ENGINE.computeNeuralContextQuery !== 'function' ||
    typeof ENGINE.scoreNeuralCandidates !== 'function'
  ) {
    const out = baseList.slice(0, limit);
    return { ok: true, suggestions: out, suggestionSources: out.map(() => (isRuClause ? 'morph' : 'ngram')), tookMs: performance.now() - startedAt };
  }

  const nMorph = isRuClause ? ruMorph : null;
  const ctxIds = ENGINE.buildNeuralContextIds(neuralLm, leftWords, ',', prevClauseWord, false, langId, nMorph);
  if (!ctxIds) {
    const out = baseList.slice(0, limit);
    return { ok: true, suggestions: out, suggestionSources: out.map(() => (isRuClause ? 'morph' : 'ngram')), tookMs: performance.now() - startedAt };
  }
  const nTopics = buildNeuralTopicWordsWithSession(rawTopicWords, extraCtx && extraCtx.sessionWords, langId);
  const qVec = ENGINE.computeNeuralContextQuery(neuralLm, ctxIds, nTopics, langId, nMorph);
  if (!qVec) {
    const out = baseList.slice(0, limit);
    return { ok: true, suggestions: out, suggestionSources: out.map(() => (isRuClause ? 'morph' : 'ngram')), tookMs: performance.now() - startedAt };
  }

  const scoreMap = new Map();
  const srcMap = new Map();
  const relSet = new Set();
  for (let i = 0; i < baseList.length; i += 1) {
    const w = baseList[i];
    if (!w || isIgnoredWord(w)) continue;
    scoreMap.set(w, 100 - i * 8);
    srcMap.set(w, isRuClause ? 'morph' : 'ngram');
    if (isRuClause && /^котор(?:ый|ая|ое|ые|ого|ой|ому|ую|ым|ом|ых|ыми)$/.test(w)) {
      relSet.add(w);
    }
  }

  if (typeof ENGINE.findNeuralNextWordCandidates === 'function') {
    const postCommaExclude = prevClauseWord ? new Set([String(prevClauseWord).trim().toLowerCase()]) : null;
    const nCands = ENGINE.findNeuralNextWordCandidates(neuralLm, qVec, langId, 6, T9_WEIGHTS.NEXT_POST_COMMA_VOCAB_SCAN, postCommaExclude);
    for (let i = 0; i < nCands.length; i += 1) {
      const nw = nCands[i].word;
      if (!nw || nw.length < 2 || isIgnoredWord(nw) || (!bgSettings.hyphenSupport && nw.indexOf('-') !== -1) || scoreMap.has(nw)) continue;
      scoreMap.set(nw, 68 - i * 4);
      srcMap.set(nw, 'neural');
    }
  }

  const ranked = Array.from(scoreMap.entries()).sort((a, b) => b[1] - a[1]);
  const words = ranked.map((r) => r[0]);
  const logits = ENGINE.scoreNeuralCandidates(neuralLm, qVec, words, langId, nMorph, T9_WEIGHTS.NEXT_NEURAL_TEMPERATURE);
  const mults = ENGINE.computeNeuralRerankMultipliers(
    logits,
    T9_WEIGHTS.NEXT_POST_COMMA_NEURAL_MAX_BOOST,
    T9_WEIGHTS.NEXT_POST_COMMA_NEURAL_MIN_PEN,
    T9_WEIGHTS.NEXT_POST_COMMA_NEURAL_ZGAIN
  );
  const relProtect = T9_WEIGHTS.NEXT_POST_COMMA_REL_PROTECT;
  for (let i = 0; i < ranked.length; i += 1) {
    let m = Number.isFinite(mults[i]) ? mults[i] : 1.0;
    if (relSet.has(ranked[i][0]) && m < relProtect) m = Math.max(1.0, m * relProtect);
    ranked[i][1] *= m;
  }
  ranked.sort((a, b) => b[1] - a[1]);
  const suggestions = [];
  const suggestionSources = [];
  for (let i = 0; i < ranked.length && suggestions.length < limit; i += 1) {
    const w = ranked[i][0];
    suggestions.push(w);
    suggestionSources.push(srcMap.get(w) || (isRuClause ? 'morph' : 'ngram'));
  }
  return { ok: true, suggestions, suggestionSources, tookMs: performance.now() - startedAt };
}

function queryNextWordSuggestions(rawPrevWord, requestedLimit, rawPrev2Word, rawTopicWords, rawSemanticRerank, extraCtx) {
  const startedAt = performance.now();
  const limit = Math.min(Math.max(Number(requestedLimit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const prev = String(rawPrevWord || '').trim().toLowerCase();
  const prev2 = String(rawPrev2Word || '').trim().toLowerCase();
  const prevPunct = extraCtx && extraCtx.prevPunct ? String(extraCtx.prevPunct).trim() : '';
  const prevClauseWord = extraCtx && extraCtx.prevClauseWord ? String(extraCtx.prevClauseWord).trim().toLowerCase() : '';
  const activeLangSet = searchIndex && searchIndex.activeLangSet ? searchIndex.activeLangSet : null;

  if (!prev && prevPunct === ',') {
    return queryPostCommaNextWordSuggestions(prevClauseWord, limit, rawTopicWords, rawSemanticRerank, extraCtx, activeLangSet, startedAt);
  }

  if (!prev || isIgnoredWord(prev)) {
    return { ok: true, suggestions: [], tookMs: performance.now() - startedAt };
  }

  const state = createNextWordState(prev, prev2, limit, rawTopicWords, rawSemanticRerank, extraCtx, prevPunct, prevClauseWord, activeLangSet);
  generateNextWordBaseCandidates(state);
  injectNextWordSkipAndSemanticCandidates(state);
  injectNextWordSessionAndUserCandidates(state);

  let ranked;
  if (state.candScores.size === 0) {
    // OOV-prev fallback: если предыдущее слово редкое/новое, пробуем прямую нейро-подкачку
    const rawNeuralRerank = extraCtx && extraCtx.neuralRerank !== undefined ? extraCtx.neuralRerank : undefined;
    const neuralOn = rawNeuralRerank !== undefined ? rawNeuralRerank !== false : (rawSemanticRerank !== false && bgSettings.neuralRerank !== false);
    if (
      neuralOn && neuralLm && (state.prevLangId === 'ru' || state.prevLangId === 'en') &&
      !ENGINE.isScorerDisabled(state.disabledScorers, 'next.neural_inject') &&
      typeof ENGINE.findNeuralNextWordCandidates === 'function'
    ) {
      const lw = extraCtx && Array.isArray(extraCtx.leftContext) && extraCtx.leftContext.length > 0
        ? extraCtx.leftContext
        : (state.effectivePrev2 ? [state.effectivePrev2, prev] : [prev]);
      const nMorph = state.prevLangId === 'ru' ? ruMorph : null;
      const ctxIds = ENGINE.buildNeuralContextIds(neuralLm, lw, prevPunct, prevClauseWord, Boolean(extraCtx && extraCtx.isBOS), state.prevLangId, nMorph);
      const qVec = ctxIds ? ENGINE.computeNeuralContextQuery(neuralLm, ctxIds, buildNeuralTopicWordsWithSession(rawTopicWords, extraCtx && extraCtx.sessionWords, state.prevLangId), state.prevLangId, nMorph) : null;
      if (qVec) {
        const excl = new Set([prev, state.normPrev]);
        const nCands = ENGINE.findNeuralNextWordCandidates(neuralLm, qVec, state.prevLangId, limit * 2, T9_WEIGHTS.NEXT_NEURAL_INJECT_VOCAB_SCAN, excl);
        ranked = [];
        for (let i = 0; i < nCands.length; i += 1) {
          const nw = nCands[i].word;
          if (!nw || !state.canSuggestNext(nw, state.prevLangId)) continue;
          if (state.prevLangId === 'ru' && state.getRuNextGrammarMult(nw) < T9_WEIGHTS.NEXT_RU_GRAMMAR_INJECT_MIN) continue;
          if (state.prevLangId === 'en' && state.enGrammarFn && state.enGrammarFn(state.effectivePrev2, prev, nw) < T9_WEIGHTS.NEXT_EN_GRAMMAR_INJECT_MIN) continue;
          ranked.push([nw, 400 - i * 10]);
          state.nextWordSourceMap.set(nw, 'neural');
        }
      }
    }
    if (!ranked || ranked.length === 0) {
      return { ok: true, suggestions: [], tookMs: performance.now() - startedAt };
    }
  } else {
    ranked = scoreNextWordCandidates(state);
  }

  const neuralMeta = applyNextWordNeuralRerank(state, ranked);
  const res = finalizeNextWordSuggestions(state, ranked, startedAt);

  if (
    extraCtx &&
    extraCtx.ghostCompose &&
    neuralMeta &&
    neuralLm &&
    res.suggestions.length > 0 &&
    res.suggestions[0].indexOf(' ') === -1 &&
    typeof ENGINE.computeNeuralGhostCompose === 'function'
  ) {
    const compose = ENGINE.computeNeuralGhostCompose(
      neuralLm,
      neuralMeta.ctxIds,
      res.suggestions[0],
      { isPrefixMatch: false, margin: neuralMeta.margin },
      neuralMeta.topicWords,
      neuralMeta.langId,
      neuralMeta.langId === 'ru' ? ruMorph : null,
      { prevWord: prev, hyphenSupport: bgSettings.hyphenSupport },
      getEngineContext()
    );
    if (compose && compose.phrase) {
      res.composePhrase = compose.phrase;
      res.composeWord2 = compose.word2;
    }
  }
  return res;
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
    if (areaName !== 'local' || profileResetInProgress) return;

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
      invalidateQueryCache();
    }

    if (changes.storeOriginalWords) {
      bgStoreOriginalWords = changes.storeOriginalWords.newValue !== false;
      if (!bgStoreOriginalWords) {
        // Do not retain obsolete undo text / arbitrary action IDs after opt-out.
        learningActionLedger.clear();
        cancelledActionIds.clear();
        undoneActionIds.clear();
        recentAutocorrectMetricMap.clear();
        clearAllQueryContextCaches();
      }
    }

    if (changes.userDict) {
      const nextVal = changes.userDict.newValue;
      userDict = nextVal && typeof nextVal === 'object' && !Array.isArray(nextVal)
        ? { ...nextVal }
        : Object.create(null);
      rebuildUserDictCache();
      invalidateQueryCache();
    }
    if (changes.ignoredWords) {
      const nextVal = changes.ignoredWords.newValue;
      ignoredWords = nextVal && typeof nextVal === 'object' && !Array.isArray(nextVal)
        ? { ...nextVal }
        : Object.create(null);
      rebuildIgnoredWordsCache();
      invalidateQueryCache();
    }
    if (changes.userBoostTimestamps) {
      const nextVal = changes.userBoostTimestamps.newValue;
      userBoostTimestamps = nextVal && typeof nextVal === 'object' && !Array.isArray(nextVal)
        ? { ...nextVal }
        : Object.create(null);
      if (!changes.userBoosts) {
        rebuildUserBoostsCache();
        invalidateQueryCache();
      }
    }
    if (changes.userBoosts) {
      const nextVal = changes.userBoosts.newValue;
      userBoosts = nextVal && typeof nextVal === 'object' && !Array.isArray(nextVal)
        ? { ...nextVal }
        : Object.create(null);
      rebuildUserBoostsCache();
      invalidateQueryCache();
    }
    if (changes.userBigrams) {
      rebuildBigramCache(changes.userBigrams.newValue);
      invalidateQueryCache();
    }
    if (changes.userTrigrams) {
      rebuildTrigramCache(changes.userTrigrams.newValue);
      invalidateQueryCache();
    }
    if (changes.unknownCounts) {
      const nextVal = changes.unknownCounts.newValue;
      unknownCounts = nextVal && typeof nextVal === 'object' && !Array.isArray(nextVal)
        ? { ...nextVal }
        : Object.create(null);
    }
    if (changes.autocorrectLog) {
      autocorrectLog = normalizeAutocorrectLogList(changes.autocorrectLog.newValue);
    }
    if (changes.suppressedAutocorrects) {
      suppressedAutocorrects = normalizeSuppressedAutocorrects(changes.suppressedAutocorrects.newValue);
      rebuildSuppressedAutocorrectsCache();
      invalidateQueryCache();
    }
    if (changes.suggestionDismissals) {
      suggestionDismissals = normalizeSuggestionDismissals(changes.suggestionDismissals.newValue);
      rebuildSuggestionDismissalsCache();
      invalidateQueryCache();
    }
    if (changes.adaptiveAutocorrect || changes.protectSlang) {
      invalidateQueryCache();
    }
    if (changes.typingStats && !pendingSelfTypingStatsWrites) {
      if (saveTypingStatsTimer) {
        clearTimeout(saveTypingStatsTimer);
        saveTypingStatsTimer = null;
      }
      const nextVal = changes.typingStats.newValue;
      const isEmptyReset =
        !nextVal ||
        typeof nextVal !== 'object' ||
        Array.isArray(nextVal) ||
        Object.keys(nextVal).length === 0;
      typingStats = normalizeTypingStats(nextVal);
      rebuildPersonalKeyDiscounts(isEmptyReset ? { resetVersion: true } : undefined);
      invalidateQueryCache();
    }
    if (changes.usageMetrics && !pendingSelfUsageMetricsWrites) {
      if (saveUsageMetricsTimer) {
        clearTimeout(saveUsageMetricsTimer);
        saveUsageMetricsTimer = null;
      }
      const nextUsage = changes.usageMetrics.newValue;
      usageMetrics = normalizeUsageMetrics(nextUsage);
      if (!nextUsage || typeof nextUsage !== 'object' || Object.keys(nextUsage).length === 0) {
        recentAutocorrectMetricMap.clear();
      }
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

