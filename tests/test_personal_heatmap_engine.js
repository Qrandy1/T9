const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const {
  MockEvent,
  MockElement,
  MockHTMLInputElement,
  MockHTMLTextAreaElement,
  MockDocument,
  createRuntimeHarness,
  tick
} = require('./helpers/mock_env');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');

async function run() {
  const env = createRuntimeHarness(ROOT, {
    files: [
      'languages.js',
      'settings.js',
      'engine.js',
      'emoji.js',
      'background.js',
      'content.js',
      'options.js'
    ],
    initialStorage: {
      autoCapitalize: false,
      smartRussianCommas: false,
      backspaceUndoEnabled: true,
      adaptiveAutocorrect: true,
      keyboardProximity: true
    }
  });

  const { sources, clientChrome, bgCtx } = env;
  const bootStats = await env.sendBgMessage({ type: 'T9_STATS', waitSymSpell: true });
  assert(bootStats.ok && bootStats.totalWords >= 570000);
  assert.strictEqual(bootStats.personalKeyVersion, 0);
  assert.strictEqual(bootStats.personalKeyActivePairs, 0);

  // ==========================================================
  // 1. UNIT TESTS: computeWeightedDamerauLevenshtein discount, ceiling & floor
  // ==========================================================
  const engine = bgCtx.T9_ENGINE;
  const reg = bgCtx.T9_LANGUAGE_REGISTRY;
  const ruLang = reg.languageMap.ru;
  const enLang = reg.languageMap.en;

  const approxEq = (actual, expected, label) => {
    assert(Math.abs(actual - expected) < 1e-9, `${label}: expected ${expected}, got ${actual}`);
  };

  // Medium RU distance (г -> п, dist ~2.02, base 0.75)
  const baseMed = engine.computeWeightedDamerauLevenshtein('сгать', 'спать', ruLang, true, 1);
  approxEq(baseMed.cost, 0.75, 'Base medium sub cost');
  const discMed = engine.computeWeightedDamerauLevenshtein('сгать', 'спать', ruLang, true, 1, { 'г': { 'п': 0.16 } });
  approxEq(discMed.cost, 0.59, 'Discounted medium sub cost (0.75 - 0.16)');

  // Distant EN keys (q -> m, base 1.20)
  const baseDist = engine.computeWeightedDamerauLevenshtein('qake', 'make', enLang, true, 1);
  approxEq(baseDist.cost, 1.20, 'Base distant EN sub cost');
  const discDist = engine.computeWeightedDamerauLevenshtein('qake', 'make', enLang, true, 1, { q: { m: 0.12 } });
  approxEq(discDist.cost, 1.08, 'Discounted distant EN sub cost (1.20 - 0.12)');

  // keyboardProximity = false (base 0.75) still applies personal discount
  const noProxDisc = engine.computeWeightedDamerauLevenshtein('сгать', 'спать', ruLang, false, 1, { 'г': { 'п': 0.16 } });
  approxEq(noProxDisc.cost, 0.59, 'Personal discount with keyboardProximity=false');

  // Hard ceiling: discount > 0.16 must clamp to 0.16
  const ceilCheck = engine.computeWeightedDamerauLevenshtein('сгать', 'спать', ruLang, true, 1, { 'г': { 'п': 0.99 } });
  approxEq(ceilCheck.cost, 0.59, 'Discount ceiling clamped at 0.16 (0.75 - 0.16 = 0.59)');

  // Hard floor: adjacent key (base 0.35) & RU phonetic (base 0.42) never drop below 0.35
  const adjFloor = engine.computeWeightedDamerauLevenshtein('кск', 'как', ruLang, true, 1, { 'с': { 'а': 0.16 } });
  approxEq(adjFloor.cost, 0.35, 'Adjacent key floor must stay >= 0.35');
  const phonFloor = engine.computeWeightedDamerauLevenshtein('корова', 'карова', ruLang, true, 1, { 'о': { 'а': 0.16 } });
  approxEq(phonFloor.cost, 0.35, 'RU phonetic floor must stay >= 0.35');
  console.log('✓ Unit tests for computeWeightedDamerauLevenshtein discount, ceiling (0.16) & floor (0.35) passed');

  // ==========================================================
  // 2. THRESHOLD (< 3 vs >= 3), TIE-BREAKER, CACHE VERSION & SHARE GUARD
  // ==========================================================
  await env.sendBgMessage({ type: 'T9_CLEAR_TYPING_STATS' });

  // Baseline: "сгать" prefers higher-frequency "стать" over "спать" (both г->т and г->п at dist ~2.02)
  const baseRes1 = await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' });
  assert.strictEqual(baseRes1.autocorrect, 'стать');
  assert.strictEqual(baseRes1.cached, false);
  const baseRes2 = await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' });
  assert.strictEqual(baseRes2.autocorrect, 'стать');
  assert.strictEqual(baseRes2.cached, true);

  // 1st and 2nd misses for п <- г (via unrelated words готом->потом, готому->потому): below threshold (< 3)
  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'hm-1', original: 'готом', replaced: 'потом', timestamp: Date.now() });
  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'hm-2', original: 'готому', replaced: 'потому', timestamp: Date.now() });

  const stBefore = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(stBefore.personalKeyActivePairs, 0, 'Must have 0 active pairs before count >= 3');
  assert.strictEqual(stBefore.personalKeyVersion, 0, 'personalKeyVersion must remain 0 below threshold');

  const belowRes = await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' });
  assert.strictEqual(belowRes.autocorrect, 'стать', 'Below threshold (< 3), tie-breaker must NOT switch');
  assert.strictEqual(belowRes.cached, true, 'Cache must remain valid while personalKeyVersion stays 0');

  // 3rd miss for п <- г (гока -> пока): crosses threshold (count=3, tier 0.08)
  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'hm-3', original: 'гока', replaced: 'пока', timestamp: Date.now() });

  const stAt3 = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(stAt3.personalKeyActivePairs, 1, 'Expected 1 active personal key pair at count=3');
  assert.strictEqual(stAt3.personalKeyVersion, 1, 'personalKeyVersion must increment to 1 on activation');

  const activeRes1 = await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' });
  assert.strictEqual(activeRes1.autocorrect, 'спать', 'Personal model must break tie in favor of "спать" across words');
  assert.strictEqual(activeRes1.cached, false, 'Version bump pk0->pk1 must bypass stale cached result');
  const activeRes2 = await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' });
  assert.strictEqual(activeRes2.autocorrect, 'спать');
  assert.strictEqual(activeRes2.cached, true);

  // 4th & 5th misses stay in tier 3..5 (0.08): personalKeyVersion must NOT churn cache!
  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'hm-4', original: 'гока', replaced: 'пока', timestamp: Date.now() });
  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'hm-5', original: 'гока', replaced: 'пока', timestamp: Date.now() });
  const stAt5 = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(stAt5.personalKeyVersion, 1, 'Same discount tier (3..5) must not bump personalKeyVersion');
  const tierSameRes = await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' });
  assert.strictEqual(tierSameRes.cached, true, 'LRU cache must remain warm within same discount tier');

  // 6th miss enters tier 6..11 (0.12): personalKeyVersion bumps to 2
  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'hm-6', original: 'гока', replaced: 'пока', timestamp: Date.now() });
  const stAt6 = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(stAt6.personalKeyVersion, 2, 'Entering tier 2 (count=6) must bump personalKeyVersion');

  // Share noise guard: 12 misses on о<-д + 3 misses on о<-в => share of в is 3/15 = 0.20 < 0.25 (must NOT activate о<-в)
  for (let i = 0; i < 12; i += 1) {
    await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: `sh-d-${i}`, original: 'дкно', replaced: 'окно', timestamp: Date.now() });
  }
  for (let i = 0; i < 3; i += 1) {
    await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: `sh-v-${i}`, original: 'вкно', replaced: 'окно', timestamp: Date.now() });
  }
  const stShare = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(
    stShare.personalKeyActivePairs,
    2,
    `Expected only 2 active pairs (г->п and д->о), noisy <25% share pair must stay inactive; got ${stShare.personalKeyActivePairs}`
  );
  console.log('✓ Threshold (>= 3), tie-breaker generalization, quantized version stability & share guard passed');

  // ==========================================================
  // 3. BACKSPACE UNDO & RESETS (T9_CLEAR_TYPING_STATS / T9_CLEAR_STATS / T9_FULL_RESET)
  // ==========================================================
  await env.sendBgMessage({ type: 'T9_CLEAR_TYPING_STATS' });
  const stReset0 = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(stReset0.personalKeyActivePairs, 0);
  assert.strictEqual(stReset0.personalKeyVersion, 0);
  assert.strictEqual((await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' })).autocorrect, 'стать');

  // Build 3 misses (п <- г), verify active, then undo the 3rd via Backspace
  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'un-1', original: 'готом', replaced: 'потом', timestamp: Date.now() });
  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'un-2', original: 'готому', replaced: 'потому', timestamp: Date.now() });
  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'un-3', original: 'гока', replaced: 'пока', timestamp: Date.now() });
  assert.strictEqual((await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' })).autocorrect, 'спать');

  const undoRes = await env.sendBgMessage({ type: 'T9_MARK_AUTOCORRECT_UNDO', id: 'un-3', original: 'гока', replaced: 'пока' });
  assert.strictEqual(undoRes.ok, true);
  // Duplicate undo with same ID must be idempotent
  const dupUndo = await env.sendBgMessage({ type: 'T9_MARK_AUTOCORRECT_UNDO', id: 'un-3', original: 'гока', replaced: 'пока' });
  assert.strictEqual(dupUndo.ok, false);

  const stAfterUndo = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(stAfterUndo.typingStats.keyMisses['п'].wrong['г'], 2, 'Undo must decrement keyMisses 3 -> 2');
  assert.strictEqual(stAfterUndo.personalKeyActivePairs, 0, 'Undo below threshold must deactivate pair');
  assert.strictEqual(stAfterUndo.personalKeyVersion, 2, 'Deactivation via undo must bump personalKeyVersion');
  assert.strictEqual((await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' })).autocorrect, 'стать');

  // Re-activate and test T9_CLEAR_STATS
  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'cs-1', original: 'гока', replaced: 'пока', timestamp: Date.now() });
  assert.strictEqual((await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' })).autocorrect, 'спать');
  await env.sendBgMessage({ type: 'T9_CLEAR_STATS' });
  const stAfterClearStats = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(stAfterClearStats.personalKeyActivePairs, 0);
  assert.strictEqual(stAfterClearStats.personalKeyVersion, 0);
  assert.strictEqual((await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' })).autocorrect, 'стать');

  // Re-activate and test T9_FULL_RESET
  for (let i = 0; i < 3; i += 1) {
    await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: `fr-${i}`, original: 'гока', replaced: 'пока', timestamp: Date.now() });
  }
  assert.strictEqual((await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' })).autocorrect, 'спать');
  await env.sendBgMessage({ type: 'T9_FULL_RESET' });
  const stAfterFullReset = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(stAfterFullReset.personalKeyActivePairs, 0);
  assert.strictEqual(stAfterFullReset.personalKeyVersion, 0);
  assert.strictEqual((await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' })).autocorrect, 'стать');
  console.log('✓ Backspace undo subtraction & all 3 reset paths verified');

  // ==========================================================
  // 4. SETTINGS RESPECT (adaptiveAutocorrect=false) & FP GUARDS
  // ==========================================================
  for (let i = 0; i < 12; i += 1) {
    await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: `max-${i}`, original: 'гока', replaced: 'пока', timestamp: Date.now() });
  }
  assert.strictEqual((await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' })).autocorrect, 'спать');

  // Per-message override adaptiveAutocorrect: false
  const msgOff = await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать', adaptiveAutocorrect: false });
  assert.strictEqual(msgOff.autocorrect, 'стать', 'Per-message adaptiveAutocorrect=false must disable personal model');

  // Storage setting adaptiveAutocorrect: false
  await clientChrome.storage.local.set({ adaptiveAutocorrect: false });
  await tick(30);
  const storeOff = await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' });
  assert.strictEqual(storeOff.autocorrect, 'стать', 'Setting adaptiveAutocorrect=false must disable personal model');

  await clientChrome.storage.local.set({ adaptiveAutocorrect: true });
  await tick(30);
  const storeOn = await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' });
  assert.strictEqual(storeOn.autocorrect, 'спать', 'Re-enabling adaptiveAutocorrect must restore personal model');

  // Train another pair at max tier and verify zero false positives on valid words, slang, caps, short words & suppressed words
  for (let i = 0; i < 12; i += 1) {
    await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: `fp-${i}`, original: 'врлосы', replaced: 'волосы', timestamp: Date.now() });
  }
  for (const safe of ['дом', 'код', 'лес', 'мир', 'hello', 'вайб', 'кринж', 'деплой', 'HTML', 'МФЦ', 'он', 'да']) {
    const r = await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: safe });
    assert.strictEqual(r.autocorrect, null, `Protected/valid word "${safe}" must NEVER be altered by personal model`);
  }
  await env.sendBgMessage({ type: 'T9_SUPPRESS_AUTOCORRECT', original: 'сгать', replaced: 'спать', mode: 'pair', source: 'manual' });
  assert.strictEqual(
    (await env.sendBgMessage({ type: 'T9_AUTOCORRECT', word: 'сгать' })).autocorrect,
    null,
    'Explicitly suppressed pair must remain protected'
  );
  await env.sendBgMessage({ type: 'T9_CLEAR_SUPPRESSED_AUTOCORRECTS' });
  console.log('✓ adaptiveAutocorrect toggle & zero-FP protection guards verified');

  // ==========================================================
  // 5. OPTIONS UI RENDERING (#heatmap-engine-status)
  // ==========================================================
  const optionsHtml = fs.readFileSync(path.join(ROOT, 'options.html'), 'utf8');
  assert(optionsHtml.includes('id="heatmap-engine-status"'), 'options.html must contain #heatmap-engine-status');

  const optJsIds = [...sources['options.js'].matchAll(/document\.getElementById\('([^']+)'\)/g)].map((m) => m[1]);
  for (const id of optJsIds) {
    assert(optionsHtml.includes(`id="${id}"`), `options.html missing #${id}`);
  }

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
  for (const tab of ['typing', 'suggestions', 'languages', 'appearance', 'dictionaries', 'privacy', 'data']) {
    mkO('button', null, { class: tab === 'typing' ? 'tab-btn is-active' : 'tab-btn', 'data-tab': tab });
    const p = mkO('section', `panel-${tab}`, { class: 'tab-panel' });
    p.hidden = tab !== 'typing';
  }
  for (const id of optJsIds) {
    if (optDoc.getElementById(id)) continue;
    let tag = 'div';
    let attrs = {};
    if (id.startsWith('opt-')) {
      if ([
        'opt-aggressiveness',
        'opt-yo-mode',
        'opt-accept-key',
        'opt-digit-mode',
        'opt-priority-language',
        'opt-layout-direction',
        'opt-popup-layout',
        'opt-popup-placement',
        'opt-popup-density',
        'opt-snippet-trigger',
        'opt-site-mode'
      ].includes(id)) {
        tag = 'select';
      } else if ([
        'opt-min-prefix',
        'opt-min-autocorrect',
        'opt-max-suggestions',
        'opt-popup-delay',
        'opt-popup-font-size',
        'opt-popup-radius',
        'opt-popup-opacity',
        'opt-toast-duration',
        'opt-learn-threshold'
      ].includes(id)) {
        tag = 'input';
        attrs = { type: 'range' };
      } else {
        tag = 'input';
        attrs = { type: 'checkbox' };
      }
    } else if (id.startsWith('exp-')) {
      tag = 'input';
      attrs = { type: 'checkbox', checked: true };
    } else if (id.startsWith('btn-')) {
      tag = 'button';
    } else if (id === 'input-bulk-words' || id === 'input-snippet-expansion') {
      tag = 'textarea';
      attrs = { 'data-t9-ignore': 'true' };
    } else if (id === 'input-snippet-case-sensitive' || id === 'filter-undone-only') {
      tag = 'input';
      attrs = { type: 'checkbox' };
    } else if (id === 'input-import-json') {
      tag = 'input';
      attrs = { type: 'file' };
    } else if (id.startsWith('input-')) {
      tag = 'input';
      attrs = { type: 'text' };
    } else if (id.endsWith('-form')) {
      tag = 'form';
    } else if (id === 'snippets-table-body' || id === 'autocorrect-log-body') {
      tag = 'tbody';
    } else if (id.endsWith('-list')) {
      tag = 'ul';
    }
    mkO(tag, id, attrs);
  }

  const optCtx = vm.createContext({
    console,
    Date,
    Math,
    Array,
    Object,
    JSON,
    Promise,
    Set,
    Map,
    RegExp,
    Number,
    String,
    Boolean,
    parseFloat,
    parseInt,
    isNaN,
    URL,
    Blob: globalThis.Blob,
    performance: globalThis.performance,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (f) => f(),
    navigator: { userAgent: 'Chrome/130' },
    window: {
      location: { href: 'chrome-extension://id/options.html#data', hash: '#data', protocol: 'chrome-extension:', hostname: 'id' },
      innerWidth: 1200,
      innerHeight: 800,
      scrollX: 0,
      scrollY: 0,
      getSelection: () => optDoc.getSelection(),
      getComputedStyle: () => ({ font: '14px sans-serif', lineHeight: '20px' }),
      addEventListener() {},
      matchMedia: () => ({ matches: false })
    },
    document: optDoc,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    Element: MockElement,
    HTMLElement: MockElement,
    HTMLInputElement: MockHTMLInputElement,
    HTMLTextAreaElement: MockHTMLTextAreaElement,
    Event: MockEvent,
    CustomEvent: MockEvent,
    KeyboardEvent: MockEvent,
    chrome: clientChrome
  });
  optCtx.globalThis = optCtx;
  vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['options.js'], optCtx);
  await tick(60);

  const statusEl = optDoc.getElementById('heatmap-engine-status');
  assert(statusEl.textContent.includes('Активно в движке: 2 пары клавиш'), `Expected 2 active pairs in UI, got "${statusEl.textContent}"`);
  assert(statusEl.classList.contains('is-active'), 'Active heatmap engine status must have .is-active');

  // Toggle adaptiveAutocorrect off -> status reflects disabled state
  const adaptiveCb = optDoc.getElementById('opt-adaptive-autocorrect');
  adaptiveCb.checked = false;
  adaptiveCb.dispatchEvent(new MockEvent('change', { bubbles: true }));
  await tick(30);
  assert(statusEl.textContent.includes('Персональная модель отключена'), `Expected disabled status, got "${statusEl.textContent}"`);
  assert(!statusEl.classList.contains('is-active'), 'Disabled status must not have .is-active');

  // Re-enable adaptiveAutocorrect -> status restores active state
  adaptiveCb.checked = true;
  adaptiveCb.dispatchEvent(new MockEvent('change', { bubbles: true }));
  await tick(30);
  assert(statusEl.textContent.includes('Активно в движке: 2 пары клавиш'));
  assert(statusEl.classList.contains('is-active'));

  // Reset typing stats button -> 0 active pairs
  optDoc.getElementById('btn-reset-typing-stats').click();
  await tick(40);
  assert(statusEl.textContent.includes('Активно в движке: 0 пар клавиш'), `Expected 0 active pairs after reset, got "${statusEl.textContent}"`);
  assert(!statusEl.classList.contains('is-active'));
  console.log('✓ Options UI heatmap active-pairs status rendering verified');
}

run().catch((err) => {
  console.error('PERSONAL HEATMAP TEST FAILED:', err);
  process.exitCode = 1;
});
