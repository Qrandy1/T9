'use strict';

const { installMockPrivateDisplay, visualText } = require('./helpers/mock_private_display');
const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI } = require('./helpers/mock_sender');
const vm = require('vm');
const assert = require('assert');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const sources = {};
for (const f of ['languages.js', 'settings.js', 'engine.js', 'emoji.js', 'background.js', 'content.js']) {
  sources[f] = fs.readFileSync(path.join(ROOT, f), 'utf8');
}

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// In-memory mock IndexedDB supporting structured values (including TypedArrays).
function createMockIndexedDB() {
  const dbs = new Map();
  return {
    _dbs: dbs,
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

function createBgInstance(sharedStorage, sharedIDB, fetchCounter) {
  if (!sharedStorage.privacyDisclosureDecision) Object.assign(sharedStorage, require('./helpers/disclosure').accepted());
  const storageListeners = [];
  const bgMessageListeners = [];
  const makeChrome = (isBg) => ({
    runtime: {
      lastError: null,
      getURL: (r) => r === '' ? EXTENSION_BASE : path.join(ROOT, r),
      onMessage: { addListener: (fn) => { if (isBg) bgMessageListeners.push(fn); } },
      onInstalled: { addListener() {} },
      sendMessage(msg, cb, senderOverride) {
        msg = require('./helpers/disclosure').editorMessage(sharedStorage, msg);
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
  return { clientChrome: makeChrome(false), storageListeners };
}

class MockEvent {
  constructor(type, o = {}) {
    this.isTrusted = o.isTrusted !== false;
    this.type = type; this.bubbles = !!o.bubbles; this.cancelable = !!o.cancelable;
    this.composed = o.composed !== undefined ? !!o.composed : true;
    this.key = o.key || ''; this.code = o.code || '';
    this.ctrlKey = !!o.ctrlKey; this.altKey = !!o.altKey; this.shiftKey = !!o.shiftKey; this.metaKey = !!o.metaKey;
    this.isComposing = !!o.isComposing; this.inputType = o.inputType || ''; this.data = o.data || null;
    this.clipboardData = o.clipboardData || null;
    this.target = o.target || null; this._cp = o.composedPath || null;
    this.defaultPrevented = false; this.propagationStopped = false; this.immediatePropagationStopped = false;
  }
  composedPath() { return this._cp ? [...this._cp] : (this.target ? [this.target] : []); }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this.propagationStopped = true; }
  stopImmediatePropagation() { this.immediatePropagationStopped = true; this.propagationStopped = true; }
}
class MockDataTransfer {
  constructor() { this._data = {}; }
  setData(t, v) { this._data[t] = String(v); }
  getData(t) { return this._data[t] || ''; }
}
class MockNode {
  constructor(nt) { this.nodeType = nt; this.parentNode = null; this.childNodes = []; this._listeners = {}; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get isConnected() { let c = this; while (c.parentNode || c.host) c = c.parentNode || c.host; return c.nodeType === 9; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get previousSibling() { if (!this.parentNode) return null; const i = this.parentNode.childNodes.indexOf(this); return i > 0 ? this.parentNode.childNodes[i - 1] : null; }
  get nextSibling() { if (!this.parentNode) return null; const i = this.parentNode.childNodes.indexOf(this); return i >= 0 && i + 1 < this.parentNode.childNodes.length ? this.parentNode.childNodes[i + 1] : null; }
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
  get nodeValue() { return this.data; }
  set nodeValue(v) { this.data = String(v); }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
  get length() { return this.data.length; }
}
class MockElement extends MockNode {
  constructor(tag, doc) {
    super(1); this.tagName = String(tag).toUpperCase(); this.ownerDocument = doc;
    this.attributes = new Map(); this.style = { cssText: '', setProperty(k, v) { this[k] = v; } };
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
  setAttribute(n, v) { const k = String(n).toLowerCase(), s = String(v); this.attributes.set(k, s); if (k === 'id') this.id = s; if (k === 'class') this._cls = s; if (k === 'type') this._type = s; if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = s; }
  get type() { if (this._type !== undefined) return this._type; if (this.tagName === 'INPUT') return 'text'; if (this.tagName === 'TEXTAREA') return 'textarea'; }
  set type(v) { this._type = String(v); this.attributes.set('type', String(v)); }
  get isContentEditable() { let c = this; while (c && c.nodeType === 1) { const a = c.getAttribute('contenteditable'); if (a === 'false') return false; if (a === '' || a === 'true' || a === 'plaintext-only') return true; c = c.parentElement; } return false; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== undefined && v !== null && String(v) !== '') this.appendChild(new MockText(String(v))); }
  setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; }
  focus() { if (this.ownerDocument) this.ownerDocument.activeElement = this; this.dispatchEvent(new MockEvent('focusin', { bubbles: true })); }
  click() { this.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true })); }
  getBoundingClientRect() { return { ...this._rect }; }
  attachShadow() { const sr = new MockElement('#shadow-root', this.ownerDocument); sr.nodeType = 11; sr.host = this; this.shadowRoot = sr; return sr; }
  matches(sel) { return sel.split(',').some((s) => { s = s.trim(); if (!s) return false; if (s.startsWith('#')) return this.id === s.slice(1); if (s.startsWith('.')) return this.classList.contains(s.slice(1)); return this.tagName === s.toUpperCase(); }); }
  closest(s) { let c = this; while (c && c.nodeType === 1) { if (c.matches(s)) return c; c = c.parentElement; } return null; }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  querySelectorAll(s) { const r = []; const w = (n) => { for (const ch of n.childNodes) if (ch.nodeType === 1) { if (ch.matches(s)) r.push(ch); w(ch); } }; w(this); return r; }
}
class MockRange {
  constructor() { this.startContainer = null; this.startOffset = 0; this.endContainer = null; this.endOffset = 0; }
  get collapsed() { return this.startContainer === this.endContainer && this.startOffset === this.endOffset; }
  setStart(n, o) { this.startContainer = n; this.startOffset = o; }
  setEnd(n, o) { this.endContainer = n; this.endOffset = o; }
  collapse(toS) { if (toS) { this.endContainer = this.startContainer; this.endOffset = this.startOffset; } else { this.startContainer = this.endContainer; this.startOffset = this.endOffset; } }
  cloneRange() { const r = new MockRange(); Object.assign(r, this); return r; }
  deleteContents() {
    if (this.startContainer && this.startContainer === this.endContainer && this.startContainer.nodeType === 3) {
      const t = this.startContainer;
      t.data = t.data.slice(0, this.startOffset) + t.data.slice(this.endOffset);
      this.endOffset = this.startOffset;
    }
  }
  insertNode(node) {
    if (this.startContainer && this.startContainer.nodeType === 3 && node.nodeType === 3) {
      const t = this.startContainer;
      t.data = t.data.slice(0, this.startOffset) + node.data + t.data.slice(this.startOffset);
      this.startOffset += node.data.length;
      this.endOffset = this.startOffset;
    }
  }
  setStartAfter() {}
  toString() { return (this.startContainer === this.endContainer && this.startContainer && this.startContainer.nodeType === 3) ? this.startContainer.data.slice(this.startOffset, this.endOffset) : ''; }
  getBoundingClientRect() { return { left: 100, top: 200, right: 102, bottom: 220, width: 2, height: 20 }; }
}
class MockSelection {
  constructor() { this._r = []; }
  get rangeCount() { return this._r.length; }
  get isCollapsed() { return this._r.length === 0 || this._r[0].collapsed; }
  getRangeAt(i) { return this._r[i]; }
  removeAllRanges() { this._r = []; }
  addRange(r) { this._r = [r]; }
  collapse(n, o) { const r = new MockRange(); r.setStart(n, o); r.collapse(true); this._r = [r]; }
}
class MockDocument extends MockNode {
  constructor() {
    super(9);
    this.documentElement = new MockElement('html', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
    this.activeElement = this.body;
    this._selection = new MockSelection();
    this._execEnabled = true;
  }
  createElement(t) { return new MockElement(t, this); }
  createTextNode(t) { return new MockText(t); }
  createRange() { return new MockRange(); }
  getSelection() { return this._selection; }
  getElementById(id) { return this.documentElement.querySelector('#' + id); }
  execCommand(cmd, _, val) {
    if (!this._execEnabled || cmd !== 'insertText' || !this._selection.rangeCount) return false;
    const rg = this._selection.getRangeAt(0);
    if (rg.startContainer.nodeType === 3 && rg.startContainer === rg.endContainer) {
      const tn = rg.startContainer;
      const b = tn.data.slice(0, rg.startOffset);
      tn.data = b + String(val) + tn.data.slice(rg.endOffset);
      this._selection.collapse(tn, b.length + String(val).length);
      return true;
    }
    return false;
  }
}

async function run() {
  const sharedStorage = { insertSpaceAfterAccept: true, showAutocorrectToast: true, toastDurationMs: 1200 };
  const sharedIDB = createMockIndexedDB();
  const fetch1 = { count: 0, gzCount: 0 };

  // 1. Cold boot #1: hot SymSpell batch works IMMEDIATELY before async chunked SymSpell finishes!
  const bg1 = createBgInstance(sharedStorage, sharedIDB, fetch1);
  const stImmediate = await bg1.clientChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(stImmediate.ok, true);
  assert.strictEqual(stImmediate.loadedFromCache, false);
  assert.strictEqual(stImmediate.symSpellHotReady, true, 'Hot 5k SymSpell batch must be ready immediately at boot');
  assert(stImmediate.starterBigramKeys >= 850, `Expected expanded bigrams >= 850 keys, got ${stImmediate.starterBigramKeys}`);

  const hotTypoRu = await bg1.clientChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'привеи' });
  assert.strictEqual(hotTypoRu.autocorrect, 'привет', 'Hot SymSpell batch must fix common RU typo immediately');
  const hotTypoEn = await bg1.clientChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'thst' });
  assert.strictEqual(hotTypoEn.autocorrect, 'that', 'Hot SymSpell batch must fix common EN typo immediately');

  // Wait for full SymSpell + async IDB snapshot write
  await bg1.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  await new Promise((r) => setTimeout(r, 80));
  assert.strictEqual(fetch1.gzCount, 5, 'First boot should fetch 5 .gz files (ru, en, ngrams, ru_morph, neural_lm)');
  console.log('✓ Hot SymSpell 5k startup batch & expanded bigrams verified');

  // 2. Cold boot #2 (simulating Chrome MV3 Service Worker wake-up): loads from IndexedDB without fetching .gz!
  const fetch2 = { count: 0, gzCount: 0 };
  const bg2 = createBgInstance(sharedStorage, sharedIDB, fetch2);
  const stCached = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  assert.strictEqual(stCached.loadedFromCache, true, 'Second SW boot must restore snapshot from IndexedDB');
  assert.strictEqual(fetch2.gzCount, 0, 'Cached SW wake-up must skip fetching .gz dictionaries');
  assert(stCached.totalWords >= 570000);
  assert(stCached.ruWords >= 450000);
  assert(stCached.enWords >= 120000);
  console.log(`✓ IndexedDB cold-start cache verified (wake loadTimeMs=${stCached.loadTimeMs.toFixed(1)} ms, gzFetches=0)`);

  // 3. Real-word contextual autocorrect + safety checks
  const rw1 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'кок', prevWord: 'привет' });
  assert.strictEqual(rw1.autocorrect, 'как');
  assert.strictEqual(rw1.autocorrectReason, 'context');
  const rw2 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'деда', prevWord: 'как' });
  assert.strictEqual(rw2.autocorrect, 'дела');
  const rw3 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'ate', prevWord: 'how' });
  assert.strictEqual(rw3.autocorrect, 'are');
  const rwSafe1 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'кот', prevWord: 'привет' });
  assert.strictEqual(rwSafe1.autocorrect, null, 'Valid phrase "привет кот" must NOT be falsely altered');
  const rwSafe2 = await bg2.clientChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'дом', prevWord: 'мой' });
  assert.strictEqual(rwSafe2.autocorrect, null, 'Valid phrase "мой дом" must NOT be altered');
  console.log('✓ Real-word contextual autocorrect & false-positive guards passed');

  // 4. Content script E2E: Smart Punctuation, Interactive Toast Undo, Inline Ignore (× and Shift+Del), beforeinput/paste adapters
  const doc = new MockDocument();
  class MockInput extends MockElement { constructor(d) { super('input', d); } }
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (t) => (String(t).toLowerCase() === 'input' ? new MockInput(doc) : origCreate(t));

  const ctObj = {
    console, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, parseFloat, parseInt, isNaN, URL,
    performance: globalThis.performance, setTimeout, clearTimeout, requestAnimationFrame: (f) => f(),
    navigator: { userAgent: 'Chrome/130' },
    window: {
      location: { hostname: 'chat.example.com', href: 'https://chat.example.com/', protocol: 'https:' },
      innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0,
      visualViewport: { width: 1200, height: 760 },
      getSelection: () => doc.getSelection(),
      getComputedStyle: () => ({ font: '15px sans-serif', lineHeight: '22px' }),
      addEventListener() {},
      matchMedia: () => ({ matches: false })
    },
    document: doc,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    Element: MockElement, HTMLElement: MockElement, HTMLInputElement: MockInput, HTMLTextAreaElement: MockInput,
    Event: MockEvent, CustomEvent: MockEvent, KeyboardEvent: MockEvent, InputEvent: MockEvent, ClipboardEvent: MockEvent,
    DataTransfer: MockDataTransfer, Range: MockRange,
    chrome: bg2.clientChrome
  };
  ctObj.globalThis = ctObj;
  installMockPrivateDisplay(ctObj);
  vm.runInContext(
    sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['emoji.js'] + '\n' + sources['content.js'],
    vm.createContext(ctObj)
  );
  const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
  await tick(40);

  const inp = doc.createElement('input');
  inp.type = 'text';
  doc.body.appendChild(inp);
  inp.focus();

  // 4a. Smart Punctuation on <input>
  inp.value = 'прив';
  inp.setSelectionRange(4, 4);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(50);
  inp.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.strictEqual(inp.value, 'привет ', 'Tab with insertSpaceAfterAccept=true appends trailing space');
  const commaEv = new MockEvent('keydown', { key: ',', bubbles: true, cancelable: true });
  inp.dispatchEvent(commaEv);
  assert(commaEv.defaultPrevented, 'Smart Punctuation must intercept comma right after auto-space');
  assert.strictEqual(inp.value, 'привет, ', 'Smart Punctuation must eat space before comma and leave space after');

  // Closing parenthesis eats space without trailing space
  inp.value = '(прив';
  inp.setSelectionRange(5, 5);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(50);
  inp.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.strictEqual(inp.value, '(привет ');
  inp.dispatchEvent(new MockEvent('keydown', { key: ')', bubbles: true, cancelable: true }));
  assert.strictEqual(inp.value, '(привет)');
  console.log('✓ Smart Punctuation (, and )) on <input> passed');

  // 4b. Interactive Toast Undo button click
  inp.value = 'првиет';
  inp.setSelectionRange(6, 6);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(50);
  inp.dispatchEvent(new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
  await tick(40);
  assert.strictEqual(inp.value, 'привет ');
  const host = doc.getElementById('ru-t9-extension-host');
  const toast = host.shadowRoot.querySelector('.t9-toast');
  const undoBtn = host.shadowRoot.querySelector('.t9-toast-undo');
  assert(toast.classList.contains('is-visible') && toast.classList.contains('is-interactive'), 'Toast must become interactive on autocorrect');
  assert.strictEqual(undoBtn.hidden, false);
  undoBtn.click();
  await tick(40);
  assert.strictEqual(inp.value, 'првиет ', 'Clicking Undo button in toast must restore original word');
  assert(sharedStorage.userDict && sharedStorage.userDict['првиет'], 'Toast Undo must learn original word');
  console.log('✓ Interactive Toast Undo click passed');

  // 4c. Inline Ignore (× button click & Shift+Delete)
  inp.value = 'мол';
  inp.setSelectionRange(3, 3);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(50);
  const firstWordBefore = visualText(host.shadowRoot.querySelectorAll('.t9-word')[0]).toLowerCase();
  const firstIgnoreBtn = host.shadowRoot.querySelectorAll('.t9-item-ignore')[0];
  assert(firstIgnoreBtn, 'Suggestion item must render inline ignore × button');
  firstIgnoreBtn.click();
  await tick(40);
  assert(sharedStorage.ignoredWords && sharedStorage.ignoredWords[firstWordBefore], 'Clicking × must persist word to ignoredWords');
  const wordsAfterClick = [...host.shadowRoot.querySelectorAll('.t9-word')].map((e) => visualText(e).toLowerCase());
  assert(!wordsAfterClick.includes(firstWordBefore), 'Ignored word must immediately disappear from popup');

  // Shift+Delete on next active suggestion
  const secondWord = visualText(host.shadowRoot.querySelectorAll('.t9-word')[0]).toLowerCase();
  const shiftDel = new MockEvent('keydown', { key: 'Delete', shiftKey: true, bubbles: true, cancelable: true });
  inp.dispatchEvent(shiftDel);
  await tick(40);
  assert(shiftDel.defaultPrevented && sharedStorage.ignoredWords[secondWord], 'Shift+Delete must add active suggestion to ignoredWords');
  console.log('✓ Inline Ignore (× button & Shift+Delete) passed');

  // 4d. Modern Editor Adapters (beforeinput insertReplacementText & paste fallback when execCommand fails)
  doc._execEnabled = false;
  const ceLexical = doc.createElement('div');
  ceLexical.setAttribute('contenteditable', 'true');
  doc.body.appendChild(ceLexical);
  const tnLex = doc.createTextNode('прив');
  ceLexical.appendChild(tnLex);
  let beforeInputHandled = false;
  ceLexical.addEventListener('beforeinput', (ev) => {
    if (ev.inputType === 'insertReplacementText' && ev.data) {
      beforeInputHandled = true;
      ev.preventDefault();
      tnLex.data = String(ev.data);
      doc.getSelection().collapse(tnLex, tnLex.data.length);
    }
  });
  ceLexical.focus();
  doc.getSelection().collapse(tnLex, 4);
  ceLexical.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(50);
  ceLexical.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert(beforeInputHandled && ceLexical.textContent === 'привет ', 'beforeinput insertReplacementText adapter must update Lexical-like editor cleanly');

  // Smart Punctuation in contenteditable too!
  ceLexical.dispatchEvent(new MockEvent('keydown', { key: '.', bubbles: true, cancelable: true }));
  // Note: beforeInputHandled replaces the single trailing space range; in our mock handler tnLex.data becomes '. ' if full replace,
  // so test paste adapter separately on a Slate-like editor with proper range replacement!
  const ceSlate = doc.createElement('div');
  ceSlate.setAttribute('contenteditable', 'true');
  doc.body.appendChild(ceSlate);
  const tnSl = doc.createTextNode('прив');
  ceSlate.appendChild(tnSl);
  let pasteHandled = false;
  ceSlate.addEventListener('paste', (ev) => {
    const pasted = ev.clipboardData && ev.clipboardData.getData('text/plain');
    if (pasted) {
      pasteHandled = true;
      ev.preventDefault();
      const rg = doc.getSelection().getRangeAt(0);
      tnSl.data = tnSl.data.slice(0, rg.startOffset) + pasted + tnSl.data.slice(rg.endOffset);
      doc.getSelection().collapse(tnSl, rg.startOffset + pasted.length);
    }
  });
  ceSlate.focus();
  doc.getSelection().collapse(tnSl, 4);
  ceSlate.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(50);
  ceSlate.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert(pasteHandled && ceSlate.textContent === 'привет ', 'paste DataTransfer fallback must update Slate-like editor cleanly');
  ceSlate.dispatchEvent(new MockEvent('keydown', { key: ',', bubbles: true, cancelable: true }));
  assert.strictEqual(ceSlate.textContent, 'привет, ', 'Smart Punctuation must also work in contenteditable');
  console.log('✓ Modern editor adapters (beforeinput + paste fallback) & CE Smart Punctuation passed');
  console.log('ALL V0.97 POLISH TESTS PASSED!');
}

run().catch((err) => {
  console.error('V0.97 TEST FAILED:', err);
  process.exit(1);
});
