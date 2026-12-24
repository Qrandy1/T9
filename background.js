// @generated from src/background/* — edit modules in src/background/ and run "node build.js assemble"
const T9_RESOURCE_FINGERPRINT = Object.freeze({"version":1,"digest":"1a8bd4c23fde879f27ff53e409345aa5cc49ad2a7dfe2d49059a7dda15f837da","files":{"data/bigrams.json":"fd0011f4ff2ecdcd66d8e81e2b6bd94c018b742714960d8c6fc44f3c87311a73","data/en_dict.txt.gz":"95745db24efd142dc4b0acd353a3139d74795906430459f2fbe2d22efb48c8b8","data/modern_dict.json":"5d761f39667fb486d5558d6b8849ca6c88743af06a195705b2a4312742b6bfbe","data/neural_lm.bin.gz":"9676595d9a7472f47659f127706686c0e7381390b15d2596c973ad0e99fdf068","data/ngrams.bin.gz":"0d5e4e041583b4230270d5d767479f98da9b971b58b40c37849930c2638d20a0","data/ru_dict.txt.gz":"05df75b0cabcdbfe640a62b7b581c73cd7567682e7ae6bdf7af3726b133835db","data/ru_morph.bin.gz":"70476095eff43722081ca56afc87279cc7f4b6c18a3684b5cddcc22049f561a5","data/slang_dict.json":"c7572369cc10daed2612cd92e6a8584d0a4b66c00442c5fed91ba46497ab3b87","data/starter_trigrams.json":"524b6d1ec161810b8dc34cc9916d72bdea4d65a658d96ccb222e59f1c385e9b9","engine.js":"cfb11ede84fc145ae85c674ca00bad9d326139a6708c6ead8d111a2adc934917","languages.js":"6d04807540f35449744a17ff8013e3f09db69e3ae32bdf52d31ab24f5768fb94"}});
(function initContextualPunctuation(root) {
  'use strict';

  // Stable identifiers only. Neither the sentence nor the displayed explanation is persisted.
  const ruleIds = Object.freeze(['intro', 'conjunction', 'subordinate', 'contrast',
    'enumeration', 'participle', 'adverbial', 'ellipsis', 'spaces', 'quotes', 'ranges', 'dash']);
  const suppressionLimit = 3;
  function ruleId(edit) {
    return edit.category === 'typography' ? edit.subtype : edit.category;
  }

  const WORD_RE = /[а-яё]+(?:-[а-яё]+)*/giu;
  const SUBORDINATORS = new Set([
    'что', 'чтобы', 'чтоб', 'как', 'когда', 'где', 'куда', 'откуда', 'почему', 'зачем',
    'поскольку', 'хотя', 'пока', 'если', 'раз', 'ведь', 'который', 'которая',
    'которое', 'которые', 'которого', 'которой', 'которому', 'которую',
    'которым', 'котором', 'которых', 'которыми'
  ]);
  const CONTRAST = new Set(['а', 'но', 'однако', 'зато']);
  const START_INTROS = [
    'к сожалению', 'к счастью', 'во-первых', 'во-вторых', 'в-третьих',
    'таким образом', 'другими словами', 'между прочим', 'кроме того',
    'более того', 'честно говоря', 'короче говоря', 'в общем', 'кстати',
    'по-моему', 'впрочем', 'безусловно'
  ];
  const MID_INTROS = [
    'к сожалению', 'к счастью', 'во-первых', 'во-вторых', 'в-третьих',
    'другими словами', 'между прочим', 'кроме того', 'более того',
    'честно говоря', 'короче говоря', 'кстати', 'по-моему'
  ];
  const AMBIGUOUS_INTROS = new Set(['значит', 'конечно', 'кажется', 'наверное', 'может быть']);
  const AMBIGUOUS_MID_INTROS = new Set(['по-моему']);
  const PRONOUNS = new Set([
    'я', 'ты', 'он', 'она', 'оно', 'мы', 'вы', 'они', 'это', 'всё', 'все',
    'кто', 'кто-то', 'кто-нибудь', 'никто', 'каждый'
  ]);
  const NON_PREDICATE = new Set(['это', 'ему', 'мне', 'тут', 'поэтому', 'почему', 'потом', 'или', 'что', 'чтобы', 'если', 'где', 'раз', 'пока']);
  const DIRECTIVES = new Set(['скажи', 'скажите', 'подскажи', 'подскажите', 'объясни', 'объясните', 'сделай', 'сделайте', 'покажи', 'покажите']);
  const NEED_SUBJECT = new Set(['в общем', 'таким образом', 'может быть']);
  const WAIT_FOR_RIGHT = new Set(['раз', 'пока', 'что', 'как']);
  const NO_COMMA_BEFORE_RELATIVE = new Set(['уже', 'это', 'вот', 'тут', 'там', 'каждый', 'первый']);
  const RELATIVE_PREPOSITIONS = new Set(['в', 'во', 'о', 'об', 'обо', 'на', 'с', 'со', 'к', 'ко']);
  const COPULA_FREE_PREDICATES = new Set([
    'прав', 'права', 'правы', 'готов', 'готова', 'готовы', 'устал', 'устала',
    'устали', 'дома', 'здесь', 'там', 'неправ', 'свободен', 'свободна'
  ]);
  const PARTICIPLE_END = /(?:ющий|ющая|ющее|ющие|ивший|ывший|вший|авший|явший|емый|имая|имое|имые|анный|янный|енный|ённый|енный|тый|тая|тое|тые)$/iu;
  const GERUND_END = /(?:вшись|ившись|ывшись|вши|ав|ив|ыв|аясь|яясь|ляя|дя|ря)$/iu;
  const GERUND_EXCLUSIONS = new Set([
    'сегодня', 'завтра', 'вчера', 'всегда', 'тогда', 'иногда', 'нельзя',
    'можно', 'нужно', 'куда', 'сюда', 'когда', 'прав', 'неправ'
  ]);

  function fold(value) {
    return String(value || '').toLocaleLowerCase('ru').replace(/ё/g, 'е');
  }

  function words(text) {
    const out = [];
    WORD_RE.lastIndex = 0;
    let m;
    while ((m = WORD_RE.exec(text))) {
      out.push({ text: m[0], lower: fold(m[0]), start: m.index, end: m.index + m[0].length });
    }
    return out;
  }

  function hasSentenceBoundary(text, from, to) {
    return /[.!?…;\n]/u.test(text.slice(from, to));
  }

  function safeText(text) {
    return !/(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|`[^`]*`|(?:^|\s)\/[\w/-]+)/iu.test(text);
  }

  // Технические и программные фрагменты не участвуют в типографике:
  // фигурные скобки, стрелки, сравнения, теги и типовые CLI-команды.
  function isCodeLikeText(text) {
    return /[{}`]|=>|===?|!==?|<\/?[a-z][^>]*>|\b(?:echo|printf|grep|sed|awk|curl|wget|npm|npx|node|python|git|docker|kubectl|chmod|sudo)\b/i.test(text);
  }

  function typographyFlags(options) {
    const opts = options || {};
    if (opts.typography === false) {
      return { spaces: false, quotes: false, ellipsis: false, dash: false, ranges: false };
    }
    const nested = opts.typography && typeof opts.typography === 'object' ? opts.typography : null;
    const read = (fullKey, shortKey) => {
      if (opts[fullKey] !== undefined) return opts[fullKey] !== false;
      if (nested && nested[shortKey] !== undefined) return nested[shortKey] !== false;
      return true;
    };
    return {
      spaces: read('typographySpaces', 'spaces'),
      quotes: read('typographyQuotes', 'quotes'),
      ellipsis: read('typographyEllipsis', 'ellipsis'),
      dash: read('typographyDash', 'dash'),
      ranges: read('typographyRanges', 'ranges')
    };
  }

  function rangesOverlap(aStart, aEnd, bStart, bEnd) {
    if (aStart === aEnd) return bStart <= aStart && aStart <= bEnd;
    if (bStart === bEnd) return aStart <= bStart && bStart <= aEnd;
    return aStart < bEnd && aEnd > bStart;
  }

  function pushTypographyEdit(edits, text, start, end, replacement, reason, subtype) {
    if (start < 0 || end < start || end > text.length) return false;
    const original = text.slice(start, end);
    if (original === replacement) return false;
    for (const existing of edits) {
      if (rangesOverlap(start, end, existing.start, existing.end)) return false;
    }
    edits.push({
      start,
      end,
      original,
      replacement,
      reason,
      action: 'apply',
      category: 'typography',
      subtype
    });
    return true;
  }

  function hasCalculatorContext(text) {
    return /\d[ \t]*[+*/=][ \t]*\d|[+*/=][ \t]*\d/.test(text);
  }

  function appendTypographyEdits(source, edits, options, flags) {
    if (!flags) return;
    const atBoundary = Boolean(options && options.atBoundary);

    // 1. Многоточие одним знаком (до правила пробелов, чтобы не спорить за точки).
    if (flags.ellipsis) {
      const re = /[ \t]*\.{3,}/g;
      let m;
      while ((m = re.exec(source)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        const next = source[end] || '';
        if (/\d/.test(next)) continue;
        const replacement = /[A-Za-zА-Яа-яЁё]/.test(next) ? '… ' : '…';
        pushTypographyEdit(edits, source, start, end, replacement, 'Многоточие одним знаком', 'ellipsis');
      }
    }

    // 2. Пробелы у знаков препинания: убираем пробел перед знаком и
    // нормализуем один пробел после него, если дальше идёт слово.
    if (flags.spaces) {
      const closeRe = /[ \t]+([,.;:!?…»)\]])([ \t]*)/g;
      let m;
      while ((m = closeRe.exec(source)) !== null) {
        const mark = m[1];
        const markIndex = m.index + m[0].indexOf(mark);
        if (mark === '.' && (source[markIndex - 1] === '.' || source[markIndex + 1] === '.')) continue;
        if (mark === '…' && source[markIndex + 1] === '.') continue;
        const start = m.index;
        const end = start + m[0].length;
        const after = source[end] || '';
        const replacement = mark + (/[\p{L}\p{N}]/u.test(after) || /[«("'\[“„]/u.test(after) ? ' ' : '');
        pushTypographyEdit(
          edits,
          source,
          start,
          end,
          replacement,
          mark === '…' ? 'Пробел перед многоточием' : 'Пробел перед знаком препинания',
          'spaces'
        );
      }
      const openRe = /([«(\[])[ \t]+/g;
      while ((m = openRe.exec(source)) !== null) {
        pushTypographyEdit(edits, source, m.index, m.index + m[0].length, m[1], 'Пробел после открывающей скобки или кавычки', 'spaces');
      }
    }

    // 3. Прямые кавычки вокруг словесного текста → «ёлочки».
    if (flags.quotes) {
      const re = /"([^"\n]{1,200})"/g;
      let m;
      while ((m = re.exec(source)) !== null) {
        const inner = m[1];
        if (!/[А-Яа-яЁё]/.test(inner)) continue;
        if (/[{}<>=/\\|;]/.test(inner)) continue;
        if (/^\s|\s$/.test(inner)) continue;
        const start = m.index;
        const end = start + m[0].length;
        const prev = start > 0 ? source[start - 1] : '';
        const next = source[end] || '';
        if (/[\p{L}\p{N}_]/u.test(prev) || /[\p{L}\p{N}_]/u.test(next)) continue;
        pushTypographyEdit(edits, source, start, end, `«${inner}»`, 'Кавычки-ёлочки', 'quotes');
      }
    }

    // 4. Диапазоны чисел: только с пробелами вокруг дефиса и вне арифметики.
    if (flags.ranges && !hasCalculatorContext(source)) {
      const re = /(?<![\p{L}\p{N}.,])(\d+)[ \t]+[-–—][ \t]+(\d+)(?![\p{N}])/gu;
      let m;
      while ((m = re.exec(source)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        const rest = source.slice(end);
        if (!atBoundary) {
          if (!/^[ \t]+\p{L}/u.test(rest)) continue;
        } else if (!(rest === '' || /^[ \t]*$/.test(rest) || /^[ \t]+\p{L}/u.test(rest))) {
          continue;
        }
        pushTypographyEdit(edits, source, start, end, `${m[1]}–${m[2]}`, 'Короткое тире в диапазоне', 'ranges');
      }
    }

    // 5. Тире: в начале реплики, между словами и одиночный дефис при вводе.
    if (flags.dash) {
      const startRe = /(^|\n)([ \t]*)-[ \t]+/g;
      let m;
      while ((m = startRe.exec(source)) !== null) {
        const start = m.index + m[1].length;
        const end = m.index + m[0].length;
        pushTypographyEdit(edits, source, start, end, '— ', 'Тире в начале реплики', 'dash');
      }
      if (atBoundary && /^[ \t]*-[ \t]*$/.test(source)) {
        const idx = source.indexOf('-');
        pushTypographyEdit(edits, source, idx, source.length, '—', 'Тире в начале реплики', 'dash');
      }
      const dashRe = /(?<=\p{L})[ \t]+[-–][ \t]+(?=\p{L})/gu;
      while ((m = dashRe.exec(source)) !== null) {
        pushTypographyEdit(edits, source, m.index, m.index + m[0].length, ' — ', 'Тире между словами', 'dash');
      }
    }
  }

  function isVerb(word, opts) {
    if (!word || NON_PREDICATE.has(word.lower)) return false;
    if (DIRECTIVES.has(word.lower)) return true;
    if (opts && typeof opts.isFiniteVerb === 'function') {
      try {
        const verdict = opts.isFiniteVerb(word.lower);
        if (typeof verdict === 'boolean') return verdict;
      } catch (_) {}
    }
    // Conservative fallback when morphology is not available in the content script.
    return word.lower.length >= 3 && /(?:ю|у|ешь|ишь|ет|ит|ут|ют|ат|ят|ем|им|ете|ите|лся|лась|лось|лись|л|ла|ло|ли|ся|сь)$/iu.test(word.lower);
  }

  function hasPredicate(list, from, to, opts) {
    for (let i = from; i < to; i += 1) {
      const w = list[i];
      if (NON_PREDICATE.has(w.lower)) continue;
      if (isVerb(w, opts)) return true;
    }
    return false;
  }

  function hasClausePredicate(list, from, to, opts) {
    if (hasPredicate(list, from, to, opts)) return true;
    for (let i = from; i < to - 1; i += 1) {
      if (PRONOUNS.has(list[i].lower) &&
          (COPULA_FREE_PREDICATES.has(list[i + 1].lower) ||
           /(?:ть|ться)$/iu.test(list[i + 1].lower))) return true;
    }
    return false;
  }

  function isNominal(word, opts) {
    if (!word || !opts || typeof opts.nominalReadings !== 'function') return false;
    try {
      const readings = opts.nominalReadings(word.text);
      return Array.isArray(readings) && readings.some((r) => r && r.pos === 'noun');
    } catch (_) {
      return false;
    }
  }

  function isGerund(word, opts) {
    if (!word || GERUND_EXCLUSIONS.has(word.lower)) return false;
    if (opts && typeof opts.isGerund === 'function') {
      try {
        return Boolean(opts.isGerund(word.text));
      } catch (_) {}
    }
    return GERUND_END.test(word.lower);
  }

  function addEdit(edits, text, start, end, replacement, reason, action, category) {
    if (start < 0 || end < start || end > text.length) return;
    const original = text.slice(start, end);
    if (original === replacement) return;
    edits.push({ start, end, original, replacement, reason, action: action || 'apply', category });
  }

  function addComma(edits, text, position, reason, category) {
    if (text[position] === ',') return;
    // Never insert immediately next to another punctuation mark.
    if (position > 0 && /[,;:!?…]/u.test(text[position - 1])) return;
    if (/,\s*$/u.test(text.slice(0, position))) return;
    addEdit(edits, text, position, position, ',', reason, 'apply', category);
  }

  function addCommaBeforeWord(edits, text, position, reason, category) {
    if (/,\s*$/u.test(text.slice(0, position))) return;
    let start = position;
    while (start > 0 && /[ \t]/u.test(text[start - 1])) start -= 1;
    if (start === position || start === 0 || /[.!?…;:—–]/u.test(text[start - 1])) {
      addComma(edits, text, position, reason, category);
      return;
    }
    addEdit(edits, text, start, position, ', ', reason, 'apply', category);
  }

  function analyze(text, options) {
    const opts = options || {};
    const source = String(text || '');
    if (opts.punctuationMode === 'off' || !source || !safeText(source)) return { edits: [], suggestions: [] };
    const list = words(source);
    const edits = [];
    const suggestions = [];
    const addHint = (position, phrase, reason, category) => {
      suggestions.push({ start: position, end: position, original: '', replacement: ',', reason, action: 'suggest', category, phrase });
    };

    // Fixed conditional «если что» is an adverbial formula: its comma follows
    // the whole phrase, never separates «если» from «что».
    if (list.length >= 2 && list[0].lower === 'если' && list[1].lower === 'что') {
      // «Если что случится» и «если что, звони» имеют одинаковое начало.
      if (list[2] && /^(?:звони|пиши|напиши|скажи|позвони|сообщи|заходи|спрашивай)(?:те)?$/u.test(list[2].lower) &&
          /^\s+$/u.test(source.slice(list[1].end, list[2].start))) {
        addComma(edits, source, list[1].end, 'Устойчивое сочетание «если что»', 'subordinate');
      }
    }

    // A. Unambiguous introductory phrases; the lexical span and clause boundary
    // are both checked, so a word embedded in another token is never matched.
    for (const phrase of [...START_INTROS, ...MID_INTROS, ...AMBIGUOUS_INTROS]) {
      const parts = phrase.split(' ');
      for (let i = 0; i + parts.length <= list.length; i += 1) {
        let matches = true;
        for (let j = 0; j < parts.length; j += 1) if (list[i + j].lower !== fold(parts[j])) matches = false;
        if (!matches) continue;
        const first = list[i];
        const last = list[i + parts.length - 1];
        const prefix = source.slice(0, first.start);
        const atClauseStart = !prefix.trim() || /[.!?…;:—–]\s*$/u.test(prefix);
        const endPos = last.end;
        const next = source.slice(endPos);
        const hasFollowing = /^\s+\p{L}/u.test(next);
        const right = list[i + parts.length];
        // Не отделять определение от существительного и сказуемое от дополнения.
        if (NEED_SUBJECT.has(phrase) && !(right && PRONOUNS.has(right.lower))) continue;
        if (!atClauseStart && phrase === 'кстати') continue;
        if (!atClauseStart && phrase === 'по-моему' && (!right || right.lower !== 'не')) {
          addHint(endPos, phrase, 'Возможное наречие образа действия', 'intro');
          continue;
        }
        const ambiguous = AMBIGUOUS_INTROS.has(fold(phrase));
        if (ambiguous) {
          const canResolveAtClauseStart = ['конечно', 'наверное', 'кажется', 'может быть'].includes(fold(phrase));
          if (atClauseStart && canResolveAtClauseStart &&
              (hasFollowing || opts.atBoundary && endPos === source.length)) {
            addComma(edits, source, endPos, `Вводное «${phrase}» в начале предложения`, 'intro');
          } else if (hasFollowing || opts.atBoundary && endPos === source.length) {
            addHint(endPos, phrase, `Вводное «${phrase}» неоднозначно`, 'intro');
          }
          continue;
        }
        if (atClauseStart && (hasFollowing || opts.atBoundary && endPos === source.length)) {
          addComma(edits, source, endPos, `Вводная конструкция «${phrase}» в начале предложения`, 'intro');
        } else if (!atClauseStart && MID_INTROS.includes(phrase) &&
            (hasFollowing || opts.atBoundary && endPos === source.length && !AMBIGUOUS_MID_INTROS.has(fold(phrase)))) {
          const before = list[i - 1];
          if (before && !hasSentenceBoundary(source, Math.max(0, before.start - 2), first.start)) {
            addCommaBeforeWord(edits, source, first.start, `Вводная конструкция «${phrase}»`, 'intro');
            addComma(edits, source, endPos, `Закрытие вводной конструкции «${phrase}»`, 'intro');
          }
        } else if (!atClauseStart && AMBIGUOUS_MID_INTROS.has(fold(phrase)) &&
            (opts.atBoundary && endPos === source.length || !hasFollowing && endPos === source.length)) {
          addHint(endPos, phrase, `Вводное «${phrase}» зависит от смысла`, 'intro');
        }
      }
    }

    // B. Subordinate clauses and contrast: only when both sides have a predicate,
    // or a recognized subordinate opening is followed by a main-clause subject.
    for (let i = 1; i < list.length - 1; i += 1) {
      const current = list[i];
      const next = list[i + 1];
      const next2 = list[i + 2];
      if (hasSentenceBoundary(source, list[i - 1].end, current.start)) continue;
      let leftStart = i - 1;
      while (leftStart > 0 && !hasSentenceBoundary(source, list[leftStart - 1].end, list[leftStart].start)) leftStart -= 1;
      if (!hasPredicate(list, leftStart, i, opts)) continue;
      const compound =
        current.lower === 'потому' && next.lower === 'что' ||
        current.lower === 'так' && next.lower === 'как' ||
        current.lower === 'так' && next.lower === 'что' ||
        current.lower === 'несмотря' && next.lower === 'на' ||
        ['вместо', 'для'].includes(current.lower) && next.lower === 'того' && next2 && next2.lower === 'чтобы';
      if (!compound) continue;
      if (current.lower === 'так' && list[i - 1] && ['все', 'всё'].includes(list[i - 1].lower)) continue;
      let compoundEndIndex = i + 1;
      if (current.lower === 'несмотря') {
        if (list[i + 2] && list[i + 2].lower === 'то') {
          compoundEndIndex = i + 2;
          if (list[i + 3] && ['что', 'чтобы'].includes(list[i + 3].lower)) compoundEndIndex = i + 3;
        }
      } else if (['вместо', 'для'].includes(current.lower)) {
        compoundEndIndex = i + 2;
      }
      const afterCompound = list[compoundEndIndex + 1];
      const compoundSpanEnd = afterCompound ? afterCompound.start : source.length;
      // Запятая уже стоит внутри составного союза («несмотря на то, что»,
      // «вместо того, чтобы»): повторный проход не должен добавлять вторую.
      if (/,/.test(source.slice(current.start, compoundSpanEnd))) continue;
      const afterIndex = ['вместо', 'для'].includes(current.lower) ? i + 3 : i + 2;
      const hasRightPredicate = hasClausePredicate(list, afterIndex, Math.min(list.length, afterIndex + 7), opts);
      if (hasRightPredicate || opts.atBoundary && afterIndex === list.length ||
          current.lower === 'несмотря' && afterIndex < list.length) {
        addCommaBeforeWord(edits, source, current.start, `Составной союз «${current.text}»`, 'conjunction');
      }
    }

    for (let i = 1; i < list.length; i += 1) {
      const current = list[i];
      const previous = list[i - 1];
      if (hasSentenceBoundary(source, previous.end, current.start)) continue;

      if (current.lower === 'как' && list[i + 1] && list[i + 1].lower === 'будто') {
        continue; // «как будто» is a particle, not a clause boundary.
      }
      if (
        current.lower === 'как' &&
        previous.lower === 'так' &&
        list[i - 2] && ['все', 'всё'].includes(list[i - 2].lower) &&
        list[i + 1]
      ) {
        addCommaBeforeWord(edits, source, current.start, 'Сравнительный оборот «так, как»', 'conjunction');
        continue;
      }

      if (SUBORDINATORS.has(current.lower)) {
        if (
          current.lower === 'что' && ['потому', 'то', 'так'].includes(previous.lower) ||
          current.lower === 'как' && previous.lower === 'так' ||
          current.lower === 'чтобы' && previous.lower === 'того' && list[i - 2] &&
            ['вместо', 'для'].includes(list[i - 2].lower) ||
          current.lower === 'что' && previous.lower === 'то' && list[i - 2] &&
            list[i - 2].lower === 'несмотря'
        ) continue;
        const leftStart = (() => {
          let k = i - 1;
          while (k > 0 && !hasSentenceBoundary(source, list[k - 1].end, list[k].start)) k -= 1;
          return k;
        })();
        const priorVerb = hasPredicate(list, leftStart, i, opts);
        const next = list[i + 1];
        let end = i + 1;
        while (end < list.length && end <= i + 6 &&
          !hasSentenceBoundary(source, list[end - 1].end, list[end].start)) end++;
        const subject = end > i + 1 && PRONOUNS.has(next.lower);
        // «Раз» после числительного и «пока» внутри составного сказуемого не открывают придаточное.
        if (current.lower === 'раз' && (!subject || !isVerb(previous, opts))) continue;
        if (current.lower === 'пока' && !subject &&
            !(next && /^(?:жд|жда|подожд|дожд)/u.test(previous.lower) && isVerb(next, opts))) continue;
        if (current.lower === 'что' && next && ['угодно', 'попало', 'придется'].includes(next.lower)) continue;
        const acronymSubject = current.lower === 'что' && opts.atBoundary &&
          /^\s+[A-Z]{2,}\d*$/u.test(source.slice(current.end));
        const followingVerb = acronymSubject || next && (hasClausePredicate(list, i + 1, end, opts) ||
          subject && opts.atBoundary && end === list.length && WAIT_FOR_RIGHT.has(current.lower));
        const clearHowClause = current.lower !== 'как' ||
          next && (PRONOUNS.has(next.lower) || /(?:ть|ться)$/iu.test(next.lower));
        const fixedComplement =
          current.lower === 'что' && ['есть', 'было', 'будет'].includes(previous.lower) ||
          current.lower.startsWith('котор') && ['уже', 'это', 'вот', 'тут', 'там'].includes(previous.lower);
        const fixedPurpose = current.lower === 'чтобы' && ['только', 'лишь'].includes(previous.lower);
        const hasBoundaryContext = opts.atBoundary && i === list.length - 1 &&
          !WAIT_FOR_RIGHT.has(current.lower);
        const thoughtClause = opts.atBoundary && current.lower === 'что' && end > i + 1 &&
          /^(?:думаю|думаем|полагаю|полагаем)$/u.test(previous.lower) &&
          /^(?:сегодня|завтра|вчера|скоро|уже|теперь)$/u.test(next.lower);
        const relativeForm = current.lower.startsWith('котор') &&
          !NO_COMMA_BEFORE_RELATIVE.has(previous.lower);
        const relativeAtBoundary = relativeForm &&
          opts.atBoundary && i === list.length - 1 &&
          !RELATIVE_PREPOSITIONS.has(previous.lower);
        const relativeWithRightContext = relativeForm && followingVerb;
        if (
            (priorVerb && clearHowClause && (followingVerb || thoughtClause || hasBoundaryContext) || relativeAtBoundary || relativeWithRightContext) &&
            !fixedComplement && !fixedPurpose && !(current.lower === 'что' && previous.lower === 'если')) {
          const commaPos = current.lower.startsWith('котор') && RELATIVE_PREPOSITIONS.has(previous.lower)
            ? previous.start
            : current.start;
          addCommaBeforeWord(edits, source, commaPos, `Придаточное начинается с «${current.text}»`, 'subordinate');
        }
      }

      if (CONTRAST.has(current.lower)) {
        const leftStart = (() => {
          let k = i - 1;
          while (k > 0 && !hasSentenceBoundary(source, list[k - 1].end, list[k].start)) k -= 1;
          return k;
        })();
        const rightEnd = Math.min(list.length, i + 7);
        if (hasPredicate(list, leftStart, i, opts) &&
            (hasClausePredicate(list, i + 1, rightEnd, opts) || opts.atBoundary && i === list.length - 1)) {
          addCommaBeforeWord(edits, source, current.start, `Противительный союз «${current.text}» между частями предложения`, 'contrast');
        }
      }
    }

    // C. Initial subordinate clause: place a comma before a clear main-clause
    // subject after a finite predicate. Ambiguous boundaries remain suggestions.
    if (list.length >= 3 && /^(если|когда|хотя|пока|раз|где|как)$/iu.test(list[0].lower)) {
      for (let i = 2; i < list.length - 1; i += 1) {
        if (hasSentenceBoundary(source, list[i - 1].end, list[i].start)) break;
        if (!PRONOUNS.has(list[i].lower)) continue;
        if (hasPredicate(list, 1, i, opts) && hasClausePredicate(list, i, Math.min(list.length, i + 6), opts)) {
          addCommaBeforeWord(edits, source, list[i].start, 'Граница придаточной и главной частей', 'subordinate');
          break;
        }
      }
    }

    // D. Unambiguous enumerations: three morphologically compatible nominals
    // governed by an immediately preceding verb. No list is inferred from
    // surface adjacency alone.
    if (opts && typeof opts.nominalReadings === 'function') {
      for (let i = 2; i + 2 < list.length; i += 1) {
        const verb = list[i - 1];
        const nouns = list.slice(i, i + 3);
        if (!isVerb(verb, opts) || !nouns.every((w) => isNominal(w, opts))) continue;
        if (hasSentenceBoundary(source, verb.end, nouns[0].start) ||
            nouns.some((w, j) => j > 0 && hasSentenceBoundary(source, nouns[j - 1].end, w.start))) continue;
        let compatible = false;
        try {
          compatible = typeof opts.nominalListCompatible === 'function' &&
            opts.nominalListCompatible(nouns.map((w) => w.text));
        } catch (_) {}
        if (!compatible) continue;
        addCommaBeforeWord(edits, source, nouns[1].start, 'Морфологически согласованное перечисление', 'enumeration');
        addCommaBeforeWord(edits, source, nouns[2].start, 'Морфологически согласованное перечисление', 'enumeration');
      }
    }

    // E. Participial and adverbial phrases. Require a clear dependent span and
    // a finite predicate outside it; isolated adjectives/gerunds are not edited.
    for (let i = 0; i < list.length - 1; i += 1) {
      const w = list[i];
      if (PARTICIPLE_END.test(w.lower) && list[i - 1] && !hasSentenceBoundary(source, list[i - 1].end, w.start)) {
        let end = i + 2;
        while (end < list.length && end <= i + 6 &&
          !hasSentenceBoundary(source, list[end - 1].end, list[end].start) &&
          !isVerb(list[end], opts)) end += 1;
        if (end < list.length && end > i + 1 && isVerb(list[end], opts)) {
          addCommaBeforeWord(edits, source, w.start, 'Причастный оборот после определяемого слова', 'participle');
          addCommaBeforeWord(edits, source, list[end].start, 'Граница причастного оборота', 'participle');
        }
      }
      if (w.lower.length >= 4 && isGerund(w, opts)) {
        if (i > 0 && list[i - 1].lower === 'не' && isVerb(list[i - 2], opts)) {
          addCommaBeforeWord(edits, source, list[i - 1].start, 'Устойчивый деепричастный оборот', 'adverbial');
        } else if (i > 0 && PRONOUNS.has(list[i - 1].lower) && i + 1 < list.length && isVerb(list[i + 1], opts)) {
          addCommaBeforeWord(edits, source, w.start, 'Деепричастный оборот в середине предложения', 'adverbial');
          addCommaBeforeWord(edits, source, list[i + 1].start, 'Граница деепричастного оборота', 'adverbial');
        } else if (i === 0 && i + 2 < list.length) {
          let subjectIdx = i + 1;
          while (subjectIdx < list.length && subjectIdx <= i + 4 &&
            !hasSentenceBoundary(source, list[subjectIdx - 1].end, list[subjectIdx].start) &&
            !PRONOUNS.has(list[subjectIdx].lower)) subjectIdx += 1;
          if (subjectIdx < list.length && PRONOUNS.has(list[subjectIdx].lower) &&
              hasClausePredicate(list, subjectIdx, Math.min(list.length, subjectIdx + 6), opts)) {
            addCommaBeforeWord(edits, source, list[subjectIdx].start, 'Деепричастный оборот перед основной частью', 'adverbial');
          }
        }
      }
    }

    // E. Greeting/vocative and clarifying constructions are inherently
    // ambiguous without prosody or discourse context: return hints only.
    const first = list[0];
    if (first && ['привет', 'здравствуйте', 'добрый', 'доброе'].includes(first.lower) && list[1]) {
      const afterGreeting = first.lower.startsWith('доб') && list[1] ? list[1] : first;
      if (!source.slice(afterGreeting.end).startsWith(',')) {
        addHint(afterGreeting.end, afterGreeting.text, 'Запятая после приветствия зависит от обращения и продолжения', 'greeting');
      }
    }
    if (list.length >= 2 && first && /^[А-ЯЁ]/u.test(first.text) &&
        !isVerb(first, opts) && PRONOUNS.has(fold(list[1].lower))) {
      addHint(first.end, first.text, 'Имя может быть обращением или подлежащим', 'vocative');
    }
    if (/(?:завтра|сегодня|в москве|на улице)\s+(?:в десять|на т\p{L}*|напротив)(?=\s|$)/iu.test(source)) {
      const m = source.match(/(?:в десять|на т\p{L}*|напротив)/iu);
      if (m && m.index !== undefined) addHint(m.index, m[0], 'Уточнение может обособляться по смыслу', 'clarification');
    }
    if (list.length >= 2 && /[?]$/u.test(source.trim())) {
      // Existing question punctuation is not altered; incomplete question
      // intonation is offered as a non-applied suggestion at the end.
    } else if (list.length >= 2 && /^(?:ты|вы|кто|что|где|когда|почему|зачем)(?=\s|$)/iu.test(source.trim())) {
      addHint(source.length, source.trim(), 'Вопросительная интонация не определяется надёжно по тексту', 'question');
    }

    const extended = !opts.punctuationMode || opts.punctuationMode === 'extended';
    if (extended && !isCodeLikeText(source)) {
      appendTypographyEdits(source, edits, opts, typographyFlags(opts));
    }

    edits.sort((a, b) => a.start - b.start || a.end - b.end);
    const unique = [];
    let last = -1;
    for (const edit of edits) {
      if (opts.punctuationMode === 'careful' && !['intro', 'contrast'].includes(edit.category)) continue;
      if (opts.skipRule && opts.skipRule(ruleId(edit))) continue;
      if (edit.start === last) continue;
      unique.push(edit);
      last = edit.start;
    }
    return { edits: unique, suggestions: extended ? suggestions : [] };
  }

  function apply(text, options) {
    const result = analyze(text, options);
    let value = String(text || '');
    for (let i = result.edits.length - 1; i >= 0; i -= 1) {
      const edit = result.edits[i];
      value = value.slice(0, edit.start) + edit.replacement + value.slice(edit.end);
    }
    return { text: value, edits: result.edits, suggestions: result.suggestions };
  }

  function findAtBoundary(prefix, options) {
    const source = String(prefix || '');
    const result = analyze(source, Object.assign({}, options, { atBoundary: true }));
    const closingIntro = result.edits.find((item) =>
      item.category === 'intro' && item.reason.startsWith('Закрытие вводной конструкции')
    );
    if (closingIntro) {
      const openingIntro = result.edits.filter((item) =>
        item.category === 'intro' && !item.reason.startsWith('Закрытие вводной конструкции') &&
        item.start < closingIntro.start
      ).pop();
      if (openingIntro) {
        const introReplacement = openingIntro.replacement +
          source.slice(openingIntro.end, closingIntro.start) + closingIntro.replacement;
        const replacement = introReplacement + source.slice(closingIntro.end);
        return {
          components: [openingIntro, closingIntro],
          start: openingIntro.start,
          end: source.length,
          replaceLen: source.length - openingIntro.start,
          replacement,
          originalSlice: source.slice(openingIntro.start),
          displayFrom: source.slice(openingIntro.end, closingIntro.start),
          displayTo: introReplacement,
          reason: openingIntro.reason,
          action: 'apply',
          category: 'intro'
        };
      }
    }
    // Типографика применяется ко всему уже набранному префиксу: при нажатии
    // пробела можно исправить и знак перед последним словом, и несколько знаков сразу.
    const typographyEdits = result.edits.filter((item) => item.category === 'typography');
    if (typographyEdits.length > 0) {
      const relevant = result.edits
        .slice()
        .sort((a, b) => a.start - b.start || a.end - b.end);
      let firstStart = source.length;
      for (const item of relevant) firstStart = Math.min(firstStart, item.start);
      let value = source.slice(firstStart);
      for (let i = relevant.length - 1; i >= 0; i -= 1) {
        const item = relevant[i];
        const relStart = item.start - firstStart;
        const relEnd = item.end - firstStart;
        if (relStart < 0 || relEnd < relStart || relEnd > value.length) continue;
        value = value.slice(0, relStart) + item.replacement + value.slice(relEnd);
      }
      const primary = typographyEdits[typographyEdits.length - 1];
      return {
        components: relevant,
        start: firstStart,
        end: source.length,
        replaceLen: source.length - firstStart,
        replacement: value,
        originalSlice: source.slice(firstStart),
        displayFrom: source.slice(firstStart),
        displayTo: value,
        reason: primary.reason,
        action: 'apply',
        category: 'typography',
        subtype: primary.subtype
      };
    }
    const edit = result.edits.find((item) => item.end === source.length || item.start === source.length);
    if (edit) {
      return {
        start: edit.start,
        end: edit.end,
        replaceLen: source.length - edit.start,
        replacement: source.slice(edit.start, edit.start) + edit.replacement,
        originalSlice: source.slice(edit.start),
        displayFrom: source.slice(edit.start),
        displayTo: edit.replacement,
        reason: edit.reason,
        action: edit.action,
        category: edit.category
      };
    }
    const hint = result.suggestions.find((item) => item.end === source.length);
    if (hint) return Object.assign({}, hint, { replaceLen: 0 });
    // A comma before the last token is still applicable at the user's current
    // word boundary (e.g. «думаю что завтра »).
    const prior = result.edits.filter((item) => item.start < source.length).pop();
    if (prior && !hasSentenceBoundary(source, prior.end, source.length)) {
      return {
        start: prior.start,
        end: source.length,
        replaceLen: source.length - prior.start,
        replacement: prior.replacement + source.slice(prior.end),
        originalSlice: source.slice(prior.start),
        displayFrom: source.slice(prior.start),
        displayTo: source.slice(prior.start, prior.end) + prior.replacement,
        reason: prior.reason,
        action: prior.action,
        category: prior.category
      };
    }
    return null;
  }

  root.T9_PUNCTUATION_RULES = { analyze, apply, findAtBoundary, ruleId, ruleIds, suppressionLimit };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.T9_PUNCTUATION_RULES;
})(typeof globalThis !== 'undefined' ? globalThis : this);
'use strict';

if (typeof globalThis.T9_LANGUAGE_REGISTRY === 'undefined' && typeof importScripts === 'function') {
  importScripts('languages.js');
}
if (typeof globalThis.T9_SETTINGS === 'undefined' && typeof importScripts === 'function') {
  importScripts('settings.js');
}
if (typeof globalThis.T9_ENGINE === 'undefined' && typeof importScripts === 'function') {
  importScripts('engine.js');
}

const REGISTRY = globalThis.T9_LANGUAGE_REGISTRY;
const SETTINGS_MOD = globalThis.T9_SETTINGS;
const ENGINE = globalThis.T9_ENGINE;
const T9_WEIGHTS = ENGINE.T9_WEIGHTS;
const COMBINED_PATTERNS = REGISTRY.buildCombinedPatterns(REGISTRY.languages);
const FOLD_CFG = ENGINE.buildFoldConfig(REGISTRY);

const DEFAULT_LIMIT = ENGINE.DEFAULT_LIMIT;
const MAX_LIMIT = ENGINE.MAX_LIMIT;
const MAX_BIGRAMS = 2000;
const MAX_TRIGRAMS = 1500;
const MAX_UNKNOWN_CACHE = 500;
const MAX_AUTOCORRECT_LOG = 50;
const MAX_SUPPRESSED_AUTOCORRECTS = 300;
const MAX_SUGGESTION_DISMISSALS = 300;
const MAX_TYPING_STATS_DAYS = 30;
const MAX_TYPO_PAIRS = 100;
const MAX_SPEED_SAMPLES = 30;
const USAGE_METRICS_VERSION = 2;
const USAGE_AUTOCORRECT_TYPES = ['typo', 'layout', 'lookback', 'split/merge', 'ru-morph', 'snippet', 'punctuation'];
const USAGE_AUTOCORRECT_TYPE_SET = new Set(USAGE_AUTOCORRECT_TYPES);
const USAGE_CORE_AUTOCORRECT_TYPES = ['typo', 'layout', 'lookback', 'split/merge', 'ru-morph'];
const USAGE_CORE_AUTOCORRECT_TYPE_SET = new Set(USAGE_CORE_AUTOCORRECT_TYPES);
const VIEW_TYPES = ['inline', 'chip', 'popup'];
const VIEW_EVENTS = ['shown', 'accepted', 'closed', 'continued'];
const USAGE_SUGGESTION_SOURCES = ['neural', 'ngram', 'morph', 'userDict', 'session'];
const USAGE_SUGGESTION_SOURCE_SET = new Set(USAGE_SUGGESTION_SOURCES);
const USAGE_LATENCY_BOUNDS_MS = [0.5, 1, 2, 4, 8, 16, 32, 64, 128];
const USAGE_LATENCY_BUCKET_COUNT = USAGE_LATENCY_BOUNDS_MS.length + 1;
const USAGE_LATENCY_STAGES = ['ready', 'engine', 'client', 'render'];
const USAGE_LATENCY_STAGE_SET = new Set(USAGE_LATENCY_STAGES);
const USAGE_LATENCY_MSG_TYPES = ['T9_QUERY', 'T9_NEXT_WORD', 'T9_AUTOCORRECT'];
const USAGE_LATENCY_MSG_TYPE_SET = new Set(USAGE_LATENCY_MSG_TYPES);
const MAX_RECENT_AC_METRIC_IDS = 120;
const MAX_LEARNING_ACTION_LEDGER = 200;
const MAX_UNDONE_ACTION_IDS = 300;
const FULL_RESET_USER_KEYS = [
  'userDict',
  'ignoredWords',
  'suppressedAutocorrects',
  'userBoosts',
  'userBoostTimestamps',
  'userBigrams',
  'userTrigrams',
  'unknownCounts',
  'userSnippets',
  'autocorrectLog',
  'punctuationUndoCounts',
  'suggestionDismissals',
  'typingStats',
  'usageMetrics'
];
const SYMSPELL_CHUNK_SIZE = 2500;
const INDEX_CACHE_DB_NAME = 't9-index-cache';
const INDEX_CACHE_STORE_NAME = 'snapshots';
const INDEX_CACHE_DB_VERSION = 1;
const INDEX_SNAPSHOT_SCHEMA = 'v100-2';
// Embedded by build.js (build/check and the independent package gate validate
// actual bytes). No resource hashing or migration of personal storage on startup.
// A missing/malformed identity disables persistent cache reads/writes; normal
// packaged-resource loading still works. A legacy static key is never read.
const resourceFingerprint = (() => {
  const value = typeof T9_RESOURCE_FINGERPRINT === 'undefined' ? null : T9_RESOURCE_FINGERPRINT;
  const isSha = sha => typeof sha === 'string' && /^[0-9a-f]{64}$/.test(sha);
  if (!value || value.version !== 1 || !isSha(value.digest) || !value.files) return null;
  const required = ['data/bigrams.json', 'data/en_dict.txt.gz', 'data/modern_dict.json',
    'data/neural_lm.bin.gz', 'data/ngrams.bin.gz', 'data/ru_dict.txt.gz',
    'data/ru_morph.bin.gz', 'data/slang_dict.json', 'data/starter_trigrams.json', 'engine.js', 'languages.js'];
  if (Object.keys(value.files).length !== required.length || !required.every(rel =>
    Object.prototype.hasOwnProperty.call(value.files, rel) && isSha(value.files[rel]))) return null;
  return Object.freeze({ digest: value.digest, files: Object.freeze({ ...value.files }) });
})();

function resourceSha(relPath) {
  return resourceFingerprint && Object.prototype.hasOwnProperty.call(resourceFingerprint.files, relPath)
    ? resourceFingerprint.files[relPath] : null;
}

function resourceCacheKey(schemaPrefix, relPath) {
  const sha = resourceSha(relPath);
  return sha ? `${schemaPrefix}:sha256:${sha}` : null;
}

function indexResourceCacheKey(activeLangs) {
  const overlay = resourceSha(MODERN_DICT_PATH);
  const registry = resourceSha('languages.js');
  const implementation = resourceSha('engine.js');
  if (!overlay || !registry || !implementation || !activeLangs.length || activeLangs.some(lang => !resourceSha(lang.dictPath))) return null;
  return `${INDEX_SNAPSHOT_SCHEMA}:sha256:${overlay}:${registry}:${implementation}:${activeLangs.map(lang =>
    `${lang.id}=${lang.dictPath}@${resourceSha(lang.dictPath)}`).join('|')}`;
}

const MODERN_DICT_PATH = 'data/modern_dict.json';
const SLANG_DICT_PATH = 'data/slang_dict.json';
const STARTER_TRIGRAMS_PATH = 'data/starter_trigrams.json';
const NGRAMS_PATH = 'data/ngrams.bin.gz';
const NGRAMS_CACHE_KEY = resourceCacheKey('ngrams:v200-1', NGRAMS_PATH);
const NGRAMS_CACHE_SCHEMA = 'ngrams-v200-1';
const RU_MORPH_PATH = 'data/ru_morph.bin.gz';
const RU_MORPH_CACHE_KEY = resourceCacheKey('ru-morph:v104-1', RU_MORPH_PATH);
const RU_MORPH_CACHE_SCHEMA = 'ru-morph-v104-1';
const NEURAL_LM_PATH = 'data/neural_lm.bin.gz';
const NEURAL_LM_CACHE_KEY = resourceCacheKey('neural-lm:v200-1', NEURAL_LM_PATH);
const NEURAL_LM_CACHE_SCHEMA = 'neural-lm-v200-1';

const PURE_LEARNABLE_RE = COMBINED_PATTERNS.learnableWordRe;
const ALNUM_LEARNABLE_RE = new RegExp(
  `^[${COMBINED_PATTERNS.lowerClass}0-9]+(?:${COMBINED_PATTERNS.hasApostrophe ? "[-']" : '-'}[${COMBINED_PATTERNS.lowerClass}0-9]+)*$`
);

const DEFAULT_SETTINGS = SETTINGS_MOD.DEFAULT_SETTINGS;

let bgSettings = SETTINGS_MOD.mergeSettings({});
let activeLanguageIds = bgSettings.enabledLanguages.slice();
let indexGeneration = 0;
let indexPromise = null;
let indexPromiseLangKey = '';
let searchIndex = null;
let activeBuildingIndex = null;
const queryCache = ENGINE.createQueryCache(1500);

function invalidateQueryCache() {
  queryCache.clear();
}

function invalidateQueryCacheForWord(rawWord) {
  if (!rawWord) return;
  const w = String(rawWord).trim().toLowerCase();
  if (!w) return;
  const n = normalizeForSearch(w);
  const c1 = w[0];
  const c2 = n[0];
  const q1 = `q|${c1}`;
  const a1 = `a|${c1}`;
  const q2 = c2 && c2 !== c1 ? `q|${c2}` : '';
  const a2 = c2 && c2 !== c1 ? `a|${c2}` : '';
  if (typeof queryCache.deleteWhere === 'function') {
    queryCache.deleteWhere(
      (key) =>
        key.startsWith(q1) ||
        key.startsWith(a1) ||
        (q2 && (key.startsWith(q2) || key.startsWith(a2)))
    );
  } else {
    queryCache.clear();
  }
}

function invalidateQueryCacheForPair(rawPrev, rawNext) {
  const prev = rawPrev ? String(rawPrev).trim().toLowerCase() : '';
  const next = rawNext ? String(rawNext).trim().toLowerCase() : '';
  const prevNorm = prev ? normalizeForSearch(prev) : '';
  const prevNeedle = prev ? `|${prev}|` : '';
  const prevNormNeedle = prevNorm && prevNorm !== prev ? `|${prevNorm}|` : '';
  const nextQPrefix = next ? `q|${next}|` : '';
  const nextAPrefix = next ? `a|${next}|` : '';
  if (!prevNeedle && !nextQPrefix) return;

  if (typeof queryCache.deleteWhere === 'function') {
    queryCache.deleteWhere(
      (key) =>
        (prevNeedle && key.indexOf(prevNeedle) !== -1) ||
        (prevNormNeedle && key.indexOf(prevNormNeedle) !== -1) ||
        (nextQPrefix && (key.startsWith(nextQPrefix) || key.startsWith(nextAPrefix)))
    );
  } else {
    queryCache.clear();
  }
}

function debugLog(...args) {
  if (bgSettings.debug) {
    console.info('[T9:bg]', ...args);
  }
}
function debugError(...args) {
  if (bgSettings.debug) {
    console.error('[T9:bg]', ...args);
  }
}

// Персональное состояние пользователя (синхронизируется с chrome.storage.local).
let userDataReadyPromise = null;
let userDict = Object.create(null); // { [word]: { word, count, source, addedAt } }
let userDictEntries = []; // [{ word, norm, langId, count, addedAt }]
let userDictByFirstChar = new Map(); // norm[0] -> Array<entry>
let ignoredWords = Object.create(null); // { [word]: { word, addedAt } }
let ignoredWordsSet = new Set();
let suppressedAutocorrects = Object.create(null); // key: `${orig}\t${replOrStar}` -> { original, replaced, undoCount, suppressed, source, updatedAt }
let suppressedAutocorrectWords = new Set();
let suppressedAutocorrectPairs = new Set();
let suggestionDismissals = Object.create(null); // key: `${prefixNorm}\t${wordLower}` -> { prefix, word, count, updatedAt }
let dismissalsByPrefix = new Map(); // prefixNorm -> Map<wordLower, { count, updatedAt }>
let userBoosts = Object.create(null); // { [word]: number }
let userBoostTimestamps = Object.create(null); // { [word]: number }
let userBoostsByFirstChar = new Map(); // norm[0] -> Array<{ word, norm, boost, langId, updatedAt }>
let unknownCounts = Object.create(null); // { [word]: number }
let flatBigrams = new Map(); // key: `${prev}\t${next}` -> { prev, next, count, updatedAt }
let bigramsByPrev = new Map(); // key: prev -> Array<{ prev, next, count, updatedAt }>
let flatTrigrams = new Map(); // key: `${prev2}\t${prev1}\t${next}` -> { prev2, prev1, next, count, updatedAt }
let trigramsByPair = new Map(); // key: `${prev2}\t${prev1}` -> Array<{ prev2, prev1, next, count, updatedAt }>
let starterBigramsByPrev = new Map(); // key: prev -> Array<string>
let starterBigramsByNorm = new Map(); // key: normPrev -> Array<string>
let starterTrigramsByPair = new Map(); // key: `${prev2}\t${prev1}` -> Array<string>
let starterTrigramsByNorm = new Map(); // key: `${normPrev2}\t${normPrev1}` -> Array<string>
let starterBigramsPromise = null;
let corpusNgrams = null; // Бинарная языковая модель T9NG v2 (Int32Array + Uint8Array)
let corpusNgramsPromise = null;
let corpusNgramsBytes = 0;
let corpusNgramsFromCache = false;
let corpusNgramsLoadMs = 0;
let semanticEmbeddings = null; // Унифицированный тематический слой поверх neuralLm (без дублирования матриц)
let ruMorph = null;
let ruMorphPromise = null;
let ruMorphBytes = 0;
let ruMorphFromCache = false;
let neuralLm = null;
let neuralLmPromise = null;
let neuralLmBytes = 0;
let neuralLmFromCache = false;
let neuralLmLoadMs = 0;
let slangWordsSet = new Set();
let slangWordsNormSet = new Set();
let slangDictPromise = null;
let autocorrectLog = []; // Кольцевой буфер последних MAX_AUTOCORRECT_LOG автозамен.
let typingStats = createEmptyTypingStats();
let usageMetrics = createEmptyUsageMetrics();
let recentAutocorrectMetricMap = new Map(); // RAM-only dedup: logId -> { type, undone, lateEdited }
let personalKeyDiscounts = null; // { [typedChar]: { [expectedChar]: discount } } | null
let personalKeyVersion = 0;
let personalKeyPairsCount = 0;
let personalKeySignature = '';
let personalKeyActiveList = [];
let engineLatencySumMs = 0;
let engineLatencyCount = 0;
let e2eLatencySumMs = 0;
let e2eLatencyCount = 0;

let saveBoostsTimer = null;
let saveBigramsTimer = null;
let saveTrigramsTimer = null;
let saveUnknownTimer = null;
let saveDismissalsTimer = null;
let saveTypingStatsTimer = null;
let pendingSelfTypingStatsWrites = 0;
let saveUsageMetricsTimer = null;
let pendingSelfUsageMetricsWrites = 0;

let storageResetEpoch = 0;
const pendingStorageWrites = new Set();
const pendingIdbWrites = new Set();
const learningActionLedger = new Map(); // actionId -> { rolledBack, mutations }
const undoneActionIds = new Set();
const cancelledActionIds = new Set();
const incognitoIgnoredByScope = new Map(); // scopeKey -> Set<word> (RAM-only)
const incognitoSuppressedWordsByScope = new Map(); // scopeKey -> Set<orig> (RAM-only)
const incognitoSuppressedPairsByScope = new Map(); // scopeKey -> Set<orig\trepl> (RAM-only)
let activeIncognitoOverrides = null;

function cancelAllPendingPersistTimers() {
  if (saveBoostsTimer) {
    clearTimeout(saveBoostsTimer);
    saveBoostsTimer = null;
  }
  if (saveBigramsTimer) {
    clearTimeout(saveBigramsTimer);
    saveBigramsTimer = null;
  }
  if (saveTrigramsTimer) {
    clearTimeout(saveTrigramsTimer);
    saveTrigramsTimer = null;
  }
  if (saveUnknownTimer) {
    clearTimeout(saveUnknownTimer);
    saveUnknownTimer = null;
  }
  if (saveDismissalsTimer) {
    clearTimeout(saveDismissalsTimer);
    saveDismissalsTimer = null;
  }
  if (saveTypingStatsTimer) {
    clearTimeout(saveTypingStatsTimer);
    saveTypingStatsTimer = null;
  }
  if (saveUsageMetricsTimer) {
    clearTimeout(saveUsageMetricsTimer);
    saveUsageMetricsTimer = null;
  }
}

function trackIdbWritePromise(promise) {
  if (!promise || typeof promise.then !== 'function') return promise;
  pendingIdbWrites.add(promise);
  const cleanup = () => pendingIdbWrites.delete(promise);
  promise.then(cleanup, cleanup);
  return promise;
}

function storageLocalSetAsync(patch, expectedEpoch) {
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) {
    return Promise.resolve({ skipped: true });
  }
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local || typeof chrome.storage.local.set !== 'function') {
    return Promise.resolve();
  }
  const p = new Promise((resolve, reject) => {
    let settled = false;
    const ok = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err || 'Storage write failed')));
    };
    try {
      const ret = chrome.storage.local.set(patch, () => {
        const lastErr = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError;
        if (lastErr) fail(lastErr.message || lastErr);
        else ok();
      });
      if (ret && typeof ret.then === 'function') {
        ret.then(ok, fail);
      }
    } catch (err) {
      fail(err);
    }
  });
  pendingStorageWrites.add(p);
  const cleanup = () => pendingStorageWrites.delete(p);
  p.then(cleanup, cleanup);
  return p;
}

