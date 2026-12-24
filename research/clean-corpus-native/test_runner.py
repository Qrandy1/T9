"""Synthetic end-to-end and integrity regressions (no corpus access)."""
from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from make_fixtures import generate

HERE = Path(__file__).resolve().parent
RUNNER = HERE / "run_native.py"

def cli(*args, hashseed="1"):
    return subprocess.run([sys.executable, "-B", str(RUNNER), *map(str,args)],
                          capture_output=True, text=True,
                          env=dict(os.environ, PYTHONHASHSEED=hashseed, PYTHONUTF8="1",
                                   PYTHONDONTWRITEBYTECODE="1"), timeout=180)

class NativeEndToEnd(unittest.TestCase):
    def test_run_replay_tamper_and_occupied_output(self):
        with tempfile.TemporaryDirectory(prefix="t9-native-test-") as d:
            root = Path(d)
            manifest = generate(root/"input", records=120, words_per_record=32)
            one, two = root/"one", root/"two"
            a = cli("run", "--manifest", manifest, "--output", one)
            self.assertEqual(a.returncode, 0, a.stderr + a.stdout)
            report = json.loads((one/"pipeline_receipt.json").read_bytes())
            self.assertEqual(report["mode"], "synthetic")
            self.assertFalse(report["production_compatible"])
            self.assertFalse(report["real_input_allowed"])
            self.assertFalse(report["closed_release_test_accessed"])
            self.assertEqual(report["state"], "complete")
            b = cli("verify", "--manifest", manifest, "--run", one, "--replay-output", two, hashseed="842")
            self.assertEqual(b.returncode, 0, b.stderr + b.stdout)
            self.assertEqual((one/"pipeline_receipt.json").read_bytes(),(two/"pipeline_receipt.json").read_bytes())
            orig = (one/"pipeline_receipt.json").read_bytes()
            occupied = cli("run","--manifest",manifest,"--output",one)
            self.assertNotEqual(occupied.returncode,0)
            self.assertEqual((one/"pipeline_receipt.json").read_bytes(), orig)
            with (one/"g2/train.jsonl").open("ab") as f:
                f.write(b"tamper\n")
            wrong = cli("verify","--manifest",manifest,"--run",one,"--replay-output",root/"three")
            self.assertNotEqual(wrong.returncode,0)
            self.assertFalse((root/"three").exists())
    def test_real_and_partial_runs_are_not_reused(self):
        with tempfile.TemporaryDirectory(prefix="t9-native-test-") as d:
            root=Path(d)
            manifest=root/"manifest.json"
            manifest.write_text('{"mode":"real","approved":true}', encoding="utf-8")
            fail=cli("run","--manifest",manifest,"--output",root/"out")
            self.assertNotEqual(fail.returncode,0)
            self.assertFalse((root/"out").exists())
            good=generate(root/"input",records=120)
            partial=root/"partial"
            partial.mkdir()
            fail=cli("verify","--manifest",good,"--run",partial,"--replay-output",root/"replay")
            self.assertNotEqual(fail.returncode,0)
            self.assertFalse((root/"replay").exists())
    def test_g1_failure_no_pipeline_success_marker(self):
        with tempfile.TemporaryDirectory(prefix="t9-native-test-") as d:
            root=Path(d)
            manifest=generate(root/"input",records=120)
            local=root/"input/sources/synthetic-project-authored/local.jsonl"
            with local.open("ab") as f:
                f.write(b"corrupt\n")
            result=cli("run","--manifest",manifest,"--output",root/"run")
            self.assertNotEqual(result.returncode,0)
            self.assertFalse((root/"run/pipeline_receipt.json").exists())
            # Fresh path is permitted; failed target is never reused.
            valid=generate(root/"new-input",records=120)
            retry=cli("run","--manifest",valid,"--output",root/"new-run")
            self.assertEqual(retry.returncode,0,retry.stderr+retry.stdout)
if __name__ == "__main__":
    unittest.main()
