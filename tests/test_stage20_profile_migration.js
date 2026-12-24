'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const { createResourceFingerprint } = require('../build.js');
const { createProfileEnv, loadSources, mountOptionsPage } = require('./test_profile_privacy_rollback');
const { confirmPrivacyExport } = require('./helpers/confirm_privacy_export');
const { waitUntil, clone, MockEvent } = require('./helpers/mock_env');
const sources = loadSources(process.argv[2] || path.resolve(__dirname, '..'));
const now = Date.now();
const legacy = {
  enabled: false, theme: 'dark', popupLayout: 'vertical', disabledSites: ['private.example'],
  smartRussianCommas: false, autoYo: false, acceptWithTab: false, acceptWithEnter: true,
  acceptWithDigits: true, storeOriginalWords: false,
  userDict: { synthetic: { word: 'synthetic', count: 3, source: 'manual', addedAt: now } },
  ignoredWords: { skipped: { word: 'skipped', addedAt: now } },
  userBoosts: { synthetic: 2 }, userBoostTimestamps: { synthetic: now },
  userBigrams: [['one', 'two', 4, now]], userTrigrams: [['one', 'two', 'three', 3, now]],
  typingStats: { totalCharsSaved: 45 }, unknownCounts: { token: 1 },
  autocorrectLog: [{ id: 'legacy', original: 'wrod', replaced: 'word', timestamp: now }],
  futureKey: { keep: true }
};
const expected = { yoMode: 'smart', acceptKey: 'enter', digitSelectionMode: 'digits',
  punctuationMode: 'off', enabled: false, popupLayout: 'vertical', theme: 'dark' };
const make = (seed = legacy, opts) => createProfileEnv(sources, seed, {pending:true,...opts});
const evaluate = (env, expr) => vm.runInContext(expr, env.bgCtx);
function includes(actual, subset) {
  for (const [key, value] of Object.entries(subset)) assert.deepEqual(clone(actual[key]), value, key);
}

test('install fills defaults, update keeps overrides and repeats without writes', async () => {
  const clean = make({});
  await clean.install({ reason: 'install' });
  includes(clean.storageData, clone(evaluate(clean, 'SETTINGS_MOD.mergeSettings({})')));
  const env = make();
  await env.install();
  includes(env.storageData, { ...legacy, ...expected });
  const snapshot = clone(env.storageData);
  const local = env.bgCtx.chrome.storage.local;
  const set = local.set;
  const writes = [];
  local.set = (patch, cb) => { writes.push(Object.keys(patch)); return set(patch, cb); };
  await env.install();
  assert.deepEqual(env.storageData, snapshot);
  assert.deepEqual(writes, []);
  const modern = make({ ...legacy, acceptKey: 'both', yoMode: 'off', digitSelectionMode: 'alt_digits' });
  await modern.install();
  includes(modern.storageData, { acceptKey: 'both', yoMode: 'off', digitSelectionMode: 'alt_digits' });
});

test('cold start before update honors old aliases and explicit layout', async () => {
  const env = make();
  await evaluate(env, 'loadUserData()');
  includes(env.storageData, legacy);
  includes(evaluate(env, 'bgSettings'), expected);
  await env.install();
  includes(env.storageData, { ...legacy, ...expected });
});

for (const fault of ['lastError', 'partial', 'undefined']) {
  test('failed install read never overwrites settings: ' + fault, async () => {
    const env = make();
    const { runtime, storage } = env.bgCtx.chrome;
    storage.local.get = (_, cb) => {
      if (fault === 'lastError') runtime.lastError = { message: 'read failed' };
      cb(fault === 'undefined' ? undefined : { theme: 'dark' });
      runtime.lastError = null;
    };
    await env.install();
    assert.deepEqual(env.storageData, legacy);
  });
}

