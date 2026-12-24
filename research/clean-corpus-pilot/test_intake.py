"""Independent G1 synthetic-only intake tests. No network or historical data."""
from copy import deepcopy
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import intake as g1


def specs():
    return [
        {"id": "ru-one", "source_id": "ru-s", "documents": [
            {"doc_id": "r1", "family_id": "shared", "lang": "ru", "text": "Лунный сад цветёт."},
            {"doc_id": "r2", "family_id": "ru-next", "lang": "ru", "text": "Ёлка около дома."},
        ]},
        {"id": "en-one", "source_id": "en-s", "documents": [
            {"doc_id": "e1", "family_id": "shared", "lang": "en", "text": "A lunar garden blooms."},
        ]},
    ]


class IntakeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "input"
        self.manifest = g1.make_synthetic_manifest(self.root, specs())

    def write_manifest(self):
        (self.root / "manifest.json").write_bytes(g1.canonical(self.manifest) + b"\n")

    def file(self, file_id):
        return next(f for f in self.manifest["files"] if f["id"] == file_id)

    def path(self, file_id):
        return self.root / self.file(file_id)["path"]

    def rehash(self, file_id, data):
        self.path(file_id).write_bytes(data)
        self.file(file_id).update(bytes=len(data), sha256=g1.sha256(data))

    def reject(self, pattern=None):
        self.write_manifest()
        if pattern:
            with self.assertRaisesRegex(g1.IntakeError, pattern):
                g1.intake(self.root, self.manifest, allow_synthetic=True)
        else:
            with self.assertRaises(g1.IntakeError):
                g1.intake(self.root, self.manifest, allow_synthetic=True)

    def reject_before_any_io(self, pattern=None):
        """No file opens (not even rights/license evidence) on bad metadata."""
        self.write_manifest()
        with patch.object(g1._Root, "read", side_effect=AssertionError("opened bytes before approval")):
            if pattern:
                with self.assertRaisesRegex(g1.IntakeError, pattern):
                    g1.intake(self.root, self.manifest, allow_synthetic=True)
            else:
                with self.assertRaises(g1.IntakeError):
                    g1.intake(self.root, self.manifest, allow_synthetic=True)

    def reject_before_raw(self, pattern=None):
        """Metadata verification may run but no raw corpus open is permitted."""
        self.write_manifest()
        read = g1._Root.read
        seen = []

        def spy(reader, rel, *args, **kwargs):
            seen.append(rel)
            if rel.startswith("raw/"):
                raise AssertionError("opened raw shard before evidence verification")
            return read(reader, rel, *args, **kwargs)

        with patch.object(g1._Root, "read", spy):
            if pattern:
                with self.assertRaisesRegex(g1.IntakeError, pattern):
                    g1.intake(self.root, self.manifest, allow_synthetic=True)
            else:
                with self.assertRaises(g1.IntakeError):
                    g1.intake(self.root, self.manifest, allow_synthetic=True)
        return seen

    def test_valid_exact_reads_and_reproducibility(self):
        read = g1._Root.read
        seen = []

        def spy(reader, rel, *args, **kwargs):
            seen.append(rel)
            return read(reader, rel, *args, **kwargs)

        with patch.object(g1._Root, "read", spy):
            docs, snapshot = g1.intake(self.root, self.manifest, allow_synthetic=True)
        self.assertEqual([d["doc_id"] for d in docs], ["r1", "r2", "e1"])
        self.assertEqual([d["record_id"] for d in docs], ["r1", "r2", "e1"])
        self.assertEqual([d["ordinal"] for d in docs], [1, 2, 1])
        self.assertEqual(docs[0]["family_id"], docs[-1]["family_id"])
        self.assertEqual(snapshot["manifest_sha256"], g1.sha256(g1.canonical(self.manifest)))
        for f in self.manifest["files"]:
            observed = snapshot["verified_bytes"][f["id"]]
            self.assertEqual((len(observed), g1.sha256(observed)), (f["bytes"], f["sha256"]))
            self.assertEqual(seen.count(f["path"]), 1)
        self.assertEqual(snapshot["shard_observations"]["ru-one"]["records_seen"], 2)
        self.assertEqual(snapshot["shard_observations"]["en-one"]["records_seen"], 1)
        first_raw = next(i for i, p in enumerate(seen) if p.startswith("raw/"))
        self.assertTrue(all(not p.startswith("sources/") for p in seen[first_raw:]))
        other = Path(self.temp.name) / "other"
        other_manifest = g1.make_synthetic_manifest(other, specs())
        self.assertEqual(g1.canonical(other_manifest), g1.canonical(self.manifest))
        self.assertEqual(g1.intake(other, g1.load_manifest(other), allow_synthetic=True), (docs, snapshot))

    def test_explicit_synthetic_flag_required(self):
        with patch.object(g1._Root, "read", side_effect=AssertionError("opened unapproved input")):
            with self.assertRaisesRegex(g1.IntakeError, "synthetic-only"):
                g1.intake(self.root, self.manifest)
            with self.assertRaises(g1.IntakeError):
                g1.intake(self.root, self.manifest, allow_synthetic=1)

    def test_non_synthetic_purpose_blocked(self):
        self.manifest["purpose"] = "pilot"
        self.reject_before_any_io("synthetic-only")

    def test_bad_second_source_scope_blocks_entire_intake(self):
        self.manifest["sources"][1]["rights"]["scopes"]["text_use"] = "blocked"
        self.reject_before_any_io("rights scope")

    def test_missing_scope(self):
        del self.manifest["sources"][1]["rights"]["scopes"]["cache_storage"]
        self.reject_before_any_io("missing or unknown fields")

    def test_unresolved_privacy(self):
        self.manifest["sources"][1]["rights"]["privacy_review"] = "unresolved"
        self.reject_before_any_io("privacy")

    def test_unresolved_upstream(self):
        self.manifest["sources"][0]["rights"]["upstream_review"] = "blocked"
        self.reject_before_any_io("upstream")

    def test_pending_obligations(self):
        self.manifest["sources"][0]["rights"]["obligations"] = ["fixture obligation"]
        self.manifest["sources"][0]["rights"]["obligations_status"] = "pending"
        self.reject_before_any_io("obligations")

    def test_unresolved_license(self):
        self.manifest["sources"][1]["license"]["expression"] = "CC0-1.0 AND NOASSERTION"
        self.reject_before_any_io("license")

    def test_missing_primary_evidence(self):
        self.manifest["sources"][1]["license"]["primary_evidence"] = []
        self.reject_before_any_io("primary license evidence")

    def test_future_rights_decision(self):
        self.manifest["sources"][1]["rights"]["decided_at"] = "2099-01-01T00:00:00Z"
        self.reject_before_any_io("future")

    def test_unresolved_revision(self):
        self.manifest["sources"][0]["revision"] = {"kind": "unresolved", "value": None}
        self.reject_before_any_io("revision")

    def test_nonmatching_revision(self):
        self.manifest["sources"][0]["revision"]["value"] = "1" * 64
        self.reject_before_any_io("revision")

    def test_real_file_classification(self):
        self.file("raw-en-one")["classification"] = "approved_nonpersonal"
        self.reject_before_any_io("non-synthetic classification")

    def test_unapproved_disposition(self):
        self.manifest["shards"][0]["disposition"] = "excluded"
        self.reject_before_any_io("not explicitly admitted")

    def test_unknown_shard_source(self):
        self.manifest["shards"][1]["source"] = "unknown-source"
        self.reject_before_any_io("unknown source")

    def test_unknown_raw_file(self):
        self.manifest["shards"][1]["file"] = "raw-unknown"
        self.reject_before_any_io("unknown file reference")

    def test_duplicate_raw_hash(self):
        self.file("raw-en-one")["sha256"] = self.file("raw-ru-one")["sha256"]
        self.reject_before_any_io("duplicate shard SHA-256")

    def test_duplicate_manifest_ids(self):
        self.manifest["shards"].append(deepcopy(self.manifest["shards"][0]))
        self.reject_before_any_io("duplicate identifier")

    def test_legacy_config_url_rejected_before_io(self):
        self.manifest["shards"][0]["neural_input"]["url"] = "https://example.invalid/legacy/data"
        self.reject_before_any_io("non-synthetic or unknown source URL")

    def test_no_unknown_manifest_fields(self):
        self.manifest["legacy_cache"] = "data/old-cache.bin"
        self.reject_before_any_io("unknown fields")

    def test_unsafe_paths(self):
        original = self.file("raw-ru-one")["path"]
        for path in ("../forbidden", "/etc/passwd", "raw/../../other", "raw\\ru-one.jsonl",
                     "C:/corpus.txt", "raw/CON.jsonl", "raw/ru-one.jsonl.", "raw//ru-one.jsonl",
                     "raw/./ru-one.jsonl", "raw/other.jsonl"):
            with self.subTest(path=path):
                self.file("raw-ru-one")["path"] = path
                self.reject_before_any_io("unsafe path")
        self.file("raw-ru-one")["path"] = original

    def test_undeclared_file_no_open(self):
        path = self.root / "raw" / "unknown.jsonl"
        path.write_text("never open this")
        self.reject_before_raw("unknown or missing input inventory")

    def test_missing_declared_file_no_open(self):
        self.path("raw-en-one").unlink()
        self.reject_before_raw("unknown or missing input inventory")

    def test_passed_manifest_mismatch(self):
        self.manifest["shards"][0]["reason"] = "different synthetic reason"
        with self.assertRaisesRegex(g1.IntakeError, "differs from on-disk manifest"):
            g1.intake(self.root, self.manifest, allow_synthetic=True)

    def test_duplicate_json_key_in_manifest(self):
        (self.root / "manifest.json").write_bytes(b'{"schema_version":1,"schema_version":2}')
        with self.assertRaisesRegex(g1.IntakeError, "duplicate JSON key"):
            g1.load_manifest(self.root)

    def test_shard_pin_mismatch_checked_before_any_raw(self):
        self.file("raw-en-one")["sha256"] = "1" * 64
        seen = self.reject_before_raw("unknown or mismatched shard member pin")
        self.assertIn("sources/en-s/snapshot.json", seen)
        self.assertNotIn("raw/ru-one.jsonl", seen)

    def test_tampered_rights_evidence_rehashed_before_any_raw(self):
        self.rehash("en-s-decision", b"{}")
        self.reject_before_raw("rights evidence does not bind")

    def test_license_evidence_rehashed_rejected_before_raw(self):
        self.rehash("en-s-license", b"not a synthetic license marker")
        self.reject_before_raw("synthetic license evidence marker mismatch")

    def test_byte_hash_mismatch(self):
        p = self.path("raw-en-one")
        data = p.read_bytes()
        p.write_bytes(data.replace(b"lunar", b"solar"))
        self.assertEqual(len(data), p.stat().st_size)
        self.reject("SHA-256 mismatch")

    def test_truncated_raw_file(self):
        p = self.path("raw-ru-one")
        p.write_bytes(p.read_bytes()[:-1])
        self.reject("SHA-256 mismatch")

    def test_root_symlink(self):
        alias = Path(self.temp.name) / "alias"
        alias.symlink_to(self.root, target_is_directory=True)
        with self.assertRaises(g1.IntakeError):
            g1.load_manifest(alias)

    def test_ancestor_symlink(self):
        alias = Path(self.temp.name) / "alias"
        alias.symlink_to(self.root.parent, target_is_directory=True)
        with self.assertRaises(g1.IntakeError):
            g1.load_manifest(alias / self.root.name)

    def test_raw_symlink(self):
        raw = self.path("raw-ru-one")
        external = Path(self.temp.name) / "outside"
        external.write_bytes(raw.read_bytes())
        raw.unlink()
        raw.symlink_to(external)
        self.reject("symlink")

    def test_metadata_symlink_no_raw(self):
        p = self.path("en-s-decision")
        external = Path(self.temp.name) / "outside"
        external.write_bytes(p.read_bytes())
        p.unlink()
        p.symlink_to(external)
        self.reject_before_raw("symlink")

    def test_raw_hardlink_rejected(self):
        raw = self.path("raw-ru-one")
        os.link(raw, Path(self.temp.name) / "outside-hardlink")
        self.reject("hardlink")

    def test_fifo_no_block(self):
        raw = self.path("raw-ru-one")
        raw.unlink()
        os.mkfifo(raw)
        self.reject("non-regular")

    def test_directory_replacement_after_inventory(self):
        raw = self.root / "raw"
        external = Path(self.temp.name) / "outside-dir"
        inventory = g1._Root.inventory
        hit = False

        def replace(reader, paths):
            nonlocal hit
            inventory(reader, paths)
            if not hit:
                raw.rename(external)
                raw.symlink_to(external, target_is_directory=True)
                hit = True

        with patch.object(g1._Root, "inventory", replace):
            with self.assertRaises(g1.IntakeError):
                g1.intake(self.root, self.manifest, allow_synthetic=True)
        self.assertTrue(hit)

    def test_late_raw_symlink_after_inventory(self):
        raw = self.path("raw-en-one")
        external = Path(self.temp.name) / "outside"
        external.write_bytes(raw.read_bytes())
        read = g1._Root.read

        def replace(reader, rel, *args, **kwargs):
            if rel == "raw/en-one.jsonl":
                raw.unlink()
                raw.symlink_to(external)
            return read(reader, rel, *args, **kwargs)

        with patch.object(g1._Root, "read", replace):
            with self.assertRaisesRegex(g1.IntakeError, "symlink"):
                g1.intake(self.root, self.manifest, allow_synthetic=True)

    def test_replace_path_after_fd_open_rejected(self):
        raw = self.path("raw-ru-one")
        inode = raw.stat().st_ino
        substitute = Path(self.temp.name) / "outside"
        substitute.write_bytes(raw.read_bytes())
        read = os.read
        hit = False

        def replace(fd, count):
            nonlocal hit
            if not hit and os.fstat(fd).st_ino == inode:
                os.replace(substitute, raw)
                hit = True
            return read(fd, count)

        with patch.object(os, "read", replace):
            with self.assertRaisesRegex(g1.IntakeError, "changed while reading"):
                g1.intake(self.root, self.manifest, allow_synthetic=True)
        self.assertTrue(hit)

    def test_immutable_verified_bytes_and_late_mutation_failure(self):
        raw = self.path("raw-ru-one")
        original = raw.read_bytes()
        parse = g1.parse_docs
        hit = False

        def mutate(data, source_id, shard_id):
            nonlocal hit
            if shard_id == "ru-one":
                self.assertEqual(data, original)
                raw.write_bytes(original.replace("Лунный".encode(), "Сонный".encode()))
                self.assertEqual(data, original, "parser receives immutable observed bytes")
                hit = True
            return parse(data, source_id, shard_id)

        with patch.object(g1, "parse_docs", mutate):
            with self.assertRaisesRegex(g1.IntakeError, "changed after verification"):
                g1.intake(self.root, self.manifest, allow_synthetic=True)
        self.assertTrue(hit)

    def test_retry_after_rejected_partial_attempt(self):
        raw = self.path("raw-en-one")
        saved = raw.read_bytes()
        raw.write_bytes(saved.replace(b"lunar", b"solar"))
        with self.assertRaises(g1.IntakeError):
            g1.intake(self.root, self.manifest, allow_synthetic=True)
        raw.write_bytes(saved)
        result = g1.intake(self.root, self.manifest, allow_synthetic=True)
        self.assertEqual(result, g1.intake(self.root, self.manifest, allow_synthetic=True))

    def test_parse_docs_duplicate_doc_ids(self):
        row = g1.canonical({"doc_id": "same", "family_id": "f", "lang": "en", "text": "fiction"}) + b"\n"
        with self.assertRaisesRegex(g1.IntakeError, "duplicate doc_id"):
            g1.parse_docs(row + row, "en-s", "en-one")

    def test_parse_docs_extra_field_rejected(self):
        data = g1.canonical({"doc_id": "same", "family_id": "f", "lang": "en", "text": "fiction", "extra": "unexpected"}) + b"\n"
        with self.assertRaises(g1.IntakeError):
            g1.parse_docs(data, "en-s", "en-one")

    def test_fixture_refuses_overwrite(self):
        with self.assertRaisesRegex(g1.IntakeError, "inventory"):
            g1.make_synthetic_manifest(self.root, specs())

    def test_fixture_refuses_symlink_root(self):
        alias = Path(self.temp.name) / "alias"
        target = Path(self.temp.name) / "empty"
        target.mkdir()
        alias.symlink_to(target, target_is_directory=True)
        with self.assertRaises(g1.IntakeError):
            g1.make_synthetic_manifest(alias, specs())
        self.assertEqual(list(target.iterdir()), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
