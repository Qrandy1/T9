#!/usr/bin/env node
'use strict';

/* Independent, loopback-only browser audit. No production files or account data. */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const {execFileSync} = require('node:child_process');
const {chromium, firefox} = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const E2E = path.join(ROOT, 'tests/e2e');
const SETTINGS = {learningEnabled:false, learnOnUndo:false, adaptiveAutocorrect:false, autoCapitalize:false, popupLayout:'ghost'};
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};

function opt(flag, fallback) { const i = process.argv.indexOf(flag); return i === -1 ? fallback : process.argv[i+1]; }
function serve() {
  const server = http.createServer((req,res) => {
    const url = new URL(req.url,'http://127.0.0.1');
    const name = path.basename(url.pathname);
    if (!name || url.pathname === '/favicon.ico') {res.writeHead(204); return res.end();}
    const dirs = url.pathname.startsWith('/dist/') ? [path.join(E2E,'dist')] : [__dirname,path.join(E2E,'fixtures')];
    const file = dirs.map(dir => path.join(dir,name)).find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
    if (!file || !MIME[path.extname(file)]) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200,{'Content-Type':MIME[path.extname(file)],'Cache-Control':'no-store'});
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve,reject) => {
    server.once('error',reject); server.listen(0,'127.0.0.1',() => resolve({server,baseUrl:`http://127.0.0.1:${server.address().port}`}));
  });
}
async function ready(serviceWorker) {
  const deadline=Date.now()+60000;
  while (Date.now()<deadline) {
    try {
      if(await serviceWorker.evaluate(async () => {
        const idx = await ensureReady();
        if(idx.symSpellPromise) await idx.symSpellPromise;
        return idx.totalWords>100000;
      })) return;
    } catch { /* transient worker */ }
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw new Error('Dictionaries not ready');
}
function cleanError(err) { return String(err?.message || err).replace(/\x1b\[[0-9;]*m/g,'').replace(/\/tmp\/t9-editor-[^/\s]+/g,'<temp-profile>'); }
function runner(rows,browser,suite) {
  return async function runCase(editor,scenario,check) {
    try {
      const details=await check();
      const row={browser,suite,editor,scenario,outcome:'PASS',...details}; rows.push(row); console.log(JSON.stringify(row)); return row;
    } catch(err) {
      const row={browser,suite,editor,scenario,outcome:err?.skip?'SKIP':'FAIL',error:cleanError(err)};
      if(err?.actual!==undefined) row.actual=err.actual;
      if(err?.expected!==undefined) row.expected=err.expected;
      rows.push(row); console.log(JSON.stringify(row)); return row;
    }
  };
}
async function runSuites(context,baseUrl,browser,rows,selected) {
  // Playwright context owns only a disposable profile. Navigation to other hosts is denied.
  await context.route('http://**/*',route => {
    const url=new URL(route.request().url());
    return ['127.0.0.1','localhost','[::1]'].includes(url.hostname)?route.continue():route.abort();
  });
  await context.route('https://**/*',route=>route.abort());
  for(const [suite,file] of [['native','native-matrix.js'],['framework','framework-matrix.js']]) {
    if(selected!=='all'&&selected!==suite) continue;
    const fn=require(path.join(__dirname,file));
    const page=await context.newPage();
    const rowStart=rows.length;
    try {
      const result=await fn({context,baseUrl,page,browser,runCase:runner(rows,browser,suite)});
      if(Array.isArray(result)) for(const row of result) if(!rows.includes(row)) {
        const normalized = row.outcome==='SKIP' && row.actual==='not applicable to this editor' ? {...row,outcome:'N/A'} : row;
        rows.push({browser,suite,...normalized}); console.log(JSON.stringify({browser,suite,...normalized}));
      }
      if(rows.length===rowStart) throw new Error(`Suite returned no evidence: ${suite}`);
    } catch(err) { rows.push({browser,suite,editor:'*',scenario:'suite execution',outcome:'BLOCKED',error:cleanError(err)}); }
    finally {await page.close().catch(()=>{});}
  }
}
async function chromeRun(baseUrl,rows,selected) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'t9-editor-'));
  const extensionDir=path.join(ROOT,'dist/chrome');
  const args=[`--disable-extensions-except=${extensionDir}`,`--load-extension=${extensionDir}`,'--no-first-run','--no-default-browser-check'];
  if(!process.argv.includes('--headed')) args.unshift('--headless=new');
  let context;
  try {
    context=await chromium.launchPersistentContext(dir,{headless:false,args,...(process.env.T9_CHROMIUM_PATH?{executablePath:process.env.T9_CHROMIUM_PATH}:{})});
    const browserVersion=await context.newCDPSession(context.pages()[0]).then(session=>session.send('Browser.getVersion')).catch(()=>null);
    console.log('Chromium version:',JSON.stringify(browserVersion));
    let worker=context.serviceWorkers()[0];
    worker ||= await context.waitForEvent('serviceworker',{timeout:20000});
    await worker.evaluate(async settings=>{await chrome.storage.local.set(settings);},SETTINGS);
    await ready(worker);
    await runSuites(context,baseUrl,'Chromium',rows,selected);
  } finally { if(context) await context.close(); fs.rmSync(dir,{recursive:true,force:true}); }
}
async function ffRun(baseUrl,rows,selected) {
  const {withFirefoxSettings}=require(path.join(E2E,'firefox.js'));
  // Existing helper seeds settings and installs temporary add-on via WebDriver BiDi;
  // this copies only dist and does not change sources. Use the matching Playwright browser.
  await withFirefoxSettings(path.join(ROOT,'dist/firefox'),SETTINGS,context=>runSuites(context,baseUrl,'Firefox',rows,selected));
}
async function main() {
  const browser=opt('--browser','both'), selected=opt('--suite','all');
  if(!['both','chromium','firefox'].includes(browser)||!['all','native','framework'].includes(selected)) throw new Error('Usage: node run.js --browser both|chromium|firefox --suite all|native|framework [--out file.json]');
  const results={mode:'playwright-extension',baseCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).trim(),node:process.version,playwright:require('playwright/package.json').version,started:new Date().toISOString(),rows:[]};
  const row=results.rows;
  try {
    if(!process.argv.includes('--no-build')) {
      execFileSync(process.execPath,[path.join(ROOT,'build.js'),'all'],{cwd:ROOT,stdio:'inherit'});
      await require(path.join(E2E,'build_fixtures.js')).buildFixtures();
    }
    const {server,baseUrl}=await serve();
    try {
      for(const [key,name,execute] of [['chromium','Chromium',chromeRun],['firefox','Firefox',ffRun]]) {
        if(browser!=='both'&&browser!==key) continue;
        try {await execute(baseUrl,row,selected);}
        catch(err){ const detail={browser:name,editor:'*',scenario:'launch/readiness',outcome:'BLOCKED',error:cleanError(err)}; row.push(detail); console.error(JSON.stringify(detail)); }
      }
    } finally {await new Promise(resolve=>server.close(resolve));}
  } catch(err){row.push({browser:'*',editor:'*',scenario:'fixture build',outcome:'BLOCKED',error:cleanError(err)});}
  results.finished=new Date().toISOString();
  results.totals=Object.fromEntries(['PASS','FAIL','SKIP','BLOCKED','N/A'].map(outcome=>[outcome,row.filter(r=>r.outcome===outcome).length]));
  const out=opt('--out',null); if(out)fs.writeFileSync(out,JSON.stringify(results,null,2)+'\n');
  console.log(JSON.stringify(results.totals));
  process.exitCode = results.totals.FAIL ? 1 : results.totals.BLOCKED||results.totals.SKIP ? 2 : 0;
}
main().catch(err=>{console.error(err);process.exitCode=2;});
