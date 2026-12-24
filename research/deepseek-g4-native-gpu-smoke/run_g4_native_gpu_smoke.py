#!/usr/bin/env python3
"""Isolated synthetic G2->G4 GPU smoke for the real G4 trainer on GTX 1650.

Scenarios (full production architecture/vocab, no real corpus/old weights):
  1. New profile pilot_5m_gtx1650_fp32: batch 256, amp=false (fp32), EMA 0.999,
     QAT on last 15%, 30 optimizer steps on synthetic full-60k-vocab G2.
  2. Standard profile pilot_5m: batch 128, AMP fp16 (legacy default), same
     30 steps and same synthetic G2 for comparison.
  3. Selected profile resume continuation (30 -> 45 steps), export-only and
     independent JS parity via research/training/check_t9nl_parity.js.
  4. Authorization binding probe for the new profile (synthetic real-labeled
     copy, still no real training/data) and schedule-aware ETA check.

All bridge/training/checkpoint files are written to an isolated temp dir
outside the Git checkout and removed after measurements are copied to
research/deepseek-g4-native-gpu-smoke/measurements/.
"""
from __future__ import annotations

import argparse
import copy
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
TRAINING_DIR = REPO / "research" / "training"
if str(TRAINING_DIR) not in sys.path:
    sys.path.insert(0, str(TRAINING_DIR))
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

CFG_FP32 = TRAINING_DIR / "configs" / "pilot_5m_gtx1650_fp32.json"
CFG_AMP = TRAINING_DIR / "configs" / "pilot_5m.json"
MEASUREMENTS = HERE / "measurements"


def _nvidia_smi():
    try:
        cp = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,driver_version,memory.total,memory.used,memory.free,utilization.gpu",
             "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=10,
        )
        return cp.stdout.strip() if cp.returncode == 0 else None
    except Exception:
        return None


def worker_main(argv=None):
    import torch
    import train_clean_v2 as trainer

    ap = argparse.ArgumentParser()
    ap.add_argument("--worker-json", required=True)
    ap.add_argument("--bridge-dir", required=True)
    ap.add_argument("--output-dir", required=True)
    ap.add_argument("--config", required=True)
    ap.add_argument("--device", default="cuda")
    ap.add_argument("--max-steps", type=int, default=0)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--export-only", action="store_true")
    args = ap.parse_args(argv)

    mem_before = torch.cuda.mem_get_info()
    smi_before = _nvidia_smi()
    rss_before = trainer._peak_rss_bytes()
    torch.cuda.reset_peak_memory_stats()
    saves = []
    exports = []
    orig_save = trainer._save_checkpoint
    orig_export = trainer._finish_export

    def wrapped_save(path, *a, **k):
        t0 = time.perf_counter()
        try:
            return orig_save(path, *a, **k)
        finally:
            p = Path(path)
            saves.append({
                "name": p.name,
                "seconds": round(time.perf_counter() - t0, 6),
                "bytes": p.stat().st_size if p.exists() else None,
            })

    def wrapped_export(*a, **k):
        t0 = time.perf_counter()
        try:
            return orig_export(*a, **k)
        finally:
            exports.append(round(time.perf_counter() - t0, 6))

    trainer._save_checkpoint = wrapped_save
    trainer._finish_export = wrapped_export
    t0 = time.perf_counter()
    receipt = None
    error = None
    try:
        receipt = trainer.train(
            args.bridge_dir, args.output_dir, args.config,
            resume=args.resume, export_only=args.export_only,
            device_name=args.device, max_steps_override=args.max_steps,
            verbose=False,
        )
    except Exception as exc:
        error = f"{type(exc).__name__}: {exc}"
    finally:
        wall = time.perf_counter() - t0
        trainer._save_checkpoint = orig_save
        trainer._finish_export = orig_export
    try:
        torch.cuda.synchronize()
    except Exception:
        pass
    try:
        peak_alloc = int(torch.cuda.max_memory_allocated())
        peak_reserved = int(torch.cuda.max_memory_reserved())
        mem_after = torch.cuda.mem_get_info()
        device_name = torch.cuda.get_device_name(0)
    except Exception:
        peak_alloc = peak_reserved = 0
        mem_after = (0, 0)
        device_name = None
    result = {
        "ok": error is None,
        "error": error,
        "wall_inside_train_seconds": round(wall, 6),
        "receipt": receipt,
        "checkpoint_saves": saves,
        "export_times_s": exports,
        "peak_allocated_bytes": peak_alloc,
        "peak_reserved_bytes": peak_reserved,
        "mem_before": {"free": int(mem_before[0]), "total": int(mem_before[1])},
        "mem_after": {"free": int(mem_after[0]), "total": int(mem_after[1])},
        "rss_before_bytes": rss_before,
        "rss_peak_after_bytes": trainer._peak_rss_bytes(),
        "nvidia_smi_before": smi_before,
        "nvidia_smi_after": _nvidia_smi(),
        "device_name": device_name,
        "torch": torch.__version__,
        "cuda_version": torch.version.cuda,
    }
    out_path = Path(args.worker_json)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, ensure_ascii=False, sort_keys=True), encoding="utf-8")
    return 0 if error is None else 1


