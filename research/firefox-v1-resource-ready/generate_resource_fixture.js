#!/usr/bin/env node
'use strict';
// Synthetic fixture only: never copy or derive from shipped corpora/models.
const fs=require('node:fs');const path=require('node:path');const zlib=require('node:zlib');const assert=require('node:assert/strict');
const pad=n=>(n+3)&~3;const padded=b=>{const out=Buffer.alloc(pad(b.length));b.copy(out);return out;};
function ngrams(ru,en,variant){
  const words=Buffer.from([...ru,...en].join('\n')); const p=padded(words);const count=variant===1?1:2;
  const h=Buffer.alloc(56);h.write('T9NG');h.writeUInt16LE(2,4);h.writeInt32LE(ru.length,8);h.writeInt32LE(en.length,12);h.writeInt32LE(words.length,16);h.writeInt32LE(p.length,20);h.writeInt32LE(count,24);h.writeInt32LE(count,28);h.writeFloatLE(8,48);
  const ids=a=>{const b=Buffer.alloc(a.length*2);a.forEach((v,i)=>b.writeUInt16LE(v,i*2));return padded(b);};
  const keys=Array.from({length:count},(_,i)=>ru.length+i);const next=keys.map(i=>i+1);return Buffer.concat([h,p,ids(keys),padded(Buffer.alloc(count,1)),ids(next),padded(Buffer.alloc(count,180+variant))]);
}
function morphology(variant){
  const forms=',а,у,,ом,е,ы,ов,ам,ы,ами,ах';const nouns=variant===1?['зетальфа']:['зетбраво','зетгамма'];const text=Buffer.from([forms,nouns.join('\n'),'','',''].join('\0'));
  const h=Buffer.alloc(32);h.write('T9RM');h.writeUInt16LE(1,4);h.writeUInt16LE(1,6);h.writeInt32LE(nouns.length,8);h.writeInt32LE(text.length,24);return Buffer.concat([h,text,Buffer.alloc(nouns.length*4)]);
}
function f32(n,value=1){const b=Buffer.alloc(n*4);for(let i=0;i<n;i++)b.writeFloatLE(value,i*4);return b;}
function neural(ru,en,variant){
  const d=16,f=16,t=8;const words=Buffer.from(['<pad>','<unk>','<bos>','<comma>','<num>',...ru,...en].join('\n'));const n=5+ru.length+en.length;
  const mat=(rows,cols)=>Buffer.concat([f32(rows),Buffer.alloc(pad(rows*cols),0)]);
  // Zero quantized weights, unit norm/scale. Deterministic parser fixture, not a trained model.
  const dense=Buffer.concat([mat(d,d),f32(d,0),f32(d),f32(d),mat(d,d),mat(d,d),mat(d,d),mat(d,d),f32(d),mat(f,d),f32(f,0),mat(d,f),f32(d,0),f32(d),f32(d),mat(t,d),f32(t,0),mat(d,t),f32(d,0),mat(d,d*2),f32(d,0),f32(d),mat(d,d),f32(d,0)]);
  const h=Buffer.alloc(48);h.write('T9NL');for(const [v,o] of [[1,4],[d,6],[f,8],[1,10],[1,12],[t,14]])h.writeUInt16LE(v,o);for(const [v,o] of [[n,16],[5,20],[ru.length,24],[en.length,28],[words.length,32],[pad(words.length),36],[dense.length,40]])h.writeInt32LE(v,o);h.writeFloatLE(1,44);
  const bias=Buffer.alloc(pad(n*2));bias.writeInt16LE(variant*100,(n-1)*2);
  return Buffer.concat([h,padded(words),f32(n),f32(1,1),bias,Buffer.alloc(n*d),dense]);
}
function generate(dir,variant){assert([1,2,3].includes(variant));const binaryVariant=variant===3?2:variant;const ru=(variant===1?['зетальфа','привет','слово']:variant===2?['зетбраво','зетгамма','привет','слово']:['зетдельта','зетэпсилон','зетгамма','привет','слово']).sort();const en=(variant===1?['cachealpha','hello','world']:variant===2?['cachebravo','cachegamma','hello','world']:['cachedelta','cacheepsilon','cachegamma','hello','world']).sort();const bru=(binaryVariant===1?['зетальфа','привет','слово']:['зетбраво','зетгамма','привет','слово']).sort();const ben=(binaryVariant===1?['cachealpha','hello','world']:['cachebravo','cachegamma','hello','world']).sort();
  const write=(name,bytes)=>fs.writeFileSync(path.join(dir,name),bytes),gz=(name,bytes)=>write(name,zlib.gzipSync(bytes,{level:9})),json=(name,obj)=>write(name,JSON.stringify(obj)+'\n');fs.mkdirSync(dir,{recursive:true});
  for(const [lang,words] of [['ru',ru],['en',en]])gz(lang+'_dict.txt.gz',Buffer.from(words.map(w=>`${w} ${w==='привет'||w==='hello'?50000:20000}`).join('\n')+'\n'));
  json('modern_dict.json',{ru:{},en:{}});json('slang_dict.json',{ru:[],en:[]});json('bigrams.json',{});json('starter_trigrams.json',{});
  gz('ngrams.bin.gz',ngrams(bru,ben,binaryVariant));gz('ru_morph.bin.gz',morphology(binaryVariant));gz('neural_lm.bin.gz',neural(bru,ben,binaryVariant));
  return {variant,ru,en,binaryVariant,marker:variant===1?'cachealpha':variant===2?'cachebravo':'cachedelta'};
}
if(require.main===module)console.log(JSON.stringify(generate(process.argv[2],Number(process.argv[3]))));
module.exports={generate};
