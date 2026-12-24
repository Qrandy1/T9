#!/usr/bin/env node
'use strict';

/**
 * E2E с локальным расширением в Chromium и Firefox через Playwright.
 * Этап 16.6 добавляет регрессии ввода и кэша, а также React и Slate.
 * В Firefox запускается отдельная серия B1/B2.
 *
 * Исходная серия покрывает 3 статичные фикстуры без сети и CDN:
 *   1) textarea
 *   2) contenteditable
 *   3) ProseMirror (локальный бандл esbuild в tests/e2e/dist/)
 *
 * Проверки на каждой фикстуре:
 *   - плашка/подсказка появляется и полностью внутри viewport;
 *   - принятие подсказки (Tab): нет двойной вставки, каретка на месте;
 *   - автозамена по пробелу: нет двойной вставки, каретка на месте;
 *   - отмена автозамены по Backspace возвращает исходное слово;
 *   - Ctrl+Z редактора работает и не сломан расширением;
 *   - нет ошибок в консоли страницы и необработанных pageerror.
 *
 * Запуск:
 *   npm run test:e2e
 *   node tests/e2e/run_e2e.js --headed
 *   node tests/e2e/run_e2e.js --firefox  (B1/B2, Node 22+, playwright install firefox)
 */

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { buildFixtures } = require('./build_fixtures');
const {privateLabels, resolvePrivateParts} = require('./private_display');

const ROOT = path.resolve(__dirname, '..', '..');
const FIXTURES_DIR = path.join(ROOT, 'tests', 'e2e', 'fixtures');
const DIST_FIXTURES_DIR = path.join(ROOT, 'tests', 'e2e', 'dist');
const CHROME_EXT_DIR = path.join(ROOT, 'dist', 'chrome');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8'
};

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const handler = (req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      if (urlPath === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      let filePath = '';
      if (urlPath.startsWith('/dist/')) {
        filePath = path.join(DIST_FIXTURES_DIR, path.basename(urlPath));
      } else {
        filePath = path.join(FIXTURES_DIR, path.basename(urlPath === '/' ? 'textarea.html' : urlPath));
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    };
    const serverV4 = http.createServer(handler);
    let serverV6 = null;
    serverV4.on('error', reject);
    serverV4.listen(0, '127.0.0.1', () => {
      const port = serverV4.address().port;
      const done = () => {
        const wrapper = {
          close() {
            serverV4.close();
            if (serverV6) serverV6.close();
          }
        };
        resolve({ server: wrapper, baseUrl: `http://127.0.0.1:${port}`, port });
      };
      try {
        serverV6 = http.createServer(handler);
        serverV6.on('error', () => {
          serverV6 = null;
          done();
        });
        serverV6.listen({ port, host: '::1', ipv6Only: true }, done);
      } catch (_) {
        serverV6 = null;
        done();
      }
    });
  });
}

async function waitForExtensionReady(serviceWorker) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const ready = await serviceWorker.evaluate(async () => {
      if (typeof ensureReady !== 'function') return false;
      const idx = await ensureReady();
      if (idx && idx.symSpellPromise && !idx.symSpellReady) {
        await idx.symSpellPromise;
      }
      return Boolean(idx && idx.totalWords > 100000);
    }).catch(() => false);
    if (ready) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timed out waiting for MV3 extension service worker dictionaries to initialize');
}

async function setPopupLayout(serviceWorker, layout) {
  await serviceWorker.evaluate(async (nextLayout) => {
    await chrome.storage.local.set({ popupLayout: nextLayout });
  }, layout);
}

