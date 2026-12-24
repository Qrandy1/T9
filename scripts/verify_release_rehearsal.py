#!/usr/bin/env python3
"""Compare an independently rebuilt source archive against local rehearsal ZIP/XPI."""
import argparse
import json
from pathlib import Path
import zipfile

from prepare_release_rehearsal import RUNTIME, SOURCE, exact_tree, entries, read_regular, require_dir, sha, verify_archive

def verify(archives: Path, rebuilt: Path) -> None:
    require_dir(rebuilt)
    require_dir(rebuilt / "dist")
    report = json.loads(read_regular(archives, "REHEARSAL.json"))
    if report.get("status") != "NO_GO_REHEARSAL_ONLY" or set(report["archives"]) != {"firefox", "chrome", "source"}:
        raise ValueError("not a local rehearsal receipt")
    version = report["version"]
    if not isinstance(version, str) or not version or not all(c in "0123456789." for c in version):
        raise ValueError("invalid version")
    names = {
        "firefox": f"t9-{version}-firefox-UNSIGNED-REHEARSAL.xpi",
        "chrome": f"t9-{version}-chrome-UNSIGNED-REHEARSAL.zip",
        "source": f"t9-{version}-amo-source-REHEARSAL.zip",
    }
    for target, filename in names.items():
        row = report["archives"][target]
        blob = read_regular(archives, filename)
        if row["file"] != filename or row["bytes"] != len(blob) or row["sha256"] != sha(blob):
            raise ValueError(f"{target}: archive differs from receipt")
        if target == "source":
            data = entries(rebuilt, tuple(SOURCE) + ("README.md",))
        else:
            directory = rebuilt / "dist" / target
            exact_tree(directory, set(RUNTIME))
            data = entries(directory, RUNTIME)
        inventory = {name: {"bytes": len(value), "sha256": sha(value)} for name, value in data.items()}
        if inventory != row["entries"]:
            raise ValueError(f"{target}: independently rebuilt input inventory differs")
        verify_archive(archives / filename, data)
        print(f"PASS {target}: {len(data)} exact entries match independent build; archive SHA-256 matches receipt")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archives", type=Path, required=True)
    parser.add_argument("--rebuilt", type=Path, required=True)
    args = parser.parse_args()
    try:
        verify(args.archives, args.rebuilt)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as exc:
        parser.exit(1, f"FAIL: {exc}\n")

if __name__ == "__main__":
    main()
