#!/usr/bin/env node
'use strict';

/**
 * Independent autocorrect quality benchmark.
 *
 * Runs the production engine (engine.js + background.js) in a clean VM sandbox
 * against research/data/research_cases.json or (with --holdout) the closed
 * holdout_cases.json. Does not modify production code or models.
 *
 * Usage:
 *   node research/autocorrect-quality/benchmark.js
 *   node research/autocorrect-quality/benchmark.js --mode normal --json research/autocorrect-quality/results/research_results.json
 *   node research/autocorrect-quality/benchmark.js --holdout --json research/autocorrect-quality/results/holdout_results.json
 *
 * Metrics (strict, unambiguous cases only):
 *   Positive case: expected correction E for input word (or span).
 *     TP            -> engine made exactly the expected correction.
 *     FN (miss)     -> no change.
 *     FN_wrong      -> engine changed to a different value (also counted as FP in precision).
 *   Negative case: expected no change.
 *     TN            -> no change.
 *     FP            -> any change (wrong intervention).
 *   Precision = TP / (TP + FP_negative + FN_wrong)   [correct / all interventions]
 *   Recall    = TP / (TP + FN_miss + FN_wrong)       [correct / all expected corrections]
 *   F1        = 2 * P * R / (P + R)
 *   FPR       = FP_negative / (FP_negative + TN)     [false positives on negative cases]
 * Ambiguous cases are reported separately and excluded from strict metrics.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..', '..');
const DATA_DIR = path.join(HERE, 'data');

const CATEGORY_ORDER = [
  'common_typos',
  'missing_transposed_letters',
  'adjacent_key_errors',
  'doubled_letters',
  'colloquial_slang',
  'technical_vocabulary',
  'anglicisms_brands',
  'russian_morphology',
  'joined_split_words',
  'mixed_layout',
  'context_ambiguous_words',
  'correct_no_change'
];

function createRuntimeEnv(mode) {
  const mockExtensionBase = 'chrome-extension://benchmark-test-id/';
  const storageData = {
    ...require(path.join(ROOT, 'tests/helpers/disclosure')).accepted(),
    enabled: true,
    autocorrectTypos: true,
    autocorrectLayout: true,
    autocorrectAggressiveness: mode || 'normal',
    yoMode: 'force',
    keyboardProximity: true,
    hyphenSupport: true,
    ignoreUppercase: true,
    protectSlang: true,
    adaptiveAutocorrect: true,
    minAutocorrectLength: 3,
    priorityLanguage: 'auto',
    layoutDirection: 'both',
    autoCapitalize: false,
    learningEnabled: false
  };
  const listeners = [];
  const storageListeners = [];
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const chrome = {
    runtime: {
      lastError: null,
      getURL: (rel) => rel === '' ? mockExtensionBase : path.join(ROOT, rel),
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onInstalled: { addListener() {} }
    },
    storage: {
      local: {
        get(defaults, cb) {
          const out = {};
          if (defaults && typeof defaults === 'object') {
            for (const k of Object.keys(defaults)) {
              out[k] = k in storageData ? clone(storageData[k]) : clone(defaults[k]);
            }
          }
          if (cb) cb(out);
          return Promise.resolve(out);
        },
        set(items, cb) {
          for (const k of Object.keys(items)) storageData[k] = clone(items[k]);
          if (cb) cb();
          return Promise.resolve();
        }
      },
      onChanged: { addListener: (fn) => storageListeners.push(fn) }
    }
  };
  const sandbox = {
    console, setTimeout, clearTimeout, performance: globalThis.performance, URL,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    chrome,
    fetch(p) {
      const buf = fs.readFileSync(p);
      return Promise.resolve({
        ok: true,
        body: new Blob([buf]).stream(),
        arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
        text: () => Promise.resolve(buf.toString('utf8')),
        json: () => Promise.resolve(JSON.parse(buf.toString('utf8')))
      });
    },
    importScripts(...files) {
      for (const f of files) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
      }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);

  vm.runInContext(fs.readFileSync(path.join(ROOT, 'languages.js'), 'utf8'), ctx, { filename: 'languages.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'settings.js'), 'utf8'), ctx, { filename: 'settings.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine.js'), 'utf8'), ctx, { filename: 'engine.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });

  function send(msg) {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (resp) => {
        if (done) return;
        done = true;
        resolve(resp);
      };
      let handled = false;
      for (const fn of listeners) {
        // The benchmark warm-up mirrors a direct options-page diagnostic request.
        const sender = msg.type === 'T9_STATS' ? { url: mockExtensionBase + 'options.html' } : {};
        if (fn(require(path.join(ROOT, 'tests/helpers/disclosure')).editorMessage(storageData, msg), sender, finish) === true) handled = true;
      }
      if (!handled && !done) reject(new Error('Unhandled message ' + msg.type));
    });
  }
  return { send, sandbox, storageData };
}

function norm(s) {
  // Case-insensitive, whitespace-normalized and е/ё-folded comparison:
  // yoMode=force deliberately inserts ё, which must not count as a wrong word.
  return String(s == null ? '' : s).trim().replace(/\s+/g, ' ').toLowerCase().replace(/ё/g, 'е');
}

function lc(s) {
  return String(s == null ? '' : s).trim().toLowerCase();
}

function baseSpan(c) {
  return c.prevWord ? `${c.prevWord} ${c.word}` : c.word;
}

function describeResponse(c, res) {
  if (!res || res.ok !== true) {
    return {
      ok: false,
      auto: null,
      reason: null,
      replacePrev: false,
      prevReplacement: null,
      actualWord: c.word,
      actualSpan: baseSpan(c),
      changed: false,
      cached: false
    };
  }
  const auto = res.autocorrect == null ? null : String(res.autocorrect);
  const reason = res.autocorrectReason || null;
  const replacePrev = Boolean(res.replacePrevWord && c.prevWord);
  const prevReplacement = res.prevReplacement == null ? null : String(res.prevReplacement);
  let actualSpan = baseSpan(c);
  if (auto != null) {
    if (replacePrev) {
      if (prevReplacement != null) actualSpan = `${prevReplacement} ${c.word}`;
      else actualSpan = auto;
    } else {
      actualSpan = c.prevWord ? `${c.prevWord} ${auto}` : auto;
    }
  }
  let actualWord = c.word;
  if (auto != null && !replacePrev) actualWord = auto;
  else if (auto != null && replacePrev && prevReplacement == null) actualWord = auto;
  else if (replacePrev && prevReplacement != null) actualWord = c.word;

  const changed =
    (auto != null && !replacePrev && norm(auto) !== norm(c.word)) ||
    (replacePrev && auto != null && norm(auto) !== norm(baseSpan(c)) && norm(auto) !== norm(c.word)) ||
    (replacePrev && prevReplacement != null && norm(prevReplacement) !== norm(c.prevWord || ''));
  return {
    ok: true,
    auto,
    reason,
    replacePrev,
    prevReplacement,
    actualWord,
    actualSpan,
    changed,
    cached: Boolean(res.cached)
  };
}

function classifyCase(c, res) {
  const d = describeResponse(c, res);
  if (c.expectedType === 'no_change') {
    if (d.changed) return { ...d, outcome: 'FP' };
    return { ...d, outcome: 'TN' };
  }
  let matched = false;
  if (c.expectedScope === 'span') {
    matched = d.changed && norm(d.actualSpan) === norm(c.expected);
  } else {
    // Word scope: only a direct replacement of the current word counts.
    const directWord = d.ok && d.auto != null && !d.replacePrev ? d.auto : null;
    matched = directWord != null && norm(directWord) === norm(c.expected);
  }
  if (matched) return { ...d, outcome: 'TP' };
  if (d.changed) return { ...d, outcome: 'FN_wrong' };
  return { ...d, outcome: 'FN' };
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const pos = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function pct(n, d) {
  if (!d) return 0;
  return (n / d) * 100;
}

function round(n, digits = 3) {
  if (n == null || !Number.isFinite(n)) return null;
  const m = 10 ** digits;
  return Math.round(n * m) / m;
}

function summarizeGroup(rows) {
  const pos = rows.filter((r) => r.case.expectedType === 'correct');
  const neg = rows.filter((r) => r.case.expectedType === 'no_change');
  let tp = 0;
  let fn = 0;
  let fnWrong = 0;
  let fp = 0;
  let tn = 0;
  for (const r of rows) {
    if (r.outcome === 'TP') tp += 1;
    else if (r.outcome === 'FN') fn += 1;
    else if (r.outcome === 'FN_wrong') fnWrong += 1;
    else if (r.outcome === 'FP') fp += 1;
    else if (r.outcome === 'TN') tn += 1;
  }
  const interventions = tp + fp + fnWrong;
  const precision = interventions > 0 ? tp / interventions : null;
  const positivesTotal = pos.length;
  const negativesTotal = neg.length;
  const recall = positivesTotal > 0 ? tp / positivesTotal : null;
  const f1 = precision != null && recall != null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : null;
  const fpr = negativesTotal > 0 ? fp / negativesTotal : null;
  const wallSorted = rows.map((r) => r.wallMs).filter(Number.isFinite).sort((a, b) => a - b);
  const engineSorted = rows.map((r) => r.engineMs).filter(Number.isFinite).sort((a, b) => a - b);
  return {
    total: rows.length,
    positives: positivesTotal,
    negatives: negativesTotal,
    tp,
    fn,
    fnWrong,
    fp,
    tn,
    precision: precision == null ? null : round(precision, 6),
    recall: recall == null ? null : round(recall, 6),
    f1: f1 == null ? null : round(f1, 6),
    fpr: fpr == null ? null : round(fpr, 6),
    precisionPct: precision == null ? null : round(precision * 100, 2),
    recallPct: recall == null ? null : round(recall * 100, 2),
    f1Pct: f1 == null ? null : round(f1 * 100, 2),
    fprPct: fpr == null ? null : round(fpr * 100, 2),
    latencyEngineMs: {
      p50: round(percentile(engineSorted, 50)),
      p95: round(percentile(engineSorted, 95)),
      p99: round(percentile(engineSorted, 99)),
      max: upcomingMax(engineSorted)
    },
    latencyWallMs: {
      p50: round(percentile(wallSorted, 50)),
      p95: round(percentile(wallSorted, 95)),
      p99: round(percentile(wallSorted, 99)),
      max: upcomingMax(wallSorted)
    }
  };
}

function upcomingMax(arr) {
  return arr.length ? round(arr[arr.length - 1]) : null;
}

async function runBenchmark(options) {
  const holdout = Boolean(options.holdout);
  const mode = options.mode || 'normal';
  const dataFile = holdout
    ? path.join(DATA_DIR, 'holdout_cases.json')
    : path.join(DATA_DIR, 'research_cases.json');
  if (!fs.existsSync(dataFile)) {
    throw new Error(`Dataset not found: ${dataFile}. Run tools/build_datasets.js first.`);
  }
  const doc = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  const strictCases = Array.isArray(doc.cases) ? doc.cases : [];
  const ambiguousCases = Array.isArray(doc.ambiguousCases) ? doc.ambiguousCases : [];

  const { send } = createRuntimeEnv(mode);
  const stats = await send({ type: 'T9_STATS', waitSymSpell: true });
  if (!stats || stats.ok !== true) throw new Error('Engine failed to initialize: ' + JSON.stringify(stats));

  // Warmup (excluded from latency measurements)
  for (const w of ['првиет', 'привет', 'hello']) {
    await send({ type: 'T9_AUTOCORRECT', word: w });
  }

  function buildMessage(c) {
    return {
      type: 'T9_AUTOCORRECT',
      word: c.word,
      prevWord: c.prevWord || '',
      prev2Word: c.prev2Word || '',
      prev3Word: c.prev3Word || '',
      prevPunct: c.prevPunct || '',
      isBOS: Boolean(c.isBOS)
    };
  }

  const rows = [];
  let apiErrors = 0;
  const startedAll = performance.now();
  for (const c of strictCases) {
    const t0 = performance.now();
    const res = await send(buildMessage(c));
    const wallMs = performance.now() - t0;
    if (!res || res.ok !== true) apiErrors += 1;
    const outcome = classifyCase(c, res);
    const engineMs = res && Number.isFinite(res.tookMs) ? res.tookMs : NaN;
    rows.push({
      case: c,
      outcome: outcome.outcome,
      res: {
        ok: res ? res.ok : false,
        autocorrect: res ? res.autocorrect : null,
        autocorrectReason: res ? res.autocorrectReason : null,
        replacePrevWord: Boolean(res && res.replacePrevWord),
        prevReplacement: res ? res.prevReplacement || null : null,
        cached: Boolean(res && res.cached)
      },
      actualWord: outcome.actualWord,
      actualSpan: outcome.actualSpan,
      changed: outcome.changed,
      wallMs,
      engineMs
    });
  }
  const totalElapsedMs = performance.now() - startedAll;

  // Ambiguous cases: never part of strict metrics; collect separately for analysis.
  const ambiguousRows = [];
  for (const c of ambiguousCases) {
    const t0 = performance.now();
    const res = await send(buildMessage(c));
    const wallMs = performance.now() - t0;
    const out = describeResponse(c, res);
    ambiguousRows.push({
      case: c,
      actualWord: out.actualWord,
      actualSpan: out.actualSpan,
      changed: out.changed,
      autocorrect: out.auto,
      reason: out.reason,
      replacePrevWord: out.replacePrev,
      prevReplacement: out.prevReplacement,
      wallMs
    });
  }

  const overall = summarizeGroup(rows);
  const byCategory = {};
  for (const cat of CATEGORY_ORDER) {
    const catRows = rows.filter((r) => r.case.category === cat);
    if (!catRows.length) continue;
    byCategory[cat] = summarizeGroup(catRows);
  }
  for (const cat of Object.keys(byCategory)) {
    if (!CATEGORY_ORDER.includes(cat)) delete byCategory[cat];
  }
  const bySubcategory = {};
  for (const r of rows) {
    const key = `${r.case.category}/${r.case.subcategory}`;
    if (!bySubcategory[key]) bySubcategory[key] = [];
    bySubcategory[key].push(r);
  }
  const subcategorySummary = {};
  for (const [k, v] of Object.entries(bySubcategory)) {
    subcategorySummary[k] = summarizeGroup(v);
  }

  const reasonCounts = {};
  const outcomeByReason = {};
  for (const r of rows) {
    const reason = r.res.autocorrectReason || '(none)';
    reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
    const ok = r.outcome === 'TP' || r.outcome === 'TN';
    if (!outcomeByReason[reason]) outcomeByReason[reason] = { total: 0, good: 0, rows: 0 };
    outcomeByReason[reason].total += 1;
    if (ok) outcomeByReason[reason].good += 1;
  }

  const failures = rows
    .filter((r) => r.outcome === 'FP' || r.outcome === 'FN' || r.outcome === 'FN_wrong')
    .map((r) => ({
      id: r.case.id,
      category: r.case.category,
      subcategory: r.case.subcategory,
      input: r.case.prevWord ? `${r.case.prevWord} ${r.case.word}` : r.case.word,
      word: r.case.word,
      prevWord: r.case.prevWord || '',
      prev2Word: r.case.prev2Word || '',
      expectedType: r.case.expectedType,
      expected: r.case.expected || null,
      expectedScope: r.case.expectedScope || null,
      actual: r.actualSpan,
      actualWord: r.actualWord,
      outcome: r.outcome,
      reason: r.res.autocorrectReason,
      replacePrevWord: r.res.replacePrevWord,
      prevReplacement: r.res.prevReplacement
    }));

  const ambiguousChanged = ambiguousRows.filter((r) => r.changed);
  const ambiguousSummary = {
    total: ambiguousRows.length,
    changed: ambiguousChanged.length,
    unchanged: ambiguousRows.length - ambiguousChanged.length,
    byCategory: {},
    changedExamples: ambiguousChanged.slice(0, 60).map((r) => ({
      id: r.case.id,
      category: r.case.category,
      subcategory: r.case.subcategory,
      input: r.case.prevWord ? `${r.case.prevWord} ${r.case.word}` : r.case.word,
      word: r.case.word,
      actual: r.actualSpan,
      actualWord: r.actualWord,
      autocorrect: r.autocorrect,
      reason: r.reason,
      rationale: r.case.rationale || ''
    }))
  };
  for (const r of ambiguousRows) {
    const cat = r.case.category;
    if (!ambiguousSummary.byCategory[cat]) ambiguousSummary.byCategory[cat] = { total: 0, changed: 0 };
    ambiguousSummary.byCategory[cat].total += 1;
    if (r.changed) ambiguousSummary.byCategory[cat].changed += 1;
  }

  const result = {
    meta: {
      generatedAt: new Date().toISOString(),
      dataset: path.relative(ROOT, dataFile).replace(/\\/g, '/'),
      datasetName: doc.name || '',
      mode,
      holdout,
      node: process.version,
      engineStats: {
        totalWords: stats.totalWords,
        ruWords: stats.ruWords,
        enWords: stats.enWords,
        symSpellReady: Boolean(stats.symSpellReady),
        symSpellCpuMs: round(stats.symSpellCpuMs || 0, 1),
        symSpellWallMs: round(stats.symSpellWallMs || 0, 1)
      },
      elapsedMs: round(totalElapsedMs, 1),
      apiErrors
    },
    metrics: {
      definitions: {
        precision: 'TP / (TP + FP_negative + FN_wrong)',
        recall: 'TP / all positive cases',
        f1: '2PR/(P+R)',
        fpr: 'FP_negative / all negative cases'
      },
      overall,
      byCategory,
      bySubcategory: subcategorySummary
    },
    ambiguous: holdout ? undefined : ambiguousSummary,
    reasonCounts,
    failures: holdout ? undefined : failures
  };

  return result;
}

function fmtPct(v) {
  return v == null ? 'n/a' : `${v}%`;
}

function printSummary(result) {
  const m = result.metrics.overall;
  console.log('=== INDEPENDENT AUTOCORRECT QUALITY ===');
  console.log(`Dataset: ${result.meta.datasetName || result.meta.dataset} | mode=${result.meta.mode} | holdout=${result.meta.holdout}`);
  console.log(`Strict cases: ${m.total} (positives=${m.positives}, negatives=${m.negatives}, negative share=${((m.negatives / m.total) * 100).toFixed(1)}%)`);
  console.log(`TP=${m.tp} FN(miss)=${m.fn} FN(wrong target)=${m.fnWrong} FP=${m.fp} TN=${m.tn} | apiErrors=${result.meta.apiErrors}`);
  console.log(`Precision=${fmtPct(m.precisionPct)}  Recall=${fmtPct(m.recallPct)}  F1=${fmtPct(m.f1Pct)}  FPR=${fmtPct(m.fprPct)}`);
  console.log(`Engine latency ms: p50=${m.latencyEngineMs.p50} p95=${m.latencyEngineMs.p95} p99=${m.latencyEngineMs.p99} max=${m.latencyEngineMs.max}`);
  console.log(`Wall latency ms  : p50=${m.latencyWallMs.p50} p95=${m.latencyWallMs.p95} p99=${m.latencyWallMs.p99} max=${m.latencyWallMs.max}`);
  console.log('\n=== BY CATEGORY ===');
  for (const [cat, s] of Object.entries(result.metrics.byCategory)) {
    console.log(
      `${cat.padEnd(27)} n=${String(s.total).padStart(4)} pos=${String(s.positives).padStart(3)} neg=${String(s.negatives).padStart(3)} ` +
        `P=${fmtPct(s.precisionPct)} R=${fmtPct(s.recallPct)} F1=${fmtPct(s.f1Pct)} FPR=${fmtPct(s.fprPct)} ` +
        `[TP=${s.tp} FN=${s.fn} FNW=${s.fnWrong} FP=${s.fp} TN=${s.tn}] p95eng=${s.latencyEngineMs.p95}ms`
    );
  }
  if (result.ambiguous) {
    console.log('\n=== AMBIGUOUS CASES (excluded from strict metrics) ===');
    console.log(`total=${result.ambiguous.total}, changed=${result.ambiguous.changed}, unchanged=${result.ambiguous.unchanged}`);
    for (const [cat, v] of Object.entries(result.ambiguous.byCategory)) {
      console.log(`  ${cat.padEnd(27)} total=${v.total} changed=${v.changed}`);
    }
  } else {
    console.log('\n(Holdout run: per-case failures intentionally not printed or saved.)');
  }
  console.log('\n=== REASONS ===');
  console.log(JSON.stringify(result.reasonCounts));
}

async function main() {
  const args = process.argv.slice(2);
  const opts = { holdout: false, mode: 'normal', json: null };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--holdout') opts.holdout = true;
    else if (a === '--mode' || a === '--aggressiveness') opts.mode = args[++i] || 'normal';
    else if (a === '--json') opts.json = args[++i];
    else if (a === '--help' || a === '-h') {
      console.log('Usage: node research/autocorrect-quality/benchmark.js [--holdout] [--mode normal] [--json <file>]');
      return;
    }
  }
  if (!['soft', 'normal', 'strict'].includes(opts.mode)) throw new Error('Unknown mode: ' + opts.mode);
  const result = await runBenchmark(opts);
  printSummary(result);
  if (opts.json) {
    const abs = path.isAbsolute(opts.json) ? opts.json : path.resolve(ROOT, opts.json);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JSON.stringify(result, null, 2) + '\n');
    console.log(`\nSaved: ${path.relative(ROOT, abs).replace(/\\/g, '/')}`);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('BENCHMARK ERROR:', err);
    process.exitCode = 1;
  });
}

module.exports = { runBenchmark, classifyCase, describeResponse, summarizeGroup, percentile, createRuntimeEnv };
