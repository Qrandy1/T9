'use strict';

const assert = require('node:assert/strict');

// Exercise the actual options buttons. No product test flag or direct grant.
async function optionsPage(context, worker) {
  const pattern = /^(chrome|moz)-extension:\/\/[^/]+\/options\.html#disclosure$/;
  let page = context.pages().find(p => pattern.test(p.url()));
  if (!page && worker) {
    page = await context.newPage();
    await page.goto(new URL('options.html#disclosure', worker.url()).href);
  }
  if (!page) {
    for (let n = 0; n < 150 && !page; n++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      page = context.pages().find(p => pattern.test(p.url()));
    }
  }
  assert(page, 'extension-owned disclosure tab');
  await page.waitForSelector('#disclosure-basic:enabled');
  return page;
}

async function choose(page, mode, extra = false) {
  await page.waitForSelector('#disclosure-basic:enabled');
  if (extra) {
    await page.check('#disclosure-context');
    await page.check('#disclosure-incognito');
  }
  await page.click('#disclosure-' + mode);
  await page.waitForFunction(async mode => {
    const api = globalThis.browser || chrome;
    const state = await api.runtime.sendMessage({type:'T9_DISCLOSURE_STATE'});
    return state?.mode === mode && document.querySelector('#disclosure-basic:enabled');
  }, mode);
}

async function consent(context, worker) {
  const page = await optionsPage(context, worker);
  await choose(page, 'personal', true);
  await page.close();
}

module.exports = { optionsPage, choose, consent };
