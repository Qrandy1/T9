'use strict';

/**
 * Shared data/control-set utilities for the independent autocorrect quality audit.
 * Reads the production dictionaries and existing control sets WITHOUT modifying them.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..', '..', '..');

function readGzDict(relPath) {
  const text = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, relPath))).toString('utf8');
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const sp = line.lastIndexOf(' ');
    if (sp <= 0) continue;
    const w = line.slice(0, sp);
    const f = Number(line.slice(sp + 1));
    if (!w || !Number.isFinite(f)) continue;
    rows.push({ word: w, freq: f });
  }
  rows.sort((a, b) => b.freq - a.freq || a.word.localeCompare(b.word));
  return rows;
}

function foldRu(w) {
  return String(w || '').toLowerCase().replace(/ё/g, 'е');
}

function wordTokens(text) {
  const m = String(text || '').match(/[а-яё]+|[a-z]+/gi);
  return m ? m.map((x) => x.toLowerCase()) : [];
}

function addTokens(target, text) {
  for (const t of wordTokens(text)) target.add(t);
  for (const t of wordTokens(foldRu(text))) target.add(t);
}

function collectStringsDeep(value, out) {
  if (value == null) return;
  if (typeof value === 'string') {
    out.push(value);
    return;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return;
  if (Array.isArray(value)) {
    for (const v of value) collectStringsDeep(v, out);
    return;
  }
  if (typeof value === 'object') {
    for (const v of Object.values(value)) collectStringsDeep(v, out);
  }
}

function extractTestStringLiterals(src) {
  // Extract double/single/backtick quoted literals conservatively. This is used
  // only to build a blocking vocabulary of words that already appear in existing
  // control tests, not to parse executable logic.
  const out = [];
  const re = /([`'"])((?:\\.|(?!\1)[^\\\r\n]){1,400})\1/g;
  const escRe = /\\(['"`\\])/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    out.push(m[2].replace(escRe, '$1'));
  }
  return out;
}

function walkFiles(dir, re, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(p, re, out);
    else if (re.test(ent.name)) out.push(p);
  }
  return out;
}

/**
 * Collects existing control-set vocabulary and structured case keys.
 * Sources: scripts/benchmark*.js exported sets, holdout/release_test corpora,
 * punctuation control set, and all string literals in tests/.
 */
function collectExistingControlSets() {
  const tokens = new Set();
  const caseKeys = new Set();
  const sources = [];

  function addString(s) {
    addTokens(tokens, s);
    for (const t of wordTokens(s)) caseKeys.add(t);
  }
  function addCase(word, prevWord) {
    const w = String(word || '').trim().toLowerCase();
    if (!w) return;
    addTokens(tokens, w);
    const p = String(prevWord || '').trim().toLowerCase();
    caseKeys.add(`pair:${p}|${w}`);
    caseKeys.add(`word:${w}`);
  }

  // Structured benchmark exports
  try {
    const bm = require(path.join(ROOT, 'scripts', 'benchmark.js'));
    sources.push('scripts/benchmark.js');
    for (const tc of bm.TYPO_CASES || []) {
      addCase(tc.word, tc.prevWord);
      addTokens(tokens, tc.expected || '');
    }
    for (const v of bm.VALID_WORDS || []) addCase(v, '');
    for (const cp of bm.VALID_CONTEXT_PAIRS || []) addCase(cp.word, cp.prevWord);
    for (const s of bm.VALID_SENTENCES || []) addString(s);
    for (const cc of bm.CONTEXT_PREFIX_CASES || []) addCase(cc.prefix, cc.prevWord);
  } catch (e) {
    sources.push('scripts/benchmark.js (load error: ' + e.message + ')');
  }
  try {
    const bh = require(path.join(ROOT, 'scripts', 'benchmark_hard.js'));
    sources.push('scripts/benchmark_hard.js');
    for (const tc of bh.HARD_TYPO_CASES || []) {
      addCase(tc.word, tc.prevWord);
      addTokens(tokens, tc.expected || '');
    }
    for (const v of bh.VALID_HARD_WORDS || []) addCase(v, '');
    for (const cp of bh.VALID_CONTEXT_PHRASES || []) addCase(cp.word, cp.prevWord);
  } catch (e) {
    sources.push('scripts/benchmark_hard.js (load error: ' + e.message + ')');
  }
  try {
    const pk = require(path.join(ROOT, 'scripts', 'benchmark_ksr.js'));
    sources.push('scripts/benchmark_ksr.js');
    for (const s of pk.SENTENCES || []) addString(s.text || s);
  } catch (e) {
    sources.push('scripts/benchmark_ksr.js (load error: ' + e.message + ')');
  }
  try {
    const pp = require(path.join(ROOT, 'scripts', 'benchmark_predict.js'));
    sources.push('scripts/benchmark_predict.js');
    for (const tc of pp.CASES || []) {
      addStringsRec(tc, tokens, caseKeys);
    }
  } catch (e) {
    sources.push('scripts/benchmark_predict.js (load error: ' + e.message + ')');
  }
  try {
    const pcs = require(path.join(ROOT, 'scripts', 'punctuation_control_set.js'));
    sources.push('scripts/punctuation_control_set.js');
    for (const c of pcs.CASES || []) {
      addString(c.text || '');
      addString(c.expected || '');
      if (Array.isArray(c.acceptable)) for (const a of c.acceptable) addString(a);
    }
  } catch (e) {
    sources.push('scripts/punctuation_control_set.js (load error: ' + e.message + ')');
  }

  // Holdout & release corpora
  for (const rel of [
    'scripts/holdout/ksr.json',
    'scripts/holdout/predict.json',
    'scripts/release_test/ksr.json',
    'scripts/release_test/predict.json'
  ]) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    sources.push(rel);
    const data = JSON.parse(fs.readFileSync(abs, 'utf8'));
    addStringsRec(data, tokens, caseKeys);
  }

  // Existing tests (all JS/JSON files)
  const testFiles = [
    ...walkFiles(path.join(ROOT, 'tests'), /\.(js|json)$/i),
    ...walkFiles(path.join(ROOT, 'scripts'), /\.js$/i).filter((p) => /benchmark|control|punctuation/i.test(path.basename(p)))
  ];
  for (const abs of testFiles) {
    const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
    if (rel.startsWith('research/')) continue;
    const text = fs.readFileSync(abs, 'utf8');
    if (/\.json$/i.test(abs)) {
      try {
        const data = JSON.parse(text);
        addStringsRec(data, tokens, caseKeys);
      } catch (_) {}
    } else {
      for (const lit of extractTestStringLiterals(text)) {
        for (const t of wordTokens(lit)) {
          tokens.add(t);
          tokens.add(foldRu(t));
        }
      }
    }
  }

  return { tokens, caseKeys, sources };
}

