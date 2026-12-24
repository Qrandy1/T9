'use strict';
// Local format/identity diagnostic only. Arguments: exact engine checkout,
// selected with_vo profile directory, separate without_vo profile directory.
// Each profile directory must contain ngrams.bin.gz and ngram_receipt.json.
// This script never emits vocabulary words or n-gram rows.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [engineRoot,selected,alternative]=process.argv.slice(2);
if(!engineRoot||!selected||!alternative||process.argv.length!==5){console.error('usage: node verify.js ENGINE_ROOT WITH_VO_DIR WITHOUT_VO_DIR');process.exit(2);}
const engine=path.resolve(engineRoot,'engine.js'),registry=path.resolve(engineRoot,'languages.js');
require(registry);const E=require(engine);
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const digest=x=>sha(JSON.stringify(x));
const fields={vocab_size:'vocabSize',ru_words:'ruWordCount',en_words:'enWordCount',bi_keys:'biKeyCount',bi_entries:'biEntryCount',tri_keys:'triKeyCount',tri_entries:'triEntryCount',vo_keys:'voKeyCount',vo_entries:'voEntryCount'};
const models={},results={};
const ru=w=>/^[а-яё]+(?:-[а-яё]+)*$/u.test(w),en=w=>/^[a-z]+(?:[-'][a-z]+)*$/u.test(w);
try {
 for(const [profile,dir] of [['with_vo',selected],['without_vo',alternative]]){
  const gz=fs.readFileSync(path.join(dir,'ngrams.bin.gz')),b=zlib.gunzipSync(gz,{maxOutputLength:200000000}),r=JSON.parse(fs.readFileSync(path.join(dir,'ngram_receipt.json')));
  const m=E.parseCorpusNgramsBuffer(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));assert(m);assert.equal(m.version,2);assert.equal(sha(gz),r.t9ng.gzip_sha256);assert.equal(sha(b),r.t9ng.raw_sha256);
  const counts={};for(const [k,v] of Object.entries(fields)){assert.equal(m[v],r.t9ng[k]);counts[k]=m[v]}
  assert.equal(new Set(m.words).size,m.vocabSize);assert(m.words.slice(0,m.ruWordCount).every(ru));assert(m.words.slice(m.ruWordCount).every(en));
  function validId(id){assert(Number.isInteger(id)&&id>=0&&id<m.vocabSize);return m.words[id]}
  const bi=[],tri=[],vo=[];
  for(let i=0;i<m.biKeyCount;i++)for(let j=m.biOffsets[i];j<m.biOffsets[i+1];j++){assert(m.biWeights[j]>0);bi.push([validId(m.biKeyWordIds[i]),validId(m.biNextWordIds[j]),m.biWeights[j]])}
  for(let i=0;i<m.triKeyCount;i++)for(let j=m.triOffsets[i];j<m.triOffsets[i+1];j++){assert(m.triWeights[j]>0);tri.push([validId(m.triKeyW1[i]),validId(m.triKeyW2[i]),validId(m.triNextWordIds[j]),m.triWeights[j]])}
  for(let i=0;i<m.voKeyCount;i++)for(let j=m.voOffsets[i];j<m.voOffsets[i+1];j++){assert(m.voKeyWordIds[i]<m.ruWordCount&&m.voObjWordIds[j]<m.ruWordCount&&m.voWeights[j]>0);const a=validId(m.voKeyWordIds[i]),b=validId(m.voObjWordIds[j]);assert(ru(a)&&ru(b));vo.push([a,b,m.voWeights[j]])}
  assert.equal(bi.length,m.biEntryCount);assert.equal(tri.length,m.triEntryCount);assert.equal(vo.length,m.voEntryCount);
  const setDigest=rows=>digest(rows.map(x=>JSON.stringify(x)).sort());
  results[profile]={counts,gzipSha256:sha(gz),decodedSha256:sha(b),vocabOrderSha256:digest(m.words),biOrderedRowsSha256:digest(bi),triOrderedRowsSha256:digest(tri),biSetSha256:setDigest(bi),triSetSha256:setDigest(tri),voRowsSha256:digest(vo),weightLutSha256:digest(Array.from(m.weightLut)),ruOnlyVo:true};
  models[profile]=m;
 }
 const a=results.with_vo,b=results.without_vo;
 assert.equal(a.biOrderedRowsSha256,b.biOrderedRowsSha256);assert.equal(a.triOrderedRowsSha256,b.triOrderedRowsSha256);assert.equal(a.weightLutSha256,b.weightLutSha256);assert(a.counts.vo_entries>0&&b.counts.vo_entries===0);
 const w=models.with_vo,wo=models.without_vo,aw=new Set(w.words),bw=new Set(wo.words);
 assert(wo.words.every(t=>aw.has(t)));assert.equal(w.enWordCount,wo.enWordCount);
 const extra=w.words.filter(t=>!bw.has(t));assert.equal(w.words.length-wo.words.length,extra.length);assert(extra.every(ru));
 console.log(JSON.stringify({status:'PASS_ENGINE_T9NG_PARSER_ONLY',engineSha256:sha(fs.readFileSync(engine)),languageRegistrySha256:sha(fs.readFileSync(registry)),with_vo:a,without_vo:b,biTriDecodedOrderedRowsEqual:true,weightLutEqual:true,withoutVoVocabularySubset:true,extraRuWords:extra.length,qualityClaim:false},null,2));
} catch(_) {
 // Assertion/parsing errors may contain private tokens or file paths.
 console.error('BLOCKED_ENGINE_T9NG_PARSER_ONLY');process.exitCode=1;
}
