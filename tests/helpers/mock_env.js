'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { installMockPrivateDisplay, visualText } = require('./mock_private_display');

function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

class MockEvent {
  constructor(type, o = {}) {
    this.isTrusted = o.isTrusted !== false;
    this.type = type;
    this.bubbles = Boolean(o.bubbles);
    this.cancelable = Boolean(o.cancelable);
    this.composed = true;
    this.key = o.key || '';
    this.code = o.code || '';
    this.ctrlKey = Boolean(o.ctrlKey);
    this.altKey = Boolean(o.altKey);
    this.shiftKey = Boolean(o.shiftKey);
    this.metaKey = Boolean(o.metaKey);
    this.isComposing = Boolean(o.isComposing);
    this.inputType = o.inputType || '';
    this.data = o.data || '';
    this.target = o.target || null;
    this.defaultPrevented = false;
    this.propagationStopped = false;
    this.immediatePropagationStopped = false;
  }
  composedPath() {
    const p = [];
    let cur = this.target;
    while (cur) {
      p.push(cur);
      cur = cur.parentNode || cur.host || null;
    }
    return p;
  }
  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true;
  }
  stopPropagation() {
    this.propagationStopped = true;
  }
  stopImmediatePropagation() {
    this.immediatePropagationStopped = true;
    this.propagationStopped = true;
  }
}

