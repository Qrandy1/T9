#!/usr/bin/env python3
"""Dry synthetic schedule / ETA / memory / disk planner for scalable G4 profiles.

This never reads real corpora, never trains and never writes into a checkout.
It builds deterministic synthetic token/doc arrays whose chunk density matches
the Savant `CleanDocumentChunkSampler` on the completed 2M-lexical reserve
bridge (260879 train chunks / 2M lexical = 0.1304395; all encoded docs >=2
tokens included), runs the checkout's real CleanDocumentChunkSampler, then
applies the launcher's exact G4 schedule/ETA formulas for 2/5/10/20M total
train lexical tokens.  Actual future runs recompute schedule/ETA from the
exact G2 bridge; disk input/bridge bytes are estimated using reserve ratios.
"""
from __future__ import annotations

import argparse
import gc
import importlib.util
import json
import math
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_PROFILE = HERE / "profiles" / "mixed_scalable_gtx1650_fp32.json"
REFERENCE = {
    "source": "completed 2M-lexical reserve run (aggregate ratios only; CleanDocumentChunkSampler)",
    "train_chunks_per_lexical": 260_879 / 2_000_000,
    "validation_lexical_per_train_lexical": 939_504 / 2_000_000,
    "g2_bytes_per_2m_train_lexical": 147_972_160 + 69_350_184,
    "bridge_files_bytes_per_2m_train_lexical": 11_765_528 + 5_478_759 + 1_102_412 + 11_916,
    "model_bytes": 8_705_212,
    "model_manifest_bytes": 459,
    "parity_probe_bytes": 1_638,
    "receipt_bytes": 20_000,
    "checkpoint_bytes": 138_161_899,
    "handoff_zip_bytes_est": 9_000_000,
    "measured_peak_cuda_allocated_bytes": 795_863_040,
    "measured_peak_rss_bytes": 1_849_585_664,
    "measured_peak_reserved_bytes_reference": 1_505_755_136,
    "min_free_vram_mb": 2000.0,
    "min_free_ram_mb": 1024.0,
    "recommended_free_ram_mb": 4096.0,
}


