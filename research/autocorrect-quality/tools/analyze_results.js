#!/usr/bin/env node
'use strict';

/**
 * Summarizes a saved benchmark result JSON:
 *  - strict failures by category/subcategory/outcome;
 *  - frequent wrong targets and replacement reasons;
 *  - example failures for manual root-cause analysis.
 *
 * Usage:
 *   node analyze_results.js [result.json] [out.txt]
 */

const fs = require('fs');
const path = require('path');

const file = process.argv[2] || path.resolve(__dirname, '..', 'results', 'research_results_normal.json');
const outFile = process.argv[3] || '';
const res = JSON.parse(fs.readFileSync(file, 'utf8'));
const failures = res.failures || [];
const lines = [];
function log(...args) {
  lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
}
function lc(s) { return String(s || '').trim().toLowerCase(); }

const byCat = new Map();
for (const f of failures) {
  if (!byCat.has(f.category)) byCat.set(f.category, []);
  byCat.get(f.category).push(f);
}

log('=== FAILURE COUNTS ===');
for (const [cat, list] of byCat) {
  const byOut = {};
  const bySub = {};
  for (const f of list) {
    byOut[f.outcome] = (byOut[f.outcome] || 0) + 1;
    bySub[f.subcategory + ':' + f.outcome] = (bySub[f.subcategory + ':' + f.outcome] || 0) + 1;
  }
  log(`\n${cat}: ${list.length}`, JSON.stringify(byOut));
  log('  subcats:', JSON.stringify(bySub));
}

log('\n=== SAMPLE FAILURES BY CATEGORY ===');
for (const [cat, list] of byCat) {
  log(`\n--- ${cat} (${list.length}) ---`);
  const grouped = new Map();
  for (const f of list) {
    const key = f.subcategory + '|' + f.outcome;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(f);
  }
  for (const [key, items] of grouped) {
    log(`  [${key}] count=${items.length}`);
    for (const f of items.slice(0, 14)) {
      const exp = f.expectedType === 'correct' ? ` -> ${f.expected}` : ' -> <no change>';
      log(`    ${f.input}${exp} || got: "${f.actual}" (${f.reason || 'none'})`);
    }
  }
}

log('\n=== OVERALL WRONG-TARGET REPLACEMENTS ===');
const wrongs = failures.filter((f) => f.outcome === 'FN_wrong');
log('count', wrongs.length);
const pairs = new Map();
for (const f of wrongs) {
  const k = `${f.word}->${lc(f.actualWord || f.actual)}`;
  pairs.set(k, (pairs.get(k) || 0) + 1);
}
log([...pairs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40));

log('\n=== FALSE POSITIVES ===');
for (const f of failures.filter((x) => x.outcome === 'FP')) {
  log(`  ${f.category}/${f.subcategory}: ${f.input} -> "${f.actual}" (${f.reason || 'none'})`);
}

log('\n=== AMBIGUOUS CHANGED ===');
if (res.ambiguous) {
  for (const x of res.ambiguous.changedExamples || []) {
    log(`  ${x.id} ${x.category}/${x.subcategory}: ${x.input} -> "${x.actual}" (${x.reason || 'none'})`);
  }
}

log('\n=== ENGINE REASONS vs OUTCOMES ===');
log(JSON.stringify(res.reasonCounts, null, 2));

const text = lines.join('\n') + '\n';
if (outFile) {
  fs.writeFileSync(outFile, text, 'utf8');
  console.log(`Wrote ${outFile}`);
} else {
  process.stdout.write(text);
}
