#!/usr/bin/env node
'use strict';

// EDC-07: real ProseMirror fixture, actual extension, trusted keyboard events.
// Supports the independent audit's Firefox BiDi adapter (no test hooks into T9).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const {createHash} = require('node:crypto');

const ROOT = path.resolve(__dirname, '../..');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function snapshot() {
  const view = window.__pmView;
  const {doc, selection} = view.state;
  const norm = s => s.replace(/\u00a0/g, ' ');
  const json = doc.toJSON();
  const serialize = node => node.text ?? (node.content || []).map(serialize).join('');
  const sel = getSelection();
  const range = document.createRange();
  range.selectNodeContents(view.dom);
  range.setEnd(sel.focusNode, sel.focusOffset);
  return {
    dom: norm(Array.from(view.dom.children).map(x => x.textContent).join('\n')),
    model: norm(doc.textBetween(0, doc.content.size, '\n')),
    serialized: norm(json.content.map(serialize).join('\n')),
    json, selection: [selection.from - 1, selection.to - 1],
    domCaret: norm(range.toString()).length,
    boundary: [sel.focusNode.nodeType, sel.focusNode.nodeName, sel.focusOffset],
    collapsed: sel.isCollapsed, focused: document.activeElement === view.dom
  };
}

async function observe(page, expected, rich) {
  let actual;
  for (let n = 0; n < 20; n++) {
    await pause(80);
    actual = await page.evaluate(snapshot);
    if (actual.model === expected && actual.dom === expected && actual.serialized === expected &&
        actual.selection.every(p => p === expected.length) && actual.domCaret === expected.length) break;
  }
  assert.equal(actual.dom, expected, 'DOM text');
  assert.equal(actual.model, expected, 'ProseMirror model');
  assert.equal(actual.serialized, expected, 'serialized document');
  assert.deepEqual(actual.selection, [expected.length, expected.length], 'model caret');
  assert.equal(actual.domCaret, expected.length, 'DOM caret');
  assert.equal(actual.collapsed, true);
  assert.equal(actual.focused, true);
  assert.equal(actual.json.content.length, 1, 'paragraph structure');
  if (rich) {
    assert.deepEqual(actual.json.content[0].content[0],
      {type:'text', marks:[{type:'strong'}], text:'alpha'}, 'adjacent mark preserved');
    assert.equal(actual.json.content[0].content.length, 2, 'no unexpected mark or split');
  }
  return actual;
}

async function main() {
  const executable = process.env.T9_FIREFOX_ESR_PATH;
  const adapter = process.env.T9_FIREFOX_BIDI_ADAPTER;
  if (!executable || !adapter) throw Error('Set T9_FIREFOX_ESR_PATH and T9_FIREFOX_BIDI_ADAPTER; see docs/EDC_07_FIX.md');
  const {launchFirefoxBiDi} = require(path.resolve(adapter));
  const dist = process.env.T9_FIREFOX_DIST || path.join(ROOT, 'dist/firefox');
  const files = {
    '/prosemirror.html': [path.join(__dirname, 'fixtures/prosemirror.html'), 'text/html; charset=utf-8'],
    '/dist/prosemirror.bundle.js': [path.join(__dirname, 'dist/prosemirror.bundle.js'), 'text/javascript']
  };
  const server = http.createServer((req, res) => {
    const file = files[req.url];
    if (!file) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, {'Content-Type':file[1], 'Cache-Control':'no-store'});
    res.end(fs.readFileSync(file[0]));
  });
  let browser;
  const copied = fs.mkdtempSync(path.join(os.tmpdir(), 't9-edc07-'));
  const outcomes = [];
  try {
    fs.cpSync(dist, copied, {recursive:true});
    const sha256 = createHash('sha256').update(fs.readFileSync(path.join(copied,'content.js'))).digest('hex');
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    browser = await launchFirefoxBiDi({executable, extensionDir:copied, settings:{
      learningEnabled:false, learnOnUndo:false, adaptiveAutocorrect:false,
      autoCapitalize:false, popupLayout:'ghost'
    }});
    console.log(JSON.stringify({metadata:browser.metadata, sha256}));
    const base = `http://127.0.0.1:${server.address().port}/prosemirror.html`;
    for (const kind of ['bare','rich','history','rich-history']) {
      const page = await browser.context.newPage();
      const rich = kind.startsWith('rich');
      const history = kind.endsWith('history');
      const prefix = rich ? 'alpha beta omega ' : '';
      let before, corrected, restored, undone, redone;
      try {
        await page.goto(base);
        await page.waitForFunction(() => window.__pmReady);
        await page.bringToFront();
        await page.click('#editor');
        await page.evaluate(() => window.__pmView.focus());
        await pause(1500);
        const kb = page.keyboard;
        if (rich) {
          await page.evaluate(() => window.setDocument('<p><strong>alpha</strong> beta omega</p>'));
          await kb.press('End');
          await kb.press('Space');
        }
        await kb.insertText('првиет');
        before = await observe(page, prefix+'првиет', rich);
        await page.waitForFunction(() => Boolean(document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open[data-ghost-mode="chip"]')),
          null, {timeout:12000});
        await kb.press('Space');
        corrected = await observe(page, prefix+'привет ', rich);
        if (history) await pause(1150);
        await kb.press('Backspace');
        restored = await observe(page, prefix+'првиет ', rich);
        if (history) {
          await pause(1150);
          await kb.press('Control+z');
          undone = await observe(page, prefix+'привет ', rich);
          await kb.press('Control+Shift+z');
          redone = await observe(page, prefix+'првиет ', rich);
        }
        outcomes.push({kind, result:'PASS', before, corrected, restored, undone, redone});
      } catch (e) {
        outcomes.push({kind, result:'FAIL', before, corrected, restored, undone, redone,
          after:await page.evaluate(snapshot).catch(()=>null), error:e.message});
      } finally { await page.close(); }
    }
    console.log(JSON.stringify(outcomes, null, 2));
    assert(outcomes.every(row => row.result === 'PASS'), 'EDC-07 browser cases failed');
  } finally {
    if (browser) await browser.close();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    fs.rmSync(copied, {recursive:true, force:true});
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
