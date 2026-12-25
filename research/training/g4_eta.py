#!/usr/bin/env python3
"""Schedule-aware ETA for the G4 clean Neural V2 trainer.

Uses the real G4 schedule (trainer.train lines around 764-1049):
  steps_per_epoch = (num_chunks // batch_size) // grad_accum_steps
  total_steps = epochs * steps_per_epoch (or max_steps override/config cap)
  warmup/qat_start = configured fractions of total_steps
  eval at eval_every_steps and total_steps, plus end-of-epoch if not just evaluated
  last checkpoint at save_every_steps (< total_steps) plus every epoch end
  best checkpoint (worst-case upper bound) at every validation event
and measured G4 timings (ordinary/QAT steady step, first-step startup, validation
raw+EMA event, last/best checkpoint, export, setup).

This is intentionally separate from the naive `g4-step.eta_seconds`
(remaining_steps * mean_step): the built-in log value does not include future
validation/checkpoint events or the upcoming QAT phase.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
TRAINING_DIR = REPO / "research" / "training"
if str(TRAINING_DIR) not in sys.path:
    sys.path.insert(0, str(TRAINING_DIR))

DEFAULT_TIMINGS = HERE / "measurements" / "g4_gtx1650_timings.json"


def _count_val_batches(val_chunks, batch_size, max_steps):
    batches = 0
    for start in range(0, len(val_chunks), batch_size):
        b_idx = val_chunks[start:start + batch_size]
        if len(b_idx) < 16 and batches > 0:
            break
        batches += 1
        if batches >= max_steps:
            break
    return batches


def bridge_schedule(bridge_dir, config_path, max_steps_override=0):
    """Load the real G4 bridge/config and derive exact schedule/counters."""
    import train_clean_v2 as trainer

    t9 = trainer._load_train_module()
    br = trainer.load_bridge(bridge_dir, config_path)
    cfg = br["cfg"]
    tr = cfg["training"]
    words = br["words"]
    content_mask = t9.build_content_mask(words)
    sampler = trainer.CleanDocumentChunkSampler(
        br["train"]["tokens"], br["train"]["doc_starts"], br["train"]["doc_langs"],
        content_mask, seq_len=trainer.SEQ_LEN, seed=int(tr["seed"]),
    )
    val_sampler = trainer.CleanDocumentChunkSampler(
        br["validation"]["tokens"], br["validation"]["doc_starts"], br["validation"]["doc_langs"],
        content_mask, seq_len=trainer.SEQ_LEN, seed=int(tr["seed"]),
    )
    batch_size = int(tr["batch_size"])
    grad_accum = int(tr["grad_accum_steps"])
    steps_per_epoch = (sampler.num_chunks // batch_size) // grad_accum
    if steps_per_epoch <= 0:
        raise RuntimeError("not enough train chunks for one optimizer step")
    total_steps = int(tr["epochs"]) * steps_per_epoch
    if max_steps_override > 0:
        total_steps = min(total_steps, int(max_steps_override))
    elif int(tr["max_steps"]) > 0:
        total_steps = min(total_steps, int(tr["max_steps"]))
    qat_start_step = int(total_steps * float(tr["qat_start_fraction"]))
    val_chunks = __import__("numpy").arange(val_sampler.num_chunks, dtype=__import__("numpy").int64)
    val_batches = _count_val_batches(val_chunks, batch_size, int(tr["eval_validation_max_steps"]))
    has_val = val_batches > 0

    step = 0
    epoch = 1
    step_in_epoch = 0
    last_eval_step = -1
    qat_active = False
    ordinary_steps = qat_steps = 0
    eval_events = last_saves = best_saves_worst = 0
    while epoch <= int(tr["epochs"]) and step < total_steps:
        # Replicate the trainer's epoch boundary check.
        if step_in_epoch * grad_accum * batch_size + batch_size * grad_accum > sampler.num_chunks:
            epoch += 1
            step_in_epoch = 0
            continue
        while step_in_epoch < steps_per_epoch and step < total_steps:
            next_step = step + 1
            if not qat_active and next_step >= qat_start_step:
                qat_active = True
            if qat_active:
                qat_steps += 1
            else:
                ordinary_steps += 1
            step = next_step
            step_in_epoch += 1
            if (step % int(tr["eval_every_steps"]) == 0 or step == total_steps) and has_val:
                eval_events += 1
                last_eval_step = step
                best_saves_worst += 1
            if step % int(tr["save_every_steps"]) == 0 and step < total_steps:
                last_saves += 1
        if step > 0 and step < total_steps and last_eval_step != step and has_val:
            eval_events += 1
            best_saves_worst += 1
            last_eval_step = step
        last_saves += 1  # unconditional end-of-epoch last_clean_v2.pt save
        if step < total_steps:
            epoch += 1
            step_in_epoch = 0
        else:
            break
    return {
        "profile": cfg["profile"],
        "config_sha256": br["config_sha"],
        "num_train_chunks": int(sampler.num_chunks),
        "num_validation_chunks": int(val_sampler.num_chunks),
        "steps_per_epoch": int(steps_per_epoch),
        "total_steps": int(total_steps),
        "ordinary_steps": int(ordinary_steps),
        "qat_steps": int(qat_steps),
        "qat_start_step": int(qat_start_step),
        "evaluation_events": int(eval_events),
        "last_checkpoint_saves": int(last_saves),
        "best_checkpoint_saves_worst_case": int(best_saves_worst),
        "validation_batches_per_event": int(val_batches),
        "epochs": int(tr["epochs"]),
        "batch_size": batch_size,
        "grad_accum_steps": grad_accum,
        "seq_len": int(trainer.SEQ_LEN),
        "eval_every_steps": int(tr["eval_every_steps"]),
        "save_every_steps": int(tr["save_every_steps"]),
        "eval_validation_max_steps": int(tr["eval_validation_max_steps"]),
        "nominal_tokens_total": int(total_steps * batch_size * grad_accum * int(trainer.SEQ_LEN)),
    }


def compute_eta(schedule, timings):
    """Apply measured timings to an exact G4 schedule."""
    first_kind = timings.get("first_step_kind", "ordinary")
    first_s = float(timings["first_step_s"])
    ord_s = float(timings["ordinary_step_steady_s"])
    qat_s = float(timings["qat_step_steady_s"])
    ordinary_steps = schedule["ordinary_steps"]
    qat_steps = schedule["qat_steps"]
    if ordinary_steps == 0 and qat_steps == 0:
        step_time = 0.0
    elif first_kind == "ordinary" and ordinary_steps > 0:
        step_time = first_s + max(0, ordinary_steps - 1) * ord_s + qat_steps * qat_s
    elif first_kind == "qat" and qat_steps > 0:
        step_time = first_s + ordinary_steps * ord_s + max(0, qat_steps - 1) * qat_s
    else:
        step_time = ordinary_steps * ord_s + qat_steps * qat_s
    val_base_batches = int(timings.get("validation_batches", 16))
    val_batches = int(schedule["validation_batches_per_event"])
    val_event = float(timings["validation_event_s"]) * (val_batches / max(1, val_base_batches))
    val_time = schedule["evaluation_events"] * val_event
    last_ckpt = float(timings["last_checkpoint_s"])
    best_ckpt = float(timings["best_checkpoint_s"])
    ckpt_time = (schedule["last_checkpoint_saves"] * last_ckpt
                 + schedule["best_checkpoint_saves_worst_case"] * best_ckpt)
    setup_time = float(timings.get("setup_s", 0.0))
    export_time = float(timings.get("export_s", 0.0))
    total = setup_time + step_time + val_time + ckpt_time + export_time
    nominal_total = schedule["nominal_tokens_total"]
    loss_fraction = float(timings.get("loss_bearing_fraction", 0.0))
    loss_targets = nominal_total * loss_fraction
    step_rate = loss_targets / step_time if step_time > 0 else None
    return {
        "eta_seconds": round(total, 3),
        "eta_hours": round(total / 3600.0, 4),
        "setup_s": round(setup_time, 4),
        "training_steps_s": round(step_time, 4),
        "validation_s": round(val_time, 4),
        "checkpoint_s": round(ckpt_time, 4),
        "export_s": round(export_time, 4),
        "validation_event_effective_s": round(val_event, 4),
        "nominal_tokens_total": int(nominal_total),
        "estimated_loss_bearing_targets": int(round(loss_targets)),
        "step_loss_bearing_targets_per_s": round(step_rate, 1) if step_rate else None,
        "note": "best checkpoint saves counted worst-case at every validation event; preparation/adapter/Drive time separate",
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--bridge-dir", required=True)
    ap.add_argument("--config", required=True)
    ap.add_argument("--timings", default=str(DEFAULT_TIMINGS))
    ap.add_argument("--max-steps", type=int, default=0)
    ap.add_argument("--json-out", default="")
    args = ap.parse_args(argv)
    timings = json.loads(Path(args.timings).read_text(encoding="utf-8"))
    sched = bridge_schedule(args.bridge_dir, args.config, args.max_steps)
    eta = compute_eta(sched, timings)
    out = {"schedule": sched, "eta": eta, "timings": timings}
    print(json.dumps(out, ensure_ascii=False, indent=2, sort_keys=True))
    if args.json_out:
        p = Path(args.json_out)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(out, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
