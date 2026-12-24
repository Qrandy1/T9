'use strict';

// Synthetic background-message integration test: the same bundle executed by the
// extension, with storage/runtime mocks and captured console. No content/DOM UI.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { clone, tick } = require('./helpers/mock_env');
const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const URL_BASE = 'chrome-extension://synthetic-test/';
const normal = { id: 'synthetic-test', tab: { id: 1, incognito: false, url: 'https://test.invalid/' }, url: 'https://test.invalid/' };
const privateSender = { ...normal, tab: { ...normal.tab, id: 2, incognito: true } };
const admin = { id: 'synthetic-test', url: URL_BASE + 'options.html' };
const oldWord = 'zzpriorlexicalword';
const marker = 'zzblockedlexicalword';
const oldOptOutMarker = 'zzlegacyoptoutword';
const privateMarker = 'zzprivatelexicalword';
const allLexicalKeys = ['userDict', 'ignoredWords', 'userBoosts', 'userBoostTimestamps', 'unknownCounts',
  'userBigrams', 'userTrigrams', 'autocorrectLog', 'suppressedAutocorrects', 'suggestionDismissals'];

function makeHarness(init) {
  const storage = clone({...require('./helpers/disclosure').accepted(), ...init});
  const storageListeners = [];
  const updates = [];
  const handlers = [];
  const logs = [];
  const sink = (...args) => logs.push(args.map(x => String(x)).join(' '));
  const ctx = vm.createContext({
    console: { log: sink, info: sink, debug: sink, error: sink, warn: sink },
    setTimeout, clearTimeout, performance, URL, Date, Math, Map, Set, RegExp,
    Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    chrome: {
      runtime: { id: 'synthetic-test', lastError: null,
        getURL: rel => rel === '' ? URL_BASE : path.join(ROOT, rel),
        onMessage: { addListener: fn => handlers.push(fn) }, onInstalled: { addListener() {} } },
      tabs: { onRemoved: { addListener() {} } },
      storage: { local: {
        get(keys, cb) {
          const out = {};
          const requested = keys == null ? Object.keys(storage) : typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
          for (const k of requested) {
            if (k in storage) out[k] = clone(storage[k]);
            else if (keys && typeof keys === 'object' && !Array.isArray(keys)) out[k] = clone(keys[k]);
          }
          if (cb) cb(out);
          return Promise.resolve(out);
        },
        set(items, cb) {
          const changes = {};
          updates.push(clone(items));
          for (const [k,v] of Object.entries(items)) {
            changes[k] = { oldValue: clone(storage[k]), newValue: clone(v) };
            storage[k] = clone(v);
          }
          for (const fn of storageListeners) fn(clone(changes), 'local');
          if (cb) cb();
          return Promise.resolve();
        }
      }, onChanged: { addListener: fn => storageListeners.push(fn) } }
    },
    fetch(p) {
      const buf = fs.readFileSync(p);
      return Promise.resolve({ ok: true, body: new Blob([buf]).stream(),
        arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
        text: () => Promise.resolve(buf.toString('utf8')), json: () => Promise.resolve(JSON.parse(buf.toString('utf8'))) });
    },
    importScripts(...files) {
      for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
    }
  });
  ctx.self = ctx;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });
  const send = (message, sender = normal) => new Promise((resolve, reject) => {
    let answered = false;
    function done(value) { answered = true; resolve(clone(value)); }
    let accepted = false;
    for (const handler of handlers) if (handler(require('./helpers/disclosure').editorMessage(storage, message), sender, done) === true) accepted = true;
    if (!answered && !accepted) reject(new Error('Unhandled type: ' + message.type));
  });
  return { ctx, storage, updates, logs, send, set: patch => ctx.chrome.storage.local.set(patch),
    inspect: expr => clone(vm.runInContext(expr, ctx)) };
}

const logEvent = (word, id = 'ac-1790000000000-1') => ({ type: 'T9_LOG_AUTOCORRECT', id, original: word,
  replaced: word + 'fix', prevWord: word + 'prev', reason: 'typo', timestamp: 1790000000000 });
