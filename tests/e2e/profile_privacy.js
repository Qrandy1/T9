'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const {privateLabels, resolvePrivateParts} = require('./private_display');

async function rmDirSafe(dirPath) {
  for (let i = 0; i < 6; i += 1) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    } catch (_) {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

async function launchChromiumProfile(userDataDir, chromeExtDir, headed) {
  const args = [
    `--disable-extensions-except=${chromeExtDir}`,
    `--load-extension=${chromeExtDir}`,
    '--no-first-run',
    '--no-default-browser-check'
  ];
  if (!headed) {
    args.unshift('--headless=new');
  }
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    acceptDownloads: true,
    args
  });
  let serviceWorker = context.serviceWorkers()[0];
  if (!serviceWorker) {
    serviceWorker = await context.waitForEvent('serviceworker', { timeout: 20000 });
  }
  await waitForSwReady(serviceWorker);
  const extId = new URL(serviceWorker.url()).host;
  return { context, serviceWorker, extId };
}

async function waitForSwReady(serviceWorker) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const ready = await serviceWorker
      .evaluate(async () => {
        if (typeof ensureReady !== 'function') return false;
        const idx = await ensureReady();
        if (idx && idx.symSpellPromise && !idx.symSpellReady) {
          await idx.symSpellPromise;
        }
        return Boolean(idx && idx.totalWords > 100000);
      })
      .catch(() => false);
    if (ready) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Timed out waiting for MV3 extension service worker');
}

async function inspectPopupInContext(pageOrFrame) {
  const ui = await pageOrFrame
    .evaluate(() => {
      const host = document.getElementById('ru-t9-extension-host');
      if (!host || !host.shadowRoot) return null;
      const popup = host.shadowRoot.querySelector('.t9-popup');
      if (!popup) return null;
      const cs = getComputedStyle(popup);
      const visible =
        popup.classList.contains('is-open') &&
        cs.display !== 'none' &&
        cs.visibility !== 'hidden' &&
        parseFloat(cs.opacity || '1') > 0;
      if (!visible) return null;
      const rect = popup.getBoundingClientRect();
      if (!(rect.width > 0 && rect.height > 0)) return null;
      const parts = node => !node ? [] : node.nodeType === 1 && node.hasAttribute('data-t9-private-slot')
        ? [{slot: node.getAttribute('data-t9-private-slot'), hiddenPrefix: node.classList.contains('t9-prefix')}]
        : node.nodeType === 3 ? [{text: node.nodeValue || ''}] : Array.from(node.childNodes || []).flatMap(parts);
      const items = Array.from(popup.querySelectorAll('.t9-item')).map((el) => parts(el.querySelector('.t9-word, .t9-autocorrect-word, .t9-replace-word') || el));
      const activeEl = popup.querySelector('.t9-item.is-active') || popup.querySelector('.t9-item');
      const activeWordEl = activeEl
        ? activeEl.querySelector('.t9-word, .t9-autocorrect-word, .t9-replace-word')
        : null;
      return {
        text: parts(popup),
        activeText: parts(activeWordEl || activeEl),
        items
      };
    })
    .catch(() => null);
  if (!ui) return null;
  const labels = await privateLabels(pageOrFrame);
  const items = ui.items.map(parts => resolvePrivateParts(parts, labels));
  const text = resolvePrivateParts(ui.text, labels);
  const activeText = resolvePrivateParts(ui.activeText, labels);
  if (text === null || activeText === null || items.some(value => value === null)) return null;
  return {text: text.trim(), activeText: activeText.trim(), items: items.map(value => value.trim())};
}

async function waitForPopup(pageOrFrame, timeoutMs = 6000, predicate = null) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ui = await inspectPopupInContext(pageOrFrame);
    if (ui && (!predicate || predicate(ui))) return ui;
    await new Promise((r) => setTimeout(r, 60));
  }
  return null;
}

async function waitForPopupHidden(pageOrFrame, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ui = await inspectPopupInContext(pageOrFrame);
    if (!ui) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

async function waitForCondition(fn, timeoutMs = 5000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  let lastVal;
  while (Date.now() < deadline) {
    lastVal = await fn();
    if (lastVal) return lastVal;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`Timed out waiting for ${label} (last=${JSON.stringify(lastVal)})`);
}

async function getStorage(serviceWorker, keys = null) {
  return serviceWorker.evaluate((k) => chrome.storage.local.get(k), keys);
}

async function getStatsFromOptions(page) {
  return page.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ type: 'T9_STATS' }, resolve)));
}

async function getIdbSnapshotCount(serviceWorker) {
  return serviceWorker.evaluate(
    () =>
      new Promise((resolve) => {
        if (typeof indexedDB === 'undefined') {
          resolve(0);
          return;
        }
        const req = indexedDB.open('t9-index-cache', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('snapshots')) {
            db.createObjectStore('snapshots');
          }
        };
        req.onerror = () => resolve(-1);
        req.onsuccess = () => {
          const db = req.result;
          try {
            const tx = db.transaction('snapshots', 'readonly');
            const countReq = tx.objectStore('snapshots').count();
            countReq.onsuccess = () => {
              const n = countReq.result;
              db.close();
              resolve(n);
            };
            countReq.onerror = () => {
              db.close();
              resolve(-1);
            };
          } catch (_) {
            db.close();
            resolve(0);
          }
        };
      })
  );
}

async function clearTextarea(page, selector = '#editor') {
  await page.locator(selector).focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(80);
}

