'use strict';
const { confirmPrivacyExport } = require('./helpers/confirm_privacy_export');

const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI, asAdminChrome, fixtureSenderForDirectTest } = require('./helpers/mock_sender');
const vm = require('vm');
const assert = require('assert');
const {
  tick,
  waitUntil,
  MockDocument,
  MockEvent,
  createRuntimeHarness,
  clone
} = require('./helpers/mock_env');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');

function createIncognitoCapableBg(rootDir) {
  const storageData = { ...require('./helpers/disclosure').accepted(),
    enabled: true,
    learningEnabled: true,
    autoLearnThreshold: 1,
    yoMode: 'force',
    hyphenSupport: true,
    bigramSuggestions: true,
    semanticRerank: true,
    neuralRerank: true,
    sessionVocabulary: true,
    showSuggestions: true,
    backspaceUndoEnabled: true,
    adaptiveAutocorrect: true,
    showAutocorrectToast: true,
    maxSuggestions: 5
  };
  const storageListeners = [];
  const bgMessageListeners = [];
  const sources = {};
  for (const f of ['languages.js', 'settings.js', 'engine.js', 'emoji.js', 'background.js', 'content.js', 'options.js']) {
    sources[f] = fs.readFileSync(path.join(rootDir, f), 'utf8');
  }

  function makeChrome(isBg, defaultSender = {}) {
    return {
      runtime: {
        lastError: null,
        getURL: (rel) => rel === '' ? EXTENSION_BASE : path.join(rootDir, rel),
        onMessage: {
          addListener: (fn) => {
            if (isBg) bgMessageListeners.push(fn);
          }
        },
        onInstalled: { addListener() {} },
        sendMessage(msg, cb, senderOverride) {
          msg = require('./helpers/disclosure').editorMessage(storageData, msg);
          return new Promise((resolve, reject) => {
            let settled = false;
            const finish = (resp) => {
              if (settled) return;
              settled = true;
              const out = clone(resp);
              if (typeof cb === 'function') cb(out);
              resolve(out);
            };
            let handled = false;
            const sender = senderOverride !== undefined ? senderOverride : defaultSender;
            for (const fn of bgMessageListeners) {
              if (fn(msg, sender, finish) === true) handled = true;
            }
            if (!handled && !settled) {
              reject(new Error('Unhandled message: ' + msg.type));
            }
          });
        }
      },
      storage: {
        local: {
          get(keys, cb) {
            const out = {};
            if (keys == null) {
              for (const k of Object.keys(storageData)) out[k] = clone(storageData[k]);
            } else if (typeof keys === 'string') {
              if (keys in storageData) out[keys] = clone(storageData[keys]);
            } else if (Array.isArray(keys)) {
              for (const k of keys) if (k in storageData) out[k] = clone(storageData[k]);
            } else if (typeof keys === 'object') {
              for (const k of Object.keys(keys)) {
                out[k] = k in storageData ? clone(storageData[k]) : clone(keys[k]);
              }
            }
            if (typeof cb === 'function') cb(out);
            return Promise.resolve(out);
          },
          set(items, cb) {
            const changes = {};
            for (const k of Object.keys(items)) {
              changes[k] = { oldValue: clone(storageData[k]), newValue: clone(items[k]) };
              storageData[k] = clone(items[k]);
            }
            for (const fn of [...storageListeners]) fn(clone(changes), 'local');
            if (typeof cb === 'function') cb();
            return Promise.resolve();
          },
          clear(cb) {
            const changes = {};
            for (const k of Object.keys(storageData)) {
              changes[k] = { oldValue: clone(storageData[k]), newValue: undefined };
              delete storageData[k];
            }
            for (const fn of [...storageListeners]) fn(clone(changes), 'local');
            if (typeof cb === 'function') cb();
            return Promise.resolve();
          },
          getBytesInUse(_k, cb) {
            cb(Buffer.byteLength(JSON.stringify(storageData), 'utf8'));
          }
        },
        onChanged: { addListener: (fn) => storageListeners.push(fn) }
      }
    };
  }

  const bgObj = {
    console, setTimeout, clearTimeout, performance: globalThis.performance, URL,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    chrome: makeChrome(true),
    fetch(p) {
      const buf = fs.readFileSync(p);
      return Promise.resolve({
        ok: true,
        body: new Blob([buf]).stream(),
        arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
        text: () => Promise.resolve(buf.toString('utf8')),
        json: () => Promise.resolve(JSON.parse(buf.toString('utf8')))
      });
    },
    importScripts(...files) {
      for (const f of files) {
        vm.runInContext(fs.readFileSync(path.join(rootDir, f), 'utf8'), bgCtx, { filename: f });
      }
    }
  };
  bgObj.globalThis = bgObj;
  bgObj.self = bgObj;
  const bgCtx = vm.createContext(bgObj);
  vm.runInContext(sources['background.js'], bgCtx, { filename: 'background.js' });

  const normalClient = makeChrome(false, { tab: { incognito: false } });
  const incognitoClient = makeChrome(false, { tab: { incognito: true } });

  return {
    sources,
    storageData,
    bgCtx,
    normalClient,
    incognitoClient,
    send: (msg) => normalClient.runtime.sendMessage(msg, undefined, fixtureSenderForDirectTest(msg, { tab: { incognito: false } })),
    sendIncognito: (msg) => incognitoClient.runtime.sendMessage(msg)
  };
}

