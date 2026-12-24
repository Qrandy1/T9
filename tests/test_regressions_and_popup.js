const { installMockPrivateDisplay, visualText } = require('./helpers/mock_private_display');
const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI, asAdminChrome } = require('./helpers/mock_sender');
const vm = require('vm');
const assert = require('assert');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const sources = {};
for (const f of ['languages.js', 'settings.js', 'engine.js', 'emoji.js', 'background.js', 'content.js', 'popup.js']) {
  sources[f] = fs.readFileSync(path.join(ROOT, f), 'utf8');
}

const storageData = require('./helpers/disclosure').accepted();
const storageListeners = [];
const bgMessageListeners = [];
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function makeChrome(isBg) {
  return {
    runtime: {
      lastError: null,
      getURL: (r) => r === '' ? EXTENSION_BASE : path.join(ROOT, r),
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
          if (keys == null) { for (const k of Object.keys(storageData)) out[k] = clone(storageData[k]); }
          else if (typeof keys === 'object' && !Array.isArray(keys)) { for (const k of Object.keys(keys)) out[k] = k in storageData ? clone(storageData[k]) : clone(keys[k]); }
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
        }
      },
      onChanged: { addListener: (fn) => storageListeners.push(fn) }
    },
    tabs: {
      query: (q, cb) => { const t = [{ id: 1, url: 'https://chat.example.com/1', active: true }]; if (cb) cb(t); return Promise.resolve(t); }
    }
  };
}

