#!/usr/bin/env node
'use strict';

/**
 * Скрипт сборки модулей из src/ и дистрибутивов для Firefox и Chromium (Chrome / Edge / Яндекс Браузер).
 * Использование:
 *   node build.js assemble  -> собирает корневые engine.js, background.js, content.js, options.js из src/
 *   node build.js check     -> проверяет синхронизацию src/ <-> корневых файлов, синтаксис JS и правила CSP/VM
 *   node build.js           -> собирает модули + dist/firefox и dist/chrome
 *   node build.js chrome    -> собирает модули + dist/chrome
 *   node build.js firefox   -> собирает модули + dist/firefox
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const DIST_DIR = path.join(ROOT, 'dist');

const BUNDLES = {
  'engine.js': [
    'src/engine/01_constants_and_utils.js',
    'src/engine/01b_weights.js',
    'src/engine/02_index_and_symspell.js',
    'src/engine/03_cache_and_distance.js',
    'src/engine/04_grammar_and_phrases.js',
    'src/engine/04b_ru_morphology.js',
    'src/engine/04c_neural_reranker.js',
    'src/engine/04d_scoring_pipeline.js',
    'src/engine/04e_binary_ngrams.js',
    'src/engine/05_prefix_and_fuzzy.js',
    'src/engine/05b_fuzzy_layout.js',
    'src/engine/06_query_and_autocorrect.js',
    'src/engine/07_translit_and_exports.js'
  ],
  'background.js': [
    'src/shared/01_contextual_punctuation.js',
    'src/background/01_state_and_caches.js',
    'src/background/02_typing_stats.js',
    'src/background/03_adaptive_and_storage.js',
    'src/background/04_dictionaries_and_idb.js',
    'src/background/05_queries_and_learning.js',
    'src/background/05b_disclosure.js',
    'src/background/06_message_handlers.js'
  ],
  'content.js': [
    'src/shared/01_contextual_punctuation.js',
    'src/content/01_config_and_state.js',
    'src/content/02_dom_and_tokens.js',
    'src/content/03_inline_calc.js',
    'src/content/04_caret_and_editing.js',
    'src/content/05_popup_ui.js',
    'src/content/06_selection_toolbar.js',
    'src/content/06b_typing_speed.js',
    'src/content/07_suggestions_and_actions.js',
    'src/content/08_autocorrect_and_events.js'
  ],
  'options.js': [
    'src/options/01_dom_and_state.js',
    'src/options/01b_disclosure.js',
    'src/options/02_render_settings_and_lists.js',
    'src/options/03_diagnostics_and_stats.js',
    'src/options/04_backup_and_init.js',
    'src/options/05_event_bindings.js'
  ]
};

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
  'options.js',
  'privacy-display.html',
  'privacy-display.js'
];

const RUNTIME_JS_FILES = [
  'languages.js',
  'settings.js',
  'engine.js',
  'emoji.js',
  'background.js',
  'content.js',
  'popup.js',
  'options.js',
  'privacy-display.js'
];

const FORBIDDEN_RUNTIME_RULES = [
  { name: 'eval call', regex: /\beval\s*\(/ },
  { name: 'new Function', regex: /\bnew\s+Function\b/ },
  { name: 'Uint32Array', regex: /\bUint32Array\b/ }
];

const RUNTIME_DIRS = ['data', 'icons'];

function renderBundle(outFile) {
  const parts = BUNDLES[outFile];
  if (!parts || !parts.length) {
    throw new Error(`Unknown bundle: ${outFile}`);
  }
  const srcDirName = outFile.replace(/\.js$/, '');
  const header = `// @generated from src/${srcDirName}/* — edit modules in src/${srcDirName}/ and run "node build.js assemble"`;
  const chunks = parts.map((relPath) => {
    const absPath = path.join(ROOT, relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Missing module slice: ${relPath}`);
    }
    return fs.readFileSync(absPath, 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');
  });
  const source = chunks.join('\n') + '\n';
  if (outFile !== 'content.js') return header + '\n' + source;

  // This script is parsed in every matching frame. Compact syntax without
  // mangling identifiers; keep line breaks and readable sources for diagnostics.
  const {code} = require('esbuild').transformSync(source, {
    sourcefile: outFile,
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: false,
    treeShaking: false,
    charset: 'utf8',
    legalComments: 'inline',
    lineLimit: 140
  });
  return header + '\n' + code;
}

function assembleAll(options = {}) {
  const quiet = Boolean(options.quiet);
  let updatedCount = 0;
  for (const outFile of Object.keys(BUNDLES)) {
    const rendered = renderBundle(outFile);
    const outPath = path.join(ROOT, outFile);
    const existing = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8').replace(/\r\n/g, '\n') : null;
    if (existing !== rendered) {
      fs.writeFileSync(outPath, rendered, 'utf8');
      updatedCount += 1;
      if (!quiet) {
        console.log(`Assembled ${outFile} (${BUNDLES[outFile].length} modules)`);
      }
    }
  }
  if (!quiet && updatedCount === 0) {
    console.log('All root bundles are already up to date.');
  }
}

function checkAll() {
  for (const outFile of Object.keys(BUNDLES)) {
    const expected = renderBundle(outFile);
    const outPath = path.join(ROOT, outFile);
    if (!fs.existsSync(outPath)) {
      console.error(`Check failed: missing assembled file ${outFile}. Run "node build.js assemble".`);
      process.exit(1);
    }
    const actual = fs.readFileSync(outPath, 'utf8').replace(/\r\n/g, '\n');
    if (actual !== expected) {
      console.error(`Check failed: ${outFile} is out of sync with src/. Run "node build.js assemble".`);
      process.exit(1);
    }
  }

  for (const file of [...RUNTIME_JS_FILES, 'build.js']) {
    const absPath = path.join(ROOT, file);
    const code = fs.readFileSync(absPath, 'utf8');
    new vm.Script(code, { filename: file });
  }

  for (const file of RUNTIME_JS_FILES) {
    const absPath = path.join(ROOT, file);
    const code = fs.readFileSync(absPath, 'utf8');
    for (const rule of FORBIDDEN_RUNTIME_RULES) {
      if (rule.regex.test(code)) {
        console.error(`Check failed: forbidden pattern ${rule.name} found in ${file}`);
        process.exit(1);
      }
    }
  }

  console.log(`Check passed: ${Object.keys(BUNDLES).length} bundles synced, ${RUNTIME_JS_FILES.length + 1} JS files valid, CSP/VM rules OK.`);
}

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
if (arg === 'assemble') {
  assembleAll();
} else if (arg === 'check') {
  checkAll();
} else if (arg === 'chrome' || arg === 'chromium') {
  assembleAll();
  buildTarget('chrome');
} else if (arg === 'firefox') {
  assembleAll();
  buildTarget('firefox');
} else if (arg === 'all') {
  assembleAll();
  buildTarget('firefox');
  buildTarget('chrome');
} else {
  console.error('Unknown target. Use: node build.js [all|firefox|chrome|assemble|check]');
  process.exit(1);
}