async function readEditorState(page, kind) {
  return page.evaluate((editorKind) => {
    const normalize = (s) => String(s || '').replace(/\u00A0/g, ' ');
    if (editorKind === 'textarea' || editorKind === 'react') {
      if (editorKind === 'react' && document.querySelector('output').textContent !== document.querySelector('#editor').value) {
        throw new Error('React state differs from textarea');
      }
      const el = document.getElementById('editor');
      return {
        text: normalize(el.value),
        caretStart: el.selectionStart,
        caretEnd: el.selectionEnd
      };
    }
    if (editorKind === 'prosemirror') {
      const view = window.__pmView;
      const text = normalize(view.state.doc.textContent);
      // Inside a single paragraph doc, ProseMirror pos 1 corresponds to text index 0
      const from = Math.max(0, view.state.selection.from - 1);
      const to = Math.max(0, view.state.selection.to - 1);
      return { text, caretStart: from, caretEnd: to };
    }
    const el = document.getElementById('editor');
    const text = normalize(el.textContent);
    const sel = window.getSelection();
    let caret = -1;
    if (sel && sel.rangeCount > 0 && el.contains(sel.focusNode)) {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.setEnd(sel.focusNode, sel.focusOffset);
      caret = normalize(r.toString()).length;
    }
    return { text, caretStart: caret, caretEnd: caret };
  }, kind);
}

async function clearEditor(page, kind) {
  // The privacy boundary deliberately ignores page-fabricated input events.
  // Clear through the native editor path, like the user.
  await page.locator('#editor').focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(80);
}

async function waitForVisibleT9Ui(page, timeoutMs = 6000, textPredicate = null) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ui = await page.evaluate(() => {
      const host = document.getElementById('ru-t9-extension-host');
      if (!host || !host.shadowRoot) return null;
      const popup = host.shadowRoot.querySelector('.t9-popup');
      const ghost = host.shadowRoot.querySelector('.t9-ghost');
      const parts = node => !node ? [] : node.nodeType === 1 && node.hasAttribute('data-t9-private-slot')
        ? [{slot: node.getAttribute('data-t9-private-slot'), hiddenPrefix: node.classList.contains('t9-prefix')}]
        : node.nodeType === 3 ? [{text: node.nodeValue || ''}] : Array.from(node.childNodes || []).flatMap(parts);
      const inspect = (el, kind) => {
        if (!el) return null;
        const cs = getComputedStyle(el);
        const visible = el.classList.contains('is-visible') || (cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0);
        if (!visible) return null;
        const rect = el.getBoundingClientRect();
        if (!(rect.width > 0 && rect.height > 0)) return null;
        const activeEl = el.querySelector('.t9-item.is-active') || el.querySelector('.t9-item');
        const wordEl = activeEl ? activeEl.querySelector('.t9-word, .t9-autocorrect-word, .t9-replace-word') : null;
        return {
          kind,
          layout: el.dataset ? (el.dataset.layout || '') : '',
          ghostMode: el.getAttribute ? (el.getAttribute('data-ghost-mode') || '') : '',
          text: parts(el.dataset.layout === 'ghost' ? (wordEl || activeEl || el) : el),
          activeText: parts(el.dataset.layout === 'ghost' ? (wordEl || activeEl || el) : (activeEl || el)),
          activeWord: parts(wordEl),
          rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
          vw: window.innerWidth,
          vh: window.innerHeight
        };
      };
      return inspect(popup, popup?.dataset.layout === 'ghost' ? 'ghost' : 'popup') || inspect(ghost, 'ghost');
    });
    if (ui) {
      const labels = await privateLabels(page);
      const fields = ['text', 'activeText', 'activeWord'];
      const resolved = fields.map(key => resolvePrivateParts(ui[key], labels));
      if (resolved.every(value => value !== null)) {
        fields.forEach((key, index) => { ui[key] = resolved[index].trim(); });
        if (!textPredicate || textPredicate(ui)) return ui;
      }
    }
    await page.waitForTimeout(60);
  }
  return null;
}

async function waitForEditorCondition(page, kind, predicate, label, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await readEditorState(page, kind);
    if (predicate(last)) return last;
    await page.waitForTimeout(60);
  }
  throw new Error(`[${kind}] Timeout waiting for ${label}; last state=${JSON.stringify(last)}`);
}

