'use strict';

/**
 * Stage 19/E3 measurement integrity helpers.
 *
 * These helpers are deliberately independent from the browser runner: they
 * define units, percentile aggregation, CSV/JSON serialization, and strict
 * validation of evidence. A report produced by the real Chromium harness is
 * tagged evidenceClass='real-chromium-extension'; synthetic fixtures are only
 * accepted by validateReport when allowSynthetic is explicitly true in tests.
 */

const SCHEMA_VERSION = 't9-stage19-e3-observatory/v1';
const AGGREGATES_SCHEMA_VERSION = 't9-stage19-e3-aggregates/v1';
const REAL_EVIDENCE_CLASS = 'real-chromium-extension';

const UNITS = Object.freeze({
  ms: 'milliseconds',
  bytes: 'bytes',
  MiB: 'mebibytes (1048576 bytes)',
  KiB: 'kibibytes (1024 bytes)',
  MB: 'decimal megabytes (1000000 bytes)',
  count: 'integer or real count',
  percent: 'percentage 0..100',
  ratio: 'dimensionless ratio',
  bool: '0 or 1'
});

const UNIT_SET = new Set(Object.keys(UNITS));

// Fixed scenario map. cacheState makes the measurement context explicit and
// prevents cold-profile, stopped-worker and warm-worker samples from being
// silently combined by an aggregate.
const REQUIRED_SCENARIOS = Object.freeze({
  cold_fresh_first: {
    cacheState: 'cold_profile_first',
    label: 'new clean profile, first request'
  },
  stopped_sw_first: {
    cacheState: 'stopped_worker_first',
    label: 'service worker stopped, existing IndexedDB, first correct response'
  },
  stopped_sw_full: {
    cacheState: 'stopped_worker_full_symspell',
    label: 'service worker stopped, existing IndexedDB, first response waiting full SymSpell'
  },
  warm_worker_matrix: {
    cacheState: 'warm_worker_matrix',
    label: 'warm worker query cache cold/warm x neural on/off'
  },
  memory_growth: {
    cacheState: 'warm_worker_memory',
    label: 'heap/external/RSS/IDB growth on tabs, iframes, long synthetic typing and release'
  },
  mode_normal: {
    cacheState: 'warm_worker_mode_normal',
    label: 'real normal web sender mode'
  },
  mode_aggregate_only: {
    cacheState: 'warm_worker_mode_aggregate_only',
    label: 'aggregate-only (storeOriginalWords=false) real web sender mode'
  },
  mode_private: {
    cacheState: 'warm_worker_mode_private',
    label: 'real incognito web sender mode'
  },
  punctuation_worker: {
    cacheState: 'warm_worker_punctuation',
    label: 'punctuation-only selection path measured separately'
  }
});

const REQUIRED_SCENARIO_NAMES = Object.freeze(Object.keys(REQUIRED_SCENARIOS));

const CACHE_STATE_ALIASES = Object.freeze({
  cold_fresh_first: 'cold_profile_first',
  stopped_sw_first: 'stopped_worker_first',
  stopped_sw_full: 'stopped_worker_full_symspell'
});

function nearestRank(sorted, p) {
  if (!Array.isArray(sorted) || sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx];
}

function summarize(values) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const nums = values.map((v) => Number(v));
  if (nums.some((v) => !Number.isFinite(v))) {
    throw new Error('summarize received non-finite value');
  }
  const sorted = nums.slice().sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((sum, v) => sum + v, 0) / n;
  const variance = n > 1 ? sorted.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1) : 0;
  const stdev = Math.sqrt(variance);
  return {
    n,
    mean,
    p50: nearestRank(sorted, 0.5),
    p95: nearestRank(sorted, 0.95),
    min: sorted[0],
    max: sorted[n - 1],
    stdev,
    cv: mean !== 0 ? stdev / Math.abs(mean) : null
  };
}

function aggregateKey(measurement) {
  const tags = measurement.tags || {};
  const tagPart = Object.keys(tags)
    .sort()
    .map((k) => `${k}=${tags[k]}`)
    .join(',');
  return `${measurement.scenario}\u0000${measurement.metric}\u0000${measurement.unit}\u0000${tagPart}`;
}

