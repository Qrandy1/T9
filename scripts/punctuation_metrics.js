'use strict';

/**
 * Метрики пунктуации этапа 17.5 (подэтап F).
 *
 * Оценка идёт по состоянию текста, а не по типу правки: для каждой границы между
 * словами сравниваются знаки в исходном тексте, в эталоне и в результате варианта.
 * Так «перенос» запятой (пробел перед знаком) и «удаление» запятой различаются
 * по итоговому тексту, а не по способу его получить.
 *
 * Модуль не зависит от движка и окружения — только строки и числа.
 */

const WORD_PATTERN = "[\\p{L}\\p{N}]+(?:[-'’][\\p{L}\\p{N}]+)*";

const MARK_CLASS = new Map([
  [',', 'comma'],
  ['.', 'period'],
  ['?', 'question'],
  ['!', 'exclamation'],
  [':', 'colon'],
  [';', 'semicolon'],
  ['…', 'ellipsis'],
  ['—', 'dash'],
  ['–', 'dash'],
  ['-', 'dash'],
  ['«', 'quote'],
  ['»', 'quote'],
  ['"', 'quote'],
  ['„', 'quote'],
  ['“', 'quote'],
  ['”', 'quote'],
  ['(', 'bracket'],
  [')', 'bracket'],
  ['[', 'bracket'],
  [']', 'bracket']
]);

const CLASS_ORDER = [
  'comma',
  'question',
  'exclamation',
  'period',
  'colon',
  'semicolon',
  'dash',
  'ellipsis',
  'quote',
  'bracket',
  'space'
];

// Знаки, которые примыкают к предыдущему слову без пробела.
const LEFT_ATTACH = new Set([',', '.', '!', '?', ':', ';', '…', ')', ']', '»']);
// Знаки, которые примыкают к следующему слову без пробела.
const RIGHT_ATTACH = new Set(['«', '(', '[']);

function isSpaceChar(ch) {
  return ch === ' ' || ch === '\u00A0';
}

/** Разбивает текст на слова и промежутки: gaps[0] — до первого слова, gaps[n] — после последнего. */
function analyze(text) {
  const re = new RegExp(WORD_PATTERN, 'gu');
  const words = [];
  const gaps = [];
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    gaps.push(text.slice(last, m.index));
    words.push(m[0]);
    last = m.index + m[0].length;
  }
  gaps.push(text.slice(last));
  return { words, gaps };
}

function sameWords(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// Ключи в порядке появления: ",," даёт "," и ",2". Первый символ — сам знак.
function markSet(gap) {
  const counts = new Map();
  const out = new Set();
  for (const ch of gap) {
    if (!MARK_CLASS.has(ch)) continue;
    const count = (counts.get(ch) || 0) + 1;
    counts.set(ch, count);
    out.add(count === 1 ? ch : ch + count);
  }
  return out;
}

function markItem(k, key, type) {
  const ch = key[0];
  return { k, ch, cls: MARK_CLASS.get(ch), type };
}

function diffSet(a, b) {
  const out = new Set();
  for (const x of a) {
    if (!b.has(x)) out.add(x);
  }
  return out;
}

function unionSets(sets) {
  const out = new Set();
  for (const s of sets) {
    for (const x of s) out.add(x);
  }
  return out;
}

function intersectSets(sets) {
  if (sets.length === 0) return new Set();
  const out = new Set(sets[0]);
  for (let i = 1; i < sets.length; i += 1) {
    for (const x of Array.from(out)) {
      if (!sets[i].has(x)) out.delete(x);
    }
  }
  return out;
}

/** Число проблем с пробелами у знаков в промежутке между словами. */
function countSpacingIssues(gap, isStart, isEnd) {
  const chars = Array.from(gap);
  let issues = 0;
  for (let i = 1; i < chars.length; i += 1) {
    if (isSpaceChar(chars[i]) && isSpaceChar(chars[i - 1])) issues += 1;
  }
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (LEFT_ATTACH.has(ch) && i > 0 && isSpaceChar(chars[i - 1])) issues += 1;
    if (RIGHT_ATTACH.has(ch) && i + 1 < chars.length && isSpaceChar(chars[i + 1])) issues += 1;
  }
  if (!isStart && !isEnd) {
    const idx = chars.indexOf('—');
    if (idx !== -1) {
      const before = idx > 0 ? chars[idx - 1] : '';
      const after = idx + 1 < chars.length ? chars[idx + 1] : '';
      if (!isSpaceChar(before) || !isSpaceChar(after)) issues += 1;
    }
  }
  return issues;
}

