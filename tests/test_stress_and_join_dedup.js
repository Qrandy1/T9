const { installMockPrivateDisplay } = require('./helpers/mock_private_display');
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
  composedPath() { return this.target ? [this.target] : []; }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this.propagationStopped = true; }
  stopImmediatePropagation() { this.immediatePropagationStopped = true; this.propagationStopped = true; }
}

class MockNode {
  constructor(nt) { this.nodeType = nt; this.parentNode = null; this.childNodes = []; this._listeners = {}; }
  get isConnected() { let c = this; while (c.parentNode || c.host) c = c.parentNode || c.host; return c.nodeType === 9; }
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.childNodes.push(c); return c; }
  removeChild(c) { const idx = this.childNodes.indexOf(c); if (idx !== -1) { this.childNodes.splice(idx, 1); c.parentNode = null; } return c; }
  contains(n) { let c = n; while (c) { if (c === this) return true; c = c.parentNode || c.host || null; } return false; }
  getRootNode() { let c = this; while (c.parentNode) c = c.parentNode; return c; }
  addEventListener(t, fn) { if (!this._listeners[t]) this._listeners[t] = []; this._listeners[t].push(fn); }
  dispatchEvent(ev) {
    const ch = []; let c = this;
    while (c) { ch.push(c); c = c.parentNode || c.host || null; }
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
  constructor(d = '') { super(3); this.data = String(d); }
  get nodeValue() { return this.data; }
  set nodeValue(v) { this.data = String(v); }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}

class MockElement extends MockNode {
  constructor(tag, doc) {
    super(1);
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.id = '';
    this.className = '';
    this._attrs = {};
    this.dataset = {};
    this.style = { setProperty() {}, removeProperty() {}, display: '' };
    this.value = '';
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.hidden = false;
    this.isContentEditable = false;
    this.classList = {
      _s: new Set(),
      add: (...a) => a.forEach((x) => this.classList._s.add(x)),
      remove: (...a) => a.forEach((x) => this.classList._s.delete(x)),
      toggle: (x, f) => {
        const next = f !== undefined ? Boolean(f) : !this.classList._s.has(x);
        if (next) this.classList._s.add(x); else this.classList._s.delete(x);
        return next;
      },
      contains: (x) => this.classList._s.has(x)
    };
  }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v) this.appendChild(new MockText(String(v))); }
  setAttribute(k, v) {
    const s = String(v);
    this._attrs[k] = s;
    if (k === 'id') this.id = s;
    if (k === 'class') this.className = s;
    if (k === 'contenteditable') this.isContentEditable = s === '' || s === 'true';
    if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = s;
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; }
  hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); }
  matches(sel) {
    return sel.split(',').some((s) => {
      s = s.trim();
      if (!s) return false;
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.startsWith('.')) return this.classList.contains(s.slice(1)) || this.className.split(/\s+/).includes(s.slice(1));
      return this.tagName.toLowerCase() === s.toLowerCase();
    });
  }
  closest() { return null; }
  querySelector(s) {
    for (const c of this.childNodes) {
      if (c.nodeType === 1) { if (c.matches(s)) return c; const f = c.querySelector(s); if (f) return f; }
    }
    return null;
  }
  querySelectorAll(s) {
    const out = [];
    for (const c of this.childNodes) {
      if (c.nodeType === 1) { if (c.matches(s)) out.push(c); out.push(...c.querySelectorAll(s)); }
    }
    return out;
  }
  attachShadow() { this.shadowRoot = new MockElement('shadow', this.ownerDocument); this.shadowRoot.host = this; return this.shadowRoot; }
  focus() { if (this.ownerDocument) this.ownerDocument.activeElement = this; this.dispatchEvent(new MockEvent('focusin', { bubbles: true })); }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  getBoundingClientRect() { return { left: 20, top: 20, right: 220, bottom: 50, width: 200, height: 30 }; }
}

