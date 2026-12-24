#!/usr/bin/env python3
"""Unit + real loopback fixture tests, no browser/extension needed for this lane.
The browser's direct controls are separate: these prove the socket sampler's scoped
TCP/UDP observation and intentionally illustrate short-lived blind spots.
"""
from pathlib import Path
import ipaddress
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

import linux_socket_snapshot as snap


def now_ms():
    return time.time_ns()/1e6


def control(sidecar, ident, proto, client, server, first, last):
    with open(sidecar, "a", encoding="utf-8") as f:
        f.write(json.dumps({"id":ident,"kind":proto,"clientAddress":client[0],"clientPort":client[1],
                            "serverAddress":server[0],"serverPort":server[1],
                            "firstMs":first,"lastMs":last})+"\n")


def fixture():
    """The loopback-only process is launched by the sampler; no preexisting PIDs."""
    sidecar=os.environ["C2_OS_CONTROL_SIDECAR"]
    phase_start=now_ms()
    with socket.socket() as receiver:
        receiver.bind(("127.0.0.1",0)); receiver.listen()
        with socket.create_connection(receiver.getsockname(),timeout=2) as sender:
            incoming,_=receiver.accept()
            with incoming:
                sender.sendall(b"GET /control HTTP/1.0\r\n\r\n")
                if not incoming.recv(256).startswith(b"GET"):
                    raise AssertionError("loopback receiver did not get HTTP control")
                a,b=sender.getsockname(),receiver.getsockname()
                first=now_ms(); time.sleep(.8); last=now_ms()
                incoming.sendall(b"HTTP/1.0 200 OK\r\nContent-Length: 2\r\n\r\nOK")
                sender.recv(256)
                control(sidecar,"fixture-tcp-http-held","tcp",a,b,first,last)
                # Same timing, wrong exact port: not a valid match.
                wrong=(a[0], a[1]+1 if a[1]<65535 else a[1]-1)
                control(sidecar,"negative-wrong-tuple","tcp",wrong,b,first,last)
        with socket.create_connection(receiver.getsockname(),timeout=2) as sender:
            incoming,_=receiver.accept()
            with incoming:
                a,b=sender.getsockname(),receiver.getsockname(); first=now_ms()
                sender.sendall(b"x");incoming.recv(1);last=now_ms()
            control(sidecar,"fixture-tcp-short","tcp",a,b,first,last)
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as receiver:
        receiver.bind(("127.0.0.1",0))
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sender:
            sender.connect(receiver.getsockname()); sender.send(b"x")
            data,addr=receiver.recvfrom(8)
            if data!=b"x" or addr!=sender.getsockname():
                raise AssertionError("wrong UDP receiver")
            first=now_ms();time.sleep(.8);last=now_ms()
            control(sidecar,"fixture-udp-held","udp",sender.getsockname(),receiver.getsockname(),first,last)
    # No DNS claim: UDP payload here is an intentionally local arbitrary byte.
    with open(os.environ["C2_OS_PHASE_SIDECAR"],"a",encoding="utf-8") as f:
        f.write(json.dumps({"phase":"synthetic-controls","firstMs":phase_start,"lastMs":now_ms()})+"\n")
    return 0


