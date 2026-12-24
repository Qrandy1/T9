'use strict';

const { installMockPrivateDisplay, visualText } = require('./helpers/mock_private_display');
const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI } = require('./helpers/mock_sender');
const vm = require('vm');
const zlib = require('zlib');
const assert = require('assert');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const sources = {};
for (const f of ['languages.js', 'settings.js', 'engine.js', 'emoji.js', 'background.js', 'content.js']) {
  sources[f] = fs.readFileSync(path.join(ROOT, f), 'utf8');
}

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function createMockIndexedDB() {
  const dbs = new Map();
  return {
    open(name) {
      const req = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      setTimeout(() => {
        let storeMap = dbs.get(name);
        const isNew = !storeMap;
        if (!storeMap) {
          storeMap = new Map();
          dbs.set(name, storeMap);
        }
        const db = {
          objectStoreNames: { contains: (s) => storeMap.has(s) },
          createObjectStore(s) {
            if (!storeMap.has(s)) storeMap.set(s, new Map());
          },
          transaction(s) {
            const tx = {
              oncomplete: null,
              onerror: null,
              objectStore() {
                const map = storeMap.get(s) || new Map();
                return {
                  get(key) {
                    const gr = { result: undefined, onsuccess: null, onerror: null };
                    setTimeout(() => {
                      gr.result = map.get(key);
                      if (gr.onsuccess) gr.onsuccess();
                    }, 0);
                    return gr;
                  },
                  put(val) {
                    map.set(val.cacheKey, val);
                    setTimeout(() => {
                      if (tx.oncomplete) tx.oncomplete();
                    }, 0);
                  },
                  clear() {
                    map.clear();
                    setTimeout(() => {
                      if (tx.oncomplete) tx.oncomplete();
                    }, 0);
                  }
                };
              }
            };
            return tx;
          },
          close() {}
        };
        req.result = db;
        if (isNew && req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      }, 0);
      return req;
    }
  };
}

function createBgEnv(sharedStorage, sharedIDB, fetchCounter) {
  if (!sharedStorage.privacyDisclosureDecision) Object.assign(sharedStorage, require('./helpers/disclosure').accepted());
  const storageListeners = [];
  const bgMessageListeners = [];
  const sentMessages = [];

  const makeChrome = (isBg) => ({
    runtime: {
      lastError: null,
      getURL: (r) => r === '' ? EXTENSION_BASE : path.join(ROOT, r),
      onMessage: { addListener: (fn) => { if (isBg) bgMessageListeners.push(fn); } },
      onInstalled: { addListener() {} },
      sendMessage(msg, cb, senderOverride) {
        msg = require('./helpers/disclosure').editorMessage(sharedStorage, msg);
        sentMessages.push(clone(msg));
        return new Promise((resolve) => {
          let settled = false;
          const finish = (resp) => {
            if (settled) return;
            settled = true;
            const out = clone(resp);
            if (typeof cb === 'function') cb(out);
            resolve(out);
          };
          for (const fn of bgMessageListeners) fn(msg, senderOverride || {}, finish);
        });
      }
    },
    storage: {
      local: {
        get(keys, cb) {
          const out = {};
          if (keys == null) {
            for (const k of Object.keys(sharedStorage)) out[k] = clone(sharedStorage[k]);
          } else if (typeof keys === 'object' && !Array.isArray(keys)) {
            for (const k of Object.keys(keys)) out[k] = k in sharedStorage ? clone(sharedStorage[k]) : clone(keys[k]);
          }
          if (typeof cb === 'function') cb(out);
          return Promise.resolve(out);
        },
        set(items, cb) {
          const changes = {};
          for (const k of Object.keys(items)) {
            changes[k] = { oldValue: clone(sharedStorage[k]), newValue: clone(items[k]) };
            sharedStorage[k] = clone(items[k]);
          }
          for (const fn of [...storageListeners]) fn(clone(changes), 'local');
          if (typeof cb === 'function') cb();
          return Promise.resolve();
        }
      },
      onChanged: { addListener: (fn) => storageListeners.push(fn) }
    }
  });

  const bgObj = {
    console, setTimeout, clearTimeout, performance: globalThis.performance, URL,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    indexedDB: sharedIDB,
    chrome: makeChrome(true),
    fetch(p) {
      fetchCounter.count += 1;
      if (String(p).endsWith('.gz')) fetchCounter.gzCount += 1;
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
      for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), bgCtx, { filename: f });
    }
  };
  bgObj.globalThis = bgObj;
  bgObj.self = bgObj;
  const bgCtx = vm.createContext(bgObj);
  vm.runInContext(sources['background.js'], bgCtx, { filename: 'background.js' });
  return { clientChrome: makeChrome(false), bgCtx, sentMessages };
}

class MockEvent {
  constructor(type, o = {}) {
    this.isTrusted = o.isTrusted !== false;
    this.type = type; this.bubbles = !!o.bubbles; this.cancelable = !!o.cancelable;
    this.composed = o.composed !== undefined ? !!o.composed : true;
    this.key = o.key || ''; this.code = o.code || '';
    this.ctrlKey = !!o.ctrlKey; this.altKey = !!o.altKey; this.shiftKey = !!o.shiftKey; this.metaKey = !!o.metaKey;
    this.isComposing = !!o.isComposing; this.inputType = o.inputType || ''; this.data = o.data || null;
    this.target = o.target || null; this._cp = o.composedPath || null;
    this.defaultPrevented = false; this.propagationStopped = false; this.immediatePropagationStopped = false;
  }
  composedPath() { return this._cp ? [...this._cp] : (this.target ? [this.target] : []); }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this.propagationStopped = true; }
  stopImmediatePropagation() { this.immediatePropagationStopped = true; this.propagationStopped = true; }
}
class MockNode {
  constructor(nt) { this.nodeType = nt; this.parentNode = null; this.childNodes = []; this._listeners = {}; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get isConnected() { let c = this; while (c.parentNode || c.host) c = c.parentNode || c.host; return c.nodeType === 9; }
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.childNodes.push(c); return c; }
  removeChild(c) { const i = this.childNodes.indexOf(c); if (i !== -1) { this.childNodes.splice(i, 1); c.parentNode = null; } return c; }
  contains(n) { let c = n; while (c) { if (c === this) return true; c = c.parentNode || c.host || null; } return false; }
  getRootNode() { let c = this; while (c.parentNode) c = c.parentNode; return c; }
  addEventListener(t, fn) { if (!this._listeners[t]) this._listeners[t] = []; this._listeners[t].push(fn); }
  dispatchEvent(ev) {
    const ch = []; let c = this;
    while (c) { ch.push(c); c = c.parentNode || (ev.composed ? c.host : null) || null; }
    if (!ev._cp) ev._cp = ch;
    if (!ev.target) ev.target = this;
    for (let i = ch.length - 1; i >= 0; i--) {
      for (const fn of [...(ch[i]._listeners[ev.type] || [])]) {
        fn.call(ch[i], ev);
        if (ev.immediatePropagationStopped) return !ev.defaultPrevented;
      }
      if (ev.propagationStopped) return !ev.defaultPrevented;
    }
    return !ev.defaultPrevented;
  }
}
class MockText extends MockNode {
  constructor(d = '') { super(3); this.data = String(d); }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}
