'use strict';
// Final candidate-specific extra observations, separate from the 12/24/15
// inherited gates. Missing evidence is never promoted to a positive result.
const names=['normal','private'].flatMap(kind=>['static','transition'].map(mode=>`final-sensitive-${kind}-${mode}`));
function sensitive(report){
  const rows=Array.isArray(report?.finalSensitiveProbeRows)?report.finalSensitiveProbeRows:[];
  const mapped=names.map(name=>{
    const matching=rows.filter(r=>r?.name===name),r=matching[0],d=r?.detail;
    const detail=r?.status==='PASS'&&d?.exactNativeValue===true&&d?.noVisiblePopup===true&&d?.notInLocalStorage===true&&(!name.includes('-private-')||d.realPrivateContext===true)&&(!name.endsWith('-transition')||(d.positiveGhostBeforeTransition===true&&d.transitionCleared===true));
    return {name,status:matching.length===1&&detail?'PASS':matching.length===1&&r?.status==='FAIL'?'FAIL':'UNVERIFIED'};
  });
  return {pass:rows.length===names.length&&mapped.every(r=>r.status==='PASS'),count:mapped.filter(r=>r.status==='PASS').length,expected:names.length,rows:mapped};
}
function runtimeWorker(report){const r=report?.finalRuntimeWorkerCycle;
  const status=r?.status==='PASS'&&r.nativeStop===true&&r.stoppedVersion===true&&r.runningAfterStop===true&&r.wakeBeforeRequest===false&&r.statsOk===true&&r.manualPreserved===true&&r.normalRetention===true?'PASS':r?.status==='FAIL'?'FAIL':'UNVERIFIED';
  return {status,forced:true,naturalIdleNotProven:true};
}
function activeConfig(report){
  const required=[['main','startup',15],['main','session-vocabulary',2],['main','restart-preparation',15],['restart','startup',15]];
  const rows=Array.isArray(report?.scenarios)?report.scenarios:[];
  const results=required.map(([phase,name,count])=>{const found=rows.filter(r=>r.phase===phase&&r.name===name),p=found[0]?.detail?.activeConfig;return {phase,name,pass:found.length===1&&found[0].status==='PASS'&&p?.available===true&&p.checkedSettings===count&&p.activeMatched===true&&p.persistedMatched===true};});
  return {pass:results.every(r=>r.pass),count:results.filter(r=>r.pass).length,expected:results.length,rows:results};
}
function addCandidateSupplement(result,{firefox,chrome}){
  const supplemental={};const reasons=[...result.reasons];
  if(firefox){const ff=sensitive(firefox);supplemental.Firefox={sensitive:ff,activeConfig:{available:false,reason:'Firefox hook unavailable; existing functional/storage checks remain'}};if(!ff.pass)reasons.push({scope:'Firefox',code:'candidate-sensitive-supplement-incomplete'});}
  if(chrome){const c=sensitive(chrome),w=runtimeWorker(chrome),v=activeConfig(chrome);supplemental.Chromium={sensitive:c,runtimeWorker:w,activeConfig:v};if(!v.pass)reasons.push({scope:'Chromium',code:'candidate-active-config-incomplete'});if(!c.pass)reasons.push({scope:'Chromium',code:'candidate-sensitive-supplement-incomplete'});if(w.status!=='PASS')reasons.push({scope:'Chromium',code:'candidate-runtime-forced-worker-incomplete'});}
  return {...result,status:result.status==='PASS'&&reasons.length?'PARTIAL':result.status,reasons,supplemental};
}
module.exports={sensitive,runtimeWorker,activeConfig,addCandidateSupplement};
