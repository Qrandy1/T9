#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, fork } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TESTS_DIR = __dirname;
const SKIP_NEURAL_PRELOAD = path.join(TESTS_DIR, 'helpers', 'skip_neural_preload.js');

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
  'test_typing_speed.js',
  'test_personal_heatmap_engine.js',
  'test_editor_ux_hardening.js',
  'test_mobile_t9_ux.js',
  'test_semantic_embeddings.js',
  'test_ru_morphology.js',
  'test_mobile_t9_sprint.js',
  'test_neural_reranker.js',
  'test_usage_metrics.js',
  'test_profile_privacy_rollback.js',
  'test_stage16_7_metrics_and_protocol.js',
  'test_stage17_5_punctuation_control.js'
];

// Suites that explicitly test neural_lm.bin.gz loading/caching or rely on neural reranker output.
// Excluded in `--quick` mode (`npm run test:quick`), where remaining suites also skip loading neural_lm.bin.gz.
const NEURAL_TESTS = new Set([
  'test_v097_polish.js',
  'test_v098_context.js',
  'test_semantic_embeddings.js',
  'test_ru_morphology.js',
  'test_mobile_t9_sprint.js',
  'test_neural_reranker.js',
  'test_usage_metrics.js',
  'test_stage16_7_metrics_and_protocol.js',
  'test_background_private_isolation.js'
]);

// Suites that invoke `build.js all` and remove `dist/`; never run two of them concurrently in --parallel mode.
const DIST_MUTATING_TESTS = new Set([
  'test_settings_full.js',
  'test_v10_ios_engine.js'
]);

// Longest-first scheduling hint for --parallel mode to minimize tail latency across workers.
const PARALLEL_PRIORITY_ORDER = [
  'test_v098_context.js',
  'test_semantic_embeddings.js',
  'test_neural_reranker.js',
  'test_usage_metrics.js',
  'test_v10_ios_engine.js',
  'test_ru_morphology.js',
  'test_v097_polish.js',
  'test_mobile_t9_ux.js',
  'test_personal_heatmap_engine.js',
  'test_stress_and_join_dedup.js',
  'test_autocorrect_v2_content.js',
  'test_calc_translit_stats.js',
  'test_settings_full.js',
  'test_mobile_t9_sprint.js',
  'test_regressions_and_popup.js',
  'test_phase2_edit_selection_editors.js',
  'test_editor_ux_hardening.js',
  'test_relevance_and_perf.js',
  'test_adaptive_and_history.js',
  'test_slang_and_live_speech.js',
  'test_autocorrect_v2_engine.js',
  'test_profile_privacy_rollback.js',
  'test_stage16_7_metrics_and_protocol.js',
  'test_stage17_5_punctuation_control.js'
];

function printUsage() {
  console.log(
    [
      'Usage: node tests/run_all.js [options]',
      '',
      'Options:',
      '  --parallel, -p         Run test suites in parallel via child_process.fork (workers = CPU cores - 1)',
      '  --quick, -q            Run only suites that do not require neural_lm.bin.gz and skip loading it',
      '  --workers=N, -j N      Override parallel worker count (implies --parallel)',
      '  --verbose, -v          Also print buffered stdout for passing suites',
      '  --strict-known         Treat registered known failures (tests/known_failures.json) as hard failures',
      '  --help, -h             Show this help message'
    ].join('\n')
  );
}

function parseArgs(argv) {
  const opts = {
    parallel: false,
    quick: false,
    verbose: false,
    strictKnown: false,
    workers: null
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--parallel' || arg === '-p') {
      opts.parallel = true;
    } else if (arg === '--quick' || arg === '-q') {
      opts.quick = true;
    } else if (arg === '--verbose' || arg === '-v') {
      opts.verbose = true;
    } else if (arg === '--strict-known') {
      opts.strictKnown = true;
    } else if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else if (arg.startsWith('--workers=')) {
      const n = Number(arg.slice('--workers='.length));
      if (!Number.isInteger(n) || n < 1) {
        console.error(`Invalid --workers value: "${arg}"`);
        process.exit(1);
      }
      opts.workers = n;
      opts.parallel = true;
    } else if (arg === '--workers' || arg === '-j') {
      const next = argv[i + 1];
      const n = Number(next);
      if (!next || !Number.isInteger(n) || n < 1) {
        console.error(`Invalid ${arg} value: "${next || ''}"`);
        process.exit(1);
      }
      opts.workers = n;
      opts.parallel = true;
      i += 1;
    } else {
      console.error(`Unknown option: ${arg}`);
      printUsage();
      process.exit(1);
    }
  }

  return opts;
}

