#!/usr/bin/env node
'use strict';

// Read-only gate for the unpacked T9 release payload. Deliberately independent
// of build.js's recursive copy: an unexpected resource must fail, not become
// implicitly approved merely because the source directory contains it.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { RESOURCE_FINGERPRINT_PATHS, fingerprintFromHashes, renderResourceFingerprintLine } = require('../build.js');

const RUNTIME_FILES = Object.freeze([
  'background.js', 'content.js', 'emoji.js', 'engine.js', 'languages.js',
  'options.css', 'options.html', 'options.js', 'popup.css', 'popup.html',
  'popup.js', 'settings.js', 'privacy-display.html', 'privacy-display.js',
  'data/bigrams.json', 'data/en_dict.txt.gz', 'data/modern_dict.json',
  'data/neural_lm.bin.gz', 'data/ngrams.bin.gz', 'data/ru_dict.txt.gz',
  'data/ru_morph.bin.gz', 'data/slang_dict.json', 'data/starter_trigrams.json',
  'icons/icon-128.png', 'icons/icon-48.png',
]);
const PACKAGE_FILES = Object.freeze([...RUNTIME_FILES, 'manifest.json'].sort());
const TARGETS = Object.freeze(['firefox', 'chrome']);
const SOURCE_MANIFEST = Object.freeze({ firefox: 'manifest.json', chrome: 'manifest.chrome.json' });
const PACKAGE_DIRS = Object.freeze(['data', 'icons']);

const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const sameArray = (value, expected) => Array.isArray(value) && value.length === expected.length && value.every((item, index) => item === expected[index]);
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const MAX_MANIFEST_BYTES = 1024 * 1024;
const abs = (root, relative) => path.join(root, ...relative.split('/'));

function lstat(file, label, issues) {
  try { return fs.lstatSync(file); }
  catch (error) {
    issues.push(`${label}: ${error.code === 'ENOENT' ? 'missing' : `cannot inspect (${error.code || error.message})`}`);
    return null;
  }
}

function regularDirectory(file, label, issues) {
  const stat = lstat(file, label, issues);
  if (!stat) return false;
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    issues.push(`${label}: expected a directory, not a symlink or special file`);
    return false;
  }
  return true;
}