function stripSpaces(value) {
  return value.replace(/\s/gu, '');
}

const goldCache = new WeakMap();

/**
 * Эталон для примера: какие знаки должны появиться (add), какие исчезнуть (del)
 * и сколько проблем с пробелами должно быть исправлено на каждой границе.
 * required — во всех допустимых вариантах, optional — хотя бы в одном, hint — только подсказкой.
 */
function buildGold(caseDef) {
  const cached = goldCache.get(caseDef);
  if (cached) return cached;

  const src = analyze(caseDef.text);
  const n = src.words.length;
  const variants = [caseDef.expected].concat(Array.isArray(caseDef.acceptable) ? caseDef.acceptable : []);
  const addSets = [];
  const delSets = [];
  const spaceFixed = [];
  const targets = [];

  for (const variant of variants) {
    const target = analyze(variant);
    if (!sameWords(src.words, target.words)) {
      throw new Error(
        `Контрольный пример "${caseDef.id}": эталон меняет слова ("${caseDef.text}" -> "${variant}")`
      );
    }
    targets.push(target.gaps);
    const adds = [];
    const dels = [];
    const fixed = [];
    for (let k = 0; k <= n; k += 1) {
      const s = markSet(src.gaps[k]);
      const e = markSet(target.gaps[k]);
      adds.push(diffSet(e, s));
      dels.push(diffSet(s, e));
      fixed.push(
        countSpacingIssues(src.gaps[k], k === 0, k === n) -
          countSpacingIssues(target.gaps[k], k === 0, k === n)
      );
    }
    addSets.push(adds);
    delSets.push(dels);
    spaceFixed.push(fixed);
  }

  const gold = {
    src,
    // Чистая перестановка знаков или пробелов может не менять число дефектов.
    exactLayout: [],
    n,
    targets,
    kind: caseDef.kind,
    addReq: [],
    addOpt: [],
    addHint: [],
    delReq: [],
    delOpt: [],
    delHint: [],
    spaceReq: [],
    spaceOpt: [],
    spaceHint: []
  };

  for (let k = 0; k <= n; k += 1) {
    const addAll = unionSets(addSets.map((v) => v[k]));
    const addCommon = intersectSets(addSets.map((v) => v[k]));
    const delAll = unionSets(delSets.map((v) => v[k]));
    const delCommon = intersectSets(delSets.map((v) => v[k]));
    const fixedMin = Math.min(...spaceFixed.map((v) => v[k]));
    const fixedMax = Math.max(...spaceFixed.map((v) => v[k]));

    const layoutOnly = !addAll.size && !delAll.size && fixedMax === 0 && fixedMin === 0 &&
      targets.every(t => t[k] !== src.gaps[k]);
    if (layoutOnly) {
      gold.exactLayout[k] = targets.every(t => stripSpaces(t[k]) === stripSpaces(src.gaps[k])) ? 'space' : 'sequence';
    }

    if (caseDef.kind === 'hint') {
      gold.addHint.push(addAll);
      gold.delHint.push(delAll);
      gold.spaceHint.push(fixedMax);
      gold.addReq.push(new Set());
      gold.addOpt.push(new Set());
      gold.delReq.push(new Set());
      gold.delOpt.push(new Set());
      gold.spaceReq.push(0);
      gold.spaceOpt.push(0);
    } else {
      gold.addReq.push(addCommon);
      gold.addOpt.push(diffSet(addAll, addCommon));
      gold.delReq.push(delCommon);
      gold.delOpt.push(diffSet(delAll, delCommon));
      gold.spaceReq.push(fixedMin);
      gold.spaceOpt.push(fixedMax - fixedMin);
      gold.addHint.push(new Set());
      gold.delHint.push(new Set());
      gold.spaceHint.push(0);
    }
  }

  goldCache.set(caseDef, gold);
  return gold;
}

