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
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this.propagationStopped = true; }
  stopImmediatePropagation() { this.immediatePropagationStopped = true; this.propagationStopped = true; }
}

class MockNode {
  constructor(nt) { this.nodeType = nt; this.parentNode = null; this.childNodes = []; this._listeners = {}; }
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
    if (k === 'type') this.type = s;
    if (k === 'name') this.name = s;
    if (k === 'autocomplete') this.autocomplete = s;
    if (k === 'contenteditable') this.isContentEditable = s === '' || s === 'true';
    if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = s;
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; }
  hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); }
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
      if (s.startsWith('.')) return this.classList.contains(s.slice(1)) || this.className.split(/\s+/).includes(s.slice(1));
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
  getBoundingClientRect() { return { left: 20, top: 20, right: 320, bottom: 52, width: 300, height: 32 }; }
}

class MockRange {
  constructor() { this.startContainer = null; this.startOffset = 0; this.endContainer = null; this.endOffset = 0; }
  get collapsed() { return this.startContainer === this.endContainer && this.startOffset === this.endOffset; }
  setStart(n, o) { this.startContainer = n; this.startOffset = o; }
  setEnd(n, o) { this.endContainer = n; this.endOffset = o; }
  collapse(toS) { if (toS) { this.endContainer = this.startContainer; this.endOffset = this.startOffset; } else { this.startContainer = this.endContainer; this.startOffset = this.endOffset; } }
  cloneRange() { const r = new MockRange(); Object.assign(r, this); return r; }
  toString() {
    if (this.startContainer === this.endContainer && this.startContainer && this.startContainer.nodeType === 3) {
      return this.startContainer.data.slice(this.startOffset, this.endOffset);
    }
    return '';
  }
  getBoundingClientRect() { return { left: 100, top: 200, right: 160, bottom: 220, width: 60, height: 20 }; }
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
    this._simulateEditorBeforeInput = false;
    this._zwspChurn = false;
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
    toastDurationMs: 1200,
    selectionToolbarEnabled: true,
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

  // Unit check: T9_FIX_SELECTION directly
  {
    const fixRes = await clientChrome.runtime.sendMessage({
      type: 'T9_FIX_SELECTION',
      text: 'Првиет кск дила! ghbdtn, /help :smile: https://example.com',
      allowTypos: true,
      allowLayout: true,
      yoMode: 'force'
    });
    assert.strictEqual(fixRes.ok, true);
    assert(fixRes.changedCount >= 3, 'Expected >= 3 fixed tokens, got ' + fixRes.changedCount);
    assert(fixRes.fixedText.includes('Привет'), 'Expected Првиет -> Привет, got: ' + fixRes.fixedText);
    assert(fixRes.fixedText.includes('как'), 'Expected кск -> как, got: ' + fixRes.fixedText);
    assert(fixRes.fixedText.includes('дела!'), 'Expected дила! -> дела!, got: ' + fixRes.fixedText);
    assert(fixRes.fixedText.includes('привет,'), 'Expected ghbdtn, -> привет,, got: ' + fixRes.fixedText);
    assert(fixRes.fixedText.includes('/help'), '/help must stay untouched: ' + fixRes.fixedText);
    assert(fixRes.fixedText.includes(':smile:'), ':smile: must stay untouched: ' + fixRes.fixedText);
    assert(fixRes.fixedText.includes('https://example.com'), 'URL must stay untouched: ' + fixRes.fixedText);
    console.log('✓ T9_FIX_SELECTION batch fixer verified (typos, layout+punct, case, command/emoji/URL guards)');
  }

  // Mount content.js in MockDocument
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
  await tick(0); // Resolve the cold disclosure check before synchronous editing.

  const getHost = () => doc.getElementById('ru-t9-extension-host');
  const getPopup = () => getHost() && getHost().shadowRoot.querySelector('.t9-popup');
  const getSelToolbar = () => getHost() && getHost().shadowRoot.querySelector('.t9-sel-toolbar');

