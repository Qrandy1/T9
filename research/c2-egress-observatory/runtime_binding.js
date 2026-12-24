#!/usr/bin/env node
'use strict';
// Metadata-only binding of the exact accepted checkout and both distribution
// packages. Never traverses unexpected package paths or reads profile files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawnSync} = require('node:child_process');
const ROOT = path.resolve(__dirname, '../..');
const {checkReleasePackage, PACKAGE_FILES, RUNTIME_FILES} = require('../../scripts/check_release_package');
const BASE = '975700cb65f792a47106016727084beac2589749';
const HASH = /^[a-f0-9]{64}$/; const SHA = /^[a-f0-9]{40}$/;
const SOURCE_PATHS = Object.freeze([...RUNTIME_FILES, 'manifest.json', 'manifest.chrome.json', 'src', 'build.js', 'package.json', 'package-lock.json']);
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function git(root, args, expected = [0]) {
  const r = spawnSync('git', args, {cwd: root, encoding: 'utf8', windowsHide:true});
  if (r.error || !expected.includes(r.status)) throw Error('git validation failed: ' + args[0]);
  return {status:r.status, stdout:r.stdout.trim()};
}
function snapshot({root=ROOT, runtimeBase=BASE, expectedCommit=null}={}) {
  assert(SHA.test(runtimeBase), 'exact runtime base commit required');
  if (expectedCommit !== null) assert(SHA.test(expectedCommit), 'exact expected commit required');
  const commit=git(root,['rev-parse','HEAD']).stdout,tree=git(root,['rev-parse','HEAD^{tree}']).stdout;
  assert(SHA.test(commit)&&SHA.test(tree), 'invalid checkout identifiers');
  assert(expectedCommit===null||commit===expectedCommit,'checkout commit mismatch');
  assert.equal(git(root,['rev-parse',runtimeBase+'^{commit}']).stdout,runtimeBase,'runtime base not exact commit');
  // In the reusable candidate run, the curator supplies the expected immutable
  // runtime commit; this does not merge or modify any source checkout.
  const sourceMatchesBase=git(root,['diff','--quiet',runtimeBase,'HEAD','--',...SOURCE_PATHS],[0,1]).status===0;
  assert(sourceMatchesBase, 'runtime paths differ from selected immutable base');
  const trackedClean=git(root,['status','--porcelain','--untracked-files=normal']).stdout==='';
  assert(trackedClean,'checkout must be clean (write reports outside repository)');
  const packageCheck=checkReleasePackage({root});
  assert.equal(packageCheck.issues.length,0,'package checker rejected inventory');
  const packages={};
  for(const p of packageCheck.packages){
    const files={};let bytes=0;
    for(const file of PACKAGE_FILES){
      const absolute=path.join(root,'dist',p.target,...file.split('/'));
      const st=fs.lstatSync(absolute);
      assert(st.isFile()&&!st.isSymbolicLink(),'unexpected package entry');
      const data=fs.readFileSync(absolute);bytes+=data.length;files[file]={bytes:data.length,sha256:sha(data)};
    }
    const inventorySha256=sha(Object.entries(files).map(([name,value])=>`${value.sha256}  ${name}\n`).join(''));
    assert.equal(p.count,PACKAGE_FILES.length);assert.equal(bytes,p.bytes);assert.equal(inventorySha256,p.inventorySha256);
    packages[p.target]={count:p.count,bytes,inventorySha256,files};
  }
  return {schema:'t9-egress-runtime-binding-v1',commit,tree,runtimeBase,sourceMatchesBase,trackedClean,packages};
}
function validateBinding(before,after){
  const issues=[];
  for(const [which,value] of [['before',before],['after',after]]) {
    if(value?.schema!=='t9-egress-runtime-binding-v1'||!SHA.test(value.commit||'')||!SHA.test(value.tree||'')||!SHA.test(value.runtimeBase||'')||value.trackedClean!==true||value.sourceMatchesBase!==true)issues.push(`${which}:invalid-identity`);
    for(const target of ['firefox','chrome']){
      const p=value?.packages?.[target], keys=Object.keys(p?.files||{}).sort();
      if(p?.count!==PACKAGE_FILES.length||JSON.stringify(keys)!==JSON.stringify(PACKAGE_FILES)||!Number.isSafeInteger(p?.bytes)||p.bytes<0||!HASH.test(p?.inventorySha256||'')) {issues.push(`${which}:${target}:invalid-inventory`);continue;}
      if(keys.some(k=>!Number.isSafeInteger(p.files[k].bytes)||p.files[k].bytes<0||!HASH.test(p.files[k].sha256||''))) {issues.push(`${which}:${target}:invalid-file`);continue;}
      const computed=sha(keys.map(k=>`${p.files[k].sha256}  ${k}\n`).join(''));
      if(computed!==p.inventorySha256||keys.reduce((sum,k)=>sum+p.files[k].bytes,0)!==p.bytes)issues.push(`${which}:${target}:aggregate-mismatch`);
    }
  }
  if(before?.commit!==after?.commit||before?.tree!==after?.tree||before?.runtimeBase!==after?.runtimeBase)issues.push('checkout-identity-changed');
  for(const t of ['firefox','chrome']){
    const a=before?.packages?.[t], b=after?.packages?.[t];
    if(a?.inventorySha256!==b?.inventorySha256||a?.bytes!==b?.bytes||a?.count!==b?.count||PACKAGE_FILES.some(k=>a?.files?.[k]?.sha256!==b?.files?.[k]?.sha256||a?.files?.[k]?.bytes!==b?.files?.[k]?.bytes))issues.push(`${t}:runtime-bytes-changed`);
  }
  return {pass:issues.length===0,issues};
}
function main(args){
  const values={};for(const arg of args){const m=/^--(output|before|runtime-base|expected-commit)=(.+)$/.exec(arg);if(!m||values[m[1]])throw Error('invalid argument');values[m[1]]=m[2];}
  assert(values.output,'--output required');
  const output=path.resolve(values.output);assert(!output.startsWith(ROOT+path.sep),'output must be outside checkout');
  const result=snapshot({runtimeBase:values['runtime-base']||BASE,expectedCommit:values['expected-commit']||null});
  const comparison=values.before?validateBinding(JSON.parse(fs.readFileSync(values.before,'utf8')).binding,result):null;
  fs.writeFileSync(output,JSON.stringify({binding:result,comparison},null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify({commit:result.commit,tree:result.tree,inventory:Object.fromEntries(Object.entries(result.packages).map(([k,v])=>[k,v.inventorySha256])),comparison}));
  return comparison===null||comparison.pass?0:1;
}
if(require.main===module){try{process.exitCode=main(process.argv.slice(2));}catch(e){console.error('Runtime binding BLOCKED:',e.message);process.exitCode=2;}}
module.exports={BASE,snapshot,validateBinding,PACKAGE_FILES};
