const { installMockPrivateDisplay } = require('./helpers/mock_private_display');
const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI, asAdminChrome } = require('./helpers/mock_sender');
const vm = require('vm');
const assert = require('assert');
const { execFileSync } = require('child_process');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');

// 1. Files, Manifests, Build & Static Settings Usage Audit
const jsFiles = ['languages.js', 'settings.js', 'engine.js', 'emoji.js', 'background.js', 'content.js', 'popup.js', 'options.js', 'build.js'];
const sources = {};
for (const f of jsFiles) {
  sources[f] = fs.readFileSync(path.join(ROOT, f), 'utf8');
  new vm.Script(sources[f], { filename: f });
}

const fxManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const crManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.chrome.json'), 'utf8'));
assert.deepStrictEqual(fxManifest.background.scripts, ['languages.js', 'settings.js', 'engine.js', 'background.js']);
assert.deepStrictEqual(fxManifest.content_scripts[0].js, ['languages.js', 'settings.js', 'emoji.js', 'content.js']);
assert.strictEqual(crManifest.background.service_worker, 'background.js');
assert.deepStrictEqual(crManifest.content_scripts[0].js, ['languages.js', 'settings.js', 'emoji.js', 'content.js']);

const optionsHtml = fs.readFileSync(path.join(ROOT, 'options.html'), 'utf8');
const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
assert(popupHtml.includes('languages.js') && popupHtml.includes('settings.js'));
assert(optionsHtml.includes('languages.js') && optionsHtml.includes('settings.js') && optionsHtml.includes('content.js'));

