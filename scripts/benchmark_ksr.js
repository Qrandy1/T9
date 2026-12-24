#!/usr/bin/env node
'use strict';

/**
 * Потоковый бенчмарк экономии нажатий клавиш (Keystroke Savings Rate, KSR)
 * на 60 живых RU и EN предложениях (чаты, деловые письма, IT, придаточные через запятую, термины вкладки).
 *
 * Имитирует посимвольный набор текста слева направо:
 * - после пробела/запятой запрашивает T9_NEXT_WORD;
 * - на каждом набранном символе слова запрашивает T9_QUERY;
 * - считает KSR при принятии подсказки #1 (Tab) и из Top-3 (Alt+1..3),
 *   сравнивая базовый режим (без семантики, глубокого контекста и Session Vocab) с полным движком.
 *
 * Запуск:
 *   node scripts/benchmark_ksr.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EXTENSION_BASE, ADMIN_UI } = require('../tests/helpers/mock_sender');

const ROOT = path.resolve(__dirname, '..');

const SENTENCES = [
  // 1. RU повседневные чаты (12)
  { group: 'ru_chat', text: 'привет, как дела? надеюсь, у тебя всё хорошо' },
  { group: 'ru_chat', text: 'доброе утро, хорошего дня и настроения' },
  { group: 'ru_chat', text: 'спасибо большое за помощь, очень выручил' },
  { group: 'ru_chat', text: 'я сегодня немного опоздаю, буду через десять минут' },
  { group: 'ru_chat', text: 'на самом деле это очень простой вопрос' },
  { group: 'ru_chat', text: 'к сожалению, я не смогу прийти на встречу сегодня' },
  { group: 'ru_chat', text: 'давай созвонимся вечером после работы, обсудим все детали' },
  { group: 'ru_chat', text: 'нужно купить свежий хлеб и молоко в магазине' },
  { group: 'ru_chat', text: 'на улице сегодня очень холодно, возьми тёплую куртку' },
  { group: 'ru_chat', text: 'пожалуйста, напиши мне, когда будешь дома' },
  { group: 'ru_chat', text: 'в ближайшее время постараюсь всё проверить и ответить' },
  { group: 'ru_chat', text: 'приятного аппетита и хорошего вечера' },

  // 2. RU деловая переписка и падежи (12)
  { group: 'ru_work', text: 'доброго времени суток, направляю подробный отчёт по проекту' },
  { group: 'ru_work', text: 'заранее благодарю за ответ и помощь в решении задачи' },
  { group: 'ru_work', text: 'нам нужно подписать новый договор до конца недели' },
  { group: 'ru_work', text: 'можно оплатить новой банковской картой или по счёту' },
  { group: 'ru_work', text: 'в связи с тем, что документы готовы, мы можем начинать' },
  { group: 'ru_work', text: 'после окончания работы отправим финальную версию клиенту' },
  { group: 'ru_work', text: 'необходимо назначить рабочую встречу с командой на завтра' },
  { group: 'ru_work', text: 'мы работаем над отчётом без лишних вопросов' },
  { group: 'ru_work', text: 'пожалуйста, проверьте все данные в данном случае' },
  { group: 'ru_work', text: 'в первую очередь нужно согласовать бюджет и сроки' },
  { group: 'ru_work', text: 'документы готовы и уже отправлены на подпись' },
  { group: 'ru_work', text: 'в конечном счёте решение задачи зависит от команды' },

  // 3. RU придаточные через запятую и глубокий skip-контекст (10)
  { group: 'ru_deep_ctx', text: 'я видел новую машину, которая стояла у дома' },
  { group: 'ru_deep_ctx', text: 'вчера пришло письмо, которое мы долго ждали' },
  { group: 'ru_deep_ctx', text: 'принесли документы, которые нужно подписать сегодня' },
  { group: 'ru_deep_ctx', text: 'мы купили дом, который находится рядом с парком' },
  { group: 'ru_deep_ctx', text: 'чашка кофе лежит прямо на столе на кухне' },
  { group: 'ru_deep_ctx', text: 'разработчик решил написать очень длинную программу для сервера' },
  { group: 'ru_deep_ctx', text: 'задача выполнена, можно переходить к новому этапу' },
  { group: 'ru_deep_ctx', text: 'сервер упал, поэтому нужно срочно проверить базу' },
  { group: 'ru_deep_ctx', text: 'окно открыто, но в комнате всё равно тепло' },
  { group: 'ru_deep_ctx', text: 'он хотел записаться к врачу на следующей неделе' },

  // 4. EN чаты и деловое общение (10)
  { group: 'en_chat', text: 'hello, how are you doing today' },
  { group: 'en_chat', text: 'thank you so much for your help with this project' },
  { group: 'en_chat', text: 'please let me know as soon as possible' },
  { group: 'en_chat', text: 'looking forward to seeing you next week' },
  { group: 'en_chat', text: 'sorry for the delay, I will send the report tomorrow' },
  { group: 'en_chat', text: 'we need to schedule a team meeting for monday morning' },
  { group: 'en_chat', text: 'on the other hand, this solution is much faster' },
  { group: 'en_chat', text: 'feel free to reach out if you have any questions' },
  { group: 'en_chat', text: 'by the way, did you book a hotel and flight ticket' },
  { group: 'en_chat', text: 'have a great weekend and see you soon' },

  // 5. EN IT и разработка (8)
  { group: 'en_tech', text: 'we need to deploy the new server update before friday' },
  { group: 'en_tech', text: 'please review the code and fix this critical bug' },
  { group: 'en_tech', text: 'my laptop battery is low and I forgot the charger' },
  { group: 'en_tech', text: 'check the network connection and restart the database' },
  { group: 'en_tech', text: 'we should install the latest software update on every machine' },
  { group: 'en_tech', text: 'finish the weekly report and send it to the manager' },
  { group: 'en_tech', text: 'the client needs to sign the contract and pay the invoice' },
  { group: 'en_tech', text: 'please make sure the backup completed without any error' },

  // 5b. Живой смешанный текст RU+EN (code-switching) (10)
  { group: 'ru_en_mix', text: 'надо задеплоить новый билд на прод и проверить логи' },
  { group: 'ru_en_mix', text: 'я сделал commit и отправил pull request на ревью' },
  { group: 'ru_en_mix', text: 'нужно обновить server перед релизом в пятницу' },
  { group: 'ru_en_mix', text: 'please проверь отчёт и отправь клиенту до вечера' },
  { group: 'ru_en_mix', text: 'вчера на митинге обсудили новый deadline по проекту' },
  { group: 'ru_en_mix', text: 'завтра созвон по задаче, я пришлю link заранее' },
  { group: 'ru_en_mix', text: 'тесты упали, надо посмотреть что с database' },
  { group: 'ru_en_mix', text: 'let me know когда будет готов новый отчёт' },
  { group: 'ru_en_mix', text: 'мне нужен доступ к репозиторию и новый token' },
  { group: 'ru_en_mix', text: 'давай обсудим это на встрече в понедельник' },

  // 6. Термины и имена текущей вкладки (Session Vocabulary) (8)
  {
    group: 'session_vocab',
    text: 'нужно обсудить миграцию PostgreSQL и ClickHouse с Константином',
    sessionWords: [
      { word: 'PostgreSQL', count: 3, isProper: true },
      { word: 'ClickHouse', count: 2, isProper: true },
      { word: 'Константин', count: 3, isProper: true }
    ]
  },
  {
    group: 'session_vocab',
    text: 'отправь документацию для Константина по кластеру Kubernetes',
    sessionWords: [
      { word: 'Константин', count: 3, isProper: true },
      { word: 'Kubernetes', count: 3, isProper: true }
    ]
  },
  {
    group: 'session_vocab',
    text: 'созвонимся с Анной по поводу нового сервиса FastAPI',
    sessionWords: [
      { word: 'Анна', count: 3, isProper: true },
      { word: 'FastAPI', count: 2, isProper: true }
    ]
  },
  {
    group: 'session_vocab',
    text: 'настроим репликацию Redis и Prometheus на сервере',
    sessionWords: [
      { word: 'Redis', count: 3, isProper: true },
      { word: 'Prometheus', count: 2, isProper: true }
    ]
  },
  {
    group: 'session_vocab',
    text: 'please check the GraphQL schema and TypeScript build',
    sessionWords: [
      { word: 'GraphQL', count: 3, isProper: true },
      { word: 'TypeScript', count: 3, isProper: true }
    ]
  },
  {
    group: 'session_vocab',
    text: 'we deployed Elasticsearch and Terraform configs yesterday',
    sessionWords: [
      { word: 'Elasticsearch', count: 2, isProper: true },
      { word: 'Terraform', count: 2, isProper: true }
    ]
  },
  {
    group: 'session_vocab',
    text: 'подготовим отчёт для Александра по проекту Антигравити',
    sessionWords: [
      { word: 'Александр', count: 3, isProper: true },
      { word: 'Антигравити', count: 2, isProper: true }
    ]
  },
  {
    group: 'session_vocab',
    text: 'update the Playwright tests for ContentEditable support',
    sessionWords: [
      { word: 'Playwright', count: 3, isProper: true },
      { word: 'ContentEditable', count: 2, isProper: true }
    ]
  },

  // === EXTENDED (одноимённые с validation группы, отдельно от DEV Mirror) ===
  // 1. ext_code_switch (6): смешанная речь RU+EN с переключениями в обе стороны
  { group: 'ext_code_switch', part: 'extended', text: 'отправь свежий build в staging и проверь ошибки в логах' },
  { group: 'ext_code_switch', part: 'extended', text: 'after the call пришли пожалуйста updated презентацию для клиента' },
  { group: 'ext_code_switch', part: 'extended', text: 'мы перевели сервис на docker и обновили конфиг для deploy' },
  { group: 'ext_code_switch', part: 'extended', text: 'please скинь ссылку на figma макет до начала встречи' },
  { group: 'ext_code_switch', part: 'extended', text: 'я поправил баг в backend и открыл новый merge request' },
  { group: 'ext_code_switch', part: 'extended', text: 'keep me posted когда команда закончит тестирование release' },

  // 2. ext_long_chat (3 многорепликовых диалога из stage-17-mixed-benchmarks 82b9a00)
  {
    group: 'ext_long_chat',
    part: 'extended',
    text: `привет! успел посмотреть мой pull request по авторизации?
да, оставил пару комментариев про refresh token. надо проверить вход после долгого перерыва.
хорошо, добавлю тест и обновлю описание. а что с релизом?
пока ждём ответ от команды поддержки. у них сегодня много обращений.
тогда давай перенесём встречу на завтра и спокойно проверим все изменения.
sounds good. пришли мне ссылку на новый билд когда закончишь.
готово, тесты прошли. можно возвращаться к проверке авторизации.`
  },
  {
    group: 'ext_long_chat',
    part: 'extended',
    text: `мы уже купили билеты на поезд до москвы. ты с нами?
да, только мне нужно забрать документы из офиса перед поездкой.
no problem. давай встретимся у главного входа на вокзал за час до отправления.
отлично! а где будем жить на выходных?
я нашла небольшой отель рядом с парком. free cancellation до пятницы.
тогда бронируй два номера и пришли адрес в общий чат.
хорошо, вечером отправлю подтверждение бронирования и расписание поездов.`
  },
  {
    group: 'ext_long_chat',
    part: 'extended',
    text: `can you send me the latest version of the report?
sure, i just need to check the numbers for last month.
thanks! please add a short summary before the first table.
хорошо, а график по продажам оставляем на первой странице?
да, клиент просил показать динамику за последний квартал.
got it. the updated report is now in the shared folder.
looks good to me. we can send it to the client after lunch.`
  },

  // 3. ext_mid_edit (6 правок в середине предложения из stage-17-mixed-benchmarks 82b9a00)
  { group: 'ext_mid_edit', part: 'extended', editIndex: 2, text: 'я отправлю обновлённый pull request сегодня после обеда в общий чат' },
  { group: 'ext_mid_edit', part: 'extended', editIndex: 3, text: 'если отчёт готов, please send его команде до начала встречи' },
  { group: 'ext_mid_edit', part: 'extended', editIndex: 2, text: 'после demo давай обсудим условия доставки с менеджером на встрече' },
  { group: 'ext_mid_edit', part: 'extended', editIndex: 3, text: 'can you check настройки уведомлений перед следующим звонком с клиентом?' },
  { group: 'ext_mid_edit', part: 'extended', editIndex: 4, text: 'мы успеем до пятницы обновить расписание для review и предупредить участников' },
  { group: 'ext_mid_edit', part: 'extended', editIndex: 3, text: 'before the meeting добавь краткое описание задачи в shared folder' },

  // 4. ext_typos (8 RU/EN фраз на базе eed2100: контекстные несловарные опечатки внутри фразы)
  { group: 'ext_typos', part: 'extended', text: 'привет как прошла встреча', typos: [{ tokIndex: 3, typed: 'всртеча' }] },
  { group: 'ext_typos', part: 'extended', text: 'отправь документы до обеда', typos: [{ tokIndex: 1, typed: 'докумнеты' }] },
  { group: 'ext_typos', part: 'extended', text: 'проверь новый pull request', typos: [{ tokIndex: 0, typed: 'ппроверь' }] },
  { group: 'ext_typos', part: 'extended', text: 'завтра обсудим проект с командой', typos: [{ tokIndex: 2, typed: 'прокет' }] },
  { group: 'ext_typos', part: 'extended', text: 'please send the report today', typos: [{ tokIndex: 3, typed: 'reprot' }] },
  { group: 'ext_typos', part: 'extended', text: 'thanks for the update', typos: [{ tokIndex: 3, typed: 'upadte' }] },
  { group: 'ext_typos', part: 'extended', text: 'check the server logs', typos: [{ tokIndex: 2, typed: 'sevre' }] },
  { group: 'ext_typos', part: 'extended', text: 'пришли новый link в чат', typos: [{ tokIndex: 2, typed: 'lunk' }] }
];

const MIRROR_SENTENCES = SENTENCES.filter((sc) => sc.part !== 'extended');

function createEnv() {
  const storageData = {
    ...require(path.join(ROOT, 'tests/helpers/disclosure')).accepted(),
    enabled: true,
    learningEnabled: true,
    yoMode: 'force',
    hyphenSupport: true,
    bigramSuggestions: true,
    semanticRerank: true,
    sessionVocabulary: true,
    showSuggestions: true,
    maxSuggestions: 5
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
  for (const f of ['languages.js', 'settings.js', 'engine.js', 'background.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }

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

  return { send, ctx };
}

function tokenizeSentence(text) {
  const rawParts = text.split(/\s+/).filter(Boolean);
  const tokens = [];
  for (const p of rawParts) {
    const m = p.match(/^([a-zA-Zа-яА-ЯёЁ'-]+)([,.;:!?]*)$/);
    if (!m) continue;
    tokens.push({ word: m[1], punctAfter: m[2] || '' });
  }
  return tokens;
}

function clearRuntimeCaches(ctx) {
  if (!ctx) return;
  vm.runInContext(
    `queryCache.clear();
     if (typeof neuralLm !== "undefined" && neuralLm && typeof T9_ENGINE.clearNeuralContextCache === "function") {
       T9_ENGINE.clearNeuralContextCache(neuralLm);
       if ((neuralLm.ctxCache && neuralLm.ctxCache.size !== 0) || (neuralLm.kvCache && neuralLm.kvCache.size !== 0)) {
         throw new Error("Neural context/KV caches were not cleared");
       }
     }`,
    ctx
  );
}

const SMART_PUNCT_CHARS = new Set([',', '.', '!', '?', ':', ';']);

function computeWindowRawKeys(tokens, startIdx, endIdx) {
  let raw = 0;
  for (let i = startIdx; i < endIdx; i += 1) {
    const tk = tokens[i];
    raw += tk.word.length + tk.punctAfter.length + (i < endIdx - 1 ? 1 : 0);
  }
  return raw;
}

function formatWindowTargetText(tokens, startIdx, endIdx) {
  const parts = [];
  for (let i = startIdx; i < endIdx; i += 1) {
    parts.push(`${tokens[i].word}${tokens[i].punctAfter}`);
  }
  return parts.join(' ');
}

function computeTypoRecoveryCost(typedWord, targetWord) {
  const a = String(typedWord || '');
  const b = String(targetWord || '');
  if (a.toLowerCase() === b.toLowerCase()) return a.length;
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  let lcp = 0;
  const lim = Math.min(al.length, bl.length);
  while (lcp < lim && al[lcp] === bl[lcp]) lcp += 1;
  // User typed `a`, then presses (a.length - lcp) Backspaces and types (b.length - lcp) chars to produce `b`.
  return a.length + (a.length - lcp) + (b.length - lcp);
}

function matchSuggestionSpan(suggestions, tokens, idx, topK, maxEndIdx) {
  if (!Array.isArray(suggestions) || suggestions.length === 0) return 0;
  const cap = Math.min(suggestions.length, topK);
  const limitEnd = Number.isInteger(maxEndIdx) ? Math.min(tokens.length, maxEndIdx) : tokens.length;
  let bestWords = 0;
  for (let i = 0; i < cap; i += 1) {
    const sParts = String(suggestions[i] || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (sParts.length === 0 || idx + sParts.length > limitEnd) continue;
    let ok = true;
    for (let k = 0; k < sParts.length; k += 1) {
      if (sParts[k] !== tokens[idx + k].word.toLowerCase()) {
        ok = false;
        break;
      }
      if (k < sParts.length - 1 && tokens[idx + k].punctAfter) {
        ok = false;
        break;
      }
    }
    if (ok && sParts.length > bestWords) {
      bestWords = sParts.length;
    }
  }
  return bestWords;
}

function loadKsrDataset(filePath, label) {
  const abs = path.isAbsolute(filePath) ? filePath : path.join(ROOT, filePath);
  if (!fs.existsSync(abs)) {
    throw new Error(`KSR dataset file not found: ${abs}`);
  }
  const data = JSON.parse(fs.readFileSync(abs, 'utf8'));
  return {
    label: label || data.split || path.basename(abs),
    meta: data,
    sentences: Array.isArray(data.sentences) ? data.sentences : []
  };
}

function loadHoldoutKsr() {
  return loadKsrDataset(path.join(ROOT, 'scripts', 'holdout', 'ksr.json'), 'VALIDATION (former holdout)');
}

function loadReleaseTestKsr() {
  return loadKsrDataset(path.join(ROOT, 'scripts', 'release_test', 'ksr.json'), 'RELEASE_TEST (closed)');
}

function buildStepContext(tokens, i, fullContext) {
  const prevTok = i > 0 ? tokens[i - 1] : null;
  const prev2Tok = i > 1 ? tokens[i - 2] : null;
  const prev3Tok = i > 2 ? tokens[i - 3] : null;
  const prev4Tok = i > 3 ? tokens[i - 4] : null;

  const prevPunct = prevTok ? prevTok.punctAfter.slice(-1) : '';
  const isSentenceEnd = prevPunct === '.' || prevPunct === '!' || prevPunct === '?';
  const isComma = prevPunct === ',';
  const isBOS = i === 0 || isSentenceEnd;

  const prevWord = !prevTok || isSentenceEnd || isComma ? '' : prevTok.word;
  const prev2Word = prevWord && prev2Tok && !prev2Tok.punctAfter ? prev2Tok.word : '';
  const prev3Word = fullContext && prev2Word && prev3Tok && !prev3Tok.punctAfter ? prev3Tok.word : '';
  const prev4Word = fullContext && prev3Word && prev4Tok && !prev4Tok.punctAfter ? prev4Tok.word : '';
  const prevClauseWord = fullContext && isComma && prevTok ? prevTok.word : '';
  const leftContext = [];
  if (fullContext) {
    if (isComma && prevTok) {
      for (let k = i - 1; k >= 0 && leftContext.length < 6; k -= 1) {
        if (k < i - 1 && /[.!?;:]/.test(tokens[k].punctAfter)) break;
        leftContext.push(tokens[k].word);
      }
      leftContext.reverse();
    } else if (prevWord) {
      for (let k = i - 1; k >= 0 && leftContext.length < 8; k -= 1) {
        if (k < i - 1 && /[.!?;:,]/.test(tokens[k].punctAfter)) break;
        leftContext.push(tokens[k].word);
      }
      leftContext.reverse();
    }
  }
  return { prevWord, prev2Word, prev3Word, prev4Word, prevPunct, prevClauseWord, isComma, isBOS, leftContext };
}

function normalizeEvalMode(modeOrOpts, extraOpts) {
  const extra = extraOpts || {};
  const isObj = modeOrOpts && typeof modeOrOpts === 'object';
  const baseBool = isObj ? Boolean(modeOrOpts.fullMode !== false) : Boolean(modeOrOpts);
  return {
    fullContext: isObj && modeOrOpts.fullContext !== undefined ? Boolean(modeOrOpts.fullContext) : baseBool,
    semanticRerank: isObj && modeOrOpts.semanticRerank !== undefined ? Boolean(modeOrOpts.semanticRerank) : baseBool,
    neuralRerank: isObj && modeOrOpts.neuralRerank !== undefined ? Boolean(modeOrOpts.neuralRerank) : baseBool,
    legacyMode: isObj ? Boolean(modeOrOpts.legacyMode) : Boolean(extra.legacyMode),
    disabledScorers: extra.disabledScorers,
    nowMs: extra.nowMs
  };
}

function makeEmptyKsrBucket(part) {
  return {
    part: part || 'mirror',
    rawKeys: 0,
    keysTop1: 0,
    keysTop3: 0,
    queries: 0,
    msSum: 0,
    count: 0,
    composeFullAccepts: 0,
    composeWordAccepts: 0,
    autoSpacesSaved: 0,
    smartPunctEvents: 0,
    autocorrectFixes: 0,
    typoRecoveries: 0,
    textMismatches: 0,
    apiErrors: 0
  };
}

async function evalStream(send, ctx, modeOrOpts, sentencesList, extraOpts) {
  clearRuntimeCaches(ctx);
  const cfg = normalizeEvalMode(modeOrOpts, extraOpts);
  const list = Array.isArray(sentencesList) ? sentencesList : SENTENCES;
  const byGroup = Object.create(null);
  const byPart = {
    mirror: makeEmptyKsrBucket('mirror'),
    extended: makeEmptyKsrBucket('extended')
  };
  const total = makeEmptyKsrBucket('all');

  for (const sc of list) {
    const part = sc.part === 'extended' ? 'extended' : 'mirror';
    if (!byGroup[sc.group]) {
      byGroup[sc.group] = makeEmptyKsrBucket(part);
    }
    const g = byGroup[sc.group];
    const pBucket = byPart[part];
    const tokens = tokenizeSentence(sc.text);
    const sessAll = cfg.fullContext && Array.isArray(sc.sessionWords) ? sc.sessionWords : [];
    const typoMap = new Map();
    if (Array.isArray(sc.typos)) {
      for (const tp of sc.typos) {
        if (tp && Number.isInteger(tp.tokIndex) && tp.typed) {
          typoMap.set(tp.tokIndex, String(tp.typed));
        }
      }
    }
    const hasEditSpan = Number.isInteger(sc.editIndex) && sc.editIndex > 0 && sc.editIndex < tokens.length;
    const startIdx = hasEditSpan ? sc.editIndex : 0;
    const endIdx = hasEditSpan ? Math.min(tokens.length, sc.editIndex + 4) : tokens.length;
    // Единый знаменатель для обеих стратегий (Top-1 и Top-3) строго по целевому окну [startIdx, endIdx).
    const sharedWindowRawKeys = computeWindowRawKeys(tokens, startIdx, endIdx);
    const targetWindowText = formatWindowTargetText(tokens, startIdx, endIdx);

    async function simForTopK(topK) {
      let legacyRawKeys = 0;
      let usedKeys = 0;
      let queries = 0;
      let msSum = 0;
      let apiErrors = 0;
      let typoRecoveries = 0;
      const producedParts = [];
      const localTopic = [];
      if (hasEditSpan) {
        for (let k = 0; k < tokens.length; k += 1) {
          if (k >= startIdx && k < endIdx) continue;
          if (tokens[k].word.length >= 4) localTopic.push(tokens[k].word.toLowerCase());
        }
      }
      let i = startIdx;
      const matchCap = cfg.legacyMode ? tokens.length : endIdx;

      while (i < endIdx) {
        const cur = tokens[i];
        const stepCtx = buildStepContext(tokens, i, cfg.fullContext);

        // 1) Проверка T9_NEXT_WORD после пробела / запятой
        let acceptedSpan = 0;
        let typedChars = 0;
        if (stepCtx.prevWord || (cfg.fullContext && stepCtx.isComma)) {
          const t0 = performance.now();
          const nw = await send({
            type: 'T9_NEXT_WORD',
            prevWord: stepCtx.prevWord,
            prev2Word: stepCtx.prev2Word,
            prev3Word: stepCtx.prev3Word,
            prev4Word: stepCtx.prev4Word,
            leftContext: stepCtx.leftContext,
            prevPunct: cfg.fullContext ? stepCtx.prevPunct : '',
            prevClauseWord: stepCtx.prevClauseWord,
            isBOS: cfg.fullContext ? stepCtx.isBOS : false,
            sessionWords: sessAll,
            topicWords: cfg.fullContext ? localTopic.slice(-16) : [],
            semanticRerank: cfg.semanticRerank,
            neuralRerank: cfg.neuralRerank,
            nowMs: cfg.nowMs,
            disabledScorers: cfg.disabledScorers,
            limit: 5
          });
          msSum += performance.now() - t0;
          queries += 1;
          if (!nw || nw.ok !== true) apiErrors += 1;
          acceptedSpan = matchSuggestionSpan(nw && nw.ok === true && nw.suggestions, tokens, i, topK, matchCap);
        }

        // 2) Посимвольный ввод префикса (если не приняли сразу после пробела)
        if (acceptedSpan === 0) {
          const typedSource = typoMap.get(i) || cur.word;
          const wLen = typedSource.length;
          for (let c = 1; c < wLen; c += 1) {
            typedChars = c;
            const pref = typedSource.slice(0, c);
            const prefLow = pref.toLowerCase();
            const prefSess =
              sessAll.length > 0
                ? sessAll.filter((it) => it.word.toLowerCase().startsWith(prefLow))
                : [];
            const t0 = performance.now();
            const q = await send({
              type: 'T9_QUERY',
              prefix: pref,
              prevWord: stepCtx.prevWord,
              prev2Word: stepCtx.prev2Word,
              prev3Word: stepCtx.prev3Word,
              prev4Word: stepCtx.prev4Word,
              leftContext: stepCtx.leftContext,
              prevPunct: cfg.fullContext ? stepCtx.prevPunct : '',
              prevClauseWord: stepCtx.prevClauseWord,
              isBOS: cfg.fullContext ? stepCtx.isBOS : false,
              sessionWords: prefSess,
              topicWords: cfg.fullContext ? localTopic.slice(-16) : [],
              semanticRerank: cfg.semanticRerank,
              neuralRerank: cfg.neuralRerank,
              nowMs: cfg.nowMs,
              disabledScorers: cfg.disabledScorers,
              limit: 5
            });
            msSum += performance.now() - t0;
            queries += 1;
            if (!q || q.ok !== true) apiErrors += 1;
            const span = matchSuggestionSpan(q && q.ok === true && q.suggestions, tokens, i, topK, matchCap);
            if (span > 0) {
              let spanChars = 0;
              for (let s = 0; s < span; s += 1) {
                spanChars += tokens[i + s].word.length + (s < span - 1 ? 1 : 0);
              }
              if (spanChars - c >= 2) {
                acceptedSpan = span;
                break;
              }
            }
          }
        }

        if (acceptedSpan > 0) {
          let spanRaw = 0;
          for (let s = 0; s < acceptedSpan; s += 1) {
            const tk = tokens[i + s];
            const needsSpaceAfter = cfg.legacyMode ? (i + s < tokens.length - 1) : (i + s < endIdx - 1);
            spanRaw += tk.word.length + tk.punctAfter.length + (needsSpaceAfter ? 1 : 0);
            if (tk.word.length >= 4) localTopic.push(tk.word.toLowerCase());
            producedParts.push(`${tk.word}${tk.punctAfter}`);
          }
          const lastTk = tokens[i + acceptedSpan - 1];
          const needsTrailingSpace = cfg.legacyMode ? (i + acceptedSpan < tokens.length) : (i + acceptedSpan < endIdx);
          const savedPresses = typedChars + 1 + lastTk.punctAfter.length + (needsTrailingSpace ? 1 : 0);
          legacyRawKeys += spanRaw;
          usedKeys += Math.min(spanRaw, savedPresses);
          i += acceptedSpan;
        } else {
          const needsTrailingSpace = cfg.legacyMode ? (i < tokens.length - 1) : (i < endIdx - 1);
          const wRaw = cur.word.length + cur.punctAfter.length + (needsTrailingSpace ? 1 : 0);
          legacyRawKeys += wRaw;
          if (cfg.legacyMode) {
            usedKeys += wRaw;
          } else {
            const typedSource = typoMap.get(i) || cur.word;
            const wordCost = computeTypoRecoveryCost(typedSource, cur.word);
            if (typedSource.toLowerCase() !== cur.word.toLowerCase()) typoRecoveries += 1;
            usedKeys += wordCost + cur.punctAfter.length + (needsTrailingSpace ? 1 : 0);
          }
          producedParts.push(`${cur.word}${cur.punctAfter}`);
          if (cur.word.length >= 4) localTopic.push(cur.word.toLowerCase());
          i += 1;
        }
      }

      const producedText = producedParts.join(' ');
      const textMismatch = producedText !== targetWindowText ? 1 : 0;
      return {
        rawKeys: cfg.legacyMode ? legacyRawKeys : sharedWindowRawKeys,
        usedKeys,
        queries,
        msSum,
        apiErrors,
        typoRecoveries,
        textMismatch,
        producedText,
        targetWindowText
      };
    }

    const r1 = await simForTopK(1);
    const r3 = await simForTopK(3);
    const denomRaw = cfg.legacyMode ? r1.rawKeys : sharedWindowRawKeys;
    for (const bucket of [g, pBucket, total]) {
      bucket.count += 1;
      bucket.rawKeys += denomRaw;
      bucket.keysTop1 += r1.usedKeys;
      bucket.keysTop3 += r3.usedKeys;
      bucket.queries += r1.queries;
      bucket.msSum += r1.msSum;
      bucket.typoRecoveries += r1.typoRecoveries;
      bucket.textMismatches += r1.textMismatch + r3.textMismatch;
      bucket.apiErrors += r1.apiErrors + r3.apiErrors;
    }
  }

  return { byGroup, byPart, total };
}

async function evalStreamLegacy(send, ctx, fullMode, sentencesList, extraOpts) {
  return evalStream(send, ctx, { fullContext: Boolean(fullMode), semanticRerank: Boolean(fullMode), neuralRerank: Boolean(fullMode), legacyMode: true }, sentencesList, extraOpts);
}

/**
 * Режим реального ввода в UI (Этап 16.7 / D2):
 * - Ghost Compose: Tab принимает всю 2-словную фразу (+ автопробел), Ctrl+→ принимает только 1-е слово (+ автопробел)
 * - Автопробел (insertSpaceAfterAccept=true) экономит нажатие пробела перед следующим словом
 * - Умная пунктуация (trySmartPunctuation) съедает автопробел перед [, . ! ? ; :] и ставит пробел после знака
 * - Автокоррекция опечаток (T9_AUTOCORRECT) на пробеле/пунктуации; при отсутствии исправления — честная цена Backspace + перенабор
 * - Проверка посимвольного равенства итогового текста с эталонным окном
 */
