#!/usr/bin/env python3
"""Measure single-word CPU inference latency for trained checkpoints."""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from pathlib import Path

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.common import read_json, write_json
from ned.export import predict_logits
from ned.features import (
    FEATURE_NAMES,
    EngineFeatureExtractor,
    apply_standardizer,
    extract_matrix,
    feature_indices,
    resolve_feature_selection,
)
from ned.models import FEATURE_ARCHS, HYBRID_ARCHS, build_model
from ned.splits import load_and_verify_dataset, read_jsonl
from ned.vocab import VOCAB_SIZE, encode


def pct(sorted_vals: list[float], p: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, int(np.ceil((p / 100.0) * len(sorted_vals))) - 1))
    return float(sorted_vals[idx])


def measure_run(run_dir: Path, data_dir: Path, iters: int = 200) -> dict:
    ckpt = torch.load(run_dir / "best.pt", map_location="cpu", weights_only=False)
    arch = str(ckpt["arch"])
    model_cfg = dict(ckpt.get("model_cfg") or {})
    config = ckpt.get("config") or {}
    max_len = int(config.get("max_len", 36))
    splits, _manifest = load_and_verify_dataset(data_dir)
    tokens = [r["token"] for r in splits["test"]]
    if len(tokens) > 64:
        step = max(1, len(tokens) // 64)
        tokens = tokens[::step][:64]
    tokens = tokens or ["привет", "hello"]

    needs_features = arch in FEATURE_ARCHS or arch in HYBRID_ARCHS
    if needs_features:
        selection = model_cfg.get("feature_selection", ckpt.get("feature_selection", "all"))
        selected_names = resolve_feature_selection(selection)
        cols = feature_indices(selected_names)
        extractor = EngineFeatureExtractor()
        model = build_model(
            arch,
            model_cfg,
            feature_dim=len(selected_names),
            vocab_size=VOCAB_SIZE,
        )
        model.load_state_dict(ckpt["model_state"])
        model.eval()
        std = ckpt.get("feature_standardizer") or {}
        means, stds = std["means"], std["stds"]
        # warmup
        for i in range(10):
            tok = tokens[i % len(tokens)]
            full = extractor.extract(tok)
            raw = [[full[j] for j in cols]]
            xf = torch.tensor(apply_standardizer(raw, means, stds), dtype=torch.float32)
            with torch.no_grad():
                if arch in HYBRID_ARCHS:
                    ids = torch.tensor([encode(tok, max_len=max_len)], dtype=torch.long)
                    model(ids, xf)
                else:
                    model(xf)
        ext_times: list[float] = []
        total_times: list[float] = []
        fwd_times: list[float] = []
        for i in range(iters):
            tok = tokens[i % len(tokens)]
            t0 = time.perf_counter()
            full = extractor.extract(tok)
            raw = [[full[j] for j in cols]]
            t1 = time.perf_counter()
            xf = torch.tensor(apply_standardizer(raw, means, stds), dtype=torch.float32)
            with torch.no_grad():
                if arch in HYBRID_ARCHS:
                    ids = torch.tensor([encode(tok, max_len=max_len)], dtype=torch.long)
                    model(ids, xf)
                else:
                    model(xf)
            t2 = time.perf_counter()
            ext_times.append((t1 - t0) * 1000.0)
            fwd_times.append((t2 - t1) * 1000.0)
            total_times.append((t2 - t0) * 1000.0)
        ext_times.sort(); fwd_times.sort(); total_times.sort()
        return {
            "arch": arch,
            "parameter_count": sum(p.numel() for p in model.parameters()),
            "iters": iters,
            "threads": torch.get_num_threads(),
            "end_to_end_ms": {
                "p50": pct(total_times, 50),
                "p95": pct(total_times, 95),
                "mean": float(np.mean(total_times)),
            },
            "feature_extract_ms": {"p50": pct(ext_times, 50), "p95": pct(ext_times, 95)},
            "model_forward_ms": {"p50": pct(fwd_times, 50), "p95": pct(fwd_times, 95)},
        }

    model = build_model(arch, model_cfg, vocab_size=VOCAB_SIZE)
    model.load_state_dict(ckpt["model_state"])
    model.eval()
    for i in range(20):
        tok = tokens[i % len(tokens)]
        ids = torch.tensor([encode(tok, max_len=max_len)], dtype=torch.long)
        with torch.no_grad():
            model(ids)
    total: list[float] = []
    forward: list[float] = []
    for i in range(iters):
        tok = tokens[i % len(tokens)]
        t0 = time.perf_counter()
        ids = torch.tensor([encode(tok, max_len=max_len)], dtype=torch.long)
        t1 = time.perf_counter()
        with torch.no_grad():
            model(ids)
        t2 = time.perf_counter()
        total.append((t2 - t0) * 1000.0)
        forward.append((t2 - t1) * 1000.0)
    total.sort(); forward.sort()
    return {
        "arch": arch,
        "parameter_count": sum(p.numel() for p in model.parameters()),
        "iters": iters,
        "threads": torch.get_num_threads(),
        "end_to_end_ms": {"p50": pct(total, 50), "p95": pct(total, 95), "mean": float(np.mean(total))},
        "model_forward_ms": {"p50": pct(forward, 50), "p95": pct(forward, 95)},
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--run-dir", type=str, default="")
    ap.add_argument("--runs-root", type=str, default="", help="measure every subdirectory with best.pt")
    ap.add_argument("--data-dir", type=str, required=True)
    ap.add_argument("--iters", type=int, default=200)
    ap.add_argument("--threads", type=int, default=1)
    ap.add_argument("--out", type=str, default="")
    args = ap.parse_args()
    torch.set_num_threads(max(1, int(args.threads)))
    runs: list[Path] = []
    if args.run_dir:
        runs.append(Path(args.run_dir))
    if args.runs_root:
        for p in sorted(Path(args.runs_root).iterdir()):
            if (p / "best.pt").exists():
                runs.append(p)
    if not runs:
        raise SystemExit("no run directories specified")
    reports = []
    for run in runs:
        rep = measure_run(run, Path(args.data_dir), iters=args.iters)
        rep["run_dir"] = str(run)
        reports.append(rep)
        print(json.dumps(rep, ensure_ascii=False), flush=True)
    if args.out:
        write_json(args.out, {"threads": args.threads, "results": reports})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