function readRegularFile(file, label, issues) {
  const stat = lstat(file, label, issues);
  if (!stat) return null;
  if (!stat.isFile() || stat.isSymbolicLink()) {
    issues.push(`${label}: expected a regular file, not a symlink or special file`);
    return null;
  }
  const manifest = ['manifest.json', 'manifest.chrome.json'].includes(path.basename(file));
  const background = path.basename(file) === 'background.js';
  // Hash assets in bounded chunks; also retain the bounded generated background
  // bundle to independently compare its fingerprint with actual asset hashes.
  // lstat + NOFOLLOW (where supported) avoids intentionally traversing links.
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    if (!fs.fstatSync(fd).isFile()) throw new Error('opened path is not a regular file');
    const digest = crypto.createHash('sha256');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    const chunks = [];
    let size = 0, count;
    while ((count = fs.readSync(fd, buffer, 0, buffer.length, null)) !== 0) {
      size += count;
      if (manifest && size > MAX_MANIFEST_BYTES) throw new Error('manifest exceeds 1 MiB');
      if (background && size > 4 * MAX_MANIFEST_BYTES) throw new Error('background exceeds 4 MiB safety limit');
      const chunk = buffer.subarray(0, count);
      digest.update(chunk);
      if (manifest || background) chunks.push(Buffer.from(chunk));
    }
    return { sha256: digest.digest('hex'), size, bytes: manifest || background ? Buffer.concat(chunks) : null };
  } catch (error) {
    issues.push(`${label}: cannot read (${error.code || error.message})`);
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// Scan only approved directory levels. Never descend into an unexpected
// directory, and never read unexpected file contents (e.g. a corpus export).
function scanDirectory(root, label, prefix, allowedFiles, allowedDirs, issues, inventory) {
  const dir = prefix ? abs(root, prefix) : root;
  const tag = `${label}/${prefix || '.'}`;
  if (!regularDirectory(dir, tag, issues)) return;
  let names;
  try { names = fs.readdirSync(dir).sort(); }
  catch (error) { issues.push(`${tag}: cannot list (${error.code || error.message})`); return; }
  const expectedHere = new Set([
    ...allowedFiles.filter(p => path.posix.dirname(p) === (prefix || '.')).map(p => path.posix.basename(p)),
    ...allowedDirs.filter(p => path.posix.dirname(p) === (prefix || '.')).map(p => path.posix.basename(p)),
  ]);
  for (const name of names) {
    const relative = prefix ? `${prefix}/${name}` : name;
    if (!expectedHere.has(name)) {
      issues.push(`${label}/${JSON.stringify(relative)}: unexpected path (not read)`);
      continue;
    }
    if (allowedDirs.includes(relative)) {
      scanDirectory(root, label, relative, allowedFiles, allowedDirs, issues, inventory);
    } else {
      const entry = readRegularFile(abs(root, relative), `${label}/${relative}`, issues);
      if (entry) inventory.set(relative, entry);
    }
  }
  for (const name of expectedHere) {
    if (!names.includes(name)) issues.push(`${label}/${prefix ? `${prefix}/` : ''}${name}: missing`);
  }
}

function sourceInventory(root, selectedTargets, issues) {
  const inventory = new Map();
  if (!regularDirectory(root, 'source', issues)) return inventory;
  const rootFiles = [...RUNTIME_FILES.filter(p => !p.includes('/')), ...selectedTargets.map(t => SOURCE_MANIFEST[t])];
  for (const file of rootFiles) {
    const entry = readRegularFile(abs(root, file), `source/${file}`, issues);
    if (entry) inventory.set(file, entry);
  }
  // build.js recursively copies these directories; extras in the source would
  // leak into the next build even if a stale dist directory looks clean today.
  for (const dir of PACKAGE_DIRS) scanDirectory(root, 'source', dir, RUNTIME_FILES, [], issues, inventory);
  return inventory;
}

function validateResourceFingerprint(inventory, label, issues) {
  const expectedPaths = RUNTIME_FILES.filter(rel => rel.startsWith('data/') || rel === 'languages.js' || rel === 'engine.js').sort();
  if (!sameArray(RESOURCE_FINGERPRINT_PATHS, expectedPaths)) {
    issues.push(`${label}: resource fingerprint inputs differ from the approved payload list`);
    return;
  }
  const background = inventory.get('background.js');
  if (!background) return; // Missing/invalid path already reported.
  let expected;
  try { expected = renderResourceFingerprintLine(fingerprintFromHashes(rel => inventory.get(rel)?.sha256)); }
  catch (error) { issues.push(`${label}: cannot verify resource fingerprint (${error.message})`); return; }
  const lines = background.bytes.toString('utf8').split(/\r?\n/);
  const declarations = lines.filter(line => /^const T9_RESOURCE_FINGERPRINT\s*=/.test(line));
  if (declarations.length !== 1 || lines[1] !== expected) {
    issues.push(`${label}/background.js: missing, duplicate or mismatched resource fingerprint; rebuild and verify exact packaged bytes`);
  }
}

function validateManifest(entry, target, label, issues) {
  if (!entry) return;
  let m;
  try { m = JSON.parse(entry.bytes.toString('utf8')); }
  catch { issues.push(`${label}: invalid JSON`); return; }
  const problem = reason => issues.push(`${label}: ${reason}`);
  if (!plain(m)) { problem('expected a JSON object'); return; }
  if (m.manifest_version !== 3) problem('expected Manifest V3');
  const bg = m.background;
  if (target === 'firefox') {
    if (!plain(bg) || !sameArray(bg.scripts, ['languages.js', 'settings.js', 'engine.js', 'background.js']) || own(bg, 'service_worker')) {
      problem('invalid Firefox background.scripts (or unexpected service_worker)');
    }
    const gecko = m.browser_specific_settings?.gecko;
    if (!plain(gecko) || typeof gecko.id !== 'string' || !gecko.id || typeof gecko.strict_min_version !== 'string' || !gecko.strict_min_version) problem('missing Firefox Gecko id or minimum version');
  } else {
    if (!plain(bg) || bg.service_worker !== 'background.js' || own(bg, 'scripts')) problem('invalid Chromium background.service_worker (or unexpected scripts)');
    if (own(m, 'browser_specific_settings')) problem('unexpected Firefox browser_specific_settings in Chromium manifest');
  }
  if (!Array.isArray(m.content_scripts) || m.content_scripts.length !== 1 || !plain(m.content_scripts[0]) || !sameArray(m.content_scripts[0].js, ['languages.js', 'settings.js', 'emoji.js', 'content.js'])) {
    problem('content_scripts JS list differs from the T9 runtime list');
  }
  if (m.action?.default_popup !== 'popup.html') problem('expected action.default_popup = popup.html');
  if (m.options_ui?.page !== 'options.html') problem('expected options_ui.page = options.html');
  const war = m.web_accessible_resources;
  if (!Array.isArray(war) || war.length !== 1 || !plain(war[0]) ||
      Object.keys(war[0]).length !== 2 || !sameArray(war[0].resources, ['privacy-display.html']) ||
      !sameArray(war[0].matches, ['<all_urls>'])) {
    problem('web_accessible_resources must expose only the display-only HTML for matching sites');
  }
  for (const [field, value] of [['icons', m.icons], ['action.default_icon', m.action?.default_icon]]) {
    if (!plain(value) || Object.keys(value).length !== 2 || value['48'] !== 'icons/icon-48.png' || value['128'] !== 'icons/icon-128.png') problem(`unexpected ${field} (expected the two allowlisted icons)`);
  }
}

function compareTarget(root, packageDir, target, sources, issues) {
  const label = `package/${target}`;
  const inventory = new Map();
  if (packageDir === null) {
    const dist = path.join(root, 'dist');
    if (!regularDirectory(dist, 'dist', issues)) return { target, count: 0, bytes: 0, inventorySha256: null };
    packageDir = path.join(dist, target);
  }
  scanDirectory(packageDir, label, '', PACKAGE_FILES, PACKAGE_DIRS, issues, inventory);
  for (const file of PACKAGE_FILES) {
    const sourcePath = file === 'manifest.json' ? SOURCE_MANIFEST[target] : file;
    const source = sources.get(sourcePath);
    const built = inventory.get(file);
    if (source && built && (built.sha256 !== source.sha256 || built.size !== source.size)) {
      issues.push(`${label}/${file}: bytes differ from source/${sourcePath} (SHA-256 expected ${source.sha256}, found ${built.sha256})`);
    }
  }
  validateManifest(inventory.get('manifest.json'), target, `${label}/manifest.json`, issues);
  validateResourceFingerprint(inventory, label, issues);
  const entries = [...inventory.entries()].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
  // SHA-256 of a sorted text manifest: one "hash  relative/path\n" per file.
  const digest = entries.map(([name, value]) => `${value.sha256}  ${name}\n`).join('');
  return { target, count: entries.length, bytes: entries.reduce((sum,[,value]) => sum + value.size, 0), inventorySha256: hash(digest) };
}

function checkReleasePackage({ root = path.resolve(__dirname, '..'), target = 'all', packageDir = null } = {}) {
  if (target !== 'all' && !TARGETS.includes(target)) throw new Error('target must be all, firefox, or chrome');
  if (packageDir !== null && target === 'all') throw new Error('--package requires a single --target firefox or chrome');
  const selected = target === 'all' ? TARGETS : [target];
  const issues = [];
  const sources = sourceInventory(root, selected, issues);
  validateResourceFingerprint(sources, 'source', issues);
  const packages = selected.map(t => compareTarget(root, packageDir, t, sources, issues));
  return { packages, issues };
}

function usage() {
  console.log('Usage: node scripts/check_release_package.js [--root DIR] [--target all|firefox|chrome] [--package UNPACKED_DIR]');
  console.log('Default checks both dist/firefox and dist/chrome. --package requires a single target and compares a trusted unpacked directory to the source root.');
  console.log('Run node build.js check separately to verify src/ -> generated root bundles. This checker does not run builds, unpack archives, check signatures, privacy, licensing, or store approval.');
}

function main(argv) {
  let root = path.resolve(__dirname, '..');
  let target = 'all', packageDir = null;
  const seen = new Set();
  for (let i=0; i<argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') { usage(); return 0; }
    if (!['--root', '--target', '--package'].includes(arg) || seen.has(arg) || !argv[i+1] || argv[i+1].startsWith('-')) {
      console.error(`Invalid, repeated, or incomplete argument: ${arg}. Use --help.`); return 2;
    }
    seen.add(arg);
    const value = argv[++i];
    if (arg === '--root') root = path.resolve(value);
    else if (arg === '--target') target = value;
    else packageDir = path.resolve(value);
  }
  let result;
  try { result = checkReleasePackage({ root, target, packageDir }); }
  catch (error) { console.error(`Invalid arguments: ${error.message}`); return 2; }
  for (const p of result.packages) console.log(`${p.target}: ${p.count}/${PACKAGE_FILES.length} files, ${p.bytes} bytes, inventory SHA-256 ${p.inventorySha256 || '(unavailable)'}`);
  if (result.issues.length) {
    console.error(`FAIL: ${result.issues.length} unpacked-package issue(s):`);
    for (const issue of result.issues) console.error(`  - ${issue}`);
    return 1;
  }
  console.log('PASS: exact allowlisted unpacked payload and correct manifest variant.');
  console.log('Not a release approval: versions, build provenance, rights, privacy, archive structure and signing must be assessed separately.');
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { checkReleasePackage, PACKAGE_FILES, RUNTIME_FILES };