class MockEvent {
  constructor(type, o = {}) {
    this.isTrusted = o.isTrusted !== false; this.type = type; this.bubbles = !!o.bubbles; this.cancelable = !!o.cancelable; this.composed = o.composed !== undefined ? !!o.composed : true; this.key = o.key || ''; this.code = o.code || ''; this.ctrlKey = !!o.ctrlKey; this.altKey = !!o.altKey; this.shiftKey = !!o.shiftKey; this.metaKey = !!o.metaKey; this.isComposing = !!o.isComposing; this.inputType = o.inputType || ''; this.target = o.target || null; this._cp = o.composedPath || null; this.defaultPrevented = false; this.propagationStopped = false; this.immediatePropagationStopped = false; }
  composedPath() { return this._cp ? [...this._cp] : (this.target ? [this.target] : []); }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this.propagationStopped = true; }
  stopImmediatePropagation() { this.immediatePropagationStopped = true; this.propagationStopped = true; }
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
  removeEventListener(t, fn) { if (this._listeners[t]) this._listeners[t] = this._listeners[t].filter((f) => f !== fn); }
  dispatchEvent(ev) {
    const ch = []; let c = this;
    while (c) { ch.push(c); c = c.parentNode || (ev.composed ? c.host : null) || null; }
    if (!ev._cp) ev._cp = ch; if (!ev.target) ev.target = this;
    for (let i = ch.length - 1; i >= 0; i--) {
      for (const fn of [...(ch[i]._listeners[ev.type] || [])]) { fn.call(ch[i], ev); if (ev.immediatePropagationStopped) return !ev.defaultPrevented; }
      if (ev.propagationStopped) return !ev.defaultPrevented;
    }
    return !ev.defaultPrevented;
  }
}
class MockText extends MockNode {
  constructor(d = '') { super(3); this.data = String(d); }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
  get length() { return this.data.length; }
}
class MockElement extends MockNode {
  constructor(tag, doc) {
    super(1); this.tagName = String(tag).toUpperCase(); this.ownerDocument = doc; this.attributes = new Map();
    this.style = { cssText: '', setProperty(k, v) { this[k] = v; } }; this.dataset = {}; this._cls = '';
    this.classList = {
      add: (...a) => { const s = new Set(this._cls.split(/\s+/).filter(Boolean)); a.forEach((x) => s.add(x)); this._cls = [...s].join(' '); },
      remove: (...a) => { const s = new Set(this._cls.split(/\s+/).filter(Boolean)); a.forEach((x) => s.delete(x)); this._cls = [...s].join(' '); },
      toggle: (x, f) => { const n = f !== undefined ? !!f : !this.classList.contains(x); if (n) this.classList.add(x); else this.classList.remove(x); return n; },
      contains: (x) => this._cls.split(/\s+/).filter(Boolean).includes(x)
    };
    this.id = ''; this.checked = false; this.value = ''; this.selectionStart = 0; this.selectionEnd = 0; this.shadowRoot = null;
    this._rect = { left: 40, top: 80, right: 340, bottom: 108, width: 300, height: 28 };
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
  attachShadow() { const sr = new MockShadowRoot(this, this.ownerDocument); this.shadowRoot = sr; return sr; }
  matches(sel) { return sel.split(',').some((s) => { s = s.trim(); if (!s) return false; const am = s.match(/^\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/); if (am) return this.getAttribute(am[1]) === am[2]; if (s.startsWith('#')) return this.id === s.slice(1); if (s.startsWith('.')) return this.classList.contains(s.slice(1)); return s.includes('.') ? (s.split('.')[0] ? this.tagName === s.split('.')[0].toUpperCase() : true) && s.split('.').slice(1).every((c) => this.classList.contains(c)) : this.tagName === s.toUpperCase(); }); }
  closest(s) { let c = this; while (c && c.nodeType === 1) { if (c.matches(s)) return c; c = c.parentElement; } return null; }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  querySelectorAll(s) { const r = []; const w = (n) => { for (const ch of n.childNodes) if (ch.nodeType === 1) { if (ch.matches(s)) r.push(ch); w(ch); } }; w(this); return r; }
}
class MockShadowRoot extends MockElement {
  constructor(h, d) { super('#shadow-root', d); this.nodeType = 11; this.host = h; this._sel = null; }
  getSelection() { return this._sel || this.ownerDocument._selection; }
}
class MockRange {
  constructor() { this.startContainer = null; this.startOffset = 0; this.endContainer = null; this.endOffset = 0; }
  get collapsed() { return this.startContainer === this.endContainer && this.startOffset === this.endOffset; }
  setStart(n, o) { this.startContainer = n; this.startOffset = o; }
  setEnd(n, o) { this.endContainer = n; this.endOffset = o; }
  collapse(toS) { if (toS) { this.endContainer = this.startContainer; this.endOffset = this.startOffset; } else { this.startContainer = this.endContainer; this.startOffset = this.endOffset; } }
  cloneRange() { const r = new MockRange(); Object.assign(r, this); return r; }
  toString() { return (this.startContainer === this.endContainer && this.startContainer && this.startContainer.nodeType === 3) ? this.startContainer.data.slice(this.startOffset, this.endOffset) : ''; }
  getBoundingClientRect() { return { left: 100, top: 200, right: 102, bottom: 220, width: 2, height: 20 }; }
}
class MockSelection {
  constructor() { this._r = []; }
  get rangeCount() { return this._r.length; }
  get isCollapsed() { return this._r.length === 0 || this._r[0].collapsed; }
  getRangeAt(i) { return this._r[i]; }
  removeAllRanges() { this._r = []; }
  addRange(r) { this._r.push(r); }
  collapse(n, o) { const r = new MockRange(); r.setStart(n, o); r.collapse(true); this._r = [r]; }
}
class MockDocument extends MockNode {
  constructor() {
    super(9); this.documentElement = new MockElement('html', this); this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.body); this.appendChild(this.documentElement);
    this.activeElement = this.body; this._selection = new MockSelection(); this._execHandler = null;
  }
  createElement(t) { return new MockElement(t, this); }
  createTextNode(t) { return new MockText(t); }
  createRange() { return new MockRange(); }
  getSelection() { return this._selection; }
  getElementById(id) { return this.documentElement.querySelector('#' + id); }
  execCommand(cmd, _, val) {
    if (cmd !== 'insertText') return false;
    if (this._execHandler) { const r = this._execHandler(val); if (r !== undefined) return r; }
    if (!this._selection.rangeCount) return false;
    const rg = this._selection.getRangeAt(0);
    if (rg.startContainer.nodeType === 3 && rg.startContainer === rg.endContainer) {
      const tn = rg.startContainer; const b = tn.data.slice(0, rg.startOffset);
      tn.data = b + String(val) + tn.data.slice(rg.endOffset);
      this._selection.collapse(tn, b.length + String(val).length);
      return true;
    }
    return false;
  }
}

