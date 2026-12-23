'use strict';
const assert = require('node:assert/strict');

async function layoutCases(context, baseUrl, read, worker) {
  const phrases = [
    ['всё yf месте', 'всё на месте'], ['готово yj не всё', 'готово но не всё'],
    ['rfr dblbi', 'как видишь'], ['мы yt уверены', 'мы не уверены'], ['тут b там', 'тут и там']
  ];
  const cases = [...phrases, [0, 1].map(i => phrases.map(p => p[i]).join('. ')),
    ...['plan b', 'витамин D', 'user@yf.ru', 'const b = 2'].map(s => [s, s])];
  const failures = [];
  for (const kind of ['textarea', 'contenteditable']) {
    const page = await context.newPage();
    try {
      await page.goto(baseUrl + '/' + kind + '.html');
      await page.waitForTimeout(450);
      const kb = page.keyboard;
      await page.click('#editor');
      await kb.insertText('прогр');
      await page.waitForFunction(() => {
        const root = document.getElementById('ru-t9-extension-host')?.shadowRoot;
        return root?.querySelector('.t9-item, .t9-ghost')?.textContent;
      }, null, {timeout: 30000});
      // Wait for the first complete dictionary-backed correction before timing fast bursts.
      await kb.press('Control+a');
      await kb.insertText('првиет');
      await kb.press('Space');
      await page.waitForFunction(() => {
        const el = document.querySelector('#editor');
        return (el.value || el.textContent).trim() === 'привет';
      }, null, {timeout: 15000});
      for (const [raw, expected] of cases) {
        await kb.press('Control+a');
        await kb.press('Backspace');
        const words = raw.split(' ');
        for (const word of words) {
          await kb.insertText(word.replace(/\.$/, ''));
          if (word.endsWith('.')) await kb.press('.');
          await kb.press('Space');
        }
        await page.waitForTimeout(350);
        const result = await read(page, kind);
        console.log(kind, raw, '=>', JSON.stringify(result));
        if (result.text.replace(/, но/g, ' но') !== expected + ' ' ||
            result.caretStart !== result.text.length || result.caretEnd !== result.caretStart) failures.push(kind + '/' + raw);
      }
      for (const [raw, expected] of [['мы yt уверены', 'мы не уверены'], kind === 'textarea' ? ['ghbdtn', 'привет'] : ['rfr', 'как']]) {
        await kb.press('Control+a');
        await kb.press('Backspace');
        await kb.insertText(raw);
        await kb.press('!');
        await page.waitForTimeout(400);
        assert.equal((await read(page, kind)).text, expected + '!');
        await kb.press('Backspace');
        assert.equal((await read(page, kind)).text, raw + '!');
        await kb.press('Space');
        await page.waitForTimeout(200);
        assert.equal((await read(page, kind)).text, raw + '! ');
      }
    } finally { await page.close(); }
  }
  if (worker) {
    const metrics = await worker.evaluate(() => computeUsageMetricsSummary().autocorrect);
    assert.equal(metrics.layout.undone, 2);
    assert.equal(metrics.lookback.undone, 2);
    console.log('Direct layout', metrics.layout.applied, 'lookback', metrics.lookback.applied);
    await speedCases(context, baseUrl, worker);
    await viewCases(context, baseUrl, worker, read);
  }
  assert.deepEqual(failures, []);
}

