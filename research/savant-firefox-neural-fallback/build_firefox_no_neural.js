#!/usr/bin/env node
'use strict';

/**
 * Experimental, isolated Firefox build profile with the neural LM artifact
 * physically absent from the package.
 *
 * This script does NOT modify build.js, the root bundles, data/neural_lm.bin.gz
 * or any committed resource. It copies the existing runtime exactly as-is into
 * a separate output directory and omits data/neural_lm.bin.gz entirely (no
 * placeholder, no archive copy, no hidden copy).
 *
 * Usage:
 *   node research/savant-firefox-neural-fallback/build_firefox_no_neural.js \
 *     [--output <dir>]
 *
 * Default output: dist/firefox-no-neural (gitignored).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_OUTPUT = path.join(ROOT, 'dist', 'firefox-no-neural');
const OMITTED = 'data/neural_lm.bin.gz';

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
const RUNTIME_DIRS = ['data', 'icons'];

const NO_NEURAL_GUARD = `
/* savant-firefox-neural-fallback: data/neural_lm.bin.gz is absent from this
 * experimental package. Do not read the neural IndexedDB cache or attempt to
 * fetch a missing artifact; the existing engine guards then keep neuralLm and
 * semanticEmbeddings null and all non-neural paths run normally. */
loadNeuralLm = function savantNoNeuralLm() {
  return Promise.resolve();
};
`;

const FALLBACK_NOTE = `              <div class="toggle-row" id="savant-neural-fallback-note" role="note">
                <span class="toggle-text">
                  <span class="toggle-title">Нейромодель исключена из этой сборки</span>
                  <span class="toggle-sub">data/neural_lm.bin.gz отсутствует в пакете: нейрореранкер, семантический подбор, 2-словный Ghost Compose и адаптация стиля под сайт недоступны. Автокоррекция, N-граммы, словари, морфология и обычные подсказки Ghost работают.</span>
                </span>
              </div>
`;

function patchOptionsHtml(html) {
  const rowPattern = /<label class="toggle-row" for="opt-(?:semantic-rerank|neural-rerank|ghost-compose|site-style-adaptation)">[\s\S]*?<\/label>\s*/g;
  let replaced = false;
  const patched = html.replace(rowPattern, () => {
    if (replaced) return '';
    replaced = true;
    return FALLBACK_NOTE;
  });
  if (!replaced) throw new Error('options.html neural toggle rows were not found');
  for (const id of ['opt-semantic-rerank', 'opt-neural-rerank', 'opt-ghost-compose', 'opt-site-style-adaptation']) {
    if (patched.includes(`id="${id}"`)) throw new Error(`fallback options still expose ${id}`);
  }
  return patched;
}

function patchOptionsJs(code) {
  const replacements = [
    ["diagSemanticEl.textContent = 'не загружена';", "diagSemanticEl.textContent = 'исключена из сборки';"],
    ["diagNeuralEl.textContent = 'не загружен';", "diagNeuralEl.textContent = 'исключён из сборки';"]
  ];
  let patched = code;
  for (const [from, to] of replacements) {
    if (patched.split(from).length !== 2) throw new Error('options.js diagnostic marker not unique: ' + from);
    patched = patched.replace(from, to);
  }
  return patched;
}

function parseOutput(argv) {
  const idx = argv.indexOf('--output');
  if (idx === -1) return DEFAULT_OUTPUT;
  if (!argv[idx + 1]) throw new Error('--output requires a directory');
  return path.resolve(argv[idx + 1]);
}

function copyFileWithExclusion(src, dest) {
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  fs.copyFileSync(src, dest);
}

function copyTree(src, dest, relPrefix) {
  const stat = fs.lstatSync(src);
  if (stat.isSymbolicLink()) throw new Error(`refusing symlink in build input: ${src}`);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, {recursive: true});
    for (const name of fs.readdirSync(src).sort()) {
      const childRel = relPrefix ? `${relPrefix}/${name}` : name;
      if (childRel === OMITTED) continue;
      copyTree(path.join(src, name), path.join(dest, name), childRel);
    }
  } else if (stat.isFile()) {
    copyFileWithExclusion(src, dest);
  } else {
    throw new Error(`unsupported build input: ${src}`);
  }
}

function listFiles(dir, prefix = '') {
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    const st = fs.lstatSync(p);
    if (st.isSymbolicLink()) throw new Error(`symlink in package: ${rel}`);
    if (st.isDirectory()) out.push(...listFiles(p, rel));
    else if (st.isFile()) out.push(rel);
    else throw new Error(`nonregular package entry: ${rel}`);
  }
  return out;
}

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function build(output) {
  for (const f of RUNTIME_FILES) {
    if (!fs.existsSync(path.join(ROOT, f))) throw new Error(`missing runtime file: ${f}`);
  }
  if (fs.existsSync(output)) fs.rmSync(output, {recursive: true, force: true});
  fs.mkdirSync(output, {recursive: true});

  copyFileWithExclusion(path.join(ROOT, 'manifest.json'), path.join(output, 'manifest.json'));
  for (const f of RUNTIME_FILES) {
    copyFileWithExclusion(path.join(ROOT, f), path.join(output, f));
  }
  for (const dir of RUNTIME_DIRS) {
    const src = path.join(ROOT, dir);
    if (fs.existsSync(src)) copyTree(src, path.join(output, dir), dir);
  }

  // Profile-only edits in the copied package; the repository runtime and
  // production build remain untouched.
  fs.appendFileSync(path.join(output, 'background.js'), NO_NEURAL_GUARD, 'utf8');
  const optionsHtmlPath = path.join(output, 'options.html');
  fs.writeFileSync(optionsHtmlPath, patchOptionsHtml(fs.readFileSync(optionsHtmlPath, 'utf8')), 'utf8');
  const optionsJsPath = path.join(output, 'options.js');
  fs.writeFileSync(optionsJsPath, patchOptionsJs(fs.readFileSync(optionsJsPath, 'utf8')), 'utf8');

  const files = listFiles(output);
  if (files.includes(OMITTED)) throw new Error('neural LM artifact was not excluded');
  if (files.some((rel) => path.posix.basename(rel) === 'neural_lm.bin.gz')) {
    throw new Error('neural LM artifact found under another path');
  }
  if (files.includes('data/neural_lm.bin.gz')) throw new Error('neural LM artifact present');

  const sourceNeural = path.join(ROOT, OMITTED);
  return {
    output,
    omitted: OMITTED,
    sourceNeuralPresent: fs.existsSync(sourceNeural),
    sourceNeuralSha256: fs.existsSync(sourceNeural) ? sha256File(sourceNeural) : null,
    fileCount: files.length,
    totalBytes: files.reduce((n, rel) => n + fs.lstatSync(path.join(output, rel)).size, 0),
    neuralPresent: false,
    manifestSha256: sha256File(path.join(output, 'manifest.json'))
  };
}

if (require.main === module) {
  try {
    const result = build(parseOutput(process.argv.slice(2)));
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error('build_firefox_no_neural failed: ' + (err && err.message ? err.message : err));
    process.exitCode = 1;
  }
}

module.exports = {build, OMITTED, RUNTIME_FILES, RUNTIME_DIRS};
