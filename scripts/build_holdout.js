#!/usr/bin/env node
'use strict';

/**
 * Генератор отложенного (held-out) бенчмарка из внешних открытых валидационных/тестовых сплитов
 * (не использовавшихся при обучении neural_lm.bin.gz и деконтаминированных по >=5-граммам против dev).
 *
 * Источники (только validation / test сплиты):
 *   - OpenAssistant/oasst2 (validation)
 *   - Vikhrmodels/GrandMaster-PRO-MAX (test)
 *   - IlyaGusev/gazeta (test)
 *   - d0rj/samsum-ru (test)
 *   - d0rj/dialogsum-ru (test)
 *   - knkarthick/samsum (test)
 *   - knkarthick/dialogsum (test)
 *   - HuggingFaceH4/ultrachat_200k (test_sft)
 *
 * Никакой генерации фраз моделью и никакого подглядывания в движок T9.
 *
 * Запуск:
 *   node scripts/build_holdout.js
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'scripts', 'holdout');
const KSR_OUT = path.join(OUT_DIR, 'ksr.json');
const PREDICT_OUT = path.join(OUT_DIR, 'predict.json');

const { SENTENCES: DEV_KSR_SENTENCES } = require('./benchmark_ksr');
const { CASES: DEV_PREDICT_CASES } = require('./benchmark_predict');

const RU_WORD_RE = /^[а-яё]+(?:-[а-яё]+)?$/i;
const EN_WORD_RE = /^[a-z]+(?:[-'][a-z]+)?$/i;
const CLEAN_SENT_RE = /^[a-zA-Zа-яА-ЯёЁ\s,.;:!?'-]+$/;
const SPEAKER_PREFIX_RE = /^(?:#Person\d+#|[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё0-9._\s-]{0,24}):\s*/;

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
  'конечно', 'всю', 'между', 'это', 'очень', 'просто', 'нужно', 'буду', 'будем', 'будешь', 'очень'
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

const RU_WORK_RE = /(?:проект|отч[её]т|договор|клиент|встреч|совещан|документ|бюджет|срок|оплат|сч[её]т|менеджер|команд|компан|офис|работ|задач|заказ|сотрудник|письм|подпис|отправ|план|анализ|рынок|данн|сервис|бизнес|контракт|резюме|интервью|зарплат)/i;
const RU_DEEP_CLAUSE_RE = /,\s*(?:который|которая|которое|которые|которого|которой|которых|которым|чтобы|потому|поэтому|хотя|но|когда|если|где|куда)(?![а-яё])/i;
const EN_TECH_RE = /\b(?:server|database|code|software|network|system|error|bug|update|deploy|api|cloud|data|file|files|linux|python|javascript|model|algorithm|memory|query|script|browser|security|backup|config|client|interface|framework|service|application|feature|testing|release|version|project|machine|computer|laptop|program|developer|website|password|account|email|report|contract|invoice|meeting)\b/i;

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
  return w.replace(/ё/g, 'е');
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

function extract5GramsFromTokens(words) {
  const grams = [];
  const norm = words.map((w) => foldRu(String(w || '').toLowerCase())).filter(Boolean);
  for (let i = 0; i + 5 <= norm.length; i += 1) {
    grams.push(norm.slice(i, i + 5).join(' '));
  }
  return grams;
}

function buildDev5GramSet() {
  const set = new Set();
  for (const sc of DEV_KSR_SENTENCES) {
    const toks = tokenizeWords(sc.text).map((t) => t.lower);
    for (const g of extract5GramsFromTokens(toks)) set.add(g);
  }
  for (const tc of DEV_PREDICT_CASES) {
    const seq = [tc.prev4Word, tc.prev3Word, tc.prev2Word, tc.prevWord].filter(Boolean);
    for (const exp of tc.expected || []) {
      const full = [...seq, ...String(exp).split(/\s+/).filter(Boolean)];
      for (const g of extract5GramsFromTokens(full)) set.add(g);
    }
  }
  return set;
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

function loadBigramSet() {
  const set = new Set();
  const bi = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'bigrams.json'), 'utf8'));
  for (const [k, vals] of Object.entries(bi)) {
    if (!Array.isArray(vals)) continue;
    for (const v of vals) set.add(`${foldRu(k.toLowerCase())}\t${foldRu(String(v).toLowerCase())}`);
  }
  const tri = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'starter_trigrams.json'), 'utf8'));
  for (const [k, vals] of Object.entries(tri)) {
    const parts = k.split('\t');
    if (parts.length !== 2 || !Array.isArray(vals)) continue;
    for (const v of vals) {
      set.add(`${foldRu(parts[0].toLowerCase())}\t${foldRu(parts[1].toLowerCase())}\t${foldRu(String(v).toLowerCase())}`);
    }
  }
  return set;
}

