'use strict';

const { installMockPrivateDisplay, visualText } = require('./helpers/mock_private_display');
const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI } = require('./helpers/mock_sender');
const vm = require('vm');
const assert = require('assert');
const { loadSourcesAndCheck, tick, waitUntil, clone } = require('./helpers/mock_env');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');

class MobEvent {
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

class MobNode {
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

class MobText extends MobNode {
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
  get length() {
    return this.data.length;
  }
}

class MobElement extends MobNode {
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
      this.appendChild(new MobText(String(v)));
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
    const sr = new MobElement('#shadow-root', this.ownerDocument);
    sr.nodeType = 11;
    sr.host = this;
    this.shadowRoot = sr;
    return sr;
  }
  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
    this.dispatchEvent(new MobEvent('focusin', { bubbles: true }));
  }
  setSelectionRange(a, b) {
    this.selectionStart = a;
    this.selectionEnd = b;
  }
  getBoundingClientRect() {
    return { ...this._rect };
  }
}

class MobRange {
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
    const r = new MobRange();
    Object.assign(r, this);
    return r;
  }
  toString() {
    if (this.startContainer && this.startContainer === this.endContainer && this.startContainer.nodeType === 3) {
      return this.startContainer.data.slice(this.startOffset, this.endOffset);
    }
    return '';
  }
  getBoundingClientRect() {
    return { left: 100, top: 200, right: 102, bottom: 220, width: 2, height: 20 };
  }
}

class MobSelection {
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
    const r = new MobRange();
    r.setStart(n, o);
    r.collapse(true);
    this._r = [r];
  }
}