function countGoldItems(gold) {
  let required = 0;
  let optional = 0;
  let hint = 0;
  for (let k = 0; k <= gold.n; k += 1) {
    if (gold.exactLayout[k]) {
      if (gold.kind === 'hint') hint++;
      else required++;
    }
    required += gold.addReq[k].size + gold.delReq[k].size + gold.spaceReq[k];
    optional += gold.addOpt[k].size + gold.delOpt[k].size + gold.spaceOpt[k];
    hint += gold.addHint[k].size + gold.delHint[k].size + gold.spaceHint[k];
  }
  return { required, optional, hint };
}

function isMeasurableBoundary(mode, k, n) {
  // При вводе пробел нажимается только между словами: начало и конец текста не являются точками решения.
  return !(mode === 'typing' && (k === 0 || k === n));
}

/**
 * Сравнивает результат варианта с эталоном примера.
 * hints — предложенные вариантом подсказки в виде [{ k, ch, type }], где type: 'add' | 'del' | 'space'.
 *
 * Режим 'paste' — сторожевой: при вставке текст не должен меняться вообще,
 * поэтому любое изменение считается вмешательством, а полнота не измеряется.
 */
function evaluateOutput(caseDef, output, mode, hints) {
  const gold = buildGold(caseDef);
  const src = gold.src;
  const n = gold.n;
  const guardOnly = mode === 'paste';
  const res = {
    id: caseDef.id,
    group: caseDef.group,
    kind: caseDef.kind,
    mode,
    guardOnly,
    boundaries: guardOnly ? 0 : Math.max(0, n - 1),
    aligned: true,
    textChanged: output !== caseDef.text,
    tp: [],
    fp: [],
    fn: [],
    optional: [],
    hintAuto: [],
    hintOffered: [],
    hintMiss: [],
    skippedGold: []
  };

  const out = analyze(output);
  if (!sameWords(src.words, out.words)) {
    res.aligned = false;
    res.fp.push({ k: -1, ch: '', cls: 'text', type: 'text' });
    if (guardOnly) return res;
    for (let k = 0; k <= n; k += 1) {
      const target = isMeasurableBoundary(mode, k, n) ? res.fn : res.skippedGold;
      if (gold.exactLayout[k] && gold.kind === 'required') {
        target.push({ k, ch: '', cls: gold.exactLayout[k], type: gold.exactLayout[k] });
      }
      for (const ch of gold.addReq[k]) target.push(markItem(k, ch, 'add'));
      for (const ch of gold.delReq[k]) target.push(markItem(k, ch, 'del'));
      if (gold.spaceReq[k] > 0) {
        target.push({ k, ch: '', cls: 'space', type: 'space', missing: gold.spaceReq[k] });
      }
    }
    return res;
  }

  const offered = Array.isArray(hints) ? hints : [];

  for (let k = 0; k <= n; k += 1) {
    const s = markSet(src.gaps[k]);
    const o = markSet(out.gaps[k]);
    const fpStart = res.fp.length;
    const produced = diffSet(o, s);
    const removed = diffSet(s, o);

    for (const ch of produced) {
      const item = markItem(k, ch, 'add');
      if (guardOnly) res.fp.push(item);
      else if (gold.addReq[k].has(ch)) res.tp.push(item);
      else if (gold.addOpt[k].has(ch)) res.optional.push(item);
      else if (gold.addHint[k].has(ch)) res.hintAuto.push(item);
      else res.fp.push(item);
    }
    for (const ch of removed) {
      const item = markItem(k, ch, 'del');
      if (guardOnly) res.fp.push(item);
      else if (gold.delReq[k].has(ch)) res.tp.push(item);
      else if (gold.delOpt[k].has(ch)) res.optional.push(item);
      else if (gold.delHint[k].has(ch)) res.hintAuto.push(item);
      else res.fp.push(item);
    }

    if (!guardOnly) {
      for (const ch of gold.addReq[k]) {
        if (produced.has(ch)) continue;
        const item = markItem(k, ch, 'add');
        (isMeasurableBoundary(mode, k, n) ? res.fn : res.skippedGold).push(item);
      }
      for (const ch of gold.delReq[k]) {
        if (removed.has(ch)) continue;
        const item = markItem(k, ch, 'del');
        (isMeasurableBoundary(mode, k, n) ? res.fn : res.skippedGold).push(item);
      }
    }

    const srcIssues = countSpacingIssues(src.gaps[k], k === 0, k === n);
    const outIssues = countSpacingIssues(out.gaps[k], k === 0, k === n);
    if (outIssues > srcIssues) {
      res.fp.push({ k, ch: '', cls: 'space', type: 'space', extra: outIssues - srcIssues });
    } else if (!guardOnly) {
      const wanted = gold.spaceReq[k] + gold.spaceOpt[k] + gold.spaceHint[k];
      const minAllowed = srcIssues - wanted;
      const maxAllowed = srcIssues - gold.spaceReq[k];
      if (outIssues < minAllowed) {
        res.fp.push({ k, ch: '', cls: 'space', type: 'space', extra: minAllowed - outIssues });
      } else if (gold.kind === 'hint') {
        for (let i = 0; i < srcIssues - outIssues; i += 1) {
          res.hintAuto.push({ k, ch: '', cls: 'space', type: 'space' });
        }
      } else {
        if (outIssues <= maxAllowed) {
          for (let i = 0; i < gold.spaceReq[k]; i += 1) {
            res.tp.push({ k, ch: '', cls: 'space', type: 'space' });
          }
        } else {
          const item = { k, ch: '', cls: 'space', type: 'space', missing: outIssues - maxAllowed };
          (isMeasurableBoundary(mode, k, n) ? res.fn : res.skippedGold).push(item);
        }
        const optFixed = Math.max(0, maxAllowed - Math.max(outIssues, minAllowed));
        for (let i = 0; i < optFixed; i += 1) {
          res.optional.push({ k, ch: '', cls: 'space', type: 'space' });
        }
      }
    }

    // Проверяем всю последовательность, включая пробелы, даже при верном наборе знаков.
    const gap = out.gaps[k];
    const matches = gold.targets.some(t => t[k] === gap);
    if (!guardOnly && gold.exactLayout[k]) {
      const cls = gold.exactLayout[k];
      const item = { k, ch: '', cls, type: cls };
      if (gold.kind === 'hint') {
        if (matches) res.hintAuto.push(item);
        if (isMeasurableBoundary(mode, k, n)) {
          const hit = offered.some(h => h && h.k === k && h.type === cls);
          (hit ? res.hintOffered : res.hintMiss).push(item);
        }
      } else if (matches) res.tp.push(item);
      else (isMeasurableBoundary(mode, k, n) ? res.fn : res.skippedGold).push(item);
    }
    if (gap !== src.gaps[k] && res.fp.length === fpStart && !matches) {
      const spacing = gold.targets.some(t => stripSpaces(t[k]) === stripSpaces(gap)) ||
        stripSpaces(gap) === stripSpaces(src.gaps[k]);
      const cls = spacing ? 'space' : 'sequence';
      res.fp.push({ k, ch: '', cls, type: cls });
    }

    if (!guardOnly && isMeasurableBoundary(mode, k, n)) {
      for (const ch of gold.addHint[k]) {
        const hit = offered.some((h) => h && h.k === k && h.type === 'add' && h.ch === ch[0]);
        (hit ? res.hintOffered : res.hintMiss).push(markItem(k, ch, 'add'));
      }
      for (const ch of gold.delHint[k]) {
        const hit = offered.some((h) => h && h.k === k && h.type === 'del' && h.ch === ch[0]);
        (hit ? res.hintOffered : res.hintMiss).push(markItem(k, ch, 'del'));
      }
      if (gold.spaceHint[k] > 0) {
        const hit = offered.some((h) => h && h.k === k && h.type === 'space');
        (hit ? res.hintOffered : res.hintMiss).push({ k, ch: '', cls: 'space', type: 'space' });
      }
    }
  }

  // Изменение текста без объяснимой правки знаков — тоже вмешательство.
  if (
    res.textChanged &&
    res.aligned &&
    res.tp.length === 0 &&
    res.optional.length === 0 &&
    res.hintAuto.length === 0 &&
    res.fp.length === 0
  ) {
    res.fp.push({ k: -1, ch: '', cls: 'text', type: 'text' });
  }

  return res;
}

