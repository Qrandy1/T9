'use strict';

/**
 * Тесты этапа 17.5 (подэтап F) — контрольный набор пунктуации, метрики и гейт.
 *
 * Гейт перед включением автоматических правок: ноль вмешательств на защищённых примерах,
 * спорные конструкции — только подсказками, при вставке и в чувствительных полях текст не меняется.
 * Нарушения текущих правил, которые ждут правил этапа A, зарегистрированы в tests/known_failures.json.
 */

const { visualText } = require('./helpers/mock_private_display');
const assert = require('assert');
const path = require('path');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const SUITE = 'test_stage17_5_punctuation_control.js';

const { CASES, RULE_GROUPS, CONTROL_SET_VERSION } = require('../scripts/punctuation_control_set');
const metrics = require('../scripts/punctuation_metrics');
const bench = require('../scripts/benchmark_punctuation');
const punctuationRules = require('../src/shared/01_contextual_punctuation');
const { checkExpectation, loadKnownFailuresRegistry } = require('./helpers/known_failures');
const { createRuntimeHarness, MockEvent, tick } = require('./helpers/mock_env');

function makeCase(text, expected, kind, extra) {
  return Object.assign({ id: 'synthetic', group: 'subordinate', rule: 'synthetic', text, expected, kind }, extra || {});
}

