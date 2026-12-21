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

  // Длинные переписки. Реплики разделены переносами, тема накапливается в пределах одного чата.
  {
    group: 'long_chat',
    text: `привет! успел посмотреть мой pull request по авторизации?
да, оставил пару комментариев про refresh token. надо проверить вход после долгого перерыва.
хорошо, добавлю тест и обновлю описание. а что с релизом?
пока ждём ответ от команды поддержки. у них сегодня много обращений.
тогда давай перенесём встречу на завтра и спокойно проверим все изменения.
sounds good. пришли мне ссылку на новый билд когда закончишь.
готово, тесты прошли. можно возвращаться к проверке авторизации.`
  },
  {
    group: 'long_chat',
    text: `мы уже купили билеты на поезд до москвы. ты с нами?
да, только мне нужно забрать документы из офиса перед поездкой.
no problem. давай встретимся у главного входа на вокзал за час до отправления.
отлично! а где будем жить на выходных?
я нашла небольшой отель рядом с парком. free cancellation до пятницы.
тогда бронируй два номера и пришли адрес в общий чат.
хорошо, вечером отправлю подтверждение бронирования и расписание поездов.`
  },
  {
    group: 'long_chat',
    text: `can you send me the latest version of the report?
sure, i just need to check the numbers for last month.
thanks! please add a short summary before the first table.
хорошо, а график по продажам оставляем на первой странице?
да, клиент просил показать динамику за последний квартал.
got it. the updated report is now in the shared folder.
looks good to me. we can send it to the client after lunch.`
  },

  // Повторный набор четырёх слов внутри уже написанного сообщения.
  { group: 'mid_edit', editIndex: 2, text: 'я отправлю обновлённый pull request сегодня после обеда в общий чат' },
  { group: 'mid_edit', editIndex: 3, text: 'если отчёт готов, please send его команде до начала встречи' },
  { group: 'mid_edit', editIndex: 2, text: 'после demo давай обсудим условия доставки с менеджером на встрече' },
  { group: 'mid_edit', editIndex: 3, text: 'can you check настройки уведомлений перед следующим звонком с клиентом?' },
  { group: 'mid_edit', editIndex: 4, text: 'мы успеем до пятницы обновить расписание для review и предупредить участников' },
  { group: 'mid_edit', editIndex: 3, text: 'before the meeting добавь краткое описание задачи в shared folder' },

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
  }
];

