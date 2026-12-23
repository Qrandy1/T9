#!/usr/bin/env node
'use strict';

/**
 * Validates the independent datasets:
 *  - counts, negative share (>=40%), category coverage, uniqueness;
 *  - zero overlap of tested input words with existing control sets;
 *  - exact scenario-key overlap with existing controls;
 *  - research <-> holdout disjointness;
 *  - schema / label sanity.
 */

const fs = require('fs');
const path = require('path');
const L = require('./dataset_lib');

const HERE = path.resolve(__dirname, '..');
const DATA_DIR = path.join(HERE, 'data');

function lc(s) {
  return String(s || '').trim().toLowerCase();
}
function norm(s) {
  return String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
}
function scenarioKey(c) {
  return `${lc(c.word)}|${lc(c.prevWord || '')}|${lc(c.prev2Word || '')}`;
}
function spanKey(c) {
  return norm(c.prevWord ? `${c.prevWord} ${c.word}` : c.word);
}

function audit() {
  const research = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'research_cases.json'), 'utf8'));
  const holdout = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'holdout_cases.json'), 'utf8'));
  const control = L.collectExistingControlSets();
  const errors = [];
  const warnings = [];

  const strict = research.cases || [];
  const ambiguous = research.ambiguousCases || [];
  const ho = holdout.cases || [];

  // Counts & negative share
  function checkSet(name, cases, minTotal, requireNegShare) {
    if (cases.length < minTotal) errors.push(`${name}: expected at least ${minTotal} cases, got ${cases.length}`);
    const neg = cases.filter((c) => c.expectedType === 'no_change').length;
    const share = cases.length ? neg / cases.length : 0;
    if (requireNegShare && share < 0.4) {
      errors.push(`${name}: negative cases share ${(share * 100).toFixed(1)}% < 40%`);
    }
    return { total: cases.length, positives: cases.length - neg, negatives: neg, negativeSharePct: +(share * 100).toFixed(2) };
  }
  const researchStats = checkSet('research strict', strict, 1500, true);
  const holdoutStats = checkSet('holdout', ho, 300, true);
  if (ho.length !== 300) errors.push(`holdout: expected exactly 300 cases, got ${ho.length}`);

  // Ambiguous cases must be separate from strict cases
  if (research.cases.some((c) => c.ambiguous)) errors.push('research strict dataset contains cases flagged ambiguous');
  if (ambiguous.some((c) => !c.ambiguous)) errors.push('ambiguousCases contains a case not flagged ambiguous');

  // Schema sanity
  for (const [name, cases] of [['research', strict], ['holdout', ho]]) {
    const ids = new Set();
    const words = new Set();
    const scenarios = new Set();
    for (const c of cases) {
      if (!c.id || ids.has(c.id)) errors.push(`${name}: missing/duplicate id ${c.id}`);
      ids.add(c.id);
      if (!c.category || !c.subcategory) errors.push(`${name} ${c.id}: missing category/subcategory`);
      if (!c.word || !/^[^\s]+$/.test(c.word)) errors.push(`${name} ${c.id}: invalid word ${JSON.stringify(c.word)}`);
      if (c.expectedType !== 'correct' && c.expectedType !== 'no_change') {
        errors.push(`${name} ${c.id}: invalid expectedType ${c.expectedType}`);
      }
      if (c.expectedType === 'correct') {
        if (!c.expected) errors.push(`${name} ${c.id}: correct case without expected`);
        if (c.expected && norm(c.expected) === norm(c.word) && !c.prevWord) {
          errors.push(`${name} ${c.id}: expected equals input (${c.word})`);
        }
      } else if (c.expected) {
        errors.push(`${name} ${c.id}: no_change case has expected`);
      }
      const wk = lc(c.word);
      if (words.has(wk)) errors.push(`${name}: duplicate input word "${c.word}"`);
      words.add(wk);
      const sk = scenarioKey(c);
      if (scenarios.has(sk)) errors.push(`${name}: duplicate scenario ${sk}`);
      scenarios.add(sk);
    }
  }

  // Ambiguous uniqueness & scenario duplicate check
  const ambScenarios = new Set();
  for (const c of ambiguous) {
    if (!c.id) errors.push('ambiguous: missing id');
    const sk = scenarioKey(c);
    if (ambScenarios.has(sk)) errors.push(`ambiguous: duplicate scenario ${sk}`);
    ambScenarios.add(sk);
    if (!c.rationale) warnings.push(`ambiguous ${c.id}: no rationale`);
  }

  // Category coverage
  const requiredCategories = [
    'common_typos', 'missing_transposed_letters', 'adjacent_key_errors', 'doubled_letters',
    'colloquial_slang', 'technical_vocabulary', 'anglicisms_brands', 'russian_morphology',
    'joined_split_words', 'mixed_layout', 'context_ambiguous_words', 'correct_no_change'
  ];
  const researchCats = new Set(strict.map((c) => c.category));
  const holdoutCats = new Set(ho.map((c) => c.category));
  for (const cat of requiredCategories) {
    if (!researchCats.has(cat)) errors.push(`research missing category ${cat}`);
    if (!holdoutCats.has(cat)) errors.push(`holdout missing category ${cat}`);
  }
  for (const cat of researchCats) if (!requiredCategories.includes(cat)) errors.push(`unexpected category ${cat}`);

  // Existing control-set overlap (input word tokens + exact structured pair keys)
  function overlapWithControls(cases) {
    const hits = [];
    for (const c of cases) {
      const w = lc(c.word);
      const wFold = L.foldRu(w);
      if (control.tokens.has(w) || control.tokens.has(wFold)) {
        hits.push({ id: c.id, type: 'input_token', word: c.word, prevWord: c.prevWord || '' });
        continue;
      }
      const p = lc(c.prevWord || '');
      if (control.caseKeys.has(`pair:${p}|${w}`) || control.caseKeys.has(`word:${w}`)) {
        hits.push({ id: c.id, type: 'scenario_key', word: c.word, prevWord: c.prevWord || '' });
      }
    }
    return hits;
  }
  const researchControlOverlaps = overlapWithControls(strict);
  const holdoutControlOverlaps = overlapWithControls(ho);
  const ambiguousControlOverlaps = overlapWithControls(ambiguous);
  if (researchControlOverlaps.length) errors.push(`research strict overlaps existing controls (${researchControlOverlaps.length})`);
  if (holdoutControlOverlaps.length) errors.push(`holdout overlaps existing controls (${holdoutControlOverlaps.length})`);
  if (ambiguousControlOverlaps.length) {
    warnings.push(`ambiguous analysis-only cases overlap existing control tokens (${ambiguousControlOverlaps.length})`);
  }

  // Expected target lexical overlap with controls (informational, not an example overlap)
  let researchTargetTokenOverlap = 0;
  const targetOverlapCats = {};
  for (const c of strict) {
    if (c.expectedType !== 'correct') continue;
    const toks = L.wordTokens(c.expected);
    if (toks.some((t) => control.tokens.has(t) || control.tokens.has(L.foldRu(t)))) {
      researchTargetTokenOverlap += 1;
      targetOverlapCats[c.category] = (targetOverlapCats[c.category] || 0) + 1;
    }
  }

  // Research vs holdout disjointness
  const researchWords = new Set([...strict, ...ambiguous].map((c) => lc(c.word)));
  const holdoutWords = new Set(ho.map((c) => lc(c.word)));
  const researchScenarios = new Set([...strict, ...ambiguous].map(scenarioKey));
  const holdoutScenarios = new Set(ho.map(scenarioKey));
  const wordCross = [...holdoutWords].filter((w) => researchWords.has(w));
  const scenarioCross = [...holdoutScenarios].filter((s) => researchScenarios.has(s));
  if (wordCross.length) errors.push(`holdout shares ${wordCross.length} input words with research/ambiguous: ${wordCross.slice(0, 5).join(', ')}`);
  if (scenarioCross.length) errors.push(`holdout shares ${scenarioCross.length} scenarios with research`);

  // Cross-check research strict <-> ambiguous overlap
  const strictWords = new Set(strict.map((c) => lc(c.word)));
  const ambStrictWords = [...new Set(ambiguous.map((c) => lc(c.word)))].filter((w) => strictWords.has(w));

  // Ambiguous input tokens vs holdout
  const ambHoldoutWords = [...new Set(ambiguous.map((c) => lc(c.word)))].filter((w) => holdoutWords.has(w));

  // Category breakdown
  const categoryBreakdown = {};
  for (const cat of requiredCategories) {
    const rows = strict.filter((c) => c.category === cat);
    const pos = rows.filter((c) => c.expectedType === 'correct').length;
    const neg = rows.length - pos;
    const subcats = [...new Set(rows.map((c) => c.subcategory))];
    categoryBreakdown[cat] = { total: rows.length, positives: pos, negatives: neg, subcategories: subcats.length };
  }

  // Check at least some multiple subcategories for non-trivial categories
  for (const [cat, info] of Object.entries(categoryBreakdown)) {
    if (info.total >= 100 && info.subcategories < 2) {
      warnings.push(`category ${cat} has only one subcategory`);
    }
  }

  if (researchStats.total < 1500) errors.push('research strict count below 1500');
  if (ambiguous.length < 40) warnings.push(`ambiguous analysis set is small: ${ambiguous.length}`);

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    controlSources: control.sources,
    controlVocabularyTokens: control.tokens.size,
    sets: {
      researchStrict: researchStats,
      researchAmbiguous: { total: ambiguous.length, flagged: ambiguous.filter((c) => c.ambiguous).length },
      holdout: holdoutStats
    },
    categoryBreakdown,
    overlapAudit: {
      researchStrictInputControlOverlap: researchControlOverlaps.length,
      holdoutInputControlOverlap: holdoutControlOverlaps.length,
      ambiguousAnalysisOnlyControlTokenOverlap: ambiguousControlOverlaps.length,
      researchStrictVsHoldoutInputWordOverlap: wordCross.length,
      researchStrictVsHoldoutScenarioOverlap: scenarioCross.length,
      ambiguousVsHoldoutInputWordOverlap: ambHoldoutWords.length,
      strictVsAmbiguousInputWordOverlap: ambStrictWords.length,
      researchExpectedTargetTokenOverlapWithControls: researchTargetTokenOverlap,
      researchExpectedTargetOverlapByCategory: targetOverlapCats,
      note: 'Input-token and scenario-key overlaps must be zero. Expected-target token overlap is reported separately: it only reflects shared vocabulary (e.g. prepositions/common words inside target phrases), not duplicate test cases.'
    },
    ambiguousControlOverlapExamples: ambiguousControlOverlaps.slice(0, 20),
    strictVsAmbiguousWordExamples: ambStrictWords.slice(0, 20)
  };
}

if (require.main === module) {
  const report = audit();
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) {
    console.error('\n[AUDIT FAILED]');
    process.exitCode = 1;
  } else {
    console.log('\n[AUDIT PASSED]');
  }
}

module.exports = { audit };
