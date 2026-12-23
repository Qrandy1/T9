#!/usr/bin/env node
'use strict';

/**
 * Parity + latency check for the Vanilla JS T9ED runtime.
 *
 *   node js/test_parity.js --model artifacts/runs/smoke_cpu/char_cnn/model.t9ed \
 *        --probe artifacts/runs/smoke_cpu/char_cnn/model.t9ed.probe.json \
 *        [--out artifacts/runs/smoke_cpu/char_cnn/js_parity.json]
 */

const fs = require('fs');
const path = require('path');
const { T9ErrorDetector } = require('./error_detector.js');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function main() {
  const modelPath = arg('model');
  const probePath = arg('probe');
  const outPath = arg('out', '');
  const iters = parseInt(arg('iters', '300'), 10);
  if (!modelPath || !probePath) {
    console.error('usage: node js/test_parity.js --model <model.t9ed> --probe <probe.json> [--out <report.json>]');
    process.exit(2);
  }
  const buf = fs.readFileSync(modelPath);
  const tLoad0 = process.hrtime.bigint();
  const detector = new T9ErrorDetector(buf);
  const loadMs = Number(process.hrtime.bigint() - tLoad0) / 1e6;
  const probe = JSON.parse(fs.readFileSync(probePath, 'utf8'));

  const tokens = probe.tokens || [];
  const expectedLogits = probe.expected_logits || [];
  const expectedProbs = probe.expected_probs || [];
  let maxAbsLogit = 0;
  let maxAbsProb = 0;
  const mismatches = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const res = detector.predict(tokens[i]);
    const dl = Math.abs(res.logit - expectedLogits[i]);
    const dp = Math.abs(res.probability - expectedProbs[i]);
    if (dl > maxAbsLogit) maxAbsLogit = dl;
    if (dp > maxAbsProb) maxAbsProb = dp;
    if (dl > 1e-3 || dp > 1e-3) {
      mismatches.push({ token: tokens[i], js_logit: res.logit, py_logit: expectedLogits[i], js_prob: res.probability, py_prob: expectedProbs[i] });
    }
  }

  // Warmup + latency measurement over the probe token set.
  for (let i = 0; i < 20; i += 1) detector.predict(tokens[i % Math.max(1, tokens.length)] || 'test');
  const samples = [];
  for (let i = 0; i < iters; i += 1) {
    const tok = tokens[i % Math.max(1, tokens.length)] || 'test';
    const t0 = process.hrtime.bigint();
    detector.predict(tok);
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  samples.sort((a, b) => a - b);
  const report = {
    model: modelPath,
    model_bytes: buf.length,
    load_ms: loadMs,
    probe_tokens: tokens.length,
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
    node: process.version,
    threshold: detector.threshold,
    temperature: detector.temperature,
  };
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }
  console.log(JSON.stringify(report, null, 2));
  if (mismatches.length > 0 || maxAbsLogit > 1e-3 || maxAbsProb > 1e-3) {
    process.exit(1);
  }
}

main();