// Verify every document.getElementById('...') in options.js exists in options.html
const optJsIds = [...sources['options.js'].matchAll(/document\.getElementById\('([^']+)'\)/g)].map((m) => m[1]);
for (const id of optJsIds) {
  assert(optionsHtml.includes(`id="${id}"`), `options.html missing #${id} referenced in options.js`);
}

// Test build.js includes settings.js
execFileSync(process.execPath, [path.join(ROOT, 'build.js'), 'all'], { stdio: 'pipe' });
assert(fs.existsSync(path.join(ROOT, 'dist', 'chrome', 'settings.js')));
assert(fs.existsSync(path.join(ROOT, 'dist', 'firefox', 'settings.js')));
fs.rmSync(path.join(ROOT, 'dist'), { recursive: true, force: true });

// Evaluate settings.js & languages.js in clean context to extract SETTING_KEYS & test migrations
const schemaCtx = vm.createContext({ URL, Date, Math, Array, Object, Set, Map, RegExp, Number, String, Boolean });
schemaCtx.globalThis = schemaCtx;
vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'], schemaCtx);
const S = schemaCtx.T9_SETTINGS;
const SETTING_KEYS = [...S.SETTING_KEYS];

// Strip fallback DEFAULT_SETTINGS definitions in content.js/background.js before auditing real usage
// esbuild syntax compaction can merge preceding const declarations.
// Match only the exact DEFAULT_SETTINGS conditional initializer, not
// adjacent declarations or actual runtime uses.
const fallbackDefinition = /(?:\bconst\s+|,)\s*DEFAULT_SETTINGS\s*=\s*SETTINGS_MOD\s*\?\s*SETTINGS_MOD\.DEFAULT_SETTINGS\s*:\s*\{[^;]*?\}\s*;/g;
const fallbackMatches = [...sources['content.js'].matchAll(fallbackDefinition)];
assert.equal(fallbackMatches.length, 1, 'Exactly one DEFAULT_SETTINGS fallback must be identified');
const ctRuntimeOnly = sources['content.js'].replace(fallbackDefinition, '');
assert.notEqual(ctRuntimeOnly.length, sources['content.js'].length, 'DEFAULT_SETTINGS fallback must be excluded from usage checks');
const bgRuntimeOnly = sources['background.js'] + '\n' + sources['engine.js'];
const unusedInRuntime = [];
const unusedInOptions = [];
for (const key of SETTING_KEYS) {
  const re = new RegExp(`\\b${key}\\b`);
  const inCt = re.test(ctRuntimeOnly);
  const inBg = re.test(bgRuntimeOnly);
  if (!inCt && !inBg) unusedInRuntime.push(key);
  if (!re.test(sources['options.js'])) unusedInOptions.push(key);
}
assert.deepStrictEqual(unusedInRuntime, [], 'Dead settings not used in content.js/background.js: ' + unusedInRuntime.join(', '));
assert.deepStrictEqual(unusedInOptions, [], 'Settings missing in options.js: ' + unusedInOptions.join(', '));
console.log(`✓ Static audit passed: all ${SETTING_KEYS.length} DEFAULT_SETTINGS keys are wired in runtime & options.js, all ${optJsIds.length} HTML IDs verified`);

// 2. Unit tests for mergeSettings migrations, clamping, presets, wildcards
assert.strictEqual(S.mergeSettings({ smartRussianCommas: false }).punctuationMode, 'off');
assert.strictEqual(S.mergeSettings({ smartRussianCommas: true }).punctuationMode, 'extended');
assert.strictEqual(S.mergeSettings({ punctuationMode: 'off' }).smartRussianCommas, false);
for (const punctuationMode of ['careful', 'smart', 'extended']) {
  assert.strictEqual(S.mergeSettings({ punctuationMode }).punctuationMode, punctuationMode);
}
assert.strictEqual(S.mergeSettings({}).ghostDisplay, 'auto');
assert.strictEqual(S.mergeSettings({ghostDisplay: 'unknown'}).ghostDisplay, 'auto');
for (const ghostDisplay of ['inline', 'long']) {
  assert.strictEqual(S.mergeSettings({ghostDisplay}).ghostDisplay, ghostDisplay);
}
const migrated = S.mergeSettings({
  autoYo: false,
  acceptWithTab: true,
  acceptWithEnter: true,
  acceptWithDigits: false,
  layoutHotkey: false,
  maxSuggestions: 99,
  popupDelayMs: -50,
  popupRadius: 50,
  popupOpacity: 10,
  toastDurationMs: 9999,
  accentColor: 'invalid'
});
assert.strictEqual(migrated.yoMode, 'smart');
assert.strictEqual(migrated.acceptKey, 'both');
assert.strictEqual(migrated.digitSelectionMode, 'off');
assert.strictEqual(migrated.layoutHotkey, '');
assert.strictEqual(migrated.maxSuggestions, 8);
assert.strictEqual(migrated.popupDelayMs, 0);
assert.strictEqual(migrated.popupRadius, 16);
assert.strictEqual(migrated.popupOpacity, 50);
assert.strictEqual(migrated.toastDurationMs, 3000);
assert.strictEqual(migrated.accentColor, '#2563eb');
assert(S.matchSitePattern('chat.example.com', '*.example.com'));
assert(S.matchSitePattern('example.com', '*.example.com'));
assert(!S.matchSitePattern('badexample.com', '*.example.com'));
console.log('✓ settings.js mergeSettings migration, clamping & wildcard checks passed');

// Shared browser mock harness
let storageData = require('./helpers/disclosure').accepted();
let storageListeners = [];
let bgMessageListeners = [];
let capturedConsole = [];
const mockConsole = {
  log: (...a) => capturedConsole.push(['log', ...a]),
  info: (...a) => capturedConsole.push(['info', ...a]),
  warn: (...a) => capturedConsole.push(['warn', ...a]),
  error: (...a) => capturedConsole.push(['error', ...a])
};

function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

function makeChrome(isBg) {
  return {
    runtime: {
      lastError: null,
      getURL: (rel) => rel === '' ? EXTENSION_BASE : path.join(ROOT, rel),
      onMessage: { addListener: (fn) => { if (isBg) bgMessageListeners.push(fn); } },
      onInstalled: { addListener() {} },
      openOptionsPage() {},
      sendMessage(msg, cb, senderOverride) {
        msg = require('./helpers/disclosure').editorMessage(storageData, msg);
        return new Promise((resolve) => {
          let settled = false;
          const finish = (resp) => {
            if (settled) return;
            settled = true;
            const out = resp === undefined ? undefined : JSON.parse(JSON.stringify(resp));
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
            const oldValue = clone(storageData[k]);
            const newValue = clone(items[k]);
            storageData[k] = newValue;
            changes[k] = { oldValue, newValue };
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
        getBytesInUse(keys, cb) {
          cb(Buffer.byteLength(JSON.stringify(storageData), 'utf8'));
        }
      },
      onChanged: { addListener: (fn) => storageListeners.push(fn) }
    },
    tabs: {
      query(q, cb) {
        const tabs = [{ id: 1, url: 'https://chat.example.com/room', active: true }];
        if (typeof cb === 'function') cb(tabs);
        return Promise.resolve(tabs);
      }
    }
  };
}

class MockEvent {
  constructor(type, opts = {}) {
    this.isTrusted = opts.isTrusted !== false;
    this.type = type;
    this.bubbles = !!opts.bubbles;
    this.cancelable = !!opts.cancelable;
    this.composed = opts.composed !== undefined ? !!opts.composed : true;
    this.key = opts.key || '';
    this.code = opts.code || '';
    this.ctrlKey = !!opts.ctrlKey;
    this.altKey = !!opts.altKey;
    this.shiftKey = !!opts.shiftKey;
    this.metaKey = !!opts.metaKey;
    this.isComposing = !!opts.isComposing;
    this.inputType = opts.inputType || '';
    this.data = opts.data || null;
    this.target = opts.target || null;
    this._composedPath = opts.composedPath || null;
    this.defaultPrevented = false;
    this.propagationStopped = false;
    this.immediatePropagationStopped = false;
  }
  composedPath() { return this._composedPath ? [...this._composedPath] : (this.target ? [this.target] : []); }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this.propagationStopped = true; }
  stopImmediatePropagation() { this.immediatePropagationStopped = true; this.propagationStopped = true; }
}

class MockNode {
  constructor(nodeType) { this.nodeType = nodeType; this.parentNode = null; this.childNodes = []; this._listeners = {}; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get isConnected() { let cur = this; while (cur.parentNode || cur.host) cur = cur.parentNode || cur.host; return cur.nodeType === 9; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get previousSibling() { if (!this.parentNode) return null; const i = this.parentNode.childNodes.indexOf(this); return i > 0 ? this.parentNode.childNodes[i - 1] : null; }
  get nextSibling() { if (!this.parentNode) return null; const i = this.parentNode.childNodes.indexOf(this); return i >= 0 && i + 1 < this.parentNode.childNodes.length ? this.parentNode.childNodes[i + 1] : null; }
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.childNodes.push(c); return c; }
  removeChild(c) { const i = this.childNodes.indexOf(c); if (i !== -1) { this.childNodes.splice(i, 1); c.parentNode = null; } return c; }
  contains(node) { let cur = node; while (cur) { if (cur === this) return true; cur = cur.parentNode || cur.host || null; } return false; }
  getRootNode() { let cur = this; while (cur.parentNode) cur = cur.parentNode; return cur; }
  addEventListener(t, fn) { if (!this._listeners[t]) this._listeners[t] = []; this._listeners[t].push(fn); }
  removeEventListener(t, fn) { if (this._listeners[t]) this._listeners[t] = this._listeners[t].filter((f) => f !== fn); }
  dispatchEvent(ev) {
    const chain = []; let cur = this;
    while (cur) { chain.push(cur); cur = cur.parentNode || (ev.composed ? cur.host : null) || null; }
    if (!ev._composedPath) ev._composedPath = chain;
    if (!ev.target) ev.target = this;
    for (let i = chain.length - 1; i >= 0; i--) {
      for (const fn of [...(chain[i]._listeners[ev.type] || [])]) {
        fn.call(chain[i], ev);
        if (ev.immediatePropagationStopped) return !ev.defaultPrevented;
      }
      if (ev.propagationStopped) return !ev.defaultPrevented;
    }
    return !ev.defaultPrevented;
  }
}

class MockText extends MockNode {
  constructor(data = '') { super(3); this.data = String(data); }
  get nodeValue() { return this.data; }
  set nodeValue(v) { this.data = String(v); }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
  get length() { return this.data.length; }
}

class MockElement extends MockNode {
  constructor(tagName, ownerDoc) {
    super(1);
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDoc;
    this.attributes = new Map();
    this.style = { cssText: '', _props: {}, setProperty(k, v) { this._props[k] = v; this[k] = v; }, getPropertyValue(k) { return this._props[k] || ''; } };
    this.dataset = {};
    this._className = '';
    this.classList = {
      add: (...cls) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); cls.forEach((c) => s.add(c)); this.className = [...s].join(' '); },
      remove: (...cls) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); cls.forEach((c) => s.delete(c)); this.className = [...s].join(' '); },
      toggle: (c, f) => { const next = f !== undefined ? !!f : !this.classList.contains(c); if (next) this.classList.add(c); else this.classList.remove(c); return next; },
      contains: (c) => this.className.split(/\s+/).filter(Boolean).includes(c)
    };
    this.id = '';
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.value = '';
    this.files = [];
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.shadowRoot = null;
    this._rect = { left: 40, top: 80, right: 340, bottom: 108, width: 300, height: 28 };
  }
  get className() { return this._className; }
  set className(v) { this._className = String(v || ''); }
  getAttribute(name) {
    const k = String(name).toLowerCase();
    if (k === 'id' && this.id) return this.id;
    if (k === 'class' && this._className) return this._className;
    if (k === 'type' && this._type !== undefined) return this._type;
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  setAttribute(name, val) {
    const k = String(name).toLowerCase();
    const s = String(val);
    this.attributes.set(k, s);
    if (k === 'id') this.id = s;
    if (k === 'class') this._className = s;
    if (k === 'type') this._type = s;
    if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())] = s;
  }
  removeAttribute(name) { const k = String(name).toLowerCase(); this.attributes.delete(k); if (k === 'type') delete this._type; }
  hasAttribute(name) { return this.getAttribute(name) !== null; }
  get type() { if (this._type !== undefined) return this._type; if (this.tagName === 'INPUT') return 'text'; if (this.tagName === 'TEXTAREA') return 'textarea'; return undefined; }
  set type(v) { this._type = String(v); this.attributes.set('type', String(v)); }
  get isContentEditable() {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      const ce = cur.getAttribute('contenteditable');
      if (ce === 'false') return false;
      if (ce === '' || ce === 'true' || ce === 'plaintext-only') return true;
      cur = cur.parentElement;
    }
    return false;
  }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== undefined && v !== null && String(v) !== '') this.appendChild(new MockText(String(v))); }
  get innerText() { return this.textContent; }
  set innerText(v) { this.textContent = v; }
  get innerHTML() { return this.textContent; }
  set innerHTML(v) { this.textContent = v; }
  setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; }
  focus() { if (this.ownerDocument) this.ownerDocument.activeElement = this; this.dispatchEvent(new MockEvent('focusin', { bubbles: true })); }
  click() { this.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true })); if (this.ownerDocument && this.ownerDocument._onAnchorClick && this.tagName === 'A') this.ownerDocument._onAnchorClick(this); }
  getBoundingClientRect() { return { ...this._rect }; }
  attachShadow() { const sr = new MockShadowRoot(this, this.ownerDocument); this.shadowRoot = sr; return sr; }
  _matchesSingle(sel) {
    sel = sel.trim();
    if (!sel) return false;
    const attrMatches = [...sel.matchAll(/\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g)];
    if (attrMatches.length > 0) {
      const prefix = sel.slice(0, sel.indexOf('['));
      if (prefix && !this._matchesSingle(prefix)) return false;
      return attrMatches.every((m) => {
        const key = m[1];
        const camel = key.startsWith('data-') ? key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()) : '';
        const actual = camel && (camel in this.dataset) ? this.dataset[camel] : this.getAttribute(key);
        return m[2] !== undefined ? actual === m[2] : actual !== null;
      });
    }
    if (sel.startsWith('#')) return this.id === sel.slice(1);
    if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
    const dotParts = sel.split('.');
    if (dotParts.length > 1) {
      if (dotParts[0] && this.tagName !== dotParts[0].toUpperCase()) return false;
      return dotParts.slice(1).every((c) => this.classList.contains(c));
    }
    return this.tagName === sel.toUpperCase();
  }
  matches(selector) { return selector.split(',').some((p) => this._matchesSingle(p)); }
  closest(selector) { let cur = this; while (cur && cur.nodeType === 1) { if (cur.matches(selector)) return cur; cur = cur.parentElement; } return null; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const res = [];
    const walk = (node) => { for (const ch of node.childNodes) { if (ch.nodeType === 1) { if (ch.matches(selector)) res.push(ch); walk(ch); } } };
    walk(this);
    return res;
  }
  scrollIntoView() {}
}

