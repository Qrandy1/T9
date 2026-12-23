#!/usr/bin/env node
'use strict';

/**
 * Benchmark/parity harness for the lazy feature-index adapter prototype.
 *
 *   node js/bench_feature_index_adapter.js --data-dir ../../data --mode all
 *   node js/bench_feature_index_adapter.js --data-dir ../../data --mode lazy_raw
 *
 * Modes:
 *   baseline  - existing js/feature_extractor.js eager build
 *   lazy_raw  - adapter parses raw texts lazily, no merged known map
 *   reuse     - adapter reuses already-loaded Maps/Sets (no raw parsing),
 *               deletion index still lazy unless --reuse-del-index is passed
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const { buildFeatureIndex, T9FeatureExtractor } = require('./feature_extractor.js');
const { createLazyFeatureIndex, createLazyFeatureExtractor } = require('./feature_index_adapter.js');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  if (i < 0) return def;
  if (i + 1 < process.argv.length && !process.argv[i + 1].startsWith('--')) return process.argv[i + 1];
  return true;
}

function loadRaw(dataDir) {
  const ruText = zlib.gunzipSync(fs.readFileSync(path.join(dataDir, 'ru_dict.txt.gz'))).toString('utf8');
  const enText = zlib.gunzipSync(fs.readFileSync(path.join(dataDir, 'en_dict.txt.gz'))).toString('utf8');
  const modernJson = fs.readFileSync(path.join(dataDir, 'modern_dict.json'), 'utf8');
  const slangJson = fs.readFileSync(path.join(dataDir, 'slang_dict.json'), 'utf8');
  return { ruText, enText, modernJson, slangJson };
}

function defaultTokens() {
  return [
    'привет', 'првиет', 'превет', 'привт', 'приветик', 'здравствуйте', 'пожалуйста', 'человек',
    'достопримечательность', 'конкурентоспособность', 'Аэрвелка', 'Aervelka', 'Zylora', 'Nexora',
    'hello', 'hlelo', 'helo', 'helllo', 'world', 'wrold', 'API-ключ', 'api', 'JSON-файл', 'docker-контейнер',
    'ghbdtn', 'руддщ', 'koty', 'котик', 'норм', 'кринж', 'вайбчек', 'chatgpt', 'DeepSeek',
    'selectUser', 'get_token', 'README.md', 'data/ru_dict.txt.gz', 'v2.0', 'T9ED', 'нейросеть',
    'нейросетевой', 'нейросети', 'молоко', 'молока', 'малако', 'ёлка', 'елка', 'наушники', 'наушнеки'
  ];
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function runOne(mode, opts) {
  const dataDir = opts.dataDir;
  const tokens = opts.tokens;
  const raw = loadRaw(dataDir);
  const topEditWords = opts.topEditWords;
  let extractor;
  let buildMs = 0;
  let firstExtractMs = 0;
  let index = null;
  let baselineIndex = null;
  let memStart = process.memoryUsage().heapUsed;

  if (mode === 'baseline') {
    memStart = process.memoryUsage().heapUsed;
    const t0 = process.hrtime.bigint();
    baselineIndex = buildFeatureIndex({ ...raw, topEditWords });
    extractor = new T9FeatureExtractor(baselineIndex);
    buildMs = Number(process.hrtime.bigint() - t0) / 1e6;
  } else if (mode === 'lazy_raw') {
    memStart = process.memoryUsage().heapUsed;
    const t0 = process.hrtime.bigint();
    const built = createLazyFeatureExtractor({
      sources: { ...raw },
      topEditWords,
      releaseRawAfterParse: true,
    });
    extractor = built.extractor;
    index = built.index;
    buildMs = Number(process.hrtime.bigint() - t0) / 1e6;
  } else if (mode === 'reuse') {
    // Simulate the engine's already-parsed dictionaries.  Parsing here is
    // outside the measured adapter build (the engine did it on startup).
    const prebuilt = buildFeatureIndex({ ...raw, topEditWords: 0 });
    memStart = process.memoryUsage().heapUsed;
    const t0 = process.hrtime.bigint();
    const reuse = {
      ru: prebuilt.ru,
      en: prebuilt.en,
      modern: prebuilt.modern,
      slang: prebuilt.slang,
    };
    if (opts.reuseDelIndex) reuse.delIndex = prebuilt.delIndex;
    const built = createLazyFeatureExtractor({
      reuse,
      topEditWords,
      ...(opts.reuseDelIndex ? {} : {}),
    });
    extractor = built.extractor;
    index = built.index;
    buildMs = Number(process.hrtime.bigint() - t0) / 1e6;
    baselineIndex = prebuilt;
  } else if (mode === 'reuse_del') {
    const prebuilt = buildFeatureIndex({ ...raw, topEditWords });
    memStart = process.memoryUsage().heapUsed;
    const t0 = process.hrtime.bigint();
    const built = createLazyFeatureExtractor({
      reuse: {
        ru: prebuilt.ru,
        en: prebuilt.en,
        modern: prebuilt.modern,
        slang: prebuilt.slang,
        delIndex: prebuilt.delIndex,
      },
      topEditWords,
    });
    extractor = built.extractor;
    index = built.index;
    buildMs = Number(process.hrtime.bigint() - t0) / 1e6;
  } else {
    throw new Error('unknown mode ' + mode);
  }

  const tFirst0 = process.hrtime.bigint();
  const features = tokens.map((t) => extractor.extract(t));
  firstExtractMs = Number(process.hrtime.bigint() - tFirst0) / 1e6;

  // Warm latency (include feature extraction only).
  for (let i = 0; i < 20; i += 1) extractor.extract(tokens[i % tokens.length]);
  const samples = [];
  const iters = opts.iters;
  for (let i = 0; i < iters; i += 1) {
    const tok = tokens[i % tokens.length];
    const t0 = process.hrtime.bigint();
    extractor.extract(tok);
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  samples.sort((a, b) => a - b);
  const memAfter = process.memoryUsage().heapUsed;
  const stats = index && index.stats ? index.stats() : null;
  const info = {
    mode,
    build_ms: buildMs,
    first_extract_ms: firstExtractMs,
    extract_ms: {
      iters,
      p50: percentile(samples, 50),
      p95: percentile(samples, 95),
      mean: samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length),
    },
    lazy_stats: stats,
    heap_delta_mb: (memAfter - memStart) / (1024 * 1024),
    known_map_entries: baselineIndex ? baselineIndex.known.size : null,
    del_index_entries: baselineIndex ? baselineIndex.delIndex.size : null,
    node: process.version,
  };
  return { info, features };
}

function main() {
  let dataDir = path.resolve(arg('data-dir', path.resolve(__dirname, '..', '..', '..', 'data')));
  if (!fs.existsSync(path.join(dataDir, 'ru_dict.txt.gz'))) {
    dataDir = path.resolve(__dirname, '..', '..', '..', 'data');
  }
  const outPath = arg('out', '');
  const mode = String(arg('mode', 'all'));
  const iters = parseInt(arg('iters', '500'), 10);
  const topEditWords = parseInt(arg('top-edit-words', '12000'), 10);
  let tokens = defaultTokens();
  const probePath = arg('probe', '');
  if (probePath && fs.existsSync(probePath)) {
    const probe = JSON.parse(fs.readFileSync(probePath, 'utf8'));
    if (Array.isArray(probe.tokens) && probe.tokens.length) {
      tokens = Array.from(new Set([...tokens, ...probe.tokens]));
    }
  }

  if (mode === 'all') {
    const modes = ['baseline', 'lazy_raw', 'reuse', 'reuse_del'];
    const results = {};
    for (const m of modes) {
      const args = [__filename, '--data-dir', dataDir, '--mode', m, '--iters', String(iters),
        '--top-edit-words', String(topEditWords)];
      const env = { ...process.env };
      const stdout = execFileSync(process.execPath, args, { encoding: 'utf8', env, maxBuffer: 10 * 1024 * 1024 });
      results[m] = JSON.parse(stdout);
    }
    // Parity of all adapter modes against baseline, computed in a fresh process.
    const parityCode = `
      const fs=require('fs'),zlib=require('zlib'),path=require('path');
      const {buildFeatureIndex,T9FeatureExtractor}=require('./feature_extractor.js');
      const {createLazyFeatureExtractor}=require('./feature_index_adapter.js');
      const dataDir=${JSON.stringify(dataDir)};
      const tokens=${JSON.stringify(tokens)};
      const topEditWords=${topEditWords};
      const ruText=zlib.gunzipSync(fs.readFileSync(path.join(dataDir,'ru_dict.txt.gz'))).toString('utf8');
      const enText=zlib.gunzipSync(fs.readFileSync(path.join(dataDir,'en_dict.txt.gz'))).toString('utf8');
      const modernJson=fs.readFileSync(path.join(dataDir,'modern_dict.json'),'utf8');
      const slangJson=fs.readFileSync(path.join(dataDir,'slang_dict.json'),'utf8');
      const baseIdx=buildFeatureIndex({ruText,enText,modernJson,slangJson,topEditWords});
      const base=new T9FeatureExtractor(baseIdx);
      const baseFeatures=tokens.map(t=>base.extract(t));
      const lazy=createLazyFeatureExtractor({sources:{ruText,enText,modernJson,slangJson},topEditWords}).extractor;
      const reuse=createLazyFeatureExtractor({reuse:{ru:baseIdx.ru,en:baseIdx.en,modern:baseIdx.modern,slang:baseIdx.slang},topEditWords}).extractor;
      function maxDiff(ex){let m=0;for(let i=0;i<tokens.length;i++){const f=ex.extract(tokens[i]);for(let j=0;j<f.length;j++){const d=Math.abs(f[j]-baseFeatures[i][j]);if(d>m)m=d;}}return m;}
      console.log(JSON.stringify({tokens:tokens.length, max_abs_feature_diff_lazy_raw:maxDiff(lazy), max_abs_feature_diff_reuse:maxDiff(reuse)}));
    `;
    const parity = JSON.parse(execFileSync(process.execPath, ['-e', parityCode], { cwd: __dirname, encoding: 'utf8' }).trim());
    const baseline = results.baseline;
    const payload = {
      data_dir: dataDir,
      parity,
      results,
      summary: {
        baseline_build_ms: baseline.build_ms,
        lazy_raw_construct_ms: results.lazy_raw.build_ms,
        lazy_raw_first_extract_ms: results.lazy_raw.first_extract_ms,
        reuse_construct_ms: results.reuse.build_ms,
        reuse_first_extract_ms: results.reuse.first_extract_ms,
        reuse_del_construct_ms: results.reuse_del.build_ms,
        reuse_del_first_extract_ms: results.reuse_del.first_extract_ms,
        known_map_entries_baseline: baseline.known_map_entries,
        known_map_entries_adapter: 0,
      },
    };
    if (outPath) {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    }
    console.log(JSON.stringify(payload, null, 2));
    if (parity.max_abs_feature_diff_lazy_raw > 1e-12 || parity.max_abs_feature_diff_reuse > 1e-12) process.exit(1);
    return;
  }

  const { info, features } = runOne(mode, { dataDir, tokens, iters, topEditWords });
  info.sample_features_hash = require('crypto').createHash('sha256').update(JSON.stringify(features)).digest('hex');
  console.log(JSON.stringify(info, null, 2));
}

main();
