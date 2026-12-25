#!/usr/bin/env python3
"""G4: train clean Neural V2 from verified G4 adapter inputs.

Uses the existing T9NL v1 model/loss/export contract from
scripts/train_neural_lm.py, but never imports or calls its corpus downloader,
legacy dataset builder or old cache code. Inputs come exclusively from
g2_to_v2_adapter.py output (verified hashes + receipt + train-only vocabulary).
All outputs must be outside the Git checkout.
"""
from __future__ import annotations

import argparse
import ctypes
from datetime import datetime
import hashlib
import itertools
import json
import math
import os
from pathlib import Path
import platform
import random
import re
import sys
import time

import numpy as np

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from g4_config import (  # noqa: E402
    BRIDGE_VERSION,
    CHECKPOINT_FAMILY,
    CHECKPOINT_SCHEMA_VERSION,
    DIM,
    EN_WORD,
    FFN_DIM,
    G4Error,
    HEAD_DIM,
    MAX_ATTN_WINDOW,
    PARITY_FP32_TO_QUANTIZED_TOLERANCE,
    LEGACY_G2_CONTRACT_VERSION,
    MIXED_G2_CONTRACT_VERSION,
    MIXED_G2_MODE,
    NUM_HEADS,
    NUM_LAYERS,
    REAL_TRAINING_MODES,
    ROPE_BASE,
    RU_WORD,
    SEQ_LEN,
    SYNTHETIC_TRAINING_MODES,
    SPECIAL_COUNT,
    SPECIAL_TOKENS,
    TOKEN_BOS,
    TOPIC_HIDDEN_DIM,
    canonical_bytes,
    check,
    exact_fields,
    is_hex64,
    load_config,
    sha256_bytes,
    strict_json,
)
from g2_to_v2_adapter import private_path_outside_repo, _load_train_module  # noqa: E402
import t9nl_reference as t9ref  # noqa: E402
from clean_sampler import CleanDocumentChunkSampler  # noqa: E402

NATIVE_DIR = HERE.parents[1] / "research" / "clean-corpus-native"
if str(NATIVE_DIR) not in sys.path:
    sys.path.insert(0, str(NATIVE_DIR))
import intake as native_intake  # noqa: E402

import torch  # noqa: E402

BRIDGE_FILE_NAMES = {"bridge_receipt.json", "vocab.json", "train.npz", "validation.npz"}
LAST_CKPT = "last_clean_v2.pt"
BEST_CKPT = "best_clean_v2.pt"
TRAINING_RECEIPT = "training_receipt.json"
MODEL_FILE = "neural_lm.bin.gz"
PARITY_FILE = "parity_probe.json"

BRIDGE_RECEIPT_FIELDS = {
    "schema_version", "stage", "bridge_version", "status", "profile",
    "config_sha256", "adapter_config", "architecture", "input", "sources",
    "vocab", "train", "validation", "g2_train_full", "validation_exclusions",
    "family_reconciliation", "dev_decontamination", "gates", "outputs",
    "corpus_identity_sha256",
}

OWNER_AUTH_SCHEMA_VERSION = 1
OWNER_AUTH_KIND = "owner-model-training-authorization"
OWNER_AUTH_DECISION = "owner-approved-clean-neural-v2-training"
OWNER_AUTH_SCOPE = ["model_training"]
OWNER_AUTH_FIELDS = {
    "schema_version", "authorization_kind", "decision", "profile",
    "scope", "model_training_allowed", "production_replacement_allowed",
    "distribution_allowed", "dataset_distribution_allowed",
    "weights_distribution_allowed", "approved_at_utc",
    "bridge_receipt_sha256", "g2_receipt_sha256", "g2_contract_version",
    "g2_manifest_sha256", "g2_scope_sha256", "g2_pilot_admission_sha256",
    "g2_admission_receipt_sha256", "corpus_identity_sha256",
    "validation_exclusions_sha256", "vocab_order_sha256", "config_sha256",
    "architecture_sha256",
    "training_config_sha256", "sources_sha256", "source_identities",
    "g2_train_sha256", "g2_validation_sha256",
}
UTC_RE = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\Z")


def resolve_amp_enabled(training_cfg, device_type):
    """Optional training.amp: absent = legacy AMP-on behavior; false = fp32.

    FP16 autocast/GradScaler are only active on CUDA; CPU always runs fp32.
    """
    return bool(training_cfg.get("amp", True)) and device_type == "cuda"


def _timing_stats(values):
    if not values:
        return {
            "count": 0, "total_seconds": 0.0, "mean_seconds": None,
            "min_seconds": None, "max_seconds": None,
        }
    total = float(sum(values))
    return {
        "count": len(values),
        "total_seconds": round(total, 6),
        "mean_seconds": round(total / len(values), 6),
        "min_seconds": round(min(values), 6),
        "max_seconds": round(max(values), 6),
    }


def owner_authorization_bindings(br):
    """Exact values an owner authorization must bind for this bridge/config."""
    rec = br["receipt"]
    inp = rec.get("input")
    check(isinstance(inp, dict), "G4 bridge input receipt missing")
    for key in ("g2_receipt_sha256", "g2_manifest_sha256", "g2_scope_sha256",
                "g2_pilot_admission_sha256", "g2_admission_receipt_sha256",
                "g2_train_sha256", "g2_validation_sha256"):
        check(is_hex64(inp.get(key)), f"G4 bridge input receipt missing {key}")
    check(isinstance(inp.get("g2_contract_version"), str)
          and bool(inp["g2_contract_version"]),
          "G4 bridge input receipt missing g2_contract_version")
    cfg = br["cfg"]
    source_identities = [
        {"source_id": s["source_id"], "revision": s["revision"]}
        for s in sorted(rec["sources"], key=lambda s: (s["source_id"], s["revision"]))
    ]
    return {
        "profile": cfg["profile"],
        "bridge_receipt_sha256": br["receipt_sha"],
        "g2_receipt_sha256": inp["g2_receipt_sha256"],
        "g2_contract_version": inp["g2_contract_version"],
        "g2_manifest_sha256": inp["g2_manifest_sha256"],
        "g2_scope_sha256": inp["g2_scope_sha256"],
        "g2_pilot_admission_sha256": inp["g2_pilot_admission_sha256"],
        "g2_admission_receipt_sha256": inp["g2_admission_receipt_sha256"],
        "corpus_identity_sha256": rec["corpus_identity_sha256"],
        "validation_exclusions_sha256":
            rec["validation_exclusions"]["exclusion_set_sha256"],
        "vocab_order_sha256": br["vocab_order_sha"],
        "config_sha256": br["config_sha"],
        "architecture_sha256": sha256_bytes(canonical_bytes(cfg["architecture"])),
        "training_config_sha256": sha256_bytes(canonical_bytes(cfg["training"])),
        "sources_sha256": sha256_bytes(canonical_bytes(rec["sources"])),
        "source_identities": source_identities,
        "g2_train_sha256": inp["g2_train_sha256"],
        "g2_validation_sha256": inp["g2_validation_sha256"],
    }


