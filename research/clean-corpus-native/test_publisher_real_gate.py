"""Pure receipt-contract tests only; fabricated metadata never runs a real pilot."""
import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import intake as g1
import process as g2
import ngrams as g3
import publisher_g0 as g0
import publisher_real_intake as real
import publisher_real_gate as rg
import publisher_real_derive as derive
from test_publisher_g0 import digest, COMMIT, TREE


def fixture_gate():
    roles=tuple(sorted((role,digest("invented member "+role),size) for role,(size,_) in g0.CATALOG.items()))
    review_sha=digest("invented review"); retrieval_sha=digest("invented retrieval"); license_sha=digest("invented license")
    intake_sha=digest("invented intake"); screen_sha=digest("invented screening")
    source={"source_id":g0.SOURCE,"revision":retrieval_sha,"adapter":"tatoeba_publisher_real",
            "snapshot_sha256":retrieval_sha,"license_sha256":license_sha,
            "artifacts":[{"role":role,"sha256":sha,"bytes":size} for role,sha,size in roles],
            "input_records":5,"accepted_records":4,"rejected_records":1,"rejections":{"unknown_base":1}}
    rec={"schema_version":1,"stage":"G1","mode":real.MODE,"status":"quarantined-heuristic-screen-only",
         "g0_revision":g0.G0_REVISION,"review_sha256":review_sha,"retrieval_sha256":retrieval_sha,
         "adapter_commit":COMMIT,"adapter_tree":TREE,"intake_sha256":intake_sha,"intake_bytes":100,
         "input_records":5,"accepted_records":4,"rejected_records":1,"sources":[source],
         "authorized_experiment_scopes":list(g1.PUBLISHER_SCOPES),"g2_allowed":False,"training_allowed":False,
         "distribution_allowed":False,"production_replacement_allowed":False,"sanitation":"invented schema fixture only"}
    gate=rg.RealGate(review_sha,retrieval_sha,hashlib.sha256(g1.canonical(rec)).hexdigest(),intake_sha,
                     screen_sha,COMMIT,TREE,license_sha,roles)
    return rec,gate


class RealGateTests(unittest.TestCase):
    def test_exact_metadata_only_and_mode_separation(self):
        r,g=fixture_gate(); self.assertIsNone(g.validate_g1(r))
        index=g2.validate_receipt(r,real_gate=g)
        self.assertEqual(list(index),[(g0.SOURCE,g.retrieval_sha)])
        with self.assertRaises((ValueError,g1.IntakeError)):g2.validate_receipt(r)
        # Scope change invalidates exact screened G1 receipt even if caller trusts gate.
        r["authorized_experiment_scopes"].append("model_training")
        with self.assertRaises((ValueError,g1.IntakeError)):g2.validate_receipt(r,real_gate=g)

    def test_real_g2_receipt_cannot_enter_synthetic_g3(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); r,g=fixture_gate()
            (root/"process_receipt.json").write_bytes(g1.canonical({"schema_version":1,"stage":"G2",
                    "mode":real.MODE,"real_pilot_binding":g.binding()}))
            with self.assertRaises(g3.GateError):g3.read_receipt(root)
            with self.assertRaises(g3.GateError):g3.read_receipt(root,real_gate=g,expected_g2_sha=digest("wrong G2 bytes"))

    def test_missing_screening_refuses_before_output_or_derive(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);out=root/"out"
            with patch.object(derive,"load_gate",side_effect=g1.IntakeError("missing real screening")),\
                 patch.object(derive.g2,"run") as stage2,patch.object(derive.g3,"run") as stage3:
                with self.assertRaises(g1.IntakeError):
                    derive.run(root/"g1",root/"evidence",root/"screening",out,review_sha=digest("r"),
                               retrieval_sha=digest("a"),g1_sha=digest("g1"),screening_sha=digest("s"),
                               expected_commit=COMMIT,expected_tree=TREE)
                stage2.assert_not_called();stage3.assert_not_called();self.assertFalse(out.exists())

if __name__=="__main__":unittest.main()