function storageLocalClearAsync() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local || typeof chrome.storage.local.clear !== 'function') {
    return Promise.resolve();
  }
  const p = new Promise((resolve, reject) => {
    let settled = false;
    const ok = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err || 'Storage clear failed')));
    };
    try {
      const ret = chrome.storage.local.clear(() => {
        const lastErr = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError;
        if (lastErr) fail(lastErr.message || lastErr);
        else ok();
      });
      if (ret && typeof ret.then === 'function') {
        ret.then(ok, fail);
      }
    } catch (err) {
      fail(err);
    }
  });
  pendingStorageWrites.add(p);
  const cleanup = () => pendingStorageWrites.delete(p);
  p.then(cleanup, cleanup);
  return p;
}

function getIncognitoScopeKey(sender) {
  if (sender && sender.tab && Number.isInteger(sender.tab.id) && sender.tab.id >= 0) {
    return `tab:${sender.tab.id}`;
  }
  // An unscoped private message cannot be tied to a tab-close event.
  // Never keep a session-wide fallback containing user words.
  return null;
}

function clearIncognitoScope(scopeKey) {
  if (!scopeKey) return;
  incognitoIgnoredByScope.get(scopeKey)?.clear();
  incognitoSuppressedWordsByScope.get(scopeKey)?.clear();
  incognitoSuppressedPairsByScope.get(scopeKey)?.clear();
  incognitoIgnoredByScope.delete(scopeKey);
  incognitoSuppressedWordsByScope.delete(scopeKey);
  incognitoSuppressedPairsByScope.delete(scopeKey);
}

function addIncognitoIgnoredWord(sender, rawWord) {
  const word = String(rawWord || '').trim().toLowerCase();
  if (!word || /\s/.test(word)) {
    return { added: false, reason: 'invalid' };
  }
  const scopeKey = getIncognitoScopeKey(sender);
  if (!scopeKey) return { added: false, reason: 'incognito_scope_unavailable', persisted: false };
  let set = incognitoIgnoredByScope.get(scopeKey);
  if (!set) {
    set = new Set();
    incognitoIgnoredByScope.set(scopeKey, set);
  }
  const existed = set.has(word);
  set.add(word);
  return { added: true, alreadyExisted: existed, temporary: true, persisted: false, scope: 'incognito', word };
}

function addIncognitoSuppressedAutocorrect(sender, rawOriginal, rawReplaced, mode) {
  const orig = String(rawOriginal || '').trim().toLowerCase();
  const repl = String(rawReplaced || '').trim().toLowerCase();
  if (!orig) return null;
  const scopeKey = getIncognitoScopeKey(sender);
  if (!scopeKey) return null;
  const usePair = mode === 'pair' && repl && repl !== '*' && repl !== orig;
  if (usePair) {
    let pairs = incognitoSuppressedPairsByScope.get(scopeKey);
    if (!pairs) {
      pairs = new Set();
      incognitoSuppressedPairsByScope.set(scopeKey, pairs);
    }
    const key = `${orig}\t${repl}`;
    pairs.add(key);
    return { key, temporary: true, persisted: false, scope: 'incognito' };
  }
  let words = incognitoSuppressedWordsByScope.get(scopeKey);
  if (!words) {
    words = new Set();
    incognitoSuppressedWordsByScope.set(scopeKey, words);
  }
  words.add(orig);
  return { key: `${orig}\t*`, temporary: true, persisted: false, scope: 'incognito' };
}

function getIncognitoOverrides(sender) {
  if (!isIncognitoSender(sender)) return null;
  const scopeKey = getIncognitoScopeKey(sender);
  const ignoredSet = incognitoIgnoredByScope.get(scopeKey) || null;
  const suppressedWordsSet = incognitoSuppressedWordsByScope.get(scopeKey) || null;
  const suppressedPairsSet = incognitoSuppressedPairsByScope.get(scopeKey) || null;
  // An empty override set is still a private request, not the normal context.
  return { ignoredSet, suppressedWordsSet, suppressedPairsSet };
}

function getEffectiveIgnoredWordsSet(overrides) {
  const ov = overrides !== undefined ? overrides : activeIncognitoOverrides;
  if (!ov || !ov.ignoredSet || ov.ignoredSet.size === 0) return ignoredWordsSet;
  const merged = new Set(ignoredWordsSet);
  for (const w of ov.ignoredSet) merged.add(w);
  return merged;
}

