'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const {createRuntimeHarness, MockEvent, tick} = require('./helpers/mock_env');

async function run() {
  const {doc, ctCtx, bgCtx, sendBgMessage: send} = createRuntimeHarness(process.argv[2] || path.resolve(__dirname, '..'),
    {initialStorage: {showSuggestions: false, autoCapitalize: false}});
  await send({type: 'T9_STATS', waitSymSpell: true});
  function open(value) {
    const el = doc.createElement('textarea');
    el.value = value;
    doc.body.appendChild(el);
    el.focus();
    return el;
  }
  function edit(el, start, end, data, inputType = data ? 'insertText' : 'deleteContentBackward') {
    el.focus();
    el.setSelectionRange(start, end);
    const fire = type => el.dispatchEvent(new MockEvent(type, {bubbles: true, inputType, data}));
    fire('beforeinput');
    el.value = el.value.slice(0, start) + data + el.value.slice(end);
    el.setSelectionRange(start + data.length, start + data.length);
    fire('input');
  }
  async function check(manual, output, label) {
    doc.hidden = true;
    doc.dispatchEvent(new MockEvent('visibilitychange'));
    doc.hidden = false;
    await tick(30);
    const speed = (await send({type: 'T9_STATS'})).typingStats.today.speed;
    assert.deepEqual([speed.manual, speed.output, speed.suggested], [manual, output, 0], label);
  }
  const old = 'а'.repeat(500);
  const a = open(old);
  await tick(70);
  for (const ch of 'abc') edit(a, a.value.length, a.value.length, ch);
  edit(a, 0, 500, '');
  assert.equal(a.value, 'abc');
  await check(3, 3, 'delete existing document');
  const history = (value, redo = false) => edit(a, 0, a.value.length, value, redo ? 'historyRedo' : 'historyUndo');
  history(old + 'abc');
  history(old + 'a');
  await check(3, 1, 'undo old deletion and part of the typing run');
  history(old + 'abc', true);
  history('abc', true);
  await check(3, 3, 'redo with restored ownership');
  const b = open('🙂'.repeat(250));
  edit(b, 100, 300, 'x🙂');
  edit(b, 0, 50, '');
  edit(a, 1, 2, '');
  await check(5, 4, 'partial original deletion, switch back to typed text');
  edit(b, 48, 53, 'q');
  await check(6, 3, 'replace old and new including a surrogate pair');
  const reopened = open(b.value);
  edit(reopened, 0, reopened.value.length, '');
  await check(6, 3, 'reopened document has no transferable credit');
  b.value = old;
  edit(b, 0, 500, '');
  await check(6, 3, 'field reused after external reload');
  // A browser can undo the initial selection replacement and subsequent
  // typing together, even though their individual DOM deltas differ in sign.
  const d = open(old);
  for (const ch of 'abc') edit(d, ch === 'a' ? 0 : d.value.length, d.value.length, ch);
  await check(9, 6, 'start typing over old selection');
  edit(d, 0, 3, old, 'historyUndo');
  await check(9, 3, 'grouped undo of shortening replacement');
  edit(d, 0, old.length, 'abc', 'historyRedo');
  await check(9, 6, 'grouped redo of shortening replacement');
  edit(d, 0, 3, '');
  await check(9, 3, 'delete redone replacement');
  const sameSize = open('old');
  edit(sameSize, 0, 3, 'a');
  edit(sameSize, 1, 1, 'bc');
  edit(sameSize, 0, 3, 'old', 'historyUndo');
  await check(12, 3, 'grouped zero-delta undo');
  edit(sameSize, 0, 3, 'abc', 'historyRedo');
  await check(12, 6, 'grouped zero-delta redo');
  edit(sameSize, 0, 3, '');
  // Reference model for edits at arbitrary offsets. Includes a large initial
  // document and deliberately fragments the tracked runs with excluded text.
  const c = open('x'.repeat(200000));
  let credit = new Set(), neutralReplacements = 0, seed = 321;
  const draw = n => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) % n;
  for (let i = 0; i < 120; i++) {
    const start = 100000 + draw(80), end = start + draw(6);
    const paste = i % 7 === 0;
    const data = paste ? 'excluded' : 'ab'.slice(0, draw(3));
    edit(c, start, end, data, paste ? 'insertFromPaste' : undefined);
    const next = new Set();
    for (const j of credit) {
      if (j < start) next.add(j);
      if (j >= end) next.add(j - end + start + data.length);
    }
    if (paste) {
      // Clipboard operations are neutral in the existing volume metric.
      neutralReplacements += credit.size - next.size;
    } else {
      for (let j = 0; j < data.length; j++) next.add(start + j);
    }
    credit = next;
  }
  doc.hidden = true;
  doc.dispatchEvent(new MockEvent('visibilitychange'));
  await tick(30);
  const speed = (await send({type: 'T9_STATS'})).typingStats.today.speed;
  assert.equal(speed.output, 3 + neutralReplacements + credit.size, 'interval arithmetic vs reference');
  doc.hidden = false;
  const tomorrow = new Date();
  tomorrow.setHours(25, 0, 0, 0);
  ctCtx.Date = bgCtx.Date = class extends Date { static now() { return tomorrow.getTime(); } };
  edit(c, 0, c.value.length, '');
  await check(0, 0, 'yesterday’s remaining runs are pre-existing text today');
  console.log('✓ Existing documents, partial history, Unicode, independent fields and mixed edits');
}
run().catch(err => { console.error(err); process.exitCode = 1; });