async function evalStreamRealistic(send, ctx, modeOrOpts, sentencesList, extraOpts) {
  clearRuntimeCaches(ctx);
  const cfg = normalizeEvalMode(modeOrOpts !== undefined ? modeOrOpts : true, extraOpts);
  const list = Array.isArray(sentencesList) ? sentencesList : SENTENCES;
  const byGroup = Object.create(null);
  const byPart = {
    mirror: makeEmptyKsrBucket('mirror'),
    extended: makeEmptyKsrBucket('extended')
  };
  const total = makeEmptyKsrBucket('all');

  function matchRealisticOption(res, tokens, idx, topK, endIdx, typedChars) {
    if (!res || res.ok !== true) return null;
    const suggestions = Array.isArray(res.suggestions) ? res.suggestions.slice() : [];
    let best = null;
    const consider = (spanWords, mode, keyCost) => {
      if (spanWords <= 0 || idx + spanWords > endIdx) return;
      // Проверяем экономию (учитываем автопробел если после принятого фрагмента ещё есть токены)
      let rawSpan = 0;
      for (let s = 0; s < spanWords; s += 1) {
        rawSpan += tokens[idx + s].word.length + (idx + s < endIdx - 1 ? 1 : 0);
      }
      const lastHasPunct = Boolean(tokens[idx + spanWords - 1].punctAfter);
      const afterHasMore = idx + spanWords < endIdx;
      const spaceAfterIncluded = !lastHasPunct && afterHasMore;
      const effectiveCost = typedChars + keyCost + (spaceAfterIncluded ? 0 : 0);
      const gain = rawSpan - effectiveCost;
      if (gain < 1) return;
      if (!best || gain > best.gain || (gain === best.gain && spanWords > best.spanWords)) {
        best = { spanWords, mode, keyCost, gain };
      }
    };

    // 1. Ghost Compose (rank 1 display): full phrase via Tab (1 key) or first word via Ctrl+→ (1 chord)
    if (res.composePhrase && suggestions.length > 0 && String(suggestions[0]).indexOf(' ') === -1) {
      const cParts = String(res.composePhrase).trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (cParts.length >= 2) {
        let fullMatch = idx + cParts.length <= endIdx;
        if (fullMatch) {
          for (let k = 0; k < cParts.length; k += 1) {
            if (cParts[k] !== tokens[idx + k].word.toLowerCase()) { fullMatch = false; break; }
            if (k < cParts.length - 1 && tokens[idx + k].punctAfter) { fullMatch = false; break; }
          }
        }
        if (fullMatch) {
          consider(cParts.length, 'compose_full', 1);
        } else if (cParts[0] === tokens[idx].word.toLowerCase()) {
          // Ctrl+ArrowRight accepts only word 1 when word 2 differs!
          consider(1, 'compose_word', 1);
        }
      }
    }

    // 2. Standard Top-K suggestions (rank 1 = Tab / 1 key; rank 2..3 = Alt+digit / 1 chord)
    const cap = Math.min(suggestions.length, topK);
    for (let r = 0; r < cap; r += 1) {
      const sParts = String(suggestions[r] || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (sParts.length === 0) continue;
      if (idx + sParts.length <= endIdx) {
        let ok = true;
        for (let k = 0; k < sParts.length; k += 1) {
          if (sParts[k] !== tokens[idx + k].word.toLowerCase()) { ok = false; break; }
          if (k < sParts.length - 1 && tokens[idx + k].punctAfter) { ok = false; break; }
        }
        if (ok) {
          consider(sParts.length, sParts.length > 1 ? 'phrase_full' : 'word_accept', 1);
          continue;
        }
      }
      // If rank 1 is a multi-word phrase whose 1st word matches, Ctrl+ArrowRight accepts word 1
      if (r === 0 && sParts.length >= 2 && sParts[0] === tokens[idx].word.toLowerCase()) {
        consider(1, 'compose_word', 1);
      }
    }
    return best;
  }

  for (const sc of list) {
    const part = sc.part === 'extended' ? 'extended' : 'mirror';
    if (!byGroup[sc.group]) {
      byGroup[sc.group] = makeEmptyKsrBucket(part);
    }
    const g = byGroup[sc.group];
    const pBucket = byPart[part];
    const tokens = tokenizeSentence(sc.text);
    const sessAll = cfg.fullContext && Array.isArray(sc.sessionWords) ? sc.sessionWords : [];
    const typoMap = new Map();
    if (Array.isArray(sc.typos)) {
      for (const tp of sc.typos) {
        if (tp && Number.isInteger(tp.tokIndex) && tp.typed) {
          typoMap.set(tp.tokIndex, String(tp.typed));
        }
      }
    }
    const hasEditSpan = Number.isInteger(sc.editIndex) && sc.editIndex > 0 && sc.editIndex < tokens.length;
    const startIdx = hasEditSpan ? sc.editIndex : 0;
    const endIdx = hasEditSpan ? Math.min(tokens.length, sc.editIndex + 4) : tokens.length;
    const sharedWindowRawKeys = computeWindowRawKeys(tokens, startIdx, endIdx);
    const targetWindowText = formatWindowTargetText(tokens, startIdx, endIdx);

    async function simRealistic(topK) {
      let usedKeys = 0;
      let queries = 0;
      let msSum = 0;
      let composeFullAccepts = 0;
      let composeWordAccepts = 0;
      let autoSpacesSaved = 0;
      let smartPunctEvents = 0;
      let autocorrectFixes = 0;
      let typoRecoveries = 0;
      let apiErrors = 0;
      let buffer = '';
      let autoSpacePending = false;

      const localTopic = [];
      if (hasEditSpan) {
        for (let k = 0; k < tokens.length; k += 1) {
          if (k >= startIdx && k < endIdx) continue;
          if (tokens[k].word.length >= 4) localTopic.push(tokens[k].word.toLowerCase());
        }
      }

      let i = startIdx;
      while (i < endIdx) {
        const cur = tokens[i];
        const stepCtx = buildStepContext(tokens, i, cfg.fullContext);
        let chosen = null;
        let typedChars = 0;

        // 1) Next-word prediction (including Ghost Compose)
        if (stepCtx.prevWord || (cfg.fullContext && stepCtx.isComma)) {
          const t0 = performance.now();
          const nw = await send({
            type: 'T9_NEXT_WORD',
            prevWord: stepCtx.prevWord,
            prev2Word: stepCtx.prev2Word,
            prev3Word: stepCtx.prev3Word,
            prev4Word: stepCtx.prev4Word,
            leftContext: stepCtx.leftContext,
            prevPunct: cfg.fullContext ? stepCtx.prevPunct : '',
            prevClauseWord: stepCtx.prevClauseWord,
            isBOS: cfg.fullContext ? stepCtx.isBOS : false,
            sessionWords: sessAll,
            topicWords: cfg.fullContext ? localTopic.slice(-16) : [],
            semanticRerank: cfg.semanticRerank,
            neuralRerank: cfg.neuralRerank,
            ghostCompose: true,
            nowMs: cfg.nowMs,
            disabledScorers: cfg.disabledScorers,
            limit: 5
          });
          msSum += performance.now() - t0;
          queries += 1;
          if (!nw || nw.ok !== true) apiErrors += 1;
          chosen = matchRealisticOption(nw, tokens, i, topK, endIdx, 0);
        }

        // 2) Prefix typing with Ghost Compose
        if (!chosen) {
          const typedSource = typoMap.get(i) || cur.word;
          const wLen = typedSource.length;
          for (let c = 1; c < wLen; c += 1) {
            const pref = typedSource.slice(0, c);
            const prefLow = pref.toLowerCase();
            const prefSess =
              sessAll.length > 0
                ? sessAll.filter((it) => it.word.toLowerCase().startsWith(prefLow))
                : [];
            const t0 = performance.now();
            const q = await send({
              type: 'T9_QUERY',
              prefix: pref,
              prevWord: stepCtx.prevWord,
              prev2Word: stepCtx.prev2Word,
              prev3Word: stepCtx.prev3Word,
              prev4Word: stepCtx.prev4Word,
              leftContext: stepCtx.leftContext,
              prevPunct: cfg.fullContext ? stepCtx.prevPunct : '',
              prevClauseWord: stepCtx.prevClauseWord,
              isBOS: cfg.fullContext ? stepCtx.isBOS : false,
              sessionWords: prefSess,
              topicWords: cfg.fullContext ? localTopic.slice(-16) : [],
              semanticRerank: cfg.semanticRerank,
              neuralRerank: cfg.neuralRerank,
              ghostCompose: true,
              nowMs: cfg.nowMs,
              disabledScorers: cfg.disabledScorers,
              limit: 5
            });
            msSum += performance.now() - t0;
            queries += 1;
            if (!q || q.ok !== true) apiErrors += 1;
            const opt = matchRealisticOption(q, tokens, i, topK, endIdx, c);
            if (opt) {
              typedChars = c;
              chosen = opt;
              break;
            }
          }
        }

        if (chosen) {
          const span = chosen.spanWords;
          if (chosen.mode === 'compose_full') composeFullAccepts += 1;
          else if (chosen.mode === 'compose_word') composeWordAccepts += 1;

          // Typed prefix + 1 accept keypress (Tab / Ctrl+→ / Alt+digit)
          usedKeys += typedChars + chosen.keyCost;
          const acceptedWords = [];
          for (let s = 0; s < span; s += 1) {
            acceptedWords.push(tokens[i + s].word);
            if (tokens[i + s].word.length >= 4) localTopic.push(tokens[i + s].word.toLowerCase());
          }
          // insertSpaceAfterAccept inserts words + trailing space
          buffer += `${acceptedWords.join(' ')} `;
          autoSpacePending = true;

          const lastTk = tokens[i + span - 1];
          const hasMore = i + span < endIdx;
          if (lastTk.punctAfter) {
            const firstPunct = lastTk.punctAfter[0];
            if (autoSpacePending && SMART_PUNCT_CHARS.has(firstPunct)) {
              // trySmartPunctuation eats auto-space, writes punct + trailing space in 1 keypress!
              buffer = buffer.slice(0, -1) + lastTk.punctAfter + (hasMore ? ' ' : '');
              usedKeys += lastTk.punctAfter.length;
              smartPunctEvents += 1;
              if (hasMore) autoSpacesSaved += 1;
              autoSpacePending = false;
            } else {
              // Backspace removes auto-space, then type punctuation + space if needed
              buffer = buffer.slice(0, -1) + lastTk.punctAfter + (hasMore ? ' ' : '');
              usedKeys += 1 + lastTk.punctAfter.length + (hasMore ? 1 : 0);
              autoSpacePending = false;
            }
          } else if (hasMore) {
            // Auto-space stays in buffer, saving the Space keypress!
            autoSpacesSaved += 1;
            autoSpacePending = false;
          } else {
            // End of window: trailing auto-space trimmed cleanly (no extra Space needed)
            buffer = buffer.slice(0, -1);
            autoSpacePending = false;
          }
          i += span;
        } else {
          // No suggestion accepted: type full word (or typo -> T9_AUTOCORRECT -> or manual recovery)
          const typedSource = typoMap.get(i) || cur.word;
          const hasMore = i < endIdx - 1;
          const hasTypo = typedSource.toLowerCase() !== cur.word.toLowerCase();
          let fixedByAutocorrect = false;
          if (hasTypo && (hasMore || cur.punctAfter)) {
            const t0 = performance.now();
            const ac = await send({
              type: 'T9_AUTOCORRECT',
              word: typedSource,
              prevWord: stepCtx.prevWord,
              prev2Word: stepCtx.prev2Word,
              leftContext: stepCtx.leftContext,
              nowMs: cfg.nowMs,
              disabledScorers: cfg.disabledScorers
            });
            msSum += performance.now() - t0;
            queries += 1;
            if (!ac || ac.ok !== true) apiErrors += 1;
            if (ac && ac.ok === true && ac.autocorrect && ac.autocorrect.toLowerCase() === cur.word.toLowerCase()) {
              fixedByAutocorrect = true;
              autocorrectFixes += 1;
            }
          }
          if (fixedByAutocorrect) {
            usedKeys += typedSource.length + cur.punctAfter.length + (hasMore ? 1 : 0);
          } else {
            const wordCost = computeTypoRecoveryCost(typedSource, cur.word);
            if (hasTypo) typoRecoveries += 1;
            usedKeys += wordCost + cur.punctAfter.length + (hasMore ? 1 : 0);
          }
          buffer += `${cur.word}${cur.punctAfter}${hasMore ? ' ' : ''}`;
          autoSpacePending = false;
          if (cur.word.length >= 4) localTopic.push(cur.word.toLowerCase());
          i += 1;
        }
      }

      const producedText = buffer;
      const textMismatch = producedText !== targetWindowText ? 1 : 0;
      return {
        rawKeys: sharedWindowRawKeys,
        usedKeys,
        queries,
        msSum,
        composeFullAccepts,
        composeWordAccepts,
        autoSpacesSaved,
        smartPunctEvents,
        autocorrectFixes,
        typoRecoveries,
        apiErrors,
        textMismatch,
        producedText,
        targetWindowText
      };
    }

    const r1 = await simRealistic(1);
    const r3 = await simRealistic(3);
    for (const bucket of [g, pBucket, total]) {
      bucket.count += 1;
      bucket.rawKeys += sharedWindowRawKeys;
      bucket.keysTop1 += r1.usedKeys;
      bucket.keysTop3 += r3.usedKeys;
      bucket.queries += r1.queries;
      bucket.msSum += r1.msSum;
      bucket.composeFullAccepts += r1.composeFullAccepts;
      bucket.composeWordAccepts += r1.composeWordAccepts;
      bucket.autoSpacesSaved += r1.autoSpacesSaved;
      bucket.smartPunctEvents += r1.smartPunctEvents;
      bucket.autocorrectFixes += r1.autocorrectFixes;
      bucket.typoRecoveries += r1.typoRecoveries;
      bucket.textMismatches += r1.textMismatch + r3.textMismatch;
      bucket.apiErrors += r1.apiErrors + r3.apiErrors;
    }
  }

  return { byGroup, byPart, total };
}

function ksrNum(raw, used) {
  if (!(raw > 0)) return 0;
  return ((raw - used) / raw) * 100;
}

function ksrPct(raw, used) {
  return `${ksrNum(raw, used).toFixed(1)}%`;
}

function printKsrTable(title, groupKeys, baseByGroup, fullByGroup, baseTotal, fullTotal) {
  if (title) console.log(title);
  console.log('Группа          | Raw keys | KSR Top-1 (base->full) | KSR Top-3 (base->full) | Avg ms/q');
  console.log('----------------+----------+------------------------+------------------------+---------');
  for (const grp of groupKeys) {
    const b = baseByGroup[grp];
    const f = fullByGroup[grp];
    const avgMs = f.queries > 0 ? (f.msSum / f.queries).toFixed(3) : '0.000';
    console.log(
      `${grp.padEnd(15)} | ${String(f.rawKeys).padStart(8)} | ` +
        `${ksrPct(b.rawKeys, b.keysTop1).padStart(6)} -> ${ksrPct(f.rawKeys, f.keysTop1).padEnd(12)} | ` +
        `${ksrPct(b.rawKeys, b.keysTop3).padStart(6)} -> ${ksrPct(f.rawKeys, f.keysTop3).padEnd(12)} | ${avgMs}`
    );
  }
  console.log('----------------+----------+------------------------+------------------------+---------');
  const avgMsTotal = fullTotal.queries > 0 ? fullTotal.msSum / fullTotal.queries : 0;
  console.log(
    `${'TOTAL'.padEnd(15)} | ${String(fullTotal.rawKeys).padStart(8)} | ` +
      `${ksrPct(baseTotal.rawKeys, baseTotal.keysTop1).padStart(6)} -> ${ksrPct(fullTotal.rawKeys, fullTotal.keysTop1).padEnd(12)} | ` +
      `${ksrPct(baseTotal.rawKeys, baseTotal.keysTop3).padStart(6)} -> ${ksrPct(fullTotal.rawKeys, fullTotal.keysTop3).padEnd(12)} | ${avgMsTotal.toFixed(3)}`
  );
}

async function main() {
  const argv = process.argv.slice(2);
  const isValidation = argv.includes('--holdout') || argv.includes('--validation');
  const isReleaseTest = argv.includes('--release-test');
  const customArg = argv.find((a) => a.startsWith('--dataset='));
  const withGap = argv.includes('--gap');
  const withRealistic = argv.includes('--realistic') || !argv.includes('--no-realistic');
  const withLegacy = argv.includes('--legacy');
  const withChannels = argv.includes('--channels');

  let dataset;
  let splitKind = 'dev';
  if (customArg) {
    splitKind = 'external';
    dataset = loadKsrDataset(customArg.slice('--dataset='.length));
  } else if (isReleaseTest) {
    splitKind = 'release_test';
    dataset = loadReleaseTestKsr();
  } else if (isValidation) {
    splitKind = 'validation';
    dataset = loadHoldoutKsr();
  } else {
    dataset = { label: 'DEV', meta: null, sentences: SENTENCES };
  }
  const sentences = dataset.sentences;
  const isExternal = splitKind !== 'dev';

  const { send, ctx } = createEnv();
  const stats = await send({ type: 'T9_STATS', waitSymSpell: true }, ADMIN_UI);
  const neuralNote = stats.neuralVocabSize
    ? `, нейро: ${stats.neuralVocabSize} слов (dim=${stats.neuralDim})`
    : '';
  const modeTag = isExternal ? `${dataset.label} (aggregates only)` : 'DEV';
  console.log(
    `[KSR Benchmark | ${modeTag}] Слов: ${stats.totalWords}${neuralNote}, предложений: ${sentences.length}\n`
  );

  // Короткий прогрев JIT
  for (let i = 0; i < 6; i += 1) {
    await send({ type: 'T9_QUERY', prefix: 'пр', prevWord: 'написать', semanticRerank: true, limit: 5 });
    await send({ type: 'T9_NEXT_WORD', prevWord: 'привет', semanticRerank: true, limit: 5 });
  }

  // Одинаковый контекст при переключении каналов (D2): base отключает семантику и нейро при том же левом контексте
  const base = await evalStream(send, ctx, { fullContext: true, semanticRerank: false, neuralRerank: false }, sentences);
  const full = await evalStream(send, ctx, { fullContext: true, semanticRerank: true, neuralRerank: true }, sentences);
  const realistic = withRealistic
    ? await evalStreamRealistic(send, ctx, { fullContext: true, semanticRerank: true, neuralRerank: true }, sentences)
    : null;
  const legacyFull = withLegacy
    ? await evalStreamLegacy(send, ctx, true, sentences)
    : null;

  const totalApiErrors = base.total.apiErrors + full.total.apiErrors + (realistic ? realistic.total.apiErrors : 0);
  const totalMismatches = base.total.textMismatches + full.total.textMismatches + (realistic ? realistic.total.textMismatches : 0);

  if (isExternal) {
    const mirrorGroups = Object.keys(full.byGroup).filter((g) => full.byGroup[g].part === 'mirror');
    const extendedGroups = Object.keys(full.byGroup).filter((g) => full.byGroup[g].part === 'extended');
    if (mirrorGroups.length > 0) {
      printKsrTable('=== MIRROR (одноимённые с dev группы, одинаковый контекст) ===', mirrorGroups, base.byGroup, full.byGroup, base.byPart.mirror, full.byPart.mirror);
      console.log('');
    }
    if (extendedGroups.length > 0) {
      printKsrTable('=== EXTENDED (расширенные сложные сценарии, отдельно от dev-разрыва) ===', extendedGroups, base.byGroup, full.byGroup, base.byPart.extended, full.byPart.extended);
    }

    const ft = full.total;
    const bt = base.total;
    const fullTop1 = ksrNum(ft.rawKeys, ft.keysTop1);
    const baseTop1 = ksrNum(bt.rawKeys, bt.keysTop1);
    const fullTop3 = ksrNum(ft.rawKeys, ft.keysTop3);
    const baseTop3 = ksrNum(bt.rawKeys, bt.keysTop3);
    const avgMsTotal = ft.queries > 0 ? ft.msSum / ft.queries : 0;
    console.log(
      `\n[${dataset.label} OVERALL] Top-1 ${baseTop1.toFixed(1)}% -> ${fullTop1.toFixed(1)}% (${fullTop1 - baseTop1 >= 0 ? '+' : ''}${(fullTop1 - baseTop1).toFixed(1)} п.п.), ` +
        `Top-3 ${baseTop3.toFixed(1)}% -> ${fullTop3.toFixed(1)}% (${fullTop3 - baseTop3 >= 0 ? '+' : ''}${(fullTop3 - baseTop3).toFixed(1)} п.п.), ` +
        `queries=${ft.queries}, avg=${avgMsTotal.toFixed(3)} мс/шаг, apiErr=${totalApiErrors}, textMismatch=${totalMismatches}`
    );
    if (realistic) {
      const rt = realistic.total;
      console.log(
        `[REALISTIC UI MODE] Top-1 ${ksrPct(rt.rawKeys, rt.keysTop1)}, Top-3 ${ksrPct(rt.rawKeys, rt.keysTop3)} ` +
          `(raw=${rt.rawKeys}, composeFull=${rt.composeFullAccepts}, composeWord=${rt.composeWordAccepts}, ` +
          `autoSpace=${rt.autoSpacesSaved}, smartPunct=${rt.smartPunctEvents}, acFixes=${rt.autocorrectFixes}, typoRec=${rt.typoRecoveries})`
      );
    }
    if (legacyFull) {
      const lt = legacyFull.total;
      console.log(`[LEGACY COMPARISON] Top-1 ${ksrPct(lt.rawKeys, lt.keysTop1)}, Top-3 ${ksrPct(lt.rawKeys, lt.keysTop3)} (raw=${lt.rawKeys})`);
    }

    if (withChannels) {
      const semOnly = await evalStream(send, ctx, { fullContext: true, semanticRerank: true, neuralRerank: false }, sentences);
      const neuralOnly = await evalStream(send, ctx, { fullContext: true, semanticRerank: false, neuralRerank: true }, sentences);
      console.log('\n=== Раздельные каналы KSR при одинаковом контексте ===');
      for (const [lbl, r] of [
        ['none       ', base],
        ['sem only   ', semOnly],
        ['neural only', neuralOnly],
        ['sem+neural ', full]
      ]) {
        console.log(`  ${lbl}: Top-1 ${ksrPct(r.total.rawKeys, r.total.keysTop1)}, Top-3 ${ksrPct(r.total.rawKeys, r.total.keysTop3)}`);
      }
    }

    if (withGap && mirrorGroups.length > 0) {
      const mirrorDev = SENTENCES.filter((sc) => mirrorGroups.includes(sc.group));
      const devFull = await evalStream(send, ctx, { fullContext: true, semanticRerank: true, neuralRerank: true }, mirrorDev);
      console.log('\n=== Индикатор переобучения (dev - validation, ТОЛЬКО зеркальная часть) ===');
      console.log('Группа          | Dev Top-1 | Val Top-1     | Разрыв (dev-val)');
      console.log('----------------+-----------+---------------+---------------------');
      for (const grp of mirrorGroups) {
        const df = devFull.byGroup[grp];
        const hf = full.byGroup[grp];
        if (!df || !hf) continue;
        const d1 = ksrNum(df.rawKeys, df.keysTop1);
        const h1 = ksrNum(hf.rawKeys, hf.keysTop1);
        const gap = d1 - h1;
        const warn = gap > 5 ? '  [! >5 п.п.]' : '';
        console.log(
          `${grp.padEnd(15)} | ${d1.toFixed(1).padStart(8)}% | ${h1.toFixed(1).padStart(12)}% | ${gap >= 0 ? '+' : ''}${gap.toFixed(1)} п.п.${warn}`
        );
      }
      const devTot1 = ksrNum(devFull.total.rawKeys, devFull.total.keysTop1);
      const mirTot1 = ksrNum(full.byPart.mirror.rawKeys, full.byPart.mirror.keysTop1);
      const totGap = devTot1 - mirTot1;
      console.log('----------------+-----------+---------------+---------------------');
      console.log(
        `${'MIRROR TOTAL'.padEnd(15)} | ${devTot1.toFixed(1).padStart(8)}% | ${mirTot1.toFixed(1).padStart(12)}% | ${totGap >= 0 ? '+' : ''}${totGap.toFixed(1)} п.п.${totGap > 5 ? '  [! >5 п.п.]' : ''}`
      );

      if (extendedGroups.length > 0) {
        const extDev = SENTENCES.filter((sc) => sc.part === 'extended' && extendedGroups.includes(sc.group));
        if (extDev.length > 0) {
          const devExtFull = await evalStream(send, ctx, { fullContext: true, semanticRerank: true, neuralRerank: true }, extDev);
          console.log('\n=== Сопоставление EXTENDED-групп KSR (dev vs validation) ===');
          console.log('Группа          | Dev Top-1 | Val Top-1     | Разрыв (dev-val)');
          console.log('----------------+-----------+---------------+---------------------');
          for (const grp of extendedGroups) {
            const df = devExtFull.byGroup[grp];
            const hf = full.byGroup[grp];
            if (!df || !hf) continue;
            const d1 = ksrNum(df.rawKeys, df.keysTop1);
            const h1 = ksrNum(hf.rawKeys, hf.keysTop1);
            const gap = d1 - h1;
            console.log(
              `${grp.padEnd(15)} | ${d1.toFixed(1).padStart(8)}% | ${h1.toFixed(1).padStart(12)}% | ${gap >= 0 ? '+' : ''}${gap.toFixed(1)} п.п.`
            );
          }
          const de1 = ksrNum(devExtFull.total.rawKeys, devExtFull.total.keysTop1);
          const ve1 = ksrNum(full.byPart.extended.rawKeys, full.byPart.extended.keysTop1);
          const eGap = de1 - ve1;
          console.log('----------------+-----------+---------------+---------------------');
          console.log(
            `${'EXTENDED TOTAL'.padEnd(15)} | ${de1.toFixed(1).padStart(8)}% | ${ve1.toFixed(1).padStart(12)}% | ${eGap >= 0 ? '+' : ''}${eGap.toFixed(1)} п.п.`
          );
        }
      }
    }

    if (totalApiErrors > 0 || totalMismatches > 0 || fullTop1 < baseTop1 || avgMsTotal >= 4.0) {
      process.exitCode = 1;
    }
    return;
  }

  const devMirrorGroups = Object.keys(full.byGroup).filter((g) => full.byGroup[g].part === 'mirror');
  const devExtendedGroups = Object.keys(full.byGroup).filter((g) => full.byGroup[g].part === 'extended');
  if (devExtendedGroups.length > 0) {
    printKsrTable('=== DEV MIRROR (сопоставимо с базовым бейзлайном 70 фраз) ===', devMirrorGroups, base.byGroup, full.byGroup, base.byPart.mirror, full.byPart.mirror);
    console.log('');
    printKsrTable('=== DEV EXTENDED (расширенные сложные сценарии) ===', devExtendedGroups, base.byGroup, full.byGroup, base.byPart.extended, full.byPart.extended);
    const bm = base.byPart.mirror;
    const fm = full.byPart.mirror;
    console.log(
      `\n[DEV MIRROR] Top-1 ${ksrPct(bm.rawKeys, bm.keysTop1)} -> ${ksrPct(fm.rawKeys, fm.keysTop1)}, ` +
        `Top-3 ${ksrPct(bm.rawKeys, bm.keysTop3)} -> ${ksrPct(fm.rawKeys, fm.keysTop3)}`
    );
  } else {
    printKsrTable('', Object.keys(full.byGroup), base.byGroup, full.byGroup, base.total, full.total);
  }
  const bt = base.total;
  const ft = full.total;
  const fullTop1 = ksrNum(ft.rawKeys, ft.keysTop1);
  const baseTop1 = ksrNum(bt.rawKeys, bt.keysTop1);
  const fullTop3 = ksrNum(ft.rawKeys, ft.keysTop3);
  const baseTop3 = ksrNum(bt.rawKeys, bt.keysTop3);
  const avgMsTotal = ft.queries > 0 ? ft.msSum / ft.queries : 0;
  console.log(
    `\nПрирост KSR (одинаковый контекст): Top-1 +${(fullTop1 - baseTop1).toFixed(1)} п.п. (${fullTop1.toFixed(1)}%), ` +
      `Top-3 +${(fullTop3 - baseTop3).toFixed(1)} п.п. (${fullTop3.toFixed(1)}%), ` +
      `queries=${ft.queries}, avg=${avgMsTotal.toFixed(3)} мс/шаг, apiErr=${totalApiErrors}, textMismatch=${totalMismatches}`
  );
  if (realistic) {
    const rt = realistic.total;
    console.log(
      `Режим реального ввода (Ghost Compose + Ctrl+→ + autoSpace + punct): ` +
        `Top-1 ${ksrPct(rt.rawKeys, rt.keysTop1)}, Top-3 ${ksrPct(rt.rawKeys, rt.keysTop3)} ` +
        `(raw=${rt.rawKeys}, composeFull=${rt.composeFullAccepts}, composeWord=${rt.composeWordAccepts}, ` +
        `autoSpace=${rt.autoSpacesSaved}, smartPunct=${rt.smartPunctEvents}, acFixes=${rt.autocorrectFixes})`
    );
  }
  if (legacyFull) {
    const lt = legacyFull.total;
    console.log(`Прежний симулятор (legacy): Top-1 ${ksrPct(lt.rawKeys, lt.keysTop1)}, Top-3 ${ksrPct(lt.rawKeys, lt.keysTop3)} (raw=${lt.rawKeys})`);
  }

  if (withChannels) {
    const semOnly = await evalStream(send, ctx, { fullContext: true, semanticRerank: true, neuralRerank: false }, sentences);
    const neuralOnly = await evalStream(send, ctx, { fullContext: true, semanticRerank: false, neuralRerank: true }, sentences);
    console.log('\n=== Раздельные каналы KSR при одинаковом контексте ===');
    for (const [lbl, r] of [
      ['none       ', base],
      ['sem only   ', semOnly],
      ['neural only', neuralOnly],
      ['sem+neural ', full]
    ]) {
      console.log(`  ${lbl}: Top-1 ${ksrPct(r.total.rawKeys, r.total.keysTop1)}, Top-3 ${ksrPct(r.total.rawKeys, r.total.keysTop3)}`);
    }
  }

  if (totalApiErrors > 0 || totalMismatches > 0 || fullTop1 < baseTop1 || avgMsTotal >= 3.5) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('KSR BENCHMARK ERROR:', err);
    process.exitCode = 1;
  });
}

module.exports = {
  SENTENCES,
  MIRROR_SENTENCES,
  tokenizeSentence,
  computeWindowRawKeys,
  formatWindowTargetText,
  computeTypoRecoveryCost,
  matchSuggestionSpan,
  createEnv,
  clearRuntimeCaches,
  evalStream,
  evalStreamLegacy,
  evalStreamRealistic,
  loadKsrDataset,
  loadHoldoutKsr,
  loadReleaseTestKsr,
  ksrNum
};