async function speedCases(context, baseUrl, worker) {
  const snapshot = () => worker.evaluate(() => computeTypingStatsSummary().today.speed);
  for (const kind of ['textarea', 'contenteditable']) {
    const page = await context.newPage();
    try {
      await page.goto(baseUrl + '/' + kind + '.html');
      await page.click('#editor');
      await page.waitForTimeout(300);
      const before = await snapshot();
      const kb = page.keyboard;
      for (const ch of 'прогр') await kb.insertText(ch);
      await page.waitForFunction(() => document.getElementById('ru-t9-extension-host')
        ?.shadowRoot?.querySelector('.t9-item, .t9-ghost')?.textContent);
      await kb.press('Tab');
      const length = await page.locator('#editor').evaluate(el => (el.value || el.textContent).length);
      assert.ok(length > 5);
      await page.waitForTimeout(3050);
      const accepted = await snapshot();
      assert.equal(accepted.manual - before.manual, 5);
      assert.equal(accepted.output - before.output, length);
      assert.equal(accepted.suggested - before.suggested, length - 5);
      await kb.press('Backspace');
      await page.waitForTimeout(3050);
      const undone = await snapshot();
      assert.equal(undone.manual - before.manual, 5);
      assert.equal(undone.output - before.output, 5);
      assert.equal(undone.suggested, before.suggested);
      console.log('[PASS] Speed: Tab and Backspace', kind);
    } finally { await page.close(); }
  }
}
async function viewCases(context, baseUrl, worker, read) {
  const page = await context.newPage();
  const views = () => worker.evaluate(() => computeUsageMetricsSummary().views);
  try {
    await worker.evaluate(() => {
      self.originalQuery = querySuggestions;
      querySuggestions = () => ({ok: true, suggestions: ['программирование'], suggestionSources: ['ngram']});
      return chrome.storage.local.set({popupLayout: 'ghost', bigramSuggestions: false});
    });
    await page.goto(baseUrl + '/textarea.html');
    await page.click('#editor');
    await page.waitForTimeout(500);
    const before = await views();
    const kb = page.keyboard;
    for (const chunk of ['прог', 'р', 'а', 'м']) {
      await kb.insertText(chunk);
      await page.waitForTimeout(170);
    }
    const shown = await views();
    const sum = (counts, key) => counts.inline[key] + counts.chip[key];
    assert.equal(sum(shown, 'shown') - sum(before, 'shown'), 1);
    await kb.press('Tab');
    await page.waitForTimeout(170);
    assert.equal(sum(await views(), 'accepted') - sum(before, 'accepted'), 1);
    // Finish a shorter word by hand. Space must leave the Ghost completion unused.
    const editor = page.locator('#editor');
    await kb.press('Control+a');
    await kb.insertText('программа');
    await page.waitForFunction(() => {
      const ghost = document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open[data-ghost-mode]');
      return ghost?.getBoundingClientRect().width > 0;
    }, null, {timeout: 3000});
    await page.waitForTimeout(100);
    const manual = await views();
    assert.equal(sum(manual, 'shown') - sum(before, 'shown'), 2);
    await kb.press('Space');
    await page.waitForTimeout(650);
    assert.equal(await editor.inputValue(), 'программа ');
    assert.deepEqual(await editor.evaluate(el => [el.selectionStart, el.selectionEnd]), [10, 10]);
    const continued = await views();
    assert.equal(sum(continued, 'continued') - sum(manual, 'continued'), 1);
    for (const key of ['accepted', 'closed', 'shown']) {
      assert.equal(sum(continued, key), sum(manual, key), key);
    }
    console.log('[PASS] Space preserves manual word and caret, one continuation');
    await worker.evaluate(() => chrome.storage.local.set({popupLayout: 'horizontal'}));
    await page.waitForTimeout(150);
    await kb.insertText('прог');
    await page.waitForTimeout(220);
    await page.locator('#editor').blur();
    await page.waitForTimeout(150);
    const closed = await views();
    assert.equal(closed.popup.shown - before.popup.shown, 1);
    assert.equal(closed.popup.closed - before.popup.closed, 1);
    console.log('[PASS] One Ghost impression across prefix updates, Tab, popup and focus loss');
    await worker.evaluate(() => {
      querySuggestions = () => ({ok: true, suggestions: ['добрый день'], suggestionSources: ['ngram']});
      return chrome.storage.local.set({popupLayout: 'ghost'});
    });
    for (const kind of ['textarea', 'contenteditable']) {
      for (const [key, text] of [['Control+ArrowRight', 'добрый '], ['Tab', 'добрый день '], ['Escape', 'доб']]) {
        await page.goto(baseUrl + '/' + kind + '.html');
        await page.click('#editor');
        await page.waitForTimeout(450);
        await kb.insertText('доб');
        const ghost = page.locator('#ru-t9-extension-host .is-open[data-ghost-mode]');
        await ghost.waitFor({state: 'visible', timeout: 5000});
        await kb.press(key);
        assert.deepEqual(await read(page, kind), {text, caretStart: text.length, caretEnd: text.length});
        assert.ok(await page.locator('#editor').evaluate(el => el === document.activeElement));
        if (key === 'Escape') {
          await ghost.waitFor({state: 'hidden', timeout: 1500});
          await kb.insertText('р');
          assert.deepEqual(await read(page, kind), {text: 'добр', caretStart: 4, caretEnd: 4});
          console.log('[PASS] Escape dismisses Ghost and preserves manual typing', kind);
          continue;
        }
        await kb.press('Backspace');
        assert.deepEqual(await read(page, kind), {text: 'доб', caretStart: 3, caretEnd: 3});
        console.log('[PASS] Ghost acceptance, focus, caret and Backspace', kind, key);
      }
      for (const key of ['Control+ArrowRight', 'Control+Shift+ArrowRight']) {
        await page.goto(baseUrl + '/' + kind + '.html');
        await page.click('#editor');
        await page.waitForTimeout(450);
        await kb.insertText('я текст');
        await kb.press('Home');
        await kb.press('ArrowRight');
        await kb.insertText(' доб');
        await page.locator('#ru-t9-extension-host .t9-popup.is-open').waitFor({state: 'visible', timeout: 5000});
        const text = 'я доб текст';
        assert.deepEqual(await read(page, kind), {text, caretStart: 5, caretEnd: 5});
        await kb.press(key);
        const state = await read(page, kind);
        assert.equal(state.text, text);
        assert.equal(state.caretEnd, 6);
        // The contenteditable reader reports only the focus endpoint.
        const selected = await page.locator('#editor').evaluate(el => el.isContentEditable
          ? window.getSelection().toString()
          : el.value.slice(el.selectionStart, el.selectionEnd));
        assert.equal(selected, key.includes('Shift') ? ' ' : '');
        console.log('[PASS] Native navigation and selection with an open suggestion', kind, key);
      }
    }
  } finally {
    await page.close();
    await worker.evaluate(() => {
      querySuggestions = self.originalQuery;
      delete self.originalQuery;
      return chrome.storage.local.remove(['popupLayout', 'bigramSuggestions']);
    });
  }
}
module.exports = {layoutCases};