function getDefaultWorkerCount() {
  const cpus = (typeof os.availableParallelism === 'function' ? os.availableParallelism() : 0) ||
    (os.cpus() || []).length ||
    2;
  return Math.max(1, cpus - 1);
}

function discoverSuites(quick) {
  const discovered = fs
    .readdirSync(TESTS_DIR)
    .filter((name) => /^test_.*\.js$/.test(name))
    .sort();
  const extra = discovered.filter((name) => !ORDERED_TESTS.includes(name));
  const fullList = [...ORDERED_TESTS, ...extra];
  if (!quick) return fullList;
  return fullList.filter((name) => !NEURAL_TESTS.has(name));
}

function sortForParallel(suiteList) {
  const rank = new Map();
  PARALLEL_PRIORITY_ORDER.forEach((name, idx) => rank.set(name, idx));
  return [...suiteList].sort((a, b) => {
    const ra = rank.has(a) ? rank.get(a) : PARALLEL_PRIORITY_ORDER.length;
    const rb = rank.has(b) ? rank.get(b) : PARALLEL_PRIORITY_ORDER.length;
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b);
  });
}

function extractKnownFailures(outText) {
  const found = [];
  if (!outText) return found;
  for (const line of outText.split(/\r?\n/)) {
    if (!line.startsWith('[KNOWN_FAIL] ')) continue;
    try {
      found.push(JSON.parse(line.slice('[KNOWN_FAIL] '.length)));
    } catch (_) {
      found.push({ id: 'unknown', message: line });
    }
  }
  return found;
}

function printKnownFailuresSummary(knownFailures) {
  if (!Array.isArray(knownFailures) || knownFailures.length === 0) return;
  console.log(`\nKNOWN FAILURES (tracked in tests/known_failures.json): ${knownFailures.length}`);
  for (const kf of knownFailures) {
    const stage = kf.stage ? ` [fix: stage ${kf.stage}]` : '';
    const ref = kf.auditRef ? ` (${kf.auditRef})` : '';
    console.log(`  - ${kf.id}${stage}${ref}: ${kf.message}`);
  }
}

function runStep(label, filePath, args = [], nodeArgs = [], verbose = false, extraEnv = null) {
  const startedAt = Date.now();
  try {
    const out = execFileSync(process.execPath, [...nodeArgs, filePath, ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: 'pipe',
      env: extraEnv ? { ...process.env, ...extraEnv } : process.env
    });
    const elapsedMs = Date.now() - startedAt;
    const knownFailures = extractKnownFailures(out);
    const kfNote = knownFailures.length > 0 ? ` [known failures: ${knownFailures.length}]` : '';
    console.log(`[PASS] ${label} (${elapsedMs} ms)${kfNote}`);
    if (verbose && out) process.stdout.write(out);
    return { ok: true, out, elapsedMs, knownFailures };
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    console.error(`\n[FAIL] ${label} (${elapsedMs} ms)`);
    if (err.stdout) process.stderr.write(err.stdout);
    if (err.stderr) process.stderr.write(err.stderr);
    return { ok: false, elapsedMs, knownFailures: [] };
  }
}

function runSequential(suiteList, opts, totalStart) {
  const modeNote = opts.quick ? ' (quick, without neural_lm)' : '';
  console.log(`Running static check + ${suiteList.length} test suites${modeNote}...\n`);

  const checkRes = runStep('build.js check', path.join(ROOT, 'build.js'), ['check'], [], opts.verbose);
  if (!checkRes.ok) {
    process.exit(1);
  }

  const nodeArgs = opts.quick ? ['-r', SKIP_NEURAL_PRELOAD] : [];
  const extraEnv = opts.strictKnown ? { T9_STRICT_KNOWN: '1' } : null;
  let passed = 0;
  const allKnownFailures = [];
  for (const name of suiteList) {
    const absPath = path.join(TESTS_DIR, name);
    if (!fs.existsSync(absPath)) {
      console.error(`[FAIL] Missing test suite: ${name}`);
      process.exit(1);
    }
    const res = runStep(name, absPath, [ROOT], nodeArgs, opts.verbose, extraEnv);
    if (!res.ok) {
      console.error(`\nAborted after failure in ${name}. Passed ${passed}/${suiteList.length}.`);
      process.exit(1);
    }
    if (res.knownFailures && res.knownFailures.length > 0) {
      allKnownFailures.push(...res.knownFailures);
    }
    passed += 1;
  }

  printKnownFailuresSummary(allKnownFailures);
  const totalSec = ((Date.now() - totalStart) / 1000).toFixed(2);
  console.log(`\nALL CHECKS PASSED: ${passed}/${suiteList.length} test suites (${totalSec} s)`);
}