async function fetchHfRows(dataset, config, split, offset, length) {
  const url =
    `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(dataset)}` +
    `&config=${encodeURIComponent(config)}&split=${encodeURIComponent(split)}` +
    `&offset=${offset}&length=${length}`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await new Promise((r) => setTimeout(r, 350));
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
  let properWords = [];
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
  const knownRatio = knownCnt / total;
  return { toks, ruCnt, enCnt, total, knownRatio, properWords };
}

function makeDeterministicTypo(word, lang, rng) {
  const lw = word.toLowerCase();
  if (lw.length < 5) return null;
  const neighbors = lang === 'ru' ? RU_KEY_NEIGHBORS : EN_KEY_NEIGHBORS;
  // Choose between transposition (45%) and adjacent-key substitution (55%) inside positions [1 .. min(len-2, 4)]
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
  if (lw[pos] !== lw[pos + 1]) {
    return lw.slice(0, pos) + lw[pos + 1] + lw[pos] + lw.slice(pos + 2);
  }
  return null;
}

async function harvestExternalCorpus() {
  console.log('[Holdout Builder] Fetching held-out test/validation slices from HuggingFace...');
  const pool = [];
  const pushDoc = (source, text, hintLang, kind) => {
    if (!text || typeof text !== 'string') return;
    const sents = splitToSentences(text);
    if (sents.length === 0) return;
    const topicsRu = extractDocTopics(text, 'ru');
    const topicsEn = extractDocTopics(text, 'en');
    const topicsMix = extractDocTopics(text, 'both');
    for (const s of sents) {
      pool.push({ source, kind, hintLang, text: s, docText: text, topicsRu, topicsEn, topicsMix });
    }
  };

  // 1. d0rj/samsum-ru (test) - Russian everyday chat
  for (const off of [0, 100]) {
    const rows = await fetchHfRows('d0rj/samsum-ru', 'default', 'test', off, 100);
    for (const r of rows) pushDoc('d0rj/samsum-ru:test', r.dialogue, 'ru', 'chat');
  }

  // 2. d0rj/dialogsum-ru (test) - Russian everyday & work dialogues
  for (const off of [0, 100]) {
    const rows = await fetchHfRows('d0rj/dialogsum-ru', 'default', 'test', off, 100);
    for (const r of rows) pushDoc('d0rj/dialogsum-ru:test', r.dialogue, 'ru', 'dialog');
  }

  // 3. knkarthick/samsum (test) - English everyday chat
  for (const off of [0, 100]) {
    const rows = await fetchHfRows('knkarthick/samsum', 'default', 'test', off, 100);
    for (const r of rows) pushDoc('knkarthick/samsum:test', r.dialogue, 'en', 'chat');
  }

  // 4. knkarthick/dialogsum (test) - English everyday & work dialogues
  for (const off of [0, 100]) {
    const rows = await fetchHfRows('knkarthick/dialogsum', 'default', 'test', off, 100);
    for (const r of rows) pushDoc('knkarthick/dialogsum:test', r.dialogue, 'en', 'dialog');
  }

  // 5. OpenAssistant/oasst2 (validation) - real human RU/EN prompts, tech, code-switching
  for (const off of [0, 100, 200, 300, 400]) {
    const rows = await fetchHfRows('OpenAssistant/oasst2', 'default', 'validation', off, 100);
    for (const r of rows) {
      if (r.deleted) continue;
      if (r.lang === 'ru' || r.lang === 'en') {
        pushDoc('OpenAssistant/oasst2:validation', r.text, r.lang, 'oasst');
      }
    }
  }

  // 6. Vikhrmodels/GrandMaster-PRO-MAX (test) - native Russian work/IT/general Q&A
  for (const off of [0, 100, 200]) {
    const rows = await fetchHfRows('Vikhrmodels/GrandMaster-PRO-MAX', 'default', 'test', off, 100);
    for (const r of rows) {
      if (r.prompt_lang !== 'ru' && r.answer_lang !== 'ru') continue;
      const conv = Array.isArray(r.conversation) ? r.conversation : [];
      const joined = conv.map((t) => (t && typeof t.content === 'string' ? t.content : '')).filter(Boolean).join('\n');
      pushDoc('Vikhrmodels/GrandMaster-PRO-MAX:test', joined, 'ru', 'tech_work');
    }
  }

  // 7. HuggingFaceH4/ultrachat_200k (test_sft) - English tech/work discussions
  for (const off of [0, 100]) {
    const rows = await fetchHfRows('HuggingFaceH4/ultrachat_200k', 'default', 'test_sft', off, 100);
    for (const r of rows) {
      const msgs = Array.isArray(r.messages) ? r.messages : [];
      const joined = msgs.map((m) => (m && typeof m.content === 'string' ? m.content : '')).filter(Boolean).join('\n');
      pushDoc('HuggingFaceH4/ultrachat_200k:test_sft', joined, 'en', 'tech_work');
    }
  }

  // 8. IlyaGusev/gazeta (test) - native Russian clauses & formal/work morphology
  for (const off of [0, 100]) {
    const rows = await fetchHfRows('IlyaGusev/gazeta', 'default', 'test', off, 100);
    for (const r of rows) {
      const joined = [r.title, r.summary, r.text].filter(Boolean).join('\n');
      pushDoc('IlyaGusev/gazeta:test', joined, 'ru', 'news');
    }
  }

  console.log(`[Holdout Builder] Harvested ${pool.length} candidate sentences across 8 held-out splits.`);
  return pool;
}

