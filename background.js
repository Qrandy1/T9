'use strict';

const RU_DICT_PATH = 'data/ru_50k.txt';
const EN_DICT_PATH = 'data/en_50k.txt';
const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
const BUCKET1_CAP = 32;
const MIN_AUTOCORRECT_LEN = 3;

const RU_WORD_RE = /^[а-яё]{2,}$/;
const EN_WORD_RE = /^[a-z]{2,}$/;

// Карта конвертации раскладок QWERTY <-> ЙЦУКЕН для букв.
const EN_TO_RU_MAP = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з',
  a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л', l: 'д',
  z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь'
};
const RU_TO_EN_MAP = Object.fromEntries(
  Object.entries(EN_TO_RU_MAP).map(([en, ru]) => [ru, en])
);

// Физические координаты клавиш (ряд, колонка со сдвигом рядов) для оценки близости опечаток.
const EN_KEY_POS = buildKeyboardPositions(['qwertyuiop', 'asdfghjkl', 'zxcvbnm']);
const RU_KEY_POS = buildKeyboardPositions(['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю']);
RU_KEY_POS['ё'] = RU_KEY_POS['е'];

let indexPromise = null;
let searchIndex = null;

function buildKeyboardPositions(rows) {
  const pos = Object.create(null);
  const offsets = [0, 0.25, 0.75];
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r];
    const offset = offsets[r] || 0;
    for (let c = 0; c < row.length; c += 1) {
      pos[row[c]] = [r, c + offset];
    }
  }
  return pos;
}

function getKeyDistance(chA, chB, isRu) {
  const map = isRu ? RU_KEY_POS : EN_KEY_POS;
  const pA = map[chA];
  const pB = map[chB];
  if (!pA || !pB) return 5;
  return Math.hypot(pA[0] - pB[0], pA[1] - pB[1]);
}

function normalizeForSearch(str) {
  return str.indexOf('ё') === -1 ? str : str.replace(/ё/g, 'е');
}

function addToIndexMap(map, key, idx) {
  const existing = map.get(key);
  if (existing === undefined) {
    map.set(key, idx);
  } else if (typeof existing === 'number') {
    map.set(key, [existing, idx]);
  } else {
    existing.push(idx);
  }
}

function parseDictionaryText(text, pattern, wordMap) {
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    const sepIdx = rawLine.lastIndexOf(' ');
    if (sepIdx <= 0) continue;

    const word = rawLine.slice(0, sepIdx).trim().toLowerCase();
    if (!pattern.test(word)) continue;

    const freq = Number(rawLine.slice(sepIdx + 1));
    if (!Number.isFinite(freq) || freq <= 0) continue;

    const prevFreq = wordMap.get(word);
    if (prevFreq === undefined || freq > prevFreq) {
      wordMap.set(word, freq);
    }
  }
}

function buildSearchIndex(wordMap) {
  const entries = Array.from(wordMap.entries());
  // Сортируем один раз по убыванию частотности.
  entries.sort((a, b) => b[1] - a[1]);

  const totalWords = entries.length;
  const words = new Array(totalWords);
  const norms = new Array(totalWords);
  const freqs = new Float64Array(totalWords);

  const buckets1 = new Map();
  const buckets2 = new Map();
  const buckets3 = new Map();
  const normToIndices = new Map();
  const del1Map = new Map();

  for (let i = 0; i < totalWords; i += 1) {
    const word = entries[i][0];
    const norm = normalizeForSearch(word);
    words[i] = word;
    norms[i] = norm;
    freqs[i] = entries[i][1];

    addToIndexMap(normToIndices, norm, i);

    const p1 = norm[0];
    let b1 = buckets1.get(p1);
    if (!b1) {
      b1 = [];
      buckets1.set(p1, b1);
    }
    if (b1.length < BUCKET1_CAP) {
      b1.push(i);
    }

    const p2 = norm.slice(0, 2);
    let b2 = buckets2.get(p2);
    if (!b2) {
      b2 = [];
      buckets2.set(p2, b2);
    }
    b2.push(i);

    if (norm.length >= 3) {
      const p3 = norm.slice(0, 3);
      let b3 = buckets3.get(p3);
      if (!b3) {
        b3 = [];
        buckets3.set(p3, b3);
      }
      b3.push(i);
    }

    // SymSpell индекс удалений с дистанцией 1 (пропускаем дубликаты подряд идущих букв).
    for (let j = 0; j < norm.length; j += 1) {
      if (j > 0 && norm[j] === norm[j - 1]) continue;
      const delKey = norm.slice(0, j) + norm.slice(j + 1);
      addToIndexMap(del1Map, delKey, i);
    }
  }

  return {
    totalWords,
    words,
    norms,
    freqs,
    buckets1,
    buckets2,
    buckets3,
    normToIndices,
    del1Map
  };
}

