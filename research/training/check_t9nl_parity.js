#!/usr/bin/env node
'use strict';

/**
 * Independent JS parser + parity check for a G4 T9NL v1 export.
 *
 * Usage:
 *   node research/training/check_t9nl_parity.js <model.bin.gz> <parity_probe.json> [repoRoot]
 *
 * Two separate checks are reported:
 *   1. quantized Python reference (exact dequantization of actual T9NL bytes)
 *      <-> production JS parser/scorer: tight numerical tolerance (1e-4);
 *   2. FP32 Python reference -> quantized Python reference: the preserved
 *      original 0.25 quality/fidelity gate. The FP32 reference is never
 *      replaced by the quantized one.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');

const modelPath = process.argv[2];
const probePath = process.argv[3];
const root = process.argv[4] ? path.resolve(process.argv[4]) : path.resolve(__dirname, '..', '..');
if (!modelPath || !probePath) {
  console.error('usage: node check_t9nl_parity.js <model.bin.gz> <parity_probe.json> [repoRoot]');
  process.exit(2);
}

const FP32_TO_QUANTIZED_TOLERANCE = 0.25;
const QUANTIZED_TO_JS_TOLERANCE = 1e-4;
const RU_RE = /^[а-я]+(?:-[а-я]+)*$/;
const EN_RE = /^[a-z]+(?:[-'][a-z]+)*$/;

const sandbox = {
  console, Date, Math, Map, Set, RegExp, Array, Object, JSON, Number, String, Boolean, Error, URL,
  performance: globalThis.performance,
  Float32Array, Float64Array, Int32Array, Int8Array, Uint8Array, Uint16Array, Int16Array, Uint32Array
};
sandbox.globalThis = sandbox;
sandbox.self = sandbox;
const ctx = vm.createContext(sandbox);
for (const f of ['languages.js', 'settings.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, {filename: f});
}
const ENG = ctx.T9_ENGINE;
if (!ENG || typeof ENG.parseNeuralLmBuffer !== 'function') {
  throw new Error('T9_ENGINE.parseNeuralLmBuffer is unavailable');
}

const raw = zlib.gunzipSync(fs.readFileSync(modelPath));
const model = ENG.parseNeuralLmBuffer(raw);
if (!model) throw new Error('production JS parser rejected exported T9NL bytes');

const expected = {version: 1, dim: 128, ffnDim: 512, numLayers: 4, numHeads: 4, topicHiddenDim: 128};
for (const [k, v] of Object.entries(expected)) {
  if (model[k] !== v) throw new Error(`T9NL ${k}=${model[k]}, expected ${v}`);
}
if (model.specialCount !== 5) throw new Error(`specialCount=${model.specialCount}, expected 5`);
if (model.vocabSize !== model.specialCount + model.ruCount + model.enCount) {
  throw new Error('vocabSize != special + ru + en');
}
if (model.words.length !== model.vocabSize) throw new Error('words length mismatch');
for (let i = model.specialCount; i < model.specialCount + model.ruCount; i += 1) {
  if (!RU_RE.test(model.words[i])) throw new Error(`RU block invalid at ${i}`);
}
for (let i = model.specialCount + model.ruCount; i < model.vocabSize; i += 1) {
  if (!EN_RE.test(model.words[i])) throw new Error(`EN block invalid at ${i}`);
}
if (new Set(model.words).size !== model.vocabSize) throw new Error('duplicate vocab words');

const probes = JSON.parse(fs.readFileSync(probePath, 'utf8'));
if (!probes || !Array.isArray(probes.probes) || probes.probes.length === 0) {
  throw new Error('invalid parity probe file');
}
if (probes.vocab_size !== model.vocabSize || probes.ru_count !== model.ruCount ||
    probes.en_count !== model.enCount) {
  throw new Error('parity probe vocab metadata differs from exported model');
}

let maxQuantizedDiff = 0;
let maxFidelityDiff = 0;
let candidatesChecked = 0;
const perProbe = [];
for (const probe of probes.probes) {
  if (probe.lang !== 'ru' && probe.lang !== 'en') throw new Error('invalid probe language');
  if (!Array.isArray(probe.ctx_ids) || probe.ctx_ids.length === 0) {
    throw new Error('probe has no context ids');
  }
  if (!Array.isArray(probe.cands) || probe.cands.length === 0) {
    throw new Error('probe has no candidates');
  }
  if (Array.isArray(probe.topic_ids)) {
    const wmap = probe.lang === 'ru' ? model.ruIndexMap : model.enIndexMap;
    const words = probe.topic_words || [];
    if (words.length !== probe.topic_ids.length) {
      throw new Error('probe topic_words/topic_ids length mismatch');
    }
    for (let i = 0; i < words.length; i += 1) {
      const w = String(words[i] || '').toLowerCase();
      const folded = probe.lang === 'ru' ? w.replace(/ё/g, 'е') : w;
      if (wmap.get(folded) !== probe.topic_ids[i]) {
        throw new Error(`probe topic_words/topic_ids mismatch at ${i}: ${words[i]}`);
      }
    }
  }
  const q = ENG.computeNeuralContextQuery(
    model, probe.ctx_ids, probe.topic_words || [], probe.lang, null, {bypassCache: true}
  );
  if (!q) throw new Error('computeNeuralContextQuery returned null');
  const words = probe.cands.map((c) => c.word);
  const jsLogits = ENG.scoreNeuralCandidates(model, q, words, probe.lang, null);
  let probeQuantMax = 0;
  let probeFidelityMax = 0;
  for (let i = 0; i < probe.cands.length; i += 1) {
    const cand = probe.cands[i];
    const map = probe.lang === 'ru' ? model.ruIndexMap : model.enIndexMap;
    if (map.get(cand.word) !== cand.id) {
      throw new Error(`candidate ${cand.word} id ${map.get(cand.word)} != ${cand.id}`);
    }
    if (cand.quantized_logit === undefined || cand.quantized_logit === null) {
      throw new Error('probe lacks quantized_logit; run parity_diagnostic.py first');
    }
    if (cand.fp32_logit === undefined || cand.fp32_logit === null) {
      throw new Error('probe lacks fp32_logit; refusing to substitute a reference');
    }
    const jsVal = Number(jsLogits[i]);
    const qVal = Number(cand.quantized_logit);
    const fVal = Number(cand.fp32_logit);
    if (!Number.isFinite(jsVal) || !Number.isFinite(qVal) || !Number.isFinite(fVal)) {
      throw new Error('nonfinite parity logit');
    }
    const quantDiff = Math.abs(jsVal - qVal);
    const fidelityDiff = Math.abs(fVal - qVal);
    if (quantDiff > probeQuantMax) probeQuantMax = quantDiff;
    if (fidelityDiff > probeFidelityMax) probeFidelityMax = fidelityDiff;
    if (quantDiff > maxQuantizedDiff) maxQuantizedDiff = quantDiff;
    if (fidelityDiff > maxFidelityDiff) maxFidelityDiff = fidelityDiff;
    candidatesChecked += 1;
  }
  perProbe.push({
    lang: probe.lang,
    ctx_len: probe.ctx_ids.length,
    topic_count: (probe.topic_words || []).length,
    candidates: probe.cands.length,
    max_quantized_python_vs_js_diff: +probeQuantMax.toFixed(9),
    max_fp32_to_quantized_diff: +probeFidelityMax.toFixed(9)
  });
}
if (candidatesChecked === 0) throw new Error('no parity candidates checked');

const quantizedPass = maxQuantizedDiff <= QUANTIZED_TO_JS_TOLERANCE;
const fidelityPass = maxFidelityDiff <= FP32_TO_QUANTIZED_TOLERANCE;
const report = {
  status: (quantizedPass && fidelityPass) ? 't9nl-js-parity-ok' : 't9nl-js-parity-fail',
  model: path.basename(modelPath),
  model_sha256: require('crypto').createHash('sha256').update(fs.readFileSync(modelPath)).digest('hex'),
  vocab_size: model.vocabSize,
  ru_count: model.ruCount,
  en_count: model.enCount,
  special_count: model.specialCount,
  dim: model.dim,
  ffn_dim: model.ffnDim,
  num_layers: model.numLayers,
  num_heads: model.numHeads,
  topic_hidden_dim: model.topicHiddenDim,
  probes: perProbe.length,
  candidates_checked: candidatesChecked,
  quantized_python_vs_js: {
    pass: quantizedPass,
    tolerance: QUANTIZED_TO_JS_TOLERANCE,
    max_abs_diff: +maxQuantizedDiff.toFixed(9)
  },
  fp32_to_quantized_fidelity: {
    pass: fidelityPass,
    tolerance: FP32_TO_QUANTIZED_TOLERANCE,
    max_abs_diff: +maxFidelityDiff.toFixed(9),
    fp32_reference_preserved: true
  },
  tolerance: FP32_TO_QUANTIZED_TOLERANCE,
  per_probe: perProbe
};
console.log(JSON.stringify(report, null, 2));
if (!(quantizedPass && fidelityPass)) process.exitCode = 1;
