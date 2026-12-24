'use strict';
// Native channel/transport metadata only. Never assign origins from destination
// resemblance, counts, time overlap or no-extension reference alone.
const inRun=(phase,label)=>typeof phase==='string'&&(phase===label||phase.startsWith(label+'-'));
const uniq=a=>[...new Set(a)];
function correlateFirefox({runs,proxy,directRows=[]}){
  const connections=proxy.connectionObservations||[],events=proxy.events||[];
  const results=[],direct=[],summary={};
  for(const run of runs){
    const label=run.label;if(!label)continue;
    const native=run.native||{},activity=native.activity||{};
    const usable=activity.installed===true&&activity.errorCount===0&&activity.overflow===0&&native.errorCount===0&&native.overflow===0;
    const rows=native.rows||[], samples=activity.samples||[];
    const keysFor=ordinal=>uniq(samples.filter(x=>x.ordinal===ordinal&&x.clientSocketKey).map(x=>x.clientSocketKey));
    const nativeForKey=key=>rows.filter(r=>r.ordinal!=null&&keysFor(r.ordinal).includes(key));
    const generationEvents=events.filter(e=>inRun(e.phase,label));
    const generationConnections=connections.filter(c=>inRun(c.phase,label));
    for(const ev of generationEvents.filter(e=>e.category==='external-destination-unattributed'&&e.transport==='connect')){
      const out={label,seq:ev.seq,connectionId:ev.connectionId??null,status:'unknown',reason:'unresolved'};
      if(!usable)out.reason='native-activity-unavailable-or-incomplete';
      else if(!ev.clientSocketKey||ev.connectionId==null)out.reason='proxy-tuple-or-connection-id-unavailable';
      else{
        const cs=generationConnections.filter(x=>x.clientSocketKey===ev.clientSocketKey);
        const c=cs.find(x=>x.id===ev.connectionId);
        // A tuple is transport identity only when it is unique within this
        // disposable process generation. A pooled/multiple-request transport
        // cannot establish this CONNECT's exact channel.
        if(cs.length!==1||!c)out.reason='ambiguous-or-missing-proxy-connection';
        else if(c.parsedRequests!==1||!c.closed)out.reason='not-single-closed-connect-transport';
        else if(generationEvents.filter(e=>e.connectionId===ev.connectionId).length!==1)out.reason='multiple-proxy-events';
        else{
          const rs=nativeForKey(ev.clientSocketKey);
          const ordinals=uniq(rs.map(r=>r.ordinal));
          // Samples for unseen IDs leave a possible competing channel. IDs
          // can exist preobserver or after a redirection; reject ambiguity.
          const observedOrdinals=uniq(samples.filter(s=>s.clientSocketKey===ev.clientSocketKey).map(s=>s.ordinal));
          if(rs.length===0)out.reason='no-native-channel-with-exact-socket';
          else if(ordinals.length!==1||observedOrdinals.length!==1)out.reason='ambiguous-native-channel';
          else if(keysFor(ordinals[0]).length!==1)out.reason='native-channel-used-multiple-sockets';
          else if(rs.some(r=>r.scheme!=='https'||r.local||r.destinationKey!==ev.destinationKey))out.reason='native-channel-destination-or-protocol-mismatch';
          else if(uniq(rs.map(r=>r.attribution)).length!==1||!['browser-system-principal','t9-extension','loopback-page'].includes(rs[0].attribution))out.reason='native-principal-unknown-or-conflicting';
          else{out.status=rs[0].attribution;out.reason='exact-same-generation-unique-tcp-tuple-and-native-channel';out.nativeOrdinal=ordinals[0];}
        }
      }
      results.push(out);summary[out.status]=(summary[out.status]||0)+1;
    }
    for(const r of directRows.filter(x=>inRun(x.id,label))){
      const expected=r.id.endsWith('-background')?'t9-extension':'loopback-page';
      const candidates=r.clientSocketKey?nativeForKey(r.clientSocketKey):[];
      const matching=candidates.filter(n=>n.control===r.id&&n.attribution===expected&&n.local&&n.scheme==='http');
      const anyProxy=generationEvents.filter(e=>e.destinationKey===r.destinationKey).length;
      const exact=usable&&r.complete===true&&r.heldMs>=500&&directRows.filter(x=>x.id===r.id).length===1&&matching.length>=1&&uniq(candidates.map(x=>x.ordinal)).length===1&&keysFor(matching[0].ordinal).length===1&&anyProxy===0;
      direct.push({id:r.id,expectedAttribution:expected,receiverComplete:r.complete===true,heldMs:r.heldMs??null,matchingNativeChannels:uniq(matching.map(x=>x.ordinal)).length,proxyDestinationEvents:anyProxy,exactDirectNative:!!exact,status:exact?'PASS':'PARTIAL'});
    }
  }
  return {method:'unique same-generation exact TCP tuple + native channel ID + HTTPS destination consistency + known principal; no timing/hostname-only attribution',historicalCountsNotReattributed:true,connectRows:results,summary,directControls:direct};
}
module.exports={correlateFirefox};