function buildKsrHoldout(pool, dicts, dev5Grams, rng) {
  const usedTexts = new Set();
  const sentences = [];

  const canTake = (item, minWords, maxWords, minKnown) => {
    const key = item.text.toLowerCase();
    if (usedTexts.has(key)) return null;
    if (shares5Gram(item.text, dev5Grams)) return null;
    const info = classifySentence(item.text, dicts);
    if (!info) return null;
    if (info.total < minWords || info.total > maxWords) return null;
    if (info.knownRatio < minKnown) return null;
    return info;
  };

  const take = (part, group, targetCount, filterFn, transformFn) => {
    let added = 0;
    for (let i = 0; i < pool.length && added < targetCount; i += 1) {
      const item = pool[i];
      const info = filterFn(item);
      if (!info) continue;
      const entry = transformFn ? transformFn(item, info) : { part, group, text: item.text, source: item.source };
      if (!entry) continue;
      usedTexts.add(item.text.toLowerCase());
      sentences.push(entry);
      added += 1;
    }
    console.log(`  [KSR ${part.padEnd(8)}] ${group.padEnd(16)}: ${added}/${targetCount}`);
  };

  // === MIRROR PART (120 sentences, matching dev's 7 groups & proportions) ===
  take('mirror', 'ru_chat', 20, (it) => {
    if (it.hintLang !== 'ru' || (it.kind !== 'chat' && it.kind !== 'dialog')) return null;
    const info = canTake(it, 6, 11, 0.9);
    if (!info || info.enCnt > 0 || RU_WORK_RE.test(it.text)) return null;
    return info;
  });

  take('mirror', 'ru_work', 20, (it) => {
    if (it.hintLang !== 'ru') return null;
    if (!RU_WORK_RE.test(it.text)) return null;
    const info = canTake(it, 6, 12, 0.9);
    if (!info || info.enCnt > 0) return null;
    return info;
  });

  take('mirror', 'ru_deep_ctx', 18, (it) => {
    if (it.hintLang !== 'ru') return null;
    if (!RU_DEEP_CLAUSE_RE.test(it.text)) return null;
    const info = canTake(it, 7, 13, 0.9);
    if (!info || info.enCnt > 0) return null;
    return info;
  });

  take('mirror', 'en_chat', 18, (it) => {
    if (it.hintLang !== 'en' || (it.kind !== 'chat' && it.kind !== 'dialog')) return null;
    const info = canTake(it, 6, 11, 0.9);
    if (!info || info.ruCnt > 0 || EN_TECH_RE.test(it.text)) return null;
    return info;
  });

  take('mirror', 'en_tech', 14, (it) => {
    if (it.hintLang !== 'en') return null;
    if (!EN_TECH_RE.test(it.text)) return null;
    const info = canTake(it, 6, 12, 0.9);
    if (!info || info.ruCnt > 0) return null;
    return info;
  });

  take('mirror', 'ru_en_mix', 16, (it) => {
    const info = canTake(it, 6, 14, 0.75);
    if (!info || info.ruCnt < 3 || info.enCnt < 1) return null;
    return info;
  });

  take(
    'mirror',
    'session_vocab',
    14,
    (it) => {
      const info = canTake(it, 6, 12, 0.75);
      if (!info || info.properWords.length === 0) return null;
      return info;
    },
    (it, info) => {
      const uniq = Array.from(new Set(info.properWords)).slice(0, 3);
      return {
        part: 'mirror',
        group: 'session_vocab',
        text: it.text,
        source: it.source,
        sessionWords: uniq.map((w) => ({ word: w, count: 3, isProper: true }))
      };
    }
  );

  // === EXTENDED PART (50 sentences: code-switching, long chats 8-15w, mid-edit, typos) ===
  take('extended', 'ext_code_switch', 14, (it) => {
    const info = canTake(it, 7, 16, 0.7);
    if (!info || info.ruCnt < 3 || info.enCnt < 2) return null;
    return info;
  });

  take('extended', 'ext_long_chat', 14, (it) => {
    if (it.kind !== 'chat' && it.kind !== 'dialog') return null;
    const info = canTake(it, 10, 15, 0.9);
    if (!info) return null;
    if (info.ruCnt > 0 && info.enCnt > 0) return null;
    return info;
  });

  take(
    'extended',
    'ext_mid_edit',
    12,
    (it) => {
      const info = canTake(it, 8, 14, 0.9);
      if (!info || (info.ruCnt > 0 && info.enCnt > 0)) return null;
      return info;
    },
    (it, info) => {
      const editIndex = Math.max(2, Math.floor(info.total / 2) - 1);
      return {
        part: 'extended',
        group: 'ext_mid_edit',
        text: it.text,
        source: it.source,
        editIndex
      };
    }
  );

  take(
    'extended',
    'ext_typos',
    10,
    (it) => {
      const info = canTake(it, 7, 13, 0.92);
      if (!info || (info.ruCnt > 0 && info.enCnt > 0)) return null;
      const longIdxs = [];
      for (let i = 1; i < info.toks.length; i += 1) {
        if (info.toks[i].lower.length >= 6) longIdxs.push(i);
      }
      if (longIdxs.length < 2) return null;
      return { ...info, longIdxs };
    },
    (it, info) => {
      const lang = info.ruCnt > info.enCnt ? 'ru' : 'en';
      const typos = [];
      for (const idx of info.longIdxs.slice(0, 2)) {
        const t = makeDeterministicTypo(info.toks[idx].lower, lang, rng);
        if (t && t !== info.toks[idx].lower) typos.push({ tokIndex: idx, typed: t });
      }
      if (typos.length === 0) return null;
      return {
        part: 'extended',
        group: 'ext_typos',
        text: it.text,
        source: it.source,
        typos
      };
    }
  );

  return sentences;
}

