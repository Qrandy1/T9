const { installMockPrivateDisplay, visualText } = require('./helpers/mock_private_display');
const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI } = require('./helpers/mock_sender');
const vm = require('vm');
const assert = require('assert');
const { execFileSync } = require('child_process');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');

// 1. Verify hygiene, manifest strict_min_version, .gz assets, legacy cleanup & build
const fxManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
assert.strictEqual(fxManifest.browser_specific_settings.gecko.strict_min_version, '153.9.0');
assert(fs.existsSync(path.join(ROOT, '.gitignore')));
const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
assert(gitignore.includes('temp/'));
const tempDir = path.join(ROOT, 'temp');
if (fs.existsSync(tempDir)) {
  const disallowedTemp = fs.readdirSync(tempDir).filter((name) => !/^rankings_[\w.-]+\.json$/.test(name));
  assert.strictEqual(
    disallowedTemp.length,
    0,
    `temp/ must be cleaned up (only gitignored rankings_*.json snapshots allowed, found: ${disallowedTemp.join(', ')})`
  );
}
assert(!fs.existsSync(path.join(ROOT, 'data', 'ru_50k.txt')), 'legacy ru_50k.txt must be deleted');
assert(!fs.existsSync(path.join(ROOT, 'data', 'en_50k.txt')), 'legacy en_50k.txt must be deleted');
assert(!fs.existsSync(path.join(ROOT, 'data', 'ngrams.txt.gz')), 'legacy text ngrams.txt.gz must be replaced by ngrams.bin.gz');
assert(!fs.existsSync(path.join(ROOT, 'data', 'embeddings.bin.gz')), 'legacy duplicate embeddings.bin.gz must be removed after unification onto neural_lm');
assert(fs.existsSync(path.join(ROOT, 'data', 'ru_dict.txt.gz')));
assert(fs.existsSync(path.join(ROOT, 'data', 'en_dict.txt.gz')));
assert(fs.existsSync(path.join(ROOT, 'data', 'ngrams.bin.gz')));
assert(fs.existsSync(path.join(ROOT, 'data', 'bigrams.json')));

const bigramsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'bigrams.json'), 'utf8'));
assert(Object.keys(bigramsJson).length >= 600, 'Expected >= 600 starter bigram triggers');

execFileSync(process.execPath, [path.join(ROOT, 'build.js'), 'all'], { stdio: 'pipe' });
assert(fs.existsSync(path.join(ROOT, 'dist', 'firefox', 'data', 'ru_dict.txt.gz')));
assert(fs.existsSync(path.join(ROOT, 'dist', 'firefox', 'data', 'ngrams.bin.gz')));
assert(fs.existsSync(path.join(ROOT, 'dist', 'chrome', 'data', 'bigrams.json')));
assert(fs.existsSync(path.join(ROOT, 'dist', 'chrome', 'data', 'ngrams.bin.gz')));
assert(!fs.existsSync(path.join(ROOT, 'dist', 'firefox', 'data', 'ru_50k.txt')));
assert(!fs.existsSync(path.join(ROOT, 'dist', 'firefox', 'data', 'ngrams.txt.gz')));
assert(!fs.existsSync(path.join(ROOT, 'dist', 'firefox', 'data', 'embeddings.bin.gz')));
assert(!fs.existsSync(path.join(ROOT, 'dist', 'chrome', 'data', 'ngrams.txt.gz')));
assert(!fs.existsSync(path.join(ROOT, 'dist', 'chrome', 'data', 'embeddings.bin.gz')));
assert(!fs.existsSync(path.join(ROOT, 'dist', 'firefox', 'temp')), 'temp/ must not be packaged in dist/firefox');
assert(!fs.existsSync(path.join(ROOT, 'dist', 'chrome', 'temp')), 'temp/ must not be packaged in dist/chrome');
assert(!fs.existsSync(path.join(ROOT, 'dist', 'firefox', 'node_modules')), 'node_modules/ must not be packaged in dist/firefox');
assert(!fs.existsSync(path.join(ROOT, 'dist', 'chrome', 'node_modules')), 'node_modules/ must not be packaged in dist/chrome');
assert(!fs.existsSync(path.join(ROOT, 'dist', 'firefox', 'tests')), 'tests/ must not be packaged in dist/firefox');
assert(!fs.existsSync(path.join(ROOT, 'dist', 'chrome', 'tests')), 'tests/ must not be packaged in dist/chrome');
fs.rmSync(path.join(ROOT, 'dist'), { recursive: true, force: true });
console.log('✓ Hygiene, manifest strict_min_version=153.9.0, .gz assets and build output verified');

