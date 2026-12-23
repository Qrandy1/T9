'use strict';

const assert = require('node:assert/strict');
const {setTimeout: wait} = require('node:timers/promises');
const {privateFrame, privateText, resolvePrivateParts} = require('./private_display');

// Inspect painted frames, not all the inactive alternatives held in the DOM.
// A gap is a blank frame between two appearances of the SAME completion
// while the prefix still matches. A different prediction is not a gap.
function installProbe() {
  const field = document.getElementById('editor');
  const text = () => field.value ?? field.textContent;
  const parts = node => !node ? [] : node.nodeType === 1 && node.hasAttribute('data-t9-private-slot')
    ? [{slot:node.getAttribute('data-t9-private-slot'),hiddenPrefix:node.classList.contains('t9-prefix')}]
    : node.nodeType === 3 ? [{text:node.nodeValue || ''}] : Array.from(node.childNodes || []).flatMap(parts);
  const now = () => performance.timeOrigin + performance.now();
  let samples, frames, errors;
  window.startTrial = () => { samples = []; frames = []; errors = []; };
  window.finishTrial = () => {
    const trial = {samples, frames, errors};
    samples = null;
    return trial;
  };
  window.addEventListener('input', event => {
    if (event.target === field && samples && text()) samples.push({prefix:text(), time:now(), gap:0});
  }, true);
  function frame() {
    requestAnimationFrame(frame);
    if (!samples?.length) return;
    const prefix = text();
    const popups = [...document.querySelectorAll('#ru-t9-extension-host')].flatMap(host =>
      [...(host.shadowRoot?.querySelectorAll('.t9-popup.is-open') || [])]);
    const words = popups.flatMap(popup => [...popup.querySelectorAll('.is-active .t9-word')])
      .filter(word => word.getBoundingClientRect().width > 0 && word.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}));
    if (popups.some(p => p.dataset.ghostMode !== 'inline')) errors.push(['chip', prefix]);
    if (words.length > 1 || popups.length > 1) errors.push(['duplicate', prefix]);
    const word = words[0];
    const host = document.getElementById('ru-t9-extension-host');
    const overlay = host?.shadowRoot?.querySelector('.t9-private-display');
    frames.push({sample:samples.length-1, time:now(), prefix,
      revision:popups[0]?.getAttribute('data-t9-privacy-revision') || host?.getAttribute('data-t9-privacy-revision') || '',
      rendererVisible:Boolean(overlay && overlay.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})),
      word:word ? parts(word) : null, displayedPrefix:word ? parts(word.querySelector('.t9-prefix')) : null});
  }
  requestAnimationFrame(frame);
}

// Collect paint revisions inside the renderer with a trusted Playwright frame
// inspector. Its plaintext is returned only to this Node process; never to the
// page realm. Parent rAF records only numeric slots/visibility and input text.
function installRendererProbe() {
  const view = document.getElementById('t9-private-view');
  if (!view) throw Error('private renderer not ready');
  let paints = [];
  const snapshot = () => paints.push({time:performance.timeOrigin+performance.now(),
    revision:view.getAttribute('data-t9-privacy-revision') || '', labels:{...Object.fromEntries(
      [...view.querySelectorAll('.t9-private-text[data-t9-private-slot]')].map(el=>[el.getAttribute('data-t9-private-slot'),el.textContent || ''])),
      __announcement:document.getElementById('t9-private-announcement')?.textContent || ''}});
  new MutationObserver(snapshot).observe(view, {subtree:true, childList:true, attributes:true, characterData:true});
  snapshot();
  window.takePaintTrace = () => {const out=paints;paints=paints.slice(-1);return out;};
}

function analyzeTrial(trial, paints) {
  let last = '', blank = 0;
  paints.sort((a,b)=>a.time-b.time);
  let paintIndex = -1;
  for (const frame of trial.frames) {
    const sample = trial.samples[frame.sample];
    const prefix = frame.prefix;
    if (!last.startsWith(prefix) || last.length === prefix.length) {last='';blank=0;}
    while (paintIndex+1 < paints.length && paints[paintIndex+1].time <= frame.time) paintIndex++;
    const paint = paints[paintIndex];
    if (frame.rendererVisible && paint?.labels.__announcement && frame.revision && paint.revision !== frame.revision) {
      trial.errors.push(['stale-revision',prefix,paint.revision,frame.revision]);
    }
    const word = frame.word && frame.rendererVisible && paint && paint.revision === frame.revision
      ? resolvePrivateParts(frame.word,paint.labels) : null;
    let displayedPrefix = word ? resolvePrivateParts(frame.displayedPrefix,paint.labels) : null;
    if (word && displayedPrefix === null) {
      const suffix = resolvePrivateParts(frame.word.filter(part => !part.hiddenPrefix), paint.labels);
      if (suffix && word.endsWith(suffix) && paint.labels.__announcement === word) displayedPrefix = word.slice(0, -suffix.length);
    }
    if (!word) {
      if (last) blank++;
      if (sample.word) sample.disappeared=true;
      continue;
    }
    if (displayedPrefix !== prefix || !word.startsWith(prefix) || word.length <= prefix.length) {
      trial.errors.push(['stale',prefix,displayedPrefix,word]);
    }
    if (last === word) sample.gap += blank;
    blank=0;last=word;
    sample.ms ??= frame.time - sample.time;
    sample.disappeared=false;
    sample.word=word;
  }
  return trial;
}

async function typingCases(page, baseUrl, kind, read) {
  await page.goto(baseUrl + '/' + kind + '.html');
  await wait(300);
  await page.click('#editor');
  await wait(400);
  const kb = page.keyboard;
  // Mount the secure renderer before measuring steady-state typing. No word is
  // accepted; the normal test still measures every prefix and every page rAF.
  await kb.insertText('прогр');
  await privateText(page, '#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word', 15000);
  const renderer = privateFrame(page);
  assert.ok(renderer, 'private renderer must exist');
  await renderer.evaluate(installRendererProbe);
  await kb.press('Control+a');
  await kb.press('Backspace');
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
      const trial = analyzeTrial(await page.evaluate(() => window.finishTrial()), await renderer.evaluate(() => window.takePaintTrace()));
      assert.deepEqual(trial.errors, [], kind + '/' + pace + ' ' + JSON.stringify(trial.errors.slice(0,3)));
      assert.deepEqual(trial.samples.map(s => s.prefix), [...target].map((_,i) => target.slice(0,i+1)));
      samples.push(...trial.samples);
      assert.deepEqual(await page.evaluate(read), [target, target.length, target.length, true]);
      if (target === 'прогр') {
        const hint = page.locator('#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word');
        await hint.waitFor({state:'visible', timeout:3000});
        const word = await privateText(page, hint);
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