class MockNode {
  constructor(nt) {
    this.nodeType = nt;
    this.parentNode = null;
    this.childNodes = [];
    this._listeners = {};
  }
  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }
  get previousSibling() {
    if (!this.parentNode) return null;
    const arr = this.parentNode.childNodes;
    const idx = arr.indexOf(this);
    return idx > 0 ? arr[idx - 1] : null;
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const arr = this.parentNode.childNodes;
    const idx = arr.indexOf(this);
    return idx >= 0 && idx < arr.length - 1 ? arr[idx + 1] : null;
  }
  get isConnected() {
    let c = this;
    while (c.parentNode || c.host) c = c.parentNode || c.host;
    return c.nodeType === 9;
  }
  appendChild(c) {
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    this.childNodes.push(c);
    return c;
  }
  removeChild(c) {
    const idx = this.childNodes.indexOf(c);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
      c.parentNode = null;
    }
    return c;
  }
  contains(n) {
    let c = n;
    while (c) {
      if (c === this) return true;
      c = c.parentNode || c.host || null;
    }
    return false;
  }
  getRootNode() {
    let c = this;
    while (c.parentNode) c = c.parentNode;
    return c;
  }
  addEventListener(t, fn) {
    if (!this._listeners[t]) this._listeners[t] = [];
    this._listeners[t].push(fn);
  }
  removeEventListener(t, fn) {
    if (this._listeners[t]) {
      this._listeners[t] = this._listeners[t].filter((f) => f !== fn);
    }
  }
  dispatchEvent(ev) {
    const ch = [];
    let c = this;
    while (c) {
      ch.push(c);
      c = c.parentNode || c.host || null;
    }
    if (!ev.target) ev.target = this;
    for (let i = ch.length - 1; i >= 0; i -= 1) {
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
  constructor(d = '') {
    super(3);
    this.data = String(d);
  }
  get nodeValue() {
    return this.data;
  }
  set nodeValue(v) {
    this.data = String(v);
  }
  get textContent() {
    return this.data;
  }
  set textContent(v) {
    this.data = String(v);
  }
}

class MockElement extends MockNode {
  constructor(tag, doc) {
    super(1);
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.id = '';
    this.className = '';
    this.type = '';
    this.name = '';
    this.autocomplete = '';
    this._attrs = {};
    this.dataset = {};
    this.style = { setProperty() {}, removeProperty() {}, display: '' };
    this.value = '';
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.files = [];
    this.isContentEditable = false;
    this.classList = {
      _s: new Set(),
      add: (...a) => a.forEach((x) => this.classList._s.add(x)),
      remove: (...a) => a.forEach((x) => this.classList._s.delete(x)),
      toggle: (x, f) => {
        const next = f !== undefined ? Boolean(f) : !this.classList._s.has(x);
        if (next) this.classList._s.add(x);
        else this.classList._s.delete(x);
        return next;
      },
      contains: (x) => this.classList._s.has(x)
    };
  }
  get children() {
    return this.childNodes.filter((c) => c.nodeType === 1);
  }
  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(v) {
    this.childNodes = [];
    if (v !== undefined && v !== null && String(v) !== '') {
      this.appendChild(new MockText(String(v)));
    }
  }
  get innerText() {
    return this.textContent;
  }
  set innerText(v) {
    this.textContent = v;
  }
  setAttribute(k, v) {
    const s = String(v);
    this._attrs[k] = s;
    if (k === 'id') this.id = s;
    if (k === 'class') this.className = s;
    if (k === 'type') this.type = s;
    if (k === 'name') this.name = s;
    if (k === 'autocomplete') this.autocomplete = s;
    if (k === 'contenteditable') this.isContentEditable = s === '' || s === 'true';
    if (k.startsWith('data-')) {
      this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = s;
    }
  }
  removeAttribute(k) {
    delete this._attrs[k];
    if (k.startsWith('data-')) {
      delete this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())];
    }
  }
  getAttribute(k) {
    return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null;
  }
  hasAttribute(k) {
    return Object.prototype.hasOwnProperty.call(this._attrs, k);
  }
  matches(sel) {
    return sel.split(',').some((s) => {
      s = s.trim();
      if (!s) return false;
      const attrMatch = s.match(/^\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
      if (attrMatch) {
        const [, attr, val] = attrMatch;
        if (this.getAttribute(attr) === val) return true;
        if (attr.startsWith('data-')) {
          const camel = attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          if (this.dataset && this.dataset[camel] === val) return true;
        }
        return false;
      }
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.startsWith('.')) {
        return this.classList.contains(s.slice(1)) || this.className.split(/\s+/).includes(s.slice(1));
      }
      return this.tagName.toLowerCase() === s.toLowerCase();
    });
  }
  closest(sel) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (cur.matches(sel)) return cur;
      cur = cur.parentNode && cur.parentNode.nodeType === 1 ? cur.parentNode : null;
    }
    return null;
  }
  querySelector(s) {
    for (const c of this.childNodes) {
      if (c.nodeType === 1) {
        if (c.matches(s)) return c;
        const f = c.querySelector(s);
        if (f) return f;
      }
    }
    return null;
  }
  querySelectorAll(s) {
    const out = [];
    for (const c of this.childNodes) {
      if (c.nodeType === 1) {
        if (c.matches(s)) out.push(c);
        out.push(...c.querySelectorAll(s));
      }
    }
    return out;
  }
  attachShadow() {
    this.shadowRoot = new MockElement('shadow', this.ownerDocument);
    this.shadowRoot.host = this;
    return this.shadowRoot;
  }
  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
    this.dispatchEvent(new MockEvent('focusin', { bubbles: true }));
  }
  click() {
    this.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  }
  setSelectionRange(a, b) {
    this.selectionStart = a;
    this.selectionEnd = b;
  }
  getBoundingClientRect() {
    return { left: 20, top: 20, right: 320, bottom: 52, width: 300, height: 32 };
  }
}

class MockHTMLInputElement extends MockElement {}
class MockHTMLTextAreaElement extends MockElement {}

