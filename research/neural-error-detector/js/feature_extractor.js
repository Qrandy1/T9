/* Pure-JS 36-feature extractor for the Neural Error Detector hybrid model.
 *
 * Mirrors ned/features.py without Python at inference time.  The extractor
 * consumes a compact dictionary index built from T9's existing read-only
 * dictionary files; a browser can build the same index from those assets.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.T9FeatureExtractor = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const FEATURE_NAMES = [
    'length', 'script_ru_ratio', 'script_en_ratio', 'is_mixed_script',
    'has_digit', 'has_upper', 'has_internal_upper', 'is_titlecase',
    'is_all_upper', 'has_hyphen', 'has_other_sep', 'vowel_ratio',
    'max_char_run', 'has_double_char', 'has_triple_char', 'known_whole',
    'known_ratio_segments', 'segment_count', 'unknown_segment_count',
    'in_ru_dict', 'in_en_dict', 'in_modern_or_slang', 'whole_freq_log',
    'max_seg_freq_log', 'layout_fix_valid', 'layout_fix_best_freq_log',
    'edit1_possible', 'edit1_best_freq_log', 'edit1_candidate_count_log',
    'deletion_fix_valid', 'deletion_fix_best_freq_log',
    'transposition_fix_valid', 'transposition_fix_best_freq_log',
    'neighbor_fix_valid', 'neighbor_fix_best_freq_log', 'neighbor_fix_count_log',
  ];

  const RU_ALPHABET = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';
  const EN_ALPHABET = 'abcdefghijklmnopqrstuvwxyz';
  const RU_SET = new Set(RU_ALPHABET);
  const EN_SET = new Set(EN_ALPHABET);
  const VOWELS = new Set('аеёиоуыэюяaeiouy'.split(''));

  const QWERTY_TO_RU = {
    '`': 'ё', q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з',
    '[': 'х', ']': 'ъ', a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л', l: 'д',
    ';': 'ж', "'": 'э', z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь', ',': 'б', '.': 'ю',
    '/': '.',
  };
  const RU_TO_QWERTY = {};
  for (const [k, v] of Object.entries(QWERTY_TO_RU)) RU_TO_QWERTY[v] = k;

  const ROWS = [
    ['`1234567890-=', 0.0],
    ['qwertyuiop[]', 0.5],
    ['asdfghjkl;\'', 0.75],
    ['zxcvbnm,./', 1.25],
  ];
  const POS = {};
  for (let r = 0; r < ROWS.length; r += 1) {
    const [row, offset] = ROWS[r];
    for (let c = 0; c < row.length; c += 1) POS[row[c]] = [offset + c, r];
  }
  const QWERTY_NEIGHBORS = {};
  for (const ch of Object.keys(POS)) {
    const [x, y] = POS[ch];
    const neigh = [];
    for (const other of Object.keys(POS)) {
      if (other === ch) continue;
      const [ox, oy] = POS[other];
      const dist = Math.hypot(ox - x, oy - y);
      if (dist <= 1.2) neigh.push([dist, other]);
    }
    neigh.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
    QWERTY_NEIGHBORS[ch] = neigh.map((p) => p[1]);
  }
  const EN_NEIGHBORS = {};
  for (const ch of EN_ALPHABET) EN_NEIGHBORS[ch] = (QWERTY_NEIGHBORS[ch] || []).filter((n) => EN_SET.has(n));
  const RU_NEIGHBORS = {};
  for (const ru of RU_ALPHABET) {
    const key = RU_TO_QWERTY[ru];
    const list = [];
    if (key) {
      for (const q of QWERTY_NEIGHBORS[key] || []) {
        const candidate = QWERTY_TO_RU[q];
        if (candidate && RU_SET.has(candidate) && candidate !== ru && !list.includes(candidate)) list.push(candidate);
      }
    }
    RU_NEIGHBORS[ru] = list;
  }
  for (const [a, b] of [
    ['ё', 'е'], ['е', 'ё'], ['ё', 'й'], ['й', 'ё'], ['ё', 'ъ'], ['ъ', 'ё'],
    ['ъ', 'ь'], ['ь', 'ъ'], ['й', 'и'], ['и', 'й'], ['щ', 'ш'], ['ш', 'щ'],
  ]) {
    if (!RU_NEIGHBORS[a].includes(b)) RU_NEIGHBORS[a].push(b);
  }

  function isRuLetter(ch) {
    return typeof ch === 'string' && ch.length === 1 && RU_SET.has(ch.toLowerCase());
  }
  function isEnLetter(ch) {
    return typeof ch === 'string' && ch.length === 1 && EN_SET.has(ch.toLowerCase());
  }
  function isUpperChar(ch) {
    return ch !== ch.toLowerCase() && ch === ch.toUpperCase();
  }
  function isLowerChar(ch) {
    return ch !== ch.toUpperCase() && ch === ch.toLowerCase();
  }
  function isAlphaChar(ch) {
    return isRuLetter(ch) || isEnLetter(ch);
  }
  function foldYo(text) {
    return text.replace(/ё/g, 'е').replace(/Ё/g, 'Е');
  }
  function neighborsForChar(ch) {
    const low = ch.toLowerCase();
    let res = RU_NEIGHBORS[low] || EN_NEIGHBORS[low] || null;
    if (!res) return [];
    if (isUpperChar(ch)) res = res.map((c) => c.toUpperCase());
    return res.slice();
  }
  function alphabetForChar(ch) {
    return isRuLetter(ch) ? RU_ALPHABET : EN_ALPHABET;
  }
  function layoutConvert(token, direction) {
    const table = direction === 'ru_to_en' ? RU_TO_QWERTY : direction === 'en_to_ru' ? QWERTY_TO_RU : null;
    if (!table) throw new Error('unknown layout direction: ' + direction);
    let out = '';
    for (const ch of Array.from(token)) {
      const mapped = table[ch.toLowerCase()];
      if (mapped === undefined) out += ch;
      else if (isUpperChar(ch)) out += mapped.toUpperCase();
      else out += mapped;
    }
    return out;
  }

  function mergeMax(map, word, freq) {
    const prev = map.get(word);
    if (prev === undefined || freq > prev) map.set(word, freq);
  }

  function buildFeatureIndex(input) {
    const ruText = String(input.ruText || '');
    const enText = String(input.enText || '');
    const modernObj = input.modernJson ? JSON.parse(input.modernJson) : {};
    const slangObj = input.slangJson ? JSON.parse(input.slangJson) : {};

    function loadDict(text) {
      const out = new Map();
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.replace(/\n$/, '');
        if (!line) continue;
        const idx = line.lastIndexOf(' ');
        if (idx < 0) continue;
        const wordRaw = line.slice(0, idx);
        const freqStr = line.slice(idx + 1);
        const freq = Number(freqStr);
        if (!Number.isFinite(freq)) continue;
        let w = wordRaw.trim().toLowerCase();
        if (!w) continue;
        mergeMax(out, w, freq);
        if (w.includes('ё')) {
          const wf = foldYo(w);
          mergeMax(out, wf, freq);
        }
      }
      return out;
    }

    const ru = loadDict(ruText);
    const en = loadDict(enText);
    const modern = new Map();
    for (const lang of ['ru', 'en']) {
      const entries = modernObj[lang] || {};
      for (const [wraw, fraw] of Object.entries(entries)) {
        const lw = String(wraw).trim().toLowerCase();
        if (!lw) continue;
        const f = Number(fraw);
        if (!Number.isFinite(f)) continue;
        mergeMax(modern, lw, f);
        if (lw.includes('ё')) mergeMax(modern, foldYo(lw), f);
      }
    }
    const slang = new Map();
    for (const lang of ['ru', 'en']) {
      let items = slangObj[lang] || [];
      if (items && !Array.isArray(items) && typeof items === 'object') items = Object.keys(items);
      if (!Array.isArray(items)) continue;
      for (const wraw of items) {
        const lw = String(wraw).trim().toLowerCase();
        if (!lw) continue;
        mergeMax(slang, lw, 3000.0);
        if (lw.includes('ё')) mergeMax(slang, foldYo(lw), 3000.0);
      }
    }
    const known = new Map();
    for (const dict of [ru, en, modern, slang]) {
      for (const [w, f] of dict.entries()) mergeMax(known, w, f);
    }
    const delIndex = new Map();
    const topN = input.topEditWords === undefined ? 12000 : Number(input.topEditWords);
    for (const dict of [ru, en]) {
      const items = Array.from(dict.entries());
      items.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      for (const [word, freq] of items.slice(0, topN)) {
        if (word.length < 2 || word.length > 32) continue;
        const seenDel = new Set();
        for (let i = 0; i < word.length; i += 1) {
          const d = word.slice(0, i) + word.slice(i + 1);
          if (seenDel.has(d)) continue;
          seenDel.add(d);
          const prev = delIndex.get(d);
          if (prev === undefined) delIndex.set(d, [freq, 1]);
          else delIndex.set(d, [Math.max(prev[0], freq), Math.min(prev[1] + 1, 100000)]);
        }
      }
    }
    return { known, ru, en, modern, slang, delIndex };
  }

  function maxCharRun(token) {
    if (!token) return 0;
    let best = 1;
    let cur = 1;
    for (let i = 1; i < token.length; i += 1) {
      if (token[i].toLowerCase() === token[i - 1].toLowerCase()) {
        cur += 1;
        if (cur > best) best = cur;
      } else cur = 1;
    }
    return best;
  }

  class T9FeatureExtractor {
    constructor(index) {
      this.known = index.known;
      this.ru = index.ru;
      this.en = index.en;
      this.modern = index.modern;
      this.slang = index.slang;
      this.delIndex = index.delIndex;
    }

    knownFreq(term) {
      const low = String(term).toLowerCase();
      let freq = this.known.get(low);
      if (freq === undefined && low.includes('ё')) freq = this.known.get(foldYo(low));
      if (freq === undefined) {
        const inRu0 = this.ru.has(low);
        const inEn0 = this.en.has(low);
        const inMs0 = this.modern.has(low) || this.slang.has(low);
        return [false, 0.0, inRu0, inEn0, inMs0];
      }
      const inRu = this.ru.has(low) || this.ru.has(foldYo(low));
      const inEn = this.en.has(low);
      const inMs = this.modern.has(low) || this.slang.has(low);
      return [true, Number(freq), inRu, inEn, inMs];
    }

    edit1Info(term) {
      let bestFreq = 0.0;
      let count = 0;
      const seenWords = new Set();
      const low = String(term).toLowerCase();
      if (this.delIndex.has(low)) {
        const [f, c] = this.delIndex.get(low);
        bestFreq = Math.max(bestFreq, f);
        count += c;
      }
      const n = low.length;
      for (let i = 0; i < n; i += 1) {
        const d = low.slice(0, i) + low.slice(i + 1);
        if (this.known.has(d)) {
          if (!seenWords.has(d)) {
            seenWords.add(d);
            count += 1;
            bestFreq = Math.max(bestFreq, this.known.get(d));
          }
        }
        const info = this.delIndex.get(d);
        if (info !== undefined) {
          bestFreq = Math.max(bestFreq, info[0]);
          count += Math.min(info[1], 8);
        }
      }
      return [bestFreq > 0.0, bestFreq, count];
    }

    directFixInfo(term) {
      const low = String(term).toLowerCase();
      const n = low.length;
      let delBest = 0.0;
      let transBest = 0.0;
      let neighBest = 0.0;
      let neighCount = 0;
      for (let i = 0; i < n; i += 1) {
        const cand = low.slice(0, i) + low.slice(i + 1);
        if (cand.length >= 2 && this.known.has(cand)) {
          delBest = Math.max(delBest, this.known.get(cand));
        }
        if (i + 1 < n && low[i] !== low[i + 1]) {
          const tcand = low.slice(0, i) + low[i + 1] + low[i] + low.slice(i + 2);
          if (this.known.has(tcand)) transBest = Math.max(transBest, this.known.get(tcand));
        }
        for (const nb of neighborsForChar(low[i])) {
          const ncand = low.slice(0, i) + nb + low.slice(i + 1);
          if (this.known.has(ncand)) {
            neighCount += 1;
            neighBest = Math.max(neighBest, this.known.get(ncand));
          }
        }
      }
      return { del_best: delBest, trans_best: transBest, neigh_best: neighBest, neigh_count: neighCount };
    }

    layoutInfo(term) {
      if (!term) return [false, 0.0];
      let best = 0.0;
      let found = false;
      const hasRu = Array.from(term).some((ch) => isRuLetter(ch));
      const hasEn = Array.from(term).some((ch) => isEnLetter(ch));
      if (hasRu && !hasEn) {
        const conv = layoutConvert(term, 'ru_to_en');
        const [ok, freq] = this.knownFreq(conv);
        if (ok) {
          found = true;
          best = Math.max(best, freq);
        }
      }
      if (hasEn && !hasRu) {
        const conv = layoutConvert(term, 'en_to_ru');
        const [ok, freq] = this.knownFreq(conv);
        if (ok) {
          found = true;
          best = Math.max(best, freq);
        }
      }
      return [found, best];
    }

    extract(tokenRaw) {
      const token = String(tokenRaw || '');
      const length = token.length;
      const chars = Array.from(token);
      let nRu = 0;
      let nEn = 0;
      for (const ch of chars) {
        if (isRuLetter(ch)) nRu += 1;
        else if (isEnLetter(ch)) nEn += 1;
      }
      const nAlpha = nRu + nEn;
      const denom = Math.max(1, nAlpha);
      const mixed = nRu > 0 && nEn > 0 ? 1.0 : 0.0;
      const hasDigit = chars.some((ch) => ch >= '0' && ch <= '9') ? 1.0 : 0.0;
      const hasUpper = chars.some(isUpperChar) ? 1.0 : 0.0;
      const internalUpper = token.slice(1) && Array.from(token.slice(1)).some(isUpperChar) ? 1.0 : 0.0;
      const letters = chars.filter(isAlphaChar);
      const isTitle =
        token.length > 0 && isUpperChar(token[0]) && letters.slice(1).every(isLowerChar) ? 1.0 : 0.0;
      const isAllUpper = letters.length > 0 && letters.every(isUpperChar) ? 1.0 : 0.0;
      const hasHyphen = token.includes('-') ? 1.0 : 0.0;
      const hasOtherSep = chars.some((ch) => '._/@+#:'.includes(ch)) ? 1.0 : 0.0;
      const vowelRatio = letters.length
        ? letters.filter((ch) => VOWELS.has(ch.toLowerCase())).length / letters.length
        : 0.0;
      const runLen = maxCharRun(token);
      const hasDouble = runLen >= 2 ? 1.0 : 0.0;
      const hasTriple = runLen >= 3 ? 1.0 : 0.0;

      const [knownWhole, wholeFreq, inRu, inEn, inMs] = this.knownFreq(token);
      let segments = token.match(/[A-Za-zА-Яа-яЁё]+/g) || [];
      if (!segments.length) segments = [token];
      let segKnown = 0;
      let segUnknown = 0;
      let maxSegFreq = 0.0;
      let layoutFound = false;
      let layoutFreq = 0.0;
      let editPossible = false;
      let editBest = 0.0;
      let editCount = 0;
      let delBest = 0.0;
      let transBest = 0.0;
      let neighBest = 0.0;
      let neighCount = 0;

      for (const seg of segments) {
        const [sk, sf] = this.knownFreq(seg);
        if (sk) {
          segKnown += 1;
          maxSegFreq = Math.max(maxSegFreq, sf);
        } else {
          segUnknown += 1;
          const [lf, lfr] = this.layoutInfo(seg);
          if (lf) {
            layoutFound = true;
            layoutFreq = Math.max(layoutFreq, lfr);
          }
          const [ep, eb, ec] = this.edit1Info(seg);
          if (ep) {
            editPossible = true;
            editBest = Math.max(editBest, eb);
            editCount += ec;
          }
          const fix = this.directFixInfo(seg);
          delBest = Math.max(delBest, fix.del_best);
          transBest = Math.max(transBest, fix.trans_best);
          neighBest = Math.max(neighBest, fix.neigh_best);
          neighCount += fix.neigh_count;
        }
      }
      const wholeFix = this.directFixInfo(token);
      delBest = Math.max(delBest, wholeFix.del_best);
      transBest = Math.max(transBest, wholeFix.trans_best);
      neighBest = Math.max(neighBest, wholeFix.neigh_best);
      if (wholeFix.neigh_best > 0) neighCount += wholeFix.neigh_count;

      const feats = [
        Math.min(length, 32),
        nRu / denom,
        nEn / denom,
        mixed,
        hasDigit,
        hasUpper,
        internalUpper,
        isTitle,
        isAllUpper,
        hasHyphen,
        hasOtherSep,
        vowelRatio,
        Math.min(runLen, 8),
        hasDouble,
        hasTriple,
        knownWhole ? 1.0 : 0.0,
        segKnown / Math.max(1, segments.length),
        segments.length,
        segUnknown,
        inRu ? 1.0 : 0.0,
        inEn ? 1.0 : 0.0,
        inMs ? 1.0 : 0.0,
        Math.log10(wholeFreq + 1.0),
        Math.log10(maxSegFreq + 1.0),
        layoutFound ? 1.0 : 0.0,
        Math.log10(layoutFreq + 1.0),
        editPossible ? 1.0 : 0.0,
        Math.log10(editBest + 1.0),
        Math.log10(editCount + 1.0),
        delBest > 0.0 ? 1.0 : 0.0,
        Math.log10(delBest + 1.0),
        transBest > 0.0 ? 1.0 : 0.0,
        Math.log10(transBest + 1.0),
        neighBest > 0.0 ? 1.0 : 0.0,
        Math.log10(neighBest + 1.0),
        Math.log10(neighCount + 1.0),
      ];
      if (feats.length !== FEATURE_NAMES.length) throw new Error('feature length mismatch');
      return feats;
    }
  }

  async function loadFeatureIndexFromUrls(urls, fetchImpl) {
    const fetchFn = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!fetchFn) throw new Error('fetch is unavailable');
    const getText = async (url, gzipped) => {
      const res = await fetchFn(url);
      if (!res.ok) throw new Error('failed to fetch ' + url + ': ' + res.status);
      if (!gzipped) return await res.text();
      if (typeof DecompressionStream === 'undefined') throw new Error('DecompressionStream unavailable');
      const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
      return await new Response(stream).text();
    };
    const [ruText, enText, modernJson, slangJson] = await Promise.all([
      getText(urls.ru, true),
      getText(urls.en, true),
      getText(urls.modern, false),
      getText(urls.slang, false),
    ]);
    return buildFeatureIndex({ ruText, enText, modernJson, slangJson });
  }

  return {
    T9FeatureExtractor,
    buildFeatureIndex,
    loadFeatureIndexFromUrls,
    FEATURE_NAMES,
    keyboard: { neighborsForChar, alphabetForChar, layoutConvert, isRuLetter, isEnLetter },
  };
});
