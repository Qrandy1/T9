'use strict';

const assert = require('node:assert/strict');
const {setTimeout: wait} = require('node:timers/promises');
const {privateText} = require('./private_display');

function readModel(kind) {
  const el = document.getElementById('editor');
  const normalize = text => text.replace(/\u00a0/g, ' ');
  const focused = document.activeElement === el;
  let dom = el.value ?? el.textContent;
  let model, submitted, start, end, history;
  if (kind === 'react') {
    model = document.querySelector('output').textContent;
    submitted = new FormData(el.form).get(el.name);
    start = el.selectionStart;
    end = el.selectionEnd;
  } else if (kind === 'quill') {
    const state = window.readQuill();
    if (!state.text.endsWith('\n')) throw new Error('Quill terminal newline missing');
    model = state.text.slice(0, -1);
    const delta = JSON.parse(JSON.stringify(state.delta));
    if (delta.some(op => typeof op.insert !== 'string')) throw new Error('Unexpected Quill embed');
    submitted = delta.map(op => op.insert).join('').replace(/\n$/, '');
    start = state.start;
    end = state.end;
  } else if (kind === 'prosemirror') {
    const {doc, selection} = window.__pmView.state;
    const json = doc.toJSON();
    if (json.content.length !== 1) throw new Error('Unexpected paragraph boundary');
    model = doc.textContent;
    submitted = (json.content[0].content || []).map(node => node.text).join('');
    start = selection.from - 1;
    end = selection.to - 1;
  } else {
    const state = window.readSlate();
    dom = state.dom;
    model = state.model;
    submitted = state.serialized;
    history = [state.undo, state.redo];
    [start, end] = window.readSlateSelection() || [null, null];
  }
  return {dom: normalize(dom), model: normalize(model), submitted: normalize(submitted), focused,
    selection: focused ? [start, end] : null, ...(history ? {history} : {})};
}

async function openEditor(page, baseUrl, kind) {
  await page.goto(baseUrl + '/' + kind + '.html');
  await page.waitForFunction(() => document.getElementById('editor'));
  await page.bringToFront();
  await page.click('#editor');
  // Empty ProseMirror paragraphs need a model selection before the first key.
  if (kind === 'prosemirror') await page.evaluate(() => window.__pmView.focus());
  else await page.focus('#editor');
  await wait(400);
}

async function editorCase(page, baseUrl, kind, key) {
  await openEditor(page, baseUrl, kind);
  const kb = page.keyboard;
  const prefix = key === 'Tab' ? 'прогр' : 'првиет';
  await kb.type(prefix, {delay: 50});
  await page.waitForFunction(() => {
    const popup = document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open[data-ghost-mode]');
    return popup?.getBoundingClientRect().width && Number(getComputedStyle(popup).opacity) > 0;
  });
  // Separate typing from the edit in Quill and ProseMirror history.
  await wait(1150);
  const mode = await page.evaluate(() => document.getElementById('ru-t9-extension-host').shadowRoot.querySelector('.is-open[data-ghost-mode]').dataset.ghostMode);
  const hint = {mode, word:await privateText(page,'#ru-t9-extension-host .is-open[data-ghost-mode] .is-active .t9-word')};
  const preview = kind === 'slate';
  const verify = async (text, focused = true, undo = 1, redo = 0) => {
    await wait(200);
    const state = await page.evaluate(readModel, kind);
    assert.deepEqual(state, {dom: text, model: text, submitted: text, focused,
      selection: focused ? [text.length, text.length] : null, ...(preview ? {history: [undo, redo]} : {})}, kind + ' ' + key + ' ' + text);
  };
  await verify(prefix);
  if (key === 'Tab') {
    assert.match(hint.word, /^прогр.+/);
    assert.equal(hint.mode, 'inline');
  } else {
    assert.equal(hint.mode, 'chip');
  }
  await kb.press(key);
  async function historyKey(redo) {
    await kb.down('Control');
    if (redo) await kb.down('Shift');
    try { await kb.press('z'); } finally {
      if (redo) await kb.up('Shift');
      await kb.up('Control');
    }
  }
  if (preview) {
    // Slate owns document writes. Tab remains native, Space inserts a space.
    const expected = prefix + (key === 'Space' ? ' ' : '');
    await verify(expected, key === 'Space');
    await page.focus('#editor');
    await kb.press('End');
    await kb.press('Backspace');
    await verify(expected.slice(0, -1), true, 2);
    await historyKey(false);
    await verify(expected, true, 1, 1);
    await historyKey(true);
    await verify(expected.slice(0, -1), true, 2);
  } else {
    const expected = (key === 'Tab' ? hint.word : 'привет') + ' ';
    await verify(expected);
    await historyKey(false);
    await verify(prefix);
    await historyKey(true);
    await verify(expected);
  }
  console.log('[PASS] DOM, model, serialization and history', kind, key);
}

async function navigationCase(page, baseUrl, kind) {
  const kb = page.keyboard;
  const hint = page.locator('#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word');
  async function verify(text, selection = [text.length, text.length]) {
    await wait(150);
    const state = await page.evaluate(readModel, kind);
    assert.deepEqual([state.dom, state.model, state.submitted, state.focused, state.selection?.sort((a,b) => a-b)],
      [text, text, text, true, selection], kind + ' ' + JSON.stringify(state));
  }
  const preview = kind === 'slate';
  await openEditor(page, baseUrl, kind);
  await kb.insertText('прогр');
  await hint.waitFor({state:'visible', timeout:6000});
  await kb.press('Escape');
  await hint.waitFor({state:'hidden', timeout:2000});
  await verify('прогр');
  await kb.press('Backspace');
  await verify('прог');
  await kb.insertText('р');
  await hint.waitFor({state:'visible', timeout:6000});
  await kb.press('Shift+ArrowLeft');
  await verify('прогр', [4,5]);
  assert.equal(await hint.count(), 0, kind + ' selection must close Ghost');
  await kb.press('End');
  await verify('прогр');
  await hint.waitFor({state:'visible', timeout:6000});
  if (!preview) {
    const word = await privateText(page,hint);
    await kb.press('Tab');
    await verify(word + ' ');
    await kb.press('Backspace');
    await verify('прогр');
  }
  await openEditor(page, baseUrl, kind);
  await kb.insertText('доброго ');
  await hint.waitFor({state:'visible', timeout:6000});
  assert.equal(await privateText(page,hint), 'времени суток');
  await verify('доброго ');
  await kb.press('Control+ArrowRight');
  await verify(preview ? 'доброго ' : 'доброго времени ');
  console.log('[PASS] Escape, selection, prefix undo and Ctrl+Right', kind);
}

async function editorMatrix(baseUrl, {context, serviceWorker, firefoxDir}) {
  const settings = {learningEnabled: false, autoCapitalize: false, popupLayout: 'ghost'};
  for (const kind of ['prosemirror', 'slate', 'react', 'quill']) {
    const run = async profile => {
      const page = await profile.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        for (const key of ['Tab', 'Space']) await editorCase(page, baseUrl, kind, key);
        await navigationCase(page, baseUrl, kind);
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    };
    if (firefoxDir) {
      await require('./firefox').withFirefoxSettings(firefoxDir, settings, run);
    } else {
      await serviceWorker.evaluate(async patch => {
        await performFullReset();
        await chrome.storage.local.set(patch);
      }, settings);
      await require('./consent_fixture').consent(context, serviceWorker);
      try { await run(context); }
      finally { await serviceWorker.evaluate(() => performFullReset()); }
    }
  }
}

module.exports = {editorCase, editorMatrix, readModel};
