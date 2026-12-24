'use strict';
// Owned transport controls. Literal loopback only; no DNS lookups, no external proxy, no markers.
const net = require('node:net');
const http = require('node:http');
const dgram = require('node:dgram');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const {once} = require('node:events');
const assert = require('node:assert/strict');
const key = process.env.T9_EGRESS_HMAC_KEY;
if (!/^[0-9a-f]{64}$/.test(key ?? '') || process.argv.length !== 3) throw new Error('Required collector HMAC key and output path');
const host = '127.0.0.1';
function tuple(protocol, local, lp, remote, rp) {
  const canon = addr => addr.toLowerCase().replace(/^::ffff:/, '');
  assert.equal(canon(local),host); assert.equal(canon(remote),host);
  return crypto.createHmac('sha256',Buffer.from(key,'hex')).update(`${protocol}|${canon(local)}|${lp}|${canon(remote)}|${rp}`).digest('hex');
}
function socketKey(socket) { return tuple('tcp',socket.remoteAddress,socket.remotePort,socket.localAddress,socket.localPort); }
async function tcp() {
  let received=false, receipt, peerSocketKey;
  const server=net.createServer(s=>{ receipt=socketKey(s); peerSocketKey=tuple('tcp',s.localAddress,s.localPort,s.remoteAddress,s.remotePort); s.once('data', data=>{received=data.length===1 && data[0]===7;s.end(Buffer.of(9));}); });
  server.listen(0,host); await once(server,'listening');
  let client;
  try {
    const startMs=Date.now(); client=net.connect(server.address().port,host); await once(client,'connect');
    const expected=tuple('tcp',client.localAddress,client.localPort,client.remoteAddress,client.remotePort);
    client.write(Buffer.of(7)); const [reply]=await once(client,'data'); await once(client,'close');
    assert.deepEqual(reply,Buffer.of(9)); assert(received); assert.equal(receipt,expected);
    return {kind:'direct-tcp',protocol:'tcp',socketKey:expected,peerSocketKey,startMs,endMs:Date.now(),receipt:true};
  } finally { client?.destroy(); await new Promise(resolve=>server.close(resolve)); }
}
async function directHttp() {
  let receipt, peerSocketKey;
  const server=http.createServer((req,res)=>{ receipt=socketKey(req.socket); const s=req.socket;peerSocketKey=tuple('tcp',s.localAddress,s.localPort,s.remoteAddress,s.remotePort); res.end('ok'); });
  server.listen(0,host); await once(server,'listening');
  try {
    const startMs=Date.now(); let expected;
    await new Promise((resolve,reject)=>{
      const request=http.get({host,port:server.address().port,path:'/transport-control',agent:false},res=>{
        let count=0; res.on('data',c=>{count+=c.length;});res.on('end',()=>{try{assert.equal(res.statusCode,200);assert.equal(count,2);resolve();}catch(e){reject(e);}});
      });
      request.on('socket',s=>s.once('connect',()=>{expected=tuple('tcp',s.localAddress,s.localPort,s.remoteAddress,s.remotePort);}));request.on('error',reject);
    });
    assert.equal(expected,receipt);
    return {kind:'direct-http',protocol:'tcp',socketKey:receipt,peerSocketKey,startMs,endMs:Date.now(),receipt:true};
  } finally { await new Promise(resolve=>server.close(resolve)); }
}
async function udp() {
  const receiver=dgram.createSocket('udp4'),sender=dgram.createSocket('udp4');
  let receiving=false,sending=false;
  try {
    receiver.bind(0,host);await once(receiver,'listening');receiving=true;
    sender.bind(0,host);await once(sender,'listening');sending=true;
    const startMs=Date.now(),a=sender.address(),b=receiver.address();
    const expected=tuple('udp',a.address,a.port,b.address,b.port);
    const packet=once(receiver,'message');sender.send(Buffer.of(7),b.port,host);
    const [data,from]=await packet;assert.deepEqual(data,Buffer.of(7));assert.equal(tuple('udp',from.address,from.port,b.address,b.port),expected);
    return {kind:'direct-udp',protocol:'udp',socketKey:expected,peerSocketKey:tuple('udp',b.address,b.port,a.address,a.port),startMs,endMs:Date.now(),receipt:true};
  } finally { if(sending)sender.close(); if(receiving)receiver.close(); }
}
(async()=>{
  const rows=[]; let errors=0;
  // Controlled timeout preserves failure evidence; no raw exception message, no addresses or payloads.
  const kill=setTimeout(()=>{process.exit(2);},15000);kill.unref();
  for(const [kind,fn] of [['direct-tcp',tcp],['direct-http',directHttp],['direct-udp',udp]]){
    try{rows.push(await fn());}catch{rows.push({kind,receipt:false});++errors;}
  }
  await fs.writeFile(process.argv[2],JSON.stringify({schema:'t9-owned-loopback-transport-controls-v1',rows,errors},null,2));
  process.exitCode=errors?1:0;
})().catch(()=>{process.exitCode=2;});
