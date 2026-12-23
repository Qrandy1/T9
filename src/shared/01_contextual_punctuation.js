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
