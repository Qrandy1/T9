const { visualText } = require('./helpers/mock_private_display');
const fs = require('fs');
const path = require('path');
const { asAdminChrome } = require('./helpers/mock_sender');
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
      'options.js',
      'popup.js',
      'build.js'
    ],
    initialStorage: {
      autoCapitalize: false,
      smartRussianCommas: false,
      showAutocorrectToast: true,
      toastDurationMs: 1200,
      selectionToolbarEnabled: true,
      inlineCalculatorEnabled: true,
      translitSuggestions: true,
      backspaceUndoEnabled: true
    }
  });
  console.log('✓ Static CSP & VM-compat check passed (no eval, new Function, or Uint32Array)');

  const { sources, clientChrome, doc, getHost } = env;
  const bootStats = await env.sendBgMessage({ type: 'T9_STATS', waitSymSpell: true });
  assert(bootStats.ok && bootStats.totalWords >= 570000);
  await tick(40);

  const inp = doc.createElement('input');
  inp.type = 'text';
  doc.body.appendChild(inp);

  const pwd = doc.createElement('input');
  pwd.type = 'password';
  doc.body.appendChild(pwd);

  const cmWrap = doc.createElement('div');
  cmWrap.className = 'cm-editor';
  const cmInput = doc.createElement('textarea');
  cmWrap.appendChild(cmInput);
  doc.body.appendChild(cmWrap);

  const ce = doc.createElement('div');
  ce.setAttribute('contenteditable', 'true');
  doc.body.appendChild(ce);

  const getPopupItems = () => [...getHost().shadowRoot.querySelectorAll('.t9-item')];
  const getPopupWord = (li) => visualText(li.querySelector('.t9-word'));
  const isPopupOpen = () => {
    const h = getHost();
    return Boolean(h && h.shadowRoot.querySelector('.t9-popup').classList.contains('is-open'));
  };

  async function setInputExpr(el, text) {
    el.focus();
    el.value = text;
    el.setSelectionRange(text.length, text.length);
    el.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: text.slice(-1) }));
    await tick(35);
  }

  // ==========================================================
  // 1. INLINE CALCULATOR & UNIT CONVERTER (=)
  // ==========================================================
  const calcCases = [
    ['=2450*1.2', '2940', '2450*1.2 = 2940'],
    ['=(1500+320)/4', '455', '(1500+320)/4 = 455'],
    ['=15% от 8400', '1260', '15% от 8400 = 1260'],
    ['=100+20%', '120', '100+20% = 120'],
    ['=100-20%', '80', '100-20% = 80'],
    ['=120 км в мили', '74.56 миль', '120 км = 74.56 миль'],
    ['=25 c в f', '77 °F', '25 c = 77 °F'],
    ['=512 мб в гб', '0.5 ГБ', '512 мб = 0.5 ГБ'],
    ['=3 ч 40 мин в мин', '220 мин', '3 ч 40 мин = 220 мин'],
    ['=10 кг в фунты', '22.05 фунта', '10 кг = 22.05 фунта'],
    ['=100 km to mi', '62.14 mi', '100 km = 62.14 mi'],
    ['=32 f to c', '0 °C', '32 f = 0 °C'],
    ['Сумма =10+2*5', '20', '10+2*5 = 20']
  ];
  for (const [expr, exp0, exp1] of calcCases) {
    await setInputExpr(inp, expr);
    assert(isPopupOpen(), `Popup must open for "${expr}"`);
    const items = getPopupItems();
    assert.strictEqual(getPopupWord(items[0]), exp0, `Calc "${expr}" item[0]`);
    assert.strictEqual(getPopupWord(items[1]), exp1, `Calc "${expr}" item[1]`);
  }

  // Negative calc guards
  for (const bad of ['=42', '==2+2', '!=2+2', 'https://a.b?x=2+2', '=1/0', '=']) {
    await setInputExpr(inp, bad);
    assert(
      !isPopupOpen() || getPopupItems().every((li) => !visualText(li).includes('ответ')),
      `Calc must NOT trigger for "${bad}"`
    );
  }

  // Bare digit mode must NOT hijack digits inside "=2+2"
  clientChrome.storage.local.set({ digitSelectionMode: 'digits' });
  await tick(20);
  await setInputExpr(inp, '=2+');
  const dEv = new MockEvent('keydown', { key: '2', bubbles: true, cancelable: true });
  inp.dispatchEvent(dEv);
  assert.strictEqual(dEv.defaultPrevented, false, 'Bare digits mode must NOT hijack digit "2" while typing "=2+2"');
  clientChrome.storage.local.set({ digitSelectionMode: 'alt_digits' });
  await tick(20);

  // Tab accepts result-only (option 0), ArrowDown + Tab accepts with-expression (option 1)
  await setInputExpr(inp, '=2450*1.2');
  const tabCalc0 = new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  inp.dispatchEvent(tabCalc0);
  assert.strictEqual(tabCalc0.defaultPrevented, true);
  assert.strictEqual(inp.value, '2940');

  await setInputExpr(inp, 'Итого: =100+20%');
  inp.dispatchEvent(new MockEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  inp.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.strictEqual(inp.value, 'Итого: 100+20% = 120');

  // Spaces inside "=120 км в мили" must not trigger autocorrect or close popup
  await setInputExpr(inp, '=120 км');
  const spCalc = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  inp.dispatchEvent(spCalc);
  assert.strictEqual(spCalc.defaultPrevented, false);

  // Contenteditable support for multi-word conversion
  ce.focus();
  const ceTn = doc.createTextNode('=3 ч 40 мин в мин');
  ce.textContent = '';
  ce.appendChild(ceTn);
  doc.getSelection().collapse(ceTn, ceTn.data.length);
  ce.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 'н' }));
  await tick(35);
  assert(isPopupOpen(), 'Calc must open in contenteditable');
  assert.strictEqual(getPopupWord(getPopupItems()[0]), '220 мин');
  ce.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.strictEqual(ce.textContent, '220 мин');

  // Password field & code editor exclusion
  await setInputExpr(pwd, '=2+2');
  assert(!isPopupOpen(), 'Calc must NEVER open in password field');
  await setInputExpr(cmInput, '=2+2');
  assert(!isPopupOpen(), 'Calc must NEVER open in code editor');

  // Toggle inlineCalculatorEnabled = false
  clientChrome.storage.local.set({ inlineCalculatorEnabled: false });
  await tick(20);
  await setInputExpr(inp, '=2+2');
  assert(!isPopupOpen(), 'Calc must not open when inlineCalculatorEnabled=false');
  clientChrome.storage.local.set({ inlineCalculatorEnabled: true });
  await tick(20);
  console.log('✓ Inline calculator & offline unit converter tests passed');

  // ==========================================================
  // 2. SMART TRANSLITERATION (Selection Toolbar + On-the-fly)
  // ==========================================================
  inp.focus();
  inp.value = 'Privet kak dela? Spasibo bolshoe! horosho, shashlyk, schastye, yabloko, PRIVET https://a.b';
  inp.setSelectionRange(0, inp.value.length);
  inp.dispatchEvent(new MockEvent('mouseup', { bubbles: true }));
  await tick(40);
  const trBtn = [...getHost().shadowRoot.querySelectorAll('.t9-sel-btn')].find(
    (b) => b.dataset && b.dataset.action === 'translit'
  );
  assert(trBtn, 'Selection toolbar must contain "Транслит" button');
  assert.strictEqual(trBtn.textContent, 'Транслит');
  trBtn.click();
  await tick(60);
  assert.strictEqual(
    inp.value,
    'Привет как дела? Спасибо большое! хорошо, шашлык, счастье, яблоко, ПРИВЕТ https://a.b'
  );

  // On-the-fly translit suggestions
  for (const [lat, cyr] of [
    ['privet', 'привет'],
    ['spasibo', 'спасибо'],
    ['shashlyk', 'шашлык'],
    ['schastye', 'счастье'],
    ['yabloko', 'яблоко']
  ]) {
    await setInputExpr(inp, lat);
    assert(isPopupOpen(), `Popup must open for translit "${lat}"`);
    const words = getPopupItems().map(getPopupWord);
    assert(words.includes(cyr), `Expected "${cyr}" in suggestions for "${lat}", got [${words.join(', ')}]`);
    const trRow = getPopupItems().find((li) => getPopupWord(li) === cyr);
    assert(trRow.querySelector('.t9-badge').textContent.includes('транслит'), 'Translit badge must be shown');
  }

  // Must NOT interfere with normal English words
  for (const enW of ['hello', 'world', 'net', 'bank', 'sport', 'code', 'test']) {
    await setInputExpr(inp, enW);
    const words = isPopupOpen() ? getPopupItems().map(getPopupWord) : [];
    assert(
      !words.some((w) => /[а-яё]/i.test(w)),
      `EN word "${enW}" must not get Cyrillic translit suggestion, got [${words.join(', ')}]`
    );
  }

  // Space after "privet" must NOT force translit autocorrect
  await setInputExpr(inp, 'privet');
  const spPrivet = new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  inp.dispatchEvent(spPrivet);
  assert.strictEqual(spPrivet.defaultPrevented, false, 'Translit must be suggestion-only, not forced on Space');
  await tick(30);

  // Toggle translitSuggestions = false
  clientChrome.storage.local.set({ translitSuggestions: false });
  await tick(20);
  await setInputExpr(inp, 'spasibo');
  assert(
    !isPopupOpen() || !getPopupItems().some((li) => getPopupWord(li) === 'спасибо'),
    'translitSuggestions=false must disable on-the-fly translit'
  );
  clientChrome.storage.local.set({ translitSuggestions: true });
  await tick(20);
  console.log('✓ Smart transliteration (toolbar + on-the-fly + EN guards) tests passed');

  // ==========================================================
  // 3. LOCAL TYPING STATS & KEYBOARD HEATMAP + OPTIONS DASHBOARD
  // ==========================================================
  await env.sendBgMessage({ type: 'T9_CLEAR_TYPING_STATS' });

  await env.sendBgMessage({
    type: 'T9_LOG_AUTOCORRECT',
    id: 'ac-t1',
    original: 'привеи',
    replaced: 'привет',
    timestamp: Date.now()
  });
  await env.sendBgMessage({
    type: 'T9_LOG_AUTOCORRECT',
    id: 'ac-t2',
    original: 'привеи',
    replaced: 'привет',
    timestamp: Date.now()
  });
  await env.sendBgMessage({
    type: 'T9_LOG_AUTOCORRECT',
    id: 'ac-t3',
    original: 'ghbdtn',
    replaced: 'привет',
    timestamp: Date.now()
  });
  await env.sendBgMessage({
    type: 'T9_LOG_AUTOCORRECT',
    id: 'ac-undo-me',
    original: 'тестт',
    replaced: 'тест',
    timestamp: Date.now()
  });
  await env.sendBgMessage({
    type: 'T9_MARK_AUTOCORRECT_UNDO',
    id: 'ac-undo-me',
    original: 'тестт',
    replaced: 'тест'
  });

  // Accept suggestion via Tab -> increments suggestions & saved chars
  await setInputExpr(inp, 'здравст');
  assert(isPopupOpen());
  inp.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  await tick(40);

  // Speed burst + sensitive password guard
  await env.sendBgMessage({
    type: 'T9_REPORT_TYPING_STATS',
    speedBursts: [{ chars: 60, durationMs: 12000, at: Date.now() }]
  });
  await setInputExpr(pwd, 'привеи');
  pwd.dispatchEvent(new MockEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
  await tick(40);

  const stNow = await env.sendBgMessage({ type: 'T9_STATS' });
  const ts = stNow.typingStats;
  assert(ts && ts.allTime.corrections === 3, `Expected 3 net corrections after 1 undo, got ${ts && ts.allTime.corrections}`);
  assert.strictEqual(ts.allTime.undos, 1);
  assert(ts.allTime.suggestions >= 1, 'Expected accepted suggestion count >= 1');
  assert(ts.allTime.charsSaved >= 10, 'Expected saved chars >= 10');
  assert.strictEqual(ts.avgCpm, 300, `Expected avgCpm=300, got ${ts.avgCpm}`);
  assert.strictEqual(ts.topTypos[0].original, 'привеи');
  assert.strictEqual(ts.topTypos[0].replaced, 'привет');
  assert.strictEqual(ts.topTypos[0].count, 2);
  assert(ts.keyMisses['т'] && ts.keyMisses['т'].count === 2 && ts.keyMisses['т'].wrong['и'] === 2, 'Key miss matrix must record т -> и (2)');
  assert(!ts.keyMisses['п'], 'Cross-script layout switch ghbdtn -> привет must not pollute keyMisses');

  // Boot options.js against real options.html IDs and verify dashboard rendering & resets
  const optionsHtml = fs.readFileSync(path.join(ROOT, 'options.html'), 'utf8');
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
    chrome: asAdminChrome(clientChrome)
  });
  optCtx.globalThis = optCtx;
  vm.runInContext(sources['languages.js'] + '\n' + sources['settings.js'] + '\n' + sources['options.js'], optCtx);
  await tick(60);

  assert.strictEqual(optDoc.getElementById('stat-speed-val').textContent, '300 зн/мин');
  assert(Number(optDoc.getElementById('stat-all-val').textContent) >= 4);
  assert(optDoc.getElementById('top-typos-list').textContent.includes('привеи → привет'));
  const tKey = optDoc.getElementById('keyboard-heatmap').querySelector('[data-key="т"]');
  assert(tKey && tKey.dataset.heat === '4', `Expected hottest key "т" to have data-heat="4", got ${tKey && tKey.dataset.heat}`);

  // Switch heatmap layout to QWERTY and back
  optDoc.getElementById('btn-heatmap-en').click();
  assert(optDoc.getElementById('keyboard-heatmap').querySelector('[data-key="q"]'), 'QWERTY heatmap must render EN keys');
  optDoc.getElementById('btn-heatmap-ru').click();
  assert(optDoc.getElementById('keyboard-heatmap').querySelector('[data-key="ё"]'), 'ЙЦУКЕН heatmap must render RU keys');

  // Reset typing stats via dashboard button
  optDoc.getElementById('btn-reset-typing-stats').click();
  await tick(40);
  assert.strictEqual(optDoc.getElementById('stat-all-val').textContent, '0');
  assert.strictEqual(optDoc.getElementById('stat-speed-val').textContent, '—');

  // Verify T9_CLEAR_STATS and T9_FULL_RESET clear typingStats
  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'ac-r1', original: 'привеи', replaced: 'привет' });
  await env.sendBgMessage({ type: 'T9_CLEAR_STATS' });
  const afterClearStats = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(afterClearStats.typingStats.allTime.corrections, 0);

  await env.sendBgMessage({ type: 'T9_LOG_AUTOCORRECT', id: 'ac-r2', original: 'привеи', replaced: 'привет' });
  await env.sendBgMessage({ type: 'T9_FULL_RESET' });
  const afterFullReset = await env.sendBgMessage({ type: 'T9_STATS' });
  assert.strictEqual(afterFullReset.typingStats.allTime.corrections, 0);

  console.log('✓ Local typing stats, keyboard heatmap & options dashboard E2E tests passed');
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exitCode = 1;
});
