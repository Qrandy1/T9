#!/usr/bin/env python3
"""Best-effort sampled Linux socket metadata for an OWN newly launched process tree.
No packet capture, payload, external marker, ptrace, or privilege changes.
This is not an event monitor. OS connection attempt and protocol coverage are PARTIAL.
"""
from __future__ import annotations

import argparse
import collections
import dataclasses
import hashlib
import hmac
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import time

PROC = Path("/proc")
SOCKET_LINK = re.compile(r"socket:\[([1-9][0-9]*)\]\Z")
SAFE_ID = re.compile(r"[a-zA-Z0-9_-]{1,80}\Z")
# We never inspect another process's file descriptors, exe or network table;
# /proc stat parent/starttime identifiers only are used for process ancestry.
MAX_OBSERVATIONS = 300_000
MAX_CONTROL_ROWS = 128
TABLES = {"tcp": ("TCP", 4), "tcp6": ("TCP", 6), "udp": ("UDP", 4), "udp6": ("UDP", 6)}


@dataclasses.dataclass(frozen=True)
class Identity:
    pid: int
    start: int


def proc_stat(root, pid):
    """Only PPid and starttime, ignoring command line and process name."""
    try:
        # comm can contain spaces and parentheses; the final ')' closes it.
        raw = (root / str(pid) / "stat").read_text()
        fields = raw.rsplit(")", 1)[1].split()
        return int(fields[1]), Identity(int(pid), int(fields[19]))
    except (OSError, UnicodeError, IndexError, ValueError):
        return None


def ancestry_snapshot(root):
    result = {}
    unreadable = 0
    try:
        entries = list(root.iterdir())
    except OSError:
        return {}, 1
    for p in entries:
        if p.name.isdecimal():
            s = proc_stat(root, int(p.name))
            if s is None:
                unreadable += 1
            else:
                result[s[1].pid] = s
    return result, unreadable


def tracked_live(known, current):
    """Only same-birth previously verified children or children of live owned parent."""
    live = {pid: ident for pid, ident in known.items()
            if pid in current and current[pid][1] == ident}
    # Reparented known descendants remain identifiable by same birth identity.
    while True:
        additions = {pid: ident for pid, (parent, ident) in current.items()
                     if pid not in live and parent in live and pid != parent
                     and ident.start >= live[parent].start}
        if not additions:
            break
        live.update(additions)
    return live


def addr(raw, family):
    b = bytes.fromhex(raw)
    if len(b) != (4 if family == 4 else 16):
        raise ValueError("address length")
    # /proc inet tables expose each u32 in host byte order.
    if sys.byteorder == "little":
        b = b"".join(b[i:i+4][::-1] for i in range(0, len(b), 4))
    return ipaddress.ip_address(b)


def canonical_ip(value):
    a = ipaddress.ip_address(value)
    return a.ipv4_mapped if isinstance(a, ipaddress.IPv6Address) and a.ipv4_mapped is not None else a


def endpoint(raw, family):
    a, p = raw.split(":", 1)
    return str(canonical_ip(addr(a, family))), int(p, 16)


def remote_scope(remote_ip, remote_port):
    a = canonical_ip(remote_ip)
    if a.is_unspecified or remote_port == 0:
        return "remote_unknown"
    return "loopback" if a.is_loopback else "nonloopback"


def tuple_digest(secret, protocol, local, remote):
    # This keyed id is process-local; raw addresses, ports and digest do not leave aggregator.
    # Matches the independent observer's canonicalIP + pipe-separated tupleKey.
    # No shared digest is persisted in the OS aggregate, only counts.
    serial = "|".join([protocol.lower(), str(canonical_ip(local[0])), str(local[1]),
                       str(canonical_ip(remote[0])), str(remote[1])])
    return hmac.new(secret, serial.encode(), hashlib.sha256).hexdigest()


