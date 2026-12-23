#!/usr/bin/env node
'use strict';

/**
 * Parity + latency check for the Vanilla JS T9ED v1/v2 runtime.
 *
 *   node js/test_parity.js --model artifacts/runs/smoke_cpu/char_cnn/model.t9ed \
 *        --probe artifacts/runs/smoke_cpu/char_cnn/model.t9ed.probe.json \
 *        [--data-dir ../../data] [--out artifacts/runs/smoke_cpu/char_cnn/js_parity.json]
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { T9ErrorDetector } = require('./error_detector.js');
const { T9FeatureExtractor, buildFeatureIndex } = require('./feature_extractor.js');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function loadFeatureIndex(dataDir) {
  const ruText = zlib.gunzipSync(fs.readFileSync(path.join(dataDir, 'ru_dict.txt.gz'))).toString('utf8');
  const enText = zlib.gunzipSync(fs.readFileSync(path.join(dataDir, 'en_dict.txt.gz'))).toString('utf8');
  const modernJson = fs.readFileSync(path.join(dataDir, 'modern_dict.json'), 'utf8');
  const slangJson = fs.readFileSync(path.join(dataDir, 'slang_dict.json'), 'utf8');
  return buildFeatureIndex({ ruText, enText, modernJson, slangJson });
}

function main() {
  const modelPath = arg('model');
  const probePath = arg('probe');
  const outPath = arg('out', '');
  const dataDir = arg('data-dir', path.resolve(__dirname, '..', '..', '..', 'data'));
  const iters = parseInt(arg('iters', '300'), 10);
  if (!modelPath || !probePath) {
    console.error('usage: node js/test_parity.js --model <model.t9ed> --probe <probe.json> [--out <report.json>]');
    process.exit(2);
  }
  const buf = fs.readFileSync(modelPath);
  const version = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint16(4, true);
  const isHybrid = version === 2;
  let featureExtractor = null;
  let featureIndexMs = 0;
  let featureExtractorMs = 0;
  if (isHybrid) {
    const tIdx0 = process.hrtime.bigint();
    const index = loadFeatureIndex(dataDir);
    featureIndexMs = Number(process.hrtime.bigint() - tIdx0) / 1e6;
    const tEx0 = process.hrtime.bigint();
    featureExtractor = new T9FeatureExtractor(index);
    featureExtractorMs = Number(process.hrtime.bigint() - tEx0) / 1e6;
  }
  const tLoad0 = process.hrtime.bigint();
  const detector = new T9ErrorDetector(buf, featureExtractor ? { featureExtractor } : undefined);
  const loadMs = Number(process.hrtime.bigint() - tLoad0) / 1e6;
  const probe = JSON.parse(fs.readFileSync(probePath, 'utf8'));

  const tokens = probe.tokens || [];
  const expectedLogits = probe.expected_logits || [];
  const expectedProbs = probe.expected_probs || [];
  let maxAbsLogit = 0;
  let maxAbsProb = 0;
  let maxAbsFeature = 0;
  const mismatches = [];
  const featureMismatches = [];
  for (let i = 0; i < tokens.length; i += 1) {
    let rawFeatures;
    if (isHybrid) {
      rawFeatures = featureExtractor.extract(tokens[i]);
      if (Array.isArray(probe.features_raw) && probe.features_raw[i]) {
        const py = probe.features_raw[i];
        for (let j = 0; j < rawFeatures.length; j += 1) {
          const d = Math.abs(rawFeatures[j] - py[j]);
          if (d > maxAbsFeature) maxAbsFeature = d;
          if (d > 1e-4 && featureMismatches.length < 5) {
            featureMismatches.push({ token: tokens[i], index: j, js: rawFeatures[j], py: py[j] });
          }
        }
      }
    }
    const res = detector.predict(tokens[i], rawFeatures);
    const dl = Math.abs(res.logit - expectedLogits[i]);
    const dp = Math.abs(res.probability - expectedProbs[i]);
    if (dl > maxAbsLogit) maxAbsLogit = dl;
    if (dp > maxAbsProb) maxAbsProb = dp;
    if (dl > 1e-3 || dp > 1e-3) {
      mismatches.push({ token: tokens[i], js_logit: res.logit, py_logit: expectedLogits[i], js_prob: res.probability, py_prob: expectedProbs[i] });
    }
  }

  // Warmup + latency measurement over the probe token set.
  const warmToken = tokens[0] || 'test';
  for (let i = 0; i < 20; i += 1) detector.predict(tokens[i % Math.max(1, tokens.length)] || 'test');
  const samples = [];
  for (let i = 0; i < iters; i += 1) {
    const tok = tokens[i % Math.max(1, tokens.length)] || 'test';
    const t0 = process.hrtime.bigint();
    detector.predict(tok);
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  samples.sort((a, b) => a - b);
  let precomputedLatency = null;
  if (isHybrid) {
    const precomputed = tokens.map((tok) => featureExtractor.extract(tok));
    for (let i = 0; i < 10; i += 1) detector.predict(tokens[i % Math.max(1, tokens.length)] || 'test', precomputed[i % precomputed.length]);
    const feats = [];
    for (let i = 0; i < iters; i += 1) {
      const idx = i % Math.max(1, precomputed.length);
      const tok = tokens[idx] || 'test';
      const t0 = process.hrtime.bigint();
      detector.predict(tok, precomputed[idx]);
      feats.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    feats.sort((a, b) => a - b);
    precomputedLatency = {
      iters,
      min: feats[0] || 0,
      p50: pct(feats, 50),
      p95: pct(feats, 95),
      max: feats[feats.length - 1] || 0,
      mean: feats.reduce((a, b) => a + b, 0) / Math.max(1, feats.length),
    };
  }
  const report = {
    model: modelPath,
    model_bytes: buf.length,
    version,
    arch: isHybrid ? 'hybrid_cnn_mlp' : 'char_cnn',
    load_ms: loadMs,
    feature_index_build_ms: featureIndexMs,
    feature_extractor_init_ms: featureExtractorMs,
    probe_tokens: tokens.length,
    max_abs_feature_diff_js_vs_python: isHybrid ? maxAbsFeature : null,
    "feature_mismatches_over_1e-4": featureMismatches.length,
    sample_feature_mismatches: featureMismatches.slice(0, 5),
    max_abs_logit_diff_js_vs_python: maxAbsLogit,
    max_abs_prob_diff_js_vs_python: maxAbsProb,
    "mismatches_over_1e-3": mismatches.length,
    sample_mismatches: mismatches.slice(0, 5),
    latency_ms_per_word: {
      iters,
      min: samples[0] || 0,
      p50: pct(samples, 50),
      p95: pct(samples, 95),
      max: samples[samples.length - 1] || 0,
      mean: samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length),
    },
    latency_with_precomputed_features_ms_per_word: precomputedLatency,
    node: process.version,
    threshold: detector.threshold,
    temperature: detector.temperature,
  };
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }
  console.log(JSON.stringify(report, null, 2));
  if (mismatches.length > 0 || maxAbsLogit > 1e-3 || maxAbsProb > 1e-3 || (isHybrid && maxAbsFeature > 1e-4)) {
    process.exit(1);
  }
}

main();
