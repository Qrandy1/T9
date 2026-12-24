'use strict';

const { installMockPrivateDisplay, visualText } = require('./helpers/mock_private_display');
const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI } = require('./helpers/mock_sender');
const vm = require('vm');
const assert = require('assert');
const { loadSourcesAndCheck, tick, waitUntil, clone } = require('./helpers/mock_env');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');

class UxEvent {
  constructor(type, o = {}) {
    this.isTrusted = o.isTrusted !== false;
    this.type = type;
    this.bubbles = Boolean(o.bubbles);
    this.cancelable = Boolean(o.cancelable);
    this.composed = o.composed !== undefined ? Boolean(o.composed) : true;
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
    this._cp = o.composedPath || null;
    this.defaultPrevented = false;
    this.propagationStopped = false;
    this.immediatePropagationStopped = false;
  }
  composedPath() {
    if (this._cp) return [...this._cp];
    const p = [];
    let cur = this.target;
    while (cur) {
      p.push(cur);
      cur = cur.parentNode || (this.composed ? cur.host : null) || null;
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

class UxNode {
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
  dispatchEvent(ev) {
    const ch = [];
    let c = this;
    while (c) {
      ch.push(c);
      c = c.parentNode || (ev.composed ? c.host : null) || null;
    }
    if (!ev.target) ev.target = this;
    if (!ev._cp) ev._cp = ch;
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

class UxText extends UxNode {
  constructor(d = '') {
    super(3);
    this.data = String(d);
    this._clientRect = null;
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
  get length() {
    return this.data.length;
  }
}

class UxElement extends UxNode {
  constructor(tag, doc) {
    super(1);
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = doc;
    this.id = '';
    this.className = '';
    this.type = '';
    this.name = '';
    this.autocomplete = '';
    this._attrs = {};
    this.dataset = {};
    this._props = {};
    const self = this;
    this.style = {
      display: '',
      setProperty(k, v) {
        self._props[k] = v;
      },
      removeProperty(k) {
        delete self._props[k];
      },
      getPropertyValue(k) {
        return self._props[k] || '';
      }
    };
    this.value = '';
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.hidden = false;
    this.isContentEditable = false;
    this.shadowRoot = null;
    this._rect = { left: 20, top: 20, right: 420, bottom: 120, width: 400, height: 100 };
    this._computedStyle = {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontWeight: '400',
      fontStyle: 'normal',
      letterSpacing: 'normal',
      lineHeight: '20px',
      color: '#111111'
    };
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
      this.appendChild(new UxText(String(v)));
    }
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
  getAttribute(k) {
    if (k === 'id' && this.id) return this.id;
    if (k === 'class' && this.className) return this.className;
    if (k === 'type' && this.type) return this.type;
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
    const sr = new UxShadowRoot(this.ownerDocument, this);
    this.shadowRoot = sr;
    return sr;
  }
  focus() {
    const root = this.getRootNode();
    if (root && root.nodeType === 11 && root.host) {
      if (this.ownerDocument) this.ownerDocument.activeElement = root.host;
      root.activeElement = this;
    } else if (this.ownerDocument) {
      this.ownerDocument.activeElement = this;
    }
    this.dispatchEvent(new UxEvent('focusin', { bubbles: true }));
  }
  click() {
    this.dispatchEvent(new UxEvent('click', { bubbles: true, cancelable: true }));
  }
  setSelectionRange(a, b) {
    this.selectionStart = a;
    this.selectionEnd = b;
  }
  getBoundingClientRect() {
    return { ...this._rect };
  }
}

class UxShadowRoot extends UxElement {
  constructor(doc, host) {
    super('#shadow-root', doc);
    this.nodeType = 11;
    this.host = host;
    this.activeElement = null;
    this._selection = new UxSelection();
  }
  getSelection() {
    return this._selection;
  }
}

class UxRange {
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
  setStartAfter(n) {
    if (n && n.parentNode) {
      const idx = n.parentNode.childNodes.indexOf(n);
      this.startContainer = n.parentNode;
      this.startOffset = idx + 1;
    }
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
    const r = new UxRange();
    Object.assign(r, this);
    return r;
  }
  toString() {
    if (!this.startContainer || !this.endContainer) return '';
    if (this.startContainer === this.endContainer && this.startContainer.nodeType === 3) {
      return this.startContainer.data.slice(this.startOffset, this.endOffset);
    }
    // Collect text across siblings/descendants in document order for multi-span tests.
    let root = this.startContainer;
    while (root.parentNode) root = root.parentNode;
    const texts = [];
    let collecting = false;
    const walk = (node) => {
      if (node.nodeType === 3) {
        let s = node.data;
        if (node === this.startContainer && node === this.endContainer) {
          texts.push(s.slice(this.startOffset, this.endOffset));
          return;
        }
        if (node === this.startContainer) {
          collecting = true;
          texts.push(s.slice(this.startOffset));
          return;
        }
        if (node === this.endContainer) {
          if (collecting) texts.push(s.slice(0, this.endOffset));
          collecting = false;
          return;
        }
        if (collecting) texts.push(s);
        return;
      }
      if (node === this.startContainer && this.startOffset === 0) {
        collecting = true;
      }
      for (const ch of node.childNodes) {
        walk(ch);
      }
    };
    walk(root);
    return texts.join('');
  }
  getClientRects() {
    if (this.startContainer && this.startContainer._clientRect) {
      return [this.startContainer._clientRect];
    }
    return [];
  }
  getBoundingClientRect() {
    const rects = this.getClientRects();
    if (rects.length > 0) return rects[0];
    return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
}

class UxSelection {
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
    const r = new UxRange();
    r.setStart(n, o);
    r.collapse(true);
    this._r = [r];
  }
}

class UxDocument extends UxNode {
  constructor() {
    super(9);
    this.documentElement = new UxElement('html', this);
    this.documentElement.parentNode = this;
    this.body = new UxElement('body', this);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
    this._selection = new UxSelection();
    this._execMode = 'normal'; // 'normal' | 'noop_true' | 'disabled'
  }
  createElement(t) {
    return new UxElement(t, this);
  }
  createTextNode(t) {
    return new UxText(t);
  }
  createRange() {
    return new UxRange();
  }
  getSelection() {
    return this._selection;
  }
  getElementById(id) {
    return this.documentElement.querySelector('#' + id);
  }
  execCommand(cmd, _, val) {
    if (cmd !== 'insertText') return false;
    if (this._execMode === 'disabled') return false;
    if (this._execMode === 'noop_true') return true;
    const sel = this._selection;
    if (!sel.rangeCount) return false;
    const rg = sel.getRangeAt(0);
    if (rg.startContainer && rg.startContainer.nodeType === 3 && rg.startContainer === rg.endContainer) {
      const tn = rg.startContainer;
      const before = tn.data.slice(0, rg.startOffset);
      tn.data = before + String(val) + tn.data.slice(rg.endOffset);
      sel.collapse(tn, before.length + String(val).length);
      return true;
    }
    return false;
  }
}

async function run() {
  const sources = loadSourcesAndCheck(ROOT, [
    'languages.js',
    'settings.js',
    'engine.js',
    'emoji.js',
    'background.js',
    'content.js'
  ]);

  const storageData = { ...require('./helpers/disclosure').accepted(),
    popupLayout: 'ghost',
    insertSpaceAfterAccept: true,
    showAutocorrectToast: true,
    toastDurationMs: 1200,
    autocorrectTypos: true,
    autocorrectLayout: true,
    bigramSuggestions: true,
    selectionToolbarEnabled: true,
    backspaceUndoEnabled: true
  };
  const storageListeners = [];
  const bgMessageListeners = [];
  let delayNextAutocorrectMs = 0;

  function makeChrome(isBg) {
    return {
      runtime: {
        lastError: null,
        getURL: (r) => r === '' ? EXTENSION_BASE : path.join(ROOT, r),
        onMessage: { addListener: (fn) => { if (isBg) bgMessageListeners.push(fn); } },
        onInstalled: { addListener() {} },
        sendMessage(msg, cb, senderOverride) {
          msg = require('./helpers/disclosure').editorMessage(storageData, msg);
          return new Promise((resolve) => {
            let settled = false;
            const finish = (resp) => {
              if (settled) return;
              settled = true;
              const deliver = () => {
                const out = clone(resp);
                if (typeof cb === 'function') cb(out);
                resolve(out);
              };
              if (!isBg && msg && msg.type === 'T9_AUTOCORRECT' && delayNextAutocorrectMs > 0) {
                const waitMs = delayNextAutocorrectMs;
                delayNextAutocorrectMs = 0;
                setTimeout(deliver, waitMs);
              } else {
                deliver();
              }
            };
            for (const fn of bgMessageListeners) {
              fn(msg, senderOverride || {}, finish);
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
          }
        },
        onChanged: { addListener: (fn) => storageListeners.push(fn) }
      }
    };
  }

  const bgObj = {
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
      for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), bgCtx, { filename: f });
    }
  };
  bgObj.globalThis = bgObj;
  bgObj.self = bgObj;
  const bgCtx = vm.createContext(bgObj);
  vm.runInContext(sources['background.js'], bgCtx, { filename: 'background.js' });

  const doc = new UxDocument();
  const winListeners = {};
  const win = {
    location: { hostname: 'chat.example.com', protocol: 'https:' },
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    getSelection: () => doc.getSelection(),
    getComputedStyle: (el) =>
      (el && el._computedStyle) || {
        fontFamily: 'sans-serif',
        fontSize: '14px',
        fontWeight: '400',
        fontStyle: 'normal',
        letterSpacing: 'normal',
        lineHeight: '20px',
        color: '#111111'
      },
    addEventListener(t, fn) {
      if (!winListeners[t]) winListeners[t] = [];
      winListeners[t].push(fn);
    },
    dispatchWindowEvent(ev) {
      for (const fn of [...(winListeners[ev.type] || [])]) {
        fn.call(win, ev);
      }
    },
    matchMedia: () => ({ matches: false })
  };

  let nextRafId = 1;
  const rafTimers = new Map();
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
    requestAnimationFrame: (fn) => {
      const id = nextRafId++;
      const t = setTimeout(() => {
        rafTimers.delete(id);
        fn();
      }, 0);
      rafTimers.set(id, t);
      return id;
    },
    cancelAnimationFrame: (id) => {
      const t = rafTimers.get(id);
      if (t) {
        clearTimeout(t);
        rafTimers.delete(id);
      }
    },
    document: doc,
    window: win,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    Element: UxElement,
    HTMLElement: UxElement,
    HTMLInputElement: UxElement,
    HTMLTextAreaElement: UxElement,
    Event: UxEvent,
    InputEvent: UxEvent,
    KeyboardEvent: UxEvent,
    MouseEvent: UxEvent,
    chrome: makeChrome(false)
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

  // Warm up engine dictionaries cleanly before assertions.
  await ctObj.chrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  const ta = doc.createElement('textarea');
  doc.body.appendChild(ta);
  ta.focus();
  await tick(25);

  const getShadow = () => {
    const host = doc.getElementById('ru-t9-extension-host');
    return host && host.shadowRoot ? host.shadowRoot : null;
  };
  const getPopup = () => {
    const sr = getShadow();
    return sr ? sr.querySelector('.t9-popup') : null;
  };
  const isPopupOpen = () => {
    const p = getPopup();
    return Boolean(p && p.classList.contains('is-open'));
  };
  const getWords = () => {
    const sr = getShadow();
    return sr ? Array.from(sr.querySelectorAll('.t9-word')).map((el) => visualText(el)) : [];
  };
  const getToast = () => {
    const sr = getShadow();
    return sr ? sr.querySelector('.t9-toast') : null;
  };
  const getSelToolbar = () => {
    const sr = getShadow();
    return sr ? sr.querySelector('.t9-sel-toolbar') : null;
  };

  // 1. Scroll resilience: internal scroll keeps popup & pendingAutoTrigger; external scroll hides popup but preserves focused in-flight autocorrect
  {
    ta.focus();
    ta.value = 'прив';
    ta.setSelectionRange(4, 4);
    ta.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: 'в' }));
    await waitUntil(() => isPopupOpen() && getWords().some((w) => w.startsWith('прив')), 800);
    assert(getPopup() && getPopup().classList.contains('is-open'), 'Popup must open before internal scroll test');

    // Simulate fast typing: change value from "прив" -> "првиет" and immediately press Space
    // before T9_QUERY resolves so Space uses the async pendingAutoTrigger path.
    ta.value = 'првиет';
    ta.setSelectionRange(6, 6);
    ta.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: 'т' }));

