'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const http=require('node:http'),net=require('node:net');
const {setTimeout:wait}=require('node:timers/promises');
const {startObserver,tupleKey,canonicalIP,classifyConnection}=require('./observer');
const {endpoint,parseSocketNetLog,browserAnnotation,readAndRemoveNetLog}=require('./chromium_socket_netlog');
const {browserArgs,freshWorkerInstance}=require('./chromium_network');
const K=Buffer.alloc(32,5), socketTupleKey=(a,p,b,q)=>tupleKey(K,'tcp',a,p,b,q);
const fixtureObserver={socketTupleKey,keyForUrl:u=>new URL(u).hostname==='synthetic.invalid'?'target':'other'};
const id='abcdefghijklmnopabcdefghijklmnop';
const req=(hostname,port,path)=>new Promise((resolve,reject)=>{
  const r=http.request({hostname,port,path,agent:false},s=>{s.resume();s.on('end',()=>resolve(s.statusCode));});r.on('error',reject);r.end();
});
async function using(fn){const o=await startObserver();try{return await fn(o);}finally{await o.close();}}
const sendDirect=u=>{const x=new URL(u);return req(x.hostname,Number(x.port),x.pathname);};
const sendProxy=(o,u)=>req(o.proxyHost,o.proxyPort,u);
test('canonical numeric IPv4 mapped IPv6 and exact port HMAC match, malformed and different tuple rejected',()=>{
  assert.equal(canonicalIP('::ffff:127.0.0.1'),'127.0.0.1');assert.equal(canonicalIP('::FFFF:7F00:1'),'127.0.0.1');
  assert.equal(canonicalIP('0:0:0:0:0:0:0:1'),'::1');assert.equal(canonicalIP('localhost'),null);assert.equal(canonicalIP('::1%1'),null);
  assert.equal(socketTupleKey('127.0.0.1',40000,'127.0.0.1',3456),socketTupleKey('::ffff:127.0.0.1',40000,'::ffff:127.0.0.1',3456));
  assert.notEqual(socketTupleKey('127.0.0.1',40001,'127.0.0.1',3456),socketTupleKey('127.0.0.1',40000,'127.0.0.1',3456));
  assert.equal(endpoint('[::1]:123').ip,'::1');assert.equal(endpoint('localhost:123'),null);assert.equal(endpoint('127.0.0.1:0'),null);
});
test('registered proxy control and separate direct control prove different TCP tuples without leaking endpoints',()=>using(async o=>{
  o.setPhase('before');
  const p=o.expectControl({id:'proxied',source:'page'}),d=o.expectControl({id:'direct',source:'background',direct:true});
  assert.equal(await sendProxy(o,p),200);assert.equal(await sendDirect(d),200);await wait(30);
  const r=o.getReport(),pc=r.controls.find(c=>c.id==='proxied'),dc=r.controls.find(c=>c.id==='direct');
  assert(pc.observedViaProxy);assert(!pc.observedDirect);assert(dc.observedDirect);assert(!dc.observedViaProxy);assert.equal(dc.proxyRequests,0);
  assert.equal(r.loopbackServer.events.filter(e=>e.directEndpoint).length,1);assert.equal(dc.directSocketKeys.length,1);
  assert.notEqual(r.proxy.events[0].clientSocketKey,dc.directSocketKeys[0]);
  assert.notEqual(r.proxy.events[0].clientSocketKey,r.proxy.events[0].peerSocketKey);
  const directConn=r.loopbackServer.connectionObservations.find(c=>c.kind==='direct-fixture');assert.equal(directConn.clientSocketKey,dc.directSocketKeys[0]);assert.equal(directConn.peerSocketKey,dc.directPeerSocketKeys[0]);assert.notEqual(directConn.clientSocketKey,directConn.peerSocketKey);
  assert.notEqual(socketTupleKey('127.0.0.1',40000,'127.0.0.1',3456),socketTupleKey('127.0.0.1',3456,'127.0.0.1',40000));
  assert(!JSON.stringify(r).includes('127.0.0.1'));assert(!JSON.stringify(r).includes('/c2-control/'));
}));
test('direct receiver not reachable via proxy forwarding, wrong phase or ordinary path not direct proof',()=>using(async o=>{
  const d=o.expectControl({id:'direct',source:'page',phase:'after',direct:true});
  assert.equal(await sendProxy(o,d),403);assert.equal(await sendDirect(d),200);
  const ordinary=o.expectControl({id:'old',source:'page'});assert.equal(await sendDirect(ordinary),200);
  const r=o.getReport();assert(!r.controls.find(c=>c.id==='direct').observedDirect);assert(!r.controls.find(c=>c.id==='old').observedDirect);
}));
test('unparsed empty connection distinguished from parser error by actual byte count',()=>using(async o=>{
  async function connect(data){await new Promise((resolve,reject)=>{const s=net.connect(o.proxyPort,o.proxyHost,()=>data?s.end(data):s.end());s.on('error',reject);s.on('close',resolve);});}
  await connect(null);await connect('INVALIDHTTP\r\n\r\n');await wait(30);
  const r=o.getReport();assert.equal(r.proxy.unparsedConnections,2);assert.equal(r.proxy.parserErrors,1);
  assert(r.proxy.connectionObservations.some(c=>c.classification==='unparsed-closed-zero-inbound-bytes'&&c.receivedBytes===0));
  assert(r.proxy.connectionObservations.some(c=>c.classification==='unparsed-parser-error'&&c.receivedBytes>0));
  assert.equal(classifyConnection({parsedRequests:0,closed:false}),'unparsed-open');
}));
test('only test-specific direct control bypass port may be added, old implicit loopback bypass remains removed',()=>{
  const o={proxyURL:'http://127.0.0.1:3456',directPort:4321};
  assert(browserArgs(o,'test-only',true).includes('--proxy-bypass-list=<-loopback>;127.0.0.1:4321'));
  assert(browserArgs(o,'unchanged',false).includes('--proxy-bypass-list=<-loopback>'));
  assert.throws(()=>browserArgs({...o,directPort:'*'},'test-only',true));
});
const names={TCP_CONNECT_ATTEMPT:1,URL_REQUEST_START_JOB:2,REQUEST_ALIVE:3,BOUND:4,HTTP_TRANSACTION_SEND_TUNNEL_HEADERS:5,SOCKET_BYTES_SENT:6,SOCKET_ALIVE:7,TCP_CONNECT:8};
const ss=(id,type)=>({id,type}),sock=ss(2,2),url=ss(1,1),tunnel=ss(3,3);
const ev=(type,source,t,params={},phase=0)=>({type,source,time:String(t),params,phase});
const key=socketTupleKey('127.0.0.1',40000,'127.0.0.1',3456);
const base=()=>({constants:{logEventTypes:names,timeTickOffset:'10000',logEventPhase:{PHASE_END:2}},events:[
  ev(3,url,1,{traffic_annotation:88863520}),ev(2,url,2,{url:'https://synthetic.invalid/private',method:'GET'}),
  ev(7,sock,3,{},1),ev(1,sock,4,{local_address:'127.0.0.1:40000',remote_address:'127.0.0.1:3456'},2),
  ev(4,tunnel,5,{source_dependency:sock}),ev(4,tunnel,6,{source_dependency:url}),
  ev(5,tunnel,7,{line:'CONNECT synthetic.invalid:443 HTTP/1.1'}),ev(6,sock,8,{byte_count:100}),ev(7,sock,9,{},2)
]});
const conn=()=>({id:9,kind:'proxy',phase:'runtime',clientSocketKey:key,openedMs:4,closedMs:9,closed:true,parsedRequests:1,classification:'parsed-http',receivedBytes:100,sentBytes:20});
const opts=()=>({observer:fixtureObserver,extensionId:id,connections:[conn()],proxyEvents:[{seq:10,connectionId:9,clientSocketKey:key,transport:'connect',destinationKey:'target'}],launchMs:10000,stopMs:10100,observerOriginMs:10000,version:'161.0.8219.4'});
test('exact tuple+explicit dependency links CONNECT to one browser annotation-bearing URL_REQUEST, no raw URL/address',()=>{
  const r=parseSocketNetLog(base(),opts());assert.equal(r.connections.matchedUnique,1);assert.equal(r.exactTunnelLinks.length,1);
  assert.equal(r.exactTunnelLinks[0].source,'unknown');assert.equal(r.exactTunnelLinks[0].browserAnnotation,'browser-autofill-annotation');
  assert(r.exactTunnelLinks[0].explicitDependency&&r.exactTunnelLinks[0].exactTuple);assert(!JSON.stringify(r).includes('synthetic.invalid'));assert(!JSON.stringify(r).includes('40000'));
  assert.equal(browserAnnotation(88863520,'other'),null);
});
test('same target and timestamp cannot replace exact socket tuple or dependency',()=>{
  let o=opts();o.connections[0].clientSocketKey='wrong';assert.equal(parseSocketNetLog(base(),o).exactTunnelLinks.length,0);
  let b=base();b.events.splice(4,1);assert.equal(parseSocketNetLog(b,opts()).exactTunnelLinks.length,0);
  b=base();b.events.splice(5,1);assert.equal(parseSocketNetLog(b,opts()).exactTunnelLinks.length,0);
});
test('reused/duplicated tuples or multiple requests in graph remain unknown',()=>{
  let o=opts();o.connections.push({...conn(),id:8});let r=parseSocketNetLog(base(),o);assert.equal(r.connections.matchedUnique,0);assert.equal(r.exactTunnelLinks.length,0);
  let b=base();b.events.push(ev(1,ss(44,2),4,{local_address:'127.0.0.1:40000',remote_address:'127.0.0.1:3456'},2));assert.equal(parseSocketNetLog(b,opts()).exactTunnelLinks.length,0);
  b=base();let x=ss(5,1);b.events.push(ev(2,x,6,{url:'https://synthetic.invalid/other',method:'GET'}),ev(4,tunnel,6,{source_dependency:x}));assert.equal(parseSocketNetLog(b,opts()).exactTunnelLinks.length,0);
});
test('closed zero-byte connection retains source uncertainty even if exact TCP connect observed',()=>{
  const o=opts();o.connections[0]={...conn(),parsedRequests:0,classification:'unparsed-closed-zero-inbound-bytes',receivedBytes:0};o.proxyEvents=[];
  const r=parseSocketNetLog(base(),o);assert.equal(r.unparsedConnections['unparsed-closed-zero-inbound-bytes/exact-netlog-tcp'],1);assert.equal(r.exactTunnelLinks.length,0);
});
test('direct control uses receiver tuple and explicitly bound request; no proxy or mere same target match',()=>{
  const b=base();b.events=[ev(2,url,2,{url:'http://127.0.0.1:3456/control',method:'GET',initiator:'chrome-extension://'+id}),ev(1,sock,4,{local_address:'127.0.0.1:40000',remote_address:'127.0.0.1:3456'},2),ev(4,url,5,{source_dependency:sock})];
  const o=opts();o.connections=[{...conn(),kind:'direct-fixture'}];o.proxyEvents=[];o.serverEvents=[{connectionId:9,clientSocketKey:key,directEndpoint:true,completed:true,matchedControl:'direct',method:'GET',linkedProxyEvent:null}];o.controlURLs=new Map([['http://127.0.0.1:3456/control','direct']]);
  let r=parseSocketNetLog(b,o);assert.equal(r.directControls.direct.exactRequestSocketLinks,1);assert.equal(r.directControls.direct.source,'extension-origin');
  b.events.pop();r=parseSocketNetLog(b,o);assert.equal(r.directControls.direct.exactRequestSocketLinks,0);assert.equal(r.directControls.direct.exactTcpSocketLinks,1);
});