def load_owner_authorization(path, pinned_sha, br):
    """Load explicit real-training owner authorization pinned by external SHA."""
    if path is None or path == "" or pinned_sha is None or pinned_sha == "":
        raise G4Error(
            "real or mixed training/resume/export requires explicit "
            "--owner-authorization and --owner-authorization-sha256"
        )
    check(is_hex64(pinned_sha) and pinned_sha != "0" * 64,
          "invalid owner authorization SHA-256 pin")
    p = private_path_outside_repo(path, role="owner model-training authorization")
    check(p.is_file(), "owner authorization file not found")
    raw = native_intake.safe_read(p, 2 * 1024 * 1024)
    check(sha256_bytes(raw) == pinned_sha,
          "owner authorization SHA-256 does not match externally pinned SHA")
    obj = strict_json(raw, "owner authorization")
    check(canonical_bytes(obj) == raw,
          "owner authorization must be canonical JSON")
    exact_fields(obj, OWNER_AUTH_FIELDS, "owner authorization")
    check(type(obj["schema_version"]) is int
          and obj["schema_version"] == OWNER_AUTH_SCHEMA_VERSION,
          "owner authorization unsupported schema_version")
    check(obj["authorization_kind"] == OWNER_AUTH_KIND
          and obj["decision"] == OWNER_AUTH_DECISION,
          "owner authorization kind/decision mismatch")
    check(obj["scope"] == OWNER_AUTH_SCOPE
          and obj.get("model_training_allowed") is True,
          "owner authorization must grant exactly model_training scope")
    for key in ("production_replacement_allowed", "distribution_allowed",
                 "dataset_distribution_allowed", "weights_distribution_allowed"):
        check(obj.get(key) is False,
              f"owner authorization must deny {key}")
    check(type(obj["approved_at_utc"]) is str
          and UTC_RE.fullmatch(obj["approved_at_utc"]) is not None,
          "owner authorization approved_at_utc invalid")
    try:
        datetime.strptime(obj["approved_at_utc"], "%Y-%m-%dT%H:%M:%SZ")
    except ValueError as exc:
        raise G4Error("owner authorization approved_at_utc invalid") from exc
    expected = owner_authorization_bindings(br)
    for key in sorted(expected):
        check(obj[key] == expected[key],
              f"owner authorization binding mismatch: {key}")
    return {"sha256": pinned_sha, "authorization": obj}


def _peak_rss_bytes():
    try:
        if os.name == "nt":
            from ctypes import wintypes

            class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            counters = PROCESS_MEMORY_COUNTERS()
            counters.cb = ctypes.sizeof(PROCESS_MEMORY_COUNTERS)
            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel32.GetCurrentProcess.restype = ctypes.c_void_p
            psapi = ctypes.WinDLL("psapi", use_last_error=True)
            psapi.GetProcessMemoryInfo.argtypes = [
                ctypes.c_void_p, ctypes.POINTER(PROCESS_MEMORY_COUNTERS), wintypes.DWORD
            ]
            psapi.GetProcessMemoryInfo.restype = wintypes.BOOL
            hold = kernel32.GetCurrentProcess()
            if psapi.GetProcessMemoryInfo(hold, ctypes.byref(counters), counters.cb):
                return int(counters.PeakWorkingSetSize)
            return 0
        import resource
        return int(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss) * 1024
    except Exception:
        return 0


def _load_npz(path):
    with native_intake.safe_input(path) as f:
        z = np.load(f, allow_pickle=False)
        try:
            check(set(z.files) == {"tokens", "doc_starts", "doc_langs"},
                  "bridge npz must contain tokens/doc_starts/doc_langs")
            return {k: z[k].copy() for k in z.files}
        finally:
            z.close()


