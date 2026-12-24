#!/usr/bin/env python3
"""Unit checks for the launcher's strict nested v2 parity validation."""
from __future__ import annotations

import copy
import importlib.util
from pathlib import Path
import unittest

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("g4_local_launcher", HERE / "g4_local_launcher.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

MODEL_SHA = "a" * 64
RECEIPT = {"model_output": {"sha256": MODEL_SHA}}
VALID = {
    "status": "t9nl-js-parity-ok",
    "model_sha256": MODEL_SHA,
    "quantized_python_vs_js": {
        "pass": True, "tolerance": 1e-4, "max_abs_diff": 2.1e-6,
    },
    "fp32_to_quantized_fidelity": {
        "pass": True, "tolerance": 0.25, "max_abs_diff": 0.0505,
        "fp32_reference_preserved": True,
    },
}


class ParityV2ValidationTests(unittest.TestCase):
    def assert_refused(self, result):
        with self.assertRaises(mod.LauncherError):
            mod.verify_parity_result(result, RECEIPT)

    def test_valid_nested_passes(self):
        result = mod.verify_parity_result(copy.deepcopy(VALID), RECEIPT)
        self.assertEqual(result["status"], "t9nl-js-parity-ok")

    def test_legacy_flat_result_refused(self):
        old = {
            "status": "t9nl-js-parity-ok",
            "model_sha256": MODEL_SHA,
            "max_abs_diff": 0.006,
            "tolerance": 0.25,
        }
        self.assert_refused(old)

    def test_top_level_max_abs_diff_refused_even_with_nested(self):
        bad = copy.deepcopy(VALID)
        bad["max_abs_diff"] = 0.001
        self.assert_refused(bad)

    def test_quantized_tolerance_change_refused(self):
        bad = copy.deepcopy(VALID)
        bad["quantized_python_vs_js"]["tolerance"] = 0.25
        self.assert_refused(bad)

    def test_quantized_diff_exceeds_1e4_refused(self):
        bad = copy.deepcopy(VALID)
        bad["quantized_python_vs_js"]["max_abs_diff"] = 0.00011
        self.assert_refused(bad)

    def test_quantized_fail_flag_refused(self):
        bad = copy.deepcopy(VALID)
        bad["quantized_python_vs_js"]["pass"] = False
        self.assert_refused(bad)

    def test_fidelity_tolerance_change_refused(self):
        bad = copy.deepcopy(VALID)
        bad["fp32_to_quantized_fidelity"]["tolerance"] = 0.5
        self.assert_refused(bad)

    def test_fidelity_diff_exceeds_025_refused(self):
        bad = copy.deepcopy(VALID)
        bad["fp32_to_quantized_fidelity"]["max_abs_diff"] = 0.2501
        self.assert_refused(bad)

    def test_fp32_reference_must_be_preserved(self):
        bad = copy.deepcopy(VALID)
        bad["fp32_to_quantized_fidelity"]["fp32_reference_preserved"] = False
        self.assert_refused(bad)

    def test_model_sha_mismatch_refused(self):
        bad = copy.deepcopy(VALID)
        bad["model_sha256"] = "b" * 64
        self.assert_refused(bad)


if __name__ == "__main__":
    unittest.main(verbosity=2)
