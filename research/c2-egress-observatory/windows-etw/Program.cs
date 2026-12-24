// Real-time kernel metadata only; no ETL file, stack, packet, command-line or foreign endpoint export.
using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Diagnostics.Tracing;
using Microsoft.Diagnostics.Tracing.Parsers;
using Microsoft.Diagnostics.Tracing.Session;

sealed class OwnProcess
{
    public string Process { get; set; } = "";
    public string? Parent { get; set; }
    public string? Generation { get; set; }
    public string Role { get; set; } = "test-host";
    public long StartMs { get; set; }
    public long? StopMs { get; set; }
    public string? StopEvidence { get; set; }
    // PID is in private dictionary only; never included in the exported object.
}
sealed class Flow
{
    public string SocketKey { get; set; } = "";
    public string Protocol { get; set; } = "";
    public string Process { get; set; } = "";
    public string? Generation { get; set; }
    public string Role { get; set; } = "";
    public string AddressFamily { get; set; } = "";
    public string DestinationClass { get; set; } = "";
    public string PortClass { get; set; } = "";
    public long FirstMs { get; set; }
    public long LastMs { get; set; }
    public int ConnectCount { get; set; }
    public int SendCount { get; set; }
    public int ReceiveCount { get; set; }
    public int AcceptCount { get; set; }
    public int DisconnectCount { get; set; }
    public int ReconnectCount { get; set; }
    public long ByteCount { get; set; }
    public HashSet<string> TcpConnectionKeys { get; set; } = new();
}
sealed class Evidence
{
    private readonly byte[] key;
    private readonly object gate = new();
    private readonly Dictionary<int,List<OwnProcess>> byPid = new();
    private readonly Dictionary<string,Flow> flows = new(StringComparer.Ordinal);
    private readonly List<OwnProcess> processes = new();
    private const int MaxFlows = 20000, MaxProcesses = 2000, MaxConnKeys = 32;
    private int generations;
    private readonly Dictionary<string,int> eventSchemaCounts=new(), unparsedClasses=new(), ownedUnparsedOpcodeCounts=new(), parentLifetimeGapCounts=new();
    private static void Increment(Dictionary<string,int> d,string key){d[key]=d.TryGetValue(key,out var count)?count+1:1;}
    public object SchemaCounts(){lock(gate){return new {parsed=new Dictionary<string,int>(eventSchemaCounts),unhandled=new Dictionary<string,int>(unparsedClasses),ownedUnparsedOpcodeCounts=new Dictionary<string,int>(ownedUnparsedOpcodeCounts),parentLifetimeGapCounts=new Dictionary<string,int>(parentLifetimeGapCounts)};}}
    public int ProcessLimitLoss, FlowLimitLoss, ConnectionKeyLimitLoss, OwnedParseErrors, OwnedUnparsedEvents, OwnedPidOutsideKnownLifetime, OwnedParentOutsideKnownLifetime, UnattributableFailureSchemaEvents, ReusedPidMissingStop;
    public Evidence(byte[] key, int rootPid, long start)
    {
        this.key = key;
        byPid[rootPid] = new() { new OwnProcess { Process = "collector", Role = "collector", StartMs = start } };
    }
    public static long Ms(DateTime x) => new DateTimeOffset(x.ToUniversalTime()).ToUnixTimeMilliseconds();
    private string Hmac(string s) => Convert.ToHexString(HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(s))).ToLowerInvariant();
    // IPAddress.ToString() uses compressed IPv6; normalize mapped IPv4 explicitly and remove scope ID.
    public static string Canonical(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6) ip = new IPAddress(ip.GetAddressBytes());
        return ip.ToString().ToLowerInvariant();
    }
    public string SocketKey(string protocol, IPAddress local, int lp, IPAddress remote, int rp) => Hmac($"{protocol}|{Canonical(local)}|{lp.ToString(CultureInfo.InvariantCulture)}|{Canonical(remote)}|{rp.ToString(CultureInfo.InvariantCulture)}");
    public static string Destination(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (IPAddress.IsLoopback(ip)) return "loopback";
        if (ip.Equals(IPAddress.Any) || ip.Equals(IPAddress.IPv6Any) || ip.Equals(IPAddress.None) || ip.Equals(IPAddress.IPv6None)) return "unknown-unspecified";
        return "nonloopback"; // not synonymous with public internet
    }
    public static string PortClass(int port) => port switch { 53 => "dns-conventional-port-only", 80 => "http-conventional-port-only", 443 => "https-or-quic-conventional-port-only", _ => "other" };
    private OwnProcess? Find(int pid, long timestamp)
    {
        if (!byPid.TryGetValue(pid, out var list)) return null;
        // Never attribute an event outside an observed process generation. PID reuse alone is not proof.
        for (int i = list.Count - 1; i >= 0; --i)
            if (list[i].StartMs <= timestamp && (list[i].StopMs is null || timestamp < list[i].StopMs)) return list[i];
        return null;
    }
    private static string BrowserFamily(string image)
    {
        var name = image.Replace('\\','/').Split('/').Last().ToLowerInvariant();
        return name is "chrome.exe" or "chromium.exe" or "chrome-headless-shell.exe" or "msedge.exe" ? "chromium" : name is "firefox.exe" ? "firefox" : "";
    }
    public void Start(int pid, int parentPid, long timestamp, Func<string> image, Func<string> commandLine)
    {
        lock (gate)
        {
            // Every process start may end an earlier reused PID interval; never read unknown image or command line.
            if (byPid.TryGetValue(pid, out var existing))
            {
                var previous = existing.LastOrDefault();
                if (previous != null && previous.Process != "collector" && previous.StopMs == null && timestamp >= previous.StartMs)
                {
                    previous.StopMs = timestamp;
                    previous.StopEvidence = "pid-reused-without-stop-event";
                    ++ReusedPidMissingStop;
                }
            }
            var parent = Find(parentPid, timestamp);
            if (parent == null || pid == parentPid)
            {
                // Diagnostic only: a known PID outside its generation is NOT evidence of ownership.
                if (byPid.TryGetValue(parentPid,out var parents))
                {
                    ++OwnedParentOutsideKnownLifetime;
                    string label = pid==parentPid ? "self-parent" : parents.Count>1 ? "multiple-prior-generations" :
                        timestamp<parents[0].StartMs ? "before-known-start" : parents[0].StopMs==timestamp ? "at-recorded-stop-ms" :
                        parents[0].StopMs<timestamp ? "after-known-stop" : "other-lifetime-gap";
                    Increment(parentLifetimeGapCounts,label);
                }
                return;
            }
            if (processes.Count >= MaxProcesses) { ++ProcessLimitLoss; return; }
            string family;
            try { family = BrowserFamily(image()); }
            catch { ++OwnedParseErrors; family = ""; }
            var info = new OwnProcess { Process = $"p{processes.Count+1}", Parent = parent.Process, StartMs = timestamp, Generation = parent.Generation };
            if (info.Generation == null && family != "")
            {
                info.Generation = $"b{++generations}";
                info.Role = family + "-main";
            }
            else if (info.Generation != null)
            {
                info.Role = family == "" ? "browser-helper" : family + "-child";
                // Parse only owned process metadata for fixed subtype classification; never store the raw line.
                try
                {
                    if (family == "chromium")
                    {
                        string cmd = commandLine();
                        if (cmd.Contains("network.mojom.NetworkService",StringComparison.OrdinalIgnoreCase)) info.Role = "chromium-network-service";
                        else if (cmd.Contains("--type=renderer",StringComparison.OrdinalIgnoreCase)) info.Role = "chromium-renderer";
                    }
                }
                catch { ++OwnedParseErrors; }
            }
            processes.Add(info);
            if (!byPid.TryGetValue(pid,out var list)) byPid[pid] = list = new();
            list.Add(info);
        }
    }
    public void Stop(int pid, long t)
    {
        lock (gate)
        {
            var p = Find(pid,t);
            if (p != null && p.Process != "collector") { p.StopMs = t; p.StopEvidence = "kernel-process-stop"; }
        }
    }
    public void OnNetwork(int pid,long t,string protocol,string kind,Func<(IPAddress local,int lp,IPAddress remote,int rp,int size,ulong conn)> read,int version=-1,int dataLength=-1)
    {
        lock (gate)
        {
            var p = Find(pid,t);
            if (p == null) { if (byPid.ContainsKey(pid)) ++OwnedPidOutsideKnownLifetime; return; }
            if (p.Process == "collector") return;
            // Access endpoints only after owned PID + generation proof. Never inspect foreign endpoint fields.
            try
            {
                var fields = read();
                string layout=$"{protocol}/{kind}/v{(version is >=0 and <=10?version:-1)}/length{(dataLength is >=0 and <=256?dataLength:-1)}/connid-{(fields.conn==0?"absent":"present")}";
                Increment(eventSchemaCounts,layout);
                if (fields.lp is < 0 or > 65535 || fields.rp is < 0 or > 65535 || fields.size < 0) { ++OwnedParseErrors; return; }
                var socket = SocketKey(protocol,fields.local,fields.lp,fields.remote,fields.rp);
                var id = p.Process + "|" + socket;
                if (!flows.TryGetValue(id,out var f))
                {
                    if (flows.Count >= MaxFlows) { ++FlowLimitLoss; return; }
                    f = new Flow { SocketKey=socket, Protocol=protocol, Process=p.Process, Generation=p.Generation, Role=p.Role, FirstMs=t, LastMs=t, AddressFamily=Canonical(fields.remote).Contains(':')?"IPv6":"IPv4", DestinationClass=Destination(fields.remote), PortClass=PortClass(fields.rp) };
                    flows.Add(id,f);
                }
                f.FirstMs=Math.Min(f.FirstMs,t); f.LastMs=Math.Max(f.LastMs,t);
                switch(kind)
                {
                    case "connect": ++f.ConnectCount; break;
                    case "send": ++f.SendCount; f.ByteCount += fields.size; break;
                    case "receive": ++f.ReceiveCount; f.ByteCount += fields.size; break;
                    case "accept": ++f.AcceptCount; break;
                    case "disconnect": ++f.DisconnectCount; break;
                    case "reconnect": ++f.ReconnectCount; break;
                    default: ++OwnedUnparsedEvents; break;
                }
                if (protocol=="tcp" && fields.conn!=0)
                {
                    string k=Hmac("conn|"+p.Process+"|"+fields.conn.ToString("x",CultureInfo.InvariantCulture));
                    if (f.TcpConnectionKeys.Count < MaxConnKeys || f.TcpConnectionKeys.Contains(k)) f.TcpConnectionKeys.Add(k); else ++ConnectionKeyLimitLoss;
                }
            }
            catch { ++OwnedParseErrors; }
        }
    }
    public void UnparsedHeader(int pid,long t,Func<string> task,Func<int> opcode)
    {
        lock(gate)
        {
            if (Find(pid,t) is {Process:not "collector"})
            {
                ++OwnedUnparsedEvents;
                string label=task() switch { "Process"=>"process-metadata", "Thread"=>"thread-metadata", "TcpIp"=>"tcp-unknown", "UdpIp"=>"udp-unknown", "EventTrace"=>"trace-metadata", _=>"other-or-unidentified" };
                Increment(unparsedClasses,label);
                // A fixed vocabulary for known process metadata opcodes, never an arbitrary event name/payload.
                if(label=="process-metadata") Increment(ownedUnparsedOpcodeCounts,opcode() switch {1=>"start",2=>"end",3=>"dcstart",4=>"dcend",32=>"perfctr",33=>"perfctr-rundown",39=>"defunct",_=>"other-process-opcode"});
            }
        }
    }
    public void FailureSchema() { lock(gate) { ++UnattributableFailureSchemaEvents; } }
    public object[] ProcessSnapshot() { lock(gate) { return processes.Select(p=>(object)p).ToArray(); } }
    public Flow[] FlowSnapshot() { lock(gate) { return flows.Values.OrderBy(x=>x.Process).ThenBy(x=>x.SocketKey).ToArray(); } }
    public int MissingStops { get { lock(gate) { return processes.Count(x=>x.StopEvidence!="kernel-process-stop"); } } }
}
static class Program
{
    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNamingPolicy=JsonNamingPolicy.CamelCase, WriteIndented=true };
    static int RunNode(string[] args, string key)
    {
        var start=new ProcessStartInfo(args[0]) { UseShellExecute=false };
        foreach(var a in args.Skip(1)) start.ArgumentList.Add(a);
        start.Environment["T9_EGRESS_HMAC_KEY"]=key;
        using var child=Process.Start(start) ?? throw new InvalidOperationException("Child not started");
        child.WaitForExit(); return child.ExitCode;
    }
    static object? ReadControlReceipt(string target)
    {
        // Never echo arbitrary JSON from a child. Only these fixed labels, bounded hex tuple keys,
        // times, booleans and counts may enter the OS report.
        try
        {
            using var doc=JsonDocument.Parse(File.ReadAllText(target));
            var root=doc.RootElement;
            if(root.GetProperty("schema").GetString()!="t9-owned-loopback-transport-controls-v2") return null;
            var rows=new List<object>(); var kinds=new HashSet<string>();
            foreach(var r in root.GetProperty("rows").EnumerateArray())
            {
                var kind=r.GetProperty("kind").GetString();
                if(kind is not ("direct-tcp" or "direct-http" or "direct-udp" or "direct-dns") || !kinds.Add(kind)) return null;
                bool receipt=r.GetProperty("receipt").GetBoolean();
                if(!receipt){rows.Add(new {kind,receipt=false});continue;}
                string? socketKey=r.GetProperty("socketKey").GetString();
                string? protocol=r.GetProperty("protocol").GetString();
                long startMs=r.GetProperty("startMs").GetInt64(),endMs=r.GetProperty("endMs").GetInt64();
                if(socketKey?.Length!=64 || socketKey.Any(c=>!(c is >= '0' and <= '9' or >= 'a' and <= 'f')) || protocol!=(kind is "direct-udp" or "direct-dns"?"udp":"tcp") || startMs<=0 || endMs<startMs || endMs-startMs>30000) return null;
                string? peerSocketKey=r.GetProperty("peerSocketKey").GetString();
                if(peerSocketKey?.Length!=64 || peerSocketKey.Any(c=>!(c is >= '0' and <= '9' or >= 'a' and <= 'f')) || peerSocketKey==socketKey) return null;
                rows.Add(new {kind,receipt=true,socketKey,peerSocketKey,protocol,startMs,endMs});
            }
            int errors=root.GetProperty("errors").GetInt32();
            return rows.Count==4 && errors>=0 && errors<=4?new {schema="t9-owned-loopback-transport-controls-v2",rows,errors}:null;
        } catch { return null; }
    }
    static void WriteJson(string output, object result)
    {
        // Result is declared sanitized metadata only; no exception messages, raw endpoint addresses or keys.
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(output))!);
        File.WriteAllText(output,JsonSerializer.Serialize(result,JsonOptions));
    }
    static int Main(string[] args)
    {
        if (args.SequenceEqual(new[]{"--self-test"})) return SelfTest();
        var separator=Array.IndexOf(args,"--");
        if (separator<0 || separator==args.Length-1 || !args.Take(separator).Contains("--disposable-ci")) { Console.Error.WriteLine("Use --disposable-ci --output <json> [--control <js>] -- <child executable> [args...]"); return 2; }
        int outputPos=Array.IndexOf(args,"--output"), ctrlPos=Array.IndexOf(args,"--control");
        if(outputPos<0 || outputPos+1>=separator || (ctrlPos>=0 && ctrlPos+1>=separator)) return 2;
        string output=args[outputPos+1]; string? control=ctrlPos>=0?args[ctrlPos+1]:null;
        byte[] key=RandomNumberGenerator.GetBytes(32);string keyHex=Convert.ToHexString(key).ToLowerInvariant();
        long begin=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); var e=new Evidence(key,Environment.ProcessId,begin);
        TraceEventSession? session=null; ETWTraceEventSource? source=null; Task? consume=null;
        string? blocked=null, consumeError=null; int? lostSession=null,lostConsumer=null; bool stopped=false, started=false; int childExit=2;
        var helperResults=new List<object>(); var temp=Path.Combine(Path.GetTempPath(),"t9-egress-control-"+Guid.NewGuid().ToString("N"));
        try
        {
            if (!OperatingSystem.IsWindows()) blocked="Windows ETW unavailable on this OS";
            else
            {
                try
                {
                    // Unique session, no file and no stack capture. Never stop or alter another session.
                    session=new TraceEventSession("T9-Egress-"+Guid.NewGuid().ToString("N")) { StopOnDispose=true, BufferSizeMB=64 };
                    session.EnableKernelProvider(KernelTraceEventParser.Keywords.Process|KernelTraceEventParser.Keywords.NetworkTCPIP);
                    source=session.Source;
                    var k=source.Kernel;
                    k.ProcessStart += d=>e.Start(d.ProcessID,d.ParentID,Evidence.Ms(d.TimeStamp),()=>d.ImageFileName,()=>d.CommandLine);
                    k.ProcessStop += d=>e.Stop(d.ProcessID,Evidence.Ms(d.TimeStamp));
                    // TCP: prior calibration proved accept/recv are endpoint-oriented (saddr local).
                    // UDP: prior corrected artifact proved send and receive shared the *sending* tuple despite opposite receiver receipt.
                    // Microsoft UdpIp_TypeGroup1/2 documents packet source/destination fields. Normalize UDP receive only.
                    // It must pass an independent opposite tuple control; do not treat packet direction as endpoint identity.
                    // The pinned TraceEvent parser fixes eventRecord header PID from the TCP/UDP payload's PID for these classes; use its ProcessID, not raw EVENT_HEADER PID.
                    k.TcpIpConnect += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","connect",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.TcpIpConnectIPV6 += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","connect",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.TcpIpSend += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","send",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.TcpIpSendIPV6 += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","send",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.TcpIpRecv += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","receive",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.TcpIpRecvIPV6 += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","receive",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.TcpIpAccept += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","accept",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.TcpIpAcceptIPV6 += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","accept",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.TcpIpDisconnect += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","disconnect",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.TcpIpDisconnectIPV6 += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","disconnect",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.TcpIpReconnect += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","reconnect",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.TcpIpReconnectIPV6 += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"tcp","reconnect",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,(ulong)d.connid),d.Version,d.EventDataLength);
                    k.UdpIpSend += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"udp","send",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,0UL),d.Version,d.EventDataLength);
                    k.UdpIpSendIPV6 += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"udp","send",()=> (d.saddr,d.sport,d.daddr,d.dport,d.size,0UL),d.Version,d.EventDataLength);
                    k.UdpIpRecv += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"udp","receive",()=> (d.daddr,d.dport,d.saddr,d.sport,d.size,0UL),d.Version,d.EventDataLength);
                    k.UdpIpRecvIPV6 += d=>e.OnNetwork(d.ProcessID,Evidence.Ms(d.TimeStamp),"udp","receive",()=> (d.daddr,d.dport,d.saddr,d.sport,d.size,0UL),d.Version,d.EventDataLength);
                    k.TcpIpFail += _=>e.FailureSchema(); k.UdpIpFail += _=>e.FailureSchema(); // schemas lack reliable endpoint/PID pair; count only anonymous unknown schema observations, not process attribution
                    source.UnhandledEvents += d=>e.UnparsedHeader(d.ProcessID,Evidence.Ms(d.TimeStamp),()=>d.TaskName,()=>(int)d.Opcode);
                    consume=Task.Run(()=>{try{source.Process();}catch(Exception x){consumeError=x.GetType().Name;}});
                    // Trace session is active before any child process; controls calibrate actual receive/parse after start.
                    started=true;
                }
                catch(Exception x) { blocked="ETW session start failed: "+x.GetType().Name; try { session?.Dispose(); } catch {} session=null; }
            }
            Directory.CreateDirectory(temp);
            void Control(string phase)
            {
                if(control==null) return;
                string target=Path.Combine(temp,phase+".json"); int exit=2;
                try { exit=RunNode(new[]{"node",control,target},keyHex); }
                catch(Exception) { }
                object? receipt=ReadControlReceipt(target);
                helperResults.Add(new {phase, exit, receipt});
            }
            Control("pre");
            try { childExit=RunNode(args[(separator+1)..],keyHex); }
            catch(Exception x) { Console.Error.WriteLine("Test child could not run: "+x.GetType().Name); }
            Control("post");
        }
        finally
        {
            if(session!=null)
            {
                // Give shutdown events time to arrive; no force-stop of unrelated process. Missing stop evidence remains explicit.
                try { session.Flush(); Thread.Sleep(1500); lostSession=session.EventsLost; } catch(Exception x) { consumeError ??= x.GetType().Name; }
                try { session.Stop(); stopped=true; } catch(Exception x) { consumeError ??= x.GetType().Name; }
                try { if(consume!=null && !consume.Wait(TimeSpan.FromSeconds(10))) consumeError ??= "consumer-drain-timeout"; lostConsumer=source?.EventsLost; } catch(Exception x) { consumeError ??= x.GetType().Name; }
                try { source?.Dispose(); session.Dispose(); } catch(Exception x) { consumeError ??= x.GetType().Name; }
            }
            try { Directory.Delete(temp,true); } catch { }
            var outputFlows=e.FlowSnapshot();
            // Transport-level collector never upgrades to full egress PASS; no packet application parsing or DNS-client coverage.
            WriteJson(output,new { schema="t9-c2-egress-windows-etw-v1", status=started && outputFlows.Length>0?"PARTIAL":"BLOCKED", blocked=blocked??(outputFlows.Length==0?"No attributable owned transport events observed":null), started, stopped, beginMs=begin, endMs=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), childExit, consumerError=consumeError, lostSession, lostConsumer,
                coverage=new {e.ProcessLimitLoss,e.FlowLimitLoss,e.ConnectionKeyLimitLoss,e.OwnedParseErrors,e.OwnedUnparsedEvents,e.OwnedPidOutsideKnownLifetime,e.OwnedParentOutsideKnownLifetime,e.UnattributableFailureSchemaEvents,e.ReusedPidMissingStop,missingStops=e.MissingStops, dnsClientEvents="not-collected", protocolPayload="not-collected", foreignEndpointFields="discard-before-access", packetCapture=false}, schemaCounts=e.SchemaCounts(), processes=e.ProcessSnapshot(), flows=outputFlows, helperResults });
        }
        // Preserve runner gate failure. Independent OS status in JSON remains BLOCKED or PARTIAL; do not make a green acceptance gate from this wrapper.
        return childExit;
    }
    static int SelfTest()
    {
        var e=new Evidence(new byte[32],10,100);
        int accesses=0;
        e.Start(99,98,101,()=>throw new Exception("foreign image"),()=>throw new Exception("foreign command"));
        e.OnNetwork(99,102,"tcp","connect",()=>{++accesses;throw new Exception("foreign endpoint");});
        e.Start(11,10,101,()=>"node.exe",()=>"");
        e.Start(12,11,102,()=>"chrome.exe",()=>"");
        e.Start(13,12,103,()=>"chrome.exe",()=>"--utility-sub-type=network.mojom.NetworkService");
        var ip=IPAddress.Parse("127.0.0.1");
        var mapped=IPAddress.Parse("::ffff:127.0.0.1");
        e.OnNetwork(13,104,"tcp","connect",()=> (mapped,41000,ip,42000,0,1UL));
        e.OnNetwork(13,105,"tcp","send",()=> (ip,41000,ip,42000,12,1UL));
        e.OnNetwork(13,105,"tcp","accept",()=> (ip,42000,ip,41000,0,2UL),2,44);
        e.OnNetwork(13,105,"tcp","receive",()=> (ip,42000,ip,41000,12,2UL),2,28);
        e.Stop(13,106); e.Start(13,99,107,()=>throw new Exception("foreign image"),()=>"");
        e.OnNetwork(13,108,"tcp","connect",()=>{++accesses;throw new Exception("reused foreign PID");});
        e.OnNetwork(12,109,"udp","send",()=> (IPAddress.IPv6Loopback,11,IPAddress.IPv6Loopback,53,1,0UL));
        e.UnparsedHeader(12,110,()=>"Process",()=>32);
        e.UnparsedHeader(99,110,()=>throw new Exception("foreign task"),()=>throw new Exception("foreign opcode"));
        e.Start(15,13,111,()=>throw new Exception("out-of-lifetime parent"),()=>throw new Exception("out-of-lifetime parent"));
        if(e.OwnedUnparsedEvents!=1 || e.OwnedParentOutsideKnownLifetime!=1) return 1;
        var f=e.FlowSnapshot();
        if(accesses!=0 || f.Length!=3 || f.Single(x=>x.Protocol=="tcp"&&x.ConnectCount==1).SendCount!=1 || f.Single(x=>x.Protocol=="tcp"&&x.AcceptCount==1).ReceiveCount!=1 || f.Single(x=>x.Protocol=="tcp"&&x.ConnectCount==1).SocketKey==f.Single(x=>x.Protocol=="tcp"&&x.AcceptCount==1).SocketKey || f.Any(x=>x.Generation!="b1") || e.OwnedPidOutsideKnownLifetime!=1 || Evidence.Destination(mapped)!="loopback" || Evidence.PortClass(53)!="dns-conventional-port-only" || Evidence.Canonical(IPAddress.Parse("2001:0db8:0:0::1"))!="2001:db8::1") return 1;
        Console.WriteLine("ETW metadata classifier synthetic self-test PASS (not Windows ETW evidence)"); return 0;
    }
}
