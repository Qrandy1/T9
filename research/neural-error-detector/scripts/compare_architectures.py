#!/usr/bin/env python3
"""Compare pilot CharCNN/BiGRU/Transformer/feature baselines on one fixed config."""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.common import ensure_dir, read_json, write_json
from ned.generator import generate_and_save
from ned.models import ARCHITECTURES
from ned.train import train_from_config


def _fmt(x: Any, nd: int = 4) -> str:
    if x is None:
        return "—"
    if isinstance(x, float):
        return f"{x:.{nd}f}"
    return str(x)


def _row_from_metrics(arch: str, m: dict[str, Any], wall_sec: float) -> dict[str, Any]:
    fp = m["final_metrics"]["fp32"]["test"]
    q = (m.get("quantized") or {}).get("test") if m.get("quantized") else None
    export = m.get("export") or {}
    return {
        "arch": arch,
        "parameter_count": m["model_metadata"]["parameter_count"],
        "estimated_int8_bytes": m["model_metadata"]["estimated_int8_bytes"],
        "latest_int8_export_bytes": export.get("model_bytes"),
        "target_fpr": m["calibration"]["primary_target_fpr"],
        "temperature": m["calibration"]["temperature"],
        "threshold": m["calibration"]["primary_threshold"],
        "thresholds_by_target_fpr": m["calibration"]["thresholds_by_target_fpr"],
        "best_epoch": m["training"]["best_epoch"],
        "completed_epochs": m["training"]["completed_epochs"],
        "best_val_loss": m["training"]["best_val_loss"],
        "wall_sec": round(wall_sec, 3),
        "fp32_test": {
            "precision": fp["metrics"]["precision"],
            "recall": fp["metrics"]["recall"],
            "f1": fp["metrics"]["f1"],
            "fpr": fp["metrics"]["fpr"],
            "tp": fp["metrics"]["tp"],
            "fp": fp["metrics"]["fp"],
            "tn": fp["metrics"]["tn"],
            "fn": fp["metrics"]["fn"],
            "roc_auc": fp["roc_auc"],
            "average_precision": fp["average_precision"],
            "nll": fp["nll"],
            "nll_uncalibrated": fp["nll_uncalibrated"],
            "ece": fp["ece"],
            "ece_uncalibrated": fp["ece_uncalibrated"],
            "brier": fp["brier"],
        },
        "quantized_test": (
            {
                "precision": q["metrics"]["precision"],
                "recall": q["metrics"]["recall"],
                "f1": q["metrics"]["f1"],
                "fpr": q["metrics"]["fpr"],
                "roc_auc": q["roc_auc"],
                "ece": q["ece"],
            }
            if q
            else None
        ),
        "fp32_vs_int8_max_abs_logit_diff_test": (m.get("quantized") or {}).get("max_abs_logit_diff_test"),
        "recall_at_target_fpr": {
            name: {
                "threshold": m["calibration"]["thresholds_by_target_fpr"].get(name),
                "recall": sweep["metrics"]["recall"],
                "fpr": sweep["metrics"]["fpr"],
                "precision": sweep["metrics"]["precision"],
                "f1": sweep["metrics"]["f1"],
            }
            for name, sweep in (m["final_metrics"]["fp32"].get("test_threshold_sweep") or {}).items()
        },
        "model_state_sha256": m["training"]["model_state_sha256"],
    }


