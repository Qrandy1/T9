#!/usr/bin/env node
'use strict';

/**
 * Stage 19/E4-C alternating A/B cold-start probe.
 *
 * Runs disposable Chromium profiles in strictly alternating order for two
 * already-built extension directories (baseline and after) and records only
 * the first cold query + wrapped stage timings from the real MV3 worker.
 * No normal browser profile is touched and no production file is modified.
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
    outDir: path.resolve(__dirname, '..', 'temp', 'stage19_e4_cold_ab')
  };
  for (const token of argv) {
    if (token.startsWith('--runs=')) args.runs = Math.max(1, Number(token.split('=')[1]) || 1);
    else if (token.startsWith('--base-dir=')) args.baseDir = path.resolve(token.slice('--base-dir='.length));
    else if (token.startsWith('--after-dir=')) args.afterDir = path.resolve(token.slice('--after-dir='.length));
    else if (token.startsWith('--out-dir=')) args.outDir = path.resolve(token.slice('--out-dir='.length));
  }
  if (!args.baseDir) throw new Error('--base-dir is required (built baseline extension directory)');
  return args;
}

function spanOf(events, names) {
  const set = new Set(names);
  const list = events.filter((e) => set.has(e.name));
  if (!list.length) return null;
  return Math.max(...list.map((e) => e.end)) - Math.min(...list.map((e) => e.start));
}

function extract(events, messages, clientMs, response) {
  const parseRu = events.find((e) => e.name === 'parseDictionaryText' && e.meta && e.meta.langId === 'ru');
  const parseEn = events.find((e) => e.name === 'parseDictionaryText' && e.meta && e.meta.langId === 'en');
  const fetchEntry = (type, needle) => {
    const e = events.find((row) => row.name === type && row.meta && typeof row.meta.path === 'string' && row.meta.path.includes(needle));
    return e ? e.ms : null;
  };
  const msg = messages.find((m) => m.type === 'T9_QUERY') || null;
  const buildEvent = events.find((row) => row.name === 'buildSearchIndex' && row.sync) ||
    events.find((row) => row.name === 'ENGINE.buildSearchIndex');
  const buildMs = buildEvent ? buildEvent.ms : null;
  return {
    firstClientMs: clientMs,
    handlerTotalMs: msg && Number.isFinite(msg.totalMs) ? msg.totalMs : null,
    ensureReadyMs: spanOf(events, ['ensureReady']),
    loadDictionariesMs: spanOf(events, ['loadDictionaries']),
    parseRuMs: parseRu ? parseRu.ms : null,
    parseEnMs: parseEn ? parseEn.ms : null,
    fetchRuMs: fetchEntry('fetchDictionaryText', 'ru_dict'),
    fetchEnMs: fetchEntry('fetchDictionaryText', 'en_dict'),
    neuralFetchMs: fetchEntry('fetchBinaryGz', 'neural_lm'),
    ngramsFetchMs: fetchEntry('fetchBinaryGz', 'ngrams'),
    morphFetchMs: fetchEntry('fetchBinaryGz', 'ru_morph'),
    loadNeuralMs: (() => { const e = events.find((r) => r.name === 'loadNeuralLm'); return e ? e.ms : null; })(),
    loadNgramsMs: (() => { const e = events.find((r) => r.name === 'loadCorpusNgrams'); return e ? e.ms : null; })(),
    loadMorphMs: (() => { const e = events.find((r) => r.name === 'loadRuMorph'); return e ? e.ms : null; })(),
    engineMs: response && Number.isFinite(Number(response.tookMs)) ? Number(response.tookMs) : null,
    suggestions: response && Array.isArray(response.suggestions) ? response.suggestions : null,
    ok: Boolean(response && response.ok === true)
  };
}

async function profileOnce(extensionDir, label) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 't9-stage19-e4-coldab-'));
  let session = null;
  try {
    session = await B.launchExtensionContext({ profileDir, extensionDir });
    const { context, raw, extensionId } = session;
    await B.installInstrumentation(raw, extensionId);
    const silent = await B.openSilentExtensionPage(context, extensionId);
    await B.sleep(150);
    await B.clearPerfBuffers(raw, extensionId);
    const sent = await B.sendBackgroundFromPage(silent.page, { type: 'T9_QUERY', prefix: 'прив', limit: 5 });
    if (!sent.response || sent.response.ok !== true) throw new Error(`cold first failed for ${label}`);
    const snap = await B.snapshotInstrumentation(raw, extensionId, { clearEvents: false, clearMessages: false });
    return extract(snap.events, snap.messages, sent.clientMs, sent.response);
  } finally {
    if (session) {
      try { if (session.raw) session.raw.close(); } catch (_) {}
      if (session.context) {
        try { await Promise.race([session.context.close(), B.sleep(30000)]); } catch (_) {}
      }
    }
    const resolved = path.resolve(profileDir);
    const root = path.resolve(os.tmpdir());
    if (path.dirname(resolved) !== root || !path.basename(resolved).startsWith('t9-stage19-e4-')) {
      throw new Error(`refusing to remove unexpected profile ${resolved}`);
    }
    let removed = false;
    let lastErr = null;
    for (let attempt = 0; attempt < 80 && !removed; attempt += 1) {
      try {
        fs.rmSync(resolved, { recursive: true, force: true });
        removed = true;
      } catch (err) {
        lastErr = err;
        await B.sleep(250);
      }
    }
    if (!removed) throw lastErr;
  }
}

const METRICS = [
  'firstClientMs', 'handlerTotalMs', 'ensureReadyMs', 'loadDictionariesMs',
  'parseRuMs', 'parseEnMs', 'fetchRuMs', 'fetchEnMs', 'neuralFetchMs',
  'ngramsFetchMs', 'morphFetchMs', 'loadNeuralMs', 'loadNgramsMs', 'loadMorphMs',
  'buildSearchMs', 'engineMs'
];

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.outDir, { recursive: true });
  const samples = { base: [], after: [] };
  const fingerprints = new Set();
  for (let run = 0; run < args.runs; run += 1) {
    const order = run % 2 === 0 ? ['base', 'after'] : ['after', 'base'];
    for (const arm of order) {
      const dir = arm === 'base' ? args.baseDir : args.afterDir;
      const row = await profileOnce(dir, arm);
      row.run = run;
      row.order = order.join('->');
      const fp = JSON.stringify(row.suggestions);
      fingerprints.add(fp);
      samples[arm].push(row);
      process.stderr.write(`coldAB ${run + 1}/${args.runs} ${arm} parseRu=${row.parseRuMs} parseEn=${row.parseEnMs} first=${row.firstClientMs.toFixed(1)}\n`);
    }
  }
  if (fingerprints.size !== 1) {
    fs.writeFileSync(path.join(args.outDir, 'stage19_e4_cold_ab_raw.json'), JSON.stringify({
      schema: 't9-stage19-e4-cold-ab/v1',
      evidenceClass: 'real-chromium-extension',
      simulated: false,
      generatedAt: new Date().toISOString(),
      runs: args.runs,
      order: 'alternating base/after',
      samples,
      fingerprintMismatch: Array.from(fingerprints)
    }, null, 2));
    console.error('fingerprint mismatch:', Array.from(fingerprints).map((s) => s.replace(/[^\x20-\x7e]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)));
    throw new Error(`response fingerprints differ between arms (${fingerprints.size} distinct)`);
  }
  const rows = [];
  for (const arm of ['base', 'after']) {
    for (const metric of METRICS) {
      const values = samples[arm].map((r) => r[metric]).filter((v) => Number.isFinite(v));
      if (!values.length) continue;
      const s = R.summarize(values);
      rows.push({ arm, metric, unit: 'ms', n: s.n, mean: s.mean, p50: s.p50, p95: s.p95, min: s.min, max: s.max, stdev: s.stdev, cv: s.cv });
    }
  }
  fs.writeFileSync(path.join(args.outDir, 'stage19_e4_cold_ab_raw.json'), JSON.stringify({
    schema: 't9-stage19-e4-cold-ab/v1',
    evidenceClass: 'real-chromium-extension',
    simulated: false,
    generatedAt: new Date().toISOString(),
    runs: args.runs,
    order: 'alternating base/after',
    samples
  }, null, 2));
  fs.writeFileSync(path.join(args.outDir, 'stage19_e4_cold_ab_aggregates.json'), JSON.stringify({
    schema: 't9-stage19-e4-cold-ab-aggregates/v1',
    evidenceClass: 'real-chromium-extension',
    rows
  }, null, 2));
  for (const arm of ['base', 'after']) {
    console.log(`\n${arm}`);
    for (const metric of ['firstClientMs', 'parseRuMs', 'parseEnMs', 'buildSearchMs', 'handlerTotalMs']) {
      const r = rows.find((x) => x.arm === arm && x.metric === metric);
      if (r) console.log(`  ${metric}: n=${r.n} mean=${r.mean.toFixed(2)} p50=${r.p50.toFixed(2)} p95=${r.p95.toFixed(2)}`);
    }
  }
  console.log(`wrote ${args.outDir}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
  });
}