function buildPredictHoldout(pool, dicts, knownBigrams, dev5Grams, rng) {
  const cases = [];
  const usedKeys = new Set();

  const pickDocTopicsExcluding = (topics, excludeWords, maxCount) => {
    const excl = new Set(excludeWords.map((w) => foldRu(String(w || '').toLowerCase())));
    const out = [];
    for (let i = 0; i < topics.length && out.length < maxCount; i += 1) {
      const tw = topics[i];
      if (!excl.has(foldRu(tw))) out.push(tw);
    }
    return out;
  };

  const tryPushCase = (c, dedupKey) => {
    if (usedKeys.has(dedupKey)) return false;
    const seq = [c.prev4Word, c.prev3Word, c.prev2Word, c.prevWord, ...(c.expected || [])].filter(Boolean);
    if (shares5Gram(seq, dev5Grams)) return false;
    usedKeys.add(dedupKey);
    cases.push(c);
    return true;
  };

  // Helper to collect up to targetCount cases with a predicate
  const collect = (part, group, targetCount, builder) => {
    let added = 0;
    for (let i = 0; i < pool.length && added < targetCount; i += 1) {
      const item = pool[i];
      if (shares5Gram(item.text, dev5Grams)) continue;
      const info = classifySentence(item.text, dicts);
      if (!info || info.knownRatio < 0.85) continue;
      const built = builder(item, info);
      if (!built) continue;
      if (tryPushCase({ part, group, ...built, source: item.source }, `${group}|${built.type}|${built.prev2Word || ''}|${built.prevWord || ''}|${built.prefix || ''}|${(built.expected || []).join(',')}`)) {
        added += 1;
      }
    }
    console.log(`  [Predict ${part.padEnd(8)}] ${group.padEnd(18)}: ${added}/${targetCount}`);
  };

  // === MIRROR PART (260 cases, same 6 groups & proportions as dev) ===
  // 1. ru_short_prefix (55)
  collect('mirror', 'ru_short_prefix', 55, (it, info) => {
    if (it.hintLang !== 'ru' || info.enCnt > 0 || it.topicsRu.length < 4) return null;
    for (let i = 2; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter || info.toks[i - 2].punctAfter) continue;
      const w = info.toks[i].lower;
      if (w.length < 5 || RU_STOPWORDS.has(w) || !dicts.ruWords.has(foldRu(w))) continue;
      const freq = dicts.ruWords.get(foldRu(w)) || 0;
      if (freq < 200) continue;
      const prev = info.toks[i - 1].lower;
      const prev2 = info.toks[i - 2].lower;
      const topics = pickDocTopicsExcluding(it.topicsRu, [w, prev, prev2], 6);
      if (topics.length < 4) continue;
      return { type: 'query', prefix: w.slice(0, 2), prev2Word: prev2, prevWord: prev, topicWords: topics, expected: [w] };
    }
    return null;
  });

  // 2. en_short_prefix (45)
  collect('mirror', 'en_short_prefix', 45, (it, info) => {
    if (it.hintLang !== 'en' || info.ruCnt > 0 || it.topicsEn.length < 4) return null;
    for (let i = 2; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter || info.toks[i - 2].punctAfter) continue;
      const w = info.toks[i].lower;
      if (w.length < 5 || EN_STOPWORDS.has(w) || !dicts.enWords.has(w)) continue;
      const freq = dicts.enWords.get(w) || 0;
      if (freq < 200) continue;
      const prev = info.toks[i - 1].lower;
      const prev2 = info.toks[i - 2].lower;
      const topics = pickDocTopicsExcluding(it.topicsEn, [w, prev, prev2], 6);
      if (topics.length < 4) continue;
      return { type: 'query', prefix: w.slice(0, 2), prev2Word: prev2, prevWord: prev, topicWords: topics, expected: [w] };
    }
    return null;
  });

  // 3. next_word (26: 13 RU + 13 EN)
  let nwRu = 0;
  let nwEn = 0;
  collect('mirror', 'next_word', 26, (it, info) => {
    const isRu = it.hintLang === 'ru' && info.enCnt === 0;
    const isEn = it.hintLang === 'en' && info.ruCnt === 0;
    if (isRu && nwRu >= 13) return null;
    if (isEn && nwEn >= 13) return null;
    if (!isRu && !isEn) return null;
    const stop = isRu ? RU_STOPWORDS : EN_STOPWORDS;
    const dMap = isRu ? dicts.ruWords : dicts.enWords;
    const docTopics = isRu ? it.topicsRu : it.topicsEn;
    if (docTopics.length < 4) return null;
    for (let i = 2; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter || info.toks[i - 2].punctAfter) continue;
      const w = info.toks[i].lower;
      if (w.length < 3 || (w.length >= 4 && stop.has(w))) continue;
      const f = dMap.get(isRu ? foldRu(w) : w) || 0;
      if (f < 400) continue;
      const prev = info.toks[i - 1].lower;
      const prev2 = info.toks[i - 2].lower;
      const topics = pickDocTopicsExcluding(docTopics, [w, prev, prev2], 6);
      if (topics.length < 3) continue;
      if (isRu) nwRu += 1;
      else nwEn += 1;
      return { type: 'next', prev2Word: prev2, prevWord: prev, topicWords: topics, expected: [w] };
    }
    return null;
  });

  // 4. phrase_completion (24: attested real multi-word collocations / idiomatic completions from held-out texts)
  collect('mirror', 'phrase_completion', 24, (it, info) => {
    const isRu = it.hintLang === 'ru' && info.enCnt === 0;
    const isEn = it.hintLang === 'en' && info.ruCnt === 0;
    if (!isRu && !isEn) return null;
    const docTopics = isRu ? it.topicsRu : it.topicsEn;
    for (let i = 1; i < info.toks.length - 1; i += 1) {
      if (info.toks[i - 1].punctAfter || info.toks[i].punctAfter) continue;
      const prev = info.toks[i - 1].lower;
      const w1 = info.toks[i].lower;
      const w2 = info.toks[i + 1].lower;
      if (w1.length < 3 || w2.length < 2) continue;
      const triKey = `${foldRu(prev)}\t${foldRu(w1)}\t${foldRu(w2)}`;
      const biKey = `${foldRu(prev)}\t${foldRu(w1)}`;
      const biKey2 = `${foldRu(w1)}\t${foldRu(w2)}`;
      if (knownBigrams.has(triKey) || (knownBigrams.has(biKey) && knownBigrams.has(biKey2))) {
        const topics = pickDocTopicsExcluding(docTopics, [w1, w2, prev], 5);
        return {
          type: 'query',
          prefix: w1.slice(0, 2),
          prev2Word: i >= 2 && !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '',
          prevWord: prev,
          topicWords: topics,
          expected: [`${w1} ${w2}`, w1]
        };
      }
    }
    return null;
  });

  // 5. neutral_control (52: 18 RU query, 18 EN query, 16 RU/EN next from everyday chats)
  let ncRuQ = 0, ncEnQ = 0, ncRuN = 0, ncEnN = 0;
  collect('mirror', 'neutral_control', 52, (it, info) => {
    if (it.kind !== 'chat' && it.kind !== 'dialog') return null;
    const isRu = it.hintLang === 'ru' && info.enCnt === 0;
    const isEn = it.hintLang === 'en' && info.ruCnt === 0;
    if (!isRu && !isEn) return null;
    const dMap = isRu ? dicts.ruWords : dicts.enWords;
    for (let i = 2; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter || info.toks[i - 2].punctAfter) continue;
      const prev2 = info.toks[i - 2].lower;
      const prev = info.toks[i - 1].lower;
      const w = info.toks[i].lower;
      const f = dMap.get(isRu ? foldRu(w) : w) || 0;
      if (f < 2500) continue;
      const biHit = knownBigrams.has(`${foldRu(prev)}\t${foldRu(w)}`);
      const triHit = knownBigrams.has(`${foldRu(prev2)}\t${foldRu(prev)}\t${foldRu(w)}`);
      if (!biHit && !triHit) continue;
      if (isRu && ncRuN < 8 && (triHit || f >= 4000)) {
        ncRuN += 1;
        return { type: 'next', prev2Word: prev2, prevWord: prev, topicWords: [], expected: [w] };
      }
      if (isEn && ncEnN < 8 && (triHit || f >= 4000)) {
        ncEnN += 1;
        return { type: 'next', prev2Word: prev2, prevWord: prev, topicWords: [], expected: [w] };
      }
      if (w.length >= 4 && isRu && ncRuQ < 18) {
        ncRuQ += 1;
        return { type: 'query', prefix: w.slice(0, 2), prev2Word: prev2, prevWord: prev, topicWords: [], expected: [w] };
      }
      if (w.length >= 4 && isEn && ncEnQ < 18) {
        ncEnQ += 1;
        return { type: 'query', prefix: w.slice(0, 2), prev2Word: prev2, prevWord: prev, topicWords: [], expected: [w] };
      }
    }
    return null;
  });

  // 6. ru_case_inflection (58: strict surface inflected Russian word after prep/adj/num/comma-rel)
  let relCount = 0;
  collect('mirror', 'ru_case_inflection', 58, (it, info) => {
    if (it.hintLang !== 'ru' || info.enCnt > 0) return null;
    for (let i = 1; i < info.toks.length; i += 1) {
      const prevTok = info.toks[i - 1];
      const w = info.toks[i].lower;
      if (prevTok.punctAfter === ',' && /^котор(?:ый|ая|ое|ые)$/.test(w) && relCount < 10) {
        relCount += 1;
        return {
          type: 'query',
          prefix: 'кот',
          prev2Word: '',
          prevWord: '',
          prevPunct: ',',
          prevClauseWord: prevTok.lower,
          topicWords: pickDocTopicsExcluding(it.topicsRu, [w], 4),
          expected: [w]
        };
      }
      if (prevTok.punctAfter) continue;
      if (w.length < 5 || RU_STOPWORDS.has(w) || !dicts.ruWords.has(foldRu(w))) continue;
      if ((dicts.ruWords.get(foldRu(w)) || 0) < 150) continue;
      const prev = prevTok.lower;
      if (!RU_CASE_TRIGGERS.has(prev)) continue;
      const prev2 = i >= 2 && !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '';
      const prev3 = prev2 && i >= 3 && !info.toks[i - 3].punctAfter ? info.toks[i - 3].lower : '';
      return {
        type: 'query',
        prefix: w.slice(0, 2),
        prev3Word: prev3,
        prev2Word: prev2,
        prevWord: prev,
        topicWords: pickDocTopicsExcluding(it.topicsRu, [w, prev, prev2], 5),
        expected: [w]
      };
    }
    return null;
  });

  // === EXTENDED PART (100 cases: code-switching, long chats 8-15w, mid-sentence edit, typos) ===
  // 7. ext_code_switch (25)
  collect('extended', 'ext_code_switch', 25, (it, info) => {
    if (info.ruCnt < 3 || info.enCnt < 1) return null;
    for (let i = 1; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter) continue;
      const prev = info.toks[i - 1].lower;
      const w = info.toks[i].lower;
      const prevIsRu = RU_WORD_RE.test(prev);
      const curIsEn = EN_WORD_RE.test(w);
      const prevIsEn = EN_WORD_RE.test(prev);
      const curIsRu = RU_WORD_RE.test(w);
      if (!((prevIsRu && curIsEn && dicts.enWords.has(w)) || (prevIsEn && curIsRu && dicts.ruWords.has(foldRu(w))))) continue;
      if (w.length < 4) continue;
      const prev2 = i >= 2 && !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '';
      return {
        type: 'query',
        prefix: w.slice(0, 2),
        prev2Word: prev2,
        prevWord: prev,
        leftContext: info.toks.slice(Math.max(0, i - 6), i).map((t) => t.lower),
        topicWords: pickDocTopicsExcluding(it.topicsMix, [w, prev], 6),
        expected: [w]
      };
    }
    return null;
  });

  // 8. ext_long_chat (25)
  collect('extended', 'ext_long_chat', 25, (it, info) => {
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
      const prev = info.toks[i - 1].lower;
      const prev2 = !info.toks[i - 2].punctAfter ? info.toks[i - 2].lower : '';
      const prev3 = prev2 && !info.toks[i - 3].punctAfter ? info.toks[i - 3].lower : '';
      const prev4 = prev3 && !info.toks[i - 4].punctAfter ? info.toks[i - 4].lower : '';
      return {
        type: 'query',
        prefix: w.slice(0, 2),
        prev4Word: prev4,
        prev3Word: prev3,
        prev2Word: prev2,
        prevWord: prev,
        leftContext: info.toks.slice(Math.max(0, i - 8), i).map((t) => t.lower),
        topicWords: pickDocTopicsExcluding(docTopics, [w, prev, prev2], 8),
        expected: [w]
      };
    }
    return null;
  });

  // 9. ext_mid_edit (25: target in middle of sentence, topicWords include surrounding right-side context)
  collect('extended', 'ext_mid_edit', 25, (it, info) => {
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
      const rightWords = info.toks
        .slice(i + 1)
        .map((t) => t.lower)
        .filter((rw) => rw.length >= 4 && !stop.has(rw) && foldRu(rw) !== foldRu(w));
      if (rightWords.length < 2) continue;
      const leftTopics = info.toks
        .slice(0, i - 1)
        .map((t) => t.lower)
        .filter((lw) => lw.length >= 4 && !stop.has(lw) && foldRu(lw) !== foldRu(w));
      const topics = Array.from(new Set([...rightWords, ...leftTopics, ...(isRu ? it.topicsRu : it.topicsEn)]))
        .filter((tw) => foldRu(tw) !== foldRu(w) && foldRu(tw) !== foldRu(prev))
        .slice(0, 6);
      return {
        type: 'query',
        prefix: w.slice(0, 2),
        prev2Word: prev2,
        prevWord: prev,
        topicWords: topics,
        expected: [w]
      };
    }
    return null;
  });

  // 10. ext_typos (25: 5-char prefix with 1-edit typo expecting true word via fuzzy prefix)
  collect('extended', 'ext_typos', 25, (it, info) => {
    if (info.ruCnt > 0 && info.enCnt > 0) return null;
    const isRu = info.ruCnt > info.enCnt;
    const stop = isRu ? RU_STOPWORDS : EN_STOPWORDS;
    const dMap = isRu ? dicts.ruWords : dicts.enWords;
    const docTopics = isRu ? it.topicsRu : it.topicsEn;
    for (let i = 1; i < info.toks.length; i += 1) {
      if (info.toks[i - 1].punctAfter) continue;
      const w = info.toks[i].lower;
      if (w.length < 7 || stop.has(w) || (dMap.get(isRu ? foldRu(w) : w) || 0) < 500) continue;
      const prefLen = Math.min(w.length - 1, 5);
      const rawPref = w.slice(0, prefLen);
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
        expected: [w]
      };
    }
    return null;
  });

  return cases;
}

