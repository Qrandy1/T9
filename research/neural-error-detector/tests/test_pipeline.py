"""Unit tests for the research pipeline (stdlib unittest, no pytest needed)."""

from __future__ import annotations

import copy
import json
import math
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.calibration import (
    binary_metrics,
    calibration_report,
    evaluate_logits,
    expected_calibration_error,
    fit_temperature,
    sigmoid,
    threshold_for_target_fpr,
)
from ned.common import PROTOCOL_VERSION, is_forbidden_path, read_json
from ned.export import (
    dequantize_per_row,
    export_charcnn_t9ed,
    export_hybrid_t9ed,
    quantize_per_row,
)
from ned.features import FEATURE_NAMES, FEATURE_NAMES_HASH, EngineFeatureExtractor, fit_standardizer
from ned.generator import ERROR_TYPES, generate_splits
from ned.lexicon import build_lexicon
from ned.models import ARCHITECTURES, HYBRID_ARCHS, build_model
from ned.features import (
    DICTIONARY_FEATURES,
    FEATURE_SELECTIONS,
    STRUCTURAL_FEATURES,
    feature_names_hash,
    resolve_feature_selection,
)
from ned.contextual import audit_contextual_records, generate_contextual_records
from ned.splits import (
    load_and_verify_dataset,
    read_jsonl,
    save_dataset,
    split_lexicon,
)
from ned.train import CHECKPOINT_VERSION, dataset_manifest_hash, validate_checkpoint
from ned.vocab import BOS_ID, EOS_ID, TOKENS, UNK_ID, VOCAB_HASH, VOCAB_SIZE, encode


class PipelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.lexicon = build_lexicon()
        cls.splits, cls.manifest = generate_splits(
            seed=4242, train_size=320, val_size=120, test_size=120
        )

    def test_lexicon_categories_and_uniqueness(self) -> None:
        cats = {e.category for e in self.lexicon}
        self.assertEqual(
            cats,
            {"common", "colloquial", "technical", "brands", "rare_valid", "mixed"},
        )
        tokens = [e.token for e in self.lexicon]
        self.assertEqual(len(tokens), len(set(tokens)), "exact duplicate tokens in lexicon")
        owner = {}
        for e in self.lexicon:
            cf = e.token.casefold()
            if cf in owner:
                self.assertEqual(owner[cf], e.family, f"casefold token shared across families: {e.token}")
            owner[cf] = e.family
            self.assertGreaterEqual(len(e.token), 2)
            self.assertLessEqual(len(e.token), 32)
            self.assertFalse(any(ch.isspace() for ch in e.token))
        self.assertGreaterEqual(len(self.lexicon), 10000)
        self.assertTrue(any(e.family.startswith("brands:invented:") for e in self.lexicon))
        self.assertTrue(any(e.subcategory == "invented_brand" for e in self.lexicon))
        self.assertTrue(any(e.subcategory == "unknown_word" for e in self.lexicon))

    def test_generated_splits_cover_required_error_types_and_categories(self) -> None:
        all_records = [r for split in ("train", "val", "test") for r in self.splits[split]]
        error_types = {r["error_type"] for r in all_records if r["label"] == 1}
        self.assertTrue(set(ERROR_TYPES).issubset(error_types), error_types)
        self.assertEqual({r["error_type"] for r in all_records if r["label"] == 0}, {"clean"})
        cats = {r["category"] for r in all_records}
        self.assertEqual(cats, {"common", "colloquial", "technical", "brands", "rare_valid", "mixed"})
        self.assertIn("fast_typing", ERROR_TYPES)
        self.assertIn("multi_error", ERROR_TYPES)
        self.assertIn("mixed", {r["language"] for r in all_records})
        self.assertIn("ru", {r["language"] for r in all_records})
        self.assertIn("en", {r["language"] for r in all_records})
        for r in all_records:
            self.assertIn(r["label"], (0, 1))
            self.assertTrue(r["id"].startswith(("train-", "val-", "test-")))
            if r["label"] == 1:
                self.assertNotEqual(r["token"].casefold(), r["base"].casefold())
                self.assertEqual(r["family"], r["family"])

    def test_generator_balances_categories_and_scenarios(self) -> None:
        for split in ("train", "val", "test"):
            pos = [r for r in self.splits[split] if r["label"] == 1]
            neg = [r for r in self.splits[split] if r["label"] == 0]
            pos_cats: dict[str, int] = {}
            neg_cats: dict[str, int] = {}
            for r in pos:
                pos_cats[r["category"]] = pos_cats.get(r["category"], 0) + 1
            for r in neg:
                neg_cats[r["category"]] = neg_cats.get(r["category"], 0) + 1
            for cat in set(pos_cats) | set(neg_cats):
                self.assertLessEqual(abs(pos_cats.get(cat, 0) - neg_cats.get(cat, 0)), 2, (split, cat))
            for r in pos:
                self.assertIn("error_count", r)
                if r["error_type"] in ("multi_error", "fast_typing"):
                    self.assertGreaterEqual(r["error_count"], 2, r)
                else:
                    self.assertEqual(r["error_count"], 1, r)
                self.assertEqual(len(r["error_ops"]), r["error_count"])
        all_pos = [r for split in ("train", "val", "test") for r in self.splits[split] if r["label"] == 1]
        self.assertEqual({r["error_type"] for r in all_pos}, set(ERROR_TYPES))
        self.assertTrue(any(r["category"] == "rare_valid" and r["subcategory"] == "unknown_word" for r in all_pos))

    def test_splits_are_family_disjoint_and_audited(self) -> None:
        audit = self.manifest["audit"]
        self.assertTrue(audit["leakage_free"])
        for pair in audit["pairs"].values():
            self.assertEqual(pair["exact_token_overlap"], 0)
            self.assertEqual(pair["casefold_token_overlap"], 0)
            self.assertEqual(pair["family_overlap"], 0)
            self.assertEqual(pair["base_word_overlap"], 0)
        for key in ("train", "val", "test"):
            self.assertGreater(len(self.splits[key]), 0)
        self.assertFalse(self.manifest["forbidden_sources_used"])
        self.assertIn("scripts/holdout", self.manifest["excluded_reference_sets"])
        self.assertIn("scripts/release_test", self.manifest["excluded_reference_sets"])

    def test_split_assignment_is_deterministic_and_seeded(self) -> None:
        a = split_lexicon(self.lexicon, seed=4242)
        b = split_lexicon(self.lexicon, seed=4242)
        c = split_lexicon(self.lexicon, seed=9999)
        fa = {k: {e.family for e in v} for k, v in a.items()}
        fb = {k: {e.family for e in v} for k, v in b.items()}
        fc = {k: {e.family for e in v} for k, v in c.items()}
        self.assertEqual(fa, fb)
        self.assertNotEqual(fa["test"], fc["test"])

    def test_generator_is_deterministic(self) -> None:
        again, manifest2 = generate_splits(seed=4242, train_size=320, val_size=120, test_size=120)
        self.assertEqual(self.splits, again)
        self.assertEqual(self.manifest["audit"], manifest2["audit"])
        self.assertEqual(self.manifest["lexicon_hash"], manifest2["lexicon_hash"])

    def test_forbidden_reference_paths_are_refused(self) -> None:
        self.assertTrue(is_forbidden_path(ROOT.parents[1] / "scripts" / "holdout" / "predict.json"))
        self.assertTrue(is_forbidden_path(ROOT.parents[1] / "scripts" / "release_test" / "ksr.json"))
        with self.assertRaises(PermissionError):
            read_jsonl(ROOT.parents[1] / "scripts" / "holdout" / "predict.json")
        with self.assertRaises(PermissionError):
            load_and_verify_dataset(ROOT.parents[1] / "scripts" / "release_test")

    def test_dataset_save_load_and_tamper_detection(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            base_manifest = {
                "generator_version": self.manifest["generator_version"],
                "lexicon_version": self.manifest["lexicon_version"],
                "lexicon_hash": self.manifest["lexicon_hash"],
                "seed": self.manifest["seed"],
            }
            saved = save_dataset(td, self.splits, base_manifest)
            loaded, manifest = load_and_verify_dataset(td)
            self.assertEqual({k: len(v) for k, v in loaded.items()}, {k: len(v) for k, v in self.splits.items()})
            self.assertTrue(manifest["audit"]["leakage_free"])
            self.assertEqual(saved["files"]["test"]["sha256"], manifest["files"]["test"]["sha256"])
            # tamper one split file
            p = Path(td) / "test.jsonl"
            with open(p, "a", encoding="utf-8") as f:
                f.write(json.dumps({"token": "tampered", "label": 1}, ensure_ascii=False) + "\n")
            with self.assertRaises(RuntimeError):
                load_and_verify_dataset(td)

    def test_calibration_and_metrics(self) -> None:
        labels = np.array([1, 1, 1, 1, 0, 0, 0, 0], dtype=np.int64)
        probs = np.array([0.9, 0.8, 0.6, 0.4, 0.3, 0.2, 0.1, 0.05])
        m = binary_metrics(labels, probs, 0.5)
        self.assertEqual((m["tp"], m["fp"], m["tn"], m["fn"]), (3, 0, 4, 1))
        self.assertAlmostEqual(m["precision"], 1.0)
        self.assertAlmostEqual(m["recall"], 0.75)
        self.assertAlmostEqual(m["f1"], 2 * 1.0 * 0.75 / 1.75)
        self.assertAlmostEqual(m["fpr"], 0.0)
        t = threshold_for_target_fpr(labels, probs, 0.0)
        m2 = binary_metrics(labels, probs, t)
        self.assertLessEqual(m2["fpr"], 0.0 + 1e-12)
        # On this separable example the FPR=0 threshold still catches all positives.
        self.assertEqual(m2["tp"], 4)
        # Force overlap: the best safe threshold must drop positives rather than add FP.
        probs_ov = np.array([0.9, 0.5, 0.45, 0.4, 0.42, 0.2, 0.1, 0.05])
        t2 = threshold_for_target_fpr(labels, probs_ov, 0.0)
        m3 = binary_metrics(labels, probs_ov, t2)
        self.assertEqual(m3["fpr"], 0.0)
        self.assertEqual(m3["tp"], 3)
        t3 = threshold_for_target_fpr(labels, probs_ov, 0.25)
        m4 = binary_metrics(labels, probs_ov, t3)
        self.assertLessEqual(m4["fpr"], 0.25 + 1e-12)
        self.assertEqual(m4["tp"], 4)
        # calibration runs and returns finite values
        logits = np.array([2.0, 1.0, -0.5, -2.0] * 25)
        y = np.array([1, 1, 0, 0] * 25)
        temp = fit_temperature(logits, y)
        self.assertTrue(0.05 <= temp <= 20.0 and math.isfinite(temp))
        ev = evaluate_logits(logits, y, temperature=temp, threshold=0.5)
        self.assertTrue(0.0 <= ev["ece"] <= 1.0)
        self.assertTrue(math.isfinite(ev["nll"]))
        self.assertEqual(len(ev["reliability_bins"]), 15)
        self.assertTrue(0.0 <= expected_calibration_error(y, sigmoid(logits)) <= 1.0)
        # 0.005 must not collide with 0.01 through fixed 2-decimal key rounding.
        rng = np.random.default_rng(3)
        v_logits = rng.normal(size=200)
        v_labels = (rng.uniform(size=200) < 0.5).astype(np.int64)
        t_logits = rng.normal(size=200)
        t_labels = (rng.uniform(size=200) < 0.5).astype(np.int64)
        rep = calibration_report(
            v_logits, v_labels, t_logits, t_labels,
            target_fprs=(0.005, 0.01, 0.02, 0.05), primary_target_fpr=0.02,
        )
        self.assertEqual(
            set(rep["thresholds_by_target_fpr"].keys()), {"0.005", "0.01", "0.02", "0.05"}
        )
        self.assertEqual(set(rep["test_threshold_sweep"].keys()), {"0.005", "0.01", "0.02", "0.05"})

    def test_vocab_and_encoding(self) -> None:
        self.assertEqual(len(set(TOKENS)), len(TOKENS))
        self.assertEqual(VOCAB_SIZE, len(TOKENS))
        self.assertEqual(len(VOCAB_HASH), 64)
        ids = encode("abc", max_len=8)
        self.assertEqual(ids[0], BOS_ID)
        self.assertEqual(ids[-1], EOS_ID)
        long_ids = encode("a" * 100, max_len=8)
        self.assertEqual(len(long_ids), 8)
        self.assertEqual(long_ids[0], BOS_ID)
        self.assertEqual(long_ids[-1], EOS_ID)
        unk = encode("🙂", max_len=8)
        self.assertEqual(unk[1], UNK_ID)

    def test_all_models_forward_and_metadata(self) -> None:
        torch.manual_seed(1)
        ids = torch.tensor([[2, 5, 6, 7, 3], [2, 9, 3, 0, 0]], dtype=torch.long)
        x_feat = torch.randn(2, len(FEATURE_NAMES))
        cfg = read_json(ROOT / "configs" / "smoke_cpu.json")
        for arch in ARCHITECTURES:
            m = build_model(arch, cfg["models"][arch], feature_dim=len(FEATURE_NAMES))
            m.eval()
            if arch in HYBRID_ARCHS:
                out = m(ids, x_feat)
            elif arch.startswith("feature"):
                out = m(x_feat)
            else:
                out = m(ids)
            self.assertEqual(tuple(out.shape), (2,), arch)
            self.assertTrue(torch.isfinite(out).all(), arch)
            self.assertGreater(sum(p.numel() for p in m.parameters()), 0)

    def test_quantization_and_js_parity(self) -> None:
        rng = np.random.default_rng(0)
        arr = rng.normal(size=(7, 13)).astype(np.float32)
        q, scales = quantize_per_row(arr)
        rec = dequantize_per_row(q, scales)
        self.assertLess(float(np.max(np.abs(rec - arr))), 0.05)
        torch.manual_seed(7)
        model = build_model(
            "char_cnn",
            {"emb_dim": 8, "channels": [8, 12], "kernels": [3, 5], "hidden_dim": 8, "dropout": 0.0},
        )
        model.eval()
        with tempfile.TemporaryDirectory() as td:
            out = Path(td) / "tiny.t9ed"
            rep = export_charcnn_t9ed(
                model,
                out,
                calibration={"temperature": 0.8, "threshold": 0.6, "target_fpr": 0.02},
                probe_tokens=["привет", "првиет", "hello", "hlelo", "API-ключ", "ghbdtn", "Zylora"],
            )
            self.assertTrue(out.exists())
            self.assertGreater(out.stat().st_size, 100)
            self.assertLess(rep["max_abs_logit_diff_fp32_vs_int8"], 0.2)
            if shutil.which("node"):
                res = subprocess.run(
                    [
                        "node",
                        str(ROOT / "js" / "test_parity.js"),
                        "--model",
                        str(out),
                        "--probe",
                        str(out) + ".probe.json",
                        "--iters",
                        "10",
                    ],
                    capture_output=True,
                    text=True,
                    timeout=60,
                )
                self.assertEqual(res.returncode, 0, res.stdout + "\n" + res.stderr)
                data = json.loads(res.stdout)
                self.assertEqual(data["mismatches_over_1e-3"], 0)
                self.assertLess(data["max_abs_logit_diff_js_vs_python"], 1e-3)

    def test_feature_extractor(self) -> None:
        if not (ROOT.parents[1] / "data" / "ru_dict.txt.gz").exists():
            self.skipTest("engine dictionaries not present")
        ex = EngineFeatureExtractor(top_edit_words=3000)
        f_hello = dict(zip(FEATURE_NAMES, ex.extract("hello")))
        f_typo = dict(zip(FEATURE_NAMES, ex.extract("hlelo")))
        f_layout = dict(zip(FEATURE_NAMES, ex.extract("руддщ")))
        self.assertEqual(f_hello["known_whole"], 1.0)
        self.assertTrue(f_hello["in_en_dict"] == 1.0)
        self.assertEqual(f_typo["known_whole"], 0.0)
        self.assertGreaterEqual(f_typo["transposition_fix_valid"] + f_typo["edit1_possible"], 1.0)
        self.assertEqual(f_layout["layout_fix_valid"], 1.0)
        self.assertGreater(f_layout["layout_fix_best_freq_log"], 0.0)
        for k, v in f_hello.items():
            self.assertTrue(math.isfinite(v), k)
        self.assertEqual(len(FEATURE_NAMES), 36)

    def test_hybrid_export_and_js_feature_parity(self) -> None:
        if not (ROOT.parents[1] / "data" / "ru_dict.txt.gz").exists():
            self.skipTest("engine dictionaries not present")
        torch.manual_seed(11)
        model = build_model(
            "hybrid_cnn_mlp",
            {
                "emb_dim": 8,
                "channels": [8, 12],
                "kernels": [3, 5],
                "char_dim": 12,
                "feat_dim": 12,
                "dropout": 0.0,
            },
            feature_dim=len(FEATURE_NAMES),
        )
        model.eval()
        extractor = EngineFeatureExtractor()
        probe = ["привет", "првиет", "hello", "hlelo", "API-ключ", "ghbdtn", "Zylora", "Aervelka"]
        raw_probe = [extractor.extract(t) for t in probe]
        means, stds = fit_standardizer(raw_probe)
        with tempfile.TemporaryDirectory() as td:
            out = Path(td) / "hybrid.t9ed"
            rep = export_hybrid_t9ed(
                model,
                out,
                standardizer={"means": means, "stds": stds},
                calibration={"temperature": 0.9, "threshold": 0.6, "target_fpr": 0.01},
                probe_tokens=probe,
                probe_raw_features=raw_probe,
            )
            self.assertTrue(out.exists())
            self.assertGreater(out.stat().st_size, 1000)
            self.assertLess(rep["max_abs_logit_diff_fp32_vs_int8"], 0.25)
            header_ver = int.from_bytes(out.read_bytes()[4:6], "little")
            self.assertEqual(header_ver, 2)
            if shutil.which("node"):
                res = subprocess.run(
                    [
                        "node",
                        str(ROOT / "js" / "test_parity.js"),
                        "--model",
                        str(out),
                        "--probe",
                        str(out) + ".probe.json",
                        "--iters",
                        "5",
                    ],
                    capture_output=True,
                    text=True,
                    timeout=120,
                )
                self.assertEqual(res.returncode, 0, res.stdout + "\n" + res.stderr)
                data = json.loads(res.stdout)
                self.assertEqual(data["arch"], "hybrid_cnn_mlp")
                self.assertEqual(data["mismatches_over_1e-3"], 0)
                self.assertEqual(data["feature_mismatches_over_1e-4"], 0)
                self.assertLess(data["max_abs_feature_diff_js_vs_python"], 1e-4)
                self.assertLess(data["max_abs_logit_diff_js_vs_python"], 1e-3)

    def test_contextual_real_word_typos_are_isolated(self) -> None:
        ctx = generate_contextual_records(seed=1337)
        self.assertGreaterEqual(len(ctx), 60)
        audit = audit_contextual_records(ctx)
        self.assertEqual(audit["records"], len(ctx))
        self.assertEqual(audit["unique_contexts"], len(ctx))
        self.assertGreater(audit["ambiguous_tokens_by_design"], 0)
        self.assertIn("contextual_typos", self.manifest)
        self.assertGreater(self.manifest["contextual_typos"]["records"], 0)
        # Contextual records live only in the separate slice: main token-only splits
        # contain no context field and no conflicting labels.
        for split in ("train", "val", "test"):
            for r in self.splits[split]:
                self.assertNotIn("context", r)
            labels_by_token: dict[str, set[int]] = {}
            for r in self.splits[split]:
                labels_by_token.setdefault(r["token"].casefold(), set()).add(int(r["label"]))
            self.assertFalse(any(len(v) > 1 for v in labels_by_token.values()))

    def test_feature_selections_and_checkpoint_hashes(self) -> None:
        all_names = resolve_feature_selection("all")
        self.assertEqual(len(all_names), 36)
        self.assertEqual(len(resolve_feature_selection("no_known_whole")), 35)
        self.assertEqual(resolve_feature_selection("no_dictionary"), STRUCTURAL_FEATURES)
        self.assertEqual(resolve_feature_selection("dictionary_only"), DICTIONARY_FEATURES)
        self.assertEqual(len(STRUCTURAL_FEATURES), 16)
        self.assertEqual(len(DICTIONARY_FEATURES), 20)
        self.assertNotIn("known_whole", resolve_feature_selection("no_known_whole"))
        self.assertIn("known_whole", resolve_feature_selection("dictionary_only"))
        self.assertNotEqual(
            feature_names_hash(resolve_feature_selection("no_known_whole")),
            feature_names_hash(all_names),
        )
        manifest_hash = dataset_manifest_hash(self.manifest)
        ckpt = {
            "checkpoint_version": CHECKPOINT_VERSION,
            "protocol_version": PROTOCOL_VERSION,
            "arch": "hybrid_cnn_mlp",
            "model_cfg": {"char_dim": 12, "feature_selection": "no_known_whole"},
            "feature_names": resolve_feature_selection("no_known_whole"),
            "feature_order_sha256": feature_names_hash(resolve_feature_selection("no_known_whole")),
            "feature_standardizer": {
                "feature_names": resolve_feature_selection("no_known_whole"),
                "means": [0.0] * 35,
                "stds": [1.0] * 35,
            },
            "dataset_manifest_hash": manifest_hash,
            "vocab_order_sha256": VOCAB_HASH,
        }
        validate_checkpoint(
            ckpt,
            arch="hybrid_cnn_mlp",
            model_cfg={"char_dim": 12, "feature_selection": "no_known_whole"},
            manifest_hash=manifest_hash,
        )
        bad = copy.deepcopy(ckpt)
        bad["feature_order_sha256"] = feature_names_hash(all_names)
        with self.assertRaises(RuntimeError):
            validate_checkpoint(
                bad,
                arch="hybrid_cnn_mlp",
                model_cfg={"char_dim": 12, "feature_selection": "no_known_whole"},
                manifest_hash=manifest_hash,
            )

    def test_notebook_utf8_integrity_and_corruption_detection(self) -> None:
        from scripts.check_notebook_encoding import check_notebook

        nb_path = ROOT / "colab" / "colab_train_neural_error_detector.ipynb"
        report = check_notebook(nb_path)
        self.assertTrue(report["ok"], report["errors"])
        self.assertGreaterEqual(report["russian_cells"], 10)
        with tempfile.TemporaryDirectory() as td:
            broken = Path(td) / "broken.ipynb"
            nb = json.loads(nb_path.read_text(encoding="utf-8"))
            nb["cells"][0]["source"] = ["# Neural Error Detector\n", "???? ???????? ??????????\n"]
            broken.write_text(json.dumps(nb, ensure_ascii=False), encoding="utf-8")
            bad_report = check_notebook(broken)
            self.assertFalse(bad_report["ok"])
            self.assertTrue(any("?" in e for e in bad_report["errors"]))

    def test_checkpoint_validation_rejects_mismatch(self) -> None:
        manifest_hash = dataset_manifest_hash(self.manifest)
        ckpt = {
            "checkpoint_version": CHECKPOINT_VERSION,
            "protocol_version": PROTOCOL_VERSION,
            "arch": "char_cnn",
            "model_cfg": {"emb_dim": 8},
            "dataset_manifest_hash": manifest_hash,
            "vocab_order_sha256": VOCAB_HASH,
        }
        validate_checkpoint(ckpt, arch="char_cnn", model_cfg={"emb_dim": 8}, manifest_hash=manifest_hash)
        for field, value in (
            ("arch", "char_bigru"),
            ("model_cfg", {"emb_dim": 16}),
            ("dataset_manifest_hash", "deadbeef"),
            ("vocab_order_sha256", "deadbeef"),
            ("protocol_version", 999),
            ("checkpoint_version", 999),
        ):
            bad = copy.deepcopy(ckpt)
            bad[field] = value
            with self.assertRaises(RuntimeError, msg=field):
                validate_checkpoint(bad, arch="char_cnn", model_cfg={"emb_dim": 8}, manifest_hash=manifest_hash)
        with self.assertRaises(RuntimeError):
            validate_checkpoint(ckpt, arch="char_cnn", model_cfg={"emb_dim": 8}, manifest_hash="other")
        # Hybrid checkpoint validates the feature order hash and standardizer.
        hybrid = copy.deepcopy(ckpt)
        hybrid.update(
            {
                "arch": "hybrid_cnn_mlp",
                "model_cfg": {"char_dim": 12},
                "feature_order_sha256": FEATURE_NAMES_HASH,
                "feature_standardizer": {
                    "feature_names": list(FEATURE_NAMES),
                    "means": [0.0] * len(FEATURE_NAMES),
                    "stds": [1.0] * len(FEATURE_NAMES),
                },
            }
        )
        validate_checkpoint(hybrid, arch="hybrid_cnn_mlp", model_cfg={"char_dim": 12}, manifest_hash=manifest_hash)
        for field, value in (
            ("feature_order_sha256", "deadbeef"),
            ("feature_standardizer", None),
        ):
            bad = copy.deepcopy(hybrid)
            bad[field] = value
            with self.assertRaises(RuntimeError, msg=field):
                validate_checkpoint(
                    bad, arch="hybrid_cnn_mlp", model_cfg={"char_dim": 12}, manifest_hash=manifest_hash
                )


if __name__ == "__main__":
    unittest.main(verbosity=2)