// Query-context state (including negative lexical lookups) is potentially
// personal even if it is derived from static dictionaries. Do not retain it in
// the normal model/index. Shared immutable language resources remain intact.
function clearAllQueryContextCaches() {
  invalidateQueryCache();
  ENGINE.clearQueryScratch();
  searchIndex?._ruNormIdxCache?.clear();
  ruMorph?._analysisCache?.clear();
  ruMorph?._slotCache?.clear();
  ruMorph?._semRowCache?.clear();
  semanticEmbeddings?._rowCache?.clear();
  if (semanticEmbeddings) {
    semanticEmbeddings._domainProfiles = null;
    semanticEmbeddings._ruIso = null;
    semanticEmbeddings._enIso = null;
  }
  if (neuralLm) {
    // Query-dependent lazy readiness (including negative prefix lookups) is
    // reset together with the other query-context caches.
    neuralLm.ruByPrefix1 = null;
    neuralLm.ruByPrefix2 = null;
    neuralLm.enByPrefix1 = null;
    neuralLm.enByPrefix2 = null;
    ENGINE.clearNeuralContextCache(neuralLm);
    for (const array of Object.values(neuralLm.scratch || {})) array.fill(0);
  }
}

function runWithIncognitoOverrides(sender, index, fn) {
  // Resolve sets at execution time, after all asynchronous readiness work. A
  // tab closed during ensureReady() must not keep an old set alive.
  const overrides = getIncognitoOverrides(sender);
  if (!overrides && bgStoreOriginalWords) return fn();
  const prev = activeIncognitoOverrides;
  const restore = [];
  function replace(object, key, value) {
    if (!object) return;
    const hadKey = Object.prototype.hasOwnProperty.call(object, key);
    const old = object[key];
    restore.push(() => {
      if (hadKey) object[key] = old;
      else delete object[key];
    });
    object[key] = value;
  }
  let scratch = null;
  activeIncognitoOverrides = overrides;
  try {
    // All callers perform synchronous ranking/transliteration inside this
    // callback. No await can expose the swapped objects to another request.
    // Private/no-store requests have no shared query or neural KV/context-cache hits.
    replace(neuralLm, 'ctxCache', null);
    replace(neuralLm, 'kvCache', null);
    // Prefix buckets (positive and negative) are lazily created by queries;
    // keep them in a per-request map and restore ordinary maps untouched.
    for (const key of ['ruByPrefix1', 'ruByPrefix2', 'enByPrefix1', 'enByPrefix2']) {
      replace(neuralLm, key, null);
    }
    if (semanticEmbeddings) {
      const scratchRuIso = semanticEmbeddings._ruIso
        ? ENGINE.createNeuralSemanticScratchIso(semanticEmbeddings._ruIso)
        : null;
      const scratchEnIso = semanticEmbeddings._enIso
        ? ENGINE.createNeuralSemanticScratchIso(semanticEmbeddings._enIso)
        : null;
      replace(semanticEmbeddings, '_ruIso', scratchRuIso);
      replace(semanticEmbeddings, '_enIso', scratchEnIso);
    }
    if (neuralLm && neuralLm.scratch) {
      // Separate work arrays also prevent residual activation data in normal RAM.
      scratch = Object.fromEntries(Object.entries(neuralLm.scratch).map(
        ([key, array]) => [key, new array.constructor(array.length)]
      ));
      replace(neuralLm, 'scratch', scratch);
    }
    for (const key of ['_analysisCache', '_slotCache', '_semRowCache']) {
      replace(ruMorph, key, new Map());
    }
    replace(ruMorph, '_semRowCacheEmb', null);
    replace(semanticEmbeddings, '_rowCache', new Map());
    replace(semanticEmbeddings, '_domainProfiles', null);
    replace(index, '_ruNormIdxCache', new Map());
    if (searchIndex !== index) replace(searchIndex, '_ruNormIdxCache', new Map());
    return fn();
  } finally {
    if (scratch) for (const array of Object.values(scratch)) array.fill(0);
    ENGINE.clearQueryScratch();
    for (let i = restore.length - 1; i >= 0; i -= 1) restore[i]();
    activeIncognitoOverrides = prev;
  }
}

function rebuildIgnoredWordsCache() {
  const nextSet = new Set();
  const keys = Object.keys(ignoredWords);
  for (let i = 0; i < keys.length; i += 1) {
    const entry = ignoredWords[keys[i]];
    const w = entry && typeof entry.word === 'string' ? entry.word.trim().toLowerCase() : keys[i].trim().toLowerCase();
    if (w) nextSet.add(w);
  }
  ignoredWordsSet = nextSet;
}

function isIgnoredWord(word) {
  if (!word) return false;
  const low = String(word).trim().toLowerCase();
  if (!low) return false;
  if (ignoredWordsSet.size > 0 && ignoredWordsSet.has(low)) return true;
  if (activeIncognitoOverrides && activeIncognitoOverrides.ignoredSet && activeIncognitoOverrides.ignoredSet.has(low)) {
    return true;
  }
  return false;
}

function isLearnableWord(word, allowDigits) {
  if (!word) return false;
  if (!bgSettings.hyphenSupport && word.indexOf('-') !== -1) return false;
  if (allowDigits) return ALNUM_LEARNABLE_RE.test(word);
  return PURE_LEARNABLE_RE.test(word);
}

function getEngineContext(nowMs, overrides) {
  const ov = overrides !== undefined ? overrides : activeIncognitoOverrides;
  let effectiveIgnored = ignoredWordsSet;
  let effectiveSupWords = suppressedAutocorrectWords;
  let effectiveSupPairs = suppressedAutocorrectPairs;
  let effectiveCache = bgStoreOriginalWords ? queryCache : null;

  if (ov) {
    if (ov.ignoredSet && ov.ignoredSet.size > 0) {
      effectiveIgnored = new Set(ignoredWordsSet);
      for (const w of ov.ignoredSet) effectiveIgnored.add(w);
    }
    if (ov.suppressedWordsSet && ov.suppressedWordsSet.size > 0) {
      effectiveSupWords = new Set(suppressedAutocorrectWords);
      for (const w of ov.suppressedWordsSet) effectiveSupWords.add(w);
    }
    if (ov.suppressedPairsSet && ov.suppressedPairsSet.size > 0) {
      effectiveSupPairs = new Set(suppressedAutocorrectPairs);
      for (const p of ov.suppressedPairsSet) effectiveSupPairs.add(p);
    }
    effectiveCache = null;
  }

  return {
    registry: REGISTRY,
    foldCfg: FOLD_CFG,
    settings: bgSettings,
    userDict,
    userDictEntries,
    userDictByFirstChar,
    ignoredWordsSet: effectiveIgnored,
    slangWordsSet,
    slangWordsNormSet,
    suppressedAutocorrectWords: effectiveSupWords,
    suppressedAutocorrectPairs: effectiveSupPairs,
    dismissalsByPrefix,
    userBoosts,
    userBoostTimestamps,
    userBoostsByFirstChar,
    bigramsByPrev,
    trigramsByPair,
    starterBigramsByPrev,
    starterBigramsByNorm,
    starterTrigramsByPair,
    starterTrigramsByNorm,
    corpusNgrams,
    personalKeyDiscounts,
    personalKeyVersion,
    semanticEmbeddings,
    ruMorph,
    neuralLm,
    queryCache: effectiveCache,
    nowMs: Number.isFinite(nowMs) ? nowMs : undefined
  };
}

function normalizeForSearch(str) {
  return ENGINE.normalizeWithFold(str, FOLD_CFG);
}

function parseDictionaryText(text, pattern, wordMap, langId, wordLangMap, options) {
  return ENGINE.parseDictionaryText(text, pattern, wordMap, langId, wordLangMap, options);
}

function buildSearchIndex(wordMap, activeLangs, wordLangMap, options = {}) {
  return ENGINE.buildSearchIndex(wordMap, activeLangs, wordLangMap, FOLD_CFG, options);
}

function detectWordLangIdForUserEntry(word) {
  return ENGINE.detectWordLangIdForUserEntry(word, REGISTRY, FOLD_CFG);
}

function rebuildUserDictCache() {
  const list = [];
  const byFirst = new Map();
  const keys = Object.keys(userDict);
  for (let i = 0; i < keys.length; i += 1) {
    const entry = userDict[keys[i]];
    if (!entry || typeof entry.word !== 'string') continue;
    const norm = normalizeForSearch(entry.word);
    const rec = {
      word: entry.word,
      norm,
      langId: detectWordLangIdForUserEntry(entry.word),
      count: Number(entry.count) || 1,
      source: entry.source || 'manual',
      addedAt: Number(entry.addedAt) || 0
    };
    list.push(rec);
    const first = norm[0];
    if (first) {
      let bucket = byFirst.get(first);
      if (!bucket) {
        bucket = [];
        byFirst.set(first, bucket);
      }
      bucket.push(rec);
    }
  }
  userDictEntries = list;
  userDictByFirstChar = byFirst;
}

function rebuildUserBoostsCache() {
  const byFirst = new Map();
  const keys = Object.keys(userBoosts);
  for (let i = 0; i < keys.length; i += 1) {
    const word = keys[i];
    const boost = Number(userBoosts[word]) || 0;
    if (boost <= 0) continue;
    const norm = normalizeForSearch(word);
    const first = norm[0];
    if (!first) continue;
    let bucket = byFirst.get(first);
    if (!bucket) {
      bucket = [];
      byFirst.set(first, bucket);
    }
    bucket.push({
      word,
      norm,
      boost,
      langId: detectWordLangIdForUserEntry(word),
      updatedAt: Number(userBoostTimestamps[word]) || 0
    });
  }
  userBoostsByFirstChar = byFirst;
}

function updateUserBoostCacheEntry(word, nextBoost, updatedAt) {
  const norm = normalizeForSearch(word);
  const first = norm[0];
  if (!first) return;
  let bucket = userBoostsByFirstChar.get(first);
  if (!nextBoost || nextBoost <= 0) {
    if (!bucket) return;
    for (let i = 0; i < bucket.length; i += 1) {
      if (bucket[i].word === word) {
        bucket.splice(i, 1);
        break;
      }
    }
    if (bucket.length === 0) userBoostsByFirstChar.delete(first);
    return;
  }
  if (!bucket) {
    bucket = [];
    userBoostsByFirstChar.set(first, bucket);
  }
  for (let i = 0; i < bucket.length; i += 1) {
    if (bucket[i].word === word) {
      bucket[i].boost = nextBoost;
      bucket[i].updatedAt = updatedAt;
      return;
    }
  }
  bucket.push({
    word,
    norm,
    boost: nextBoost,
    langId: detectWordLangIdForUserEntry(word),
    updatedAt
  });
}

function rebuildBigramCache(rawList) {
  flatBigrams = new Map();
  bigramsByPrev = new Map();

  if (!Array.isArray(rawList)) return;

  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!Array.isArray(item) || item.length < 3) continue;
    const prev = String(item[0] || '').toLowerCase();
    const next = String(item[1] || '').toLowerCase();
    const count = Number(item[2]) || 1;
    const updatedAt = Number(item[3]) || 0;
    if (!prev || !next || count <= 0) continue;

    const record = { prev, next, count, updatedAt };
    flatBigrams.set(`${prev}\t${next}`, record);
    let bucket = bigramsByPrev.get(prev);
    if (!bucket) {
      bucket = [];
      bigramsByPrev.set(prev, bucket);
    }
    bucket.push(record);
  }

  for (const bucket of bigramsByPrev.values()) {
    bucket.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
  }
}

function rebuildTrigramCache(rawList) {
  flatTrigrams = new Map();
  trigramsByPair = new Map();

  if (!Array.isArray(rawList)) return;

  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!Array.isArray(item) || item.length < 4) continue;
    const prev2 = String(item[0] || '').toLowerCase();
    const prev1 = String(item[1] || '').toLowerCase();
    const next = String(item[2] || '').toLowerCase();
    const count = Number(item[3]) || 1;
    const updatedAt = Number(item[4]) || 0;
    if (!prev2 || !prev1 || !next || count <= 0) continue;

    const record = { prev2, prev1, next, count, updatedAt };
    flatTrigrams.set(`${prev2}\t${prev1}\t${next}`, record);
    const pairKey = `${prev2}\t${prev1}`;
    let bucket = trigramsByPair.get(pairKey);
    if (!bucket) {
      bucket = [];
      trigramsByPair.set(pairKey, bucket);
    }
    bucket.push(record);
  }

  for (const bucket of trigramsByPair.values()) {
    bucket.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
  }
}

function normalizeAutocorrectLogList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const clean = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const original = String(item.original || '').trim();
    const replaced = String(item.replaced || '').trim();
    if (!original || !replaced) continue;
    clean.push({
      id: item.id ? String(item.id) : `ac-${Number(item.timestamp) || Date.now()}-${i}`,
      original,
      replaced,
      prevWord: item.prevWord ? String(item.prevWord) : '',
      undoneByBackspace: Boolean(item.undoneByBackspace),
      lateEdited: item.lateEdited === true,
      timestamp: Number(item.timestamp) || Date.now()
    });
  }
  if (clean.length > MAX_AUTOCORRECT_LOG) {
    return clean.slice(clean.length - MAX_AUTOCORRECT_LOG);
  }
  return clean;
}
function createEmptyTypingStats() {
  return {
    version: 1,
    totalCorrections: 0,
    totalSuggestionsAccepted: 0,
    totalCharsSaved: 0,
    totalUndos: 0,
    daily: Object.create(null),
    typoPairs: Object.create(null),
    keyMisses: Object.create(null),
    speedWindow: []
  };
}

function getLocalDateKey(ts) {
  const d = new Date(Number(ts) || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeTypingStats(raw) {
  const empty = createEmptyTypingStats();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  empty.totalCorrections = Math.max(0, Number(raw.totalCorrections) || 0);
  empty.totalSuggestionsAccepted = Math.max(0, Number(raw.totalSuggestionsAccepted) || 0);
  empty.totalCharsSaved = Math.max(0, Number(raw.totalCharsSaved) || 0);
  empty.totalUndos = Math.max(0, Number(raw.totalUndos) || 0);

  if (raw.daily && typeof raw.daily === 'object' && !Array.isArray(raw.daily)) {
    const keys = Object.keys(raw.daily).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
    const start = Math.max(0, keys.length - MAX_TYPING_STATS_DAYS);
    for (let i = start; i < keys.length; i += 1) {
      const k = keys[i];
      const item = raw.daily[k];
      if (!item || typeof item !== 'object') continue;
      empty.daily[k] = {
        ...(item.speed ? { speed: cleanSpeed(item.speed) } : {}),
        corrections: Math.max(0, Number(item.corrections) || 0),
        suggestions: Math.max(0, Number(item.suggestions) || 0),
        charsSaved: Math.max(0, Number(item.charsSaved) || 0)
      };
    }
  }

  if (raw.typoPairs && typeof raw.typoPairs === 'object' && !Array.isArray(raw.typoPairs)) {
    const entries = [];
    for (const key of Object.keys(raw.typoPairs)) {
      const item = raw.typoPairs[key];
      if (!item || typeof item !== 'object') continue;
      const original = String(item.original || '').trim().toLowerCase();
      const replaced = String(item.replaced || '').trim().toLowerCase();
      const count = Math.max(0, Number(item.count) || 0);
      if (!original || !replaced || count <= 0) continue;
      entries.push({
        key: `${original}\t${replaced}`,
        original,
        replaced,
        count,
        lastAt: Number(item.lastAt) || 0
      });
    }
    entries.sort((a, b) => b.count - a.count || b.lastAt - a.lastAt);
    for (let i = 0; i < entries.length && i < MAX_TYPO_PAIRS; i += 1) {
      const e = entries[i];
      empty.typoPairs[e.key] = {
        original: e.original,
        replaced: e.replaced,
        count: e.count,
        lastAt: e.lastAt
      };
    }
  }

  if (raw.keyMisses && typeof raw.keyMisses === 'object' && !Array.isArray(raw.keyMisses)) {
    for (const ch of Object.keys(raw.keyMisses)) {
      const item = raw.keyMisses[ch];
      if (!item || typeof item !== 'object' || ch.length !== 1) continue;
      const wrong = Object.create(null);
      if (item.wrong && typeof item.wrong === 'object') {
        for (const wKey of Object.keys(item.wrong)) {
          const wCnt = Math.max(0, Number(item.wrong[wKey]) || 0);
          if (wCnt > 0) wrong[wKey] = wCnt;
        }
      }
      const count = Math.max(0, Number(item.count) || 0);
      if (count > 0) {
        empty.keyMisses[ch] = { count, wrong };
      }
    }
  }

  if (Array.isArray(raw.speedWindow)) {
    const clean = [];
    for (let i = 0; i < raw.speedWindow.length; i += 1) {
      const s = raw.speedWindow[i];
      if (!s || typeof s !== 'object') continue;
      const chars = Number(s.chars);
      const durationMs = Number(s.durationMs);
      if (Number.isFinite(chars) && chars >= 5 && Number.isFinite(durationMs) && durationMs >= 500) {
        clean.push({ chars, durationMs, at: Number(s.at) || 0 });
      }
    }
    empty.speedWindow = clean.slice(-MAX_SPEED_SAMPLES);
  }

  return empty;
}

function serializeTypingStats() {
  const dailyOut = {};
  for (const k of Object.keys(typingStats.daily)) {
    dailyOut[k] = { ...typingStats.daily[k] };
  }
  const typoPairsOut = {};
  for (const k of Object.keys(typingStats.typoPairs)) {
    typoPairsOut[k] = { ...typingStats.typoPairs[k] };
  }
  const keyMissesOut = {};
  for (const k of Object.keys(typingStats.keyMisses)) {
    keyMissesOut[k] = {
      count: typingStats.keyMisses[k].count,
      wrong: { ...typingStats.keyMisses[k].wrong }
    };
  }
  return {
    version: 1,
    totalCorrections: typingStats.totalCorrections,
    totalSuggestionsAccepted: typingStats.totalSuggestionsAccepted,
    totalCharsSaved: typingStats.totalCharsSaved,
    totalUndos: typingStats.totalUndos,
    daily: dailyOut,
    typoPairs: typoPairsOut,
    keyMisses: keyMissesOut,
    speedWindow: typingStats.speedWindow.slice()
  };
}

function writeTypingStatsToStorage(expectedEpoch) {
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return Promise.resolve({ skipped: true });
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();
  pendingSelfTypingStatsWrites += 1;
  let decremented = false;
  const done = () => {
    if (!decremented) {
      decremented = true;
      pendingSelfTypingStatsWrites = Math.max(0, pendingSelfTypingStatsWrites - 1);
    }
  };
  return storageLocalSetAsync({ typingStats: serializeTypingStats() }, expectedEpoch).then(
    (res) => {
      done();
      return res;
    },
    (err) => {
      done();
      throw err;
    }
  );
}

function persistTypingStatsImmediate() {
  if (saveTypingStatsTimer) {
    clearTimeout(saveTypingStatsTimer);
    saveTypingStatsTimer = null;
  }
  return writeTypingStatsToStorage(storageResetEpoch);
}

function schedulePersistTypingStats() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveTypingStatsTimer) clearTimeout(saveTypingStatsTimer);
  const epoch = storageResetEpoch;
  saveTypingStatsTimer = setTimeout(() => {
    saveTypingStatsTimer = null;
    if (epoch !== storageResetEpoch) return;
    writeTypingStatsToStorage(epoch).catch(() => {});
  }, 1200);
}

function ensureDailyStatsBucket(dayKey) {
  if (!typingStats.daily[dayKey]) {
    typingStats.daily[dayKey] = { corrections: 0, suggestions: 0, charsSaved: 0 };
  }
  const keys = Object.keys(typingStats.daily).sort();
  while (keys.length > MAX_TYPING_STATS_DAYS) {
    const oldest = keys.shift();
    if (oldest) delete typingStats.daily[oldest];
  }
  return typingStats.daily[dayKey];
}

const HEATMAP_VALID_KEYS = new Set(
  'йцукенгшщзхъфывапролджэячсмитьбюёqwertyuiopasdfghjklzxcvbnm'.split('')
);
const PERSONAL_KEY_MIN_COUNT = 3;
const PERSONAL_KEY_MIN_SHARE = 0.25;
const PERSONAL_KEY_MAX_DISCOUNT = 0.16;
const PERSONAL_OMIT_MIN_COUNT = 3;
const PERSONAL_OMIT_MAX_DISCOUNT = 0.14;
const RU_HEATMAP_KEY_RE = /^[а-яё]$/;
const EN_HEATMAP_KEY_RE = /^[a-z]$/;

function computePersonalKeyDiscount(pairCount, subTotal) {
  if (pairCount < PERSONAL_KEY_MIN_COUNT || subTotal <= 0 || pairCount / subTotal < PERSONAL_KEY_MIN_SHARE) {
    return 0;
  }
  const tier = Math.floor(Math.log2(pairCount / PERSONAL_KEY_MIN_COUNT));
  const raw = 0.08 + Math.min(2, Math.max(0, tier)) * 0.04;
  return Math.min(PERSONAL_KEY_MAX_DISCOUNT, Math.round(raw * 100) / 100);
}

function computePersonalOmitDiscount(omitCount, totalCount) {
  if (omitCount < PERSONAL_OMIT_MIN_COUNT || totalCount <= 0 || omitCount / totalCount < PERSONAL_KEY_MIN_SHARE) {
    return 0;
  }
  const tier = Math.floor(Math.log2(omitCount / PERSONAL_OMIT_MIN_COUNT));
  const raw = 0.06 + Math.min(2, Math.max(0, tier)) * 0.04;
  return Math.min(PERSONAL_OMIT_MAX_DISCOUNT, Math.round(raw * 100) / 100);
}

function rebuildPersonalKeyDiscounts(opts) {
  const map = Object.create(null);
  const sigParts = [];
  const activeList = [];
  let activePairs = 0;

  const expKeys = Object.keys(typingStats.keyMisses).sort();
  for (let i = 0; i < expKeys.length; i += 1) {
    const exp = expKeys[i];
    const item = typingStats.keyMisses[exp];
    if (!item || !item.wrong || item.count <= 0) continue;

    const expIsRu = RU_HEATMAP_KEY_RE.test(exp);
    const expIsEn = !expIsRu && EN_HEATMAP_KEY_RE.test(exp);
    if (!expIsRu && !expIsEn) continue;

    let subTotal = 0;
    const wrongKeys = Object.keys(item.wrong).sort();
    for (let j = 0; j < wrongKeys.length; j += 1) {
      const typ = wrongKeys[j];
      const cnt = Number(item.wrong[typ]) || 0;
      if (cnt <= 0 || typ === exp) continue;
      if (expIsRu ? RU_HEATMAP_KEY_RE.test(typ) : EN_HEATMAP_KEY_RE.test(typ)) {
        subTotal += cnt;
      }
    }

    if (subTotal >= PERSONAL_KEY_MIN_COUNT) {
      for (let j = 0; j < wrongKeys.length; j += 1) {
        const typ = wrongKeys[j];
        const cnt = Number(item.wrong[typ]) || 0;
        if (cnt <= 0 || typ === exp) continue;
        if (expIsRu ? !RU_HEATMAP_KEY_RE.test(typ) : !EN_HEATMAP_KEY_RE.test(typ)) continue;

        const discount = computePersonalKeyDiscount(cnt, subTotal);
        if (discount > 0) {
          if (!map[typ]) map[typ] = Object.create(null);
          map[typ][exp] = discount;
          activePairs += 1;
          sigParts.push(`${typ}>${exp}:${discount}`);
          activeList.push({ typed: typ, expected: exp, count: cnt, discount, kind: 'sub' });
        }
      }
    }

    const omitCount = Math.max(0, Number(item.wrong._omit) || 0);
    const totalMisses = subTotal + omitCount;
    const omitDisc = computePersonalOmitDiscount(omitCount, totalMisses);
    if (omitDisc > 0) {
      if (!map._omit) map._omit = Object.create(null);
      map._omit[exp] = omitDisc;
      activePairs += 1;
      sigParts.push(`_omit>${exp}:${omitDisc}`);
      activeList.push({ typed: '_omit', expected: exp, count: omitCount, discount: omitDisc, kind: 'omit' });
    }
  }

  activeList.sort(
    (a, b) =>
      b.discount - a.discount ||
      b.count - a.count ||
      a.expected.localeCompare(b.expected) ||
      a.typed.localeCompare(b.typed)
  );

  const nextSignature = sigParts.join('|');
  const changed = nextSignature !== personalKeySignature;
  personalKeyDiscounts = activePairs > 0 ? map : null;
  personalKeyPairsCount = activePairs;
  personalKeySignature = nextSignature;
  personalKeyActiveList = activeList;

  if (opts && opts.resetVersion) {
    const hadVersion = personalKeyVersion !== 0;
    personalKeyVersion = 0;
    if (hadVersion || changed) {
      invalidateQueryCache();
    }
  } else if (changed) {
    personalKeyVersion += 1;
  }

  return changed;
}

function removePersonalKeyPair(rawTyped, rawExpected, deferPersist = false) {
  const exp = String(rawExpected || '').trim().toLowerCase();
  const typ = rawTyped === '_omit' ? '_omit' : String(rawTyped || '').trim().toLowerCase();
  if (!HEATMAP_VALID_KEYS.has(exp) || (typ !== '_omit' && !HEATMAP_VALID_KEYS.has(typ))) {
    return false;
  }
  const km = typingStats.keyMisses[exp];
  if (!km || !km.wrong || !km.wrong[typ]) {
    return false;
  }
  const removedCnt = Number(km.wrong[typ]) || 0;
  delete km.wrong[typ];
  km.count = Math.max(0, (Number(km.count) || 0) - removedCnt);
  if (km.count <= 0 || Object.keys(km.wrong).length === 0) {
    delete typingStats.keyMisses[exp];
  }
  rebuildPersonalKeyDiscounts();
  if (!deferPersist) persistTypingStatsImmediate().catch(() => {});
  return true;
}

function extractKeyMisses(original, replaced) {
  const a = String(original || '').trim().toLowerCase();
  const b = String(replaced || '').trim().toLowerCase();
  if (!a || !b || a === b || a.indexOf(' ') !== -1 || b.indexOf(' ') !== -1) return [];
  if (a.length > 32 || b.length > 32 || Math.abs(a.length - b.length) > 3) return [];

  const aRu = /^[а-яё-]+$/.test(a);
  const bRu = /^[а-яё-]+$/.test(b);
  const aEn = /^[a-z'-]+$/.test(a);
  const bEn = /^[a-z'-]+$/.test(b);
  if (!(aRu && bRu) && !(aEn && bEn)) return [];
  if (a.replace(/ё/g, 'е') === b.replace(/ё/g, 'е')) return [];

  const m = a.length;
  const n = b.length;
  const dp = [];
  for (let i = 0; i <= m; i += 1) {
    const row = new Array(n + 1);
    row[0] = i;
    dp.push(row);
  }
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const subCost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(dp[i - 1][j - 1] + subCost, dp[i - 1][j] + 1, dp[i][j - 1] + 1);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = best;
    }
  }

  const misses = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      i -= 1;
      j -= 1;
    } else if (
      i > 1 &&
      j > 1 &&
      a[i - 1] === b[j - 2] &&
      a[i - 2] === b[j - 1] &&
      dp[i][j] === dp[i - 2][j - 2] + 1
    ) {
      misses.push({ expected: b[j - 1], typed: a[i - 1] });
      misses.push({ expected: b[j - 2], typed: a[i - 2] });
      i -= 2;
      j -= 2;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      misses.push({ expected: b[j - 1], typed: a[i - 1] });
      i -= 1;
      j -= 1;
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) {
      misses.push({ expected: b[j - 1], typed: '_omit' });
      j -= 1;
    } else {
      i -= 1;
    }
  }

  const out = [];
  for (let k = 0; k < misses.length && out.length < 3; k += 1) {
    if (HEATMAP_VALID_KEYS.has(misses[k].expected)) {
      out.push(misses[k]);
    }
  }
  return out;
}

function recordAutocorrectToStats(original, replaced, timestamp) {
  const orig = String(original || '').trim().toLowerCase();
  const repl = String(replaced || '').trim().toLowerCase();
  if (!orig || !repl || orig === repl) return;

  const ts = Number(timestamp) || Date.now();
  const dayKey = getLocalDateKey(ts);
  const bucket = ensureDailyStatsBucket(dayKey);
  const estSaved = Math.max(2, Math.min(8, Math.round(repl.length * 0.75)));

  typingStats.totalCorrections += 1;
  typingStats.totalCharsSaved += estSaved;
  bucket.corrections += 1;
  bucket.charsSaved += estSaved;

  // In aggregate-only mode neither word pairs nor the derived key heatmap
  // learn from the text, while the existing numeric correction count remains.
  if (!bgStoreOriginalWords) {
    schedulePersistTypingStats();
    return;
  }

  const pairKey = `${orig}\t${repl}`;
  const prevPair = typingStats.typoPairs[pairKey];
  if (prevPair) {
    prevPair.count += 1;
    prevPair.lastAt = ts;
  } else {
    typingStats.typoPairs[pairKey] = { original: orig, replaced: repl, count: 1, lastAt: ts };
    const pairKeys = Object.keys(typingStats.typoPairs);
    if (pairKeys.length > MAX_TYPO_PAIRS) {
      pairKeys.sort(
        (k1, k2) =>
          typingStats.typoPairs[k2].count - typingStats.typoPairs[k1].count ||
          typingStats.typoPairs[k2].lastAt - typingStats.typoPairs[k1].lastAt
      );
      for (let i = MAX_TYPO_PAIRS; i < pairKeys.length; i += 1) {
        delete typingStats.typoPairs[pairKeys[i]];
      }
    }
  }

  const misses = extractKeyMisses(orig, repl);
  for (let i = 0; i < misses.length; i += 1) {
    const exp = misses[i].expected;
    const typ = misses[i].typed;
    if (!typingStats.keyMisses[exp]) {
      typingStats.keyMisses[exp] = { count: 0, wrong: Object.create(null) };
    }
    typingStats.keyMisses[exp].count += 1;
    typingStats.keyMisses[exp].wrong[typ] = (typingStats.keyMisses[exp].wrong[typ] || 0) + 1;
  }
  if (misses.length > 0) {
    rebuildPersonalKeyDiscounts();
  }

  schedulePersistTypingStats();
}