def load_bridge(bridge_dir, config_path):
    cfg, config_sha = load_config(config_path)
    bridge = private_path_outside_repo(bridge_dir, role="G4 bridge input")
    check(bridge.is_dir(), "G4 bridge input directory not found")
    with native_intake.safe_directory(bridge):
        names = set(os.listdir(bridge))
    check(names == BRIDGE_FILE_NAMES,
          "G4 bridge directory must contain exactly bridge_receipt.json, vocab.json, train.npz, validation.npz")
    raw = native_intake.safe_read(bridge / "bridge_receipt.json", 16 * 1024 * 1024)
    receipt = strict_json(raw, "G4 bridge receipt")
    exact_fields(receipt, BRIDGE_RECEIPT_FIELDS, "G4 bridge receipt")
    check(canonical_bytes(receipt) == raw, "G4 bridge receipt is not canonical")
    check(receipt["schema_version"] == 1 and receipt["stage"] == "G4"
          and receipt["bridge_version"] == BRIDGE_VERSION
          and receipt["status"] == "adapter_complete_not_trained",
          "G4 bridge receipt schema/stage/status mismatch")
    check(type(receipt["input"]) is dict
          and isinstance(receipt["sources"], list) and len(receipt["sources"]) > 0,
          "G4 bridge receipt input/sources missing")
    g2_mode = receipt["input"].get("g2_mode")
    g2_contract = receipt["input"].get("g2_contract_version")
    if g2_mode == MIXED_G2_MODE:
        check(g2_contract == MIXED_G2_CONTRACT_VERSION,
              "mixed G2 bridge contract version mismatch")
    else:
        check(g2_mode in ("real-unpc-large-pilot", "synthetic-unpc-large-pilot")
              and g2_contract == LEGACY_G2_CONTRACT_VERSION,
              "unknown or inconsistent G2 bridge mode/contract")
    check(receipt["profile"] == cfg["profile"]
          and receipt["config_sha256"] == config_sha,
          "G4 bridge receipt was made with a different config/profile")
    check(type(receipt["validation_exclusions"]) is dict
          and type(receipt["validation_exclusions"].get("applied")) is bool
          and is_hex64(receipt["validation_exclusions"].get("exclusion_set_sha256")),
          "G4 bridge receipt validation_exclusions missing/invalid")
    check(receipt["adapter_config"] == cfg["adapter"]
          and receipt["architecture"] == cfg["architecture"],
          "G4 bridge receipt config differs from adapter/trainer config")
    gates = receipt["gates"]
    check(gates.get("network_used") is False and gates.get("legacy_dataset_used") is False
          and gates.get("old_cache_used") is False
          and gates.get("validation_used_for_vocab_or_freq") is False,
          "G4 bridge receipt gates invalid")
    dev = receipt["dev_decontamination"]
    check(dev.get("closed_release_test_read") is False
          and dev.get("train_5gram_hits") == 0 and dev.get("validation_5gram_hits") == 0
          and dev.get("train_short_exact_hits") == 0 and dev.get("validation_short_exact_hits") == 0,
          "G4 bridge receipt has DEV/closed-set leakage or closure violation")
    outputs = receipt["outputs"]
    check(set(outputs) == {"vocab.json", "train.npz", "validation.npz"},
          "G4 bridge outputs inventory invalid")
    for name in ("vocab.json", "train.npz", "validation.npz"):
        ref = outputs[name]
        check(isinstance(ref, dict) and set(ref) == {"bytes", "sha256"},
              "G4 bridge output reference invalid")
        size, digest = native_intake.file_digest(bridge / name)
        check(size == ref["bytes"] and digest == ref["sha256"],
              f"G4 bridge output hash mismatch: {name}")

    vocab_raw = native_intake.safe_read(bridge / "vocab.json", 64 * 1024 * 1024)
    check(len(vocab_raw) == outputs["vocab.json"]["bytes"]
          and sha256_bytes(vocab_raw) == outputs["vocab.json"]["sha256"],
          "vocab.json changed while reading")
    vocab = strict_json(vocab_raw, "G4 vocab")
    exact_fields(
        vocab,
        ("schema_version", "bridge_version", "profile", "special_tokens", "special_count",
         "ru_count", "en_count", "vocab_size", "ru_start", "en_start",
         "vocab_order_sha256", "train_only", "train_token_id_counts", "words"),
        "G4 vocab",
    )
    check(vocab["schema_version"] == 1 and vocab["bridge_version"] == BRIDGE_VERSION
          and vocab["profile"] == cfg["profile"], "G4 vocab schema/profile mismatch")
    check(vocab["special_tokens"] == SPECIAL_TOKENS
          and vocab["special_count"] == SPECIAL_COUNT
          and vocab["ru_start"] == SPECIAL_COUNT
          and vocab["ru_count"] > 0 and vocab["en_count"] > 0
          and vocab["en_start"] == SPECIAL_COUNT + vocab["ru_count"]
          and vocab["vocab_size"] == SPECIAL_COUNT + vocab["ru_count"] + vocab["en_count"]
          and vocab["train_only"] is True,
          "G4 vocab structure/language ID separation invalid")
    words = vocab["words"]
    check(isinstance(words, list) and len(words) == vocab["vocab_size"]
          and len(set(words)) == len(words)
          and words[:SPECIAL_COUNT] == SPECIAL_TOKENS,
          "G4 vocab words invalid")
    ru_tokens = words[SPECIAL_COUNT:SPECIAL_COUNT + vocab["ru_count"]]
    en_tokens = words[SPECIAL_COUNT + vocab["ru_count"]:]
    check(all(isinstance(w, str) and w for w in ru_tokens + en_tokens),
          "G4 vocab word type invalid")
    ru_re = re.compile(RU_WORD)
    en_re = re.compile(EN_WORD)
    check(all(ru_re.fullmatch(w) for w in ru_tokens)
          and all(en_re.fullmatch(w) for w in en_tokens),
          "G4 vocab language ID blocks are not script-pure RU then EN")
    expected_vocab_hash = sha256_bytes("".join(w + "\n" for w in words).encode("utf-8"))
    check(vocab["vocab_order_sha256"] == expected_vocab_hash
          and receipt["vocab"]["vocab_order_sha256"] == expected_vocab_hash,
          "G4 vocab order hash mismatch")
    counts = vocab["train_token_id_counts"]
    check(isinstance(counts, list) and len(counts) == vocab["vocab_size"]
          and all(type(x) is int and x >= 0 for x in counts),
          "G4 vocab train counts invalid")

    train_npz = _load_npz(bridge / "train.npz")
    val_npz = _load_npz(bridge / "validation.npz")
    vocab_size = vocab["vocab_size"]
    train_meta = receipt["train"]
    val_meta = receipt["validation"]
    for split, arrays, meta in (("train", train_npz, train_meta),
                                 ("validation", val_npz, val_meta)):
        tokens = arrays["tokens"]
        starts = arrays["doc_starts"]
        langs = arrays["doc_langs"]
        check(tokens.dtype == np.int32 and tokens.ndim == 1 and len(tokens) > 0,
              f"{split} tokens invalid")
        check(starts.dtype == np.int64 and starts.ndim == 1 and starts[0] == 0
              and int(starts[-1]) == len(tokens)
              and np.all(np.diff(starts) > 0),
              f"{split} doc_starts invalid")
        check(langs.dtype == np.uint8 and langs.ndim == 1
              and len(langs) == len(starts) - 1
              and all(int(x) in (0, 1) for x in langs),
              f"{split} doc_langs invalid")
        check(int(tokens.min()) >= 0 and int(tokens.max()) < vocab_size,
              f"{split} token id outside vocab")
        check(len(langs) == meta["records"]
              and len(tokens) == meta["encoded_tokens"],
              f"{split} counts differ from adapter receipt")
        # Train/validation must have disjoint token-sequence hashes.
    train_hashes = set()
    for i in range(len(train_npz["doc_langs"])):
        a, b = int(train_npz["doc_starts"][i]), int(train_npz["doc_starts"][i + 1])
        train_hashes.add(hashlib.sha256(train_npz["tokens"][a:b].tobytes()).hexdigest())
    for i in range(len(val_npz["doc_langs"])):
        a, b = int(val_npz["doc_starts"][i]), int(val_npz["doc_starts"][i + 1])
        check(hashlib.sha256(val_npz["tokens"][a:b].tobytes()).hexdigest() not in train_hashes,
              "train/validation encoded document overlap")

    token_freq = np.asarray(counts, dtype=np.float64) + 1.0
    receipt_sha = sha256_bytes(raw)
    return {
        "cfg": cfg,
        "config_sha": config_sha,
        "bridge_dir": bridge,
        "receipt": receipt,
        "receipt_sha": receipt_sha,
        "vocab": vocab,
        "words": words,
        "ru_count": vocab["ru_count"],
        "en_count": vocab["en_count"],
        "vocab_order_sha": expected_vocab_hash,
        "train": train_npz,
        "validation": val_npz,
        "token_freq": token_freq,
    }


def expected_identity(br):
    cfg = br["cfg"]
    return sha256_bytes(canonical_bytes({
        "checkpoint_family": CHECKPOINT_FAMILY,
        "bridge_version": BRIDGE_VERSION,
        "sampler_version": CleanDocumentChunkSampler.sampler_version,
        "adapter_receipt_sha256": br["receipt_sha"],
        "corpus_identity_sha256": br["receipt"]["corpus_identity_sha256"],
        "vocab_order_sha256": br["vocab_order_sha"],
        "config_sha256": br["config_sha"],
        "profile": cfg["profile"],
        "architecture": cfg["architecture"],
        "training": cfg["training"],
    }))


def validate_checkpoint_payload(payload, br, identity):
    check(isinstance(payload, dict), "invalid checkpoint payload")
    check(payload.get("checkpoint_family") == CHECKPOINT_FAMILY
          and payload.get("checkpoint_schema_version") == CHECKPOINT_SCHEMA_VERSION
          and payload.get("bridge_version") == BRIDGE_VERSION,
          "checkpoint is not from the clean G4 V2 bridge; refusing --resume")
    check(payload.get("identity_sha256") == identity,
          "checkpoint corpus/config identity mismatch; refusing --resume from another run/model")
    check(payload.get("sampler_version") == CleanDocumentChunkSampler.sampler_version,
          "checkpoint sampler version mismatch; refusing --resume from a different sampler")
    check(payload.get("adapter_receipt_sha256") == br["receipt_sha"]
          and payload.get("corpus_identity_sha256") == br["receipt"]["corpus_identity_sha256"]
          and payload.get("vocab_order_sha256") == br["vocab_order_sha"]
          and payload.get("config_sha256") == br["config_sha"]
          and payload.get("profile") == br["cfg"]["profile"]
          and payload.get("architecture") == br["cfg"]["architecture"]
          and payload.get("training") == br["cfg"]["training"],
          "checkpoint identity fields mismatch; refusing --resume")
    for key in ("state_dict", "optimizer", "epoch", "step_in_epoch", "global_step"):
        check(key in payload, f"checkpoint missing {key}")
    return payload