function emptyBucket() {
  return {
    cases: 0,
    boundaries: 0,
    tp: 0,
    fp: 0,
    fn: 0,
    optional: 0,
    hintAuto: 0,
    hintGold: 0,
    hintOffered: 0,
    changed: 0,
    interventions: 0
  };
}

function finalizeBucket(b) {
  b.precision = b.tp + b.interventions > 0 ? b.tp / (b.tp + b.interventions) : null;
  b.recall = b.tp + b.fn > 0 ? b.tp / (b.tp + b.fn) : null;
  b.per1000 = b.boundaries > 0 ? (b.interventions / b.boundaries) * 1000 : null;
  return b;
}

/** Сводка по списку результатов evaluateOutput. */
function aggregate(results) {
  const byMode = {};
  const byClass = {};
  const overall = emptyBucket();
  const pasteChanges = [];
  const protectedViolations = [];
  const hintAutoCases = [];
  const misaligned = [];

  for (const r of results) {
    const m = byMode[r.mode] || (byMode[r.mode] = emptyBucket());
    for (const b of [m, overall]) {
      b.cases += 1;
      b.boundaries += r.boundaries;
      b.tp += r.tp.length;
      b.fp += r.fp.length;
      b.fn += r.fn.length;
      b.optional += r.optional.length;
      b.hintAuto += r.hintAuto.length;
      b.hintGold += r.hintOffered.length + r.hintMiss.length;
      b.hintOffered += r.hintOffered.length;
      b.interventions += r.fp.length + r.hintAuto.length;
      if (r.textChanged) b.changed += 1;
    }

    for (const list of [r.tp, r.fp, r.fn, r.hintAuto]) {
      for (const item of list) {
        const c = byClass[item.cls] || (byClass[item.cls] = { tp: 0, fp: 0, fn: 0, hintAuto: 0 });
        if (list === r.tp) c.tp += 1;
        else if (list === r.fp) c.fp += 1;
        else if (list === r.hintAuto) c.hintAuto += 1;
        else c.fn += 1;
      }
    }

    if (r.mode === 'paste' && r.textChanged) {
      pasteChanges.push({ id: r.id, mode: r.mode });
    } else if (r.kind === 'none' && r.textChanged) {
      protectedViolations.push({
        id: r.id,
        mode: r.mode,
        marks: r.fp.length + r.hintAuto.length + r.optional.length,
        misaligned: !r.aligned
      });
    }
    if (r.kind === 'hint' && r.textChanged && !r.guardOnly) {
      hintAutoCases.push({ id: r.id, mode: r.mode, count: r.hintAuto.length + r.fp.length, unexpected: r.fp.length });
    }
    if (!r.aligned) {
      misaligned.push({ id: r.id, mode: r.mode });
    }
  }

  for (const b of Object.values(byMode)) finalizeBucket(b);
  finalizeBucket(overall);
  for (const c of Object.values(byClass)) {
    const applied = c.tp + c.fp + c.hintAuto;
    c.precision = applied ? c.tp / applied : null;
    c.recall = c.tp + c.fn > 0 ? c.tp / (c.tp + c.fn) : null;
  }

  return { byMode, byClass, overall, pasteChanges, protectedViolations, hintAutoCases, misaligned };
}

