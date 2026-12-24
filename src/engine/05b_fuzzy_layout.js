  // === Пороговые режимы, разделение склеек, защита сленга и конвейер findFuzzyAndLayoutCandidates ===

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

  function findFusedTripleSplit(index, normQuery, activeLangId, ignoredWordsSet) {
    if (!normQuery || normQuery.length < 7 || normQuery.length > 24) return null;
    if (activeLangId === 'ru') {
      if (!/^[а-яё]+$/.test(normQuery)) return null;
    } else if (activeLangId === 'en') {
      if (!/^[a-z]+$/.test(normQuery)) return null;
    } else {
      return null;
    }
    const minTokenFreq = T9_WEIGHTS.FUSED_TRIPLE_MIN_TOKEN_FREQ;
    const tokenFreq = (token) => {
      if (!token) return 0;
      const idxs = lookupNormIndices(index, token);
      if (!idxs) return 0;
      let bestFreq = 0;
      for (let i = 0; i < idxs.length; i += 1) {
        const idx = idxs[i];
        if (getWordLangId(index, idx) !== activeLangId) continue;
        if (isIgnored(index.words[idx], ignoredWordsSet)) continue;
        if (index.freqs[idx] > bestFreq) bestFreq = index.freqs[idx];
      }
      return bestFreq;
    };
    let best = null;
    const n = normQuery.length;
    for (let i = 1; i <= n - 4; i += 1) {
      const t1 = normQuery.slice(0, i);
      if (t1.length === 1 && !SINGLE_CHAR_SPLIT_HEADS.has(t1)) continue;
      const f1 = tokenFreq(t1);
      if (f1 < minTokenFreq) continue;
      for (let j = i + 1; j <= n - 2; j += 1) {
        const t2 = normQuery.slice(i, j);
        const t3 = normQuery.slice(j);
        if (t2.length < 2) continue;
        if (t3.length < 2) continue;
        if (!COMMON_SPLIT_HEADS.has(t1) && !COMMON_SPLIT_HEADS.has(t2)) continue;
        const f2 = tokenFreq(t2);
        if (f2 < minTokenFreq) continue;
        const f3 = tokenFreq(t3);
        if (f3 < minTokenFreq) continue;
        const minF = Math.min(f1, f2, f3);
        const geom = Math.cbrt(f1 * f2 * f3);
        const score =
          Math.log10(minF + 1) * T9_WEIGHTS.SPLIT_RANK_MIN_FREQ_WEIGHT +
          Math.log10(geom + 1) * T9_WEIGHTS.SPLIT_RANK_GEOM_FREQ_WEIGHT +
          T9_WEIGHTS.FUSED_TRIPLE_SCORE_BASE;
        if (!best || score > best.score) {
          best = { word: `${t1} ${t2} ${t3}`, freq: minF, score };
        }
      }
    }
    return best;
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
    if (context.slangWordsSet && context.slangWordsSet.has(lowerWord)) return true;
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

  // === Конвейер скореров автокоррекции (FUZZY_SCORERS) ===
  const FUZZY_W_BG_USER_TRI = T9_WEIGHTS.FUZZY_BG_BONUS_USER_TRI;
  const FUZZY_W_BG_STARTER_TRI = T9_WEIGHTS.FUZZY_BG_BONUS_STARTER_TRI;
  const FUZZY_W_BG_CORPUS_TRI = T9_WEIGHTS.FUZZY_BG_BONUS_CORPUS_TRI;
  const FUZZY_W_BG_USER_BI = T9_WEIGHTS.FUZZY_BG_BONUS_USER_BI;
  const FUZZY_W_BG_STARTER_BI = T9_WEIGHTS.FUZZY_BG_BONUS_STARTER_BI;
  const FUZZY_W_BG_CORPUS_BI = T9_WEIGHTS.FUZZY_BG_BONUS_CORPUS_BI;
  const FUZZY_W_CTX_MULT_USER_TRI = T9_WEIGHTS.FUZZY_CTX_MULT_USER_TRI;
  const FUZZY_W_CTX_MULT_STARTER_TRI = T9_WEIGHTS.FUZZY_CTX_MULT_STARTER_TRI;
  const FUZZY_W_CTX_MULT_CORPUS_TRI = T9_WEIGHTS.FUZZY_CTX_MULT_CORPUS_TRI;
  const FUZZY_W_CTX_MULT_USER_BI = T9_WEIGHTS.FUZZY_CTX_MULT_USER_BI;
  const FUZZY_W_CTX_MULT_STARTER_BI = T9_WEIGHTS.FUZZY_CTX_MULT_STARTER_BI;
  const FUZZY_W_CTX_MULT_CORPUS_BI = T9_WEIGHTS.FUZZY_CTX_MULT_CORPUS_BI;
  const FUZZY_W_TOPIC_MAX_COST = T9_WEIGHTS.FUZZY_TOPIC_MAX_COST;
  const FUZZY_W_TOPIC_BONUS = T9_WEIGHTS.FUZZY_TOPIC_BONUS;
  const FUZZY_W_GRAM_POS_CAP = T9_WEIGHTS.FUZZY_GRAMMAR_POS_CAP;
  const FUZZY_W_GRAM_POS_SCALE = T9_WEIGHTS.FUZZY_GRAMMAR_POS_SCALE;
  const FUZZY_W_GRAM_NEG_FLOOR = T9_WEIGHTS.FUZZY_GRAMMAR_NEG_FLOOR;
  const FUZZY_W_GRAM_NEG_SCALE = T9_WEIGHTS.FUZZY_GRAMMAR_NEG_SCALE;
  const FUZZY_W_PHON_MIN_COST = T9_WEIGHTS.FUZZY_PHONETIC_MIN_COST;
  const FUZZY_W_PHON_MIN_FREQ = T9_WEIGHTS.FUZZY_PHONETIC_MIN_FREQ;
  const FUZZY_W_PHON_BONUS = T9_WEIGHTS.FUZZY_PHONETIC_BONUS;
  const FUZZY_W_FIRST_SAME = T9_WEIGHTS.FUZZY_FIRST_SAME_BONUS;
  const FUZZY_W_FIRST_SWAP = T9_WEIGHTS.FUZZY_FIRST_SWAP_BONUS;
  const FUZZY_W_PRIO_LANG = T9_WEIGHTS.FUZZY_PRIO_LANG_BONUS;
  const FUZZY_W_EN_APOS_MIN_FREQ = T9_WEIGHTS.FUZZY_EN_APOS_MIN_FREQ;
  const FUZZY_W_EN_APOS_BONUS = T9_WEIGHTS.FUZZY_EN_APOS_BONUS;
  const FUZZY_W_SCORE_COST_SLOPE = T9_WEIGHTS.FUZZY_SCORE_COST_SLOPE;
  const FUZZY_W_EDGE_EDIT_BONUS = T9_WEIGHTS.FUZZY_EDGE_EDIT_BONUS;

  const FUZZY_SCORERS = registerPipelineScorers('fuzzy', [
    {
      id: 'fuzzy.base_freq',
      pipeline: 'fuzzy',
      stage: 'scoring',
      ablatable: false,
      description: 'Базовый логарифм частоты кандидата автокоррекции',
      score(cand) {
        return Math.log10(cand.effectiveFreq + 1);
      }
    },
    {
      id: 'fuzzy.first_char_match',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус за совпадение или транспозицию первых букв при опечатке',
      score(cand) {
        return cand.sameFirst ? FUZZY_W_FIRST_SAME : cand.firstTwoSwap ? FUZZY_W_FIRST_SWAP : 0;
      }
    },
    {
      id: 'fuzzy.priority_lang',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус приоритетного языка пользователя в автокоррекции',
      score(cand, state) {
        return state.priorityLang !== 'auto' && cand.langId === state.priorityLang ? FUZZY_W_PRIO_LANG : 0;
      }
    },
    {
      id: 'fuzzy.ngram_context',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус N-граммного контекста кандидата автокоррекции',
      score(cand) {
        const ctxMatch = cand.ctxMatch;
        if (!ctxMatch) return 0;
        if (ctxMatch.tier === 'user_trigram') return FUZZY_W_BG_USER_TRI;
        if (ctxMatch.tier === 'starter_trigram') return FUZZY_W_BG_STARTER_TRI;
        if (ctxMatch.tier === 'corpus_trigram') return FUZZY_W_BG_CORPUS_TRI;
        if (ctxMatch.tier === 'user_bigram') return FUZZY_W_BG_USER_BI;
        if (ctxMatch.tier === 'starter_bigram') return FUZZY_W_BG_STARTER_BI;
        return FUZZY_W_BG_CORPUS_BI;
      }
    },
    {
      id: 'fuzzy.ru_grammar',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Русский падежно-грамматический бонус/штраф автокоррекции',
      score(cand) {
        const g = cand.grammarMult;
        if (g > 1) return Math.min(FUZZY_W_GRAM_POS_CAP, Math.log10(g) * FUZZY_W_GRAM_POS_SCALE);
        if (g < 1) return Math.max(FUZZY_W_GRAM_NEG_FLOOR, Math.log10(g) * FUZZY_W_GRAM_NEG_SCALE);
        return 0;
      }
    },
    {
      id: 'fuzzy.topic_match',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус совпадения кандидата опечатки с темой документа',
      score(cand) {
        return cand.hasTopicMatch ? FUZZY_W_TOPIC_BONUS : 0;
      }
    },
    {
      id: 'fuzzy.ru_phonetic',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Фонетический бонус для русских слов с совпавшим фонетическим ключом',
      score(cand) {
        return cand.isPhoneticIdentity ? FUZZY_W_PHON_BONUS : 0;
      }
    },
    {
      id: 'fuzzy.en_apostrophe',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус восстановления пропущенного апострофа в EN (dont -> don\'t)',
      score(cand) {
        return cand.isEnApostropheExact ? FUZZY_W_EN_APOS_BONUS : 0;
      }
    },
    {
      id: 'fuzzy.personal_tie',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Персональный тайбрейк по тепловой карте соседних клавиш пользователя',
      score(cand) {
        return cand.personalTieBonus || 0;
      }
    },
    {
      id: 'fuzzy.edge_edit',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус уверенности для одиночной замены в первой или последней букве',
      score(cand) {
        return cand.isEdgeEdit ? FUZZY_W_EDGE_EDIT_BONUS : 0;
      }
    },
    {
      id: 'fuzzy.edit_cost',
      pipeline: 'fuzzy',
      stage: 'scoring',
      ablatable: false,
      description: 'Штраф за взвешенную стоимость редактирования (клавиатурный Дамерау-Левенштейн)',
      score(cand) {
        return -cand.adjCost * FUZZY_W_SCORE_COST_SLOPE;
      }
    }
  ]);

  function buildFuzzyContext(index, lowerQuery, normQuery, bestPrefixFreq, options, ctx) {
    const opts = options || {};
    const context = ctx || {};
    const reg = getRegistry(context.registry);
    const foldCfg = context.foldCfg || buildFoldConfig(reg);
    const settings = context.settings || {};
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
      opts.keyboardProximity !== undefined ? opts.keyboardProximity !== false : settings.keyboardProximity !== false;
    const adaptiveAutocorrect =
      opts.adaptiveAutocorrect !== undefined ? opts.adaptiveAutocorrect !== false : settings.adaptiveAutocorrect !== false;
    const personalKeyDiscounts =
      adaptiveAutocorrect && context.personalKeyDiscounts && typeof context.personalKeyDiscounts === 'object'
        ? context.personalKeyDiscounts
        : null;
    const hyphenSupport =
      opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false;
    const ignoreUppercase =
      opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false;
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
    const rawToken = opts.rawWord ? String(opts.rawWord).trim() : '';
    const activeLangSet = index && index.activeLangSet ? index.activeLangSet : null;

    return {
      index,
      lowerQuery,
      normQuery,
      bestPrefixFreq,
      opts,
      context,
      reg,
      foldCfg,
      settings,
      userDict: context.userDict || {},
      userDictEntries: context.userDictEntries || [],
      userBoosts: context.userBoosts || {},
      userBoostTimestamps: context.userBoostTimestamps || null,
      ignoredWordsSet: context.ignoredWordsSet,
      learningEnabled: settings.learningEnabled !== false,
      allowTypos,
      allowLayout,
      yoMode,
      strictYoEnabled,
      foldEquivalence,
      minAutoLen,
      keyboardProximity,
      personalKeyDiscounts,
      hyphenSupport,
      ignoreUppercase,
      priorityLang,
      layoutDirection,
      aggressiveness,
      prevLower,
      prev2Lower,
      topicSet,
      activeLangSet,
      thresholds: getAggressivenessThresholds(aggressiveness, normQuery.length),
      rawToken,
      isDoubleCapsToken: allowTypos && isAccidentalDoubleCaps(rawToken),
      isMidSentenceCapitalized: isMidSentenceProperNoun(rawToken, prevLower),
      isTitleCaseWord: isTitleCaseToken(rawToken),
      isTechnicalToken: isProtectedTechnicalToken(rawToken),
      sessionWordsList: Array.isArray(opts.sessionWords) ? opts.sessionWords : [],
      nowMs: Number.isFinite(context.nowMs) ? context.nowMs : (Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()),
      disabledScorers: normalizeDisabledScorers(opts.disabledScorers || context.disabledScorers),
      inUser: false,
      knownFreq: 0,
      deferredStrictYoWord: '',
      activeMatchEarly: null,
      activeMatch: null,
      anyMatch: null,
      overrideMode: false,
      overrideMinRatio: 0,
      overrideTrailingOnly: false,
      overrideEnStrict: false,
      ctxLookup: null,
      queryPhonKey: '',
      seenIdx: new Set(),
      fuzzyCandidates: []
    };
  }

  // Детерминированные ранние защиты, жёсткое «ё», склейки, EN-контекст и RU морфо-фиксы
  function runFuzzyEarlyGuardsAndRules(state) {
    const { index, lowerQuery, normQuery, rawToken, foldCfg, userDict, ignoredWordsSet } = state;

    if (rawToken && state.ignoreUppercase && isProtectedUppercaseToken(rawToken)) {
      return { autocorrect: null, extras: [] };
    }
    if (
      (!state.allowTypos && !state.allowLayout && !state.strictYoEnabled) ||
      normQuery.length < state.minAutoLen ||
      isIgnored(lowerQuery, ignoredWordsSet) ||
      isProtectedSlangWord(lowerQuery, normQuery, state.opts, state.context)
    ) {
      return { autocorrect: null, extras: [] };
    }

    state.inUser = isInUserDict(lowerQuery, normQuery, state.yoMode, state.context);
    state.knownFreq = getBestKnownFrequency(index, lowerQuery, normQuery, state.yoMode);

    // Keep an unknown Pascal-style name intact. Double Shift is still
    // corrected when the entire lower-case spelling is attested.
    if (state.isDoubleCapsToken && !state.inUser && !state.knownFreq && /^[A-Z]/.test(rawToken)) {
      return {autocorrect: null, extras: []};
    }
    if (state.isDoubleCapsToken && (state.inUser || state.knownFreq >= T9_WEIGHTS.FUZZY_DOUBLE_CAPS_MIN_FREQ)) {
      let fixedWord = lowerQuery;
      if (
        state.strictYoEnabled &&
        normalizeWithFold(lowerQuery, foldCfg) === lowerQuery &&
        !Object.prototype.hasOwnProperty.call(userDict, lowerQuery)
      ) {
        const strictYoWord = index.strictYoMap.get(normQuery);
        if (strictYoWord && !isIgnored(strictYoWord, ignoredWordsSet)) fixedWord = strictYoWord;
      }
      if (!isIgnored(fixedWord, ignoredWordsSet)) {
        return {
          autocorrect: { word: fixedWord, reason: 'typo', freq: Math.max(state.knownFreq, USER_DICT_BASE_WEIGHT) },
          extras: [fixedWord]
        };
      }
    }

    if (
      state.strictYoEnabled &&
      normalizeWithFold(lowerQuery, foldCfg) === lowerQuery &&
      !Object.prototype.hasOwnProperty.call(userDict, lowerQuery)
    ) {
      const strictYoWord = index.strictYoMap.get(normQuery);
      if (strictYoWord && strictYoWord !== lowerQuery && !isIgnored(strictYoWord, ignoredWordsSet)) {
        const strictBaseFreq = state.prevLower ? getBestKnownFrequency(index, strictYoWord, normQuery, 'off') : 999999;
        if (state.prevLower && strictBaseFreq <= T9_WEIGHTS.FUZZY_STRICT_YO_DEFER_MAX_FREQ) {
          state.deferredStrictYoWord = strictYoWord;
        } else {
          return {
            autocorrect: { word: strictYoWord, reason: 'yo', freq: USER_DICT_BASE_WEIGHT },
            extras: []
          };
        }
      }
    }

    if (state.inUser) return { autocorrect: null, extras: [] };

    if (state.sessionWordsList.length > 0) {
      for (let i = 0; i < state.sessionWordsList.length && i < 24; i += 1) {
        const it = state.sessionWordsList[i];
        const sw = typeof it === 'string' ? it.trim() : (it && it.word ? String(it.word).trim() : '');
        if (!sw) continue;
        const swLower = sw.toLowerCase();
        const swNorm = state.foldEquivalence ? normalizeWithFold(swLower, foldCfg) : swLower;
        if (swLower === lowerQuery || swNorm === normQuery) {
          return { autocorrect: null, extras: [] };
        }
      }
    }

    if (state.allowTypos && Object.prototype.hasOwnProperty.call(CURATED_FUSED_CORRECTIONS, normQuery)) {
      let fusedTarget = CURATED_FUSED_CORRECTIONS[normQuery];
      if (state.hyphenSupport || fusedTarget.indexOf('-') === -1) {
        if (state.yoMode === 'off') fusedTarget = normalizeWithFold(fusedTarget, foldCfg);
        if (!isIgnored(fusedTarget, ignoredWordsSet)) {
          return { autocorrect: { word: fusedTarget, reason: 'typo', freq: USER_DICT_BASE_WEIGHT }, extras: [fusedTarget] };
        }
      }
    }

    if (
      state.allowTypos &&
      state.aggressiveness !== 'soft' &&
      Object.prototype.hasOwnProperty.call(CURATED_FUSED_SMART_SPLITS, normQuery)
    ) {
      let smartFused = CURATED_FUSED_SMART_SPLITS[normQuery];
      if (state.hyphenSupport || smartFused.indexOf('-') === -1) {
        if (state.yoMode === 'off') smartFused = normalizeWithFold(smartFused, foldCfg);
        if (!isIgnored(smartFused.toLowerCase(), ignoredWordsSet) && !isAutocorrectSuppressed(lowerQuery, smartFused, state.context)) {
          return { autocorrect: { word: smartFused, reason: 'typo', freq: USER_DICT_BASE_WEIGHT }, extras: [smartFused] };
        }
      }
    }

    state.activeMatchEarly = detectQueryLanguage(normQuery, index.activeLangs);
    const activeMatchEarly = state.activeMatchEarly;

    if (
      state.allowTypos &&
      activeMatchEarly &&
      activeMatchEarly.id === 'en' &&
      state.aggressiveness !== 'soft' &&
      typeof getEnContextualAutocorrectCandidate === 'function'
    ) {
      const enFix = getEnContextualAutocorrectCandidate(
        index, state.prev2Lower, state.prevLower, lowerQuery, normQuery, state.opts, state.context, foldCfg
      );
      if (enFix && enFix.word) return { autocorrect: enFix, extras: [enFix.word] };
    }

    return runFuzzyRuMorphRules(state);
  }

  function runFuzzyRuMorphRules(state) {
    const { index, lowerQuery, normQuery, activeMatchEarly, foldCfg, userDict, ignoredWordsSet } = state;
    if (!state.allowTypos || !activeMatchEarly || activeMatchEarly.id !== 'ru') return null;

    if (normQuery.length >= 4 && /(?:еш|иш)$/.test(normQuery)) {
      const softHit = pickBestIndexedWordForLang(
        index, normQuery + 'ь', 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
      );
      if (softHit && softHit.freq >= T9_WEIGHTS.FUZZY_RU_SOFTSIGN_MIN_FREQ && softHit.freq >= Math.max(state.knownFreq * T9_WEIGHTS.FUZZY_RU_SOFTSIGN_RATIO, T9_WEIGHTS.FUZZY_RU_SOFTSIGN_MIN_FREQ)) {
        return { autocorrect: { word: softHit.word, reason: 'typo', freq: softHit.freq }, extras: [softHit.word] };
      }
    }

    if (normQuery.length >= 5 && /тса$/.test(normQuery)) {
      const stem = normQuery.slice(0, -3);
      const preferInf = Boolean(state.prevLower && RU_INFINITIVE_TRIGGERS.has(state.prevLower));
      const primaryHit = pickBestIndexedWordForLang(
        index, stem + (preferInf ? 'ться' : 'тся'), 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
      );
      const wRuTsaMinFreq = T9_WEIGHTS.FUZZY_RU_TSA_MIN_FREQ;
      const chosenTsa =
        primaryHit && primaryHit.freq >= wRuTsaMinFreq
          ? primaryHit
          : pickBestIndexedWordForLang(
              index, stem + (preferInf ? 'тся' : 'ться'), 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
            );
      if (chosenTsa && chosenTsa.freq >= wRuTsaMinFreq) {
        return { autocorrect: { word: chosenTsa.word, reason: 'typo', freq: chosenTsa.freq }, extras: [chosenTsa.word] };
      }
    }

    if (state.prevLower) {
      const wRuTsyaMinFreq = T9_WEIGHTS.FUZZY_RU_TSYA_MIN_FREQ;
      if (lowerQuery.endsWith('ться') && lowerQuery.length >= 6) {
        // Preserve the infinitive through an intervening dative pronoun.
        if (state.knownFreq > 0 && RU_DATIVE_IMPERSONAL_SUBJECTS.has(state.prevLower) && RU_INFINITIVE_TRIGGERS.has(state.prev2Lower)) {
          return { autocorrect: null, extras: [] };
        }
        const shouldBeFinite =
          RU_STRICT_FINITE_SUBJECTS.has(state.prevLower) ||
          (RU_DATIVE_IMPERSONAL_SUBJECTS.has(state.prevLower) &&
            RU_DATIVE_IMPERSONAL_TSYA.has(lowerQuery));
        if (shouldBeFinite) {
          const tsyaHit = pickBestIndexedWordForLang(
            index, normQuery.slice(0, -4) + 'тся', 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
          );
          if (tsyaHit && tsyaHit.freq >= wRuTsyaMinFreq) {
            return { autocorrect: { word: tsyaHit.word, reason: 'context', freq: tsyaHit.freq }, extras: [tsyaHit.word] };
          }
        }
      } else if (
        lowerQuery.endsWith('тся') &&
        lowerQuery.length >= 5 &&
        (RU_STRICT_INF_TRIGGERS.has(state.prevLower) || RU_INFINITIVE_TRIGGERS.has(state.prevLower))
      ) {
        const infHit = pickBestIndexedWordForLang(
          index, normQuery.slice(0, -3) + 'ться', 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
        );
        if (infHit && infHit.freq >= wRuTsyaMinFreq) {
          return { autocorrect: { word: infHit.word, reason: 'context', freq: infHit.freq }, extras: [infHit.word] };
        }
      }
    }

    if (
      state.hyphenSupport &&
      normQuery.length >= 4 &&
      normQuery.indexOf('-') === -1 &&
      state.knownFreq <= T9_WEIGHTS.FUZZY_RU_HYPHEN_KNOWN_MAX_FREQ
    ) {
      let bestHyphen = null;
      const minHyphenFreq = state.knownFreq > 0 ? T9_WEIGHTS.FUZZY_RU_HYPHEN_MIN_FREQ_KNOWN : T9_WEIGHTS.FUZZY_RU_HYPHEN_MIN_FREQ_UNKNOWN;
      const wHyphenKnownRatio = T9_WEIGHTS.FUZZY_RU_HYPHEN_KNOWN_RATIO;
      for (let k = 2; k <= normQuery.length - 2; k += 1) {
        const hHit = pickBestIndexedWordForLang(
          index, normQuery.slice(0, k) + '-' + normQuery.slice(k), 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
        );
        if (!hHit || hHit.freq < minHyphenFreq) continue;
        if (state.knownFreq > 0 && hHit.freq < state.knownFreq * wHyphenKnownRatio) continue;
        if (!bestHyphen || hHit.freq > bestHyphen.freq) bestHyphen = hHit;
      }
      if (bestHyphen) {
        return { autocorrect: { word: bestHyphen.word, reason: 'typo', freq: bestHyphen.freq }, extras: [bestHyphen.word] };
      }
    }

    return null;
  }

  // Контекстная коррекция real-word опечаток и падежных ошибок
  function tryFuzzyRealWordContextFix(state) {
    const { index, lowerQuery, normQuery, prevLower, prev2Lower, activeMatchEarly, foldCfg, context, ignoredWordsSet, userDict } = state;
    if (!(state.knownFreq > 0 && state.allowTypos && prevLower && activeMatchEarly && normQuery.length <= MAX_DP_LEN)) {
      return null;
    }
    const maxKnownFreq = state.aggressiveness === 'soft' ? T9_WEIGHTS.FUZZY_REALWORD_MAX_KNOWN_SOFT : T9_WEIGHTS.FUZZY_REALWORD_MAX_KNOWN_NORMAL;
    const minRatio =
      state.aggressiveness === 'soft'
        ? T9_WEIGHTS.FUZZY_REALWORD_MIN_RATIO_SOFT
        : state.aggressiveness === 'strict'
          ? T9_WEIGHTS.FUZZY_REALWORD_MIN_RATIO_STRICT
          : T9_WEIGHTS.FUZZY_REALWORD_MIN_RATIO_NORMAL;
    const maxCost =
      state.aggressiveness === 'soft'
        ? T9_WEIGHTS.FUZZY_REALWORD_MAX_COST_SOFT
        : state.aggressiveness === 'strict'
          ? T9_WEIGHTS.FUZZY_REALWORD_MAX_COST_STRICT
          : T9_WEIGHTS.FUZZY_REALWORD_MAX_COST_NORMAL;

    const existingCtxMatch = getContextMatchInfo(prev2Lower, prevLower, lowerQuery, normQuery, context, foldCfg, state.activeLangSet);
    const hasStrongExistingContext = Boolean(
      existingCtxMatch && !(existingCtxMatch.tier === 'user_bigram' && existingCtxMatch.freq < 2)
    );

    if (state.knownFreq <= maxKnownFreq && !hasStrongExistingContext) {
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
          for (let i = 0; i < uTri.length && i < wRwUserTriCap; i += 1) pushExpect(uTri[i].next, true, uTri[i].count || 1, true, false);
        }
        const sTri = context.starterTrigramsByPair && (context.starterTrigramsByPair.get(pairKey) || (context.starterTrigramsByNorm ? context.starterTrigramsByNorm.get(pairNorm) : null));
        if (sTri) {
          for (let i = 0; i < sTri.length && i < wRwStarterTriCap; i += 1) pushExpect(sTri[i], false, 1, true, true);
        }
        if (context.corpusNgrams && typeof forEachCorpusTrigram === 'function') {
          let addedTri = 0;
          forEachCorpusTrigram(
            context.corpusNgrams, prev2Lower, prev2Norm, prevLower, prevNorm, true, state.activeLangSet,
            (w) => {
              if (addedTri >= wRwCorpusTriCap) return;
              pushExpect(w, false, 1, true, false);
              addedTri += 1;
            }
          );
        } else {
          const cTri = context.corpusTrigramsByPair && (context.corpusTrigramsByPair.get(pairKey) || (context.corpusTrigramsByNorm ? context.corpusTrigramsByNorm.get(pairNorm) : null));
          if (cTri) {
            for (let i = 0; i < cTri.length && i < wRwCorpusTriCap; i += 1) {
              if (!state.activeLangSet || !cTri[i].lang || state.activeLangSet.has(cTri[i].lang)) pushExpect(cTri[i].word, false, 1, true, false);
            }
          }
        }
      }
      const userBgBucket = context.bigramsByPrev && context.bigramsByPrev.get(prevLower);
      if (userBgBucket) {
        for (let i = 0; i < userBgBucket.length && i < wRwUserBiCap; i += 1) pushExpect(userBgBucket[i].next, true, userBgBucket[i].count || 1, false, false);
      }
      const starterBg =
        (context.starterBigramsByPrev && context.starterBigramsByPrev.get(prevLower)) ||
        (state.yoMode !== 'off' && context.starterBigramsByNorm && context.starterBigramsByNorm.get(prevNorm));
      if (starterBg) {
        for (let i = 0; i < starterBg.length; i += 1) pushExpect(starterBg[i], false, 1, false, true);
      }
      if (context.corpusNgrams && typeof forEachCorpusBigram === 'function') {
        let addedBi = 0;
        forEachCorpusBigram(
          context.corpusNgrams, prevLower, prevNorm, state.yoMode !== 'off', state.activeLangSet,
          (w) => {
            if (addedBi >= wRwCorpusBiCap) return;
            pushExpect(w, false, 1, false, false);
            addedBi += 1;
          }
        );
      } else {
        const corpusBg =
          context.corpusBigramsByPrev &&
          (context.corpusBigramsByPrev.get(prevLower) ||
            (state.yoMode !== 'off' && context.corpusBigramsByNorm && context.corpusBigramsByNorm.get(prevNorm)));
        if (corpusBg) {
          for (let i = 0; i < corpusBg.length && i < wRwCorpusBiCap; i += 1) {
            if (!state.activeLangSet || !corpusBg[i].lang || state.activeLangSet.has(corpusBg[i].lang)) pushExpect(corpusBg[i].word, false, 1, false, false);
          }
        }
      }

      let bestContextCandidate = null;
      for (let i = 0; i < expectedNext.length; i += 1) {
        const item = expectedNext[i];
        const cand = item.word;
        if (cand === lowerQuery || isIgnored(cand, ignoredWordsSet)) continue;
        if (!state.hyphenSupport && cand.indexOf('-') !== -1) continue;
        const candNorm = normalizeWithFold(cand, foldCfg);
        if (candNorm === normQuery || Math.abs(candNorm.length - normQuery.length) > 1) continue;

        const dl = computeWeightedDamerauLevenshtein(normQuery, candNorm, activeMatchEarly, state.keyboardProximity, 1, state.personalKeyDiscounts);
        if (dl.edits !== 1) continue;
        const candFreq = getBestKnownFrequency(index, cand, candNorm, state.yoMode);
        const effectiveMaxCost =
          item.isTrigram && candFreq >= Math.max(state.knownFreq * wRwTriHighRatio, wRwTriHighFreq)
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
        if (candFreq < Math.max(state.knownFreq * effectiveRatio, minCandFreq)) continue;

        let finalCand = cand;
        if (state.strictYoEnabled && normalizeWithFold(finalCand, foldCfg) === finalCand && !Object.prototype.hasOwnProperty.call(userDict, finalCand)) {
          const yoVariant = index.strictYoMap.get(candNorm);
          if (yoVariant && !isIgnored(yoVariant, ignoredWordsSet)) finalCand = yoVariant;
        }
        const personalTieBonus =
          state.personalKeyDiscounts && dl.edits === 1 && normQuery.length === candNorm.length
            ? computePersonalAdjacentTieBonus(normQuery, candNorm, activeMatchEarly, state.keyboardProximity, state.personalKeyDiscounts)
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
          autocorrect: { word: bestContextCandidate.word, reason: 'context', freq: bestContextCandidate.freq },
          extras: [bestContextCandidate.word]
        };
      }
    }

    if (activeMatchEarly.id === 'ru' && state.aggressiveness !== 'soft' && !state.inUser) {
      const prepFix = getRuPrepositionalCaseCandidate(prev2Lower, prevLower, normQuery);
      if (prepFix && (!hasStrongExistingContext || prepFix.forceOverrideContext)) {
        const prepHit = pickBestIndexedWordForLang(
          index, prepFix.targetNorm, 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
        );
        if (prepHit && prepHit.word !== lowerQuery && prepHit.freq >= prepFix.minFreq) {
          return { autocorrect: { word: prepHit.word, reason: 'context', freq: prepHit.freq }, extras: [prepHit.word] };
        }
      }
      if (!existingCtxMatch && !state.isMidSentenceCapitalized && typeof getRuMorphCaseAutocorrectCandidate === 'function') {
        const morphFix = getRuMorphCaseAutocorrectCandidate(
          index, prev2Lower, prevLower, lowerQuery, normQuery, state.opts, context, foldCfg
        );
        if (morphFix && morphFix.word && morphFix.word !== lowerQuery) {
          return { autocorrect: { word: morphFix.word, reason: 'context', freq: morphFix.freq }, extras: [morphFix.word] };
        }
      }
    }
    return null;
  }

  function resolveFuzzyOverrideOrEarlyReturn(state) {
    const { index, lowerQuery, normQuery, knownFreq, activeMatchEarly, foldCfg, context, ignoredWordsSet, userDict } = state;
    if (!(knownFreq > 0)) return null;

    if (knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_RARE_MAX_FREQ) {
      state.overrideMode = true;
      state.overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_RARE_RATIO;
      return null;
    }
    if (knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_SHORT_MAX_FREQ && normQuery.length <= 4) {
      state.overrideMode = true;
      state.overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_SHORT_RATIO;
      return null;
    }
    if (activeMatchEarly && activeMatchEarly.id === 'en' && normQuery.length >= 5 && knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_EN_MAX_FREQ) {
      state.overrideMode = true;
      state.overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_EN_RATIO;
      state.overrideEnStrict = true;
      return null;
    }
    if (state.opts.isCommittedWord && normQuery.length >= 6 && knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_COMMIT_MAX_FREQ) {
      state.overrideMode = true;
      state.overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_COMMIT_RATIO;
      state.overrideTrailingOnly = true;
      return null;
    }
    if (
      state.opts.isCommittedWord &&
      activeMatchEarly &&
      activeMatchEarly.id === 'ru' &&
      normQuery.length >= 6 &&
      knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_RU_TAIL_MAX_FREQ &&
      /(?:тс|дн|ьн|чн|льк)$/.test(normQuery)
    ) {
      state.overrideMode = true;
      state.overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_RU_TAIL_RATIO;
      state.overrideTrailingOnly = true;
      return null;
    }

    if (state.allowTypos && !state.inUser && activeMatchEarly && normQuery.length >= 6 && knownFreq <= T9_WEIGHTS.FUZZY_EARLY_COMPOUND_MAX_KNOWN) {
      const splitCtxEarly = {
        bigramsByPrev: context.bigramsByPrev,
        starterBigramsByPrev: context.starterBigramsByPrev,
        starterBigramsByNorm: context.starterBigramsByNorm,
        corpusNgrams: context.corpusNgrams,
        corpusBigramsByPrev: context.corpusBigramsByPrev,
        corpusBigramsByNorm: context.corpusBigramsByNorm,
        ignoredWordsSet,
        hyphenSupport: state.hyphenSupport,
        yoMode: state.yoMode
      };
      const wEarlyCompMinPair = T9_WEIGHTS.FUZZY_EARLY_COMPOUND_MIN_PAIR;
      const wEarlyCompRatio = T9_WEIGHTS.FUZZY_EARLY_COMPOUND_RATIO;
      let bestCompound = null;
      for (let k = 2; k <= normQuery.length - 2; k += 1) {
        const pair = resolveSplitPairWords(index, normQuery.slice(0, k), normQuery.slice(k), activeMatchEarly.id, state.strictYoEnabled, splitCtxEarly, foldCfg);
        if (!pair || !pair.bgType) continue;
        const pairFreq = Math.min(pair.f1, pair.f2);
        if (pairFreq < wEarlyCompMinPair || pairFreq < knownFreq * wEarlyCompRatio) continue;
        if (!bestCompound || pairFreq > bestCompound.freq) bestCompound = { word: `${pair.w1} ${pair.w2}`, freq: pairFreq };
      }
      if (bestCompound) {
        return { autocorrect: { word: bestCompound.word, reason: 'typo', freq: bestCompound.freq }, extras: [bestCompound.word] };
      }
    }

    if (
      state.allowLayout &&
      state.prevLower &&
      knownFreq <= T9_WEIGHTS.FUZZY_EARLY_LAYOUT_MAX_KNOWN &&
      activeMatchEarly &&
      activeMatchEarly.layoutSwitchTarget &&
      index.activeLangSet &&
      index.activeLangSet.has(activeMatchEarly.layoutSwitchTarget) &&
      isLayoutDirectionAllowed(activeMatchEarly.id, activeMatchEarly.layoutSwitchTarget, state.layoutDirection) &&
      activeMatchEarly.layoutLowerMap
    ) {
      const targetLangObj = state.reg && state.reg.languageMap ? state.reg.languageMap[activeMatchEarly.layoutSwitchTarget] : null;
      if (targetLangObj && targetLangObj.singleLangLowerRe.test(normalizeWithFold(state.prevLower, foldCfg))) {
        const converted = convertLayoutCaseAware(state.rawToken, lowerQuery, activeMatchEarly, state.reg);
        if (converted && !isIgnored(converted, ignoredWordsSet)) {
          const convNorm = normalizeWithFold(converted, foldCfg);
          const crossHit = pickBestIndexedWordForLang(
            index, convNorm, targetLangObj.id, state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
          );
          if (crossHit && crossHit.freq >= T9_WEIGHTS.FUZZY_EARLY_LAYOUT_MIN_HIT && crossHit.freq >= knownFreq * T9_WEIGHTS.FUZZY_EARLY_LAYOUT_RATIO) {
            return { autocorrect: { word: crossHit.word, reason: 'layout', freq: crossHit.freq }, extras: [crossHit.word] };
          }
        }
      }
    }
    return { autocorrect: null, extras: [] };
  }

  // Этап 1A: поиск кандидата при забытой раскладке (точный, userDict, 1-edit SymSpell, префиксы)
  function findFuzzyLayoutCandidate(state) {
    let layoutWord = null;
    let layoutPrefixWords = [];
    const { index, anyMatch, foldCfg, ignoredWordsSet, userDict } = state;

    if (
      state.overrideMode ||
      !state.allowLayout ||
      !anyMatch.layoutSwitchTarget ||
      !index.activeLangSet ||
      !index.activeLangSet.has(anyMatch.layoutSwitchTarget) ||
      !isLayoutDirectionAllowed(anyMatch.id, anyMatch.layoutSwitchTarget, state.layoutDirection) ||
      !anyMatch.layoutLowerMap
    ) {
      return { layoutWord, layoutPrefixWords };
    }

    const converted = convertLayoutCaseAware(state.rawToken, state.lowerQuery, anyMatch, state.reg);
    if (!converted || isIgnored(converted, ignoredWordsSet)) return { layoutWord, layoutPrefixWords };

    const convNorm = normalizeWithFold(converted, foldCfg);
    // Missing final ь in a second-person verb typed on the Latin layout.
    // Require Russian context (possibly still awaiting its own layout response).
    if (anyMatch.id === 'en' && state.allowTypos && state.aggressiveness !== 'soft' &&
        /^[а-яё]{2,}[еи]ш$/u.test(convNorm) && /^(?:как|ты|rfr|ns)$/u.test(state.prevLower) &&
        !state.knownFreq && !userDict[state.lowerQuery] && !userDict[converted]) {
      const verb = convNorm + 'ь';
      const freq = getBestKnownFrequency(index, verb, verb, state.yoMode);
      if (freq >= T9_WEIGHTS.LOOKBACK_RU_LAYOUT_MIN_FREQ && !isIgnored(verb, ignoredWordsSet) &&
          !isAutocorrectSuppressed(state.lowerQuery, verb, state.context)) {
        return {layoutWord: {word: verb, freq, reason: 'layout', missingSoftSign: true}, layoutPrefixWords};
      }
    }

    const exactLayoutIndices = lookupNormIndices(index, convNorm);
    if (exactLayoutIndices && exactLayoutIndices.length > 0) {
      const explicitExactIdx = converted !== convNorm ? findExactWordIndexByNorm(index, converted, convNorm) : -1;
      const idx = explicitExactIdx !== -1 ? explicitExactIdx : exactLayoutIndices[0];
      let layoutCandidateWord = index.words[idx];
      if (
        explicitExactIdx === -1 &&
        state.strictYoEnabled &&
        normalizeWithFold(layoutCandidateWord, foldCfg) === layoutCandidateWord &&
        index.strictYoMap.has(convNorm)
      ) {
        layoutCandidateWord = index.strictYoMap.get(convNorm);
      }
      if (!isIgnored(layoutCandidateWord, ignoredWordsSet) && (state.hyphenSupport || layoutCandidateWord.indexOf('-') === -1)) {
        layoutWord = { word: layoutCandidateWord, freq: index.freqs[idx], reason: 'layout', exact: true };
      }
      return { layoutWord, layoutPrefixWords };
    }

    const userEntry = userDict[converted];
    if (userEntry && !isIgnored(userEntry.word, ignoredWordsSet)) {
      return { layoutWord: { word: userEntry.word, freq: USER_DICT_BASE_WEIGHT, reason: 'layout', exact: true }, layoutPrefixWords };
    }

    const targetLang = state.reg && state.reg.languageMap ? state.reg.languageMap[anyMatch.layoutSwitchTarget] : null;
    if (
      state.allowTypos &&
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
        if (!state.hyphenSupport && rawW.indexOf('-') !== -1) return;
        const tNorm = !state.foldEquivalence ? rawW : index.norms[idx];
        if (!state.foldEquivalence && rawW !== tNorm) return;
        if (Math.abs(tNorm.length - convNorm.length) > 1) return;
        const dl = computeWeightedDamerauLevenshtein(convNorm, tNorm, targetLang, state.keyboardProximity, 1, state.personalKeyDiscounts);
        const effectiveLayoutMaxCost = candFreq < wLayoutLowFreqSplit ? Math.min(layoutMaxCost, wLayoutShortCost) : layoutMaxCost;
        if (dl.edits !== 1 || dl.cost > effectiveLayoutMaxCost) return;
        let finalW = rawW;
        if (state.strictYoEnabled && normalizeWithFold(finalW, foldCfg) === finalW && !Object.prototype.hasOwnProperty.call(userDict, finalW)) {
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
          for (let b = 0; b < cnt; b += 1) evalLayoutFuzzyIdx(DEL_BUCKET_BUF[b]);
          return;
        }
        const bucket = index.delMap.get(hash);
        if (bucket === undefined) return;
        if (typeof bucket === 'number') evalLayoutFuzzyIdx(bucket);
        else for (let b = 0; b < bucket.length; b += 1) evalLayoutFuzzyIdx(bucket[b]);
      };

      const probeLayoutStr = (str) => {
        if (!str) return;
        const idxs = lookupNormIndices(index, str);
        if (idxs) {
          for (let m = 0; m < idxs.length; m += 1) evalLayoutFuzzyIdx(idxs[m]);
        }
        const pLen = str.length > SYMSPELL_PREFIX_LEN ? SYMSPELL_PREFIX_LEN : str.length;
        if (pLen >= 1) probeLayoutHash(hashSliceSkip(str, pLen, -1, -1));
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
        layoutWord = { word: bestLayoutFuzzy.word, freq: bestLayoutFuzzy.freq, reason: 'layout' };
      }
    }

    if (!layoutWord && state.bestPrefixFreq === 0) {
      const layoutPrefixes = collectPrefixMatches(
        index, convNorm, converted, 4,
        { yoMode: state.yoMode, hyphenSupport: state.hyphenSupport, priorityLanguage: state.priorityLang },
        state.context
      );
      layoutPrefixWords = layoutPrefixes.words;
    }

    return { layoutWord, layoutPrefixWords };
  }

  // Этап 2 + Этап 3 + Этап 5 (кандидатные фильтры и защиты) для одного fuzzy-кандидата
  function isKnownValidRuWordForm(state, lowerQuery, normQuery, requiredCases = 0) {
    if (!/^[а-яё]+$/.test(lowerQuery) || !state.context || !state.context.ruMorph) return false;
    const ruMorph = state.context.ruMorph;
    if (typeof analyzeRuNominalWord !== 'function') return false;
    const folded = normQuery || lowerQuery;
    const analyses = analyzeRuNominalWord(lowerQuery, folded, ruMorph);
    if (!Array.isArray(analyses) || analyses.length === 0) return false;
    for (let i = 0; i < analyses.length; i += 1) {
      const a = analyses[i];
      if (!a || (a.pos !== 'noun' && a.pos !== 'adj')) continue;
      if (requiredCases && !(a.caseMask & requiredCases)) continue;
      const lemmas = a.pos === 'noun' ? ruMorph.nounLemmas : ruMorph.adjLemmas;
      if (!lemmas || a.lemmaIdx < 0 || a.lemmaIdx >= lemmas.length) continue;
      const lemma = String(lemmas[a.lemmaIdx] || '').toLowerCase();
      if (!lemma) continue;
      const lemmaNorm = normalizeWithFold(lemma, state.foldCfg);
      const freq = getBestKnownFrequency(state.index, lemma, lemmaNorm, state.yoMode);
      if (freq >= T9_WEIGHTS.FUZZY_VALID_FORM_LEMMA_MIN_FREQ) return true;
    }
    return false;
  }

  function scoreAndPushFuzzyCandidate(state, word, freq, adjCost, edits, langId, kindFlags, targetNormForPhon, personalTieBonus) {
    const w = state.fw;
    const normQuery = state.normQuery;
    const boostVal = state.learningEnabled ? (state.userBoosts[word] || 0) : 0;
    const hasBoost = boostVal > 0;
    const boostTs = hasBoost && state.userBoostTimestamps ? (state.userBoostTimestamps[word] || 0) : 0;
    const effectiveFreq = freq + computeEffectiveBoostScore(boostVal, boostTs, state.nowMs);
    const candNorm = targetNormForPhon || normalizeWithFold(word, state.foldCfg);

    if (state.overrideMode) {
      const isMissingSingleTrailing =
        Boolean(state.opts.isCommittedWord) &&
        candNorm.length === normQuery.length + 1 &&
        candNorm.startsWith(normQuery);
      if (state.overrideTrailingOnly && !isMissingSingleTrailing) return;
      if (state.overrideEnStrict) {
        if (effectiveFreq < w.ovEnMinEffFreq) return;
        if (adjCost > (state.knownFreq > w.ovEnKnownSplit ? w.ovEnCostHighKnown : w.ovEnCostLowKnown)) return;
      } else {
        if (adjCost > w.ovMaxCost) return;
        if (normQuery.length >= 6 && kindFlags !== 'phonetic' && !isMissingSingleTrailing && adjCost > w.ovLongMaxCost) return;
      }
      if (effectiveFreq < state.knownFreq * state.overrideMinRatio) return;
    }

    if (normQuery.length === 3 && edits >= 2 && (adjCost > w.len3E2MaxCost || effectiveFreq < w.len3E2MinFreq)) return;
    if (normQuery.length === 4 && edits >= 2 && !kindFlags && (adjCost > w.len4E2MaxCost || (effectiveFreq < w.len4E2MinFreq && !hasBoost))) return;
    if (edits >= 2 && normQuery.length - word.length >= 2 && kindFlags !== 'collapsed' && effectiveFreq < w.shrink2MinFreq && !hasBoost) return;
    if (word.length <= 2 && normQuery.length > word.length && kindFlags !== 'collapsed') return;

    const ctxMatch = state.ctxLookup ? lookupContextMatch(state.ctxLookup, word, candNorm, state.foldCfg) : null;
    if (state.isMidSentenceCapitalized && !hasBoost && !ctxMatch && (adjCost > w.properMaxCost || effectiveFreq < w.properMinFreq)) return;
    if (
      state.isTitleCaseWord &&
      !hasBoost &&
      !ctxMatch &&
      edits >= 2 &&
      adjCost >= 1.45 &&
      kindFlags !== 'phonetic' &&
      kindFlags !== 'collapsed'
    ) {
      return;
    }

    const costLimit = effectiveFreq >= w.highFreqCostThresh || ctxMatch ? state.thresholds.highFreqMaxCost : state.thresholds.maxCost;
    if (adjCost > costLimit && !hasBoost) return;

    const contextMult = !ctxMatch
      ? 1
      : ctxMatch.tier === 'user_trigram'
        ? FUZZY_W_CTX_MULT_USER_TRI
        : ctxMatch.tier === 'starter_trigram'
          ? FUZZY_W_CTX_MULT_STARTER_TRI
          : ctxMatch.tier === 'corpus_trigram'
            ? FUZZY_W_CTX_MULT_CORPUS_TRI
            : ctxMatch.tier === 'user_bigram'
              ? FUZZY_W_CTX_MULT_USER_BI
              : ctxMatch.tier === 'starter_bigram'
                ? FUZZY_W_CTX_MULT_STARTER_BI
                : FUZZY_W_CTX_MULT_CORPUS_BI;
    const grammarMult = state.prevLower && langId === 'ru'
      ? getRuGrammarCaseMultiplier(state.prev2Lower, state.prevLower, word)
      : 1;
    const sameFirst = normQuery[0] === word[0] || normalizeWithFold(normQuery[0], state.foldCfg) === normalizeWithFold(word[0], state.foldCfg);
    const firstTwoSwap =
      normQuery.length >= 2 &&
      word.length >= 2 &&
      normQuery[0] === normalizeWithFold(word[1], state.foldCfg) &&
      normQuery[1] === normalizeWithFold(word[0], state.foldCfg);
    const isEdgeEdit =
      langId === 'en' &&
      edits === 1 &&
      candNorm.length === normQuery.length &&
      (candNorm.slice(1) === normQuery.slice(1) || candNorm.slice(0, -1) === normQuery.slice(0, -1));

    const cand = {
      score: 0,
      word,
      candNorm,
      langId,
      effectiveFreq,
      adjCost,
      edits,
      ctxMatch,
      grammarMult,
      sameFirst,
      firstTwoSwap,
      isEdgeEdit,
      hasTopicMatch: Boolean(state.topicSet && adjCost <= FUZZY_W_TOPIC_MAX_COST && state.topicSet.has(word)),
      isPhoneticIdentity: Boolean(
        state.queryPhonKey &&
          (edits >= 2 || adjCost >= FUZZY_W_PHON_MIN_COST) &&
          effectiveFreq >= FUZZY_W_PHON_MIN_FREQ &&
          targetNormForPhon &&
          ruPhoneticKey(targetNormForPhon) === state.queryPhonKey
      ),
      isEnApostropheExact: Boolean(
        langId === 'en' &&
          edits === 1 &&
          candNorm.length === normQuery.length + 1 &&
          candNorm.indexOf("'") !== -1 &&
          candNorm.replace("'", '') === normQuery &&
          effectiveFreq >= FUZZY_W_EN_APOS_MIN_FREQ
      ),
      personalTieBonus: Number(personalTieBonus) || 0
    };

    const score = runScorerPipeline(FUZZY_SCORERS, cand, state, state.disabledScorers);
    if (!hasBoost && !ctxMatch && score < state.thresholds.extraMinScore) return;

    const protectSlangOpt =
      state.opts.protectSlang !== undefined ? state.opts.protectSlang !== false : state.settings.protectSlang !== false;
    const isDistantUnseenSubstitution =
      protectSlangOpt &&
      state.aggressiveness !== 'strict' &&
      !hasBoost &&
      !ctxMatch &&
      !isEdgeEdit &&
      edits === 1 &&
      ((candNorm.length === normQuery.length && normQuery.length >= 4 && normQuery.length <= 6 && adjCost >= w.guardDistSameCost && effectiveFreq < w.guardDistSameMaxFreq) ||
        (normQuery.length <= 5 && candNorm.length < normQuery.length && adjCost >= w.guardDistShortCost && effectiveFreq < w.guardDistShortMaxFreq));
    const isAggressiveShrinkToTiny =
      protectSlangOpt &&
      state.aggressiveness !== 'strict' &&
      !hasBoost &&
      !ctxMatch &&
      edits >= 2 &&
      normQuery.length - candNorm.length >= 2 &&
      candNorm.length <= 3 &&
      kindFlags !== 'collapsed' &&
      effectiveFreq < w.guardShrinkTinyMaxFreq;
    const isOverAggressiveShortRewrite =
      protectSlangOpt &&
      state.aggressiveness !== 'strict' &&
      !hasBoost &&
      !ctxMatch &&
      normQuery.length <= 4 &&
      edits >= 2 &&
      (kindFlags === 'phonetic' || adjCost >= w.guardShortRewriteCost) &&
      effectiveFreq < w.guardShortRewriteMaxFreq;

    let effectiveMinFreq = state.thresholds.minFreq;
    let effectiveAutoMinScore = state.thresholds.autoMinScore;
    if (normQuery.length >= 10 && state.aggressiveness !== 'soft') {
      if (normQuery.length >= 12 && edits === 1 && adjCost <= w.long12E1MaxCost) {
        effectiveMinFreq = Math.min(effectiveMinFreq, w.long12E1MinFreq);
        effectiveAutoMinScore = Math.min(effectiveAutoMinScore, w.long12E1MinScore);
      } else if (edits === 1 && adjCost <= w.long10E1MaxCost) {
        effectiveMinFreq = Math.min(effectiveMinFreq, w.long10E1MinFreq);
        effectiveAutoMinScore = Math.min(effectiveAutoMinScore, w.long10E1MinScore);
      } else if (edits >= 2 && normQuery.length >= 12 && adjCost <= w.long12E2MaxCost) {
        effectiveAutoMinScore = Math.min(effectiveAutoMinScore, w.long12E2MinScore);
      }
    }

    const protectedKnownRuWord =
      state.knownFreq > 0 && !hasBoost && !ctxMatch && isKnownValidRuWordForm(state, state.lowerQuery, normQuery);
    const canAutocorrect =
      !protectedKnownRuWord &&
      !isDistantUnseenSubstitution &&
      !isAggressiveShrinkToTiny &&
      !isOverAggressiveShortRewrite &&
      (hasBoost ||
        Boolean(ctxMatch && adjCost <= w.ctxAutoMaxCost && effectiveFreq >= w.ctxAutoMinFreq) ||
        (effectiveFreq >= effectiveMinFreq && score >= effectiveAutoMinScore));

    const unconfirmed = protectSlangOpt && !state.knownFreq && !hasBoost &&
      kindFlags !== 'collapsed' && kindFlags !== 'rollover';
    state.fuzzyCandidates.push({
      word,
      candNorm,
      freq: effectiveFreq,
      contextFreq: effectiveFreq * contextMult * Math.max(1, grammarMult),
      hasBigram: Boolean(ctxMatch),
      score,
      canAutocorrect,
      checkEnShape: unconfirmed && langId === 'en' && !ctxMatch,
      checkRuSuffix: unconfirmed && langId === 'ru' && (!ctxMatch || ctxMatch.tier.startsWith('corpus_')),
      needsRuEvidence: unconfirmed && langId === 'ru' && !ctxMatch,
      edits,
      adjCost
    });
  }

  function scoreFuzzyTargetWord(state, rawWord, targetNorm, freq, langId, sourceKind) {
    if (!state.hyphenSupport && rawWord.indexOf('-') !== -1) return;
    const maxLenEdits = sourceKind === 'phonetic' ? 3 : 2;
    const normQuery = state.normQuery;
    if (Math.abs(targetNorm.length - normQuery.length) > maxLenEdits) return;

    const dl = computeWeightedDamerauLevenshtein(
      normQuery, targetNorm, state.activeMatch, state.keyboardProximity, maxLenEdits, state.personalKeyDiscounts
    );
    if (dl.edits === 0 || dl.edits > maxLenEdits) return;

    const sameFirst = normQuery[0] === targetNorm[0];
    const firstTwoSwap =
      normQuery.length >= 2 && targetNorm.length >= 2 && normQuery[0] === targetNorm[1] && normQuery[1] === targetNorm[0];
    const firstPenalty = sameFirst || firstTwoSwap ? 0 : normQuery.length <= 4 ? state.fw.firstPenShort : state.fw.firstPenLong;
    let adjCost = dl.cost + firstPenalty;
    let effKindFlags = sourceKind || '';
    if (dl.edits === 2 && isOneCharShift2(normQuery, targetNorm)) {
      adjCost = state.fw.rolloverBaseCost + firstPenalty;
      effKindFlags = effKindFlags || 'rollover';
    }

    let word = rawWord;
    if (
      state.strictYoEnabled &&
      normalizeWithFold(word, state.foldCfg) === word &&
      !Object.prototype.hasOwnProperty.call(state.userDict, word)
    ) {
      const yoVariant = state.index.strictYoMap.get(targetNorm);
      if (yoVariant) word = yoVariant;
    }
    if (isIgnored(word, state.ignoredWordsSet) || isIgnored(rawWord, state.ignoredWordsSet)) return;

    const personalTieBonus =
      state.personalKeyDiscounts && dl.edits === 1 && normQuery.length === targetNorm.length
        ? computePersonalAdjacentTieBonus(normQuery, targetNorm, state.activeMatch, state.keyboardProximity, state.personalKeyDiscounts)
        : 0;
    scoreAndPushFuzzyCandidate(state, word, freq, adjCost, dl.edits, langId, effKindFlags, targetNorm, personalTieBonus);
  }

  // Этап 1B: генерация кандидатов-опечаток через SymSpell, хвост длинных слов, фонетику, склейки и словари
  function generateFuzzySymSpellAndPhoneticCandidates(state) {
    const { index, normQuery, activeMatch, foldCfg, userDict, ignoredWordsSet } = state;
    const probedHashes = new Set();

    const evaluateIndex = (idx, sourceKind) => {
      if (state.seenIdx.has(idx)) return;
      state.seenIdx.add(idx);
      const rawWord = index.words[idx];
      const targetNorm = !state.foldEquivalence ? rawWord : index.norms[idx];
      if (!state.foldEquivalence && rawWord !== targetNorm) return;
      scoreFuzzyTargetWord(state, rawWord, targetNorm, index.freqs[idx], getWordLangId(index, idx), sourceKind);
    };

    const probeDelHash = (hash) => {
      if (probedHashes.has(hash)) return;
      probedHashes.add(hash);
      if (typeof index.delMap.getInto === 'function') {
        const cnt = index.delMap.getInto(hash, DEL_BUCKET_BUF);
        for (let b = 0; b < cnt; b += 1) evaluateIndex(DEL_BUCKET_BUF[b], '');
        return;
      }
      const bucket = index.delMap.get(hash);
      if (bucket === undefined) return;
      if (typeof bucket === 'number') evaluateIndex(bucket, '');
      else for (let b = 0; b < bucket.length; b += 1) evaluateIndex(bucket[b], '');
    };

    const probeExactString = (str, collapsedCost) => {
      if (!str) return;
      const matches = lookupNormIndices(index, str);
      if (!matches) return;
      for (let m = 0; m < matches.length; m += 1) {
        const idx = matches[m];
        if (collapsedCost !== undefined) {
          if (state.seenIdx.has(idx)) continue;
          state.seenIdx.add(idx);
          let word = index.words[idx];
          if (state.strictYoEnabled && normalizeWithFold(word, foldCfg) === word && !Object.prototype.hasOwnProperty.call(userDict, word)) {
            const yoV = index.strictYoMap.get(index.norms[idx]);
            if (yoV) word = yoV;
          }
          if (!isIgnored(word, ignoredWordsSet) && (state.hyphenSupport || word.indexOf('-') === -1)) {
            scoreAndPushFuzzyCandidate(state, word, index.freqs[idx], collapsedCost, 1, getWordLangId(index, idx), 'collapsed');
          }
        } else {
          evaluateIndex(idx, '');
        }
      }
    };

    const probeStringAndPrefixHash = (str) => {
      probeExactString(str);
      if (str.length >= 1) {
        const pLen = str.length > SYMSPELL_PREFIX_LEN ? SYMSPELL_PREFIX_LEN : str.length;
        probeDelHash(hashSliceSkip(str, pLen, -1, -1));
      }
    };

    // A) Сжатие залипших букв
    if (/(.)\1{2,}/.test(normQuery)) {
      const wCollapsedCost = T9_WEIGHTS.FUZZY_COLLAPSED_REPEAT_COST;
      const col1 = normQuery.replace(/(.)\1{2,}/g, '$1');
      const col2 = normQuery.replace(/(.)\1{2,}/g, '$1$1');
      if (col1.length >= 2) {
        probeExactString(col1, wCollapsedCost);
        if (col1.length > SYMSPELL_PREFIX_LEN) {
          probeDelHash(hashSliceSkip(col1, SYMSPELL_PREFIX_LEN, -1, -1));
        } else if (col1.length >= 3) {
          for (let j = 0; j < col1.length; j += 1) probeDelHash(hashSliceSkip(col1, col1.length, j, -1));
        }
      }
      if (col2 !== col1 && col2.length >= 3) probeExactString(col2, wCollapsedCost);
    }

    // B) Симметричный SymSpell (d <= 2)
    probeStringAndPrefixHash(normQuery);
    for (let i = 0; i < normQuery.length - 1; i += 1) {
      if (normQuery[i] === normQuery[i + 1]) continue;
      probeExactString(normQuery.slice(0, i) + normQuery[i + 1] + normQuery[i] + normQuery.slice(i + 2));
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
      probeStringAndPrefixHash(normQuery.slice(0, j) + normQuery.slice(j + 1));
    }
    if (normQuery.length >= 3) {
      const qP = Math.min(normQuery.length, SYMSPELL_PREFIX_LEN + 2);
      for (let j = 0; j < qP; j += 1) {
        if (j > 0 && normQuery[j] === normQuery[j - 1]) continue;
        for (let k = j + 1; k < qP; k += 1) {
          if (k > j + 1 && normQuery[k] === normQuery[k - 1]) continue;
          probeStringAndPrefixHash(normQuery.slice(0, j) + normQuery.slice(j + 1, k) + normQuery.slice(k + 1));
        }
      }
    }

    // B2) Скан хвоста длинных слов (>= 8 букв)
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
      // The fixed SymSpell quota can omit a valid rare long word when the
      // lexicon is rebuilt. Recover a bounded one-vowel prefix error using
      // the existing phonetic-equivalence notion, only after ordinary lookup
      // has found no autocorrectable candidate. Keep the existing scoring.
      if (activeMatch.id === 'ru' && normQuery.length >= 12 &&
          state.knownFreq === 0 && !state.fuzzyCandidates.some(c => c.canAutocorrect)) {
        const vowels = 'аеёиоуыэюя';
        const prefix = normQuery.slice(0, 6);
        let budget = 256;
        for (let j = 0; j < prefix.length && budget > 0; j += 1) {
          if (!vowels.includes(prefix[j])) continue;
          for (const v of vowels) {
            if (v === prefix[j] || budget <= 0) continue;
            const candidatePrefix = prefix.slice(0, j) + v + prefix.slice(j + 1);
            const range = findPrefixRange(index.norms, index.sortedIndices, candidatePrefix);
            const span = range.end - range.start;
            if (span <= 0 || span > T9_WEIGHTS.FUZZY_LONG_TAIL_SCAN6_MAX_SPAN || span > budget) continue;
            budget -= span;
            for (let k = range.start; k < range.end; k += 1) {
              const idx = index.sortedIndices[k];
              if (getWordLangId(index, idx) !== activeMatch.id ||
                  Math.abs(index.norms[idx].length - normQuery.length) > 2 ||
                  ruPhoneticKey(index.norms[idx]) !== state.queryPhonKey) continue;
              evaluateIndex(idx, '');
            }
          }
        }
      }
    }

    // C) Фонетический поиск для RU
    if (activeMatch.id === 'ru' && normQuery.length >= 3 && index.ruPhoneticMap.size > 0) {
      const pk = ruPhoneticKey(normQuery);
      if (pk && pk.length >= 2) {
        const pBucket = index.ruPhoneticMap.get(pk);
        if (typeof pBucket === 'number') evaluateIndex(pBucket, 'phonetic');
        else if (pBucket) for (let b = 0; b < pBucket.length; b += 1) evaluateIndex(pBucket[b], 'phonetic');
      }
    }
  }

  // Этап 1C: разделение слипшихся слов (D + D2) и опечатки в userDict / Session Vocab (E)
  function generateFuzzySplitAndUserCandidates(state) {
    const { index, normQuery, activeMatch, context, foldCfg, ignoredWordsSet } = state;
    const allowShort4Split = state.aggressiveness !== 'soft' && state.knownFreq <= T9_WEIGHTS.FUZZY_SPLIT_SHORT4_MAX_KNOWN && normQuery.length === 4;

    if ((!state.overrideMode && !state.isMidSentenceCapitalized && normQuery.length >= 5) || (!state.isMidSentenceCapitalized && allowShort4Split)) {
      const splitCtx = {
        bigramsByPrev: context.bigramsByPrev,
        starterBigramsByPrev: context.starterBigramsByPrev,
        starterBigramsByNorm: context.starterBigramsByNorm,
        corpusNgrams: context.corpusNgrams,
        corpusBigramsByPrev: context.corpusBigramsByPrev,
        corpusBigramsByNorm: context.corpusBigramsByNorm,
        ruMorph: state.aggressiveness !== 'soft' ? context.ruMorph || null : null,
        allowEnAposSplit: state.aggressiveness !== 'soft',
        ignoredWordsSet,
        hyphenSupport: state.hyphenSupport,
        yoMode: state.yoMode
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
        const pair = resolveSplitPairWords(index, rawLeft, rawRight, activeMatch.id, state.strictYoEnabled, splitCtx, foldCfg);
        if (!pair) continue;
        if (allowShort4Split) {
          if (!pair.bgType && !(k === 1 && pair.morphConfirmed)) continue;
          if (state.knownFreq > 0 && (!pair.bgType || Math.min(pair.f1, pair.f2) < Math.max(wSplitS4KnownMinPair, state.knownFreq * wSplitS4KnownRatio))) continue;
          if (k === 1 ? (pair.f1 < wSplitS4K1F1Min || pair.f2 < wSplitS4K1F2Min) : Math.min(pair.f1, pair.f2) < wSplitS4K2Min) continue;
        }
        if (isSingleCharTail) {
          if (!pair.bgType || pair.f1 < wSplitSingleTailF1Min || (pair.bgType !== 'user' && pair.bgType !== 'starter' && !COMMON_TRAILING_PREP_HEADS.has(pair.w1))) continue;
        }
        const hasStrongSignal = Boolean(pair.bgType || pair.morphConfirmed);
        const isUnbigrammedSingleCharHead = k === 1 && !hasStrongSignal;
        const headBonus = !isUnbigrammedSingleCharHead && COMMON_SPLIT_HEADS.has(pair.w1) ? wSplitHeadBonus : 0;
        const prevCtxBonus = state.prevLower && getBigramMatchType(state.prevLower, pair.w1, normalizeWithFold(pair.w1, foldCfg), context, foldCfg) ? wSplitPrevCtxBonus : 0;
        const splitPenalty = hasStrongSignal ? wSplitPenStrong : isUnbigrammedSingleCharHead ? wSplitPenSingleHead : wSplitPenPlain;
        const splitScore = pair.rankVal + wSplitBaseBonus + headBonus + prevCtxBonus - splitPenalty * FUZZY_W_SCORE_COST_SLOPE;
        if (!bestSplit || splitScore > bestSplit.score) {
          bestSplit = { word: `${pair.w1} ${pair.w2}`, freq: Math.min(pair.f1, pair.f2), hasBigram: hasStrongSignal, score: splitScore, canAutocorrect: true };
        }
      }

      let hasStrongSingleEdit = false;
      if (bestSplit && !bestSplit.hasBigram) {
        for (let f = 0; f < state.fuzzyCandidates.length; f += 1) {
          const fc = state.fuzzyCandidates[f];
          if (fc.canAutocorrect && fc.edits === 1 && fc.adjCost <= wSplitCompeteE1Cost && fc.freq >= wSplitCompeteE1Freq) {
            hasStrongSingleEdit = true;
            break;
          }
        }
      }
      if (bestSplit && !hasStrongSingleEdit) {
        state.fuzzyCandidates.push({
          word: bestSplit.word,
          freq: bestSplit.freq,
          contextFreq: bestSplit.freq * (bestSplit.hasBigram ? wSplitCtxMultBg : wSplitCtxMultPlain),
          hasBigram: bestSplit.hasBigram,
          score: bestSplit.score,
          canAutocorrect: bestSplit.canAutocorrect
        });
      }

      const hasAutocorrectableCandidate = state.fuzzyCandidates.some((fc) => fc.canAutocorrect);
      if (
        !bestSplit &&
        !hasAutocorrectableCandidate &&
        state.knownFreq === 0 &&
        state.aggressiveness !== 'soft' &&
        !state.overrideMode &&
        !state.isMidSentenceCapitalized &&
        !state.isTitleCaseWord &&
        !state.isTechnicalToken &&
        normQuery.length >= 7 &&
        normQuery.length <= 24 &&
        (activeMatch.id === 'ru' || activeMatch.id === 'en')
      ) {
        const triple = findFusedTripleSplit(index, normQuery, activeMatch.id, ignoredWordsSet);
        if (triple) {
          state.fuzzyCandidates.push({
            word: triple.word,
            freq: triple.freq,
            contextFreq: triple.freq * T9_WEIGHTS.FUSED_TRIPLE_CTX_MULT,
            hasBigram: true,
            score: triple.score,
            canAutocorrect: true
          });
        }
      }

      // D2) Spacebar-miss split
      if (
        !bestSplit &&
        state.aggressiveness !== 'soft' &&
        !state.overrideMode &&
        !state.isMidSentenceCapitalized &&
        state.knownFreq === 0 &&
        normQuery.length >= 6 &&
        normQuery.length <= 24 &&
        (activeMatch.id === 'ru' || activeMatch.id === 'en')
      ) {
        const wSmCompeteE1Cost = T9_WEIGHTS.FUZZY_SPACEMISS_COMPETE_E1_COST;
        let hasOneEditWord = false;
        for (let f = 0; f < state.fuzzyCandidates.length; f += 1) {
          const fc = state.fuzzyCandidates[f];
          if (fc.canAutocorrect && fc.edits === 1 && fc.adjCost <= wSmCompeteE1Cost && !Object.prototype.hasOwnProperty.call(CURATED_FUSED_SMART_SPLITS, fc.word.toLowerCase())) {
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
            const isCuratedFused = Object.prototype.hasOwnProperty.call(CURATED_FUSED_SMART_SPLITS, fusedWithoutMiss);
            const pair = resolveSplitPairWords(index, rawLeft, rawRight, activeMatch.id, state.strictYoEnabled, splitCtx, foldCfg);
            const isMorphSpaceMiss = Boolean(
              pair && !pair.bgType && pair.morphConfirmed && activeMatch.id === 'ru' &&
                (k === 1 ? pair.f1 >= wSmMorphK1F1 && pair.f2 >= wSmMorphK1F2 : pair.f1 >= wSmMorphK2F1 && pair.f2 >= wSmMorphK2F2)
            );
            if (!pair || (!pair.bgType && !isCuratedFused && !isMorphSpaceMiss)) continue;
            const minF = Math.min(pair.f1, pair.f2);
            const isStrongBg = pair.bgType === 'user' || pair.bgType === 'starter' || isCuratedFused;
            if (k === 1) {
              if (pair.f1 < wSmK1F1 || pair.f2 < (isStrongBg || isMorphSpaceMiss ? wSmK1F2Strong : wSmK1F2Plain)) continue;
            } else if (minF < (isStrongBg ? wSmK2MinStrong : isMorphSpaceMiss ? wSmK2MinMorph : wSmK2MinPlain)) {
              continue;
            }
            const headBonus = COMMON_SPLIT_HEADS.has(pair.w1) ? wSplitHeadBonus : 0;
            const prevCtxBonus = state.prevLower && getBigramMatchType(state.prevLower, pair.w1, normalizeWithFold(pair.w1, foldCfg), context, foldCfg) ? wSplitPrevCtxBonus : 0;
            const curatedBonus = isCuratedFused ? wSmCuratedBonus : 0;
            const splitScore = pair.rankVal + wSmBaseBonus + headBonus + prevCtxBonus + curatedBonus - wSmPenalty * FUZZY_W_SCORE_COST_SLOPE;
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
            state.fuzzyCandidates.push({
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

    // E) Опечатки в userDict и Session Vocabulary
    if (!state.overrideMode && state.userDictEntries.length > 0 && state.userDictEntries.length <= 2000) {
      for (let i = 0; i < state.userDictEntries.length; i += 1) {
        const entry = state.userDictEntries[i];
        if (Math.abs(entry.norm.length - normQuery.length) > 1) continue;
        if (activeMatch.singleLangLowerRe.test(entry.norm)) {
          scoreFuzzyTargetWord(state, entry.word, entry.norm, USER_DICT_BASE_WEIGHT, activeMatch.id, '');
        }
      }
    }
    if (!state.overrideMode && state.sessionWordsList.length > 0 && normQuery.length >= 5) {
      const wSessTypoMaxCost = T9_WEIGHTS.FUZZY_SESSION_TYPO_MAX_COST;
      const wSessTypoFreq = T9_WEIGHTS.FUZZY_SESSION_TYPO_FREQ;
      const wSessTypoCtxFreq = T9_WEIGHTS.FUZZY_SESSION_TYPO_CTX_FREQ;
      const wSessTypoBonus = T9_WEIGHTS.FUZZY_SESSION_TYPO_BONUS;
      for (let i = 0; i < state.sessionWordsList.length && i < 24; i += 1) {
        const it = state.sessionWordsList[i];
        const sw = typeof it === 'string' ? it.trim() : (it && it.word ? String(it.word).trim() : '');
        if (!sw || sw.length < 5) continue;
        const swLower = sw.toLowerCase();
        const swNorm = state.foldEquivalence ? normalizeWithFold(swLower, foldCfg) : swLower;
        if (Math.abs(swNorm.length - normQuery.length) > 1 || !activeMatch.singleLangLowerRe.test(swNorm)) continue;
        const dl = computeWeightedDamerauLevenshtein(normQuery, swNorm, activeMatch, state.keyboardProximity, 1, state.personalKeyDiscounts);
        if (dl.edits === 1 && dl.cost <= wSessTypoMaxCost && !isIgnored(swLower, ignoredWordsSet)) {
          state.fuzzyCandidates.push({
            word: sw,
            freq: wSessTypoFreq,
            contextFreq: wSessTypoCtxFreq,
            hasBigram: false,
            edits: 1,
            adjCost: dl.cost,
            score: Math.log10(wSessTypoFreq + 1) + wSessTypoBonus - dl.cost * FUZZY_W_SCORE_COST_SLOPE,
            canAutocorrect: state.aggressiveness !== 'soft'
          });
        }
      }
    }
  }

  // Unknown commands and package names often lose a leading consonant
  // or get rewritten to a much more frequent, unrelated short word.
  function uncertainEnRewrite(state, best) {
    const source = state.normQuery;
    const target = best.candNorm;
    if (!/^[a-z]+$/.test(source) || source.length > 7) return false;
    if (source.length <= 4 && !/[aeiouy]/.test(source)) {
      // A single interior neighbour restoring a vowel in a very common
      // four-letter word is stronger evidence than an edge edit in a CLI.
      const restoresVowel = source.length === 4 && best.edits === 1 && best.adjCost <= 0.35 &&
        best.freq >= T9_WEIGHTS.FUZZY_HIGH_FREQ_COST_THRESHOLD && target.length === source.length &&
        target[0] === source[0] && target.at(-1) === source.at(-1) && /[aeiou]/.test(target);
      return !restoresVowel;
    }
    if (best.edits >= 2 && best.adjCost > 0.80 && !/(.)\1/.test(source)) return true;
    if (source.slice(1) === target && source[0] !== source[1] && /^[^aeiouy]{2}/.test(source)) return true;
    // A plausible stem with an internal consonant between vowels. Be
    // conservative for uncommon targets, particularly with competing edits.
    if (target.length !== source.length || best.edits !== 1 ||
        best.freq >= T9_WEIGHTS.FUZZY_EN_RARE_SUB_FREQ) return false;
    let i = 0;
    while (i < source.length && source[i] === target[i]) i++;
    if (i === 0 || i >= source.length - 1 || source.slice(i + 1) !== target.slice(i + 1) ||
        !/[aeiouy]/.test(source[i - 1]) || !/[aeiouy]/.test(source[i + 1]) ||
        /[aeiouy]/.test(source[i] + target[i])) return false;
    return best.adjCost >= 0.75 || state.fuzzyCandidates.some(other => other.edits === 1 &&
      other.candNorm !== target && best.score - other.score < T9_WEIGHTS.FUZZY_EN_RARE_SUB_GAP);
  }

  function plausibleRuDerivative(state, best) {
    const source = state.normQuery;
    const target = best.candNorm;
    // Productive agent noun in -ер derived from a known stem. A dropped
    // final consonant would turn it into the prepositional form of the base.
    if (source.length >= 6 && source.endsWith('ер') && target.endsWith('е')) {
      const base = target.slice(0, -1);
      if (source.slice(0, -2).replace(/(.)\1/g, '$1') === base.replace(/(.)\1/g, '$1') &&
          getBestKnownFrequency(state.index, base, base, state.yoMode)) return true;
    }
    // A corpus collocation after a preposition can overrule an equally
    // plausible local case reading. Keep personal context authoritative.
    const prep = RU_MORPH_PREPS[state.prevLower];
    if (prep?.primaryCase !== RU_CASE_PRE || source.length < 5 || source.length > 8 ||
        !/[бвгджзйклмнпрстфхцчшщ]е$/.test(source) || !/[аеиоуыэюя]/.test(source.slice(0, -2)) ||
        /(.)\1/.test(source)) return false;
    if (best.edits > 1) {
      // Informal -ка formations often compete with an inflection of the base.
      const base = source.slice(0, -2);
      if (source.endsWith('ке') && target.startsWith(base) &&
          getBestKnownFrequency(state.index, base, base, state.yoMode)) return true;
      return !target.endsWith('е') && !isKnownValidRuWordForm(state, best.word, target, prep.caseMask);
    }
    // Preserve consonant clusters in short stems, but still fix swapped,
    // missing or repeated letters.
    if (!target.endsWith('е') || !/[бвгджзйклмнпрстфхцчшщ]{2}е$/.test(source)) return false;
    const stem = source.slice(0, -2);
    return target === stem + 'е' || (target.length === source.length && target.startsWith(stem));
  }

  // Recover two isolated interior substitutions only when the winner also
  // repairs an unusual consonant cluster. A distant key needs more evidence.
  function confidentRuKeyPair(state, best) {
    const source = state.normQuery;
    const target = best.candNorm;
    if (!state.keyboardProximity || state.isTitleCaseWord || best.edits !== 2 ||
        source.length < 6 || source.length !== target.length || source[0] !== target[0] ||
        source.at(-1) !== target.at(-1) || best.score < T9_WEIGHTS.FUZZY_RU_PAIR_MIN_SCORE ||
        best.freq < T9_WEIGHTS.FUZZY_RU_PAIR_MIN_FREQ || state.bestPrefixFreq ||
        !/[^аеёиоуыэюя]{4}/.test(source) || /[^аеёиоуыэюя]{4}/.test(target)) return false;
    let first = -1, second = -1;
    for (let i = 1; i < source.length - 1; i++) {
      if (source[i] === target[i]) continue;
      if (first < 0) first = i;
      else if (second < 0) second = i;
      else return false;
    }
    if (first < 0 || second <= first + 1) return false;
    const d1 = getKeyDistance(source[first], target[first], state.activeMatch);
    const d2 = getKeyDistance(source[second], target[second], state.activeMatch);
    if (Math.min(d1, d2) > 1.45 ||
        (Math.max(d1, d2) > 2.35 && best.freq < T9_WEIGHTS.FUZZY_RU_PAIR_FAR_MIN_FREQ)) return false;
    for (const other of state.fuzzyCandidates) {
      if (other.candNorm === target) continue;
      if (other.edits === 1 || best.score - other.score < T9_WEIGHTS.FUZZY_RU_PAIR_SCORE_GAP) return false;
    }
    return !isKnownValidRuWordForm(state, state.lowerQuery, source);
  }

  // Check only the winner, after split and prefix competition. Rejecting a
  // weak rewrite must not promote a weaker candidate. 0.80 covers two swaps.
  function uncertainFuzzyRewrite(state, best) {
    if (best.checkEnShape) return uncertainEnRewrite(state, best);
    if (best.checkRuSuffix && plausibleRuDerivative(state, best)) return true;
    if (!best.needsRuEvidence) return false;
    const source = state.normQuery;
    const target = best.candNorm;
    // Unknown short committed words with ambiguous trailing changes may be
    // names, acronyms or technical terms. Do not silently add/drop their last
    // letter without context, known-word evidence or the existing high
    // frequency threshold for missing-last corrections.
    if (state.opts.isCommittedWord && source.length <= 6 && best.edits === 1 &&
        best.freq < T9_WEIGHTS.FUZZY_MISSING_LAST_MIN_FREQ &&
        ((target.length === source.length + 1 && target.startsWith(source)) ||
         (source.length === target.length + 1 && source.startsWith(target)))) return true;
    // A regular oblique form may be absent from the frequency index.
    // Require both a known lemma and a compatible prepositional reading.
    const prep = RU_MORPH_PREPS[state.prevLower];
    if (prep?.caseMask && isKnownValidRuWordForm(state, state.lowerQuery, source, prep.caseMask)) return true;
    if (best.edits < 2 || best.adjCost <= 0.80) return false;
    // Large relative changes and loss of a productive diminutive suffix
    // are risky for names, abbreviations and informal speech.
    if (source.length - target.length >= 2 &&
        source.replace(/(?:чик|ик|шк)(?=(?:а|у|е|и|ом|ой|ам|ах|ами)?$)/, '') === target) return true;
    if (best.edits * 4 < source.length) return false;
    if (/(.)\1\1/u.test(source) || ruPhoneticKey(target) === state.queryPhonKey) return false;
    if (confidentRuKeyPair(state, best)) return false;
    // An intact stem with only the ending mistyped is stronger evidence.
    const stemLength = Math.max(4, Math.ceil(source.length * 2 / 3));
    return target.length <= stemLength || !target.startsWith(source.slice(0, stemLength));
  }

  // Этап 5: выбор победителя автокоррекции (layout vs fuzzy, prefix dominance) и extras
  function finalizeFuzzyAutocorrect(state, layoutWord, layoutPrefixWords) {
    let autocorrect = null;
    const allCandidates = state.fuzzyCandidates;
    let bestFuzzy = allCandidates[0] || null;
    if (bestFuzzy && bestFuzzy.canAutocorrect) {
      const bestPrefixWord = state.opts.bestPrefixWord || '';
      const bestPrefixNorm = bestPrefixWord ? normalizeWithFold(bestPrefixWord, state.foldCfg) : '';
      const isBestPrefixMissingLast = Boolean(
        bestPrefixNorm &&
        bestPrefixNorm.length === state.normQuery.length + 1 &&
        bestPrefixNorm.startsWith(state.normQuery)
      );
      if (isBestPrefixMissingLast) {
        for (let i = 0; i < allCandidates.length; i += 1) {
          const c = allCandidates[i];
          if (c.canAutocorrect && c.edits === 1 && c.candNorm === bestPrefixNorm) {
            bestFuzzy = c;
            break;
          }
        }
      }
    }

    if (layoutWord) {
      const layoutCompareFuzzy = bestFuzzy || allCandidates[0] || null;
      const exactLayoutOverOovTypo = Boolean(
        layoutWord.exact &&
        state.knownFreq === 0 &&
        layoutWord.freq >= T9_WEIGHTS.FUZZY_LAYOUT_EXACT_MIN_FREQ &&
        (!layoutCompareFuzzy || layoutWord.freq >= layoutCompareFuzzy.freq * T9_WEIGHTS.FUZZY_LAYOUT_EXACT_VS_FUZZY_RATIO)
      );
      if (
        layoutWord.missingSoftSign ||
        exactLayoutOverOovTypo ||
        !layoutCompareFuzzy ||
        layoutWord.freq >= layoutCompareFuzzy.freq * T9_WEIGHTS.FUZZY_LAYOUT_VS_FUZZY_RATIO
      ) {
        autocorrect = { word: layoutWord.word, reason: 'layout', freq: layoutWord.freq };
      }
    }

    if (!autocorrect && bestFuzzy && bestFuzzy.canAutocorrect && !uncertainFuzzyRewrite(state, bestFuzzy)) {
      const bfNorm = bestFuzzy.candNorm || normalizeWithFold(bestFuzzy.word, state.foldCfg);
      const bestPrefixNorm =
        state.opts.bestPrefixWord ? normalizeWithFold(state.opts.bestPrefixWord, state.foldCfg) : '';
      const selfIsBestPrefix = Boolean(bestPrefixNorm && bestPrefixNorm === bfNorm);
      const competingPrefixFreq = selfIsBestPrefix ? (Number(state.opts.secondPrefixFreq) || 0) : state.bestPrefixFreq;
      const isMissingSingleLastChar =
        Boolean(state.opts.isCommittedWord) &&
        state.normQuery.length >= 4 &&
        bfNorm.length === state.normQuery.length + 1 &&
        bfNorm.startsWith(state.normQuery) &&
        bestFuzzy.freq >= T9_WEIGHTS.FUZZY_MISSING_LAST_MIN_FREQ;
      let effectiveDomFactor = isMissingSingleLastChar
        ? (bestFuzzy.freq >= T9_WEIGHTS.FUZZY_MISSING_LAST_HIGH_FREQ ? T9_WEIGHTS.FUZZY_MISSING_LAST_DOM_HIGH : T9_WEIGHTS.FUZZY_MISSING_LAST_DOM_MID)
        : state.thresholds.prefixDominanceFactor;
      const isConfidentOovSingleEdit =
        state.knownFreq === 0 && bestFuzzy.edits === 1 && !bestFuzzy.hasBigram;
      if (isConfidentOovSingleEdit) {
        effectiveDomFactor = Math.min(effectiveDomFactor, T9_WEIGHTS.FUZZY_OOV_PREFIX_DOM_FACTOR);
      }
      if (competingPrefixFreq === 0 || state.overrideMode || bestFuzzy.contextFreq >= competingPrefixFreq * effectiveDomFactor) {
        autocorrect = { word: bestFuzzy.word, reason: 'typo', freq: bestFuzzy.freq };
      }
    }

    const extras = [];
    for (let i = 0; i < state.fuzzyCandidates.length && extras.length < DEFAULT_LIMIT; i += 1) {
      if (!extras.includes(state.fuzzyCandidates[i].word)) extras.push(state.fuzzyCandidates[i].word);
    }
    for (let i = 0; i < layoutPrefixWords.length && extras.length < DEFAULT_LIMIT; i += 1) {
      if (!extras.includes(layoutPrefixWords[i])) extras.push(layoutPrefixWords[i]);
    }
    return { autocorrect, extras };
  }

  function findFuzzyAndLayoutCandidates(index, lowerQuery, normQuery, bestPrefixFreq, options, ctx) {
    const state = buildFuzzyContext(index, lowerQuery, normQuery, bestPrefixFreq, options, ctx);
    const earlyRes = runFuzzyEarlyGuardsAndRules(state);
    if (earlyRes) return earlyRes;

    const rwRes = tryFuzzyRealWordContextFix(state);
    if (rwRes) return rwRes;

    if (state.deferredStrictYoWord) {
      return { autocorrect: { word: state.deferredStrictYoWord, reason: 'yo', freq: USER_DICT_BASE_WEIGHT }, extras: [] };
    }

    const overrideEarly = resolveFuzzyOverrideOrEarlyReturn(state);
    if (overrideEarly) return overrideEarly;

    state.activeMatch = state.activeMatchEarly;
    state.anyMatch =
      state.activeMatch ||
      detectQueryLanguage(normQuery, state.reg.languages) ||
      (state.allowLayout ? detectLayoutSourceLanguage(state.rawToken, lowerQuery, state.reg.languages) : null);
    if (!state.anyMatch) return { autocorrect: null, extras: [] };

    const { layoutWord, layoutPrefixWords } = findFuzzyLayoutCandidate(state);
    // Имена собственные/бренды в TitleCase и технические идентификаторы не
    // переписываем эвристической опечаткой; точная смена раскладки остаётся.
    // Кириллические заглавные неизвестные слова (например «Првиет») по-прежнему
    // исправляются, если это не известное имя/бренд.
    const protectTitleCase = state.isTitleCaseWord && (state.knownFreq > 0 || /^[A-Z]/.test(state.rawToken));
    if (state.isTechnicalToken || protectTitleCase) {
      return finalizeFuzzyAutocorrect(state, layoutWord, layoutPrefixWords);
    }

    if (state.allowTypos && Boolean(state.activeMatch) && normQuery.length <= MAX_DP_LEN) {
      state.queryPhonKey = state.activeMatch.id === 'ru' && normQuery.length >= 3 ? ruPhoneticKey(normQuery) : '';
      state.ctxLookup = state.prevLower
        ? buildQueryContextLookup(state.prev2Lower, state.prevLower, state.context, state.foldCfg, state.activeLangSet)
        : null;
      state.fw = {
        ovEnMinEffFreq: T9_WEIGHTS.FUZZY_OVERRIDE_EN_MIN_EFF_FREQ,
        ovEnKnownSplit: T9_WEIGHTS.FUZZY_OVERRIDE_EN_KNOWN_SPLIT,
        ovEnCostHighKnown: T9_WEIGHTS.FUZZY_OVERRIDE_EN_COST_HIGH_KNOWN,
        ovEnCostLowKnown: T9_WEIGHTS.FUZZY_OVERRIDE_EN_COST_LOW_KNOWN,
        ovMaxCost: T9_WEIGHTS.FUZZY_OVERRIDE_MAX_COST,
        ovLongMaxCost: T9_WEIGHTS.FUZZY_OVERRIDE_LONG_MAX_COST,
        len3E2MaxCost: T9_WEIGHTS.FUZZY_LEN3_EDITS2_MAX_COST,
        len3E2MinFreq: T9_WEIGHTS.FUZZY_LEN3_EDITS2_MIN_FREQ,
        len4E2MaxCost: T9_WEIGHTS.FUZZY_LEN4_EDITS2_MAX_COST,
        len4E2MinFreq: T9_WEIGHTS.FUZZY_LEN4_EDITS2_MIN_FREQ,
        shrink2MinFreq: T9_WEIGHTS.FUZZY_SHRINK2_MIN_FREQ,
        properMaxCost: T9_WEIGHTS.FUZZY_PROPER_MAX_COST,
        properMinFreq: T9_WEIGHTS.FUZZY_PROPER_MIN_FREQ,
        highFreqCostThresh: T9_WEIGHTS.FUZZY_HIGH_FREQ_COST_THRESHOLD,
        guardDistSameCost: T9_WEIGHTS.FUZZY_GUARD_DISTANT_SAME_COST,
        guardDistSameMaxFreq: T9_WEIGHTS.FUZZY_GUARD_DISTANT_SAME_MAX_FREQ,
        guardDistShortCost: T9_WEIGHTS.FUZZY_GUARD_DISTANT_SHORT_COST,
        guardDistShortMaxFreq: T9_WEIGHTS.FUZZY_GUARD_DISTANT_SHORT_MAX_FREQ,
        guardShrinkTinyMaxFreq: T9_WEIGHTS.FUZZY_GUARD_SHRINK_TINY_MAX_FREQ,
        guardShortRewriteCost: T9_WEIGHTS.FUZZY_GUARD_SHORT_REWRITE_COST,
        guardShortRewriteMaxFreq: T9_WEIGHTS.FUZZY_GUARD_SHORT_REWRITE_MAX_FREQ,
        long12E1MaxCost: T9_WEIGHTS.FUZZY_LONG12_E1_MAX_COST,
        long12E1MinFreq: T9_WEIGHTS.FUZZY_LONG12_E1_MIN_FREQ,
        long12E1MinScore: T9_WEIGHTS.FUZZY_LONG12_E1_MIN_SCORE,
        long10E1MaxCost: T9_WEIGHTS.FUZZY_LONG10_E1_MAX_COST,
        long10E1MinFreq: T9_WEIGHTS.FUZZY_LONG10_E1_MIN_FREQ,
        long10E1MinScore: T9_WEIGHTS.FUZZY_LONG10_E1_MIN_SCORE,
        long12E2MaxCost: T9_WEIGHTS.FUZZY_LONG12_E2_MAX_COST,
        long12E2MinScore: T9_WEIGHTS.FUZZY_LONG12_E2_MIN_SCORE,
        ctxAutoMaxCost: T9_WEIGHTS.FUZZY_CTX_AUTO_MAX_COST,
        ctxAutoMinFreq: T9_WEIGHTS.FUZZY_CTX_AUTO_MIN_FREQ,
        firstPenShort: T9_WEIGHTS.FUZZY_FIRST_PENALTY_SHORT,
        firstPenLong: T9_WEIGHTS.FUZZY_FIRST_PENALTY_LONG,
        rolloverBaseCost: T9_WEIGHTS.FUZZY_ROLLOVER_BASE_COST
      };

      generateFuzzySymSpellAndPhoneticCandidates(state);
      generateFuzzySplitAndUserCandidates(state);
      state.fuzzyCandidates.sort((a, b) => b.score - a.score || b.freq - a.freq);
    }

    return finalizeFuzzyAutocorrect(state, layoutWord, layoutPrefixWords);
  }