class MockRange {
  constructor() {
    this.startContainer = null;
    this.startOffset = 0;
    this.endContainer = null;
    this.endOffset = 0;
  }
  get collapsed() {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset;
  }
  setStart(n, o) {
    this.startContainer = n;
    this.startOffset = o;
  }
  setEnd(n, o) {
    this.endContainer = n;
    this.endOffset = o;
  }
  collapse(toS) {
    if (toS) {
      this.endContainer = this.startContainer;
      this.endOffset = this.startOffset;
    } else {
      this.startContainer = this.endContainer;
      this.startOffset = this.endOffset;
    }
  }
  cloneRange() {
    const r = new MockRange();
    Object.assign(r, this);
    return r;
  }
  toString() {
    if (
      this.startContainer === this.endContainer &&
      this.startContainer &&
      this.startContainer.nodeType === 3
    ) {
      return this.startContainer.data.slice(this.startOffset, this.endOffset);
    }
    return '';
  }
  getBoundingClientRect() {
    return { left: 100, top: 200, right: 160, bottom: 220, width: 60, height: 20 };
  }
}

class MockSelection {
  constructor() {
    this._r = [];
  }
  get rangeCount() {
    return this._r.length;
  }
  get isCollapsed() {
    return this._r.length === 0 || this._r[0].collapsed;
  }
  getRangeAt(i) {
    return this._r[i];
  }
  removeAllRanges() {
    this._r = [];
  }
  addRange(r) {
    this._r = [r];
  }
  collapse(n, o) {
    const r = new MockRange();
    r.setStart(n, o);
    r.collapse(true);
    this._r = [r];
  }
}

class MockDocument extends MockNode {
  constructor() {
    super(9);
    this.documentElement = new MockElement('html', this);
    this.documentElement.parentNode = this;
    this.head = new MockElement('head', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
    this._selection = new MockSelection();
  }
  createElement(t) {
    const l = String(t).toLowerCase();
    if (l === 'input') return new MockHTMLInputElement('input', this);
    if (l === 'textarea') return new MockHTMLTextAreaElement('textarea', this);
    return new MockElement(t, this);
  }
  createTextNode(t) {
    return new MockText(t);
  }
  createRange() {
    return new MockRange();
  }
  getSelection() {
    return this._selection;
  }
  getElementById(id) {
    return this.documentElement.querySelector('#' + id);
  }
  querySelector(s) {
    return this.documentElement.querySelector(s);
  }
  querySelectorAll(s) {
    return this.documentElement.querySelectorAll(s);
  }
  execCommand(cmd, _, val) {
    if (cmd !== 'insertText' || !this._selection.rangeCount) return false;
    const rg = this._selection.getRangeAt(0);
    if (
      rg.startContainer &&
      rg.startContainer.nodeType === 3 &&
      rg.startContainer === rg.endContainer
    ) {
      const tn = rg.startContainer;
      const before = tn.data.slice(0, rg.startOffset);
      tn.data = before + String(val) + tn.data.slice(rg.endOffset);
      this._selection.collapse(tn, before.length + String(val).length);
      return true;
    }
    return false;
  }
}

function tick(ms = 25) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(predicate, timeoutMs = 800, stepMs = 15) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await tick(stepMs);
  }
  return Boolean(predicate());
}

