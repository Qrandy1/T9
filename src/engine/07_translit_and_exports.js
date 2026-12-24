  const TRANSLIT_RU_VOWELS = new Set(['а', 'е', 'ё', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я']);
  const TRANSLIT_SOFT_CONSONANTS = new Set(['л', 'н', 'т', 'с', 'д', 'з', 'р', 'в', 'м', 'п', 'б', 'ш', 'ч', 'щ', 'к', 'ж']);
  const TRANSLIT_HARD_PREFIXES = ['под', 'об', 'от', 'в', 'с', 'раз', 'рас', 'из', 'ис', 'без', 'бес', 'пред', 'сверх', 'меж', 'двух', 'трех', 'трёх'];

  function decodeLatinTranslitBeam(rawLatin) {
    const lower = String(rawLatin || '').toLowerCase();
    if (!lower || lower.length > 32) return [];
    const len = lower.length;
    const BEAM_WIDTH = 24;
    const buckets = new Array(len + 1);
    for (let i = 0; i <= len; i += 1) buckets[i] = [];
    buckets[0].push({ text: '', penalty: 0, lastRu: '' });

    function addCandidate(targetIdx, st, outRu, stepPenalty) {
      if (targetIdx > len || stepPenalty >= 90) return;
      buckets[targetIdx].push({
        text: st.text + outRu,
        penalty: st.penalty + stepPenalty,
        lastRu: outRu.length > 0 ? outRu[outRu.length - 1] : st.lastRu
      });
    }

    for (let pos = 0; pos < len; pos += 1) {
      const rawStates = buckets[pos];
      if (rawStates.length === 0) continue;

      rawStates.sort((a, b) => a.penalty - b.penalty);
      const states = [];
      const seenText = new Set();
      for (let i = 0; i < rawStates.length && states.length < BEAM_WIDTH; i += 1) {
        if (!seenText.has(rawStates[i].text)) {
          seenText.add(rawStates[i].text);
          states.push(rawStates[i]);
        }
      }

      const ch = lower[pos];
      const next1 = pos + 1 < len ? lower[pos + 1] : '';
      const s2 = pos + 2 <= len ? lower.slice(pos, pos + 2) : '';
      const s3 = pos + 3 <= len ? lower.slice(pos, pos + 3) : '';
      const s4 = pos + 4 <= len ? lower.slice(pos, pos + 4) : '';

      for (let i = 0; i < states.length; i += 1) {
        const st = states[i];
        const prevRu = st.lastRu;
        const prevIsCons = Boolean(prevRu && !TRANSLIT_RU_VOWELS.has(prevRu) && prevRu !== 'ь' && prevRu !== 'ъ' && prevRu !== '-');
        const prevIsVowelOrStart = !prevRu || prevRu === '-' || TRANSLIT_RU_VOWELS.has(prevRu);

        if (s4 === 'shch') {
          addCandidate(pos + 4, st, 'щ', 0);
        }
        if (s3 === 'sch') {
          addCandidate(pos + 3, st, 'щ', 0);
          addCandidate(pos + 3, st, 'сч', 0.2);
        } else if (s3 === 'tch') {
          addCandidate(pos + 3, st, 'тч', 0);
          addCandidate(pos + 3, st, 'ч', 0.3);
        } else if (s3 === 'dzh') {
          addCandidate(pos + 3, st, 'дж', 0.05);
        }

        if (s2 === 'zh') addCandidate(pos + 2, st, 'ж', 0);
        else if (s2 === 'ch') addCandidate(pos + 2, st, 'ч', 0);
        else if (s2 === 'sh') addCandidate(pos + 2, st, 'ш', 0);
        else if (s2 === 'kh') addCandidate(pos + 2, st, 'х', 0);
        else if (s2 === 'ts') {
          addCandidate(pos + 2, st, 'ц', 0);
          addCandidate(pos + 2, st, 'тс', 0.35);
        } else if (s2 === 'tz') addCandidate(pos + 2, st, 'ц', 0.15);
        else if (s2 === 'cz') addCandidate(pos + 2, st, 'ц', 0.12);
        else if (s2 === 'ya') {
          addCandidate(pos + 2, st, 'я', 0);
          if (prevIsCons) addCandidate(pos + 2, st, 'ья', 0.18);
        } else if (s2 === 'ja') {
          addCandidate(pos + 2, st, 'я', 0.1);
          addCandidate(pos + 2, st, 'жа', 0.5);
          if (prevIsCons) addCandidate(pos + 2, st, 'ья', 0.22);
        } else if (s2 === 'yu') {
          addCandidate(pos + 2, st, 'ю', 0);
          if (prevIsCons) addCandidate(pos + 2, st, 'ью', 0.18);
        } else if (s2 === 'ju') {
          addCandidate(pos + 2, st, 'ю', 0.1);
          addCandidate(pos + 2, st, 'жу', 0.5);
          if (prevIsCons) addCandidate(pos + 2, st, 'ью', 0.22);
        } else if (s2 === 'yo') {
          addCandidate(pos + 2, st, 'ё', 0);
          if (prevIsCons) addCandidate(pos + 2, st, 'ьё', 0.18);
        } else if (s2 === 'jo') {
          addCandidate(pos + 2, st, 'ё', 0.1);
          addCandidate(pos + 2, st, 'жо', 0.5);
        } else if (s2 === 'ye') {
          addCandidate(pos + 2, st, 'е', 0);
          addCandidate(pos + 2, st, 'ье', 0.18);
        } else if (s2 === 'je') {
          addCandidate(pos + 2, st, 'е', 0.15);
          addCandidate(pos + 2, st, 'же', 0.4);
        } else if (s2 === 'ey') {
          addCandidate(pos + 2, st, 'ей', 0);
          addCandidate(pos + 2, st, 'эй', 0.4);
        } else if (s2 === 'iy') {
          addCandidate(pos + 2, st, 'ий', 0);
          addCandidate(pos + 2, st, 'ый', 0.25);
        } else if (s2 === 'yi') {
          addCandidate(pos + 2, st, 'ый', 0);
          addCandidate(pos + 2, st, 'ий', 0.2);
        } else if (s2 === 'yy') {
          addCandidate(pos + 2, st, 'ый', 0);
          addCandidate(pos + 2, st, 'ий', 0.3);
        } else if (s2 === 'ii') {
          addCandidate(pos + 2, st, 'ий', 0.1);
          addCandidate(pos + 2, st, 'ии', 0.1);
        } else if (s2 === 'ij') addCandidate(pos + 2, st, 'ий', 0.1);
        else if (s2 === 'yj') addCandidate(pos + 2, st, 'ый', 0.1);
        else if (s2 === 'ay') addCandidate(pos + 2, st, 'ай', 0);
        else if (s2 === 'oy') addCandidate(pos + 2, st, 'ой', 0);
        else if (s2 === 'uy') addCandidate(pos + 2, st, 'уй', 0);
        else if (s2 === 'ph') addCandidate(pos + 2, st, 'ф', 0.2);

        if (ch === 'a') addCandidate(pos + 1, st, 'а', 0);
        else if (ch === 'b') addCandidate(pos + 1, st, 'б', 0);
        else if (ch === 'v') addCandidate(pos + 1, st, 'в', 0);
        else if (ch === 'w') addCandidate(pos + 1, st, 'в', 0.15);
        else if (ch === 'g') addCandidate(pos + 1, st, 'г', 0);
        else if (ch === 'd') addCandidate(pos + 1, st, 'д', 0);
        else if (ch === 'e') {
          addCandidate(pos + 1, st, 'е', 0);
          addCandidate(pos + 1, st, 'э', prevIsVowelOrStart ? 0.22 : 0.5);
          addCandidate(pos + 1, st, 'ё', 0.35);
        } else if (ch === 'z') addCandidate(pos + 1, st, 'з', 0);
        else if (ch === 'i') {
          addCandidate(pos + 1, st, 'и', 0);
          if (TRANSLIT_RU_VOWELS.has(prevRu)) addCandidate(pos + 1, st, 'й', 0.3);
          addCandidate(pos + 1, st, 'ы', 0.45);
        } else if (ch === 'j') {
          addCandidate(pos + 1, st, 'й', 0.1);
          addCandidate(pos + 1, st, 'ж', 0.35);
          addCandidate(pos + 1, st, 'дж', 0.5);
          if (prevIsCons && next1 && 'aeiouy'.indexOf(next1) !== -1) {
            addCandidate(pos + 1, st, 'ь', 0.35);
          }
        } else if (ch === 'k') addCandidate(pos + 1, st, 'к', 0);
        else if (ch === 'l') addCandidate(pos + 1, st, 'л', 0);
        else if (ch === 'm') addCandidate(pos + 1, st, 'м', 0);
        else if (ch === 'n') addCandidate(pos + 1, st, 'н', 0);
        else if (ch === 'o') addCandidate(pos + 1, st, 'о', 0);
        else if (ch === 'p') addCandidate(pos + 1, st, 'п', 0);
        else if (ch === 'r') addCandidate(pos + 1, st, 'р', 0);
        else if (ch === 's') addCandidate(pos + 1, st, 'с', 0);
        else if (ch === 't') addCandidate(pos + 1, st, 'т', 0);
        else if (ch === 'u') {
          addCandidate(pos + 1, st, 'у', 0);
          if (prevRu === 'л' || prevRu === 'н' || prevRu === 'д' || prevRu === 'т') {
            addCandidate(pos + 1, st, 'ю', 0.42);
          }
        } else if (ch === 'f') addCandidate(pos + 1, st, 'ф', 0);
        else if (ch === 'h') addCandidate(pos + 1, st, 'х', 0);
        else if (ch === 'c') {
          addCandidate(pos + 1, st, 'ц', 0.05);
          addCandidate(pos + 1, st, 'к', 0.15);
          addCandidate(pos + 1, st, 'с', 0.25);
        } else if (ch === 'q') addCandidate(pos + 1, st, 'к', 0.3);
        else if (ch === 'x') {
          addCandidate(pos + 1, st, 'кс', 0.1);
          addCandidate(pos + 1, st, 'х', 0.2);
        } else if (ch === 'y') {
          addCandidate(pos + 1, st, 'ы', 0);
          if (TRANSLIT_RU_VOWELS.has(prevRu)) addCandidate(pos + 1, st, 'й', 0.15);
          if (!next1 || 'aeiouy'.indexOf(next1) !== -1) addCandidate(pos + 1, st, 'ь', 0.22);
          addCandidate(pos + 1, st, 'и', 0.35);
        } else if (ch === "'") {
          addCandidate(pos + 1, st, 'ь', 0);
          addCandidate(pos + 1, st, 'ъ', 0.15);
        } else if (ch === '"') {
          addCandidate(pos + 1, st, 'ъ', 0.1);
          addCandidate(pos + 1, st, 'ь', 0.2);
        } else if (ch === '-') {
          addCandidate(pos + 1, st, '-', 0);
        }
      }
    }

    const finalStates = buckets[len];
    finalStates.sort((a, b) => a.penalty - b.penalty);
    const out = [];
    const seen = new Set();
    for (let i = 0; i < finalStates.length && out.length < BEAM_WIDTH; i += 1) {
      if (!seen.has(finalStates[i].text)) {
        seen.add(finalStates[i].text);
        out.push({ text: finalStates[i].text, penalty: finalStates[i].penalty });
      }
    }
    return out;
  }

  function lookupRuTranslitCandidate(index, rawRuWord, penalty, opts, context, foldCfg) {
    if (!rawRuWord) return null;
    const yoMode = (opts && opts.yoMode) || 'force';
    const strictYoEnabled = yoMode === 'force' && (!opts || opts.autoYo !== false);
    const hyphenSupport = !opts || opts.hyphenSupport !== false;
    const ignoredWordsSet = context && context.ignoredWordsSet;
    const userDict = (context && context.userDict) || {};
    const norm = normalizeWithFold(rawRuWord, foldCfg);

    let bestWord = null;
    let bestFreq = 0;

    if (yoMode === 'off') {
      const exactIdx = findExactWordIndexByNorm(index, rawRuWord, norm);
      if (exactIdx !== -1 && getWordLangId(index, exactIdx) === 'ru') {
        const w = index.words[exactIdx];
        if ((hyphenSupport || w.indexOf('-') === -1) && !isIgnored(w, ignoredWordsSet)) {
          bestWord = w;
          bestFreq = index.freqs[exactIdx];
        }
      }
    } else {
      const idxs = lookupNormIndices(index, norm);
      if (idxs) {
        for (let i = 0; i < idxs.length; i += 1) {
          const idx = idxs[i];
          if (getWordLangId(index, idx) !== 'ru') continue;
          const w = index.words[idx];
          if (!hyphenSupport && w.indexOf('-') !== -1) continue;
          if (isIgnored(w, ignoredWordsSet)) continue;
          if (index.freqs[idx] > bestFreq) {
            bestFreq = index.freqs[idx];
            bestWord = w;
          }
        }
      }
      if (
        bestWord &&
        strictYoEnabled &&
        normalizeWithFold(bestWord, foldCfg) === bestWord &&
        !Object.prototype.hasOwnProperty.call(userDict, bestWord)
      ) {
        const yoVariant = index.strictYoMap.get(norm);
        if (yoVariant && !isIgnored(yoVariant, ignoredWordsSet)) {
          bestWord = yoVariant;
        }
      }
    }

    if (Object.prototype.hasOwnProperty.call(userDict, rawRuWord) && !isIgnored(rawRuWord, ignoredWordsSet)) {
      if (USER_DICT_BASE_WEIGHT > bestFreq) {
        bestFreq = USER_DICT_BASE_WEIGHT;
        bestWord = rawRuWord;
      }
    }

    if (
      (!opts || opts.protectSlang !== false) &&
      context &&
      ((context.slangWordsSet && context.slangWordsSet.has(rawRuWord)) ||
        (yoMode !== 'off' && context.slangWordsNormSet && context.slangWordsNormSet.has(norm)))
    ) {
      if (4000 > bestFreq && !isIgnored(rawRuWord, ignoredWordsSet)) {
        bestFreq = 4000;
        bestWord = rawRuWord;
      }
    }

    if (!bestWord || bestFreq <= 0) return null;
    return {
      word: bestWord,
      freq: bestFreq,
      score: Math.log10(bestFreq + 1) - penalty * 1.6,
      matchedDict: true
    };
  }

  function transliterateWordToRu(index, rawLatinWord, opts, ctx) {
    const context = ctx || {};
    const foldCfg = context.foldCfg || buildFoldConfig(context.registry);
    const trimmed = String(rawLatinWord || '').trim().toLowerCase();
    if (!trimmed || trimmed.length > 32 || !/^[a-z]+(?:[-'][a-z]+)*$/.test(trimmed)) {
      return null;
    }

    const fallbackToRules = Boolean(opts && opts.fallbackToRules);
    const beam = decodeLatinTranslitBeam(trimmed);
    if (beam.length === 0) return null;

    let bestMatch = null;
    const consider = (cand) => {
      if (!cand) return;
      if (!bestMatch || cand.score > bestMatch.score || (cand.score === bestMatch.score && cand.freq > bestMatch.freq)) {
        bestMatch = cand;
      }
    };

    for (let i = 0; i < beam.length; i += 1) {
      consider(lookupRuTranslitCandidate(index, beam[i].text, beam[i].penalty, opts, context, foldCfg));
    }

    // Восстановление опущенного мягкого/твёрдого знака ("bolshoe" -> "большое", "ochen" -> "очень", "semya" -> "семья")
    const probeCap = Math.min(beam.length, 6);
    for (let b = 0; b < probeCap; b += 1) {
      const txt = beam[b].text;
      const basePen = beam[b].penalty + 0.35;
      for (let p = 1; p <= txt.length; p += 1) {
        const prevCh = txt[p - 1];
        if (!TRANSLIT_SOFT_CONSONANTS.has(prevCh)) continue;
        const withSoft = txt.slice(0, p) + 'ь' + txt.slice(p);
        consider(lookupRuTranslitCandidate(index, withSoft, basePen, opts, context, foldCfg));
      }
      for (let h = 0; h < TRANSLIT_HARD_PREFIXES.length; h += 1) {
        const pref = TRANSLIT_HARD_PREFIXES[h];
        if (txt.length > pref.length && txt.startsWith(pref)) {
          const nextCh = txt[pref.length];
          if (nextCh === 'е' || nextCh === 'ё' || nextCh === 'ю' || nextCh === 'я') {
            const withHard = pref + 'ъ' + txt.slice(pref.length);
            consider(lookupRuTranslitCandidate(index, withHard, basePen, opts, context, foldCfg));
          }
        }
      }
    }

    if (bestMatch) {
      return { word: bestMatch.word, freq: bestMatch.freq, matchedDict: true };
    }

    // Для дефисных слов пробуем перевести части раздельно ("kak-nibud" -> "как-нибудь").
    if (trimmed.indexOf('-') !== -1 && (!opts || opts.hyphenSupport !== false)) {
      const segs = trimmed.split('-');
      if (segs.length >= 2 && segs.every((s) => s.length >= 1)) {
        const outSegs = [];
        let minFreq = Infinity;
        let allMatched = true;
        for (let s = 0; s < segs.length; s += 1) {
          const sub = transliterateWordToRu(index, segs[s], opts, context);
          if (!sub) {
            allMatched = false;
            break;
          }
          if (!sub.matchedDict) allMatched = false;
          if (sub.freq < minFreq) minFreq = sub.freq;
          outSegs.push(sub.word);
        }
        if (outSegs.length === segs.length && (allMatched || fallbackToRules)) {
          return {
            word: outSegs.join('-'),
            freq: Number.isFinite(minFreq) ? minFreq : 0,
            matchedDict: allMatched
          };
        }
      }
    }

    if (!fallbackToRules) {
      return null;
    }

    const topRu = beam[0].text;
    if (topRu.length >= 4 && index && index.activeLangSet && index.activeLangSet.has('ru')) {
      const topNorm = normalizeWithFold(topRu, foldCfg);
      const fuzzy = findFuzzyAndLayoutCandidates(
        index,
        topRu,
        topNorm,
        0,
        {
          rawWord: topRu,
          allowTypos: true,
          allowLayout: false,
          autoYo: !opts || opts.autoYo !== false,
          yoMode: (opts && opts.yoMode) || 'force',
          aggressiveness: 'soft',
          hyphenSupport: !opts || opts.hyphenSupport !== false,
          isCommittedWord: true
        },
        context
      );
      if (fuzzy && fuzzy.autocorrect && fuzzy.autocorrect.word && (fuzzy.autocorrect.freq || 0) >= 500) {
        return { word: fuzzy.autocorrect.word, freq: fuzzy.autocorrect.freq, matchedDict: true };
      }
    }

    return { word: topRu, freq: 0, matchedDict: false };
  }

  function applyTranslitCase(word, source) {
    if (!word || !source) return word || '';
    const letters = source.replace(/[^a-zA-Z]/g, '');
    if (letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
      return word.toUpperCase();
    }
    const first = letters.charAt(0);
    if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
      return word.charAt(0).toUpperCase() + word.slice(1);
    }
    return word;
  }

  function transliterateTextToRu(index, rawText, opts, ctx) {
    if (typeof rawText !== 'string' || !rawText || rawText.length > 4000) {
      return { transliteratedText: typeof rawText === 'string' ? rawText : '', changedCount: 0 };
    }
    const parts = rawText.split(/(\s+)/);
    let changedCount = 0;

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
      if (isIgnoredToken) continue;

      const mWord = chunk.match(/^([^a-zA-Zа-яА-ЯёЁ0-9]*)([a-zA-Zа-яА-ЯёЁ0-9'-]+)([^a-zA-Zа-яА-ЯёЁ0-9]*)$/);
      if (!mWord) continue;
      const lead = mWord[1];
      const core = mWord[2];
      const trail = mWord[3];
      if (!/^[a-zA-Z]+(?:[-'][a-zA-Z]+)*$/.test(core)) continue;

      const res = transliterateWordToRu(index, core, { ...(opts || {}), fallbackToRules: true }, ctx);
      if (res && res.word) {
        const cased = applyTranslitCase(res.word, core);
        if (cased !== core) {
          parts[i] = lead + cased + trail;
          changedCount += 1;
        }
      }
    }

    return { transliteratedText: parts.join(''), changedCount };
  }

  const exported = {
    T9_WEIGHTS,
    DEFAULT_LIMIT,
    MAX_LIMIT,
    SHORT_BUCKET_CAP,
    BOOST_FREQ_WEIGHT,
    USER_DICT_BASE_WEIGHT,
    USER_DICT_COUNT_WEIGHT,
    SYMSPELL_PREFIX_LEN,
    SYMSPELL_CHUNK_SIZE,
    DEFAULT_LRU_CAPACITY,
    buildFoldConfig,
    normalizeWithFold,
    isAllUppercaseToken,
    getKeyDistance,
    hashSliceSkip,
    ruPhoneticKey,
    lookupNormIndices,
    findPrefixRange,
    createDictionaryCollector,
    parseDictionaryText,
    buildSearchIndex,
    createQueryCache,
    clearQueryScratch,
    detectWordLangIdForUserEntry,
    computeWeightedDamerauLevenshtein,
    computePersonalAdjacentTieBonus,
    isKnownWord,
    getBaseFrequency,
    collectPrefixMatches,
    collectFuzzyPrefixMatches,
    findFuzzyAndLayoutCandidates,
    querySuggestions,
    queryAutocorrectOnly,
    getNextPhraseSuggestions,
    getShorthandSuggestions,
    findLayoutSwitchStart,
    transliterateWordToRu,
    transliterateTextToRu,
    getRuGrammarCaseMultiplier,
    getEnGrammarMultiplier,
    getEnContextualAutocorrectCandidate,
    tryRetroactivePrevWordFix,
    RU_POST_COMMA_NEXT,
    EN_POST_COMMA_NEXT,
    getPostCommaNextSuggestions,
    RU_CASE_NOM,
    RU_CASE_GEN,
    RU_CASE_DAT,
    RU_CASE_ACC,
    RU_CASE_INS,
    RU_CASE_PRE,
    RU_GENDER_M,
    RU_GENDER_F,
    RU_GENDER_N,
    RU_GENDER_ALL,
    RU_NUM_SG,
    RU_NUM_PL,
    RU_NUM_ALL,
    parseRuMorphBuffer,
    analyzeRuNominalWord,
    lookupRuVerb,
    inferRuTargetSlot,
    inflectRuToSlot,
    inflectRuAdjToSlot,
    scoreRuSlotAgreement,
    getRuMorphCaseAutocorrectCandidate,
    buildSemanticContextVector,
    computeSemanticCosSim,
    computeWordPairCosSimByRow,
    computeSemanticBoost,
    computePhraseSemanticBoost,
    findSemanticPrefixCandidates,
    findSemanticNextWordCandidates,
    NEURAL_TOKEN_PAD,
    NEURAL_TOKEN_UNK,
    NEURAL_TOKEN_BOS,
    NEURAL_TOKEN_COMMA,
    NEURAL_TOKEN_NUM,
    parseNeuralLmBuffer,
    clearNeuralContextCache,
    createNeuralSemanticScratchIso,
    lookupNeuralWordId,
    buildNeuralContextIds,
    computeNeuralContextQuery,
    scoreNeuralWordWithQuery,
    scoreNeuralCandidates,
    findNeuralPrefixCandidates,
    findNeuralNextWordCandidates,
    computeNeuralRerankMultipliers,
    createSemanticViewFromNeuralLm,
    classifySiteDomain,
    getDomainStyleProfile,
    computeDomainStyleLogitBias,
    applyDomainStyleBiasToLogits,
    computeNeuralGhostCompose,
    parseCorpusNgramsBuffer,
    lookupNgramWordId,
    forEachCorpusBigram,
    forEachCorpusTrigram,
    forEachCorpusVerbObject,
    lookupCorpusBigramMatch,
    lookupCorpusTrigramMatch,
    computeRecencyDecay,
    computeDismissalMultiplier,
    normalizeDisabledScorers,
    isScorerDisabled,
    runScorerPipeline,
    registerPipelineScorers,
    listRegisteredScorers,
    PREFIX_SCORERS,
    FUZZY_SCORERS
  };

  root.T9_ENGINE = exported;
  root.T9_WEIGHTS = T9_WEIGHTS;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
