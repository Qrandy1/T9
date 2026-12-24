const { confirmPrivacyExport } = require('./helpers/confirm_privacy_export');
const { installMockPrivateDisplay, visualText } = require('./helpers/mock_private_display');
const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI, asAdminChrome } = require('./helpers/mock_sender');
const vm = require('vm');
const assert = require('assert');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');

const jsFiles = ['languages.js', 'settings.js', 'engine.js', 'emoji.js', 'background.js', 'content.js', 'popup.js', 'options.js'];
const sources = {};
for (const f of jsFiles) {
  sources[f] = fs.readFileSync(path.join(ROOT, f), 'utf8');
}
const optionsHtml = fs.readFileSync(path.join(ROOT, 'options.html'), 'utf8');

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
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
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
    this.checked = false;
    this.disabled = false;
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.hidden = false;
    this.type = '';
    this.href = '';
    this.download = '';
    this.files = [];
    this.options = [];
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
    if (k === 'hidden') this.hidden = true;
    if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = s;
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; }
  hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); }
  matches(sel) {
    return sel.split(',').some((s) => {
      s = s.trim();
      if (!s) return false;
      const attrMatch = s.match(/^\[([^=\]]+)=["']?([^"'\]]+)["']?\]$/);
      if (attrMatch) return this.getAttribute(attrMatch[1]) === attrMatch[2];
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.startsWith('.')) return this.classList.contains(s.slice(1)) || this.className.split(/\s+/).includes(s.slice(1));
      return this.tagName.toLowerCase() === s.toLowerCase();
    });
  }
  closest(sel) {
    let c = this;
    while (c && c.nodeType === 1) {
      if (c.matches(sel)) return c;
      c = c.parentNode;
    }
    return null;
  }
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
  click() {
    if (this.tagName === 'A' && this.download && this.ownerDocument && typeof this.ownerDocument._onDownload === 'function') {
      this.ownerDocument._onDownload();
    }
    this.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  }
  select() {}
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  getBoundingClientRect() { return { left: 20, top: 20, right: 220, bottom: 50, width: 200, height: 30 }; }
}

class MockDocument extends MockNode {
  constructor() {
    super(9);
    this.documentElement = new MockElement('html', this);
    this.documentElement.parentNode = this;
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }
  createElement(t) { return new MockElement(t, this); }
  createTextNode(t) { return new MockText(t); }
  getElementById(id) { return this.documentElement.querySelector('#' + id); }
  querySelector(s) { return this.documentElement.querySelector(s); }
  querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }
  execCommand() { return false; }
  getSelection() { return { rangeCount: 0, isCollapsed: true }; }
}

