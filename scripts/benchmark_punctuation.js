#!/usr/bin/env node
'use strict';

/**
 * Бенчмарк пунктуации этапа 17.5 (подэтап F).
 *
 * Прогоняет контрольный набор scripts/punctuation_control_set.js через варианты правил
 * в трёх режимах:
 *   typing    — ввод по словам с пробелом после каждого слова (content.js);
 *   selection — исправление выделенного текста (T9_FIX_SELECTION в background.js);
 *   paste     — вставка текста целиком (inputType: insertFromPaste).
 *
 * Измеряет точность и полноту по знакам, лишние вмешательства на 1000 границ слов,
 * отмену по Backspace, p50/p95 и память. Подсказки и автоматические изменения считаются раздельно.
 *
 * Чтобы измерять только знаки, автозамена слов, сниппеты, подсказки и обучение отключены.
 *
 * Запуск:
 *   node scripts/benchmark_punctuation.js
 *   node scripts/benchmark_punctuation.js --save scripts/punctuation_baseline.json
 *   node scripts/benchmark_punctuation.js --compare scripts/punctuation_baseline.json
 *   node scripts/benchmark_punctuation.js --gate      # код 1, если гейт не пройден
 */

const fs = require('fs');
const path = require('path');
const v8 = require('v8');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

const { createRuntimeHarness, MockEvent, tick } = require(path.join(ROOT, 'tests', 'helpers', 'mock_env'));
const { CASES, CONTROL_SET_VERSION } = require('./punctuation_control_set');
const metrics = require('./punctuation_metrics');

const METRICS_VERSION = 2;

const ISOLATION_SETTINGS = {
  enabled: true,
  smartRussianCommas: true,
  autocorrectAggressiveness: 'normal',
  autocorrectTypos: false,
  autocorrectLayout: false,
  yoMode: 'off',
  autoCapitalize: false,
  doubleSpaceDot: false,
  snippetsEnabled: false,
  inlineCalculatorEnabled: false,
  emojiSuggestions: false,
  translitSuggestions: false,
  showSuggestions: false,
  ghostCompose: false,
  semanticRerank: false,
  neuralRerank: false,
  sessionVocabulary: false,
  learningEnabled: false,
  selectionToolbarEnabled: false,
  showAutocorrectToast: false,
  backspaceUndoEnabled: true,
  enabledLanguages: ['ru', 'en']
};

const VARIANTS = {
  current: {
    title: 'Общие правила пунктуации и типографики (17.5-A/B)',
    available: true
  },
  rules_v2: {
    title: 'Общие правила пунктуации и типографики (17.5-A/B)',
    available: true
  },
  model: {
    title: 'Локальная модель (этап E)',
    available: false,
    stage: 'E'
  }
};

const GROUP_TITLES = {
  subordinate: 'Придаточные',
  conjunction: 'Составные союзы',
  contrast: 'Противопоставления',
  intro: 'Вводные слова',
  vocative: 'Обращения',
  greeting: 'Приветствия',
  clarification: 'Уточнения',
  enumeration: 'Перечисления',
  participle: 'Причастные обороты',
  adverbial: 'Деепричастные обороты',
  typography: 'Типографика',
  technical: 'Технические строки',
  question: 'Вопросы'
};

const MODE_TITLES = {
  typing: 'ввод',
  selection: 'выделение',
  paste: 'вставка'
};

function triggerGC() {
  try {
    if (typeof global.gc !== 'function') {
      v8.setFlagsFromString('--expose_gc');
      const gcFn = vm.runInNewContext('gc');
      if (typeof gcFn === 'function') {
        gcFn();
        gcFn();
      }
    } else {
      global.gc();
      global.gc();
    }
  } catch (_) {}
}

function measureHeapMb() {
  triggerGC();
  return process.memoryUsage().heapUsed / 1048576;
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx];
}

function summarizeLatency(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const n = sorted.length;
  return {
    n,
    avg: n ? sorted.reduce((acc, v) => acc + v, 0) / n : null,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: n ? sorted[n - 1] : null
  };
}

async function createEnv(overrides, sender) {
  const env = createRuntimeHarness(ROOT, {
    initialStorage: Object.assign({}, ISOLATION_SETTINGS, overrides || {}),
    sender
  });
  await env.sendBgMessage({ type: 'T9_STATS', waitSymSpell: true });
  await tick(120);
  return env;
}