def read_owned_rows(path, inodes, protocol, family):
    """Filter by owned socket inode BEFORE decoding addresses; ignore all other rows.
    /proc/<pid>/net is namespace-wide, not a per-process socket table.
    """
    retained = []
    malformed_owned = 0
    with path.open() as stream:
        next(stream, None)
        for line in stream:
            fields = line.split()
            # Do not parse or retain address/port/state on non-owned rows.
            if len(fields) < 10:
                # Can't establish ownership; not evidence of process-scoped connection.
                continue
            if fields[9] not in inodes:
                continue
            try:
                local, remote = endpoint(fields[1], family), endpoint(fields[2], family)
                if len(fields[3]) != 2 or not (0 <= local[1] <= 65535 and 0 <= remote[1] <= 65535):
                    raise ValueError("bad row")
                state = int(fields[3], 16)
                retained.append((fields[9], protocol, local, remote, state))
            except (ValueError, IndexError):
                malformed_owned += 1
    return retained, malformed_owned


def exe_role(root, identity):
    # basename is descriptive only; actual ownership established through ancestry
    # and birth. A browser network process is NOT necessarily T9.
    try:
        base = (root / str(identity.pid) / "exe").readlink().name.lower()
    except OSError:
        return "unknown_owned_role"
    if base in {"firefox", "firefox-bin", "firefox-esr", "plugin-container"}:
        return "firefox"
    if base in {"chrome", "chrome-headless-shell", "chromium", "chromium-browser", "chromium-headless-shell"}:
        return "chromium"
    return "other_owned"


