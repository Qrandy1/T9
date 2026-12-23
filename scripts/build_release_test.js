#!/usr/bin/env node
'use strict';

/**
 * Генератор независимого закрытого релизного теста (scripts/release_test/{predict,ksr}.json).
 *
 * Правила разделения (Этап 16.7):
 *   - DEV (scripts/benchmark_predict.js, scripts/benchmark_ksr.js) — только отладка
 *   - VALIDATION (scripts/holdout/*.json) — выбор весов и правил
 *   - RELEASE_TEST (scripts/release_test/*.json) — ТОЛЬКО финальная приёмка релиза v1.0.
 *     НЕ используется для подбора порогов и НЕ включается в t9_colab_bundle.zip.
 *
 * Источники (полностью независимы от train и validation семейств):
 *   RU:
 *     - MonoHime/ru_sentiment_dataset (validation) — живые пользовательские отзывы/сообщения
 *     - kuznetsoffandrey/sberquad (test) — связная русская проза и вопросы
 *     - blinoff/kinopoisk (train, хвостовой срез offset>=15000) — живые рецензии
 *     - IlyaGusev/saiga_scored (train, строго без oasst/grandmaster) — RU/EN диалоги и code-switching
 *   EN:
 *     - Estwld/empathetic_dialogues_llm (test) — живые бытовые диалоги
 *     - Anthropic/hh-rlhf (test) — естественные вопросы и диалоги
 *     - EdinburghNLP/xsum (test) — деловая/новостная проза
 *     - rajpurkar/squad_v2 (validation) — техническая и фактологическая проза
 *   Опционально:
 *     --live-messages <path> --live-consent-confirmed
 *       Обезличенные живые сообщения с явного разрешения автора (с автоочисткой PII).
 *
 * Запуск:
 *   node scripts/build_release_test.js
 *   node scripts/build_release_test.js --live-messages path/to/messages.txt --live-consent-confirmed
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'scripts', 'release_test');
const KSR_OUT = path.join(OUT_DIR, 'ksr.json');
const PREDICT_OUT = path.join(OUT_DIR, 'predict.json');

const { SENTENCES: DEV_KSR_SENTENCES } = require('./benchmark_ksr');
const { CASES: DEV_PREDICT_CASES, getPredictInputKey } = require('./benchmark_predict');

const RU_WORD_RE = /^[а-яё]+(?:-[а-яё]+)?$/i;
const EN_WORD_RE = /^[a-z]+(?:[-'][a-z]+)?$/i;
const CLEAN_SENT_RE = /^[a-zA-Zа-яА-ЯёЁ\s,.;:!?'-]+$/;
const SPEAKER_PREFIX_RE = /^(?:Human|Assistant|User|Bot|#Person\d+#|[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё0-9._\s-]{0,20}):\s*/i;

const RU_STOPWORDS = new Set([
  'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а', 'то', 'все', 'всё',
  'она', 'так', 'его', 'но', 'да', 'ты', 'к', 'ко', 'у', 'же', 'вы', 'за', 'бы', 'по',
  'только', 'ее', 'её', 'мне', 'было', 'вот', 'от', 'меня', 'еще', 'ещё', 'нет', 'о', 'об',
  'из', 'ему', 'теперь', 'когда', 'даже', 'ну', 'ли', 'если', 'уже', 'или', 'ни', 'быть',
  'был', 'него', 'до', 'вас', 'вам', 'ведь', 'там', 'потом', 'себя', 'ничего', 'ей', 'может',
  'они', 'тут', 'где', 'есть', 'надо', 'ней', 'для', 'мы', 'тебя', 'их', 'чем', 'была', 'сам',
  'чтоб', 'без', 'чего', 'раз', 'тоже', 'себе', 'под', 'будет', 'тогда', 'кто', 'этот', 'того',
  'потому', 'этого', 'какой', 'совсем', 'ним', 'здесь', 'этом', 'один', 'почти', 'мой', 'тем',
  'чтобы', 'сейчас', 'были', 'куда', 'зачем', 'всех', 'можно', 'при', 'два', 'другой', 'после',
  'над', 'больше', 'тот', 'через', 'эти', 'нас', 'про', 'всего', 'них', 'какая', 'много', 'три',
  'эту', 'моя', 'хорошо', 'свою', 'этой', 'перед', 'том', 'такой', 'им', 'более', 'всегда',
  'конечно', 'всю', 'между', 'это', 'очень', 'просто', 'нужно', 'буду', 'будем', 'будешь'
]);

const EN_STOPWORDS = new Set([
  'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for', 'not', 'on',
  'with', 'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we',
  'say', 'her', 'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their',
  'what', 'so', 'up', 'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make',
  'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take', 'into', 'your', 'good', 'some',
  'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look', 'only', 'come', 'its', 'over',
  'think', 'also', 'back', 'after', 'use', 'two', 'how', 'our', 'well', 'way', 'even', 'new',
  'want', 'because', 'any', 'these', 'give', 'most', 'us', 'is', 'are', 'was', 'were', 'been',
  'being', 'has', 'had', 'did', 'does', 'very', 'really', 'much', 'more', 'too', 'here', 'should',
  'may', 'might', 'must', 'am', 'still', 'such', 'yes', 'yeah', 'okay', 'ok', 'hey', 'hi', 'oh'
]);