/** Ввод текста по словам в мок-поле: пробел после каждого слова, кроме последнего. */
function createTypingRunner(env) {
  let current = null;

  function freshInput(field) {
    if (current && current.parentNode) current.parentNode.removeChild(current);
    const inp = env.doc.createElement('input');
    inp.type = (field && field.type) || 'text';
    if (field && field.attrs) {
      for (const [k, v] of Object.entries(field.attrs)) inp.setAttribute(k, v);
    }
    env.doc.body.appendChild(inp);
    inp.focus();
    current = inp;
    return inp;
  }

  function setValue(inp, value) {
    inp.value = value;
    inp.setSelectionRange(value.length, value.length);
  }

  function pressKey(inp, key) {
    const ev = new MockEvent('keydown', { key, bubbles: true, cancelable: true });
    const t0 = performance.now();
    inp.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, ms: performance.now() - t0 };
  }

  function typeToken(inp, token) {
    inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: token }));
  }

  async function typeThrough(text, field) {
    const inp = freshInput(field);
    const tokens = text.split(' ');
    let value = '';
    const steps = [];
    for (let i = 0; i < tokens.length; i += 1) {
      value += tokens[i];
      if (i === tokens.length - 1) break;
      setValue(inp, value);
      typeToken(inp, tokens[i]);
      const before = value;
      const r = pressKey(inp, ' ');
      const changed = r.prevented && inp.value !== before;
      value = changed ? inp.value : before + ' ';
      steps.push({ boundary: i + 1, prevented: r.prevented, changed, ms: r.ms, before, after: value });
    }
    setValue(inp, value);
    return { output: value, steps };
  }

  /** Проверка отмены: Backspace сразу после вмешательства и повторный пробел на том же месте. */
  async function undoCheck(text, boundary) {
    const inp = freshInput();
    const tokens = text.split(' ');
    let value = '';
    let result = { boundary, intervened: false, restored: false, retrigger: false, reinserted: false };
    for (let i = 0; i < tokens.length; i += 1) {
      value += tokens[i];
      if (i === tokens.length - 1) break;
      setValue(inp, value);
      typeToken(inp, tokens[i]);
      const before = value;
      const r = pressKey(inp, ' ');
      const changed = r.prevented && inp.value !== before;
      value = changed ? inp.value : before + ' ';
      if (i + 1 !== boundary) continue;
      if (!changed) break;
      const bs = pressKey(inp, 'Backspace');
      const restored = bs.prevented && inp.value === before + ' ';
      setValue(inp, before);
      const again = pressKey(inp, ' ');
      const retrigger = again.prevented && inp.value !== before;
      value = retrigger ? inp.value : before + ' ';
      result = { boundary, intervened: true, restored, retrigger, reinserted: false };
    }
    if (result.intervened) {
      const src = metrics.analyze(text);
      const out = metrics.analyze(value);
      if (metrics.sameWords(src.words, out.words) && boundary < src.gaps.length) {
        result.reinserted = src.gaps[boundary] !== out.gaps[boundary];
      } else {
        result.reinserted = true;
      }
    }
    resetSignatures();
    return result;
  }

  /** Снимает подавление повторного срабатывания после отмены (успешная запятая очищает сигнатуру). */
  function resetSignatures() {
    const inp = freshInput();
    setValue(inp, 'сброс а');
    const r = pressKey(inp, ' ');
    return r.prevented && inp.value === 'сброс, а ';
  }

  async function paste(text) {
    const inp = freshInput();
    setValue(inp, text);
    const ev = new MockEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: text });
    const t0 = performance.now();
    inp.dispatchEvent(ev);
    const ms = performance.now() - t0;
    await tick(2);
    return { output: inp.value, ms };
  }

  return { typeThrough, undoCheck, paste, resetSignatures };
}

async function runSelection(env, text, overrides) {
  const res = await env.sendBgMessage(
    Object.assign(
      {
        type: 'T9_FIX_SELECTION',
        text,
        allowTypos: false,
        allowLayout: false,
        autoYo: false,
        yoMode: 'off',
        minAutocorrectLength: 3,
        aggressiveness: 'normal',
        keyboardProximity: true,
        hyphenSupport: true,
        ignoreUppercase: true,
        ignoreWordsWithDigits: true,
        protectSlang: true,
        priorityLanguage: 'auto',
        layoutDirection: 'both',
        smartRussianCommas: true,
        enabledLanguages: (env.storageData && env.storageData.enabledLanguages) || ['ru', 'en']
      },
      overrides || {}
    )
  );
  if (!res || res.ok !== true || typeof res.fixedText !== 'string') {
    throw new Error('T9_FIX_SELECTION: отсутствует корректный ответ');
  }
  return {
    ok: true,
    output: res.fixedText,
    ms: res && typeof res.tookMs === 'number' ? res.tookMs : 0,
    changedCount: res && typeof res.changedCount === 'number' ? res.changedCount : 0
  };
}

