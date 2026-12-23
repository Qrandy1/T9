#!/usr/bin/env node
'use strict';

/**
 * Computes reproducible pattern statistics from the research benchmark result
 * and writes results/pattern_stats.json (UTF-8).
 */

const fs = require('fs');
const path = require('path');
const L = require('./dataset_lib');

const HERE = path.resolve(__dirname, '..');
const result = JSON.parse(fs.readFileSync(path.join(HERE, 'results', 'research_results_normal.json'), 'utf8'));
const dataset = JSON.parse(fs.readFileSync(path.join(HERE, 'data', 'research_cases.json'), 'utf8'));
const LEX = L.loadLexicons();

const freqRu = new Map();
for (const e of LEX.ruEntries) {
  const w = L.foldRu(e.word);
  if (!freqRu.has(w) || freqRu.get(w) < e.freq) freqRu.set(w, e.freq);
}
const freqEn = new Map();
for (const e of LEX.enEntries) {
  if (!freqEn.has(e.word) || freqEn.get(e.word) < e.freq) freqEn.set(e.word, e.freq);
}
function info(w) {
  const lw = String(w || '').trim().toLowerCase();
  const rk = L.foldRu(lw);
  const ruFreq = freqRu.get(rk) || 0;
  const enFreq = freqEn.get(lw) || 0;
  const inRu = LEX.ruSet.has(lw) || LEX.ruSet.has(rk);
  const inEn = LEX.enSet.has(lw);
  const inModern = LEX.modernRu.has(lw) || LEX.modernEn.has(lw);
  const inSlang = LEX.slangRu.has(lw) || LEX.slangEn.has(lw);
  return {
    word: lw,
    ruFreq,
    enFreq,
    maxFreq: Math.max(ruFreq, enFreq),
    inDict: inRu || inEn,
    inModern,
    inSlang,
    inProdLexicon: inRu || inEn || inModern || inSlang
  };
}
function targetInfo(text) {
  const s = String(text || '').trim();
  const toks = L.wordTokens(s);
  if (toks.length <= 1) return info(s);
  // Phrase target: constituent tokens; report max frequency and missing tokens.
  const infos = toks.map(info);
  return {
    word: s,
    maxFreq: Math.max(...infos.map((x) => x.maxFreq)),
    allInProdLexicon: infos.every((x) => x.inProdLexicon),
    missingTokens: infos.filter((x) => !x.inProdLexicon).map((x) => x.word)
  };
}

const failures = result.failures || [];
const posFails = failures.filter((f) => f.expectedType === 'correct');
const negFails = failures.filter((f) => f.outcome === 'FP');
const positiveCases = dataset.cases.filter((c) => c.expectedType === 'correct');
const negativeCases = dataset.cases.filter((c) => c.expectedType === 'no_change');

const posFailureStats = {};
for (const f of posFails) {
  const b = posFailureStats[f.category] || (posFailureStats[f.category] = {
    failures: 0, misses: 0, wrongTarget: 0,
    targetMissingFromProdLexicon: 0,
    targetFreqLt50: 0, targetFreq50to199: 0, targetFreq200plus: 0,
    overSplit: 0,
    examplesTargetMissing: [], examplesOverSplit: []
  });
  b.failures += 1;
  if (f.outcome === 'FN') b.misses += 1;
  if (f.outcome === 'FN_wrong') b.wrongTarget += 1;
  const ti = targetInfo(f.expected);
  const missing = ti.missingTokens ? ti.missingTokens.length > 0 : !ti.inProdLexicon;
  if (missing) {
    b.targetMissingFromProdLexicon += 1;
    if (b.examplesTargetMissing.length < 8) b.examplesTargetMissing.push(`${f.input} -> ${f.expected}`);
  }
  if (ti.maxFreq < 50) b.targetFreqLt50 += 1;
  else if (ti.maxFreq < 200) b.targetFreq50to199 += 1;
  else b.targetFreq200plus += 1;
  if (f.outcome === 'FN_wrong' && /\s/.test(f.actual || '') && !/\s/.test(f.expected || '')) {
    b.overSplit += 1;
    if (b.examplesOverSplit.length < 8) b.examplesOverSplit.push(`${f.input} -> want ${f.expected}, got "${f.actual}"`);
  }
}

const fpStats = {
  total: negFails.length,
  inputMissingFromProdLexicon: 0,
  inputInDictButChanged: 0,
  inputInModernOrSlang: 0,
  byCategory: {},
  examplesKnownWordFp: [],
  overSplitFp: []
};
for (const f of negFails) {
  const ii = info(f.word);
  if (!ii.inProdLexicon) fpStats.inputMissingFromProdLexicon += 1;
  else if (ii.inDict) {
    fpStats.inputInDictButChanged += 1;
    if (fpStats.examplesKnownWordFp.length < 12) fpStats.examplesKnownWordFp.push(`${f.word} -> ${f.actual}`);
  } else fpStats.inputInModernOrSlang += 1;
  const key = `${f.category}/${f.subcategory}`;
  if (!fpStats.byCategory[key]) fpStats.byCategory[key] = { total: 0, oovInput: 0, inDict: 0, inModernOrSlang: 0 };
  const b = fpStats.byCategory[key];
  b.total += 1;
  if (!ii.inProdLexicon) b.oovInput += 1;
  else if (ii.inDict) b.inDict += 1;
  else b.inModernOrSlang += 1;
  if (/\s/.test(f.actual || '') && !/\s/.test(f.word || '')) {
    if (fpStats.overSplitFp.length < 10) fpStats.overSplitFp.push(`${f.word} -> ${f.actual}`);
  }
}

