'use strict';

const assert = require('node:assert/strict');
const {acknowledgedPrivateText} = require('./acknowledged_private_text');
const {readNativeCeGeometry,ceGeometryError,rendererError,withinGeometryTolerance,readRendererGeometry}=require('./ghost_geometry_oracle');

const inline = '#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word';
const frames = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));

async function geometry(page, baseUrl, kind, shadow) {
  const label = kind + (shadow ? ' (open shadow root)' : '');
  await page.goto(baseUrl + '/' + kind + '.html');
  await page.waitForTimeout(300);
  await page.evaluate(shadow => {
    const el = document.getElementById('editor');
    const outer = document.createElement('section');
    outer.style.cssText = 'height:190px;width:620px;overflow:auto;padding:0 12px';
    document.body.append(outer);
    const inner = document.createElement('div');
    inner.style.cssText = 'padding:45px 0 300px;transform-origin:top left';
    (shadow ? outer.attachShadow({mode:'open'}) : outer).append(inner);
    inner.append(el);
    el.style.cssText = 'display:block;box-sizing:border-box;width:30ch;height:96px;min-height:0;' +
      'overflow:auto;font:16px/24px monospace;padding:7px;border:2px solid;white-space:pre-wrap';
    el.focus();
  }, shadow);
  const editor = page.locator('#editor');
  const ghost = page.locator(inline);
  await page.waitForTimeout(400);
  async function show(softWrap = false) {
    await editor.evaluate((el, softWrap) => {
      const text = softWrap ? ('я'.repeat(24) + ' ').repeat(9) + 'про'
        : 'длинная строка с переносом '.repeat(10) + '\nпро';
      if (el.isContentEditable) {
        el.textContent = text;
        getSelection().collapse(el.firstChild, text.length);
      } else {
        el.value = text;
        el.setSelectionRange(text.length, text.length);
      }
      el.scrollTop = el.scrollHeight;
    }, softWrap);
    await page.keyboard.insertText('гр');
    await editor.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await ghost.waitFor({state:'visible', timeout:15000}).catch(async error => {
      console.log(label, await editor.evaluate(el => ({
        text:(el.value ?? el.textContent).slice(-24), scroll:el.scrollTop,
        field:el.getBoundingClientRect().toJSON(), caret:getSelection()?.rangeCount &&
          getSelection().getRangeAt(0).getBoundingClientRect().toJSON(),
        hint:document.getElementById('ru-t9-extension-host')?.shadowRoot.querySelector('.t9-popup')?.outerHTML.slice(0,600)
      })));
      throw error;
    });
    await frames(page);
    assert.match(await acknowledgedPrivateText(page,ghost), /^прогр.+/);
  }
  async function aligned(stage) {
    await frames(page);
    const info = await editor.evaluate(el => {
      const popup = document.getElementById('ru-t9-extension-host').shadowRoot.querySelector('.t9-popup.is-open');
      const word = popup?.querySelector('.is-active .t9-word');
      if (!word) return null;
      const r = el.getBoundingClientRect();
      const w = word.getBoundingClientRect();
      const scale = r.height / 96;
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = '16px monospace';
      // Both fixtures end with a five-letter line flush to the bottom.
      const x = r.left + (9 + ctx.measureText('прогр').width) * scale;
      const y = r.bottom - (9 + 12) * scale;
      return {mode:popup.dataset.ghostMode, dx:w.left - x, dy:(w.top + w.bottom) / 2 - y,
        width:w.width, overflow:el.scrollHeight - el.clientHeight};
    });
    if (process.env.T9_CRO03_DIAGNOSTIC === '1') await require('./cro03_geometry_diagnostic').diagnose(page,editor,label,stage,info);
    if (kind === 'contenteditable') {
      // Canvas can disagree with the actual DOM generic-font glyph metrics.
      // Compare against the real laid-out end of the fixture's last five
      // characters; verify the native caret and bottom-line position as well.
      await acknowledgedPrivateText(page,ghost);
      const native=await editor.evaluate(readNativeCeGeometry);
      const errors=ceGeometryError(native);
      assert.ok(withinGeometryTolerance(errors), label + ' ' + stage + ' native ' + JSON.stringify(errors));
      const rendered=rendererError(native,await readRendererGeometry(page));
      assert.ok(withinGeometryTolerance(rendered), label + ' ' + stage + ' renderer ' + JSON.stringify(rendered));
      console.log('[CRO03-NATIVE]',label,stage,JSON.stringify({errors,rendered}));
      // Keep structural checks that were shared with textarea.
      assert.ok(info && info.mode === 'inline' && info.width > 0 && info.overflow > 100, label + ' ' + stage);
    } else {
      assert.ok(info && info.mode === 'inline' && info.width > 0 && info.overflow > 100 &&
        Math.abs(info.dx) < 3 && Math.abs(info.dy) < 3, label + ' ' + stage + ' ' + JSON.stringify(info));
    }
  }
  await show(true);
  await aligned('soft wrap');
  await show();
  await aligned('hard break');
  await page.locator('section').evaluate(el => { el.scrollTop = 25; });
  await aligned('nested scroll');
  await page.setViewportSize({width:920, height:620});
  await aligned('resize');
  await editor.evaluate(el => {
    el.style.width = '34ch';
    el.scrollTop = el.scrollHeight;
  });
  await aligned('field resize');
  await editor.evaluate(el => {
    el.parentElement.style.zoom = '1.25';
    // Firefox rescales scrollTop independently of scrollHeight on CSS zoom.
    // Keep the last line visible for the alignment check.
    el.scrollTop = el.scrollHeight;
  });
  await aligned('125%');
  await editor.evaluate(el => { el.scrollTop = 0; });
  await frames(page);
  assert.equal(await ghost.count(), 0, label + ' offscreen');
  // Firefox may normalize literal newlines to <br> during a native CE edit.
  const value = () => editor.evaluate(el => el.value ?? el.innerText);
  const before = await value();
  assert.equal(before, 'длинная строка с переносом '.repeat(10) + '\nпрогр');
  await page.keyboard.press('Tab');
  assert.equal(await value(), before);
  await editor.focus();
  // Simulate an acceptance before the queued scroll event or rAF can run.
  for (const key of ['Tab','ArrowRight','Control+ArrowRight','click','opacity']) {
    await show();
    const intercepted = await editor.evaluate((el, k) => {
      const host = document.getElementById('ru-t9-extension-host');
      if (k === 'opacity') host.style.setProperty('opacity', '0', 'important');
      else el.scrollTop = 0;
      try {
        if (k === 'click') {
          host.shadowRoot.querySelector('.is-active .t9-word').click();
          return false;
        }
        return !el.dispatchEvent(new KeyboardEvent('keydown', {key:k === 'opacity' ? 'Tab' : k.split('+').pop(),
          ctrlKey:k.includes('+'), bubbles:true, composed:true, cancelable:true}));
      } finally { host.style.removeProperty('opacity'); }
    }, key);
    assert.equal(intercepted, false, label + ' invisible ' + key);
    assert.equal(await value(), before);
  }
  await show();
  await page.locator('section').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await frames(page);
  assert.equal(await ghost.count(), 0, label + ' clipped by ancestor');
  assert.equal(await value(), before);
  await page.locator('section').evaluate(el => { el.scrollTop = 0; });
  await show();
  assert.equal(await value(), before);
  const word = await acknowledgedPrivateText(page,ghost);
  await page.keyboard.press('Tab');
  assert.equal((await value()).replace(/\u00a0/g, ' '), before.slice(0,-5) + word + ' ');
  assert.ok(await editor.evaluate(el => el.getRootNode().activeElement === el));
  await page.keyboard.press('Backspace');
  assert.equal(await value(), before);
  await editor.evaluate(el => {
    el.style.whiteSpace = 'pre';
    if (!el.isContentEditable) el.wrap = 'off';
    const text = 'длиннаястрока'.repeat(8) + '\nпро';
    if (el.isContentEditable) {
      el.textContent = text;
      getSelection().collapse(el.firstChild, text.length);
    } else {
      el.value = text;
      el.setSelectionRange(text.length, text.length);
    }
    el.scrollLeft = 0;
  });
  await page.keyboard.insertText('гр');
  await ghost.waitFor({state:'visible', timeout:5000});
  const horizontal = await value();
  assert.ok(await editor.evaluate(el => {
    el.scrollLeft = el.scrollWidth;
    return el.scrollLeft > 100;
  }));
  await frames(page);
  assert.equal(await ghost.count(), 0, label + ' horizontal clipping');
  await page.keyboard.press('ArrowRight');
  assert.equal(await value(), horizontal);
  console.log('[PASS] Ghost wrapping, nested scroll, resize, zoom and hidden keys', label);
}