/**
 * Гейт перед включением автоматических правок: ноль вмешательств на защищённых
 * и однозначно отрицательных примерах, спорные конструкции — только подсказками.
 */
function evaluateGate(summary, scenarioViolations) {
  const violations = [];
  for (const v of summary.pasteChanges) violations.push({ ...v, type: 'paste', detail: 'изменена вставка' });
  for (const v of summary.misaligned) violations.push({ ...v, type: 'text', detail: 'изменены слова' });
  for (const [mode, bucket] of Object.entries(summary.byMode)) {
    if (bucket.fn && !bucket.tp) violations.push({ type: 'recall', id: 'zero', mode, detail: 'нулевая полнота' });
  }
  for (const v of summary.protectedViolations) {
    violations.push({ type: 'protected', id: v.id, mode: v.mode, detail: `изменено знаков: ${v.marks}` });
  }
  for (const v of summary.hintAutoCases) {
    violations.push({ type: v.unexpected ? 'hint_unexpected' : 'hint_auto', id: v.id, mode: v.mode, detail: `автоправок вместо подсказок: ${v.count}` });
  }
  for (const v of scenarioViolations || []) {
    violations.push({ type: 'scenario', id: v.scenario, mode: v.mode, ids: v.ids, detail: `вмешательств: ${v.count}` });
  }
  return { ok: violations.length === 0, violations };
}

