'use strict';

const { visualText } = require('./helpers/mock_private_display');
const assert = require('node:assert/strict');
const path = require('node:path');
const {createRuntimeHarness, MockEvent, tick} = require('./helpers/mock_env');

async function run() {
  const root = process.argv[2] || path.resolve(__dirname, '..');
  const {doc, clientChrome, getHost} = createRuntimeHarness(root, {
    initialStorage: {popupLayout: 'ghost', ghostDisplay: 'long', autoCapitalize: false}
  });
  const messages = [];
  let word, correction;
  clientChrome.runtime.sendMessage = (message, reply) => {
    if (message.type === 'T9_DISCLOSURE_STATE') return reply({ok:true,active:true,token:'synthetic'});
    messages.push(message);
    reply({ok: true, suggestions: [word], autocorrect: correction});
  };
  const editor = doc.createElement('textarea');
  doc.body.appendChild(editor);
  editor.focus();
  await tick(50);
  const event = (type, options) => {
    const ev = new MockEvent(type, {bubbles: true, cancelable: true, ...options});
    editor.dispatchEvent(ev);
    return ev.defaultPrevented;
  };
  const key = (key, options = {}) => event('keydown', {key, ...options});
  async function show(text, suggestion, pos = text.length, autocorrect = null) {
    word = suggestion;
    correction = autocorrect;
    editor.value = text;
    editor.setSelectionRange(pos, pos);
    messages.length = 0;
    event('input', {inputType: 'insertText', data: text[pos - 1]});
    await tick(50);
    assert.ok(messages.some(m => m.type === 'T9_QUERY' || m.type === 'T9_NEXT_WORD'));
    const popup = getHost()?.shadowRoot.querySelector('.t9-popup');
    return popup?.classList.contains('is-open') ? popup.dataset.ghostMode : 'hidden';
  }
  assert.equal(await show('доб', 'добрый'), 'hidden');
  assert.ok(!messages.some(m => m.kind === 'suggestion_shown' || m.event === 'shown'));
  assert.equal(key('Tab'), false);
  assert.equal(key('ArrowRight'), false);
  assert.equal(key('ArrowRight', {ctrlKey: true}), false);
  assert.equal(editor.value, 'доб');
  assert.equal(await show('до', 'добрый'), 'inline');
  assert.equal(key('Tab'), true);
  assert.equal(editor.value, 'добрый ');
  assert.equal(key('Backspace'), true);
  assert.equal(editor.value, 'до');
  assert.equal(await show('доб', 'добрый день'), 'inline');
  assert.equal(key('ArrowRight', {ctrlKey: true}), true);
  assert.equal(editor.value, 'добрый ');
  assert.equal(await show('добрый ', 'дня'), 'hidden');
  assert.equal(await show('добрый ', 'день'), 'inline');
  assert.equal(await show('првиет', 'привет', 6, 'привет'), 'hidden');
  assert.equal(key(' '), true);
  assert.equal(editor.value, 'привет ');
  const set = patch => clientChrome.storage.local.set(patch);
  await set({ghostDisplay: 'inline'});
  assert.equal(await show('доб', 'добрый'), 'inline');
  assert.equal(await show('доб текст', 'добрый день', 3), 'hidden');
  assert.equal(key('Tab'), false);
  assert.equal(editor.value, 'доб текст');
  // Firefox can end composition immediately before a final input. Both
  // orders must issue exactly one query for the committed token.
  for (const finalInput of [true, false]) {
    messages.length = 0;
    event('compositionstart', {});
    editor.value = 'доб';
    editor.setSelectionRange(3, 3);
    event('input', {inputType:'insertCompositionText', isComposing:true, data:'доб'});
    event('compositionend', {data:'доб'});
    if (finalInput) event('input', {inputType:'insertCompositionText', data:'доб'});
    await tick(50);
    assert.equal(messages.filter(m => m.type === 'T9_QUERY' && m.prefix === 'доб').length, 1);
  }
  const original = clientChrome.runtime.sendMessage;
  const held = [];
  clientChrome.runtime.sendMessage = (message, reply) => {
    if (message.type === 'T9_QUERY') held.push(reply);
    else original(message, reply);
  };
  const append = data => {
    event('beforeinput', {inputType:'insertText', data});
    editor.value += data;
    editor.setSelectionRange(editor.value.length, editor.value.length);
    event('input', {inputType:'insertText', data});
  };
  const popup = getHost().shadowRoot.querySelector('.t9-popup');
  append('р');
  assert.ok(popup.classList.contains('is-open'), 'Do not flash off between matching letters');
  assert.equal(visualText(popup.querySelector('.t9-rest')), 'ый');
  append('ы');
  assert.equal(visualText(popup.querySelector('.t9-rest')), 'й');
  held[1]({ok:true, suggestions:['добрым']});
  held[0]({ok:true, suggestions:['доброго']});
  assert.equal(visualText(popup.querySelector('.t9-rest')), 'м');
  append('й');
  assert.ok(!popup.classList.contains('is-open'), 'Diverging input must drop the old tail immediately');
  key('Escape');
  held[2]({ok:true, suggestions:['добрый день']});
  assert.ok(!popup.classList.contains('is-open'), 'Pending response must not reopen after Escape');
  assert.equal(key('Tab'), false);
  assert.equal(editor.value, 'добрый');
  clientChrome.runtime.sendMessage = original;
  await set({ghostDisplay: 'auto'});
  assert.equal(await show('доб текст', 'добрый день', 3), 'chip');
  await set({popupLayout: 'vertical', ghostDisplay: 'long'});
  await show('доб', 'добрый');
  assert.equal(key('Tab'), true);
  assert.equal(editor.value, 'добрый ');
  await delayedLayout();
  console.log('✓ Ghost display, threshold, chip fallback, native keys, correction and list independence');
}