def _child_env():
    import torch

    env = dict(os.environ)
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    torch_site = str(Path(torch.__file__).resolve().parent.parent)
    old = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = torch_site + (os.pathsep + old if old else "")
    return env


def _run(cmd, cwd, log_path, env):
    t0 = time.perf_counter()
    cp = subprocess.run(cmd, cwd=str(cwd), env=env, capture_output=True,
                        text=True, encoding="utf-8", errors="replace")
    elapsed = time.perf_counter() - t0
    log_path.write_text(
        "$ " + " ".join(str(x) for x in cmd) + "\n"
        + f"[exit={cp.returncode}, seconds={elapsed:.6f}]\n"
        + cp.stdout + ("\n--- stderr ---\n" + cp.stderr if cp.stderr else ""),
        encoding="utf-8",
    )
    if cp.returncode != 0:
        raise RuntimeError(f"command failed ({cp.returncode}): {cmd[0]} {cmd[1] if len(cmd) > 1 else ''}; see {log_path}")
    return cp.stdout, elapsed


def _parse_last_json(stdout):
    for line in reversed(stdout.splitlines()):
        line = line.strip()
        if line.startswith("{") and line.endswith("}"):
            try:
                return json.loads(line)
            except json.JSONDecodeError:
                continue
    raise RuntimeError("no JSON object found in output")


