'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {createRuntimeHarness, MockEvent, tick} = require('./helpers/mock_env');

async function run() {
  const root = process.argv[2] || path.resolve(__dirname, '..');
  const env = createRuntimeHarness(root, {initialStorage: {showSuggestions: false}});
  const {doc, sendBgMessage: send} = env;
  await send({type: 'T9_STATS', waitSymSpell: true});
  const el = doc.createElement('textarea');
  doc.body.appendChild(el);
  el.focus();
  await tick(60);
  let now = Date.now();
  env.ctCtx.Date = class extends Date { static now() { return now; } };
  function event(type, args = {}) {
    el.dispatchEvent(new MockEvent(type, {bubbles: true, ...args}));
  }
  function input(data, inputType = 'insertText') {
    event('beforeinput', {inputType, data});
    const pos = el.selectionStart;
    el.value = el.value.slice(0, pos) + data + el.value.slice(el.selectionEnd);
    el.setSelectionRange(pos + data.length, pos + data.length);
    event('input', {inputType, data});
  }
  async function read() {
    doc.hidden = true;
    doc.dispatchEvent(new MockEvent('visibilitychange'));
    doc.hidden = false;
    await tick(35);
    return (await send({type: 'T9_STATS'})).typingStats;
  }
  const start = now;
  for (let i = 0; i < 300; i++) {
    now = start + Math.round(i * 60000 / 299);
    input(i % 5 === 4 ? ' ' : 'а');
  }
  const baseline = (await read()).today.speed;
  assert.deepEqual([baseline.activeMs, baseline.manual, baseline.output, baseline.manualCpm,
    baseline.manualWpm, baseline.outputWpm], [60000, 300, 300, 300, 60, 60]);
  const adjust = delta => send({type: 'T9_REPORT_TYPING_STATS', speed: {output: delta, suggested: delta}});
  await adjust(10);
  const accepted = (await read()).last7Days.speed;
  assert.deepEqual([accepted.outputWpm, accepted.manualWpm, accepted.suggested], [62, 60, 10]);
  await adjust(-10);
  assert.deepEqual((await read()).today.speed, baseline);
  input('x'.repeat(3000), 'insertFromPaste');
  input('replacement', 'insertReplacementText');
  doc.hidden = true;
  input('x');
  doc.hidden = false;
  assert.deepEqual((await read()).today.speed, baseline);
  el.setSelectionRange(0, 4);
  input('б');
  el.setSelectionRange(0, 1);
  input('', 'deleteContentBackward');
  now += 6000;
  event('compositionstart');
  event('input', {inputType: 'insertCompositionText', isComposing: true, data: 'ж'});
  event('compositionend', {data: 'ж'});
  event('input', {inputType: 'insertFromComposition', data: 'ж'});
  const edited = (await read()).today.speed;
  assert.deepEqual([edited.activeMs, edited.manual, edited.output], [60000, 302, 297]);
  await env.clientChrome.storage.local.set({typingSpeedEnabled: false});
  input('я');
  await adjust(20);
  assert.deepEqual((await read()).today.speed, edited);
  await env.clientChrome.storage.local.set({typingSpeedEnabled: true});
  input('я');
  await send({type: 'T9_CLEAR_TYPING_STATS'});
  assert.equal((await read()).today.speed.manual, 0);
  async function reset() {
    await send({type: 'T9_CLEAR_TYPING_STATS'});
    el.value = '';
    el.setSelectionRange(0, 0);
  }
  async function totals(manual, output, label) {
    const speed = (await read()).today.speed;
    assert.deepEqual([speed.manual, speed.output, speed.suggested], [manual, output, 0], label);
  }
  function history(value, redo = false) {
    el.setSelectionRange(0, el.value.length);
    input(value, redo ? 'historyRedo' : 'historyUndo');
  }
  await reset();
  for (const ch of 'abc') input(ch);
  const paste = '😀'.repeat(500);
  input(paste, 'insertFromPaste');
  await totals(3, 3, 'exclude clipboard');
  history('abc');
  await totals(3, 3, 'undo paste');
  history('');
  await totals(3, 0, 'undo grouped abc');
  history('abc', true);
  await totals(3, 3, 'redo abc');
  history('abc' + paste, true);
  await totals(3, 3, 'redo paste');
  input('d');
  history('abc' + paste);
  await totals(4, 3, 'undo after paste');
  history('abc');
  await totals(4, 3, 'second undo paste');
  el.setSelectionRange(1, 3);
  input('x', 'insertFromPaste');
  history('abc');
  await totals(4, 3, 'undo paste over selection');
  history('ax', true);
  await totals(4, 3, 'redo shorter paste');
  await reset();
  for (const ch of 'abc') input(ch);
  input(paste, 'insertFromPaste');
  history('abc');
  history('abc' + paste, true);
  el.setSelectionRange(3, el.value.length);
  input('', 'deleteContentBackward');
  await totals(3, 3, 'delete a redone paste');
  history('abc' + paste);
  await totals(3, 3, 'undo deletion restores excluded ranges');
  el.setSelectionRange(203, 603);
  input('', 'deleteContentForward');
  await totals(3, 3, 'partial deletion inside a paste');
  el.setSelectionRange(103, 303);
  input('я');
  await totals(4, 4, 'replace part of a paste with one typed character');
  const replaced = el.value;
  history('abc' + '😀'.repeat(300));
  await totals(4, 3, 'undo typed replacement uses output, not DOM delta');
  history(replaced, true);
  await totals(4, 4, 'redo typed replacement restores both excluded pieces');
  el.setSelectionRange(1, el.value.length);
  input('z');
  await totals(5, 2, 'mixed selection removes only b, c and я');
  history(replaced);
  await totals(5, 4, 'undo mixed replacement');
  el.setSelectionRange(0, 0);
  input('!');
  el.setSelectionRange(4, el.value.length);
  input('', 'deleteContentBackward');
  await totals(6, 4, 'insert before paste shifts both ranges');
  await reset();
  input('abc');
  input('123', 'insertFromPaste');
  input('d');
  input('456', 'insertFromPaste');
  el.setSelectionRange(2, 8);
  input('', 'deleteContentBackward');
  await totals(4, 2, 'selection spans two pastes and typed characters');
  el.setSelectionRange(2, 4);
  input('xy');
  await totals(6, 4, 'equal length replacement of remaining paste');
  history('ab56');
  await totals(6, 2, 'undo zero-delta edit');
  el.setSelectionRange(2, 4);
  input('', 'deleteContentBackward');
  await totals(6, 2, 'delete restored excluded characters');
  await reset();
  input('abc');
  input('x'.repeat(500), 'insertFromPaste');
  el.setSelectionRange(503, 503);
  event('beforeinput', {inputType: 'deleteContentBackward'});
  el.value = el.value.slice(0, -1);
  el.setSelectionRange(502, 502);
  event('input', {inputType: 'deleteContentBackward'});
  await totals(3, 3, 'collapsed Backspace in pasted text');
  await reset();
  input('🙂');
  await totals(1, 1, 'emoji');
  el.setSelectionRange(0, 2);
  input('', 'deleteContentBackward');
  await totals(1, 0, 'emoji backspace');
  history('🙂');
  await totals(1, 1, 'undo emoji deletion');
  history('', true);
  await totals(1, 0, 'redo emoji deletion');
  input('👩‍💻');
  el.setSelectionRange(0, el.value.length);
  input('🌍');
  await totals(5, 1, 'replace ZWJ sequence by code point');
  el.setSelectionRange(0, 2);
  input('', 'deleteContentForward');
  await totals(5, 0, 'forward delete');
  await reset();
  input('\uD83D');
  input('\uDE42');
  await totals(1, 1, 'Firefox split surrogate events');
  el.setSelectionRange(0, 2);
  input('', 'deleteContentBackward');
  await totals(1, 0, 'delete a split emoji');
  input('👨‍👩‍👧‍👦');
  await totals(8, 7, 'single extended emoji beyond the bulk text limit');
  el.setSelectionRange(0, el.value.length);
  input('', 'deleteContentBackward');
  await totals(8, 0, 'extended emoji deletion');
  input('abcde');
  await totals(8, 0, 'bulk text stays excluded');
  await reset();
  const secondStart = now;
  for (let i = 0; i < 300; i++) {
    now = secondStart + Math.round(i * 60000 / 299);
    input('a');
  }
  for (let i = 0; i < 50; i++) {
    now += 3500;
    input('b');
  }
  const sparse = (await read()).today.speed;
  assert.deepEqual([sparse.manual, sparse.output, sparse.activeMs, sparse.manualWpm, sparse.outputWpm],
    [350, 350, 60000, 60, 60], 'isolated keystrokes count toward volume only');
  now += 2501;
  input('a');
  now += 2500;
  input('b');
  const resumed = (await read()).last7Days.speed;
  assert.deepEqual([resumed.manual, resumed.activeMs, resumed.manualCpm, resumed.outputCpm],
    [352, 62500, 290, 290], 'count both ends of a resumed active interval');
  history('a'.repeat(300));
  const undone = (await read()).today.speed;
  assert.deepEqual([undone.output, undone.activeOutput, undone.manual, undone.activeManual],
    [300, 300, 352, 302], 'undo spanning active and isolated input');
  history('a'.repeat(300) + 'b'.repeat(50) + 'ab', true);
  assert.deepEqual((await read()).today.speed, resumed, 'restore original rate attribution');
  history('a'.repeat(300) + 'b'.repeat(50) + 'a');
  await totals(352, 351, 'partial native undo');
  history('a'.repeat(300) + 'b'.repeat(50));
  await totals(352, 350, 'second partial undo');
  await reset();
  history('untracked', true);
  await totals(0, 0, 'ignore pre-reset history');
  console.log('✓ 17.6-D.1 paste, grouped undo/redo, emoji, isolated input and resume');
  console.log('✓ 17.6-D controlled time, net WPM, selection, deletion, IME, paste, pause, disable and reset');
}
run().catch(err => { console.error(err); process.exitCode = 1; });