function findStorageLeaks(env, cases) {
  const json = JSON.stringify(env.storageData);
  const leaked = [];
  for (const c of cases) {
    if (json.includes(c.text)) {
      leaked.push(c.id);
      continue;
    }
    for (const w of metrics.analyze(c.text).words) {
      if (w.length >= 4 && /[а-яё]/i.test(w) && json.includes(w)) {
        leaked.push(c.id);
        break;
      }
    }
  }
  return leaked;
}

async function runCurrentVariant(cases, opts) {
  const env = await createEnv();
  const typing = createTypingRunner(env);
  const results = [];
  const latency = { typing: [], selection: [], paste: [] };
  const undo = [];
  const interventionBoundaries = [];
  let typingInterventions = 0;

  const heapBefore = measureHeapMb();

  // 1. Основной прогон: ввод, выделение, вставка.
  for (const c of cases) {
    const typed = await typing.typeThrough(c.text);
    results.push(metrics.evaluateOutput(c, typed.output, 'typing', []));
    const boundaries = [];
    for (const s of typed.steps) {
      latency.typing.push(s.ms);
      if (s.changed) {
        typingInterventions += 1;
        boundaries.push(s.boundary);
      }
    }
    if (boundaries.length > 0) interventionBoundaries.push({ id: c.id, text: c.text, boundaries });

    const selected = await runSelection(env, c.text);
    results.push(metrics.evaluateOutput(c, selected.output, 'selection', []));
    latency.selection.push(selected.ms);

    const pasted = await typing.paste(c.text);
    results.push(metrics.evaluateOutput(c, pasted.output, 'paste', []));
    latency.paste.push(pasted.ms);
  }

  const heapAfter = measureHeapMb();

  // 2. Локальные счётчики и хранилище — до проверки отмены, чтобы повторы не попали в счётчик.
  await tick(1400);
  const stats = await env.sendBgMessage({ type: 'T9_STATS' });
  const totals = (stats && stats.usageMetrics && stats.usageMetrics.autocorrectTotals) || {};
  const counters = {
    typingInterventions,
    applied: Number(totals.punctuationApplied) || 0,
    undone: Number(totals.punctuationUndone) || 0,
    lateEdited: Number(totals.punctuationLateEdited) || 0
  };
  const storageLeaks = findStorageLeaks(env, cases);

  // 3. Отмена по Backspace для каждого вмешательства при вводе.
  if (opts.undo) {
    for (const item of interventionBoundaries) {
      for (const boundary of item.boundaries) {
        const u = await typing.undoCheck(item.text, boundary);
        undo.push(Object.assign({ id: item.id }, u));
      }
    }
  }

  return {
    results,
    latency,
    undo,
    counters,
    storageLeaks,
    memory: { heapBeforeMb: heapBefore, heapAfterMb: heapAfter, deltaMb: heapAfter - heapBefore }
  };
}

async function runScenarios(cases) {
  const out = [];

  const countChanges = async (env, mode, cases_, field, selectionOverrides) => {
    const typing = createTypingRunner(env);
    const ids = [];
    for (const c of cases_) {
      if (mode === 'typing') {
        const t = await typing.typeThrough(c.text, field);
        if (t.output !== c.text) ids.push(c.id);
      } else {
        const s = await runSelection(env, c.text, selectionOverrides);
        if (s.output !== c.text) ids.push(c.id);
      }
    }
    return ids;
  };

  {
    const env = await createEnv({ smartRussianCommas: false });
    for (const mode of ['typing', 'selection']) {
      const ids = await countChanges(env, mode, cases, null, { smartRussianCommas: false });
      out.push({
        scenario: 'setting_off',
        title: 'Настройка smartRussianCommas выключена',
        mode,
        cases: cases.length,
        count: ids.length,
        ids
      });
    }
  }

  {
    const env = await createEnv({ enabledLanguages: ['en'] });
    for (const mode of ['typing', 'selection']) {
      const ids = await countChanges(env, mode, cases, null, null);
      out.push({
        scenario: 'ru_disabled',
        title: 'Русский язык отключён',
        mode,
        cases: cases.length,
        count: ids.length,
        ids
      });
    }
  }

  {
    const env = await createEnv();
    const fields = [
      { type: 'password', label: 'type=password' },
      { type: 'text', attrs: { autocomplete: 'one-time-code' }, label: 'autocomplete=one-time-code' }
    ];
    for (const field of fields) {
      const ids = await countChanges(env, 'typing', cases, field, null);
      out.push({
        scenario: 'sensitive_field',
        title: `Чувствительное поле (${field.label})`,
        mode: 'typing',
        cases: cases.length,
        count: ids.length,
        ids
      });
    }
  }

  return out;
}

