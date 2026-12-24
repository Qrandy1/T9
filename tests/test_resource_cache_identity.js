'use strict';

// Synthetic identity/IDB envelope regressions. Real package-byte parsing and
// upgrade behavior are separately verified by Firefox smoke, not mocked here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const vm = require('node:vm');
const { fingerprintFromHashes, renderResourceFingerprintLine } = require('../build.js');
const { createProfileEnv, loadSources } = require('./test_profile_privacy_rollback');
const sources = loadSources(process.argv[2] || path.resolve(__dirname, '..'));
const legacyKeys = ['ngrams:v200-1', 'ru-morph:v104-1', 'neural-lm:v200-1', 'v100-2:en=data/en_dict.txt.gz'];
const schemas = ['ngrams-v200-1', 'ru-morph-v104-1', 'neural-lm-v200-1', 'v100-2'];
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const syntheticFingerprint = (changed = []) => fingerprintFromHashes(rel => sha(`${rel}:${changed.includes(rel) ? 'revision-b' : 'revision-a'}`));
function envFor(fingerprint, idb = new Map(), personal = { userDict: { synthetic: { word:'synthetic', count:1 } }, theme:'dark' }) {
  const line = fingerprint ? renderResourceFingerprintLine(fingerprint) : '// deliberately absent identity';
  const background = sources['background.js'].replace(/^const T9_RESOURCE_FINGERPRINT = .*;$/m, line);
  assert.notEqual(background, sources['background.js']);
  const env = createProfileEnv({ ...sources, 'background.js': background }, personal, { sharedIdbStore:idb });
  env.faultState.idbReads = [];
  return env;
}
const evalBg = (env, script) => vm.runInContext(script, env.bgCtx);
const keys = env => Array.from(evalBg(env, `[NGRAMS_CACHE_KEY, RU_MORPH_CACHE_KEY, NEURAL_LM_CACHE_KEY,
    indexResourceCacheKey(REGISTRY.getActiveLanguages(['en'])),
    indexResourceCacheKey(REGISTRY.getActiveLanguages(['ru'])),
    indexResourceCacheKey(REGISTRY.getActiveLanguages(['ru','en']))]`));
const actualRead = env => evalBg(env, `Promise.all([
  readNgramsCacheFromIDB(NGRAMS_CACHE_KEY), readRuMorphFromIDB(RU_MORPH_CACHE_KEY), readNeuralLmFromIDB(NEURAL_LM_CACHE_KEY),
  readIndexSnapshotFromIDB(indexResourceCacheKey(REGISTRY.getActiveLanguages(['en'])))])`);
const actualWrite = env => evalBg(env, `Promise.all([
  writeNgramsCacheToIDB(NGRAMS_CACHE_KEY, new Uint8Array(64).buffer, 10, storageResetEpoch),
  writeRuMorphToIDB(RU_MORPH_CACHE_KEY, new Uint8Array(64).buffer, 10, storageResetEpoch),
  writeNeuralLmToIDB(NEURAL_LM_CACHE_KEY, new Uint8Array(64).buffer, 10, storageResetEpoch),
  writeIndexSnapshotToIDB(indexResourceCacheKey(REGISTRY.getActiveLanguages(['en'])), {
    words:['synthetic'], sortedIndices:new Int32Array([0]), freqs:new Int32Array([10]), wordLangIdx:new Uint8Array([0]) }, storageResetEpoch)])`);
const bools = values => Array.from(values, Boolean);

test('exact per-file identity is deterministic and only dependent snapshots change', () => {
  const a = syntheticFingerprint();
  assert.deepEqual(a, syntheticFingerprint());
  const stable = keys(envFor(a));
  assert(stable.every(key => typeof key === 'string' && key.includes(':sha256:')));
  const changedIndices = changed => keys(envFor(syntheticFingerprint(changed))).flatMap((key,i) => key === stable[i] ? [] : [i]);
  assert.deepEqual(changedIndices(['data/ngrams.bin.gz']), [0]);
  assert.deepEqual(changedIndices(['data/ru_morph.bin.gz']), [1]);
  assert.deepEqual(changedIndices(['data/neural_lm.bin.gz']), [2]);
  assert.deepEqual(changedIndices(['data/en_dict.txt.gz']), [3,5]);
  assert.deepEqual(changedIndices(['data/ru_dict.txt.gz']), [4,5]);
  for (const resource of ['data/modern_dict.json','languages.js','engine.js']) assert.deepEqual(changedIndices([resource]), [3,4,5]);
  // Starter/slang resources are memory-only; their changes still affect the
  // aggregate metadata but do not invalidate unrelated persisted bytes.
  for (const resource of ['data/bigrams.json','data/starter_trigrams.json','data/slang_dict.json']) {
    assert.deepEqual(changedIndices([resource]), []);
    assert.notEqual(syntheticFingerprint([resource]).digest, a.digest);
  }
});

