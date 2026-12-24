"""Focused offline guard tests. No operational authorization or corpus bytes."""
import copy
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest import mock

import intake as i
import process as g2
import large_pilot as L
import large_fixture as fixture


class LargePilotGates(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix="t9-unpc-gate-test-")
        self.root=Path(self.tmp.name)
    def tearDown(self):
        self.tmp.cleanup()

    def test_exact_metadata_packet_and_total(self):
        p=L.packet()
        self.assertEqual(p["total_compressed_bytes"],4263979241)
        self.assertEqual(sum(x["bytes"] for x in p["members"].values()),p["total_compressed_bytes"])
        self.assertEqual({x["api_id"] for x in p["members"].values()},{556650,556678,556693})
        self.assertFalse(p["acquisition_allowed"])
        self.assertGreater(p["members"]["ru_raw"]["bytes"],2*1024**3)

    def test_real_mode_stops_before_raw_without_three_permissions(self):
        m=fixture.generate(self.root/"fixture")
        x=json.loads(m.read_bytes())
        x.update(mode=L.REAL,source_id=L.UN_SOURCE,release=L.RELEASE,config=L.REAL_CONFIG,
                 prior_combined_receipt_sha256=L.PRIOR_REAL_SHA)
        # In-memory hypothetical metadata ONLY; no actual permission file or
        # valid real manifest is persisted or source read.
        with mock.patch.object(L,"get_json",return_value=(x,i.canonical(x))), \
             mock.patch.object(i,"safe_input",side_effect=AssertionError("corpus read before gate")):
            with self.assertRaisesRegex(ValueError,"requires independent review"):
                L.Admission(m,mode=L.REAL)

    def test_exact_head_drift_and_before_consent(self):
        pk=L.packet()["members"]["ru_raw"]
        head={"status":200,"url":pk["url"],"bytes":pk["bytes"],"etag":pk["etag"],"last_modified":pk["last_modified"]}
        ref={k:pk[k] for k in ("path","url","bytes","etag","last_modified","api_id")}
        ref.update(head_before=head,head_after=copy.deepcopy(head),retrieved_at_utc="2026-12-24T20:00:00Z")
        t=L.utc("2026-12-24T19:00:00Z")
        self.assertIs(L.member_meta("ru_raw",ref,real=True,consent_time=t),ref)
        for k,v in (("url","https://example.invalid/x"),("bytes",2),("etag","wrong"),
                    ("api_id",1),("path","../ru.zip"),("head_after",{**head,"etag":"different"}),
                    ("retrieved_at_utc","2026-12-24T18:59:59Z")):
            with self.subTest(k=k),self.assertRaises(ValueError):
                L.member_meta("ru_raw",{**ref,k:v},real=True,consent_time=t)

    def test_capture_refuses_bad_review_before_opening_quarantine(self):
        bad=self.root/"not-a-review.json"
        bad.write_bytes(i.canonical({"test_only":True}))
        with mock.patch.object(L,"check_root",side_effect=AssertionError("quarantine opened before review")):
            with self.assertRaises(ValueError):
                L.capture_manifest(self.root/"absent",bad,"1"*64,bad,"2"*64)

    def test_synthetic_prior_tamper_and_permission_mismatch(self):
        m=fixture.generate(self.root/"fixture")
        a=L.Admission(m,mode=L.SYN)
        prior=m.parent/"prior"
        L.load_prior(a,prior)
        with self.assertRaises(ValueError):
            L.Admission(m,mode=L.SYN,review=self.root/"not-a-review",review_sha="1"*64)
        with (prior/"g1"/"intake.jsonl").open("ab") as f:f.write(b"tamper\n")
        with self.assertRaises(ValueError):
            L.load_prior(a,prior)

    def test_combined_scope_and_review_chronology_in_memory(self):
        # Pure metadata contract simulation; no real manifest, review, owner
        # permission, or actual source bytes are written or passed to the parser.
        codes={"TEST-ONLY":"review-code-map"}
        rv={"schema_version":1,"decision":"independently-reviewed-unpc-adapter-before-acquisition",
            "packet_sha256":L.PACKET_SHA,"review_commit":"a"*40,"reviewed_code":codes,
            "layout_contract":L.LAYOUT,"reviewed_at_utc":"2026-12-24T11:00:00Z"}
        rvpin=L.sha(i.canonical(rv))
        dec={"schema_version":1,"decision":"owner-approved-exact-unpc-acquisition-and-prior-reuse-after-review",
             "packet_sha256":L.PACKET_SHA,"review_sha256":rvpin,"prior_combined_receipt_sha256":L.PRIOR_REAL_SHA,
             "config":L.REAL_CONFIG,"allowed_scope":L.ALLOWED,"denied_scope":L.DENIED,
             "approved_at_utc":"2026-12-24T12:00:00Z"}
        rpath=self.root/"mock-review";apath=self.root/"mock-acquisition"
        def pinned(path,pin):
            obj=rv if path==rpath else dec
            raw=i.canonical(obj)
            L.check(L.sha(raw)==pin,"mock pin mismatch")
            return obj,raw,path
        def validate():
            return L.review_and_acquisition(rpath,L.sha(i.canonical(rv)),apath,L.sha(i.canonical(dec)))
        with mock.patch.object(L,"code_map",return_value=codes),mock.patch.object(L,"read_pinned",side_effect=pinned):
            self.assertEqual(validate()[1],L.utc(dec["approved_at_utc"]))
            before=copy.deepcopy(dec)
            for k,v in (("allowed_scope",L.ALLOWED+["model_training"]),("denied_scope",[]),
                        ("prior_combined_receipt_sha256","1"*64),("config",{**L.REAL_CONFIG,"train_cap_per_language":5_000_001}),
                        ("approved_at_utc","2026-12-24T10:59:59Z")):
                dec[k]=v
                with self.subTest(k=k),self.assertRaises(ValueError):validate()
                dec.clear();dec.update(before)
        self.assertFalse(rpath.exists());self.assertFalse(apath.exists())

    def test_actual_byte_permission_in_memory_no_corpus(self):
        # Intentional metadata simulation only. No real approvals/archives are
        # created; patch the metadata/evidence readers and assert the data
        # stream interface is never called.
        manifest=self.root/"never-written-manifest.json"
        review=self.root/"never-written-review.json";consent=self.root/"never-written-consent.json"
        auth=self.root/"never-written-auth.json"
        rpin="1"*64;cpin="2"*64
        m={"schema_version":1,"mode":L.REAL,"source_id":L.UN_SOURCE,"release":L.RELEASE,
           "packet_sha256":L.PACKET_SHA,"layout_contract":L.LAYOUT,"config":L.REAL_CONFIG,
           "review_sha256":rpin,"acquisition_consent_sha256":cpin,
           "prior_combined_receipt_sha256":L.PRIOR_REAL_SHA,
           "license_evidence":{"path":"license-evidence.txt","bytes":123,"sha256":"3"*64},
           "members":{}}
        for ix,(role,pk) in enumerate(L.packet()["members"].items(),4):
            head={"status":200,"url":pk["url"],"bytes":pk["bytes"],"etag":pk["etag"],"last_modified":pk["last_modified"]}
            m["members"][role]={**{k:pk[k] for k in ("path","url","bytes","etag","last_modified","api_id")},
                "sha256":str(ix)*64,"head_before":head,"head_after":dict(head),
                "retrieved_at_utc":"2026-12-24T13:00:00Z"}
        permit={"schema_version":1,"decision":"owner-approved-exact-unpc-bytes-and-prior-reuse","mode":L.REAL,
                "packet_sha256":L.PACKET_SHA,"review_sha256":rpin,"acquisition_consent_sha256":cpin,
                "manifest_sha256":L.sha(i.canonical(m)),"prior_combined_receipt_sha256":L.PRIOR_REAL_SHA,
                "config":L.REAL_CONFIG,"allowed_scope":L.ALLOWED,"denied_scope":L.DENIED,
                "approved_at_utc":"2026-12-24T14:00:00Z"}
        def fake_json(path,*args):
            if Path(path)==manifest:return m,i.canonical(m)
            # member_meta consults packet through separate mocked function
            raise AssertionError("unexpected file read")
        real_packet=L.packet()
        def admit():
            return L.Admission(manifest,mode=L.REAL,review=review,review_sha=rpin,
                               acquisition=consent,acquisition_sha=cpin,authorization=auth,
                               authorization_sha=L.sha(i.canonical(permit)))
        with mock.patch.object(L,"packet",return_value=real_packet),mock.patch.object(L,"get_json",side_effect=fake_json), \
             mock.patch.object(L,"review_and_acquisition",return_value=({"fixture-only":True},L.utc("2026-12-24T12:00:00Z"),())), \
             mock.patch.object(L,"read_pinned",side_effect=lambda path,pin:(permit,i.canonical(permit),path)), \
             mock.patch.object(i,"_read_ref",return_value=b"hypothetical test license metadata only"), \
             mock.patch.object(L,"check_root",return_value=self.root), \
             mock.patch.object(i,"safe_input",side_effect=AssertionError("real corpus read by metadata test")):
            self.assertTrue(admit().real)
            original=copy.deepcopy(permit)
            for k,v in (("manifest_sha256","f"*64),("approved_at_utc","2026-12-24T12:59:59Z"),
                        ("denied_scope",[]),("allowed_scope",L.ALLOWED+["morphology_derivation"]),
                        ("acquisition_consent_sha256","a"*64),("prior_combined_receipt_sha256","b"*64)):
                permit[k]=v
                with self.subTest(k=k),self.assertRaises(ValueError):admit()
                permit.clear();permit.update(original)
        self.assertFalse(manifest.exists());self.assertFalse(auth.exists())

    def test_whole_family_global_and_domain_caps(self):
        db=sqlite3.connect(":memory:");self.addCleanup(db.close)
        db.executescript("CREATE TABLE groups(root INT,rank TEXT,component TEXT,split TEXT);"
                         "CREATE TABLE docs(family_root INT,source_id TEXT,ru_count INT,en_count INT,keep INT);")
        db.executemany("INSERT INTO groups VALUES(?,?,?,?)",[(1,"a","a","train"),(2,"b","b","train"),
            (3,"c","c","train"),(4,"d","d","train"),(5,"e","e","validation")])
        db.executemany("INSERT INTO docs VALUES(?,?,?,?,?)",[(1,"formal",6,5,1),(1,"chatA",2,0,1),
            (2,"formal",2,1,1),(3,"formal",1,2,1),(3,"chatB",1,1,1),
            (3,"chatA",100,100,0),(4,"chatA",0,3,1),(5,"formal",100,100,1)])
        caps={"formal":7,"conversational":3}
        domains={"formal":"formal","chatA":"conversational","chatB":"conversational"}
        spend=g2.cap_train_domains(db,10,caps,domains)
        self.assertEqual(dict(db.execute("SELECT root,split FROM groups")),
                         {1:"train",2:"quota_excluded",3:"train",4:"quota_excluded",5:"validation"})
        self.assertEqual(spend,{"formal":{"ru":7,"en":7,"total":14},"conversational":{"ru":3,"en":1,"total":4}})
    def test_domain_policy_no_missing_unbounded_source(self):
        db=sqlite3.connect(":memory:");self.addCleanup(db.close)
        db.executescript("CREATE TABLE docs(source_id TEXT); INSERT INTO docs VALUES('formal');")
        with self.assertRaises(ValueError):g2.cap_train_domains(db,10,{"formal":11},{"formal":"formal"})
        with self.assertRaises(ValueError):g2.cap_train_domains(db,10,{"formal":5},{"unknown":"formal"})


if __name__=="__main__":
    unittest.main()