function summarizeUndo(undo) {
  const checked = undo.filter((u) => u.intervened);
  return {
    checked: checked.length,
    skipped: undo.length - checked.length,
    restored: checked.filter((u) => u.restored).length,
    noRetrigger: checked.filter((u) => !u.retrigger).length,
    noReinsert: checked.filter((u) => !u.reinserted).length,
    failures: checked
      .filter((u) => !u.restored || u.retrigger || u.reinserted)
      .map((u) => ({ id: u.id, boundary: u.boundary, restored: u.restored, retrigger: u.retrigger, reinserted: u.reinserted }))
  };
}

function checkCoverage(undo, interventions, complete) {
  const additional = [];
  if (!complete) {
    additional.push({ type: 'incomplete', mode: 'all', id: 'coverage', detail: 'неполный прогон' });
  }
  if (undo.skipped || undo.checked !== interventions || undo.failures.length) {
    additional.push({ type: 'undo', mode: 'typing', id: 'backspace',
      detail: 'проверено ' + undo.checked + '/' + interventions + ', ошибок ' + undo.failures.length });
  }
  return additional;
}

function compactResult(r) {
  return {
    id: r.id,
    mode: r.mode,
    kind: r.kind,
    group: r.group,
    boundaries: r.boundaries,
    tp: r.tp.length,
    fp: r.fp.length,
    fn: r.fn.length,
    optional: r.optional.length,
    hintAuto: r.hintAuto.length,
    hintOffered: r.hintOffered.length,
    hintMiss: r.hintMiss.length,
    changed: r.textChanged,
    aligned: r.aligned
  };
}

/** Разбивка по категориям правил: ввод и выделение дают TP/FN, вставка — только лишние вмешательства. */
function summarizeByGroup(results) {
  const out = {};
  for (const r of results) {
    const g = out[r.group] || (out[r.group] = { tp: 0, fp: 0, fn: 0, optional: 0, hintAuto: 0, cases: 0 });
    g.cases += 1;
    g.tp += r.tp.length;
    g.fp += r.fp.length;
    g.fn += r.fn.length;
    g.optional += r.optional.length;
    g.hintAuto += r.hintAuto.length;
  }
  return out;
}

/**
 * Прогон контрольного набора. Возвращает отчёт без текстов примеров —
 * его можно сохранять и сравнивать между вариантами.
 */
async function runPunctuationBenchmark(opts) {
  const options = opts || {};
  const variant = options.variant || 'current';
  const def = VARIANTS[variant];
  if (!def) throw new Error(`Неизвестный вариант: ${variant}`);
  if (!def.available) {
    throw new Error(`Вариант "${variant}" (${def.title}) ещё не реализован — ждёт этап ${def.stage}`);
  }
  const cases = Array.isArray(options.cases) ? options.cases : CASES;
  const withScenarios = options.scenarios !== false;
  const withUndo = options.undo !== false;

  const run = await runCurrentVariant(cases, { undo: withUndo });
  const scenarios = withScenarios ? await runScenarios(cases) : [];
  const scenarioViolations = scenarios
    .filter((s) => s.count > 0)
    .map(({ scenario, mode, count, ids }) => ({ scenario, mode, count, ids }));
  const summary = metrics.aggregate(run.results);
  const gate = metrics.evaluateGate(summary, scenarioViolations);
  const undo = summarizeUndo(run.undo);
  addViolations(gate, checkCoverage(undo, run.counters.typingInterventions, withScenarios && withUndo && cases.length > 0));

  return {
    metricsVersion: METRICS_VERSION,
    controlSetVersion: CONTROL_SET_VERSION,
    variant,
    variantTitle: def.title,
    cases: cases.length,
    summary,
    undo,
    latency: {
      typing: summarizeLatency(run.latency.typing),
      selection: summarizeLatency(run.latency.selection),
      paste: summarizeLatency(run.latency.paste)
    },
    memory: run.memory,
    counters: run.counters,
    storageLeaks: run.storageLeaks,
    scenarios,
    gate,
    byGroup: summarizeByGroup(run.results),
    perCase: run.results.map(compactResult)
  };
}

