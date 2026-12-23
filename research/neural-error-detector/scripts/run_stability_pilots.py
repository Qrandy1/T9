#!/usr/bin/env python3
"""Comparable CPU stability pilots for the v3 hybrid model (dropout/WD/scheduler/size)."""

from __future__ import annotations

import argparse
import copy
import json
import sys
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.common import ensure_dir, read_json, write_json
from ned.train import train_from_config

SMALL_MODEL = {
    "emb_dim": 16,
    "channels": [16, 24, 32],
    "kernels": [3, 5, 7],
    "char_dim": 32,
    "feat_dim": 32,
    "dropout": 0.2,
}

VARIANTS: list[dict[str, Any]] = [
    {"name": "baseline", "training": {}},
    {"name": "dropout_0.25", "model": {"dropout": 0.25}},
    {"name": "dropout_0.35", "model": {"dropout": 0.35}},
    {"name": "wd_0.01", "training": {"weight_decay": 0.01}},
    {"name": "wd_0.05", "training": {"weight_decay": 0.05}},
    {"name": "cosine", "training": {"scheduler": "cosine", "min_lr": 0.0002}},
    {"name": "plateau", "training": {"scheduler": "plateau", "lr_factor": 0.5, "lr_patience": 1}},
    {"name": "small_model", "model": SMALL_MODEL},
    {
        "name": "dropout0.25_wd0.01_cosine",
        "model": {"dropout": 0.25},
        "training": {"weight_decay": 0.01, "scheduler": "cosine", "min_lr": 0.0002},
    },
    {
        "name": "small_dropout0.25_wd0.01_cosine",
        "model": SMALL_MODEL,
        "training": {"weight_decay": 0.01, "scheduler": "cosine", "min_lr": 0.0002},
    },
    {"name": "patience_1", "training": {"patience": 1}},
]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--config", type=str, default=str(ROOT / "configs" / "pilot_v3_cpu.json"))
    ap.add_argument("--data-dir", type=str, default="")
    ap.add_argument("--out-root", type=str, default="")
    ap.add_argument("--epochs", type=int, default=None)
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--only", nargs="*", default=None)
    args = ap.parse_args()
    config = read_json(args.config)
    cfg_name = config.get("name") or Path(args.config).stem
    data_dir = Path(args.data_dir) if args.data_dir else ROOT / "artifacts" / "data" / cfg_name
    out_root = ensure_dir(args.out_root or (ROOT / "artifacts" / "runs" / cfg_name / "stability"))
    variants = VARIANTS if not args.only else [v for v in VARIANTS if v["name"] in set(args.only)]
    rows = []
    for variant in variants:
        cfg = copy.deepcopy(config)
        cfg["name"] = f"{cfg_name}_{variant['name']}"
        cfg["features"] = {"selection": "all"}
        cfg.setdefault("models", {}).setdefault("hybrid_cnn_mlp", {}).update(variant.get("model") or {})
        cfg.setdefault("training", {}).update(variant.get("training") or {})
        run_dir = out_root / variant["name"]
        t0 = time.time()
        print(f"\n===== stability:{variant['name']} =====", flush=True)
        metrics = train_from_config(
            cfg,
            arch="hybrid_cnn_mlp",
            data_dir=str(data_dir),
            out_dir=str(run_dir),
            resume=False,
            export=False,
            epochs_override=args.epochs,
            seed_override=args.seed,
            verbose=True,
        )
        wall = time.time() - t0
        hist = metrics["training"]["history"]
        best_ep = metrics["training"]["best_epoch"]
        best_entry = next((h for h in hist if h["epoch"] == best_ep), None)
        final_entry = hist[-1] if hist else None
        rows.append(
            {
                "variant": variant["name"],
                "overrides": {"model": variant.get("model"), "training": variant.get("training")},
                "run_dir": str(run_dir),
                "wall_sec": round(wall, 3),
                "parameter_count": metrics["model_metadata"]["parameter_count"],
                "completed_epochs": metrics["training"]["completed_epochs"],
                "best_epoch": best_ep,
                "best_val_loss": metrics["training"]["best_val_loss"],
                "train_loss_at_best": best_entry["train_loss"] if best_entry else None,
                "train_loss_final": final_entry["train_loss"] if final_entry else None,
                "val_loss_final": final_entry["val_loss"] if final_entry else None,
                "generalization_gap_final": (
                    final_entry["val_loss"] - final_entry["train_loss"] if final_entry else None
                ),
                "history": hist,
                "model_state_sha256": metrics["training"]["model_state_sha256"],
            }
        )
    payload = {
        "config_name": cfg_name,
        "data_dir": str(data_dir),
        "seed": int(args.seed if args.seed is not None else config.get("seed", 1337)),
        "rows": rows,
    }
    write_json(out_root / "stability_runs.json", payload)
    print(json.dumps({"variants": len(rows), "out_root": str(out_root)}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
