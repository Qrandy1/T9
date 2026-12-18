  function collectPrefixMatches(index, normPrefix, lowerPrefix, limit, options, ctx) {
    const opts = options || {};
    const context = ctx || {};
    const foldCfg = context.foldCfg || buildFoldConfig(context.registry);
    const settings = context.settings || {};
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const hyphenSupport = opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false;
    const priorityLang = opts.priorityLanguage || settings.priorityLanguage || 'auto';
    const prevLower = opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const prev2Lower = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const prev3Lower = opts.prev3Word ? String(opts.prev3Word).trim().toLowerCase() : '';
    const prev4Lower = opts.prev4Word ? String(opts.prev4Word).trim().toLowerCase() : '';
    const prevPunct = opts.prevPunct ? String(opts.prevPunct).trim() : '';
    const prevClauseLower = opts.prevClauseWord ? String(opts.prevClauseWord).trim().toLowerCase() : '';
    const isBOS = Boolean(opts.isBOS);
    const sessionWords = Array.isArray(opts.sessionWords) ? opts.sessionWords : [];
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    const wTopicMaxWords = T9_WEIGHTS.PREFIX_TOPIC_MAX_WORDS;
    let topicSet = null;
    if (topicWords.length > 0) {
      topicSet = new Set();
      for (let i = 0; i < topicWords.length && i < wTopicMaxWords; i += 1) {
        const tw = String(topicWords[i] || '').trim().toLowerCase();
        if (tw) topicSet.add(tw);
      }
    }
    let distinctTopicCount = 0;
    if (topicSet && topicSet.size > 0) {
      for (const tw of topicSet) {
        if (tw !== prevLower) {
          distinctTopicCount += 1;
        }
      }
    }
    const hasDistinctTopicWord = distinctTopicCount > 0;
    const activeLangSet = index && index.activeLangSet ? index.activeLangSet : null;
    const learningEnabled = settings.learningEnabled !== false;
    const strictYoEnabled = yoMode === 'force';
    const foldEquivalence = yoMode !== 'off';
    const userDict = context.userDict || {};
    const userDictEntries = context.userDictEntries || [];
    const userBoosts = context.userBoosts || {};
    const userBoostTimestamps = context.userBoostTimestamps || null;
    const ignoredWordsSet = context.ignoredWordsSet;
    const nowMs =
      Number.isFinite(context.nowMs)
        ? context.nowMs
        : (Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now());
    const ctxLookup = prevLower
      ? buildQueryContextLookup(prev2Lower, prevLower, context, foldCfg, activeLangSet)
      : null;

    const ruMorph = context.ruMorph || null;
    const extraSlotCtx =
      prev3Lower || prev4Lower || prevPunct || prevClauseLower
        ? { prev3Word: prev3Lower, prev4Word: prev4Lower, prevPunct, prevClauseWord: prevClauseLower }
        : null;
    const ruTargetSlot =
      (prevLower || (prevPunct === ',' && prevClauseLower)) &&
      ruMorph &&
      (!activeLangSet || activeLangSet.has('ru')) &&
      typeof inferRuTargetSlot === 'function'
        ? inferRuTargetSlot(prev2Lower, prevLower, ruMorph, extraSlotCtx)
        : null;

    const prevIsRu = Boolean(
      (prevLower && prevLower.charCodeAt(0) >= 1040) ||
        (ruTargetSlot && ruTargetSlot.source === 'rel_clause')
    );
    const prevIsEn = Boolean(prevLower && prevLower.charCodeAt(0) <= 122);
    const hasGrammarCtx = Boolean(prevLower || (ruTargetSlot && ruTargetSlot.source === 'rel_clause'));

    function getRuGrammarMult(word) {
      if (!prevIsRu) return 1;
      if (ruTargetSlot && ruMorph && typeof scoreRuSlotAgreement === 'function') {
        const m = scoreRuSlotAgreement(word, ruTargetSlot, ruMorph);
        if (m !== 1) {
          if (m > 1 && prevLower === 'по') {
            const oldM = getRuGrammarCaseMultiplier(prev2Lower, prevLower, word);
            if (oldM > m) return oldM;
          }
          return m;
        }
      }
      return getRuGrammarCaseMultiplier(prev2Lower, prevLower, word);
    }

    let semanticCtxVec = null;
    let semanticLangId = '';
    const semanticEnabled =
      !opts.disableSemanticBoost &&
      (opts.semanticRerank !== undefined ? opts.semanticRerank !== false : settings.semanticRerank !== false);
    const neuralEnabled =
      !opts.disableSemanticBoost &&
      (opts.neuralRerank !== undefined
        ? opts.neuralRerank !== false
        : opts.semanticRerank === false
          ? false
          : settings.neuralRerank !== false);

    // Определение управляющего вершинного слова (Verb -> Det/Adj/Prep -> Noun) для skip-биграмм и внимания
    const isSkipModifierForGov = Boolean(
      prevLower &&
        (prev2Lower || prev3Lower) &&
        ((prevIsEn &&
          (EN_DETERMINERS.has(prevLower) ||
            EN_ATTRIBUTIVE_ADJS.has(prevLower) ||
            EN_NOUN_MODIFIERS.has(prevLower) ||
            prevLower === 'to')) ||
          (prevIsRu &&
            ruTargetSlot &&
            (ruTargetSlot.prevIsAdj ||
              ruTargetSlot.source === 'prep' ||
              ruTargetSlot.source === 'det' ||
              ruTargetSlot.source === 'intersect')))
    );
    let headGovWord = '';
    if (isSkipModifierForGov) {
      let candGov = prev2Lower;
      if (candGov && prev3Lower) {
        const candGovFold = prevIsRu && candGov.indexOf('ё') !== -1 ? candGov.replace(/ё/g, 'е') : candGov;
        if (
          SEMANTIC_CTX_STOPWORDS.has(candGovFold) ||
          (prevIsRu && typeof RU_SKIP_INTENSIFIERS !== 'undefined' && RU_SKIP_INTENSIFIERS.has(candGovFold)) ||
          (prevIsEn && (EN_DETERMINERS.has(candGov) || EN_ATTRIBUTIVE_ADJS.has(candGov)))
        ) {
          candGov = prev3Lower;
        }
      }
      if (candGov && candGov.length >= 3) {
        const cgFold = prevIsRu && candGov.indexOf('ё') !== -1 ? candGov.replace(/ё/g, 'е') : candGov;
        if (!SEMANTIC_CTX_STOPWORDS.has(cgFold) && !SEMANTIC_CTX_GENERIC_MODS.has(cgFold)) {
          headGovWord = candGov;
        }
      }
    }

    let headGovRow = -1;
    let skipGovWords = null;
    if (headGovWord) {
      const govNorm = normalizeWithFold(headGovWord, foldCfg);
      const addSkipGov = (w) => {
        if (!w || w.length < 3) return;
        const wl = String(w).trim().toLowerCase();
        if (!wl || SEMANTIC_CTX_STOPWORDS.has(wl)) return;
        if (!skipGovWords) skipGovWords = new Set();
        skipGovWords.add(wl);
        const wn = normalizeWithFold(wl, foldCfg);
        if (wn && wn !== wl) skipGovWords.add(wn);
      };
      const gUBi = context.bigramsByPrev && (context.bigramsByPrev.get(headGovWord) || (govNorm !== headGovWord ? context.bigramsByPrev.get(govNorm) : null));
      if (gUBi) {
        for (let i = 0; i < gUBi.length; i += 1) addSkipGov(gUBi[i].next);
      }
      const gSBi = context.starterBigramsByPrev && (context.starterBigramsByPrev.get(headGovWord) || (context.starterBigramsByNorm ? context.starterBigramsByNorm.get(govNorm) : null));
      if (gSBi) {
        for (let i = 0; i < gSBi.length; i += 1) addSkipGov(gSBi[i]);
      }
      const gCBi = context.corpusBigramsByPrev && (context.corpusBigramsByPrev.get(headGovWord) || (context.corpusBigramsByNorm ? context.corpusBigramsByNorm.get(govNorm) : null));
      if (gCBi) {
        for (let i = 0; i < gCBi.length; i += 1) {
          if (!activeLangSet || !gCBi[i].lang || activeLangSet.has(gCBi[i].lang)) {
            addSkipGov(gCBi[i].word);
          }
        }
      }
    }

    if (
      semanticEnabled &&
      context.semanticEmbeddings &&
      (prevLower || prev2Lower || topicWords.length > 0)
    ) {
      const detectedLang = detectQueryLanguage(normPrefix, index.activeLangs);
      semanticLangId = detectedLang
        ? detectedLang.id
        : detectWordLangIdForUserEntry(normPrefix, context.registry, foldCfg);
      if (semanticLangId === 'ru' || semanticLangId === 'en') {
        semanticCtxVec = buildSemanticContextVector(
          topicWords,
          headGovWord || prev2Lower,
          prevLower,
          context.semanticEmbeddings,
          semanticLangId,
          semanticLangId === 'ru' ? ruMorph : null
        );
        if (headGovWord && typeof lookupSemanticVectorRow === 'function') {
          headGovRow = lookupSemanticVectorRow(
            context.semanticEmbeddings,
            semanticLangId,
            headGovWord,
            semanticLangId === 'ru' ? ruMorph : null
          );
        }
      }
    }

    const len = normPrefix.length;
    const dismissalBucket =
      context.dismissalsByPrefix && context.dismissalsByPrefix.size > 0
        ? context.dismissalsByPrefix.get(normPrefix) || null
        : null;
    const scoredMap = new Map();
    let protectedCtxScoreMin = Infinity;
    const bigramCtxWords = new Set();
    const personalProtectedWords = new Set();
    const starterTriWords = new Set();
    const sourceMap = new Map();
    let lastAppliedSource = '';

    function pickDisplayWord(word, normHint) {
      if (strictYoEnabled && (normHint !== undefined ? normHint === word : normalizeWithFold(word, foldCfg) === word)) {
        const yoForm = index.strictYoMap.get(word);
        if (yoForm && !Object.prototype.hasOwnProperty.call(userDict, word) && !isIgnored(yoForm, ignoredWordsSet)) {
          return yoForm;
        }
      }
      return word;
    }

    const wRecencyHalfLife = T9_WEIGHTS.PREFIX_RECENCY_HALF_LIFE_DAYS;
    const wRecencyFloor = T9_WEIGHTS.PREFIX_RECENCY_FLOOR;
    const wUserTriMultBase = T9_WEIGHTS.PREFIX_CTX_USER_TRI_MULT_BASE;
    const wUserTriMultCap = T9_WEIGHTS.PREFIX_CTX_USER_TRI_MULT_CAP;
    const wUserTriMultLog2 = T9_WEIGHTS.PREFIX_CTX_USER_TRI_MULT_LOG2;
    const wUserTriFloorBase = T9_WEIGHTS.PREFIX_CTX_USER_TRI_FLOOR_BASE;
    const wUserTriFloorCap = T9_WEIGHTS.PREFIX_CTX_USER_TRI_FLOOR_CAP;
    const wUserTriFloorLog2 = T9_WEIGHTS.PREFIX_CTX_USER_TRI_FLOOR_LOG2;
    const wStarterTriMult = T9_WEIGHTS.PREFIX_CTX_STARTER_TRI_MULT;
    const wStarterTriFloor = T9_WEIGHTS.PREFIX_CTX_STARTER_TRI_FLOOR;
    const wCorpusTriMultBase = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_MULT_BASE;
    const wCorpusTriMultCap = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_MULT_CAP;
    const wCorpusTriMultLog10 = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_MULT_LOG10;
    const wCorpusTriFloor = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_FLOOR;
    const wUserBiRepMultBase = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_MULT_BASE;
    const wUserBiRepMultCap = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_MULT_CAP;
    const wUserBiRepMultLog2 = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_MULT_LOG2;
    const wUserBiSingleMult = T9_WEIGHTS.PREFIX_CTX_USER_BI_SINGLE_MULT;
    const wUserBiRepFloor = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_FLOOR;
    const wUserBiSingleFloor = T9_WEIGHTS.PREFIX_CTX_USER_BI_SINGLE_FLOOR;
    const wStarterBiMult = T9_WEIGHTS.PREFIX_CTX_STARTER_BI_MULT;
    const wCorpusBiMultBase = T9_WEIGHTS.PREFIX_CTX_CORPUS_BI_MULT_BASE;
    const wCorpusBiMultCap = T9_WEIGHTS.PREFIX_CTX_CORPUS_BI_MULT_CAP;
    const wCorpusBiMultLog10 = T9_WEIGHTS.PREFIX_CTX_CORPUS_BI_MULT_LOG10;
    const wTopicDirectMult = T9_WEIGHTS.PREFIX_TOPIC_DIRECT_MULT;
    const wTopicDirectFloor = T9_WEIGHTS.PREFIX_TOPIC_DIRECT_FLOOR;
    const wMorphSrcMinMult = T9_WEIGHTS.PREFIX_MORPH_SOURCE_MIN_MULT;
    const wGrammarHardPenMax = T9_WEIGHTS.PREFIX_GRAMMAR_HARD_PENALTY_MAX;
    const wGrammarEnArtPenMax = T9_WEIGHTS.PREFIX_GRAMMAR_EN_ART_PENALTY_MAX;
    const wGrammarWithBiPosDamp = T9_WEIGHTS.PREFIX_GRAMMAR_WITH_BI_POS_DAMP;
    const wGrammarWithBiNegFloor = T9_WEIGHTS.PREFIX_GRAMMAR_WITH_BI_NEG_FLOOR;
    const wSkipGovMinSemMult = T9_WEIGHTS.PREFIX_SKIP_GOV_MIN_SEM_MULT;
    const wSkipGovWithCtxMult = T9_WEIGHTS.PREFIX_SKIP_GOV_WITH_CTX_MULT;
    const wSkipGovNoCtxMult = T9_WEIGHTS.PREFIX_SKIP_GOV_NO_CTX_MULT;
    const wHeadVerbCosMin = T9_WEIGHTS.PREFIX_HEAD_VERB_COS_MIN;
    const wHeadVerbSemAlignMin = T9_WEIGHTS.PREFIX_HEAD_VERB_SEM_ALIGN_MIN;
    const wHeadVerbMultCap = T9_WEIGHTS.PREFIX_HEAD_VERB_MULT_CAP;
    const wHeadVerbCosSlope = T9_WEIGHTS.PREFIX_HEAD_VERB_COS_SLOPE;
    const wStrongTriSemDamp = T9_WEIGHTS.PREFIX_STRONG_TRI_SEM_DAMP;
    const wLongTailExtraLen = T9_WEIGHTS.PREFIX_LONG_TAIL_EXTRA_LEN;
    const wLongTailMaxFreq = T9_WEIGHTS.PREFIX_LONG_TAIL_MAX_FREQ;
    const wLongTailPenalty = T9_WEIGHTS.PREFIX_LONG_TAIL_PENALTY;

    function applyContextMultiplier(baseScore, displayWord, rawWord, candNormHint, baseFreqHint, hasUserBoost) {
      let score = baseScore;
      let ctxMatch = null;
      if (ctxLookup) {
        const candNorm = candNormHint || normalizeWithFold(displayWord, foldCfg);
        ctxMatch = lookupContextMatch(ctxLookup, displayWord, candNorm, foldCfg);
        if (!ctxMatch && rawWord !== displayWord) {
          ctxMatch = lookupContextMatch(ctxLookup, rawWord, null, foldCfg);
        }
        if (ctxMatch) {
          if (ctxMatch.tier === 'user_trigram') {
            const recency = computeRecencyDecay(ctxMatch.updatedAt, wRecencyHalfLife, wRecencyFloor, nowMs);
            const cntFactor = Math.log2((ctxMatch.freq || 1) + 1);
            const mult = (wUserTriMultBase + Math.min(wUserTriMultCap, cntFactor * wUserTriMultLog2)) * recency;
            const floor = Math.round((wUserTriFloorBase + Math.min(wUserTriFloorCap, cntFactor * wUserTriFloorLog2)) * recency);
            score = Math.max(score * mult, floor);
          } else if (ctxMatch.tier === 'starter_trigram') {
            score = Math.max(score * wStarterTriMult, wStarterTriFloor);
          } else if (ctxMatch.tier === 'corpus_trigram') {
            const mult = wCorpusTriMultBase + Math.min(wCorpusTriMultCap, Math.log10((ctxMatch.freq || 1) + 1) * wCorpusTriMultLog10);
            score = Math.max(score * mult, wCorpusTriFloor);
          } else if (ctxMatch.tier === 'user_bigram') {
            const recency = computeRecencyDecay(ctxMatch.updatedAt, wRecencyHalfLife, wRecencyFloor, nowMs);
            const cnt = ctxMatch.freq || 1;
            const mult = (cnt >= 2 ? wUserBiRepMultBase + Math.min(wUserBiRepMultCap, Math.log2(cnt + 1) * wUserBiRepMultLog2) : wUserBiSingleMult) * recency;
            const floor = Math.round((cnt >= 2 ? wUserBiRepFloor : wUserBiSingleFloor) * recency);
            score = Math.max(score * mult, floor);
          } else if (ctxMatch.tier === 'starter_bigram') {
            score *= wStarterBiMult;
          } else if (ctxMatch.tier === 'corpus_bigram') {
            const mult = wCorpusBiMultBase + Math.min(wCorpusBiMultCap, Math.log10((ctxMatch.freq || 1) + 1) * wCorpusBiMultLog10);
            score *= mult;
          }
        }
      }

      const dRec = dismissalBucket
        ? dismissalBucket.get(displayWord) ||
          (rawWord !== displayWord ? dismissalBucket.get(rawWord) : null)
        : null;

      const hasTopic = Boolean(topicSet && (topicSet.has(displayWord) || topicSet.has(rawWord)));
      if (hasTopic && !dRec) {
        score = Math.max(score * wTopicDirectMult, wTopicDirectFloor);
      }

      lastAppliedSource = '';
      if (hasGrammarCtx && (!ctxMatch || ctxMatch.tier === 'corpus_bigram' || ctxMatch.tier === 'starter_bigram')) {
        const gMult =
          (prevIsRu ? getRuGrammarMult(displayWord) : 1) *
          (prevIsEn ? getEnGrammarMultiplier(prev2Lower, prevLower, displayWord) : 1);
        if (!ctxMatch) {
          score *= gMult;
          if (gMult > wMorphSrcMinMult) lastAppliedSource = 'morph';
        } else if (gMult !== 1) {
          if (gMult <= wGrammarHardPenMax || ((prevLower === 'a' || prevLower === 'an') && gMult < wGrammarEnArtPenMax)) {
            score *= gMult;
          } else {
            score *= gMult > 1 ? 1 + (gMult - 1) * wGrammarWithBiPosDamp : Math.max(wGrammarWithBiNegFloor, gMult);
          }
          lastAppliedSource = 'ngram';
        } else {
          lastAppliedSource = 'ngram';
        }
      } else if (ctxMatch) {
        lastAppliedSource = 'ngram';
      } else if (isBOS && !prevLower && !prevPunct && len <= 2 && !ctxMatch && typeof getBosStarterMultiplier === 'function') {
        const bosMult = getBosStarterMultiplier(displayWord);
        if (bosMult > 1) score *= bosMult;
      }

      let semMultCached = 1;
      if (semanticCtxVec) {
        semMultCached = computeSemanticBoost(
          semanticCtxVec,
          displayWord,
          context.semanticEmbeddings,
          semanticLangId,
          semanticLangId === 'ru' ? ruMorph : null
        );
      }

      if (skipGovWords && (skipGovWords.has(displayWord) || (candNormHint && skipGovWords.has(candNormHint)))) {
        const isStrongTriGov =
          ctxMatch && (ctxMatch.tier === 'user_trigram' || ctxMatch.tier === 'starter_trigram' || ctxMatch.tier === 'corpus_trigram');
        const semAlignedOrNoSem = !semanticCtxVec || semMultCached >= wSkipGovMinSemMult;
        if (!isStrongTriGov && semAlignedOrNoSem) {
          score *= ctxMatch ? wSkipGovWithCtxMult : wSkipGovNoCtxMult;
        }
      }

      if (semanticCtxVec) {
        let effSemMult = semMultCached;
        if (headGovRow >= 0 && typeof computeWordPairCosSimByRow === 'function') {
          const vCos = computeWordPairCosSimByRow(
            headGovRow,
            displayWord,
            context.semanticEmbeddings,
            semanticLangId,
            semanticLangId === 'ru' ? ruMorph : null
          );
          if (vCos > wHeadVerbCosMin && (semMultCached >= wHeadVerbSemAlignMin || !hasDistinctTopicWord)) {
            effSemMult *= Math.min(wHeadVerbMultCap, 1 + (vCos - wHeadVerbCosMin) * wHeadVerbCosSlope);
          }
        }
        if (effSemMult > 1) {
          const isStrongTri =
            ctxMatch && (ctxMatch.tier === 'user_trigram' || ctxMatch.tier === 'starter_trigram');
          score *= isStrongTri ? 1 + (effSemMult - 1) * wStrongTriSemDamp : effSemMult;
        }
      }

      if (len >= 3 && !ctxMatch && !hasTopic && !hasUserBoost && displayWord.length - len >= wLongTailExtraLen && (baseFreqHint || 0) < wLongTailMaxFreq) {
        score *= wLongTailPenalty;
      }

      if (dRec) {
        score *= computeDismissalMultiplier(dRec, nowMs);
      }

      if (!dRec && ctxMatch) {
        if (ctxMatch.tier === 'corpus_bigram' || ctxMatch.tier === 'starter_bigram') {
          bigramCtxWords.add(displayWord);
        } else if (
          (ctxMatch.tier === 'user_trigram' ||
            ctxMatch.tier === 'starter_trigram' ||
            ctxMatch.tier === 'corpus_trigram' ||
            ctxMatch.tier === 'user_bigram') &&
          score > 0 &&
          score < protectedCtxScoreMin
        ) {
          protectedCtxScoreMin = score;
        }
        if (ctxMatch.tier === 'user_trigram' || ctxMatch.tier === 'user_bigram') {
          personalProtectedWords.add(displayWord);
        } else if (ctxMatch.tier === 'starter_trigram') {
          starterTriWords.add(displayWord);
        }
      }

      return score;
    }

    function considerCandidateIdx(idx) {
      const rawWord = index.words[idx];
      if (!hyphenSupport && rawWord.indexOf('-') !== -1) return false;
      if (!foldEquivalence && !rawWord.startsWith(lowerPrefix)) return false;

      const displayWord = pickDisplayWord(rawWord, index.norms[idx]);
      if (displayWord === lowerPrefix || isIgnored(displayWord, ignoredWordsSet) || isIgnored(rawWord, ignoredWordsSet)) {
        return false;
      }

      const baseFreq = index.freqs[idx];
      let boostCount = 0;
      let boostTs = 0;
      if (learningEnabled) {
        if (userBoosts[displayWord]) {
          boostCount = userBoosts[displayWord];
          boostTs = userBoostTimestamps ? (userBoostTimestamps[displayWord] || 0) : 0;
        } else if (userBoosts[rawWord]) {
          boostCount = userBoosts[rawWord];
          boostTs = userBoostTimestamps ? (userBoostTimestamps[rawWord] || 0) : 0;
        }
      }
      const prioMult = resolveWordLangPriorityWeight(getWordLangId(index, idx), priorityLang);
      let score = (baseFreq + computeEffectiveBoostScore(boostCount, boostTs, nowMs)) * prioMult;
      score = applyContextMultiplier(
        score,
        displayWord,
        rawWord,
        index.norms[idx],
        baseFreq,
        boostCount > 0
      );

      const prevScore = scoredMap.get(displayWord) || 0;
      if (score > prevScore) {
        scoredMap.set(displayWord, score);
        if (lastAppliedSource) {
          const curSrc = sourceMap.get(displayWord);
          if (curSrc !== 'userDict' && curSrc !== 'session') {
            sourceMap.set(displayWord, lastAppliedSource);
          }
        }
      }
      return true;
    }

    let handledFast = false;
    if (len <= 2) {
      const hot = index.hotShortBuckets.get(normPrefix);
      if (hot && hot.length > 0) {
        let validCount = 0;
        const earlyStopCap = prevLower || semanticCtxVec ? hot.length : limit * T9_WEIGHTS.PREFIX_HOT_EARLY_STOP_FACTOR;
        for (let i = 0; i < hot.length; i += 1) {
          if (considerCandidateIdx(hot[i])) {
            validCount += 1;
            if (validCount >= earlyStopCap) break;
          }
        }
          if (scoredMap.size >= limit || hot.length < SHORT_BUCKET_CAP) {
            handledFast = true;
          }
          if (
            ruTargetSlot &&
            ruMorph &&
            ruTargetSlot.readings &&
            ruTargetSlot.readings.length > 0 &&
            (ruTargetSlot.strength === 'strong' ||
              (!ruTargetSlot.prevIsAdj && ruTargetSlot.source === 'verb' && ruTargetSlot.caseMask !== 0 && !ruTargetSlot.isInfinitive)) &&
            typeof inflectRuToSlot === 'function'
          ) {
            const canInflectNounHot = ruTargetSlot.strength === 'strong';
            const canInflectAdjHot = !ruTargetSlot.prevIsAdj && typeof inflectRuAdjToSlot === 'function';
            const outIdxs = [];
            const infOptsHot = {
              yoMode,
              hyphenSupport,
              prefixNorm: foldEquivalence ? normPrefix : '',
              _outIndices: outIdxs,
              _skipExistingSet: scoredMap
            };
            for (let i = 0; i < hot.length; i += 1) {
              const hotIdx = hot[i];
              if (getWordLangId(index, hotIdx) !== 'ru') continue;
              const rawW = index.words[hotIdx];
              const foldedW = index.norms[hotIdx];
              outIdxs.length = 0;
              let infList = null;
              if (canInflectNounHot && ruMorph.nounMap.has(foldedW)) {
                infList = inflectRuToSlot(foldedW, ruTargetSlot, ruMorph, index, foldCfg, infOptsHot, context);
              } else if (canInflectAdjHot && ruMorph.adjMap.has(foldedW)) {
                infList = inflectRuAdjToSlot(foldedW, ruTargetSlot, ruMorph, index, foldCfg, infOptsHot, context);
              }
              if (!infList || infList.length === 0) continue;
              for (let k = 0; k < infList.length; k += 1) {
                const infW = infList[k];
                if (infW && infW !== rawW && !scoredMap.has(infW)) {
                  const foundIdx = outIdxs[k];
                  if (foundIdx !== undefined && foundIdx >= 0) {
                    if (foldEquivalence || index.words[foundIdx].startsWith(lowerPrefix)) {
                      considerCandidateIdx(foundIdx);
                    }
                  } else {
                    const infNorm = normalizeWithFold(infW, foldCfg);
                    if (foldEquivalence ? infNorm.startsWith(normPrefix) : infW.startsWith(lowerPrefix)) {
                      const exactInfIdx = findExactWordIndexByNorm(index, infW, infNorm);
                      if (exactInfIdx !== -1) {
                        considerCandidateIdx(exactInfIdx);
                      } else if (foldEquivalence) {
                        const normIdxs = lookupNormIndices(index, infNorm);
                        if (normIdxs && normIdxs.length > 0) considerCandidateIdx(normIdxs[0]);
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }

    if (!handledFast) {
      const range = findPrefixRange(index.norms, index.sortedIndices, normPrefix);
      const span = range.end - range.start;
      const wDirectScanMaxSpan = T9_WEIGHTS.PREFIX_DIRECT_SCAN_MAX_SPAN;
      if (span <= wDirectScanMaxSpan) {
        for (let p = range.start; p < range.end; p += 1) {
          considerCandidateIdx(index.sortedIndices[p]);
        }
      } else {
        const wKeepCtxFactor = T9_WEIGHTS.PREFIX_SCAN_KEEP_CTX_FACTOR;
        const wKeepCtxMin = T9_WEIGHTS.PREFIX_SCAN_KEEP_CTX_MIN;
        const wKeepPlainFactor = T9_WEIGHTS.PREFIX_SCAN_KEEP_PLAIN_FACTOR;
        const wKeepPlainMin = T9_WEIGHTS.PREFIX_SCAN_KEEP_PLAIN_MIN;
        const wPruneSemFactor = T9_WEIGHTS.PREFIX_SCAN_PRUNE_SEM_FACTOR;
        const wPrunePrevFactor = T9_WEIGHTS.PREFIX_SCAN_PRUNE_PREV_FACTOR;
        const wScanCtxPrelimMult = T9_WEIGHTS.PREFIX_SCAN_CTX_PRELIM_MULT;
        const maxKeep = prevLower || semanticCtxVec
          ? Math.max(limit * wKeepCtxFactor, wKeepCtxMin)
          : Math.max(limit * wKeepPlainFactor, wKeepPlainMin);
        const topIdx = [];
        const topScore = [];
        let minScore = -1;
        let minSlot = 0;

        for (let p = range.start; p < range.end; p += 1) {
          const idx = index.sortedIndices[p];
          const prioMult = resolveWordLangPriorityWeight(getWordLangId(index, idx), priorityLang);
          const rawScore = index.freqs[idx] * prioMult;
          if (
            topIdx.length >= maxKeep &&
            (!prevLower
              ? (semanticCtxVec ? rawScore * wPruneSemFactor <= minScore : rawScore <= minScore)
              : rawScore * wPrunePrevFactor <= minScore)
          ) {
            continue;
          }

          const rawWord = index.words[idx];
          if (!hyphenSupport && rawWord.indexOf('-') !== -1) continue;
          if (!foldEquivalence && !rawWord.startsWith(lowerPrefix)) continue;

          const displayWord = pickDisplayWord(rawWord, index.norms[idx]);
          if (displayWord === lowerPrefix || isIgnored(displayWord, ignoredWordsSet) || isIgnored(rawWord, ignoredWordsSet)) {
            continue;
          }

          let scanScore = rawScore;
          if (hasGrammarCtx) {
            if (ctxLookup && ctxLookup.has(index.norms[idx])) {
              scanScore *= wScanCtxPrelimMult;
            } else {
              const gMult =
                (prevIsRu ? getRuGrammarMult(displayWord) : 1) *
                (prevIsEn ? getEnGrammarMultiplier(prev2Lower, prevLower, displayWord) : 1);
              if (gMult !== 1) scanScore *= gMult;
            }
          }
          if (semanticCtxVec) {
            const semMult = computeSemanticBoost(
              semanticCtxVec,
              displayWord,
              context.semanticEmbeddings,
              semanticLangId,
              semanticLangId === 'ru' ? ruMorph : null
            );
            if (semMult > 1) scanScore *= semMult;
          }
          if (topIdx.length >= maxKeep && scanScore <= minScore) continue;

          if (topIdx.length < maxKeep) {
            const slot = topIdx.length;
            topIdx.push(idx);
            topScore.push(scanScore);
            if (slot === 0 || scanScore < minScore) {
              minScore = scanScore;
              minSlot = slot;
            }
          } else {
            topIdx[minSlot] = idx;
            topScore[minSlot] = scanScore;
            minScore = topScore[0];
            minSlot = 0;
            for (let t = 1; t < maxKeep; t += 1) {
              if (topScore[t] < minScore) {
                minScore = topScore[t];
                minSlot = t;
              }
            }
          }
        }

        for (let i = 0; i < topIdx.length; i += 1) {
          considerCandidateIdx(topIdx[i]);
        }
      }
    }

    const firstNormChar = normPrefix[0];
    if (learningEnabled) {
      const indexedBoostBucket =
        context.userBoostsByFirstChar && firstNormChar
          ? context.userBoostsByFirstChar.get(firstNormChar)
          : null;
      if (indexedBoostBucket) {
        for (let i = 0; i < indexedBoostBucket.length; i += 1) {
          const item = indexedBoostBucket[i];
          const word = item.word;
          const boost = item.boost;
          if (!boost || boost <= 0) continue;
          if (!hyphenSupport && word.indexOf('-') !== -1) continue;
          const displayWord = pickDisplayWord(word);
          if (displayWord === lowerPrefix || isIgnored(displayWord, ignoredWordsSet)) continue;
          const norm = displayWord === word ? item.norm : normalizeWithFold(displayWord, foldCfg);
          if (foldEquivalence ? !norm.startsWith(normPrefix) : !displayWord.startsWith(lowerPrefix)) continue;

          const baseFreq = getBaseFrequency(index, word, foldCfg);
          const langId =
            displayWord === word && item.langId
              ? item.langId
              : detectWordLangIdForUserEntry(displayWord, context.registry, foldCfg);
          const prioMult = resolveWordLangPriorityWeight(langId, priorityLang);
          const boostTs = item.updatedAt || (userBoostTimestamps ? (userBoostTimestamps[word] || 0) : 0);
          let nextScore = (baseFreq + computeEffectiveBoostScore(boost, boostTs, nowMs)) * prioMult;
          nextScore = applyContextMultiplier(nextScore, displayWord, word, norm, baseFreq, true);
          const prevScore = scoredMap.get(displayWord) || 0;
          if (nextScore > prevScore) {
            scoredMap.set(displayWord, nextScore);
            if (lastAppliedSource) {
              const curSrc = sourceMap.get(displayWord);
              if (curSrc !== 'userDict' && curSrc !== 'session') {
                sourceMap.set(displayWord, lastAppliedSource);
              }
            }
          }
        }
      } else if (!context.userBoostsByFirstChar) {
        const boostKeys = Object.keys(userBoosts);
        for (let i = 0; i < boostKeys.length; i += 1) {
          const word = boostKeys[i];
          const boost = userBoosts[word];
          if (!boost || boost <= 0) continue;
          if (!hyphenSupport && word.indexOf('-') !== -1) continue;
          const displayWord = pickDisplayWord(word);
          if (displayWord === lowerPrefix || isIgnored(displayWord, ignoredWordsSet)) continue;
          const norm = normalizeWithFold(displayWord, foldCfg);
          if (foldEquivalence ? !norm.startsWith(normPrefix) : !displayWord.startsWith(lowerPrefix)) continue;

          const baseFreq = getBaseFrequency(index, word, foldCfg);
          const prioMult = resolveWordLangPriorityWeight(
            detectWordLangIdForUserEntry(displayWord, context.registry, foldCfg),
            priorityLang
          );
          const boostTs = userBoostTimestamps ? (userBoostTimestamps[word] || 0) : 0;
          let nextScore = (baseFreq + computeEffectiveBoostScore(boost, boostTs, nowMs)) * prioMult;
          nextScore = applyContextMultiplier(nextScore, displayWord, word, norm, baseFreq, true);
          const prevScore = scoredMap.get(displayWord) || 0;
          if (nextScore > prevScore) {
            scoredMap.set(displayWord, nextScore);
            if (lastAppliedSource) {
              const curSrc = sourceMap.get(displayWord);
              if (curSrc !== 'userDict' && curSrc !== 'session') {
                sourceMap.set(displayWord, lastAppliedSource);
              }
            }
          }
        }
      }
    }

    const userDictBucket =
      context.userDictByFirstChar && firstNormChar
        ? context.userDictByFirstChar.get(firstNormChar)
        : userDictEntries;
    if (userDictBucket && userDictBucket.length > 0) {
      const canInflectUserRu =
        ruTargetSlot &&
        ruMorph &&
        ruTargetSlot.readings &&
        ruTargetSlot.readings.length > 0 &&
        (!activeLangSet || activeLangSet.has('ru')) &&
        typeof inflectRuToSlot === 'function';
      const userInfOpts = canInflectUserRu
        ? {
            yoMode,
            hyphenSupport,
            allowInflectedInput: false,
            allowUnindexed: true,
            prefixNorm: foldEquivalence ? normPrefix : '',
            maxForms: 2
          }
        : null;
      const wUserInfPrimaryMult = T9_WEIGHTS.PREFIX_USER_INFLECT_PRIMARY_MULT;
      const wUserInfSecondaryMult = T9_WEIGHTS.PREFIX_USER_INFLECT_SECONDARY_MULT;
      for (let i = 0; i < userDictBucket.length; i += 1) {
        const entry = userDictBucket[i];
        if (isIgnored(entry.word, ignoredWordsSet)) continue;
        if (!hyphenSupport && entry.word.indexOf('-') !== -1) continue;

        const langId = entry.langId || detectWordLangIdForUserEntry(entry.word, context.registry, foldCfg);
        const directMatch = foldEquivalence
          ? entry.norm.startsWith(normPrefix)
          : entry.word.startsWith(lowerPrefix);
        const stemMatch =
          !directMatch &&
          canInflectUserRu &&
          langId === 'ru' &&
          len >= 3 &&
          entry.norm.length >= len &&
          entry.norm.startsWith(normPrefix.slice(0, -1));
        if (!directMatch && !stemMatch) continue;

        const boost = learningEnabled ? (userBoosts[entry.word] || 0) : 0;
        const boostTs = learningEnabled && boost > 0 && userBoostTimestamps ? (userBoostTimestamps[entry.word] || 0) : 0;
        const prioMult = resolveWordLangPriorityWeight(langId, priorityLang);
        const baseUserScore =
          (computeUserDictScore(entry.count, entry.addedAt, nowMs) +
            computeEffectiveBoostScore(boost, boostTs, nowMs)) *
          prioMult;

        if (directMatch && entry.word !== lowerPrefix) {
          const score = applyContextMultiplier(baseUserScore, entry.word, entry.word, entry.norm, baseUserScore, boost > 0);
          const prevScore = scoredMap.get(entry.word) || 0;
          if (score > prevScore) {
            scoredMap.set(entry.word, score);
          }
          sourceMap.set(entry.word, 'userDict');
          personalProtectedWords.add(entry.word);
        }

        if (canInflectUserRu && langId === 'ru') {
          const infForms = inflectRuToSlot(entry.norm, ruTargetSlot, ruMorph, index, foldCfg, userInfOpts, context);
          const isCapEntry = Boolean(entry.word && entry.word[0] !== entry.word[0].toLowerCase());
          for (let k = 0; k < infForms.length; k += 1) {
            const rawInf = infForms[k];
            if (!rawInf || rawInf === entry.norm) continue;
            const infDisplay = isCapEntry ? rawInf[0].toUpperCase() + rawInf.slice(1) : rawInf;
            const infLower = infDisplay.toLowerCase();
            if (infLower === lowerPrefix || isIgnored(infLower, ignoredWordsSet)) continue;
            const infNorm = foldEquivalence ? normalizeWithFold(infLower, foldCfg) : infLower;
            if (foldEquivalence ? !infNorm.startsWith(normPrefix) : !infLower.startsWith(lowerPrefix)) continue;
            const infMult = k === 0 ? wUserInfPrimaryMult : wUserInfSecondaryMult;
            const infScore = applyContextMultiplier(
              baseUserScore * infMult,
              infDisplay,
              infLower,
              infNorm,
              baseUserScore,
              boost > 0
            );
            const prevInfSc = scoredMap.get(infDisplay) || 0;
            if (infScore > prevInfSc) {
              scoredMap.set(infDisplay, infScore);
            }
            sourceMap.set(infDisplay, 'userDict');
            personalProtectedWords.add(infDisplay);
          }
        }
      }
    }

    // Прямая инжекция контекстных кандидатов (триграммы, биграммы, тема текста) с 1-й буквы префикса,
    // даже если слово не вошло в глобальный топ-32 hotShortBuckets.
    function injectContextWord(rawCandWord, isTopicWord) {
      if (!rawCandWord) return;
      const w = String(rawCandWord).trim().toLowerCase();
      if (!w || (!hyphenSupport && w.indexOf('-') !== -1)) return;
      const wNorm = normalizeWithFold(w, foldCfg);
      if (foldEquivalence ? !wNorm.startsWith(normPrefix) : !w.startsWith(lowerPrefix)) return;

      const candLang = detectWordLangIdForUserEntry(w, context.registry, foldCfg);
      if (activeLangSet && candLang && !activeLangSet.has(candLang)) return;

      const exactIdx = findExactWordIndexByNorm(index, w, wNorm);
      if (exactIdx !== -1) {
        considerCandidateIdx(exactIdx);
        return;
      }

      const normIndices = foldEquivalence ? lookupNormIndices(index, wNorm) : null;
      if (normIndices && normIndices.length > 0) {
        considerCandidateIdx(normIndices[0]);
        return;
      }

      if (isTopicWord) {
        const displayWord = pickDisplayWord(w);
        if (displayWord === lowerPrefix || isIgnored(displayWord, ignoredWordsSet)) return;
        const prioMult = resolveWordLangPriorityWeight(candLang, priorityLang);
        const boost = learningEnabled ? (userBoosts[displayWord] || 0) : 0;
        const boostTs = learningEnabled && boost > 0 && userBoostTimestamps ? (userBoostTimestamps[displayWord] || 0) : 0;
        const wTopicOovBaseFreq = T9_WEIGHTS.PREFIX_TOPIC_OOV_BASE_FREQ;
        let score = (wTopicOovBaseFreq + computeEffectiveBoostScore(boost, boostTs, nowMs)) * prioMult;
        score = applyContextMultiplier(score, displayWord, w, wNorm, wTopicOovBaseFreq, boost > 0);
        const prevScore = scoredMap.get(displayWord) || 0;
        if (score > prevScore) {
          scoredMap.set(displayWord, score);
        }
      }
    }

    if (prevLower) {
      const prevNorm = normalizeWithFold(prevLower, foldCfg);
      if (prev2Lower) {
        const prev2Norm = normalizeWithFold(prev2Lower, foldCfg);
        const pairKey = `${prev2Lower}\t${prevLower}`;
        const pairNorm = `${prev2Norm}\t${prevNorm}`;
        const uTri = context.trigramsByPair && (context.trigramsByPair.get(pairKey) || (pairNorm !== pairKey ? context.trigramsByPair.get(pairNorm) : null));
        if (uTri) {
          for (let i = 0; i < uTri.length; i += 1) injectContextWord(uTri[i].next, false);
        }
        const sTri = context.starterTrigramsByPair && (context.starterTrigramsByPair.get(pairKey) || (context.starterTrigramsByNorm ? context.starterTrigramsByNorm.get(pairNorm) : null));
        if (sTri) {
          for (let i = 0; i < sTri.length; i += 1) injectContextWord(sTri[i], false);
        }
        const cTri = context.corpusTrigramsByPair && (context.corpusTrigramsByPair.get(pairKey) || (context.corpusTrigramsByNorm ? context.corpusTrigramsByNorm.get(pairNorm) : null));
        if (cTri) {
          for (let i = 0; i < cTri.length; i += 1) {
            if (!activeLangSet || !cTri[i].lang || activeLangSet.has(cTri[i].lang)) {
              injectContextWord(cTri[i].word, false);
            }
          }
        }
      }
      const uBi = context.bigramsByPrev && (context.bigramsByPrev.get(prevLower) || (prevNorm !== prevLower ? context.bigramsByPrev.get(prevNorm) : null));
      if (uBi) {
        for (let i = 0; i < uBi.length; i += 1) injectContextWord(uBi[i].next, false);
      }
      const sBi = context.starterBigramsByPrev && (context.starterBigramsByPrev.get(prevLower) || (context.starterBigramsByNorm ? context.starterBigramsByNorm.get(prevNorm) : null));
      if (sBi) {
        for (let i = 0; i < sBi.length; i += 1) injectContextWord(sBi[i], false);
      }
      const cBi = context.corpusBigramsByPrev && (context.corpusBigramsByPrev.get(prevLower) || (context.corpusBigramsByNorm ? context.corpusBigramsByNorm.get(prevNorm) : null));
      if (cBi) {
        for (let i = 0; i < cBi.length; i += 1) {
          if (!activeLangSet || !cBi[i].lang || activeLangSet.has(cBi[i].lang)) {
            injectContextWord(cBi[i].word, false);
          }
        }
      }
    }

    if (skipGovWords) {
      for (const gw of skipGovWords) {
        if (gw[0] === normPrefix[0] || (foldEquivalence && gw[0] === 'ё' && normPrefix[0] === 'е')) {
          injectContextWord(gw, false);
        }
      }
    }

    if (topicSet) {
      const canInflectTopicRu =
        ruTargetSlot &&
        ruMorph &&
        ruTargetSlot.readings &&
        ruTargetSlot.readings.length > 0 &&
        (!activeLangSet || activeLangSet.has('ru')) &&
        typeof inflectRuToSlot === 'function';
      const topicInfOpts = canInflectTopicRu
        ? { yoMode, hyphenSupport, allowInflectedInput: true, prefixNorm: foldEquivalence ? normPrefix : '' }
        : null;
      for (const tw of topicSet) {
        injectContextWord(tw, true);
        if (canInflectTopicRu) {
          const twFolded = tw.indexOf('ё') !== -1 ? tw.replace(/ё/g, 'е') : tw;
          const matchesFirstChar = twFolded[0] === normPrefix[0];
          const isSupp =
            !matchesFirstChar &&
            ((ruMorph.suppletiveLemmasSet && ruMorph.suppletiveLemmasSet.has(twFolded)) ||
              (ruMorph.suppletiveFormMap && ruMorph.suppletiveFormMap.has(twFolded)));
          if (matchesFirstChar || isSupp) {
            let infTopic = inflectRuToSlot(twFolded, ruTargetSlot, ruMorph, index, foldCfg, topicInfOpts, context);
            if (
              infTopic.length === 0 &&
              !ruTargetSlot.prevIsAdj &&
              typeof inflectRuAdjToSlot === 'function'
            ) {
              infTopic = inflectRuAdjToSlot(twFolded, ruTargetSlot, ruMorph, index, foldCfg, topicInfOpts, context);
            }
            for (let t = 0; t < infTopic.length; t += 1) {
              if (infTopic[t] !== tw) {
                injectContextWord(infTopic[t], true);
              }
            }
          }
        }
      }
    }

    // Оперативный словарь вкладки (RAM-only Session Vocabulary)
    if (sessionWords.length > 0) {
      const canInflectSessionRu =
        ruTargetSlot &&
        ruMorph &&
        ruTargetSlot.readings &&
        ruTargetSlot.readings.length > 0 &&
        (!activeLangSet || activeLangSet.has('ru')) &&
        typeof inflectRuToSlot === 'function';
      const sessInfOpts = canInflectSessionRu
        ? { yoMode, hyphenSupport, allowInflectedInput: true, prefixNorm: foldEquivalence ? normPrefix : '' }
        : null;
      const wSessMaxWords = T9_WEIGHTS.PREFIX_SESSION_MAX_WORDS;
      const wSessBaseLen3 = T9_WEIGHTS.PREFIX_SESSION_BASE_LEN3;
      const wSessBaseLen2 = T9_WEIGHTS.PREFIX_SESSION_BASE_LEN2;
      const wSessBaseLen1 = T9_WEIGHTS.PREFIX_SESSION_BASE_LEN1;
      const wSessCountStep = T9_WEIGHTS.PREFIX_SESSION_COUNT_STEP;
      const wSessCountCap = T9_WEIGHTS.PREFIX_SESSION_COUNT_CAP;
      const wSessProperBonus = T9_WEIGHTS.PREFIX_SESSION_PROPER_BONUS;
      const wSessInflectMult = T9_WEIGHTS.PREFIX_SESSION_INFLECT_MULT;
      const capSess = Math.min(sessionWords.length, wSessMaxWords);
      for (let i = 0; i < capSess; i += 1) {
        const item = sessionWords[i];
        const rawSw = typeof item === 'string' ? item.trim() : (item && item.word ? String(item.word).trim() : '');
        if (!rawSw || rawSw.length < 3 || (!hyphenSupport && rawSw.indexOf('-') !== -1)) continue;
        const lowerSw = rawSw.toLowerCase();
        const normSw = foldEquivalence ? normalizeWithFold(lowerSw, foldCfg) : lowerSw;
        if (!normSw || isIgnored(lowerSw, ignoredWordsSet)) continue;

        const swLang = detectWordLangIdForUserEntry(normSw, context.registry, foldCfg);
        if (activeLangSet && swLang && !activeLangSet.has(swLang)) continue;
        const isProper = typeof item === 'object' && item.isProper !== undefined
          ? Boolean(item.isProper)
          : /^[А-ЯЁA-Z]/.test(rawSw);
        const hasMixedCase = /[A-ZА-ЯЁ]/.test(rawSw);
        const countHint = typeof item === 'object' ? (Number(item.count) || 1) : 1;
        const baseSessScore =
          ((len >= 3 ? wSessBaseLen3 : len === 2 ? wSessBaseLen2 : wSessBaseLen1) +
            Math.min(wSessCountCap, countHint * wSessCountStep) +
            (isProper ? wSessProperBonus : 0)) *
          resolveWordLangPriorityWeight(swLang, priorityLang);

        const pushSessCandidate = (candWord, candLower, candNorm, extraMult) => {
          if (!candWord || candLower === lowerPrefix || isIgnored(candLower, ignoredWordsSet)) return;
          if (foldEquivalence ? !candNorm.startsWith(normPrefix) : !candLower.startsWith(lowerPrefix)) return;
          const dRec = dismissalBucket
            ? dismissalBucket.get(candWord) || dismissalBucket.get(candLower)
            : null;
          let sc = baseSessScore * (extraMult || 1);
          if (hasGrammarCtx) {
            const gMult =
              (prevIsRu ? getRuGrammarMult(candLower) : 1) *
              (prevIsEn ? getEnGrammarMultiplier(prev2Lower, prevLower, candLower) : 1);
            sc *= gMult;
          }
          if (dRec) sc *= computeDismissalMultiplier(dRec, nowMs);
          const existing = scoredMap.get(candWord) || scoredMap.get(candLower) || 0;
          if (sc > existing) {
            if (candWord !== candLower && scoredMap.has(candLower)) {
              scoredMap.delete(candLower);
            }
            scoredMap.set(candWord, sc);
          }
          sourceMap.set(candWord, 'session');
          personalProtectedWords.add(candWord);
        };

        let addedInflected = false;
        if (canInflectSessionRu && swLang === 'ru' && normSw[0] === normPrefix[0]) {
          const swFolded = lowerSw.indexOf('ё') !== -1 ? lowerSw.replace(/ё/g, 'е') : lowerSw;
          let infList = inflectRuToSlot(swFolded, ruTargetSlot, ruMorph, index, foldCfg, sessInfOpts, context);
          if (infList.length === 0 && isProper && swFolded.length >= 3) {
            const pCase = ruTargetSlot.primaryCase || ruTargetSlot.caseMask;
            const cands = [];
            const last = swFolded[swFolded.length - 1];
            const stem = swFolded.slice(0, -1);
            if (/[бвгджзклмнпрстфхцчшщ]$/.test(swFolded)) {
              if (pCase & (RU_CASE_GEN | RU_CASE_ACC)) cands.push(swFolded + 'а');
              if (pCase & RU_CASE_DAT) cands.push(swFolded + 'у');
              if (pCase & RU_CASE_INS) cands.push(swFolded + 'ом');
              if (pCase & RU_CASE_PRE) cands.push(swFolded + 'е');
            } else if (last === 'й') {
              if (pCase & (RU_CASE_GEN | RU_CASE_ACC)) cands.push(stem + 'я');
              if (pCase & RU_CASE_DAT) cands.push(stem + 'ю');
              if (pCase & RU_CASE_INS) cands.push(stem + 'ем');
              if (pCase & RU_CASE_PRE) cands.push(stem + 'е');
            } else if (last === 'а') {
              const prevC = stem[stem.length - 1];
              const isVelSib = /[гкхжшчщ]/.test(prevC);
              if (pCase & RU_CASE_GEN) cands.push(stem + (isVelSib ? 'и' : 'ы'));
              if (pCase & (RU_CASE_DAT | RU_CASE_PRE)) cands.push(stem + 'е');
              if (pCase & RU_CASE_ACC) cands.push(stem + 'у');
              if (pCase & RU_CASE_INS) cands.push(stem + 'ой');
            } else if (last === 'я') {
              const isIya = swFolded.endsWith('ия');
              if (pCase & RU_CASE_GEN) cands.push(stem + 'и');
              if (pCase & (RU_CASE_DAT | RU_CASE_PRE)) cands.push(stem + (isIya ? 'и' : 'е'));
              if (pCase & RU_CASE_ACC) cands.push(stem + 'ю');
              if (pCase & RU_CASE_INS) cands.push(stem + 'ей');
            }
            for (let c = 0; c < cands.length; c += 1) {
              const cf = cands[c];
              if (lookupNormIndices(index, cf)) {
                infList.push(cf);
                break;
              }
            }
          }
          for (let k = 0; k < infList.length; k += 1) {
            const iw = infList[k];
            const iwDisplay = isProper && iw ? iw[0].toUpperCase() + iw.slice(1) : iw;
            const iwNorm = foldEquivalence ? normalizeWithFold(iw, foldCfg) : iw;
            pushSessCandidate(iwDisplay, iw.toLowerCase(), iwNorm, wSessInflectMult);
            addedInflected = true;
          }
        }

        const displaySw = hasMixedCase ? rawSw : lowerSw;
        if (!addedInflected || !ruTargetSlot || scoreRuSlotAgreement(lowerSw, ruTargetSlot, ruMorph) >= 1) {
          pushSessCandidate(displaySw, lowerSw, normSw, 1);
        }
      }
    }

    if (
      semanticCtxVec &&
      hasDistinctTopicWord &&
      len <= 2 &&
      context.semanticEmbeddings &&
      typeof findSemanticPrefixCandidates === 'function'
    ) {
      const semCandCap = T9_WEIGHTS.PREFIX_SEM_FLOOR_CAND_CAP;
      const semCands = findSemanticPrefixCandidates(
        semanticCtxVec,
        normPrefix,
        context.semanticEmbeddings,
        semanticLangId,
        semCandCap
      );
      const prioMult = resolveWordLangPriorityWeight(semanticLangId, priorityLang);
      const wSfVerbCosMin = T9_WEIGHTS.PREFIX_SEM_FLOOR_VERB_COS_MIN;
      const wSfVerbCosSlope = T9_WEIGHTS.PREFIX_SEM_FLOOR_VERB_COS_SLOPE;
      const wSfVerbBonusCap = T9_WEIGHTS.PREFIX_SEM_FLOOR_VERB_BONUS_CAP;
      const wSfSkipGovAdd = T9_WEIGHTS.PREFIX_SEM_FLOOR_SKIP_GOV_ADD;
      const wSfVerbTotalCap = T9_WEIGHTS.PREFIX_SEM_FLOOR_VERB_TOTAL_CAP;
      const wSfProtectedCapRatio = T9_WEIGHTS.PREFIX_SEM_FLOOR_PROTECTED_CAP_RATIO;
      const wSfGrammarMin = T9_WEIGHTS.PREFIX_SEM_FLOOR_GRAMMAR_MIN;
      const wSfGrammarPosDamp = T9_WEIGHTS.PREFIX_SEM_FLOOR_GRAMMAR_POS_DAMP;
      const wSfFreqBase = T9_WEIGHTS.PREFIX_SEM_FLOOR_FREQ_BASE;
      const wSfFreqLog10 = T9_WEIGHTS.PREFIX_SEM_FLOOR_FREQ_LOG10;
      const wSfFreqCap = T9_WEIGHTS.PREFIX_SEM_FLOOR_FREQ_CAP;
      const wSfFreqMinVal = T9_WEIGHTS.PREFIX_SEM_FLOOR_FREQ_MIN_VAL;
      const wSfA1GrammarStrong = T9_WEIGHTS.PREFIX_SEM_FLOOR_A1_GRAMMAR_STRONG;
      const wSfA1GrammarRatio = T9_WEIGHTS.PREFIX_SEM_FLOOR_A1_GRAMMAR_RATIO;
      const wSfA1GrammarWrong = T9_WEIGHTS.PREFIX_SEM_FLOOR_A1_GRAMMAR_WRONG;
      const wSfStrongMarginTopics = T9_WEIGHTS.PREFIX_SEM_FLOOR_STRONG_MARGIN_TOPICS;
      const wSfStrongMarginFreq = T9_WEIGHTS.PREFIX_SEM_FLOOR_STRONG_MARGIN_FREQ;
      const wSfStrongMarginCos = T9_WEIGHTS.PREFIX_SEM_FLOOR_STRONG_MARGIN_COS;
      const wSfStrongMarginDelta = T9_WEIGHTS.PREFIX_SEM_FLOOR_STRONG_MARGIN_DELTA;
      const wSfA1SemWeakMax = T9_WEIGHTS.PREFIX_SEM_FLOOR_A1_SEM_WEAK_MAX;
      const wSfL2HighCos = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_HIGH_COS;
      const wSfL2HighSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_HIGH_SPAN;
      const wSfL2HighLo = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_HIGH_LO;
      const wSfL2HighHi = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_HIGH_HI;
      const wSfL2MidCos = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MID_COS;
      const wSfL2MidSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MID_SPAN;
      const wSfL2MidA2Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MID_A2_RATIO;
      const wSfL2MidA1Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MID_A1_RATIO;
      const wSfL2A3Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_A3_RATIO;
      const wSfL2LowCos = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_LOW_COS;
      const wSfL2LowSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_LOW_SPAN;
      const wSfL2A4Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_A4_RATIO;
      const wSfL2MarginSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MARGIN_SPAN;
      const wSfL2MarginLo = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MARGIN_LO;
      const wSfL2MarginHi = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MARGIN_HI;
      const wSfL2GuardedSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_GUARDED_SPAN;
      const wSfL2GuardedA1Cap = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_GUARDED_A1_CAP;
      const wSfL2BiA2Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_BI_A2_RATIO;
      const wSfL2OtherA2Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_OTHER_A2_RATIO;
      const wSfStaticCosBase = T9_WEIGHTS.PREFIX_SEM_FLOOR_STATIC_COS_BASE;
      const wSfStaticScaleEn = T9_WEIGHTS.PREFIX_SEM_FLOOR_STATIC_SCALE_EN;
      const wSfStaticScaleRu = T9_WEIGHTS.PREFIX_SEM_FLOOR_STATIC_SCALE_RU;
      const wSfL1CosBase = T9_WEIGHTS.PREFIX_SEM_FLOOR_L1_COS_BASE;
      const wSfL1CosSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L1_COS_SPAN;
      const wSfL1A4Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L1_A4_RATIO;
      const wSfL1A3Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L1_A3_RATIO;
      const wSfL1A2Cap = T9_WEIGHTS.PREFIX_SEM_FLOOR_L1_A2_CAP;
      let s1 = 0;
      let s2 = 0;
      let s3 = 0;
      let s4 = 0;
      let s5 = 0;
      let bestWord1 = '';
      for (const [k, val] of scoredMap.entries()) {
        if (val > s1) {
          s5 = s4; s4 = s3; s3 = s2; s2 = s1; s1 = val;
          bestWord1 = k;
        } else if (val > s2) {
          s5 = s4; s4 = s3; s3 = s2; s2 = val;
        } else if (val > s3) {
          s5 = s4; s4 = s3; s3 = val;
        } else if (val > s4) {
          s5 = s4; s4 = val;
        } else if (val > s5) {
          s5 = val;
        }
      }
      const a1 = s1;
      const a2 = s2 || a1;
      const a3 = s3 || a2;
      const a4 = s4 || a3;
      const a1HasBigram = Boolean(bestWord1 && bigramCtxWords.has(bestWord1));
      const a1GrammarMult =
        bestWord1 && prevLower
          ? getRuGrammarMult(bestWord1) *
            getEnGrammarMultiplier(prev2Lower, prevLower, bestWord1)
          : 1;
      const a1CosSim =
        bestWord1 && semanticCtxVec && typeof computeSemanticCosSim === 'function'
          ? computeSemanticCosSim(
              semanticCtxVec,
              bestWord1,
              context.semanticEmbeddings,
              semanticLangId,
              semanticLangId === 'ru' ? ruMorph : null
            )
          : 0;
      const a1VerbCos =
        bestWord1 && headGovRow >= 0 && typeof computeWordPairCosSimByRow === 'function'
          ? computeWordPairCosSimByRow(
              headGovRow,
              bestWord1,
              context.semanticEmbeddings,
              semanticLangId,
              semanticLangId === 'ru' ? ruMorph : null
            )
          : 0;
      const a1EffCos = a1CosSim + (a1VerbCos > wSfVerbCosMin ? (a1VerbCos - wSfVerbCosMin) * wSfVerbCosSlope : 0);
      const a1SemBoost =
        bestWord1 && semanticCtxVec
          ? computeSemanticBoost(
              semanticCtxVec,
              bestWord1,
              context.semanticEmbeddings,
              semanticLangId,
              semanticLangId === 'ru' ? ruMorph : null
            )
          : 1;
      const protectedCap = Number.isFinite(protectedCtxScoreMin) ? Math.floor(protectedCtxScoreMin * wSfProtectedCapRatio) : Infinity;

      const isOpenModifierForSemFloor = Boolean(
        (prevIsEn &&
          (EN_DETERMINERS.has(prevLower) ||
            EN_ATTRIBUTIVE_ADJS.has(prevLower) ||
            EN_NOUN_MODIFIERS.has(prevLower) ||
            EN_TRANSITIVE_VERBS.has(prevLower) ||
            prevLower === 'to' ||
            prevLower === 'in' ||
            prevLower === 'on' ||
            prevLower === 'for' ||
            prevLower === 'with')) ||
          (prevIsRu &&
            ruTargetSlot &&
            (ruTargetSlot.prevIsAdj ||
              ruTargetSlot.source === 'prep' ||
              ruTargetSlot.source === 'det' ||
              ruTargetSlot.source === 'intersect' ||
              ruTargetSlot.source === 'num' ||
              (ruTargetSlot.source === 'verb' && ruTargetSlot.caseMask !== 0)))
      );

      function applySemanticFloorToWord(targetRawWord, candCosSim, knownIdx) {
        if (!targetRawWord || (!hyphenSupport && targetRawWord.indexOf('-') !== -1)) return;
        let idx = knownIdx !== undefined ? knownIdx : -1;
        let targetNorm = '';
        if (idx >= 0) {
          targetNorm = index.norms[idx];
          if (foldEquivalence ? !targetNorm.startsWith(normPrefix) : !index.words[idx].startsWith(lowerPrefix)) return;
        } else {
          targetNorm = normalizeWithFold(targetRawWord, foldCfg);
          if (foldEquivalence ? !targetNorm.startsWith(normPrefix) : !targetRawWord.startsWith(lowerPrefix)) return;
          idx = findExactWordIndexByNorm(index, targetRawWord, targetNorm);
          if (idx === -1 && foldEquivalence) {
            const normIndices = lookupNormIndices(index, targetNorm);
            if (normIndices && normIndices.length > 0) idx = normIndices[0];
          }
        }
        const rawForDisplay = idx >= 0 ? index.words[idx] : targetRawWord;
        const displayWord = idx >= 0 ? pickDisplayWord(rawForDisplay, targetNorm) : pickDisplayWord(targetRawWord, targetNorm);
        if (displayWord === lowerPrefix || isIgnored(displayWord, ignoredWordsSet) || isIgnored(rawForDisplay, ignoredWordsSet)) {
          return;
        }
        const dRec = dismissalBucket
          ? dismissalBucket.get(displayWord) || (rawForDisplay !== displayWord ? dismissalBucket.get(rawForDisplay) : null)
          : null;
        if (dRec) return;

        let curScore = scoredMap.get(displayWord) || 0;
        if (!(curScore > 0)) {
          if (idx >= 0) {
            considerCandidateIdx(idx);
          } else {
            injectContextWord(targetRawWord, false);
          }
          curScore = scoredMap.get(displayWord) || 0;
          if (!(curScore > 0)) return;
        }

        let gMult = 1;
        if (prevLower) {
          gMult =
            (prevIsRu ? getRuGrammarMult(displayWord) : 1) *
            (prevIsEn ? getEnGrammarMultiplier(prev2Lower, prevLower, displayWord) : 1);
        }
        if (gMult < wSfGrammarMin) return;
        const gMultEff = gMult > 1 ? 1 + (gMult - 1) * wSfGrammarPosDamp : gMult;
        const baseFreq = idx >= 0 ? index.freqs[idx] : getBaseFrequency(index, targetRawWord, foldCfg);
        const freqFactor = Math.min(wSfFreqCap, wSfFreqBase + Math.log10(Math.max(wSfFreqMinVal, baseFreq)) * wSfFreqLog10);

        let headVerbBonus = 0;
        if (headGovRow >= 0 && typeof computeWordPairCosSimByRow === 'function') {
          const vCos = computeWordPairCosSimByRow(
            headGovRow,
            displayWord,
            context.semanticEmbeddings,
            semanticLangId,
            semanticLangId === 'ru' ? ruMorph : null
          );
          if (vCos > wSfVerbCosMin) {
            headVerbBonus = Math.min(wSfVerbBonusCap, (vCos - wSfVerbCosMin) * wSfVerbCosSlope);
          }
        }
        if (skipGovWords && (skipGovWords.has(displayWord) || skipGovWords.has(targetNorm))) {
          headVerbBonus = Math.min(wSfVerbTotalCap, headVerbBonus + wSfSkipGovAdd);
        }
        const effCos = candCosSim + headVerbBonus;

        let rawFloor = 0;
        if (len === 2) {
          let relFloor = 0;
          const a1GrammarProtected = a1GrammarMult >= wSfA1GrammarStrong && gMult < a1GrammarMult * wSfA1GrammarRatio;
          const a1WrongGrammar = a1GrammarMult < wSfA1GrammarWrong && gMult >= wSfA1GrammarStrong;
          const strongSemMargin =
            isOpenModifierForSemFloor &&
            distinctTopicCount >= wSfStrongMarginTopics &&
            baseFreq >= wSfStrongMarginFreq &&
            effCos >= wSfStrongMarginCos &&
            effCos >= a1EffCos + wSfStrongMarginDelta;
          if ((!a1HasBigram && !a1GrammarProtected && a1SemBoost < wSfA1SemWeakMax) || a1WrongGrammar) {
            if (effCos >= wSfL2HighCos) {
              const t = Math.min(1, (effCos - wSfL2HighCos) / wSfL2HighSpan);
              relFloor = a1 * wSfL2HighLo + (a1 * wSfL2HighHi - a1 * wSfL2HighLo) * t;
            } else if (effCos >= wSfL2MidCos) {
              const t = (effCos - wSfL2MidCos) / wSfL2MidSpan;
              const midHi = Math.max(a2 * wSfL2MidA2Ratio, a1 * wSfL2MidA1Ratio);
              relFloor = a3 * wSfL2A3Ratio + (midHi - a3 * wSfL2A3Ratio) * t;
            } else {
              const t = Math.max(0, (effCos - wSfL2LowCos) / wSfL2LowSpan);
              relFloor = a4 * wSfL2A4Ratio + (a3 * wSfL2A3Ratio - a4 * wSfL2A4Ratio) * t;
            }
          } else if (!a1GrammarProtected && strongSemMargin) {
            const t = Math.min(1, (effCos - wSfStrongMarginCos) / wSfL2MarginSpan);
            relFloor = a1 * wSfL2MarginLo + (a1 * wSfL2MarginHi - a1 * wSfL2MarginLo) * t;
          } else if (a1HasBigram && !a1GrammarProtected && a1SemBoost < wSfA1SemWeakMax) {
            const t = Math.max(0, Math.min(1, (effCos - wSfL2LowCos) / wSfL2GuardedSpan));
            const capHi = Math.min(a1 * wSfL2GuardedA1Cap, a2 * wSfL2BiA2Ratio);
            relFloor = a4 * wSfL2A4Ratio + (Math.max(a4 * wSfL2A4Ratio, capHi) - a4 * wSfL2A4Ratio) * t;
          } else {
            const t = Math.max(0, Math.min(1, (effCos - wSfL2LowCos) / wSfL2GuardedSpan));
            const capHi = Math.min(a1 * wSfL2GuardedA1Cap, a2 * wSfL2OtherA2Ratio);
            relFloor = a4 * wSfL2A4Ratio + (Math.max(a4 * wSfL2A4Ratio, capHi) - a4 * wSfL2A4Ratio) * t;
          }
          const staticFloor = Math.round((effCos - wSfStaticCosBase) * (semanticLangId === 'en' ? wSfStaticScaleEn : wSfStaticScaleRu));
          rawFloor = Math.round(Math.max(relFloor, staticFloor) * prioMult * gMultEff * freqFactor);
        } else {
          const t = Math.max(0, Math.min(1, (candCosSim - wSfL1CosBase) / wSfL1CosSpan));
          const relFloor = a4 * wSfL1A4Ratio + (a3 * wSfL1A3Ratio - a4 * wSfL1A4Ratio) * t;
          rawFloor = Math.round(relFloor * prioMult * gMultEff * freqFactor);
          if (a2 > 0) {
            rawFloor = Math.min(rawFloor, Math.floor(a2 * wSfL1A2Cap));
          }
        }
        if (rawFloor > protectedCap) {
          rawFloor = protectedCap;
        }
        if (rawFloor > curScore) {
          scoredMap.set(displayWord, rawFloor);
        }
      }

      const semOutIdxs = [];
      const seenSemFloor = new Set();
      const semInfOpts =
        semanticLangId === 'ru' &&
        ruTargetSlot &&
        ruMorph &&
        ruTargetSlot.readings &&
        ruTargetSlot.readings.length > 0 &&
        typeof inflectRuToSlot === 'function'
          ? {
              yoMode,
              hyphenSupport,
              allowInflectedInput: true,
              prefixNorm: foldEquivalence ? normPrefix : '',
              _outIndices: semOutIdxs
            }
          : null;
      for (let i = 0; i < semCands.length; i += 1) {
        const sc = semCands[i];
        const w = sc.word;
        if (!w) continue;
        if (semInfOpts) {
          semOutIdxs.length = 0;
          let inflected = inflectRuToSlot(w, ruTargetSlot, ruMorph, index, foldCfg, semInfOpts, context);
          if (
            inflected.length === 0 &&
            !ruTargetSlot.prevIsAdj &&
            typeof inflectRuAdjToSlot === 'function'
          ) {
            semOutIdxs.length = 0;
            inflected = inflectRuAdjToSlot(w, ruTargetSlot, ruMorph, index, foldCfg, semInfOpts, context);
          }
          if (inflected.length > 0) {
            for (let k = 0; k < inflected.length; k += 1) {
              const iw = inflected[k];
              if (!seenSemFloor.has(iw)) {
                seenSemFloor.add(iw);
                applySemanticFloorToWord(iw, sc.cosSim, semOutIdxs[k]);
              }
            }
            continue;
          }
        }
        if (!seenSemFloor.has(w)) {
          seenSemFloor.add(w);
          applySemanticFloorToWord(w, sc.cosSim, -1);
        }
      }
    }

    // Встроенный локальный нейрореранкер (2-layer int8 Transformer с порядком левого контекста)
    if (
      neuralEnabled &&
      context.neuralLm &&
      typeof computeNeuralContextQuery === 'function' &&
      typeof scoreNeuralCandidates === 'function'
    ) {
      let neuralLangId = semanticLangId;
      if (!neuralLangId) {
        const detLang = detectQueryLanguage(normPrefix, index.activeLangs);
        neuralLangId = detLang
          ? detLang.id
          : detectWordLangIdForUserEntry(normPrefix, context.registry, foldCfg);
      }
      if (neuralLangId === 'ru' || neuralLangId === 'en') {
        let leftWords = null;
        if (Array.isArray(opts.leftContext) && opts.leftContext.length > 0) {
          leftWords = opts.leftContext;
        } else {
          const assembled = [];
          if (prev4Lower) assembled.push(prev4Lower);
          if (prev3Lower) assembled.push(prev3Lower);
          if (prev2Lower) assembled.push(prev2Lower);
          if (prevLower) assembled.push(prevLower);
          leftWords = assembled;
        }

        if (leftWords.length > 0 || prevPunct === ',' || isBOS) {
          const neuralRuMorph = neuralLangId === 'ru' ? ruMorph : null;
          const ctxIds = buildNeuralContextIds(
            context.neuralLm,
            leftWords,
            prevPunct,
            prevClauseLower,
            isBOS,
            neuralLangId,
            neuralRuMorph
          );
          if (ctxIds) {
            const qVec = computeNeuralContextQuery(
              context.neuralLm,
              ctxIds,
              topicWords,
              neuralLangId,
              neuralRuMorph
            );
            if (qVec) {
              // Для коротких префиксов (1–2 буквы) подтягиваем до 8 лучших нейро-кандидатов из бакета
              const wNRescueCap = T9_WEIGHTS.PREFIX_NEURAL_RESCUE_CAP;
              const wNTemp = T9_WEIGHTS.PREFIX_NEURAL_TEMPERATURE;
              const neuralRescuedWords = [];
              if (len <= 2 && typeof findNeuralPrefixCandidates === 'function') {
                const nPrefCands = findNeuralPrefixCandidates(
                  context.neuralLm,
                  qVec,
                  normPrefix,
                  neuralLangId,
                  wNRescueCap,
                  wNTemp
                );
                for (let i = 0; i < nPrefCands.length; i += 1) {
                  const nw = nPrefCands[i].word;
                  if (!nw) continue;
                  if (!scoredMap.has(nw)) {
                    injectContextWord(nw, false);
                  }
                  const displayNw = scoredMap.has(nw)
                    ? nw
                    : (strictYoEnabled && index.strictYoMap && index.strictYoMap.has(nw) && scoredMap.has(index.strictYoMap.get(nw))
                      ? index.strictYoMap.get(nw)
                      : '');
                  if (displayNw) {
                    neuralRescuedWords.push(displayNw);
                  }
                }
              }

              if (scoredMap.size >= 2) {
                const wNBaseRerankK = T9_WEIGHTS.PREFIX_NEURAL_BASE_RERANK_K;
                const wNRescuedAddMax = T9_WEIGHTS.PREFIX_NEURAL_RESCUED_ADD_MAX;
                const wNTopStrongSemMin = T9_WEIGHTS.PREFIX_NEURAL_TOP_STRONG_SEM_MIN;
                const wNProtectedCapRatio = T9_WEIGHTS.PREFIX_NEURAL_PROTECTED_CAP_RATIO;
                const wNPersonalTopCapRatio = T9_WEIGHTS.PREFIX_NEURAL_PERSONAL_TOP_CAP_RATIO;
                const wNLeaderRuGrammarMin = T9_WEIGHTS.PREFIX_NEURAL_LEADER_RU_GRAMMAR_MIN;
                const wNSemUnblockFewTopicsGap = T9_WEIGHTS.PREFIX_NEURAL_SEM_UNBLOCK_FEW_TOPICS_GAP;
                const wNSemUnblockLargeGap = T9_WEIGHTS.PREFIX_NEURAL_SEM_UNBLOCK_LARGE_GAP;
                const wNSemUnblockTop0MaxLogit = T9_WEIGHTS.PREFIX_NEURAL_SEM_UNBLOCK_TOP0_MAX_LOGIT;
                const wNPersonalPosDamp = T9_WEIGHTS.PREFIX_NEURAL_PERSONAL_POS_DAMP;
                const wNStarterTriMinMult = T9_WEIGHTS.PREFIX_NEURAL_STARTER_TRI_MIN_MULT;
                const wNStarterTriMaxMult = T9_WEIGHTS.PREFIX_NEURAL_STARTER_TRI_MAX_MULT;
                const wNRuMorphBlockBelow = T9_WEIGHTS.PREFIX_NEURAL_RU_MORPH_BLOCK_BELOW;
                const wNRuMorphDampBelow = T9_WEIGHTS.PREFIX_NEURAL_RU_MORPH_DAMP_BELOW;
                const wNRuMorphDampFactor = T9_WEIGHTS.PREFIX_NEURAL_RU_MORPH_DAMP_FACTOR;
                const wNRuMorphProtectAt = T9_WEIGHTS.PREFIX_NEURAL_RU_MORPH_PROTECT_AT;
                const wNRuMorphPenFloor = T9_WEIGHTS.PREFIX_NEURAL_RU_MORPH_PEN_FLOOR;
                const wNSemProtectAt = T9_WEIGHTS.PREFIX_NEURAL_SEM_PROTECT_AT;
                const wNSemPenFloor = T9_WEIGHTS.PREFIX_NEURAL_SEM_PEN_FLOOR;
                const wNNonTopicSemMax = T9_WEIGHTS.PREFIX_NEURAL_NON_TOPIC_SEM_MAX;
                const wNNonTopicBoostCap = T9_WEIGHTS.PREFIX_NEURAL_NON_TOPIC_BOOST_CAP;
                const wNMicroLogitGuard = T9_WEIGHTS.PREFIX_NEURAL_MICRO_LOGIT_GUARD;
                const wNSourceMinMult = T9_WEIGHTS.PREFIX_NEURAL_SOURCE_MIN_MULT;
                const wNOverrideMarginMin = T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_MARGIN_MIN;
                const wNOverrideGapOpen = T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_GAP_OPEN;
                const wNOverrideGapRich = T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_GAP_RICH;
                const wNOverridePostGap = T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_POST_GAP;
                const wNOverrideStrongLead = T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_STRONG_LEAD;
                const wNOverrideFloorStrong = T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_FLOOR_STRONG;
                const wNOverrideFloorNormal = T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_FLOOR_NORMAL;

                const preRanked = Array.from(scoredMap.entries()).sort((a, b) => b[1] - a[1]);
                const baseRerankK = Math.min(wNBaseRerankK, preRanked.length);
                const candWords = [];
                const candBaseScores = [];
                const inCandSet = new Set();
                for (let i = 0; i < baseRerankK; i += 1) {
                  candWords.push(preRanked[i][0]);
                  candBaseScores.push(preRanked[i][1]);
                  inCandSet.add(preRanked[i][0]);
                }
                let rescuedAdded = 0;
                for (let i = 0; i < neuralRescuedWords.length && rescuedAdded < wNRescuedAddMax; i += 1) {
                  const rw = neuralRescuedWords[i];
                  if (!inCandSet.has(rw) && scoredMap.has(rw)) {
                    candWords.push(rw);
                    candBaseScores.push(scoredMap.get(rw));
                    inCandSet.add(rw);
                    rescuedAdded += 1;
                  }
                }
                const candCount = candWords.length;
                const logits = scoreNeuralCandidates(
                  context.neuralLm,
                  qVec,
                  candWords,
                  neuralLangId,
                  neuralRuMorph,
                  wNTemp
                );

                // Определяем, насколько сильна текущая не-нейронная опора у лидера #1
                const topWord0 = candWords[0];
                const topIsHardProtected =
                  personalProtectedWords.has(topWord0) ||
                  starterTriWords.has(topWord0);
                const topIsProtected =
                  topIsHardProtected ||
                  bigramCtxWords.has(topWord0);
                const topHasStrongSem =
                  Boolean(semanticCtxVec && hasDistinctTopicWord) &&
                  computeSemanticBoost(
                    semanticCtxVec,
                    topWord0,
                    context.semanticEmbeddings,
                    neuralLangId,
                    neuralRuMorph
                  ) >= wNTopStrongSemMin;
                const richLeftCtx = leftWords.length >= 3;
                const weakSingleCtx = leftWords.length <= 1 && !hasDistinctTopicWord && prevPunct !== ',';

                // Адаптивная сила реранкера:
                // - при богатом 3+ словном контексте или чисто частотном лидере без опоры — даём нейросети высокий авторитет
                // - при 1-словном контексте без темы — действуем мягко, не ломая нейтральные фразы
                let maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_DEF_MAX_BOOST;
                let minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_DEF_MIN_PEN;
                let zGain = T9_WEIGHTS.PREFIX_NEURAL_DEF_ZGAIN;
                if (weakSingleCtx) {
                  maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_WEAK_MAX_BOOST;
                  minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_WEAK_MIN_PEN;
                  zGain = T9_WEIGHTS.PREFIX_NEURAL_WEAK_ZGAIN;
                } else if (len <= 2) {
                  if (richLeftCtx || (!topIsProtected && !topHasStrongSem)) {
                    maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_SHORT_OPEN_MAX_BOOST;
                    minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_SHORT_OPEN_MIN_PEN;
                    zGain = T9_WEIGHTS.PREFIX_NEURAL_SHORT_OPEN_ZGAIN;
                  } else {
                    maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_SHORT_GUARD_MAX_BOOST;
                    minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_SHORT_GUARD_MIN_PEN;
                    zGain = T9_WEIGHTS.PREFIX_NEURAL_SHORT_GUARD_ZGAIN;
                  }
                } else if (richLeftCtx) {
                  maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_RICH_MAX_BOOST;
                  minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_RICH_MIN_PEN;
                  zGain = T9_WEIGHTS.PREFIX_NEURAL_RICH_ZGAIN;
                }

                const mults = computeNeuralRerankMultipliers(logits, maxNeuralBoost, minNeuralPen, zGain);
                let protectedCap = Number.isFinite(protectedCtxScoreMin)
                  ? Math.floor(protectedCtxScoreMin * wNProtectedCapRatio)
                  : Infinity;
                if (personalProtectedWords.has(topWord0) && preRanked[0][1] > 0) {
                  protectedCap = Math.min(protectedCap, Math.floor(preRanked[0][1] * wNPersonalTopCapRatio));
                }

                // Находим лучшего нейро-кандидата среди валидных финалистов для мягкого floor при явном доминировании
                let bestNeuralIdx = -1;
                let bestNeuralLogit = -1e30;
                let secondNeuralLogit = -1e30;
                for (let i = 0; i < candCount; i += 1) {
                  const lv = logits[i];
                  if (!Number.isFinite(lv)) continue;
                  if (prevIsRu && ruTargetSlot && getRuGrammarMult(candWords[i]) < wNLeaderRuGrammarMin) continue;
                  if (lv > bestNeuralLogit) {
                    secondNeuralLogit = bestNeuralLogit;
                    bestNeuralLogit = lv;
                    bestNeuralIdx = i;
                  } else if (lv > secondNeuralLogit) {
                    secondNeuralLogit = lv;
                  }
                }
                const neuralMargin = bestNeuralIdx >= 0 && secondNeuralLogit > -1e20 ? bestNeuralLogit - secondNeuralLogit : 0;
                const gapOverTop0 = bestNeuralIdx > 0 && Number.isFinite(logits[0]) ? bestNeuralLogit - logits[0] : 0;
                const topSemBlocked =
                  topHasStrongSem &&
                  !(richLeftCtx &&
                    ((distinctTopicCount < 3 && gapOverTop0 >= wNSemUnblockFewTopicsGap) ||
                      (gapOverTop0 >= wNSemUnblockLargeGap && Number.isFinite(logits[0]) && logits[0] < wNSemUnblockTop0MaxLogit)));

                let maxUnprotectedNextSc = preRanked[0][1];
                let postTopIdx = 0;

                for (let i = 0; i < candCount; i += 1) {
                  const w = candWords[i];
                  const baseSc = candBaseScores[i];
                  let m = mults[i];
                  if (!Number.isFinite(m) || m === 1.0) continue;

                  // Безусловный приоритет личного словаря, Session Vocabulary и персональных N-грамм
                  if (personalProtectedWords.has(w)) {
                    if (m < 1.0) continue;
                    m = 1.0 + (m - 1.0) * wNPersonalPosDamp;
                  } else if (starterTriWords.has(w)) {
                    m = Math.max(wNStarterTriMinMult, Math.min(wNStarterTriMaxMult, m));
                  }

                  // Гармония с русской морфологией и сильным тематическим совпадением
                  if (prevIsRu && ruTargetSlot) {
                    const gMult = getRuGrammarMult(w);
                    if (m > 1.0) {
                      if (gMult < wNRuMorphBlockBelow) {
                        m = 1.0;
                      } else if (gMult < wNRuMorphDampBelow) {
                        m = 1.0 + (m - 1.0) * wNRuMorphDampFactor;
                      }
                    } else if (gMult >= wNRuMorphProtectAt) {
                      m = Math.max(wNRuMorphPenFloor, m);
                    }
                  }
                  if (semanticCtxVec && hasDistinctTopicWord) {
                    const sBoost = computeSemanticBoost(
                      semanticCtxVec,
                      w,
                      context.semanticEmbeddings,
                      neuralLangId,
                      neuralRuMorph
                    );
                    if (m < 1.0 && sBoost >= wNSemProtectAt) {
                      m = Math.max(wNSemPenFloor, m);
                    } else if (m > 1.0 && topHasStrongSem && distinctTopicCount >= 3 && sBoost < wNNonTopicSemMax) {
                      // Не даём нетематическому слову перебить лидера с сильным тематическим совпадением
                      m = Math.min(wNNonTopicBoostCap, m);
                    }
                    if (
                      i > 0 &&
                      leftWords.length <= 1 &&
                      topHasStrongSem &&
                      Number.isFinite(logits[0]) &&
                      Number.isFinite(logits[i]) &&
                      logits[i] - logits[0] < wNMicroLogitGuard &&
                      m > mults[0]
                    ) {
                      // При 1-словном контексте и сильном тематическом лидере не переворачиваем #1 по микро-разнице логитов
                      m = mults[0];
                    }
                  }

                  let nextSc = baseSc * m;

                  if (
                    !personalProtectedWords.has(w) &&
                    !starterTriWords.has(w) &&
                    Number.isFinite(protectedCap) &&
                    baseSc < preRanked[0][1] &&
                    nextSc > protectedCap
                  ) {
                    nextSc = Math.max(baseSc, protectedCap);
                  }
                  scoredMap.set(w, nextSc);
                  if (
                    nextSc > baseSc &&
                    m >= wNSourceMinMult &&
                    !personalProtectedWords.has(w) &&
                    sourceMap.get(w) !== 'userDict' &&
                    sourceMap.get(w) !== 'session'
                  ) {
                    sourceMap.set(w, 'neural');
                  }
                  if (!personalProtectedWords.has(w) && !starterTriWords.has(w) && nextSc > maxUnprotectedNextSc) {
                    maxUnprotectedNextSc = nextSc;
                    postTopIdx = i;
                  }
                }

                // Уверенный нейро-лидер при длинном контексте или значимом отрыве от пред-/пост-лидера #1
                // может преодолеть разрыв чистой частотности или слабой общей биграммы (напр. "pay the in" -> "invoice")
                if (bestNeuralIdx > 0) {
                  const bestW = candWords[bestNeuralIdx];
                  const bestBaseSc = candBaseScores[bestNeuralIdx];
                  const gapOverPostTop = Number.isFinite(logits[postTopIdx]) ? bestNeuralLogit - logits[postTopIdx] : gapOverTop0;
                  const canNeuralOverrideTop1 =
                    (!topIsProtected && (neuralMargin >= wNOverrideMarginMin || gapOverTop0 >= wNOverrideGapOpen)) ||
                    (richLeftCtx && gapOverTop0 >= wNOverrideGapRich);
                  if (
                    !weakSingleCtx &&
                    !topIsHardProtected &&
                    !topSemBlocked &&
                    canNeuralOverrideTop1 &&
                    gapOverPostTop >= wNOverridePostGap &&
                    !personalProtectedWords.has(bestW) &&
                    !starterTriWords.has(bestW)
                  ) {
                    const leadStrength = Math.max(neuralMargin, gapOverTop0);
                    let floorTarget = maxUnprotectedNextSc * (leadStrength >= wNOverrideStrongLead ? wNOverrideFloorStrong : wNOverrideFloorNormal);
                    if (Number.isFinite(protectedCap) && bestBaseSc < preRanked[0][1] && floorTarget > protectedCap) {
                      floorTarget = Math.max(bestBaseSc, protectedCap);
                    }
                    const curBestSc = scoredMap.get(bestW) || bestBaseSc;
                    if (floorTarget > curBestSc) {
                      scoredMap.set(bestW, floorTarget);
                      if (sourceMap.get(bestW) !== 'userDict' && sourceMap.get(bestW) !== 'session') {
                        sourceMap.set(bestW, 'neural');
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    const ranked = Array.from(scoredMap.entries()).sort((a, b) => b[1] - a[1]);
    const words = [];
    const scores = [];
    const sources = [];
    for (let i = 0; i < ranked.length && i < limit; i += 1) {
      const rw = ranked[i][0];
      words.push(rw);
      scores.push(ranked[i][1]);
      sources.push(sourceMap.get(rw) || '');
    }

    const bestFreq = ranked.length > 0 ? ranked[0][1] : 0;
    const bestWord = ranked.length > 0 ? ranked[0][0] : '';
    const secondFreq = ranked.length > 1 ? ranked[1][1] : 0;
    return { words, scores, sources, bestFreq, bestWord, secondFreq, semanticCtxVec, semanticLangId };
  }

  const FUZZY_PREFIX_KEY_NEIGHBORS = Object.create(null);
  const EN_FUZZY_PREFIX_SUBS = Object.freeze({
    a: ['e', 'o'],
    e: ['a', 'i'],
    i: ['e', 'y'],
    o: ['a', 'u'],
    u: ['o', 'e'],
    y: ['i'],
    c: ['s', 'k'],
    s: ['c', 'z'],
    z: ['s'],
    k: ['c'],
    f: ['v'],
    v: ['f']
  });

  function getFuzzyPrefixKeyNeighbors(lang) {
    if (!lang || !lang.id || !lang.keyPositions) return null;
    if (FUZZY_PREFIX_KEY_NEIGHBORS[lang.id]) {
      return FUZZY_PREFIX_KEY_NEIGHBORS[lang.id];
    }
    const posMap = lang.keyPositions;
    const keys = Object.keys(posMap);
    const neighbors = Object.create(null);
    const wMaxDist = T9_WEIGHTS.FUZZY_PREFIX_KEY_NEIGHBOR_MAX_DIST;
    const wMaxCount = T9_WEIGHTS.FUZZY_PREFIX_KEY_NEIGHBOR_MAX_COUNT;
    for (let i = 0; i < keys.length; i += 1) {
      const a = keys[i];
      if (lang.singleLangLowerRe && !lang.singleLangLowerRe.test(a)) continue;
      const list = [];
      for (let j = 0; j < keys.length; j += 1) {
        if (i === j) continue;
        const b = keys[j];
        if (lang.singleLangLowerRe && !lang.singleLangLowerRe.test(b)) continue;
        const d = getKeyDistance(a, b, lang);
        if (d <= wMaxDist) {
          list.push({ ch: b, d });
        }
      }
      list.sort((x, y) => x.d - y.d);
      neighbors[a] = list.slice(0, wMaxCount).map((x) => x.ch);
    }
    FUZZY_PREFIX_KEY_NEIGHBORS[lang.id] = neighbors;
    return neighbors;
  }

  function collectFuzzyPrefixMatches(index, normPrefix, lowerPrefix, limit, options, ctx) {
    if (!index || !normPrefix || normPrefix.length < T9_WEIGHTS.FUZZY_PREFIX_MIN_LEN || normPrefix.length > T9_WEIGHTS.FUZZY_PREFIX_MAX_LEN) {
      return { words: [], entries: [] };
    }

    const startedAt = performance.now();
    const lang = detectQueryLanguage(normPrefix, index.activeLangs);
    if (!lang) {
      return { words: [], entries: [] };
    }

    const opts = options || {};
    const context = ctx || {};
    const foldCfg = context.foldCfg || buildFoldConfig(context.registry);
    const settings = context.settings || {};
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const hyphenSupport =
      opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false;
    const priorityLang = opts.priorityLanguage || settings.priorityLanguage || 'auto';
    const prevLower = opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const prev2Lower = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    const wFpTopicMax = T9_WEIGHTS.PREFIX_TOPIC_MAX_WORDS;
    let topicSet = null;
    if (topicWords.length > 0) {
      topicSet = new Set();
      for (let i = 0; i < topicWords.length && i < wFpTopicMax; i += 1) {
        const tw = String(topicWords[i] || '').trim().toLowerCase();
        if (tw) topicSet.add(tw);
      }
    }

    const activeLangSet = index.activeLangSet || null;
    const learningEnabled = settings.learningEnabled !== false;
    const strictYoEnabled = yoMode === 'force';
    const foldEquivalence = yoMode !== 'off';
    const userDict = context.userDict || {};
    const userBoosts = context.userBoosts || {};
    const userBoostTimestamps = context.userBoostTimestamps || null;
    const ignoredWordsSet = context.ignoredWordsSet;
    const ruMorphFuzzy = context.ruMorph || null;
    const ruFuzzySlot =
      prevLower && lang.id === 'ru' && ruMorphFuzzy && typeof inferRuTargetSlot === 'function'
        ? inferRuTargetSlot(prev2Lower, prevLower, ruMorphFuzzy)
        : null;
    const nowMs =
      Number.isFinite(context.nowMs)
        ? context.nowMs
        : (Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now());
    const maxCheckedCandidates = T9_WEIGHTS.FUZZY_PREFIX_MAX_CHECKED_CANDIDATES;
    const emergencyTimeoutMs = T9_WEIGHTS.FUZZY_PREFIX_EMERGENCY_MS;
    let checkedCandidates = 0;
    const ctxLookup = prevLower
      ? buildQueryContextLookup(prev2Lower, prevLower, context, foldCfg, activeLangSet)
      : null;
    const dismissalBucket =
      context.dismissalsByPrefix && context.dismissalsByPrefix.size > 0
        ? context.dismissalsByPrefix.get(normPrefix) || null
        : null;

    const len = normPrefix.length;
    const maxVariants = T9_WEIGHTS.FUZZY_PREFIX_MAX_VARIANTS;
    const wCostTranspose = T9_WEIGHTS.FUZZY_PREFIX_COST_TRANSPOSE;
    const wCostDupDel = T9_WEIGHTS.FUZZY_PREFIX_COST_DUP_DELETE;
    const wCostSingleDel = T9_WEIGHTS.FUZZY_PREFIX_COST_SINGLE_DELETE;
    const wCostSubFirst = T9_WEIGHTS.FUZZY_PREFIX_COST_SUB_FIRST;
    const wCostSubInner = T9_WEIGHTS.FUZZY_PREFIX_COST_SUB_INNER;
    const wCostKeyNeighbor = T9_WEIGHTS.FUZZY_PREFIX_COST_KEY_NEIGHBOR;
    const wCostMissingChar = T9_WEIGHTS.FUZZY_PREFIX_COST_MISSING_CHAR;
    const wFpMinBaseFreq = T9_WEIGHTS.FUZZY_PREFIX_MIN_BASE_FREQ;
    const wFpRecencyHalfLife = T9_WEIGHTS.PREFIX_RECENCY_HALF_LIFE_DAYS;
    const wFpRecencyFloor = T9_WEIGHTS.PREFIX_RECENCY_FLOOR;
    const wFpUserTriMult = T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_TRI_MULT;
    const wFpUserTriFloor = T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_TRI_FLOOR;
    const wFpStarterTriMult = T9_WEIGHTS.FUZZY_PREFIX_CTX_STARTER_TRI_MULT;
    const wFpStarterTriFloor = T9_WEIGHTS.FUZZY_PREFIX_CTX_STARTER_TRI_FLOOR;
    const wFpCorpusTriMult = T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_TRI_MULT;
    const wFpCorpusTriFloor = T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_TRI_FLOOR;
    const wFpUserBiMult = T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_BI_MULT;
    const wFpUserBiFloor = T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_BI_FLOOR;
    const wFpStarterBiMult = T9_WEIGHTS.FUZZY_PREFIX_CTX_STARTER_BI_MULT;
    const wFpCorpusBiBase = T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_BI_BASE;
    const wFpCorpusBiCap = T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_BI_CAP;
    const wFpCorpusBiLog10 = T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_BI_LOG10;
    const wFpTopicMult = T9_WEIGHTS.FUZZY_PREFIX_TOPIC_MULT;
    const wFpTopicFloor = T9_WEIGHTS.FUZZY_PREFIX_TOPIC_FLOOR;
    const wFpEnArtPenMax = T9_WEIGHTS.PREFIX_GRAMMAR_EN_ART_PENALTY_MAX;
    const wFpGrammarPosDamp = T9_WEIGHTS.PREFIX_GRAMMAR_WITH_BI_POS_DAMP;
    const wFpGrammarNegFloor = T9_WEIGHTS.PREFIX_GRAMMAR_WITH_BI_NEG_FLOOR;
    const wFpEditPenFloor = T9_WEIGHTS.FUZZY_PREFIX_EDIT_PENALTY_FLOOR;
    const wFpEditPenSlope = T9_WEIGHTS.FUZZY_PREFIX_EDIT_PENALTY_SLOPE;
    const wFpGlobalDiscount = T9_WEIGHTS.FUZZY_PREFIX_GLOBAL_DISCOUNT;
    const wFpDirectSpanMax = T9_WEIGHTS.FUZZY_PREFIX_DIRECT_SPAN_MAX;
    const wFpScanCapTail = T9_WEIGHTS.FUZZY_PREFIX_SCAN_CAP_TAIL;
    const wFpScanCapPlain = T9_WEIGHTS.FUZZY_PREFIX_SCAN_CAP_PLAIN;
    const wFpTopKeep = T9_WEIGHTS.FUZZY_PREFIX_TOP_KEEP;
    const variants = [];
    const seenVariants = new Set([normPrefix]);

    function addVariant(prefixStr, cost) {
      if (variants.length >= maxVariants || !prefixStr || prefixStr.length < 3) return;
      if (seenVariants.has(prefixStr)) return;
      seenVariants.add(prefixStr);
      variants.push({ prefix: prefixStr, cost });
    }

    // 1. Соседние транспозиции ("ркеомен" -> "рекомен", "предолж" -> "предлож", "автмо" -> "автом").
    for (let i = 0; i < len - 1 && variants.length < maxVariants; i += 1) {
      if (normPrefix[i] !== normPrefix[i + 1]) {
        addVariant(
          normPrefix.slice(0, i) + normPrefix[i + 1] + normPrefix[i] + normPrefix.slice(i + 2),
          wCostTranspose
        );
      }
    }

    // 2. Удаление лишней буквы (дубли типа "результт" -> "результ", "reccom" -> "recom", затем одиночные).
    if (len >= 5) {
      for (let i = 1; i < len && variants.length < maxVariants; i += 1) {
        if (normPrefix[i] === normPrefix[i - 1]) {
          addVariant(normPrefix.slice(0, i) + normPrefix.slice(i + 1), wCostDupDel);
        }
      }
      for (let i = 1; i < len && variants.length < maxVariants; i += 1) {
        addVariant(normPrefix.slice(0, i) + normPrefix.slice(i + 1), wCostSingleDel);
      }
    }

    // 3. Фонетические/гласные замены и соседние клавиши ("прогром" -> "програм").
    for (let i = 0; i < len && variants.length < maxVariants; i += 1) {
      const ch = normPrefix[i];
      if (lang.id === 'ru') {
        const subRow = RU_SUB_COST_MAP[ch];
        if (subRow) {
          const repChars = Object.keys(subRow);
          for (let r = 0; r < repChars.length && variants.length < maxVariants; r += 1) {
            if (i === 0 && len < 5) continue;
            addVariant(normPrefix.slice(0, i) + repChars[r] + normPrefix.slice(i + 1), i === 0 ? wCostSubFirst : wCostSubInner);
          }
        }
      } else {
        const subList = EN_FUZZY_PREFIX_SUBS[ch];
        if (subList) {
          for (let r = 0; r < subList.length && variants.length < maxVariants; r += 1) {
            if (i === 0 && len < 5) continue;
            addVariant(normPrefix.slice(0, i) + subList[r] + normPrefix.slice(i + 1), i === 0 ? wCostSubFirst : wCostSubInner);
          }
        }
      }
    }

    const keyNeighbors = getFuzzyPrefixKeyNeighbors(lang);
    if (keyNeighbors) {
      for (let i = 1; i < len && variants.length < maxVariants; i += 1) {
        const list = keyNeighbors[normPrefix[i]];
        if (!list) continue;
        for (let r = 0; r < list.length && variants.length < maxVariants; r += 1) {
          addVariant(normPrefix.slice(0, i) + list[r] + normPrefix.slice(i + 1), wCostKeyNeighbor);
        }
      }
    }

    const scoredMap = new Map();

    function pickDisplayWord(word, normHint) {
      if (strictYoEnabled && (normHint !== undefined ? normHint === word : normalizeWithFold(word, foldCfg) === word)) {
        const yoForm = index.strictYoMap.get(word);
        if (yoForm && !Object.prototype.hasOwnProperty.call(userDict, word) && !isIgnored(yoForm, ignoredWordsSet)) {
          return yoForm;
        }
      }
      return word;
    }

    function considerFuzzyIdx(idx, editCost) {
      if (getWordLangId(index, idx) !== lang.id) return;
      const candNorm = index.norms[idx];
      if (!candNorm || candNorm.length < len + 1) return;
      const rawWord = index.words[idx];
      if (!hyphenSupport && rawWord.indexOf('-') !== -1) return;
      if (!foldEquivalence && rawWord.indexOf('ё') !== -1 && lowerPrefix.indexOf('ё') === -1) return;

      const displayWord = pickDisplayWord(rawWord, index.norms[idx]);
      if (displayWord === lowerPrefix || isIgnored(displayWord, ignoredWordsSet) || isIgnored(rawWord, ignoredWordsSet)) {
        return;
      }

      const baseFreq = index.freqs[idx];
      let boostCount = 0;
      let boostTs = 0;
      if (learningEnabled) {
        if (userBoosts[displayWord]) {
          boostCount = userBoosts[displayWord];
          boostTs = userBoostTimestamps ? (userBoostTimestamps[displayWord] || 0) : 0;
        } else if (userBoosts[rawWord]) {
          boostCount = userBoosts[rawWord];
          boostTs = userBoostTimestamps ? (userBoostTimestamps[rawWord] || 0) : 0;
        }
      }

      let ctxMatch = null;
      if (ctxLookup) {
        ctxMatch = lookupContextMatch(ctxLookup, displayWord, candNorm, foldCfg);
        if (!ctxMatch && rawWord !== displayWord) {
          ctxMatch = lookupContextMatch(ctxLookup, rawWord, null, foldCfg);
        }
      }
      const hasTopic = Boolean(topicSet && (topicSet.has(displayWord) || topicSet.has(rawWord)));
      if (baseFreq < wFpMinBaseFreq && boostCount <= 0 && !ctxMatch && !hasTopic) return;

      const prioMult = resolveWordLangPriorityWeight(lang.id, priorityLang);
      let score = (baseFreq + computeEffectiveBoostScore(boostCount, boostTs, nowMs)) * prioMult;
      if (ctxMatch) {
        if (ctxMatch.tier === 'user_trigram') {
          const recency = computeRecencyDecay(ctxMatch.updatedAt, wFpRecencyHalfLife, wFpRecencyFloor, nowMs);
          score = Math.max(score * wFpUserTriMult * recency, wFpUserTriFloor * recency);
        } else if (ctxMatch.tier === 'starter_trigram') {
          score = Math.max(score * wFpStarterTriMult, wFpStarterTriFloor);
        } else if (ctxMatch.tier === 'corpus_trigram') {
          score = Math.max(score * wFpCorpusTriMult, wFpCorpusTriFloor);
        } else if (ctxMatch.tier === 'user_bigram') {
          const recency = computeRecencyDecay(ctxMatch.updatedAt, wFpRecencyHalfLife, wFpRecencyFloor, nowMs);
          score = Math.max(score * wFpUserBiMult * recency, wFpUserBiFloor * recency);
        } else if (ctxMatch.tier === 'starter_bigram') {
          score *= wFpStarterBiMult;
        } else if (ctxMatch.tier === 'corpus_bigram') {
          score *= wFpCorpusBiBase + Math.min(wFpCorpusBiCap, Math.log10((ctxMatch.freq || 1) + 1) * wFpCorpusBiLog10);
        }
      }
      if (hasTopic) {
        score = Math.max(score * wFpTopicMult, wFpTopicFloor);
      }
      if (prevLower) {
        let ruG = getRuGrammarCaseMultiplier(prev2Lower, prevLower, displayWord);
        if (ruFuzzySlot && ruMorphFuzzy && typeof scoreRuSlotAgreement === 'function') {
          const m = scoreRuSlotAgreement(displayWord, ruFuzzySlot, ruMorphFuzzy);
          if (m !== 1) {
            ruG = (m > 1 && prevLower === 'по' && ruG > m) ? ruG : m;
          }
        }
        const gMult =
          ruG *
          getEnGrammarMultiplier(prev2Lower, prevLower, displayWord);
        if (!ctxMatch) {
          score *= gMult;
        } else if (ctxMatch.tier === 'corpus_bigram' || ctxMatch.tier === 'starter_bigram') {
          if (gMult !== 1) {
            if ((prevLower === 'a' || prevLower === 'an') && gMult < wFpEnArtPenMax) {
              score *= gMult;
            } else {
              score *= gMult > 1 ? 1 + (gMult - 1) * wFpGrammarPosDamp : Math.max(wFpGrammarNegFloor, gMult);
            }
          }
        }
      }

      const editPenalty = Math.max(wFpEditPenFloor, 1 - editCost * wFpEditPenSlope) * wFpGlobalDiscount;
      score *= editPenalty;

      if (dismissalBucket) {
        const dRec =
          dismissalBucket.get(displayWord) ||
          (rawWord !== displayWord ? dismissalBucket.get(rawWord) : null);
        if (dRec) {
          score *= computeDismissalMultiplier(dRec, nowMs);
        }
      }

      const prevScore = scoredMap.get(displayWord) || 0;
      if (score > prevScore) {
        scoredMap.set(displayWord, score);
      }
    }

    function probeRangeWithBudget(range, editCost, filterTail, filterAt) {
      const span = range.end - range.start;
      if (span <= 0 || checkedCandidates >= maxCheckedCandidates) return;
      if (span <= wFpDirectSpanMax && !filterTail) {
        for (let p = range.start; p < range.end; p += 1) {
          if (checkedCandidates >= maxCheckedCandidates) break;
          checkedCandidates += 1;
          considerFuzzyIdx(index.sortedIndices[p], editCost);
        }
        return;
      }
      const scanCap = filterTail ? Math.min(span, wFpScanCapTail) : Math.min(span, wFpScanCapPlain);
      const maxKeep = wFpTopKeep;
      const topIdx = [];
      const topFreq = [];
      let minFreq = -1;
      let minSlot = 0;

      for (let off = 0; off < scanCap; off += 1) {
        if (checkedCandidates >= maxCheckedCandidates) break;
        checkedCandidates += 1;
        const idx = index.sortedIndices[range.start + off];
        const f = index.freqs[idx];
        if (topIdx.length >= maxKeep && f <= minFreq) continue;
        if (getWordLangId(index, idx) !== lang.id) continue;
        const candNorm = index.norms[idx];
        if (filterTail) {
          if (candNorm.length < len + 2 || !candNorm.startsWith(filterTail, filterAt)) continue;
        } else if (candNorm.length < len + 1) {
          continue;
        }
        if (topIdx.length < maxKeep) {
          const slot = topIdx.length;
          topIdx.push(idx);
          topFreq.push(f);
          if (slot === 0 || f < minFreq) {
            minFreq = f;
            minSlot = slot;
          }
        } else {
          topIdx[minSlot] = idx;
          topFreq[minSlot] = f;
          minFreq = topFreq[0];
          minSlot = 0;
          for (let t = 1; t < maxKeep; t += 1) {
            if (topFreq[t] < minFreq) {
              minFreq = topFreq[t];
              minSlot = t;
            }
          }
        }
      }
      for (let i = 0; i < topIdx.length; i += 1) {
        considerFuzzyIdx(topIdx[i], editCost);
      }
    }

    for (let i = 0; i < variants.length; i += 1) {
      if (checkedCandidates >= maxCheckedCandidates) break;
      if ((i & 3) === 3 && performance.now() - startedAt > emergencyTimeoutMs) break;
      const v = variants[i];
      const range = findPrefixRange(index.norms, index.sortedIndices, v.prefix);
      if (range.end > range.start) {
        probeRangeWithBudget(range, v.cost, '', 0);
      }
    }

    // 4. Пропущенная буква внутри префикса ("инфом" -> "информ", "envirom" -> "environm").
    if (
      checkedCandidates < maxCheckedCandidates &&
      performance.now() - startedAt <= emergencyTimeoutMs &&
      scoredMap.size < limit * 2
    ) {
      const freqChars = lang.id === 'ru' ? 'оеаинтрс' : 'etaoinrs';
      const minSplit = Math.max(3, len - 3);
      for (let k = len - 1; k >= minSplit; k -= 1) {
        if (checkedCandidates >= maxCheckedCandidates || performance.now() - startedAt > emergencyTimeoutMs) break;
        const head = normPrefix.slice(0, k);
        const tail = normPrefix.slice(k);
        const range = findPrefixRange(index.norms, index.sortedIndices, head);
        const span = range.end - range.start;
        if (span <= 0) continue;
        if (span <= wFpScanCapTail) {
          probeRangeWithBudget(range, wCostMissingChar, tail, k + 1);
        } else {
          for (let c = 0; c < freqChars.length; c += 1) {
            if (checkedCandidates >= maxCheckedCandidates || performance.now() - startedAt > emergencyTimeoutMs) break;
            const probeStr = head + freqChars[c] + tail;
            const subRange = findPrefixRange(index.norms, index.sortedIndices, probeStr);
            if (subRange.end > subRange.start) {
              probeRangeWithBudget(subRange, wCostMissingChar, '', 0);
            }
          }
        }
      }
    }

    if (scoredMap.size === 0) {
      return { words: [], entries: [] };
    }

    const ranked = Array.from(scoredMap.entries()).sort((a, b) => b[1] - a[1]);
    const words = [];
    const entries = [];
    for (let i = 0; i < ranked.length && i < limit; i += 1) {
      words.push(ranked[i][0]);
      entries.push({ word: ranked[i][0], score: ranked[i][1] });
    }
    return { words, entries };
  }

  function getAggressivenessThresholds(level, wordLen) {
    const isShort = wordLen <= 4;
    if (level === 'soft') {
      return {
        minFreq: isShort ? T9_WEIGHTS.AGG_SOFT_MIN_FREQ_SHORT : T9_WEIGHTS.AGG_SOFT_MIN_FREQ_LONG,
        maxCost: isShort ? T9_WEIGHTS.AGG_SOFT_MAX_COST_SHORT : T9_WEIGHTS.AGG_SOFT_MAX_COST_LONG,
        highFreqMaxCost: isShort ? T9_WEIGHTS.AGG_SOFT_HIGH_FREQ_MAX_COST_SHORT : T9_WEIGHTS.AGG_SOFT_HIGH_FREQ_MAX_COST_LONG,
        autoMinScore: isShort ? T9_WEIGHTS.AGG_SOFT_AUTO_MIN_SCORE_SHORT : T9_WEIGHTS.AGG_SOFT_AUTO_MIN_SCORE_LONG,
        extraMinScore: T9_WEIGHTS.AGG_SOFT_EXTRA_MIN_SCORE,
        prefixDominanceFactor: T9_WEIGHTS.AGG_SOFT_PREFIX_DOM_FACTOR
      };
    }
    if (level === 'strict') {
      return {
        minFreq: isShort ? T9_WEIGHTS.AGG_STRICT_MIN_FREQ_SHORT : T9_WEIGHTS.AGG_STRICT_MIN_FREQ_LONG,
        maxCost: isShort ? T9_WEIGHTS.AGG_STRICT_MAX_COST_SHORT : T9_WEIGHTS.AGG_STRICT_MAX_COST_LONG,
        highFreqMaxCost: isShort ? T9_WEIGHTS.AGG_STRICT_HIGH_FREQ_MAX_COST_SHORT : T9_WEIGHTS.AGG_STRICT_HIGH_FREQ_MAX_COST_LONG,
        autoMinScore: isShort ? T9_WEIGHTS.AGG_STRICT_AUTO_MIN_SCORE_SHORT : T9_WEIGHTS.AGG_STRICT_AUTO_MIN_SCORE_LONG,
        extraMinScore: T9_WEIGHTS.AGG_STRICT_EXTRA_MIN_SCORE,
        prefixDominanceFactor: T9_WEIGHTS.AGG_STRICT_PREFIX_DOM_FACTOR
      };
    }
    return {
      minFreq: isShort ? T9_WEIGHTS.AGG_NORMAL_MIN_FREQ_SHORT : T9_WEIGHTS.AGG_NORMAL_MIN_FREQ_LONG,
      maxCost: isShort ? T9_WEIGHTS.AGG_NORMAL_MAX_COST_SHORT : T9_WEIGHTS.AGG_NORMAL_MAX_COST_LONG,
      highFreqMaxCost: isShort ? T9_WEIGHTS.AGG_NORMAL_HIGH_FREQ_MAX_COST_SHORT : T9_WEIGHTS.AGG_NORMAL_HIGH_FREQ_MAX_COST_LONG,
      autoMinScore: isShort ? T9_WEIGHTS.AGG_NORMAL_AUTO_MIN_SCORE_SHORT : T9_WEIGHTS.AGG_NORMAL_AUTO_MIN_SCORE_LONG,
      extraMinScore: T9_WEIGHTS.AGG_NORMAL_EXTRA_MIN_SCORE,
      prefixDominanceFactor: T9_WEIGHTS.AGG_NORMAL_PREFIX_DOM_FACTOR
    };
  }

  function resolveSplitPairWords(index, rawLeft, rawRight, activeLangId, strictYoEnabled, ctx, foldCfg) {
    const leftIdxs = lookupNormIndices(index, rawLeft);
    let rightLookupNorm = rawRight;
    let enAposRight = '';
    if (
      activeLangId === 'en' &&
      ctx.allowEnAposSplit &&
      Object.prototype.hasOwnProperty.call(EN_SPLIT_RIGHT_APOSTROPHE, rawRight)
    ) {
      enAposRight = EN_SPLIT_RIGHT_APOSTROPHE[rawRight];
      rightLookupNorm = enAposRight;
    }
    const rightIdxs = lookupNormIndices(index, rightLookupNorm);
    if (!leftIdxs || !rightIdxs) return null;

    const ignoredWordsSet = ctx.ignoredWordsSet;
    const hyphenSupport = ctx.hyphenSupport;
    const yoMode = ctx.yoMode;
    const ruMorph = ctx.ruMorph || null;
    const validLeft = [];
    const validRight = [];

    for (let i = 0; i < leftIdxs.length; i += 1) {
      const idx = leftIdxs[i];
      if (getWordLangId(index, idx) !== activeLangId) continue;
      const w = index.words[idx];
      if (yoMode === 'off' && w !== rawLeft) continue;
      if (!hyphenSupport && w.indexOf('-') !== -1) continue;
      if (isIgnored(w, ignoredWordsSet)) continue;
      validLeft.push({ word: w, freq: index.freqs[idx] });
    }

    for (let j = 0; j < rightIdxs.length; j += 1) {
      const idx = rightIdxs[j];
      if (getWordLangId(index, idx) !== activeLangId) continue;
      const w = index.words[idx];
      if (yoMode === 'off' && !enAposRight && w !== rawRight) continue;
      if (!hyphenSupport && w.indexOf('-') !== -1) continue;
      if (isIgnored(w, ignoredWordsSet)) continue;
      validRight.push({ word: w, freq: index.freqs[idx] });
    }

    if (validLeft.length === 0 || validRight.length === 0) return null;

    const wSplitMorphAgreeMin = T9_WEIGHTS.SPLIT_MORPH_AGREE_MIN;
    const wSplitBgMinFreq = T9_WEIGHTS.SPLIT_BG_MIN_FREQ;
    const wSplitEnAposLeftMin = T9_WEIGHTS.SPLIT_EN_APOS_LEFT_MIN_FREQ;
    const wSplitEnAposRightMin = T9_WEIGHTS.SPLIT_EN_APOS_RIGHT_MIN_FREQ;
    const wSplitMorphL1LeftMin = T9_WEIGHTS.SPLIT_MORPH_L1_LEFT_MIN_FREQ;
    const wSplitMorphL3LeftMin = T9_WEIGHTS.SPLIT_MORPH_L3_LEFT_MIN_FREQ;
    const wSplitMorphRightMin = T9_WEIGHTS.SPLIT_MORPH_RIGHT_MIN_FREQ;
    const wSplitPlainL1LeftMin = T9_WEIGHTS.SPLIT_PLAIN_L1_LEFT_MIN_FREQ;
    const wSplitPlainL1RightMin = T9_WEIGHTS.SPLIT_PLAIN_L1_RIGHT_MIN_FREQ;
    const wSplitPlainL2Min = T9_WEIGHTS.SPLIT_PLAIN_L2_MIN_FREQ;
    const wSplitPlainL3Min = T9_WEIGHTS.SPLIT_PLAIN_L3_MIN_FREQ;
    const wSplitPlainLongMin = T9_WEIGHTS.SPLIT_PLAIN_LONG_MIN_FREQ;
    const wSplitRankMinFreqW = T9_WEIGHTS.SPLIT_RANK_MIN_FREQ_WEIGHT;
    const wSplitRankGeomFreqW = T9_WEIGHTS.SPLIT_RANK_GEOM_FREQ_WEIGHT;
    const wSplitRankUserBg = T9_WEIGHTS.SPLIT_RANK_BONUS_USER_BG;
    const wSplitRankStarterBg = T9_WEIGHTS.SPLIT_RANK_BONUS_STARTER_BG;
    const wSplitRankCorpusBg = T9_WEIGHTS.SPLIT_RANK_BONUS_CORPUS_BG;
    const wSplitRankMorph = T9_WEIGHTS.SPLIT_RANK_BONUS_MORPH;
    const wSplitRankEnApos = T9_WEIGHTS.SPLIT_RANK_BONUS_EN_APOS;

    let bestPair = null;
    for (let i = 0; i < validLeft.length; i += 1) {
      let w1 = validLeft[i].word;
      const f1 = validLeft[i].freq;
      if (strictYoEnabled && normalizeWithFold(w1, foldCfg) === w1 && validLeft.length === 1) {
        const yo1 = index.strictYoMap.get(rawLeft);
        if (yo1 && !isIgnored(yo1, ignoredWordsSet)) w1 = yo1;
      }
      const leftSlot =
        activeLangId === 'ru' &&
        ruMorph &&
        typeof inferRuTargetSlot === 'function' &&
        typeof scoreRuSlotAgreement === 'function'
          ? inferRuTargetSlot('', w1, ruMorph)
          : null;
      const hasStrongLeftSlot = Boolean(leftSlot && leftSlot.strength === 'strong');

      for (let j = 0; j < validRight.length; j += 1) {
        let w2 = validRight[j].word;
        const f2 = validRight[j].freq;
        if (strictYoEnabled && normalizeWithFold(w2, foldCfg) === w2 && validRight.length === 1) {
          const yo2 = index.strictYoMap.get(rightLookupNorm);
          if (yo2 && !isIgnored(yo2, ignoredWordsSet)) w2 = yo2;
        }

        const bgType = getBigramMatchType(w1, w2, normalizeWithFold(w2, foldCfg), ctx, foldCfg);
        const morphConfirmed =
          !bgType &&
          hasStrongLeftSlot &&
          w2.length >= 3 &&
          scoreRuSlotAgreement(w2, leftSlot, ruMorph) >= wSplitMorphAgreeMin;
        const minF = Math.min(f1, f2);
        if (bgType) {
          if (minF < wSplitBgMinFreq) continue;
        } else if (enAposRight) {
          if (f1 < wSplitEnAposLeftMin || f2 < wSplitEnAposRightMin) continue;
        } else if (morphConfirmed) {
          if (rawLeft.length === 1) {
            if (f1 < wSplitMorphL1LeftMin || f2 < wSplitMorphRightMin) continue;
          } else if (rawLeft.length <= 3) {
            if (f1 < wSplitMorphL3LeftMin || f2 < wSplitMorphRightMin) continue;
          } else if (minF < wSplitMorphRightMin) {
            continue;
          }
        } else if (rawLeft.length === 1) {
          if (f1 < wSplitPlainL1LeftMin || f2 < wSplitPlainL1RightMin) continue;
        } else if (rawLeft.length <= 2 || rawRight.length <= 2) {
          if (minF < wSplitPlainL2Min) continue;
        } else if (rawLeft.length === 3 || rawRight.length === 3) {
          if (minF < wSplitPlainL3Min) continue;
        } else {
          if (minF < wSplitPlainLongMin) continue;
        }

        const rankVal =
          Math.log10(minF + 1) * wSplitRankMinFreqW +
          Math.log10(Math.sqrt(f1 * f2) + 1) * wSplitRankGeomFreqW +
          (bgType === 'user'
            ? wSplitRankUserBg
            : bgType === 'starter'
              ? wSplitRankStarterBg
              : bgType === 'corpus'
                ? wSplitRankCorpusBg
                : morphConfirmed
                  ? wSplitRankMorph
                  : enAposRight
                    ? wSplitRankEnApos
                    : 0);
        if (!bestPair || rankVal > bestPair.rankVal) {
          bestPair = { w1, w2, f1, f2, bgType, morphConfirmed: Boolean(morphConfirmed || enAposRight), rankVal };
        }
      }
    }

    return bestPair;
  }

  const RU_LAUGH_RE = /^(?:а?ха(?:ха)+х?|[пб]ха(?:ха)+х?|хе(?:хе)+х?|хи(?:хи)+х?|гы(?:гы)+|бу(?:га)+га+)$/;
  const EN_LAUGH_RE = /^(?:a?ha(?:ha)+h?|he(?:he)+h?|lo(?:lo)+l*|ja(?:ja)+j?)$/;
  const SINGLE_CHAR_REPEAT_RE = /^([а-яёa-z])\1{2,}$/;
  const STRETCHED_FILLER_RE =
    /^(?:п+ф+|х+м+|б+р+|т+с+|м+д+а+|у+г+у+|а+г+а+|о+г+о+|н+у+|ш+ш+|z+z+|h+m+|u+m+|u+h+|b+r+|s+h+)$/;
  const HAS_TRIPLE_CHAR_RE = /(.)\1{2,}/;

  function isLaughterOrInterjection(lowerWord) {
    if (!lowerWord || lowerWord.length < 3) return false;
    if (RU_LAUGH_RE.test(lowerWord) || EN_LAUGH_RE.test(lowerWord)) return true;
    if (SINGLE_CHAR_REPEAT_RE.test(lowerWord)) return true;
    if (HAS_TRIPLE_CHAR_RE.test(lowerWord) && STRETCHED_FILLER_RE.test(lowerWord)) return true;
    return false;
  }

  function isProtectedSlangWord(lowerWord, normWord, opts, ctx) {
    if (!lowerWord) return false;
    const context = ctx || {};
    const settings = context.settings || {};
    const protectSlang =
      opts && opts.protectSlang !== undefined
        ? opts.protectSlang !== false
        : settings.protectSlang !== false;
    if (!protectSlang) return false;

    if (isLaughterOrInterjection(lowerWord)) return true;

    if (context.slangWordsSet && context.slangWordsSet.has(lowerWord)) {
      return true;
    }
    const yoMode = (opts && opts.yoMode) || settings.yoMode || 'force';
    if (
      yoMode !== 'off' &&
      normWord &&
      context.slangWordsNormSet &&
      context.slangWordsNormSet.has(normWord)
    ) {
      return true;
    }
    return false;
  }

  function findFuzzyAndLayoutCandidates(index, lowerQuery, normQuery, bestPrefixFreq, options, ctx) {
    const opts = options || {};
    const context = ctx || {};
    const reg = getRegistry(context.registry);
    const foldCfg = context.foldCfg || buildFoldConfig(reg);
    const settings = context.settings || {};
    const userDict = context.userDict || {};
    const userDictEntries = context.userDictEntries || [];
    const userBoosts = context.userBoosts || {};
    const ignoredWordsSet = context.ignoredWordsSet;
    const learningEnabled = settings.learningEnabled !== false;

    const allowTypos = opts.allowTypos !== false;
    const allowLayout = opts.allowLayout !== false;
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const strictYoEnabled = yoMode === 'force' && opts.autoYo !== false;
    const foldEquivalence = yoMode !== 'off';
    const minAutoLen = Math.min(
      Math.max(Number(opts.minAutocorrectLength) || settings.minAutocorrectLength || 3, 2),
      5
    );
    const keyboardProximity =
      opts.keyboardProximity !== undefined
        ? opts.keyboardProximity !== false
        : settings.keyboardProximity !== false;
    const adaptiveAutocorrect =
      opts.adaptiveAutocorrect !== undefined
        ? opts.adaptiveAutocorrect !== false
        : settings.adaptiveAutocorrect !== false;
    const personalKeyDiscounts =
      adaptiveAutocorrect &&
      context.personalKeyDiscounts &&
      typeof context.personalKeyDiscounts === 'object'
        ? context.personalKeyDiscounts
        : null;
    const hyphenSupport =
      opts.hyphenSupport !== undefined
        ? opts.hyphenSupport !== false
        : settings.hyphenSupport !== false;
    const ignoreUppercase =
      opts.ignoreUppercase !== undefined
        ? Boolean(opts.ignoreUppercase)
        : settings.ignoreUppercase !== false;
    const priorityLang = opts.priorityLanguage || settings.priorityLanguage || 'auto';
    const layoutDirection = opts.layoutDirection || settings.layoutDirection || 'both';
    const aggressiveness = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const prevLower = opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const prev2Lower = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    const wFuzzyTopicMax = T9_WEIGHTS.PREFIX_TOPIC_MAX_WORDS;
    let topicSet = null;
    if (topicWords.length > 0) {
      topicSet = new Set();
      for (let i = 0; i < topicWords.length && i < wFuzzyTopicMax; i += 1) {
        const tw = String(topicWords[i] || '').trim().toLowerCase();
        if (tw) topicSet.add(tw);
      }
    }
    const activeLangSet = index && index.activeLangSet ? index.activeLangSet : null;
    const thresholds = getAggressivenessThresholds(aggressiveness, normQuery.length);

    const rawToken = opts.rawWord ? String(opts.rawWord).trim() : '';
    const isDoubleCapsToken = allowTypos && isAccidentalDoubleCaps(rawToken);
    const isMidSentenceCapitalized = isMidSentenceProperNoun(rawToken, prevLower);

    if (rawToken && ignoreUppercase && isProtectedUppercaseToken(rawToken)) {
      return { autocorrect: null, extras: [] };
    }

    if (
      (!allowTypos && !allowLayout && !strictYoEnabled) ||
      normQuery.length < minAutoLen ||
      isIgnored(lowerQuery, ignoredWordsSet) ||
      isProtectedSlangWord(lowerQuery, normQuery, opts, context)
    ) {
      return { autocorrect: null, extras: [] };
    }

    const inUser = isInUserDict(lowerQuery, normQuery, yoMode, context);
    const knownFreq = getBestKnownFrequency(index, lowerQuery, normQuery, yoMode);

    if (isDoubleCapsToken && (inUser || knownFreq >= T9_WEIGHTS.FUZZY_DOUBLE_CAPS_MIN_FREQ)) {
      let fixedWord = lowerQuery;
      if (
        strictYoEnabled &&
        normalizeWithFold(lowerQuery, foldCfg) === lowerQuery &&
        !Object.prototype.hasOwnProperty.call(userDict, lowerQuery)
      ) {
        const strictYoWord = index.strictYoMap.get(normQuery);
        if (strictYoWord && !isIgnored(strictYoWord, ignoredWordsSet)) {
          fixedWord = strictYoWord;
        }
      }
      if (!isIgnored(fixedWord, ignoredWordsSet)) {
        return {
          autocorrect: { word: fixedWord, reason: 'typo', freq: Math.max(knownFreq, USER_DICT_BASE_WEIGHT) },
          extras: [fixedWord]
        };
      }
    }

    let deferredStrictYoWord = '';
    if (
      strictYoEnabled &&
      normalizeWithFold(lowerQuery, foldCfg) === lowerQuery &&
      !Object.prototype.hasOwnProperty.call(userDict, lowerQuery)
    ) {
      const strictYoWord = index.strictYoMap.get(normQuery);
      if (strictYoWord && strictYoWord !== lowerQuery && !isIgnored(strictYoWord, ignoredWordsSet)) {
        const strictBaseFreq = prevLower ? getBestKnownFrequency(index, strictYoWord, normQuery, 'off') : 999999;
        if (prevLower && strictBaseFreq <= T9_WEIGHTS.FUZZY_STRICT_YO_DEFER_MAX_FREQ) {
          deferredStrictYoWord = strictYoWord;
        } else {
          return {
            autocorrect: { word: strictYoWord, reason: 'yo', freq: USER_DICT_BASE_WEIGHT },
            extras: []
          };
        }
      }
    }

    if (inUser) {
      return { autocorrect: null, extras: [] };
    }

    const sessionWordsList = Array.isArray(opts.sessionWords) ? opts.sessionWords : [];
    if (sessionWordsList.length > 0) {
      for (let i = 0; i < sessionWordsList.length && i < 24; i += 1) {
        const it = sessionWordsList[i];
        const sw = typeof it === 'string' ? it.trim() : (it && it.word ? String(it.word).trim() : '');
        if (!sw) continue;
        const swLower = sw.toLowerCase();
        const swNorm = foldEquivalence ? normalizeWithFold(swLower, foldCfg) : swLower;
        if (swLower === lowerQuery || swNorm === normQuery) {
          return { autocorrect: null, extras: [] };
        }
      }
    }

    if (allowTypos && Object.prototype.hasOwnProperty.call(CURATED_FUSED_CORRECTIONS, normQuery)) {
      let fusedTarget = CURATED_FUSED_CORRECTIONS[normQuery];
      if (hyphenSupport || fusedTarget.indexOf('-') === -1) {
        if (yoMode === 'off') fusedTarget = normalizeWithFold(fusedTarget, foldCfg);
        if (!isIgnored(fusedTarget, ignoredWordsSet)) {
          return {
            autocorrect: { word: fusedTarget, reason: 'typo', freq: USER_DICT_BASE_WEIGHT },
            extras: [fusedTarget]
          };
        }
      }
    }

    if (
      allowTypos &&
      aggressiveness !== 'soft' &&
      Object.prototype.hasOwnProperty.call(CURATED_FUSED_SMART_SPLITS, normQuery)
    ) {
      let smartFused = CURATED_FUSED_SMART_SPLITS[normQuery];
      if (hyphenSupport || smartFused.indexOf('-') === -1) {
        if (yoMode === 'off') smartFused = normalizeWithFold(smartFused, foldCfg);
        if (!isIgnored(smartFused.toLowerCase(), ignoredWordsSet) && !isAutocorrectSuppressed(lowerQuery, smartFused, context)) {
          return {
            autocorrect: { word: smartFused, reason: 'typo', freq: USER_DICT_BASE_WEIGHT },
            extras: [smartFused]
          };
        }
      }
    }

    const activeMatchEarly = detectQueryLanguage(normQuery, index.activeLangs);

    if (
      allowTypos &&
      activeMatchEarly &&
      activeMatchEarly.id === 'en' &&
      aggressiveness !== 'soft' &&
      typeof getEnContextualAutocorrectCandidate === 'function'
    ) {
      const enFix = getEnContextualAutocorrectCandidate(
        index,
        prev2Lower,
        prevLower,
        lowerQuery,
        normQuery,
        opts,
        context,
        foldCfg
      );
      if (enFix && enFix.word) {
        return {
          autocorrect: enFix,
          extras: [enFix.word]
        };
      }
    }

    // Специальные морфологические поправки для русского языка:
    // 1) Пропущенный мягкий знак в глаголах 2-го лица (-еш/-иш -> -ешь/-ишь)
    if (
      allowTypos &&
      activeMatchEarly &&
      activeMatchEarly.id === 'ru' &&
      normQuery.length >= 4 &&
      /(?:еш|иш)$/.test(normQuery)
    ) {
      const softHit = pickBestIndexedWordForLang(
        index,
        normQuery + 'ь',
        'ru',
        strictYoEnabled,
        yoMode,
        ignoredWordsSet,
        hyphenSupport,
        foldCfg,
        userDict
      );
      if (softHit && softHit.freq >= T9_WEIGHTS.FUZZY_RU_SOFTSIGN_MIN_FREQ && softHit.freq >= Math.max(knownFreq * T9_WEIGHTS.FUZZY_RU_SOFTSIGN_RATIO, T9_WEIGHTS.FUZZY_RU_SOFTSIGN_MIN_FREQ)) {
        return {
          autocorrect: { word: softHit.word, reason: 'typo', freq: softHit.freq },
          extras: [softHit.word]
        };
      }
    }

    // 2) Фонетическое -тса -> -тся/-ться
    if (
      allowTypos &&
      activeMatchEarly &&
      activeMatchEarly.id === 'ru' &&
      normQuery.length >= 5 &&
      /тса$/.test(normQuery)
    ) {
      const stem = normQuery.slice(0, -3);
      const preferInf = Boolean(prevLower && RU_INFINITIVE_TRIGGERS.has(prevLower));
      const primaryForm = stem + (preferInf ? 'ться' : 'тся');
      const fallbackForm = stem + (preferInf ? 'тся' : 'ться');
      const primaryHit = pickBestIndexedWordForLang(
        index,
        primaryForm,
        'ru',
        strictYoEnabled,
        yoMode,
        ignoredWordsSet,
        hyphenSupport,
        foldCfg,
        userDict
      );
      const wRuTsaMinFreq = T9_WEIGHTS.FUZZY_RU_TSA_MIN_FREQ;
      const chosenTsa =
        primaryHit && primaryHit.freq >= wRuTsaMinFreq
          ? primaryHit
          : pickBestIndexedWordForLang(
              index,
              fallbackForm,
              'ru',
              strictYoEnabled,
              yoMode,
              ignoredWordsSet,
              hyphenSupport,
              foldCfg,
              userDict
            );
      if (chosenTsa && chosenTsa.freq >= wRuTsaMinFreq) {
        return {
          autocorrect: { word: chosenTsa.word, reason: 'typo', freq: chosenTsa.freq },
          extras: [chosenTsa.word]
        };
      }
    }

    // 3) Контекстная проверка -ться <-> -тся после явных маркерных слов
    if (
      allowTypos &&
      prevLower &&
      activeMatchEarly &&
      activeMatchEarly.id === 'ru'
    ) {
      const wRuTsyaMinFreq = T9_WEIGHTS.FUZZY_RU_TSYA_MIN_FREQ;
      if (lowerQuery.endsWith('ться') && lowerQuery.length >= 6) {
        const shouldBeFinite =
          RU_STRICT_FINITE_SUBJECTS.has(prevLower) ||
          (RU_DATIVE_IMPERSONAL_SUBJECTS.has(prevLower) &&
            RU_DATIVE_IMPERSONAL_TSYA.has(lowerQuery) &&
            (!prev2Lower || !RU_INFINITIVE_TRIGGERS.has(prev2Lower)));
        if (shouldBeFinite) {
          const tsyaHit = pickBestIndexedWordForLang(
            index,
            normQuery.slice(0, -4) + 'тся',
            'ru',
            strictYoEnabled,
            yoMode,
            ignoredWordsSet,
            hyphenSupport,
            foldCfg,
            userDict
          );
          if (tsyaHit && tsyaHit.freq >= wRuTsyaMinFreq) {
            return {
              autocorrect: { word: tsyaHit.word, reason: 'context', freq: tsyaHit.freq },
              extras: [tsyaHit.word]
            };
          }
        }
      } else if (
        lowerQuery.endsWith('тся') &&
        lowerQuery.length >= 5 &&
        RU_STRICT_INF_TRIGGERS.has(prevLower)
      ) {
        const infHit = pickBestIndexedWordForLang(
          index,
          normQuery.slice(0, -3) + 'ться',
          'ru',
          strictYoEnabled,
          yoMode,
          ignoredWordsSet,
          hyphenSupport,
          foldCfg,
          userDict
        );
        if (infHit && infHit.freq >= wRuTsyaMinFreq) {
          return {
            autocorrect: { word: infHit.word, reason: 'context', freq: infHit.freq },
            extras: [infHit.word]
          };
        }
      }
    }

    // 4) Восстановление пропущенного дефиса в русских словах (чтото -> что-то, помоему -> по-моему)
    if (
      allowTypos &&
      hyphenSupport &&
      activeMatchEarly &&
      activeMatchEarly.id === 'ru' &&
      normQuery.length >= 4 &&
      normQuery.indexOf('-') === -1 &&
      knownFreq <= T9_WEIGHTS.FUZZY_RU_HYPHEN_KNOWN_MAX_FREQ
    ) {
      let bestHyphen = null;
      const minHyphenFreq = knownFreq > 0 ? T9_WEIGHTS.FUZZY_RU_HYPHEN_MIN_FREQ_KNOWN : T9_WEIGHTS.FUZZY_RU_HYPHEN_MIN_FREQ_UNKNOWN;
      const wHyphenKnownRatio = T9_WEIGHTS.FUZZY_RU_HYPHEN_KNOWN_RATIO;
      for (let k = 2; k <= normQuery.length - 2; k += 1) {
        const candNorm = normQuery.slice(0, k) + '-' + normQuery.slice(k);
        const hHit = pickBestIndexedWordForLang(
          index,
          candNorm,
          'ru',
          strictYoEnabled,
          yoMode,
          ignoredWordsSet,
          hyphenSupport,
          foldCfg,
          userDict
        );
        if (!hHit || hHit.freq < minHyphenFreq) continue;
        if (knownFreq > 0 && hHit.freq < knownFreq * wHyphenKnownRatio) continue;
        if (!bestHyphen || hHit.freq > bestHyphen.freq) {
          bestHyphen = hHit;
        }
      }
      if (bestHyphen) {
        return {
          autocorrect: { word: bestHyphen.word, reason: 'typo', freq: bestHyphen.freq },
          extras: [bestHyphen.word]
        };
      }
    }

    // Контекстная коррекция real-word опечаток (когда опечатка попала в другое реальное редкое слово,
    // например: "привет кок" -> "как", "как деда" -> "дела", "я туи" -> "тут", "how ate" -> "are").
    if (
      knownFreq > 0 &&
      allowTypos &&
      prevLower &&
      activeMatchEarly &&
      normQuery.length <= MAX_DP_LEN
    ) {
      const maxKnownFreq = aggressiveness === 'soft' ? T9_WEIGHTS.FUZZY_REALWORD_MAX_KNOWN_SOFT : T9_WEIGHTS.FUZZY_REALWORD_MAX_KNOWN_NORMAL;
      const minRatio =
        aggressiveness === 'soft'
          ? T9_WEIGHTS.FUZZY_REALWORD_MIN_RATIO_SOFT
          : aggressiveness === 'strict'
            ? T9_WEIGHTS.FUZZY_REALWORD_MIN_RATIO_STRICT
            : T9_WEIGHTS.FUZZY_REALWORD_MIN_RATIO_NORMAL;
      const maxCost =
        aggressiveness === 'soft'
          ? T9_WEIGHTS.FUZZY_REALWORD_MAX_COST_SOFT
          : aggressiveness === 'strict'
            ? T9_WEIGHTS.FUZZY_REALWORD_MAX_COST_STRICT
            : T9_WEIGHTS.FUZZY_REALWORD_MAX_COST_NORMAL;

      const existingCtxMatch = getContextMatchInfo(
        prev2Lower,
        prevLower,
        lowerQuery,
        normQuery,
        context,
        foldCfg,
        activeLangSet
      );
      const hasStrongExistingContext = Boolean(
        existingCtxMatch && !(existingCtxMatch.tier === 'user_bigram' && existingCtxMatch.freq < 2)
      );
      if (knownFreq <= maxKnownFreq && !hasStrongExistingContext) {
        const wRwUserTriCap = T9_WEIGHTS.FUZZY_REALWORD_USER_TRI_CAP;
        const wRwStarterTriCap = T9_WEIGHTS.FUZZY_REALWORD_STARTER_TRI_CAP;
        const wRwCorpusTriCap = T9_WEIGHTS.FUZZY_REALWORD_CORPUS_TRI_CAP;
        const wRwUserBiCap = T9_WEIGHTS.FUZZY_REALWORD_USER_BI_CAP;
        const wRwCorpusBiCap = T9_WEIGHTS.FUZZY_REALWORD_CORPUS_BI_CAP;
        const wRwTriHighRatio = T9_WEIGHTS.FUZZY_REALWORD_TRI_HIGH_RATIO;
        const wRwTriHighFreq = T9_WEIGHTS.FUZZY_REALWORD_TRI_HIGH_FREQ;
        const wRwTriHighMaxCost = T9_WEIGHTS.FUZZY_REALWORD_TRI_HIGH_MAX_COST;
        const wRwStrongExpectCost = T9_WEIGHTS.FUZZY_REALWORD_STRONG_EXPECT_COST;
        const wRwUserRatioFloor = T9_WEIGHTS.FUZZY_REALWORD_USER_RATIO_FLOOR;
        const wRwUserRatioDiv = T9_WEIGHTS.FUZZY_REALWORD_USER_RATIO_DIV;
        const wRwStrongRatioFloor = T9_WEIGHTS.FUZZY_REALWORD_STRONG_RATIO_FLOOR;
        const wRwStrongRatioMult = T9_WEIGHTS.FUZZY_REALWORD_STRONG_RATIO_MULT;
        const wRwMinCandStrong = T9_WEIGHTS.FUZZY_REALWORD_MIN_CAND_STRONG;
        const wRwMinCandNormal = T9_WEIGHTS.FUZZY_REALWORD_MIN_CAND_NORMAL;
        const wRwRankCostSlope = T9_WEIGHTS.FUZZY_REALWORD_RANK_COST_SLOPE;
        const wRwRankUserBonus = T9_WEIGHTS.FUZZY_REALWORD_RANK_USER_BONUS;
        const wRwRankTriBonus = T9_WEIGHTS.FUZZY_REALWORD_RANK_TRI_BONUS;

        const expectedNext = [];
        const seenCand = new Set();
        const pushExpect = (cand, isUser, count, isTrigram, isStarter) => {
          if (!cand || seenCand.has(cand)) return;
          seenCand.add(cand);
          expectedNext.push({ word: cand, isUser, count, isTrigram, isStarter: Boolean(isStarter) });
        };

        const prevNorm = normalizeWithFold(prevLower, foldCfg);
        if (prev2Lower) {
          const prev2Norm = normalizeWithFold(prev2Lower, foldCfg);
          const pairKey = `${prev2Lower}\t${prevLower}`;
          const pairNorm = `${prev2Norm}\t${prevNorm}`;
          const uTri = context.trigramsByPair && (context.trigramsByPair.get(pairKey) || (pairNorm !== pairKey ? context.trigramsByPair.get(pairNorm) : null));
          if (uTri) {
            for (let i = 0; i < uTri.length && i < wRwUserTriCap; i += 1) {
              pushExpect(uTri[i].next, true, uTri[i].count || 1, true, false);
            }
          }
          const sTri = context.starterTrigramsByPair && (context.starterTrigramsByPair.get(pairKey) || (context.starterTrigramsByNorm ? context.starterTrigramsByNorm.get(pairNorm) : null));
          if (sTri) {
            for (let i = 0; i < sTri.length && i < wRwStarterTriCap; i += 1) {
              pushExpect(sTri[i], false, 1, true, true);
            }
          }
          const cTri = context.corpusTrigramsByPair && (context.corpusTrigramsByPair.get(pairKey) || (context.corpusTrigramsByNorm ? context.corpusTrigramsByNorm.get(pairNorm) : null));
          if (cTri) {
            for (let i = 0; i < cTri.length && i < wRwCorpusTriCap; i += 1) {
              if (!activeLangSet || !cTri[i].lang || activeLangSet.has(cTri[i].lang)) {
                pushExpect(cTri[i].word, false, 1, true, false);
              }
            }
          }
        }

        const userBgBucket = context.bigramsByPrev && context.bigramsByPrev.get(prevLower);
        if (userBgBucket) {
          for (let i = 0; i < userBgBucket.length && i < wRwUserBiCap; i += 1) {
            pushExpect(userBgBucket[i].next, true, userBgBucket[i].count || 1, false, false);
          }
        }
        const starterBg =
          (context.starterBigramsByPrev && context.starterBigramsByPrev.get(prevLower)) ||
          (yoMode !== 'off' &&
            context.starterBigramsByNorm &&
            context.starterBigramsByNorm.get(prevNorm));
        if (starterBg) {
          for (let i = 0; i < starterBg.length; i += 1) {
            pushExpect(starterBg[i], false, 1, false, true);
          }
        }
        const corpusBg =
          context.corpusBigramsByPrev &&
          (context.corpusBigramsByPrev.get(prevLower) ||
            (yoMode !== 'off' &&
              context.corpusBigramsByNorm &&
              context.corpusBigramsByNorm.get(prevNorm)));
        if (corpusBg) {
          for (let i = 0; i < corpusBg.length && i < wRwCorpusBiCap; i += 1) {
            if (!activeLangSet || !corpusBg[i].lang || activeLangSet.has(corpusBg[i].lang)) {
              pushExpect(corpusBg[i].word, false, 1, false, false);
            }
          }
        }

        let bestContextCandidate = null;
        for (let i = 0; i < expectedNext.length; i += 1) {
          const item = expectedNext[i];
          const cand = item.word;
          if (cand === lowerQuery || isIgnored(cand, ignoredWordsSet)) continue;
          if (!hyphenSupport && cand.indexOf('-') !== -1) continue;
          const candNorm = normalizeWithFold(cand, foldCfg);
          if (candNorm === normQuery) continue;
          if (Math.abs(candNorm.length - normQuery.length) > 1) continue;

          const dl = computeWeightedDamerauLevenshtein(
            normQuery,
            candNorm,
            activeMatchEarly,
            keyboardProximity,
            1,
            personalKeyDiscounts
          );
          if (dl.edits !== 1) continue;

          const candFreq = getBestKnownFrequency(index, cand, candNorm, yoMode);
          const effectiveMaxCost =
            item.isTrigram && candFreq >= Math.max(knownFreq * wRwTriHighRatio, wRwTriHighFreq)
              ? Math.max(maxCost, wRwTriHighMaxCost)
              : maxCost;
          if (dl.cost > effectiveMaxCost) continue;
          const isStrongExpect = (item.isTrigram || item.isStarter) && dl.cost <= wRwStrongExpectCost;
          const effectiveRatio =
            item.isUser && item.count >= 2
              ? Math.max(wRwUserRatioFloor, minRatio / wRwUserRatioDiv)
              : isStrongExpect
                ? Math.max(wRwStrongRatioFloor, minRatio * wRwStrongRatioMult)
                : minRatio;
          const minCandFreq = isStrongExpect ? wRwMinCandStrong : wRwMinCandNormal;
          if (candFreq < Math.max(knownFreq * effectiveRatio, minCandFreq)) continue;

          let finalCand = cand;
          if (
            strictYoEnabled &&
            normalizeWithFold(finalCand, foldCfg) === finalCand &&
            !Object.prototype.hasOwnProperty.call(userDict, finalCand)
          ) {
            const yoVariant = index.strictYoMap.get(candNorm);
            if (yoVariant && !isIgnored(yoVariant, ignoredWordsSet)) {
              finalCand = yoVariant;
            }
          }

          const personalTieBonus =
            personalKeyDiscounts && dl.edits === 1 && normQuery.length === candNorm.length
              ? computePersonalAdjacentTieBonus(normQuery, candNorm, activeMatchEarly, keyboardProximity, personalKeyDiscounts)
              : 0;
          const rank =
            Math.log10(candFreq + 1) -
            dl.cost * wRwRankCostSlope +
            (item.isUser ? wRwRankUserBonus : 0) +
            (item.isTrigram ? wRwRankTriBonus : 0) +
            personalTieBonus;
          if (!bestContextCandidate || rank > bestContextCandidate.rank) {
            bestContextCandidate = { word: finalCand, freq: candFreq, rank };
          }
        }

        if (bestContextCandidate) {
          return {
            autocorrect: {
              word: bestContextCandidate.word,
              reason: 'context',
              freq: bestContextCandidate.freq
            },
            extras: [bestContextCandidate.word]
          };
        }
      }

      if (activeMatchEarly.id === 'ru' && aggressiveness !== 'soft' && !inUser) {
        const prepFix = getRuPrepositionalCaseCandidate(prev2Lower, prevLower, normQuery);
        if (prepFix && (!hasStrongExistingContext || prepFix.forceOverrideContext)) {
          const prepHit = pickBestIndexedWordForLang(
            index,
            prepFix.targetNorm,
            'ru',
            strictYoEnabled,
            yoMode,
            ignoredWordsSet,
            hyphenSupport,
            foldCfg,
            userDict
          );
          if (prepHit && prepHit.word !== lowerQuery && prepHit.freq >= prepFix.minFreq) {
            return {
              autocorrect: { word: prepHit.word, reason: 'context', freq: prepHit.freq },
              extras: [prepHit.word]
            };
          }
        }
        if (
          !existingCtxMatch &&
          !isMidSentenceCapitalized &&
          typeof getRuMorphCaseAutocorrectCandidate === 'function'
        ) {
          const morphFix = getRuMorphCaseAutocorrectCandidate(
            index,
            prev2Lower,
            prevLower,
            lowerQuery,
            normQuery,
            opts,
            context,
            foldCfg
          );
          if (morphFix && morphFix.word && morphFix.word !== lowerQuery) {
            return {
              autocorrect: { word: morphFix.word, reason: 'context', freq: morphFix.freq },
              extras: [morphFix.word]
            };
          }
        }
      }
    }

    if (deferredStrictYoWord) {
      return {
        autocorrect: { word: deferredStrictYoWord, reason: 'yo', freq: USER_DICT_BASE_WEIGHT },
        extras: []
      };
    }

    let overrideMode = false;
    let overrideMinRatio = 0;
    let overrideTrailingOnly = false;
    let overrideEnStrict = false;
    if (knownFreq > 0) {
      if (knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_RARE_MAX_FREQ) {
        overrideMode = true;
        overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_RARE_RATIO;
      } else if (knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_SHORT_MAX_FREQ && normQuery.length <= 4) {
        overrideMode = true;
        overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_SHORT_RATIO;
      } else if (activeMatchEarly && activeMatchEarly.id === 'en' && normQuery.length >= 5 && knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_EN_MAX_FREQ) {
        overrideMode = true;
        overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_EN_RATIO;
        overrideEnStrict = true;
      } else if (opts.isCommittedWord && normQuery.length >= 6 && knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_COMMIT_MAX_FREQ) {
        overrideMode = true;
        overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_COMMIT_RATIO;
        overrideTrailingOnly = true;
      } else if (
        opts.isCommittedWord &&
        activeMatchEarly &&
        activeMatchEarly.id === 'ru' &&
        normQuery.length >= 6 &&
        knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_RU_TAIL_MAX_FREQ &&
        /(?:тс|дн|ьн|чн|льк)$/.test(normQuery)
      ) {
        overrideMode = true;
        overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_RU_TAIL_RATIO;
        overrideTrailingOnly = true;
      } else {
        if (allowTypos && !inUser && activeMatchEarly && normQuery.length >= 6 && knownFreq <= T9_WEIGHTS.FUZZY_EARLY_COMPOUND_MAX_KNOWN) {
          const splitCtxEarly = {
            bigramsByPrev: context.bigramsByPrev,
            starterBigramsByPrev: context.starterBigramsByPrev,
            starterBigramsByNorm: context.starterBigramsByNorm,
            corpusBigramsByPrev: context.corpusBigramsByPrev,
            corpusBigramsByNorm: context.corpusBigramsByNorm,
            ignoredWordsSet,
            hyphenSupport,
            yoMode
          };
          const wEarlyCompMinPair = T9_WEIGHTS.FUZZY_EARLY_COMPOUND_MIN_PAIR;
          const wEarlyCompRatio = T9_WEIGHTS.FUZZY_EARLY_COMPOUND_RATIO;
          let bestCompound = null;
          for (let k = 2; k <= normQuery.length - 2; k += 1) {
            const pair = resolveSplitPairWords(
              index,
              normQuery.slice(0, k),
              normQuery.slice(k),
              activeMatchEarly.id,
              strictYoEnabled,
              splitCtxEarly,
              foldCfg
            );
            if (!pair || !pair.bgType) continue;
            const pairFreq = Math.min(pair.f1, pair.f2);
            if (pairFreq < wEarlyCompMinPair || pairFreq < knownFreq * wEarlyCompRatio) continue;
            if (!bestCompound || pairFreq > bestCompound.freq) {
              bestCompound = { word: `${pair.w1} ${pair.w2}`, freq: pairFreq };
            }
          }
          if (bestCompound) {
            return {
              autocorrect: {
                word: bestCompound.word,
                reason: 'typo',
                freq: bestCompound.freq
              },
              extras: [bestCompound.word]
            };
          }
        }
        if (
          allowLayout &&
          prevLower &&
          knownFreq <= T9_WEIGHTS.FUZZY_EARLY_LAYOUT_MAX_KNOWN &&
          activeMatchEarly &&
          activeMatchEarly.layoutSwitchTarget &&
          index.activeLangSet &&
          index.activeLangSet.has(activeMatchEarly.layoutSwitchTarget) &&
          isLayoutDirectionAllowed(activeMatchEarly.id, activeMatchEarly.layoutSwitchTarget, layoutDirection) &&
          activeMatchEarly.layoutLowerMap
        ) {
          const targetLangObj = reg && reg.languageMap ? reg.languageMap[activeMatchEarly.layoutSwitchTarget] : null;
          if (targetLangObj && targetLangObj.singleLangLowerRe.test(normalizeWithFold(prevLower, foldCfg))) {
            const converted = convertLayoutCaseAware(rawToken, lowerQuery, activeMatchEarly, reg);
            if (converted && !isIgnored(converted, ignoredWordsSet)) {
              const convNorm = normalizeWithFold(converted, foldCfg);
              const crossHit = pickBestIndexedWordForLang(
                index,
                convNorm,
                targetLangObj.id,
                strictYoEnabled,
                yoMode,
                ignoredWordsSet,
                hyphenSupport,
                foldCfg,
                userDict
              );
              if (crossHit && crossHit.freq >= T9_WEIGHTS.FUZZY_EARLY_LAYOUT_MIN_HIT && crossHit.freq >= knownFreq * T9_WEIGHTS.FUZZY_EARLY_LAYOUT_RATIO) {
                return {
                  autocorrect: { word: crossHit.word, reason: 'layout', freq: crossHit.freq },
                  extras: [crossHit.word]
                };
              }
            }
          }
        }
        return { autocorrect: null, extras: [] };
      }
    }

    const activeMatch = activeMatchEarly;
    const anyMatch =
      activeMatch ||
      detectQueryLanguage(normQuery, reg.languages) ||
      (allowLayout ? detectLayoutSourceLanguage(rawToken, lowerQuery, reg.languages) : null);
    if (!anyMatch) {
      return { autocorrect: null, extras: [] };
    }

    let layoutWord = null;
    let layoutPrefixWords = [];

    if (
      !overrideMode &&
      allowLayout &&
      anyMatch.layoutSwitchTarget &&
      index.activeLangSet &&
      index.activeLangSet.has(anyMatch.layoutSwitchTarget) &&
      isLayoutDirectionAllowed(anyMatch.id, anyMatch.layoutSwitchTarget, layoutDirection) &&
      anyMatch.layoutLowerMap
    ) {
      const converted = convertLayoutCaseAware(rawToken, lowerQuery, anyMatch, reg);
      if (converted && !isIgnored(converted, ignoredWordsSet)) {
        const convNorm = normalizeWithFold(converted, foldCfg);
        const exactLayoutIndices = lookupNormIndices(index, convNorm);
        if (exactLayoutIndices && exactLayoutIndices.length > 0) {
          const explicitExactIdx = converted !== convNorm ? findExactWordIndexByNorm(index, converted, convNorm) : -1;
          const idx = explicitExactIdx !== -1 ? explicitExactIdx : exactLayoutIndices[0];
          let layoutCandidateWord = index.words[idx];
          if (
            explicitExactIdx === -1 &&
            strictYoEnabled &&
            normalizeWithFold(layoutCandidateWord, foldCfg) === layoutCandidateWord &&
            index.strictYoMap.has(convNorm)
          ) {
            layoutCandidateWord = index.strictYoMap.get(convNorm);
          }
          if (!isIgnored(layoutCandidateWord, ignoredWordsSet) && (hyphenSupport || layoutCandidateWord.indexOf('-') === -1)) {
            layoutWord = {
              word: layoutCandidateWord,
              freq: index.freqs[idx],
              reason: 'layout'
            };
          }
        } else {
          const userEntry = userDict[converted];
          if (userEntry && !isIgnored(userEntry.word, ignoredWordsSet)) {
            layoutWord = {
              word: userEntry.word,
              freq: USER_DICT_BASE_WEIGHT,
              reason: 'layout'
            };
          } else {
            const targetLang = reg && reg.languageMap ? reg.languageMap[anyMatch.layoutSwitchTarget] : null;
            if (
              allowTypos &&
              targetLang &&
              convNorm.length >= 4 &&
              convNorm.length <= MAX_DP_LEN &&
              targetLang.singleLangLowerRe.test(convNorm)
            ) {
              const seenLayoutFuzzy = new Set();
              const probedLayoutHashes = new Set();
              let bestLayoutFuzzy = null;
              const layoutMaxCost = convNorm.length >= 5 ? T9_WEIGHTS.FUZZY_LAYOUT_MAX_COST_LONG : T9_WEIGHTS.FUZZY_LAYOUT_MAX_COST_SHORT;
              const wLayoutShortCost = T9_WEIGHTS.FUZZY_LAYOUT_MAX_COST_SHORT;
              const wLayoutLowFreqSplit = T9_WEIGHTS.FUZZY_LAYOUT_MIN_FREQ_SHORT;
              const wLayoutRankSlope = T9_WEIGHTS.FUZZY_LAYOUT_RANK_COST_SLOPE;
              const minLayoutFuzzyFreq =
                convNorm.length >= 8
                  ? T9_WEIGHTS.FUZZY_LAYOUT_MIN_FREQ_LEN8
                  : convNorm.length >= 6
                    ? T9_WEIGHTS.FUZZY_LAYOUT_MIN_FREQ_LEN6
                    : wLayoutLowFreqSplit;

              const evalLayoutFuzzyIdx = (idx) => {
                if (seenLayoutFuzzy.has(idx)) return;
                seenLayoutFuzzy.add(idx);
                if (getWordLangId(index, idx) !== targetLang.id) return;
                const candFreq = index.freqs[idx];
                if (candFreq < minLayoutFuzzyFreq) return;
                const rawW = index.words[idx];
                if (!hyphenSupport && rawW.indexOf('-') !== -1) return;
                const tNorm = !foldEquivalence ? rawW : index.norms[idx];
                if (!foldEquivalence && rawW !== tNorm) return;
                if (Math.abs(tNorm.length - convNorm.length) > 1) return;
                const dl = computeWeightedDamerauLevenshtein(convNorm, tNorm, targetLang, keyboardProximity, 1, personalKeyDiscounts);
                const effectiveLayoutMaxCost = candFreq < wLayoutLowFreqSplit ? Math.min(layoutMaxCost, wLayoutShortCost) : layoutMaxCost;
                if (dl.edits !== 1 || dl.cost > effectiveLayoutMaxCost) return;
                let finalW = rawW;
                if (
                  strictYoEnabled &&
                  normalizeWithFold(finalW, foldCfg) === finalW &&
                  !Object.prototype.hasOwnProperty.call(userDict, finalW)
                ) {
                  const yoV = index.strictYoMap.get(tNorm);
                  if (yoV) finalW = yoV;
                }
                if (isIgnored(finalW, ignoredWordsSet)) return;
                const rank = Math.log10(candFreq + 1) - dl.cost * wLayoutRankSlope;
                if (!bestLayoutFuzzy || rank > bestLayoutFuzzy.rank) {
                  bestLayoutFuzzy = { word: finalW, freq: candFreq, rank };
                }
              };

              const probeLayoutHash = (hash) => {
                if (probedLayoutHashes.has(hash)) return;
                probedLayoutHashes.add(hash);
                if (typeof index.delMap.getInto === 'function') {
                  const cnt = index.delMap.getInto(hash, DEL_BUCKET_BUF);
                  for (let b = 0; b < cnt; b += 1) {
                    evalLayoutFuzzyIdx(DEL_BUCKET_BUF[b]);
                  }
                  return;
                }
                const bucket = index.delMap.get(hash);
                if (bucket === undefined) return;
                if (typeof bucket === 'number') {
                  evalLayoutFuzzyIdx(bucket);
                } else {
                  for (let b = 0; b < bucket.length; b += 1) {
                    evalLayoutFuzzyIdx(bucket[b]);
                  }
                }
              };

              const probeLayoutStr = (str) => {
                if (!str) return;
                const idxs = lookupNormIndices(index, str);
                if (idxs) {
                  for (let m = 0; m < idxs.length; m += 1) evalLayoutFuzzyIdx(idxs[m]);
                }
                const pLen = str.length > SYMSPELL_PREFIX_LEN ? SYMSPELL_PREFIX_LEN : str.length;
                if (pLen >= 1) {
                  probeLayoutHash(hashSliceSkip(str, pLen, -1, -1));
                }
              };

              for (let i = 0; i < convNorm.length - 1; i += 1) {
                if (convNorm[i] === convNorm[i + 1]) continue;
                probeLayoutStr(convNorm.slice(0, i) + convNorm[i + 1] + convNorm[i] + convNorm.slice(i + 2));
              }
              const convPLen = convNorm.length > SYMSPELL_PREFIX_LEN ? SYMSPELL_PREFIX_LEN : convNorm.length;
              probeLayoutHash(hashSliceSkip(convNorm, convPLen, -1, -1));
              for (let j = 0; j < convPLen; j += 1) {
                if (j > 0 && convNorm[j] === convNorm[j - 1]) continue;
                probeLayoutHash(hashSliceSkip(convNorm, convPLen, j, -1));
              }
              for (let j = 0; j < convNorm.length; j += 1) {
                if (j > 0 && convNorm[j] === convNorm[j - 1]) continue;
                probeLayoutStr(convNorm.slice(0, j) + convNorm.slice(j + 1));
              }

              if (bestLayoutFuzzy) {
                layoutWord = {
                  word: bestLayoutFuzzy.word,
                  freq: bestLayoutFuzzy.freq,
                  reason: 'layout'
                };
              }
            }

            if (!layoutWord && bestPrefixFreq === 0) {
              const layoutPrefixes = collectPrefixMatches(
                index,
                convNorm,
                converted,
                4,
                { yoMode, hyphenSupport, priorityLanguage: priorityLang },
                context
              );
              layoutPrefixWords = layoutPrefixes.words;
            }
          }
        }
      }
    }

    const seenIdx = new Set();
    const fuzzyCandidates = [];
    const canFuzzyForLang = Boolean(activeMatch);
    const maxEdits = 2;
    const queryPhonKey =
      canFuzzyForLang && activeMatch.id === 'ru' && normQuery.length >= 3 ? ruPhoneticKey(normQuery) : '';
    const userBoostTimestamps = context.userBoostTimestamps || null;
    const nowMs =
      Number.isFinite(context.nowMs)
        ? context.nowMs
        : (Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now());
    const ctxLookup = prevLower
      ? buildQueryContextLookup(prev2Lower, prevLower, context, foldCfg, activeLangSet)
      : null;

    const wOvEnMinEffFreq = T9_WEIGHTS.FUZZY_OVERRIDE_EN_MIN_EFF_FREQ;
    const wOvEnKnownSplit = T9_WEIGHTS.FUZZY_OVERRIDE_EN_KNOWN_SPLIT;
    const wOvEnCostHighKnown = T9_WEIGHTS.FUZZY_OVERRIDE_EN_COST_HIGH_KNOWN;
    const wOvEnCostLowKnown = T9_WEIGHTS.FUZZY_OVERRIDE_EN_COST_LOW_KNOWN;
    const wOvMaxCost = T9_WEIGHTS.FUZZY_OVERRIDE_MAX_COST;
    const wOvLongMaxCost = T9_WEIGHTS.FUZZY_OVERRIDE_LONG_MAX_COST;
    const wLen3E2MaxCost = T9_WEIGHTS.FUZZY_LEN3_EDITS2_MAX_COST;
    const wLen3E2MinFreq = T9_WEIGHTS.FUZZY_LEN3_EDITS2_MIN_FREQ;
    const wLen4E2MaxCost = T9_WEIGHTS.FUZZY_LEN4_EDITS2_MAX_COST;
    const wLen4E2MinFreq = T9_WEIGHTS.FUZZY_LEN4_EDITS2_MIN_FREQ;
    const wShrink2MinFreq = T9_WEIGHTS.FUZZY_SHRINK2_MIN_FREQ;
    const wProperMaxCost = T9_WEIGHTS.FUZZY_PROPER_MAX_COST;
    const wProperMinFreq = T9_WEIGHTS.FUZZY_PROPER_MIN_FREQ;
    const wBgBonusUserTri = T9_WEIGHTS.FUZZY_BG_BONUS_USER_TRI;
    const wBgBonusStarterTri = T9_WEIGHTS.FUZZY_BG_BONUS_STARTER_TRI;
    const wBgBonusCorpusTri = T9_WEIGHTS.FUZZY_BG_BONUS_CORPUS_TRI;
    const wBgBonusUserBi = T9_WEIGHTS.FUZZY_BG_BONUS_USER_BI;
    const wBgBonusStarterBi = T9_WEIGHTS.FUZZY_BG_BONUS_STARTER_BI;
    const wBgBonusCorpusBi = T9_WEIGHTS.FUZZY_BG_BONUS_CORPUS_BI;
    const wCtxMultUserTri = T9_WEIGHTS.FUZZY_CTX_MULT_USER_TRI;
    const wCtxMultStarterTri = T9_WEIGHTS.FUZZY_CTX_MULT_STARTER_TRI;
    const wCtxMultCorpusTri = T9_WEIGHTS.FUZZY_CTX_MULT_CORPUS_TRI;
    const wCtxMultUserBi = T9_WEIGHTS.FUZZY_CTX_MULT_USER_BI;
    const wCtxMultStarterBi = T9_WEIGHTS.FUZZY_CTX_MULT_STARTER_BI;
    const wCtxMultCorpusBi = T9_WEIGHTS.FUZZY_CTX_MULT_CORPUS_BI;
    const wFuzzyTopicMaxCost = T9_WEIGHTS.FUZZY_TOPIC_MAX_COST;
    const wFuzzyTopicBonus = T9_WEIGHTS.FUZZY_TOPIC_BONUS;
    const wFuzzyGramPosCap = T9_WEIGHTS.FUZZY_GRAMMAR_POS_CAP;
    const wFuzzyGramPosScale = T9_WEIGHTS.FUZZY_GRAMMAR_POS_SCALE;
    const wFuzzyGramNegFloor = T9_WEIGHTS.FUZZY_GRAMMAR_NEG_FLOOR;
    const wFuzzyGramNegScale = T9_WEIGHTS.FUZZY_GRAMMAR_NEG_SCALE;
    const wPhonMinCost = T9_WEIGHTS.FUZZY_PHONETIC_MIN_COST;
    const wPhonMinFreq = T9_WEIGHTS.FUZZY_PHONETIC_MIN_FREQ;
    const wPhonBonus = T9_WEIGHTS.FUZZY_PHONETIC_BONUS;
    const wFirstSameBonus = T9_WEIGHTS.FUZZY_FIRST_SAME_BONUS;
    const wFirstSwapBonus = T9_WEIGHTS.FUZZY_FIRST_SWAP_BONUS;
    const wPrioLangBonus = T9_WEIGHTS.FUZZY_PRIO_LANG_BONUS;
    const wEnAposMinFreq = T9_WEIGHTS.FUZZY_EN_APOS_MIN_FREQ;
    const wEnAposBonus = T9_WEIGHTS.FUZZY_EN_APOS_BONUS;
    const wHighFreqCostThresh = T9_WEIGHTS.FUZZY_HIGH_FREQ_COST_THRESHOLD;
    const wScoreCostSlope = T9_WEIGHTS.FUZZY_SCORE_COST_SLOPE;
    const wGuardDistSameCost = T9_WEIGHTS.FUZZY_GUARD_DISTANT_SAME_COST;
    const wGuardDistSameMaxFreq = T9_WEIGHTS.FUZZY_GUARD_DISTANT_SAME_MAX_FREQ;
    const wGuardDistShortCost = T9_WEIGHTS.FUZZY_GUARD_DISTANT_SHORT_COST;
    const wGuardDistShortMaxFreq = T9_WEIGHTS.FUZZY_GUARD_DISTANT_SHORT_MAX_FREQ;
    const wGuardShrinkTinyMaxFreq = T9_WEIGHTS.FUZZY_GUARD_SHRINK_TINY_MAX_FREQ;
    const wGuardShortRewriteCost = T9_WEIGHTS.FUZZY_GUARD_SHORT_REWRITE_COST;
    const wGuardShortRewriteMaxFreq = T9_WEIGHTS.FUZZY_GUARD_SHORT_REWRITE_MAX_FREQ;
    const wLong12E1MaxCost = T9_WEIGHTS.FUZZY_LONG12_E1_MAX_COST;
    const wLong12E1MinFreq = T9_WEIGHTS.FUZZY_LONG12_E1_MIN_FREQ;
    const wLong12E1MinScore = T9_WEIGHTS.FUZZY_LONG12_E1_MIN_SCORE;
    const wLong10E1MaxCost = T9_WEIGHTS.FUZZY_LONG10_E1_MAX_COST;
    const wLong10E1MinFreq = T9_WEIGHTS.FUZZY_LONG10_E1_MIN_FREQ;
    const wLong10E1MinScore = T9_WEIGHTS.FUZZY_LONG10_E1_MIN_SCORE;
    const wLong12E2MaxCost = T9_WEIGHTS.FUZZY_LONG12_E2_MAX_COST;
    const wLong12E2MinScore = T9_WEIGHTS.FUZZY_LONG12_E2_MIN_SCORE;
    const wCtxAutoMaxCost = T9_WEIGHTS.FUZZY_CTX_AUTO_MAX_COST;
    const wCtxAutoMinFreq = T9_WEIGHTS.FUZZY_CTX_AUTO_MIN_FREQ;
    const wFirstPenShort = T9_WEIGHTS.FUZZY_FIRST_PENALTY_SHORT;
    const wFirstPenLong = T9_WEIGHTS.FUZZY_FIRST_PENALTY_LONG;
    const wRolloverBaseCost = T9_WEIGHTS.FUZZY_ROLLOVER_BASE_COST;

    function pushScoredCandidate(word, freq, adjCost, edits, langId, kindFlags, targetNormForPhon, personalTieBonus) {
      const boostVal = learningEnabled ? (userBoosts[word] || 0) : 0;
      const hasBoost = boostVal > 0;
      const boostTs = hasBoost && userBoostTimestamps ? (userBoostTimestamps[word] || 0) : 0;
      const effectiveFreq = freq + computeEffectiveBoostScore(boostVal, boostTs, nowMs);
      const candNorm = targetNormForPhon || normalizeWithFold(word, foldCfg);

      if (overrideMode) {
        const isMissingSingleTrailing =
          Boolean(opts.isCommittedWord) &&
          candNorm.length === normQuery.length + 1 &&
          candNorm.startsWith(normQuery);
        if (overrideTrailingOnly && !isMissingSingleTrailing) return;
        if (overrideEnStrict) {
          if (effectiveFreq < wOvEnMinEffFreq) return;
          if (adjCost > (knownFreq > wOvEnKnownSplit ? wOvEnCostHighKnown : wOvEnCostLowKnown)) return;
        } else {
          if (adjCost > wOvMaxCost) return;
          if (normQuery.length >= 6 && kindFlags !== 'phonetic' && !isMissingSingleTrailing && adjCost > wOvLongMaxCost) return;
        }
        if (effectiveFreq < knownFreq * overrideMinRatio) return;
      }

      if (normQuery.length === 3 && edits >= 2) {
        if (adjCost > wLen3E2MaxCost || effectiveFreq < wLen3E2MinFreq) return;
      }
      if (normQuery.length === 4 && edits >= 2 && !kindFlags) {
        if (adjCost > wLen4E2MaxCost || (effectiveFreq < wLen4E2MinFreq && !hasBoost)) return;
      }
      if (edits >= 2 && normQuery.length - word.length >= 2 && kindFlags !== 'collapsed') {
        if (effectiveFreq < wShrink2MinFreq && !hasBoost) return;
      }
      if (word.length <= 2 && normQuery.length > word.length && kindFlags !== 'collapsed') {
        return;
      }

      const ctxMatch = ctxLookup ? lookupContextMatch(ctxLookup, word, candNorm, foldCfg) : null;
      if (isMidSentenceCapitalized && !hasBoost && !ctxMatch && (adjCost > wProperMaxCost || effectiveFreq < wProperMinFreq)) {
        return;
      }
      const bgBonus = !ctxMatch
        ? 0
        : ctxMatch.tier === 'user_trigram'
          ? wBgBonusUserTri
          : ctxMatch.tier === 'starter_trigram'
            ? wBgBonusStarterTri
            : ctxMatch.tier === 'corpus_trigram'
              ? wBgBonusCorpusTri
              : ctxMatch.tier === 'user_bigram'
                ? wBgBonusUserBi
                : ctxMatch.tier === 'starter_bigram'
                  ? wBgBonusStarterBi
                  : wBgBonusCorpusBi;
      const contextMult = !ctxMatch
        ? 1
        : ctxMatch.tier === 'user_trigram'
          ? wCtxMultUserTri
          : ctxMatch.tier === 'starter_trigram'
            ? wCtxMultStarterTri
            : ctxMatch.tier === 'corpus_trigram'
              ? wCtxMultCorpusTri
              : ctxMatch.tier === 'user_bigram'
                ? wCtxMultUserBi
                : ctxMatch.tier === 'starter_bigram'
                  ? wCtxMultStarterBi
                  : wCtxMultCorpusBi;
      const topicBonus = topicSet && adjCost <= wFuzzyTopicMaxCost && topicSet.has(word) ? wFuzzyTopicBonus : 0;

      let grammarBonus = 0;
      let grammarMult = 1;
      if (prevLower && langId === 'ru') {
        grammarMult = getRuGrammarCaseMultiplier(prev2Lower, prevLower, word);
        if (grammarMult > 1) {
          grammarBonus = Math.min(wFuzzyGramPosCap, Math.log10(grammarMult) * wFuzzyGramPosScale);
        } else if (grammarMult < 1) {
          grammarBonus = Math.max(wFuzzyGramNegFloor, Math.log10(grammarMult) * wFuzzyGramNegScale);
        }
      }

      const isPhoneticIdentity =
        Boolean(queryPhonKey) &&
        (edits >= 2 || adjCost >= wPhonMinCost) &&
        effectiveFreq >= wPhonMinFreq &&
        targetNormForPhon &&
        ruPhoneticKey(targetNormForPhon) === queryPhonKey;
      const phoneticBonus = isPhoneticIdentity ? wPhonBonus : 0;

      const sameFirst = normQuery[0] === word[0] || normalizeWithFold(normQuery[0], foldCfg) === normalizeWithFold(word[0], foldCfg);
      const firstTwoSwap =
        normQuery.length >= 2 &&
        word.length >= 2 &&
        normQuery[0] === normalizeWithFold(word[1], foldCfg) &&
        normQuery[1] === normalizeWithFold(word[0], foldCfg);
      const firstBonus = sameFirst ? wFirstSameBonus : firstTwoSwap ? wFirstSwapBonus : 0;
      const prioBonus = priorityLang !== 'auto' && langId === priorityLang ? wPrioLangBonus : 0;
      const apostropheExactBonus =
        langId === 'en' &&
        edits === 1 &&
        candNorm.length === normQuery.length + 1 &&
        candNorm.indexOf("'") !== -1 &&
        candNorm.replace("'", '') === normQuery &&
        effectiveFreq >= wEnAposMinFreq
          ? wEnAposBonus
          : 0;
      const tieBonus = Number(personalTieBonus) || 0;

      const costLimit =
        effectiveFreq >= wHighFreqCostThresh || ctxMatch ? thresholds.highFreqMaxCost : thresholds.maxCost;
      if (adjCost > costLimit && !hasBoost) return;

      const score =
        Math.log10(effectiveFreq + 1) +
        firstBonus +
        prioBonus +
        bgBonus +
        grammarBonus +
        topicBonus +
        phoneticBonus +
        apostropheExactBonus +
        tieBonus -
        adjCost * wScoreCostSlope;
      if (!hasBoost && !ctxMatch && score < thresholds.extraMinScore) return;

      const protectSlangOpt =
        opts.protectSlang !== undefined ? opts.protectSlang !== false : settings.protectSlang !== false;
      const isDistantUnseenSubstitution =
        protectSlangOpt &&
        aggressiveness !== 'strict' &&
        !hasBoost &&
        !ctxMatch &&
        edits === 1 &&
        ((candNorm.length === normQuery.length &&
          normQuery.length >= 4 &&
          normQuery.length <= 6 &&
          adjCost >= wGuardDistSameCost &&
          effectiveFreq < wGuardDistSameMaxFreq) ||
          (normQuery.length <= 5 &&
            candNorm.length < normQuery.length &&
            adjCost >= wGuardDistShortCost &&
            effectiveFreq < wGuardDistShortMaxFreq));
      const isAggressiveShrinkToTiny =
        protectSlangOpt &&
        aggressiveness !== 'strict' &&
        !hasBoost &&
        !ctxMatch &&
        edits >= 2 &&
        normQuery.length - candNorm.length >= 2 &&
        candNorm.length <= 3 &&
        kindFlags !== 'collapsed' &&
        effectiveFreq < wGuardShrinkTinyMaxFreq;
      const isOverAggressiveShortRewrite =
        protectSlangOpt &&
        aggressiveness !== 'strict' &&
        !hasBoost &&
        !ctxMatch &&
        normQuery.length <= 4 &&
        edits >= 2 &&
        (kindFlags === 'phonetic' || adjCost >= wGuardShortRewriteCost) &&
        effectiveFreq < wGuardShortRewriteMaxFreq;

      let effectiveMinFreq = thresholds.minFreq;
      let effectiveAutoMinScore = thresholds.autoMinScore;
      if (normQuery.length >= 10 && aggressiveness !== 'soft') {
        if (normQuery.length >= 12 && edits === 1 && adjCost <= wLong12E1MaxCost) {
          effectiveMinFreq = Math.min(effectiveMinFreq, wLong12E1MinFreq);
          effectiveAutoMinScore = Math.min(effectiveAutoMinScore, wLong12E1MinScore);
        } else if (edits === 1 && adjCost <= wLong10E1MaxCost) {
          effectiveMinFreq = Math.min(effectiveMinFreq, wLong10E1MinFreq);
          effectiveAutoMinScore = Math.min(effectiveAutoMinScore, wLong10E1MinScore);
        } else if (edits >= 2 && normQuery.length >= 12 && adjCost <= wLong12E2MaxCost) {
          effectiveAutoMinScore = Math.min(effectiveAutoMinScore, wLong12E2MinScore);
        }
      }

      const canAutocorrect =
        !isDistantUnseenSubstitution &&
        !isAggressiveShrinkToTiny &&
        !isOverAggressiveShortRewrite &&
        (hasBoost ||
          Boolean(ctxMatch && adjCost <= wCtxAutoMaxCost && effectiveFreq >= wCtxAutoMinFreq) ||
          (effectiveFreq >= effectiveMinFreq && score >= effectiveAutoMinScore));

      fuzzyCandidates.push({
        word,
        freq: effectiveFreq,
        contextFreq: effectiveFreq * contextMult * Math.max(1, grammarMult),
        hasBigram: Boolean(ctxMatch),
        score,
        canAutocorrect,
        edits,
        adjCost
      });
    }

    function scoreTargetWord(rawWord, targetNorm, freq, langId, sourceKind) {
      if (!hyphenSupport && rawWord.indexOf('-') !== -1) return;
      const maxLenEdits = sourceKind === 'phonetic' ? 3 : maxEdits;
      if (Math.abs(targetNorm.length - normQuery.length) > maxLenEdits) return;

      const dl = computeWeightedDamerauLevenshtein(
        normQuery,
        targetNorm,
        activeMatch,
        keyboardProximity,
        maxLenEdits,
        personalKeyDiscounts
      );
      if (dl.edits === 0 || dl.edits > maxLenEdits) return;

      const sameFirst = normQuery[0] === targetNorm[0];
      const firstTwoSwap =
        normQuery.length >= 2 &&
        targetNorm.length >= 2 &&
        normQuery[0] === targetNorm[1] &&
        normQuery[1] === targetNorm[0];
      const firstPenalty = sameFirst || firstTwoSwap ? 0 : normQuery.length <= 4 ? wFirstPenShort : wFirstPenLong;
      let adjCost = dl.cost + firstPenalty;
      let effKindFlags = sourceKind || '';
      if (dl.edits === 2 && isOneCharShift2(normQuery, targetNorm)) {
        adjCost = wRolloverBaseCost + firstPenalty;
        effKindFlags = effKindFlags || 'rollover';
      }

      let word = rawWord;
      if (
        strictYoEnabled &&
        normalizeWithFold(word, foldCfg) === word &&
        !Object.prototype.hasOwnProperty.call(userDict, word)
      ) {
        const yoVariant = index.strictYoMap.get(targetNorm);
        if (yoVariant) word = yoVariant;
      }
      if (isIgnored(word, ignoredWordsSet) || isIgnored(rawWord, ignoredWordsSet)) return;

      const personalTieBonus =
        personalKeyDiscounts && dl.edits === 1 && normQuery.length === targetNorm.length
          ? computePersonalAdjacentTieBonus(normQuery, targetNorm, activeMatch, keyboardProximity, personalKeyDiscounts)
          : 0;
      pushScoredCandidate(word, freq, adjCost, dl.edits, langId, effKindFlags, targetNorm, personalTieBonus);
    }

    function evaluateIndex(idx, sourceKind) {
      if (seenIdx.has(idx)) return;
      seenIdx.add(idx);
      const rawWord = index.words[idx];
      const targetNorm = !foldEquivalence ? rawWord : index.norms[idx];
      if (!foldEquivalence && rawWord !== targetNorm) return;
      scoreTargetWord(rawWord, targetNorm, index.freqs[idx], getWordLangId(index, idx), sourceKind);
    }

    if (allowTypos && canFuzzyForLang && normQuery.length <= MAX_DP_LEN) {
      const probedHashes = new Set();

      function probeDelHash(hash) {
        if (probedHashes.has(hash)) return;
        probedHashes.add(hash);
        if (typeof index.delMap.getInto === 'function') {
          const cnt = index.delMap.getInto(hash, DEL_BUCKET_BUF);
          for (let b = 0; b < cnt; b += 1) {
            evaluateIndex(DEL_BUCKET_BUF[b], '');
          }
          return;
        }
        const bucket = index.delMap.get(hash);
        if (bucket === undefined) return;
        if (typeof bucket === 'number') {
          evaluateIndex(bucket, '');
        } else {
          for (let b = 0; b < bucket.length; b += 1) {
            evaluateIndex(bucket[b], '');
          }
        }
      }

      function probeExactString(str, collapsedCost) {
        if (!str) return;
        const matches = lookupNormIndices(index, str);
        if (matches) {
          for (let m = 0; m < matches.length; m += 1) {
            const idx = matches[m];
            if (collapsedCost !== undefined) {
              if (seenIdx.has(idx)) continue;
              seenIdx.add(idx);
              let word = index.words[idx];
              if (strictYoEnabled && normalizeWithFold(word, foldCfg) === word && !Object.prototype.hasOwnProperty.call(userDict, word)) {
                const yoV = index.strictYoMap.get(index.norms[idx]);
                if (yoV) word = yoV;
              }
              if (!isIgnored(word, ignoredWordsSet) && (hyphenSupport || word.indexOf('-') === -1)) {
                pushScoredCandidate(word, index.freqs[idx], collapsedCost, 1, getWordLangId(index, idx), 'collapsed');
              }
            } else {
              evaluateIndex(idx, '');
            }
          }
        }
      }

      function probeStringAndPrefixHash(str) {
        probeExactString(str);
        if (str.length >= 1) {
          const pLen = str.length > SYMSPELL_PREFIX_LEN ? SYMSPELL_PREFIX_LEN : str.length;
          probeDelHash(hashSliceSkip(str, pLen, -1, -1));
        }
      }

      // A) Сжатие залипших букв (3+ подряд -> 1 и 2 буквы).
      if (/(.)\1{2,}/.test(normQuery)) {
        const wCollapsedCost = T9_WEIGHTS.FUZZY_COLLAPSED_REPEAT_COST;
        const col1 = normQuery.replace(/(.)\1{2,}/g, '$1');
        const col2 = normQuery.replace(/(.)\1{2,}/g, '$1$1');
        if (col1.length >= 2) {
          probeExactString(col1, wCollapsedCost);
          if (col1.length > SYMSPELL_PREFIX_LEN) {
            probeDelHash(hashSliceSkip(col1, SYMSPELL_PREFIX_LEN, -1, -1));
          } else if (col1.length >= 3) {
            for (let j = 0; j < col1.length; j += 1) {
              probeDelHash(hashSliceSkip(col1, col1.length, j, -1));
            }
          }
        }
        if (col2 !== col1 && col2.length >= 3) {
          probeExactString(col2, wCollapsedCost);
        }
      }

      // B) Симметричный SymSpell (prefixLength = 7, d <= 2 + полная перепроверка DP).
      probeStringAndPrefixHash(normQuery);

      for (let i = 0; i < normQuery.length - 1; i += 1) {
        if (normQuery[i] === normQuery[i + 1]) continue;
        const swapped =
          normQuery.slice(0, i) + normQuery[i + 1] + normQuery[i] + normQuery.slice(i + 2);
        probeExactString(swapped);
      }

      if (normQuery.length > SYMSPELL_PREFIX_LEN) {
        for (let j = 0; j < SYMSPELL_PREFIX_LEN; j += 1) {
          if (j > 0 && normQuery[j] === normQuery[j - 1]) continue;
          probeDelHash(hashSliceSkip(normQuery, SYMSPELL_PREFIX_LEN, j, -1));
          for (let k = j + 1; k < SYMSPELL_PREFIX_LEN; k += 1) {
            if (k > j + 1 && normQuery[k] === normQuery[k - 1]) continue;
            probeDelHash(hashSliceSkip(normQuery, SYMSPELL_PREFIX_LEN, j, k));
          }
        }
      }

      for (let j = 0; j < normQuery.length; j += 1) {
        if (j > 0 && normQuery[j] === normQuery[j - 1]) continue;
        const s1 = normQuery.slice(0, j) + normQuery.slice(j + 1);
        probeStringAndPrefixHash(s1);
      }

      if (normQuery.length >= 3) {
        const qP = Math.min(normQuery.length, SYMSPELL_PREFIX_LEN + 2);
        for (let j = 0; j < qP; j += 1) {
          if (j > 0 && normQuery[j] === normQuery[j - 1]) continue;
          for (let k = j + 1; k < qP; k += 1) {
            if (k > j + 1 && normQuery[k] === normQuery[k - 1]) continue;
            const s2 = normQuery.slice(0, j) + normQuery.slice(j + 1, k) + normQuery.slice(k + 1);
            probeStringAndPrefixHash(s2);
          }
        }
      }

      // B2) Скан хвоста длинных слов (>= 8 букв) по префиксному диапазону,
      // чтобы не терять редкие/длинные формы за пределами SymSpell-квоты.
      if (normQuery.length >= 8) {
        const scanLongPrefixRange = (prefixStr, maxSpan) => {
          const range = findPrefixRange(index.norms, index.sortedIndices, prefixStr);
          const span = range.end - range.start;
          if (span <= 0 || span > maxSpan) return;
          for (let p = range.start; p < range.end; p += 1) {
            const idx = index.sortedIndices[p];
            if (getWordLangId(index, idx) !== activeMatch.id) continue;
            if (Math.abs(index.norms[idx].length - normQuery.length) > 2) continue;
            evaluateIndex(idx, '');
          }
        };
        scanLongPrefixRange(normQuery.slice(0, 7), T9_WEIGHTS.FUZZY_LONG_TAIL_SCAN7_MAX_SPAN);
        if (normQuery.length >= 9) {
          scanLongPrefixRange(normQuery.slice(0, 6), T9_WEIGHTS.FUZZY_LONG_TAIL_SCAN6_MAX_SPAN);
        }
      }

      // C) Фонетический поиск для русского языка.
      if (activeMatch.id === 'ru' && normQuery.length >= 3 && index.ruPhoneticMap.size > 0) {
        const pk = ruPhoneticKey(normQuery);
        if (pk && pk.length >= 2) {
          const pBucket = index.ruPhoneticMap.get(pk);
          if (typeof pBucket === 'number') {
            evaluateIndex(pBucket, 'phonetic');
          } else if (pBucket) {
            for (let b = 0; b < pBucket.length; b += 1) {
              evaluateIndex(pBucket[b], 'phonetic');
            }
          }
        }
      }

      // D) Разделение слипшихся слов (space-splitting) для длины >= 5 (и 4-буквенных склеек с биграммой/морфо-слотом при normal/strict).
      const allowShort4Split = aggressiveness !== 'soft' && knownFreq <= T9_WEIGHTS.FUZZY_SPLIT_SHORT4_MAX_KNOWN && normQuery.length === 4;
      if ((!overrideMode && !isMidSentenceCapitalized && normQuery.length >= 5) || (!isMidSentenceCapitalized && allowShort4Split)) {
        const splitCtx = {
          bigramsByPrev: context.bigramsByPrev,
          starterBigramsByPrev: context.starterBigramsByPrev,
          starterBigramsByNorm: context.starterBigramsByNorm,
          corpusBigramsByPrev: context.corpusBigramsByPrev,
          corpusBigramsByNorm: context.corpusBigramsByNorm,
          ruMorph: aggressiveness !== 'soft' ? context.ruMorph || null : null,
          allowEnAposSplit: aggressiveness !== 'soft',
          ignoredWordsSet,
          hyphenSupport,
          yoMode
        };
        const wSplitS4KnownMinPair = T9_WEIGHTS.FUZZY_SPLIT_SHORT4_KNOWN_MIN_PAIR;
        const wSplitS4KnownRatio = T9_WEIGHTS.FUZZY_SPLIT_SHORT4_KNOWN_RATIO;
        const wSplitS4K1F1Min = T9_WEIGHTS.FUZZY_SPLIT_SHORT4_K1_F1_MIN;
        const wSplitS4K1F2Min = T9_WEIGHTS.FUZZY_SPLIT_SHORT4_K1_F2_MIN;
        const wSplitS4K2Min = T9_WEIGHTS.FUZZY_SPLIT_SHORT4_K2_MIN;
        const wSplitSingleTailF1Min = T9_WEIGHTS.FUZZY_SPLIT_SINGLE_TAIL_F1_MIN;
        const wSplitHeadBonus = T9_WEIGHTS.FUZZY_SPLIT_HEAD_BONUS;
        const wSplitPrevCtxBonus = T9_WEIGHTS.FUZZY_SPLIT_PREV_CTX_BONUS;
        const wSplitBaseBonus = T9_WEIGHTS.FUZZY_SPLIT_BASE_BONUS;
        const wSplitPenStrong = T9_WEIGHTS.FUZZY_SPLIT_PENALTY_STRONG;
        const wSplitPenSingleHead = T9_WEIGHTS.FUZZY_SPLIT_PENALTY_SINGLE_HEAD;
        const wSplitPenPlain = T9_WEIGHTS.FUZZY_SPLIT_PENALTY_PLAIN;
        const wSplitCompeteE1Cost = T9_WEIGHTS.FUZZY_SPLIT_COMPETE_E1_MAX_COST;
        const wSplitCompeteE1Freq = T9_WEIGHTS.FUZZY_SPLIT_COMPETE_E1_MIN_FREQ;
        const wSplitCtxMultBg = T9_WEIGHTS.FUZZY_SPLIT_CTX_MULT_BG;
        const wSplitCtxMultPlain = T9_WEIGHTS.FUZZY_SPLIT_CTX_MULT_PLAIN;
        let bestSplit = null;
        for (let k = 1; k <= normQuery.length - 1; k += 1) {
          const rawLeft = normQuery.slice(0, k);
          if (k === 1 && !SINGLE_CHAR_SPLIT_HEADS.has(rawLeft)) continue;
          const rawRight = normQuery.slice(k);
          const isSingleCharTail = rawRight.length === 1;
          if (isSingleCharTail && !SINGLE_CHAR_SPLIT_TAILS.has(rawRight)) continue;
          const pair = resolveSplitPairWords(
            index,
            rawLeft,
            rawRight,
            activeMatch.id,
            strictYoEnabled,
            splitCtx,
            foldCfg
          );
          if (!pair) continue;
          if (allowShort4Split) {
            const okShortSignal = Boolean(pair.bgType || (k === 1 && pair.morphConfirmed));
            if (!okShortSignal) continue;
            if (knownFreq > 0 && (!pair.bgType || Math.min(pair.f1, pair.f2) < Math.max(wSplitS4KnownMinPair, knownFreq * wSplitS4KnownRatio))) {
              continue;
            }
            if (k === 1 ? (pair.f1 < wSplitS4K1F1Min || pair.f2 < wSplitS4K1F2Min) : Math.min(pair.f1, pair.f2) < wSplitS4K2Min) continue;
          }
          if (isSingleCharTail) {
            if (
              !pair.bgType ||
              pair.f1 < wSplitSingleTailF1Min ||
              (pair.bgType !== 'user' && pair.bgType !== 'starter' && !COMMON_TRAILING_PREP_HEADS.has(pair.w1))
            ) {
              continue;
            }
          }

          const hasStrongSignal = Boolean(pair.bgType || pair.morphConfirmed);
          const isUnbigrammedSingleCharHead = k === 1 && !hasStrongSignal;
          const headBonus = !isUnbigrammedSingleCharHead && COMMON_SPLIT_HEADS.has(pair.w1) ? wSplitHeadBonus : 0;
          const prevCtxBonus = prevLower && getBigramMatchType(prevLower, pair.w1, normalizeWithFold(pair.w1, foldCfg), context, foldCfg) ? wSplitPrevCtxBonus : 0;
          const splitPenalty = hasStrongSignal ? wSplitPenStrong : isUnbigrammedSingleCharHead ? wSplitPenSingleHead : wSplitPenPlain;
          const splitScore = pair.rankVal + wSplitBaseBonus + headBonus + prevCtxBonus - splitPenalty * wScoreCostSlope;
          if (!bestSplit || splitScore > bestSplit.score) {
            bestSplit = {
              word: `${pair.w1} ${pair.w2}`,
              freq: Math.min(pair.f1, pair.f2),
              hasBigram: hasStrongSignal,
              score: splitScore,
              canAutocorrect: true
            };
          }
        }
        let hasStrongSingleEdit = false;
        if (bestSplit && !bestSplit.hasBigram) {
          for (let f = 0; f < fuzzyCandidates.length; f += 1) {
            const fc = fuzzyCandidates[f];
            if (fc.canAutocorrect && fc.edits === 1 && fc.adjCost <= wSplitCompeteE1Cost && fc.freq >= wSplitCompeteE1Freq) {
              hasStrongSingleEdit = true;
              break;
            }
          }
        }
        if (bestSplit && !hasStrongSingleEdit) {
          fuzzyCandidates.push({
            word: bestSplit.word,
            freq: bestSplit.freq,
            contextFreq: bestSplit.freq * (bestSplit.hasBigram ? wSplitCtxMultBg : wSplitCtxMultPlain),
            hasBigram: bestSplit.hasBigram,
            score: bestSplit.score,
            canAutocorrect: bestSplit.canAutocorrect
          });
        }

        // D2) Spacebar-miss split: случайная клавиша нижнего ряда вместо пробела ("какмдела" -> "как дела", "thankbyou" -> "thank you").
        if (
          !bestSplit &&
          aggressiveness !== 'soft' &&
          !overrideMode &&
          !isMidSentenceCapitalized &&
          knownFreq === 0 &&
          normQuery.length >= 6 &&
          normQuery.length <= 24 &&
          (activeMatch.id === 'ru' || activeMatch.id === 'en')
        ) {
          const wSmCompeteE1Cost = T9_WEIGHTS.FUZZY_SPACEMISS_COMPETE_E1_COST;
          let hasOneEditWord = false;
          for (let f = 0; f < fuzzyCandidates.length; f += 1) {
            const fc = fuzzyCandidates[f];
            if (
              fc.canAutocorrect &&
              fc.edits === 1 &&
              fc.adjCost <= wSmCompeteE1Cost &&
              !Object.prototype.hasOwnProperty.call(CURATED_FUSED_SMART_SPLITS, fc.word.toLowerCase())
            ) {
              hasOneEditWord = true;
              break;
            }
          }
          if (!hasOneEditWord) {
            const wSmMorphK1F1 = T9_WEIGHTS.FUZZY_SPACEMISS_MORPH_K1_F1_MIN;
            const wSmMorphK1F2 = T9_WEIGHTS.FUZZY_SPACEMISS_MORPH_K1_F2_MIN;
            const wSmMorphK2F1 = T9_WEIGHTS.FUZZY_SPACEMISS_MORPH_K2_F1_MIN;
            const wSmMorphK2F2 = T9_WEIGHTS.FUZZY_SPACEMISS_MORPH_K2_F2_MIN;
            const wSmK1F1 = T9_WEIGHTS.FUZZY_SPACEMISS_K1_F1_MIN;
            const wSmK1F2Strong = T9_WEIGHTS.FUZZY_SPACEMISS_K1_F2_STRONG;
            const wSmK1F2Plain = T9_WEIGHTS.FUZZY_SPACEMISS_K1_F2_PLAIN;
            const wSmK2MinStrong = T9_WEIGHTS.FUZZY_SPACEMISS_K2_MIN_STRONG;
            const wSmK2MinMorph = T9_WEIGHTS.FUZZY_SPACEMISS_K2_MIN_MORPH;
            const wSmK2MinPlain = T9_WEIGHTS.FUZZY_SPACEMISS_K2_MIN_PLAIN;
            const wSmCuratedBonus = T9_WEIGHTS.FUZZY_SPACEMISS_CURATED_BONUS;
            const wSmBaseBonus = T9_WEIGHTS.FUZZY_SPACEMISS_BASE_BONUS;
            const wSmPenalty = T9_WEIGHTS.FUZZY_SPACEMISS_PENALTY;
            const wSmCtxMult = T9_WEIGHTS.FUZZY_SPACEMISS_CTX_MULT;

            const missSet = activeMatch.id === 'ru' ? RU_SPACEBAR_MISS_CHARS : EN_SPACEBAR_MISS_CHARS;
            let bestSpaceMiss = null;
            for (let k = 1; k <= normQuery.length - 3; k += 1) {
              if (!missSet.has(normQuery[k])) continue;
              const rawLeft = normQuery.slice(0, k);
              if (k === 1 && !SINGLE_CHAR_SPLIT_HEADS.has(rawLeft)) continue;
              const rawRight = normQuery.slice(k + 1);
              if (rawRight.length < 2) continue;
              const fusedWithoutMiss = rawLeft + rawRight;
              const isCuratedFused = Object.prototype.hasOwnProperty.call(
                CURATED_FUSED_SMART_SPLITS,
                fusedWithoutMiss
              );
              const pair = resolveSplitPairWords(
                index,
                rawLeft,
                rawRight,
                activeMatch.id,
                strictYoEnabled,
                splitCtx,
                foldCfg
              );
              const isMorphSpaceMiss = Boolean(
                pair &&
                  !pair.bgType &&
                  pair.morphConfirmed &&
                  activeMatch.id === 'ru' &&
                  (k === 1 ? pair.f1 >= wSmMorphK1F1 && pair.f2 >= wSmMorphK1F2 : pair.f1 >= wSmMorphK2F1 && pair.f2 >= wSmMorphK2F2)
              );
              if (!pair || (!pair.bgType && !isCuratedFused && !isMorphSpaceMiss)) continue;
              const minF = Math.min(pair.f1, pair.f2);
              const isStrongBg = pair.bgType === 'user' || pair.bgType === 'starter' || isCuratedFused;
              if (k === 1) {
                if (pair.f1 < wSmK1F1 || pair.f2 < (isStrongBg || isMorphSpaceMiss ? wSmK1F2Strong : wSmK1F2Plain)) continue;
              } else {
                if (minF < (isStrongBg ? wSmK2MinStrong : isMorphSpaceMiss ? wSmK2MinMorph : wSmK2MinPlain)) continue;
              }
              const headBonus = COMMON_SPLIT_HEADS.has(pair.w1) ? wSplitHeadBonus : 0;
              const prevCtxBonus =
                prevLower && getBigramMatchType(prevLower, pair.w1, normalizeWithFold(pair.w1, foldCfg), context, foldCfg)
                  ? wSplitPrevCtxBonus
                  : 0;
              const curatedBonus = isCuratedFused ? wSmCuratedBonus : 0;
              const splitScore = pair.rankVal + wSmBaseBonus + headBonus + prevCtxBonus + curatedBonus - wSmPenalty * wScoreCostSlope;
              if (!bestSpaceMiss || splitScore > bestSpaceMiss.score) {
                bestSpaceMiss = {
                  word: isCuratedFused ? CURATED_FUSED_SMART_SPLITS[fusedWithoutMiss] : `${pair.w1} ${pair.w2}`,
                  freq: minF,
                  hasBigram: true,
                  score: splitScore,
                  canAutocorrect: true
                };
              }
            }
            if (bestSpaceMiss) {
              fuzzyCandidates.push({
                word: bestSpaceMiss.word,
                freq: bestSpaceMiss.freq,
                contextFreq: bestSpaceMiss.freq * wSmCtxMult,
                hasBigram: true,
                score: bestSpaceMiss.score,
                canAutocorrect: true
              });
            }
          }
        }
      }

      // E) Опечатки в словах личного словаря пользователя и оперативного словаря вкладки (Session Vocabulary).
      if (!overrideMode && userDictEntries.length > 0 && userDictEntries.length <= 2000) {
        for (let i = 0; i < userDictEntries.length; i += 1) {
          const entry = userDictEntries[i];
          if (Math.abs(entry.norm.length - normQuery.length) > 1) continue;
          if (activeMatch.singleLangLowerRe.test(entry.norm)) {
            scoreTargetWord(entry.word, entry.norm, USER_DICT_BASE_WEIGHT, activeMatch.id, '');
          }
        }
      }
      if (!overrideMode && sessionWordsList.length > 0 && normQuery.length >= 5) {
        const wSessTypoMaxCost = T9_WEIGHTS.FUZZY_SESSION_TYPO_MAX_COST;
        const wSessTypoFreq = T9_WEIGHTS.FUZZY_SESSION_TYPO_FREQ;
        const wSessTypoCtxFreq = T9_WEIGHTS.FUZZY_SESSION_TYPO_CTX_FREQ;
        const wSessTypoBonus = T9_WEIGHTS.FUZZY_SESSION_TYPO_BONUS;
        for (let i = 0; i < sessionWordsList.length && i < 24; i += 1) {
          const it = sessionWordsList[i];
          const sw = typeof it === 'string' ? it.trim() : (it && it.word ? String(it.word).trim() : '');
          if (!sw || sw.length < 5) continue;
          const swLower = sw.toLowerCase();
          const swNorm = foldEquivalence ? normalizeWithFold(swLower, foldCfg) : swLower;
          if (Math.abs(swNorm.length - normQuery.length) > 1) continue;
          if (!activeMatch.singleLangLowerRe.test(swNorm)) continue;
          const dl = computeWeightedDamerauLevenshtein(normQuery, swNorm, activeMatch, keyboardProximity, 1, personalKeyDiscounts);
          if (dl.edits === 1 && dl.cost <= wSessTypoMaxCost && !isIgnored(swLower, ignoredWordsSet)) {
            fuzzyCandidates.push({
              word: sw,
              freq: wSessTypoFreq,
              contextFreq: wSessTypoCtxFreq,
              hasBigram: false,
              edits: 1,
              adjCost: dl.cost,
              score: Math.log10(wSessTypoFreq + 1) + wSessTypoBonus - dl.cost * wScoreCostSlope,
              canAutocorrect: aggressiveness !== 'soft'
            });
          }
        }
      }

      fuzzyCandidates.sort((a, b) => b.score - a.score || b.freq - a.freq);
    }

    let autocorrect = null;
    const bestFuzzy = fuzzyCandidates[0] || null;

    if (layoutWord) {
      if (!bestFuzzy || layoutWord.freq >= bestFuzzy.freq * T9_WEIGHTS.FUZZY_LAYOUT_VS_FUZZY_RATIO) {
        autocorrect = { word: layoutWord.word, reason: 'layout', freq: layoutWord.freq };
      }
    }

    if (!autocorrect && bestFuzzy && bestFuzzy.canAutocorrect) {
      const bfNorm = normalizeWithFold(bestFuzzy.word, foldCfg);
      const selfIsBestPrefix = Boolean(opts.bestPrefixWord && opts.bestPrefixWord === bestFuzzy.word);
      const competingPrefixFreq = selfIsBestPrefix ? (Number(opts.secondPrefixFreq) || 0) : bestPrefixFreq;
      const isMissingSingleLastChar =
        Boolean(opts.isCommittedWord) &&
        normQuery.length >= 4 &&
        bfNorm.length === normQuery.length + 1 &&
        bfNorm.startsWith(normQuery) &&
        bestFuzzy.freq >= T9_WEIGHTS.FUZZY_MISSING_LAST_MIN_FREQ;
      const effectiveDomFactor = isMissingSingleLastChar
        ? (bestFuzzy.freq >= T9_WEIGHTS.FUZZY_MISSING_LAST_HIGH_FREQ ? T9_WEIGHTS.FUZZY_MISSING_LAST_DOM_HIGH : T9_WEIGHTS.FUZZY_MISSING_LAST_DOM_MID)
        : thresholds.prefixDominanceFactor;
      if (
        competingPrefixFreq === 0 ||
        overrideMode ||
        bestFuzzy.contextFreq >= competingPrefixFreq * effectiveDomFactor
      ) {
        autocorrect = { word: bestFuzzy.word, reason: 'typo', freq: bestFuzzy.freq };
      }
    }

    const extras = [];
    for (let i = 0; i < fuzzyCandidates.length && extras.length < DEFAULT_LIMIT; i += 1) {
      if (!extras.includes(fuzzyCandidates[i].word)) {
        extras.push(fuzzyCandidates[i].word);
      }
    }
    for (let i = 0; i < layoutPrefixWords.length && extras.length < DEFAULT_LIMIT; i += 1) {
      if (!extras.includes(layoutPrefixWords[i])) {
        extras.push(layoutPrefixWords[i]);
      }
    }

    return { autocorrect, extras };
  }

