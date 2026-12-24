#!/usr/bin/env python3
"""Compare an independently rebuilt source archive against local rehearsal ZIP/XPI."""
import argparse
import json
import re
from pathlib import Path
import zipfile

from prepare_release_rehearsal import RUNTIME, SOURCE, exact_tree, entries, read_regular, require_dir, sha, verify_archive

def verify(archives: Path, rebuilt: Path, *, expected_commit: str | None = None, expected_tree: str | None = None) -> None:
    require_dir(rebuilt)
    require_dir(rebuilt / "dist")
    report = json.loads(read_regular(archives, "REHEARSAL.json"))
    if report.get("status") != "NO_GO_REHEARSAL_ONLY" or set(report["archives"]) != {"firefox", "chrome", "source"}:
        raise ValueError("not a local rehearsal receipt")
    checkout = report.get("checkout")
    if checkout is not None:
        if (not isinstance(checkout, dict) or set(checkout) != {"commit", "tree"}
                or any(not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", value)
                       for value in checkout.values())
                or len(checkout["commit"]) != len(checkout["tree"])):
            raise ValueError("invalid checkout identity in receipt")
    if expected_commit is not None or expected_tree is not None:
        if expected_commit is None or expected_tree is None:
            raise ValueError("supply both expected commit and tree")
        if checkout != {"commit": expected_commit, "tree": expected_tree}:
            raise ValueError("candidate receipt checkout identity mismatch")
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
    parser.add_argument("--expected-commit", help="expected full Git commit in external receipt")
    parser.add_argument("--expected-tree", help="expected full Git tree in external receipt")
    args = parser.parse_args()
    try:
        verify(args.archives, args.rebuilt, expected_commit=args.expected_commit, expected_tree=args.expected_tree)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as exc:
        parser.exit(1, f"FAIL: {exc}\n")

if __name__ == "__main__":
    main()
