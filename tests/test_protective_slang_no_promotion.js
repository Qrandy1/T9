'use strict';
// Synthetic-only regression: no production resource or DEV sample is read.
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
require(path.join(root, 'languages.js'));
require(path.join(root, 'settings.js'));
const engine = require(path.join(root, 'engine.js'));
const registry = globalThis.T9_LANGUAGE_REGISTRY;
const langs = registry.getActiveLanguages(['ru', 'en']);
const foldCfg = engine.buildFoldConfig(registry);
const collector = engine.createDictionaryCollector(langs);
engine.parseDictionaryText('привет 50000\nзурпок 100000\n', langs[0].wordPattern, collector, 'ru');
engine.parseDictionaryText('hello 10000\n', langs[1].wordPattern, collector, 'en');
const index = engine.buildSearchIndex(collector, langs, null, foldCfg, { asyncSymSpell: false });
index.activeLangIds = ['ru', 'en'];
index.activeLangSet = new Set(['ru', 'en']);
const label = 'зурпик';
const context = { registry, foldCfg, settings: { ...globalThis.T9_SETTINGS.DEFAULT_SETTINGS, protectSlang: true }, slangWordsSet: new Set([label]), slangWordsNormSet: new Set([label]) };
const empty = { ...context, slangWordsSet: new Set(), slangWordsNormSet: new Set() };
const opts = { protectSlang: true, translitSuggestions: true };

test('novel protective slang does not inject automatic transliteration suggestions', () => {
  for (const prefix of ['zurpik', 'zurp', 'зурп', 'зурпик']) {
    const response = engine.querySuggestions(index, prefix, 5, opts, context);
    assert.equal(response.suggestions.includes(label), false, prefix);
    assert.notEqual(response.translitWord, label);
    assert.notEqual(response.autocorrect, label);
  }
  assert.equal(index.totalWords, 3);
});
test('protection still vetoes automatic rewrite of a typed label', () => {
  assert.equal(engine.queryAutocorrectOnly(index, label, opts, empty).autocorrect, 'зурпок');
  assert.equal(engine.queryAutocorrectOnly(index, label, opts, context).autocorrect, null);
  assert.equal(engine.queryAutocorrectOnly(index, label, { ...opts, protectSlang: false }, { ...context, settings: { ...context.settings, protectSlang: false } }).autocorrect, 'зурпок');
  // Use explicit selected text conversion separately from recommendations.
  assert.equal(engine.transliterateTextToRu(index, 'zurpik', opts, context).transliteratedText, label);
});
test('ordinary dictionary-backed transliteration remains available', () => {
  const before = engine.querySuggestions(index, 'privet', 5, opts, empty);
  const after = engine.querySuggestions(index, 'privet', 5, opts, context);
  assert.ok(before.suggestions.includes('привет'));
  assert.deepEqual(after.suggestions, before.suggestions);
});
