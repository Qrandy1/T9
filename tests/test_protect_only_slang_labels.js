'use strict';
// Synthetic in-memory dictionaries; no shipped data, model, DEV or corpus.
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
require(path.join(root,'languages.js'));
require(path.join(root,'settings.js'));
const E = require(path.join(root,'engine.js'));
const registry = globalThis.T9_LANGUAGE_REGISTRY;
for (const fixture of [
  {lang:'en',dict:'hello 100000\nhelp 5000\nworld 1000\n',token:'hellq',prefix:'hell',expected:'hello'},
  {lang:'ru',dict:'привет 100000\nприветы 5000\nслово 1000\n',token:'привед',prefix:'прив',expected:'привет'},
]) {
  const active=registry.getActiveLanguages([fixture.lang]);
  const foldCfg=E.buildFoldConfig(registry);
  const collector=E.createDictionaryCollector(active);
  E.parseDictionaryText(fixture.dict,active[0].wordPattern,collector,fixture.lang);
  const index=E.buildSearchIndex(collector,active,null,foldCfg,{asyncSymSpell:false});
  index.activeLangIds=[fixture.lang];index.activeLangSet=new Set([fixture.lang]);
  const context=(protect)=>({registry,foldCfg,settings:{...globalThis.T9_SETTINGS.DEFAULT_SETTINGS,protectSlang:protect},slangWordsSet:new Set(protect?[fixture.token]:[]),slangWordsNormSet:new Set(protect?[fixture.token]:[])});
  const before=E.queryAutocorrectOnly(index,fixture.token,{allowTypos:true},context(false));
  assert.equal(before.autocorrect,fixture.expected,'synthetic unprotected control must autocorrect');
  assert.equal(E.queryAutocorrectOnly(index,fixture.token,{allowTypos:true},context(true)).autocorrect,null,'protect-only label suppresses replacement');
  for(const prefix of [fixture.prefix,fixture.token]){
    const response=E.querySuggestions(index,prefix,5,{},context(true));
    assert(!response.suggestions.includes(fixture.token),'protection must never add a suggested token');
    assert.notEqual(response.autocorrect,fixture.token,'protection must never introduce itself as a correction');
  }
  assert(!index.words.includes(fixture.token),'label must not enter vocabulary');
}
console.log('PASS 2 synthetic languages: positive protection, no vocabulary/suggestion promotion');