function recordAutocorrectUndoToStats(original, replaced, timestamp) {
  const orig = String(original || '').trim().toLowerCase();
  const repl = String(replaced || '').trim().toLowerCase();
  typingStats.totalUndos += 1;
  if (typingStats.totalCorrections > 0) typingStats.totalCorrections -= 1;

  const dayKey = getLocalDateKey(timestamp || Date.now());
  const bucket = typingStats.daily[dayKey];
  if (bucket && bucket.corrections > 0) {
    bucket.corrections -= 1;
  }

  if (bgStoreOriginalWords && orig && repl) {
    const pairKey = `${orig}\t${repl}`;
    const entry = typingStats.typoPairs[pairKey];
    if (entry) {
      entry.count -= 1;
      if (entry.count <= 0) {
        delete typingStats.typoPairs[pairKey];
      }
    }

    const misses = extractKeyMisses(orig, repl);
    let keyMissChanged = false;
    for (let i = 0; i < misses.length; i += 1) {
      const exp = misses[i].expected;
      const typ = misses[i].typed;
      const km = typingStats.keyMisses[exp];
      if (!km) continue;
      if (km.wrong && km.wrong[typ] > 0) {
        km.wrong[typ] -= 1;
        if (km.wrong[typ] <= 0) {
          delete km.wrong[typ];
        }
        if (km.count > 0) km.count -= 1;
        keyMissChanged = true;
      } else if (km.count > 0) {
        km.count -= 1;
        keyMissChanged = true;
      }
      if (km.count <= 0 || !km.wrong || Object.keys(km.wrong).length === 0) {
        delete typingStats.keyMisses[exp];
        keyMissChanged = true;
      }
    }
    if (keyMissChanged) {
      rebuildPersonalKeyDiscounts();
    }
  }
  schedulePersistTypingStats();
}

function recordSuggestionAcceptedToStats(charsSaved, timestamp) {
  const ts = Number(timestamp) || Date.now();
  const dayKey = getLocalDateKey(ts);
  const bucket = ensureDailyStatsBucket(dayKey);
  const saved = Math.max(0, Math.min(64, Math.round(Number(charsSaved) || 0)));

  typingStats.totalSuggestionsAccepted += 1;
  typingStats.totalCharsSaved += saved;
  bucket.suggestions += 1;
  bucket.charsSaved += saved;
  schedulePersistTypingStats();
}

function recordSpeedBurstToStats(chars, durationMs, timestamp) {
  const c = Number(chars);
  const d = Number(durationMs);
  if (!Number.isFinite(c) || !Number.isFinite(d) || c < 5 || c > 500 || d < 500 || d > 120000) {
    return false;
  }
  const cpm = (c / d) * 60000;
  if (cpm < 20 || cpm > 1200) return false;
  typingStats.speedWindow.push({ chars: Math.round(c), durationMs: Math.round(d), at: Number(timestamp) || Date.now() });
  if (typingStats.speedWindow.length > MAX_SPEED_SAMPLES) {
    typingStats.speedWindow = typingStats.speedWindow.slice(-MAX_SPEED_SAMPLES);
  }
  schedulePersistTypingStats();
  return true;
}

function cleanSpeed(raw = {}) {
  const integer = value => Number.isSafeInteger(value) ? value : 0;
  return {
    activeMs: Math.max(0, integer(raw.activeMs)),
    // Older daily buckets included all edits in both rates.
    activeManual: Math.max(0, integer(raw.activeManual ?? raw.manual)),
    activeOutput: integer(raw.activeOutput ?? raw.output),
    manual: Math.max(0, integer(raw.manual)),
    output: integer(raw.output),
    suggested: integer(raw.suggested)
  };
}

function addSpeedTotals(total, part) {
  if (!part) return;
  for (const key of Object.keys(total)) total[key] += part[key];
}

function recordTypingSpeed(batch) {
  if (!bgSettings.typingSpeedEnabled || !batch || typeof batch !== 'object') return;
  const day = getLocalDateKey(Date.now());
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const key = batch.day === getLocalDateKey(yesterday) ? batch.day : day;
  const bucket = ensureDailyStatsBucket(key);
  bucket.speed = cleanSpeed(bucket.speed);
  addSpeedTotals(bucket.speed, cleanSpeed(batch));
  schedulePersistTypingStats();
}

function speedSummary(values) {
  const speed = cleanSpeed(values);
  const rate = n => speed.activeMs ? Math.max(0, n) * 60000 / speed.activeMs : 0;
  for (const [key, count] of [['manual', speed.activeManual], ['output', speed.activeOutput]]) {
    speed[key + 'Cpm'] = Math.round(rate(count));
    speed[key + 'Wpm'] = Math.round(rate(count) * 2) / 10;
  }
  return speed;
}

function computeTypingStatsSummary() {
  const now = Date.now();
  const todayKey = getLocalDateKey(now);
  const todayBucket = typingStats.daily[todayKey] || { corrections: 0, suggestions: 0, charsSaved: 0 };

  const weekSpeed = cleanSpeed();
  let weekCorrections = 0;
  let weekSuggestions = 0;
  let weekCharsSaved = 0;
  for (let d = 0; d < 7; d += 1) {
    const date = new Date(now);
    date.setDate(date.getDate() - d);
    const dk = getLocalDateKey(date);
    const b = typingStats.daily[dk];
    if (b) {
      addSpeedTotals(weekSpeed, b.speed);
      weekCorrections += b.corrections || 0;
      weekSuggestions += b.suggestions || 0;
      weekCharsSaved += b.charsSaved || 0;
    }
  }

  let sumChars = 0;
  let sumMs = 0;
  for (let i = 0; i < typingStats.speedWindow.length; i += 1) {
    sumChars += typingStats.speedWindow[i].chars || 0;
    sumMs += typingStats.speedWindow[i].durationMs || 0;
  }
  const avgCpm = sumMs > 0 ? Math.round((sumChars / sumMs) * 60000) : 0;

  const topTypos = Object.keys(typingStats.typoPairs)
    .map((k) => ({ ...typingStats.typoPairs[k] }))
    .sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
    .slice(0, 10);

  const keyMissesOut = {};
  let totalKeyMisses = 0;
  for (const ch of Object.keys(typingStats.keyMisses)) {
    const item = typingStats.keyMisses[ch];
    if (!item || item.count <= 0) continue;
    totalKeyMisses += item.count;
    keyMissesOut[ch] = { count: item.count, wrong: { ...item.wrong } };
  }

  return {
    today: { ...todayBucket, speed: speedSummary(todayBucket.speed) },
    last7Days: {
      speed: speedSummary(weekSpeed),
      corrections: weekCorrections,
      suggestions: weekSuggestions,
      charsSaved: weekCharsSaved
    },
    allTime: {
      corrections: typingStats.totalCorrections,
      suggestions: typingStats.totalSuggestionsAccepted,
      charsSaved: typingStats.totalCharsSaved,
      undos: typingStats.totalUndos
    },
    avgCpm,
    speedSamplesCount: typingStats.speedWindow.length,
    topTypos,
    keyMisses: keyMissesOut,
    totalKeyMisses,
    personalKeyActivePairs: personalKeyPairsCount,
    personalKeyVersion,
    personalKeyPairs: personalKeyActiveList.map((item) => ({ ...item }))
  };
}

// =========================================================================
// Локальные агрегатные метрики полезности (usageMetrics v2 — строго без слов)
// =========================================================================
function createEmptyLatencyHistogram() {
  return {
    buckets: new Array(USAGE_LATENCY_BUCKET_COUNT).fill(0),
    count: 0,
    sumMs: 0
  };
}

function createEmptyMsgLatencyStats() {
  return {
    ready: createEmptyLatencyHistogram(),
    engine: createEmptyLatencyHistogram(),
    client: createEmptyLatencyHistogram(),
    render: createEmptyLatencyHistogram(),
    cacheHits: 0,
    cacheMisses: 0
  };
}

function normalizeSuggestionViews(raw) {
  const views = {};
  for (const type of VIEW_TYPES) {
    views[type] = {};
    for (const key of VIEW_EVENTS) views[type][key] = toSafeCount(raw?.[type]?.[key]);
  }
  return views;
}

function recordSuggestionView(type, event) {
  if (!VIEW_TYPES.includes(type) || !VIEW_EVENTS.includes(event)) return;
  usageMetrics.views[type][event] += 1;
  schedulePersistUsageMetrics();
}

function createEmptyUsageMetrics() {
  const autocorrect = Object.create(null);
  for (let i = 0; i < USAGE_AUTOCORRECT_TYPES.length; i += 1) {
    autocorrect[USAGE_AUTOCORRECT_TYPES[i]] = { applied: 0, undone: 0, lateEdited: 0 };
  }
  const sources = Object.create(null);
  for (let i = 0; i < USAGE_SUGGESTION_SOURCES.length; i += 1) {
    sources[USAGE_SUGGESTION_SOURCES[i]] = 0;
  }
  const byMessageType = Object.create(null);
  for (let i = 0; i < USAGE_LATENCY_MSG_TYPES.length; i += 1) {
    byMessageType[USAGE_LATENCY_MSG_TYPES[i]] = createEmptyMsgLatencyStats();
  }
  return {
    version: USAGE_METRICS_VERSION,
    seriesVersion: USAGE_METRICS_VERSION,
    legacySeriesDiscarded: false,
    views: normalizeSuggestionViews(),
    suggestions: {
      shown: 0,
      acceptedRank1: 0,
      acceptedRank2: 0,
      acceptedRank3Plus: 0,
      dismissed: 0
    },
    sources,
    autocorrect,
    latency: {
      ready: createEmptyLatencyHistogram(),
      engine: createEmptyLatencyHistogram(),
      client: createEmptyLatencyHistogram(),
      render: createEmptyLatencyHistogram(),
      byMessageType
    }
  };
}

function toSafeCount(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(1000000000, Math.floor(n));
}

function normalizeLatencyHistogram(rawHist) {
  const out = createEmptyLatencyHistogram();
  if (!rawHist || typeof rawHist !== 'object' || Array.isArray(rawHist)) return out;
  let bucketSum = 0;
  if (Array.isArray(rawHist.buckets)) {
    for (let i = 0; i < USAGE_LATENCY_BUCKET_COUNT; i += 1) {
      const c = toSafeCount(rawHist.buckets[i]);
      out.buckets[i] = c;
      bucketSum += c;
    }
  }
  const rawCount = toSafeCount(rawHist.count);
  out.count = Math.max(rawCount, bucketSum);
  const rawSum = Number(rawHist.sumMs);
  out.sumMs = Number.isFinite(rawSum) && rawSum >= 0 ? Math.round(rawSum * 100) / 100 : 0;
  return out;
}

function serializeLatencyHistogram(hist) {
  const h = hist || createEmptyLatencyHistogram();
  return {
    buckets: Array.isArray(h.buckets)
      ? h.buckets.slice(0, USAGE_LATENCY_BUCKET_COUNT).map((v) => toSafeCount(v))
      : new Array(USAGE_LATENCY_BUCKET_COUNT).fill(0),
    count: toSafeCount(h.count),
    sumMs: Number.isFinite(h.sumMs) && h.sumMs >= 0 ? Math.round(h.sumMs * 100) / 100 : 0
  };
}

function normalizeUsageMetrics(raw) {
  const out = createEmptyUsageMetrics();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;

  // Серии старой схемы (v1 с объединёнными гистограммами и сниппетами) НЕ объединяются с v2.
  const rawVersion = Number(raw.version) || 1;
  if (rawVersion !== USAGE_METRICS_VERSION) {
    out.legacySeriesDiscarded = true;
    return out;
  }

  out.legacySeriesDiscarded = Boolean(raw.legacySeriesDiscarded);
  out.views = normalizeSuggestionViews(raw.views);

  if (raw.suggestions && typeof raw.suggestions === 'object' && !Array.isArray(raw.suggestions)) {
    out.suggestions.shown = toSafeCount(raw.suggestions.shown);
    out.suggestions.acceptedRank1 = toSafeCount(raw.suggestions.acceptedRank1);
    out.suggestions.acceptedRank2 = toSafeCount(raw.suggestions.acceptedRank2);
    out.suggestions.acceptedRank3Plus = toSafeCount(raw.suggestions.acceptedRank3Plus);
    out.suggestions.dismissed = toSafeCount(raw.suggestions.dismissed);
  }

  if (raw.sources && typeof raw.sources === 'object' && !Array.isArray(raw.sources)) {
    for (let i = 0; i < USAGE_SUGGESTION_SOURCES.length; i += 1) {
      const k = USAGE_SUGGESTION_SOURCES[i];
      out.sources[k] = toSafeCount(raw.sources[k]);
    }
  }

  if (raw.autocorrect && typeof raw.autocorrect === 'object' && !Array.isArray(raw.autocorrect)) {
    for (let i = 0; i < USAGE_AUTOCORRECT_TYPES.length; i += 1) {
      const t = USAGE_AUTOCORRECT_TYPES[i];
      const item = raw.autocorrect[t];
      if (!item || typeof item !== 'object') continue;
      out.autocorrect[t] = {
        applied: toSafeCount(item.applied),
        undone: toSafeCount(item.undone),
        lateEdited: toSafeCount(item.lateEdited)
      };
    }
  }

  if (raw.latency && typeof raw.latency === 'object' && !Array.isArray(raw.latency)) {
    for (let i = 0; i < USAGE_LATENCY_STAGES.length; i += 1) {
      const st = USAGE_LATENCY_STAGES[i];
      out.latency[st] = normalizeLatencyHistogram(raw.latency[st]);
    }
    if (raw.latency.byMessageType && typeof raw.latency.byMessageType === 'object') {
      for (let i = 0; i < USAGE_LATENCY_MSG_TYPES.length; i += 1) {
        const mt = USAGE_LATENCY_MSG_TYPES[i];
        const rawMt = raw.latency.byMessageType[mt];
        if (!rawMt || typeof rawMt !== 'object') continue;
        const dst = createEmptyMsgLatencyStats();
        for (let j = 0; j < USAGE_LATENCY_STAGES.length; j += 1) {
          const st = USAGE_LATENCY_STAGES[j];
          dst[st] = normalizeLatencyHistogram(rawMt[st]);
        }
        dst.cacheHits = toSafeCount(rawMt.cacheHits);
        dst.cacheMisses = toSafeCount(rawMt.cacheMisses);
        out.latency.byMessageType[mt] = dst;
      }
    }
  }

  return out;
}

function serializeUsageMetrics(sourceObj) {
  const src = sourceObj || usageMetrics;
  const autocorrectOut = {};
  for (let i = 0; i < USAGE_AUTOCORRECT_TYPES.length; i += 1) {
    const t = USAGE_AUTOCORRECT_TYPES[i];
    const item = (src.autocorrect && src.autocorrect[t]) || { applied: 0, undone: 0, lateEdited: 0 };
    autocorrectOut[t] = {
      applied: toSafeCount(item.applied),
      undone: toSafeCount(item.undone),
      lateEdited: toSafeCount(item.lateEdited)
    };
  }
  const sourcesOut = {};
  for (let i = 0; i < USAGE_SUGGESTION_SOURCES.length; i += 1) {
    const s = USAGE_SUGGESTION_SOURCES[i];
    sourcesOut[s] = toSafeCount(src.sources && src.sources[s]);
  }
  const byMessageTypeOut = {};
  for (let i = 0; i < USAGE_LATENCY_MSG_TYPES.length; i += 1) {
    const mt = USAGE_LATENCY_MSG_TYPES[i];
    const row = (src.latency && src.latency.byMessageType && src.latency.byMessageType[mt]) || createEmptyMsgLatencyStats();
    byMessageTypeOut[mt] = {
      ready: serializeLatencyHistogram(row.ready),
      engine: serializeLatencyHistogram(row.engine),
      client: serializeLatencyHistogram(row.client),
      render: serializeLatencyHistogram(row.render),
      cacheHits: toSafeCount(row.cacheHits),
      cacheMisses: toSafeCount(row.cacheMisses)
    };
  }
  return {
    version: USAGE_METRICS_VERSION,
    seriesVersion: USAGE_METRICS_VERSION,
    legacySeriesDiscarded: Boolean(src.legacySeriesDiscarded),
    suggestions: {
      shown: toSafeCount(src.suggestions && src.suggestions.shown),
      acceptedRank1: toSafeCount(src.suggestions && src.suggestions.acceptedRank1),
      acceptedRank2: toSafeCount(src.suggestions && src.suggestions.acceptedRank2),
      acceptedRank3Plus: toSafeCount(src.suggestions && src.suggestions.acceptedRank3Plus),
      dismissed: toSafeCount(src.suggestions && src.suggestions.dismissed)
    },
    views: normalizeSuggestionViews(src.views),
    sources: sourcesOut,
    autocorrect: autocorrectOut,
    latency: {
      ready: serializeLatencyHistogram(src.latency && src.latency.ready),
      engine: serializeLatencyHistogram(src.latency && src.latency.engine),
      client: serializeLatencyHistogram(src.latency && src.latency.client),
      render: serializeLatencyHistogram(src.latency && src.latency.render),
      byMessageType: byMessageTypeOut
    }
  };
}

function writeUsageMetricsToStorage(expectedEpoch) {
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return Promise.resolve({ skipped: true });
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();
  pendingSelfUsageMetricsWrites += 1;
  let decremented = false;
  const done = () => {
    if (!decremented) {
      decremented = true;
      pendingSelfUsageMetricsWrites = Math.max(0, pendingSelfUsageMetricsWrites - 1);
    }
  };
  return storageLocalSetAsync({ usageMetrics: serializeUsageMetrics() }, expectedEpoch).then(
    (res) => {
      done();
      return res;
    },
    (err) => {
      done();
      throw err;
    }
  );
}

function persistUsageMetricsImmediate() {
  if (saveUsageMetricsTimer) {
    clearTimeout(saveUsageMetricsTimer);
    saveUsageMetricsTimer = null;
  }
  return writeUsageMetricsToStorage(storageResetEpoch);
}

function schedulePersistUsageMetrics() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveUsageMetricsTimer) clearTimeout(saveUsageMetricsTimer);
  const epoch = storageResetEpoch;
  saveUsageMetricsTimer = setTimeout(() => {
    saveUsageMetricsTimer = null;
    if (epoch !== storageResetEpoch) return;
    writeUsageMetricsToStorage(epoch).catch(() => {});
  }, 1200);
}

function resetUsageMetricsState() {
  usageMetrics = createEmptyUsageMetrics();
  recentAutocorrectMetricMap.clear();
  if (saveUsageMetricsTimer) {
    clearTimeout(saveUsageMetricsTimer);
    saveUsageMetricsTimer = null;
  }
}

function classifyAutocorrectMetricType(rawReason, isSnippet, original, replaced) {
  if (isSnippet) return 'snippet';
  const r = String(rawReason || '').trim().toLowerCase();
  if (r === 'snippet') return 'snippet';
  if (r === 'punctuation' || r === 'comma' || r === 'smart-comma') return 'punctuation';
  if (r === 'lookback') return 'lookback';
  if (r === 'layout') return 'layout';
  if (r === 'split' || r === 'join' || r === 'split/merge') return 'split/merge';
  if (r === 'ru-morph' || r === 'morph' || r === 'context') return 'ru-morph';
  if (USAGE_AUTOCORRECT_TYPE_SET.has(r)) return r;
  if (typeof original === 'string' && typeof replaced === 'string') {
    const origHasSpace = original.trim().indexOf(' ') !== -1;
    const replHasSpace = replaced.trim().indexOf(' ') !== -1;
    if (origHasSpace !== replHasSpace) return 'split/merge';
  }
  return 'typo';
}

function normalizeUsageSource(rawSource) {
  const s = String(rawSource || '').trim();
  return USAGE_SUGGESTION_SOURCE_SET.has(s) ? s : '';
}

function metricTrackingId(rawId) {
  if (bgStoreOriginalWords) return rawId;
  const id = typeof rawId === 'string' ? rawId : '';
  // Content uses ac/sn/punct-<numeric epoch>-<numeric sequence>. Do not retain
  // arbitrary sender-provided strings as RAM metric IDs when opted out.
  return /^(?:ac|sn|punct)-[0-9]{1,16}-[0-9]{1,10}$/.test(id) ? id : '';
}

function rememberRecentAutocorrectMetric(logId, metricType, timestamp) {
  if (!logId) return;
  const row = { type: metricType, undone: false, lateEdited: false };
  if (!bgStoreOriginalWords) row.timestamp = Number(timestamp) || Date.now();
  recentAutocorrectMetricMap.set(logId, row);
  if (recentAutocorrectMetricMap.size > MAX_RECENT_AC_METRIC_IDS) {
    const oldestKey = recentAutocorrectMetricMap.keys().next().value;
    if (oldestKey !== undefined) recentAutocorrectMetricMap.delete(oldestKey);
  }
}

function recordUsageSuggestionShown(rawCount) {
  const delta = Math.max(1, Math.min(20, Math.round(Number(rawCount) || 1)));
  usageMetrics.suggestions.shown += delta;
  schedulePersistUsageMetrics();
}

function recordUsageSuggestionAccepted(rawRank, rawSource) {
  const rank = Number(rawRank);
  if (Number.isFinite(rank) && rank >= 3) {
    usageMetrics.suggestions.acceptedRank3Plus += 1;
  } else if (Number.isFinite(rank) && rank === 2) {
    usageMetrics.suggestions.acceptedRank2 += 1;
  } else {
    usageMetrics.suggestions.acceptedRank1 += 1;
  }
  const src = normalizeUsageSource(rawSource);
  if (src) {
    usageMetrics.sources[src] = (usageMetrics.sources[src] || 0) + 1;
  }
  schedulePersistUsageMetrics();
}

function recordUsageSuggestionDismissed(rawCount) {
  const delta = Math.max(1, Math.min(20, Math.round(Number(rawCount) || 1)));
  usageMetrics.suggestions.dismissed += delta;
  schedulePersistUsageMetrics();
}

function recordUsageAutocorrectApplied(logId, rawReason, isSnippet, original, replaced, timestamp) {
  logId = metricTrackingId(logId);
  const metricType = classifyAutocorrectMetricType(rawReason, isSnippet, original, replaced);
  usageMetrics.autocorrect[metricType].applied += 1;
  if (logId) {
    rememberRecentAutocorrectMetric(logId, metricType, timestamp);
  }
  schedulePersistUsageMetrics();
  return metricType;
}

function recordUsageAutocorrectUndone(logId, rawReason, isSnippet, original, replaced) {
  logId = metricTrackingId(logId);
  const rec = logId ? recentAutocorrectMetricMap.get(logId) : null;
  if (!bgStoreOriginalWords && !rec) return false;
  if (rec && rec.undone) return false;
  const metricType = rec
    ? rec.type
    : classifyAutocorrectMetricType(rawReason, isSnippet, original, replaced);
  usageMetrics.autocorrect[metricType].undone += 1;
  if (rec) {
    rec.undone = true;
  } else if (logId) {
    recentAutocorrectMetricMap.set(logId, { type: metricType, undone: true, lateEdited: false });
  }
  schedulePersistUsageMetrics();
  return true;
}

function recordUsageAutocorrectLateEdit(logId, rawReason, original, replaced) {
  logId = metricTrackingId(logId);
  const rec = logId ? recentAutocorrectMetricMap.get(logId) : null;
  if (!bgStoreOriginalWords && !rec) return false;
  if (rec && (rec.undone || rec.lateEdited)) return false;
  const metricType = rec
    ? rec.type
    : classifyAutocorrectMetricType(rawReason, false, original, replaced);
  usageMetrics.autocorrect[metricType].lateEdited += 1;
  if (rec) {
    rec.lateEdited = true;
  } else if (logId) {
    recentAutocorrectMetricMap.set(logId, { type: metricType, undone: false, lateEdited: true });
  }
  schedulePersistUsageMetrics();
  return true;
}

function addLatencySampleToHistogram(hist, v) {
  if (!hist || !Array.isArray(hist.buckets)) return;
  let bucketIdx = USAGE_LATENCY_BOUNDS_MS.length;
  for (let i = 0; i < USAGE_LATENCY_BOUNDS_MS.length; i += 1) {
    if (v <= USAGE_LATENCY_BOUNDS_MS[i]) {
      bucketIdx = i;
      break;
    }
  }
  hist.buckets[bucketIdx] += 1;
  hist.count += 1;
  hist.sumMs += v;
}

function recordUsageLatencyStage(stage, ms, msgType, cacheHit) {
  if (!USAGE_LATENCY_STAGE_SET.has(stage)) return;
  const v = Number(ms);
  const validSample = Number.isFinite(v) && v >= 0 && v < 60000;
  if (validSample) {
    addLatencySampleToHistogram(usageMetrics.latency[stage], v);
  }
  if (msgType && USAGE_LATENCY_MSG_TYPE_SET.has(msgType)) {
    const mtBucket = usageMetrics.latency.byMessageType[msgType];
    if (mtBucket) {
      if (validSample) addLatencySampleToHistogram(mtBucket[stage], v);
      if (typeof cacheHit === 'boolean') {
        if (cacheHit) mtBucket.cacheHits += 1;
        else mtBucket.cacheMisses += 1;
      }
    }
  }
  if (validSample || typeof cacheHit === 'boolean') {
    schedulePersistUsageMetrics();
  }
}

function recordUsageLatency(ms, stage, msgType) {
  recordUsageLatencyStage(USAGE_LATENCY_STAGE_SET.has(stage) ? stage : 'client', ms, msgType);
}

function computeLatencyPercentileFromHistogram(buckets, totalCount, pct) {
  if (!totalCount || totalCount <= 0) return { ms: 0, label: '—', overflow: false };
  const target = Math.max(1, Math.ceil(totalCount * pct));
  let cum = 0;
  for (let i = 0; i < USAGE_LATENCY_BOUNDS_MS.length; i += 1) {
    cum += buckets[i] || 0;
    if (cum >= target) {
      const bound = USAGE_LATENCY_BOUNDS_MS[i];
      return { ms: bound, label: `≤${bound} мс`, overflow: false };
    }
  }
  const topBound = USAGE_LATENCY_BOUNDS_MS[USAGE_LATENCY_BOUNDS_MS.length - 1];
  return { ms: topBound, label: `>${topBound} мс`, overflow: true };
}

function summarizeLatencyHistogram(hist) {
  const h = hist || createEmptyLatencyHistogram();
  const p50 = computeLatencyPercentileFromHistogram(h.buckets, h.count, 0.5);
  const p95 = computeLatencyPercentileFromHistogram(h.buckets, h.count, 0.95);
  return {
    boundsMs: USAGE_LATENCY_BOUNDS_MS.slice(),
    buckets: h.buckets.slice(0, USAGE_LATENCY_BUCKET_COUNT),
    count: h.count,
    avgMs: h.count > 0 ? h.sumMs / h.count : 0,
    p50Ms: p50.ms,
    p50Label: p50.label,
    p50Overflow: p50.overflow,
    p95Ms: p95.ms,
    p95Label: p95.label,
    p95Overflow: p95.overflow
  };
}

function computeUsageMetricsSummary() {
  const snap = serializeUsageMetrics();
  const s = snap.suggestions;
  const acceptedTotal = s.acceptedRank1 + s.acceptedRank2 + s.acceptedRank3Plus;
  const acceptRate = s.shown > 0 ? acceptedTotal / s.shown : 0;

  let appliedTotal = 0;
  let undoneTotal = 0;
  let lateEditedTotal = 0;
  let coreApplied = 0;
  let coreUndone = 0;
  let coreLateEdited = 0;
  for (let i = 0; i < USAGE_AUTOCORRECT_TYPES.length; i += 1) {
    const t = USAGE_AUTOCORRECT_TYPES[i];
    const row = snap.autocorrect[t];
    appliedTotal += row.applied;
    undoneTotal += row.undone;
    lateEditedTotal += row.lateEdited;
    if (USAGE_CORE_AUTOCORRECT_TYPE_SET.has(t)) {
      coreApplied += row.applied;
      coreUndone += row.undone;
      coreLateEdited += row.lateEdited;
    }
  }
  const snippetRow = snap.autocorrect.snippet || { applied: 0, undone: 0, lateEdited: 0 };
  const punctuationRow = snap.autocorrect.punctuation || { applied: 0, undone: 0, lateEdited: 0 };

  const revertRate = appliedTotal > 0 ? undoneTotal / appliedTotal : 0;
  const totalEditRate = appliedTotal > 0 ? (undoneTotal + lateEditedTotal) / appliedTotal : 0;
  const coreRevertRate = coreApplied > 0 ? coreUndone / coreApplied : 0;
  const coreTotalEditRate = coreApplied > 0 ? (coreUndone + coreLateEdited) / coreApplied : 0;

  const readySum = summarizeLatencyHistogram(snap.latency.ready);
  const engineSum = summarizeLatencyHistogram(snap.latency.engine);
  const clientSum = summarizeLatencyHistogram(snap.latency.client);
  const renderSum = summarizeLatencyHistogram(snap.latency.render);
  const byMessageTypeSum = {};
  for (let i = 0; i < USAGE_LATENCY_MSG_TYPES.length; i += 1) {
    const mt = USAGE_LATENCY_MSG_TYPES[i];
    const row = snap.latency.byMessageType[mt] || createEmptyMsgLatencyStats();
    const hits = row.cacheHits || 0;
    const misses = row.cacheMisses || 0;
    const totalCacheChecks = hits + misses;
    byMessageTypeSum[mt] = {
      ready: summarizeLatencyHistogram(row.ready),
      engine: summarizeLatencyHistogram(row.engine),
      client: summarizeLatencyHistogram(row.client),
      render: summarizeLatencyHistogram(row.render),
      cacheHits: hits,
      cacheMisses: misses,
      cacheHitRate: totalCacheChecks > 0 ? hits / totalCacheChecks : 0
    };
  }
  const primaryLat = clientSum.count > 0 ? clientSum : engineSum;

  return {
    version: USAGE_METRICS_VERSION,
    seriesVersion: USAGE_METRICS_VERSION,
    legacySeriesDiscarded: Boolean(snap.legacySeriesDiscarded),
    suggestions: {
      ...s,
      acceptedTotal
    },
    acceptRate,
    views: snap.views,
    sources: {
      ...snap.sources,
      unknown: Math.max(0, acceptedTotal - Object.values(snap.sources).reduce((sum, n) => sum + n, 0))
    },
    autocorrect: snap.autocorrect,
    autocorrectTotals: {
      applied: appliedTotal,
      undone: undoneTotal,
      lateEdited: lateEditedTotal,
      coreApplied,
      coreUndone,
      coreLateEdited,
      nonSnippetApplied: coreApplied,
      nonSnippetUndone: coreUndone,
      nonSnippetLateEdited: coreLateEdited,
      snippetApplied: snippetRow.applied,
      snippetUndone: snippetRow.undone,
      snippetLateEdited: snippetRow.lateEdited,
      punctuationApplied: punctuationRow.applied,
      punctuationUndone: punctuationRow.undone,
      punctuationLateEdited: punctuationRow.lateEdited
    },
    revertRate,
    totalEditRate,
    nonSnippetRevertRate: coreRevertRate,
    nonSnippetTotalEditRate: coreTotalEditRate,
    coreRevertRate,
    coreTotalEditRate,
    semanticGate: {
      seriesVersion: USAGE_METRICS_VERSION,
      comparable: true,
      eligibleApplied: coreApplied,
      undone: coreUndone,
      lateEdited: coreLateEdited,
      revertRate: coreRevertRate,
      totalEditRate: coreTotalEditRate,
      minRequiredApplied: 500,
      maxRevertRate: 0.02,
      eligible: coreApplied >= 500 && coreRevertRate < 0.02
    },
    latency: {
      boundsMs: USAGE_LATENCY_BOUNDS_MS.slice(),
      ready: readySum,
      engine: engineSum,
      client: clientSum,
      render: renderSum,
      byMessageType: byMessageTypeSum,
      buckets: primaryLat.buckets,
      count: primaryLat.count,
      avgMs: primaryLat.avgMs,
      p50Ms: primaryLat.p50Ms,
      p50Label: primaryLat.p50Label,
      p50Overflow: primaryLat.p50Overflow,
      p95Ms: primaryLat.p95Ms,
      p95Label: primaryLat.p95Label,
      p95Overflow: primaryLat.p95Overflow
    }
  };
}
// Retention contract: false pauses automatic lexical writes, including RAM rollback
// mutations. Existing data is not erased; explicit extension-owned edits and
// numeric aggregates remain independent. Missing receipt closes the gate.
// The processing boundary is loadUserData/onChanged: events processed before
// the observed opt-out are valid prior-profile operations and pending writes may
// finish; events processed after it must not add lexical mutations to any timer.
let bgStoreOriginalWords = false;

