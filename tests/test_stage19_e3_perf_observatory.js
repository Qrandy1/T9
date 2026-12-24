'use strict';

/**
 * Stage 19/E3 measurement-integrity tests. These are deliberately Node-only:
 * they validate units, percentile aggregation, cold/warm separation,
 * incomplete-scenario reporting, real-browser evidence markers and disposable
 * profile cleanup without pretending to be browser measurements.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const R = require('../scripts/stage19_e3_report');

function makeReport() {
  const scenarios = {};
  for (const name of R.REQUIRED_SCENARIO_NAMES) {
    const def = R.REQUIRED_SCENARIOS[name];
    let tags = { cacheState: def.cacheState };
    if (name === 'warm_worker_matrix') {
      tags = { cacheState: 'warm_worker_matrix', queryCache: 'cold', neural: 'on', case: 'q_priv' };
    }
    scenarios[name] = {
      status: 'measured',
      reason: '',
      description: def.label,
      cacheState: def.cacheState,
      runs: [{ runIndex: 0 }],
      measurements: [
        { metric: 'sample_ms', unit: 'ms', value: 1.5, tags, repeat: 0 },
        { metric: 'sample_bytes', unit: 'bytes', value: 1024, tags, repeat: 0 }
      ]
    };
  }
  return {
    schema: R.SCHEMA_VERSION,
    evidenceClass: R.REAL_EVIDENCE_CLASS,
    simulated: false,
    generatedAt: '2026-01-01T00:00:00.000Z',
    environment: {
      browser: { kind: 'chromium', version: '161.0.8219.4', realBrowser: true },
      node: { version: process.version },
      cpu: { model: 'test CPU' },
      runtime: { extensionServiceWorkerUrl: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/background.js' }
    },
    scenarios,
    integrity: {
      profiles: [{ profileId: 't9-stage19-e3-test-abc', cleaned: true, tempRoot: true }],
      noColdWarmMix: true,
      unitsDeclared: true
    }
  };
}

function testSummariesAndUnits() {
  const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const s = R.summarize(values);
  assert.equal(s.n, 10);
  assert.equal(s.mean, 5.5);
  assert.equal(s.p50, 5);
  assert.equal(s.p95, 10);
  assert.equal(s.min, 1);
  assert.equal(s.max, 10);
  assert.ok(s.stdev > 0);
  assert.ok(s.cv > 0);
  assert.equal(R.summarize([]), null);
  assert.throws(() => R.summarize([1, NaN]), /non-finite/);
  assert.ok(R.UNIT_SET.has('ms') && R.UNIT_SET.has('bytes') && R.UNIT_SET.has('MiB'));
  assert.match(R.UNITS.ms, /millisecond/i);
  assert.match(R.UNITS.bytes, /byte/i);
  console.log('? E3 integrity: percentile/mean/stdev and explicit units PASS');
}

function testValidRealShapeAndSyntheticRejection() {
  const real = makeReport();
  assert.equal(R.validateReport(real).valid, true, JSON.stringify(R.validateReport(real).errors));
  const synthetic = makeReport();
  synthetic.evidenceClass = 'test-fixture';
  synthetic.simulated = true;
  synthetic.integrity = { profiles: [], noColdWarmMix: true, unitsDeclared: true };
  assert.equal(R.validateReport(synthetic).valid, false, 'default validator must reject test fixture');
  assert.equal(R.validateReport(synthetic, { allowSynthetic: true }).valid, true);
  console.log('? E3 integrity: real evidence marker required, synthetic fixture rejected by default');
}

function testIncompleteScenarios() {
  const missing = makeReport();
  delete missing.scenarios.stopped_sw_full;
  const missingResult = R.validateReport(missing);
  assert.equal(missingResult.valid, false);
  assert.ok(missingResult.errors.some((e) => e.includes('stopped_sw_full')));

  const notRun = makeReport();
  notRun.scenarios.memory_growth.status = 'not_run';
  notRun.scenarios.memory_growth.reason = '';
  const notRunResult = R.validateReport(notRun);
  assert.equal(notRunResult.valid, false);
  assert.ok(notRunResult.errors.some((e) => e.includes('memory_growth')));

  const withReason = makeReport();
  withReason.scenarios.memory_growth.status = 'not_run';
  withReason.scenarios.memory_growth.reason = 'environment unavailable';
  assert.equal(R.validateReport(withReason, { requireAll: false }).valid, true);
  assert.equal(R.validateReport(withReason, { requireAll: true }).valid, false);
  console.log('? E3 integrity: missing/not-run/unexecuted scenarios are detected, never silently accepted');
}

function testColdWarmSeparationAndUnits() {
  const mixed = makeReport();
  mixed.scenarios.warm_worker_matrix.measurements[0].tags = {
    cacheState: 'warm_worker_matrix',
    neural: 'on',
    case: 'q_priv'
  };
  const mixedResult = R.validateReport(mixed);
  assert.equal(mixedResult.valid, false);
  assert.ok(mixedResult.errors.some((e) => e.includes('queryCache')));

  const wrongScenario = makeReport();
  wrongScenario.scenarios.cold_fresh_first.measurements[0].tags.cacheState = 'stopped_worker_first';
  const wrongResult = R.validateReport(wrongScenario);
  assert.equal(wrongResult.valid, false);
  assert.ok(wrongResult.errors.some((e) => e.includes('cacheState')));

  const mixedUnit = makeReport();
  mixedUnit.scenarios.cold_fresh_first.measurements[0].unit = 'widgets';
  const unitResult = R.validateReport(mixedUnit);
  assert.equal(unitResult.valid, false);
  assert.ok(unitResult.errors.some((e) => e.includes('unknown unit')));

  const nonFinite = makeReport();
  nonFinite.scenarios.cold_fresh_first.measurements[0].value = Number.NaN;
  const nonFiniteResult = R.validateReport(nonFinite);
  assert.equal(nonFiniteResult.valid, false);
  assert.ok(nonFiniteResult.errors.some((e) => e.includes('non-finite')));
  console.log('? E3 integrity: cold/warm tags, scenario/unit isolation and finite values PASS');
}

function testAggregatesKeepTagsSeparateAndCsv() {
  const report = makeReport();
  const wm = report.scenarios.warm_worker_matrix;
  wm.measurements = [
    { metric: 'response_client_ms', unit: 'ms', value: 1, tags: { cacheState: 'warm_worker_matrix', queryCache: 'cold', neural: 'on', case: 'A' }, repeat: 0 },
    { metric: 'response_client_ms', unit: 'ms', value: 3, tags: { cacheState: 'warm_worker_matrix', queryCache: 'cold', neural: 'on', case: 'A' }, repeat: 1 },
    { metric: 'response_client_ms', unit: 'ms', value: 0.2, tags: { cacheState: 'warm_worker_matrix', queryCache: 'warm', neural: 'on', case: 'A' }, repeat: 0 },
    { metric: 'response_client_ms', unit: 'ms', value: 0.4, tags: { cacheState: 'warm_worker_matrix', queryCache: 'warm', neural: 'on', case: 'A' }, repeat: 1 },
    { metric: 'response_client_ms', unit: 'ms', value: 2, tags: { cacheState: 'warm_worker_matrix', queryCache: 'cold', neural: 'off', case: 'A' }, repeat: 0 }
  ];
  const rows = R.buildAggregateRows(report);
  const coldOn = rows.find((r) => r.scenario === 'warm_worker_matrix' && r.tags.queryCache === 'cold' && r.tags.neural === 'on');
  const warmOn = rows.find((r) => r.scenario === 'warm_worker_matrix' && r.tags.queryCache === 'warm' && r.tags.neural === 'on');
  const coldOff = rows.find((r) => r.scenario === 'warm_worker_matrix' && r.tags.queryCache === 'cold' && r.tags.neural === 'off');
  assert.equal(coldOn.n, 2);
  assert.equal(coldOn.mean, 2);
  assert.equal(coldOn.p50, 1, 'nearest-rank p50 for [1,3] is 1');
  assert.equal(coldOn.p95, 3);
  assert.equal(warmOn.n, 2);
  assert.equal(coldOff.n, 1);
  const csv = R.formatAggregatesCsv(rows);
  assert.ok(csv.startsWith('scenario,metric,unit,tags,n,mean,p50,p95,min,max,stdev,cv'));
  assert.ok(csv.includes('warm_worker_matrix,response_client_ms,ms,cacheState=warm_worker_matrix;case=A;neural=on;queryCache=cold,2,2,1,3,1,3,1.4142135623730951,0.7071067811865476'));
  assert.ok(csv.split('\n').length > 5);
  console.log('? E3 integrity: aggregates/CSV keep query cache/neural tags and units separate');
}

function testProfileCleanup() {
  const tempRoot = os.tmpdir();
  const good = fs.mkdtempSync(path.join(tempRoot, 't9-stage19-e3-test-'));
  fs.writeFileSync(path.join(good, 'marker.txt'), 'synthetic', 'utf8');
  assert.equal(R.cleanupTempProfile(good, tempRoot), true);
  assert.equal(fs.existsSync(good), false);

  const wrongPrefix = fs.mkdtempSync(path.join(tempRoot, 'not-t9-stage19-e3-'));
  try {
    assert.throws(() => R.cleanupTempProfile(wrongPrefix, tempRoot), /prefix/);
    assert.equal(fs.existsSync(wrongPrefix), true);
  } finally {
    fs.rmSync(wrongPrefix, { recursive: true, force: true });
  }
  assert.throws(() => R.cleanupTempProfile(path.join(tempRoot, '..', '..', 'Windows'), tempRoot), /outside|prefix/);
  const badCleanup = makeReport();
  badCleanup.integrity.profiles[0].cleaned = false;
  const badResult = R.validateReport(badCleanup);
  assert.equal(badResult.valid, false);
  assert.ok(badResult.errors.some((e) => e.includes('not cleaned')));
  console.log('? E3 integrity: disposable profile cleanup is verified and unsafe paths are refused');
}

function testNoBrowserSimulationInRunner() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'stage19_e3_observatory.js'), 'utf8');
  assert.ok(source.includes("require('playwright')"));
  assert.ok(source.includes("evidenceClass: R.REAL_EVIDENCE_CLASS"));
  assert.ok(source.includes('simulated: false'));
  assert.ok(source.includes('chrome-extension://'));
  assert.ok(!source.includes('vm.runInNewContext'));
  assert.ok(!source.includes('createRuntimeHarness'));
  console.log('? E3 integrity: observatory uses real Playwright Chromium, not the Node VM mock harness');
}

testSummariesAndUnits();
testValidRealShapeAndSyntheticRejection();
testIncompleteScenarios();
testColdWarmSeparationAndUnits();
testAggregatesKeepTagsSeparateAndCsv();
testProfileCleanup();
testNoBrowserSimulationInRunner();
console.log('\nSTAGE 19/E3 INTEGRITY TESTS PASSED');
