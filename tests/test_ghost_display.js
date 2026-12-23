'use strict';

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
  await set({ghostDisplay: 'auto'});
  assert.equal(await show('доб текст', 'добрый день', 3), 'chip');
  await set({popupLayout: 'vertical', ghostDisplay: 'long'});
  await show('доб', 'добрый');
  assert.equal(key('Tab'), true);
  assert.equal(editor.value, 'добрый ');
  console.log('✓ Ghost display, threshold, chip fallback, native keys, correction and list independence');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