test('legacy records are inert; exact warm hits and selective upgraded misses preserve personal state', async () => {
  const idb = new Map(legacyKeys.map((key,i) => [key, { cacheKey:key, schema:schemas[i], buffer:new Uint8Array(64).buffer,
    words:['oldmarker'], sortedIndices:new Int32Array([0]), freqs:new Int32Array([10]), wordLangIdx:new Uint8Array([0]) }]));
  idb.set('unrelated-sentinel', { cacheKey:'unrelated-sentinel', keep:true });
  const a = envFor(syntheticFingerprint(), idb);
  const personal = JSON.parse(JSON.stringify(a.storageData));
  assert.deepEqual(bools(await actualRead(a)), [false,false,false,false]);
  assert.deepEqual(Array.from(a.faultState.idbReads).sort(), keys(a).slice(0,4).sort());
  assert.deepEqual(bools(await actualWrite(a)), [true,true,true,true]);
  for (const key of keys(a).slice(0,4)) assert.equal(idb.get(key).resourceCacheIdentity, key);
  const warm = envFor(syntheticFingerprint(), idb, personal);
  assert.deepEqual(bools(await actualRead(warm)), [true,true,true,true]);
  const b = envFor(syntheticFingerprint(['data/ru_morph.bin.gz','data/en_dict.txt.gz']), idb, personal);
  assert.deepEqual(bools(await actualRead(b)), [true,false,true,false]);
  assert.deepEqual(Array.from(b.faultState.idbReads).sort(), keys(b).slice(0,4).sort());
  assert.deepEqual(b.storageData, personal);
  for (const key of [...legacyKeys, ...keys(a).slice(0,4), 'unrelated-sentinel']) assert(idb.has(key), key);
  assert.equal(b.faultState.idbClearCount, 0);
  assert.deepEqual(bools(await actualWrite(b)), [true,true,true,true]);
  assert.deepEqual(bools(await actualRead(envFor(syntheticFingerprint(['data/ru_morph.bin.gz','data/en_dict.txt.gz']), idb, personal))), [true,true,true,true]);
});

test('mismatched and missing IDB record identity cannot masquerade under a current key', async () => {
  const env = envFor(syntheticFingerprint());
  assert.deepEqual(bools(await actualWrite(env)), [true,true,true,true]);
  const [ng,morph,neural,index] = keys(env);
  delete env.faultState.idbStore.get(ng).resourceCacheIdentity;
  env.faultState.idbStore.get(morph).resourceCacheIdentity = 'stale';
  env.faultState.idbStore.get(neural).schema = 'old-schema';
  env.faultState.idbStore.get(index).resourceCacheIdentity = 'old-fingerprint';
  assert.deepEqual(bools(await actualRead(env)), [false,false,false,false]);
});

test('missing or malformed embedded fingerprint disables IDB without touching legacy data', async () => {
  const malformed = syntheticFingerprint();
  delete malformed.files['data/neural_lm.bin.gz'];
  for (const fp of [null, malformed, { ...syntheticFingerprint(), digest:'bad' }]) {
    const idb = new Map([['unrelated-sentinel', { keep:true }]]);
    const env = envFor(fp,idb);
    assert.deepEqual(keys(env), [null,null,null,null,null,null]);
    assert.deepEqual(bools(await actualRead(env)), [false,false,false,false]);
    assert.deepEqual(bools(await actualWrite(env)), [false,false,false,false]);
    assert.deepEqual(env.faultState.idbReads, []);
    assert.deepEqual([...idb.keys()], ['unrelated-sentinel']);
  }
});

test('late cache writes retain full-reset epoch fencing', async () => {
  const env = envFor(syntheticFingerprint());
  const oldEpoch = evalBg(env, 'storageResetEpoch');
  evalBg(env, 'storageResetEpoch += 1');
  const results = await evalBg(env, `Promise.all([
    writeNgramsCacheToIDB(NGRAMS_CACHE_KEY, new Uint8Array(64).buffer, 10, ${oldEpoch}),
    writeRuMorphToIDB(RU_MORPH_CACHE_KEY, new Uint8Array(64).buffer, 10, ${oldEpoch}),
    writeNeuralLmToIDB(NEURAL_LM_CACHE_KEY, new Uint8Array(64).buffer, 10, ${oldEpoch}),
    writeIndexSnapshotToIDB(indexResourceCacheKey(REGISTRY.getActiveLanguages(['en'])), {}, ${oldEpoch})])`);
  assert.deepEqual(bools(results), [false,false,false,false]);
  assert.equal(env.faultState.idbStore.size,0);
});