class Sampler:
    def __init__(self, process_root, proc=PROC, secret=None):
        self.proc = proc
        self.process_root = process_root
        self.known = {process_root.pid: process_root} if process_root is not None else {}
        self.births = set(self.known.values())
        self.secret = secrets.token_bytes(32) if secret is None else secret
        self.roles = {}
        self.role_births = collections.defaultdict(set)
        self.phase_events = []
        self.process_events = []
        self.counts = collections.Counter()
        self.process_snapshots = collections.Counter()
        self.distinct = collections.defaultdict(set)
        self.observed = collections.defaultdict(list)
        self.pre_sample_ms = None
        self.first_ms = None
        self.last_ms = None
        self.max_gap_ms = 0.0
        self.max_duration_ms = 0.0
        self.max_live = 0
        self.current_count = 0

    def _same_birth(self, ident):
        s = proc_stat(self.proc, ident.pid)
        return bool(s and s[1] == ident)

    def _fds(self, ident):
        paths = collections.defaultdict(list)
        try:
            entries = list((self.proc / str(ident.pid) / "fd").iterdir())
        except OSError:
            self.counts["owned_fd_directory_unreadable"] += 1
            self.distinct["processes_fd_directory_unreadable"].add(ident)
            return paths
        self.counts["owned_fd_directory_readable"] += 1
        self.distinct["processes_fd_directory_readable"].add(ident)
        for f in entries:
            try:
                match = SOCKET_LINK.fullmatch(str(f.readlink()))
            except OSError:
                self.counts["owned_fd_link_unreadable_or_closed"] += 1
                continue
            if match:
                paths[match[1]].append(f)
        if not self._same_birth(ident):
            self.counts["owned_process_birth_changed_during_fd_scan"] += 1
            return {}
        return paths

    def _still_owned(self, ident, inode, paths):
        if not self._same_birth(ident):
            return False
        for path in paths:
            try:
                if str(path.readlink()) == f"socket:[{inode}]":
                    return True
            except OSError:
                continue
        return False

    def sample(self):
        started_mono = time.monotonic_ns() / 1e6
        started_ms = time.time_ns() / 1e6
        if self.pre_sample_ms is not None:
            self.max_gap_ms = max(self.max_gap_ms, started_mono-self.pre_sample_ms)
        self.pre_sample_ms = started_mono
        if self.first_ms is None:
            self.first_ms = started_ms
        self.last_ms = started_ms
        self.counts["samples"] += 1
        current, unreadable = ancestry_snapshot(self.proc)
        # This is count of stat metadata unavailable in process enumeration;
        # not attribution or inspection of unrelated network traffic.
        self.counts["process_tree_stat_unavailable"] += unreadable
        live = tracked_live(self.known, current)
        self.known.update(live)
        self.births.update(live.values())
        self.current_count = len(live)
        self.max_live = max(self.max_live, self.current_count)
        self.counts["owned_process_samples"] += len(live)
        namespaces = collections.defaultdict(dict)
        for ident in live.values():
            if not self._same_birth(ident):
                self.counts["owned_process_disappeared_before_fd_scan"] += 1
                continue
            role = exe_role(self.proc, ident)
            self.roles[ident] = role
            self.role_births[role].add(ident)
            self.process_snapshots[role] += 1
            if len(self.process_events) < MAX_OBSERVATIONS:
                self.process_events.append((time.time_ns()/1e6, ident, role))
            else:
                self.counts["process_sample_overflow_dropped"] += 1
            fds = self._fds(ident)
            if not fds:
                continue
            try:
                ns = str((self.proc / str(ident.pid) / "ns" / "net").readlink())
                nskey = ("netns", ns)
            except OSError:
                # Generic inaccessible namespace: do not mix socket tables.
                self.counts["owned_netns_unavailable"] += 1
                nskey = ("pid", ident)
            namespaces[nskey][ident] = fds

        for nskey, processes in namespaces.items():
            owned_inodes = {ino for paths in processes.values() for ino in paths}
            self.counts["owned_socket_inode_observations"] += len(owned_inodes)
            found = set()
            # Try only verified own pids for namespace access. Rows retained by inode.
            for table, (protocol, family) in TABLES.items():
                rows = None
                for ident in processes:
                    if not self._same_birth(ident):
                        continue
                    try:
                        rows, malformed = read_owned_rows(self.proc / str(ident.pid) / "net" / table,
                                                          owned_inodes, protocol, family)
                        self.counts["owned_matching_malformed_rows"] += malformed
                        if not self._same_birth(ident):
                            self.counts["owned_table_process_changed"] += 1
                            rows = None
                            continue
                        break
                    except OSError:
                        continue
                if rows is None:
                    self.counts["owned_network_table_unavailable"] += 1
                    continue
                self.counts["owned_network_table_read"] += 1
                for inode, protocol, local, remote, state in rows:
                    found.add(inode)
                    digest = tuple_digest(self.secret, protocol, local, remote)
                    scope = remote_scope(*remote)
                    state_label = "listening" if protocol == "TCP" and state == 0x0A else "connected_or_bound_snapshot"
                    if protocol == "UDP" and scope == "remote_unknown":
                        state_label = "unconnected_or_bound_udp"
                    owners = [(ident, self.roles[ident]) for ident, fds in processes.items() if inode in fds
                              and self._still_owned(ident, inode, fds[inode])]
                    if not owners:
                        self.counts["owned_matching_socket_lost_before_recheck"] += 1
                        continue
                    if len(owners) > 1:
                        self.counts["owned_shared_fd_row_observations"] += 1
                    # Timestamp AFTER fd identity recheck so a receiver window
                    # match shows an actual observed socket, not an earlier scan start.
                    observed_ms = time.time_ns() / 1e6
                    for ident, role in owners:
                        category = f"{role}/{protocol}/{scope}/{state_label}"
                        self.counts["socket_owner_observations"] += 1
                        instance = (ident, inode, digest)
                        if self.counts["stored_tuple_samples"] < MAX_OBSERVATIONS:
                            self.distinct[category].add(instance)
                            self.phase_events.append((observed_ms, category, instance))
                            self.observed[digest].append((observed_ms, role, ident, inode))
                            self.counts["stored_tuple_samples"] += 1
                        else:
                            self.counts["tuple_sample_overflow_dropped"] += 1
            # Unix/internal descriptors can be held by the browser; this count is
            # intentionally NOT claimed as unknown external network.
            self.counts["owned_unmatched_socket_inode_observations"] += len(owned_inodes-found)
        self.max_duration_ms = max(self.max_duration_ms, (time.monotonic_ns()/1e6)-started_mono)

    def control_matches(self, sidecar, expected_role):
        results = []
        malformed = 0
        seen = set()
        try:
            source = sidecar.open()
        except OSError:
            return [], 1
        with source:
            for lineno, line in enumerate(source, 1):
                if lineno > MAX_CONTROL_ROWS:
                    malformed += 1
                    break
                try:
                    row = json.loads(line)
                    ident = row["id"]
                    proto = row["kind"].upper()
                    local = str(canonical_ip(row["clientAddress"])), int(row["clientPort"])
                    remote = str(canonical_ip(row["serverAddress"])), int(row["serverPort"])
                    first, last = float(row["firstMs"]), float(row["lastMs"])
                    if (not isinstance(ident, str) or not SAFE_ID.fullmatch(ident) or ident in seen
                        or proto not in ("TCP","UDP") or not all(canonical_ip(x[0]).is_loopback and 0<x[1]<=65535 for x in (local,remote))
                        or not (self.first_ms-1000 <= first <= last <= self.last_ms+2000) or last-first > 120_000):
                        raise ValueError("invalid control row")
                    seen.add(ident)
                except (KeyError, TypeError, ValueError, OverflowError):
                    malformed += 1
                    continue
                digest = tuple_digest(self.secret, proto, local, remote)
                rows = [(ms, role, own, inode) for ms, role, own, inode in self.observed.get(digest, [])
                        if first <= ms <= last]
                possible = [(ms, role, own, inode) for ms, role, own, inode in rows if
                            expected_role == "owned" or expected_role == role]
                identities = {(own,inode) for _,_,own,inode in possible}
                roles = sorted({role for _,role,_,_ in rows})
                result = "OBSERVED_EXACT_OWNED_TUPLE" if len(identities)==1 else "AMBIGUOUS_TUPLE_OWNERS" if identities else "MISSED"
                results.append({"id":ident,"protocol":proto,"receiver_window_ms":round(last-first,2),
                                "match":result,"matching_samples":len(possible),"matching_owner_socket_instances":len(identities),
                                "all_matching_roles":roles})
        return results, malformed

    def proxy_summary(self, sidecar, expected_role):
        counts=collections.Counter()
        bad=0
        seen=set()
        try:
            stream=sidecar.open()
        except OSError:
            return {},1
        with stream:
            for lineno,line in enumerate(stream,1):
                if lineno>MAX_OBSERVATIONS:
                    bad += 1
                    break
                try:
                    row=json.loads(line)
                    ident,phase=row["id"],row["phase"]
                    digest=row["tupleKey"]
                    first=float(row["firstMs"])
                    last=None if row["lastMs"] is None else float(row["lastMs"])
                    classification=row["classification"]
                    if (not isinstance(ident,str) or not SAFE_ID.fullmatch(ident) or ident in seen
                        or not isinstance(phase,str) or not SAFE_ID.fullmatch(phase)
                        or digest is not None and (not isinstance(digest,str) or not re.fullmatch(r"[a-f0-9]{64}",digest))
                        or not self.first_ms-1000 <= first <= self.last_ms+2000
                        or last is not None and not first <= last <= self.last_ms+2000
                        or classification not in {"parsed-http","unparsed-open","unparsed-parser-error",
                                                  "unparsed-closed-zero-inbound-bytes","unparsed-closed-with-inbound-bytes"}):
                        raise ValueError("invalid proxy correlation row")
                    seen.add(ident)
                except (KeyError,TypeError,ValueError,OverflowError):
                    bad += 1
                    continue
                group=phase+"/"+classification
                if digest is None or last is None:
                    counts[group+"/UNKNOWN_OPEN_OR_NO_KEY"]+=1
                    continue
                matches={(own,inode) for ms,role,own,inode in self.observed.get(digest,[])
                         if first<=ms<=last and (expected_role=="owned" or expected_role==role)}
                label="OBSERVED_EXACT_OWNED_TUPLE" if len(matches)==1 else "AMBIGUOUS_TUPLE_OWNERS" if matches else "MISSED"
                counts[group+"/"+label]+=1
        return dict(sorted(counts.items())),bad

    def phase_summary(self, sidecar):
        results = []
        bad = 0
        try:
            stream = sidecar.open()
        except OSError:
            return [], 1
        seen = set()
        last_end = None
        with stream:
            for lineno,line in enumerate(stream,1):
                if lineno > MAX_CONTROL_ROWS:
                    bad += 1
                    break
                try:
                    row = json.loads(line)
                    phase = row["phase"]
                    first,last = float(row["firstMs"]),float(row["lastMs"])
                    if (not isinstance(phase,str) or not SAFE_ID.fullmatch(phase) or phase in seen
                        or not (self.first_ms-1000 <= first <= last <= self.last_ms+2000)
                        or (last_end is not None and first < last_end)):
                        raise ValueError("invalid or overlapping phase")
                    last_end = last
                    seen.add(phase)
                except (KeyError,TypeError,ValueError,OverflowError):
                    bad += 1
                    continue
                distinct=collections.defaultdict(set)
                socket_counts=collections.Counter()
                own=collections.defaultdict(set)
                process_counts=collections.Counter()
                for ms,category,instance in self.phase_events:
                    if first <= ms <= last:
                        distinct[category].add(instance)
                        socket_counts[category] += 1
                for ms,ident,role in self.process_events:
                    if first <= ms <= last:
                        own[role].add(ident)
                        process_counts[role] += 1
                results.append({"phase":phase,"duration_ms":round(last-first,2),
                                "distinct_owned_socket_tuples_by_role_protocol_scope_state":{k:len(v) for k,v in sorted(distinct.items())},
                                "socket_owner_snapshot_counts":dict(sorted(socket_counts.items())),
                                "distinct_process_births_by_observed_role":{k:len(v) for k,v in sorted(own.items())},
                                "owned_process_snapshot_counts":dict(sorted(process_counts.items()))})
        return results,bad

    def summary(self):
        return {
            "sample_counts": dict(sorted(self.counts.items())),
            "distinct_process_births_by_last_observed_exe_role": dict(collections.Counter(self.roles.values())),
            "distinct_process_births_by_observed_exe_role":{role:len(ids) for role,ids in self.role_births.items()},
            "distinct_owned_birth_identities": len(self.births),
            "max_simultaneous_owned_processes": self.max_live,
            "owned_process_snapshot_counts_by_role": dict(self.process_snapshots),
            "max_sample_duration_ms":round(self.max_duration_ms,3),
            "max_sample_start_gap_ms":round(self.max_gap_ms,3),
            "distinct_owned_socket_tuples_by_role_protocol_scope_state":{
                cat:len(values) for cat,values in sorted(self.distinct.items()) if "/" in cat},
            "distinct_own_processes_fd_readable":len(self.distinct.get("processes_fd_directory_readable",set())),
            "distinct_own_processes_fd_unreadable":len(self.distinct.get("processes_fd_directory_unreadable",set())),
            "still_live_owned_at_stop":self.current_count,
        }