/** Проверка целостности контрольного примера. Возвращает список ошибок (пустой — всё в порядке). */
function validateCase(caseDef) {
  const errors = [];
  if (!caseDef || typeof caseDef !== 'object') return ['пример не является объектом'];
  for (const field of ['id', 'group', 'rule', 'text', 'expected', 'kind']) {
    if (typeof caseDef[field] !== 'string' || caseDef[field] === '') {
      errors.push(`поле ${field} отсутствует или пустое`);
    }
  }
  if (errors.length > 0) return errors;
  if (!['required', 'hint', 'none'].includes(caseDef.kind)) {
    errors.push(`неизвестный kind: ${caseDef.kind}`);
    return errors;
  }
  if (caseDef.text.length > 4000) errors.push('текст длиннее лимита выделения (4000 символов)');
  if (/\s{2,}|\t|\n|\r/.test(caseDef.text)) errors.push('в исходном тексте есть двойные пробелы или переносы строк');
  if (caseDef.text !== caseDef.text.trim()) errors.push('исходный текст начинается или заканчивается пробелом');
  if (Array.isArray(caseDef.acceptable)) {
    for (const alt of caseDef.acceptable) {
      if (typeof alt !== 'string' || alt === '') errors.push('acceptable содержит пустую строку');
    }
  }

  let gold;
  try {
    gold = buildGold(caseDef);
  } catch (err) {
    errors.push(String(err && err.message ? err.message : err));
    return errors;
  }
  const counts = countGoldItems(gold);

  if (caseDef.kind === 'none') {
    if (caseDef.expected !== caseDef.text) errors.push('защищённый пример должен иметь expected === text');
    if (Array.isArray(caseDef.acceptable) && caseDef.acceptable.length > 0) {
      errors.push('защищённый пример не должен иметь acceptable');
    }
    if (counts.required + counts.optional + counts.hint > 0) errors.push('в защищённом примере есть эталонные знаки');
  } else if (caseDef.kind === 'hint') {
    if (caseDef.expected === caseDef.text) errors.push('пример-подсказка должен отличаться от исходного текста');
    if (counts.hint === 0) errors.push('в примере-подсказке нет ни одного знака');
    if (counts.required + counts.optional > 0) errors.push('в примере-подсказке не должно быть обязательных знаков');
  } else if (counts.required + counts.optional === 0) {
    errors.push('в обязательном примере нет ни одного эталонного знака');
  }

  return errors;
}

function classOrder(cls) {
  const idx = CLASS_ORDER.indexOf(cls);
  return idx === -1 ? CLASS_ORDER.length : idx;
}

module.exports = {
  WORD_PATTERN,
  MARK_CLASS,
  CLASS_ORDER,
  analyze,
  sameWords,
  markSet,
  countSpacingIssues,
  buildGold,
  countGoldItems,
  isMeasurableBoundary,
  evaluateOutput,
  aggregate,
  evaluateGate,
  validateCase,
  classOrder
};
