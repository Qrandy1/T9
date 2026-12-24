"""Native synthetic-only end-to-end prepare and replay.

No downloads, no actual-use approval or production access. A root is created
once; without a complete receipt it is an abandoned run, never a cache hit.
Use a private, stable, operator-owned temp parent on a supported platform.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import stat
import subprocess
import sys
import unicodedata
import zlib

# G1 supplies the hardened streaming reader, including native Windows handling.
from intake import file_digest, safe_read, safe_directory, absolute

ROOT = Path(__file__).resolve().parent
PARENT = ROOT.parent.parent
BASE = "cc21dd431710d88f7ee03a94b672faf157e0eddc"
RECEIPT = "pipeline_receipt.json"
STAGES = {
    "g1": {"intake.jsonl", "intake_receipt.json"},
    "g2": {"train.jsonl", "validation.jsonl", "process_receipt.json"},
    "g3": {"ru_dict.txt.gz", "en_dict.txt.gz", "observed_forms.tsv",
           "raw_bigrams.tsv", "raw_trigrams.tsv", "ngrams.bin.gz", "ngram_receipt.json"},
}
CODES = ["intake.py", "process.py", "ngrams.py", "make_fixtures.py", "make_publisher_fixture.py", "run_native.py"]

class PipelineError(Exception):
    pass

def canonical(obj):
    return (json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")

def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise PipelineError("duplicate JSON key")
        result[key] = value
    return result

def read_json(path):
    return json.loads(safe_read(path, limit=2 * 1024 * 1024).decode("utf-8"), object_pairs_hook=unique,
                      parse_constant=lambda value: (_ for _ in ()).throw(PipelineError("nonfinite JSON")))

def digest(path):
    size, sha = file_digest(path)
    return {"bytes": size, "sha256": sha}

def stable_dir(path):
    path = absolute(path)
    # Enforce the same no-follow / no-reparse backend used at intake.
    with safe_directory(path):
        return path

def make_root(output):
    output = absolute(output)
    stable_dir(output.parent)
    # Never write under the repository, even when invoked from it.
    try:
        output.relative_to(PARENT)
    except ValueError:
        pass
    else:
        raise PipelineError("output must be outside the repository")
    output.mkdir(mode=0o700, exist_ok=False)
    stable_dir(output)
    return output

def manifest_meta(manifest):
    # Only manifest metadata is read in this orchestrator. G1 admits source
    # artifact bytes after checking synthetic-only scope and snapshots.
    m = read_json(manifest)
    if not isinstance(m, dict) or m.get("mode") != "synthetic":
        raise PipelineError("real, missing, or unknown mode is not supported")
    return digest(manifest)

def inventory(root, complete):
    stable_dir(root)
    expected = set(STAGES) | ({RECEIPT} if complete else set())
    if {p.name for p in root.iterdir()} != expected:
        raise PipelineError("unexpected or missing pipeline output")
    out = {}
    for stage, files in STAGES.items():
        folder = stable_dir(root / stage)
        if {p.name for p in folder.iterdir()} != files:
            raise PipelineError(f"unexpected or missing {stage} output")
        for name in sorted(files):
            out[stage + "/" + name] = digest(folder / name)
    return out

def code_meta():
    values = {name: digest(ROOT / name) for name in CODES}
    # The unchanged code inspected for compatibility, not imported nor run.
    for rel in ("scripts/build_ngrams.py", "src/engine/04e_binary_ngrams.js"):
        values[rel] = digest(PARENT / rel)
    return values

def toolchain():
    return {"python": platform.python_version(), "implementation": platform.python_implementation(),
            "system": platform.system(), "machine": platform.machine(),
            "unicode": unicodedata.unidata_version, "zlib": zlib.ZLIB_RUNTIME_VERSION,
            "sqlite": __import__("sqlite3").sqlite_version}

def invoke(name, *args):
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    cmd = [sys.executable, "-B", str(ROOT / name), *map(str, args)]
    result = subprocess.run(cmd, cwd=str(ROOT), env=env, check=False)
    if result.returncode:
        raise PipelineError(f"{name} failed with exit {result.returncode}; no complete receipt")

def check_chain(root, outputs, manifest_sha256):
    r1 = read_json(root / "g1" / "intake_receipt.json")
    r2 = read_json(root / "g2" / "process_receipt.json")
    r3 = read_json(root / "g3" / "ngram_receipt.json")
    if any(not isinstance(r, dict) or r.get("mode") != "synthetic" for r in (r1, r2, r3)):
        raise PipelineError("stage receipt is not synthetic")
    if r1.get("manifest_sha256") != manifest_sha256 or r1.get("intake_sha256") != outputs["g1/intake.jsonl"]["sha256"]:
        raise PipelineError("G1 intake digest mismatch")
    if r2.get("train_sha256") != outputs["g2/train.jsonl"]["sha256"] or r2.get("validation_sha256") != outputs["g2/validation.jsonl"]["sha256"]:
        raise PipelineError("G2 split digest mismatch")
    if r2.get("intake_sha256") != r1["intake_sha256"] or r2.get("intake_receipt_sha256") != outputs["g1/intake_receipt.json"]["sha256"]:
        raise PipelineError("G2 upstream intake identity mismatch")
    if any(r.get("manifest_sha256") != r1.get("manifest_sha256") or r.get("scope_sha256") != r1.get("scope_sha256") for r in (r2, r3)):
        raise PipelineError("stage scope or manifest identity mismatch")
    if r3.get("status") != "complete" or r3.get("process_receipt_sha256") != outputs["g2/process_receipt.json"]["sha256"] or r3.get("train_sha256") != r2["train_sha256"] or r3.get("validation_sha256") != r2["validation_sha256"]:
        raise PipelineError("G3 upstream split identity or completion mismatch")
    artifacts = r3.get("artifacts")
    if not isinstance(artifacts, dict) or set(artifacts) != STAGES["g3"] - {"ngram_receipt.json"}:
        raise PipelineError("G3 artifact inventory mismatch")
    for name, data in artifacts.items():
        if not isinstance(data, dict) or any(data.get(key) != outputs["g3/" + name][key] for key in ("bytes", "sha256")):
            raise PipelineError("G3 artifact digest mismatch")

def run(manifest, output, *, invoke_stage=invoke):
    manifest = absolute(manifest)
    before = manifest_meta(manifest)
    codes = code_meta()
    output = make_root(output)
    # No COMPLETE receipt on exceptions, kills, missing stage, or occupied target.
    invoke_stage("intake.py", "--manifest", manifest, "--output", output / "g1")
    invoke_stage("process.py", "--input", output / "g1", "--output", output / "g2")
    invoke_stage("ngrams.py", "--input", output / "g2", "--output", output / "g3")
    outputs = inventory(output, False)
    check_chain(output, outputs, before["sha256"])
    if before != manifest_meta(manifest) or codes != code_meta():
        raise PipelineError("manifest or code changed during run")
    receipt = {"schema_version": 1, "state": "complete", "mode": "synthetic",
               "base_commit": BASE, "manifest": before, "code": codes, "toolchain": toolchain(),
               "outputs": outputs, "production_compatible": False,
               "real_input_allowed": False, "model_trained": False,
               "closed_release_test_accessed": False}
    # Exclusive complete marker: an abandoned partial directory is not reusable.
    with (output / RECEIPT).open("xb") as f:
        f.write(canonical(receipt))
        f.flush()
        os.fsync(f.fileno())
    if inventory(output, True) != outputs or read_json(output / RECEIPT) != receipt:
        raise PipelineError("post-publication verification failed")
    return receipt

def verify(manifest, existing, replay_output):
    existing = stable_dir(existing)
    receipt = read_json(existing / RECEIPT)
    if not isinstance(receipt, dict) or receipt.get("state") != "complete" or receipt.get("mode") != "synthetic":
        raise PipelineError("uncommitted or non-synthetic run")
    # Never follow paths in receipt; exact known stage files only.
    if receipt.get("outputs") != inventory(existing, True):
        raise PipelineError("output digest or inventory mismatch")
    check_chain(existing, receipt["outputs"], receipt.get("manifest", {}).get("sha256"))
    if receipt.get("manifest") != manifest_meta(absolute(manifest)) or receipt.get("code") != code_meta():
        raise PipelineError("manifest or code differs; cannot replay")
    reproduced = run(manifest, replay_output)
    if reproduced != receipt:
        raise PipelineError("replay differs (including code and toolchain); not reused")
    if inventory(existing, True) != receipt["outputs"] or read_json(existing / RECEIPT) != receipt:
        raise PipelineError("existing run changed during replay")
    return reproduced

def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    prep = sub.add_parser("run")
    prep.add_argument("--manifest", type=Path, required=True)
    prep.add_argument("--output", type=Path, required=True)
    replay = sub.add_parser("verify")
    replay.add_argument("--manifest", type=Path, required=True)
    replay.add_argument("--run", type=Path, required=True)
    replay.add_argument("--replay-output", type=Path, required=True)
    args = p.parse_args()
    try:
        result = run(args.manifest, args.output) if args.command == "run" else verify(args.manifest, args.run, args.replay_output)
        print(json.dumps({"status": "synthetic-" + args.command + "-complete",
                          "receipt_sha256": hashlib.sha256(canonical(result)).hexdigest()}, sort_keys=True))
    except Exception as exc:
        print(f"native pipeline rejected: {exc}", file=sys.stderr)
        return 1
    return 0
if __name__ == "__main__":
    raise SystemExit(main())
