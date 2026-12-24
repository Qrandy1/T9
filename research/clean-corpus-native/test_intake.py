"""Small synthetic-only tests for native G1. No dependencies or network."""
import bz2
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import intake as g1


def _ref(root, rel, data):
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data)
    return {"path": rel, "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest()}


def fixture(root, overrides=None, sources=None):
    overrides = overrides or {}
    sources = sources or list(g1.SPECS)
    root.mkdir(parents=True, exist_ok=True)
    default = {
        "ru_cc0": bz2.compress("1\trus\tЭто вымышленный пример.\n2\trus\tПеревод.\n".encode()),
        "en_cc0": bz2.compress(b"3\teng\tA fictitious example.\n4\teng\tUnmatched.\n"),
        "sentences_base": bz2.compress(b"1\t0\n2\t7\n3\t0\n"),
        "parallel_tsv": "pair-1\tЭто вымышленная пара.\tA fictitious parallel pair.\n".encode(),
        "local_jsonl": g1.canonical({"doc_id": "d1", "family_id": "fam-1", "lang": "ru",
                                   "text": "Вымышленный пример для теста."}) +
                       g1.canonical({"doc_id": "d1", "family_id": "fam-1", "lang": "en",
                                     "text": "A fictitious test example."}),
    }
    default.update(overrides)
    rows = []
    scope_sources = []
    for sid in sources:
        adapter, analog, files = g1.SPECS[sid]
        prefix = "sources/" + sid + "/"
        arts = {role: _ref(root, prefix + filename, default[role])
                for role, filename in files.items()}
        license_file = _ref(root, prefix + "LICENSE.txt",
                            default.get("license:" + sid, g1.FIXTURE_LICENSE))
        src = {
            "source_id": sid, "adapter": adapter, "version": g1.FIXTURE_VERSION,
            "primary_url": "https://example.invalid/" + sid,
            "license_expression": "LicenseRef-SyntheticOnly",
            "analog_license": analog, "license": license_file, "artifacts": arts,
        }
        snapshot = _ref(root, prefix + "snapshot.json", g1.canonical({
            "schema_version": 1, "mode": "synthetic", **src,
        }))
        src["revision"] = snapshot["sha256"]
        src["snapshot"] = snapshot
        rows.append(src)
        scope_sources.append({
            "source_id": sid, "revision": src["revision"],
            "snapshot_sha256": snapshot["sha256"], "license_sha256": license_file["sha256"],
        })
    scope_obj = {
        "schema_version": 1, "mode": "synthetic", "approval_kind": "fixture-only",
        "scopes": g1.SCOPES, "sources": scope_sources,
    }
    scope = _ref(root, "scope.json", g1.canonical(scope_obj))
    manifest = {
        "schema_version": 1, "mode": "synthetic", "scope": scope, "sources": rows,
    }
    _ref(root, "manifest.json", g1.canonical(manifest))
    return root / "manifest.json", manifest


class IntakeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="t9-native-g1-test-")
        self.root = Path(self.tmp.name)
        self.manifest, self.man = fixture(self.root / "input")
        self.target = self.root / "out"

    def tearDown(self):
        self.tmp.cleanup()

    def rows(self, path=None):
        p = (path or self.target) / "intake.jsonl"
        return [json.loads(line) for line in p.read_bytes().splitlines()]

    def refuse(self, manifest=None):
        with self.assertRaises((g1.IntakeError, OSError, UnicodeError)):
            g1.prepare(manifest or self.manifest, self.target)
        self.assertFalse(self.target.exists())

    def edit_manifest(self):
        self.manifest.write_bytes(g1.canonical(self.man))

    def test_all_adapters_and_exact_receipt(self):
        r = g1.prepare(self.manifest, self.target)
        self.assertEqual(r["accepted_records"], 6)
        self.assertEqual(r["input_records"], 8)
        self.assertEqual(r["rejected_records"], 2)
        self.assertEqual(r["sources"][0]["rejections"], {"translation": 1, "missing_base": 1})
        got = self.rows()
        self.assertEqual([x["doc_id"] for x in got[:2]], ["1", "3"])
        self.assertEqual(got[2]["family_id"], got[3]["family_id"])
        self.assertEqual(got[4]["family_id"], got[5]["family_id"])
        self.assertEqual({x["lang"] for x in got[2:4]}, {"ru", "en"})
        for x in got:
            self.assertEqual(set(x), {"source_id", "revision", "doc_id", "family_id",
                                      "lang", "text", "source_sha256"})
            src = next(s for s in r["sources"] if s["source_id"] == x["source_id"])
            role = ({"ru": "ru_cc0", "en": "en_cc0"}[x["lang"]]
                    if src["adapter"] == "tatoeba_cc0" else src["artifacts"][0]["role"])
            self.assertEqual(x["source_sha256"],
                             next(a["sha256"] for a in src["artifacts"] if a["role"] == role))
        self.assertEqual(g1.file_digest(self.target / "intake.jsonl"),
                         (r["intake_bytes"], r["intake_sha256"]))
        self.assertEqual(set(p.name for p in self.target.iterdir()),
                         {"intake.jsonl", "intake_receipt.json"})
        self.assertNotIn("fictitious", (self.target / "intake_receipt.json").read_text("utf-8"))

    def test_deterministic_output(self):
        g1.prepare(self.manifest, self.target)
        other = self.root / "other"
        g1.prepare(self.manifest, other)
        for n in ("intake.jsonl", "intake_receipt.json"):
            self.assertEqual((self.target / n).read_bytes(), (other / n).read_bytes())

    def test_family_identity_stable_across_revision(self):
        g1.prepare(self.manifest, self.target)
        altered, _ = fixture(self.root / "new-input", {
            "local_jsonl": g1.canonical({"doc_id": "d1", "family_id": "fam-1",
                                         "lang": "ru", "text": "Другой вымышленный пример."})
        }, ["synthetic-project-authored"])
        other = self.root / "other"
        g1.prepare(altered, other)
        before, after = self.rows()[4], self.rows(other)[0]
        self.assertEqual(before["family_id"], after["family_id"])
        self.assertNotEqual(before["revision"], after["revision"])

    def test_cli(self):
        p = subprocess.run([sys.executable, "-B", str(Path(g1.__file__).resolve()),
                            "--manifest", str(self.manifest), "--output", str(self.target)],
                           capture_output=True, text=True, check=False)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(json.loads(p.stdout)["accepted_records"], 6)
        self.assertTrue((self.target / "intake_receipt.json").exists())
        repeated = subprocess.run([sys.executable, "-B", str(Path(g1.__file__).resolve()),
                                   "--manifest", str(self.manifest), "--output", str(self.target)],
                                  capture_output=True, text=True, check=False)
        self.assertNotEqual(repeated.returncode, 0)

    def test_real_mode_and_self_approval_refused(self):
        self.man["mode"] = "real"
        self.man["approved"] = True
        self.edit_manifest()
        self.refuse()

    def test_scope_hash_mismatch(self):
        p = self.manifest.parent / "scope.json"
        p.write_bytes(p.read_bytes() + b" ")
        self.refuse()

    def test_approval_is_not_single_flag(self):
        bad = {"schema_version": 1, "mode": "synthetic", "approval_kind": "fixture-only",
               "approved": True}
        self.man["scope"] = _ref(self.manifest.parent, "scope.json", g1.canonical(bad))
        self.edit_manifest()
        self.refuse()

    def test_source_identity_and_path_mismatches(self):
        self.man["sources"][0]["artifacts"]["ru_cc0"]["path"] = "../outside.bz2"
        self.edit_manifest()
        self.refuse()

    def test_non_cc0_member_refused(self):
        self.man["sources"][0]["artifacts"]["ru_cc0"]["path"] = (
            "sources/synthetic-tatoeba-cc0/rus_ccby.tsv.bz2")
        self.edit_manifest()
        self.refuse()

    def test_revision_conflict(self):
        self.man["sources"][0]["revision"] = "a" * 64
        self.edit_manifest()
        self.refuse()

    def test_license_marker_required_even_if_all_hashes_match(self):
        manifest, _ = fixture(self.root / "bad-license", {
            "license:synthetic-project-authored": b"an invented real license\n"
        }, ["synthetic-project-authored"])
        self.refuse(manifest)

    def test_artifact_tampered(self):
        p = self.manifest.parent / self.man["sources"][2]["artifacts"]["local_jsonl"]["path"]
        data = bytearray(p.read_bytes())
        data[-3] ^= 1
        p.write_bytes(data)
        self.refuse()

    def test_duplicate_json_key(self):
        self.manifest.write_bytes(b'{"schema_version":1,' + self.manifest.read_bytes()[1:])
        self.refuse()

    def test_conflicting_tatoeba_base(self):
        p, _ = fixture(self.root / "bad", {"sentences_base": bz2.compress(b"1\t0\n1\t8\n")},
                       ["synthetic-tatoeba-cc0"])
        self.refuse(p)

    def test_unknown_base(self):
        p, _ = fixture(self.root / "bad", {"sentences_base": bz2.compress(b"1\tunknown\n")},
                       ["synthetic-tatoeba-cc0"])
        self.refuse(p)

    def test_language_mismatch(self):
        p, _ = fixture(self.root / "bad", {"ru_cc0": bz2.compress(b"1\teng\twrong\n")},
                       ["synthetic-tatoeba-cc0"])
        self.refuse(p)

    def test_duplicate_tatoeba_id_across_languages(self):
        p, _ = fixture(self.root / "bad", {"en_cc0": bz2.compress(b"1\teng\tambiguous\n")},
                       ["synthetic-tatoeba-cc0"])
        self.refuse(p)

    def test_bz2_trailing_and_truncated(self):
        for i, b in enumerate((bz2.compress(b"1\t0\n") + b"junk",
                               bz2.compress(b"1\t0\n")[:-5],
                               bz2.compress(b"1\t0\n") + bz2.compress(b"3\t0\n"))):
            p, _ = fixture(self.root / ("bad" + str(i)), {"sentences_base": b},
                           ["synthetic-tatoeba-cc0"])
            self.refuse(p)

    def test_un_malformed_or_duplicate_identity(self):
        for i, data in enumerate((b"pair\tOnly one language\n",
                                  b"pair\tRU\tEN\npair\tRU2\tEN2\n")):
            p, _ = fixture(self.root / ("bad" + str(i)), {"parallel_tsv": data},
                           ["synthetic-un-v1"])
            self.refuse(p)

    def test_local_bad_row(self):
        p, _ = fixture(self.root / "bad", {"local_jsonl":
                       b'{"doc_id":"d","family_id":"f","lang":"zh","text":"fake"}\n'},
                       ["synthetic-project-authored"])
        self.refuse(p)

    def test_missing_lf_refused(self):
        p, _ = fixture(self.root / "bad", {"parallel_tsv": b"pair\tRU\tEN"},
                       ["synthetic-un-v1"])
        self.refuse(p)

    def test_hardlink_member_refused(self):
        path = self.manifest.parent / self.man["sources"][2]["artifacts"]["local_jsonl"]["path"]
        linked = self.root / "same-bytes"
        try:
            os.link(path, linked)
        except OSError as exc:
            self.skipTest("hardlink unavailable")
        self.refuse()

    def test_symlink_member_refused(self):
        path = self.manifest.parent / self.man["sources"][2]["artifacts"]["local_jsonl"]["path"]
        actual = self.root / "other-file"
        path.rename(actual)
        try:
            path.symlink_to(actual)
        except OSError:
            self.skipTest("system symlink privilege unavailable")
        self.refuse()

    def test_reparse_or_symlink_ancestor_refused(self):
        real = self.manifest.parent
        link = self.root / "link-dir"
        try:
            link.symlink_to(real, target_is_directory=True)
        except OSError:
            self.skipTest("system directory symlink privilege unavailable")
        self.refuse(link / "manifest.json")


    def test_real_mode_even_with_otherwise_valid_manifest(self):
        self.man["mode"] = "real"
        self.edit_manifest()
        self.refuse()

    @unittest.skipUnless(os.name == "nt", "Windows-specific junction test")
    def test_windows_junction_ancestor_refused(self):
        # Junctions do not generally require the Windows symlink privilege.
        # The target and junction are both created under our unique temp root.
        link = self.root / "junction"
        real = self.manifest.parent
        made = subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", str(link), str(real)],
                              capture_output=True, check=False)
        if made.returncode != 0:
            self.skipTest("system junction creation unavailable")
        try:
            self.assertTrue(getattr(link.lstat(), "st_file_attributes", 0) & 0x400)
            self.refuse(link / "manifest.json")
            # Ensure output ancestor checks also reject the junction.
            with self.assertRaises((g1.IntakeError, OSError)):
                g1.prepare(self.manifest, link / "subdir-out")
        finally:
            # Remove exactly the created junction, never recurse into its target.
            if link.parent == self.root and getattr(link.lstat(), "st_file_attributes", 0) & 0x400:
                os.rmdir(link)

    def test_output_no_replace(self):
        self.target.mkdir()
        sentinel = self.target / "sentinel"
        sentinel.write_bytes(b"do not overwrite")
        with self.assertRaises((g1.IntakeError, OSError)):
            g1.prepare(self.manifest, self.target)
        self.assertEqual(sentinel.read_bytes(), b"do not overwrite")

    def test_atomic_publish_no_replace(self):
        stage = self.root / "stage"
        stage.mkdir()
        (stage / "staged").write_bytes(b"not published")
        self.target.mkdir()
        with self.assertRaises((g1.IntakeError, OSError)):
            g1.publish_output(stage, self.target)
        self.assertEqual(list(self.target.iterdir()), [])
        self.assertTrue((stage / "staged").exists())


if __name__ == "__main__":
    unittest.main()
