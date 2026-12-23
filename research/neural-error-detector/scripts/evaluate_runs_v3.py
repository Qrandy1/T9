#!/usr/bin/env python3
"""Honest run evaluation: validation-only thresholds, test metrics, OOV and sizes."""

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
    binary_metrics,
    evaluate_logits,
    expected_calibration_error,
    fit_temperature,
    roc_auc,
    sigmoid,
    threshold_for_target_fpr,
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
from ned.models import FEATURE_ARCHS, HYBRID_ARCHS, build_model, count_parameters
from ned.splits import load_and_verify_dataset
from ned.train import dataset_manifest_hash, slice_metrics, validate_checkpoint
from ned.vocab import VOCAB_SIZE

TARGETS = (0.005, 0.01, 0.02, 0.05)


def _logits_for_checkpoint(
    ckpt: dict[str, Any],
    splits: dict[str, list[dict[str, Any]]],
    raw_full: dict[str, np.ndarray],
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    arch = str(ckpt.get("arch"))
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
    model = build_model(
        arch,
        model_cfg,
        feature_dim=len(selected_names) if needs_features else 0,
        vocab_size=VOCAB_SIZE,
    )
    model.load_state_dict(ckpt["model_state"])
    model.eval()
    feats: dict[str, np.ndarray] = {}
    if needs_features:
        std = ckpt.get("feature_standardizer") or {}
        means, stds = std["means"], std["stds"]
        cols = feature_indices(selected_names)
        for split in ("val", "test"):
            feats[split] = standardize_np(raw_full[split][:, cols], means, stds)
    if arch in FEATURE_ARCHS:
        outs = {}
        for split in ("val", "test"):
            with torch.no_grad():
                logits = []
                x_all = torch.tensor(feats[split], dtype=torch.float32)
                for start in range(0, len(x_all), 512):
                    logits.append(model(x_all[start : start + 512]).cpu().numpy().astype(np.float64))
                outs[split] = np.concatenate(logits) if logits else np.zeros(0)
        val_logits, test_logits = outs["val"], outs["test"]
    elif arch in HYBRID_ARCHS:
        val_logits = predict_logits(
            model,
            [r["token"] for r in splits["val"]],
            max_len=max_len,
            features=feats["val"],
        )
        test_logits = predict_logits(
            model,
            [r["token"] for r in splits["test"]],
            max_len=max_len,
            features=feats["test"],
        )
    else:
        val_logits = predict_logits(model, [r["token"] for r in splits["val"]], max_len=max_len)
        test_logits = predict_logits(model, [r["token"] for r in splits["test"]], max_len=max_len)
    val_labels = np.asarray([int(r["label"]) for r in splits["val"]], dtype=np.int64)
    test_labels = np.asarray([int(r["label"]) for r in splits["test"]], dtype=np.int64)
    return val_logits, val_labels, test_logits, test_labels


def _metrics_at(labels: np.ndarray, logits: np.ndarray, temperature: float, threshold: float) -> dict[str, Any]:
    probs = sigmoid(logits / temperature)
    m = binary_metrics(labels, probs, threshold)
    return {
        "threshold": float(threshold),
        "precision": m["precision"],
        "recall": m["recall"],
        "f1": m["f1"],
        "fpr": m["fpr"],
        "tp": m["tp"],
        "fp": m["fp"],
        "tn": m["tn"],
        "fn": m["fn"],
        "roc_auc": roc_auc(labels, probs),
        "pr_auc": average_precision(labels, probs),
        "ece": expected_calibration_error(labels, probs),
    }


def evaluate_run(
    run_dir: Path,
    splits: dict[str, list[dict[str, Any]]],
    manifest_hash: str,
    raw_full: dict[str, np.ndarray],
    known_whole: dict[str, np.ndarray],
) -> dict[str, Any]:
    ckpt = torch.load(run_dir / "best.pt", map_location="cpu", weights_only=False)
    arch = str(ckpt.get("arch"))
    model_cfg = dict(ckpt.get("model_cfg") or {})
    validate_checkpoint(ckpt, arch=arch, model_cfg=model_cfg, manifest_hash=manifest_hash)
    val_logits, val_labels, test_logits, test_labels = _logits_for_checkpoint(ckpt, splits, raw_full)
    temperature = float(fit_temperature(val_logits, val_labels))
    val_probs = sigmoid(val_logits / temperature)
    thresholds = {
        f"{tf:g}": threshold_for_target_fpr(val_labels, val_probs, tf) for tf in TARGETS
    }
    training = (ckpt.get("config") or {}).get("training") or {}
    primary_target = float(training.get("target_fpr", 0.02))
    primary_key = f"{primary_target:g}"
    if primary_key not in thresholds:
        thresholds[primary_key] = threshold_for_target_fpr(val_labels, val_probs, primary_target)
    primary_threshold = thresholds[primary_key]

    # Overall metrics independent of threshold.
    overall = evaluate_logits(test_logits, test_labels, temperature=temperature, threshold=primary_threshold)
    oov_mask = known_whole["test"] < 0.5
    oov_labels = test_labels[oov_mask]
    oov_logits = test_logits[oov_mask]

    by_target: dict[str, Any] = {}
    for key, threshold in thresholds.items():
        by_target[key] = {
            "threshold_selected_on_validation": threshold,
            "validation": _metrics_at(val_labels, val_logits, temperature, threshold),
            "test": _metrics_at(test_labels, test_logits, temperature, threshold),
        }
        if len(oov_labels) and len(np.unique(oov_labels)) == 2:
            by_target[key]["oov_only_test"] = _metrics_at(
                oov_labels, oov_logits, temperature, threshold
            )

    slice_payload = slice_metrics(splits["test"], test_logits, temperature, primary_threshold)
    metrics_file = run_dir / "metrics.json"
    metrics = json.loads(metrics_file.read_text(encoding="utf-8")) if metrics_file.exists() else {}
    export_bytes = None
    export_sha = None
    model_t9ed = run_dir / "model.t9ed"
    if model_t9ed.exists():
        export_bytes = model_t9ed.stat().st_size
        report = run_dir / "export_report.json"
        if report.exists():
            export_sha = json.loads(report.read_text(encoding="utf-8")).get("export", {}).get("model_sha256")
        elif metrics.get("export"):
            export_sha = metrics["export"].get("model_sha256")
    js_path = run_dir / "js_parity.json"
    js_info = None
    if js_path.exists():
        j = json.loads(js_path.read_text(encoding="utf-8"))
        js_info = {
            "load_ms": j.get("load_ms"),
            "feature_index_build_ms": j.get("feature_index_build_ms"),
            "max_abs_feature_diff_js_vs_python": j.get("max_abs_feature_diff_js_vs_python"),
            "max_abs_logit_diff_js_vs_python": j.get("max_abs_logit_diff_js_vs_python"),
            "mismatches_over_1e-3": j.get("mismatches_over_1e-3"),
            "feature_mismatches_over_1e-4": j.get("feature_mismatches_over_1e-4"),
            "latency_ms_per_word": j.get("latency_ms_per_word"),
        }
    return {
        "run_dir": str(run_dir),
        "arch": arch,
        "feature_selection": model_cfg.get("feature_selection", "all") if (arch in FEATURE_ARCHS or arch in HYBRID_ARCHS) else None,
        "feature_dim": len(ckpt.get("feature_names") or []) or None,
        "best_epoch": int(ckpt.get("best_epoch", -1)),
        "completed_epochs": len((metrics.get("training") or {}).get("history") or ckpt.get("history") or []),
        "temperature": temperature,
        "primary_target_fpr": primary_target,
        "primary_threshold": primary_threshold,
        "parameter_count": count_parameters(build_model(arch, model_cfg, feature_dim=len(ckpt.get("feature_names") or []) if (arch in FEATURE_ARCHS or arch in HYBRID_ARCHS) else 0, vocab_size=VOCAB_SIZE)),
        "model_size": {
            "parameter_count": model_cfg.get("_parameter_count")
            or (metrics.get("model_metadata") or {}).get("parameter_count"),
            "estimated_int8_bytes": (metrics.get("model_metadata") or {}).get("estimated_int8_bytes"),
            "exported_t9ed_bytes": export_bytes,
            "exported_t9ed_sha256": export_sha,
        },
        "overall_test": {
            "roc_auc": overall["roc_auc"],
            "average_precision": overall["average_precision"],
            "nll": overall["nll"],
            "brier": overall["brier"],
            "ece": overall["ece"],
        },
        "thresholds_by_target_fpr": by_target,
        "primary_test": _metrics_at(test_labels, test_logits, temperature, primary_threshold),
        "oov_only_test": {
            "n": int(oov_mask.sum()),
            "positives": int(np.sum(oov_labels == 1)),
            "negatives": int(np.sum(oov_labels == 0)),
            "roc_auc": roc_auc(oov_labels, oov_logits) if len(oov_labels) else None,
            "average_precision": average_precision(oov_labels, oov_logits) if len(oov_labels) else None,
            "at_primary": _metrics_at(oov_labels, oov_logits, temperature, primary_threshold) if len(oov_labels) else None,
        },
        "slices_test_at_primary": slice_payload,
        "js": js_info,
    }


def to_markdown(payload: dict[str, Any]) -> str:
    lines = [
        f"### Run evaluation (data={payload['data_dir']}, generator={payload['generator_version']})",
        "",
        "| Run | Arch | Features | P | R | F1 | FPR(target) | ROC-AUC | PR-AUC | ECE | Params | INT8 bytes |",
        "|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for r in payload["results"]:
        p = r["primary_test"]
        lines.append(
            f"| `{Path(r['run_dir']).name}` | `{r['arch']}` | {r['feature_selection'] or 'char'} "
            f"({r['feature_dim'] or '-'}) | {p['precision']:.4f} | {p['recall']:.4f} | {p['f1']:.4f} | "
            f"{p['fpr']:.4f} ({r['primary_target_fpr']:.3f}) | {r['overall_test']['roc_auc']:.4f} | "
            f"{r['overall_test']['average_precision']:.4f} | {r['overall_test']['ece']:.4f} | "
            f"{r['parameter_count']:,} | {r['model_size']['exported_t9ed_bytes'] or r['model_size']['estimated_int8_bytes'] or '-'} |"
        )
    lines += [
        "",
        "Thresholds are selected on validation only; FPR shown is measured on test.",
        "",
        "| Run | Target FPR | Threshold | Val FPR | Test R | Test P | Test F1 | Test FPR | OOV R | OOV FPR |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for r in payload["results"]:
        for key in ("0.005", "0.01", "0.02", "0.05"):
            if key not in r["thresholds_by_target_fpr"]:
                continue
            b = r["thresholds_by_target_fpr"][key]
            o = b.get("oov_only_test") or {}
            lines.append(
                f"| `{Path(r['run_dir']).name}` | {key} | {b['threshold_selected_on_validation']:.4f} | "
                f"{b['validation']['fpr']:.4f} | {b['test']['recall']:.4f} | {b['test']['precision']:.4f} | "
                f"{b['test']['f1']:.4f} | {b['test']['fpr']:.4f} | {o.get('recall', 0):.4f} | {o.get('fpr', 0):.4f} |"
            )
    lines += [
        "",
        "| Run | OOV n | OOV ROC-AUC | OOV PR-AUC | JS p50 ms | JS p95 ms | JS max logit diff | JS index build ms |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for r in payload["results"]:
        o = r["oov_only_test"]
        j = r.get("js") or {}
        lat = j.get("latency_ms_per_word") or {}
        lines.append(
            f"| `{Path(r['run_dir']).name}` | {o['n']} | {o.get('roc_auc') or 0:.4f} | "
            f"{o.get('average_precision') or 0:.4f} | {lat.get('p50', 0):.3f} | {lat.get('p95', 0):.3f} | "
            f"{j.get('max_abs_logit_diff_js_vs_python', 0):.2e} | {j.get('feature_index_build_ms', 0):.1f} |"
        )
    return "\n".join(lines) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--runs-root", type=str, required=True)
    ap.add_argument("--data-dir", type=str, required=True)
    ap.add_argument("--out", type=str, default="")
    args = ap.parse_args()
    splits, manifest = load_and_verify_dataset(args.data_dir)
    mhash = dataset_manifest_hash(manifest)
    extractor = EngineFeatureExtractor()
    raw_full = {
        split: np.asarray(extract_matrix([r["token"] for r in splits[split]], extractor), dtype=np.float32)
        for split in ("val", "test")
    }
    ki = FEATURE_NAMES.index("known_whole")
    known_whole = {split: raw_full[split][:, ki] for split in ("val", "test")}
    results = []
    for run_dir in sorted(Path(args.runs_root).iterdir()):
        if not (run_dir / "best.pt").exists():
            continue
        results.append(evaluate_run(run_dir, splits, mhash, raw_full, known_whole))
    payload = {
        "runs_root": str(Path(args.runs_root)),
        "data_dir": str(Path(args.data_dir)),
        "dataset_manifest_hash": mhash,
        "generator_version": manifest.get("generator_version"),
        "results": results,
    }
    md = to_markdown(payload)
    print(md)
    if args.out:
        write_json(args.out, payload)
        Path(args.out).with_suffix(".md").write_text(md, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
