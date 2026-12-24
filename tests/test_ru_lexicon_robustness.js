'use strict';
const path = require('path');
const assert = require('assert');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
require(path.join(root,'languages.js'));
require(path.join(root,'settings.js'));
const engine=require(path.join(root,'engine.js'));
const reg=globalThis.T9_LANGUAGE_REGISTRY;
const langs=reg.getActiveLanguages(['ru','en']);
const foldCfg=engine.buildFoldConfig(reg);
const col=engine.createDictionaryCollector(langs);
engine.parseDictionaryText([
  'автоматизирование 9000','обрабатывать 9000',
  'фроста 3500','фростик 2400','зумар 100','привет 50000'
].join('\n')+'\n',langs[0].wordPattern,col,'ru');
const idx=engine.buildSearchIndex(col,langs,null,foldCfg,{asyncSymSpell:false});
idx.activeLangIds=['ru','en'];idx.activeLangSet=new Set(['ru','en']);
idx.delMap={get:()=>undefined}; // model a post-quota word, no delete entries
idx.ruPhoneticMap=new Map(); // same rare word is outside phonetic quota
const ctx={registry:reg,foldCfg,settings:{...globalThis.T9_SETTINGS.DEFAULT_SETTINGS,protectSlang:true},queryCache:engine.createQueryCache(20)};
function ac(word, opts={}){return engine.queryAutocorrectOnly(idx,word,opts,ctx).autocorrect;}
const res={long2:ac('автаматизироване')};
console.log(JSON.stringify(res));
assert.strictEqual(res.long2,'автоматизирование');
// Known low-frequency endings should remain suggestions, not forced rewrites.
// Use an ordinary index for these cases, separate from the simulated quota gap.
const idx2=engine.buildSearchIndex(col,langs,null,foldCfg,{asyncSymSpell:false});
idx2.activeLangIds=['ru','en'];idx2.activeLangSet=new Set(['ru','en']);
const ctx2={...ctx,queryCache:engine.createQueryCache(20)};
function ac2(word){return engine.queryAutocorrectOnly(idx2,word,{},ctx2).autocorrect;}
const short={append:ac2('фрост'),drop:ac2('зумарк'),strong:ac2('приве')};
console.log(JSON.stringify(short));
assert.strictEqual(short.append,null);
assert.strictEqual(short.drop,null);
assert.strictEqual(short.strong,'привет');
console.log('PASS');
