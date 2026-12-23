#!/usr/bin/env python3
"""Analyze trained runs: recall at target FPRs, OOV-only slice and failure slices."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.calibration import (
    average_precision,
    calibration_report,
    evaluate_logits,
    roc_auc,
)
from ned.common import ensure_dir, write_json
from ned.export import predict_logits, standardize_np
from ned.features import (
    FEATURE_NAMES,
    EngineFeatureExtractor,
    extract_matrix,
    feature_indices,
    resolve_feature_selection,
)
from ned.models import FEATURE_ARCHS, HYBRID_ARCHS, build_model
from ned.splits import load_and_verify_dataset
from ned.train import dataset_manifest_hash, slice_metrics, validate_checkpoint
from ned.vocab import VOCAB_SIZE

TARGETS = (0.005, 0.01, 0.02, 0.05)


def _logits_for_run(
    ckpt: dict[str, Any],
    arch: str,
    splits: dict[str, list[dict[str, Any]]],
    raw_features: dict[str, np.ndarray] | None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    model_cfg = dict(ckpt.get("model_cfg") or {})
    config = ckpt.get("config") or {}
    max_len = int(config.get("max_len", 36))
    needs_features = arch in FEATURE_ARCHS or arch in HYBRID_ARCHS
    selected_names = (
        resolve_feature_selection(
            model_cfg.get("feature_selection", ckpt.get("feature_selection", "all"))
        )
        if needs_features
        else []
    )
    feature_dim = len(selected_names) if needs_features else 0
    model = build_model(arch, model_cfg, feature_dim=feature_dim, vocab_size=VOCAB_SIZE)
    model.load_state_dict(ckpt["model_state"])
    model.eval()
    if needs_features:
        assert raw_features is not None
        std = ckpt.get("feature_standardizer") or {}
        means, stds = std["means"], std["stds"]
        cols = feature_indices(selected_names)
        feats = {
            split: torch.tensor(
                standardize_np(raw_features[split][:, cols], means, stds), dtype=torch.float32
            )
            for split in ("val", "test")
        }
    else:
        feats = {}
    if arch in FEATURE_ARCHS:
        with torch.no_grad():
            val_logits = model(feats["val"]).cpu().numpy().astype(np.float64)
            test_logits = model(feats["test"]).cpu().numpy().astype(np.float64)
    elif arch in HYBRID_ARCHS:
        val_logits = predict_logits(
            model, [r["token"] for r in splits["val"]], max_len=max_len, features=feats["val"]
        )
        test_logits = predict_logits(
            model, [r["token"] for r in splits["test"]], max_len=max_len, features=feats["test"]
        )
    else:
        val_logits = predict_logits(model, [r["token"] for r in splits["val"]], max_len=max_len)
        test_logits = predict_logits(model, [r["token"] for r in splits["test"]], max_len=max_len)
    val_labels = np.asarray([int(r["label"]) for r in splits["val"]], dtype=np.int64)
    test_labels = np.asarray([int(r["label"]) for r in splits["test"]], dtype=np.int64)
    return val_logits, val_labels, test_logits, test_labels


def analyze_runs(runs_root: str, data_dir: str) -> dict[str, Any]:
    splits, manifest = load_and_verify_dataset(data_dir)
    mhash = dataset_manifest_hash(manifest)
    extractor = EngineFeatureExtractor() if (ROOT.parents[1] / "data" / "ru_dict.txt.gz").exists() else None
    raw_features = None
    known_whole_val = None
    known_whole_test = None
    if extractor is not None:
        raw_features = {
            split: np.asarray(extract_matrix([r["token"] for r in splits[split]], extractor), dtype=np.float32)
            for split in ("val", "test")
        }
        ki = FEATURE_NAMES.index("known_whole")
        known_whole_val = raw_features["val"][:, ki]
        known_whole_test = raw_features["test"][:, ki]
    results = []
    for run_dir in sorted(Path(runs_root).iterdir()):
        best = run_dir / "best.pt"
        if not best.exists():
            continue
        ckpt = torch.load(best, map_location="cpu", weights_only=False)
        arch = str(ckpt.get("arch"))
        model_cfg = dict(ckpt.get("model_cfg") or {})
        validate_checkpoint(ckpt, arch=arch, model_cfg=model_cfg, manifest_hash=mhash)
        val_logits, val_labels, test_logits, test_labels = _logits_for_run(ckpt, arch, splits, raw_features)
        training = (ckpt.get("config") or {}).get("training") or {}
        primary_target = float(training.get("target_fpr", 0.02))
        cal = calibration_report(
            val_logits,
            val_labels,
            test_logits,
            test_labels,
            target_fprs=TARGETS,
            primary_target_fpr=primary_target,
        )
        t = float(cal["temperature"])
        thr_by_target = cal["thresholds_by_target_fpr"]
        recall_targets = {}
        for name, threshold in thr_by_target.items():
            val_ev = evaluate_logits(val_logits, val_labels, temperature=t, threshold=threshold)
            test_ev = evaluate_logits(test_logits, test_labels, temperature=t, threshold=threshold)
            recall_targets[name] = {
                "threshold": threshold,
                "val": {
                    "recall": val_ev["metrics"]["recall"],
                    "fpr": val_ev["metrics"]["fpr"],
                    "precision": val_ev["metrics"]["precision"],
                    "f1": val_ev["metrics"]["f1"],
                },
                "test": {
                    "recall": test_ev["metrics"]["recall"],
                    "fpr": test_ev["metrics"]["fpr"],
                    "precision": test_ev["metrics"]["precision"],
                    "f1": test_ev["metrics"]["f1"],
                },
            }
        primary = cal["test"]
        entry: dict[str, Any] = {
            "arch": arch,
            "feature_selection": model_cfg.get("feature_selection", "all") if needs_features else None,
            "feature_dim": len(selected_names) if needs_features else None,
            "best_epoch": int(ckpt.get("best_epoch", -1)),
            "temperature": t,
            "primary_target_fpr": primary_target,
            "primary_threshold": float(cal["primary_threshold"]),
            "test_primary_fp32": {
                "precision": primary["metrics"]["precision"],
                "recall": primary["metrics"]["recall"],
                "f1": primary["metrics"]["f1"],
                "fpr": primary["metrics"]["fpr"],
                "roc_auc": primary["roc_auc"],
                "average_precision": primary["average_precision"],
                "nll": primary["nll"],
                "ece": primary["ece"],
            },
            "recall_at_target_fpr": recall_targets,
            "slices_at_primary": slice_metrics(
                splits["test"], test_logits, t, float(cal["primary_threshold"])
            ),
        }
        if known_whole_test is not None:
            oov = known_whole_test == 0
            if int(np.sum(oov)) > 0 and len(np.unique(test_labels[oov])) == 2:
                oov_logits = test_logits[oov]
                oov_labels = test_labels[oov]
                oov_ev = evaluate_logits(
                    oov_logits, oov_labels, temperature=t, threshold=float(cal["primary_threshold"])
                )
                entry["oov_only_test_at_primary"] = {
                    "n": int(oov.sum()),
                    "positives": int(np.sum(oov_labels == 1)),
                    "negatives": int(np.sum(oov_labels == 0)),
                    "precision": oov_ev["metrics"]["precision"],
                    "recall": oov_ev["metrics"]["recall"],
                    "f1": oov_ev["metrics"]["f1"],
                    "fpr": oov_ev["metrics"]["fpr"],
                    "roc_auc": roc_auc(oov_labels, oov_logits),
                    "average_precision": average_precision(oov_labels, oov_logits),
                }
        results.append(entry)
    return {
        "runs_root": str(Path(runs_root)),
        "data_dir": str(Path(data_dir)),
        "dataset_manifest_hash": mhash,
        "generator_version": manifest.get("generator_version"),
        "results": results,
    }


def markdown_report(payload: dict[str, Any]) -> str:
    lines = [
        f"### Run analysis `{payload['runs_root']}` (generator {payload['generator_version']})",
        "",
        "| Arch | R@valFPR0.5% | R@valFPR1% | R@valFPR2% | FPR@2% | OOV n | OOV AUC | OOV R@2% | OOV FPR@2% |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for r in payload["results"]:
        rt = r["recall_at_target_fpr"]
        o = r.get("oov_only_test_at_primary") or {}
        lines.append(
            "| `{}` | {} | {} | {} | {} | {} | {} | {} | {} |".format(
                r["arch"],
                f"{rt['0.005']['test']['recall']:.4f}",
                f"{rt['0.01']['test']['recall']:.4f}",
                f"{rt['0.02']['test']['recall']:.4f}",
                f"{rt['0.02']['test']['fpr']:.4f}",
                o.get("n", "—"),
                f"{o.get('roc_auc', 0):.4f}" if o else "—",
                f"{o.get('recall', 0):.4f}" if o else "—",
                f"{o.get('fpr', 0):.4f}" if o else "—",
            )
        )
    return "\n".join(lines) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--runs-root", type=str, required=True)
    ap.add_argument("--data-dir", type=str, required=True)
    ap.add_argument("--out", type=str, default="")
    args = ap.parse_args()
    payload = analyze_runs(args.runs_root, args.data_dir)
    if args.out:
        write_json(args.out, payload)
    md = markdown_report(payload)
    print(md)
    if args.out:
        out_md = Path(args.out).with_suffix(".md")
        ensure_dir(out_md.parent)
        out_md.write_text(md, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
