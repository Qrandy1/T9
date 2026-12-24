#!/usr/bin/env node
'use strict';

/**
 * Автотест-бенчмарк качества автокоррекции RU/EN T9 (~130 реальных кейсов).
 * Загружает реальные data/ru_dict.txt.gz, data/en_dict.txt.gz и data/bigrams.json,
 * прогоняет грязные опечатки, слипшиеся слова, фонетику, раскладку, контекст
 * и валидные слова (проверка на ложные срабатывания).
 *
 * Запуск:
 *   node scripts/benchmark.js
 */

const fs = require('fs');
const path = require('path');
const v8 = require('v8');
const vm = require('vm');
const { EXTENSION_BASE, ADMIN_UI } = require('../tests/helpers/mock_sender');

function triggerBenchmarkGC() {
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

const ROOT = path.resolve(__dirname, '..');

const TYPO_CASES = [
  // 1. Соседние клавиши (RU + EN)
  { word: 'привеи', expected: 'привет', group: 'adjacent' },
  { word: 'привеик', expected: 'привет', group: 'adjacent' },
  { word: 'кск', expected: 'как', group: 'adjacent' },
  { word: 'иак', expected: 'так', group: 'adjacent' },
  { word: 'чтр', expected: 'что', group: 'adjacent' },
  { word: 'врт', expected: 'вот', group: 'adjacent' },
  { word: 'нормаоьнл', expected: 'нормально', group: 'adjacent' },
  { word: 'хорлшо', expected: 'хорошо', group: 'adjacent' },
  { word: 'сегодея', expected: 'сегодня', group: 'adjacent' },
  { word: 'завтаа', expected: 'завтра', group: 'adjacent' },
  { word: 'спасибг', expected: 'спасибо', group: 'adjacent' },
  { word: 'покалуста', expected: 'пожалуйста', group: 'adjacent' },
  { word: 'крт', expected: 'кто', group: 'adjacent' },
  { word: 'глк', expected: 'где', group: 'adjacent' },
  { word: 'тебч', expected: 'тебя', group: 'adjacent' },
  { word: 'мегя', expected: 'меня', group: 'adjacent' },
  { word: 'очкнь', expected: 'очень', group: 'adjacent' },
  { word: 'толтко', expected: 'только', group: 'adjacent' },
  { word: 'модкт', expected: 'может', group: 'adjacent' },
  { word: 'почнму', expected: 'почему', group: 'adjacent' },
  { word: 'когжа', expected: 'когда', group: 'adjacent' },
  { word: 'злесь', expected: 'здесь', group: 'adjacent' },
  { word: 'мржно', expected: 'можно', group: 'adjacent' },
  { word: 'нудео', expected: 'нужно', group: 'adjacent' },
  { word: 'будкт', expected: 'будет', group: 'adjacent' },
  { word: 'thst', expected: 'that', group: 'adjacent' },
  { word: 'whst', expected: 'what', group: 'adjacent' },
  { word: 'wuth', expected: 'with', group: 'adjacent' },
  { word: 'mornong', expected: 'morning', group: 'adjacent' },
  { word: 'plrase', expected: 'please', group: 'adjacent' },

  // 2. Перестановки соседних букв
  { word: 'првиет', expected: 'привет', group: 'transpose' },
  { word: 'спсаибо', expected: 'спасибо', group: 'transpose' },
  { word: 'всое', expected: 'все', group: 'transpose' },
  { word: 'нормальон', expected: 'нормально', group: 'transpose' },
  { word: 'сегдоня', expected: 'сегодня', group: 'transpose' },
  { word: 'завтар', expected: 'завтра', group: 'transpose' },
  { word: 'здрасвтуй', expected: 'здравствуй', group: 'transpose' },
  { word: 'коенчно', expected: 'конечно', group: 'transpose' },
  { word: 'хороош', expected: 'хорошо', group: 'transpose' },
  { word: 'нраивтся', expected: 'нравится', group: 'transpose' },
  { word: 'teh', expected: 'the', group: 'transpose' },
  { word: 'hte', expected: 'the', group: 'transpose' },
  { word: 'fomr', expected: 'from', group: 'transpose' },
  { word: 'becuase', expected: 'because', group: 'transpose' },
  { word: 'thier', expected: 'their', group: 'transpose' },

  // 3. Лишние, пропущенные и залипшие буквы (3+ подряд)
  { word: 'привввет', expected: 'привет', group: 'repeats_omit' },
  { word: 'првет', expected: 'привет', group: 'repeats_omit' },
  { word: 'очееень', expected: 'очень', group: 'repeats_omit' },
  { word: 'даааа', expected: 'да', group: 'repeats_omit' },
  { word: 'нееет', expected: 'нет', group: 'repeats_omit' },
  { word: 'прииивет', expected: 'привет', group: 'repeats_omit' },
  { word: 'спааасибо', expected: 'спасибо', group: 'repeats_omit' },
  { word: 'пожалуста', expected: 'пожалуйста', group: 'repeats_omit' },
  { word: 'коментарий', expected: 'комментарий', group: 'repeats_omit' },
  { word: 'програмист', expected: 'программист', group: 'repeats_omit' },
  { word: 'здраствуйте', expected: 'здравствуйте', group: 'repeats_omit' },
  { word: 'hellooo', expected: 'hello', group: 'repeats_omit' },
  { word: 'pleaaase', expected: 'please', group: 'repeats_omit' },
  { word: 'dont', expected: "don't", group: 'repeats_omit' },
  { word: 'didnt', expected: "didn't", group: 'repeats_omit' },
  { word: 'recieve', expected: 'receive', group: 'repeats_omit' },
  { word: 'definately', expected: 'definitely', group: 'repeats_omit' },

  // 4. Русская фонетика и орфография
  { word: 'сичас', expected: 'сейчас', group: 'phonetic' },
  { word: 'здраствуй', expected: 'здравствуй', group: 'phonetic' },
  { word: 'извените', expected: 'извините', group: 'phonetic' },
  { word: 'вапще', expected: 'вообще', group: 'phonetic' },
  { word: 'карова', expected: 'корова', group: 'phonetic' },
  { word: 'што', expected: 'что', group: 'phonetic' },
  { word: 'придёться', expected: 'придётся', group: 'phonetic' },
  { word: 'кажеться', expected: 'кажется', group: 'phonetic' },
  { word: 'пажалуста', expected: 'пожалуйста', group: 'phonetic' },
  { word: 'малако', expected: 'молоко', group: 'phonetic' },
  { word: 'сабака', expected: 'собака', group: 'phonetic' },
  { word: 'харашо', expected: 'хорошо', group: 'phonetic' },
  { word: 'зделать', expected: 'сделать', group: 'phonetic' },
  { word: 'безплатно', expected: 'бесплатно', group: 'phonetic' },
  { word: 'празник', expected: 'праздник', group: 'phonetic' },
  { word: 'серце', expected: 'сердце', group: 'phonetic' },
  { word: 'чесный', expected: 'честный', group: 'phonetic' },
  { word: 'сонце', expected: 'солнце', group: 'phonetic' },

  // 5. Слипшиеся слова
  { word: 'незнаю', expected: 'не знаю', group: 'split' },
  { word: 'потомучто', expected: 'потому что', group: 'split' },
  { word: 'приветкак', expected: 'привет как', group: 'split' },
  { word: 'чтоделаешь', expected: 'что делаешь', group: 'split' },
  { word: 'какдела', expected: 'как дела', group: 'split' },
  { word: 'доброеутро', expected: 'доброе утро', group: 'split' },
  { word: 'таккак', expected: 'так как', group: 'split' },
  { word: 'насамом', expected: 'на самом', group: 'split' },
  { word: 'всехорошо', expected: 'всё хорошо', group: 'split' },
  { word: 'спасибобольшое', expected: 'спасибо большое', group: 'split' },
  { word: 'thankyou', expected: 'thank you', group: 'split' },
  { word: 'goodmorning', expected: 'good morning', group: 'split' },

  // 6. Забытая раскладка (RU <-> EN)
  { word: 'ghbdtn', expected: 'привет', group: 'layout' },
  { word: 'rfr', expected: 'как', group: 'layout' },
  { word: 'руддщ', expected: 'hello', group: 'layout' },
  { word: 'yjhvfkmyj', expected: 'нормально', group: 'layout' },
  { word: 'ghjcnj', expected: 'просто', group: 'layout' },
  { word: 'pfxtv', expected: 'зачем', group: 'layout' },
  { word: 'pfdnhf', expected: 'завтра', group: 'layout' },
  { word: 'crjkmrj', expected: 'сколько', group: 'layout' },
  { word: 'здуфыу', expected: 'please', group: 'layout' },
  { word: 'цщкдв', expected: 'world', group: 'layout' },

  // 7. Контекст (prevWord из биграмм)
  { word: 'дкла', prevWord: 'как', expected: 'дела', group: 'context' },
  { word: 'большре', prevWord: 'спасибо', expected: 'большое', group: 'context' },
  { word: 'уто', prevWord: 'доброе', expected: 'утро', group: 'context' },
  { word: 'вечео', prevWord: 'добрый', expected: 'вечер', group: 'context' },
  { word: 'mornign', prevWord: 'good', expected: 'morning', group: 'context' },

  // 8. Real-word опечатки в контексте (опечатка попала в другое реальное слово)
  { word: 'кок', prevWord: 'привет', expected: 'как', group: 'realword' },
  { word: 'доя', prevWord: 'только', expected: 'для', group: 'realword' },
  { word: 'деда', prevWord: 'как', expected: 'дела', group: 'realword' },
  { word: 'туи', prevWord: 'я', expected: 'тут', group: 'realword' },
  { word: 'ate', prevWord: 'how', expected: 'are', group: 'realword' }
];

// 9. Контекстный префиксный ранжировщик (v0.98: prev2Word + prevWord + N-граммы)
const CONTEXT_PREFIX_CASES = [
  { prefix: 'г', prev2Word: 'в', prevWord: 'новом', expected: 'году', topN: 3 },
  { prefix: 'д', prev2Word: 'на', prevWord: 'самом', expected: 'деле', topN: 1 },
  { prefix: 'у', prev2Word: '', prevWord: 'доброе', expected: 'утро', topN: 2 },
  { prefix: 'a', prev2Word: 'as', prevWord: 'soon', expected: 'as', topN: 1 },
  { prefix: 't', prev2Word: 'looking', prevWord: 'forward', expected: 'to', topN: 2 }
];

// Валидные слова, сленг, имена, аббревиатуры и редкие формы — НЕ должны ложно исправляться!
const VALID_WORDS = [
  // Сленг / IT
  'вайб', 'кринж', 'рофл', 'деплой', 'апрув', 'созвон', 'токен', 'кэшбэк', 'чилить', 'фича',
  // Имена (включая отсутствующие в словаре)
  'Айнар', 'Артём', 'Алиса', 'Тимур', 'Илон', 'Кирилл', 'Саша',
  // Аббревиатуры
  'МФЦ', 'РФ', 'СНГ', 'HTML', 'API', 'URL', 'PDF', 'CSS', 'USA',
  // Обычные короткие/средние слова
  'код', 'ток', 'сок', 'дом', 'кот', 'лес', 'мир', 'час', 'год', 'брат', 'сон',
  // Редкие валидные формы
  'программируемыми', 'достопримечательностями', 'сосредоточенности'
];

// Валидные контекстные пары — проверка на 0 ложных замен в контексте (D1)
const VALID_CONTEXT_PAIRS = [
  { prevWord: 'привет', word: 'как' },
  { prevWord: 'как', word: 'дела' },
  { prevWord: 'спасибо', word: 'большое' },
  { prevWord: 'доброе', word: 'утро' },
  { prevWord: 'добрый', word: 'вечер' },
  { prevWord: 'good', word: 'morning' },
  { prevWord: 'how', word: 'are' },
  { prevWord: 'без', word: 'проблем' },
  { prevWord: 'для', word: 'работы' },
  { prevWord: 'к', word: 'сожалению' },
  { prevWord: 'на', word: 'столе' },
  { prevWord: 'в', word: 'доме' },
  { prevWord: 'о', word: 'проекте' },
  { prevWord: 'после', word: 'обеда' },
  { prevWord: 'looking', word: 'forward' },
  { prevWord: 'thank', word: 'you' }
];

// Корректные предложения — пословный прогон T9_AUTOCORRECT с левым контекстом (0 FP)
const VALID_SENTENCES = [
  'Привет как дела сегодня',
  'Спасибо большое за помощь с проектом',
  'В новом доме на столе лежит книга',
  'Мы обсудили договор после обеда в офисе',
  'Please send the final report before Friday',
  'We need to check the server status today',
  'Looking forward to seeing you tomorrow morning',
  'Айнар и Алиса обсудили новый релиз плагина'
];

function createRuntimeEnv() {
  const storageData = {
    ...require(path.join(ROOT, 'tests/helpers/disclosure')).accepted(),
    autocorrectAggressiveness: 'normal',
    yoMode: 'force',
    keyboardProximity: true,
    hyphenSupport: true,
    ignoreUppercase: true,
    minAutocorrectLength: 3
  };
  const listeners = [];
  const chrome = {
    runtime: {
      lastError: null,
      getURL: (rel) => rel === '' ? EXTENSION_BASE : path.join(ROOT, rel),
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onInstalled: { addListener() {} }
    },
    storage: {
      local: {
        get(defaults, cb) {
          const out = { ...defaults, ...storageData };
          if (cb) cb(out);
          return Promise.resolve(out);
        },
        set(items, cb) {
          Object.assign(storageData, items);
          if (cb) cb();
          return Promise.resolve();
        }
      },
      onChanged: { addListener() {} }
    }
  };

  const sandbox = {
    console, setTimeout, clearTimeout, performance: globalThis.performance, URL,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    chrome,
    fetch(p) {
      const buf = fs.readFileSync(p);
      return Promise.resolve({
        ok: true,
        body: new Blob([buf]).stream(),
        arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
        text: () => Promise.resolve(buf.toString('utf8')),
        json: () => Promise.resolve(JSON.parse(buf.toString('utf8')))
      });
    },
    importScripts(...files) {
      for (const f of files) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
      }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);

  const enginePath = path.join(ROOT, 'engine.js');
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'languages.js'), 'utf8'), ctx, { filename: 'languages.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'settings.js'), 'utf8'), ctx, { filename: 'settings.js' });
  if (fs.existsSync(enginePath)) {
    vm.runInContext(fs.readFileSync(enginePath, 'utf8'), ctx, { filename: 'engine.js' });
  }
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });

  function send(msg, sender = {}) {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (resp) => {
        if (done) return;
        done = true;
        resolve(resp);
      };
      let handled = false;
      for (const fn of listeners) {
        if (fn(require(path.join(ROOT, 'tests/helpers/disclosure')).editorMessage(storageData, msg), sender, finish) === true) handled = true;
      }
      if (!handled && !done) reject(new Error('Unhandled message ' + msg.type));
    });
  }

  return { send, sandbox };
}

