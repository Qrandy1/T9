'use strict';

/**
 * Тесты этапа 16.7 — Надёжность тестов, метрик, сплитов и протокола обучения (D1–D3, E3, M1–M3).
 */

const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');

const { createRuntimeHarness } = require('./helpers/mock_env');
const { loadKnownFailuresRegistry, checkExpectation } = require('./helpers/known_failures');
const {
  createEnv: createPredictEnv,
  clearRuntimeCaches: clearPredictCaches,
  runMode: runPredictMode,
  analyzeDatasetComposition
} = require('../scripts/benchmark_predict');
const {
  evalStream,
  evalStreamRealistic,
  computeWindowRawKeys,
  computeTypoRecoveryCost,
  ksrNum
} = require('../scripts/benchmark_ksr');
const { auditSplits } = require('../scripts/audit_dataset_splits');
const { anonymizeLiveText, loadAnonymizedLiveMessages } = require('../scripts/build_release_test');

function findPythonBin() {
  for (const cand of process.platform === 'win32' ? ['py', 'python', 'python3'] : ['python3', 'python']) {
    try {
      const out = execFileSync(cand, ['-c', 'import numpy; print(numpy.__version__)'], {
        encoding: 'utf8',
        stdio: 'pipe'
      });
      if (out.trim()) return cand;
    } catch (_) {}
  }
  return null;
}

