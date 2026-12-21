  // === Конвейер скореров префиксного автодополнения (collectPrefixMatches) ===
  const PREFIX_W_TOPIC_MAX_WORDS = T9_WEIGHTS.PREFIX_TOPIC_MAX_WORDS;
  const PREFIX_W_RECENCY_HALF_LIFE = T9_WEIGHTS.PREFIX_RECENCY_HALF_LIFE_DAYS;
  const PREFIX_W_RECENCY_FLOOR = T9_WEIGHTS.PREFIX_RECENCY_FLOOR;
  const PREFIX_W_USER_TRI_MULT_BASE = T9_WEIGHTS.PREFIX_CTX_USER_TRI_MULT_BASE;
  const PREFIX_W_USER_TRI_MULT_CAP = T9_WEIGHTS.PREFIX_CTX_USER_TRI_MULT_CAP;
  const PREFIX_W_USER_TRI_MULT_LOG2 = T9_WEIGHTS.PREFIX_CTX_USER_TRI_MULT_LOG2;
  const PREFIX_W_USER_TRI_FLOOR_BASE = T9_WEIGHTS.PREFIX_CTX_USER_TRI_FLOOR_BASE;
  const PREFIX_W_USER_TRI_FLOOR_CAP = T9_WEIGHTS.PREFIX_CTX_USER_TRI_FLOOR_CAP;
  const PREFIX_W_USER_TRI_FLOOR_LOG2 = T9_WEIGHTS.PREFIX_CTX_USER_TRI_FLOOR_LOG2;
  const PREFIX_W_STARTER_TRI_MULT = T9_WEIGHTS.PREFIX_CTX_STARTER_TRI_MULT;
  const PREFIX_W_STARTER_TRI_FLOOR = T9_WEIGHTS.PREFIX_CTX_STARTER_TRI_FLOOR;
  const PREFIX_W_CORPUS_TRI_MULT_BASE = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_MULT_BASE;
  const PREFIX_W_CORPUS_TRI_MULT_CAP = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_MULT_CAP;
  const PREFIX_W_CORPUS_TRI_MULT_LOG10 = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_MULT_LOG10;
  const PREFIX_W_CORPUS_TRI_FLOOR = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_FLOOR;
  const PREFIX_W_USER_BI_REP_MULT_BASE = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_MULT_BASE;
  const PREFIX_W_USER_BI_REP_MULT_CAP = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_MULT_CAP;
  const PREFIX_W_USER_BI_REP_MULT_LOG2 = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_MULT_LOG2;
  const PREFIX_W_USER_BI_SINGLE_MULT = T9_WEIGHTS.PREFIX_CTX_USER_BI_SINGLE_MULT;
  const PREFIX_W_USER_BI_REP_FLOOR = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_FLOOR;
  const PREFIX_W_USER_BI_SINGLE_FLOOR = T9_WEIGHTS.PREFIX_CTX_USER_BI_SINGLE_FLOOR;
  const PREFIX_W_STARTER_BI_MULT = T9_WEIGHTS.PREFIX_CTX_STARTER_BI_MULT;
  const PREFIX_W_CORPUS_BI_MULT_BASE = T9_WEIGHTS.PREFIX_CTX_CORPUS_BI_MULT_BASE;
  const PREFIX_W_CORPUS_BI_MULT_CAP = T9_WEIGHTS.PREFIX_CTX_CORPUS_BI_MULT_CAP;
  const PREFIX_W_CORPUS_BI_MULT_LOG10 = T9_WEIGHTS.PREFIX_CTX_CORPUS_BI_MULT_LOG10;
  const PREFIX_W_TOPIC_DIRECT_MULT = T9_WEIGHTS.PREFIX_TOPIC_DIRECT_MULT;
  const PREFIX_W_TOPIC_DIRECT_FLOOR = T9_WEIGHTS.PREFIX_TOPIC_DIRECT_FLOOR;
  const PREFIX_W_MORPH_SRC_MIN_MULT = T9_WEIGHTS.PREFIX_MORPH_SOURCE_MIN_MULT;
  const PREFIX_W_GRAMMAR_HARD_PEN_MAX = T9_WEIGHTS.PREFIX_GRAMMAR_HARD_PENALTY_MAX;
  const PREFIX_W_GRAMMAR_EN_ART_PEN_MAX = T9_WEIGHTS.PREFIX_GRAMMAR_EN_ART_PENALTY_MAX;
  const PREFIX_W_GRAMMAR_WITH_BI_POS_DAMP = T9_WEIGHTS.PREFIX_GRAMMAR_WITH_BI_POS_DAMP;
  const PREFIX_W_GRAMMAR_WITH_BI_NEG_FLOOR = T9_WEIGHTS.PREFIX_GRAMMAR_WITH_BI_NEG_FLOOR;
  const PREFIX_W_SKIP_GOV_MIN_SEM_MULT = T9_WEIGHTS.PREFIX_SKIP_GOV_MIN_SEM_MULT;
  const PREFIX_W_SKIP_GOV_WITH_CTX_MULT = T9_WEIGHTS.PREFIX_SKIP_GOV_WITH_CTX_MULT;
  const PREFIX_W_SKIP_GOV_NO_CTX_MULT = T9_WEIGHTS.PREFIX_SKIP_GOV_NO_CTX_MULT;
  const PREFIX_W_VO_SKIP_MIN_STRENGTH = T9_WEIGHTS.PREFIX_VO_SKIP_MIN_STRENGTH;
  const PREFIX_W_VO_SKIP_BONUS_SCALE = T9_WEIGHTS.PREFIX_VO_SKIP_BONUS_SCALE;
  const PREFIX_W_STRONG_TRI_SEM_DAMP = T9_WEIGHTS.PREFIX_STRONG_TRI_SEM_DAMP;

  const PREFIX_SCORERS = registerPipelineScorers('prefix', [
    {
      id: 'prefix.ngram_context',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Пользовательские, стартовые и корпусные триграммы/биграммы',
      score(cand, state) {
        const ctxMatch = cand.ctxMatch;
        if (!ctxMatch) return 0;
        const s = cand.score;
        let next = s;
        if (ctxMatch.tier === 'user_trigram') {
          const recency = computeRecencyDecay(ctxMatch.updatedAt, PREFIX_W_RECENCY_HALF_LIFE, PREFIX_W_RECENCY_FLOOR, state.nowMs);
          const cntFactor = Math.log2((ctxMatch.freq || 1) + 1);
          const mult = (PREFIX_W_USER_TRI_MULT_BASE + Math.min(PREFIX_W_USER_TRI_MULT_CAP, cntFactor * PREFIX_W_USER_TRI_MULT_LOG2)) * recency;
          const floor = Math.round((PREFIX_W_USER_TRI_FLOOR_BASE + Math.min(PREFIX_W_USER_TRI_FLOOR_CAP, cntFactor * PREFIX_W_USER_TRI_FLOOR_LOG2)) * recency);
          next = Math.max(s * mult, floor);
        } else if (ctxMatch.tier === 'starter_trigram') {
          next = Math.max(s * PREFIX_W_STARTER_TRI_MULT, PREFIX_W_STARTER_TRI_FLOOR);
        } else if (ctxMatch.tier === 'corpus_trigram') {
          const mult = PREFIX_W_CORPUS_TRI_MULT_BASE + Math.min(PREFIX_W_CORPUS_TRI_MULT_CAP, Math.log10((ctxMatch.freq || 1) + 1) * PREFIX_W_CORPUS_TRI_MULT_LOG10);
          next = Math.max(s * mult, PREFIX_W_CORPUS_TRI_FLOOR);
        } else if (ctxMatch.tier === 'user_bigram') {
          const recency = computeRecencyDecay(ctxMatch.updatedAt, PREFIX_W_RECENCY_HALF_LIFE, PREFIX_W_RECENCY_FLOOR, state.nowMs);
          const cnt = ctxMatch.freq || 1;
          const mult = (cnt >= 2 ? PREFIX_W_USER_BI_REP_MULT_BASE + Math.min(PREFIX_W_USER_BI_REP_MULT_CAP, Math.log2(cnt + 1) * PREFIX_W_USER_BI_REP_MULT_LOG2) : PREFIX_W_USER_BI_SINGLE_MULT) * recency;
          const floor = Math.round((cnt >= 2 ? PREFIX_W_USER_BI_REP_FLOOR : PREFIX_W_USER_BI_SINGLE_FLOOR) * recency);
          next = Math.max(s * mult, floor);
        } else if (ctxMatch.tier === 'starter_bigram') {
          next = s * PREFIX_W_STARTER_BI_MULT;
        } else if (ctxMatch.tier === 'corpus_bigram') {
          const mult = PREFIX_W_CORPUS_BI_MULT_BASE + Math.min(PREFIX_W_CORPUS_BI_MULT_CAP, Math.log10((ctxMatch.freq || 1) + 1) * PREFIX_W_CORPUS_BI_MULT_LOG10);
          next = s * mult;
        }
        return next - s;
      }
    },
    {
      id: 'prefix.topic_direct',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Прямое совпадение кандидата со словом из текущей темы документа',
      score(cand) {
        if (!cand.hasTopic || cand.dRec) return 0;
        const s = cand.score;
        const next = Math.max(s * PREFIX_W_TOPIC_DIRECT_MULT, PREFIX_W_TOPIC_DIRECT_FLOOR);
        return next - s;
      }
    },
    {
      id: 'prefix.grammar_morph',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Русская падежно-родовая морфология и английская грамматика',
      score(cand, state) {
        const ctxMatch = cand.ctxMatch;
        if (!state.hasGrammarCtx || (ctxMatch && ctxMatch.tier !== 'corpus_bigram' && ctxMatch.tier !== 'starter_bigram')) {
          if (ctxMatch) cand.appliedSource = 'ngram';
          return 0;
        }
        const gMult = cand.gMult;
        const s = cand.score;
        let next = s;
        if (!ctxMatch) {
          next = s * gMult;
          if (gMult > PREFIX_W_MORPH_SRC_MIN_MULT) cand.appliedSource = 'morph';
        } else if (gMult !== 1) {
          if (gMult <= PREFIX_W_GRAMMAR_HARD_PEN_MAX || ((state.prevLower === 'a' || state.prevLower === 'an') && gMult < PREFIX_W_GRAMMAR_EN_ART_PEN_MAX)) {
            next = s * gMult;
          } else {
            next = s * (gMult > 1 ? 1 + (gMult - 1) * PREFIX_W_GRAMMAR_WITH_BI_POS_DAMP : Math.max(PREFIX_W_GRAMMAR_WITH_BI_NEG_FLOOR, gMult));
          }
          cand.appliedSource = 'ngram';
        } else {
          cand.appliedSource = 'ngram';
        }
        return next - s;
      }
    },
    {
      id: 'prefix.skip_governor',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Skip-биграмма и Verb->Object от управляющего глагола/слова через модификатор',
      score(cand, state) {
        if (!cand.isSkipGov) return 0;
        const ctxMatch = cand.ctxMatch;
        const isStrongTriGov =
          ctxMatch && (ctxMatch.tier === 'user_trigram' || ctxMatch.tier === 'starter_trigram' || ctxMatch.tier === 'corpus_trigram');
        const voStrength = cand.voStrength || 0;
        const semAlignedOrStrongVo =
          !state.semanticCtxVec ||
          cand.semMult >= PREFIX_W_SKIP_GOV_MIN_SEM_MULT ||
          voStrength >= PREFIX_W_VO_SKIP_MIN_STRENGTH;
        if (isStrongTriGov || !semAlignedOrStrongVo) return 0;
        const baseMult = ctxMatch ? PREFIX_W_SKIP_GOV_WITH_CTX_MULT : PREFIX_W_SKIP_GOV_NO_CTX_MULT;
        const mult = voStrength > 0 ? baseMult * (1 + voStrength * PREFIX_W_VO_SKIP_BONUS_SCALE) : baseMult;
        return cand.score * mult - cand.score;
      }
    },
    {
      id: 'prefix.semantic_boost',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Тематический косинусный буст по эмбеддингам контекста',
      score(cand, state) {
        if (!state.semanticCtxVec) return 0;
        const semMult = cand.semMult;
        if (!(semMult > 1)) return 0;
        const ctxMatch = cand.ctxMatch;
        const isStrongTri = ctxMatch && (ctxMatch.tier === 'user_trigram' || ctxMatch.tier === 'starter_trigram');
        const mult = isStrongTri ? 1 + (semMult - 1) * PREFIX_W_STRONG_TRI_SEM_DAMP : semMult;
        return cand.score * mult - cand.score;
      }
    },
    {
      id: 'prefix.dismissal_penalty',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Адаптивный штраф за ранее отклонённые пользователем подсказки',
      score(cand, state) {
        if (!cand.dRec) return 0;
        const mult = computeDismissalMultiplier(cand.dRec, state.nowMs);
        return cand.score * mult - cand.score;
      }
    }
  ]);

  registerPipelineScorers('prefix', [
    {
      id: 'prefix.semantic_floor',
      pipeline: 'prefix',
      stage: 'semantic_floor',
      description: 'Инъекция и семантический floor кандидатов на коротких префиксах (1–2 буквы)'
    },
    {
      id: 'prefix.neural_rerank',
      pipeline: 'prefix',
      stage: 'neural',
      description: 'Локальный 2-слойный int8-трансформер в префиксном ранжировании'
    },
    {
      id: 'prefix.neural_override_floor',
      pipeline: 'prefix',
      stage: 'neural',
      description: 'Порог выхода уверенного нейро-лидера на #1 в префиксном ранжировании'
    },
    {
      id: 'prefix.domain_style',
      pipeline: 'prefix',
      stage: 'neural',
      description: 'Локальная адаптация стиля домена/сайта (on-device centroid bias)'
    }
  ]);

  function resolvePrefixHeadGovernor(prevLower, prev2Lower, prev3Lower, prevIsRu, prevIsEn, ruTargetSlot, context, foldCfg, activeLangSet) {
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
              ruTargetSlot.source === 'num' ||
              ruTargetSlot.source === 'intersect')))
    );
    let headGovWord = '';
    if (isSkipModifierForGov) {
      let candGov = prev2Lower;
      if (candGov && prev3Lower) {
        const candGovFold = prevIsRu && candGov.indexOf('ё') !== -1 ? candGov.replace(/ё/g, 'е') : candGov;
        if (
          SEMANTIC_CTX_STOPWORDS.has(candGovFold) ||
          SEMANTIC_CTX_GENERIC_MODS.has(candGovFold) ||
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

    let skipGovWords = null;
    let skipVerbObjMap = null;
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
      const addSkipVo = (w, strength) => {
        if (!w || w.length < 3 || !(strength > 0)) return;
        const wl = String(w).trim().toLowerCase();
        if (!wl || SEMANTIC_CTX_STOPWORDS.has(wl)) return;
        addSkipGov(wl);
        if (!skipVerbObjMap) skipVerbObjMap = new Map();
        const prevS = skipVerbObjMap.get(wl) || 0;
        if (strength > prevS) skipVerbObjMap.set(wl, strength);
        const wn = normalizeWithFold(wl, foldCfg);
        if (wn && wn !== wl) {
          const prevSn = skipVerbObjMap.get(wn) || 0;
          if (strength > prevSn) skipVerbObjMap.set(wn, strength);
        }
      };
      const gUBi = context.bigramsByPrev && (context.bigramsByPrev.get(headGovWord) || (govNorm !== headGovWord ? context.bigramsByPrev.get(govNorm) : null));
      if (gUBi) {
        for (let i = 0; i < gUBi.length; i += 1) addSkipGov(gUBi[i].next);
      }
      const gSBi = context.starterBigramsByPrev && (context.starterBigramsByPrev.get(headGovWord) || (context.starterBigramsByNorm ? context.starterBigramsByNorm.get(govNorm) : null));
      if (gSBi) {
        for (let i = 0; i < gSBi.length; i += 1) addSkipGov(gSBi[i]);
      }
      if (context.corpusNgrams && typeof forEachCorpusBigram === 'function') {
        forEachCorpusBigram(context.corpusNgrams, headGovWord, govNorm, true, activeLangSet, (w) => {
          addSkipGov(w);
        });
        if (typeof forEachCorpusVerbObject === 'function') {
          forEachCorpusVerbObject(context.corpusNgrams, headGovWord, govNorm, true, activeLangSet, (objW, strength) => {
            addSkipVo(objW, strength);
          });
        }
      } else {
        const gCBi = context.corpusBigramsByPrev && (context.corpusBigramsByPrev.get(headGovWord) || (context.corpusBigramsByNorm ? context.corpusBigramsByNorm.get(govNorm) : null));
        if (gCBi) {
          for (let i = 0; i < gCBi.length; i += 1) {
            if (!activeLangSet || !gCBi[i].lang || activeLangSet.has(gCBi[i].lang)) {
              addSkipGov(gCBi[i].word);
            }
          }
        }
      }
    }
    return { headGovWord, skipGovWords, skipVerbObjMap };
  }

  function buildPrefixContext(index, normPrefix, lowerPrefix, limit, options, ctx) {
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
    const disabledScorers = normalizeDisabledScorers(opts.disabledScorers || context.disabledScorers);

    let topicSet = null;
    if (topicWords.length > 0) {
      topicSet = new Set();
      for (let i = 0; i < topicWords.length && i < PREFIX_W_TOPIC_MAX_WORDS; i += 1) {
        const tw = String(topicWords[i] || '').trim().toLowerCase();
        if (tw) topicSet.add(tw);
      }
    }
    let distinctTopicCount = 0;
    if (topicSet && topicSet.size > 0) {
      for (const tw of topicSet) {
        if (tw !== prevLower) distinctTopicCount += 1;
      }
    }
    const activeLangSet = index && index.activeLangSet ? index.activeLangSet : null;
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
    const siteStyleEnabled =
      !opts.disableSemanticBoost &&
      (opts.siteStyleAdaptation !== undefined
        ? opts.siteStyleAdaptation !== false
        : settings.siteStyleAdaptation !== false);
    const domainProfile =
      siteStyleEnabled && opts.siteHost && typeof classifySiteDomain === 'function'
        ? classifySiteDomain(opts.siteHost)
        : '';

    const { headGovWord, skipGovWords, skipVerbObjMap } = resolvePrefixHeadGovernor(
      prevLower, prev2Lower, prev3Lower, prevIsRu, prevIsEn, ruTargetSlot, context, foldCfg, activeLangSet
    );

    let semanticCtxVec = null;
    let semanticLangId = '';
    let headGovRow = -1;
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

    const dismissalBucket =
      context.dismissalsByPrefix && context.dismissalsByPrefix.size > 0
        ? context.dismissalsByPrefix.get(normPrefix) || null
        : null;

    return {
      index,
      normPrefix,
      lowerPrefix,
      len: normPrefix.length,
      limit,
      opts,
      context,
      foldCfg,
      settings,
      yoMode,
      hyphenSupport,
      priorityLang,
      prevLower,
      prev2Lower,
      prev3Lower,
      prev4Lower,
      prevPunct,
      prevClauseLower,
      isBOS,
      sessionWords,
      topicWords,
      topicSet,
      distinctTopicCount,
      hasDistinctTopicWord: distinctTopicCount > 0,
      activeLangSet,
      learningEnabled: settings.learningEnabled !== false,
      strictYoEnabled: yoMode === 'force',
      foldEquivalence: yoMode !== 'off',
      userDict: context.userDict || {},
      userDictEntries: context.userDictEntries || [],
      userBoosts: context.userBoosts || {},
      userBoostTimestamps: context.userBoostTimestamps || null,
      ignoredWordsSet: context.ignoredWordsSet,
      nowMs,
      ctxLookup,
      ruMorph,
      ruTargetSlot,
      prevIsRu,
      prevIsEn,
      hasGrammarCtx,
      semanticEnabled,
      neuralEnabled,
      siteStyleEnabled,
      domainProfile,
      neuralMeta: null,
      headGovWord,
      headGovRow,
      skipGovWords,
      skipVerbObjMap,
      semanticCtxVec,
      semanticLangId,
      dismissalBucket,
      disabledScorers,
      scoredMap: new Map(),
      protectedCtxScoreMin: Infinity,
      bigramCtxWords: new Set(),
      personalProtectedWords: new Set(),
      starterTriWords: new Set(),
      sourceMap: new Map(),
      lastAppliedSource: '',
      scratchCand: {
        score: 0,
        displayWord: '',
        rawWord: '',
        candNormHint: '',
        ctxMatch: null,
        dRec: null,
        hasTopic: false,
        gMult: 1,
        semMult: 1,
        isSkipGov: false,
        voStrength: 0,
        appliedSource: ''
      }
    };
  }

  function getPrefixRuGrammarMult(state, word) {
    if (!state.prevIsRu) return 1;
    if (state.ruTargetSlot && state.ruMorph && typeof scoreRuSlotAgreement === 'function') {
      const m = scoreRuSlotAgreement(word, state.ruTargetSlot, state.ruMorph);
      if (m !== 1) {
        if (m > 1 && state.prevLower === 'по') {
          const oldM = getRuGrammarCaseMultiplier(state.prev2Lower, state.prevLower, word);
          if (oldM > m) return oldM;
        }
        return m;
      }
    }
    return getRuGrammarCaseMultiplier(state.prev2Lower, state.prevLower, word);
  }

  function pickPrefixDisplayWord(state, word, normHint) {
    if (state.strictYoEnabled && (normHint !== undefined ? normHint === word : normalizeWithFold(word, state.foldCfg) === word)) {
      const yoForm = state.index.strictYoMap.get(word);
      if (yoForm && !Object.prototype.hasOwnProperty.call(state.userDict, word) && !isIgnored(yoForm, state.ignoredWordsSet)) {
        return yoForm;
      }
    }
    return word;
  }

  // Этап 2 + Этап 3: извлечение признаков и прогон конвейера PREFIX_SCORERS
  function extractAndScorePrefixCandidate(state, baseScore, displayWord, rawWord, candNormHint, baseFreqHint, hasUserBoost) {
    const cand = state.scratchCand;
    cand.score = baseScore;
    cand.displayWord = displayWord;
    cand.rawWord = rawWord;
    cand.candNormHint = candNormHint || '';
    cand.appliedSource = '';

    let ctxMatch = null;
    if (state.ctxLookup) {
      const candNorm = candNormHint || normalizeWithFold(displayWord, state.foldCfg);
      ctxMatch = lookupContextMatch(state.ctxLookup, displayWord, candNorm, state.foldCfg);
      if (!ctxMatch && rawWord !== displayWord) {
        ctxMatch = lookupContextMatch(state.ctxLookup, rawWord, null, state.foldCfg);
      }
    }
    cand.ctxMatch = ctxMatch;

    const dRec = state.dismissalBucket
      ? state.dismissalBucket.get(displayWord) ||
        (rawWord !== displayWord ? state.dismissalBucket.get(rawWord) : null)
      : null;
    cand.dRec = dRec;
    cand.hasTopic = Boolean(state.topicSet && (state.topicSet.has(displayWord) || state.topicSet.has(rawWord)));

    let gMult = 1;
    if (
      state.hasGrammarCtx &&
      (!ctxMatch || ctxMatch.tier === 'corpus_bigram' || ctxMatch.tier === 'starter_bigram')
    ) {
      gMult =
        (state.prevIsRu ? getPrefixRuGrammarMult(state, displayWord) : 1) *
        (state.prevIsEn ? getEnGrammarMultiplier(state.prev2Lower, state.prevLower, displayWord) : 1);
    }
    cand.gMult = gMult;

    let semMult = 1;
    if (state.semanticCtxVec) {
      semMult = computeSemanticBoost(
        state.semanticCtxVec,
        displayWord,
        state.context.semanticEmbeddings,
        state.semanticLangId,
        state.semanticLangId === 'ru' ? state.ruMorph : null
      );
    }
    cand.semMult = semMult;
    cand.isSkipGov = Boolean(
      state.skipGovWords && (state.skipGovWords.has(displayWord) || (candNormHint && state.skipGovWords.has(candNormHint)))
    );
    cand.voStrength =
      cand.isSkipGov && state.skipVerbObjMap
        ? (state.skipVerbObjMap.get(displayWord) || (candNormHint ? state.skipVerbObjMap.get(candNormHint) : 0) || 0)
        : 0;

    const score = runScorerPipeline(PREFIX_SCORERS, cand, state, state.disabledScorers);
    state.lastAppliedSource = cand.appliedSource;

    if (!dRec && ctxMatch) {
      if (ctxMatch.tier === 'corpus_bigram' || ctxMatch.tier === 'starter_bigram') {
        state.bigramCtxWords.add(displayWord);
      } else if (
        (ctxMatch.tier === 'user_trigram' ||
          ctxMatch.tier === 'starter_trigram' ||
          ctxMatch.tier === 'corpus_trigram' ||
          ctxMatch.tier === 'user_bigram') &&
        score > 0 &&
        score < state.protectedCtxScoreMin
      ) {
        state.protectedCtxScoreMin = score;
      }
      if (ctxMatch.tier === 'user_trigram' || ctxMatch.tier === 'user_bigram') {
        state.personalProtectedWords.add(displayWord);
      } else if (ctxMatch.tier === 'starter_trigram') {
        state.starterTriWords.add(displayWord);
      }
    }

    return score;
  }

  function considerPrefixCandidateIdx(state, idx) {
    const index = state.index;
    const rawWord = index.words[idx];
    if (!state.hyphenSupport && rawWord.indexOf('-') !== -1) return false;
    if (!state.foldEquivalence && !rawWord.startsWith(state.lowerPrefix)) return false;

    const displayWord = pickPrefixDisplayWord(state, rawWord, index.norms[idx]);
    if (displayWord === state.lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet) || isIgnored(rawWord, state.ignoredWordsSet)) {
      return false;
    }

    const baseFreq = index.freqs[idx];
    let boostCount = 0;
    let boostTs = 0;
    if (state.learningEnabled) {
      if (state.userBoosts[displayWord]) {
        boostCount = state.userBoosts[displayWord];
        boostTs = state.userBoostTimestamps ? (state.userBoostTimestamps[displayWord] || 0) : 0;
      } else if (state.userBoosts[rawWord]) {
        boostCount = state.userBoosts[rawWord];
        boostTs = state.userBoostTimestamps ? (state.userBoostTimestamps[rawWord] || 0) : 0;
      }
    }
    const prioMult = resolveWordLangPriorityWeight(getWordLangId(index, idx), state.priorityLang);
    const baseScore = (baseFreq + computeEffectiveBoostScore(boostCount, boostTs, state.nowMs)) * prioMult;
    const score = extractAndScorePrefixCandidate(
      state,
      baseScore,
      displayWord,
      rawWord,
      index.norms[idx],
      baseFreq,
      boostCount > 0
    );

    const prevScore = state.scoredMap.get(displayWord) || 0;
    if (score > prevScore) {
      state.scoredMap.set(displayWord, score);
      if (state.lastAppliedSource) {
        const curSrc = state.sourceMap.get(displayWord);
        if (curSrc !== 'userDict' && curSrc !== 'session') {
          state.sourceMap.set(displayWord, state.lastAppliedSource);
        }
      }
    }
    return true;
  }

  function injectPrefixContextWord(state, rawCandWord, isTopicWord) {
    if (!rawCandWord) return;
    const w = String(rawCandWord).trim().toLowerCase();
    if (!w || (!state.hyphenSupport && w.indexOf('-') !== -1)) return;
    const wNorm = normalizeWithFold(w, state.foldCfg);
    if (state.foldEquivalence ? !wNorm.startsWith(state.normPrefix) : !w.startsWith(state.lowerPrefix)) return;

    const candLang = detectWordLangIdForUserEntry(w, state.context.registry, state.foldCfg);
    if (state.activeLangSet && candLang && !state.activeLangSet.has(candLang)) return;

    const exactIdx = findExactWordIndexByNorm(state.index, w, wNorm);
    if (exactIdx !== -1) {
      considerPrefixCandidateIdx(state, exactIdx);
      return;
    }

    const normIndices = state.foldEquivalence ? lookupNormIndices(state.index, wNorm) : null;
    if (normIndices && normIndices.length > 0) {
      considerPrefixCandidateIdx(state, normIndices[0]);
      return;
    }

    if (isTopicWord) {
      const displayWord = pickPrefixDisplayWord(state, w);
      if (displayWord === state.lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet)) return;
      const prioMult = resolveWordLangPriorityWeight(candLang, state.priorityLang);
      const boost = state.learningEnabled ? (state.userBoosts[displayWord] || 0) : 0;
      const boostTs = state.learningEnabled && boost > 0 && state.userBoostTimestamps ? (state.userBoostTimestamps[displayWord] || 0) : 0;
      const wTopicOovBaseFreq = T9_WEIGHTS.PREFIX_TOPIC_OOV_BASE_FREQ;
      const baseScore = (wTopicOovBaseFreq + computeEffectiveBoostScore(boost, boostTs, state.nowMs)) * prioMult;
      const score = extractAndScorePrefixCandidate(state, baseScore, displayWord, w, wNorm, wTopicOovBaseFreq, boost > 0);
      const prevScore = state.scoredMap.get(displayWord) || 0;
      if (score > prevScore) {
        state.scoredMap.set(displayWord, score);
      }
    }
  }

  // Этап 1A: словарные кандидаты (hotShortBuckets + склонение hot + бинарный диапазон префикса)
  function generatePrefixDictCandidates(state) {
    const index = state.index;
    const normPrefix = state.normPrefix;
    const lowerPrefix = state.lowerPrefix;
    let handledFast = false;

    if (state.len <= 2) {
      const hot = index.hotShortBuckets.get(normPrefix);
      if (hot && hot.length > 0) {
        let validCount = 0;
        const earlyStopCap = state.prevLower || state.semanticCtxVec
          ? hot.length
          : state.limit * T9_WEIGHTS.PREFIX_HOT_EARLY_STOP_FACTOR;
        for (let i = 0; i < hot.length; i += 1) {
          if (considerPrefixCandidateIdx(state, hot[i])) {
            validCount += 1;
            if (validCount >= earlyStopCap) break;
          }
        }
        if (state.scoredMap.size >= state.limit || hot.length < SHORT_BUCKET_CAP) {
          handledFast = true;
        }
        if (
          state.ruTargetSlot &&
          state.ruMorph &&
          state.ruTargetSlot.readings &&
          state.ruTargetSlot.readings.length > 0 &&
          (state.ruTargetSlot.strength === 'strong' ||
            (!state.ruTargetSlot.prevIsAdj && state.ruTargetSlot.source === 'verb' && state.ruTargetSlot.caseMask !== 0 && !state.ruTargetSlot.isInfinitive)) &&
          typeof inflectRuToSlot === 'function'
        ) {
          const canInflectNounHot = state.ruTargetSlot.strength === 'strong';
          const canInflectAdjHot = !state.ruTargetSlot.prevIsAdj && typeof inflectRuAdjToSlot === 'function';
          const outIdxs = [];
          const infOptsHot = {
            yoMode: state.yoMode,
            hyphenSupport: state.hyphenSupport,
            prefixNorm: state.foldEquivalence ? normPrefix : '',
            _outIndices: outIdxs,
            _skipExistingSet: state.scoredMap
          };
          for (let i = 0; i < hot.length; i += 1) {
            const hotIdx = hot[i];
            if (getWordLangId(index, hotIdx) !== 'ru') continue;
            const rawW = index.words[hotIdx];
            const foldedW = index.norms[hotIdx];
            outIdxs.length = 0;
            let infList = null;
            if (canInflectNounHot && state.ruMorph.nounMap.has(foldedW)) {
              infList = inflectRuToSlot(foldedW, state.ruTargetSlot, state.ruMorph, index, state.foldCfg, infOptsHot, state.context);
            } else if (canInflectAdjHot && state.ruMorph.adjMap.has(foldedW)) {
              infList = inflectRuAdjToSlot(foldedW, state.ruTargetSlot, state.ruMorph, index, state.foldCfg, infOptsHot, state.context);
            }
            if (!infList || infList.length === 0) continue;
            for (let k = 0; k < infList.length; k += 1) {
              const infW = infList[k];
              if (infW && infW !== rawW && !state.scoredMap.has(infW)) {
                const foundIdx = outIdxs[k];
                if (foundIdx !== undefined && foundIdx >= 0) {
                  if (state.foldEquivalence || index.words[foundIdx].startsWith(lowerPrefix)) {
                    considerPrefixCandidateIdx(state, foundIdx);
                  }
                } else {
                  const infNorm = normalizeWithFold(infW, state.foldCfg);
                  if (state.foldEquivalence ? infNorm.startsWith(normPrefix) : infW.startsWith(lowerPrefix)) {
                    const exactInfIdx = findExactWordIndexByNorm(index, infW, infNorm);
                    if (exactInfIdx !== -1) {
                      considerPrefixCandidateIdx(state, exactInfIdx);
                    } else if (state.foldEquivalence) {
                      const normIdxs = lookupNormIndices(index, infNorm);
                      if (normIdxs && normIdxs.length > 0) considerPrefixCandidateIdx(state, normIdxs[0]);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    if (handledFast) return;

    const range = findPrefixRange(index.norms, index.sortedIndices, normPrefix);
    const span = range.end - range.start;
    const wDirectScanMaxSpan = T9_WEIGHTS.PREFIX_DIRECT_SCAN_MAX_SPAN;
    if (span <= wDirectScanMaxSpan) {
      for (let p = range.start; p < range.end; p += 1) {
        considerPrefixCandidateIdx(state, index.sortedIndices[p]);
      }
      return;
    }

    const wKeepCtxFactor = T9_WEIGHTS.PREFIX_SCAN_KEEP_CTX_FACTOR;
    const wKeepCtxMin = T9_WEIGHTS.PREFIX_SCAN_KEEP_CTX_MIN;
    const wKeepPlainFactor = T9_WEIGHTS.PREFIX_SCAN_KEEP_PLAIN_FACTOR;
    const wKeepPlainMin = T9_WEIGHTS.PREFIX_SCAN_KEEP_PLAIN_MIN;
    const wPruneSemFactor = T9_WEIGHTS.PREFIX_SCAN_PRUNE_SEM_FACTOR;
    const wPrunePrevFactor = T9_WEIGHTS.PREFIX_SCAN_PRUNE_PREV_FACTOR;
    const wScanCtxPrelimMult = T9_WEIGHTS.PREFIX_SCAN_CTX_PRELIM_MULT;
    const useNgramScan = !isScorerDisabled(state.disabledScorers, 'prefix.ngram_context');
    const useGramScan = !isScorerDisabled(state.disabledScorers, 'prefix.grammar_morph');
    const useSemScan = !isScorerDisabled(state.disabledScorers, 'prefix.semantic_boost');
    const maxKeep = state.prevLower || state.semanticCtxVec
      ? Math.max(state.limit * wKeepCtxFactor, wKeepCtxMin)
      : Math.max(state.limit * wKeepPlainFactor, wKeepPlainMin);
    const topIdx = [];
    const topScore = [];
    let minScore = -1;
    let minSlot = 0;

    for (let p = range.start; p < range.end; p += 1) {
      const idx = index.sortedIndices[p];
      const prioMult = resolveWordLangPriorityWeight(getWordLangId(index, idx), state.priorityLang);
      const rawScore = index.freqs[idx] * prioMult;
      if (
        topIdx.length >= maxKeep &&
        (!state.prevLower
          ? (state.semanticCtxVec ? rawScore * wPruneSemFactor <= minScore : rawScore <= minScore)
          : rawScore * wPrunePrevFactor <= minScore)
      ) {
        continue;
      }

      const rawWord = index.words[idx];
      if (!state.hyphenSupport && rawWord.indexOf('-') !== -1) continue;
      if (!state.foldEquivalence && !rawWord.startsWith(lowerPrefix)) continue;

      const displayWord = pickPrefixDisplayWord(state, rawWord, index.norms[idx]);
      if (displayWord === lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet) || isIgnored(rawWord, state.ignoredWordsSet)) {
        continue;
      }

      let scanScore = rawScore;
      if (state.hasGrammarCtx) {
        if (state.ctxLookup && state.ctxLookup.has(index.norms[idx])) {
          if (useNgramScan) scanScore *= wScanCtxPrelimMult;
        } else if (useGramScan) {
          const gMult =
            (state.prevIsRu ? getPrefixRuGrammarMult(state, displayWord) : 1) *
            (state.prevIsEn ? getEnGrammarMultiplier(state.prev2Lower, state.prevLower, displayWord) : 1);
          if (gMult !== 1) scanScore *= gMult;
        }
      }
      if (state.semanticCtxVec && useSemScan) {
        const semMult = computeSemanticBoost(
          state.semanticCtxVec,
          displayWord,
          state.context.semanticEmbeddings,
          state.semanticLangId,
          state.semanticLangId === 'ru' ? state.ruMorph : null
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
      considerPrefixCandidateIdx(state, topIdx[i]);
    }
  }

  // Этап 1B: персональные бусты и личный словарь (userDict с эвристическим автосклонением)
  function generatePrefixUserCandidates(state) {
    const firstNormChar = state.normPrefix[0];
    if (state.learningEnabled) {
      const indexedBoostBucket =
        state.context.userBoostsByFirstChar && firstNormChar
          ? state.context.userBoostsByFirstChar.get(firstNormChar)
          : null;
      if (indexedBoostBucket) {
        for (let i = 0; i < indexedBoostBucket.length; i += 1) {
          const item = indexedBoostBucket[i];
          const word = item.word;
          const boost = item.boost;
          if (!boost || boost <= 0) continue;
          if (!state.hyphenSupport && word.indexOf('-') !== -1) continue;
          const displayWord = pickPrefixDisplayWord(state, word);
          if (displayWord === state.lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet)) continue;
          const norm = displayWord === word ? item.norm : normalizeWithFold(displayWord, state.foldCfg);
          if (state.foldEquivalence ? !norm.startsWith(state.normPrefix) : !displayWord.startsWith(state.lowerPrefix)) continue;

          const baseFreq = getBaseFrequency(state.index, word, state.foldCfg);
          const langId =
            displayWord === word && item.langId
              ? item.langId
              : detectWordLangIdForUserEntry(displayWord, state.context.registry, state.foldCfg);
          const prioMult = resolveWordLangPriorityWeight(langId, state.priorityLang);
          const boostTs = item.updatedAt || (state.userBoostTimestamps ? (state.userBoostTimestamps[word] || 0) : 0);
          const baseScore = (baseFreq + computeEffectiveBoostScore(boost, boostTs, state.nowMs)) * prioMult;
          const nextScore = extractAndScorePrefixCandidate(state, baseScore, displayWord, word, norm, baseFreq, true);
          const prevScore = state.scoredMap.get(displayWord) || 0;
          if (nextScore > prevScore) {
            state.scoredMap.set(displayWord, nextScore);
            if (state.lastAppliedSource) {
              const curSrc = state.sourceMap.get(displayWord);
              if (curSrc !== 'userDict' && curSrc !== 'session') {
                state.sourceMap.set(displayWord, state.lastAppliedSource);
              }
            }
          }
        }
      } else if (!state.context.userBoostsByFirstChar) {
        const boostKeys = Object.keys(state.userBoosts);
        for (let i = 0; i < boostKeys.length; i += 1) {
          const word = boostKeys[i];
          const boost = state.userBoosts[word];
          if (!boost || boost <= 0) continue;
          if (!state.hyphenSupport && word.indexOf('-') !== -1) continue;
          const displayWord = pickPrefixDisplayWord(state, word);
          if (displayWord === state.lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet)) continue;
          const norm = normalizeWithFold(displayWord, state.foldCfg);
          if (state.foldEquivalence ? !norm.startsWith(state.normPrefix) : !displayWord.startsWith(state.lowerPrefix)) continue;

          const baseFreq = getBaseFrequency(state.index, word, state.foldCfg);
          const prioMult = resolveWordLangPriorityWeight(
            detectWordLangIdForUserEntry(displayWord, state.context.registry, state.foldCfg),
            state.priorityLang
          );
          const boostTs = state.userBoostTimestamps ? (state.userBoostTimestamps[word] || 0) : 0;
          const baseScore = (baseFreq + computeEffectiveBoostScore(boost, boostTs, state.nowMs)) * prioMult;
          const nextScore = extractAndScorePrefixCandidate(state, baseScore, displayWord, word, norm, baseFreq, true);
          const prevScore = state.scoredMap.get(displayWord) || 0;
          if (nextScore > prevScore) {
            state.scoredMap.set(displayWord, nextScore);
            if (state.lastAppliedSource) {
              const curSrc = state.sourceMap.get(displayWord);
              if (curSrc !== 'userDict' && curSrc !== 'session') {
                state.sourceMap.set(displayWord, state.lastAppliedSource);
              }
            }
          }
        }
      }
    }

    const userDictBucket =
      state.context.userDictByFirstChar && firstNormChar
        ? state.context.userDictByFirstChar.get(firstNormChar)
        : state.userDictEntries;
    if (!userDictBucket || userDictBucket.length === 0) return;

    const canInflectUserRu =
      state.ruTargetSlot &&
      state.ruMorph &&
      state.ruTargetSlot.readings &&
      state.ruTargetSlot.readings.length > 0 &&
      (!state.activeLangSet || state.activeLangSet.has('ru')) &&
      typeof inflectRuToSlot === 'function';
    const userInfOpts = canInflectUserRu
      ? {
          yoMode: state.yoMode,
          hyphenSupport: state.hyphenSupport,
          allowInflectedInput: false,
          allowUnindexed: true,
          prefixNorm: state.foldEquivalence ? state.normPrefix : '',
          maxForms: 2
        }
      : null;
    const wUserInfPrimaryMult = T9_WEIGHTS.PREFIX_USER_INFLECT_PRIMARY_MULT;
    const wUserInfSecondaryMult = T9_WEIGHTS.PREFIX_USER_INFLECT_SECONDARY_MULT;

    for (let i = 0; i < userDictBucket.length; i += 1) {
      const entry = userDictBucket[i];
      if (isIgnored(entry.word, state.ignoredWordsSet)) continue;
      if (!state.hyphenSupport && entry.word.indexOf('-') !== -1) continue;

      const langId = entry.langId || detectWordLangIdForUserEntry(entry.word, state.context.registry, state.foldCfg);
      const directMatch = state.foldEquivalence
        ? entry.norm.startsWith(state.normPrefix)
        : entry.word.startsWith(state.lowerPrefix);
      const stemMatch =
        !directMatch &&
        canInflectUserRu &&
        langId === 'ru' &&
        state.len >= 3 &&
        entry.norm.length >= state.len &&
        entry.norm.startsWith(state.normPrefix.slice(0, -1));
      if (!directMatch && !stemMatch) continue;

      const boost = state.learningEnabled ? (state.userBoosts[entry.word] || 0) : 0;
      const boostTs = state.learningEnabled && boost > 0 && state.userBoostTimestamps ? (state.userBoostTimestamps[entry.word] || 0) : 0;
      const prioMult = resolveWordLangPriorityWeight(langId, state.priorityLang);
      const baseUserScore =
        (computeUserDictScore(entry.count, entry.addedAt, state.nowMs) +
          computeEffectiveBoostScore(boost, boostTs, state.nowMs)) *
        prioMult;

      if (directMatch && entry.word !== state.lowerPrefix) {
        const score = extractAndScorePrefixCandidate(state, baseUserScore, entry.word, entry.word, entry.norm, baseUserScore, boost > 0);
        const prevScore = state.scoredMap.get(entry.word) || 0;
        if (score > prevScore) {
          state.scoredMap.set(entry.word, score);
        }
        state.sourceMap.set(entry.word, 'userDict');
        state.personalProtectedWords.add(entry.word);
      }

      if (canInflectUserRu && langId === 'ru') {
        const infForms = inflectRuToSlot(entry.norm, state.ruTargetSlot, state.ruMorph, state.index, state.foldCfg, userInfOpts, state.context);
        const isCapEntry = Boolean(entry.word && entry.word[0] !== entry.word[0].toLowerCase());
        for (let k = 0; k < infForms.length; k += 1) {
          const rawInf = infForms[k];
          if (!rawInf || rawInf === entry.norm) continue;
          const infDisplay = isCapEntry ? rawInf[0].toUpperCase() + rawInf.slice(1) : rawInf;
          const infLower = infDisplay.toLowerCase();
          if (infLower === state.lowerPrefix || isIgnored(infLower, state.ignoredWordsSet)) continue;
          const infNorm = state.foldEquivalence ? normalizeWithFold(infLower, state.foldCfg) : infLower;
          if (state.foldEquivalence ? !infNorm.startsWith(state.normPrefix) : !infLower.startsWith(state.lowerPrefix)) continue;
          const infMult = k === 0 ? wUserInfPrimaryMult : wUserInfSecondaryMult;
          const infScore = extractAndScorePrefixCandidate(
            state,
            baseUserScore * infMult,
            infDisplay,
            infLower,
            infNorm,
            baseUserScore,
            boost > 0
          );
          const prevInfSc = state.scoredMap.get(infDisplay) || 0;
          if (infScore > prevInfSc) {
            state.scoredMap.set(infDisplay, infScore);
          }
          state.sourceMap.set(infDisplay, 'userDict');
          state.personalProtectedWords.add(infDisplay);
        }
      }
    }
  }

  // Этап 1C: прямая инъекция N-грамм, skip-глаголов, темы и Session Vocabulary
  function generatePrefixContextAndSessionCandidates(state) {
    const context = state.context;
    const activeLangSet = state.activeLangSet;

    if (state.prevLower) {
      const prevNorm = normalizeWithFold(state.prevLower, state.foldCfg);
      if (state.prev2Lower) {
        const prev2Norm = normalizeWithFold(state.prev2Lower, state.foldCfg);
        const pairKey = `${state.prev2Lower}\t${state.prevLower}`;
        const pairNorm = `${prev2Norm}\t${prevNorm}`;
        const uTri = context.trigramsByPair && (context.trigramsByPair.get(pairKey) || (pairNorm !== pairKey ? context.trigramsByPair.get(pairNorm) : null));
        if (uTri) {
          for (let i = 0; i < uTri.length; i += 1) injectPrefixContextWord(state, uTri[i].next, false);
        }
        const sTri = context.starterTrigramsByPair && (context.starterTrigramsByPair.get(pairKey) || (context.starterTrigramsByNorm ? context.starterTrigramsByNorm.get(pairNorm) : null));
        if (sTri) {
          for (let i = 0; i < sTri.length; i += 1) injectPrefixContextWord(state, sTri[i], false);
        }
        if (context.corpusNgrams && typeof forEachCorpusTrigram === 'function') {
          forEachCorpusTrigram(
            context.corpusNgrams,
            state.prev2Lower,
            prev2Norm,
            state.prevLower,
            prevNorm,
            state.foldEquivalence,
            activeLangSet,
            (w) => {
              injectPrefixContextWord(state, w, false);
            }
          );
        } else {
          const cTri = context.corpusTrigramsByPair && (context.corpusTrigramsByPair.get(pairKey) || (context.corpusTrigramsByNorm ? context.corpusTrigramsByNorm.get(pairNorm) : null));
          if (cTri) {
            for (let i = 0; i < cTri.length; i += 1) {
              if (!activeLangSet || !cTri[i].lang || activeLangSet.has(cTri[i].lang)) {
                injectPrefixContextWord(state, cTri[i].word, false);
              }
            }
          }
        }
      }
      const uBi = context.bigramsByPrev && (context.bigramsByPrev.get(state.prevLower) || (prevNorm !== state.prevLower ? context.bigramsByPrev.get(prevNorm) : null));
      if (uBi) {
        for (let i = 0; i < uBi.length; i += 1) injectPrefixContextWord(state, uBi[i].next, false);
      }
      const sBi = context.starterBigramsByPrev && (context.starterBigramsByPrev.get(state.prevLower) || (context.starterBigramsByNorm ? context.starterBigramsByNorm.get(prevNorm) : null));
      if (sBi) {
        for (let i = 0; i < sBi.length; i += 1) injectPrefixContextWord(state, sBi[i], false);
      }
      if (context.corpusNgrams && typeof forEachCorpusBigram === 'function') {
        forEachCorpusBigram(
          context.corpusNgrams,
          state.prevLower,
          prevNorm,
          state.foldEquivalence,
          activeLangSet,
          (w) => {
            injectPrefixContextWord(state, w, false);
          }
        );
      } else {
        const cBi = context.corpusBigramsByPrev && (context.corpusBigramsByPrev.get(state.prevLower) || (context.corpusBigramsByNorm ? context.corpusBigramsByNorm.get(prevNorm) : null));
        if (cBi) {
          for (let i = 0; i < cBi.length; i += 1) {
            if (!activeLangSet || !cBi[i].lang || activeLangSet.has(cBi[i].lang)) {
              injectPrefixContextWord(state, cBi[i].word, false);
            }
          }
        }
      }
    }

    if (state.skipGovWords) {
      for (const gw of state.skipGovWords) {
        if (gw[0] === state.normPrefix[0] || (state.foldEquivalence && gw[0] === 'ё' && state.normPrefix[0] === 'е')) {
          injectPrefixContextWord(state, gw, false);
        }
      }
    }

    if (state.topicSet) {
      const canInflectTopicRu =
        state.ruTargetSlot &&
        state.ruMorph &&
        state.ruTargetSlot.readings &&
        state.ruTargetSlot.readings.length > 0 &&
        (!activeLangSet || activeLangSet.has('ru')) &&
        typeof inflectRuToSlot === 'function';
      const topicInfOpts = canInflectTopicRu
        ? { yoMode: state.yoMode, hyphenSupport: state.hyphenSupport, allowInflectedInput: true, prefixNorm: state.foldEquivalence ? state.normPrefix : '' }
        : null;
      for (const tw of state.topicSet) {
        injectPrefixContextWord(state, tw, true);
        if (canInflectTopicRu) {
          const twFolded = tw.indexOf('ё') !== -1 ? tw.replace(/ё/g, 'е') : tw;
          const matchesFirstChar = twFolded[0] === state.normPrefix[0];
          const isSupp =
            !matchesFirstChar &&
            ((state.ruMorph.suppletiveLemmasSet && state.ruMorph.suppletiveLemmasSet.has(twFolded)) ||
              (state.ruMorph.suppletiveFormMap && state.ruMorph.suppletiveFormMap.has(twFolded)));
          if (matchesFirstChar || isSupp) {
            let infTopic = inflectRuToSlot(twFolded, state.ruTargetSlot, state.ruMorph, state.index, state.foldCfg, topicInfOpts, context);
            if (
              infTopic.length === 0 &&
              !state.ruTargetSlot.prevIsAdj &&
              typeof inflectRuAdjToSlot === 'function'
            ) {
              infTopic = inflectRuAdjToSlot(twFolded, state.ruTargetSlot, state.ruMorph, state.index, state.foldCfg, topicInfOpts, context);
            }
            for (let t = 0; t < infTopic.length; t += 1) {
              if (infTopic[t] !== tw) {
                injectPrefixContextWord(state, infTopic[t], true);
              }
            }
          }
        }
      }
    }

    if (state.sessionWords.length > 0) {
      generatePrefixSessionCandidates(state);
    }
  }

  function generatePrefixSessionCandidates(state) {
    const canInflectSessionRu =
      state.ruTargetSlot &&
      state.ruMorph &&
      state.ruTargetSlot.readings &&
      state.ruTargetSlot.readings.length > 0 &&
      (!state.activeLangSet || state.activeLangSet.has('ru')) &&
      typeof inflectRuToSlot === 'function';
    const sessInfOpts = canInflectSessionRu
      ? { yoMode: state.yoMode, hyphenSupport: state.hyphenSupport, allowInflectedInput: true, prefixNorm: state.foldEquivalence ? state.normPrefix : '' }
      : null;
    const wSessMaxWords = T9_WEIGHTS.PREFIX_SESSION_MAX_WORDS;
    const wSessBaseLen3 = T9_WEIGHTS.PREFIX_SESSION_BASE_LEN3;
    const wSessBaseLen2 = T9_WEIGHTS.PREFIX_SESSION_BASE_LEN2;
    const wSessBaseLen1 = T9_WEIGHTS.PREFIX_SESSION_BASE_LEN1;
    const wSessCountStep = T9_WEIGHTS.PREFIX_SESSION_COUNT_STEP;
    const wSessCountCap = T9_WEIGHTS.PREFIX_SESSION_COUNT_CAP;
    const wSessProperBonus = T9_WEIGHTS.PREFIX_SESSION_PROPER_BONUS;
    const wSessInflectMult = T9_WEIGHTS.PREFIX_SESSION_INFLECT_MULT;
    const useGram = !isScorerDisabled(state.disabledScorers, 'prefix.grammar_morph');
    const useDismiss = !isScorerDisabled(state.disabledScorers, 'prefix.dismissal_penalty');
    const capSess = Math.min(state.sessionWords.length, wSessMaxWords);

    for (let i = 0; i < capSess; i += 1) {
      const item = state.sessionWords[i];
      const rawSw = typeof item === 'string' ? item.trim() : (item && item.word ? String(item.word).trim() : '');
      if (!rawSw || rawSw.length < 3 || (!state.hyphenSupport && rawSw.indexOf('-') !== -1)) continue;
      const lowerSw = rawSw.toLowerCase();
      const normSw = state.foldEquivalence ? normalizeWithFold(lowerSw, state.foldCfg) : lowerSw;
      if (!normSw || isIgnored(lowerSw, state.ignoredWordsSet)) continue;

      const swLang = detectWordLangIdForUserEntry(normSw, state.context.registry, state.foldCfg);
      if (state.activeLangSet && swLang && !state.activeLangSet.has(swLang)) continue;
      const isProper = typeof item === 'object' && item.isProper !== undefined
        ? Boolean(item.isProper)
        : /^[А-ЯЁA-Z]/.test(rawSw);
      const hasMixedCase = /[A-ZА-ЯЁ]/.test(rawSw);
      const countHint = typeof item === 'object' ? (Number(item.count) || 1) : 1;
      const baseSessScore =
        ((state.len >= 3 ? wSessBaseLen3 : state.len === 2 ? wSessBaseLen2 : wSessBaseLen1) +
          Math.min(wSessCountCap, countHint * wSessCountStep) +
          (isProper ? wSessProperBonus : 0)) *
        resolveWordLangPriorityWeight(swLang, state.priorityLang);

      const pushSessCandidate = (candWord, candLower, candNorm, extraMult) => {
        if (!candWord || candLower === state.lowerPrefix || isIgnored(candLower, state.ignoredWordsSet)) return;
        if (state.foldEquivalence ? !candNorm.startsWith(state.normPrefix) : !candLower.startsWith(state.lowerPrefix)) return;
        const dRec = state.dismissalBucket
          ? state.dismissalBucket.get(candWord) || state.dismissalBucket.get(candLower)
          : null;
        let sc = baseSessScore * (extraMult || 1);
        if (state.hasGrammarCtx && useGram) {
          const gMult =
            (state.prevIsRu ? getPrefixRuGrammarMult(state, candLower) : 1) *
            (state.prevIsEn ? getEnGrammarMultiplier(state.prev2Lower, state.prevLower, candLower) : 1);
          sc *= gMult;
        }
        if (dRec && useDismiss) sc *= computeDismissalMultiplier(dRec, state.nowMs);
        const existing = state.scoredMap.get(candWord) || state.scoredMap.get(candLower) || 0;
        if (sc > existing) {
          if (candWord !== candLower && state.scoredMap.has(candLower)) {
            state.scoredMap.delete(candLower);
          }
          state.scoredMap.set(candWord, sc);
        }
        state.sourceMap.set(candWord, 'session');
        state.personalProtectedWords.add(candWord);
      };

      let addedInflected = false;
      if (canInflectSessionRu && swLang === 'ru' && normSw[0] === state.normPrefix[0]) {
        const swFolded = lowerSw.indexOf('ё') !== -1 ? lowerSw.replace(/ё/g, 'е') : lowerSw;
        const infList = inflectRuToSlot(swFolded, state.ruTargetSlot, state.ruMorph, state.index, state.foldCfg, sessInfOpts, state.context);
        if (infList.length === 0 && isProper && swFolded.length >= 3) {
          const pCase = state.ruTargetSlot.primaryCase || state.ruTargetSlot.caseMask;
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
            if (lookupNormIndices(state.index, cf)) {
              infList.push(cf);
              break;
            }
          }
        }
        for (let k = 0; k < infList.length; k += 1) {
          const iw = infList[k];
          const iwDisplay = isProper && iw ? iw[0].toUpperCase() + iw.slice(1) : iw;
          const iwNorm = state.foldEquivalence ? normalizeWithFold(iw, state.foldCfg) : iw;
          pushSessCandidate(iwDisplay, iw.toLowerCase(), iwNorm, wSessInflectMult);
          addedInflected = true;
        }
      }

      const displaySw = hasMixedCase ? rawSw : lowerSw;
      if (!addedInflected || !state.ruTargetSlot || scoreRuSlotAgreement(lowerSw, state.ruTargetSlot, state.ruMorph) >= 1) {
        pushSessCandidate(displaySw, lowerSw, normSw, 1);
      }
    }
  }

  // Этап 3B: семантический floor кандидатов на коротких префиксах (1–2 буквы)
  function applyPrefixSemanticFloor(state) {
    if (
      isScorerDisabled(state.disabledScorers, 'prefix.semantic_floor') ||
      !state.semanticCtxVec ||
      !state.hasDistinctTopicWord ||
      state.len > 2 ||
      !state.context.semanticEmbeddings ||
      typeof findSemanticPrefixCandidates !== 'function'
    ) {
      return;
    }

    const index = state.index;
    const hasStrongRuNominalSlot =
      state.semanticLangId === 'ru' &&
      state.ruMorph &&
      state.ruTargetSlot?.strength === 'strong' &&
      state.ruTargetSlot.expectsNominal;
    const semCandCap = hasStrongRuNominalSlot
      ? T9_WEIGHTS.PREFIX_SEM_FLOOR_RU_STRONG_SLOT_CAP
      : T9_WEIGHTS.PREFIX_SEM_FLOOR_CAND_CAP;
    const semCands = findSemanticPrefixCandidates(
      state.semanticCtxVec,
      state.normPrefix,
      state.context.semanticEmbeddings,
      state.semanticLangId,
      semCandCap,
      state.semanticLangId === 'ru' ? state.ruMorph : null,
      state.ruTargetSlot?.source === 'num'
    );
    const prioMult = resolveWordLangPriorityWeight(state.semanticLangId, state.priorityLang);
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

    let s1 = 0, s2 = 0, s3 = 0, s4 = 0, s5 = 0;
    let bestWord1 = '';
    for (const [k, val] of state.scoredMap.entries()) {
      if (val > s1) { s5 = s4; s4 = s3; s3 = s2; s2 = s1; s1 = val; bestWord1 = k; }
      else if (val > s2) { s5 = s4; s4 = s3; s3 = s2; s2 = val; }
      else if (val > s3) { s5 = s4; s4 = s3; s3 = val; }
      else if (val > s4) { s5 = s4; s4 = val; }
      else if (val > s5) { s5 = val; }
    }
    const a1 = s1;
    const a2 = s2 || a1;
    const a3 = s3 || a2;
    const a4 = s4 || a3;
    const a1HasBigram = Boolean(bestWord1 && state.bigramCtxWords.has(bestWord1));
    const a1GrammarMult =
      bestWord1 && state.prevLower
        ? getPrefixRuGrammarMult(state, bestWord1) *
          getEnGrammarMultiplier(state.prev2Lower, state.prevLower, bestWord1)
        : 1;
    const a1CosSim =
      bestWord1 && typeof computeSemanticCosSim === 'function'
        ? computeSemanticCosSim(
            state.semanticCtxVec, bestWord1, state.context.semanticEmbeddings,
            state.semanticLangId, state.semanticLangId === 'ru' ? state.ruMorph : null
          )
        : 0;
    const a1VerbCos =
      bestWord1 && state.headGovRow >= 0 && typeof computeWordPairCosSimByRow === 'function'
        ? computeWordPairCosSimByRow(
            state.headGovRow, bestWord1, state.context.semanticEmbeddings,
            state.semanticLangId, state.semanticLangId === 'ru' ? state.ruMorph : null
          )
        : 0;
    const a1EffCos = a1CosSim + (a1VerbCos > wSfVerbCosMin ? (a1VerbCos - wSfVerbCosMin) * wSfVerbCosSlope : 0);
    const a1SemBoost = bestWord1
      ? computeSemanticBoost(
          state.semanticCtxVec, bestWord1, state.context.semanticEmbeddings,
          state.semanticLangId, state.semanticLangId === 'ru' ? state.ruMorph : null
        )
      : 1;
    const protectedCap = Number.isFinite(state.protectedCtxScoreMin)
      ? Math.floor(state.protectedCtxScoreMin * wSfProtectedCapRatio)
      : Infinity;

    const isOpenModifierForSemFloor = Boolean(
      (state.prevIsEn &&
        (EN_DETERMINERS.has(state.prevLower) ||
          EN_ATTRIBUTIVE_ADJS.has(state.prevLower) ||
          EN_NOUN_MODIFIERS.has(state.prevLower) ||
          EN_TRANSITIVE_VERBS.has(state.prevLower) ||
          state.prevLower === 'to' || state.prevLower === 'in' || state.prevLower === 'on' ||
          state.prevLower === 'for' || state.prevLower === 'with')) ||
        (state.prevIsRu &&
          state.ruTargetSlot &&
          (state.ruTargetSlot.prevIsAdj ||
            state.ruTargetSlot.source === 'prep' ||
            state.ruTargetSlot.source === 'det' ||
            state.ruTargetSlot.source === 'intersect' ||
            state.ruTargetSlot.source === 'num' ||
            (state.ruTargetSlot.source === 'verb' && state.ruTargetSlot.caseMask !== 0)))
    );

    const applyFloorToWord = (targetRawWord, candCosSim, knownIdx) => {
      if (!targetRawWord || (!state.hyphenSupport && targetRawWord.indexOf('-') !== -1)) return;
      let idx = knownIdx !== undefined ? knownIdx : -1;
      let targetNorm = '';
      if (idx >= 0) {
        targetNorm = index.norms[idx];
        if (state.foldEquivalence ? !targetNorm.startsWith(state.normPrefix) : !index.words[idx].startsWith(state.lowerPrefix)) return;
      } else {
        targetNorm = normalizeWithFold(targetRawWord, state.foldCfg);
        if (state.foldEquivalence ? !targetNorm.startsWith(state.normPrefix) : !targetRawWord.startsWith(state.lowerPrefix)) return;
        idx = findExactWordIndexByNorm(index, targetRawWord, targetNorm);
        if (idx === -1 && state.foldEquivalence) {
          const normIndices = lookupNormIndices(index, targetNorm);
          if (normIndices && normIndices.length > 0) idx = normIndices[0];
        }
      }
      const rawForDisplay = idx >= 0 ? index.words[idx] : targetRawWord;
      const displayWord = pickPrefixDisplayWord(state, rawForDisplay, targetNorm);
      if (displayWord === state.lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet) || isIgnored(rawForDisplay, state.ignoredWordsSet)) return;
      const dRec = state.dismissalBucket
        ? state.dismissalBucket.get(displayWord) || (rawForDisplay !== displayWord ? state.dismissalBucket.get(rawForDisplay) : null)
        : null;
      if (dRec) return;

      let curScore = state.scoredMap.get(displayWord) || 0;
      if (!(curScore > 0)) {
        if (idx >= 0) considerPrefixCandidateIdx(state, idx);
        else injectPrefixContextWord(state, targetRawWord, false);
        curScore = state.scoredMap.get(displayWord) || 0;
        if (!(curScore > 0)) return;
      }

      const gMult = state.prevLower
        ? (state.prevIsRu ? getPrefixRuGrammarMult(state, displayWord) : 1) *
          (state.prevIsEn ? getEnGrammarMultiplier(state.prev2Lower, state.prevLower, displayWord) : 1)
        : 1;
      if (gMult < wSfGrammarMin) return;
      const gMultEff = gMult > 1 ? 1 + (gMult - 1) * wSfGrammarPosDamp : gMult;
      const baseFreq = idx >= 0 ? index.freqs[idx] : getBaseFrequency(index, targetRawWord, state.foldCfg);
      const freqFactor = Math.min(wSfFreqCap, wSfFreqBase + Math.log10(Math.max(wSfFreqMinVal, baseFreq)) * wSfFreqLog10);

      let headVerbBonus = 0;
      if (state.headGovRow >= 0 && typeof computeWordPairCosSimByRow === 'function') {
        const vCos = computeWordPairCosSimByRow(
          state.headGovRow, displayWord, state.context.semanticEmbeddings,
          state.semanticLangId, state.semanticLangId === 'ru' ? state.ruMorph : null
        );
        if (vCos > wSfVerbCosMin) {
          headVerbBonus = Math.min(wSfVerbBonusCap, (vCos - wSfVerbCosMin) * wSfVerbCosSlope);
        }
      }
      if (state.skipGovWords && (state.skipGovWords.has(displayWord) || state.skipGovWords.has(targetNorm))) {
        headVerbBonus = Math.min(wSfVerbTotalCap, headVerbBonus + wSfSkipGovAdd);
      }
      const effCos = candCosSim + headVerbBonus;

      let rawFloor = 0;
      if (state.len === 2) {
        let relFloor = 0;
        let canOvertakeA1 = false;
        const a1GrammarProtected = a1GrammarMult >= wSfA1GrammarStrong && gMult < a1GrammarMult * wSfA1GrammarRatio;
        const a1WrongGrammar = a1GrammarMult < wSfA1GrammarWrong && gMult >= wSfA1GrammarStrong;
        const strongSemMargin =
          isOpenModifierForSemFloor &&
          state.distinctTopicCount >= wSfStrongMarginTopics &&
          baseFreq >= wSfStrongMarginFreq &&
          effCos >= wSfStrongMarginCos &&
          effCos >= a1EffCos + wSfStrongMarginDelta;
        if ((!a1HasBigram && !a1GrammarProtected && a1SemBoost < wSfA1SemWeakMax) || a1WrongGrammar) {
          if (effCos >= wSfL2HighCos) {
            canOvertakeA1 = true;
            const t = Math.min(1, (effCos - wSfL2HighCos) / wSfL2HighSpan);
            relFloor = a1 * wSfL2HighLo + (a1 * wSfL2HighHi - a1 * wSfL2HighLo) * t;
          } else if (effCos >= wSfL2MidCos) {
            if (a1WrongGrammar) canOvertakeA1 = true;
            const t = (effCos - wSfL2MidCos) / wSfL2MidSpan;
            const midHi = Math.max(a2 * wSfL2MidA2Ratio, a1 * wSfL2MidA1Ratio);
            relFloor = a3 * wSfL2A3Ratio + (midHi - a3 * wSfL2A3Ratio) * t;
          } else {
            const t = Math.max(0, (effCos - wSfL2LowCos) / wSfL2LowSpan);
            relFloor = a4 * wSfL2A4Ratio + (a3 * wSfL2A3Ratio - a4 * wSfL2A4Ratio) * t;
          }
        } else if (!a1GrammarProtected && strongSemMargin) {
          canOvertakeA1 = true;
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
        const staticFloor = Math.round((effCos - wSfStaticCosBase) * (state.semanticLangId === 'en' ? wSfStaticScaleEn : wSfStaticScaleRu));
        rawFloor = Math.round(Math.max(relFloor, staticFloor) * prioMult * gMultEff * freqFactor);
        if (!canOvertakeA1 && a1 > 0 && rawFloor >= a1) {
          rawFloor = Math.floor(a1 * wSfL2GuardedA1Cap);
        }
      } else {
        const t = Math.max(0, Math.min(1, (candCosSim - wSfL1CosBase) / wSfL1CosSpan));
        const relFloor = a4 * wSfL1A4Ratio + (a3 * wSfL1A3Ratio - a4 * wSfL1A4Ratio) * t;
        rawFloor = Math.round(relFloor * prioMult * gMultEff * freqFactor);
        if (a2 > 0) rawFloor = Math.min(rawFloor, Math.floor(a2 * wSfL1A2Cap));
      }
      if (rawFloor > protectedCap) rawFloor = protectedCap;
      if (rawFloor > curScore) state.scoredMap.set(displayWord, rawFloor);
    };

    const semOutIdxs = [];
    const seenSemFloor = new Set();
    const semInfOpts =
      state.semanticLangId === 'ru' &&
      state.ruTargetSlot &&
      state.ruMorph &&
      state.ruTargetSlot.readings &&
      state.ruTargetSlot.readings.length > 0 &&
      typeof inflectRuToSlot === 'function'
        ? {
            yoMode: state.yoMode,
            hyphenSupport: state.hyphenSupport,
            allowInflectedInput: true,
            prefixNorm: state.foldEquivalence ? state.normPrefix : '',
            _outIndices: semOutIdxs
          }
        : null;
    for (let i = 0; i < semCands.length; i += 1) {
      const sc = semCands[i];
      const w = sc.word;
      if (!w) continue;
      if (semInfOpts) {
        semOutIdxs.length = 0;
        let inflected = inflectRuToSlot(w, state.ruTargetSlot, state.ruMorph, index, state.foldCfg, semInfOpts, state.context);
        if (inflected.length === 0 && !state.ruTargetSlot.prevIsAdj && typeof inflectRuAdjToSlot === 'function') {
          semOutIdxs.length = 0;
          inflected = inflectRuAdjToSlot(w, state.ruTargetSlot, state.ruMorph, index, state.foldCfg, semInfOpts, state.context);
        }
        if (inflected.length > 0) {
          for (let k = 0; k < inflected.length; k += 1) {
            const iw = inflected[k];
            if (!seenSemFloor.has(iw)) {
              seenSemFloor.add(iw);
              applyFloorToWord(iw, sc.cosSim, semOutIdxs[k]);
            }
          }
          continue;
        }
      }
      if (!seenSemFloor.has(w)) {
        seenSemFloor.add(w);
        applyFloorToWord(w, sc.cosSim, -1);
      }
    }
  }

  // Дополняет список тематических слов до 4 in-vocab терминами из Session Vocabulary
  function collectNeuralTopicWithSession(state, neuralLangId, neuralRuMorph) {
    const base = Array.isArray(state.topicWords) ? state.topicWords.slice(0, 16) : [];
    const model = state.context.neuralLm;
    if (!model || base.length >= 10 || !Array.isArray(state.sessionWords) || state.sessionWords.length === 0) {
      return base;
    }
    const seen = new Set(base.map((w) => String(w || '').trim().toLowerCase()));
    let added = 0;
    for (let i = 0; i < state.sessionWords.length && added < 4 && base.length < 12; i += 1) {
      const it = state.sessionWords[i];
      const sw = (typeof it === 'string' ? it : (it && it.word ? it.word : '')).trim().toLowerCase();
      if (!sw || sw.length < 3 || seen.has(sw)) continue;
      const hit = lookupNeuralWordId(model, sw, neuralLangId, neuralRuMorph);
      if (hit && hit.id >= model.specialCount) {
        seen.add(sw);
        base.push(sw);
        added += 1;
      }
    }
    return base;
  }

  function applyPrefixNeuralOverrideFloor(state, candWords, candBaseScores, preRanked, logits, mults, cfg) {
    if (cfg.bestNeuralIdx <= 0 || isScorerDisabled(state.disabledScorers, 'prefix.neural_override_floor')) return;
    const bestW = candWords[cfg.bestNeuralIdx];
    const bestBaseSc = candBaseScores[cfg.bestNeuralIdx];
    const gapOverPostTop = Number.isFinite(logits[cfg.postTopIdx]) ? cfg.bestNeuralLogit - logits[cfg.postTopIdx] : cfg.gapOverTop0;
    const isTopRuNominalMismatch = Boolean(
      cfg.strongRuNominalMismatch &&
        !cfg.topIsHardProtected &&
        cfg.bestRuGram >= 2.0 &&
        cfg.gapOverTop0 >= 0.3
    );
    const canNeuralOverrideTop1 =
      (!cfg.topIsProtected && (cfg.neuralMargin >= cfg.wNOverrideMarginMin || cfg.gapOverTop0 >= cfg.wNOverrideGapOpen)) ||
      (!cfg.topIsHardProtected && cfg.hasTwoWordCtx && cfg.gapOverTop0 >= cfg.wNOverrideGapBi2) ||
      (cfg.richLeftCtx && cfg.gapOverTop0 >= cfg.wNOverrideGapRich) ||
      isTopRuNominalMismatch;
    const postTopOk =
      gapOverPostTop >= cfg.wNOverridePostGap ||
      (isTopRuNominalMismatch && (cfg.postTopIdx === 0 || cfg.postTopRuGram < 0.25));
    if (
      !cfg.weakSingleCtx &&
      !cfg.topIsHardProtected &&
      !cfg.topSemBlocked &&
      canNeuralOverrideTop1 &&
      postTopOk &&
      !state.personalProtectedWords.has(bestW) &&
      !state.starterTriWords.has(bestW)
    ) {
      const leadStrength = Math.max(cfg.neuralMargin, cfg.gapOverTop0);
      let floorTarget = cfg.maxUnprotectedNextSc * (leadStrength >= cfg.wNOverrideStrongLead ? cfg.wNOverrideFloorStrong : cfg.wNOverrideFloorNormal);
      if (Number.isFinite(cfg.protectedCap) && bestBaseSc < preRanked[0][1] && floorTarget > cfg.protectedCap) {
        floorTarget = Math.max(bestBaseSc, cfg.protectedCap);
      }
      const curBestSc = state.scoredMap.get(bestW) || bestBaseSc;
      if (floorTarget > curBestSc) {
        state.scoredMap.set(bestW, floorTarget);
        if (state.sourceMap.get(bestW) !== 'userDict' && state.sourceMap.get(bestW) !== 'session') {
          state.sourceMap.set(bestW, 'neural');
        }
      }
    }
  }

  // Этап 4: нейро-смешивание (2-layer int8 Transformer + защитный override floor + domain style)
  function applyPrefixNeuralRerank(state) {
    if (
      isScorerDisabled(state.disabledScorers, 'prefix.neural_rerank') ||
      !state.neuralEnabled ||
      !state.context.neuralLm ||
      typeof computeNeuralContextQuery !== 'function' ||
      typeof scoreNeuralCandidates !== 'function'
    ) {
      return;
    }

    let neuralLangId = state.semanticLangId;
    if (!neuralLangId) {
      const detLang = detectQueryLanguage(state.normPrefix, state.index.activeLangs);
      neuralLangId = detLang
        ? detLang.id
        : detectWordLangIdForUserEntry(state.normPrefix, state.context.registry, state.foldCfg);
    }
    if (neuralLangId !== 'ru' && neuralLangId !== 'en') return;

    let leftWords = null;
    if (Array.isArray(state.opts.leftContext) && state.opts.leftContext.length > 0) {
      leftWords = state.opts.leftContext;
    } else {
      const assembled = [];
      if (state.prev4Lower) assembled.push(state.prev4Lower);
      if (state.prev3Lower) assembled.push(state.prev3Lower);
      if (state.prev2Lower) assembled.push(state.prev2Lower);
      if (state.prevLower) assembled.push(state.prevLower);
      leftWords = assembled;
    }
    if (leftWords.length === 0 && state.prevPunct !== ',' && !state.isBOS) return;

    const neuralRuMorph = neuralLangId === 'ru' ? state.ruMorph : null;
    const ctxIds = buildNeuralContextIds(
      state.context.neuralLm,
      leftWords,
      state.prevPunct,
      state.prevClauseLower,
      state.isBOS,
      neuralLangId,
      neuralRuMorph
    );
    if (!ctxIds) return;
    const neuralTopics = collectNeuralTopicWithSession(state, neuralLangId, neuralRuMorph);
    const qVec = computeNeuralContextQuery(
      state.context.neuralLm,
      ctxIds,
      neuralTopics,
      neuralLangId,
      neuralRuMorph
    );
    if (!qVec) return;

    const wNRescueCap = T9_WEIGHTS.PREFIX_NEURAL_RESCUE_CAP;
    const wNTemp = T9_WEIGHTS.PREFIX_NEURAL_TEMPERATURE;
    const neuralRescuedWords = [];
    if (state.len <= 2 && typeof findNeuralPrefixCandidates === 'function') {
      const nPrefCands = findNeuralPrefixCandidates(
        state.context.neuralLm, qVec, state.normPrefix, neuralLangId, wNRescueCap, wNTemp
      );
      for (let i = 0; i < nPrefCands.length; i += 1) {
        const nw = nPrefCands[i].word;
        if (!nw) continue;
        if (!state.scoredMap.has(nw)) injectPrefixContextWord(state, nw, false);
        const displayNw = state.scoredMap.has(nw)
          ? nw
          : (state.strictYoEnabled && state.index.strictYoMap && state.index.strictYoMap.has(nw) && state.scoredMap.has(state.index.strictYoMap.get(nw))
            ? state.index.strictYoMap.get(nw)
            : '');
        if (displayNw) neuralRescuedWords.push(displayNw);
      }
    }
    if (state.scoredMap.size < 2) return;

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
    const wNPersonalSynergyDamp = T9_WEIGHTS.PREFIX_NEURAL_PERSONAL_SYNERGY_DAMP;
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

    const preRanked = Array.from(state.scoredMap.entries()).sort((a, b) => b[1] - a[1]);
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
      if (!inCandSet.has(rw) && state.scoredMap.has(rw)) {
        candWords.push(rw);
        candBaseScores.push(state.scoredMap.get(rw));
        inCandSet.add(rw);
        rescuedAdded += 1;
      }
    }
    const candCount = candWords.length;
    const logits = scoreNeuralCandidates(
      state.context.neuralLm, qVec, candWords, neuralLangId, neuralRuMorph, wNTemp
    );
    if (
      state.domainProfile &&
      state.context.semanticEmbeddings &&
      !isScorerDisabled(state.disabledScorers, 'prefix.domain_style') &&
      typeof applyDomainStyleBiasToLogits === 'function'
    ) {
      applyDomainStyleBiasToLogits(logits, candWords, state.context.semanticEmbeddings, state.domainProfile, neuralLangId, neuralRuMorph);
    }

    const topWord0 = candWords[0];
    const topIsHardProtected = state.personalProtectedWords.has(topWord0) || state.starterTriWords.has(topWord0);
    const topIsProtected = topIsHardProtected || state.bigramCtxWords.has(topWord0);
    const topHasStrongSem =
      Boolean(state.semanticCtxVec && state.hasDistinctTopicWord) &&
      computeSemanticBoost(
        state.semanticCtxVec, topWord0, state.context.semanticEmbeddings, neuralLangId, neuralRuMorph
      ) >= wNTopStrongSemMin;
    const hasTwoWordCtx = leftWords.length >= 2;
    const richLeftCtx = leftWords.length >= 3;
    const weakSingleCtx = leftWords.length <= 1 && !state.hasDistinctTopicWord && state.prevPunct !== ',';

    let maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_DEF_MAX_BOOST;
    let minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_DEF_MIN_PEN;
    let zGain = T9_WEIGHTS.PREFIX_NEURAL_DEF_ZGAIN;
    if (weakSingleCtx) {
      maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_WEAK_MAX_BOOST;
      minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_WEAK_MIN_PEN;
      zGain = T9_WEIGHTS.PREFIX_NEURAL_WEAK_ZGAIN;
    } else if (state.len <= 2) {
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
    let protectedCap = Number.isFinite(state.protectedCtxScoreMin)
      ? Math.floor(state.protectedCtxScoreMin * wNProtectedCapRatio)
      : Infinity;
    if (state.personalProtectedWords.has(topWord0) && preRanked[0][1] > 0) {
      protectedCap = Math.min(protectedCap, Math.floor(preRanked[0][1] * wNPersonalTopCapRatio));
    }

    let bestNeuralIdx = -1;
    let bestNeuralLogit = -1e30;
    let secondNeuralLogit = -1e30;
    for (let i = 0; i < candCount; i += 1) {
      const lv = logits[i];
      if (!Number.isFinite(lv)) continue;
      if (state.prevIsRu && state.ruTargetSlot && getPrefixRuGrammarMult(state, candWords[i]) < wNLeaderRuGrammarMin) continue;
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
        ((state.distinctTopicCount < 3 && gapOverTop0 >= wNSemUnblockFewTopicsGap) ||
          (gapOverTop0 >= wNSemUnblockLargeGap && Number.isFinite(logits[0]) && logits[0] < wNSemUnblockTop0MaxLogit))) &&
      !(hasTwoWordCtx &&
        !topIsHardProtected &&
        gapOverTop0 >= wNSemUnblockLargeGap &&
        Number.isFinite(logits[0]) &&
        logits[0] < wNSemUnblockTop0MaxLogit);

    let maxUnprotectedNextSc = preRanked[0][1];
    let postTopIdx = 0;

    for (let i = 0; i < candCount; i += 1) {
      const w = candWords[i];
      const baseSc = candBaseScores[i];
      let m = mults[i];
      if (!Number.isFinite(m) || m === 1.0) continue;

      const srcNow = state.sourceMap.get(w);
      if (state.personalProtectedWords.has(w)) {
        if (m < 1.0) continue;
        const damp = srcNow === 'userDict' || srcNow === 'session' ? wNPersonalSynergyDamp : wNPersonalPosDamp;
        m = 1.0 + (m - 1.0) * damp;
      } else if (state.starterTriWords.has(w)) {
        m = Math.max(wNStarterTriMinMult, Math.min(wNStarterTriMaxMult, m));
      }

      if (state.prevIsRu && state.ruTargetSlot) {
        const gMult = getPrefixRuGrammarMult(state, w);
        if (m > 1.0) {
          if (gMult < wNRuMorphBlockBelow) m = 1.0;
          else if (gMult < wNRuMorphDampBelow) m = 1.0 + (m - 1.0) * wNRuMorphDampFactor;
        } else if (gMult >= wNRuMorphProtectAt) {
          m = Math.max(wNRuMorphPenFloor, m);
        }
      }
      if (state.semanticCtxVec && state.hasDistinctTopicWord) {
        const sBoost = computeSemanticBoost(
          state.semanticCtxVec, w, state.context.semanticEmbeddings, neuralLangId, neuralRuMorph
        );
        if (m < 1.0 && sBoost >= wNSemProtectAt) {
          m = Math.max(wNSemPenFloor, m);
        } else if (m > 1.0 && topHasStrongSem && state.distinctTopicCount >= 3 && sBoost < wNNonTopicSemMax) {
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
          m = mults[0];
        }
      }

      let nextSc = baseSc * m;
      if (
        !state.personalProtectedWords.has(w) &&
        !state.starterTriWords.has(w) &&
        Number.isFinite(protectedCap) &&
        baseSc < preRanked[0][1] &&
        nextSc > protectedCap
      ) {
        nextSc = Math.max(baseSc, protectedCap);
      }
      state.scoredMap.set(w, nextSc);
      if (
        nextSc > baseSc &&
        m >= wNSourceMinMult &&
        !state.personalProtectedWords.has(w) &&
        srcNow !== 'userDict' &&
        srcNow !== 'session'
      ) {
        state.sourceMap.set(w, 'neural');
      }
      if (!state.personalProtectedWords.has(w) && !state.starterTriWords.has(w) && nextSc > maxUnprotectedNextSc) {
        maxUnprotectedNextSc = nextSc;
        postTopIdx = i;
      }
    }

    const isStrongRuNominalSlot = Boolean(
      state.prevIsRu &&
        state.ruTargetSlot &&
        state.ruTargetSlot.strength === 'strong' &&
        state.ruTargetSlot.expectsNominal
    );
    const top0RuGram = isStrongRuNominalSlot ? getPrefixRuGrammarMult(state, topWord0) : 1;
    const bestRuGram = isStrongRuNominalSlot && bestNeuralIdx > 0 ? getPrefixRuGrammarMult(state, candWords[bestNeuralIdx]) : 1;
    const postTopRuGram = isStrongRuNominalSlot ? getPrefixRuGrammarMult(state, candWords[postTopIdx]) : 1;

    applyPrefixNeuralOverrideFloor(state, candWords, candBaseScores, preRanked, logits, mults, {
      bestNeuralIdx, bestNeuralLogit, neuralMargin, gapOverTop0, postTopIdx, maxUnprotectedNextSc,
      protectedCap, topIsProtected, topIsHardProtected, topSemBlocked, hasTwoWordCtx, richLeftCtx, weakSingleCtx,
      strongRuNominalMismatch: isStrongRuNominalSlot && top0RuGram < 0.25,
      bestRuGram, postTopRuGram,
      wNOverrideMarginMin: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_MARGIN_MIN,
      wNOverrideGapOpen: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_GAP_OPEN,
      wNOverrideGapBi2: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_GAP_BI2,
      wNOverrideGapRich: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_GAP_RICH,
      wNOverridePostGap: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_POST_GAP,
      wNOverrideStrongLead: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_STRONG_LEAD,
      wNOverrideFloorStrong: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_FLOOR_STRONG,
      wNOverrideFloorNormal: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_FLOOR_NORMAL
    });

    if (state.opts.ghostCompose) {
      state.neuralMeta = {
        ctxIds,
        topicWords: neuralTopics,
        langId: neuralLangId,
        margin: neuralMargin
      };
    }
  }

  // Этап 5: финализация и выдача top-N префиксных подсказок
  function finalizePrefixCandidates(state) {
    const ranked = Array.from(state.scoredMap.entries()).sort((a, b) => b[1] - a[1]);
    const words = [];
    const scores = [];
    const sources = [];
    for (let i = 0; i < ranked.length && i < state.limit; i += 1) {
      const rw = ranked[i][0];
      words.push(rw);
      scores.push(ranked[i][1]);
      sources.push(state.sourceMap.get(rw) || '');
    }
    const bestFreq = ranked.length > 0 ? ranked[0][1] : 0;
    const bestWord = ranked.length > 0 ? ranked[0][0] : '';
    const secondFreq = ranked.length > 1 ? ranked[1][1] : 0;
    return {
      words,
      scores,
      sources,
      bestFreq,
      bestWord,
      secondFreq,
      semanticCtxVec: state.semanticCtxVec,
      semanticLangId: state.semanticLangId,
      neuralMeta: state.neuralMeta
    };
  }

  function collectPrefixMatches(index, normPrefix, lowerPrefix, limit, options, ctx) {
    const state = buildPrefixContext(index, normPrefix, lowerPrefix, limit, options, ctx);
    generatePrefixDictCandidates(state);
    generatePrefixUserCandidates(state);
    generatePrefixContextAndSessionCandidates(state);
    applyPrefixSemanticFloor(state);
    applyPrefixNeuralRerank(state);
    return finalizePrefixCandidates(state);
  }

  // === Нечёткий префиксный поиск (collectFuzzyPrefixMatches) ===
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
        if (d <= wMaxDist) list.push({ ch: b, d });
      }
      list.sort((x, y) => x.d - y.d);
      neighbors[a] = list.slice(0, wMaxCount).map((x) => x.ch);
    }
    FUZZY_PREFIX_KEY_NEIGHBORS[lang.id] = neighbors;
    return neighbors;
  }

  function generateFuzzyPrefixVariants(normPrefix, lang) {
    const len = normPrefix.length;
    const maxVariants = T9_WEIGHTS.FUZZY_PREFIX_MAX_VARIANTS;
    const wCostTranspose = T9_WEIGHTS.FUZZY_PREFIX_COST_TRANSPOSE;
    const wCostDupDel = T9_WEIGHTS.FUZZY_PREFIX_COST_DUP_DELETE;
    const wCostSingleDel = T9_WEIGHTS.FUZZY_PREFIX_COST_SINGLE_DELETE;
    const wCostSubFirst = T9_WEIGHTS.FUZZY_PREFIX_COST_SUB_FIRST;
    const wCostSubInner = T9_WEIGHTS.FUZZY_PREFIX_COST_SUB_INNER;
    const wCostKeyNeighbor = T9_WEIGHTS.FUZZY_PREFIX_COST_KEY_NEIGHBOR;
    const variants = [];
    const seenVariants = new Set([normPrefix]);

    const addVariant = (prefixStr, cost) => {
      if (variants.length >= maxVariants || !prefixStr || prefixStr.length < 3) return;
      if (seenVariants.has(prefixStr)) return;
      seenVariants.add(prefixStr);
      variants.push({ prefix: prefixStr, cost });
    };

    for (let i = 0; i < len - 1 && variants.length < maxVariants; i += 1) {
      if (normPrefix[i] !== normPrefix[i + 1]) {
        addVariant(normPrefix.slice(0, i) + normPrefix[i + 1] + normPrefix[i] + normPrefix.slice(i + 2), wCostTranspose);
      }
    }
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
    return variants;
  }

  function considerFuzzyPrefixIdx(fpState, idx, editCost) {
    const index = fpState.index;
    if (getWordLangId(index, idx) !== fpState.lang.id) return;
    const candNorm = index.norms[idx];
    if (!candNorm || candNorm.length < fpState.len + 1) return;
    const rawWord = index.words[idx];
    if (!fpState.hyphenSupport && rawWord.indexOf('-') !== -1) return;
    if (!fpState.foldEquivalence && rawWord.indexOf('ё') !== -1 && fpState.lowerPrefix.indexOf('ё') === -1) return;

    let displayWord = rawWord;
    if (fpState.strictYoEnabled && candNorm === rawWord) {
      const yoForm = index.strictYoMap.get(rawWord);
      if (yoForm && !Object.prototype.hasOwnProperty.call(fpState.userDict, rawWord) && !isIgnored(yoForm, fpState.ignoredWordsSet)) {
        displayWord = yoForm;
      }
    }
    if (displayWord === fpState.lowerPrefix || isIgnored(displayWord, fpState.ignoredWordsSet) || isIgnored(rawWord, fpState.ignoredWordsSet)) {
      return;
    }

    const baseFreq = index.freqs[idx];
    let boostCount = 0;
    let boostTs = 0;
    if (fpState.learningEnabled) {
      if (fpState.userBoosts[displayWord]) {
        boostCount = fpState.userBoosts[displayWord];
        boostTs = fpState.userBoostTimestamps ? (fpState.userBoostTimestamps[displayWord] || 0) : 0;
      } else if (fpState.userBoosts[rawWord]) {
        boostCount = fpState.userBoosts[rawWord];
        boostTs = fpState.userBoostTimestamps ? (fpState.userBoostTimestamps[rawWord] || 0) : 0;
      }
    }

    let ctxMatch = null;
    if (fpState.ctxLookup) {
      ctxMatch = lookupContextMatch(fpState.ctxLookup, displayWord, candNorm, fpState.foldCfg);
      if (!ctxMatch && rawWord !== displayWord) {
        ctxMatch = lookupContextMatch(fpState.ctxLookup, rawWord, null, fpState.foldCfg);
      }
    }
    const hasTopic = Boolean(fpState.topicSet && (fpState.topicSet.has(displayWord) || fpState.topicSet.has(rawWord)));
    if (baseFreq < fpState.w.minBaseFreq && boostCount <= 0 && !ctxMatch && !hasTopic) return;

    const prioMult = resolveWordLangPriorityWeight(fpState.lang.id, fpState.priorityLang);
    let score = (baseFreq + computeEffectiveBoostScore(boostCount, boostTs, fpState.nowMs)) * prioMult;
    const w = fpState.w;
    if (ctxMatch) {
      if (ctxMatch.tier === 'user_trigram') {
        const recency = computeRecencyDecay(ctxMatch.updatedAt, w.recencyHalfLife, w.recencyFloor, fpState.nowMs);
        score = Math.max(score * w.userTriMult * recency, w.userTriFloor * recency);
      } else if (ctxMatch.tier === 'starter_trigram') {
        score = Math.max(score * w.starterTriMult, w.starterTriFloor);
      } else if (ctxMatch.tier === 'corpus_trigram') {
        score = Math.max(score * w.corpusTriMult, w.corpusTriFloor);
      } else if (ctxMatch.tier === 'user_bigram') {
        const recency = computeRecencyDecay(ctxMatch.updatedAt, w.recencyHalfLife, w.recencyFloor, fpState.nowMs);
        score = Math.max(score * w.userBiMult * recency, w.userBiFloor * recency);
      } else if (ctxMatch.tier === 'starter_bigram') {
        score *= w.starterBiMult;
      } else if (ctxMatch.tier === 'corpus_bigram') {
        score *= w.corpusBiBase + Math.min(w.corpusBiCap, Math.log10((ctxMatch.freq || 1) + 1) * w.corpusBiLog10);
      }
    }
    if (hasTopic) {
      score = Math.max(score * w.topicMult, w.topicFloor);
    }
    if (fpState.prevLower) {
      let ruG = getRuGrammarCaseMultiplier(fpState.prev2Lower, fpState.prevLower, displayWord);
      if (fpState.ruFuzzySlot && fpState.ruMorphFuzzy && typeof scoreRuSlotAgreement === 'function') {
        const m = scoreRuSlotAgreement(displayWord, fpState.ruFuzzySlot, fpState.ruMorphFuzzy);
        if (m !== 1) ruG = (m > 1 && fpState.prevLower === 'по' && ruG > m) ? ruG : m;
      }
      const gMult = ruG * getEnGrammarMultiplier(fpState.prev2Lower, fpState.prevLower, displayWord);
      if (!ctxMatch) {
        score *= gMult;
      } else if (ctxMatch.tier === 'corpus_bigram' || ctxMatch.tier === 'starter_bigram') {
        if (gMult !== 1) {
          if ((fpState.prevLower === 'a' || fpState.prevLower === 'an') && gMult < w.enArtPenMax) {
            score *= gMult;
          } else {
            score *= gMult > 1 ? 1 + (gMult - 1) * w.grammarPosDamp : Math.max(w.grammarNegFloor, gMult);
          }
        }
      }
    }

    score *= Math.max(w.editPenFloor, 1 - editCost * w.editPenSlope) * w.globalDiscount;
    if (fpState.dismissalBucket) {
      const dRec =
        fpState.dismissalBucket.get(displayWord) ||
        (rawWord !== displayWord ? fpState.dismissalBucket.get(rawWord) : null);
      if (dRec) score *= computeDismissalMultiplier(dRec, fpState.nowMs);
    }

    const prevScore = fpState.scoredMap.get(displayWord) || 0;
    if (score > prevScore) fpState.scoredMap.set(displayWord, score);
  }

  function probeFuzzyPrefixRange(fpState, range, editCost, filterTail, filterAt) {
    const span = range.end - range.start;
    if (span <= 0 || fpState.checkedCandidates >= fpState.maxCheckedCandidates) return;
    const index = fpState.index;
    if (span <= fpState.w.directSpanMax && !filterTail) {
      for (let p = range.start; p < range.end; p += 1) {
        if (fpState.checkedCandidates >= fpState.maxCheckedCandidates) break;
        fpState.checkedCandidates += 1;
        considerFuzzyPrefixIdx(fpState, index.sortedIndices[p], editCost);
      }
      return;
    }
    const scanCap = filterTail ? Math.min(span, fpState.w.scanCapTail) : Math.min(span, fpState.w.scanCapPlain);
    const maxKeep = fpState.w.topKeep;
    const topIdx = [];
    const topFreq = [];
    let minFreq = -1;
    let minSlot = 0;

    for (let off = 0; off < scanCap; off += 1) {
      if (fpState.checkedCandidates >= fpState.maxCheckedCandidates) break;
      fpState.checkedCandidates += 1;
      const idx = index.sortedIndices[range.start + off];
      const f = index.freqs[idx];
      if (topIdx.length >= maxKeep && f <= minFreq) continue;
      if (getWordLangId(index, idx) !== fpState.lang.id) continue;
      const candNorm = index.norms[idx];
      if (filterTail) {
        if (candNorm.length < fpState.len + 2 || !candNorm.startsWith(filterTail, filterAt)) continue;
      } else if (candNorm.length < fpState.len + 1) {
        continue;
      }
      if (topIdx.length < maxKeep) {
        const slot = topIdx.length;
        topIdx.push(idx);
        topFreq.push(f);
        if (slot === 0 || f < minFreq) { minFreq = f; minSlot = slot; }
      } else {
        topIdx[minSlot] = idx;
        topFreq[minSlot] = f;
        minFreq = topFreq[0];
        minSlot = 0;
        for (let t = 1; t < maxKeep; t += 1) {
          if (topFreq[t] < minFreq) { minFreq = topFreq[t]; minSlot = t; }
        }
      }
    }
    for (let i = 0; i < topIdx.length; i += 1) {
      considerFuzzyPrefixIdx(fpState, topIdx[i], editCost);
    }
  }

  function collectFuzzyPrefixMatches(index, normPrefix, lowerPrefix, limit, options, ctx) {
    if (!index || !normPrefix || normPrefix.length < T9_WEIGHTS.FUZZY_PREFIX_MIN_LEN || normPrefix.length > T9_WEIGHTS.FUZZY_PREFIX_MAX_LEN) {
      return { words: [], entries: [] };
    }
    const startedAt = performance.now();
    const lang = detectQueryLanguage(normPrefix, index.activeLangs);
    if (!lang) return { words: [], entries: [] };

    const opts = options || {};
    const context = ctx || {};
    const foldCfg = context.foldCfg || buildFoldConfig(context.registry);
    const settings = context.settings || {};
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const prevLower = opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const prev2Lower = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    let topicSet = null;
    if (topicWords.length > 0) {
      topicSet = new Set();
      for (let i = 0; i < topicWords.length && i < PREFIX_W_TOPIC_MAX_WORDS; i += 1) {
        const tw = String(topicWords[i] || '').trim().toLowerCase();
        if (tw) topicSet.add(tw);
      }
    }
    const ruMorphFuzzy = context.ruMorph || null;
    const fpState = {
      index,
      lang,
      normPrefix,
      lowerPrefix,
      len: normPrefix.length,
      foldCfg,
      hyphenSupport: opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false,
      priorityLang: opts.priorityLanguage || settings.priorityLanguage || 'auto',
      prevLower,
      prev2Lower,
      topicSet,
      learningEnabled: settings.learningEnabled !== false,
      strictYoEnabled: yoMode === 'force',
      foldEquivalence: yoMode !== 'off',
      userDict: context.userDict || {},
      userBoosts: context.userBoosts || {},
      userBoostTimestamps: context.userBoostTimestamps || null,
      ignoredWordsSet: context.ignoredWordsSet,
      ruMorphFuzzy,
      ruFuzzySlot: prevLower && lang.id === 'ru' && ruMorphFuzzy && typeof inferRuTargetSlot === 'function'
        ? inferRuTargetSlot(prev2Lower, prevLower, ruMorphFuzzy)
        : null,
      nowMs: Number.isFinite(context.nowMs) ? context.nowMs : (Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()),
      maxCheckedCandidates: T9_WEIGHTS.FUZZY_PREFIX_MAX_CHECKED_CANDIDATES,
      checkedCandidates: 0,
      ctxLookup: prevLower ? buildQueryContextLookup(prev2Lower, prevLower, context, foldCfg, index.activeLangSet || null) : null,
      dismissalBucket: context.dismissalsByPrefix && context.dismissalsByPrefix.size > 0 ? context.dismissalsByPrefix.get(normPrefix) || null : null,
      scoredMap: new Map(),
      w: {
        minBaseFreq: T9_WEIGHTS.FUZZY_PREFIX_MIN_BASE_FREQ,
        recencyHalfLife: PREFIX_W_RECENCY_HALF_LIFE,
        recencyFloor: PREFIX_W_RECENCY_FLOOR,
        userTriMult: T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_TRI_MULT,
        userTriFloor: T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_TRI_FLOOR,
        starterTriMult: T9_WEIGHTS.FUZZY_PREFIX_CTX_STARTER_TRI_MULT,
        starterTriFloor: T9_WEIGHTS.FUZZY_PREFIX_CTX_STARTER_TRI_FLOOR,
        corpusTriMult: T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_TRI_MULT,
        corpusTriFloor: T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_TRI_FLOOR,
        userBiMult: T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_BI_MULT,
        userBiFloor: T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_BI_FLOOR,
        starterBiMult: T9_WEIGHTS.FUZZY_PREFIX_CTX_STARTER_BI_MULT,
        corpusBiBase: T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_BI_BASE,
        corpusBiCap: T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_BI_CAP,
        corpusBiLog10: T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_BI_LOG10,
        topicMult: T9_WEIGHTS.FUZZY_PREFIX_TOPIC_MULT,
        topicFloor: T9_WEIGHTS.FUZZY_PREFIX_TOPIC_FLOOR,
        enArtPenMax: PREFIX_W_GRAMMAR_EN_ART_PEN_MAX,
        grammarPosDamp: PREFIX_W_GRAMMAR_WITH_BI_POS_DAMP,
        grammarNegFloor: PREFIX_W_GRAMMAR_WITH_BI_NEG_FLOOR,
        editPenFloor: T9_WEIGHTS.FUZZY_PREFIX_EDIT_PENALTY_FLOOR,
        editPenSlope: T9_WEIGHTS.FUZZY_PREFIX_EDIT_PENALTY_SLOPE,
        globalDiscount: T9_WEIGHTS.FUZZY_PREFIX_GLOBAL_DISCOUNT,
        directSpanMax: T9_WEIGHTS.FUZZY_PREFIX_DIRECT_SPAN_MAX,
        scanCapTail: T9_WEIGHTS.FUZZY_PREFIX_SCAN_CAP_TAIL,
        scanCapPlain: T9_WEIGHTS.FUZZY_PREFIX_SCAN_CAP_PLAIN,
        topKeep: T9_WEIGHTS.FUZZY_PREFIX_TOP_KEEP
      }
    };

    const emergencyTimeoutMs = T9_WEIGHTS.FUZZY_PREFIX_EMERGENCY_MS;
    const wCostMissingChar = T9_WEIGHTS.FUZZY_PREFIX_COST_MISSING_CHAR;
    const variants = generateFuzzyPrefixVariants(normPrefix, lang);
    for (let i = 0; i < variants.length; i += 1) {
      if (fpState.checkedCandidates >= fpState.maxCheckedCandidates) break;
      if ((i & 3) === 3 && performance.now() - startedAt > emergencyTimeoutMs) break;
      const v = variants[i];
      const range = findPrefixRange(index.norms, index.sortedIndices, v.prefix);
      if (range.end > range.start) probeFuzzyPrefixRange(fpState, range, v.cost, '', 0);
    }

    if (
      fpState.checkedCandidates < fpState.maxCheckedCandidates &&
      performance.now() - startedAt <= emergencyTimeoutMs &&
      fpState.scoredMap.size < limit * 2
    ) {
      const freqChars = lang.id === 'ru' ? 'оеаинтрс' : 'etaoinrs';
      const minSplit = Math.max(3, fpState.len - 3);
      for (let k = fpState.len - 1; k >= minSplit; k -= 1) {
        if (fpState.checkedCandidates >= fpState.maxCheckedCandidates || performance.now() - startedAt > emergencyTimeoutMs) break;
        const head = normPrefix.slice(0, k);
        const tail = normPrefix.slice(k);
        const range = findPrefixRange(index.norms, index.sortedIndices, head);
        const span = range.end - range.start;
        if (span <= 0) continue;
        if (span <= fpState.w.scanCapTail) {
          probeFuzzyPrefixRange(fpState, range, wCostMissingChar, tail, k + 1);
        } else {
          for (let c = 0; c < freqChars.length; c += 1) {
            if (fpState.checkedCandidates >= fpState.maxCheckedCandidates || performance.now() - startedAt > emergencyTimeoutMs) break;
            const subRange = findPrefixRange(index.norms, index.sortedIndices, head + freqChars[c] + tail);
            if (subRange.end > subRange.start) probeFuzzyPrefixRange(fpState, subRange, wCostMissingChar, '', 0);
          }
        }
      }
    }

    if (fpState.scoredMap.size === 0) return { words: [], entries: [] };
    const ranked = Array.from(fpState.scoredMap.entries()).sort((a, b) => b[1] - a[1]);
    const words = [];
    const entries = [];
    for (let i = 0; i < ranked.length && i < limit; i += 1) {
      words.push(ranked[i][0]);
      entries.push({ word: ranked[i][0], score: ranked[i][1] });
    }
    return { words, entries };
  }
