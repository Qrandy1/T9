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
