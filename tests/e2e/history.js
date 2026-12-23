'use strict';
const assert = require('node:assert/strict');
const {privateText} = require('./private_display');

async function historyCases(check, kinds, commands = ['Control+ArrowRight', 'Alt+ArrowRight', 'Alt+2']) {
  for (const kind of kinds) {
    for (const key of ['Tab', 'Space']) {
      await check('B1 ' + key, kind, async (page, kb, state, ghost) => {
        const before = 'alpha ' + (key === 'Tab' ? 'прогр' : 'првиет');
        await kb.insertText('alpha ');
        await kb.insertText(before.slice(6));
        await ghost();
        await page.waitForTimeout(800);
        await kb.press(key);
        await page.waitForTimeout(150);
        const after = await state();
        if (key === 'Space') assert.equal(after.text, 'alpha привет ');
        else assert.match(after.text, /^alpha прогр.+ $/);
        const atEnd = text => ({text, caretStart: text.length, caretEnd: text.length});
        assert.deepEqual(after, atEnd(after.text));
        await kb.press('Control+z');
        await page.waitForTimeout(150);
        assert.deepEqual(await state(), atEnd(before));
        await kb.press('Control+Shift+z');
        await page.waitForTimeout(150);
        assert.deepEqual(await state(), after);
      });
    }
  }
  for (const command of commands) {
    await check('B2 ' + command, 'textarea', async (page, kb, state, ghost) => {
      await kb.insertText('доброго ');
      await ghost();
      const [mod, key] = command.split('+');
      // Alt+digit opens the protected alternatives; read actual painted labels
      // instead of the formerly hidden plaintext in the host DOM. The quick
      // Alt+Right chord uses the already-painted first word before expansion.
      const rows = page.locator('#ru-t9-extension-host .t9-item');
      const wordAt = index => privateText(page, rows.nth(index).locator(':is(.t9-word,.t9-autocorrect-word,.t9-replace-word)').first(), 6000);
      const words = [await wordAt(0)];
      assert.match(words[0], /времени суток/);
      await kb.down(mod);
      if (key === '2') {
        await page.locator('#ru-t9-extension-host .t9-popup[data-layout="horizontal"][data-t9-privacy-ready="true"]').waitFor({state:'visible', timeout:6000});
        words[1] = await wordAt(1);
      }
      await kb.press(key);
      await kb.up(mod);
      const text = (await state()).text;
      if (key === '2') {
        assert.match(text, /^доброго .+ $/);
        assert.ok(words[1].includes(text.slice(8).trim()));
      } else assert.equal(text, 'доброго времени ');
    });
  }
}
module.exports = {historyCases};