async function testC1FullResetAndRestart({ baseUrl, chromeExtDir, headed }) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 't9-e2e-c1-'));
  let session = null;
  try {
    session = await launchChromiumProfile(profileDir, chromeExtDir, headed);
    await require('./consent_fixture').consent(session.context, session.serviceWorker);
    await session.serviceWorker.evaluate(() =>
      chrome.storage.local.set({
        popupLayout: 'horizontal',
        learningEnabled: true,
        adaptiveAutocorrect: true
      })
    );

    // 1. Create real user data: accept "sandwich" (boost + timestamp), dismiss "bana" via Escape, add custom word
    const page = await session.context.newPage();
    await page.goto(`${baseUrl}/textarea.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    await page.click('#editor');
    await page.keyboard.type('sandwi', { delay: 25 });
    const uiSand = await waitForPopup(page, 6000, (u) => u.activeText.toLowerCase().includes('sandwich'));
    assert.ok(uiSand, 'C1: expected popup with sandwich');
    await page.keyboard.press('Tab');
    await waitForCondition(
      () => page.evaluate(() => document.getElementById('editor').value.toLowerCase().includes('sandwich')),
      4000,
      'C1 sandwich accepted'
    );

    await clearTextarea(page);
    await page.keyboard.type('bana', { delay: 25 });
    const uiBana = await waitForPopup(page, 6000, (u) => u.items.some((w) => w.toLowerCase().includes('banana')));
    assert.ok(uiBana, 'C1: expected popup with banana');
    await page.keyboard.press('Escape');
    await page.close();

    // Open options page, add a user word, wait for debounced storage writes to settle
    const optPage = await session.context.newPage();
    await optPage.goto(`chrome-extension://${session.extId}/options.html`, { waitUntil: 'domcontentloaded' });
    await optPage.waitForTimeout(400);
    await optPage.click('[data-tab="dictionaries"]');
    await optPage.fill('#input-add-word', 'тестослово');
    await optPage.press('#input-add-word', 'Enter');
    await waitForCondition(async () => {
      const st = await getStorage(session.serviceWorker, [
        'userDict',
        'userBoosts',
        'userBoostTimestamps',
        'suggestionDismissals'
      ]);
      return (
        st.userDict &&
        st.userDict['тестослово'] &&
        st.userBoosts &&
        st.userBoosts.sandwich > 0 &&
        st.userBoostTimestamps &&
        st.userBoostTimestamps.sandwich > 0 &&
        st.suggestionDismissals &&
        Object.keys(st.suggestionDismissals).length > 0
      );
    }, 6000, 'C1 pre-reset personal data flushed to storage.local');

    // 2. Trigger full reset via options UI (two-step click)
    await optPage.click('[data-tab="data"]');
    await optPage.click('#btn-reset-all');
    await optPage.waitForTimeout(100);
    await optPage.click('#btn-reset-all');
    await waitForCondition(
      () =>
        optPage.evaluate(() => {
          const fb = document.getElementById('reset-feedback');
          return fb && !fb.classList.contains('is-error') && /сброс|удалены/i.test(fb.textContent || '');
        }),
      8000,
      'C1 full reset success feedback'
    );

    const afterReset = await getStorage(session.serviceWorker, [
      'userDict',
      'ignoredWords',
      'suppressedAutocorrects',
      'userBoosts',
      'userBoostTimestamps',
      'suggestionDismissals',
      'userBigrams',
      'userTrigrams',
      'autocorrectLog'
    ]);
    assert.deepEqual(afterReset.userDict, {}, 'C1: userDict must be empty immediately after reset');
    assert.deepEqual(afterReset.userBoosts, {}, 'C1: userBoosts must be empty immediately after reset');
    assert.deepEqual(afterReset.userBoostTimestamps, {}, 'C1: userBoostTimestamps must be empty immediately after reset');
    assert.deepEqual(afterReset.suggestionDismissals, {}, 'C1: suggestionDismissals must be empty immediately after reset');
    assert.deepEqual(afterReset.userBigrams, [], 'C1: userBigrams must be empty immediately after reset');
    assert.deepEqual(afterReset.userTrigrams, [], 'C1: userTrigrams must be empty immediately after reset');
    assert.deepEqual(afterReset.autocorrectLog, [], 'C1: autocorrectLog must be empty immediately after reset');

    const idbCountAfterReset = await getIdbSnapshotCount(session.serviceWorker);
    assert.equal(idbCountAfterReset, 0, 'C1: IDB snapshots must be cleared by full reset');

    const statsAfterReset = await getStatsFromOptions(optPage);
    assert.equal(statsAfterReset.dismissalCount, 0, 'C1: dismissalCount must be 0');
    assert.equal(statsAfterReset.boostCount, 0, 'C1: boostCount must be 0');
    assert.equal(statsAfterReset.userDictCount, 0, 'C1: userDictCount must be 0');

    // 3. Close Chromium and REOPEN the SAME profile -> zero resurrected keys
    await optPage.close();
    await new Promise((r) => setTimeout(r, 250));
    await session.context.close();
    session = null;
    await new Promise((r) => setTimeout(r, 300));

    session = await launchChromiumProfile(profileDir, chromeExtDir, headed);
    const optPage2 = await session.context.newPage();
    await optPage2.goto(`chrome-extension://${session.extId}/options.html`, { waitUntil: 'domcontentloaded' });
    await optPage2.waitForTimeout(400);

    const afterRestart = await getStorage(session.serviceWorker, [
      'userDict',
      'userBoosts',
      'userBoostTimestamps',
      'suggestionDismissals',
      'userBigrams',
      'userTrigrams'
    ]);
    assert.deepEqual(afterRestart.userDict, {}, 'C1 restart: userDict must not resurrect');
    assert.deepEqual(afterRestart.userBoosts, {}, 'C1 restart: userBoosts must not resurrect');
    assert.deepEqual(afterRestart.userBoostTimestamps, {}, 'C1 restart: userBoostTimestamps must not resurrect');
    assert.deepEqual(afterRestart.suggestionDismissals, {}, 'C1 restart: suggestionDismissals must not resurrect');

    const statsAfterRestart = await getStatsFromOptions(optPage2);
    assert.equal(statsAfterRestart.dismissalCount, 0, 'C1 restart: dismissalCount must remain 0');
    assert.equal(statsAfterRestart.boostCount, 0, 'C1 restart: boostCount must remain 0');
    assert.equal(statsAfterRestart.userDictCount, 0, 'C1 restart: userDictCount must remain 0');

    // 4. Separate check: settings-only reset preserves userDict while resetting settings
    await session.serviceWorker.evaluate(() =>
      chrome.storage.local.set({
        ignoreWordsWithDigits: false,
        userDict: { сохранить: { word: 'сохранить', count: 3, addedAt: Date.now(), source: 'manual' } }
      })
    );
    await optPage2.reload({ waitUntil: 'domcontentloaded' });
    await optPage2.waitForTimeout(300);
    await optPage2.click('[data-tab="data"]');
    await optPage2.click('#btn-reset-settings');
    await waitForCondition(async () => {
      const st = await getStorage(session.serviceWorker, ['ignoreWordsWithDigits', 'userDict']);
      return st.ignoreWordsWithDigits === true && Boolean(st.userDict && st.userDict['сохранить']);
    }, 5000, 'C1 settings-only reset');

    console.log('[PASS] C1 full reset + browser restart + settings-only reset');
  } finally {
    if (session && session.context) await session.context.close().catch(() => {});
    await rmDirSafe(profileDir);
  }
}