def _summarize_run(res, label):
    receipt = res["receipt"]
    m = receipt["training_metrics"]
    mode = m.get("mode")
    out = {
        "label": label,
        "profile": receipt["profile"],
        "status": receipt["status"],
        "mode": mode,
        "identity_sha256": receipt["identity_sha256"],
        "model_sha256": receipt["model_output"]["sha256"],
        "model_bytes": receipt["model_output"]["bytes"],
        "parity_probes": receipt["model_output"]["parity_probes"],
        "training_config": receipt["training_config"],
        "environment_receipt": receipt["environment"],
        "amp_enabled": m.get("amp_enabled"),
        "precision": m.get("precision"),
        "global_step": m.get("global_step"),
        "epoch": m.get("epoch"),
        "step_in_epoch": m.get("step_in_epoch"),
        "resumed_from_checkpoint": m.get("resumed_from_checkpoint"),
        "model_parameters": m.get("model_parameters"),
        "peak_rss_bytes_receipt": m.get("peak_rss_bytes"),
        "cuda_max_memory_allocated_bytes_receipt": m.get("cuda_max_memory_allocated_bytes"),
        "first_step_seconds": m.get("first_step_seconds"),
        "last_step_seconds": m.get("last_step_seconds"),
        "mean_step_seconds": m.get("mean_step_seconds"),
        "total_training_seconds": m.get("total_training_seconds"),
        "last_logged_eta_seconds": m.get("last_logged_eta_seconds"),
        "validation_last": m.get("validation_last"),
        "worker": {
            "wall_inside_train_seconds": res["wall_inside_train_seconds"],
            "peak_allocated_bytes": res["peak_allocated_bytes"],
            "peak_reserved_bytes": res["peak_reserved_bytes"],
            "mem_before": res["mem_before"],
            "mem_after": res["mem_after"],
            "rss_before_bytes": res["rss_before_bytes"],
            "rss_peak_after_bytes": res["rss_peak_after_bytes"],
            "nvidia_smi_before": res["nvidia_smi_before"],
            "nvidia_smi_after": res["nvidia_smi_after"],
            "checkpoint_saves": res["checkpoint_saves"],
            "export_times_s": res["export_times_s"],
            "device_name": res["device_name"],
            "torch": res["torch"],
            "cuda_version": res["cuda_version"],
        },
    }
    if mode in ("train", "export-only") and "timing_breakdown_seconds" in m:
        tb = m["timing_breakdown_seconds"]
        th = m["throughput"]
        ord_, qat = tb["ordinary_steps"], tb["qat_steps"]
        ord_total, ord_count = float(ord_["total_seconds"]), int(ord_["count"])
        qat_total, qat_count = float(qat["total_seconds"]), int(qat["count"])
        first_s = float(m.get("first_step_seconds") or 0.0)
        first_kind = th.get("first_step_kind")
        first_loss = th.get("first_step_loss_bearing_targets") or 0
        nominal_per_step = int(th["nominal_tokens_per_step"])
        total_nominal = int(th["measured_nominal_tokens_total"])
        total_loss = int(th["measured_loss_bearing_targets_total"])
        steps = int(m.get("steps_measured") or 0)
        step_total = ord_total + qat_total
        ord_steady = None
        if ord_count > 0:
            if first_kind == "ordinary" and ord_count > 1:
                ord_steady = (ord_total - first_s) / (ord_count - 1)
            else:
                ord_steady = ord_total / ord_count
        qat_steady = (qat_total / qat_count) if qat_count > 0 else ord_steady
        # Steady-state throughput excludes the one-time first-step startup.
        if steps > 1 and first_kind in ("ordinary", "qat") and step_total > first_s:
            steady_steps = steps - 1
            steady_time = step_total - first_s
            steady_loss = total_loss - first_loss
            steady_nominal = total_nominal - nominal_per_step
            loss_per_s_steady = steady_loss / steady_time
            nominal_per_s_steady = steady_nominal / steady_time
        else:
            steady_steps = steps
            steady_time = step_total
            steady_loss = total_loss
            steady_nominal = total_nominal
            loss_per_s_steady = total_loss / step_total if step_total > 0 else 0.0
            nominal_per_s_steady = total_nominal / step_total if step_total > 0 else 0.0
        setup_s = None
        export_sum = sum(res["export_times_s"])
        training_wall = float(tb.get("training_wall") or 0.0)
        if res["wall_inside_train_seconds"] > 0:
            setup_s = max(0.0, res["wall_inside_train_seconds"] - training_wall - export_sum)
        out["metrics"] = {
            "steps_measured": steps,
            "ordinary_steps": ord_count,
            "qat_steps": qat_count,
            "ordinary_total_s": round(ord_total, 6),
            "qat_total_s": round(qat_total, 6),
            "step_time_total_s": round(step_total, 6),
            "ordinary_mean_receipt_s": ord_.get("mean_seconds"),
            "ordinary_steady_s": round(ord_steady, 6) if ord_steady else None,
            "qat_mean_s": round(qat_total / qat_count, 6) if qat_count else None,
            "qat_steady_s": round(qat_steady, 6) if qat_steady else None,
            "validation": tb.get("validation"),
            "checkpoint": tb.get("checkpoint"),
            "training_wall_s": round(training_wall, 6),
            "setup_estimate_s": round(setup_s, 6) if setup_s is not None else None,
            "export_total_s": round(export_sum, 6),
            "first_step_kind": first_kind,
            "first_step_loss_bearing_targets": first_loss,
            "nominal_tokens_per_step": nominal_per_step,
            "total_nominal_tokens": total_nominal,
            "total_loss_bearing_targets": total_loss,
            "loss_bearing_fraction": round(total_loss / total_nominal, 6) if total_nominal else None,
            "nominal_tokens_per_s_step_only_raw": round(total_nominal / step_total, 1) if step_total else None,
            "loss_bearing_targets_per_s_step_only_raw": round(total_loss / step_total, 1) if step_total else None,
            "nominal_tokens_per_s_steady": round(nominal_per_s_steady, 1),
            "loss_bearing_targets_per_s_steady": round(loss_per_s_steady, 1),
            "loss_bearing_targets_per_s_wall": round(total_loss / training_wall, 1) if training_wall else None,
            "steady_steps_used": steady_steps,
            "steady_time_s": round(steady_time, 6),
            "steady_loss_bearing_targets_used": steady_loss,
            "steady_nominal_tokens_used": steady_nominal,
        }
    return out


