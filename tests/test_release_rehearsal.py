#!/usr/bin/env python3
"""Synthetic archive safety/reproducibility checks, independent of production data."""
import importlib.util
import json
from pathlib import Path
import stat
import subprocess
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

spec = importlib.util.spec_from_file_location("rehearsal", Path(__file__).resolve().parents[1] / "scripts/prepare_release_rehearsal.py")
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)
sys.path.insert(0,str(Path(__file__).resolve().parents[1] / "scripts"))
from verify_release_rehearsal import verify


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(self.temp.name)
        self.root = self.base / "source"
        self.root.mkdir()

    def tearDown(self):
        self.temp.cleanup()

    def put(self, rel, data=b"synthetic"):
        file = self.root / rel
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)
        return file

    def fake_checkout(self):
        for name in set(r.SOURCE) | r.GENERATED | {"docs/AMO_SOURCE_BUILD.md"}:
            self.put(name)
        for target in ("firefox", "chrome"):
            for name in r.RUNTIME:
                self.put(f"dist/{target}/{name}", b'{"version":"0.9.9"}' if name == "manifest.json" else b"synthetic")
        self.put("research/private/holdout.txt", b"never include")
        self.put("temp/checkpoint.bin", b"never include")
        self.put(".env", b"never include")

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.root), *args],
                                       stderr=subprocess.DEVNULL).decode().strip()

    def real_git_checkout(self):
        self.fake_checkout()
        self.put(".gitignore", b"dist/\nresearch/\ntemp/\n.env\n")
        self.git("init", "-q")
        self.git("config", "user.name", "Synthetic test")
        self.git("config", "user.email", "test@example.invalid")
        self.git("add", ".")
        self.git("commit", "-qm", "synthetic input")
        return {"commit": self.git("rev-parse", "HEAD"), "tree": self.git("rev-parse", "HEAD^{tree}")}

    def mock_node_checks(self):
        # Keep Git subprocesses real. Only synthetic JS fixture checks are mocked.
        real_run = subprocess.run
        def dispatch(args, *pos, **kwargs):
            if args[0] == "node":
                return subprocess.CompletedProcess(args, 0)
            return real_run(args, *pos, **kwargs)
        return patch.object(r.subprocess, "run", side_effect=dispatch)

    def test_commit_bound_receipt_and_expected_identity(self):
        identity = self.real_git_checkout()
        with self.mock_node_checks():
            a = r.prepare(self.root, self.base / "bound", require_git=True)
            b = r.prepare(self.root, self.base / "bound2", require_git=True)
        self.assertEqual(a["checkout"], identity)
        self.assertEqual(a, b)
        self.assertEqual((self.base / "bound" / "REHEARSAL.json").read_bytes(),
                         (self.base / "bound2" / "REHEARSAL.json").read_bytes())
        rebuilt = self.base / "rebuilt"
        shutil.copytree(self.root, rebuilt, ignore=shutil.ignore_patterns(".git"))
        shutil.copyfile(rebuilt / "docs/AMO_SOURCE_BUILD.md", rebuilt / "README.md")
        verify(self.base / "bound", rebuilt, expected_commit=identity["commit"], expected_tree=identity["tree"])
        with self.assertRaisesRegex(ValueError, "identity mismatch"):
            verify(self.base / "bound", rebuilt, expected_commit="0" * 40, expected_tree=identity["tree"])
        with self.assertRaisesRegex(ValueError, "both expected"):
            verify(self.base / "bound", rebuilt, expected_commit=identity["commit"])
        report_path = self.base / "bound" / "REHEARSAL.json"
        report = json.loads(report_path.read_text())
        report["checkout"]["tree"] = "../not-a-hash"
        report_path.write_text(json.dumps(report))
        with self.assertRaisesRegex(ValueError, "invalid checkout"):
            verify(self.base / "bound", rebuilt)

    def test_git_required_rejects_non_checkout(self):
        self.fake_checkout()
        with self.assertRaisesRegex(ValueError, "requires a valid Git checkout"):
            r.prepare(self.root, self.base / "bound", require_git=True)
        self.assertFalse((self.base / "bound").exists())

    def test_git_required_rejects_dirty_checkout(self):
        self.real_git_checkout()
        self.put("manifest.json", b"changed")
        with self.assertRaisesRegex(ValueError, "checkout is dirty"):
            r.prepare(self.root, self.base / "bound", require_git=True)
        self.assertFalse((self.base / "bound").exists())

    def test_committed_bytes_checked_even_if_git_status_clean(self):
        self.real_git_checkout()
        self.git("update-index", "--assume-unchanged", "data/bigrams.json")
        self.put("data/bigrams.json", b"changed")
        self.assertEqual(self.git("status", "--porcelain"), "")
        with self.mock_node_checks():
            with self.assertRaisesRegex(ValueError, "differs from committed bytes: data/bigrams.json"):
                r.prepare(self.root, self.base / "bound", require_git=True)
        self.assertFalse((self.base / "bound").exists())

    def test_changed_head_during_archive_writing_rejected(self):
        self.real_git_checkout()
        real_write = r.write_archive
        def write_and_commit(path, data):
            real_write(path, data)
            if path.name.endswith("-firefox-UNSIGNED-REHEARSAL.xpi"):
                self.git("commit", "--allow-empty", "-qm", "changed head")
        with self.mock_node_checks(), patch.object(r, "write_archive", side_effect=write_and_commit):
            with self.assertRaisesRegex(ValueError, "checkout changed during archive writing"):
                r.prepare(self.root, self.base / "bound", require_git=True)
        self.assertFalse((self.base / "bound").exists())

    def test_exact_deterministic_archives(self):
        self.fake_checkout()
        # Real archive functions; only the external Node subprocess checks are
        # mocked because this fixture is deliberately not real JS code.
        with patch.object(r.subprocess, "run") as run:
            a = r.prepare(self.root, self.base / "a")
            b = r.prepare(self.root, self.base / "b")
        self.assertEqual(a, b)
        self.assertEqual(run.call_count, 4)
        for name in (self.base / "a").iterdir():
            self.assertEqual(name.read_bytes(), (self.base / "b" / name.name).read_bytes())
        self.assertEqual(a["status"], "NO_GO_REHEARSAL_ONLY")
        for target in ("firefox", "chrome"):
            self.assertEqual(set(a["archives"][target]["entries"]), set(r.RUNTIME))
        source = set(a["archives"]["source"]["entries"])
        self.assertEqual(source, set(r.SOURCE) | {"README.md"})
        self.assertFalse(source & r.GENERATED)
        self.assertNotIn(".env", source)
        self.assertFalse(any(name.startswith(("research/", "temp/")) for name in source))

    def test_independent_rebuild_and_tamper(self):
        self.fake_checkout()
        with patch.object(r.subprocess, "run"):
            r.prepare(self.root, self.base / "archives")
        rebuilt = self.base / "rebuilt"
        shutil.copytree(self.root, rebuilt)
        shutil.copyfile(rebuilt / "docs/AMO_SOURCE_BUILD.md", rebuilt / "README.md")
        verify(self.base / "archives", rebuilt)
        (rebuilt / "dist/firefox/content.js").write_bytes(b"tampered")
        with self.assertRaisesRegex(ValueError, "inventory differs"):
            verify(self.base / "archives", rebuilt)

    def test_overwrite_refused(self):
        self.fake_checkout()
        existing = self.base / "existing"
        existing.mkdir()
        (existing / "keep").write_text("untouched")
        with self.assertRaisesRegex(ValueError, "new directory"):
            r.prepare(self.root, existing)
        self.assertEqual((existing / "keep").read_text(), "untouched")

    def test_output_inside_checkout_refused(self):
        self.fake_checkout()
        with self.assertRaisesRegex(ValueError, "outside"):
            r.prepare(self.root, self.root / "output")

    def test_extra_source_module_not_read(self):
        self.fake_checkout()
        self.put("src/content/secret.txt")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            r.snapshot(self.root)

    def test_extra_runtime_file_not_read(self):
        self.fake_checkout()
        self.put("dist/firefox/profile.json")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            r.snapshot(self.root)

    def test_extra_asset_not_read(self):
        self.fake_checkout()
        self.put("data/private.txt")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            r.snapshot(self.root)

    def test_missing_module_refused(self):
        self.fake_checkout()
        (self.root / r.MODULES[0]).unlink()
        with self.assertRaisesRegex(ValueError, "missing"):
            r.snapshot(self.root)

    def test_symlink_resource_refused(self):
        self.fake_checkout()
        dest = self.root / "data/bigrams.json"
        dest.unlink()
        dest.symlink_to(self.root / ".env")
        with self.assertRaisesRegex(ValueError, "non-regular"):
            r.snapshot(self.root)

    def test_symlinked_source_directory_refused(self):
        self.fake_checkout()
        orig = self.root / "src/content"
        moved = self.root / "elsewhere"
        orig.rename(moved)
        orig.symlink_to(moved, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, "regular directory"):
            r.snapshot(self.root)

    def test_unsafe_archive_paths_refused(self):
        for name in ("../escape", "/absolute", "C:/file", "dir\\file", "a//b", "a/../b"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                r.safe_parts(name)

    def test_tampered_archive_refused(self):
        file = self.base / "archive.zip"
        r.write_archive(file, {"manifest.json": b"synthetic"})
        with self.assertRaisesRegex(ValueError, "payload differs"):
            r.verify_archive(file, {"manifest.json": b"modified!"})

    def test_archive_symlink_refused(self):
        file = self.base / "link.zip"
        with zipfile.ZipFile(file, "w") as archive:
            i = zipfile.ZipInfo("manifest.json")
            i.create_system = 3
            i.external_attr = (stat.S_IFLNK | 0o777) << 16
            archive.writestr(i, b"elsewhere")
        with self.assertRaisesRegex(ValueError, "entry type"):
            r.verify_archive(file, {"manifest.json": b"elsewhere"})


if __name__ == "__main__":
    unittest.main(verbosity=2)