test('partial write and failed verification recover on repeated update', async () => {
  const env = make();
  const local = env.bgCtx.chrome.storage.local;
  const set = local.set;
  const warnings = [];
  env.bgCtx.console = { ...console, warn: message => warnings.push(message) };
  local.set = (patch, cb) => set({ yoMode: patch.yoMode }, cb);
  await env.install();
  assert.deepEqual(env.storageData, { ...legacy, yoMode: 'smart' });
  assert.equal(warnings.length, 1, 'readback must detect an incomplete write');
  local.set = set;
  env.faultState.failSetMessage = 'quota';
  await env.install();
  assert.deepEqual(env.storageData, { ...legacy, yoMode: 'smart' });
  assert.equal(warnings.length, 2);
  env.faultState.failSetMessage = null;
  await env.install();
  assert.equal(warnings.length, 2);
  includes(env.storageData, { ...legacy, ...expected });
});

test('failed startup read rejects and retries with storage disabled', async () => {
  const env = make();
  const { runtime, storage } = env.bgCtx.chrome;
  const get = storage.local.get;
  storage.local.get = (_, cb) => {
    runtime.lastError = { message: 'unavailable' };
    cb({});
    runtime.lastError = null;
  };
  await assert.rejects(evaluate(env, 'loadUserData()'));
  assert.deepEqual(env.storageData, legacy);
  storage.local.get = get;
  await evaluate(env, 'loadUserData()');
  assert.equal(evaluate(env, 'bgStoreOriginalWords'), false);
});

test('stale snapshots are bypassed, private and opt-out words never survive restart', async () => {
  const stale = ['v100-1:en=data/en_dict.txt.gz', 'ngrams:v199-1', 'ru-morph:v103-1', 'neural-lm:v199-1',
    'ngrams:v200-1', 'ru-morph:v104-1', 'neural-lm:v200-1', 'v100-2:en=data/en_dict.txt.gz'];
  const sharedIdbStore = new Map(stale.map(cacheKey => [cacheKey, { cacheKey, stale: true }]));
  const seed = { ...legacy, enabled: true, enabledLanguages: ['en'] };
  const env = make(seed, { sharedIdbStore });
  env.faultState.idbReads = [];
  await env.install();
  await evaluate(env, 'ensureReady()');
  includes(env.storageData, seed);
  assert.equal(evaluate(env, 'userDictEntries[0].word'), 'synthetic');
  assert(evaluate(env, 'isIgnoredWord("skipped")'));
  const loaded = evaluate(env, '({ userDict, ignoredWords, userBoosts, userBigrams: serializeBigrams(), userTrigrams: serializeTrigrams() })');
  for (const key of Object.keys(loaded)) assert.deepEqual(clone(loaded[key]), seed[key]);
  assert.equal(evaluate(env, 'typingStats.totalCharsSaved'), 45);
  assert.equal(evaluate(env, 'autocorrectLog[0].original'), 'wrod');
  const { files } = createResourceFingerprint(process.argv[2] || path.resolve(__dirname, '..'));
  const current = [`ngrams:v200-1:sha256:${files['data/ngrams.bin.gz']}`,
    `ru-morph:v104-1:sha256:${files['data/ru_morph.bin.gz']}`,
    `neural-lm:v200-1:sha256:${files['data/neural_lm.bin.gz']}`,
    `v100-2:sha256:${files['data/modern_dict.json']}:${files['languages.js']}:${files['engine.js']}:en=data/en_dict.txt.gz@${files['data/en_dict.txt.gz']}`];
  for (const key of current) assert(env.faultState.idbReads.includes(key), key);
  for (const key of stale) assert(!env.faultState.idbReads.includes(key), key);
  assert(await waitUntil(() => sharedIdbStore.has(current[3]), 5000));
  const select = (incognito, word) => env.sendFrom({ tab: { id: 8, incognito }, url: 'https://test.example/' },
    { type: 'T9_RECORD_SELECTION', word, prevWord: 'one', prev2Word: 'zero', acceptedSuggestion: true });
  assert.equal((await select(false, 'beforechoice')).reason, 'disclosure_required');
  const basic = await env.sendOptions(require('./helpers/disclosure').choose('basic'));
  assert(basic.ok);
  assert.equal((await select(false, 'nostoretoken')).ok, true);
  assert.deepEqual(clone(evaluate(env, 'userBoosts')), seed.userBoosts);
  assert((await env.sendOptions(require('./helpers/disclosure').choose('personal', basic.expected))).ok);
  assert.equal(evaluate(env, 'bgStoreOriginalWords'), true);
  assert.equal((await select(true, 'privatetoken')).skipped, 'incognito');
  const temporary = await env.sendFrom({ tab: { id: 8, incognito: true }, url: 'https://test.example/' },
    { type: 'T9_IGNORED_ADD', word: 'privateexception' });
  assert.equal(temporary.temporary, true);
  assert.deepEqual(clone(evaluate(env, 'serializeTrigrams()')), seed.userTrigrams);
  await env.install();
  const restart = make(env.storageData, { sharedIdbStore });
  await evaluate(restart, 'Promise.all([loadUserData(), loadCorpusNgrams()])');
  assert.equal(evaluate(restart, 'corpusNgramsFromCache'), true);
  assert.deepEqual(clone(evaluate(restart, 'userBoosts')), seed.userBoosts);
  assert.equal(evaluate(restart, 'isIgnoredWord("privateexception")'), false);
  assert.deepEqual(restart.storageData.ignoredWords, seed.ignoredWords);
  assert.doesNotMatch(JSON.stringify(restart.storageData), /nostoretoken|privatetoken|privateexception/);
});

