'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.resolve(__dirname, '../scripts/check_release_preflight.js');

function write(root, file, content) {
  const fullPath = path.join(root, file);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, typeof content === 'string' ? content : JSON.stringify(content));
}

function writePages(root, prefix = '', version = '1.0.0') {
  write(root, `${prefix}popup.html`,
    `<!-- <span class="version">v9.9.9</span> --><span class="title version">v${version}</span>`);
  write(root, `${prefix}options.html`,
    `<span class='save-badge'>Сохраняется</span><span id="release" class='badge'>v${version}</span>`);
  write(root, `${prefix}options.js`, "const backup = {\n  schemaVersion: 2,\n  appVersion: '" + version + "',\n};");
}

function makeFixture(root) {
  write(root, 'package.json', { version: '1.0.0' });
  write(root, 'package-lock.json', {
    version: '1.0.0',
    packages: { '': { version: '1.0.0' }, 'node_modules/other': { version: '9.5.0' } },
  });
  write(root, 'manifest.json', { version: '1.0.0' });
  write(root, 'manifest.chrome.json', { version: '1.0.0' });
  write(root, 'src/options/05_event_bindings.js', 'const backup = {\n  appVersion: "1.0.0",\n};');
  writePages(root);
}

function snapshot(root) {
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else {
        const stat = fs.statSync(file);
        files.push([path.relative(root, file), fs.readFileSync(file, 'hex'), stat.mtimeMs]);
      }
    }
  }
  walk(root);
  return files;
}

function run(root, ...args) {
  const before = snapshot(root);
  const result = spawnSync(process.execPath, [SCRIPT, '--root', root, ...args],
    { cwd: os.tmpdir(), encoding: 'utf8' });
  assert.ifError(result.error);
  assert.notEqual(result.status, null, String(result.signal));
  assert.deepEqual(snapshot(root), before, 'preflight must not write or delete input files');
  return result;
}

let passed = 0;
function test(name, fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 't9-release-preflight-'));
  try {
    makeFixture(root);
    fn(root);
    passed++;
    console.log(`PASS: ${name}`);
  } finally {
    fs.rmSync(root, { force: true, recursive: true });
  }
}

test('consistent sources pass without requiring dist/ or reading dependency versions', root => {
  const result = run(root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /PASS: all 9 version fields agree/);
  assert.match(result.stdout, /build outputs were not checked/);
});

test('legacy UI mismatch fails on both badges', root => {
  writePages(root, '', '0.99');
  // The actual known baseline has current backup metadata, despite UI mismatch.
  write(root, 'options.js', 'const backup = {\n  appVersion: "1.0.0",\n};');
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /FAIL: 2 version\/preflight issue/);
  assert.match(result.stderr, /popup\.html:span\.version:.*0\.99/);
  assert.match(result.stderr, /options\.html:span\.badge:.*0\.99/);
});

test('reports distinct lock, manifest and backup source/generated mismatches', root => {
  write(root, 'package-lock.json', { version: '0.8.0', packages: { '': { version: '0.9.0' } } });
  write(root, 'manifest.chrome.json', { version: '1.0.1' });
  write(root, 'src/options/05_event_bindings.js', 'const backup = {\n  appVersion: "1.1.0",\n};');
  write(root, 'options.js', 'const backup = {\n  appVersion: "1.2.0",\n};');
  const result = run(root);
  assert.equal(result.status, 1);
  for (const expected of [
    'package-lock.json:version: expected 1.0.0, got 0.8.0',
    'package-lock.json:packages[""].version: expected 1.0.0, got 0.9.0',
    'manifest.chrome.json:version: expected 1.0.0, got 1.0.1',
    'src/options/05_event_bindings.js:appVersion: expected 1.0.0, got 1.1.0',
    'options.js:appVersion: expected 1.0.0, got 1.2.0'
  ]) assert.ok(result.stderr.includes(expected), result.stderr);
});

test('missing files, invalid JSON, missing fields and ambiguous badges fail closed', root => {
  fs.rmSync(path.join(root, 'manifest.json'));
  write(root, 'manifest.chrome.json', '{malformed');
  write(root, 'package-lock.json', { version: '1.0.0' });
  write(root, 'popup.html', '<span class="version">v1.0.0</span><span class="version">v1.0.0</span>');
  write(root, 'options.html', '<span class="badge">1.0.0</span>');
  write(root, 'options.js', 'const backup = {\n  schemaVersion: 2,\n};');
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /manifest\.json:version: missing file/);
  assert.match(result.stderr, /manifest\.chrome\.json:version: invalid JSON/);
  assert.match(result.stderr, /package-lock\.json:packages\[""\]\.version: .*missing/);
  assert.match(result.stderr, /popup\.html:span\.version:.*found 2/);
  assert.match(result.stderr, /options\.html:span\.badge:.*missing/);
  assert.match(result.stderr, /options\.js:appVersion:.*found 0/);
});

test('invalid canonical package version cannot produce PASS', root => {
  write(root, 'package.json', { version: '01.0.0' });
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /canonical package version \(unavailable\)/);
  assert.match(result.stderr, /package\.json:version:.*01\.0\.0/);
  assert.doesNotMatch(result.stdout, /PASS:/);
});

test('explicit dist check verifies both existing browser builds and rejects stale versions', root => {
  for (const target of ['firefox', 'chrome']) {
    write(root, `dist/${target}/manifest.json`, { version: '1.0.0' });
    writePages(root, `dist/${target}/`);
  }
  let result = run(root, '--dist');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /PASS: all 17 version fields agree/);
  write(root, 'dist/chrome/manifest.json', { version: '0.9.9' });
  result = run(root, '--dist');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /dist\/chrome\/manifest\.json:version: expected 1\.0\.0, got 0\.9\.9/);
});

test('--dist fails if outputs have not been built', root => {
  const result = run(root, '--dist');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /dist\/firefox\/manifest\.json:version: missing file/);
  assert.match(result.stderr, /dist\/chrome\/manifest\.json:version: missing file/);
});

test('unsupported argument is rejected and help works', root => {
  let result = run(root, '--release-now');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Invalid or repeated argument/);
  result = run(root, '--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage:/);
});

console.log(`${passed}/8 release preflight tests passed.`);