async function delayedLayout() {
  const {doc, clientChrome} = createRuntimeHarness(process.argv[2] || path.resolve(__dirname, '..'), {
    initialStorage: {ghostDisplay:'inline', autoCapitalize:false, learningEnabled:false}
  });
  const replies = [];
  clientChrome.runtime.sendMessage = (m, reply) => {
    if (m.type === 'T9_DISCLOSURE_STATE') return reply({ok:true,active:true,token:'synthetic'});
    if (m.type === 'T9_AUTOCORRECT' && m.word === 'уверены') {
      assert.equal(m.prevWord, 'yt');
      replies.push(() => reply({ok:true, autocorrect:'не уверены', autocorrectReason:'lookback',
        prevReplacement:'не', replacePrevWord:true}));
    } else reply({ok:true, suggestions:[]});
  };
  const el = doc.createElement('textarea');
  doc.body.appendChild(el);
  el.focus();
  await tick(50);
  const input = (text, inputType = 'insertText') => {
    el.value = text;
    el.setSelectionRange(text.length, text.length);
    el.dispatchEvent(new MockEvent('input', {bubbles:true, inputType}));
  };
  const space = () => {
    el.dispatchEvent(new MockEvent('keydown', {key:' ', bubbles:true, cancelable:true}));
    input(el.value + ' ');
  };
  const raw = 'мы yt уверены';
  for (const scenario of ['append', 'edit', 'selection', 'delete', 'blur']) {
    input(raw);
    space();
    assert.equal(replies.length, 1);
    if (scenario === 'append') {
      input(el.value + 'снова');
      space(); // A newer request finishes first.
    } else if (scenario === 'edit') input('вы yt уверены с');
    else if (scenario === 'selection') el.setSelectionRange(3, 5);
    else if (scenario === 'delete') input(raw, 'deleteContentBackward');
    else doc.body.focus();
    const state = () => [el.value, el.selectionStart, el.selectionEnd];
    const before = state();
    replies.shift()();
    const expected = 'мы не уверены снова ';
    assert.deepEqual(state(), scenario === 'append' ? [expected, expected.length, expected.length] : before, scenario);
  }
  console.log('✓ Late layout reply, newer trigger, changed context, selection, deletion and focus');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
