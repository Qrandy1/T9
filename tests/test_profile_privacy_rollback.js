'use strict';
const { confirmPrivacyExport } = require('./helpers/confirm_privacy_export');

const { installMockPrivateDisplay } = require('./helpers/mock_private_display');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { tick, waitUntil, MockDocument, MockEvent, clone } = require('./helpers/mock_env');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');

function loadSources(rootDir) {
  const sources = {};
  for (const f of ['languages.js', 'settings.js', 'engine.js', 'emoji.js', 'background.js', 'content.js', 'options.js']) {
    sources[f] = fs.readFileSync(path.join(rootDir, f), 'utf8');
  }
  sources['options.html'] = fs.readFileSync(path.join(rootDir, 'options.html'), 'utf8');
  return sources;
}

function createFakeIndexedDB(state) {
  const storeMap = state.idbStore || (state.idbStore = new Map());
  return {
    open(_name, _version) {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      setTimeout(() => {
        if (state.failIdbOpen) {
          req.error = new Error('Simulated IDB open failure');
          if (typeof req.onerror === 'function') req.onerror();
          return;
        }
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => ({}),
          close() {},
          transaction(_storeName, _mode) {
            const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
            tx.objectStore = () => ({
              get(k) {
                if (state.idbReads) state.idbReads.push(k);
                const r = { result: storeMap.has(k) ? storeMap.get(k) : undefined, onsuccess: null, onerror: null };
                setTimeout(() => { if (typeof r.onsuccess === 'function') r.onsuccess(); }, 0);
                return r;
              },
              put(val) {
                if (state.idbWriteDelayMs) {
                  setTimeout(() => {
                    storeMap.set(val.cacheKey, val);
                    if (typeof tx.oncomplete === 'function') tx.oncomplete();
                  }, state.idbWriteDelayMs);
                } else {
                  storeMap.set(val.cacheKey, val);
                  setTimeout(() => { if (typeof tx.oncomplete === 'function') tx.oncomplete(); }, 0);
                }
                return {};
              },
              clear() {
                setTimeout(() => {
                  if (state.failIdbClear) {
                    tx.error = new Error('Simulated IDB clear failure');
                    if (typeof tx.onerror === 'function') tx.onerror();
                    return;
                  }
                  storeMap.clear();
                  state.idbClearCount = (state.idbClearCount || 0) + 1;
                  if (typeof tx.oncomplete === 'function') tx.oncomplete();
                }, state.idbClearDelayMs || 0);
                return {};
              }
            });
            return tx;
          }
        };
        req.result = db;
        if (typeof req.onsuccess === 'function') req.onsuccess();
      }, 0);
      return req;
    }
  };
}

function createProfileEnv(sources, initialStorage = {}, opts = {}) {
  const storageData = clone({...(!opts.pending && require('./helpers/disclosure').accepted()), ...initialStorage});
  const storageListeners = [];
  const bgMessageListeners = [];
  const installListeners = [];
  const tabRemovedListeners = [];
  const faultState = {
    failSetMessage: null,
    failClearMessage: null,
    corruptReadbackKey: null,
    failIdbOpen: false,
    failIdbClear: false,
    idbClearDelayMs: 0,
    idbWriteDelayMs: 0,
    idbClearCount: 0,
    idbStore: opts.sharedIdbStore || new Map()
  };

  function makeChrome(isBg, defaultSender = {}) {
    const runtime = {
      lastError: null,
      getURL: (rel) => {
        if (rel === '') return 'chrome-extension://test-ext-id/';
        return path.join(ROOT, rel);
      },
      onMessage: {
        addListener: (fn) => {
          if (isBg) bgMessageListeners.push(fn);
        }
      },
      onInstalled: { addListener(fn) { if (isBg) installListeners.push(fn); } },
      sendMessage(msg, cb, senderOverride) {
        msg = require('./helpers/disclosure').editorMessage(storageData, msg);
        return new Promise((resolve, reject) => {
          let settled = false;
          const finish = (resp) => {
            if (settled) return;
            settled = true;
            const out = clone(resp);
            runtime.lastError = null;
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
    };

    return {
      runtime,
      tabs: {
        onRemoved: {
          addListener: (fn) => {
            if (isBg) tabRemovedListeners.push(fn);
          }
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
            if (faultState.corruptReadbackKey && faultState.corruptReadbackKey in out) {
              out[faultState.corruptReadbackKey] = { __corrupted: true };
            }
            runtime.lastError = null;
            if (typeof cb === 'function') cb(out);
            return Promise.resolve(out);
          },
          set(items, cb) {
            if (faultState.failSetMessage) {
              const errMsg = faultState.failSetMessage;
              runtime.lastError = { message: errMsg };
              if (typeof cb === 'function') cb();
              runtime.lastError = null;
              return Promise.reject(new Error(errMsg));
            }
            const changes = {};
            for (const k of Object.keys(items)) {
              changes[k] = { oldValue: clone(storageData[k]), newValue: clone(items[k]) };
              storageData[k] = clone(items[k]);
            }
            runtime.lastError = null;
            for (const fn of [...storageListeners]) fn(clone(changes), 'local');
            if (typeof cb === 'function') cb();
            return Promise.resolve();
          },
          clear(cb) {
            if (faultState.failClearMessage) {
              const errMsg = faultState.failClearMessage;
              runtime.lastError = { message: errMsg };
              if (typeof cb === 'function') cb();
              runtime.lastError = null;
              return Promise.reject(new Error(errMsg));
            }
            const changes = {};
            for (const k of Object.keys(storageData)) {
              changes[k] = { oldValue: clone(storageData[k]), newValue: undefined };
              delete storageData[k];
            }
            runtime.lastError = null;
            for (const fn of [...storageListeners]) fn(clone(changes), 'local');
            if (typeof cb === 'function') cb();
            return Promise.resolve();
          },
          getBytesInUse(_k, cb) {
            if (typeof cb === 'function') cb(Buffer.byteLength(JSON.stringify(storageData), 'utf8'));
          }
        },
        onChanged: { addListener: (fn) => storageListeners.push(fn) }
      }
    };
  }

  const bgObj = {
    crypto,
    console, setTimeout, clearTimeout, performance: globalThis.performance, URL,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    indexedDB: createFakeIndexedDB(faultState),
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
        vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), bgCtx, { filename: f });
      }
    }
  };
  bgObj.globalThis = bgObj;
  bgObj.self = bgObj;
  const bgCtx = vm.createContext(bgObj);
  vm.runInContext(sources['background.js'], bgCtx, { filename: 'background.js' });

  const optionsClient = makeChrome(false, { url: 'chrome-extension://test-ext-id/options.html' });

  return {
    storageData,
    faultState,
    bgCtx,
    makeChrome,
    optionsClient,
    async install(details = { reason: 'update', previousVersion: '0.9.9' }) {
      assert.strictEqual(installListeners.length, 1);
      await installListeners[0](details);
      await tick(0);
    },
    emitTabRemoved: (tabId) => {
      for (const fn of tabRemovedListeners) fn(tabId);
    },
    sendFrom: (sender, msg) => makeChrome(false, sender).runtime.sendMessage(msg),
    sendOptions: (msg) => optionsClient.runtime.sendMessage(msg)
  };
}

