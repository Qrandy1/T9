'use strict';

const assert = require('node:assert/strict');

// A widget mounts in a 1px iframe and gets its final width later.
async function resizedFrameCases(context, baseUrl) {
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
      const word = await ghost.textContent();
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
    }
  } finally { await page.close(); }
}

module.exports = {resizedFrameCases};
