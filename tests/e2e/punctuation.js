'use strict';
const assert = require('node:assert/strict');

async function punctuationCases(check, worker) {
  const before = 'Я думаю что завтра';
  const after = 'Я думаю, что завтра ';
  const atEnd = text => ({text, caretStart: text.length, caretEnd: text.length});
  for (const kind of ['textarea', 'contenteditable']) {
    await check('17.5-C history', kind, async (page, kb, state) => {
      await kb.insertText('Я думаю что');
      await kb.press('Space');
      assert.deepEqual(await state(), atEnd('Я думаю что '));
      await kb.insertText('завтра');
      await kb.press('Space');
      assert.deepEqual(await state(), atEnd(after));
      await kb.press('Control+z');
      assert.deepEqual(await state(), atEnd(before));
      await kb.press('Control+Shift+z');
      assert.deepEqual(await state(), atEnd(after));
      await kb.press('Control+z');
      await kb.press('Space');
      assert.deepEqual(await state(), atEnd(before + ' '));
    });
    await check('17.5-C Backspace', kind, async (page, kb, state) => {
      await kb.insertText(before);
      await kb.press('Space');
      assert.deepEqual(await state(), atEnd(after));
      await kb.press('Backspace');
      assert.deepEqual(await state(), atEnd(before + ' '));
      await kb.insertText('првиет');
      await kb.press('Space');
      await page.waitForTimeout(350);
      assert.deepEqual(await state(), atEnd(before + ' привет '));
    });
  }
  await check('17.5-C formatting', 'contenteditable', async (page, kb) => {
    await page.locator('#editor').evaluate(el => {
      el.innerHTML = 'Я думаю <strong>что</strong> завтра';
      getSelection().collapse(el.lastChild, el.lastChild.length);
    });
    await kb.press('Space');
    assert.equal(await page.locator('#editor').evaluate(el => el.textContent.replace(/\u00a0/g, ' ')), before + ' ');
    assert.equal(await page.locator('#editor strong').textContent({timeout: 1000}), 'что');
  });
  await check('17.5-C scroll', 'textarea', async (page, kb, state) => {
    const prefix = 'строка\n'.repeat(60);
    await kb.insertText(prefix + before);
    const field = page.locator('#editor');
    const top = await field.evaluate(el => el.scrollTop);
    assert.ok(top > 0);
    await kb.press('Space');
    assert.deepEqual(await state(), atEnd(prefix + after));
    assert.equal(await field.evaluate(el => el.scrollTop), top);
  });
  await check('17.5-C Ghost Compose', 'textarea', async (page, kb, state, ghost) => {
    await kb.insertText(before);
    await kb.press('Space');
    await kb.insertText('прогр');
    await ghost();
    await kb.press('Tab');
    const accepted = (await state()).text;
    assert.match(accepted, /^Я думаю, что завтра прогр.+ $/);
    await kb.press(',');
    assert.deepEqual(await state(), atEnd(accepted.trimEnd() + ', '));
  });
  await worker.evaluate(() => chrome.storage.local.set({
    userSnippets: {time: {trigger: ';time', expansion: 'утром'}}, snippetTriggerMode: 'space'
  }));
  await check('17.5-C snippet', 'textarea', async (page, kb, state) => {
    await kb.insertText(before);
    await kb.press('Space');
    await kb.type(';time');
    await kb.press('Space');
    assert.deepEqual(await state(), atEnd(after + 'утром '));
  });
  await worker.evaluate(() => chrome.storage.local.remove('userSnippets'));
}
module.exports = {punctuationCases};
