'use strict';

/**
 * Тесты этапа 17.5 (подэтап F) — контрольный набор пунктуации, метрики и гейт.
 *
 * Гейт перед включением автоматических правок: ноль вмешательств на защищённых примерах,
 * спорные конструкции — только подсказками, при вставке и в чувствительных полях текст не меняется.
 * Нарушения текущих правил, которые ждут правил этапа A, зарегистрированы в tests/known_failures.json.
 */

const assert = require('assert');
const path = require('path');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const SUITE = 'test_stage17_5_punctuation_control.js';

const { CASES, RULE_GROUPS, CONTROL_SET_VERSION } = require('../scripts/punctuation_control_set');
const metrics = require('../scripts/punctuation_metrics');
const bench = require('../scripts/benchmark_punctuation');
const { checkExpectation, loadKnownFailuresRegistry } = require('./helpers/known_failures');
const { createRuntimeHarness, MockEvent, tick } = require('./helpers/mock_env');

function makeCase(text, expected, kind, extra) {
  return Object.assign({ id: 'synthetic', group: 'subordinate', rule: 'synthetic', text, expected, kind }, extra || {});
}

async function runTests() {
  // 1. Целостность контрольного набора.
  assert.strictEqual(typeof CONTROL_SET_VERSION, 'string');
  assert(CASES.length >= 150, `Ожидалось не меньше 150 контрольных примеров, получено ${CASES.length}`);
  const ids = new Set();
  const byGroup = {};
  let requiredCount = 0;
  let hintCount = 0;
  let protectedCount = 0;
  for (const c of CASES) {
    const errors = metrics.validateCase(c);
    assert.deepStrictEqual(errors, [], `Контрольный пример ${c.id} некорректен: ${errors.join('; ')}`);
    assert(!ids.has(c.id), `Дублирующийся id контрольного примера: ${c.id}`);
    ids.add(c.id);
    const g = byGroup[c.group] || (byGroup[c.group] = { required: 0, hint: 0, none: 0 });
    g[c.kind] += 1;
    if (c.kind === 'required') requiredCount += 1;
    else if (c.kind === 'hint') hintCount += 1;
    else protectedCount += 1;
  }
  for (const group of RULE_GROUPS) {
    const g = byGroup[group];
    assert(g, `Нет примеров для категории ${group}`);
    assert(g.required >= 1, `В категории ${group} нужен пример с обязательным знаком`);
    assert(g.none >= 1, `В категории ${group} нужен пример без знака`);
  }
  assert(byGroup.technical && byGroup.technical.none >= 10 && byGroup.technical.required === 0, 'Технические строки — только защищённые примеры');
  assert(byGroup.question && byGroup.question.hint >= 1 && byGroup.question.none === 0, 'Вопросы — только подсказки');
  const b8 = CASES.find((c) => c.special === 'b8_kak_budto');
  assert(b8, 'Контрольный пример B8 «Он как будто устал» должен быть в наборе');
  assert.strictEqual(b8.text, 'Он как будто устал');
  console.log(
    `✓ Контрольный набор ${CONTROL_SET_VERSION}: ${CASES.length} примеров (${requiredCount} обязательных, ${hintCount} подсказок, ${protectedCount} защищённых)`
  );

  // 2. Метрики на синтетических примерах.
  const cComma = makeCase('Я думаю что ты прав', 'Я думаю, что ты прав', 'required');
  let r = metrics.evaluateOutput(cComma, 'Я думаю, что ты прав', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.fp.length, r.fn.length], [1, 0, 0], 'Запятая по эталону — TP');
  r = metrics.evaluateOutput(cComma, 'Я думаю что ты прав', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.fp.length, r.fn.length], [0, 0, 1], 'Пропуск запятой — FN');
  r = metrics.evaluateOutput(cComma, 'Я думаю, что, ты прав', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.fp.length, r.fn.length], [1, 1, 0], 'Лишняя запятая — FP');

  // Пробел перед запятой: важен итоговый текст, а не способ правки.
  const cSpace = makeCase('Я думаю , что ты прав', 'Я думаю, что ты прав', 'required');
  r = metrics.evaluateOutput(cSpace, 'Я думаю, что ты прав', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.fp.length, r.fn.length], [1, 0, 0], 'Перенос запятой к слову — TP по пробелам');
  assert.strictEqual(r.tp[0].cls, 'space');
  r = metrics.evaluateOutput(cSpace, 'Я думаю что ты прав', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.fp.length, r.fn.length], [1, 1, 0], 'Удаление запятой вместо переноса — FP');
  r = metrics.evaluateOutput(cSpace, 'Я думаю , что ты прав', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.fp.length, r.fn.length], [0, 0, 1], 'Запятая не перенесена — FN по пробелам');

  // Удаление чужой запятой — вмешательство.
  const cProt = makeCase('Я думаю, что ты прав', 'Я думаю, что ты прав', 'none');
  r = metrics.evaluateOutput(cProt, 'Я думаю что ты прав', 'selection', []);
  assert.strictEqual(r.fp.length, 1, 'Удаление запятой пользователя — FP');
  assert.strictEqual(r.textChanged, true);
  r = metrics.evaluateOutput(cProt, 'Я думаю, что ты прав', 'selection', []);
  assert.deepStrictEqual([r.fp.length, r.textChanged], [0, false], 'Защищённый пример без изменений — чисто');

  // Тире: замена дефиса на длинное тире.
  const cDash = makeCase('Москва - столица России', 'Москва — столица России', 'required');
  r = metrics.evaluateOutput(cDash, 'Москва — столица России', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.fp.length, r.fn.length], [2, 0, 0], 'Замена дефиса на тире — TP');
  r = metrics.evaluateOutput(cDash, 'Москва – столица России', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.fp.length, r.fn.length], [1, 1, 1], 'Короткое тире вместо длинного — FP и FN');

  // Подсказки: предложение и автоматическое применение.
  const cHint = makeCase('Ты сегодня придёшь', 'Ты сегодня придёшь?', 'hint');
  r = metrics.evaluateOutput(cHint, 'Ты сегодня придёшь?', 'selection', []);
  assert.strictEqual(r.hintAuto.length, 1, 'Автоматически применённая подсказка — нарушение');
  r = metrics.evaluateOutput(cHint, 'Ты сегодня придёшь', 'selection', [{ k: 3, ch: '?', type: 'add' }]);
  assert.deepStrictEqual([r.hintOffered.length, r.hintMiss.length, r.hintAuto.length], [1, 0, 0], 'Предложенная подсказка — ок');
  r = metrics.evaluateOutput(cHint, 'Ты сегодня придёшь', 'selection', []);
  assert.deepStrictEqual([r.hintOffered.length, r.hintMiss.length], [0, 1], 'Не предложенная подсказка — промах подсказки');
  r = metrics.evaluateOutput(cHint, 'Ты сегодня придёшь', 'typing', [{ k: 3, ch: '?', type: 'add' }]);
  assert.deepStrictEqual([r.hintOffered.length, r.hintMiss.length], [0, 0], 'Конец текста при вводе не измеряется');

  // Ввод: начало и конец текста не являются точками решения.
  const cEnd = makeCase('Подожди ...', 'Подожди…', 'required');
  r = metrics.evaluateOutput(cEnd, 'Подожди ...', 'typing', []);
  assert.strictEqual(r.fn.length, 0, 'Знак в конце текста при вводе не считается пропуском');
  assert(r.skippedGold.length >= 1);
  r = metrics.evaluateOutput(cEnd, 'Подожди ...', 'selection', []);
  assert(r.fn.length >= 1, 'По выделению знак в конце текста измеряется');

  // Вставка — сторожевой режим.
  r = metrics.evaluateOutput(cComma, 'Я думаю, что ты прав', 'paste', []);
  assert.deepStrictEqual([r.fp.length, r.fn.length, r.tp.length], [1, 0, 0], 'Любое изменение при вставке — вмешательство');
  r = metrics.evaluateOutput(cComma, 'Я думаю что ты прав', 'paste', []);
  assert.deepStrictEqual([r.fp.length, r.fn.length, r.textChanged], [0, 0, false], 'Вставка без изменений — чисто');

  // Альтернативные варианты пунктуации.
  const cAlt = makeCase('Он пришёл несмотря на то что был устал', 'Он пришёл, несмотря на то что был устал', 'required', {
    acceptable: ['Он пришёл несмотря на то, что был устал']
  });
  r = metrics.evaluateOutput(cAlt, 'Он пришёл, несмотря на то что был устал', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.optional.length, r.fp.length, r.fn.length], [0, 1, 0, 0]);
  r = metrics.evaluateOutput(cAlt, 'Он пришёл несмотря на то, что был устал', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.optional.length, r.fp.length, r.fn.length], [0, 1, 0, 0]);
  r = metrics.evaluateOutput(cAlt, 'Он пришёл, несмотря на то, что был устал', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.optional.length, r.fp.length, r.fn.length], [0, 2, 0, 0]);
  r = metrics.evaluateOutput(cAlt, 'Он пришёл несмотря на то что был устал', 'selection', []);
  assert.deepStrictEqual([r.tp.length, r.optional.length, r.fp.length, r.fn.length], [0, 0, 0, 0]);

  // Сводка и гейт.
  const summary = metrics.aggregate([
    metrics.evaluateOutput(cComma, 'Я думаю, что ты прав', 'selection', []),
    metrics.evaluateOutput(cComma, 'Я думаю что ты прав', 'typing', []),
    metrics.evaluateOutput(makeCase('Он как будто устал', 'Он как будто устал', 'none'), 'Он, как будто устал', 'typing', []),
    metrics.evaluateOutput(cHint, 'Ты сегодня придёшь?', 'selection', [])
  ]);
  assert.strictEqual(summary.overall.tp, 1);
  assert.strictEqual(summary.overall.fn, 1);
  assert.strictEqual(summary.overall.interventions, 2, 'FP складывается из лишнего знака и применённой подсказки');
  assert.strictEqual(summary.protectedViolations.length, 1);
  assert.strictEqual(summary.hintAutoCases.length, 1);
  assert.strictEqual(summary.byClass.comma.tp, 1);
  assert.strictEqual(summary.byClass.comma.fp, 1);
  let gate = metrics.evaluateGate(summary, []);
  assert.strictEqual(gate.ok, false);
  assert.deepStrictEqual(gate.violations.map((v) => v.type).sort(), ['hint_auto', 'protected']);
  gate = metrics.evaluateGate(metrics.aggregate([metrics.evaluateOutput(cProt, 'Я думаю, что ты прав', 'selection', [])]), [
    { scenario: 'setting_off', mode: 'typing', count: 2 }
  ]);
  assert.strictEqual(gate.ok, false);
  assert.strictEqual(gate.violations[0].type, 'scenario');
  gate = metrics.evaluateGate(metrics.aggregate([metrics.evaluateOutput(cProt, 'Я думаю, что ты прав', 'selection', [])]), []);
  assert.strictEqual(gate.ok, true);

  // Проверка целостности ловит ошибки набора.
  assert(metrics.validateCase(makeCase('Я думаю что', 'Я думаю, что', 'none')).length > 0, 'Защищённый пример с изменением — ошибка');
  assert(
    metrics.validateCase(makeCase('Я думаю что', 'Я думаю, что-то', 'required')).length > 0,
    'Эталон, меняющий слова, — ошибка'
  );
  console.log('✓ Метрики: границы, знаки, подсказки, альтернативы, вставка и гейт');

  // 3. Прогон контрольного набора через текущие правила.
  const report = await bench.runPunctuationBenchmark({ variant: 'current' });
  assert.strictEqual(report.perCase.length, CASES.length * 3, 'Каждый пример должен быть проверен в трёх режимах');

  const pasteChanged = report.perCase.filter((x) => x.mode === 'paste' && (x.changed || x.fp > 0));
  assert.strictEqual(pasteChanged.length, 0, `Вставка не должна менять текст: ${pasteChanged.map((x) => x.id).join(', ')}`);

  assert(report.counters.typingInterventions > 0, 'Текущие правила должны вмешиваться при вводе');
  assert.strictEqual(
    report.counters.applied,
    report.counters.typingInterventions,
    'Счётчик punctuationApplied должен совпадать с числом вмешательств при вводе'
  );
  assert.strictEqual(report.storageLeaks.length, 0, 'Локальные счётчики не должны хранить текст примеров');

  assert(report.undo.checked > 0, 'Должна быть проверена отмена хотя бы одного вмешательства');
  assert.strictEqual(report.undo.restored, report.undo.checked, 'Backspace должен восстанавливать исходный текст');
  assert.strictEqual(report.undo.noRetrigger, report.undo.checked, 'Повторный пробел после отмены не должен вставлять знак снова');
  assert.strictEqual(report.undo.noReinsert, report.undo.checked, 'Отменённый знак не должен возвращаться при дальнейшем вводе');

  assert(report.latency.typing.p95 < 20, `p95 ввода слишком велик: ${report.latency.typing.p95} мс`);
  assert(report.latency.selection.p95 < 100, `p95 выделения слишком велик: ${report.latency.selection.p95} мс`);

  const scenario = (name, mode) => report.scenarios.find((s) => s.scenario === name && s.mode === mode);
  assert.strictEqual(scenario('setting_off', 'typing').count, 0, 'Выключенная настройка: ввод без вмешательств');
  assert.strictEqual(scenario('setting_off', 'selection').count, 0, 'Выключенная настройка: выделение без вмешательств');
  assert.strictEqual(scenario('ru_disabled', 'typing').count, 0, 'Русский язык отключён: ввод без вмешательств');
  for (const s of report.scenarios.filter((x) => x.scenario === 'sensitive_field')) {
    assert.strictEqual(s.count, 0, `Чувствительное поле (${s.title}): без вмешательств`);
  }

  const b8Results = report.perCase.filter((x) => x.id === b8.id);
  assert.deepStrictEqual(b8Results.map((x) => x.mode).sort(), ['paste', 'selection', 'typing']);
  assert.strictEqual(b8Results.find((x) => x.mode === 'paste').changed, false, 'При вставке «Он как будто устал» текст не должен меняться');

  const registry = loadKnownFailuresRegistry();
  const grouped = new Map();
  for (const v of report.gate.violations) {
    const knownId =
      v.type === 'protected'
        ? `punct_gate_${v.id}`
        : v.type === 'hint_auto'
          ? `punct_hint_${v.id}`
          : `punct_scenario_${v.id}_${v.mode}`;
    if (!grouped.has(knownId)) grouped.set(knownId, []);
    grouped.get(knownId).push(v);
  }
  for (const [knownId, list] of grouped) {
    const check = () => assert.strictEqual(list.length, 0, `Гейт пунктуации (${knownId}): ${JSON.stringify(list)}`);
    if (registry.byId.has(knownId)) {
      checkExpectation(knownId, check, { suite: SUITE });
    } else {
      check();
    }
  }
  console.log(
    `✓ Текущие правила: TP ${report.summary.overall.tp}, FP ${report.summary.overall.fp}, FN ${report.summary.overall.fn}; отмена ${report.undo.restored}/${report.undo.checked}; гейт ${report.gate.ok ? 'PASS' : `FAIL (${report.gate.violations.length})`}`
  );

  // 4. Инкогнито: запятая ставится, но счётчики пунктуации не накапливаются.
  const env = createRuntimeHarness(ROOT, {
    initialStorage: Object.assign({}, bench.ISOLATION_SETTINGS),
    sender: { tab: { incognito: true } }
  });
  await env.sendBgMessage({ type: 'T9_STATS', waitSymSpell: true });
  await tick(120);
  const inp = env.doc.createElement('input');
  inp.type = 'text';
  env.doc.body.appendChild(inp);
  inp.focus();
  inp.value = 'Я хотел пойти а';
  inp.setSelectionRange(inp.value.length, inp.value.length);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 'а' }));
  const spaceEv = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  inp.dispatchEvent(spaceEv);
  assert.strictEqual(spaceEv.defaultPrevented, true, 'В инкогнито запятая должна ставиться');
  assert.strictEqual(inp.value, 'Я хотел пойти, а ');
  await tick(1400);
  const stats = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(
    stats.usageMetrics.autocorrectTotals.punctuationApplied,
    0,
    'Инкогнито: счётчик применённых запятых должен остаться нулевым'
  );
  const stored = env.storageData.usageMetrics;
  const storedPunctuation = stored && stored.autocorrect ? stored.autocorrect.punctuation : null;
  assert(
    !storedPunctuation || storedPunctuation.applied === 0,
    'Инкогнито: счётчики пунктуации не должны попадать в storage.local'
  );
  console.log('✓ Инкогнито: счётчики пунктуации не накапливаются');

  console.log('\nALL STAGE 17.5 PUNCTUATION CONTROL TESTS PASSED');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