// The same application path is used by observed storage changes and the
// extension-owned, readback-verified settings control.
function applyWordStoragePreference(value) {
  const next = value === true;
  if (next === bgStoreOriginalWords) return;
  bgStoreOriginalWords = next;
  if (!next) {
    learningActionLedger.clear();
    cancelledActionIds.clear();
    undoneActionIds.clear();
    recentAutocorrectMetricMap.clear();
    clearAllQueryContextCaches();
  }
}

// Serialize read-modify-write across tabs. Keep only capped counters for known rules.
let punctuationWrite = Promise.resolve();
function countPunctuationUndo(rule) {
  const rules = globalThis.T9_PUNCTUATION_RULES;
  if (!rules.ruleIds.includes(rule) || !bgSettings.adaptiveAutocorrect || !bgSettings.learningEnabled) return;
  const epoch = storageResetEpoch;
  punctuationWrite = punctuationWrite.catch(() => {}).then(async () => {
    const stored = await new Promise((resolve, reject) => {
      chrome.storage.local.get({ punctuationUndoCounts: {} }, data => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(data.punctuationUndoCounts || {});
      });
    });
    const counts = {};
    for (const id of rules.ruleIds) {
      const n = stored[id];
      if (Number.isInteger(n) && n > 0) counts[id] = Math.min(n, rules.suppressionLimit);
    }
    if (counts[rule] >= rules.suppressionLimit) return;
    counts[rule] = (counts[rule] || 0) + 1;
    await storageLocalSetAsync({ punctuationUndoCounts: counts }, epoch);
  });
  return punctuationWrite;
}

function persistAutocorrectLog() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();
  return storageLocalSetAsync({ autocorrectLog: autocorrectLog.slice() }, storageResetEpoch).catch(() => {});
}

function appendAutocorrectLog(entry) {
  if (!bgStoreOriginalWords) return null;
  if (!entry || typeof entry !== 'object') return null;
  const original = String(entry.original || '').trim();
  const replaced = String(entry.replaced || '').trim();
  if (!original || !replaced) return null;
  const record = {
    id: entry.id ? String(entry.id) : `ac-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    original,
    replaced,
    prevWord: entry.prevWord ? String(entry.prevWord) : '',
    undoneByBackspace: Boolean(entry.undoneByBackspace),
    timestamp: Number(entry.timestamp) || Date.now()
  };
  autocorrectLog.push(record);
  if (autocorrectLog.length > MAX_AUTOCORRECT_LOG) {
    autocorrectLog = autocorrectLog.slice(autocorrectLog.length - MAX_AUTOCORRECT_LOG);
  }
  persistAutocorrectLog();
  if (!record.undoneByBackspace) {
    recordAutocorrectToStats(record.original, record.replaced, record.timestamp);
    recordUsageAutocorrectApplied(record.id, entry.reason, false, record.original, record.replaced);
  }
  return record;
}

function markAutocorrectLogUndone(id, rawOriginal, rawReplaced, rawReason) {
  const targetId = id ? String(id) : '';
  let orig = rawOriginal ? String(rawOriginal).trim() : '';
  let repl = rawReplaced ? String(rawReplaced).trim() : '';
  let undoTs = Date.now();
  let updated = false;

  if (targetId) {
    for (let i = autocorrectLog.length - 1; i >= 0; i -= 1) {
      if (autocorrectLog[i].id === targetId) {
        if (autocorrectLog[i].undoneByBackspace) {
          return false;
        }
        if (!orig) orig = autocorrectLog[i].original;
        if (!repl) repl = autocorrectLog[i].replaced;
        undoTs = autocorrectLog[i].timestamp || undoTs;
        autocorrectLog[i] = { ...autocorrectLog[i], undoneByBackspace: true };
        updated = true;
        break;
      }
    }
  }

  if (!updated && orig && repl) {
    for (let i = autocorrectLog.length - 1; i >= 0; i -= 1) {
      if (autocorrectLog[i].original === orig && autocorrectLog[i].replaced === repl && !autocorrectLog[i].undoneByBackspace) {
        undoTs = autocorrectLog[i].timestamp || undoTs;
        autocorrectLog[i] = { ...autocorrectLog[i], undoneByBackspace: true };
        updated = true;
        break;
      }
    }
  }

  if (updated) {
    persistAutocorrectLog();
    recordAutocorrectUndoToStats(orig, repl, undoTs);
    recordUsageAutocorrectUndone(targetId, rawReason, false, orig, repl);
  }
  return updated;
}

function normalizeSuppressedAutocorrects(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return Object.create(null);
  }
  const cleanList = [];
  const rawKeys = Object.keys(raw);
  for (let i = 0; i < rawKeys.length; i += 1) {
    const rawKey = rawKeys[i];
    const entry = raw[rawKey];
    if (!entry || typeof entry !== 'object') continue;
    const orig = String(entry.original || '').trim().toLowerCase();
    const replRaw = String(entry.replaced || '').trim().toLowerCase();
    const repl = replRaw === '*' ? '*' : replRaw;
    if (!orig || !repl || orig === repl) continue;
    const key = `${orig}\t${repl}`;
    const undoCount = Math.max(0, Math.min(999, Number(entry.undoCount) || 0));
    const suppressed = Boolean(entry.suppressed);
    const source =
      entry.source === 'undo' || entry.source === 'toast' || entry.source === 'popup'
        ? entry.source
        : 'manual';
    const updatedAt = Number(entry.updatedAt) || Date.now();
    cleanList.push({ key, original: orig, replaced: repl, undoCount, suppressed, source, updatedAt });
  }
  if (cleanList.length > MAX_SUPPRESSED_AUTOCORRECTS) {
    cleanList.sort((a, b) => b.updatedAt - a.updatedAt);
    cleanList.length = MAX_SUPPRESSED_AUTOCORRECTS;
  }
  const out = Object.create(null);
  for (let i = 0; i < cleanList.length; i += 1) {
    const item = cleanList[i];
    out[item.key] = {
      original: item.original,
      replaced: item.replaced,
      undoCount: item.undoCount,
      suppressed: item.suppressed,
      source: item.source,
      updatedAt: item.updatedAt
    };
  }
  return out;
}

function rebuildSuppressedAutocorrectsCache() {
  const nextWords = new Set();
  const nextPairs = new Set();
  const keys = Object.keys(suppressedAutocorrects);
  for (let i = 0; i < keys.length; i += 1) {
    const entry = suppressedAutocorrects[keys[i]];
    if (!entry || !entry.suppressed || !entry.original) continue;
    if (entry.replaced === '*') {
      nextWords.add(entry.original);
    } else if (entry.replaced) {
      nextPairs.add(`${entry.original}\t${entry.replaced}`);
    }
  }
  suppressedAutocorrectWords = nextWords;
  suppressedAutocorrectPairs = nextPairs;
}

function isAutocorrectUndoDuplicate(id) {
  const targetId = id ? String(id) : '';
  if (!targetId) return false;
  if (undoneActionIds.has(targetId)) return true;
  for (let i = autocorrectLog.length - 1; i >= 0; i -= 1) {
    if (autocorrectLog[i].id === targetId && autocorrectLog[i].undoneByBackspace) {
      return true;
    }
  }
  return false;
}

function markUndoIdProcessed(id) {
  const targetId = id ? String(id) : '';
  if (!targetId) return;
  undoneActionIds.add(targetId);
  if (undoneActionIds.size > MAX_UNDONE_ACTION_IDS) {
    const oldest = undoneActionIds.values().next().value;
    if (oldest !== undefined) undoneActionIds.delete(oldest);
  }
}

function getCurrentAdaptiveState(rawOriginal, rawReplaced) {
  const orig = String(rawOriginal || '').trim().toLowerCase();
  const repl = String(rawReplaced || '').trim().toLowerCase();
  if (!orig || !repl || orig === repl) {
    return { suppressedNow: false, undoCount: 0, key: '' };
  }
  const wordKey = `${orig}\t*`;
  const existingWord = suppressedAutocorrects[wordKey];
  if (existingWord && existingWord.suppressed) {
    return { suppressedNow: false, undoCount: existingWord.undoCount || 1, key: wordKey };
  }
  const pairKey = `${orig}\t${repl}`;
  const prev = suppressedAutocorrects[pairKey];
  return {
    suppressedNow: false,
    undoCount: prev ? Number(prev.undoCount) || 0 : 0,
    key: prev ? pairKey : ''
  };
}

function persistSuppressedAutocorrects() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();
  return storageLocalSetAsync({ suppressedAutocorrects: { ...suppressedAutocorrects } }, storageResetEpoch).catch(() => {});
}

function trimSuppressedAutocorrectsIfNeeded() {
  const keys = Object.keys(suppressedAutocorrects);
  if (keys.length <= MAX_SUPPRESSED_AUTOCORRECTS) return;
  keys.sort((a, b) => (suppressedAutocorrects[b].updatedAt || 0) - (suppressedAutocorrects[a].updatedAt || 0));
  const next = Object.create(null);
  for (let i = 0; i < MAX_SUPPRESSED_AUTOCORRECTS; i += 1) {
    const k = keys[i];
    next[k] = suppressedAutocorrects[k];
  }
  suppressedAutocorrects = next;
}

function recordAutocorrectUndoAdaptive(rawOriginal, rawReplaced) {
  if (!bgStoreOriginalWords) return { suppressedNow: false, undoCount: 0, key: '' };
  const orig = String(rawOriginal || '').trim().toLowerCase();
  const repl = String(rawReplaced || '').trim().toLowerCase();
  if (!orig || !repl || orig === repl) {
    return { suppressedNow: false, undoCount: 0, key: '' };
  }
  const wordKey = `${orig}\t*`;
  const existingWord = suppressedAutocorrects[wordKey];
  if (existingWord && existingWord.suppressed) {
    return { suppressedNow: false, undoCount: existingWord.undoCount || 1, key: wordKey };
  }
  const pairKey = `${orig}\t${repl}`;
  const prev = suppressedAutocorrects[pairKey];
  const nextCount = (prev ? Number(prev.undoCount) || 0 : 0) + 1;
  const wasSuppressed = Boolean(prev && prev.suppressed);
  const suppressed = wasSuppressed || nextCount >= 2;
  const suppressedNow = suppressed && !wasSuppressed;

  suppressedAutocorrects[pairKey] = {
    original: orig,
    replaced: repl,
    undoCount: nextCount,
    suppressed,
    source: prev && prev.source && prev.source !== 'undo' ? prev.source : 'undo',
    updatedAt: Date.now()
  };
  trimSuppressedAutocorrectsIfNeeded();
  if (suppressedNow) {
    rebuildSuppressedAutocorrectsCache();
    invalidateQueryCache();
  }
  persistSuppressedAutocorrects();
  return { suppressedNow, undoCount: nextCount, key: pairKey };
}

function addSuppressedAutocorrect(rawOriginal, rawReplaced, mode, source, deferPersist = false) {
  const orig = String(rawOriginal || '').trim().toLowerCase();
  const repl = String(rawReplaced || '').trim().toLowerCase();
  if (!orig) return null;
  const usePair = mode === 'pair' && repl && repl !== '*' && repl !== orig;
  const key = usePair ? `${orig}\t${repl}` : `${orig}\t*`;

  if (!usePair) {
    const keys = Object.keys(suppressedAutocorrects);
    for (let i = 0; i < keys.length; i += 1) {
      if (keys[i].startsWith(`${orig}\t`) && keys[i] !== key) {
        delete suppressedAutocorrects[keys[i]];
      }
    }
  }

  const prev = suppressedAutocorrects[key];
  suppressedAutocorrects[key] = {
    original: orig,
    replaced: usePair ? repl : '*',
    undoCount: Math.max(2, prev ? Number(prev.undoCount) || 0 : 0),
    suppressed: true,
    source:
      source === 'toast' || source === 'popup' || source === 'undo' || source === 'manual'
        ? source
        : 'manual',
    updatedAt: Date.now()
  };
  trimSuppressedAutocorrectsIfNeeded();
  rebuildSuppressedAutocorrectsCache();
  invalidateQueryCache();
  if (!deferPersist) persistSuppressedAutocorrects();
  return { key, entry: suppressedAutocorrects[key] };
}

function removeSuppressedAutocorrect(rawKey, rawOriginal, deferPersist = false) {
  let removed = false;
  const targetKey = typeof rawKey === 'string' ? rawKey.trim().toLowerCase() : '';
  if (targetKey && Object.prototype.hasOwnProperty.call(suppressedAutocorrects, targetKey)) {
    delete suppressedAutocorrects[targetKey];
    removed = true;
  }
  const orig = typeof rawOriginal === 'string' ? rawOriginal.trim().toLowerCase() : '';
  if (orig) {
    const keys = Object.keys(suppressedAutocorrects);
    for (let i = 0; i < keys.length; i += 1) {
      if (keys[i] === `${orig}\t*` || keys[i].startsWith(`${orig}\t`)) {
        delete suppressedAutocorrects[keys[i]];
        removed = true;
      }
    }
  }
  if (removed) {
    rebuildSuppressedAutocorrectsCache();
    invalidateQueryCache();
    if (!deferPersist) persistSuppressedAutocorrects();
  }
  return removed;
}

function normalizeSuggestionDismissals(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return Object.create(null);
  }
  const cleanList = [];
  const rawKeys = Object.keys(raw);
  for (let i = 0; i < rawKeys.length; i += 1) {
    const entry = raw[rawKeys[i]];
    if (!entry || typeof entry !== 'object') continue;
    const prefix = normalizeForSearch(String(entry.prefix || '').trim().toLowerCase());
    const word = String(entry.word || '').trim().toLowerCase();
    if (!prefix || !word || prefix.length > 32 || word.length > 48) continue;
    const count = Math.max(1, Math.min(50, Math.round(Number(entry.count) || 1)));
    const updatedAt = Number(entry.updatedAt) || Date.now();
    cleanList.push({ key: `${prefix}\t${word}`, prefix, word, count, updatedAt });
  }
  if (cleanList.length > MAX_SUGGESTION_DISMISSALS) {
    cleanList.sort((a, b) => b.updatedAt - a.updatedAt);
    cleanList.length = MAX_SUGGESTION_DISMISSALS;
  }
  const out = Object.create(null);
  for (let i = 0; i < cleanList.length; i += 1) {
    const item = cleanList[i];
    out[item.key] = {
      prefix: item.prefix,
      word: item.word,
      count: item.count,
      updatedAt: item.updatedAt
    };
  }
  return out;
}

function rebuildSuggestionDismissalsCache() {
  const next = new Map();
  const keys = Object.keys(suggestionDismissals);
  for (let i = 0; i < keys.length; i += 1) {
    const entry = suggestionDismissals[keys[i]];
    if (!entry || !entry.prefix || !entry.word || !(entry.count > 0)) continue;
    let bucket = next.get(entry.prefix);
    if (!bucket) {
      bucket = new Map();
      next.set(entry.prefix, bucket);
    }
    bucket.set(entry.word, { count: entry.count, updatedAt: entry.updatedAt || 0 });
  }
  dismissalsByPrefix = next;
}

function schedulePersistDismissals() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveDismissalsTimer) clearTimeout(saveDismissalsTimer);
  const epoch = storageResetEpoch;
  saveDismissalsTimer = setTimeout(() => {
    saveDismissalsTimer = null;
    if (epoch !== storageResetEpoch) return;
    storageLocalSetAsync({ suggestionDismissals: { ...suggestionDismissals } }, epoch).catch(() => {});
  }, 250);
}

function recordSuggestionDismissal(rawPrefix, rawWord) {
  if (!bgStoreOriginalWords) return { recorded: false, count: 0, key: '' };
  const rawLower = String(rawPrefix || '').trim().toLowerCase();
  const prefixNorm = normalizeForSearch(rawLower);
  const wordLower = String(rawWord || '').trim().toLowerCase();
  if (!prefixNorm || !wordLower || prefixNorm.length > 32 || wordLower.length > 48) {
    return { recorded: false, count: 0, key: '' };
  }

  const key = `${prefixNorm}\t${wordLower}`;
  const prev = suggestionDismissals[key];
  const nextCount = Math.min(50, (prev ? Number(prev.count) || 0 : 0) + 1);
  const now = Date.now();
  suggestionDismissals[key] = {
    prefix: prefixNorm,
    word: wordLower,
    count: nextCount,
    updatedAt: now
  };

  const keys = Object.keys(suggestionDismissals);
  if (keys.length > MAX_SUGGESTION_DISMISSALS) {
    keys.sort((a, b) => (suggestionDismissals[b].updatedAt || 0) - (suggestionDismissals[a].updatedAt || 0));
    const trimmed = Object.create(null);
    for (let i = 0; i < MAX_SUGGESTION_DISMISSALS; i += 1) {
      trimmed[keys[i]] = suggestionDismissals[keys[i]];
    }
    suggestionDismissals = trimmed;
    rebuildSuggestionDismissalsCache();
  } else {
    let bucket = dismissalsByPrefix.get(prefixNorm);
    if (!bucket) {
      bucket = new Map();
      dismissalsByPrefix.set(prefixNorm, bucket);
    }
    bucket.set(wordLower, { count: nextCount, updatedAt: now });
  }

  invalidateQueryCacheForWord(prefixNorm);
  if (rawLower && rawLower[0] !== prefixNorm[0]) {
    invalidateQueryCacheForWord(rawLower);
  }
  schedulePersistDismissals();
  return { recorded: true, count: nextCount, key };
}

function clearDismissalsForWord(rawWord) {
  const wordLower = String(rawWord || '').trim().toLowerCase();
  if (!wordLower) return false;
  let removed = false;
  const keys = Object.keys(suggestionDismissals);
  for (let i = 0; i < keys.length; i += 1) {
    const entry = suggestionDismissals[keys[i]];
    if (entry && entry.word === wordLower) {
      delete suggestionDismissals[keys[i]];
      removed = true;
    }
  }
  if (removed) {
    rebuildSuggestionDismissalsCache();
    invalidateQueryCache();
    schedulePersistDismissals();
  }
  return removed;
}

function recordEngineLatency(tookMs) {
  const v = Number(tookMs);
  if (Number.isFinite(v) && v >= 0 && v < 60000) {
    engineLatencySumMs += v;
    engineLatencyCount += 1;
  }
}

function recordE2ELatency(ms) {
  const v = Number(ms);
  if (Number.isFinite(v) && v >= 0 && v < 60000) {
    e2eLatencySumMs += v;
    e2eLatencyCount += 1;
  }
}

// Object defaults let us distinguish a missing setting from a truncated
// response. Keep absent modern keys out of mergeSettings so aliases still work.
async function readMigrationSettings(extra = {}) {
  const keys = [...SETTINGS_MOD.SETTING_KEYS, 'autoYo', 'acceptWithTab', 'acceptWithEnter', 'acceptWithDigits'];
  const request = { ...Object.fromEntries(keys.map(key => [key, null])), ...extra };
  const items = await readProfileStorage(request);
  if (!items || Object.keys(request).some(key => !Object.prototype.hasOwnProperty.call(items, key))) {
    throw new Error('Incomplete profile read');
  }
  for (const key of keys) {
    if (items[key] === null) delete items[key];
  }
  return items;
}

// An options page can save a modern key while the legacy snapshot is in flight.
// Retry once on an observed change. Never commit a second stale snapshot.
let migrationSettingsRevision = 0;

async function migrateInstalledSettings() {
  const epoch = storageResetEpoch;
  let revision = migrationSettingsRevision;
  let items = await readMigrationSettings();
  if (revision !== migrationSettingsRevision && epoch === storageResetEpoch) {
    revision = migrationSettingsRevision;
    items = await readMigrationSettings();
  }
  if (epoch !== storageResetEpoch || revision !== migrationSettingsRevision) {
    throw new Error('Profile migration superseded');
  }
  const merged = SETTINGS_MOD.mergeSettings(items);
  const patch = {};
  for (const key of SETTINGS_MOD.SETTING_KEYS) {
    if (!equivalentProfileValue(items[key], merged[key])) patch[key] = merged[key];
  }
  if (Object.keys(patch).length) await persistVerifiedProfilePatch(patch, epoch);
}

function loadUserData() {
  if (userDataReadyPromise) return userDataReadyPromise;
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();

  const epoch = storageResetEpoch;
  userDataReadyPromise = readMigrationSettings({
    uiStyleVersion: 0,
    ...disclosureKeys,
    userDict: {},
    ignoredWords: {},
    userBoosts: {},
    userBoostTimestamps: {},
    userBigrams: [],
    userTrigrams: [],
    unknownCounts: {},
    autocorrectLog: [],
    suppressedAutocorrects: {},
    suggestionDismissals: {},
    typingStats: {},
    usageMetrics: {}
  }).then((items) => {
    bgSettings = SETTINGS_MOD.mergeSettings(items);
    bgStoreOriginalWords = !disclosureBusy && !disclosureFailed && verifiedDisclosure(items)?.mode === 'personal';
    if ((Number(items.uiStyleVersion) || 0) < 2) {
      // Preserve explicit layouts. The marker is safe to retry on next startup.
      const stylePatch = { uiStyleVersion: 2 };
      if (!items.popupLayout) stylePatch.popupLayout = bgSettings.popupLayout;
      storageLocalSetAsync(stylePatch, epoch).catch(() => {});
    }
    activeLanguageIds = bgSettings.enabledLanguages.slice();
    if (items && typeof items.userDict === 'object' && !Array.isArray(items.userDict)) {
      userDict = { ...items.userDict };
    }
    if (items && typeof items.ignoredWords === 'object' && !Array.isArray(items.ignoredWords)) {
      ignoredWords = { ...items.ignoredWords };
    }
    if (items && typeof items.userBoosts === 'object' && !Array.isArray(items.userBoosts)) {
      userBoosts = { ...items.userBoosts };
    }
    if (items && typeof items.userBoostTimestamps === 'object' && !Array.isArray(items.userBoostTimestamps)) {
      userBoostTimestamps = { ...items.userBoostTimestamps };
    }
    if (items && typeof items.unknownCounts === 'object' && !Array.isArray(items.unknownCounts)) {
      unknownCounts = { ...items.unknownCounts };
    }
    autocorrectLog = normalizeAutocorrectLogList(items ? items.autocorrectLog : []);
    suppressedAutocorrects = normalizeSuppressedAutocorrects(items ? items.suppressedAutocorrects : {});
    suggestionDismissals = normalizeSuggestionDismissals(items ? items.suggestionDismissals : {});
    typingStats = normalizeTypingStats(items ? items.typingStats : {});
    usageMetrics = normalizeUsageMetrics(items ? items.usageMetrics : {});
    rebuildPersonalKeyDiscounts();
    rebuildUserDictCache();
    rebuildUserBoostsCache();
    rebuildIgnoredWordsCache();
    rebuildSuppressedAutocorrectsCache();
    rebuildSuggestionDismissalsCache();
    rebuildBigramCache(items ? items.userBigrams : []);
    rebuildTrigramCache(items ? items.userTrigrams : []);
  }).catch((err) => {
    userDataReadyPromise = null;
    throw err;
  });

  return userDataReadyPromise;
}

function persistUserDictImmediate() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();
  return storageLocalSetAsync({ userDict: { ...userDict } }, storageResetEpoch).catch(() => {});
}

function schedulePersistBoosts() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveBoostsTimer) clearTimeout(saveBoostsTimer);
  const epoch = storageResetEpoch;
  saveBoostsTimer = setTimeout(() => {
    saveBoostsTimer = null;
    if (epoch !== storageResetEpoch) return;
    storageLocalSetAsync(
      {
        userBoosts: { ...userBoosts },
        userBoostTimestamps: { ...userBoostTimestamps }
      },
      epoch
    ).catch(() => {});
  }, 200);
}

function schedulePersistUnknown() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveUnknownTimer) clearTimeout(saveUnknownTimer);
  const epoch = storageResetEpoch;
  saveUnknownTimer = setTimeout(() => {
    saveUnknownTimer = null;
    if (epoch !== storageResetEpoch) return;
    const keys = Object.keys(unknownCounts);
    if (keys.length > MAX_UNKNOWN_CACHE) {
      const trimmed = Object.create(null);
      const keep = keys.slice(keys.length - MAX_UNKNOWN_CACHE);
      for (let i = 0; i < keep.length; i += 1) {
        trimmed[keep[i]] = unknownCounts[keep[i]];
      }
      unknownCounts = trimmed;
    }
    storageLocalSetAsync({ unknownCounts: { ...unknownCounts } }, epoch).catch(() => {});
  }, 250);
}

function serializeBigrams() {
  const arr = [];
  for (const rec of flatBigrams.values()) {
    arr.push([rec.prev, rec.next, rec.count, rec.updatedAt]);
  }
  return arr;
}

function schedulePersistBigrams() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveBigramsTimer) clearTimeout(saveBigramsTimer);
  const epoch = storageResetEpoch;
  saveBigramsTimer = setTimeout(() => {
    saveBigramsTimer = null;
    if (epoch !== storageResetEpoch) return;
    storageLocalSetAsync({ userBigrams: serializeBigrams() }, epoch).catch(() => {});
  }, 250);
}

function serializeTrigrams() {
  const arr = [];
  for (const rec of flatTrigrams.values()) {
    arr.push([rec.prev2, rec.prev1, rec.next, rec.count, rec.updatedAt]);
  }
  return arr;
}

function schedulePersistTrigrams() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveTrigramsTimer) clearTimeout(saveTrigramsTimer);
  const epoch = storageResetEpoch;
  saveTrigramsTimer = setTimeout(() => {
    saveTrigramsTimer = null;
    if (epoch !== storageResetEpoch) return;
    storageLocalSetAsync({ userTrigrams: serializeTrigrams() }, epoch).catch(() => {});
  }, 250);
}

// Drain prior writes before mutating a category. Dedicated verified writes are
// used by explicit profile operations; automatic debounced updates retain their
// existing asynchronous behaviour.
async function waitForProfileStorageWrites() {
  while (pendingStorageWrites.size) {
    await Promise.allSettled([...pendingStorageWrites]);
  }
}

function readProfileStorage(keys) {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local ||
      typeof chrome.storage.local.get !== 'function') {
    return Promise.reject(new Error('Profile storage unavailable'));
  }
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('Profile storage read failed'));
    try {
      const ret = chrome.storage.local.get(keys, (items) => {
        if (chrome.runtime.lastError) fail();
        else resolve(items);
      });
      if (ret && typeof ret.then === 'function') ret.then(resolve, fail);
    } catch (_) {
      fail();
    }
  });
}

function equivalentProfileValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' ||
      Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  return keysA.length === keysB.length && keysA.every((k, i) =>
    k === keysB[i] && equivalentProfileValue(a[k], b[k]));
}

async function verifyProfileStoragePatch(patch, verifyNoOtherKeys = false) {
  // Object defaults allow older browser-compatible test doubles to exercise the
  // same readback path, and a missing key must not pass as an empty collection.
  const defaults = Object.fromEntries(Object.keys(patch).map((key) => [key, null]));
  const actual = await readProfileStorage(verifyNoOtherKeys ? null : defaults);
  for (const key of Object.keys(patch)) {
    if (!Object.prototype.hasOwnProperty.call(actual || {}, key) ||
        !equivalentProfileValue(actual[key], patch[key])) {
      throw new Error('Profile storage verification failed: ' + key);
    }
  }
  if (verifyNoOtherKeys && Object.keys(actual).some((k) =>
      !Object.prototype.hasOwnProperty.call(patch, k))) {
    throw new Error('Profile reset verification failed: unexpected storage key');
  }
}

async function persistVerifiedProfilePatch(patch, expectedEpoch = storageResetEpoch) {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local ||
      typeof chrome.storage.local.set !== 'function') throw new Error('Profile storage unavailable');
  const result = await storageLocalSetAsync(patch, expectedEpoch);
  if (result && result.skipped) throw new Error('Profile storage write superseded');
  await verifyProfileStoragePatch(patch);
}

// A category deletion must invalidate matching historical rollback mutations,
// but should keep rollback support for unaffected categories and action ids.
function forgetLearningMutations(matches) {
  for (const entry of learningActionLedger.values()) {
    entry.mutations = (entry.mutations || []).filter((mutation) => !matches(mutation));
  }
}

function isDictionaryLearningMutation(mutation) {
  return mutation && ['userDict_inc', 'userDict_add', 'unknown_inc'].includes(mutation.kind);
}

function isNgramLearningMutation(mutation) {
  return mutation && (mutation.kind === 'bigram' || mutation.kind === 'trigram');
}

function buildFullResetPayload() {
  const freshSettings = SETTINGS_MOD.mergeSettings({});
  const emptyStats = createEmptyTypingStats();
  const emptyMetrics = createEmptyUsageMetrics();
  return {
    freshSettings,
    payload: {
      ...freshSettings,
      uiStyleVersion: 2,
      storeOriginalWords: false,
      userDict: {},
      ignoredWords: {},
      suppressedAutocorrects: {},
      userBoosts: {},
      userBoostTimestamps: {},
      userBigrams: [],
      userTrigrams: [],
      unknownCounts: {},
      userSnippets: {},
      autocorrectLog: [],
      punctuationUndoCounts: {},
      suggestionDismissals: {},
      typingStats: {
        version: emptyStats.version,
        totalCorrections: 0,
        totalSuggestionsAccepted: 0,
        totalCharsSaved: 0,
        totalUndos: 0,
        daily: {},
        typoPairs: {},
        keyMisses: {},
        speedWindow: []
      },
      usageMetrics: serializeUsageMetrics(emptyMetrics)
    }
  };
}

let profileResetInProgress = false;

function resetProfileMemory(freshSettings) {
  userDict = Object.create(null);
  ignoredWords = Object.create(null);
  suppressedAutocorrects = Object.create(null);
  userBoosts = Object.create(null);
  userBoostTimestamps = Object.create(null);
  unknownCounts = Object.create(null);
  flatBigrams = new Map();
  bigramsByPrev = new Map();
  flatTrigrams = new Map();
  trigramsByPair = new Map();
  suggestionDismissals = Object.create(null);
  dismissalsByPrefix = new Map();
  autocorrectLog = [];
  typingStats = createEmptyTypingStats();
  resetUsageMetricsState();
  learningActionLedger.clear();
  undoneActionIds.clear();
  cancelledActionIds.clear();
  incognitoIgnoredByScope.clear();
  incognitoSuppressedWordsByScope.clear();
  incognitoSuppressedPairsByScope.clear();
  engineLatencySumMs = 0;
  engineLatencyCount = 0;
  e2eLatencySumMs = 0;
  e2eLatencyCount = 0;
  bgSettings = freshSettings;
  bgStoreOriginalWords = false;
  // Clear the old index's query-derived caches before dropping its reference.
  clearAllQueryContextCaches();
  // Do not write a new snapshot merely because settings reverted to defaults.
  // The next normal request can lazily build a static index for those languages.
  if (activeLanguageIds.join(',') !== freshSettings.enabledLanguages.join(',')) {
    indexGeneration += 1;
    if (activeBuildingIndex) activeBuildingIndex._cancelled = true;
    if (searchIndex) searchIndex._cancelled = true;
    indexPromise = null;
    indexPromiseLangKey = '';
    searchIndex = null;
  }
  activeLanguageIds = freshSettings.enabledLanguages.slice();

  rebuildPersonalKeyDiscounts({ resetVersion: true });
  rebuildUserDictCache();
  rebuildUserBoostsCache();
  rebuildIgnoredWordsCache();
  rebuildSuppressedAutocorrectsCache();
  rebuildSuggestionDismissalsCache();
  clearAllQueryContextCaches();
  queryCache.resetStats();
}

async function performFullReset() {
  invalidateDisclosure();
  const resetEpoch = ++storageResetEpoch;
  cancelAllPendingPersistTimers();

  const inflight = [...pendingStorageWrites, ...pendingIdbWrites];
  if (inflight.length > 0) await Promise.allSettled(inflight);
  cancelAllPendingPersistTimers();

  const { freshSettings, payload } = buildFullResetPayload();
  if (!chrome.storage || !chrome.storage.local ||
      typeof chrome.storage.local.clear !== 'function' ||
      typeof chrome.storage.local.set !== 'function') throw new Error('Profile storage unavailable');

  pendingSelfTypingStatsWrites += 1;
  pendingSelfUsageMetricsWrites += 1;
  profileResetInProgress = true;
  try {
    await storageLocalClearAsync();
    resetProfileMemory(freshSettings);
    let storageError;
    try {
      await storageLocalSetAsync(payload, resetEpoch);
      await verifyProfileStoragePatch(payload, true);
    } catch (err) {
      // The old profile has already been cleared. Keep memory empty even if
      // repopulating default settings fails, and still attempt to clear IDB.
      storageError = err;
    }
    const idbResult = await clearIndexSnapshotsIDB();
    if (storageError) throw storageError;
    if (idbResult && idbResult.ok === false) {
      throw new Error(idbResult.error || 'Failed to clear IndexedDB cache');
    }
    return { ok: true, settings: freshSettings, storeOriginalWords: false, idbCleared: Boolean(idbResult && idbResult.cleared) };
  } finally {
    pendingSelfTypingStatsWrites = Math.max(0, pendingSelfTypingStatsWrites - 1);
    pendingSelfUsageMetricsWrites = Math.max(0, pendingSelfUsageMetricsWrites - 1);
    profileResetInProgress = false;
  }
}
function loadStarterBigrams() {
  if (starterBigramsPromise) {
    return starterBigramsPromise;
  }

  starterBigramsPromise = (async () => {
    if (typeof fetch !== 'function' || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.getURL) {
      return;
    }
    try {
      const fetchJson = async (relPath) => {
        try {
          const resp = await fetch(chrome.runtime.getURL(relPath));
          if (!resp.ok) return null;
          return await resp.json();
        } catch (_) {
          return null;
        }
      };

      const [rawBi, rawTri] = await Promise.all([
        fetchJson('data/bigrams.json'),
        fetchJson(STARTER_TRIGRAMS_PATH)
      ]);

      if (rawBi && typeof rawBi === 'object') {
        const byPrev = new Map();
        const byNorm = new Map();
        for (const rawPrev of Object.keys(rawBi)) {
          const list = rawBi[rawPrev];
          if (!Array.isArray(list) || list.length === 0) continue;
          const prev = rawPrev.trim().toLowerCase();
          if (!prev) continue;
          const cleanNexts = [];
          for (let i = 0; i < list.length; i += 1) {
            const w = String(list[i] || '').trim().toLowerCase();
            if (w && !cleanNexts.includes(w)) {
              cleanNexts.push(w);
            }
          }
          if (cleanNexts.length === 0) continue;
          byPrev.set(prev, cleanNexts);
          const normPrev = normalizeForSearch(prev);
          if (normPrev !== prev && !byNorm.has(normPrev)) {
            byNorm.set(normPrev, cleanNexts);
          }
        }
        starterBigramsByPrev = byPrev;
        starterBigramsByNorm = byNorm;
      }

      if (rawTri && typeof rawTri === 'object') {
        const triByPair = new Map();
        const triByNorm = new Map();
        for (const rawKey of Object.keys(rawTri)) {
          const list = rawTri[rawKey];
          if (!Array.isArray(list) || list.length === 0) continue;
          const parts = String(rawKey || '').split('\t');
          if (parts.length !== 2) continue;
          const w1 = parts[0].trim().toLowerCase();
          const w2 = parts[1].trim().toLowerCase();
          if (!w1 || !w2) continue;
          const cleanNexts = [];
          for (let i = 0; i < list.length; i += 1) {
            const w = String(list[i] || '').trim().toLowerCase();
            if (w && !cleanNexts.includes(w)) {
              cleanNexts.push(w);
            }
          }
          if (cleanNexts.length === 0) continue;
          const pairKey = `${w1}\t${w2}`;
          triByPair.set(pairKey, cleanNexts);
          const nw1 = normalizeForSearch(w1);
          const nw2 = normalizeForSearch(w2);
          if (nw1 !== w1 || nw2 !== w2) {
            const normKey = `${nw1}\t${nw2}`;
            if (!triByNorm.has(normKey)) {
              triByNorm.set(normKey, cleanNexts);
            }
          }
        }
        starterTrigramsByPair = triByPair;
        starterTrigramsByNorm = triByNorm;
      }

      debugLog(
        `[T9] Стартовые N-граммы загружены: биграмм ${starterBigramsByPrev.size}, триграмм ${starterTrigramsByPair.size}`
      );
    } catch (err) {
      debugError('Не удалось загрузить starter bigrams/trigrams:', err);
    }
  })();

  return starterBigramsPromise;
}

async function fetchModernDictOverlay() {
  if (typeof fetch !== 'function' || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.getURL) {
    return null;
  }
  try {
    const resp = await fetch(chrome.runtime.getURL(MODERN_DICT_PATH));
    if (!resp.ok) return null;
    const raw = await resp.json();
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  } catch (_) {
    return null;
  }
}

function loadSlangDict() {
  if (slangDictPromise) {
    return slangDictPromise;
  }

  slangDictPromise = (async () => {
    if (typeof fetch !== 'function' || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.getURL) {
      return;
    }
    try {
      const resp = await fetch(chrome.runtime.getURL(SLANG_DICT_PATH));
      if (!resp.ok) return;
      const raw = await resp.json();
      if (!raw || typeof raw !== 'object') return;
      const nextExact = new Set();
      const nextNorm = new Set();
      for (const langKey of Object.keys(raw)) {
        const list = raw[langKey];
        if (!Array.isArray(list)) continue;
        for (let i = 0; i < list.length; i += 1) {
          const w = String(list[i] || '').trim().toLowerCase();
          if (!w || w.length < 2) continue;
          nextExact.add(w);
          const norm = normalizeForSearch(w);
          if (norm) nextNorm.add(norm);
        }
      }
      slangWordsSet = nextExact;
      slangWordsNormSet = nextNorm;
      debugLog(`[T9] Словарь разговорного сленга загружен: ${slangWordsSet.size} форм`);
    } catch (err) {
      debugError('Не удалось загрузить словарь сленга:', err);
    }
  })();

  return slangDictPromise;
}

async function readNgramsCacheFromIDB(cacheKey) {
  if (!cacheKey) return null;
  const db = await openIndexCacheDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readonly');
      const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const val = req.result || null;
        try { db.close(); } catch (_) {}
        if (
          val &&
          val.cacheKey === cacheKey &&
          val.resourceCacheIdentity === cacheKey &&
          val.schema === NGRAMS_CACHE_SCHEMA &&
          val.buffer &&
          typeof val.buffer.byteLength === 'number' &&
          val.buffer.byteLength >= 56
        ) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(null);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(null);
    }
  });
}

async function writeNgramsCacheToIDB(cacheKey, buffer, compressedBytes, expectedEpoch) {
  if (!cacheKey) return false;
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
  const p = (async () => {
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
    const db = await openIndexCacheDB();
    if (!db) return false;
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) {
      try { db.close(); } catch (_) {}
      return false;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
        tx.objectStore(INDEX_CACHE_STORE_NAME).put({
          cacheKey,
          resourceCacheIdentity: cacheKey,
          schema: NGRAMS_CACHE_SCHEMA,
          buffer,
          compressedBytes: Number(compressedBytes) || 0,
          savedAt: Date.now()
        });
        tx.oncomplete = () => {
          try { db.close(); } catch (_) {}
          resolve(true);
        };
        tx.onerror = () => {
          try { db.close(); } catch (_) {}
          resolve(false);
        };
      } catch (_) {
        try { db.close(); } catch (_) {}
        resolve(false);
      }
    });
  })();
  return trackIdbWritePromise(p);
}

function loadCorpusNgrams() {
  if (corpusNgramsPromise) {
    return corpusNgramsPromise;
  }

  corpusNgramsPromise = (async () => {
    if (
      typeof fetch !== 'function' ||
      typeof chrome === 'undefined' ||
      !chrome.runtime ||
      !chrome.runtime.getURL ||
      typeof ENGINE.parseCorpusNgramsBuffer !== 'function'
    ) {
      return;
    }
    try {
      const cached = await readNgramsCacheFromIDB(NGRAMS_CACHE_KEY);
      if (cached && cached.buffer) {
        const t0 = performance.now();
        const parsedCached = ENGINE.parseCorpusNgramsBuffer(cached.buffer);
        if (parsedCached) {
          corpusNgrams = parsedCached;
          corpusNgramsBytes = Number(cached.compressedBytes) || 0;
          corpusNgramsFromCache = true;
          corpusNgramsLoadMs = performance.now() - t0;
          debugLog(
            `[T9] Бинарные N-граммы из IDB: биграмм ${parsedCached.biKeyCount} (${parsedCached.biEntryCount}), триграмм ${parsedCached.triKeyCount} (${parsedCached.triEntryCount}), Verb->Obj ${parsedCached.voKeyCount} (${parsedCached.voEntryCount}) за ${corpusNgramsLoadMs.toFixed(1)} мс`
          );
          return;
        }
      }

      const t0 = performance.now();
      const item = await fetchBinaryGz(NGRAMS_PATH);
      if (!item || !item.buffer) return;
      const parsed = ENGINE.parseCorpusNgramsBuffer(item.buffer);
      if (!parsed) {
        debugError('Некорректный формат data/ngrams.bin.gz');
        return;
      }
      corpusNgrams = parsed;
      corpusNgramsBytes = Number(item.compressedBytes) || 0;
      corpusNgramsFromCache = false;
      corpusNgramsLoadMs = performance.now() - t0;
      const ngramsWriteEpoch = storageResetEpoch;
      writeNgramsCacheToIDB(NGRAMS_CACHE_KEY, item.buffer, corpusNgramsBytes, ngramsWriteEpoch).catch(() => {});
      debugLog(
        `[T9] Бинарные N-граммы загружены: биграмм ${parsed.biKeyCount} (${parsed.biEntryCount}), триграмм ${parsed.triKeyCount} (${parsed.triEntryCount}), Verb->Obj ${parsed.voKeyCount} (${parsed.voEntryCount}) за ${corpusNgramsLoadMs.toFixed(1)} мс`
      );
    } catch (err) {
      debugError('Не удалось загрузить бинарный корпус N-грамм:', err);
    }
  })();

  return corpusNgramsPromise;
}

async function fetchDictionaryText(dictPath) {
  const url = chrome.runtime.getURL(dictPath);
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Failed to fetch dictionary (${dictPath}): ${resp.status}`);
  }
  if (dictPath.endsWith('.gz')) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('DecompressionStream("gzip") is not supported in this runtime');
    }
    if (typeof resp.arrayBuffer === 'function') {
      const buf = await resp.arrayBuffer();
      const gzStream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      const text = await new Response(gzStream).text();
      return { text, compressedBytes: buf ? buf.byteLength || 0 : 0 };
    }
    const gzStream = resp.body.pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(gzStream).text();
    return { text, compressedBytes: text.length };
  }
  const text = await resp.text();
  return {
    text,
    compressedBytes: typeof TextEncoder === 'function' ? new TextEncoder().encode(text).byteLength : text.length
  };
}