// Broken-space join threshold evidence
const brokenJoinFailed = posFails
  .filter((f) => f.category === 'joined_split_words' && f.subcategory === 'broken_space_join')
  .map((f) => {
    const ti = targetInfo(f.expected);
    return { input: f.input, expected: f.expected, actual: f.actual, outcome: f.outcome, targetFreq: ti.maxFreq };
  });
const brokenJoinStats = {
  failed: brokenJoinFailed.length,
  targetFreqBelow1500: brokenJoinFailed.filter((x) => x.targetFreq < 1500).length,
  targetFreqBelow1000: brokenJoinFailed.filter((x) => x.targetFreq < 1000).length,
  minTargetFreq: Math.min(...brokenJoinFailed.map((x) => x.targetFreq)),
  maxTargetFreq: Math.max(...brokenJoinFailed.map((x) => x.targetFreq)),
  examples: brokenJoinFailed.slice(0, 20)
};

// Russian morphology threshold evidence
const eshFailed = posFails
  .filter((f) => f.category === 'russian_morphology' && f.subcategory === 'esh_soft_sign')
  .map((f) => ({ input: f.input, expected: f.expected, actual: f.actual, targetFreq: targetInfo(f.expected).maxFreq }));
const tsaFailed = posFails
  .filter((f) => f.category === 'russian_morphology' && f.subcategory === 'tsya_infinitive')
  .map((f) => ({
    input: f.input,
    prevWord: f.prevWord,
    expected: f.expected,
    actual: f.actual,
    targetFreq: targetInfo(f.expected).maxFreq
  }));
const morphThresholds = {
  eshFailed: eshFailed.length,
  eshTargetFreqBelow300: eshFailed.filter((x) => x.targetFreq < 300).length,
  eshExamples: eshFailed,
  tsaFailed: tsaFailed.length,
  tsaTargetFreqBelow200: tsaFailed.filter((x) => x.targetFreq < 200).length,
  tsaTriggersNotInStrictSet: [...new Set(tsaFailed
    .filter((x) => !new Set(['хочу','хотим','хотите','буду','будем','будете','стал','стала','стали','начал','начала','начали','решил','решила','решили','попробую','постараюсь','собираюсь','планирую','надо','нужно','нельзя']).has(x.prevWord))
    .map((x) => x.prevWord))],
  tsaExamples: tsaFailed
};

// Positive lexicon coverage overall
const positiveTargetMissing = [];
const positiveTargetLowFreq = [];
for (const c of positiveCases) {
  const ti = targetInfo(c.expected);
  const missing = ti.missingTokens ? ti.missingTokens.length > 0 : !ti.inProdLexicon;
  if (missing) positiveTargetMissing.push({ category: c.category, input: c.word, expected: c.expected });
  if (ti.maxFreq < 50) positiveTargetLowFreq.push({ category: c.category, input: c.word, expected: c.expected, targetFreq: ti.maxFreq });
}
const targetCoverage = {
  positives: positiveCases.length,
  targetMissingFromProdLexicon: positiveTargetMissing.length,
  missingByCategory: positiveTargetMissing.reduce((acc, x) => { acc[x.category] = (acc[x.category] || 0) + 1; return acc; }, {}),
  targetFreqLt50: positiveTargetLowFreq.length,
  lowFreqByCategory: positiveTargetLowFreq.reduce((acc, x) => { acc[x.category] = (acc[x.category] || 0) + 1; return acc; }, {}),
  examplesMissing: positiveTargetMissing.slice(0, 25)
};

// Wrong-target replacements: language / split / morphology-ish categorization
const wrongs = posFails.filter((f) => f.outcome === 'FN_wrong').map((f) => ({
  category: f.category,
  subcategory: f.subcategory,
  input: f.input,
  expected: f.expected,
  actual: f.actual,
  actualHasSpace: /\s/.test(f.actual || ''),
  expectedHasSpace: /\s/.test(f.expected || '')
}));
const wrongFreq = {};
for (const w of wrongs) wrongFreq[w.category] = (wrongFreq[w.category] || 0) + 1;

const out = {
  generatedFrom: result.meta.dataset,
  strictCounts: {
    positives: positiveCases.length,
    negatives: negativeCases.length
  },
  positiveFailuresByCategory: posFailureStats,
  falsePositiveLexiconBreakdown: fpStats,
  brokenSpaceJoinThreshold: brokenJoinStats,
  morphologyThresholds: morphThresholds,
  positiveTargetCoverage: targetCoverage,
  wrongTargetByCategory: wrongFreq,
  wrongTargets: wrongs
};
fs.writeFileSync(path.join(HERE, 'results', 'pattern_stats.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log('Wrote results/pattern_stats.json');
