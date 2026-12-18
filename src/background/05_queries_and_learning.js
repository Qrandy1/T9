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

const RU_FIX_SEL_NO_COMMA_PREV = new Set([
  'и', 'или', 'но', 'а', 'да', 'ну', 'ни', 'не', 'же', 'бы', 'ли',
  'что', 'чтобы', 'чтоб', 'если', 'хотя', 'хоть', 'когда', 'пока',
  'ведь', 'зато', 'однако', 'либо', 'то', 'вот', 'только', 'лишь',
  'в', 'во', 'на', 'с', 'со', 'к', 'ко', 'о', 'об', 'обо', 'у',
  'от', 'ото', 'до', 'из', 'изо', 'за', 'по', 'при', 'без', 'для',
  'над', 'под', 'про', 'через', 'перед', 'между', 'после'
]);
const RU_FIX_SEL_COMMA_BEFORE_SINGLE = new Set([
  'но', 'однако', 'зато', 'чтобы', 'чтоб', 'хотя', 'поскольку', 'причём', 'причем'
]);
const RU_FIX_SEL_COMMA_BEFORE_PAIR = new Set([
  'потому\tчто', 'так\tкак', 'несмотря\tна', 'как\tбудто'
]);

function fixSelectedText(index, rawText, opts = {}) {
  if (typeof rawText !== 'string' || !rawText || rawText.length > 4000) {
    return { fixedText: typeof rawText === 'string' ? rawText : '', changedCount: 0 };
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
      if (
        res.replacePrevWord &&
        prevTokenPartIdx >= 0 &&
        !prevTrail &&
        !lead &&
        i > 0 &&
        parts[i - 1] === ' '
      ) {
        if (res.prevReplacement) {
          const fixedPrev = applyCaseForSelection(res.prevReplacement, prevRawCore);
          if (fixedPrev !== prevRawCore) {
            const prevChunkNow = parts[prevTokenPartIdx];
            if (prevChunkNow === prevLead + prevRawCore) {
              parts[prevTokenPartIdx] = prevLead + fixedPrev;
            } else if (prevChunkNow.endsWith(prevRawCore)) {
              parts[prevTokenPartIdx] =
                prevChunkNow.slice(0, prevChunkNow.length - prevRawCore.length) + fixedPrev;
            }
            prevWord = fixedPrev.toLowerCase();
            prevRawCore = fixedPrev;
            changedCount += 1;
          }
        } else {
          const mergedWord = applyCaseForSelection(res.autocorrect, prevRawCore);
          parts[prevTokenPartIdx] = prevLead + mergedWord + trail;
          parts[i - 1] = '';
          parts[i] = '';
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
          parts[i] = lead + replaced + trail;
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

  // Безопасный проход умных русских запятых для выделенного абзаца (перед союзами «но», «однако», «чтобы», «потому что», «так как» и т.д.)
  const enableSmartCommas =
    opts.smartRussianCommas !== undefined
      ? Boolean(opts.smartRussianCommas)
      : bgSettings.smartRussianCommas !== false;
  if (enableSmartCommas && (!opts.aggressiveness || opts.aggressiveness !== 'soft')) {
    const tokIndices = [];
    for (let i = 0; i < parts.length; i += 2) {
      if (parts[i]) tokIndices.push(i);
    }
    for (let t = 1; t < tokIndices.length; t += 1) {
      const idxCurr = tokIndices[t];
      const idxPrev = tokIndices[t - 1];
      if (idxCurr - idxPrev !== 2 || parts[idxCurr - 1] !== ' ') continue;
      const prevStr = parts[idxPrev];
      const currStr = parts[idxCurr];
      if (!/[а-яёА-ЯЁ]$/.test(prevStr)) continue;
      const mPrev = prevStr.match(/([а-яёА-ЯЁ]+(?:-[а-яёА-ЯЁ]+)*)$/);
      const mCurr = currStr.match(/^([а-яёА-ЯЁ]+)([.,!?;:»")]*)$/);
      if (!mPrev || !mCurr) continue;
      const pLow = mPrev[1].toLowerCase();
      const cLow = mCurr[1].toLowerCase();
      if (RU_FIX_SEL_NO_COMMA_PREV.has(pLow)) continue;

      let needComma = RU_FIX_SEL_COMMA_BEFORE_SINGLE.has(cLow);
      if (!needComma && t + 1 < tokIndices.length) {
        const idxNext = tokIndices[t + 1];
        if (idxNext - idxCurr === 2 && parts[idxNext - 1] === ' ' && !mCurr[2]) {
          const mNext = parts[idxNext].match(/^([а-яёА-ЯЁ]+)/);
          if (mNext && RU_FIX_SEL_COMMA_BEFORE_PAIR.has(`${cLow}\t${mNext[1].toLowerCase()}`)) {
            needComma = true;
          }
        }
      }
      if (needComma) {
        parts[idxPrev] = `${prevStr},`;
        changedCount += 1;
      }
    }
  }

  return { fixedText: parts.join(''), changedCount };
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
  invalidateQueryCache();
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
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.set(storagePatch);
  }
  return { added: true, alreadyExisted: existed, word };
}

function recordSelectionBoost(rawWord) {
  if (!bgSettings.learningEnabled) return;
  const word = String(rawWord || '').trim().toLowerCase();
  if (!isLearnableWord(word, !bgSettings.ignoreWordsWithDigits) || isIgnoredWord(word)) return;

  const now = Date.now();
  const nextBoost = (Number(userBoosts[word]) || 0) + 1;
  userBoosts[word] = nextBoost;
  userBoostTimestamps[word] = now;
  updateUserBoostCacheEntry(word, nextBoost, now);
  schedulePersistBoosts();

  if (userDict[word]) {
    userDict[word].count = (Number(userDict[word].count) || 1) + 1;
    userDict[word].addedAt = now;
    rebuildUserDictCache();
    persistUserDictImmediate();
  }
  invalidateQueryCacheForWord(word);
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
  invalidateQueryCacheForPair(prev, next);
}

function recordTrigramTriple(rawPrev2, rawPrev1, rawNext) {
  if (!bgSettings.learningEnabled) return;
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
    return;
  }

  const pairKey = `${prev2}\t${prev1}`;
  const key = `${pairKey}\t${next}`;
  const now = Date.now();
  let rec = flatTrigrams.get(key);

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

  schedulePersistTrigrams();
  invalidateQueryCacheForPair(prev1, next);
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
    if (options.prev2Word) {
      recordTrigramTriple(options.prev2Word, rawPrevWord, word);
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

function queryNextWordSuggestions(rawPrevWord, requestedLimit, rawPrev2Word, rawTopicWords, rawSemanticRerank, extraCtx) {
  const startedAt = performance.now();
  const limit = Math.min(Math.max(Number(requestedLimit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const prev = String(rawPrevWord || '').trim().toLowerCase();
  const prev2 = String(rawPrev2Word || '').trim().toLowerCase();
  const prevPunct = extraCtx && extraCtx.prevPunct ? String(extraCtx.prevPunct).trim() : '';
  const prevClauseWord = extraCtx && extraCtx.prevClauseWord ? String(extraCtx.prevClauseWord).trim().toLowerCase() : '';
  const activeLangSet = searchIndex && searchIndex.activeLangSet ? searchIndex.activeLangSet : null;

  // Пост-запятный режим (", ") с разделением на 3 класса: приветствие, вводный оборот, придаточное (который/ая/ое/ые)
  if (!prev && prevPunct === ',') {
    const clauseLang = prevClauseWord ? detectWordLangIdForUserEntry(prevClauseWord) : '';
    const isEnClause = clauseLang === 'en' && (!activeLangSet || activeLangSet.has('en'));
    const isRuClause = !isEnClause && (!activeLangSet || activeLangSet.has('ru'));
    if (typeof ENGINE.getPostCommaNextSuggestions === 'function' && (isEnClause || isRuClause)) {
      const out = ENGINE.getPostCommaNextSuggestions(
        prevClauseWord,
        isEnClause ? 'en' : 'ru',
        ruMorph,
        limit,
        ignoredWordsSet
      );
      return {
        ok: true,
        suggestions: out,
        suggestionSources: out.map(() => (isRuClause ? 'morph' : 'ngram')),
        tookMs: performance.now() - startedAt
      };
    }
    return { ok: true, suggestions: [], tookMs: performance.now() - startedAt };
  }

  if (!prev || isIgnoredWord(prev)) {
    return { ok: true, suggestions: [], tookMs: performance.now() - startedAt };
  }
  const topicSet = new Set();
  if (Array.isArray(rawTopicWords)) {
    for (let i = 0; i < rawTopicWords.length; i += 1) {
      const tw = String(rawTopicWords[i] || '').trim().toLowerCase();
      if (tw && !isIgnoredWord(tw)) {
        topicSet.add(tw);
      }
    }
  }

  const candScores = new Map();
  const validLangCache = new Map();
  const nowMs = extraCtx && Number.isFinite(extraCtx.nowMs) ? extraCtx.nowMs : Date.now();
  const decayFn =
    typeof ENGINE.computeRecencyDecay === 'function'
      ? ENGINE.computeRecencyDecay
      : () => 1;

  function canSuggestNext(candidate, knownLangId) {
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
  }

  const wNextCombineSecondary = T9_WEIGHTS.NEXT_COMBINE_SECONDARY_WEIGHT;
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

  function addNextScore(candidate, baseScore, knownLangId) {
    if (!canSuggestNext(candidate, knownLangId) || !(baseScore > 0)) return;
    const prevScore = candScores.get(candidate) || 0;
    const combined =
      prevScore > 0
        ? Math.max(prevScore, baseScore) + Math.min(prevScore, baseScore) * wNextCombineSecondary
        : baseScore;
    candScores.set(candidate, combined);
  }

  const hasValidPrev2 = Boolean(prev2) && !isIgnoredWord(prev2);
  const normPrev = bgSettings.yoMode !== 'off' ? normalizeForSearch(prev) : prev;
  const normPrev2 = hasValidPrev2 && bgSettings.yoMode !== 'off' ? normalizeForSearch(prev2) : prev2;
  const nextPhrases =
    typeof ENGINE.getNextPhraseSuggestions === 'function'
      ? ENGINE.getNextPhraseSuggestions(
          hasValidPrev2 ? prev2 : '',
          prev,
          { yoMode: bgSettings.yoMode, hyphenSupport: bgSettings.hyphenSupport },
          getEngineContext(),
          activeLangSet
        )
      : { pairPhrases: [], prevPhrases: [] };

  // 1. Персональные триграммы (prev2 + prev1 -> next).
  const personalTriSet = new Set();
  const nextWordSourceMap = new Map();
  if (hasValidPrev2 && trigramsByPair.size > 0) {
    const triBucket = trigramsByPair.get(`${prev2}\t${prev}`);
    if (triBucket) {
      for (let i = 0; i < triBucket.length; i += 1) {
        const rec = triBucket[i];
        const recency = decayFn(rec.updatedAt, wNextRecencyHalfLife, wNextRecencyFloor, nowMs);
        const s = (wNextUserTriBase + Math.log2((rec.count || 1) + 1) * wNextUserTriLog2) * recency;
        addNextScore(rec.next, s);
        personalTriSet.add(rec.next);
      }
    }
  }

  // 1b. Устойчивые фразовые триграммы по 2 предыдущим словам (напр. "в связи " -> "с тем").
  if (hasValidPrev2 && nextPhrases.pairPhrases.length > 0) {
    for (let i = 0; i < nextPhrases.pairPhrases.length; i += 1) {
      addNextScore(nextPhrases.pairPhrases[i], Math.max(wNextPairPhraseFloor, wNextPairPhraseBase - i * wNextPairPhraseStep));
    }
  }

  // 1c. Стартовые разговорные триграммы (data/starter_trigrams.json).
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

  // 2. Корпусные триграммы (Tatoeba RU/EN) по окну из 2 слов.
  const corpusTriFreqMap = new Map();
  if (hasValidPrev2 && corpusTrigramsByPair.size > 0) {
    const pairKey = `${prev2}\t${prev}`;
    let cTri = corpusTrigramsByPair.get(pairKey);
    if ((!cTri || cTri.length === 0) && bgSettings.yoMode !== 'off' && corpusTrigramsByNorm.size > 0) {
      const normPairKey = `${normPrev2}\t${normPrev}`;
      cTri = corpusTrigramsByPair.get(normPairKey) || corpusTrigramsByNorm.get(normPairKey);
    }
    if (cTri) {
      for (let i = 0; i < cTri.length; i += 1) {
        const e = cTri[i];
        const freq = Number(e.freq) || 1;
        const s = wNextCorpusTriBase + Math.min(wNextCorpusTriCap, Math.log10(freq + 1) * wNextCorpusTriLog10);
        addNextScore(e.word, s, e.lang);
        if (canSuggestNext(e.word, e.lang)) {
          const prevF = corpusTriFreqMap.get(e.word) || 0;
          if (freq > prevF) corpusTriFreqMap.set(e.word, freq);
        }
      }
    }
  }

  // 3. Персональные биграммы пользователя (userBigrams) с затуханием и учетом повторов.
  const personalBiSet = new Set();
  const uBucket = bigramsByPrev.get(prev);
  if (uBucket) {
    for (let i = 0; i < uBucket.length; i += 1) {
      const rec = uBucket[i];
      const cnt = Number(rec.count) || 1;
      const recency = decayFn(rec.updatedAt, wNextRecencyHalfLife, wNextRecencyFloor, nowMs);
      const s = ((cnt >= 2 ? wNextUserBiRepeatBase : wNextUserBiSingleBase) + Math.log2(cnt + 1) * wNextUserBiLog2) * recency;
      addNextScore(rec.next, s);
      if (cnt >= 2 && recency >= wNextUserBiStrongRecency) {
        personalBiSet.add(rec.next);
      }
    }
  }

  // 3b. Устойчивые фразовые продолжения после 1-го слова (напр. "доброго " -> "времени суток").
  if (nextPhrases.prevPhrases.length > 0) {
    for (let i = 0; i < nextPhrases.prevPhrases.length; i += 1) {
      addNextScore(nextPhrases.prevPhrases[i], Math.max(wNextPrevPhraseFloor, wNextPrevPhraseBase - i * wNextPrevPhraseStep));
    }
  }

  // 4. Встроенная стартовая база частых разговорных пар из data/bigrams.json.
  const starterSet = new Set();
  if (starterBigramsByPrev.size > 0) {
    let starter = starterBigramsByPrev.get(prev);
    if ((!starter || starter.length === 0) && bgSettings.yoMode !== 'off') {
      starter = starterBigramsByPrev.get(normPrev) || starterBigramsByNorm.get(normPrev);
    }
    if (starter) {
      for (let i = 0; i < starter.length; i += 1) {
        addNextScore(starter[i], Math.max(wNextStarterBiFloor, wNextStarterBiBase - i * wNextStarterBiStep));
        starterSet.add(starter[i]);
      }
    }
  }

  // 5. Корпусные статистические биграммы (data/ngrams.txt.gz).
  let corpusBiTop1Word = '';
  let corpusBiTop1Freq = 0;
  let corpusBiTop2Freq = 0;
  let corpusBiTotalFreq = 0;
  if (corpusBigramsByPrev.size > 0) {
    let cBi = corpusBigramsByPrev.get(prev);
    if ((!cBi || cBi.length === 0) && bgSettings.yoMode !== 'off' && corpusBigramsByNorm.size > 0) {
      cBi = corpusBigramsByPrev.get(normPrev) || corpusBigramsByNorm.get(normPrev);
    }
    if (cBi) {
      for (let i = 0; i < cBi.length; i += 1) {
        const e = cBi[i];
        const f = Number(e.freq) || 1;
        if (canSuggestNext(e.word, e.lang)) {
          corpusBiTotalFreq += f;
          if (f > corpusBiTop1Freq) {
            corpusBiTop2Freq = corpusBiTop1Freq;
            corpusBiTop1Freq = f;
            corpusBiTop1Word = e.word;
          } else if (f > corpusBiTop2Freq) {
            corpusBiTop2Freq = f;
          }
        }
        const s = wNextCorpusBiBase + Math.min(wNextCorpusBiCap, Math.log10(f + 1) * wNextCorpusBiLog10);
        if (starterSet.has(e.word)) {
          const cur = candScores.get(e.word) || 0;
          if (canSuggestNext(e.word, e.lang)) {
            candScores.set(e.word, Math.max(cur, s) + Math.min(cur, s) * wNextCorpusBiStarterBlend);
          }
        } else {
          addNextScore(e.word, s, e.lang);
        }
      }
    }
  }

  const hasTopic = topicSet.size > 0;
  const ruGrammarFn =
    typeof ENGINE.getRuGrammarCaseMultiplier === 'function' ? ENGINE.getRuGrammarCaseMultiplier : null;
  const enGrammarFn =
    typeof ENGINE.getEnGrammarMultiplier === 'function' ? ENGINE.getEnGrammarMultiplier : null;
  const effectivePrev2 = hasValidPrev2 ? prev2 : '';
  const prevLangId = detectWordLangIdForUserEntry(prev);
  const ruTargetSlot =
    prevLangId === 'ru' && ruMorph && typeof ENGINE.inferRuTargetSlot === 'function'
      ? ENGINE.inferRuTargetSlot(effectivePrev2, prev, ruMorph, extraCtx || null)
      : null;

  function getRuNextGrammarMult(cand) {
    if (ruTargetSlot && ruMorph && typeof ENGINE.scoreRuSlotAgreement === 'function') {
      const m = ENGINE.scoreRuSlotAgreement(cand, ruTargetSlot, ruMorph);
      if (m !== 1) return m;
    }
    return ruGrammarFn ? ruGrammarFn(effectivePrev2, prev, cand) : 1;
  }

  let distinctTopicCount = 0;
  if (topicSet.size > 0) {
    for (const tw of topicSet) {
      if (tw !== prev) {
        distinctTopicCount += 1;
      }
    }
  }
  const hasDistinctTopicWord = distinctTopicCount > 0;
  const hasBroaderContext = Boolean(effectivePrev2) || distinctTopicCount >= 3;
  const semanticEnabled =
    rawSemanticRerank !== undefined ? rawSemanticRerank !== false : bgSettings.semanticRerank !== false;
  const semanticCtxVec =
    semanticEnabled &&
    hasBroaderContext &&
    semanticEmbeddings &&
    (prevLangId === 'ru' || prevLangId === 'en') &&
    typeof ENGINE.buildSemanticContextVector === 'function' &&
    typeof ENGINE.computeSemanticBoost === 'function'
      ? ENGINE.buildSemanticContextVector(
          rawTopicWords,
          effectivePrev2,
          prev,
          semanticEmbeddings,
          prevLangId,
          prevLangId === 'ru' ? ruMorph : null
        )
      : null;

  // 5b. Skip-bigram подтверждение (prev2 -> cand), когда prev — модификатор (verb + adj/det/noun_modifier -> noun).
  const skipPrev2Set = new Set();
  const isSkipModifierPrev =
    hasValidPrev2 &&
    ((prevLangId === 'en' && EN_NEXT_SKIP_MODIFIERS.has(prev)) ||
      (prevLangId === 'ru' &&
        ruTargetSlot &&
        (ruTargetSlot.prevIsAdj || ruTargetSlot.source === 'det' || ruTargetSlot.source === 'intersect')));
  if (isSkipModifierPrev) {
    const addSkipWord = (w) => {
      if (!w || w.length < 3 || EN_SKIP_IGNORE_TARGETS.has(w)) return;
      skipPrev2Set.add(w);
    };
    const p2UserBi = bigramsByPrev.get(prev2);
    if (p2UserBi) {
      for (let i = 0; i < p2UserBi.length; i += 1) addSkipWord(p2UserBi[i].next);
    }
    const p2StarterBi =
      starterBigramsByPrev.get(prev2) ||
      (bgSettings.yoMode !== 'off' ? starterBigramsByNorm.get(normPrev2) : null);
    if (p2StarterBi) {
      for (let i = 0; i < p2StarterBi.length; i += 1) addSkipWord(p2StarterBi[i]);
    }
    const p2CorpusBi =
      corpusBigramsByPrev.get(prev2) ||
      (bgSettings.yoMode !== 'off' ? corpusBigramsByNorm.get(normPrev2) : null);
    if (p2CorpusBi) {
      for (let i = 0; i < p2CorpusBi.length; i += 1) addSkipWord(p2CorpusBi[i].word);
    }
  }

  // 6. Семантическая подкачка тематически релевантных слов при широком контексте и открытой позиции.
  const injectedSet = new Set();
  const semMultCache = new Map();
  let minAttestedSemFinal = Infinity;
  let bestAttestedSemMult = 1;
  const wSemCosMin = T9_WEIGHTS.NEXT_SEM_COS_MIN;
  const wSemCosKnee = T9_WEIGHTS.NEXT_SEM_COS_KNEE;
  const wSemMidGain = T9_WEIGHTS.NEXT_SEM_MID_GAIN;
  const wSemMidSpan = T9_WEIGHTS.NEXT_SEM_MID_SPAN;
  const wSemHighBase = T9_WEIGHTS.NEXT_SEM_HIGH_BASE;
  const wSemHighSlope = T9_WEIGHTS.NEXT_SEM_HIGH_SLOPE;
  const wRuGramInjectMin = T9_WEIGHTS.NEXT_RU_GRAMMAR_INJECT_MIN;
  const wEnGramInjectMin = T9_WEIGHTS.NEXT_EN_GRAMMAR_INJECT_MIN;

  const computeNextSemMult = (word) => {
    let cosSim = 0;
    if (typeof ENGINE.computeSemanticCosSim === 'function') {
      cosSim = ENGINE.computeSemanticCosSim(
        semanticCtxVec,
        word,
        semanticEmbeddings,
        prevLangId,
        prevLangId === 'ru' ? ruMorph : null
      );
      if (!(cosSim > wSemCosMin)) return 1;
      if (cosSim <= wSemCosKnee) return 1 + wSemMidGain * ((cosSim - wSemCosMin) / wSemMidSpan);
      return wSemHighBase + (cosSim - wSemCosKnee) * wSemHighSlope;
    }
    return ENGINE.computeSemanticBoost(
      semanticCtxVec,
      word,
      semanticEmbeddings,
      prevLangId,
      prevLangId === 'ru' ? ruMorph : null
    );
  };
  const isPrev2RuVerb = Boolean(
    prevLangId === 'ru' &&
      effectivePrev2 &&
      ruMorph &&
      typeof ENGINE.lookupRuVerb === 'function' &&
      ENGINE.lookupRuVerb(normPrev2, ruMorph)
  );
  const hasDominantPhraseOrPersonalTri =
    personalTriSet.size > 0 || (hasValidPrev2 && nextPhrases.pairPhrases.length > 0);
  const isOpenSemanticPrev =
    !hasDominantPhraseOrPersonalTri &&
    ((prevLangId === 'ru' &&
      (SEMANTIC_NEXT_OPEN_PREV_RU.has(prev) ||
        SEMANTIC_NEXT_OPEN_PREV_RU.has(normPrev) ||
        (ruTargetSlot &&
          (ruTargetSlot.source === 'adj' ||
            ruTargetSlot.source === 'det' ||
            ruTargetSlot.source === 'intersect' ||
            ruTargetSlot.source === 'num' ||
            (ruTargetSlot.source === 'prep' && isPrev2RuVerb) ||
            (ruTargetSlot.caseMask !== 0 && !ruTargetSlot.isInfinitive))))) ||
      (prevLangId === 'en' && SEMANTIC_NEXT_OPEN_PREV_EN.has(prev)));

  // Подкачка прямых skip-биграмм от управляющего глагола prev2, когда prev — модификатор (напр. "book new" -> "hotel"/"flight")
  if (
    isSkipModifierPrev &&
    skipPrev2Set.size > 0 &&
    semanticCtxVec &&
    hasDistinctTopicWord &&
    prevLangId === 'en' &&
    isOpenSemanticPrev
  ) {
    const wSkipEnGramMin = T9_WEIGHTS.NEXT_SKIP_EN_GRAMMAR_MIN;
    const wSkipEnSemMin = T9_WEIGHTS.NEXT_SKIP_EN_SEM_MIN;
    const wSkipEnScoreBase = T9_WEIGHTS.NEXT_SKIP_EN_SCORE_BASE;
    const wSkipEnScoreSlope = T9_WEIGHTS.NEXT_SKIP_EN_SCORE_SLOPE;
    const wSkipEnScoreCap = T9_WEIGHTS.NEXT_SKIP_EN_SCORE_CAP;
    for (const sw of skipPrev2Set) {
      if (candScores.has(sw) || !canSuggestNext(sw, 'en')) continue;
      if (enGrammarFn && enGrammarFn(effectivePrev2, prev, sw) < wSkipEnGramMin) continue;
      const sm = computeNextSemMult(sw);
      if (sm >= wSkipEnSemMin) {
        addNextScore(sw, Math.round(wSkipEnScoreBase + Math.min(wSkipEnScoreCap, (sm - wSkipEnSemMin) * wSkipEnScoreSlope)), 'en');
        semMultCache.set(sw, sm);
      }
    }
  }

  if (
    semanticCtxVec &&
    hasDistinctTopicWord &&
    isOpenSemanticPrev &&
    typeof ENGINE.findSemanticNextWordCandidates === 'function'
  ) {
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
      if (prevLangId === 'ru' && getRuNextGrammarMult(cand) < wRuGramInjectMin) {
        continue;
      }
      if (prevLangId === 'en' && enGrammarFn && enGrammarFn(effectivePrev2, prev, cand) < wEnGramInjectMin) {
        continue;
      }
      const sm = computeNextSemMult(cand);
      semMultCache.set(cand, sm);
      if (sm >= attestedHitMin) {
        attestedSemHits += 1;
      }
      if (sm >= wSemAttestedTrackMin) {
        if (sm > bestAttestedSemMult) {
          bestAttestedSemMult = sm;
        }
        const estFinal = (candScores.get(cand) || 0) * sm;
        if (estFinal > 0 && estFinal < minAttestedSemFinal) {
          minAttestedSemFinal = estFinal;
        }
      }
    }
    const maxInject =
      attestedSemHits >= 3
        ? (effectivePrev2 ? 1 : 0)
        : attestedSemHits === 2
          ? (effectivePrev2 ? 2 : 1)
          : 3;
    if (maxInject > 0) {
      const excludeSet = new Set([prev]);
      const excludeLemmaSet = new Set();
      const addExclude = (w) => {
        if (!w) return;
        excludeSet.add(w);
        const folded = w.indexOf('ё') !== -1 ? w.replace(/ё/g, 'е') : w;
        if (prevLangId === 'ru' && folded !== w) {
          excludeSet.add(folded);
        }
        if (prevLangId === 'ru' && ruMorph && typeof ENGINE.analyzeRuNominalWord === 'function') {
          const an = ENGINE.analyzeRuNominalWord(w, folded, ruMorph);
          if (an) {
            for (let j = 0; j < an.length; j += 1) {
              if (an[j].pos === 'noun' && an[j].lemmaIdx >= 0) {
                excludeLemmaSet.add(ruMorph.nounLemmas[an[j].lemmaIdx]);
              }
            }
          }
        }
      };
      addExclude(normPrev);
      if (effectivePrev2) {
        addExclude(effectivePrev2);
        addExclude(normPrev2);
      }
      for (const tw of topicSet) {
        addExclude(tw);
      }

      const semNextLimit =
        prevLangId === 'ru' && ruTargetSlot
          ? T9_WEIGHTS.NEXT_SEM_LIMIT_RU_SLOT
          : T9_WEIGHTS.NEXT_SEM_LIMIT_DEFAULT;
      const semNextScan =
        prevLangId === 'ru' &&
        ruTargetSlot &&
        (ruTargetSlot.source === 'intersect' ||
          (ruTargetSlot.source === 'prep' && isPrev2RuVerb))
          ? T9_WEIGHTS.NEXT_SEM_SCAN_RU_DEEP
          : T9_WEIGHTS.NEXT_SEM_SCAN_DEFAULT;
      let semNextCands = ENGINE.findSemanticNextWordCandidates(
        semanticCtxVec,
        semanticEmbeddings,
        prevLangId,
        semNextLimit,
        excludeSet,
        semNextScan
      );
      if (prevLangId === 'en' && semNextCands.length > 1) {
        const wSemEnFreqPrior = T9_WEIGHTS.NEXT_SEM_EN_FREQ_PRIOR;
        semNextCands.sort((a, b) => {
          const scoreA = a.cosSim + (a.rowIdx !== undefined ? (1 - a.rowIdx / semNextScan) * wSemEnFreqPrior : 0);
          const scoreB = b.cosSim + (b.rowIdx !== undefined ? (1 - b.rowIdx / semNextScan) * wSemEnFreqPrior : 0);
          return scoreB - scoreA;
        });
      }
      const engineCtxForInflect = prevLangId === 'ru' && ruTargetSlot ? getEngineContext() : null;
      const inflectOpts = { yoMode: bgSettings.yoMode, hyphenSupport: bgSettings.hyphenSupport, allowInflectedInput: true };
      const lemmaSemBoost = (cosSim) => {
        if (!(cosSim > wSemCosMin)) return 1;
        if (cosSim <= wSemCosKnee) return 1 + wSemMidGain * ((cosSim - wSemCosMin) / wSemMidSpan);
        return wSemHighBase + (cosSim - wSemCosKnee) * wSemHighSlope;
      };
      const blockRuVerbInject =
        prevLangId === 'ru' &&
        (RU_NEXT_VERB_BLOCK_PREV.has(prev) ||
          RU_NEXT_VERB_BLOCK_PREV.has(normPrev) ||
          (ruTargetSlot && ruTargetSlot.caseMask !== 0 && !ruTargetSlot.isInfinitive));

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
        for (let i = 0; i < list.length && injectedSet.size < maxInject; i += 1) {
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
                  if (excludeLemmaSet.has(candLemma)) {
                    skipByLemma = true;
                  }
                  break;
                }
              }
            }
          }
          if (skipByLemma) continue;

          if (
            prevLangId === 'ru' &&
            ruTargetSlot &&
            ruMorph &&
            ruTargetSlot.readings &&
            ruTargetSlot.readings.length > 0 &&
            typeof ENGINE.inflectRuToSlot === 'function'
          ) {
            const inflected = ENGINE.inflectRuToSlot(
              w,
              ruTargetSlot,
              ruMorph,
              searchIndex,
              FOLD_CFG,
              inflectOpts,
              engineCtxForInflect
            );
            if (inflected.length > 0) {
              const targetForm = inflected[0];
              if (
                targetForm &&
                !candScores.has(targetForm) &&
                canSuggestNext(targetForm, 'ru') &&
                getRuNextGrammarMult(targetForm) >= wRuGramInjectMin
              ) {
                const isStrongSlotBypass =
                  ruTargetSlot &&
                  (ruTargetSlot.source === 'num' ||
                    ruTargetSlot.source === 'intersect' ||
                    ruTargetSlot.source === 'prep' ||
                    ruTargetSlot.source === 'verb');
                const baseScore = isStrongSlotBypass
                  ? Math.round(wInjStrongBase + Math.min(wInjStrongCap, (sc.cosSim - wInjCosOffset) * wInjStrongSlope))
                  : Math.round(wInjSoftBase + Math.min(wInjSoftCap, (sc.cosSim - wInjCosOffset) * wInjSoftSlope));
                addNextScore(targetForm, baseScore, 'ru');
                if (candScores.has(targetForm)) {
                  injectedSet.add(targetForm);
                  const formBoost = computeNextSemMult(targetForm);
                  semMultCache.set(targetForm, Math.max(formBoost, lemmaSemBoost(sc.cosSim)));
                  if (candLemma) {
                    excludeLemmaSet.add(candLemma);
                  }
                }
              }
              continue;
            }
          }

          if (candScores.has(w) || !canSuggestNext(w, prevLangId)) continue;
          if (prevLangId === 'ru') {
            if (getRuNextGrammarMult(w) < wRuGramInjectMin) continue;
            if (blockRuVerbInject && RU_NEXT_VERB_END_RE.test(w)) {
              continue;
            }
          } else if (prevLangId === 'en') {
            if (enGrammarFn && enGrammarFn(effectivePrev2, prev, w) < wEnGramInjectMin) continue;
          }
          const isOpenRuLoc = prevLangId === 'ru' && !ruTargetSlot && sc.cosSim >= wInjOpenRuCos;
          const baseScore = isOpenRuLoc
            ? Math.round(wInjOpenRuBase + Math.min(wInjOpenRuCap, (sc.cosSim - wInjCosOffset) * wInjOpenRuSlope))
            : Math.round(wInjPlainBase + Math.min(wInjPlainCap, (sc.cosSim - wInjCosOffset) * wInjPlainSlope));
          addNextScore(w, baseScore, prevLangId);
          if (candScores.has(w)) {
            injectedSet.add(w);
            semMultCache.set(w, lemmaSemBoost(sc.cosSim));
            if (candLemma) {
              excludeLemmaSet.add(candLemma);
            }
          }
        }
      };

      tryInjectFromList(semNextCands);
      if (
        injectedSet.size === 0 &&
        prevLangId === 'ru' &&
        ruTargetSlot &&
        (ruTargetSlot.source === 'intersect' || ruTargetSlot.source === 'adj' || ruTargetSlot.source === 'prep')
      ) {
        semNextCands = ENGINE.findSemanticNextWordCandidates(
          semanticCtxVec,
          semanticEmbeddings,
          prevLangId,
          semNextLimit,
          excludeSet,
          T9_WEIGHTS.NEXT_SEM_SCAN_RU_RETRY
        );
        tryInjectFromList(semNextCands);
      }
    }
  }

  if (candScores.size === 0) {
    return { ok: true, suggestions: [], tookMs: performance.now() - startedAt };
  }

  // PMI/концентрационная защита грамматических связок (needs -> to, did -> you, до -> конца, напиши -> мне, спасибо -> за/большое)
  const corpusTop1Share = corpusBiTotalFreq > 0 ? corpusBiTop1Freq / corpusBiTotalFreq : 0;
  const corpusTop1Ratio = corpusBiTop1Freq / Math.max(1, corpusBiTop2Freq);
  const hasPeakedBi =
    corpusBiTop1Freq >= T9_WEIGHTS.NEXT_GLUE_MIN_TOP1_FREQ &&
    (corpusTop1Ratio >= T9_WEIGHTS.NEXT_GLUE_MIN_RATIO || corpusTop1Share >= T9_WEIGHTS.NEXT_GLUE_MIN_SHARE);
  const isGlueTop1 =
    Boolean(corpusBiTop1Word) &&
    hasPeakedBi &&
    (!isOpenSemanticPrev ||
      prev === 'needs' ||
      prev === 'need' ||
      prev === 'schedule' ||
      prev === 'до' ||
      prev === 'по' ||
      prev === 'напиши' ||
      prev === 'спасибо' ||
      corpusBiTop1Word === 'to' ||
      corpusBiTop1Word === 'a' ||
      corpusBiTop1Word === 'the' ||
      corpusBiTop1Word === 'you' ||
      corpusBiTop1Word === 'have' ||
      corpusBiTop1Word === 'конца' ||
      corpusBiTop1Word === 'поводу' ||
      corpusBiTop1Word === 'мне' ||
      corpusBiTop1Word === 'за' ||
      corpusBiTop1Word === 'прийти');
  const isProtectedGluePrev =
    isGlueTop1 ||
    (!isOpenSemanticPrev && (starterSet.size > 0 || corpusTriFreqMap.size > 0));

  const ranked = [];
  const wNextTopicNoSemMult = T9_WEIGHTS.NEXT_TOPIC_NO_SEM_MULT;
  const wNextSkipPrev2Mult = T9_WEIGHTS.NEXT_SKIP_PREV2_MULT;
  const wNextRuGramW = ruTargetSlot && ruTargetSlot.strength === 'strong' ? T9_WEIGHTS.NEXT_RU_GRAMMAR_STRONG_W : T9_WEIGHTS.NEXT_RU_GRAMMAR_NORMAL_W;
  const wNextRuGramNegFloor = T9_WEIGHTS.NEXT_RU_GRAMMAR_NEG_FLOOR;
  const wNextEnGramPosW = T9_WEIGHTS.NEXT_EN_GRAMMAR_POS_W;
  const wNextEnGramNegFloor = T9_WEIGHTS.NEXT_EN_GRAMMAR_NEG_FLOOR;
  const wNextSemPersTriDamp = T9_WEIGHTS.NEXT_SEM_PERSONAL_TRI_DAMP;
  const wNextSemGlueDamp = T9_WEIGHTS.NEXT_SEM_GLUE_DAMP;
  const wNextSemCorpusTriBaseW = T9_WEIGHTS.NEXT_SEM_CORPUS_TRI_BASE_W;
  const wNextSemCorpusTriDec = T9_WEIGHTS.NEXT_SEM_CORPUS_TRI_LOG10_DEC;
  const wNextSemCorpusTriMinW = T9_WEIGHTS.NEXT_SEM_CORPUS_TRI_MIN_W;
  const wNextSemInjCmpCap = T9_WEIGHTS.NEXT_SEM_INJECT_CMP_CAP;
  const wNextSemOvSlotMin = T9_WEIGHTS.NEXT_SEM_OVERRIDE_SLOT_MIN;
  const wNextSemOvSlotMargin = T9_WEIGHTS.NEXT_SEM_OVERRIDE_SLOT_MARGIN;
  const wNextSemOvVerbMin = T9_WEIGHTS.NEXT_SEM_OVERRIDE_VERB_MIN;
  const wNextSemOvVerbMargin = T9_WEIGHTS.NEXT_SEM_OVERRIDE_VERB_MARGIN;
  const wNextSemInjCapMargin = T9_WEIGHTS.NEXT_SEM_INJECT_CAP_MARGIN;
  const wNextSemInjCapRatio = T9_WEIGHTS.NEXT_SEM_INJECT_CAP_RATIO;
  const wNextPhraseSemPersDamp = T9_WEIGHTS.NEXT_PHRASE_SEM_PERSONAL_DAMP;
  const wNextPhraseSemPlainDamp = T9_WEIGHTS.NEXT_PHRASE_SEM_PLAIN_DAMP;

  for (const [cand, rawScore] of candScores.entries()) {
    let score = rawScore;
    if (hasTopic && topicSet.has(cand) && !NEXT_TOPIC_STOPWORDS.has(cand) && !injectedSet.has(cand) && !semanticCtxVec) {
      score *= wNextTopicNoSemMult;
    }
    if (skipPrev2Set.size > 0 && skipPrev2Set.has(cand)) {
      score *= wNextSkipPrev2Mult;
    }
    if (cand.indexOf(' ') === -1) {
      if (prevLangId === 'ru' || ruGrammarFn) {
        const gMult = getRuNextGrammarMult(cand);
        if (gMult !== 1) {
          if (gMult > 1) {
            score *= 1 + (gMult - 1) * wNextRuGramW;
          } else if (!personalTriSet.has(cand)) {
            score *= Math.max(wNextRuGramNegFloor, gMult);
          }
        }
      }
      if (enGrammarFn) {
        const enG = enGrammarFn(effectivePrev2, prev, cand);
        if (enG !== 1) {
          score *= enG > 1 ? 1 + (enG - 1) * wNextEnGramPosW : Math.max(wNextEnGramNegFloor, enG);
        }
      }
    }
    if (semanticCtxVec) {
      if (cand.indexOf(' ') === -1) {
        let semMult = semMultCache.get(cand);
        if (semMult === undefined) {
          semMult = computeNextSemMult(cand);
        }
        if (semMult > 1) {
          if (personalTriSet.has(cand)) {
            score *= 1 + (semMult - 1) * wNextSemPersTriDamp;
          } else if (isProtectedGluePrev && cand !== corpusBiTop1Word) {
            score *= 1 + (semMult - 1) * wNextSemGlueDamp;
          } else {
            const triFreq = corpusTriFreqMap.get(cand) || 0;
            if (triFreq > 0) {
              const triSemW = Math.max(wNextSemCorpusTriMinW, wNextSemCorpusTriBaseW - Math.log10(triFreq + 1) * wNextSemCorpusTriDec);
              score *= 1 + (semMult - 1) * triSemW;
            } else {
              score *= semMult;
            }
          }
        }
        const semMultCapCmp = Math.min(wNextSemInjCmpCap, semMult);
        const bestAttCapCmp = Math.min(wNextSemInjCmpCap, bestAttestedSemMult);
        const allowStrongSlotOverride =
          (ruTargetSlot &&
            (ruTargetSlot.source === 'num' || ruTargetSlot.source === 'intersect' || ruTargetSlot.source === 'prep') &&
            semMultCapCmp >= wNextSemOvSlotMin &&
            semMultCapCmp > bestAttCapCmp + wNextSemOvSlotMargin) ||
          ((!ruTargetSlot || ruTargetSlot.source === 'verb') &&
            semMultCapCmp >= wNextSemOvVerbMin &&
            semMultCapCmp > bestAttCapCmp + wNextSemOvVerbMargin);
        if (
          injectedSet.has(cand) &&
          Number.isFinite(minAttestedSemFinal) &&
          semMultCapCmp < bestAttCapCmp + wNextSemInjCapMargin &&
          !allowStrongSlotOverride
        ) {
          const injectedCap = Math.floor(minAttestedSemFinal * wNextSemInjCapRatio);
          if (score > injectedCap) {
            score = injectedCap;
          }
        }
      } else if (typeof ENGINE.computePhraseSemanticBoost === 'function') {
        const pMult = ENGINE.computePhraseSemanticBoost(semanticCtxVec, cand, semanticEmbeddings, prevLangId);
        if (pMult > 1) {
          score *= personalTriSet.has(cand)
            ? 1 + (pMult - 1) * wNextPhraseSemPersDamp
            : 1 + (pMult - 1) * wNextPhraseSemPlainDamp;
        }
      }
    }
    ranked.push([cand, score]);
  }

  ranked.sort((a, b) => b[1] - a[1]);

  // Встроенный локальный нейрореранкер следующего слова (читает порядок последних 6–8 слов)
  const rawNeuralRerank =
    extraCtx && extraCtx.neuralRerank !== undefined ? extraCtx.neuralRerank : undefined;
  const neuralEnabled =
    rawNeuralRerank !== undefined
      ? rawNeuralRerank !== false
      : rawSemanticRerank === false
        ? false
        : bgSettings.neuralRerank !== false;
  if (
    neuralEnabled &&
    neuralLm &&
    ranked.length >= 2 &&
    (prevLangId === 'ru' || prevLangId === 'en') &&
    typeof ENGINE.computeNeuralContextQuery === 'function' &&
    typeof ENGINE.scoreNeuralCandidates === 'function'
  ) {
    let leftWords = null;
    if (extraCtx && Array.isArray(extraCtx.leftContext) && extraCtx.leftContext.length > 0) {
      leftWords = extraCtx.leftContext;
    } else {
      const assembled = [];
      const p4 = extraCtx && extraCtx.prev4Word ? String(extraCtx.prev4Word).trim().toLowerCase() : '';
      const p3 = extraCtx && extraCtx.prev3Word ? String(extraCtx.prev3Word).trim().toLowerCase() : '';
      if (p4) assembled.push(p4);
      if (p3) assembled.push(p3);
      if (effectivePrev2) assembled.push(effectivePrev2);
      if (prev) assembled.push(prev);
      leftWords = assembled;
    }
    const isSingleWordNoTopic = leftWords.length <= 1 && !hasDistinctTopicWord && prevPunct !== ',';
    const neuralRuMorph = prevLangId === 'ru' ? ruMorph : null;
    const ctxIds = isSingleWordNoTopic
      ? null
      : ENGINE.buildNeuralContextIds(
          neuralLm,
          leftWords,
          prevPunct,
          prevClauseWord,
          Boolean(extraCtx && extraCtx.isBOS),
          prevLangId,
          neuralRuMorph
        );
    if (ctxIds) {
      const qVec = ENGINE.computeNeuralContextQuery(
        neuralLm,
        ctxIds,
        rawTopicWords,
        prevLangId,
        neuralRuMorph
      );
      if (qVec) {
        const isSingleWordCtx = leftWords.length <= 1;
        const isRichSeqCtx = leftWords.length >= 3;
        const neuralInjectedSet = new Set();
        const neuralBoostedSet = new Set();

        // Нейро-подкачка следующего слова при многословном контексте (2+ слова), без двойного буста:
        // - при 3+ словах в предложении подкачиваем топ-4 кандидата нейросети (IT/деловые/разговорные слова вне Tatoeba)
        // - при 2 словах + теме подкачиваем только семантически подтверждённые слова (напр. "book new" -> "flight")
        if (
          !isSingleWordCtx &&
          !hasDominantPhraseOrPersonalTri &&
          !isProtectedGluePrev &&
          typeof ENGINE.findNeuralNextWordCandidates === 'function'
        ) {
          const nExcl = new Set([prev, normPrev]);
          if (effectivePrev2) {
            nExcl.add(effectivePrev2);
            nExcl.add(normPrev2);
          }
          const nNextCands = ENGINE.findNeuralNextWordCandidates(
            neuralLm,
            qVec,
            prevLangId,
            T9_WEIGHTS.NEXT_NEURAL_INJECT_CAND_LIMIT,
            T9_WEIGHTS.NEXT_NEURAL_INJECT_VOCAB_SCAN,
            nExcl
          );
          if (nNextCands.length > 0) {
            const topLogit = nNextCands[0].logit;
            const existingTop = ranked.length > 0 ? ranked[0][1] : T9_WEIGHTS.NEXT_NEURAL_INJECT_FALLBACK_TOP;
            const existingRef = ranked.length >= 3 ? ranked[2][1] : existingTop * T9_WEIGHTS.NEXT_NEURAL_INJECT_REF_FALLBACK;
            const existingMap = new Set();
            for (let i = 0; i < ranked.length; i += 1) existingMap.add(ranked[i][0]);
            let addedNeural = 0;
            const maxAdd = isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_INJECT_MAX_RICH : T9_WEIGHTS.NEXT_NEURAL_INJECT_MAX_SHORT;
            const wNnTopicSemMin = T9_WEIGHTS.NEXT_NEURAL_INJECT_TOPIC_SEM_MIN;
            const wNnFloor = isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_INJECT_RICH_FLOOR : T9_WEIGHTS.NEXT_NEURAL_INJECT_SHORT_FLOOR;
            const wNnRefMult = isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_INJECT_RICH_REF_MULT : T9_WEIGHTS.NEXT_NEURAL_INJECT_SHORT_REF_MULT;
            const wNnDropCap = isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_INJECT_RICH_DROP_CAP : T9_WEIGHTS.NEXT_NEURAL_INJECT_SHORT_DROP_CAP;
            const wNnDropSlope = T9_WEIGHTS.NEXT_NEURAL_INJECT_DROP_SLOPE;
            const wNnSemBlend = T9_WEIGHTS.NEXT_NEURAL_INJECT_SEM_BLEND;
            const injectCap = existingTop * (isRichSeqCtx ? T9_WEIGHTS.NEXT_NEURAL_INJECT_CAP_RICH : T9_WEIGHTS.NEXT_NEURAL_INJECT_CAP_SHORT);
            for (let i = 0; i < nNextCands.length && addedNeural < maxAdd; i += 1) {
              const nw = nNextCands[i].word;
              if (!nw || existingMap.has(nw) || !canSuggestNext(nw, prevLangId)) continue;
              if (prevLangId === 'ru' && getRuNextGrammarMult(nw) < wRuGramInjectMin) continue;
              if (prevLangId === 'en' && enGrammarFn && enGrammarFn(effectivePrev2, prev, nw) < wEnGramInjectMin) continue;

              const sm = semanticCtxVec ? computeNextSemMult(nw) : 1;
              if (!isRichSeqCtx && hasDistinctTopicWord && sm < wNnTopicSemMin) {
                continue;
              }
              const relDrop = Math.max(0, topLogit - nNextCands[i].logit);
              // Задаём базовый вес ниже топа (без двойного буста на следующем шаге!)
              let baseInject = Math.max(wNnFloor, existingRef * (wNnRefMult - Math.min(wNnDropCap, relDrop * wNnDropSlope)));
              if (sm > 1) {
                baseInject *= 1 + (sm - 1) * wNnSemBlend;
              }
              if (baseInject > injectCap) {
                baseInject = injectCap;
              }
              ranked.push([nw, baseInject]);
              existingMap.add(nw);
              neuralInjectedSet.add(nw);
              addedNeural += 1;
            }
            if (addedNeural > 0) {
              ranked.sort((a, b) => b[1] - a[1]);
            }
          }
        }

        const rerankK = Math.min(T9_WEIGHTS.NEXT_NEURAL_RERANK_K, ranked.length);
        const candWords = new Array(rerankK);
        for (let i = 0; i < rerankK; i += 1) {
          candWords[i] = ranked[i][0];
        }
        const logits = ENGINE.scoreNeuralCandidates(
          neuralLm,
          qVec,
          candWords,
          prevLangId,
          neuralRuMorph,
          T9_WEIGHTS.NEXT_NEURAL_TEMPERATURE
        );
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
          topCand0 &&
          (topCand0.indexOf(' ') !== -1 || personalTriSet.has(topCand0) || personalBiSet.has(topCand0))
            ? topScore0 * T9_WEIGHTS.NEXT_NEURAL_TOP_PROTECTED_CAP
            : Infinity;
        const wNnPersonalPosDamp = T9_WEIGHTS.NEXT_NEURAL_PERSONAL_POS_DAMP;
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

          const isPersonalNext = personalTriSet.has(cand) || personalBiSet.has(cand);
          if (isPersonalNext) {
            if (m < 1.0) continue;
            m = 1.0 + (m - 1.0) * wNnPersonalPosDamp;
          } else if (isSingleWordCtx && starterSet.has(cand)) {
            // Защита стартовых разговорных биграмм (good -> morning, как -> дела, привет -> как)
            m = Math.max(wNnSingleStarterMin, Math.min(wNnSingleStarterMax, m));
          } else if (isSingleWordCtx && starterSet.size > 0 && m > 1.0) {
            m = 1.0 + (m - 1.0) * wNnSingleOtherDamp;
          } else if (neuralInjectedSet.has(cand)) {
            // Без двойного буста: уже подкачанный нейро-кандидат получает лишь мягкую доводку
            m = m > 1.0 ? 1.0 + (m - 1.0) * wNnInjectedPosDamp : m;
          } else if (isProtectedGluePrev && cand !== corpusBiTop1Word && m > 1.0) {
            m = 1.0 + (m - 1.0) * wNnGlueOtherDamp;
          } else if (isProtectedGluePrev && cand === corpusBiTop1Word && m < 1.0) {
            m = Math.max(wNnGlueTop1PenFloor, m);
          }

          if (prevLangId === 'ru') {
            const gMult = getRuNextGrammarMult(cand);
            if (m > 1.0 && gMult < wNnRuMorphBlockBelow) {
              m = 1.0;
            } else if (m < 1.0 && gMult >= wNnRuMorphProtectAt) {
              m = Math.max(wNnRuMorphPenFloor, m);
            }
          }
          if (semanticCtxVec && hasDistinctTopicWord) {
            const sm = semMultCache.get(cand);
            if (m < 1.0 && sm !== undefined && sm >= wNnSemProtectAt) {
              m = Math.max(sm >= wNnSemStrongAt ? wNnSemPenFloorStrong : wNnSemPenFloorNormal, m);
            }
          }
          const origSc = ranked[i][1];
          let nextSc = origSc * m;
          if (!isPersonalNext && Number.isFinite(topProtectedNextCap) && origSc < topScore0 && nextSc >= topScore0) {
            nextSc = Math.max(origSc, topProtectedNextCap);
          }
          ranked[i][1] = nextSc;
          if (!isPersonalNext && nextSc > origSc && m >= wNnSourceMinMult) {
            neuralBoostedSet.add(cand);
          }
        }
        ranked.sort((a, b) => b[1] - a[1]);
        for (let i = 0; i < ranked.length; i += 1) {
          const nw = ranked[i][0];
          if ((neuralInjectedSet.has(nw) || neuralBoostedSet.has(nw)) && !personalTriSet.has(nw) && !personalBiSet.has(nw)) {
            nextWordSourceMap.set(nw, 'neural');
          }
        }
      }
    }
  }

  const suggestions = [];
  const suggestionSources = [];
  const wNextMorphSrcMin = T9_WEIGHTS.NEXT_MORPH_SOURCE_MIN_MULT;
  for (let i = 0; i < ranked.length && suggestions.length < limit; i += 1) {
    const w = ranked[i][0];
    suggestions.push(w);
    const tagged = nextWordSourceMap.get(w);
    if (tagged) {
      suggestionSources.push(tagged);
    } else if (
      personalTriSet.has(w) ||
      personalBiSet.has(w) ||
      starterSet.has(w) ||
      corpusTriFreqMap.has(w)
    ) {
      suggestionSources.push('ngram');
    } else if (prevLangId === 'ru' && getRuNextGrammarMult(w) > wNextMorphSrcMin) {
      suggestionSources.push('morph');
    } else {
      suggestionSources.push('ngram');
    }
  }

  return {
    ok: true,
    suggestions,
    suggestionSources,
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
      invalidateQueryCache();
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