async function main() {
  const rng = createRng(20261219);
  const dicts = loadDictSets();
  const knownBigrams = loadBigramSet();
  const dev5Grams = buildDev5GramSet();
  console.log(`[Holdout Builder] Loaded dicts (RU=${dicts.ruWords.size}, EN=${dicts.enWords.size}), dev 5-grams=${dev5Grams.size}`);

  const pool = await harvestExternalCorpus();
  // Deterministic shuffle of pool for diverse sampling across all 8 sources
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  console.log('\nBuilding scripts/holdout/ksr.json:');
  const ksrSentences = buildKsrHoldout(pool, dicts, dev5Grams, rng);

  console.log('\nBuilding scripts/holdout/predict.json:');
  const predictCases = buildPredictHoldout(pool, dicts, knownBigrams, dev5Grams, rng);

  // Final decontamination audit
  let ksrOverlap = 0;
  for (const s of ksrSentences) {
    if (shares5Gram(s.text, dev5Grams)) ksrOverlap += 1;
  }
  let predOverlap = 0;
  for (const c of predictCases) {
    const seq = [c.prev4Word, c.prev3Word, c.prev2Word, c.prevWord, ...(c.expected || [])].filter(Boolean);
    if (shares5Gram(seq, dev5Grams)) predOverlap += 1;
  }
  if (ksrOverlap > 0 || predOverlap > 0) {
    throw new Error(`Decontamination failed: ksrOverlap=${ksrOverlap}, predOverlap=${predOverlap}`);
  }

  const sources = Array.from(new Set([...ksrSentences.map((s) => s.source), ...predictCases.map((c) => c.source)])).sort();
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const ksrPayload = {
    schemaVersion: 1,
    split: 'validation',
    createdAt: '2026-12-19',
    note: 'Validation KSR benchmark (former holdout, already observed during Stage 16.5 selection; keep for comparison and rule/weight selection). For release acceptance use scripts/release_test/ksr.json.',
    sources,
    decontamination: { minNgram: 5, dev5GramCount: dev5Grams.size, devOverlapCount: 0 },
    sentences: ksrSentences
  };
  const predictPayload = {
    schemaVersion: 1,
    split: 'validation',
    createdAt: '2026-12-19',
    note: 'Validation Predict benchmark (former holdout, already observed during Stage 16.5 selection; keep for comparison and rule/weight selection). For release acceptance use scripts/release_test/predict.json.',
    sources,
    decontamination: { minNgram: 5, dev5GramCount: dev5Grams.size, devOverlapCount: 0 },
    cases: predictCases
  };

  fs.writeFileSync(KSR_OUT, JSON.stringify(ksrPayload, null, 2) + '\n', 'utf8');
  fs.writeFileSync(PREDICT_OUT, JSON.stringify(predictPayload, null, 2) + '\n', 'utf8');

  console.log(
    `\n[Holdout Builder] DONE: ksr=${ksrSentences.length} sentences (${KSR_OUT}), ` +
      `predict=${predictCases.length} cases (${PREDICT_OUT}), dev 5-gram overlaps=0.`
  );
}

main().catch((err) => {
  console.error('HOLDOUT BUILD ERROR:', err);
  process.exitCode = 1;
});
