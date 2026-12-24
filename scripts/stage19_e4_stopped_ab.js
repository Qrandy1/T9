#!/usr/bin/env node
'use strict';

/**
 * Stage 19/E4 stopped-MV3 alternating A/B probe.
 *
 * For each arm (baseline / after) creates a fresh disposable profile, warms
 * one normal query until IndexedDB snapshot writes settle, stops the real MV3
 * service worker, then measures the first query after wake. Order alternates
 * every run so ambient load does not systematically favor one arm.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const B = require('./stage19_e3_browser');
const R = require('./stage19_e3_report');

function parseArgs(argv) {
  const args = {
    runs: 7,
    baseDir: '',
    afterDir: path.resolve(__dirname, '..', 'dist', 'chrome'),
    outDir: path.resolve(__dirname, '..', 'temp', 'stage19_e4_stopped_ab')
  };
  for (const token of argv) {
    if (token.startsWith('--runs=')) args.runs = Math.max(1, Number(token.split('=')[1]) || 1);
    else if (token.startsWith('--base-dir=')) args.baseDir = path.resolve(token.slice('--base-dir='.length));
    else if (token.startsWith('--after-dir=')) args.afterDir = path.resolve(token.slice('--after-dir='.length));
    else if (token.startsWith('--out-dir=')) args.outDir = path.resolve(token.slice('--out-dir='.length));
  }
  if (!args.baseDir) throw new Error('--base-dir is required');
  return args;
}

async function removeProfileDir(dir) {
  const resolved = path.resolve(dir);
  const root = path.resolve(os.tmpdir());
  if (path.dirname(resolved) !== root || !path.basename(resolved).startsWith('t9-stage19-e4-')) {
    throw new Error(`refusing to remove unexpected profile ${resolved}`);
  }
  let lastErr = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      fs.rmSync(resolved, { recursive: true, force: true });
      return true;
    } catch (err) {
      lastErr = err;
      await B.sleep(250);
    }
  }
  try {
    require('node:child_process').execFileSync('powershell', [
      '-NoProfile', '-Command',
      `Remove-Item -LiteralPath '${resolved.replace(/'/g, "''")}' -Recurse -Force -ErrorAction SilentlyContinue`
    ], { stdio: 'ignore', timeout: 30000 });
    if (!fs.existsSync(resolved)) return true;
  } catch (_) {}
  throw lastErr;
}

async function measureArm(extensionDir, arm, run) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `t9-stage19-e4-stoppedab-${arm}-`));
  let session = null;
  try {
    session = await B.launchExtensionContext({ profileDir, extensionDir });
    const { context, raw, extensionId } = session;
    const silent = await B.openSilentExtensionPage(context, extensionId);
    const pageCdp = await context.newCDPSession(silent.page);
    await pageCdp.send('ServiceWorker.enable');
    const versions = [];
    pageCdp.on('ServiceWorker.workerVersionUpdated', (event) => {
      for (const v of event.versions || []) versions.push({ status: v.status, running: v.runningStatus });
    });
    await B.sleep(200);

    // Warm normal query and let IDB snapshot writes settle.
    const warm = await B.sendBackgroundFromPage(silent.page, { type: 'T9_QUERY', prefix: 'прив', limit: 5 });
    if (!warm.response || warm.response.ok !== true) throw new Error(`${arm}: warm query failed`);
    await B.waitForSymSpellAndTiming(raw, extensionId);
    await B.waitForPendingIdbWrites(raw, extensionId);
    await B.sleep(150);

    // Stop the real MV3 worker.
    await B.stopServiceWorkerWithEvents(silent.page, pageCdp, versions);
    await B.waitFor(async () => !(await B.findServiceWorkerTarget(raw, extensionId)), 5000, 'service worker target removal');
    const whileStopped = await B.findServiceWorkerTarget(raw, extensionId).catch(() => null);
    if (whileStopped) throw new Error(`${arm}: service worker target still exists after stop`);

    const startedAt = performance.now();
    const sent = await B.sendBackgroundFromPage(silent.page, { type: 'T9_QUERY', prefix: 'прив', limit: 5 });
    const wallMs = performance.now() - startedAt;
    if (!sent.response || sent.response.ok !== true) throw new Error(`${arm}: stopped query failed`);
    const suggestions = Array.isArray(sent.response.suggestions) ? sent.response.suggestions : [];
    if (!suggestions.includes('привет')) throw new Error(`${arm}: stopped query missing "привет"`);

    await B.waitForServiceWorkerRunning(pageCdp, versions);
    await B.waitFor(async () => Boolean(await B.findServiceWorkerTarget(raw, extensionId)), 5000, 'worker target after wake');
    const stats = await B.readWorkerStats(raw, extensionId, { waitSymSpell: false });
    if (stats.loadedFromCache !== true) throw new Error(`${arm}: stopped worker did not load index snapshot from IDB`);
    if (stats.neuralLmFromCache !== true || stats.corpusNgramsFromCache !== true || stats.ruMorphFromCache !== true) {
      throw new Error(`${arm}: stopped worker did not reuse IDB assets`);
    }
    await pageCdp.detach().catch(() => {});
    return {
      run,
      arm,
      order: run % 2 === 0 ? 'base->after' : 'after->base',
      clientMs: sent.clientMs,
      wallMs,
      engineMs: Number(sent.response.tookMs) || 0,
      indexCoreMs: Number(stats.indexCoreTimeMs) || 0,
      indexLoadMs: Number(stats.indexLoadTimeMs) || 0,
      decompressMs: Number(stats.indexDecompressMs) || 0,
      neuralLoadMs: Number(stats.neuralLmLoadMs) || 0,
      ngramsLoadMs: Number(stats.corpusNgramsLoadMs) || 0,
      symSpellCpuMs: Number(stats.symSpellCpuMs) || 0,
      symSpellWallMs: Number(stats.symSpellWallMs) || 0,
      loadedFromCache: stats.loadedFromCache,
      workerStoppedBeforeRequest: !whileStopped,
      suggestions
    };
  } finally {
    if (session) {
      try { if (session.raw) session.raw.close(); } catch (_) {}
      if (session.context) {
        try { await Promise.race([session.context.close(), B.sleep(30000)]); } catch (_) {}
      }
    }
    await removeProfileDir(profileDir);
  }
}

const METRICS = [
  ['clientMs', 'ms'], ['wallMs', 'ms'], ['engineMs', 'ms'], ['indexCoreMs', 'ms'],
  ['indexLoadMs', 'ms'], ['decompressMs', 'ms'], ['neuralLoadMs', 'ms'], ['ngramsLoadMs', 'ms'],
  ['symSpellCpuMs', 'ms'], ['symSpellWallMs', 'ms']
];

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.outDir, { recursive: true });
  const samples = { base: [], after: [] };
  const fingerprints = new Set();
  for (let run = 0; run < args.runs; run += 1) {
    const order = run % 2 === 0 ? ['base', 'after'] : ['after', 'base'];
    for (const arm of order) {
      const row = await measureArm(arm === 'base' ? args.baseDir : args.afterDir, arm, run);
      samples[arm].push(row);
      fingerprints.add(JSON.stringify(row.suggestions));
      process.stderr.write(`stoppedAB ${run + 1}/${args.runs} ${arm} client=${row.clientMs.toFixed(1)} core=${row.indexCoreMs.toFixed(1)} load=${row.indexLoadMs.toFixed(1)}\n`);
    }
  }
  if (fingerprints.size !== 1) throw new Error(`stopped response fingerprints differ between arms (${fingerprints.size})`);
  const rows = [];
  for (const arm of ['base', 'after']) {
    for (const [metric, unit] of METRICS) {
      const values = samples[arm].map((r) => r[metric]).filter((v) => Number.isFinite(v));
      if (!values.length) continue;
      const s = R.summarize(values);
      rows.push({ scenario: 'stopped_worker_ab', arm, metric, unit, tags: { arm, order: 'alternating' }, n: s.n, mean: s.mean, p50: s.p50, p95: s.p95, min: s.min, max: s.max, stdev: s.stdev, cv: s.cv });
    }
  }
  fs.writeFileSync(path.join(args.outDir, 'stage19_e4_stopped_ab_raw.json'), JSON.stringify({
    schema: 't9-stage19-e4-stopped-ab/v1', evidenceClass: 'real-chromium-extension', simulated: false,
    generatedAt: new Date().toISOString(), runs: args.runs, order: 'alternating base/after', samples
  }, null, 2));
  fs.writeFileSync(path.join(args.outDir, 'stage19_e4_stopped_ab_aggregates.json'), JSON.stringify({
    schema: 't9-stage19-e4-stopped-ab-aggregates/v1', evidenceClass: 'real-chromium-extension', rows
  }, null, 2));
  fs.writeFileSync(path.join(args.outDir, 'stage19_e4_stopped_ab_aggregates.csv'), R.formatAggregatesCsv(rows));
  for (const arm of ['base', 'after']) {
    console.log(`\n${arm}`);
    for (const metric of ['clientMs', 'wallMs', 'indexCoreMs', 'indexLoadMs', 'decompressMs', 'neuralLoadMs']) {
      const r = rows.find((x) => x.arm === arm && x.metric === metric);
      if (r) console.log(`  ${metric}: n=${r.n} mean=${r.mean.toFixed(2)} p50=${r.p50.toFixed(2)} p95=${r.p95.toFixed(2)} cv=${r.cv.toFixed(3)}`);
    }
  }
  console.log(`wrote ${args.outDir}`);
}

if (require.main === module) {
  main().catch((err) => { console.error(err && err.stack ? err.stack : err); process.exit(1); });
}