async function run() {
  const storageData = { ...require('./helpers/disclosure').accepted(),
    autoCapitalize: false,
    showAutocorrectToast: true,
    toastDurationMs: 2500,
    backspaceUndoEnabled: true,
    learnOnUndo: false,
    adaptiveAutocorrect: true
  };
  const storageListeners = [];
  const bgMessageListeners = [];
  const openedTabs = [];
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  function makeChrome(isBg) {
    return {
      tabs: {
        query: (_q, cb) => cb && cb([{ url: 'https://chat.example.com/' }]),
        create: (opts) => openedTabs.push(opts)
      },
      runtime: {
        lastError: null,
        getURL: (rel) => rel === '' ? EXTENSION_BASE : path.join(ROOT, rel),
        openOptionsPage: () => openedTabs.push({ url: 'options.html' }),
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
          },
          getBytesInUse: (_k, cb) => cb && cb(2048)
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

  // Mount content.js
  const doc = new MockDocument();
  class MockInput extends MockElement { constructor(d) { super('input', d); } }
  const oc = doc.createElement.bind(doc);
  doc.createElement = (t) => (String(t).toLowerCase() === 'input' ? new MockInput(doc) : oc(t));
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
    chrome: clientChrome
  };
  ctObj.globalThis = ctObj;
  installMockPrivateDisplay(ctObj);
  vm.runInContext(
    sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['emoji.js'] + '\n' + sources['content.js'],
    vm.createContext(ctObj)
  );
  const tick = (ms = 35) => new Promise((r) => setTimeout(r, ms));
  await tick(50);

  const inp = doc.createElement('input');
  inp.type = 'text';
  doc.body.appendChild(inp);
  inp.focus();
  await tick(0); // Resolve the cold disclosure check before synchronous editing.

  function typeCharSync(el, ch) {
    const kd = new MockEvent('keydown', { key: ch, bubbles: true, cancelable: true });
    el.dispatchEvent(kd);
    if (!kd.defaultPrevented) {
      const start = el.selectionStart;
      el.value = (el.value || '').slice(0, start) + ch + (el.value || '').slice(el.selectionEnd);
      el.setSelectionRange(start + 1, start + 1);
      el.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
    }
  }
  function pressBackspaceSync(el) {
    const kd = new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
    el.dispatchEvent(kd);
    assert(kd.defaultPrevented, 'Expected Backspace undo to preventDefault');
  }
  async function typeAndSpace(text) {
    inp.value = '';
    inp.setSelectionRange(0, 0);
    for (const ch of text) {
      typeCharSync(inp, ch);
    }
    typeCharSync(inp, ' ');
    await tick(45);
  }

  // 1. Adaptive 2-undo auto-suppression (learnOnUndo=false ensures it's purely adaptive suppression!)
  await typeAndSpace('привет кок');
  assert.strictEqual(inp.value, 'привет как ', '1st "привет кок" should autocorrect to "привет как "');
  pressBackspaceSync(inp);
  assert.strictEqual(inp.value, 'привет кок ');
  await tick(30);
  assert.strictEqual(storageData.suppressedAutocorrects['кок\tкак'].undoCount, 1);
  assert.strictEqual(storageData.suppressedAutocorrects['кок\tкак'].suppressed, false);

  const firstUndo = storageData.autocorrectLog.at(-1);
  const replay = {type: 'T9_MARK_AUTOCORRECT_UNDO', id: firstUndo.id, original: 'кок', replaced: 'как'};
  assert.strictEqual((await clientChrome.runtime.sendMessage(replay)).duplicate, true);
  assert.strictEqual(storageData.suppressedAutocorrects['кок\tкак'].undoCount, 1);
  await typeAndSpace('привет кок');
  assert.strictEqual(inp.value, 'привет как ', 'After 1 undo, pair is not suppressed yet');
  pressBackspaceSync(inp);
  await tick(40);
  assert.strictEqual(storageData.suppressedAutocorrects['кок\tкак'].undoCount, 2);
  assert.strictEqual(storageData.suppressedAutocorrects['кок\tкак'].suppressed, true);

  assert.notStrictEqual(storageData.autocorrectLog.at(-1).id, firstUndo.id);
  const host = doc.getElementById('ru-t9-extension-host');
  const toastText = host.shadowRoot.querySelector('.t9-toast');
  assert(visualText(toastText).includes('отключена'), `Expected adaptive disable toast, got "${visualText(toastText)}"`);

  // 3rd attempt must NOT autocorrect
  await typeAndSpace('привет кок');
  assert.strictEqual(inp.value, 'привет кок ', 'After 2 undos, "привет кок" must not autocorrect');

  // Toggle adaptiveAutocorrect=false -> replacement allowed again; true -> suppressed again
  await clientChrome.storage.local.set({ adaptiveAutocorrect: false });
  await tick(30);
  await typeAndSpace('привет кок');
  assert.strictEqual(inp.value, 'привет как ', 'With adaptiveAutocorrect=false, suppressed pair must work again');
  await clientChrome.storage.local.set({ adaptiveAutocorrect: true });
  await tick(30);
  console.log('✓ Adaptive 2-undo auto-suppression & toggle verified');

  // 2. Toast "Не исправлять" button
  await typeAndSpace('првиет');
  assert.strictEqual(inp.value, 'привет ');
  const neverBtn = host.shadowRoot.querySelector('.t9-toast-never');
  assert(neverBtn && !neverBtn.hidden, 'Toast "Не исправлять" button must be visible');
  neverBtn.click();
  await tick(40);
  assert.strictEqual(inp.value, 'првиет ', 'Clicking "Не исправлять" must restore original word');
  assert(storageData.suppressedAutocorrects['првиет\t*'] && storageData.suppressedAutocorrects['првиет\t*'].suppressed);

  await typeAndSpace('првиет');
  assert.strictEqual(inp.value, 'првиет ', 'Suppressed word "првиет" must stay untouched');
  console.log('✓ Toast "Не исправлять" button verified');

  // 3. Popup recent autocorrects UI & controls
  const popDoc = new MockDocument();
  const mkP = (t, id) => { const e = popDoc.createElement(t); e.id = id; popDoc.body.appendChild(e); return e; };
  for (const [t, id] of [
    ['input', 'toggle-enabled'], ['input', 'toggle-typos'], ['input', 'toggle-layout'], ['input', 'toggle-suggestions'],
    ['button', 'btn-toggle-site'], ['button', 'btn-open-options'], ['span', 'all-options-meta'],
    ['span', 'site-domain'], ['p', 'dict-meta'], ['span', 'status-pill'], ['section', 'options-card'],
    ['section', 'recent-autocorrect-card'], ['span', 'recent-autocorrect-count'], ['button', 'btn-open-history'],
    ['ul', 'recent-autocorrect-list']
  ]) mkP(t, id);

  let popupClosed = false;
  const popCtx = vm.createContext({
    console, URL, Date, Math, Array, Object, JSON, Promise, chrome: asAdminChrome(clientChrome),
    document: popDoc, window: { close: () => { popupClosed = true; } }
  });
  popCtx.globalThis = popCtx;
  vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['popup.js'], popCtx);
  await tick(40);

  const recentCard = popDoc.getElementById('recent-autocorrect-card');
  const recentRows = popDoc.getElementById('recent-autocorrect-list').childNodes;
  assert.strictEqual(recentCard.hidden, false, 'Recent autocorrects card must be visible when log is non-empty');
  assert(recentRows.length >= 2, 'Expected recent autocorrect rows');
  // Toggle suppression on "кок" via popup button (find any non-suppressed button or unsuppress првиет then re-suppress)
  const prBtn = [...popDoc.querySelectorAll('.recent-action-btn')].find((b) => b.dataset.original === 'првиет');
  assert(prBtn && prBtn.textContent === 'Защищено', 'првиет must appear as protected in popup');
  prBtn.click();
  await tick(40);
  assert(!storageData.suppressedAutocorrects['првиет\t*'], 'Clicking Защищено in popup must remove suppression');
  const prBtnAfter = [...popDoc.querySelectorAll('.recent-action-btn')].find((b) => b.dataset.original === 'првиет');
  assert.strictEqual(prBtnAfter.textContent, 'Не испр.');
  prBtnAfter.click();
  await tick(40);
  assert(storageData.suppressedAutocorrects['првиет\t*'].suppressed === true);

  popDoc.getElementById('btn-open-history').click();
  assert(popupClosed && openedTabs.some((t) => String(t.url).endsWith('options.html#data')), 'Popup "История →" must open options.html#data');
  console.log('✓ Popup recent autocorrects card, toggle & "История →" link verified');

  // 4. Options.js #data hash routing, 5th col button, suppressed rules list, clear buttons & backup
  const optDoc = new MockDocument();
  const mkO = (t, id, attrs = {}) => {
    const e = optDoc.createElement(t);
    if (id) e.id = id;
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'checked') e.checked = v;
      else if (k === 'value') e.value = v;
      else e.setAttribute(k, v);
    }
    optDoc.body.appendChild(e);
    return e;
  };
  for (const tab of ['typing', 'suggestions', 'languages', 'appearance', 'dictionary', 'sites', 'data']) {
    const b = mkO('button', null, { class: 'tab-btn', 'data-tab': tab });
    if (tab === 'typing') b.classList.add('is-active');
    const p = mkO('section', `panel-${tab}`, { class: 'tab-panel' });
    p.hidden = tab !== 'typing';
  }
  const optJsIds = [...sources['options.js'].matchAll(/document\.getElementById\('([^']+)'\)/g)].map((m) => m[1]);
  for (const id of optJsIds) {
    if (optDoc.getElementById(id)) continue;
    let tag = 'div'; let attrs = {};
    if (id.startsWith('opt-')) {
      if (['opt-aggressiveness', 'opt-yo-mode', 'opt-accept-key', 'opt-digit-mode', 'opt-priority-language', 'opt-layout-direction', 'opt-popup-layout', 'opt-popup-placement', 'opt-popup-density', 'opt-snippet-trigger', 'opt-site-mode'].includes(id)) tag = 'select';
      else if (['opt-min-prefix', 'opt-min-autocorrect', 'opt-max-suggestions', 'opt-popup-delay', 'opt-popup-font-size', 'opt-popup-radius', 'opt-popup-opacity', 'opt-toast-duration', 'opt-learn-threshold'].includes(id)) { tag = 'input'; attrs = { type: 'range' }; }
      else { tag = 'input'; attrs = { type: 'checkbox' }; }
    } else if (id.startsWith('exp-')) { tag = 'input'; attrs = { type: 'checkbox', checked: true }; }
    else if (id.startsWith('btn-')) tag = 'button';
    else if (id === 'input-bulk-words' || id === 'input-snippet-expansion') { tag = 'textarea'; attrs = { 'data-t9-ignore': 'true' }; }
    else if (id === 'input-snippet-case-sensitive' || id === 'filter-undone-only') { tag = 'input'; attrs = { type: 'checkbox' }; }
    else if (id === 'input-import-json') { tag = 'input'; attrs = { type: 'file' }; }
    else if (id.startsWith('input-')) { tag = 'input'; attrs = { type: 'text' }; }
    else if (id.endsWith('-form')) tag = 'form';
    else if (id === 'snippets-table-body' || id === 'autocorrect-log-body') tag = 'tbody';
    else if (id.endsWith('-list')) tag = 'ul';
    mkO(tag, id, attrs);
  }
  assert(optionsHtml.includes('id="opt-adaptive-autocorrect"'));

  let exportedBlobStr = '';
  class MockBlob { constructor(parts) { exportedBlobStr = parts.join(''); } }
  class MockURL extends URL {}
  MockURL.createObjectURL = () => 'blob:mock/adaptive';
  MockURL.revokeObjectURL = () => {};

  const optCtx = vm.createContext({
    console, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, Number, String, Boolean, parseFloat, parseInt, isNaN,
    URL: MockURL, Blob: MockBlob, performance: globalThis.performance,
    setTimeout, clearTimeout, requestAnimationFrame: (f) => f(),
    navigator: { userAgent: 'Chrome/130' },
    window: {
      location: { href: 'chrome-extension://id/options.html#data', hash: '#data', protocol: 'chrome-extension:', hostname: 'id' },
      innerWidth: 1200, innerHeight: 800, scrollX: 0, scrollY: 0,
      getSelection: () => optDoc.getSelection(), getComputedStyle: () => ({ font: '14px sans-serif', lineHeight: '20px' }),
      addEventListener() {}, matchMedia: () => ({ matches: false })
    },
    document: optDoc,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    Element: MockElement, HTMLElement: MockElement, HTMLInputElement: MockElement, HTMLTextAreaElement: MockElement,
    Event: MockEvent, CustomEvent: MockEvent, KeyboardEvent: MockEvent,
    chrome: asAdminChrome(clientChrome)
  });
  optCtx.globalThis = optCtx;
  vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['options.js'], optCtx);
  await tick(50);

  assert.strictEqual(optDoc.getElementById('panel-data').hidden, false, '#data URL hash must activate Data & Diagnostics tab');
  const rulesList = optDoc.getElementById('suppressed-rules-list');
  assert(rulesList.childNodes.length === 2, `Expected 2 active suppressed rules, got ${rulesList.childNodes.length}`);
  const diagRowBtns = optDoc.querySelectorAll('.diag-action-btn');
  assert(diagRowBtns.length >= 2 && diagRowBtns[0].cells === undefined);

  const pending = {id: 'adaptive-pending', original: 'затвра', replaced: 'завтра', reason: 'typo'};
  await clientChrome.runtime.sendMessage({type: 'T9_LOG_AUTOCORRECT', ...pending});
  await clientChrome.runtime.sendMessage({type: 'T9_MARK_AUTOCORRECT_UNDO', ...pending});
  await tick(40);
  assert(optDoc.getElementById('suppressed-rules-count').textContent.includes('пар с одной отменой без запрета — 1'));
  assert.strictEqual(rulesList.childNodes.length, 2);

  // Backup export preserves suppressedAutocorrects, clear clears it, import restores it
  confirmPrivacyExport(optDoc);
  await tick(30);
  const exportedObj = JSON.parse(exportedBlobStr);
  assert(exportedObj.data.suppressedAutocorrects && exportedObj.data.suppressedAutocorrects['првиет\t*'], 'Export must include suppressedAutocorrects');

  optDoc.getElementById('btn-clear-autocorrect-log').click();
  await tick(30);
  assert.strictEqual(storageData.autocorrectLog.length, 0, 'Clear log button must clear autocorrectLog');
  assert(Object.keys(storageData.suppressedAutocorrects).length === 3, 'Clearing log must preserve adaptive rules');

  optDoc.getElementById('btn-clear-suppressed-rules').click();
  await tick(30);
  assert.strictEqual(Object.keys(storageData.suppressedAutocorrects).length, 0, 'Clear rules button must clear suppressedAutocorrects');

  const importEl = optDoc.getElementById('input-import-json');
  importEl.files = [{ size: exportedBlobStr.length, text: async () => exportedBlobStr }];
  importEl.dispatchEvent(new MockEvent('change', { bubbles: true }));
  await tick(40);
  assert(storageData.suppressedAutocorrects['првиет\t*'], 'JSON import must restore suppressedAutocorrects');

  assert.strictEqual(storageData.suppressedAutocorrects['затвра\tзавтра'].suppressed, false);
  const restarted = require('./helpers/mock_env').createRuntimeHarness(ROOT, {
    initialStorage: {suppressedAutocorrects: clone(storageData.suppressedAutocorrects)}
  });
  const afterRestart = await restarted.sendBgMessage({type: 'T9_STATS'});
  assert.strictEqual(afterRestart.suppressedCount, 2);
  assert.strictEqual(afterRestart.usageMetrics.semanticGate.eligibleApplied, 0);
  assert.strictEqual(afterRestart.suppressedAutocorrects['кок\tкак'].undoCount, 2);
  assert.strictEqual(afterRestart.suppressedAutocorrects['затвра\tзавтра'].undoCount, 1);
  const second = {...pending, id: 'after-restart'};
  await restarted.sendBgMessage({type: 'T9_LOG_AUTOCORRECT', ...second});
  await restarted.sendBgMessage({type: 'T9_MARK_AUTOCORRECT_UNDO', ...second});
  assert.strictEqual((await restarted.sendBgMessage({type: 'T9_STATS'})).suppressedCount, 3);

  // Remove one rule via × button in options
  const delRuleBtn = optDoc.getElementById('suppressed-rules-list').querySelector('.row-del');
  assert(delRuleBtn);
  delRuleBtn.click();
  await tick(30);
  assert.strictEqual(Object.keys(storageData.suppressedAutocorrects).length, 2);
  console.log('✓ Options history table actions, rules list, clear buttons, #data hash & backup verified');
}

run().catch((err) => {
  console.error('ADAPTIVE & HISTORY TEST FAILED:', err);
  process.exitCode = 1;
});
