#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TESTS_DIR = __dirname;

const ORDERED_TESTS = [
  'test_settings_full.js',
  'test_regressions_and_popup.js',
  'test_autocorrect_v2_engine.js',
  'test_autocorrect_v2_content.js',
  'test_slang_and_live_speech.js',
  'test_phase2_edit_selection_editors.js',
  'test_stress_and_join_dedup.js',
  'test_adaptive_and_history.js',
  'test_v097_polish.js',
  'test_v098_context.js',
  'test_v10_ios_engine.js',
  'test_relevance_and_perf.js',
  'test_calc_translit_stats.js',
  'test_personal_heatmap_engine.js',
  'test_editor_ux_hardening.js',
  'test_mobile_t9_ux.js',
  'test_semantic_embeddings.js',
  'test_ru_morphology.js',
  'test_mobile_t9_sprint.js',
  'test_neural_reranker.js'
];

function runStep(label, filePath, args = []) {
  const startedAt = Date.now();
  try {
    const out = execFileSync(process.execPath, [filePath, ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: 'pipe'
    });
    const elapsedMs = Date.now() - startedAt;
    console.log(`[PASS] ${label} (${elapsedMs} ms)`);
    return { ok: true, out, elapsedMs };
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    console.error(`\n[FAIL] ${label} (${elapsedMs} ms)`);
    if (err.stdout) process.stderr.write(err.stdout);
    if (err.stderr) process.stderr.write(err.stderr);
    return { ok: false, elapsedMs };
  }
}

function main() {
  const totalStart = Date.now();

  const discovered = fs
    .readdirSync(TESTS_DIR)
    .filter((name) => /^test_.*\.js$/.test(name))
    .sort();
  const extra = discovered.filter((name) => !ORDERED_TESTS.includes(name));
  const suiteList = [...ORDERED_TESTS, ...extra];

  console.log(`Running static check + ${suiteList.length} test suites...\n`);

  const checkRes = runStep('build.js check', path.join(ROOT, 'build.js'), ['check']);
  if (!checkRes.ok) {
    process.exit(1);
  }

  let passed = 0;
  for (const name of suiteList) {
    const absPath = path.join(TESTS_DIR, name);
    if (!fs.existsSync(absPath)) {
      console.error(`[FAIL] Missing test suite: ${name}`);
      process.exit(1);
    }
    const res = runStep(name, absPath, [ROOT]);
    if (!res.ok) {
      console.error(`\nAborted after failure in ${name}. Passed ${passed}/${suiteList.length}.`);
      process.exit(1);
    }
    passed += 1;
  }

  const totalSec = ((Date.now() - totalStart) / 1000).toFixed(2);
  console.log(`\nALL CHECKS PASSED: ${passed}/${suiteList.length} test suites (${totalSec} s)`);
}

main();