async function loadDictionaries() {
  const startedAt = performance.now();

  const [ruResponse, enResponse] = await Promise.all([
    fetch(chrome.runtime.getURL(RU_DICT_PATH)),
    fetch(chrome.runtime.getURL(EN_DICT_PATH))
  ]);

  if (!ruResponse.ok || !enResponse.ok) {
    throw new Error(
      `Failed to fetch dictionaries: RU=${ruResponse.status}, EN=${enResponse.status}`
    );
  }

  const [ruText, enText] = await Promise.all([ruResponse.text(), enResponse.text()]);

  const wordMap = new Map();
  parseDictionaryText(ruText, RU_WORD_RE, wordMap);
  const ruCount = wordMap.size;
  parseDictionaryText(enText, EN_WORD_RE, wordMap);
  const enCount = wordMap.size - ruCount;

  searchIndex = buildSearchIndex(wordMap);
  searchIndex.ruWords = ruCount;
  searchIndex.enWords = enCount;
  searchIndex.loadTimeMs = performance.now() - startedAt;

  console.info(
    `[RU/EN T9] Индекс готов: ${searchIndex.totalWords} слов (RU: ${ruCount}, EN: ${enCount}), SymSpell ключей: ${searchIndex.del1Map.size}, за ${searchIndex.loadTimeMs.toFixed(1)} мс`
  );

  return searchIndex;
}

function ensureIndexReady() {
  if (searchIndex) {
    return Promise.resolve(searchIndex);
  }
  if (!indexPromise) {
    indexPromise = loadDictionaries().catch((err) => {
      indexPromise = null;
      throw err;
    });
  }
  return indexPromise;
}

function getBucketItems(map, key) {
  const val = map.get(key);
  if (val === undefined) return null;
  return typeof val === 'number' ? [val] : val;
}

function collectPrefixMatches(index, normPrefix, lowerPrefix, limit) {
  const len = normPrefix.length;
  let candidates;
  if (len === 1) {
    candidates = index.buckets1.get(normPrefix);
  } else if (len === 2) {
    candidates = index.buckets2.get(normPrefix);
  } else {
    candidates = index.buckets3.get(normPrefix.slice(0, 3));
  }

  const results = [];
  let bestFreq = 0;

  if (candidates) {
    const needPrefixCheck = len > 3;
    for (let i = 0; i < candidates.length; i += 1) {
      const idx = candidates[i];
      if (needPrefixCheck && !index.norms[idx].startsWith(normPrefix)) {
        continue;
      }
      const word = index.words[idx];
      if (word === lowerPrefix) {
        continue;
      }
      if (results.length === 0) {
        bestFreq = index.freqs[idx];
      }
      results.push(word);
      if (results.length >= limit) {
        break;
      }
    }
  }

  return { words: results, bestFreq };
}

function convertLayout(word, toRussian) {
  const map = toRussian ? EN_TO_RU_MAP : RU_TO_EN_MAP;
  let out = '';
  for (let i = 0; i < word.length; i += 1) {
    const mapped = map[word[i]];
    if (!mapped) return null;
    out += mapped;
  }
  return out;
}

