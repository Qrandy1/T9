#!/usr/bin/env node
'use strict';

// Standalone CLI regression tests with tiny synthetic assets (no user data or
// research datasets). No dependency or change to tests/run_all.js is needed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const checker = path.resolve(__dirname, '../scripts/check_release_package.js');
const { createResourceFingerprint, renderResourceFingerprintLine } = require('../build.js');
const rootFiles = ['languages.js', 'settings.js', 'engine.js', 'emoji.js', 'background.js', 'content.js', 'popup.html', 'popup.css', 'popup.js', 'options.html', 'options.css', 'options.js', 'privacy-display.html', 'privacy-display.js'];
const resources = ['data/bigrams.json', 'data/en_dict.txt.gz', 'data/modern_dict.json', 'data/neural_lm.bin.gz', 'data/ngrams.bin.gz', 'data/ru_dict.txt.gz', 'data/ru_morph.bin.gz', 'data/slang_dict.json', 'data/starter_trigrams.json', 'icons/icon-48.png', 'icons/icon-128.png'];

function write(root, relative, contents) {
  const file = path.join(root, ...relative.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}
function manifest(target) {
  const icons = { '48': 'icons/icon-48.png', '128': 'icons/icon-128.png' };
  const m = { manifest_version: 3, name: 'Synthetic T9 fixture', version: '1.0.0',
    icons, action: { default_popup: 'popup.html', default_icon: icons }, options_ui: { page: 'options.html' },
    content_scripts: [{ matches: ['<all_urls>'], js: ['languages.js', 'settings.js', 'emoji.js', 'content.js'] }],
    web_accessible_resources: [{ resources: ['privacy-display.html'], matches: ['<all_urls>'] }],
  };
  if (target === 'firefox') {
    m.browser_specific_settings = { gecko: { id: 'synthetic@example.invalid', strict_min_version: '113.0' } };
    m.background = { scripts: ['languages.js', 'settings.js', 'engine.js', 'background.js'] };
  } else m.background = { service_worker: 'background.js' };
  return JSON.stringify(m, null, 2);
}
function fixture(root) {
  write(root, 'manifest.json', manifest('firefox'));
  write(root, 'manifest.chrome.json', manifest('chrome'));
  for (const file of [...rootFiles, ...resources]) {
    const bytes = Buffer.concat([Buffer.from(`fixture ${file}\n`), Buffer.from([0, 0xff])]);
    write(root, file, bytes);
    for (const target of ['firefox', 'chrome']) write(root, `dist/${target}/${file}`, bytes);
  }
  const generated = '// synthetic generated header\n' + renderResourceFingerprintLine(createResourceFingerprint(root)) + '\n// synthetic background body\n';
  write(root, 'background.js', generated);
  for (const target of ['firefox', 'chrome']) {
    write(root, `dist/${target}/background.js`, generated);
    write(root, `dist/${target}/manifest.json`, manifest(target));
  }
  // Research/development paths outside data/icons are intentionally not read.
  write(root, 'scripts/holdout/synthetic-private-placeholder.txt', 'synthetic, never part of payload');
  write(root, 'tests/example.txt', 'synthetic test');
}
function cli(root, args = []) {
  const r = spawnSync(process.execPath, [checker, '--root', root, ...args], { encoding: 'utf8' });
  assert.ifError(r.error);
  assert.equal(r.signal, null);
  return { status: r.status, output: r.stdout + r.stderr };
}
function expect(root, status, patterns, args = []) {
  const r = cli(root, args);
  assert.equal(r.status, status, r.output);
  for (const pattern of patterns) assert.match(r.output, pattern);
  return r.output;
}
function treeSnapshot(root) {
  const entries = [];
  function visit(relative = '') {
    const file = path.join(root, relative);
    const stat = fs.lstatSync(file);
    const common = [relative, stat.mode, stat.mtimeMs];
    if (stat.isDirectory()) {
      entries.push(common);
      for (const next of fs.readdirSync(file).sort()) visit(path.join(relative, next));
    } else if (stat.isSymbolicLink()) entries.push([...common, fs.readlinkSync(file)]);
    else entries.push([...common, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]);
  }
  visit();
  return entries;
}

const tests = [
  ['exact clean packages pass; deterministic digest and no writes', root => {
    const before = treeSnapshot(root);
    const a = expect(root, 0, [/firefox: 26\/26 files/, /chrome: 26\/26 files/, /PASS: exact allowlisted/, /Not a release approval/]);
    const b = expect(root, 0, [/PASS:/]);
    assert.equal(a, b);
    assert.deepEqual(treeSnapshot(root), before);
  }],
  ['single target and separate trusted unpacked directory', root => {
    const external = path.join(root, 'unpacked copy');
    fs.renameSync(path.join(root, 'dist/firefox'), external);
    expect(root, 0, [/firefox: 26\/26 files/, /PASS:/], ['--target', 'firefox', '--package', external]);
    expect(root, 0, [/chrome: 26\/26 files/, /PASS:/], ['--target', 'chrome']);
    expect(root, 1, [/package\/firefox\/\.: missing/]);
  }],
  ['unexpected root paths and nested resources fail closed without reading', root => {
    write(root, 'dist/chrome/data/unexpected-synthetic.txt', 'irrelevant');
    write(root, 'dist/chrome/tests/fake.txt', 'irrelevant');
    fs.mkdirSync(path.join(root, 'dist/firefox/icons/empty'));
    expect(root, 1, [/data\/unexpected-synthetic\.txt.*unexpected path/, /"tests".*unexpected path/, /icons\/empty.*unexpected path/]);
  }],
  ['extra source resource is detected even if stale dist remains clean', root => {
    write(root, 'data/debug-synthetic.json', '{}');
    expect(root, 1, [/source\/"data\/debug-synthetic\.json".*unexpected path/, /26\/26 files/]);
  }],
  ['same changed source and package bytes still reject stale embedded identity', root => {
    const before = createResourceFingerprint(root);
    write(root, 'data/neural_lm.bin.gz', 'new synthetic model bytes');
    for (const target of ['firefox', 'chrome']) write(root, `dist/${target}/data/neural_lm.bin.gz`, 'new synthetic model bytes');
    const after = createResourceFingerprint(root);
    assert.notEqual(after.digest, before.digest);
    assert.notEqual(after.files['data/neural_lm.bin.gz'], before.files['data/neural_lm.bin.gz']);
    assert.equal(after.files['data/ngrams.bin.gz'], before.files['data/ngrams.bin.gz']);
    assert.deepEqual(after, createResourceFingerprint(root));
    expect(root, 1, [/source\/background\.js: .*mismatched resource fingerprint/, /package\/firefox\/background\.js: .*mismatched resource fingerprint/]);
    const generated = '// synthetic generated header\n' + renderResourceFingerprintLine(after) + '\n';
    write(root, 'background.js', generated);
    for (const target of ['firefox', 'chrome']) write(root, `dist/${target}/background.js`, generated);
    expect(root, 0, [/PASS:/]);
  }],
  ['fingerprint builder rejects unknown and symlink resource inputs without following them', root => {
    write(root, 'data/unexpected.txt', 'not approved');
    assert.throws(() => createResourceFingerprint(root), /exact fingerprint input list/);
    fs.rmSync(path.join(root, 'data/unexpected.txt'));
    if (process.platform !== 'win32') {
      const model = path.join(root, 'data/neural_lm.bin.gz');
      fs.renameSync(model, path.join(root, 'source-model-placeholder'));
      fs.symlinkSync(path.join(root, 'source-model-placeholder'), model);
      assert.throws(() => createResourceFingerprint(root), /regular file/);
      fs.rmSync(model);
      fs.renameSync(path.join(root, 'source-model-placeholder'), model);
      fs.renameSync(path.join(root, 'data'), path.join(root, 'source-data-placeholder'));
      fs.symlinkSync(path.join(root, 'source-data-placeholder'), path.join(root, 'data'));
      assert.throws(() => createResourceFingerprint(root), /regular directory/);
    }
  }],
  ['missing required files and tampered data or bundle are detected', root => {
    fs.rmSync(path.join(root, 'dist/firefox/engine.js'));
    write(root, 'dist/chrome/data/neural_lm.bin.gz', 'changed fixture');
    write(root, 'dist/firefox/content.js', 'changed fixture');
    expect(root, 1, [/package\/firefox\/engine\.js: missing/, /package\/chrome\/data\/neural_lm\.bin\.gz: bytes differ/, /package\/firefox\/content\.js: bytes differ/]);
  }],
  ['wrong manifest variant and invalid JSON are rejected', root => {
    write(root, 'dist/firefox/manifest.json', manifest('chrome'));
    write(root, 'dist/chrome/manifest.json', '{broken');
    expect(root, 1, [/package\/firefox\/manifest\.json: bytes differ/, /invalid Firefox background\.scripts/, /package\/chrome\/manifest\.json: invalid JSON/]);
  }],
  ['invalid variant also fails when package and corresponding source have identical bytes', root => {
    write(root, 'manifest.chrome.json', manifest('firefox'));
    write(root, 'dist/chrome/manifest.json', manifest('firefox'));
    expect(root, 1, [/invalid Chromium background\.service_worker/, /unexpected Firefox browser_specific_settings/]);
  }],
  ['manifest references and version are checked even if identical to source', root => {
    const m = JSON.parse(manifest('firefox'));
    m.manifest_version = 2;
    m.action.default_popup = '../not-allowed.html';
    m.content_scripts[0].js.push('dev.js');
    const bytes = JSON.stringify(m);
    write(root, 'manifest.json', bytes);
    write(root, 'dist/firefox/manifest.json', bytes);
    expect(root, 1, [/expected Manifest V3/, /expected action\.default_popup/, /content_scripts JS list differs/]);
  }],
  ['display page is the only web-accessible resource', root => {
    const m = JSON.parse(manifest('chrome'));
    m.web_accessible_resources[0].resources.push('background.js');
    const bytes = JSON.stringify(m);
    write(root, 'manifest.chrome.json', bytes);
    write(root, 'dist/chrome/manifest.json', bytes);
    expect(root, 1, [/web_accessible_resources must expose only/]);
  }],
  ['missing source bytes, package directory and archive-as-directory fail safely', root => {
    fs.rmSync(path.join(root, 'options.js'));
    expect(root, 1, [/source\/options\.js: missing/]);
    write(root, 'fake.zip', 'not an unpacked directory');
    expect(root, 1, [/expected a directory/], ['--target', 'chrome', '--package', path.join(root, 'fake.zip')]);
  }],
  ['invalid CLI combinations and repeated flags are rejected', root => {
    expect(root, 2, [/requires a single/], ['--package', path.join(root, 'dist/chrome')]);
    expect(root, 2, [/target must be/], ['--target', 'opera']);
    expect(root, 2, [/Invalid, repeated, or incomplete argument/], ['--target', 'chrome', '--target', 'firefox']);
    expect(root, 0, [/Usage:/], ['--help']);
  }],
  ['symlinks are rejected rather than read or traversed', root => {
    // Windows environments may require privilege to create symlinks. The
    // Linux audit explicitly exercises both a linked resource and directory.
    const candidate = path.join(root, 'dist/firefox/data/neural_lm.bin.gz');
    fs.rmSync(candidate);
    try { fs.symlinkSync(path.join(root, 'data/neural_lm.bin.gz'), candidate, 'file'); }
    catch (error) {
      if (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code)) { console.log('SKIP: symlink creation not permitted on this Windows environment'); return 'skip'; }
      throw error;
    }
    const icons = path.join(root, 'dist/chrome/icons');
    fs.rmSync(icons, { recursive: true });
    fs.symlinkSync(path.join(root, 'icons'), icons, process.platform === 'win32' ? 'junction' : 'dir');
    expect(root, 1, [/neural_lm\.bin\.gz: expected a regular file, not a symlink/, /package\/chrome\/icons: expected a directory, not a symlink/]);
  }],
];
let passed=0, skipped=0;
for (const [title, fn] of tests) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 't9 release package '));
  try { fixture(root); if (fn(root) === 'skip') { skipped++; continue; } passed++; console.log(`PASS: ${title}`); }
  finally { fs.rmSync(root, { recursive:true, force:true }); }
}
console.log(`${passed}/${tests.length} release package tests passed${skipped ? ` (${skipped} skipped)` : ''}.`);