test('Windows outer TCP_CONNECT END contains address pair when nested ATTEMPT success is empty; explicit group deduplicates both forms',()=>{
  const b=base();b.events.splice(3,1,ev(8,sock,3,{},1),ev(1,sock,3,{},1),ev(1,sock,4,{},2),ev(8,sock,4,{local_address:'127.0.0.1:40000',remote_address:'127.0.0.1:3456'},2));
  let r=parseSocketNetLog(b,opts());assert.equal(r.tcpConnectAttempts,1);assert.equal(r.tcpConnectEndEvents,1);assert.equal(r.tcpEndWithoutTuple,1);assert.equal(r.connections.matchedUnique,1);assert.equal(r.exactTunnelLinks.length,1);
  b.events[5].params={local_address:'127.0.0.1:40000',remote_address:'127.0.0.1:3456'};
  r=parseSocketNetLog(b,opts());assert.equal(r.tcpMergedPairObservations,1);assert.equal(r.tcpSuccessWithTuple,1);assert.equal(r.exactTunnelLinks.length,1);
  b.events.push(ev(8,sock,12,{},1),ev(1,sock,13,{local_address:'127.0.0.1:40000',remote_address:'127.0.0.1:3456'},2),ev(8,sock,14,{local_address:'127.0.0.1:40000',remote_address:'127.0.0.1:3456'},2));
  r=parseSocketNetLog(b,opts());assert.equal(r.tcpSuccessWithTuple,2);assert.equal(r.exactTunnelLinks.length,0);
});