function mountOptionsPage(env, sources) {
  const optDoc = new MockDocument();
  const htmlIds = [...sources['options.html'].matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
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
    if (id === 'import-confirm-box') el.hidden = true;
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'checked') el.checked = Boolean(v);
      else el.setAttribute(k, v);
    }
    optDoc.body.appendChild(el);
  }

  let lastExportedBlob = null;
  const mockUrl = function (u) { return new URL(u); };
  mockUrl.createObjectURL = (b) => { lastExportedBlob = b; return 'blob:t9-test'; };
  mockUrl.revokeObjectURL = () => {};

  const optCtx = vm.createContext({
    console, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, Number, String, Boolean, parseFloat, parseInt, isNaN,
    Blob, URL: mockUrl, performance: globalThis.performance,
    setTimeout, clearTimeout, requestAnimationFrame: (f) => f(),
    navigator: { userAgent: 'Chrome/130' },
    window: {
      location: { href: 'chrome-extension://test-ext-id/options.html', protocol: 'chrome-extension:', hostname: 'test-ext-id' },
      innerWidth: 1200, innerHeight: 800, scrollX: 0, scrollY: 0,
      getSelection: () => optDoc.getSelection(),
      getComputedStyle: () => ({}),
      addEventListener() {},
      matchMedia: () => ({ matches: false })
    },
    document: optDoc,
    chrome: env.optionsClient
  });
  optCtx.globalThis = optCtx;
  vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['options.js'], optCtx);
  return {
    optDoc,
    getLastExportedText: async () => (lastExportedBlob ? lastExportedBlob.text() : ''),
    clearLastExported: () => { lastExportedBlob = null; }
  };
}

function mountContentFrame(env, sources, frameOpts) {
  const doc = new MockDocument();
  doc.referrer = frameOpts.referrer || '';
  const listeners = new Map();
  const winLoc = {
    href: frameOpts.href,
    protocol: new URL(frameOpts.href).protocol,
    hostname: new URL(frameOpts.href).hostname,
    ancestorOrigins: frameOpts.ancestorOrigins || []
  };
  const win = {
    location: winLoc,
    innerWidth: 1024,
    innerHeight: 700,
    scrollX: 0,
    scrollY: 0,
    getSelection: () => doc.getSelection(),
    getComputedStyle: () => ({ font: '14px sans-serif', lineHeight: '20px' }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchWindowEvent(type) {
      for (const fn of listeners.get(type) || []) fn({ type });
    },
    matchMedia: () => ({ matches: false })
  };
  win.self = win;
  if (frameOpts.isSubframe) {
    win.top = frameOpts.crossOriginTop
      ? { get location() { throw new Error('Blocked cross-origin frame access'); } }
      : { location: { href: frameOpts.topHref || 'http://127.0.0.1:8080/' } };
  } else {
    win.top = win;
  }

  const observers = [];
  class FakeMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = new Map();
      observers.push(this);
    }
    observe(target, opts = {}) { this._targets.set(target, opts); }
    disconnect() { this._targets.clear(); }
    trigger(el) {
      for (const [target, opts] of this._targets) {
        if (target === el || (opts.subtree && target.contains(el))) {
          this._cb([{ target: el }]);
          return;
        }
      }
    }
  }

  const sender = {
    tab: {
      id: frameOpts.tabId || 1,
      url: frameOpts.topHref || frameOpts.href,
      incognito: Boolean(frameOpts.incognito)
    },
    url: frameOpts.href,
    frameId: frameOpts.isSubframe ? 2 : 0
  };
  const clientChrome = env.makeChrome(false, sender);
  const ctCtx = vm.createContext({
    console, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, Number, String, Boolean, parseFloat, parseInt, isNaN,
    URL, performance: globalThis.performance, setTimeout, clearTimeout,
    requestAnimationFrame: (f) => f(),
    MutationObserver: FakeMutationObserver,
    navigator: { userAgent: 'Chrome/130' },
    window: win,
    document: doc,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    Element: doc.body.constructor,
    HTMLElement: doc.body.constructor,
    Event: MockEvent,
    CustomEvent: MockEvent,
    KeyboardEvent: MockEvent,
    InputEvent: MockEvent,
    chrome: clientChrome
  });
  ctCtx.globalThis = ctCtx;
  installMockPrivateDisplay(ctCtx);
  vm.runInContext(
    sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['emoji.js'] + '\n' + sources['content.js'],
    ctCtx
  );

  const getPopup = () => {
    const h = doc.getElementById('ru-t9-extension-host');
    return h && h.shadowRoot ? h.shadowRoot.querySelector('.t9-popup') : null;
  };
  const triggerMutationOn = (el) => {
    for (const obs of observers) obs.trigger(el);
  };
  return { doc, win, winLoc, getPopup, triggerMutationOn, clientChrome, sender };
}

