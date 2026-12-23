#!/usr/bin/env python3
"""Verify data determinism, training determinism and exact resume equivalence."""

from __future__ import annotations

import argparse
import copy
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.common import read_json, write_json
from ned.generator import generate_and_save
from ned.splits import load_and_verify_dataset
from ned.train import train_from_config


def _metrics_core(metrics: dict) -> dict:
    cal = metrics["final_metrics"]["fp32"]
    return {
        "model_state_sha256": metrics["training"]["model_state_sha256"],
        "best_epoch": metrics["training"]["best_epoch"],
        "best_val_loss": metrics["training"]["best_val_loss"],
        "temperature": cal["temperature"],
        "threshold": cal["primary_threshold"],
        "test_metrics": cal["test"]["metrics"],
        "roc_auc": cal["test"]["roc_auc"],
        "ece": cal["test"]["ece"],
        "nll": cal["test"]["nll"],
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out-dir", type=str, default=str(ROOT / "artifacts" / "reproducibility"))
    ap.add_argument("--arch", type=str, default="char_cnn")
    ap.add_argument("--seed", type=int, default=2026)
    ap.add_argument("--scheduler", type=str, default="none")
    args = ap.parse_args()
    out = Path(args.out_dir)
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)

    # 1. Data generation determinism
    data_a = out / "data_a"
    data_b = out / "data_b"
    kw = dict(seed=args.seed, train_size=500, val_size=120, test_size=120)
    man_a = generate_and_save(str(data_a), **kw)
    man_b = generate_and_save(str(data_b), **kw)
    data_same = all(
        man_a["files"][s]["sha256"] == man_b["files"][s]["sha256"] for s in ("train", "val", "test")
    ) and man_a["audit"] == man_b["audit"]
    splits, verified = load_and_verify_dataset(data_a)
    data_report = {
        "identical": data_same,
        "file_sha256": {s: man_a["files"][s]["sha256"] for s in ("train", "val", "test")},
        "leakage_free": verified["audit"]["leakage_free"],
    }

    # 2. Two fresh runs with identical config produce identical weights and metrics
    base_cfg = copy.deepcopy(read_json(ROOT / "configs" / "smoke_cpu.json"))
    base_cfg["name"] = "repro_tiny"
    base_cfg["training"]["epochs"] = 2
    base_cfg["training"]["patience"] = 5
    base_cfg["training"]["scheduler"] = args.scheduler
    base_cfg["training"]["scheduler_t_max"] = base_cfg["training"]["epochs"]

    run_a = out / "run_a"
    run_b = out / "run_b"
    mA = train_from_config(base_cfg, arch=args.arch, data_dir=str(data_a), out_dir=str(run_a), seed_override=args.seed, verbose=False)
    mB = train_from_config(base_cfg, arch=args.arch, data_dir=str(data_a), out_dir=str(run_b), seed_override=args.seed, verbose=False)
    coreA, coreB = _metrics_core(mA), _metrics_core(mB)
    fresh_report = {
        "identical": coreA == coreB and coreA["model_state_sha256"] == coreB["model_state_sha256"],
        "run_a": coreA,
        "run_b": coreB,
    }

    # 3. Continuous 2 epochs vs 1 epoch + --resume for the second epoch
    run_cont = out / "run_cont"
    run_res = out / "run_res"
    m_cont = train_from_config(base_cfg, arch=args.arch, data_dir=str(data_a), out_dir=str(run_cont), seed_override=args.seed, verbose=False)
    cfg1 = copy.deepcopy(base_cfg)
    cfg1["training"]["epochs"] = 1
    cfg1["training"]["scheduler_t_max"] = base_cfg["training"]["scheduler_t_max"]
    train_from_config(cfg1, arch=args.arch, data_dir=str(data_a), out_dir=str(run_res), seed_override=args.seed, verbose=False)
    m_res = train_from_config(base_cfg, arch=args.arch, data_dir=str(data_a), out_dir=str(run_res), seed_override=args.seed, resume=True, verbose=False)
    cont_core, res_core = _metrics_core(m_cont), _metrics_core(m_res)
    resume_report = {
        "identical": cont_core == res_core and cont_core["model_state_sha256"] == res_core["model_state_sha256"],
        "continuous": cont_core,
        "resumed": res_core,
        "resume_state_hash_equal": cont_core["model_state_sha256"] == res_core["model_state_sha256"],
    }

    # 4. Incompatible resume is rejected
    bad_cfg = copy.deepcopy(base_cfg)
    bad_cfg["models"][args.arch]["emb_dim"] = int(bad_cfg["models"][args.arch].get("emb_dim", 24)) + 8
    rejected = False
    reject_msg = ""
    try:
        train_from_config(bad_cfg, arch=args.arch, data_dir=str(data_a), out_dir=str(run_res), seed_override=args.seed, resume=True, verbose=False)
    except RuntimeError as exc:
        rejected = True
        reject_msg = str(exc)
    guard_report = {"incompatible_resume_rejected": rejected, "message": reject_msg[:300]}

    report = {
        "arch": args.arch,
        "seed": args.seed,
        "scheduler": args.scheduler,
        "data_determinism": data_report,
        "fresh_training_determinism": fresh_report,
        "resume_equivalence": resume_report,
        "checkpoint_guard": guard_report,
    }
    write_json(out / "reproducibility_report.json", report)
    summary = {
        "data_identical": data_same,
        "fresh_identical": fresh_report["identical"],
        "resume_identical": resume_report["identical"],
        "resume_state_hash_equal": resume_report["resume_state_hash_equal"],
        "incompatible_resume_rejected": rejected,
        "model_state_sha256": cont_core["model_state_sha256"],
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    ok = all(
        [
            data_same,
            fresh_report["identical"],
            resume_report["identical"],
            rejected,
        ]
    )
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
