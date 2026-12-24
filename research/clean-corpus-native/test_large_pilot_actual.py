"""Metadata-only unit checks for additive schema consent. No corpus paths/bytes."""
import unittest
from unittest import mock
from pathlib import Path
import copy

import large_pilot_actual as A
L=A.L
H=lambda x:A.sha(x.encode())
ROOT=Path("C:/fixture-only") if __import__("os").name=="nt" else Path("/fixture-only")

class ActualGateTests(unittest.TestCase):
    def setUp(self):
        self.paths={x:ROOT/x for x in ("manifest","review","acquisition","authorization",
                                      "schema_review","schema_evidence","format_consent")}
        self.pin={x:H(x) for x in self.paths}
        self.old_codes={"old.py":{"bytes":1,"sha256":H("old")}}
        self.new_codes={"large_pilot_actual.py":{"bytes":2,"sha256":H("new")},
                        "unpc_opus_actual.py":{"bytes":3,"sha256":H("parser")}}
        self.member_hashes={k:H(k) for k in ("ru_raw","en_raw","alignment")}
        self.observation=dict(schema_version=1,mode=L.REAL,packet_sha256=L.PACKET_SHA,
            manifest_sha256=self.pin["manifest"],actual_member_sha256=self.member_hashes,
            layout_contract=A.LAYOUT,metadata_only=True,observed_at_utc="2026-12-24T10:00:02Z",
            observations={"fixture_structure":"metadata-only"},primary_source_refs=["fixture-reference"])
        self.evidence=L.i.canonical(self.observation)
        self.pin["schema_evidence"]=A.sha(self.evidence)
        self.review=dict(schema_version=1,decision=A.REVIEW_DECISION,mode=L.REAL,
            packet_sha256=L.PACKET_SHA,manifest_sha256=self.pin["manifest"],
            original_review_sha256=self.pin["review"],acquisition_consent_sha256=self.pin["acquisition"],
            prior_combined_receipt_sha256=L.PRIOR_REAL_SHA,
            original_actual_byte_authorization_sha256=self.pin["authorization"],original_reviewed_code=self.old_codes,
            new_reviewed_code=self.new_codes,symbol_schema_evidence_sha256=self.pin["schema_evidence"],
            layout_contract=A.LAYOUT,review_commit="a"*40,reviewed_at_utc="2026-12-24T10:00:03Z")
        self.consent=dict(schema_version=1,decision=A.FORMAT_DECISION,mode=L.REAL,
            packet_sha256=L.PACKET_SHA,manifest_sha256=self.pin["manifest"],
            original_actual_byte_authorization_sha256=self.pin["authorization"],
            actual_schema_review_sha256="",prior_combined_receipt_sha256=L.PRIOR_REAL_SHA,
            layout_contract=A.LAYOUT,config=copy.deepcopy(L.REAL_CONFIG),
            allowed_scope=list(L.ALLOWED),denied_scope=list(A.DENIED),approved_at_utc="2026-12-24T10:00:04Z")
        def old_init(a,manifest,**kwargs):
            self.assertEqual(kwargs["mode"],L.REAL)
            self.assertEqual(kwargs["authorization_sha"],self.pin["authorization"])
            a.root=ROOT/"quarantine"
            a.codes=self.old_codes
            a.admission_sha256=self.pin["authorization"]
            a.manifest_sha=self.pin["manifest"]
            a.m={"members":{k:{"retrieved_at_utc":"2026-12-24T10:00:01Z","sha256":v}
                            for k,v in self.member_hashes.items()}}
            a.evidence=[(self.paths["review"],b"old"),(self.paths["acquisition"],b"old"),
                        (self.paths["authorization"],L.i.canonical({"approved_at_utc":"2026-12-24T10:00:02Z"}))]
        self.old=mock.patch.object(L.Admission,"__init__",old_init);self.old.start();self.addCleanup(self.old.stop)
        for patch in (mock.patch.object(L.Admission,"unchanged",lambda a:None),
                      mock.patch.object(A,"new_code_map",lambda:self.new_codes),
                      mock.patch.object(A,"private",lambda p:p),
                      mock.patch.object(L,"read_pinned",self.read_pinned),
                      mock.patch.object(A.i,"safe_read",self.read_bytes)):
            patch.start();self.addCleanup(patch.stop)
    def read_bytes(self,path,*_):
        if path==self.paths["schema_evidence"]:return self.evidence
        if path==self.paths["schema_review"]:return L.i.canonical(self.review)
        if path==self.paths["format_consent"]:return L.i.canonical(self.consent)
        raise AssertionError("unexpected nonmetadata read")
    def read_pinned(self,path,pin):
        raw=self.read_bytes(path)
        A.check(A.sha(raw)==pin,"test pin mismatch")
        return L.i.json_value(raw,"metadata"),raw,path
    def admit(self):
        self.pin["schema_review"]=A.sha(L.i.canonical(self.review))
        self.consent["actual_schema_review_sha256"]=self.pin["schema_review"]
        self.pin["format_consent"]=A.sha(L.i.canonical(self.consent))
        kw={}
        for k in ("review","acquisition","authorization","schema_review","schema_evidence","format_consent"):
            kw[k]=self.paths[k];kw[k+"_sha"]=self.pin[k]
        return A.ActualAdmission(self.paths["manifest"],**kw)
    def test_all_exact_pins_admit_metadata_only(self):
        a=self.admit()
        self.assertEqual(a.admission_sha256,self.pin["format_consent"])
        self.assertEqual(a.format_lineage()["original_actual_byte_authorization_sha256"],self.pin["authorization"])
        self.evidence=b"changed"
        with self.assertRaises(L.i.IntakeError):a.unchanged()
    def test_reject_wrong_review_binding_and_stale_schema(self):
        for k,v in (("manifest_sha256",H("wrong")),("original_review_sha256",H("wrong")),
                    ("new_reviewed_code",{}),("symbol_schema_evidence_sha256",H("wrong")),
                    ("reviewed_at_utc","2026-12-24T10:00:00Z"),("layout_contract",L.LAYOUT)):
            with self.subTest(k=k):
                old=self.review[k];self.review[k]=v
                try:
                    with self.assertRaises(L.i.IntakeError):self.admit()
                finally:self.review[k]=old
    def test_reject_missing_denials_scope_and_early_owner_consent(self):
        for k,v in (("original_actual_byte_authorization_sha256",H("wrong")),("allowed_scope",["model_training"]),
                    ("denied_scope",L.DENIED),("approved_at_utc","2026-12-24T10:00:03Z"),("config",{})):
            with self.subTest(k=k):
                old=self.consent[k];self.consent[k]=v
                try:
                    with self.assertRaises(L.i.IntakeError):self.admit()
                finally:self.consent[k]=old
    def test_evidence_exact_member_scope_and_chronology(self):
        # Recalculate external pins so a failure is a semantic rejection, not merely a stale digest.
        cases=[("manifest_sha256",H("wrong")),("actual_member_sha256",{"ru_raw":H("ru_raw")}),
               ("metadata_only",False),("layout_contract",L.LAYOUT),
               ("observed_at_utc","2026-12-24T10:00:00Z"),
               ("observed_at_utc","2026-12-24T10:00:04Z"),("observations",[]),
               ("primary_source_refs",{})]
        for k,v in cases:
            with self.subTest(k=k,v=v):
                obs=copy.deepcopy(self.observation);obs[k]=v
                self.evidence=L.i.canonical(obs)
                self.pin["schema_evidence"]=A.sha(self.evidence)
                self.review["symbol_schema_evidence_sha256"]=self.pin["schema_evidence"]
                with self.assertRaises(L.i.IntakeError):self.admit()
        self.evidence=L.i.canonical(self.observation)+b" "
        self.pin["schema_evidence"]=A.sha(self.evidence)
        self.review["symbol_schema_evidence_sha256"]=self.pin["schema_evidence"]
        with self.assertRaises(L.i.IntakeError):self.admit()

    def test_original_gate_failure_prevents_new_metadata(self):
        with mock.patch.object(L.Admission,"__init__",side_effect=L.i.IntakeError("old gate rejected")), \
             mock.patch.object(A,"new_code_map",side_effect=AssertionError("too early")):
            with self.assertRaises(L.i.IntakeError):self.admit()

if __name__=="__main__":
    unittest.main()
