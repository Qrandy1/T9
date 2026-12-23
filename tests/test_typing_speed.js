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
  console.log('✓ 17.6-D controlled time, net WPM, selection, deletion, IME, paste, pause, disable and reset');
}
run().catch(err => { console.error(err); process.exitCode = 1; });