class MockRange {
  constructor() { this.startContainer = null; this.startOffset = 0; this.endContainer = null; this.endOffset = 0; }
  get collapsed() { return this.startContainer === this.endContainer && this.startOffset === this.endOffset; }
  setStart(n, o) { this.startContainer = n; this.startOffset = o; }
  setEnd(n, o) { this.endContainer = n; this.endOffset = o; }
  collapse(toS) { if (toS) { this.endContainer = this.startContainer; this.endOffset = this.startOffset; } else { this.startContainer = this.endContainer; this.startOffset = this.endOffset; } }
  cloneRange() { const r = new MockRange(); Object.assign(r, this); return r; }
  toString() {
    return this.startContainer === this.endContainer && this.startContainer && this.startContainer.nodeType === 3
      ? this.startContainer.data.slice(this.startOffset, this.endOffset)
      : '';
  }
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
    this.documentElement.parentNode = this;
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.body);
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
  const storageData = { ...require('./helpers/disclosure').accepted(),
    autoCapitalize: false,
    smartRussianCommas: false,
    showAutocorrectToast: true,
    toastDurationMs: 2500,
    backspaceUndoEnabled: true
  };
  const storageListeners = [];
  const bgMessageListeners = [];
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  function makeChrome(isBg) {
    return {
      runtime: {
        lastError: null,
        getURL: (rel) => rel === '' ? EXTENSION_BASE : path.join(ROOT, rel),
        onMessage: { addListener: (fn) => { if (isBg) bgMessageListeners.push(fn); } },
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
            for (const fn of bgMessageListeners) {
              if (fn(msg, senderOverride || {}, finish) === true) handled = true;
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
            } else if (typeof keys === 'object' && !Array.isArray(keys)) {
              for (const k of Object.keys(keys)) out[k] = k in storageData ? clone(storageData[k]) : clone(keys[k]);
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

  const clientChrome = makeChrome(false);
  await clientChrome.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);

  const auto = (word, opts = {}) =>
    clientChrome.runtime.sendMessage({
      type: 'T9_AUTOCORRECT',
      word,
      allowTypos: true,
      allowLayout: true,
      yoMode: 'force',
      ...opts
    });

  // 1. Conversational Russian stress-audit cases (previously failing + core cases)
  const stressCases = [
    ['сначало', '', 'сначала'],
    ['вообщем', '', 'в общем'],
    ['вопщем', '', 'в общем'],
    ['вобщем', '', 'в общем'],
    ['полюбому', '', 'по-любому'],
    ['причом', '', 'причём'],
    ['врятли', '', 'вряд ли'],
    ['врядли', '', 'вряд ли'],
    ['всеравно', '', 'всё равно'],
    ['всеже', '', 'всё же'],
    ['тожесамое', '', 'то же самое'],
    ['втечении', '', 'в течение'],
    ['впринципе', '', 'в принципе'],
    ['вцелом', '', 'в целом'],
    ['какбудто', '', 'как будто'],
    ['изза', '', 'из-за'],
    ['както', '', 'как-то'],
    ['чемто', '', 'чем-то'],
    ['омжем', 'мы', 'можем'],
    ['поработаь', 'можем', 'поработать'],
    ['пукнт', 'хотя', 'пункт'],
    ['вдоме', '', 'в доме'] // Ensure real 1-char bigram splits still work!
  ];
  for (const [w, prev, exp] of stressCases) {
    const r = await auto(w, { prevWord: prev });
    assert.strictEqual(r.autocorrect, exp, `Stress case "${prev ? prev + ' ' : ''}${w}" expected "${exp}", got "${r.autocorrect}"`);
  }
  console.log('✓ All 22 conversational stress-audit cases passed (including сначало → сначала, вдоме → в доме)');

  // 2. Chat slang protections
  for (const slang of ['ваще', 'кст', 'пжлст', 'чот', 'прога', 'видос', 'сорян', 'здарова', 'прив', 'пон', 'спс', 'лан']) {
    const r = await auto(slang);
    assert.strictEqual(r.autocorrect, null, `Chat slang "${slang}" was wrongly fixed to "${r.autocorrect}"`);
  }
  console.log('✓ All 12 Russian chat slang protections passed');

  // 3. E2E content.js: Broken-space joins + Duplicate word collapse (<input> + Backspace Undo + contenteditable)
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
      getSelection: () => doc.getSelection(),
      getComputedStyle: () => ({ font: '15px sans-serif', lineHeight: '22px' }),
      addEventListener() {},
      matchMedia: () => ({ matches: false })
    },
    document: doc,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    Element: MockElement, HTMLElement: MockElement, HTMLInputElement: MockInput, HTMLTextAreaElement: MockInput,
    Event: MockEvent, CustomEvent: MockEvent, KeyboardEvent: MockEvent, InputEvent: MockEvent,
    Range: MockRange,
    chrome: clientChrome
  };
  ctObj.globalThis = ctObj;
  installMockPrivateDisplay(ctObj);
  vm.runInContext(
    sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['emoji.js'] + '\n' + sources['content.js'],
    vm.createContext(ctObj)
  );
  const tick = (ms = 35) => new Promise((r) => setTimeout(r, ms));
  await tick(45);

  const inp = doc.createElement('input');
  inp.type = 'text';
  doc.body.appendChild(inp);
  inp.focus();

  function typeCharSync(el, ch) {
    const kd = new MockEvent('keydown', { key: ch, bubbles: true, cancelable: true });
    el.dispatchEvent(kd);
    if (!kd.defaultPrevented) {
      const s = el.selectionStart;
      el.value = (el.value || '').slice(0, s) + ch + (el.value || '').slice(el.selectionEnd);
      el.setSelectionRange(s + 1, s + 1);
      el.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
    }
  }
  async function typeSentenceSpace(text) {
    inp.value = '';
    inp.setSelectionRange(0, 0);
    for (const ch of text) {
      typeCharSync(inp, ch);
      await tick(6);
    }
    typeCharSync(inp, ' ');
    await tick(35);
  }

  // Broken-space joins + Backspace undo
  await typeSentenceSpace('При вет');
  assert.strictEqual(inp.value, 'Привет ', 'Broken-space join must preserve title case');
  const bsJoin = new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
  inp.dispatchEvent(bsJoin);
  assert(bsJoin.defaultPrevented && inp.value === 'При вет ', `Backspace undo must restore "При вет ", got "${inp.value}"`);

  for (const [inpText, expected] of [
    ['по жалуйста', 'пожалуйста '],
    ['спа сибо', 'спасибо '],
    ['ко нечно', 'конечно '],
    ['се годня', 'сегодня '],
    ['нор мально', 'нормально '],
    ['хо рошо', 'хорошо '],
    // Safe non-joins:
    ['по этому', 'по этому '],
    ['при том', 'при том '],
    ['на дом', 'на дом '],
    ['в доме', 'в доме '],
    ['не могу', 'не могу '],
    ['без сил', 'без сил ']
  ]) {
    await typeSentenceSpace(inpText);
    assert.strictEqual(inp.value, expected, `Join test "${inpText}" expected "${expected}", got "${inp.value}"`);
  }
  console.log('✓ Broken-space word joins & safe non-join guards passed (including Backspace undo)');

  // Duplicate consecutive word collapse + intentional repeat guards
  await typeSentenceSpace('что что');
  assert.strictEqual(inp.value, 'что ');
  const bsDup = new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
  inp.dispatchEvent(bsDup);
  assert(bsDup.defaultPrevented && inp.value === 'что что ', 'Backspace undo must restore "что что "');

  for (const [inpText, expected] of [
    ['я я', 'я '],
    ['в в', 'в '],
    ['на на', 'на '],
    ['the the', 'the '],
    // Emphatic/intentional repeats preserved:
    ['да да', 'да да '],
    ['нет нет', 'нет нет '],
    ['очень очень', 'очень очень '],
    ['чуть чуть', 'чуть чуть '],
    ['ну ну', 'ну ну '],
    ['ха ха', 'ха ха '],
    ['that that', 'that that ']
  ]) {
    await typeSentenceSpace(inpText);
    assert.strictEqual(inp.value, expected, `Duplicate test "${inpText}" expected "${expected}", got "${inp.value}"`);
  }

  // Contenteditable check for replacePrevWord (join + dup)
  const ce = doc.createElement('div');
  ce.setAttribute('contenteditable', 'true');
  doc.body.appendChild(ce);
  const tn = doc.createTextNode('');
  ce.appendChild(tn);
  ce.focus();
  doc.getSelection().collapse(tn, 0);
  const typeCe = (str) => {
    for (const ch of str) {
      const kd = new MockEvent('keydown', { key: ch, bubbles: true, cancelable: true });
      ce.dispatchEvent(kd);
      if (!kd.defaultPrevented) {
        const rg = doc.getSelection().getRangeAt(0);
        const before = tn.data.slice(0, rg.startOffset);
        tn.data = before + ch + tn.data.slice(rg.endOffset);
        doc.getSelection().collapse(tn, before.length + 1);
        ce.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
      }
    }
  };
  typeCe('При вет ');
  await tick(40);
  assert.strictEqual(ce.textContent, 'Привет ', `CE join expected "Привет ", got "${ce.textContent}"`);

  tn.data = '';
  doc.getSelection().collapse(tn, 0);
  typeCe('я я ');
  await tick(40);
  assert.strictEqual(ce.textContent, 'я ', `CE duplicate expected "я ", got "${ce.textContent}"`);
  console.log('✓ Duplicate word collapse & intentional repeat guards passed (<input> + contenteditable)');
}

run().catch((err) => {
  console.error('STRESS & JOIN/DEDUP TEST FAILED:', err);
  process.exitCode = 1;
});
