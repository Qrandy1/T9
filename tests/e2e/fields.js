'use strict';

const assert = require('node:assert/strict');

async function fieldCases(check, worker, fixtures) {
  const trigger = ';mail';
  const expansion = 'Mint Blue River';
  const settings = {userSnippets: {mail: {trigger, expansion}}, snippetTriggerMode: 'both', learningEnabled: true};
  await worker.evaluate(value => chrome.storage.local.set(value), settings);
  for (const {kind} of fixtures) {
    for (const key of ['Tab', 'Space']) {
      await check('B3 ' + key, kind, async (page, kb, state, ghost) => {
        await kb.type(trigger, {delay: 30});
        await ghost();
        await kb.press(key);
        await page.waitForTimeout(100);
        const suffix = key === 'Space' ? ' ' : '';
        assert.equal((await state()).text, expansion + suffix);
        await kb.press('Backspace');
        await page.waitForTimeout(100);
        assert.equal((await state()).text, trigger + suffix);
      });
    }
  }
  await worker.evaluate(() => chrome.storage.local.set({snippetTriggerMode: 'space'}));
  await check('B3 Tab list', 'textarea', async (page, kb, state, ghost) => {
    await kb.type(trigger, {delay: 30});
    await ghost();
    await kb.press('Tab');
    const expanded = (await state()).text;
    await page.waitForTimeout(250);
    const profile = await worker.evaluate(async () => {
      const {userSnippets, ...store} = await chrome.storage.local.get(null);
      return JSON.stringify([userBoosts, [...bigramsByPrev], [...trigramsByPair], store]);
    });
    assert.doesNotMatch(profile, /\b(mint|blue|river)\b/i);
    assert.equal(expanded, expansion + ' ');
    await kb.press('Backspace');
    assert.equal((await state()).text, trigger + ' ');
  });
  await worker.evaluate(() => chrome.storage.local.remove('userSnippets'));

  await check('E1 maxlength', 'textarea', async (page, kb, state, ghost) => {
    const accepted = await worker.evaluate(() => self.accepted.length);
    await page.locator('#editor').evaluate(el => { el.maxLength = 6; });
    await kb.insertText('прогр');
    await ghost();
    await kb.press('Tab');
    assert.equal((await state()).text, 'прогр');
    assert.equal(await worker.evaluate(() => self.accepted.length), accepted);
    assert.equal(await page.locator('#editor').evaluate(el => el === document.activeElement), false);
  });
  await check('E1 shadow', 'textarea', async (page, kb, state, ghost) => {
    await page.evaluate(() => {
      const host = document.createElement('div');
      document.body.append(host);
      const el = document.createElement('textarea');
      host.attachShadow({mode:'open'}).append(el);
      window.events = [];
      for (const target of [el, host, window]) {
        target.addEventListener('input', event => window.events.push([event.composed, el.value]));
      }
      el.focus();
    });
    await kb.insertText('прогр');
    await ghost();
    await page.evaluate(() => { window.events.length = 0; });
    await kb.press('Tab');
    const events = await page.evaluate(() => window.events);
    assert.equal(events.length, 3);
    const value = events[0][1];
    assert.match(value, /^прогр.+ $/);
    assert.deepEqual(events, Array(3).fill([true, value]));
    await kb.press('Control+z');
    assert.equal(await page.evaluate(() => window.events.at(-1)[1]), 'прогр');
    await kb.press('Control+Shift+z');
    assert.equal(await page.evaluate(() => window.events.at(-1)[1]), value);
  });
}
module.exports = {fieldCases};
