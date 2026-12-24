"""Minimal G4 bridge tests: invented synthetic G2 only, no real corpus/network."""
from __future__ import annotations

import copy
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
NATIVE = REPO / "research" / "clean-corpus-native"
if str(NATIVE) not in sys.path:
    sys.path.insert(0, str(NATIVE))

import g2_to_v2_adapter as adapter
import train_clean_v2 as trainer
from g4_config import (G4Error, SPECIAL_COUNT, TARGET_RU_VOCAB, TARGET_EN_VOCAB, canonical_bytes)
import intake as native_intake
import large_fixture
import large_pilot

import torch

RU_RE = __import__("re").compile(adapter.RU_WORD)
EN_RE = __import__("re").compile(adapter.EN_WORD)
SMOKE_CONFIG = HERE / "configs" / "smoke.json"
PILOT_CONFIG = HERE / "configs" / "pilot_5m.json"
SCALE_CONFIG = HERE / "configs" / "scale.json"


def _count_scripts(rows):
    ru = en = 0
    for row in rows:
        for tok in row["tokens"]:
            if RU_RE.fullmatch(tok):
                ru += 1
            elif EN_RE.fullmatch(tok):
                en += 1
            else:
                raise AssertionError("non-RU/EN token in fixture")
    return {"ru": ru, "en": en, "total": ru + en}


def _read_rows(path):
    out = []
    for raw in path.read_bytes().splitlines():
        out.append(adapter.strict_json(raw, "fixture row"))
    return out