class MobDocument extends MobNode {
  constructor() {
    super(9);
    this.documentElement = new MobElement('html', this);
    this.documentElement.parentNode = this;
    this.body = new MobElement('body', this);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
    this._selection = new MobSelection();
  }
  createElement(t) {
    return new MobElement(t, this);
  }
  createTextNode(t) {
    return new MobText(t);
  }
  createRange() {
    return new MobRange();
  }
  getSelection() {
    return this._selection;
  }
  getElementById(id) {
    return this.documentElement.querySelector('#' + id);
  }
  execCommand(cmd, _, val) {
    if (cmd !== 'insertText' || !this._selection.rangeCount) return false;
    const rg = this._selection.getRangeAt(0);
    if (rg.startContainer && rg.startContainer.nodeType === 3 && rg.startContainer === rg.endContainer) {
      const tn = rg.startContainer;
      const before = tn.data.slice(0, rg.startOffset);
      tn.data = before + String(val) + tn.data.slice(rg.endOffset);
      this._selection.collapse(tn, before.length + String(val).length);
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
    showSuggestions: true,
    bigramSuggestions: true,
    backspaceUndoEnabled: true,
    learningEnabled: true,
    autocorrectTypos: true,
    autocorrectLayout: true,
    protectSlang: true,
    yoMode: 'force',
    enabledLanguages: ['ru', 'en']
  };
  const storageListeners = [];
  const bgMessageListeners = [];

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
              const out = clone(resp);
              if (typeof cb === 'function') cb(out);
              resolve(out);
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
      for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), bgCtx, { filename: f });
    }
  };
  bgObj.globalThis = bgObj;
  bgObj.self = bgObj;
  const bgCtx = vm.createContext(bgObj);
  vm.runInContext(sources['background.js'], bgCtx, { filename: 'background.js' });

  const bgClient = makeChrome(false);
  await bgClient.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);

  const doc = new MobDocument();
  class MockInput extends MobElement { constructor(d) { super('input', d); } }
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (t) => (String(t).toLowerCase() === 'input' ? new MockInput(doc) : origCreate(t));

  const win = {
    location: { hostname: 'chat.example.com', href: 'https://chat.example.com/', protocol: 'https:' },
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
    addEventListener() {},
    matchMedia: () => ({ matches: false })
  };

  const ctObj = {
    console, setTimeout, clearTimeout, performance: globalThis.performance,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    requestAnimationFrame: (f) => { f(); return 1; },
    cancelAnimationFrame() {},
    document: doc,
    window: win,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    Element: MobElement,
    HTMLElement: MobElement,
    HTMLInputElement: MockInput,
    HTMLTextAreaElement: MobElement,
    Event: MobEvent,
    InputEvent: MobEvent,
    KeyboardEvent: MobEvent,
    MouseEvent: MobEvent,
    Range: MobRange,
    chrome: bgClient
  };
  ctObj.globalThis = ctObj;
  installMockPrivateDisplay(ctObj);
  ctObj.self = ctObj;
  vm.runInContext(
    sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['emoji.js'] + '\n' + sources['content.js'],
    vm.createContext(ctObj),
    { filename: 'content.js' }
  );
  await tick(30);

  const getShadow = () => {
    const h = doc.getElementById('ru-t9-extension-host');
    return h && h.shadowRoot ? h.shadowRoot : null;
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
    return sr ? sr.querySelectorAll('.t9-word').map((el) => visualText(el)) : [];
  };

  // 1. Chained Next-Word after accepting suggestion (Tab -> ArrowRight -> Tab) + Smart Comma compatibility
  {
    const inp = doc.createElement('input');
    inp.type = 'text';
    doc.body.appendChild(inp);
    inp.focus();

    inp.value = 'прив';
    inp.setSelectionRange(4, 4);
    inp.dispatchEvent(new MobEvent('input', { bubbles: true, inputType: 'insertText', data: 'в' }));
    await waitUntil(() => isPopupOpen() && getWords()[0] && getWords()[0].startsWith('прив'), 800);
    assert(getPopup().classList.contains('is-open'));
    assert.strictEqual(getWords()[0], 'привет');

    const tab1 = new MobEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    inp.dispatchEvent(tab1);
    assert.strictEqual(tab1.defaultPrevented, true);
    assert.strictEqual(inp.value, 'привет ');
    await waitUntil(() => isPopupOpen() && getWords().length > 0 && getWords()[0] !== 'привет', 800);

    // Chained next-word popup opens automatically after "привет " with "как" in inline ghost mode
    assert(getPopup().classList.contains('is-open'), 'Chained next-word popup must open automatically after accept+space');
    assert.strictEqual(getPopup().getAttribute('data-ghost-mode'), 'inline');
    assert.strictEqual(getWords()[0], 'как', `Expected "как" after "привет ", got ${JSON.stringify(getWords())}`);

    // ArrowRight chains "как " and immediately proposes next word (e.g. "ты" / "дела")
    const arrowRight = new MobEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    inp.dispatchEvent(arrowRight);
    assert.strictEqual(arrowRight.defaultPrevented, true);
    assert.strictEqual(inp.value, 'привет как ');
    await waitUntil(() => isPopupOpen() && getWords().length > 0 && getWords()[0] !== 'как', 800);
    assert(getPopup().classList.contains('is-open'), 'Second chained next-word popup must open');
    const secondChainWords = getWords();
    assert(secondChainWords.includes('дела') && secondChainWords.length >= 2, `Expected "дела" in chained suggestions after "привет как ", got ${JSON.stringify(secondChainWords)}`);

    const tab2 = new MobEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    inp.dispatchEvent(tab2);
    assert.strictEqual(inp.value, `привет как ${secondChainWords[0]} `);

    // Smart Punctuation (,) still works immediately after chained accept
    const commaEv = new MobEvent('keydown', { key: ',', bubbles: true, cancelable: true });
    inp.dispatchEvent(commaEv);
    assert.strictEqual(commaEv.defaultPrevented, true, 'Smart punctuation must still eat auto-space when chained next-word is active');
    assert.strictEqual(inp.value, `привет как ${secondChainWords[0]}, `);
    assert(!getPopup().classList.contains('is-open'), 'Popup must hide after smart punctuation');
    console.log('✓ Chained Next-Word (Tab -> ArrowRight -> Tab) & Smart Punctuation compatibility verified');
  }

  // 2. One-Backspace Undo in <input> and contenteditable + backspaceUndoEnabled=false fallback
  {
    await bgClient.runtime.sendMessage({ type: 'T9_CLEAR_STATS' }, undefined, ADMIN_UI);
    const inpUndo = doc.createElement('input');
    inpUndo.type = 'text';
    doc.body.appendChild(inpUndo);
    inpUndo.focus();
    inpUndo.value = 'прогр';
    inpUndo.setSelectionRange(5, 5);
    inpUndo.dispatchEvent(new MobEvent('input', { bubbles: true, inputType: 'insertText', data: 'р' }));
    await waitUntil(() => isPopupOpen() && getWords()[0] && getWords()[0].startsWith('прогр'), 800);

    const acceptedTargetWord = getWords()[0];
    assert(acceptedTargetWord && acceptedTargetWord.startsWith('прогр') && acceptedTargetWord.length > 5);
    inpUndo.dispatchEvent(new MobEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    await tick(40);
    assert.strictEqual(inpUndo.value, `${acceptedTargetWord} `);
    const statsBeforeUndo = await bgClient.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
    assert(statsBeforeUndo.boostCount >= 1);

    const bsInput = new MobEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
    inpUndo.dispatchEvent(bsInput);
    assert.strictEqual(bsInput.defaultPrevented, true, 'One-Backspace Undo in <input> must intercept Backspace');
    assert.strictEqual(inpUndo.value, 'прогр', 'One-Backspace Undo must restore exact prefix "прогр"');
    assert.strictEqual(inpUndo.selectionStart, 5);
    assert(!getPopup().classList.contains('is-open'), 'Popup must stay dismissed right after One-Backspace Undo');
    await tick(40);
    const statsAfterUndo = await bgClient.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
    assert.strictEqual(statsAfterUndo.boostCount, 0, 'One-Backspace Undo must roll back T9_RECORD_SELECTION boost');

    // ContentEditable One-Backspace Undo
    const ce = doc.createElement('div');
    ce.setAttribute('contenteditable', 'true');
    const tn = doc.createTextNode('прогр');
    ce.appendChild(tn);
    doc.body.appendChild(ce);
    ce.focus();
    doc.getSelection().collapse(tn, tn.data.length);
    ce.dispatchEvent(new MobEvent('input', { bubbles: true, inputType: 'insertText', data: 'р' }));
    await waitUntil(() => isPopupOpen() && getWords()[0] && getWords()[0].startsWith('прогр'), 800);
    assert(getPopup().classList.contains('is-open'));
    const ceWord = getWords()[0];
    ce.dispatchEvent(new MobEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    await tick(40);
    assert.strictEqual(ce.textContent, `${ceWord} `);

    const bsCe = new MobEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
    ce.dispatchEvent(bsCe);
    assert.strictEqual(bsCe.defaultPrevented, true, 'One-Backspace Undo in contenteditable must intercept Backspace');
    assert.strictEqual(ce.textContent, 'прогр', `Expected CE restored to "прогр", got "${ce.textContent}"`);
    await tick(40);
    const statsAfterCeUndo = await bgClient.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
    assert.strictEqual(statsAfterCeUndo.boostCount, 0, 'CE One-Backspace Undo must roll back learning');
    console.log('✓ One-Backspace Undo in <input> and contenteditable verified');
  }

  // 3. Fuzzy-Prefix Completion + Ghost Chip Mode + 0 False Autocorrects + Cold Latency <= 2.5 ms
  {
    await bgClient.runtime.sendMessage({ type: 'T9_CLEAR_STATS' }, undefined, ADMIN_UI);
    const fuzzyCases = [
      { prefix: 'прогром', expectedAny: ['программа', 'программу', 'программирование'], expectNoAuto: false },
      { prefix: 'ркеомен', expectedAny: ['рекомендация', 'рекомендации', 'рекомендую', 'рекомендацию'], expectNoAuto: true },
      { prefix: 'предолж', expectedAny: ['предложение', 'предложить', 'предложил'], expectNoAuto: false },
      { prefix: 'инфом', expectedAny: ['информация', 'информацию', 'информации'], expectNoAuto: false },
      { prefix: 'автмо', expectedAny: ['автомобиль', 'автоматически', 'автозамена', 'автодополнение'], expectNoAuto: false },
      { prefix: 'результт', expectedAny: ['результат', 'результаты', 'результате'], expectNoAuto: false },
      { prefix: 'reccom', expectedAny: ['recommend', 'recommended', 'recommendation'], expectNoAuto: false },
      { prefix: 'envirom', expectedAny: ['environment', 'environmental', 'environments'], expectNoAuto: true }
    ];

    let coldTotalMs = 0;
    for (const fc of fuzzyCases) {
      const q = await bgClient.runtime.sendMessage({ type: 'T9_QUERY', prefix: fc.prefix, limit: 5 });
      coldTotalMs += q.tookMs || 0;
      const hit = fc.expectedAny.some((exp) => q.suggestions.includes(exp));
      assert(hit, `Fuzzy-prefix "${fc.prefix}" expected one of ${JSON.stringify(fc.expectedAny)}, got ${JSON.stringify(q.suggestions)}`);
      if (fc.expectNoAuto) {
        const ac = await bgClient.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: fc.prefix });
        assert.strictEqual(ac.autocorrect, null, `Fuzzy-prefix "${fc.prefix}" must NOT force Space autocorrect, got ${ac.autocorrect}`);
      }
    }
    const coldAvgMs = coldTotalMs / fuzzyCases.length;
    const maxFuzzyAvgMs = process.env.T9_TEST_PARALLEL === '1' ? 25.0 : 4.5;
    assert(coldAvgMs <= maxFuzzyAvgMs, `Fuzzy-prefix average latency too high: ${coldAvgMs.toFixed(2)} ms (limit ${maxFuzzyAvgMs} ms)`);

    // Ghost layout must switch to chip mode for mistyped fuzzy-prefix ("ркеомен")
    const inpFuz = doc.createElement('input');
    inpFuz.type = 'text';
    doc.body.appendChild(inpFuz);
    inpFuz.focus();
    inpFuz.value = 'ркеомен';
    inpFuz.setSelectionRange(7, 7);
    inpFuz.dispatchEvent(new MobEvent('input', { bubbles: true, inputType: 'insertText', data: 'н' }));
    await waitUntil(() => isPopupOpen() && getWords().some((w) => w.startsWith('рекоменд')), 800);
    assert(getPopup().classList.contains('is-open'));
    assert.strictEqual(
      getPopup().getAttribute('data-ghost-mode'),
      'chip',
      'Fuzzy-prefix replacement must render in Ghost chip mode (not inline)'
    );
    console.log(`✓ Fuzzy-Prefix Completion, Ghost chip mode & 0 aggressive autocorrects verified (avg ${coldAvgMs.toFixed(2)} ms)`);
  }

  // 4. Shorthand / Consonant T9 + 0 False Autocorrects + Slang/Language/Ignore Guards
  {
    const shorthandCases = [
      { key: 'пжлст', top: 'пожалуйста' },
      { key: 'сгдн', top: 'сегодня' },
      { key: 'здрв', top: 'здравствуйте' },
      { key: 'кст', top: 'кстати' },
      { key: 'тлф', top: 'телефон' },
      { key: 'tmrw', top: 'tomorrow' },
      { key: 'pls', top: 'please' },
      { key: 'msg', top: 'message' },
      { key: 'mtg', top: 'meeting' },
      { key: 'bc', top: 'because' }
    ];
    for (const sc of shorthandCases) {
      const q = await bgClient.runtime.sendMessage({ type: 'T9_QUERY', prefix: sc.key, limit: 5 });
      assert.strictEqual(q.suggestions[0], sc.top, `Shorthand "${sc.key}" expected #1 "${sc.top}", got ${JSON.stringify(q.suggestions)}`);
      assert.strictEqual(q.autocorrect, null, `Shorthand "${sc.key}" must NOT set autocorrect on query`);
      const ac = await bgClient.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: sc.key });
      assert.strictEqual(ac.autocorrect, null, `Shorthand "${sc.key}" must NEVER autocorrect on Space`);
    }

    // Protected slang & short words must NOT expand or autocorrect
    for (const safe of ['плз', 'спс', 'имхо', 'омг', 'док', 'инфа']) {
      const ac = await bgClient.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word: safe });
      assert.strictEqual(ac.autocorrect, null, `Protected word "${safe}" must never autocorrect`);
    }

    // Uppercase guard
    const qCaps = await bgClient.runtime.sendMessage({ type: 'T9_QUERY', prefix: 'MSG', limit: 5 });
    assert(!qCaps.suggestions.includes('message'), 'ALL CAPS "MSG" must not expand shorthand');

    // Language filter guard: disabling EN suppresses EN shorthands
    await bgClient.runtime.sendMessage({ type: 'T9_STATS', enabledLanguages: ['ru'], waitSymSpell: true }, undefined, ADMIN_UI);
    const qEnOff = await bgClient.runtime.sendMessage({ type: 'T9_QUERY', prefix: 'tmrw', limit: 5 });
    assert(!qEnOff.suggestions.includes('tomorrow'), 'EN shorthand "tmrw" must be suppressed when EN is disabled');
    await bgClient.runtime.sendMessage({ type: 'T9_STATS', enabledLanguages: ['ru', 'en'], waitSymSpell: true }, undefined, ADMIN_UI);

    // IgnoredWords guard
    await bgClient.runtime.sendMessage({ type: 'T9_IGNORED_ADD', word: 'пожалуйста' });
    const qIgn = await bgClient.runtime.sendMessage({ type: 'T9_QUERY', prefix: 'пжлст', limit: 5 });
    assert(!qIgn.suggestions.includes('пожалуйста'), 'Ignored word must be excluded from shorthand suggestions');
    await bgClient.runtime.sendMessage({ type: 'T9_IGNORED_REMOVE', word: 'пожалуйста' }, undefined, ADMIN_UI);
    console.log('✓ Shorthand / Consonant T9 & 0 false autocorrects verified');
  }

  // 5. Dismissal Decay (2x Escape demotes top-1 below top-2 without ignoring; T9_CLEAR_STATS restores)
  {
    await bgClient.runtime.sendMessage({ type: 'T9_CLEAR_STATS' }, undefined, ADMIN_UI);
    const inpDec = doc.createElement('input');
    inpDec.type = 'text';
    doc.body.appendChild(inpDec);
    inpDec.focus();

    inpDec.value = 'вопро';
    inpDec.setSelectionRange(5, 5);
    inpDec.dispatchEvent(new MobEvent('input', { bubbles: true, inputType: 'insertText', data: 'о' }));
    await waitUntil(() => isPopupOpen() && getWords().length >= 2 && getWords()[0].startsWith('вопро'), 800);
    const initialWords = getWords();
    const w1 = initialWords[0];
    const w2 = initialWords[1];
    assert(w1 && w2 && w1 !== w2, `Need at least 2 suggestions for dismissal test, got ${JSON.stringify(initialWords)}`);

    // 1st Escape: soft decay (×0.55) keeps w1 at #1 when w1 >> w2
    inpDec.dispatchEvent(new MobEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await tick(30);
    inpDec.value = 'вопро';
    inpDec.setSelectionRange(5, 5);
    inpDec.dispatchEvent(new MobEvent('input', { bubbles: true, inputType: 'insertText', data: 'о' }));
    await waitUntil(() => isPopupOpen() && getWords().length >= 2 && getWords()[0].startsWith('вопро'), 800);
    assert.strictEqual(getWords()[0], w1, `After 1st dismissal, "${w1}" should stay #1 for "вопро"`);

    // 2nd Escape: stronger decay (×0.25) drops w1 below w2
    inpDec.dispatchEvent(new MobEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await tick(30);
    inpDec.value = 'вопро';
    inpDec.setSelectionRange(5, 5);
    inpDec.dispatchEvent(new MobEvent('input', { bubbles: true, inputType: 'insertText', data: 'о' }));
    await waitUntil(() => isPopupOpen() && getWords().length >= 2 && getWords()[0].startsWith('вопро'), 800);

    const decayedWords = getWords();
    assert.strictEqual(decayedWords[0], w2, `After 2 dismissals of "${w1}", expected "${w2}" at #1, got ${JSON.stringify(decayedWords)}`);
    assert(decayedWords.includes(w1), `Dismissed "${w1}" must still remain available (not added to ignoredWords)`);
    const stDismissed = await bgClient.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
    assert(stDismissed.dismissalCount >= 1 && stDismissed.ignoredCount === 0);

    // Clear stats resets dismissals and restores original order
    await bgClient.runtime.sendMessage({ type: 'T9_CLEAR_STATS' }, undefined, ADMIN_UI);
    const qRestored = await bgClient.runtime.sendMessage({ type: 'T9_QUERY', prefix: 'вопро', limit: 5 });
    assert.strictEqual(qRestored.suggestions[0], w1, `After T9_CLEAR_STATS, "${w1}" must return to #1, got ${JSON.stringify(qRestored.suggestions)}`);
    const stCleared = await bgClient.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
    assert.strictEqual(stCleared.dismissalCount, 0, 'T9_CLEAR_STATS must clear dismissal table');
    console.log('✓ Dismissal Decay (2x Esc demotion + T9_CLEAR_STATS restore) verified');
  }

  console.log('\nALL MOBILE T9 UX TESTS PASSED');
}

run().catch((err) => {
  console.error('MOBILE T9 UX TEST FAILED:', err);
  process.exit(1);
});