const RU_WORK_RE = /(?:проект|отч[её]т|договор|клиент|встреч|совещан|документ|бюджет|срок|оплат|сч[её]т|менеджер|команд|компан|офис|работ|задач|заказ|сотрудник|письм|подпис|отправ|план|анализ|рынок|данн|сервис|бизнес|контракт|резюме|интервью|зарплат|банк|услуг|организац)/i;
const RU_DEEP_CLAUSE_RE = /,\s*(?:который|которая|которое|которые|которого|которой|которых|которым|чтобы|потому|поэтому|хотя|но|когда|если|где|куда)(?![а-яё])/i;
const EN_TECH_RE = /\b(?:server|database|code|software|network|system|error|bug|update|deploy|api|cloud|data|file|files|linux|python|javascript|model|algorithm|memory|query|script|browser|security|backup|config|client|interface|framework|service|application|feature|testing|release|version|project|machine|computer|laptop|program|developer|website|password|account|email|report|contract|invoice|meeting|science|energy|research|technology|digital|company|business|market)\b/i;

const RU_CASE_TRIGGERS = new Set([
  'в', 'на', 'с', 'со', 'к', 'ко', 'по', 'без', 'для', 'от', 'до', 'из', 'над', 'под', 'при', 'о', 'об', 'про', 'через', 'после', 'перед',
  'два', 'две', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'десять',
  'нового', 'новой', 'новому', 'новом', 'новую', 'новым', 'новых',
  'большого', 'большой', 'большому', 'большом', 'большую', 'большим', 'больших',
  'хорошего', 'хорошей', 'хорошему', 'хорошем', 'хорошую', 'хорошим', 'хороших',
  'следующего', 'следующей', 'следующем', 'следующую', 'последнего', 'последней', 'последнем',
  'каждого', 'каждой', 'каждом', 'каждую', 'своего', 'своей', 'своём', 'своем', 'свою', 'своим',
  'этого', 'этой', 'этом', 'эту', 'этим', 'этих', 'нашего', 'нашей', 'нашем', 'нашу', 'нашим',
  'рабочего', 'рабочей', 'рабочем', 'рабочую', 'главного', 'главной', 'главном', 'главную',
  'старого', 'старой', 'старом', 'старую', 'первого', 'первой', 'первом', 'первую',
  'другого', 'другой', 'другом', 'другую', 'разных', 'разным', 'разными'
]);

const RU_KEY_NEIGHBORS = {
  а: 'фвп', б: 'ию', в: 'ыау', г: 'ншп', д: 'лжз', е: 'кнп', ж: 'дэ', з: 'хщд',
  и: 'мтб', й: 'цф', к: 'уеа', л: 'од', м: 'сиь', н: 'егп', о: 'рлш', п: 'аро',
  р: 'пот', с: 'чмв', т: 'ьир', у: 'цкв', ф: 'ыа', х: 'зъ', ц: 'йуы', ч: 'яс',
  ш: 'гщо', щ: 'шз', ы: 'фвц', ь: 'тбм', э: 'ж', ю: 'б', я: 'чф'
};

const EN_KEY_NEIGHBORS = {
  a: 'sqw', b: 'vgn', c: 'xvd', d: 'sfe', e: 'wrd', f: 'dgr', g: 'fht', h: 'gjy',
  i: 'uoj', j: 'hku', k: 'jli', l: 'ko', m: 'nj', n: 'bmh', o: 'ipl', p: 'ol',
  q: 'wa', r: 'etf', s: 'adw', t: 'ryg', u: 'yij', v: 'cfg', w: 'qes', x: 'zcs',
  y: 'tuh', z: 'xs'
};

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function foldRu(w) {
  return String(w || '').replace(/ё/g, 'е');
}

function anonymizeLiveText(raw) {
  return String(raw || '')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, ' ')
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/@[a-zA-Z0-9_]{2,}/g, ' ')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, ' ')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(text) {
  const raw = String(text || '').split(/\s+/).filter(Boolean);
  const out = [];
  for (const p of raw) {
    const m = p.match(/^([a-zA-Zа-яА-ЯёЁ'-]+)([,.;:!?]*)$/);
    if (!m) continue;
    out.push({ word: m[1], lower: m[1].toLowerCase(), punctAfter: m[2] || '' });
  }
  return out;
}

function normalizeSentenceKey(text) {
  return tokenizeWords(text)
    .map((t) => foldRu(t.lower))
    .join(' ');
}

function extract5GramsFromTokens(words) {
  const grams = [];
  const norm = words.map((w) => foldRu(String(w || '').toLowerCase())).filter(Boolean);
  for (let i = 0; i + 5 <= norm.length; i += 1) {
    grams.push(norm.slice(i, i + 5).join(' '));
  }
  return grams;
}

function buildForbiddenSets() {
  const forbidden5Grams = new Set();
  const forbiddenExactSents = new Set();
  const forbiddenPredictKeys = new Set();

  const addSentence = (text) => {
    const toks = tokenizeWords(text).map((t) => t.lower);
    if (toks.length === 0) return;
    forbiddenExactSents.add(toks.map(foldRu).join(' '));
    for (const g of extract5GramsFromTokens(toks)) forbidden5Grams.add(g);
  };
  const addPredictCase = (tc) => {
    forbiddenPredictKeys.add(getPredictInputKey(tc));
    const seq = Array.isArray(tc.leftContext) && tc.leftContext.length > 0
      ? tc.leftContext.slice()
      : [tc.prev4Word, tc.prev3Word, tc.prev2Word, tc.prevWord].filter(Boolean);
    for (const exp of tc.expected || []) {
      const full = [...seq, ...String(exp).split(/\s+/).filter(Boolean)];
      for (const g of extract5GramsFromTokens(full)) forbidden5Grams.add(g);
    }
  };

  for (const sc of DEV_KSR_SENTENCES) addSentence(sc.text);
  for (const tc of DEV_PREDICT_CASES) addPredictCase(tc);

  const valKsrPath = path.join(ROOT, 'scripts', 'holdout', 'ksr.json');
  if (fs.existsSync(valKsrPath)) {
    const data = JSON.parse(fs.readFileSync(valKsrPath, 'utf8'));
    for (const sc of data.sentences || []) addSentence(sc.text);
  }
  const valPredPath = path.join(ROOT, 'scripts', 'holdout', 'predict.json');
  if (fs.existsSync(valPredPath)) {
    const data = JSON.parse(fs.readFileSync(valPredPath, 'utf8'));
    for (const tc of data.cases || []) addPredictCase(tc);
  }

  return { forbidden5Grams, forbiddenExactSents, forbiddenPredictKeys };
}

function shares5Gram(textOrWords, forbiddenSet) {
  const words = Array.isArray(textOrWords)
    ? textOrWords
    : tokenizeWords(textOrWords).map((t) => t.lower);
  const grams = extract5GramsFromTokens(words);
  for (let i = 0; i < grams.length; i += 1) {
    if (forbiddenSet.has(grams[i])) return true;
  }
  return false;
}

function loadDictSets() {
  const ruWords = new Map();
  const enWords = new Map();
  const loadGz = (rel, map, isRu) => {
    const raw = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, rel))).toString('utf8');
    for (const line of raw.split('\n')) {
      const sp = line.lastIndexOf(' ');
      if (sp <= 0) continue;
      const w = line.slice(0, sp).trim().toLowerCase();
      const f = Number(line.slice(sp + 1).trim()) || 0;
      if (!w) continue;
      const k = isRu ? foldRu(w) : w;
      if (f > (map.get(k) || 0)) map.set(k, f);
    }
  };
  loadGz('data/ru_dict.txt.gz', ruWords, true);
  loadGz('data/en_dict.txt.gz', enWords, false);
  const mod = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'modern_dict.json'), 'utf8'));
  for (const [w, f] of Object.entries(mod.ru || {})) {
    const k = foldRu(w.toLowerCase());
    if (Number(f) > (ruWords.get(k) || 0)) ruWords.set(k, Number(f));
  }
  for (const [w, f] of Object.entries(mod.en || {})) {
    const k = w.toLowerCase();
    if (Number(f) > (enWords.get(k) || 0)) enWords.set(k, Number(f));
  }
  return { ruWords, enWords };
}