async function run() {
  const bgObj = {
    console, setTimeout, clearTimeout, performance: globalThis.performance, URL, Date, Math, Map, Set, RegExp,
    Array, Object, JSON, Promise, Number, String, Boolean, Error, Float64Array, Int32Array, Uint8Array,
    Blob, Response, DecompressionStream,
    chrome: makeChrome(true),
    fetch: (p) => {
      const buf = fs.readFileSync(p);
      return Promise.resolve({
        ok: true,
        body: new Blob([buf]).stream(),
        arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
        text: () => Promise.resolve(buf.toString('utf8')),
        json: () => Promise.resolve(JSON.parse(buf.toString('utf8')))
      });
    }
  };
  bgObj.globalThis = bgObj;
  vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['engine.js'] + '\n' + sources['background.js'], vm.createContext(bgObj));
  const tick = (ms = 35) => new Promise((r) => setTimeout(r, ms));

  // Popup blacklist + whitelist test
  const popDoc = new MockDocument();
  const mkP = (t, id) => { const e = popDoc.createElement(t); e.id = id; popDoc.body.appendChild(e); return e; };
  const btnSite = mkP('button', 'btn-toggle-site');
  const statusPill = mkP('span', 'status-pill');
  for (const [t, id] of [['input', 'toggle-enabled'], ['input', 'toggle-typos'], ['input', 'toggle-layout'], ['input', 'toggle-suggestions'], ['button', 'btn-open-options'], ['span', 'all-options-meta'], ['span', 'site-domain'], ['p', 'dict-meta'], ['section', 'options-card']]) mkP(t, id);
  const popCtx = vm.createContext({ console, URL, Date, Math, Array, Object, JSON, Promise, chrome: asAdminChrome(makeChrome(false)), document: popDoc, window: { close() {} } });
  popCtx.globalThis = popCtx;
  vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['popup.js'], popCtx);
  await tick(60);
  btnSite.click();
  await tick(20);
  assert.deepStrictEqual(storageData.disabledSites, ['chat.example.com']);
  assert.strictEqual(statusPill.textContent, 'Выкл. на сайте');
  await makeChrome(false).storage.local.set({ siteFilterMode: 'whitelist', allowedSites: ['*.example.com'] });
  await tick(20);
  assert.strictEqual(statusPill.textContent, 'Активно');
  console.log('✓ popup.js blacklist + wildcard whitelist checks passed');

  // Re-verify mid-word, Slate beforeinput, ShadowRoot selection & 15 blocked privacy fields
  await makeChrome(false).storage.local.set({ siteFilterMode: 'blacklist', disabledSites: [], allowedSites: [], userSnippets: { ';mail': { trigger: ';mail', expansion: 'a@b.c' } } });
  const doc = new MockDocument();
  class MockInput extends MockElement { constructor(d) { super('input', d); } }
  class MockTA extends MockElement { constructor(d) { super('textarea', d); } }
  const oc = doc.createElement.bind(doc);
  doc.createElement = (t) => t === 'input' ? new MockInput(doc) : t === 'textarea' ? new MockTA(doc) : oc(t);
  // Count style snapshots actually consumed by the caret mirror. Visibility
  // checks and protected renderer typography now legitimately read computed
  // styles too; the original mirror cache gate remains exact.
  let computedStyleCount = 0;
  let delayQueryMs = 0;
  const raceAwareChrome = makeChrome(false);
  const origSendMsg = raceAwareChrome.runtime.sendMessage.bind(raceAwareChrome.runtime);
  raceAwareChrome.runtime.sendMessage = (msg, cb) => {
    if (msg && msg.type === 'T9_QUERY' && delayQueryMs > 0) {
      const d = delayQueryMs;
      return origSendMsg(msg, (resp) => setTimeout(() => { if (cb) cb(resp); }, d));
    }
    return origSendMsg(msg, cb);
  };
  const ctObj = { console, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, parseFloat, parseInt, isNaN, URL, performance: globalThis.performance, setTimeout, clearTimeout, requestAnimationFrame: (f) => f(), navigator: { userAgent: 'Firefox' }, window: { location: { hostname: 'chat.example.com', href: 'https://chat.example.com/', protocol: 'https:' }, innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0, getSelection: () => doc.getSelection(), getComputedStyle: () => { let counted = false; return { font: '16px sans-serif', lineHeight: '22px', get borderLeftWidth() { if (!counted) { computedStyleCount += 1; counted = true; } return undefined; } }; }, addEventListener() {}, matchMedia: () => ({ matches: false }) }, document: doc, Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 }, Element: MockElement, HTMLElement: MockElement, HTMLInputElement: MockInput, HTMLTextAreaElement: MockTA, Event: MockEvent, CustomEvent: MockEvent, KeyboardEvent: MockEvent, Range: MockRange, chrome: raceAwareChrome };
  ctObj.globalThis = ctObj;
  installMockPrivateDisplay(ctObj);
  vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['emoji.js'] + '\n' + sources['content.js'], vm.createContext(ctObj));
  await makeChrome(false).runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  await tick(40);
  // Verify Lazy Init: only focusin listener before focusing any editable field, 0 Shadow DOM nodes
  assert.strictEqual((doc._listeners.focusin || []).length, 1, 'Lazy init must attach only focusin before focus');
  assert.strictEqual((doc._listeners.keydown || []).length, 0, 'Lazy init must not attach keydown before focus');
  assert.strictEqual(doc.getElementById('ru-t9-extension-host'), null, 'Lazy init must not create Shadow DOM before focus');
  const getPopup = () => { const h = doc.getElementById('ru-t9-extension-host'); return h && h.shadowRoot ? h.shadowRoot.querySelector('.t9-popup') : null; };
  const waitShown = async () => { for (let i = 0; i < 15; i++) { await tick(20); const p = getPopup(); if (p && p.classList.contains('is-open')) return true; } return false; };

  // Mid-word
  const mi = doc.createElement('input'); mi.type = 'text'; doc.body.appendChild(mi); mi.focus();
  assert((doc._listeners.keydown || []).length === 1 && (doc._listeners.input || []).length === 1, 'Runtime listeners must attach on first editable focus');
  mi.value = 'сказал привтт тебе'; mi.setSelectionRange(11, 11);
  mi.dispatchEvent(new MockEvent('input', { bubbles: true }));
  assert(await waitShown());
  const words = [...doc.getElementById('ru-t9-extension-host').shadowRoot.querySelectorAll('.t9-word')].map((e) => visualText(e));
  const idx = words.indexOf('привет');
  assert(idx >= 0);
  mi.dispatchEvent(new MockEvent('keydown', { key: idx === 0 ? 'Tab' : String(idx + 1), bubbles: true, cancelable: true }));
  assert.strictEqual(mi.value, 'сказал привет тебе');

  // Slate beforeinput false return
  const sl = doc.createElement('div'); sl.setAttribute('contenteditable', 'true'); sl.setAttribute('role', 'textbox'); doc.body.appendChild(sl); sl.focus();
  const tn = doc.createTextNode(';mail'); sl.appendChild(tn); doc.getSelection().collapse(tn, 5);
  sl.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(40);
  doc._execHandler = (val) => { tn.data = String(val); doc.getSelection().collapse(tn, String(val).length); return false; };
  sl.dispatchEvent(new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
  doc._execHandler = null;
  assert.strictEqual(sl.textContent, 'a@b.c ');

  // Privacy & code editors (including autocorrect/spellcheck/data-gramm/login/username/email)
  const blocked = [
    (() => { const e = doc.createElement('input'); e.type = 'password'; return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('inputmode', 'numeric'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('inputmode', 'tel'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('inputmode', 'decimal'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('autocomplete', 'one-time-code'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('autocomplete', 'cc-number'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('autocomplete', 'current-password'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('autocomplete', 'new-password'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('autocomplete', 'username'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('autocomplete', 'email'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('autocomplete', 'section-auth username'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('autocorrect', 'off'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('spellcheck', 'false'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('data-gramm', 'false'); return e; })(),
    (() => { const e = doc.createElement('textarea'); e.setAttribute('spellcheck', 'false'); return e; })(),
    (() => { const e = doc.createElement('div'); e.setAttribute('contenteditable', 'true'); e.setAttribute('data-gramm', 'false'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('name', 'login'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.id = 'userLogin'; return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('name', 'username'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.id = 'user_name'; return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('name', 'email'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.id = 'emailAddress'; return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('name', 'e-mail'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('name', 'card_cvv'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.id = 'captcha'; return e; })(),
    (() => { const w = doc.createElement('div'); w.className = 'monaco-editor'; const t = doc.createElement('textarea'); t.className = 'inputarea'; w.appendChild(t); doc.body.appendChild(w); return t; })(),
    (() => { const w = doc.createElement('div'); w.className = 'CodeMirror'; const t = doc.createElement('textarea'); w.appendChild(t); doc.body.appendChild(w); return t; })(),
    (() => { const w = doc.createElement('div'); w.className = 'cm-editor'; const d = doc.createElement('div'); d.setAttribute('contenteditable', 'true'); w.appendChild(d); doc.body.appendChild(w); return d; })(),
    (() => { const w = doc.createElement('div'); w.className = 'ace_editor'; const t = doc.createElement('textarea'); t.className = 'ace_text-input'; w.appendChild(t); doc.body.appendChild(w); return t; })(),
    (() => { const w = doc.createElement('pre'); const d = doc.createElement('code'); d.setAttribute('contenteditable', 'true'); w.appendChild(d); doc.body.appendChild(w); return d; })()
  ];
  for (let i = 0; i < blocked.length; i++) {
    const f = blocked[i]; if (!f.parentNode) doc.body.appendChild(f); f.focus();
    if (f.isContentEditable) { f.textContent = 'прив'; doc.getSelection().collapse(f.firstChild, 4); }
    else { f.value = 'прив'; f.setSelectionRange(4, 4); }
    f.dispatchEvent(new MockEvent('input', { bubbles: true }));
    await tick(35);
    assert(!getPopup() || !getPopup().classList.contains('is-open'), 'Privacy blocked field #' + i + ' must remain closed');
  }
  // Ensure Space autocorrect also stays inactive inside login/email/autocorrect=off fields
  for (const attrs of [{ name: 'login' }, { autocomplete: 'email' }, { autocorrect: 'off' }, { spellcheck: 'false' }, { 'data-gramm': 'false' }]) {
    const sf = doc.createElement('input');
    sf.type = 'text';
    for (const [k, v] of Object.entries(attrs)) sf.setAttribute(k, v);
    doc.body.appendChild(sf);
    sf.focus();
    sf.value = 'првиет';
    sf.setSelectionRange(6, 6);
    sf.dispatchEvent(new MockEvent('input', { bubbles: true }));
    await tick(25);
    sf.value = 'првиет ';
    sf.setSelectionRange(7, 7);
    sf.dispatchEvent(new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    sf.dispatchEvent(new MockEvent('input', { bubbles: true, data: ' ', inputType: 'insertText' }));
    await tick(35);
    assert.strictEqual(sf.value, 'првиет ', `Sensitive field ${JSON.stringify(attrs)} must not autocorrect`);
  }
  // Negative control: normal fields (autocomplete="off", dialogInput, email-body, spellcheck="true") MUST activate
  const allowedFields = [
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('autocomplete', 'off'); return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.id = 'dialogInput'; return e; })(),
    (() => { const e = doc.createElement('textarea'); e.id = 'email-body'; return e; })(),
    (() => { const e = doc.createElement('input'); e.type = 'text'; e.setAttribute('spellcheck', 'true'); e.setAttribute('autocorrect', 'on'); e.setAttribute('data-gramm', 'true'); return e; })()
  ];
  for (let i = 0; i < allowedFields.length; i++) {
    const af = allowedFields[i];
    doc.body.appendChild(af);
    af.focus();
    af.value = 'прив';
    af.setSelectionRange(4, 4);
    af.dispatchEvent(new MockEvent('input', { bubbles: true }));
    assert(await waitShown(), 'Allowed non-sensitive field #' + i + ' must open popup');
  }
  console.log(`✓ Regression checks (mid-word, Slate beforeinput, ${blocked.length} privacy/editor fields + ${allowedFields.length} allowed controls) passed`);

  // Rich-text editors (Gemini Web Quill, ProseMirror, chat textbox, textarea data-gramm="false")
  // must activate even when spellcheck="false" / autocorrect="off" / data-gramm="false" are present.
  {
    // 1. Gemini Web Quill structure: <rich-textarea><div class="ql-editor ..." contenteditable="true" role="textbox" aria-multiline="true" data-gramm="false" spellcheck="false" autocorrect="off"><p>прив</p></div></rich-textarea>
    const rt = doc.createElement('rich-textarea');
    const ql = doc.createElement('div');
    ql.className = 'ql-editor textarea new-input-ui';
    ql.setAttribute('contenteditable', 'true');
    ql.setAttribute('role', 'textbox');
    ql.setAttribute('aria-multiline', 'true');
    ql.setAttribute('data-gramm', 'false');
    ql.setAttribute('spellcheck', 'false');
    ql.setAttribute('autocorrect', 'off');
    const p = doc.createElement('p');
    const qlText = doc.createTextNode('прив');
    p.appendChild(qlText);
    ql.appendChild(p);
    rt.appendChild(ql);
    doc.body.appendChild(rt);
    ql.focus();
    doc.getSelection().collapse(qlText, 4);
    ql.dispatchEvent(new MockEvent('input', { bubbles: true }));
    assert(await waitShown(), 'Gemini Web Quill .ql-editor must open suggestion popup');

    // Space autocorrect inside Gemini Quill editor: "првиет" + Space -> "привет "
    qlText.data = 'првиет';
    doc.getSelection().collapse(qlText, 6);
    ql.dispatchEvent(new MockEvent('input', { bubbles: true }));
    await tick(40);
    doc._execHandler = (val) => {
      qlText.data = String(val);
      doc.getSelection().collapse(qlText, String(val).length);
      return true;
    };
    const spEv = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    ql.dispatchEvent(spEv);
    if (!spEv.defaultPrevented) {
      qlText.data = 'првиет ';
      doc.getSelection().collapse(qlText, 7);
      ql.dispatchEvent(new MockEvent('input', { bubbles: true, data: ' ', inputType: 'insertText' }));
    }
    await tick(50);
    doc._execHandler = null;
    assert.strictEqual(ql.textContent, 'привет ', 'Gemini Web Quill .ql-editor must autocorrect on Space');

    // 2. ProseMirror / chat role="textbox" with spellcheck="false" & data-gramm="false"
    const pm = doc.createElement('div');
    pm.className = 'ProseMirror';
    pm.setAttribute('contenteditable', 'true');
    pm.setAttribute('role', 'textbox');
    pm.setAttribute('spellcheck', 'false');
    pm.setAttribute('data-gramm', 'false');
    const pmText = doc.createTextNode('прив');
    pm.appendChild(pmText);
    doc.body.appendChild(pm);
    pm.focus();
    doc.getSelection().collapse(pmText, 4);
    pm.dispatchEvent(new MockEvent('input', { bubbles: true }));
    assert(await waitShown(), 'ProseMirror / chat role="textbox" with spellcheck=false & data-gramm=false must open popup');

    // 3. <textarea data-gramm="false">
    const taGramm = doc.createElement('textarea');
    taGramm.setAttribute('data-gramm', 'false');
    doc.body.appendChild(taGramm);
    taGramm.focus();
    taGramm.value = 'прив';
    taGramm.setSelectionRange(4, 4);
    taGramm.dispatchEvent(new MockEvent('input', { bubbles: true }));
    assert(await waitShown(), '<textarea data-gramm="false"> must open popup');

    // 4. Code editor with role="textbox" & aria-multiline="true" inside .cm-editor must remain blocked
    const cmWrap = doc.createElement('div');
    cmWrap.className = 'cm-editor';
    const cmInner = doc.createElement('div');
    cmInner.setAttribute('contenteditable', 'true');
    cmInner.setAttribute('role', 'textbox');
    cmInner.setAttribute('aria-multiline', 'true');
    cmInner.setAttribute('spellcheck', 'false');
    cmInner.setAttribute('data-gramm', 'false');
    const cmText = doc.createTextNode('прив');
    cmInner.appendChild(cmText);
    cmWrap.appendChild(cmInner);
    doc.body.appendChild(cmWrap);
    cmInner.focus();
    doc.getSelection().collapse(cmText, 4);
    cmInner.dispatchEvent(new MockEvent('input', { bubbles: true }));
    await tick(35);
    assert(!getPopup() || !getPopup().classList.contains('is-open'), 'Code editor (.cm-editor) with role="textbox" must remain blocked');
    console.log('✓ Rich-text editors (Gemini Web Quill, ProseMirror, textarea data-gramm=false) allowed; .cm-editor blocked');
  }

  // Mirror-div style caching + DOM node reuse + Race condition rejection (v0.96)
  const perfIn = doc.createElement('input');
  perfIn.type = 'text';
  doc.body.appendChild(perfIn);
  perfIn.focus();
  computedStyleCount = 0;
  for (const ch of ['п', 'пр', 'при']) {
    perfIn.value = ch;
    perfIn.setSelectionRange(ch.length, ch.length);
    perfIn.dispatchEvent(new MockEvent('input', { bubbles: true }));
    await tick(35);
  }
  assert.strictEqual(computedStyleCount, 1, `Mirror-div style cache must call getComputedStyle once per input, got ${computedStyleCount}`);
  const hostShadow = doc.getElementById('ru-t9-extension-host').shadowRoot;
  const firstLiRef = hostShadow.querySelectorAll('.t9-item')[0];
  // Re-trigger query on identical cursor state ('при') -> renderSuggestions skips DOM rebuild & preserves <li> identity
  perfIn.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
  await tick(35);
  assert.strictEqual(hostShadow.querySelectorAll('.t9-item')[0], firstLiRef, 'Re-rendering identical suggestions must reuse <li> DOM nodes');
  perfIn.dispatchEvent(new MockEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  assert.strictEqual(hostShadow.querySelectorAll('.t9-item')[0], firstLiRef, 'ArrowDown must reuse <li> DOM nodes without rebuilding listEl');
  assert(hostShadow.querySelectorAll('.t9-item')[1].classList.contains('is-active'), 'ArrowDown must move active class cleanly');

  // Race condition test: slow first T9_QUERY response arrives after user moved/typed next char
  delayQueryMs = 80;
  perfIn.value = 'мол';
  perfIn.setSelectionRange(3, 3);
  perfIn.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(15);
  delayQueryMs = 0;
  perfIn.value = 'молоко';
  perfIn.setSelectionRange(6, 6);
  perfIn.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await tick(30);
  const wordsNow = [...hostShadow.querySelectorAll('.t9-word')].map((e) => visualText(e));
  await tick(90); // Wait for stale 'мол' response to arrive
  const wordsAfterStale = [...hostShadow.querySelectorAll('.t9-word')].map((e) => visualText(e));
  assert.deepStrictEqual(wordsAfterStale, wordsNow, 'Stale out-of-order T9_QUERY response must never overwrite newer suggestions');
  console.log('✓ Mirror-div style cache, DOM node reuse, Lazy Init & race condition protection passed');

  // Tiny & hidden iframe early-exit + deferred storage sync before focusin (Stage 16)
  const testFrameInit = (winOverrides) => {
    const fDoc = new MockDocument();
    let storageGets = 0;
    const fChrome = {
      runtime: { lastError: null, sendMessage(msg, cb) { if (msg.type === 'T9_DISCLOSURE_STATE') cb({ok:true,active:true,token:'synthetic'}); } },
      storage: {
        local: {
          get(d, cb) { storageGets += 1; if (cb) cb(d); return Promise.resolve(d); },
          set(i, cb) { if (cb) cb(); return Promise.resolve(); }
        },
        onChanged: { addListener() {} }
      }
    };
    const topStub = {};
    const fWin = {
      location: { hostname: 'chat.example.com', href: 'https://chat.example.com/', protocol: 'https:' },
      innerWidth: 1280,
      innerHeight: 800,
      scrollX: 0,
      scrollY: 0,
      getSelection: () => fDoc.getSelection(),
      getComputedStyle: () => ({}),
      addEventListener() {},
      matchMedia: () => ({ matches: false }),
      ...winOverrides
    };
    fWin.self = fWin;
    if (winOverrides && winOverrides.isSubframe) {
      fWin.top = topStub;
    } else if (!('top' in (winOverrides || {}))) {
      fWin.top = fWin;
    }
    const fObj = {
      console, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, parseFloat, parseInt, isNaN, URL,
      performance: globalThis.performance, setTimeout, clearTimeout, requestAnimationFrame: (f) => f(),
      navigator: { userAgent: 'Firefox' },
      window: fWin,
      document: fDoc,
      Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
      Element: MockElement,
      HTMLElement: MockElement,
      HTMLInputElement: MockInput,
      HTMLTextAreaElement: MockTA,
      Event: MockEvent,
      CustomEvent: MockEvent,
      KeyboardEvent: MockEvent,
      Range: MockRange,
      chrome: fChrome
    };
    fObj.globalThis = fObj;
    installMockPrivateDisplay(fObj);
    const fCtx = vm.createContext(fObj);
    vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['emoji.js'] + '\n' + sources['content.js'], fCtx);
    return {
      skipped: Boolean(fObj.__RU_T9_SKIPPED_SUBFRAME__),
      initialized: Boolean(fObj.__RU_T9_INITIALIZED__),
      focusinCount: (fDoc._listeners.focusin || []).length,
      keydownCount: (fDoc._listeners.keydown || []).length,
      window: fWin,
      getStorageGets: () => storageGets,
      doc: fDoc
    };
  };

  const tinyFrame = testFrameInit({ isSubframe: true, innerWidth: 30, innerHeight: 15 });
  assert.strictEqual(tinyFrame.skipped, true, 'Tiny iframe (<50x20) must be skipped immediately');
  assert.strictEqual(tinyFrame.initialized, false, 'Tiny iframe must not initialize content runtime');
  assert.strictEqual(tinyFrame.focusinCount, 0, 'Tiny iframe must attach 0 listeners');
  assert.strictEqual(tinyFrame.getStorageGets(), 0, 'Tiny iframe must make 0 storage calls');

  let onResize;
  const widget = testFrameInit({
    isSubframe: true, innerWidth: 1, innerHeight: 250,
    addEventListener(type, cb) { if (type === 'resize') onResize = cb; },
    removeEventListener(type, cb) { if (type === 'resize' && cb === onResize) onResize = null; }
  });
  assert.strictEqual(typeof onResize, 'function');
  onResize();
  assert.strictEqual(widget.getStorageGets(), 0);
  assert.strictEqual((widget.doc._listeners.focusin || []).length, 0);
  widget.window.innerWidth = 600;
  onResize();
  assert.strictEqual(onResize, null, 'Stop watching resize once the frame is usable');
  assert.strictEqual(widget.doc._listeners.focusin.length, 1);
  assert.strictEqual(widget.getStorageGets(), 0, 'Growing a frame must not read storage before focus');
  const inside = widget.doc.createElement('textarea');
  widget.doc.body.appendChild(inside);
  inside.focus();
  assert.strictEqual(widget.getStorageGets(), 1);
  assert.strictEqual(widget.doc._listeners.keydown.length, 1);

  const hiddenFrame = testFrameInit({
    isSubframe: true,
    innerWidth: 300,
    innerHeight: 200,
    frameElement: { hidden: true, style: {}, getAttribute: () => null }
  });
  assert.strictEqual(hiddenFrame.skipped, true, 'Hidden frameElement iframe must be skipped');
  assert.strictEqual(hiddenFrame.focusinCount, 0, 'Hidden iframe must attach 0 listeners');

  const displayNoneFrame = testFrameInit({
    isSubframe: true,
    innerWidth: 300,
    innerHeight: 200,
    frameElement: { hidden: false, style: { display: 'none' }, getAttribute: () => null }
  });
  assert.strictEqual(displayNoneFrame.skipped, true, 'display:none iframe must be skipped');

  const usableFrame = testFrameInit({ isSubframe: true, innerWidth: 400, innerHeight: 300 });
  assert.strictEqual(usableFrame.skipped, false, 'Usable editor iframe (400x300) must not be skipped');
  assert.strictEqual(usableFrame.initialized, true);
  assert.strictEqual(usableFrame.focusinCount, 1, 'Usable iframe must attach lazy focusin listener');
  assert.strictEqual(usableFrame.keydownCount, 0, 'Usable iframe must not attach keydown before focus');
  assert.strictEqual(usableFrame.getStorageGets(), 0, 'Settings sync must be deferred until first editable focus');
  const frameInput = usableFrame.doc.createElement('textarea');
  usableFrame.doc.body.appendChild(frameInput);
  frameInput.focus();
  assert.strictEqual(usableFrame.getStorageGets(), 1, 'First editable focus must trigger deferred settings sync');
  assert.strictEqual((usableFrame.doc._listeners.keydown || []).length, 1, 'First editable focus must attach runtime listeners');

  // 5. Deferred SPA activation via handleInputBootstrap (focusin fired before contenteditable="true")
  const spaFrame = testFrameInit({ isSubframe: true, innerWidth: 800, innerHeight: 600 });
  assert.strictEqual(spaFrame.getStorageGets(), 0);
  assert.strictEqual((spaFrame.doc._listeners.keydown || []).length, 0);
  const spaEl = spaFrame.doc.createElement('div');
  spaEl.className = 'ql-editor';
  spaEl.setAttribute('role', 'textbox');
  spaEl.setAttribute('aria-multiline', 'true');
  spaEl.setAttribute('data-gramm', 'false');
  spaEl.setAttribute('spellcheck', 'false');
  spaEl.setAttribute('autocorrect', 'off');
  spaFrame.doc.body.appendChild(spaEl);
  spaEl.focus(); // focusin before contenteditable="true" -> must NOT activate yet
  assert.strictEqual(spaFrame.getStorageGets(), 0, 'Non-editable focusin must not activate SPA bootstrap');
  assert.strictEqual((spaFrame.doc._listeners.keydown || []).length, 0);
  // Angular/SPA toggles contenteditable="true" asynchronously after focus
  spaEl.setAttribute('contenteditable', 'true');
  const spaText = spaFrame.doc.createTextNode('прив');
  spaEl.appendChild(spaText);
  spaFrame.doc.getSelection().collapse(spaText, 4);
  spaEl.dispatchEvent(new MockEvent('input', { bubbles: true }));
  assert.strictEqual(spaFrame.getStorageGets(), 1, 'First input on SPA-activated .ql-editor must activate runtime and sync settings');
  assert.strictEqual((spaFrame.doc._listeners.keydown || []).length, 1, 'SPA input bootstrap must attach runtime keydown listener');
  console.log('✓ Tiny/hidden iframe early-exit (<50x20, hidden, display:none), deferred sync & SPA input bootstrap verified');
}
run().catch((e) => { console.error(e); process.exit(1); });
