#!/usr/bin/env node
'use strict';

/**
 * Жёсткий бенчмарк v2 качества автокоррекции RU/EN T9 (~250+ кейсов):
 * длинные слова с 2 опечатками, EN-сокращения, русская орфография/морфология,
 * слипшиеся и разорванные пробелом слова, раскладка со знаками/опечатками,
 * контекстные real-word и падежные ошибки, 160+ сложных валидных слов и контекстных фраз на FP,
 * а также живая проверка персональной модели клавиатуры (adjacent tie-breaker + _omit).
 *
 * Запуск:
 *   node scripts/benchmark_hard.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EXTENSION_BASE, ADMIN_UI } = require('../tests/helpers/mock_sender');

const ROOT = path.resolve(__dirname, '..');

const HARD_TYPO_CASES = [
  // 1. Длинные слова (RU + EN, 1-2 опечатки и опечатки в хвосте)
  { word: 'прогроммироване', expected: 'программирование', group: 'long_2edit' },
  { word: 'достопремечательность', expected: 'достопримечательность', group: 'long_2edit' },
  { word: 'предуприждение', expected: 'предупреждение', group: 'long_2edit' },
  { word: 'ответсятвенность', expected: 'ответственность', group: 'long_2edit' },
  { word: 'инфраструктуар', expected: 'инфраструктура', group: 'long_2edit' },
  { word: 'рассматривтаь', expected: 'рассматривать', group: 'long_2edit' },
  { word: 'соответсвие', expected: 'соответствие', group: 'long_2edit' },
  { word: 'аутентифекация', expected: 'аутентификация', group: 'long_2edit' },
  { word: 'автоматизацыя', expected: 'автоматизация', group: 'long_2edit' },
  { word: 'оптимизацыя', expected: 'оптимизация', group: 'long_2edit' },
  { word: 'производителность', expected: 'производительность', group: 'long_2edit' },
  { word: 'конфигурацыя', expected: 'конфигурация', group: 'long_2edit' },
  { word: 'документацыя', expected: 'документация', group: 'long_2edit' },
  { word: 'синхронизацыя', expected: 'синхронизация', group: 'long_2edit' },
  { word: 'професиональный', expected: 'профессиональный', group: 'long_2edit' },
  { word: 'привелегия', expected: 'привилегия', group: 'long_2edit' },
  { word: 'эксперемент', expected: 'эксперимент', group: 'long_2edit' },
  { word: 'enviroment', expected: 'environment', group: 'long_2edit' },
  { word: 'accomodation', expected: 'accommodation', group: 'long_2edit' },
  { word: 'recomendation', expected: 'recommendation', group: 'long_2edit' },
  { word: 'independant', expected: 'independent', group: 'long_2edit' },
  { word: 'necesary', expected: 'necessary', group: 'long_2edit' },
  { word: 'occured', expected: 'occurred', group: 'long_2edit' },
  { word: 'seperate', expected: 'separate', group: 'long_2edit' },
  { word: 'untill', expected: 'until', group: 'long_2edit' },
  { word: 'wierd', expected: 'weird', group: 'long_2edit' },
  { word: 'acheive', expected: 'achieve', group: 'long_2edit' },
  { word: 'beleive', expected: 'believe', group: 'long_2edit' },
  { word: 'goverment', expected: 'government', group: 'long_2edit' },
  { word: 'maintainance', expected: 'maintenance', group: 'long_2edit' },
  { word: 'occurence', expected: 'occurrence', group: 'long_2edit' },
  { word: 'persistant', expected: 'persistent', group: 'long_2edit' },
  { word: 'relavent', expected: 'relevant', group: 'long_2edit' },
  { word: 'succesful', expected: 'successful', group: 'long_2edit' },
  { word: 'tomorow', expected: 'tomorrow', group: 'long_2edit' },
  { word: 'begining', expected: 'beginning', group: 'long_2edit' },

  // 2. EN-сокращения и быстрые чат-опечатки
  { word: 'doesnt', expected: "doesn't", group: 'contractions_fast' },
  { word: 'shouldnt', expected: "shouldn't", group: 'contractions_fast' },
  { word: 'couldnt', expected: "couldn't", group: 'contractions_fast' },
  { word: 'wouldnt', expected: "wouldn't", group: 'contractions_fast' },
  { word: 'hasnt', expected: "hasn't", group: 'contractions_fast' },
  { word: 'havent', expected: "haven't", group: 'contractions_fast' },
  { word: 'isnt', expected: "isn't", group: 'contractions_fast' },
  { word: 'arent', expected: "aren't", group: 'contractions_fast' },
  { word: 'wasnt', expected: "wasn't", group: 'contractions_fast' },
  { word: 'werent', expected: "weren't", group: 'contractions_fast' },
  { word: 'youre', expected: "you're", group: 'contractions_fast' },
  { word: 'theyre', expected: "they're", group: 'contractions_fast' },
  { word: 'thats', expected: "that's", group: 'contractions_fast' },
  { word: 'whats', expected: "what's", group: 'contractions_fast' },
  { word: 'пожжже', expected: 'позже', group: 'contractions_fast' },
  { word: 'соообщение', expected: 'сообщение', group: 'contractions_fast' },
  { word: 'сегодняяя', expected: 'сегодня', group: 'contractions_fast' },
  { word: 'прееекрасно', expected: 'прекрасно', group: 'contractions_fast' },

  // 3. Русская орфография, дефисы и -тся/-ться
  { word: 'черезчур', expected: 'чересчур', group: 'ru_ortho_grammar' },
  { word: 'инциндент', expected: 'инцидент', group: 'ru_ortho_grammar' },
  { word: 'помоему', expected: 'по-моему', group: 'ru_ortho_grammar' },
  { word: 'чтото', expected: 'что-то', group: 'ru_ortho_grammar' },
  { word: 'ктото', expected: 'кто-то', group: 'ru_ortho_grammar' },
  { word: 'гдето', expected: 'где-то', group: 'ru_ortho_grammar' },
  { word: 'както', expected: 'как-то', group: 'ru_ortho_grammar' },
  { word: 'всетаки', expected: 'всё-таки', group: 'ru_ortho_grammar' },
  { word: 'учится', prevWord: 'хочу', expected: 'учиться', group: 'ru_ortho_grammar' },
  { word: 'учиться', prevWord: 'он', expected: 'учится', group: 'ru_ortho_grammar' },
  { word: 'нравиться', prevWord: 'мне', expected: 'нравится', group: 'ru_ortho_grammar' },
  { word: 'постаратся', prevWord: 'надо', expected: 'постараться', group: 'ru_ortho_grammar' },
  { word: 'готовится', prevWord: 'буду', expected: 'готовиться', group: 'ru_ortho_grammar' },
  { word: 'думаеш', expected: 'думаешь', group: 'ru_ortho_grammar' },
  { word: 'делаеш', expected: 'делаешь', group: 'ru_ortho_grammar' },

  // 4. Слипшиеся слова и разорванные пробелом слова
  { word: 'немогу', expected: 'не могу', group: 'split_join' },
  { word: 'покрайней', expected: 'по крайней', group: 'split_join' },
  { word: 'насамом', expected: 'на самом', group: 'split_join' },
  { word: 'вобщем', expected: 'в общем', group: 'split_join' },
  { word: 'причом', expected: 'причём', group: 'split_join' },
  { word: 'вет', prevWord: 'при', expected: 'привет', replacePrevWord: true, group: 'split_join' },
  { word: 'жалуйста', prevWord: 'по', expected: 'пожалуйста', replacePrevWord: true, group: 'split_join' },
  { word: 'последствии', prevWord: 'в', expected: 'впоследствии', replacePrevWord: true, group: 'split_join' },
  { word: 'кратце', prevWord: 'в', expected: 'вкратце', replacePrevWord: true, group: 'split_join' },
  { word: 'вскидку', prevWord: 'на', expected: 'навскидку', replacePrevWord: true, group: 'split_join' },

  // 5. Сложная раскладка (со знаками и опечатками)
  { word: 'ghbdtn', expected: 'привет', group: 'layout_hard' },
  { word: 'ntktajy', expected: 'телефон', group: 'layout_hard' },
  { word: 'cj,frf', expected: 'собака', group: 'layout_hard' },
  { word: 'gjxtve', expected: 'почему', group: 'layout_hard' },
  { word: 'rjyhrtnyj', expected: 'конкретно', group: 'layout_hard' },
  { word: 'ghbdnt', expected: 'привет', group: 'layout_hard' },
  { word: 'руддщ', expected: 'hello', group: 'layout_hard' },
  { word: 'цщкдв', expected: 'world', group: 'layout_hard' },

  // 6. Контекстные real-word и русские предложно-падежные ошибки
  { word: 'деде', prevWord: 'самом', expected: 'деле', group: 'realword_case' },
  { word: 'пот', prevWord: 'сих', expected: 'пор', group: 'realword_case' },
  { word: 'меде', prev2Word: 'по', prevWord: 'крайней', expected: 'мере', group: 'realword_case' },
  { word: 'голом', prev2Word: 'с', prevWord: 'новым', expected: 'годом', group: 'realword_case' },
  { word: 'ночт', prevWord: 'спокойной', expected: 'ночи', group: 'realword_case' },
  { word: 'yiu', prevWord: 'thank', expected: 'you', group: 'realword_case' },
  { word: 'yiu', prevWord: 'see', expected: 'you', group: 'realword_case' },
  { word: 'работа', prevWord: 'без', expected: 'работы', group: 'realword_case' },
  { word: 'вода', prevWord: 'без', expected: 'воды', group: 'realword_case' },
  { word: 'пример', prevWord: 'для', expected: 'примера', group: 'realword_case' },
  { word: 'начало', prevWord: 'для', expected: 'начала', group: 'realword_case' },
  { word: 'сожаление', prevWord: 'к', expected: 'сожалению', group: 'realword_case' },
  { word: 'счастье', prevWord: 'к', expected: 'счастью', group: 'realword_case' },
  { word: 'проблема', prev2Word: 'думаю', prevWord: 'о', expected: 'проблеме', group: 'realword_case' },
  { word: 'работа', prev2Word: 'говорю', prevWord: 'о', expected: 'работе', group: 'realword_case' },
  { word: 'встреча', prev2Word: 'напомни', prevWord: 'о', expected: 'встрече', group: 'realword_case' },
  { word: 'погода', prev2Word: 'слышал', prevWord: 'о', expected: 'погоде', group: 'realword_case' },
  { word: 'помощь', prevWord: 'при', expected: 'помощи', group: 'realword_case' },
  { word: 'условие', prevWord: 'при', expected: 'условии', group: 'realword_case' },
  { word: 'желание', prevWord: 'при', expected: 'желании', group: 'realword_case' },
  { word: 'обед', prevWord: 'после', expected: 'обеда', group: 'realword_case' },
  { word: 'встреча', prevWord: 'после', expected: 'встречи', group: 'realword_case' },
  { word: 'встреча', prevWord: 'до', expected: 'встречи', group: 'realword_case' },
  { word: 'утро', prevWord: 'до', expected: 'утра', group: 'realword_case' },
  { word: 'душа', prevWord: 'от', expected: 'души', group: 'realword_case' },
  { word: 'отличии', prevWord: 'в', expected: 'отличие', group: 'realword_case' },
  { word: 'протяжение', prevWord: 'на', expected: 'протяжении', group: 'realword_case' },
  { word: 'истечению', prevWord: 'по', expected: 'истечении', group: 'realword_case' },
  { word: 'избежании', prevWord: 'во', expected: 'избежание', group: 'realword_case' },
  { word: 'преддверие', prevWord: 'в', expected: 'преддверии', group: 'realword_case' },
  { word: 'договор', prevWord: 'согласно', expected: 'договору', group: 'realword_case' },
  { word: 'вечер', prevWord: 'к', expected: 'вечеру', group: 'realword_case' },
  { word: 'вход', prevWord: 'при', expected: 'входе', group: 'realword_case' },
  { word: 'проект', prev2Word: 'говорю', prevWord: 'о', expected: 'проекте', group: 'realword_case' }
];

const VALID_HARD_WORDS = [
  // IT / Dev / AI (RU)
  'докер', 'кубер', 'кубернетес', 'репозиторий', 'коммит', 'пуш', 'пулл', 'мерж', 'ребейз', 'линтер',
  'парсер', 'рендер', 'кэш', 'вебхук', 'эндпоинт', 'фронтенд', 'бэкенд', 'фуллстек', 'девопс', 'промпт',
  'эмбеддинг', 'трансформер', 'инференс', 'файнтюн', 'микросервис', 'контейнер', 'рефакторинг', 'скрипт', 'плагин', 'фреймворк',
  'билд', 'релиз', 'хотфикс', 'таска', 'тикет', 'спринт', 'дейлик', 'митинг', 'онбординг', 'ревью',
  'кодревью', 'дебаг', 'стейджинг', 'прод', 'локалка', 'редис', 'постгрес', 'кафка', 'нгинкс', 'тайпскрипт',
  'джаваскрипт', 'питон', 'раст', 'голанг', 'гитхаб', 'гитлаб', 'телеграм', 'дискорд', 'ноушн', 'фигма',
  'яндекс', 'гугл', 'эппл', 'майкрософт', 'нейросеть', 'чатбот', 'крипта', 'блокчейн',
  // IT / Dev (EN)
  'async', 'await', 'webpack', 'vite', 'eslint', 'prettier', 'docker', 'kubernetes', 'postgres', 'redis',
  'graphql', 'oauth', 'jwt', 'webhook', 'backend', 'frontend', 'fullstack', 'devops', 'localhost', 'npm',
  'pnpm', 'yarn', 'kubectl', 'terraform', 'ansible', 'nginx', 'systemd', 'regex', 'mutex', 'hashmap',
  // Сленг и междометия
  'имба', 'база', 'жиза', 'чилл', 'хайп', 'пруф', 'пруфы', 'краш', 'лут', 'нерф', 'бафф', 'изи', 'лол', 'кек', 'омг', 'имхо', 'спс', 'плз',
  // Города и бренды
  'Казань', 'Алматы', 'Ташкент', 'Ереван', 'Тбилиси', 'Бишкек', 'Тинькофф', 'Сбер', 'Озон', 'Вайлдберриз', 'Авито', 'ВКонтакте'
];

const VALID_CONTEXT_PHRASES = [
  // Валидные предложные/разговорные пары, которые НИКОГДА нельзя портить падежным правилом
  { word: 'проблем', prevWord: 'без' },
  { word: 'дома', prevWord: 'без' },
  { word: 'воды', prevWord: 'без' },
  { word: 'сайта', prevWord: 'для' },
  { word: 'работы', prevWord: 'для' },
  { word: 'начала', prevWord: 'для' },
  { word: 'да', prevWord: 'о' },
  { word: 'тема', prevWord: 'о' },
  { word: 'чём', prevWord: 'о' },
  { word: 'том', prevWord: 'о' },
  { word: 'себе', prevWord: 'о' },
  { word: 'тебе', prevWord: 'о' },
  { word: 'счастье', prevWord: 'о' },
  { word: 'здоровье', prevWord: 'о' },
  { word: 'доме', prevWord: 'о' },
  { word: 'дом', prevWord: 'в' },
  { word: 'утра', prevWord: 'с' },
  { word: 'собой', prevWord: 'с' },
  { word: 'нами', prevWord: 'с' },
  { word: 'другом', prevWord: 'с' },
  { word: 'обеда', prevWord: 'после' },
  { word: 'завтра', prevWord: 'до' },
  { word: 'свидания', prevWord: 'до' },
  { word: 'этого', prevWord: 'до' },
  { word: 'меня', prevWord: 'от' },
  { word: 'души', prevWord: 'от' },
  { word: 'тебя', prevWord: 'от' },
  { word: 'дому', prevWord: 'к' },
  { word: 'сожалению', prevWord: 'к' },
  { word: 'счастью', prevWord: 'к' },
  { word: 'примеру', prevWord: 'к' },
  { word: 'условии', prevWord: 'при' },
  { word: 'помощи', prevWord: 'при' },
  { word: 'желании', prevWord: 'при' },
  { word: 'этом', prevWord: 'при' },
  { word: 'всё', prevWord: 'про' },
  { word: 'это', prevWord: 'про' },
  { word: 'новом', prevWord: 'в' },
  { word: 'деле', prevWord: 'на' },
  { word: 'поводу', prevWord: 'по' },
  { word: 'умолчанию', prevWord: 'по' },
  { word: 'времени', prevWord: 'доброго' },
  { word: 'morning', prevWord: 'good' },
  { word: 'you', prevWord: 'thank' },
  { word: 'soon', prevWord: 'as' },
  { word: 'течении', prevWord: 'в' },
  { word: 'заключении', prevWord: 'в' },
  { word: 'продолжении', prevWord: 'в' },
  { word: 'счёт', prevWord: 'на' },
  { word: 'виду', prevWord: 'в' },
  { word: 'отличие', prevWord: 'в' },
  { word: 'протяжении', prevWord: 'на' },
  { word: 'истечении', prevWord: 'по' },
  { word: 'договору', prevWord: 'согласно' },
  { word: 'входе', prevWord: 'при' },
  { word: 'проекте', prev2Word: 'говорю', prevWord: 'о' }
];

function createRuntimeEnv() {
  const storageData = {
    ...require(path.join(ROOT, 'tests/helpers/disclosure')).accepted(),
    autocorrectAggressiveness: 'normal',
    yoMode: 'force',
    keyboardProximity: true,
    adaptiveAutocorrect: true,
    hyphenSupport: true,
    ignoreUppercase: true,
    protectSlang: true,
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

  vm.runInContext(fs.readFileSync(path.join(ROOT, 'languages.js'), 'utf8'), ctx, { filename: 'languages.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'settings.js'), 'utf8'), ctx, { filename: 'settings.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine.js'), 'utf8'), ctx, { filename: 'engine.js' });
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

async function runHardBenchmark() {
  const { send, sandbox } = createRuntimeEnv();
  const stats = await send({ type: 'T9_STATS', waitSymSpell: true }, ADMIN_UI);
  console.log(`\n[Hard Benchmark v2] Слов: ${stats.totalWords}, кейсов опечаток: ${HARD_TYPO_CASES.length}, слов FP: ${VALID_HARD_WORDS.length}, фраз FP: ${VALID_CONTEXT_PHRASES.length}\n`);

  let typoHits = 0;
  let apiErrors = 0;
  const typoFails = [];
  const groupStats = Object.create(null);

  function checkApiOk(res, label) {
    if (!res || res.ok !== true) {
      apiErrors += 1;
      console.error(`  [API ERROR] ${label}: ${JSON.stringify(res)}`);
      return false;
    }
    return true;
  }

  for (const tc of HARD_TYPO_CASES) {
    if (!groupStats[tc.group]) groupStats[tc.group] = { pass: 0, total: 0 };
    groupStats[tc.group].total += 1;

    const res = await send({
      type: 'T9_AUTOCORRECT',
      word: tc.word,
      prevWord: tc.prevWord || '',
      prev2Word: tc.prev2Word || ''
    });
    checkApiOk(res, `HARD_TYPO("${tc.word}")`);

    const actual = res && res.ok === true && res.autocorrect ? res.autocorrect : null;
    const ok = actual === tc.expected && (!tc.replacePrevWord || Boolean(res.replacePrevWord));
    if (ok) {
      typoHits += 1;
      groupStats[tc.group].pass += 1;
    } else {
      const qRes = await send({
        type: 'T9_QUERY',
        prefix: tc.word,
        prevWord: tc.prevWord || '',
        prev2Word: tc.prev2Word || '',
        limit: 5
      });
      typoFails.push({
        group: tc.group,
        word: [tc.prev2Word, tc.prevWord, tc.word].filter(Boolean).join(' + '),
        expected: tc.expected,
        actual: actual || '(нет замены)',
        topSuggestions: (qRes && qRes.suggestions) || []
      });
    }
  }

  let fpWordCount = 0;
  const fpList = [];
  for (const vw of VALID_HARD_WORDS) {
    const r = await send({ type: 'T9_AUTOCORRECT', word: vw });
    checkApiOk(r, `VALID_HARD_WORDS("${vw}")`);
    const actual = r && r.ok === true && r.autocorrect ? applyCaseSimple(r.autocorrect, vw) : null;
    if (actual && actual !== vw) {
      fpWordCount += 1;
      fpList.push({ label: vw, got: actual });
    }
  }

  let fpCtxCount = 0;
  for (const vc of VALID_CONTEXT_PHRASES) {
    const r = await send({ type: 'T9_AUTOCORRECT', word: vc.word, prevWord: vc.prevWord, prev2Word: vc.prev2Word || '' });
    checkApiOk(r, `VALID_CONTEXT_PHRASES("${vc.prevWord} ${vc.word}")`);
    if (r && r.ok === true && r.autocorrect && r.autocorrect.toLowerCase() !== vc.word.toLowerCase()) {
      fpCtxCount += 1;
      fpList.push({ label: `${vc.prevWord} + ${vc.word}`, got: r.autocorrect });
    }
  }

  // Живая проверка персональной модели v2: adjacent tie-breaker + _omit
  let personalPassed = 0;
  const personalTotal = 2;

  const baseAdj = await send({ type: 'T9_AUTOCORRECT', word: 'какре' });
  for (let i = 0; i < 3; i += 1) {
    await send({ type: 'T9_LOG_AUTOCORRECT', id: `bh-adj-${i}`, original: 'ртчет', replaced: 'отчет', timestamp: Date.now() });
  }
  const afterAdj = await send({ type: 'T9_AUTOCORRECT', word: 'какре' });
  if (baseAdj.autocorrect === 'какие' && afterAdj.autocorrect === 'какое') {
    personalPassed += 1;
  }

  for (let i = 0; i < 3; i += 1) {
    await send({ type: 'T9_LOG_AUTOCORRECT', id: `bh-omit-${i}`, original: 'првет', replaced: 'привет', timestamp: Date.now() });
  }
  const stAfterPersonal = await send({ type: 'T9_STATS' }, ADMIN_UI);
  const omitPair = (stAfterPersonal.typingStats.personalKeyPairs || []).find(
    (p) => p.kind === 'omit' && p.expected === 'и'
  );
  const omitDl = sandbox.T9_ENGINE.computeWeightedDamerauLevenshtein(
    'првет',
    'привет',
    sandbox.T9_LANGUAGE_REGISTRY.languageMap.ru,
    true,
    1,
    { _omit: { 'и': omitPair ? omitPair.discount : 0 } }
  );
  if (omitPair && omitDl.cost < 0.65) {
    personalPassed += 1;
  }

  const typoAcc = (typoHits / HARD_TYPO_CASES.length) * 100;
  const totalFpChecks = VALID_HARD_WORDS.length + VALID_CONTEXT_PHRASES.length;
  const totalFp = fpWordCount + fpCtxCount;
  const fpRate = (totalFp / totalFpChecks) * 100;

  console.log('=== ГРУППЫ ЖЁСТКОГО БЕНЧМАРКА ===');
  for (const [grp, g] of Object.entries(groupStats)) {
    const pct = ((g.pass / g.total) * 100).toFixed(1);
    console.log(`  ${grp.padEnd(18)}: ${g.pass}/${g.total} (${pct}%)`);
  }
  console.log(`  ${'personal_model'.padEnd(18)}: ${personalPassed}/${personalTotal}`);

  console.log('\n=== ИТОГОВЫЕ МЕТРИКИ (HARD V2) ===');
  console.log(`Точность на сложных опечатках : ${typoHits}/${HARD_TYPO_CASES.length} (${typoAcc.toFixed(1)}%) [цель = ${HARD_TYPO_CASES.length}/${HARD_TYPO_CASES.length}]`);
  console.log(`Ложные срабатывания (слова/конт): ${totalFp}/${totalFpChecks} (${fpRate.toFixed(1)}%) [цель = 0.0%]`);
  console.log(`Персональная модель (adj+_omit) : ${personalPassed}/${personalTotal}`);
  console.log(`Сбои API (ok !== true)          : ${apiErrors} [цель = 0]`);

  if (typoFails.length > 0) {
    console.log(`\n=== ПРОВАЛЫ (${typoFails.length}) ===`);
    for (const f of typoFails) {
      console.log(`  [${f.group}] "${f.word}" -> ожидалось "${f.expected}", получено "${f.actual}" | топ: [${f.topSuggestions.join(', ')}]`);
    }
  }
  if (fpList.length > 0) {
    console.log(`\n=== ЛОЖНЫЕ СРАБАТЫВАНИЯ (${fpList.length}) ===`);
    for (const fp of fpList) {
      console.log(`  "${fp.label}" -> ошибочно заменено на "${fp.got}"`);
    }
  }

  if (apiErrors > 0 || typoHits < HARD_TYPO_CASES.length || totalFp > 0 || personalPassed < personalTotal) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  runHardBenchmark().catch((err) => {
    console.error('HARD BENCHMARK ERROR:', err);
    process.exitCode = 1;
  });
}

module.exports = { HARD_TYPO_CASES, VALID_HARD_WORDS, VALID_CONTEXT_PHRASES };