class MockElement extends MockNode {
  constructor(tag, doc) {
    super(1); this.tagName = String(tag).toUpperCase(); this.ownerDocument = doc;
    this.attributes = new Map();
    this.style = {
      cssText: '',
      setProperty(k, v) { this[k] = v; },
      getPropertyValue(k) { return this[k] || ''; },
      removeProperty(k) { delete this[k]; }
    };
    this.dataset = {}; this._cls = ''; this.id = ''; this.value = ''; this.selectionStart = 0; this.selectionEnd = 0;
    this.hidden = false; this.shadowRoot = null;
    this._rect = { left: 40, top: 80, right: 340, bottom: 108, width: 300, height: 28 };
    this.classList = {
      add: (...a) => { const s = new Set(this._cls.split(/\s+/).filter(Boolean)); a.forEach((x) => s.add(x)); this._cls = [...s].join(' '); },
      remove: (...a) => { const s = new Set(this._cls.split(/\s+/).filter(Boolean)); a.forEach((x) => s.delete(x)); this._cls = [...s].join(' '); },
      toggle: (x, f) => { const n = f !== undefined ? !!f : !this.classList.contains(x); if (n) this.classList.add(x); else this.classList.remove(x); return n; },
      contains: (x) => this._cls.split(/\s+/).filter(Boolean).includes(x)
    };
  }
  get className() { return this._cls; }
  set className(v) { this._cls = String(v || ''); }
  get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
  getAttribute(n) { const k = String(n).toLowerCase(); if (k === 'id' && this.id) return this.id; if (k === 'class' && this._cls) return this._cls; if (k === 'type' && this._type !== undefined) return this._type; return this.attributes.has(k) ? this.attributes.get(k) : null; }
  setAttribute(n, v) { const k = String(n).toLowerCase(), s = String(v); this.attributes.set(k, s); if (k === 'id') this.id = s; if (k === 'class') this._cls = s; if (k === 'type') this._type = s; }
  get type() { if (this._type !== undefined) return this._type; if (this.tagName === 'INPUT') return 'text'; if (this.tagName === 'TEXTAREA') return 'textarea'; }
  set type(v) { this._type = String(v); this.attributes.set('type', String(v)); }
  get isContentEditable() { return false; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== undefined && v !== null && String(v) !== '') this.appendChild(new MockText(String(v))); }
  setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; }
  focus() { if (this.ownerDocument) this.ownerDocument.activeElement = this; this.dispatchEvent(new MockEvent('focusin', { bubbles: true })); }
  getBoundingClientRect() { return { ...this._rect }; }
  attachShadow() { const sr = new MockElement('#shadow-root', this.ownerDocument); sr.nodeType = 11; sr.host = this; this.shadowRoot = sr; return sr; }
  matches(sel) { return sel.split(',').some((s) => { s = s.trim(); if (!s) return false; if (s.startsWith('#')) return this.id === s.slice(1); if (s.startsWith('.')) return this.classList.contains(s.slice(1)); return this.tagName === s.toUpperCase(); }); }
  closest(s) { let c = this; while (c && c.nodeType === 1) { if (c.matches(s)) return c; c = c.parentElement; } return null; }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  querySelectorAll(s) { const r = []; const w = (n) => { for (const ch of n.childNodes) if (ch.nodeType === 1) { if (ch.matches(s)) r.push(ch); w(ch); } }; w(this); return r; }
}
class MockDocument extends MockNode {
  constructor() {
    super(9);
    this.documentElement = new MockElement('html', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
    this.activeElement = this.body;
  }
  createElement(t) { return new MockElement(t, this); }
  createTextNode(t) { return new MockText(t); }
  getElementById(id) { return this.documentElement.querySelector('#' + id); }
  getSelection() { return { rangeCount: 0, isCollapsed: true }; }
}

async function run() {
  const sharedStorage = {
    enabled: true,
    enabledLanguages: ['ru', 'en'],
    learningEnabled: true,
    autoLearnThreshold: 2,
    yoMode: 'force',
    suggestMinChars: 1,
    nextWordPrediction: true,
    insertSpaceAfterAccept: true
  };
  const sharedIDB = createMockIndexedDB();
  const fetch1 = { count: 0, gzCount: 0 };

  // Verify binary T9NG v2 format & <= 850 KB gz budget of data/ngrams.bin.gz
  const ngramsGzPath = path.join(ROOT, 'data', 'ngrams.bin.gz');
  assert(fs.existsSync(ngramsGzPath), 'data/ngrams.bin.gz must exist');
  const ngramsGzBuf = fs.readFileSync(ngramsGzPath);
  assert(
    ngramsGzBuf.byteLength <= 850 * 1024,
    `data/ngrams.bin.gz must be <= 850 KB gz, got ${(ngramsGzBuf.byteLength / 1024).toFixed(1)} KB`
  );
  const ngramsRawBuf = zlib.gunzipSync(ngramsGzBuf);
  assert.strictEqual(ngramsRawBuf.slice(0, 4).toString('ascii'), 'T9NG', 'Binary ngrams magic must be T9NG');

  const bg1 = createBgEnv(sharedStorage, sharedIDB, fetch1);
  const st1 = await bg1.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  assert.strictEqual(st1.ok, true);
  assert.strictEqual(st1.ngramsFormatVersion, 2, `Expected ngramsFormatVersion=2, got ${st1.ngramsFormatVersion}`);
  assert(st1.corpusBigramKeys >= 10000, `Expected >= 10000 bigram keys, got ${st1.corpusBigramKeys}`);
  assert(st1.corpusTrigramKeys >= 15000, `Expected >= 15000 trigram keys, got ${st1.corpusTrigramKeys}`);
  assert(st1.corpusBigramPairs + st1.corpusTrigramPairs >= 120000, `Expected >= 120000 bi+tri entries, got ${st1.corpusBigramPairs + st1.corpusTrigramPairs}`);
  assert(st1.corpusVerbObjKeys >= 1000, `Expected >= 1000 Verb->Object verb keys, got ${st1.corpusVerbObjKeys}`);
  assert(st1.corpusVerbObjPairs >= 5000, `Expected >= 5000 Verb->Object pairs, got ${st1.corpusVerbObjPairs}`);

  // Wait briefly for IDB ngrams/index snapshot persistence.
  await new Promise((r) => setTimeout(r, 90));
  assert.strictEqual(fetch1.gzCount, 5, 'Initial cold boot loads ru, en, ngrams.bin.gz, ru_morph, and neural_lm .gz');

  // Verify no Tatoeba Tom/Mary leaks or spam in binary corpusNgrams vocabulary & Verb->Object lookup works.
  const ngramsAudit = vm.runInContext(`
    (() => {
      const banned = ['том', 'мэри', 'tom', 'mary'];
      let leaks = 0;
      if (corpusNgrams && Array.isArray(corpusNgrams.words)) {
        for (const b of banned) {
          if (ENGINE.lookupNgramWordId(corpusNgrams, b) !== -1) leaks++;
        }
      }
      const sendObjs = [];
      ENGINE.forEachCorpusVerbObject(corpusNgrams, 'send', 'send', true, null, (w, s) => sendObjs.push({ w, s }));
      const ruSendObjs = [];
      ENGINE.forEachCorpusVerbObject(corpusNgrams, 'отправить', 'отправить', true, null, (w, s) => ruSendObjs.push({ w, s }));
      const newBi = [];
      ENGINE.forEachCorpusBigram(corpusNgrams, 'new', 'new', true, null, (w) => newBi.push(w));
      return {
        leaks,
        hasFlatTypedArrays: Boolean(
          corpusNgrams &&
          corpusNgrams.biKeyWordIds instanceof Int32Array &&
          corpusNgrams.biWeights instanceof Uint8Array &&
          corpusNgrams.triKeyW1 instanceof Int32Array &&
          corpusNgrams.voKeyWordIds instanceof Int32Array &&
          corpusNgrams.voWeights instanceof Uint8Array
        ),
        sendObjsCount: sendObjs.length,
        ruSendObjsCount: ruSendObjs.length,
        newHasVery: newBi.includes('very'),
        badReject: ENGINE.parseCorpusNgramsBuffer(new Uint8Array([1, 2, 3, 4])) === null
      };
    })()
  `, bg1.bgCtx);
  assert.strictEqual(ngramsAudit.leaks, 0, 'Corpus ngrams must have zero Tom/Mary character leaks');
  assert.strictEqual(ngramsAudit.hasFlatTypedArrays, true, 'Corpus ngrams must use flat Int32Array + Uint8Array tables');
  assert(ngramsAudit.sendObjsCount >= 3, `Expected >= 3 EN Verb->Object hits for "send", got ${ngramsAudit.sendObjsCount}`);
  assert(ngramsAudit.ruSendObjsCount >= 3, `Expected >= 3 RU Verb->Object hits for "отправить", got ${ngramsAudit.ruSendObjsCount}`);
  assert.strictEqual(ngramsAudit.newHasVery, false, 'Modern Kneser-Ney/PMI corpus must not contain Tatoeba artifact "new very"');
  assert.strictEqual(ngramsAudit.badReject, true, 'parseCorpusNgramsBuffer must reject invalid magic/truncated buffers');
  console.log(
    `✓ Binary T9NG v2 N-grams loaded (${(ngramsGzBuf.byteLength / 1024).toFixed(1)} KB gz, ` +
    `${st1.corpusBigramKeys} bi / ${st1.corpusTrigramKeys} tri / ${st1.corpusVerbObjKeys} VO verbs, ` +
    `${st1.corpusBigramPairs + st1.corpusTrigramPairs + st1.corpusVerbObjPairs} edges) with 0 leaks`
  );

  // Verify cached SW wake-up skips fetching ALL .gz files and retains corpus keys.
  const fetch2 = { count: 0, gzCount: 0 };
  const bg2 = createBgEnv(sharedStorage, sharedIDB, fetch2);
  const st2 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  assert.strictEqual(fetch2.gzCount, 0, 'IDB wake-up must skip all .gz fetches including ngrams.bin.gz');
  assert.strictEqual(st2.ngramsLoadedFromCache, true, 'Binary N-grams must restore from IDB cache');
  assert.strictEqual(st2.corpusTrigramKeys, st1.corpusTrigramKeys);
  assert.strictEqual(st2.corpusVerbObjKeys, st1.corpusVerbObjKeys);
  console.log('✓ IDB cold-start cache restores dictionaries and binary T9NG v2 N-grams (0 .gz fetches)');

  // Verify T9_NEXT_WORD with 2-word context (RU + EN) & starter/corpus bigram hierarchy.
  const nwHi = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_NEXT_WORD', prevWord: 'привет', limit: 6 });
  assert.deepStrictEqual(nwHi.suggestions.slice(0, 3), ['как', 'что', 'всем']);
  assert(nwHi.suggestions.slice(0, 4).includes('ты'), `Expected starter "ты" in top-4, got ${JSON.stringify(nwHi.suggestions)}`);

  const nwTriRu = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'на',
    prevWord: 'самом',
    limit: 6
  });
  assert.strictEqual(nwTriRu.suggestions[0], 'деле', `Expected "деле" after "на самом", got ${JSON.stringify(nwTriRu.suggestions)}`);

  const nwTriEn = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'looking',
    prevWord: 'forward',
    limit: 6
  });
  assert.strictEqual(nwTriEn.suggestions[0], 'to', `Expected "to" after "looking forward", got ${JSON.stringify(nwTriEn.suggestions)}`);
  console.log('✓ T9_NEXT_WORD trigram & starter bigram hierarchy verified');

  // Verify 1-letter context injection (prefix matches).
  const q1 = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'г',
    prev2Word: 'в',
    prevWord: 'новом',
    limit: 5
  });
  assert(q1.suggestions.slice(0, 3).includes('году'), `Expected "году" in top-3 for "в новом + г", got ${JSON.stringify(q1.suggestions)}`);

  const q2 = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 't',
    prev2Word: 'looking',
    prevWord: 'forward',
    limit: 5
  });
  assert(q2.suggestions.slice(0, 2).includes('to'), `Expected "to" in top-2 for "looking forward + t", got ${JSON.stringify(q2.suggestions)}`);
  console.log('✓ 1-letter contextual prefix injection verified');

  // Verify Russian preposition-case heuristic.
  const qPrep1 = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'москв',
    prevWord: 'в',
    limit: 5
  });
  assert(
    qPrep1.suggestions[0] === 'москве' || qPrep1.suggestions[0] === 'москву',
    `Expected prepositional/accusative form top for "в москв", got ${JSON.stringify(qPrep1.suggestions)}`
  );

  const qPrep2 = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'работ',
    prevWord: 'для',
    limit: 5
  });
  assert.strictEqual(
    qPrep2.suggestions[0],
    'работы',
    `Expected genitive "работы" top for "для работ", got ${JSON.stringify(qPrep2.suggestions)}`
  );
  console.log('✓ Russian preposition-case scoring heuristic verified');

  // Verify language filter excludes English n-grams when EN is disabled.
  const stRuOnly = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_STATS',
    enabledLanguages: ['ru'],
    waitSymSpell: true
  }, undefined, ADMIN_UI);
  assert.strictEqual(stRuOnly.enWords, 0);
  const nwEnFiltered = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'looking',
    prevWord: 'forward',
    limit: 5
  });
  assert.strictEqual(nwEnFiltered.suggestions.length, 0, 'Disabled EN language must suppress EN corpus n-grams');
  await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_STATS',
    enabledLanguages: ['ru', 'en'],
    waitSymSpell: true
  }, undefined, ADMIN_UI);
  console.log('✓ Active language filter verified for corpus N-grams');

  // Verify content.js Document/Topic Cache + sensitive field privacy + userTrigrams learning.
  const doc = new MockDocument();
  const ta = doc.createElement('textarea');
  ta.id = 'editor';
  ta.value = 'Мы обсуждаем микросервисы, деплой и кубернетес на сервере. Сейчас нужен ';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  doc.body.appendChild(ta);

  const pwd = doc.createElement('input');
  pwd.type = 'password';
  pwd.value = 'секретныйпароль';
  pwd.selectionStart = pwd.selectionEnd = pwd.value.length;
  doc.body.appendChild(pwd);

  const win = {
    document: doc,
    location: { hostname: 'example.com' },
    chrome: bg2.clientChrome,
    navigator: {},
    console,
    setTimeout,
    clearTimeout,
    performance: globalThis.performance,
    getComputedStyle: () => ({ fontSize: '14px', lineHeight: '20px', fontFamily: 'sans-serif', paddingTop: '4px', paddingLeft: '6px' }),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    HTMLElement: MockElement,
    HTMLInputElement: MockElement,
    HTMLTextAreaElement: MockElement,
    Event: MockEvent,
    InputEvent: MockEvent,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {}
  };
  win.window = win;
  win.globalThis = win;
  installMockPrivateDisplay(win);
  const cCtx = vm.createContext(win);
  vm.runInContext(sources['languages.js'], cCtx, { filename: 'languages.js' });
  vm.runInContext(sources['settings.js'], cCtx, { filename: 'settings.js' });
  vm.runInContext(sources['emoji.js'], cCtx, { filename: 'emoji.js' });
  vm.runInContext(sources['content.js'], cCtx, { filename: 'content.js' });
  await new Promise((r) => setTimeout(r, 30));

  // Type "м" in textarea -> topicWords should contain "микросервисы" and surface it in top suggestions.
  ta.focus();
  await new Promise((r) => setTimeout(r, 20));
  const pos = ta.value.length;
  ta.value = ta.value + 'м';
  ta.selectionStart = ta.selectionEnd = pos + 1;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 90));

  const queryMsgs = bg2.sentMessages.filter((m) => m.type === 'T9_QUERY');
  const lastQ = queryMsgs[queryMsgs.length - 1];
  assert(lastQ && Array.isArray(lastQ.topicWords), 'content.js must send topicWords with T9_QUERY');
  assert(lastQ.topicWords.includes('микросервисы'), `Expected topicWords to include "микросервисы", got ${JSON.stringify(lastQ.topicWords)}`);
  assert(!lastQ.topicWords.includes('секретныйпароль'), 'Topic cache must NEVER read password fields');

  // Verify T9_QUERY actually ranks topic word "микросервисы" near the top for prefix "мик".
  const qTopic = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'мик',
    topicWords: lastQ.topicWords,
    limit: 5
  });
  assert(qTopic.suggestions.slice(0, 3).includes('микросервисы'), `Expected topic word "микросервисы" boosted in ${JSON.stringify(qTopic.suggestions)}`);

  // Focus password field and type -> must not send T9_QUERY from sensitive field!
  const beforePwdCount = bg2.sentMessages.filter((m) => m.type === 'T9_QUERY').length;
  pwd.focus();
  pwd.value += 'x';
  pwd.selectionStart = pwd.selectionEnd = pwd.value.length;
  pwd.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  const afterPwdCount = bg2.sentMessages.filter((m) => m.type === 'T9_QUERY').length;
  assert.strictEqual(afterPwdCount, beforePwdCount, 'Sensitive password field must not trigger T9_QUERY');
  console.log('✓ Content Document/Topic Cache & sensitive-field exclusion verified');

  // Verify personal userTrigrams learning overrides corpus & clears on T9_CLEAR_STATS.
  await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_COMMIT_WORD',
    prev2Word: 'в',
    prevWord: 'новом',
    word: 'интерфейсе'
  });
  const nwLearnedTri = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NEXT_WORD',
    prev2Word: 'в',
    prevWord: 'новом',
    limit: 5
  });
  assert.strictEqual(
    nwLearnedTri.suggestions[0],
    'интерфейсе',
    `Personal learned trigram must rank #1, got ${JSON.stringify(nwLearnedTri.suggestions)}`
  );
  const stWithTri = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert(stWithTri.userTrigramCount >= 1);

  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_CLEAR_STATS' }, undefined, ADMIN_UI);
  const stAfterClear = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(stAfterClear.userTrigramCount, 0, 'T9_CLEAR_STATS must reset userTrigrams');
  console.log('✓ Personal userTrigrams learning & reset verified');

  // Verify T9_IGNORED_ADD purges word from userDict, userBoosts, userBigrams, and userTrigrams.
  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_USER_DICT_ADD', word: 'финский' }, undefined, ADMIN_UI);
  await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_RECORD_SELECTION',
    word: 'финский',
    prev2Word: 'это',
    prevWord: 'же'
  });
  const stBeforeIgnore = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert(stBeforeIgnore.userDictCount >= 1 && stBeforeIgnore.bigramCount >= 1 && stBeforeIgnore.userTrigramCount >= 1);

  const ignRes = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_IGNORED_ADD', word: 'финский' });
  assert.strictEqual(ignRes.ok, true);
  const stAfterIgnore = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(stAfterIgnore.userDictCount, 0, 'T9_IGNORED_ADD must remove word from userDict');
  assert.strictEqual(stAfterIgnore.boostCount, 0, 'T9_IGNORED_ADD must remove word from userBoosts');
  assert.strictEqual(stAfterIgnore.bigramCount, 0, 'T9_IGNORED_ADD must purge word from userBigrams');
  assert.strictEqual(stAfterIgnore.userTrigramCount, 0, 'T9_IGNORED_ADD must purge word from userTrigrams');
  console.log('✓ T9_IGNORED_ADD complete memory purge (dict/boosts/bigrams/trigrams) verified');

  // Verify digit safety rules in content.js:
  // 1) Default digitSelectionMode === 'alt_digits': bare '1' in prefix mode is NOT hijacked, Alt+1 accepts #1.
  ta.focus();
  await new Promise((r) => setTimeout(r, 20));
  ta.value = 'прив';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 90));

  const bareInAlt = new MockEvent('keydown', { key: '1', code: 'Digit1', bubbles: true, cancelable: true });
  ta.dispatchEvent(bareInAlt);
  assert.strictEqual(bareInAlt.defaultPrevented, false, 'Default alt_digits mode must NOT hijack bare "1"');
  assert.strictEqual(ta.value, 'прив', 'Bare "1" under alt_digits must not insert any suggestion');

  ta.value = 'прив';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 90));
  const alt1Ev = new MockEvent('keydown', { key: '1', code: 'Digit1', altKey: true, bubbles: true, cancelable: true });
  ta.dispatchEvent(alt1Ev);
  assert.strictEqual(alt1Ev.defaultPrevented, true, 'Alt+1 in alt_digits mode must accept suggestion #1');
  assert(ta.value.length > 'прив'.length, 'Alt+1 must insert suggested word');

  // 2) Explicit digitSelectionMode === 'digits': bare '1' after space (next-word mode) and Numpad1 must NOT hijack input!
  await bg2.clientChrome.storage.local.set({ digitSelectionMode: 'digits' });
  await new Promise((r) => setTimeout(r, 20));

  // Next-word mode ("привет "): popup opens with next-word suggestions, pressing "1" must NOT hijack.
  ta.value = 'привет ';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 90));

  const nextWordDigit = new MockEvent('keydown', { key: '1', code: 'Digit1', bubbles: true, cancelable: true });
  ta.dispatchEvent(nextWordDigit);
  assert.strictEqual(nextWordDigit.defaultPrevented, false, 'Next-word mode after space must NEVER hijack bare digits');
  assert.strictEqual(ta.value, 'привет ', 'Pressing "1" after space must not replace with a suggested word');

  // Prefix mode ("прив") with Numpad1 under 'digits' mode: Numpad must NEVER hijack input.
  ta.value = 'прив';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 90));

  const numpadEv = new MockEvent('keydown', { key: '1', code: 'Numpad1', bubbles: true, cancelable: true });
  ta.dispatchEvent(numpadEv);
  assert.strictEqual(numpadEv.defaultPrevented, false, 'Numpad digits must NEVER hijack input even in digits mode');
  assert.strictEqual(ta.value, 'прив', 'Pressing Numpad1 must not insert a suggested word');
  console.log('✓ Safe digit handling (alt_digits default, next-word guard, Numpad guard) verified');

  // Verify auto-rollback of learning on Backspace right after accepting a suggestion.
  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_CLEAR_STATS' }, undefined, ADMIN_UI);
  await bg2.clientChrome.storage.local.set({ digitSelectionMode: 'alt_digits' });
  await new Promise((r) => setTimeout(r, 20));
  ta.focus();
  ta.value = 'это очень прив';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 90));

  const acceptAlt1 = new MockEvent('keydown', { key: '1', code: 'Digit1', altKey: true, bubbles: true, cancelable: true });
  ta.dispatchEvent(acceptAlt1);
  assert.strictEqual(acceptAlt1.defaultPrevented, true, 'Alt+1 must accept suggestion before rollback check');
  await new Promise((r) => setTimeout(r, 30));
  const stAfterAccept = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert(stAfterAccept.boostCount >= 1 && stAfterAccept.bigramCount >= 1 && stAfterAccept.userTrigramCount >= 1);

  const bsEv = new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
  ta.dispatchEvent(bsEv);
  assert.strictEqual(bsEv.defaultPrevented, true, 'One-Backspace Undo after accept must restore original prefix');
  assert.strictEqual(ta.value, 'это очень прив', 'One-Backspace Undo must restore "это очень прив"');
  await new Promise((r) => setTimeout(r, 30));
  const stAfterRollback = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(stAfterRollback.boostCount, 0, 'Backspace after accept must roll back boost');
  assert.strictEqual(stAfterRollback.bigramCount, 0, 'Backspace after accept must roll back bigram');
  assert.strictEqual(stAfterRollback.userTrigramCount, 0, 'Backspace after accept must roll back trigram');

  // With backspaceUndoEnabled=false, Backspace falls back to native char deletion + learning rollback.
  await bg2.clientChrome.storage.local.set({ backspaceUndoEnabled: false });
  await new Promise((r) => setTimeout(r, 20));
  ta.value = 'это очень прив';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 90));
  const acceptAlt1NoUndo = new MockEvent('keydown', { key: '1', code: 'Digit1', altKey: true, bubbles: true, cancelable: true });
  ta.dispatchEvent(acceptAlt1NoUndo);
  assert.strictEqual(acceptAlt1NoUndo.defaultPrevented, true);
  await new Promise((r) => setTimeout(r, 30));
  const bsEvNoUndo = new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
  ta.dispatchEvent(bsEvNoUndo);
  assert.strictEqual(bsEvNoUndo.defaultPrevented, false, 'When backspaceUndoEnabled=false, Backspace rollback must not prevent native char deletion');
  await new Promise((r) => setTimeout(r, 30));
  const stAfterNoUndoRollback = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(stAfterNoUndoRollback.boostCount, 0, 'Backspace rollback with undo disabled must still roll back boost');
  assert.strictEqual(stAfterNoUndoRollback.bigramCount, 0, 'Backspace rollback with undo disabled must still roll back bigram');
  assert.strictEqual(stAfterNoUndoRollback.userTrigramCount, 0, 'Backspace rollback with undo disabled must still roll back trigram');
  await bg2.clientChrome.storage.local.set({ backspaceUndoEnabled: true });
  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_CLEAR_STATS' }, undefined, ADMIN_UI);
  console.log('✓ Suggestion acceptance Backspace learning rollback verified');

  // Verify T9_NGRAM_REMOVE & T9_NGRAMS_CLEAR (and preservation of userDict).
  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_USER_DICT_ADD', word: 'тестслово' }, undefined, ADMIN_UI);
  await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_RECORD_SELECTION',
    word: 'альфа',
    prev2Word: 'один',
    prevWord: 'два'
  });
  await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_RECORD_SELECTION',
    word: 'бета',
    prevWord: 'три'
  });
  const remBi = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NGRAM_REMOVE',
    kind: 'bigram',
    prev: 'два',
    next: 'альфа'
  }, undefined, ADMIN_UI);
  assert.strictEqual(remBi.ok, true);
  assert.strictEqual(remBi.userBigrams.length, 1, 'Removing one bigram should preserve others');
  assert.strictEqual(remBi.userBigrams[0][0], 'три');
  assert.strictEqual(remBi.userTrigrams.length, 1, 'Removing bigram should preserve trigrams');

  const remTri = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_NGRAM_REMOVE',
    kind: 'trigram',
    prev2: 'один',
    prev: 'два',
    next: 'альфа'
  }, undefined, ADMIN_UI);
  assert.strictEqual(remTri.ok, true);
  assert.strictEqual(remTri.userTrigrams.length, 0);
  assert.strictEqual(remTri.userBigrams.length, 1);

  const clrAllNgrams = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_NGRAMS_CLEAR' }, undefined, ADMIN_UI);
  assert.strictEqual(clrAllNgrams.ok, true);
  assert.strictEqual(clrAllNgrams.userBigrams.length, 0);
  assert.strictEqual(clrAllNgrams.userTrigrams.length, 0);
  const stAfterNgramsClear = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert(stAfterNgramsClear.userDictCount >= 1, 'T9_NGRAMS_CLEAR must preserve userDict');
  console.log('✓ T9_NGRAM_REMOVE & T9_NGRAMS_CLEAR verified');

  // Verify fomr -> from and thankyou -> thank you autocorrections.
  const acFomr = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'fomr' });
  assert.strictEqual(acFomr.autocorrect, 'from', `Expected fomr -> from, got ${acFomr.autocorrect}`);
  const acThankYou = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'thankyou' });
  assert.strictEqual(acThankYou.autocorrect, 'thank you', `Expected thankyou -> thank you, got ${acThankYou.autocorrect}`);
  console.log('✓ fomr -> from and thankyou -> thank you verified');

  // Verify Ghost Text layout default, inline vs chip mode switching, ArrowDown cycling & Tab accept.
  ta.focus();
  await new Promise((r) => setTimeout(r, 20));
  ta.value = 'прив';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 90));

  const ghostHost = doc.getElementById('ru-t9-extension-host');
  const ghostPopup = ghostHost && ghostHost.shadowRoot && ghostHost.shadowRoot.querySelector('.t9-popup');
  assert(ghostPopup && ghostPopup.classList.contains('is-open'), 'Ghost popup must open on prefix input');
  assert.strictEqual(ghostPopup.getAttribute('data-layout'), 'ghost', 'Default layout must be ghost');
  assert.strictEqual(ghostPopup.getAttribute('data-ghost-mode'), 'inline', 'End-of-line prefix must use inline ghost mode');

  // ArrowDown cycles to 2nd item & keeps inline mode, Tab accepts 2nd suggestion cleanly.
  const itemsBeforeDown = ghostHost.shadowRoot.querySelectorAll('.t9-item');
  const secondWord = itemsBeforeDown[1] && visualText(itemsBeforeDown[1].querySelector('.t9-word'));
  assert(secondWord && secondWord.startsWith('прив'), 'Expected 2nd suggestion starting with прив');
  const downEv = new MockEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
  ta.dispatchEvent(downEv);
  assert.strictEqual(downEv.defaultPrevented, true);
  assert.strictEqual(itemsBeforeDown[1].getAttribute('aria-selected'), 'true');
  const tabEv = new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  ta.dispatchEvent(tabEv);
  assert.strictEqual(tabEv.defaultPrevented, true);
  assert.strictEqual(ta.value, `${secondWord} `, 'Tab in Ghost mode must accept active suggestion');

  // Mid-word caret ("прив| друг") must fall back to translucent chip mode.
  ta.value = 'прив друг';
  ta.selectionStart = ta.selectionEnd = 4;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 90));
  assert.strictEqual(ghostPopup.getAttribute('data-ghost-mode'), 'chip', 'Mid-word completion must use chip mode');

  // Layout/typo autocorrect ("ghbdtn") must fall back to chip mode.
  ta.value = 'ghbdtn';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 90));
  assert.strictEqual(ghostPopup.getAttribute('data-ghost-mode'), 'chip', 'Autocorrect replacement must use chip mode');
  console.log('✓ Ghost Text (default layout, inline/chip switching, ArrowDown & Tab) verified');

  // Verify curated Russian case-governed phrases.
  const phraseCases = [
    { prevWord: 'в', prefix: 'дан', expected: 'данном случае' },
    { prevWord: 'на', prefix: 'сам', expected: 'самом деле' },
    { prevWord: 'по', prefix: 'край', expected: 'крайней мере' },
    { prevWord: 'в', prefix: 'теч', expected: 'течение дня' },
    { prevWord: 'с', prefix: 'точк', expected: 'точки зрения' },
    { prevWord: 'в', prefix: 'перв', expected: 'первую очередь' }
  ];
  for (const pc of phraseCases) {
    const rq = await bg2.clientChrome.runtime.sendMessage({
      type: 'T9_QUERY',
      prefix: pc.prefix,
      prevWord: pc.prevWord,
      limit: 5
    });
    assert.strictEqual(
      rq.suggestions[0],
      pc.expected,
      `Phrase mismatch for "${pc.prevWord} ${pc.prefix}": expected "${pc.expected}", got ${JSON.stringify(rq.suggestions)}`
    );
  }
  // Preposition "по" + prepositional temporal form "приезде"
  const qPoPriezd = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'приезд',
    prevWord: 'по',
    limit: 5
  });
  assert.strictEqual(
    qPoPriezd.suggestions[0],
    'приезде',
    `Expected "приезде" top for "по + приезд", got ${JSON.stringify(qPoPriezd.suggestions)}`
  );

  // Verify next-word multi-word phrases.
  const nwDobrogo = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_NEXT_WORD', prevWord: 'доброго', limit: 5 });
  assert.strictEqual(nwDobrogo.suggestions[0], 'времени суток', `Got ${JSON.stringify(nwDobrogo.suggestions)}`);
  const nwVSvyazi = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_NEXT_WORD', prev2Word: 'в', prevWord: 'связи', limit: 5 });
  assert.strictEqual(nwVSvyazi.suggestions[0], 'с тем', `Got ${JSON.stringify(nwVSvyazi.suggestions)}`);
  const nwNiV = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_NEXT_WORD', prev2Word: 'ни', prevWord: 'в', limit: 5 });
  assert.strictEqual(nwNiV.suggestions[0], 'коем случае', `Got ${JSON.stringify(nwNiV.suggestions)}`);
  const nwTem = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_NEXT_WORD', prevWord: 'тем', limit: 5 });
  assert.strictEqual(nwTem.suggestions[0], 'не менее', `Got ${JSON.stringify(nwTem.suggestions)}`);

  // Verify Russian case agreement (adjective-noun & governing verbs).
  const agreementCases = [
    { prev2Word: 'с', prevWord: 'добрым', prefix: 'утр', expected: 'утром' },
    { prev2Word: 'в', prevWord: 'хорошем', prefix: 'настро', expected: 'настроении' },
    { prev2Word: 'без', prevWord: 'лишних', prefix: 'вопрос', expected: 'вопросов' },
    { prev2Word: '', prevWord: 'помочь', prefix: 'брат', expected: 'брату' },
    { prev2Word: '', prevWord: 'заниматься', prefix: 'спорт', expected: 'спортом' }
  ];
  for (const ac of agreementCases) {
    const rq = await bg2.clientChrome.runtime.sendMessage({
      type: 'T9_QUERY',
      prefix: ac.prefix,
      prevWord: ac.prevWord,
      prev2Word: ac.prev2Word,
      limit: 5
    });
    assert.strictEqual(
      rq.suggestions[0],
      ac.expected,
      `Agreement mismatch for "${ac.prev2Word} ${ac.prevWord} + ${ac.prefix}": expected "${ac.expected}", got ${JSON.stringify(rq.suggestions)}`
    );
  }
  const rqHelpFriend = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'друг',
    prevWord: 'помочь',
    limit: 5
  });
  assert(
    rqHelpFriend.suggestions.slice(0, 2).includes('другу'),
    `Expected dative "другу" in top-2 for "помочь + друг", got ${JSON.stringify(rqHelpFriend.suggestions)}`
  );

  // Verify dynamic EN trigram chaining (as + "so" -> "soon as", looking + "forw" -> "forward to").
  const enChain1 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_QUERY', prefix: 'so', prevWord: 'as', limit: 5 });
  assert(enChain1.suggestions.includes('soon as'), `Expected "soon as" in ${JSON.stringify(enChain1.suggestions)}`);
  const enChain2 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_QUERY', prefix: 'forw', prevWord: 'looking', limit: 5 });
  assert(enChain2.suggestions.includes('forward to'), `Expected "forward to" in ${JSON.stringify(enChain2.suggestions)}`);

  // Verify yoMode: 'off' strips ё in phrases & EN-only filter suppresses RU phrases.
  const qYoOff = await bg2.clientChrome.runtime.sendMessage({
    type: 'T9_QUERY',
    prefix: 'сч',
    prev2Word: 'по',
    prevWord: 'большому',
    yoMode: 'off',
    limit: 5
  });
  assert.strictEqual(qYoOff.suggestions[0], 'счету', `yoMode=off must fold ё -> е in phrases, got ${JSON.stringify(qYoOff.suggestions)}`);

  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS', enabledLanguages: ['en'], waitSymSpell: true }, undefined, ADMIN_UI);
  const ruSuppressed = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_QUERY', prefix: 'сам', prevWord: 'на', limit: 5 });
  assert(!ruSuppressed.suggestions.includes('самом деле'), 'RU phrases must be suppressed when only EN is active');
  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS', enabledLanguages: ['ru', 'en'], waitSymSpell: true }, undefined, ADMIN_UI);

  // E2E Ghost Text multi-word completion ("на сам" -> Tab -> "на самом деле ") + Backspace rollback.
  await bg2.clientChrome.runtime.sendMessage({ type: 'T9_CLEAR_STATS' }, undefined, ADMIN_UI);
  await bg2.clientChrome.storage.local.set({ digitSelectionMode: 'alt_digits', insertSpaceAfterAccept: true });
  await new Promise((r) => setTimeout(r, 20));
  ta.focus();
  ta.value = 'на сам';
  ta.selectionStart = ta.selectionEnd = ta.value.length;
  ta.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 90));
  assert.strictEqual(ghostPopup.getAttribute('data-ghost-mode'), 'inline', 'Multi-word phrase prefix must render inline Ghost Text');

  const acceptPhraseTab = new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  ta.dispatchEvent(acceptPhraseTab);
  assert.strictEqual(acceptPhraseTab.defaultPrevented, true);
  assert.strictEqual(ta.value, 'на самом деле ', `Expected full phrase insertion, got "${ta.value}"`);
  await new Promise((r) => setTimeout(r, 30));

  const bsPhraseRollback = new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
  ta.dispatchEvent(bsPhraseRollback);
  await new Promise((r) => setTimeout(r, 30));
  const stAfterPhraseRollback = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(stAfterPhraseRollback.boostCount, 0, 'Multi-word rollback must revert all token boosts');
  assert.strictEqual(stAfterPhraseRollback.bigramCount, 0, 'Multi-word rollback must revert all bigrams');
  assert.strictEqual(stAfterPhraseRollback.userTrigramCount, 0, 'Multi-word rollback must revert all trigrams');
  console.log('✓ Case-governed RU phrases, case agreement, dynamic chaining & multi-word Ghost rollback verified');

  // Verify Smart Russian Commas (conjunctions, introductory phrases, false-positive guards, Backspace undo & toggle).
  await bg2.clientChrome.storage.local.set({ smartRussianCommas: true, backspaceUndoEnabled: true, learnOnUndo: true });
  await new Promise((r) => setTimeout(r, 20));
  ta.focus();

  const pressSpaceAfter = (text) => {
    ta.value = text;
    ta.selectionStart = ta.selectionEnd = text.length;
    const sp = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    ta.dispatchEvent(sp);
    return sp;
  };

  // Positive conjunctions & introductory cases:
  const commaPositives = [
    { input: 'я хотел пойти а', expected: 'я хотел пойти, а ' },
    { input: 'хотел успеть но', expected: 'хотел успеть, но ' },
    { input: 'не пришёл потому что', expected: 'не пришёл, потому что ' },
    { input: 'человек который', expected: 'человек, который ' },
    { input: 'К сожалению', expected: 'К сожалению, ' },
    { input: 'мы к сожалению', expected: 'мы, к сожалению, ' },
    { input: 'Во-первых', expected: 'Во-первых, ' },
    { input: 'Привет! Конечно', expected: 'Привет! Конечно, ' },
    { input: 'По-моему', expected: 'По-моему, ' }
  ];
  for (const cp of commaPositives) {
    const ev = pressSpaceAfter(cp.input);
    assert.strictEqual(ev.defaultPrevented, true, `Expected comma intervention on "${cp.input}"`);
    assert.strictEqual(ta.value, cp.expected, `Comma mismatch for "${cp.input}": got "${ta.value}"`);
  }

  // False-positive guards (MUST NOT preventDefault / insert comma):
  const commaNegatives = [
    'в доме в котором',
    'уже который',
    'только чтобы',
    'Привет! Но',
    'сделал по-моему',
    'Я конечно'
  ];
  for (const cn of commaNegatives) {
    const ev = pressSpaceAfter(cn);
    assert.strictEqual(ev.defaultPrevented, false, `False-positive comma on "${cn}" -> "${ta.value}"`);
    assert.strictEqual(ta.value, cn, `Text must stay untouched before native space for "${cn}"`);
  }

  // Backspace undo on smart comma restores original slice without learning "но" & suppresses immediate re-trigger:
  const dictCountBeforeCommaUndo = (await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI)).userDictCount;
  const triggerNo = pressSpaceAfter('хотел успеть но');
  assert.strictEqual(triggerNo.defaultPrevented, true);
  assert.strictEqual(ta.value, 'хотел успеть, но ');

  const undoCommaBs = new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
  ta.dispatchEvent(undoCommaBs);
  assert.strictEqual(undoCommaBs.defaultPrevented, true, 'Backspace right after smart comma must undo it');
  assert.strictEqual(ta.value, 'хотел успеть но ', 'Backspace undo must restore "хотел успеть но "');
  await new Promise((r) => setTimeout(r, 30));
  const dictCountAfterCommaUndo = (await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI)).userDictCount;
  assert.strictEqual(dictCountAfterCommaUndo, dictCountBeforeCommaUndo, 'Undoing smart comma must NOT learn into userDict');

  const reSpaceAfterUndo = pressSpaceAfter('хотел успеть но');
  assert.strictEqual(reSpaceAfterUndo.defaultPrevented, false, 'Space after comma undo must not re-trigger');

  // Toggle smartRussianCommas = false disables commas completely:
  await bg2.clientChrome.storage.local.set({ smartRussianCommas: false });
  await new Promise((r) => setTimeout(r, 20));
  const disabledEv = pressSpaceAfter('я хотел пойти а');
  assert.strictEqual(disabledEv.defaultPrevented, false, 'smartRussianCommas=false must disable smart commas');
  assert.strictEqual(ta.value, 'я хотел пойти а');
  console.log('✓ Smart Russian Commas (conjunctions, intro phrases, FP guards, Backspace undo & toggle) verified');

  console.log('\nALL v0.98 CONTEXT ENGINE TESTS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