function fmtPct(v) {
  return v === null || v === undefined ? '—' : `${(v * 100).toFixed(1)}%`;
}

function fmtNum(v, digits) {
  return v === null || v === undefined ? '—' : Number(v).toFixed(digits === undefined ? 2 : digits);
}

function pad(str, width) {
  const s = String(str);
  return s.length >= width ? s : s + ' '.repeat(width - s.length);
}

function statusOf(r) {
  if (!r || !r.aligned) return 'violation';
  if (r.kind === 'none' && r.changed) return 'violation';
  if (r.fp > 0 || r.hintAuto > 0) return 'violation';
  if (r.fn > 0) return 'miss';
  if (r.tp > 0 || r.optional > 0) return 'ok';
  return 'clean';
}

function printReport(report, opts) {
  const verbose = Boolean(opts && opts.verbose);
  const s = report.summary;

  console.log(`Контрольный набор пунктуации ${report.controlSetVersion}: ${report.cases} примеров`);
  console.log(`Вариант: ${report.variant} — ${report.variantTitle}`);
  console.log('Режимы: ввод (пробел после каждого слова), выделение (T9_FIX_SELECTION), вставка (insertFromPaste)');
  console.log('Автозамена слов, сниппеты, подсказки и обучение отключены: измеряются только знаки.');
  console.log('');

  console.log('== Автоматические изменения ==');
  console.log(
    `${pad('Режим', 10)}${pad('Примеров', 9)}${pad('Границ', 8)}${pad('TP', 5)}${pad('FP', 5)}${pad('FN', 5)}${pad('Подск.', 7)}${pad('Точность', 10)}${pad('Полнота', 10)}Лишние`
  );
  for (const mode of ['typing', 'selection', 'paste']) {
    const m = s.byMode[mode];
    if (!m) continue;
    const extra =
      mode === 'paste'
        ? `на 100 вставок: ${fmtNum(m.cases ? (m.interventions / m.cases) * 100 : null, 2)}`
        : `на 1000 границ: ${fmtNum(m.per1000, 2)}`;
    console.log(
      `${pad(MODE_TITLES[mode], 10)}${pad(m.cases, 9)}${pad(mode === 'paste' ? '—' : m.boundaries, 8)}${pad(m.tp, 5)}${pad(m.fp, 5)}${pad(m.fn, 5)}${pad(m.hintAuto, 7)}${pad(fmtPct(m.precision), 10)}${pad(fmtPct(m.recall), 10)}${extra}`
    );
  }
  const o = s.overall;
  console.log(
    `${pad('всего', 10)}${pad(o.cases, 9)}${pad(o.boundaries, 8)}${pad(o.tp, 5)}${pad(o.fp, 5)}${pad(o.fn, 5)}${pad(o.hintAuto, 7)}${pad(fmtPct(o.precision), 10)}${pad(fmtPct(o.recall), 10)}`
  );
  console.log('FP — лишние знаки; «Подск.» — применённые автоматически подсказки (нарушение).');
  console.log('Точность = TP / (TP + FP + подсказки), лишние вмешательства = FP + подсказки.');
  console.log('Вставка — сторожевой режим: текст не должен меняться, полнота не измеряется.');
  console.log('');

  console.log('== По знакам (ввод + выделение; вставка — только лишние) ==');
  const classes = Object.keys(s.byClass).sort((a, b) => metrics.classOrder(a) - metrics.classOrder(b));
  if (classes.length === 0) {
    console.log('Нет изменений знаков.');
  } else {
    console.log(`${pad('Знак', 12)}${pad('TP', 5)}${pad('FP', 5)}${pad('Подск.', 8)}${pad('FN', 5)}${pad('Точность', 10)}Полнота`);
    for (const cls of classes) {
      const c = s.byClass[cls];
      console.log(`${pad(cls, 12)}${pad(c.tp, 5)}${pad(c.fp, 5)}${pad(c.hintAuto, 8)}${pad(c.fn, 5)}${pad(fmtPct(c.precision), 10)}${fmtPct(c.recall)}`);
    }
  }
  console.log('');

  console.log('== По категориям правил ==');
  const groupNames = Object.keys(report.byGroup).sort(
    (a, b) => Object.keys(GROUP_TITLES).indexOf(a) - Object.keys(GROUP_TITLES).indexOf(b)
  );
  console.log(`${pad('Категория', 22)}${pad('TP', 5)}${pad('FP', 5)}${pad('FN', 5)}${pad('Необяз.', 9)}Подсказок авто`);
  for (const name of groupNames) {
    const g = report.byGroup[name];
    console.log(
      `${pad(GROUP_TITLES[name] || name, 22)}${pad(g.tp, 5)}${pad(g.fp, 5)}${pad(g.fn, 5)}${pad(g.optional, 9)}${g.hintAuto}`
    );
  }
  console.log('');

  console.log('== Подсказки ==');
  console.log(`Подсказок в наборе (по режимам): ${o.hintGold}`);
  console.log(`Предложено вариантом: ${o.hintOffered}`);
  console.log(`Применено автоматически (нарушение): ${o.hintAuto}`);
  for (const v of s.hintAutoCases) {
    console.log(`  - ${v.id} [${MODE_TITLES[v.mode]}]: ${v.count}`);
  }
  console.log('');

  console.log('== Защищённые примеры ==');
  console.log(`Вмешательств: ${s.protectedViolations.length}`);
  for (const v of s.protectedViolations) {
    console.log(`  - ${v.id} [${MODE_TITLES[v.mode]}]: знаков ${v.marks}${v.misaligned ? ', изменены слова' : ''}`);
  }
  if (s.misaligned.length > 0) {
    console.log(`Изменены слова (не пунктуация): ${s.misaligned.length}`);
    for (const v of s.misaligned) console.log(`  - ${v.id} [${MODE_TITLES[v.mode]}]`);
  }
  console.log('');

  console.log('== Отмена (Backspace) ==');
  const u = report.undo;
  console.log(`Проверено вмешательств при вводе: ${u.checked}`);
  console.log(`Восстановлен исходный текст: ${u.restored}/${u.checked}`);
  console.log(`Без повторного срабатывания на том же пробеле: ${u.noRetrigger}/${u.checked}`);
  console.log(`Без повторной вставки знака при дальнейшем вводе: ${u.noReinsert}/${u.checked}`);
  for (const f of u.failures) {
    console.log(`  - ${f.id} (граница ${f.boundary}): restored=${f.restored}, retrigger=${f.retrigger}, reinserted=${f.reinserted}`);
  }
  console.log('');

  console.log('== Задержка ==');
  for (const mode of ['typing', 'selection', 'paste']) {
    const l = report.latency[mode];
    console.log(
      `${pad(MODE_TITLES[mode], 10)} n=${pad(l.n, 5)} p50=${pad(fmtNum(l.p50, 3), 8)} мс  p95=${pad(fmtNum(l.p95, 3), 8)} мс  max=${fmtNum(l.max, 3)} мс`
    );
  }
  console.log('');

  console.log('== Память ==');
  console.log(
    `heap до: ${fmtNum(report.memory.heapBeforeMb, 1)} МиБ, после: ${fmtNum(report.memory.heapAfterMb, 1)} МиБ, прирост: ${fmtNum(report.memory.deltaMb, 1)} МиБ`
  );
  console.log('');

  console.log('== Локальные счётчики ==');
  const c = report.counters;
  console.log(`Вмешательств при вводе: ${c.typingInterventions}`);
  console.log(`usageMetrics.punctuation: applied=${c.applied}, undone=${c.undone}, lateEdited=${c.lateEdited}`);
  console.log(`Счётчик applied совпадает с числом вмешательств: ${c.applied === c.typingInterventions ? 'да' : 'нет'}`);
  console.log(`Текст примеров в storage.local: ${report.storageLeaks.length === 0 ? 'нет' : `есть (${report.storageLeaks.length})`}`);
  for (const id of report.storageLeaks) console.log(`  - ${id}`);
  console.log('');

  console.log('== Сценарии ==');
  for (const sc of report.scenarios) {
    console.log(`${pad(sc.title, 48)} [${pad(MODE_TITLES[sc.mode] || sc.mode, 9)}] вмешательств: ${sc.count}/${sc.cases}`);
    if (verbose) for (const id of sc.ids) console.log(`  - ${id}`);
  }
  if (report.scenarios.length === 0) console.log('Сценарии пропущены (--no-scenarios).');
  console.log('');

  console.log('== Сравнение вариантов на одних данных ==');
  for (const [name, def] of Object.entries(VARIANTS)) {
    if (def.available && name === report.variant) {
      console.log(`${pad(name, 10)} ${def.title}: TP ${o.tp}, FP ${o.fp}, FN ${o.fn}`);
    } else if (def.available) {
      console.log(`${pad(name, 10)} ${def.title}: не запущен в этом прогоне`);
    } else {
      console.log(`${pad(name, 10)} ${def.title}: не реализован (этап ${def.stage})`);
    }
  }
  console.log('');

  console.log('== Гейт перед включением автоматических правок ==');
  if (report.gate.ok) {
    console.log('PASS: ноль вмешательств на защищённых примерах, подсказки не применяются автоматически.');
  } else {
    console.log(`FAIL: нарушений ${report.gate.violations.length}`);
    for (const v of report.gate.violations) {
      console.log(`  - [${v.type}] ${v.id} (${MODE_TITLES[v.mode] || v.mode}): ${v.detail}`);
    }
  }

  if (verbose) {
    console.log('');
    console.log('== Подробности по примерам ==');
    const byGroup = {};
    for (const r of report.perCase) {
      if (r.fp === 0 && r.fn === 0 && r.hintAuto === 0 && r.aligned) continue;
      (byGroup[r.group] || (byGroup[r.group] = [])).push(r);
    }
    for (const group of Object.keys(byGroup)) {
      console.log(`${GROUP_TITLES[group] || group}:`);
      for (const r of byGroup[group]) {
        console.log(
          `  ${r.id} [${MODE_TITLES[r.mode]}]: TP ${r.tp}, FP ${r.fp}, FN ${r.fn}, подсказок применено ${r.hintAuto}${r.aligned ? '' : ', изменены слова'}`
        );
      }
    }
  }
}

