"""Measure synthetic native pipeline stages, with no downloads or GPU usage.

Run larger profiles on a separate Linux host while the Windows PC is busy.
This script deliberately never runs by default in unit tests.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time

from make_fixtures import generate
import run_native

def measured_stage(metrics, name, *args):
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    cmd = [sys.executable, "-B", str(run_native.ROOT / name), *map(str, args)]
    start = time.perf_counter()
    process = subprocess.Popen(cmd, cwd=run_native.ROOT, env=env)
    peak = None
    method = "not_supported"
    if sys.platform.startswith("linux"):
        # wait4 gives this exact child's resource use, not a cumulative peak
        # of a group of earlier measurements.
        _, status, usage = os.wait4(process.pid, 0)
        process.returncode = os.waitstatus_to_exitcode(status)
        peak = usage.ru_maxrss * 1024  # Linux reports KiB.
        method = "wait4.ru_maxrss"
    elif sys.platform == "win32":
        import ctypes as c
        from ctypes import wintypes as w
        class Counters(c.Structure):
            _fields_ = [("cb", w.DWORD), ("PageFaultCount", w.DWORD),
                        *[(key, c.c_size_t) for key in (
                            "PeakWorkingSetSize", "WorkingSetSize", "QuotaPeakPagedPoolUsage",
                            "QuotaPagedPoolUsage", "QuotaPeakNonPagedPoolUsage",
                            "QuotaNonPagedPoolUsage", "PagefileUsage", "PeakPagefileUsage")]]
        get_info = c.WinDLL("psapi", use_last_error=True).GetProcessMemoryInfo
        get_info.argtypes = [w.HANDLE, c.POINTER(Counters), w.DWORD]
        get_info.restype = w.BOOL
        method = "GetProcessMemoryInfo.PeakWorkingSetSize (sampled 20ms)"
        while True:
            counters = Counters()
            counters.cb = c.sizeof(counters)
            if get_info(w.HANDLE(int(process._handle)), c.byref(counters), counters.cb):
                peak = max(peak or 0, counters.PeakWorkingSetSize)
            if process.poll() is not None:
                break
            time.sleep(0.02)
    else:
        process.wait()
    elapsed = time.perf_counter() - start
    metrics.append({"stage": name, "seconds": round(elapsed, 4), "peak_rss_bytes": peak,
                    "peak_method": method, "exit": process.returncode})
    if process.returncode:
        print(json.dumps({"status": "blocked", "measurements": metrics}, sort_keys=True), flush=True)
        raise run_native.PipelineError(f"{name} failed with exit {process.returncode}")

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root", required=True, type=Path, help="new directory outside the repository")
    p.add_argument("--records", type=int, default=160)
    p.add_argument("--words-per-record", type=int, default=32)
    p.add_argument("--profile", choices=("local","all"), default="all")
    args = p.parse_args()
    root = run_native.make_root(args.root)
    start = time.perf_counter()
    manifest = generate(root / "input", args.records, args.words_per_record, args.profile)
    fixture_time = time.perf_counter() - start
    metrics = []
    receipt = run_native.run(manifest, root / "run", invoke_stage=lambda name, *a: measured_stage(metrics, name, *a))
    g1 = run_native.read_json(root / "run/g1/intake_receipt.json")
    g2 = run_native.read_json(root / "run/g2/process_receipt.json")
    g3 = run_native.read_json(root / "run/g3/ngram_receipt.json")
    result = {"status":"synthetic-benchmark-complete","profile":args.profile,
              "generator_records":args.records,"words_per_record":args.words_per_record,
              "fixture_seconds":round(fixture_time,4),"stages":metrics,"toolchain":receipt["toolchain"],
              "g1_accepted":g1["accepted_records"], "g1_rejected":g1["rejected_records"],
              "g2_counts":g2["counts"],"g2_dedup_work":g2["dedup_work"],"g3_t9ng":g3["t9ng"],
              "outputs":receipt["outputs"]}
    encoded = run_native.canonical(result)
    with (root / "measurements.json").open("xb") as f:
        f.write(encoded)
    print(encoded.decode("utf-8"), end="")
if __name__ == "__main__":
    main()