function loadSourcesAndCheck(rootDir, files) {
  const sources = {};
  for (const f of files) {
    sources[f] = fs.readFileSync(path.join(rootDir, f), 'utf8');
    new vm.Script(sources[f], { filename: f });
    if (f !== 'build.js') {
      assert(!/\beval\s*\(/.test(sources[f]), `Forbidden eval() in ${f}`);
      assert(!/\bnew\s+Function\b/.test(sources[f]), `Forbidden new Function in ${f}`);
      assert(!/\bUint32Array\b/.test(sources[f]), `Forbidden Uint32Array in ${f}`);
    }
  }
  return sources;
}

const { EXTENSION_BASE, fixtureSenderForDirectTest } = require('./mock_sender');

function createRuntimeHarness(rootDir, opts = {}) {
  if (opts && Object.prototype.hasOwnProperty.call(opts, 'storage')) {
    throw new Error('createRuntimeHarness: unsupported option "storage"; pass "initialStorage" instead');
  }
  const storageData = clone({...require('./disclosure').accepted(), ...opts.initialStorage});
  const storageListeners = [];
  const bgMessageListeners = [];
  // Необязательный отправитель клиентских сообщений (например, { tab: { incognito: true } }).
  const clientSender = opts.sender && typeof opts.sender === 'object' ? opts.sender : {};
  const sources = loadSourcesAndCheck(
    rootDir,
    opts.files || [
      'languages.js',
      'settings.js',
      'engine.js',
      'emoji.js',
      'background.js',
      'content.js'
    ]
  );

  function makeChrome(isBg) {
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
          // Synchronous mock of a resolved policy, like this fixture's storage.get.
          if (!isBg && msg.type === 'T9_DISCLOSURE_STATE' && storageData.privacyDisclosureCommit && cb) {
            cb({ ok:true, active:true, token:storageData.privacyDisclosureCommit, page:true });
            return;
          }
          msg = require('./disclosure').editorMessage(storageData, msg);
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
            for (const fn of bgMessageListeners) {
              if (fn(msg, senderOverride || clientSender, finish) === true) handled = true;
            }
            if (!handled && !settled) {
              reject(new Error('Unhandled runtime message: ' + msg.type));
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
    crypto,
    console,
    setTimeout,
    clearTimeout,
    performance: globalThis.performance,
    URL,
    Date,
    Math,
    Map,
    Set,
    RegExp,
    Array,
    Object,
    JSON,
    Promise,
    Number,
    String,
    Boolean,
    Error,
    Float64Array,
    Int32Array,
    Uint8Array,
    Blob,
    Response,
    DecompressionStream,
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

  const clientChrome = makeChrome(false);
  const doc = new MockDocument();
  const win = {
    location: { hostname: opts.hostname || 'chat.example.com', protocol: 'https:' },
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    getSelection: () => doc.getSelection(),
    getComputedStyle: () => ({
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontWeight: '400',
      fontStyle: 'normal',
      letterSpacing: 'normal',
      lineHeight: '20px',
      color: '#111'
    }),
    addEventListener() {},
    matchMedia: () => ({ matches: false })
  };

  const ctObj = {
    console,
    setTimeout,
    clearTimeout,
    performance: globalThis.performance,
    Date,
    Math,
    Map,
    Set,
    RegExp,
    Array,
    Object,
    JSON,
    Promise,
    Number,
    String,
    Boolean,
    Error,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    document: doc,
    window: win,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    Element: MockElement,
    HTMLElement: MockElement,
    HTMLInputElement: MockHTMLInputElement,
    HTMLTextAreaElement: MockHTMLTextAreaElement,
    Event: MockEvent,
    InputEvent: MockEvent,
    KeyboardEvent: MockEvent,
    MouseEvent: MockEvent,
    chrome: clientChrome
  };
  ctObj.globalThis = ctObj;
  installMockPrivateDisplay(ctObj);
  ctObj.self = ctObj;
  const ctCtx = vm.createContext(ctObj);
  vm.runInContext(
    sources['languages.js'] +
      '\n' +
      sources['settings.js'] +
      '\n' +
      sources['emoji.js'] +
      '\n' +
      sources['content.js'],
    ctCtx,
    { filename: 'content.js' }
  );

  return {
    rootDir,
    sources,
    storageData,
    makeChrome,
    clientChrome,
    bgCtx,
    ctCtx,
    doc,
    win,
    getHost: () => doc.getElementById('ru-t9-extension-host'),
    sendBgMessage: (msg) => clientChrome.runtime.sendMessage(msg, undefined, fixtureSenderForDirectTest(msg, clientSender)),
    flush: tick
  };
}

module.exports = {
  clone,
  tick,
  waitUntil,
  loadSourcesAndCheck,
  MockEvent,
  MockNode,
  MockText,
  MockElement,
  MockHTMLInputElement,
  MockHTMLTextAreaElement,
  MockRange,
  MockSelection,
  MockDocument,
  createRuntimeHarness,
  visualText
};