class MockShadowRoot extends MockElement {
  constructor(host, ownerDoc) { super('#shadow-root', ownerDoc); this.nodeType = 11; this.host = host; }
  getSelection() { return (this.ownerDocument && this.ownerDocument._selection) || null; }
}

class MockRange {
  constructor() { this.startContainer = null; this.startOffset = 0; this.endContainer = null; this.endOffset = 0; }
  get collapsed() { return this.startContainer === this.endContainer && this.startOffset === this.endOffset; }
  setStart(n, o) { this.startContainer = n; this.startOffset = o; }
  setEnd(n, o) { this.endContainer = n; this.endOffset = o; }
  collapse(toStart) { if (toStart) { this.endContainer = this.startContainer; this.endOffset = this.startOffset; } else { this.startContainer = this.endContainer; this.startOffset = this.endOffset; } }
  cloneRange() { const r = new MockRange(); Object.assign(r, this); return r; }
  selectNodeContents(n) { this.startContainer = n; this.startOffset = 0; this.endContainer = n; this.endOffset = n.nodeType === 3 ? n.data.length : n.childNodes.length; }
  toString() { return (this.startContainer === this.endContainer && this.startContainer && this.startContainer.nodeType === 3) ? this.startContainer.data.slice(this.startOffset, this.endOffset) : ''; }
  getBoundingClientRect() { return { left: 100, top: 200, right: 102, bottom: 220, width: 2, height: 20 }; }
}

