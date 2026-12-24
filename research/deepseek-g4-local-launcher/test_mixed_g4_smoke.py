#!/usr/bin/env python3
"""Short synthetic GPU smoke of launcher against fresh mixed G4 commit f1097f5.

Creates a temporary detached Git worktree at the committed Savant mixed G4
commit (does not edit that branch/worktree), generates invented mixed G2 via
the existing synthetic-only fixture, issues a temp test-only owner
authorization, prepares the bridge and runs the exact agreed profile
mixed_pilot_balanced_gtx1650_fp32 on CUDA through g4_local_launcher.py.
Only a few steps are executed because the tiny fixture vocabulary yields few
chunks; all temp worktree/data/checkpoints are removed after copying concise
evidence to measurements/.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
LAUNCHER = HERE / "g4_local_launcher.py"
RESULTS_DIR = HERE / "measurements"
MIXED_COMMIT = "f1097f5fbb4480aab87ddbefb8bafa559aadaa98"
CFG_REL = "research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json"
PROFILE = "mixed_pilot_balanced_gtx1650_fp32"


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def sha256_file(p):
    h = hashlib.sha256()
    with Path(p).open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def canonical_bytes(obj):
    return (json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                       allow_nan=False) + "\n").encode("utf-8")


def run(cmd, cwd=None, timeout=180, env=None):
    t0 = time.perf_counter()
    cp = subprocess.run([str(x) for x in cmd], cwd=cwd, env=env, capture_output=True,
                        text=True, encoding="utf-8", errors="replace", timeout=timeout)
    return cp, round(time.perf_counter() - t0, 3)


def parse_status_json(stdout):
    dec = json.JSONDecoder()
    found = None
    for i, ch in enumerate(stdout):
        if ch != "{":
            continue
        try:
            obj, _ = dec.raw_decode(stdout[i:])
        except Exception:
            continue
        if isinstance(obj, dict) and "status" in obj:
            found = obj
    if found is None:
        raise RuntimeError("no status JSON in stdout")
    return found


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--torch-site", default=os.environ.get(
        "T9_TORCH_SITE", r"C:\Users\Aynar\AppData\Local\Temp\opencode\t9_torch_cu130"))
    ap.add_argument("--mixed-commit", default=MIXED_COMMIT)
    ap.add_argument("--keep-temp", action="store_true")
    ap.add_argument("--results-out", default=str(RESULTS_DIR / "mixed_g4_gpu_smoke_results.json"))
    args = ap.parse_args(argv)
    if not Path(args.torch_site).is_dir():
        raise SystemExit(f"CUDA torch site not found: {args.torch_site}")
    # Ensure commit exists locally but never touch/modify any branch.
    cp = subprocess.run(["git", "-C", str(REPO), "cat-file", "-e", args.mixed_commit + "^{commit}"],
                        capture_output=True)
    if cp.returncode != 0:
        raise SystemExit(f"mixed G4 commit not present locally: {args.mixed_commit} (fetch first)")
    base = Path(tempfile.gettempdir()) / "opencode"
    if not base.is_dir():
        base = Path(tempfile.gettempdir())
    tmp = Path(tempfile.mkdtemp(prefix="t9-g4-launcher-mixed-smoke-", dir=str(base)))
    worktree = tmp / "repo"
    results = {
        "schema": "t9.g4-local-launcher-mixed-gpu-smoke.v1",
        "created_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "synthetic_only": True,
        "real_corpus_used": False,
        "quality_claim": False,
        "fresh_mixed_g4_commit": args.mixed_commit,
        "profile": PROFILE,
        "checks": {},
    }
    success = False
    try:
        cp, secs = run(["git", "-C", str(REPO), "worktree", "add", "--detach", str(worktree),
                        args.mixed_commit], timeout=120)
        if cp.returncode != 0:
            raise RuntimeError(f"git worktree add failed: {cp.stderr}")
        head = subprocess.run(["git", "-C", str(worktree), "rev-parse", "HEAD"],
                              capture_output=True, text=True, check=True).stdout.strip()
        if head != args.mixed_commit:
            raise RuntimeError("temp worktree HEAD mismatch")
        cfg_path = worktree / CFG_REL
        cfg_sha = sha256_file(cfg_path)
        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
        if cfg.get("profile") != PROFILE:
            raise RuntimeError("agreed mixed profile name mismatch")
        # Generate invented mixed G2 via committed synthetic-only fixture helpers.
        fixture = tmp / "fixture"
        old_run = tmp / "old_run"
        mixed_g2 = tmp / "mixed_g2"
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONHASHSEED="11")
        native = worktree / "research" / "clean-corpus-native"
        cp, t_fix = run([sys.executable, "-B", "large_fixture.py", "--root", str(fixture)],
                        cwd=native, env=env)
        if cp.returncode != 0:
            raise RuntimeError(f"large_fixture failed: {cp.stderr}")
        cp, t_pilot = run([sys.executable, "-B", "large_pilot.py", "run",
                           "--mode", "synthetic-unpc-large-pilot",
                           "--manifest", str(fixture / "manifest.json"),
                           "--prior", str(fixture / "prior"),
                           "--output", str(old_run)], cwd=native, env=env)
        if cp.returncode != 0:
            raise RuntimeError(f"large_pilot failed: {cp.stderr}")
        gen_code = (
            "import sys; from pathlib import Path; "
            f"sys.path.insert(0, {str(worktree / 'research' / 'training')!r}); "
            f"sys.path.insert(0, {str(native)!r}); "
            "from run_mixed_fp32_cpu_smoke import write_expanded_mixed_g2; "
            f"write_expanded_mixed_g2(Path({str(old_run / 'g2')!r}), Path({str(mixed_g2)!r}), repeats=4)"
        )
        cp, t_mix = run([sys.executable, "-B", "-c", gen_code], cwd=worktree, env=env)
        if cp.returncode != 0:
            raise RuntimeError(f"mixed G2 expansion failed: {cp.stderr}")
        results["fixture"] = {
            "source": "committed large_fixture synthetic-only + run_mixed_fp32_cpu_smoke.write_expanded_mixed_g2(repeats=4)",
            "large_fixture_s": t_fix, "large_pilot_s": t_pilot, "mixed_expand_s": t_mix,
            "g2_files": sorted(p.name for p in mixed_g2.iterdir()),
        }
        python = sys.executable
        common = [
            python, "-B", str(LAUNCHER), "--repo", str(worktree),
            "--expected-commit", args.mixed_commit,
            "--config", CFG_REL, "--config-sha256", cfg_sha,
            "--torch-site", args.torch_site, "--python", python,
            "--bridge-dir", str(tmp / "bridge"),
        ]
        cp, t_bridge = run(common + ["bridge", "--g2-dir", str(mixed_g2),
                                     "--state-dir", str(tmp / "bridge_state")], timeout=300)
        if cp.returncode != 0:
            raise RuntimeError(f"launcher bridge failed: {cp.stderr}\n{cp.stdout[-2000:]}")
        bridge_status = parse_status_json(cp.stdout)
        bridge_sha = bridge_status["bridge_receipt_sha256"]
        results["bridge"] = {
            "seconds": t_bridge, "status": bridge_status["status"],
            "bridge_receipt_sha256": bridge_sha,
            "identity_sha256": bridge_status["identity_sha256"],
            "schedule": bridge_status["schedule"],
            "initial_eta": bridge_status["initial_eta"],
            "profile_exact_config_sha256": cfg_sha,
            "model_vocab_actual_from_bridge": json.loads(
                (tmp / "bridge" / "vocab.json").read_text(encoding="utf-8"))["vocab_size"],
        }
        results["checks"]["bridge_created_with_exact_mixed_profile"] = bool(
            bridge_status["status"] == "bridge_ready"
            and bridge_status["schedule"]["total_steps"] > 0
            and bridge_status["schedule"]["num_train_chunks"] >= bridge_status["schedule"]["batch_size"]
        )
        bindings_doc = json.loads((tmp / "bridge_state" / "authorization_bindings.json").read_text(encoding="utf-8"))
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
            "approved_at_utc": "2026-12-24T23:15:00Z",
            **bindings_doc["bindings"],
        }
        auth_path = tmp / "owner_auth_TEST_ONLY.json"
        auth_raw = canonical_bytes(auth)
        auth_path.write_bytes(auth_raw)
        auth_sha = sha256_bytes(auth_raw)
        results["fixture"]["test_only_authorization_sha256"] = auth_sha
        run_cmd = common + [
            "--bridge-sha256", bridge_sha,
            "--owner-authorization", str(auth_path),
            "--owner-authorization-sha256", auth_sha,
            "--output-dir", str(tmp / "train_out"),
            "--state-dir", str(tmp / "train_state"),
            "--min-free-vram-mb", "1200", "--min-free-ram-mb", "512",
            "run",
        ]
        # Short synthetic GPU smoke through the exact agreed profile.
        cp, t_run = run(run_cmd, timeout=300)
        results["run"] = {
            "returncode": cp.returncode, "seconds": t_run,
            "stderr_tail": cp.stderr.splitlines()[-10:],
            "stdout_tail": cp.stdout.splitlines()[-15:],
        }
        if cp.returncode != 0:
            raise RuntimeError(f"launcher run failed: {cp.stderr}\n{cp.stdout[-3000:]}")
        final = json.loads((tmp / "train_state" / "final_manifest.json").read_text(encoding="utf-8"))
        receipt = json.loads((tmp / "train_out" / "training_receipt.json").read_text(encoding="utf-8"))
        parity = json.loads((tmp / "train_state" / "parity_result.json").read_text(encoding="utf-8"))
        progress = (tmp / "train_state" / "progress.log").read_text(encoding="utf-8", errors="replace")
        model_path = tmp / "train_out" / "neural_lm.bin.gz"
        results["final"] = {
            "status": final["status"],
            "profile": receipt["profile"],
            "g2_mode": receipt.get("g2_mode"),
            "amp_enabled": receipt["environment"].get("amp_enabled"),
            "precision": receipt["environment"].get("precision"),
            "steps_measured_final_session": receipt["training_metrics"].get("steps_measured"),
            "global_step": receipt["training_metrics"].get("global_step"),
            "first_step_seconds": receipt["training_metrics"].get("first_step_seconds"),
            "total_training_seconds": receipt["training_metrics"].get("total_training_seconds"),
            "timing_breakdown": receipt["training_metrics"].get("timing_breakdown_seconds"),
            "throughput": receipt["training_metrics"].get("throughput"),
            "cuda_max_memory_allocated_bytes": receipt["training_metrics"].get("cuda_max_memory_allocated_bytes"),
            "peak_rss_bytes": receipt["training_metrics"].get("peak_rss_bytes"),
            "model_sha256": receipt["model_output"]["sha256"],
            "model_bytes": receipt["model_output"]["bytes"],
            "parity_status": parity["status"],
            "parity_max_abs_diff": parity["max_abs_diff"],
            "parity_vocab_size": parity["vocab_size"],
            "parity_ru_count": parity["ru_count"],
            "parity_en_count": parity["en_count"],
            "exact_checks": final["exact_checks"],
            "schedule": final["schedule"],
            "initial_eta": final["initial_eta"],
            "checkpoints": final["checkpoints"],
            "progress_tail": progress.splitlines()[-12:],
        }
        results["checks"]["mixed_profile_trained_on_cuda_fp32"] = bool(
            final["status"] == "launcher_complete"
            and receipt["profile"] == PROFILE
            and receipt.get("g2_mode") == "mixed-approved-clean-corpus-v1"
            and receipt["training_config"].get("amp") is False
            and receipt["environment"].get("amp_enabled") is False
            and receipt["environment"].get("precision") == "fp32"
            and receipt["training_metrics"].get("global_step") == final["schedule"]["total_steps"]
            and int(receipt["training_metrics"].get("global_step", 0)) > 0
        )
        results["checks"]["export_and_js_parity_verified"] = bool(
            parity["status"] == "t9nl-js-parity-ok"
            and parity["model_sha256"] == receipt["model_output"]["sha256"] == sha256_file(model_path)
            and parity["max_abs_diff"] <= parity["tolerance"]
        )
        results["checks"]["final_manifest_hashes_match"] = bool(
            final["training_receipt"]["sha256"] == sha256_file(tmp / "train_out" / "training_receipt.json")
            and all(sha256_file(tmp / "train_out" / "checkpoints" / n) == m["sha256"]
                    for n, m in final["checkpoints"].items())
            and final["exact_checks"]["checkout_commit"] == args.mixed_commit
            and final["exact_checks"]["config_sha256"] == cfg_sha
            and final["exact_checks"]["bridge_receipt_sha256"] == bridge_sha
            and final["exact_checks"]["owner_authorization_sha256"] == auth_sha
        )
        results["checks"]["progress_log_has_live_eta_and_events"] = bool(
            "[eta]" in progress and "[step]" in progress and "[val]" in progress
            and "[parity]" in progress and ("[checkpoint]" in progress)
        )
        results["all_checks_pass"] = bool(all(results["checks"].values()))
        success = results["all_checks_pass"]
        RESULTS_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(tmp / "train_state" / "progress.log", RESULTS_DIR / "mixed_g4_progress.txt")
        shutil.copyfile(tmp / "train_state" / "final_manifest.json", RESULTS_DIR / "mixed_g4_final_manifest.json")
        shutil.copyfile(tmp / "train_state" / "parity_result.json", RESULTS_DIR / "mixed_g4_parity_result.json")
        results["temp_cleaned"] = not args.keep_temp
        out_path = Path(args.results_out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(results, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
                            encoding="utf-8")
        print(json.dumps({
            "status": "mixed-g4-smoke-pass" if success else "mixed-g4-smoke-fail",
            "checks": results["checks"],
            "bridge_seconds": t_bridge,
            "run_seconds": t_run,
            "final": {k: results["final"][k] for k in (
                "profile", "g2_mode", "amp_enabled", "precision", "global_step",
                "total_training_seconds", "model_sha256", "parity_status",
                "parity_max_abs_diff", "parity_vocab_size", "parity_ru_count", "parity_en_count",
                "cuda_max_memory_allocated_bytes", "peak_rss_bytes")},
            "schedule": results["final"]["schedule"],
            "results_path": str(out_path),
        }, ensure_ascii=False, indent=2, sort_keys=True))
        return 0 if success else 1
    finally:
        # Remove temp worktree from shared Git metadata, then temp root if success.
        subprocess.run(["git", "-C", str(REPO), "worktree", "remove", "--force", str(worktree)],
                       capture_output=True)
        subprocess.run(["git", "-C", str(REPO), "worktree", "prune"], capture_output=True)
        if success and not args.keep_temp:
            shutil.rmtree(tmp, ignore_errors=True)
        else:
            print(f"[mixed-smoke] temp root retained: {tmp}", file=sys.stderr)


if __name__ == "__main__":
    raise SystemExit(main())