function createEnv() {
  const storageData = {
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
      getURL: (rel) => path.join(ROOT, rel),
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

  function send(msg) {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (resp) => {
        if (done) return;
        done = true;
        resolve(resp);
      };
      let handled = false;
      for (const fn of listeners) {
        if (fn(msg, {}, finish) === true) handled = true;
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

function matchSuggestionSpan(suggestions, tokens, idx, topK, endIdx = tokens.length) {
  if (!Array.isArray(suggestions) || suggestions.length === 0) return 0;
  const cap = Math.min(suggestions.length, topK);
  let bestWords = 0;
  for (let i = 0; i < cap; i += 1) {
    const sParts = String(suggestions[i] || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (sParts.length === 0 || idx + sParts.length > endIdx) continue;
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

function loadHoldoutKsr() {
  const p = path.join(ROOT, 'scripts', 'holdout', 'ksr.json');
  if (!fs.existsSync(p)) {
    throw new Error(`Holdout file not found: ${p}. Run "node scripts/build_holdout.js" first.`);
  }
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  return {
    meta: data,
    sentences: Array.isArray(data.sentences) ? data.sentences : []
  };
}

function getEditContext(tokens, editIndex) {
  const hasEditSpan = Number.isInteger(editIndex) && editIndex > 0 && editIndex < tokens.length;
  const startIdx = hasEditSpan ? editIndex : 0;
  const endIdx = hasEditSpan ? Math.min(tokens.length, editIndex + 4) : tokens.length;
  const topicWords = hasEditSpan
    ? tokens.slice(0, startIdx).concat(tokens.slice(endIdx))
        .filter(token => token.word.length >= 4)
        .map(token => token.word.toLowerCase())
    : [];
  return { startIdx, endIdx, topicWords };
}

async function evalStream(send, ctx, fullMode, sentencesList, extraOpts) {
  vm.runInContext('queryCache.clear(); if (typeof T9_ENGINE.clearNeuralContextCache === "function") T9_ENGINE.clearNeuralContextCache();', ctx);
  const list = Array.isArray(sentencesList) ? sentencesList : SENTENCES;
  const opts = extraOpts || {};
  const disabledScorers = opts.disabledScorers;
  const nowMs = opts.nowMs;
  const byGroup = Object.create(null);
  const byPart = {
    mirror: { rawKeys: 0, keysTop1: 0, keysTop3: 0, queries: 0, msSum: 0, count: 0 },
    extended: { rawKeys: 0, keysTop1: 0, keysTop3: 0, queries: 0, msSum: 0, count: 0 }
  };
  const total = { rawKeys: 0, keysTop1: 0, keysTop3: 0, queries: 0, msSum: 0, count: 0 };

  for (const sc of list) {
    const part = sc.part === 'extended' ? 'extended' : 'mirror';
    if (!byGroup[sc.group]) {
      byGroup[sc.group] = { part, rawKeys: 0, keysTop1: 0, keysTop3: 0, queries: 0, msSum: 0, count: 0 };
    }
    const g = byGroup[sc.group];
    const pBucket = byPart[part];
    const tokens = tokenizeSentence(sc.text);
    const sessAll = fullMode && Array.isArray(sc.sessionWords) ? sc.sessionWords : [];
    const typoMap = new Map();
    if (Array.isArray(sc.typos)) {
      for (const tp of sc.typos) {
        if (tp && Number.isInteger(tp.tokIndex) && tp.typed) {
          typoMap.set(tp.tokIndex, String(tp.typed));
        }
      }
    }
    const { startIdx, endIdx, topicWords } = getEditContext(tokens, sc.editIndex);

    // Считаем независимую симуляцию для Top-1 и Top-3, чтобы многословные фразы считались точно
    async function simForTopK(topK) {
      let rawKeys = 0;
      let usedKeys = 0;
      let queries = 0;
      let msSum = 0;
      const localTopic = topicWords.slice();
      let i = startIdx;

      while (i < endIdx) {
        const cur = tokens[i];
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
        const prev3Word = fullMode && prev2Word && prev3Tok && !prev3Tok.punctAfter ? prev3Tok.word : '';
        const prev4Word = fullMode && prev3Word && prev4Tok && !prev4Tok.punctAfter ? prev4Tok.word : '';
        const prevClauseWord = fullMode && isComma && prevTok ? prevTok.word : '';
        const leftContext = [];
        if (fullMode) {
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

        // 1) Проверка T9_NEXT_WORD после пробела / запятой
        let acceptedSpan = 0;
        let typedChars = 0;
        if (prevWord || (fullMode && isComma)) {
          const t0 = performance.now();
          const nw = await send({
            type: 'T9_NEXT_WORD',
            prevWord,
            prev2Word,
            prev3Word,
            prev4Word,
            leftContext,
            prevPunct: fullMode ? prevPunct : '',
            prevClauseWord,
            isBOS: fullMode ? isBOS : false,
            sessionWords: sessAll,
            topicWords: fullMode ? localTopic.slice(-16) : [],
            semanticRerank: fullMode,
            neuralRerank: fullMode,
            nowMs,
            disabledScorers,
            limit: 5
          });
          msSum += performance.now() - t0;
          queries += 1;
          acceptedSpan = matchSuggestionSpan(nw && nw.suggestions, tokens, i, topK, endIdx);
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
              prevWord,
              prev2Word,
              prev3Word,
              prev4Word,
              leftContext,
              prevPunct: fullMode ? prevPunct : '',
              prevClauseWord,
              isBOS: fullMode ? isBOS : false,
              sessionWords: prefSess,
              topicWords: fullMode ? localTopic.slice(-16) : [],
              semanticRerank: fullMode,
              neuralRerank: fullMode,
              nowMs,
              disabledScorers,
              limit: 5
            });
            msSum += performance.now() - t0;
            queries += 1;
            const span = matchSuggestionSpan(q && q.suggestions, tokens, i, topK, endIdx);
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
            spanRaw += tk.word.length + tk.punctAfter.length + (i + s < endIdx - 1 ? 1 : 0);
            if (tk.word.length >= 4) localTopic.push(tk.word.toLowerCase());
          }
          const lastTk = tokens[i + acceptedSpan - 1];
          const savedPresses = typedChars + 1 + lastTk.punctAfter.length + (i + acceptedSpan < endIdx ? 1 : 0);
          rawKeys += spanRaw;
          usedKeys += Math.min(spanRaw, savedPresses);
          i += acceptedSpan;
        } else {
          const wRaw = cur.word.length + cur.punctAfter.length + (i < endIdx - 1 ? 1 : 0);
          rawKeys += wRaw;
          usedKeys += wRaw;
          if (cur.word.length >= 4) localTopic.push(cur.word.toLowerCase());
          i += 1;
        }
      }

      return { rawKeys, usedKeys, queries, msSum };
    }

    const r1 = await simForTopK(1);
    const r3 = await simForTopK(3);
    for (const bucket of [g, pBucket, total]) {
      bucket.count += 1;
      bucket.rawKeys += r1.rawKeys;
      bucket.keysTop1 += r1.usedKeys;
      bucket.keysTop3 += r3.usedKeys;
      bucket.queries += r1.queries;
      bucket.msSum += r1.msSum;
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
  const isHoldout = argv.includes('--holdout');
  const withGap = argv.includes('--gap');
  const dataset = isHoldout ? loadHoldoutKsr() : { meta: null, sentences: SENTENCES };
  const sentences = dataset.sentences;

  const { send, ctx } = createEnv();
  const stats = await send({ type: 'T9_STATS', waitSymSpell: true });
  const neuralNote = stats.neuralVocabSize
    ? `, нейро: ${stats.neuralVocabSize} слов (dim=${stats.neuralDim})`
    : '';
  const modeTag = isHoldout ? 'HOLDOUT (aggregates only)' : 'DEV';
  console.log(
    `[KSR Benchmark | ${modeTag}] Слов: ${stats.totalWords}${neuralNote}, предложений: ${sentences.length}\n`
  );

  // Короткий прогрев JIT
  for (let i = 0; i < 6; i += 1) {
    await send({ type: 'T9_QUERY', prefix: 'пр', prevWord: 'написать', semanticRerank: true, limit: 5 });
    await send({ type: 'T9_NEXT_WORD', prevWord: 'привет', semanticRerank: true, limit: 5 });
  }

  const base = await evalStream(send, ctx, false, sentences);
  const full = await evalStream(send, ctx, true, sentences);

  if (isHoldout) {
    const mirrorGroups = Object.keys(full.byGroup).filter((g) => full.byGroup[g].part === 'mirror');
    const extendedGroups = Object.keys(full.byGroup).filter((g) => full.byGroup[g].part === 'extended');
    printKsrTable('=== MIRROR (одноимённые с dev группы) ===', mirrorGroups, base.byGroup, full.byGroup, base.byPart.mirror, full.byPart.mirror);
    console.log('');
    printKsrTable('=== EXTENDED (расширенные сложные сценарии, отдельно от dev-разрыва) ===', extendedGroups, base.byGroup, full.byGroup, base.byPart.extended, full.byPart.extended);

    const ft = full.total;
    const bt = base.total;
    const fullTop1 = ksrNum(ft.rawKeys, ft.keysTop1);
    const baseTop1 = ksrNum(bt.rawKeys, bt.keysTop1);
    const fullTop3 = ksrNum(ft.rawKeys, ft.keysTop3);
    const baseTop3 = ksrNum(bt.rawKeys, bt.keysTop3);
    const avgMsTotal = ft.queries > 0 ? ft.msSum / ft.queries : 0;
    console.log(
      `\n[HOLDOUT OVERALL] Top-1 ${baseTop1.toFixed(1)}% -> ${fullTop1.toFixed(1)}% (${fullTop1 - baseTop1 >= 0 ? '+' : ''}${(fullTop1 - baseTop1).toFixed(1)} п.п.), ` +
        `Top-3 ${baseTop3.toFixed(1)}% -> ${fullTop3.toFixed(1)}% (${fullTop3 - baseTop3 >= 0 ? '+' : ''}${(fullTop3 - baseTop3).toFixed(1)} п.п.), ` +
        `queries=${ft.queries}, avg=${avgMsTotal.toFixed(3)} мс/шаг`
    );

    if (withGap) {
      const devFull = await evalStream(send, ctx, true, SENTENCES.filter(sc => mirrorGroups.includes(sc.group)));
      console.log('\n=== Индикатор переобучения (dev - holdout, ТОЛЬКО зеркальная часть) ===');
      console.log('Группа          | Dev Top-1 | Holdout Top-1 | Разрыв (dev-holdout)');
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
    }

    if (fullTop1 < baseTop1 || avgMsTotal >= 4.0) {
      process.exitCode = 1;
    }
    return;
  }

  printKsrTable('', Object.keys(full.byGroup), base.byGroup, full.byGroup, base.total, full.total);
  const bt = base.total;
  const ft = full.total;
  const fullTop1 = ksrNum(ft.rawKeys, ft.keysTop1);
  const baseTop1 = ksrNum(bt.rawKeys, bt.keysTop1);
  const fullTop3 = ksrNum(ft.rawKeys, ft.keysTop3);
  const baseTop3 = ksrNum(bt.rawKeys, bt.keysTop3);
  const avgMsTotal = ft.queries > 0 ? ft.msSum / ft.queries : 0;
  console.log(
    `\nПрирост KSR: Top-1 +${(fullTop1 - baseTop1).toFixed(1)} п.п. (${fullTop1.toFixed(1)}%), ` +
      `Top-3 +${(fullTop3 - baseTop3).toFixed(1)} п.п. (${fullTop3.toFixed(1)}%), ` +
      `queries=${ft.queries}, avg=${avgMsTotal.toFixed(3)} мс/шаг`
  );

  if (fullTop1 < baseTop1 || avgMsTotal >= 3.5) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('KSR BENCHMARK ERROR:', err);
    process.exitCode = 1;
  });
}

module.exports = { SENTENCES, tokenizeSentence, matchSuggestionSpan, getEditContext, createEnv, evalStream, loadHoldoutKsr, ksrNum };