async function testC2BackupTwoCleanProfilesAndRestart({ baseUrl, chromeExtDir, headed }) {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 't9-e2e-c2a-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 't9-e2e-c2b-'));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 't9-e2e-c2tmp-'));
  let sessA = null;
  let sessB = null;
  try {
    // --- Profile A: allow digits, add myword42, accept sandwich (creates boost + timestamp), export v2 JSON ---
    sessA = await launchChromiumProfile(dirA, chromeExtDir, headed);
    await require('./consent_fixture').consent(sessA.context, sessA.serviceWorker);
    await sessA.serviceWorker.evaluate(() => chrome.storage.local.set({ popupLayout: 'horizontal' }));

    const optA = await sessA.context.newPage();
    await optA.goto(`chrome-extension://${sessA.extId}/options.html`, { waitUntil: 'domcontentloaded' });
    await optA.waitForTimeout(350);
    // Enable expert mode to access #opt-ignore-digits and uncheck it
    await optA.click('#btn-ui-mode');
    await optA.waitForTimeout(100);
    await optA.evaluate(() => {
      const el = document.getElementById('opt-ignore-digits');
      if (el.checked) el.click();
    });
    await waitForCondition(
      async () => (await getStorage(sessA.serviceWorker, ['ignoreWordsWithDigits'])).ignoreWordsWithDigits === false,
      4000,
      'C2 Profile A ignoreWordsWithDigits=false'
    );

    await optA.click('[data-tab="dictionaries"]');
    await optA.fill('#input-add-word', 'myword42');
    await optA.press('#input-add-word', 'Enter');
    await waitForCondition(
      async () => Boolean((await getStorage(sessA.serviceWorker, ['userDict'])).userDict?.myword42),
      4000,
      'C2 Profile A myword42 added'
    );

    const pageA = await sessA.context.newPage();
    await pageA.goto(`${baseUrl}/textarea.html`, { waitUntil: 'domcontentloaded' });
    await pageA.waitForTimeout(300);
    await pageA.click('#editor');
    await pageA.keyboard.type('sandwi', { delay: 25 });
    const uiSand = await waitForPopup(pageA, 6000, (u) => u.activeText.toLowerCase().includes('sandwich'));
    assert.ok(uiSand, 'C2 Profile A: expected popup with sandwich');
    await pageA.keyboard.press('Tab');
    await pageA.close();

    let boostTsA = 0;
    await waitForCondition(async () => {
      const st = await getStorage(sessA.serviceWorker, ['userBoostTimestamps']);
      boostTsA = st.userBoostTimestamps && st.userBoostTimestamps.sandwich ? st.userBoostTimestamps.sandwich : 0;
      return boostTsA > 0;
    }, 6000, 'C2 Profile A userBoostTimestamps.sandwich flushed');

    // Export JSON download
    await optA.click('[data-tab="data"]');
    const dlPromise = optA.waitForEvent('download', { timeout: 10000 });
    await optA.click('#btn-export-json');
    await optA.waitForFunction(() => document.getElementById('backup-feedback').textContent.includes('Нажмите ещё раз'));
    await optA.click('#btn-export-json');
    const download = await dlPromise;
    const exportPath = path.join(tmpDir, 'profile-a-backup.json');
    await download.saveAs(exportPath);
    const exported = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
    assert.equal(exported.schemaVersion, 2, 'C2: export must use schemaVersion 2');
    assert.equal(exported.data.settings.ignoreWordsWithDigits, false, 'C2: export settings must have ignoreWordsWithDigits=false');
    assert.ok(exported.data.userDict.myword42, 'C2: export must include myword42');
    assert.equal(exported.data.userBoostTimestamps.sandwich, boostTsA, 'C2: export must preserve boost timestamp');

    await sessA.context.close();
    sessA = null;

    // --- Profile B (brand new clean profile, default ignoreWordsWithDigits=true): import & verify + restart ---
    sessB = await launchChromiumProfile(dirB, chromeExtDir, headed);
    const optB = await sessB.context.newPage();
    await optB.goto(`chrome-extension://${sessB.extId}/options.html`, { waitUntil: 'domcontentloaded' });
    await optB.waitForTimeout(350);
    await optB.click('[data-tab="data"]');
    await optB.setInputFiles('#input-import-json', exportPath);
    await waitForCondition(
      () =>
        optB.evaluate(() => {
          const fb = document.getElementById('backup-feedback');
          return fb && !fb.classList.contains('is-error') && (fb.textContent || '').includes('Импорт успешен');
        }),
      8000,
      'C2 Profile B import success'
    );

    const stB = await getStorage(sessB.serviceWorker, ['ignoreWordsWithDigits', 'userDict', 'userBoostTimestamps']);
    assert.equal(stB.ignoreWordsWithDigits, false, 'C2 Profile B: ignoreWordsWithDigits must be restored');
    assert.ok(stB.userDict && stB.userDict.myword42, 'C2 Profile B: myword42 must survive import using effective settings');
    assert.equal(stB.userBoostTimestamps.sandwich, boostTsA, 'C2 Profile B: boost timestamp must match Profile A');

    // Close and reopen Profile B -> confirm everything persisted across restart
    await optB.close();
    await new Promise((r) => setTimeout(r, 250));
    await sessB.context.close();
    sessB = null;
    await new Promise((r) => setTimeout(r, 300));

    sessB = await launchChromiumProfile(dirB, chromeExtDir, headed);
    const stBAfterRestart = await getStorage(sessB.serviceWorker, [
      'ignoreWordsWithDigits',
      'userDict',
      'userBoostTimestamps'
    ]);
    assert.equal(stBAfterRestart.ignoreWordsWithDigits, false, 'C2 Profile B restart: ignoreWordsWithDigits=false');
    assert.ok(stBAfterRestart.userDict && stBAfterRestart.userDict.myword42, 'C2 Profile B restart: myword42 persisted');
    assert.equal(stBAfterRestart.userBoostTimestamps.sandwich, boostTsA, 'C2 Profile B restart: boostTs persisted');

    // Import and restart cannot authorize Profile B. Check its closed
    // state, then exercise the live-suggestion contract after a real choice.
    const receipt = await getStorage(sessB.serviceWorker, ['privacyDisclosureCommit']);
    assert(!receipt.privacyDisclosureCommit);
    await require('./consent_fixture').consent(sessB.context, sessB.serviceWorker);
    // Verify live suggestion for imported myword42 after restart
    const pageB = await sessB.context.newPage();
    await pageB.goto(`${baseUrl}/textarea.html`, { waitUntil: 'domcontentloaded' });
    await pageB.waitForTimeout(300);
    await pageB.click('#editor');
    await pageB.keyboard.type('mywor', { delay: 25 });
    const uiMyWord = await waitForPopup(pageB, 6000, (u) => u.items.some((w) => w.toLowerCase() === 'myword42'));
    assert.ok(uiMyWord, 'C2 Profile B restart: expected myword42 in live suggestions');
    await pageB.close();

    // --- Selective import with dropped entry confirmation before writing ---
    const optB2 = await sessB.context.newPage();
    await optB2.goto(`chrome-extension://${sessB.extId}/options.html`, { waitUntil: 'domcontentloaded' });
    await optB2.waitForTimeout(300);
    await optB2.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'T9_FULL_RESET' }, r)));
    await optB2.reload({ waitUntil: 'domcontentloaded' });
    await optB2.waitForTimeout(300);

    const selectivePath = path.join(tmpDir, 'selective-dropped.json');
    fs.writeFileSync(
      selectivePath,
      JSON.stringify({
        format: 'ru-en-t9-backup',
        schemaVersion: 2,
        data: {
          userDict: {
            myword42: { word: 'myword42', count: 3, addedAt: Date.now(), source: 'manual' },
            квант: { word: 'квант', count: 2, addedAt: Date.now(), source: 'manual' }
          }
        }
      }),
      'utf8'
    );

    await optB2.click('[data-tab="data"]');
    await optB2.setInputFiles('#input-import-json', selectivePath);
    await waitForCondition(
      () => optB2.evaluate(() => document.getElementById('import-confirm-box').hidden === false),
      5000,
      'C2 dropped confirmation box visible'
    );
    const droppedText = await optB2.locator('#import-dropped-list').textContent();
    assert.match(droppedText, /myword42/, 'C2: dropped preview must name myword42');
    assert.match(droppedText, /цифр/i, 'C2: dropped preview must explain digits restriction');

    // Storage must NOT be written before confirmation
    const beforeConfirm = await getStorage(sessB.serviceWorker, ['userDict']);
    assert.deepEqual(beforeConfirm.userDict, {}, 'C2: userDict must stay empty before confirm');

    // Cancel keeps storage untouched
    await optB2.click('#btn-import-cancel');
    await waitForCondition(
      () => optB2.evaluate(() => document.getElementById('import-confirm-box').hidden === true),
      3000,
      'C2 cancel hides confirm box'
    );
    const afterCancel = await getStorage(sessB.serviceWorker, ['userDict']);
    assert.deepEqual(afterCancel.userDict, {}, 'C2: userDict must stay empty after cancel');

    // Re-upload and confirm -> imports valid word only
    await optB2.setInputFiles('#input-import-json', selectivePath);
    await waitForCondition(
      () => optB2.evaluate(() => document.getElementById('import-confirm-box').hidden === false),
      5000,
      'C2 dropped confirmation box visible again'
    );
    await optB2.click('#btn-import-confirm');
    await waitForCondition(
      () =>
        optB2.evaluate(() => {
          const fb = document.getElementById('backup-feedback');
          return fb && !fb.classList.contains('is-error') && (fb.textContent || '').includes('Импорт успешен');
        }),
      6000,
      'C2 confirmed selective import success'
    );
    const afterConfirm = await getStorage(sessB.serviceWorker, ['userDict']);
    assert.ok(afterConfirm.userDict && afterConfirm.userDict['квант'], 'C2: valid word imported after confirm');
    assert.equal(afterConfirm.userDict.myword42, undefined, 'C2: myword42 excluded as explained');

    console.log('[PASS] C2 export/import across two clean profiles + restart + selective dropped confirm');
  } finally {
    if (sessA && sessA.context) await sessA.context.close().catch(() => {});
    if (sessB && sessB.context) await sessB.context.close().catch(() => {});
    await rmDirSafe(dirA);
    await rmDirSafe(dirB);
    await rmDirSafe(tmpDir);
  }
}

