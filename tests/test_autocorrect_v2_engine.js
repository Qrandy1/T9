'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');
require(path.join(ROOT, 'languages.js'));
require(path.join(ROOT, 'settings.js'));
const ENG = require(path.join(ROOT, 'engine.js'));

const reg = globalThis.T9_LANGUAGE_REGISTRY;
const fold = ENG.buildFoldConfig(reg);
const langs = reg.getActiveLanguages(['ru', 'en']);
const col = ENG.createDictionaryCollector(langs);
for (const l of langs) {
  const gz = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, l.dictPath))).toString('utf8');
  ENG.parseDictionaryText(gz, l.wordPattern, col, l.id);
}
const mod = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'modern_dict.json'), 'utf8'));
for (const l of langs) {
  let s = '';
  for (const [w, f] of Object.entries(mod[l.id] || {})) {
    s += `${w} ${f}\n`;
  }
  ENG.parseDictionaryText(s, l.wordPattern, col, l.id);
}

const idx = ENG.buildSearchIndex(col, langs, null, fold, { asyncSymSpell: false });
idx.activeLangIds = ['ru', 'en'];
idx.activeLangSet = new Set(['ru', 'en']);

const bgRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'bigrams.json'), 'utf8'));
const sBi = new Map();
for (const [k, v] of Object.entries(bgRaw)) sBi.set(k, v);

const queryCache = ENG.createQueryCache(1500);
const ctx = {
  registry: reg,
  foldCfg: fold,
  settings: globalThis.T9_SETTINGS.DEFAULT_SETTINGS,
  starterBigramsByPrev: sBi,
  queryCache
};

function ac(word, prevWord = '', prev2Word = '') {
  return ENG.queryAutocorrectOnly(idx, word, { prevWord, prev2Word }, ctx);
}

// 1. Layout with punctuation & shifted keys
for (const [inp, exp] of [
  ['gj;fkeqcnf', 'пожалуйста'],
  ['cgfcb,j', 'спасибо'],
  ['k.,k.', 'люблю'],
  ['[jhjij', 'хорошо'],
  ['{jhjij', 'хорошо'],
  ['xnj,s', 'чтобы'],
  ['nfr;t', 'также'],
  ['dc`', 'всё']
]) {
  const r = ac(inp);
  assert.strictEqual(r.autocorrect, exp, `Layout punctuation "${inp}" expected "${exp}", got "${r.autocorrect}"`);
  assert.strictEqual(r.autocorrectReason, 'layout');
}

// 2. 1-typo fuzzy layout
for (const [inp, exp] of [
  ['ghbdtr', 'привет'],
  ['yjhvfkmyk', 'нормально'],
  ['crjkmrk', 'сколько']
]) {
  const r = ac(inp);
  assert.strictEqual(r.autocorrect, exp, `Fuzzy layout "${inp}" expected "${exp}", got "${r.autocorrect}"`);
  assert.strictEqual(r.autocorrectReason, 'layout');
}

// 3. Cross-script rescue
assert.strictEqual(ac('tot', 'я').autocorrect, 'ещё');
assert.strictEqual(ac('tot', 'my').autocorrect, null);

// 4. Double-caps & acronym preservation
assert.strictEqual(ac('ПРивет').autocorrect, 'привет');
assert.strictEqual(ac('ЧТо').autocorrect, 'что');
assert.strictEqual(ac('HEllo').autocorrect, 'hello');
assert.strictEqual(ac('IDs').autocorrect, null);
assert.strictEqual(ac('PRs').autocorrect, null);
assert.strictEqual(ac('МФЦ').autocorrect, null);

// Verify case-sensitive caching does not collide between "ПРивет" and "привет"
const rMixed = ac('ПРивет');
assert.strictEqual(rMixed.autocorrect, 'привет');
assert.strictEqual(ac('привет').autocorrect, null);

// 5. Russian -еш/-иш -> -ешь/-ишь
for (const [inp, exp] of [
  ['делаеш', 'делаешь'],
  ['думаеш', 'думаешь'],
  ['сможеш', 'сможешь'],
  ['напишеш', 'напишешь'],
  ['пойдеш', 'пойдёшь'],
  ['скажеш', 'скажешь'],
  ['слышиш', 'слышишь'],
  ['говориш', 'говоришь'],
  ['работаеш', 'работаешь'],
  ['спиш', 'спишь'],
  ['сидиш', 'сидишь']
]) {
  const r = ac(inp);
  assert.strictEqual(r.autocorrect, exp, `-еш/-иш "${inp}" expected "${exp}", got "${r.autocorrect}"`);
}
assert.strictEqual(ac('финиш').autocorrect, null);