function classifySameLengthEdit(query, target) {
  let diff0 = -1;
  let diff1 = -1;

  for (let i = 0; i < query.length; i += 1) {
    if (query[i] !== target[i]) {
      if (diff0 === -1) {
        diff0 = i;
      } else if (diff1 === -1) {
        diff1 = i;
      } else {
        return null;
      }
    }
  }

  if (diff0 !== -1 && diff1 === -1) {
    return {
      kind: 'sub',
      pos: diff0,
      charA: query[diff0],
      charB: target[diff0]
    };
  }

  if (
    diff1 === diff0 + 1 &&
    query[diff0] === target[diff1] &&
    query[diff1] === target[diff0]
  ) {
    return {
      kind: 'transpose',
      pos: diff0
    };
  }

  return null;
}

function findFuzzyAndLayoutCandidates(index, lowerQuery, normQuery, bestPrefixFreq) {
  if (normQuery.length < MIN_AUTOCORRECT_LEN) {
    return { autocorrect: null, extras: [] };
  }

  // Строгое правило: слово уже есть в словаре — никогда не заменяем.
  if (index.normToIndices.has(normQuery)) {
    return { autocorrect: null, extras: [] };
  }

  const isRu = /^[а-я]+$/.test(normQuery);
  const isEn = !isRu && /^[a-z]+$/.test(normQuery);
  if (!isRu && !isEn) {
    return { autocorrect: null, extras: [] };
  }

  // 1. Проверка забытой раскладки (QWERTY <-> ЙЦУКЕН).
  const converted = convertLayout(lowerQuery, isEn);
  let layoutWord = null;
  let layoutPrefixWords = [];

  if (converted) {
    const convNorm = normalizeForSearch(converted);
    const exactLayoutIndices = getBucketItems(index.normToIndices, convNorm);
    if (exactLayoutIndices && exactLayoutIndices.length > 0) {
      const idx = exactLayoutIndices[0];
      layoutWord = {
        word: index.words[idx],
        freq: index.freqs[idx],
        reason: 'layout'
      };
    } else if (bestPrefixFreq === 0) {
      const layoutPrefixes = collectPrefixMatches(index, convNorm, converted, 4);
      layoutPrefixWords = layoutPrefixes.words;
    }
  }

  // 2. SymSpell поиск опечаток (дистанция 1 + перестановка соседних букв).
  const seen = new Set();
  const fuzzyCandidates = [];

  function evaluateCandidate(idx, kind, detail) {
    if (seen.has(idx)) return;
    seen.add(idx);

    const freq = index.freqs[idx];
    let bonus = 0;

    if (kind === 'sub') {
      const dist = getKeyDistance(detail.charA, detail.charB, isRu);
      if (dist <= 1.45) {
        bonus = 3.0;
      } else if (dist <= 2.3) {
        bonus = 1.0;
      } else {
        if (freq < 5000) return;
        bonus = -1.5;
      }
      if (detail.pos > 0) bonus += 0.5;
    } else if (kind === 'transpose') {
      bonus = 2.6 + (detail.pos > 0 ? 0.4 : 0);
    } else if (kind === 'omit') {
      bonus = detail.doubled ? 2.4 : 1.6;
    } else if (kind === 'insert') {
      bonus = detail.adjacent ? 2.4 : 1.0;
    }

    if (freq < 200 && bonus < 2.0) return;

    fuzzyCandidates.push({
      word: index.words[idx],
      freq,
      score: Math.log10(freq + 1) + bonus
    });
  }

  // а) Пропуск 1 буквы пользователем (ищем среди слов длины L + 1).
  const omitMatches = getBucketItems(index.del1Map, normQuery);
  if (omitMatches) {
    for (let i = 0; i < omitMatches.length; i += 1) {
      const idx = omitMatches[i];
      const w = index.norms[idx];
      let doubled = false;
      for (let k = 0; k < w.length; k += 1) {
        if (w.slice(0, k) + w.slice(k + 1) === normQuery) {
          if ((k > 0 && w[k] === w[k - 1]) || (k + 1 < w.length && w[k] === w[k + 1])) {
            doubled = true;
          }
          break;
        }
      }
      evaluateCandidate(idx, 'omit', { doubled });
    }
  }

  // б) Лишняя 1 буква или замена 1 буквы в запросе.
  for (let i = 0; i < normQuery.length; i += 1) {
    if (i > 0 && normQuery[i] === normQuery[i - 1]) continue;
    const sub = normQuery.slice(0, i) + normQuery.slice(i + 1);

    const insertMatches = getBucketItems(index.normToIndices, sub);
    if (insertMatches) {
      const ch = normQuery[i];
      const left = i > 0 ? normQuery[i - 1] : null;
      const right = i + 1 < normQuery.length ? normQuery[i + 1] : null;
      const adjacent =
        (left !== null && (left === ch || getKeyDistance(ch, left, isRu) <= 1.45)) ||
        (right !== null && (right === ch || getKeyDistance(ch, right, isRu) <= 1.45));

      for (let m = 0; m < insertMatches.length; m += 1) {
        evaluateCandidate(insertMatches[m], 'insert', { adjacent });
      }
    }

    const subMatches = getBucketItems(index.del1Map, sub);
    if (subMatches) {
      for (let m = 0; m < subMatches.length; m += 1) {
        const idx = subMatches[m];
        const target = index.norms[idx];
        if (target.length !== normQuery.length || target === normQuery) continue;
        const edit = classifySameLengthEdit(normQuery, target);
        if (edit) {
          evaluateCandidate(idx, edit.kind, edit);
        }
      }
    }
  }

  // в) Перестановка двух соседних букв.
  for (let i = 0; i < normQuery.length - 1; i += 1) {
    if (normQuery[i] === normQuery[i + 1]) continue;
    const swapped =
      normQuery.slice(0, i) + normQuery[i + 1] + normQuery[i] + normQuery.slice(i + 2);
    const transMatches = getBucketItems(index.normToIndices, swapped);
    if (transMatches) {
      for (let m = 0; m < transMatches.length; m += 1) {
        evaluateCandidate(transMatches[m], 'transpose', { pos: i });
      }
    }
  }

  fuzzyCandidates.sort((a, b) => b.score - a.score);

  let autocorrect = null;
  const bestFuzzy = fuzzyCandidates[0] || null;

  if (layoutWord) {
    // Если слово в неправильной раскладке даёт реальное слово (и оно не слабее случайной опечатки), выбираем раскладку.
    if (!bestFuzzy || layoutWord.freq >= bestFuzzy.freq * 0.25) {
      autocorrect = { word: layoutWord.word, reason: 'layout', freq: layoutWord.freq };
    }
  }

  if (!autocorrect && bestFuzzy) {
    // Если набранное является началом частотного слова (напр., "прог" -> "программа"),
    // автозаменяем по пробелу только если опечаточный вариант кратно популярнее (напр., "teh" -> "the").
    if (bestPrefixFreq === 0 || bestFuzzy.freq >= bestPrefixFreq * 10) {
      autocorrect = { word: bestFuzzy.word, reason: 'typo', freq: bestFuzzy.freq };
    }
  }

  const extras = [];
  for (let i = 0; i < fuzzyCandidates.length && extras.length < DEFAULT_LIMIT; i += 1) {
    extras.push(fuzzyCandidates[i].word);
  }
  for (let i = 0; i < layoutPrefixWords.length && extras.length < DEFAULT_LIMIT; i += 1) {
    if (!extras.includes(layoutPrefixWords[i])) {
      extras.push(layoutPrefixWords[i]);
    }
  }

  return { autocorrect, extras };
}

