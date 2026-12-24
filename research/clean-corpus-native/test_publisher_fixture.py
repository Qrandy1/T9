"""Independent publisher-shaped synthetic contract tests; never real inputs."""
import bz2
import hashlib
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest

import intake as g1
import process as g2
import ngrams as g3
import run_native
from make_publisher_fixture import generate, invented_members, DATE


def change_line(data, old, new):
    body = bz2.decompress(data)
    if body.count(old) != 1:
        raise AssertionError("fixture line must have unique replacement")
    return bz2.compress(body.replace(old, new))


def rows(p):
    return [json.loads(row) for row in p.read_bytes().splitlines()]


class PublisherTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="t9-publisher-shape-")
        self.root = Path(self.tmp.name)
        self.members = invented_members()

    def tearDown(self):
        self.tmp.cleanup()

    def refuse(self, overrides=None, edit=None):
        manifest = generate(self.root / "input", overrides=overrides)
        if edit:
            edit(manifest)
        out = self.root / "output"
        with self.assertRaises((g1.IntakeError, OSError, UnicodeError, ValueError)):
            g1.prepare(manifest, out)
        self.assertFalse(out.exists())

    def test_exact_four_roles_and_date_and_rejects(self):
        manifest = generate(self.root / "input")
        out = self.root / "out"
        receipt = g1.prepare(manifest, out)
        self.assertEqual(receipt["accepted_records"], 157)
        self.assertEqual(receipt["input_records"], 162)
        self.assertEqual(receipt["sources"][0]["rejections"], {
            "unknown_base": 1, "translation": 1, "missing_base": 1,
            "sensitive_or_quotation_marker": 2})
        got = rows(out / "intake.jsonl")
        self.assertEqual({row["last_modified"] for row in got}, {DATE})
        self.assertEqual({row["source_id"] for row in got}, {g1.PUBLISHER_SOURCE})
        self.assertEqual(len({row["doc_id"] for row in got}), len(got))
        self.assertEqual({r["role"] for r in receipt["sources"][0]["artifacts"]}, set(g1.PUBLISHER_FILES))
        self.assertFalse({"3100000", "3100001", "3100002", "3199998", "3199999"} & {r["doc_id"] for r in got})
        self.assertNotIn("ненастоящее", (out/"intake.jsonl").read_text())
        self.assertNotIn("quotation marker", (out/"intake.jsonl").read_text())
        self.assertNotIn("3100000", (out/"intake_receipt.json").read_text())
        self.assertEqual(json.loads((manifest.parent/"scope.json").read_bytes())["scopes"], g1.PUBLISHER_SCOPES)

    def test_duplicate_base_same_language_fails(self):
        self.refuse({"ru_base": bz2.compress(bz2.decompress(self.members["ru_base"]) + b"3100000\t0\n")})

    def test_duplicate_base_cross_language_fails(self):
        self.refuse({"en_base": bz2.compress(bz2.decompress(self.members["en_base"]) + b"3100000\t0\n")})

    def test_cross_language_join_fails(self):
        # RU CC0 row 3100002 was missing base; a wrong EN index must not admit it.
        self.refuse({"en_base": bz2.compress(bz2.decompress(self.members["en_base"]) + b"3100002\t0\n")})

    def test_duplicate_cc0_global_fails_even_if_rejected(self):
        duplicate = bz2.decompress(self.members["ru_cc0"]).splitlines()[0] + b"\n"
        self.refuse({"ru_cc0": bz2.compress(bz2.decompress(self.members["ru_cc0"]) + duplicate)})

    def test_three_field_old_shape_fails(self):
        self.refuse({"en_cc0": bz2.compress(b"3100001\teng\tInvented old shape\n")})

    def test_wrong_code_fails(self):
        self.refuse({"ru_cc0": change_line(self.members["ru_cc0"], b"3100000\trus\t", b"3100000\teng\t")})

    def test_invalid_calendar_date_fails(self):
        self.refuse({"ru_cc0": bz2.compress("3100004\trus\tВымышленная тестовая фраза\t2026-02-30 01:02:03\n".encode())})

    def test_unknown_not_confused_with_malformed_base(self):
        self.refuse({"ru_base": change_line(self.members["ru_base"], b"3100000\t\\N\n", b"3100000\tNULL\n")})

    def test_compression_tamper_fails(self):
        self.refuse({"ru_cc0": self.members["ru_cc0"] + b"trailing"})

    def test_unauthorized_real_mode_fails(self):
        def edit(path):
            value = json.loads(path.read_bytes()); value["mode"] = "tatoeba-approved-pilot"
            path.write_bytes(g1.canonical(value))
        self.refuse(edit=edit)

    def test_training_scope_escalation_fails_even_rehashed(self):
        def edit(path):
            r = json.loads(path.read_bytes()); p = path.parent/"scope.json"
            scope = json.loads(p.read_bytes()); scope["scopes"].append("model_training")
            b = g1.canonical(scope); p.write_bytes(b)
            r["scope"].update(bytes=len(b), sha256=hashlib.sha256(b).hexdigest())
            path.write_bytes(g1.canonical(r))
        self.refuse(edit=edit)

    def test_extra_role_fails(self):
        def edit(path):
            r = json.loads(path.read_bytes()); m = r["sources"][0]["artifacts"]
            m["ordinary_export"] = m["ru_cc0"].copy(); path.write_bytes(g1.canonical(r))
        self.refuse(edit=edit)

    def test_quota_whole_groups_and_no_validation_refill(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.executescript("CREATE TABLE groups(root INTEGER PRIMARY KEY, split TEXT,rank TEXT,component TEXT);"
                         "CREATE TABLE docs(family_root INTEGER, keep INTEGER, ru_count INTEGER, en_count INTEGER);")
        groups = [(1,"train","a","a"),(2,"train","b","b"),(3,"train","c","c"),
                  (4,"validation","d","d"),(5,"train","e","e")]
        db.executemany("INSERT INTO groups VALUES (?,?,?,?)", groups)
        db.executemany("INSERT INTO docs VALUES (?,?,?,?)", [(1,1,6,0),(1,1,0,3),(2,1,5,0),
                       (3,1,4,0),(4,1,10,10),(5,1,0,7),(5,0,0,100)])
        self.assertEqual(g2.cap_publisher_train(db, 10), {"ru":10,"en":10})
        self.assertEqual(dict(db.execute("SELECT root,split FROM groups")),
                         {1:"train",2:"quota_excluded",3:"train",4:"validation",5:"train"})

    def test_end_to_end_and_same_seed_replay(self):
        manifest = generate(self.root / "input")
        a, b = self.root/"a", self.root/"b"
        run_native.run(manifest, a); run_native.run(manifest, b)
        ra = json.loads((a/"pipeline_receipt.json").read_bytes())
        rb = json.loads((b/"pipeline_receipt.json").read_bytes())
        self.assertEqual(ra, rb)
        p = json.loads((a/"g2/process_receipt.json").read_bytes())
        self.assertEqual(p["config"]["publisher_train_cap_per_language"], 250000)
        for lang in ("ru","en"):
            self.assertLessEqual(p["counts"]["train"]["lexical_tokens"][lang], 250000)
        train = rows(a/"g2/train.jsonl"); val = rows(a/"g2/validation.jsonl")
        self.assertFalse({r["family_id"] for r in train} & {r["family_id"] for r in val})
        n = json.loads((a/"g3/ngram_receipt.json").read_bytes())
        self.assertEqual(n["mode"], "synthetic"); self.assertFalse(n["training_allowed"])
        self.assertFalse(n["production_replacement_allowed"])
        self.assertEqual(n["train_counts"], p["counts"]["train"])
        # Removing quota evidence must fail before derived outputs publish.
        p["config"].pop("publisher_train_cap_per_language")
        (a/"g2/process_receipt.json").write_bytes(g2.newline(p))
        with self.assertRaises((g3.GateError, ValueError)):
            g3.run(a/"g2", self.root/"bad_g3")
        self.assertFalse((self.root/"bad_g3").exists())


if __name__ == "__main__":
    unittest.main()