async function fetchHfRows(dataset, config, split, offset, length) {
  const url =
    `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(dataset)}` +
    `&config=${encodeURIComponent(config)}&split=${encodeURIComponent(split)}` +
    `&offset=${offset}&length=${length}`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await new Promise((r) => setTimeout(r, 300));
      const res = await fetch(url);
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('retry-after')) || (3 + attempt * 3);
        await new Promise((r) => setTimeout(r, retryAfter * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return Array.isArray(json.rows) ? json.rows.map((r) => r.row) : [];
    } catch (err) {
      if (attempt === 4) throw err;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  return [];
}

function cleanLine(raw) {
  let s = String(raw || '')
    .replace(/<file_[^>]+>/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/[\u2013\u2014]/g, ' ')
    .replace(/[«»""()[\]{}*_~<>#@/\\|+=№$%^&]/g, ' ')
    .replace(/\.\.\./g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(SPEAKER_PREFIX_RE, '').trim();
  return s;
}

function splitToSentences(text) {
  const lines = String(text || '').split(/[\r\n]+/);
  const out = [];
  for (const ln of lines) {
    const cleaned = cleanLine(ln);
    if (!cleaned) continue;
    const parts = cleaned.split(/(?<=[.!?])\s+/);
    for (let p of parts) {
      p = p.replace(/^[,\s.;:!?-]+/, '').replace(/\s+/g, ' ').trim();
      p = p.replace(/[.]+$/, '').trim();
      if (!p || p.length < 18 || p.length > 160) continue;
      if (/\d/.test(p)) continue;
      if (!CLEAN_SENT_RE.test(p)) continue;
      out.push(p);
    }
  }
  return out;
}

function extractDocTopics(docText, lang) {
  const toks = tokenizeWords(cleanLine(docText));
  const counts = new Map();
  for (const t of toks) {
    const lw = t.lower;
    if (lw.length < 4) continue;
    if (lang === 'ru') {
      if (!RU_WORD_RE.test(lw) || RU_STOPWORDS.has(lw)) continue;
    } else if (lang === 'en') {
      if (!EN_WORD_RE.test(lw) || EN_STOPWORDS.has(lw)) continue;
    } else {
      if (RU_STOPWORDS.has(lw) || EN_STOPWORDS.has(lw)) continue;
    }
    counts.set(lw, (counts.get(lw) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map((x) => x[0]);
}

function classifySentence(sent, dicts) {
  const toks = tokenizeWords(sent);
  if (toks.length < 5) return null;
  let ruCnt = 0;
  let enCnt = 0;
  let knownCnt = 0;
  const properWords = [];
  for (let i = 0; i < toks.length; i += 1) {
    const t = toks[i];
    const lw = t.lower;
    if (RU_WORD_RE.test(lw)) {
      ruCnt += 1;
      if (dicts.ruWords.has(foldRu(lw))) knownCnt += 1;
      if (i > 0 && /^[А-ЯЁ][а-яё]{3,}$/.test(t.word)) properWords.push(t.word);
    } else if (EN_WORD_RE.test(lw)) {
      enCnt += 1;
      if (dicts.enWords.has(lw)) knownCnt += 1;
      if (i > 0 && (/^[A-Z][a-z]{3,}$/.test(t.word) || /[a-z][A-Z]/.test(t.word))) properWords.push(t.word);
    } else {
      return null;
    }
  }
  const total = ruCnt + enCnt;
  if (total !== toks.length) return null;
  return { toks, ruCnt, enCnt, total, knownRatio: knownCnt / total, properWords };
}

function makeDeterministicTypo(word, lang, rng) {
  const lw = word.toLowerCase();
  if (lw.length < 5) return null;
  const neighbors = lang === 'ru' ? RU_KEY_NEIGHBORS : EN_KEY_NEIGHBORS;
  const maxPos = Math.min(lw.length - 2, 4);
  if (maxPos < 1) return null;
  const pos = 1 + Math.floor(rng() * maxPos);
  if (rng() < 0.45 && lw[pos] !== lw[pos + 1]) {
    return lw.slice(0, pos) + lw[pos + 1] + lw[pos] + lw.slice(pos + 2);
  }
  const ch = lw[pos];
  const nb = neighbors[ch];
  if (nb && nb.length > 0) {
    const rep = nb[Math.floor(rng() * nb.length)];
    return lw.slice(0, pos) + rep + lw.slice(pos + 1);
  }
  return null;
}

function loadAnonymizedLiveMessages(filePath, consentConfirmed) {
  if (!filePath) return [];
  if (!consentConfirmed) {
    throw new Error('Refusing to ingest live messages without explicit --live-consent-confirmed flag.');
  }
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Live messages file not found: ${abs}`);
  }
  const raw = fs.readFileSync(abs, 'utf8');
  const lines = abs.endsWith('.jsonl')
    ? raw.split(/\r?\n/).filter(Boolean).map((ln) => {
        try {
          const obj = JSON.parse(ln);
          return typeof obj === 'string' ? obj : String(obj.text || obj.message || '');
        } catch (_) {
          return '';
        }
      })
    : raw.split(/\r?\n/);
  return lines.map(anonymizeLiveText).filter((s) => s.length >= 18);
}

async function harvestIndependentCorpus(liveMessages) {
  console.log('[Release Test Builder] Fetching independent open test/validation slices from HuggingFace...');
  const pool = [];
  const pushDoc = (source, text, hintLang, kind, topicOrigin = 'external_document') => {
    if (!text || typeof text !== 'string') return;
    const sents = splitToSentences(text);
    if (sents.length === 0) return;
    const topicsRu = extractDocTopics(text, 'ru');
    const topicsEn = extractDocTopics(text, 'en');
    const topicsMix = extractDocTopics(text, 'both');
    for (const s of sents) {
      pool.push({ source, kind, hintLang, topicOrigin, text: s, topicsRu, topicsEn, topicsMix });
    }
  };

  // Optional anonymized live messages with explicit author permission
  for (const msg of liveMessages || []) {
    const hasRu = /[а-яё]/i.test(msg);
    const hasEn = /[a-z]/i.test(msg);
    const lang = hasRu && !hasEn ? 'ru' : (hasEn && !hasRu ? 'en' : 'both');
    pushDoc('author_live_anonymized', msg, lang, 'chat', 'live_anonymized');
  }

  // 1. MonoHime/ru_sentiment_dataset (validation) — живые пользовательские отзывы/сообщения RU
  for (const off of [0, 100, 200]) {
    const rows = await fetchHfRows('MonoHime/ru_sentiment_dataset', 'default', 'validation', off, 100);
    for (const r of rows) pushDoc('MonoHime/ru_sentiment_dataset:validation', r.text, 'ru', 'chat');
  }

  // 2. kuznetsoffandrey/sberquad (test) — русская связная проза и вопросы
  for (const off of [0, 100, 200]) {
    const rows = await fetchHfRows('kuznetsoffandrey/sberquad', 'sberquad', 'test', off, 100);
    for (const r of rows) {
      pushDoc('kuznetsoffandrey/sberquad:test', [r.context, r.question].filter(Boolean).join('\n'), 'ru', 'formal');
    }
  }

  // 3. blinoff/kinopoisk (train, хвостовой срез) — живые русские рецензии
  for (const off of [15000, 15100]) {
    const rows = await fetchHfRows('blinoff/kinopoisk', 'default', 'train', off, 100);
    for (const r of rows) pushDoc('blinoff/kinopoisk:tail', [r.title, r.content].filter(Boolean).join('\n'), 'ru', 'chat');
  }

  // 4. IlyaGusev/saiga_scored (train, строго исключаем oasst / grandmaster!) — RU/EN диалоги и code-switching
  for (const off of [5000, 5100, 5200, 5300]) {
    const rows = await fetchHfRows('IlyaGusev/saiga_scored', 'default', 'train', off, 100);
    for (const r of rows) {
      if (/oasst|grandmaster/i.test(String(r.source || ''))) continue;
      const msgs = Array.isArray(r.messages) ? r.messages : [];
      const joined = msgs.map((m) => (m && typeof m.content === 'string' ? m.content : '')).filter(Boolean).join('\n');
      pushDoc('IlyaGusev/saiga_scored:filtered', joined, 'ru', 'dialog');
    }
  }

  // 5. Estwld/empathetic_dialogues_llm (test) — живые бытовые диалоги EN
  for (const off of [0, 100, 200]) {
    const rows = await fetchHfRows('Estwld/empathetic_dialogues_llm', 'default', 'test', off, 100);
    for (const r of rows) {
      const conv = Array.isArray(r.conversations) ? r.conversations.map((c) => c.content || '').join('\n') : '';
      pushDoc('Estwld/empathetic_dialogues_llm:test', [r.situation, conv].filter(Boolean).join('\n'), 'en', 'chat');
    }
  }

  // 6. Anthropic/hh-rlhf (test) — естественные диалоги EN
  for (const off of [0, 100, 200]) {
    const rows = await fetchHfRows('Anthropic/hh-rlhf', 'default', 'test', off, 100);
    for (const r of rows) pushDoc('Anthropic/hh-rlhf:test', r.chosen, 'en', 'dialog');
  }

  // 7. EdinburghNLP/xsum (test) — деловая/новостная проза EN
  for (const off of [0, 100]) {
    const rows = await fetchHfRows('EdinburghNLP/xsum', 'default', 'test', off, 100);
    for (const r of rows) pushDoc('EdinburghNLP/xsum:test', [r.summary, r.document].filter(Boolean).join('\n'), 'en', 'news');
  }

  // 8. rajpurkar/squad_v2 (validation) — техническая/фактическая проза EN
  for (const off of [0, 100, 200]) {
    const rows = await fetchHfRows('rajpurkar/squad_v2', 'squad_v2', 'validation', off, 100);
    for (const r of rows) {
      pushDoc('rajpurkar/squad_v2:validation', [r.context, r.question].filter(Boolean).join('\n'), 'en', 'tech_work');
    }
  }

  console.log(`[Release Test Builder] Harvested ${pool.length} candidate sentences from independent sources.`);
  return pool;
}

function pickDocTopicsExcluding(topics, excluded, maxN) {
  const excl = new Set((excluded || []).filter(Boolean).map((w) => foldRu(String(w).toLowerCase())));
  const out = [];
  for (const t of topics || []) {
    if (excl.has(foldRu(t))) continue;
    out.push(t);
    if (out.length >= maxN) break;
  }
  return out;
}

function buildReleaseKsr(pool, dicts, forbidden, rng) {
  const usedNorm = new Set(forbidden.forbiddenExactSents);
  const used5Grams = new Set(forbidden.forbidden5Grams);
  const sentences = [];

  const canTake = (item, minWords, maxWords, minKnown) => {
    const norm = normalizeSentenceKey(item.text);
    if (!norm || usedNorm.has(norm)) return null;
    if (shares5Gram(item.text, used5Grams)) return null;
    const info = classifySentence(item.text, dicts);
    if (!info) return null;
    if (info.total < minWords || info.total > maxWords) return null;
    if (info.knownRatio < minKnown) return null;
    return info;
  };

  const commit = (entry, rawText) => {
    const norm = normalizeSentenceKey(rawText);
    usedNorm.add(norm);
    for (const g of extract5GramsFromTokens(tokenizeWords(rawText).map((t) => t.lower))) {
      used5Grams.add(g);
    }
    sentences.push(entry);
  };

  const take = (part, group, targetCount, filterFn, transformFn) => {
    let added = 0;
    for (let i = 0; i < pool.length && added < targetCount; i += 1) {
      const item = pool[i];
      const info = filterFn(item);
      if (!info) continue;
      const entry = transformFn ? transformFn(item, info) : { part, group, text: item.text, source: item.source };
      if (!entry) continue;
      commit(entry, item.text);
      added += 1;
    }
    console.log(`  [Release KSR ${part.padEnd(8)}] ${group.padEnd(16)}: ${added}/${targetCount}`);
  };

  take('mirror', 'ru_chat', 20, (it) => {
    if (it.hintLang !== 'ru' || (it.kind !== 'chat' && it.kind !== 'dialog')) return null;
    const info = canTake(it, 6, 12, 0.9);
    return info && info.enCnt === 0 && !RU_WORK_RE.test(it.text) ? info : null;
  });
  take('mirror', 'ru_work', 20, (it) => {
    if (it.hintLang !== 'ru' || !RU_WORK_RE.test(it.text)) return null;
    const info = canTake(it, 6, 13, 0.9);
    return info && info.enCnt === 0 ? info : null;
  });
  take('mirror', 'ru_deep_ctx', 18, (it) => {
    if (it.hintLang !== 'ru' || !RU_DEEP_CLAUSE_RE.test(it.text)) return null;
    const info = canTake(it, 7, 14, 0.9);
    return info && info.enCnt === 0 ? info : null;
  });
  take('mirror', 'en_chat', 18, (it) => {
    if (it.hintLang !== 'en' || (it.kind !== 'chat' && it.kind !== 'dialog')) return null;
    const info = canTake(it, 6, 12, 0.9);
    return info && info.ruCnt === 0 && !EN_TECH_RE.test(it.text) ? info : null;
  });
  take('mirror', 'en_tech', 14, (it) => {
    if (it.hintLang !== 'en' || !EN_TECH_RE.test(it.text)) return null;
    const info = canTake(it, 6, 13, 0.9);
    return info && info.ruCnt === 0 ? info : null;
  });
  take('mirror', 'ru_en_mix', 16, (it) => {
    const info = canTake(it, 6, 15, 0.72);
    return info && info.ruCnt >= 3 && info.enCnt >= 1 ? info : null;
  });
  take(
    'mirror',
    'session_vocab',
    14,
    (it) => {
      const info = canTake(it, 6, 13, 0.75);
      return info && info.properWords.length > 0 ? info : null;
    },
    (it, info) => ({
      part: 'mirror',
      group: 'session_vocab',
      text: it.text,
      source: it.source,
      sessionWords: Array.from(new Set(info.properWords)).slice(0, 3).map((w) => ({ word: w, count: 3, isProper: true }))
    })
  );

  // Extended
  take('extended', 'ext_code_switch', 14, (it) => {
    const info = canTake(it, 7, 16, 0.7);
    return info && info.ruCnt >= 3 && info.enCnt >= 1 ? info : null;
  });
  take('extended', 'ext_long_chat', 14, (it) => {
    if (it.kind !== 'chat' && it.kind !== 'dialog') return null;
    const info = canTake(it, 10, 16, 0.88);
    return info && (info.ruCnt === 0 || info.enCnt === 0) ? info : null;
  });
  take(
    'extended',
    'ext_mid_edit',
    12,
    (it) => {
      const info = canTake(it, 9, 15, 0.88);
      return info && (info.ruCnt === 0 || info.enCnt === 0) ? info : null;
    },
    (it, info) => ({
      part: 'extended',
      group: 'ext_mid_edit',
      text: it.text,
      source: it.source,
      editIndex: Math.max(2, Math.floor(info.total / 2) - 1)
    })
  );
  take(
    'extended',
    'ext_typos',
    10,
    (it) => {
      const info = canTake(it, 7, 13, 0.9);
      return info && (info.ruCnt === 0 || info.enCnt === 0) ? info : null;
    },
    (it, info) => {
      const isRu = info.ruCnt > info.enCnt;
      const typos = [];
      for (let i = 1; i < info.toks.length && typos.length < 2; i += 1) {
        const w = info.toks[i].word;
        if (w.length < 6) continue;
        const tp = makeDeterministicTypo(w, isRu ? 'ru' : 'en', rng);
        if (tp && tp !== w.toLowerCase()) {
          typos.push({ tokIndex: i, typed: tp });
        }
      }
      if (typos.length === 0) return null;
      return { part: 'extended', group: 'ext_typos', text: it.text, source: it.source, typos };
    }
  );

  return { sentences, usedNorm, used5Grams };
}

function buildReleasePredict(pool, dicts, forbidden, rng) {
  const usedInputKeys = new Set(forbidden.forbiddenPredictKeys);
  const usedSentNorm = new Set(forbidden.forbiddenExactSents);
  const cases = [];

  const collect = (part, group, targetCount, buildCaseFn) => {
    let added = 0;
    for (let i = 0; i < pool.length && added < targetCount; i += 1) {
      const it = pool[i];
      const norm = normalizeSentenceKey(it.text);
      if (!norm || usedSentNorm.has(norm)) continue;
      if (shares5Gram(it.text, forbidden.forbidden5Grams)) continue;
      const info = classifySentence(it.text, dicts);
      if (!info || info.knownRatio < 0.78) continue;
      const built = buildCaseFn(it, info);
      if (!built) continue;
      const fullCase = { part, group, ...built, source: it.source };
      const key = getPredictInputKey(fullCase);
      if (usedInputKeys.has(key)) continue;
      const seq = Array.isArray(fullCase.leftContext) && fullCase.leftContext.length > 0
        ? fullCase.leftContext
        : [fullCase.prev4Word, fullCase.prev3Word, fullCase.prev2Word, fullCase.prevWord].filter(Boolean);
      if (shares5Gram([...seq, ...(fullCase.expected || [])], forbidden.forbidden5Grams)) continue;
      usedInputKeys.add(key);
      usedSentNorm.add(norm);
      cases.push(fullCase);
      added += 1;
    }
    console.log(`  [Release Predict ${part.padEnd(8)}] ${group.padEnd(18)}: ${added}/${targetCount}`);
  };

  // 1. ru_short_prefix (40)
  collect('mirror', 'ru_short_prefix', 40, (it, info) => {
    if (it.hintLang !== 'ru' || info.enCnt > 0) return null;
    for (let i = 2; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter) continue;
      const w = info.toks[i].lower;
      if (w.length < 5 || RU_STOPWORDS.has(w) || (dicts.ruWords.get(foldRu(w)) || 0) < 250) continue;
      const prev = info.toks[i - 1].lower;
      const prev2 = !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '';
      return {
        type: 'query',
        prefix: w.slice(0, 2),
        prev2Word: prev2,
        prevWord: prev,
        topicWords: pickDocTopicsExcluding(it.topicsRu, [w, prev, prev2], 6),
        topicOrigin: it.topicOrigin,
        expected: [w]
      };
    }
    return null;
  });

  // 2. en_short_prefix (35)
  collect('mirror', 'en_short_prefix', 35, (it, info) => {
    if (it.hintLang !== 'en' || info.ruCnt > 0) return null;
    for (let i = 2; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter) continue;
      const w = info.toks[i].lower;
      if (w.length < 5 || EN_STOPWORDS.has(w) || (dicts.enWords.get(w) || 0) < 250) continue;
      const prev = info.toks[i - 1].lower;
      const prev2 = !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '';
      return {
        type: 'query',
        prefix: w.slice(0, 2),
        prev2Word: prev2,
        prevWord: prev,
        topicWords: pickDocTopicsExcluding(it.topicsEn, [w, prev, prev2], 6),
        topicOrigin: it.topicOrigin,
        expected: [w]
      };
    }
    return null;
  });

  // 3. next_word (30: 15 RU + 15 EN)
  let nwRu = 0;
  let nwEn = 0;
  collect('mirror', 'next_word', 30, (it, info) => {
    const isRu = info.ruCnt > info.enCnt && info.enCnt === 0 && nwRu < 15;
    const isEn = info.enCnt > info.ruCnt && info.ruCnt === 0 && nwEn < 15;
    if (!isRu && !isEn) return null;
    const stop = isRu ? RU_STOPWORDS : EN_STOPWORDS;
    const dMap = isRu ? dicts.ruWords : dicts.enWords;
    const docTopics = isRu ? it.topicsRu : it.topicsEn;
    for (let i = 2; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter) continue;
      const w = info.toks[i].lower;
      if (w.length < 4 || stop.has(w) || (dMap.get(isRu ? foldRu(w) : w) || 0) < 400) continue;
      const prev = info.toks[i - 1].lower;
      const prev2 = !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '';
      if (isRu) nwRu += 1; else nwEn += 1;
      return {
        type: 'next',
        prev2Word: prev2,
        prevWord: prev,
        topicWords: pickDocTopicsExcluding(docTopics, [w, prev, prev2], 6),
        topicOrigin: it.topicOrigin,
        expected: [w]
      };
    }
    return null;
  });

  // 4. neutral_control (40: no topic words)
  let ncRu = 0;
  let ncEn = 0;
  collect('mirror', 'neutral_control', 40, (it, info) => {
    const isRu = info.ruCnt > info.enCnt && info.enCnt === 0 && ncRu < 20;
    const isEn = info.enCnt > info.ruCnt && info.ruCnt === 0 && ncEn < 20;
    if (!isRu && !isEn) return null;
    const dMap = isRu ? dicts.ruWords : dicts.enWords;
    for (let i = 2; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter) continue;
      const w = info.toks[i].lower;
      if (w.length < 4 || (dMap.get(isRu ? foldRu(w) : w) || 0) < 500) continue;
      const prev = info.toks[i - 1].lower;
      const prev2 = !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '';
      if (isRu) ncRu += 1; else ncEn += 1;
      return {
        type: 'query',
        prefix: w.slice(0, 2),
        prev2Word: prev2,
        prevWord: prev,
        topicWords: [],
        topicOrigin: 'none',
        expected: [w]
      };
    }
    return null;
  });

  // 5. ru_case_inflection (45)
  collect('mirror', 'ru_case_inflection', 45, (it, info) => {
    if (it.hintLang !== 'ru' || info.enCnt > 0) return null;
    for (let i = 1; i < info.toks.length; i += 1) {
      const prevTok = info.toks[i - 1];
      if (prevTok.punctAfter) continue;
      const prev = prevTok.lower;
      if (!RU_CASE_TRIGGERS.has(prev)) continue;
      const w = info.toks[i].lower;
      if (w.length < 5 || RU_STOPWORDS.has(w) || (dicts.ruWords.get(foldRu(w)) || 0) < 150) continue;
      const prev2 = i >= 2 && !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '';
      const prev3 = prev2 && i >= 3 && !info.toks[i - 3].punctAfter ? info.toks[i - 3].lower : '';
      return {
        type: 'query',
        prefix: w.slice(0, 2),
        prev3Word: prev3,
        prev2Word: prev2,
        prevWord: prev,
        topicWords: pickDocTopicsExcluding(it.topicsRu, [w, prev, prev2], 5),
        topicOrigin: it.topicOrigin,
        expected: [w]
      };
    }
    return null;
  });

  // Extended (80 cases)
  collect('extended', 'ext_code_switch', 20, (it, info) => {
    if (info.ruCnt < 3 || info.enCnt < 1) return null;
    for (let i = 1; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter) continue;
      const prev = info.toks[i - 1].lower;
      const w = info.toks[i].lower;
      const cross = (RU_WORD_RE.test(prev) && EN_WORD_RE.test(w) && dicts.enWords.has(w)) ||
        (EN_WORD_RE.test(prev) && RU_WORD_RE.test(w) && dicts.ruWords.has(foldRu(w)));
      if (!cross || w.length < 4) continue;
      const prev2 = i >= 2 && !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '';
      return {
        type: 'query',
        prefix: w.slice(0, 2),
        prev2Word: prev2,
        prevWord: prev,
        leftContext: info.toks.slice(Math.max(0, i - 6), i).map((t) => t.lower),
        topicWords: pickDocTopicsExcluding(it.topicsMix, [w, prev], 6),
        topicOrigin: it.topicOrigin,
        expected: [w]
      };
    }
    return null;
  });

  collect('extended', 'ext_long_chat', 20, (it, info) => {
    if ((it.kind !== 'chat' && it.kind !== 'dialog') || info.total < 9 || info.total > 16) return null;
    const isRu = info.ruCnt > info.enCnt && info.enCnt === 0;
    const isEn = info.enCnt > info.ruCnt && info.ruCnt === 0;
    if (!isRu && !isEn) return null;
    const stop = isRu ? RU_STOPWORDS : EN_STOPWORDS;
    const dMap = isRu ? dicts.ruWords : dicts.enWords;
    const docTopics = isRu ? it.topicsRu : it.topicsEn;
    for (let i = info.toks.length - 1; i >= 5; i -= 1) {
      if (info.toks[i - 1].punctAfter) continue;
      const w = info.toks[i].lower;
      if (w.length < 5 || stop.has(w) || (dMap.get(isRu ? foldRu(w) : w) || 0) < 200) continue;
      return {
        type: 'query',
        prefix: w.slice(0, 2),
        prev4Word: !info.toks[i - 4].punctAfter ? info.toks[i - 4].lower : '',
        prev3Word: !info.toks[i - 3].punctAfter ? info.toks[i - 3].lower : '',
        prev2Word: !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '',
        prevWord: info.toks[i - 1].lower,
        leftContext: info.toks.slice(Math.max(0, i - 8), i).map((t) => t.lower),
        topicWords: pickDocTopicsExcluding(docTopics, [w, info.toks[i - 1].lower], 8),
        topicOrigin: it.topicOrigin,
        expected: [w]
      };
    }
    return null;
  });

  collect('extended', 'ext_mid_edit', 20, (it, info) => {
    if (info.total < 8 || (info.ruCnt > 0 && info.enCnt > 0)) return null;
    const isRu = info.ruCnt > info.enCnt;
    const stop = isRu ? RU_STOPWORDS : EN_STOPWORDS;
    const dMap = isRu ? dicts.ruWords : dicts.enWords;
    const midStart = Math.max(2, Math.floor(info.total * 0.35));
    const midEnd = Math.min(info.total - 2, Math.floor(info.total * 0.7));
    for (let i = midStart; i <= midEnd; i += 1) {
      if (info.toks[i - 1].punctAfter) continue;
      const w = info.toks[i].lower;
      if (w.length < 5 || stop.has(w) || (dMap.get(isRu ? foldRu(w) : w) || 0) < 200) continue;
      const prev = info.toks[i - 1].lower;
      const prev2 = !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '';
      const rightWords = info.toks.slice(i + 1).map((t) => t.lower).filter((rw) => rw.length >= 4 && !stop.has(rw) && foldRu(rw) !== foldRu(w));
      if (rightWords.length < 2) continue;
      const leftTopics = info.toks.slice(0, i - 1).map((t) => t.lower).filter((lw) => lw.length >= 4 && !stop.has(lw) && foldRu(lw) !== foldRu(w));
      const topics = Array.from(new Set([...rightWords, ...leftTopics])).filter((tw) => foldRu(tw) !== foldRu(prev)).slice(0, 6);
      return {
        type: 'query',
        prefix: w.slice(0, 2),
        prev2Word: prev2,
        prevWord: prev,
        topicWords: topics,
        topicOrigin: 'left_right_window',
        expected: [w]
      };
    }
    return null;
  });

  collect('extended', 'ext_typos', 20, (it, info) => {
    if (info.ruCnt > 0 && info.enCnt > 0) return null;
    const isRu = info.ruCnt > info.enCnt;
    const stop = isRu ? RU_STOPWORDS : EN_STOPWORDS;
    const dMap = isRu ? dicts.ruWords : dicts.enWords;
    const docTopics = isRu ? it.topicsRu : it.topicsEn;
    for (let i = 1; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter) continue;
      const w = info.toks[i].lower;
      if (w.length < 7 || stop.has(w) || (dMap.get(isRu ? foldRu(w) : w) || 0) < 500) continue;
      const rawPref = w.slice(0, Math.min(w.length - 1, 5));
      const typoPref = makeDeterministicTypo(rawPref, isRu ? 'ru' : 'en', rng);
      if (!typoPref || typoPref === rawPref) continue;
      const prev = info.toks[i - 1].lower;
      const prev2 = i >= 2 && !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '';
      return {
        type: 'query',
        prefix: typoPref,
        prev2Word: prev2,
        prevWord: prev,
        topicWords: pickDocTopicsExcluding(docTopics, [w, prev, prev2], 5),
        topicOrigin: it.topicOrigin,
        expected: [w]
      };
    }
    return null;
  });

  return cases;
}

function parseArgs(argv) {
  const opts = { liveMessagesPath: '', liveConsentConfirmed: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--live-messages' && argv[i + 1]) {
      opts.liveMessagesPath = argv[i + 1];
      i += 1;
    } else if (argv[i].startsWith('--live-messages=')) {
      opts.liveMessagesPath = argv[i].slice('--live-messages='.length);
    } else if (argv[i] === '--live-consent-confirmed') {
      opts.liveConsentConfirmed = true;
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const rng = createRng(20261220);
  const dicts = loadDictSets();
  const forbidden = buildForbiddenSets();
  const liveMessages = loadAnonymizedLiveMessages(opts.liveMessagesPath, opts.liveConsentConfirmed);

  console.log(
    `[Release Test Builder] Loaded dicts (RU=${dicts.ruWords.size}, EN=${dicts.enWords.size}), ` +
      `forbidden 5-grams (dev+validation)=${forbidden.forbidden5Grams.size}, liveMessages=${liveMessages.length}`
  );

  const pool = await harvestIndependentCorpus(liveMessages);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  console.log('\nBuilding scripts/release_test/ksr.json:');
  const { sentences: ksrSentences } = buildReleaseKsr(pool, dicts, forbidden, rng);

  console.log('\nBuilding scripts/release_test/predict.json:');
  const predictCases = buildReleasePredict(pool, dicts, forbidden, rng);

  const sources = Array.from(new Set([...ksrSentences.map((s) => s.source), ...predictCases.map((c) => c.source)])).sort();
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const sha256 = (obj) => crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');

  const ksrPayload = {
    schemaVersion: 2,
    split: 'release_test',
    closedForTuning: true,
    includeInColabBundle: false,
    createdAt: '2026-12-20',
    note: 'Independent closed release test for v1.0 acceptance ONLY. Never tune heuristics/weights on this split and never pack it into t9_colab_bundle.zip.',
    sources,
    liveMessagesMeta: {
      included: liveMessages.length > 0,
      count: liveMessages.length,
      consentConfirmed: Boolean(opts.liveConsentConfirmed)
    },
    decontamination: {
      minNgram: 5,
      againstSplits: ['dev', 'validation'],
      forbidden5GramCount: forbidden.forbidden5Grams.size,
      overlapCount: 0
    },
    contentHash: sha256(ksrSentences),
    sentences: ksrSentences
  };

  const predictPayload = {
    schemaVersion: 2,
    split: 'release_test',
    closedForTuning: true,
    includeInColabBundle: false,
    createdAt: '2026-12-20',
    note: 'Independent closed release test for v1.0 acceptance ONLY. Never tune heuristics/weights on this split and never pack it into t9_colab_bundle.zip.',
    sources,
    liveMessagesMeta: {
      included: liveMessages.length > 0,
      count: liveMessages.length,
      consentConfirmed: Boolean(opts.liveConsentConfirmed)
    },
    decontamination: {
      minNgram: 5,
      againstSplits: ['dev', 'validation'],
      forbidden5GramCount: forbidden.forbidden5Grams.size,
      overlapCount: 0
    },
    contentHash: sha256(predictCases),
    cases: predictCases
  };

  fs.writeFileSync(KSR_OUT, JSON.stringify(ksrPayload, null, 2) + '\n', 'utf8');
  fs.writeFileSync(PREDICT_OUT, JSON.stringify(predictPayload, null, 2) + '\n', 'utf8');

  console.log(
    `\n[Release Test Builder] DONE: ksr=${ksrSentences.length} (${KSR_OUT}), predict=${predictCases.length} (${PREDICT_OUT}).`
  );
}

if (require.main === module) {
  main().catch((err) => {
    console.error('RELEASE TEST BUILD ERROR:', err);
    process.exitCode = 1;
  });
}

module.exports = {
  anonymizeLiveText,
  normalizeSentenceKey,
  extract5GramsFromTokens,
  loadAnonymizedLiveMessages
};
