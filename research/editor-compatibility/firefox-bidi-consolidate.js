#!/usr/bin/env node
'use strict';
// Aggregate actual evidence without discarding exploratory failures. The
// corrected warm run has a different rapid-stale oracle and explicit engine
// readiness, so preserve both. No-extension controls never increase passes.
const fs=require('node:fs');
const path=require('node:path');
const dir=process.argv[2]||path.join(__dirname,'results');
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
const initial=read('firefox-bidi-native.json');
const warm=read('firefox-bidi-native-warm-retries.json');
const edc=read('firefox-bidi-edc03-rerun.json');
const controls=read('firefox-bidi-native-controls.json');
const baselineTyping=read('firefox-bidi-native-baseline-typing.json');
const historyFile='firefox-bidi-native-ce-history-retry.json';
const history=fs.existsSync(path.join(dir,historyFile))?read(historyFile):null;
if(history&&(!history.finished||history.rows.length!==1||history.rows[0].case!=='contenteditable/ghost-accept-history'))throw Error('Rich CE native selection retry incomplete or mismatched');
if(initial.rows.length!==75||!warm.finished||warm.rows.length!==21||edc.rows.length!==1||controls.rows.length!==2||baselineTyping.rows.length!==5)
  throw Error('Expected complete initial (75), warm retries (21), EDC03 (1), native controls (2), and baseline typing (5) evidence files');
const retries=new Map([...warm.rows,...edc.rows].map(row=>[row.case,row]));
if(retries.size!==22)throw Error('Missing or duplicated retry rows');
const rows=initial.rows.map(row=>{
  const warmRetry=retries.get(row.case);
  const historyRetry=row.case==='contenteditable/ghost-accept-history'?history?.rows[0]:null;
  const retry=historyRetry||warmRetry;
  if(row.outcome==='FAIL'&&!retry)throw Error('Initial failing row missing retry: '+row.case);
  let interpretation;
  if(historyRetry?.outcome==='PASS')interpretation='Actual T9 Firefox Ghost acceptance, exact Undo token-selection restoration matching no-extension native control, and exact Redo all verified. Earlier strict collapsed-caret mismatch retained in initialEvidence/warmEvidence.';
  else if(row.outcome==='FAIL'&&retry?.outcome==='PASS')interpretation='Warm corrected retry passed; original cold/oracle mismatch retained in initialEvidence, not treated as an established defect.';
  else if(row.case==='input/controlled-formatter-space'&&retry?.outcome==='FAIL')interpretation='Confirmed extension regression EDC-03; two real Firefox runs duplicate delimiter, no-extension formatter control retains one Space.';
  else if(row.case==='contenteditable/ghost-accept-history'&&retry?.outcome==='FAIL'&&JSON.stringify(retry.actual?.observed?.selection)==='[6,11]'&&retry.actual?.observed?.text==='alpha прогр')interpretation='Undo text restored. Native Firefox execCommand no-extension control restores selection [6,11] too. Strict collapsed-caret assertion fails, not proof of a T9 data-loss defect; this row did not reach Redo.';
  else if(row.outcome==='FAIL'&&retry?.outcome==='FAIL')interpretation='Repeated warm assertion mismatch; inspect both observations and controls before classifying a product defect.';
  else if(row.outcome==='SKIP')interpretation='Native Chromium CDP IME interface unavailable in Firefox; not scored as a pass.';
  else if(row.outcome==='N/A')interpretation='Scenario not applicable to this editor.';
  return {...(retry||row),source:historyRetry?'warm native-selection baseline-informed retry':retry?'warm retry':'initial actual browser run',...(interpretation?{interpretation}:{}),...(retry?{initialEvidence:{outcome:row.outcome,expected:row.expected,actual:row.actual}}:{}),...(historyRetry?{warmEvidence:{outcome:warmRetry.outcome,expected:warmRetry.expected,actual:warmRetry.actual}}:{})};
});
const totals=Object.fromEntries(['PASS','FAIL','SKIP','N/A','BLOCKED'].map(key=>[key,rows.filter(r=>r.outcome===key).length]));
const result={kind:'Consolidated actual Firefox ESR native editor matrix with retained rerun evidence',baseCommit:initial.baseCommit,initialTotals:initial.totals,warmRetryTotals:warm.totals,edc03RetryTotals:edc.totals,...(history?{richHistoryRetryTotals:history.totals}:{}),totals,notes:['The latest warm retry verdict supersedes only the matched initial failed case; all initial mismatch details remain embedded and in the original result file.','Warm retries verify both active extension background settings and loaded dictionary. WebDriver insertText is trusted sequential key input, not Playwright bulk insertion.','No-extension control evidence is not included in extension pass counts.'],controlFiles:['firefox-bidi-native-controls.json','firefox-bidi-native-baseline-typing.json'],rows};
fs.writeFileSync(path.join(dir,'firefox-bidi-native-consolidated.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({initial:initial.totals,warm:warm.totals,consolidated:totals}));
