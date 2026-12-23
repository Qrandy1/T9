#!/usr/bin/env node
'use strict';

/**
 * Собирает локальные бандлы ProseMirror, React, Quill и Slate для E2E-фикстуры в tests/e2e/dist/ (без сети и CDN).
 * Запуск: npm run e2e:fixtures
 */

const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..', '..');
const DIST_DIR = path.join(ROOT, 'tests', 'e2e', 'dist');
const ENTRY = path.join(ROOT, 'tests', 'e2e', 'src', 'prosemirror_entry.js');
const OUT_FILE = path.join(DIST_DIR, 'prosemirror.bundle.js');

async function buildFixtures() {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  await esbuild.build({
    entryPoints: ['react.jsx', 'slate.jsx', 'quill.js'].map(file => path.join(__dirname, 'src', file)),
    outdir: DIST_DIR,
    bundle: true
  });
  await esbuild.build({
    entryPoints: [ENTRY],
    outfile: OUT_FILE,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['chrome120'],
    minify: false,
    sourcemap: false
  });
  const sizeKb = (fs.statSync(OUT_FILE).size / 1024).toFixed(1);
  console.log(`[E2E Fixtures] Built ${path.relative(ROOT, OUT_FILE)} (${sizeKb} KB)`);
}

if (require.main === module) {
  buildFixtures().catch((err) => {
    console.error('E2E FIXTURE BUILD ERROR:', err);
    process.exitCode = 1;
  });
}

module.exports = { buildFixtures };