function buildOptionsDom(optionsHtml) {
  const optDoc = new MockDocument();
  const htmlIds = [...optionsHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  for (const id of htmlIds) {
    let tag = 'div';
    const attrs = {};
    if (id.startsWith('opt-')) {
      if (['opt-aggressiveness', 'opt-yo-mode', 'opt-accept-key', 'opt-digit-mode', 'opt-priority-language', 'opt-layout-direction', 'opt-popup-layout', 'opt-popup-placement', 'opt-popup-density', 'opt-snippet-trigger', 'opt-site-mode'].includes(id)) {
        tag = 'select';
      } else if (['opt-min-prefix', 'opt-min-autocorrect', 'opt-max-suggestions', 'opt-popup-delay', 'opt-popup-font-size', 'opt-popup-radius', 'opt-popup-opacity', 'opt-toast-duration', 'opt-learn-threshold'].includes(id)) {
        tag = 'input'; attrs.type = 'range';
      } else if (id === 'opt-accent-color') {
        tag = 'input'; attrs.type = 'color';
      } else {
        tag = 'input'; attrs.type = 'checkbox';
      }
    } else if (id.startsWith('exp-')) {
      tag = 'input'; attrs.type = 'checkbox'; attrs.checked = true;
    } else if (id.startsWith('btn-')) {
      tag = 'button';
    } else if (id === 'input-bulk-words' || id === 'input-snippet-expansion') {
      tag = 'textarea';
    } else if (id === 'input-snippet-case-sensitive' || id === 'filter-undone-only') {
      tag = 'input'; attrs.type = 'checkbox';
    } else if (id === 'input-import-json') {
      tag = 'input'; attrs.type = 'file';
    } else if (id.startsWith('input-')) {
      tag = 'input'; attrs.type = 'text';
    } else if (id.endsWith('-form')) {
      tag = 'form';
    } else if (id === 'snippets-table-body' || id === 'autocorrect-log-body') {
      tag = 'tbody';
    } else if (id.endsWith('-list')) {
      tag = 'ul';
    }
    const el = optDoc.createElement(tag);
    el.setAttribute('id', id);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'checked') el.checked = Boolean(v);
      else el.setAttribute(k, v);
    }
    optDoc.body.appendChild(el);
  }
  return optDoc;
}