function loadReport(file) {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), file), 'utf8'));
}

function addViolations(gate, violations) {
  gate.violations.push(...violations);
  gate.ok = gate.violations.length === 0;
}

function compareReports(report, prev) {
  const incompatible = reason => { throw new Error('Несовместимая база: ' + reason); };
  if (prev.metricsVersion !== report.metricsVersion) incompatible('версия методики');
  if (prev.controlSetVersion !== report.controlSetVersion) incompatible('версия набора');
  if (prev.cases !== report.cases) incompatible('число примеров');
  const keys = data => {
    const ids = new Set();
    const pairs = new Set();
    for (const { id, mode } of data.perCase) {
      if (!id || !Object.hasOwn(MODE_TITLES, mode)) incompatible('идентификатор или режим');
      ids.add(id);
      const key = id + '|' + mode;
      if (pairs.has(key)) incompatible('повтор ' + key);
      pairs.add(key);
    }
    if (ids.size !== data.cases || pairs.size !== data.cases * 3) incompatible('неполный набор режимов');
    return pairs;
  };
  const expected = keys(prev);
  for (const key of keys(report)) if (!expected.has(key)) incompatible(key);
  const violations = [];
  for (const mode of ['typing', 'selection']) {
    for (const id of ['precision', 'recall']) {
      const before = prev.summary.byMode[mode][id];
      const after = report.summary.byMode[mode][id];
      for (const value of [before, after]) {
        if (value !== null && (!Number.isFinite(value) || value < 0 || value > 1)) incompatible(mode + ' ' + id);
      }
      if (before !== null && (after === null || after < before)) {
        violations.push({ type: 'regression', mode, id, detail: fmtPct(before) + ' → ' + fmtPct(after) });
      }
    }
  }
  return violations;
}

