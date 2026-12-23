'use strict';

// Standalone component test for hosts without an extension-enabled browser.
// Run with node tests/e2e/clipboard_component.js /path/to/chromium.
// The regular extension E2E suite runs the same assertions independently.
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {createRuntimeHarness} = require('../helpers/mock_env');
const {clipboardCases} = require('./layout');

async function run() {
  const root = path.resolve(__dirname, '../..');
  const settings = {showSuggestions: false, autoCapitalize: false};
  const {sendBgMessage, sources} = createRuntimeHarness(root, {initialStorage: settings});
  const ready = await sendBgMessage({type: 'T9_STATS', waitSymSpell: true});
  assert.ok(ready.ok);
  const browser = await chromium.launch({executablePath: process.argv[2], headless: true});
  try {
    const context = await browser.newContext();
    const origin = 'http://localhost:3417';
    const errors = [];
    context.on('page', page => page.on('pageerror', err => errors.push(err.message)));
    await context.route('**/*', route => {
      for (const file of ['textarea.html', 'contenteditable.html']) {
        if (route.request().url() === origin + '/' + file) {
          return route.fulfill({path: path.join(__dirname, 'fixtures', file)});
        }
      }
      return route.abort();
    });
    await context.exposeBinding('sendToBackground', (_, message) => sendBgMessage(message));
    const content = ['languages.js', 'settings.js', 'emoji.js', 'content.js']
      .map(file => sources[file]).join(';\n');
    await context.addInitScript({content: `
      window.chrome = window.chrome || {};
      chrome.runtime = {
        sendMessage: (msg, cb) => sendToBackground(msg).then(response => cb?.(response)),
        onMessage: {addListener() {}}
      };
      chrome.storage = {
        local: {get: (defaults, cb) => cb({...defaults, ...${JSON.stringify(settings)}})},
        onChanged: {addListener() {}}
      };
      ${content}
    `});
    await clipboardCases(context, origin, {
      evaluate: async () => (await sendBgMessage({type: 'T9_STATS'})).typingStats.today.speed
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

run().then(() => process.exit(0), err => { console.error(err); process.exit(1); });
