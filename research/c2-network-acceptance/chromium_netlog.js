'use strict';
// Temporary browser-wide NetLog parser, independent from target CDP.
// Official Chromium NetLog event contracts:
// https://chromium.googlesource.com/chromium/src/+/main/net/log/net_log_event_type_list.h
// https://chromium.googlesource.com/chromium/src/+/main/net/log/net_log_util.cc
// Use exact source ids/dependency edges, not destination alone. Raw log is
// never returned, printed or uploaded. All destination keys are ephemeral HMAC.
const fs=require('node:fs/promises');
const {schemeGroup,extensionOrigin}=require('./chromium_cdp');
const MAX_BYTES=64*1024*1024;
const count=(o,k)=>{o[k]=(o[k]||0)+1;};
const sourceKey=s=>s&&Number.isInteger(s.id)&&Number.isInteger(s.type)?s.type+':'+s.id:null;
function requestInitiator(params,extensionId){
  const origin=typeof params.initiator==='string'?params.initiator:'';
  if(extensionId&&extensionOrigin(origin)===extensionId)return 'extension-origin';
  if(/^chrome(?:-untrusted)?:\/\//.test(origin))return 'browser-ui-origin';
  if(schemeGroup(origin)==='loopback')return 'ordinary-loopback-origin';
  // Absent/opaque initiator does not prove browser-internal origin. In
  // particular, request traffic annotation needs version-specific mapping.
  return 'unknown';
}
function parseTunnel(line,observer){
  const m=typeof line==='string'&&line.match(/^CONNECT\s+([^\s/]+)\s+HTTP\/1\.[01]/);
  if(!m)return null;
  try{
    const u=new URL('https://'+m[1]);
    return {key:observer.keyForUrl(u.href),destination:schemeGroup(u.href)};
  }catch{return null;}
}
function parseNetLog(data,{observer,extensionId,controlURLs,launchMs,stopMs,observerOriginMs,proxyEvents=[]}){
  const report={status:'PARSED',eventCount:0,counts:{},controls:{},externalRequests:{},tunnelCounts:{},
    linkedProxyEvents:[],unmatchedTunnelEvents:0,ambiguousTunnelEvents:0,unparsedTunnelEvents:0,clockPlausible:false,
    note:'Only URL_REQUEST_START_JOB initiator origin or unique explicit dependency chain qualifies as source evidence; absent initiator/annotation/destination similarity remains unknown. Default capture, no URL or headers persisted.'};
  const names=data?.constants?.logEventTypes;
  if(!names||!Number.isInteger(names.URL_REQUEST_START_JOB)||!Array.isArray(data.events))return {...report,status:'UNSUPPORTED_FORMAT'};
  const offset=Number(data.constants.timeTickOffset);
  const eventTime=e=>typeof e.time==='string'||typeof e.time==='number'?Number(e.time)+offset:NaN;
  const plausible=t=>Number.isFinite(t)&&t>=launchMs-2000&&t<=stopMs+2000;
  const annotate=new Map(),edges=new Map(),requests=new Map(),tunnels=[];
  function link(a,b){
    if(!a||!b||a===b)return;
    const x=edges.get(a)||new Set();x.add(b);edges.set(a,x);
    const y=edges.get(b)||new Set();y.add(a);edges.set(b,y);
  }
  for(const e of data.events){
    const id=sourceKey(e.source),p=e.params||{};
    // Only the explicit Chromium source_dependency field. Do not infer edges
    // from equal hosts, adjacent event time, process names or IDs.
    if(id&&p.source_dependency)link(id,sourceKey(p.source_dependency));
    if(id&&(e.type===names.REQUEST_ALIVE||e.type===names.URL_REQUEST_ALIVE)&&Number.isInteger(Number(p.traffic_annotation)))
      annotate.set(id,Number(p.traffic_annotation));
  }
  for(const e of data.events){
    const id=sourceKey(e.source),p=e.params||{},time=eventTime(e);
    report.eventCount++;
    if(e.type===names.URL_REQUEST_START_JOB&&typeof p.url==='string'&&id){
      const destination=schemeGroup(p.url),source=requestInitiator(p,extensionId);
      const key=destination==='external'?observer.keyForUrl(p.url):null;
      const annotation=annotate.get(id)??(Number.isInteger(Number(p.traffic_annotation))?Number(p.traffic_annotation):null);
      const item={id,destination,key,source,time,annotation};
      const items=requests.get(id)||[];items.push(item);requests.set(id,items);
      count(report.counts,destination+'/'+source);
      if(destination==='external')count(report.externalRequests,[source,key||'unknown',annotation??'no-annotation'].join('/'));
      const control=String(p.method||'').toUpperCase()!=='OPTIONS'?controlURLs.get(p.url):null;
      if(control){const c=report.controls[control]||={events:0,sources:{},calibratedProxyReceipts:0};c.events++;count(c.sources,source);
        const exact=proxyEvents.filter(x=>x.matchedControl===control&&x.method!=='OPTIONS'&&Math.abs(observerOriginMs+x.elapsedMs-time)<=1000);
        if(plausible(time)&&exact.length===1)c.calibratedProxyReceipts++;}
    }
    if(Number.isInteger(names.HTTP_TRANSACTION_SEND_TUNNEL_HEADERS)&&e.type===names.HTTP_TRANSACTION_SEND_TUNNEL_HEADERS){
      const target=parseTunnel(p.line,observer);
      if(!target){report.unparsedTunnelEvents++;continue;}
      if(target.destination==='external')tunnels.push({id,key:target.key,time});
    }
  }
  report.clockPlausible=tunnels.length>0?tunnels.every(t=>plausible(t.time)):
    [...requests.values()].flat().some(r=>plausible(r.time));
  // Traverse only explicit dependency edges; if reuse/shared network jobs
  // create multiple candidate URL_REQUEST ids, keep ambiguous rather than
  // selecting by nearest timestamp or matching destination alone.
  const linkResults=[];
  for(const tunnel of tunnels){
    const visited=new Set(),queue=tunnel.id?[[tunnel.id,0]]:[];
    const candidates=new Map();
    for(let i=0;i<queue.length&&visited.size<1000;i++){
      const [id,depth]=queue[i];if(visited.has(id))continue;visited.add(id);
      for(const r of requests.get(id)||[]){
        if(r.destination==='external'&&r.key&&r.key===tunnel.key&&
          Number.isFinite(r.time)&&Number.isFinite(tunnel.time)&&r.time<=tunnel.time+50&&tunnel.time-r.time<30000)
          candidates.set(r.id,r);
      }
      if(depth<10)for(const n of edges.get(id)||[])if(!visited.has(n))queue.push([n,depth+1]);
    }
    const candidate=candidates.size===1?[...candidates.values()][0]:null;
    const source=candidate?.source||'unknown';
    count(report.tunnelCounts,[source,tunnel.key||'unknown',candidate?.annotation??'no-annotation'].join('/'));
    const matches=report.clockPlausible&&tunnel.key?proxyEvents.filter(x=>x.transport==='connect'&&
      x.destinationKey===tunnel.key&&Math.abs(observerOriginMs+x.elapsedMs-tunnel.time)<=250):[];
    linkResults.push({matched:matches.length===1?matches[0].seq:null,source,requestCandidates:candidates.size,
      destinationKey:tunnel.key,annotation:candidate?.annotation??null});
  }
  // One-to-one transport correlation; ambiguous rapid same-destination
  // attempts remain unresolved. Never assert a tunnel was forwarded.
  const used=new Map();
  for(const r of linkResults)if(r.matched!==null)used.set(r.matched,(used.get(r.matched)||0)+1);
  for(const r of linkResults){
    if(r.matched===null){report.unmatchedTunnelEvents++;continue;}
    if(used.get(r.matched)!==1||r.requestCandidates!==1){report.ambiguousTunnelEvents++;continue;}
    report.linkedProxyEvents.push({proxyEventId:r.matched,source:r.source,
      destinationKey:r.destinationKey,annotation:r.annotation,explicitDependency:true});
  }
  return report;
}
async function readAndRemoveNetLog(file,opts){
  try{
    const stat=await fs.stat(file);
    if(!stat.isFile()||stat.size>MAX_BYTES)return {status:'FILE_LIMIT_OR_NOT_REGULAR'};
    return parseNetLog(JSON.parse(await fs.readFile(file,'utf8')),opts);
  }catch{return {status:'UNAVAILABLE_OR_UNPARSEABLE'};}
  finally{await fs.rm(file,{force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
}
module.exports={parseNetLog,readAndRemoveNetLog,requestInitiator,parseTunnel};