function buildAggregateRows(raw) {
  if (!raw || typeof raw !== 'object' || !raw.scenarios) {
    throw new Error('raw report has no scenarios');
  }
  const groups = new Map();
  const scenarioNames = Object.keys(raw.scenarios);
  for (const scenarioName of scenarioNames) {
    const scenario = raw.scenarios[scenarioName];
    const measurements = Array.isArray(scenario && scenario.measurements) ? scenario.measurements : [];
    for (const m of measurements) {
      if (!m || typeof m.metric !== 'string' || !m.metric) {
        throw new Error(`measurement without metric in ${scenarioName}`);
      }
      if (!UNIT_SET.has(m.unit)) {
        throw new Error(`unknown unit "${m.unit}" for ${scenarioName}/${m.metric}`);
      }
      const value = Number(m.value);
      if (!Number.isFinite(value)) {
        throw new Error(`non-finite value for ${scenarioName}/${m.metric}`);
      }
      const key = aggregateKey({ ...m, scenario: scenarioName });
      let group = groups.get(key);
      if (!group) {
        group = {
          scenario: scenarioName,
          metric: m.metric,
          unit: m.unit,
          tags: Object.assign({}, m.tags || {}),
          values: []
        };
        groups.set(key, group);
      }
      group.values.push(value);
    }
  }
  const rows = [];
  for (const group of Array.from(groups.values()).sort((a, b) =>
    aggregateKey({ scenario: a.scenario, metric: a.metric, unit: a.unit, tags: a.tags }).localeCompare(
      aggregateKey({ scenario: b.scenario, metric: b.metric, unit: b.unit, tags: b.tags })
    )
  )) {
    const stats = summarize(group.values);
    rows.push({
      scenario: group.scenario,
      metric: group.metric,
      unit: group.unit,
      tags: group.tags,
      n: stats.n,
      mean: stats.mean,
      p50: stats.p50,
      p95: stats.p95,
      min: stats.min,
      max: stats.max,
      stdev: stats.stdev,
      cv: stats.cv
    });
  }
  return rows;
}