async function testC3LearningOffAndRealIncognito({ baseUrl, chromeExtDir, headed }) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 't9-e2e-c3-'));
  let session = null;
  try {
    session = await launchChromiumProfile(profileDir, chromeExtDir, headed);

    await require('./consent_fixture').consent(session.context, session.serviceWorker);
    // --- C3a: learningEnabled=false + Escape records aggregate dismissal only (no personal pair) ---
    await session.serviceWorker.evaluate(() =>
      chrome.storage.local.set({
        popupLayout: 'horizontal',
        learningEnabled: false,
        learnOnUndo: false,
        adaptiveAutocorrect: false
      })
    );
    const pageA = await session.context.newPage();
    await pageA.goto(`${baseUrl}/textarea.html`, { waitUntil: 'domcontentloaded' });
    await pageA.waitForTimeout(300);
    await pageA.click('#editor');
    await pageA.keyboard.type('прогр', { delay: 25 });
    const uiA = await waitForPopup(pageA, 6000, (u) => u.activeText.toLowerCase().includes('прогр'));
    assert.ok(uiA, 'C3a: expected popup for прогр');
    await pageA.keyboard.press('Escape');
    await pageA.close();

    const stC3a = await waitForCondition(async () => {
      const st = await getStorage(session.serviceWorker, ['suggestionDismissals', 'usageMetrics']);
      return st.usageMetrics && st.usageMetrics.suggestions && st.usageMetrics.suggestions.dismissed >= 1 ? st : null;
    }, 5000, 'C3a aggregate usageMetrics.suggestions.dismissed persisted');
    assert.deepEqual(
      stC3a.suggestionDismissals || {},
      {},
      'C3a: learningEnabled=false must NOT write personal suggestionDismissals on Escape'
    );
    assert.ok(
      stC3a.usageMetrics && stC3a.usageMetrics.suggestions && stC3a.usageMetrics.suggestions.dismissed >= 1,
      'C3a: aggregate usageMetrics.suggestions.dismissed must still increment on Escape'
    );

    // --- C3b: Enable "Allow in incognito", reopen profile, test REAL Chromium Incognito window ---
    const extPage = await session.context.newPage();
    await extPage.goto(`chrome://extensions/?id=${session.extId}`, { waitUntil: 'domcontentloaded' });
    await extPage.waitForTimeout(500);
    const toggled = await extPage.evaluate(() => {
      function findDeep(root, sel) {
        const direct = root.querySelector(sel);
        if (direct) return direct;
        for (const el of root.querySelectorAll('*')) {
          if (el.shadowRoot) {
            const hit = findDeep(el.shadowRoot, sel);
            if (hit) return hit;
          }
        }
        return null;
      }
      const toggle = findDeep(document, '#allow-incognito');
      if (!toggle) return false;
      const inner = toggle.shadowRoot && toggle.shadowRoot.querySelector('cr-toggle');
      (inner || toggle).click();
      return Boolean(inner ? inner.checked : true);
    });
    assert.equal(toggled, true, 'C3b: failed to toggle Allow in incognito on chrome://extensions');
    await extPage.waitForTimeout(400);
    await session.context.close();
    session = null;
    await new Promise((r) => setTimeout(r, 300));

    session = await launchChromiumProfile(profileDir, chromeExtDir, headed);
    const allowedIncog = await session.serviceWorker.evaluate(() => chrome.extension.isAllowedIncognitoAccess());
    assert.equal(allowedIncog, true, 'C3b: extension must have real incognito access enabled');

    // Reset profile cleanly and observe real incognito sender messages in SW
    await session.serviceWorker.evaluate(async () => {
      await performFullReset();
      await chrome.storage.local.set({
        popupLayout: 'horizontal',
        learningEnabled: true,
        learnOnUndo: true,
        adaptiveAutocorrect: true,
        showAutocorrectToast: true
      });
      self.__c3IncogMessages = [];
      chrome.runtime.onMessage.addListener((msg, sender) => {
        if (sender && sender.tab && sender.tab.incognito === true) {
          self.__c3IncogMessages.push({ type: msg.type, tabId: sender.tab.id, incognito: true });
        }
      });
    });

    const cro02 = process.env.T9_CRO02_DIAGNOSTIC === '1';
    if (cro02) await require('./cro02_incognito_diagnostic').installBackgroundTrace(session.serviceWorker);

    const targetUrl = `${baseUrl}/textarea.html`;
    const incogWin = await session.serviceWorker.evaluate(
      (u) => chrome.windows.create({ incognito: true, url: u }),
      targetUrl
    );
    assert.equal(incogWin.incognito, true, 'C3b: created window must be real incognito');
    assert.equal(incogWin.tabs && incogWin.tabs[0] && incogWin.tabs[0].incognito, true, 'C3b: tab must be real incognito');

    // Attach to the real incognito page via browser CDP
    const bcdp = await session.context.browser().newBrowserCDPSession();
    const incogTarget = await waitForCondition(async () => {
      const { targetInfos } = await bcdp.send('Target.getTargets');
      return targetInfos.find((t) => t.type === 'page' && t.url === targetUrl) || null;
    }, 8000, 'C3b real incognito target');

    const { sessionId } = await bcdp.send('Target.attachToTarget', {
      targetId: incogTarget.targetId,
      flatten: false
    });
    let cdpReqSeq = 1;
    const sendToSession = (targetSessionId, method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = cdpReqSeq++;
        const onMsg = (ev) => {
          if (ev.sessionId !== targetSessionId) return;
          const parsed = JSON.parse(ev.message);
          if (parsed.id === id) {
            bcdp.off('Target.receivedMessageFromTarget', onMsg);
            if (parsed.error) reject(new Error(parsed.error.message));
            else resolve(parsed.result);
          }
        };
        bcdp.on('Target.receivedMessageFromTarget', onMsg);
        bcdp.send('Target.sendMessageToTarget', { sessionId: targetSessionId, message: JSON.stringify({ id, method, params }) }).catch(reject);
      });
    const sendIncog = (method, params = {}) => sendToSession(sessionId, method, params);
    const evalIncog = async (expression) => {
      const res = await sendIncog('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (res && res.exceptionDetails) {
        throw new Error(`Incognito eval error: ${res.exceptionDetails.text}`);
      }
      return res && res.result ? res.result.value : undefined;
    };
    const pressIncogKey = async (key, code, keyCode, text) => {
      const down = { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode };
      if (text !== undefined) down.text = text;
      await sendIncog('Input.dispatchKeyEvent', down);
      await sendIncog('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode });
    };
    const readRendererLabels = async () => {
      const expectedURL = 'chrome-extension://' + session.extId + '/privacy-display.html';
      const {frameTree} = await sendIncog('Page.getFrameTree');
      const parentFrameId = frameTree.frame.id;
      // The response must come from the exact extension view, not a document
      // navigated after discovery. Return labels only to this trusted inspector.
      const expr = `(() => location.href !== ${JSON.stringify(expectedURL)} ? null :
        ({...Object.fromEntries(Array.from(document.querySelectorAll('.t9-private-text[data-t9-private-slot]')).map(el=>[el.getAttribute('data-t9-private-slot'),el.textContent || ''])),__announcement:document.getElementById('t9-private-announcement')?.textContent || ''}))()`;
      const local = (frameTree.childFrames || []).map(x => x.frame)
        .filter(frame => frame.url === expectedURL);
      // A same-process direct child may be accessible via Page.getFrameTree.
      if (local.length === 1) {
        try {
          const {executionContextId} = await sendIncog('Page.createIsolatedWorld', {frameId: local[0].id, worldName: 'T9 test inspector'});
          const res = await sendIncog('Runtime.evaluate', {expression: expr, contextId: executionContextId, returnByValue: true});
          if (!res.exceptionDetails && res.result.value) return res.result.value;
        } catch (_) { /* A cross-process frame requires its own target session. */ }
      }
      // Chromium 161 on Windows omits this OOPIF from Page.getFrameTree.
      // Resolve the direct child from the target list, proving its parent and
      // incognito context; never attach to an arbitrary extension target.
      const {targetInfos} = await bcdp.send('Target.getTargets');
      const target = require('./incognito_renderer_target').selectOwnedRendererTarget(targetInfos, {
        expectedURL, parentFrameId, browserContextId: incogTarget.browserContextId
      });
      if (!target) return {};
      const attach = await bcdp.send('Target.attachToTarget', {targetId: target.targetId, flatten: false});
      try {
        const res = await sendToSession(attach.sessionId, 'Runtime.evaluate', {expression: expr, returnByValue: true});
        if (res.exceptionDetails) throw Error('renderer OOPIF evaluation failed');
        return res.result.value || {};
      } finally { await bcdp.send('Target.detachFromTarget', {sessionId: attach.sessionId}).catch(()=>{}); }
    };
    const getIncogPopup = async () => {
      const ui = await evalIncog(`(() => {
        const host = document.getElementById('ru-t9-extension-host');
        if (!host || !host.shadowRoot) return null;
        const p = host.shadowRoot.querySelector('.t9-popup');
        if (!p || !p.classList.contains('is-open')) return null;
        const parts = node => !node ? [] : node.nodeType === 1 && node.hasAttribute('data-t9-private-slot')
          ? [{slot:node.getAttribute('data-t9-private-slot'),hiddenPrefix:node.classList.contains('t9-prefix')}] : node.nodeType === 3
          ? [{text:node.nodeValue || ''}] : Array.from(node.childNodes || []).flatMap(parts);
        return {items:Array.from(p.querySelectorAll('.t9-item')).map(el=>parts(el.querySelector('.t9-word, .t9-autocorrect-word, .t9-replace-word') || el)),text:parts(p)};
      })()`);
      if (!ui) return null;
      const labels = await readRendererLabels().catch(()=>({}));
      const items = ui.items.map(parts=>resolvePrivateParts(parts, labels));
      const text = resolvePrivateParts(ui.text, labels);
      return text === null || items.some(v=>v === null) ? null : {items:items.map(v=>v.trim()),text:text.trim()};
    };
    const clickIncog = async selector => {
      const point = await evalIncog(`(() => {
        const btn = document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector(${JSON.stringify(selector)});
        if (!btn || btn.hidden) return null;
        const r = btn.getBoundingClientRect();
        return r.width && r.height ? {x:r.x+r.width/2,y:r.y+r.height/2} : null;
      })()`);
      if (!point) return false;
      await sendIncog('Input.dispatchMouseEvent', {type:'mousePressed',button:'left',clickCount:1,...point});
      await sendIncog('Input.dispatchMouseEvent', {type:'mouseReleased',button:'left',clickCount:1,...point});
      return true;
    };
    const clearIncogEditor = async () => {
      await evalIncog(`document.getElementById('editor').focus()`);
      await sendIncog('Input.dispatchKeyEvent', {type:'keyDown', key:'a', code:'KeyA', modifiers:2, windowsVirtualKeyCode:65});
      await sendIncog('Input.dispatchKeyEvent', {type:'keyUp', key:'a', code:'KeyA', modifiers:2, windowsVirtualKeyCode:65});
      await pressIncogKey('Backspace', 'Backspace', 8);
    };

    await new Promise((r) => setTimeout(r, 600));
    await clearIncogEditor();

    await sendIncog('Input.insertText', {text:'zzprivatepending '});
    await new Promise(resolve=>setTimeout(resolve,500));
    assert.equal(await evalIncog("document.getElementById('editor').value"),'zzprivatepending ');
    const beforeChoice=await session.serviceWorker.evaluate(()=>self.__c3IncogMessages);
    assert(beforeChoice.some(m=>m.type==='T9_DISCLOSURE_STATE'));
    assert(beforeChoice.every(m=>m.type==='T9_DISCLOSURE_STATE'));
    await clearIncogEditor();
    await require('./consent_fixture').consent(session.context, session.serviceWorker);
    await sendIncog('Page.bringToFront');
    await new Promise(resolve=>setTimeout(resolve,500));
    await clearIncogEditor();
    console.log('[PASS] C3b private typing before choice sent no editor messages');

    // 1) Type "прогр" in real incognito tab -> popup shows, click ignore (×) on first suggestion
    await sendIncog('Input.insertText', { text: 'прогр' });
    const cro02Observe = phase => cro02
      ? require('./cro02_incognito_diagnostic').observeIncognito({
        worker: session.serviceWorker, bcdp, incogTarget, sendIncog, sendToSession,
        evalIncog, readRendererLabels, extId: session.extId, phase
      })
      : Promise.resolve();
    const incogUi1 = await waitForCondition(
      async () => {
        const ui = await getIncogPopup();
        return ui && ui.items.length > 0 && ui.items[0].toLowerCase().startsWith('прогр') ? ui : null;
      },
      6000,
      'C3b incognito popup for прогр'
    ).catch(async error => {
      await cro02Observe('current-inspector-timeout');
      throw error;
    });
    if (cro02) await cro02Observe('current-inspector-pass');
    const ignoredWordInIncog = incogUi1.items[0].toLowerCase();

    const clickedIgnore = await clickIncog('.t9-item-ignore');
    assert.equal(clickedIgnore, true, 'C3b: ignore button must exist in incognito popup');
    await waitForCondition(
      async () => {
        const msgs = await session.serviceWorker.evaluate(() => self.__c3IncogMessages);
        return msgs.some((m) => m.type === 'T9_IGNORED_ADD' && m.incognito === true);
      },
      4000,
      'C3b SW received T9_IGNORED_ADD from real incognito tab'
    );

    // Re-typing "прогр" in the SAME incognito tab must NOT offer ignoredWordInIncog
    await clearIncogEditor();
    await sendIncog('Input.insertText', { text: 'прогр' });
    const incogUi2 = await waitForCondition(
      async () => {
        const ui = await getIncogPopup();
        return ui && ui.items.length > 0 ? ui : null;
      },
      6000,
      'C3b incognito popup after temporary ignore'
    );
    assert.ok(
      !incogUi2.items.some((w) => w.toLowerCase() === ignoredWordInIncog),
      `C3b: temporarily ignored "${ignoredWordInIncog}" should be hidden inside same incognito tab (got ${JSON.stringify(incogUi2.items)})`
    );

    // 2) Escape and Tab acceptance in incognito must not write dismissals, boosts or metrics
    await pressIncogKey('Escape', 'Escape', 27);
    await clearIncogEditor();
    await sendIncog('Input.insertText', { text: 'прогр' });
    await waitForCondition(() => getIncogPopup(), 5000, 'C3b incognito popup before Tab');
    await pressIncogKey('Tab', 'Tab', 9);
    await waitForCondition(
      async () => (await evalIncog(`document.getElementById('editor').value`)).trim().length > 5,
      4000,
      'C3b Tab accepted in incognito'
    );

    // 3) Autocorrect "првиет " + toast "Не исправлять" in real incognito -> temporary RAM-only suppression
    await clearIncogEditor();
    await sendIncog('Input.insertText', { text: 'првиет' });
    await pressIncogKey(' ', 'Space', 32, ' ');
    await waitForCondition(
      async () => (await evalIncog(`document.getElementById('editor').value`)).includes('привет'),
      5000,
      'C3b autocorrect in incognito'
    );
    const clickedNever = await waitForCondition(() => clickIncog('.t9-toast-never'), 4000, 'C3b click Не исправлять in incognito toast');
    assert.equal(clickedNever, true);
    await waitForCondition(
      async () => (await evalIncog(`document.getElementById('editor').value`)).includes('првиет'),
      4000,
      'C3b reverted to првиет after Не исправлять'
    );

    // Re-typing "првиет " in the SAME incognito tab must stay "првиет " (suppressed in RAM for this tab)
    await clearIncogEditor();
    await sendIncog('Input.insertText', { text: 'првиет' });
    await pressIncogKey(' ', 'Space', 32, ' ');
    await new Promise((r) => setTimeout(r, 700));
    const reTypedIncog = await evalIncog(`document.getElementById('editor').value`);
    assert.equal(reTypedIncog, 'првиет ', 'C3b: temporary suppression must work inside same incognito tab');

    // Wait past all debounce timers, then assert ZERO writes to normal chrome.storage.local
    await new Promise((r) => setTimeout(r, 1400));
    const normalStorage = await getStorage(session.serviceWorker, [
      'ignoredWords',
      'suppressedAutocorrects',
      'userDict',
      'userBoosts',
      'userBoostTimestamps',
      'userBigrams',
      'userTrigrams',
      'suggestionDismissals',
      'autocorrectLog',
      'typingStats',
      'usageMetrics'
    ]);
    assert.deepEqual(normalStorage.ignoredWords, {}, 'C3b: incognito ignore must NOT leak to storage.local.ignoredWords');
    assert.deepEqual(
      normalStorage.suppressedAutocorrects,
      {},
      'C3b: incognito suppress must NOT leak to storage.local.suppressedAutocorrects'
    );
    assert.deepEqual(normalStorage.userDict, {}, 'C3b: incognito must NOT write userDict');
    assert.deepEqual(normalStorage.userBoosts, {}, 'C3b: incognito must NOT write userBoosts');
    assert.deepEqual(normalStorage.userBoostTimestamps, {}, 'C3b: incognito must NOT write userBoostTimestamps');
    assert.deepEqual(normalStorage.userBigrams, [], 'C3b: incognito must NOT write userBigrams');
    assert.deepEqual(normalStorage.suggestionDismissals, {}, 'C3b: incognito must NOT write suggestionDismissals');
    assert.deepEqual(normalStorage.autocorrectLog, [], 'C3b: incognito must NOT write autocorrectLog');
    assert.equal(normalStorage.typingStats.totalCorrections, 0, 'C3b: incognito must NOT increment typingStats');
    assert.equal(normalStorage.typingStats.totalSuggestionsAccepted, 0, 'C3b: incognito must NOT increment typingStats accepted');
    assert.equal(normalStorage.usageMetrics.suggestions.shown, 0, 'C3b: incognito must NOT increment usageMetrics.shown');
    assert.equal(normalStorage.usageMetrics.suggestions.dismissed, 0, 'C3b: incognito must NOT increment usageMetrics.dismissed');

    // 4) Normal tab MUST NOT be affected by incognito temporary ignore / suppression (nor queryCache)
    const normalPage = await session.context.newPage();
    await normalPage.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    await normalPage.waitForTimeout(300);
    await normalPage.click('#editor');
    await normalPage.keyboard.type('прогр', { delay: 25 });
    const normalUi = await waitForPopup(normalPage, 6000, (u) =>
      u.items.some((w) => w.toLowerCase() === ignoredWordInIncog)
    );
    assert.ok(
      normalUi,
      `C3b: normal tab must STILL suggest "${ignoredWordInIncog}" (no leak from incognito or queryCache)`
    );
    await clearTextarea(normalPage);
    await normalPage.keyboard.type('првиет', { delay: 25 });
    await normalPage.keyboard.press('Space');
    await waitForCondition(
      () => normalPage.evaluate(() => document.getElementById('editor').value.includes('привет')),
      5000,
      'C3b normal tab still autocorrects првиет -> привет'
    );
    await normalPage.close();

    // 5) Closing incognito window cleans up RAM-only tab scopes in SW
    await session.serviceWorker.evaluate((winId) => chrome.windows.remove(winId), incogWin.id);
    await waitForCondition(
      () =>
        session.serviceWorker.evaluate(
          () => incognitoIgnoredByScope.size === 0 && incognitoSuppressedPairsByScope.size === 0
        ),
      5000,
      'C3b incognito scope cleaned up on window close'
    );

    console.log('[PASS] C3 learning-off Escape boundary + REAL Chromium Incognito window (0 storage/cache leaks)');
  } finally {
    if (session && session.context) await session.context.close().catch(() => {});
    await rmDirSafe(profileDir);
  }
}

