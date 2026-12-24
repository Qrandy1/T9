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
  get length() { return this.data.length; }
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
  click() { this.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true })); }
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
    showAutocorrectToast: true,
    toastDurationMs: 2500,
    backspaceUndoEnabled: true
  };
  const storageListeners = [];
  const bgMessageListeners = [];
  let autocorrectDelayMs = 0;
  let heldAutocorrect = null;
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
              const deliver = () => {
                const out = clone(resp);
                if (typeof cb === 'function') cb(out);
                resolve(out);
              };
              if (!isBg && msg.type === 'T9_AUTOCORRECT' && heldAutocorrect) {
                assert.equal(msg.word, 'сревер', 'held reply targets the test typo');
                assert(!heldAutocorrect.release, 'only one held correction per case');
                const synthetic = { ok: true, autocorrect: 'сервер', autocorrectReason: 'typo' };
                heldAutocorrect.release = () => {
                  if (typeof cb === 'function') cb(synthetic);
                  resolve(synthetic);
                };
              } else if (!isBg && msg.type === 'T9_AUTOCORRECT' && autocorrectDelayMs > 0) {
                setTimeout(deliver, autocorrectDelayMs);
              } else {
                deliver();
              }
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
    console,
    setTimeout, clearTimeout, performance: globalThis.performance, URL,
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

  // Use the full background dictionaries and the committed-word path.
  async function checkCorrection(phrase, expected = null, aggressiveness = 'normal') {
    const [word, prevWord, prev2Word, prev3Word] = phrase.split(' ').reverse();
    const result = await bgClient.runtime.sendMessage({
      type: 'T9_AUTOCORRECT', word, prevWord, prev2Word, prev3Word, aggressiveness
    });
    assert.strictEqual(result.ok, true, phrase);
    assert.strictEqual(result.autocorrect, expected, phrase);
    assert.ok(!result.replacePrevWord, phrase);
  }
  for (const phrase of [
    'сделать выводы', 'получить результаты', 'принять решения', 'играть роли',
    'не принимать участия', 'не иметь значения', 'не получить поддержки', 'не задать вопросов',
    'оказывать услуги', 'достичь успехов', 'не принимать решений', 'не принять решение',
    'не оказывать помощь', 'не удалось получить результата', 'нельзя сделать вывода',
    'о стену', 'об угол', 'с голову', 'размером с дом'
  ]) {
    await checkCorrection(phrase);
    await checkCorrection(phrase, null, 'strict');
  }
  await checkCorrection('оказывать услугам', 'услуги');
  await checkCorrection('получить результатам', 'результаты');
  await checkCorrection('принять решению', 'решение');
  await checkCorrection('достичь успехом', 'успеха');
  await checkCorrection('перед встреча', 'встречей');

  for (const phrase of ['процик райзен', 'прям гипер', 'с промтом', 'в дзшке', 'в лсшке', 'в дискордике', 'в репке']) {
    for (const mode of ['soft', 'normal', 'strict']) await checkCorrection(phrase, null, mode);
  }
  await checkCorrection('сревер', 'сервер');
  await checkCorrection('открой бразуер', 'браузер');
  await checkCorrection('малако', 'молоко');
  await checkCorrection('привеик', 'привет');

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
    chrome: bgClient
  };
  ctObj.globalThis = ctObj;
  installMockPrivateDisplay(ctObj);
  vm.runInContext(
    sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['emoji.js'] + '\n' + sources['content.js'],
    vm.createContext(ctObj)
  );
  const tick = (ms = 25) => new Promise((r) => setTimeout(r, ms));
  const waitUntil = async (pred, timeoutMs = 800, stepMs = 15) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (pred()) return true;
      await tick(stepMs);
    }
    return Boolean(pred());
  };
  await tick(40);

  const inp = doc.createElement('input');
  inp.type = 'text';
  doc.body.appendChild(inp);
  inp.focus();

  function typeCharSync(el, ch) {
    const kd = new MockEvent('keydown', { key: ch, bubbles: true, cancelable: true });
    el.dispatchEvent(kd);
    if (!kd.defaultPrevented) {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const val = el.value || '';
      el.value = val.slice(0, start) + ch + val.slice(end);
      el.setSelectionRange(start + 1, start + 1);
      el.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
    }
  }

  function pressBackspaceSync(el) {
    const kd = new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
    el.dispatchEvent(kd);
    if (!kd.defaultPrevented) {
      const caret = el.selectionStart;
      if (caret > 0) {
        const val = el.value || '';
        el.value = val.slice(0, caret - 1) + val.slice(caret);
        el.setSelectionRange(caret - 1, caret - 1);
        el.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
      }
    }
    return kd.defaultPrevented;
  }

  async function typeWordAndTrigger(text, trigger = ' ', perCharDelay = 12) {
    inp.value = '';
    inp.setSelectionRange(0, 0);
    for (const ch of text) {
      typeCharSync(inp, ch);
      if (perCharDelay > 0) await tick(perCharDelay);
    }
    typeCharSync(inp, trigger);
    await tick(45);
    return inp.value;
  }

  // 1. Key-by-key typing for layout punctuation & shifted case
  const layoutCases = [
    ['cgfcb,j', ' ', 'спасибо '],
    ['gj;fkeqcnf', ' ', 'пожалуйста '],
    ['k.,k.', ' ', 'люблю '],
    ['[jhjij', ' ', 'хорошо '],
    ['{jhjij', ' ', 'Хорошо '],
    ['xnj,s', ' ', 'чтобы '],
    ['nfr;t', ' ', 'также '],
    ['dc`', ' ', 'всё '],
    ['~;br', ' ', 'Ёжик '],
    ['Cgfcb,j', ' ', 'Спасибо '],
    ['"nj', ' ', 'Это ']
  ];
  for (const [typed, trig, expected] of layoutCases) {
    const actual = await typeWordAndTrigger(typed, trig, 12);
    assert.strictEqual(actual, expected, `Layout key-by-key "${typed}" expected "${expected}", got "${actual}"`);
  }
  // Verify typing xnj then comma does NOT turn xnj into "что," mid-typing before 's'
  inp.value = '';
  inp.setSelectionRange(0, 0);
  for (const ch of ['x', 'n', 'j']) { typeCharSync(inp, ch); await tick(10); }
  typeCharSync(inp, ',');
  assert.strictEqual(inp.value, 'xnj,', 'Comma inside xnj,s must not prematurely commit xnj -> что,');
  typeCharSync(inp, 's');
  await tick(20);
  typeCharSync(inp, ' ');
  await tick(45);
  assert.strictEqual(inp.value, 'чтобы ');

  // Verify nfr + ; does NOT prematurely commit nfr -> так;
  inp.value = '';
  inp.setSelectionRange(0, 0);
  for (const ch of ['n', 'f', 'r']) { typeCharSync(inp, ch); await tick(10); }
  typeCharSync(inp, ';');
  assert.strictEqual(inp.value, 'nfr;', 'Semicolon inside nfr;t must not prematurely commit nfr -> так;');
  typeCharSync(inp, 't');
  await tick(20);
  typeCharSync(inp, ' ');
  await tick(45);
  assert.strictEqual(inp.value, 'также ');
  console.log('✓ Key-by-key layout punctuation & shifted-case E2E cases passed');

  // 2. Non-FP guards in content.js
  assert.strictEqual(await typeWordAndTrigger('"dont', ' '), '"don\'t ');
  assert.strictEqual(await typeWordAndTrigger('[test', ' '), '[test ');
  assert.strictEqual(await typeWordAndTrigger('example.com', ' '), 'example.com ');
  assert.strictEqual(await typeWordAndTrigger('hello', ','), 'hello,');
  assert.strictEqual(await typeWordAndTrigger('teh', ','), 'the,');
  assert.strictEqual(await typeWordAndTrigger('ПРивет', ' '), 'Привет ');
  assert.strictEqual(await typeWordAndTrigger('ЧТо', ' '), 'Что ');
  assert.strictEqual(await typeWordAndTrigger('HEllo', ' '), 'Hello ');
  assert.strictEqual(await typeWordAndTrigger('PRs', ' '), 'PRs ');
  assert.strictEqual(await typeWordAndTrigger('NASA', ' '), 'NASA ');
  console.log('✓ Non-FP guards ("dont, [test, example.com, hello,, teh,, ПРивет, PRs, NASA) passed');

  // 3. Fast-typing async autocorrect resilience (<input>)
  autocorrectDelayMs = 45;
  inp.value = '';
  inp.setSelectionRange(0, 0);
  for (const ch of 'пожалуйст') {
    typeCharSync(inp, ch);
  }
  typeCharSync(inp, ' ');
  // Immediately type next word "при" BEFORE 45ms T9_AUTOCORRECT returns!
  for (const ch of 'при') {
    typeCharSync(inp, ch);
  }
  assert.strictEqual(inp.value, 'пожалуйст при');
  assert.strictEqual(inp.selectionStart, 13);

  await waitUntil(() => inp.value === 'пожалуйста при', 800);
  assert.strictEqual(inp.value, 'пожалуйста при', 'Delayed async autocorrect must patch previous word while preserving fast-typed suffix');
  assert.strictEqual(inp.selectionStart, 14, 'Caret must stay at end of fast-typed suffix');

  // Backspace at caret 14 must NOT undo "пожалуйста" (should delete 'и')
  const undoPrevented = pressBackspaceSync(inp);
  assert.strictEqual(undoPrevented, false, 'Backspace after typing more chars must not undo earlier word');
  assert.strictEqual(inp.value, 'пожалуйста пр');
  assert.strictEqual(inp.selectionStart, 13);

  // Restore "и" for Toast Undo test without firing input (or redo fast typing + immediate Toast click)
  autocorrectDelayMs = 45;
  inp.value = '';
  inp.setSelectionRange(0, 0);
  for (const ch of 'пожалуйст') typeCharSync(inp, ch);
  typeCharSync(inp, ' ');
  for (const ch of 'при') typeCharSync(inp, ch);
  await waitUntil(() => inp.value === 'пожалуйста при', 800);
  assert.strictEqual(inp.value, 'пожалуйста при');
  assert.strictEqual(inp.selectionStart, 14);

  const host = doc.getElementById('ru-t9-extension-host');
  const toast = host.shadowRoot.querySelector('.t9-toast');
  const undoBtn = host.shadowRoot.querySelector('.t9-toast-undo');
  assert(toast.classList.contains('is-visible') && undoBtn && !undoBtn.hidden, 'Toast Undo must be visible');
  undoBtn.click();
  await tick(30);
  assert.strictEqual(inp.value, 'пожалуйст при', 'Toast Undo click must restore original word and preserve fast-typed suffix');
  assert.strictEqual(inp.selectionStart, 13);

  // Fast typing cancel safety: Space + immediate Backspace back to "пожалуйст" cancels async autocorrect
  autocorrectDelayMs = 45;
  inp.value = '';
  inp.setSelectionRange(0, 0);
  for (const ch of 'пожалуйст') typeCharSync(inp, ch);
  typeCharSync(inp, ' ');
  assert.strictEqual(inp.value, 'пожалуйст ');
  pressBackspaceSync(inp);
  assert.strictEqual(inp.value, 'пожалуйст');
  assert.strictEqual(inp.selectionStart, 9);
  await tick(120);
  assert.strictEqual(inp.value, 'пожалуйст', 'Deleting trigger space before async response must cancel delayed autocorrect');

  // 4. Fast typing async autocorrect resilience in contenteditable
  autocorrectDelayMs = 45;
  const ce = doc.createElement('div');
  ce.setAttribute('contenteditable', 'true');
  doc.body.appendChild(ce);
  const tn = doc.createTextNode('');
  ce.appendChild(tn);
  ce.focus();
  doc.getSelection().collapse(tn, 0);

  function typeCeCharSync(ch) {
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

  for (const ch of 'првиет') typeCeCharSync(ch);
  typeCeCharSync(' ');
  for (const ch of 'как') typeCeCharSync(ch);
  assert.strictEqual(ce.textContent, 'првиет как');

  await waitUntil(() => ce.textContent === 'привет как', 800);
  assert.strictEqual(ce.textContent, 'привет как', 'Fast typing in contenteditable must preserve typed suffix after async autocorrect');
  console.log('✓ Fast-typing async autocorrect resilience (<input> + Toast Undo + cancel + contenteditable) passed');

  // EDC-02: hold an explicit synthetic typo reply at the transport boundary;
  // existing cases above independently cover real ranking and fast typing.
  for (const move of ['control', 'other-paragraph', 'same-node-other-offset', 'replaced-node']) {
    const editor = doc.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    const p1 = doc.createElement('p'), p2 = doc.createElement('p');
    const first = doc.createTextNode(move === 'same-node-other-offset' ? 'сревер сревер' : 'сревер');
    const second = doc.createTextNode('сревер ');
    p1.appendChild(first); p2.appendChild(second);
    editor.appendChild(p1); editor.appendChild(p2); doc.body.appendChild(editor);
    editor.focus();
    const offset = move === 'same-node-other-offset' ? 6 : first.data.length;
    doc.getSelection().collapse(first, offset);
    heldAutocorrect = {};
    const kd = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    editor.dispatchEvent(kd);
    assert(!kd.defaultPrevented, move + ': must use async path');
    first.data = first.data.slice(0, offset) + ' ' + first.data.slice(offset);
    doc.getSelection().collapse(first, offset + 1);
    editor.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
    assert(await waitUntil(() => Boolean(heldAutocorrect.release), 5000), move + ': response queued');
    const held = heldAutocorrect;
    if (move === 'other-paragraph') doc.getSelection().collapse(second, second.data.length);
    if (move === 'same-node-other-offset') {
      first.data += ' ';
      doc.getSelection().collapse(first, first.data.length);
    }
    if (move === 'replaced-node') {
      const replacementNode = doc.createTextNode(first.data);
      p1.removeChild(first); p1.appendChild(replacementNode);
      doc.getSelection().collapse(replacementNode, replacementNode.data.length);
    }
    const before = editor.textContent;
    const beforeCaret = doc.getSelection().getRangeAt(0);
    const beforeNode = beforeCaret.startContainer, beforeOffset = beforeCaret.startOffset;
    heldAutocorrect = null;
    held.release();
    await tick(50);
    if (move === 'control') {
      assert.equal(p1.textContent, 'сервер ');
      assert.equal(p2.textContent, 'сревер ');
    } else {
      assert.equal(editor.textContent, before, move + ': stale response must leave text unchanged');
      assert.equal(doc.getSelection().getRangeAt(0).startContainer, beforeNode, move + ': caret node');
      assert.equal(doc.getSelection().getRangeAt(0).startOffset, beforeOffset, move + ': caret offset');
    }
    doc.body.removeChild(editor);
  }
  console.log('✓ EDC-02 original location, moved caret and replaced DOM node');

  // EDC-07: the real Firefox/ProseMirror caret may be at (paragraph, 1)
  // rather than (text node, text length), an equivalent DOM boundary.
  // Never normalize a non-ProseMirror selection or reach through markup.
  for (const boundary of ['text', 'pm-parent', 'ordinary-parent', 'pm-mark']) {
    const editor = doc.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    if (boundary !== 'ordinary-parent') editor.classList.add('ProseMirror');
    const p = doc.createElement('p'), tn = doc.createTextNode('сревер');
    p.appendChild(tn); editor.appendChild(p); doc.body.appendChild(editor);
    editor.focus();
    doc.getSelection().collapse(tn, tn.length);
    heldAutocorrect = {};
    const space = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    editor.dispatchEvent(space);
    assert(!space.defaultPrevented, boundary + ': async path');
    tn.data += ' ';
    doc.getSelection().collapse(tn, tn.length);
    editor.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
    assert(await waitUntil(() => Boolean(heldAutocorrect.release), 5000), boundary + ': reply queued');
    const held = heldAutocorrect;
    heldAutocorrect = null;
    held.release();
    await tick(50);
    assert.equal(tn.data, 'сервер ', boundary + ': positive correction control');
    if (boundary === 'pm-mark') {
      const strong = doc.createElement('strong');
      p.removeChild(tn); strong.appendChild(tn); p.appendChild(strong);
    }
    if (boundary !== 'text') doc.getSelection().collapse(p, 1);
    const back = new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
    editor.dispatchEvent(back);
    const shouldRestore = boundary === 'text' || boundary === 'pm-parent';
    assert.equal(back.defaultPrevented, shouldRestore, boundary + ': native key consumption');
    assert.equal(tn.data, shouldRestore ? 'сревер ' : 'сервер ', boundary + ': text');
    if (shouldRestore) {
      const selection = doc.getSelection().getRangeAt(0);
      assert.equal(selection.startContainer, tn);
      assert.equal(selection.startOffset, 7);
    }
    doc.body.removeChild(editor);
  }
  console.log('✓ EDC-07 equivalent ProseMirror boundaries and markup/ordinary-editor guards');
}

run().catch((err) => {
  console.error('AUTOCORRECT V2 CONTENT TEST FAILED:', err);
  process.exitCode = 1;
});