async function fetchBinaryGz(relPath) {
  const url = chrome.runtime.getURL(relPath);
  const resp = await fetch(url);
  if (!resp || !resp.ok) {
    return null;
  }
  if (typeof DecompressionStream !== 'function') {
    throw new Error('DecompressionStream("gzip") is not supported in this runtime');
  }
  if (typeof resp.arrayBuffer === 'function') {
    const buf = await resp.arrayBuffer();
    const gzStream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    const buffer = await new Response(gzStream).arrayBuffer();
    return { buffer, compressedBytes: buf ? buf.byteLength || 0 : 0 };
  }
  const gzStream = resp.body.pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(gzStream).arrayBuffer();
  return { buffer, compressedBytes: buffer ? buffer.byteLength || 0 : 0 };
}

async function readRuMorphFromIDB(cacheKey) {
  if (!cacheKey) return null;
  const db = await openIndexCacheDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readonly');
      const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const val = req.result || null;
        try { db.close(); } catch (_) {}
        if (
          val &&
          val.cacheKey === cacheKey &&
          val.resourceCacheIdentity === cacheKey &&
          val.schema === RU_MORPH_CACHE_SCHEMA &&
          val.buffer &&
          typeof val.buffer.byteLength === 'number' &&
          val.buffer.byteLength >= 32
        ) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(null);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(null);
    }
  });
}

async function writeRuMorphToIDB(cacheKey, buffer, compressedBytes, expectedEpoch) {
  if (!cacheKey) return false;
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
  const p = (async () => {
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
    const db = await openIndexCacheDB();
    if (!db) return false;
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) {
      try { db.close(); } catch (_) {}
      return false;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
        tx.objectStore(INDEX_CACHE_STORE_NAME).put({
          cacheKey,
          resourceCacheIdentity: cacheKey,
          schema: RU_MORPH_CACHE_SCHEMA,
          buffer,
          compressedBytes: Number(compressedBytes) || 0,
          savedAt: Date.now()
        });
        tx.oncomplete = () => {
          try { db.close(); } catch (_) {}
          resolve(true);
        };
        tx.onerror = () => {
          try { db.close(); } catch (_) {}
          resolve(false);
        };
      } catch (_) {
        try { db.close(); } catch (_) {}
        resolve(false);
      }
    });
  })();
  return trackIdbWritePromise(p);
}

function loadRuMorph() {
  if (ruMorphPromise) {
    return ruMorphPromise;
  }

  ruMorphPromise = (async () => {
    if (
      typeof fetch !== 'function' ||
      typeof chrome === 'undefined' ||
      !chrome.runtime ||
      !chrome.runtime.getURL ||
      typeof ENGINE.parseRuMorphBuffer !== 'function'
    ) {
      return;
    }
    try {
      const cached = await readRuMorphFromIDB(RU_MORPH_CACHE_KEY);
      if (cached && cached.buffer) {
        const parsedCached = ENGINE.parseRuMorphBuffer(cached.buffer);
        if (parsedCached) {
          ruMorph = parsedCached;
          ruMorphBytes = Number(cached.compressedBytes) || 0;
          ruMorphFromCache = true;
          debugLog(
            `[T9] Морфопакет RU из IDB: сущ. ${parsedCached.nounLemmaCount}, прил. ${parsedCached.adjLemmaCount}, основ гл. ${parsedCached.verbStemCount}`
          );
          return;
        }
      }

      const item = await fetchBinaryGz(RU_MORPH_PATH);
      if (!item || !item.buffer) return;
      const parsed = ENGINE.parseRuMorphBuffer(item.buffer);
      if (!parsed) {
        debugError('Некорректный формат data/ru_morph.bin.gz');
        return;
      }
      ruMorph = parsed;
      ruMorphBytes = Number(item.compressedBytes) || 0;
      ruMorphFromCache = false;
      const morphWriteEpoch = storageResetEpoch;
      writeRuMorphToIDB(RU_MORPH_CACHE_KEY, item.buffer, ruMorphBytes, morphWriteEpoch).catch(() => {});
      debugLog(
        `[T9] Морфопакет RU загружен: сущ. ${parsed.nounLemmaCount}, прил. ${parsed.adjLemmaCount}, основ гл. ${parsed.verbStemCount}`
      );
    } catch (err) {
      debugError('Не удалось загрузить морфопакет RU:', err);
    }
  })();

  return ruMorphPromise;
}

async function readNeuralLmFromIDB(cacheKey) {
  if (!cacheKey) return null;
  const db = await openIndexCacheDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readonly');
      const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const val = req.result || null;
        try { db.close(); } catch (_) {}
        if (
          val &&
          val.cacheKey === cacheKey &&
          val.resourceCacheIdentity === cacheKey &&
          val.schema === NEURAL_LM_CACHE_SCHEMA &&
          val.buffer &&
          typeof val.buffer.byteLength === 'number' &&
          val.buffer.byteLength >= 48
        ) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(null);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(null);
    }
  });
}

async function writeNeuralLmToIDB(cacheKey, buffer, compressedBytes, expectedEpoch) {
  if (!cacheKey) return false;
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
  const p = (async () => {
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
    const db = await openIndexCacheDB();
    if (!db) return false;
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) {
      try { db.close(); } catch (_) {}
      return false;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
        tx.objectStore(INDEX_CACHE_STORE_NAME).put({
          cacheKey,
          resourceCacheIdentity: cacheKey,
          schema: NEURAL_LM_CACHE_SCHEMA,
          buffer,
          compressedBytes: Number(compressedBytes) || 0,
          savedAt: Date.now()
        });
        tx.oncomplete = () => {
          try { db.close(); } catch (_) {}
          resolve(true);
        };
        tx.onerror = () => {
          try { db.close(); } catch (_) {}
          resolve(false);
        };
      } catch (_) {
        try { db.close(); } catch (_) {}
        resolve(false);
      }
    });
  })();
  return trackIdbWritePromise(p);
}

function loadNeuralLm() {
  if (neuralLmPromise) {
    return neuralLmPromise;
  }

  neuralLmPromise = (async () => {
    if (
      typeof fetch !== 'function' ||
      typeof chrome === 'undefined' ||
      !chrome.runtime ||
      !chrome.runtime.getURL ||
      typeof ENGINE.parseNeuralLmBuffer !== 'function'
    ) {
      return;
    }
    const startedAt = performance.now();
    try {
      const cached = await readNeuralLmFromIDB(NEURAL_LM_CACHE_KEY);
      if (cached && cached.buffer) {
        const parseStartedAt = performance.now();
        const parsedCached = ENGINE.parseNeuralLmBuffer(cached.buffer);
        if (parsedCached) {
          neuralLm = parsedCached;
          semanticEmbeddings =
            typeof ENGINE.createSemanticViewFromNeuralLm === 'function'
              ? ENGINE.createSemanticViewFromNeuralLm(parsedCached)
              : null;
          neuralLmBytes = Number(cached.compressedBytes) || 0;
          neuralLmFromCache = true;
          neuralLmLoadMs = performance.now() - parseStartedAt;
          debugLog(
            `[T9] Нейрореранкер из IDB: ${parsedCached.vocabSize} слов (RU: ${parsedCached.ruCount}, EN: ${parsedCached.enCount}, dim=${parsedCached.dim}) за ${neuralLmLoadMs.toFixed(1)} мс`
          );
          return;
        }
      }

      const fetchStartedAt = performance.now();
      const item = await fetchBinaryGz(NEURAL_LM_PATH);
      if (!item || !item.buffer) return;
      const parsed = ENGINE.parseNeuralLmBuffer(item.buffer);
      if (!parsed) {
        debugError('Некорректный формат data/neural_lm.bin.gz');
        return;
      }
      neuralLm = parsed;
      semanticEmbeddings =
        typeof ENGINE.createSemanticViewFromNeuralLm === 'function'
          ? ENGINE.createSemanticViewFromNeuralLm(parsed)
          : null;
      neuralLmBytes = Number(item.compressedBytes) || 0;
      neuralLmFromCache = false;
      neuralLmLoadMs = performance.now() - fetchStartedAt;
      const neuralWriteEpoch = storageResetEpoch;
      writeNeuralLmToIDB(NEURAL_LM_CACHE_KEY, item.buffer, neuralLmBytes, neuralWriteEpoch).catch(() => {});
      debugLog(
        `[T9] Нейрореранкер загружен: ${parsed.vocabSize} слов (RU: ${parsed.ruCount}, EN: ${parsed.enCount}, dim=${parsed.dim}) за ${neuralLmLoadMs.toFixed(1)} мс`
      );
    } catch (err) {
      debugError('Не удалось загрузить нейрореранкер:', err);
    }
  })();

  return neuralLmPromise;
}

function openIndexCacheDB() {
  if (typeof indexedDB === 'undefined' || !indexedDB || typeof indexedDB.open !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(INDEX_CACHE_DB_NAME, INDEX_CACHE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (db && !db.objectStoreNames.contains(INDEX_CACHE_STORE_NAME)) {
          db.createObjectStore(INDEX_CACHE_STORE_NAME, { keyPath: 'cacheKey' });
        }
      };
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

async function readIndexSnapshotFromIDB(cacheKey) {
  if (!cacheKey) return null;
  const db = await openIndexCacheDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readonly');
      const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const val = req.result || null;
        try { db.close(); } catch (_) {}
        if (
          val &&
          val.cacheKey === cacheKey &&
          val.resourceCacheIdentity === cacheKey &&
          val.schema === INDEX_SNAPSHOT_SCHEMA &&
          Array.isArray(val.words) &&
          val.words.length > 0 &&
          val.sortedIndices &&
          val.freqs &&
          val.wordLangIdx
        ) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(null);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(null);
    }
  });
}

async function writeIndexSnapshotToIDB(cacheKey, payload, expectedEpoch) {
  if (!cacheKey) return false;
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
  const p = (async () => {
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
    const db = await openIndexCacheDB();
    if (!db) return false;
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) {
      try { db.close(); } catch (_) {}
      return false;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
        store.put({ ...payload, cacheKey, resourceCacheIdentity: cacheKey, schema: INDEX_SNAPSHOT_SCHEMA, savedAt: Date.now() });
        tx.oncomplete = () => {
          try { db.close(); } catch (_) {}
          resolve(true);
        };
        tx.onerror = () => {
          try { db.close(); } catch (_) {}
          resolve(false);
        };
      } catch (_) {
        try { db.close(); } catch (_) {}
        resolve(false);
      }
    });
  })();
  return trackIdbWritePromise(p);
}

async function clearIndexSnapshotsIDB() {
  if (typeof indexedDB === 'undefined' || !indexedDB || typeof indexedDB.open !== 'function') {
    return { ok: true, skipped: true, cleared: false };
  }
  const db = await openIndexCacheDB();
  if (!db) {
    return { ok: false, cleared: false, error: 'Failed to open IndexedDB cache' };
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
      tx.objectStore(INDEX_CACHE_STORE_NAME).clear();
      tx.oncomplete = () => {
        try { db.close(); } catch (_) {}
        resolve({ ok: true, cleared: true });
      };
      tx.onerror = () => {
        const errMsg = tx.error ? String(tx.error) : 'IndexedDB clear transaction failed';
        try { db.close(); } catch (_) {}
        resolve({ ok: false, cleared: false, error: errMsg });
      };
      tx.onabort = () => {
        const errMsg = tx.error ? String(tx.error) : 'IndexedDB clear transaction aborted';
        try { db.close(); } catch (_) {}
        resolve({ ok: false, cleared: false, error: errMsg });
      };
    } catch (err) {
      try { db.close(); } catch (_) {}
      resolve({ ok: false, cleared: false, error: String(err) });
    }
  });
}

async function loadDictionaries(targetLangIds, gen) {
  const startedAt = performance.now();
  const cleanIds = REGISTRY.normalizeEnabledLanguages(targetLangIds);
  const activeLangs = REGISTRY.getActiveLanguages(cleanIds);
  const snapshotKey = indexResourceCacheKey(activeLangs);

  const onSymSpellComplete = (completedIdx) => {
    if (completedIdx._cancelled || (typeof gen === 'number' && gen !== indexGeneration)) {
      return;
    }
    invalidateQueryCache();
    debugLog(
      `[T9] SymSpell индекс готов (${cleanIds.join(',')}): ${completedIdx.delMap.size} ключей, CPU: ${completedIdx.symSpellCpuMs.toFixed(1)} мс, wall: ${completedIdx.symSpellWallMs.toFixed(1)} мс`
    );
  };

  // Попытка быстрого пробуждения Service Worker из IndexedDB без повторной распаковки .gz и сортировок.
  const cachedSnap = await readIndexSnapshotFromIDB(snapshotKey);
  if (cachedSnap) {
    const cacheReadMs = performance.now() - startedAt;
    const index = buildSearchIndex(
      {
        _isSnapshot: true,
        words: cachedSnap.words,
        norms: cachedSnap.norms,
        freqs: cachedSnap.freqs,
        wordLangIdx: cachedSnap.wordLangIdx,
        sortedIndices: cachedSnap.sortedIndices
      },
      activeLangs,
      null,
      {
        asyncSymSpell: true,
        hotSymSpell: true,
        symSpellChunkSize: SYMSPELL_CHUNK_SIZE,
        onSymSpellComplete
      }
    );
    activeBuildingIndex = index;
    index.activeLangIds = cleanIds.slice();
    index.activeLangSet = new Set(cleanIds);
    index.activeLangs = activeLangs;
    index.langCounts = cachedSnap.langCounts || Object.create(null);
    index.dictBytes = cachedSnap.dictBytes || 0;
    index.dictBytesByLang = cachedSnap.dictBytesByLang || Object.create(null);
    index.ruWords = index.langCounts.ru || 0;
    index.enWords = index.langCounts.en || 0;
    index.decompressMs = cacheReadMs;
    index.loadTimeMs = performance.now() - startedAt;
    index.loadedFromCache = true;

    debugLog(
      `[T9] Индекс восстановлен из IndexedDB (${cleanIds.join(',')}): ${index.totalWords} слов за ${index.loadTimeMs.toFixed(1)} мс (чтение IDB: ${cacheReadMs.toFixed(1)} мс, горячее ядро SymSpell готово)`
    );
    return index;
  }

  const [modernOverlay, ...fetched] = await Promise.all([
    fetchModernDictOverlay(),
    ...activeLangs.map((lang) => fetchDictionaryText(lang.dictPath))
  ]);
  const decompressMs = performance.now() - startedAt;

  const collector = ENGINE.createDictionaryCollector(activeLangs);
  const langCounts = Object.create(null);
  const dictBytesByLang = Object.create(null);
  let totalDictBytes = 0;

  for (let i = 0; i < activeLangs.length; i += 1) {
    const lang = activeLangs[i];
    const item = fetched[i] || { text: '', compressedBytes: 0 };

    const overlayObj = modernOverlay && modernOverlay[lang.id];
    let overlayMap = null;
    if (overlayObj && typeof overlayObj === 'object') {
      const overlayWords = Object.keys(overlayObj);
      if (overlayWords.length > 0) {
        overlayMap = new Map();
        for (let j = 0; j < overlayWords.length; j += 1) {
          const w = String(overlayWords[j] || '').trim().toLowerCase();
          const f = Number(overlayObj[overlayWords[j]]);
          if (w && Number.isFinite(f) && f > 0 && lang.wordPattern.test(w)) {
            overlayMap.set(w, Math.round(f));
          }
        }
      }
    }

    parseDictionaryText(item.text, lang.wordPattern, collector, lang.id, null, {
      trustedClean: true,
      overlayMap
    });

    if (overlayMap && overlayMap.size > 0) {
      for (const [w, f] of overlayMap.entries()) {
        collector.words.push(w);
        collector.freqs.push(f);
        collector.langSlots.push(i);
        collector.counts[i] += 1;
      }
    }

    langCounts[lang.id] = collector.counts[i] || 0;
    dictBytesByLang[lang.id] = item.compressedBytes || 0;
    totalDictBytes += dictBytesByLang[lang.id];
  }

  const index = buildSearchIndex(collector, activeLangs, null, {
    asyncSymSpell: true,
    hotSymSpell: true,
    symSpellChunkSize: SYMSPELL_CHUNK_SIZE,
    onSymSpellComplete
  });
  activeBuildingIndex = index;
  index.activeLangIds = cleanIds.slice();
  index.activeLangSet = new Set(cleanIds);
  index.activeLangs = activeLangs;
  index.langCounts = langCounts;
  index.dictBytes = totalDictBytes;
  index.dictBytesByLang = dictBytesByLang;
  index.ruWords = langCounts.ru || 0;
  index.enWords = langCounts.en || 0;
  index.decompressMs = decompressMs;
  index.loadTimeMs = performance.now() - startedAt;
  index.loadedFromCache = false;

  // Асинхронно сохраняем снапшот в IndexedDB (без дублирующего norms — он быстро восстанавливается при пробуждении).
  const snapWriteEpoch = storageResetEpoch;
  // If the overlay fetch failed, do not persist a partial index under a
  // valid complete-resource identity. Retry from packaged bytes next startup.
  if (modernOverlay !== null) writeIndexSnapshotToIDB(
    snapshotKey,
    {
      words: index.words,
      freqs: index.freqs,
      wordLangIdx: index.wordLangIdx,
      sortedIndices: index.sortedIndices,
      langCounts,
      dictBytes: totalDictBytes,
      dictBytesByLang
    },
    snapWriteEpoch
  ).catch(() => {});

  debugLog(
    `[T9] Базовый индекс готов (${cleanIds.join(',')}): ${index.totalWords} слов (RU: ${index.ruWords}, EN: ${index.enWords}), распаковка: ${index.decompressMs.toFixed(1)} мс, базовый старт: ${index.loadTimeMs.toFixed(1)} мс (горячее ядро SymSpell готово, остаток фоном)`
  );

  return index;
}

