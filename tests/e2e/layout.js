'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {privateText} = require('./private_display');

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
      assert.ok(await privateText(page, page.locator('#ru-t9-extension-host .is-open .t9-item.is-active :is(.t9-word,.t9-autocorrect-word,.t9-replace-word), #ru-t9-extension-host .t9-ghost.is-visible').first(), 30000));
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
    await clipboardCases(context, baseUrl, worker);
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
      assert.ok(await privateText(page, page.locator('#ru-t9-extension-host .is-open .t9-item.is-active :is(.t9-word,.t9-autocorrect-word,.t9-replace-word), #ru-t9-extension-host .t9-ghost.is-visible').first(), 30000));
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
      assert.equal(undone.activeOutput - before.activeOutput, 5);
      console.log('[PASS] Speed: Tab and Backspace', kind);
    } finally { await page.close(); }
  }
}
async function clipboardCases(context, baseUrl, worker) {
  const snapshot = () => worker.evaluate(() => computeTypingStatsSummary().today.speed);
  await context.grantPermissions(['clipboard-write'], {origin: baseUrl});
  const paste = 'x'.repeat(500);
  try {
    for (const kind of ['textarea', 'contenteditable']) {
      const page = await context.newPage();
      try {
        await page.goto(baseUrl + '/' + kind + '.html');
        const el = page.locator('#editor');
        await el.click();
        await page.waitForTimeout(450);
        await page.evaluate(value => navigator.clipboard.writeText(value), paste);
        const before = await snapshot();
        const kb = page.keyboard;
        await kb.insertText('abc');
        const check = async (text, output, manual = 3) => {
          assert.equal(await el.evaluate(e => e.value ?? e.textContent), text);
          // Focus loss flushes the content batch. Wait for the worker even for zero deltas.
          await el.blur();
          await page.waitForTimeout(200);
          const speed = await snapshot();
          assert.deepEqual([speed.manual - before.manual, speed.output - before.output,
            speed.suggested - before.suggested], [manual, output, 0]);
          await el.focus();
          await kb.press('End');
        };
        await kb.press('Control+v');
        await check('abc' + paste, 3);
        for (const [command, text, count] of [
          ['Control+z', 'abc', 3], ['Control+z', '', 0],
          ['Control+Shift+z', 'abc', 3], ['Control+Shift+z', 'abc' + paste, 3],
          ['Control+z', 'abc', 3]
        ]) {
          await kb.press(command);
          await check(text, count);
        }
        await kb.insertText('🙂');
        await check('abc🙂', 4, 4);
        await kb.press('Backspace');
        await check('abc', 3, 4);
        const select = (start, end) => el.evaluate((e, [a, b]) => {
          if (e.setSelectionRange) return e.setSelectionRange(a, b);
          const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
          const range = document.createRange();
          let pos = 0;
          while (walker.nextNode()) {
            const node = walker.currentNode;
            if (a >= pos && a <= pos + node.length) range.setStart(node, a - pos);
            if (b <= pos + node.length) {
              range.setEnd(node, b - pos);
              break;
            }
            pos += node.length;
          }
          getSelection().removeAllRanges();
          getSelection().addRange(range);
        }, [start, end]);
        await kb.press('Control+v');
        await kb.press('Control+z');
        await check('abc', 3, 4);
        await kb.press('Control+Shift+z');
        await check('abc' + paste, 3, 4);
        await select(3, 503);
        await kb.press('Backspace');
        await check('abc', 3, 4);
        await kb.press('Control+z');
        await check('abc' + paste, 3, 4);
        await select(103, 403);
        await kb.press('Backspace');
        await check('abc' + paste.slice(0, 200), 3, 4);
        await select(2, 103);
        await kb.insertText('y');
        await check('aby' + paste.slice(0, 100), 3, 5);
        await select(3, 103);
        await kb.press('Backspace');
        await check('aby', 3, 5);
        console.log('[PASS] Clipboard, grouped undo/redo and emoji', kind);
      } finally { await page.close(); }
    }
  } finally { await context.clearPermissions(); }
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
      await navigationCases(page, baseUrl, kind);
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
async function navigationCases(page, baseUrl, kind) {
  const kb = page.keyboard;
  const editor = page.locator('#editor');
  const snapshot = () => editor.evaluate(el => {
    const focused = document.activeElement === el;
    if (!el.isContentEditable) {
      return {text: el.value, start: el.selectionStart, end: el.selectionEnd,
        selected: el.value.slice(el.selectionStart, el.selectionEnd), focused};
    }
    const sel = getSelection();
    const range = sel.getRangeAt(0);
    const offset = (node, pos) => {
      if (!el.contains(node)) return -1;
      const prefix = document.createRange();
      prefix.selectNodeContents(el);
      prefix.setEnd(node, pos);
      return prefix.toString().length;
    };
    return {text: el.textContent, start: offset(range.startContainer, range.startOffset),
      end: offset(range.endContainer, range.endOffset), selected: sel.toString(), focused};
  });
  const text = 'я доб текст';
  for (const key of ['Control+ArrowRight', 'Control+Shift+ArrowRight']) {
    // about:blank has the identical fixture markup but no extension content script.
    await page.goto('about:blank');
    await page.setContent(await fs.readFile(path.join(__dirname, 'fixtures', kind + '.html'), 'utf8'));
    let native;
    for (const enabled of [false, true]) {
      if (enabled) {
        await page.goto(baseUrl + '/' + kind + '.html');
        await page.waitForTimeout(450);
      }
      await editor.click();
      await kb.insertText('я текст');
      await kb.press('Home');
      await kb.press('ArrowRight');
      await kb.insertText(' доб');
      if (enabled) {
        await page.locator('#ru-t9-extension-host .t9-popup.is-open').waitFor({state: 'visible', timeout: 5000});
      } else {
        assert.equal(await page.locator('#ru-t9-extension-host').count(), 0);
      }
      assert.deepEqual(await snapshot(), {text, start: 5, end: 5, selected: '', focused: true});
      await kb.press(key);
      const actual = await snapshot();
      if (enabled) {
        assert.deepEqual(actual, native, kind + ' ' + key);
      } else {
        assert.equal(actual.text, text);
        assert.ok(actual.focused && actual.end > 5);
        assert.equal(actual.start, key.includes('Shift') ? 5 : actual.end);
        assert.equal(actual.selected, text.slice(actual.start, actual.end));
        native = actual;
      }
    }
    console.log('[PASS] Native navigation and selection with an open suggestion', kind, key, native.end);
  }
}
module.exports = {layoutCases, navigationCases, clipboardCases, speedCases};
