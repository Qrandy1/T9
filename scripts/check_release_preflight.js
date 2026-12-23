#!/usr/bin/env node
'use strict';

/**
 * Read-only version preflight for Stage 20.
 * Usage: node scripts/check_release_preflight.js [--root DIR] [--dist]
 * --dist also checks the existing dist/firefox and dist/chrome outputs.
 * This is not a build, archive/signature check, or release approval.
 */
const fs = require('node:fs');
const path = require('node:path');

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function readText(root, file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function readJson(root, file) {
  return JSON.parse(readText(root, file));
}

function oneValue(values, field) {
  if (values.length !== 1) {
    throw new Error(`expected exactly one ${field}; found ${values.length}`);
  }
  return values[0];
}

// The two version badges in the current static UI are span elements. Match the
// specific class token, excluding comments and unrelated schema versions.
function htmlVersion(root, file, className) {
  const html = readText(root, file).replace(/<!--[\s\S]*?-->/g, '');
  const spans = html.matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span\s*>/gi);
  const versions = [];
  for (const [, attributes, body] of spans) {
    const classes = attributes.match(/(?:^|\s)class\s*=\s*(["'])(.*?)\1/i);
    if (!classes || !classes[2].split(/\s+/).includes(className)) continue;
    // The current UI intentionally expects a literal "v" prefix.
    const match = body.trim().match(/^v([^\s<>]+)$/);
    versions.push(match ? match[1] : undefined);
  }
  return oneValue(versions, `span.${className} version badge`);
}

// These two sources export the backup metadata's literal application version.
// Do not compare BACKUP_SCHEMA_VERSION or other independently versioned fields.
function backupAppVersion(root, file) {
  const js = readText(root, file);
  const matches = js.matchAll(/^\s*appVersion\s*:\s*(["'])([^"'\r\n]+)\1\s*,?\s*$/gm);
  return oneValue(Array.from(matches, match => match[2]), 'literal backup appVersion');
}

function checkReleasePreflight(root, { dist = false } = {}) {
  const fields = [];
  const problems = [];
  let expected;

  function check(label, read, canonical = false) {
    try {
      const actual = read();
      fields.push({ label, actual });
      if (typeof actual !== 'string' || !VERSION.test(actual)) {
        problems.push(`${label}: expected a three-part numeric version (X.Y.Z), got ${JSON.stringify(actual) ?? 'missing'}`);
        return;
      }
      if (canonical) expected = actual;
      else if (expected !== undefined && expected !== actual) {
        problems.push(`${label}: expected ${expected}, got ${actual}`);
      }
    } catch (error) {
      // Keep errors concise and repo-relative (rather than dumping a file).
      const reason = error.code === 'ENOENT' ? 'missing file' :
        error instanceof SyntaxError ? 'invalid JSON' : error.message;
      fields.push({ label, actual: undefined });
      problems.push(`${label}: ${reason}`);
    }
  }

  check('package.json:version', () => readJson(root, 'package.json').version, true);
  check('package-lock.json:version', () => readJson(root, 'package-lock.json').version);
  check('package-lock.json:packages[""].version', () => readJson(root, 'package-lock.json').packages?.['']?.version);
  for (const file of ['manifest.json', 'manifest.chrome.json']) {
    check(`${file}:version`, () => readJson(root, file).version);
  }

  function checkPages(prefix) {
    check(`${prefix}popup.html:span.version`, () => htmlVersion(root, `${prefix}popup.html`, 'version'));
    check(`${prefix}options.html:span.badge`, () => htmlVersion(root, `${prefix}options.html`, 'badge'));
    check(`${prefix}options.js:appVersion`, () => backupAppVersion(root, `${prefix}options.js`));
  }
  check('src/options/05_event_bindings.js:appVersion',
    () => backupAppVersion(root, 'src/options/05_event_bindings.js'));
  checkPages('');

  if (dist) {
    for (const target of ['firefox', 'chrome']) {
      const prefix = `dist/${target}/`;
      check(`${prefix}manifest.json:version`, () => readJson(root, `${prefix}manifest.json`).version);
      checkPages(prefix);
    }
  }

  return { expected, fields, problems };
}

function main(argv) {
  let root = path.resolve(__dirname, '..');
  let rootSeen = false;
  let dist = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help' || argv[i] === '-h') {
      console.log('Usage: node scripts/check_release_preflight.js [--root DIR] [--dist]');
      console.log('Checks version agreement; --dist additionally checks existing browser builds.');
      return 0;
    }
    if (argv[i] === '--root' && !rootSeen && argv[i + 1] && !argv[i + 1].startsWith('-')) {
      root = path.resolve(argv[++i]);
      rootSeen = true;
    } else if (argv[i] === '--dist' && !dist) {
      dist = true;
    } else {
      console.error(`Invalid or repeated argument: ${argv[i]}. Use --help.`);
      return 2;
    }
  }

  const result = checkReleasePreflight(root, { dist });
  console.log(`Release version preflight: canonical package version ${result.expected ?? '(unavailable)'}`);
  for (const { label, actual } of result.fields) {
    console.log(`  ${label}: ${actual ?? '(missing or unreadable)'}`);
  }
  if (result.problems.length) {
    console.error(`FAIL: ${result.problems.length} version/preflight issue(s):`);
    for (const problem of result.problems) console.error(`  - ${problem}`);
    return 1;
  }
  console.log(`PASS: all ${result.fields.length} version fields agree.`);
  if (!dist) console.log('Browser build outputs were not checked; run with --dist after building.');
  console.log('Version agreement alone does not establish release readiness.');
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { checkReleasePreflight };