function printComparison(report, prev) {
  console.log(`Сравнение с ${prev.variant} (${prev.controlSetVersion}, ${prev.cases} примеров)`);
  const prevMap = new Map();
  for (const r of prev.perCase || []) prevMap.set(`${r.id}|${r.mode}`, r);
  const fixed = [];
  const broken = [];
  const closed = [];
  const lost = [];
  for (const r of report.perCase) {
    const p = prevMap.get(`${r.id}|${r.mode}`);
    if (!p) continue;
    const a = statusOf(p);
    const b = statusOf(r);
    if (a === b) continue;
    const label = `${r.id} [${MODE_TITLES[r.mode]}]`;
    if (a === 'violation' && b !== 'violation') fixed.push(label);
    else if (a !== 'violation' && b === 'violation') broken.push(label);
    else if (a === 'miss' && (b === 'ok' || b === 'clean')) closed.push(label);
    else if ((a === 'ok' || a === 'clean') && b === 'miss') lost.push(label);
  }
  const po = prev.summary.overall;
  const no = report.summary.overall;
  console.log(
    `Было: TP ${po.tp}, FP ${po.fp}, FN ${po.fn}  ->  Стало: TP ${no.tp}, FP ${no.fp}, FN ${no.fn}  (ΔTP ${no.tp - po.tp}, ΔFP ${no.fp - po.fp}, ΔFN ${no.fn - po.fn})`
  );
  const printList = (title, list) => {
    console.log(`${title}: ${list.length}`);
    for (const item of list) console.log(`  - ${item}`);
  };
  printList('Убраны лишние вмешательства', fixed);
  printList('Новые лишние вмешательства', broken);
  printList('Закрыты пропуски', closed);
  printList('Новые пропуски', lost);
  console.log('');
}

