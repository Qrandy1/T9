"""Synthetic negative and byte-verifier tests, never a real acquisition receipt."""
import bz2
import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import intake as g1
import process as g2
import publisher_real_intake as real
from test_publisher_g0 import review_fixture, retrieval_fixture, pack, digest, COMMIT, TREE


class RealIntakeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="t9-real-mode-negative-")
        self.root = Path(self.tmp.name)
        self.quarantine = self.root/"quarantine"
        self.evidence = self.root/"evidence"
        self.output = self.root/"out"
        self.quarantine.mkdir(); self.evidence.mkdir()
        for lang in ("rus","eng"):
            (self.quarantine/lang).mkdir()
        # Private metadata example contains only invented hashes/test strings;
        # positive actual intake is deliberately NOT simulated.
        self.review = review_fixture()
        self.review_data, self.review_sha = pack(self.review)
        self.retrieval = retrieval_fixture(self.review_sha)
        self.retrieval_data, self.retrieval_sha = pack(self.retrieval)
        (self.evidence/"review.json").write_bytes(self.review_data)
        (self.evidence/"retrieval.json").write_bytes(self.retrieval_data)
        for name, value in (("reviewer-evidence.bin", "synthetic review evidence only"),
                            ("owner-scope-evidence.bin", "synthetic owner receipt only"),
                            ("license-evidence.bin", "fabricated license evidence"),
                            ("catalog-evidence.bin", "fabricated catalog evidence")):
            (self.evidence/name).write_text(value,encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def evidence_check(self):
        return real.evidence_packet(self.evidence, self.review_sha, self.retrieval_sha,
                                    expected_commit=COMMIT, expected_tree=TREE)

    def test_metadata_evidence_bytes_only(self):
        self.assertEqual(self.evidence_check(), (self.review,self.retrieval))
        (self.evidence/"license-evidence.bin").write_bytes(b"not the pinned evidence")
        with self.assertRaises(g1.IntakeError): self.evidence_check()

    def test_private_evidence_extra_refused(self):
        (self.evidence/"extra.txt").write_text("synthetic")
        with self.assertRaises(g1.IntakeError): self.evidence_check()

    def test_quarantine_exact_inventory(self):
        for p in g1.PUBLISHER_FILES.values():
            (self.quarantine/p).write_bytes(b"invented non-corpus placeholder")
        real.check_quarantine_inventory(self.quarantine)
        (self.quarantine/"eng"/"ordinary_sentences.tsv.bz2").write_bytes(b"forbidden")
        with self.assertRaises(g1.IntakeError): real.check_quarantine_inventory(self.quarantine)

    def test_decoded_size_hash_and_trailing(self):
        body = b"invented local test bytes only\n"
        compressed = bz2.compress(body)
        path = self.quarantine/"fixture.tsv.bz2"
        def ref(data):
            path.write_bytes(data)
            return {"path":path.name,"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest()}
        expect = hashlib.sha256(body).hexdigest()
        r = ref(compressed)
        self.assertEqual(real.verify_decoded_member(self.quarantine,r,len(body),expect), (len(body),expect))
        for size,sha in ((len(body)+1,expect),(len(body)-1,expect),(len(body),digest("incorrect"))):
            with self.subTest(size=size,sha=sha), self.assertRaises(g1.IntakeError):
                real.verify_decoded_member(self.quarantine,r,size,sha)
        for data in (compressed+b"trailing", compressed[:-3],compressed+compressed):
            with self.assertRaises((g1.IntakeError,OSError,EOFError,ValueError)):
                real.verify_decoded_member(self.quarantine,ref(data),len(body),expect)

    def test_git_mismatch_stops_before_any_input_or_evidence(self):
        with patch.object(real,"git_identity",return_value=("c"*40,TREE)), \
             patch.object(real,"evidence_packet") as evidence, \
             patch.object(real,"verify_decoded_member") as raw:
            with self.assertRaises(g1.IntakeError):
                real.prepare(self.quarantine,self.evidence,self.output,review_sha=self.review_sha,
                             retrieval_sha=self.retrieval_sha,expected_commit=COMMIT,expected_tree=TREE)
            evidence.assert_not_called(); raw.assert_not_called()
        self.assertFalse(self.output.exists())

    def test_forged_evidence_stops_before_member_access(self):
        (self.evidence/"owner-scope-evidence.bin").write_bytes(b"wrong fabricated fixture")
        with patch.object(real,"git_identity",return_value=(COMMIT,TREE)), \
             patch.object(real,"verify_decoded_member") as raw:
            with self.assertRaises(g1.IntakeError):
                real.prepare(self.quarantine,self.evidence,self.output,review_sha=self.review_sha,
                             retrieval_sha=self.retrieval_sha,expected_commit=COMMIT,expected_tree=TREE)
            raw.assert_not_called()
        self.assertFalse(self.output.exists())

    def test_preflight_valid_metadata_still_refuses_wrong_artifact_bytes(self):
        for p in g1.PUBLISHER_FILES.values():
            (self.quarantine/p).write_bytes(bz2.compress(b"invented tiny fixture\n"))
        with patch.object(real,"git_identity",return_value=(COMMIT,TREE)):
            with self.assertRaises(g1.IntakeError):
                real.prepare(self.quarantine,self.evidence,self.output,review_sha=self.review_sha,
                             retrieval_sha=self.retrieval_sha,expected_commit=COMMIT,expected_tree=TREE)
        self.assertFalse(self.output.exists())

    def test_private_paths_must_be_disjoint_and_outside_repo(self):
        for args in ((self.quarantine,self.evidence,self.quarantine/"nested"),
                     (self.quarantine,self.evidence,real.REPO/"forbidden")):
            with self.assertRaises(g1.IntakeError): real.disjoint_paths(*args)

    def test_real_receipt_cannot_enter_synthetic_g2(self):
        # Only a synthetic-shaped fake receipt marked real; G2 must not reinterpret it.
        fake = dict.fromkeys(g2.RECEIPT_FIELDS, None)
        fake.update(mode=real.MODE,stage="G1",schema_version=1)
        with self.assertRaises(ValueError): g2.validate_receipt(fake)


if __name__ == "__main__":
    unittest.main()
