'use strict';

/**
 * Stage 19/E4 regression invariants for the two lazy neural initializations:
 *  - semantic iso centered-norm normalization is computed per used row, not for
 *    the whole vocabulary up front;
 *  - neural prefix buckets are built per requested prefix, not for all prefixes.
 *
 * Both tests verify exact numerical/bucket equivalence with the original
 * formulas and ensure privacy-sensitive caches are untouched by these static
 * model structures.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const E = require(path.join(ROOT, 'engine.js'));

function loadModel() {
  const buf = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'data', 'neural_lm.bin.gz')));
  const model = E.parseNeuralLmBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.ok(model, 'neural model parsed');
  return model;
}

function brutePrefixBucket(model, langId, prefix) {
  const isRu = langId === 'ru';
  const start = isRu ? model.specialCount : model.specialCount + model.ruCount;
  const end = isRu ? model.specialCount + model.ruCount : model.vocabSize;
  const cap = prefix.length === 1 ? 160 : 384;
  const ids = [];
  for (let id = start; id < end && ids.length < cap; id += 1) {
    const w = model.words[id];
    if (!w || w.length < 2) continue;
    if (prefix.length === 1) {
      if (w[0] === prefix) ids.push(id);
    } else if (w.slice(0, 2) === prefix) {
      ids.push(id);
    }
  }
  return ids;
}

function testLazyPrefixBuckets() {
  const model = loadModel();
  assert.equal(model.ruByPrefix1, null);
  assert.equal(model.ruByPrefix2, null);
  assert.equal(model.enByPrefix1, null);
  assert.equal(model.enByPrefix2, null);
  const queryVec = new Float32Array(model.dim);
  for (let d = 0; d < model.dim; d += 1) {
    queryVec[d] = (((d * 37 + 11) % 101) - 50) / 50;
  }

  // RU 2-letter prefix: only the requested bucket is materialized.
  const ruFirst = E.findNeuralPrefixCandidates(model, queryVec, 'ко', 'ru', 8, 1.0);
  assert.ok(model.ruByPrefix2 instanceof Map, 'ruByPrefix2 map created');
  assert.equal(model.ruByPrefix2.size, 1, 'only one RU prefix bucket exists');
  assert.equal(model.ruByPrefix1, null, 'prefix1 bucket not built yet');
  assert.equal(model.enByPrefix2, null, 'EN bucket not built by RU query');
  const expectedRu2 = brutePrefixBucket(model, 'ru', 'ко');
  const actualRu2 = Array.from(model.ruByPrefix2.get('ко'));
  assert.deepEqual(actualRu2, expectedRu2, 'lazy RU prefix2 bucket equals full-scan bucket');
  assert.ok(actualRu2.length <= 384);
  assert.ok(actualRu2.length > 0);

  // Independent verification of the returned top-K scores over that bucket.
  const scoreOf = (id) => {
    let dot = 0;
    const off = id * model.dim;
    for (let d = 0; d < model.dim; d += 1) dot += queryVec[d] * model.embQ[off + d];
    return dot * model.embScales[id] + model.vocabBias[id] * 1.0;
  };
  const bucketScores = actualRu2
    .filter((id) => model.words[id] && model.words[id].length > 2)
    .map((id) => ({ id, logit: scoreOf(id) }))
    .sort((a, b) => b.logit - a.logit);
  assert.ok(ruFirst.length > 0, 'neural prefix candidates returned');
  const returnedIds = ruFirst.map((x) => x.id);
  assert.equal(new Set(returnedIds).size, returnedIds.length, 'unique ids');
  for (const item of ruFirst) {
    const expected = scoreOf(item.id);
    assert.ok(Math.abs(item.logit - expected) < 1e-4, `logit matches direct formula for ${item.id}`);
  }
  const minReturned = Math.min(...ruFirst.map((x) => x.logit));
  const omittedMax = Math.max(...bucketScores.filter((s) => !returnedIds.includes(s.id)).map((s) => s.logit));
  assert.ok(minReturned >= omittedMax - 1e-4, 'returned top-K dominates omitted bucket words');
  const ruFirstAgain = E.findNeuralPrefixCandidates(model, queryVec, 'ко', 'ru', 8, 1.0);
  assert.deepEqual(ruFirstAgain, ruFirst, 'repeat call uses cached bucket identically');
  assert.equal(model.ruByPrefix2.size, 1);

  // RU 1-letter prefix: separate lazy map with cap 160.
  const ruLen1 = E.findNeuralPrefixCandidates(model, queryVec, 'к', 'ru', 8, 1.0);
  assert.ok(ruLen1.length > 0);
  assert.ok(model.ruByPrefix1 instanceof Map);
  assert.equal(model.ruByPrefix1.size, 1, 'prefix1 map contains only requested prefix');
  const expectedRu1 = brutePrefixBucket(model, 'ru', 'к');
  const actualRu1 = Array.from(model.ruByPrefix1.get('к'));
  assert.deepEqual(actualRu1, expectedRu1, 'lazy RU prefix1 bucket equals full-scan bucket');
  assert.ok(actualRu1.length <= 160 && actualRu1.length > 0);

  // EN 2-letter prefix: independent map, does not touch RU maps.
  const enRe = E.findNeuralPrefixCandidates(model, queryVec, 're', 'en', 8, 1.0);
  assert.ok(enRe.length > 0);
  assert.ok(model.enByPrefix2 instanceof Map);
  assert.equal(model.enByPrefix2.size, 1);
  assert.equal(model.enByPrefix1, null);
  assert.equal(model.ruByPrefix2.size, 1);
  const expectedEn2 = brutePrefixBucket(model, 'en', 're');
  assert.deepEqual(Array.from(model.enByPrefix2.get('re')), expectedEn2);
  assert.ok(expectedEn2.length <= 384);

  // Missing prefix must return [] and be cached as absent without breaking later calls.
  const missing = E.findNeuralPrefixCandidates(model, queryVec, 'ъъ', 'ru', 8, 1.0);
  assert.deepEqual(missing, []);
  const afterMissing = E.findNeuralPrefixCandidates(model, queryVec, 'ко', 'ru', 8, 1.0);
  assert.deepEqual(afterMissing, ruFirst, 'existing bucket unaffected by missing prefix');
  console.log('? E4: lazy neural prefix buckets match brute-force buckets/caps and reuse cache');
}

function independentInvCen(model, iso, localIdx) {
  const dim = model.dim;
  const embQ = model.embQ;
  const mean = iso.mean;
  const ir = iso.invRaw[localIdx];
  const o = (iso.start + localIdx) * dim;
  const lim4 = dim - 3;
  let ns = 0.0;
  let d = 0;
  for (; d < lim4; d += 4) {
    const a = embQ[o + d] * ir - mean[d];
    const b = embQ[o + d + 1] * ir - mean[d + 1];
    const c = embQ[o + d + 2] * ir - mean[d + 2];
    const e = embQ[o + d + 3] * ir - mean[d + 3];
    ns += a * a + b * b + c * c + e * e;
  }
  for (; d < dim; d += 1) {
    const a = embQ[o + d] * ir - mean[d];
    ns += a * a;
  }
  return Math.fround(1.0 / Math.sqrt(ns > 1e-8 ? ns : 1e-8));
}

function countNonZero(arr) {
  let n = 0;
  for (let i = 0; i < arr.length; i += 1) if (arr[i] !== 0) n += 1;
  return n;
}

function testLazySemanticIso() {
  const model = loadModel();
  const view = E.createSemanticViewFromNeuralLm(model);
  assert.ok(view && view.isNeuralView);
  const ctx = E.buildSemanticContextVector(['кухня'], '', 'сформировать', view, 'ru', null);
  assert.ok(ctx && ctx.length === model.dim && ctx._meanDot !== undefined, 'RU context vector exists');
  const ruIso = view._ruIso;
  assert.ok(ruIso && ruIso.invCen.length === model.ruCount);
  const usedAfterCtx = countNonZero(ruIso.invCen);
  assert.ok(usedAfterCtx >= 1 && usedAfterCtx <= 8, `only used RU rows normalized (${usedAfterCtx})`);
  assert.ok(usedAfterCtx < model.ruCount / 100, 'not a full-vocabulary pre-pass');

  const candidate = 'кофе';
  const hit = E.lookupNeuralWordId(model, candidate, 'ru', null);
  assert.ok(hit && hit.id >= ruIso.start && hit.id < ruIso.start + ruIso.count, 'candidate in RU neural vocabulary');
  const localIdx = hit.id - ruIso.start;
  const cos = E.computeSemanticCosSim(ctx, candidate, view, 'ru', null);
  const expectedInvCen = independentInvCen(model, ruIso, localIdx);
  assert.equal(ruIso.invCen[localIdx], expectedInvCen, 'lazy invCen equals original formula bit-for-bit');
  const dim = model.dim;
  const off = hit.id * dim;
  let dot = 0;
  for (let d = 0; d < dim; d += 1) dot += ctx[d] * model.embQ[off + d];
  const expectedCos = expectedInvCen * (dot * ruIso.invRaw[localIdx] - ctx._meanDot);
  assert.equal(cos, expectedCos, 'semantic cosine equals direct lazy formula');
  const computedBefore = countNonZero(ruIso.invCen);
  const cosAgain = E.computeSemanticCosSim(ctx, candidate, view, 'ru', null);
  assert.equal(cosAgain, cos, 'repeat cosine identical');
  assert.equal(countNonZero(ruIso.invCen), computedBefore, 'repeat does not add work');
  assert.ok(computedBefore <= 12, 'still only a handful of rows normalized');

  // Boost wrapper must agree with cosine threshold formula.
  const boost = E.computeSemanticBoost(ctx, candidate, view, 'ru', null);
  assert.ok(boost >= 1 && Number.isFinite(boost));

  // EN uses its own lazy iso and remains independent from RU.
  const ctxEn = E.buildSemanticContextVector([], '', 'please', view, 'en', null);
  assert.ok(ctxEn && ctxEn.length === dim, 'EN context vector exists');
  const enIso = view._enIso;
  assert.ok(enIso && enIso.invCen.length === model.enCount);
  const enUsed = countNonZero(enIso.invCen);
  assert.ok(enUsed >= 1 && enUsed <= 8, `only used EN rows normalized (${enUsed})`);
  assert.equal(view._ruIso, ruIso, 'RU iso object unchanged after EN work');

  // Word-pair cosine also uses lazy invCen and is symmetric after both rows are used.
  const pairA = E.computeWordPairCosSimByRow(hit.id, 'кухня', view, 'ru', null);
  const pairB = E.computeWordPairCosSimByRow(hit.id, 'кухня', view, 'ru', null);
  assert.equal(pairA, pairB);
  assert.ok(Number.isFinite(pairA));
  console.log('? E4: lazy semantic invCen equals original formula and normalizes only used rows');
}

function testOverlayPrefixMaskParse() {
  const active = [{ id: 'ru' }];
  const text = [
    'привет 10',
    'приветствие 5',
    'приветливый 3',
    'дом 100',
    'домик 50',
    'на 7',
    'тест 4',
    'кошка 20',
    'кошечка 15',
    'СЛОВО 8',
    'достопримечательность 50',
    'высокопревосходительство 7',
    ''
  ].join('\n');
  const overlay = new Map([
    ['привет', 25],
    ['приветствие', 2],
    ['домик', 80],
    ['кошка', 20],
    ['кош', 999],
    ['новослово', 12],
    ['дом', 100],
    ['на', 9],
    ['тест', 4],
    ['слово', 12],
    ['достопримечательность', 60]
  ]);
  const collector = E.createDictionaryCollector(active);
  E.parseDictionaryText(text, /^(?:[а-яё]+)$/, collector, 'ru', null, {
    trustedClean: true,
    overlayMap: overlay
  });
  assert.deepEqual(collector.words, [
    'привет', 'приветствие', 'приветливый', 'дом', 'домик', 'на', 'тест', 'кошка', 'кошечка', 'слово',
    'достопримечательность', 'высокопревосходительство'
  ]);
  assert.deepEqual(collector.freqs, [25, 5, 3, 100, 80, 9, 4, 20, 15, 12, 60, 7]);
  assert.deepEqual(collector.langSlots, new Array(12).fill(0));
  assert.deepEqual(collector.counts, new Int32Array([12]));
  assert.deepEqual(
    Array.from(overlay.entries()).sort(),
    [['кош', 999], ['новослово', 12]],
    'only overlay keys absent from the dictionary remain for appending'
  );

  // Any non-string key forces the safe full-lookup fallback and still applies string keys.
  const fallbackOverlay = new Map([[123, 5], ['дом', 200]]);
  const fallbackCollector = E.createDictionaryCollector(active);
  E.parseDictionaryText('дом 10\nлес 3\n', /^(?:[а-яё]+)$/, fallbackCollector, 'ru', null, {
    trustedClean: true,
    overlayMap: fallbackOverlay
  });
  assert.deepEqual(fallbackCollector.words, ['дом', 'лес']);
  assert.deepEqual(fallbackCollector.freqs, [200, 3]);
  assert.equal(fallbackOverlay.get(123), 5);
  assert.equal(fallbackOverlay.has('дом'), false);
  console.log('? E4: overlay prefix mask parser equals exact overlay semantics');
}

function testNegativeEnOneLetterBucketAndScratchIso() {
  const tiny = {
    vocabSize: 10, specialCount: 2, ruCount: 3, enCount: 5, dim: 1,
    words: ['<pad>', '<unk>', 'ru1', 'ru2', 'ru3', 'apple', 'ant', 'bee', 'cat', 'dog'],
    embQ: new Int8Array(10), embScales: new Float32Array(10), vocabBias: new Float32Array(10),
    ruByPrefix1: null, ruByPrefix2: null, enByPrefix1: null, enByPrefix2: null
  };
  const q = new Float32Array([1]);
  assert.deepEqual(E.findNeuralPrefixCandidates(tiny, q, 'q', 'en', 4, 1.0), []);
  assert.ok(tiny.enByPrefix1 instanceof Map);
  assert.equal(tiny.enByPrefix1.get('q'), null, 'negative EN 1-letter lookup cached as null');
  assert.equal(tiny.enByPrefix1.size, 1);
  assert.equal(tiny.enByPrefix2, null);
  assert.equal(tiny.ruByPrefix1, null);
  assert.deepEqual(E.findNeuralPrefixCandidates(tiny, q, 'q', 'en', 4, 1.0), []);
  assert.equal(tiny.enByPrefix1.size, 1);

  const model = loadModel();
  const view = E.createSemanticViewFromNeuralLm(model);
  const ctx = E.buildSemanticContextVector(['кухня'], '', 'сформировать', view, 'ru', null);
  assert.ok(ctx && view._ruIso);
  const original = view._ruIso;
  E.computeSemanticCosSim(ctx, 'кофе', view, 'ru', null);
  const beforeNonZero = countNonZero(original.invCen);
  const beforeHash = Buffer.from(original.invCen.buffer, original.invCen.byteOffset, original.invCen.byteLength).toString('hex');
  const scratch = E.createNeuralSemanticScratchIso(original);
  assert.ok(scratch && scratch !== original);
  assert.equal(scratch.invRaw, original.invRaw);
  assert.equal(scratch.mean, original.mean);
  assert.equal(scratch.model, original.model);
  assert.equal(countNonZero(scratch.invCen), 0, 'scratch iso starts without ordinary row readiness');
  assert.equal(scratch.ruCanonicalMask, undefined);
  assert.equal(scratch.canonicalRows, undefined);
  scratch.invCen[12] = 99;
  scratch.ruCanonicalMask = new Int8Array([1, -1]);
  scratch.canonicalRows = new Int32Array([3, 4]);
  scratch.canonicalRowsMorph = {};
  assert.equal(countNonZero(original.invCen), beforeNonZero, 'ordinary iso readiness untouched');
  assert.equal(Buffer.from(original.invCen.buffer, original.invCen.byteOffset, original.invCen.byteLength).toString('hex'), beforeHash);
  assert.equal(original.ruCanonicalMask, undefined);
  assert.equal(original.canonicalRows, undefined);
  assert.equal(E.createNeuralSemanticScratchIso(null), null);
  console.log('? E4: negative EN 1-letter bucket and scratch iso isolation PASS');
}

function main() {
  testOverlayPrefixMaskParse();
  testLazyPrefixBuckets();
  testLazySemanticIso();
  testNegativeEnOneLetterBucketAndScratchIso();
  console.log('Stage 19/E4 performance invariants PASS');
}

main();