class Tests(unittest.TestCase):
    def test_proc_stat_parsing_parent_and_birth_even_with_parens(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); (root/"117").mkdir()
            (root/"117"/"stat").write_text("117 (odd ) name) S 15 "+" ".join(["0"]*17)+" 81234 0")
            self.assertEqual(snap.proc_stat(root,117),(15,snap.Identity(117,81234)))

    def test_identity_tree_reparented_and_pid_reuse(self):
        a,b,c=snap.Identity(10,100),snap.Identity(12,101),snap.Identity(13,102)
        known={10:a,12:b}
        current={10:(1,a),12:(1,b),13:(12,c),45:(1,snap.Identity(45,99))}
        self.assertEqual(snap.tracked_live(known,current),{10:a,12:b,13:c})
        current={10:(1,snap.Identity(10,200)),12:(1,b),13:(12,c)}
        self.assertEqual(snap.tracked_live(known,current),{12:b,13:c})
        # A purported child older than parent is not accepted.
        current={10:(1,a),99:(10,snap.Identity(99,5))}
        self.assertEqual(snap.tracked_live({10:a},current),{10:a})

    def test_address_parse(self):
        little=sys.byteorder=="little"
        self.assertEqual(snap.endpoint("0100007F:01BB" if little else "7F000001:01BB",4),("127.0.0.1",443))
        self.assertEqual(snap.endpoint(("00000000000000000000000001000000" if little else "00000000000000000000000000000001")+":0035",6),("::1",53))
        self.assertEqual(snap.remote_scope("::ffff:127.0.0.1",123),"loopback")
        self.assertEqual(snap.remote_scope("0.0.0.0",0),"remote_unknown")
        self.assertEqual(snap.remote_scope("192.0.2.1",53),"nonloopback")

    def test_tuple_hmac_exact_protocol_direction_scope(self):
        k=b"k"*32
        a,b=("127.0.0.1",1),("127.0.0.2",2)
        r=snap.tuple_digest(k,"TCP",a,b)
        self.assertEqual(r,snap.tuple_digest(k,"tcp",("::ffff:127.0.0.1",1),b))
        self.assertNotEqual(r,snap.tuple_digest(k,"UDP",a,b))
        self.assertNotEqual(r,snap.tuple_digest(k,"TCP",b,a))
        self.assertNotEqual(r,snap.tuple_digest(b"x"*32,"TCP",a,b))

    def test_only_owned_inode_rows_are_parsed(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"table"; p.write_text("header\n"+
                "1: trash trash XX 0 0 0 0 0 999\n"+
                "2: 0100007F:1111 0200007F:2222 01 0 0 0 0 0 123\n"+
                "3: trash trash XX 0 0 0 0 0 124\n")
            rows, malformed=snap.read_owned_rows(p,{"123","124"},"TCP",4)
            self.assertEqual(malformed,1) # unrelated malformed address never decoded
            self.assertEqual(len(rows),1)
            self.assertEqual(rows[0][:2],("123","TCP"))

    def test_receiver_window_and_unique_instance(self):
        s=snap.Sampler(snap.Identity(123,1));s.first_ms=10;s.last_ms=1000
        local,remote=("127.0.0.1",10),("127.0.0.2",20)
        digest=snap.tuple_digest(s.secret,"TCP",local,remote)
        s.observed[digest]=[(100,"firefox",snap.Identity(123,1),"4"),(110,"firefox",snap.Identity(123,1),"4"),
                            (300,"firefox",snap.Identity(456,2),"5")]
        with tempfile.TemporaryDirectory() as d:
            sidecar=Path(d)/"controls"
            for ident,w_first,w_last in [("valid",90,120),("wrong_time",200,250),("ambiguous",90,350)]:
                control(sidecar,ident,"tcp",local,remote,w_first,w_last)
            control(sidecar,"valid","tcp",local,remote,90,120) # duplicate ID
            control(sidecar,"nonloopback","tcp",local,("192.0.2.1",20),90,120)
            rows,bad=s.control_matches(sidecar,"firefox")
            self.assertEqual(bad,2)
            self.assertEqual([r["match"] for r in rows],["OBSERVED_EXACT_OWNED_TUPLE","MISSED","AMBIGUOUS_TUPLE_OWNERS"])
            rows,_=s.control_matches(sidecar,"chromium")
            self.assertTrue(all(r["match"]=="MISSED" for r in rows))

    def test_missing_procfs_or_child_launch_preserves_blocked_aggregate(self):
        with tempfile.TemporaryDirectory() as d:
            output=Path(d)/"blocked.json"
            with patch.object(snap,"PROC",Path(d)/"not-procfs"):
                self.assertEqual(snap.run(["not-command"],output),2)
            result=json.loads(output.read_text())
            self.assertEqual(result["status"],"BLOCKED")
            self.assertEqual(result["reason"],"linux-procfs-unavailable")
            if sys.platform.startswith("linux"):
                output2=Path(d)/"blocked-child.json"
                with patch.object(snap.subprocess,"Popen",side_effect=FileNotFoundError("should not be logged")):
                    self.assertEqual(snap.run(["not-command"],output2),2)
                result=json.loads(output2.read_text())
                self.assertEqual(result["status"],"BLOCKED")
                self.assertEqual(result["reason"],"child-launch-unavailable")
                self.assertNotIn("should not be logged",output2.read_text())

    def test_proxy_shared_tuple_key_and_closed_window(self):
        import hashlib,hmac
        s=snap.Sampler(snap.Identity(123,1),secret=b"k"*32)
        s.first_ms=0;s.last_ms=1000
        local,remote=("127.0.0.1",12345),("127.0.0.2",443)
        expected=hmac.new(b"k"*32,b"tcp|127.0.0.1|12345|127.0.0.2|443",hashlib.sha256).hexdigest()
        digest=snap.tuple_digest(s.secret,"tcp",local,remote)
        self.assertEqual(digest,expected)
        own=snap.Identity(123,1)
        s.observed[digest]=[(100,"firefox",own,"4"),(110,"firefox",own,"4"),(300,"firefox",snap.Identity(456,2),"5")]
        with tempfile.TemporaryDirectory() as d:
            sidecar=Path(d)/"proxy"
            rows=[]
            for ident,first,last,key in [
                ("valid",90,130,digest),("wrong_time",200,250,digest),("ambiguous",90,350,digest),
                ("open",90,None,digest),("no_key",90,130,None),("valid",90,130,digest)]:
                rows.append(dict(id=ident,phase="runtime-initial",tupleKey=key,firstMs=first,lastMs=last,classification="parsed-http"))
            sidecar.write_text("\n".join(map(json.dumps,rows)))
            counts,bad=s.proxy_summary(sidecar,"firefox")
            self.assertEqual(bad,1)
            prefix="runtime-initial/parsed-http/"
            self.assertEqual(counts,{prefix+"OBSERVED_EXACT_OWNED_TUPLE":1,prefix+"MISSED":1,
                                     prefix+"AMBIGUOUS_TUPLE_OWNERS":1,prefix+"UNKNOWN_OPEN_OR_NO_KEY":2})
            counts,bad=s.proxy_summary(sidecar,"chromium")
            self.assertEqual(counts[prefix+"MISSED"],3)

    def test_phase_windows_disallow_overlap_and_duplicates(self):
        s=snap.Sampler(snap.Identity(123,1));s.first_ms=10;s.last_ms=1000
        own=snap.Identity(123,1)
        s.phase_events=[(100,"firefox/TCP/loopback/connected_or_bound_snapshot",(own,"5","x")),
                        (250,"firefox/TCP/loopback/connected_or_bound_snapshot",(own,"6","y"))]
        s.process_events=[(100,own,"firefox"),(250,own,"firefox")]
        with tempfile.TemporaryDirectory() as d:
            sidecar=Path(d)/"phases"
            sidecar.write_text("\n".join(json.dumps({"phase":name,"firstMs":begin,"lastMs":end}) for
                name,begin,end in [("before",90,130),("overlap",120,150),("after",200,300),("after",310,350)]))
            phases,bad=s.phase_summary(sidecar)
            self.assertEqual(bad,2)
            self.assertEqual([x["phase"] for x in phases],["before","after"])
            self.assertEqual([list(x["distinct_owned_socket_tuples_by_role_protocol_scope_state"].values()) for x in phases],[[1],[1]])

    @unittest.skipUnless(sys.platform.startswith("linux"),"Linux procfs only")
    def test_actual_loopback_tcp_udp_and_negative(self):
        with tempfile.TemporaryDirectory() as d:
            output=Path(d)/"os.json"
            command=[sys.executable,"-B",str(Path(snap.__file__)),"--interval-ms","25",
                     "--control-role","owned","--output",str(output),"--",sys.executable,
                     "-B",str(Path(__file__)),"--fixture"]
            process=subprocess.run(command,capture_output=True,timeout=10)
            self.assertEqual(process.returncode,0,process.stderr)
            evidence=json.loads(output.read_text())
            self.assertEqual(evidence["status"],"PARTIAL")
            checks={row["id"]:row for row in evidence["control_matches"]}
            self.assertEqual(checks["fixture-tcp-http-held"]["match"],"OBSERVED_EXACT_OWNED_TUPLE")
            self.assertEqual(checks["fixture-udp-held"]["match"],"OBSERVED_EXACT_OWNED_TUPLE")
            self.assertEqual(checks["negative-wrong-tuple"]["match"],"MISSED")
            self.assertIn(checks["fixture-tcp-short"]["match"],("MISSED","OBSERVED_EXACT_OWNED_TUPLE"))
            self.assertEqual(evidence["malformed_or_missing_control_sidecar_count"],0)
            self.assertEqual(evidence["malformed_or_missing_phase_sidecar_count"],0)
            self.assertEqual([x["phase"] for x in evidence["phase_windows"]],["synthetic-controls"])
            persisted=output.read_text()
            self.assertNotIn("127.0.0.1",persisted)
            self.assertNotIn("clientPort",persisted)
            print("actual-loopback-fixture",json.dumps({
                "control_matches":evidence["control_matches"],
                "sample_counts":evidence["sample_counts"],
                "max_sample_start_gap_ms":evidence["max_sample_start_gap_ms"],
            },sort_keys=True))


if __name__=="__main__":
    if "--fixture" in sys.argv:
        sys.exit(fixture())
    unittest.main()