async function runTests() {
  const env = createIncognitoCapableBg(ROOT);
  await env.send({ type: 'T9_STATS', waitSymSpell: true });
  await env.send({ type: 'T9_CLEAR_USAGE_METRICS' });

  // 1. Suggestion source propagation on real queries (userDict, session, ngram, morph, neural)
  await env.send({ type: 'T9_USER_DICT_ADD', word: 'супертаска' });
  const qUser = await env.send({ type: 'T9_QUERY', prefix: 'суперта', limit: 5 });
  assert.strictEqual(qUser.suggestions[0], 'супертаска');
  assert.strictEqual(qUser.suggestionSources[0], 'userDict', `Expected userDict source, got ${JSON.stringify(qUser.suggestionSources)}`);

  const qSess = await env.send({
    type: 'T9_QUERY',
    prefix: 'click',
    sessionWords: [{ word: 'ClickHouse', count: 3, isProper: true }],
    limit: 5
  });
  const chIdx = qSess.suggestions.indexOf('ClickHouse');
  assert(chIdx >= 0, 'Expected ClickHouse in session query');
  assert.strictEqual(qSess.suggestionSources[chIdx], 'session', `Expected session source, got ${JSON.stringify(qSess.suggestionSources)}`);

  const qNext = await env.send({ type: 'T9_NEXT_WORD', prevWord: 'привет', limit: 5 });
  assert(qNext.suggestions.length > 0 && qNext.suggestionSources.length === qNext.suggestions.length);
  assert(qNext.suggestionSources.includes('ngram'), `Expected ngram source in next-word, got ${JSON.stringify(qNext.suggestionSources)}`);

  const qNeural = await env.send({
    type: 'T9_QUERY',
    prefix: 'in',
    prev4Word: 'the',
    prev3Word: 'client',
    prev2Word: 'pay',
    prevWord: 'the',
    leftContext: ['the', 'client', 'needs', 'to', 'pay', 'the'],
    topicWords: ['bank', 'payment', 'contract'],
    neuralRerank: true,
    limit: 5
  });
  assert(Array.isArray(qNeural.suggestionSources) && qNeural.suggestionSources.length === qNeural.suggestions.length);
  assert(
    qNeural.suggestionSources.includes('neural') || qNeural.suggestionSources.includes('ngram'),
    `Expected neural or ngram source tags, got ${JSON.stringify(qNeural.suggestionSources)}`
  );
  console.log('✓ Suggestion sources propagated cleanly (userDict, session, ngram, neural)');

  // 2. Incognito guard: zero accumulation in usageMetrics, typingStats, autocorrectLog, learning & dismissals
  const statsBeforeInc = await env.send({ type: 'T9_STATS' });
  const incQuery = await env.sendIncognito({ type: 'T9_QUERY', prefix: 'прив', limit: 5 });
  assert(incQuery.ok && incQuery.suggestions.includes('привет'), 'Incognito T9_QUERY must still return suggestions');
  await env.sendIncognito({ type: 'T9_AUTOCORRECT', word: 'првиет' });
  const incLearn = await env.sendIncognito({ type: 'T9_LEARN_WORD', word: 'секретикслово' });
  assert.strictEqual(incLearn.added, false);
  await env.sendIncognito({ type: 'T9_COMMIT_WORD', word: 'инкогнитослово', prevWord: 'тайный', learningEnabled: true, autoLearnThreshold: 1 });
  await env.sendIncognito({ type: 'T9_RECORD_SELECTION', word: 'секрет', prevWord: 'мой', acceptedSuggestion: true, charsSaved: 5, rank: 1, source: 'ngram' });
  await env.sendIncognito({ type: 'T9_RECORD_DISMISSAL', prefix: 'при', word: 'привет' });
  await env.sendIncognito({ type: 'T9_LOG_AUTOCORRECT', id: 'inc-ac-1', original: 'првиет', replaced: 'привет', reason: 'typo' });
  await env.sendIncognito({ type: 'T9_MARK_AUTOCORRECT_UNDO', id: 'inc-ac-1', original: 'првиет', replaced: 'привет', reason: 'typo' });
  await env.sendIncognito({ type: 'T9_REPORT_LATENCY', samples: [1.5, 2.5] });
  await env.sendIncognito({ type: 'T9_REPORT_TYPING_STATS', suggestionsAccepted: 3, charsSaved: 12, speed: {manual: 300, activeMs: 60000} });
  assert.strictEqual((await env.send({type: 'T9_STATS'})).typingStats.today.speed.manual, 0);
  await env.sendIncognito({ type: 'T9_RECORD_USAGE_EVENT', kind: 'suggestion_shown', count: 5 });
  await env.sendIncognito({ type: 'T9_RECORD_USAGE_EVENT', kind: 'snippet_applied', id: 'inc-sn-1' });
  await env.sendIncognito({ type: 'T9_RECORD_USAGE_EVENT', kind: 'autocorrect_late_edit', id: 'inc-ac-1', reason: 'typo' });

  const statsAfterInc = await env.send({ type: 'T9_STATS' });
  assert.strictEqual(statsAfterInc.userDictCount, statsBeforeInc.userDictCount, 'Incognito must not add to userDict');
  assert.strictEqual(statsAfterInc.boostCount, statsBeforeInc.boostCount, 'Incognito must not add boosts');
  assert.strictEqual(statsAfterInc.bigramCount, statsBeforeInc.bigramCount, 'Incognito must not add bigrams');
  assert.strictEqual(statsAfterInc.dismissalCount, statsBeforeInc.dismissalCount, 'Incognito must not add dismissals');
  assert.strictEqual(statsAfterInc.autocorrectLog.length, statsBeforeInc.autocorrectLog.length, 'Incognito must not log autocorrects');
  assert.strictEqual(statsAfterInc.usageMetrics.suggestions.shown, 0, 'Incognito must not increment shown');
  assert.strictEqual(statsAfterInc.usageMetrics.suggestions.acceptedTotal, 0, 'Incognito must not increment accepted');
  assert.strictEqual(statsAfterInc.usageMetrics.suggestions.dismissed, 0, 'Incognito must not increment dismissed');
  assert.strictEqual(statsAfterInc.usageMetrics.autocorrectTotals.applied, 0, 'Incognito must not increment autocorrect applied');
  assert.strictEqual(statsAfterInc.usageMetrics.latency.count, statsBeforeInc.usageMetrics.latency.count, 'Incognito must not record latency');
  assert.strictEqual(statsAfterInc.typingStats.allTime.corrections, statsBeforeInc.typingStats.allTime.corrections);
  assert.strictEqual(statsAfterInc.typingStats.allTime.suggestions, statsBeforeInc.typingStats.allTime.suggestions);
  console.log('✓ Incognito guard (sender.tab.incognito) blocked all metrics & learning');

  // 3. Cumulative counters, all 6 autocorrect types, undo dedup, latency histogram & zero-words privacy
  await env.send({ type: 'T9_CLEAR_USAGE_METRICS' });
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'suggestion_shown', count: 4 });
  await env.send({ type: 'T9_RECORD_SELECTION', word: 'супертаска', acceptedSuggestion: true, charsSaved: 4, rank: 1, source: 'userDict' });
  await env.send({ type: 'T9_RECORD_SELECTION', word: 'привет', acceptedSuggestion: true, charsSaved: 3, rank: 2, source: 'ngram' });
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'suggestion_accepted', rank: 4, source: 'neural' });
  await env.send({ type: 'T9_RECORD_DISMISSAL', prefix: 'те', word: 'тест' });

  await env.send({ type: 'T9_LOG_AUTOCORRECT', id: 'm-1', original: 'првиет', replaced: 'привет', reason: 'typo' });
  await env.send({ type: 'T9_LOG_AUTOCORRECT', id: 'm-2', original: 'ghbdtn', replaced: 'привет', reason: 'layout' });
  await env.send({ type: 'T9_LOG_AUTOCORRECT', id: 'm-3', original: 'a apple', replaced: 'an apple', reason: 'lookback' });
  await env.send({ type: 'T9_LOG_AUTOCORRECT', id: 'm-4', original: 'ком пьютер', replaced: 'компьютер', reason: 'join' });
  await env.send({ type: 'T9_LOG_AUTOCORRECT', id: 'm-5', original: 'нравиться', replaced: 'нравится', reason: 'context' });
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'snippet_applied', id: 'sn-1' });

  // Undo m-1 twice (second must NOT double-count!)
  await env.send({ type: 'T9_MARK_AUTOCORRECT_UNDO', id: 'm-1', original: 'првиет', replaced: 'привет', reason: 'typo' });
  await env.send({ type: 'T9_MARK_AUTOCORRECT_UNDO', id: 'm-1', original: 'првиет', replaced: 'привет', reason: 'typo' });
  // Late edit on m-2; late edit on already-undone m-1 must be ignored
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'autocorrect_late_edit', id: 'm-2', reason: 'layout' });
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'autocorrect_late_edit', id: 'm-1', reason: 'typo' });
  // Latency samples spanning multiple buckets
  await env.send({ type: 'T9_REPORT_LATENCY', samples: [0.4, 1.2, 2.0, 3.5, 10.0, 20.0] });
  await tick(1300); // wait for debounced storage write

  const rawSaved = env.storageData.usageMetrics;
  assert(rawSaved && typeof rawSaved === 'object', 'usageMetrics must be persisted to chrome.storage.local');
  const rawSavedJson = JSON.stringify(rawSaved);
  for (const secretWord of ['супертаска', 'првиет', 'привет', 'ghbdtn', 'компьютер', 'нравится', 'apple']) {
    assert(!rawSavedJson.includes(secretWord), `usageMetrics must NEVER store words (found "${secretWord}")`);
  }

  const stMetrics = (await env.send({ type: 'T9_STATS' })).usageMetrics;
  assert.strictEqual(stMetrics.suggestions.shown, 4);
  assert.strictEqual(stMetrics.suggestions.acceptedRank1, 1);
  assert.strictEqual(stMetrics.suggestions.acceptedRank2, 1);
  assert.strictEqual(stMetrics.suggestions.acceptedRank3Plus, 1);
  assert.strictEqual(stMetrics.suggestions.acceptedTotal, 3);
  assert.strictEqual(stMetrics.suggestions.dismissed, 1);
  assert.strictEqual(stMetrics.sources.userDict, 1);
  assert.strictEqual(stMetrics.sources.ngram, 1);
  assert.strictEqual(stMetrics.sources.neural, 1);
  assert(Math.abs(stMetrics.acceptRate - 0.75) < 1e-6, `Expected acceptRate=0.75, got ${stMetrics.acceptRate}`);

  assert.strictEqual(stMetrics.autocorrect.typo.applied, 1);
  assert.strictEqual(stMetrics.autocorrect.typo.undone, 1);
  assert.strictEqual(stMetrics.autocorrect.typo.lateEdited, 0, 'Undone autocorrect must not double-count as lateEdited');
  assert.strictEqual(stMetrics.autocorrect.layout.applied, 1);
  assert.strictEqual(stMetrics.autocorrect.layout.lateEdited, 1);
  assert.strictEqual(stMetrics.autocorrect.lookback.applied, 1);
  assert.strictEqual(stMetrics.autocorrect['split/merge'].applied, 1);
  assert.strictEqual(stMetrics.autocorrect['ru-morph'].applied, 1);
  assert.strictEqual(stMetrics.autocorrect.snippet.applied, 1);
  assert.strictEqual(stMetrics.autocorrectTotals.applied, 6);
  assert.strictEqual(stMetrics.autocorrectTotals.undone, 1);
  assert.strictEqual(stMetrics.autocorrectTotals.lateEdited, 1);
  assert(Math.abs(stMetrics.revertRate - 1 / 6) < 1e-6);
  assert(Math.abs(stMetrics.totalEditRate - 2 / 6) < 1e-6);
  assert(stMetrics.latency.count >= 6);
  assert(stMetrics.latency.p50Ms > 0 && stMetrics.latency.p95Ms >= stMetrics.latency.p50Ms);
  console.log(`✓ usageMetrics counters, 6 types, dedup, histogram (p50=${stMetrics.latency.p50Label}, p95=${stMetrics.latency.p95Label}) & privacy verified`);

  // 4. Options UI #diag-usage & selective JSON export/import (#exp-usage-metrics)
  const optionsHtml = fs.readFileSync(path.join(ROOT, 'options.html'), 'utf8');
  assert(optionsHtml.includes('id="diag-usage"'), 'options.html missing #diag-usage');
  assert(optionsHtml.includes('id="exp-usage-metrics"'), 'options.html missing #exp-usage-metrics');

  const optDoc = buildOptionsDom(optionsHtml);
  let lastExportedBlob = null;
  const mockUrl = function (u) { return new URL(u); };
  mockUrl.createObjectURL = (b) => { lastExportedBlob = b; return 'blob:t9-usage'; };
  mockUrl.revokeObjectURL = () => {};

  const optCtx = vm.createContext({
    console, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, Number, String, Boolean, parseFloat, parseInt, isNaN,
    Blob,
    URL: mockUrl,
    performance: globalThis.performance,
    setTimeout, clearTimeout,
    requestAnimationFrame: (f) => f(),
    navigator: { userAgent: 'Chrome/130' },
    window: { location: { href: 'chrome-extension://id/options.html', protocol: 'chrome-extension:', hostname: 'id' }, innerWidth: 1200, innerHeight: 800, scrollX: 0, scrollY: 0, getSelection: () => optDoc.getSelection(), getComputedStyle: () => ({}), addEventListener() {}, matchMedia: () => ({ matches: false }) },
    document: optDoc,
    chrome: asAdminChrome(env.normalClient)
  });
  optCtx.globalThis = optCtx;
  vm.runInContext(env.sources['languages.js'] + '\n' + env.sources['settings.js'] + '\n' + env.sources['options.js'], optCtx);
  await waitUntil(() => optDoc.getElementById('diag-usage').textContent.includes('75.0%'), 800);

  assert.strictEqual(env.storageData.autocorrectLog.find(row => row.id === 'm-2').lateEdited, true);
  assert(!env.storageData.autocorrectLog.find(row => row.id === 'm-1').lateEdited);
  const statuses = () => Array.from(optDoc.getElementById('autocorrect-log-body').childNodes,
    tr => tr.childNodes[3].childNodes[0].textContent);
  assert(statuses().includes('Поздняя правка (≤10 с)'));
  assert(statuses().includes('Без отмены Backspace'));
  const diagText = optDoc.getElementById('diag-usage').textContent;
  assert(diagText.includes('Accept: 75.0% (3/4)'), `Unexpected #diag-usage text: "${diagText}"`);
  // Primary revert rate excludes snippets (5 core autocorrects: 1 undone, 1 lateEdited => 20.0% and 40.0%)
  assert(diagText.includes('Revert BS: 20.0% (1/5)'), `Unexpected #diag-usage non-snippet revert text: "${diagText}"`);
  assert(diagText.includes('BS + поздн. (≤10 с): 40.0% (2/5)'), `Unexpected #diag-usage non-snippet late-edit text: "${diagText}"`);
  const diagSub = optDoc.getElementById('diag-usage-sub').textContent;
  assert(
    diagSub.includes('neural:1') && diagSub.includes('сниппеты 0/1') && diagSub.includes('поздн. правки 1') && diagSub.includes('ответ p50') && diagSub.includes('p95'),
    `Unexpected #diag-usage-sub: "${diagSub}"`
  );

  // 4b. Control case (D3): 495 snippets, 5 core autocorrects, 1 undo => 20.0% (1/5), NOT 0.2% (1/500)
  await env.send({ type: 'T9_CLEAR_USAGE_METRICS' });
  for (let i = 0; i < 495; i += 1) {
    await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'snippet_applied', id: `ctrl-sn-${i}` });
  }
  for (let i = 0; i < 5; i += 1) {
    await env.send({ type: 'T9_LOG_AUTOCORRECT', id: `ctrl-ac-${i}`, original: 'првиет', replaced: 'привет', reason: 'typo' });
  }
  await env.send({ type: 'T9_MARK_AUTOCORRECT_UNDO', id: 'ctrl-ac-0', original: 'првиет', replaced: 'привет', reason: 'typo' });
  // Also add 3 punctuation events (1 undone) — must stay separate from core autocorrects!
  for (let i = 0; i < 3; i += 1) {
    await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'punctuation_applied', id: `ctrl-pu-${i}` });
  }
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'punctuation_undone', id: 'ctrl-pu-0' });
  const ctrlMetrics = (await env.send({ type: 'T9_STATS' })).usageMetrics;
  assert.strictEqual(ctrlMetrics.version, 2);
  assert.strictEqual(ctrlMetrics.autocorrectTotals.nonSnippetApplied, 5, 'Must count 5 core autocorrects');
  assert.strictEqual(ctrlMetrics.autocorrectTotals.nonSnippetUndone, 1, 'Must count 1 core undo');
  assert.strictEqual(ctrlMetrics.autocorrectTotals.snippetApplied, 495, 'Must track 495 snippets separately');
  assert.strictEqual(ctrlMetrics.autocorrectTotals.punctuationApplied, 3, 'Must track 3 punctuation edits separately');
  assert.strictEqual(ctrlMetrics.autocorrectTotals.punctuationUndone, 1, 'Must track 1 punctuation undo separately');
  assert(Math.abs(ctrlMetrics.nonSnippetRevertRate - 0.2) < 1e-6, `Expected 20% revert rate, got ${ctrlMetrics.nonSnippetRevertRate}`);
  assert.strictEqual(ctrlMetrics.semanticGate.eligibleApplied, 5);
  assert.strictEqual(ctrlMetrics.semanticGate.eligible, false, '495 snippets + 5 autocorrects must NOT satisfy 500-autocorrect semantic gate');

  // Verify UI renders 20.0% (1/5) + separate snippets & punctuation
  const btnRefreshDiag = optDoc.getElementById('btn-refresh-diag');
  assert(btnRefreshDiag, 'options.html must have #btn-refresh-diag');
  btnRefreshDiag.click();
  // The previous phase also had 20.0% (1/5). Wait for the newly rendered
  // separate counters rather than accepting stale diagnostics from that phase.
  await waitUntil(() =>
    optDoc.getElementById('diag-usage').textContent.includes('20.0% (1/5)') &&
    optDoc.getElementById('diag-usage-sub').textContent.includes('сниппеты 0/495') &&
    optDoc.getElementById('diag-usage-sub').textContent.includes('пунктуация 1/3'), 800);
  const ctrlDiag = optDoc.getElementById('diag-usage').textContent;
  const ctrlDiagSub = optDoc.getElementById('diag-usage-sub').textContent;
  assert(ctrlDiag.includes('Revert BS: 20.0% (1/5)'), `Control UI must show 20.0% (1/5), got "${ctrlDiag}"`);
  assert(ctrlDiagSub.includes('сниппеты 0/495'), `Control UI sub must show snippets separately, got "${ctrlDiagSub}"`);
  assert(ctrlDiagSub.includes('пунктуация 1/3'), `Control UI sub must show punctuation separately, got "${ctrlDiagSub}"`);

  // 4c. Separate latency histograms (ready / engine / client / render) + T9_NEXT_WORD + no double counting + no batch avg in histogram
  await env.send({ type: 'T9_CLEAR_USAGE_METRICS' });
  await env.send({ type: 'T9_QUERY', prefix: 'прив', limit: 5 });
  await env.send({ type: 'T9_QUERY', prefix: 'прив', limit: 5 }); // cache hit
  await env.send({ type: 'T9_NEXT_WORD', prevWord: 'привет', limit: 5 });
  await env.send({
    type: 'T9_REPORT_LATENCY',
    entries: [
      { stage: 'client', ms: 6.0, msgType: 'T9_QUERY' },
      { stage: 'client', ms: 8.0, msgType: 'T9_NEXT_WORD' },
      { stage: 'render', ms: 12.0, msgType: 'T9_QUERY' }
    ]
  });
  // Legacy batch sumMs/count must NOT be added as a fake single observation into percentile histogram
  await env.send({ type: 'T9_REPORT_LATENCY', sumMs: 500.0, count: 10 });
  const latMetrics = (await env.send({ type: 'T9_STATS' })).usageMetrics.latency;
  assert.strictEqual(latMetrics.engine.count, 3, `Expected 3 engine samples (2 T9_QUERY + 1 T9_NEXT_WORD), got ${latMetrics.engine.count}`);
  assert.strictEqual(latMetrics.ready.count, 3, `Expected 3 ready samples, got ${latMetrics.ready.count}`);
  assert.strictEqual(latMetrics.client.count, 2, `Expected 2 client samples (no double counting & no sumMs/count), got ${latMetrics.client.count}`);
  assert.strictEqual(latMetrics.render.count, 1, `Expected 1 render sample, got ${latMetrics.render.count}`);
  assert.strictEqual(latMetrics.byMessageType.T9_NEXT_WORD.engine.count, 1, 'T9_NEXT_WORD must record engine latency');
  assert.strictEqual(latMetrics.byMessageType.T9_NEXT_WORD.client.count, 1, 'T9_NEXT_WORD must record client latency');
  assert(latMetrics.byMessageType.T9_QUERY.cacheHits >= 1, 'T9_QUERY must track cache hits');
  assert(latMetrics.client.p95Ms <= 8, `Legacy sumMs/count average (50ms) must NOT pollute client p95 (${latMetrics.client.p95Ms})`);

  // 4d. Legacy v1 series must NOT merge into v2 series
  const v1Normalized = env.bgCtx.normalizeUsageMetrics({
    version: 1,
    suggestions: { shown: 99, acceptedRank1: 50, acceptedRank2: 0, acceptedRank3Plus: 0, dismissed: 10 },
    autocorrect: { typo: { applied: 600, undone: 1, lateEdited: 0 } },
    latency: { buckets: [10, 0, 0, 0, 0, 0, 0, 0, 0, 0], count: 10, sumMs: 4 }
  });
  assert.strictEqual(v1Normalized.version, 2);
  assert.strictEqual(v1Normalized.legacySeriesDiscarded, true, 'Legacy v1 series must be flagged as discarded');
  assert.strictEqual(v1Normalized.autocorrect.typo.applied, 0, 'Legacy v1 autocorrects must NEVER merge into v2 semantic gate');
  assert.strictEqual(v1Normalized.latency.engine.count, 0, 'Legacy v1 mixed latency must NEVER merge into v2');

  // Legacy counters are independent. Two outcomes cannot be reconciled to unique views.
  await env.normalClient.storage.local.set({usageMetrics: {
    version: 2, suggestions: {shown: 4839, dismissed: 4830, acceptedRank1: 11}, sources: {ngram: 9}
  }});
  const historical = (await env.send({type: 'T9_STATS'})).usageMetrics;
  assert.strictEqual(historical.sources.unknown, 2);
  assert.strictEqual(historical.suggestions.dismissed + historical.suggestions.acceptedTotal -
    historical.suggestions.shown, 2);
  assert.strictEqual(historical.views.inline.shown, 0);
  for (const surface of ['inline', 'chip', 'popup']) {
    for (const event of ['shown', 'accepted', 'shown', 'continued', 'shown', 'closed']) {
      await env.send({type: 'T9_RECORD_USAGE_EVENT', kind: 'suggestion_view', surface, event});
    }
  }
  const splitViews = (await env.send({type: 'T9_STATS'})).usageMetrics.views;
  for (const row of Object.values(splitViews)) {
    assert.deepStrictEqual([row.shown, row.accepted, row.closed, row.continued], [3, 1, 1, 1]);
  }

  // 17.6-A: the full series and the most recent 50 entries have independent lifetimes.
  const gateText = part => optDoc.getElementById('diag-gate-' + part).textContent;
  for (const [applied, undone, eligible] of [[499, 9, false], [500, 9, true], [500, 10, false]]) {
    await env.normalClient.storage.local.set({usageMetrics: {version: 2, autocorrect: {
      typo: {applied, undone, lateEdited: 20}, snippet: {applied: 300}, punctuation: {applied: 70}
    }}});
    const gate = (await env.send({type: 'T9_STATS'})).usageMetrics.semanticGate;
    assert.strictEqual(gate.eligible, eligible);
    btnRefreshDiag.click();
    await waitUntil(() => gateText('undo').includes(undone + '/' + applied + ' ('), 1000);
    assert.strictEqual(gateText('volume').endsWith('· выполнено'), applied >= 500);
    assert.strictEqual(gateText('undo').endsWith('· выполнено'), undone / applied < 0.02);
  }
  await env.send({type: 'T9_CLEAR_AUTOCORRECT_LOG'});
  const fixture = {version: 2, views: splitViews, suggestions: {shown: 4}, autocorrect: {
    typo: {applied: 78, undone: 11, lateEdited: 7}, layout: {applied: 1},
    'ru-morph': {applied: 2}, punctuation: {applied: 7}
  }};
  await env.normalClient.storage.local.set({usageMetrics: fixture, autocorrectLog: Array.from({length: 50},
    (_, i) => ({id: 'fixture-' + i, original: 'a', replaced: 'b', undoneByBackspace: i < 6}))});
  btnRefreshDiag.click();
  await waitUntil(() => gateText('volume').includes('81/500'), 1000);
  assert(gateText('undo').includes('11/81 (13,6%)'));
  assert(gateText('late').includes('10 с — 7'));
  assert(gateText('late').includes('18/81 (22,2%)'));
  const filter = optDoc.getElementById('filter-undone-only');
  filter.checked = true;
  filter.dispatchEvent(new MockEvent('change', {bubbles: true}));
  assert.strictEqual(optDoc.getElementById('autocorrect-log-body').childNodes.length, 6);
  await env.send({type: 'T9_CLEAR_AUTOCORRECT_LOG'});
  assert.strictEqual((await env.send({type: 'T9_STATS'})).usageMetrics.semanticGate.eligibleApplied, 81);
  assert.strictEqual(env.storageData.autocorrectLog.length, 0);
  // Export and restore only the numeric fixture.
  await tick(30);

  // Selective export EXCLUDES when unchecked
  const expCb = optDoc.getElementById('exp-usage-metrics');
  const btnExport = optDoc.getElementById('btn-export-json');
  const btnImport = optDoc.getElementById('input-import-json');
  expCb.checked = false;
  lastExportedBlob = null;
  confirmPrivacyExport(optDoc);
  await tick(30);
  const exclObj = JSON.parse(await lastExportedBlob.text());
  assert(!('usageMetrics' in exclObj.data), 'Unchecked #exp-usage-metrics must omit usageMetrics');

  // Selective export INCLUDES when checked
  expCb.checked = true;
  lastExportedBlob = null;
  confirmPrivacyExport(optDoc);
  await tick(30);
  const inclJsonText = await lastExportedBlob.text();
  const inclObj = JSON.parse(inclJsonText);
  assert(inclObj.data.usageMetrics && inclObj.data.usageMetrics.suggestions.shown === 4);

  // Reset via T9_CLEAR_USAGE_METRICS & import back
  await env.send({ type: 'T9_CLEAR_USAGE_METRICS' });
  assert.strictEqual((await env.send({ type: 'T9_STATS' })).usageMetrics.suggestions.shown, 0);
  btnImport.files = [{ size: inclJsonText.length, text: () => Promise.resolve(inclJsonText) }];
  btnImport.dispatchEvent(new MockEvent('change', { bubbles: true }));
  await waitUntil(() => Boolean(env.storageData.usageMetrics && env.storageData.usageMetrics.suggestions && env.storageData.usageMetrics.suggestions.shown === 4), 800);
  assert.strictEqual((await env.send({ type: 'T9_STATS' })).usageMetrics.suggestions.shown, 4, 'Import must restore usageMetrics');

  const restoredGate = (await env.send({type: 'T9_STATS'})).usageMetrics.semanticGate;
  assert.deepStrictEqual([restoredGate.eligibleApplied, restoredGate.undone, restoredGate.lateEdited], [81, 11, 7]);
  assert.strictEqual(env.storageData.autocorrectLog.length, 0);
  assert(!('autocorrectLog' in inclObj.data));
  assert.strictEqual((await env.send({type: 'T9_STATS'})).usageMetrics.views.popup.continued, 1);

  // Verify T9_CLEAR_TYPING_STATS and T9_FULL_RESET clear usageMetrics
  await env.send({ type: 'T9_CLEAR_TYPING_STATS' });
  assert.strictEqual((await env.send({ type: 'T9_STATS' })).usageMetrics.autocorrectTotals.applied, 0);
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'suggestion_shown', count: 2 });
  await env.send({ type: 'T9_FULL_RESET' });
  assert.strictEqual((await env.send({ type: 'T9_STATS' })).usageMetrics.suggestions.shown, 0);
  console.log('✓ Options #diag-usage, selective JSON export/import & resets verified');

  // 5. E2E content.js late-edit detection (<= 10 s) & Backspace non-double-count
  const harness = createRuntimeHarness(ROOT, {
    initialStorage: {
      enabled: true,
      autocorrectTypos: true,
      yoMode: 'force',
      showSuggestions: true,
      backspaceUndoEnabled: true,
      showAutocorrectToast: false,
      insertSpaceAfterAccept: true
    }
  });
  await harness.sendBgMessage({ type: 'T9_STATS', waitSymSpell: true });
  await harness.sendBgMessage({ type: 'T9_CLEAR_USAGE_METRICS' });

  const inp = harness.doc.createElement('input');
  inp.type = 'text';
  harness.doc.body.appendChild(inp);
  inp.focus();

  // Trigger autocorrect "првиет" + Space -> "привет "
  inp.value = 'првиет';
  inp.setSelectionRange(6, 6);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 'т' }));
  await tick(50);
  const kdSp = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  inp.dispatchEvent(kdSp);
  if (!kdSp.defaultPrevented) {
    inp.value = 'првиет ';
    inp.setSelectionRange(7, 7);
    inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
  }
  await waitUntil(() => inp.value === 'привет ', 800);
  await tick(30);
  const beforeLate = (await harness.sendBgMessage({ type: 'T9_STATS' })).usageMetrics;
  assert.strictEqual(beforeLate.autocorrectTotals.applied, 1);
  assert.strictEqual(beforeLate.autocorrectTotals.lateEdited, 0);

  // Edit the autocorrected word manually (NOT via immediate Backspace Undo) within 10 s
  inp.value = 'привит ';
  inp.setSelectionRange(6, 6);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 'и' }));
  await tick(50);
  const afterLate = (await harness.sendBgMessage({ type: 'T9_STATS' })).usageMetrics;
  assert.strictEqual(afterLate.autocorrectTotals.lateEdited, 1, 'Manual edit within 10s must increment lateEdited');
  assert.strictEqual(afterLate.autocorrectTotals.undone, 0);

  // Second autocorrect followed by immediate Backspace Undo must NOT increment lateEdited
  inp.value = 'првиет';
  inp.setSelectionRange(6, 6);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 'т' }));
  await tick(50);
  const kdSp2 = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  inp.dispatchEvent(kdSp2);
  if (!kdSp2.defaultPrevented) {
    inp.value = 'првиет ';
    inp.setSelectionRange(7, 7);
    inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
  }
  await waitUntil(() => inp.value === 'привет ', 800);
  const bsUndo = new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
  inp.dispatchEvent(bsUndo);
  assert.strictEqual(bsUndo.defaultPrevented, true, 'Immediate Backspace must undo autocorrect');
  await tick(50);
  const afterUndo = (await harness.sendBgMessage({ type: 'T9_STATS' })).usageMetrics;
  assert.strictEqual(afterUndo.autocorrectTotals.undone, 1, 'Backspace undo must increment undone');
  assert.strictEqual(afterUndo.autocorrectTotals.lateEdited, 1, 'Backspace undo must NOT double-count as lateEdited');
  console.log('✓ E2E late-edit detection (≤10 s) & Backspace non-double-count verified');

  // 6. E2E smart Russian comma verifiable logId + separate punctuation counters (apply & Backspace undo)
  await harness.sendBgMessage({ type: 'T9_CLEAR_USAGE_METRICS' });
  inp.value = 'Я пришел потому что';
  inp.setSelectionRange(inp.value.length, inp.value.length);
  const kdCommaSp = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  inp.dispatchEvent(kdCommaSp);
  const commaAppliedOk = await waitUntil(() => inp.value === 'Я пришел, потому что ', 800);
  assert.strictEqual(commaAppliedOk, true, `Expected smart comma insertion, got "${inp.value}"`);
  await tick(40);
  const afterCommaApply = (await harness.sendBgMessage({ type: 'T9_STATS' })).usageMetrics;
  assert.strictEqual(afterCommaApply.autocorrectTotals.punctuationApplied, 1, 'Smart comma must increment punctuationApplied');
  assert.strictEqual(afterCommaApply.autocorrectTotals.nonSnippetApplied, 0, 'Smart comma must NOT increment core autocorrect denominator');

  const bsCommaUndo = new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
  inp.dispatchEvent(bsCommaUndo);
  assert.strictEqual(bsCommaUndo.defaultPrevented, true, 'Immediate Backspace must undo smart comma');
  assert.strictEqual(inp.value, 'Я пришел потому что ', `Expected Backspace to restore without comma, got "${inp.value}"`);
  await tick(40);
  const afterCommaUndo = (await harness.sendBgMessage({ type: 'T9_STATS' })).usageMetrics;
  assert.strictEqual(afterCommaUndo.autocorrectTotals.punctuationUndone, 1, 'Smart comma Backspace undo must increment punctuationUndone');
  assert.strictEqual(afterCommaUndo.autocorrectTotals.punctuationLateEdited, 0, 'Smart comma Backspace undo must NOT double-count as lateEdited');
  assert.strictEqual(afterCommaUndo.autocorrectTotals.nonSnippetUndone, 0, 'Smart comma undo must NOT affect core autocorrect undo count');
  console.log('✓ E2E smart Russian comma verifiable ID, apply/undo & separation from core autocorrect verified');

  console.log('\nALL USAGE METRICS TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('USAGE METRICS TEST FAILED:', err);
  process.exit(1);
});
