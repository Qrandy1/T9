#!/usr/bin/env node
'use strict';

/**
 * One real Firefox smoke/probe for the experimental no-neural package.
 *
 * Installs the actual unpacked package dist/firefox-no-neural into a fresh
 * disposable Firefox profile via WebDriver BiDi and drives the textarea
 * fixture through Playwright. No real corpus or personal profile is used.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const PKG = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'dist', 'firefox-no-neural');
const {launchFirefox} = require(path.join(ROOT, 'tests', 'e2e', 'firefox'));
const {startStaticServer} = require(path.join(ROOT, 'tests', 'e2e', 'run_e2e'));
const {privateText} = require(path.join(ROOT, 'tests', 'e2e', 'private_display'));

async function main() {
  assert.ok(fs.existsSync(PKG), 'missing package: ' + PKG);
  const {server, baseUrl} = await startStaticServer();
  let context = null;
  try {
    context = await launchFirefox(PKG);
    const page = await context.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });

    await page.goto(baseUrl + '/textarea.html');
    await page.waitForTimeout(1000);
    await page.click('#editor');
    await page.waitForTimeout(300);

    // Ghost: ordinary prefix suggestion without neural_lm.bin.gz.
    await page.keyboard.insertText('прив');
    const ghostLocator = page.locator('#ru-t9-extension-host .is-open .is-active .t9-word');
    const ghostWord = await privateText(page, ghostLocator, 8000);
    assert.ok(/^прив/.test(ghostWord), 'ghost suggestion must extend typed prefix, got ' + ghostWord);
    await page.keyboard.press('Tab');
    const afterGhost = await page.locator('#editor').inputValue();
    assert.strictEqual(afterGhost, ghostWord + ' ', 'Tab must accept Ghost suggestion');

    // Autocorrect: ordinary typo without neural_lm.bin.gz.
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText('првиет');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.getElementById('editor').value === 'привет ', null, {timeout: 5000});
    const afterAutocorrect = await page.locator('#editor').inputValue();

    // Next-word Ghost after a space should still come from N-grams.
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText('доброе');
    await page.keyboard.press('Space');
    const nextGhost = await privateText(page, ghostLocator, 8000);
    assert.ok(nextGhost.length > 0, 'next-word Ghost must appear without neural model');

    assert.deepStrictEqual(pageErrors, []);
    assert.deepStrictEqual(consoleErrors, []);

    let browserVersion = '';
    try {
      const browser = context.browser();
      if (browser) browserVersion = await browser.version();
    } catch (_) {}

    const result = {
      status: 'firefox-no-neural-smoke-ok',
      firefoxVersion: browserVersion,
      package: PKG,
      packageHasNeuralFile: fs.existsSync(path.join(PKG, 'data', 'neural_lm.bin.gz')),
      ghostWord,
      afterGhost,
      afterAutocorrect,
      nextWordGhost: nextGhost,
      pageErrors,
      consoleErrors
    };
    console.log(JSON.stringify(result, null, 2));
  } finally {
    if (context) await context.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exitCode = 1;
});