  // 1. Mid-word editing repair E2E
  {
    inp.value = 'првиет';
    inp.setSelectionRange(3, 3); // прв|иет
    inp.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
    await tick(35);

    const popup = getPopup();
    assert(popup && popup.classList.contains('is-open'), 'Popup must open when clicking inside typo прв|иет');
    assert.notStrictEqual(popup.getAttribute('data-ghost-mode'), 'inline', 'Ghost inline must be off mid-word');
    const items = popup.querySelectorAll('.t9-word');
    assert(items.length > 0 && visualText(items[0]) === 'привет', `First mid-word fix must be "привет", got "${items[0] && visualText(items[0])}"`);
    const badges = popup.querySelectorAll('.t9-badge');
    assert(badges[0] && badges[0].textContent.includes('исправить'), `Mid-word badge must say "исправить", got "${badges[0] && badges[0].textContent}"`);

    const tabEv = new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    inp.dispatchEvent(tabEv);
    assert(tabEv.defaultPrevented, 'Tab should accept mid-word fix');
    assert.strictEqual(inp.value, 'привет', `Tab must replace full word cleanly, got "${inp.value}"`);

    // Verify valid don|'t still produces NO false fix and keeps "done"
    inp.value = "don't";
    inp.setSelectionRange(3, 3);
    inp.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
    await tick(35);
    assert(popup.classList.contains('is-open'), "Popup should still open for don|'t");
    const donWords = popup.querySelectorAll('.t9-word').map((el) => visualText(el));
    assert(!donWords.includes("don't"), "Mid-word filter must still exclude fullWord don't");
    assert(donWords.includes('done'), "Mid-word suggestions for don|'t must still include done");
    console.log('✓ Mid-word full-word repair verified (прв|иет -> привет, don|\'t preserved)');
  }

