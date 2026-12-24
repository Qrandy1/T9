'use strict';

// Pass the unpacked historical and candidate Chromium builds, in that order.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

async function run(oldBuild, candidate) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 't9-stage20-'));
  let id;
  async function launch(source, profile, reason, verify) {
    const extension = path.join(temp, profile + '-extension');
    fs.cpSync(source, extension, { recursive: true });
    const manifest = path.join(extension, 'manifest.json');
    const config = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    assert.equal(config.version, '0.9.9');
    if (reason === 'update') {
      config.version = '0.9.10';
      fs.writeFileSync(manifest, JSON.stringify(config));
    }
    // Observe the actual event without adding anything to the persisted profile.
    fs.appendFileSync(path.join(extension, 'background.js'),
      '\nchrome.runtime.onInstalled.addListener(info => chrome.storage.session.set({ stage20: info }));\n');
    const context = await chromium.launchPersistentContext(path.join(temp, profile), {
      executablePath: process.env.CHROMIUM_PATH,
      channel: 'chromium', headless: true,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension]
    });
    try {
      const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 });
      const result = await worker.evaluate(async () => {
        for (let i = 0; i < 200; i++) {
          const { stage20 } = await chrome.storage.session.get('stage20');
          const data = await chrome.storage.local.get(null);
          if (stage20 && data.acceptKey) return { event: stage20, data, id: chrome.runtime.id };
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        throw new Error('No install event or missing migrated settings');
      });
      console.log(context.browser().version(), profile, result.event);
      assert.equal(result.event.reason, reason);
      if (reason === 'update') {
        assert.equal(result.event.previousVersion, '0.9.9');
        assert.equal(result.id, id);
      }
      id = result.id;
      await verify(worker, result.data);
    } finally {
      await context.close();
    }
  }

  const now = Date.now();
  const seed = {
    enabled: false, popupLayout: 'vertical', theme: 'dark', autoYo: false,
    acceptWithTab: false, acceptWithEnter: true, smartRussianCommas: false,
    disabledSites: ['private.example'], storeOriginalWords: false,
    userDict: { synthetic: { word: 'synthetic', count: 3, source: 'manual', addedAt: now } },
    ignoredWords: { skipped: { word: 'skipped', addedAt: now } },
    userBigrams: [['one', 'two', 4, now]], userTrigrams: [['one', 'two', 'three', 3, now]],
    typingStats: { totalCharsSaved: 45 },
    autocorrectLog: [{ id: 'legacy', original: 'wrod', replaced: 'word', timestamp: now }]
  };
  try {
    await launch(candidate, 'clean', 'install', async (worker, data) => {
      assert.deepEqual(data, await worker.evaluate(() => SETTINGS_MOD.mergeSettings({})));
    });
    await launch(oldBuild, 'upgrade', 'install', async worker => {
      await worker.evaluate(async payload => {
        await chrome.storage.local.clear();
        await chrome.storage.local.set(payload);
        const db = await openIndexCacheDB();
        await new Promise((resolve, reject) => {
          const tx = db.transaction('snapshots', 'readwrite');
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
          tx.objectStore('snapshots').put({ cacheKey: 'ngrams:v199-1', stale: true });
        });
        db.close();
      }, seed);
    });
    await launch(candidate, 'upgrade', 'update', async worker => {
      const result = await worker.evaluate(async () => {
        await loadUserData();
        await loadCorpusNgrams();
        const db = await openIndexCacheDB();
        try {
          for (let i = 0; i < 100; i++) {
            const keys = await new Promise((resolve, reject) => {
              const req = db.transaction('snapshots').objectStore('snapshots').getAllKeys();
              req.onsuccess = () => resolve(req.result);
              req.onerror = () => reject(req.error);
            });
            if (keys.includes('ngrams:v200-1')) {
              return { keys, policy: bgStoreOriginalWords, data: await chrome.storage.local.get(null) };
            }
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          throw new Error('Missing current n-gram cache');
        } finally {
          db.close();
        }
      });
      assert(result.keys.includes('ngrams:v199-1'));
      assert.equal(result.policy, false);
      for (const [key, value] of Object.entries({ ...seed, acceptKey: 'enter', yoMode: 'smart',
        punctuationMode: 'off', uiStyleVersion: 2 })) assert.deepEqual(result.data[key], value, key);
    });
    console.log('Stage 20 Chromium migration passed');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

run(...process.argv.slice(2)).catch(err => { console.error(err); process.exitCode = 1; });
