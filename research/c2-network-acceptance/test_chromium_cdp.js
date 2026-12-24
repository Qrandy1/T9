'use strict';
// Unit tests of attribution/correlation/re-attachment logic. These do not
// substitute for the real browser acceptance run.
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {setTimeout:wait}=require('node:timers/promises');
const {schemeGroup,sourceFor,categoryFor,extensionOrigin,initiatorExtensionIds,startChromiumCDP}=require('./chromium_cdp');
const {keyboardKey,aggregateCDP,browserArgs}=require('./chromium_network');
const id='abcdefghijklmnopabcdefghijklmnop';
const row=(v={})=>({type:'page',destination:'external',targetExt:null,documentExt:null,initiatorExt:[],browserUI:false,fixturePage:false,...v});
test('local schemes distinguished, unrecognized protocols unknown',()=>{
  assert.equal(schemeGroup('chrome-extension://'+id+'/x'),'packaged-resource');
  assert.equal(schemeGroup('http://127.0.0.1:123/'),'loopback');
  assert.equal(schemeGroup('wss://example.test/'),'external');
  assert.equal(schemeGroup('blob:foo'),'local-internal');
  assert.equal(schemeGroup('myproto:x'),'unknown');
  assert.equal(extensionOrigin('https://'+id+'/x'),null);
});
test('worker, options, extension iframe and content attribution requires exact id',()=>{
  assert.equal(sourceFor(row({type:'service_worker',targetExt:id}),id),'extension-worker');
  assert.equal(sourceFor(row({targetExt:id}),id),'extension-page');
  assert.equal(sourceFor(row({type:'iframe',targetExt:id}),id),'extension-iframe');
  assert.equal(sourceFor(row({documentExt:id,fixturePage:true}),id),'extension-iframe');
  assert.equal(sourceFor(row({initiatorExt:[id],fixturePage:true}),id),'extension-content');
  assert.equal(categoryFor(row({targetExt:'p'.repeat(32)}),id),'external-unknown');
});
test('ordinary target alone does not establish external initiator',()=>{
  assert.equal(sourceFor(row({fixturePage:true}),id),'ordinary-page');
  assert.equal(categoryFor(row({fixturePage:true}),id),'external-unknown');
  assert.equal(categoryFor(row({browserUI:true}),id),'external-browser');
  assert.equal(categoryFor(row({browserUI:true,initiatorExt:[id]}),id),'external-extension');
});
test('initiator stack extension evidence walks parents',()=>{
  const url='chrome-extension://'+id+'/content.js';
  assert.deepEqual(initiatorExtensionIds({stack:{callFrames:[{url:'https://example.test/'}],parent:{callFrames:[{url}]}}}),[id]);
});
test('private input keyboard preserves native modifiers and space',()=>{
  assert.equal(keyboardKey('Control+a').modifiers,2);
  assert.equal(keyboardKey('Control+a').text,undefined);
  assert.equal(keyboardKey('Space').key,' ');
  assert.equal(keyboardKey('Space').text,' ');
  assert.equal(keyboardKey('Tab').windowsVirtualKeyCode,9);
});
test('proxy containment flags and separate extension launch',()=>{
  const args=browserArgs({proxyURL:'http://127.0.0.1:123'},'temporary extension');
  assert(args.includes('--proxy-bypass-list=<-loopback>'));assert(args.includes('--proxy-server=http://127.0.0.1:123'));
  assert(args.includes('--disable-quic'));assert(args.includes('--load-extension=temporary extension'));
  assert(browserArgs({proxyURL:'http://127.0.0.1:123'},null).includes('--disable-extensions'));
});
test('CDP counts aggregate by phase without hiding unknown',()=>{
  const r=aggregateCDP([{counts:{'a/external-unknown/x':1},control:{x:{events:1,sources:{'extension-page':1},targetTypes:{page:1},phaseSources:{'before/extension-page':1}}}},
    {counts:{'a/external-unknown/x':2},control:{x:{events:1,sources:{'extension-worker':1},targetTypes:{service_worker:1},phaseSources:{'after/extension-worker':1}}}}]);
  assert.equal(r.counts['a/external-unknown/x'],3);assert.equal(r.control.x.events,2);
  assert.deepEqual(r.control.x.phaseSources,{'before/extension-page':1,'after/extension-worker':1});
});
test('target observer receives actual non-OPTIONS controls and reattaches after detach', async()=>{
  const root=new EventEmitter();let seq=0,active,phase='controls-before';
  const info={targetId:'w',type:'service_worker',url:'chrome-extension://'+id+'/background.js'};
  const emit=(sid,msg)=>root.emit('Target.receivedMessageFromTarget',{sessionId:sid,message:JSON.stringify(msg)});
  root.send=async(method,p)=>{
    if(method==='Target.getTargets')return {targetInfos:[info]};
    if(method==='Target.attachToTarget'){
      active='session-'+(++seq);root.emit('Target.attachedToTarget',{sessionId:active,targetInfo:info});return {sessionId:active};
    }
    if(method==='Target.sendMessageToTarget'){const m=JSON.parse(p.message);queueMicrotask(()=>emit(p.sessionId,{id:m.id,result:{}}));}
    return {};
  };
  root.detach=async()=>{};
  const controlURL='http://127.0.0.1:123/unique';
  const observer=await startChromiumCDP({browser:()=>({newBrowserCDPSession:async()=>root})},
    {keyForUrl:()=>null},{phase:()=>phase,controlURLs:new Map([[controlURL,'before-worker']]),fixtureOrigins:[]});
  try{
    observer.setExtensionId(id);await observer.waitTarget(t=>t.targetId==='w','mock worker',2000);
    const fire=(verb,requestId)=>emit(active,{method:'Network.requestWillBeSent',params:{requestId,request:{url:controlURL,method:verb},timestamp:Date.now()}});
    fire('OPTIONS','preflight');assert.equal(observer.report().control['before-worker'],undefined);
    fire('GET','control');assert.equal(observer.report().control['before-worker'].phaseSources['controls-before/extension-worker'],1);
    root.emit('Target.detachedFromTarget',{sessionId:active});
    phase='controls-after';
    await untilForTest(()=>seq>1);
    await observer.waitTarget(t=>t.targetId==='w','reattached mock worker',2000);
    fire('GET','new-generation');assert.equal(observer.report().control['before-worker'].phaseSources['controls-after/extension-worker'],1);
    assert(observer.report().detachments.service_worker>0);
  }finally{await observer.close();}
});
async function untilForTest(fn){const end=Date.now()+2000;while(Date.now()<end){if(fn())return;await wait(30);}throw Error('mock recovery timeout');}
const {until}=require('./chromium_network');
const {parseNetLog}=require('./chromium_netlog');
test('wait predicate accepts synchronous and Promise results',async()=>{
  assert.equal(await until(()=>true,'sync',200),true);
  assert.deepEqual(await until(async()=>({ready:true}),'async',200),{ready:true});
  await assert.rejects(until(()=>false,'false',20),/Timed out: false/);
});
test('NetLog unique dependency chain and one-to-one time+destination yields explicit source, while absent origin stays unknown',()=>{
  const names={URL_REQUEST_START_JOB:1,REQUEST_ALIVE:2,HTTP_TRANSACTION_SEND_TUNNEL_HEADERS:3,BOUND:4};
  const source=(id,type)=>({id,type});
  const data={constants:{logEventTypes:names,timeTickOffset:'10000'},events:[
    {type:2,source:source(1,1),time:'1',params:{traffic_annotation:123}},
    {type:1,source:source(1,1),time:'2',params:{url:'https://synthetic.invalid/path',initiator:'chrome://settings',method:'GET'}},
    {type:4,source:source(2,2),time:'3',params:{source_dependency:source(1,1)}},
    {type:3,source:source(2,2),time:'4',params:{line:'CONNECT synthetic.invalid:443 HTTP/1.1'}},
    {type:1,source:source(3,1),time:'5',params:{url:'https://synthetic.invalid/other',method:'GET'}},
    {type:1,source:source(4,1),time:'6',params:{url:'http://127.0.0.1:123/unique',method:'GET',initiator:'chrome-extension://'+id}},
  ]};
  const report=parseNetLog(data,{observer:{keyForUrl:u=>new URL(u).host==='synthetic.invalid'? 'test-key':'other'},extensionId:id,
    controlURLs:new Map([['http://127.0.0.1:123/unique','worker']]),launchMs:10000,stopMs:10100,observerOriginMs:10000,
    proxyEvents:[{seq:91,transport:'connect',destinationKey:'test-key',elapsedMs:4},
      {seq:92,transport:'http-proxy',matchedControl:'worker',method:'GET',elapsedMs:6}]});
  assert.equal(report.controls.worker.sources['extension-origin'],1);
  assert.equal(report.controls.worker.calibratedProxyReceipts,1);
  assert.equal(report.externalRequests['unknown/test-key/no-annotation'],1);
  assert.deepEqual(report.linkedProxyEvents,[{proxyEventId:91,source:'browser-ui-origin',destinationKey:'test-key',annotation:123,explicitDependency:true}]);
  assert(!JSON.stringify(report).includes('synthetic.invalid'));
  // An unrelated request to the same host is not used as source evidence.
  const unlinked=structuredClone(data);unlinked.events.splice(2,1);
  const x=parseNetLog(unlinked,{observer:{keyForUrl:()=> 'test-key'},extensionId:id,controlURLs:new Map(),launchMs:10000,stopMs:10100,observerOriginMs:10000,
    proxyEvents:[{seq:91,transport:'connect',destinationKey:'test-key',elapsedMs:4}]});
  assert.equal(x.linkedProxyEvents.length,0);assert.equal(x.ambiguousTunnelEvents,1);
});
