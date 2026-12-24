"""Detached post-G1 Q1/Q2 screening decision and exact identity binding.

This is a trust boundary with an actual human/operator supplied screening
receipt. No receipt is manufactured from test results. No real data is fetched.
"""
from dataclasses import dataclass
import hashlib
import os
import intake as g1
import publisher_g0 as g0
import publisher_real_intake as real

G1_FIELDS = {"schema_version", "stage", "mode", "status", "g0_revision", "review_sha256",
             "retrieval_sha256", "adapter_commit", "adapter_tree", "intake_sha256", "intake_bytes",
             "input_records", "accepted_records", "rejected_records", "sources", "authorized_experiment_scopes",
             "g2_allowed", "training_allowed", "distribution_allowed", "production_replacement_allowed", "sanitation"}
SCREEN_FIELDS = {"schema_version", "mode", "decision", "g0_revision", "source_id", "review_sha256",
                 "retrieval_sha256", "g1_receipt_sha256", "intake_sha256", "screening_evidence_sha256",
                 "scopes", "adapter_commit", "adapter_tree"}


@dataclass(frozen=True)
class RealGate:
    review_sha: str
    retrieval_sha: str
    g1_sha: str
    intake_sha: str
    screening_sha: str
    commit: str
    tree: str
    license_sha: str
    artifact_roles: tuple

    def binding(self):
        return {"g0_revision":g0.G0_REVISION,"source_id":g0.SOURCE,"review_sha256":self.review_sha,
                "retrieval_sha256":self.retrieval_sha,"g1_receipt_sha256":self.g1_sha,
                "intake_sha256":self.intake_sha,"screening_receipt_sha256":self.screening_sha,
                "adapter_commit":self.commit,"adapter_tree":self.tree,
                "license_evidence_sha256":self.license_sha}

    def validate_g1(self, r):
        g1.exact(r,G1_FIELDS,"quarantined G1 receipt")
        g1.check(hashlib.sha256(g1.canonical(r)).hexdigest()==self.g1_sha, "G1 screening receipt hash mismatch")
        g1.check(type(r["schema_version"]) is int and r["schema_version"]==1 and r["stage"]=="G1" and
                 r["mode"]==real.MODE and r["status"]=="quarantined-heuristic-screen-only", "not real quarantined G1")
        expected = {"g0_revision":g0.G0_REVISION,"review_sha256":self.review_sha,"retrieval_sha256":self.retrieval_sha,
                    "adapter_commit":self.commit,"adapter_tree":self.tree,"intake_sha256":self.intake_sha,
                    "authorized_experiment_scopes":g1.PUBLISHER_SCOPES}
        g1.check(all(r[k]==v for k,v in expected.items()),"real G1 scope identity mismatch")
        g1.check(all(r[k] is False for k in ("g2_allowed","training_allowed","distribution_allowed","production_replacement_allowed")),
                 "quarantined G1 flags invalid")
        g1.check(type(r["sources"]) is list and len(r["sources"])==1,"real G1 requires sole approved source")
        s=r["sources"][0]
        g1.check(type(s) is dict and s.get("source_id")==g0.SOURCE and s.get("adapter")=="tatoeba_publisher_real" and
                 s.get("revision")==s.get("snapshot_sha256")==self.retrieval_sha and s.get("license_sha256")==self.license_sha,
                 "real G1 source identity mismatch")
        roles=[]
        g1.check(type(s.get("artifacts")) is list,"invalid real G1 artifact inventory")
        for item in s["artifacts"]:
            g1.exact(item,{"role","sha256","bytes"},"real G1 artifact")
            roles.append((item["role"],item["sha256"],item["bytes"]))
        g1.check(tuple(sorted(roles))==self.artifact_roles,"real G1 compressed source inventory mismatch")


def load_gate(g1_dir, evidence, screening, *, review_sha, retrieval_sha, g1_sha, screening_sha,
              expected_commit, expected_tree):
    g1_dir,evidence,screening=real.disjoint_paths(g1_dir,evidence,screening)
    g1.check(real.git_identity()==(expected_commit,expected_tree),"not exact reviewed derivation checkout")
    _, retrieved=real.evidence_packet(evidence,review_sha,retrieval_sha,expected_commit=expected_commit,expected_tree=expected_tree)
    g1.sha(g1_sha,"G1 receipt hash");g1.sha(screening_sha,"screening receipt hash")
    with g1.safe_directory(g1_dir),g1.safe_directory(screening):
        g1.check(set(os.listdir(g1_dir))=={"intake.jsonl","intake_receipt.json"},"unexpected real G1 inventory")
        g1.check(set(os.listdir(screening))=={"screening.json","screening-evidence.bin"},"unexpected screening inventory")
        body=g1.safe_read(g1_dir/"intake_receipt.json")
        g1.check(hashlib.sha256(body).hexdigest()==g1_sha,"G1 receipt hash mismatch")
        r=g1.exact(g1.json_value(body,"G1"),G1_FIELDS,"G1")
        g1.check(g1.canonical(r)==body,"noncanonical G1 receipt")
        data=g1.safe_read(screening/"screening.json")
        g1.check(hashlib.sha256(data).hexdigest()==screening_sha,"screening receipt hash mismatch")
        s=g1.exact(g1.json_value(data,"screening"),SCREEN_FIELDS,"screening")
        g1.check(g1.canonical(s)==data,"noncanonical screening receipt")
        fixed={"schema_version":1,"mode":real.MODE,"decision":"local-q1-q2-screened",
               "g0_revision":g0.G0_REVISION,"source_id":g0.SOURCE,"review_sha256":review_sha,
               "retrieval_sha256":retrieval_sha,"g1_receipt_sha256":g1_sha,"intake_sha256":r["intake_sha256"],
               "scopes":g1.PUBLISHER_SCOPES,"adapter_commit":expected_commit,"adapter_tree":expected_tree}
        g1.check(type(s["schema_version"]) is int and all(s[k]==v for k,v in fixed.items()),"screening decision binding mismatch")
        g1.sha(s["screening_evidence_sha256"],"screening evidence SHA")
        evidence_bytes=g1.safe_read(screening/"screening-evidence.bin")
        g1.check(bool(evidence_bytes) and hashlib.sha256(evidence_bytes).hexdigest()==s["screening_evidence_sha256"],
                 "screening evidence byte mismatch")
        roles=tuple(sorted((role,m["compressed_sha256"],m["compressed_bytes"]) for role,m in retrieved["members"].items()))
        gate=RealGate(review_sha,retrieval_sha,g1_sha,r["intake_sha256"],screening_sha,expected_commit,expected_tree,
                      retrieved["license_evidence_sha256"],roles)
        gate.validate_g1(r)
        g1.sha(gate.intake_sha,"G1 intake SHA")
        g1.check(type(r["intake_bytes"]) is int and 0<r["intake_bytes"]<=g1.MAX_DECODED,"invalid intake size")
        g1.check(g1.file_digest(g1_dir/"intake.jsonl",g1.MAX_DECODED)==(r["intake_bytes"],gate.intake_sha),
                 "screened G1 text bytes mismatch")
        return gate