test('temporary raw NetLog absence verified; a directory at its path cannot be falsely reported removed',async()=>{
  const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');const d=await fs.mkdtemp(path.join(os.tmpdir(),'t9-netlog-unit-'));
  try{const p=path.join(d,'log.json');await fs.writeFile(p,JSON.stringify(base()));
    const ok=await readAndRemoveNetLog(p,opts());assert.equal(ok.cleanupVerified,true);assert.equal(ok.rawCleanup,'ABSENCE_VERIFIED');await assert.rejects(fs.lstat(p),e=>e.code==='ENOENT');
    const wrong=path.join(d,'not-file');await fs.mkdir(wrong);const bad=await readAndRemoveNetLog(wrong,opts());assert.equal(bad.cleanupVerified,false);assert.equal(bad.rawCleanup,'UNVERIFIED');assert((await fs.stat(wrong)).isDirectory());
  }finally{await fs.rm(d,{recursive:true,force:true});}
});

test('unique exact TCP tuple links despite independent peer close vs NetLog socket object lifetime, but disjoint lifetimes reject',()=>{
  const b=base();b.events[b.events.length-1].time='21000';const o=opts();o.connections[0].closedMs=6000;o.stopMs=40000;
  let r=parseSocketNetLog(b,o);assert.equal(r.connections.matchedUnique,1);assert.equal(r.exactTunnelLinks.length,1);
  b.events[b.events.length-1].time='-3000';r=parseSocketNetLog(b,o);assert.equal(r.connections.matchedUnique,0);assert.equal(r.connections.diagnostics['disjoint-socket-lifetimes'],1);
});
test('worker global instance proof requires two observed distinct synthetically random nonce shapes, not target ID assumptions',()=>{
  const a='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';assert(freshWorkerInstance(a,b));assert(!freshWorkerInstance(a,a));assert(!freshWorkerInstance(null,b));assert(!freshWorkerInstance(a,'not-instance'));
});

// An optional active settings readback cannot be silently promoted from storage-only proof.
test('active background configuration evidence requires exact counts, persisted and active matches',async()=>{
  const {verifyActiveConfig}=require('../c2-network-acceptance/scenarios');
  const expected={enabled:true,learningEnabled:false};
  assert.deepEqual(await verifyActiveConfig({},expected),{available:false});
  const good={activeConfigEvidence:async v=>{assert.deepEqual(v,expected);return {checkedSettings:2,activeMatched:true,persistedMatched:true};}};
  assert.deepEqual(await verifyActiveConfig(good,expected),{available:true,checkedSettings:2,activeMatched:true,persistedMatched:true});
  for(const proof of [{checkedSettings:2,activeMatched:false,persistedMatched:true},{checkedSettings:2,activeMatched:true,persistedMatched:false},{checkedSettings:1,activeMatched:true,persistedMatched:true}]){
    await assert.rejects(verifyActiveConfig({activeConfigEvidence:async()=>proof},expected),/active background settings/);
  }
});