def to_markdown(payload: dict[str, Any]) -> str:
    rows = payload["results"]
    lines = []
    lines.append(f"### Config `{payload['config_name']}` (seed={payload['seed']}, sizes={payload['data_sizes']})")
    lines.append("")
    lines.append(
        "| Architecture | Params | INT8 est., KiB | P | R | F1 | FPR | ROC-AUC | AP | ECE | NLL | Threshold | Best epoch | Wall, s |"
    )
    lines.append("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
    for r in rows:
        f = r["fp32_test"]
        lines.append(
            f"| `{r['arch']}` | {r['parameter_count']:,} | {r['estimated_int8_bytes']/1024:.1f} | "
            f"{_fmt(f['precision'])} | {_fmt(f['recall'])} | {_fmt(f['f1'])} | {_fmt(f['fpr'])} | "
            f"{_fmt(f['roc_auc'])} | {_fmt(f['average_precision'])} | {_fmt(f['ece'])} | {_fmt(f['nll'])} | "
            f"{_fmt(r['threshold'])} | {r['best_epoch']} | {r['wall_sec']:.1f} |"
        )
    lines.append(
        "All rows use the same generated train/validation/test split, seed, target validation FPR, batch size and epoch budget; test is evaluated once after validation-only calibration/threshold selection. "
        "The table below reports test Recall at thresholds selected on validation for target FPR 0.5%, 1% and 2% (when present in config)."
    )
    lines.append("")
    lines.append("| Architecture | R@valFPR0.5% | R@valFPR1% | R@valFPR2% | Thresholds (0.5/1/2%) |")
    lines.append("|---|---:|---:|---:|---|")
    for r in rows:
        rat = r.get("recall_at_target_fpr") or {}

        def _rec(name: str) -> str:
            return _fmt(rat[name]["recall"]) if name in rat else "—"

        th = "/".join(
            _fmt(r["thresholds_by_target_fpr"].get(name), 4) if name in r["thresholds_by_target_fpr"] else "—"
            for name in ("0.005", "0.01", "0.02")
        )
        lines.append(f"| `{r['arch']}` | {_rec('0.005')} | {_rec('0.01')} | {_rec('0.02')} | {th} |")
    return "\n".join(lines) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--config", type=str, default=str(ROOT / "configs" / "pilot_cpu.json"))
    ap.add_argument("--data-dir", type=str, default="")
    ap.add_argument("--out-root", type=str, default="")
    ap.add_argument("--arches", nargs="*", default=list(ARCHITECTURES))
    ap.add_argument("--epochs", type=int, default=None)
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--export-charcnn", action="store_true", default=True)
    args = ap.parse_args()

    config = read_json(args.config)
    cfg_name = config.get("name") or Path(args.config).stem
    data_dir = Path(args.data_dir) if args.data_dir else ROOT / "artifacts" / "data" / cfg_name
    if not (data_dir / "manifest.json").exists():
        dcfg = config.get("data") or {}
        print(f"[data] generating dataset in {data_dir}", flush=True)
        generate_and_save(
            str(data_dir),
            seed=int(args.seed if args.seed is not None else config.get("seed", 1337)),
            train_size=int(dcfg.get("train_size", 8000)),
            val_size=int(dcfg.get("val_size", 2000)),
            test_size=int(dcfg.get("test_size", 2000)),
            val_ratio=float(dcfg.get("val_ratio", 0.15)),
            test_ratio=float(dcfg.get("test_ratio", 0.15)),
        )
    out_root = Path(args.out_root) if args.out_root else ROOT / "artifacts" / "runs" / cfg_name
    ensure_dir(out_root)
    results = []
    for arch in args.arches:
        if arch not in ARCHITECTURES:
            raise SystemExit(f"unknown architecture: {arch}")
        out_dir = out_root / arch
        t0 = time.time()
        print(f"\n===== {arch} =====", flush=True)
        metrics = train_from_config(
            config,
            arch=arch,
            data_dir=str(data_dir),
            out_dir=str(out_dir),
            resume=False,
            export=bool(args.export_charcnn and arch in ("char_cnn", "hybrid_cnn_mlp")),
            epochs_override=args.epochs,
            seed_override=args.seed,
        )
        wall = time.time() - t0
        results.append(_row_from_metrics(arch, metrics, wall))
    dcfg = config.get("data") or {}
    payload = {
        "config_name": cfg_name,
        "config": str(Path(args.config)),
        "seed": int(args.seed if args.seed is not None else config.get("seed", 1337)),
        "epochs_override": args.epochs,
        "data_dir": str(data_dir),
        "data_sizes": {k: metrics["dataset"]["sizes"][k] for k in ("train", "val", "test")},
        "results": results,
    }
    write_json(out_root / "comparison.json", payload)
    md = to_markdown(payload)
    (out_root / "comparison.md").write_text(md, encoding="utf-8")
    print("\n" + md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
