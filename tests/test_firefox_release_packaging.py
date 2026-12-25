#!/usr/bin/env python3
"""Isolated Git/archive tests with pinned artwork. Builds and rights checks are mocked."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import prepare_firefox_release as f


class FirefoxPackaging(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(self.temp.name)
        self.root = self.base / "source"
        self.root.mkdir()
        for name in set(f.SOURCE_FILES) | f.GENERATED | {f.RIGHTS_CHECK, f.RIGHTS_LOCK}:
            self.put(name, b"synthetic " + name.encode())
        for name in f.ARTWORK_SOURCES:
            self.put(name, (f.ROOT / name).read_bytes())
        for name in f.ARTWORK_OUTPUTS:
            self.put(name, (f.ROOT / "artwork/firefox" / Path(name).name).read_bytes())
        self.put(f.README, b"# @PACKAGING_STATUS@\n")
        for code in (f.PACKAGER_CODE, f.ARCHIVE_HELPER):
            self.put(code, (Path(f.__file__).parent / Path(code).name).read_bytes())
        self.put("package-lock.json", b'{"packages":{"node_modules/esbuild":{"version":"synthetic"}}}')
        self.manifest = {"manifest_version": 3, "name": "T9 synthetic", "description": "Test",
                         "version": "1.0.0", "permissions": ["storage", "activeTab"],
                         "host_permissions": ["<all_urls>"],
                         "browser_specific_settings": {"gecko": {"id": f.GECKO_ID, "strict_min_version": f.TESTED_FIREFOX_MINIMUM}}}
        self.put("manifest.json", json.dumps(self.manifest).encode())
        self.put("research/fake.txt", b"do not archive")
        self.put("scripts/release_test/fake.txt", b"synthetic forbidden location")
        self.put(".env", b"fake secret")
        self.git("init", "-q")
        self.git("config", "user.name", "Synthetic test")
        self.git("config", "user.email", "test@example.invalid")
        self.commit("fixture")

    def tearDown(self):
        self.temp.cleanup()

    def put(self, rel, data):
        file = self.root / rel
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)
        return file

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.root), *args],
                                       stderr=subprocess.DEVNULL).decode().strip()

    def commit(self, msg):
        self.git("add", ".")
        self.git("commit", "-qm", msg)
        self.identity = {"commit": self.git("rev-parse", "HEAD"), "tree": self.git("rev-parse", "HEAD^{tree}")}

    def allow_declaration(self):
        self.manifest["browser_specific_settings"]["gecko"]["data_collection_permissions"] = {"required": ["none"]}
        self.put("manifest.json", json.dumps(self.manifest).encode())
        self.put("LICENSE", b"synthetic fixture license")
        self.put("NOTICE", b"synthetic fixture notice")
        self.commit("fixture declaration")

    def approval(self):
        path = self.base / "approval.json"
        path.write_text(json.dumps({"schemaVersion": 1, "target": "firefox",
            "status": "APPROVED_FOR_PACKAGING", **self.identity, "version": "1.0.0",
            "manifestSha256": f.sha((self.root / "manifest.json").read_bytes()),
            "rightsEvidence": "synthetic fixture", "privacyAndDeclarationEvidence": "synthetic fixture",
            "finalCandidateEvidence": "synthetic fixture"}))
        return path

    def prepare(self, name="out", **kwargs):
        return f.prepare(self.root, self.base / name, **self.identity, **kwargs)

    def simulate_rights(self, strict=1, inventory=0):
        def fake(root, *args, check=True):
            self.assertEqual(root, self.root)
            self.assertEqual(args[:2], ("node", f.RIGHTS_CHECK))
            return subprocess.CompletedProcess(args, inventory if "--inventory-only" in args else strict)
        return patch.object(f, "run", side_effect=fake)

    def mock_build(self):
        return patch.object(f, "build_firefox", side_effect=lambda root, expected: dict(expected))

    def test_exact_deterministic_rehearsal_and_source_exclusion(self):
        with self.mock_build() as builds, self.simulate_rights():
            a = self.prepare("one")
            b = self.prepare("two")
        self.assertEqual(a, b)
        self.assertEqual(builds.call_count, 4)
        self.assertEqual(a["status"], f.REHEARSAL)
        self.assertTrue(a["verifiedIndependentSourceRebuild"])
        self.assertEqual(a["rightsGate"]["strictExit"], 1)
        self.assertIsNone(a["ownerApprovalSha256"])
        self.assertEqual(set(a["archives"]), {"firefox", "source"})
        self.assertEqual(set(a["archives"]["firefox"]["entries"]), set(f.RUNTIME))
        for file in (self.base / "one").iterdir():
            self.assertEqual(file.read_bytes(), (self.base / "two" / file.name).read_bytes())
        with zipfile.ZipFile(self.base / "one" / a["archives"]["source"]["file"]) as z:
            self.assertEqual(set(z.namelist()), set(f.SOURCE_FILES) | {"README.md"})
            self.assertFalse(any("release_test/" in name or "research/" in name or ".env" in name for name in z.namelist()))
            self.assertIn(f.REHEARSAL.encode(), z.read("README.md"))
        self.assertIn(f.REHEARSAL, (self.base / "one" / "README.txt").read_text())

    def test_strict_rights_failure_never_builds_or_creates_output(self):
        with self.mock_build() as builds, self.simulate_rights(strict=1) as run:
            with self.assertRaisesRegex(ValueError, "strict release rights gate failed"):
                self.prepare(release=True)
        self.assertFalse((self.base / "out").exists())
        self.assertFalse(builds.called)
        self.assertEqual(run.call_count, 1)
        self.assertNotIn("--inventory-only", run.call_args.args)

    def test_rehearsal_integrity_failure_no_output(self):
        with self.mock_build() as builds, self.simulate_rights(inventory=1):
            with self.assertRaisesRegex(ValueError, "integrity gate failed"):
                self.prepare()
        self.assertFalse(builds.called)
        self.assertFalse((self.base / "out").exists())

    def test_release_missing_declaration_fails_after_strict_gate(self):
        with self.mock_build() as builds, self.simulate_rights(strict=0) as run:
            with self.assertRaisesRegex(ValueError, "confirmed AMO data declaration"):
                self.prepare(release=True)
        self.assertEqual(run.call_count, 1)
        self.assertFalse(builds.called)
        self.assertFalse((self.base / "out").exists())

    def test_release_missing_owner_approval(self):
        self.allow_declaration()
        with self.mock_build() as builds, self.simulate_rights(strict=0):
            with self.assertRaisesRegex(ValueError, "separate owner approval"):
                self.prepare(release=True)
        self.assertFalse(builds.called)
        self.assertFalse((self.base / "out").exists())

    def test_release_owner_approval_wrong_commit(self):
        self.allow_declaration()
        approval = self.approval()
        doc = json.loads(approval.read_text())
        doc["commit"] = "0" * 40
        approval.write_text(json.dumps(doc))
        with self.mock_build() as builds, self.simulate_rights(strict=0):
            with self.assertRaisesRegex(ValueError, "approval mismatch"):
                self.prepare(release=True, approval=approval)
        self.assertFalse(builds.called)
        self.assertFalse((self.base / "out").exists())

    def test_hypothetical_strict_fixture_only_includes_exact_notices(self):
        self.allow_declaration()
        approval = self.approval()
        with self.mock_build(), self.simulate_rights(strict=0) as run:
            result = self.prepare(release=True, approval=approval)
        self.assertEqual(result["status"], f.RELEASE)
        self.assertTrue(result["unsigned"])
        self.assertFalse(result["uploaded"])
        self.assertEqual(run.call_count, 2)
        self.assertTrue(all("--inventory-only" not in call.args for call in run.call_args_list))
        self.assertEqual(set(result["archives"]["firefox"]["entries"]), set(f.RUNTIME) | set(f.NOTICES))
        self.assertEqual(set(result["archives"]["source"]["entries"]), set(f.SOURCE_FILES) | set(f.ARTWORK_SOURCES) | set(f.NOTICES) | {"README.md"})
        source = result["archives"]["source"]["entries"]
        runtime = result["archives"]["firefox"]["entries"]
        self.assertEqual((len(source), len(runtime)), (70, 28))
        for name, digest in f.ARTWORK_SOURCES.items():
            self.assertNotIn(name, runtime)
            self.assertEqual(source[name]["sha256"], digest)
        for name, digest in f.ARTWORK_OUTPUTS.items():
            self.assertEqual(source[name], runtime[name])
            self.assertEqual(runtime[name]["sha256"], digest)

    def test_release_rejects_mismatched_artwork_before_build(self):
        self.allow_declaration()
        for name in [*f.ARTWORK_SOURCES, *f.ARTWORK_OUTPUTS]:
            with self.subTest(name=name):
                original = (self.root / name).read_bytes()
                self.put(name, b"unexpected revision")
                self.commit("change one asset")
                with self.mock_build() as builds, self.simulate_rights(strict=0):
                    with self.assertRaisesRegex(ValueError, "artwork differs"):
                        self.prepare(release=True, approval=self.approval())
                    self.assertFalse(builds.called)
                    self.assertFalse((self.base / "out").exists())
                self.put(name, original)

    def test_release_rejects_review_copies_even_with_mocked_rights(self):
        self.allow_declaration()
        for name in f.NOTICES:
            with self.subTest(name=name):
                original = (self.root / name).read_bytes()
                draft = f.ROOT / "docs/amo-v1-release-prep" / (name + ".template")
                self.put(name, draft.read_bytes())
                self.commit("try unapproved notice")
                with self.mock_build() as builds, self.simulate_rights(strict=0):
                    with self.assertRaisesRegex(ValueError, "not placeholders"):
                        self.prepare(release=True, approval=self.approval())
                    self.assertFalse(builds.called)
                    self.assertFalse((self.base / "out").exists())
                self.put(name, original)

    def test_reviewed_declaration_patch_only_changes_gecko_consent(self):
        raw = (f.ROOT / "manifest.json").read_bytes()
        digest = "8c9bcba3690b4215191f7088eedc44b0f4e74e29cf5af974252198e2dd9cdd9b"
        patch_file = f.ROOT / "docs/amo-v1-release-prep/patches/conditional-firefox-local-only-declaration.patch"
        self.put("manifest.json", raw)
        if f.sha(raw) == digest:
            self.git("apply", "--reverse", str(patch_file))
            raw = (self.root / "manifest.json").read_bytes()
        self.assertEqual(f.sha(raw), "bc7796874706dfb433eea21155d7d56a9a7e23306199bbcb2a1b50d0eab4e55c")
        self.git("apply", "--check", str(patch_file))
        self.git("apply", str(patch_file))
        self.assertEqual(self.git("diff", "--name-only"), "manifest.json")
        patched = (self.root / "manifest.json").read_bytes()
        self.assertEqual(f.sha(patched), digest)
        expected = json.loads(raw)
        expected["browser_specific_settings"]["gecko"]["data_collection_permissions"] = {"required": ["none"]}
        self.assertEqual(json.loads(patched), expected)
        self.assertEqual(f.validate_manifest(patched, release=True)["declaration"], {"required": ["none"]})

    def test_dirty_and_wrong_identity(self):
        self.put("unused.txt", b"dirty")
        with self.assertRaisesRegex(ValueError, "checkout is dirty"):
            self.prepare()
        (self.root / "unused.txt").unlink()
        with self.assertRaisesRegex(ValueError, "checkout identity mismatch"):
            f.prepare(self.root, self.base / "wrong", commit="0" * 40, tree=self.identity["tree"])

    def test_assume_unchanged_not_a_bypass(self):
        self.git("update-index", "--assume-unchanged", "data/bigrams.json")
        self.put("data/bigrams.json", b"changed")
        self.assertEqual(self.git("status", "--porcelain"), "")
        with self.assertRaisesRegex(ValueError, "differs from committed bytes"):
            self.prepare()
        self.assertFalse((self.base / "out").exists())

    def test_mismatched_packaging_code_refused(self):
        self.put(f.PACKAGER_CODE, b"synthetic stale version")
        self.commit("stale packager")
        with self.mock_build() as builds, self.simulate_rights():
            with self.assertRaisesRegex(ValueError, "executing packager/helper differs"):
                self.prepare()
        self.assertFalse(builds.called)
        self.assertFalse((self.base / "out").exists())

    def test_unexpected_asset_refused_without_archive(self):
        self.put("data/not-allowed.bin", b"synthetic forbidden")
        self.commit("extra asset")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            self.prepare()
        self.assertFalse((self.base / "out").exists())

    def test_symlink_resource_refused(self):
        fpath = self.root / "data/bigrams.json"
        fpath.unlink()
        fpath.symlink_to(self.root / ".env")
        self.commit("synthetic symlink")
        with self.assertRaisesRegex(ValueError, "non-regular"):
            self.prepare()

    def test_invalid_version_id_permissions_and_declaration_refused(self):
        for key, value, message in (("version", "0.9.9", "expected version"),
                                    ("permissions", ["storage", "tabs"], "permission inventory")):
            with self.subTest(key=key):
                m = dict(self.manifest, **{key: value})
                with self.assertRaisesRegex(ValueError, message):
                    f.validate_manifest(json.dumps(m).encode(), False)
        self.manifest["browser_specific_settings"]["gecko"]["id"] = "wrong"
        with self.assertRaisesRegex(ValueError, "Gecko ID"):
            f.validate_manifest(json.dumps(self.manifest).encode(), False)
        self.manifest["browser_specific_settings"]["gecko"].update(id=f.GECKO_ID, strict_min_version="128.0")
        with self.assertRaisesRegex(ValueError, "tested Firefox strict_min_version"):
            f.validate_manifest(json.dumps(self.manifest).encode(), False)
        self.manifest["browser_specific_settings"]["gecko"].update(strict_min_version=f.TESTED_FIREFOX_MINIMUM, data_collection_permissions={"required": ["other"]})
        with self.assertRaisesRegex(ValueError, "unreviewed"):
            f.validate_manifest(json.dumps(self.manifest).encode(), False)

    def test_independent_rebuild_mismatch_rejected(self):
        def build(root, expected):
            data = dict(expected)
            if root.name == "independent-source":
                data["options.js"] += b"tamper"
            return data
        with patch.object(f, "build_firefox", side_effect=build), self.simulate_rights():
            with self.assertRaisesRegex(ValueError, "archive payload differs"):
                self.prepare()
        self.assertFalse((self.base / "out").exists())

    def test_atomic_publish_failure_leaves_no_partial_destination(self):
        if f.os.name == "nt":
            self.skipTest("POSIX exclusive reservation test")
        stage = self.base / "stage"
        stage.mkdir()
        (stage / "sample").write_bytes(b"synthetic complete archive")
        out = self.base / "publish"
        with patch.object(f.os, "replace", side_effect=OSError("synthetic failure")):
            with self.assertRaisesRegex(OSError, "synthetic failure"):
                f.publish_stage(stage, out)
        self.assertFalse(out.exists())
        self.assertTrue((stage / "sample").is_file())

    def test_existing_and_inside_output_refused(self):
        existing = self.base / "existing"
        existing.mkdir()
        marker = existing / "keep"
        marker.write_text("unchanged")
        with self.assertRaisesRegex(ValueError, "new directory"):
            self.prepare("existing")
        self.assertEqual(marker.read_text(), "unchanged")
        with self.assertRaisesRegex(ValueError, "outside"):
            f.prepare(self.root, self.root / "inside", **self.identity)


if __name__ == "__main__":
    unittest.main(verbosity=2)