async function testC4CrossHostIframeFieldMutationAndSpa({ context, serviceWorker, baseUrl, port }) {
  const parentUrl = `http://127.0.0.1:${port}/cross_host_iframe.html?child=${encodeURIComponent(
    `http://localhost:${port}/textarea.html`
  )}`;
  const assertFramePolicy = async (page, frame, selector, shouldWork, label) => {
    await frame.click(selector);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(100);
    await page.keyboard.type('прогр', { delay: 20 });
    if (shouldWork) {
      const ui = await waitForPopup(frame, 5000, (u) => u.activeText.toLowerCase().includes('прогр'));
      assert.ok(ui, `C4 [${label}]: expected popup to appear`);
      await page.keyboard.press('Escape');
    } else {
      await page.waitForTimeout(450);
      const ui = await inspectPopupInContext(frame);
      assert.equal(ui, null, `C4 [${label}]: popup MUST be blocked`);
      await page.keyboard.press('Tab');
    }
  };

  try {
    await serviceWorker.evaluate(async () => {
      await performFullReset();
      await chrome.storage.local.set({ popupLayout: 'horizontal', learningEnabled: true });
    });

    await require('./consent_fixture').consent(context, serviceWorker);
    // 1) Blacklist ['127.0.0.1'] -> parent blocked, cross-host localhost iframe blocked, srcdoc blocked, 0 boosts
    await serviceWorker.evaluate(() =>
      chrome.storage.local.set({ siteFilterMode: 'blacklist', disabledSites: ['127.0.0.1'], allowedSites: [] })
    );
    const page1 = await context.newPage();
    await page1.goto(parentUrl, { waitUntil: 'load' });
    await page1.waitForTimeout(450);
    const childFrame1 = page1.frameLocator('#child-frame');
    await childFrame1.locator('#editor').waitFor({ state: 'visible', timeout: 5000 });
    const rawChild1 = page1.frames().find((f) => f.url().startsWith(`http://localhost:${port}/`));
    const rawSame1 = page1.frames().find((f) => f !== page1.mainFrame() && f.url().startsWith(`http://127.0.0.1:${port}/`));
    assert.ok(rawChild1, 'C4: expected cross-host localhost iframe');
    assert.ok(rawSame1, 'C4: expected same-host nested iframe');

    await assertFramePolicy(page1, page1.mainFrame(), '#editor', false, 'blacklist 127.0.0.1 -> parent');
    await assertFramePolicy(page1, rawChild1, '#editor', false, 'blacklist 127.0.0.1 -> cross-host localhost iframe');
    await assertFramePolicy(page1, rawSame1, '#editor', false, 'blacklist 127.0.0.1 -> same-host iframe');
    await page1.waitForTimeout(500);
    const boostsAfterBlocked = (await getStorage(serviceWorker, ['userBoosts'])).userBoosts || {};
    assert.deepEqual(boostsAfterBlocked, {}, 'C4: blocked cross-host iframe must write 0 boosts on Tab');
    await page1.close();

    // 2) Blacklist ['localhost'] -> parent 127.0.0.1 works, localhost iframe blocked
    await serviceWorker.evaluate(() =>
      chrome.storage.local.set({ siteFilterMode: 'blacklist', disabledSites: ['localhost'], allowedSites: [] })
    );
    const page2 = await context.newPage();
    await page2.goto(parentUrl, { waitUntil: 'load' });
    await page2.waitForTimeout(450);
    const rawChild2 = page2.frames().find((f) => f.url().startsWith(`http://localhost:${port}/`));
    await assertFramePolicy(page2, page2.mainFrame(), '#editor', true, 'blacklist localhost -> parent 127.0.0.1');
    await assertFramePolicy(page2, rawChild2, '#editor', false, 'blacklist localhost -> localhost iframe');
    await page2.close();

    // 3) Whitelist ['127.0.0.1'] -> parent & srcdoc work, localhost iframe blocked
    await serviceWorker.evaluate(() =>
      chrome.storage.local.set({ siteFilterMode: 'whitelist', disabledSites: [], allowedSites: ['127.0.0.1'] })
    );
    const page3 = await context.newPage();
    await page3.goto(parentUrl, { waitUntil: 'load' });
    await page3.waitForTimeout(450);
    const rawChild3 = page3.frames().find((f) => f.url().startsWith(`http://localhost:${port}/`));
    const rawSame3 = page3.frames().find((f) => f !== page3.mainFrame() && f.url().startsWith(`http://127.0.0.1:${port}/`));
    await assertFramePolicy(page3, page3.mainFrame(), '#editor', true, 'whitelist 127.0.0.1 -> parent');
    await assertFramePolicy(page3, rawSame3, '#editor', true, 'whitelist 127.0.0.1 -> same-host iframe allowed');
    await assertFramePolicy(page3, rawChild3, '#editor', false, 'whitelist 127.0.0.1 -> localhost iframe blocked');
    await page3.close();

    // 4) Whitelist ['localhost'] -> both parent & localhost iframe blocked (top not whitelisted)
    await serviceWorker.evaluate(() =>
      chrome.storage.local.set({ siteFilterMode: 'whitelist', disabledSites: [], allowedSites: ['localhost'] })
    );
    const page4 = await context.newPage();
    await page4.goto(parentUrl, { waitUntil: 'load' });
    await page4.waitForTimeout(450);
    const rawChild4 = page4.frames().find((f) => f.url().startsWith(`http://localhost:${port}/`));
    await assertFramePolicy(page4, page4.mainFrame(), '#editor', false, 'whitelist localhost -> parent blocked');
    await assertFramePolicy(page4, rawChild4, '#editor', false, 'whitelist localhost -> iframe blocked by top');
    await page4.close();

    // 5) Whitelist ['127.0.0.1', 'localhost'] -> both allowed
    await serviceWorker.evaluate(() =>
      chrome.storage.local.set({
        siteFilterMode: 'whitelist',
        disabledSites: [],
        allowedSites: ['127.0.0.1', 'localhost']
      })
    );
    const page5 = await context.newPage();
    await page5.goto(parentUrl, { waitUntil: 'load' });
    await page5.waitForTimeout(450);
    const rawChild5 = page5.frames().find((f) => f.url().startsWith(`http://localhost:${port}/`));
    await assertFramePolicy(page5, page5.mainFrame(), '#editor', true, 'whitelist both -> parent');
    await assertFramePolicy(page5, rawChild5, '#editor', true, 'whitelist both -> localhost iframe');
    await page5.close();

    // 6) Dynamic field-type change (text -> password, autocomplete -> one-time-code) & 7) SPA pushState
    await serviceWorker.evaluate(() =>
      chrome.storage.local.set({ siteFilterMode: 'blacklist', disabledSites: [], allowedSites: [] })
    );
    const page6 = await context.newPage();
    await page6.goto(`${baseUrl}/cross_host_iframe.html`, { waitUntil: 'domcontentloaded' });
    await page6.waitForTimeout(350);

    // 6a. text -> password
    await page6.click('#dyn-input');
    await page6.keyboard.type('прогр', { delay: 25 });
    const uiDyn1 = await waitForPopup(page6, 5000, (u) => u.activeText.toLowerCase().includes('прогр'));
    assert.ok(uiDyn1, 'C4 dyn: expected popup on text input');
    await page6.evaluate(() => {
      document.getElementById('dyn-input').type = 'password';
    });
    assert.equal(await waitForPopupHidden(page6, 2000), true, 'C4 dyn: popup must hide immediately on type=password');
    await page6.keyboard.press('Tab');
    assert.equal(await page6.locator('#dyn-input').inputValue(), 'прогр', 'C4 dyn: Tab must not accept after type=password');

    // 6b. autocomplete -> one-time-code
    await page6.evaluate(() => {
      const el = document.getElementById('dyn-input');
      el.type = 'text';
      el.value = '';
      el.focus();
    });
    await page6.waitForTimeout(100);
    await page6.keyboard.type('прогр', { delay: 25 });
    const uiDyn2 = await waitForPopup(page6, 5000, (u) => u.activeText.toLowerCase().includes('прогр'));
    assert.ok(uiDyn2, 'C4 dyn: expected popup before autocomplete=one-time-code');
    await page6.evaluate(() => {
      document.getElementById('dyn-input').setAttribute('autocomplete', 'one-time-code');
    });
    assert.equal(
      await waitForPopupHidden(page6, 2000),
      true,
      'C4 dyn: popup must hide immediately on autocomplete=one-time-code'
    );
    await page6.keyboard.press('Tab');
    assert.equal(
      await page6.locator('#dyn-input').inputValue(),
      'прогр',
      'C4 dyn: Tab must not accept after autocomplete=one-time-code'
    );

    // 7. SPA navigation (history.pushState) hides stale popup and blocks stale Tab accept
    await page6.click('#editor');
    await clearTextarea(page6, '#editor');
    await page6.keyboard.type('прогр', { delay: 25 });
    const uiSpa = await waitForPopup(page6, 5000, (u) => u.activeText.toLowerCase().includes('прогр'));
    assert.ok(uiSpa, 'C4 SPA: expected popup before pushState');
    await page6.evaluate(() => {
      history.pushState({ step: 2 }, '', '/spa-next');
    });
    assert.equal(await waitForPopupHidden(page6, 2000), true, 'C4 SPA: popup must hide immediately on pushState');
    await page6.keyboard.press('Tab');
    assert.equal(await page6.locator('#editor').inputValue(), 'прогр', 'C4 SPA: Tab must not accept stale suggestion');
    await page6.close();

    console.log('[PASS] C4 cross-host iframe (127.0.0.1 + localhost + nested), dynamic field mutation & SPA pushState');
  } finally {
    await serviceWorker.evaluate(() =>
      chrome.storage.local.set({ siteFilterMode: 'blacklist', disabledSites: [], allowedSites: [] })
    );
  }
}

