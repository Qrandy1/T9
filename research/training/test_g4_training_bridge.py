"""Minimal G4 bridge tests: invented synthetic G2 only, no real corpus/network."""
from __future__ import annotations

import copy
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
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
from g4_config import (
    BRIDGE_VERSION, G4Error, MIXED_G2_MODE, MIXED_SOURCE_FAMILIES,
    SPECIAL_COUNT, TARGET_RU_VOCAB, TARGET_EN_VOCAB, canonical_bytes,
)
import intake as native_intake
import large_fixture
import large_pilot

import numpy as np
import torch

RU_RE = __import__("re").compile(adapter.RU_WORD)
EN_RE = __import__("re").compile(adapter.EN_WORD)
SMOKE_CONFIG = HERE / "configs" / "smoke.json"
PILOT_CONFIG = HERE / "configs" / "pilot_5m.json"
SCALE_CONFIG = HERE / "configs" / "scale.json"
MIXED_PILOT_CONFIG = HERE / "configs" / "mixed_pilot_balanced.json"
MIXED_SCALE_CONFIG = HERE / "configs" / "mixed_scale.json"
MIXED_GTX1650_CONFIG = HERE / "configs" / "mixed_pilot_balanced_gtx1650_fp32.json"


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


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def write_mixed_g2(src_g2, dst_g2):
    """Build an invented mixed-contract G2 from the synthetic large fixture.

    This is a test fixture only: every source, admission hash and corpus row
    is invented; no real Tatoeba/Common Voice/OASST2/UNPC bytes are read.
    """
    if dst_g2.exists():
        shutil.rmtree(dst_g2)
    dst_g2.mkdir(parents=True)
    shutil.copyfile(src_g2 / "train.jsonl", dst_g2 / "train.jsonl")
    shutil.copyfile(src_g2 / "validation.jsonl", dst_g2 / "validation.jsonl")
    old = json.loads((src_g2 / "process_receipt.json").read_text(encoding="utf-8"))
    rows = _read_rows(dst_g2 / "train.jsonl") + _read_rows(dst_g2 / "validation.jsonl")
    source_shas = {}
    for row in rows:
        source_shas.setdefault((row["source_id"], row["revision"]), set()).add(row["source_sha256"])
    family_map = {
        large_pilot.SYN_CV: "common_voice_ru",
        large_pilot.SYN_TAT: "tatoeba_cc0",
        large_pilot.SYN_UN_SOURCE: "unpc",
    }
    sources = []
    for src in old["sources"]:
        key = (src["source_id"], src["revision"])
        family = family_map.get(src["source_id"])
        assert family in MIXED_SOURCE_FAMILIES, src["source_id"]
        sources.append({
            "source_id": src["source_id"],
            "revision": src["revision"],
            "source_family": family,
            "admission_receipt_sha256": _sha("invented source admission:" + src["source_id"]),
            "license_evidence_sha256": _sha("invented source license:" + src["source_id"]),
            "artifact_sha256": sorted(source_shas[key]),
            "train": src["train"],
            "validation": src["validation"],
        })
    receipt = {
        "schema_version": 1,
        "stage": "G2",
        "mode": MIXED_G2_MODE,
        "manifest_sha256": _sha("invented mixed manifest"),
        "scope_sha256": _sha("invented mixed scope"),
        "admission_receipt_sha256": _sha("invented mixed admission receipt"),
        "train_sha256": old["train_sha256"],
        "train_bytes": old["train_bytes"],
        "validation_sha256": old["validation_sha256"],
        "validation_bytes": old["validation_bytes"],
        "counts": {
            "train": old["counts"]["train"],
            "validation": old["counts"]["validation"],
        },
        "sources": sources,
        "config": {
            "train_cap_per_language": {"ru": 5000, "en": 5000},
            "validation_percent": 25,
            "seed": 20261224,
        },
        "policy": {
            "version": "t9-mixed-g2-v1",
            "boundary": "token_runs_preserve_gap",
            "normalization": "NFC_lowercase_fold_yo",
            "real_product_decontamination": False,
        },
        "dedup_work": {"invented_fixture": True},
    }
    (dst_g2 / "process_receipt.json").write_bytes(canonical_bytes(receipt))
    return receipt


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
        cls.mixed_g2 = cls.root / "mixed_g2"
        cls.mixed_g2_receipt = write_mixed_g2(cls.g2, cls.mixed_g2)
        cls.mixed_bridge = cls.root / "mixed_bridge"
        cls.mixed_bridge_receipt = adapter.adapt(
            cls.mixed_g2, cls.mixed_bridge, MIXED_PILOT_CONFIG, verbose=False
        )
        cls.reference = adapter._load_train_module()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def _fresh_dir(self, name):
        p = self.root / name
        if p.exists():
            shutil.rmtree(p)
        return p

    def _real_labeled_bridge(self, name, mutate=None):
        """Test-only synthetic bridge labeled real for negative gates only."""
        dst = self._fresh_dir(name)
        shutil.copytree(self.bridge, dst)
        rec = json.loads((dst / "bridge_receipt.json").read_text(encoding="utf-8"))
        rec["input"]["g2_mode"] = "real-unpc-large-pilot"
        if mutate is not None:
            mutate(rec)
        (dst / "bridge_receipt.json").write_bytes(canonical_bytes(rec))
        return dst

    def _rewrite_mixed_g2(self, name, mutate):
        dst = self._fresh_dir(name)
        shutil.copytree(self.mixed_g2, dst)
        rec = json.loads((dst / "process_receipt.json").read_text(encoding="utf-8"))
        train_rows = _read_rows(dst / "train.jsonl")
        val_rows = _read_rows(dst / "validation.jsonl")
        mutate(rec, train_rows, val_rows)
        for split, rows in (("train", train_rows), ("validation", val_rows)):
            body = b"".join(canonical_bytes(r) for r in rows)
            (dst / (split + ".jsonl")).write_bytes(body)
            rec[f"{split}_sha256"] = hashlib.sha256(body).hexdigest()
            rec[f"{split}_bytes"] = len(body)
            rec["counts"][split]["records"] = len(rows)
            rec["counts"][split]["groups"] = len({r["family_id"] for r in rows})
            rec["counts"][split]["lexical_tokens"] = _count_scripts(rows)
            for src in rec["sources"]:
                key = (src["source_id"], src["revision"])
                srows = [r for r in rows if (r["source_id"], r["revision"]) == key]
                src[split]["records"] = len(srows)
                src[split]["groups"] = len({r["family_id"] for r in srows})
                src[split]["lexical_tokens"] = _count_scripts(srows)
        (dst / "process_receipt.json").write_bytes(canonical_bytes(rec))
        return dst, rec

    def _write_owner_authorization(self, name, br, overrides=None):
        bindings = trainer.owner_authorization_bindings(br)
        auth = {
            "schema_version": 1,
            "authorization_kind": "owner-model-training-authorization",
            "decision": "owner-approved-clean-neural-v2-training",
            "scope": ["model_training"],
            "model_training_allowed": True,
            "production_replacement_allowed": False,
            "distribution_allowed": False,
            "dataset_distribution_allowed": False,
            "weights_distribution_allowed": False,
            "approved_at_utc": "2026-12-24T19:00:00Z",
            **bindings,
        }
        if overrides:
            auth.update(overrides)
        data = canonical_bytes(auth)
        p = self.root / name
        p.write_bytes(data)
        return p, hashlib.sha256(data).hexdigest(), auth

    def test_configs_are_t9nl_v1_and_pilot_is_5m(self):
        pilot, _ = adapter.load_config(PILOT_CONFIG)
        scale, _ = adapter.load_config(SCALE_CONFIG)
        smoke, _ = adapter.load_config(SMOKE_CONFIG)
        mixed_pilot, _ = adapter.load_config(MIXED_PILOT_CONFIG)
        mixed_scale, _ = adapter.load_config(MIXED_SCALE_CONFIG)
        self.assertEqual(pilot["adapter"]["train_token_target_per_language"],
                         {"ru": 5_000_000, "en": 5_000_000})
        self.assertEqual(pilot["adapter"]["train_token_hard_cap_per_language"],
                         {"ru": 5_000_000, "en": 5_000_000})
        self.assertEqual(scale["adapter"]["train_token_hard_cap_per_language"], None)
        self.assertEqual(mixed_pilot["adapter"]["train_token_target_per_language"],
                         {"ru": 5_000_000, "en": 5_000_000})
        self.assertEqual(mixed_pilot["adapter"]["train_token_hard_cap_per_language"],
                         {"ru": 5_000_000, "en": 5_000_000})
        self.assertEqual(mixed_pilot["adapter"]["train_selection_policy"],
                         "deterministic_whole_family")
        self.assertEqual(mixed_scale["adapter"]["train_token_hard_cap_per_language"],
                         {"ru": 20_000_000, "en": 20_000_000})
        self.assertEqual(mixed_scale["adapter"]["train_selection_policy"],
                         "deterministic_whole_family")
        self.assertEqual(mixed_pilot["adapter"]["allowed_g2_modes"], [MIXED_G2_MODE])
        self.assertEqual(mixed_scale["adapter"]["allowed_g2_modes"], [MIXED_G2_MODE])
        self.assertEqual(set(MIXED_SOURCE_FAMILIES), {
            "tatoeba_cc0", "tatoeba_attributed_originals",
            "common_voice_ru", "oasst2", "unpc",
        })
        for cfg in (pilot, scale, smoke, mixed_pilot, mixed_scale):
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

    def test_mixed_gtx1650_fp32_profile_and_optional_amp_binding(self):
        fp32, _ = adapter.load_config(MIXED_GTX1650_CONFIG)
        pilot, _ = adapter.load_config(MIXED_PILOT_CONFIG)
        self.assertEqual(fp32["profile"], "mixed_pilot_balanced_gtx1650_fp32")
        self.assertEqual(fp32["training"]["batch_size"], 256)
        self.assertEqual(fp32["training"]["grad_accum_steps"], 1)
        self.assertIs(fp32["training"]["amp"], False)
        self.assertEqual(fp32["training"]["qat_start_fraction"], 0.85)
        self.assertEqual(fp32["training"]["ema_decay"], 0.999)
        self.assertEqual(fp32["training"]["k_global"], 2048)
        self.assertEqual(fp32["adapter"], pilot["adapter"])
        self.assertEqual(fp32["architecture"], pilot["architecture"])
        self.assertNotIn("amp", pilot["training"])
        self.assertTrue(trainer.resolve_amp_enabled(pilot["training"], "cuda"))
        self.assertFalse(trainer.resolve_amp_enabled(fp32["training"], "cuda"))
        self.assertFalse(trainer.resolve_amp_enabled(fp32["training"], "cpu"))
        self.assertTrue(trainer.resolve_amp_enabled(
            {**fp32["training"], "amp": True}, "cuda"))

        bad = json.loads(MIXED_GTX1650_CONFIG.read_text(encoding="utf-8"))
        bad["training"]["amp"] = "false"
        bad_path = self.root / "bad_mixed_amp_config.json"
        bad_path.write_bytes(canonical_bytes(bad))
        with self.assertRaises(G4Error):
            adapter.load_config(bad_path)
        bad["training"]["amp"] = False
        bad["training"]["unexpected_extra"] = 1
        bad_path.write_bytes(canonical_bytes(bad))
        with self.assertRaises(G4Error):
            adapter.load_config(bad_path)
        bad = json.loads(MIXED_GTX1650_CONFIG.read_text(encoding="utf-8"))
        del bad["training"]["batch_size"]
        bad_path.write_bytes(canonical_bytes(bad))
        with self.assertRaises(G4Error):
            adapter.load_config(bad_path)

        bridge = self._fresh_dir("mixed_bridge_gtx1650_fp32")
        adapter.adapt(self.mixed_g2, bridge, MIXED_GTX1650_CONFIG, verbose=False)
        br = trainer.load_bridge(bridge, MIXED_GTX1650_CONFIG)
        self.assertIs(br["cfg"]["training"]["amp"], False)
        self.assertEqual(br["cfg"]["training"]["batch_size"], 256)
        bindings = trainer.owner_authorization_bindings(br)
        self.assertEqual(bindings["profile"], "mixed_pilot_balanced_gtx1650_fp32")
        self.assertEqual(bindings["g2_mode"] if "g2_mode" in bindings else br["receipt"]["input"]["g2_mode"],
                         "mixed-approved-clean-corpus-v1")
        auth_path, auth_pin, _ = self._write_owner_authorization(
            "mixed_auth_gtx1650_fp32.json", br)
        self.assertEqual(
            trainer.load_owner_authorization(auth_path, auth_pin, br)["sha256"], auth_pin)
        changed = copy.deepcopy(br)
        changed["cfg"]["training"]["amp"] = True
        changed_bindings = trainer.owner_authorization_bindings(changed)
        self.assertNotEqual(bindings["training_config_sha256"],
                            changed_bindings["training_config_sha256"])
        self.assertNotEqual(trainer.expected_identity(br), trainer.expected_identity(changed))
        with self.assertRaisesRegex(G4Error, "binding mismatch: training_config_sha256"):
            trainer.load_owner_authorization(auth_path, auth_pin, changed)
        changed_batch = copy.deepcopy(br)
        changed_batch["cfg"]["training"]["batch_size"] = 128
        changed_batch_bindings = trainer.owner_authorization_bindings(changed_batch)
        self.assertNotEqual(bindings["training_config_sha256"],
                            changed_batch_bindings["training_config_sha256"])
        self.assertNotEqual(trainer.expected_identity(br),
                            trainer.expected_identity(changed_batch))
        with self.assertRaisesRegex(G4Error, "binding mismatch: training_config_sha256"):
            trainer.load_owner_authorization(auth_path, auth_pin, changed_batch)

    def test_trainer_scales_loss_before_backward_for_cuda_amp(self):
        text = (HERE / "train_clean_v2.py").read_text(encoding="utf-8")
        self.assertIn("scaler.scale(loss / grad_accum).backward()", text)
        self.assertNotIn("\n                (loss / grad_accum).backward()", text)
        self.assertIn('with torch.amp.autocast("cuda", dtype=torch.float16, enabled=use_amp):', text)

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

    def test_mixed_mode_adapter_contract_and_source_receipt(self):
        br = self.mixed_bridge_receipt
        self.assertEqual(br["input"]["g2_mode"], MIXED_G2_MODE)
        self.assertEqual(br["input"]["g2_contract_version"], "t9-mixed-g2-v1")
        self.assertEqual(br["input"]["g2_admission_receipt_sha256"],
                         self.mixed_g2_receipt["admission_receipt_sha256"])
        self.assertTrue(br["gates"]["mixed_corpus_contract"])
        families = {s["source_family"] for s in br["sources"]}
        self.assertTrue({"common_voice_ru", "tatoeba_cc0", "unpc"} <= families)
        for src in br["sources"]:
            self.assertIsNotNone(src["admission_receipt_sha256"])
            self.assertIsNotNone(src["license_evidence_sha256"])
            self.assertTrue(src["artifact_sha256"])
        self.assertFalse(br["vocab"]["validation_used_for_vocab_or_freq"])
        self.assertEqual(br["vocab"]["built_from"], "selected_train_split_only")
        self.assertFalse(br["train"]["selection"]["source_quotas_applied"])
        self.assertEqual(br["train"]["selection"]["excluded_families"], 0)
        self.assertEqual(br["family_reconciliation"]["train_global_groups"],
                         br["train"]["families"])
        self.assertEqual(
            br["family_reconciliation"]["train_source_group_sum"],
            sum(src["train_groups"] for src in br["sources"]),
        )
        # Existing UNPC/prior-combined mode is not reinterpreted as mixed.
        self.assertEqual(self.bridge_receipt["input"]["g2_mode"],
                         "synthetic-unpc-large-pilot")
        self.assertEqual(self.bridge_receipt["input"]["g2_contract_version"],
                         "t9-large-pilot-g2-v1")
        self.assertFalse(self.bridge_receipt["gates"]["mixed_corpus_contract"])

    def test_mixed_mode_accepts_oasst2_40hex_revision_preserving_artifact_sha(self):
        old_rec = json.loads((self.mixed_g2 / "process_receipt.json").read_text(encoding="utf-8"))
        target = next(s for s in old_rec["sources"]
                      if s["source_id"] == large_pilot.SYN_UN_SOURCE)
        original_revision = target["revision"]
        original_artifacts = list(target["artifact_sha256"])
        oasst_rev = "179dd21fc55192153d94adb0e0ce8f69e222bf75"
        self.assertEqual(len(oasst_rev), 40)

        def mutate(rec, train_rows, val_rows):
            src = next(s for s in rec["sources"]
                       if s["source_id"] == target["source_id"]
                       and s["revision"] == original_revision)
            src["source_family"] = "oasst2"
            src["revision"] = oasst_rev
            for row in train_rows + val_rows:
                if row["source_id"] == target["source_id"] and row["revision"] == original_revision:
                    row["revision"] = oasst_rev

        dst, _ = self._rewrite_mixed_g2("mixed_oasst2_revision", mutate)
        out = self._fresh_dir("mixed_oasst2_bridge")
        br = adapter.adapt(dst, out, MIXED_PILOT_CONFIG, verbose=False)
        oasst = [s for s in br["sources"] if s["source_family"] == "oasst2"]
        self.assertEqual(len(oasst), 1)
        self.assertEqual(oasst[0]["revision"], oasst_rev)
        self.assertEqual(len(oasst[0]["revision"]), 40)
        self.assertEqual(oasst[0]["artifact_sha256"], sorted(original_artifacts))
        self.assertNotIn(oasst[0]["revision"], oasst[0]["artifact_sha256"])
        self.assertTrue(all(len(x) == 64 for x in oasst[0]["artifact_sha256"]))

    def test_mixed_mode_per_source_family_counts_allow_cross_source_families(self):
        def mutate(rec, train_rows, val_rows):
            a = next(r for r in train_rows if r["source_id"] == large_pilot.SYN_CV)
            b = next(r for r in train_rows if r["source_id"] == large_pilot.SYN_UN_SOURCE)
            self.assertNotEqual(a["family_id"], b["family_id"])
            b["family_id"] = a["family_id"]

        dst, rec = self._rewrite_mixed_g2("mixed_shared_family", mutate)
        out = self._fresh_dir("mixed_shared_family_bridge")
        br = adapter.adapt(dst, out, MIXED_PILOT_CONFIG, verbose=False)
        reconcile = br["family_reconciliation"]
        self.assertEqual(reconcile["train_global_groups"],
                         br["input"]["g2_counts"]["train"]["groups"])
        self.assertEqual(reconcile["train_source_group_sum"],
                         sum(s["train_groups"] for s in br["sources"]))
        self.assertGreater(reconcile["train_source_group_sum"],
                           reconcile["train_global_groups"])
        self.assertEqual(reconcile["validation_source_group_sum"],
                         sum(s["validation_groups"] for s in br["sources"]))
        # Global dedup may already join families across sources; per-source sums
        # are intentionally not required to be additive to global groups.
        self.assertGreaterEqual(reconcile["validation_source_group_sum"],
                                reconcile["validation_global_groups"])
        for src in br["sources"]:
            original = next(x for x in rec["sources"]
                             if (x["source_id"], x["revision"])
                             == (src["source_id"], src["revision"]))
            self.assertEqual(src["train_groups"], original["train"]["groups"])
            self.assertEqual(src["validation_groups"], original["validation"]["groups"])
            self.assertTrue(src["source_sha256"])

    def test_mixed_mode_deterministic_family_selection(self):
        cfg = json.loads(MIXED_PILOT_CONFIG.read_text(encoding="utf-8"))
        cfg["adapter"]["train_token_target_per_language"] = {"ru": 1000, "en": 1000}
        cfg["adapter"]["train_token_hard_cap_per_language"] = {"ru": 1000, "en": 1000}
        cfg_path = self.root / "mixed_selection_config.json"
        cfg_path.write_bytes(canonical_bytes(cfg))
        out1 = self._fresh_dir("mixed_selected_1")
        out2 = self._fresh_dir("mixed_selected_2")
        r1 = adapter.adapt(self.mixed_g2, out1, cfg_path, verbose=False)
        r2 = adapter.adapt(self.mixed_g2, out2, cfg_path, verbose=False)
        for name in ("bridge_receipt.json", "vocab.json", "train.npz", "validation.npz"):
            self.assertEqual((out1 / name).read_bytes(), (out2 / name).read_bytes(), name)
        self.assertEqual(r1, r2)
        self.assertLessEqual(r1["train"]["lexical_tokens"]["ru"], 1000)
        self.assertLessEqual(r1["train"]["lexical_tokens"]["en"], 1000)
        self.assertGreater(r1["train"]["lexical_tokens"]["ru"], 0)
        self.assertGreater(r1["train"]["lexical_tokens"]["en"], 0)
        self.assertGreater(r1["train"]["selection"]["excluded_families"], 0)
        self.assertEqual(r1["train"]["records"],
                         r1["train"]["selection"]["selected_train_records"])
        self.assertLess(r1["train"]["records"], r1["g2_train_full"]["records"])
        self.assertEqual(r1["validation"]["records"],
                         r1["input"]["g2_counts"]["validation"]["records"])
        self.assertFalse(r1["train"]["selection"]["source_quotas_applied"])

    def test_mixed_mode_rejects_tamper_and_mode_confusion(self):
        # File tamper.
        bad = self._fresh_dir("mixed_tamper_file")
        shutil.copytree(self.mixed_g2, bad)
        with (bad / "train.jsonl").open("ab") as f:
            f.write(b"\n")
        with self.assertRaises(G4Error):
            adapter.adapt(bad, self._fresh_dir("out_mixed_tamper_file"),
                           MIXED_PILOT_CONFIG, verbose=False)

        # Receipt source artifact binding mismatch.
        bad = self._fresh_dir("mixed_bad_artifact")
        shutil.copytree(self.mixed_g2, bad)
        rec = json.loads((bad / "process_receipt.json").read_text(encoding="utf-8"))
        rec["sources"][0]["artifact_sha256"] = ["f" * 64]
        (bad / "process_receipt.json").write_bytes(canonical_bytes(rec))
        with self.assertRaisesRegex(G4Error, "source_sha256 is not an admitted artifact"):
            adapter.adapt(bad, self._fresh_dir("out_mixed_bad_artifact"),
                           MIXED_PILOT_CONFIG, verbose=False)

        # Unknown source family.
        bad = self._fresh_dir("mixed_unknown_family")
        shutil.copytree(self.mixed_g2, bad)
        rec = json.loads((bad / "process_receipt.json").read_text(encoding="utf-8"))
        rec["sources"][0]["source_family"] = "unknown_family"
        (bad / "process_receipt.json").write_bytes(canonical_bytes(rec))
        with self.assertRaisesRegex(G4Error, "source_family"):
            adapter.adapt(bad, self._fresh_dir("out_mixed_unknown_family"),
                           MIXED_PILOT_CONFIG, verbose=False)

        # Mixed receipt relabeled as the existing UNPC real mode (old schema mismatch).
        bad = self._fresh_dir("mixed_relabeled_real")
        shutil.copytree(self.mixed_g2, bad)
        rec = json.loads((bad / "process_receipt.json").read_text(encoding="utf-8"))
        rec["mode"] = "real-unpc-large-pilot"
        (bad / "process_receipt.json").write_bytes(canonical_bytes(rec))
        with self.assertRaises(G4Error):
            adapter.adapt(bad, self._fresh_dir("out_mixed_relabeled_real"),
                           PILOT_CONFIG, verbose=False)
        with self.assertRaises(G4Error):
            adapter.adapt(bad, self._fresh_dir("out_mixed_relabeled_mixedcfg"),
                           MIXED_PILOT_CONFIG, verbose=False)

        # Mixed receipt with unknown mode, and old G2 fed to the mixed config.
        bad = self._fresh_dir("mixed_unknown_mode")
        shutil.copytree(self.mixed_g2, bad)
        rec = json.loads((bad / "process_receipt.json").read_text(encoding="utf-8"))
        rec["mode"] = "mixed-approved-clean-corpus-v2"
        (bad / "process_receipt.json").write_bytes(canonical_bytes(rec))
        with self.assertRaises(G4Error):
            adapter.adapt(bad, self._fresh_dir("out_mixed_unknown_mode"),
                           MIXED_PILOT_CONFIG, verbose=False)
        with self.assertRaises(G4Error):
            adapter.adapt(self.g2, self._fresh_dir("out_old_with_mixed_cfg"),
                           MIXED_PILOT_CONFIG, verbose=False)
        with self.assertRaises(G4Error):
            adapter.adapt(self.mixed_g2, self._fresh_dir("out_mixed_with_old_cfg"),
                           SMOKE_CONFIG, verbose=False)

    def test_trainer_rejects_unknown_mode_in_bridge_receipt(self):
        bad = self._fresh_dir("bridge_unknown_mode")
        shutil.copytree(self.mixed_bridge, bad)
        rec = json.loads((bad / "bridge_receipt.json").read_text(encoding="utf-8"))
        rec["input"]["g2_mode"] = "unknown-mode"
        (bad / "bridge_receipt.json").write_bytes(canonical_bytes(rec))
        with self.assertRaisesRegex(G4Error, "unknown or inconsistent G2 bridge mode/contract"):
            trainer.train(bad, self._fresh_dir("out_unknown_bridge_mode"),
                           MIXED_PILOT_CONFIG, device_name="cpu", verbose=False)

    def test_mixed_real_modes_require_owner_authorization(self):
        # mixed mode is treated as a real training mode
        for label, kwargs in (("train", {}), ("resume", {"resume": True}),
                               ("export", {"export_only": True})):
            out = self._fresh_dir("out_mixed_no_auth_" + label)
            with self.subTest(label=label):
                with self.assertRaisesRegex(G4Error, "requires explicit --owner-authorization"):
                    trainer.train(self.mixed_bridge, out, MIXED_PILOT_CONFIG,
                                   device_name="cpu", verbose=False, **kwargs)
                self.assertFalse(out.exists())
        br = trainer.load_bridge(self.mixed_bridge, MIXED_PILOT_CONFIG)
        auth_path, auth_pin, auth_obj = self._write_owner_authorization(
            "mixed_auth_unit.json", br
        )
        loaded = trainer.load_owner_authorization(auth_path, auth_pin, br)
        self.assertEqual(loaded["sha256"], auth_pin)
        self.assertEqual(auth_obj["g2_contract_version"], "t9-mixed-g2-v1")
        self.assertEqual(auth_obj["g2_admission_receipt_sha256"],
                         self.mixed_g2_receipt["admission_receipt_sha256"])
        self.assertEqual(loaded["authorization"]["scope"], ["model_training"])

    def _tiny_mixed_config(self):
        cfg = json.loads(MIXED_PILOT_CONFIG.read_text(encoding="utf-8"))
        cfg["adapter"]["vocab_caps"] = {"ru": 512, "en": 512}
        cfg["architecture"]["ru_vocab_cap"] = 512
        cfg["architecture"]["en_vocab_cap"] = 512
        path = self.root / "tiny_mixed_vocab_config.json"
        path.write_bytes(canonical_bytes(cfg))
        return path

    def test_adapter_excludes_only_confirmed_oov_validation_collision(self):
        tiny_cfg = self._tiny_mixed_config()
        baseline_out = self._fresh_dir("mixed_tiny_baseline")
        baseline = adapter.adapt(self.mixed_g2, baseline_out, tiny_cfg, verbose=False)
        train_rows = _read_rows(self.mixed_g2 / "train.jsonl")
        val_rows = _read_rows(self.mixed_g2 / "validation.jsonl")
        ru_counts = {}
        en_counts = {}
        for row in train_rows:
            for tok in row["tokens"]:
                bucket = ru_counts if RU_RE.fullmatch(tok) else en_counts
                bucket[tok] = bucket.get(tok, 0) + 1
        ru_vocab = [w for w, _ in sorted(ru_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:512]]
        en_vocab = [w for w, _ in sorted(en_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:512]]
        vocab_set = set(ru_vocab) | set(en_vocab)
        all_train_tokens = {t for r in train_rows for t in r["tokens"]}
        chosen = None
        for row in train_rows:
            if len(row["token_runs"]) != 1:
                continue
            for i, tok in enumerate(row["tokens"]):
                if tok not in vocab_set:
                    chosen = (row, i)
                    break
            if chosen:
                break
        self.assertIsNotNone(chosen, "fixture must contain a train OOV token under 512 caps")
        train_row, oov_pos = chosen
        is_ru = bool(RU_RE.fullmatch(train_row["tokens"][oov_pos]))
        replacement = "щщщ" if is_ru else "zzz"
        while replacement in all_train_tokens or replacement in vocab_set:
            replacement += "щ" if is_ru else "z"
        self.assertLessEqual(len(replacement), 28)

        new_tokens = list(train_row["tokens"])
        new_tokens[oov_pos] = replacement
        template_val = val_rows[0]
        new_val_row = {
            "source_id": template_val["source_id"],
            "revision": template_val["revision"],
            "doc_id": "oov_collision_doc_test_0001",
            "declared_family_id": "oov_collision_family_test_0001",
            "family_id": "oov_collision_family_test_0001",
            "lang": train_row["lang"],
            "source_sha256": template_val["source_sha256"],
            "tokens": new_tokens,
            "token_runs": [new_tokens],
            "split": "validation",
        }
        self.assertNotIn(new_val_row["family_id"],
                         {r["family_id"] for r in train_rows + val_rows})

        def mutate(rec, trows, vrows):
            vrows.append(new_val_row)

        dst, _ = self._rewrite_mixed_g2("mixed_oov_collision", mutate)
        out = self._fresh_dir("mixed_oov_collision_bridge")
        br = adapter.adapt(dst, out, tiny_cfg, verbose=False)
        base_excl = baseline["validation_exclusions"]["excluded_records"]
        excl = br["validation_exclusions"]
        self.assertTrue(excl["applied"])
        self.assertEqual(excl["reason"], "oov_to_unk_encoded_document_collision_with_train")
        self.assertEqual(excl["excluded_records"], base_excl + 1)
        self.assertEqual(excl["before"]["records"] - excl["after"]["records"],
                         excl["excluded_records"])
        self.assertEqual(excl["before"]["lexical_tokens"]["total"]
                         - excl["after"]["lexical_tokens"]["total"],
                         excl["excluded_lexical_tokens"]["total"])
        self.assertEqual(excl["g2_receipt_sha256"],
                         br["input"]["g2_receipt_sha256"])
        self.assertEqual(excl["g2_validation_sha256"],
                         br["input"]["g2_validation_sha256"])
        self.assertEqual(excl["excluded_by_lang"][train_row["lang"]]["records"], 1)
        self.assertFalse(excl["train_changed"])
        self.assertFalse(excl["vocab_changed"])
        # Train bytes and vocabulary are untouched by validation-only exclusion.
        for name in ("vocab.json", "train.npz"):
            self.assertEqual((out / name).read_bytes(),
                             (baseline_out / name).read_bytes(), name)
        self.assertEqual(br["train"], baseline["train"])
        self.assertEqual(br["vocab"], baseline["vocab"])
        # The strict load_bridge overlap check now passes on the filtered bridge.
        loaded = trainer.load_bridge(out, tiny_cfg)
        self.assertEqual(loaded["receipt"]["validation"]["records"],
                         excl["after"]["records"])
        self.assertIn("exclusion_set_sha256",
                      loaded["receipt"]["validation_exclusions"])

    def test_non_oov_encoded_collision_and_raw_collision_remain_fatal(self):
        base = {
            "docs": [{
                "encoded_sequence_sha256": "a" * 64,
                "raw_sequence_sha256": "b" * 64,
                "unk_tokens": 0,
                "doc_id": "train-doc",
            }]
        }
        val_no_unk = {
            "docs": [{
                "encoded_sequence_sha256": "a" * 64,
                "raw_sequence_sha256": "c" * 64,
                "unk_tokens": 0,
                "doc_id": "val-doc",
            }]
        }
        with self.assertRaisesRegex(G4Error, "collision without <unk>"):
            adapter._filter_validation_oov_collisions(base, val_no_unk)
        val_raw_collision = {
            "docs": [{
                "encoded_sequence_sha256": "a" * 64,
                "raw_sequence_sha256": "b" * 64,
                "unk_tokens": 1,
                "doc_id": "val-doc",
            }]
        }
        with self.assertRaisesRegex(G4Error, "raw document collision"):
            adapter._filter_validation_oov_collisions(base, val_raw_collision)

    def test_family_and_raw_exact_leakage_remain_fatal(self):
        train_row = _read_rows(self.mixed_g2 / "train.jsonl")[0]

        def mutate_family(rec, trows, vrows):
            vrows[0]["family_id"] = trows[0]["family_id"]

        bad_family, _ = self._rewrite_mixed_g2("mixed_family_leak", mutate_family)
        with self.assertRaisesRegex(G4Error, "leakage detected in families"):
            adapter.adapt(bad_family, self._fresh_dir("out_family_leak"),
                           MIXED_PILOT_CONFIG, verbose=False)

        def mutate_exact(rec, trows, vrows):
            vrows[0]["tokens"] = list(train_row["tokens"])
            vrows[0]["token_runs"] = [list(train_row["tokens"])]

        bad_exact, _ = self._rewrite_mixed_g2("mixed_exact_leak", mutate_exact)
        with self.assertRaisesRegex(G4Error, "leakage detected in exact_hashes"):
            adapter.adapt(bad_exact, self._fresh_dir("out_exact_leak"),
                           MIXED_PILOT_CONFIG, verbose=False)

    def test_clean_sampler_includes_short_documents_and_keeps_legacy_long_path(self):
        docs = [
            [2, 10, 11, 12],                 # encoded len 4 (legacy skipped)
            [2, 10, 11, 12, 13],             # 5
            [2, 10, 11, 12, 13, 14],         # 6
            [2, 10, 11, 12, 13, 14, 15],     # 7
            [2] + list(range(10, 17)),       # 8
            [2] + list(range(10, 42)),       # 33
        ]
        tokens = np.asarray([t for d in docs for t in d], dtype=np.int32)
        starts = np.asarray([0] + list(np.cumsum([len(d) for d in docs])), dtype=np.int64)
        langs = np.zeros(len(docs), dtype=np.uint8)
        content_mask = np.ones(100, dtype=np.bool_)
        t9 = self.reference
        baseline = t9.DocumentChunkSampler(tokens, starts, langs, content_mask)
        clean = trainer.CleanDocumentChunkSampler(tokens, starts, langs, content_mask)
        self.assertEqual(baseline.num_chunks, 2)
        self.assertEqual(int(baseline.chunks_doc.min()), 4)
        self.assertEqual(sorted(set(int(x) for x in baseline.chunks_doc)), [4, 5])
        self.assertEqual(clean.num_chunks, 6)
        self.assertEqual(sorted(set(int(x) for x in clean.chunks_doc)), [0, 1, 2, 3, 4, 5])
        x, y, topics, topic_mask = clean.make_batch(np.arange(6), batch_seed=123)
        self.assertEqual(x.shape, (6, 32))
        self.assertEqual(y.shape, (6, 32))
        self.assertEqual(int(x[0, 0]), 2)
        self.assertEqual(int(np.count_nonzero(y[0])), 3)
        self.assertEqual(int(np.count_nonzero(y[3])), 6)
        self.assertEqual(x.shape[1], 32)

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
            "bridge_version": BRIDGE_VERSION,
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
        self.assertEqual(receipt["precision"], "fp32")
        self.assertIs(receipt["amp_enabled"], False)
        self.assertEqual(receipt["environment"]["precision"], "fp32")
        self.assertFalse(receipt["gates"]["quality_claim"])
        self.assertFalse(receipt["gates"]["validation_used_for_vocab_or_freq"])
        self.assertFalse(receipt["gates"]["old_cache_used"])
        self.assertFalse(receipt["gates"]["owner_model_training_authorization_required"])
        self.assertFalse(receipt["gates"]["owner_model_training_authorization_verified"])
        self.assertIsNone(receipt["owner_model_training_authorization"]["pinned_sha256"])
        self.assertTrue((out / "neural_lm.bin.gz").is_file())
        self.assertTrue((out / "parity_probe.json").is_file())
        self.assertIsNotNone(receipt["training_metrics"]["first_step_seconds"])
        self.assertEqual(receipt["model_output"]["parity_probes"], 2)
        self.assertTrue(receipt["parity_reference"]["fp32_reference_preserved"])
        self.assertEqual(receipt["parity_reference"]["quantized_model_sha256"],
                         receipt["model_output"]["sha256"])
        self.assertTrue(receipt["parity_reference"]["fp32_to_quantized_pass"])
        metrics = receipt["training_metrics"]
        self.assertEqual(metrics["throughput"]["nominal_tokens_per_step"], 4 * 1 * 32)
        self.assertEqual(metrics["throughput"]["first_step_kind"], "ordinary")
        self.assertGreater(metrics["throughput"]["first_step_loss_bearing_targets"], 0)
        self.assertLessEqual(
            metrics["throughput"]["first_step_loss_bearing_targets"],
            metrics["throughput"]["nominal_tokens_per_step"],
        )
        tb = metrics["timing_breakdown_seconds"]
        self.assertEqual(tb["ordinary_steps"]["count"], 1)
        self.assertEqual(tb["qat_steps"]["count"], 2)
        self.assertGreaterEqual(tb["validation"]["count"], 1)
        self.assertGreater(tb["validation"]["total_seconds"], 0)
        self.assertGreaterEqual(tb["checkpoint"]["count"], 1)
        self.assertGreater(tb["checkpoint"]["total_seconds"], 0)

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

    def test_real_train_resume_export_require_owner_authorization(self):
        bridge = self._real_labeled_bridge("bridge_real_no_auth")
        for label, kwargs in (("train", {}), ("resume", {"resume": True}),
                               ("export", {"export_only": True})):
            out = self._fresh_dir("out_real_no_auth_" + label)
            with self.subTest(label=label):
                with self.assertRaisesRegex(G4Error, "requires explicit --owner-authorization"):
                    trainer.train(bridge, out, SMOKE_CONFIG, device_name="cpu",
                                   verbose=False, **kwargs)
                self.assertFalse(out.exists())

    def test_owner_authorization_pin_scope_and_bindings(self):
        bridge = self._real_labeled_bridge("bridge_auth_unit")
        br = trainer.load_bridge(bridge, SMOKE_CONFIG)
        auth_path, auth_pin, auth_obj = self._write_owner_authorization("auth_ok.json", br)
        loaded = trainer.load_owner_authorization(auth_path, auth_pin, br)
        self.assertEqual(loaded["sha256"], auth_pin)
        self.assertEqual(loaded["authorization"], auth_obj)
        self.assertEqual(auth_obj["scope"], ["model_training"])
        self.assertFalse(auth_obj["production_replacement_allowed"])
        self.assertFalse(auth_obj["distribution_allowed"])

        for bad_path, bad_pin in ((None, auth_pin), (auth_path, None),
                                   (auth_path, "0" * 64), (auth_path, "a" * 64)):
            with self.subTest(pin=bad_pin):
                with self.assertRaises(G4Error):
                    trainer.load_owner_authorization(bad_path, bad_pin, br)

        invalid_overrides = (
            {"scope": ["model_training", "distribution"]},
            {"model_training_allowed": False},
            {"production_replacement_allowed": True},
            {"distribution_allowed": True},
            {"dataset_distribution_allowed": True},
            {"weights_distribution_allowed": True},
            {"approved_at_utc": "2026-02-30T19:00:00Z"},
            {"bridge_receipt_sha256": "f" * 64},
            {"config_sha256": "f" * 64},
            {"sources_sha256": "f" * 64},
            {"g2_receipt_sha256": "f" * 64},
            {"g2_contract_version": "t9-mixed-g2-v1"},
            {"g2_admission_receipt_sha256": "f" * 64},
        )
        for i, override in enumerate(invalid_overrides):
            p, pin, _ = self._write_owner_authorization(
                f"auth_bad_{i}.json", br, override
            )
            with self.subTest(override=override):
                with self.assertRaises(G4Error):
                    trainer.load_owner_authorization(p, pin, br)

        # A different corpus identity, bridge receipt, or config changes expected bindings.
        changed_br = copy.copy(br)
        changed_br["receipt"] = copy.deepcopy(br["receipt"])
        changed_br["receipt"]["corpus_identity_sha256"] = "f" * 64
        with self.assertRaisesRegex(G4Error, "binding mismatch: corpus_identity_sha256|binding mismatch: bridge_receipt_sha256"):
            trainer.load_owner_authorization(auth_path, auth_pin, changed_br)
        changed_cfg = copy.deepcopy(br)
        changed_cfg["cfg"]["training"]["lr"] = 0.001
        with self.assertRaisesRegex(G4Error, "binding mismatch: training_config_sha256|binding mismatch: config_sha256"):
            trainer.load_owner_authorization(auth_path, auth_pin, changed_cfg)

    def test_real_train_refuses_stale_authorization_on_corpus_and_config_change(self):
        bridge = self._real_labeled_bridge("bridge_auth_public")
        br = trainer.load_bridge(bridge, SMOKE_CONFIG)
        auth_path, auth_pin, _ = self._write_owner_authorization("auth_for_public.json", br)

        # Corpus/bridge change: approval for original receipt must not authorize it.
        changed_bridge = self._real_labeled_bridge(
            "bridge_corpus_changed",
            mutate=lambda rec: rec.update(corpus_identity_sha256="f" * 64),
        )
        out1 = self._fresh_dir("out_changed_corpus")
        with self.assertRaisesRegex(G4Error, "binding mismatch"):
            trainer.train(changed_bridge, out1, SMOKE_CONFIG, device_name="cpu",
                           verbose=False, owner_authorization=auth_path,
                           owner_authorization_sha256=auth_pin)
        self.assertFalse(out1.exists())

        # Config change: adapter receipt was bound to the original config bytes.
        cfg = json.loads(SMOKE_CONFIG.read_text(encoding="utf-8"))
        cfg["training"]["lr"] = 0.001
        changed_cfg = self.root / "smoke_real_lr_changed.json"
        changed_cfg.write_bytes(canonical_bytes(cfg))
        out2 = self._fresh_dir("out_changed_config")
        with self.assertRaisesRegex(G4Error, "different config/profile"):
            trainer.train(bridge, out2, changed_cfg, device_name="cpu",
                           verbose=False, owner_authorization=auth_path,
                           owner_authorization_sha256=auth_pin)
        self.assertFalse(out2.exists())

        # Synthetic smoke stays autonomous: passing authorization is refused.
        out3 = self._fresh_dir("out_synthetic_with_auth")
        with self.assertRaisesRegex(G4Error, "must not be supplied for synthetic"):
            trainer.train(self.bridge, out3, SMOKE_CONFIG, device_name="cpu",
                           verbose=False, owner_authorization=auth_path,
                           owner_authorization_sha256=auth_pin)
        self.assertFalse(out3.exists())

    def test_parity_probe_filters_js_stopwords_and_separates_references(self):
        # Tiny vocab whose high-frequency Russian/English words are JS topic
        # stopwords: the old write_parity_probe sent them to Python while JS
        # dropped them.
        vocab = [
            "<pad>", "<unk>", "<bos>", "<comma>", "<num>",
            "это", "что", "меня", "тебя", "тебе", "привет",
            "the", "and", "that", "with", "mary", "hello",
        ]
        ru_count, en_count = 6, 6
        model = self.reference.T9NeuralReranker(
            vocab_size=len(vocab), dim=128, ffn_dim=512, num_layers=4,
            num_heads=4, topic_hidden_dim=128,
        )
        model_out = self.root / "tiny_stopwords.bin.gz"
        self.reference.export_neural_lm(
            model, vocab, ru_count, en_count, str(model_out), parity_out=None
        )
        probe_path = self.root / "tiny_stopwords_probe.json"
        info = trainer.write_parity_probe(
            model, vocab, ru_count, probe_path, exported_model_path=model_out
        )
        self.assertEqual(info["probe_count"], 2)
        self.assertTrue(info["fp32_to_quantized_pass"])
        probe = json.loads(probe_path.read_text(encoding="utf-8"))
        self.assertEqual(probe["schema_version"], 2)
        for p in probe["probes"]:
            self.assertIn("topic_ids", p)
            self.assertEqual(len(p["topic_words"]), len(p["topic_ids"]))
            self.assertTrue(all(w not in self.reference.TOPIC_STOPWORDS
                                  for w in p["topic_words"]))
            for cand in p["cands"]:
                self.assertIn("fp32_logit", cand)
                self.assertIn("quantized_logit", cand)
        ru_topics = probe["probes"][0]["topic_words"]
        en_topics = probe["probes"][1]["topic_words"]
        self.assertNotIn("меня", ru_topics)
        self.assertNotIn("тебя", ru_topics)
        self.assertNotIn("that", en_topics)
        self.assertNotIn("with", en_topics)
        self.assertTrue(ru_topics)
        self.assertTrue(en_topics)

        # Diagnostic detects no topic mismatch on the fixed probe and confirms
        # quantization fidelity separately from JS parity.
        diag_proc = subprocess.run(
            [sys.executable, "-B", str(HERE / "parity_diagnostic.py"),
             str(model_out), str(probe_path)],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
        )
        self.assertEqual(diag_proc.returncode, 0, diag_proc.stderr)
        diag = json.loads(diag_proc.stdout)
        self.assertFalse(diag["topic_filter_mismatch_detected"])
        self.assertTrue(diag["fp32_to_quantized_same_topics"]["pass"])

        # Quantized Python <-> JS passes; the old FP32 fidelity gate is
        # independently enforced and must reject a 0.46 drift.
        js_proc = subprocess.run(
            ["node", str(HERE / "check_t9nl_parity.js"), str(model_out),
             str(probe_path), str(REPO)],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
        )
        self.assertEqual(js_proc.returncode, 0, js_proc.stderr)
        js_report = json.loads(js_proc.stdout)
        self.assertEqual(js_report["status"], "t9nl-js-parity-ok")
        self.assertTrue(js_report["quantized_python_vs_js"]["pass"])
        self.assertTrue(js_report["fp32_to_quantized_fidelity"]["pass"])

        bad_probe = json.loads(probe_path.read_text(encoding="utf-8"))
        bad_probe["probes"][0]["cands"][0]["fp32_logit"] += 0.46
        bad_probe_path = self.root / "tiny_stopwords_probe_bad_fp32.json"
        bad_probe_path.write_bytes(canonical_bytes(bad_probe))
        bad_proc = subprocess.run(
            ["node", str(HERE / "check_t9nl_parity.js"), str(model_out),
             str(bad_probe_path), str(REPO)],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
        )
        self.assertEqual(bad_proc.returncode, 1)
        bad_report = json.loads(bad_proc.stdout)
        self.assertEqual(bad_report["status"], "t9nl-js-parity-fail")
        self.assertTrue(bad_report["quantized_python_vs_js"]["pass"])
        self.assertFalse(bad_report["fp32_to_quantized_fidelity"]["pass"])
        self.assertGreaterEqual(
            bad_report["fp32_to_quantized_fidelity"]["max_abs_diff"], 0.45
        )
        self.assertLessEqual(
            bad_report["fp32_to_quantized_fidelity"]["max_abs_diff"], 0.50
        )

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
