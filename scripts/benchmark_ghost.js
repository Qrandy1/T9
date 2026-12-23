'use strict';

// node tests/e2e/run_e2e.js --firefox --ghost-bench
const assert = require('node:assert/strict');
const {withFirefoxSettings} = require('../tests/e2e/firefox');
const {privateLabels,resolvePrivateParts} = require('../tests/e2e/private_display');
const {setTimeout: wait} = require('node:timers/promises');

// A scripted typist recognizes only exact continuations of a fixed target.
// No extra wait for a better prediction. Each physical key costs one slot.
const tasks = [
  'доброго времени суток ',
  'программирование это интересно ',
  'please send me the file ',
  'let me know if you can ',
  'доброе утро всем ',
  'thank you very much '
];

function installProbe() {
  const el = document.getElementById('editor');
  const times = [];
  let started = null;
  let visible = null;
  el.addEventListener('input', () => {
    started = performance.now();
    visible = null;
  }, true);
  function frame() {
    const popup = document.getElementById('ru-t9-extension-host')?.shadowRoot
      ?.querySelector('.is-open[data-layout="ghost"]');
    function parts(node) {
      if (!node) return [];
      if (node.nodeType === 1 && node.hasAttribute('data-t9-private-slot')) return [{slot:node.getAttribute('data-t9-private-slot'),hiddenPrefix:node.classList.contains('t9-prefix')}];
      if (node.nodeType === 3) return [{text:node.nodeValue || ''}];
      return Array.from(node.childNodes || []).flatMap(parts);
    }
    const wordParts = parts(popup?.querySelector('.t9-item.is-active .t9-word'));
    const rect = popup?.getBoundingClientRect();
    const shown = wordParts.length && rect.width && rect.height && rect.right > 0 && rect.bottom > 0 &&
      rect.left < innerWidth && rect.top < innerHeight && Number(getComputedStyle(popup).opacity) > 0;
    visible = shown ? {parts:wordParts, mode: popup.dataset.ghostMode, revision:popup.getAttribute('data-t9-privacy-revision')} : null;
    if (started !== null && shown) {
      times.push(performance.now() - started);
      started = null;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.ghostProbe = () => ({text: el.value, start: el.selectionStart, end: el.selectionEnd,
    focused: document.activeElement === el, visible, times});
}

async function trial(page, baseUrl, wpm, target) {
  await page.goto(baseUrl + '/textarea.html');
  await page.click('#editor');
  await wait(400);
  await page.evaluate(installProbe);
  const kb = page.keyboard;
  const slot = 12000 / wpm;
  const read = async () => {
    const state=await page.evaluate(() => window.ghostProbe());
    if(state.visible) {
      // Resolve the current opaque slot snapshot in the trusted automation
      // process, never by writing the word into page-readable JS. A raced
      // unpainted revision is not counted as a visible candidate.
      const labels=await privateLabels(page);
      const word=state.visible.revision===labels.__revision?resolvePrivateParts(state.visible.parts,labels):null;
      state.visible=word===null?null:{word,mode:state.visible.mode};
    }
    return state;
  };
  const row = {keys: 0, tab: 0, ctrlRight: 0, space: 0, undo: 0, inline: 0, chip: 0};
  const start = performance.now();
  let deadline = start + slot;
  let text = '';
  let previous = '';
  let undoTo = null;
  while (text !== target || undoTo !== null) {
    await wait(Math.max(0, deadline - performance.now()));
    const state = await read();
    assert.deepEqual([state.text, state.start, state.end, state.focused], [text, text.length, text.length, true]);
    const hint = state.visible;
    const prefix = text.slice(text.lastIndexOf(' ') + 1);
    const word = hint?.word || '';
    const candidate = text.slice(0, text.length - prefix.length) + word + ' ';
    const first = candidate.slice(0, candidate.indexOf(' ', text.length) + 1);
    const signature = hint ? [text.length - prefix.length, word, hint.mode].join('|') : '';
    if (signature && signature !== previous) row[hint.mode]++;
    previous = signature;
    const accept = hint && word.startsWith(prefix);
    let cost = 1;
    if (undoTo !== null) {
      await kb.press('Backspace');
      row.undo++;
      text = undoTo;
      undoTo = null;
    } else if (accept && target.startsWith(candidate) && candidate.length > text.length + 1 &&
               !(target === tasks[0] && word.includes(' ') && first.length > text.length + 2)) {
      // One correction exercise per pace. Charge both the acceptance and its reversal.
      if (target === tasks[1] && prefix && !row.undo) undoTo = text;
      await kb.press('Tab');
      row.tab++;
      text = candidate;
    } else if (accept && target.startsWith(first) && first.length > text.length + 2 && word.includes(' ')) {
      await kb.down('Control');
      try { await kb.press('ArrowRight'); } finally { await kb.up('Control'); }
      row.ctrlRight++;
      cost = 2;
      text = first;
    } else {
      const ch = target[text.length];
      if (ch === ' ') {
        await kb.press('Space');
        row.space++;
      } else {
        await kb.type(ch);
      }
      text += ch;
    }
    row.keys += cost;
    deadline += cost * slot;
  }
  const elapsedMs = performance.now() - start;
  await wait(350);
  const final = await read();
  assert.deepEqual([final.text, final.start, final.end, final.focused], [target, target.length, target.length, true]);
  return {...row, chars: target.length, elapsedMs, times: final.times};
}

function report(rows) {
  const sum = key => rows.reduce((total, row) => total + row[key], 0);
  const times = rows.flatMap(row => row.times).sort((a,b) => a-b);
  const chars = sum('chars');
  const saved = chars - sum('keys');
  return {chars, keys: sum('keys'), saved, tab: sum('tab'), ctrlRight: sum('ctrlRight'), space: sum('space'),
    undo: sum('undo'), inline: sum('inline'), chip: sum('chip'),
    keyWpm: +(12000 * sum('keys') / sum('elapsedMs')).toFixed(1),
    outputWpm: +(12000 * chars / sum('elapsedMs')).toFixed(1), samples: times.length,
    p95Ms: times.length ? +times[Math.ceil(times.length * 0.95) - 1].toFixed(1) : null};
}
async function runGhostBenchmark(launch, baseUrl, extensionDir) {
  // Seed the two clean, temporary profiles identically except for display policy.
  // Never write to the installed extension or reuse a personal profile.
  for (const ghostDisplay of ['auto', 'long']) {
    const settings = {autoCapitalize: false, learningEnabled: false, ghostDisplay};
    await withFirefoxSettings(extensionDir, settings, async context => {
      const page = await context.newPage();
      await page.goto(baseUrl + '/textarea.html');
      await wait(500);
      await page.click('#editor');
      await page.keyboard.type('прогр', {delay: 100});
      await page.waitForFunction(() => document.getElementById('ru-t9-extension-host')
        ?.shadowRoot?.querySelector('.is-open[data-ghost-mode="inline"]'));
      await wait(1200);
      for (const pace of [50, 60, 70]) {
        const rows = [];
        for (const target of tasks) rows.push(await trial(page, baseUrl, pace, target));
        const result = report(rows);
        console.log(JSON.stringify({ghostDisplay, pace, ...result}));
        assert.ok(result.space && result.ctrlRight && result.tab && result.samples);
        assert.equal(result.undo, 1);
        if (ghostDisplay === 'long') assert.equal(result.chip, 0);
      }
    }, launch);
  }
}

module.exports = {runGhostBenchmark};
