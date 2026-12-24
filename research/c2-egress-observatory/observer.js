'use strict';
// Isolated derivative of c2-network-acceptance/observer.js at 3377cad.
// Prior forwarding/marker/control semantics preserved; added TCP tuple evidence.
// Local deny-and-observe HTTP proxy. Never resolves or forwards a public target.
// Only explicitly registered loopback HTTP origins can be forwarded. No TLS MITM.
const http = require('node:http');
const {randomBytes, createHmac} = require('node:crypto');
const {isIP}=require('node:net');
function canonicalIP(value){
  if(typeof value!=='string')return null;
  const ip=value.replace(/^\[|\]$/g,'').toLowerCase();
  if(isIP(ip)===4)return ip;
  if(isIP(ip)!==6||ip.includes('%'))return null;
  const normalized=new URL('http://['+ip+']').hostname.slice(1,-1);
  const mapped=normalized.match(/^::ffff:([a-f0-9]+):([a-f0-9]+)$/);
  if(mapped){const a=parseInt(mapped[1],16),b=parseInt(mapped[2],16);return [a>>>8,a&255,b>>>8,b&255].join('.');}
  return normalized;
}
function tupleKey(key,protocol,localAddress,localPort,remoteAddress,remotePort){
  const a=canonicalIP(localAddress),b=canonicalIP(remoteAddress);
  if(!a||!b||!['tcp','udp'].includes(protocol)||![localPort,remotePort].every(v=>Number.isInteger(v)&&v>0&&v<=65535))return null;
  return createHmac('sha256',key).update([protocol,a,localPort,b,remotePort].join('|'),'utf8').digest('hex');
}
function classifyConnection(c){
  if(c.parsedRequests)return 'parsed-http';
  if(!c.closed)return 'unparsed-open';
  if(c.parseError)return 'unparsed-parser-error';
  if(c.receivedBytes===0)return 'unparsed-closed-zero-inbound-bytes';
  return 'unparsed-closed-with-inbound-bytes';
}

const METHOD = /^(GET|HEAD|POST|PUT|DELETE|PATCH|OPTIONS|CONNECT|TRACE)$/;
const LABEL = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/;
const safeMethod = value => METHOD.test(value || '') ? value : 'OTHER';
const loopback = hostname => hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
const counters = rows => {
  const sums = {};
  for (const row of rows) {
    const key = row.phase + '/' + row.category + '/' + row.transport;
    sums[key] = (sums[key] || 0) + 1;
  }
  return sums;
};