function readPlainEditor() {
  const el = document.getElementById('editor');
  const text = (el.value ?? el.textContent).replace(/\u00a0/g, ' ');
  const focused = document.activeElement === el;
  if (!el.isContentEditable) return [text, el.selectionStart, el.selectionEnd, focused];
  const range = getSelection().getRangeAt(0);
  const offset = (node, pos) => {
    if (!el.contains(node)) return -1;
    const r = document.createRange();
    r.selectNodeContents(el);
    r.setEnd(node, pos);
    return r.toString().length;
  };
  return [text, offset(range.startContainer, range.startOffset), offset(range.endContainer, range.endOffset), focused];
}

async function layoutBurst(page, baseUrl, kind) {
  await page.goto(baseUrl + '/' + kind + '.html');
  await page.waitForTimeout(300);
  await page.click('#editor');
  await page.waitForTimeout(350);
  const kb = page.keyboard;
  for (const suffix of ['', 'с', 'снова ', '', 'с', 'снова ']) {
    await kb.press('Control+a');
    await kb.press('Backspace');
    for (const word of ['мы', 'yt', 'уверены']) {
      await kb.insertText(word);
      await kb.press('Space');
    }
    if (suffix) await kb.insertText(suffix.trim());
    if (suffix.endsWith(' ')) await kb.press('Space');
    const expected = 'мы не уверены ' + suffix;
    await page.waitForFunction(expected => {
      const el = document.getElementById('editor');
      return (el.value ?? el.textContent).replace(/\u00a0/g, ' ') === expected;
    }, expected, {timeout:1500});
    await frames(page);
    assert.deepEqual(await page.evaluate(readPlainEditor), [expected, expected.length, expected.length, true]);
  }
  console.log('[PASS] Six layout bursts with and without a following word', kind);
}

async function ghostCases(baseUrl, {context, serviceWorker, firefoxDir}) {
  const settings = {popupLayout:'ghost', ghostDisplay:'inline', learningEnabled:false, autoCapitalize:false};
  const run = async profile => {
    if (firefoxDir) await require('./frames').resizedFrameCases(profile, baseUrl);
    const page = await profile.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    try {
      for (const kind of ['textarea', 'contenteditable']) await geometry(page, baseUrl, kind, false);
      await geometry(page, baseUrl, 'textarea', true);
      await require('./frames').shadowKeys(page, baseUrl);
      for (const kind of ['textarea', 'contenteditable']) await layoutBurst(page, baseUrl, kind);
      for (const kind of ['textarea', 'contenteditable']) {
        await require('./ghost_typing').typingCases(page, baseUrl, kind, readPlainEditor);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  };
  if (firefoxDir) return require('./firefox').withFirefoxSettings(firefoxDir, settings, run);
  await serviceWorker.evaluate(patch => chrome.storage.local.set(patch), settings);
  try { await run(context); }
  finally { await serviceWorker.evaluate(() => performFullReset()); }
}

module.exports = {ghostCases, geometry, layoutBurst, readPlainEditor};