def blocked(output, reason):
    with output.open("x", encoding="utf-8") as f:
        json.dump({"schema":"c2-linux-process-socket-snapshot-v1","status":"BLOCKED",
                   "reason":reason,"child_exit":None,"control_matches":[],
                   "limitations":["No process-owned socket or receiver calibration evidence was collected."]},
                  f,indent=2,sort_keys=True)
        f.write("\n")
    return 2


def run(command, output, interval_ms=40, control_role="firefox"):
    output = Path(output)
    if output.exists():
        raise FileExistsError("output must be new")
    if not sys.platform.startswith("linux") or not PROC.is_dir():
        return blocked(output,"linux-procfs-unavailable")
    if interval_ms < 10 or interval_ms > 2000:
        raise ValueError("interval must be 10–2000 ms")
    with tempfile.TemporaryDirectory(prefix="c2-egress-control-") as tmp:
        sidecar=Path(tmp)/"controls.jsonl"
        phases=Path(tmp)/"phases.jsonl"
        proxy=Path(tmp)/"proxy.jsonl"
        secret=secrets.token_bytes(32)
        env={**os.environ,"C2_OS_CONTROL_SIDECAR":str(sidecar),"C2_OS_PHASE_SIDECAR":str(phases),
             "C2_OS_PROXY_SIDECAR":str(proxy),"T9_EGRESS_HMAC_KEY":secret.hex()}
        spawned_at=time.time_ns()/1e6
        try:
            child=subprocess.Popen(command, env=env)
        except OSError:
            return blocked(output,"child-launch-unavailable")
        sampler=Sampler((proc_stat(PROC,child.pid) or (None,None))[1],secret=secret)
        start=time.monotonic()
        tail_deadline=None
        while True:
            loop_start=time.monotonic()
            try:
                sampler.sample()
            except (OSError,ValueError,UnicodeError,IndexError):
                sampler.counts["sampler_cycles_failed"] += 1
            if child.poll() is not None:
                if tail_deadline is None:
                    tail_deadline=time.monotonic()+2
                if sampler.current_count == 0 or time.monotonic() >= tail_deadline:
                    break
            time.sleep(max(0,interval_ms/1000-(time.monotonic()-loop_start)))
        child_exit=child.wait()
        controls, malformed=sampler.control_matches(sidecar,control_role)
        phase_summary, bad_phases=sampler.phase_summary(phases)
        proxy_summary,bad_proxy=sampler.proxy_summary(proxy,control_role)
        observed_expected_role=any("/" in cat and (control_role=="owned" or cat.startswith(control_role+"/"))
                                   for cat in sampler.distinct)
        evidence={
            "schema":"c2-linux-process-socket-snapshot-v1",
            "status":"PARTIAL" if sampler.counts["owned_network_table_read"] and sampler.births and observed_expected_role else "BLOCKED",
            "reason":"bounded, sampled own process/socket metadata; not event or packet observation",
            "child_exit":child_exit,"configured_interval_ms":interval_ms,
            "elapsed_ms":round((time.monotonic()-start)*1000,3),
            "first_sample_after_spawn_request_ms":round((sampler.first_ms or spawned_at)-spawned_at,3),
            "root_birth_verified":sampler.process_root is not None,
            **sampler.summary(),
            "control_expected_role":control_role,
            "expected_role_socket_observed":observed_expected_role,
            "phase_windows":phase_summary,"malformed_or_missing_phase_sidecar_count":bad_phases,
            "proxy_socket_exact_correlation_counts_by_phase_connection_class":proxy_summary,
            "malformed_or_missing_proxy_sidecar_count":bad_proxy,
            "control_matches":controls,"malformed_or_missing_control_sidecar_count":malformed,
            "limitations":[
                "Sampling sees only sockets still present at poll plus fd recheck. Connect attempts and short-lived or never-bound sockets can be missed.",
                "First sample starts after spawn; transient/reparented-before-discovery processes, unreadable FDs/ns/tables and PID races remain gaps.",
                "Only same-birth own descendant FDs are inspected; IP/port rows in /proc/<owned pid>/net are decoded only for owned socket inodes; no other process socket addresses are interpreted or retained.",
                "TCP snapshot state is not HTTP(S) classification, no direction/byte/payload capture. UDP destination unknown for unconnected sockets; DNS is not inferred from port.",
                "Browser-owned socket is not an extension-origin event. Only exact loopback tuple and receiver-window overlap on an observed own socket supports a direct control association.",
                "No raw IPs/ports/tuples, process IDs, payload, or key persisted. Opaque keys are per-process in-memory. No ptrace, firewall/elevation or system packet trace.",
            ],
            "official_references":[
                "https://man7.org/linux/man-pages/man5/proc_pid_fd.5.html",
                "https://man7.org/linux/man-pages/man5/proc_pid_stat.5.html",
                "https://man7.org/linux/man-pages/man5/proc_pid_net.5.html",
                "https://docs.kernel.org/networking/proc_net_tcp.html",
            ],
        }
        with output.open("x", encoding="utf-8") as f:
            json.dump(evidence,f,indent=2,sort_keys=True)
            f.write("\n")
        return child_exit


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output",required=True)
    parser.add_argument("--interval-ms",type=float,default=40)
    parser.add_argument("--control-role",choices=("firefox","chromium","owned"),default="firefox")
    parser.add_argument("command",nargs=argparse.REMAINDER)
    args=parser.parse_args()
    command=args.command[1:] if args.command[:1]==["--"] else args.command
    if not command:
        parser.error("supply a NEW OWN child command after --")
    return run(command,args.output,args.interval_ms,args.control_role)


if __name__=="__main__":
    sys.exit(main())