async function startObserver() {
  let phase = 'setup';
  let seq = 0;
  let closed = false;
  const start = Date.now();
  const secret = randomBytes(32);
  const providedKey=process.env.T9_EGRESS_HMAC_KEY;
  if(providedKey!==undefined&&!/^[a-f0-9]{64}$/i.test(providedKey))throw Error('invalid per-run socket HMAC key');
  const socketSecret=providedKey?Buffer.from(providedKey,'hex'):randomBytes(32);
  const socketTupleKey=(localAddress,localPort,remoteAddress,remotePort,protocol='tcp')=>tupleKey(socketSecret,protocol,localAddress,localPort,remoteAddress,remotePort);
  const routes = new Map(), controls = new Map(), controlPaths = new Map(), allowed = new Map(), markers = new Map();
  const proxyEvents = [], serverEvents = [];
  const sockets = new Set(), outbound = new Set();
  const proxyConnections = [], receiverConnections=[];
  let connectionSeq=0, directPort=null;
  const socketEvents = new WeakMap();
  const token = value => createHmac('sha256', secret).update(value).digest('hex').slice(0, 24);
  // Matching keys are ephemeral per observer. No raw target, path, query, header,
  // body or fragment is retained in the report, including on rejected requests.
  function keyForUrl(value) {
    try {
      const u = new URL(value);
      if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'ws:' && u.protocol !== 'wss:') return null;
      const defaultPort = u.protocol === 'https:' || u.protocol === 'wss:' ? '443' : '80';
      return token(u.hostname.toLowerCase() + ':' + (u.port || defaultPort));
    } catch { return null; }
  }
  function registerMarker(label,value) {
    if (!LABEL.test(label || '') || markers.has(label) || typeof value !== 'string' ||
        value.length < 3 || Buffer.byteLength(value) > 1024 || markers.size >= 64) throw new Error('invalid/duplicate synthetic marker');
    const encoded = encodeURIComponent(value);
    const variants = new Set([value, encoded, encoded.replace(/%[0-9A-F]{2}/g, x=>x.toLowerCase()), encoded.replace(/%20/g,'+')]);
    markers.set(label,[...variants].map(x=>Buffer.from(x)));
  }
  function attachMarkerScan(req,event,bodyAvailable) {
    // Bounded exact-byte search; only label+location is retained. No decoding
    // of compressed/multipart payload, encryption, or unknown transformations.
    const active = [...markers];
    const maxPattern = Math.max(1,...active.flatMap(([,variants])=>variants.map(x=>x.length)));
    const hits = new Set(), limit = 1024*1024;
    const match = (data,where) => {
      for (const [label,variants] of active) {
        if (variants.some(pattern=>data.includes(pattern))) hits.add(label+':'+where);
      }
      event.markerMatches = [...hits].sort();
    };
    event.markerMatches = [];
    // The target and headers were parsed by Node (its header-size limit applies).
    match(Buffer.from(req.url || ''),'request-target');
    for (const item of req.rawHeaders || []) match(Buffer.from(item),'header');
    event.bodyScan = bodyAvailable ? 'pending' : 'unavailable-opaque';
    if (!bodyAvailable) return;
    let tail = Buffer.alloc(0), seen=0, truncated=false;
    req.on('data', chunk => {
      if (!Buffer.isBuffer(chunk)) chunk=Buffer.from(chunk);
      const n = Math.min(chunk.length,Math.max(0,limit-seen));
      if (n < chunk.length) truncated=true;
      if (n) {
        const scan=Buffer.concat([tail,chunk.subarray(0,n)]);
        match(scan,'body');
        tail=scan.subarray(Math.max(0,scan.length-maxPattern+1));
        seen+=n;
      }
    });
    req.once('end',()=>{ event.bodyScan = truncated ? 'truncated' : 'complete-plaintext-bytes'; tail=Buffer.alloc(0); });
    req.once('aborted',()=>{ event.bodyScan='aborted'; tail=Buffer.alloc(0); });
    req.once('error',()=>{ event.bodyScan='error'; tail=Buffer.alloc(0); });
  }
  function listen(server, kind) {
    server.on('connection', socket => {
      sockets.add(socket);
      // TCP tuple is from caller (browser) to this server, not from server.
      // Neither endpoint nor process HMAC key is exposed in reports.
      const connection={id:++connectionSeq,kind,phase,openedMs:Date.now()-start,
        clientSocketKey:socketTupleKey(socket.remoteAddress,socket.remotePort,socket.localAddress,socket.localPort),
        peerSocketKey:socketTupleKey(socket.localAddress,socket.localPort,socket.remoteAddress,socket.remotePort),
        parsedRequests:0,parseError:false,closed:false,receivedBytes:null,sentBytes:null};
      (kind==='proxy'?proxyConnections:receiverConnections).push(connection);
      socketEvents.set(socket,connection);
      socket.once('close',()=>{connection.closed=true;connection.closedMs=Date.now()-start;
        connection.receivedBytes=socket.bytesRead;connection.sentBytes=socket.bytesWritten;});
      socket.on('close', () => sockets.delete(socket));
    });
    server.on('clientError', (_err, socket) => {
      const connection=socketEvents.get(socket);
      if(connection) connection.parseError=true;
      socket.destroy();
    });
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(server.address().port); });
    });
  }
  function noteProxy(req, target, transport, category, control, decision) {
    const event = {
      seq: ++seq, phase, elapsedMs: Date.now() - start, transport, category,
      method: safeMethod(req.method), decision,
      destinationKey: target ? keyForUrl(target.href) : null,
      // Control target proves only endpoint identity; source is the expected
      // caller declared by the runner, not source inferred from the request path.
      matchedControl: control ? control.id : null,
      endpoint: control ? 'control' : target && (target.origin === loopbackURL || target.origin === 'http://localhost:' + fixturePort) ? (routes.has(target.pathname) ? 'registered-fixture-route' : 'unrecognized-loopback-path') : category === 'loopback' ? 'registered-loopback-other' : 'unrecognized-target',
      sourceAttribution: 'unknown',
    };
    proxyEvents.push(event);
    const connection=socketEvents.get(req.socket);
    if(connection){connection.parsedRequests++;event.connectionId=connection.id;event.clientSocketKey=connection.clientSocketKey;event.peerSocketKey=connection.peerSocketKey;}
    attachMarkerScan(req,event,transport === 'http-proxy');
    return event;
  }
  function denyHttp(req, res, status = 403) {
    req.resume();
    res.writeHead(status, {'content-type':'text/plain', 'cache-control':'no-store', connection:'close'});
    res.end('C2 local observer denied forwarding');
  }
  function fixtureHandler(req,res) {
    let path;
    try { path = new URL(req.url, 'http://127.0.0.1').pathname; } catch { path = ''; }
    const c=controlPaths.get(path), isDirect=req.socket.localPort===directPort;
    const control=c&&Boolean(c.direct)===isDirect?c:null;
    const supplied = req.headers['x-c2-local-observer'];
    // Authenticate the proxy event ID with a secret token; a direct browser
    // request cannot accidentally generate the same transport correlation.
    const expected = typeof supplied === 'string' && supplied.match(/^(\d+):([a-f0-9]{24})$/);
    let linked = null;
    if (expected && token('forward:' + expected[1]) === expected[2]) {
      const p = proxyEvents.find(x => x.seq === Number(expected[1]));
      if (p && p.matchedControl === (control ? control.id : null)) linked = p.seq;
    }
    const event = {
      seq: ++seq, phase, elapsedMs: Date.now() - start, transport: 'http-server',
      category: 'loopback', method: safeMethod(req.method), matchedControl: control ? control.id : null,
      linkedProxyEvent: linked, sourceAttribution: 'unknown',
      endpoint: control ? 'control' : routes.has(path) ? 'registered-fixture-route' : 'unrecognized-loopback-path',
    };
    const connection=socketEvents.get(req.socket);
    if(connection){connection.parsedRequests++;event.connectionId=connection.id;event.clientSocketKey=connection.clientSocketKey;event.peerSocketKey=connection.peerSocketKey;}
    event.directEndpoint=isDirect;
    serverEvents.push(event);
    attachMarkerScan(req,event,true);
    // Control endpoints are unique, GET/POST receipt is distinct from OPTIONS.
    if (control) {
      req.resume();
      req.once('end', () => {
        event.completed = true;
        res.writeHead(200, {
          'Content-Type': 'text/plain', 'Cache-Control':'no-store',
          'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Private-Network':'true',
        });
        res.end('c2-loopback-control-ok');
      });
      return;
    }
    const handler = !isDirect&&routes.get(path);
    if (handler) {
      try {
        const result = handler(req,res);
        if (result && typeof result.catch === 'function') result.catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
      } catch { if (!res.headersSent) res.writeHead(500); res.end(); }
    } else {
      req.resume();
      res.writeHead(404, {'content-type': 'text/plain','cache-control':'no-store'});
      res.end('C2 fixture not registered');
    }
  }
  const fixture=http.createServer(fixtureHandler), directFixture=http.createServer(fixtureHandler);
  const fixturePort = await listen(fixture,'fixture');
  try{directPort=await listen(directFixture,'direct-fixture');}catch(e){fixture.close();throw e;}
  const directURL='http://127.0.0.1:'+directPort;
  const loopbackURL = 'http://127.0.0.1:' + fixturePort;
  function registerLoopbackOrigin(value) {
    const u = new URL(value);
    if (u.protocol !== 'http:' || !loopback(u.hostname) || !u.port || u.username || u.password ||
        u.pathname !== '/' || u.search || u.hash) throw new Error('only explicit loopback HTTP origin with port allowed');
    // Bind host routing to loopback literal, never a DNS lookup (localhost is normalized).
    if(u.origin===directURL)throw Error('direct control receiver cannot be proxy-registered');
    const address = u.hostname === '[::1]' ? '::1' : '127.0.0.1';
    allowed.set(u.origin, {address, port: Number(u.port)});
    return u.origin;
  }
  registerLoopbackOrigin(loopbackURL);
  registerLoopbackOrigin('http://localhost:' + fixturePort);
  const proxy = http.createServer((req, res) => {
    let target;
    try {
      target = /^http:\/\//i.test(req.url) || /^https:\/\//i.test(req.url) ?
        new URL(req.url) : req.url.startsWith('/') && !req.url.startsWith('//') ?
        new URL('http://' + req.headers.host + req.url) : null;
    } catch {}
    if (!target || target.username || target.password || target.hash || target.protocol !== 'http:') {
      noteProxy(req, target, 'http-proxy', target && !loopback(target.hostname) ? 'external-destination-unattributed' : 'unknown', null, 'denied-invalid-or-non-http');
      return denyHttp(req,res);
    }
    const rawControl = target.origin === loopbackURL || target.origin === 'http://localhost:' + fixturePort || target.origin===directURL ? controlPaths.get(target.pathname) : null;
    const control=rawControl&&Boolean(rawControl.direct)===(target.origin===directURL)?rawControl:null;
    const dest = target.origin===directURL?null:allowed.get(target.origin);
    if (!dest) {
      noteProxy(req, target, 'http-proxy', loopback(target.hostname) ? 'unregistered-loopback' : 'external-destination-unattributed', control, 'denied-unregistered');
      return denyHttp(req,res);
    }
    const event = noteProxy(req, target, 'http-proxy', 'loopback', control, 'forwarded-loopback');
    // Retain ordinary HTTP headers needed by a synthetic fixture; strip all
    // credentials and hop-by-hop/proxy-internal fields. Nothing is persisted.
    const headers = {...req.headers};
    for (const h of (headers.connection || '').toString().split(',')) delete headers[h.trim().toLowerCase()];
    for (const h of ['proxy-authorization','proxy-authenticate','proxy-connection','connection','keep-alive','upgrade','authorization','cookie','transfer-encoding','te','trailer','x-c2-local-observer']) delete headers[h];
    headers.host = target.host;
    if (dest.port === fixturePort && dest.address === '127.0.0.1') headers['x-c2-local-observer'] = event.seq + ':' + token('forward:' + event.seq);
    const upstream = http.request({
      hostname: dest.address, port: dest.port, method: req.method,
      path: target.pathname + target.search, headers, agent: false, timeout: 5000,
    }, reply => {
      event.httpStatus = reply.statusCode;
      const outHeaders = {...reply.headers};
      delete outHeaders.connection;
      delete outHeaders['set-cookie'];
      res.writeHead(reply.statusCode, outHeaders);
      reply.pipe(res);
    });
    outbound.add(upstream);
    upstream.once('close', () => outbound.delete(upstream));
    upstream.once('timeout', () => upstream.destroy());
    upstream.once('error', () => {
      event.forwardError = true;
      if (!res.headersSent) res.writeHead(502, {'content-type':'text/plain'});
      res.end('loopback forwarding failed');
    });
    req.once('aborted', () => upstream.destroy());
    res.once('close', () => { if (!res.writableEnded) upstream.destroy(); });
    req.pipe(upstream);
  });
  proxy.on('connect', (req, socket) => {
    let target;
    try { target = new URL('https://' + req.url); } catch {}
    noteProxy(req,target,'connect', target ? loopback(target.hostname) ? 'unregistered-loopback' : 'external-destination-unattributed' : 'unknown',null,'denied-tunnel');
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  });
  proxy.on('upgrade', (req, socket) => {
    let target;
    try { target = new URL(req.url.startsWith('/') ? 'http://' + req.headers.host + req.url : req.url); } catch {}
    noteProxy(req,target,'upgrade',target ? loopback(target.hostname) ? 'loopback' : 'external-destination-unattributed' : 'unknown',null,'denied-upgrade');
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  });
  let proxyPort;
  try { proxyPort = await listen(proxy,'proxy'); }
  catch (error) { fixture.close(); directFixture.close(); throw error; }
  function setPhase(name) {
    if (!LABEL.test(name || '')) throw new Error('invalid phase label');
    phase = name;
  }
  function route(path,handler) {
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || path.includes('?') || path.includes('#') ||
        typeof handler !== 'function' || routes.has(path) || controlPaths.has(path)) throw new Error('invalid/duplicate route');
    routes.set(path,handler);
  }
  function url(path = '/') {
    const u = new URL(path,loopbackURL);
    if (u.origin !== loopbackURL) throw new Error('fixture URL must remain loopback');
    return u.href;
  }
  function expectControl({id,source,phase: expectedPhase = phase,direct=false}) {
    if (![id,source,expectedPhase].every(x => LABEL.test(x || '')) || controls.has(id)) throw new Error('invalid/duplicate control');
    const path = '/c2-control/' + randomBytes(16).toString('hex');
    const control = {id, expectedSource: source, expectedPhase,...(direct?{direct:true}:{})};
    controls.set(id,control);
    controlPaths.set(path,control);
    return direct?new URL(path,directURL).href:url(path);
  }
  function endpointCounts(events) {
    const result={};
    for (const event of events) {const key=event.phase+'/'+event.endpoint; result[key]=(result[key] || 0)+1;}
    return result;
  }
  function markerCounts(events) {
    const result={};
    for (const event of events) for (const match of event.markerMatches || []) result[match]=(result[match] || 0)+1;
    return result;
  }
  function getReport() {
    const rows = [...controls.values()].map(c => {
      const p = proxyEvents.filter(x => x.matchedControl === c.id && x.method !== 'OPTIONS');
      const s = serverEvents.filter(x => x.matchedControl === c.id && x.method !== 'OPTIONS');
      const linked = s.filter(x => x.completed && p.some(y => y.seq === x.linkedProxyEvent && y.phase === c.expectedPhase && x.phase === c.expectedPhase));
      const direct = s.filter(x => x.completed && x.linkedProxyEvent === null);
      const directEvidence=c.direct?direct.filter(x=>x.directEndpoint&&x.phase===c.expectedPhase&&x.clientSocketKey):[];
      return {...c, proxyRequests:p.length, serverReceipts:s.filter(x=>x.completed).length,
        sameTransportReceipts:linked.length, directOrUnlinkedReceipts:direct.length,
        observedViaProxy: linked.length > 0, observedDirect: !!c.direct&&directEvidence.length===1&&p.length===0,
        directSocketKeys:directEvidence.map(x=>x.clientSocketKey),directPeerSocketKeys:directEvidence.map(x=>x.peerSocketKey), proxyEventIds:p.map(x=>x.seq), serverEventIds:s.map(x=>x.seq)};
    });
    return {
      schema:'c2-egress-deny-loopback-observer-v2',
      notes:[
        'Proxy and server receipts are separate; expected control source must be demonstrated by the runner.',
        'TCP client tuples use a per-run HMAC key; exact tuple equality and unique connection generation can correlate sockets. No raw endpoints are retained.',
        'Direct controls use a separate loopback-only receiver never registered for proxy forwarding; direct receipt requires the distinct control path and correct phase.',
        'Unattributed external destinations include browser traffic and extension traffic until independent attribution exists.',
        'CONNECT/upgrade denied; HTTPS paths and bodies are not decrypted; no nonloopback target is forwarded by this proxy.',
        'This is not a host firewall. Direct sockets, DNS, UDP/QUIC/WebRTC, bypass, pre-proxy traffic and other processes require separate coverage.',
        'Unknown proxy sources are retained rather than assigned to the browser or extension.',
        'Marker scanning checks only registered labels in exact/URI-encoded plaintext bytes (1 MiB body cap per HTTP request). No compressed, encrypted or arbitrary transformed payload inspection. Body scan state declares completeness; match counts are per observed event/location, not unique wire requests.',
      ],
      controls:rows,
      registeredMarkerLabels:[...markers.keys()],
      markerMatchCounts:{proxy:markerCounts(proxyEvents),loopbackServer:markerCounts(serverEvents)},
      proxy:{counts:counters(proxyEvents),endpointCounts:endpointCounts(proxyEvents),events:proxyEvents.map(x=>({...x})),
        connectionObservations:proxyConnections.map(x=>({...x,classification:classifyConnection(x)})),
        acceptedConnections:proxyConnections.length,unparsedConnections:proxyConnections.filter(x=>!x.parsedRequests).length,
        parserErrors:proxyConnections.filter(x=>x.parseError).length},
      loopbackServer:{counts:counters(serverEvents),endpointCounts:endpointCounts(serverEvents),events:serverEvents.map(x=>({...x})),
        connectionObservations:receiverConnections.map(x=>({...x,classification:classifyConnection(x)}))},
    };
  }
  async function close() {
    if (closed) return;
    closed = true;
    for (const req of outbound) req.destroy();
    for (const socket of sockets) socket.destroy();
    await Promise.all([fixture,directFixture,proxy].map(server => new Promise(resolve => server.close(resolve))));
  }
  return {proxyURL:'http://127.0.0.1:' + proxyPort, proxyHost:'127.0.0.1', proxyPort,
    loopbackURL, loopbackPort:fixturePort, directURL,directPort,socketTupleKey,socketKeyShared:!!providedKey,originMs:start, registerLoopbackOrigin, route, url, expectControl, setPhase, registerMarker, getReport, keyForUrl, close};
}
module.exports = {startObserver,canonicalIP,tupleKey,classifyConnection};