def _save_checkpoint(path, model, ema, optimizer, scaler, br, identity, *,
                      epoch, step_in_epoch, global_step, qat_active, best_val_p2, device,
                      state_override=None):
    payload = {
        "checkpoint_family": CHECKPOINT_FAMILY,
        "checkpoint_schema_version": CHECKPOINT_SCHEMA_VERSION,
        "bridge_version": BRIDGE_VERSION,
        "sampler_version": CleanDocumentChunkSampler.sampler_version,
        "identity_sha256": identity,
        "adapter_receipt_sha256": br["receipt_sha"],
        "corpus_identity_sha256": br["receipt"]["corpus_identity_sha256"],
        "vocab_order_sha256": br["vocab_order_sha"],
        "config_sha256": br["config_sha"],
        "profile": br["cfg"]["profile"],
        "architecture": br["cfg"]["architecture"],
        "training": br["cfg"]["training"],
        "state_dict": (
            {k: v.detach().cpu().clone() for k, v in state_override.items()}
            if state_override is not None
            else {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        ),
        "ema_state": ema.state_dict() if ema is not None else None,
        "optimizer": optimizer.state_dict(),
        "scaler": scaler.state_dict(),
        "epoch": int(epoch),
        "step_in_epoch": int(step_in_epoch),
        "global_step": int(global_step),
        "qat_active": bool(qat_active),
        "best_val_p2": float(best_val_p2),
        "torch_rng": torch.get_rng_state(),
        "cuda_rng": torch.cuda.get_rng_state_all() if device.type == "cuda" else None,
    }
    t9 = _load_train_module()
    t9.atomic_torch_save(payload, str(path))


@torch.no_grad()
def write_parity_probe(model, words, ru_count, out_path, exported_model_path=None):
    """Write deterministic FP32 + exact dequantized-quantized Python references.

    Both references use the same JS-compatible topic-word filter (len>=3,
    excluding T9's NEURAL_TOPIC_STOPWORDS). The quantized reference is parsed
    from the actual exported bytes, not approximated from the FP32 model.
    """
    t9 = _load_train_module()
    model.eval()
    ru_words = words[SPECIAL_COUNT:SPECIAL_COUNT + ru_count]
    en_words = words[SPECIAL_COUNT + ru_count:]
    probes = []
    device = next(model.parameters()).device
    ru_map = {w: SPECIAL_COUNT + i for i, w in enumerate(ru_words)}
    en_map = {w: SPECIAL_COUNT + ru_count + i for i, w in enumerate(en_words)}
    stopwords = getattr(t9, "TOPIC_STOPWORDS", set())
    for lang, block in (("ru", ru_words), ("en", en_words)):
        usable = [w for w in block if len(w) >= 3]
        if len(usable) < 3:
            continue
        ctx_words = usable[:min(5, len(usable))]
        wmap = ru_map if lang == "ru" else en_map
        ctx_ids = [TOKEN_BOS] + [wmap[w] for w in ctx_words]
        topic_candidates = [
            w for w in usable[2:]
            if len(w) >= 4 and w not in stopwords
            and (lang != "ru" or w.replace("ё", "е") not in stopwords)
        ]
        if not topic_candidates:
            topic_candidates = [
                w for w in usable
                if len(w) >= 4 and w not in stopwords
                and (lang != "ru" or w.replace("ё", "е") not in stopwords)
            ]
        topic_words = topic_candidates[:3]
        cand_words = usable[:min(4, len(usable))]
        cand_ids = [wmap[w] for w in cand_words]
        topic_ids = [wmap[w] for w in topic_words]
        x = torch.tensor([ctx_ids], dtype=torch.long, device=device)
        if topic_ids:
            t_tensor = torch.tensor([topic_ids], dtype=torch.long, device=device)
            tm = torch.tensor([True], dtype=torch.bool, device=device)
        else:
            t_tensor = torch.zeros((1, 1), dtype=torch.long, device=device)
            tm = torch.tensor([False], dtype=torch.bool, device=device)
        T = len(ctx_ids)
        cos, sin = t9.precompute_rope(T, HEAD_DIM, device)
        mask = t9.build_banded_causal_mask(T, MAX_ATTN_WINDOW, device)
        q = model.forward_queries(x, t_tensor, tm, cos, sin, mask)[0, -1]
        scores = {}
        for cw, cid in zip(cand_words, cand_ids):
            scores[cw] = float(torch.dot(q, model.emb.weight[cid]).item()
                                 + model.vocab_bias[cid].item())
        probes.append({
            "lang": lang,
            "ctx_words": ctx_words,
            "ctx_ids": ctx_ids,
            "topic_words": topic_words,
            "topic_ids": topic_ids,
            "cands": [{"word": w, "id": i, "fp32_logit": scores[w]}
                       for w, i in zip(cand_words, cand_ids)],
        })

    quantized_summary = None
    if exported_model_path is not None:
        meta, state = t9ref.load_t9nl_gz(exported_model_path)
        check(meta["vocab_size"] == len(words)
              and meta["ru_count"] == ru_count
              and meta["en_count"] == len(words) - SPECIAL_COUNT - ru_count,
              "exported T9NL metadata differs from probe vocabulary")
        t9_q, qmodel = t9ref.build_model(meta, state)
        max_delta = 0.0
        for probe in probes:
            ref = t9ref.score_probe(meta, state, probe, t9=t9_q, model=qmodel)
            for cand in probe["cands"]:
                qlogit = ref["scores"][cand["word"]]
                cand["quantized_logit"] = qlogit
                max_delta = max(max_delta, abs(cand["fp32_logit"] - qlogit))
        quantized_summary = {
            "quantized_model_sha256": native_intake.file_digest(exported_model_path)[1],
            "fp32_to_quantized_max_abs_diff": max_delta,
            "fp32_to_quantized_tolerance": PARITY_FP32_TO_QUANTIZED_TOLERANCE,
            "fp32_to_quantized_pass": max_delta <= PARITY_FP32_TO_QUANTIZED_TOLERANCE,
        }

    out_path = Path(out_path)
    tmp = out_path.with_name(out_path.name + ".tmp")
    tmp.write_bytes(canonical_bytes({
        "schema_version": 2,
        "note": "FP32 and exact dequantized-quantized Python references for T9NL v1; "
                "both use the same JS-compatible filtered topic_ids",
        "topic_filter": "len>=3 and not T9 TOPIC_STOPWORDS (NEURAL_TOPIC_STOPWORDS)",
        "vocab_size": len(words),
        "ru_count": ru_count,
        "en_count": len(words) - SPECIAL_COUNT - ru_count,
        "fp32_to_quantized": quantized_summary,
        "probes": probes,
    }))
    os.replace(tmp, out_path)
    return {
        "probe_count": len(probes),
        **(quantized_summary or {}),
    }


def _finish_export(out, model, br, identity, metrics, *, is_real=False, owner_auth=None):
    t9 = _load_train_module()
    cfg = br["cfg"]
    model.eval()
    model.set_qat(False)
    model_path = out / MODEL_FILE
    t9.export_neural_lm(
        model, br["words"], br["ru_count"], br["en_count"], str(model_path), parity_out=None
    )
    parity_path = out / PARITY_FILE
    probe_info = write_parity_probe(
        model, br["words"], br["ru_count"], parity_path,
        exported_model_path=model_path,
    )
    probe_count = probe_info["probe_count"]
    model_size, model_sha = native_intake.file_digest(model_path)
    manifest_path = Path(str(model_path) + ".manifest.json")
    manifest_size, manifest_sha = native_intake.file_digest(manifest_path)
    parity_size, parity_sha = native_intake.file_digest(parity_path)
    receipt = {
        "schema_version": 1,
        "stage": "G4",
        "kind": "clean-neural-v2-training",
        "bridge_version": BRIDGE_VERSION,
        "status": "training-export-complete",
        "identity_sha256": identity,
        "profile": cfg["profile"],
        "g2_mode": br["receipt"]["input"]["g2_mode"],
        "precision": metrics.get("precision", "fp32"),
        "amp_enabled": bool(metrics.get("amp_enabled", False)),
        "config_sha256": br["config_sha"],
        "adapter_receipt_sha256": br["receipt_sha"],
        "corpus_identity_sha256": br["receipt"]["corpus_identity_sha256"],
        "vocab_order_sha256": br["vocab_order_sha"],
        "architecture": cfg["architecture"],
        "training_config": cfg["training"],
        "owner_model_training_authorization": {
            "required": bool(is_real),
            "verified": bool(owner_auth),
            "pinned_sha256": owner_auth["sha256"] if owner_auth else None,
            "authorization": owner_auth["authorization"] if owner_auth else None,
        },
        "adapter_receipt": br["receipt"],
        "model_output": {
            "file": MODEL_FILE,
            "bytes": model_size,
            "sha256": model_sha,
            "manifest_file": manifest_path.name,
            "manifest_bytes": manifest_size,
            "manifest_sha256": manifest_sha,
            "parity_file": PARITY_FILE,
            "parity_bytes": parity_size,
            "parity_sha256": parity_sha,
            "parity_probes": probe_count,
        },
        "parity_reference": {
            "reference_schema_version": 2,
            "fp32_reference_preserved": True,
            "quantized_reference_source": "exact_dequantization_of_exported_t9nl_bytes",
            "quantized_python_vs_js": "not_run_by_trainer; verify with check_t9nl_parity.js",
            **probe_info,
        },
        "training_metrics": metrics,
        "environment": {
            "python": platform.python_version(),
            "platform": platform.platform(),
            "torch": torch.__version__,
            "cuda_available": bool(torch.cuda.is_available()),
            "cuda_version": torch.version.cuda,
            "device": str(metrics.get("device", "")),
            "amp_enabled": bool(metrics.get("amp_enabled", False)),
            "precision": metrics.get("precision", "fp32"),
        },
        "gates": {
            "real_corpora_downloaded_by_tool": False,
            "legacy_dataset_used": False,
            "old_cache_used": False,
            "validation_used_for_vocab_or_freq": False,
            "checkpoint_family_verified": CHECKPOINT_FAMILY,
            "closed_release_test_read": False,
            "owner_model_training_authorization_required": bool(is_real),
            "owner_model_training_authorization_verified": bool(owner_auth),
            "production_replacement_allowed": False,
            "distribution_allowed": False,
            "quality_claim": False,
            "synthetic_or_smoke_quality_claim": False,
        },
    }
    body = canonical_bytes(receipt)
    tmp = out / (TRAINING_RECEIPT + ".tmp")
    with tmp.open("wb") as f:
        f.write(body)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, out / TRAINING_RECEIPT)
    return receipt