function applyCaseSimple(word, original) {
  if (!word || !original) return word;
  if (original.length >= 2 && original === original.toUpperCase() && original !== original.toLowerCase()) {
    return word.toUpperCase();
  }
  const f = original[0];
  if (f && f === f.toUpperCase() && f !== f.toLowerCase()) {
    return word[0].toUpperCase() + word.slice(1);
  }
  return word;
}

function measureContentInitBudget() {
  const contentPath = path.join(ROOT, 'content.js');
  const contentBytes = fs.statSync(contentPath).size;
  const contentCode = fs.readFileSync(contentPath, 'utf8');
  const langCode = fs.readFileSync(path.join(ROOT, 'languages.js'), 'utf8');
  const settingsCode = fs.readFileSync(path.join(ROOT, 'settings.js'), 'utf8');
  const emojiCode = fs.readFileSync(path.join(ROOT, 'emoji.js'), 'utf8');

  const langScript = new vm.Script(langCode, { filename: 'languages.js' });
  const settingsScript = new vm.Script(settingsCode, { filename: 'settings.js' });
  const emojiScript = new vm.Script(emojiCode, { filename: 'emoji.js' });
  const contentScript = new vm.Script(contentCode, { filename: 'content.js' });

  function runOneFrame(isTinySubframe) {
    const listeners = Object.create(null);
    const doc = {
      nodeType: 9,
      activeElement: null,
      referrer: '',
      hidden: false,
      documentElement: { nodeType: 1, tagName: 'HTML' },
      body: { nodeType: 1, tagName: 'BODY' },
      addEventListener(type, fn) {
        if (!listeners[type]) listeners[type] = [];
        listeners[type].push(fn);
      },
      removeEventListener() {},
      getElementById() { return null; }
    };
    const topObj = {};
    const win = {
      location: { href: 'https://example.com/', hostname: 'example.com', protocol: 'https:' },
      innerWidth: isTinySubframe ? 10 : 1280,
      innerHeight: isTinySubframe ? 10 : 800,
      scrollX: 0,
      scrollY: 0,
      addEventListener() {},
      matchMedia: () => ({ matches: false })
    };
    win.self = win;
    win.top = isTinySubframe ? topObj : win;

    const frameSandbox = {
      console, setTimeout, clearTimeout, performance: globalThis.performance, URL,
      Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
      requestAnimationFrame: (fn) => fn(),
      document: doc,
      window: win,
      Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
      chrome: {
        runtime: { lastError: null, sendMessage() {} },
        storage: {
          local: { get(d, cb) { if (cb) cb(d); return Promise.resolve(d); }, set(i, cb) { if (cb) cb(); return Promise.resolve(); } },
          onChanged: { addListener() {} }
        }
      }
    };
    frameSandbox.globalThis = frameSandbox;
    frameSandbox.self = frameSandbox;
    const frameCtx = vm.createContext(frameSandbox);
    langScript.runInContext(frameCtx);
    settingsScript.runInContext(frameCtx);
    emojiScript.runInContext(frameCtx);

    const t0 = performance.now();
    contentScript.runInContext(frameCtx);
    const dt = performance.now() - t0;
    return {
      dt,
      skipped: Boolean(frameSandbox.__RU_T9_SKIPPED_SUBFRAME__),
      focusinCount: (listeners.focusin || []).length,
      keydownCount: (listeners.keydown || []).length
    };
  }

  // Прогрев JIT (3 прогона)
  for (let i = 0; i < 3; i += 1) {
    runOneFrame(false);
    runOneFrame(true);
  }

  const RUNS = 20;
  let normalSum = 0;
  let tinySum = 0;
  let tinyAllSkipped = true;
  let normalLazyOk = true;
  for (let i = 0; i < RUNS; i += 1) {
    const rNorm = runOneFrame(false);
    normalSum += rNorm.dt;
    if (rNorm.focusinCount !== 1 || rNorm.keydownCount !== 0) normalLazyOk = false;
    const rTiny = runOneFrame(true);
    tinySum += rTiny.dt;
    if (!rTiny.skipped || rTiny.focusinCount !== 0) tinyAllSkipped = false;
  }

  return {
    contentBytes,
    contentKb: contentBytes / 1024,
    normalAvgMs: normalSum / RUNS,
    tinyAvgMs: tinySum / RUNS,
    tinyAllSkipped,
    normalLazyOk
  };
}

