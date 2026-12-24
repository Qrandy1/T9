'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const {createProfileEnv, loadSources} = require('./test_profile_privacy_rollback');
const {accepted, choose} = require('./helpers/disclosure');
const sources = loadSources(process.argv[2] || path.resolve(__dirname,'..'));
const make = data => createProfileEnv(sources, data, {pending:true});
const web = {url:'https://example.test/',tab:{id:4}};
const own = {url:'chrome-extension://test-ext-id/options.html#disclosure'};
const state = {type:'T9_DISCLOSURE_STATE'};
const query = {type:'T9_QUERY',prefix:'zzsynthetic'};

test('absence, mismatched preferences, partial or unsupported receipts never reach the engine',async()=>{
  const valid = accepted();
  const decision = valid.privacyDisclosureDecision;
  for (const data of [{}, {enabled:true,storeOriginalWords:true}, {...valid,storeOriginalWords:false},
    {...valid,privacyDisclosureCommit:''}, {...valid,privacyDisclosureCommit:crypto.randomUUID()},
    ...[{revision:0},{revision:2},{schema:2},{mode:'yes'},{privateWindows:1},{page:null},{extra:true}]
      .map(patch=>({...valid,privacyDisclosureDecision:{...decision,...patch}}))]) {
    const env = make(data);
    assert.equal((await env.sendFrom(web,state)).active,false);
    for (const type of vm.runInContext('[...EDITOR_TYPES]',env.bgCtx)) {
      const result = await env.sendFrom(web,{...query,type});
      assert.equal(result.reason,'disclosure_required',type);
    }
    assert(vm.runInContext('!indexPromise && !userDataReadyPromise',env.bgCtx));
    assert.deepEqual(env.storageData,data);
  }
});

test('only top-level options can grant, private processing needs a separate opt-in',async()=>{
  const env = make({enabled:false,storeOriginalWords:true,disabledSites:['example.test']});
  for (const sender of [web,{}, {...own,frameId:2},{...own,tab:{incognito:true}},
    {url:own.url.replace('options','popup')},{url:own.url.replace('options','privacy-display')}]) {
    assert.equal((await env.sendFrom(sender,choose('personal'))).reason,'forbidden_sender');
  }
  assert(!(await env.sendOptions({type:'T9_WORD_STORAGE_POLICY',storeOriginalWords:true})).ok);
  const a = await env.sendFrom(own,{...choose('basic'),privateWindows:false,page:false});
  assert(a.ok && a.active && !a.page);
  assert(!env.storageData.enabled);
  assert.deepEqual(env.storageData.disabledSites,['example.test']);
  const privateTab={...web,tab:{id:2,incognito:true}};
  assert(!(await env.sendFrom(privateTab,state)).active);
  assert.equal((await env.sendFrom(privateTab,query)).reason,'disclosure_required');
  const b = await env.sendOptions(choose('personal',a.token));
  assert(b.ok && b.token !== a.token);
  assert((await env.sendFrom(privateTab,state)).active);
  assert.equal((await env.sendFrom(web,{...query,disclosureToken:a.token})).reason,'disclosure_required');
  assert(!(await env.sendOptions(choose('basic',a.token))).ok);
  assert.equal((await env.sendOptions(state)).token,b.token);
});

test('pending check, worker death, settings change and duplicate submit cannot publish a stage',async()=>{
  const env=make({});
  const local=env.bgCtx.chrome.storage.local;
  const set=local.set;
  let release, staged;
  const pause = new Promise(resolve=>{staged=resolve;});
  local.set=(patch,cb)=>{
    if (!patch.privacyDisclosureDecision) return set(patch,cb);
    set(patch,()=>{release=cb;staged();});
  };
  const writer=env.sendOptions(choose('personal'));
  await pause;
  const restarted=make(env.storageData);
  assert.equal((await restarted.sendFrom(web,query)).reason,'disclosure_required');
  assert.equal((await env.sendOptions(choose('basic'))).reason,'profile_maintenance');
  await env.optionsClient.storage.local.set({enabled:false});
  release();
  assert(!(await writer).ok);
  assert(!(await env.sendOptions(state)).active);
  assert.equal(env.storageData.enabled,false);
  local.set=set;
  assert((await env.sendOptions(choose('basic'))).ok);
});

test('revoke while ensureReady is pending discards old work and clears query scratch',async()=>{
  const env=make(accepted());
  const {token}=await env.sendOptions(state);
  let release, entered;
  const ready=new Promise(r=>{entered=r;});
  env.bgCtx.ensureReady=()=>new Promise(resolve=>{release=resolve;entered();});
  const pending=env.sendFrom(web,query);
  await ready;
  const stop=env.sendOptions(choose('later',token));
  release({});
  assert(!(await pending).ok);
  assert.equal((await stop).mode,'later');
  assert.equal((await make(env.storageData).sendFrom(web,state)).active,false);
  assert(vm.runInContext('queryCache.getStats().hits === 0 && !learningActionLedger.size',env.bgCtx));
});
