'use strict';

const assert = require('node:assert/strict');
const {setTimeout: wait} = require('node:timers/promises');

// Inspect painted frames, not all the inactive alternatives held in the DOM.
// A gap is a blank frame between two appearances of the SAME completion
// while the prefix still matches. A different prediction is not a gap.
function installProbe() {
  const field = document.getElementById('editor');
  const text = () => field.value ?? field.textContent;
  const errors = [];
  let samples, last, blank;
  window.startTrial = () => {
    samples = [];
    last = '';
    blank = 0;
  };
  window.finishTrial = () => {
    const trial = {samples, errors};
    samples = null;
    return trial;
  };
  window.addEventListener('input', event => {
    if (event.target === field && samples && text()) samples.push({prefix:text(), time:performance.now(), gap:0});
  }, true);
  function frame() {
    requestAnimationFrame(frame);
    const sample = samples?.at(-1);
    if (!sample) return;
    const prefix = text();
    const popups = [...document.querySelectorAll('#ru-t9-extension-host')].flatMap(host =>
      [...host.shadowRoot.querySelectorAll('.t9-popup.is-open')]);
    const words = popups.flatMap(popup => [...popup.querySelectorAll('.is-active .t9-word')])
      .filter(word => word.getBoundingClientRect().width > 0 && word.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}));
    if (popups.some(p => p.dataset.ghostMode !== 'inline')) errors.push(['chip', prefix]);
    if (words.length > 1 || popups.length > 1) errors.push(['duplicate', prefix]);
    if (!last.startsWith(prefix) || last.length === prefix.length) {
      last = '';
      blank = 0;
    }
    if (!words.length) {
      if (last) blank++;
      if (sample.word) sample.disappeared = true;
      return;
    }
    const word = words[0].textContent;
    const displayedPrefix = words[0].querySelector('.t9-prefix')?.textContent;
    if (displayedPrefix !== prefix || !word.startsWith(prefix) || word.length <= prefix.length) {
      errors.push(['stale', prefix, displayedPrefix, word]);
    }
    if (last === word) sample.gap += blank;
    blank = 0;
    last = word;
    sample.ms ??= performance.now() - sample.time;
    sample.disappeared = false;
    sample.word = word;
  }
  requestAnimationFrame(frame);
}

async function typingCases(page, baseUrl, kind, read) {
  await page.goto(baseUrl + '/' + kind + '.html');
  await wait(300);
  await page.click('#editor');
  await wait(400);
  const kb = page.keyboard;
  await page.evaluate(installProbe);
  for (const pace of [50,60,70,100]) {
    const interval = 12000 / pace;
    const samples = [];
    let elapsed = 0;
    for (const target of ['programmin', 'программир', 'прогр']) {
      await kb.press('Control+a');
      await kb.press('Backspace');
      await page.evaluate(() => window.startTrial());
      const start = performance.now();
      let prefix = '';
      for (const ch of target) {
        if (/[a-z]/.test(ch)) await kb.press(ch);
        else await kb.insertText(ch);
        prefix += ch;
        await wait(Math.max(0, start + interval * prefix.length - performance.now()));
      }
      elapsed += performance.now() - start;
      const trial = await page.evaluate(() => window.finishTrial());
      assert.deepEqual(trial.errors, [], kind + '/' + pace + ' ' + JSON.stringify(trial.errors.slice(0,3)));
      assert.deepEqual(trial.samples.map(s => s.prefix), [...target].map((_,i) => target.slice(0,i+1)));
      samples.push(...trial.samples);
      assert.deepEqual(await page.evaluate(read), [target, target.length, target.length, true]);
      if (target === 'прогр') {
        const hint = page.locator('#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word');
        await hint.waitFor({state:'visible', timeout:3000});
        const word = await hint.textContent();
        assert.match(word, /^прогр.+/);
        await kb.press('Tab');
        assert.deepEqual(await page.evaluate(read), [word + ' ', word.length + 1, word.length + 1, true]);
        await kb.press('Backspace');
        assert.deepEqual(await page.evaluate(read), ['прогр',5,5,true]);
      }
    }
    const ms = samples.filter(s => s.ms != null).map(s => s.ms).sort((a,b) => a - b);
    assert.ok(ms.length > 0, kind + ' no inline hints at ' + pace);
    console.log('[PASS] Ghost typing', JSON.stringify({kind, pace, actual:+(12000*samples.length/elapsed).toFixed(1),
      n:ms.length, p95:Math.round(ms[Math.ceil(ms.length * 0.95)-1]),
      gaps:samples.filter(s => s.gap).length, blankFrames:samples.reduce((n,s) => n + s.gap, 0),
      withdrawn:samples.filter(s => s.disappeared).map(s => s.prefix)}));
  }
}

module.exports = {typingCases};
