'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const {
  tick,
  MockEvent,
  MockDocument,
  createRuntimeHarness
} = require('./helpers/mock_env');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');

async function runTests() {
  const env = createRuntimeHarness(ROOT, {
    enabled: true,
    autocorrectTypos: true,
    autocorrectAggressiveness: 'normal',
    yoMode: 'force',
    hyphenSupport: true,
    bigramSuggestions: true,
    semanticRerank: true,
    sessionVocabulary: true,
    showSuggestions: true,
    backspaceUndoEnabled: true,
    adaptiveAutocorrect: true,
    showAutocorrectToast: true,
    maxSuggestions: 5
  });

  const stats = await env.sendBgMessage({ type: 'T9_STATS', waitSymSpell: true });
  assert.strictEqual(stats.ok, true);
  assert(stats.totalWords > 500000);
  assert(stats.ruMorphNounCount > 25000);

  // =========================================================================
  // 1. Smart Split (short 4-char, RU morph-confirmed, EN apostrophe, 3-word)
  // =========================================================================
  const smartSplitPos = [
    { word: 'ятут', expected: 'я тут' },
    { word: 'онне', expected: 'он не' },
    { word: 'тыне', expected: 'ты не' },
    { word: 'вдом', expected: 'в дом' },
    { word: 'кврачу', expected: 'к врачу' },
    { word: 'вмагазине', expected: 'в магазине' },
    { word: 'безошибок', expected: 'без ошибок' },
    { word: 'дляпроекта', expected: 'для проекта' },
    { word: 'idont', expected: "I don't" },
    { word: 'icant', expected: "I can't" },
    { word: 'thankyou', expected: 'thank you' },
    { word: 'goodmorning', expected: 'good morning' },
    { word: 'какдела', expected: 'как дела' },
    { word: 'доброеутро', expected: 'доброе утро' },
    { word: 'янезнаю', expected: 'я не знаю' },
    { word: 'hedoesnt', expected: "he doesn't" }
  ];
  for (const tc of smartSplitPos) {
    const res = await env.sendBgMessage({
      type: 'T9_AUTOCORRECT',
      word: tc.word,
      waitSymSpell: true
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(
      res.autocorrect,
      tc.expected,
      `Smart Split expected "${tc.word}" -> "${tc.expected}", got ${JSON.stringify(res)}`
    );
  }

  // Smart Split anti-FP + soft mode protection
  const smartSplitNeg = [
    { word: 'итак' },
    { word: 'нету' },
    { word: 'созвонимся' },
    { word: 'программирование' },
    { word: 'localhost' },
    { word: 'ятут', aggressiveness: 'soft' },
    { word: 'вдом', aggressiveness: 'soft' },
    { word: 'янезнаю', aggressiveness: 'soft' }
  ];
  for (const tc of smartSplitNeg) {
    const res = await env.sendBgMessage({
      type: 'T9_AUTOCORRECT',
      word: tc.word,
      aggressiveness: tc.aggressiveness,
      waitSymSpell: true
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(
      res.autocorrect,
      null,
      `Smart Split anti-FP failed for "${tc.word}" (aggr=${tc.aggressiveness || 'normal'}): got ${JSON.stringify(res)}`
    );
  }
  console.log(`✓ Smart Split tests passed (${smartSplitPos.length} positive, ${smartSplitNeg.length} anti-FP)`);

  // =========================================================================
  // 2. EN Contractions & Subject/Aux Agreement (0 FP)
  // =========================================================================
  const enAutoPos = [
    { word: 'dont', prevWord: 'i', expected: "don't" },
    { word: 'didnt', prevWord: 'they', expected: "didn't" },
    { word: 'cant', prevWord: 'i', expected: "can't" },
    { word: 'wont', prevWord: 'he', expected: "won't" },
    { word: 'im', prevWord: '', isBOS: true, expected: "I'm" },
    { word: 'ive', prevWord: '', isBOS: true, expected: "I've" },
    { word: 'hes', prevWord: '', isBOS: true, expected: "he's" },
    { word: 'lets', prevWord: '', isBOS: true, expected: "let's" },
    { word: "don't", prevWord: 'he', expected: "doesn't" },
    { word: "doesn't", prevWord: 'they', expected: "don't" },
    { word: 'went', prevWord: 'have', expected: 'gone' },
    { word: 'wrote', prevWord: 'has', expected: 'written' },
    { word: 'went', prevWord: 'did', expected: 'go' },
    { word: 'works', prevWord: "doesn't", expected: 'work' }
  ];
  for (const tc of enAutoPos) {
    const res = await env.sendBgMessage({
      type: 'T9_AUTOCORRECT',
      word: tc.word,
      prevWord: tc.prevWord || '',
      isBOS: Boolean(tc.isBOS),
      waitSymSpell: true
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(
      res.autocorrect,
      tc.expected,
      `EN autocorrect expected "${tc.prevWord || ''} [${tc.word}]" -> "${tc.expected}", got ${JSON.stringify(res)}`
    );
  }

  const enAutoNeg = [
    { word: 'IM', prevWord: '', isBOS: true },
    { word: 'lets', prevWord: 'he' },
    { word: 'lets', prevWord: 'she' },
    { word: 'im', prevWord: 'the' },
    { word: 'cant', prevWord: 'i', aggressiveness: 'soft' },
    { word: 'im', prevWord: '', isBOS: true, aggressiveness: 'soft' },
    { word: 'went', prevWord: 'have', aggressiveness: 'soft' },
    { word: "don't", prevWord: 'he', aggressiveness: 'soft' },
    { word: 'went', prevWord: 'they' },
    { word: 'went', prevWord: 'I' }
  ];
  for (const tc of enAutoNeg) {
    const res = await env.sendBgMessage({
      type: 'T9_AUTOCORRECT',
      word: tc.word,
      prevWord: tc.prevWord || '',
      isBOS: Boolean(tc.isBOS),
      aggressiveness: tc.aggressiveness,
      waitSymSpell: true
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(
      res.autocorrect,
      null,
      `EN anti-FP failed for "${tc.prevWord || ''} [${tc.word}]": got ${JSON.stringify(res)}`
    );
  }
  console.log(`✓ EN contractions & grammar agreement passed (${enAutoPos.length} positive, ${enAutoNeg.length} anti-FP)`);

  // =========================================================================
  // 3. Deep Context: Skip-3/4, Comma Relative-Clause Agreement & Post-Comma Next
  // =========================================================================
  const deepQueries = [
    { prefix: 'ст', prev3Word: 'лежит', prev2Word: 'прямо', prevWord: 'на', topicWords: ['кухня', 'завтрак', 'чашка', 'тарелка'], expected: ['столе'], topK: 2 },
    { prefix: 'пр', prev3Word: 'написать', prev2Word: 'очень', prevWord: 'длинную', topicWords: ['сервере', 'код', 'система'], expected: ['программу'], topK: 1 },
    { prefix: 'ка', prev3Word: 'оплатить', prev2Word: 'новой', prevWord: 'банковской', topicWords: ['банк', 'счет', 'деньги', 'магазин'], expected: ['картой', 'карточкой'], topK: 3 },
    { prefix: 'кот', prevPunct: ',', prevClauseWord: 'машина', expected: ['которая'], topK: 1 },
    { prefix: 'кот', prevPunct: ',', prevClauseWord: 'письмо', expected: ['которое'], topK: 1 },
    { prefix: 'кот', prevPunct: ',', prevClauseWord: 'документы', expected: ['которые'], topK: 1 },
    { prefix: 'кот', prevPunct: ',', prevClauseWord: 'дом', expected: ['который'], topK: 1 }
  ];
  for (const dq of deepQueries) {
    const res = await env.sendBgMessage({
      type: 'T9_QUERY',
      prefix: dq.prefix,
      prevWord: dq.prevWord || '',
      prev2Word: dq.prev2Word || '',
      prev3Word: dq.prev3Word || '',
      prev4Word: dq.prev4Word || '',
      prevPunct: dq.prevPunct || '',
      prevClauseWord: dq.prevClauseWord || '',
      topicWords: dq.topicWords || [],
      semanticRerank: true,
      limit: 5
    });
    assert.strictEqual(res.ok, true);
    const slice = res.suggestions.slice(0, dq.topK || 1);
    assert(
      slice.some((w) => dq.expected.includes(w)),
      `Deep context "${dq.prev3Word || ''} ${dq.prev2Word || ''} ${dq.prevWord || ''}${dq.prevPunct || ''} ${dq.prefix}" expected ${JSON.stringify(dq.expected)} in Top-${dq.topK || 1}, got ${JSON.stringify(res.suggestions)}`
    );
  }

  // Post-comma T9_NEXT_WORD
  const nwCommaFem = await env.sendBgMessage({
    type: 'T9_NEXT_WORD',
    prevWord: '',
    prevPunct: ',',
    prevClauseWord: 'машина',
    limit: 5
  });
  assert.strictEqual(nwCommaFem.ok, true);
  assert.strictEqual(nwCommaFem.suggestions[0], 'которая', `Expected "которая" #1 after "машина, ", got ${JSON.stringify(nwCommaFem.suggestions)}`);
  assert(nwCommaFem.suggestions.includes('что') && nwCommaFem.suggestions.includes('но'));

  const nwCommaPl = await env.sendBgMessage({
    type: 'T9_NEXT_WORD',
    prevWord: '',
    prevPunct: ',',
    prevClauseWord: 'документы',
    limit: 5
  });
  assert.strictEqual(nwCommaPl.suggestions[0], 'которые');

  const nwCommaEn = await env.sendBgMessage({
    type: 'T9_NEXT_WORD',
    prevWord: '',
    prevPunct: ',',
    prevClauseWord: 'project',
    limit: 5
  });
  assert(nwCommaEn.suggestions.includes('but') && nwCommaEn.suggestions.includes('which'));
  console.log('✓ Deep context (skip-3/4 + comma relative clause + post-comma next-word) passed');

  // =========================================================================
  // 4. Retroactive Lookback Autocorrection (engine + E2E input/CE + Backspace Undo)
  // =========================================================================
  const lookbackPos = [
    { prev2Word: '', prevWord: 'a', word: 'apple', expected: 'an apple', prevRepl: 'an' },
    { prev2Word: '', prevWord: 'a', word: 'hour', expected: 'an hour', prevRepl: 'an' },
    { prev2Word: '', prevWord: 'an', word: 'book', expected: 'a book', prevRepl: 'a' },
    { prev2Word: '', prevWord: 'an', word: 'user', expected: 'a user', prevRepl: 'a' },
    { prev2Word: '', prevWord: 'i', word: 'think', expected: 'I think', prevRepl: 'I' },
    { prev2Word: '', prevWord: 'ill', word: 'go', expected: "I'll go", prevRepl: "I'll" },
    { prev2Word: '', prevWord: 'its', word: 'a', expected: "it's a", prevRepl: "it's" },
    { prev2Word: '', prevWord: 'were', word: 'going', expected: "we're going", prevRepl: "we're" },
    { prev2Word: '', prevWord: 'well', word: 'see', expected: "we'll see", prevRepl: "we'll" },
    { prev2Word: '', prevWord: 'все', word: 'равно', expected: 'всё равно', prevRepl: 'всё' },
    { prev2Word: '', prevWord: 'ни', word: 'кто', expected: 'никто', prevRepl: null },
    { prev2Word: '', prevWord: 'где', word: 'то', expected: 'где-то', prevRepl: null },
    { prev2Word: '', prevWord: 'кок', word: 'дела', expected: 'как дела', prevRepl: 'как' }
  ];
  for (const tc of lookbackPos) {
    const res = await env.sendBgMessage({
      type: 'T9_AUTOCORRECT',
      prev2Word: tc.prev2Word,
      prevWord: tc.prevWord,
      word: tc.word,
      waitSymSpell: true
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.replacePrevWord, true, `Expected replacePrevWord=true for "${tc.prevWord} ${tc.word}", got ${JSON.stringify(res)}`);
    assert.strictEqual(res.autocorrect, tc.expected, `Expected lookback "${tc.prevWord} ${tc.word}" -> "${tc.expected}", got ${JSON.stringify(res)}`);
    assert.strictEqual(res.prevReplacement || null, tc.prevRepl);
  }

  const lookbackNeg = [
    { prev2Word: '', prevWord: 'a', word: 'user' },
    { prev2Word: '', prevWord: 'a', word: 'one' },
    { prev2Word: '', prevWord: 'an', word: 'hour' },
    { prev2Word: '', prevWord: 'an', word: 'HTML' },
    { prev2Word: 'plan', prevWord: 'a', word: 'or' },
    { prev2Word: 'feel', prevWord: 'ill', word: 'go' },
    { prev2Word: 'in', prevWord: 'its', word: 'place' },
    { prev2Word: 'they', prevWord: 'were', word: 'going' },
    { prev2Word: 'very', prevWord: 'well', word: 'see' },
    { prev2Word: 'for', prevWord: 'i', word: 'see' },
    { prev2Word: '', prevWord: 'все', word: 'люди' },
    { prev2Word: 'если', prevWord: 'что', word: 'то' },
    { prev2Word: '', prevWord: 'a', word: 'apple', aggressiveness: 'soft' },
    { prev2Word: '', prevWord: 'все', word: 'равно', aggressiveness: 'soft' }
  ];
  for (const tc of lookbackNeg) {
    const res = await env.sendBgMessage({
      type: 'T9_AUTOCORRECT',
      prev2Word: tc.prev2Word,
      prevWord: tc.prevWord,
      word: tc.word,
      aggressiveness: tc.aggressiveness,
      waitSymSpell: true
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(
      res.autocorrect,
      null,
      `Lookback anti-FP violated for "${tc.prev2Word} ${tc.prevWord} ${tc.word}": got ${JSON.stringify(res)}`
    );
  }
  console.log(`✓ Retroactive lookback engine tests passed (${lookbackPos.length} positive, ${lookbackNeg.length} anti-FP)`);

  // =========================================================================
  // 5. E2E Content Script: Session Vocabulary (RAM-only, privacy, inflection)
  //    + Lookback replacement preserving 2nd word case + Backspace Undo
  // =========================================================================
  const article = env.doc.createElement('article');
  article.appendChild(
    env.doc.createTextNode(
      'Коллега Константин настроил кластер PostgreSQL и ClickHouse. Пишите на secret@example.com или ключ abcd12345678.'
    )
  );
  env.doc.body.appendChild(article);

  // Скрытый и чувствительный контент НЕ должен попадать в Session Vocabulary
  const hiddenDiv = env.doc.createElement('div');
  hiddenDiv.setAttribute('aria-hidden', 'true');
  hiddenDiv.appendChild(env.doc.createTextNode('СекретныйТокенСкрытый'));
  env.doc.body.appendChild(hiddenDiv);

  const pwdInput = env.doc.createElement('input');
  pwdInput.type = 'password';
  pwdInput.value = 'SuperSecretPasswordXYZ';
  env.doc.body.appendChild(pwdInput);

  const inp = env.doc.createElement('input');
  inp.type = 'text';
  env.doc.body.appendChild(inp);
  inp.focus();

  // 5a) Session Vocabulary: "для Кон" -> "Константина" + "Post" -> "PostgreSQL"
  inp.value = 'для Кон';
  inp.setSelectionRange(inp.value.length, inp.value.length);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 'н' }));
  await tick(40);
  const host = env.getHost();
  const listItems1 = host && host.shadowRoot ? host.shadowRoot.querySelectorAll('.t9-item') : [];
  const rendered1 = listItems1.map((el) => el.textContent);
  assert(
    rendered1.some((t) => t.includes('Константина')),
    `Expected inflected Session Vocabulary "Константина" for "для Кон", got ${JSON.stringify(rendered1)}`
  );

  // Verify nothing from Session Vocabulary leaked into chrome.storage.local or userDict!
  assert.strictEqual(Object.keys(env.storageData.userDict || {}).length, 0, 'Session Vocabulary must NEVER write to storage userDict');

  // Verify hidden/password/email/digit tokens were NOT picked up (true E2E through input!)
  inp.value = 'СекретныйТ';
  inp.setSelectionRange(inp.value.length, inp.value.length);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 'Т' }));
  await tick(40);
  const hiddenRendered = (host && host.shadowRoot ? host.shadowRoot.querySelectorAll('.t9-item') : []).map((el) => el.textContent);
  assert(!hiddenRendered.some((t) => t.includes('СекретныйТокенСкрытый')), 'aria-hidden text must never enter Session Vocabulary');

  inp.value = 'SuperSec';
  inp.setSelectionRange(inp.value.length, inp.value.length);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 'c' }));
  await tick(40);
  const pwdRendered = (host && host.shadowRoot ? host.shadowRoot.querySelectorAll('.t9-item') : []).map((el) => el.textContent);
  assert(!pwdRendered.some((t) => t.includes('SuperSecretPasswordXYZ')), 'password input text must never enter Session Vocabulary');

  // Verify PostgreSQL suggested from page RAM vocab
  inp.value = 'Post';
  inp.setSelectionRange(inp.value.length, inp.value.length);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 't' }));
  await tick(40);
  const pgRendered = (host && host.shadowRoot ? host.shadowRoot.querySelectorAll('.t9-item') : []).map((el) => el.textContent);
  assert(pgRendered.some((t) => t.includes('PostgreSQL')), `Expected PostgreSQL from page Session Vocab, got ${JSON.stringify(pgRendered)}`);

  // Verify ClickHouse is protected from autocorrection when on page
  inp.value = 'ClickHouse';
  inp.setSelectionRange(inp.value.length, inp.value.length);
  const spClick = new MockEvent('keydown', { bubbles: true, cancelable: true, key: ' ', code: 'Space' });
  inp.dispatchEvent(spClick);
  if (!spClick.defaultPrevented) {
    inp.value = 'ClickHouse ';
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
  await tick(50);
  assert.strictEqual(inp.value, 'ClickHouse ', `Page term ClickHouse must be protected from autocorrect, got "${inp.value}"`);

  // 5b) E2E Lookback in input preserving 2nd word case ("a Apple " -> "an Apple ") + Backspace Undo
  inp.value = 'a Apple';
  inp.setSelectionRange(inp.value.length, inp.value.length);
  const spEv = new MockEvent('keydown', { bubbles: true, cancelable: true, key: ' ', code: 'Space' });
  inp.dispatchEvent(spEv);
  if (!spEv.defaultPrevented) {
    inp.value = 'a Apple ';
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
  await tick(50);
  assert.strictEqual(inp.value, 'an Apple ', `Expected E2E lookback "a Apple " -> "an Apple ", got "${inp.value}"`);

  // One Backspace immediately restores "a Apple "
  const bsEv = new MockEvent('keydown', { bubbles: true, cancelable: true, key: 'Backspace', code: 'Backspace' });
  inp.dispatchEvent(bsEv);
  await tick(20);
  assert.strictEqual(bsEv.defaultPrevented, true, 'Backspace Undo must intercept keydown');
  assert.strictEqual(inp.value, 'a Apple ', `Expected Backspace Undo to restore "a Apple ", got "${inp.value}"`);

  // 5c) E2E Lookback in contenteditable ("все равно " -> "всё равно ") + Backspace Undo
  const ce = env.doc.createElement('div');
  ce.setAttribute('contenteditable', 'true');
  const ceTxt = env.doc.createTextNode('все равно');
  ce.appendChild(ceTxt);
  env.doc.body.appendChild(ce);
  ce.focus();
  const rCe = env.doc.createRange();
  rCe.setStart(ceTxt, ceTxt.data.length);
  rCe.setEnd(ceTxt, ceTxt.data.length);
  env.doc.getSelection().removeAllRanges();
  env.doc.getSelection().addRange(rCe);

  const spCe = new MockEvent('keydown', { bubbles: true, cancelable: true, key: ' ', code: 'Space' });
  ce.dispatchEvent(spCe);
  if (!spCe.defaultPrevented) {
    ceTxt.data = 'все равно ';
    rCe.setStart(ceTxt, ceTxt.data.length);
    rCe.setEnd(ceTxt, ceTxt.data.length);
  }
  await tick(50);
  assert.strictEqual(ce.textContent, 'всё равно ', `Expected CE lookback "все равно " -> "всё равно ", got "${ce.textContent}"`);

  const bsCe = new MockEvent('keydown', { bubbles: true, cancelable: true, key: 'Backspace', code: 'Backspace' });
  ce.dispatchEvent(bsCe);
  await tick(20);
  assert.strictEqual(bsCe.defaultPrevented, true);
  assert.strictEqual(ce.textContent, 'все равно ', `Expected CE Backspace Undo to restore "все равно ", got "${ce.textContent}"`);

  // 5d) Options UI toggle #opt-session-vocabulary
  const optionsHtml = fs.readFileSync(path.join(ROOT, 'options.html'), 'utf8');
  const optionsSrc = fs.readFileSync(path.join(ROOT, 'options.js'), 'utf8');
  assert(optionsHtml.includes('id="opt-session-vocabulary"'), 'options.html must include #opt-session-vocabulary');
  const optDoc = new MockDocument();
  const htmlIds = [...optionsHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  for (const id of htmlIds) {
    let tag = 'div';
    const attrs = {};
    if (id.startsWith('opt-')) {
      if (['opt-aggressiveness', 'opt-yo-mode', 'opt-accept-key', 'opt-digit-mode', 'opt-priority-language', 'opt-layout-direction', 'opt-popup-layout', 'opt-popup-placement', 'opt-popup-density', 'opt-snippet-trigger', 'opt-site-mode'].includes(id)) {
        tag = 'select';
      } else if (['opt-min-prefix', 'opt-min-autocorrect', 'opt-max-suggestions', 'opt-popup-delay', 'opt-popup-font-size', 'opt-popup-radius', 'opt-popup-opacity', 'opt-toast-duration', 'opt-learn-threshold'].includes(id)) {
        tag = 'input'; attrs.type = 'range';
      } else if (id === 'opt-accent-color') {
        tag = 'input'; attrs.type = 'color';
      } else {
        tag = 'input'; attrs.type = 'checkbox';
      }
    } else if (id.startsWith('exp-')) {
      tag = 'input'; attrs.type = 'checkbox'; attrs.checked = true;
    } else if (id.startsWith('btn-')) {
      tag = 'button';
    } else if (id === 'input-bulk-words' || id === 'input-snippet-expansion') {
      tag = 'textarea';
    } else if (id === 'input-snippet-case-sensitive' || id === 'filter-undone-only') {
      tag = 'input'; attrs.type = 'checkbox';
    } else if (id === 'input-import-json') {
      tag = 'input'; attrs.type = 'file';
    } else if (id.startsWith('input-')) {
      tag = 'input'; attrs.type = 'text';
    } else if (id.endsWith('-form')) {
      tag = 'form';
    } else if (id === 'snippets-table-body' || id === 'autocorrect-log-body') {
      tag = 'tbody';
    } else if (id.endsWith('-list')) {
      tag = 'ul';
    }
    const el = optDoc.createElement(tag);
    el.setAttribute('id', id);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'checked') el.checked = Boolean(v);
      else el.setAttribute(k, v);
    }
    optDoc.body.appendChild(el);
  }
  const optCtx = vm.createContext({
    console, Date, Math, Array, Object, JSON, Promise, Set, Map, RegExp, Number, String, Boolean, parseFloat, parseInt, isNaN,
    URL, performance: globalThis.performance, setTimeout, clearTimeout, requestAnimationFrame: (f) => f(),
    navigator: { userAgent: 'Chrome/130' },
    window: { location: { href: 'chrome-extension://id/options.html', protocol: 'chrome-extension:', hostname: 'id' }, innerWidth: 1200, innerHeight: 800, scrollX: 0, scrollY: 0, getSelection: () => optDoc.getSelection(), getComputedStyle: () => ({}), addEventListener() {}, matchMedia: () => ({ matches: false }) },
    document: optDoc,
    chrome: env.clientChrome
  });
  optCtx.globalThis = optCtx;
  vm.runInContext(env.sources['languages.js'] + '\n' + env.sources['settings.js'] + '\n' + optionsSrc, optCtx);
  await tick(100);
  const sessToggle = optDoc.getElementById('opt-session-vocabulary');
  assert.strictEqual(sessToggle.checked, true);
  sessToggle.checked = false;
  sessToggle.dispatchEvent(new MockEvent('change', { bubbles: true }));
  await tick(40);
  assert.strictEqual(env.storageData.sessionVocabulary, false, '#opt-session-vocabulary must persist sessionVocabulary=false');
  console.log('✓ Session Vocabulary (RAM-only, privacy, inflection), E2E Lookback Undo & Options toggle passed');

  console.log('\nALL MOBILE T9 SPRINT TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