def load_launcher():
    spec = importlib.util.spec_from_file_location("g4_local_launcher", HERE / "g4_local_launcher.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def calibrated_timings(receipt_path: Path):
    r = json.loads(Path(receipt_path).read_text(encoding="utf-8"))
    m = r["training_metrics"]
    tb = m["timing_breakdown_seconds"]
    first = float(m["first_step_seconds"])
    ord_stats = tb["ordinary_steps"]
    ord_count = int(ord_stats["count"])
    ord_steady = (float(ord_stats["total_seconds"]) - first) / max(1, ord_count - 1)
    qat = tb["qat_steps"]
    val = tb["validation"]
    ck = tb["checkpoint"]
    return {
        "first_step_s": first,
        "first_step_kind": "ordinary",
        "ordinary_step_steady_s": round(ord_steady, 6),
        "qat_step_steady_s": round(float(qat["total_seconds"]) / int(qat["count"]), 6),
        "validation_event_s": round(float(val["total_seconds"]) / int(val["count"]), 6),
        "validation_batches": 16,
        "last_checkpoint_s": round(float(ck["total_seconds"]) / int(ck["count"]), 6),
        "best_checkpoint_s": round(float(ck["total_seconds"]) / int(ck["count"]), 6),
        "setup_s": 8.897821,
        "export_s": 1.182534,
        "loss_bearing_fraction": 0.735608,
        "note": "calibrated from completed reserve training timing breakdown (no corpus content)",
    }


def make_split(trainer, np, lexical_target: int, content_mask):
    """Return (chunks, docs, encoded_tokens, sampler_version) via Clean sampler.

    Each synthetic doc has one BOS + 7 or 8 lexical tokens (encoded length 8/9),
    so CleanDocumentChunkSampler emits exactly one chunk per document.  For
    target chunks N and target lexical S: n7=8N-S docs with 7 lexical tokens,
    n8=S-7N docs with 8 lexical tokens, hence 7*n7+8*n8 == S and docs == N.
    """
    sampler_cls = getattr(trainer, "CleanDocumentChunkSampler", None)
    if sampler_cls is None:
        raise RuntimeError("checkout lacks CleanDocumentChunkSampler")
    sampler_version = sampler_cls.sampler_version
    n_chunks = int(round(lexical_target * REFERENCE["train_chunks_per_lexical"]))
    n7 = 8 * n_chunks - lexical_target
    n8 = lexical_target - 7 * n_chunks
    assert n7 >= 0 and n8 >= 0 and 7 * n7 + 8 * n8 == lexical_target
    toks7 = [2, 11, 12, 13, 14, 15, 16, 17]
    toks8 = [2, 11, 12, 13, 14, 15, 16, 17, 18]
    tokens = []
    if n7:
        tokens.append(np.tile(np.asarray(toks7, dtype=np.int32), n7))
    if n8:
        tokens.append(np.tile(np.asarray(toks8, dtype=np.int32), n8))
    tokens = np.concatenate(tokens) if len(tokens) > 1 else tokens[0]
    lens = np.concatenate([np.full(n7, 8, dtype=np.int64), np.full(n8, 9, dtype=np.int64)])
    starts = np.empty(len(lens) + 1, dtype=np.int64)
    starts[0] = 0
    np.cumsum(lens, out=starts[1:])
    langs = np.zeros(len(lens), dtype=np.uint8)
    sampler = sampler_cls(tokens, starts, langs, content_mask, seq_len=32, seed=42)
    assert int(sampler.num_chunks) == n_chunks
    return int(sampler.num_chunks), int(len(lens)), int(len(tokens)), sampler_version


def disk_estimate(scale_m: int):
    factor = float(scale_m) / 2.0
    g2 = REFERENCE["g2_bytes_per_2m_train_lexical"] * factor
    bridge = REFERENCE["bridge_files_bytes_per_2m_train_lexical"] * factor
    fixed_output = (
        2 * REFERENCE["checkpoint_bytes"] + REFERENCE["model_bytes"]
        + REFERENCE["model_manifest_bytes"] + REFERENCE["parity_probe_bytes"]
        + REFERENCE["receipt_bytes"] + REFERENCE["handoff_zip_bytes_est"]
    )
    total = g2 + bridge + fixed_output
    recommended_mb = int(math.ceil((total + 1024 ** 3) / (1024 ** 3)) * 1024)
    return {
        "g2_input_jsonl_est_bytes": int(round(g2)),
        "bridge_files_est_bytes": int(round(bridge)),
        "output_checkpoints_handoff_fixed_est_bytes": int(fixed_output),
        "total_working_est_bytes": int(round(total)),
        "total_working_est_gb": round(total / 1e9, 3),
        "recommended_min_free_disk_mb_with_1gib_headroom": recommended_mb,
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--repo", required=True, help="clean checkout with Savant G4 modules (commit 2e38a632)")
    ap.add_argument("--config", default=str(DEFAULT_PROFILE))
    ap.add_argument("--torch-site", default="")
    ap.add_argument("--scales-m", default="2,5,10,20")
    ap.add_argument("--calibrated-receipt", default="",
                    help="optional completed reserve training_receipt.json for calibrated ETA")
    ap.add_argument("--out", default="")
    args = ap.parse_args(argv)

    repo = Path(args.repo).expanduser().resolve()
    profile = Path(args.config).expanduser().resolve()
    if args.torch_site:
        sys.path.insert(0, str(Path(args.torch_site).expanduser().resolve()))
    sys.path.insert(0, str(repo / "research" / "training"))
    sys.path.insert(0, str(repo / "research" / "clean-corpus-native"))
    import g4_config
    import train_clean_v2 as trainer

    cfg, config_sha = g4_config.load_config(str(profile))
    launcher = load_launcher()
    launcher.validate_profile_config(g4_config, cfg, cfg["profile"])
    t9 = trainer._load_train_module()
    import numpy as np
    content_mask = np.ones(cfg["architecture"]["ru_vocab_cap"] + cfg["architecture"]["en_vocab_cap"] + 5,
                           dtype=bool)
    default_timings = launcher.load_timings(launcher.DEFAULT_TIMINGS)
    cal_timings = calibrated_timings(Path(args.calibrated_receipt)) if args.calibrated_receipt else None

    result = {
        "schema": "t9.g4-scalable-scale-plan.v1",
        "profile": cfg["profile"],
        "config_sha256": config_sha,
        "config_path": str(profile),
        "repo_commit": __import__("subprocess").run(
            ["git", "-C", str(repo), "rev-parse", "HEAD"], capture_output=True, text=True, check=True
        ).stdout.strip(),
        "synthetic_only": True,
        "real_data_used": False,
        "reference": REFERENCE,
        "timings_default": default_timings,
        "timings_calibrated": cal_timings,
        "sampler_version": getattr(trainer.CleanDocumentChunkSampler, "sampler_version", None),
        "scales": [],
    }
    for scale_m in [int(x) for x in args.scales_m.split(",") if x.strip()]:
        t0 = time.perf_counter()
        train_lex = scale_m * 1_000_000
        val_lex = int(round(train_lex * REFERENCE["validation_lexical_per_train_lexical"]))
        ntr, ndocs, ntok, sampler_version = make_split(trainer, np, train_lex, content_mask)
        gc.collect()
        nval, nvdocs, nvtok, _ = make_split(trainer, np, val_lex, content_mask)
        gc.collect()
        schedule = launcher.simulate_schedule(cfg, ntr, nval, 32, sampler_version)
        eta_default = launcher.eta_from_schedule(schedule, default_timings)
        eta_cal = launcher.eta_from_schedule(schedule, cal_timings) if cal_timings else None
        item = {
            "scale_m_train_lexical_total": scale_m,
            "train_lexical_total": train_lex,
            "train_lexical_per_language_balanced": train_lex // 2,
            "validation_lexical_total": val_lex,
            "synthetic_train_docs": ndocs,
            "synthetic_train_encoded_tokens": ntok,
            "synthetic_validation_chunks": nval,
            "schedule": schedule,
            "eta_launcher_default": eta_default,
            "eta_calibrated_reserve": eta_cal,
            "eta_launcher_default_min": round(eta_default["remaining_seconds"] / 60.0, 2),
            "eta_calibrated_reserve_min": (
                round(eta_cal["remaining_seconds"] / 60.0, 2) if eta_cal else None
            ),
            "disk_estimate": disk_estimate(scale_m),
            "memory_estimate": {
                "scale_constant": True,
                "measured_peak_cuda_allocated_bytes": REFERENCE["measured_peak_cuda_allocated_bytes"],
                "measured_peak_rss_bytes": REFERENCE["measured_peak_rss_bytes"],
                "measured_peak_reserved_bytes_reference": REFERENCE["measured_peak_reserved_bytes_reference"],
                "min_free_vram_mb": REFERENCE["min_free_vram_mb"],
                "min_free_ram_mb": REFERENCE["min_free_ram_mb"],
                "recommended_free_ram_mb": REFERENCE["recommended_free_ram_mb"],
                "note": "model/batch memory is constant with corpus scale; check fresh preflight before run",
            },
            "synthetic_wall_s": round(time.perf_counter() - t0, 2),
        }
        result["scales"].append(item)
    text = json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")
    else:
        print(text, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