function parseArgs(argv) {
  const opts = {
    variant: 'current',
    save: null,
    compare: null,
    gate: false,
    noScenarios: false,
    noUndo: false,
    verbose: false,
    help: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg : arg.slice(0, eq);
    const inlineValue = eq === -1 ? null : arg.slice(eq + 1);
    const takeValue = () => (inlineValue !== null ? inlineValue : argv[++i]);
    switch (name) {
      case '--variant':
        opts.variant = takeValue();
        break;
      case '--save':
        opts.save = takeValue();
        break;
      case '--compare':
        opts.compare = takeValue();
        if (!opts.compare || opts.compare.startsWith('--')) throw new Error('--compare требует путь к базе');
        break;
      case '--gate':
        opts.gate = true;
        break;
      case '--no-scenarios':
        opts.noScenarios = true;
        break;
      case '--no-undo':
        opts.noUndo = true;
        break;
      case '--verbose':
      case '-v':
        opts.verbose = true;
        break;
      case '--help':
      case '-h':
        opts.help = true;
        break;
      default:
        throw new Error(`Неизвестный аргумент: ${arg}`);
    }
  }
  return opts;
}

function printUsage() {
  console.log(
    [
      'Usage: node scripts/benchmark_punctuation.js [options]',
      '',
      'Options:',
      '  --variant=NAME     Вариант правил: current (rules_v2 и model появятся на этапах A и E)',
      '  --save=FILE        Сохранить отчёт (без текстов примеров) в JSON',
      '  --compare=FILE     Сравнить с ранее сохранённым отчётом',
      '  --gate             Завершить с кодом 1, если гейт перед автоматическими правками не пройден',
      '  --no-scenarios     Пропустить сценарии (настройка выключена, RU отключён, чувствительное поле)',
      '  --no-undo          Пропустить проверку отмены по Backspace',
      '  --verbose, -v      Печатать подробности по примерам',
      '  --help, -h         Показать эту справку'
    ].join('\n')
  );
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(String(err && err.message ? err.message : err));
    printUsage();
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    printUsage();
    return;
  }

  let report;
  try {
    report = await runPunctuationBenchmark({
      variant: opts.variant,
      scenarios: !opts.noScenarios,
      undo: !opts.noUndo
    });
  } catch (err) {
    console.error(String(err && err.message ? err.message : err));
    process.exitCode = 2;
    return;
  }

  if (opts.compare) {
    try {
      const prev = loadReport(opts.compare);
      addViolations(report.gate, compareReports(report, prev));
      printComparison(report, prev);
    } catch (err) {
      console.error(`Не удалось сравнить с ${opts.compare}: ${String(err && err.message ? err.message : err)}`);
      process.exitCode = 2;
      return;
    }
  }

  printReport(report, { verbose: opts.verbose });

  if (opts.save) {
    const file = path.resolve(process.cwd(), opts.save);
    fs.writeFileSync(file, `${JSON.stringify(report)}\n`, 'utf8');
    console.log(`\nОтчёт сохранён: ${file}`);
  }

  if (opts.gate && !report.gate.ok) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  ISOLATION_SETTINGS,
  VARIANTS,
  GROUP_TITLES,
  MODE_TITLES,
  createEnv,
  createTypingRunner,
  runSelection,
  runCurrentVariant,
  runScenarios,
  runPunctuationBenchmark,
  statusOf,
  compactResult,
  compareReports,
  summarizeUndo,
  checkCoverage
};