class MockSelection {
  constructor() { this._ranges = []; }
  get rangeCount() { return this._ranges.length; }
  get isCollapsed() { return this._ranges.length === 0 || this._ranges[0].collapsed; }
  getRangeAt(i) { return this._ranges[i]; }
  removeAllRanges() { this._ranges = []; }
  addRange(r) { this._ranges.push(r); }
  collapse(node, offset) { const r = new MockRange(); r.setStart(node, offset); r.collapse(true); this._ranges = [r]; }
}

class MockDocument extends MockNode {
  constructor() {
    super(9);
    this.documentElement = new MockElement('html', this);
    this.head = new MockElement('head', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
    this.activeElement = this.body;
    this._selection = new MockSelection();
  }
  createElement(t) { return new MockElement(t, this); }
  createTextNode(t) { return new MockText(t); }
  createRange() { return new MockRange(); }
  getSelection() { return this._selection; }
  getElementById(id) { return this.documentElement.querySelector('#' + id); }
  querySelector(s) { return this.documentElement.querySelector(s); }
  querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }
  execCommand(cmd, _, val) {
    if (cmd !== 'insertText' || !this._selection.rangeCount) return false;
    const range = this._selection.getRangeAt(0);
    if (range.startContainer.nodeType === 3 && range.startContainer === range.endContainer) {
      const tn = range.startContainer;
      const before = tn.data.slice(0, range.startOffset);
      tn.data = before + String(val) + tn.data.slice(range.endOffset);
      this._selection.collapse(tn, before.length + String(val).length);
      return true;
    }
    return false;
  }
}