function querySuggestions(index, rawPrefix, requestedLimit, allowAutocorrect) {
  const startedAt = performance.now();
  const limit = Math.min(Math.max(Number(requestedLimit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const lowerQuery = String(rawPrefix || '').trim().toLowerCase();

  if (!lowerQuery) {
    return {
      ok: true,
      suggestions: [],
      autocorrect: null,
      autocorrectReason: null,
      tookMs: performance.now() - startedAt,
      totalWords: index.totalWords
    };
  }

  const normQuery = normalizeForSearch(lowerQuery);
  const prefixRes = collectPrefixMatches(index, normQuery, lowerQuery, limit);

  let autocorrect = null;
  let extras = [];

  if (allowAutocorrect !== false && normQuery.length >= MIN_AUTOCORRECT_LEN) {
    const fuzzyRes = findFuzzyAndLayoutCandidates(
      index,
      lowerQuery,
      normQuery,
      prefixRes.bestFreq
    );
    autocorrect = fuzzyRes.autocorrect;
    extras = fuzzyRes.extras;
  }

  const merged = [];
  const added = new Set();

  if (autocorrect) {
    merged.push(autocorrect.word);
    added.add(autocorrect.word);
  }

  for (let i = 0; i < prefixRes.words.length && merged.length < limit; i += 1) {
    const w = prefixRes.words[i];
    if (!added.has(w)) {
      merged.push(w);
      added.add(w);
    }
  }

  for (let i = 0; i < extras.length && merged.length < limit; i += 1) {
    const w = extras[i];
    if (!added.has(w)) {
      merged.push(w);
      added.add(w);
    }
  }

  return {
    ok: true,
    suggestions: merged,
    autocorrect: autocorrect ? autocorrect.word : null,
    autocorrectReason: autocorrect ? autocorrect.reason : null,
    tookMs: performance.now() - startedAt,
    totalWords: index.totalWords
  };
}

function queryAutocorrectOnly(index, rawWord) {
  const startedAt = performance.now();
  const lowerQuery = String(rawWord || '').trim().toLowerCase();

  if (lowerQuery.length < MIN_AUTOCORRECT_LEN) {
    return { ok: true, autocorrect: null, autocorrectReason: null, tookMs: performance.now() - startedAt };
  }

  const normQuery = normalizeForSearch(lowerQuery);
  if (index.normToIndices.has(normQuery)) {
    return { ok: true, autocorrect: null, autocorrectReason: null, tookMs: performance.now() - startedAt };
  }

  const prefixRes = collectPrefixMatches(index, normQuery, lowerQuery, 1);
  const fuzzyRes = findFuzzyAndLayoutCandidates(index, lowerQuery, normQuery, prefixRes.bestFreq);

  return {
    ok: true,
    autocorrect: fuzzyRes.autocorrect ? fuzzyRes.autocorrect.word : null,
    autocorrectReason: fuzzyRes.autocorrect ? fuzzyRes.autocorrect.reason : null,
    tookMs: performance.now() - startedAt
  };
}

// Слушатель регистрируется синхронно на верхнем уровне для корректного пробуждения в MV3.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') {
    return false;
  }

  if (message.type === 'T9_QUERY') {
    ensureIndexReady()
      .then((index) => {
        sendResponse(
          querySuggestions(index, message.prefix, message.limit, message.allowAutocorrect)
        );
      })
      .catch((err) => {
        console.error('[RU/EN T9] Ошибка поиска:', err);
        sendResponse({ ok: false, suggestions: [], autocorrect: null, tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_AUTOCORRECT') {
    ensureIndexReady()
      .then((index) => {
        sendResponse(queryAutocorrectOnly(index, message.word));
      })
      .catch((err) => {
        sendResponse({ ok: false, autocorrect: null, tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_STATS') {
    ensureIndexReady()
      .then((index) => {
        sendResponse({
          ok: true,
          totalWords: index.totalWords,
          ruWords: index.ruWords,
          enWords: index.enWords,
          del1Keys: index.del1Map.size,
          loadTimeMs: index.loadTimeMs
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  return false;
});

ensureIndexReady().catch((err) => {
  console.error('[RU/EN T9] Не удалось загрузить словари при старте:', err);
});