    // Trigger space with delayed autocorrect response, then scroll INSIDE <textarea>
    delayNextAutocorrectMs = 55;
    const kdSpace = new UxEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    ta.dispatchEvent(kdSpace);
    assert(!kdSpace.defaultPrevented, 'Async pendingAutoTrigger path should let space enter field');
    ta.value = 'првиет ';
    ta.setSelectionRange(7, 7);
    ta.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));

    // Re-open or keep popup scenario + internal scroll right while pendingAutoTrigger is live
    win.dispatchWindowEvent(
      new UxEvent('scroll', {
        target: ta,
        composedPath: [ta, doc.body, doc.documentElement, doc, win]
      })
    );
    await waitUntil(() => ta.value === 'привет ', 800);
    assert.strictEqual(
      ta.value,
      'привет ',
      `Internal textarea scroll must NOT cancel pending autocorrect: got "${ta.value}"`
    );

    // Verify popup stays open across internal <textarea> scroll too
    ta.value = 'прогр';
    ta.setSelectionRange(5, 5);
    ta.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: 'р' }));
    await waitUntil(() => isPopupOpen() && getWords().some((w) => w.startsWith('прогр')), 800);
    assert(getPopup().classList.contains('is-open'), 'Popup must be open before internal scroll check');
    win.dispatchWindowEvent(
      new UxEvent('scroll', {
        target: ta,
        composedPath: [ta, doc.body, doc.documentElement, doc, win]
      })
    );
    await tick(20);
    assert(getPopup().classList.contains('is-open'), 'Internal scroll must keep popup open');

    // External window scroll: hides popup immediately, yet focused in-flight autocorrect still lands
    ta.value = 'првиет';
    ta.setSelectionRange(6, 6);
    delayNextAutocorrectMs = 55;
    ta.dispatchEvent(new UxEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    ta.value = 'првиет ';
    ta.setSelectionRange(7, 7);
    ta.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
    win.dispatchWindowEvent(new UxEvent('scroll', { target: doc, composedPath: [doc, win] }));
    assert(!getPopup().classList.contains('is-open'), 'External scroll must close popup');
    await waitUntil(() => ta.value === 'привет ', 800);
    assert.strictEqual(
      ta.value,
      'привет ',
      `External scroll while field stays focused must preserve pending autocorrect: got "${ta.value}"`
    );
    console.log('✓ Scroll resilience (internal reposition + preserved focused autocorrect) passed');
  }

  // 2. Modern rich-text editor hardening: execCommand noop->beforeinput, beforeinput insertText, ZWSP prevWord, NBSP snippet/token
  {
    // 2a. execCommand returning true without modifying DOM + Lexical beforeinput insertText
    const ceLex = doc.createElement('div');
    ceLex.setAttribute('contenteditable', 'true');
    doc.body.appendChild(ceLex);
    const lexTn = doc.createTextNode('прив');
    ceLex.appendChild(lexTn);
    ceLex.focus();
    doc.getSelection().collapse(lexTn, lexTn.data.length);
    doc._execMode = 'noop_true';

    let insertReplacementSeen = false;
    let insertTextHandled = false;
    ceLex.addEventListener('beforeinput', (ev) => {
      if (ev.inputType === 'insertReplacementText') {
        insertReplacementSeen = true;
        return; // Lexical/Slate ignores insertReplacementText and handles insertText
      }
      if (ev.inputType === 'insertText') {
        insertTextHandled = true;
        ev.preventDefault();
        lexTn.data = ev.data;
        doc.getSelection().collapse(lexTn, lexTn.data.length);
      }
    });

    // Without a measurable caret, the editor's own box isn't a safe anchor.
    ceLex.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: 'в' }));
    await tick(100);
    assert(!isPopupOpen(), 'Do not render Ghost at the field origin without a caret rectangle');
    lexTn._clientRect = {left: 80, right: 80, top: 34, bottom: 54, width: 0, height: 20};
    ceLex.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: 'в' }));
    await waitUntil(() => isPopupOpen() && getWords().some((w) => w.startsWith('прив')), 800);
    assert(getPopup().classList.contains('is-open'), 'Popup must open in Lexical CE');
    ceLex.dispatchEvent(new UxEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    assert(insertReplacementSeen, 'execCommand no-op true must fall through to beforeinput');
    assert(insertTextHandled, 'Fallback beforeinput insertText must handle Lexical/Slate editors');
    assert(lexTn.data.startsWith('прив'), `Expected completion replacement in Lexical CE, got "${lexTn.data}"`);
    doc._execMode = 'normal';

    // 2b. Zero-width markers (\u200B) scattered across inline spans must not truncate prevWord/prev2Word
    const ceZw = doc.createElement('div');
    ceZw.setAttribute('contenteditable', 'true');
    const s1 = doc.createElement('span');
    s1.appendChild(doc.createTextNode('на'));
    const sZ1 = doc.createElement('span');
    sZ1.appendChild(doc.createTextNode('\u200B \u200B'));
    const s2 = doc.createElement('span');
    s2.appendChild(doc.createTextNode('самом'));
    const sZ2 = doc.createElement('span');
    sZ2.appendChild(doc.createTextNode('\u200B \u200B'));
    const s3 = doc.createElement('span');
    const s3Text = doc.createTextNode('\u200Bдеде');
    // This case tests token/context extraction with a visible caret. Unlike
    // the intentional no-caret case above, give the mock a real layout rect.
    s3Text._clientRect = {left: 80, right: 80, top: 34, bottom: 54, width: 0, height: 20};
    s3.appendChild(s3Text);
    ceZw.appendChild(s1);
    ceZw.appendChild(sZ1);
    ceZw.appendChild(s2);
    ceZw.appendChild(sZ2);
    ceZw.appendChild(s3);
    doc.body.appendChild(ceZw);
    ceZw.focus();
    doc.getSelection().collapse(s3Text, s3Text.data.length);
    ceZw.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: 'е' }));
    await waitUntil(() => Array.from(getShadow().querySelectorAll('.t9-word')).some((el) => visualText(el) === 'деле'), 800);
    // "на самом деде" -> trigram context should suggest "деле" even with \u200B separators!
    const itemsText = Array.from(getShadow().querySelectorAll('.t9-word')).map((el) => visualText(el));
    assert(
      itemsText.includes('деле'),
      `ZWSP separators must not truncate prevWord/prev2Word context (got: ${JSON.stringify(itemsText)})`
    );

    // 2c. &nbsp; (\u00A0) in contenteditable does not break token detection
    const ceNbsp = doc.createElement('div');
    ceNbsp.setAttribute('contenteditable', 'true');
    const nbspTn = doc.createTextNode('привет\u00A0кск');
    nbspTn._clientRect = {left: 80, right: 80, top: 34, bottom: 54, width: 0, height: 20};
    ceNbsp.appendChild(nbspTn);
    doc.body.appendChild(ceNbsp);
    ceNbsp.focus();
    doc.getSelection().collapse(nbspTn, nbspTn.data.length);
    ceNbsp.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: 'к' }));
    await waitUntil(() => Array.from(getShadow().querySelectorAll('.t9-word')).some((el) => visualText(el) === 'как'), 800);
    const nbspItems = Array.from(getShadow().querySelectorAll('.t9-word')).map((el) => visualText(el));
    assert(
      nbspItems.includes('как'),
      `NBSP preceding token should still resolve "кск" -> "как" (got: ${JSON.stringify(nbspItems)})`
    );
    console.log('✓ Modern rich-text hardening (execCommand no-op, beforeinput insertText, ZWSP context, NBSP) passed');
  }

  // 3. ContentEditable Toast Undo after continued typing
  {
    const ceUndo = doc.createElement('div');
    ceUndo.setAttribute('contenteditable', 'true');
    const uTn = doc.createTextNode('првиет');
    ceUndo.appendChild(uTn);
    doc.body.appendChild(ceUndo);
    ceUndo.focus();
    doc.getSelection().collapse(uTn, uTn.data.length);
    ceUndo.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: 'т' }));
    await waitUntil(() => isPopupOpen() && getWords().includes('привет'), 800);

    const kdSp = new UxEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    ceUndo.dispatchEvent(kdSp);
    if (!kdSp.defaultPrevented) {
      uTn.data += ' ';
      doc.getSelection().collapse(uTn, uTn.data.length);
      ceUndo.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
    }
    await waitUntil(() => uTn.data === 'привет ', 800);
    assert.strictEqual(uTn.data, 'привет ', `Expected CE autocorrect "привет ", got "${uTn.data}"`);

    // User keeps typing "мир" right after autocorrect, then clicks Toast Undo
    uTn.data += 'мир';
    doc.getSelection().collapse(uTn, uTn.data.length);
    const toast = getToast();
    assert(toast && toast.classList.contains('is-visible'), 'Autocorrect toast must be visible');
    const undoBtn = toast.querySelector('.t9-toast-undo');
    undoBtn.click();
    await tick(30);
    assert.strictEqual(
      uTn.data,
      'првиет мир',
      `Toast Undo in CE must restore "првиет " while preserving newly typed "мир", got "${uTn.data}"`
    );
    console.log('✓ ContentEditable Toast Undo after continued typing passed');
  }

  // 4. IME compositionend support
  {
    const inpIme = doc.createElement('input');
    inpIme.type = 'text';
    doc.body.appendChild(inpIme);
    inpIme.focus();
    inpIme.value = 'прогр';
    inpIme.setSelectionRange(5, 5);
    inpIme.dispatchEvent(new UxEvent('input', { bubbles: true, isComposing: true, data: 'р' }));
    await tick(60);
    assert(!getPopup().classList.contains('is-open'), 'Composing input must not open popup prematurely');

    inpIme.dispatchEvent(new UxEvent('compositionend', { bubbles: true, data: 'прогр' }));
    await waitUntil(() => isPopupOpen() && getWords().some((w) => w.startsWith('прогр')), 800);
    assert(getPopup().classList.contains('is-open'), 'compositionend must refresh and open popup');
    console.log('✓ IME compositionend popup trigger passed');
  }

  // 5. Shadow DOM contenteditable caret positioning + heading ghost typography sync
  {
    const srHost = doc.createElement('div');
    doc.body.appendChild(srHost);
    const customSr = srHost.attachShadow({ mode: 'open' });
    const ceInSr = doc.createElement('div');
    ceInSr.setAttribute('contenteditable', 'true');
    ceInSr._rect = { left: 10, top: 10, right: 500, bottom: 200, width: 490, height: 190 };
    const h2 = doc.createElement('h2');
    h2._computedStyle = {
      fontFamily: 'Georgia, serif',
      fontSize: '24px',
      fontWeight: '700',
      fontStyle: 'italic',
      letterSpacing: '0.5px',
      lineHeight: '30px',
      color: '#223344'
    };
    const h2Text = doc.createTextNode('прив');
    h2Text._clientRect = { left: 140, right: 210, top: 68, bottom: 98, width: 70, height: 30 };
    h2.appendChild(h2Text);
    ceInSr.appendChild(h2);
    customSr.appendChild(ceInSr);

    ceInSr.focus();
    customSr.getSelection().collapse(h2Text, h2Text.data.length);
    ceInSr.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: 'в' }));
    await waitUntil(() => isPopupOpen() && getWords().some((w) => w.startsWith('прив')), 800);

    const popup = getPopup();
    assert(popup.classList.contains('is-open'), 'Shadow DOM CE must open popup');
    assert.strictEqual(popup.getAttribute('data-ghost-mode'), 'inline', 'Prefix completion in Shadow CE should use inline ghost');
    assert.strictEqual(popup.style.top, '68px', `Popup top must align to Shadow DOM caret rect (68px), got "${popup.style.top}"`);
    assert.strictEqual(popup.style.left, '140px', `Popup left must align to Shadow DOM caret rect (140px), got "${popup.style.left}"`);
    assert.strictEqual(popup.style.getPropertyValue('--t9-ghost-size'), '24px', 'Ghost font size must match <h2>');
    assert.strictEqual(popup.style.getPropertyValue('--t9-ghost-weight'), '700', 'Ghost font weight must match <h2>');
    console.log('✓ Shadow DOM caret positioning & <h2> ghost typography sync passed');
  }

  // 6. Inline Ghost UX: ArrowRight accept + ArrowRight mid-line guard + ArrowDown counter badge (2/N)
  {
    const inpGhost = doc.createElement('input');
    inpGhost.type = 'text';
    doc.body.appendChild(inpGhost);
    inpGhost.focus();
    inpGhost.value = 'прогр';
    inpGhost.setSelectionRange(5, 5);
    inpGhost.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: 'р' }));
    await waitUntil(() => isPopupOpen() && getWords().some((w) => w.startsWith('прогр')), 800);

    const popup = getPopup();
    assert(popup.classList.contains('is-open'));
    assert.strictEqual(popup.getAttribute('data-ghost-mode'), 'inline');

    // ArrowDown -> moves to index 1 and updates badge with "2/N"
    const activeBefore = popup.querySelectorAll('.t9-item').find((x) => x.classList.contains('is-active'));
    const beforeBadge = activeBefore.querySelector('.t9-badge').textContent;
    assert(!beforeBadge.includes('/'), `First ghost item should stay minimal without 1/N counter, got "${beforeBadge}"`);
    inpGhost.dispatchEvent(new UxEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    const activeAfterDown = popup.querySelectorAll('.t9-item').find((x) => x.classList.contains('is-active'));
    const secondWord = visualText(activeAfterDown.querySelector('.t9-word'));
    const secondBadge = activeAfterDown.querySelector('.t9-badge').textContent;
    assert(secondBadge.startsWith('2/'), `Active ghost badge on index 1 must show "2/N", got "${secondBadge}"`);

    // ArrowRight at end of line accepts the active inline ghost word
    const kdRight = new UxEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    inpGhost.dispatchEvent(kdRight);
    assert(kdRight.defaultPrevented, 'ArrowRight in inline ghost at end of line must accept suggestion');
    assert.strictEqual(inpGhost.value, `${secondWord} `, `ArrowRight must insert "${secondWord} ", got "${inpGhost.value}"`);

    // Mid-line ArrowRight must NOT accept (let normal caret movement happen)
    inpGhost.value = 'прогр дальше';
    inpGhost.setSelectionRange(5, 5);
    inpGhost.dispatchEvent(new UxEvent('input', { bubbles: true, inputType: 'insertText', data: 'р' }));
    await waitUntil(() => isPopupOpen() && getWords().some((w) => w.startsWith('прогр')), 800);
    assert(popup.classList.contains('is-open'));
    assert.strictEqual(popup.getAttribute('data-ghost-mode'), 'chip', 'Text after caret on line forces chip mode');
    const kdRightMid = new UxEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    inpGhost.dispatchEvent(kdRightMid);
    assert(!kdRightMid.defaultPrevented, 'ArrowRight must NOT accept when not in inline ghost mode / text follows caret');
    console.log('✓ Inline Ghost ArrowRight accept, mid-line guard & 2/N badge counter passed');
  }

  // 7. Multi-word Alt+R (5 words) in contenteditable + drag-select mouseup outside input border
  {
    const cePhrase = doc.createElement('div');
    cePhrase.setAttribute('contenteditable', 'true');
    const pTn = doc.createTextNode('ghbdtn rfr ltkf xnj yjdjuj');
    cePhrase.appendChild(pTn);
    doc.body.appendChild(cePhrase);
    cePhrase.focus();
    doc.getSelection().collapse(pTn, pTn.data.length);

    cePhrase.dispatchEvent(new UxEvent('keydown', { key: 'r', altKey: true, bubbles: true, cancelable: true }));
    await waitUntil(() => pTn.data !== 'ghbdtn rfr ltkf xnj yjdjuj', 800);
    assert.strictEqual(
      pTn.data,
      'привет как дела что нового',
      `5-word Alt+R in CE must convert whole phrase, got "${pTn.data}"`
    );

    // Drag-select mouseup ending outside <input> (e.g. on document.body) still opens Selection Toolbar
    const inpSel = doc.createElement('input');
    inpSel.type = 'text';
    doc.body.appendChild(inpSel);
    inpSel.focus();
    inpSel.value = 'ghbdtn vbh';
    inpSel.setSelectionRange(0, inpSel.value.length);
    doc.body.dispatchEvent(new UxEvent('mouseup', { bubbles: true }));
    await waitUntil(() => Boolean(getSelToolbar() && getSelToolbar().classList.contains('is-open')), 800);
    assert(
      getSelToolbar().classList.contains('is-open'),
      'Drag-select mouseup on document.body while <input> has active selection must open Selection Toolbar'
    );
    console.log('✓ 5-word Alt+R in CE & outside-border mouseup Selection Toolbar passed');
  }

  console.log('\nALL EDITOR UX HARDENING TESTS PASSED');
}

run().catch((err) => {
  console.error('EDITOR UX HARDENING TEST FAILED:', err);
  process.exitCode = 1;
});
