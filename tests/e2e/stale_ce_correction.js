#!/usr/bin/env node
'use strict';

// EDC-02, based on the independent editor audit at 98f2fd0.
// Real Firefox via the audit's BiDi adapter, but a synthetic typo reply.
// The transport is instrumented only in a disposable copy of the package;
// this checks edit-target identity, not engine accuracy or natural latency.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const { createHash } = require('node:crypto');

const ROOT = path.resolve(__dirname, '../..');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const sourceDir = process.env.T9_FIREFOX_DIST || path.join(ROOT, 'dist/firefox');

function state() {
  const read = id => document.getElementById(id).textContent.replace(/\u00a0/g, ' ');
  const sel = getSelection();
  return {
    p1: read('p1'), p2: read('p2'),
    caretParagraph: sel.focusNode?.parentElement?.closest('p')?.id || sel.focusNode?.id || null,
    offset: sel.focusOffset, collapsed: sel.isCollapsed,
    html: document.getElementById('editor').innerHTML
  };
}

function instrument(dir) {
  const file = path.join(dir, 'content.js');
  const source = fs.readFileSync(file, 'utf8');
  const begin = source.indexOf('function sendBackgroundMessage');
  const end = source.indexOf('function flushClientLatency', begin);
  const match = source.slice(begin, end).match(/callback\(\s*response\s*\|\|\s*null\s*\);?/);
  if (begin < 0 || end < 0 || !match) throw Error('Transport hook anchor not found');
  const pos = begin + match.index;
  const replacement = `
    if (payload.type === 'T9_QUERY') {
      setTimeout(() => callback(response || null), 1500); return;
    }
    if (payload.type === 'T9_AUTOCORRECT' && payload.word === 'првиет') {
      document.documentElement.setAttribute('data-t9-audit-queued', 'true');
      setTimeout(() => {
        callback({ok:true, autocorrect:'привет', autocorrectReason:'typo'});
        document.documentElement.setAttribute('data-t9-audit-delivered', 'true');
      }, 900); return;
    }
    callback(response || null);`;
  fs.writeFileSync(file, source.slice(0, pos) + replacement + source.slice(pos + match[0].length));
  return createHash('sha256').update(source).digest('hex');
}

async function main() {
  const executable = process.env.T9_FIREFOX_ESR_PATH;
  const adapter = process.env.T9_FIREFOX_BIDI_ADAPTER;
  if (!executable || !adapter) throw Error('Set T9_FIREFOX_ESR_PATH and T9_FIREFOX_BIDI_ADAPTER (see EDC_02_FIX.md)');
  const { launchFirefoxBiDi } = require(path.resolve(adapter));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 't9-edc02-'));
  let browser, server;
  try {
    fs.cpSync(sourceDir, temp, { recursive: true });
    const contentSha256 = instrument(temp);
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><meta charset="utf-8"><style>body{padding:30px;font:18px sans-serif}#editor{width:500px;min-height:180px;border:1px solid;white-space:pre-wrap}p{margin:8px}</style><div id="editor" contenteditable="true"><p id="p1">один првие</p><p id="p2">два првиет&nbsp;</p></div>');
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    browser = await launchFirefoxBiDi({ executable, extensionDir: temp, settings: {
      learningEnabled: false, learnOnUndo: false, adaptiveAutocorrect: false,
      autoCapitalize: false, popupLayout: 'ghost'
    } });
    console.log(JSON.stringify({ contentSha256, metadata: browser.metadata }));
    const rows = [];
    for (const move of [false, true]) {
      const page = await browser.context.newPage();
      try {
        await page.goto(`http://127.0.0.1:${server.address().port}/case`);
        await page.click('#p1');
        await page.keyboard.press('End');
        await pause(1500);
        await page.keyboard.type('т');
        await page.keyboard.press('Space');
        await page.waitForFunction(() => document.documentElement.hasAttribute('data-t9-audit-queued'), null, {timeout: 12000});
        const before = await page.evaluate(state);
        assert.equal(before.p1, 'один првиет ');
        assert.equal(before.p2, 'два првиет ');
        assert.equal(before.caretParagraph, 'p1');
        let moved = null;
        if (move) {
          await page.click('#p2');
          await page.keyboard.press('End');
          moved = await page.evaluate(state);
          assert.equal(moved.caretParagraph, 'p2');
          assert.equal(moved.p2, 'два првиет ');
          assert.equal(moved.html, before.html);
        }
        await page.waitForFunction(() => document.documentElement.hasAttribute('data-t9-audit-delivered'), null, {timeout: 12000});
        await pause(200);
        const after = await page.evaluate(state);
        rows.push({move, before, moved, after});
        if (!move) {
          assert.equal(after.p1, 'один привет ', 'positive control must correct original paragraph');
          assert.equal(after.p2, 'два првиет ');
          assert.equal(after.caretParagraph, 'p1');
          assert.equal(after.offset, before.offset);
          assert.equal(after.collapsed, true);
        } else {
          assert.deepEqual(after, moved, 'stale reply must leave both paragraphs, markup and caret unchanged');
        }
        console.log('PASS:', move ? 'moved caret' : 'same-location control');
      } finally { await page.close(); }
    }
    console.log(JSON.stringify(rows, null, 2));
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
