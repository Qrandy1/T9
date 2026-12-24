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
    const prevHalfSlang = isProtectedSlangWord(prevWord, prevNorm, opts, context);
    const currHalfSlang = isProtectedSlangWord(lowerQuery, normQuery, opts, context);
    if (currHalfSlang) {
      return null;
    }
    const fPrev = getBestKnownFrequency(index, prevWord, prevNorm, yoMode);
    const fCurr = getBestKnownFrequency(index, lowerQuery, normQuery, yoMode);
    const minHalfFreq = Math.min(fPrev, fCurr);
    const inUserPrev = isInUserDict(prevWord, prevNorm, yoMode, context);
    const inUserCurr = isInUserDict(lowerQuery, normQuery, yoMode, context);
    if (inUserPrev || inUserCurr) return null;

    const existingPairCtx = getContextMatchInfo(
      prev2Word,
      prevWord,
      lowerQuery,
      normQuery,
      context,
      foldCfg,
      index.activeLangSet
    );
    if (existingPairCtx) return null;

    // Уровень 1a: одна из половин вообще не является словарным словом ("ком пьютер" -> "компьютер", "com puter" -> "computer")
    if (minHalfFreq === 0 && fJoined >= T9_WEIGHTS.JOIN_OOV_HALF_MIN_FREQ) {
      return joinedWord;
    }

    // Уровень 1b: одна из половин крайне редкая, а склеенное слово очень частотное
    if (
      minHalfFreq <= T9_WEIGHTS.JOIN_RARE_HALF_MAX_FREQ &&
      fJoined >= T9_WEIGHTS.JOIN_RARE_HALF_MIN_JOINED &&
      fJoined >= minHalfFreq * T9_WEIGHTS.JOIN_RARE_HALF_RATIO
    ) {
      return joinedWord;
    }

    // Уровень 2 (RU, normal/strict): обе половины есть в словаре, но морфологически несовместимы
    // ("про грамма" -> "программа", "про верить" -> "проверить", "до говор" -> "договор", "при вет" -> "привет")
    if (
      aggressiveness !== 'soft' &&
      joinedLower.length >= 6 &&
      prevWord.length >= 2 &&
      lowerQuery.length >= 3 &&
      /^[а-яё]+$/.test(prevWord) &&
      /^[а-яё]+$/.test(lowerQuery) &&
      context.ruMorph &&
      typeof inferRuTargetSlot === 'function' &&
      typeof scoreRuSlotAgreement === 'function'
    ) {
      const isFuncOrPronCurr =
        Boolean(RU_MORPH_DETERMINERS[lowerQuery] || RU_MORPH_DETERMINERS[normQuery]) ||
        RU_NON_NOMINAL_FUNC_WORDS.has(lowerQuery) ||
        RU_NON_NOMINAL_FUNC_WORDS.has(normQuery) ||
        RU_PERSONAL_OBLIQUE_PRONOUNS.has(lowerQuery) ||
        RU_PERSONAL_OBLIQUE_PRONOUNS.has(normQuery);
      if (!isFuncOrPronCurr) {
        const prevSlot = inferRuTargetSlot(prev2Word, prevWord, context.ruMorph);
        if (prevSlot && prevSlot.strength === 'strong' && (prevSlot.source === 'prep' || prevSlot.prevIsAdj)) {
          const agree = scoreRuSlotAgreement(lowerQuery, prevSlot, context.ruMorph);
          if (agree < T9_WEIGHTS.JOIN_MORPH_INCOMPAT_MAX_AGREE) {
            const isVerbBlockedByPrep =
              prevSlot.blocksVerb &&
              (Boolean(lookupRuVerb(normQuery, context.ruMorph)) ||
                (normQuery.length >= 5 && RU_UNAMBIGUOUS_VERB_TAIL_RE.test(normQuery)));
            const wJoinMorphMin = T9_WEIGHTS.JOIN_MORPH_MIN_JOINED_FREQ;
            const okMerge = isVerbBlockedByPrep
              ? fJoined >= wJoinMorphMin && fJoined >= minHalfFreq * T9_WEIGHTS.JOIN_MORPH_VERB_RATIO
              : fJoined >= wJoinMorphMin &&
                minHalfFreq <= T9_WEIGHTS.JOIN_MORPH_NOUN_MAX_HALF_FREQ &&
                fJoined >= minHalfFreq * T9_WEIGHTS.JOIN_MORPH_NOUN_RATIO;
            if (okMerge) {
              return joinedWord;
            }
          }
        }
      }
    }
    return null;
  }

  const LOOKBACK_EN_AN_ACRONYM_SKIP = new Set([
    'html', 'http', 'https', 'sql', 'faq', 'mba', 'fbi', 'sms', 'mp3', 'mp4', 'url', 'ssh',
    'sso', 'llm', 'nlp', 'rpg', 'rfc', 'sdk', 'svg', 'xml', 'x-ray', 'xray', 'hr', 'pr', 'ml', 'ai', 'os', 'ip', 'id'
  ]);
  const LOOKBACK_EN_I_FOLLOW = new Set([
    'am', 'have', 'had', 'was', 'will', 'would', 'can', 'could', 'should', 'must', 'do', 'did',
    "don't", "didn't", "won't", "can't", "couldn't", "wouldn't", "shouldn't",
    'think', 'know', 'want', 'need', 'like', 'love', 'hope', 'guess', 'believe', 'agree',
    'see', 'feel', 'mean', 'got', 'went', 'sent', 'wrote', 'made', 'took', 'saw', 'tried',
    'just', 'also', 'really', 'still', 'never', 'always', 'actually', 'usually'
  ]);
  const LOOKBACK_EN_I_CODE_PREV2 = new Set([
    'for', 'let', 'var', 'const', 'int', 'index', 'item', 'part', 'section', 'chapter',
    'type', 'phase', 'stage', 'level', 'tier', 'model', 'class', 'version', 'roman', 'step', 'case'
  ]);
  const LOOKBACK_EN_IM_FOLLOW = new Set([
    'not', 'going', 'sorry', 'sure', 'fine', 'good', 'ok', 'okay', 'ready', 'here', 'back',
    'trying', 'working', 'looking', 'waiting', 'thinking', 'glad', 'happy', 'afraid', 'pretty',
    'very', 'so', 'really', 'just', 'still', 'already', 'on', 'in', 'at', 'a', 'the', 'about', 'done', 'free'
  ]);
  const LOOKBACK_EN_IVE_FOLLOW = new Set([
    'been', 'had', 'got', 'gotten', 'seen', 'done', 'made', 'sent', 'tried', 'heard', 'found',
    'never', 'always', 'already', 'just', 'also', 'worked', 'checked', 'updated', 'fixed'
  ]);
  const LOOKBACK_EN_ILL_FOLLOW = new Set([
    'be', 'go', 'do', 'get', 'see', 'send', 'check', 'try', 'take', 'make', 'let', 'give',
    'call', 'write', 'come', 'have', 'keep', 'put', 'ask', 'tell', 'show', 'look', 'work',
    'wait', 'find', 'bring', 'start', 'finish', 'update', 'fix', 'buy', 'pay', 'book', 'reply', 'join'
  ]);
  const LOOKBACK_EN_ILL_BLOCK_PREV2 = new Set([
    'feel', 'felt', 'feeling', 'look', 'looked', 'looking', 'get', 'got', 'getting', 'fall', 'fell',
    'become', 'became', 'very', 'quite', 'seriously', 'mentally', 'terminally', 'critically',
    'really', 'still', 'too', 'so', 'was', 'were', 'is', 'are', 'am', 'been', 'being', 'chronically'
  ]);
  // Adjectives and adverbs can start a possessive phrase ("its very best").
  const LOOKBACK_EN_ITS_FOLLOW = new Set(['a', 'an', 'been']);
  const LOOKBACK_EN_ITS_BLOCK_PREV2 = new Set([
    'in', 'on', 'at', 'by', 'for', 'with', 'of', 'to', 'from', 'into', 'about', 'under', 'over',
    'through', 'beyond', 'despite', 'without', 'within', 'around', 'among', 'between'
  ]);
  const LOOKBACK_EN_WERE_FOLLOW = new Set([
    'going', 'trying', 'working', 'looking', 'waiting', 'planning', 'getting', 'having', 'doing',
    'making', 'running', 'using', 'ready', 'here', 'back', 'done', 'fine', 'good', 'sorry',
    'glad', 'happy', 'not', 'still', 'already', 'just', 'almost'
  ]);
  const LOOKBACK_EN_WERE_OK_PREV2 = new Set([
    '', 'and', 'but', 'so', 'because', 'if', 'while', 'when', 'since', 'that', 'though',
    'although', 'now', 'today', 'tomorrow', 'actually', 'honestly', 'basically', 'luckily', 'fortunately'
  ]);
  const LOOKBACK_EN_WELL_FOLLOW = new Set([
    'be', 'see', 'go', 'do', 'get', 'have', 'make', 'take', 'send', 'check', 'try', 'talk',
    'meet', 'let', 'know', 'find', 'give', 'keep', 'work', 'start', 'finish', 'fix', 'figure', 'handle', 'need'
  ]);
  const LOOKBACK_EN_WELL_OK_PREV2 = new Set([
    '', 'and', 'but', 'so', 'then', 'now', 'tomorrow', 'soon', 'later', 'maybe', 'hopefully', 'otherwise'
  ]);
  const LOOKBACK_EN_A_LABEL_PREV2 = new Set([
    'plan', 'option', 'part', 'step', 'grade', 'type', 'class', 'group', 'section', 'version',
    'level', 'tier', 'letter', 'point', 'side', 'team', 'column', 'row', 'appendix', 'table',
    'figure', 'list', 'set', 'item', 'block', 'case', 'vitamin', 'model', 'series', 'phase', 'stage'
  ]);
  const LOOKBACK_RU_VSE_TO_VSYO_FOLLOW = new Set([
    'равно', 'ещё', 'еще', 'время', 'больше', 'меньше', 'отлично', 'понятно', 'готово',
    'верно', 'нормально', 'супер', 'ок', 'окей', 'просто', 'сложно', 'ясно',
    'получилось', 'работает', 'прошло', 'прекрасно', 'успешно', 'норм', 'остальное'
  ]);
  const LOOKBACK_RU_EXACT_JOINS = Object.freeze({
    'ни\tкто': 'никто',
    'ни\tчто': 'ничто',
    'ни\tгде': 'нигде',
    'ни\tкуда': 'никуда',
    'ни\tкогда': 'никогда',
    'ни\tсколько': 'нисколько',
    'ни\tчей': 'ничей',
    'все\tтаки': 'всё-таки',
    'всё\tтаки': 'всё-таки',
    'кто\tто': 'кто-то',
    'где\tто': 'где-то',
    'куда\tто': 'куда-то',
    'когда\tто': 'когда-то',
    'почему\tто': 'почему-то',
    'зачем\tто': 'зачем-то',
    'какой\tто': 'какой-то',
    'какая\tто': 'какая-то',
    'какое\tто': 'какое-то',
    'какие\tто': 'какие-то',
    'как\tто': 'как-то'
  });
  const LOOKBACK_RU_CHTO_TO_SAFE_PREV2 = new Set([
    'там', 'тут', 'здесь', 'есть', 'было', 'случилось', 'произошло', 'нужно', 'надо',
    'сказал', 'сказала', 'говорит', 'написал', 'написала', 'сделать', 'купить', 'найти', 'увидел', 'вижу'
  ]);
  const LOOKBACK_RU_NICHEGO_FOLLOW = new Set([
    'страшного', 'нового', 'особенного', 'хорошего', 'плохого', 'личного', 'лишнего', 'подобного'
  ]);
  const LOOKBACK_RU_NECHEGO_FOLLOW = new Set([
    'делать', 'сказать', 'бояться', 'терять', 'ждать', 'скрывать', 'стыдиться', 'переживать', 'волноваться'
  ]);
  const LOOKBACK_EN_TO_RU_SHORT_LAYOUT = Object.freeze({
    b: 'и',
    d: 'в',
    c: 'с',
    r: 'к',
    e: 'у',
    j: 'о',
    z: 'я',
    yf: 'на',
    yt: 'не',
    gj: 'по',
    pf: 'за',
    yj: 'но',
    jn: 'от',
    lj: 'до',
    bp: 'из',
    bv: 'им',
    jy: 'он',
    ns: 'ты',
    ds: 'вы',
    nj: 'то',
    lf: 'да',
    ye: 'ну'
  });
  const LOOKBACK_RU_LABEL_PREV2 = new Set([
    'пункт', 'вариант', 'витамин', 'план', 'класс', 'группа', 'тип', 'раздел', 'уровень',
    'диск', 'разъём', 'разъем', 'порт', 'размер', 'буква', 'буквы', 'серия', 'модель',
    'блок', 'зона', 'этаж', 'корпус', 'подъезд', 'ряд', 'линия', 'формат', 'режим',
    'категория', 'категории', 'зоны', 'класса', 'типа', 'пункта', 'витамина', 'диска'
  ]);

  function tryRetroactivePrevWordFix(index, prev2Word, prevWord, lowerQuery, normQuery, rawQuery, opts, context, foldCfg) {
    if (!prevWord || !lowerQuery || !index) return null;
    const settings = (context && context.settings) || {};
    const aggressiveness = (opts && opts.aggressiveness) || settings.autocorrectAggressiveness || 'normal';
    if (aggressiveness === 'soft') return null;

    const yoMode = (opts && opts.yoMode) || settings.yoMode || 'force';
    const hyphenSupport = !opts || opts.hyphenSupport !== false;
    const ignoredWordsSet = context && context.ignoredWordsSet;
    const prevLower = String(prevWord).trim().toLowerCase();
    const prev2Lower = prev2Word ? String(prev2Word).trim().toLowerCase() : '';
    if (!prevLower || isIgnored(prevLower, ignoredWordsSet) || isIgnored(lowerQuery, ignoredWordsSet)) {
      return null;
    }

    const prevNorm = normalizeWithFold(prevLower, foldCfg);
    if (isInUserDict(prevLower, prevNorm, yoMode, context)) return null;
    if (isAutocorrectSuppressed(prevLower, null, context)) return null;
    if (isAutocorrectSuppressed(`${prevLower} ${lowerQuery}`, null, context)) return null;

    const sessionWords = opts && Array.isArray(opts.sessionWords) ? opts.sessionWords : [];
    if (sessionWords.length > 0) {
      for (let i = 0; i < sessionWords.length && i < 24; i += 1) {
        const it = sessionWords[i];
        const sw = typeof it === 'string' ? it.trim().toLowerCase() : (it && it.word ? String(it.word).trim().toLowerCase() : '');
        if (sw && (sw === prevLower || normalizeWithFold(sw, foldCfg) === prevNorm)) return null;
      }
    }

    const activeLangSet = index.activeLangSet;
    const allowEn = !activeLangSet || activeLangSet.has('en');
    const allowRu = !activeLangSet || activeLangSet.has('ru');
    const pairKey = `${prevLower}\t${lowerQuery}`;

    function mkPrevOnly(prevRepl) {
      if (!prevRepl || prevRepl === prevLower) return null;
      if (isIgnored(prevRepl.toLowerCase(), ignoredWordsSet)) return null;
      const combined = `${prevRepl} ${lowerQuery}`;
      if (isAutocorrectSuppressed(`${prevLower} ${lowerQuery}`, combined, context)) return null;
      return {
        autocorrect: combined,
        prevReplacement: prevRepl,
        replacePrevWord: true,
        reason: 'lookback'
      };
    }

    function mkJoined(targetWord) {
      if (!targetWord) return null;
      let clean = yoMode === 'off' ? normalizeWithFold(targetWord, foldCfg) : targetWord;
      if (!hyphenSupport && clean.indexOf('-') !== -1) return null;
      if (isIgnored(clean.toLowerCase(), ignoredWordsSet)) return null;
      if (isAutocorrectSuppressed(`${prevLower} ${lowerQuery}`, clean, context)) return null;
      return {
        autocorrect: clean,
        prevReplacement: null,
        replacePrevWord: true,
        reason: 'lookback'
      };
    }

    const allowTyposOpt = !opts || opts.allowTypos !== false;
    const allowLayoutOpt = !opts || opts.allowLayout !== false;
    const layoutDirOpt = (opts && opts.layoutDirection) || settings.layoutDirection || 'both';
    const rawPrevTok = opts && opts.rawPrevWord ? String(opts.rawPrevWord).trim() : prevLower;
    const rawPrev2Tok = opts && opts.rawPrev2Word ? String(opts.rawPrev2Word).trim() : prev2Lower;
    const rawCurrTok = rawQuery ? String(rawQuery).trim() : lowerQuery;

    // 1. EN retroactive rules (a/an, i -> I, contextual contractions)
    if (allowTyposOpt && allowEn && /^[a-z']+$/.test(prevLower) && /^[a-z']+$/.test(lowerQuery)) {
      if (prevLower === 'a' || prevLower === 'an') {
        const rawCurr = rawQuery ? String(rawQuery).trim() : '';
        const isCurrUpperAcronym =
          Boolean(rawCurr) &&
          (isProtectedUppercaseToken(rawCurr) || LOOKBACK_EN_AN_ACRONYM_SKIP.has(lowerQuery));
        const isLetterLabel = prevLower === 'a' && LOOKBACK_EN_A_LABEL_PREV2.has(prev2Lower);
        const isNonNominalCurr =
          EN_NON_NOUN_AFTER_DET.has(lowerQuery) || EN_DETERMINERS.has(lowerQuery);
        if (!isCurrUpperAcronym && !isLetterLabel && !isNonNominalCurr && lowerQuery.length >= 2) {
          const currFreq = getBestKnownFrequency(index, lowerQuery, normQuery, yoMode);
          if (currFreq >= T9_WEIGHTS.LOOKBACK_EN_ART_MIN_FREQ) {
            const vowelSound = startsWithEnVowelSound(lowerQuery);
            if (prevLower === 'a' && vowelSound) {
              return mkPrevOnly('an');
            }
            if (prevLower === 'an' && !vowelSound) {
              return mkPrevOnly('a');
            }
          }
        }
      }

      if (
        prevLower === 'i' &&
        rawPrevTok === 'i' &&
        LOOKBACK_EN_I_FOLLOW.has(lowerQuery) &&
        !LOOKBACK_EN_I_CODE_PREV2.has(prev2Lower)
      ) {
        return mkPrevOnly('I');
      }
      if (prevLower === 'im' && LOOKBACK_EN_IM_FOLLOW.has(lowerQuery)) {
        return mkPrevOnly("I'm");
      }
      if (prevLower === 'ive' && LOOKBACK_EN_IVE_FOLLOW.has(lowerQuery)) {
        return mkPrevOnly("I've");
      }
      if (prevLower === 'ill' && LOOKBACK_EN_ILL_FOLLOW.has(lowerQuery) && !LOOKBACK_EN_ILL_BLOCK_PREV2.has(prev2Lower)) {
        return mkPrevOnly("I'll");
      }
      if (prevLower === 'its' && LOOKBACK_EN_ITS_FOLLOW.has(lowerQuery) && !LOOKBACK_EN_ITS_BLOCK_PREV2.has(prev2Lower)) {
        return mkPrevOnly("it's");
      }
      if (prevLower === 'were' && LOOKBACK_EN_WERE_FOLLOW.has(lowerQuery) && LOOKBACK_EN_WERE_OK_PREV2.has(prev2Lower)) {
        return mkPrevOnly("we're");
      }
      if (prevLower === 'well' && LOOKBACK_EN_WELL_FOLLOW.has(lowerQuery) && LOOKBACK_EN_WELL_OK_PREV2.has(prev2Lower)) {
        return mkPrevOnly("we'll");
      }
    }

    // 2. RU retroactive rules (все -> всё, раздельные ни кто / где то / не чего)
    if (allowTyposOpt && allowRu && /^[а-яё-]+$/.test(prevLower) && /^[а-яё-]+$/.test(lowerQuery)) {
      const userDictObj = (context && context.userDict) || {};
      if (
        prevLower === 'все' &&
        yoMode === 'force' &&
        (!opts || opts.autoYo !== false) &&
        !Object.prototype.hasOwnProperty.call(userDictObj, 'все') &&
        LOOKBACK_RU_VSE_TO_VSYO_FOLLOW.has(lowerQuery)
      ) {
        return mkPrevOnly('всё');
      }

      if (Object.prototype.hasOwnProperty.call(LOOKBACK_RU_EXACT_JOINS, pairKey)) {
        return mkJoined(LOOKBACK_RU_EXACT_JOINS[pairKey]);
      }

      if (prevLower === 'что' && lowerQuery === 'то' && LOOKBACK_RU_CHTO_TO_SAFE_PREV2.has(prev2Lower)) {
        return mkJoined('что-то');
      }

      if (prev2Lower === 'не' && prevLower === 'чего') {
        if (LOOKBACK_RU_NICHEGO_FOLLOW.has(lowerQuery)) {
          // Сливаем prev2 + prev — оставим для безопасной пары "не чего" напрямую:
          return null;
        }
      }
      if (prevLower === 'нечего' && LOOKBACK_RU_NICHEGO_FOLLOW.has(lowerQuery)) {
        return mkPrevOnly('ничего');
      }
      if (prevLower === 'ничего' && LOOKBACK_RU_NECHEGO_FOLLOW.has(lowerQuery) && !prev2Lower) {
        return mkPrevOnly('нечего');
      }
    }

    // 2b. Lookback-автосмена раскладки на коротких 1–2-буквенных словах (0 FP)
    // Примеры: "отчёт yf завтра" -> "на", "я yt знаю" -> "не", "d доме" -> "в", "PostgreSQL b ClickHouse" -> "и"
    if (
      allowLayoutOpt &&
      allowRu &&
      layoutDirOpt !== 'ru_to_en' &&
      rawPrevTok === prevLower &&
      Object.prototype.hasOwnProperty.call(LOOKBACK_EN_TO_RU_SHORT_LAYOUT, prevLower)
    ) {
      const ruMapped = LOOKBACK_EN_TO_RU_SHORT_LAYOUT[prevLower];
      const isSingleChar = prevLower.length === 1;
      const isRuLabelPrev2 = isSingleChar && Boolean(prev2Lower) && LOOKBACK_RU_LABEL_PREV2.has(prev2Lower);
      const isEnLabelPrev2 = isSingleChar && Boolean(prev2Lower) && LOOKBACK_EN_A_LABEL_PREV2.has(prev2Lower);
      const currIsRu =
        /^[а-яё-]+$/.test(lowerQuery) &&
        getBestKnownFrequency(index, lowerQuery, normQuery, yoMode) >=
          (isSingleChar && !prev2Lower ? T9_WEIGHTS.LOOKBACK_RU_LAYOUT_MIN_FREQ_BOS : T9_WEIGHTS.LOOKBACK_RU_LAYOUT_MIN_FREQ);
      const prev2IsRu = Boolean(prev2Lower) && /^[а-яё-]+$/.test(prev2Lower);

      if (currIsRu && !isRuLabelPrev2 && !isEnLabelPrev2) {
        return mkPrevOnly(ruMapped);
      }

      // Смешанное RU+EN тех.-окружение: "PostgreSQL b ClickHouse" -> "PostgreSQL и ClickHouse"
      if (
        prevLower === 'b' &&
        prev2Lower &&
        !isRuLabelPrev2 &&
        !isEnLabelPrev2 &&
        /^[a-z][a-z0-9._-]{2,}$/i.test(prev2Lower) &&
        /^[a-z][a-z0-9._-]{2,}$/i.test(lowerQuery)
      ) {
        const wTechProperMaxFreq = T9_WEIGHTS.LOOKBACK_TECH_PROPER_MAX_FREQ;
        const isProperTech = (rawT, lowT) =>
          Boolean(rawT) &&
          rawT !== lowT &&
          lowT.length >= 3 &&
          (/[a-z][A-Z]/.test(rawT) || getBestKnownFrequency(index, lowT, lowT, yoMode) < wTechProperMaxFreq);
        const topicArr = opts && Array.isArray(opts.topicWords) ? opts.topicWords : [];
        let hasCyrContext = false;
        for (let t = 0; t < topicArr.length && t < 16; t += 1) {
          if (/[а-яё]/i.test(String(topicArr[t] || ''))) {
            hasCyrContext = true;
            break;
          }
        }
        if (
          (isProperTech(rawPrev2Tok, prev2Lower) && isProperTech(rawCurrTok, lowerQuery)) ||
          (hasCyrContext && rawPrev2Tok !== prev2Lower && rawCurrTok !== lowerQuery)
        ) {
          return mkPrevOnly(ruMapped);
        }
      }
    }

    // 3. Безопасная 1-edit real-word коррекция редкого prevWord по сильному правому starter/user биграмму ("кок дела" -> "как дела", "сит пор" -> "сих пор")
    if (allowTyposOpt && prevNorm.length >= 3 && prevNorm.length <= 10) {
      const prevLang = detectQueryLanguage(prevNorm, index.activeLangs);
      const currLang = detectQueryLanguage(normQuery, index.activeLangs);
      if (prevLang && currLang && prevLang.id === currLang.id) {
        const prevFreq = getBestKnownFrequency(index, prevLower, prevNorm, yoMode);
        if (prevFreq > 0 && prevFreq <= T9_WEIGHTS.LOOKBACK_REALWORD_MAX_PREV_FREQ) {
          const alreadyAttestedRight = Boolean(
            getContextMatchInfo(prev2Lower, prevLower, lowerQuery, normQuery, context, foldCfg, activeLangSet)
          );
          const alreadyAttestedLeft = Boolean(
            prev2Lower && getContextMatchInfo('', prev2Lower, prevLower, prevNorm, context, foldCfg, activeLangSet)
          );
          if (!alreadyAttestedRight && !alreadyAttestedLeft) {
            const wLbRwMaxCost = T9_WEIGHTS.LOOKBACK_REALWORD_MAX_COST;
            const wLbRwMinCandFreq = Math.max(
              prevFreq * T9_WEIGHTS.LOOKBACK_REALWORD_MIN_RATIO,
              T9_WEIGHTS.LOOKBACK_REALWORD_MIN_CAND_FREQ
            );
            const cands = [];
            const seen = new Set();
            const checkBucket = (mapObj, isUser) => {
              if (!mapObj || mapObj.size === 0) return;
              for (const [k, list] of mapObj.entries()) {
                if (!k || k === prevLower || Math.abs(k.length - prevNorm.length) > 1 || seen.has(k)) continue;
                const kNorm = normalizeWithFold(k, foldCfg);
                if (kNorm === prevNorm) continue;
                let hasCurr = false;
                for (let j = 0; j < list.length; j += 1) {
                  const it = list[j];
                  const w = typeof it === 'string' ? it : it && (it.next || it.word);
                  if (!w) continue;
                  if (w === lowerQuery || normalizeWithFold(w, foldCfg) === normQuery) {
                    if (!isUser || (Number(it.count) || 1) >= 2) {
                      hasCurr = true;
                      break;
                    }
                  }
                }
                if (!hasCurr) continue;
                seen.add(k);
                const dl = computeWeightedDamerauLevenshtein(
                  prevNorm,
                  kNorm,
                  prevLang,
                  opts && opts.keyboardProximity !== false,
                  1,
                  null
                );
                if (dl.edits !== 1 || dl.cost > wLbRwMaxCost) continue;
                const candFreq = getBestKnownFrequency(index, k, kNorm, yoMode);
                if (candFreq >= wLbRwMinCandFreq) {
                  cands.push({ word: k, freq: candFreq, cost: dl.cost });
                }
              }
            };
            checkBucket(context && context.starterBigramsByPrev, false);
            checkBucket(context && context.bigramsByPrev, true);
            if (cands.length === 1) {
              return mkPrevOnly(cands[0].word);
            }
          }
        }
      }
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

  function shouldSkipFuzzyQueryFastPath(index, lowerQuery, normQuery, trimmedRaw, prevWord, prev2Word, opts, context, cfg) {
    if (cfg.skipUppercase) return true;
    const userDictObj = context.userDict || {};
    const inUserFast = isInUserDict(lowerQuery, normQuery, cfg.yoMode, context);
    const knownFreqFast = getBestKnownFrequency(index, lowerQuery, normQuery, cfg.yoMode);
    const needsStrictYoFast =
      cfg.yoMode === 'force' &&
      cfg.allowAutocorrect &&
      opts.autoYo !== false &&
      normQuery === lowerQuery &&
      !Object.prototype.hasOwnProperty.call(userDictObj, lowerQuery) &&
      index.strictYoMap.has(normQuery);
    const needsDoubleCapsFast = cfg.allowTypos && isAccidentalDoubleCaps(trimmedRaw);
    const needsContextualTsyaFast =
      cfg.allowTypos && Boolean(prevWord) && (lowerQuery.endsWith('ться') || lowerQuery.endsWith('тся'));
    const needsContextualPrepFast =
      cfg.allowTypos &&
      cfg.aggressiveness !== 'soft' &&
      Boolean(prevWord) &&
      !inUserFast &&
      (Boolean(getRuPrepositionalCaseCandidate(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery)) ||
        (typeof canTriggerRuMorphCaseAutocorrectFast === 'function' &&
          canTriggerRuMorphCaseAutocorrectFast(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery, context.ruMorph)));
    return (
      (inUserFast || knownFreqFast > T9_WEIGHTS.QUERY_FAST_SKIP_KNOWN_FREQ) &&
      !needsStrictYoFast &&
      !needsDoubleCapsFast &&
      !needsContextualTsyaFast &&
      !needsContextualPrepFast &&
      !cfg.needsEnContextualFastQuery
    );
  }

  function mergeQueryCandidateLists(index, lowerQuery, normQuery, prevWord, prev2Word, topicWords, limit, prefixRes, fuzzyPrefixRes, autocorrectIn, extrasIn, shorthandWords, cfg, context, foldCfg) {
    const ignoredWordsSet = context.ignoredWordsSet;
    const merged = [];
    const added = new Set();
    let autocorrect = autocorrectIn;
    let extras = extrasIn;

    if (shorthandWords.length > 0) {
      const dismissalBucket =
        context.dismissalsByPrefix && context.dismissalsByPrefix.size > 0
          ? context.dismissalsByPrefix.get(normQuery) || null
          : null;
      const primaryShorthand = [];
      const demotedShorthand = [];
      const wShorthandDemoteMultMax = T9_WEIGHTS.QUERY_SHORTHAND_DEMOTE_MULT_MAX;
      for (let i = 0; i < shorthandWords.length; i += 1) {
        const sw = shorthandWords[i];
        const dRec = dismissalBucket ? dismissalBucket.get(sw) : null;
        if (dRec && (Number(dRec.count) || 0) >= 2 && computeDismissalMultiplier(dRec, cfg.effectiveNowMs) < wShorthandDemoteMultMax) {
          demotedShorthand.push(sw);
        } else {
          primaryShorthand.push(sw);
        }
      }
      for (let i = 0; i < primaryShorthand.length && merged.length < limit; i += 1) {
        const sw = primaryShorthand[i];
        if (!added.has(sw) && !isIgnored(sw, ignoredWordsSet)) { merged.push(sw); added.add(sw); }
      }
      for (let i = 0; i < prefixRes.words.length && merged.length < limit; i += 1) {
        const w = prefixRes.words[i];
        if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) { merged.push(w); added.add(w); }
      }
      for (let i = 0; i < demotedShorthand.length && merged.length < limit; i += 1) {
        const sw = demotedShorthand[i];
        if (!added.has(sw) && !isIgnored(sw, ignoredWordsSet)) { merged.push(sw); added.add(sw); }
      }
      return { merged, added, autocorrect };
    }

    const isPrefixOnlyAutocorrect =
      Boolean(autocorrect) &&
      autocorrect.reason !== 'layout' &&
      normalizeWithFold(autocorrect.word, foldCfg).startsWith(normQuery);

    const deferredDynamicPhrases = [];
    if (prevWord && (!autocorrect || autocorrect.reason !== 'layout')) {
      const phraseCuratedFlags = [];
      const phraseHits = collectPhraseCompletions(
        prev2Word, prevWord, lowerQuery, normQuery, prefixRes.words,
        {
          yoMode: cfg.yoMode,
          hyphenSupport: cfg.hyphenSupport,
          semanticCtxVec: prefixRes.semanticCtxVec,
          semanticLangId: prefixRes.semanticLangId,
          topicWords,
          _outCuratedFlags: phraseCuratedFlags
        },
        context, foldCfg, index.activeLangSet
      );
      if (autocorrect && !isPrefixOnlyAutocorrect && !added.has(autocorrect.word) && !isIgnored(autocorrect.word, ignoredWordsSet)) {
        merged.push(autocorrect.word);
        added.add(autocorrect.word);
      }
      let hasCuratedPhrase = false;
      if (phraseHits.length > 0) {
        for (let i = 0; i < phraseHits.length; i += 1) {
          if (phraseCuratedFlags[i] !== false) {
            hasCuratedPhrase = true;
            if (merged.length < limit && !added.has(phraseHits[i]) && !isIgnored(phraseHits[i], ignoredWordsSet)) {
              merged.push(phraseHits[i]);
              added.add(phraseHits[i]);
            }
          } else {
            deferredDynamicPhrases.push(phraseHits[i]);
          }
        }
        if (hasCuratedPhrase && isPrefixOnlyAutocorrect) {
          extras = [autocorrect.word, ...extras];
          autocorrect = null;
        }
      }
      if (!hasCuratedPhrase && isPrefixOnlyAutocorrect && prefixRes.words.length > 0 && prefixRes.words[0] !== autocorrect.word) {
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

    const pushDeferred = () => {
      for (let d = 0; d < deferredDynamicPhrases.length && merged.length < limit; d += 1) {
        const dp = deferredDynamicPhrases[d];
        if (!added.has(dp) && !isIgnored(dp, ignoredWordsSet)) { merged.push(dp); added.add(dp); }
      }
    };

    if (fuzzyPrefixRes && fuzzyPrefixRes.entries.length > 0) {
      const combinedEntries = [];
      for (let i = 0; i < prefixRes.words.length; i += 1) {
        combinedEntries.push({ word: prefixRes.words[i], score: Array.isArray(prefixRes.scores) ? prefixRes.scores[i] : 0 });
      }
      for (let i = 0; i < fuzzyPrefixRes.entries.length; i += 1) combinedEntries.push(fuzzyPrefixRes.entries[i]);
      combinedEntries.sort((a, b) => b.score - a.score);
      for (let i = 0; i < combinedEntries.length && merged.length < limit; i += 1) {
        const w = combinedEntries[i].word;
        if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) {
          merged.push(w);
          added.add(w);
          if (i === 0 && deferredDynamicPhrases.length > 0) pushDeferred();
        }
      }
    } else {
      for (let i = 0; i < prefixRes.words.length && merged.length < limit; i += 1) {
        const w = prefixRes.words[i];
        if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) {
          merged.push(w);
          added.add(w);
          if (i === 0 && deferredDynamicPhrases.length > 0) pushDeferred();
        }
      }
    }
    pushDeferred();

    for (let i = 0; i < extras.length && merged.length < limit; i += 1) {
      const w = extras[i];
      if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) { merged.push(w); added.add(w); }
    }
    return { merged, added, autocorrect };
  }

  function maybeAppendQueryTranslit(index, lowerQuery, normQuery, trimmedRaw, merged, added, limit, prefixRes, autocorrect, opts, settings, context, cfg) {
    const allowTranslit =
      opts.translitSuggestions !== undefined ? opts.translitSuggestions !== false : settings.translitSuggestions !== false;
    const ignoreUppercaseOptForTranslit =
      opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false;

    if (
      !allowTranslit ||
      (autocorrect && autocorrect.reason === 'layout') ||
      !index.activeLangSet ||
      !index.activeLangSet.has('ru') ||
      lowerQuery.length < 3 ||
      lowerQuery.length > 28 ||
      !/^[a-z]+(?:-[a-z]+)?$/.test(lowerQuery) ||
      (ignoreUppercaseOptForTranslit && isProtectedUppercaseToken(trimmedRaw))
    ) {
      return null;
    }

    let enExactFreq = 0;
    const enIndices = lookupNormIndices(index, normQuery);
    if (enIndices) {
      for (let i = 0; i < enIndices.length; i += 1) {
        const idx = enIndices[i];
        if (getWordLangId(index, idx) === 'en' && index.freqs[idx] > enExactFreq) enExactFreq = index.freqs[idx];
      }
    }
    const skipForCommonEn =
      enExactFreq >= T9_WEIGHTS.QUERY_TRANSLIT_SKIP_EN_FREQ ||
      (lowerQuery.length === 3 && enExactFreq >= T9_WEIGHTS.QUERY_TRANSLIT_SKIP_EN3_FREQ) ||
      (lowerQuery.length <= 4 && prefixRes.bestFreq >= T9_WEIGHTS.QUERY_TRANSLIT_SKIP_PREFIX_FREQ);
    if (skipForCommonEn) return null;

    const tr = transliterateWordToRu(
      // The slang register is a protection list, not a recommendation vocabulary.
      // Explicit selected-text transliteration retains its own protectSlang option.
      index, lowerQuery, { yoMode: cfg.yoMode, hyphenSupport: cfg.hyphenSupport, protectSlang: false, fallbackToRules: false }, context
    );
    if (!tr || !tr.word || isIgnored(tr.word, context.ignoredWordsSet) || added.has(tr.word)) return null;

    const minRuFreq =
      lowerQuery.length === 3
        ? T9_WEIGHTS.QUERY_TRANSLIT_MIN_RU_LEN3
        : lowerQuery.length === 4
          ? T9_WEIGHTS.QUERY_TRANSLIT_MIN_RU_LEN4
          : T9_WEIGHTS.QUERY_TRANSLIT_MIN_RU_LONG;
    if (!(tr.freq >= minRuFreq && tr.freq >= enExactFreq * T9_WEIGHTS.QUERY_TRANSLIT_RU_EN_RATIO)) return null;

    const translitWord = tr.word;
    const putEarly =
      prefixRes.words.length === 0 ||
      (enExactFreq < T9_WEIGHTS.QUERY_TRANSLIT_EARLY_EN_MAX && prefixRes.bestFreq < T9_WEIGHTS.QUERY_TRANSLIT_EARLY_PREFIX_MAX);
    if (putEarly) {
      const insertAt = autocorrect && merged.length > 0 ? 1 : 0;
      merged.splice(insertAt, 0, translitWord);
      added.add(translitWord);
      if (merged.length > limit) merged.length = limit;
    } else if (merged.length < limit) {
      merged.push(translitWord);
      added.add(translitWord);
    } else if (enExactFreq === 0 && merged.length > 0) {
      added.delete(merged[merged.length - 1]);
      merged[merged.length - 1] = translitWord;
      added.add(translitWord);
    }
    return translitWord;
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
    const effectiveNowMs = Number.isFinite(context.nowMs)
      ? context.nowMs
      : (Number.isFinite(opts.nowMs) ? opts.nowMs : undefined);
    const hasDisabledScorers = Boolean(normalizeDisabledScorers(opts.disabledScorers || context.disabledScorers));
    const canCache = Boolean(queryCache && index.symSpellReady && !hasDisabledScorers);
    const cacheKey = canCache
      ? buildCacheKey('q', cacheKeyWord, prevWord, limit, opts, settings, index, context.personalKeyVersion, effectiveNowMs)
      : '';

    if (canCache) {
      const hit = queryCache.get(cacheKey);
      if (hit) {
        const midFix = resolveMidWordFix(index, lowerQuery, opts, context);
        return {
          ok: true,
          suggestions: hit.suggestions.slice(),
          suggestionSources: Array.isArray(hit.suggestionSources) ? hit.suggestionSources.slice() : [],
          autocorrect: hit.autocorrect,
          autocorrectReason: hit.autocorrectReason,
          translitWord: hit.translitWord || null,
          ...(hit.composePhrase ? { composePhrase: hit.composePhrase, composeWord2: hit.composeWord2 } : {}),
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
    const minAutoLen = Math.min(Math.max(Number(opts.minAutocorrectLength) || settings.minAutocorrectLength || 3, 2), 5);
    const hyphenSupport = opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false;
    const priorityLanguage = opts.priorityLanguage || settings.priorityLanguage || 'auto';
    const layoutDirection = opts.layoutDirection || settings.layoutDirection || 'both';
    const aggressiveness = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const keyboardProximity = opts.keyboardProximity !== undefined ? opts.keyboardProximity !== false : settings.keyboardProximity !== false;
    const normQuery = normalizeWithFold(lowerQuery, foldCfg);
    const ignoreUppercaseOpt = opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false;
    const skipUppercase = isMixedCaseToken(trimmedRaw) || (ignoreUppercaseOpt && isProtectedUppercaseToken(trimmedRaw));
    const shorthandWords =
      !skipUppercase && lowerQuery.length >= 2 && lowerQuery.length <= 12
        ? getShorthandSuggestions(lowerQuery, { yoMode, hyphenSupport }, context, index.activeLangSet)
        : [];
    const isShorthandKey = shorthandWords.length > 0;

    const prefixRes = collectPrefixMatches(
      index, normQuery, lowerQuery, limit,
      {
        yoMode, hyphenSupport, priorityLanguage, prevWord, prev2Word,
        prev3Word: opts.prev3Word, prev4Word: opts.prev4Word, leftContext: opts.leftContext,
        prevPunct: opts.prevPunct, prevClauseWord: opts.prevClauseWord, isBOS: Boolean(opts.isBOS),
        sessionWords: opts.sessionWords, topicWords, semanticRerank: opts.semanticRerank,
        neuralRerank: opts.neuralRerank, siteHost: opts.siteHost, siteStyleAdaptation: opts.siteStyleAdaptation,
        ghostCompose: opts.ghostCompose, nowMs: opts.nowMs, disabledScorers: opts.disabledScorers
      },
      context
    );

    let autocorrect = null;
    let extras = [];
    const needsEnContextualFastQuery =
      allowTypos &&
      aggressiveness !== 'soft' &&
      typeof canTriggerEnContextualAutocorrectFast === 'function' &&
      canTriggerEnContextualAutocorrectFast(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery);
    const cfg = {
      allowAutocorrect, allowTypos, yoMode, hyphenSupport, aggressiveness,
      skipUppercase, needsEnContextualFastQuery, effectiveNowMs
    };

    if (!isShorthandKey && (allowTypos || allowLayout || yoMode === 'force') && (normQuery.length >= minAutoLen || needsEnContextualFastQuery)) {
      if (!shouldSkipFuzzyQueryFastPath(index, lowerQuery, normQuery, trimmedRaw, prevWord, prev2Word, opts, context, cfg)) {
        const fuzzyRes = findFuzzyAndLayoutCandidates(
          index, lowerQuery, normQuery, prefixRes.bestFreq,
          {
            rawWord: trimmedRaw, allowTypos, allowLayout,
            autoYo: allowAutocorrect && opts.autoYo !== false, yoMode,
            minAutocorrectLength: needsEnContextualFastQuery ? Math.min(minAutoLen, normQuery.length) : minAutoLen,
            aggressiveness, keyboardProximity, adaptiveAutocorrect: opts.adaptiveAutocorrect,
            hyphenSupport, ignoreUppercase: opts.ignoreUppercase, priorityLanguage, layoutDirection,
            prevWord, prev2Word, prev3Word: opts.prev3Word, prevPunct: opts.prevPunct, isBOS: Boolean(opts.isBOS),
            sessionWords: opts.sessionWords, topicWords, bestPrefixWord: prefixRes.bestWord,
            secondPrefixFreq: prefixRes.secondFreq, nowMs: opts.nowMs, disabledScorers: opts.disabledScorers
          },
          context
        );
        autocorrect = fuzzyRes.autocorrect;
        if (autocorrect && isAutocorrectSuppressed(lowerQuery, autocorrect.word, context)) autocorrect = null;
        if (autocorrect && autocorrect.reason === 'typo' && prevWord && tryJoinBrokenSpaceWords(index, prev2Word, prevWord, lowerQuery, normQuery, opts, context, foldCfg)) {
          autocorrect = null;
        }
        extras = fuzzyRes.extras;
      }
    }

    let fuzzyPrefixRes = null;
    if (
      !isShorthandKey && !skipUppercase && opts.allowTypos !== false &&
      (!autocorrect || autocorrect.reason !== 'layout') &&
      normQuery.length >= T9_WEIGHTS.FUZZY_PREFIX_MIN_LEN &&
      normQuery.length <= T9_WEIGHTS.FUZZY_PREFIX_MAX_LEN &&
      (prefixRes.words.length < 2 || prefixRes.bestFreq < T9_WEIGHTS.QUERY_FUZZY_PREFIX_BEST_FREQ_MAX) &&
      !isProtectedSlangWord(lowerQuery, normQuery, opts, context) &&
      !isInUserDict(lowerQuery, normQuery, yoMode, context) &&
      getBestKnownFrequency(index, lowerQuery, normQuery, yoMode) < T9_WEIGHTS.QUERY_FUZZY_PREFIX_KNOWN_FREQ_MAX
    ) {
      fuzzyPrefixRes = collectFuzzyPrefixMatches(
        index, normQuery, lowerQuery, limit,
        { yoMode, hyphenSupport, priorityLanguage, prevWord, prev2Word, topicWords, semanticRerank: opts.semanticRerank, nowMs: opts.nowMs },
        context
      );
    }

    const mergedOut = mergeQueryCandidateLists(
      index, lowerQuery, normQuery, prevWord, prev2Word, topicWords, limit,
      prefixRes, fuzzyPrefixRes, autocorrect, extras, shorthandWords, cfg, context, foldCfg
    );
    const merged = mergedOut.merged;
    const added = mergedOut.added;
    autocorrect = mergedOut.autocorrect;

    const autocorrectWord = autocorrect ? autocorrect.word : null;
    const autocorrectReason = autocorrect ? autocorrect.reason : null;
    const translitWord = maybeAppendQueryTranslit(
      index, lowerQuery, normQuery, trimmedRaw, merged, added, limit, prefixRes, autocorrect, opts, settings, context, cfg
    );

    const prefixSourceByWord = new Map();
    if (Array.isArray(prefixRes.sources)) {
      for (let i = 0; i < prefixRes.words.length; i += 1) {
        if (prefixRes.sources[i]) prefixSourceByWord.set(prefixRes.words[i], prefixRes.sources[i]);
      }
    }
    const suggestionSources = merged.map((w) => {
      if (prefixSourceByWord.has(w)) return prefixSourceByWord.get(w);
      if (autocorrect && w === autocorrect.word && autocorrect.reason === 'context') return 'morph';
      return '';
    });

    let composePhrase = '';
    let composeWord2 = '';
    if (
      opts.ghostCompose &&
      !autocorrect &&
      !isShorthandKey &&
      merged.length > 0 &&
      merged[0].indexOf(' ') === -1 &&
      lowerQuery.length >= 2 &&
      prefixRes.neuralMeta &&
      context.neuralLm &&
      typeof computeNeuralGhostCompose === 'function'
    ) {
      const compose = computeNeuralGhostCompose(
        context.neuralLm,
        prefixRes.neuralMeta.ctxIds,
        merged[0],
        { isPrefixMatch: true, prefixLen: lowerQuery.length, margin: prefixRes.neuralMeta.margin },
        prefixRes.neuralMeta.topicWords,
        prefixRes.neuralMeta.langId,
        prefixRes.neuralMeta.langId === 'ru' ? context.ruMorph : null,
        { prevWord, hyphenSupport },
        context
      );
      if (compose && compose.phrase) {
        composePhrase = compose.phrase;
        composeWord2 = compose.word2;
      }
    }

    if (canCache) {
      queryCache.set(cacheKey, {
        suggestions: merged.slice(),
        suggestionSources: suggestionSources.slice(),
        autocorrect: autocorrectWord,
        autocorrectReason,
        translitWord,
        ...(composePhrase ? { composePhrase, composeWord2 } : {})
      });
    }

    const midFix = resolveMidWordFix(index, lowerQuery, opts, context);
    return {
      ok: true,
      suggestions: merged,
      suggestionSources,
      autocorrect: autocorrectWord,
      autocorrectReason,
      translitWord,
      ...(composePhrase ? { composePhrase, composeWord2 } : {}),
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
    const rawPrevWord = opts.prevWord ? String(opts.prevWord).trim() : '';
    const prev2Word = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    const cacheKeyWord = getCacheKeyWord(trimmedRaw, lowerQuery);
    const effectiveNowMs = Number.isFinite(context.nowMs)
      ? context.nowMs
      : (Number.isFinite(opts.nowMs) ? opts.nowMs : undefined);
    const hasDisabledScorers = Boolean(normalizeDisabledScorers(opts.disabledScorers || context.disabledScorers));
    const canCache = Boolean(queryCache && index.symSpellReady && !hasDisabledScorers);
    const cacheKey = canCache
      ? buildCacheKey('a', cacheKeyWord, prevWord, 1, opts, settings, index, context.personalKeyVersion, effectiveNowMs)
      : '';

    if (canCache) {
      const hit = queryCache.get(cacheKey);
      if (hit) {
        return {
          ok: true,
          autocorrect: hit.autocorrect,
          prevReplacement: hit.prevReplacement || null,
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

    const mixedCase = isMixedCaseToken(trimmedRaw);
    if (ignoreUppercaseOpt && isProtectedUppercaseToken(trimmedRaw)) {
      if (canCache) {
        queryCache.set(cacheKey, { autocorrect: null, autocorrectReason: null });
      }
      return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
    }

    // Проверка 1: склейка случайного дубля слова подряд ("я я" -> "я", "the the" -> "the").
    if (
      !mixedCase &&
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
    if (!mixedCase && allowTypos && prevWord) {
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

    // Проверка 2b: ретроактивная коррекция предыдущего слова по правому контексту (iOS-style lookback).
    if ((allowTypos || allowLayout) && prevWord) {
      const rawPrev2Word = opts.prev2Word ? String(opts.prev2Word).trim() : '';
      const lookback = tryRetroactivePrevWordFix(
        index,
        prev2Word,
        prevWord,
        lowerQuery,
        normQuery,
        trimmedRaw,
        { ...opts, rawPrevWord, rawPrev2Word, allowTypos, allowLayout },
        context,
        foldCfg
      );
      if (lookback && (!mixedCase || lookback.prevReplacement)) {
        if (canCache) {
          queryCache.set(cacheKey, {
            autocorrect: lookback.autocorrect,
            prevReplacement: lookback.prevReplacement || null,
            autocorrectReason: lookback.reason,
            replacePrevWord: true
          });
        }
        return {
          ok: true,
          autocorrect: lookback.autocorrect,
          prevReplacement: lookback.prevReplacement || null,
          autocorrectReason: lookback.reason,
          replacePrevWord: true,
          cached: false,
          tookMs: performance.now() - startedAt
        };
      }
    }

    if (mixedCase) {
      return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
    }

    // Если prev+word образует словарное слово, но склейка отклонена (например,
    // обе половины валидны), не даём fuzzy-правке портить правый фрагмент.
    if (
      allowTypos &&
      prevWord.length >= 2 &&
      lowerQuery.length >= 2 &&
      prevWord.length + lowerQuery.length >= 5 &&
      !isIgnored(prevWord, ignoredWordsSet) &&
      !isIgnored(lowerQuery, ignoredWordsSet) &&
      ((/^[а-яё]+$/.test(prevWord) && /^[а-яё]+$/.test(lowerQuery)) ||
        (/^[a-z]+$/.test(prevWord) && /^[a-z]+$/.test(lowerQuery)))
    ) {
      const rawJoinedNorm = normalizeWithFold(prevWord + lowerQuery, foldCfg);
      const rawJoinedIndices = lookupNormIndices(index, rawJoinedNorm);
      if (rawJoinedIndices && rawJoinedIndices.length > 0) {
        const rawJoinedWord = index.words[rawJoinedIndices[0]];
        if (!isIgnored(rawJoinedWord, ignoredWordsSet)) {
          if (canCache) {
            queryCache.set(cacheKey, { autocorrect: null, autocorrectReason: null });
          }
          return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
        }
      }
    }

    const aggressivenessFast = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const needsEnContextualFast =
      allowTypos &&
      aggressivenessFast !== 'soft' &&
      typeof canTriggerEnContextualAutocorrectFast === 'function' &&
      canTriggerEnContextualAutocorrectFast(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery);

    if (
      (!allowTypos && !allowLayout && yoMode !== 'force') ||
      (lowerQuery.length < minAutoLen && !needsEnContextualFast) ||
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
    const needsContextualPrepFast =
      allowTypos &&
      aggressivenessFast !== 'soft' &&
      Boolean(prevWord) &&
      !inUserFast &&
      (Boolean(getRuPrepositionalCaseCandidate(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery)) ||
        (typeof canTriggerRuMorphCaseAutocorrectFast === 'function' &&
          canTriggerRuMorphCaseAutocorrectFast(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery, context.ruMorph)));

    if (
      (inUserFast || knownFreqFast > T9_WEIGHTS.QUERY_FAST_SKIP_KNOWN_FREQ) &&
      !needsStrictYoFast &&
      !needsDoubleCapsFast &&
      !needsContextualTsyaFast &&
      !needsContextualPrepFast &&
      !needsEnContextualFast
    ) {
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
        minAutocorrectLength: needsEnContextualFast ? Math.min(minAutoLen, normQuery.length) : minAutoLen,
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
        prev3Word: opts.prev3Word,
        prevPunct: opts.prevPunct,
        isBOS: Boolean(opts.isBOS),
        sessionWords: opts.sessionWords,
        topicWords,
        isCommittedWord: true,
        bestPrefixWord,
        secondPrefixFreq,
        nowMs: opts.nowMs,
        disabledScorers: opts.disabledScorers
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