const sources = {};
for (const f of ['languages.js', 'settings.js', 'engine.js', 'emoji.js', 'background.js', 'content.js']) {
  sources[f] = fs.readFileSync(path.join(ROOT, f), 'utf8');
}

let storageData = require('./helpers/disclosure').accepted();
let storageListeners = [];
let bgMessageListeners = [];
let debugInfos = [];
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

class MockEvent {
  constructor(type, o = {}) {
    this.isTrusted = o.isTrusted !== false;
    this.type = type; this.bubbles = !!o.bubbles; this.cancelable = !!o.cancelable;
    this.composed = true; this.key = o.key || ''; this.code = o.code || '';
    this.ctrlKey = !!o.ctrlKey; this.altKey = !!o.altKey; this.shiftKey = !!o.shiftKey; this.metaKey = !!o.metaKey;
    this.isComposing = !!o.isComposing; this.inputType = o.inputType || ''; this.target = o.target || null;
    this.defaultPrevented = false; this.propagationStopped = false; this.immediatePropagationStopped = false;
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
  contains(n) { let c = n; while (c) { if (c === this) return true; c = c.parentNode || c.host || null; } return false; }
  getRootNode() { let c = this; while (c.parentNode) c = c.parentNode; return c; }
  addEventListener(t, fn) { if (!this._listeners[t]) this._listeners[t] = []; this._listeners[t].push(fn); }
  dispatchEvent(ev) {
    const ch = []; let c = this;
    while (c) { ch.push(c); c = c.parentNode || c.host || null; }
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
}
class MockElement extends MockNode {
  constructor(tag, doc) {
    super(1);
    this.tagName = tag.toUpperCase(); this.ownerDocument = doc; this.id = ''; this.className = '';
    this._attrs = {}; this.dataset = {};
    this.style = { setProperty() {}, removeProperty() {}, display: '' };
    this.value = ''; this.selectionStart = 0; this.selectionEnd = 0;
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
    if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = s;
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; }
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
class MockDocument extends MockNode {
  constructor() {
    super(9);
    this.documentElement = new MockElement('html', this); this.documentElement.parentNode = this;
    this.body = new MockElement('body', this); this.documentElement.appendChild(this.body);
    this.activeElement = null;
  }
  createElement(t) { return new MockElement(t, this); }
  createTextNode(t) { return new MockText(t); }
  getElementById(id) { return this.documentElement.querySelector('#' + id); }
  execCommand() { return false; }
  getSelection() { return { rangeCount: 0, isCollapsed: true }; }
}

async function run() {
  storageData = { ...require('./helpers/disclosure').accepted(), debug: true };
  const bgObj = {
    console: { info: (...a) => debugInfos.push(a.join(' ')), warn: console.warn, error: console.error, log: console.log },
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

  const bg = makeChrome(false);

  // Check async non-blocking SymSpell startup: T9_STATS without waitSymSpell shows base index ready immediately,
  // prefix suggestions already work, and then waitSymSpell:true completes background chunked SymSpell.
  const immediateStats = await bg.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(immediateStats.ok, true);
  assert(immediateStats.totalWords >= 570000);
  if (!immediateStats.symSpellReady) {
    const earlyPrefix = await bg.runtime.sendMessage({ type: 'T9_QUERY', prefix: 'при', limit: 5 });
    assert(earlyPrefix.ok && earlyPrefix.suggestions.includes('привет'), 'Prefix lookup must work while SymSpell builds asynchronously');
  }

  const stats = await bg.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  console.log('Engine stats:', stats);
  assert.strictEqual(stats.ok, true);
  assert.strictEqual(stats.symSpellReady, true);
  assert(stats.ruWords >= 450000);
  assert(stats.enWords >= 120000);
  assert(stats.totalWords >= 570000);
  assert(stats.starterBigramKeys >= 950);
  assert(stats.starterTrigramKeys >= 200);
  assert(debugInfos.some((l) => l.includes(String(stats.totalWords)) && l.includes('распаковка:')), 'Expected DEBUG load log');

  // Helper queries
  const auto = (word, opts = {}) => bg.runtime.sendMessage({ type: 'T9_AUTOCORRECT', word, ...opts });
  const query = (prefix, opts = {}) => bg.runtime.sendMessage({ type: 'T9_QUERY', prefix, limit: 5, ...opts });
  const nextW = (prevWord) => bg.runtime.sendMessage({ type: 'T9_NEXT_WORD', prevWord, limit: 5 });

  // 2. Tier-1 existence protection: modern IT words, contractions & rare RU inflections never autocorrect
  const ruRaw = await new Response(
    new Blob([fs.readFileSync(path.join(ROOT, 'data', 'ru_dict.txt.gz'))]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).text();
  const ruLines = ruRaw.trim().split('\n');
  const rareRuWords = ruLines.slice(-15).map((l) => l.slice(0, l.lastIndexOf(' ')));
  assert(rareRuWords.length >= 10);
  for (const rw of [...rareRuWords, 'вайб', 'кринж', 'деплой', 'коммит', "don't", "it's", 'в', 'я', 'a']) {
    const res = await auto(rw);
    assert.strictEqual(res.autocorrect, null, `Known word "${rw}" was wrongly autocorrected to "${res.autocorrect}"`);
  }
  console.log('✓ Tier-1 full dictionary existence guard passed (including tail RU forms, slang, contractions)');

  // 3. Double typos & iOS-feel weighted Damerau-Levenshtein corrections
  const typoCases = [
    ['привеик', 'привет'],
    ['првиет', 'привет'],
    ['нормаоьнл', 'нормально'],
    ['здраствуйте', 'здравствуйте'],
    ['пожалуста', 'пожалуйста'],
    ['коментарий', 'комментарий'],
    ['dont', "don't"],
    ['recieve', 'receive'],
    ['definately', 'definitely'],
    ['программированеи', 'программирование']
  ];
  for (const [typed, expected] of typoCases) {
    const r = await auto(typed);
    assert.strictEqual(r.autocorrect, expected, `Typo "${typed}": expected "${expected}", got "${r.autocorrect}"`);
    const q = await query(typed);
    assert.strictEqual(q.suggestions[0], expected, `Suggestion #1 for "${typed}" should be "${expected}", got ${JSON.stringify(q.suggestions)}`);
  }
  console.log('✓ All 10 iOS double-typo / transposition / contraction / tail cases passed');

  // 4. High-cost guard rejects nonsense replacements of unfamiliar names / far typos
  for (const unk of ['айнар', 'швырк', 'квыфг', 'бдщзх', 'qwzzxq']) {
    const r = await auto(unk);
    assert.strictEqual(r.autocorrect, null, `Unknown "${unk}" should not be replaced, got "${r.autocorrect}"`);
  }
  console.log('✓ Max-cost / low-frequency guard protected unfamiliar names & distant random strings');

  // 5. Binary-search prefix autocomplete
  const q1 = await query('п');
  const maxOneCharMs = process.env.T9_TEST_PARALLEL === '1' ? 125 : 25;
  assert(q1.suggestions.length === 5 && q1.tookMs < maxOneCharMs, `1-char prefix failed: ${JSON.stringify(q1)}`);
  const qPri = await query('при');
  assert.strictEqual(qPri.suggestions[0], 'привет');
  const qVa = await query('вай');
  assert(qVa.suggestions.includes('вайб'), `Expected "вайб" in ${JSON.stringify(qVa.suggestions)}`);
  const qEn = await query("don'");
  assert(qEn.suggestions.includes("don't"), `Expected "don't" in ${JSON.stringify(qEn.suggestions)}`);
  console.log('✓ Binary search prefix autocomplete & apostrophe prefix passed');

  // 6.yoMode compatibility + soft/strict aggressiveness
  const yoForce = await auto('елка', { yoMode: 'force' });
  assert.strictEqual(yoForce.autocorrect, 'ёлка');
  const yoOff = await auto('ёлка', { yoMode: 'off' });
  assert.strictEqual(yoOff.autocorrect, null);
  console.log('✓ yoMode force/off checks passed');

  // 7. Starter bigrams + corpus dialogue blend + personal userBigrams priority + disabled language filtering
  const bHi = await nextW('привет');
  assert.deepStrictEqual(bHi.suggestions.slice(0, 3), ['как', 'что', 'всем']);
  assert(bHi.suggestions.slice(0, 4).includes('ты'), `Expected starter "ты" in top-4, got ${JSON.stringify(bHi.suggestions)}`);
  const bHow = await nextW('how');
  assert(bHow.suggestions.includes('are'));
  await bg.runtime.sendMessage({ type: 'T9_COMMIT_WORD', word: 'братишка', prevWord: 'привет', learningEnabled: true });
  const bHiCustom = await nextW('привет');
  assert.strictEqual(bHiCustom.suggestions[0], 'братишка', `Expected personal bigram first, got ${JSON.stringify(bHiCustom.suggestions)}`);
  // Disable EN -> EN starter bigrams hidden
  await bg.storage.local.set({ enabledLanguages: ['ru'] });
  await new Promise((r) => setTimeout(r, 80));
  const bHowRuOnly = await nextW('how');
  assert.deepStrictEqual(bHowRuOnly.suggestions, [], 'English bigrams should be suppressed when EN is disabled');
  await bg.storage.local.set({ enabledLanguages: ['ru', 'en'] });
  await bg.runtime.sendMessage({ type: 'T9_STATS', waitSymSpell: true }, undefined, ADMIN_UI);
  console.log('✓ Built-in starter bigrams, personal priority, and language filtering passed');

  // 8. End-to-end content.js apostrophe contraction + autocorrect "dont" -> "don't "
  const doc = new MockDocument();
  class MockInput extends MockElement { constructor(d) { super('input', d); } }
  const oc = doc.createElement.bind(doc);
  doc.createElement = (t) => (t === 'input' ? new MockInput(doc) : oc(t));
  const ctObj = {
    console, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, parseFloat, parseInt, isNaN, URL,
    performance: globalThis.performance, setTimeout, clearTimeout, requestAnimationFrame: (f) => f(),
    navigator: { userAgent: 'Firefox' },
    window: {
      location: { hostname: 'chat.example.com', href: 'https://chat.example.com/', protocol: 'https:' },
      innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0,
      getSelection: () => doc.getSelection(),
      getComputedStyle: () => ({ font: '16px sans-serif', lineHeight: '22px' }),
      addEventListener() {},
      matchMedia: () => ({ matches: false })
    },
    document: doc,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    Element: MockElement, HTMLElement: MockElement, HTMLInputElement: MockInput, HTMLTextAreaElement: MockInput,
    Event: MockEvent, CustomEvent: MockEvent, KeyboardEvent: MockEvent,
    chrome: makeChrome(false)
  };
  ctObj.globalThis = ctObj;
  installMockPrivateDisplay(ctObj);
  vm.runInContext(
    sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['emoji.js'] + '\n' + sources['content.js'],
    vm.createContext(ctObj)
  );
  await new Promise((r) => setTimeout(r, 50));

  const inp = doc.createElement('input'); inp.type = 'text'; doc.body.appendChild(inp); inp.focus();
  inp.value = 'I dont'; inp.setSelectionRange(6, 6);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  inp.dispatchEvent(new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(inp.value, "I don't ");
  // Check leading single quote "'привет" strips opening quote properly when querying prefix
  inp.value = "'приве"; inp.setSelectionRange(6, 6);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  const host = doc.getElementById('ru-t9-extension-host');
  assert(host && host.shadowRoot.querySelector('.t9-popup').classList.contains('is-open'), 'Opening quote stripped cleanly');
  const wordsQuote = [...host.shadowRoot.querySelectorAll('.t9-word')].map((e) => visualText(e));
  assert(wordsQuote.includes('привет'), `Expected "привет" for "'приве", got ${JSON.stringify(wordsQuote)}`);
  // Check mid-word contraction recognition "don|'t" stays one token (prefix "don", tail "'t", fullWord "don't")
  // and selecting another word ("done") replaces the whole contraction cleanly without leaving "'t" behind.
  const qDon = await query('don');
  assert.strictEqual(qDon.suggestions[0], "don't", `Expected "don't" #1 for "don", got ${JSON.stringify(qDon.suggestions)}`);
  inp.value = "don't"; inp.setSelectionRange(3, 3);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  assert(host.shadowRoot.querySelector('.t9-popup').classList.contains('is-open'), "Expected popup inside don|'t");
  const donWords = [...host.shadowRoot.querySelectorAll('.t9-word')].map((e) => visualText(e));
  assert(!donWords.includes("don't"), 'Already-complete fullWord "don\'t" should be filtered from mid-word choices');
  const doneIdx = donWords.indexOf('done');
  assert(doneIdx >= 0, `Expected "done" in ${JSON.stringify(donWords)}`);
  inp.dispatchEvent(new MockEvent('keydown', { key: doneIdx === 0 ? 'Tab' : String(doneIdx + 1), bubbles: true, cancelable: true }));
  assert.strictEqual(inp.value, 'done');
  console.log("✓ content.js E2E contraction autocorrect (dont -> don't), apostrophe tail replacement & quote stripping passed");

  // 9. Verify v0.96 optimizations: LRU Cache hit rate + invalidation, circular 50-item autocorrectLog + Backspace Undo flag
  const beforeCache = (await bg.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI)).cacheStats;
  await query('првиет');
  await query('првиет');
  const afterCache = (await bg.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI)).cacheStats;
  assert(afterCache.hits > beforeCache.hits, `Expected LRU cache hit increment: ${JSON.stringify({ beforeCache, afterCache })}`);
  await bg.runtime.sendMessage({ type: 'T9_LEARN_WORD', word: 'кэштест', source: 'manual' });
  const clearedCache = (await bg.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI)).cacheStats;
  assert.strictEqual(clearedCache.size, 0, 'User dictionary change must invalidate LRU cache');

  // Verify 50-item circular buffer & Backspace undo marking
  for (let i = 0; i < 55; i += 1) {
    await bg.runtime.sendMessage({ type: 'T9_LOG_AUTOCORRECT', id: `batch-${i}`, original: `w${i}`, replaced: `r${i}`, prevWord: 'ctx', timestamp: 1000 + i });
  }
  const stLog50 = await bg.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  assert.strictEqual(stLog50.autocorrectLog.length, 50, 'Circular autocorrectLog must cap at 50 entries');
  assert.strictEqual(stLog50.autocorrectLog[0].original, 'w5', 'Oldest entries must roll out of circular buffer');

  // Real typing autocorrect + Backspace undo via content.js marks undoneByBackspace=true
  inp.value = 'првиет';
  inp.setSelectionRange(6, 6);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  inp.dispatchEvent(new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(inp.value, 'привет ');
  inp.dispatchEvent(new MockEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(inp.value, 'првиет ');
  const stAfterUndo = await bg.runtime.sendMessage({ type: 'T9_STATS' }, undefined, ADMIN_UI);
  const lastLogItem = stAfterUndo.autocorrectLog[stAfterUndo.autocorrectLog.length - 1];
  assert.strictEqual(lastLogItem.original, 'првиет');
  assert.strictEqual(lastLogItem.replaced, 'привет');
  assert.strictEqual(lastLogItem.undoneByBackspace, true);
  console.log('✓ v0.96 LRU cache invalidation, 50-item circular log & Backspace undo telemetry verified');
}

run().catch((err) => {
  console.error('V1.0 TEST FAILED:', err);
  process.exitCode = 1;
});
