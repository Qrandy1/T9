#!/usr/bin/env python3
"""Re-export a trained CharCNN checkpoint to INT8 T9ED and evaluate quantized accuracy."""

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

from ned.calibration import calibration_report, evaluate_logits
from ned.common import ensure_dir, write_json
from ned.export import export_charcnn_t9ed, make_probe_tokens, predict_logits
from ned.models import build_model, count_parameters, estimate_int8_size_bytes
from ned.splits import load_and_verify_dataset
from ned.train import (
    dataset_manifest_hash,
    slice_metrics,
    validate_checkpoint,
)
from ned.vocab import VOCAB_HASH, VOCAB_SIZE


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--run-dir", type=str, required=True)
    ap.add_argument("--data-dir", type=str, required=True)
    ap.add_argument("--checkpoint", type=str, default="", help="default: <run-dir>/best.pt")
    ap.add_argument("--out", type=str, default="", help="default: <run-dir>/model.t9ed")
    ap.add_argument("--target-fpr", type=float, default=None)
    ap.add_argument("--target-fprs", type=float, nargs="*", default=None)
    args = ap.parse_args()

    run_dir = Path(args.run_dir)
    ckpt_path = Path(args.checkpoint) if args.checkpoint else run_dir / "best.pt"
    out_path = Path(args.out) if args.out else run_dir / "model.t9ed"
    ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=False)
    splits, manifest = load_and_verify_dataset(args.data_dir)
    mhash = dataset_manifest_hash(manifest)
    arch = str(ckpt.get("arch"))
    model_cfg = dict(ckpt.get("model_cfg") or {})
    validate_checkpoint(ckpt, arch=arch, model_cfg=model_cfg, manifest_hash=mhash)
    if arch != "char_cnn":
        raise SystemExit("export_int8.py supports the chosen char_cnn architecture; got " + arch)

    config = ckpt.get("config") or {}
    training_cfg = config.get("training") or {}
    max_len = int(config.get("max_len", 36))
    target_fpr = float(args.target_fpr if args.target_fpr is not None else training_cfg.get("target_fpr", 0.02))
    target_fprs = tuple(sorted(args.target_fprs if args.target_fprs else training_cfg.get("target_fprs", [0.01, 0.02, 0.05])))

    model = build_model(arch, model_cfg, vocab_size=VOCAB_SIZE)
    model.load_state_dict(ckpt["model_state"])
    model.eval()

    val_tokens = [r["token"] for r in splits["val"]]
    test_tokens = [r["token"] for r in splits["test"]]
    val_labels = np.asarray([int(r["label"]) for r in splits["val"]], dtype=np.int64)
    test_labels = np.asarray([int(r["label"]) for r in splits["test"]], dtype=np.int64)
    val_logits = predict_logits(model, val_tokens, max_len=max_len)
    test_logits = predict_logits(model, test_tokens, max_len=max_len)
    cal = calibration_report(
        val_logits,
        val_labels,
        test_logits,
        test_labels,
        target_fprs=target_fprs,
        primary_target_fpr=target_fpr,
    )
    temperature = float(cal["temperature"])
    threshold = float(cal["primary_threshold"])
    probe_tokens = make_probe_tokens(splits, limit=72)
    rep = export_charcnn_t9ed(
        model,
        out_path,
        calibration={
            "temperature": temperature,
            "threshold": threshold,
            "target_fpr": target_fpr,
            "thresholds_by_target_fpr": cal["thresholds_by_target_fpr"],
        },
        probe_tokens=probe_tokens,
        max_len=max_len,
        metadata={
            "seed": int(ckpt.get("seed", 0)),
            "best_epoch": int(ckpt.get("best_epoch", -1)),
            "dataset_manifest_hash": mhash,
            "vocab_order_sha256": VOCAB_HASH,
            "parameter_count": count_parameters(model),
        },
    )
    deq = rep.pop("dequantized_model")
    q_val_logits = predict_logits(deq, val_tokens, max_len=max_len)
    q_test_logits = predict_logits(deq, test_tokens, max_len=max_len)
    # Deployment uses the FP32-calibrated temperature/threshold that were
    # embedded into model.t9ed; do not re-tune on test or on quantized val.
    q_test_eval = evaluate_logits(q_test_logits, test_labels, temperature=temperature, threshold=threshold)
    report = {
        "checkpoint": str(ckpt_path),
        "out_model": str(out_path),
        "model_cfg": model_cfg,
        "max_len": max_len,
        "parameter_count": count_parameters(model),
        "estimated_int8_bytes": estimate_int8_size_bytes(model),
        "calibration": {
            "temperature": temperature,
            "threshold": threshold,
            "target_fpr": target_fpr,
            "thresholds_by_target_fpr": cal["thresholds_by_target_fpr"],
        },
        "export": rep,
        "fp32_test": cal["test"],
        "quantized_test": q_test_eval,
        "quantized_test_slices": slice_metrics(splits["test"], q_test_logits, temperature, threshold),
        "max_abs_logit_diff_test": float(np.max(np.abs(q_test_logits - test_logits))) if len(test_logits) else 0.0,
        "mean_abs_logit_diff_test": float(np.mean(np.abs(q_test_logits - test_logits))) if len(test_logits) else 0.0,
    }
    ensure_dir(run_dir)
    write_json(run_dir / "export_report.json", report)
    write_json(
        run_dir / "calibration.json",
        {
            "temperature": temperature,
            "threshold": threshold,
            "target_fpr": target_fpr,
            "thresholds_by_target_fpr": cal["thresholds_by_target_fpr"],
            "seed": int(ckpt.get("seed", 0)),
            "arch": arch,
            "dataset_manifest_hash": mhash,
        },
    )
    print(json.dumps({k: v for k, v in report.items() if k not in ("fp32_test", "quantized_test", "quantized_test_slices")}, ensure_ascii=False, indent=2))
    print(
        "quantized test:",
        json.dumps(q_test_eval["metrics"], ensure_ascii=False),
        "ECE",
        round(q_test_eval["ece"], 4),
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
