#!/usr/bin/env python3
"""Reproducible next-run pipeline wrapper for the scalable G4 GTX 1650 profile.

Subcommands:
  bridge   Run g4_local_launcher.py bridge (local adapter only, no training)
           on an exact G2 dir, write next_run_plan.json with exact pins,
           schedule/ETA, disk budget, authorization bindings and commands.
  run      Invoke g4_local_launcher.py run with the exact plan pins and an
           externally issued owner authorization (never creates authorization).
  package  Validate a completed launcher run (nested v2 parity PASS, hashes,
           checkpoint identity) and build one private handoff ZIP.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import time
import zipfile

HERE = Path(__file__).resolve().parent
DEFAULT_PROFILE = HERE / "profiles" / "mixed_scalable_gtx1650_fp32.json"
DEFAULT_LAUNCHER = HERE / "g4_local_launcher.py"
HEX64 = set("0123456789abcdef")


def load_launcher():
    spec = importlib.util.spec_from_file_location("g4_local_launcher", HERE / "g4_local_launcher.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def sha256_file(path):
    h = hashlib.sha256()
    with Path(path).open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def check(cond, msg):
    if not cond:
        raise RuntimeError("REFUSED: " + msg)


def is_hex64(value):
    return isinstance(value, str) and len(value) == 64 and all(c in HEX64 for c in value)


def parse_last_status_json(text):
    dec = json.JSONDecoder()
    found = None
    for i, ch in enumerate(text):
        if ch != "{":
            continue
        try:
            obj, _ = dec.raw_decode(text[i:])
        except Exception:
            continue
        if isinstance(obj, dict) and "status" in obj:
            found = obj
    check(found is not None, "launcher printed no status JSON")
    return found


def run_cmd(cmd, cwd, log_path=None):
    cp = subprocess.run([str(x) for x in cmd], cwd=str(cwd), capture_output=True, text=True,
                        encoding="utf-8", errors="replace")
    if log_path is not None:
        Path(log_path).write_text(
            "$ " + " ".join(str(x) for x in cmd) + f"\n[exit={cp.returncode}]\n"
            + cp.stdout + ("\n--- stderr ---\n" + cp.stderr if cp.stderr else ""),
            encoding="utf-8",
        )
    return cp


def profile_info(profile_path):
    p = Path(profile_path).expanduser().resolve()
    check(p.is_file(), f"profile not found: {p}")
    obj = read_json(p)
    profile = obj.get("profile")
    check(isinstance(profile, str) and profile, "profile name missing")
    return p, profile, sha256_file(p)


def workspace_paths(args):
    work = Path(args.work_root).expanduser().resolve()
    return work, work / "bridge", work / "bridge_state", work / "output", work / "run_state"


def cmd_bridge(args):
    launcher = load_launcher()
    py = str(Path(args.python).resolve())
    profile, profile_name, profile_sha = profile_info(args.profile)
    repo = Path(args.repo).expanduser().resolve()
    g2 = Path(args.g2_dir).expanduser().resolve()
    work = Path(args.work_root).expanduser().resolve()
    check(not work.exists(), f"work-root must be new/empty: {work}")
    bridge = work / "bridge"
    bridge_state = work / "bridge_state"
    work.mkdir(parents=True, exist_ok=False)
    cmd = [
        py, "-B", str(Path(args.launcher).resolve()), "bridge",
        "--repo", str(repo),
        "--expected-commit", args.expected_commit,
        "--config", str(profile),
        "--config-sha256", profile_sha,
        "--expected-profile", profile_name,
        "--torch-site", args.torch_site,
        "--python", py,
        "--bridge-dir", str(bridge),
        "--state-dir", str(bridge_state),
        "--g2-dir", str(g2),
    ]
    cp = run_cmd(cmd, cwd=HERE, log_path=work / "bridge_console.log")
    check(cp.returncode == 0, f"launcher bridge refused (exit {cp.returncode}): {cp.stderr[-1000:]}")
    status = parse_last_status_json(cp.stdout)
    check(status.get("status") == "bridge_ready", "bridge did not reach bridge_ready")
    sampler_version = (status.get("schedule") or {}).get("sampler_version")
    check(sampler_version == "clean-short-doc-sampler-v1",
          f"bridge schedule sampler_version is not clean-short-doc-sampler-v1: {sampler_version!r}")
    auth = read_json(bridge_state / "authorization_bindings.json")
    check(auth["config_sha256"] == profile_sha
          and auth["profile"] == profile_name
          and auth["bridge_receipt_sha256"] == status["bridge_receipt_sha256"],
          "bridge state bindings mismatch")
    rec = read_json(bridge / "bridge_receipt.json")
    g2_bytes = int(rec["input"].get("g2_train_bytes", 0)) + int(rec["input"].get("g2_validation_bytes", 0)) + (g2 / "process_receipt.json").stat().st_size
    bridge_bytes = sum(p.stat().st_size for p in bridge.iterdir() if p.is_file())
    fixed_output = (
        2 * 138_161_899 + 8_705_212 + 459 + 1_638 + 20_000 + 9_000_000
    )
    total_disk = g2_bytes + bridge_bytes + fixed_output
    rec_mb = max(2048, int(__import__("math").ceil((total_disk + 1024 ** 3) / (1024 ** 3)) * 1024))
    bindings = auth["bindings"]
    owner_fields = {
        "schema_version": 1,
        "authorization_kind": "owner-model-training-authorization",
        "decision": "owner-approved-clean-neural-v2-training",
        "scope": ["model_training"],
        "model_training_allowed": True,
        "production_replacement_allowed": False,
        "distribution_allowed": False,
        "dataset_distribution_allowed": False,
        "weights_distribution_allowed": False,
        "approved_at_utc": "<OWNER_UTC_TIMESTAMP_REQUIRED>",
        **bindings,
    }
    run_cmd_line = (
        f'& "{py}" -B "{Path(args.launcher).resolve()}" --repo "{repo}" '
        f'--expected-commit {args.expected_commit} --config "{profile}" '
        f'--config-sha256 {profile_sha} --expected-profile {profile_name} '
        f'--torch-site "{args.torch_site}" --python "{py}" '
        f'--bridge-dir "{bridge}" --bridge-sha256 {status["bridge_receipt_sha256"]} '
        f'--owner-authorization "<OWNER_AUTHORIZATION.json>" '
        f'--owner-authorization-sha256 "<OWNER_AUTHORIZATION_SHA256>" '
        f'--output-dir "{work / "output"}" --state-dir "{work / "run_state"}" '
        f'--g2-dir "{g2}" --min-free-disk-mb {rec_mb} run'
    )
    plan = {
        "schema": "t9.g4-next-run-plan.v1",
        "created_at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "status": "bridge_ready_authorization_required",
        "synthetic_only": False,
        "repo": str(repo),
        "checkout_commit": args.expected_commit,
        "profile": profile_name,
        "profile_path": str(profile),
        "config_sha256": profile_sha,
        "sampler_version": sampler_version,
        "g2_dir": str(g2),
        "g2_mode": rec["input"].get("g2_mode"),
        "g2_receipt_sha256": rec["input"].get("g2_receipt_sha256"),
        "g2_train_lexical_tokens": rec["train"]["lexical_tokens"],
        "g2_validation_lexical_tokens": rec["validation"]["lexical_tokens"],
        "bridge_dir": str(bridge),
        "bridge_receipt_sha256": status["bridge_receipt_sha256"],
        "identity_sha256": status["identity_sha256"],
        "schedule": status["schedule"],
        "initial_eta": status["initial_eta"],
        "authorization_bindings_file": str(bridge_state / "authorization_bindings.json"),
        "authorization_bindings_canonical_sha256": hashlib.sha256(
            (json.dumps(bindings, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")
        ).hexdigest(),
        "authorization_bindings": bindings,
        "owner_authorization_template_NOT_AN_AUTHORIZATION": owner_fields,
        "disk_budget": {
            "g2_bytes": g2_bytes,
            "bridge_files_bytes": bridge_bytes,
            "fixed_output_checkpoints_handoff_est_bytes": fixed_output,
            "total_working_est_bytes": total_disk,
            "recommended_min_free_disk_mb": rec_mb,
        },
        "memory_requirements": {
            "min_free_vram_mb_launcher_default": 2000,
            "min_free_ram_mb_launcher_default": 1024,
            "recommended_free_ram_mb": 4096,
            "measured_peak_cuda_allocated_bytes": 795_863_040,
            "measured_peak_rss_bytes": 1_849_585_664,
            "note": "check fresh preflight; Dot3/desktop load can reduce free RAM/VRAM",
        },
        "work_root": str(work),
        "commands": {
            "owner_authorization_validation": (
                f'python -B "{Path(args.launcher).resolve()}" ... run (launcher verifies canonical owner authorization)'
            ),
            "run_after_owner_authorization": run_cmd_line,
            "export_only_if_parity_issue": (
                f'train_clean_v2.py --export-only with exact same pins and new private dir (never retrain)'
            ),
            "package_handoff": (
                f'python -B "{__file__}" package --profile "{profile}" --output-dir "{work / "output"}" '
                f'--state-dir "{work / "run_state"}" --bridge-dir "{bridge}" '
                f'--owner-authorization "<OWNER_AUTHORIZATION.json>" '
                f'--zip-out "{work / "G4_scalable_handoff.zip"}"'
            ),
        },
        "notes": [
            "Bridge is local adapter output only; no real training ran and no owner authorization was created.",
            "Owner must issue the canonical owner authorization externally with exact bindings and approved_at_utc.",
            "Launcher run enforces exact commit/config/bridge/owner-SHA pins, CUDA/GPU/VRAM/RAM/disk preflight and both v2 parity gates.",
            "Never lower thresholds; disk minimum is raised for larger scales when needed.",
        ],
    }
    plan_path = work / "next_run_plan.json"
    plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps({
        "status": "bridge_ready_authorization_required",
        "plan": str(plan_path),
        "profile": profile_name,
        "config_sha256": profile_sha,
        "bridge_receipt_sha256": status["bridge_receipt_sha256"],
        "identity_sha256": status["identity_sha256"],
        "schedule": status["schedule"],
        "initial_eta": status["initial_eta"],
        "recommended_min_free_disk_mb": rec_mb,
    }, ensure_ascii=False, indent=2, sort_keys=True))
    return 0


def cmd_run(args):
    work = Path(args.work_root).expanduser().resolve()
    plan_path = work / "next_run_plan.json"
    check(plan_path.is_file(), f"next_run_plan.json missing: {plan_path}")
    plan = read_json(plan_path)
    py = str(Path(args.python).resolve())
    profile = Path(plan["profile_path"]).resolve()
    repo = Path(plan["repo"]).resolve()
    check(repo.is_dir(), f"planned Savant repo not found: {repo}")
    owner = Path(args.owner_authorization).expanduser().resolve()
    check(owner.is_file(), f"owner authorization not found: {owner}")
    check(is_hex64(args.owner_authorization_sha256), "--owner-authorization-sha256 must be 64-hex")
    check(sha256_file(owner) == args.owner_authorization_sha256,
          "owner authorization file SHA mismatch")
    check(Path(plan["profile_path"]).is_file()
          and sha256_file(plan["profile_path"]) == plan["config_sha256"],
          "profile SHA differs from pinned plan")
    cmd = [
        py, "-B", str(Path(args.launcher).resolve()), "run",
        "--repo", str(repo),
        "--expected-commit", plan["checkout_commit"],
        "--config", str(profile),
        "--config-sha256", plan["config_sha256"],
        "--expected-profile", plan["profile"],
        "--torch-site", args.torch_site,
        "--python", py,
        "--bridge-dir", plan["bridge_dir"],
        "--bridge-sha256", plan["bridge_receipt_sha256"],
        "--owner-authorization", str(owner),
        "--owner-authorization-sha256", args.owner_authorization_sha256,
        "--output-dir", str(Path(args.output_dir).expanduser().resolve() if args.output_dir else work / "output"),
        "--state-dir", str(Path(args.state_dir).expanduser().resolve() if args.state_dir else work / "run_state"),
        "--g2-dir", plan["g2_dir"],
        "--min-free-disk-mb", str(plan["disk_budget"]["recommended_min_free_disk_mb"]),
    ]
    cp = run_cmd(cmd, cwd=HERE, log_path=work / "run_console.log")
    if cp.returncode != 0:
        sys.stderr.write(cp.stderr[-3000:])
        sys.stderr.write(cp.stdout[-1000:])
        return cp.returncode
    status = parse_last_status_json(cp.stdout)
    print(json.dumps(status, ensure_ascii=False, indent=2, sort_keys=True))
    return 0


def cmd_package(args):
    launcher = load_launcher()
    out = Path(args.output_dir).expanduser().resolve()
    state = Path(args.state_dir).expanduser().resolve()
    bridge = Path(args.bridge_dir).expanduser().resolve()
    profile = Path(args.profile).expanduser().resolve()
    owner = Path(args.owner_authorization).expanduser().resolve()
    zip_out = Path(args.zip_out).expanduser().resolve()
    check(not zip_out.exists(), f"zip output already exists: {zip_out}")
    for p in (out / "neural_lm.bin.gz", out / "training_receipt.json",
              out / "local_launch_manifest.json", state / "final_manifest.json",
              state / "parity_result.json", bridge / "vocab.json",
              bridge / "bridge_receipt.json", profile, owner):
        check(p.is_file(), f"required handoff input missing: {p}")
    final_bytes = (state / "final_manifest.json").read_bytes()
    check(final_bytes == (out / "local_launch_manifest.json").read_bytes(),
          "state final_manifest differs from output local_launch_manifest")
    final = json.loads(final_bytes)
    check(final.get("status") == "launcher_complete", "final manifest status is not launcher_complete")
    check(final.get("quality_claim") is False
          and final.get("production_replacement_allowed") is False
          and final.get("distribution_allowed") is False,
          "final manifest safety flags invalid")
    check(final.get("sampler_version") == "clean-short-doc-sampler-v1",
          f"fresh handoff requires clean-short-doc-sampler-v1, got {final.get('sampler_version')!r}")
    ec = final.get("exact_checks") or {}
    check(ec.get("sampler_version") == "clean-short-doc-sampler-v1",
          "final manifest exact_checks sampler_version mismatch")
    profile_sha = sha256_file(profile)
    check(ec.get("config_sha256") == profile_sha, "profile SHA differs from final manifest")
    check(ec.get("profile") == read_json(profile).get("profile"), "profile name mismatch")
    check(sha256_file(bridge / "bridge_receipt.json") == ec.get("bridge_receipt_sha256"),
          "bridge receipt SHA differs from final manifest")
    check(sha256_file(owner) == ec.get("owner_authorization_sha256"),
          "owner authorization SHA differs from final manifest")
    receipt = read_json(out / "training_receipt.json")
    model_sha = sha256_file(out / "neural_lm.bin.gz")
    check(receipt.get("model_output", {}).get("sha256") == model_sha,
          "training receipt model SHA mismatch")
    parity = read_json(state / "parity_result.json")
    check(parity.get("model_sha256") == model_sha, "parity model SHA mismatch")
    launcher.verify_parity_result(parity, {"model_output": {"sha256": model_sha}})
    check(final.get("parity", {}).get("status") == "t9nl-js-parity-ok",
          "final manifest parity status not ok")
    check(final.get("parity", {}).get("quantized_python_vs_js") == parity["quantized_python_vs_js"]
          and final.get("parity", {}).get("fp32_to_quantized_fidelity") == parity["fp32_to_quantized_fidelity"],
          "final manifest nested parity differs from parity_result.json")
    check(final["parity"].get("sha256") == sha256_file(state / "parity_result.json"),
          "final manifest parity_result SHA mismatch")
    check(launcher.verify_output_receipt(out, ec["config_sha256"],
                                        {"receipt_sha256": ec["bridge_receipt_sha256"],
                                         "br": {"receipt": read_json(bridge / "bridge_receipt.json")}},
                                        ec.get("identity_sha256"), ec.get("profile"))[0]
          .get("profile") == ec.get("profile"),
          "output receipt validation failed")
    model_manifest_path = out / receipt["model_output"]["manifest_file"]
    probe_path = out / receipt["model_output"]["parity_file"]
    check(model_manifest_path.is_file(), "model manifest missing")
    check(sha256_file(model_manifest_path) == receipt["model_output"]["manifest_sha256"],
          "model manifest SHA mismatch")
    check(sha256_file(probe_path) == receipt["model_output"]["parity_sha256"], "probe SHA mismatch")
    check(read_json(probe_path).get("schema_version") == 2, "probe is not v2")
    files = [
        ("neural_lm.bin.gz", out / "neural_lm.bin.gz"),
        ("neural_lm.bin.gz.manifest.json", model_manifest_path),
        ("training_receipt.json", out / "training_receipt.json"),
        ("bridge_receipt.json", bridge / "bridge_receipt.json"),
        (profile.name, profile),
        ("vocab.json", bridge / "vocab.json"),
        ("owner_model_training_authorization.json", owner),
        ("parity_probe.json", probe_path),
        ("parity_result.json", state / "parity_result.json"),
        ("final_manifest.json", state / "final_manifest.json"),
    ]
    if (out / "original_training_receipt.json").is_file():
        files.append(("original_training_receipt.json", out / "original_training_receipt.json"))
    file_entries = []
    for arc, src in files:
        file_entries.append({"name": arc, "bytes": src.stat().st_size, "sha256": sha256_file(src)})
    handoff = {
        "schema": "t9.g4-private-handoff.v1",
        "created_at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "status": "launcher_complete",
        "profile": ec["profile"],
        "config_sha256": profile_sha,
        "checkout_commit": ec.get("checkout_commit"),
        "bridge_receipt_sha256": ec["bridge_receipt_sha256"],
        "owner_authorization_sha256": ec["owner_authorization_sha256"],
        "identity_sha256": ec["identity_sha256"],
        "sampler_version": final.get("sampler_version"),
        "model_sha256": model_sha,
        "parity": final["parity"],
        "files": file_entries,
        "checkpoints_retained_not_in_archive": final.get("checkpoints"),
        "checkpoint_identity": final.get("checkpoint_identity"),
        "quality_claim": False,
        "production_replacement_allowed": False,
        "distribution_allowed": False,
        "note": "Private handoff built from validated launcher final manifest; checkpoints remain on PC.",
    }
    with zipfile.ZipFile(zip_out, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for arc, src in files:
            z.write(src, arcname=arc)
        z.writestr("handoff_manifest.json",
                   (json.dumps(handoff, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8"))
    with zipfile.ZipFile(zip_out) as z:
        check(z.testzip() is None, "handoff ZIP CRC verification failed")
        names = set(z.namelist())
        check(all(e["name"] in names for e in file_entries) and "handoff_manifest.json" in names,
              "handoff ZIP contents incomplete")
        for e in file_entries:
            check(hashlib.sha256(z.read(e["name"])).hexdigest() == e["sha256"],
                  "handoff ZIP member SHA mismatch: " + e["name"])
    print(json.dumps({
        "status": "private_handoff_ready",
        "zip": str(zip_out),
        "zip_bytes": zip_out.stat().st_size,
        "zip_sha256": sha256_file(zip_out),
        "handoff_manifest_sha256": hashlib.sha256(
            (json.dumps(handoff, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8")
        ).hexdigest(),
        "model_sha256": model_sha,
        "files": file_entries,
    }, ensure_ascii=False, indent=2, sort_keys=True))
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="command", required=True)
    b = sub.add_parser("bridge")
    b.add_argument("--repo", required=True)
    b.add_argument("--expected-commit", required=True)
    b.add_argument("--profile", default=str(DEFAULT_PROFILE))
    b.add_argument("--g2-dir", required=True)
    b.add_argument("--work-root", required=True)
    b.add_argument("--torch-site", default="")
    b.add_argument("--python", default=sys.executable)
    b.add_argument("--launcher", default=str(DEFAULT_LAUNCHER))
    b.set_defaults(func=cmd_bridge)

    r = sub.add_parser("run")
    r.add_argument("--work-root", required=True)
    r.add_argument("--owner-authorization", required=True)
    r.add_argument("--owner-authorization-sha256", required=True)
    r.add_argument("--output-dir", default="")
    r.add_argument("--state-dir", default="")
    r.add_argument("--torch-site", default="")
    r.add_argument("--python", default=sys.executable)
    r.add_argument("--launcher", default=str(DEFAULT_LAUNCHER))
    r.set_defaults(func=cmd_run)

    p = sub.add_parser("package")
    p.add_argument("--output-dir", required=True)
    p.add_argument("--state-dir", required=True)
    p.add_argument("--profile", required=True)
    p.add_argument("--bridge-dir", required=True)
    p.add_argument("--owner-authorization", required=True)
    p.add_argument("--zip-out", required=True)
    p.set_defaults(func=cmd_package)

    args = ap.parse_args(argv)
    try:
        return args.func(args)
    except Exception as exc:
        print(f"[pipeline] {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
