'use strict';

const assert = require('node:assert/strict');
const {acknowledgedPrivateText} = require('./acknowledged_private_text');

async function textareaKeys(frame, kb, label, beforeAccept = null, readText = acknowledgedPrivateText) {
  const editor = frame.locator('#editor');
  const ghost = frame.locator('#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word');
  const verify = async (text, start = text.length, end = text.length) => {
    const actual = await editor.evaluate(el =>
      [el.value, el.selectionStart, el.selectionEnd, el.getRootNode().activeElement === el]);
    assert.deepEqual(actual, [text, start, end, true], label + ' ' + JSON.stringify(actual));
  };
  const type = async text => {
    await kb.press('Control+a');
    await kb.press('Backspace');
    await kb.insertText(text);
    await ghost.waitFor({state:'visible', timeout:10000});
    await verify(text);
  };
  await type('прогр');
  await kb.press('Escape');
  await ghost.waitFor({state:'hidden', timeout:2000});
  await verify('прогр');
  await type('прогр');
  await kb.press('Shift+ArrowLeft');
  await verify('прогр', 4, 5);
  await ghost.waitFor({state:'hidden', timeout:2000});
  await kb.press('End');
  await ghost.waitFor({state:'visible', timeout:5000});
  if (beforeAccept) await beforeAccept(frame, 'selection-End-Tab');
  const word = await readText(frame, ghost);
  await kb.press('Tab');
  await verify(word + ' ');
  await kb.press('Backspace');
  await verify('прогр');
  await type('доброго ');
  if (beforeAccept) await beforeAccept(frame, 'next-word');
  assert.equal(await readText(frame, ghost), 'времени суток');
  await kb.press('Control+ArrowRight');
  await verify('доброго времени ');
  console.log('[PASS] Escape, selection, Tab, Backspace and Ctrl+Right', label);
}

async function shadowKeys(page, baseUrl) {
  await page.goto(baseUrl + '/textarea.html');
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const host = document.createElement('div');
    document.body.append(host);
    const el = document.getElementById('editor');
    el.style.cssText = 'width:520px;height:100px;font-size:16px';
    host.attachShadow({mode:'open'}).append(el);
    window.observed = [];
    for (const node of [el, host, window]) {
      node.addEventListener('input', event => window.observed.push([event.composed, el.value]));
    }
    el.focus();
  });
  await page.waitForTimeout(400);
  const kb = page.keyboard;
  await kb.insertText('прогр');
  const ghost = page.locator('#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word');
  await ghost.waitFor({state:'visible', timeout:10000});
  const word = await acknowledgedPrivateText(page, ghost);
  await page.evaluate(() => { window.observed.length = 0; });
  await kb.press('Tab');
  assert.deepEqual(await page.evaluate(() => window.observed), Array(3).fill([true, word + ' ']));
  const state = () => page.locator('#editor').evaluate(el => [el.value, el.selectionStart, el.selectionEnd]);
  await kb.press('Control+z');
  assert.deepEqual(await state(), ['прогр', 5, 5]);
  await kb.press('Control+Shift+z');
  assert.deepEqual(await state(), [word + ' ', word.length + 1, word.length + 1]);
  await textareaKeys(page, kb, 'open Shadow DOM');
}

// A widget mounts in a 1px iframe and gets its final width later.
async function resizedFrameCases(context, baseUrl, beforeAccept = null, readText = acknowledgedPrivateText) {
  const page = await context.newPage();
  try {
    await page.goto(baseUrl + '/textarea.html');
    for (const host of ['127.0.0.1', 'localhost']) {
      const url = new URL('/textarea.html', baseUrl);
      url.hostname = host;
      await page.evaluate(src => new Promise(resolve => {
        document.querySelector('iframe')?.remove();
        const iframe = document.createElement('iframe');
        iframe.width = '1';
        iframe.height = '250';
        iframe.src = src;
        iframe.onload = () => resolve();
        document.body.prepend(iframe);
      }), url.href);
      const child = page.frames().find(frame => frame.parentFrame() && frame.url() === url.href);
      assert.ok(child, host + ' iframe missing');
      await page.waitForTimeout(300);
      assert.equal(await child.evaluate(() => innerWidth), 1);
      assert.equal(await child.locator('#ru-t9-extension-host').count(), 0);
      await page.locator('iframe').evaluate(el => { el.width = '600'; });
      await child.waitForFunction(() => innerWidth === 600);
      const editor = child.locator('#editor');
      await editor.click();
      await page.waitForTimeout(350);
      const kb = page.keyboard;
      const read = () => editor.evaluate(el => [el.value, el.selectionStart, el.selectionEnd]);
      await kb.insertText('прогр');
      const ghost = child.locator('#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word');
      await ghost.waitFor({state: 'visible', timeout: 20000});
      if (beforeAccept) await beforeAccept(child, 'initial-Tab');
      const word = await readText(child, ghost);
      assert.match(word, /^прогр.+/);
      const expected = word + ' ';
      assert.deepEqual(await read(), ['прогр', 5, 5]);
      await kb.press('Tab');
      assert.deepEqual(await read(), [expected, expected.length, expected.length]);
      await kb.press('Control+z');
      assert.deepEqual(await read(), ['прогр', 5, 5]);
      await kb.press('Control+Shift+z');
      assert.deepEqual(await read(), [expected, expected.length, expected.length]);
      console.log('[PASS] E2 resized iframe, inline Ghost, Tab, undo and redo', host);
      await textareaKeys(child, kb, host + ' iframe', beforeAccept, readText);
    }
  } finally { await page.close(); }
}

module.exports = {resizedFrameCases, shadowKeys};
