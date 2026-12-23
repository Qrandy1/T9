#!/usr/bin/env python3
"""Evaluate a saved checkpoint on the validation/test splits with calibration."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.calibration import calibration_report
from ned.common import write_json
from ned.export import predict_logits
from ned.features import (
    FEATURE_NAMES,
    EngineFeatureExtractor,
    apply_standardizer,
    extract_selected_matrix,
    resolve_feature_selection,
)
from ned.models import FEATURE_ARCHS, HYBRID_ARCHS, build_model
from ned.splits import load_and_verify_dataset
from ned.train import dataset_manifest_hash, slice_metrics, validate_checkpoint
from ned.vocab import VOCAB_SIZE


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--checkpoint", type=str, required=True)
    ap.add_argument("--data-dir", type=str, required=True)
    ap.add_argument("--out-dir", type=str, default="")
    args = ap.parse_args()

    ckpt = torch.load(args.checkpoint, map_location="cpu", weights_only=False)
    splits, manifest = load_and_verify_dataset(args.data_dir)
    mhash = dataset_manifest_hash(manifest)
    arch = str(ckpt.get("arch"))
    model_cfg = dict(ckpt.get("model_cfg") or {})
    validate_checkpoint(ckpt, arch=arch, model_cfg=model_cfg, manifest_hash=mhash)
    config = ckpt.get("config") or {}
    training_cfg = config.get("training") or {}
    max_len = int(config.get("max_len", 36))
    target_fpr = float(training_cfg.get("target_fpr", 0.02))
    target_fprs = tuple(sorted(training_cfg.get("target_fprs", [0.01, 0.02, 0.05])))

    needs_features = arch in FEATURE_ARCHS or arch in HYBRID_ARCHS
    feats: dict[str, torch.Tensor] = {}
    selected_names = list(FEATURE_NAMES)
    if needs_features:
        selection = model_cfg.get("feature_selection", ckpt.get("feature_selection", "all"))
        selected_names = resolve_feature_selection(selection)
        extractor = EngineFeatureExtractor()
        std = ckpt.get("feature_standardizer") or {}
        means = std.get("means")
        stds = std.get("stds")
        if means is None or stds is None:
            raise RuntimeError("checkpoint is missing feature_standardizer")
        for split in ("val", "test"):
            raw = extract_selected_matrix([r["token"] for r in splits[split]], extractor, selected_names)
            feats[split] = torch.tensor(apply_standardizer(raw, means, stds), dtype=torch.float32)
    if arch in FEATURE_ARCHS:
        model = build_model(arch, model_cfg, feature_dim=len(selected_names), vocab_size=VOCAB_SIZE)
        model.load_state_dict(ckpt["model_state"])
        model.eval()
        with torch.no_grad():
            val_logits = model(feats["val"]).cpu().numpy().astype(np.float64)
            test_logits = model(feats["test"]).cpu().numpy().astype(np.float64)
    elif arch in HYBRID_ARCHS:
        model = build_model(arch, model_cfg, feature_dim=len(selected_names), vocab_size=VOCAB_SIZE)
        model.load_state_dict(ckpt["model_state"])
        model.eval()
        val_logits = predict_logits(
            model, [r["token"] for r in splits["val"]], max_len=max_len, features=feats["val"]
        )
        test_logits = predict_logits(
            model, [r["token"] for r in splits["test"]], max_len=max_len, features=feats["test"]
        )
    else:
        model = build_model(arch, model_cfg, vocab_size=VOCAB_SIZE)
        model.load_state_dict(ckpt["model_state"])
        model.eval()
        val_logits = predict_logits(model, [r["token"] for r in splits["val"]], max_len=max_len)
        test_logits = predict_logits(model, [r["token"] for r in splits["test"]], max_len=max_len)

    val_labels = np.asarray([int(r["label"]) for r in splits["val"]], dtype=np.int64)
    test_labels = np.asarray([int(r["label"]) for r in splits["test"]], dtype=np.int64)
    cal = calibration_report(
        val_logits, val_labels, test_logits, test_labels,
        target_fprs=target_fprs, primary_target_fpr=target_fpr,
    )
    report = {
        "arch": arch,
        "checkpoint": args.checkpoint,
        "dataset_manifest_hash": mhash,
        "calibration": {
            "temperature": cal["temperature"],
            "threshold": cal["primary_threshold"],
            "target_fpr": target_fpr,
            "thresholds_by_target_fpr": cal["thresholds_by_target_fpr"],
        },
        "validation": cal["validation"],
        "test": cal["test"],
        "slices_test": slice_metrics(
            splits["test"], test_logits, cal["temperature"], cal["primary_threshold"]
        ),
    }
    if args.out_dir:
        write_json(Path(args.out_dir) / "eval_report.json", report)
    print(json.dumps({
        "arch": arch,
        "temperature": cal["temperature"],
        "threshold": cal["primary_threshold"],
        "test_metrics": cal["test"]["metrics"],
        "roc_auc": cal["test"]["roc_auc"],
        "ece": cal["test"]["ece"],
        "nll": cal["test"]["nll"],
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