def _run_parity(node, out_dir, label, work, env, measurements):
    stdout, elapsed = _run(
        [node, str(TRAINING_DIR / "check_t9nl_parity.js"),
         str(out_dir / "neural_lm.bin.gz"), str(out_dir / "parity_probe.json"), str(REPO)],
        REPO, work / "logs" / f"parity_{label}.log", env,
    )
    data = json.loads(stdout)
    data["elapsed_s"] = round(elapsed, 6)
    (measurements / f"parity_{label}.json").write_text(
        json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return data


def main(argv=None):
    import torch

    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--work-root", default="",
                    help="fresh isolated directory outside Git; default: new dir under TEMP/opencode")
    ap.add_argument("--steps", type=int, default=30)
    ap.add_argument("--resume-extra-steps", type=int, default=15)
    ap.add_argument("--seed", type=int, default=20261224)
    ap.add_argument("--python", default=sys.executable)
    ap.add_argument("--node", default="node")
    ap.add_argument("--keep-workdir", action="store_true")
    args = ap.parse_args(argv)

    if not torch.cuda.is_available():
        raise SystemExit("CUDA torch is required for this G4 GPU smoke")
    measurements = MEASUREMENTS
    receipts_dir = measurements / "receipts"
    receipts_dir.mkdir(parents=True, exist_ok=True)

    if args.work_root:
        work = Path(args.work_root).absolute()
        if work.exists():
            raise SystemExit("--work-root must be a fresh directory")
        work.mkdir(parents=True, exist_ok=False)
    else:
        base = Path(tempfile.gettempdir()) / "opencode"
        if not base.is_dir():
            base = Path(tempfile.gettempdir())
        work = Path(tempfile.mkdtemp(prefix="t9-g4-gtx1650-", dir=str(base)))
    if work.resolve().is_relative_to(REPO.resolve()):
        raise SystemExit("work root must be outside the Git checkout")
    (work / "logs").mkdir()
    env = _child_env()
    node = shutil.which(args.node) or args.node
    python = args.python
    t_all = time.perf_counter()
    summary = {
        "schema": "t9.g4-native-gtx1650-smoke.v1",
        "created_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "base_commit": "c7f5d058fe914a9bf552a91d7bdcae68a171ee0e",
        "branch": "research/deepseek-g4-native-gpu-smoke",
        "synthetic_only": True,
        "real_corpus_used": False,
        "old_weights_used": False,
        "quality_claim": False,
        "work_dir": str(work),
        "environment": {
            "python": platform.python_version(),
            "platform": platform.platform(),
            "processor": platform.processor(),
            "cpu_count": os.cpu_count(),
            "torch": torch.__version__,
            "cuda_version": torch.version.cuda,
            "device": torch.cuda.get_device_name(0),
            "device_properties": {
                "total_memory": torch.cuda.get_device_properties(0).total_memory,
                "major": torch.cuda.get_device_properties(0).major,
                "minor": torch.cuda.get_device_properties(0).minor,
            },
            "nvidia_smi_start": _nvidia_smi(),
        },
    }
    success = False
    try:
        # 1. Full-60k synthetic G2 input (isolated, invented nonce vocabulary).
        import make_synthetic_g2_fullvocab as gen
        g2_dir = work / "g2"
        t0 = time.perf_counter()
        g2_summary = gen.generate_g2(g2_dir, seed=args.seed)
        g2_elapsed = time.perf_counter() - t0
        g2_summary["generation_seconds"] = round(g2_elapsed, 3)
        (measurements / "synthetic_g2_fullvocab_summary.json").write_text(
            json.dumps(g2_summary, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        summary["g2"] = g2_summary

        # 2. Adapter G2->G4 for both profiles (same synthetic G2 bytes).
        adapters = {}
        for label, cfg_path in (("b256_fp32", CFG_FP32), ("b128_amp", CFG_AMP)):
            out_bridge = work / f"bridge_{label}"
            stdout, elapsed = _run(
                [python, "-B", str(TRAINING_DIR / "g2_to_v2_adapter.py"),
                 "--g2-dir", str(g2_dir), "--output", str(out_bridge), "--config", str(cfg_path)],
                REPO, work / "logs" / f"adapter_{label}.log", env,
            )
            parsed = _parse_last_json(stdout)
            adapters[label] = {"seconds": round(elapsed, 4), "summary": parsed, "dir": str(out_bridge)}
            shutil.copyfile(out_bridge / "bridge_receipt.json",
                            receipts_dir / f"adapter_{label}_bridge_receipt.json")
        summary["adapter"] = {k: {"seconds": v["seconds"], "summary": v["summary"]} for k, v in adapters.items()}
        bridge_fp32 = Path(adapters["b256_fp32"]["dir"])
        bridge_amp = Path(adapters["b128_amp"]["dir"])

        # 3. Worker runs (isolated process per phase for clean peak VRAM/RSS).
        def run_worker(label, bridge, out_dir, cfg_path, max_steps=0, resume=False, export_only=False):
            result_path = work / f"worker_{label}.json"
            cmd = [python, "-B", str(HERE / "run_g4_native_gpu_smoke.py"),
                   "--worker-json", str(result_path),
                   "--bridge-dir", str(bridge), "--output-dir", str(out_dir),
                   "--config", str(cfg_path), "--max-steps", str(max_steps)]
            if resume:
                cmd.append("--resume")
            if export_only:
                cmd.append("--export-only")
            _run(cmd, REPO, work / "logs" / f"worker_{label}.log", env)
            res = json.loads(result_path.read_text(encoding="utf-8"))
            if not res.get("ok"):
                raise RuntimeError(f"worker {label} failed: {res.get('error')}")
            return res

        out_fp32 = work / "train_b256_fp32"
        out_amp = work / "train_b128_amp"
        res_fp32_fresh = run_worker("fp32_fresh", bridge_fp32, out_fp32, CFG_FP32, max_steps=args.steps)
        shutil.copyfile(out_fp32 / "training_receipt.json",
                        receipts_dir / "b256_fp32_fresh_training_receipt.json")
        parity_fp32_fresh = _run_parity(node, out_fp32, "b256_fp32_fresh", work, env, measurements)

        res_amp_fresh = run_worker("amp_fresh", bridge_amp, out_amp, CFG_AMP, max_steps=args.steps)
        shutil.copyfile(out_amp / "training_receipt.json",
                        receipts_dir / "b128_amp_fresh_training_receipt.json")
        parity_amp_fresh = _run_parity(node, out_amp, "b128_amp_fresh", work, env, measurements)

        resume_max = args.steps + args.resume_extra_steps
        res_fp32_resume = run_worker("fp32_resume", bridge_fp32, out_fp32, CFG_FP32,
                                     max_steps=resume_max, resume=True)
        shutil.copyfile(out_fp32 / "training_receipt.json",
                        receipts_dir / "b256_fp32_resume_training_receipt.json")
        parity_fp32_resume = _run_parity(node, out_fp32, "b256_fp32_resume", work, env, measurements)

        res_fp32_export_only = run_worker("fp32_export_only", bridge_fp32, out_fp32, CFG_FP32,
                                          max_steps=0, export_only=True)
        shutil.copyfile(out_fp32 / "training_receipt.json",
                        receipts_dir / "b256_fp32_export_only_training_receipt.json")
        parity_fp32_export_only = _run_parity(node, out_fp32, "b256_fp32_export_only", work, env, measurements)

        # 4. Metrics/checks.
        sfp32 = _summarize_run(res_fp32_fresh, "b256_fp32_fresh")
        samp = _summarize_run(res_amp_fresh, "b128_amp_fresh")
        sres = _summarize_run(res_fp32_resume, "b256_fp32_resume")
        sexp = _summarize_run(res_fp32_export_only, "b256_fp32_export_only")
        summary["profiles"] = {
            "b256_fp32_fresh": sfp32,
            "b128_amp_fresh": samp,
            "b256_fp32_resume": sres,
            "b256_fp32_export_only": sexp,
        }
        summary["parity"] = {
            "b256_fp32_fresh": parity_fp32_fresh,
            "b128_amp_fresh": parity_amp_fresh,
            "b256_fp32_resume": parity_fp32_resume,
            "b256_fp32_export_only": parity_fp32_export_only,
        }
        fp32m, ampm = sfp32["metrics"], samp["metrics"]
        summary["comparison"] = {
            "b256_fp32_vs_b128_amp": {
                "loss_bearing_targets_per_s_steady_ratio": round(
                    fp32m["loss_bearing_targets_per_s_steady"] /
                    ampm["loss_bearing_targets_per_s_steady"], 4),
                "nominal_tokens_per_s_steady_ratio": round(
                    fp32m["nominal_tokens_per_s_steady"] /
                    ampm["nominal_tokens_per_s_steady"], 4),
                "step_time_ratio_ordinary_steady": round(
                    fp32m["ordinary_steady_s"] / ampm["ordinary_steady_s"], 4),
                "peak_allocated_mb_fp32": round(sfp32["worker"]["peak_allocated_bytes"] / 1048576, 2),
                "peak_reserved_mb_fp32": round(sfp32["worker"]["peak_reserved_bytes"] / 1048576, 2),
                "peak_allocated_mb_amp": round(samp["worker"]["peak_allocated_bytes"] / 1048576, 2),
                "peak_reserved_mb_amp": round(samp["worker"]["peak_reserved_bytes"] / 1048576, 2),
                "peak_rss_mb_fp32": round((sfp32["peak_rss_bytes_receipt"] or 0) / 1048576, 2),
                "peak_rss_mb_amp": round((samp["peak_rss_bytes_receipt"] or 0) / 1048576, 2),
                "loss_bearing_fraction_fp32": fp32m["loss_bearing_fraction"],
                "loss_bearing_fraction_amp": ampm["loss_bearing_fraction"],
            }
        }
        summary["checks"] = {
            "fp32_profile_amp_disabled": bool(sfp32["amp_enabled"] is False and sfp32["precision"] == "fp32"
                                              and sfp32["training_config"].get("amp") is False),
            "amp_profile_legacy_default_enabled": bool(samp["amp_enabled"] is True
                                                       and samp["precision"] == "amp_fp16"
                                                       and "amp" not in samp["training_config"]),
            "batch_sizes_selected": bool(sfp32["training_config"]["batch_size"] == 256
                                         and samp["training_config"]["batch_size"] == 128),
            "full_vocab_60000": bool(g2_summary["vocab_target"]["total"] == 60000
                                     and sfp32["parity_probes"] == 2
                                     and parity_fp32_resume["vocab_size"] == 60000),
            "resume_continued": bool(sres["global_step"] == resume_max
                                     and sres["resumed_from_checkpoint"] is not None
                                     and sres["identity_sha256"] == sfp32["identity_sha256"]),
            "export_only_identity": bool(sexp["mode"] == "export-only"
                                         and sexp["identity_sha256"] == sfp32["identity_sha256"]),
            "export_only_model_matches_resume": bool(sexp["model_sha256"] == sres["model_sha256"]),
            "js_parity_all_ok": bool(all(p["status"] == "t9nl-js-parity-ok" for p in summary["parity"].values())),
            "qat_steps_observed": bool(fp32m["qat_steps"] > 0 and ampm["qat_steps"] > 0),
            "ema_configured_0999": bool(sfp32["training_config"]["ema_decay"] == 0.999),
        }

        # 5. Authorization binding probe on a synthetic real-labeled copy (test only).
        import train_clean_v2 as trainer
        from g4_config import canonical_bytes, sha256_bytes
        probe_dir = work / "bridge_fp32_auth_probe"
        shutil.copytree(bridge_fp32, probe_dir)
        rec = json.loads((probe_dir / "bridge_receipt.json").read_text(encoding="utf-8"))
        rec["input"]["g2_mode"] = "real-unpc-large-pilot"
        (probe_dir / "bridge_receipt.json").write_bytes(canonical_bytes(rec))
        br_probe = trainer.load_bridge(probe_dir, CFG_FP32)
        bindings = trainer.owner_authorization_bindings(br_probe)
        auth = {
            "schema_version": 1,
            "authorization_kind": "owner-model-training-authorization",
            "decision": "owner-approved-clean-neural-v2-training",
            "scope": ["model_training"],
            "model_training_allowed": True,
            "production_replacement_allowed": False,
            "distribution_allowed": False,
            "dataset_distribution_allowed": False,
            "weights_distribution_allowed": False,
            "approved_at_utc": "2026-12-24T22:00:00Z",
            **bindings,
        }
        auth_path = work / "owner_auth_probe.json"
        auth_raw = canonical_bytes(auth)
        auth_path.write_bytes(auth_raw)
        auth_pin = sha256_bytes(auth_raw)
        loaded = trainer.load_owner_authorization(auth_path, auth_pin, br_probe)
        flipped = copy.deepcopy(br_probe)
        flipped["cfg"]["training"]["amp"] = True
        flipped_bindings = trainer.owner_authorization_bindings(flipped)
        auth_mismatch_rejected = False
        try:
            trainer.load_owner_authorization(auth_path, auth_pin, flipped)
        except Exception as exc:
            auth_mismatch_rejected = "training_config_sha256" in str(exc)
        br_fp32 = trainer.load_bridge(bridge_fp32, CFG_FP32)
        br_amp = trainer.load_bridge(bridge_amp, CFG_AMP)
        summary["authorization_binding"] = {
            "synthetic_real_labeled_probe_only": True,
            "profile": bindings["profile"],
            "config_sha256": bindings["config_sha256"],
            "training_config_sha256": bindings["training_config_sha256"],
            "amp": br_fp32["cfg"]["training"].get("amp"),
            "batch_size": br_fp32["cfg"]["training"]["batch_size"],
            "legacy_amp_profile": br_amp["cfg"]["profile"],
            "legacy_amp_training_config_sha256": trainer.owner_authorization_bindings(br_amp)["training_config_sha256"],
            "amp_flip_changes_training_config_sha256": bool(
                bindings["training_config_sha256"] != flipped_bindings["training_config_sha256"]),
            "amp_flip_changes_identity_sha256": bool(
                trainer.expected_identity(br_probe) != trainer.expected_identity(flipped)),
            "resolve_amp_enabled_fp32_cuda": trainer.resolve_amp_enabled(br_fp32["cfg"]["training"], "cuda"),
            "resolve_amp_enabled_amp_cuda": trainer.resolve_amp_enabled(br_amp["cfg"]["training"], "cuda"),
            "authorization_probe_loaded": bool(loaded["sha256"] == auth_pin),
            "authorization_probe_amp_flip_rejected": bool(auth_mismatch_rejected),
        }
        summary["checks"]["authorization_binding_probe"] = bool(
            loaded["sha256"] == auth_pin and auth_mismatch_rejected
            and bindings["profile"] == "pilot_5m_gtx1650_fp32"
            and bindings["training_config_sha256"] != flipped_bindings["training_config_sha256"]
        )

        # 6. Timings + schedule-aware ETA and schedule check against fresh run.
        import g4_eta
        fresh_saves = res_fp32_fresh["checkpoint_saves"]
        last_saves = [x for x in fresh_saves if x["name"] == "last_clean_v2.pt"]
        best_saves = [x for x in fresh_saves if x["name"] == "best_clean_v2.pt"]
        last_ckpt_s = (sum(x["seconds"] for x in last_saves) / len(last_saves)) if last_saves else 0.0
        best_ckpt_s = (sum(x["seconds"] for x in best_saves) / len(best_saves)) if best_saves else 0.0
        export_s = sum(res_fp32_fresh["export_times_s"])
        setup_s = sfp32["metrics"]["setup_estimate_s"] or 0.0
        timings = {
            "source_profile": sfp32["profile"],
            "batch_size": 256,
            "precision": "fp32",
            "first_step_kind": fp32m["first_step_kind"],
            "first_step_s": sfp32["first_step_seconds"],
            "ordinary_step_steady_s": fp32m["ordinary_steady_s"],
            "qat_step_steady_s": fp32m["qat_steady_s"],
            "validation_event_s": fp32m["validation"]["mean_seconds"],
            "validation_batches": 16,
            "last_checkpoint_s": round(last_ckpt_s, 6),
            "best_checkpoint_s": round(best_ckpt_s, 6),
            "setup_s": round(setup_s, 6),
            "export_s": round(export_s, 6),
            "loss_bearing_fraction": fp32m["loss_bearing_fraction"],
            "note": "fresh G4 B256 fp32 30-step synthetic full-60k bridge; steady excludes first-step startup",
        }
        (measurements / "g4_gtx1650_timings.json").write_text(
            json.dumps(timings, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")

        sched_short = g4_eta.bridge_schedule(bridge_fp32, CFG_FP32, max_steps_override=args.steps)
        planned = sched_short
        actual_best_saves = len(best_saves)
        schedule_check = {
            "total_steps_expected": planned["total_steps"],
            "total_steps_actual": sfp32["global_step"],
            "ordinary_steps_expected": planned["ordinary_steps"],
            "ordinary_steps_actual": fp32m["ordinary_steps"],
            "qat_steps_expected": planned["qat_steps"],
            "qat_steps_actual": fp32m["qat_steps"],
            "evaluation_events_expected": planned["evaluation_events"],
            "evaluation_events_actual": fp32m["validation"]["count"],
            "last_checkpoint_saves_expected": planned["last_checkpoint_saves"],
            "last_checkpoint_saves_actual": len(last_saves),
            "best_checkpoint_saves_worst_expected": planned["best_checkpoint_saves_worst_case"],
            "best_checkpoint_saves_actual": actual_best_saves,
            "matches": bool(
                planned["total_steps"] == sfp32["global_step"]
                and planned["ordinary_steps"] == fp32m["ordinary_steps"]
                and planned["qat_steps"] == fp32m["qat_steps"]
                and planned["evaluation_events"] == fp32m["validation"]["count"]
                and planned["last_checkpoint_saves"] == len(last_saves)
            ),
        }
        sched_full = g4_eta.bridge_schedule(bridge_fp32, CFG_FP32, max_steps_override=0)
        eta_synthetic_full = g4_eta.compute_eta(sched_full, timings)
        eta_short = g4_eta.compute_eta(sched_short, timings)
        summary["schedule_eta"] = {
            "timings": timings,
            "short_run_schedule_check": schedule_check,
            "short_run_eta_s": eta_short,
            "synthetic_full_bridge_schedule": sched_full,
            "synthetic_full_bridge_eta": eta_synthetic_full,
            "naive_trainer_eta_note": "g4-step eta_seconds is remaining_steps*mean_step and is not used here; schedule tool includes eval/checkpoint/QAT phase/first-step/setup/export",
        }
        summary["checks"]["schedule_simulation_matches_actual_short_run"] = schedule_check["matches"]

        summary["limitations"] = [
            "Synthetic invented full-60k G2 only; no real corpus, old weights, legacy cache or resume of old checkpoints.",
            "GTX 1650 4GB is shared with desktop apps; peak VRAM/RSS are process measurements; timing has normal run-to-run noise.",
            "Validation uses production evaluate_model (hardcoded AMP eval in scripts/train_neural_lm.py); training precision is fp32 for selected profile.",
            "Checkpoint save time is local temp SSD; Google Drive/Colab may be slower.",
            "Preparation/corpus adapter time is separate; real G2 5M pilot must rerun g4_eta.py on the real bridge for exact schedule/ETA.",
        ]
        summary["all_checks_pass"] = bool(all(summary["checks"].values()) and schedule_check["matches"])
        summary["total_script_seconds"] = round(time.perf_counter() - t_all, 3)
        summary["work_dir_cleaned"] = not args.keep_workdir
        (measurements / "g4_native_gpu_smoke_summary.json").write_text(
            json.dumps(summary, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        print(json.dumps({
            "status": "g4-native-gpu-smoke-complete" if summary["all_checks_pass"] else "g4-native-gpu-smoke-check-failed",
            "all_checks_pass": summary["all_checks_pass"],
            "checks": summary["checks"],
            "comparison": summary["comparison"],
            "fp32_metrics": summary["profiles"]["b256_fp32_fresh"]["metrics"],
            "amp_metrics": summary["profiles"]["b128_amp_fresh"]["metrics"],
            "parity_max_diffs": {k: v.get("max_abs_diff") for k, v in summary["parity"].items()},
            "authorization_binding": summary["authorization_binding"],
            "schedule_check": schedule_check,
            "synthetic_full_bridge_eta": eta_synthetic_full,
            "work_dir_cleaned": not args.keep_workdir,
        }, ensure_ascii=False, indent=2, sort_keys=True))
        success = bool(summary["all_checks_pass"])
        return 0 if success else 1
    finally:
        if success and not args.keep_workdir:
            shutil.rmtree(work, ignore_errors=True)
        else:
            print(f"work_dir={work}", file=sys.stderr)


if __name__ == "__main__":
    if "--worker-json" in sys.argv:
        raise SystemExit(worker_main(sys.argv[1:]))
    raise SystemExit(main())
