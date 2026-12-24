"""Pure schema tests; all hash values below are fabricated fixture digests."""
import copy
import hashlib
import unittest
from intake import canonical, IntakeError, PUBLISHER_SCOPES
import publisher_g0 as g0

COMMIT = 'a' * 40
TREE = 'b' * 40


def digest(label):
    return hashlib.sha256(label.encode()).hexdigest()


def pack(obj):
    data = canonical(obj)
    return data, hashlib.sha256(data).hexdigest()


def review_fixture():
    return {"schema_version": 1, "purpose": "independent-adapter-review", "mode": "tatoeba-approved-pilot",
            "g0_revision": g0.G0_REVISION, "adapter_commit": COMMIT, "adapter_tree": TREE,
            "reviewer_evidence_sha256": digest("synthetic review evidence only"),
            "owner_scope_evidence_sha256": digest("synthetic owner receipt only"),
            "source_id": g0.SOURCE, "snapshot": g0.SNAPSHOT, "license": g0.LICENSE,
            "scopes": list(PUBLISHER_SCOPES), "members": g0.expected_members()}


def retrieval_fixture(review_sha):
    members = {}
    for role, m in g0.expected_members().items():
        members[role] = {"url": m["url"], "final_url": m["url"], "compressed_bytes": m["compressed_bytes"],
                         "catalog_before": m["catalog_modified"], "catalog_after": m["catalog_modified"],
                         "compressed_sha256": digest("fabricated compressed " + role),
                         "decompressed_sha256": digest("fabricated decompressed " + role),
                         "decompressed_bytes": 10000000, "retrieved_at_utc": "2026-12-24T17:00:00Z",
                         "http_last_modified": None, "http_etag": None}
    return {"schema_version": 1, "mode": "tatoeba-approved-pilot", "review_sha256": review_sha,
            "g0_revision": g0.G0_REVISION, "source_id": g0.SOURCE, "snapshot": g0.SNAPSHOT,
            "members": members, "license_evidence_sha256": digest("fabricated license evidence"),
            "catalog_evidence_sha256": digest("fabricated catalog evidence")}


class G0MetadataTests(unittest.TestCase):
    def setUp(self):
        self.review = review_fixture()
        self.revdata, self.revsha = pack(self.review)
        self.retrieval = retrieval_fixture(self.revsha)

    def check_review(self, r, **kw):
        data, sha = pack(r)
        return g0.validate_review(data, sha, expected_commit=kw.get("commit", COMMIT),
                                  expected_tree=kw.get("tree", TREE))

    def check_retrieval(self, r):
        data, sha = pack(r)
        return g0.validate_retrieval(data, sha, review_data=self.revdata, review_sha=self.revsha,
                                     expected_commit=COMMIT, expected_tree=TREE)

    def test_exact_metadata_fixture(self):
        self.assertEqual(self.check_review(self.review), self.review)
        self.assertEqual(self.check_retrieval(self.retrieval), self.retrieval)
        self.assertEqual(sum(m["compressed_bytes"] for m in self.review["members"].values()), 15443897)

    def test_review_identity_bound(self):
        for kw in ({"commit":"c"*40}, {"tree":"d"*40}):
            with self.subTest(kw=kw), self.assertRaises(IntakeError):
                self.check_review(self.review, **kw)
        with self.assertRaises(IntakeError):
            g0.validate_review(self.revdata, 'a'*64, expected_commit=COMMIT, expected_tree=TREE)

    def test_review_scope_and_license_and_extra_field(self):
        for k, v in (("scopes", PUBLISHER_SCOPES + ["model_training"]),
                     ("scopes", PUBLISHER_SCOPES + ["dictionary_distribution"]),
                     ("license", "CC-BY-2.0"), ("approval", True), ("mode", "synthetic")):
            with self.subTest(k=k, v=v), self.assertRaises(IntakeError):
                self.check_review({**self.review, k:v})

    def test_invalid_members(self):
        for k,v in (("final_url", "https://example.invalid/mirror"), ("compressed_bytes",518548),
                    ("catalog_after","26-Dec-2026 06:35"), ("decompressed_bytes",0),
                    ("compressed_sha256","0"*64), ("decompressed_sha256","garbage"),
                    ("retrieved_at_utc","2026-12-26T06:30:00Z"), ("retrieved_at_utc","2026-02-30T06:30:00Z"),
                    ("http_etag","x\n	test")):
            m = copy.deepcopy(self.retrieval); m["members"]["ru_cc0"][k] = v
            with self.subTest(k=k), self.assertRaises(IntakeError):
                self.check_retrieval(m)

    def test_missing_extra_member_and_duplicate_bytes(self):
        a = copy.deepcopy(self.retrieval); a["members"].pop("ru_base")
        b = copy.deepcopy(self.retrieval); b["members"]["ordinary_export"] = b["members"]["ru_cc0"]
        c = copy.deepcopy(self.retrieval); c["members"]["ru_base"]["compressed_sha256"] = c["members"]["ru_cc0"]["compressed_sha256"]
        for r in (a,b,c):
            with self.assertRaises(IntakeError): self.check_retrieval(r)

    def test_retrieval_review_binding(self):
        with self.assertRaises(IntakeError):
            self.check_retrieval({**self.retrieval, "review_sha256": digest("wrong synthetic review")})


if __name__ == '__main__':
    unittest.main()