// Проверить границы исключения до checkExpectation, иначе новая ошибка станет XFAIL.
function checkKnownScope(entry, violations) {
  const seen = new Set();
  for (const v of violations) {
    assert(entry.modes.includes(v.mode) && !seen.has(v.mode), 'Неожиданный режим ' + v.mode);
    seen.add(v.mode);
    if (entry.caseIds) {
      assert(v.ids.length > 0 && new Set(v.ids).size === v.ids.length);
      for (const id of v.ids) assert(entry.caseIds.includes(id), 'Новый пример ' + id);
    }
  }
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
  assert.deepStrictEqual(gate.violations.map((v) => v.type).sort(), ['hint_auto', 'protected', 'recall']);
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

  const score = (c, output, mode = 'selection') => metrics.evaluateOutput(c, output, mode, []);
  const passes = results => metrics.evaluateGate(metrics.aggregate(results), []).ok;
  for (const wrong of ['Я думаю,, что ты прав', 'Я думаю,что ты прав', 'Я думаю ,что ты прав']) {
    assert.strictEqual(score(cComma, wrong).fp.length, 1, wrong);
  }
  const range = makeCase('10 - 15 минут', '10–15 минут', 'required');
  assert.strictEqual(score(range, range.expected).fp.length, 0);
  assert.strictEqual(score(range, '10 – 15 минут').fp[0].cls, 'space');
  const sequence = makeCase('Правда', 'Правда?!', 'required');
  assert.strictEqual(score(sequence, 'Правда!?').fp[0].cls, 'sequence');
  assert.strictEqual(score(sequence, sequence.expected).fp.length, 0);
  assert.strictEqual(score(cEnd, cEnd.expected).tp.filter(x => x.ch === '.').length, 3);

  for (const c of [makeCase('Правда!?', 'Правда?!', 'required'),
    makeCase('Я думаю,что', 'Я думаю, что', 'required')]) {
    assert.strictEqual(score(c, c.text).fn.length, 1);
    assert.strictEqual(score(c, c.expected).tp.length, 1);
    assert.strictEqual(score(c, c.expected).fp.length, 0);
  }
  const hint = makeCase('Значит ты придёшь', 'Значит, ты придёшь', 'hint');
  assert(!passes([score(hint, 'Значит! ты придёшь')]));
  assert(!passes([score(cComma, cComma.expected, 'paste')]));
  assert(!passes([score(cComma, 'Я думаю, что она права'), score(cComma, cComma.expected)]));
  const precisionStats = metrics.aggregate([score(cComma, cComma.expected), score(hint, hint.expected)]);
  assert.strictEqual(precisionStats.byClass.comma.precision, 0.5);
  assert.strictEqual(precisionStats.overall.precision, precisionStats.byMode.selection.precision);
  assert.strictEqual(precisionStats.overall.precision, precisionStats.byClass.comma.precision);
  const simulate = correct => CASES.flatMap(c => ['typing', 'selection', 'paste'].map(mode =>
    score(c, correct && mode !== 'paste' && c.kind === 'required' ? c.expected : c.text, mode)));
  assert(!passes(simulate(false)));
  const ideal = simulate(true);
  assert(passes(ideal));
  assert.deepStrictEqual(ideal.filter(x => x.fp.length || x.fn.length).map(x => x.id), []);
  await assert.rejects(bench.runSelection({ sendBgMessage: async () => ({ ok: false }) }, 'тест'), /T9_FIX_SELECTION/);
  const validUndo = { intervened: true, restored: true, retrigger: false, reinserted: false };
  const coverage = (items, complete = true) => bench.checkCoverage(bench.summarizeUndo(items), 1, complete);
  assert.deepStrictEqual(coverage([validUndo]), []);
  assert.strictEqual(coverage([validUndo], false)[0].type, 'incomplete');
  assert.strictEqual(coverage([])[0].type, 'undo');
  for (const change of [{ intervened: false }, { restored: false }, { retrigger: true }, { reinserted: true }]) {
    assert.strictEqual(coverage([{ ...validUndo, ...change }])[0].type, 'undo');
  }

  // 3. Прогон контрольного набора через текущие правила.
  const report = await bench.runPunctuationBenchmark({ variant: 'current' });
  assert.strictEqual(report.perCase.length, CASES.length * 3, 'Каждый пример должен быть проверен в трёх режимах');
  assert.strictEqual(report.gate.ok, true, 'Общие правила должны проходить пунктуационный гейт');
  assert.strictEqual(report.summary.protectedViolations.length, 0, 'Защищённые примеры не меняются');
  assert.strictEqual(report.summary.hintAutoCases.length, 0, 'Спорные правила не применяются автоматически');
  assert(report.summary.byMode.typing.precision >= 44 / 47, 'Точность ввода не ниже базы');
  assert(report.summary.byMode.typing.recall >= 44 / 132, 'Полнота ввода не ниже базы');
  assert(report.summary.byMode.selection.precision >= 12 / 14, 'Точность выделения не ниже базы');
  assert(report.summary.byMode.selection.recall >= 12 / 142, 'Полнота выделения не ниже базы');

  // 3a. The same context rule set serves selection and the live typing boundary.
  const applyRule = (text, opts) => punctuationRules.apply(text, opts).text;
  assert.strictEqual(applyRule('Я думаю что ты прав'), 'Я думаю, что ты прав');
  assert.strictEqual(applyRule('Не знаю как это сделать'), 'Не знаю, как это сделать');
  assert.strictEqual(applyRule('Если хочешь я помогу'), 'Если хочешь, я помогу');
  assert.strictEqual(applyRule('Он ушёл потому что устал'), 'Он ушёл, потому что устал');
  assert.strictEqual(applyRule('Он не пришёл а позвонил'), 'Он не пришёл, а позвонил');
  assert.strictEqual(applyRule('К сожалению я не смогу прийти'), 'К сожалению, я не смогу прийти');
  assert.strictEqual(
    applyRule('Я купил хлеб молоко сыр', {
      isFiniteVerb: word => word === 'купил',
      nominalReadings: () => [{ pos: 'noun', caseMask: 2 }],
      nominalListCompatible: () => true
    }),
    'Я купил хлеб, молоко, сыр',
    'Для перечисления требуются положительные морфологические признаки'
  );
  assert.strictEqual(applyRule('Человек читающий книгу сидел у окна'), 'Человек, читающий книгу, сидел у окна');
  assert.strictEqual(applyRule('Гуляя по парку я встретил друга'), 'Гуляя по парку, я встретил друга');
  assert.strictEqual(applyRule('Он улыбаясь говорил'), 'Он, улыбаясь, говорил');

  for (const text of [
    'Он как будто устал',
    'Я работаю как программист',
    'Мне есть что сказать',
    'Ему было что терять',
    'Мы ждём ответа уже который день',
    'Он пришёл только чтобы посмотреть'
  ]) {
    assert.strictEqual(applyRule(text), text, `Контекстная защита: ${text}`);
  }
  for (const text of ['Значит ты придёшь', 'Привет Андрей как дела', 'Андрей ты здесь',
    'Завтра в десять утра мы встречаемся', 'Ты сегодня придёшь', 'Он сделал по-моему']) {
    const result = punctuationRules.analyze(text);
    assert.strictEqual(result.edits.length, 0, `Спорный знак не применять автоматически: ${text}`);
    assert(result.suggestions.length > 0, `Для спорного контекста нужна подсказка: ${text}`);
    assert(result.suggestions.every(s => s.action === 'suggest' && s.reason && Number.isInteger(s.start)),
      'Подсказка должна содержать действие, диапазон и основание');
  }
  const boundary = (text, punctuationMode) => punctuationRules.findAtBoundary(text, { punctuationMode });
  assert.strictEqual(boundary('Я думаю что'), null);
  assert.strictEqual(boundary('Я думаю что угодно'), null);
  assert.strictEqual(boundary('Конечно мы придём', 'off'), null);
  assert.strictEqual(boundary('Конечно мы придём', 'careful').category, 'intro');
  assert.strictEqual(boundary('Я думаю что завтра', 'careful'), null);
  assert.strictEqual(boundary('Привет ,как дела ?', 'smart'), null);
  assert.strictEqual(boundary('Привет ,как дела ?', 'extended').category, 'typography');
  const boundaryEdit = boundary('Я думаю что завтра', 'smart');
  assert(boundaryEdit && boundaryEdit.action === 'apply');
  assert.strictEqual(boundaryEdit.replacement, ', что завтра');
  assert.strictEqual(boundaryEdit.originalSlice, ' что завтра');
  assert(Number.isInteger(boundaryEdit.start) && Number.isInteger(boundaryEdit.end));
  assert(boundaryEdit.reason && boundaryEdit.category === 'subordinate');

  const liveEnv = await bench.createEnv();
  const typingRunner = bench.createTypingRunner(liveEnv);
  assert.strictEqual((await typingRunner.typeThrough('Я думаю что ')).output, 'Я думаю что ');
  assert.strictEqual((await typingRunner.typeThrough('Я думаю что завтра ')).output, 'Я думаю, что завтра ');
  assert.strictEqual((await typingRunner.typeThrough('Я думаю что ты прав')).output, 'Я думаю, что ты прав');
  assert.strictEqual((await typingRunner.typeThrough('Он как будто устал')).output, 'Он как будто устал');
  assert.strictEqual((await typingRunner.typeThrough('Значит ты придёшь')).output, 'Значит ты придёшь');
  assert.strictEqual((await bench.runSelection(liveEnv, 'Он сказал что придёт')).output, 'Он сказал, что придёт');
  assert.strictEqual((await bench.runSelection(liveEnv, 'Привет Андрей как дела')).output, 'Привет Андрей как дела');
  // 17.5-A.1: отдельная матрица, чтобы сохранить исторические знаменатели F.2.
  const protectedChat = require('./helpers/punctuation_chat_cases');
  assert.strictEqual(new Set(protectedChat).size, 180);
  for (const text of protectedChat) {
    const typed = await typingRunner.typeThrough(text);
    assert(!typed.steps.some(step => step.changed), 'Преждевременная правка: ' + text);
    assert.strictEqual(typed.output, text);
    assert.strictEqual((await bench.runSelection(liveEnv, text)).output, text);
    assert.strictEqual((await typingRunner.paste(text)).output, text);
  }
  for (const prefix of ['В общем', 'Если что', 'Я буду пока', 'Мы работаем раз', 'Я хочу что']) {
    assert.notStrictEqual(punctuationRules.findAtBoundary(prefix)?.action, 'apply', prefix);
  }
  for (const [source, expected] of [
    ['В общем мы закончили', 'В общем, мы закончили'],
    ['Мы ждали пока он уйдёт', 'Мы ждали, пока он уйдёт'],
    ['Я написал что мы готовы', 'Я написал, что мы готовы'],
    ['Если что напиши мне', 'Если что, напиши мне'],
    ['Может быть он вернётся', 'Может быть, он вернётся']
  ]) {
    assert.strictEqual((await typingRunner.typeThrough(source)).output, expected);
    assert.strictEqual((await bench.runSelection(liveEnv, source)).output, expected);
  }
  assert.strictEqual(applyRule('Стол что стоит рядом', { isFiniteVerb: () => false }), 'Стол что стоит рядом');
  console.log('✓ A.1: 180 защищённых фраз, три режима и положительные пары');
  const englishOnlyEnv = await bench.createEnv({ enabledLanguages: ['en'] });
  assert.strictEqual((await bench.runSelection(englishOnlyEnv, 'Он сказал что придёт')).output, 'Он сказал что придёт');

  // 3b. Типографика (этап 17.5-B): отдельные правила и их переключатели.
  const typographyExpectations = [
    ['Привет ,как дела ?', 'Привет, как дела?'],
    ['Москва - столица России', 'Москва — столица России'],
    ['10 - 15 минут', '10–15 минут'],
    ['Он сказал "привет"', 'Он сказал «привет»'],
    ['Подожди ...', 'Подожди…'],
    ['- Привет', '— Привет'],
    ['Я думаю , что ты прав', 'Я думаю, что ты прав'],
    ['У меня есть новость : мы переезжаем', 'У меня есть новость: мы переезжаем'],
    ['Купи хлеб , молоко и сыр', 'Купи хлеб, молоко и сыр']
  ];
  for (const [input, expected] of typographyExpectations) {
    assert.strictEqual(applyRule(input), expected, `Типографика: ${input}`);
    assert.strictEqual((await bench.runSelection(liveEnv, input)).output, expected, `Выделение: ${input}`);
  }
  const protectedTechnical = [
    'Скинь ссылку https://example.com/a?b=1&c=2 пожалуйста',
    'Пиши на a.b-c@example.com или на test@mail.ru',
    'Запусти npm install --save-dev typescript@5.3.2',
    'Версия v1.2.3-beta.4 уже доступна',
    'Цена 3,14 рубля',
    'Значение 3.14 не менялось',
    'Сложи 2 + 2 и 10 - 5',
    'Код if (a == b) { return true; }',
    'Файл report_final-v2.txt лежит в папке',
    'ID 12345-67890 готов',
    'Встреча в 10:30',
    'Смешай 1:2 и 3:4',
    'Температура -5 градусов',
    'Купи смартфон с wi-fi модулем',
    'Скинь PR в GitHub пожалуйста',
    'Отметь #release и @team'
  ];
  for (const text of protectedTechnical) {
    assert.strictEqual(applyRule(text), text, `Техническая строка не должна меняться: ${text}`);
    assert.strictEqual((await bench.runSelection(liveEnv, text)).output, text, `Выделение сохраняет: ${text}`);
  }
  const typographyToggles = [
    ['typographySpaces', 'Я думаю , что ты прав'],
    ['typographyQuotes', 'Он сказал "привет"'],
    ['typographyEllipsis', 'Подожди ...'],
    ['typographyDash', 'Москва - столица России'],
    ['typographyRanges', '10 - 15 минут']
  ];
  for (const [flag, text] of typographyToggles) {
    assert.strictEqual(punctuationRules.apply(text, { [flag]: false }).text, text, `Переключатель ${flag} отключает своё правило`);
    assert.strictEqual(punctuationRules.apply(text, { typography: false }).text, text, 'Общий выключатель типографики');
  }
  assert.strictEqual(
    (await typingRunner.typeThrough('Москва - столица России')).output,
    'Москва — столица России',
    'Тире при вводе'
  );
  assert.strictEqual((await typingRunner.typeThrough('10 - 15 минут')).output, '10–15 минут', 'Диапазон при вводе');
  assert.strictEqual((await typingRunner.typeThrough('- Привет')).output, '— Привет', 'Реплика при вводе');
  assert.strictEqual((await typingRunner.typeThrough('Сложи 2 + 2 и 10 - 5')).output, 'Сложи 2 + 2 и 10 - 5', 'Калькулятор при вводе');
  assert.strictEqual((await typingRunner.typeThrough('ID 12345-67890 готов')).output, 'ID 12345-67890 готов', 'Идентификатор при вводе');
  assert.strictEqual(
    (await typingRunner.typeThrough('Привет ,как дела ?')).output,
    'Привет, как дела ?',
    'Пробел перед запятой при вводе; конечный знак без события ввода не оценивается'
  );

  const typoOffEnv = await bench.createEnv({
    typographySpaces: true,
    typographyQuotes: false,
    typographyEllipsis: false,
    typographyDash: false,
    typographyRanges: false
  });
  assert.strictEqual((await bench.runSelection(typoOffEnv, 'Он сказал "привет"')).output, 'Он сказал "привет"');
  assert.strictEqual((await bench.runSelection(typoOffEnv, 'Подожди ...')).output, 'Подожди ...');
  assert.strictEqual((await bench.runSelection(typoOffEnv, 'Москва - столица России')).output, 'Москва - столица России');
  assert.strictEqual((await bench.runSelection(typoOffEnv, '10 - 15 минут')).output, '10 - 15 минут');
  assert.strictEqual((await bench.runSelection(typoOffEnv, 'Я думаю , что ты прав')).output, 'Я думаю, что ты прав');
  const typoOffTyping = bench.createTypingRunner(typoOffEnv);
  assert.strictEqual((await typoOffTyping.typeThrough('Москва - столица России')).output, 'Москва - столица России');
  assert.strictEqual((await typoOffTyping.typeThrough('10 - 15 минут')).output, '10 - 15 минут');
  assert.strictEqual((await typoOffTyping.typeThrough('Я думаю , что ты прав')).output, 'Я думаю, что ты прав');

  assert.strictEqual(
    (await bench.runSelection(englishOnlyEnv, 'Москва - столица России')).output,
    'Москва - столица России',
    'При отключённом русском типографика не применяется'
  );

  // 3c. Этап 17.5-D: пунктуация из мини-панели только предлагается, затем принимается/отклоняется.
  for (const variant of [
    'Он пришёл несмотря на то, что был устал',
    'Он ушёл вместо того, чтобы попрощаться',
    'Он пришёл, несмотря на то что был устал'
  ]) {
    assert.strictEqual(applyRule(variant), variant, `Повторная проверка не меняет: ${variant}`);
  }
  const punctOnlyMsg = (text, extra) => Object.assign({
    type: 'T9_FIX_SELECTION',
    punctuationOnly: true,
    text,
    smartRussianCommas: true,
    typographySpaces: true,
    typographyQuotes: true,
    typographyEllipsis: true,
    typographyDash: true,
    typographyRanges: true,
    enabledLanguages: ['ru', 'en']
  }, extra || {});
  const punctPreviewRes = await liveEnv.sendBgMessage(punctOnlyMsg('Привет ,как дела ?'));
  assert(punctPreviewRes && punctPreviewRes.ok === true, 'punctuationOnly должен вернуть ok');
  assert.strictEqual(punctPreviewRes.fixedText, 'Привет, как дела?');
  assert(punctPreviewRes.edits.length >= 2 && punctPreviewRes.changedCount === punctPreviewRes.edits.length,
    'Превью должно вернуть список правок');
  assert(punctPreviewRes.edits.every((e) => typeof e.start === 'number' && typeof e.replacement === 'string' && e.reason));
  const punctAgain = await liveEnv.sendBgMessage(punctOnlyMsg(punctPreviewRes.fixedText));
  assert.strictEqual(punctAgain.fixedText, punctPreviewRes.fixedText, 'Повторная проверка не дублирует знаки');
  assert.strictEqual(punctAgain.changedCount, 0, 'Повторная проверка не находит правок');
  const punctWords = await liveEnv.sendBgMessage(punctOnlyMsg('првиет , как дела ?'));
  assert.strictEqual(punctWords.fixedText, 'првиет, как дела?', 'Пунктуация не меняет слова');
  const punctOff = await liveEnv.sendBgMessage(punctOnlyMsg('Привет ,как дела ?', { smartRussianCommas: false }));
  assert.strictEqual(punctOff.fixedText, 'Привет ,как дела ?');
  assert.strictEqual(punctOff.changedCount, 0);
  const punctEn = await liveEnv.sendBgMessage(punctOnlyMsg('Привет ,как дела ?', { enabledLanguages: ['en'] }));
  assert.strictEqual(punctEn.fixedText, 'Привет ,как дела ?');
  assert.strictEqual(punctEn.changedCount, 0);

  const previewEnv = await bench.createEnv({ selectionToolbarEnabled: true });
  const pDoc = previewEnv.doc;
  const pInput = pDoc.createElement('input');
  pInput.type = 'text';
  pDoc.body.appendChild(pInput);
  pInput.focus();
  pInput.value = 'Привет ,как дела ?';
  pInput.setSelectionRange(0, pInput.value.length);
  pInput.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
  await tick(30);
  const pHost = pDoc.getElementById('ru-t9-extension-host');
  const pShadow = pHost && pHost.shadowRoot;
  const pToolbar = pShadow && pShadow.querySelector('.t9-sel-toolbar');
  const pPreview = pShadow && pShadow.querySelector('.t9-punct-preview');
  assert(pToolbar && pToolbar.classList.contains('is-open'), 'Мини-панель должна открыться');
  const punctBtn = pToolbar.querySelector('[data-action="punctuation"]');
  assert(punctBtn && punctBtn.textContent === 'Пунктуация', 'В мини-панели нужна кнопка «Пунктуация»');
  punctBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  await tick(200);
  assert(pPreview && pPreview.classList.contains('is-open'), 'Превью пунктуации должно открыться');
  assert.strictEqual(pPreview.getAttribute('aria-hidden'), 'false');
  assert.strictEqual(visualText(pPreview.querySelector('.t9-punct-text')), 'Привет, как дела?');
  assert(pPreview.querySelectorAll('.t9-punct-item').length >= 2, 'Превью должно показать предлагаемые изменения');
  assert.strictEqual(pInput.value, 'Привет ,как дела ?', 'До подтверждения текст не меняется');
  const declineBtn = pPreview.querySelector('[data-preview-action="decline"]');
  declineBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  await tick(20);
  assert(!pPreview.classList.contains('is-open'), 'Отказ закрывает превью');
  assert.strictEqual(pInput.value, 'Привет ,как дела ?', 'Отказ не меняет текст');
  assert(pToolbar.classList.contains('is-open'), 'После отказа мини-панель остаётся доступной');

  punctBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  await tick(200);
  assert(pPreview.classList.contains('is-open'), 'Повторный клик снова открывает превью');
  const acceptBtn = pPreview.querySelector('[data-preview-action="accept"]');
  acceptBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  await tick(80);
  assert.strictEqual(pInput.value, 'Привет, как дела?', 'Принятие применяет предложенную пунктуацию');
  assert.strictEqual(pInput.selectionStart, 0);
  assert.strictEqual(pInput.selectionEnd, pInput.value.length, 'Выделение сохраняется после принятия');
  assert(!pPreview.classList.contains('is-open'), 'После принятия превью закрывается');

  punctBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  await tick(200);
  assert(!pPreview.classList.contains('is-open'), 'Повторная проверка уже исправленного не открывает превью');
  assert.strictEqual(pInput.value, 'Привет, как дела?', 'Повторная проверка не дублирует знаки');

  // Многострочное поле: границы абзацев сохраняются.
  const pArea = pDoc.createElement('textarea');
  pDoc.body.appendChild(pArea);
  pArea.focus();
  pArea.value = 'Привет ,мир\nКак дела ?';
  pArea.setSelectionRange(0, pArea.value.length);
  pArea.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
  await tick(30);
  punctBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  await tick(200);
  assert(pPreview.classList.contains('is-open'));
  assert.strictEqual(visualText(pPreview.querySelector('.t9-punct-text')), 'Привет, мир\nКак дела?');
  pPreview.querySelector('[data-preview-action="accept"]').dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  await tick(80);
  assert.strictEqual(pArea.value, 'Привет, мир\nКак дела?', 'Перенос строки сохраняется');

  // contenteditable: разметка (strong) сохраняется, правка идёт внутри текстового узла.
  const pCe = pDoc.createElement('div');
  pCe.setAttribute('contenteditable', 'true');
  pCe.isContentEditable = true;
  const pPara = pDoc.createElement('p');
  const pStrong = pDoc.createElement('strong');
  const pText = pDoc.createTextNode('Москва - столица России');
  pStrong.appendChild(pText);
  pPara.appendChild(pStrong);
  pCe.appendChild(pPara);
  pDoc.body.appendChild(pCe);
  pCe.focus();
  const pRange = pDoc.createRange();
  pRange.setStart(pText, 0);
  pRange.setEnd(pText, pText.data.length);
  pDoc.getSelection().removeAllRanges();
  pDoc.getSelection().addRange(pRange);
  pCe.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
  await tick(30);
  punctBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  await tick(200);
  assert(pPreview.classList.contains('is-open'), 'Превью для contenteditable');
  assert.strictEqual(visualText(pPreview.querySelector('.t9-punct-text')), 'Москва — столица России');
  pPreview.querySelector('[data-preview-action="accept"]').dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  await tick(80);
  assert.strictEqual(pText.data, 'Москва — столица России');
  assert.strictEqual(pCe.childNodes.length, 1);
  assert.strictEqual(pPara.childNodes.length, 1);
  assert.strictEqual(pPara.childNodes[0], pStrong, 'strong сохраняется');
  assert.strictEqual(pStrong.childNodes[0], pText, 'текстовый узел сохраняется');

  // Устаревшее превью не применяется после изменения текста.
  pInput.focus();
  pInput.value = 'Москва - столица России';
  pInput.setSelectionRange(0, pInput.value.length);
  pInput.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
  await tick(30);
  punctBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  await tick(200);
  assert(pPreview.classList.contains('is-open'));
  pInput.value = 'Другой текст';
  pPreview.querySelector('[data-preview-action="accept"]').dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  await tick(40);
  assert.strictEqual(pInput.value, 'Другой текст', 'Устаревшее превью не меняет новое содержимое');

  const baseline = require('../scripts/punctuation_baseline.json');
  assert.deepStrictEqual(bench.compareReports(report, baseline), []);
  for (const prop of ['metricsVersion', 'controlSetVersion', 'cases']) {
    assert.throws(() => bench.compareReports(report, { ...baseline, [prop]: 'old' }), /Несовместимая/);
  }
  for (const change of [{ id: 'foreign' }, { mode: 'unknown' }, { mode: 'selection' }]) {
    const perCase = baseline.perCase.slice();
    perCase[0] = { ...perCase[0], ...change };
    assert.throws(() => bench.compareReports(report, { ...baseline, perCase }), /Несовместимая/);
  }
  for (const mode of ['typing', 'selection']) {
    for (const id of ['precision', 'recall']) {
      const candidate = structuredClone(report);
      candidate.summary.overall[id] = 1;
      candidate.summary.byMode[mode][id] = 0;
      const regressions = bench.compareReports(candidate, report);
      assert.deepStrictEqual(regressions.map(v => [v.mode, v.id]), [[mode, id]]);
    }
  }
  assert.strictEqual(report.undo.checked, report.counters.typingInterventions);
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
  const scenarioEntry = registry.byId.get('punct_scenario_ru_disabled_selection');
  if (scenarioEntry) {
    assert.throws(() => checkKnownScope(scenarioEntry, [{ mode: 'selection',
      ids: [...scenarioEntry.caseIds.slice(1), 'new_case'] }]), /Новый пример/);
  }
  const grouped = new Map();
  for (const v of report.gate.violations) {
    assert(['protected', 'hint_auto', 'scenario'].includes(v.type), JSON.stringify(v));
    const knownId =
      v.type === 'protected'
        ? `punct_gate_${v.id}`
        : v.type === 'hint_auto'
          ? `punct_hint_${v.id}`
          : `punct_scenario_${v.id}_${v.mode}`;
    if (!grouped.has(knownId)) grouped.set(knownId, []);
    grouped.get(knownId).push(v);
  }
  for (const entry of registry.list) {
    if (entry.suite === SUITE && !grouped.has(entry.id)) grouped.set(entry.id, []);
  }
  for (const [knownId, list] of grouped) {
    const check = () => assert.strictEqual(list.length, 0, `Гейт пунктуации (${knownId}): ${JSON.stringify(list)}`);
    if (registry.byId.has(knownId)) {
      checkKnownScope(registry.byId.get(knownId), list);
      checkExpectation(knownId, check, { suite: SUITE });
    } else {
      check();
    }
  }
  console.log(
    `✓ Текущие правила: TP ${report.summary.overall.tp}, FP ${report.summary.overall.fp}, FN ${report.summary.overall.fn}; отмена ${report.undo.restored}/${report.undo.checked}; гейт ${report.gate.ok ? 'PASS' : `FAIL (${report.gate.violations.length})`}`
  );

  // Count separate undo actions across fields, without storing phrases.
  await liveEnv.clientChrome.storage.local.set({learningEnabled: true, adaptiveAutocorrect: true});
  const sample = 'Я думаю что завтра ';
  for (let n = 1; n <= 3; n++) {
    const undo = await typingRunner.undoCheck(sample, 4);
    assert(undo.restored && !undo.retrigger);
    await tick(80);
    assert.strictEqual(JSON.stringify(liveEnv.storageData.punctuationUndoCounts), JSON.stringify({subordinate: n}));
  }
  assert.strictEqual((await typingRunner.typeThrough(sample)).output, sample);
  assert.strictEqual((await typingRunner.typeThrough('Конечно ')).output, 'Конечно, ');
  await liveEnv.clientChrome.storage.local.set({punctuationUndoCounts: {}});
  assert.strictEqual((await typingRunner.typeThrough(sample)).output, 'Я думаю, что завтра ');

  // 4. Инкогнито: запятая ставится, но счётчики пунктуации не накапливаются.
  const env = createRuntimeHarness(ROOT, {
    initialStorage: Object.assign({}, bench.ISOLATION_SETTINGS, {learningEnabled: true}),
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
  inp.dispatchEvent(new MockEvent('keydown', {key: 'Backspace', bubbles: true, cancelable: true}));
  await tick(1400);
  assert(!env.storageData.punctuationUndoCounts);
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
