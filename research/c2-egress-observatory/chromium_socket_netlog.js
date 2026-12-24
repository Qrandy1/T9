'use strict';
// Metadata-only Chromium NetLog extension. Pinned contract (161.0.8219.4):
// https://github.com/chromium/chromium/blob/3dacba2955826493d51e29f0f3ef29a9812225af/net/log/net_log_event_type_list.h
// Event-list contract documents successful TCP_CONNECT_ATTEMPT endpoint pair.
// Windows 161 implementation actually logs the pair on TCP_CONNECT END:
// https://github.com/chromium/chromium/blob/3dacba2955826493d51e29f0f3ef29a9812225af/net/socket/tcp_socket_win.cc
// Support both, merging only nested same-source same-tuple observations.
// A SOCKET_ALIVE dependency and explicit source_dependency edges may bind a
// tunnel to a request. No destination- or timestamp-only link is promoted.
const fs=require('node:fs/promises');
const {parseNetLog,requestInitiator,parseTunnel}=require('../c2-network-acceptance/chromium_netlog');
const {schemeGroup}=require('../c2-network-acceptance/chromium_cdp');
const {canonicalIP}=require('./observer');
const MAX_BYTES=64*1024*1024;
const increment=(x,k,n=1)=>{x[k]=(x[k]||0)+n;};
const sid=x=>x&&Number.isInteger(x.id)&&Number.isInteger(x.type)?`${x.type}:${x.id}`:null;
function endpoint(value){
  if(typeof value!=='string')return null;
  const m=value.match(/^\[([^\]]+)\]:(\d{1,5})$/)||value.match(/^([^:]+):(\d{1,5})$/);
  if(!m)return null;
  const ip=canonicalIP(m[1]),port=Number(m[2]);
  return ip&&Number.isInteger(port)&&port>0&&port<=65535?{ip,port}:null;
}
function browserAnnotation(annotation,version){
  // Verified exact registry and hash uniqueness (553 IDs) in previous C2.
  // https://github.com/chromium/chromium/blob/3dacba2955826493d51e29f0f3ef29a9812225af/tools/traffic_annotation/summary/annotations.xml
  // Deliberately do not infer general annotation mappings or use on other versions.
  return annotation===88863520&&version==='161.0.8219.4'?'browser-autofill-annotation':null;
}
function parseSocketNetLog(data,{observer,extensionId,controlURLs=new Map(),proxyEvents=[],serverEvents=[],connections=[],launchMs,stopMs,observerOriginMs,version,cdpReadyMs,closeRequestedMs}){
  const r={status:'PARSED',tcpConnectAttempts:0,tcpConnectEndEvents:0,tcpSuccessWithTuple:0,tcpEndWithoutTuple:0,tcpConnectEndWithoutTuple:0,tcpErrors:0,tcpConnectErrors:0,tcpMergedPairObservations:0,
    tcpTupleCategories:{},tcpTupleBoundaryCounts:{},connections:{observed:connections.length,matchedUnique:0,unmatched:0,ambiguous:0,missingKey:0,diagnostics:{}},
    socketLinks:[],tunnels:{seen:0,unparsed:0,exactLinked:0,transportUnlinked:0,ambiguousGraph:0,requestUnlinked:0},
    exactTunnelLinks:[],directControls:{},unparsedConnections:{},
    note:'Only observed same-generation exact TCP tuple (unique on both sides) can link accepted sockets. CONNECT attribution additionally requires explicit source_dependency graph, unique tunnel/URL_REQUEST candidate and exact target agreement. Browser annotations are version-pinned corroboration; no TLS payload inspection.'};
  const types=data?.constants?.logEventTypes;
  if(!Array.isArray(data?.events)||!types||!Number.isInteger(types.TCP_CONNECT_ATTEMPT)&&!Number.isInteger(types.TCP_CONNECT))return {...r,status:'UNSUPPORTED_FORMAT'};
  const phaseEnd=data.constants.logEventPhase?.PHASE_END??2,phaseBegin=data.constants.logEventPhase?.PHASE_BEGIN??1,offset=Number(data.constants.timeTickOffset);
  const time=e=>Number(e.time)+offset;
  const validTime=t=>Number.isFinite(t)&&(!Number.isFinite(launchMs)||t>=launchMs-2000)&&(!Number.isFinite(stopMs)||t<=stopMs+2000);
  const byType=new Map(Object.entries(types).map(([k,v])=>[v,k]));
  const edges=new Map(),requests=new Map(),annotations=new Map(),tunnels=[],sockets=[],activeConnect=new Map();
  let connectGeneration=0;
  const bytes=new Map(),lifetimeEnd=new Map(),lifetimeStart=new Map();
  function link(a,b,t){if(!a||!b||a===b)return;for(const [x,y] of [[a,b],[b,a]]){let arr=edges.get(x);if(!arr)edges.set(x,arr=[]);arr.push({other:y,time:t});}}
  const ann=p=>p.traffic_annotation!==undefined&&p.traffic_annotation!==null&&Number.isInteger(Number(p.traffic_annotation))?Number(p.traffic_annotation):null;
  for(const e of data.events){
    const k=sid(e.source),p=e.params||{},t=time(e),name=byType.get(e.type);
    if(!k)continue;
    if(p.source_dependency)link(k,sid(p.source_dependency),t);
    if(name==='REQUEST_ALIVE'||name==='URL_REQUEST_ALIVE')if(ann(p)!==null)annotations.set(k,ann(p));
    if(name==='SOCKET_ALIVE'){
      if(e.phase===phaseEnd)lifetimeEnd.set(k,t);else lifetimeStart.set(k,t);
    }
    if(['SOCKET_BYTES_SENT','SOCKET_BYTES_RECEIVED'].includes(name)&&Number.isInteger(p.byte_count)&&p.byte_count>=0){
      const b=bytes.get(k)||{sent:0,received:0,sentEvents:0,receivedEvents:0};bytes.set(k,b);
      if(name==='SOCKET_BYTES_SENT'){b.sent+=p.byte_count;b.sentEvents++;}else{b.received+=p.byte_count;b.receivedEvents++;}
    }
  }
  for(const e of data.events){
    const k=sid(e.source),p=e.params||{},t=time(e),name=byType.get(e.type);
    if(!k)continue;
    if(name==='TCP_CONNECT'&&e.phase===phaseBegin)activeConnect.set(k,++connectGeneration);
    if((name==='TCP_CONNECT_ATTEMPT'||name==='TCP_CONNECT')&&e.phase===phaseEnd){
      const attempt=name==='TCP_CONNECT_ATTEMPT',group=activeConnect.get(k)??null;
      if(attempt)r.tcpConnectAttempts++;else{r.tcpConnectEndEvents++;activeConnect.delete(k);}
      if((Number.isInteger(p.net_error)&&p.net_error!==0)||(Number.isInteger(p.os_error)&&p.os_error!==0)){increment(r,attempt?'tcpErrors':'tcpConnectErrors');continue;}
      const a=endpoint(p.local_address),b=endpoint(p.remote_address);
      const key=a&&b&&observer.socketTupleKey(a.ip,a.port,b.ip,b.port);
      if(!key){increment(r,attempt?'tcpEndWithoutTuple':'tcpConnectEndWithoutTuple');continue;}
      const addressClass=b.ip==='::1'||b.ip.startsWith('127.')?'loopback':'nonloopback';
      // Actual Windows TCP_CONNECT_ATTEMPT success may have no pair; use end
      // of outer TCP_CONNECT where implementation emits both endpoints. Merge
      // only with one nested ATTEMPT observation witnessed in this same group.
      const previous=!attempt&&group!==null?sockets.filter(x=>x.id===k&&x.key===key&&x.group===group&&x.attempt):[];
      if(previous.length===1){previous[0].connectEndObserved=true;previous[0].t=Math.min(previous[0].t,t);r.tcpMergedPairObservations++;continue;}
      r.tcpSuccessWithTuple++;
      increment(r.tcpTupleCategories,addressClass);
      increment(r.tcpTupleBoundaryCounts,!Number.isFinite(t)?'clock-unknown':Number.isFinite(cdpReadyMs)&&t<cdpReadyMs?'before-cdp-root-ready':Number.isFinite(closeRequestedMs)&&t>=closeRequestedMs?'after-close-request':'during-main-window');
      sockets.push({id:k,key,t,end:lifetimeEnd.get(k),start:lifetimeStart.get(k),addressClass,group,attempt,connectEndObserved:!attempt});
    }
    if(name==='URL_REQUEST_START_JOB'&&typeof p.url==='string'){
      const destination=schemeGroup(p.url),item={id:k,time:t,source:requestInitiator(p,extensionId),destination,
        key:destination==='external'?observer.keyForUrl(p.url):null,annotation:annotations.get(k)??ann(p),
        control:String(p.method||'').toUpperCase()!=='OPTIONS'?controlURLs.get(p.url):null};
      let list=requests.get(k);if(!list)requests.set(k,list=[]);list.push(item);
    }
    if(name==='HTTP_TRANSACTION_SEND_TUNNEL_HEADERS'){
      const target=parseTunnel(p.line,observer);
      if(!target){r.tunnels.unparsed++;continue;}
      if(target.destination==='external'){r.tunnels.seen++;tunnels.push({id:k,key:target.key,time:t});}
    }
  }
  // Bounded explicit dependency traversal. Shared pools/jobs may connect many
  // sources; never choose the nearest candidate from an ambiguous graph. Time
  // is a causality guard only, not a basis for a link.
  function component(start,eventTime){
    const seen=new Set(),q=[[start,0]];let limit=false;
    for(let i=0;i<q.length;i++){
      const [id,d]=q[i];if(seen.has(id))continue;
      if(seen.size>=2000){limit=true;break;}seen.add(id);
      if(d>=14){if((edges.get(id)||[]).some(e=>!seen.has(e.other)))limit=true;continue;}
      for(const edge of edges.get(id)||[]){
        if(Number.isFinite(edge.time)&&Number.isFinite(eventTime)&&Math.abs(edge.time-eventTime)>30000)continue;
        if(!seen.has(edge.other))q.push([edge.other,d+1]);
      }
    }
    return {seen,limit};
  }
  const map=new Map();
  for(const conn of connections){
    if(!conn.clientSocketKey){r.connections.missingKey++;increment(r.connections.diagnostics,'missing-observer-tuple');continue;}
    const candidates=sockets.filter(s=>s.key===conn.clientSocketKey&&validTime(s.t));
    // Gate on a unique tuple for both browser and observer within this launch.
    const same=connections.filter(c=>c.clientSocketKey===conn.clientSocketKey);
    if(candidates.length!==1||same.length!==1){
      increment(r.connections,candidates.length===0?'unmatched':'ambiguous');increment(r.connections.diagnostics,candidates.length===0?'no-netlog-tuple':same.length!==1?'duplicate-observer-tuple':'duplicate-netlog-tuple');continue;
    }
    const s=candidates[0],startMs=observerOriginMs+conn.openedMs,endMs=observerOriginMs+conn.closedMs;
    // Accept occurs on the server slightly before or after connect returns.
    // The generous 2s bound is merely an independent sanity guard on an exact
    // tuple, not permission to correlate by time or destination alone.
    if(Number.isFinite(startMs)&&Math.abs(startMs-s.t)>2000){r.connections.ambiguous++;increment(r.connections.diagnostics,'connect-accept-clock-inconsistent');continue;}
    // SOCKET_ALIVE ends when Chromium disposes the object, not when the peer
    // closes its server TCP socket. Real CI direct receiver closed after 6s
    // while browser ETW disconnect followed roughly 20s after accept. Require
    // causal intervals to overlap, not equal independent lifetime endpoints.
    if((conn.closed&&Number.isFinite(endMs)&&endMs<s.t-2000)||(Number.isFinite(startMs)&&Number.isFinite(s.end)&&s.end<startMs-2000)){r.connections.ambiguous++;increment(r.connections.diagnostics,'disjoint-socket-lifetimes');continue;}
    map.set(conn.id,s);
    r.connections.matchedUnique++;
    r.socketLinks.push({connectionId:conn.id,clientSocketKey:conn.clientSocketKey,peerSocketKey:conn.peerSocketKey??null,kind:conn.kind,phase:conn.phase,
      connectEvent:true,netlogProtocol:'tcp',lifetimeEndObserved:Number.isFinite(s.end),
      netlogBytes:bytes.get(s.id)||null,observerReceivedBytes:conn.receivedBytes??null,observerSentBytes:conn.sentBytes??null,
      classification:conn.classification||'unknown'});
  }
  for(const conn of connections.filter(c=>c.kind==='proxy'&&!c.parsedRequests)){
    const match=map.get(conn.id),classification=conn.classification||'unknown';
    increment(r.unparsedConnections,[classification,match?'exact-netlog-tcp':'no-exact-netlog-tcp'].join('/'));
  }
  const candidateLinks=[];
  for(const t of tunnels){
    const {seen,limit}=component(t.id,t.time);
    if(limit){r.tunnels.ambiguousGraph++;continue;}
    const candidates=proxyEvents.filter(p=>p.transport==='connect'&&p.destinationKey===t.key&&map.has(p.connectionId)&&p.clientSocketKey===map.get(p.connectionId).key&&seen.has(map.get(p.connectionId).id)
      &&map.get(p.connectionId).t<=t.time+2000&&(!Number.isFinite(map.get(p.connectionId).end)||map.get(p.connectionId).end>=t.time-2000));
    if(candidates.length!==1){r.tunnels[candidates.length?'ambiguousGraph':'transportUnlinked']++;continue;}
    const p=candidates[0];
    // A denied CONNECT should be exactly one parsed CONNECT on its TCP
    // connection. Do not select one request from a reused connection.
    if(proxyEvents.filter(x=>x.connectionId===p.connectionId&&x.transport==='connect').length!==1){r.tunnels.ambiguousGraph++;continue;}
    const reqs=[...seen].flatMap(id=>requests.get(id)||[]).filter(x=>x.destination==='external'&&x.key===t.key&&x.time<=t.time+1000&&t.time-x.time<30000);
    if(reqs.length!==1){r.tunnels.requestUnlinked++;continue;}
    candidateLinks.push({proxyEventId:p.seq,connectionId:p.connectionId,clientSocketKey:p.clientSocketKey,peerSocketKey:p.peerSocketKey??null,
      source:reqs[0].source,annotation:reqs[0].annotation,browserAnnotation:browserAnnotation(reqs[0].annotation,version),
      explicitDependency:true,exactTuple:true,oneParsedConnect:true});
  }
  for(const x of candidateLinks){
    if(candidateLinks.filter(y=>y.proxyEventId===x.proxyEventId).length!==1){r.tunnels.ambiguousGraph++;continue;}
    r.exactTunnelLinks.push(x);r.tunnels.exactLinked++;
  }
  // Direct receiver expects the request's own transport, not proxy's outgoing
  // leg. Use exact receiver connection plus explicit dependencies. Identical
  // URL and CDP origin alone prove the request but not OS transport identity.
  for(const ev of serverEvents.filter(e=>e.directEndpoint&&e.completed&&e.matchedControl&&e.method!=='OPTIONS'&&!e.linkedProxyEvent)){
    const sock=map.get(ev.connectionId),reqs=[...requests.values()].flat().filter(x=>x.control===ev.matchedControl);
    const candidates=reqs.filter(x=>{const c=component(x.id,x.time);return !c.limit&&sock&&c.seen.has(sock.id);});
    const out=r.directControls[ev.matchedControl]||={receiverReceipts:0,exactTcpSocketLinks:0,exactRequestSocketLinks:0};
    out.receiverReceipts++;
    if(sock){out.exactTcpSocketLinks++;out.clientSocketKey=ev.clientSocketKey;out.peerSocketKey=ev.peerSocketKey??null;}
    if(candidates.length===1){out.exactRequestSocketLinks++;out.source=candidates[0].source;out.clientSocketKey=ev.clientSocketKey;out.peerSocketKey=ev.peerSocketKey??null;}
  }
  return r;
}
async function readAndRemoveNetLog(file,opts){
  let report;
  try{
    const stat=await fs.stat(file);
    if(!stat.isFile()||stat.size>MAX_BYTES)report={status:'FILE_LIMIT_OR_NOT_REGULAR',socketCorrelation:{status:'BLOCKED'}};
    else{const data=JSON.parse(await fs.readFile(file,'utf8'));report={...parseNetLog(data,opts),socketCorrelation:parseSocketNetLog(data,opts)};}
  }catch{report={status:'UNAVAILABLE_OR_UNPARSEABLE',socketCorrelation:{status:'BLOCKED'}};}
  let cleanupVerified=false;
  try{await fs.rm(file,{force:true,maxRetries:5,retryDelay:200});try{await fs.lstat(file);}catch(e){if(e.code==='ENOENT')cleanupVerified=true;}}
  catch{} // do not export raw path or error text
  if(!cleanupVerified&&report.status==='PARSED')report.status='PARSED_CLEANUP_UNVERIFIED';
  return {...report,cleanupVerified,rawCleanup:cleanupVerified?'ABSENCE_VERIFIED':'UNVERIFIED'};
}
module.exports={parseSocketNetLog,readAndRemoveNetLog,endpoint,browserAnnotation};