test('migrated profile: export, settings reset, import and confirmed full reset', async () => {
  const env = make();
  await env.install();
  await env.sendOptions({ type: 'T9_STATS', waitSymSpell: true });
  const ui = mountOptionsPage(env, sources);
  const el = id => ui.optDoc.getElementById(id);
  const feedback = (id, message) => waitUntil(() => el(id).textContent.includes(message), 3000);
  assert(await feedback('word-storage-status', 'Подтверждено'));
  confirmPrivacyExport(ui.optDoc);
  assert(await feedback('backup-feedback', 'Запрошено скачивание'));
  const json = await ui.getLastExportedText();
  const { data, schemaVersion } = JSON.parse(json);
  assert.equal(schemaVersion, 2);
  includes(data.settings, expected);
  assert(!('storeOriginalWords' in data.settings || 'storeOriginalWords' in data));
  assert(!('autocorrectLog' in data));
  for (const key of ['userDict', 'ignoredWords', 'userBigrams', 'userTrigrams', 'userBoostTimestamps']) {
    assert.deepEqual(data[key], legacy[key], key);
  }
  el('btn-reset-settings').click();
  assert(await feedback('reset-feedback', 'Настройки сброшены'));
  includes(env.storageData, { ...legacy, enabled: true, popupLayout: 'ghost', theme: 'auto', smartRussianCommas: true });
  const input = el('input-import-json');
  input.files = [{ size: json.length, text: async () => json }];
  input.dispatchEvent(new MockEvent('change', { bubbles: true }));
  assert(await feedback('backup-feedback', 'Импорт успешен'));
  includes(env.storageData, { ...expected, storeOriginalWords: false, autocorrectLog: legacy.autocorrectLog });
  el('btn-reset-all').click();
  assert.equal(env.storageData.storeOriginalWords, false);
  el('btn-reset-all').click();
  assert(await feedback('reset-feedback', 'Выполнен полный сброс'));
  includes(env.storageData, { userDict: {}, ignoredWords: {}, userBigrams: [], userTrigrams: [],
    autocorrectLog: [], storeOriginalWords: false, disabledSites: [] });
  assert(!('autoYo' in env.storageData));
  assert(!('futureKey' in env.storageData));
  assert.equal(env.faultState.idbStore.size, 0);
});