  // 2. Selection Mini-Toolbar E2E on <input>
  {
    inp.value = 'првиет кск дела';
    inp.setSelectionRange(0, inp.value.length);
    inp.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
    await tick(20);

    const tb = getSelToolbar();
    assert(tb && tb.classList.contains('is-open'), 'Selection Mini-Toolbar must open on non-empty selection');

    // Click "Исправить"
    const fixBtn = tb.querySelector('[data-action="fix"]');
    fixBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
    await tick(40);
    assert.strictEqual(inp.value, 'привет как дела', `Fix button must correct selection, got "${inp.value}"`);

    // Click "Регистр" 3 times: all-lower -> Sentence -> UPPER -> all-lower
    const caseBtn = tb.querySelector('[data-action="case"]');
    caseBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
    assert.strictEqual(inp.value, 'Привет как дела', 'First case click -> Sentence case');
    caseBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
    assert.strictEqual(inp.value, 'ПРИВЕТ КАК ДЕЛА', 'Second case click -> UPPERCASE');
    caseBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
    assert.strictEqual(inp.value, 'привет как дела', 'Third case click -> lowercase');

    // Layout toggle via toolbar
    inp.value = 'ghbdtn vbh';
    inp.setSelectionRange(0, inp.value.length);
    inp.dispatchEvent(new MockEvent('keyup', { key: 'a', ctrlKey: true, bubbles: true }));
    assert(tb.classList.contains('is-open'), 'Ctrl+A keyup must open Selection Mini-Toolbar');
    const layoutBtn = tb.querySelector('[data-action="layout"]');
    layoutBtn.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
    assert.strictEqual(inp.value, 'привет мир', `Layout button must toggle EN->RU, got "${inp.value}"`);

    // Escape closes toolbar
    inp.dispatchEvent(new MockEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert(!tb.classList.contains('is-open'), 'Escape must close Selection Mini-Toolbar');

    // Disabled when selectionToolbarEnabled === false
    await clientChrome.storage.local.set({ selectionToolbarEnabled: false });
    inp.setSelectionRange(0, inp.value.length);
    inp.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
    assert(!tb.classList.contains('is-open'), 'Toolbar must stay closed when selectionToolbarEnabled=false');
    await clientChrome.storage.local.set({ selectionToolbarEnabled: true });

    // Guard on sensitive password field
    const pwd = doc.createElement('input');
    pwd.type = 'password';
    doc.body.appendChild(pwd);
    pwd.focus();
    pwd.value = 'secretword';
    pwd.setSelectionRange(0, pwd.value.length);
    pwd.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
    assert(!tb.classList.contains('is-open'), 'Toolbar must stay closed in password fields');

    // Guard on code editor
    const cmWrap = doc.createElement('div');
    cmWrap.className = 'cm-editor';
    const cmCe = doc.createElement('div');
    cmCe.setAttribute('contenteditable', 'true');
    cmWrap.appendChild(cmCe);
    doc.body.appendChild(cmWrap);
    const cmText = doc.createTextNode('const foo = bar;');
    cmCe.appendChild(cmText);
    cmCe.focus();
    const cmRg = doc.createRange();
    cmRg.setStart(cmText, 0);
    cmRg.setEnd(cmText, 9);
    doc.getSelection().removeAllRanges();
    doc.getSelection().addRange(cmRg);
    cmCe.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
    assert(!tb.classList.contains('is-open'), 'Toolbar must stay closed in code editors');

    console.log('✓ Selection Mini-Toolbar (<input> fix/case/layout + Escape + disable/password/code-editor guards) passed');
  }

  // 3. Selection Mini-Toolbar + Complex Editor Hardening on contenteditable
  {
    const ce = doc.createElement('div');
    ce.setAttribute('contenteditable', 'true');
    doc.body.appendChild(ce);
    const tn = doc.createTextNode('првиет кск');
    ce.appendChild(tn);
    ce.focus();

    const rg = doc.createRange();
    rg.setStart(tn, 0);
    rg.setEnd(tn, tn.data.length);
    doc.getSelection().removeAllRanges();
    doc.getSelection().addRange(rg);
    ce.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
    await tick(20);

    const tb = getSelToolbar();
    assert(tb.classList.contains('is-open'), 'Selection Mini-Toolbar must open for contenteditable');
    tb.querySelector('[data-action="fix"]').dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
    await tick(40);
    assert.strictEqual(ce.textContent, 'привет как', `CE selection fix failed: got "${ce.textContent}"`);
    tb.querySelector('[data-action="case"]').dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
    assert.strictEqual(ce.textContent, 'Привет как', `CE chained case click failed: got "${ce.textContent}"`);

    // Draft/Lexical zero-width \u200B resilience in replaceContentEditableText when execCommand=false & beforeinput handles with ZWSP churn
    ce.textContent = '';
    const zwTn = doc.createTextNode('\u200Bпрвиет');
    ce.appendChild(zwTn);
    doc.getSelection().collapse(zwTn, zwTn.data.length);
    doc._execEnabled = false;
    ce.addEventListener('beforeinput', (ev) => {
      if (ev.inputType === 'insertReplacementText') {
        zwTn.data = '\u200B' + ev.data;
        doc.getSelection().collapse(zwTn, zwTn.data.length);
      }
    });
    ce.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 'т' }));
    await tick(35);
    const tabCe = new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    ce.dispatchEvent(tabCe);
    assert.strictEqual(zwTn.data, '\u200Bпривет ', `Zero-width beforeinput should not double-insert, got "${zwTn.data}"`);
    doc._execEnabled = true;

    // Slash commands and :emoji: shortcodes must not trigger layout/typo popup or autocorrect
    inp.focus();
    const typeAndSpace = async (word) => {
      inp.value = '';
      inp.setSelectionRange(0, 0);
      for (const ch of word + ' ') {
        const kd = new MockEvent('keydown', { key: ch, bubbles: true, cancelable: true });
        inp.dispatchEvent(kd);
        if (!kd.defaultPrevented) {
          const s = inp.selectionStart;
          inp.value = inp.value.slice(0, s) + ch + inp.value.slice(inp.selectionEnd);
          inp.setSelectionRange(s + 1, s + 1);
          inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
        }
        await tick(5);
      }
      await tick(30);
      return inp.value;
    };

    for (const cmd of ['/help', '/start', ':smile:', ':thumbsup:']) {
      const out = await typeAndSpace(cmd);
      assert.strictEqual(out, cmd + ' ', `Command/emoji "${cmd}" was wrongly altered to "${out}"`);
    }

    // Multiline <p> paragraph boundary guard (prevWord must NOT leak across <p>)
    const multiCe = doc.createElement('div');
    multiCe.setAttribute('contenteditable', 'true');
    const p1 = doc.createElement('p');
    p1.appendChild(doc.createTextNode('да'));
    const p2 = doc.createElement('p');
    const p2Text = doc.createTextNode('да');
    p2.appendChild(p2Text);
    multiCe.appendChild(p1);
    multiCe.appendChild(p2);
    doc.body.appendChild(multiCe);
    multiCe.focus();
    doc.getSelection().collapse(p2Text, p2Text.data.length);
    const spEv = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    multiCe.dispatchEvent(spEv);
    p2Text.data += ' ';
    doc.getSelection().collapse(p2Text, p2Text.data.length);
    multiCe.dispatchEvent(new MockEvent('input', { bubbles: true }));
    await tick(35);
    assert.strictEqual(p2Text.data, 'да ', 'Paragraph boundary must prevent cross-line merge/dup');

    console.log('✓ Complex web editor hardening (CE ZWSP, /commands, :emoji:, <p> block boundaries) passed');
  }
}

run().catch((err) => {
  console.error('PHASE 2 E2E TEST FAILED:', err);
  process.exitCode = 1;
});
