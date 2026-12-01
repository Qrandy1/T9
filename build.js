#!/usr/bin/env node
'use strict';

/**
 * Скрипт сборки дистрибутивов для Firefox и Chromium (Chrome / Edge / Яндекс Браузер).
 * Использование:
 *   node build.js           -> собирает dist/firefox и dist/chrome
 *   node build.js chrome    -> собирает dist/chrome
 *   node build.js firefox   -> собирает dist/firefox
 */

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const DIST_DIR = path.join(ROOT, 'dist');

const RUNTIME_FILES = [
  'languages.js',
  'settings.js',
  'engine.js',
  'emoji.js',
  'background.js',
  'content.js',
  'popup.html',
  'popup.css',
  'popup.js',
  'options.html',
  'options.css',
  'options.js'
];

const RUNTIME_DIRS = ['data', 'icons'];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function buildTarget(target) {
  const outDir = path.join(DIST_DIR, target);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const manifestSrc = target === 'chrome' ? 'manifest.chrome.json' : 'manifest.json';
  fs.copyFileSync(path.join(ROOT, manifestSrc), path.join(outDir, 'manifest.json'));

  for (const file of RUNTIME_FILES) {
    fs.copyFileSync(path.join(ROOT, file), path.join(outDir, file));
  }

  for (const dir of RUNTIME_DIRS) {
    const srcDir = path.join(ROOT, dir);
    if (fs.existsSync(srcDir)) {
      copyRecursive(srcDir, path.join(outDir, dir));
    }
  }

  console.log(`Built dist/${target} using ${manifestSrc}`);
}

const arg = (process.argv[2] || 'all').toLowerCase();
if (arg === 'chrome' || arg === 'chromium') {
  buildTarget('chrome');
} else if (arg === 'firefox') {
  buildTarget('firefox');
} else if (arg === 'all') {
  buildTarget('firefox');
  buildTarget('chrome');
} else {
  console.error('Unknown target. Use: node build.js [all|firefox|chrome]');
  process.exit(1);
}
