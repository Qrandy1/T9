#!/usr/bin/env node
'use strict';

/**
 * Stage 19/E4-A targeted performance harness on the real Chromium MV3 extension.
 *
 * It reproduces the E3 warm-worker matrix and isolates one-time cold context
 * initialization (neural semantic iso statistics + prefix buckets) from
 * per-request work. It also profiles the first slow RU/EN contextual queries
 * through CDP Profiler and compares profiler-on vs profiler-off overhead.
 *
 * Disposable profiles only (os.tmpdir()/t9-stage19-e4-*), never a normal
 * browser profile. Does not change production data or settings on disk.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const B = require('./stage19_e3_browser');
const R = require('./stage19_e3_report');

const ROOT = path.resolve(__dirname, '..');
const EXTENSION_DIR = path.join(ROOT, 'dist', 'chrome');

const PRIMARY_QUERY = Object.freeze({ type: 'T9_QUERY', prefix: 'прив', limit: 5 });

const WARM_CASES = Object.freeze([
  { id: 'q_priv', message: { type: 'T9_QUERY', prefix: 'прив', limit: 5 } },
  { id: 'q_prog', message: { type: 'T9_QUERY', prefix: 'прог', limit: 5 } },
  { id: 'q_hel', message: { type: 'T9_QUERY', prefix: 'hel', limit: 5 } },
  { id: 'q_wor', message: { type: 'T9_QUERY', prefix: 'wor', limit: 5 } },
  { id: 'q_ctx_ru', message: { type: 'T9_QUERY', prefix: 'ко', prevWord: 'сформировать', limit: 5 } },
  { id: 'q_ctx_en', message: { type: 'T9_QUERY', prefix: 're', prevWord: 'please', limit: 5 } },
  { id: 'a_priv', message: { type: 'T9_AUTOCORRECT', word: 'привеи' } },
  { id: 'a_thst', message: { type: 'T9_AUTOCORRECT', word: 'thst' } },
  { id: 'a_teh', message: { type: 'T9_AUTOCORRECT', word: 'teh' } },
  { id: 'a_ctx', message: { type: 'T9_AUTOCORRECT', word: 'привеи', prevWord: 'я' } }
]);

const CONTEXT_CASES = new Set(['q_ctx_ru', 'q_ctx_en']);

function parseArgs(argv) {
  const args = {
    runs: 7,
    steadyReps: 7,
    outDir: path.join(ROOT, 'docs', 'stage19_e4', 'latest'),
    skipProfiles: false
  };
  for (const token of argv) {
    if (token.startsWith('--runs=')) args.runs = Math.max(1, Number(token.split('=')[1]) || 1);
    else if (token.startsWith('--steady-reps=')) args.steadyReps = Math.max(1, Number(token.split('=')[1]) || 1);
    else if (token.startsWith('--out-dir=')) args.outDir = path.resolve(token.slice('--out-dir='.length));
    else if (token === '--skip-profiles') args.skipProfiles = true;
  }
  return args;
}

function sha256String(s) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

function responseFingerprint(response) {
  if (!response || typeof response !== 'object') return String(response);
  const normalized = {
    ok: Boolean(response.ok),
    blocked: Boolean(response.blocked),
    reason: response.reason === undefined ? null : response.reason,
    suggestions: Array.isArray(response.suggestions) ? response.suggestions : null,
    suggestionSources: Array.isArray(response.suggestionSources) ? response.suggestionSources : null,
    autocorrect: response.autocorrect === undefined ? null : response.autocorrect,
    autocorrectReason: response.autocorrectReason === undefined ? null : response.autocorrectReason,
    replacePrevWord: Boolean(response.replacePrevWord),
    prevReplacement: response.prevReplacement === undefined ? null : response.prevReplacement,
    composePhrase: response.composePhrase === undefined ? null : response.composePhrase,
    composeWord2: response.composeWord2 === undefined ? null : response.composeWord2,
    translitWord: response.translitWord === undefined ? null : response.translitWord,
    fixedText: response.fixedText === undefined ? null : response.fixedText,
    changedCount: response.changedCount === undefined ? null : response.changedCount,
    edits: Array.isArray(response.edits) ? response.edits : null
  };
  return JSON.stringify(normalized);
}

function createProfile(kind, profiles) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `t9-stage19-e4-${kind}-`));
  const record = {
    profileId: path.basename(dir),
    kind,
    cleaned: false,
    tempRoot: path.dirname(path.resolve(dir)) === path.resolve(os.tmpdir())
  };
  profiles.push({ dir, record });
  return { dir, record };
}

function cleanupE4Profile(entry) {
  const resolved = path.resolve(entry.dir);
  const root = path.resolve(os.tmpdir());
  if (path.dirname(resolved) !== root || !path.basename(resolved).startsWith('t9-stage19-e4-')) {
    throw new Error(`refusing to remove non-E4 profile ${resolved}`);
  }
  fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  const ok = !fs.existsSync(resolved);
  entry.record.cleaned = ok;
  return ok;
}

function summarizeCpuProfile(profile) {
  const parent = new Map();
  for (const n of profile.nodes) {
    for (const c of n.children || []) parent.set(c, n.id);
  }
  const selfUs = new Map();
  for (let i = 0; i < profile.samples.length; i += 1) {
    const id = profile.samples[i];
    selfUs.set(id, (selfUs.get(id) || 0) + (profile.timeDeltas[i] || 0));
  }
  const inclusiveUs = new Map();
  for (const [id, us] of selfUs) {
    let cur = id;
    while (cur !== undefined) {
      inclusiveUs.set(cur, (inclusiveUs.get(cur) || 0) + us);
      cur = parent.get(cur);
    }
  }
  const byKey = new Map();
  for (const n of profile.nodes) {
    const cf = n.callFrame || {};
    const file = (cf.url || '').split('/').pop();
    const fn = cf.functionName || '(anonymous)';
    if (!file) {
      // Keep idle/gc/program pseudo frames only when meaningful.
      if (fn === '(idle)') {
        // idle excluded from active rows
      }
      continue;
    }
    if (file !== 'engine.js' && file !== 'background.js') continue;
    const key = `${file}:${cf.lineNumber + 1}:${fn}`;
    const cur = byKey.get(key) || { fn, file, line: cf.lineNumber + 1, selfMs: 0, incMs: 0 };
    cur.selfMs += (selfUs.get(n.id) || 0) / 1000;
    cur.incMs += (inclusiveUs.get(n.id) || 0) / 1000;
    byKey.set(key, cur);
  }
  const rows = Array.from(byKey.values()).filter((r) => r.selfMs > 0 || r.incMs > 0);
  const bySelf = rows.slice().sort((a, b) => b.selfMs - a.selfMs);
  const byInc = rows.slice().sort((a, b) => b.incMs - a.incMs);

  const pseudo = {};
  for (const n of profile.nodes) {
    const fn = (n.callFrame && n.callFrame.functionName) || '';
    if (fn === '(idle)' || fn === '(garbage collector)' || fn === '(program)') {
      pseudo[fn] = (pseudo[fn] || 0) + (selfUs.get(n.id) || 0) / 1000;
    }
  }
  const sumByName = (name) => {
    let self = 0;
    let inc = 0;
    for (const r of rows) {
      if (r.fn === name) {
        self += r.selfMs;
        inc += r.incMs;
      }
    }
    return { selfMs: self, incMs: inc };
  };
  const stages = {
    ensureNeuralSemanticIso: sumByName('ensureNeuralSemanticIso'),
    buildSemanticContextVector: sumByName('buildSemanticContextVector'),
    neuralBuildPrefixBucketsForLang: sumByName('neuralBuildPrefixBucketsForLang'),
    neuralGetPrefixBucket: sumByName('neuralGetPrefixBucket'),
    neuralEnsureSemanticInvCen: sumByName('neuralEnsureSemanticInvCen'),
    computeNeuralContextQuery: sumByName('computeNeuralContextQuery'),
    neuralRunTransformerWithKvCache: sumByName('neuralRunTransformerWithKvCache'),
    findNeuralPrefixCandidates: sumByName('findNeuralPrefixCandidates'),
    applyPrefixNeuralRerank: sumByName('applyPrefixNeuralRerank'),
    applyPrefixSemanticFloor: sumByName('applyPrefixSemanticFloor'),
    computeSemanticBoost: sumByName('computeSemanticBoost'),
    computeSemanticCosSim: sumByName('computeSemanticCosSim'),
    querySuggestions: sumByName('querySuggestions'),
    gcMs: pseudo['(garbage collector)'] || 0,
    idleMs: pseudo['(idle)'] || 0,
    programMs: pseudo['(program)'] || 0
  };
  return {
    wallMs: (profile.endTime - profile.startTime) / 1000,
    activeMs: rows.reduce((s, r) => s + r.selfMs, 0),
    stages,
    topSelf: bySelf.slice(0, 40),
    topInclusive: byInc.slice(0, 40)
  };
}

async function profileCall(raw, extensionId, page, messageOrMessages, options = {}) {
  const messages = Array.isArray(messageOrMessages) ? messageOrMessages : [messageOrMessages];
  return B.withServiceWorkerSession(raw, extensionId, async (sid) => {
    await raw.send('Profiler.enable', {}, sid);
    await raw.send('Profiler.setSamplingInterval', { interval: options.intervalUs || 100 }, sid);
    await raw.send('Profiler.start', {}, sid);
    const sent = [];
    for (const message of messages) sent.push(await B.sendBackgroundFromPage(page, message));
    const stopped = await raw.send('Profiler.stop', {}, sid);
    await raw.send('Profiler.disable', {}, sid).catch(() => {});
    return { sent, summary: summarizeCpuProfile(stopped.profile) };
  });
}

function addMeasurement(state, scenario, metric, unit, value, tags, run) {
  if (!R.UNIT_SET.has(unit)) throw new Error(`unknown unit ${unit}`);
  const n = Number(value);
  if (!Number.isFinite(n)) return;
  state.measurements.push({ scenario, metric, unit, value: n, tags: Object.assign({}, tags), run });
}

async function runColdContextCycle(runIndex, args, state, profiles) {
  const profile = createProfile('coldctx', profiles);
  let session = null;
  try {
    session = await B.launchExtensionContext({ profileDir: profile.dir, extensionDir: EXTENSION_DIR });
    const { context, raw, extensionId } = session;
    const silent = await B.openSilentExtensionPage(context, extensionId);
    const page = silent.page;
    const first = await B.sendBackgroundFromPage(page, PRIMARY_QUERY);
    if (!first.response || first.response.ok !== true) throw new Error('primary cold query failed');
    await B.waitForSymSpellAndTiming(raw, extensionId);

    const runTag = `run${runIndex}`;
    // First-ever contextual queries in this fresh worker. Order follows E3 warm matrix.
    for (const testCase of WARM_CASES.filter((c) => CONTEXT_CASES.has(c.id))) {
      await B.resetQueryCache(raw, extensionId);
      const sent = await B.sendBackgroundFromPage(page, testCase.message);
      if (!sent.response || sent.response.ok !== true) throw new Error(`cold context ${testCase.id} failed`);
      const tags = { cacheState: 'fresh_worker_after_ready', queryCache: 'cold', neuralContextCache: 'cold', prefixBuckets: 'cold', neural: 'on', case: testCase.id };
      addMeasurement(state, 'cold_context_first', 'response_client_ms', 'ms', sent.clientMs, tags, runTag);
      addMeasurement(state, 'cold_context_first', 'engine_took_ms', 'ms', Number(sent.response.tookMs) || 0, tags, runTag);
      addMeasurement(state, 'cold_context_first', 'response_cached', 'bool', sent.response.cached ? 1 : 0, tags, runTag);
      state.fingerprints[`${testCase.id}:coldFirst`] = sha256String(responseFingerprint(sent.response));
      state.caseResponses[`${testCase.id}:coldFirst`] = {
        suggestions: sent.response.suggestions,
        autocorrect: sent.response.autocorrect,
        tookMs: sent.response.tookMs
      };
    }

    // Steady-state matrix in the same warm worker.
    for (const neural of [true, false]) {
      await B.setNeuralSettingsFromPage(page, raw, extensionId, neural);
      const neuralTag = neural ? 'on' : 'off';
      for (const testCase of WARM_CASES) {
        for (let rep = 0; rep < args.steadyReps; rep += 1) {
          // Cold query cache call (neural context cache is warm after first occurrence).
          await B.resetQueryCache(raw, extensionId);
          const cold = await B.sendBackgroundFromPage(page, testCase.message);
          if (!cold.response || cold.response.ok !== true) throw new Error(`${testCase.id} cold failed`);
          const coldTags = { cacheState: 'warm_worker_matrix', queryCache: 'cold', neuralContextCache: 'warm', neural: neuralTag, case: testCase.id };
          addMeasurement(state, 'warm_matrix', 'response_client_ms', 'ms', cold.clientMs, coldTags, runIndex);
          addMeasurement(state, 'warm_matrix', 'engine_took_ms', 'ms', Number(cold.response.tookMs) || 0, coldTags, runIndex);
          addMeasurement(state, 'warm_matrix', 'response_cached', 'bool', cold.response.cached ? 1 : 0, coldTags, runIndex);
          if (cold.response.cached === true) state.integrity.push(`${testCase.id} cold cached=true`);
          if (neural && rep === 0) {
            const fpKey = `matrix:${testCase.id}:neuralOn`;
            const fp = sha256String(responseFingerprint(cold.response));
            if (state.fingerprints[fpKey] && state.fingerprints[fpKey] !== fp) {
              state.integrity.push(`${testCase.id} response fingerprint changed between runs`);
            }
            state.fingerprints[fpKey] = fp;

            // Warm query cache hit (second identical request).
            const warm = await B.sendBackgroundFromPage(page, testCase.message);
            if (!warm.response || warm.response.ok !== true) throw new Error(`${testCase.id} warm failed`);
            const warmTags = { cacheState: 'warm_worker_matrix', queryCache: 'warm', neuralContextCache: 'warm', neural: neuralTag, case: testCase.id };
            addMeasurement(state, 'warm_matrix', 'response_client_ms', 'ms', warm.clientMs, warmTags, runIndex);
            addMeasurement(state, 'warm_matrix', 'engine_took_ms', 'ms', Number(warm.response.tookMs) || 0, warmTags, runIndex);
            addMeasurement(state, 'warm_matrix', 'response_cached', 'bool', warm.response.cached ? 1 : 0, warmTags, runIndex);
            if (warm.response.cached !== true) state.integrity.push(`${testCase.id} warm cached!=true`);
            if (sha256String(responseFingerprint(warm.response)) !== fp) {
              state.integrity.push(`${testCase.id} warm response differs from cold`);
            }
          }
          if (neural && CONTEXT_CASES.has(testCase.id) && rep < 3) {
            // Clear neural context/KV cache only, leaving already-initialized iso/buckets.
            await B.evalWorker(raw, extensionId, () => {
              queryCache.clear();
              if (typeof neuralLm !== 'undefined' && neuralLm && T9_ENGINE && typeof T9_ENGINE.clearNeuralContextCache === 'function') {
                T9_ENGINE.clearNeuralContextCache(neuralLm);
              }
            });
            const coldNeural = await B.sendBackgroundFromPage(page, testCase.message);
            if (!coldNeural.response || coldNeural.response.ok !== true) throw new Error(`${testCase.id} coldNeural failed`);
            const cnTags = { cacheState: 'warm_worker_matrix', queryCache: 'cold', neuralContextCache: 'cold', neural: neuralTag, case: testCase.id };
            addMeasurement(state, 'warm_matrix', 'response_client_ms', 'ms', coldNeural.clientMs, cnTags, runIndex);
            addMeasurement(state, 'warm_matrix', 'engine_took_ms', 'ms', Number(coldNeural.response.tookMs) || 0, cnTags, runIndex);
            if (sha256String(responseFingerprint(coldNeural.response)) !== state.fingerprints[`matrix:${testCase.id}:neuralOn`]) {
              state.integrity.push(`${testCase.id} cold-neural response differs`);
            }
          }
        }
      }
    }
    await B.setNeuralSettingsFromPage(page, raw, extensionId, true);
    // Restore query cache warm hit for default neural-on primary case after matrix.
    const heap = await B.workerHeap(raw, extensionId, { gc: true });
    if (heap) {
      addMeasurement(state, 'cold_context_first', 'worker_heap_used_bytes_gc', 'bytes', heap.usedSize, { cacheState: 'fresh_worker_after_ready', case: 'ALL' }, runIndex);
      addMeasurement(state, 'cold_context_first', 'worker_backing_storage_bytes_gc', 'bytes', heap.backingStorageSize, { cacheState: 'fresh_worker_after_ready', case: 'ALL' }, runIndex);
    }
  } finally {
    await B.closeContextSafe(session && session.context, session && session.raw);
    cleanupE4Profile(profile);
  }
}

async function runProfileProbe(kind, args, state, profiles) {
  const profile = createProfile('profile', profiles);
  let session = null;
  try {
    session = await B.launchExtensionContext({ profileDir: profile.dir, extensionDir: EXTENSION_DIR });
    const { context, raw, extensionId } = session;
    const silent = await B.openSilentExtensionPage(context, extensionId);
    const page = silent.page;
    const first = await B.sendBackgroundFromPage(page, PRIMARY_QUERY);
    if (!first.response || first.response.ok !== true) throw new Error('profile primary failed');
    await B.waitForSymSpellAndTiming(raw, extensionId);
    const targetCase = kind === 'cold_ru' ? WARM_CASES.find((c) => c.id === 'q_ctx_ru') : WARM_CASES.find((c) => c.id === 'q_ctx_en');
    await B.resetQueryCache(raw, extensionId);
    const profiled = await profileCall(raw, extensionId, page, targetCase.message, { intervalUs: 100 });
    const sent = profiled.sent[0];
    state.profiles[kind] = {
      case: targetCase.id,
      clientMs: sent.clientMs,
      engineMs: sent.response.tookMs,
      suggestions: sent.response.suggestions,
      summary: profiled.summary
    };
    addMeasurement(state, 'profile_probe', 'response_client_ms', 'ms', sent.clientMs, { cacheState: 'fresh_worker_after_ready', profiler: 'on', case: targetCase.id }, 0);
    addMeasurement(state, 'profile_probe', 'engine_took_ms', 'ms', Number(sent.response.tookMs) || 0, { cacheState: 'fresh_worker_after_ready', profiler: 'on', case: targetCase.id }, 0);
    addMeasurement(state, 'profile_probe', 'profiler_ensure_iso_ms', 'ms', profiled.summary.stages.ensureNeuralSemanticIso.incMs, { cacheState: 'fresh_worker_after_ready', profiler: 'on', case: targetCase.id }, 0);
    addMeasurement(state, 'profile_probe', 'profiler_build_semantic_ctx_ms', 'ms', profiled.summary.stages.buildSemanticContextVector.incMs, { cacheState: 'fresh_worker_after_ready', profiler: 'on', case: targetCase.id }, 0);
    addMeasurement(state, 'profile_probe', 'profiler_bucket_build_ms', 'ms',
      profiled.summary.stages.neuralBuildPrefixBucketsForLang.incMs + profiled.summary.stages.neuralGetPrefixBucket.incMs,
      { cacheState: 'fresh_worker_after_ready', profiler: 'on', case: targetCase.id }, 0);
    addMeasurement(state, 'profile_probe', 'profiler_neural_inference_ms', 'ms', profiled.summary.stages.neuralRunTransformerWithKvCache.incMs, { cacheState: 'fresh_worker_after_ready', profiler: 'on', case: targetCase.id }, 0);
    addMeasurement(state, 'profile_probe', 'profiler_find_neural_prefix_ms', 'ms', profiled.summary.stages.findNeuralPrefixCandidates.incMs, { cacheState: 'fresh_worker_after_ready', profiler: 'on', case: targetCase.id }, 0);
    addMeasurement(state, 'profile_probe', 'profiler_gc_ms', 'ms', profiled.summary.stages.gcMs, { cacheState: 'fresh_worker_after_ready', profiler: 'on', case: targetCase.id }, 0);
  } finally {
    await B.closeContextSafe(session && session.context, session && session.raw);
    cleanupE4Profile(profile);
  }
}

async function runProfilerOverheadProbe(args, state, profiles) {
  // Same warm worker: query cache cold, neural context warm -> compare profiler off/on alternating.
  const profile = createProfile('overhead', profiles);
  let session = null;
  try {
    session = await B.launchExtensionContext({ profileDir: profile.dir, extensionDir: EXTENSION_DIR });
    const { context, raw, extensionId } = session;
    const silent = await B.openSilentExtensionPage(context, extensionId);
    const page = silent.page;
    const first = await B.sendBackgroundFromPage(page, PRIMARY_QUERY);
    if (!first.response || first.response.ok !== true) throw new Error('overhead primary failed');
    await B.waitForSymSpellAndTiming(raw, extensionId);
    const msg = WARM_CASES.find((c) => c.id === 'q_ctx_ru').message;
    // Warm the case once.
    await B.resetQueryCache(raw, extensionId);
    await B.sendBackgroundFromPage(page, msg);
    const OUT = 20;
    const samples = { on: [], off: [] };
    for (let i = 0; i < OUT; i += 1) {
      for (const mode of i % 2 === 0 ? ['off', 'on'] : ['on', 'off']) {
        await B.resetQueryCache(raw, extensionId);
        if (mode === 'on') {
          const profiled = await profileCall(raw, extensionId, page, msg, { intervalUs: 100 });
          const sent = profiled.sent[0];
          samples.on.push({ clientMs: sent.clientMs, engineMs: Number(sent.response.tookMs) || 0 });
          addMeasurement(state, 'profiler_overhead', 'response_client_ms', 'ms', sent.clientMs, { cacheState: 'warm_worker_matrix', profiler: 'on', case: 'q_ctx_ru' }, i);
          addMeasurement(state, 'profiler_overhead', 'engine_took_ms', 'ms', Number(sent.response.tookMs) || 0, { cacheState: 'warm_worker_matrix', profiler: 'on', case: 'q_ctx_ru' }, i);
        } else {
          const sent = await B.sendBackgroundFromPage(page, msg);
          samples.off.push({ clientMs: sent.clientMs, engineMs: Number(sent.response.tookMs) || 0 });
          addMeasurement(state, 'profiler_overhead', 'response_client_ms', 'ms', sent.clientMs, { cacheState: 'warm_worker_matrix', profiler: 'off', case: 'q_ctx_ru' }, i);
          addMeasurement(state, 'profiler_overhead', 'engine_took_ms', 'ms', Number(sent.response.tookMs) || 0, { cacheState: 'warm_worker_matrix', profiler: 'off', case: 'q_ctx_ru' }, i);
        }
      }
    }
    state.profilerOverhead = samples;
    // Batch profile of 100 requests: mix of main cases, alternating query cache cold/neural warm.
    await B.evalWorker(raw, extensionId, () => {
      queryCache.clear();
    });
    const batchMessages = [];
    for (let i = 0; i < 100; i += 1) {
      const c = WARM_CASES[i % 6];
      batchMessages.push(c.message);
    }
    // Warm each case's neural context/prefix bucket before profiling the batch.
    for (const c of WARM_CASES.slice(0, 6)) {
      await B.resetQueryCache(raw, extensionId);
      await B.sendBackgroundFromPage(page, c.message);
    }
    const batch = await B.withServiceWorkerSession(raw, extensionId, async (sid) => {
      await raw.send('Profiler.enable', {}, sid);
      await raw.send('Profiler.setSamplingInterval', { interval: 200 }, sid);
      await raw.send('Profiler.start', {}, sid);
      const t0 = performance.now();
      const sent = [];
      for (const m of batchMessages) {
        await B.resetQueryCache(raw, extensionId);
        sent.push(await B.sendBackgroundFromPage(page, m));
      }
      const wallMs = performance.now() - t0;
      const stopped = await raw.send('Profiler.stop', {}, sid);
      await raw.send('Profiler.disable', {}, sid).catch(() => {});
      return { wallMs, sent, summary: summarizeCpuProfile(stopped.profile) };
    });
    state.batchProfile = {
      requests: batchMessages.length,
      wallMs: batch.wallMs,
      summary: batch.summary,
      ok: batch.sent.every((s) => s.response && s.response.ok === true)
    };
    addMeasurement(state, 'profile_batch', 'batch_wall_ms', 'ms', batch.wallMs, { cacheState: 'warm_worker_matrix', profiler: 'on', requests: '100' }, 0);
    addMeasurement(state, 'profile_batch', 'batch_query_engine_self_ms', 'ms', batch.summary.stages.querySuggestions.selfMs, { cacheState: 'warm_worker_matrix', profiler: 'on', requests: '100' }, 0);
    addMeasurement(state, 'profile_batch', 'batch_semantic_boost_self_ms', 'ms', batch.summary.stages.computeSemanticBoost.selfMs, { cacheState: 'warm_worker_matrix', profiler: 'on', requests: '100' }, 0);
    addMeasurement(state, 'profile_batch', 'batch_neural_transformer_self_ms', 'ms', batch.summary.stages.neuralRunTransformerWithKvCache.selfMs, { cacheState: 'warm_worker_matrix', profiler: 'on', requests: '100' }, 0);
  } finally {
    await B.closeContextSafe(session && session.context, session && session.raw);
    cleanupE4Profile(profile);
  }
}

function buildAggregates(measurements) {
  const groups = new Map();
  for (const m of measurements) {
    const tags = Object.keys(m.tags || {}).sort().map((k) => `${k}=${m.tags[k]}`).join(',');
    const key = `${m.scenario}\u0000${m.metric}\u0000${m.unit}\u0000${tags}`;
    let g = groups.get(key);
    if (!g) {
      g = { scenario: m.scenario, metric: m.metric, unit: m.unit, tags: m.tags, values: [] };
      groups.set(key, g);
    }
    g.values.push(m.value);
  }
  const rows = [];
  for (const g of Array.from(groups.values()).sort((a, b) => {
    const ka = `${a.scenario}|${a.metric}|${JSON.stringify(a.tags)}`;
    const kb = `${b.scenario}|${b.metric}|${JSON.stringify(b.tags)}`;
    return ka.localeCompare(kb);
  })) {
    const s = R.summarize(g.values);
    rows.push({
      scenario: g.scenario,
      metric: g.metric,
      unit: g.unit,
      tags: g.tags,
      n: s.n,
      mean: s.mean,
      p50: s.p50,
      p95: s.p95,
      min: s.min,
      max: s.max,
      stdev: s.stdev,
      cv: s.cv
    });
  }
  return rows;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.outDir, { recursive: true });
  const startLoad = await B.sampleSystemLoad(500);
  const state = {
    measurements: [],
    integrity: [],
    fingerprints: {},
    caseResponses: {},
    profiles: {},
    profilerOverhead: null,
    batchProfile: null
  };
  const profiles = [];
  const startedAt = new Date().toISOString();
  const runStart = performance.now();
  try {
    for (let r = 0; r < args.runs; r += 1) {
      await runColdContextCycle(r, args, state, profiles);
      process.stderr.write(`coldcontext ${r + 1}/${args.runs} done\n`);
    }
    if (!args.skipProfiles) {
      await runProfileProbe('cold_ru', args, state, profiles);
      process.stderr.write('profile cold_ru done\n');
      await runProfileProbe('cold_en', args, state, profiles);
      process.stderr.write('profile cold_en done\n');
      await runProfilerOverheadProbe(args, state, profiles);
      process.stderr.write('profiler overhead/batch done\n');
    }
  } finally {
    for (const p of profiles) {
      if (!p.record.cleaned) {
        try { cleanupE4Profile(p); } catch (err) { state.integrity.push(`profile cleanup failed: ${err.message}`); }
      }
    }
  }
  const endLoad = await B.sampleSystemLoad(500);
  if (state.integrity.length) throw new Error(`integrity failures: ${state.integrity.join('; ')}`);
  if (profiles.some((p) => !p.record.cleaned || !p.record.tempRoot)) {
    throw new Error('disposable profile cleanup/tempRoot check failed');
  }
  const aggregates = buildAggregates(state.measurements);
  const raw = {
    schema: 't9-stage19-e4-perf/v1',
    evidenceClass: 'real-chromium-extension',
    simulated: false,
    startedAt,
    durationMs: performance.now() - runStart,
    args,
    environment: {
      node: { version: process.version, platform: process.platform, arch: process.arch },
      cpu: { model: os.cpus()[0] ? os.cpus()[0].model : 'unknown', count: os.cpus().length },
      totalMemMiB: os.totalmem() / 1048576,
      loadStart: startLoad,
      loadEnd: endLoad
    },
    runtimeInventory: B.runtimeInventory(EXTENSION_DIR),
    scenarios: {
      cold_context_first: { status: 'measured' },
      warm_matrix: { status: 'measured' },
      profile_probe: { status: args.skipProfiles ? 'skipped' : 'measured' },
      profiler_overhead: { status: args.skipProfiles ? 'skipped' : 'measured' },
      profile_batch: { status: args.skipProfiles ? 'skipped' : 'measured' }
    },
    integrity: {
      profiles: profiles.map((p) => p.record),
      noColdWarmMix: true,
      fingerprints: state.fingerprints
    },
    caseResponses: state.caseResponses,
    profiles: state.profiles,
    profilerOverhead: state.profilerOverhead,
    batchProfile: state.batchProfile,
    measurements: state.measurements
  };
  fs.writeFileSync(path.join(args.outDir, 'stage19_e4_perf_raw.json'), JSON.stringify(raw, null, 2));
  fs.writeFileSync(path.join(args.outDir, 'stage19_e4_perf_aggregates.json'), JSON.stringify({
    schema: 't9-stage19-e4-aggregates/v1',
    evidenceClass: raw.evidenceClass,
    rows: aggregates
  }, null, 2));
  fs.writeFileSync(path.join(args.outDir, 'stage19_e4_perf_aggregates.csv'), R.formatAggregatesCsv(aggregates));

  const printRow = (row) => {
    if (!row) return;
    console.log(`${row.scenario} | ${row.metric} | ${JSON.stringify(row.tags)} | n=${row.n} mean=${row.mean.toFixed(3)} p50=${row.p50.toFixed(3)} p95=${row.p95.toFixed(3)} cv=${row.cv === null ? 'n/a' : row.cv.toFixed(3)}`);
  };
  console.log('\nKey aggregates:');
  for (const row of aggregates) {
    if ((row.scenario === 'cold_context_first' && row.metric === 'engine_took_ms') ||
        (row.scenario === 'warm_matrix' && row.metric === 'engine_took_ms' && row.tags.case && row.tags.neural === 'on') ||
        row.scenario === 'profile_probe' || row.scenario === 'profiler_overhead' || row.scenario === 'profile_batch') {
      printRow(row);
    }
  }
  console.log(`\nwrote ${args.outDir}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
  });
}

module.exports = { summarizeCpuProfile, buildAggregates, responseFingerprint, sha256String };
