'use strict';

const { visualText } = require('./helpers/mock_private_display');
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
    { prefix: 'пр', prev2Word: 'доволен', prevWord: 'новой', topicWords: ['сервер', 'код', 'компьютер', 'система'], expected: ['программой'], topK: 3 },
    { prefix: 'ча', prev2Word: 'принести', prevWord: 'две', topicWords: ['кофе', 'завтрак', 'кухня', 'блюдце'], expected: ['чашки'], topK: 3 },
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
  const rendered1 = listItems1.map((el) => visualText(el));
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
  const hiddenRendered = (host && host.shadowRoot ? host.shadowRoot.querySelectorAll('.t9-item') : []).map((el) => visualText(el));
  assert(!hiddenRendered.some((t) => t.includes('СекретныйТокенСкрытый')), 'aria-hidden text must never enter Session Vocabulary');

  inp.value = 'SuperSec';
  inp.setSelectionRange(inp.value.length, inp.value.length);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 'c' }));
  await tick(40);
  const pwdRendered = (host && host.shadowRoot ? host.shadowRoot.querySelectorAll('.t9-item') : []).map((el) => visualText(el));
  assert(!pwdRendered.some((t) => t.includes('SuperSecretPasswordXYZ')), 'password input text must never enter Session Vocabulary');

  // Verify PostgreSQL suggested from page RAM vocab
  inp.value = 'Post';
  inp.setSelectionRange(inp.value.length, inp.value.length);
  inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 't' }));
  await tick(40);
  const pgRendered = (host && host.shadowRoot ? host.shadowRoot.querySelectorAll('.t9-item') : []).map((el) => visualText(el));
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

  // B5+B6: verify the entire phrase through Space and the selection fixer.
  for (const [phrase, expected] of require('./helpers/context_cases')) {
    inp.value = phrase;
    inp.setSelectionRange(phrase.length, phrase.length);
    inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText' }));
    await tick(40);
    const space = new MockEvent('keydown', { bubbles: true, cancelable: true, key: ' ', code: 'Space' });
    inp.dispatchEvent(space);
    if (!space.defaultPrevented) {
      inp.value += ' ';
      inp.setSelectionRange(inp.value.length, inp.value.length);
      inp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
    }
    await tick(60);
    assert.strictEqual(inp.value, expected + ' ', 'Space: ' + phrase);
    const fixed = await env.sendBgMessage({ type: 'T9_FIX_SELECTION', text: phrase });
    assert.strictEqual(fixed.ok, true);
    assert.strictEqual(fixed.fixedText, expected, 'selection: ' + phrase);
    assert.strictEqual(fixed.changedCount, Number(expected !== phrase));
  }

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

  // =========================================================================
  // 6. Sprint A: POS filters, loc2, Verb-Object, 3-class Post-Comma, Phrase-vs-Word, PMI Glue
  // =========================================================================
  const send = (msg) => env.sendBgMessage(msg);
  const ac = (word, extra = {}) => env.sendBgMessage({ type: 'T9_AUTOCORRECT', word, waitSymSpell: true, ...extra });
  {
    // 6a) RU POS filter & loc2 calibration
    const qBankKa = await send({
      type: 'T9_QUERY',
      prefix: 'ка',
      prev3Word: 'оплатить',
      prev2Word: 'новой',
      prevWord: 'банковской',
      topicWords: ['банк', 'счет', 'деньги', 'магазин'],
      semanticRerank: true,
      limit: 5
    });
    assert(
      qBankKa.suggestions[0] === 'картой' || qBankKa.suggestions[0] === 'карточкой',
      `POS filter must suppress "как" after "банковской", got ${JSON.stringify(qBankKa.suggestions)}`
    );

    const qPrepHo = await send({
      type: 'T9_QUERY',
      prefix: 'хо',
      prev2Word: 'работать',
      prevWord: 'с',
      topicWords: ['хороший', 'команда', 'проект', 'настроение'],
      semanticRerank: true,
      limit: 5
    });
    assert(
      qPrepHo.suggestions[0] === 'хорошим' || qPrepHo.suggestions[0] === 'хорошей',
      `POS filter must suppress adverb "хорошо" after "с", got ${JSON.stringify(qPrepHo.suggestions)}`
    );

    const qPrepGo = await send({
      type: 'T9_QUERY',
      prefix: 'го',
      prev2Word: 'успеть',
      prevWord: 'в',
      topicWords: ['время', 'календарь', 'план', 'зима'],
      semanticRerank: true,
      limit: 5
    });
    assert.strictEqual(
      qPrepGo.suggestions[0],
      'год',
      `POS filter must suppress short adj "готов" after "в", got ${JSON.stringify(qPrepGo.suggestions)}`
    );

    const qLocStol = await send({
      type: 'T9_QUERY',
      prefix: 'ст',
      prev3Word: 'лежит',
      prev2Word: 'прямо',
      prevWord: 'на',
      topicWords: ['кухня', 'завтрак', 'чашка', 'тарелка'],
      semanticRerank: true,
      limit: 5
    });
    const stolIdx = qLocStol.suggestions.indexOf('столе');
    const stoluIdx = qLocStol.suggestions.indexOf('столу');
    assert(
      stolIdx >= 0 && stolIdx <= 1 && (stoluIdx === -1 || stolIdx < stoluIdx),
      `Canonical locative "столе" must be in Top-2 and beat archaic "столу", got ${JSON.stringify(qLocStol.suggestions)}`
    );

    // 6b) Phrase-vs-Word calibration (no geo/dynamic steal on #1, curated idioms preserved)
    const qLiveNo = await send({
      type: 'T9_QUERY',
      prefix: 'но',
      prev2Word: 'жить',
      prevWord: 'в',
      topicWords: ['новый', 'дом', 'квартира', 'район'],
      semanticRerank: true,
      limit: 5
    });
    assert(
      ['новом', 'новой', 'новых'].includes(qLiveNo.suggestions[0]),
      `Geo phrase "новой зеландии" must not steal #1 on "жить в но", got ${JSON.stringify(qLiveNo.suggestions)}`
    );

    const qNeedSd = await send({
      type: 'T9_QUERY',
      prefix: 'сд',
      prevWord: 'нужно',
      topicWords: ['быстро', 'потом', 'всё'],
      semanticRerank: true,
      limit: 5
    });
    assert.strictEqual(qNeedSd.suggestions[0], 'сделать', `Base word "сделать" must be #1 over dynamic phrase, got ${JSON.stringify(qNeedSd.suggestions)}`);

    const qHelpEn = await send({
      type: 'T9_QUERY',
      prefix: 'he',
      prev2Word: 'can',
      prevWord: 'you',
      topicWords: ['please', 'today', 'thanks'],
      semanticRerank: true,
      limit: 5
    });
    assert.strictEqual(qHelpEn.suggestions[0], 'help', `Base word "help" must be #1 over "help me", got ${JSON.stringify(qHelpEn.suggestions)}`);

    // EN irregular plural guard after "a"
    const qSchedMe = await send({
      type: 'T9_QUERY',
      prefix: 'me',
      prev2Word: 'schedule',
      prevWord: 'a',
      topicWords: ['office', 'project', 'team', 'calendar'],
      semanticRerank: true,
      limit: 5
    });
    assert.notStrictEqual(qSchedMe.suggestions[0], 'men', `Irregular plural "men" must not be #1 after "a", got ${JSON.stringify(qSchedMe.suggestions)}`);
    assert(qSchedMe.suggestions.slice(0, 3).includes('meeting'), `Expected "meeting" in Top-3 for "schedule a me", got ${JSON.stringify(qSchedMe.suggestions)}`);

    // 6c) 3-class Post-Comma T9_NEXT_WORD (greeting, introductory, relative clause)
    const nwHelloComma = await send({ type: 'T9_NEXT_WORD', prevWord: '', prevPunct: ',', prevClauseWord: 'hello', limit: 5 });
    assert.strictEqual(nwHelloComma.suggestions[0], 'how', `Greeting "hello," must predict "how" #1, got ${JSON.stringify(nwHelloComma.suggestions)}`);

    const nwPrivetComma = await send({ type: 'T9_NEXT_WORD', prevWord: '', prevPunct: ',', prevClauseWord: 'привет', limit: 5 });
    assert.strictEqual(nwPrivetComma.suggestions[0], 'как', `Greeting "привет," must predict "как" #1, got ${JSON.stringify(nwPrivetComma.suggestions)}`);

    const nwIntroRu = await send({ type: 'T9_NEXT_WORD', prevWord: '', prevPunct: ',', prevClauseWord: 'сожалению', limit: 5 });
    assert(['я', 'мы', 'не'].includes(nwIntroRu.suggestions[0]), `Introductory "к сожалению," must predict subject/negation, got ${JSON.stringify(nwIntroRu.suggestions)}`);

    const nwIntroEn = await send({ type: 'T9_NEXT_WORD', prevWord: '', prevPunct: ',', prevClauseWord: 'delay', limit: 5 });
    assert.strictEqual(nwIntroEn.suggestions[0], 'i', `Introductory "sorry for the delay," must predict "i" #1, got ${JSON.stringify(nwIntroEn.suggestions)}`);

    const nwRelRu = await send({ type: 'T9_NEXT_WORD', prevWord: '', prevPunct: ',', prevClauseWord: 'машина', limit: 5 });
    assert.strictEqual(nwRelRu.suggestions[0], 'которая', `Antecedent "машина," must predict "которая" #1, got ${JSON.stringify(nwRelRu.suggestions)}`);

    // 6d) PMI glue protection in T9_NEXT_WORD
    const nwSpasibo = await send({
      type: 'T9_NEXT_WORD',
      prevWord: 'спасибо',
      topicWords: ['очень', 'рад'],
      semanticRerank: true,
      limit: 5
    });
    assert(
      nwSpasibo.suggestions[0] === 'большое' || nwSpasibo.suggestions[0] === 'за',
      `Neutral topic stopword "очень" must not beat "большое/за" after "спасибо", got ${JSON.stringify(nwSpasibo.suggestions)}`
    );

    console.log('✓ Sprint A ranking (POS filters, loc2, Phrase-vs-Word, 3-class Post-Comma, PMI glue) passed');
  }

  // =========================================================================
  // 7. Spacebar-Miss Split ("какмдела", "thankbyou") & Accidental-Space Merge ("про грамма") (0 FP)
  // =========================================================================
  {
    const spaceMissCases = [
      ['какмдела', 'как дела'],
      ['доброемутро', 'доброе утро'],
      ['спасибомбольшое', 'спасибо большое'],
      ['thankbyou', 'thank you'],
      ['goodbmorning', 'good morning'],
      ['seevyou', 'see you'],
      ['вмдоме', 'в доме'],
      ['вмгороде', 'в городе']
    ];
    for (const [inp, exp] of spaceMissCases) {
      const r = await ac(inp);
      assert.strictEqual(r.autocorrect, exp, `Spacebar-miss "${inp}" -> "${exp}", got "${r.autocorrect}"`);
    }

    // Disabled in soft mode
    assert.strictEqual((await ac('какмдела', { aggressiveness: 'soft' })).autocorrect, null, 'soft mode must not spacebar-miss split "какмдела"');
    assert.notStrictEqual((await ac('thankbyou', { aggressiveness: 'soft' })).autocorrect, 'thank you', 'soft mode must not spacebar-miss split "thankbyou"');
    assert.strictEqual((await ac('goodbmorning', { aggressiveness: 'soft' })).autocorrect, null, 'soft mode must not spacebar-miss split "goodbmorning"');

    // Anti-FP: real 1-edit single-word typos and IT/slang/capitalized words must NOT be split
    assert.strictEqual((await ac('првиет')).autocorrect, 'привет', '1-edit typo "првиет" must fix to "привет", not split');
    for (const safeTok of ['тайпскрипт', 'kubernetes', 'localhost', 'микросервис', 'Какмдела']) {
      const r = await ac(safeTok, safeTok === 'Какмдела' ? { prevWord: 'сказал' } : {});
      assert.strictEqual(r.autocorrect, null, `Spacebar-miss anti-FP failed for "${safeTok}": got "${r.autocorrect}"`);
    }

    // Accidental-space merge (Tier 1a & Tier 2)
    const mergeCases = [
      ['про', 'грамма', 'программа'],
      ['ком', 'пьютер', 'компьютер'],
      ['до', 'говор', 'договор'],
      ['про', 'верить', 'проверить'],
      ['com', 'puter', 'computer']
    ];
    for (const [p, w, exp] of mergeCases) {
      const r = await ac(w, { prevWord: p });
      assert.strictEqual(r.autocorrect, exp, `Broken-space merge "${p} ${w}" -> "${exp}", got "${r.autocorrect}"`);
      assert.strictEqual(r.replacePrevWord, true, `Broken-space merge "${p} ${w}" must set replacePrevWord=true`);
    }

    // Tier 2 disabled in soft mode
    assert.strictEqual(
      (await ac('грамма', { prevWord: 'про', aggressiveness: 'soft' })).autocorrect,
      null,
      'soft mode must not Tier-2 merge "про грамма"'
    );

    // Anti-FP: valid two-word phrases must NEVER merge
    const validPairsNoMerge = [
      ['в', 'доме'],
      ['без', 'дома'],
      ['на', 'деле'],
      ['про', 'это'],
      ['про', 'всё'],
      ['для', 'сайта'],
      ['при', 'входе'],
      ['до', 'свидания'],
      ['for', 'get'],
      ['in', 'time']
    ];
    for (const [p, w] of validPairsNoMerge) {
      const r = await ac(w, { prevWord: p });
      assert(
        !r.replacePrevWord || r.autocorrectReason !== 'join',
        `Valid pair "${p} ${w}" must NOT merge, got "${r.autocorrect}" (${r.autocorrectReason})`
      );
    }

    console.log('✓ Spacebar-miss split & accidental-space merge (0 FP + soft guards) passed');
  }

  // =========================================================================
  // 8. Upgraded fixSelectedText (T9_FIX_SELECTION: deep ctx, lookback, split/merge, commas, sessionWords)
  // =========================================================================
  {
    const fixRes1 = await send({
      type: 'T9_FIX_SELECTION',
      text: 'Првиет какмдела! все равно про грамма ком пьютер к врач. я хотел прийти но опоздал потому что были пробки.',
      allowTypos: true,
      allowLayout: true,
      yoMode: 'force',
      aggressiveness: 'normal',
      smartRussianCommas: true
    });
    assert.strictEqual(fixRes1.ok, true);
    assert(fixRes1.fixedText.includes('Привет как дела!'), 'Expected typo + spacebar-miss split in fixSelectedText, got: ' + fixRes1.fixedText);
    assert(fixRes1.fixedText.includes('всё равно'), 'Expected retroactive lookback "все равно -> всё равно", got: ' + fixRes1.fixedText);
    assert(fixRes1.fixedText.includes('программа компьютер'), 'Expected broken-space merges "программа компьютер", got: ' + fixRes1.fixedText);
    assert(fixRes1.fixedText.includes('к врачу.'), 'Expected RU morph case fix "к врачу.", got: ' + fixRes1.fixedText);
    assert(
      fixRes1.fixedText.includes('прийти, но опоздал, потому что были пробки.'),
      'Expected smart RU commas in fixSelectedText, got: ' + fixRes1.fixedText
    );

    const fixRes2 = await send({
      type: 'T9_FIX_SELECTION',
      text: 'i think a Apple is good, thankbyou! ClickHouse https://example.com',
      allowTypos: true,
      allowLayout: true,
      yoMode: 'force',
      aggressiveness: 'normal',
      sessionWords: [{ word: 'ClickHouse', count: 2, isProper: true }]
    });
    assert.strictEqual(fixRes2.ok, true);
    assert(fixRes2.fixedText.includes('I think'), 'Expected EN lookback "i think -> I think", got: ' + fixRes2.fixedText);
    assert(fixRes2.fixedText.includes('an Apple'), 'Expected EN lookback preserving 2nd word case "a Apple -> an Apple", got: ' + fixRes2.fixedText);
    assert(fixRes2.fixedText.includes('thank you!'), 'Expected EN spacebar-miss "thankbyou! -> thank you!", got: ' + fixRes2.fixedText);
    assert(fixRes2.fixedText.includes('ClickHouse'), 'Session word ClickHouse must stay intact: ' + fixRes2.fixedText);
    assert(fixRes2.fixedText.includes('https://example.com'), 'URL must stay intact: ' + fixRes2.fixedText);

    // B7: a two-word edit must never be applied to the second word alone.
    const selectionCases = [
      ['a apple', 'an apple', 1],
      ['ни кто', 'никто', 1],
      ['потомучто что', 'потому что', 2],
      ['Потомучто что что!', 'Потому что!', 3],
      ['«потомучто что»', '«потому что»', 2],
      ['я ушел потомучто что устал', 'я ушёл, потому что устал', 4]
    ];
    for (const gap of ['  ', '\t', '\n', '\r\n', '\u00a0']) {
      for (const text of ['a' + gap + 'apple', 'ни' + gap + 'кто']) {
        selectionCases.push([text, text, 0]);
      }
    }
    for (const text of ['a "apple"', 'a «apple»', 'ни «кто»', '«ни» кто']) {
      selectionCases.push([text, text, 0]);
    }
    for (const [text, expected, count] of selectionCases) {
      const fix = value => send({ type: 'T9_FIX_SELECTION', text: value, smartRussianCommas: true });
      const first = await fix(text);
      assert.strictEqual(first.ok, true);
      assert.strictEqual(first.fixedText, expected, JSON.stringify(text));
      assert.strictEqual(first.changedCount, count, JSON.stringify(text));
      const second = await fix(first.fixedText);
      assert.strictEqual(second.ok, true);
      assert.strictEqual(second.fixedText, expected, JSON.stringify(text));
      assert.strictEqual(second.changedCount, 0, JSON.stringify(text));
    }

    console.log('✓ Upgraded fixSelectedText (lookback, spacebar-miss, merge, case, commas, sessionWords) passed');
  }

  // =========================================================================
  // 9. Stage 14: Short-word Lookback layout (0 FP), Conjunction slots & Streaming Ghost UX
  // =========================================================================
  {
    // 9a) Short-word Lookback layout switch (positive + strict 0 FP)
    const lbLayoutPos = [
      { prev2Word: 'отчёт', prevWord: 'yf', word: 'завтра', expected: 'на завтра' },
      { prev2Word: 'я', prevWord: 'yt', word: 'знаю', expected: 'не знаю' },
      { prev2Word: '', prevWord: 'd', word: 'доме', expected: 'в доме' },
      { prev2Word: '', prevWord: 'c', word: 'другом', expected: 'с другом' },
      { prev2Word: 'PostgreSQL', prevWord: 'b', word: 'ClickHouse', expected: 'и clickhouse', prevRepl: 'и' }
    ];
    for (const tc of lbLayoutPos) {
      const r = await send({
        type: 'T9_AUTOCORRECT',
        prev2Word: tc.prev2Word,
        prevWord: tc.prevWord,
        word: tc.word,
        allowTypos: true,
        allowLayout: true,
        aggressiveness: 'normal'
      });
      assert.strictEqual(r.ok, true);
      assert.strictEqual(r.replacePrevWord, true, `Short layout lookback "${tc.prev2Word} ${tc.prevWord} ${tc.word}" must set replacePrevWord`);
      assert.strictEqual(r.autocorrect, tc.expected, `Short layout lookback "${tc.prev2Word} ${tc.prevWord} ${tc.word}" expected "${tc.expected}", got "${r.autocorrect}"`);
    }

    const lbLayoutNeg = [
      { prev2Word: 'plan', prevWord: 'b', word: 'tomorrow' },
      { prev2Word: 'option', prevWord: 'b', word: 'works' },
      { prev2Word: 'витамин', prevWord: 'd', word: 'полезен' },
      { prev2Word: 'диск', prevWord: 'c', word: 'заполнен' },
      { prev2Word: 'пункт', prevWord: 'b', word: 'важен' },
      { prev2Word: 'я', prevWord: 'C', word: 'дома' }
    ];
    for (const tc of lbLayoutNeg) {
      const r = await send({
        type: 'T9_AUTOCORRECT',
        prev2Word: tc.prev2Word,
        prevWord: tc.prevWord,
        word: tc.word,
        allowTypos: true,
        allowLayout: true,
        aggressiveness: 'normal'
      });
      assert.strictEqual(r.autocorrect, null, `0-FP short layout lookback must NOT trigger on "${tc.prev2Word} ${tc.prevWord} ${tc.word}", got "${r.autocorrect}"`);
    }

    // 9b) Coordinating conjunction slot propagation (и / или / а также)
    const coordInf = await send({
      type: 'T9_QUERY',
      prefix: 'отве',
      prev3Word: 'постараюсь',
      prev2Word: 'проверить',
      prevWord: 'и',
      leftContext: ['постараюсь', 'проверить', 'и'],
      limit: 5
    });
    assert.strictEqual(coordInf.suggestions[0], 'ответить', `Conjunction infinitive expected "ответить" #1, got ${JSON.stringify(coordInf.suggestions)}`);

    const coordPrep = await send({
      type: 'T9_QUERY',
      prefix: 'подр',
      prev3Word: 'с',
      prev2Word: 'другом',
      prevWord: 'и',
      leftContext: ['с', 'другом', 'и'],
      topicWords: ['подруга', 'встреча', 'прогулка'],
      limit: 5
    });
    assert(coordPrep.suggestions.slice(0, 3).includes('подругой'), `Conjunction prep case expected "подругой" in Top-3, got ${JSON.stringify(coordPrep.suggestions)}`);

    const coordVerb = await send({
      type: 'T9_QUERY',
      prefix: 'мол',
      prev3Word: 'купить',
      prev2Word: 'хлеб',
      prevWord: 'и',
      leftContext: ['купить', 'хлеб', 'и'],
      topicWords: ['магазин', 'продукты', 'завтрак'],
      limit: 5
    });
    assert.strictEqual(coordVerb.suggestions[0], 'молоко', `Conjunction verb Acc expected "молоко" #1, got ${JSON.stringify(coordVerb.suggestions)}`);

    // 9c) Streaming Ghost UX: DEFAULT_SETTINGS.insertSpaceAfterAccept === true + Ctrl+ArrowRight word-by-word accept + two-tone tail
    assert.strictEqual(env.bgCtx.T9_SETTINGS.DEFAULT_SETTINGS.insertSpaceAfterAccept, true, 'DEFAULT_SETTINGS.insertSpaceAfterAccept must be true');

    const ghostInp = env.doc.createElement('input');
    ghostInp.type = 'text';
    env.doc.body.appendChild(ghostInp);
    ghostInp.focus();
    ghostInp.value = 'доброго вр';
    ghostInp.setSelectionRange(ghostInp.value.length, ghostInp.value.length);
    ghostInp.dispatchEvent(new MockEvent('input', { bubbles: true, inputType: 'insertText', data: 'р' }));
    await tick(60);
    const popupHost = env.doc.getElementById('ru-t9-extension-host');
    const tailEl = popupHost && popupHost.shadowRoot ? popupHost.shadowRoot.querySelector('.t9-rest-tail') : null;
    assert(tailEl && visualText(tailEl).trim().length > 0, 'Multi-word Ghost phrase must render a .t9-rest-tail two-tone span');

    const ctrlRight = new MockEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowRight', code: 'ArrowRight', ctrlKey: true });
    ghostInp.dispatchEvent(ctrlRight);
    await tick(50);
    assert.strictEqual(ctrlRight.defaultPrevented, true, 'Ctrl+ArrowRight must accept first word of multi-word phrase');
    assert.strictEqual(ghostInp.value, 'доброго времени ', `Ctrl+ArrowRight must insert only first word + space, got "${ghostInp.value}"`);

    // 9d) Heuristic RU auto-declension for userDict & modern_dict.json ("таска" -> "таску"/"таски", "промпт" -> "промптом")
    await send({ type: 'T9_LEARN_WORD', word: 'таска', source: 'manual' });
    const udAcc = await send({
      type: 'T9_QUERY',
      prefix: 'таск',
      prevWord: 'закрыть',
      leftContext: ['нужно', 'закрыть'],
      limit: 5
    });
    assert.strictEqual(udAcc.suggestions[0], 'таску', `userDict "таска" after "закрыть" expected "таску" #1, got ${JSON.stringify(udAcc.suggestions)}`);

    const udGen = await send({
      type: 'T9_QUERY',
      prefix: 'таск',
      prevWord: 'нет',
      leftContext: ['у', 'меня', 'нет'],
      limit: 5
    });
    assert.strictEqual(udGen.suggestions[0], 'таски', `userDict "таска" after "нет" expected "таски" #1, got ${JSON.stringify(udGen.suggestions)}`);

    const modIns = await send({
      type: 'T9_QUERY',
      prefix: 'промп',
      prev2Word: 'с',
      prevWord: 'новым',
      leftContext: ['работаю', 'с', 'новым'],
      limit: 5
    });
    assert.strictEqual(modIns.suggestions[0], 'промптом', `modern_dict "промпт" after "с новым" expected "промптом" #1, got ${JSON.stringify(modIns.suggestions)}`);

    console.log('✓ Stage 14 (short-word Lookback layout 0-FP, conjunction slots, Streaming Ghost, userDict/modern_dict auto-declension) passed');
  }

  console.log('\nALL MOBILE T9 SPRINT TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