// 6. Russian -тса & contextual -ться <-> -тся
assert.strictEqual(ac('хочетса').autocorrect, 'хочется');
assert.strictEqual(ac('делаетса').autocorrect, 'делается');
assert.strictEqual(ac('нравиться', 'мне').autocorrect, 'нравится');
assert.strictEqual(ac('старатся', 'надо').autocorrect, 'стараться');
assert.strictEqual(ac('встретится', 'хочу').autocorrect, 'встретиться');
assert.strictEqual(ac('хочется', 'мне').autocorrect, null);
assert.strictEqual(ac('нравится', 'мне').autocorrect, null);

// 7. Missing hyphens
for (const [inp, exp] of [
  ['чтото', 'что-то'],
  ['ктото', 'кто-то'],
  ['почемуто', 'почему-то'],
  ['какойто', 'какой-то'],
  ['помоему', 'по-моему'],
  ['всетаки', 'всё-таки'],
  ['чутьчуть', 'чуть-чуть'],
  ['изпод', 'из-под'],
  ['коекак', 'кое-как']
]) {
  const r = ac(inp);
  assert.strictEqual(r.autocorrect, exp, `Hyphen "${inp}" expected "${exp}", got "${r.autocorrect}"`);
}
assert.strictEqual(ac('просто').autocorrect, null);
assert.strictEqual(ac('зато').autocorrect, null);

// 8. Trailing 1-char splits & curated fusions
assert.strictEqual(ac('вместес').autocorrect, 'вместе с');
assert.strictEqual(ac('рядомс').autocorrect, 'рядом с');
assert.strictEqual(ac('ниочем').autocorrect, 'ни о чём');
assert.strictEqual(ac('низачто').autocorrect, 'ни за что');
assert.strictEqual(ac('потомучот').autocorrect, 'потому что');

// 9. Mid-sentence proper noun guard, 2-char deletion guard & slang protection
assert.strictEqual(ac('Дамир', 'привет').autocorrect, null);
assert.strictEqual(ac('Радмир', 'привет').autocorrect, null);
assert.strictEqual(ac('Камила', 'привет').autocorrect, null);
assert.strictEqual(ac('dcq').autocorrect, null);
assert.strictEqual(ac('cem').autocorrect, null);
for (const slang of ['универ', 'магаз', 'комп', 'препод', 'админ']) {
  assert.strictEqual(ac(slang).autocorrect, null, `Slang "${slang}" must not be autocorrected`);
}

// 10. Grammar-aware fuzzy
assert.strictEqual(ac('сделатб', 'хочу').autocorrect, 'сделать');
assert.strictEqual(ac('проблеи', 'без').autocorrect, 'проблем');
assert.strictEqual(ac('проектк', 'по').autocorrect, 'проекту');

// 11. Unambiguous missing last char on Space
for (const [inp, exp] of [
  ['пожалуйст', 'пожалуйста'],
  ['сегодн', 'сегодня'],
  ['нормальн', 'нормально'],
  ['конечн', 'конечно'],
  ['спасиб', 'спасибо'],
  ['вообщ', 'вообще'],
  ['челове', 'человек']
]) {
  const r = ac(inp);
  assert.strictEqual(r.autocorrect, exp, `Missing-last "${inp}" expected "${exp}", got "${r.autocorrect}"`);
}
for (const safeWord of ['поговорит', 'поэтом', 'работ']) {
  assert.strictEqual(ac(safeWord).autocorrect, null, `Real/ambiguous word "${safeWord}" must not be autocorrected`);
}

console.log('✓ Layout with punctuation, shifted keys & 1-typo fuzzy layout verified');
console.log('✓ Cross-script rescue & double-caps (without breaking acronyms) verified');
console.log('✓ Russian -еш/-иш, -тса, contextual -ться/-тся, hyphens, splits & fusions verified');
console.log('✓ Proper noun guard, 2-char guard, slang protections & missing-last-char fixes verified');