class G4BridgeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="t9-g4-unit-")
        cls.root = Path(cls.tmp.name)
        fixture_root = cls.root / "fixture"
        manifest = large_fixture.generate(fixture_root)
        large_run = cls.root / "large_run"
        large_pilot.run(manifest, fixture_root / "prior", large_run,
                         mode=large_pilot.SYN)
        cls.g2 = large_run / "g2"
        cls.bridge = cls.root / "bridge"
        cls.bridge_receipt = adapter.adapt(cls.g2, cls.bridge, SMOKE_CONFIG,
                                            verbose=False)
        cls.reference = adapter._load_train_module()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def _fresh_dir(self, name):
        p = self.root / name
        if p.exists():
            shutil.rmtree(p)
        return p

    def test_configs_are_t9nl_v1_and_pilot_is_5m(self):
        pilot, _ = adapter.load_config(PILOT_CONFIG)
        scale, _ = adapter.load_config(SCALE_CONFIG)
        smoke, _ = adapter.load_config(SMOKE_CONFIG)
        self.assertEqual(pilot["adapter"]["train_token_target_per_language"],
                         {"ru": 5_000_000, "en": 5_000_000})
        self.assertEqual(pilot["adapter"]["train_token_hard_cap_per_language"],
                         {"ru": 5_000_000, "en": 5_000_000})
        self.assertEqual(scale["adapter"]["train_token_hard_cap_per_language"], None)
        for cfg in (pilot, scale, smoke):
            arch = cfg["architecture"]
            self.assertEqual(
                (arch["dim"], arch["num_layers"], arch["num_heads"],
                 arch["ffn_dim"], arch["topic_hidden_dim"], arch["seq_len"]),
                (128, 4, 4, 512, 128, 32),
            )
            self.assertEqual(cfg["adapter"]["vocab_caps"],
                             {"ru": 512, "en": 512}
                             if cfg["profile"] == "smoke"
                             else {"ru": TARGET_RU_VOCAB, "en": TARGET_EN_VOCAB})
        self.assertEqual(pilot["adapter"]["vocab_caps"],
                         {"ru": TARGET_RU_VOCAB, "en": TARGET_EN_VOCAB})

    def test_adapter_is_reproducible_and_validation_never_builds_vocab(self):
        out2 = self._fresh_dir("bridge_repro")
        adapter.adapt(self.g2, out2, SMOKE_CONFIG, verbose=False)
        for name in ("bridge_receipt.json", "vocab.json", "train.npz", "validation.npz"):
            self.assertEqual((self.bridge / name).read_bytes(), (out2 / name).read_bytes(), name)
        vocab = json.loads((self.bridge / "vocab.json").read_text(encoding="utf-8"))
        self.assertEqual(vocab["special_count"], SPECIAL_COUNT)
        self.assertEqual(vocab["vocab_size"], len(vocab["words"]))
        self.assertEqual(len(set(vocab["words"])), vocab["vocab_size"])
        self.assertTrue(vocab["train_only"])
        train_rows = _read_rows(self.g2 / "train.jsonl")
        val_rows = _read_rows(self.g2 / "validation.jsonl")
        train_tokens = {t for r in train_rows for t in r["tokens"]}
        val_only = {t for r in val_rows for t in r["tokens"]} - train_tokens
        self.assertTrue(val_only, "fixture must contain validation-only tokens")
        vocab_words = set(vocab["words"])
        for tok in list(val_only)[:50]:
            self.assertNotIn(tok, vocab_words)
        for split, rows in (("train", train_rows), ("validation", val_rows)):
            self.assertEqual(self.bridge_receipt[split]["lexical_tokens"], _count_scripts(rows))
            self.assertEqual(self.bridge_receipt[split]["records"], len(rows))
        self.assertFalse(self.bridge_receipt["vocab"]["validation_used_for_vocab_or_freq"])
        self.assertFalse(self.bridge_receipt["gates"]["network_used"])
        self.assertFalse(self.bridge_receipt["gates"]["old_cache_used"])
        self.assertEqual(self.bridge_receipt["dev_decontamination"]["train_5gram_hits"], 0)
        self.assertEqual(self.bridge_receipt["dev_decontamination"]["validation_5gram_hits"], 0)

    def test_adapter_rejects_tamper_inventory_mode_and_legacy_path(self):
        # Tampered train bytes.
        bad = self._fresh_dir("tamper_train")
        shutil.copytree(self.g2, bad)
        with (bad / "train.jsonl").open("ab") as f:
            f.write(b"\n")
        with self.assertRaises(G4Error):
            adapter.adapt(bad, self._fresh_dir("out_tamper_train"), SMOKE_CONFIG, verbose=False)
        self.assertFalse((self.root / "out_tamper_train").exists())

        # Tampered validation bytes.
        bad = self._fresh_dir("tamper_val")
        shutil.copytree(self.g2, bad)
        data = (bad / "validation.jsonl").read_bytes()
        (bad / "validation.jsonl").write_bytes(data[:-2] + b" \n")
        with self.assertRaises(G4Error):
            adapter.adapt(bad, self._fresh_dir("out_tamper_val"), SMOKE_CONFIG, verbose=False)

        # Extra file (e.g. legacy vocab/cache) in G2 directory.
        bad = self._fresh_dir("extra_file")
        shutil.copytree(self.g2, bad)
        (bad / "vocab.json").write_text('{"legacy":true}\n', encoding="utf-8")
        with self.assertRaises(G4Error):
            adapter.adapt(bad, self._fresh_dir("out_extra_file"), SMOKE_CONFIG, verbose=False)

        # Mode/policy change in canonical receipt.
        bad = self._fresh_dir("bad_mode")
        shutil.copytree(self.g2, bad)
        rec = json.loads((bad / "process_receipt.json").read_text(encoding="utf-8"))
        rec["mode"] = "synthetic"
        (bad / "process_receipt.json").write_bytes(canonical_bytes(rec))
        with self.assertRaises(G4Error):
            adapter.adapt(bad, self._fresh_dir("out_bad_mode"), SMOKE_CONFIG, verbose=False)

        # Legacy cache-like path component is refused before reading.
        legacy = self.root / "neural_cache" / "g2"
        legacy.parent.mkdir(parents=True, exist_ok=True)
        with self.assertRaises(G4Error):
            adapter.adapt(legacy, self._fresh_dir("out_legacy"), SMOKE_CONFIG, verbose=False)

    def _mutated_with_dev_5gram(self, split, gram):
        dst = self._fresh_dir(f"dev_leak_{split}")
        shutil.copytree(self.g2, dst)
        rows = _read_rows(dst / (split + ".jsonl"))
        first = rows[0]
        old = first["tokens"]
        clean_gram = [w.replace("ё", "е") for w in gram]
        new_tokens = clean_gram + old[5:] if len(old) > 5 else list(clean_gram)
        first["tokens"] = new_tokens
        first["token_runs"] = [new_tokens]
        body = b"".join(canonical_bytes(r) for r in rows)
        (dst / (split + ".jsonl")).write_bytes(body)
        rec = json.loads((dst / "process_receipt.json").read_text(encoding="utf-8"))
        rec["counts"][split]["lexical_tokens"] = _count_scripts(rows)
        for src in rec["sources"]:
            key = (src["source_id"], src["revision"])
            srows = [r for r in rows if (r["source_id"], r["revision"]) == key]
            src[split]["records"] = len(srows)
            src[split]["lexical_tokens"] = _count_scripts(srows)
        rec[f"{split}_sha256"] = hashlib.sha256(body).hexdigest()
        rec[f"{split}_bytes"] = len(body)
        (dst / "process_receipt.json").write_bytes(canonical_bytes(rec))
        return dst

    def test_adapter_rejects_dev_5gram_leakage_in_both_splits(self):
        forbidden, _ = self.reference.load_benchmark_decontam_sets(str(REPO))
        gram = sorted(forbidden)[0]
        self.assertEqual(len(gram), 5)
        for split in ("train", "validation"):
            bad = self._mutated_with_dev_5gram(split, gram)
            with self.subTest(split=split):
                with self.assertRaisesRegex(G4Error, "5-gram leakage"):
                    adapter.adapt(bad, self._fresh_dir("out_dev_" + split), SMOKE_CONFIG,
                                   verbose=False)

    def test_adapter_hard_cap_refuses_instead_of_truncating(self):
        cfg = json.loads(SMOKE_CONFIG.read_text(encoding="utf-8"))
        cfg["adapter"]["train_token_hard_cap_per_language"] = {"ru": 100, "en": 1000}
        cfg["adapter"]["train_token_target_per_language"] = None
        path = self.root / "cap_config.json"
        path.write_bytes(canonical_bytes(cfg))
        with self.assertRaisesRegex(G4Error, "hard cap"):
            adapter.adapt(self.g2, self._fresh_dir("out_cap"), path, verbose=False)

    def test_trainer_rejects_old_checkpoint_and_foreign_identity(self):
        # An old-style checkpoint from the legacy trainer must never be resumed.
        out = self._fresh_dir("resume_old")
        (out / "checkpoints").mkdir(parents=True)
        torch.save({
            "protocol_version": 2,
            "inputs_manifest_hash": "old-manifest",
            "vocab_order_sha256": "old-vocab",
            "arch": {"vocab_size": 1029, "dim": 128, "ffn_dim": 512,
                      "num_layers": 4, "num_heads": 4, "topic_hidden_dim": 128},
            "state_dict": {},
            "optimizer": {},
            "scaler": {},
            "epoch": 1,
            "step_in_epoch": 0,
            "global_step": 0,
        }, out / "checkpoints" / trainer.LAST_CKPT)
        with self.assertRaisesRegex(G4Error, "refusing --resume"):
            trainer.train(self.bridge, out, SMOKE_CONFIG, resume=True,
                           device_name="cpu", verbose=False)

        # A new-family checkpoint with a different identity must also be refused.
        br = trainer.load_bridge(self.bridge, SMOKE_CONFIG)
        identity = trainer.expected_identity(br)
        payload = {
            "checkpoint_family": "t9-clean-v2-g4",
            "checkpoint_schema_version": 1,
            "bridge_version": "g4-clean-v2-bridge-v1",
            "identity_sha256": "0" * 64,
            "state_dict": {}, "optimizer": {}, "epoch": 1,
            "step_in_epoch": 0, "global_step": 0,
        }
        with self.assertRaisesRegex(G4Error, "identity mismatch"):
            trainer.validate_checkpoint_payload(payload, br, identity)

    def test_trainer_smoke_export_parse_and_resume(self):
        out = self._fresh_dir("train_smoke_unit")
        receipt = trainer.train(self.bridge, out, SMOKE_CONFIG, device_name="cpu",
                                 verbose=False)
        self.assertEqual(receipt["status"], "training-export-complete")
        self.assertFalse(receipt["gates"]["quality_claim"])
        self.assertFalse(receipt["gates"]["validation_used_for_vocab_or_freq"])
        self.assertFalse(receipt["gates"]["old_cache_used"])
        self.assertTrue((out / "neural_lm.bin.gz").is_file())
        self.assertTrue((out / "parity_probe.json").is_file())
        self.assertIsNotNone(receipt["training_metrics"]["first_step_seconds"])
        self.assertEqual(receipt["model_output"]["parity_probes"], 2)

        # Resume with the same corpus/config must accept the checkpoint.
        receipt2 = trainer.train(self.bridge, out, SMOKE_CONFIG, resume=True,
                                  device_name="cpu", verbose=False)
        self.assertEqual(receipt2["identity_sha256"], receipt["identity_sha256"])
        self.assertEqual(receipt2["model_output"]["sha256"],
                         receipt["model_output"]["sha256"])

        # Fresh output must not overwrite an existing directory.
        with self.assertRaisesRegex(G4Error, "new output directory"):
            trainer.train(self.bridge, out, SMOKE_CONFIG, device_name="cpu",
                           verbose=False)

        # A config change invalidates the adapter/config identity for resume.
        cfg = json.loads(SMOKE_CONFIG.read_text(encoding="utf-8"))
        cfg["training"]["lr"] = 0.001
        changed = self.root / "smoke_lr_changed.json"
        changed.write_bytes(canonical_bytes(cfg))
        with self.assertRaises(G4Error):
            trainer.train(self.bridge, out, changed, resume=True,
                           device_name="cpu", verbose=False)

    def test_bridge_sources_have_no_network_or_legacy_corpus_builder(self):
        for name in ("g2_to_v2_adapter.py", "train_clean_v2.py"):
            text = (HERE / name).read_text(encoding="utf-8")
            for forbidden in ("urllib.request", "urlopen(", "requests.", "download_file(",
                               "CORPUS_SOURCES", "build_vocab_and_corpus("):
                self.assertNotIn(forbidden, text, f"{name}: {forbidden}")
        pilot = json.loads(PILOT_CONFIG.read_text(encoding="utf-8"))
        self.assertEqual(pilot["training"]["topic_mode"], "causal_left")
        self.assertEqual(pilot["adapter"]["allowed_g2_modes"],
                         ["real-unpc-large-pilot", "synthetic-unpc-large-pilot"])


if __name__ == "__main__":
    unittest.main()