async function resetExtensionUserState(serviceWorker) {
  await serviceWorker.evaluate(async () => {
    if (typeof userDict === 'object' && userDict) {
      for (const k of Object.keys(userDict)) delete userDict[k];
    }
    if (typeof suppressedAutocorrects === 'object' && suppressedAutocorrects) {
      for (const k of Object.keys(suppressedAutocorrects)) delete suppressedAutocorrects[k];
    }
    if (typeof rebuildUserDictCache === 'function') rebuildUserDictCache();
    if (typeof queryCache !== 'undefined' && queryCache && typeof queryCache.clear === 'function') queryCache.clear();
    await chrome.storage.local.set({ userDict: {}, suppressedAutocorrects: {} });
  });
}

async function runFixtureSuite(context, serviceWorker, baseUrl, fixture) {
  await resetExtensionUserState(serviceWorker);
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });

  try {
    await page.setViewportSize({ width: 1024, height: 700 });
    await setPopupLayout(serviceWorker, 'horizontal');
    await page.goto(`${baseUrl}/${fixture.file}`, { waitUntil: 'domcontentloaded' });
    if (fixture.kind === 'prosemirror') {
      await page.waitForFunction(() => Boolean(window.__pmReady && window.__pmView), { timeout: 5000 });
    }
    // Wait for content script mount / settings hydration
    await page.waitForTimeout(300);

    const editorSel = '#editor';
    await page.click(editorSel);
    await clearEditor(page, fixture.kind);

    // 1. Popup appears inside viewport & Tab accepts exact active suggestion without double insertion + collapsed caret at end
    await page.keyboard.type('прогр', { delay: 30 });
    const ui = await waitForVisibleT9Ui(page, 6000, (u) => u.activeText.toLowerCase().includes('прогр'));
    assert(ui, `[${fixture.kind}] Expected T9 suggestion UI to appear for "прогр"`);
    assert(ui.activeWord && ui.activeWord.toLowerCase().startsWith('прогр'), `[${fixture.kind}] Expected exact activeWord in popup, got ${JSON.stringify(ui)}`);
    assert(
      ui.rect.left >= 0 && ui.rect.top >= 0 && ui.rect.right <= ui.vw + 1 && ui.rect.bottom <= ui.vh + 1,
      `[${fixture.kind}] Popup/UI outside viewport: rect=${JSON.stringify(ui.rect)}, viewport=${ui.vw}x${ui.vh}`
    );

    const expectedHorizontalText = `${ui.activeWord} `;
    await page.keyboard.press('Tab');
    const afterTab = await waitForEditorCondition(
      page,
      fixture.kind,
      (st) => st.text === expectedHorizontalText,
      `Tab exact suggestion acceptance ("${expectedHorizontalText}")`
    );
    assert.strictEqual(afterTab.text, expectedHorizontalText, `[${fixture.kind}] Exact Tab text mismatch`);
    assert.strictEqual(afterTab.caretStart, afterTab.caretEnd, `[${fixture.kind}] Caret must be collapsed after Tab`);
    assert.strictEqual(
      afterTab.caretStart,
      afterTab.text.length,
      `[${fixture.kind}] Caret not at end after Tab accept: caret=${afterTab.caretStart}, len=${afterTab.text.length}, text="${afterTab.text}"`
    );
    if (fixture.kind === 'prosemirror') {
      const domText = await page.evaluate(() => (document.getElementById('editor').textContent || '').replace(/\u00A0/g, ' '));
      assert.strictEqual(domText, afterTab.text, '[prosemirror] DOM text diverged from PM model after Tab');
    }

    // 2. Autocorrect on Space: no double insertion + caret at end
    await clearEditor(page, fixture.kind);
    await page.keyboard.type(fixture.typoInput, { delay: 25 });
    await page.keyboard.press('Space');
    const afterAuto = await waitForEditorCondition(
      page,
      fixture.kind,
      (st) => st.text.includes(fixture.typoExpected),
      `Space autocorrect ("${fixture.typoInput}" -> "${fixture.typoExpected}")`
    );
    assert.strictEqual(
      afterAuto.text.trim(),
      fixture.typoExpected,
      `[${fixture.kind}] Unexpected autocorrect text (possible double insert): "${afterAuto.text}"`
    );
    assert(afterAuto.text.endsWith(' '), `[${fixture.kind}] Expected trailing space after autocorrect, got "${afterAuto.text}"`);
    assert.strictEqual(
      afterAuto.caretStart,
      afterAuto.text.length,
      `[${fixture.kind}] Caret not at end after autocorrect: caret=${afterAuto.caretStart}, len=${afterAuto.text.length}`
    );

    // 3. Backspace immediately after autocorrect restores original word
    await page.keyboard.press('Backspace');
    const afterUndo = await waitForEditorCondition(
      page,
      fixture.kind,
      (st) => st.text.trim() === fixture.typoInput,
      `Backspace autocorrect undo back to "${fixture.typoInput}"`
    );
    assert.strictEqual(
      afterUndo.caretStart,
      afterUndo.text.length,
      `[${fixture.kind}] Caret not at end after Backspace undo: caret=${afterUndo.caretStart}, len=${afterUndo.text.length}`
    );

    // 4. Ghost mode renders cleanly with inline/chip mode, accepts exact text on Tab, and supports Ctrl+Z undo
    await setPopupLayout(serviceWorker, 'ghost');
    await clearEditor(page, fixture.kind);
    await page.waitForTimeout(150);
    await page.keyboard.type('прив', { delay: 30 });
    const ghostUi = await waitForVisibleT9Ui(page, 6000, (u) => u.layout === 'ghost' && u.activeWord.toLowerCase().startsWith('прив'));
    assert(ghostUi, `[${fixture.kind}] Expected Ghost UI to appear for "прив"`);
    assert(
      ghostUi.ghostMode === 'inline' || ghostUi.ghostMode === 'chip',
      `[${fixture.kind}] Expected Ghost mode "inline" or "chip", got "${ghostUi.ghostMode}"`
    );
    assert(
      ghostUi.rect.left >= 0 && ghostUi.rect.top >= 0 && ghostUi.rect.right <= ghostUi.vw + 1 && ghostUi.rect.bottom <= ghostUi.vh + 1,
      `[${fixture.kind}] Ghost UI outside viewport: rect=${JSON.stringify(ghostUi.rect)}, viewport=${ghostUi.vw}x${ghostUi.vh}`
    );
    if (fixture.kind === 'prosemirror') {
      await page.waitForTimeout(600);
    }
    const expectedGhostText = `${ghostUi.activeWord} `;
    await page.keyboard.press('Tab');
    const afterGhostTab = await waitForEditorCondition(
      page,
      fixture.kind,
      (st) => st.text === expectedGhostText,
      `Ghost Tab acceptance ("${expectedGhostText}")`
    );
    assert.strictEqual(afterGhostTab.caretStart, afterGhostTab.caretEnd, `[${fixture.kind}] Ghost Tab caret must be collapsed`);
    assert.strictEqual(afterGhostTab.caretStart, afterGhostTab.text.length, `[${fixture.kind}] Ghost Tab caret must be at end`);
    await page.keyboard.press('Control+z');
    const afterGhostUndo = await waitForEditorCondition(
      page,
      fixture.kind,
      (st) => st.text !== expectedGhostText,
      'Ctrl+Z undo after Ghost Tab acceptance'
    );
    assert(
      afterGhostUndo.text.length < expectedGhostText.length,
      `[${fixture.kind}] Ctrl+Z failed after Ghost Tab: before="${expectedGhostText}", after="${afterGhostUndo.text}"`
    );

    // 4b. API health verification: distinguish ok=true vs API error
    const apiCheck = await serviceWorker.evaluate(async () => {
      const idx = await ensureReady();
      const qValid = querySuggestions(idx, 'прив', 5, {});
      const qEmpty = querySuggestions(idx, 'zzzzxqjvbn', 5, {});
      return {
        validOk: Boolean(qValid && qValid.ok === true && Array.isArray(qValid.suggestions) && qValid.suggestions.length > 0),
        emptyOk: Boolean(qEmpty && qEmpty.ok === true && Array.isArray(qEmpty.suggestions) && qEmpty.suggestions.length === 0)
      };
    });
    assert.strictEqual(apiCheck.validOk, true, `[${fixture.kind}] API must return ok=true with non-empty suggestions for "прив"`);
    assert.strictEqual(apiCheck.emptyOk, true, `[${fixture.kind}] API must return ok=true with empty suggestions (not error) for unknown token`);

    // 5. Native / ProseMirror Ctrl+Z undo is not broken by the extension
    await clearEditor(page, fixture.kind);
    await page.keyboard.type('alpha', { delay: 25 });
    await page.waitForTimeout(150);
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    await page.keyboard.type('beta', { delay: 25 });
    const beforeCtrlZ = await waitForEditorCondition(
      page,
      fixture.kind,
      (st) => st.text.includes('beta'),
      'typing "alpha beta" before Ctrl+Z'
    );
    await page.keyboard.press('Control+z');
    const afterCtrlZ = await waitForEditorCondition(
      page,
      fixture.kind,
      (st) => st.text.length < beforeCtrlZ.text.length,
      'Ctrl+Z editor undo'
    );
    assert(
      afterCtrlZ.text.length < beforeCtrlZ.text.length,
      `[${fixture.kind}] Ctrl+Z failed to undo: before="${beforeCtrlZ.text}", after="${afterCtrlZ.text}"`
    );

    // 6. Zero console/page errors
    assert.strictEqual(consoleErrors.length, 0, `[${fixture.kind}] Console errors: ${consoleErrors.join(' | ')}`);
    assert.strictEqual(pageErrors.length, 0, `[${fixture.kind}] Uncaught page errors: ${pageErrors.join(' | ')}`);

    console.log(`[PASS] E2E ${fixture.kind.padEnd(16)} (popup/ghost in viewport, Tab accept, Space autocorrect, Backspace undo, Ctrl+Z, 0 console errors)`);
  } finally {
    await page.close();
  }
}

