#!/usr/bin/env node
'use strict';

// Standalone stock Firefox ESR runner; uses the same native/framework matrix
// modules, with real WebDriver BiDi instead of Playwright's patched Firefox.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {execFileSync} = require('node:child_process');
const {launchFirefoxBiDi} = require('./firefox-bidi-adapter');
const ROOT = path.resolve(__dirname, '../..');
const E2E = path.join(ROOT, 'tests/e2e');
const SETTINGS = {
  learningEnabled: false, learnOnUndo: false, adaptiveAutocorrect: false,
  autoCapitalize: false, popupLayout: 'ghost'
};
const OUTCOMES = ['PASS', 'FAIL', 'SKIP', 'N/A', 'BLOCKED'];
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};

function arg(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i < 0 ? fallback : process.argv[i+1];
}
async function serve() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const name = path.basename(u.pathname);
    if (!name || name === 'favicon.ico') { res.writeHead(204); return res.end(); }
    const dirs = u.pathname.startsWith('/dist/') ? [path.join(E2E,'dist')] : [__dirname, path.join(E2E,'fixtures')];
    const file = dirs.map(d => path.join(d,name)).find(p => fs.existsSync(p) && fs.statSync(p).isFile());
    if (!file || !MIME[path.extname(file)]) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, {'Content-Type':MIME[path.extname(file)], 'Cache-Control':'no-store'});
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {server, baseUrl:`http://127.0.0.1:${server.address().port}`};
}
function classify(original) {
  if (original.outcome === 'SKIP' && original.actual === 'not applicable to this editor') {
    return {...original, outcome:'N/A'};
  }
  return original;
}
async function main() {
  const executable = process.env.T9_FIREFOX_ESR_PATH;
  if (!executable) throw Error('Set T9_FIREFOX_ESR_PATH to a Firefox ESR executable with native BiDi webExtension.install support.');
  const suite = arg('--suite','all');
  const out = arg('--out',null);
  const baseline = process.argv.includes('--baseline');
  const include = arg('--include',null);
  const selected = include ? new RegExp(include,'i') : null;
  if (!['native','framework','all'].includes(suite)) throw Error('Invalid --suite');
  if (baseline && suite !== 'framework' && !process.env.T9_NATIVE_CASE) {
    throw Error('For native no-extension controls, set T9_NATIVE_CASE to a non-Ghost scenario; do not score extension-dependent cases against a no-extension baseline.');
  }
  const rows = [];
  const results = {
    baseCommit: execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).trim(),
    node:process.version, started:new Date().toISOString(), metadata:{}, baseline, include,
    nativeFilter:{editor:process.env.T9_NATIVE_EDITOR||null, scenario:process.env.T9_NATIVE_CASE||null, editorRegex:process.env.T9_NATIVE_EDITOR_REGEX||null, scenarioRegex:process.env.T9_NATIVE_CASE_REGEX||null, warmupMs:Number(process.env.T9_NATIVE_WARMUP_MS??1200)},
    status:'RUNNING', rows
  };
  let browser, server;
  function persist() {
    results.totals = Object.fromEntries(OUTCOMES.map(x => [x, rows.filter(r=>r.outcome===x).length]));
    if (out) fs.writeFileSync(out, JSON.stringify(results,null,2)+'\n');
  }
  function add(row) {
    const result = classify(row);
    rows.push(result);
    console.log(JSON.stringify(result));
    persist();
  }
  try {
    if (!process.argv.includes('--no-build')) {
      execFileSync(process.execPath,[path.join(ROOT,'build.js'),'all'],{cwd:ROOT,stdio:'inherit'});
      await require(path.join(E2E,'build_fixtures.js')).buildFixtures();
    }
    const served = await serve();
    server = served.server;
    browser = await launchFirefoxBiDi({
      executable, extensionDir:baseline ? null : path.join(ROOT,'dist/firefox'), settings:SETTINGS
    });
    results.metadata = browser.metadata;
    console.log(JSON.stringify(results.metadata));
    persist();
    if (suite === 'all' || suite === 'native') {
      const native = await require('./native-matrix')({context:browser.context,baseUrl:served.baseUrl,baseline,
        onRow:row=>add({browser:'Firefox ESR BiDi',suite:'native',...row})});
      // Older versions of the native module returned arrays only.
      if (!rows.length) for (const row of native) add({browser:'Firefox ESR BiDi',suite:'native',...row});
    }
    if (suite === 'all' || suite === 'framework') {
      await require('./framework-matrix')({context:browser.context,baseUrl:served.baseUrl,browser:'Firefox ESR BiDi',
        runCase:async(editor,scenario,check)=>{
          if (selected && !selected.test(editor+'/'+scenario)) return;
          try {
            const result = await check();
            add({browser:'Firefox ESR BiDi',suite:'framework',editor,scenario,outcome:'PASS',...result});
          } catch (e) {
            add({browser:'Firefox ESR BiDi',suite:'framework',editor,scenario,outcome:e.skip?'SKIP':'FAIL',error:String(e.message||e),
              ...(e.expected!==undefined?{expected:e.expected}:{}), ...(e.actual!==undefined?{actual:e.actual}:{})});
          }
        }
      });
    }
    if (!rows.length) throw Error('No matching scenarios produced evidence');
  } catch (e) {
    add({browser:'Firefox ESR BiDi',suite,editor:'*',scenario:'launch/readiness or suite execution',outcome:'BLOCKED',error:String(e.message||e)});
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise(resolve=>server.close(resolve));
    results.finished = new Date().toISOString();
    results.status = 'FINISHED';
    persist();
    console.log(JSON.stringify(results.totals));
    // Any assertion failure is higher priority than incomplete coverage; N/A
    // is not a failure or blocked scenario.
    process.exitCode = results.totals.FAIL ? 1 : results.totals.BLOCKED || results.totals.SKIP ? 2 : 0;
  }
}
main().catch(e=>{console.error(e);process.exitCode=2;});