async function testC5AutocorrectBackspaceRollback({ context, serviceWorker, baseUrl }) {
  await serviceWorker.evaluate(async () => {
    await performFullReset();
    await chrome.storage.local.set({
      popupLayout: 'horizontal',
      learningEnabled: true,
      learnOnUndo: false,
      adaptiveAutocorrect: true,
      autocorrectTypos: true,
      backspaceUndoEnabled: true
    });
  });

  await require('./consent_fixture').consent(context, serviceWorker);
  const page = await context.newPage();
  try {
    await page.goto(`${baseUrl}/textarea.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    await page.click('#editor');

    // 1) Fresh profile: "я првиет " -> "я привет " -> Backspace -> 0 userBigrams, undoCount=1
    await page.keyboard.type('я првиет', { delay: 25 });
    await page.keyboard.press('Space');
    await waitForCondition(
      () => page.evaluate(() => document.getElementById('editor').value === 'я привет '),
      5000,
      'C5 fresh autocorrect я првиет -> я привет'
    );
    await page.keyboard.press('Backspace');
    await waitForCondition(
      () => page.evaluate(() => document.getElementById('editor').value.trim() === 'я првиет'),
      4000,
      'C5 Backspace undo back to я првиет'
    );
    await page.waitForTimeout(2000);

    const stFresh = await getStorage(serviceWorker, ['userBigrams', 'userDict', 'suppressedAutocorrects']);
    const hasYaPrivet = (stFresh.userBigrams || []).some((b) => b[0] === 'я' && b[1] === 'привет');
    assert.equal(hasYaPrivet, false, `C5: userBigrams must NOT keep я/привет after undo (got ${JSON.stringify(stFresh.userBigrams)})`);
    assert.equal(stFresh.userDict && stFresh.userDict['првиет'], undefined, 'C5: learnOnUndo=false must not add првиет to userDict');
    assert.equal(
      stFresh.suppressedAutocorrects &&
        stFresh.suppressedAutocorrects['првиет\tпривет'] &&
        stFresh.suppressedAutocorrects['првиет\tпривет'].undoCount,
      1,
      'C5: adaptive undoCount must be 1'
    );

    // 2) Pre-existing user bigram ("я привет ") must be preserved at count=1 after later autocorrect+Backspace undo
    await clearTextarea(page);
    await page.keyboard.type('я привет', { delay: 25 });
    await page.keyboard.press('Space');
    await waitForCondition(async () => {
      const st = await getStorage(serviceWorker, ['userBigrams']);
      return (st.userBigrams || []).some((b) => b[0] === 'я' && b[1] === 'привет' && b[2] === 1);
    }, 5000, 'C5 pre-existing я/привет count=1 persisted');

    await clearTextarea(page);
    await page.keyboard.type('я првиет', { delay: 25 });
    await page.keyboard.press('Space');
    await waitForCondition(
      () => page.evaluate(() => document.getElementById('editor').value === 'я привет '),
      5000,
      'C5 second autocorrect я првиет -> я привет'
    );
    await page.keyboard.press('Backspace');
    await waitForCondition(
      () => page.evaluate(() => document.getElementById('editor').value.trim() === 'я првиет'),
      4000,
      'C5 second Backspace undo back to я првиет'
    );
    await page.waitForTimeout(2000);

    const stPre = await getStorage(serviceWorker, ['userBigrams', 'suppressedAutocorrects']);
    const pair = (stPre.userBigrams || []).find((b) => b[0] === 'я' && b[1] === 'привет');
    assert.ok(pair && pair[2] === 1, `C5: pre-existing я/привет must stay at count=1 (got ${JSON.stringify(pair)})`);
    assert.equal(
      stPre.suppressedAutocorrects['првиет\tпривет'].undoCount,
      2,
      'C5: adaptive undoCount must reach 2'
    );

    console.log('[PASS] C5 autocorrect + Backspace exact rollback (fresh 1->0 & pre-existing 2->1 preserved)');
  } finally {
    await page.close();
    await serviceWorker.evaluate(() => performFullReset());
  }
}

async function runProfilePrivacyCases({ context, serviceWorker, baseUrl, port, chromeExtDir, headed }) {
  await testC4CrossHostIframeFieldMutationAndSpa({ context, serviceWorker, baseUrl, port });
  await testC5AutocorrectBackspaceRollback({ context, serviceWorker, baseUrl });
  await testC1FullResetAndRestart({ baseUrl, chromeExtDir, headed });
  await testC2BackupTwoCleanProfilesAndRestart({ baseUrl, chromeExtDir, headed });
  await testC3LearningOffAndRealIncognito({ baseUrl, chromeExtDir, headed });
}

module.exports = { runProfilePrivacyCases };