async function runTests() {
  // Boot Chrome-style SW with lazy importScripts('languages.js') and importScripts('settings.js')
  const bgObj = {
    crypto,
    console: mockConsole, setTimeout, clearTimeout, performance: globalThis.performance, URL,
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
      for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), bgCtx, { filename: f });
    }
  };
  bgObj.globalThis = bgObj;
  bgObj.self = bgObj;
  const bgCtx = vm.createContext(bgObj);
  vm.runInContext(sources['background.js'], bgCtx, { filename: 'background.js' });

  const bgChrome = makeChrome(false);
  const stats = await bgChrome.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert(stats.ok && stats.totalWords >= 570000);
  assert.strictEqual(capturedConsole.length, 0, 'DEBUG defaults to false (zero console output)');
  console.log(`✓ Background SW booted cleanly with ${stats.totalWords} words and zero console noise`);

  // 3. Build full 7-tab options DOM & test presets, live preview, bulk import, ignoredWords, selective export/import, sandbox
  const optDoc = new MockDocument();
  class MockInput extends MockElement { constructor(d) { super('input', d); } }
  class MockTextArea extends MockElement { constructor(d) { super('textarea', d); } }
  const origOptCreate = optDoc.createElement.bind(optDoc);
  optDoc.createElement = (t) => {
    const low = String(t).toLowerCase();
    if (low === 'input') return new MockInput(optDoc);
    if (low === 'textarea') return new MockTextArea(optDoc);
    return origOptCreate(t);
  };
  const mk = (tag, id, attrs = {}) => {
    const el = optDoc.createElement(tag);
    if (id) el.id = id;
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') el.className = v;
      else if (k === 'type') el.type = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v);
    }
    return el;
  };

  for (const t of ['typing', 'suggestions', 'languages', 'appearance', 'dictionaries', 'privacy', 'data']) {
    optDoc.body.appendChild(mk('button', null, { className: t === 'typing' ? 'tab-btn is-active' : 'tab-btn', 'data-tab': t }));
    const p = mk('section', `panel-${t}`, { className: 'tab-panel' });
    if (t !== 'typing') p.hidden = true;
    optDoc.body.appendChild(p);
  }
  for (const pName of ['iphone', 'quiet', 'maximum']) {
    optDoc.body.appendChild(mk('button', null, { className: 'preset-btn', 'data-preset': pName }));
  }
  for (const hex of ['#2563eb', '#059669', '#7c3aed', '#e11d48', '#d97706']) {
    optDoc.body.appendChild(mk('button', null, { className: 'color-swatch', 'data-color': hex }));
  }
  for (const th of ['auto', 'light', 'dark']) {
    const r = mk('input', null, { type: 'radio', name: 'theme', value: th });
    r.value = th;
    optDoc.body.appendChild(r);
  }

  // Sandbox in options.html
  const sandboxWrap = mk('div', null, { 'data-t9-sandbox': 'true' });
  const sandboxInput = mk('input', 'sandbox-test-input', { type: 'text' });
  sandboxWrap.appendChild(sandboxInput);
  optDoc.body.appendChild(sandboxWrap);

  // Create every element ID referenced by options.js
  for (const id of optJsIds) {
    if (optDoc.getElementById(id)) continue;
    let tag = 'div';
    let attrs = {};
    if (id.startsWith('opt-')) {
      if (['opt-aggressiveness', 'opt-yo-mode', 'opt-accept-key', 'opt-digit-mode', 'opt-priority-language', 'opt-layout-direction', 'opt-popup-layout', 'opt-popup-placement', 'opt-popup-density', 'opt-snippet-trigger', 'opt-site-mode'].includes(id)) {
        tag = 'select';
      } else if (['opt-min-prefix', 'opt-min-autocorrect', 'opt-max-suggestions', 'opt-popup-delay', 'opt-popup-font-size', 'opt-popup-radius', 'opt-popup-opacity', 'opt-toast-duration', 'opt-learn-threshold'].includes(id)) {
        tag = 'input'; attrs = { type: 'range' };
      } else if (id === 'opt-accent-color') {
        tag = 'input'; attrs = { type: 'color' };
      } else {
        tag = 'input'; attrs = { type: 'checkbox' };
      }
    } else if (id.startsWith('exp-')) {
      tag = 'input'; attrs = { type: 'checkbox', checked: true };
    } else if (id.startsWith('btn-')) {
      tag = 'button';
    } else if (id === 'input-bulk-words' || id === 'input-snippet-expansion') {
      tag = 'textarea'; attrs = { 'data-t9-ignore': 'true' };
    } else if (id === 'input-snippet-case-sensitive' || id === 'filter-undone-only') {
      tag = 'input'; attrs = { type: 'checkbox' };
    } else if (id === 'input-import-json') {
      tag = 'input'; attrs = { type: 'file' };
    } else if (id.startsWith('input-')) {
      tag = 'input'; attrs = { type: 'text', 'data-t9-ignore': 'true' };
    } else if (id.endsWith('-form')) {
      tag = 'form';
    } else if (id === 'snippets-table-body' || id === 'autocorrect-log-body') {
      tag = 'tbody';
    } else if (id.endsWith('-list')) {
      tag = 'ul';
    }
    optDoc.body.appendChild(mk(tag, id, attrs));
  }

  let exportedBlobStr = '';
  let copiedClipboardStr = '';
  class MockBlob { constructor(parts) { exportedBlobStr = parts.join(''); } }
  class MockURL extends URL {}
  MockURL.createObjectURL = () => 'blob:mock/1';
  MockURL.revokeObjectURL = () => {};

  const optCtx = vm.createContext({
    console: mockConsole, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, Number, String, Boolean, parseFloat, parseInt, isNaN,
    URL: MockURL, Blob: MockBlob, performance: globalThis.performance,
    setTimeout, clearTimeout, requestAnimationFrame: (f) => f(),
    navigator: { userAgent: 'Mozilla/5.0', clipboard: { writeText: (txt) => { copiedClipboardStr = String(txt); return Promise.resolve(); } } },
    window: { location: { href: 'moz-extension://uuid/options.html', protocol: 'moz-extension:', hostname: 'uuid' }, innerWidth: 1200, innerHeight: 800, scrollX: 0, scrollY: 0, getSelection: () => optDoc.getSelection(), getComputedStyle: () => ({ font: '14px sans-serif', lineHeight: '20px' }), addEventListener() {}, matchMedia: () => ({ matches: false }) },
    document: optDoc,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    Element: MockElement, HTMLElement: MockElement, HTMLInputElement: MockInput, HTMLTextAreaElement: MockTextArea,
    Event: MockEvent, CustomEvent: MockEvent, KeyboardEvent: MockEvent, Range: MockRange,
    chrome: asAdminChrome(makeChrome(false))
  });
  optCtx.globalThis = optCtx;
  installMockPrivateDisplay(optCtx);
  vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['options.js'] + '\n' + sources['emoji.js'] + '\n' + sources['content.js'], optCtx);
  await new Promise((r) => setTimeout(r, 80));

  // Verify 7-tab switching + presets + Live Preview
  optDoc.querySelector('[data-tab="appearance"]').click();
  assert(!optDoc.getElementById('panel-appearance').hidden && optDoc.getElementById('panel-typing').hidden);
  optDoc.querySelector('[data-preset="iphone"]').click();
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(storageData.popupLayout, 'horizontal');
  assert.strictEqual(storageData.insertSpaceAfterAccept, true);
  assert.strictEqual(storageData.maxSuggestions, 3);
  const previewPopup = optDoc.getElementById('preview-popup');
  assert.strictEqual(previewPopup.getAttribute('data-layout'), 'horizontal');
  assert.strictEqual(optDoc.getElementById('preview-list').childNodes.length, 3);

  // Tweak Tab 4 controls directly & verify Live Preview updates
  const fontRange = optDoc.getElementById('opt-popup-font-size');
  fontRange.value = '17';
  fontRange.dispatchEvent(new MockEvent('input', { bubbles: true }));
  assert.strictEqual(previewPopup.style.getPropertyValue('--t9-font-size'), '17px');
  const blurCb = optDoc.getElementById('opt-popup-blur');
  blurCb.checked = false;
  blurCb.dispatchEvent(new MockEvent('change', { bubbles: true }));
  assert.strictEqual(previewPopup.style.getPropertyValue('--t9-backdrop'), 'none');
  optDoc.querySelector('.color-swatch[data-color="#e11d48"]').click();
  assert.strictEqual(storageData.accentColor, '#e11d48');

  // Verify live sandbox input works on options.html while [data-t9-ignore="true"] input stays silent
  sandboxInput.focus();
  sandboxInput.value = 'прив';
  sandboxInput.setSelectionRange(4, 4);
  sandboxInput.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  const optHost = optDoc.getElementById('ru-t9-extension-host');
  assert(optHost && optHost.shadowRoot.querySelector('.t9-popup').classList.contains('is-open'), 'Sandbox on options.html must activate real T9 popup');
  assert.strictEqual(optHost.shadowRoot.querySelector('.t9-popup').getAttribute('data-layout'), 'horizontal');
  assert.strictEqual(optHost.shadowRoot.querySelector('.t9-popup').style.getPropertyValue('--t9-font-size'), '17px');

  const searchInput = optDoc.getElementById('input-search-dict');
  searchInput.focus();
  searchInput.value = 'прив';
  searchInput.setSelectionRange(4, 4);
  searchInput.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 50));
  assert(!optHost.shadowRoot.querySelector('.t9-popup').classList.contains('is-open'), '[data-t9-ignore] management inputs must not show T9 popup');

  const display = optDoc.getElementById('opt-ghost-display');
  display.value = 'long';
  display.dispatchEvent(new MockEvent('change', {bubbles: true}));
  assert.strictEqual(storageData.ghostDisplay, 'long');

  // Test Hotkey Recorder in Tab 2
  optDoc.getElementById('btn-record-layout-hotkey').click();
  optDoc.dispatchEvent(new MockEvent('keydown', { key: 'l', code: 'KeyL', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  assert.strictEqual(storageData.layoutHotkey, 'Ctrl+Shift+L');

  // Test Tab 5: Bulk Dictionary Import, Ignored Words, Case-Sensitive Snippet, Clear Stats
  optDoc.getElementById('input-bulk-words').value = 'квант, гипертекст, криптография';
  optDoc.getElementById('btn-bulk-import-words').click();
  await new Promise((r) => setTimeout(r, 40));
  assert(storageData.userDict['гипертекст'] && storageData.userDict['криптография'], 'Bulk import must persist words');

  optDoc.getElementById('input-add-ignored').value = 'превед';
  optDoc.getElementById('add-ignored-form').dispatchEvent(new MockEvent('submit', { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 40));
  assert(storageData.ignoredWords['превед'], 'Ignored word must persist');

  // Add case-sensitive snippet "ID" -> "REQ-42"
  optDoc.getElementById('input-snippet-trigger').value = 'ID';
  optDoc.getElementById('input-snippet-expansion').value = 'REQ-42';
  optDoc.getElementById('input-snippet-case-sensitive').checked = true;
  optDoc.getElementById('snippet-form').dispatchEvent(new MockEvent('submit', { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(storageData.userSnippets['ID'].caseSensitive, true);

  const waitPolicy = async predicate => {
    const end = Date.now()+1500;
    while (!predicate() && Date.now()<end) await new Promise(resolve=>setTimeout(resolve,20));
    assert(predicate(), 'word-storage UI confirmation timed out');
  };
  // C1 storage preference is a verified independent control, not a preset.
  await waitPolicy(() => optDoc.getElementById('word-storage-status').textContent.includes('Подтверждено'));
  const storageToggle = optDoc.getElementById('opt-store-original-words');
  assert.strictEqual(storageToggle.checked,true);
  storageToggle.checked=false;
  storageToggle.dispatchEvent(new MockEvent('change',{bubbles:true}));
  await waitPolicy(() => storageData.storeOriginalWords===false && !storageToggle.disabled);
  assert.strictEqual(storageToggle.checked,false);
  assert(optDoc.getElementById('word-storage-status').textContent.includes('отключены'));
  assert.strictEqual((await bgChrome.runtime.sendMessage({type:'T9_WORD_STORAGE_POLICY'},undefined,ADMIN_UI)).storeOriginalWords,false);
  // Existing backup tests execute with opt-out active to prove it is not exported.
  // Test Tab 7: Selective JSON Export (only Snippets + Sites), then Import & Reset
  optDoc.getElementById('exp-settings').checked = false;
  optDoc.getElementById('exp-dicts').checked = false;
  optDoc.getElementById('exp-snippets').checked = true;
  optDoc.getElementById('exp-sites').checked = true;
  optDoc.getElementById('btn-export-json').click();
  assert.strictEqual(exportedBlobStr,'','First sensitive export click must not download');
  assert.match(optDoc.getElementById('backup-feedback').textContent,/Нажмите ещё раз/);
  optDoc.getElementById('btn-export-json').click();
  await new Promise((r) => setTimeout(r, 30));
  const selBackup = JSON.parse(exportedBlobStr);
  assert(!('settings' in selBackup.data) && !('userDict' in selBackup.data), 'Unchecked sections must be excluded from selective JSON export');
  assert('userSnippets' in selBackup.data && 'disabledSites' in selBackup.data, 'Checked sections must be present in selective JSON export');
  assert(!('storeOriginalWords' in selBackup.data), 'Privacy preference is deliberately excluded from backup');
  assert.strictEqual(storageData.storeOriginalWords,false);
  storageToggle.checked=true;
  storageToggle.dispatchEvent(new MockEvent('change',{bubbles:true}));
  assert.equal(storageData.storeOriginalWords,false);
  assert((await bgChrome.runtime.sendMessage(require('./helpers/disclosure').choose('personal',storageData.privacyDisclosureCommit),undefined,ADMIN_UI)).ok);
  await waitPolicy(()=>storageData.storeOriginalWords===true && !storageToggle.disabled);
  assert.strictEqual(storageToggle.checked,true);

  // Reset only settings -> preserves userDict & userSnippets!
  optDoc.getElementById('btn-reset-settings').click();
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(storageData.popupLayout, 'ghost');
  assert.strictEqual(storageData.ghostDisplay, 'auto');
  assert(storageData.userDict['гипертекст'], 'Reset settings only must preserve userDict');
  assert(storageData.userSnippets['ID'], 'Reset settings only must preserve userSnippets');

  console.log('✓ 7-tab options UI, presets, live preview, sandbox, bulk import, ignoredWords & selective export passed');

  // 4. Web Page Runtime Tests in content.js for EVERY behavior setting!
  const pageDoc = new MockDocument();
  class PageInput extends MockElement { constructor(d) { super('input', d); } }
  const origPageCreate = pageDoc.createElement.bind(pageDoc);
  pageDoc.createElement = (t) => String(t).toLowerCase() === 'input' ? new PageInput(pageDoc) : origPageCreate(t);

  const pageCtx = vm.createContext({
    console: mockConsole, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, parseFloat, parseInt, isNaN,
    URL, performance: globalThis.performance, setTimeout, clearTimeout, requestAnimationFrame: (f) => f(),
    navigator: { userAgent: 'Chrome/130' },
    window: { location: { hostname: 'chat.example.com', href: 'https://chat.example.com/room', protocol: 'https:' }, innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0, getSelection: () => pageDoc.getSelection(), getComputedStyle: () => ({ font: '15px sans-serif', lineHeight: '22px' }), addEventListener() {}, matchMedia: () => ({ matches: false }) },
    document: pageDoc,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    Element: MockElement, HTMLElement: MockElement, HTMLInputElement: PageInput, HTMLTextAreaElement: MockElement,
    Event: MockEvent, CustomEvent: MockEvent, KeyboardEvent: MockEvent, Range: MockRange,
    chrome: makeChrome(false)
  });
  pageCtx.globalThis = pageCtx;
  installMockPrivateDisplay(pageCtx);
  vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['emoji.js'] + '\n' + sources['content.js'], pageCtx);
  await new Promise((r) => setTimeout(r, 40));

  const field = pageDoc.createElement('input');
  field.type = 'text';
  pageDoc.body.appendChild(field);
  field.focus();
  const getPopup = () => { const h = pageDoc.getElementById('ru-t9-extension-host'); return h && h.shadowRoot ? h.shadowRoot.querySelector('.t9-popup') : null; };
  const tick = (ms = 45) => new Promise((r) => setTimeout(r, ms));
  const waitPopup = async (wantOpen = true) => {
    for (let i = 0; i < 16; i++) {
      await tick(20);
      const p = getPopup();
      if (wantOpen && p && p.classList.contains('is-open')) return true;
      if (!wantOpen && (!p || !p.classList.contains('is-open'))) return true;
    }
    return false;
  };
  const clientStorage = makeChrome(false).storage.local;

  // Test ignoredWord ('превед') never shows suggestions or autocorrects
  field.value = 'превед';
  field.setSelectionRange(6, 6);
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(60);
  assert(!getPopup() || !getPopup().classList.contains('is-open'), 'Ignored word must not trigger popup');

  // Test ignoreUppercase: 'ПРЕВЕД' must NOT autocorrect on Space
  field.value = 'ПРИВЕИ';
  field.setSelectionRange(6, 6);
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(60);
  const capsSpace = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  field.dispatchEvent(capsSpace);
  assert(!capsSpace.defaultPrevented && field.value === 'ПРИВЕИ', 'Uppercase CAPS word must not be autocorrected');

  // Test minPrefixLength = 2
  await clientStorage.set({ minPrefixLength: 2 });
  field.value = 'п';
  field.setSelectionRange(1, 1);
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(50);
  assert(!getPopup() || !getPopup().classList.contains('is-open'), 'minPrefixLength=2 must hide popup for 1 char');
  field.value = 'пр';
  field.setSelectionRange(2, 2);
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  assert(await waitPopup(true), 'minPrefixLength=2 must show popup for 2 chars');

  // Test digitSelectionMode = 'alt_digits' + insertSpaceAfterAccept = true
  await clientStorage.set({ minPrefixLength: 1, digitSelectionMode: 'alt_digits', insertSpaceAfterAccept: true, maxSuggestions: 7 });
  field.value = 'прив';
  field.setSelectionRange(4, 4);
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  assert(await waitPopup(true));
  assert.strictEqual(pageDoc.getElementById('ru-t9-extension-host').shadowRoot.querySelectorAll('.t9-item').length, 7, 'maxSuggestions=7 must render 7 items');
  const bareDigit = new MockEvent('keydown', { key: '1', bubbles: true, cancelable: true });
  field.dispatchEvent(bareDigit);
  assert(!bareDigit.defaultPrevented, 'alt_digits must ignore bare 1');
  const altDigit = new MockEvent('keydown', { key: '1', code: 'Digit1', altKey: true, bubbles: true, cancelable: true });
  field.dispatchEvent(altDigit);
  assert(altDigit.defaultPrevented && field.value.endsWith(' '), 'Alt+1 must accept + insertSpaceAfterAccept appends space');

  // Test caseSensitive snippet ('ID' matches 'ID' -> 'REQ-42', ignores 'id') + snippetTriggerMode='tab'
  await clientStorage.set({ snippetTriggerMode: 'tab', insertSpaceAfterAccept: false });
  field.value = 'id';
  field.setSelectionRange(2, 2);
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(40);
  const lowerTab = new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  field.dispatchEvent(lowerTab);
  assert.notStrictEqual(field.value, 'REQ-42', 'Case-sensitive snippet ID must NOT trigger on lowercase id');
  field.value = 'ID';
  field.setSelectionRange(2, 2);
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(40);
  const upperTab = new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  field.dispatchEvent(upperTab);
  assert(upperTab.defaultPrevented && field.value === 'REQ-42', 'snippetTriggerMode=tab must expand case-sensitive ID -> REQ-42 on Tab');

  await bgChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  // Test yoMode='off' vs 'force'
  await clientStorage.set({ yoMode: 'off', autocorrectTypos: true });
  const yoOff = await bgChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'елка', yoMode: 'off' });
  assert.strictEqual(yoOff.autocorrect, null, 'yoMode=off must not force ё on елка');
  const yoForce = await bgChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'елка', yoMode: 'force' });
  assert.strictEqual(yoForce.autocorrect, 'ёлка', 'yoMode=force must suggest ёлка');

  // Test layoutDirection='en_to_ru' vs 'ru_to_en'
  const dirEnRu = await bgChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'ghbdtn', allowLayout: true, layoutDirection: 'en_to_ru' });
  assert.strictEqual(dirEnRu.autocorrect, 'привет');
  const dirRuBlocked = await bgChrome.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: 'руддщ', allowLayout: true, layoutDirection: 'en_to_ru' });
  assert.strictEqual(dirRuBlocked.autocorrect, null, 'en_to_ru must not convert Russian -> English');

  // Test whitelist with wildcard *.example.com
  await clientStorage.set({ siteFilterMode: 'whitelist', allowedSites: ['*.example.com'] });
  field.value = 'прив';
  field.setSelectionRange(4, 4);
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  assert(await waitPopup(true), 'Whitelist *.example.com must allow chat.example.com');
  await clientStorage.set({ allowedSites: ['other.org'] });
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  assert(await waitPopup(false), 'Whitelist other.org must disable chat.example.com');

  // Restore blacklist & test pauseTabHotkey (Alt+Shift+T toggles pause & unpause)
  await clientStorage.set({ siteFilterMode: 'blacklist', allowedSites: [], disabledSites: [], pauseTabHotkey: 'Alt+Shift+T' });
  pageDoc.dispatchEvent(new MockEvent('keydown', { key: 'T', code: 'KeyT', altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  field.value = 'прив';
  field.setSelectionRange(4, 4);
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(50);
  assert(!getPopup().classList.contains('is-open'), 'pauseTabHotkey must pause T9 on active tab');
  pageDoc.dispatchEvent(new MockEvent('keydown', { key: 'T', code: 'KeyT', altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  assert(await waitPopup(true), 'Pressing pauseTabHotkey again must resume T9 on tab');

  // Test popupDelayMs debounces popup visibility
  getPopup().classList.remove('is-open');
  pageDoc.dispatchEvent(new MockEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await clientStorage.set({ popupDelayMs: 90 });
  field.value = 'моло';
  field.setSelectionRange(4, 4);
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(30);
  assert(!getPopup().classList.contains('is-open'), 'Popup must stay hidden before popupDelayMs elapses');
  assert(await waitPopup(true), 'Popup must open after popupDelayMs elapses');

  // Test debug=true logs to console, Full Reset clears everything
  await clientStorage.set({ debug: true, popupDelayMs: 0 });
  field.value = 'превед';
  field.setSelectionRange(6, 6);
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(40);
  assert(capturedConsole.some((c) => c[0] === 'info'), 'debug=true must emit diagnostic console.info logs');

  await clientStorage.set({punctuationUndoCounts: {subordinate: 3}});
  optDoc.getElementById('btn-reset-punctuation').click();
  await tick(20);
  assert.strictEqual(Object.keys(storageData.punctuationUndoCounts).length, 0);

  // Test Tab 7: Diagnostics grid, autocorrectLog filter & Copy Undone JSON
  await clientStorage.set({
    autocorrectLog: [
      { id: 'd1', original: 'првиет', replaced: 'привет', prevWord: '', undoneByBackspace: false, timestamp: 1700000001000 },
      { id: 'd2', original: 'вайп', replaced: 'вайб', prevWord: 'мой', undoneByBackspace: true, timestamp: 1700000002000 }
    ]
  });
  optDoc.querySelector('[data-tab="data"]').click();
  await tick(50);
  assert(optDoc.getElementById('diag-load-time').textContent.includes('мс'), 'diag-load-time must show ms');
  {
    const dbSizeText = optDoc.getElementById('diag-db-size').textContent.replace(/\u00a0/g, ' ');
    const wordCount = Number((dbSizeText.match(/(\d[\d ]{4,})\s+слов/) || [])[1]?.replace(/\s/g, '') || 0);
    assert(wordCount >= 570000, 'diag-db-size must include at least 570k word count');
  }
  assert(optDoc.getElementById('diag-symspell').textContent.includes('ключей'), 'diag-symspell must show delKeys count');
  assert.strictEqual(optDoc.getElementById('autocorrect-log-body').childNodes.length, 2, 'Autocorrect log table must display both entries');
  optDoc.getElementById('filter-undone-only').checked = true;
  optDoc.getElementById('filter-undone-only').dispatchEvent(new MockEvent('change', { bubbles: true }));
  assert.strictEqual(optDoc.getElementById('autocorrect-log-body').childNodes.length, 1, 'Filter undone-only must hide non-undone entries');
  optDoc.getElementById('btn-copy-undone-json').click();
  assert.strictEqual(copiedClipboardStr, '', 'First click must not expose history in clipboard');
  assert.match(optDoc.getElementById('diag-feedback').textContent, /Нажмите ещё раз/);
  optDoc.getElementById('btn-copy-undone-json').click();
  await tick(20);
  const copiedUndone = JSON.parse(copiedClipboardStr);
  assert.strictEqual(copiedUndone.scope, 'recentAutocorrectLog');
  assert.strictEqual(copiedUndone.limit, 50);
  assert.strictEqual(copiedUndone.sampled, 2);
  assert.strictEqual(copiedUndone.undone.length, 1);
  assert.strictEqual(copiedUndone.undone[0].original, 'вайп');
  assert.strictEqual(copiedUndone.undone[0].undoneByBackspace, true);

  // Test Simple / Expert UI mode toggle in options.js
  assert.strictEqual(optDoc.documentElement.getAttribute('data-ui-mode'), 'simple');
  optDoc.getElementById('btn-ui-mode').click();
  assert.strictEqual(optDoc.documentElement.getAttribute('data-ui-mode'), 'expert');
  optDoc.getElementById('btn-ui-mode').click();
  assert.strictEqual(optDoc.documentElement.getAttribute('data-ui-mode'), 'simple');

  optDoc.getElementById('btn-reset-all').click(); // arm
  optDoc.getElementById('btn-reset-all').click(); // confirm
  await tick(80);
  assert.deepStrictEqual(storageData.userDict, {});
  assert.deepStrictEqual(storageData.ignoredWords, {});
  assert.deepStrictEqual(storageData.userSnippets, {});
  assert.strictEqual(storageData.debug, false);

  console.log('✓ Full integration checks for all 51 settings & behaviors passed');
  console.log('ALL CENTRALIZED SETTINGS & FULL SYSTEM TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
