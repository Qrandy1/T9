'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const http=require('node:http');
const {startObserver}=require('./observer');

function request(host,port,path,{method='GET',headers={},body}={}) {
  return new Promise((resolve,reject)=>{
    const req=http.request({hostname:host,port,path,method,headers,agent:false},res=>{
      res.resume();res.once('end',()=>resolve(res.statusCode));
    });
    req.once('error',reject);req.end(body);
  });
}
const direct=(url,options)=>{const u=new URL(url);return request(u.hostname,Number(u.port),u.pathname+u.search,options);};
const through=(o,url,opts)=>request(o.proxyHost,o.proxyPort,url,opts);
const tunnel=(o,target)=>new Promise((resolve,reject)=>{
  const req=http.request({hostname:o.proxyHost,port:o.proxyPort,path:target,method:'CONNECT',agent:false});
  req.on('connect',(res,socket)=>{socket.destroy();resolve(res.statusCode);});
  req.on('error',reject);req.end();
});
async function using(fn){
  const o=await startObserver();
  try {return await fn(o);} finally {await o.close();}
}

test('loopback controls correlate distinct proxy and server receipts in exact phase',async()=>using(async(o)=>{
  for (const phase of ['initial','after-restart']){
    o.setPhase(phase);
    for(const source of ['page','background','extension-page']){
      const id=source+'-'+phase;
      assert.equal(await through(o,o.expectControl({id,source,phase})),200);
    }
  }
  const r=o.getReport();
  assert.equal(r.controls.length,6);
  assert.ok(r.controls.every(c=>c.observedViaProxy&&c.proxyRequests===1&&c.serverReceipts===1&&c.sameTransportReceipts===1));
  assert.equal(r.proxy.events.length,6);
  assert.equal(r.loopbackServer.events.length,6);
  assert.ok(r.proxy.events.every(e=>e.sourceAttribution==='unknown'));
}));
test('direct-only control is visible but is not proxy proof',async()=>using(async(o)=>{
  const control=o.expectControl({id:'bypass',source:'page'});
  assert.equal(await direct(control),200);
  const c=o.getReport().controls[0];
  assert.equal(c.observedViaProxy,false);
  assert.equal(c.directOrUnlinkedReceipts,1);
}));
test('OPTIONS does not falsely satisfy a fetch control',async()=>using(async(o)=>{
  const url=o.expectControl({id:'preflight',source:'background'});
  assert.equal(await through(o,url,{method:'OPTIONS'}),200);
  assert.equal(o.getReport().controls[0].observedViaProxy,false);
  assert.equal(await through(o,url),200);
  assert.equal(o.getReport().controls[0].observedViaProxy,true);
}));
test('wrong phase does not satisfy expected control',async()=>using(async(o)=>{
  const url=o.expectControl({id:'late',source:'extension-page',phase:'after-restart'});
  o.setPhase('initial');
  assert.equal(await through(o,url),200);
  assert.equal(o.getReport().controls[0].observedViaProxy,false);
}));
test('proxy denies nonregistered destinations, CONNECT and unregistered loopback without origin inference',async()=>using(async(o)=>{
  assert.equal(await through(o,'http://do-not-resolve.invalid/unknown?private-marker=xyz'),403);
  assert.equal(await tunnel(o,'do-not-resolve.invalid:443'),403);
  assert.equal(await through(o,'http://127.0.0.1:1/unregistered'),403);
  const r=o.getReport();
  assert.equal(r.proxy.events.length,3);
  assert.deepEqual(r.proxy.events.map(e=>e.category),['external-destination-unattributed','external-destination-unattributed','unregistered-loopback']);
  assert.ok(r.proxy.events.every(e=>e.sourceAttribution==='unknown'));
  assert.ok(!JSON.stringify(r).includes('do-not-resolve.invalid'));
  assert.ok(!JSON.stringify(r).includes('private-marker'));
  assert.equal(r.loopbackServer.events.length,0);
}));
test('fixture route and explicit origin restrictions',async()=>using(async(o)=>{
  o.route('/',(_req,res)=>{res.writeHead(200);res.end('fixture');});
  assert.equal(await through(o,o.url('/')),200);
  assert.throws(()=>o.route('/',()=>{}),/duplicate/);
  assert.throws(()=>o.registerLoopbackOrigin('http://do-not-resolve.invalid:81'),/loopback/);
  assert.throws(()=>o.registerLoopbackOrigin('http://user:pw@127.0.0.1:1111'),/loopback/);
  assert.throws(()=>o.url('http://do-not-resolve.invalid/'),/loopback/);
}));
test('only synthetic labels and match locations are retained, body/header/target plaintext',async()=>using(async(o)=>{
  o.registerMarker('word','маркер synth');
  const control=o.expectControl({id:'body',source:'page'});
  const data='private content маркер synth';
  assert.equal(await through(o,control+'?marker='+encodeURIComponent('маркер synth'),{
    method:'POST',headers:{'X-Synthetic':'маркер synth'.replace('маркер','%d0%bc%d0%b0%d1%80%d0%ba%d0%b5%d1%80'),'content-length':Buffer.byteLength(data)},body:data
  }),200);
  const r=o.getReport();
  assert.deepEqual(r.proxy.events[0].markerMatches,['word:body','word:request-target']); // unencoded space mixed header is not an allowed transform
  assert.equal(r.proxy.events[0].bodyScan,'complete-plaintext-bytes');
  assert.equal(r.markerMatchCounts.proxy['word:body'],1);
  assert.ok(!JSON.stringify(r).includes('private content'));
  assert.ok(!JSON.stringify(r).includes('маркер synth'));
}));
test('bounded body scanning and opaque CONNECT are explicitly incomplete',async()=>using(async(o)=>{
  o.registerMarker('word','syntheticmarker');
  const url=o.expectControl({id:'large',source:'page'});
  const body='a'.repeat(1024*1024)+'syntheticmarker';
  assert.equal(await through(o,url,{method:'POST',headers:{'content-length':Buffer.byteLength(body)},body}),200);
  assert.equal(await tunnel(o,'unresolved.invalid:443'),403);
  const r=o.getReport();
  assert.equal(r.proxy.events[0].bodyScan,'truncated');
  assert.equal(r.proxy.events[1].bodyScan,'unavailable-opaque');
  assert.deepEqual(r.proxy.events[0].markerMatches,[]);
}));
test('forged internal correlation header does not prove a direct control passed proxy',async()=>using(async(o)=>{
  const url=o.expectControl({id:'fake',source:'background'});
  const data=await direct(url,{headers:{'x-c2-local-observer':'1:000000000000000000000000'}});
  assert.equal(data,200);
  const c=o.getReport().controls[0];
  assert.equal(c.sameTransportReceipts,0);
  assert.equal(c.directOrUnlinkedReceipts,1);
}));
test('unrecognized loopback paths counted separately and not retained',async()=>using(async(o)=>{
  assert.equal(await through(o,o.url('/unrecognized-private-path')),404);
  const r=o.getReport();
  assert.equal(r.proxy.endpointCounts['setup/unrecognized-loopback-path'],1);
  assert.equal(r.loopbackServer.endpointCounts['setup/unrecognized-loopback-path'],1);
  assert.ok(!JSON.stringify(r).includes('unrecognized-private-path'));
}));
test('malformed proxy connection remains an unknown transport observation',async()=>using(async(o)=>{
  const net=require('node:net');
  await new Promise((resolve,reject)=>{
    const socket=net.connect(o.proxyPort,o.proxyHost,()=>socket.write('INVALIDHTTP\r\n\r\n'));
    socket.once('error',reject);socket.once('close',resolve);
  });
  const r=o.getReport();
  assert.equal(r.proxy.acceptedConnections,1);
  assert.equal(r.proxy.unparsedConnections,1);
  assert.equal(r.proxy.parserErrors,1);
  assert.equal(r.proxy.events.length,0);
}));
