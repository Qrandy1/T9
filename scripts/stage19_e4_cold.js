#!/usr/bin/env node
'use strict';

/**
 * Stage 19/E4-C cold-start / MV3 profiling probe on the real Chromium MV3
 * extension. Uses a disposable profile only. It profiles:
 *   1) the first correct query on a fresh profile (index reconstruction,
 *      dictionary parse, model/morph/ngram parse);
 *   2) the remaining asynchronous SymSpell pass until full readiness.
 * Production files are not modified; CPU profile samples come from CDP.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const B = require('./stage19_e3_browser');
const R = require('./stage19_e3_report');
const { summarizeCpuProfile } = require('./stage19_e4_perf');

const ROOT = path.resolve(__dirname, '..');
const EXTENSION_DIR = path.join(ROOT, 'dist', 'chrome');

function parseArgs(argv) {
  const args = { out: path.join(ROOT, 'temp', 'stage19_e4_cold_profile.json'), intervalUs: 500 };
  for (const token of argv) {
    if (token.startsWith('--out=')) args.out = path.resolve(token.slice('--out='.length));
    else if (token.startsWith('--interval-us=')) args.intervalUs = Math.max(50, Number(token.split('=')[1]) || 500);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 't9-stage19-e4-cold-'));
  let session = null;
  try {
    session = await B.launchExtensionContext({ profileDir, extensionDir: EXTENSION_DIR });
    const { context, raw, extensionId } = session;
    const silent = await B.openSilentExtensionPage(context, extensionId);
    const page = silent.page;
    const cold = await B.withServiceWorkerSession(raw, extensionId, async (sid) => {
      await raw.send('Profiler.enable', {}, sid);
      await raw.send('Profiler.setSamplingInterval', { interval: args.intervalUs }, sid);
      await raw.send('Profiler.start', {}, sid);
      const sent = await B.sendBackgroundFromPage(page, { type: 'T9_QUERY', prefix: 'прив', limit: 5 });
      const stopped = await raw.send('Profiler.stop', {}, sid);
      await raw.send('Profiler.disable', {}, sid).catch(() => {});
      return { sent, summary: summarizeCpuProfile(stopped.profile) };
    });
    if (!cold.sent.response || cold.sent.response.ok !== true) {
      throw new Error('cold first query failed');
    }
    const sym = await B.withServiceWorkerSession(raw, extensionId, async (sid) => {
      await raw.send('Profiler.enable', {}, sid);
      await raw.send('Profiler.setSamplingInterval', { interval: args.intervalUs }, sid);
      await raw.send('Profiler.start', {}, sid);
      const waited = await B.waitForSymSpellAndTiming(raw, extensionId);
      const stopped = await raw.send('Profiler.stop', {}, sid);
      await raw.send('Profiler.disable', {}, sid).catch(() => {});
      return { waited, summary: summarizeCpuProfile(stopped.profile) };
    });
    const stats = await B.readWorkerStats(raw, extensionId, { waitSymSpell: false });
    const heap = await B.workerHeap(raw, extensionId, { gc: true });
    const out = {
      schema: 't9-stage19-e4-cold-profile/v1',
      evidenceClass: 'real-chromium-extension',
      simulated: false,
      generatedAt: new Date().toISOString(),
      environment: {
        browserVersion: context.browser().version(),
        node: process.version,
        platform: process.platform,
        cpu: os.cpus()[0] ? os.cpus()[0].model : 'unknown'
      },
      samplingIntervalUs: args.intervalUs,
      firstQuery: {
        clientMs: cold.sent.clientMs,
        engineTookMs: cold.sent.response.tookMs,
        suggestions: cold.sent.response.suggestions,
        profile: cold.summary
      },
      symSpell: {
        waitMs: sym.waited.waitMs,
        symSpellCpuMs: sym.waited.symSpellCpuMs,
        symSpellWallMs: sym.waited.symSpellWallMs,
        fullSymSpellFromHandlerStartMs: sym.waited.fullSymSpellFromHandlerStartMs,
        profile: sym.summary
      },
      workerStats: stats,
      workerHeapPostGc: heap
    };
    fs.mkdirSync(path.dirname(args.out), { recursive: true });
    fs.writeFileSync(args.out, JSON.stringify(out, null, 2));
    console.log(`cold first=${out.firstQuery.clientMs.toFixed(1)} ms engine=${out.firstQuery.engineTookMs} ms`);
    for (const row of out.firstQuery.profile.topSelf.slice(0, 12)) {
      console.log(`  ${row.selfMs.toFixed(1)} self / ${row.incMs.toFixed(1)} inc  ${row.fn} ${row.file}:${row.line}`);
    }
    console.log(`symSpell wait=${out.symSpell.waitMs.toFixed(1)} ms cpu=${out.symSpell.symSpellCpuMs.toFixed(1)} wall=${out.symSpell.symSpellWallMs.toFixed(1)}`);
    console.log(`wrote ${args.out}`);
  } finally {
    await B.closeContextSafe(session && session.context, session && session.raw);
    const resolved = path.resolve(profileDir);
    const root = path.resolve(os.tmpdir());
    if (path.dirname(resolved) !== root || !path.basename(resolved).startsWith('t9-stage19-e4-')) {
      throw new Error(`refusing to remove unexpected profile ${resolved}`);
    }
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
  });
}
