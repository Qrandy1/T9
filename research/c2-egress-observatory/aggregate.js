#!/usr/bin/env node
'use strict';
// Aggregate already sanitized reports; no raw traffic, profiles, or NetLog.
// Independent event/channel/transport counts are not added into a fictitious total.
const fs=require('node:fs');const path=require('node:path');const {evaluateGate}=require('./gate');const {validateBinding}=require('./runtime_binding');
const n=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const maxKnown=(...values)=>values.every(v=>n(v)!==null)?Math.max(...values):null;
const list=v=>Array.isArray(v)?v:[];
const sum=v=>v.every(x=>n(x)!==null)?v.reduce((a,b)=>a+b,0):null;
function browserRole(role){return typeof role==='string'&&(/^(chromium|firefox)-(main|child|network-service|renderer)$/.test(role)||role==='browser-helper');}
function etwCorrelation(chrome,etw){
  const flows=list(etw?.flows),processes=list(etw?.processes),generations=list(chrome?.netlogGenerations);
  const cdp=list(chrome?.cdpGenerations);
  const out={status:etw?.status||'BLOCKED',sharedKey:chrome?.socketKeyShared===true,
    matchedSockets:0,matchedTcpEventNoConnid:0,legacyTupleOrientationCollisions:0,unmatchedSockets:0,ambiguousSockets:0,exactTunnelTriples:0,exactAnnotationTriples:0,exactExtensionTriples:0,tcpEventNoConnidTunnelTriples:0,tcpEventNoConnidAnnotationTriples:0,tcpEventNoConnidExtensionTriples:0,directControls:[],directCycleControls:[],helperControls:[],unparsed:{},byGeneration:{},proxyToOs:{observed:0,exact:0,tcpEventNoConnid:0,unknown:0,byGenerationClass:{}},browserGenerations:{expected:cdp.length,matchedUnique:0,missing:0,ambiguous:0,allObservedStopped:false}};
  // Calibration is independent of browser launch. Helper request and response
  // are literal loopback, and the same HMAC key identifies the observed tuple.
  for(const h of list(etw?.helperResults))for(const r of list(h.receipt?.rows)){
    const candidates=flows.filter(f=>f.socketKey===r.socketKey&&f.protocol===r.protocol);
    const f=candidates[0],ps=f?processes.filter(p=>p.process===f.process&&p.role==='test-host'&&p.generation===null):[],proc=ps[0];
    const common=etw?.started===true&&h.exit===0&&r.receipt===true&&candidates.length===1&&f.role==='test-host'&&f.generation===null&&ps.length===1&&proc.stopEvidence==='kernel-process-stop'&&Number.isFinite(proc.startMs)&&Number.isFinite(proc.stopMs)&&Number.isFinite(f.firstMs)&&Number.isFinite(f.lastMs)&&proc.startMs<=f.firstMs&&f.lastMs>=f.firstMs&&f.lastMs<=proc.stopMs&&Number.isFinite(r.startMs)&&Number.isFinite(r.endMs)&&f.firstMs>=r.startMs-1000&&f.firstMs<=r.endMs+1000&&f.lastMs>=r.startMs-1000&&f.lastMs<=r.endMs+1000;
    const peers=typeof r.peerSocketKey==='string'&&r.peerSocketKey!==r.socketKey?flows.filter(x=>x.socketKey===r.peerSocketKey&&x.protocol===r.protocol):[],peer=peers[0];
    const pproc=peer?processes.filter(p=>p.process===peer.process&&p.role==='test-host'&&p.generation===null):[];
    const peerOK=common&&peers.length===1&&pproc.length===1&&peer.role==='test-host'&&peer.generation===null&&peer.process===f.process&&pproc[0].stopEvidence==='kernel-process-stop'&&Number.isFinite(peer.firstMs)&&Number.isFinite(peer.lastMs)&&peer.firstMs>=pproc[0].startMs&&peer.lastMs>=peer.firstMs&&peer.lastMs<=pproc[0].stopMs&&peer.firstMs<=f.lastMs&&f.firstMs<=peer.lastMs;
    const tcpDirections=peerOK&&r.protocol==='tcp'&&f.connectCount===1&&f.acceptCount===0&&f.reconnectCount===0&&peer.connectCount===0&&peer.acceptCount===1&&peer.reconnectCount===0;
    // The DNS helper validates an exact local question/answer in its own
    // per-instance resolver. ETW must independently observe both directions
    // on distinct tuples; neither a conventional port nor this helper is
    // a browser DNS provider proof. A plain UDP control needs only send/recv.
    const udpDirections=peerOK&&r.protocol==='udp'&&f.sendCount>0&&peer.receiveCount>0&&((r.kind==='direct-udp')||(r.kind==='direct-dns'&&f.receiveCount>0&&peer.sendCount>0));
    const direction=(tcpDirections&&list(f.tcpConnectionKeys).length===1)||udpDirections;
    const eventNoConnid=tcpDirections&&Array.isArray(f.tcpConnectionKeys)&&f.tcpConnectionKeys.length===0&&Array.isArray(peer.tcpConnectionKeys)&&peer.tcpConnectionKeys.length===0;
    // First-run merged orientation is a diagnostic only, never a corrected proof.
    const legacyOrientationCollision=!!(common&&r.protocol==='tcp'&&!r.peerSocketKey&&f.connectCount===1&&f.acceptCount===1);
    out.helperControls.push({phase:h.phase,kind:r.kind,protocol:r.protocol,receipt:r.receipt===true,matchedCandidates:candidates.length,matchedPeerCandidates:peers.length,passed:!!direction,passedTcpEventNoConnid:!!eventNoConnid,legacyOrientationCollision});
  }
  if(!out.sharedKey||!Array.isArray(etw?.flows)||etw.started!==true)return out;
  function link(key,g,explicitPeerKey){
    const c=cdp.find(x=>x.generation===g.generation)||g;
    if(typeof key!=='string'||!Number.isFinite(c.launchMs)||!Number.isFinite(c.stopMs))return {status:'no-window-or-key'};
    // Exact per-run TCP tuple identity + unique connect instance within the
    // observed browser process period. Time is only a sanity constraint, not
    // an identity key. No host-name/annotation/baseline inference.
    const candidates=flows.filter(f=>f.socketKey===key&&f.protocol==='tcp');
    const outbound=candidates.filter(f=>f.role==='chromium-network-service'&&f.connectCount===1&&f.acceptCount===0&&f.reconnectCount===0&&Array.isArray(f.tcpConnectionKeys)&&f.tcpConnectionKeys.length===0);
    const peers=typeof explicitPeerKey==='string'&&explicitPeerKey!==key?flows.filter(f=>f.socketKey===explicitPeerKey&&f.protocol==='tcp'):[];
    const peer=peers[0], lower=candidates.length===1&&outbound.length===1&&peers.length===1&&peer.role==='test-host'&&peer.generation===null&&peer.connectCount===0&&peer.acceptCount===1&&peer.reconnectCount===0&&Array.isArray(peer.tcpConnectionKeys)&&peer.tcpConnectionKeys.length===0;
    if(candidates.length!==1){const legacy=!explicitPeerKey&&candidates.length===2&&outbound.length===1&&candidates.some(f=>f.role==='test-host'&&f.generation===null&&f.connectCount===0&&f.acceptCount===1);return {status:legacy?'legacy-orientation-collision':candidates.length?'ambiguous':'unmatched'};}
    const f=candidates[0];if(!browserRole(f.role)||typeof f.generation!=='string')return {status:'not-browser-owned'};
    if(!lower&&(f.connectCount!==1||f.acceptCount!==0||f.reconnectCount!==0||list(f.tcpConnectionKeys).length!==1))return {status:'ambiguous-connect-instance'};
    const ps=processes.filter(p=>p.process===f.process),proc=ps[0];
    if(ps.length!==1||proc.generation!==f.generation||proc.role!==f.role||!Number.isFinite(proc.startMs)||proc.startMs<c.launchMs-1000||proc.startMs>c.stopMs||!Number.isFinite(f.firstMs)||f.firstMs<proc.startMs||f.firstMs<c.launchMs-1000||f.firstMs>c.stopMs+1000||!Number.isFinite(f.lastMs)||f.lastMs<f.firstMs||f.lastMs>c.stopMs+1000)return {status:'outside-observed-process-window'};
    if(proc.stopEvidence!=='kernel-process-stop'||!Number.isFinite(proc.stopMs)||proc.stopMs<f.lastMs||proc.stopMs>c.stopMs+1000)return {status:'lifecycle-unverified'};
    if(lower){const pps=processes.filter(p=>p.process===peer.process),pp=pps[0];
      const roots=processes.filter(p=>p.generation===f.generation&&p.role==='chromium-main'&&p.stopEvidence==='kernel-process-stop'&&Number.isFinite(p.startMs)&&Number.isFinite(p.stopMs)&&p.startMs>=c.launchMs-1000&&p.startMs<=f.firstMs&&p.stopMs>=f.lastMs&&p.stopMs<=c.stopMs+1000);
      if(roots.length!==1||pps.length!==1||pp.role!=='test-host'||pp.generation!==null||pp.stopEvidence!=='kernel-process-stop'||!Number.isFinite(pp.startMs)||!Number.isFinite(pp.stopMs)||!Number.isFinite(peer.firstMs)||!Number.isFinite(peer.lastMs)||peer.firstMs<pp.startMs||peer.lastMs<peer.firstMs||peer.lastMs>pp.stopMs||peer.firstMs<c.launchMs-1000||peer.lastMs>c.stopMs+1000||peer.firstMs>f.lastMs||f.firstMs>peer.lastMs)return {status:'peer-or-root-lifecycle-unverified'};
      return {status:'exact-owned-tcp-event-no-connid',role:f.role,generation:f.generation,connectCount:f.connectCount};}
    return {status:'exact-owned-tcp',role:f.role,generation:f.generation,connectCount:f.connectCount};
  }
  const matchedRoots=new Set();
  for(const g of cdp){
    const roots=processes.filter(p=>p.role==='chromium-main'&&Number.isFinite(p.startMs)&&Number.isFinite(p.stopMs)&&p.stopEvidence==='kernel-process-stop'&&p.startMs>=g.launchMs-1000&&p.startMs<=g.stopMs&&p.stopMs>=p.startMs&&p.stopMs<=g.stopMs+1000);
    if(roots.length===1&&!matchedRoots.has(roots[0].process)){matchedRoots.add(roots[0].process);out.browserGenerations.matchedUnique++;}else if(roots.length)out.browserGenerations.ambiguous++;else out.browserGenerations.missing++;
  }
  out.browserGenerations.allObservedStopped=cdp.length>0&&out.browserGenerations.matchedUnique===cdp.length&&processes.filter(p=>p.role==='chromium-main').length===cdp.length;
  // Independent proxy/receiver→OS link does not require NetLog to have parsed a
  // request. This is especially important for socket closures with no HTTP
  // request; no extension/browser subsystem cause is inferred from this link.
  const connections=[...list(chrome.observer?.proxy?.connectionObservations),...list(chrome.observer?.loopbackServer?.connectionObservations).filter(c=>c.kind==='direct-fixture')];
  for(const c of connections){
    out.proxyToOs.observed++;const start=chrome.observerOriginMs+c.openedMs;
    const possible=cdp.filter(g=>Number.isFinite(start)&&Number.isFinite(g.launchMs)&&Number.isFinite(g.stopMs)&&g.launchMs<=start&&start<=g.stopMs);
    const unique=c.clientSocketKey&&connections.filter(x=>x.clientSocketKey===c.clientSocketKey||x.id===c.id).length===1;
    const m=possible.length===1&&unique?link(c.clientSocketKey,possible[0],c.peerSocketKey):{status:'ambiguous-window-or-tuple'};
    if(m.status==='exact-owned-tcp')out.proxyToOs.exact++;else if(m.status==='exact-owned-tcp-event-no-connid')out.proxyToOs.tcpEventNoConnid++;else{out.proxyToOs.unknown++;if(m.status==='legacy-orientation-collision')out.legacyTupleOrientationCollisions++;}
    const generation=possible.length===1?possible[0].generation:'unbounded';const label=`${generation}/${c.kind||'unknown'}/${c.classification||'unknown'}/${m.status}`;
    out.proxyToOs.byGenerationClass[label]=(out.proxyToOs.byGenerationClass[label]||0)+1;
  }
  const peerFor=(id,key,explicit)=>{const cs=connections.filter(c=>c.id===id&&c.clientSocketKey===key);return cs.length===1&&(!explicit||!cs[0].peerSocketKey||explicit===cs[0].peerSocketKey)?explicit||cs[0].peerSocketKey:null;};
  for(const g of generations){
    const sc=g.socketCorrelation||{},sockets=list(sc.socketLinks),links=list(sc.exactTunnelLinks);let confirmed=0,eventNoConnid=0;
    const matches=new Map();for(const s of sockets){const duplicate=sockets.filter(x=>x.connectionId===s.connectionId||x.clientSocketKey===s.clientSocketKey).length!==1;const m=duplicate?{status:'ambiguous'}:link(s.clientSocketKey,g,peerFor(s.connectionId,s.clientSocketKey,s.peerSocketKey));matches.set(s.connectionId,m);if(m.status==='exact-owned-tcp'){out.matchedSockets++;confirmed++;}else if(m.status==='exact-owned-tcp-event-no-connid'){out.matchedTcpEventNoConnid++;eventNoConnid++;}else if(m.status==='ambiguous')out.ambiguousSockets++;else out.unmatchedSockets++;
      if(s.classification&&s.classification.startsWith('unparsed-')){const k=s.classification+'/'+m.status;out.unparsed[k]=(out.unparsed[k]||0)+1;}}
    out.byGeneration[g.generation]={netlogExactSockets:sockets.length,etwExactSockets:confirmed,etwTcpEventNoConnid:eventNoConnid};
    if(g.generation.startsWith('runtime-'))for(const t of links){if(links.filter(x=>x.proxyEventId===t.proxyEventId||x.connectionId===t.connectionId).length===1&&t.explicitDependency===true&&t.exactTuple===true&&t.oneParsedConnect===true&&['exact-owned-tcp','exact-owned-tcp-event-no-connid'].includes(matches.get(t.connectionId)?.status)){
      if(matches.get(t.connectionId).status==='exact-owned-tcp'){out.exactTunnelTriples++;if(t.browserAnnotation==='browser-autofill-annotation'&&t.source!=='extension-origin')out.exactAnnotationTriples++;if(t.source==='extension-origin')out.exactExtensionTriples++;}
      else{out.tcpEventNoConnidTunnelTriples++;if(t.browserAnnotation==='browser-autofill-annotation'&&t.source!=='extension-origin')out.tcpEventNoConnidAnnotationTriples++;if(t.source==='extension-origin')out.tcpEventNoConnidExtensionTriples++;}
    }}
  }
  const regular=list(chrome?.directControlEvidence),cycle=list(chrome?.workerCycleControls).filter(c=>c.direct===true);
  for(const [controls,output] of [[regular,out.directControls],[cycle,out.directCycleControls]])for(const c of controls){
    const g=generations.find(x=>x.generation===c.expectedPhase);
    const match=g&&c.socket?.clientSocketKey?link(c.socket.clientSocketKey,g,peerFor(connections.find(x=>x.clientSocketKey===c.socket.clientSocketKey)?.id,c.socket.clientSocketKey,c.socket.peerSocketKey)):{status:'no-direct-key'};
    const unique=[...regular,...cycle].filter(x=>x.id===c.id).length===1;
    const transport=unique&&c.execution===true&&c.observedDirect===true&&c.expectedCDPSourceSeen===true&&c.socket?.exactTcpSocketLinks===1;
    const proved=transport&&c.passed===true&&c.socket?.exactRequestSocketLinks===1;
    output.push({id:c.id,source:c.expectedSource,nativePassed:c.passed===true,osStatus:match.status,transportObserved:!!(transport&&match.status==='exact-owned-tcp'),passed:!!(proved&&match.status==='exact-owned-tcp'),transportTcpEventNoConnid:!!(transport&&match.status==='exact-owned-tcp-event-no-connid'),passedTcpEventNoConnid:!!(proved&&match.status==='exact-owned-tcp-event-no-connid')});
  }
  return out;
}
function bindingProjection(before,after){
  const a=before?.binding,b=after?.binding;const verified=validateBinding(a,b).pass&&after?.comparison?.pass===true;
  const files=[];for(const [target,p] of Object.entries(a?.packages||{}))for(const [name,v] of Object.entries(p.files||{}))files.push({path:`${target}/${name}`,bytes:v.bytes,sha256:v.sha256});
  return {valid:verified,unchanged:verified,commit:a?.commit,tree:a?.tree,files,expectedFiles:52};
}
function chromeLane(r,o){if(!r)return null;
  const aliases={ordinary:'page',worker:'background',options:'options',content:'content',webframe:'frame',renderer:'renderer'};
  const expectedSources={ordinary:'ordinary-page',worker:'extension-worker',options:'extension-page',content:'extension-content',webframe:'ordinary-page',renderer:'extension-iframe'};
  const controlPrerequisites=r.requiredControlPass===true&&r.additionalControlPass===true&&r.controlRestartProof===true&&r.controlBrowserPidChanged===true;
  const runtimeRestart=r.runtimeRestartProof===true&&r.runtimeBrowserPidChanged===true;
  const controls=list(r.controlEvidence).filter(c=>!c.direct&&!String(c.id).includes('-cycle')).map(c=>{
    const id=/^(before|after)-(ordinary|worker|options|content|webframe|renderer)$/.exec(String(c.id||''));
    const generation=id?.[1]??null,kind=id?.[2],expectedPhase='controls-'+generation;
    // Content isolated-world control is proven by CDP; NetLog's principal
    // is ordinary-loopback here, not evidence that arbitrary content is ordinary.
    const netlogOrigin=['ordinary','webframe','content'].includes(kind)?'ordinary-loopback-origin':'extension-origin';
    return {generation,source:aliases[kind]??null,linked:!!id&&controlPrerequisites&&c.expectedSource===expectedSources[kind]&&c.expectedPhase===expectedPhase&&c.netlog?.generation===expectedPhase&&c.independentlyObserved===true&&c.netlog?.calibratedProxyReceipts>0&&c.netlog?.sources?.[netlogOrigin]>0};
  });
  const etw=etwCorrelation(r,o);const browserFlows=list(o?.flows).filter(f=>browserRole(f.role)&&f.generation!==null);
  const flowCounts={};for(const f of browserFlows){const key=`${f.protocol}/${f.destinationClass}/${f.portClass}`;flowCounts[key]=(flowCounts[key]||0)+1;}
  const os={status:o?.status,ownedTreeVerified:o?.started===true&&etw.browserGenerations.allObservedStopped===true&&o.coverage?.processLimitLoss===0&&o.coverage?.missingStops===0&&o.coverage?.ownedParentOutsideKnownLifetime===0&&o.coverage?.reusedPidMissingStop===0,
    // Metadata session was active across launches, but coverage can be lost.
    launchThroughShutdown:o?.started===true&&o.stopped===true&&etw.browserGenerations.allObservedStopped===true&&o.coverage?.missingStops===0&&o.consumerError==null&&o.lostSession===0&&o.lostConsumer===0,
    tcp:etw.directControls.some(c=>c.passed||c.passedTcpEventNoConnid),udp:false,dns:false,
    directBypass:['before-directordinary','after-directordinary'].every(id=>etw.directControls.some(c=>c.id===id&&c.source==='ordinary-page'&&(c.passed||c.passedTcpEventNoConnid))),
    bgBypass:['before-directworker','after-directworker'].every(id=>etw.directControls.some(c=>c.id===id&&c.source==='extension-worker'&&(c.passed||c.passedTcpEventNoConnid))),
    lost:maxKnown(o?.lostSession,o?.lostConsumer,o?.coverage?.processLimitLoss,o?.coverage?.flowLimitLoss,o?.coverage?.connectionKeyLimitLoss),
    unknown:maxKnown(o?.coverage?.ownedPidOutsideKnownLifetime,o?.coverage?.unattributableFailureSchemaEvents,o?.coverage?.reusedPidMissingStop,o?.coverage?.missingStops,browserFlows.filter(f=>f.destinationClass==='unknown-unspecified'||f.destinationClass==='nonloopback').length),
    unparsed:maxKnown(o?.coverage?.ownedParseErrors,o?.coverage?.ownedUnparsedEvents)};
  const network={t9External:maxKnown(r.runtimeExternalExtensionCDP,r.runtimeNetlogExtensionExternal,r.runtimeExactSocketTunnelExtension),
    // Raw CONNECT unknown is preserved, rather than subtracting annotation-only
    // or partial exact links from the count. Exact resolved links reported separately.
    unattributed:maxKnown(r.runtimeProxyUnattributed,r.runtimeNetlogUnknownExternal,r.runtimeExternalUnknownCDP,r.runtimeUnrecognizedLoopbackPaths),unparsed:n(r.runtimeUnparsedProxyConnections),markerHits:n(r.runtimeMarkerOnAnyObservedRequest),
    lost:maxKnown(r.runtimeTargetAttachFailures,r.runtimeTargetNetworkFailures,r.runtimeProxyParserErrors,runtimeRestart?0:null,r.netlogCleanupAllVerified===true&&r.tempCleanupVerified===true?0:null),preAttachCovered:false,postWorkerCovered:false};
  return {browser:'Chromium',started:list(r.cdpGenerations).length>0,controls,runtimeRows:r.scenarios,baselineRows:r.baselineScenarios,network,os,
    details:{browserStatus:r.status,packageUnchanged:r.distribution?.unchanged===true,rawProxyUnknown:n(r.runtimeProxyUnattributed),netlogUnknown:n(r.runtimeNetlogUnknownExternal),exactSocketTunnelLinks:n(r.runtimeExactSocketTunnelLinks),exactSocketAnnotationLinks:n(r.runtimeExactSocketTunnelBrowserAnnotation),workerCyclePass:r.workerCyclePass===true,controlPrerequisites,runtimeRestart,netlogCleanupAllVerified:r.netlogCleanupAllVerified===true,tempCleanupVerified:r.tempCleanupVerified===true,workerLifecycle:list(r.controls).map(c=>({generation:c.generation??null,stopped:c.workerCycle?.stopped===true,woke:c.workerCycle?.woke===true,newTarget:c.workerCycle?.newTarget===true,instanceChanged:c.workerCycle?.instanceChanged===true,cdpTargetObserved:c.workerCycle?.cdpTargetObserved===true,stopEvidence:c.workerCycle?.stopEvidence??null,method:c.workerCycle?.method??null,reason:c.workerCycle?.reason??null})),workerCycleControls:list(r.workerCycleControls).map(c=>({id:c.id??null,expectedSource:c.expectedSource??null,expectedPhase:c.expectedPhase??null,direct:c.direct===true,execution:c.execution===true,passed:c.passed===true})),unparsedConnections:r.runtimeUnparsedConnectionsDetailed||{},etw,flowCounts}};
}
function firefoxLane(r,o){if(!r)return null;
  const sources={page:'page',background:'background',options:'options',content:'content',frameContent:'frame',extensionIframe:'renderer'};
  const controlPrerequisites=r.proxyNativeControlsComplete===true&&r.restarts===true;
  const controls=list(r.controls).map(c=>{const id=/^control-(initial|restart)-(page|background|options|content|frameContent|extensionIframe)$/.exec(String(c.id||''));
    return {generation:id?id[1]==='initial'?'before':'after':null,source:id?sources[id[2]]:null,linked:!!id&&controlPrerequisites&&c.expectedSource===id[2]&&c.expectedPhase===`control-${id[1]}-installed`&&c.observedViaProxy===true&&c.directOrUnlinkedReceipts===0&&c.nativeExpectedObserved===true};});
  const runs=list(r.runs),runtime=runs.filter(x=>x.kind==='unmodified-runtime'),baseline=runs.filter(x=>x.kind==='no-extension-reference');
  const nativeLoss=runs.length===6?maxKnown(...runs.flatMap(x=>[x.native?.errorCount,x.native?.overflow,x.native?.activity?.errorCount,x.native?.activity?.overflow])):null;
  const coverageLoss=nativeLoss>0?nativeLoss:r.nativeCoverage===true&&r.nativeActivityCoverage===true&&r.restarts===true&&nativeLoss===0?0:null;
  const osControls=list(o?.control_matches),direct=list(r.exactCorrelation?.directControls);
  const exact=id=>direct.some(c=>c.id===id&&c.exactDirectNative===true)&&osControls.some(c=>c.id===id&&c.match==='OBSERVED_EXACT_OWNED_TUPLE');
  const ids=['control-initial-direct-page','control-restart-direct-page','control-initial-direct-background','control-restart-direct-background'];
  const os={status:o?.status,ownedTreeVerified:false,launchThroughShutdown:false,tcp:osControls.some(c=>c.match==='OBSERVED_EXACT_OWNED_TUPLE'&&c.protocol==='TCP'),udp:false,dns:false,directBypass:ids.slice(0,2).every(exact),bgBypass:ids.slice(2).every(exact),lost:null,unknown:null,unparsed:n(o?.malformed_or_missing_control_sidecar_count)};
  const network={t9External:n(r.externalNativeChannels?.extension),unattributed:maxKnown(r.proxyRuntime?.externalUnattributed,r.externalNativeChannels?.unknown,r.proxyRuntime?.unknown,r.proxyRuntime?.unregisteredLoopback,r.proxyRuntime?.unrecognizedLoopbackRoutes,r.proxyRuntime?.directOrUnlinkedReceipts),unparsed:n(r.proxyRuntime?.unparsedConnections),markerHits:n(r.registeredMarkerRuntimeProxyHits),lost:coverageLoss,preAttachCovered:false,postWorkerCovered:false};
  return {browser:'Firefox',started:list(r.runs).length>0,controls,runtimeRows:runtime.flatMap(x=>list(x.actions)),baselineRows:baseline.flatMap(x=>list(x.actions)),network,os,
    details:{browserStatus:r.networkStatus,packageUnchanged:r.unchangedRuntime===true,rawProxyUnknown:n(r.proxyRuntime?.externalUnattributed),proxyUnknownClasses:{unknown:n(r.proxyRuntime?.unknown),unregisteredLoopback:n(r.proxyRuntime?.unregisteredLoopback),unrecognizedLoopbackRoutes:n(r.proxyRuntime?.unrecognizedLoopbackRoutes),directOrUnlinkedReceipts:n(r.proxyRuntime?.directOrUnlinkedReceipts)},nativeCoverage:r.nativeCoverage===true,nativeActivityCoverage:r.nativeActivityCoverage===true,controlPrerequisites,nativeLoss,baselineActionsComplete:r.baselineActionsComplete===true,nativeChannels:r.externalNativeChannels,exactCorrelationCounts:r.exactCorrelation?.summary||{},directControls:direct,osControlMatches:osControls,osSnapshotClasses:o?.distinct_owned_socket_tuples_by_role_protocol_scope_state||{},osSamplingGapMs:o?.max_sample_start_gap_ms??null}};
}
function summarize({before,after,firefoxBefore,firefoxAfter,chrome,windows,firefox,linux}){
  const runtimeBinding=bindingProjection(before,after),lanes=[chromeLane(chrome,windows),firefoxLane(firefox,linux)].filter(Boolean);
  const ffBinding=bindingProjection(firefoxBefore,firefoxAfter);
  const laneBindings={};
  const label=b=>({verified:b.valid&&b.unchanged,commit:b.commit??null,tree:b.tree??null,fileCount:b.files.length});
  if(chrome)laneBindings.Chromium=label(runtimeBinding);
  if(firefox){
    if(chrome||firefoxBefore||firefoxAfter){
      laneBindings.Firefox=label(ffBinding);
      const sorts=files=>JSON.stringify([...files].sort((a,b)=>a.path.localeCompare(b.path)));
      if(!ffBinding.valid||!ffBinding.unchanged||before?.binding?.runtimeBase!==firefoxBefore?.binding?.runtimeBase||sorts(runtimeBinding.files)!==sorts(ffBinding.files))runtimeBinding.unchanged=false;
    }else laneBindings.Firefox=label(runtimeBinding);
  }
  // Package identity is independently checked both by binding and browser runner.
  for(const lane of lanes)if(lane.details.packageUnchanged!==true)runtimeBinding.unchanged=false;
  let result=evaluateGate({runtimeBinding,lanes});
  if(before?.binding?.runtimeBase===require('./runtime_binding').BASE)result=require('./candidate_supplement').addCandidateSupplement(result,{firefox,chrome});
  return {...result,laneBindings,observations:Object.fromEntries(lanes.map(l=>[l.browser,l.details]))};
}
function main(args){const opts={};for(const a of args){const m=/^--(before|after|firefox-before|firefox-after|chrome|windows|firefox|linux|output)=(.+)$/.exec(a);if(!m||opts[m[1]])throw Error('invalid args');opts[m[1]]=m[2];}
  if(!opts.output)throw Error('--output required');const data={};for(const k of ['before','after','firefox-before','firefox-after','chrome','windows','firefox','linux']){const field=k==='firefox-before'?'firefoxBefore':k==='firefox-after'?'firefoxAfter':k;if(opts[k]&&fs.existsSync(opts[k]))try{data[field]=JSON.parse(fs.readFileSync(opts[k],'utf8').replace(/^\uFEFF/,''));}catch{data[field]=null;}}
  const result=summarize(data);fs.writeFileSync(path.resolve(opts.output),JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});console.log('[C2-EGRESS-GATE] '+JSON.stringify(result));return result.status==='PASS'?0:1;}
if(require.main===module){try{process.exitCode=main(process.argv.slice(2));}catch(e){console.error('Aggregate BLOCKED: '+e.name);process.exitCode=2;}}
module.exports={etwCorrelation,bindingProjection,chromeLane,firefoxLane,summarize};
