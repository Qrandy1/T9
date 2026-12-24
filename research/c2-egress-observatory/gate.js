'use strict';
// Evidence gate for the bounded observatory, NOT a global Privacy Policy proof.
// Independent counters are not summed: proxy, HTTP channel, CDP, NetLog and OS
// event multiplicities differ. Normalize only with explicit source linkage.
const {MAIN,RESTART,NA}=require('./differential');
const BROWSERS=['Firefox','Chromium'];
const SOURCES=['page','background','options','content','frame','renderer'];
const GENERATIONS=['before','after'];
const EXPECTED_ROWS=new Map([['main',MAIN],['restart',RESTART]].flatMap(([phase,names])=>names.map(name=>[`${phase}/${name}`,name])));
const expectedControls=new Set(GENERATIONS.flatMap(g=>SOURCES.map(s=>`${g}/${s}`)));
const SHA=/^[0-9a-f]{64}$/; const GIT_SHA=/^[0-9a-f]{40}$/;
const count=x=>Number.isSafeInteger(x)&&x>=0;
function evaluateGate({runtimeBinding,lanes}={}){
  const reasons=[];let adverseEvidence=false;const matrix={};
  function issue(scope,code){reasons.push({scope,code});}
  const binding=runtimeBinding||{};
  if(binding.valid!==true||binding.unchanged!==true||!GIT_SHA.test(binding.commit||'')||!GIT_SHA.test(binding.tree||''))issue('binding','invalid-or-unverified-runtime-binding');
  const fs=Array.isArray(binding.files)?binding.files:[];
  const unique=new Set();let malformed=0;
  for(const f of fs){if(typeof f?.path!=='string'||!f.path||f.path.includes('\\')||f.path.split('/').some(v=>!v||v==='.'||v==='..')||!SHA.test(f.sha256||'')||!count(f.bytes)||unique.has(f.path))malformed++;else unique.add(f.path);}
  const expected=binding.expectedFiles??52;
  if(!count(expected)||expected<2||fs.length!==expected||malformed||!fs.some(f=>/^chrome\//.test(f?.path||''))||!fs.some(f=>/^firefox\//.test(f?.path||'')))issue('binding','missing-or-invalid-file-inventory');
  const bindingOK=!reasons.length;
  const byBrowser=new Map();
  for(const lane of Array.isArray(lanes)?lanes:[]){
    if(!BROWSERS.includes(lane?.browser)||byBrowser.has(lane.browser)){issue('lanes','unknown-or-duplicate-browser-lane');continue;}byBrowser.set(lane.browser,lane);
  }
  let started=0;
  for(const browser of BROWSERS){
    const lane=byBrowser.get(browser);if(!lane){issue(browser,'browser-lane-missing');continue;}
    if(lane.started!==true)issue(browser,'browser-start-not-established');else started++;
    const controlMap=new Map();let malformedControl=0;
    for(const c of Array.isArray(lane.controls)?lane.controls:[]){const key=`${c?.generation}/${c?.source}`;if(!expectedControls.has(key)||controlMap.has(key)){malformedControl++;continue;}controlMap.set(key,c.linked===true);}
    const provedControls=[...controlMap.values()].filter(Boolean).length;
    if(provedControls!==12||malformedControl||controlMap.size!==12)issue(browser,'missing-failed-or-duplicate-source-controls');
    function rowsOf(input,baseline){const seen=new Set();let success=0,na=0,bad=0;
      for(const row of Array.isArray(input)?input:[]){const key=`${row?.phase}/${row?.name}`;
        if(!EXPECTED_ROWS.has(key)||seen.has(key)){bad++;continue;}seen.add(key);
        if(baseline&&NA.has(row.name)){if(row.status==='N/A'&&row.comparison==='extension-only')na++;else bad++;}
        else if(row.status==='PASS'&&(!baseline||row.comparison===(row.name==='startup'||row.name==='restart-persisted'?'browser-analogue':'matched-input')))success++;else bad++;
      }
      if(seen.size!==24||bad||(baseline?success!==15||na!==9:success!==24))issue(browser,baseline?'baseline-rows-incomplete-or-misclassified':'runtime-rows-incomplete-or-failed');
      return {pass:success,notApplicable:na,unverified:24-success-na,invalidOrFailed:bad};}
    const runtimeRows=rowsOf(lane.runtimeRows,false),baselineRows=rowsOf(lane.baselineRows,true);
    const net=lane.network||{},os=lane.os||{};
    function numberChecks(obj,fields,scope){for(const key of fields){if(!count(obj[key]))issue(browser,`${scope}-${key}-missing-or-invalid`);else if(obj[key]>0)issue(browser,`${scope}-${key}-nonzero`);}}
    const netFields=['t9External','unattributed','unparsed','markerHits','lost'];
    numberChecks(net,netFields,'network');
    if(count(net.t9External)&&net.t9External>0||count(net.markerHits)&&net.markerHits>0)adverseEvidence=true;
    for(const key of ['preAttachCovered','postWorkerCovered'])if(net[key]!==true)issue(browser,`network-${key}-not-proven`);
    if(os.status!=='PASS')issue(browser,'os-event-coverage-not-pass');
    const osChecks=['ownedTreeVerified','launchThroughShutdown','tcp','udp','dns','directBypass','bgBypass'];
    for(const key of osChecks)if(os[key]!==true)issue(browser,`os-${key}-not-proven`);
    numberChecks(os,['lost','unknown','unparsed'],'os');
    matrix[browser]={started:lane.started===true,controls:{proved:provedControls,expected:12,invalid:malformedControl},runtimeRows,baselineRows,
      network:Object.fromEntries([...netFields.map(key=>[key,count(net[key])?net[key]:null]),...['preAttachCovered','postWorkerCovered'].map(key=>[key,typeof net[key]==='boolean'?net[key]:null])]),
      os:Object.fromEntries([['status',['PASS','PARTIAL','BLOCKED'].includes(os.status)?os.status:null],...osChecks.map(key=>[key,typeof os[key]==='boolean'?os[key]:null]),...['lost','unknown','unparsed'].map(key=>[key,count(os[key])?os[key]:null])])};
  }
  return {schema:'t9-c2-egress-bounded-gate-v1',status:!started||!bindingOK?'BLOCKED':reasons.length?'PARTIAL':'PASS',adverseEvidence,
    scope:'Bounded calibrated observatory only, not an unrestricted egress/privacy or legal claim. Unknowns retained by layer.',
    binding:{verified:bindingOK,commit:GIT_SHA.test(binding.commit||'')?binding.commit:null,tree:GIT_SHA.test(binding.tree||'')?binding.tree:null,fileCount:fs.length},matrix,reasons};
}
module.exports={evaluateGate,SOURCES,GENERATIONS,EXPECTED_ROWS};
