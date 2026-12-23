#!/usr/bin/env python3
"""Run the v3 ablation matrix on one fixed dataset/seed/budget."""

from __future__ import annotations

import argparse
import copy
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.common import ensure_dir, read_json, write_json
from ned.train import train_from_config

VARIANTS = [
    {"name": "feature_mlp", "arch": "feature_mlp", "selection": "all", "export": False},
    {"name": "hybrid_cnn_mlp", "arch": "hybrid_cnn_mlp", "selection": "all", "export": True},
    {
        "name": "hybrid_no_known_whole",
        "arch": "hybrid_cnn_mlp",
        "selection": "no_known_whole",
        "export": False,
    },
    {
        "name": "hybrid_no_dictionary",
        "arch": "hybrid_cnn_mlp",
        "selection": "no_dictionary",
        "export": False,
    },
    {
        "name": "dictionary_logreg",
        "arch": "feature_logreg",
        "selection": "dictionary_only",
        "export": False,
    },
]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--config", type=str, default=str(ROOT / "configs" / "pilot_v3_cpu.json"))
    ap.add_argument("--data-dir", type=str, default="")
    ap.add_argument("--out-root", type=str, default="")
    ap.add_argument("--epochs", type=int, default=None)
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--only", nargs="*", default=None)
    ap.add_argument("--no-js-parity", action="store_true")
    args = ap.parse_args()

    config = read_json(args.config)
    cfg_name = config.get("name") or Path(args.config).stem
    data_dir = Path(args.data_dir) if args.data_dir else ROOT / "artifacts" / "data" / cfg_name
    out_root = ensure_dir(args.out_root or (ROOT / "artifacts" / "runs" / cfg_name / "ablation"))
    variants = VARIANTS if not args.only else [v for v in VARIANTS if v["name"] in set(args.only)]
    if not variants:
        raise SystemExit("no variants selected")
    rows = []
    for variant in variants:
        cfg = copy.deepcopy(config)
        cfg["name"] = f"{cfg_name}_{variant['name']}"
        cfg.setdefault("features", {})["selection"] = variant["selection"]
        run_dir = out_root / variant["name"]
        t0 = time.time()
        print(f"\n===== {variant['name']} ({variant['arch']}, selection={variant['selection']}) =====", flush=True)
        metrics = train_from_config(
            cfg,
            arch=variant["arch"],
            data_dir=str(data_dir),
            out_dir=str(run_dir),
            resume=False,
            export=bool(variant["export"]),
            epochs_override=args.epochs,
            seed_override=args.seed,
            verbose=True,
        )
        wall = time.time() - t0
        if variant["export"] and not args.no_js_parity and shutil.which("node"):
            cmd = [
                "node",
                str(ROOT / "js" / "test_parity.js"),
                "--model",
                str(run_dir / "model.t9ed"),
                "--probe",
                str(run_dir / "model.t9ed.probe.json"),
                "--data-dir",
                str(ROOT.parents[1] / "data"),
                "--iters",
                "300",
                "--out",
                str(run_dir / "js_parity.json"),
            ]
            print("[js parity]", " ".join(cmd), flush=True)
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
            if res.returncode != 0:
                print(res.stdout)
                print(res.stderr)
                raise RuntimeError(f"JS parity failed for {variant['name']}")
            print(res.stdout[:800], flush=True)
        rows.append(
            {
                "variant": variant["name"],
                "arch": variant["arch"],
                "feature_selection": variant["selection"],
                "run_dir": str(run_dir),
                "wall_sec": round(wall, 3),
                "best_epoch": metrics["training"]["best_epoch"],
                "model_state_sha256": metrics["training"]["model_state_sha256"],
            }
        )
    payload = {
        "config_name": cfg_name,
        "config": str(Path(args.config)),
        "data_dir": str(data_dir),
        "seed": int(args.seed if args.seed is not None else config.get("seed", 1337)),
        "rows": rows,
    }
    write_json(out_root / "ablation_runs.json", payload)
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