test('late install read cannot restore pre-reset settings', async () => {
  const env = make();
  const local = env.bgCtx.chrome.storage.local;
  const get = local.get;
  let resume;
  local.get = (keys, callback) => {
    get(keys, snapshot => { resume = () => callback(snapshot); });
  };
  const pending = evaluate(env, 'migrateInstalledSettings()');
  local.get = get;
  assert.equal(typeof resume, 'function');
  await evaluate(env, 'performFullReset()');
  const reset = clone(env.storageData);
  resume();
  await assert.rejects(pending, /superseded/);
  await evaluate(env, 'waitForProfileStorageWrites()');
  assert.deepEqual(env.storageData, reset);
  assert.equal(reset.storeOriginalWords, false);
  assert.equal(reset.enabled, true);
});

test('unavailable IndexedDB falls back to packaged corpus without changing personal n-grams', async () => {
  const env = make();
  env.faultState.failIdbOpen = true;
  await env.install();
  await evaluate(env, 'Promise.all([loadUserData(), loadCorpusNgrams()])');
  assert(evaluate(env, 'corpusNgrams.biKeyCount > 0 && !corpusNgramsFromCache'));
  assert.deepEqual(clone(evaluate(env, 'serializeBigrams()')), legacy.userBigrams);
  assert.deepEqual(clone(evaluate(env, 'serializeTrigrams()')), legacy.userTrigrams);
  includes(env.storageData, { ...legacy, ...expected });
});

test('delayed migration read cannot overwrite newer choices from two options contexts', async () => {
  const env = make();
  const local = env.bgCtx.chrome.storage.local;
  const get = local.get;
  let resume;
  local.get = (keys, callback) => {
    get(keys, snapshot => { resume = () => callback(snapshot); });
  };
  const pending = evaluate(env, 'migrateInstalledSettings()');
  local.get = get;
  const other = env.makeChrome(false, { url: 'chrome-extension://test-ext-id/options.html' });
  await env.optionsClient.storage.local.set({ acceptKey: 'both' });
  await other.storage.local.set({ yoMode: 'off' });
  includes(env.storageData, { acceptKey: 'both', yoMode: 'off' });
  resume();
  await pending;
  includes(env.storageData, { ...legacy, ...expected, acceptKey: 'both', yoMode: 'off' });
});

test('a second concurrent edit cancels migration without a stale write and the next update recovers', async () => {
  const env = make();
  const local = env.bgCtx.chrome.storage.local;
  const get = local.get;
  let reads = 0;
  local.get = (keys, callback) => get(keys, snapshot => {
    const choice = ++reads === 1 ? { acceptKey: 'both' } : { yoMode: 'off' };
    env.optionsClient.storage.local.set(choice).then(() => callback(snapshot));
  });
  await assert.rejects(evaluate(env, 'migrateInstalledSettings()'), /superseded/);
  assert.equal(reads, 2);
  const choices = { acceptKey: 'both', yoMode: 'off' };
  assert.deepEqual(env.storageData, { ...legacy, ...choices });
  local.get = get;
  await env.install();
  includes(env.storageData, { ...legacy, ...expected, ...choices });
});

test('failed verification read reports an error and retry does not rewrite a complete profile', async () => {
  const env = make();
  const { runtime, storage } = env.bgCtx.chrome;
  const local = storage.local;
  const get = local.get;
  let reads = 0;
  local.get = (keys, callback) => {
    if (++reads === 1) return get(keys, callback);
    runtime.lastError = { message: 'synthetic readback error' };
    callback(undefined);
    runtime.lastError = null;
  };
  await assert.rejects(evaluate(env, 'migrateInstalledSettings()'), /read failed/);
  assert.equal(reads, 2);
  includes(env.storageData, { ...legacy, ...expected });
  const snapshot = clone(env.storageData);
  local.get = get;
  local.set = () => { throw Error('unexpected retry write'); };
  await evaluate(env, 'migrateInstalledSettings()');
  assert.deepEqual(env.storageData, snapshot);
});
