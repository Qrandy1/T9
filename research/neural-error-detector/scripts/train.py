#!/usr/bin/env python3
"""Train one Neural Error Detector architecture with checkpoints/early stopping."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.common import read_json
from ned.generator import generate_and_save
from ned.models import ARCHITECTURES
from ned.train import train_from_config


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--config", type=str, default=str(ROOT / "configs" / "smoke_cpu.json"))
    ap.add_argument("--arch", type=str, default="char_cnn", choices=list(ARCHITECTURES))
    ap.add_argument("--data-dir", type=str, default="")
    ap.add_argument("--out-dir", type=str, default="")
    ap.add_argument("--no-auto-data", action="store_true", help="fail if data manifest is missing")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--export", action="store_true", help="export INT8 T9ED (char_cnn)")
    ap.add_argument("--epochs", type=int, default=None)
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--device", type=str, default=None, help="auto|cpu|cuda")
    args = ap.parse_args()

    config = read_json(args.config)
    cfg_name = config.get("name") or Path(args.config).stem
    data_dir = Path(args.data_dir) if args.data_dir else ROOT / "artifacts" / "data" / cfg_name
    out_dir = Path(args.out_dir) if args.out_dir else ROOT / "artifacts" / "runs" / cfg_name / args.arch
    if not (data_dir / "manifest.json").exists():
        if args.no_auto_data:
            raise FileNotFoundError(f"dataset manifest missing: {data_dir / 'manifest.json'}")
        dcfg = config.get("data") or {}
        print(f"[data] generating dataset in {data_dir} from config {cfg_name}", flush=True)
        generate_and_save(
            str(data_dir),
            seed=int(args.seed if args.seed is not None else config.get("seed", 1337)),
            train_size=int(dcfg.get("train_size", 8000)),
            val_size=int(dcfg.get("val_size", 2000)),
            test_size=int(dcfg.get("test_size", 2000)),
            val_ratio=float(dcfg.get("val_ratio", 0.15)),
            test_ratio=float(dcfg.get("test_ratio", 0.15)),
        )

    metrics = train_from_config(
        config,
        arch=args.arch,
        data_dir=str(data_dir),
        out_dir=str(out_dir),
        resume=args.resume,
        export=args.export,
        epochs_override=args.epochs,
        seed_override=args.seed,
        device=(None if args.device in (None, "", "auto") else args.device),
    )
    cal = metrics["final_metrics"]["fp32"]["test"]
    summary = {
        "arch": args.arch,
        "out_dir": str(out_dir),
        "best_epoch": metrics["training"]["best_epoch"],
        "test": cal["metrics"],
        "roc_auc": cal["roc_auc"],
        "ece": cal["ece"],
        "model_bytes_int8_estimate": metrics["model_metadata"]["estimated_int8_bytes"],
        "exported_bytes": (metrics.get("export") or {}).get("model_bytes"),
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
