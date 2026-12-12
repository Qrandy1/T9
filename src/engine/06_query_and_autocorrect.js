  function isAutocorrectSuppressed(lowerQuery, candidateWord, context) {
    if (!lowerQuery || !context) return false;
    const settings = context.settings || {};
    if (settings.adaptiveAutocorrect === false) return false;
    const suppressedWords = context.suppressedAutocorrectWords;
    if (suppressedWords && suppressedWords.size > 0 && suppressedWords.has(lowerQuery)) {
      return true;
    }
    if (candidateWord) {
      const suppressedPairs = context.suppressedAutocorrectPairs;
      if (
        suppressedPairs &&
        suppressedPairs.size > 0 &&
        suppressedPairs.has(`${lowerQuery}\t${String(candidateWord).toLowerCase()}`)
      ) {
        return true;
      }
    }
    return false;
  }

  const EXACT_BROKEN_SPACE_JOINS = Object.freeze({
    'в\tпоследствии': 'впоследствии',
    'в\tкратце': 'вкратце',
    'в\tпопыхах': 'впопыхах',
    'в\tпритык': 'впритык',
    'в\tдребезги': 'вдребезги',
    'в\tпросак': 'впросак',
    'на\tбекрень': 'набекрень',
    'на\tвскидку': 'навскидку',
    'на\tотмашь': 'наотмашь',
    'по\tнапрасну': 'понапрасну',
    'с\tпозаранку': 'спозаранку',
    'в\tтихаря': 'втихаря'
  });

  function tryJoinBrokenSpaceWords(index, prev2Word, prevWord, lowerQuery, normQuery, opts, context, foldCfg) {
    if (!prevWord || !lowerQuery) {
      return null;
    }
    const settings = context.settings || {};
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const aggressiveness = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const ignoredWordsSet = context.ignoredWordsSet;

    const exactJoinKey = `${prevWord}\t${lowerQuery}`;
    if (
      aggressiveness !== 'soft' &&
      Object.prototype.hasOwnProperty.call(EXACT_BROKEN_SPACE_JOINS, exactJoinKey)
    ) {
      const targetJoin = EXACT_BROKEN_SPACE_JOINS[exactJoinKey];
      if (
        !isIgnored(prevWord, ignoredWordsSet) &&
        !isIgnored(lowerQuery, ignoredWordsSet) &&
        !isIgnored(targetJoin, ignoredWordsSet) &&
        !isAutocorrectSuppressed(lowerQuery, null, context) &&
        !isAutocorrectSuppressed(`${prevWord} ${lowerQuery}`, targetJoin, context) &&
        !isInUserDict(lowerQuery, normQuery, yoMode, context)
      ) {
        return targetJoin;
      }
      return null;
    }

    if (prevWord.length < 2 || lowerQuery.length < 2 || prevWord.length + lowerQuery.length < 5) {
      return null;
    }
    if (isIgnored(prevWord, ignoredWordsSet) || isIgnored(lowerQuery, ignoredWordsSet)) {
      return null;
    }
    if (
      !((/^[а-яё]+$/.test(prevWord) && /^[а-яё]+$/.test(lowerQuery)) ||
        (/^[a-z]+$/.test(prevWord) && /^[a-z]+$/.test(lowerQuery)))
    ) {
      return null;
    }
    if (
      isAutocorrectSuppressed(lowerQuery, null, context) ||
      isAutocorrectSuppressed(`${prevWord} ${lowerQuery}`, null, context)
    ) {
      return null;
    }

    const userDictObj = context.userDict || {};
    const joinedLower = prevWord + lowerQuery;
    const joinedNorm = normalizeWithFold(joinedLower, foldCfg);
    const joinedIndices = lookupNormIndices(index, joinedNorm);
    if (!joinedIndices || joinedIndices.length === 0) return null;

    const joinedIdx = joinedIndices[0];
    let joinedWord = index.words[joinedIdx];
    const fJoined = index.freqs[joinedIdx];
    if (
      yoMode === 'force' &&
      opts.autoYo !== false &&
      normalizeWithFold(joinedWord, foldCfg) === joinedWord &&
      !Object.prototype.hasOwnProperty.call(userDictObj, joinedWord) &&
      index.strictYoMap.has(joinedNorm)
    ) {
      joinedWord = index.strictYoMap.get(joinedNorm);
    }
    if (
      isIgnored(joinedWord, ignoredWordsSet) ||
      isAutocorrectSuppressed(`${prevWord} ${lowerQuery}`, joinedWord, context)
    ) {
      return null;
    }

    const prevNorm = normalizeWithFold(prevWord, foldCfg);
    const fPrev = getBestKnownFrequency(index, prevWord, prevNorm, yoMode);
    const fCurr = getBestKnownFrequency(index, lowerQuery, normQuery, yoMode);
    const minHalfFreq = Math.min(fPrev, fCurr);
    const inUserPrev = isInUserDict(prevWord, prevNorm, yoMode, context);
    const inUserCurr = isInUserDict(lowerQuery, normQuery, yoMode, context);
    if (
      !inUserPrev &&
      !inUserCurr &&
      minHalfFreq <= 150 &&
      fJoined >= 15000 &&
      fJoined >= minHalfFreq * 250 &&
      !getContextMatchInfo(prev2Word, prevWord, lowerQuery, normQuery, context, foldCfg, index.activeLangSet)
    ) {
      return joinedWord;
    }
    return null;
  }

  function resolveMidWordFix(index, lowerQuery, opts, context) {
    if (!opts || typeof opts.fullWord !== 'string') return null;
    const rawFull = opts.fullWord.trim();
    if (!rawFull) return null;
    const fullLower = rawFull.toLowerCase();
    if (!fullLower || fullLower === lowerQuery) return null;

    const settings = (context && context.settings) || {};
    const allowTypos = opts.allowTypos !== false;
    const allowLayout = opts.allowLayout !== false;
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    if (!allowTypos && !allowLayout && yoMode !== 'force') return null;

    const fullRes = queryAutocorrectOnly(
      index,
      rawFull,
      {
        ...opts,
        fullWord: '',
        allowTypos,
        allowLayout,
        yoMode
      },
      context
    );
    if (
      fullRes &&
      fullRes.autocorrect &&
      !fullRes.replacePrevWord &&
      fullRes.autocorrect.toLowerCase() !== fullLower
    ) {
      return {
        fullWordFix: fullRes.autocorrect,
        fullWordFixReason: fullRes.autocorrectReason || 'typo'
      };
    }
    return null;
  }

  function querySuggestions(index, rawPrefix, requestedLimit, options, ctx) {
    const startedAt = performance.now();
    const opts = options || {};
    const context = ctx || {};
    const foldCfg = context.foldCfg || buildFoldConfig(context.registry);
    const settings = context.settings || {};
    const ignoredWordsSet = context.ignoredWordsSet;
    const queryCache = context.queryCache;

    const limit = Math.min(Math.max(Number(requestedLimit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
    const trimmedRaw = String(rawPrefix || '').trim();
    const lowerQuery = trimmedRaw.toLowerCase();

    if (!lowerQuery || isIgnored(lowerQuery, ignoredWordsSet)) {
      return {
        ok: true,
        suggestions: [],
        autocorrect: null,
        autocorrectReason: null,
        tookMs: performance.now() - startedAt,
        totalWords: index.totalWords
      };
    }

    const prevWord = opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const prev2Word = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    const cacheKeyWord = getCacheKeyWord(trimmedRaw, lowerQuery);
    const canCache = Boolean(queryCache && index.symSpellReady);
    const cacheKey = canCache
      ? buildCacheKey('q', cacheKeyWord, prevWord, limit, opts, settings, index, context.personalKeyVersion)
      : '';

    if (canCache) {
      const hit = queryCache.get(cacheKey);
      if (hit) {
        const midFix = resolveMidWordFix(index, lowerQuery, opts, context);
        return {
          ok: true,
          suggestions: hit.suggestions.slice(),
          autocorrect: hit.autocorrect,
          autocorrectReason: hit.autocorrectReason,
          translitWord: hit.translitWord || null,
          ...(midFix || {}),
          cached: true,
          tookMs: performance.now() - startedAt,
          totalWords: index.totalWords
        };
      }
    }

    const allowAutocorrect = opts.allowAutocorrect !== false;
    const allowTypos = allowAutocorrect && opts.allowTypos !== false;
    const allowLayout = allowAutocorrect && opts.allowLayout !== false;
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const minAutoLen = Math.min(
      Math.max(Number(opts.minAutocorrectLength) || settings.minAutocorrectLength || 3, 2),
      5
    );
    const hyphenSupport =
      opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false;
    const priorityLanguage = opts.priorityLanguage || settings.priorityLanguage || 'auto';
    const layoutDirection = opts.layoutDirection || settings.layoutDirection || 'both';
    const aggressiveness = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const keyboardProximity =
      opts.keyboardProximity !== undefined
        ? opts.keyboardProximity !== false
        : settings.keyboardProximity !== false;

    const normQuery = normalizeWithFold(lowerQuery, foldCfg);
    const ignoreUppercaseOpt =
      opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false;
    const skipUppercase = ignoreUppercaseOpt && isProtectedUppercaseToken(trimmedRaw);
    const shorthandWords =
      !skipUppercase && lowerQuery.length >= 2 && lowerQuery.length <= 12
        ? getShorthandSuggestions(lowerQuery, { yoMode, hyphenSupport }, context, index.activeLangSet)
        : [];
    const isShorthandKey = shorthandWords.length > 0;

    const prefixRes = collectPrefixMatches(
      index,
      normQuery,
      lowerQuery,
      limit,
      {
        yoMode,
        hyphenSupport,
        priorityLanguage,
        prevWord,
        prev2Word,
        topicWords,
        semanticRerank: opts.semanticRerank
      },
      context
    );

    let autocorrect = null;
    let extras = [];

    if (!isShorthandKey && (allowTypos || allowLayout || yoMode === 'force') && normQuery.length >= minAutoLen) {
      let skipFuzzyFast = skipUppercase;
      if (!skipFuzzyFast) {
        const userDictObj = context.userDict || {};
        const inUserFast = isInUserDict(lowerQuery, normQuery, yoMode, context);
        const knownFreqFast = getBestKnownFrequency(index, lowerQuery, normQuery, yoMode);
        const needsStrictYoFast =
          yoMode === 'force' &&
          allowAutocorrect &&
          opts.autoYo !== false &&
          normQuery === lowerQuery &&
          !Object.prototype.hasOwnProperty.call(userDictObj, lowerQuery) &&
          index.strictYoMap.has(normQuery);
        const needsDoubleCapsFast = allowTypos && isAccidentalDoubleCaps(trimmedRaw);
        const needsContextualTsyaFast =
          allowTypos && Boolean(prevWord) && (lowerQuery.endsWith('ться') || lowerQuery.endsWith('тся'));
        const needsContextualPrepFast =
          allowTypos &&
          aggressiveness !== 'soft' &&
          Boolean(prevWord) &&
          !inUserFast &&
          (Boolean(getRuPrepositionalCaseCandidate(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery)) ||
            (typeof canTriggerRuMorphCaseAutocorrectFast === 'function' &&
              canTriggerRuMorphCaseAutocorrectFast(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery, context.ruMorph)));
        if ((inUserFast || knownFreqFast > 30000) && !needsStrictYoFast && !needsDoubleCapsFast && !needsContextualTsyaFast && !needsContextualPrepFast) {
          skipFuzzyFast = true;
        }
      }

      if (!skipFuzzyFast) {
        const fuzzyRes = findFuzzyAndLayoutCandidates(
          index,
          lowerQuery,
          normQuery,
          prefixRes.bestFreq,
          {
            rawWord: trimmedRaw,
            allowTypos,
            allowLayout,
            autoYo: allowAutocorrect && opts.autoYo !== false,
            yoMode,
            minAutocorrectLength: minAutoLen,
            aggressiveness,
            keyboardProximity,
            adaptiveAutocorrect: opts.adaptiveAutocorrect,
            hyphenSupport,
            ignoreUppercase: opts.ignoreUppercase,
            priorityLanguage,
            layoutDirection,
            prevWord,
            prev2Word,
            topicWords,
            bestPrefixWord: prefixRes.bestWord,
            secondPrefixFreq: prefixRes.secondFreq
          },
          context
        );
        autocorrect = fuzzyRes.autocorrect;
        if (autocorrect && isAutocorrectSuppressed(lowerQuery, autocorrect.word, context)) {
          autocorrect = null;
        }
        if (
          autocorrect &&
          autocorrect.reason === 'typo' &&
          prevWord &&
          tryJoinBrokenSpaceWords(index, prev2Word, prevWord, lowerQuery, normQuery, opts, context, foldCfg)
        ) {
          autocorrect = null;
        }
        extras = fuzzyRes.extras;
      }
    }

    let fuzzyPrefixRes = null;
    if (
      !isShorthandKey &&
      !skipUppercase &&
      opts.allowTypos !== false &&
      (!autocorrect || autocorrect.reason !== 'layout') &&
      normQuery.length >= 4 &&
      normQuery.length <= 14 &&
      (prefixRes.words.length < 2 || prefixRes.bestFreq < 5000) &&
      !isProtectedSlangWord(lowerQuery, normQuery, opts, context) &&
      !isInUserDict(lowerQuery, normQuery, yoMode, context) &&
      getBestKnownFrequency(index, lowerQuery, normQuery, yoMode) < 500
    ) {
      fuzzyPrefixRes = collectFuzzyPrefixMatches(
        index,
        normQuery,
        lowerQuery,
        limit,
        {
        yoMode,
        hyphenSupport,
        priorityLanguage,
        prevWord,
        prev2Word,
        topicWords,
        semanticRerank: opts.semanticRerank
      },
        context
      );
    }

    const merged = [];
    const added = new Set();

    if (isShorthandKey) {
      const dismissalBucket =
        context.dismissalsByPrefix && context.dismissalsByPrefix.size > 0
          ? context.dismissalsByPrefix.get(normQuery) || null
          : null;
      const primaryShorthand = [];
      const demotedShorthand = [];
      for (let i = 0; i < shorthandWords.length; i += 1) {
        const sw = shorthandWords[i];
        const dRec = dismissalBucket ? dismissalBucket.get(sw) : null;
        if (dRec && (Number(dRec.count) || 0) >= 2 && computeDismissalMultiplier(dRec) < 0.5) {
          demotedShorthand.push(sw);
        } else {
          primaryShorthand.push(sw);
        }
      }
      for (let i = 0; i < primaryShorthand.length && merged.length < limit; i += 1) {
        const sw = primaryShorthand[i];
        if (!added.has(sw) && !isIgnored(sw, ignoredWordsSet)) {
          merged.push(sw);
          added.add(sw);
        }
      }
      for (let i = 0; i < prefixRes.words.length && merged.length < limit; i += 1) {
        const w = prefixRes.words[i];
        if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) {
          merged.push(w);
          added.add(w);
        }
      }
      for (let i = 0; i < demotedShorthand.length && merged.length < limit; i += 1) {
        const sw = demotedShorthand[i];
        if (!added.has(sw) && !isIgnored(sw, ignoredWordsSet)) {
          merged.push(sw);
          added.add(sw);
        }
      }
    } else {
      const isPrefixOnlyAutocorrect =
        Boolean(autocorrect) &&
        autocorrect.reason !== 'layout' &&
        normalizeWithFold(autocorrect.word, foldCfg).startsWith(normQuery);

      if (prevWord && (!autocorrect || autocorrect.reason !== 'layout')) {
        const phraseHits = collectPhraseCompletions(
          prev2Word,
          prevWord,
          lowerQuery,
          normQuery,
          prefixRes.words,
          {
            yoMode,
            hyphenSupport,
            semanticCtxVec: prefixRes.semanticCtxVec,
            semanticLangId: prefixRes.semanticLangId
          },
          context,
          foldCfg,
          index.activeLangSet
        );
        if (autocorrect && !isPrefixOnlyAutocorrect && !added.has(autocorrect.word) && !isIgnored(autocorrect.word, ignoredWordsSet)) {
          merged.push(autocorrect.word);
          added.add(autocorrect.word);
        }
        if (phraseHits.length > 0) {
          if (isPrefixOnlyAutocorrect) {
            extras = [autocorrect.word, ...extras];
            autocorrect = null;
          }
          for (let i = 0; i < phraseHits.length && merged.length < limit; i += 1) {
            const p = phraseHits[i];
            if (!added.has(p) && !isIgnored(p, ignoredWordsSet)) {
              merged.push(p);
              added.add(p);
            }
          }
        } else if (isPrefixOnlyAutocorrect && prefixRes.words.length > 0 && prefixRes.words[0] !== autocorrect.word) {
          extras = [autocorrect.word, ...extras];
          autocorrect = null;
        }
      } else if (isPrefixOnlyAutocorrect && prefixRes.words.length > 0 && prefixRes.words[0] !== autocorrect.word) {
        extras = [autocorrect.word, ...extras];
        autocorrect = null;
      }

      if (autocorrect && !added.has(autocorrect.word) && !isIgnored(autocorrect.word, ignoredWordsSet)) {
        merged.push(autocorrect.word);
        added.add(autocorrect.word);
      }

      if (fuzzyPrefixRes && fuzzyPrefixRes.entries.length > 0) {
        const combinedEntries = [];
        for (let i = 0; i < prefixRes.words.length; i += 1) {
          combinedEntries.push({
            word: prefixRes.words[i],
            score: Array.isArray(prefixRes.scores) ? prefixRes.scores[i] : 0
          });
        }
        for (let i = 0; i < fuzzyPrefixRes.entries.length; i += 1) {
          combinedEntries.push(fuzzyPrefixRes.entries[i]);
        }
        combinedEntries.sort((a, b) => b.score - a.score);
        for (let i = 0; i < combinedEntries.length && merged.length < limit; i += 1) {
          const w = combinedEntries[i].word;
          if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) {
            merged.push(w);
            added.add(w);
          }
        }
      } else {
        for (let i = 0; i < prefixRes.words.length && merged.length < limit; i += 1) {
          const w = prefixRes.words[i];
          if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) {
            merged.push(w);
            added.add(w);
          }
        }
      }

      for (let i = 0; i < extras.length && merged.length < limit; i += 1) {
        const w = extras[i];
        if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) {
          merged.push(w);
          added.add(w);
        }
      }
    }

    const autocorrectWord = autocorrect ? autocorrect.word : null;
    const autocorrectReason = autocorrect ? autocorrect.reason : null;

    let translitWord = null;
    const allowTranslit =
      opts.translitSuggestions !== undefined
        ? opts.translitSuggestions !== false
        : settings.translitSuggestions !== false;
    const ignoreUppercaseOptForTranslit =
      opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false;

    if (
      allowTranslit &&
      (!autocorrect || autocorrect.reason !== 'layout') &&
      index.activeLangSet &&
      index.activeLangSet.has('ru') &&
      lowerQuery.length >= 3 &&
      lowerQuery.length <= 28 &&
      /^[a-z]+(?:-[a-z]+)?$/.test(lowerQuery) &&
      !(ignoreUppercaseOptForTranslit && isProtectedUppercaseToken(trimmedRaw))
    ) {
      let enExactFreq = 0;
      const enIndices = lookupNormIndices(index, normQuery);
      if (enIndices) {
        for (let i = 0; i < enIndices.length; i += 1) {
          const idx = enIndices[i];
          if (getWordLangId(index, idx) === 'en' && index.freqs[idx] > enExactFreq) {
            enExactFreq = index.freqs[idx];
          }
        }
      }

      const skipForCommonEn =
        enExactFreq >= 1000 ||
        (lowerQuery.length === 3 && enExactFreq >= 200) ||
        (lowerQuery.length <= 4 && prefixRes.bestFreq >= 50000);

      if (!skipForCommonEn) {
        const tr = transliterateWordToRu(
          index,
          lowerQuery,
          { yoMode, hyphenSupport, protectSlang: opts.protectSlang, fallbackToRules: false },
          context
        );
        if (tr && tr.word && !isIgnored(tr.word, ignoredWordsSet) && !added.has(tr.word)) {
          const minRuFreq = lowerQuery.length === 3 ? 10000 : lowerQuery.length === 4 ? 1500 : 50;
          const passesFreq = tr.freq >= minRuFreq && tr.freq >= enExactFreq * 10;
          if (passesFreq) {
            translitWord = tr.word;
            const putEarly =
              prefixRes.words.length === 0 || (enExactFreq < 200 && prefixRes.bestFreq < 15000);
            if (putEarly) {
              const insertAt = autocorrect && merged.length > 0 ? 1 : 0;
              merged.splice(insertAt, 0, translitWord);
              added.add(translitWord);
              if (merged.length > limit) {
                merged.length = limit;
              }
            } else if (merged.length < limit) {
              merged.push(translitWord);
              added.add(translitWord);
            } else if (enExactFreq === 0 && merged.length > 0) {
              added.delete(merged[merged.length - 1]);
              merged[merged.length - 1] = translitWord;
              added.add(translitWord);
            }
          }
        }
      }
    }

    if (canCache) {
      queryCache.set(cacheKey, {
        suggestions: merged.slice(),
        autocorrect: autocorrectWord,
        autocorrectReason,
        translitWord
      });
    }

    const midFix = resolveMidWordFix(index, lowerQuery, opts, context);
    return {
      ok: true,
      suggestions: merged,
      autocorrect: autocorrectWord,
      autocorrectReason,
      translitWord,
      ...(midFix || {}),
      cached: false,
      tookMs: performance.now() - startedAt,
      totalWords: index.totalWords
    };
  }

  function queryAutocorrectOnly(index, rawWord, options, ctx) {
    const startedAt = performance.now();
    const opts = options || {};
    const context = ctx || {};
    const foldCfg = context.foldCfg || buildFoldConfig(context.registry);
    const settings = context.settings || {};
    const ignoredWordsSet = context.ignoredWordsSet;
    const queryCache = context.queryCache;

    const trimmedRaw = String(rawWord || '').trim();
    const lowerQuery = trimmedRaw.toLowerCase();
    const allowTypos = opts.allowTypos !== false;
    const allowLayout = opts.allowLayout !== false;
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const minAutoLen = Math.min(
      Math.max(Number(opts.minAutocorrectLength) || settings.minAutocorrectLength || 3, 2),
      5
    );
    const prevWord = opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const prev2Word = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    const cacheKeyWord = getCacheKeyWord(trimmedRaw, lowerQuery);
    const canCache = Boolean(queryCache && index.symSpellReady);
    const cacheKey = canCache
      ? buildCacheKey('a', cacheKeyWord, prevWord, 1, opts, settings, index, context.personalKeyVersion)
      : '';

    if (canCache) {
      const hit = queryCache.get(cacheKey);
      if (hit) {
        return {
          ok: true,
          autocorrect: hit.autocorrect,
          autocorrectReason: hit.autocorrectReason,
          replacePrevWord: Boolean(hit.replacePrevWord),
          cached: true,
          tookMs: performance.now() - startedAt
        };
      }
    }

    const normQuery = normalizeWithFold(lowerQuery, foldCfg);
    const ignoreUppercaseOpt =
      opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false;

    if (ignoreUppercaseOpt && isProtectedUppercaseToken(trimmedRaw)) {
      if (canCache) {
        queryCache.set(cacheKey, { autocorrect: null, autocorrectReason: null });
      }
      return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
    }

    // Проверка 1: склейка случайного дубля слова подряд ("я я" -> "я", "the the" -> "the").
    if (
      allowTypos &&
      prevWord &&
      prevWord === lowerQuery &&
      !isIgnored(lowerQuery, ignoredWordsSet) &&
      !INTENTIONAL_REPEAT_WORDS.has(lowerQuery) &&
      (/^[а-яё]+$/i.test(lowerQuery) || /^[a-z]+$/i.test(lowerQuery)) &&
      !isAutocorrectSuppressed(lowerQuery, null, context) &&
      !isAutocorrectSuppressed(`${lowerQuery} ${lowerQuery}`, lowerQuery, context)
    ) {
      if (canCache) {
        queryCache.set(cacheKey, {
          autocorrect: lowerQuery,
          autocorrectReason: 'duplicate',
          replacePrevWord: true
        });
      }
      return {
        ok: true,
        autocorrect: lowerQuery,
        autocorrectReason: 'duplicate',
        replacePrevWord: true,
        cached: false,
        tookMs: performance.now() - startedAt
      };
    }

    // Проверка 2: склейка разорванного пробелом слова ("при вет" -> "привет", "по жалуйста" -> "пожалуйста").
    const userDictObj = context.userDict || {};
    if (allowTypos && prevWord) {
      const joinedWord = tryJoinBrokenSpaceWords(
        index,
        prev2Word,
        prevWord,
        lowerQuery,
        normQuery,
        opts,
        context,
        foldCfg
      );
      if (joinedWord) {
        if (canCache) {
          queryCache.set(cacheKey, {
            autocorrect: joinedWord,
            autocorrectReason: 'join',
            replacePrevWord: true
          });
        }
        return {
          ok: true,
          autocorrect: joinedWord,
          autocorrectReason: 'join',
          replacePrevWord: true,
          cached: false,
          tookMs: performance.now() - startedAt
        };
      }
    }

    if (
      (!allowTypos && !allowLayout && yoMode !== 'force') ||
      lowerQuery.length < minAutoLen ||
      isIgnored(lowerQuery, ignoredWordsSet)
    ) {
      return { ok: true, autocorrect: null, autocorrectReason: null, tookMs: performance.now() - startedAt };
    }

    if (isAutocorrectSuppressed(lowerQuery, null, context)) {
      return { ok: true, autocorrect: null, autocorrectReason: null, tookMs: performance.now() - startedAt };
    }

    if (isProtectedSlangWord(lowerQuery, normQuery, opts, context)) {
      if (canCache) {
        queryCache.set(cacheKey, { autocorrect: null, autocorrectReason: null });
      }
      return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
    }

    if (hasActiveShorthand(lowerQuery, index.activeLangSet)) {
      if (canCache) {
        queryCache.set(cacheKey, { autocorrect: null, autocorrectReason: null });
      }
      return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
    }

    const inUserFast = isInUserDict(lowerQuery, normQuery, yoMode, context);
    const knownFreqFast = getBestKnownFrequency(index, lowerQuery, normQuery, yoMode);
    const needsStrictYoFast =
      yoMode === 'force' &&
      opts.autoYo !== false &&
      normQuery === lowerQuery &&
      !Object.prototype.hasOwnProperty.call(userDictObj, lowerQuery) &&
      index.strictYoMap.has(normQuery);
    const needsDoubleCapsFast = allowTypos && isAccidentalDoubleCaps(trimmedRaw);
    const needsContextualTsyaFast =
      allowTypos && Boolean(prevWord) && (lowerQuery.endsWith('ться') || lowerQuery.endsWith('тся'));
    const aggressivenessFast = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const needsContextualPrepFast =
      allowTypos &&
      aggressivenessFast !== 'soft' &&
      Boolean(prevWord) &&
      !inUserFast &&
      (Boolean(getRuPrepositionalCaseCandidate(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery)) ||
        (typeof canTriggerRuMorphCaseAutocorrectFast === 'function' &&
          canTriggerRuMorphCaseAutocorrectFast(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery, context.ruMorph)));

    if ((inUserFast || knownFreqFast > 30000) && !needsStrictYoFast && !needsDoubleCapsFast && !needsContextualTsyaFast && !needsContextualPrepFast) {
      if (canCache) {
        queryCache.set(cacheKey, { autocorrect: null, autocorrectReason: null });
      }
      return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
    }

    const hyphenSupport =
      opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false;
    const priorityLanguage = opts.priorityLanguage || settings.priorityLanguage || 'auto';

    let bestPrefixFreq = 0;
    let bestPrefixWord = '';
    let secondPrefixFreq = 0;
    if (knownFreqFast === 0 && !inUserFast) {
      const prefixRes = collectPrefixMatches(
        index,
        normQuery,
        lowerQuery,
        2,
        { yoMode, hyphenSupport, priorityLanguage, prevWord, prev2Word, topicWords, disableSemanticBoost: true },
        context
      );
      bestPrefixFreq = prefixRes.bestFreq;
      bestPrefixWord = prefixRes.bestWord || '';
      secondPrefixFreq = prefixRes.secondFreq || 0;
    }
    const fuzzyRes = findFuzzyAndLayoutCandidates(
      index,
      lowerQuery,
      normQuery,
      bestPrefixFreq,
      {
        rawWord: trimmedRaw,
        allowTypos,
        allowLayout,
        autoYo: opts.autoYo !== false,
        yoMode,
        minAutocorrectLength: minAutoLen,
        aggressiveness: opts.aggressiveness || settings.autocorrectAggressiveness,
        keyboardProximity:
          opts.keyboardProximity !== undefined
            ? opts.keyboardProximity !== false
            : settings.keyboardProximity,
        adaptiveAutocorrect: opts.adaptiveAutocorrect,
        hyphenSupport,
        ignoreUppercase: opts.ignoreUppercase,
        priorityLanguage,
        layoutDirection: opts.layoutDirection || settings.layoutDirection,
        prevWord,
        prev2Word,
        topicWords,
        isCommittedWord: true,
        bestPrefixWord,
        secondPrefixFreq
      },
      context
    );

    let autocorrectWord = fuzzyRes.autocorrect ? fuzzyRes.autocorrect.word : null;
    let autocorrectReason = fuzzyRes.autocorrect ? fuzzyRes.autocorrect.reason : null;
    if (autocorrectWord && isAutocorrectSuppressed(lowerQuery, autocorrectWord, context)) {
      autocorrectWord = null;
      autocorrectReason = null;
    }

    if (canCache) {
      queryCache.set(cacheKey, {
        autocorrect: autocorrectWord,
        autocorrectReason
      });
    }

    return {
      ok: true,
      autocorrect: autocorrectWord,
      autocorrectReason,
      cached: false,
      tookMs: performance.now() - startedAt
    };
  }

  function findLayoutSwitchStart(index, lineText, direction, ctx) {
    const context = ctx || {};
    const reg = getRegistry(context.registry);
    const foldCfg = context.foldCfg || buildFoldConfig(reg);
    const settings = context.settings || {};

    const trimmedEnd = String(lineText || '').replace(/[ \t]+$/, '');
    if (!trimmedEnd) return -1;

    const tokens = [];
    const re = /[^\s]+/g;
    let m;
    while ((m = re.exec(trimmedEnd)) !== null) {
      tokens.push({ text: m[0], index: m.index });
    }
    if (tokens.length === 0) return -1;

    const dir = direction || settings.layoutDirection || 'both';
    const lastToken = tokens[tokens.length - 1];
    const switchLangs = reg.languages.filter(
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
      for (let l = 0; l < reg.languages.length; l += 1) {
        const lang = reg.languages[l];
        if (lang.id !== dominantLang.id && lang.singleLangAnyRe.test(cleanTok)) {
          hasDifferentLangLetters = true;
          break;
        }
      }
      if (hasDifferentLangLetters) break;

      const lowerTok = cleanTok.toLowerCase();
      const normTok = normalizeWithFold(lowerTok, foldCfg);
      if (isKnownWord(index, lowerTok, normTok, settings.yoMode, context)) {
        break;
      }

      startIdx = tok.index;
    }

    return startIdx;
  }