async function rebuildActiveIndex(targetIds) {
  const cleanIds = REGISTRY.normalizeEnabledLanguages(targetIds);
  const langKey = cleanIds.join(',');
  const gen = ++indexGeneration;
  activeLanguageIds = cleanIds;

  if (activeBuildingIndex) {
    activeBuildingIndex._cancelled = true;
  }
  if (searchIndex) {
    searchIndex._cancelled = true;
  }
  invalidateQueryCache();

  const p = loadDictionaries(cleanIds, gen)
    .then((idx) => {
      if (gen === indexGeneration) {
        searchIndex = idx;
      } else {
        idx._cancelled = true;
      }
      return searchIndex || idx;
    })
    .catch((err) => {
      if (gen === indexGeneration && indexPromise === p) {
        indexPromise = null;
        indexPromiseLangKey = '';
      }
      throw err;
    });

  indexPromise = p;
  indexPromiseLangKey = langKey;
  return p;
}

async function ensureReady() {
  await Promise.all([
    loadUserData(),
    loadStarterBigrams(),
    loadCorpusNgrams(),
    loadSlangDict(),
    loadRuMorph(),
    loadNeuralLm()
  ]);
  const desiredKey = activeLanguageIds.join(',');
  if (!indexPromise || indexPromiseLangKey !== desiredKey) {
    return rebuildActiveIndex(activeLanguageIds);
  }
  const idx = await indexPromise;
  if (activeLanguageIds.join(',') !== desiredKey) {
    return ensureReady();
  }
  return idx;
}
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
    // Never fall back to writing defaults after a failed read.
    migrateInstalledSettings().catch(() => {
      console.warn('T9: settings migration incomplete');
    }).then(showDisclosureIfNeeded);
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
      migrationSettingsRevision += 1;
      bgSettings = SETTINGS_MOD.mergeSettings({ ...bgSettings, ...settingsPatch });
      invalidateQueryCache();
    }

    if (Object.keys(disclosureKeys).some(k => changes[k])) invalidateDisclosure();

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
// A preference alone (including a legacy true) is never a grant.
// Publish the matching commit only AFTER reading back the staged receipt.
// A worker lost between those writes leaves a closed gate on the next boot.
const disclosureKeys = {
  privacyDisclosureDecision: null, privacyDisclosureCommit: null, storeOriginalWords: null
};
let disclosureEpoch = 0;
let disclosureBusy = 0;
let disclosureFailed = false;
let disclosureSnapshot = null;

function verifiedDisclosure(items) {
  const d = items?.privacyDisclosureDecision;
  if (!d || Array.isArray(d) || Object.keys(d).length !== 6 ||
      d.schema !== 1 || d.revision !== 1 ||
      !['basic', 'personal', 'later'].includes(d.mode) ||
      typeof d.page !== 'boolean' || typeof d.privateWindows !== 'boolean' ||
      typeof d.token !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(d.token) ||
      d.token !== items.privacyDisclosureCommit ||
      items.storeOriginalWords !== (d.mode === 'personal')) return null;
  return d;
}

function invalidateDisclosure() {
  disclosureEpoch++;
  disclosureSnapshot = null;
  applyWordStoragePreference(false);
  incognitoIgnoredByScope.clear();
  incognitoSuppressedWordsByScope.clear();
  incognitoSuppressedPairsByScope.clear();
  clearAllQueryContextCaches();
}

async function readDisclosure() {
  const epoch = disclosureEpoch;
  const items = await readProfileStorage(disclosureKeys);
  if (epoch !== disclosureEpoch || !items ||
      Object.keys(disclosureKeys).some(k => !Object.hasOwn(items, k))) throw Error('Disclosure read failed');
  const decision = disclosureFailed ? null : verifiedDisclosure(items);
  disclosureSnapshot = decision;
  applyWordStoragePreference(decision?.mode === 'personal');
  return decision;
}

function disclosureState(d, sender) {
  const privateWindow = isIncognitoSender(sender);
  const active = Boolean(d && d.mode !== 'later' && (!privateWindow || d.privateWindows));
  const result = { ok: true, active, token: active ? d.token : '', page: active && d.page };
  if (isTrustedAdminSender(sender)) {
    result.mode = d?.mode || 'pending';
    result.expected = d?.token || '';
    result.privateWindows = Boolean(d?.privateWindows);
    result.readOnly = privateWindow;
    result.storeOriginalWords = active && d.mode === 'personal';
  }
  return result;
}

function isDisclosureWriter(sender) {
  return isTrustedAdminSender(sender) && !isIncognitoSender(sender) &&
    sender.url.split(/[?#]/)[0] === chrome.runtime.getURL('') + 'options.html' &&
    !sender.frameId;
}

async function failDisclosure(epoch) {
  disclosureFailed = true;
  invalidateDisclosure();
  // Never restore a previous grant. Removal also works at the quota limit.
  if (epoch === storageResetEpoch) {
    try {
      if (chrome.storage.local.remove) await chrome.storage.local.remove('privacyDisclosureCommit');
      else await storageLocalSetAsync({ privacyDisclosureCommit: '' }, epoch);
    } catch (_) {}
  }
}

async function changeDisclosure(message, sender) {
  const epoch = storageResetEpoch;
  const settingsRevision = migrationSettingsRevision;
  let previous;
  try {
    previous = await readDisclosure();
  } catch (error) {
    await failDisclosure(epoch);
    throw error;
  }
  if (message.expected !== (previous?.token || '')) throw Error('Stale decision');
  // The legacy control may tighten an active policy. Granting or broadening
  // requires the separate disclosure buttons, even after an import or reset.
  const legacy = message.type === 'T9_WORD_STORAGE_POLICY';
  if (legacy && (message.storeOriginalWords !== false || previous?.mode !== 'personal')) {
    throw Error('Review disclosure');
  }
  const { mode, page, privateWindows } = legacy ? { ...previous, mode: 'basic' } : message;
  if (!['later', 'basic', 'personal'].includes(mode) ||
      typeof page !== 'boolean' || typeof privateWindows !== 'boolean') throw Error('Invalid choice');
  const decision = {
    schema: 1, revision: 1, mode, page: mode !== 'later' && page,
    privateWindows: mode !== 'later' && privateWindows, token: crypto.randomUUID()
  };
  const staged = {
    privacyDisclosureDecision: decision, storeOriginalWords: mode === 'personal',
    privacyDisclosureCommit: ''
  };
  const checkCurrent = () => {
    if (epoch !== storageResetEpoch || settingsRevision !== migrationSettingsRevision) throw Error('Superseded');
  };
  try {
    invalidateDisclosure();
    await persistVerifiedProfilePatch({ privacyDisclosureCommit: '' }, epoch);
    await Promise.allSettled([...inFlightBackgroundMessages]);
    await waitForProfileStorageWrites();
    checkCurrent();
    await persistVerifiedProfilePatch(staged, epoch);
    checkCurrent();
    await storageLocalSetAsync({ privacyDisclosureCommit: decision.token }, epoch);
    await verifyProfileStoragePatch({ ...staged, privacyDisclosureCommit: decision.token });
    checkCurrent();
    disclosureFailed = false;
    disclosureSnapshot = decision;
    applyWordStoragePreference(mode === 'personal');
    return disclosureState(decision, sender);
  } catch (error) {
    await failDisclosure(epoch);
    throw error;
  }
}

async function showDisclosureIfNeeded() {
  let decision;
  try { decision = await readDisclosure(); } catch (_) {}
  if (!decision && chrome.tabs?.create && !isIncognitoSender(null)) {
    try { await chrome.tabs.create({ url: chrome.runtime.getURL('options.html#disclosure') }); } catch (_) {}
  }
}
function isIncognitoSender(sender) {
  // Browser-provided sender metadata, not client-supplied message fields.
  return Boolean(
    (sender && (sender.incognito === true || (sender.tab && sender.tab.incognito === true))) ||
    (typeof chrome !== 'undefined' && chrome.extension && chrome.extension.inIncognitoContext === true)
  );
}

function isExtensionOwnUrlBg(rawUrl) {
  if (!rawUrl || typeof chrome === 'undefined' || !chrome.runtime ||
      typeof chrome.runtime.getURL !== 'function') return false;
  try {
    const base = chrome.runtime.getURL('');
    // URL.origin may be "null" for extension schemes; compare the browser-issued
    // extension scheme and authority, including its terminating slash.
    return /^(?:chrome-extension|moz-extension):\/\/[^/]+\/$/i.test(base) &&
      String(rawUrl).startsWith(base);
  } catch (_) {
    return false;
  }
}

function isTrustedAdminSender(sender) {
  return Boolean(sender && isExtensionOwnUrlBg(sender.url) &&
    (!sender.id || !chrome.runtime.id || sender.id === chrome.runtime.id));
}

const PROFILE_ADMIN_TYPES = new Set([
  'T9_STATS', 'T9_USER_DICT_ADD', 'T9_USER_DICT_BULK_ADD',
  'T9_USER_DICT_REMOVE', 'T9_USER_DICT_CLEAR', 'T9_IGNORED_REMOVE',
  'T9_IGNORED_CLEAR', 'T9_NGRAM_REMOVE', 'T9_NGRAMS_CLEAR',
  'T9_UNSUPPRESS_AUTOCORRECT', 'T9_CLEAR_SUPPRESSED_AUTOCORRECTS',
  'T9_CLEAR_AUTOCORRECT_LOG', 'T9_CLEAR_USAGE_METRICS', 'T9_CLEAR_TYPING_STATS',
  'T9_REMOVE_PERSONAL_KEY_PAIR', 'T9_CLEAR_STATS', 'T9_FULL_RESET', 'T9_WORD_STORAGE_POLICY'
]);

const EDITOR_TYPES = new Set([
  'T9_GET_SITE_POLICY', 'T9_QUERY', 'T9_AUTOCORRECT',
  'T9_FIX_SELECTION', 'T9_TRANSLIT_SELECTION', 'T9_FIND_LAYOUT_SPAN',
  'T9_NEXT_WORD', 'T9_LEARN_WORD', 'T9_RECORD_SELECTION',
  'T9_RECORD_DISMISSAL', 'T9_ROLLBACK_SELECTION', 'T9_COMMIT_WORD',
  'T9_IGNORED_ADD', 'T9_LOG_AUTOCORRECT', 'T9_MARK_AUTOCORRECT_UNDO',
  'T9_SUPPRESS_AUTOCORRECT', 'T9_REPORT_LATENCY', 'T9_RECORD_USAGE_EVENT',
  'T9_REPORT_TYPING_STATS'
]);

let profileMaintenanceQueue = Promise.resolve();
let pendingProfileMaintenance = 0;
const inFlightBackgroundMessages = new Set();

function isIncognitoWebSender(sender) {
  return isIncognitoSender(sender) && !isExtensionOwnUrlBg(sender && sender.url);
}

function getSiteKeyFromUrlBg(rawUrl) {
  if (!rawUrl) return '';
  try {
    const url = new URL(rawUrl);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.hostname.toLowerCase().replace(/^www\./, '');
    }
    if (url.protocol === 'file:') {
      return 'local-file';
    }
    return '';
  } catch (_) {
    return '';
  }
}

function matchesAnySitePatternBg(siteKey, patterns) {
  if (!siteKey || !Array.isArray(patterns)) return false;
  for (let i = 0; i < patterns.length; i += 1) {
    if (SETTINGS_MOD.matchSitePattern(siteKey, patterns[i])) return true;
  }
  return false;
}

function isSiteKeyAllowedByBgSettings(siteKey) {
  if (!bgSettings.enabled) return false;
  if (bgSettings.siteFilterMode === 'whitelist') {
    if (!siteKey) return false;
    return matchesAnySitePatternBg(siteKey, bgSettings.allowedSites);
  }
  if (siteKey && matchesAnySitePatternBg(siteKey, bgSettings.disabledSites)) {
    return false;
  }
  return true;
}

function evaluateSenderSitePolicy(sender) {
  const tabUrl = sender && sender.tab && typeof sender.tab.url === 'string' ? sender.tab.url : '';
  const frameUrl = sender && typeof sender.url === 'string' ? sender.url : '';
  const isSubframe = Boolean(sender && typeof sender.frameId === 'number' && sender.frameId > 0);
  if (isExtensionOwnUrlBg(tabUrl) || (!tabUrl && isExtensionOwnUrlBg(frameUrl))) {
    return { allowed: true, topAllowed: true, frameAllowed: true, isSubframe };
  }
  const topKey = getSiteKeyFromUrlBg(tabUrl);
  const frameKey = getSiteKeyFromUrlBg(frameUrl);
  if (!topKey && !frameKey) {
    return { allowed: true, topAllowed: true, frameAllowed: true, isSubframe };
  }
  const topAllowed = topKey ? isSiteKeyAllowedByBgSettings(topKey) : true;
  const frameAllowed = frameKey ? isSiteKeyAllowedByBgSettings(frameKey) : topAllowed;
  return {
    allowed: topAllowed && frameAllowed,
    topAllowed,
    frameAllowed,
    isSubframe
  };
}

if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onRemoved && typeof chrome.tabs.onRemoved.addListener === 'function') {
  chrome.tabs.onRemoved.addListener((tabId) => {
    if (typeof tabId === 'number') {
      clearIncognitoScope(`tab:${tabId}`);
    }
  });
}
if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onReplaced && typeof chrome.tabs.onReplaced.addListener === 'function') {
  chrome.tabs.onReplaced.addListener((_addedTabId, removedTabId) => {
    if (typeof removedTabId === 'number') clearIncognitoScope(`tab:${removedTabId}`);
  });
}

// Only extension-owned pages can read or administer the full profile. Content
// scripts keep their existing editor operations. Serialize explicit profile edits
// after already-dispatched requests; reject new editor operations while an edit
// is in progress rather than allowing a stale undo/write to resurrect data.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;
  const admin = PROFILE_ADMIN_TYPES.has(message.type);
  const trusted = isTrustedAdminSender(sender);
  const preference = message.type === 'T9_WORD_STORAGE_POLICY';
  const decisionWrite = message.type === 'T9_DISCLOSURE_CHOOSE' ||
    (preference && Object.hasOwn(message, 'storeOriginalWords'));
  const reset = message.type === 'T9_FULL_RESET';
  if ((admin && !trusted) || (decisionWrite && !isDisclosureWriter(sender)) ||
      (reset && isIncognitoSender(sender))) {
    sendResponse({ ok: false, reason: 'forbidden_sender' });
    return false;
  }
  if (message.type === 'T9_DISCLOSURE_STATE' || (preference && !decisionWrite)) {
    // A storage event can arrive before the writer has finished verification.
    profileMaintenanceQueue.then(readDisclosure)
      .then(d => sendResponse(disclosureState(d, sender)))
      .catch(() => sendResponse({ ok: false, reason: 'disclosure_unavailable' }));
    return true;
  }
  if (!admin && !decisionWrite && !EDITOR_TYPES.has(message.type)) return false;
  const manual = message.type === 'T9_IGNORED_ADD' || message.type === 'T9_SUPPRESS_AUTOCORRECT';
  const editor = !admin && !decisionWrite && !(manual && trusted);
  const maintenance = decisionWrite || (admin && message.type !== 'T9_STATS') ||
    (!isIncognitoWebSender(sender) && manual);
  const blocked = { ok: false, blocked: true, reason: 'disclosure_required', allowed: false };
  const epoch = disclosureEpoch;
  const current = () => !editor || (!disclosureBusy && !disclosureFailed && epoch === disclosureEpoch);

  async function dispatch() {
    if (editor) {
      const d = disclosureSnapshot || await readDisclosure();
      if (!current() || !d || d.mode === 'later' || message.disclosureToken !== d.token ||
          (isIncognitoSender(sender) && !d.privateWindows)) return blocked;
    }
    return new Promise(resolve => {
      if (handleBackgroundMessage(message, sender, result => resolve(current() ? result : blocked), current) === false) {
        resolve({ ok: false, reason: 'unhandled' });
      }
    });
  }

  if (decisionWrite || reset) {
    if (disclosureBusy) {
      sendResponse({ ok: false, reason: 'profile_maintenance' });
      return false;
    }
    disclosureBusy++;
  }
  if (maintenance) {
    pendingProfileMaintenance++;
    profileMaintenanceQueue = profileMaintenanceQueue.then(async () => {
      try {
        if (decisionWrite) return await changeDisclosure(message, sender);
        await Promise.allSettled([...inFlightBackgroundMessages]);
        await waitForProfileStorageWrites();
        return await dispatch();
      } catch (_) {
        return { ok: false, error: 'Profile operation failed' };
      } finally {
        if (decisionWrite || reset) disclosureBusy--;
        pendingProfileMaintenance--;
      }
    });
    profileMaintenanceQueue.then(sendResponse).catch(() => {});
    return true;
  }
  if (pendingProfileMaintenance) {
    sendResponse({ ok: false, reason: 'profile_maintenance' });
    return false;
  }
  const pending = dispatch().catch(() => blocked);
  inFlightBackgroundMessages.add(pending);
  pending.then(result => {
    inFlightBackgroundMessages.delete(pending);
    sendResponse(result);
  }).catch(() => {});
  return true;
});

