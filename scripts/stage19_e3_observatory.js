#!/usr/bin/env node
'use strict';

/**
 * Stage 19/E3 isolated performance observatory for the real Windows Chromium
 * MV3 extension. Run from the dedicated worktree after `node build.js chrome`.
 *
 *   node scripts/stage19_e3_observatory.js --runs 7
 *   node scripts/stage19_e3_observatory.js --runs 1 --memory-runs 1 --mode-runs 1
 *
 * It creates only disposable profiles under os.tmpdir(), never touches a normal
 * browser profile or personal data, does not alter dist/, src/, models,
 * dictionaries, thresholds, or known_failures, and writes JSON/CSV output.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const EXTENSION_DIR = path.join(ROOT, 'dist', 'chrome');
const B = require('./stage19_e3_browser');
const R = require('./stage19_e3_report');

function parseArgs(argv) {
  const args = {
    runs: 7,
    memoryRuns: 3,
    modeRuns: 3,
    outDir: path.join(ROOT, 'temp', 'stage19_e3'),
    allowPartial: false
  };
  for (const token of argv) {
    if (token.startsWith('--runs=')) args.runs = Math.max(1, Number(token.split('=')[1]) || 1);
    else if (token.startsWith('--memory-runs=')) args.memoryRuns = Math.max(1, Number(token.split('=')[1]) || 1);
    else if (token.startsWith('--mode-runs=')) args.modeRuns = Math.max(1, Number(token.split('=')[1]) || 1);
    else if (token.startsWith('--out-dir=')) args.outDir = path.resolve(token.slice('--out-dir='.length));
    else if (token === '--allow-partial') args.allowPartial = true;
  }
  return args;
}

const PRIMARY_QUERY = Object.freeze({ type: 'T9_QUERY', prefix: 'прив', limit: 5 });
const PRIMARY_EXPECTED = 'привет';

const WARM_CASES = Object.freeze([
  { id: 'q_priv', message: { type: 'T9_QUERY', prefix: 'прив', limit: 5 } },
  { id: 'q_prog', message: { type: 'T9_QUERY', prefix: 'прог', limit: 5 } },
  { id: 'q_hel', message: { type: 'T9_QUERY', prefix: 'hel', limit: 5 } },
  { id: 'q_wor', message: { type: 'T9_QUERY', prefix: 'wor', limit: 5 } },
  { id: 'q_ctx_ru', message: { type: 'T9_QUERY', prefix: 'ко', prevWord: 'сформировать', limit: 5 } },
  { id: 'q_ctx_en', message: { type: 'T9_QUERY', prefix: 're', prevWord: 'please', limit: 5 } },
  { id: 'a_priv', message: { type: 'T9_AUTOCORRECT', word: 'привеи' } },
  { id: 'a_thst', message: { type: 'T9_AUTOCORRECT', word: 'thst' } },
  { id: 'a_teh', message: { type: 'T9_AUTOCORRECT', word: 'teh' } },
  { id: 'a_ctx', message: { type: 'T9_AUTOCORRECT', word: 'привеи', prevWord: 'я' } }
]);

const PUNCTUATION_CASES = Object.freeze([
  { text: 'Если что звони', expected: 'Если что, звони' },
  { text: 'Он знал что делает', expected: 'Он знал, что делает' },
  { text: 'Привет ,как дела ?', expected: 'Привет, как дела?' },
  { text: 'Москва - столица России', expected: 'Москва — столица России' },
  { text: 'Я думаю что ты прав', expected: 'Я думаю, что ты прав' },
  { text: 'Мы пришли когда он ушёл', expected: 'Мы пришли, когда он ушёл' }
]);

const MODE_TOKENS = Object.freeze([
  'привеи',
  'мир',
  'прогресс',
  'проверка',
  'ошибка',
  'сервер',
  'разработка',
  'please',
  'report',
  'server',
  'hello',
  'world'
]);

const PUNCTUATION_BASE = {
  type: 'T9_FIX_SELECTION',
  allowTypos: false,
  allowLayout: false,
  autoYo: false,
  yoMode: 'off',
  minAutocorrectLength: 3,
  aggressiveness: 'normal',
  keyboardProximity: false,
  hyphenSupport: false,
  ignoreUppercase: true,
  ignoreWordsWithDigits: true,
  protectSlang: true,
  priorityLanguage: 'auto',
  layoutDirection: 'both',
  smartRussianCommas: true,
  typographySpaces: true,
  typographyQuotes: true,
  typographyEllipsis: true,
  typographyDash: true,
  typographyRanges: true,
  enabledLanguages: ['ru', 'en'],
  punctuationOnly: true
};

function responseCore(response) {
  if (!response || typeof response !== 'object') return String(response);
  const normalized = {
    ok: Boolean(response.ok),
    blocked: Boolean(response.blocked),
    reason: response.reason === undefined ? null : response.reason,
    suggestions: Array.isArray(response.suggestions) ? response.suggestions : null,
    autocorrect: response.autocorrect === undefined ? null : response.autocorrect,
    autocorrectReason: response.autocorrectReason === undefined ? null : response.autocorrectReason,
    replacePrevWord: Boolean(response.replacePrevWord),
    prevReplacement: response.prevReplacement === undefined ? null : response.prevReplacement,
    composePhrase: response.composePhrase === undefined ? null : response.composePhrase,
    composeWord2: response.composeWord2 === undefined ? null : response.composeWord2,
    fixedText: response.fixedText === undefined ? null : response.fixedText,
    changedCount: response.changedCount === undefined ? null : response.changedCount,
    edits: Array.isArray(response.edits) ? response.edits : null
  };
  return JSON.stringify(normalized);
}

function decodeResponseText(value) {
  return typeof value === 'string' ? value : '';
}

function addMeasurement(scenario, metric, unit, value, tags, repeat = 0) {
  if (!R.UNIT_SET.has(unit)) throw new Error(`Unknown unit ${unit}`);
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    throw new Error(`Non-finite measurement ${metric}=${value}`);
  }
  if (!scenario.measurements) scenario.measurements = [];
  scenario.measurements.push({
    metric,
    unit,
    value: numeric,
    tags: Object.assign({}, tags),
    repeat
  });
}

function addRunMeasurements(scenario, entries, tags, repeat) {
  for (const [metric, unit, value] of entries) {
    if (value !== null && value !== undefined && Number.isFinite(Number(value))) {
      addMeasurement(scenario, metric, unit, value, tags, repeat);
    }
  }
}

function addWorkerMemoryMeasurements(scenario, heap, processInfo, profileSizes, idbSummary, storageSummary, tags, repeat) {
  if (heap) {
    const preUsed = heap.preGc && Number.isFinite(heap.preGc.usedSize) ? heap.preGc.usedSize : heap.usedSize;
    addMeasurement(scenario, 'worker_heap_used_bytes_pre_gc', 'bytes', preUsed, tags, repeat);
    addMeasurement(scenario, 'worker_heap_used_bytes_gc', 'bytes', heap.usedSize, tags, repeat);
    addMeasurement(scenario, 'worker_heap_total_bytes_gc', 'bytes', heap.totalSize, tags, repeat);
    addMeasurement(scenario, 'worker_embedder_heap_bytes_gc', 'bytes', heap.embedderHeapUsedSize, tags, repeat);
    addMeasurement(scenario, 'worker_backing_storage_bytes_gc', 'bytes', heap.backingStorageSize, tags, repeat);
    // Chromium CDP exposes backingStorageSize (ArrayBuffer/typed-array backing
    // stores) rather than Node's process.memoryUsage().external. Keep an
    // explicit alias so reports never present it as Node external.
    addMeasurement(scenario, 'worker_external_proxy_bytes_gc', 'bytes', heap.backingStorageSize, tags, repeat);
  }
  if (processInfo && processInfo.rootFound) {
    addMeasurement(scenario, 'browser_process_tree_rss_bytes', 'bytes', processInfo.rssBytes, tags, repeat);
    addMeasurement(scenario, 'browser_process_tree_private_bytes', 'bytes', processInfo.privateBytes, tags, repeat);
    addMeasurement(scenario, 'browser_process_count', 'count', processInfo.processCount, tags, repeat);
  }
  if (profileSizes) {
    addMeasurement(scenario, 'idb_disk_bytes', 'bytes', profileSizes.indexedDb.bytes, tags, repeat);
    addMeasurement(scenario, 'storage_local_disk_bytes', 'bytes', profileSizes.localExtensionSettings.bytes, tags, repeat);
  }
  if (idbSummary && idbSummary.supported) {
    addMeasurement(scenario, 'idb_logical_bytes', 'bytes', idbSummary.totalLogicalBytes, tags, repeat);
    addMeasurement(scenario, 'idb_record_count', 'count', idbSummary.records.length, tags, repeat);
    for (const rec of idbSummary.records) {
      const key = rec.cacheKey.split(':')[0].replace(/[^a-z0-9_-]/gi, '_') || 'record';
      if (rec.bufferBytes > 0) addMeasurement(scenario, `idb_buffer_bytes_${key}`, 'bytes', rec.bufferBytes, tags, repeat);
    }
  }
  if (storageSummary && storageSummary.ok) {
    addMeasurement(scenario, 'storage_local_logical_bytes', 'bytes', storageSummary.logicalBytes, tags, repeat);
    addMeasurement(scenario, 'storage_local_keys', 'count', storageSummary.keys, tags, repeat);
  }
}

async function sampleMemoryState(raw, extensionId, profileDir, options = {}) {
  const preGc = await B.workerHeap(raw, extensionId, { gc: false });
  const postGc = await B.workerHeap(raw, extensionId, { gc: true });
  const heap = postGc ? Object.assign({}, postGc, { preGc }) : preGc ? Object.assign({}, preGc, { preGc }) : null;
  const processInfo = B.sampleProcessTree(profileDir);
  const profileSizes = B.getProfileStorageSizes(profileDir);
  const idbSummary = options.includeIdb ? await B.readIdbSummary(raw, extensionId) : null;
  const storageSummary = options.marker !== undefined
    ? await B.readStorageLocalSummary(raw, extensionId, options.marker)
    : null;
  return { heap, processInfo, profileSizes, idbSummary, storageSummary };
}

function extractColdTimings(events) {
  const byName = new Map();
  for (const e of events) {
    if (!byName.has(e.name)) byName.set(e.name, []);
    byName.get(e.name).push(e);
  }
  const first = (name) => (byName.get(name) || [])[0] || null;
  const span = (name) => {
    const list = byName.get(name) || [];
    if (!list.length) return null;
    return Math.max(...list.map((e) => e.end)) - Math.min(...list.map((e) => e.start));
  };
  const byMetaPath = (name, needle) =>
    (byName.get(name) || []).find((e) => e.meta && typeof e.meta.path === 'string' && e.meta.path.includes(needle)) || null;
  const byMetaLang = (name, langId) =>
    (byName.get(name) || []).find((e) => e.meta && e.meta.langId === langId) || null;
  const engineParse = (name) => first('ENGINE.' + name);
  return {
    userDataMs: first('loadUserData') ? first('loadUserData').ms : null,
    starterMs: first('loadStarterBigrams') ? first('loadStarterBigrams').ms : null,
    slangMs: first('loadSlangDict') ? first('loadSlangDict').ms : null,
    idbSnapshotReadMs: first('readIndexSnapshotFromIDB') ? first('readIndexSnapshotFromIDB').ms : null,
    idbNgramsReadMs: first('readNgramsCacheFromIDB') ? first('readNgramsCacheFromIDB').ms : null,
    idbMorphReadMs: first('readRuMorphFromIDB') ? first('readRuMorphFromIDB').ms : null,
    idbNeuralReadMs: first('readNeuralLmFromIDB') ? first('readNeuralLmFromIDB').ms : null,
    fetchNgramsMs: byMetaPath('fetchBinaryGz', 'ngrams') ? byMetaPath('fetchBinaryGz', 'ngrams').ms : null,
    fetchMorphMs: byMetaPath('fetchBinaryGz', 'ru_morph') ? byMetaPath('fetchBinaryGz', 'ru_morph').ms : null,
    fetchNeuralMs: byMetaPath('fetchBinaryGz', 'neural_lm') ? byMetaPath('fetchBinaryGz', 'neural_lm').ms : null,
    fetchRuDictMs: (byName.get('fetchDictionaryText') || []).find((e) => e.meta && String(e.meta.path).includes('ru_dict'))?.ms ?? null,
    fetchEnDictMs: (byName.get('fetchDictionaryText') || []).find((e) => e.meta && String(e.meta.path).includes('en_dict'))?.ms ?? null,
    parseRuDictMs: (byMetaLang('parseDictionaryText', 'ru') || {}).ms ?? null,
    parseEnDictMs: (byMetaLang('parseDictionaryText', 'en') || {}).ms ?? null,
    parseNgramsMs: engineParse('parseCorpusNgramsBuffer') ? engineParse('parseCorpusNgramsBuffer').ms : null,
    parseMorphMs: engineParse('parseRuMorphBuffer') ? engineParse('parseRuMorphBuffer').ms : null,
    parseNeuralMs: engineParse('parseNeuralLmBuffer') ? engineParse('parseNeuralLmBuffer').ms : null,
    semanticViewMs: engineParse('createSemanticViewFromNeuralLm') ? engineParse('createSemanticViewFromNeuralLm').ms : null,
    ngramsTotalMs: first('loadCorpusNgrams') ? first('loadCorpusNgrams').ms : null,
    morphTotalMs: first('loadRuMorph') ? first('loadRuMorph').ms : null,
    neuralTotalMs: first('loadNeuralLm') ? first('loadNeuralLm').ms : null,
    buildIndexTotalMs: first('buildSearchIndex') ? first('buildSearchIndex').ms : null,
    loadDictionariesMs: span('loadDictionaries'),
    ensureReadyMs: span('ensureReady'),
    writeSnapshotMs: first('writeIndexSnapshotToIDB') ? first('writeIndexSnapshotToIDB').ms : null,
    writeNgramsMs: first('writeNgramsCacheToIDB') ? first('writeNgramsCacheToIDB').ms : null,
    writeMorphMs: first('writeRuMorphToIDB') ? first('writeRuMorphToIDB').ms : null,
    writeNeuralMs: first('writeNeuralLmToIDB') ? first('writeNeuralLmToIDB').ms : null,
    byName
  };
}

function createProfile(kind, profiles) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `t9-stage19-e3-${kind}-`));
  const profileId = path.basename(dir);
  const record = {
    profileId,
    kind,
    cleaned: false,
    tempRoot: path.dirname(path.resolve(dir)) === path.resolve(os.tmpdir())
  };
  profiles.push({ dir, record });
  return { dir, profileId, record };
}

function cleanupProfile(entry, tempRoot = os.tmpdir()) {
  const ok = R.cleanupTempProfile(entry.dir, tempRoot);
  entry.record.cleaned = Boolean(ok);
  return ok;
}

function verifyFixtureLaunch() {
  const requiredFiles = ['manifest.json', 'background.js', 'content.js', 'engine.js', 'options.js', 'popup.js'];
  for (const rel of requiredFiles) {
    const full = path.join(EXTENSION_DIR, rel);
    if (!fs.existsSync(full)) {
      throw new Error(`dist/chrome is missing ${rel}; run "node build.js chrome" first`);
    }
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(EXTENSION_DIR, 'manifest.json'), 'utf8'));
  if (manifest.manifest_version !== 3 || !manifest.background || manifest.background.service_worker !== 'background.js') {
    throw new Error('Unexpected Chromium manifest: MV3 background service worker required');
  }
  const rootManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.chrome.json'), 'utf8'));
  if (manifest.manifest_version !== rootManifest.manifest_version) throw new Error('dist manifest differs from root');
}

async function runColdCycle(runIndex, profiles, scenarios) {
  const profile = createProfile('cold', profiles);
  let session = null;
  let context = null;
  let raw = null;
  const result = { runIndex, profileId: profile.profileId };
  try {
    session = await B.launchExtensionContext({ profileDir: profile.dir, extensionDir: EXTENSION_DIR });
    context = session.context;
    raw = session.raw;
    const extensionId = session.extensionId;
    result.extensionId = extensionId;
    result.extensionWorkerUrl = `chrome-extension://${extensionId}/background.js`;
    result.browserVersion = context.browser().version();
    await B.installInstrumentation(raw, extensionId);
    const silent = await B.openSilentExtensionPage(context, extensionId);
    const pageCdp = await context.newCDPSession(silent.page);
    await pageCdp.send('ServiceWorker.enable');
    const versions = [];
    pageCdp.on('ServiceWorker.workerVersionUpdated', (event) => {
      for (const v of event.versions || []) {
        versions.push({
          versionId: v.versionId,
          status: v.status,
          running: v.runningStatus
        });
      }
    });
    await B.sleep(200);
    await B.clearPerfBuffers(raw, extensionId);

    // 1) First correct result on a clean profile. No waitSymSpell: this is
    // the normal content-script request shape.
    const first = await B.sendBackgroundFromPage(silent.page, PRIMARY_QUERY);
    if (!first.response || first.response.ok !== true) {
      throw new Error(`cold first query failed: ${JSON.stringify(first.response)}`);
    }
    const suggestions = Array.isArray(first.response.suggestions) ? first.response.suggestions : [];
    if (!suggestions.includes(PRIMARY_EXPECTED)) {
      throw new Error(`cold first query did not return expected "${PRIMARY_EXPECTED}": ${JSON.stringify(suggestions)}`);
    }
    result.firstResponseMs = first.clientMs;
    result.firstResponseFirstSuggestion = suggestions[0] || null;
    result.firstResponseSuggestionCount = suggestions.length;

    const snap1 = await B.snapshotInstrumentation(raw, extensionId, { clearEvents: false, clearMessages: false });
    const timings = extractColdTimings(snap1.events);
    const firstMessage = snap1.messages.find((m) => m.type === 'T9_QUERY') || null;
    const handlerTotalMs = firstMessage && Number.isFinite(firstMessage.totalMs) ? firstMessage.totalMs : null;
    const transportAndStartupMs = handlerTotalMs !== null ? first.clientMs - handlerTotalMs : null;

    const sym = await B.waitForSymSpellAndTiming(raw, extensionId);
    if (!sym.symSpellReady) throw new Error('cold SymSpell did not become ready');
    const stats = await B.readWorkerStats(raw, extensionId);
    if (stats.loadedFromCache !== false) throw new Error('cold profile unexpectedly loaded index from cache');
    if (stats.neuralLmFromCache !== false || stats.corpusNgramsFromCache !== false || stats.ruMorphFromCache !== false) {
      throw new Error('cold profile unexpectedly used asset cache');
    }

    const writeSettleStart = performance.now();
    const pending = await B.waitForPendingIdbWrites(raw, extensionId);
    const writeSettleMs = performance.now() - writeSettleStart;
    result.pendingIdbAfterWrites = pending.pending;
    const snap2 = await B.snapshotInstrumentation(raw, extensionId, { clearEvents: false, clearMessages: false });
    const writeEvents = extractColdTimings(snap2.events);

    const memory = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: true,
      marker: PRIMARY_EXPECTED
    });

    const tags = { cacheState: 'cold_profile_first', phase: 'first_request' };
    const entries = [
      ['first_correct_response_ms', 'ms', first.clientMs],
      ['sw_handler_total_ms', 'ms', handlerTotalMs],
      ['worker_startup_and_transport_ms', 'ms', transportAndStartupMs],
      ['ensure_ready_total_ms', 'ms', timings.ensureReadyMs],
      ['load_dictionaries_total_ms', 'ms', timings.loadDictionariesMs],
      ['index_core_reconstruction_ms', 'ms', stats.indexCoreTimeMs],
      ['index_build_total_ms', 'ms', timings.buildIndexTotalMs],
      ['symspell_hot_inside_build_approx_ms', 'ms',
        timings.buildIndexTotalMs !== null ? Math.max(0, timings.buildIndexTotalMs - stats.indexCoreTimeMs) : null],
      ['symspell_full_cpu_ms', 'ms', stats.symSpellCpuMs],
      ['symspell_full_wall_ms', 'ms', stats.symSpellWallMs],
      ['symspell_full_from_handler_start_ms', 'ms', sym.fullSymSpellFromHandlerStartMs],
      ['first_response_plus_remaining_symspell_ms', 'ms',
        handlerTotalMs !== null && sym.fullSymSpellFromHandlerStartMs !== null
          ? first.clientMs + Math.max(0, sym.fullSymSpellFromHandlerStartMs - handlerTotalMs)
          : null],
      ['idb_snapshot_read_ms', 'ms', timings.idbSnapshotReadMs],
      ['idb_ngrams_read_ms', 'ms', timings.idbNgramsReadMs],
      ['idb_morph_read_ms', 'ms', timings.idbMorphReadMs],
      ['idb_neural_read_ms', 'ms', timings.idbNeuralReadMs],
      ['idb_reads_sum_ms', 'ms',
        [timings.idbSnapshotReadMs, timings.idbNgramsReadMs, timings.idbMorphReadMs, timings.idbNeuralReadMs]
          .filter((v) => Number.isFinite(v))
          .reduce((a, b) => a + b, 0)],
      ['ngrams_load_ms', 'ms', timings.ngramsTotalMs],
      ['ngrams_fetch_ms', 'ms', timings.fetchNgramsMs],
      ['ngrams_parse_ms', 'ms', timings.parseNgramsMs],
      ['ru_morph_load_ms', 'ms', timings.morphTotalMs],
      ['ru_morph_fetch_ms', 'ms', timings.fetchMorphMs],
      ['ru_morph_parse_ms', 'ms', timings.parseMorphMs],
      ['neural_load_total_ms', 'ms', timings.neuralTotalMs],
      ['neural_fetch_ms', 'ms', timings.fetchNeuralMs],
      ['neural_parse_ms', 'ms', timings.parseNeuralMs],
      ['semantic_view_ms', 'ms', timings.semanticViewMs],
      ['dictionary_fetch_ru_ms', 'ms', timings.fetchRuDictMs],
      ['dictionary_fetch_en_ms', 'ms', timings.fetchEnDictMs],
      ['dictionary_parse_ru_ms', 'ms', timings.parseRuDictMs],
      ['dictionary_parse_en_ms', 'ms', timings.parseEnDictMs],
      ['user_data_load_ms', 'ms', timings.userDataMs],
      ['starter_bigrams_load_ms', 'ms', timings.starterMs],
      ['slang_dict_load_ms', 'ms', timings.slangMs],
      ['write_snapshot_idb_ms', 'ms', writeEvents.writeSnapshotMs],
      ['write_ngrams_idb_ms', 'ms', writeEvents.writeNgramsMs],
      ['write_morph_idb_ms', 'ms', writeEvents.writeMorphMs],
      ['write_neural_idb_ms', 'ms', writeEvents.writeNeuralMs],
      ['idb_writes_settle_after_response_ms', 'ms', writeSettleMs],
      ['engine_took_ms', 'ms', first.response.tookMs],
      ['index_total_words', 'count', stats.totalWords],
      ['symspell_del1_keys', 'count', stats.del1Keys],
      ['instrumentation_missing_count', 'count', (snap1.missing || []).length],
      ['symspell_ready', 'bool', sym.symSpellReady ? 1 : 0],
      ['loaded_from_idb_cache', 'bool', stats.loadedFromCache ? 1 : 0],
      ['first_response_ok', 'bool', first.response.ok ? 1 : 0]
    ];
    addRunMeasurements(scenarios.cold_fresh_first, entries, tags, runIndex);
    addWorkerMemoryMeasurements(
      scenarios.cold_fresh_first,
      memory.heap,
      memory.processInfo,
      memory.profileSizes,
      memory.idbSummary,
      memory.storageSummary,
      tags,
      runIndex
    );
    result.timings = {
      firstResponseMs: first.clientMs,
      handlerTotalMs,
      ensureReadyMs: timings.ensureReadyMs,
      loadDictionariesMs: timings.loadDictionariesMs,
      indexCoreMs: stats.indexCoreTimeMs,
      buildIndexTotalMs: timings.buildIndexTotalMs,
      symSpellCpuMs: stats.symSpellCpuMs,
      symSpellWallMs: stats.symSpellWallMs,
      neuralLoadMs: timings.neuralTotalMs,
      dictionaryParseRuMs: timings.parseRuDictMs,
      dictionaryParseEnMs: timings.parseEnDictMs
    };
    result.memory = memory;

    // 2) Warm worker matrix in the same profile, after full SymSpell is ready.
    await runWarmMatrix(raw, extensionId, silent.page, runIndex, scenarios, result);

    // 3) Punctuation-only selection path, measured separately in the warm worker.
    await runPunctuationWorker(raw, extensionId, silent.page, runIndex, scenarios, result);

    // 4) Warm memory snapshot (post-GC).
    const warmMemory = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: true,
      marker: PRIMARY_EXPECTED
    });
    result.warmMemory = warmMemory;

    // 5) Stop the real MV3 service worker, then measure first response with existing IDB.
    await B.waitForPendingIdbWrites(raw, extensionId);
    const idbBeforeStop = await B.readIdbSummary(raw, extensionId);
    result.idbRecordKeysBeforeStop = idbBeforeStop.records.map((r) => r.cacheKey);
    const stopped1 = await stopAndFirstQuery({
      silentPage: silent.page,
      pageCdp,
      versions,
      raw,
      extensionId,
      message: PRIMARY_QUERY,
      waitSymSpell: false,
      scenario: scenarios.stopped_sw_first,
      runIndex,
      profileDir: profile.dir,
      callbacks: result
    });

    await B.waitForPendingIdbWrites(raw, extensionId);
    const stopped2 = await stopAndFirstQuery({
      silentPage: silent.page,
      pageCdp,
      versions,
      raw,
      extensionId,
      message: Object.assign({}, PRIMARY_QUERY, { waitSymSpell: true }),
      waitSymSpell: true,
      scenario: scenarios.stopped_sw_full,
      runIndex,
      profileDir: profile.dir,
      callbacks: result
    });
    result.stopped = { first: stopped1, full: stopped2 };
    await B.clearPerfBuffers(raw, extensionId);
    return result;
  } finally {
    await B.closeContextSafe(context, raw);
    cleanupProfile(profile);
  }
}

async function stopAndFirstQuery({
  silentPage,
  pageCdp,
  versions,
  raw,
  extensionId,
  message,
  waitSymSpell,
  scenario,
  runIndex,
  profileDir,
  callbacks
}) {
  await B.stopServiceWorkerWithEvents(silentPage, pageCdp, versions);
  await B.waitFor(async () => !(await B.findServiceWorkerTarget(raw, extensionId)), 4000, 'service worker target removal');
  const targetWhileStopped = await B.findServiceWorkerTarget(raw, extensionId).catch(() => null);
  if (targetWhileStopped) throw new Error('Service worker target still exists after stop');
  const versionsBefore = versions.slice();
  const startedAt = performance.now();
  const sent = await B.sendBackgroundFromPage(silentPage, message);
  const wall = performance.now() - startedAt;
  if (!sent.response || sent.response.ok !== true) {
    throw new Error(`stopped worker first query failed: ${JSON.stringify(sent.response)}`);
  }
  const suggestions = Array.isArray(sent.response.suggestions) ? sent.response.suggestions : [];
  if (!suggestions.includes(PRIMARY_EXPECTED)) {
    throw new Error(`stopped worker query missing expected "${PRIMARY_EXPECTED}": ${JSON.stringify(suggestions)}`);
  }
  await B.waitForServiceWorkerRunning(pageCdp, versions);
  const targetAfterWake = await B.findServiceWorkerTarget(raw, extensionId);
  if (!targetAfterWake) throw new Error('No service worker target after wake');
  const stats = await B.readWorkerStats(raw, extensionId, { waitSymSpell: false });
  if (stats.loadedFromCache !== true) throw new Error('stopped worker did not load index from IDB snapshot');
  if (stats.neuralLmFromCache !== true || stats.corpusNgramsFromCache !== true || stats.ruMorphFromCache !== true) {
    throw new Error('stopped worker did not reuse existing IDB assets');
  }
  let waitAfterResponseMs = 0;
  if (!waitSymSpell) {
    const t0 = performance.now();
    const waited = await B.waitForSymSpellAndTiming(raw, extensionId);
    waitAfterResponseMs = waited.waitMs;
    callbacks.stoppedWaitSymSpell = waited;
    stats.symSpellReady = waited.symSpellReady;
    stats.symSpellCpuMs = waited.symSpellCpuMs;
    stats.symSpellWallMs = waited.symSpellWallMs;
    stats.symSpellProgress = waited.symSpellProgress;
  }
  const memory = await sampleMemoryState(raw, extensionId, profileDir, {
    includeIdb: true,
    marker: PRIMARY_EXPECTED
  });
  const directIdb = await B.readDirectIdbProbe(raw, extensionId);
  const tags = {
    cacheState: waitSymSpell ? 'stopped_worker_full_symspell' : 'stopped_worker_first',
    phase: waitSymSpell ? 'first_request_wait_symspell' : 'first_request'
  };
  const entries = [
    ['first_correct_response_ms', 'ms', sent.clientMs],
    ['first_correct_response_wall_ms', 'ms', wall],
    ['index_core_reconstruction_ms', 'ms', stats.indexCoreTimeMs],
    ['index_load_total_ms', 'ms', stats.indexLoadTimeMs],
    ['idb_snapshot_read_ms', 'ms', stats.indexDecompressMs],
    ['symspell_full_cpu_ms', 'ms', stats.symSpellCpuMs],
    ['symspell_full_wall_ms', 'ms', stats.symSpellWallMs],
    ['symspell_wait_after_response_ms', 'ms', waitSymSpell ? 0 : waitAfterResponseMs],
    ['neural_load_total_ms', 'ms', stats.neuralLmLoadMs],
    ['ngrams_load_total_ms', 'ms', stats.corpusNgramsLoadMs],
    ['idb_probe_ngrams_ms', 'ms', directIdb.ngrams.ms],
    ['idb_probe_ru_morph_ms', 'ms', directIdb.ruMorph.ms],
    ['idb_probe_neural_lm_ms', 'ms', directIdb.neuralLm.ms],
    ['idb_probe_index_snapshot_ms', 'ms', directIdb.indexSnapshot.ms],
    ['idb_probe_ngrams_bytes', 'bytes', directIdb.ngrams.bytes],
    ['idb_probe_ru_morph_bytes', 'bytes', directIdb.ruMorph.bytes],
    ['idb_probe_neural_lm_bytes', 'bytes', directIdb.neuralLm.bytes],
    ['idb_probe_index_snapshot_bytes', 'bytes', directIdb.indexSnapshot.bytes],
    ['engine_took_ms', 'ms', sent.response.tookMs],
    ['index_total_words', 'count', stats.totalWords],
    ['symspell_del1_keys', 'count', stats.del1Keys],
    ['symspell_ready', 'bool', stats.symSpellReady ? 1 : 0],
    ['loaded_from_idb_cache', 'bool', stats.loadedFromCache ? 1 : 0],
    ['neural_from_idb_cache', 'bool', stats.neuralLmFromCache ? 1 : 0],
    ['ngrams_from_idb_cache', 'bool', stats.corpusNgramsFromCache ? 1 : 0],
    ['ru_morph_from_idb_cache', 'bool', stats.ruMorphFromCache ? 1 : 0],
    ['worker_stopped_before_request', 'bool', targetWhileStopped ? 0 : 1],
    ['worker_running_after_request', 'bool', targetAfterWake ? 1 : 0],
    ['first_response_ok', 'bool', sent.response.ok ? 1 : 0]
  ];
  addRunMeasurements(scenario, entries, tags, runIndex);
  addWorkerMemoryMeasurements(
    scenario,
    memory.heap,
    memory.processInfo,
    memory.profileSizes,
    memory.idbSummary,
    memory.storageSummary,
    tags,
    runIndex
  );
  return {
    clientMs: sent.clientMs,
    wallMs: wall,
    stats,
    directIdb,
    memory,
    waitAfterResponseMs,
    versionsBefore: versionsBefore.slice(-3),
    targetIdBeforeWakeMissing: !targetWhileStopped,
    workerRunning: Boolean(targetAfterWake)
  };
}

async function runWarmMatrix(raw, extensionId, silentPage, runIndex, scenarios, result) {
  const scenario = scenarios.warm_worker_matrix;
  const mismatches = [];
  let requestCount = 0;
  await B.clearPerfBuffers(raw, extensionId, { events: true, messages: true });
  for (const neural of [true, false]) {
    await B.setNeuralSettingsFromPage(silentPage, raw, extensionId, neural);
    const neuralTag = neural ? 'on' : 'off';
    for (const testCase of WARM_CASES) {
      // Cold query cache: clear LRU before each request.
      await B.resetQueryCache(raw, extensionId);
      const cold = await B.sendBackgroundFromPage(silentPage, testCase.message);
      if (!cold.response || cold.response.ok !== true) {
        throw new Error(`warm matrix cold-cache case ${testCase.id} failed: ${JSON.stringify(cold.response)}`);
      }
      const coldCore = responseCore(cold.response);
      const coldTags = {
        cacheState: 'warm_worker_matrix',
        queryCache: 'cold',
        neural: neuralTag,
        case: testCase.id
      };
      const coldTagsAll = Object.assign({}, coldTags, { case: 'ALL' });
      for (const tags of [coldTags, coldTagsAll]) {
        addMeasurement(scenario, 'response_client_ms', 'ms', cold.clientMs, tags, runIndex);
        addMeasurement(scenario, 'engine_took_ms', 'ms', Number(cold.response.tookMs) || 0, tags, runIndex);
        addMeasurement(scenario, 'response_cached', 'bool', cold.response.cached ? 1 : 0, tags, runIndex);
      }
      if (cold.response.cached === true) mismatches.push(`${testCase.id}/cold cached unexpectedly`);

      // Warm query cache: populate then measure the second identical request.
      await B.resetQueryCache(raw, extensionId);
      const populate = await B.sendBackgroundFromPage(silentPage, testCase.message);
      if (!populate.response || populate.response.ok !== true) {
        throw new Error(`warm matrix populate case ${testCase.id} failed`);
      }
      const warm = await B.sendBackgroundFromPage(silentPage, testCase.message);
      if (!warm.response || warm.response.ok !== true) {
        throw new Error(`warm matrix warm-cache case ${testCase.id} failed`);
      }
      const warmCore = responseCore(warm.response);
      if (responseCore(populate.response) !== warmCore) {
        mismatches.push(`${testCase.id}/warm response differs from populate response`);
      }
      if (populate.response.cached === true) mismatches.push(`${testCase.id}/populate already cached`);
      if (warm.response.cached !== true) mismatches.push(`${testCase.id}/warm hit missing cached=true`);
      const warmTags = {
        cacheState: 'warm_worker_matrix',
        queryCache: 'warm',
        neural: neuralTag,
        case: testCase.id
      };
      const warmTagsAll = Object.assign({}, warmTags, { case: 'ALL' });
      for (const tags of [warmTags, warmTagsAll]) {
        addMeasurement(scenario, 'response_client_ms', 'ms', warm.clientMs, tags, runIndex);
        addMeasurement(scenario, 'engine_took_ms', 'ms', Number(warm.response.tookMs) || 0, tags, runIndex);
        addMeasurement(scenario, 'response_cached', 'bool', warm.response.cached ? 1 : 0, tags, runIndex);
        addMeasurement(scenario, 'cache_result_mismatch', 'count', 0, tags, runIndex);
      }
      requestCount += 3;
    }
  }
  // Restore default neural-on settings for the stopped-worker scenarios.
  await B.setNeuralSettingsFromPage(silentPage, raw, extensionId, true);
  const cacheStats = await B.readQueryCacheStats(raw, extensionId);
  result.warmMatrix = {
    requests: requestCount,
    mismatches,
    cacheStats
  };
  const consistencyTags = { cacheState: 'warm_worker_matrix', queryCache: 'summary', neural: 'summary', case: 'integrity' };
  addMeasurement(
    scenario,
    'cache_result_mismatch_total',
    'count',
    mismatches.length,
    consistencyTags,
    runIndex
  );
  if (mismatches.length > 0) {
    throw new Error(`warm matrix integrity failure: ${mismatches.join('; ')}`);
  }
}

async function runPunctuationWorker(raw, extensionId, silentPage, runIndex, scenarios, result) {
  const scenario = scenarios.punctuation_worker;
  const tagsBase = { cacheState: 'warm_worker_punctuation', path: 'T9_FIX_SELECTION', punctuationOnly: 'true' };
  let mismatches = 0;
  for (const testCase of PUNCTUATION_CASES) {
    let lastMs = null;
    for (let rep = 0; rep < 3; rep += 1) {
      const sent = await B.sendBackgroundFromPage(
        silentPage,
        Object.assign({}, PUNCTUATION_BASE, { text: testCase.text })
      );
      if (!sent.response || sent.response.ok !== true) {
        throw new Error(`punctuation worker request failed: ${JSON.stringify(sent.response)}`);
      }
      if (sent.response.fixedText !== testCase.expected) {
        mismatches += 1;
      }
      lastMs = sent.clientMs;
      addMeasurement(scenario, 'punctuation_response_client_ms', 'ms', sent.clientMs, tagsBase, runIndex);
      addMeasurement(scenario, 'punctuation_engine_took_ms', 'ms', Number(sent.response.tookMs) || 0, tagsBase, runIndex);
      addMeasurement(scenario, 'punctuation_changed_count', 'count', Number(sent.response.changedCount) || 0, tagsBase, runIndex);
    }
    result.punctuation = result.punctuation || {};
    result.punctuation[testCase.text] = { lastMs };
  }
  addMeasurement(
    scenario,
    'punctuation_correctness_mismatch_total',
    'count',
    mismatches,
    { cacheState: 'warm_worker_punctuation', path: 'T9_FIX_SELECTION', case: 'integrity' },
    runIndex
  );
  // Punctuation disabled control with the same path to separate its cost.
  const controlTags = {
    cacheState: 'warm_worker_punctuation',
    path: 'T9_FIX_SELECTION',
    punctuationOnly: 'true',
    punctuationEnabled: 'false'
  };
  for (let rep = 0; rep < 6; rep += 1) {
    const sent = await B.sendBackgroundFromPage(
      silentPage,
      Object.assign({}, PUNCTUATION_BASE, {
        smartRussianCommas: false,
        typographySpaces: false,
        typographyQuotes: false,
        typographyEllipsis: false,
        typographyDash: false,
        typographyRanges: false,
        text: 'Если что звони'
      })
    );
    if (!sent.response || sent.response.ok !== true) throw new Error('punctuation control failed');
    addMeasurement(scenario, 'punctuation_control_response_client_ms', 'ms', sent.clientMs, controlTags, runIndex);
  }
  result.punctuationMismatches = mismatches;
}

async function runMemoryGrowth(runIndex, profiles, scenarios) {
  const profile = createProfile('memory', profiles);
  let session = null;
  let context = null;
  let raw = null;
  let server = null;
  try {
    server = await B.createFixtureServer();
    session = await B.launchExtensionContext({ profileDir: profile.dir, extensionDir: EXTENSION_DIR });
    context = session.context;
    raw = session.raw;
    const extensionId = session.extensionId;
    const silent = await B.openSilentExtensionPage(context, extensionId);
    await B.installInstrumentation(raw, extensionId);
    const first = await B.sendBackgroundFromPage(silent.page, Object.assign({}, PRIMARY_QUERY, { waitSymSpell: true }));
    if (!first.response || first.response.ok !== true) throw new Error('memory growth warmup query failed');
    await B.waitForPendingIdbWrites(raw, extensionId);
    const tagsBase = { cacheState: 'warm_worker_memory' };
    const baseline = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: true,
      marker: PRIMARY_EXPECTED
    });
    const addMemoryPoint = (point, mem) => {
      const tags = Object.assign({}, tagsBase, { point });
      addWorkerMemoryMeasurements(
        scenarios.memory_growth,
        mem.heap,
        mem.processInfo,
        mem.profileSizes,
        mem.idbSummary,
        null,
        tags,
        runIndex
      );
      addMeasurement(scenarios.memory_growth, 'sha_memory_point_marker', 'count', 1, tags, runIndex);
    };
    addMemoryPoint('baseline', baseline);

    // Tabs: open, focus and type a synthetic prefix in each tab.
    const tabCount = 5;
    const tabs = [];
    for (let i = 0; i < tabCount; i += 1) {
      const page = await context.newPage();
      await page.goto(`${server.baseUrl}/fixture?tab=${i}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(180);
      await page.click('#editor');
      await page.keyboard.type('прив', { delay: 5 });
      await page.waitForTimeout(80);
      const heap = await B.pageHeap(page, context);
      tabs.push({ page, heap });
      addMeasurement(
        scenarios.memory_growth,
        'tab_page_heap_used_bytes',
        'bytes',
        heap ? heap.usedSize : 0,
        Object.assign({}, tagsBase, { point: `tab_${i + 1}` }),
        runIndex
      );
    }
    const afterTabs = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: false,
      marker: PRIMARY_EXPECTED
    });
    addMemoryPoint('after_5_tabs', afterTabs);
    const tabHeaps = tabs.map((t) => (t.heap ? t.heap.usedSize : 0));
    addMeasurement(scenarios.memory_growth, 'tabs_open_count', 'count', tabCount, Object.assign({}, tagsBase, { point: 'after_5_tabs' }), runIndex);
    addMeasurement(scenarios.memory_growth, 'tab_page_heap_sum_bytes', 'bytes', tabHeaps.reduce((a, b) => a + b, 0), Object.assign({}, tagsBase, { point: 'after_5_tabs' }), runIndex);
    for (const tab of tabs) await tab.page.close();
    await B.sleep(1000);
    const afterTabsClose = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: false,
      marker: PRIMARY_EXPECTED
    });
    addMemoryPoint('after_tabs_closed_1s', afterTabsClose);

    // Iframes: visible frames initialize content scripts; tiny frames stay on
    // the lazy skip path. Memory is measured around the page.
    const iframePage = await context.newPage();
    await iframePage.goto(`${server.baseUrl}/frames?visible=4&tiny=4`, { waitUntil: 'load' });
    await iframePage.waitForTimeout(700);
    const afterFrames = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: false,
      marker: PRIMARY_EXPECTED
    });
    addMemoryPoint('after_iframes_4_visible_4_tiny', afterFrames);
    addMeasurement(scenarios.memory_growth, 'iframe_page_frame_count', 'count', iframePage.frames().length, Object.assign({}, tagsBase, { point: 'after_iframes_4_visible_4_tiny' }), runIndex);
    await iframePage.close();
    await B.sleep(700);
    const afterFramesClose = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: false,
      marker: PRIMARY_EXPECTED
    });
    addMemoryPoint('after_iframes_closed', afterFramesClose);

    // Long synthetic typing sequence, deterministic synthetic tokens only.
    const longPage = await context.newPage();
    await longPage.goto(`${server.baseUrl}/fixture?tab=long`, { waitUntil: 'domcontentloaded' });
    await longPage.waitForTimeout(200);
    await longPage.click('#editor');
    const beforeLong = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: true,
      marker: PRIMARY_EXPECTED
    });
    addMemoryPoint('before_long_typing', beforeLong);
    const syntheticWords = [];
    const alphabet = 'абвгдежзиклмнопрстуфхцчшщыэюя';
    for (let i = 0; i < 200; i += 1) {
      const a = alphabet[(i * 7 + 3) % alphabet.length];
      const b = alphabet[(i * 11 + 5) % alphabet.length];
      const c = alphabet[(i * 13 + 1) % alphabet.length];
      syntheticWords.push(`тест${a}${b}${c}${String.fromCharCode(97 + (i % 26))}`);
    }
    const longText = syntheticWords.join(' ') + ' ';
    const typeStartedAt = performance.now();
    await longPage.keyboard.type(longText, { delay: 0 });
    const typingWallMs = performance.now() - typeStartedAt;
    await longPage.waitForTimeout(1600);
    const afterLong = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: true,
      marker: PRIMARY_EXPECTED
    });
    addMemoryPoint('after_long_typing', afterLong);
    addMeasurement(scenarios.memory_growth, 'long_typing_chars', 'count', longText.length, Object.assign({}, tagsBase, { point: 'after_long_typing' }), runIndex);
    addMeasurement(scenarios.memory_growth, 'long_typing_words', 'count', syntheticWords.length, Object.assign({}, tagsBase, { point: 'after_long_typing' }), runIndex);
    addMeasurement(scenarios.memory_growth, 'long_typing_wall_ms', 'ms', typingWallMs, Object.assign({}, tagsBase, { point: 'after_long_typing' }), runIndex);
    const qcache = await B.readQueryCacheStats(raw, extensionId);
    if (qcache) {
      addMeasurement(scenarios.memory_growth, 'query_cache_size_after_long_typing', 'count', qcache.size || 0, Object.assign({}, tagsBase, { point: 'after_long_typing' }), runIndex);
      addMeasurement(scenarios.memory_growth, 'query_cache_hit_rate_after_long_typing', 'ratio', qcache.hitRate || 0, Object.assign({}, tagsBase, { point: 'after_long_typing' }), runIndex);
    }
    await longPage.close();
    await B.sleep(1200);
    const afterLongClose = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: true,
      marker: PRIMARY_EXPECTED
    });
    addMemoryPoint('after_long_page_closed_1s', afterLongClose);
    addMeasurement(
      scenarios.memory_growth,
      'long_typing_storage_contains_marker',
      'bool',
      afterLong.storageSummary && afterLong.storageSummary.containsMarker ? 1 : 0,
      Object.assign({}, tagsBase, { point: 'after_long_typing' }),
      runIndex
    );
    await silent.page.close();
    return {
      runIndex,
      baseline,
      afterTabs,
      afterTabsClose,
      afterFrames,
      afterFramesClose,
      afterLong,
      afterLongClose,
      typingWallMs,
      syntheticWords: syntheticWords.length,
      characters: longText.length
    };
  } finally {
    await B.closeContextSafe(context, raw);
    if (server) await server.close().catch(() => {});
    cleanupProfile(profile);
  }
}

async function prepareModeWorker(mode, profile, session, context, raw, server) {
  const extensionId = session.extensionId;
  const silent = await B.openSilentExtensionPage(context, extensionId);
  if (mode === 'private') {
    await B.assertIncognitoAllowed({ profileDir: profile.dir, extensionDir: EXTENSION_DIR, extensionId, raw });
  }
  await B.installInstrumentation(raw, extensionId);
  const warm = await B.sendBackgroundFromPage(silent.page, Object.assign({}, PRIMARY_QUERY, { waitSymSpell: true }));
  if (!warm.response || warm.response.ok !== true) throw new Error(`mode ${mode} warmup failed`);
  await B.waitForPendingIdbWrites(raw, extensionId);
  if (mode === 'aggregate_only') {
    await B.setStoreOriginalWordsFromPage(silent.page, raw, extensionId, false);
  }
  return { silentPage: silent.page, extensionId };
}

async function runModeComparison(mode, runIndex, profiles, scenarios) {
  const scenarioName = mode === 'normal' ? 'mode_normal' : mode === 'aggregate_only' ? 'mode_aggregate_only' : 'mode_private';
  const scenario = scenarios[scenarioName];
  const cacheState = R.REQUIRED_SCENARIOS[scenarioName].cacheState;
  const profile = createProfile(`mode-${mode}`, profiles);
  let session = null;
  let context = null;
  let raw = null;
  let server = null;
  let targetPage = null;
  try {
    server = await B.createFixtureServer();
    if (mode === 'private') {
      session = await B.launchExtensionContext({ profileDir: profile.dir, extensionDir: EXTENSION_DIR });
      let extId = session.extensionId;
      await B.closeContextSafe(session.context, session.raw);
      session = null;
      await B.enableIncognitoAccess({ profileDir: profile.dir, extensionDir: EXTENSION_DIR, extensionId: extId });
    }
    session = await B.launchExtensionContext({ profileDir: profile.dir, extensionDir: EXTENSION_DIR });
    context = session.context;
    raw = session.raw;
    const extensionId = session.extensionId;
    const prepared = await prepareModeWorker(mode, profile, session, context, raw, server);
    const tagsBase = { cacheState };
    const baselineMemory = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: true,
      marker: 'привеи'
    });
    if (mode === 'private') {
      const incogWin = await B.evalWorker(raw, extensionId, (url) => chrome.windows.create({ incognito: true, url }), `${server.baseUrl}/fixture?mode=private-${Date.now()}`);
      if (!incogWin || incogWin.incognito !== true) throw new Error('Failed to create a real incognito window');
      targetPage = { kind: 'incognito', windowId: incogWin.id, tabId: incogWin.tabs && incogWin.tabs[0] ? incogWin.tabs[0].id : null };
      const target = await B.waitForPageTarget(raw, (t) => t.url.includes('/fixture?mode=private-'), 10000);
      targetPage.targetId = target.targetId;
      await B.waitFor(
        async () => {
          const state = await B.evalPageTarget(raw, targetPage.targetId, () => ({
            ready: document.readyState,
            hasEditor: Boolean(document.getElementById('editor'))
          }));
          return Boolean(state && state.hasEditor && state.ready === 'complete');
        },
        15000,
        'private fixture document complete'
      );
      await B.sleep(400);
    } else {
      const page = await context.newPage();
      await page.goto(`${server.baseUrl}/fixture?mode=${mode}-${Date.now()}`, { waitUntil: 'load' });
      await B.sleep(350);
      targetPage = { kind: 'playwright', page };
    }
    // Clear instrumentation buffers only after setup messages (T9_GET_SITE_POLICY etc).
    await B.clearPerfBuffers(raw, extensionId);
    const typeStarted = performance.now();
    const modeTokens = MODE_TOKENS.concat(MODE_TOKENS);
    if (mode === 'private') {
      await typeIntoIncognitoTarget(raw, extensionId, targetPage, modeTokens);
    } else {
      await typeIntoPlaywrightTarget(targetPage.page, modeTokens);
    }
    const typingWallMs = performance.now() - typeStarted;
    await B.sleep(600);
    const trace = await B.snapshotInstrumentation(raw, extensionId, { clearEvents: false, clearMessages: false });
    const relevant = (trace.messages || []).filter((m) => m.type === 'T9_QUERY' || m.type === 'T9_AUTOCORRECT');
    if (relevant.length === 0) throw new Error(`mode ${mode} produced no T9_QUERY/T9_AUTOCORRECT messages`);
    if (mode === 'private' && !relevant.every((m) => m.incognito === true)) {
      throw new Error('private mode produced a non-incognito sender message');
    }
    if (mode !== 'private' && relevant.some((m) => m.incognito === true)) {
      throw new Error(`non-private mode ${mode} observed incognito sender`);
    }
    let cacheHits = 0;
    for (const m of relevant) {
      if (m.cached) cacheHits += 1;
      addMeasurement(scenario, 'handler_total_ms', 'ms', m.totalMs, Object.assign({}, tagsBase, { messageType: m.type }), runIndex);
      if (typeof m.tookMs === 'number') {
        addMeasurement(scenario, 'engine_took_ms', 'ms', m.tookMs, Object.assign({}, tagsBase, { messageType: m.type }), runIndex);
      }
      addMeasurement(scenario, 'message_cached', 'bool', m.cached ? 1 : 0, Object.assign({}, tagsBase, { messageType: m.type }), runIndex);
    }
    if (mode === 'aggregate_only' || mode === 'private') {
      if (cacheHits !== 0) throw new Error(`${mode} unexpectedly hit query cache ${cacheHits} time(s)`);
    } else if (cacheHits === 0) {
      throw new Error('normal mode did not produce a query cache hit on the repeated workload');
    }
    addMeasurement(scenario, 'messages_count', 'count', relevant.length, tagsBase, runIndex);
    addMeasurement(scenario, 'query_cache_hits', 'count', cacheHits, tagsBase, runIndex);
    addMeasurement(scenario, 'typing_workload_wall_ms', 'ms', typingWallMs, tagsBase, runIndex);
    await B.sleep(1500);
    const afterWorkload = await sampleMemoryState(raw, extensionId, profile.dir, {
      includeIdb: true,
      marker: 'привеи'
    });
    const addMemory = (point, mem) => {
      addWorkerMemoryMeasurements(
        scenario,
        mem.heap,
        mem.processInfo,
        mem.profileSizes,
        mem.idbSummary,
        mem.storageSummary,
        Object.assign({}, tagsBase, { point }),
        runIndex
      );
    };
    addMemory('baseline', baselineMemory);
    addMemory('after_workload', afterWorkload);
    addMeasurement(
      scenario,
      'storage_contains_synthetic_marker',
      'bool',
      afterWorkload.storageSummary && afterWorkload.storageSummary.containsMarker ? 1 : 0,
      Object.assign({}, tagsBase, { point: 'after_workload' }),
      runIndex
    );
    if (mode === 'aggregate_only' || mode === 'private') {
      if (afterWorkload.storageSummary && afterWorkload.storageSummary.containsMarker) {
        throw new Error(`${mode} persisted synthetic marker in storage.local`);
      }
    }
    if (mode === 'aggregate_only') {
      const storeFlag = await B.evalWorker(raw, extensionId, () => bgStoreOriginalWords);
      if (storeFlag !== false) throw new Error('aggregate-only flag did not remain false');
    }
    if (mode === 'private') {
      // Close real incognito window and verify temporary scope cleanup.
      await B.evalWorker(raw, extensionId, (winId) => chrome.windows.remove(winId), targetPage.windowId);
      await B.sleep(600);
      const scopes = await B.evalWorker(raw, extensionId, () => ({
        ignored: typeof incognitoIgnoredByScope !== 'undefined' ? incognitoIgnoredByScope.size : null,
        suppressedPairs: typeof incognitoSuppressedPairsByScope !== 'undefined' ? incognitoSuppressedPairsByScope.size : null
      }));
      addMeasurement(scenario, 'incognito_ignored_scopes_after_close', 'count', scopes.ignored === null ? 0 : scopes.ignored, Object.assign({}, tagsBase, { point: 'after_close' }), runIndex);
      const afterClose = await sampleMemoryState(raw, extensionId, profile.dir, {
        includeIdb: true,
        marker: 'привеи'
      });
      addMemory('after_close', afterClose);
    } else {
      await targetPage.page.close();
      await B.sleep(600);
      const afterClose = await sampleMemoryState(raw, extensionId, profile.dir, {
        includeIdb: true,
        marker: 'привеи'
      });
      addMemory('after_close', afterClose);
    }
    const runSummary = {
      runIndex,
      mode,
      messages: relevant.length,
      cacheHits,
      typingWallMs,
      baseline: baselineMemory,
      afterWorkload,
      storage: afterWorkload.storageSummary
    };
    return runSummary;
  } finally {
    await B.closeContextSafe(context, raw);
    if (server) await server.close().catch(() => {});
    cleanupProfile(profile);
  }
}

async function typeIntoPlaywrightTarget(page, tokens) {
  await page.click('#editor');
  await B.sleep(200);
  for (const token of tokens) {
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.type(token, { delay: 0 });
    await page.keyboard.press('Space');
    await B.sleep(35);
  }
}

async function typeIntoIncognitoTarget(raw, extensionId, targetPage, tokens) {
  const sendKey = async (key, code, vk, modifiers = 0, text) => {
    const down = { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers };
    if (text !== undefined) down.text = text;
    await raw.send('Input.dispatchKeyEvent', down, targetPage.cdpSessionId);
    await raw.send('Input.dispatchKeyEvent', Object.assign({}, down, { type: 'keyUp', text: undefined }), targetPage.cdpSessionId);
  };
  const target = await B.findServiceWorkerTarget(raw, extensionId);
  if (!target) throw new Error('worker target unavailable');
  const attached = await raw.send('Target.attachToTarget', { targetId: targetPage.targetId, flatten: true });
  targetPage.cdpSessionId = attached.sessionId;
  try {
    const focusResult = await raw.send(
      'Runtime.evaluate',
      {
        expression: "(() => { const el = document.getElementById('editor'); if (!el) return false; el.focus(); return document.activeElement === el; })()",
        returnByValue: true
      },
      targetPage.cdpSessionId
    );
    if (focusResult.exceptionDetails || focusResult.result?.value !== true) {
      throw new Error('private fixture editor could not be focused');
    }
    await B.sleep(250);
    for (const token of tokens) {
      const selectAll = { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 };
      await raw.send('Input.dispatchKeyEvent', selectAll, targetPage.cdpSessionId);
      await raw.send('Input.dispatchKeyEvent', Object.assign({}, selectAll, { type: 'keyUp' }), targetPage.cdpSessionId);
      await sendKey('Backspace', 'Backspace', 8);
      for (const ch of Array.from(token)) {
        await raw.send('Input.insertText', { text: ch }, targetPage.cdpSessionId);
        await B.sleep(4);
      }
      await sendKey(' ', 'Space', 32, 0, ' ');
      await B.sleep(45);
    }
  } finally {
    await raw.send('Target.detachFromTarget', { sessionId: attached.sessionId }).catch(() => {});
    targetPage.cdpSessionId = null;
  }
}

function summarizePlanBudgets(extensionDir, raw) {
  const contentBytes = fs.statSync(path.join(extensionDir, 'content.js')).size;
  const modelBytes = fs.statSync(path.join(extensionDir, 'data', 'neural_lm.bin.gz')).size;
  const contentKiB = contentBytes / 1024;
  const modelMB = modelBytes / 1000000;
  const modelMiB = modelBytes / 1048576;
  const heapValues = [];
  for (const scenario of Object.values(raw.scenarios || {})) {
    if (!scenario || !Array.isArray(scenario.measurements)) continue;
    for (const m of scenario.measurements) {
      if (m.metric === 'worker_heap_used_bytes_gc' && Number.isFinite(Number(m.value))) {
        heapValues.push(Number(m.value));
      }
    }
  }
  const heapMaxMiB = heapValues.length ? Math.max(...heapValues) / 1048576 : null;
  const heapMeanMiB =
    heapValues.length ? heapValues.reduce((a, b) => a + b, 0) / heapValues.length / 1048576 : null;
  return {
    planReference: {
      meanStepMs: 5.0,
      heapMiB: 85.0,
      contentKiB: 320.0,
      initPerFrameMs: 3.0,
      modelGzipMB: 9.5
    },
    contentJs: {
      bytes: contentBytes,
      KiB: contentKiB,
      limitKiB: 320,
      withinLimit: contentKiB <= 320
    },
    modelGzip: {
      bytes: modelBytes,
      MBDecimal: modelMB,
      MiB: modelMiB,
      limitMB: 9.5,
      withinLimit: modelMB <= 9.5
    },
    heapObservedSamples: heapValues.length,
    heapObservedMeanMiB: heapMeanMiB,
    heapObservedMaxMiB: heapMaxMiB,
    heapLimitMiB: 85,
    heapWithinLimit: heapMaxMiB === null ? null : heapMaxMiB <= 85
  };
}

async function runQualityCommandsIfRequested(args) {
  const commands = [
    ['benchmark', process.execPath, ['scripts/benchmark.js']],
    ['benchmark_hard', process.execPath, ['scripts/benchmark_hard.js']],
    ['benchmark_predict', process.execPath, ['scripts/benchmark_predict.js']],
    ['benchmark_ksr', process.execPath, ['scripts/benchmark_ksr.js']],
    ['benchmark_punctuation', process.execPath, ['scripts/benchmark_punctuation.js', '--compare', 'scripts/punctuation_baseline.json', '--gate']]
  ];
  const out = [];
  for (const [name, cmd, cmdArgs] of commands) {
    const t0 = performance.now();
    let stdout = '';
    let stderr = '';
    let exitCode = 0;
    try {
      stdout = execFileSync(cmd, cmdArgs, { cwd: ROOT, encoding: 'utf8', timeout: 300000, maxBuffer: 20 * 1024 * 1024 });
    } catch (err) {
      exitCode = typeof err.status === 'number' ? err.status : 1;
      stdout = err.stdout ? String(err.stdout) : '';
      stderr = err.stderr ? String(err.stderr) : String(err.message);
    }
    const durationMs = performance.now() - t0;
    const logPath = path.join(args.outDir, 'quality', `${name}.log`);
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.writeFileSync(logPath, `${stdout}\n${stderr}`.trim() + '\n', 'utf8');
    out.push({
      name,
      command: `node ${cmdArgs.join(' ')}`,
      exitCode,
      durationMs,
      stdoutTail: stdout.trim().split(/\r?\n/).slice(-25),
      stderrTail: stderr.trim() ? stderr.trim().split(/\r?\n/).slice(-15) : [],
      logPath: path.relative(ROOT, logPath).replace(/\\/g, '/')
    });
    console.log(`[quality] ${name}: exit=${exitCode} (${durationMs.toFixed(1)} ms)`);
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const startedAt = new Date().toISOString();
  verifyFixtureLaunch();
  fs.mkdirSync(args.outDir, { recursive: true });

  const profiles = [];
  const scenarios = {};
  for (const name of R.REQUIRED_SCENARIO_NAMES) {
    scenarios[name] = {
      status: 'not_run',
      reason: 'not executed',
      description: R.REQUIRED_SCENARIOS[name].label,
      cacheState: R.REQUIRED_SCENARIOS[name].cacheState,
      runs: [],
      measurements: []
    };
  }

  const systemLoadInitial = await B.sampleSystemLoad(1000);
  const environment = {
    generatedAt: startedAt,
    platform: os.platform(),
    release: os.release(),
    osVersion: os.version(),
    arch: os.arch(),
    node: { version: process.version, platform: process.platform, arch: process.arch },
    playwright: { version: require('playwright/package.json').version },
    browser: null,
    runtime: null,
    cpu: {
      model: os.cpus()[0] ? os.cpus()[0].model : 'unknown',
      logicalProcessors: os.cpus().length,
      cores: 4
    },
    memoryTotalMiB: os.totalmem() / 1048576,
    systemLoadInitial
  };
  let raw = null;

  try {
    // Core repeated cycles: cold profile -> stopped worker (no wait) -> stopped worker (wait full SymSpell)
    // plus warm matrix and punctuation in each cycle.
    const coldRuns = [];
    for (let i = 0; i < args.runs; i += 1) {
      const beforeLoad = await B.sampleSystemLoad(500);
      const cycle = await runColdCycle(i, profiles, scenarios);
      cycle.systemLoadBefore = beforeLoad;
      cycle.systemLoadAfter = await B.sampleSystemLoad(500);
      coldRuns.push(cycle);
      console.log(
        `[core ${i + 1}/${args.runs}] cold first=${cycle.timings.firstResponseMs.toFixed(1)} ms` +
          ` handler=${cycle.timings.handlerTotalMs === null ? 'n/a' : cycle.timings.handlerTotalMs.toFixed(1)} ms` +
          ` indexCore=${cycle.timings.indexCoreMs.toFixed(1)} ms` +
          ` symCPU=${cycle.timings.symSpellCpuMs.toFixed(1)} ms`
      );
      if (!environment.browser) {
        environment.browser = {
          kind: 'chromium',
          name: 'Playwright bundled Chromium',
          version: cycle.browserVersion,
          realBrowser: true,
          executableName: path.basename(chromium.executablePath()),
          headlessMode: 'headless=new'
        };
        environment.runtime = {
          extensionServiceWorkerUrl: cycle.extensionWorkerUrl,
          manifest: 'dist/chrome/manifest.json',
          runtimeInventory: B.runtimeInventory(EXTENSION_DIR)
        };
      }
      scenarios.cold_fresh_first.runs.push(cycle);
      scenarios.warm_worker_matrix.runs.push({ runIndex: i, ...cycle.warmMatrix });
      scenarios.punctuation_worker.runs.push({ runIndex: i, mismatches: cycle.punctuationMismatches });
    }
    scenarios.cold_fresh_first.status = 'measured';
    scenarios.cold_fresh_first.reason = '';
    scenarios.warm_worker_matrix.status = 'measured';
    scenarios.warm_worker_matrix.reason = '';
    scenarios.punctuation_worker.status = 'measured';
    scenarios.punctuation_worker.reason = '';
    scenarios.stopped_sw_first.status = 'measured';
    scenarios.stopped_sw_first.reason = '';
    scenarios.stopped_sw_full.status = 'measured';
    scenarios.stopped_sw_full.reason = '';
    for (const cycle of coldRuns) {
      scenarios.stopped_sw_first.runs.push({
        runIndex: cycle.runIndex,
        profileId: cycle.profileId,
        stopped: cycle.stopped.first
      });
      scenarios.stopped_sw_full.runs.push({
        runIndex: cycle.runIndex,
        profileId: cycle.profileId,
        stopped: cycle.stopped.full
      });
    }

    // Memory growth repeats.
    const memoryRuns = [];
    for (let i = 0; i < args.memoryRuns; i += 1) {
      const beforeLoad = await B.sampleSystemLoad(300);
      const r = await runMemoryGrowth(i, profiles, scenarios);
      r.systemLoadBefore = beforeLoad;
      r.systemLoadAfter = await B.sampleSystemLoad(300);
      memoryRuns.push(r);
      console.log(
        `[memory ${i + 1}/${args.memoryRuns}] chars=${r.characters} typing=${r.typingWallMs.toFixed(0)} ms` +
          ` baselineRSS=${r.baseline.processInfo.rssBytes}` +
          ` afterLongRSS=${r.afterLong.processInfo.rssBytes}` +
          ` afterCloseRSS=${r.afterLongClose.processInfo.rssBytes}`
      );
    }
    scenarios.memory_growth.status = 'measured';
    scenarios.memory_growth.reason = '';
    scenarios.memory_growth.runs = memoryRuns;

    // Mode comparisons: normal, aggregate-only, real private/incognito.
    const modeResults = { normal: [], aggregate_only: [], private: [] };
    for (const mode of ['normal', 'aggregate_only', 'private']) {
      for (let i = 0; i < args.modeRuns; i += 1) {
        const beforeLoad = await B.sampleSystemLoad(300);
        const r = await runModeComparison(mode, i, profiles, scenarios);
        r.systemLoadBefore = beforeLoad;
        r.systemLoadAfter = await B.sampleSystemLoad(300);
        modeResults[mode].push(r);
        const scenarioName = mode === 'normal' ? 'mode_normal' : mode === 'aggregate_only' ? 'mode_aggregate_only' : 'mode_private';
        scenarios[scenarioName].runs.push(r);
        console.log(
          `[mode ${mode} ${i + 1}/${args.modeRuns}] messages=${r.messages} cacheHits=${r.cacheHits}` +
            ` typing=${r.typingWallMs.toFixed(0)} ms`
        );
      }
      const scenarioName = mode === 'normal' ? 'mode_normal' : mode === 'aggregate_only' ? 'mode_aggregate_only' : 'mode_private';
      scenarios[scenarioName].status = 'measured';
      scenarios[scenarioName].reason = '';
    }

    const systemLoadFinal = await B.sampleSystemLoad(500);
    const allLoadSamples = [];
    for (const scenario of Object.values(scenarios)) {
      for (const run of scenario.runs || []) {
        if (run && run.systemLoadBefore) allLoadSamples.push({ phase: 'before', ...run.systemLoadBefore });
        if (run && run.systemLoadAfter) allLoadSamples.push({ phase: 'after', ...run.systemLoadAfter });
      }
    }
    const busySamples = allLoadSamples.map((s) => s.busyPct).filter((v) => Number.isFinite(v));
    const freeSamples = allLoadSamples.map((s) => s.freeMemMiB).filter((v) => Number.isFinite(v));
    environment.systemLoadDuringRuns = {
      samples: allLoadSamples.length,
      busyPctMin: busySamples.length ? Math.min(...busySamples) : null,
      busyPctMax: busySamples.length ? Math.max(...busySamples) : null,
      busyPctMean: busySamples.length ? busySamples.reduce((a, b) => a + b, 0) / busySamples.length : null,
      freeMemMiBMin: freeSamples.length ? Math.min(...freeSamples) : null,
      freeMemMiBMax: freeSamples.length ? Math.max(...freeSamples) : null
    };
    raw = {
      schema: R.SCHEMA_VERSION,
      evidenceClass: R.REAL_EVIDENCE_CLASS,
      simulated: false,
      generatedAt: startedAt,
      environment,
      systemLoadFinal,
      runtimeInventory: environment.runtime ? environment.runtime.runtimeInventory : B.runtimeInventory(EXTENSION_DIR),
      scenarios,
      integrity: {
        profiles: profiles.map((p) => p.record),
        noColdWarmMix: true,
        unitsDeclared: true,
        profileCleanupVerified: profiles.every((p) => p.record.cleaned === true),
        attempts: {
          coreRunsRequested: args.runs,
          memoryRunsRequested: args.memoryRuns,
          modeRunsRequested: args.modeRuns
        },
        notes: [
          'All browser measurements use the real Playwright-bundled Chromium 161.0.8219.4 with the MV3 extension loaded from dist/chrome.',
          'Profiles are disposable os.tmpdir()/t9-stage19-e3-* directories; no normal browser profile or personal data is used.',
          'Component hooks are injected into the live service worker via CDP Runtime.evaluate; production files are unchanged.',
          'Heap/external fields are Chromium CDP Runtime.getHeapUsage values; backingStorageSize is the external/ArrayBuffer proxy (not Node external).',
          'Punctuation latency is measured in its own scenario on the punctuationOnly T9_FIX_SELECTION path and is never mixed with typing/query samples.'
        ]
      }
    };
    // Integrity consistency for cache-state tags.
    const cacheStatesByScenario = new Map();
    for (const [name, scenario] of Object.entries(raw.scenarios)) {
      for (const m of scenario.measurements || []) {
        if (!cacheStatesByScenario.has(name)) cacheStatesByScenario.set(name, new Set());
        cacheStatesByScenario.get(name).add(m.tags && m.tags.cacheState);
      }
    }
    raw.integrity.cacheStatesByScenario = Object.fromEntries(
      Array.from(cacheStatesByScenario.entries()).map(([k, v]) => [k, Array.from(v).sort()])
    );
    raw.integrity.noColdWarmMix = Object.entries(raw.integrity.cacheStatesByScenario).every(([name, states]) => {
      if (name === 'warm_worker_matrix') return states.length === 1 && states[0] === 'warm_worker_matrix';
      const expected = R.REQUIRED_SCENARIOS[name] ? R.REQUIRED_SCENARIOS[name].cacheState : null;
      return !expected || (states.length === 1 && states[0] === expected);
    });
    raw.planBudgets = summarizePlanBudgets(EXTENSION_DIR, raw);

    // Optional quality phase only when explicitly requested by env/arg.
    if (process.argv.includes('--quality')) {
      const quality = await runQualityCommandsIfRequested(args);
      raw.quality = quality;
      const qualityFailed = quality.some((q) => q.exitCode !== 0);
      raw.scenarios.quality_metrics = {
        status: qualityFailed ? 'failed' : 'measured',
        reason: qualityFailed ? 'one or more existing quality benchmarks exited non-zero' : '',
        description: 'existing Node quality benchmarks (separate from real-browser measurements)',
        cacheState: 'node_quality_benchmarks',
        runs: quality,
        measurements: [
          {
            metric: 'quality_commands_failed',
            unit: 'count',
            value: quality.filter((q) => q.exitCode !== 0).length,
            tags: { cacheState: 'node_quality_benchmarks' },
            repeat: 0
          }
        ]
      };
    }

    const aggregates = {
      schema: R.AGGREGATES_SCHEMA_VERSION,
      evidenceClass: R.REAL_EVIDENCE_CLASS,
      generatedAt: startedAt,
      environment: {
        browser: environment.browser,
        node: environment.node,
        cpu: environment.cpu,
        memoryTotalMiB: environment.memoryTotalMiB,
        systemLoadInitial,
        systemLoadFinal,
        systemLoadDuringRuns: environment.systemLoadDuringRuns
      },
      units: R.UNITS,
      rows: R.buildAggregateRows(raw)
    };
    fs.writeFileSync(path.join(args.outDir, 'stage19_e3_raw.json'), JSON.stringify(raw, null, 2), 'utf8');
    fs.writeFileSync(path.join(args.outDir, 'stage19_e3_aggregates.json'), JSON.stringify(aggregates, null, 2), 'utf8');
    fs.writeFileSync(
      path.join(args.outDir, 'stage19_e3_aggregates.csv'),
      R.formatAggregatesCsv(aggregates.rows),
      'utf8'
    );
    const validation = R.validateReport(raw, { requireAll: !args.allowPartial });
    fs.writeFileSync(
      path.join(args.outDir, 'stage19_e3_validation.json'),
      JSON.stringify(validation, null, 2),
      'utf8'
    );
    console.log(`[output] ${args.outDir}`);
    console.log(`[validation] valid=${validation.valid}${validation.errors.length ? ' errors=' + validation.errors.length : ''}`);
    const qualityFailed = Boolean(raw.scenarios.quality_metrics && raw.scenarios.quality_metrics.status === 'failed');
    if (!validation.valid) {
      for (const err of validation.errors) console.error('  - ' + err);
      process.exitCode = 1;
    }
    if (qualityFailed) {
      console.error('[quality] one or more existing quality benchmarks failed; see raw report/logs');
      process.exitCode = 1;
    }
    return raw;
  } finally {
    for (const entry of profiles) {
      if (!entry.record.cleaned) {
        try {
          cleanupProfile(entry);
        } catch (err) {
          console.error(`[cleanup] failed for ${entry.record.profileId}: ${err.message}`);
        }
      }
    }
    if (raw && !fs.existsSync(path.join(args.outDir, 'stage19_e3_validation.json'))) {
      // Best-effort evidence on failure path.
      try {
        fs.writeFileSync(path.join(args.outDir, 'stage19_e3_raw_failed.json'), JSON.stringify(raw, null, 2), 'utf8');
      } catch (_) {}
    }
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('STAGE19_E3_OBSERVATORY_ERROR:', err && err.stack ? err.stack : err);
    process.exitCode = 1;
  });
}

module.exports = {
  PRIMARY_QUERY,
  WARM_CASES,
  PUNCTUATION_CASES,
  PUNCTUATION_BASE,
  MODE_TOKENS,
  responseCore,
  extractColdTimings,
  parseArgs,
  summarizePlanBudgets
};
