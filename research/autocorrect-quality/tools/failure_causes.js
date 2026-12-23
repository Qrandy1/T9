#!/usr/bin/env node
'use strict';

/**
 * Adds lexicon/frequency context to benchmark failures for root-cause analysis.
 */

const fs = require('fs');
const path = require('path');
const L = require('./dataset_lib');

const resultPath = process.argv[2] || path.resolve(__dirname, '..', 'results', 'research_results_normal.json');
const outFile = process.argv[3] || '';
const res = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
const LEX = L.loadLexicons();
const lines = [];
function log(...args) {
  lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
}

const freqRu = new Map();
for (const e of LEX.ruEntries) {
  const w = L.foldRu(e.word);
  if (!freqRu.has(w) || freqRu.get(w) < e.freq) freqRu.set(w, e.freq);
}
const freqEn = new Map();
for (const e of LEX.enEntries) {
  if (!freqEn.has(e.word) || freqEn.get(e.word) < e.freq) freqEn.set(e.word, e.freq);
}

function tokenInfo(w) {
  const lw = String(w || '').trim().toLowerCase();
  const ruKey = L.foldRu(lw);
  const inRuDict = freqRu.has(ruKey);
  const inEnDict = freqEn.has(lw);
  const inModernRu = LEX.modernRu.has(lw);
  const inModernEn = LEX.modernEn.has(lw);
  const inSlangRu = LEX.slangRu.has(lw);
  const inSlangEn = LEX.slangEn.has(lw);
  return {
    ruFreq: inRuDict ? freqRu.get(ruKey) : 0,
    enFreq: inEnDict ? freqEn.get(lw) : 0,
    inRuDict,
    inEnDict,
    inModern: inModernRu || inModernEn,
    inSlang: inSlangRu || inSlangEn,
    inProductionLexicon: inRuDict || inEnDict || inModernRu || inModernEn || inSlangRu || inSlangEn
  };
}

const failures = res.failures || [];
const byCat = {};
for (const f of failures) {
  if (!byCat[f.category]) byCat[f.category] = { FN: [], FN_wrong: [], FP: [] };
  byCat[f.category][f.outcome].push(f);
}

log('=== POSITIVE FAILURES: TARGET LEXICON / FREQUENCY ===');
for (const [cat, g] of Object.entries(byCat)) {
  const posFails = [...g.FN, ...g.FN_wrong];
  if (!posFails.length) continue;
  let targetMissing = 0;
  let targetLowFreq = 0;
  let wrongTargetAlsoKnown = 0;
  const rows = [];
  for (const f of posFails) {
    const t = tokenInfo(f.expected);
    if (!t.inProductionLexicon) targetMissing += 1;
    const fr = Math.max(t.ruFreq, t.enFreq);
    if (t.inProductionLexicon && fr > 0 && fr < 100) targetLowFreq += 1;
    if (f.outcome === 'FN_wrong') {
      const a = tokenInfo(f.actualWord || f.actual);
      if (a.inProductionLexicon) wrongTargetAlsoKnown += 1;
    }
    rows.push({
      input: f.input,
      expected: f.expected,
      actual: f.actual,
      outcome: f.outcome,
      expectedFreq: Math.max(t.ruFreq, t.enFreq),
      expectedInProdLexicon: t.inProductionLexicon,
      expectedInModern: t.inModern,
      expectedInSlang: t.inSlang
    });
  }
  log(`\n${cat}: failures=${posFails.length} targetMissingFromProdLexicon=${targetMissing} targetFreq<100=${targetLowFreq} wrongTargetKnown=${wrongTargetAlsoKnown}`);
  for (const r of rows.slice(0, 50)) {
    log(`  ${r.input} -> want ${r.expected} (freq=${r.expectedFreq}, prod=${r.expectedInProdLexicon}, modern=${r.expectedInModern}, slang=${r.expectedInSlang}) | got ${r.actual} [${r.outcome}]`);
  }
}

log('\n=== NEGATIVE FALSE POSITIVES: INPUT LEXICON / REASON ===');
let fpByCat = {};
for (const f of failures.filter((x) => x.outcome === 'FP')) {
  const info = tokenInfo(f.word);
  const key = `${f.category}/${f.subcategory}`;
  fpByCat[key] = fpByCat[key] || { count: 0, inRu: 0, inEn: 0, inModern: 0, inSlang: 0, oov: 0, reasons: {} };
  const b = fpByCat[key];
  b.count += 1;
  if (info.inRuDict) b.inRu += 1;
  if (info.inEnDict) b.inEn += 1;
  if (info.inModern) b.inModern += 1;
  if (info.inSlang) b.inSlang += 1;
  if (!info.inProductionLexicon) b.oov += 1;
  b.reasons[f.reason || '(none)'] = (b.reasons[f.reason || '(none)'] || 0) + 1;
}
log(JSON.stringify(fpByCat, null, 2));

log('\n=== ACCURACY OF PRODUCTION LEXICON FOR EXPECTED POSITIVES (ALL) ===');
// Recompute over dataset + results: correct positives whose expected target is not in lexicon.
const dataFile = res.meta && /holdout/.test(res.meta.dataset || '') ? 'holdout_cases.json' : 'research_cases.json';
const ds = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', dataFile), 'utf8'));
const pos = (ds.cases || []).filter((c) => c.expectedType === 'correct');
let present = 0, absent = 0;
const absentByCat = {};
for (const c of pos) {
  const info = tokenInfo(c.expected);
  if (info.inProductionLexicon) present += 1;
  else {
    absent += 1;
    absentByCat[c.category] = (absentByCat[c.category] || 0) + 1;
  }
}
log({ positives: pos.length, expectedTargetInProdLexicon: present, expectedTargetMissingFromProdLexicon: absent, absentByCat });

if (outFile) {
  fs.writeFileSync(outFile, lines.join('\n') + '\n', 'utf8');
  console.log('Wrote ' + outFile);
} else {
  process.stdout.write(lines.join('\n') + '\n');
}