function handleBackgroundMessage(message, sender, sendResponse, current) {
  const incognito = isIncognitoSender(sender);
  const incognitoWeb = isIncognitoWebSender(sender);

  if (message.type === 'T9_GET_SITE_POLICY') {
    loadUserData()
      .then(() => {
        if (!current()) return sendResponse({ ok: false });
        const policy = evaluateSenderSitePolicy(sender);
        sendResponse({
          ok: true,
          allowed: policy.allowed,
          topAllowed: policy.topAllowed,
          frameAllowed: policy.frameAllowed,
          isSubframe: policy.isSubframe,
          incognito
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, allowed: false, topAllowed: false, frameAllowed: false, incognito, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_QUERY') {
    const readyStartedAt = performance.now();
    ensureReady()
      .then(async (index) => {
        if (!current()) return sendResponse({ ok: false });
        const readyWaitMs = performance.now() - readyStartedAt;
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', suggestions: [], autocorrect: null, tookMs: 0 });
          return;
        }
        if (message.waitSymSpell && index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
          if (!current()) return sendResponse({ ok: false });
        }
        const res = runWithIncognitoOverrides(sender, index, () =>
          querySuggestions(index, message.prefix, message.limit, {
            prevWord: message.prevWord,
            prev2Word: message.prev2Word,
            prev3Word: message.prev3Word,
            prev4Word: message.prev4Word,
            leftContext: message.leftContext,
            prevPunct: message.prevPunct,
            prevClauseWord: message.prevClauseWord,
            isBOS: message.isBOS,
            sessionWords: message.sessionWords,
            fullWord: message.fullWord,
            topicWords: message.topicWords,
            allowAutocorrect: message.allowAutocorrect,
            allowTypos: message.allowTypos,
            allowLayout: message.allowLayout,
            autoYo: message.autoYo,
            yoMode: message.yoMode,
            minAutocorrectLength: message.minAutocorrectLength,
            aggressiveness: message.aggressiveness,
            keyboardProximity: message.keyboardProximity,
            adaptiveAutocorrect: message.adaptiveAutocorrect,
            hyphenSupport: message.hyphenSupport,
            ignoreUppercase: message.ignoreUppercase,
            protectSlang: message.protectSlang,
            translitSuggestions: message.translitSuggestions,
            semanticRerank: message.semanticRerank,
            neuralRerank: message.neuralRerank,
            siteHost: message.siteHost,
            siteStyleAdaptation: message.siteStyleAdaptation,
            ghostCompose: message.ghostCompose,
            priorityLanguage: message.priorityLanguage,
            layoutDirection: message.layoutDirection,
            nowMs: message.nowMs,
            disabledScorers: message.disabledScorers
          })
        );
        if (!incognito) {
          recordEngineLatency(res && res.tookMs);
          recordUsageLatencyStage('ready', readyWaitMs, 'T9_QUERY');
          recordUsageLatencyStage('engine', res && res.tookMs, 'T9_QUERY', Boolean(res && res.cached));
        }
        if (!incognito) debugLog('T9_QUERY', 'suggestionCount:', Array.isArray(res.suggestions) ? res.suggestions.length : 0, 'hasAutocorrect:', Boolean(res.autocorrect));
        sendResponse(res);
      })
      .catch((err) => {
        if (!incognito) debugError('Ошибка поиска T9_QUERY');
        sendResponse({ ok: false, suggestions: [], autocorrect: null, tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_AUTOCORRECT') {
    const readyStartedAt = performance.now();
    ensureReady()
      .then(async (index) => {
        if (!current()) return sendResponse({ ok: false });
        const readyWaitMs = performance.now() - readyStartedAt;
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', autocorrect: null, tookMs: 0 });
          return;
        }
        if (message.waitSymSpell && index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
          if (!current()) return sendResponse({ ok: false });
        }
        const res = runWithIncognitoOverrides(sender, index, () =>
          queryAutocorrectOnly(index, message.word, {
            prevWord: message.prevWord,
            prev2Word: message.prev2Word,
            prev3Word: message.prev3Word,
            prev4Word: message.prev4Word,
            leftContext: message.leftContext,
            prevPunct: message.prevPunct,
            prevClauseWord: message.prevClauseWord,
            isBOS: message.isBOS,
            sessionWords: message.sessionWords,
            topicWords: message.topicWords,
            allowTypos: message.allowTypos,
            allowLayout: message.allowLayout,
            autoYo: message.autoYo,
            yoMode: message.yoMode,
            minAutocorrectLength: message.minAutocorrectLength,
            aggressiveness: message.aggressiveness,
            keyboardProximity: message.keyboardProximity,
            adaptiveAutocorrect: message.adaptiveAutocorrect,
            hyphenSupport: message.hyphenSupport,
            ignoreUppercase: message.ignoreUppercase,
            protectSlang: message.protectSlang,
            translitSuggestions: message.translitSuggestions,
            semanticRerank: message.semanticRerank,
            neuralRerank: message.neuralRerank,
            siteHost: message.siteHost,
            siteStyleAdaptation: message.siteStyleAdaptation,
            ghostCompose: message.ghostCompose,
            priorityLanguage: message.priorityLanguage,
            layoutDirection: message.layoutDirection,
            nowMs: message.nowMs,
            disabledScorers: message.disabledScorers
          })
        );
        if (!incognito) {
          recordEngineLatency(res && res.tookMs);
          recordUsageLatencyStage('ready', readyWaitMs, 'T9_AUTOCORRECT');
          recordUsageLatencyStage('engine', res && res.tookMs, 'T9_AUTOCORRECT', Boolean(res && res.cached));
        }
        if (!incognito) debugLog('T9_AUTOCORRECT', 'hasAutocorrect:', Boolean(res.autocorrect));
        sendResponse(res);
      })
      .catch((err) => {
        sendResponse({ ok: false, autocorrect: null, tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_FIX_SELECTION') {
    ensureReady()
      .then(async (index) => {
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', fixedText: String(message.text || ''), changedCount: 0 });
          return;
        }
        if (index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
          if (!current()) return sendResponse({ ok: false });
        }
        const startedAt = performance.now();
        const result = runWithIncognitoOverrides(sender, index, () =>
          fixSelectedText(index, message.text, {
            allowTypos: message.allowTypos,
            allowLayout: message.allowLayout,
            autoYo: message.autoYo,
            yoMode: message.yoMode,
            minAutocorrectLength: message.minAutocorrectLength,
            aggressiveness: message.aggressiveness,
            keyboardProximity: message.keyboardProximity,
            adaptiveAutocorrect: message.adaptiveAutocorrect,
            hyphenSupport: message.hyphenSupport,
            ignoreUppercase: message.ignoreUppercase,
            ignoreWordsWithDigits: message.ignoreWordsWithDigits,
            protectSlang: message.protectSlang,
            translitSuggestions: message.translitSuggestions,
            semanticRerank: message.semanticRerank,
            neuralRerank: message.neuralRerank,
            siteHost: message.siteHost,
            siteStyleAdaptation: message.siteStyleAdaptation,
            ghostCompose: message.ghostCompose,
            priorityLanguage: message.priorityLanguage,
            layoutDirection: message.layoutDirection,
            smartRussianCommas: message.smartRussianCommas,
            typographySpaces: message.typographySpaces,
            typographyQuotes: message.typographyQuotes,
            typographyEllipsis: message.typographyEllipsis,
            typographyDash: message.typographyDash,
            typographyRanges: message.typographyRanges,
            punctuationOnly: Boolean(message.punctuationOnly),
            enabledLanguages: message.enabledLanguages,
            sessionWords: message.sessionWords
          })
        );
        sendResponse({
          ok: true,
          fixedText: result.fixedText,
          changedCount: result.changedCount,
          edits: Array.isArray(result.edits) ? result.edits : [],
          tookMs: performance.now() - startedAt
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, fixedText: String(message.text || ''), changedCount: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_TRANSLIT_SELECTION') {
    ensureReady()
      .then(async (index) => {
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', transliteratedText: String(message.text || ''), changedCount: 0 });
          return;
        }
        if (index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
          if (!current()) return sendResponse({ ok: false });
        }
        const startedAt = performance.now();
        const result = runWithIncognitoOverrides(sender, index, () =>
          ENGINE.transliterateTextToRu(
            index,
            message.text,
            {
              yoMode: message.yoMode,
              hyphenSupport: message.hyphenSupport,
              protectSlang: message.protectSlang
            },
            getEngineContext()
          )
        );
        sendResponse({
          ok: true,
          transliteratedText: result.transliteratedText,
          changedCount: result.changedCount,
          tookMs: performance.now() - startedAt
        });
      })
      .catch((err) => {
        sendResponse({
          ok: false,
          transliteratedText: String(message.text || ''),
          changedCount: 0,
          error: String(err)
        });
      });
    return true;
  }

  if (message.type === 'T9_FIND_LAYOUT_SPAN') {
    ensureReady()
      .then((index) => {
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', startIdx: -1 });
          return;
        }
        const startIdx = runWithIncognitoOverrides(sender, index, () =>
          findLayoutSwitchStart(
            index,
            String(message.lineText || ''),
            message.layoutDirection
          )
        );
        sendResponse({ ok: true, startIdx });
      })
      .catch((err) => {
        sendResponse({ ok: false, startIdx: -1, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_NEXT_WORD') {
    const readyStartedAt = performance.now();
    ensureReady()
      .then(() => {
        if (!current()) return sendResponse({ ok: false });
        const readyWaitMs = performance.now() - readyStartedAt;
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', suggestions: [], tookMs: 0 });
          return;
        }
        const res = runWithIncognitoOverrides(sender, searchIndex, () =>
          queryNextWordSuggestions(
            message.prevWord,
            message.limit,
            message.prev2Word,
            message.topicWords,
            message.semanticRerank,
            {
              prev3Word: message.prev3Word,
              prev4Word: message.prev4Word,
              leftContext: message.leftContext,
              prevPunct: message.prevPunct,
              prevClauseWord: message.prevClauseWord,
              isBOS: message.isBOS,
              sessionWords: message.sessionWords,
              neuralRerank: message.neuralRerank,
              siteHost: message.siteHost,
              siteStyleAdaptation: message.siteStyleAdaptation,
              ghostCompose: message.ghostCompose,
              nowMs: message.nowMs,
              disabledScorers: message.disabledScorers
            }
          )
        );
        if (!incognito) {
          recordEngineLatency(res && res.tookMs);
          recordUsageLatencyStage('ready', readyWaitMs, 'T9_NEXT_WORD');
          recordUsageLatencyStage('engine', res && res.tookMs, 'T9_NEXT_WORD', Boolean(res && res.cached));
        }
        sendResponse(res);
      })
      .catch((err) => {
        sendResponse({ ok: false, suggestions: [], tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_LEARN_WORD') {
    if (incognito) {
      sendResponse({ ok: false, added: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(() => {
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, added: false, reason: 'site_disabled' });
          return;
        }
        if (!bgStoreOriginalWords) {
          sendResponse({ ok: false, added: false, reason: 'word_storage_disabled' });
          return;
        }
        if (message.source === 'undo' && !bgSettings.learnOnUndo) {
          sendResponse({ ok: false, added: false, reason: 'learn_on_undo_disabled' });
          return;
        }
        const res = addWordToUserDict(message.word, message.source || 'undo', !bgSettings.ignoreWordsWithDigits);
        sendResponse({ ok: res.added, ...res });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_RECORD_SELECTION') {
    if (incognito) {
      sendResponse({ ok: true, skipped: 'incognito' });
      return false;
    }
    ensureReady()
      .then(() => {
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, skipped: 'site_disabled' });
          return;
        }
        const actionId = message.actionId ? String(message.actionId) : '';
        if (actionId && (learningActionLedger.has(actionId) || cancelledActionIds.has(actionId))) {
          sendResponse({ ok: true, duplicate: true });
          return;
        }
        const mutations = actionId ? [] : null;
        if (bgSettings.learningEnabled && bgStoreOriginalWords) {
          const tokens = String(message.word || '').trim().split(/\s+/).filter(Boolean);
          let p2 = message.prev2Word || '';
          let p1 = message.prevWord || '';
          for (let i = 0; i < tokens.length; i += 1) {
            const tok = tokens[i];
            recordSelectionBoost(tok, mutations);
            clearDismissalsForWord(tok);
            if (p1) {
              recordBigramPair(p1, tok, mutations);
              if (p2) {
                recordTrigramTriple(p2, p1, tok, mutations);
              }
            }
            p2 = p1;
            p1 = tok;
          }
        }
        if (actionId) {
          storeLearningAction(actionId, mutations);
        }
        if (message.acceptedSuggestion !== false) {
          recordSuggestionAcceptedToStats(message.charsSaved || 0, Date.now());
          recordUsageSuggestionAccepted(message.rank, message.source);
        }
        sendResponse({ ok: true, recordedMutations: mutations ? mutations.length : undefined });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_RECORD_DISMISSAL') {
    if (incognito) {
      sendResponse({ ok: false, recorded: false, reason: 'incognito' });
      return false;
    }
    loadUserData()
      .then(() => {
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, recorded: false, reason: 'site_disabled' });
          return;
        }
        if (!message.afterUndo) recordUsageSuggestionDismissed(1);
        if (!bgSettings.learningEnabled || !bgStoreOriginalWords) {
          sendResponse({ ok: true, recorded: false, count: 0, key: '', reason: bgStoreOriginalWords ? 'learning_disabled' : 'word_storage_disabled' });
          return;
        }
        const res = recordSuggestionDismissal(message.prefix, message.word);
        sendResponse({ ok: Boolean(res && res.recorded), ...res });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_ROLLBACK_SELECTION') {
    if (incognito) {
      sendResponse({ ok: true, skipped: 'incognito' });
      return false;
    }
    ensureReady()
      .then(() => {
        if (!current()) return sendResponse({ ok: false });
        const actionId = message.actionId ? String(message.actionId) : '';
        if (actionId) {
          const rb = rollbackLearningAction(actionId);
          sendResponse({ ok: true, ...rb });
          return;
        }
        rollbackSelectionLearning(message.word, message.prevWord, message.prev2Word);
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_COMMIT_WORD') {
    if (incognito) {
      sendResponse({ ok: true, learned: false, skipped: 'incognito' });
      return false;
    }
    ensureReady()
      .then((index) => {
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, learned: false, skipped: 'site_disabled' });
          return;
        }
        const res = handleCommittedWord(
          index,
          message.word,
          message.prevWord,
          Boolean(message.skipBoostAndBigram),
          {
            prev2Word: message.prev2Word,
            learningEnabled: message.learningEnabled,
            autoLearnThreshold: message.autoLearnThreshold,
            actionId: message.actionId
          }
        );
        sendResponse({ ok: true, ...res });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_ADD') {
    if (incognitoWeb) {
      sendResponse({ ok: false, added: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        await waitForProfileStorageWrites();
        const res = addWordToUserDict(message.word, 'manual', !bgSettings.ignoreWordsWithDigits || Boolean(message.allowDigits), null, true);
        if (res.added) await persistVerifiedProfilePatch({ userDict: { ...userDict }, unknownCounts: { ...unknownCounts } });
        sendResponse({ ok: res.added, ...res, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_BULK_ADD') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        await waitForProfileStorageWrites();
        const rawList = Array.isArray(message.words) ? message.words : [];
        let addedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;
        const allowDigits = !bgSettings.ignoreWordsWithDigits || Boolean(message.allowDigits);
        for (let i = 0; i < rawList.length; i += 1) {
          const w = String(rawList[i] || '').trim().toLowerCase();
          if (!w) continue;
          if (!isLearnableWord(w, allowDigits) || isIgnoredWord(w)) {
            skippedCount += 1;
            continue;
          }
          const existing = userDict[w];
          if (existing) {
            existing.count = (Number(existing.count) || 1) + 1;
            existing.addedAt = Date.now();
            updatedCount += 1;
          } else {
            userDict[w] = { word: w, count: 1, source: 'bulk', addedAt: Date.now() };
            addedCount += 1;
          }
        }
        rebuildUserDictCache();
        invalidateQueryCache();
        await persistVerifiedProfilePatch({ userDict: { ...userDict } });
        sendResponse({ ok: true, addedCount, updatedCount, skippedCount, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_REMOVE') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        await waitForProfileStorageWrites();
        const word = String(message.word || '').trim().toLowerCase();
        delete userDict[word];
        delete unknownCounts[word];
        forgetLearningMutations((m) => isDictionaryLearningMutation(m) && m.word === word);
        rebuildUserDictCache();
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ userDict: { ...userDict }, unknownCounts: { ...unknownCounts } });
        sendResponse({ ok: true, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_CLEAR') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        await waitForProfileStorageWrites();
        userDict = Object.create(null);
        unknownCounts = Object.create(null);
        if (saveUnknownTimer) { clearTimeout(saveUnknownTimer); saveUnknownTimer = null; }
        forgetLearningMutations(isDictionaryLearningMutation);
        rebuildUserDictCache();
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ userDict: {}, unknownCounts: {} });
        sendResponse({ ok: true, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_ADD') {
    if (incognitoWeb) {
      const tempRes = addIncognitoIgnoredWord(sender, message.word);
      sendResponse({ ok: tempRes.added, ...tempRes });
      return false;
    }
    ensureReady()
      .then(async () => {
        if (!current()) return sendResponse({ ok: false });
        await waitForProfileStorageWrites();
        if (!current()) return sendResponse({ ok: false });
        const trusted = isTrustedAdminSender(sender);
        if (!bgStoreOriginalWords && !trusted) {
          sendResponse({ ok: false, added: false, reason: 'word_storage_disabled', persisted: false });
          return;
        }
        const { storagePatch, ...res } = addIgnoredWord(message.word, true);
        if (res.added) {
          forgetLearningMutations((m) => m && [m.word, m.prev, m.prev2, m.prev1, m.next].includes(res.word));
          clearAllQueryContextCaches();
          await persistVerifiedProfilePatch(storagePatch);
        }
        sendResponse({ ok: res.added, ...res, temporary: false, persisted: Boolean(res.added),
          ...(trusted ? { ignoredWords } : {}) });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_REMOVE') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        await waitForProfileStorageWrites();
        const word = String(message.word || '').trim().toLowerCase();
        delete ignoredWords[word];
        rebuildIgnoredWordsCache();
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ ignoredWords: { ...ignoredWords } });
        sendResponse({ ok: true, ignoredWords });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_CLEAR') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        await waitForProfileStorageWrites();
        ignoredWords = Object.create(null);
        rebuildIgnoredWordsCache();
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ ignoredWords: {} });
        sendResponse({ ok: true, ignoredWords });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_NGRAM_REMOVE') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        await waitForProfileStorageWrites();
        const kind = message.kind === 'trigram' ? 'trigram' : 'bigram';
        const prev = String(message.prev || '').trim().toLowerCase();
        const prev2 = String(message.prev2 || '').trim().toLowerCase();
        const next = String(message.next || '').trim().toLowerCase();

        if (kind === 'trigram') {
          if (prev2 && prev && next) {
            flatTrigrams.delete(`${prev2}\t${prev}\t${next}`);
            const nextTris = serializeTrigrams();
            rebuildTrigramCache(nextTris);
            forgetLearningMutations((m) => m && m.kind === 'trigram' &&
              m.prev2 === prev2 && m.prev1 === prev && m.next === next);
            clearAllQueryContextCaches();
            await persistVerifiedProfilePatch({ userTrigrams: nextTris });
          }
        } else if (prev && next) {
          flatBigrams.delete(`${prev}\t${next}`);
          const nextBis = serializeBigrams();
          rebuildBigramCache(nextBis);
          forgetLearningMutations((m) => m && m.kind === 'bigram' &&
            m.prev === prev && m.next === next);
          clearAllQueryContextCaches();
          await persistVerifiedProfilePatch({ userBigrams: nextBis });
        }
        sendResponse({ ok: true, userBigrams: serializeBigrams(), userTrigrams: serializeTrigrams() });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_NGRAMS_CLEAR') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        await waitForProfileStorageWrites();
        flatBigrams = new Map();
        bigramsByPrev = new Map();
        flatTrigrams = new Map();
        trigramsByPair = new Map();
        if (saveBigramsTimer) { clearTimeout(saveBigramsTimer); saveBigramsTimer = null; }
        if (saveTrigramsTimer) { clearTimeout(saveTrigramsTimer); saveTrigramsTimer = null; }
        forgetLearningMutations(isNgramLearningMutation);
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ userBigrams: [], userTrigrams: [] });
        sendResponse({ ok: true, userBigrams: [], userTrigrams: [] });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_LOG_AUTOCORRECT') {
    if (incognito) {
      sendResponse({ ok: false, entry: null, skipped: 'incognito' });
      return false;
    }
    loadUserData()
      .then(() => {
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, entry: null, skipped: 'site_disabled' });
          return;
        }
        if (!bgStoreOriginalWords) {
          // Original/replacement are used only synchronously to compute permitted
          // aggregate counters. No autocorrect history entry or derived typo pair.
          const original = String(message.original || '').trim();
          const replaced = String(message.replaced || '').trim();
          if (!original || !replaced || original === replaced || message.undoneByBackspace) {
            sendResponse({ ok: false, entry: null, skipped: 'word_storage_disabled' });
            return;
          }
          const metricId = metricTrackingId(message.id);
          if (metricId && recentAutocorrectMetricMap.has(metricId)) {
            sendResponse({ ok: true, entry: null, duplicate: true });
            return;
          }
          const timestamp = Number(message.timestamp) || Date.now();
          recordAutocorrectToStats(original, replaced, timestamp);
          recordUsageAutocorrectApplied(metricId, message.reason, false, original, replaced, timestamp);
          sendResponse({ ok: true, entry: null, skipped: 'word_storage_disabled' });
          return;
        }
        const record = appendAutocorrectLog(message);
        sendResponse({ ok: Boolean(record), entry: record });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_MARK_AUTOCORRECT_UNDO') {
    if (incognito) {
      sendResponse({
        ok: false,
        adaptive: { suppressedNow: false, undoCount: 0, key: '' },
        skipped: 'incognito'
      });
      return false;
    }
    ensureReady()
      .then(() => {
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({
            ok: false,
            adaptive: { suppressedNow: false, undoCount: 0, key: '' },
            skipped: 'site_disabled'
          });
          return;
        }
        if (!bgStoreOriginalWords) {
          const metricId = metricTrackingId(message.id);
          const rec = metricId && recentAutocorrectMetricMap.get(metricId);
          // Do not infer/change old lexical rows from an untracked undo while
          // opted out. Content undo is independent of this aggregate accounting.
          const counted = Boolean(rec && recordUsageAutocorrectUndone(metricId, rec.type, false));
          if (counted) recordAutocorrectUndoToStats('', '', rec.timestamp);
          sendResponse({ ok: counted, rolledBack: false, revertedCount: 0,
            adaptive: { suppressedNow: false, undoCount: 0, key: '' }, skipped: 'word_storage_disabled' });
          return;
        }
        const targetId = message.id ? String(message.id) : '';
        const actionId = message.actionId ? String(message.actionId) : targetId;
        if ((targetId && isAutocorrectUndoDuplicate(targetId)) || (actionId && isAutocorrectUndoDuplicate(actionId))) {
          sendResponse({
            ok: false,
            duplicate: true,
            rolledBack: false,
            adaptive: getCurrentAdaptiveState(message.original, message.replaced)
          });
          return;
        }
        if (targetId) markUndoIdProcessed(targetId);
        if (actionId && actionId !== targetId) markUndoIdProcessed(actionId);

        const updated = markAutocorrectLogUndone(
          targetId,
          message.original,
          message.replaced,
          message.reason
        );
        const rollbackRes = actionId ? rollbackLearningAction(actionId) : { rolledBack: false, revertedCount: 0 };
        const adaptive =
          bgSettings.adaptiveAutocorrect !== false
            ? recordAutocorrectUndoAdaptive(message.original, message.replaced)
            : { suppressedNow: false, undoCount: 0, key: '' };
        sendResponse({
          ok: updated || Boolean(rollbackRes.rolledBack),
          rolledBack: Boolean(rollbackRes.rolledBack),
          revertedCount: rollbackRes.revertedCount || 0,
          adaptive
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_SUPPRESS_AUTOCORRECT') {
    if (incognitoWeb) {
      const tempSup = addIncognitoSuppressedAutocorrect(
        sender,
        message.original,
        message.replaced,
        message.mode
      );
      sendResponse({
        ok: Boolean(tempSup),
        key: tempSup ? tempSup.key : '',
        temporary: true,
        persisted: false,
        scope: 'incognito'
      });
      return false;
    }
    loadUserData()
      .then(async () => {
        if (!current()) return sendResponse({ ok: false });
        await waitForProfileStorageWrites();
        if (!current()) return sendResponse({ ok: false });
        const trusted = isTrustedAdminSender(sender);
        if (!bgStoreOriginalWords && !trusted) {
          sendResponse({ ok: false, reason: 'word_storage_disabled', persisted: false });
          return;
        }
        const res = addSuppressedAutocorrect(
          message.original,
          message.replaced,
          message.mode,
          message.source,
          true
        );
        if (res) await persistVerifiedProfilePatch({ suppressedAutocorrects: { ...suppressedAutocorrects } });
        sendResponse({
          ok: Boolean(res),
          key: res ? res.key : '',
          temporary: false,
          persisted: Boolean(res),
          ...(trusted ? { suppressedAutocorrects: { ...suppressedAutocorrects } } : {})
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_UNSUPPRESS_AUTOCORRECT') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    loadUserData()
      .then(async () => {
        await waitForProfileStorageWrites();
        const removed = removeSuppressedAutocorrect(message.key, message.original, true);
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ suppressedAutocorrects: { ...suppressedAutocorrects } });
        sendResponse({
          ok: true,
          removed,
          suppressedAutocorrects: { ...suppressedAutocorrects }
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_SUPPRESSED_AUTOCORRECTS') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    loadUserData()
      .then(async () => {
        await waitForProfileStorageWrites();
        suppressedAutocorrects = Object.create(null);
        rebuildSuppressedAutocorrectsCache();
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ suppressedAutocorrects: {} });
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_AUTOCORRECT_LOG') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    loadUserData()
      .then(async () => {
        await waitForProfileStorageWrites();
        autocorrectLog = [];
        // Numeric aggregate metrics are a separate category; do not reset
        // their deduplication state merely because raw history was cleared.
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ autocorrectLog: [] });
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_REPORT_LATENCY') {
    if (!incognito && evaluateSenderSitePolicy(sender).allowed) {
      if (Array.isArray(message.entries)) {
        for (let i = 0; i < message.entries.length; i += 1) {
          const item = message.entries[i];
          if (!item || typeof item !== 'object') continue;
          const stage = item.stage === 'render' ? 'render' : 'client';
          const ms = Number(item.ms);
          if (!Number.isFinite(ms) || ms < 0 || ms >= 60000) continue;
          if (stage === 'client') recordE2ELatency(ms);
          recordUsageLatencyStage(stage, ms, item.msgType);
        }
      } else if (Array.isArray(message.samples)) {
        for (let i = 0; i < message.samples.length; i += 1) {
          recordE2ELatency(message.samples[i]);
          recordUsageLatencyStage('client', message.samples[i], message.msgType);
        }
      } else if (typeof message.sumMs === 'number' && typeof message.count === 'number' && message.count > 0) {
        // Агрегат среднего НЕ помещается в перцентильную гистограмму (D3: исключить искажение p50/p95).
        if (Number.isFinite(message.sumMs) && message.sumMs >= 0) {
          e2eLatencySumMs += message.sumMs;
          e2eLatencyCount += message.count;
        }
      } else if (typeof message.ms === 'number') {
        const stage = message.stage === 'render' ? 'render' : 'client';
        if (stage === 'client') recordE2ELatency(message.ms);
        recordUsageLatencyStage(stage, message.ms, message.msgType);
      }
    }
    sendResponse({
      ok: true,
      skipped: incognito ? 'incognito' : undefined,
      avgPingMs: e2eLatencyCount > 0 ? e2eLatencySumMs / e2eLatencyCount : 0,
      pingSampleCount: e2eLatencyCount
    });
    return false;
  }

  if (message.type === 'T9_RECORD_USAGE_EVENT') {
    if (incognito) {
      sendResponse({ ok: true, skipped: 'incognito' });
      return false;
    }
    loadUserData()
      .then(async () => {
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, skipped: 'site_disabled' });
          return;
        }
        const kind = String(message.kind || '');
        if (kind === 'suggestion_view') {
          recordSuggestionView(message.surface, message.event);
        } else if (kind === 'suggestion_shown') {
          recordUsageSuggestionShown(message.count || 1);
        } else if (kind === 'suggestion_accepted') {
          recordUsageSuggestionAccepted(message.rank, message.source);
        } else if (kind === 'suggestion_dismissed') {
          recordUsageSuggestionDismissed(message.count || 1);
        } else if (kind === 'snippet_applied') {
          recordUsageAutocorrectApplied(message.id || '', 'snippet', true);
        } else if (kind === 'snippet_undone') {
          recordUsageAutocorrectUndone(message.id || '', 'snippet', true);
        } else if (kind === 'punctuation_applied') {
          recordUsageAutocorrectApplied(message.id || '', 'punctuation', false);
        } else if (kind === 'punctuation_undone') {
          const rec = recentAutocorrectMetricMap.get(metricTrackingId(message.id));
          if (recordUsageAutocorrectUndone(message.id || '', 'punctuation', false) &&
              rec && rec.type === 'punctuation') await countPunctuationUndo(message.rule);
        } else if (kind === 'punctuation_late_edit') {
          recordUsageAutocorrectLateEdit(message.id || '', 'punctuation', '', '');
        } else if (kind === 'autocorrect_late_edit') {
          const row = bgStoreOriginalWords && message.id && autocorrectLog.find(item => item.id === message.id);
          if ((!row || (!row.undoneByBackspace && !row.lateEdited)) &&
              recordUsageAutocorrectLateEdit(message.id || '', message.reason, '', '') && row) {
            row.lateEdited = true;
            await persistAutocorrectLog();
          }
        }
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_USAGE_METRICS') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    loadUserData()
      .then(async () => {
        await waitForProfileStorageWrites();
        resetUsageMetricsState();
        engineLatencySumMs = 0;
        engineLatencyCount = 0;
        e2eLatencySumMs = 0;
        e2eLatencyCount = 0;
        await persistUsageMetricsImmediate();
        await verifyProfileStoragePatch({ usageMetrics: serializeUsageMetrics() });
        sendResponse({ ok: true, usageMetrics: computeUsageMetricsSummary() });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_REPORT_TYPING_STATS') {
    if (incognito) {
      sendResponse({ ok: true, skipped: 'incognito' });
      return false;
    }
    loadUserData()
      .then(() => {
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, skipped: 'site_disabled' });
          return;
        }
        if (message.speed) recordTypingSpeed(message.speed);
        if (bgSettings.typingSpeedEnabled && Array.isArray(message.speedBursts)) {
          for (let i = 0; i < message.speedBursts.length; i += 1) {
            const b = message.speedBursts[i];
            if (b && typeof b === 'object') {
              recordSpeedBurstToStats(b.chars, b.durationMs, b.at);
            }
          }
        }
        if (bgSettings.typingSpeedEnabled && typeof message.chars === 'number' && typeof message.durationMs === 'number') {
          recordSpeedBurstToStats(message.chars, message.durationMs, message.at);
        }
        const sugCount = Math.max(0, Math.min(20, Number(message.suggestionsAccepted) || 0));
        if (sugCount > 0) {
          const perSaved = Math.round((Number(message.charsSaved) || 0) / sugCount);
          for (let i = 0; i < sugCount; i += 1) {
            recordSuggestionAcceptedToStats(perSaved, Date.now());
          }
        }
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_TYPING_STATS') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    loadUserData()
      .then(async () => {
        await waitForProfileStorageWrites();
        typingStats = createEmptyTypingStats();
        resetUsageMetricsState();
        rebuildPersonalKeyDiscounts({ resetVersion: true });
        await persistTypingStatsImmediate();
        await persistUsageMetricsImmediate();
        clearAllQueryContextCaches();
        await verifyProfileStoragePatch({ typingStats: serializeTypingStats(), usageMetrics: serializeUsageMetrics() });
        sendResponse({
          ok: true,
          typingStats: computeTypingStatsSummary(),
          usageMetrics: computeUsageMetricsSummary()
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_REMOVE_PERSONAL_KEY_PAIR') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    loadUserData()
      .then(async () => {
        await waitForProfileStorageWrites();
        const removed = removePersonalKeyPair(message.typed, message.expected, true);
        // A retry after a failed first write must persist the already-removed
        // in-memory pair too, even if it is now absent from the RAM map.
        await persistTypingStatsImmediate();
        await verifyProfileStoragePatch({ typingStats: serializeTypingStats() });
        clearAllQueryContextCaches();
        sendResponse({
          ok: true,
          removed,
          personalKeyVersion,
          personalKeyActivePairs: personalKeyPairsCount,
          typingStats: computeTypingStatsSummary(),
          usageMetrics: computeUsageMetricsSummary()
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_STATS') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        await waitForProfileStorageWrites();
        cancelAllPendingPersistTimers();
        userBoosts = Object.create(null);
        userBoostTimestamps = Object.create(null);
        rebuildUserBoostsCache();
        unknownCounts = Object.create(null);
        flatBigrams = new Map();
        bigramsByPrev = new Map();
        flatTrigrams = new Map();
        trigramsByPair = new Map();
        suggestionDismissals = Object.create(null);
        dismissalsByPrefix = new Map();
        autocorrectLog = [];
        typingStats = createEmptyTypingStats();
        resetUsageMetricsState();
        learningActionLedger.clear();
        undoneActionIds.clear();
        cancelledActionIds.clear();
        rebuildPersonalKeyDiscounts({ resetVersion: true });
        engineLatencySumMs = 0;
        engineLatencyCount = 0;
        e2eLatencySumMs = 0;
        e2eLatencyCount = 0;
        clearAllQueryContextCaches();
        queryCache.resetStats();
        pendingSelfTypingStatsWrites += 1;
        pendingSelfUsageMetricsWrites += 1;
        try {
          await persistVerifiedProfilePatch(
            {
              userBoosts: {},
              userBoostTimestamps: {},
              unknownCounts: {},
              userBigrams: [],
              userTrigrams: [],
              suggestionDismissals: {},
              autocorrectLog: [],
              punctuationUndoCounts: {},
              typingStats: serializeTypingStats(),
              usageMetrics: serializeUsageMetrics()
            },
            storageResetEpoch
          );
        } finally {
          pendingSelfTypingStatsWrites = Math.max(0, pendingSelfTypingStatsWrites - 1);
          pendingSelfUsageMetricsWrites = Math.max(0, pendingSelfUsageMetricsWrites - 1);
        }
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_FULL_RESET') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        const res = await performFullReset();
        sendResponse(res);
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_STATS') {
    const syncAndRespond = async () => {
      await loadUserData();
      if (Array.isArray(message.enabledLanguages)) {
        const requestedIds = REGISTRY.normalizeEnabledLanguages(message.enabledLanguages);
        if (requestedIds.join(',') !== activeLanguageIds.join(',')) {
          await rebuildActiveIndex(requestedIds);
        }
      }
      const idx = await ensureReady();
      if (message.waitSymSpell && idx && idx.symSpellPromise && !idx.symSpellReady) {
        await idx.symSpellPromise;
      }
      return idx;
    };
    syncAndRespond()
      .then((index) => {
        sendResponse({
          ok: true,
          resourceFingerprint: resourceFingerprint ? resourceFingerprint.digest : null,
          totalWords: index.totalWords,
          ruWords: index.ruWords,
          enWords: index.enWords,
          langCounts: index.langCounts || {},
          enabledLanguages: index.activeLangIds || activeLanguageIds,
          userDictCount: userDictEntries.length,
          ignoredCount: ignoredWordsSet.size,
          boostCount: Object.keys(userBoosts).length,
          bigramCount: flatBigrams.size,
          userTrigramCount: flatTrigrams.size,
          starterBigramKeys: starterBigramsByPrev.size,
          starterTrigramKeys: starterTrigramsByPair.size,
          corpusBigramKeys: corpusNgrams ? corpusNgrams.biKeyCount : 0,
          corpusTrigramKeys: corpusNgrams ? corpusNgrams.triKeyCount : 0,
          corpusBigramPairs: corpusNgrams ? corpusNgrams.biEntryCount : 0,
          corpusTrigramPairs: corpusNgrams ? corpusNgrams.triEntryCount : 0,
          corpusVerbObjKeys: corpusNgrams ? corpusNgrams.voKeyCount : 0,
          corpusVerbObjPairs: corpusNgrams ? corpusNgrams.voEntryCount : 0,
          ngramsBytes: corpusNgramsBytes,
          ngramsLoadedFromCache: corpusNgramsFromCache,
          ngramsLoadMs: corpusNgramsLoadMs,
          ngramsFormatVersion: corpusNgrams ? corpusNgrams.version : 0,
          semanticVectorsCount: semanticEmbeddings ? semanticEmbeddings.totalCount : 0,
          semanticRuVectors: semanticEmbeddings ? semanticEmbeddings.ruCount : 0,
          semanticEnVectors: semanticEmbeddings ? semanticEmbeddings.enCount : 0,
          semanticDim: semanticEmbeddings ? semanticEmbeddings.dim : 0,
          semanticBytes: 0,
          semanticLoadedFromCache: Boolean(semanticEmbeddings && neuralLmFromCache),
          semanticSource: semanticEmbeddings ? (semanticEmbeddings.source || 'neural_lm') : '',
          ruMorphNounCount: ruMorph ? ruMorph.nounLemmaCount : 0,
          ruMorphAdjCount: ruMorph ? ruMorph.adjLemmaCount : 0,
          ruMorphVerbStemCount: ruMorph ? ruMorph.verbStemCount : 0,
          ruMorphExactVerbCount: ruMorph ? ruMorph.exactVerbCount : 0,
          ruMorphParadigmCount: ruMorph ? ruMorph.nounParadigmCount : 0,
          ruMorphBytes,
          ruMorphLoadedFromCache: ruMorphFromCache,
          neuralVocabSize: neuralLm ? neuralLm.vocabSize : 0,
          neuralRuCount: neuralLm ? neuralLm.ruCount : 0,
          neuralEnCount: neuralLm ? neuralLm.enCount : 0,
          neuralDim: neuralLm ? neuralLm.dim : 0,
          neuralLayers: neuralLm ? neuralLm.numLayers : 0,
          neuralBytes: neuralLmBytes,
          neuralLoadedFromCache: neuralLmFromCache,
          neuralLoadMs: neuralLmLoadMs,
          del1Keys: index.delMap.size,
          decompressMs: index.decompressMs,
          loadTimeMs: index.loadTimeMs,
          dictBytes: index.dictBytes || 0,
          dictBytesByLang: index.dictBytesByLang || {},
          loadedFromCache: Boolean(index.loadedFromCache),
          symSpellHotReady: Boolean(index.symSpellHotReady),
          symSpellReady: Boolean(index.symSpellReady),
          symSpellProgress: Number(index.symSpellProgress) || 0,
          symSpellTimeMs: Number(index.symSpellTimeMs) || 0,
          symSpellCpuMs: Number(index.symSpellCpuMs) || 0,
          symSpellWallMs: Number(index.symSpellWallMs) || 0,
          avgEngineMs: engineLatencyCount > 0 ? engineLatencySumMs / engineLatencyCount : 0,
          avgPingMs:
            e2eLatencyCount > 0
              ? e2eLatencySumMs / e2eLatencyCount
              : engineLatencyCount > 0
                ? engineLatencySumMs / engineLatencyCount
                : 0,
          pingSampleCount: e2eLatencyCount,
          engineSampleCount: engineLatencyCount,
          cacheStats: queryCache.getStats(),
          autocorrectLog: autocorrectLog.slice(),
          suppressedAutocorrects: { ...suppressedAutocorrects },
          suppressedCount: suppressedAutocorrectWords.size + suppressedAutocorrectPairs.size,
          dismissalCount: Object.keys(suggestionDismissals).length,
          personalKeyVersion,
          personalKeyActivePairs: personalKeyPairsCount,
          typingStats: computeTypingStatsSummary(),
          usageMetrics: computeUsageMetricsSummary()
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  return false;
}
// Словари загружаются лениво при первом обращении через ensureReady(),
// чтобы корректно переживать сон service worker в Chrome/Edge/Яндекс Браузере.
