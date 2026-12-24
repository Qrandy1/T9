'use strict';
const assert = require('node:assert/strict');

async function runReliability({context, serviceWorker, baseUrl, fixtures, readEditorState, waitForVisibleT9Ui, setPopupLayout, commands}) {
  if (serviceWorker) await setPopupLayout(serviceWorker, 'ghost');
  const failures = [];
  async function check(name, kind, test) {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    try {
      await page.goto(baseUrl + '/' + kind + '.html');
      await page.waitForTimeout(300);
      await page.click('#editor');
      await page.waitForTimeout(150);
      const ghost = async () => assert(await waitForVisibleT9Ui(page, serviceWorker ? 6000 : 20000, u => u.kind === 'ghost'), 'missing Ghost');
      await test(page, page.keyboard, () => readEditorState(page, kind), ghost);
      assert.deepEqual(errors, []);
      console.log('[PASS]', name, kind);
    } catch (e) {
      console.error(name, kind, e.message);
      failures.push(name + '/' + kind);
    } finally { await page.close(); }
  }
  if (serviceWorker) {
    await serviceWorker.evaluate(() => {
      self.accepted = [];
      self.selectionFixRequests = 0;
      chrome.runtime.onMessage.addListener(message => {
        if (message.type === 'T9_FIX_SELECTION') self.selectionFixRequests++;
        if (message.type === 'T9_RECORD_SELECTION' || message.suggestionsAccepted ||
            message.kind === 'suggestion_accepted') self.accepted.push(message.type);
      });
    });
    for (const {kind} of fixtures) {
      await check('A1', kind, async (page, kb, state, ghost) => {
        await kb.insertText('прогр');
        await ghost();
        await page.evaluate(() => {
          window.addEventListener('keydown', e => {
            if (e.key === 'Tab') window.nativeTab = !e.defaultPrevented;
          });
        });
        await serviceWorker.evaluate(() => {
          setTimeout(() => {
            const until = performance.now() + 400;
            while (performance.now() < until) {}
          }, 0);
        });
        await page.waitForTimeout(60);
        await kb.insertText('есс');
        await kb.press('Tab');
        assert.equal((await state()).text, 'прогресс');
        assert.equal(await page.evaluate(() => window.nativeTab), true);
        assert.deepEqual(await serviceWorker.evaluate(() => self.accepted), []);
      });
    }
    for (const kind of ['contenteditable', 'prosemirror']) {
      for (const hasAtom of kind === 'prosemirror' ? [true, false] : [true]) {
        for (const action of ['case', 'layout', 'fix']) {
          await check('A2 ' + action + (hasAtom ? '' : ' complex-no-atom'), kind, async (page, kb) => {
            await page.evaluate(hasAtom => {
              const html = '<p>првиет друг<br>cat</p><p><strong>two</strong> <a href="/">words</a>' +
                (hasAtom ? '<img src="/favicon.ico">' : '') + '</p>';
              if (window.setDocument) window.setDocument(html);
              else document.execCommand('insertHTML', false, html);
            }, hasAtom);
            await page.waitForTimeout(600);
            await kb.press('Control+a');
            const snapshot = () => page.evaluate(() => ({
              html: document.querySelector('#editor').innerHTML,
              doc: window.__pmView?.state.doc.toJSON()
            }));
            const selection = () => page.evaluate(() => {
              const sel = getSelection();
              return [sel.toString(), sel.anchorOffset, sel.focusOffset, sel.direction,
                window.__pmView?.state.selection.toJSON()];
            });
            const selected = await selection();
            assert.match(selected[0], /првиет друг/);
            const before = await snapshot();
            if (hasAtom) assert.match(before.html, /<br>.*<strong>.*<a .*<img/);
            else { assert.match(before.html, /<br>.*<strong>.*<a /); assert.doesNotMatch(before.html, /<img/); }
            const requestsBefore=await serviceWorker.evaluate(()=>self.selectionFixRequests);
            if (kind === 'prosemirror' && hasAtom) {
              // 18.5-A2 rejects any range intersecting a non-editable branch.
              // PM sets contenteditable=false on its image atom, unlike raw CE.
              // Independently verify the exact protected condition; absence alone
              // is not a pass. The plain-complex control below still clicks case/fix.
              assert.equal(await page.evaluate(() => {
                const sel=getSelection(), range=sel?.rangeCount?sel.getRangeAt(0):null;
                const image=document.querySelector('#editor img[contenteditable="false"]');
                return !!(range&&!range.collapsed&&image&&range.intersectsNode(image));
              }), true);
              assert.equal(await page.locator('.t9-sel-toolbar.is-open').count(),0);
              assert.equal(await page.locator('.t9-sel-toolbar.is-open [data-action]').count(),0);
              if (action === 'layout') await kb.press('Alt+r');
            } else {
              if (action === 'layout') await kb.press('Alt+r');
              else await page.locator('[data-action=' + action + ']').click({timeout: 2000});
            }
            await page.waitForTimeout(300);
            assert.deepEqual(await snapshot(), before);
            assert.deepEqual(await selection(), selected);
            assert.equal(await serviceWorker.evaluate(()=>self.selectionFixRequests),requestsBefore,'unsafe selection must not send text for correction');
            await kb.press('Control+z');
            await page.waitForTimeout(100);
            assert.notDeepEqual(await snapshot(), before);
            await kb.press('Control+Shift+z');
            await page.waitForTimeout(100);
            assert.deepEqual(await snapshot(), before);
          });
        }
      }
    }
    for (const key of ['Tab', 'Space']) {
      await check('A3 ' + key, 'slate', async (page, kb, state, ghost) => {
        const prefix = key === 'Tab' ? 'прогр' : 'првиет';
        await kb.insertText(prefix);
        await ghost();
        // Also exercise the original reproduction with an explicit caret refresh.
        await kb.press('End');
        await ghost();
        const verify = async (expected, depth) => {
          await page.waitForTimeout(300);
          const {dom, model, serialized, undo, redo} = await page.evaluate(() => window.readSlate());
          assert.deepEqual([dom, model, serialized], [expected, expected, expected]);
          assert.equal(undo, depth);
          assert.equal(redo, 0);
        };
        await kb.press(key);
        const text = prefix + (key === 'Space' ? ' ' : '');
        await verify(text, 1);
        await page.focus('#editor');
        await kb.press('Backspace');
        await verify(text.slice(0, -1), 2);
        await kb.press('x');
        await verify(text.slice(0, -1) + 'x', 3);
        await kb.press('Control+z');
        await page.waitForTimeout(100);
        assert.deepEqual(await page.evaluate(() => window.readSlate()), {
          dom: text.slice(0, -1), model: text.slice(0, -1), serialized: text.slice(0, -1), undo: 2, redo: 1
        });
        await kb.press('Control+Shift+z');
        await verify(text.slice(0, -1) + 'x', 3);
      });
    }
    await check('B5+B6 Space and selection', 'textarea', async (page, kb) => {
      const field = page.locator('#editor');
      for (const [phrase, expected] of require('../helpers/context_cases')) {
        await field.fill(phrase);
        await page.waitForTimeout(150);
        await kb.press('Space');
        await page.waitForTimeout(300);
        assert.equal(await field.inputValue(), expected + ' ', 'Space: ' + phrase);

        await field.fill(phrase);
        await kb.press('Control+a');
        await page.locator('[data-action=fix]').click({timeout: 3000});
        await page.waitForTimeout(300);
        assert.equal(await field.inputValue(), expected, 'selection: ' + phrase);
      }
    });
    await require('./races').raceCases(check, serviceWorker);
    await require('./fields').fieldCases(check, serviceWorker, fixtures);
    await serviceWorker.evaluate(() => chrome.storage.local.set({learningEnabled: false}));
  }
  if (serviceWorker) await require('./punctuation').punctuationCases(check, serviceWorker);
  const kinds = fixtures.map(f => f.kind);
  if (serviceWorker) kinds.push('react');
  await require('./history').historyCases(check, kinds, commands);
  if (serviceWorker) await serviceWorker.evaluate(() => chrome.storage.local.set({learningEnabled: true}));
  assert.deepEqual(failures, []);
}
module.exports = {runReliability};