function addStringsRec(value, tokens, caseKeys) {
  const strs = [];
  collectStringsDeep(value, strs);
  for (const s of strs) {
    for (const t of wordTokens(s)) {
      tokens.add(t);
      tokens.add(foldRu(t));
      if (caseKeys) caseKeys.add(t);
    }
  }
}

function loadLexicons() {
  const ruEntries = readGzDict('data/ru_dict.txt.gz');
  const enEntries = readGzDict('data/en_dict.txt.gz');
  const modern = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'modern_dict.json'), 'utf8'));
  const slang = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'slang_dict.json'), 'utf8'));

  const ruSet = new Set(ruEntries.map((e) => e.word.toLowerCase()));
  const enSet = new Set(enEntries.map((e) => e.word.toLowerCase()));
  const modernRu = new Set(Object.keys(modern.ru || {}).map((w) => w.toLowerCase()));
  const modernEn = new Set(Object.keys(modern.en || {}).map((w) => w.toLowerCase()));
  const slangRu = new Set((slang.ru || []).map((w) => String(w).toLowerCase()));
  const slangEn = new Set((slang.en || []).map((w) => String(w).toLowerCase()));

  const knownRu = new Set([...ruSet, ...modernRu, ...slangRu]);
  const knownEn = new Set([...enSet, ...modernEn, ...slangEn]);
  const knownNorm = new Set();
  for (const w of knownRu) {
    knownNorm.add(w);
    knownNorm.add(foldRu(w));
  }
  for (const w of knownEn) knownNorm.add(w);

  function isKnownAnyLower(w) {
    const lw = String(w || '').toLowerCase();
    if (!lw) return true;
    if (knownNorm.has(lw) || knownNorm.has(foldRu(lw))) return true;
    return false;
  }

  return {
    ruEntries,
    enEntries,
    modern,
    slang,
    ruSet,
    enSet,
    modernRu,
    modernEn,
    slangRu,
    slangEn,
    knownRu,
    knownEn,
    knownNorm,
    isKnownAnyLower
  };
}

module.exports = {
  ROOT,
  readGzDict,
  foldRu,
  wordTokens,
  addTokens,
  collectStringsDeep,
  extractTestStringLiterals,
  walkFiles,
  collectExistingControlSets,
  loadLexicons,
  addStringsRec
};