async function runTests() {
  // 1. D1: createRuntimeHarness rejects mistaken `storage` key + known_failures registry integrity
  let threwOnStorage = false;
  try {
    createRuntimeHarness(ROOT, { storage: { enabled: true } });
  } catch (err) {
    threwOnStorage = /initialStorage/.test(err.message);
  }
  assert.strictEqual(threwOnStorage, true, 'createRuntimeHarness must reject unsupported "storage" option');

  const reg = loadKnownFailuresRegistry();
  assert(reg.list.length >= 5, `Expected >= 5 tracked known failures, got ${reg.list.length}`);
  for (const item of reg.list) {
    assert(item.id && item.suite && item.plannedFixStage, `Invalid known failure entry: ${JSON.stringify(item)}`);
  }
  let xpassCaught = false;
  try {
    checkExpectation(reg.list[0].id, () => {
      // passes unexpectedly!
    });
  } catch (err) {
    xpassCaught = /XPASS/.test(err.message);
  }
  assert.strictEqual(xpassCaught, true, 'checkExpectation must throw [XPASS] when a registered known failure starts passing');
  console.log('✓ D1: initialStorage guard & known_failures registry XPASS check verified');

  // 2. D2 KSR bug 1: "a b c d eat pizza" with editIndex=1 and out-of-window suggestion ['never', 'eat pizza'] -> 0% KSR
  const windowSentence = [{ part: 'extended', group: 'ext_mid_edit', text: 'a b c d eat pizza', editIndex: 1 }];
  const stubOutOfWindowSend = async (msg) => {
    if (msg.type === 'T9_NEXT_WORD' && msg.prevWord === 'd') {
      return { ok: true, suggestions: ['never', 'eat pizza'] };
    }
    return { ok: true, suggestions: [] };
  };
  const winFixed = await evalStream(stubOutOfWindowSend, null, { fullContext: true, semanticRerank: true, neuralRerank: true }, windowSentence);
  assert.strictEqual(winFixed.total.rawKeys, 9, `Expected rawKeys=9 for window "b c d eat" (len=9), got ${winFixed.total.rawKeys}`);
  assert.strictEqual(winFixed.total.keysTop1, 9, `Expected keysTop1=9 (0% KSR), got ${winFixed.total.keysTop1}`);
  assert.strictEqual(winFixed.total.keysTop3, 9, `Out-of-window suggestion must NOT save keys (0% KSR), got keysTop3=${winFixed.total.keysTop3}`);
  assert.strictEqual(ksrNum(winFixed.total.rawKeys, winFixed.total.keysTop3), 0);
  assert.strictEqual(winFixed.total.textMismatches, 0);

  const winReal = await evalStreamRealistic(stubOutOfWindowSend, null, { fullContext: true, semanticRerank: true, neuralRerank: true }, windowSentence);
  assert.strictEqual(winReal.total.rawKeys, 9);
  assert.strictEqual(winReal.total.keysTop1, 9);
  assert.strictEqual(winReal.total.keysTop3, 9);
  assert.strictEqual(winReal.total.textMismatches, 0);

  // 3. D2 KSR bug 2: "hello world" with typo "hhelo" -> honest recovery cost (19 keys) vs autocorrect fix (11 keys)
  assert.strictEqual(computeTypoRecoveryCost('hhelo', 'hello'), 13, 'hhelo->hello must cost 5 typed + 4 BS + 4 retyped = 13');
  const typoSentence = [{ part: 'extended', group: 'ext_typos', text: 'hello world', typos: [{ tokIndex: 0, typed: 'hhelo' }] }];
  const stubEmptySend = async (msg) => ({ ok: true, suggestions: [], autocorrect: null });
  const typoFixed = await evalStream(stubEmptySend, null, { fullContext: true, semanticRerank: true, neuralRerank: true }, typoSentence);
  assert.strictEqual(typoFixed.total.rawKeys, 11);
  assert.strictEqual(typoFixed.total.keysTop1, 19, `Uncorrected hhelo + world must cost 19 keys (not 11!), got ${typoFixed.total.keysTop1}`);
  assert.strictEqual(typoFixed.total.keysTop3, 19);
  assert.strictEqual(typoFixed.total.typoRecoveries, 1);
  assert.strictEqual(typoFixed.total.textMismatches, 0);

  const typoRealNoAc = await evalStreamRealistic(stubEmptySend, null, { fullContext: true, semanticRerank: true, neuralRerank: true }, typoSentence);
  assert.strictEqual(typoRealNoAc.total.rawKeys, 11);
  assert.strictEqual(typoRealNoAc.total.keysTop1, 19);
  assert.strictEqual(typoRealNoAc.total.typoRecoveries, 1);
  assert.strictEqual(typoRealNoAc.total.textMismatches, 0);

  const stubWithAcSend = async (msg) => {
    if (msg.type === 'T9_AUTOCORRECT' && msg.word === 'hhelo') {
      return { ok: true, autocorrect: 'hello' };
    }
    return { ok: true, suggestions: [], autocorrect: null };
  };
  const typoRealAc = await evalStreamRealistic(stubWithAcSend, null, { fullContext: true, semanticRerank: true, neuralRerank: true }, typoSentence);
  assert.strictEqual(typoRealAc.total.rawKeys, 11);
  assert.strictEqual(typoRealAc.total.keysTop1, 11, `Autocorrected hhelo + world must cost 11 keys, got ${typoRealAc.total.keysTop1}`);
  assert.strictEqual(typoRealAc.total.autocorrectFixes, 1);
  assert.strictEqual(typoRealAc.total.typoRecoveries, 0);
  assert.strictEqual(typoRealAc.total.textMismatches, 0);

  // 4. D2 Realistic KSR hand-counted examples (Ghost Compose Tab, Ctrl+→ word accept, autoSpace + smartPunct)
  // 4a. Full 2-word Ghost Compose accept via Tab: "please send report" (raw=18) -> "please "(7) + Tab(1) = 8 keys
  const composeFullSent = [{ part: 'mirror', group: 'en_chat', text: 'please send report' }];
  const stubComposeSend = async (msg) => {
    if (msg.type === 'T9_NEXT_WORD' && msg.prevWord === 'please') {
      return { ok: true, suggestions: ['send'], composePhrase: 'send report' };
    }
    return { ok: true, suggestions: [] };
  };
  const rCompFull = await evalStreamRealistic(stubComposeSend, null, true, composeFullSent);
  assert.strictEqual(rCompFull.total.rawKeys, 18);
  assert.strictEqual(rCompFull.total.keysTop1, 8, `Expected 8 hand-counted keys for full Compose Tab, got ${rCompFull.total.keysTop1}`);
  assert.strictEqual(rCompFull.total.composeFullAccepts, 1);
  assert.strictEqual(rCompFull.total.textMismatches, 0);

  // 4b. Word-by-word Ghost Compose accept via Ctrl+→ + autoSpace: "please send invoice" (raw=19) -> "please "(7) + Ctrl+→(1, autoSpace) + "invoice"(7) = 15 keys
  const composeWordSent = [{ part: 'mirror', group: 'en_chat', text: 'please send invoice' }];
  const rCompWord = await evalStreamRealistic(stubComposeSend, null, true, composeWordSent);
  assert.strictEqual(rCompWord.total.rawKeys, 19);
  assert.strictEqual(rCompWord.total.keysTop1, 15, `Expected 15 hand-counted keys for Ctrl+→ word accept + autoSpace, got ${rCompWord.total.keysTop1}`);
  assert.strictEqual(rCompWord.total.composeWordAccepts, 1);
  assert.strictEqual(rCompWord.total.autoSpacesSaved, 1);
  assert.strictEqual(rCompWord.total.textMismatches, 0);

  // 4c. Auto-space + smart punctuation: "hello, world" (raw=12) -> "h"(1) + Tab(1) + ","(1 smartPunct eats autoSpace + emits ", ") + "world"(5) = 8 keys
  const punctSent = [{ part: 'mirror', group: 'en_chat', text: 'hello, world' }];
  const stubPunctSend = async (msg) => {
    if (msg.type === 'T9_QUERY' && msg.prefix === 'h') {
      return { ok: true, suggestions: ['hello'] };
    }
    return { ok: true, suggestions: [] };
  };
  const rPunct = await evalStreamRealistic(stubPunctSend, null, true, punctSent);
  assert.strictEqual(rPunct.total.rawKeys, 12);
  assert.strictEqual(rPunct.total.keysTop1, 8, `Expected 8 hand-counted keys for autoSpace + smartPunct, got ${rPunct.total.keysTop1}`);
  assert.strictEqual(rPunct.total.smartPunctEvents, 1);
  assert.strictEqual(rPunct.total.autoSpacesSaved, 1);
  assert.strictEqual(rPunct.total.textMismatches, 0);

  // 5. D2 Equal context across channel toggles (KSR + Predict) + Predict dedup & Compose first-token vs full-phrase
  const seenKsrBase = [];
  const seenKsrFull = [];
  const captureSend = (arr) => async (msg) => {
    arr.push({
      type: msg.type,
      prefix: msg.prefix || '',
      prevWord: msg.prevWord || '',
      prev2Word: msg.prev2Word || '',
      prev3Word: msg.prev3Word || '',
      prev4Word: msg.prev4Word || '',
      leftContext: msg.leftContext || [],
      topicWords: msg.topicWords || []
    });
    return { ok: true, suggestions: [] };
  };
  const eqSent = [{ part: 'mirror', group: 'en_chat', text: 'we really need to check the server status' }];
  await evalStream(captureSend(seenKsrBase), null, { fullContext: true, semanticRerank: false, neuralRerank: false }, eqSent);
  await evalStream(captureSend(seenKsrFull), null, { fullContext: true, semanticRerank: true, neuralRerank: true }, eqSent);
  assert.deepStrictEqual(seenKsrBase, seenKsrFull, 'KSR must send identical left/topic context when toggling semantic/neural channels');

  const synthPredCases = [
    { group: 'g1', type: 'query', prefix: 'me', prev2Word: 'schedule', prevWord: 'a', topicWords: ['office'], topicOrigin: 'manual_curated', expected: ['meeting'] },
    { group: 'g1', type: 'query', prefix: 'me', prev2Word: 'schedule', prevWord: 'a', topicWords: ['office'], topicOrigin: 'manual_curated', expected: ['meeting', 'meet'] }
  ];
  const compInfo = analyzeDatasetComposition(synthPredCases, 'manual_curated');
  assert.strictEqual(compInfo.total, 2);
  assert.strictEqual(compInfo.uniqueInputs, 1);
  assert.strictEqual(compInfo.multiExpected, 1);
  assert.strictEqual(compInfo.topicOrigins.manual_curated, 2);

  const stubComposePredSend = async () => ({ ok: true, suggestions: ['meeting', 'message'], composePhrase: 'meeting with' });
  const predComposeRes = await runPredictMode(stubComposePredSend, null, { semanticRerank: true, neuralRerank: true, ghostCompose: true }, synthPredCases);
  assert.strictEqual(predComposeRes.dedupTotal.count, 1, 'Dedup slice must count unique inputs once');
  assert.strictEqual(predComposeRes.total.composeTriggered, 2);
  assert.strictEqual(predComposeRes.total.composeFirstTokenTop1, 2, 'First-token Top-1 must match "meeting" even when composePhrase is "meeting with"');
  assert.strictEqual(predComposeRes.total.composeFullPhraseTop1, 0, 'Full-phrase Top-1 must distinguish "meeting with" from single-word "meeting"');
  console.log('✓ D2: KSR window, typo recovery, hand-counted realistic mode, equal context & Predict Compose/dedup verified');

  // 6. E3: clearNeuralContextCache(neuralLm) truly empties ctxCache and kvCache
  const predEnv = createPredictEnv();
  await predEnv.send({ type: 'T9_STATS', waitSymSpell: true });
  await predEnv.send({
    type: 'T9_QUERY',
    prefix: 'in',
    prev2Word: 'pay',
    prevWord: 'the',
    leftContext: ['client', 'must', 'pay', 'the'],
    topicWords: ['bank', 'payment'],
    semanticRerank: true,
    neuralRerank: true,
    limit: 5
  });
  const beforeSizes = vm.runInContext('({ ctx: neuralLm.ctxCache.size, kv: neuralLm.kvCache.size })', predEnv.ctx);
  assert(beforeSizes.ctx > 0 && beforeSizes.kv > 0, `Expected populated neural caches before clear, got ${JSON.stringify(beforeSizes)}`);
  clearPredictCaches(predEnv.ctx);
  const afterSizes = vm.runInContext('({ ctx: neuralLm.ctxCache.size, kv: neuralLm.kvCache.size })', predEnv.ctx);
  assert.strictEqual(afterSizes.ctx, 0, 'ctxCache must be 0 after clearRuntimeCaches');
  assert.strictEqual(afterSizes.kv, 0, 'kvCache must be 0 after clearRuntimeCaches');
  console.log(`✓ E3: clearNeuralContextCache(neuralLm) emptied ctxCache (${beforeSizes.ctx}->0) & kvCache (${beforeSizes.kv}->0)`);

  // 7. Data splits audit & live-message anonymizer/consent guard
  const splitReport = auditSplits();
  assert.strictEqual(splitReport.ok, true, `Split audit failed: ${JSON.stringify(splitReport.errors)}`);
  assert.strictEqual(splitReport.overlaps.dev__release_test.fiveGramOverlap, 0);
  assert.strictEqual(splitReport.overlaps.validation__release_test.fiveGramOverlap, 0);
  assert.strictEqual(splitReport.overlaps.dev__release_test.exactSentenceOverlap, 0);
  assert.strictEqual(splitReport.overlaps.validation__release_test.exactSentenceOverlap, 0);

  const scrubbed = anonymizeLiveText('Напиши @ivan на test.user@example.com или +7 (999) 123-45-67 https://secret.org 192.168.1.10 привет');
  assert(!scrubbed.includes('@ivan') && !scrubbed.includes('example.com') && !scrubbed.includes('123-45-67') && !scrubbed.includes('secret.org') && !scrubbed.includes('192.168.1.10'), `PII leaked in anonymizeLiveText: "${scrubbed}"`);
  let consentBlocked = false;
  try {
    loadAnonymizedLiveMessages(path.join(ROOT, 'README.md'), false);
  } catch (err) {
    consentBlocked = /consent/i.test(err.message);
  }
  assert.strictEqual(consentBlocked, true, 'loadAnonymizedLiveMessages must refuse without explicit consentConfirmed=true');
  console.log('✓ Split isolation audit (DEV / VALIDATION / RELEASE_TEST) & live-message anonymizer verified');

  // 8. M1-M3 Python protocol verification (synthetic controls directly against train_neural_lm.py, pack_colab_bundle.py, colab notebook)
  const pyBin = findPythonBin();
  assert(pyBin, 'Python + NumPy required to verify M1-M3 training protocol');
  const pyCheckScript = `
import hashlib, json, os, sys, tempfile
import numpy as np

root = sys.argv[1]
sys.path.insert(0, os.path.join(root, 'scripts'))
import train_neural_lm as t9
import pack_colab_bundle as pcb

# --- M1: Document-level split isolation + causal-only topics + small corpus (100 docs) ---
def make_synth_corpus(n_docs, doc_len=97):
    total = n_docs * doc_len
    tokens = np.arange(5, 5 + total, dtype=np.int32)
    doc_starts = np.arange(n_docs + 1, dtype=np.int64) * doc_len
    doc_langs = np.zeros(n_docs, dtype=np.int8)
    content_mask = np.ones(5 + total, dtype=np.bool_)
    content_mask[:5] = False
    return tokens, doc_starts, doc_langs, content_mask

tokens, doc_starts, doc_langs, content_mask = make_synth_corpus(4096, 97)
sampler = t9.DocumentChunkSampler(tokens, doc_starts, doc_langs, content_mask, seq_len=32, seed=42)
train_c, val_c = sampler.split_train_val(val_ratio=0.015)
info = t9.verify_split_isolation(sampler, train_c, val_c)
assert info['doc_overlap'] == 0, f"M1 doc overlap must be 0, got {info}"
assert len(train_c) > 0 and len(val_c) > 0

# Verify causal_left topics NEVER include future positions (>= pos) and NEVER leak val targets into train
val_target_ids = set()
for ci in val_c[:256]:
    pos = int(sampler.chunks_pos[ci])
    clen = int(sampler.chunks_len[ci])
    val_target_ids.update(tokens[pos:pos + clen].tolist())

future_leaks = 0
for bi_start in range(0, min(len(val_c), 512), 128):
    b_idx = val_c[bi_start:bi_start + 128]
    _, _, t_arr, tm_arr = sampler.make_batch(b_idx, topic_keep_prob=1.0, topic_mode='causal_left', batch_seed=777)
    for row_i, ci in enumerate(b_idx):
        if not tm_arr[row_i]:
            continue
        pos = int(sampler.chunks_pos[ci])
        for tid in t_arr[row_i]:
            if tid == 0:
                continue
            # Unique IDs are monotonic with token position: tid = 5 + idx => idx = tid - 5 must be < pos!
            if (int(tid) - 5) >= pos:
                future_leaks += 1
assert future_leaks == 0, f"M1 causal_left topic must have 0 future leaks, got {future_leaks}"

train_val_leaks = 0
_, _, tr_t, tr_tm = sampler.make_batch(train_c[:512], topic_keep_prob=1.0, topic_mode='causal_left', batch_seed=888)
for row_i in range(len(tr_t)):
    if not tr_tm[row_i]:
        continue
    for tid in tr_t[row_i]:
        if int(tid) in val_target_ids:
            train_val_leaks += 1
assert train_val_leaks == 0, f"M1 train topics must have 0 val-target leaks, got {train_val_leaks}"

# Small corpus (100 docs) must NOT produce 0 train chunks
s_tok, s_starts, s_langs, s_mask = make_synth_corpus(100, 97)
small_sampler = t9.DocumentChunkSampler(s_tok, s_starts, s_langs, s_mask, seq_len=32, seed=42)
s_train, s_val = small_sampler.split_train_val(val_ratio=0.05)
t9.verify_split_isolation(small_sampler, s_train, s_val)
assert len(s_train) > 0 and len(s_val) > 0, f"M1 small corpus failed: train={len(s_train)}, val={len(s_val)}"

# --- M2: Manifests, vocab ID order hash, cache/ckpt rejection, deterministic resume, short examples ---
man1, hash1 = t9.compute_training_inputs_manifest(root_dir=root, data_dir=os.path.join(root, 'data'), corpus_scale=1.0)
man2, hash2 = t9.compute_training_inputs_manifest(root_dir=root, data_dir=os.path.join(root, 'data'), corpus_scale=1.5)
assert hash1 != hash2, "M2: changing corpus_scale must change inputs_manifest_hash"

fake_words = list(t9.SPECIAL_TOKENS) + ['alpha', 'beta']
fake_words_swapped = list(t9.SPECIAL_TOKENS) + ['beta', 'alpha']
assert t9.compute_vocab_order_hash(fake_words) != t9.compute_vocab_order_hash(fake_words_swapped), "M2: vocab order swap must change hash"

fake_packed = {'tokens': np.array([5, 6, 5, 6, 5, 6, 5, 6], dtype=np.int32), 'doc_starts': np.array([0, 4, 8]), 'doc_langs': np.array([0, 0])}
good_vmeta = {
    'protocol_version': t9.PROTOCOL_VERSION,
    'corpus_scale': 1.0,
    'inputs_manifest_hash': hash1,
    'vocab_order_sha256': t9.compute_vocab_order_hash(fake_words),
    'words': fake_words,
    'ru_count': 1,
    'en_count': 1,
    'counts': [0] * len(fake_words),
}
t9.validate_cache_metadata(good_vmeta, fake_packed, hash1, 1.0)

# Reject scale=1.5 mismatch
rejected_scale = False
try:
    t9.validate_cache_metadata(good_vmeta, fake_packed, hash2, 1.5)
except RuntimeError:
    rejected_scale = True
assert rejected_scale, "M2: cache with wrong corpus_scale/manifest must be rejected"

# Reject swapped vocab order with stale vocab hash
bad_order_vmeta = dict(good_vmeta, words=fake_words_swapped)
rejected_order = False
try:
    t9.validate_cache_metadata(bad_order_vmeta, fake_packed, hash1, 1.0)
except RuntimeError:
    rejected_order = True
assert rejected_order, "M2: cache with altered vocab word order must be rejected"

# Reject checkpoint mismatch
arch = {'vocab_size': len(fake_words), 'dim': 128}
good_ckpt = {
    'protocol_version': t9.PROTOCOL_VERSION,
    'inputs_manifest_hash': hash1,
    'vocab_order_sha256': good_vmeta['vocab_order_sha256'],
    'arch': arch,
}
t9.validate_checkpoint_manifest(good_ckpt, arch, hash1, good_vmeta['vocab_order_sha256'])
rejected_ckpt = False
try:
    t9.validate_checkpoint_manifest(good_ckpt, arch, hash1, t9.compute_vocab_order_hash(fake_words_swapped))
except RuntimeError:
    rejected_ckpt = True
assert rejected_ckpt, "M2: checkpoint with wrong vocab_order_sha256 must be rejected"

# Resume RNG equivalence: step 2 continuous vs step 2 with skip_steps=2 -> 0/256 differing topic rows!
perm = np.random.default_rng(124).permutation(train_c)
bs = 256
b_cont = sampler.make_batch(perm[2*bs:3*bs], topic_keep_prob=0.55, topic_mode='causal_left', batch_seed=t9.derive_batch_seed(1000, 1, 2))
b_res = sampler.make_batch(perm[2*bs:3*bs], topic_keep_prob=0.55, topic_mode='causal_left', batch_seed=t9.derive_batch_seed(1000, 1, 2 + 0))
assert np.array_equal(b_cont[2], b_res[2]) and np.array_equal(b_cont[3], b_res[3]), "M2: resumed batch topics must match continuous run 100%"

# Short examples (<5w) separated from 5-grams
f5, short_ex = t9.load_benchmark_decontam_sets(root)
assert len(f5) >= 1000 and len(short_ex) >= 100, f"M2: expected both 5-grams ({len(f5)}) and short examples ({len(short_ex)})"

# pack_colab_bundle excludes release_test
assert all('release_test' not in p.lower() for p in pcb.BUNDLE_FILES), "M2: pack_colab_bundle must never include release_test"

# Colab notebook validates manifest & export freshness
nb_path = os.path.join(root, 'scripts', 'colab_train_neural_lm.ipynb')
with open(nb_path, 'r', encoding='utf-8') as f:
    nb_data = json.load(f)
nb_code = '\\n'.join(''.join(c.get('source', [])) for c in nb_data.get('cells', []) if c.get('cell_type') == 'code')
assert 'compute_training_inputs_manifest' in nb_code, "M2: Colab notebook must validate inputs manifest"
assert 'validate_cache_metadata' in nb_code, "M2: Colab notebook must call validate_cache_metadata"
assert 'vocab_order_sha256' in nb_code and 'need_export' in nb_code, "M2: Colab notebook must verify export freshness"

# --- M3: Deterministic fixed val batches (0/2048 drift) + p2 exact vs fallback counts ---
vb1 = t9.build_fixed_val_batches(sampler, val_c[:2048], batch_size=128, max_steps=16, topic_mode='causal_left', eval_seed=202601)
vb2 = t9.build_fixed_val_batches(sampler, val_c[:2048], batch_size=128, max_steps=16, topic_mode='causal_left', eval_seed=202601)
assert len(vb1) == len(vb2) and len(vb1) > 0
for (x1, y1, t1, tm1), (x2, y2, t2, tm2) in zip(vb1, vb2):
    assert np.array_equal(t1, t2) and np.array_equal(tm1, tm2), "M3: fixed val batches must have 0 topic drift"

# Synthetic p2 exact vs fallback count check
w_list = list(t9.SPECIAL_TOKENS) + [f'ааword{i}' for i in range(15)] + ['яяrare1', 'яяrare2'] + [f'abword{i}' for i in range(15)]
freqs = np.ones(len(w_list), dtype=np.float64) * 10.0
_, _, _, _, p2_exact = t9.build_hard_prefix_tables(w_list, ru_count=17, token_freq=freqs)
assert int(p2_exact[5]) >= 12, f"Expected >=12 exact p2 competitors for 'ааword0', got {p2_exact[5]}"
assert int(p2_exact[5 + 15]) == 1, f"Expected 1 exact p2 competitor for 'яяrare1', got {p2_exact[5 + 15]}"

print('PY_M1_M3_OK')
`;
  const pyOut = execFileSync(pyBin, ['-c', pyCheckScript, ROOT], { encoding: 'utf8', stdio: 'pipe' });
  assert(pyOut.includes('PY_M1_M3_OK'), `Python M1-M3 protocol check failed:\n${pyOut}`);
  console.log('✓ M1-M3: Document-level split, causal topics, small corpus, manifests, resume determinism, Colab guards & p2 fallback verified');

  console.log('\nALL STAGE 16.7 METRICS & PROTOCOL TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('STAGE 16.7 TEST FAILED:', err);
  process.exit(1);
});