const undoEvent = (word, id = 'ac-1790000000000-1') => ({ type: 'T9_MARK_AUTOCORRECT_UNDO', id,
  actionId: id, original: word, replaced: word + 'fix', reason: 'typo' });
const snapshotLexical = st => Object.fromEntries([...allLexicalKeys.map(k => [k, clone(st[k])]),
  ['typoPairs', clone(st.typingStats?.typoPairs)], ['keyMisses', clone(st.typingStats?.keyMisses)]]);

(async () => {
  const env = makeHarness({ enabled: true, uiStyleVersion: 2, learningEnabled: false,
    typingSpeedEnabled: false, learnOnUndo: true, adaptiveAutocorrect: false, debug: true });
  await env.send({ type: 'T9_STATS', waitSymSpell: true }, admin);
  // Reproduce the audit's independent settings. A new explicit backend opt-out,
  // not silent reinterpretation of separate existing switches, controls raw words.
  assert.equal((await env.send({ type: 'T9_LEARN_WORD', word: oldOptOutMarker, source: 'undo' })).added, true);
  assert.equal((await env.send(logEvent(oldOptOutMarker))).ok, true);
  await tick(1700);
  assert(JSON.stringify(env.storage.userDict).includes(oldOptOutMarker));
  assert(JSON.stringify(env.storage.autocorrectLog).includes(oldOptOutMarker));
  assert(JSON.stringify(env.storage.typingStats.typoPairs).includes(oldOptOutMarker));

  // Existing normal personalization still functions in the default setting.
  await env.set({ learningEnabled: true, adaptiveAutocorrect: true, typingSpeedEnabled: true, autoLearnThreshold: 1 });
  assert.equal((await env.send({ type: 'T9_COMMIT_WORD', word: oldWord, prevWord: oldWord + 'prev', prev2Word: oldWord + 'earlier', actionId: 'old-action' })).learned, true);
  await env.send({ type: 'T9_RECORD_SELECTION', word: oldWord, prevWord: oldWord + 'prev', prev2Word: oldWord + 'earlier', actionId: 'old-selection' });
  await env.send({ type: 'T9_RECORD_DISMISSAL', prefix: 'zzprior', word: oldWord });
  const oldLogId = 'ac-1790000000000-2';
  await env.send(logEvent(oldWord, oldLogId));
  await env.send(undoEvent(oldWord, oldLogId));
  await tick(1700);
  assert(JSON.stringify(env.storage.userBigrams).includes(oldWord));
  assert(JSON.stringify(env.storage.userTrigrams).includes(oldWord));
  assert(JSON.stringify(env.storage.userBoosts).includes(oldWord));
  assert(JSON.stringify(env.storage.suggestionDismissals).includes(oldWord));
  assert(JSON.stringify(env.storage.suppressedAutocorrects).includes(oldWord));
  assert(env.inspect('learningActionLedger.size') > 0);
  const before = snapshotLexical(env.storage);
  const beforeCorrections = env.storage.typingStats.totalCorrections;
  const beforeUndos = env.storage.typingStats.totalUndos;
  const beforeApplied = env.storage.usageMetrics.autocorrect.typo.applied;
  const beforeUndo = env.storage.usageMetrics.autocorrect.typo.undone;
  const beforeLate = env.storage.usageMetrics.autocorrect.typo.lateEdited;
  const beforeWrites = env.updates.length;
  await env.set(require('./helpers/disclosure').accepted(false));
  assert.equal(env.inspect('bgStoreOriginalWords'), false);
  assert.equal(env.inspect('learningActionLedger.size'), 0);
  assert.equal(env.inspect('recentAutocorrectMetricMap.size'), 0);

  // Full matrix of automatic/raw content-origin writes, including explicitly
  // independent undo learning and content-origin ignore/suppression commands.
  for (const source of ['undo', 'auto', 'manual']) assert.equal((await env.send({ type: 'T9_LEARN_WORD', word: marker, source })).added, false);
  assert.equal((await env.send({ type: 'T9_COMMIT_WORD', word: marker, prevWord: marker + 'prev', prev2Word: marker + 'earlier', autoLearnThreshold: 1, actionId: marker })).learned, false);
  await env.send({ type: 'T9_RECORD_SELECTION', word: marker, prevWord: marker + 'prev', prev2Word: marker + 'earlier', actionId: marker });
  assert.equal((await env.send({ type: 'T9_RECORD_DISMISSAL', prefix: marker.slice(0, 8), word: marker })).recorded, false);
  await env.send({ type: 'T9_ROLLBACK_SELECTION', actionId: marker, word: marker, prevWord: marker + 'prev', prev2Word: marker + 'earlier' });
  await env.send({ type: 'T9_ROLLBACK_SELECTION', word: oldWord, prevWord: oldWord + 'prev', prev2Word: oldWord + 'earlier' });
  assert.equal((await env.send({ type: 'T9_IGNORED_ADD', word: marker })).ok, false);
  assert.equal((await env.send({ type: 'T9_SUPPRESS_AUTOCORRECT', original: marker, replaced: marker + 'fix', mode: 'pair' })).ok, false);
  const id = 'ac-1790000000000-3';
  const ac = await env.send(logEvent(marker, id));
  assert(ac.ok && ac.entry === null);
  assert((await env.send(logEvent(marker, id))).duplicate);
  assert((await env.send(undoEvent(marker, id))).ok);
  assert.equal((await env.send(undoEvent(marker, id))).ok, false);
  const lateId = 'ac-1790000000000-4';
  await env.send(logEvent(marker, lateId));
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'autocorrect_late_edit', id: lateId, reason: 'typo' });
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'autocorrect_late_edit', id: lateId, reason: 'typo' });
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'snippet_applied', id: marker }); // arbitrary ID must not enter RAM
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'snippet_undone', id: marker });
  await env.send({ type: 'T9_RECORD_USAGE_EVENT', kind: 'suggestion_shown', count: 2, word: marker });
  await env.send({ type: 'T9_REPORT_TYPING_STATS', chars: 10, durationMs: 2000, at: Date.now(), text: marker });
  await env.send({ type: 'T9_REPORT_LATENCY', entries: [{ ms: 10, stage: 'client', msgType: 'T9_QUERY', text: marker }] });
  await env.send({ type: 'T9_QUERY', prefix: marker, prevWord: marker, limit: 3 });
  await env.send({ type: 'T9_AUTOCORRECT', word: marker, prevWord: marker });
  await env.send({ type: 'T9_QUERY', prefix: privateMarker, prevWord: privateMarker, limit: 3 }, privateSender);
  await env.send({ type: 'T9_AUTOCORRECT', word: privateMarker, prevWord: privateMarker }, privateSender);
  await tick(1700);
  assert.deepEqual(snapshotLexical(env.storage), before, 'off mode changed existing lexical profile');
  assert(!JSON.stringify(env.storage).includes(marker));
  assert(!JSON.stringify(env.storage).includes(privateMarker));
  assert(!JSON.stringify(env.updates.slice(beforeWrites)).includes(marker));
  assert.equal(env.inspect('learningActionLedger.size'), 0);
  assert.equal(env.inspect('undoneActionIds.size'), 0);
  assert.equal(env.inspect('cancelledActionIds.size'), 0);
  assert(!JSON.stringify(env.inspect('Array.from(recentAutocorrectMetricMap.entries())')).includes(marker));
  assert(!env.logs.join('\n').includes(marker));
  assert(!env.logs.join('\n').includes(privateMarker));
  assert.equal(env.storage.typingStats.totalCorrections, beforeCorrections + 1);
  assert.equal(env.storage.typingStats.totalUndos, beforeUndos + 1);
  assert.equal(env.storage.usageMetrics.autocorrect.typo.applied, beforeApplied + 2);
  assert.equal(env.storage.usageMetrics.autocorrect.typo.undone, beforeUndo + 1);
  assert.equal(env.storage.usageMetrics.autocorrect.typo.lateEdited, beforeLate + 1);

  // Explicit manual extension-page action remains available and intentionally
  // distinct from text automatically captured while typing.
  const manual = 'zzmanualchosenentry';
  assert((await env.send({ type: 'T9_USER_DICT_ADD', word: manual }, admin)).added);
  assert(JSON.stringify(env.storage.userDict).includes(manual));
  // A new runtime reloads the local opt-out independent of UI settings/backup.
  const restart = makeHarness(env.storage);
  await restart.send({ type: 'T9_GET_SITE_POLICY' });
  assert.equal(restart.inspect('bgStoreOriginalWords'), false);
  await restart.send(logEvent(marker));
  await tick(1700);
  assert(!JSON.stringify(restart.storage).includes(marker));
  await env.set(require('./helpers/disclosure').accepted());
  const resume = 'zznormalresumedlearning';
  assert((await env.send({ type: 'T9_LEARN_WORD', word: resume, source: 'undo' })).added);
  assert(JSON.stringify(env.storage.userDict).includes(resume));

  // Toggle while prior debounced writes are queued. Pre-toggle events accepted
  // by the profile may finish, but post-toggle markers must never be serialized
  // when those old timers execute (including combined lexical/numeric stats).
  const queued = 'zzqueuedbeforetoggle';
  const after = 'zzqueuedaftertoggle';
  await env.set({ autoLearnThreshold: 5 });
  const queryDebug = 'zzsyntheticdebuginput';
  await env.send({ type: 'T9_QUERY', prefix: queryDebug, prevWord: queryDebug, limit: 3 });
  await env.send({ type: 'T9_AUTOCORRECT', word: queryDebug, prevWord: queryDebug });
  assert(!env.logs.join('\n').includes(queryDebug), 'normal debug must not contain input');
  assert(env.logs.join('\n').includes('T9_QUERY'), 'debug sink should be exercised');
  const preToggleWrites = env.updates.length;
  await env.send({ type: 'T9_COMMIT_WORD', word: queued, prevWord: queued + 'prev', prev2Word: queued + 'earlier', autoLearnThreshold: 5 });
  await env.send({ type: 'T9_RECORD_SELECTION', word: queued, prevWord: queued + 'prev', prev2Word: queued + 'earlier', actionId: 'queued-old-selection' });
  await env.send({ type: 'T9_RECORD_DISMISSAL', prefix: 'zzqueued', word: queued });
  await env.send(logEvent(queued, 'ac-1790000000000-5'));
  assert(env.inspect('Boolean(saveBoostsTimer && saveBigramsTimer && saveTrigramsTimer && saveUnknownTimer && saveDismissalsTimer && saveTypingStatsTimer)'), 'pre-toggle timers must really be pending');
  await env.set(require('./helpers/disclosure').accepted(false));
  await env.send({ type: 'T9_COMMIT_WORD', word: after, prevWord: after + 'prev', prev2Word: after + 'earlier', autoLearnThreshold: 5 });
  await env.send({ type: 'T9_RECORD_SELECTION', word: after, prevWord: after + 'prev', prev2Word: after + 'earlier', actionId: after });
  await env.send({ type: 'T9_RECORD_DISMISSAL', prefix: 'zzqueued', word: after });
  await env.send(logEvent(after, 'ac-1790000000000-6'));
  await tick(1700);
  assert(JSON.stringify(env.storage.unknownCounts).includes(queued));
  assert(JSON.stringify(env.storage.userBoosts).includes(queued));
  assert(JSON.stringify(env.storage.userBigrams).includes(queued));
  assert(JSON.stringify(env.storage.userTrigrams).includes(queued));
  assert(JSON.stringify(env.storage.suggestionDismissals).includes(queued));
  assert(JSON.stringify(env.storage.typingStats.typoPairs).includes(queued));
  assert(!JSON.stringify(env.storage).includes(after));
  assert(!JSON.stringify(env.updates.slice(preToggleWrites)).includes(after));
  console.log('PASS B2: independent settings, explicit lexical opt-out, numeric aggregates/undo, RAM IDs, admin, restart, debug, re-enable');
})().catch(err => { console.error(err); process.exitCode = 1; });
