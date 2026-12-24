#!/usr/bin/env node
'use strict';

/**
 * Independent JS parser + parity check for a G4 T9NL v1 export.
 *
 * Usage:
 *   node research/training/check_t9nl_parity.js <model.bin.gz> <parity_probe.json> [repoRoot]
 *
 * The Python probe contains raw token IDs and fp32 reference logits written by
 * train_clean_v2.py. This script parses the actual exported bytes with the
 * production engine.js parser, verifies the RU/EN language ID blocks and
 * compares all finite logits against the Python reference.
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

const MAX_ABS_DIFF = 0.25;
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
if (!probes || probes.schema_version !== 1 || !Array.isArray(probes.probes) || probes.probes.length === 0) {
  throw new Error('invalid parity probe file');
}
if (probes.vocab_size !== model.vocabSize || probes.ru_count !== model.ruCount ||
    probes.en_count !== model.enCount) {
  throw new Error('parity probe vocab metadata differs from exported model');
}

let maxAbsDiff = 0;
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
  const q = ENG.computeNeuralContextQuery(
    model, probe.ctx_ids, probe.topic_words || [], probe.lang, null, {bypassCache: true}
  );
  if (!q) throw new Error('computeNeuralContextQuery returned null');
  const words = probe.cands.map((c) => c.word);
  const jsLogits = ENG.scoreNeuralCandidates(model, q, words, probe.lang, null);
  let probeMax = 0;
  for (let i = 0; i < probe.cands.length; i += 1) {
    const cand = probe.cands[i];
    const map = probe.lang === 'ru' ? model.ruIndexMap : model.enIndexMap;
    if (map.get(cand.word) !== cand.id) {
      throw new Error(`candidate ${cand.word} id ${map.get(cand.word)} != ${cand.id}`);
    }
    const jsVal = Number(jsLogits[i]);
    const pyVal = Number(cand.fp32_logit);
    if (!Number.isFinite(jsVal) || !Number.isFinite(pyVal)) {
      throw new Error('nonfinite parity logit');
    }
    const diff = Math.abs(jsVal - pyVal);
    if (diff > probeMax) probeMax = diff;
    if (diff > maxAbsDiff) maxAbsDiff = diff;
    candidatesChecked += 1;
  }
  perProbe.push({
    lang: probe.lang,
    ctx_len: probe.ctx_ids.length,
    topic_count: (probe.topic_words || []).length,
    candidates: probe.cands.length,
    max_abs_diff: +probeMax.toFixed(6)
  });
}
if (candidatesChecked === 0) throw new Error('no parity candidates checked');
if (maxAbsDiff > MAX_ABS_DIFF) {
  throw new Error(`maxAbsDiff=${maxAbsDiff} exceeds tolerance ${MAX_ABS_DIFF}`);
}

console.log(JSON.stringify({
  status: 't9nl-js-parity-ok',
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
  max_abs_diff: +maxAbsDiff.toFixed(6),
  tolerance: MAX_ABS_DIFF,
  per_probe: perProbe
}, null, 2));