async function main() {
  const firefox = process.argv.includes('--firefox');
  const headed = process.argv.includes('--headed');
  const profileOnly = process.argv.includes('--profile-only');
  const t0 = performance.now();

  // 1. Ensure fresh dist/chrome and offline ProseMirror fixture bundle
  execFileSync(process.execPath, [path.join(ROOT, 'build.js'), firefox ? 'firefox' : 'chrome'], { stdio: 'pipe' });
  await buildFixtures();

  const { server, baseUrl, port } = await startStaticServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't9-e2e-profile-'));
  let context = null;

  try {
    const fixtures = [
      { kind: 'textarea', file: 'textarea.html', typoInput: 'првиет', typoExpected: 'привет' },
      { kind: 'contenteditable', file: 'contenteditable.html', typoInput: 'спаисбо', typoExpected: 'спасибо' },
      { kind: 'prosemirror', file: 'prosemirror.html', typoInput: 'сегдоня', typoExpected: 'сегодня' }
    ];

    const editorsOnly = process.argv.includes('--editors-only');
    const ghostOnly = process.argv.includes('--ghost-only');
    const {ghostCases} = require('./ghost');
    const {editorMatrix} = require('./editor_models');
    const framesOnly = process.argv.includes('--frames-only');
    if (firefox && framesOnly) {
      await require('./firefox').withFirefoxSettings(path.join(ROOT, 'dist', 'firefox'),
        {learningEnabled:false}, profile => require('./frames').resizedFrameCases(profile, baseUrl));
      return;
    }
    if (firefox && process.argv.includes('--ghost-bench')) {
      await require('../../scripts/benchmark_ghost').runGhostBenchmark(
        require('./firefox').launchFirefox, baseUrl, path.join(ROOT, 'dist', 'firefox'));
      return;
    }
    if (firefox && process.argv.includes('--layout-only')) {
      context = await require('./firefox').launchFirefox(path.join(ROOT, 'dist', 'firefox'));
      await require('./layout').layoutCases(context, baseUrl, readEditorState);
      return;
    }
    if (firefox) {
      if (!editorsOnly) {
        await ghostCases(baseUrl, {firefoxDir: path.join(ROOT, 'dist', 'firefox')});
        if (ghostOnly) return;
      }
      await editorMatrix(baseUrl, {firefoxDir: path.join(ROOT, 'dist', 'firefox')});
      if (editorsOnly) return;
      // Each accepted next word changes the next prediction in this profile.
      for (const command of ['Control+ArrowRight', 'Alt+ArrowRight', 'Alt+2']) {
        context = await require('./firefox').launchFirefox(path.join(ROOT, 'dist', 'firefox'));
        await require('./reliability').runReliability({
          context, baseUrl, fixtures: command.startsWith('Control') ? fixtures : [],
          readEditorState, waitForVisibleT9Ui, commands: [command]
        });
        await context.close();
        context = null;
      }
      return;
    }
    const args = [
      `--disable-extensions-except=${CHROME_EXT_DIR}`,
      `--load-extension=${CHROME_EXT_DIR}`,
      '--no-first-run',
      '--no-default-browser-check'
    ];
    if (!headed) {
      args.unshift('--headless=new');
    }

    // IMPORTANT: Never set channel: 'chrome' (branded Chrome >=137 disables --load-extension).
    // Always use Playwright's bundled Chromium.
    context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      args
    });

    let serviceWorker = context.serviceWorkers()[0];
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent('serviceworker', { timeout: 20000 });
    }
    await waitForExtensionReady(serviceWorker);
    await require('./consent_fixture').consent(context, serviceWorker);
    if (framesOnly) {
      await serviceWorker.evaluate(() => chrome.storage.local.set({learningEnabled:false}));
      await require('./frames').resizedFrameCases(context, baseUrl);
      return;
    }
    if (process.argv.includes('--layout-only')) {
      await require('./layout').layoutCases(context, baseUrl, readEditorState, serviceWorker);
      return;
    }
    if (!profileOnly) {
      if (!editorsOnly) {
        await ghostCases(baseUrl, {context, serviceWorker});
        if (ghostOnly) return;
      }
      await editorMatrix(baseUrl, {context, serviceWorker});
      if (editorsOnly) return;
      await require('./consent_fixture').consent(context, serviceWorker);
      await require('./cache').cacheCases(context, serviceWorker);
      await serviceWorker.evaluate(() => chrome.storage.local.set({learningEnabled: false}));
      try {
        await require('./frames').resizedFrameCases(context, baseUrl);
      } finally {
        await serviceWorker.evaluate(() => performFullReset());
        await require('./consent_fixture').consent(context, serviceWorker);
      }

      await require('./reliability').runReliability({
        context, serviceWorker, baseUrl, fixtures, readEditorState, waitForVisibleT9Ui, setPopupLayout
      });
      for (const fx of fixtures) {
        await runFixtureSuite(context, serviceWorker, baseUrl, fx);
      }
    }
    await require('./profile_privacy').runProfilePrivacyCases({
      context, serviceWorker, baseUrl, port, chromeExtDir: CHROME_EXT_DIR, headed
    });

    const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);
    console.log(
      profileOnly
        ? `\nALL PROFILE/PRIVACY E2E CHECKS PASSED in Chromium (${elapsedSec} s)`
        : `\nALL E2E CHECKS PASSED: ${fixtures.length}/${fixtures.length} fixtures + reliability + C1-C5 profile/privacy in Chromium (${elapsedSec} s)`
    );
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

module.exports = {startStaticServer, readEditorState, waitForVisibleT9Ui};
if (require.main === module) main().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exitCode = 1;
});