function runParallel(suiteList, opts, totalStart) {
  const maxWorkers = Math.min(opts.workers || getDefaultWorkerCount(), Math.max(1, suiteList.length));
  const modeTags = [`parallel`, `workers=${maxWorkers}`];
  if (opts.quick) modeTags.push('quick, without neural_lm');

  console.log(`Running static check + ${suiteList.length} test suites (${modeTags.join(', ')})...\n`);

  const checkRes = runStep('build.js check', path.join(ROOT, 'build.js'), ['check'], [], opts.verbose);
  if (!checkRes.ok) {
    process.exit(1);
  }

  for (const name of suiteList) {
    const absPath = path.join(TESTS_DIR, name);
    if (!fs.existsSync(absPath)) {
      console.error(`[FAIL] Missing test suite: ${name}`);
      process.exit(1);
    }
  }

  const queue = sortForParallel(suiteList);
  const execArgv = opts.quick ? ['-r', SKIP_NEURAL_PRELOAD] : [];
  let active = 0;
  let distBusy = false;
  let passed = 0;
  const failed = [];
  const allKnownFailures = [];

  function finishIfDone() {
    if (active > 0 || queue.length > 0) return;
    const totalSec = ((Date.now() - totalStart) / 1000).toFixed(2);
    if (failed.length > 0) {
      console.error(
        `\nFAILED: ${failed.length}/${suiteList.length} test suites (${failed.map((f) => f.name).join(', ')}) in ${totalSec} s`
      );
      process.exit(1);
    }
    printKnownFailuresSummary(allKnownFailures);
    console.log(
      `\nALL CHECKS PASSED: ${passed}/${suiteList.length} test suites (${totalSec} s, ${modeTags.join(', ')})`
    );
  }

  function pump() {
    while (active < maxWorkers && queue.length > 0) {
      const nextIdx = queue.findIndex((name) => !DIST_MUTATING_TESTS.has(name) || !distBusy);
      if (nextIdx === -1) break;

      const name = queue.splice(nextIdx, 1)[0];
      const usesDist = DIST_MUTATING_TESTS.has(name);
      if (usesDist) distBusy = true;
      active += 1;

      const absPath = path.join(TESTS_DIR, name);
      const startedAt = Date.now();
      const stdoutChunks = [];
      const stderrChunks = [];
      let settled = false;

      const child = fork(absPath, [ROOT], {
        cwd: ROOT,
        silent: true,
        execArgv,
        env: {
          ...process.env,
          T9_TEST_PARALLEL: '1',
          T9_TEST_WORKERS: String(maxWorkers),
          ...(opts.strictKnown ? { T9_STRICT_KNOWN: '1' } : {})
        }
      });

      if (child.stdout) {
        child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
      }
      if (child.stderr) {
        child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
      }

      const onDone = (code, signal, spawnErr) => {
        if (settled) return;
        settled = true;

        const elapsedMs = Date.now() - startedAt;
        active -= 1;
        if (usesDist) distBusy = false;

        const outText = Buffer.concat(stdoutChunks).toString('utf8');
        const errText = Buffer.concat(stderrChunks).toString('utf8');
        const ok = !spawnErr && code === 0 && !signal;

        if (ok) {
          passed += 1;
          const kfs = extractKnownFailures(outText);
          if (kfs.length > 0) allKnownFailures.push(...kfs);
          const kfNote = kfs.length > 0 ? ` [known failures: ${kfs.length}]` : '';
          console.log(`[PASS] ${name} (${elapsedMs} ms)${kfNote}`);
          if (opts.verbose) {
            if (outText) process.stdout.write(outText);
            if (errText) process.stderr.write(errText);
          }
        } else {
          failed.push({ name, code, signal, elapsedMs });
          const reason = spawnErr
            ? ` [error: ${spawnErr.message}]`
            : signal
              ? ` [signal ${signal}]`
              : ` [exit ${code}]`;
          let block = `\n[FAIL] ${name} (${elapsedMs} ms)${reason}\n`;
          if (outText) block += outText.endsWith('\n') ? outText : `${outText}\n`;
          if (errText) block += errText.endsWith('\n') ? errText : `${errText}\n`;
          process.stderr.write(block);
        }

        pump();
        finishIfDone();
      };

      child.on('error', (err) => onDone(1, null, err));
      child.on('close', (code, signal) => onDone(code, signal, null));
    }
  }

  pump();
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const totalStart = Date.now();
  const suiteList = discoverSuites(opts.quick);

  if (opts.parallel) {
    runParallel(suiteList, opts, totalStart);
  } else {
    runSequential(suiteList, opts, totalStart);
  }
}

main();
