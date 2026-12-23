#!/usr/bin/env node
'use strict';

/**
 * Deterministically builds the independent autocorrect quality datasets:
 *   data/research_cases.json  (strict unambiguous + flagged ambiguous cases)
 *   data/holdout_cases.json   (closed 300-case holdout; not used for tuning)
 *
 * Expected answers are derived from linguistic rules / dictionary forms, never
 * from running the engine under test.
 */

const fs = require('fs');
const path = require('path');
const L = require('./dataset_lib');

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const CONTROL = L.collectExistingControlSets();
const LEX = L.loadLexicons();

function stableHash(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function shuffleStable(arr, salt) {
  return arr
    .map((v, i) => ({ v, k: stableHash(String(salt) + '|' + i + '|' + JSON.stringify(v)) }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.v);
}

function lc(s) {
  return String(s || '').trim().toLowerCase();
}

function isBlockedWord(w) {
  const l = lc(w);
  if (!l) return true;
  return CONTROL.tokens.has(l) || CONTROL.tokens.has(L.foldRu(l));
}

function tokensOf(s) {
  return L.wordTokens(s);
}

function targetBlocked(target) {
  const toks = tokensOf(target);
  if (toks.length === 0) return true;
  return toks.some((t) => CONTROL.tokens.has(t) || CONTROL.tokens.has(L.foldRu(t)));
}

function scenarioKey(c) {
  return `${lc(c.word)}|${lc(c.prevWord || '')}|${lc(c.prev2Word || '')}|${c.category}`;
}

// -------------------- Russian keyboard adjacency --------------------
require(path.join(L.ROOT, 'languages.js'));
const REG = globalThis.T9_LANGUAGE_REGISTRY;

function buildAdjacency(langId) {
  const lang = REG.languageMap[langId];
  const pos = lang.keyPositions;
  const letters = Object.keys(pos).filter((ch) => {
    if (langId === 'ru') return /^[а-яё]$/.test(ch) && ch !== 'ё';
    return /^[a-z]$/.test(ch);
  });
  const adj = Object.create(null);
  for (const a of letters) {
    const list = [];
    for (const b of letters) {
      if (a === b) continue;
      const pa = pos[a];
      const pb = pos[b];
      if (!pa || !pb) continue;
      const d = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
      if (d <= 1.15) list.push({ ch: b, d });
    }
    list.sort((x, y) => x.d - y.d || x.ch.localeCompare(y.ch));
    adj[a] = list;
  }
  return adj;
}
const ADJ = { ru: buildAdjacency('ru'), en: buildAdjacency('en') };

// -------------------- Lexicon pools --------------------
const UNSUITABLE_RE = /(?:хуй|пизд|еба|бля|сук[аи]|мраз|говн|дерьм|срач|порн|секс|проститу|изнасил|убий|убива|самоуби|суицид|повес|веша|зареж|насил|террор|нарко|героин|кокаин|мефедрон|экстрем|фашист|нацист|геноцид|педофил|глотк|fuck|shit|bitch|porn|rape|killing|suicide|terror|nazi|heroin|cocaine|slut|whore|testicle|hanged)/i;
const RU_CLEAN = LEX.ruEntries
  .filter((e) => /^[а-яё]+$/.test(e.word) && e.word.length >= 4 && e.word.length <= 16)
  .filter((e) => !isBlockedWord(e.word))
  .filter((e) => !LEX.slangRu.has(e.word))
  .filter((e) => !UNSUITABLE_RE.test(e.word));

const RU_CLEAN_NOYO = RU_CLEAN.filter((e) => e.word.indexOf('ё') === -1);
const EN_CLEAN = LEX.enEntries
  .filter((e) => /^[a-z]+$/.test(e.word) && e.word.length >= 4 && e.word.length <= 16)
  .filter((e) => !isBlockedWord(e.word))
  .filter((e) => !LEX.slangEn.has(e.word))
  .filter((e) => !UNSUITABLE_RE.test(e.word));

function OOV(input) {
  if (!input) return false;
  if (isBlockedWord(input)) return false;
  return !LEX.isKnownAnyLower(input);
}

// -------------------- ambiguity detector for generated typos --------------------
// A generated typo is strict only if its intended dictionary target is the
// plausible dictionary neighbor. If another reasonably frequent valid word is
// also one edit away, the example is ambiguous and is excluded from strict data.
const LETTERS_RU = 'абвгдежзийклмнопрстуфхцчшщъыьэюя';
const LETTERS_EN = 'abcdefghijklmnopqrstuvwxyz';
const NEIGHBOR = (() => {
  function build(lang, entries, minFreq) {
    const dict = new Map();
    for (const e of entries) {
      if (e.freq < minFreq) continue;
      if (lang === 'ru') {
        if (!/^[а-яё]+$/.test(e.word)) continue;
        const w = L.foldRu(e.word);
        if (!dict.has(w) || dict.get(w) < e.freq) dict.set(w, e.freq);
      } else {
        if (!/^[a-z]+$/.test(e.word)) continue;
        if (!dict.has(e.word) || dict.get(e.word) < e.freq) dict.set(e.word, e.freq);
      }
    }
    if (lang === 'ru') {
      for (const w of LEX.knownRu) {
        const n = L.foldRu(w);
        if (/^[а-яё]+$/.test(n) && !dict.has(n)) dict.set(n, 150);
      }
    } else {
      for (const w of LEX.knownEn) {
        if (/^[a-z]+$/.test(w) && !dict.has(w)) dict.set(w, 150);
      }
    }
    const delIndex = new Map();
    for (const [w, f] of dict) {
      if (w.length < 4 || w.length > 18) continue;
      for (let i = 0; i < w.length; i += 1) {
        const key = w.slice(0, i) + w.slice(i + 1);
        let arr = delIndex.get(key);
        if (!arr) {
          arr = [];
          delIndex.set(key, arr);
        }
        arr.push({ word: w, freq: f });
      }
    }
    return { dict, delIndex, letters: lang === 'ru' ? LETTERS_RU : LETTERS_EN, lang };
  }
  return {
    ru: build('ru', LEX.ruEntries, 40),
    en: build('en', LEX.enEntries, 80)
  };
})();

function neighborsAtEdit1(input, lang) {
  const idx = NEIGHBOR[lang];
  const dict = idx.dict;
  const out = new Map();
  let q = lang === 'ru' ? L.foldRu(input) : String(input || '').toLowerCase();
  if (!q) return out;
  const add = (w) => {
    if (!w || w === q) return;
    const f = dict.get(w);
    if (f != null) {
      const prev = out.get(w) || 0;
      if (f > prev) out.set(w, f);
    }
  };
  // candidate longer by one deletion
  const longer = idx.delIndex.get(q);
  if (longer) for (const r of longer) add(r.word);
  // input has insertion -> candidate shorter by one
  for (let i = 0; i < q.length; i += 1) add(q.slice(0, i) + q.slice(i + 1));
  // transposition
  for (let i = 0; i < q.length - 1; i += 1) {
    if (q[i] === q[i + 1]) continue;
    add(q.slice(0, i) + q[i + 1] + q[i] + q.slice(i + 2));
  }
  // substitution
  for (let i = 0; i < q.length; i += 1) {
    const prefix = q.slice(0, i);
    const suffix = q.slice(i + 1);
    for (let j = 0; j < idx.letters.length; j += 1) {
      const ch = idx.letters[j];
      if (ch === q[i]) continue;
      add(prefix + ch + suffix);
    }
  }
  return out;
}

function isAmbiguousTypo(input, target, lang) {
  if (!input || !target) return true;
  const q = lang === 'ru' ? L.foldRu(input) : input.toLowerCase();
  const t = lang === 'ru' ? L.foldRu(target) : target.toLowerCase();
  const idx = NEIGHBOR[lang];
  const neighbors = neighborsAtEdit1(q, lang);
  const targetFreq = idx.dict.get(t) || 0;
  const minAltFreq = Math.max(25, targetFreq * 0.04);
  for (const [w, f] of neighbors) {
    if (w === t) continue;
    if (f >= minAltFreq) return true;
  }
  return false;
}

function freqBand(entries, minFreq, maxFreq, minLen, maxLen, noYo) {
  return entries.filter(
    (e) =>
      e.freq >= minFreq &&
      e.freq <= maxFreq &&
      e.word.length >= minLen &&
      e.word.length <= maxLen &&
      (!noYo || e.word.indexOf('ё') === -1)
  );
}

// -------------------- error generators --------------------
const PHONETIC_RU = [
  ['а', 'о'], ['о', 'а'], ['е', 'и'], ['и', 'е'], ['я', 'е'], ['е', 'я'],
  ['ы', 'и'], ['и', 'ы'], ['д', 'т'], ['т', 'д'], ['з', 'с'], ['с', 'з'],
  ['б', 'п'], ['п', 'б'], ['в', 'ф'], ['ф', 'в'], ['г', 'к'], ['к', 'г'],
  ['ж', 'ш'], ['ш', 'ж']
];
const PHONETIC_EN = [
  ['a', 'e'], ['e', 'a'], ['i', 'e'], ['e', 'i'], ['o', 'u'], ['u', 'o'],
  ['s', 'z'], ['z', 's'], ['c', 'k'], ['k', 'c'], ['f', 'v'], ['v', 'f'],
  ['t', 'd'], ['d', 't'], ['b', 'p'], ['p', 'b']
];

function genPhoneticTypo(entry, langId, seed) {
  const w = entry.word;
  const map = langId === 'ru' ? PHONETIC_RU : PHONETIC_EN;
  const candidates = [];
  for (let i = 0; i < w.length; i += 1) {
    for (const [from, to] of map) {
      if (w[i] !== from) continue;
      const mut = w.slice(0, i) + to + w.slice(i + 1);
      if (mut !== w && OOV(mut)) candidates.push(mut);
    }
  }
  if (!candidates.length) return null;
  return candidates[stableHash(seed + '|' + w) % candidates.length];
}

function genOmission(entry, seed) {
  const w = entry.word;
  const candidates = [];
  for (let i = 1; i < w.length; i += 1) {
    const mut = w.slice(0, i) + w.slice(i + 1);
    if (mut.length >= 3 && mut !== w && OOV(mut)) candidates.push(mut);
  }
  if (!candidates.length) return null;
  return candidates[stableHash(seed + '|om|' + w) % candidates.length];
}

function genTransposition(entry, seed) {
  const w = entry.word;
  const candidates = [];
  for (let i = 0; i < w.length - 1; i += 1) {
    if (w[i] === w[i + 1]) continue;
    const mut = w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2);
    if (mut !== w && OOV(mut)) candidates.push(mut);
  }
  if (!candidates.length) return null;
  return candidates[stableHash(seed + '|tr|' + w) % candidates.length];
}

function genAdjacentKey(entry, langId, seed) {
  const w = entry.word;
  const adj = ADJ[langId];
  const candidates = [];
  for (let i = 0; i < w.length; i += 1) {
    const list = adj[w[i]];
    if (!list) continue;
    for (const nb of list) {
      const mut = w.slice(0, i) + nb.ch + w.slice(i + 1);
      if (mut !== w && OOV(mut)) candidates.push(mut);
    }
  }
  if (!candidates.length) return null;
  return candidates[stableHash(seed + '|adj|' + w) % candidates.length];
}

function genDouble(entry, seed) {
  const w = entry.word;
  const candidates = [];
  for (let i = 0; i < w.length; i += 1) {
    if (i > 0 && w[i] === w[i - 1]) continue;
    const mut = w.slice(0, i) + w[i] + w.slice(i);
    if (mut !== w && OOV(mut)) candidates.push(mut);
  }
  if (!candidates.length) return null;
  return candidates[stableHash(seed + '|dbl|' + w) % candidates.length];
}

function genTriple(entry, seed) {
  const w = entry.word;
  const candidates = [];
  for (let i = 0; i < w.length; i += 1) {
    if (i > 0 && w[i] === w[i - 1]) continue;
    const rep = w[i] + w[i] + w[i];
    const mut = w.slice(0, i) + rep + w.slice(i + 1);
    if (mut !== w && OOV(mut)) candidates.push(mut);
  }
  if (!candidates.length) return null;
  return candidates[stableHash(seed + '|tri|' + w) % candidates.length];
}

function makeCase(category, subcategory, fields) {
  return {
    id: '',
    category,
    subcategory,
    word: fields.word,
    ...(fields.prevWord ? { prevWord: fields.prevWord } : {}),
    ...(fields.prev2Word ? { prev2Word: fields.prev2Word } : {}),
    ...(fields.prev3Word ? { prev3Word: fields.prev3Word } : {}),
    ...(fields.prevPunct ? { prevPunct: fields.prevPunct } : {}),
    ...(fields.isBOS ? { isBOS: true } : {}),
    expectedType: fields.expectedType,
    ...(fields.expectedType === 'correct' ? { expected: fields.expected, expectedScope: fields.expectedScope || 'word' } : {}),
    ...(fields.rationale ? { rationale: fields.rationale } : {}),
    ...(fields.ambiguous ? { ambiguous: true } : {})
  };
}

// -------------------- candidate pool builders --------------------
const pools = Object.create(null);
function pushPool(name, arr) {
  pools[name] = arr;
}

// 1. common_typos positives: curated frequent misspellings + phonetic typo generation
const CURATED_COMMON_TYPOS = [
  ['дествительно', 'действительно'], ['пожалуйсто', 'пожалуйста'],
  ['извеняюсь', 'извиняюсь'], ['извеняю', 'извиняю'],
  ['следущий', 'следующий'], ['будующий', 'будущий'],
  ['учавствовать', 'участвовать'], ['чуствовать', 'чувствовать'],
  ['агенство', 'агентство'], ['компроментировать', 'компрометировать'],
  ['прицендент', 'прецедент'], ['дермантин', 'дерматин'],
  ['подскользнуться', 'поскользнуться'], ['грейпфрукт', 'грейпфрут'],
  ['экскалатор', 'эскалатор'], ['туббуретка', 'табуретка'],
  ['обьявление', 'объявление'], ['одинадцать', 'одиннадцать'],
  ['ровестник', 'ровесник'], ['сверстник', 'сверстник'],
  ['десциплина', 'дисциплина'], ['дисцыплина', 'дисциплина'],
  ['интелект', 'интеллект'], ['интелегент', 'интеллигент'],
  ['калиграфия', 'каллиграфия'], ['асиметрия', 'асимметрия'],
  ['балансировать', 'балансировать'], ['комформизм', 'конформизм'],
  ['константировать', 'констатировать'], ['превилегия', 'привилегия'],
  ['претендент', 'претендент'], ['реабилитировать', 'реабилитировать'],
  ['accomodate', 'accommodate'], ['neccessary', 'necessary'],
  ['succesfull', 'successful'], ['occassion', 'occasion'],
  ['tommorow', 'tomorrow'], ['abitrary', 'arbitrary'],
  ['comitted', 'committed'], ['existance', 'existence'],
  ['indispensible', 'indispensable'], ['perseverence', 'perseverance'],
  ['priviledge', 'privilege'], ['restaraunt', 'restaurant'],
  ['rythm', 'rhythm'], ['sincerly', 'sincerely'],
  ['succumb', 'succumb'], ['unforseen', 'unforeseen']
];

function buildCommonTyposPos() {
  const out = [];
  for (const [bad, good] of CURATED_COMMON_TYPOS) {
    if (bad === good) continue;
    if (isBlockedWord(bad) || targetBlocked(good)) continue;
    if (!OOV(bad)) continue;
    const lang = /[а-яё]/.test(bad) ? 'ru' : 'en';
    if (isAmbiguousTypo(bad, good, lang)) continue;
    out.push(makeCase('common_typos', 'curated_frequent_misspelling', {
      word: bad, expectedType: 'correct', expected: good
    }));
  }
  const ruPool = shuffleStable(freqBand(RU_CLEAN_NOYO, 400, 80000, 5, 13, true), 'ct-ru');
  const enPool = shuffleStable(freqBand(EN_CLEAN, 800, 40000, 5, 12), 'ct-en');
  let ri = 0;
  let ei = 0;
  while (out.length < 160 && (ri < ruPool.length || ei < enPool.length)) {
    let e = null;
    let lang = '';
    if ((ri <= ei && ri < ruPool.length) || ei >= enPool.length) {
      e = ruPool[ri++];
      lang = 'ru';
    } else {
      e = enPool[ei++];
      lang = 'en';
    }
    if (!e) break;
    const mut = genPhoneticTypo(e, lang, 'ct');
    if (!mut || isAmbiguousTypo(mut, e.word, lang)) continue;
    out.push(makeCase('common_typos', 'phonetic_confusion', {
      word: mut, expectedType: 'correct', expected: e.word
    }));
  }
  return out;
}

// 2. missing / transposed letters
function buildMissingTransposedPos() {
  const ruPool = shuffleStable(freqBand(RU_CLEAN_NOYO, 300, 60000, 5, 13, true), 'mt-ru');
  const enPool = shuffleStable(freqBand(EN_CLEAN, 600, 30000, 5, 12), 'mt-en');
  const out = [];
  let ri = 0;
  let ei = 0;
  let step = 0;
  while (out.length < 150 && (ri < ruPool.length || ei < enPool.length)) {
    const useRu = step % 2 === 0;
    step += 1;
    const entry = useRu ? ruPool[ri++] : enPool[ei++];
    if (!entry) continue;
    const lang = useRu ? 'ru' : 'en';
    const useTranspose = out.length % 3 === 2;
    const mut = useTranspose ? genTransposition(entry, 'mt') : genOmission(entry, 'mt');
    if (!mut || isAmbiguousTypo(mut, entry.word, lang)) continue;
    if (out.some((c) => c.word === mut)) continue;
    out.push(makeCase('missing_transposed_letters', useTranspose ? 'adjacent_transposition' : 'missing_letter', {
      word: mut, expectedType: 'correct', expected: entry.word
    }));
  }
  return out;
}

// 3. adjacent keys
function buildAdjacentKeyPos() {
  const ruPool = shuffleStable(freqBand(RU_CLEAN_NOYO, 300, 70000, 5, 12, true), 'ak-ru');
  const enPool = shuffleStable(freqBand(EN_CLEAN, 600, 40000, 5, 12), 'ak-en');
  const out = [];
  let ri = 0;
  let ei = 0;
  let step = 0;
  while (out.length < 150 && (ri < ruPool.length || ei < enPool.length)) {
    const useRu = step % 2 === 0;
    step += 1;
    const e = useRu ? ruPool[ri++] : enPool[ei++];
    if (!e) continue;
    const mut = genAdjacentKey(e, useRu ? 'ru' : 'en', 'ak');
    if (!mut || isAmbiguousTypo(mut, e.word, useRu ? 'ru' : 'en')) continue;
    if (out.some((c) => c.word === mut)) continue;
    out.push(makeCase('adjacent_key_errors', 'neighbor_key_substitution', {
      word: mut, expectedType: 'correct', expected: e.word
    }));
  }
  return out;
}

// 4. doubled letters
function buildDoubledPos() {
  const ruPool = shuffleStable(freqBand(RU_CLEAN_NOYO, 300, 70000, 5, 12, true), 'dl-ru');
  const enPool = shuffleStable(freqBand(EN_CLEAN, 600, 40000, 5, 12), 'dl-en');
  const out = [];
  let ri = 0;
  let ei = 0;
  let step = 0;
  while (out.length < 140 && (ri < ruPool.length || ei < enPool.length)) {
    const useRu = step % 2 === 0;
    step += 1;
    const e = useRu ? ruPool[ri++] : enPool[ei++];
    if (!e) continue;
    const triple = out.length >= 110;
    const mut = triple ? genTriple(e, 'dl') : genDouble(e, 'dl');
    if (!mut || isAmbiguousTypo(mut, e.word, useRu ? 'ru' : 'en')) continue;
    if (out.some((c) => c.word === mut)) continue;
    out.push(makeCase('doubled_letters', triple ? 'stuck_key_triple' : 'extra_doubled_letter', {
      word: mut, expectedType: 'correct', expected: e.word
    }));
  }
  return out;
}

// 5. colloquial positives (typos of conversational words) and negatives (slang that must stay)
const COLLOQUIAL_BASE_RU = [
  'наверное', 'конечно', 'слушай', 'смотри', 'давай', 'понял', 'поняла', 'представляешь',
  'извини', 'здорово', 'отлично', 'нормально', 'сегодня', 'завтра', 'вчера', 'сейчас',
  'потом', 'ладно', 'хорошо', 'спасибо', 'пожалуйста', 'привет', 'пока', 'поговорим',
  'расскажи', 'объясни', 'подожди', 'послушай', 'подумай', 'посмотри', 'попробуй',
  'получается', 'надеюсь', 'кажется', 'наконец', 'вообще', 'короче', 'серьёзно',
  'страшно', 'смешно', 'прикольно', 'классно', 'понятно', 'ясно', 'согласен', 'согласна',
  'напиши', 'позвони', 'приходи', 'уходи', 'останься', 'подожди', 'помоги', 'подскажи',
  'разберусь', 'справлюсь', 'постараюсь', 'собираюсь', 'собираешься', 'договаривались',
  'встретимся', 'увидимся', 'созвонимся', 'спокойной', 'доброе', 'здравствуйте', 'извините',
  'благодарю', 'приветствую', 'счастливо', 'удачи', 'молодец', 'умница', 'красавчик',
  'умоляю', 'честно', 'серьезно', 'правда', 'реально', 'конечно', 'наверное', 'наверно'
].map((w) => w.replace(/ё/g, 'е'));

function buildColloquialPos() {
  const baseEntries = [];
  for (const w of COLLOQUIAL_BASE_RU) {
    if (!LEX.knownRu.has(w) || isBlockedWord(w)) continue;
    baseEntries.push({ word: w });
  }
  const EN_COLLOQUIAL_BASE = [
    'tomorrow', 'today', 'tonight', 'yesterday', 'maybe', 'really', 'honestly', 'actually',
    'basically', 'definitely', 'probably', 'certainly', 'obviously', 'absolutely', 'awesome',
    'amazing', 'wonderful', 'fantastic', 'terrible', 'horrible', 'please', 'thanks', 'thank',
    'sorry', 'hello', 'goodbye', 'morning', 'evening', 'weekend', 'coffee', 'dinner', 'breakfast',
    'lunch', 'movie', 'music', 'travel', 'journey', 'holiday', 'vacation', 'friends', 'family',
    'children', 'parents', 'brother', 'sister', 'happy', 'excited', 'worried', 'tired', 'ready',
    'busy', 'free', 'easy', 'difficult', 'simple', 'quick', 'slow', 'early', 'late', 'soon',
    'already', 'almost', 'enough', 'together', 'somehow', 'anyway', 'whatever', 'whatever',
    'believe', 'remember', 'forget', 'understand', 'realize', 'imagine', 'suppose', 'guess',
    'promise', 'wonder', 'hopefully', 'frankly', 'seriously', 'literally', 'exactly', 'perfectly'
  ];
  const enBase = shuffleStable(
    EN_COLLOQUIAL_BASE.filter((w) => LEX.knownEn.has(w) && !isBlockedWord(w)).map((w) => ({ word: w })),
    'col-en'
  );
  const out = [];
  const seenTargets = new Set();
  let seed = 0;
  for (const e of baseEntries.concat(enBase)) {
    if (out.length >= 55) break;
    if (seenTargets.has(e.word)) continue;
    seenTargets.add(e.word);
    const isRu = /[а-яё]/.test(e.word);
    let mut = genOmission(e, 'col' + seed);
    if (!mut) mut = genTransposition(e, 'col' + seed);
    if (!mut) mut = genAdjacentKey(e, isRu ? 'ru' : 'en', 'col' + seed);
    seed += 1;
    if (!mut) continue;
    if (isAmbiguousTypo(mut, e.word, isRu ? 'ru' : 'en')) continue;
    out.push(makeCase('colloquial_slang', 'conversational_typo', {
      word: mut, expectedType: 'correct', expected: e.word
    }));
  }
  return out;
}

const CURATED_SLANG_NEG = [
  'ваще', 'щас', 'чел', 'челик', 'кринж', 'кринжовый', 'кринжово', 'рофл', 'рофлить',
  'рофлил', 'вайб', 'вайбовый', 'вайбовать', 'имба', 'имбовый', 'база', 'базированный',
  'жиза', 'хайп', 'хайповый', 'пруф', 'пруфы', 'лут', 'лутать', 'нерф', 'нерфить',
  'бафф', 'бафнуть', 'краш', 'крашиха', 'крашнуться', 'изи', 'лол', 'кек', 'кекнуть',
  'омг', 'имхо', 'спс', 'плз', 'пжлст', 'сорян', 'сорри', 'здарова', 'прив', 'пон',
  'лан', 'норм', 'го', 'гоу', 'агонь', 'топчик', 'зашквар', 'зашкварный', 'чилить',
  'чилл', 'чиллить', 'душнила', 'душнить', 'токсик', 'токсичный', 'скрафтить',
  'залутать', 'забанить', 'занерфить', 'апнуть', 'бустануть', 'забустить', 'чекать',
  'зачекать', 'байтить', 'шарящий', 'шарю', 'вписка', 'движуха', 'туса', 'мем',
  'мемчик', 'мемасик', 'мемный', 'скрин', 'видос', 'видосик', 'стрим', 'стримить',
  'стример', 'подкаст', 'донат', 'донатить', 'дроп', 'дропнуть', 'фармить', 'фарм',
  'гриндить', 'гринд', 'сейв', 'сейвиться', 'чекпоинт', 'респавн', 'рандом',
  'рандомный', 'абузить', 'абуз', 'лагать', 'лаги', 'лагает', 'дизлайк', 'лайкнуть',
  'репост', 'репостнуть', 'сторис', 'рилс', 'шортс', 'тред', 'твит', 'твитнуть',
  'постить', 'коммент', 'комментить', 'чекин', 'чекиниться', 'влог', 'влогер',
  'блогер', 'инфлюенсер', 'тиктокер', 'ютубер', 'геймер', 'киберспорт', 'косплей',
  'косплеер', 'мерч', 'скин', 'баттл', 'батл', 'дисс', 'коллаб', 'сэмпл', 'ремикс',
  'кринжевать', 'кринжанул', 'рофлишь', 'рофлили', 'душнит', 'душнилу', 'зачиллить',
  'скуфом', 'альтушку', 'пруфов', 'заскамили', 'пофиксил', 'задеплоили', 'заапрувил',
  'закоммитил', 'ребейзить', 'отревьюил', 'бэкендом', 'понерфили', 'залутал',
  'забанили', 'нафармил', 'скрафтил', 'респавн', 'idk', 'tbh', 'ngl', 'btw', 'nvm',
  'lmao', 'bruh', 'vibing', 'goated', 'lgtm', 'monorepo', 'cringe', 'cringey',
  'ghosting', 'flex', 'flexing', 'stan', 'sus', 'lit', 'cap', 'no cap', 'lowkey',
  'highkey', 'salty', 'toxic', 'clout', 'hype', 'vibe check', 'slay', 'mid', 'rent free'
].filter((w) => !/\s/.test(w));

function buildSlangNeg() {
  const out = [];
  const seen = new Set();
  function add(word, subcat) {
    const w = lc(word);
    if (!w || seen.has(w)) return;
    if (isBlockedWord(w)) return;
    seen.add(w);
    out.push(makeCase('colloquial_slang', subcat, { word: w, expectedType: 'no_change' }));
  }
  for (const w of CURATED_SLANG_NEG) {
    if (out.length >= 125) break;
    if (LEX.knownRu.has(w) || LEX.knownEn.has(w) || LEX.slangRu.has(w) || LEX.slangEn.has(w) || w.length >= 4) {
      add(w, 'slang_protected');
    }
  }
  // Fill from slang_dict with diverse stems if needed
  const extra = shuffleStable(
    [...LEX.slangRu, ...LEX.slangEn].filter((w) => w.length >= 4 && w.length <= 10 && /^[а-яёa-z-]+$/.test(w)),
    'slang-extra'
  );
  const stems = new Set();
  for (const w of extra) {
    if (out.length >= 135) break;
    const stem = w.slice(0, 5);
    if (stems.has(stem)) continue;
    stems.add(stem);
    add(w, 'slang_dictionary_protected');
  }
  return out;
}

// 6. technical vocabulary
const TECH_POS_TERMS = [
  'маршрутизатор', 'виртуализация', 'контейнеризация', 'асинхронность', 'шифрование',
  'балансировщик', 'микропроцессор', 'интерпретатор', 'компилятор', 'тестирование',
  'автоматизация', 'десериализация', 'сериализация', 'кластеризация', 'оркестрация',
  'конфигурирование', 'профилирование', 'трассировка', 'балансировка', 'масштабирование',
  'отказоустойчивость', 'производительность', 'лагентность', 'аутентификация',
  'авторизация', 'валидирование', 'фильтрация', 'сортировка', 'агрегация', 'транзакция',
  'миграция', 'индексация', 'кеширование', 'логирование', 'мониторинг', 'контейнер',
  'микросервис', 'репозиторий', 'зависимость', 'сборщик', 'отладчик', 'профайлер',
  'транспилятор', 'бандлер', 'менеджер', 'планировщик', 'генератор', 'вебхук', 'эндпоинт',
  'middleware', 'serialization', 'deserialization', 'dependency', 'repository', 'controller',
  'idempotency', 'observability', 'throughput', 'latency', 'payload', 'scheduler', 'orchestration',
  'virtualization', 'containerization', 'authentication', 'authorization', 'validation',
  'pagination', 'aggregation', 'transaction', 'migration', 'monitoring', 'profiling',
  'tracing', 'balancing', 'scaling', 'replication', 'sharding', 'partitioning', 'compression',
  'encryption', 'decryption', 'compiler', 'interpreter', 'transpiler', 'debugger', 'profiler',
  'middleware', 'namespace', 'serializer', 'deserializer', 'microservice', 'monorepo',
  'polyrepo', 'workflow', 'pipeline', 'telemetry', 'instrumentation', 'benchmarking'
];

function buildTechPos() {
  const out = [];
  const seenTargets = new Set();
  const entries = shuffleStable(
    TECH_POS_TERMS.filter((w) => !targetBlocked(w) && !isBlockedWord(w)),
    'tech-pos'
  );
  let seed = 0;
  for (const target of entries) {
    if (out.length >= 80) break;
    if (seenTargets.has(target)) continue;
    seenTargets.add(target);
    const isRu = /[а-яё]/.test(target);
    const lang = isRu ? 'ru' : 'en';
    let mut = genOmission({ word: target }, 'tech' + seed) ||
      genTransposition({ word: target }, 'tech' + seed) ||
      genAdjacentKey({ word: target }, lang, 'tech' + seed);
    if (!mut || isAmbiguousTypo(mut, target, lang)) {
      mut = genTransposition({ word: target }, 'techb' + seed) ||
        genDouble({ word: target }, 'techb' + seed);
    }
    seed += 1;
    if (!mut || isAmbiguousTypo(mut, target, lang)) continue;
    if (out.some((c) => c.word === mut)) continue;
    out.push(makeCase('technical_vocabulary', 'technical_term_typo', {
      word: mut, expectedType: 'correct', expected: target
    }));
  }
  return out;
}

const TECH_NEG_TERMS = [
  'брокер', 'шардирование', 'репликация', 'кластеризация', 'оркестрация', 'контейнеризация',
  'виртуализация', 'маршрутизация', 'авторизация', 'аутентификация', 'валидация',
  'сериализация', 'десериализация', 'пагинация', 'фильтрация', 'сортировка', 'агрегация',
  'транзакция', 'миграция', 'индексация', 'кеширование', 'логирование', 'мониторинг',
  'профилирование', 'трассировка', 'балансировка', 'масштабирование', 'отказоустойчивость',
  'производительность', 'латентность', 'пропускная', 'совместимость', 'развёртывание',
  'развертывание', 'конфигурация', 'инфраструктура', 'архитектура', 'микросервис',
  'монолит', 'контейнер', 'оркестратор', 'планировщик', 'балансировщик', 'маршрутизатор',
  'шлюз', 'прокси', 'брокер', 'очередь', 'бэклог', 'спринт', 'стендап', 'ретроспектива',
  'онбординг', 'оффер', 'рекрутер', 'фриланс', 'коучинг', 'буллинг', 'краудсорсинг',
  'краудфандинг', 'дропшиппинг', 'коллаборация', 'комьюнити', 'контент', 'сторителлинг',
  'тайм-менеджмент', 'скриншот', 'виджет', 'дашборд', 'лейаут', 'бэклог', 'хотфикс',
  'билд', 'релиз', 'деплой', 'апдейт', 'апрув', 'ревью', 'кодревью', 'дебаг', 'стейджинг',
  'localstack', 'middleware', 'namespace', 'serializer', 'deserializer', 'dependency',
  'repository', 'controller', 'idempotency', 'observability', 'throughput', 'latency',
  'payload', 'scheduler', 'orchestration', 'virtualization', 'containerization',
  'authentication', 'authorization', 'validation', 'pagination', 'aggregation', 'transaction',
  'migration', 'monitoring', 'profiling', 'tracing', 'balancing', 'scaling', 'replication',
  'sharding', 'partitioning', 'compression', 'encryption', 'decryption', 'compiler',
  'interpreter', 'transpiler', 'debugger', 'profiler', 'monorepo', 'polyrepo', 'workflow',
  'pipeline', 'telemetry', 'instrumentation', 'benchmarking', 'terraform', 'ansible',
  'kubernetes', 'dockerfile', 'docker-compose', 'webpack', 'eslint', 'prettier', 'vitest',
  'playwright', 'cypress', 'storybook', 'graphql', 'prisma', 'sequelize', 'typeorm',
  'mongoose', 'fastapi', 'django', 'flask', 'rails', 'laravel', 'symfony', 'wordpress',
  'drupal', 'magento', 'shopify', 'woocommerce', 'salesforce', 'confluence', 'bitbucket',
  'postgresql', 'mysql', 'sqlite', 'mongodb', 'clickhouse', 'elasticsearch', 'opensearch',
  'grafana', 'prometheus', 'kibana', 'sentry', 'datadog', 'jenkins', 'argocd', 'helm',
  'istio', 'envoy', 'cilium', 'podman', 'containerd', 'nomad', 'consul', 'vault', 'etcd',
  'minio', 'ceph', 'nginx', 'haproxy', 'traefik', 'caddy', 'apache', 'tomcat', 'quarkus',
  'micronaut', 'celery', 'sidekiq', 'resque', 'airflow', 'dagster', 'prefect', 'spark',
  'flink', 'hadoop', 'hive', 'presto', 'trino', 'snowflake', 'bigquery', 'redshift',
  'databricks', 'mlflow', 'kubeflow', 'numpy', 'pandas', 'polars', 'pytorch', 'tensorflow',
  'xgboost', 'lightgbm', 'catboost', 'langchain', 'llamaindex', 'weaviate', 'qdrant',
  'milvus', 'chroma', 'pinecone', 'faiss', 'onnx', 'tensorrt', 'triton', 'vllm', 'ollama',
  'whisper', 'protobuf', 'websocket', 'openapi', 'swagger', 'rabbitmq', 'memcached', 'redis'
];

function buildTechNeg() {
  const out = [];
  const seen = new Set();
  const items = shuffleStable(TECH_NEG_TERMS, 'tech-neg');
  for (const w of items) {
    if (out.length >= 115) break;
    const lw = lc(w);
    if (!lw || seen.has(lw) || isBlockedWord(lw)) continue;
    if (lw.length < 3) continue;
    seen.add(lw);
    out.push(makeCase('technical_vocabulary', /[а-яё]/.test(lw) ? 'technical_term_valid_ru' : 'technical_term_valid_en', {
      word: lw, expectedType: 'no_change'
    }));
  }
  return out;
}

// 7. anglicisms / brands
const LOANWORD_TARGETS = [
  'телеграм', 'ватсап', 'дискорд', 'ютуб', 'тикток', 'инстаграм', 'вконтакте', 'гугл',
  'яндекс', 'озон', 'вайлдберриз', 'авито', 'сбер', 'тинькофф', 'спотифай', 'нетфликс',
  'твич', 'реддит', 'чатгпт', 'нейросеть', 'нейронка', 'промпт', 'подкаст', 'стрим',
  'стримить', 'донат', 'рилс', 'сторис', 'коворкинг', 'краудфандинг', 'инфлюенсер',
  'маркетплейс', 'аутлет', 'чатбот', 'лоукост', 'овербукинг', 'шеринг', 'скриншот',
  'виджет', 'дашборд', 'бэклог', 'стендап', 'онбординг', 'оффер', 'рекрутер', 'фриланс',
  'коучинг', 'буллинг', 'краудсорсинг', 'дропшиппинг', 'коллаборация', 'комьюнити',
  'контент', 'сторителлинг', 'тиктокер', 'блогер', 'стример', 'геймер', 'киберспорт',
  'косплей', 'косплеер', 'мерч', 'скин', 'донат', 'репост', 'лайк', 'коммент', 'чекин'
];

const ANGLICISM_POS_TARGETS = [
  'телеграм', 'телеграма', 'ватсап', 'дискорд', 'ютуб', 'тикток', 'инстаграм', 'вконтакте',
  'гугл', 'гуглить', 'погуглить', 'яндекс', 'озон', 'вайлдберриз', 'авито', 'сбер', 'сбербанк',
  'тинькофф', 'спотифай', 'нетфликс', 'стим', 'твич', 'реддит', 'чатгпт', 'нейросеть',
  'нейронка', 'промпт', 'подкаст', 'стрим', 'стримить', 'донат', 'рилс', 'сторис', 'репост',
  'репостнуть', 'лайк', 'лайкнуть', 'лайкнул', 'скрин', 'скриншот', 'стикер', 'аккаунт',
  'логин', 'никнейм', 'браузер', 'плагин', 'виджет', 'интерфейс', 'дизайн', 'фигма',
  'фронтенд', 'бэкенд', 'фуллстек', 'деплой', 'деплоить', 'задеплоить', 'релиз', 'релизнуть',
  'коммит', 'коммитить', 'репозиторий', 'гитхаб', 'гитлаб', 'докер', 'кубер', 'кубернетес',
  'сервер', 'хостинг', 'домен', 'кэш', 'кеш', 'токен', 'эндпоинт', 'баг', 'баги', 'фича',
  'багфикс', 'хотфикс', 'рефакторинг', 'рефакторить', 'дебаг', 'логи', 'конфиг', 'скрипт',
  'билд', 'спринт', 'дедлайн', 'оффер', 'онбординг', 'фидбек', 'фидбэк', 'фриланс',
  'коворкинг', 'стартап', 'конверсия', 'ноутбук', 'смартфон', 'айфон', 'андроид', 'макбук',
  'планшет', 'монитор', 'роутер', 'вайфай', 'блютуз', 'кэшбэк', 'кешбэк', 'карьеринг',
  'карьерный', 'каршеринг', 'бэкап', 'бекап', 'капучино', 'латте', 'бургер', 'сериал',
  'трейлер', 'спойлер', 'плейлист', 'подкасты', 'скриншоты', 'нейронку', 'промптом',
  'телеграме', 'дискорде', 'ютубе', 'тиктоке', 'инстаграме', 'гугле', 'яндексе', 'озоне',
  'спотифае', 'нетфликсе', 'твиче', 'реддите', 'кубере', 'докере', 'сервере', 'хостинге',
  'видеозвонок', 'вебинар', 'митап', 'воркшоп', 'хакатон', 'апдейт', 'лоукост', 'овербукинг',
  'шеринг', 'краудфандинг', 'краудсорсинг', 'инфлюенсер', 'дропшиппинг', 'коллаборация',
  'комьюнити', 'контент', 'сторителлинг', 'тайм-менеджмент', 'маркетплейс', 'аутлет', 'чатбот'
];

function buildAnglicismsPos() {
  const allTargets = new Set();
  for (const w of ANGLICISM_POS_TARGETS) {
    if (LEX.knownRu.has(w) || LEX.modernRu.has(w)) allTargets.add(w);
  }
  const candidates = shuffleStable(
    [...allTargets].filter((w) => !targetBlocked(w) && !isBlockedWord(w) && w.indexOf('ё') === -1),
    'ang-pos'
  );
  const out = [];
  const stems = new Set();
  let seed = 0;
  for (const target of candidates) {
    if (out.length >= 70) break;
    const stem = target.slice(0, Math.min(5, target.length));
    if (stems.has(stem)) continue;
    stems.add(stem);
    let mut = genOmission({ word: target }, 'ang' + seed) ||
      genTransposition({ word: target }, 'ang' + seed) ||
      genAdjacentKey({ word: target }, 'ru', 'ang' + seed);
    if (!mut || isAmbiguousTypo(mut, target, 'ru')) {
      mut = genTransposition({ word: target }, 'angb' + seed) ||
        genDouble({ word: target }, 'angb' + seed);
    }
    seed += 1;
    if (!mut || isAmbiguousTypo(mut, target, 'ru')) continue;
    if (out.some((c) => c.word === mut)) continue;
    out.push(makeCase('anglicisms_brands', 'loanword_typo', {
      word: mut, expectedType: 'correct', expected: target
    }));
  }
  return out;
}

const BRAND_NEG = [
  'YouTube', 'GitHub', 'GitLab', 'WhatsApp', 'Telegram', 'Discord', 'Instagram', 'TikTok',
  'Spotify', 'Netflix', 'Airbnb', 'Uber', 'Zoom', 'Slack', 'Notion', 'Figma', 'Trello',
  'Asana', 'Jira', 'Confluence', 'Bitbucket', 'StackOverflow', 'Reddit', 'LinkedIn', 'Facebook',
  'Twitter', 'Pinterest', 'Twitch', 'Steam', 'Roblox', 'Minecraft', 'Fortnite', 'Valorant',
  'Dota', 'Chrome', 'Firefox', 'Safari', 'Linux', 'Ubuntu', 'Debian', 'Fedora', 'Windows',
  'Android', 'iPhone', 'iPad', 'MacBook', 'PlayStation', 'Xbox', 'Nintendo', 'Samsung',
  'Xiaomi', 'Huawei', 'Ozon', 'Wildberries', 'Avito', 'Yandex', 'Tinkoff', 'Sber', 'Toyota',
  'BMW', 'Mercedes', 'Audi', 'Tesla', 'Nike', 'Adidas', 'IKEA', 'Starbucks', 'ChatGPT',
  'OpenAI', 'DeepSeek', 'Claude', 'Gemini', 'Copilot', 'Photoshop', 'Illustrator', 'PostgreSQL',
  'ClickHouse', 'MongoDB', 'Redis', 'Kafka', 'Docker', 'Kubernetes', 'Terraform', 'Ansible',
  'Jenkins', 'Grafana', 'Prometheus', 'VSCode', 'IntelliJ', 'PyCharm', 'WebStorm', 'Postman',
  'Apple', 'Microsoft', 'Google', 'Amazon', 'Meta', 'Oracle', 'Intel', 'AMD', 'NVIDIA',
  'Sony', 'LG', 'Philips', 'Bosch', 'Siemens', 'Pepsi', 'Sprite', 'Lipton', 'Nescafe',
  'Ferrari', 'Porsche', 'Volkswagen', 'Volvo', 'Honda', 'Mazda', 'Nissan', 'Hyundai', 'Kia',
  'Renault', 'Peugeot', 'Citroen', 'Skoda', 'Lada', 'Puma', 'Reebok', 'New Balance', 'Levi\'s',
  'Zara', 'H&M', 'Uniqlo', 'Gucci', 'Prada', 'Chanel', 'Dior', 'Rolex', 'Casio', 'Seiko'
].filter((w) => !/\s/.test(w));

const ANGLICISM_NEG_RU = [
  'фича', 'апдейт', 'дедлайн', 'митинг', 'фидбек', 'ланч', 'чекап', 'релиз', 'митап',
  'воркшоп', 'хакатон', 'пет-проект', 'спринт', 'стендап', 'онбординг', 'оффер', 'рекрутер',
  'фриланс', 'коучинг', 'буллинг', 'краудсорсинг', 'дропшиппинг', 'коллаборация', 'комьюнити',
  'контент', 'сториз', 'репост', 'лайк', 'коммент', 'стрим', 'подкаст', 'мерч', 'дроп',
  'сэмпл', 'лоукост', 'овербукинг', 'шеринг', 'коворкинг', 'тайм-менеджмент', 'сторителлинг',
  'инфлюенсер', 'блогер', 'тиктокер', 'стример', 'геймер', 'киберспорт', 'косплей',
  'кринж', 'хайп', 'вайб', 'имба', 'пруф', 'лут', 'нерф', 'бафф', 'краш', 'изи',
  'маркетплейс', 'аутлет', 'чатбот', 'нейросеть', 'промпт', 'скриншот', 'виджет', 'дашборд',
  'лейаут', 'бэклог', 'хотфикс', 'билд', 'деплой', 'апрув', 'ревью', 'кодревью', 'дебаг',
  'стейджинг', 'локалка', 'прод', 'редис', 'постгрес', 'кафка', 'докер', 'кубер',
  'скейлинг', 'скрапинг', 'сорсинг', 'аутсорс', 'аутстафф', 'бенчмарк', 'юзабилити',
  'линдинг', 'лендинг', 'трафик', 'таргет', 'креатив', 'бриф', 'бренд', 'логотип', 'айдентика',
  'гайдлайн', 'макет', 'прототип', 'юзерфлоу', 'вайрфрейм', 'мокап', 'стенд', 'питч',
  'инвестор', 'фаундер', 'стартап', 'скейл', 'юнит-экономика', 'маржинальность', 'воронка',
  'конверсия', 'ретеншн', 'чек-лист', 'роадмап', 'бэклог', 'спринт-ревью'
].filter((w) => !/\s/.test(w));
for (const form of ['телеграм', 'ватсап', 'дискорд', 'ютуб', 'тикток', 'инстаграм', 'гугл', 'яндекс', 'озон', 'авито', 'сбер', 'спотифай', 'нетфликс', 'твич', 'реддит', 'чатгпт']) {
  ANGLICISM_NEG_RU.push(form);
}

function buildAnglicismsNeg() {
  const out = [];
  const seen = new Set();
  const items = shuffleStable([...BRAND_NEG, ...ANGLICISM_NEG_RU], 'ang-neg');
  for (const w of items) {
    if (out.length >= 140) break;
    const lw = lc(w);
    if (!lw || seen.has(lw) || isBlockedWord(lw)) continue;
    seen.add(lw);
    out.push(makeCase('anglicisms_brands', /[а-яё]/.test(lw) ? 'loanword_valid_ru' : 'brand_or_anglicism_valid', {
      word: w, expectedType: 'no_change'
    }));
  }
  return out;
}

// 8. Russian morphology
const RU_LEMMAS = [
  { nom: 'работа', gen: 'работы', dat: 'работе', acc: 'работу', ins: 'работой', prep: 'работе', g: 'f' },
  { nom: 'школа', gen: 'школы', dat: 'школе', acc: 'школу', ins: 'школой', prep: 'школе', g: 'f' },
  { nom: 'задача', gen: 'задачи', dat: 'задаче', acc: 'задачу', ins: 'задачей', prep: 'задаче', g: 'f' },
  { nom: 'дорога', gen: 'дороги', dat: 'дороге', acc: 'дорогу', ins: 'дорогой', prep: 'дороге', g: 'f' },
  { nom: 'комната', gen: 'комнаты', dat: 'комнате', acc: 'комнату', ins: 'комнатой', prep: 'комнате', g: 'f' },
  { nom: 'машина', gen: 'машины', dat: 'машине', acc: 'машину', ins: 'машиной', prep: 'машине', g: 'f' },
  { nom: 'квартира', gen: 'квартиры', dat: 'квартире', acc: 'квартиру', ins: 'квартирой', prep: 'квартире', g: 'f' },
  { nom: 'книга', gen: 'книги', dat: 'книге', acc: 'книгу', ins: 'книгой', prep: 'книге', g: 'f' },
  { nom: 'ошибка', gen: 'ошибки', dat: 'ошибке', acc: 'ошибку', ins: 'ошибкой', prep: 'ошибке', g: 'f' },
  { nom: 'группа', gen: 'группы', dat: 'группе', acc: 'группу', ins: 'группой', prep: 'группе', g: 'f' },
  { nom: 'страна', gen: 'страны', dat: 'стране', acc: 'страну', ins: 'страной', prep: 'стране', g: 'f' },
  { nom: 'цена', gen: 'цены', dat: 'цене', acc: 'цену', ins: 'ценой', prep: 'цене', g: 'f' },
  { nom: 'неделя', gen: 'недели', dat: 'неделе', acc: 'неделю', ins: 'неделей', prep: 'неделе', g: 'f' },
  { nom: 'история', gen: 'истории', dat: 'истории', acc: 'историю', ins: 'историей', prep: 'истории', g: 'f' },
  { nom: 'компания', gen: 'компании', dat: 'компании', acc: 'компанию', ins: 'компанией', prep: 'компании', g: 'f' },
  { nom: 'программа', gen: 'программы', dat: 'программе', acc: 'программу', ins: 'программой', prep: 'программе', g: 'f' },
  { nom: 'система', gen: 'системы', dat: 'системе', acc: 'систему', ins: 'системой', prep: 'системе', g: 'f' },
  { nom: 'встреча', gen: 'встречи', dat: 'встрече', acc: 'встречу', ins: 'встречей', prep: 'встрече', g: 'f' },
  { nom: 'поддержка', gen: 'поддержки', dat: 'поддержке', acc: 'поддержку', ins: 'поддержкой', prep: 'поддержке', g: 'f' },
  { nom: 'ситуация', gen: 'ситуации', dat: 'ситуации', acc: 'ситуацию', ins: 'ситуацией', prep: 'ситуации', g: 'f' },
  { nom: 'покупка', gen: 'покупки', dat: 'покупке', acc: 'покупку', ins: 'покупкой', prep: 'покупке', g: 'f' },
  { nom: 'поездка', gen: 'поездки', dat: 'поездке', acc: 'поездку', ins: 'поездкой', prep: 'поездке', g: 'f' },
  { nom: 'проверка', gen: 'проверки', dat: 'проверке', acc: 'проверку', ins: 'проверкой', prep: 'проверке', g: 'f' },
  { nom: 'доставка', gen: 'доставки', dat: 'доставке', acc: 'доставку', ins: 'доставкой', prep: 'доставке', g: 'f' },
  { nom: 'оплата', gen: 'оплаты', dat: 'оплате', acc: 'оплату', ins: 'оплатой', prep: 'оплате', g: 'f' },
  { nom: 'проект', gen: 'проекта', dat: 'проекту', acc: 'проект', ins: 'проектом', prep: 'проекте', g: 'm' },
  { nom: 'договор', gen: 'договора', dat: 'договору', acc: 'договор', ins: 'договором', prep: 'договоре', g: 'm' },
  { nom: 'сервер', gen: 'сервера', dat: 'серверу', acc: 'сервер', ins: 'сервером', prep: 'сервере', g: 'm' },
  { nom: 'город', gen: 'города', dat: 'городу', acc: 'город', ins: 'городом', prep: 'городе', g: 'm' },
  { nom: 'документ', gen: 'документа', dat: 'документу', acc: 'документ', ins: 'документом', prep: 'документе', g: 'm' },
  { nom: 'вопрос', gen: 'вопроса', dat: 'вопросу', acc: 'вопрос', ins: 'вопросом', prep: 'вопросе', g: 'm' },
  { nom: 'ответ', gen: 'ответа', dat: 'ответу', acc: 'ответ', ins: 'ответом', prep: 'ответе', g: 'm' },
  { nom: 'пример', gen: 'примера', dat: 'примеру', acc: 'пример', ins: 'примером', prep: 'примере', g: 'm' },
  { nom: 'заказ', gen: 'заказа', dat: 'заказу', acc: 'заказ', ins: 'заказом', prep: 'заказе', g: 'm' },
  { nom: 'клиент', gen: 'клиента', dat: 'клиенту', acc: 'клиент', ins: 'клиентом', prep: 'клиенте', g: 'm' },
  { nom: 'отдел', gen: 'отдела', dat: 'отделу', acc: 'отдел', ins: 'отделом', prep: 'отделе', g: 'm' },
  { nom: 'бюджет', gen: 'бюджета', dat: 'бюджету', acc: 'бюджет', ins: 'бюджетом', prep: 'бюджете', g: 'm' },
  { nom: 'релиз', gen: 'релиза', dat: 'релизу', acc: 'релиз', ins: 'релизом', prep: 'релизе', g: 'm' },
  { nom: 'сервис', gen: 'сервиса', dat: 'сервису', acc: 'сервис', ins: 'сервисом', prep: 'сервисе', g: 'm' },
  { nom: 'склад', gen: 'склада', dat: 'складу', acc: 'склад', ins: 'складом', prep: 'складе', g: 'm' },
  { nom: 'банк', gen: 'банка', dat: 'банку', acc: 'банк', ins: 'банком', prep: 'банке', g: 'm' },
  { nom: 'офис', gen: 'офиса', dat: 'офису', acc: 'офис', ins: 'офисом', prep: 'офисе', g: 'm' },
  { nom: 'билет', gen: 'билета', dat: 'билету', acc: 'билет', ins: 'билетом', prep: 'билете', g: 'm' },
  { nom: 'стол', gen: 'стола', dat: 'столу', acc: 'стол', ins: 'столом', prep: 'столе', g: 'm' },
  { nom: 'дом', gen: 'дома', dat: 'дому', acc: 'дом', ins: 'домом', prep: 'доме', g: 'm' },
  { nom: 'сад', gen: 'сада', dat: 'саду', acc: 'сад', ins: 'садом', prep: 'саде', g: 'm' },
  { nom: 'план', gen: 'плана', dat: 'плану', acc: 'план', ins: 'планом', prep: 'плане', g: 'm' },
  { nom: 'окно', gen: 'окна', dat: 'окну', acc: 'окно', ins: 'окном', prep: 'окне', g: 'n' },
  { nom: 'место', gen: 'места', dat: 'месту', acc: 'место', ins: 'местом', prep: 'месте', g: 'n' },
  { nom: 'письмо', gen: 'письма', dat: 'письму', acc: 'письмо', ins: 'письмом', prep: 'письме', g: 'n' },
  { nom: 'правило', gen: 'правила', dat: 'правилу', acc: 'правило', ins: 'правилом', prep: 'правиле', g: 'n' },
  { nom: 'задание', gen: 'задания', dat: 'заданию', acc: 'задание', ins: 'заданием', prep: 'задании', g: 'n' },
  { nom: 'решение', gen: 'решения', dat: 'решению', acc: 'решение', ins: 'решением', prep: 'решении', g: 'n' },
  { nom: 'время', gen: 'времени', dat: 'времени', acc: 'время', ins: 'временем', prep: 'времени', g: 'n' },
  { nom: 'дело', gen: 'дела', dat: 'делу', acc: 'дело', ins: 'делом', prep: 'деле', g: 'n' },
  { nom: 'слово', gen: 'слова', dat: 'слову', acc: 'слово', ins: 'словом', prep: 'слове', g: 'n' },
  { nom: 'здание', gen: 'здания', dat: 'зданию', acc: 'здание', ins: 'зданием', prep: 'здании', g: 'n' },
  { nom: 'помощь', gen: 'помощи', dat: 'помощи', acc: 'помощь', ins: 'помощью', prep: 'помощи', g: 'fsoft' },
  { nom: 'ночь', gen: 'ночи', dat: 'ночи', acc: 'ночь', ins: 'ночью', prep: 'ночи', g: 'fsoft' },
  { nom: 'жизнь', gen: 'жизни', dat: 'жизни', acc: 'жизнь', ins: 'жизнью', prep: 'жизни', g: 'fsoft' },
  { nom: 'роль', gen: 'роли', dat: 'роли', acc: 'роль', ins: 'ролью', prep: 'роли', g: 'fsoft' },
  { nom: 'цель', gen: 'цели', dat: 'цели', acc: 'цель', ins: 'целью', prep: 'цели', g: 'fsoft' },
  { nom: 'запись', gen: 'записи', dat: 'записи', acc: 'запись', ins: 'записью', prep: 'записи', g: 'fsoft' },
  { nom: 'библиотека', gen: 'библиотеки', dat: 'библиотеке', acc: 'библиотеку', ins: 'библиотекой', prep: 'библиотеке', g: 'f' },
  { nom: 'аудитория', gen: 'аудитории', dat: 'аудитории', acc: 'аудиторию', ins: 'аудиторией', prep: 'аудитории', g: 'f' },
  { nom: 'лаборатория', gen: 'лаборатории', dat: 'лаборатории', acc: 'лабораторию', ins: 'лабораторией', prep: 'лаборатории', g: 'f' },
  { nom: 'конференция', gen: 'конференции', dat: 'конференции', acc: 'конференцию', ins: 'конференцией', prep: 'конференции', g: 'f' },
  { nom: 'презентация', gen: 'презентации', dat: 'презентации', acc: 'презентацию', ins: 'презентацией', prep: 'презентации', g: 'f' },
  { nom: 'инструкция', gen: 'инструкции', dat: 'инструкции', acc: 'инструкцию', ins: 'инструкцией', prep: 'инструкции', g: 'f' },
  { nom: 'публикация', gen: 'публикации', dat: 'публикации', acc: 'публикацию', ins: 'публикацией', prep: 'публикации', g: 'f' },
  { nom: 'редакция', gen: 'редакции', dat: 'редакции', acc: 'редакцию', ins: 'редакцией', prep: 'редакции', g: 'f' },
  { nom: 'коллекция', gen: 'коллекции', dat: 'коллекции', acc: 'коллекцию', ins: 'коллекцией', prep: 'коллекции', g: 'f' },
  { nom: 'территория', gen: 'территории', dat: 'территории', acc: 'территорию', ins: 'территорией', prep: 'территории', g: 'f' },
  { nom: 'траектория', gen: 'траектории', dat: 'траектории', acc: 'траекторию', ins: 'траекторией', prep: 'траектории', g: 'f' },
  { nom: 'композиция', gen: 'композиции', dat: 'композиции', acc: 'композицию', ins: 'композицией', prep: 'композиции', g: 'f' },
  { nom: 'экспедиция', gen: 'экспедиции', dat: 'экспедиции', acc: 'экспедицию', ins: 'экспедицией', prep: 'экспедиции', g: 'f' },
  { nom: 'магистраль', gen: 'магистрали', dat: 'магистрали', acc: 'магистраль', ins: 'магистралью', prep: 'магистрали', g: 'fsoft' },
  { nom: 'площадь', gen: 'площади', dat: 'площади', acc: 'площадь', ins: 'площадью', prep: 'площади', g: 'fsoft' },
  { nom: 'маршрут', gen: 'маршрута', dat: 'маршруту', acc: 'маршрут', ins: 'маршрутом', prep: 'маршруте', g: 'm' },
  { nom: 'протокол', gen: 'протокола', dat: 'протоколу', acc: 'протокол', ins: 'протоколом', prep: 'протоколе', g: 'm' },
  { nom: 'каталог', gen: 'каталога', dat: 'каталогу', acc: 'каталог', ins: 'каталогом', prep: 'каталоге', g: 'm' },
  { nom: 'архив', gen: 'архива', dat: 'архиву', acc: 'архив', ins: 'архивом', prep: 'архиве', g: 'm' },
  { nom: 'кластер', gen: 'кластера', dat: 'кластеру', acc: 'кластер', ins: 'кластером', prep: 'кластере', g: 'm' },
  { nom: 'модуль', gen: 'модуля', dat: 'модулю', acc: 'модуль', ins: 'модулем', prep: 'модуле', g: 'm' },
  { nom: 'компонент', gen: 'компонента', dat: 'компоненту', acc: 'компонент', ins: 'компонентом', prep: 'компоненте', g: 'm' },
  { nom: 'алгоритм', gen: 'алгоритма', dat: 'алгоритму', acc: 'алгоритм', ins: 'алгоритмом', prep: 'алгоритме', g: 'm' },
  { nom: 'инструмент', gen: 'инструмента', dat: 'инструменту', acc: 'инструмент', ins: 'инструментом', prep: 'инструменте', g: 'm' },
  { nom: 'механизм', gen: 'механизма', dat: 'механизму', acc: 'механизм', ins: 'механизмом', prep: 'механизме', g: 'm' },
  { nom: 'процессор', gen: 'процессора', dat: 'процессору', acc: 'процессор', ins: 'процессором', prep: 'процессоре', g: 'm' },
  { nom: 'интерфейс', gen: 'интерфейса', dat: 'интерфейсу', acc: 'интерфейс', ins: 'интерфейсом', prep: 'интерфейсе', g: 'm' },
  { nom: 'браузер', gen: 'браузера', dat: 'браузеру', acc: 'браузер', ins: 'браузером', prep: 'браузере', g: 'm' },
  { nom: 'ноутбук', gen: 'ноутбука', dat: 'ноутбуку', acc: 'ноутбук', ins: 'ноутбуком', prep: 'ноутбуке', g: 'm' },
  { nom: 'планшет', gen: 'планшета', dat: 'планшету', acc: 'планшет', ins: 'планшетом', prep: 'планшете', g: 'm' },
  { nom: 'монитор', gen: 'монитора', dat: 'монитору', acc: 'монитор', ins: 'монитором', prep: 'мониторе', g: 'm' },
  { nom: 'принтер', gen: 'принтера', dat: 'принтеру', acc: 'принтер', ins: 'принтером', prep: 'принтере', g: 'm' },
  { nom: 'роутер', gen: 'роутера', dat: 'роутеру', acc: 'роутер', ins: 'роутером', prep: 'роутере', g: 'm' },
  { nom: 'приложение', gen: 'приложения', dat: 'приложению', acc: 'приложение', ins: 'приложением', prep: 'приложении', g: 'n' },
  { nom: 'устройство', gen: 'устройства', dat: 'устройству', acc: 'устройство', ins: 'устройством', prep: 'устройстве', g: 'n' },
  { nom: 'оборудование', gen: 'оборудования', dat: 'оборудованию', acc: 'оборудование', ins: 'оборудованием', prep: 'оборудовании', g: 'n' },
  { nom: 'соглашение', gen: 'соглашения', dat: 'соглашению', acc: 'соглашение', ins: 'соглашением', prep: 'соглашении', g: 'n' },
  { nom: 'заявление', gen: 'заявления', dat: 'заявлению', acc: 'заявление', ins: 'заявлением', prep: 'заявлении', g: 'n' },
  { nom: 'предложение', gen: 'предложения', dat: 'предложению', acc: 'предложение', ins: 'предложением', prep: 'предложении', g: 'n' },
  { nom: 'описание', gen: 'описания', dat: 'описанию', acc: 'описание', ins: 'описанием', prep: 'описании', g: 'n' },
  { nom: 'требование', gen: 'требования', dat: 'требованию', acc: 'требование', ins: 'требованием', prep: 'требовании', g: 'n' },
  { nom: 'впечатление', gen: 'впечатления', dat: 'впечатлению', acc: 'впечатление', ins: 'впечатлением', prep: 'впечатлении', g: 'n' },
  { nom: 'настроение', gen: 'настроения', dat: 'настроению', acc: 'настроение', ins: 'настроением', prep: 'настроении', g: 'n' },
  { nom: 'сообщение', gen: 'сообщения', dat: 'сообщению', acc: 'сообщение', ins: 'сообщением', prep: 'сообщении', g: 'n' },
  { nom: 'сохранение', gen: 'сохранения', dat: 'сохранению', acc: 'сохранение', ins: 'сохранением', prep: 'сохранении', g: 'n' },
  { nom: 'удаление', gen: 'удаления', dat: 'удалению', acc: 'удаление', ins: 'удалением', prep: 'удалении', g: 'n' },
  { nom: 'изменение', gen: 'изменения', dat: 'изменению', acc: 'изменение', ins: 'изменением', prep: 'изменении', g: 'n' },
  { nom: 'дополнение', gen: 'дополнения', dat: 'дополнению', acc: 'дополнение', ins: 'дополнением', prep: 'дополнении', g: 'n' },
  { nom: 'обсуждение', gen: 'обсуждения', dat: 'обсуждению', acc: 'обсуждение', ins: 'обсуждением', prep: 'обсуждении', g: 'n' },
  { nom: 'утверждение', gen: 'утверждения', dat: 'утверждению', acc: 'утверждение', ins: 'утверждением', prep: 'утверждении', g: 'n' }
];

const PREP_CASE = {
  gen: ['без', 'для', 'до', 'из', 'от', 'после', 'около', 'кроме', 'вместо', 'ради', 'среди', 'вокруг', 'мимо', 'против', 'возле', 'внутри', 'вне', 'напротив'],
  dat: ['к', 'благодаря', 'вопреки', 'согласно', 'навстречу', 'подобно'],
  prep: ['о', 'при'],
  ins: ['над', 'перед', 'между', 'с']
};
const RU_VOWEL_START_RE = /^[аеёиоуыэюя]/i;
function choosePrep(cs, idx, nextWord) {
  const list = PREP_CASE[cs] || PREP_CASE.gen;
  let prep = list[idx % list.length];
  if (prep === 'о') prep = RU_VOWEL_START_RE.test(String(nextWord || '')) ? 'об' : 'о';
  return prep;
}

const INF_TRIGGERS = ['хочу', 'хочет', 'хотим', 'хотите', 'хотят', 'буду', 'будем', 'будете', 'надо', 'нужно', 'можно', 'нельзя', 'решил', 'решила', 'решили', 'начал', 'начала', 'начали', 'собираюсь', 'планирую', 'люблю', 'умею', 'стараюсь', 'готов', 'готова', 'готовы', 'пора', 'стоит'];
const FINITE_SUBJECTS = ['он', 'она', 'оно', 'они', 'кто', 'это', 'ученик', 'студентка', 'ребёнок', 'человек'];

function buildMorphPos() {
  const out = [];
  // -тся -> -ться (after infinitive trigger)
  const infEntries = shuffleStable(
    RU_CLEAN_NOYO.filter((e) => e.word.endsWith('ться') && e.word.length >= 6 && e.word.length <= 16 && e.freq >= 80),
    'morph-inf'
  );
  let ti = 0;
  for (const e of infEntries) {
    if (out.filter((c) => c.subcategory === 'tsya_infinitive').length >= 70) break;
    const finite = e.word.slice(0, -4) + 'тся';
    if (isBlockedWord(finite) || finite === e.word) continue;
    const prevWord = INF_TRIGGERS[ti % INF_TRIGGERS.length];
    ti += 1;
    out.push(makeCase('russian_morphology', 'tsya_infinitive', {
      word: finite, prevWord, expectedType: 'correct', expected: e.word
    }));
  }
  // -еш/-иш -> -ешь/-ишь
  const eshEntries = shuffleStable(
    RU_CLEAN_NOYO.filter((e) => (e.word.endsWith('ешь') || e.word.endsWith('ишь')) && e.word.length >= 5 && e.freq >= 50),
    'morph-esh'
  );
  for (const e of eshEntries) {
    if (out.filter((c) => c.subcategory === 'esh_soft_sign').length >= 34) break;
    const bad = e.word.slice(0, -1);
    if (isBlockedWord(bad) || bad === e.word || LEX.knownRu.has(bad)) continue;
    out.push(makeCase('russian_morphology', 'esh_soft_sign', {
      word: bad, expectedType: 'correct', expected: e.word
    }));
  }
  // prepositional case errors (nominative after a case-governing prep)
  const cases = ['gen', 'dat', 'prep', 'ins'];
  let ci = 0;
  for (const lemma of RU_LEMMAS) {
    for (const cs of cases) {
      if (out.filter((c) => c.subcategory === 'prepositional_case').length >= 95) break;
      if (cs === 'ins' && lemma.g === 'fsoft' && lemma.ins === lemma.nom) continue;
      const wrong = lemma.nom;
      const right = lemma[cs];
      const prep = choosePrep(cs, ci, wrong);
      ci += 1;
      if (!right || wrong === right) continue;
      if (isBlockedWord(wrong)) continue;
      out.push(makeCase('russian_morphology', 'prepositional_case', {
        word: wrong, prevWord: prep, expectedType: 'correct', expected: right
      }));
    }
  }
  return out;
}

function buildMorphNeg() {
  const out = [];
  const seen = new Set();
  function add(c) {
    const key = scenarioKey(c);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(c);
  }
  // Correct -тся finite forms with explicit subject
  const infEntries = shuffleStable(
    RU_CLEAN_NOYO.filter((e) => e.word.endsWith('ться') && e.word.length >= 6 && e.freq >= 40)
      .filter((e) => !isBlockedWord(e.word)),
    'morph-neg-tsya'
  );
  let si = 0;
  for (const e of infEntries) {
    if (out.filter((c) => c.subcategory === 'tsya_finite_or_infinitive_valid').length >= 55) break;
    const finite = e.word.slice(0, -4) + 'тся';
    const subject = FINITE_SUBJECTS[si % FINITE_SUBJECTS.length];
    si += 1;
    if (isBlockedWord(finite) || !LEX.isKnownAnyLower(finite)) continue;
    add(makeCase('russian_morphology', 'tsya_finite_or_infinitive_valid', {
      word: finite, prevWord: subject, expectedType: 'no_change'
    }));
  }
  for (const e of infEntries.slice(60)) {
    if (out.filter((c) => c.subcategory === 'tsya_finite_or_infinitive_valid').length >= 75) break;
    const trigger = INF_TRIGGERS[si % INF_TRIGGERS.length];
    si += 1;
    if (isBlockedWord(e.word)) continue;
    add(makeCase('russian_morphology', 'tsya_finite_or_infinitive_valid', {
      word: e.word, prevWord: trigger, expectedType: 'no_change'
    }));
  }
  // Valid -ешь/-ишь forms and words ending -еш/-иш
  const eshEntries = shuffleStable(
    RU_CLEAN_NOYO.filter((e) => (e.word.endsWith('ешь') || e.word.endsWith('ишь')) && e.word.length >= 5 && e.freq >= 40)
      .filter((e) => !isBlockedWord(e.word)),
    'morph-neg-esh'
  );
  for (const e of eshEntries) {
    if (out.filter((c) => c.subcategory === 'esh_valid').length >= 30) break;
    add(makeCase('russian_morphology', 'esh_valid', { word: e.word, expectedType: 'no_change' }));
  }
  const eshNouns = shuffleStable(
    RU_CLEAN_NOYO.filter((e) => /(?:еш|иш)$/.test(e.word) && e.word.length >= 4 && e.freq >= 30)
      .filter((e) => !isBlockedWord(e.word)),
    'morph-neg-esh-nouns'
  );
  for (const e of eshNouns) {
    if (out.filter((c) => c.subcategory === 'esh_valid').length >= 50) break;
    add(makeCase('russian_morphology', 'esh_valid', { word: e.word, expectedType: 'no_change' }));
  }
  // Correct case forms after prepositions
  let ci = 0;
  for (const lemma of shuffleStable(RU_LEMMAS, 'morph-neg-lemmas')) {
    for (const cs of ['gen', 'dat', 'prep', 'ins']) {
      if (out.filter((c) => c.subcategory === 'case_form_valid').length >= 85) break;
      const right = lemma[cs];
      const prep = choosePrep(cs, ci, right);
      ci += 1;
      if (!right || isBlockedWord(right)) continue;
      add(makeCase('russian_morphology', 'case_form_valid', {
        word: right, prevWord: prep, expectedType: 'no_change'
      }));
    }
  }
  // Additional tricky valid morphology forms
  const tricky = [
    'договоры', 'директора', 'инженеры', 'лекторы', 'ректоры', 'редакторы', 'конструкторы',
    'шофёры', 'бухгалтеры', 'возрасты', 'торты', 'шарфы', 'банты', 'краны', 'лифты',
    'порты', 'склады', 'адреса', 'паспорта', 'профессора', 'доктора', 'катера', 'веера',
    'поезда', 'города', 'берега', 'острова', 'облака', 'озёра', 'зеркала', 'одеяла',
    'полотенца', 'блюдца', 'сердца', 'солнца', 'окна', 'письма', 'времена', 'имена',
    'племена', 'знамёна', 'семена', 'стремена', 'вымена', 'семьи', 'судьи', 'статьи',
    'скамьи', 'ладьи', 'свиньи', 'колдуньи', 'гостьи', 'шалуньи', 'певуньи', 'бегуньи'
  ];
  for (const w of shuffleStable(tricky, 'morph-neg-tricky')) {
    if (out.filter((c) => c.subcategory === 'tricky_valid_form').length >= 28) break;
    if (isBlockedWord(w)) continue;
    add(makeCase('russian_morphology', 'tricky_valid_form', { word: w, expectedType: 'no_change' }));
  }
  return out;
}

// 9. joined / split
const GLUED_TARGETS = [
  'в магазине', 'на работу', 'в школу', 'к врачу', 'в школе', 'на улице', 'в метро',
  'на кухне', 'в машине', 'на даче', 'в отпуске', 'на работе', 'в офисе', 'на сервере',
  'в проекте', 'на складе', 'в городе', 'на вокзале', 'в аэропорту', 'на остановке',
  'в библиотеке', 'на концерте', 'в театре', 'на выставке', 'в музее', 'на стадионе',
  'в парке', 'на пляже', 'в горах', 'на море', 'в деревне', 'на ферме', 'в отеле',
  'на ресепшене', 'в кафе', 'на обеде', 'на встрече', 'на созвоне', 'в чате', 'на почте',
  'в банке', 'на заправке', 'на парковке', 'в подвале', 'на чердаке', 'на балконе',
  'в коридоре', 'на лестнице', 'в лифте', 'на этаже', 'в комнате', 'на диване',
  'за столом', 'под столом', 'над кроватью', 'перед зеркалом', 'у окна', 'у двери',
  'из дома', 'от работы', 'до вечера', 'после обеда', 'без ошибок', 'для проекта',
  'про книгу', 'о погоде', 'по дороге', 'при входе', 'через дорогу', 'около дома',
  'так как', 'то есть', 'после того', 'перед тем', 'в то время', 'на всякий случай',
  'как раз', 'всё равно', 'всё-таки', 'в общем', 'по крайней мере', 'в конце концов',
  'я не знаю', 'ты не знаешь', 'он не пришёл', 'мы не успели', 'они не поняли',
  'не могу', 'не хочу', 'не буду', 'не надо', 'ничего себе', 'до свидания',
  'доброе утро', 'добрый день', 'добрый вечер', 'спокойной ночи', 'как дела',
  'что делаешь', 'как прошло', 'всё хорошо', 'всё нормально', 'так быстро'
];
const GLUED_FIXED = [
  ['таккак', 'так как'], ['тоесть', 'то есть'], ['послетого', 'после того'],
  ['передтем', 'перед тем'], ['втовремя', 'в то время'], ['навсякий', 'на всякий'],
  ['караз', 'как раз'], ['всеравно', 'всё равно'], ['всеже', 'всё же'],
  ['покрайнеймере', 'по крайней мере'], ['вконцеконцов', 'в конце концов'],
  ['янезнаю', 'я не знаю'], ['тынезнаешь', 'ты не знаешь'], ['оннепришел', 'он не пришёл'],
  ['мынеуспели', 'мы не успели'], ['онинепоняли', 'они не поняли'],
  ['немогу', 'не могу'], ['нехочу', 'не хочу'], ['небуду', 'не буду'],
  ['ненадо', 'не надо'], ['ничего себе'.replace(/\s/g, ''), 'ничего себе'],
  ['досвидания', 'до свидания'], ['доброеутро', 'доброе утро'],
  ['добрыйдень', 'добрый день'], ['добрыйвечер', 'добрый вечер'],
  ['спокойнойночи', 'спокойной ночи'], ['какдела', 'как дела'],
  ['чтоделаешь', 'что делаешь'], ['какпрошло', 'как прошло'],
  ['всехорошо', 'всё хорошо'], ['всенормально', 'всё нормально'], ['такбыстро', 'так быстро']
];

function buildJoinedPos() {
  const out = [];
  // Glued phrases: remove spaces
  for (const phrase of GLUED_TARGETS) {
    if (out.filter((c) => c.subcategory === 'glued_phrase').length >= 110) break;
    const bad = phrase.replace(/\s+/g, '');
    if (bad === phrase) continue;
    if (isBlockedWord(bad)) continue;
    if (LEX.isKnownAnyLower(bad)) continue;
    out.push(makeCase('joined_split_words', 'glued_phrase', {
      word: bad, expectedType: 'correct', expected: phrase, expectedScope: 'word'
    }));
  }
  for (const [bad, good] of GLUED_FIXED) {
    if (out.filter((c) => c.subcategory === 'glued_phrase').length >= 110) break;
    if (isBlockedWord(bad)) continue;
    if (LEX.isKnownAnyLower(bad)) continue;
    out.push(makeCase('joined_split_words', 'glued_phrase', {
      word: bad, expectedType: 'correct', expected: good, expectedScope: 'word'
    }));
  }
  // Generate additional natural preposition + inflected noun fusions from lemma table.
  for (const lemma of shuffleStable(RU_LEMMAS, 'glued-lemmas')) {
    if (out.filter((c) => c.subcategory === 'glued_phrase').length >= 110) break;
    for (const cs of ['gen', 'dat', 'prep', 'ins']) {
      if (out.filter((c) => c.subcategory === 'glued_phrase').length >= 110) break;
      const form = lemma[cs];
      const prep = choosePrep(cs, 0, form);
      if (!form || !prep) continue;
      const bad = prep + form;
      const good = `${prep} ${form}`;
      if (bad === good || isBlockedWord(bad) || LEX.isKnownAnyLower(bad)) continue;
      if (out.some((c) => c.word === bad)) continue;
      out.push(makeCase('joined_split_words', 'glued_phrase', {
        word: bad, expectedType: 'correct', expected: good, expectedScope: 'word'
      }));
    }
  }
  // Broken-space joins: split a single word into two chunks
  const longRu = shuffleStable(
    RU_CLEAN_NOYO.filter((e) => e.word.length >= 7 && e.word.length <= 15 && e.freq >= 300),
    'split-ru'
  );
  for (const e of longRu) {
    if (out.filter((c) => c.subcategory === 'broken_space_join').length >= 70) break;
    const w = e.word;
    if (isBlockedWord(w)) continue;
    let chosen = null;
    for (let k = 2; k <= w.length - 2; k += 1) {
      const left = w.slice(0, k);
      const right = w.slice(k);
      if (left.length < 2 || right.length < 2) continue;
      if (isBlockedWord(right)) continue;
      const leftKnown = LEX.isKnownAnyLower(left);
      const rightKnown = LEX.isKnownAnyLower(right);
      if (!leftKnown && !rightKnown && !isBlockedWord(left)) {
        chosen = { left, right };
        break;
      }
      if (!chosen && (!leftKnown || !rightKnown)) chosen = { left, right };
    }
    if (!chosen) continue;
    out.push(makeCase('joined_split_words', 'broken_space_join', {
      word: chosen.right,
      prevWord: chosen.left,
      expectedType: 'correct',
      expected: w,
      expectedScope: 'span'
    }));
  }
  return out;
}

const VALID_PAIRS = [
  ['на', 'работу'], ['в', 'школу'], ['к', 'врачу'], ['с', 'другом'], ['без', 'денег'],
  ['для', 'дома'], ['о', 'погоде'], ['по', 'дороге'], ['за', 'городом'], ['из', 'окна'],
  ['от', 'друга'], ['до', 'вечера'], ['при', 'входе'], ['про', 'книгу'], ['над', 'столом'],
  ['под', 'деревом'], ['перед', 'домом'], ['между', 'нами'], ['через', 'дорогу'], ['около', 'дома'],
  ['после', 'работы'], ['вместо', 'друга'], ['кроме', 'меня'], ['среди', 'друзей'], ['вокруг', 'дома'],
  ['мимо', 'магазина'], ['ради', 'семьи'], ['насчёт', 'поездки'], ['благодаря', 'другу'],
  ['вопреки', 'погоде'], ['согласно', 'плану'], ['на', 'столе'], ['в', 'комнате'], ['на', 'кухне'],
  ['в', 'офисе'], ['на', 'сервере'], ['в', 'проекте'], ['на', 'складе'], ['в', 'городе'],
  ['в', 'магазине'], ['на', 'улице'], ['в', 'машине'], ['на', 'даче'], ['в', 'отпуске'],
  ['у', 'окна'], ['у', 'двери'], ['из', 'дома'], ['от', 'работы'], ['до', 'утра'],
  ['после', 'обеда'], ['без', 'ошибок'], ['для', 'проекта'], ['про', 'это'], ['о', 'жизни'],
  ['по', 'плану'], ['при', 'помощи'], ['через', 'парк'], ['около', 'школы'], ['вместо', 'ответа'],
  ['среди', 'гостей'], ['вокруг', 'стола'], ['мимо', 'дома'], ['ради', 'идеи'], ['насчёт', 'работы'],
  ['к', 'вечеру'], ['до', 'пятницы'], ['без', 'поддержки'], ['для', 'встречи'], ['из', 'гостиницы'],
  ['от', 'клиента'], ['после', 'созвона'], ['при', 'загрузке'], ['о', 'проекте'], ['по', 'почте'],
  ['на', 'встречу'], ['в', 'аэропорт'], ['к', 'поезду'], ['с', 'коллегой'], ['за', 'столом'],
  ['под', 'окном'], ['над', 'городом'], ['перед', 'выходом'], ['между', 'этажами']
];

function buildJoinedNeg() {
  const out = [];
  const seen = new Set();
  function add(c) {
    const k = scenarioKey(c);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(c);
  }
  for (const [p, w] of shuffleStable(VALID_PAIRS, 'join-neg-pairs')) {
    if (out.filter((c) => c.subcategory === 'valid_separate_pair').length >= 130) break;
    if (isBlockedWord(w)) continue;
    add(makeCase('joined_split_words', 'valid_separate_pair', {
      word: w, prevWord: p, expectedType: 'no_change'
    }));
  }
  // Generate more grammatical preposition + noun pairs from lemma table.
  for (const lemma of shuffleStable(RU_LEMMAS, 'join-neg-lemmas')) {
    if (out.filter((c) => c.subcategory === 'valid_separate_pair').length >= 130) break;
    for (const cs of ['gen', 'dat', 'prep', 'ins']) {
      if (out.filter((c) => c.subcategory === 'valid_separate_pair').length >= 130) break;
      const w = lemma[cs];
      const p = choosePrep(cs, 1, w);
      if (!w || !p || isBlockedWord(w)) continue;
      add(makeCase('joined_split_words', 'valid_separate_pair', {
        word: w, prevWord: p, expectedType: 'no_change'
      }));
    }
  }
  // Tricky valid pairs that could tempt a merger
  const trickyPairs = [
    ['следую', 'за', 'тем'], ['думаю', 'о', 'том'], ['говорю', 'при', 'этом'],
    ['вернусь', 'к', 'тому'], ['посмотрю', 'на', 'это'], ['подошёл', 'к', 'дому'],
    ['ушёл', 'из', 'дома'], ['пришёл', 'на', 'встречу'], ['живёт', 'в', 'городе'],
    ['работает', 'в', 'офисе'], ['лежит', 'на', 'столе'], ['висит', 'на', 'стене'],
    ['слежу', 'за', 'ним'], ['думаю', 'про', 'него'], ['вернусь', 'через', 'час'],
    ['приду', 'после', 'обеда'], ['позвоню', 'до', 'вечера'], ['остановлюсь', 'у', 'дома']
  ];
  for (const [p2, p, w] of trickyPairs) {
    if (out.filter((c) => c.subcategory === 'valid_tricky_pair').length >= 18) break;
    if (isBlockedWord(w)) continue;
    add(makeCase('joined_split_words', 'valid_tricky_pair', {
      word: w, prevWord: p, prev2Word: p2, expectedType: 'no_change'
    }));
  }
  // Valid single words that must not be split
  const singleWords = [
    'воскресенье', 'путешествие', 'здравствуйте', 'пожалуйста', 'сегодня', 'программирование',
    'достопримечательность', 'конечно', 'немного', 'наконец', 'сначала', 'навсегда', 'вчера',
    'завтра', 'сейчас', 'потому', 'поэтому', 'оттого', 'зачем', 'притом', 'также', 'тоже',
    'будто', 'словно', 'поскольку', 'настолько', 'постольку', 'насколько', 'несколько',
    'некоторый', 'нельзя', 'можно', 'нужно', 'должно', 'интересно', 'вероятно', 'возможно',
    'обязательно', 'естественно', 'собственно', 'действительно', 'соответственно',
    'приблизительно', 'принципиально', 'специально', 'намеренно', 'наоборот', 'например',
    'напротив', 'вокруг', 'внутри', 'снаружи', 'наверх', 'вниз', 'вперёд', 'назад',
    'налево', 'направо', 'издалека', 'изредка', 'досыта', 'наглухо', 'заново', 'снова',
    'сначала', 'сперва', 'потом', 'тогда', 'откуда', 'отсюда', 'оттуда', 'почему', 'почему-то'
  ];
  for (const w of shuffleStable(singleWords.concat([
    'путешествовать', 'достопримечательности', 'программирование', 'производительность',
    'ответственность', 'безопасность', 'возможность', 'необходимость', 'последовательность',
    'неопределённость', 'самостоятельность', 'целеустремлённость', 'взаимопонимание',
    'сотрудничество', 'предпринимательство', 'усовершенствование', 'переоснащение',
    'автоматизация', 'визуализация', 'цифровизация', 'глобализация', 'стандартизация',
    'классификация', 'идентификация', 'верификация', 'видоизменение', 'перевоплощение',
    'усовершенствовать', 'переосмыслить', 'охарактеризовать', 'продемонстрировать',
    'проиллюстрировать', 'засвидетельствовать', 'перераспределить', 'восстановиться',
    'совершенствоваться', 'взаимодействовать', 'попробовать', 'позавчера', 'послезавтра',
    'поначалу', 'зачастую', 'изначально', 'впоследствии', 'непременно', 'намеренно',
    'добровольно', 'принудительно', 'окончательно', 'предварительно', 'последовательно',
    'одновременно', 'практически', 'фактически', 'формально', 'логически', 'технически'
  ]), 'join-neg-single')) {
    if (out.filter((c) => c.subcategory === 'valid_single_word_not_split').length >= 60) break;
    if (isBlockedWord(w)) continue;
    if (!LEX.isKnownAnyLower(w) && !LEX.knownRu.has(w) && !LEX.knownEn.has(w)) continue;
    add(makeCase('joined_split_words', 'valid_single_word_not_split', {
      word: w, expectedType: 'no_change'
    }));
  }
  return out;
}

// 10. mixed layout
const RU_TO_EN = (() => {
  const m = Object.create(null);
  const ru = 'йцукенгшщзхъфывапролджэячсмитьбюё';
  const en = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
  for (let i = 0; i < Math.min(ru.length, en.length); i += 1) m[ru[i]] = en[i];
  return m;
})();
const EN_TO_RU = (() => {
  const m = Object.create(null);
  const ru = 'йцукенгшщзхъфывапролджэячсмитьбюё';
  const en = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
  for (let i = 0; i < Math.min(ru.length, en.length); i += 1) m[en[i]] = ru[i];
  return m;
})();

function layoutRuToEn(word) {
  let out = '';
  for (const ch of word) {
    if (!RU_TO_EN[ch]) return null;
    out += RU_TO_EN[ch];
  }
  return out;
}
function layoutEnToRu(word) {
  let out = '';
  for (const ch of word) {
    if (!EN_TO_RU[ch]) return null;
    out += EN_TO_RU[ch];
  }
  return out;
}

function buildMixedLayoutPos() {
  const out = [];
  const ruPool = shuffleStable(
    RU_CLEAN_NOYO.filter((e) => e.word.length >= 4 && e.word.length <= 12 && e.freq >= 1200),
    'layout-ru'
  );
  for (const e of ruPool) {
    if (out.filter((c) => c.subcategory === 'ru_typed_on_en_layout').length >= 55) break;
    const bad = layoutRuToEn(e.word);
    if (!bad || bad === e.word) continue;
    if (isBlockedWord(bad) || targetBlocked(e.word)) continue;
    if (LEX.isKnownAnyLower(bad)) continue; // Latin string must not be a real English/known word
    if (/\s/.test(bad)) continue;
    const hasPunct = /[^a-z]/.test(bad);
    if (hasPunct && out.filter((c) => c.subcategory === 'ru_typed_on_en_layout_punct').length >= 6) continue;
    out.push(makeCase('mixed_layout', hasPunct ? 'ru_typed_on_en_layout_punct' : 'ru_typed_on_en_layout', {
      word: bad, expectedType: 'correct', expected: e.word
    }));
  }
  const LAYOUT_EN_WORDS = [
    'morning', 'evening', 'tomorrow', 'yesterday', 'beautiful', 'important', 'different', 'question',
    'answer', 'family', 'friend', 'school', 'student', 'teacher', 'country', 'city', 'house',
    'window', 'table', 'chair', 'computer', 'keyboard', 'screen', 'button', 'memory', 'message',
    'letter', 'number', 'people', 'person', 'woman', 'child', 'water', 'bread', 'milk', 'coffee',
    'apple', 'orange', 'yellow', 'purple', 'green', 'black', 'white', 'bright', 'quiet', 'strong',
    'simple', 'modern', 'future', 'present', 'travel', 'journey', 'weather', 'summer', 'winter',
    'spring', 'autumn', 'river', 'mountain', 'forest', 'flower', 'garden', 'kitchen', 'dinner',
    'breakfast', 'holiday', 'weekend', 'project', 'problem', 'solution', 'example', 'language',
    'culture', 'history', 'science', 'music', 'picture', 'camera', 'phone', 'address', 'street',
    'bridge', 'station', 'airport', 'hospital', 'library', 'museum', 'theater', 'market', 'shop',
    'money', 'price', 'ticket', 'hotel', 'island', 'beach', 'ocean', 'planet', 'space', 'future',
    'dream', 'smile', 'laugh', 'happy', 'sad', 'angry', 'calm', 'brave', 'smart', 'kind', 'gentle',
    'honest', 'careful', 'useful', 'helpful', 'friendly', 'lovely', 'funny', 'lucky', 'ready',
    'busy', 'early', 'late', 'quick', 'slow', 'easy', 'hard', 'warm', 'cold', 'clean', 'fresh',
    'sweet', 'sour', 'salty', 'spicy', 'tasty', 'healthy', 'strong', 'weak', 'young', 'old'
  ];
  const enPool = shuffleStable(
    LAYOUT_EN_WORDS.filter((w) => LEX.knownEn.has(w) && !isBlockedWord(w)).map((w) => ({ word: w })),
    'layout-en'
  );
  for (const e of enPool) {
    if (out.filter((c) => c.subcategory === 'en_typed_on_ru_layout').length >= 40) break;
    const bad = layoutEnToRu(e.word);
    if (!bad || bad === e.word) continue;
    if (isBlockedWord(bad) || targetBlocked(e.word)) continue;
    if (LEX.isKnownAnyLower(bad)) continue;
    if (!/^[а-яё]+$/.test(bad)) continue;
    out.push(makeCase('mixed_layout', 'en_typed_on_ru_layout', {
      word: bad, expectedType: 'correct', expected: e.word
    }));
  }
  return out;
}

const MIXED_LAYOUT_NEG_PUNCT = [
  'Python3', 'camelCase', 'snake_case', 'kebab-case', 'UTF-8', 'OAuth2', 'S3-бакет', 'x86_64',
  'iPhone15', 'Wi-Fi', '5G', '4K', 'usb-c', 'macOS', 'iOS', 'e-mail', 'web-разработка',
  'IT-компания', 'DevOps-инженер', 'React-разработчик', 'Java-разработчик', 'C++', 'C#', '.NET',
  'Node.js', 'Next.js', 'Vue.js', 'React.js', 'HTML5', 'CSS3', 'ES2022', 'ECMAScript',
  'TypeScript', 'JavaScript', 'GitHub', 'GitLab', 'StackOverflow', 'OpenAI', 'ChatGPT',
  'PostgreSQL', 'MongoDB', 'GraphQL', 'gRPC', 'WebSocket', 'OAuth', 'JWT', 'Jira', 'Confluence',
  'Figma', 'Notion', 'Slack', 'Discord', 'Telegram', 'WhatsApp', 'YouTube', 'TikTok', 'Instagram',
  'Spotify', 'Netflix', 'PlayStation', 'Xbox', 'Nintendo', 'MacBook', 'AirPods', 'Samsung',
  'Xiaomi', 'Huawei', 'Windows', 'Android', 'Linux', 'Ubuntu', 'Debian', 'Fedora', 'Chrome',
  'Firefox', 'Safari', 'Edge', 'VSCode', 'IntelliJ', 'PyCharm', 'WebStorm', 'Postman', 'Docker',
  'Kubernetes', 'Terraform', 'Ansible', 'Jenkins', 'Bitbucket', 'Redis', 'Kafka', 'Nginx'
];
const MIXED_LAYOUT_NEG_LATIN = [
  'release', 'branch', 'merge', 'commit', 'server', 'client', 'router', 'logger', 'parser',
  'mapper', 'filter', 'reduce', 'lambda', 'kernel', 'daemon', 'buffer', 'socket', 'thread',
  'worker', 'manager', 'config', 'install', 'deploy', 'debug', 'build', 'fetch', 'clone',
  'issue', 'label', 'scope', 'state', 'props', 'hooks', 'async', 'await', 'syntax', 'handler',
  'service', 'library', 'package', 'module', 'version', 'feature', 'support', 'storage',
  'network', 'browser', 'request', 'response', 'session', 'cache', 'queue', 'stack', 'frame',
  'token', 'header', 'cookie', 'origin', 'schema', 'query', 'mutation', 'resolver', 'adapter',
  'factory', 'builder', 'wrapper', 'bridge', 'proxy', 'gateway', 'ingress', 'volume', 'secret',
  'deployment', 'replicaset', 'statefulset', 'daemonset', 'endpoint', 'selector', 'annotation',
  'namespace', 'manifest', 'container', 'registry', 'artifact', 'snapshot', 'backup', 'restore',
  'rollback', 'hotfix', 'bugfix', 'refactor', 'feature', 'release', 'support', 'monitoring',
  'alerting', 'dashboard', 'metrics', 'logging', 'tracing', 'testing', 'linting', 'formatting',
  'coverage', 'fixture', 'mock', 'stub', 'spy', 'assert', 'expect', 'runner', 'watcher', 'loader',
  'bundler', 'compiler', 'resolver', 'emitter', 'listener', 'subscriber', 'publisher', 'context',
  'provider', 'consumer', 'producer', 'broker', 'worker', 'scheduler', 'executor', 'runtime'
];

function buildMixedLayoutNeg() {
  const out = [];
  const seen = new Set();
  const items = shuffleStable([...MIXED_LAYOUT_NEG_PUNCT, ...MIXED_LAYOUT_NEG_LATIN], 'mixed-neg');
  for (const w of items) {
    if (out.length >= 105) break;
    const lw = lc(w);
    if (!lw || seen.has(lw) || isBlockedWord(lw)) continue;
    seen.add(lw);
    out.push(makeCase('mixed_layout', /^[a-z]+$/.test(w) ? 'valid_latin_word' : 'mixed_script_identifier', {
      word: w, expectedType: 'no_change'
    }));
  }
  return out;
}

// 11. context_ambiguous (strict subset) + ambiguous separately
function buildContextPos() {
  const out = [];
  const seen = new Set();
  function add(c) {
    const k = scenarioKey(c);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(c);
  }
  // Wrong case form (another valid case form) after strict preposition
  const lemmas = shuffleStable(RU_LEMMAS, 'ctx-pos-lemmas');
  let i = 0;
  for (const lemma of lemmas) {
    if (out.filter((c) => c.subcategory === 'valid_word_wrong_case_in_context').length >= 85) break;
    const variants = [
      ['согласно', lemma.gen, lemma.dat],
      ['благодаря', lemma.gen, lemma.dat],
      ['вопреки', lemma.gen, lemma.dat],
      ['навстречу', lemma.gen, lemma.dat],
      ['подобно', lemma.gen, lemma.dat],
      ['без', lemma.dat, lemma.gen],
      ['для', lemma.dat, lemma.gen],
      ['около', lemma.dat, lemma.gen],
      ['против', lemma.dat, lemma.gen],
      ['о', lemma.gen, lemma.prep],
      ['при', lemma.gen, lemma.prep],
      ['над', lemma.gen, lemma.ins],
      ['перед', lemma.gen, lemma.ins]
    ];
    let picked = false;
    for (let off = 0; off < variants.length; off += 1) {
      let [prep, wrong, right] = variants[(i + off) % variants.length];
      if (!right || wrong === right) continue;
      if (prep === 'о') prep = RU_VOWEL_START_RE.test(wrong) ? 'об' : 'о';
      if (isBlockedWord(wrong)) continue;
      if (!LEX.knownRu.has(wrong) || !LEX.knownRu.has(right)) continue;
      add(makeCase('context_ambiguous_words', 'valid_word_wrong_case_in_context', {
        word: wrong, prevWord: prep, expectedType: 'correct', expected: right
      }));
      picked = true;
      break;
    }
    i += 1;
    if (!picked) continue;
  }
  // Fixed collocation grammar errors (valid words, clear norm)
  const collocations = [
    ['уделить', 'внимания', 'внимание'], ['обратить', 'внимания', 'внимание'],
    ['принять', 'участия', 'участие'], ['принимать', 'участия', 'участие'],
    ['задать', 'вопроса', 'вопрос'], ['задавать', 'вопроса', 'вопрос'],
    ['играет', 'ролью', 'роль'], ['сыграть', 'ролью', 'роль'],
    ['имеет', 'значений', 'значение'], ['иметь', 'значений', 'значение'],
    ['добиться', 'успех', 'успеха'], ['достичь', 'успех', 'успеха'],
    ['одержать', 'победе', 'победу'], ['потерпеть', 'поражением', 'поражение'],
    ['проявить', 'интереса', 'интерес'], ['проявлять', 'интереса', 'интерес'],
    ['оказать', 'помощи', 'помощь'], ['оказывать', 'поддержки', 'поддержку'],
    ['внести', 'вклада', 'вклад'], ['вносить', 'вклада', 'вклад'],
    ['принести', 'пользы', 'пользу'], ['приносить', 'пользы', 'пользу'],
    ['сделать', 'выбора', 'выбор'], ['делать', 'выбора', 'выбор'],
    ['получить', 'ответа', 'ответ'], ['получать', 'ответа', 'ответ'],
    ['проявить', 'заботы', 'заботу'], ['оказать', 'услуга', 'услугу']
  ];
  for (const [prev, bad, good] of collocations) {
    if (bad === good) continue;
    if (out.filter((c) => c.subcategory === 'fixed_collocation_case').length >= 35) break;
    if (isBlockedWord(bad)) continue;
    if (!LEX.knownRu.has(bad) || !LEX.knownRu.has(good)) continue;
    add(makeCase('context_ambiguous_words', 'fixed_collocation_case', {
      word: bad, prevWord: prev, expectedType: 'correct', expected: good
    }));
  }
  return out;
}

function buildContextNeg() {
  const out = [];
  const seen = new Set();
  function add(c) {
    const k = scenarioKey(c);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(c);
  }
  // Correct case forms in context
  const lemmas = shuffleStable(RU_LEMMAS, 'ctx-neg-lemmas');
  let ci = 0;
  for (const lemma of lemmas) {
    for (const cs of ['gen', 'dat', 'prep', 'ins']) {
      if (out.filter((c) => c.subcategory === 'correct_case_context').length >= 110) break;
      const right = lemma[cs];
      const prep = choosePrep(cs, ci, right);
      ci += 1;
      if (!right || isBlockedWord(right)) continue;
      add(makeCase('context_ambiguous_words', 'correct_case_context', {
        word: right, prevWord: prep, expectedType: 'no_change'
      }));
    }
  }
  // Correct -тся/-ться forms in context (different verbs from morphology set)
  const infEntries = shuffleStable(
    RU_CLEAN_NOYO.filter((e) => e.word.endsWith('ться') && e.word.length >= 6 && e.freq >= 40)
      .filter((e) => !isBlockedWord(e.word)),
    'ctx-neg-tsya'
  );
  let ti = 0;
  for (const e of infEntries) {
    if (out.filter((c) => c.subcategory === 'correct_tsya_context').length >= 55) break;
    const finite = e.word.slice(0, -4) + 'тся';
    const useFinite = ti % 2 === 0;
    ti += 1;
    if (useFinite) {
      const subj = FINITE_SUBJECTS[(ti + 2) % FINITE_SUBJECTS.length];
      if (isBlockedWord(finite) || !LEX.isKnownAnyLower(finite)) continue;
      add(makeCase('context_ambiguous_words', 'correct_tsya_context', {
        word: finite, prevWord: subj, expectedType: 'no_change'
      }));
    } else {
      if (isBlockedWord(e.word)) continue;
      const trig = INF_TRIGGERS[(ti + 3) % INF_TRIGGERS.length];
      add(makeCase('context_ambiguous_words', 'correct_tsya_context', {
        word: e.word, prevWord: trig, expectedType: 'no_change'
      }));
    }
  }
  // Valid function/ambiguous words in clearly correct contexts
  const validWords = [
    ['насчёт', ''], ['ввиду', ''], ['вследствие', ''], ['наподобие', ''], ['вроде', ''],
    ['зато', ''], ['притом', ''], ['причём', ''], ['оттого', ''], ['отчего', ''],
    ['почему', ''], ['поэтому', ''], ['итак', ''], ['тоже', ''], ['чтобы', ''],
    ['будто', ''], ['словно', ''], ['якобы', ''], ['неужели', ''], ['возможно', ''],
    ['вероятно', ''], ['наверное', ''], ['конечно', ''], ['разумеется', ''], ['безусловно', ''],
    ['действительно', ''], ['собственно', ''], ['впрочем', ''], ['однако', ''],
    ['всё-таки', ''], ['по-прежнему', ''], ['по-видимому', ''], ['по-моему', ''],
    ['по-твоему', ''], ['по-нашему', ''], ['по-своему', ''], ['во-первых', ''],
    ['во-вторых', ''], ['в-третьих', ''], ['наконец', ''], ['например', ''], ['наоборот', ''],
    ['напротив', ''], ['причём', 'при'], ['тоже', 'он'], ['также', 'он'], ['чтобы', 'хочу'],
    ['притом', 'он'], ['оттого', 'он'], ['отчего', 'он'], ['зато', 'он'], ['итак', 'ну'],
    ['наконец', 'он'], ['например', 'он'], ['впрочем', 'он'], ['однако', 'он']
  ];
  for (const [w, p] of validWords) {
    if (out.filter((c) => c.subcategory === 'valid_function_word_context').length >= 35) break;
    if (isBlockedWord(w)) continue;
    add(makeCase('context_ambiguous_words', 'valid_function_word_context', {
      word: w, ...(p ? { prevWord: p } : {}), expectedType: 'no_change'
    }));
  }
  // Semantic homophone contexts: both words are valid; engine must not change them.
  const homophones = [
    ['крупная', 'компания'], ['избирательная', 'кампания'], ['провести', 'кампанию'],
    ['открыть', 'компанию'], ['помоги', 'надеть'], ['нужно', 'надеть'],
    ['платье', 'примерять'], ['друзей', 'примирять'], ['флаг', 'развевается'],
    ['ветер', 'развивается'], ['документ', 'представить'], ['отпуск', 'предоставить'],
    ['покупку', 'оплатить'], ['налог', 'уплатить'], ['победу', 'одержать'],
    ['поражение', 'потерпеть'], ['вклад', 'внести'], ['помощь', 'оказать'],
    ['поддержку', 'оказать'], ['внимание', 'уделить'], ['участие', 'принять'],
    ['вопрос', 'задать'], ['ответ', 'получить'], ['выбор', 'сделать'],
    ['компании', 'нет'], ['кампании', 'нет'], ['свет', 'посвятить'],
    ['фонарик', 'посветить'], ['ребёнка', 'одеть'], ['пальто', 'надеть'],
    ['друзей', 'помирить'], ['платье', 'померить'], ['флаг', 'развевать']
  ];
  for (const [p, w] of homophones) {
    if (out.filter((c) => c.subcategory === 'homophone_context').length >= 35) break;
    if (isBlockedWord(w)) continue;
    add(makeCase('context_ambiguous_words', 'homophone_context', {
      word: w, prevWord: p, expectedType: 'no_change'
    }));
  }
  return out;
}

// Correct words / names / abbreviations / hyphen etc.
const PROPER_NAMES = [
  'Екатерина', 'Дмитрий', 'Алексей', 'Мария', 'Ольга', 'Сергей', 'Андрей', 'Наталья',
  'Ирина', 'Павел', 'Максим', 'Виктория', 'Евгений', 'Антон', 'Дарья', 'Полина', 'Ксения',
  'Владимир', 'Михаил', 'Николай', 'Александр', 'Елена', 'Татьяна', 'Анастасия', 'София',
  'Вероника', 'Григорий', 'Аркадий', 'Борис', 'Вадим', 'Валерий', 'Василий', 'Виталий',
  'Геннадий', 'Георгий', 'Денис', 'Игорь', 'Илья', 'Константин', 'Леонид', 'Олег', 'Роман',
  'Руслан', 'Семён', 'Станислав', 'Степан', 'Тимофей', 'Фёдор', 'Юрий', 'Ярослав',
  'Новосибирск', 'Екатеринбург', 'Красноярск', 'Владивосток', 'Калининград', 'Ростов',
  'Самара', 'Пермь', 'Воронеж', 'Волгоград', 'Саратов', 'Тюмень', 'Иркутск', 'Омск',
  'Челябинск', 'Мурманск', 'Архангельск', 'Ярославль', 'Краснодар', 'Ставрополь', 'Барнаул',
  'Томск', 'Кемерово', 'Пенза', 'Рязань', 'Липецк', 'Курск', 'Тверь', 'Псков', 'Смоленск',
  'Брянск', 'Тамбов', 'Ижевск', 'Чебоксары', 'Саранск', 'Вологда', 'Кострома', 'Петрозаводск',
  'Сыктывкар', 'Байкал', 'Эльбрус', 'Кавказ', 'Урал', 'Сибирь', 'Волга', 'Енисей', 'Амур',
  'Нева', 'Кама', 'Днепр', 'Обь', 'Ока', 'Дон'
];
const ABBREVIATIONS = [
  'РЖД', 'МЧС', 'МВД', 'ФСБ', 'ГИБДД', 'ФНС', 'ФАС', 'ЦБ', 'ВТБ', 'ФГОС', 'ГОСТ', 'СНиП',
  'ЕГЭ', 'ОГЭ', 'ВПР', 'ЕГРН', 'ИНН', 'ОГРН', 'КПП', 'БИК', 'СНИЛС', 'ОМС', 'ДМС', 'НДС',
  'НДФЛ', 'УСН', 'ООО', 'ПАО', 'НКО', 'ТСЖ', 'ЖКХ', 'МРОТ', 'ВВП', 'ВНП', 'Росреестр',
  'Роспотребнадзор', 'Роскомнадзор', 'Минфин', 'Минтруд', 'Центробанк', 'NASA', 'NATO',
  'UNESCO', 'WHO', 'FDA', 'EPA', 'MIT', 'IEEE', 'ISO', 'RFC', 'GDPR', 'HIPAA', 'PCI',
  'DSS', 'OWASP', 'SAML', 'LDAP', 'TCP', 'UDP', 'HTTP', 'HTTPS', 'SSH', 'TLS', 'SSL', 'DNS',
  'CDN', 'TTL', 'RPS', 'QPS', 'CRUD', 'ACID', 'BASE', 'ETL', 'ELT', 'OLAP', 'OLTP', 'JSON',
  'YAML', 'TOML', 'XML', 'CSV', 'HTML', 'CSS', 'SQL', 'API', 'URL', 'URI', 'UUID', 'GUID',
  'JWT', 'OAuth', 'SAML', 'SLA', 'SLO', 'SLI', 'CI', 'CD', 'QA', 'QC', 'ML', 'AI', 'DL', 'NLP',
  'LLM', 'RAG', 'GPU', 'CPU', 'RAM', 'SSD', 'HDD', 'USB', 'HDMI', 'PDF', 'PNG', 'JPEG', 'SVG'
];
const HYPHEN_WORDS = [
  'по-разному', 'по-прежнему', 'по-видимому', 'по-твоему', 'по-нашему', 'по-своему',
  'по-русски', 'по-английски', 'по-немецки', 'по-французски', 'во-первых', 'во-вторых',
  'в-третьих', 'в-четвёртых', 'в-пятых', 'в-шестых', 'в-седьмых', 'в-восьмых', 'в-девятых',
  'в-десятых', 'мало-помалу', 'давным-давно', 'волей-неволей', 'всего-навсего',
  'как-никак', 'крест-накрест', 'точь-в-точь', 'из-за', 'из-под', 'когда-нибудь',
  'где-либо', 'куда-то', 'зачем-нибудь', 'кто-либо', 'что-нибудь', 'какой-либо',
  'чей-то', 'сколько-нибудь', 'по-заячьи', 'по-волчьи', 'по-медвежьи', 'по-дружески',
  'по-соседски', 'по-детски', 'по-взрослому', 'по-новому', 'по-старому',
  'по-хорошему', 'по-плохому', 'по-настоящему', 'по-другому', 'по-особенному',
  'вице-президент', 'экс-чемпион', 'интернет-магазин', 'веб-сайт', 'бизнес-план',
  'пресс-релиз', 'стартап-студия', 'онлайн-курс', 'офлайн-встреча', 'коворкинг-центр',
  'доп-соглашение', 'тех-поддержка', 'топ-менеджер', 'мидл-разработчик',
  'сеньор-разработчик', 'лид-разработчик', 'по-военному', 'по-братски',
  'по-товарищески', 'по-матерински', 'по-отцовски', 'по-человечески', 'по-хозяйски',
  'по-зимнему', 'по-летнему', 'по-весеннему', 'по-осеннему'
];

function buildCorrectNoChange() {
  const out = [];
  const seen = new Set();
  function add(word, subcat) {
    const lw = lc(word);
    if (!lw || seen.has(lw) || isBlockedWord(lw)) return false;
    seen.add(lw);
    out.push(makeCase('correct_no_change', subcat, { word, expectedType: 'no_change' }));
    return true;
  }
  for (const w of shuffleStable(PROPER_NAMES, 'cnc-names')) {
    if (out.filter((c) => c.subcategory === 'proper_name_or_place').length >= 38) break;
    add(w, 'proper_name_or_place');
  }
  for (const w of shuffleStable(ABBREVIATIONS, 'cnc-abbr')) {
    if (out.filter((c) => c.subcategory === 'abbreviation').length >= 26) break;
    add(w, 'abbreviation');
  }
  for (const w of shuffleStable(HYPHEN_WORDS, 'cnc-hyphen')) {
    if (out.filter((c) => c.subcategory === 'hyphenated_word').length >= 26) break;
    add(w, 'hyphenated_word');
  }
  // Rare/long valid dictionary words
  const rareRu = shuffleStable(
    LEX.ruEntries.filter((e) => /^[а-яё]+$/.test(e.word) && e.word.length >= 10 && e.word.length <= 18 && e.freq >= 8 && e.freq <= 300 && !isBlockedWord(e.word)),
    'cnc-rare-ru'
  );
  for (const e of rareRu) {
    if (out.filter((c) => c.subcategory === 'rare_valid_ru').length >= 48) break;
    add(e.word, 'rare_valid_ru');
  }
  const enWords = shuffleStable(
    freqBand(EN_CLEAN, 80, 8000, 8, 15).filter((e) => /^[a-z]+$/.test(e.word)),
    'cnc-en'
  );
  for (const e of enWords) {
    if (out.filter((c) => c.subcategory === 'valid_en_word').length >= 26) break;
    add(e.word, 'valid_en_word');
  }
  const shortRu = shuffleStable(
    LEX.ruEntries.filter((e) => /^[а-яё]{3}$/.test(e.word) && e.freq >= 40 && e.freq <= 5000 && !isBlockedWord(e.word)),
    'cnc-short-ru'
  );
  for (const e of shortRu) {
    if (out.filter((c) => c.subcategory === 'short_valid_word').length >= 18) break;
    add(e.word, 'short_valid_word');
  }
  return out;
}

// -------------------- possible negative pools --------------------
const CURATED_TRICKY_COMMON = [
  'будто', 'вряд', 'зато', 'притом', 'итак', 'тоже', 'чтобы', 'отчего', 'почему', 'поэтому',
  'насчёт', 'ввиду', 'вследствие', 'несмотря', 'тотчас', 'зачастую', 'исподтишка', 'наизусть',
  'невзначай', 'наперекор', 'наперёд', 'навзничь', 'наотмашь', 'настежь', 'невтерпёж',
  'замуж', 'невмочь', 'поодиночке', 'впопыхах', 'второпях', 'натощак', 'спозаранку',
  'впросак', 'вприкуску', 'вприпрыжку', 'наизнанку', 'навыпуск', 'навыкате', 'наперевес',
  'врассыпную', 'врукопашную', 'запанибрата', 'набекрень', 'навзничь', 'навытяжку',
  'непременно', 'непреложный', 'непреходящий', 'преемник', 'приёмник', 'предшественник',
  'искусный', 'искусственный', 'компромисс', 'компрометировать', 'инцидент', 'прецедент',
  'дерматин', 'эскалатор', 'грейпфрут', 'табуретка', 'почтамт', 'простыня', 'простыней',
  'наперебой', 'наперерез', 'наугад', 'напоказ', 'напрокат', 'нараспашку', 'нарасхват',
  'наряду', 'насквозь', 'наспех', 'настрого', 'начеку', 'наяву', 'невдомёк',
  'недосуг', 'незачем', 'неподалёку', 'неспроста', 'нехотя', 'нипочём', 'ниоткуда',
  'ничуть', 'нисколько', 'вперемешку', 'вперемежку', 'вразбивку', 'вразвалку',
  'вразрез', 'врасплох', 'всерьёз', 'вскользь', 'всухомятку', 'втихомолку',
  'исподлобья', 'испокон', 'исстари'
];
const CURATED_TRICKY_MISSING = [
  'прецедент', 'компромисс', 'будущий', 'следующий', 'жаждущий', 'участвовать',
  'чувствовать', 'здравствовать', 'шествовать', 'путешествовать', 'блеснуть', 'брызнуть',
  'дерматин', 'компрометировать', 'интеллигент', 'интеллигентный', 'неясный', 'агентство',
  'голландский', 'шотландский', 'финляндский', 'дилетант', 'дилетантский', 'анфилада',
  'аплодисменты', 'асимметрия', 'балласт', 'бассейн', 'беллетристика', 'бессрочный',
  'бюллетень', 'вакцина', 'вермишель', 'ветеран', 'галерея', 'гигиена', 'грамматика',
  'дезертир', 'дезинфекция', 'декларация', 'делегация', 'депо', 'дилемма', 'директор',
  'дисциплина', 'дифференциация', 'идентификация', 'иллюзия', 'индивидуальный',
  'инженер', 'инициатива', 'интеграция', 'интеллект', 'интерпретация', 'инфраструктура',
  'карикатура', 'квалификация', 'комиссия', 'комитет', 'комментарий', 'коммерция',
  'конгресс', 'корреспондент', 'кристалл', 'лаборатория', 'легитимный', 'лицензия',
  'манифестация', 'механизм', 'министерство', 'миссия', 'мониторинг', 'оптимизация',
  'ориентация', 'панорама', 'параллель', 'парламент', 'перспектива', 'платформа',
  'президент', 'пресса', 'привилегия', 'программа', 'прогресс', 'профессиональный',
  'процесс', 'режиссёр', 'реконструкция', 'репутация', 'референдум', 'рецензия',
  'сертификат', 'симметрия', 'систематизация', 'статистика', 'структура', 'субъект',
  'телеграмма', 'территория', 'традиция', 'транспорт', 'университет', 'федерация',
  'философия', 'характеристика', 'центральный', 'экзамен', 'экспозиция', 'эксперт',
  'электрификация', 'энциклопедия', 'эскалатор', 'эффективность'
];

function buildCuratedNeg(words, category, subcategory) {
  const out = [];
  for (const w of shuffleStable(words, category + subcatSalt(subcategory))) {
    if (isBlockedWord(w) || targetBlocked(w)) continue;
    out.push(makeCase(category, subcategory, { word: w, expectedType: 'no_change' }));
  }
  return out;
}
function subcatSalt(s) { return '|' + s; }

function buildAdjacentKeyNeg() {
  // Find pairs of valid words differing by an adjacent-key substitution; use one as a valid negative.
  const out = [];
  const seen = new Set();
  const pairs = [];
  for (const lang of ['ru', 'en']) {
    const entries = shuffleStable(
      freqBand(lang === 'ru' ? RU_CLEAN_NOYO : EN_CLEAN, 120, 40000, 4, 10, lang === 'ru'),
      'adj-neg-' + lang
    );
    const pool = entries;
    let checked = 0;
    for (const e of pool) {
      if (pairs.length >= 140) break;
      checked += 1;
      if (checked > 9000) break;
      const w = e.word;
      for (let i = 0; i < w.length && pairs.length < 140; i += 1) {
        const neighbors = ADJ[lang][w[i]];
        if (!neighbors) continue;
        for (const nb of neighbors) {
          const alt = w.slice(0, i) + nb.ch + w.slice(i + 1);
          if (alt === w) continue;
          const knownSet = lang === 'ru' ? LEX.knownRu : LEX.knownEn;
          if (!knownSet.has(alt)) continue;
          if (isBlockedWord(w) || targetBlocked(w) || isBlockedWord(alt)) continue;
          if (seen.has(w)) break;
          seen.add(w);
          pairs.push(makeCase('adjacent_key_errors', 'valid_word_confusable_with_key_neighbor', {
            word: w, expectedType: 'no_change'
          }));
          break;
        }
      }
    }
  }
  return pairs;
}

function buildDoubledNeg() {
  const out = [];
  const seen = new Set();
  const all = [
    ...shuffleStable(
      LEX.ruEntries.filter((e) => /(.)\1/.test(e.word) && /^[а-яё]+$/.test(e.word) && e.word.length >= 4 && e.word.length <= 14 && e.freq >= 150 && !isBlockedWord(e.word)),
      'dbl-neg-ru'
    ),
    ...shuffleStable(
      LEX.enEntries.filter((e) => /(.)\1/.test(e.word) && /^[a-z]+$/.test(e.word) && e.word.length >= 4 && e.word.length <= 14 && e.freq >= 150 && !isBlockedWord(e.word)),
      'dbl-neg-en'
    )
  ];
  for (const e of all) {
    if (out.length >= 85) break;
    if (seen.has(e.word)) continue;
    seen.add(e.word);
    out.push(makeCase('doubled_letters', 'legitimate_double_or_cluster', {
      word: e.word, expectedType: 'no_change'
    }));
  }
  return out;
}

// -------------------- ambiguous examples (excluded from strict metrics) --------------------
const AMBIGUOUS_CASES = [
  // ё/е fold ambiguities
  ...['все', 'села', 'небо', 'мел', 'слез', 'падеж', 'осел', 'берет', 'ведро', 'передохнем',
    'узнаем', 'признаем', 'отдаем', 'продаем', 'достаем', 'встаем', 'передаем', 'издаем',
    'создаем', 'предаем', 'совершенный', 'совершенен', 'вес', 'лес', 'лет', 'тем', 'чем', 'нет']
    .map((w) => makeCase('context_ambiguous_words', 'yo_fold_requires_context', {
      word: w, expectedType: 'no_change', ambiguous: true,
      rationale: 'Без правого контекста нельзя выбрать е/ё форму; ошибка или словоформа неоднозначны.'
    })),
  // Context fragment minimal pairs
  ...[
    ['что', 'бы'], ['то', 'же'], ['за', 'то'], ['при', 'том'], ['по', 'этому'],
    ['от', 'того'], ['на', 'счёт'], ['в', 'виду'], ['не', 'смотря'], ['и', 'так'],
    ['в', 'начале'], ['на', 'встречу'], ['в', 'следствии'], ['по', 'чему'],
    ['за', 'чем'], ['от', 'чего'], ['при', 'чём'], ['на', 'столько'], ['в', 'место'],
    ['на', 'подобие']
  ].map(([p, w]) => makeCase('context_ambiguous_words', 'minimal_pair_needs_right_context', {
    word: w, prevWord: p, expectedType: 'no_change', ambiguous: true,
    rationale: 'Слитное/раздельное написание зависит от правого контекста и структуры фразы.'
  })),
  // Slang/chat contractions of questionable status
  ...['чо', 'чё', 'кароч', 'канеш', 'наверн', 'мож', 'здаров', 'дарова', 'океюшки', 'нормально?']
    .filter((w) => !/\?/.test(w))
    .map((w) => makeCase('colloquial_slang', 'slang_vs_typo_boundary', {
      word: w, expectedType: 'no_change', ambiguous: true,
      rationale: 'Разговорное сокращение может считаться намеренным сленгом или опечаткой.'
    })),
  // Accepted spelling variants
  ...['матрас', 'матрац', 'ноль', 'нуль', 'тоннель', 'туннель', 'калоша', 'галоша',
    'бриллиант', 'брильянт', 'фортепиано', 'фортепьяно', 'риелтор', 'риэлтор',
    'офлайн', 'оффлайн', 'блогер', 'блоггер']
    .map((w) => makeCase('common_typos', 'accepted_spelling_variant', {
      word: w, expectedType: 'no_change', ambiguous: true,
      rationale: 'Оба варианта написания закреплены словарями/употребительны; исправление неоднозначно.'
    })),
  // Proper names homonymous with common nouns
  ...['Роза', 'Вера', 'Надежда', 'Любовь', 'Роман', 'Лев', 'Марк', 'Майя', 'Лилия', 'Аглая']
    .map((w) => makeCase('correct_no_change', 'proper_name_vs_common_noun', {
      word: w, expectedType: 'no_change', ambiguous: true,
      rationale: 'Имя собственное совпадает с нарицательным словом; без контекста регистр может быть намеренным.'
    })),
  // Brand/transliteration case preference
  ...['гугл', 'яндекс', 'телеграм', 'ватсап', 'тикток', 'ютуб']
    .map((w) => makeCase('anglicisms_brands', 'brand_capitalization_preference', {
      word: w, expectedType: 'no_change', ambiguous: true,
      rationale: 'Кириллическая транслитерация бренда допустима в разговорном тексте; нормализация к латинице/регистру спорна.'
    }))
];

// -------------------- selection & output --------------------
function buildPools() {
  return {
    common_typos_pos: buildCommonTyposPos(),
    common_typos_neg: buildCuratedNeg(CURATED_TRICKY_COMMON, 'common_typos', 'valid_tricky_word'),
    missing_neg: buildCuratedNeg(CURATED_TRICKY_MISSING, 'missing_transposed_letters', 'valid_tricky_word'),
    adjacent_pos: buildAdjacentKeyPos(),
    adjacent_neg: buildAdjacentKeyNeg(),
    doubled_pos: buildDoubledPos(),
    doubled_neg: buildDoubledNeg(),
    colloquial_pos: buildColloquialPos(),
    colloquial_neg: buildSlangNeg(),
    technical_pos: buildTechPos(),
    technical_neg: buildTechNeg(),
    anglicisms_pos: buildAnglicismsPos(),
    anglicisms_neg: buildAnglicismsNeg(),
    morph_pos: buildMorphPos(),
    morph_neg: buildMorphNeg(),
    joined_pos: buildJoinedPos(),
    joined_neg: buildJoinedNeg(),
    layout_pos: buildMixedLayoutPos(),
    layout_neg: buildMixedLayoutNeg(),
    context_pos: buildContextPos(),
    context_neg: buildContextNeg(),
    correct_neg: buildCorrectNoChange()
  };
}

const STRICT_PLAN = [
  { category: 'common_typos', posPool: 'common_typos_pos', negPool: 'common_typos_neg', pos: 85, neg: 45 },
  { category: 'missing_transposed_letters', posPool: null, negPool: 'missing_neg', pos: 95, neg: 40 },
  { category: 'adjacent_key_errors', posPool: 'adjacent_pos', negPool: 'adjacent_neg', pos: 95, neg: 40 },
  { category: 'doubled_letters', posPool: 'doubled_pos', negPool: 'doubled_neg', pos: 85, neg: 50 },
  { category: 'colloquial_slang', posPool: 'colloquial_pos', negPool: 'colloquial_neg', pos: 30, neg: 100 },
  { category: 'technical_vocabulary', posPool: 'technical_pos', negPool: 'technical_neg', pos: 50, neg: 80 },
  { category: 'anglicisms_brands', posPool: 'anglicisms_pos', negPool: 'anglicisms_neg', pos: 35, neg: 95 },
  { category: 'russian_morphology', posPool: 'morph_pos', negPool: 'morph_neg', pos: 65, neg: 65 },
  { category: 'joined_split_words', posPool: 'joined_pos', negPool: 'joined_neg', pos: 65, neg: 65 },
  { category: 'mixed_layout', posPool: 'layout_pos', negPool: 'layout_neg', pos: 65, neg: 65 },
  { category: 'context_ambiguous_words', posPool: 'context_pos', negPool: 'context_neg', pos: 35, neg: 95 },
  { category: 'correct_no_change', posPool: null, negPool: 'correct_neg', pos: 0, neg: 135 }
];

const HOLDOUT_PLAN = [
  { category: 'common_typos', posPool: 'common_typos_pos', negPool: 'common_typos_neg', pos: 15, neg: 10 },
  { category: 'missing_transposed_letters', posPool: null, negPool: 'missing_neg', pos: 17, neg: 8 },
  { category: 'adjacent_key_errors', posPool: 'adjacent_pos', negPool: 'adjacent_neg', pos: 17, neg: 8 },
  { category: 'doubled_letters', posPool: 'doubled_pos', negPool: 'doubled_neg', pos: 15, neg: 10 },
  { category: 'colloquial_slang', posPool: 'colloquial_pos', negPool: 'colloquial_neg', pos: 5, neg: 20 },
  { category: 'technical_vocabulary', posPool: 'technical_pos', negPool: 'technical_neg', pos: 10, neg: 15 },
  { category: 'anglicisms_brands', posPool: 'anglicisms_pos', negPool: 'anglicisms_neg', pos: 7, neg: 18 },
  { category: 'russian_morphology', posPool: 'morph_pos', negPool: 'morph_neg', pos: 12, neg: 13 },
  { category: 'joined_split_words', posPool: 'joined_pos', negPool: 'joined_neg', pos: 12, neg: 13 },
  { category: 'mixed_layout', posPool: 'layout_pos', negPool: 'layout_neg', pos: 12, neg: 13 },
  { category: 'context_ambiguous_words', posPool: 'context_pos', negPool: 'context_neg', pos: 7, neg: 18 },
  { category: 'correct_no_change', posPool: null, negPool: 'correct_neg', pos: 0, neg: 25 }
];

function selectFromPools(pools, pool, need, used, opts) {
  const selected = [];
  if (!pool || need <= 0) return selected;
  const candidates = pools[pool] || [];
  // Interleave subcategories deterministically so every category is diverse
  // and does not collapse to a single subcategory.
  const groups = new Map();
  for (const c of candidates) {
    const key = c.subcategory || 'default';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const groupKeys = [...groups.keys()].sort();
  for (const key of groupKeys) groups.set(key, shuffleStable(groups.get(key), 'sel|' + pool + '|' + key));
  const ordered = [];
  let remaining = true;
  for (let round = 0; remaining; round += 1) {
    remaining = false;
    for (const key of groupKeys) {
      const g = groups.get(key);
      if (round < g.length) {
        ordered.push(g[round]);
        remaining = true;
      }
    }
  }
  const selectedPos = opts && opts.positive;
  for (const c of ordered) {
    if (selected.length >= need) break;
    if (c.category && opts.category && c.category !== opts.category) continue;
    const idKey = scenarioKey(c);
    const wkey = lc(c.word);
    if (used.keys.has(idKey)) continue;
    if (used.words.has(wkey)) continue;
    if (selectedPos !== undefined && (c.expectedType === 'correct') !== Boolean(selectedPos)) continue;
    used.keys.add(idKey);
    used.words.add(wkey);
    selected.push(JSON.parse(JSON.stringify(c)));
  }
  return selected;
}

function generateSet(plan, pools, used, prefix, opts) {
  const out = [];
  const stats = [];
  for (const row of plan) {
    const addedPos = selectFromPools(pools, row.posPool, row.pos, used, { category: row.category, positive: true });
    const addedNeg = selectFromPools(pools, row.negPool, row.neg, used, { category: row.category, positive: false });
    // For missing_transposed_letters positives are stored under a custom key assembled in buildPools
    out.push(...addedPos, ...addedNeg);
    stats.push({ category: row.category, wantPos: row.pos, gotPos: addedPos.length, wantNeg: row.neg, gotNeg: addedNeg.length });
  }
  // ids are assigned after ordering
  out.sort((a, b) => {
    const ci = plan.findIndex((p) => p.category === a.category) - plan.findIndex((p) => p.category === b.category);
    if (ci !== 0) return ci;
    if (a.expectedType !== b.expectedType) return a.expectedType === 'correct' ? -1 : 1;
    return a.subcategory.localeCompare(b.subcategory) || a.word.localeCompare(b.word);
  });
  out.forEach((c, i) => {
    c.id = `${prefix}-${String(i + 1).padStart(4, '0')}`;
    delete c.ambiguous;
  });
  return { cases: out, stats };
}

function main() {
  const pools = buildPools();
  // missing_transposed positives are generated ad hoc into their own pool
  pools.missing_pos = buildMissingTransposedPos();
  // patch plan rows with posPool missing
  for (const row of STRICT_PLAN) {
    if (row.category === 'missing_transposed_letters' && !row.posPool) row.posPool = 'missing_pos';
  }
  for (const row of HOLDOUT_PLAN) {
    if (row.category === 'missing_transposed_letters' && !row.posPool) row.posPool = 'missing_pos';
  }

  // Diagnostics on pool sizes
  for (const [k, v] of Object.entries(pools)) {
    if (k.endsWith('_pos') || k.endsWith('_neg')) {
      if (!Array.isArray(v) || v.length < 20) console.log(`[pool] ${k}: ${Array.isArray(v) ? v.length : typeof v}`);
    }
  }

  // Research strict selection
  const usedResearch = { keys: new Set(), words: new Set(), expectedTokens: new Set() };
  const researchStrict = generateSet(STRICT_PLAN, pools, usedResearch, 'rc');
  if (researchStrict.stats.some((s) => s.gotPos < s.wantPos || s.gotNeg < s.wantNeg)) {
    console.error('INSUFFICIENT RESEARCH POOL:', JSON.stringify(researchStrict.stats, null, 2));
    process.exitCode = 1;
  }

  // Research ambiguous examples (kept separately, excluded from strict metrics).
  // Filter out any example whose input word already appears in existing controls or
  // in the strict research set, so the new suite has zero input-word overlap.
  const strictWordSet = new Set(researchStrict.cases.map((c) => lc(c.word)));
  const ambiguous = AMBIGUOUS_CASES
    .filter((c) => !isBlockedWord(lc(c.word)) && !strictWordSet.has(lc(c.word)))
    .map((c, i) => ({
      ...JSON.parse(JSON.stringify(c)),
      id: `rc-amb-${String(i + 1).padStart(3, '0')}`
    }));

  // Holdout selection uses fresh used set but blocks research input words & expected tokens
  const usedHoldout = {
    keys: new Set(usedResearch.keys),
    words: new Set(usedResearch.words),
    expectedTokens: new Set(usedResearch.expectedTokens)
  };
  for (const c of ambiguous) {
    usedHoldout.words.add(lc(c.word));
    usedHoldout.keys.add(scenarioKey(c));
    if (c.expectedType === 'correct') for (const t of tokensOf(c.expected)) usedHoldout.expectedTokens.add(t);
  }
  const holdout = generateSet(HOLDOUT_PLAN, pools, usedHoldout, 'ho');
  if (holdout.stats.some((s) => s.gotPos < s.wantPos || s.gotNeg < s.wantNeg)) {
    console.error('INSUFFICIENT HOLDOUT POOL:', JSON.stringify(holdout.stats, null, 2));
    process.exitCode = 1;
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const researchDoc = {
    schemaVersion: 1,
    name: 'autocorrect-quality-research',
    description: 'Independent autocorrect quality audit set. Ambiguous examples are flagged and excluded from strict metrics.',
    generatedBy: 'research/autocorrect-quality/tools/build_datasets.js',
    strictPlan: STRICT_PLAN.map((r) => ({ category: r.category, positives: r.pos, negatives: r.neg })),
    strictStats: researchStrict.stats,
    cases: researchStrict.cases,
    ambiguousCases: ambiguous
  };
  const holdoutDoc = {
    schemaVersion: 1,
    name: 'autocorrect-quality-holdout-closed',
    description: 'Closed holdout not used for tuning, parameter selection or recommendations. Run only for final validation.',
    generatedBy: 'research/autocorrect-quality/tools/build_datasets.js',
    strictPlan: HOLDOUT_PLAN.map((r) => ({ category: r.category, positives: r.pos, negatives: r.neg })),
    cases: holdout.cases
  };
  fs.writeFileSync(path.join(DATA_DIR, 'research_cases.json'), JSON.stringify(researchDoc, null, 2) + '\n');
  fs.writeFileSync(path.join(DATA_DIR, 'holdout_cases.json'), JSON.stringify(holdoutDoc, null, 2) + '\n');

  const totalResearchStrict = researchStrict.cases.length;
  const totalResNeg = researchStrict.cases.filter((c) => c.expectedType === 'no_change').length;
  const totalResPos = totalResearchStrict - totalResNeg;
  const totalHoldNeg = holdout.cases.filter((c) => c.expectedType === 'no_change').length;
  console.log('Research strict:', totalResearchStrict, `(pos=${totalResPos}, neg=${totalResNeg}, negShare=${((totalResNeg / totalResearchStrict) * 100).toFixed(1)}%)`, 'ambiguous:', ambiguous.length);
  console.log('Research category stats:', JSON.stringify(researchStrict.stats));
  console.log('Holdout:', holdout.cases.length, `(neg=${totalHoldNeg}, negShare=${((totalHoldNeg / holdout.cases.length) * 100).toFixed(1)}%)`);
  console.log('Holdout category stats:', JSON.stringify(holdout.stats));
}

if (require.main === module) main();