function csvEscape(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function formatAggregatesCsv(rows) {
  const header = ['scenario', 'metric', 'unit', 'tags', 'n', 'mean', 'p50', 'p95', 'min', 'max', 'stdev', 'cv'];
  const lines = [header.join(',')];
  for (const row of rows) {
    const tags = Object.keys(row.tags || {})
      .sort()
      .map((k) => `${k}=${row.tags[k]}`)
      .join(';');
    lines.push(
      [
        row.scenario,
        row.metric,
        row.unit,
        tags,
        row.n,
        row.mean,
        row.p50,
        row.p95,
        row.min,
        row.max,
        row.stdev,
        row.cv
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  return lines.join('\n') + '\n';
}

function validateReport(raw, options = {}) {
  const errors = [];
  const allowSynthetic = options.allowSynthetic === true;
  const requireAll = options.requireAll !== false;
  const requireCleanProfiles = options.requireCleanProfiles !== false;
  if (!raw || typeof raw !== 'object') {
    throw new Error('report is not an object');
  }
  if (raw.schema !== SCHEMA_VERSION) errors.push(`schema must be ${SCHEMA_VERSION}`);
  if (raw.evidenceClass !== REAL_EVIDENCE_CLASS) {
    if (!(allowSynthetic && raw.evidenceClass === 'test-fixture')) {
      errors.push(`evidenceClass must be ${REAL_EVIDENCE_CLASS}`);
    }
  }
  if (raw.simulated === true && !allowSynthetic) {
    errors.push('simulated report is not accepted as real browser evidence');
  }
  if (raw.simulated !== false && !allowSynthetic) {
    errors.push('simulated marker must be explicit false');
  }
  if (!raw.environment || typeof raw.environment !== 'object') {
    errors.push('environment metadata is required');
  } else if (!allowSynthetic) {
    const browser = raw.environment.browser || {};
    const runtime = raw.environment.runtime || {};
    if (browser.kind !== 'chromium') errors.push('environment.browser.kind must be chromium');
    if (!browser.version || typeof browser.version !== 'string') errors.push('browser.version is required');
    if (browser.realBrowser !== true) errors.push('browser.realBrowser must be true');
    if (!raw.environment.node || !raw.environment.node.version) errors.push('Node version is required');
    if (!raw.environment.cpu || !raw.environment.cpu.model) errors.push('CPU model is required');
    if (!runtime.extensionServiceWorkerUrl || !/^chrome-extension:\/\//.test(runtime.extensionServiceWorkerUrl)) {
      errors.push('real chrome-extension service worker URL is required');
    }
  }

  if (!raw.scenarios || typeof raw.scenarios !== 'object') {
    errors.push('scenarios map is required');
  } else {
    for (const name of REQUIRED_SCENARIO_NAMES) {
      const scenario = raw.scenarios[name];
      if (!scenario) {
        errors.push(`missing required scenario ${name}`);
        continue;
      }
      if (scenario.status !== 'measured') {
        if (requireAll || !scenario.reason) {
          errors.push(`scenario ${name} not measured (status=${scenario.status || 'missing'}${scenario.reason ? ', reason=' + scenario.reason : ''})`);
        }
        continue;
      }
      if (!Array.isArray(scenario.runs) || scenario.runs.length === 0) {
        errors.push(`scenario ${name} has no runs`);
      }
      if (!Array.isArray(scenario.measurements) || scenario.measurements.length === 0) {
        errors.push(`scenario ${name} has no measurements`);
        continue;
      }
      const expectedCacheState = REQUIRED_SCENARIOS[name].cacheState;
      for (let i = 0; i < scenario.measurements.length; i += 1) {
        const m = scenario.measurements[i];
        const where = `${name}[${i}]`;
        if (!m || typeof m.metric !== 'string' || !m.metric) {
          errors.push(`${where} missing metric`);
          continue;
        }
        if (!UNIT_SET.has(m.unit)) {
          errors.push(`${where} unknown unit ${JSON.stringify(m.unit)}`);
        }
        if (!Number.isFinite(Number(m.value))) {
          errors.push(`${where} non-finite value for ${m.metric}`);
        }
        if (!m.tags || typeof m.tags !== 'object') {
          errors.push(`${where} missing tags`);
          continue;
        }
        if (name !== 'warm_worker_matrix' && m.tags.cacheState !== expectedCacheState) {
          errors.push(`${where} cacheState must be ${expectedCacheState}, got ${JSON.stringify(m.tags.cacheState)}`);
        }
        if (name === 'warm_worker_matrix') {
          if (m.metric !== 'cache_result_mismatch_total') {
            if (m.tags.queryCache !== 'cold' && m.tags.queryCache !== 'warm') {
              errors.push(`${where} warm matrix sample must tag queryCache cold|warm`);
            }
            if (m.tags.neural !== 'on' && m.tags.neural !== 'off') {
              errors.push(`${where} warm matrix sample must tag neural on|off`);
            }
          }
          if (m.tags.cacheState !== 'warm_worker_matrix') {
            errors.push(`${where} cacheState must be warm_worker_matrix`);
          }
        }
      }
    }
    // Reject unknown status values / silent omissions of extra scenarios.
    for (const [name, scenario] of Object.entries(raw.scenarios)) {
      if (!scenario || typeof scenario !== 'object') continue;
      if (!['measured', 'failed', 'not_run', 'skipped'].includes(scenario.status)) {
        errors.push(`scenario ${name} has invalid status ${JSON.stringify(scenario.status)}`);
      }
      if (scenario.status !== 'measured' && !scenario.reason) {
        errors.push(`scenario ${name} is ${scenario.status} without an explicit reason`);
      }
    }
  }

  if (requireCleanProfiles && !allowSynthetic) {
    const profiles = raw.integrity && Array.isArray(raw.integrity.profiles) ? raw.integrity.profiles : null;
    if (!profiles || profiles.length === 0) {
      errors.push('integrity.profiles must list disposable profiles');
    } else {
      for (const p of profiles) {
        if (!p || typeof p.profileId !== 'string' || !p.profileId) {
          errors.push('profile entry missing profileId');
        }
        if (p.cleaned !== true) errors.push(`profile ${p && p.profileId} was not cleaned`);
        if (p.tempRoot !== true) errors.push(`profile ${p && p.profileId} was not created under an OS temp root`);
      }
    }
    if (!raw.integrity || raw.integrity.noColdWarmMix !== true) {
      errors.push('integrity.noColdWarmMix must be true');
    }
    if (raw.integrity && raw.integrity.unitsDeclared !== true) {
      errors.push('integrity.unitsDeclared must be true');
    }
  }

  // Aggregate computation also verifies every unit/value again and never merges tags.
  try {
    buildAggregateRows(raw);
  } catch (err) {
    errors.push(`aggregate build failed: ${err.message}`);
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

function assertValidReport(raw, options = {}) {
  const result = validateReport(raw, options);
  if (!result.valid) {
    const err = new Error(`Stage 19/E3 report integrity failed:\n- ${result.errors.join('\n- ')}`);
    err.errors = result.errors;
    throw err;
  }
  return result;
}

function assertSafeTempProfilePath(profileDir, tempRoot) {
  if (!profileDir || typeof profileDir !== 'string') throw new Error('profileDir is required');
  const os = require('node:os');
  const path = require('node:path');
  const root = path.resolve(tempRoot || os.tmpdir());
  const resolved = path.resolve(profileDir);
  if (path.dirname(resolved) !== root) {
    throw new Error('refusing to remove profile outside temp root');
  }
  if (!path.basename(resolved).startsWith('t9-stage19-e3-')) {
    throw new Error('refusing to remove profile without t9-stage19-e3- prefix');
  }
  return resolved;
}

function cleanupTempProfile(profileDir, tempRoot) {
  const fs = require('node:fs');
  const resolved = assertSafeTempProfilePath(profileDir, tempRoot);
  fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  return !fs.existsSync(resolved);
}

module.exports = {
  SCHEMA_VERSION,
  AGGREGATES_SCHEMA_VERSION,
  REAL_EVIDENCE_CLASS,
  UNITS,
  UNIT_SET,
  REQUIRED_SCENARIOS,
  REQUIRED_SCENARIO_NAMES,
  CACHE_STATE_ALIASES,
  nearestRank,
  summarize,
  buildAggregateRows,
  formatAggregatesCsv,
  validateReport,
  assertValidReport,
  assertSafeTempProfilePath,
  cleanupTempProfile
};
