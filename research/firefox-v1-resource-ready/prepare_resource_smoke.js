#!/usr/bin/env node
'use strict';
// Usage: node prepare_resource_smoke.js LEGACY_DIST CANDIDATE_CHECKOUT DEST
// Runs the actual generator/build only inside isolated fixture copies, never replaces release git resources.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),child=require('node:child_process');
const {generate}=require('./generate_resource_fixture');
const [legacy,candidate,dest]=process.argv.slice(2).map(p=>path.resolve(p));assert(!fs.existsSync(dest),'destination must not exist');fs.mkdirSync(dest,{recursive:true});
const versions={legacy:'0.9.9',a:'1.0.0',b:'1.0.1',c:'1.0.2'};const files=['manifest.json','languages.js','settings.js','engine.js','emoji.js','background.js','content.js','popup.html','popup.css','popup.js','options.html','options.css','options.js','privacy-display.html','privacy-display.js'];
function stampManifest(dir,version){const p=path.join(dir,'manifest.json'),m=JSON.parse(fs.readFileSync(p));m.version=version;fs.writeFileSync(p,JSON.stringify(m,null,2)+'\n');}
const old=path.join(dest,'legacy');fs.mkdirSync(old);for(const f of files)fs.copyFileSync(path.join(legacy,f),path.join(old,f));fs.cpSync(path.join(legacy,'icons'),path.join(old,'icons'),{recursive:true});generate(path.join(old,'data'),1);stampManifest(old,versions.legacy);
for(const [id,variant] of [['a',1],['b',2],['c',3]]){
  const root=path.join(dest,'build-'+id);fs.mkdirSync(root);for(const f of [...files,'build.js'])fs.copyFileSync(path.join(candidate,f),path.join(root,f));fs.cpSync(path.join(candidate,'src'),path.join(root,'src'),{recursive:true});fs.cpSync(path.join(candidate,'icons'),path.join(root,'icons'),{recursive:true});generate(path.join(root,'data'),variant);stampManifest(root,versions[id]);
  child.execFileSync(process.execPath,['build.js','firefox'],{cwd:root,stdio:'inherit',env:{...process.env,NODE_PATH:path.join(candidate,'node_modules')}});fs.renameSync(path.join(root,'dist','firefox'),path.join(dest,id));
}
