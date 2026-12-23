'use strict';

const assert = require('node:assert/strict');

async function raceCases(check, worker) {
  // Send native text input and Tab consecutively, without waiting for a query.
  await check('A1 fast', 'textarea', async (page, kb, state, ghost) => {
    await kb.insertText('прогр');
    await ghost();
    await kb.insertText('есс');
    await kb.press('Tab');
    assert.match((await state()).text, /^прогресс/);
  });
  for (const action of ['click', 'Alt+2', 'ArrowRight', 'Tab', 'IME', 'paste', 'focus']) {
    await check('A1 ' + action, 'textarea', async (page, kb, state, ghost) => {
      const text = 'прогр прогр';
      await kb.insertText(text);
      await ghost();
      // No input event on setSelectionRange. Exercise the synchronous guard
      // before the browser delivers selectionchange.
      const result = await page.evaluate(action => {
        const el = document.getElementById('editor');
        const item = document.getElementById('ru-t9-extension-host').shadowRoot.querySelector('.t9-item');
        let target = el;
        if (action === 'focus') {
          target = document.createElement('textarea');
          document.body.append(target);
          target.value = el.value;
          target.focus();
        } else if (action === 'IME') {
          el.dispatchEvent(new CompositionEvent('compositionstart', {bubbles:true}));
        } else if (action === 'paste') {
          el.setRangeText('есс', el.value.length, el.value.length, 'end');
          el.dispatchEvent(new InputEvent('input', {bubbles:true, inputType:'insertFromPaste'}));
        } else el.setSelectionRange(5, 5);
        if (action === 'click') item.click();
        else {
          const altKey = action === 'Alt+2';
          const key = altKey ? '2' : action === 'ArrowRight' ? action : 'Tab';
          const event = new KeyboardEvent('keydown', {key, altKey, bubbles:true, cancelable:true});
          if (!target.dispatchEvent(event)) return 'intercepted';
        }
        return target.value;
      }, action);
      const expected = action === 'paste' ? text + 'есс' : text;
      assert.equal(result, expected);
      assert.equal((await state()).text, expected);
    });
  }
  await check('A1 clipboard', 'textarea', async (page, kb, state, ghost) => {
    await page.context().grantPermissions(['clipboard-write'], {origin: new URL(page.url()).origin});
    try {
      await page.evaluate(() => navigator.clipboard.writeText('есс'));
      await kb.insertText('прогр');
      await ghost();
      await kb.press('Control+v');
      await kb.press('Tab');
      assert.equal((await state()).text, 'прогресс');
    } finally { await page.context().clearPermissions(); }
  });
  await check('A1 composition', 'textarea', async (page, kb, state, ghost) => {
    await kb.insertText('прогр');
    await ghost();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', {text: 'есс', selectionStart: 3, selectionEnd: 3});
    assert.equal((await state()).text, 'прогресс');
    await kb.press('Tab');
    assert.equal((await state()).text, 'прогресс');
  });
  await check('A2 delayed fix', 'textarea', async (page, kb, state) => {
    const text = 'првиет првиет';
    await kb.insertText(text);
    await kb.press('Control+Shift+ArrowLeft');
    await page.locator('[data-action=fix]').waitFor({state: 'visible', timeout: 3000});
    // A real click is required at the privacy boundary. Hold the background
    // response so changing selection before it arrives is deterministic.
    await worker.evaluate(() => {
      const original = ensureReady;
      self.releaseSelectionQuery = () => { ensureReady = original; };
      ensureReady = (...args) => {
        ensureReady = original;
        return new Promise(resolve => {
          self.heldSelectionQuery = true;
          self.releaseSelectionQuery = () => resolve(original(...args));
        });
      };
    });
    try {
      await page.locator('[data-action=fix]').click();
      await page.evaluate(() => document.querySelector('#editor').setSelectionRange(0, 6));
      assert.equal(await worker.evaluate(() => self.heldSelectionQuery), true);
      await worker.evaluate(() => self.releaseSelectionQuery());
      await page.waitForTimeout(500);
      assert.deepEqual(await state(), {text, caretStart: 0, caretEnd: 6});
    } finally { await worker.evaluate(() => self.releaseSelectionQuery()).catch(()=>{}); }
  });
  await check('A1 reorder', 'textarea', async (page, kb, state, ghost) => {
    await kb.insertText('прогр');
    await ghost();
    // Hold the first real query at its readiness barrier until the next
    // response has rendered. Restore the worker even if an assertion fails.
    await worker.evaluate(() => {
      const original = ensureReady;
      self.releaseQuery = () => { ensureReady = original; };
      ensureReady = (...args) => {
        ensureReady = original;
        return new Promise(resolve => {
          self.heldQuery = true;
          self.releaseQuery = () => resolve(original(...args));
        });
      };
    });
    try {
      await kb.insertText('а');
      for (let i = 0; i < 50 && !await worker.evaluate(() => self.heldQuery); i++) await page.waitForTimeout(20);
      assert.ok(await worker.evaluate(() => self.heldQuery));
      await kb.press('Control+a');
      await kb.insertText('прив');
      await ghost();
    } finally {
      await worker.evaluate(() => {
        self.releaseQuery();
        delete self.releaseQuery;
        delete self.heldQuery;
      });
    }
    await page.waitForTimeout(300);
    await kb.press('Tab');
    assert.match((await state()).text, /^прив.+ $/);
  });
}
module.exports = {raceCases};