async function runBenchmark() {
  const { send } = createRuntimeEnv();
  const stats = await send({ type: 'T9_STATS', waitSymSpell: true }, ADMIN_UI);
  console.log(
    `\n[Benchmark] Словари загружены: ${stats.totalWords} слов (RU: ${stats.ruWords}, EN: ${stats.enWords}), базовый старт: ${stats.loadTimeMs.toFixed(1)} мс, SymSpell: CPU ${(stats.symSpellCpuMs || stats.symSpellTimeMs || 0).toFixed(1)} мс / wall ${(stats.symSpellWallMs || 0).toFixed(1)} мс, ключей d<=2: ${stats.del1Keys}`
  );
  console.log(`[Benchmark] Кейсов опечаток: ${TYPO_CASES.length}, валидных слов: ${VALID_WORDS.length}, всего: ${TYPO_CASES.length + VALID_WORDS.length}\n`);

  let typoHits = 0;
  let queryElapsedSumMs = 0;
  let queryCount = 0;
  let apiErrors = 0;
  const typoFails = [];
  const groupStats = Object.create(null);

  function assertApiOk(res, contextLabel) {
    if (!res || res.ok !== true) {
      apiErrors += 1;
      console.error(`  [API ERROR] ${contextLabel}: ${JSON.stringify(res)}`);
      return false;
    }
    return true;
  }

  for (const tc of TYPO_CASES) {
    if (!groupStats[tc.group]) groupStats[tc.group] = { pass: 0, total: 0 };
    groupStats[tc.group].total += 1;

    const t0 = performance.now();
    const res = await send({
      type: 'T9_AUTOCORRECT',
      word: tc.word,
      prevWord: tc.prevWord || ''
    });
    queryElapsedSumMs += performance.now() - t0;
    queryCount += 1;
    assertApiOk(res, `T9_AUTOCORRECT("${tc.word}")`);

    const actual = res && res.ok === true && res.autocorrect ? res.autocorrect : null;
    if (actual === tc.expected) {
      typoHits += 1;
      groupStats[tc.group].pass += 1;
    } else {
      const qRes = await send({
        type: 'T9_QUERY',
        prefix: tc.word,
        prevWord: tc.prevWord || '',
        limit: 5
      });
      assertApiOk(qRes, `T9_QUERY("${tc.word}")`);
      typoFails.push({
        group: tc.group,
        word: tc.prevWord ? `${tc.prevWord} + "${tc.word}"` : tc.word,
        expected: tc.expected,
        actual: actual || '(нет замены)',
        topSuggestions: (qRes && qRes.suggestions) || []
      });
    }
  }

  let fpCount = 0;
  const fpList = [];
  for (const vw of VALID_WORDS) {
    const directRes = await send({ type: 'T9_AUTOCORRECT', word: vw });
    assertApiOk(directRes, `VALID_WORDS("${vw}")`);
    const actual = directRes && directRes.ok === true && directRes.autocorrect ? applyCaseSimple(directRes.autocorrect, vw) : null;
    if (actual && actual !== vw) {
      fpCount += 1;
      fpList.push({ scope: 'word', word: vw, got: actual });
    }
  }

  let ctxFpCount = 0;
  for (const cp of VALID_CONTEXT_PAIRS) {
    const directRes = await send({ type: 'T9_AUTOCORRECT', word: cp.word, prevWord: cp.prevWord });
    assertApiOk(directRes, `VALID_CONTEXT_PAIRS("${cp.prevWord} ${cp.word}")`);
    const actual = directRes && directRes.ok === true && directRes.autocorrect ? applyCaseSimple(directRes.autocorrect, cp.word) : null;
    if (actual && actual.toLowerCase() !== cp.word.toLowerCase()) {
      ctxFpCount += 1;
      fpList.push({ scope: 'context_pair', word: `${cp.prevWord} + ${cp.word}`, got: actual });
    }
  }

  let sentFpCount = 0;
  let sentWordsChecked = 0;
  for (const sent of VALID_SENTENCES) {
    const words = sent.split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i];
      const prevWord = i > 0 ? words[i - 1] : '';
      const prev2Word = i > 1 ? words[i - 2] : '';
      const leftContext = words.slice(Math.max(0, i - 8), i);
      sentWordsChecked += 1;
      const directRes = await send({
        type: 'T9_AUTOCORRECT',
        word: w,
        prevWord,
        prev2Word,
        leftContext
      });
      assertApiOk(directRes, `VALID_SENTENCES("${sent}" [${w}])`);
      const actual = directRes && directRes.ok === true && directRes.autocorrect ? applyCaseSimple(directRes.autocorrect, w) : null;
      if (actual && actual.toLowerCase() !== w.toLowerCase()) {
        sentFpCount += 1;
        fpList.push({ scope: 'sentence', word: `${sent} [${w}]`, got: actual });
      }
    }
  }

  const typoAcc = (typoHits / TYPO_CASES.length) * 100;
  const fpRate = (fpCount / VALID_WORDS.length) * 100;

  // Раздельная полная матрица режимов агрессивности (soft / normal / strict), включая "Айнар" в strict (D1)
  const modeMatrix = {};
  for (const mode of ['soft', 'normal', 'strict']) {
    let mHits = 0;
    for (const tc of TYPO_CASES) {
      const mr = await send({
        type: 'T9_AUTOCORRECT',
        word: tc.word,
        prevWord: tc.prevWord || '',
        aggressiveness: mode
      });
      assertApiOk(mr, `mode=${mode} typo("${tc.word}")`);
      if (mr && mr.ok === true && mr.autocorrect === tc.expected) mHits += 1;
    }
    const wordFps = [];
    for (const vw of VALID_WORDS) {
      const vr = await send({ type: 'T9_AUTOCORRECT', word: vw, aggressiveness: mode });
      assertApiOk(vr, `mode=${mode} valid("${vw}")`);
      const act = vr && vr.ok === true && vr.autocorrect ? applyCaseSimple(vr.autocorrect, vw) : null;
      if (act && act !== vw) wordFps.push({ word: vw, got: act });
    }
    const ctxFps = [];
    for (const cp of VALID_CONTEXT_PAIRS) {
      const vr = await send({ type: 'T9_AUTOCORRECT', word: cp.word, prevWord: cp.prevWord, aggressiveness: mode });
      assertApiOk(vr, `mode=${mode} pair("${cp.prevWord} ${cp.word}")`);
      const act = vr && vr.ok === true && vr.autocorrect ? applyCaseSimple(vr.autocorrect, cp.word) : null;
      if (act && act.toLowerCase() !== cp.word.toLowerCase()) {
        ctxFps.push({ word: `${cp.prevWord} + ${cp.word}`, got: act });
      }
    }
    const aynarRes = await send({ type: 'T9_AUTOCORRECT', word: 'Айнар', aggressiveness: mode });
    assertApiOk(aynarRes, `mode=${mode} Айнар`);
    const aynarGot = aynarRes && aynarRes.ok === true && aynarRes.autocorrect
      ? applyCaseSimple(aynarRes.autocorrect, 'Айнар')
      : null;
    modeMatrix[mode] = {
      hits: mHits,
      totalTypos: TYPO_CASES.length,
      wordFps,
      ctxFps,
      aynarGot
    };
  }

  // Строгий контроль "Айнар" в strict: валидные имена собственные не должны заменяться на далёкие слова
  const strictAynarFailed = Boolean(modeMatrix.strict.aynarGot && modeMatrix.strict.aynarGot !== 'Айнар');
  if (strictAynarFailed) {
    console.log(`[FAIL] strict mode falsely replaced "Айнар" -> "${modeMatrix.strict.aynarGot}"`);
  }
  const strictUnexpectedFps = modeMatrix.strict.wordFps;

  const warmStarted = performance.now();
  for (const tc of TYPO_CASES) {
    await send({ type: 'T9_AUTOCORRECT', word: tc.word, prevWord: tc.prevWord || '' });
  }
  const warmAvgMs = (performance.now() - warmStarted) / TYPO_CASES.length;

  let ctxPrefixHits = 0;
  const ctxPrefixFails = [];
  for (const cc of CONTEXT_PREFIX_CASES) {
    const q = await send({
      type: 'T9_QUERY',
      prefix: cc.prefix,
      prevWord: cc.prevWord || '',
      prev2Word: cc.prev2Word || '',
      limit: 5
    });
    const list = (q && q.suggestions) || [];
    const idx = list.indexOf(cc.expected);
    if (idx !== -1 && idx < cc.topN) {
      ctxPrefixHits += 1;
    } else {
      ctxPrefixFails.push({
        label: `${cc.prev2Word ? cc.prev2Word + ' ' : ''}${cc.prevWord} + "${cc.prefix}"`,
        expected: cc.expected,
        topN: cc.topN,
        got: list
      });
    }
  }

  const afterStats = await send({ type: 'T9_STATS' }, ADMIN_UI);
  triggerBenchmarkGC();
  const mem = process.memoryUsage();
  const heapMb = mem.heapUsed / 1048576;
  const contentBudget = measureContentInitBudget();

  const BUDGET_MAX_HEAP_MB = 85.0;
  const BUDGET_MAX_CONTENT_KB = 320.0;
  const BUDGET_MAX_INIT_MS = 3.0;

  console.log('=== ГРУППЫ ОПЕЧАТОК ===');
  for (const [grp, g] of Object.entries(groupStats)) {
    const pct = ((g.pass / g.total) * 100).toFixed(1);
    console.log(`  ${grp.padEnd(14)}: ${g.pass}/${g.total} (${pct}%)`);
  }

  console.log('\n=== РЕЖИМЫ АГРЕССИВНОСТИ (полная матрица soft / normal / strict) ===');
  for (const mode of ['soft', 'normal', 'strict']) {
    const m = modeMatrix[mode];
    const fpWordsDesc = m.wordFps.length > 0 ? ` [${m.wordFps.map((x) => `${x.word}->${x.got}`).join(', ')}]` : '';
    const fpCtxDesc = m.ctxFps.length > 0 ? ` [${m.ctxFps.map((x) => `${x.word}->${x.got}`).join(', ')}]` : '';
    const aynarStatus = m.aynarGot && m.aynarGot !== 'Айнар' ? `FP->${m.aynarGot}` : 'OK';
    console.log(
      `  ${mode.padEnd(8)}: ${m.hits}/${m.totalTypos} опечаток (${((m.hits / m.totalTypos) * 100).toFixed(1)}%), ` +
        `FP слова=${m.wordFps.length}/${VALID_WORDS.length}${fpWordsDesc}, ` +
        `FP пары=${m.ctxFps.length}/${VALID_CONTEXT_PAIRS.length}${fpCtxDesc}, ` +
        `Айнар=${aynarStatus}`
    );
  }

  console.log('\n=== ИТОГОВЫЕ МЕТРИКИ ===');
  console.log(`Точность на опечатках : ${typoHits}/${TYPO_CASES.length} (${typoAcc.toFixed(1)}%) [цель = ${TYPO_CASES.length}/${TYPO_CASES.length}]`);
  console.log(`Контекст-префикс (v98): ${ctxPrefixHits}/${CONTEXT_PREFIX_CASES.length}`);
  console.log(`Ложные срабатывания  : слова ${fpCount}/${VALID_WORDS.length} (${fpRate.toFixed(1)}%), пары ${ctxFpCount}/${VALID_CONTEXT_PAIRS.length}, предложения ${sentFpCount}/${sentWordsChecked} слов [цель = 0]`);
  console.log(`Сбои API (ok !== true): ${apiErrors} [цель = 0]`);
  console.log(
    `Производительность   : cold avg ${(queryElapsedSumMs / Math.max(1, queryCount)).toFixed(3)} мс, warm LRU avg ${warmAvgMs.toFixed(3)} мс, SymSpell CPU ${(afterStats.symSpellCpuMs || 0).toFixed(1)} мс (wall ${(afterStats.symSpellWallMs || 0).toFixed(1)} мс), delKeys=${afterStats.del1Keys}, corpusTriKeys=${afterStats.corpusTrigramKeys || 0}, corpusVoKeys=${afterStats.corpusVerbObjKeys || 0}, heap=${heapMb.toFixed(1)} МБ, cacheHitRate=${Number((afterStats.cacheStats && afterStats.cacheStats.hitRate) || 0).toFixed(1)}% (${(afterStats.cacheStats && afterStats.cacheStats.size) || 0}/${(afterStats.cacheStats && afterStats.cacheStats.capacity) || 1500})`
  );

  const heapOk = heapMb <= BUDGET_MAX_HEAP_MB;
  const sizeOk = contentBudget.contentKb <= BUDGET_MAX_CONTENT_KB;
  const initOk = contentBudget.normalAvgMs <= BUDGET_MAX_INIT_MS;
  console.log('\n=== БЮДЖЕТ РЕСУРСОВ ===');
  console.log(
    `Размер content.js    : ${contentBudget.contentKb.toFixed(1)} КБ (${contentBudget.contentBytes} Б) [порог <= ${BUDGET_MAX_CONTENT_KB.toFixed(1)} КБ] ${sizeOk ? 'OK' : 'EXCEEDED'}`
  );
  console.log(
    `Content init/фрейм   : ${contentBudget.normalAvgMs.toFixed(3)} мс (tiny iframe ${contentBudget.tinyAvgMs.toFixed(3)} мс, skipped=${contentBudget.tinyAllSkipped}, lazy=${contentBudget.normalLazyOk}) [порог <= ${BUDGET_MAX_INIT_MS.toFixed(1)} мс] ${initOk ? 'OK' : 'EXCEEDED'}`
  );
  console.log(
    `Фоновый heap (bg)    : ${heapMb.toFixed(1)} МБ [порог <= ${BUDGET_MAX_HEAP_MB.toFixed(1)} МБ] ${heapOk ? 'OK' : 'EXCEEDED'}`
  );

  if (ctxPrefixFails.length > 0) {
    console.log(`\n=== ПРОВАЛЫ КОНТЕКСТ-ПРЕФИКСОВ (${ctxPrefixFails.length}) ===`);
    for (const cf of ctxPrefixFails) {
      console.log(`  [${cf.label}] ожидалось "${cf.expected}" в топ-${cf.topN}, получено [${cf.got.join(', ')}]`);
    }
  }

  if (typoFails.length > 0) {
    console.log(`\n=== ПРОВАЛЕННЫЕ ОПЕЧАТКИ (${typoFails.length}) ===`);
    for (const f of typoFails) {
      console.log(`  [${f.group}] "${f.word}" -> ожидалось "${f.expected}", получено "${f.actual}" | топ: [${f.topSuggestions.join(', ')}]`);
    }
  }

  if (fpList.length > 0) {
    console.log(`\n=== ЛОЖНЫЕ СРАБАТЫВАНИЯ (${fpList.length}) ===`);
    for (const fp of fpList) {
      console.log(`  "${fp.word}" -> ошибочно заменено на "${fp.got}"`);
    }
  }

  if (
    apiErrors > 0 ||
    typoHits < TYPO_CASES.length ||
    fpCount > 0 ||
    ctxFpCount > 0 ||
    sentFpCount > 0 ||
    modeMatrix.soft.wordFps.length > 0 ||
    modeMatrix.soft.ctxFps.length > 0 ||
    strictUnexpectedFps.length > 0 ||
    strictAynarFailed ||
    modeMatrix.strict.ctxFps.length > 0 ||
    ctxPrefixHits < CONTEXT_PREFIX_CASES.length ||
    !heapOk ||
    !sizeOk ||
    !initOk ||
    !contentBudget.tinyAllSkipped ||
    !contentBudget.normalLazyOk
  ) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  runBenchmark().catch((err) => {
    console.error('BENCHMARK ERROR:', err);
    process.exitCode = 1;
  });
}

module.exports = { TYPO_CASES, CONTEXT_PREFIX_CASES, VALID_WORDS, VALID_CONTEXT_PAIRS, VALID_SENTENCES };