async function runTests() {
  const sources = loadSources(ROOT);

  // =========================================================================
  // C1: Background-owned full reset, pending timers, IDB await, restart & errors
  // =========================================================================
  {
    const env1 = createProfileEnv(sources, {
      enabled: true,
      learningEnabled: true,
      ignoreWordsWithDigits: false,
      legacyStrayKey: 'must-be-removed'
    });
    await env1.sendOptions({ type: 'T9_STATS', waitSymSpell: true });
    const ui1 = mountOptionsPage(env1, sources);
    await tick(60);

    // Populate userBoosts + userBoostTimestamps + suggestionDismissals + userDict + pending timers + IDB entry
    await env1.sendFrom({ tab: { id: 1, incognito: false } }, {
      type: 'T9_RECORD_SELECTION', actionId: 'c1-sel-1', word: 'sandwich', prevWord: 'eat', acceptedSuggestion: true, charsSaved: 4, rank: 1
    });
    await env1.sendFrom({ tab: { id: 1, incognito: false } }, {
      type: 'T9_RECORD_DISMISSAL', prefix: 'bana', word: 'banana'
    });
    await env1.sendOptions({ type: 'T9_USER_DICT_ADD', word: 'myword42', allowDigits: true });
    env1.faultState.idbStore.set('custom-snap', { cacheKey: 'custom-snap', data: 'stale' });
    env1.faultState.idbClearDelayMs = 40;

    // Schedule another debounced boost RIGHT before full reset to test pending-timer cancellation!
    await env1.sendFrom({ tab: { id: 1, incognito: false } }, {
      type: 'T9_RECORD_SELECTION', actionId: 'c1-sel-2', word: 'pendingword', acceptedSuggestion: true, charsSaved: 3, rank: 1
    });

    // Trigger full reset via options button (arm + confirm)
    ui1.optDoc.getElementById('btn-reset-all').click();
    ui1.optDoc.getElementById('btn-reset-all').click();
    await waitUntil(() => ui1.optDoc.getElementById('reset-feedback').textContent.includes('полный сброс'), 1500);

    // Verify IDB clear actually completed BEFORE reset reported success
    assert.strictEqual(env1.faultState.idbStore.size, 0, 'C1: IDB cache must be cleared before reset completes');
    assert(env1.faultState.idbClearCount >= 1, 'C1: clearIndexSnapshotsIDB must have been awaited');

    // Wait longer than all debounce timers (1200ms usage/typing, 250ms dismissals/bigrams, 200ms boosts)
    await tick(400);
    assert.deepStrictEqual(env1.storageData.userBoosts, {}, 'C1: userBoosts must stay empty after debounce window');
    assert.deepStrictEqual(env1.storageData.userBoostTimestamps, {}, 'C1: userBoostTimestamps must stay empty');
    assert.deepStrictEqual(env1.storageData.suggestionDismissals, {}, 'C1: suggestionDismissals must stay empty');
    assert.deepStrictEqual(env1.storageData.userDict, {}, 'C1: userDict must stay empty');
    assert.strictEqual('legacyStrayKey' in env1.storageData, false, 'C1: stray keys must be purged');

    // Simulate browser restart with the SAME persisted storageData + IDB store
    const envRestart = createProfileEnv(sources, env1.storageData, { sharedIdbStore: env1.faultState.idbStore });
    const stRestart = await envRestart.sendOptions({ type: 'T9_STATS', waitSymSpell: true });
    assert.strictEqual(stRestart.dismissalCount, 0, 'C1: dismissalCount must remain 0 after restart');
    assert.strictEqual(stRestart.boostCount, 0, 'C1: boostCount must remain 0 after restart');
    assert.strictEqual(stRestart.userDictCount, 0, 'C1: userDictCount must remain 0 after restart');
    assert.strictEqual(stRestart.bigramCount, 0, 'C1: bigramCount must remain 0 after restart');

    // Error handling: storage failure MUST NOT report success on full reset or settings reset
    envRestart.faultState.failSetMessage = 'QUOTA_BYTES exceeded';
    const uiErr = mountOptionsPage(envRestart, sources);
    await tick(50);
    uiErr.optDoc.getElementById('btn-reset-settings').click();
    await tick(50);
    assert(
      uiErr.optDoc.getElementById('reset-feedback').classList.contains('is-error'),
      'C1: settings reset failure must show error feedback'
    );
    uiErr.optDoc.getElementById('btn-reset-all').click();
    uiErr.optDoc.getElementById('btn-reset-all').click();
    await tick(60);
    assert(
      uiErr.optDoc.getElementById('reset-feedback').classList.contains('is-error'),
      'C1: full reset storage error must show error, never success'
    );
    envRestart.faultState.failSetMessage = null;
    envRestart.faultState.failIdbClear = true;
    uiErr.optDoc.getElementById('btn-reset-all').click();
    uiErr.optDoc.getElementById('btn-reset-all').click();
    await tick(60);
    assert(
      uiErr.optDoc.getElementById('reset-feedback').classList.contains('is-error'),
      'C1: full reset IDB error must show error, never success'
    );
    console.log('✓ C1 full reset (background owner, userBoostTimestamps/dismissals, pending timers, IDB await, restart, storage/IDB errors)');
  }

  // =========================================================================
  // C2: Effective-settings restore, myword42, boost timestamps, selective, dropped preview, write error, v1 migration
  // =========================================================================
  {
    const boostTs = 1712345678000;
    const profileA = createProfileEnv(sources, {
      enabled: true,
      ignoreWordsWithDigits: false,
      popupLayout: 'horizontal',
      userDict: {
        myword42: { word: 'myword42', count: 3, source: 'manual', addedAt: 1712340000000 },
        квант: { word: 'квант', count: 2, source: 'manual', addedAt: 1712340000000 }
      },
      userBoosts: { sandwich: 4 },
      userBoostTimestamps: { sandwich: boostTs },
      userSnippets: { ';sig': { trigger: ';sig', expansion: 'Best regards', caseSensitive: false, updatedAt: 1712340000000 } }
    });
    await profileA.sendOptions({ type: 'T9_STATS', waitSymSpell: true });
    const uiA = mountOptionsPage(profileA, sources);
    await tick(60);

    // Export full backup (schema v2)
    confirmPrivacyExport(uiA.optDoc);
    await tick(50);
    const fullBackupJson = await uiA.getLastExportedText();
    const parsedFull = JSON.parse(fullBackupJson);
    assert.strictEqual(parsedFull.schemaVersion, 2, 'C2: export must use schemaVersion 2');
    assert.strictEqual(parsedFull.data.userDict.myword42.word, 'myword42', 'C2: export must include myword42');
    assert.strictEqual(parsedFull.data.userBoostTimestamps.sandwich, boostTs, 'C2: export must include userBoostTimestamps');

    // Import into clean Profile B where digits are FORBIDDEN by default (ignoreWordsWithDigits: true)
    const profileB = createProfileEnv(sources, { enabled: true, ignoreWordsWithDigits: true });
    await profileB.sendOptions({ type: 'T9_STATS', waitSymSpell: true });
    const uiB = mountOptionsPage(profileB, sources);
    await tick(60);

    const impB = uiB.optDoc.getElementById('input-import-json');
    impB.files = [{ size: fullBackupJson.length, text: async () => fullBackupJson }];
    impB.dispatchEvent(new MockEvent('change', { bubbles: true }));
    await waitUntil(() => uiB.optDoc.getElementById('backup-feedback').textContent.includes('Импорт успешен'), 800);

    assert.strictEqual(profileB.storageData.ignoreWordsWithDigits, false, 'C2: settings restored');
    assert(profileB.storageData.userDict.myword42, 'C2: myword42 MUST be preserved when backup settings allow digits');
    assert.strictEqual(profileB.storageData.userBoosts.sandwich, 4, 'C2: boost restored');
    assert.strictEqual(profileB.storageData.userBoostTimestamps.sandwich, boostTs, 'C2: boost timestamp restored');

    // Selective export of dicts ONLY (without settings) -> import into Profile C where digits are forbidden!
    uiA.optDoc.getElementById('exp-settings').checked = false;
    uiA.optDoc.getElementById('exp-snippets').checked = false;
    uiA.optDoc.getElementById('exp-sites').checked = false;
    uiA.optDoc.getElementById('exp-key-model').checked = false;
    uiA.optDoc.getElementById('exp-usage-metrics').checked = false;
    uiA.optDoc.getElementById('exp-dicts').checked = true;
    uiA.clearLastExported();
    confirmPrivacyExport(uiA.optDoc);
    await tick(50);
    const dictsOnlyJson = await uiA.getLastExportedText();
    assert(!('settings' in JSON.parse(dictsOnlyJson).data), 'C2: selective export must omit settings');

    const profileC = createProfileEnv(sources, { enabled: true, ignoreWordsWithDigits: true, disabledSites: ['keep.example'] });
    await profileC.sendOptions({ type: 'T9_STATS', waitSymSpell: true });
    const uiC = mountOptionsPage(profileC, sources);
    await tick(60);

    const impC = uiC.optDoc.getElementById('input-import-json');
    impC.files = [{ size: dictsOnlyJson.length, text: async () => dictsOnlyJson }];
    impC.dispatchEvent(new MockEvent('change', { bubbles: true }));
    await waitUntil(() => uiC.optDoc.getElementById('import-confirm-box').hidden === false, 800);

    // BEFORE confirmation: storage must NOT be written, dropped list must explain myword42!
    assert.strictEqual(profileC.storageData.userDict, undefined, 'C2: must not write before user confirms dropped entries');
    const droppedText = uiC.optDoc.getElementById('import-dropped-list').textContent;
    assert(droppedText.includes('myword42') && droppedText.includes('цифры'), `C2: dropped explanation missing myword42/digits: "${droppedText}"`);

    // Cancel leaves storage untouched
    uiC.optDoc.getElementById('btn-import-cancel').click();
    await tick(30);
    assert.strictEqual(uiC.optDoc.getElementById('import-confirm-box').hidden, true);
    assert.strictEqual(profileC.storageData.userDict, undefined, 'C2: cancel must keep storage untouched');

    // Re-trigger and confirm -> valid word imported, myword42 excluded, existing disabledSites preserved
    impC.files = [{ size: dictsOnlyJson.length, text: async () => dictsOnlyJson }];
    impC.dispatchEvent(new MockEvent('change', { bubbles: true }));
    await waitUntil(() => uiC.optDoc.getElementById('import-confirm-box').hidden === false, 800);
    uiC.optDoc.getElementById('btn-import-confirm').click();
    await waitUntil(() => uiC.optDoc.getElementById('backup-feedback').textContent.includes('Импорт успешен'), 800);
    assert(profileC.storageData.userDict['квант'], 'C2: valid word imported after confirm');
    assert(!profileC.storageData.userDict['myword42'], 'C2: myword42 skipped as explained');
    assert.deepStrictEqual(profileC.storageData.disabledSites, ['keep.example'], 'C2: selective import preserves sites');

    // Schema v1 -> v2 migration + legacy setting keys + stale boostTimestamps reset
    profileC.storageData.userBoostTimestamps = { oldword: 1700000000000 };
    const v1Backup = JSON.stringify({
      format: 'ru-en-t9-backup',
      schemaVersion: 1,
      data: {
        settings: { autoYo: false, acceptWithTab: true, acceptWithEnter: true },
        userBoosts: { hello: 3 }
      }
    });
    impC.files = [{ size: v1Backup.length, text: async () => v1Backup }];
    impC.dispatchEvent(new MockEvent('change', { bubbles: true }));
    await waitUntil(() => uiC.optDoc.getElementById('backup-feedback').textContent.includes('миграция v1 → v2'), 800);
    assert.strictEqual(profileC.storageData.yoMode, 'smart', 'C2: v1 autoYo=false migrated to yoMode=smart');
    assert.strictEqual(profileC.storageData.acceptKey, 'both', 'C2: v1 accept flags migrated to acceptKey=both');
    assert.deepStrictEqual(profileC.storageData.userBoostTimestamps, {}, 'C2: v1 boost import clears stale timestamps');

    // Future unsupported schema version rejected
    const futureBackup = JSON.stringify({ format: 'ru-en-t9-backup', schemaVersion: 99, data: { settings: {} } });
    impC.files = [{ size: futureBackup.length, text: async () => futureBackup }];
    impC.dispatchEvent(new MockEvent('change', { bubbles: true }));
    await tick(40);
    assert(uiC.optDoc.getElementById('backup-feedback').classList.contains('is-error'), 'C2: future schema must be rejected');

    // Storage write error MUST NOT report success
    profileC.faultState.failSetMessage = 'Disk full';
    impC.files = [{ size: fullBackupJson.length, text: async () => fullBackupJson }];
    impC.dispatchEvent(new MockEvent('change', { bubbles: true }));
    await tick(60);
    assert(
      uiC.optDoc.getElementById('backup-feedback').classList.contains('is-error') &&
        !uiC.optDoc.getElementById('backup-feedback').textContent.includes('успешен'),
      'C2: write failure must show error, never success'
    );
    profileC.faultState.failSetMessage = null;

    // Read-back mismatch MUST NOT report success
    profileC.faultState.corruptReadbackKey = 'userDict';
    impC.files = [{ size: fullBackupJson.length, text: async () => fullBackupJson }];
    impC.dispatchEvent(new MockEvent('change', { bubbles: true }));
    await tick(60);
    assert(
      uiC.optDoc.getElementById('backup-feedback').classList.contains('is-error') &&
        !uiC.optDoc.getElementById('backup-feedback').textContent.includes('успешен'),
      'C2: read-back mismatch must show error, never success'
    );
    profileC.faultState.corruptReadbackKey = null;
    console.log('✓ C2 backup/import (effective settings myword42, boostTimestamps, selective, dropped preview, v1->v2 migration, write & readback errors)');
  }

  // =========================================================================
  // C3: Learning-off dismissal boundary + Normal vs Incognito permission matrix
  // =========================================================================
  {
    const env = createProfileEnv(sources, {
      enabled: true,
      learningEnabled: false,
      learnOnUndo: false,
      adaptiveAutocorrect: false,
      showSuggestions: true,
      popupLayout: 'horizontal'
    });
    await env.sendOptions({ type: 'T9_STATS', waitSymSpell: true });
    await env.sendOptions({ type: 'T9_CLEAR_USAGE_METRICS' });

    const normalSender = { tab: { id: 10, url: 'https://chat.example.com/', incognito: false }, url: 'https://chat.example.com/', frameId: 0 };
    const incSender = { tab: { id: 99, url: 'https://private.example.com/', incognito: true }, url: 'https://private.example.com/', frameId: 0 };

    // Escape dismissal with learningEnabled=false -> aggregate dismissed +1, personal suggestionDismissals stays EMPTY
    const disRes = await env.sendFrom(normalSender, { type: 'T9_RECORD_DISMISSAL', prefix: 'прогр', word: 'программу' });
    assert.strictEqual(disRes.recorded, false, 'C3: dismissal pair must not be recorded when learningEnabled=false');
    assert.strictEqual(disRes.reason, 'learning_disabled');
    // Also verify receiver-side learningEnabled=false blocks T9_COMMIT_WORD even if message says learningEnabled=true!
    const commitBlocked = await env.sendFrom(normalSender, {
      type: 'T9_COMMIT_WORD', word: 'тестслово', prevWord: 'мой', learningEnabled: true, autoLearnThreshold: 1
    });
    assert.strictEqual(commitBlocked.learned, false);
    const learnUndoBlocked = await env.sendFrom(normalSender, { type: 'T9_LEARN_WORD', word: 'неучитьслово', source: 'undo' });
    assert.strictEqual(learnUndoBlocked.added, false);

    await tick(300);
    const stLearnOff = await env.sendOptions({ type: 'T9_STATS' });
    assert.strictEqual(stLearnOff.dismissalCount, 0, 'C3: zero personal dismissal pairs when learningEnabled=false');
    assert.strictEqual(stLearnOff.usageMetrics.suggestions.dismissed, 1, 'C3: aggregate dismissed counter must still increment');
    assert.strictEqual(stLearnOff.bigramCount, 0, 'C3: zero bigrams when bg learningEnabled=false');
    assert.strictEqual(stLearnOff.userDictCount, 0, 'C3: zero userDict when bg learningEnabled=false & learnOnUndo=false');

    // Now enable learning & test full Incognito vs Normal permission matrix for explicit exclusions!
    await env.optionsClient.storage.local.set({ learningEnabled: true, learnOnUndo: true, adaptiveAutocorrect: true });
    await tick(30);

    // Explicit ignore in incognito tab -> temporary RAM-only!
    const incIgn = await env.sendFrom(incSender, { type: 'T9_IGNORED_ADD', word: 'автомобиль' });
    assert.strictEqual(incIgn.ok, true);
    assert.strictEqual(incIgn.temporary, true, 'C3: incognito ignore must be temporary');
    assert.strictEqual(incIgn.persisted, false, 'C3: incognito ignore must not persist');
    assert.strictEqual(env.storageData.ignoredWords, undefined, 'C3: normal storage ignoredWords untouched');

    // Query in incognito tab excludes 'автомобиль', while normal tab STILL sees 'автомобиль'!
    const qInc = await env.sendFrom(incSender, { type: 'T9_QUERY', prefix: 'автомо', limit: 5 });
    assert(!qInc.suggestions.includes('автомобиль'), 'C3: temporary incognito ignore must hide word in incognito tab');
    const qNorm = await env.sendFrom(normalSender, { type: 'T9_QUERY', prefix: 'автомо', limit: 5 });
    assert(qNorm.suggestions.includes('автомобиль'), 'C3: temporary incognito ignore must NOT leak to normal tab');

    // Explicit autocorrect suppression in incognito tab -> temporary RAM-only!
    const incSup = await env.sendFrom(incSender, { type: 'T9_SUPPRESS_AUTOCORRECT', original: 'првиет', replaced: 'привет', mode: 'word', source: 'toast' });
    assert.strictEqual(incSup.ok, true);
    assert.strictEqual(incSup.temporary, true);
    assert.strictEqual(incSup.persisted, false);
    assert.strictEqual(env.storageData.suppressedAutocorrects, undefined, 'C3: normal storage suppressedAutocorrects untouched');
    const acInc = await env.sendFrom(incSender, { type: 'T9_AUTOCORRECT', word: 'првиет' });
    assert.strictEqual(acInc.autocorrect, null, 'C3: incognito suppression must apply in incognito tab');
    const acNorm = await env.sendFrom(normalSender, { type: 'T9_AUTOCORRECT', word: 'првиет' });
    assert.strictEqual(acNorm.autocorrect, 'привет', 'C3: incognito suppression must NOT leak to normal tab');

    // Closing incognito tab cleans up its temporary exclusions
    env.emitTabRemoved(99);
    const qIncAfterClose = await env.sendFrom(incSender, { type: 'T9_QUERY', prefix: 'автомо', limit: 5 });
    assert(qIncAfterClose.suggestions.includes('автомобиль'), 'C3: closing incognito tab must clear temporary exclusions');

    // Untrusted incognito web sender cannot mutate persistent profile via admin messages
    for (const badMsg of [
      { type: 'T9_USER_DICT_ADD', word: 'hack' },
      { type: 'T9_FULL_RESET' },
      { type: 'T9_CLEAR_STATS' }
    ]) {
      const r = await env.sendFrom(incSender, badMsg);
      assert.strictEqual(r.ok, false, `C3: incognito web sender must be blocked from ${badMsg.type}`);
    }
    console.log('✓ C3 learning-off dismissal boundary & Normal/Incognito permission matrix verified');
  }

  // =========================================================================
  // C4: Cross-host iframe site policy propagation, field type change & SPA navigation
  // =========================================================================
  {
    const env = createProfileEnv(sources, {
      enabled: true,
      siteFilterMode: 'blacklist',
      disabledSites: ['127.0.0.1'],
      allowedSites: [],
      showSuggestions: true,
      popupLayout: 'horizontal'
    });
    await env.sendOptions({ type: 'T9_STATS', waitSymSpell: true });

    // Cross-origin iframe on localhost inside blacklisted 127.0.0.1 (even WITHOUT ancestorOrigins/referrer!)
    const subBlocked = mountContentFrame(env, sources, {
      href: 'http://localhost:8080/editor.html',
      topHref: 'http://127.0.0.1:8080/page.html',
      isSubframe: true,
      crossOriginTop: true,
      ancestorOrigins: [],
      referrer: ''
    });
    const subInput = subBlocked.doc.createElement('input');
    subInput.type = 'text';
    subBlocked.doc.body.appendChild(subInput);
    subInput.focus();
    await tick(60);
    subInput.value = 'прогр';
    subInput.setSelectionRange(5, 5);
    subInput.dispatchEvent(new MockEvent('input', { bubbles: true }));
    await tick(80);
    assert(!subBlocked.getPopup() || !subBlocked.getPopup().classList.contains('is-open'), 'C4: blacklisted top page must disable cross-origin iframe');

    // Also verify background enforces site policy server-side on direct queries!
    const bgBlockedQuery = await env.sendFrom(subBlocked.sender, { type: 'T9_QUERY', prefix: 'прогр', limit: 5 });
    assert.strictEqual(bgBlockedQuery.ok, false);
    assert.strictEqual(bgBlockedQuery.blocked, true, 'C4: background must block queries from iframe inside blacklisted top page');

    // Frame's own ban preserved when top page is allowed!
    await env.optionsClient.storage.local.set({ siteFilterMode: 'blacklist', disabledSites: ['localhost'] });
    await tick(60);
    const topAllowed = await env.sendFrom(
      { tab: { id: 1, url: 'http://127.0.0.1:8080/page.html', incognito: false }, url: 'http://127.0.0.1:8080/page.html', frameId: 0 },
      { type: 'T9_QUERY', prefix: 'прогр', limit: 5 }
    );
    assert.strictEqual(topAllowed.ok, true, 'C4: allowed top page must work');
    const frameBanned = await env.sendFrom(subBlocked.sender, { type: 'T9_QUERY', prefix: 'прогр', limit: 5 });
    assert.strictEqual(frameBanned.ok, false);
    assert.strictEqual(frameBanned.blocked, true, 'C4: frame own ban must be preserved');

    // Whitelist checks: top-only, frame-only, both
    await env.optionsClient.storage.local.set({ siteFilterMode: 'whitelist', allowedSites: ['127.0.0.1'], disabledSites: [] });
    await tick(40);
    assert.strictEqual((await env.sendFrom(subBlocked.sender, { type: 'T9_GET_SITE_POLICY' })).allowed, false, 'C4: whitelist top-only must block different-host iframe');
    assert.strictEqual(
      (await env.sendFrom({ tab: { id: 1, url: 'http://127.0.0.1:8080/', incognito: false }, url: 'about:blank', frameId: 2 }, { type: 'T9_GET_SITE_POLICY' })).allowed,
      true,
      'C4: about:blank iframe inherits whitelisted top page'
    );
    await env.optionsClient.storage.local.set({ siteFilterMode: 'whitelist', allowedSites: ['localhost'] });
    await tick(40);
    assert.strictEqual((await env.sendFrom(subBlocked.sender, { type: 'T9_GET_SITE_POLICY' })).allowed, false, 'C4: whitelist frame-only must block when top page not whitelisted');
    await env.optionsClient.storage.local.set({ siteFilterMode: 'whitelist', allowedSites: ['127.0.0.1', 'localhost'] });
    await tick(40);
    assert.strictEqual((await env.sendFrom(subBlocked.sender, { type: 'T9_GET_SITE_POLICY' })).allowed, true, 'C4: whitelist with both hosts must allow iframe');

    // Dynamic field type change (text -> password) and SPA navigation
    await env.optionsClient.storage.local.set({ siteFilterMode: 'blacklist', disabledSites: [], allowedSites: [] });
    await tick(40);
    const spaFrame = mountContentFrame(env, sources, {
      href: 'https://app.example.com/route-a',
      isSubframe: false
    });
    const inp = spaFrame.doc.createElement('input');
    inp.type = 'text';
    spaFrame.doc.body.appendChild(inp);
    inp.focus();
    await tick(50);
    inp.value = 'прогр';
    inp.setSelectionRange(5, 5);
    inp.dispatchEvent(new MockEvent('input', { bubbles: true }));
    await waitUntil(() => Boolean(spaFrame.getPopup() && spaFrame.getPopup().classList.contains('is-open')), 800);

    // Dynamically switch type to password -> observer must hide popup immediately
    inp.type = 'password';
    spaFrame.triggerMutationOn(inp);
    assert(!spaFrame.getPopup().classList.contains('is-open'), 'C4: switching input type to password must immediately hide popup');

    // Switch back to text, open popup, then simulate SPA navigation (href change) -> popup hidden & Tab must not accept stale suggestion
    inp.type = 'text';
    inp.focus();
    inp.value = 'прогр';
    inp.setSelectionRange(5, 5);
    inp.dispatchEvent(new MockEvent('input', { bubbles: true }));
    await waitUntil(() => Boolean(spaFrame.getPopup() && spaFrame.getPopup().classList.contains('is-open')), 800);
    spaFrame.winLoc.href = 'https://app.example.com/route-b';
    spaFrame.win.dispatchWindowEvent('popstate');
    assert(!spaFrame.getPopup().classList.contains('is-open'), 'C4: SPA navigation must hide popup and reset runtime state');
    const tabEv = new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    inp.dispatchEvent(tabEv);
    assert.strictEqual(tabEv.defaultPrevented, false, 'C4: Tab after SPA navigation must not accept stale suggestion');
    console.log('✓ C4 cross-host iframe policy, whitelist/blacklist matrix, dynamic field-type change & SPA navigation verified');
  }

  // =========================================================================
  // C5: Action-linked learning rollback (autocorrect + selection + pre-existing counters + idempotency)
  // =========================================================================
  {
    const prevTs = 1700000123000;
    const env = createProfileEnv(sources, {
      enabled: true,
      learningEnabled: true,
      learnOnUndo: false,
      adaptiveAutocorrect: true,
      autoLearnThreshold: 2,
      userBoosts: { привет: 5 },
      userBoostTimestamps: { привет: prevTs },
      userBigrams: [['я', 'привет', 3, prevTs]],
      userTrigrams: [['и', 'я', 'привет', 2, prevTs]]
    });
    await env.sendOptions({ type: 'T9_STATS', waitSymSpell: true });
    const sender = { tab: { id: 7, url: 'https://chat.example.com/', incognito: false }, url: 'https://chat.example.com/', frameId: 0 };

    // 1. Autocorrect on "и я првиет " -> "и я привет " -> Backspace restores EXACT counts 3 / 2 / 5 & timestamps
    await env.sendFrom(sender, {
      type: 'T9_COMMIT_WORD', actionId: 'ac-c5-1', word: 'привет', prevWord: 'я', prev2Word: 'и', learningEnabled: true
    });
    await env.sendFrom(sender, {
      type: 'T9_LOG_AUTOCORRECT', id: 'ac-c5-1', original: 'првиет', replaced: 'привет', prevWord: 'я', reason: 'typo'
    });
    await tick(300);
    assert.strictEqual(env.storageData.userBigrams.find((b) => b[0] === 'я' && b[1] === 'привет')[2], 4);
    assert.strictEqual(env.storageData.userTrigrams.find((t) => t[0] === 'и' && t[1] === 'я' && t[2] === 'привет')[3], 3);

    const undo1 = await env.sendFrom(sender, {
      type: 'T9_MARK_AUTOCORRECT_UNDO', id: 'ac-c5-1', actionId: 'ac-c5-1', original: 'првиет', replaced: 'привет', reason: 'typo'
    });
    assert.strictEqual(undo1.ok, true);
    assert.strictEqual(undo1.rolledBack, true);
    assert.strictEqual(undo1.adaptive.undoCount, 1);

    // Repeat the SAME undo event -> MUST be idempotent (counts unchanged, adaptive undoCount STILL 1!)
    const undoDup = await env.sendFrom(sender, {
      type: 'T9_MARK_AUTOCORRECT_UNDO', id: 'ac-c5-1', actionId: 'ac-c5-1', original: 'првиет', replaced: 'привет', reason: 'typo'
    });
    assert.strictEqual(undoDup.ok, false);
    assert.strictEqual(undoDup.duplicate, true);
    assert.strictEqual(undoDup.adaptive.undoCount, 1, 'C5: duplicate undo must NOT bump adaptive undoCount');

    await tick(350);
    const biAfter = env.storageData.userBigrams.find((b) => b[0] === 'я' && b[1] === 'привет');
    const triAfter = env.storageData.userTrigrams.find((t) => t[0] === 'и' && t[1] === 'я' && t[2] === 'привет');
    assert.strictEqual(biAfter[2], 3, 'C5: pre-existing bigram count must be restored to 3');
    assert.strictEqual(biAfter[3], prevTs, 'C5: pre-existing bigram timestamp must be restored');
    assert.strictEqual(triAfter[3], 2, 'C5: pre-existing trigram count must be restored to 2');
    assert.strictEqual(triAfter[4], prevTs, 'C5: pre-existing trigram timestamp must be restored');
    assert.strictEqual(env.storageData.userBoosts['привет'], 5, 'C5: untouched boost must remain 5');
    assert.strictEqual(env.storageData.userBoostTimestamps['привет'], prevTs);
    assert.strictEqual(env.storageData.suppressedAutocorrects['првиет\tпривет'].undoCount, 1);
    assert.strictEqual(env.storageData.suppressedAutocorrects['првиет\tпривет'].suppressed, false);

    // 2. Fresh bigram "он првиет " -> Backspace deletes the brand-new bigram completely!
    await env.sendFrom(sender, {
      type: 'T9_COMMIT_WORD', actionId: 'ac-c5-fresh', word: 'привет', prevWord: 'он', learningEnabled: true
    });
    await env.sendFrom(sender, {
      type: 'T9_LOG_AUTOCORRECT', id: 'ac-c5-fresh', original: 'првиет', replaced: 'привет', prevWord: 'он', reason: 'typo'
    });
    await env.sendFrom(sender, {
      type: 'T9_MARK_AUTOCORRECT_UNDO', id: 'ac-c5-fresh', actionId: 'ac-c5-fresh', original: 'првиет', replaced: 'привет', reason: 'typo'
    });
    await tick(350);
    assert(
      !env.storageData.userBigrams.some((b) => b[0] === 'он' && b[1] === 'привет'),
      'C5: newly created bigram from undone autocorrect must be completely removed'
    );

    // 3. Selection accept + rollback + repeat rollback idempotency (boost, bigram, trigram)
    await env.sendFrom(sender, {
      type: 'T9_RECORD_SELECTION', actionId: 'sel-c5-1', word: 'привет', prevWord: 'я', prev2Word: 'и', acceptedSuggestion: true, charsSaved: 3, rank: 1
    });
    // Repeat same T9_RECORD_SELECTION actionId -> idempotent!
    await env.sendFrom(sender, {
      type: 'T9_RECORD_SELECTION', actionId: 'sel-c5-1', word: 'привет', prevWord: 'я', prev2Word: 'и', acceptedSuggestion: true, charsSaved: 3, rank: 1
    });
    await tick(300);
    assert.strictEqual(env.storageData.userBoosts['привет'], 6, 'C5: duplicate T9_RECORD_SELECTION must not double-increment boost');

    await env.sendFrom(sender, { type: 'T9_ROLLBACK_SELECTION', actionId: 'sel-c5-1', word: 'привет', prevWord: 'я', prev2Word: 'и' });
    await env.sendFrom(sender, { type: 'T9_ROLLBACK_SELECTION', actionId: 'sel-c5-1', word: 'привет', prevWord: 'я', prev2Word: 'и' });
    await tick(350);
    assert.strictEqual(env.storageData.userBoosts['привет'], 5, 'C5: duplicate selection rollback must not under-decrement boost');
    assert.strictEqual(env.storageData.userBoostTimestamps['привет'], prevTs);
    assert.strictEqual(env.storageData.userBigrams.find((b) => b[0] === 'я' && b[1] === 'привет')[2], 3);
    assert.strictEqual(env.storageData.userTrigrams.find((t) => t[0] === 'и' && t[1] === 'я' && t[2] === 'привет')[3], 2);

    // 4. Auto-learned userDict word rolled back cleanly
    await env.sendFrom(sender, { type: 'T9_COMMIT_WORD', actionId: 'ac-unk-1', word: 'униксловотест', learningEnabled: true, autoLearnThreshold: 1 });
    assert(env.storageData.userDict && env.storageData.userDict['униксловотест'], 'C5: unknown word auto-learned');
    await env.sendFrom(sender, { type: 'T9_MARK_AUTOCORRECT_UNDO', id: 'ac-unk-1', actionId: 'ac-unk-1', original: 'уникслов', replaced: 'униксловотест' });
    await tick(300);
    assert(!env.storageData.userDict['униксловотест'], 'C5: auto-learned word must be removed when action is rolled back');
    console.log('✓ C5 action-linked rollback (fresh & pre-existing bigrams/trigrams/boosts/userDict, timestamps & duplicate idempotency)');
  }

  // 18.5-C1: verified UI state, explicit reset scope, import cannot
  // silently re-enable storage, and real cleanup error responses are shown.
  {
    const env = createProfileEnv(sources, { enabled: true, storeOriginalWords:true });
    await env.sendOptions({type:'T9_STATS',waitSymSpell:true});
    const ui = mountOptionsPage(env,sources);
    const doc = ui.optDoc;
    const toggle=doc.getElementById('opt-store-original-words'), status=doc.getElementById('word-storage-status');
    const feedback=doc.getElementById('word-storage-feedback');
    assert(await waitUntil(()=>status.textContent.includes('Подтверждено'),1500));
    assert(toggle.checked && !toggle.disabled);
    env.faultState.failSetMessage='Synthetic privacy preference write failure';
    toggle.checked=false;
    toggle.dispatchEvent(new MockEvent('change',{bubbles:true}));
    assert(await waitUntil(()=>feedback.classList.contains('is-error'),1500));
    assert(toggle.disabled && status.textContent.includes('не подтверждено'));
    assert.strictEqual(env.storageData.storeOriginalWords,true);
    env.faultState.failSetMessage=null;
    doc.getElementById('btn-refresh-word-storage').click();
    assert(await waitUntil(()=>!toggle.disabled && !toggle.checked,1500));
    assert((await env.sendOptions(require('./helpers/disclosure').choose('personal'))).ok);
    assert(await waitUntil(()=>!toggle.disabled && toggle.checked,1500));
    toggle.checked=false;
    toggle.dispatchEvent(new MockEvent('change',{bubbles:true}));
    assert(await waitUntil(()=>env.storageData.storeOriginalWords===false && !toggle.disabled,1500));
    assert(!toggle.checked);
    const file=JSON.stringify({format:'ru-en-t9-backup',schemaVersion:2,data:{settings:{popupDelayMs:30,storeOriginalWords:true},storeOriginalWords:true}});
    const imp=doc.getElementById('input-import-json');
    imp.files=[{size:file.length,text:async()=>file}];
    imp.dispatchEvent(new MockEvent('change',{bubbles:true}));
    assert(await waitUntil(()=>doc.getElementById('backup-feedback').textContent.includes('Импорт успешен'),1500));
    assert.strictEqual(env.storageData.popupDelayMs,30);
    assert.strictEqual(env.storageData.storeOriginalWords,false,'Backup import must never alter privacy preference');
    // Reset settings preserves the independent preference.
    doc.getElementById('btn-reset-settings').click();
    await tick(80);
    assert.strictEqual(env.storageData.storeOriginalWords,false);
    // Full reset confirmation explicitly warns before removing consent.
    doc.getElementById('btn-reset-all').click();
    assert.match(doc.getElementById('reset-feedback').textContent,/T9 будет ждать нового согласия/);
    assert.strictEqual(env.storageData.storeOriginalWords,false);
    doc.getElementById('btn-reset-all').click();
    assert(await waitUntil(()=>env.storageData.storeOriginalWords===false && !env.storageData.privacyDisclosureDecision && !toggle.checked && !toggle.disabled,1500));

    env.faultState.failSetMessage='Synthetic category deletion failure';
    for (const [id,fb,twice] of [
      ['btn-clear-dict','dict-feedback',true],['btn-clear-ignored','ignored-feedback',false],
      ['btn-clear-ngrams','ngrams-feedback',false],['btn-clear-autocorrect-log','diag-feedback',false],
      ['btn-clear-suppressed-rules','diag-feedback',false]
    ]) {
      doc.getElementById(id).click();
      if(twice) doc.getElementById(id).click();
      assert(await waitUntil(()=>doc.getElementById(fb).textContent.includes('Не удалось очистить'),1500),id+' failed deletion must show error');
      assert(doc.getElementById(fb).classList.contains('is-error'),id+' must not claim success');
    }
    env.faultState.failSetMessage=null;
    console.log('✓ 18.5-C1 confirmed preference, write error/retry, import/reset boundaries and cleanup errors');
  }

  console.log('\nALL PROFILE, PRIVACY & ROLLBACK (STAGE 16.6.1) TESTS PASSED!');
}

module.exports = { createProfileEnv, loadSources, mountOptionsPage };

if (require.main === module) runTests().catch((err) => {
  console.error('PROFILE PRIVACY ROLLBACK TEST FAILED:', err);
  process.exit(1);
});