def train(bridge_dir, output_dir, config_path, *, resume=False, export_only=False,
          device_name="auto", max_steps_override=0, verbose=True,
          owner_authorization=None, owner_authorization_sha256=None):
    t9 = _load_train_module()
    br = load_bridge(bridge_dir, config_path)
    cfg = br["cfg"]
    tr = cfg["training"]
    g2_mode = br["receipt"]["input"].get("g2_mode")
    check(g2_mode in REAL_TRAINING_MODES or g2_mode in SYNTHETIC_TRAINING_MODES,
          "unknown G2 mode in G4 bridge receipt")
    is_real = g2_mode in REAL_TRAINING_MODES
    owner_auth = None
    if is_real:
        # Explicit separate owner authorization is mandatory for real and
        # mixed-corpus train, resume and export-only. Never derive it from a
        # config boolean.
        owner_auth = load_owner_authorization(
            owner_authorization, owner_authorization_sha256, br
        )
    else:
        check(owner_authorization is None and owner_authorization_sha256 is None,
              "owner authorization must not be supplied for synthetic-unpc-large-pilot; "
              "synthetic smoke stays autonomous")
    out = private_path_outside_repo(output_dir, role="training output")
    check(out.parent.is_dir(), "training output parent directory must exist")
    identity = expected_identity(br)

    if device_name == "auto":
        device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    elif device_name in ("cpu", "cuda"):
        device = torch.device(device_name)
        check(device_name != "cuda" or torch.cuda.is_available(),
              "CUDA requested but unavailable")
    else:
        raise G4Error("device must be auto, cpu or cuda")

    use_amp = resolve_amp_enabled(tr, device.type)
    precision_name = "amp_fp16" if use_amp else "fp32"

    if resume or export_only:
        check(out.is_dir() and not out.is_symlink(), "output directory must exist for --resume/--export-only")
    else:
        check(not out.exists() and not out.is_symlink(),
              "fresh training requires a new output directory")

    # Existing fresh output from another run is never silently reused.
    existing_receipt = out / TRAINING_RECEIPT
    if existing_receipt.exists():
        old = strict_json(native_intake.safe_read(existing_receipt, 32 * 1024 * 1024),
                           "existing training receipt")
        check(old.get("identity_sha256") == identity,
              "existing output belongs to another corpus/config identity")

    torch.manual_seed(int(tr["seed"]))
    np.random.seed(int(tr["seed"]))
    random.seed(int(tr["seed"]))

    model = t9.T9NeuralReranker(
        vocab_size=br["vocab"]["vocab_size"],
        dim=DIM,
        ffn_dim=FFN_DIM,
        num_layers=NUM_LAYERS,
        num_heads=NUM_HEADS,
        topic_hidden_dim=TOPIC_HIDDEN_DIM,
    ).to(device)
    with torch.no_grad():
        freq_prob = np.maximum(br["token_freq"], 1.0) / float(br["token_freq"].sum())
        init_bias = np.log(freq_prob).astype(np.float32)
        init_bias -= float(np.mean(init_bias[SPECIAL_COUNT:]))
        model.vocab_bias.copy_(torch.from_numpy(init_bias).to(device))

    ema = t9.ModelEMA(model, decay=tr["ema_decay"]) if tr["ema_decay"] > 0.0 else None
    decay_params, nodecay_params = [], []
    for name, param in model.named_parameters():
        if not param.requires_grad:
            continue
        if param.ndim < 2 or "norm" in name or "ln" in name or "bias" in name:
            nodecay_params.append(param)
        else:
            decay_params.append(param)
    optimizer = torch.optim.AdamW(
        [
            {"params": decay_params, "weight_decay": tr["weight_decay"]},
            {"params": nodecay_params, "weight_decay": 0.0},
        ],
        lr=tr["lr"], betas=(0.9, 0.98), eps=1e-8,
    )
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)
    ckpt_dir = out / "checkpoints"
    last_path = ckpt_dir / LAST_CKPT
    best_path = ckpt_dir / BEST_CKPT

    epoch = 1
    step_in_epoch = 0
    global_step = 0
    qat_active = False
    best_val_p2 = -1.0
    best_state = None
    resumed_from = None

    if resume or export_only:
        src = last_path if last_path.exists() else (best_path if export_only and best_path.exists() else None)
        check(src is not None,
              "no G4 clean V2 checkpoint found for --resume/--export-only "
              "(old last_ckpt.pt/best_model.pt are intentionally not accepted)")
        payload = torch.load(src, map_location=device, weights_only=False)
        validate_checkpoint_payload(payload, br, identity)
        model.load_state_dict(payload["state_dict"])
        if ema is not None and payload.get("ema_state") is not None:
            ema.load_state_dict(payload["ema_state"], device)
        optimizer.load_state_dict(payload["optimizer"])
        scaler.load_state_dict(payload["scaler"])
        epoch = int(payload["epoch"])
        step_in_epoch = int(payload["step_in_epoch"])
        global_step = int(payload["global_step"])
        qat_active = bool(payload.get("qat_active", False))
        best_val_p2 = float(payload.get("best_val_p2", -1.0))
        model.set_qat(qat_active)
        if payload.get("torch_rng") is not None:
            torch.set_rng_state(payload["torch_rng"].cpu())
        if device.type == "cuda" and payload.get("cuda_rng") is not None:
            try:
                torch.cuda.set_rng_state_all([s.cpu() for s in payload["cuda_rng"]])
            except Exception:
                pass
        if best_path.exists():
            bpayload = torch.load(best_path, map_location="cpu", weights_only=False)
            validate_checkpoint_payload(bpayload, br, identity)
            best_state = bpayload["state_dict"]
            best_val_p2 = max(best_val_p2, float(bpayload.get("best_val_p2", -1.0)))
        resumed_from = str(src.name)

    if export_only:
        if best_state is not None:
            model.load_state_dict(best_state)
        model.to(device)
        metrics = {
            "mode": "export-only",
            "resumed_from_checkpoint": resumed_from,
            "global_step": global_step,
            "epoch": epoch,
            "step_in_epoch": step_in_epoch,
            "device": str(device),
            "amp_enabled": bool(use_amp),
            "precision": precision_name,
        }
        receipt = _finish_export(
            out, model, br, identity, metrics, is_real=is_real, owner_auth=owner_auth
        )
        if verbose:
            print(json.dumps({
                "status": receipt["status"],
                "model_sha256": receipt["model_output"]["sha256"],
                "identity_sha256": identity,
                "export_only": True,
            }, ensure_ascii=False, sort_keys=True))
        return receipt

    if not out.exists():
        out.mkdir(mode=0o700, exist_ok=False)
    ckpt_dir.mkdir(mode=0o700, exist_ok=True)

    train_tokens = br["train"]["tokens"]
    train_doc_starts = br["train"]["doc_starts"]
    train_doc_langs = br["train"]["doc_langs"]
    val_tokens = br["validation"]["tokens"]
    val_doc_starts = br["validation"]["doc_starts"]
    val_doc_langs = br["validation"]["doc_langs"]
    words = br["words"]
    content_mask = t9.build_content_mask(words)
    sampler = CleanDocumentChunkSampler(
        train_tokens, train_doc_starts, train_doc_langs, content_mask, seq_len=SEQ_LEN,
        seed=int(tr["seed"]),
    )
    check(sampler.num_chunks > 0, "no train chunks produced (documents too short?)")
    batch_size = int(tr["batch_size"])
    grad_accum = int(tr["grad_accum_steps"])
    micro_batches = sampler.num_chunks // batch_size
    steps_per_epoch = micro_batches // grad_accum
    check(steps_per_epoch > 0,
          "not enough train chunks for one optimizer step at this batch_size/grad_accum_steps")
    total_steps = int(tr["epochs"]) * steps_per_epoch
    configured_max_steps = int(tr["max_steps"])
    if max_steps_override > 0:
        total_steps = min(total_steps, int(max_steps_override))
    elif configured_max_steps > 0:
        total_steps = min(total_steps, configured_max_steps)
    check(total_steps > 0, "zero total optimizer steps")
    warmup_steps = max(int(tr["warmup_steps_min"]),
                        int(total_steps * float(tr["warmup_fraction"])))
    qat_start_step = int(total_steps * float(tr["qat_start_fraction"]))

    p1_tab, p2_tab, p3_tab, p4_tab, p2_exact_counts = t9.build_hard_prefix_tables(
        words, br["ru_count"], br["token_freq"]
    )
    proposal = np.zeros(br["vocab"]["vocab_size"], dtype=np.float64)
    proposal[SPECIAL_COUNT:] = np.power(
        np.maximum(1.0, br["token_freq"][SPECIAL_COUNT:]), 0.75
    )
    proposal /= proposal.sum()
    proposal_cdf = torch.from_numpy(np.cumsum(proposal).astype(np.float32)).to(device)
    log_q_prob = torch.from_numpy(np.log(np.maximum(proposal, 1e-12)).astype(np.float32)).to(device)
    p1_gpu = torch.from_numpy(p1_tab).long().to(device)
    p2_gpu = torch.from_numpy(p2_tab).long().to(device)
    p3_gpu = torch.from_numpy(p3_tab).long().to(device)
    p4_gpu = torch.from_numpy(p4_tab).long().to(device)
    p2_exact_gpu = torch.from_numpy(p2_exact_counts).to(device)

    val_sampler = CleanDocumentChunkSampler(
        val_tokens, val_doc_starts, val_doc_langs, content_mask, seq_len=SEQ_LEN,
        seed=int(tr["seed"]),
    )
    val_chunks = np.arange(val_sampler.num_chunks, dtype=np.int64)
    fixed_val_batches = []
    if val_sampler.num_chunks > 0:
        fixed_val_batches = t9.build_fixed_val_batches(
            val_sampler, val_chunks, batch_size=batch_size,
            max_steps=int(tr["eval_validation_max_steps"]),
            topic_keep_prob=float(tr["topic_keep_prob"]),
            topic_mode=tr["topic_mode"], eval_seed=202601,
        )

    cos, sin = t9.precompute_rope(SEQ_LEN, HEAD_DIM, device)
    mask_full = t9.build_banded_causal_mask(SEQ_LEN, MAX_ATTN_WINDOW, device)
    short_masks = [t9.build_banded_causal_mask(SEQ_LEN, w, device) for w in (2, 3, 4, 5)]

    train_chunks = np.arange(sampler.num_chunks, dtype=np.int64)
    nominal_tokens_per_step = batch_size * grad_accum * SEQ_LEN
    step_times = []
    ordinary_step_times = []
    qat_step_times = []
    loss_bearing_per_step = []
    ordinary_loss_bearing = []
    qat_loss_bearing = []
    validation_times = []
    checkpoint_times = []
    first_step_seconds = None
    first_step_loss_bearing = None
    first_step_kind = None
    last_eta_seconds = None
    last_eval_step = -1
    last_val = None
    train_started = time.perf_counter()
    params_count = sum(p.numel() for p in model.parameters())
    if verbose:
        print(json.dumps({
            "event": "g4-train-start",
            "profile": cfg["profile"],
            "vocab_size": br["vocab"]["vocab_size"],
            "ru_count": br["ru_count"],
            "en_count": br["en_count"],
            "params": params_count,
            "device": str(device),
            "amp_enabled": bool(use_amp),
            "precision": precision_name,
            "total_steps": total_steps,
            "steps_per_epoch": steps_per_epoch,
            "batch_size": batch_size,
            "grad_accum_steps": grad_accum,
            "nominal_tokens_per_step": nominal_tokens_per_step,
            "sampler_version": CleanDocumentChunkSampler.sampler_version,
            "train_chunks": int(sampler.num_chunks),
            "validation_chunks": int(val_sampler.num_chunks),
        }, ensure_ascii=False, sort_keys=True), flush=True)

    def timed_save_checkpoint(*save_args, **save_kwargs):
        t_ck = time.perf_counter()
        try:
            return _save_checkpoint(*save_args, **save_kwargs)
        finally:
            checkpoint_times.append(time.perf_counter() - t_ck)

    def run_eval_and_save():
        nonlocal best_val_p2, best_state, last_eval_step, last_val
        if not fixed_val_batches:
            return None
        t_val = time.perf_counter()
        model.eval()
        ev_raw = t9.evaluate_model(
            model, val_sampler, val_chunks, proposal_cdf, log_q_prob,
            p1_gpu, p2_gpu, p3_gpu, p4_gpu, cos, sin, mask_full, device,
            batch_size=batch_size, k_global=min(int(tr["k_global"]), 1024),
            fixed_val_batches=fixed_val_batches, p2_exact_counts_gpu=p2_exact_gpu,
        )
        chosen_tag = "raw"
        chosen_ev = ev_raw
        chosen_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        if ema is not None:
            backup = ema.swap_in(model)
            ev_ema = t9.evaluate_model(
                model, val_sampler, val_chunks, proposal_cdf, log_q_prob,
                p1_gpu, p2_gpu, p3_gpu, p4_gpu, cos, sin, mask_full, device,
                batch_size=batch_size, k_global=min(int(tr["k_global"]), 1024),
                fixed_val_batches=fixed_val_batches, p2_exact_counts_gpu=p2_exact_gpu,
            )
            if ev_ema["val_p2_top1"] >= ev_raw["val_p2_top1"]:
                chosen_tag = "ema"
                chosen_ev = ev_ema
                chosen_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
            ema.restore(model, backup)
        val_elapsed = time.perf_counter() - t_val
        validation_times.append(val_elapsed)
        last_val = {**chosen_ev, "chosen": chosen_tag, "step": global_step,
                    "validation_seconds": round(val_elapsed, 6)}
        if verbose:
            print(json.dumps({
                "event": "g4-val",
                "step": global_step,
                "raw_p2_top1": ev_raw["val_p2_top1"],
                "raw_global": ev_raw["val_global"],
                "raw_prefix": ev_raw["val_prefix"],
                "chosen": chosen_tag,
                "p2_top1": chosen_ev["val_p2_top1"],
                "validation_seconds": round(val_elapsed, 6),
            }, ensure_ascii=False, sort_keys=True), flush=True)
        if chosen_ev["val_p2_top1"] >= best_val_p2:
            best_val_p2 = float(chosen_ev["val_p2_top1"])
            best_state = chosen_state
            next_epoch, next_step = (epoch + 1, 0) if step_in_epoch >= steps_per_epoch else (epoch, step_in_epoch)
            timed_save_checkpoint(
                best_path, model, ema, optimizer, scaler, br, identity,
                epoch=next_epoch, step_in_epoch=next_step, global_step=global_step,
                qat_active=qat_active, best_val_p2=best_val_p2, device=device,
                state_override=chosen_state,
            )
        last_eval_step = global_step
        model.train()
        return chosen_ev

    while epoch <= int(tr["epochs"]) and global_step < total_steps:
        perm = np.random.default_rng(123 + epoch).permutation(train_chunks)
        micro_offset = step_in_epoch * grad_accum
        chunk_offset = micro_offset * batch_size
        if chunk_offset + batch_size * grad_accum > len(perm):
            epoch += 1
            step_in_epoch = 0
            continue
        perm_remaining = perm[chunk_offset:]
        micro_iter = sampler.iter_prefetched(
            perm_remaining, batch_size,
            topic_keep_prob=float(tr["topic_keep_prob"]),
            topic_mode=tr["topic_mode"],
            epoch=epoch, skip_steps=micro_offset, base_seed=1000,
        )
        remaining_steps = steps_per_epoch - step_in_epoch
        for _local in range(remaining_steps):
            if global_step >= total_steps:
                break
            t_step = time.perf_counter()
            optimizer.zero_grad(set_to_none=True)
            loss_sum = 0.0
            lg_sum = 0.0
            lp_sum = 0.0
            loss_bearing_targets = 0
            next_step = global_step + 1
            if not qat_active and next_step >= qat_start_step:
                qat_active = True
                model.set_qat(True)
                if verbose:
                    print(json.dumps({"event": "g4-qat-enabled", "step": next_step}),
                          flush=True)
            if next_step <= warmup_steps:
                lr_now = float(tr["lr"]) * (next_step / float(max(1, warmup_steps)))
            else:
                prog = (next_step - warmup_steps) / float(max(1, total_steps - warmup_steps))
                lr_now = float(tr["lr"]) * (
                    0.05 + 0.95 * 0.5 * (1.0 + math.cos(math.pi * prog))
                )
            for pg in optimizer.param_groups:
                pg["lr"] = lr_now
            for micro in range(grad_accum):
                x_np, y_np, t_np, tm_np = next(micro_iter)
                loss_bearing_targets += int(
                    ((y_np != 0) & (y_np != 1) & (y_np != 2)).sum()
                )
                x = torch.from_numpy(x_np).to(device, non_blocking=True)
                y = torch.from_numpy(y_np).to(device, non_blocking=True)
                t = torch.from_numpy(t_np).to(device, non_blocking=True)
                tm = torch.from_numpy(tm_np).to(device, non_blocking=True)
                attn_mask = mask_full if (next_step % 4 != 0) else short_masks[(next_step // 4) % len(short_masks)]
                with torch.amp.autocast("cuda", dtype=torch.float16, enabled=use_amp):
                    q = model.forward_queries(x, t, tm, cos, sin, attn_mask)
                    q_flat = q.reshape(-1, model.dim)
                    y_flat = y.reshape(-1)
                    vmask = ((y_flat != 0) & (y_flat != 1) & (y_flat != 2))
                    loss, lg, lp = t9.compute_dual_loss(
                        model, q_flat, y_flat, vmask, proposal_cdf, log_q_prob,
                        p1_gpu, p2_gpu, p3_gpu, p4_gpu,
                        k_global=int(tr["k_global"]),
                    )
                scaler.scale(loss / grad_accum).backward()
                loss_sum += float(loss.item())
                lg_sum += float(lg.item())
                lp_sum += float(lp.item())
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), float(tr["grad_clip_norm"]))
            scaler.step(optimizer)
            scaler.update()
            if ema is not None:
                ema.update(model, next_step)
            global_step = next_step
            step_in_epoch += 1
            elapsed = time.perf_counter() - t_step
            step_kind = "qat" if qat_active else "ordinary"
            step_times.append(elapsed)
            loss_bearing_per_step.append(loss_bearing_targets)
            if qat_active:
                qat_step_times.append(elapsed)
                qat_loss_bearing.append(loss_bearing_targets)
            else:
                ordinary_step_times.append(elapsed)
                ordinary_loss_bearing.append(loss_bearing_targets)
            if first_step_seconds is None:
                first_step_seconds = elapsed
                first_step_loss_bearing = loss_bearing_targets
                first_step_kind = step_kind
            mean_step = sum(step_times) / len(step_times)
            mean_loss_bearing = sum(loss_bearing_per_step) / len(loss_bearing_per_step)
            measured_lb_rate = sum(loss_bearing_per_step) / max(sum(step_times), 1e-9)
            remaining_steps = max(0, total_steps - global_step)
            expected_remaining_lb = remaining_steps * mean_loss_bearing
            eta_seconds = (
                expected_remaining_lb / measured_lb_rate
                if measured_lb_rate > 0 else remaining_steps * mean_step
            )
            last_eta_seconds = eta_seconds
            if verbose and (total_steps <= 10 or global_step == 1
                             or global_step % 100 == 0 or global_step == total_steps):
                print(json.dumps({
                    "event": "g4-step",
                    "step": global_step,
                    "total_steps": total_steps,
                    "step_kind": step_kind,
                    "loss": round(loss_sum / grad_accum, 6),
                    "loss_global": round(lg_sum / grad_accum, 6),
                    "loss_prefix": round(lp_sum / grad_accum, 6),
                    "lr": round(lr_now, 8),
                    "step_seconds": round(elapsed, 6),
                    "nominal_tokens_per_step": nominal_tokens_per_step,
                    "loss_bearing_targets": loss_bearing_targets,
                    "nominal_tokens_per_second": round(nominal_tokens_per_step / max(elapsed, 1e-9), 1),
                    "loss_bearing_targets_per_second": round(loss_bearing_targets / max(elapsed, 1e-9), 1),
                    "eta_basis": "measured_loss_bearing_targets_per_second",
                    "eta_expected_remaining_loss_bearing_targets": round(expected_remaining_lb, 3),
                    "eta_measured_loss_bearing_targets_per_second": round(measured_lb_rate, 6),
                    "eta_seconds": round(eta_seconds, 6),
                    "validation_seconds_total": round(sum(validation_times), 6),
                    "checkpoint_seconds_total": round(sum(checkpoint_times), 6),
                }, ensure_ascii=False, sort_keys=True), flush=True)

            if global_step % int(tr["eval_every_steps"]) == 0 or global_step == total_steps:
                run_eval_and_save()
            if global_step % int(tr["save_every_steps"]) == 0 and global_step < total_steps:
                timed_save_checkpoint(
                    last_path, model, ema, optimizer, scaler, br, identity,
                    epoch=epoch, step_in_epoch=step_in_epoch, global_step=global_step,
                    qat_active=qat_active, best_val_p2=best_val_p2, device=device,
                )
        # End of epoch: evaluate if not just evaluated, then save next-epoch cursor.
        if global_step > 0 and global_step < total_steps and last_eval_step != global_step:
            run_eval_and_save()
        if global_step < total_steps:
            next_epoch = epoch + 1
            next_step_in_epoch = 0
        else:
            next_epoch, next_step_in_epoch = epoch, step_in_epoch
        timed_save_checkpoint(
            last_path, model, ema, optimizer, scaler, br, identity,
            epoch=next_epoch, step_in_epoch=next_step_in_epoch,
            global_step=global_step, qat_active=qat_active,
            best_val_p2=best_val_p2, device=device,
        )
        epoch = next_epoch
        step_in_epoch = next_step_in_epoch

    # Final export always comes from the best validation state (or current if no eval).
    if best_state is not None:
        model.load_state_dict(best_state)
    model.to(device)
    model.set_qat(False)
    elapsed_total = time.perf_counter() - train_started
    metrics = {
        "mode": "train",
        "resumed_from_checkpoint": resumed_from,
        "global_step": global_step,
        "epoch": epoch,
        "step_in_epoch": step_in_epoch,
        "steps_measured": len(step_times),
        "first_step_seconds": first_step_seconds,
        "mean_step_seconds": (sum(step_times) / len(step_times)) if step_times else None,
        "last_step_seconds": step_times[-1] if step_times else None,
        "total_training_seconds": elapsed_total,
        "last_logged_eta_seconds": last_eta_seconds,
        "throughput": {
            "nominal_tokens_per_step": nominal_tokens_per_step,
            "nominal_definition": "batch_size * grad_accum_steps * seq_len(32)",
            "first_step_kind": first_step_kind,
            "first_step_loss_bearing_targets": first_step_loss_bearing,
            "first_step_nominal_tokens_per_second": (
                nominal_tokens_per_step / first_step_seconds
                if first_step_seconds else None
            ),
            "first_step_loss_bearing_targets_per_second": (
                first_step_loss_bearing / first_step_seconds
                if first_step_seconds and first_step_loss_bearing is not None else None
            ),
            "measured_nominal_tokens_total": len(step_times) * nominal_tokens_per_step,
            "measured_loss_bearing_targets_total": sum(loss_bearing_per_step),
            "measured_loss_bearing_targets_per_second_mean": (
                sum(loss_bearing_per_step) / sum(step_times)
                if step_times and sum(step_times) > 0 else None
            ),
            "loss_bearing_definition": "targets with y not in {pad(0), unk(1), bos(2)}",
            "loss_bearing_targets_per_first_step": first_step_loss_bearing,
        },
        "eta": {
            "basis": "measured_loss_bearing_targets_per_second",
            "last_logged_eta_seconds": last_eta_seconds,
        },
        "timing_breakdown_seconds": {
            "ordinary_steps": {
                **_timing_stats(ordinary_step_times),
                "loss_bearing_targets_total": sum(ordinary_loss_bearing),
            },
            "qat_steps": {
                **_timing_stats(qat_step_times),
                "loss_bearing_targets_total": sum(qat_loss_bearing),
            },
            "validation": _timing_stats(validation_times),
            "checkpoint": _timing_stats(checkpoint_times),
            "training_wall": round(elapsed_total, 6),
        },
        "peak_rss_bytes": _peak_rss_bytes(),
        "cuda_max_memory_allocated_bytes": (
            int(torch.cuda.max_memory_allocated()) if device.type == "cuda" else 0
        ),
        "validation_last": last_val,
        "device": str(device),
        "amp_enabled": bool(use_amp),
        "precision": precision_name,
        "sampler_version": CleanDocumentChunkSampler.sampler_version,
        "model_parameters": params_count,
    }
    receipt = _finish_export(
        out, model, br, identity, metrics, is_real=is_real, owner_auth=owner_auth
    )
    if verbose:
        print(json.dumps({
            "status": receipt["status"],
            "model_sha256": receipt["model_output"]["sha256"],
            "manifest_sha256": receipt["model_output"]["manifest_sha256"],
            "parity_sha256": receipt["model_output"]["parity_sha256"],
            "identity_sha256": identity,
            "global_step": global_step,
            "first_step_seconds": first_step_seconds,
            "first_step_kind": first_step_kind,
            "first_step_loss_bearing_targets": first_step_loss_bearing,
            "nominal_tokens_per_step": nominal_tokens_per_step,
            "peak_rss_bytes": metrics["peak_rss_bytes"],
            "timing_breakdown_seconds": metrics["timing_breakdown_seconds"],
        }, ensure_ascii=False, sort_keys=True), flush=True)
    return receipt


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bridge-dir", required=True, help="G4 adapter output directory")
    parser.add_argument("--output-dir", required=True, help="training output directory outside Git")
    parser.add_argument("--config", required=True, help="research/training/configs/*.json")
    parser.add_argument("--resume", action="store_true",
                        help="resume only from a checkpoint with identical corpus/config identity")
    parser.add_argument("--export-only", action="store_true",
                        help="export the matching checkpoint from --output-dir")
    parser.add_argument("--device", default="auto", choices=("auto", "cpu", "cuda"))
    parser.add_argument("--max-steps", type=int, default=0,
                        help="optional override for a short run (allows CPU smoke)")
    parser.add_argument("--owner-authorization", default=None,
                        help="real-unpc-large-pilot only: canonical owner authorization JSON outside Git")
    parser.add_argument("--owner-authorization-sha256", default=None,
                        help="real-unpc-large-pilot only: externally pinned SHA-256 of the authorization bytes")
    args = parser.parse_args(argv)
    try:
        receipt = train(
            args.bridge_dir, args.output_dir, args.config,
            resume=args.resume, export_only=args.export_only,
            device_name=args.device, max_steps_override=args.max_steps,
            owner_authorization=args.owner_authorization,
            owner_authorization_sha256=args.owner_authorization_sha256,
        )
        print(json.dumps({
            "status": receipt["status"],
            "model_sha256": receipt["model_output"]["sha256"],
            "identity_sha256": receipt["identity_sha256"],
        }, ensure_ascii=False, sort_keys=True))
        return 0
    except (G4Error, OSError, ValueError, KeyError, TypeError, RuntimeError) as exc:
        msg = str(exc) if isinstance(exc, G4Error) else type(exc).__name__
        print("G4 training refused: " + msg, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
