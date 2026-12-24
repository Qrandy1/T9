"""Generate invented, publisher-shaped four-file fixtures. Never downloads data."""
from __future__ import annotations

import argparse
import bz2
import hashlib
from pathlib import Path

from intake import (PUBLISHER_SOURCE, PUBLISHER_FILES, PUBLISHER_SCOPES,
                    FIXTURE_LICENSE, FIXTURE_VERSION, canonical, absolute, safe_directory)
from make_fixtures import text_for

DATE = "2026-01-02 03:04:05"


def member(root, rel, data):
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    with p.open("xb") as f:
        f.write(data)
    return {"path": rel, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def invented_members(records=160):
    if type(records) is not int or not 40 <= records <= 32000 or records % 2:
        raise ValueError("fixture records must be even, 40..32000")
    rows = {role: [] for role in PUBLISHER_FILES}
    for i in range(records):
        lang = "ru" if i % 2 == 0 else "en"
        code = "rus" if lang == "ru" else "eng"
        sid = 3_100_000 + i
        rows[lang + "_cc0"].append(f"{sid}\t{code}\t{text_for(i, lang, 32)}\t{DATE}\n")
        if i == 0:
            parent = r"\N"
        elif i == 1:
            parent = "3100004"
        elif i == 2:
            continue  # intentionally missing base
        else:
            parent = "0"
        rows[lang + "_base"].append(f"{sid}\t{parent}\n")
    # Invented marker/quote examples, not real PII or copied text.
    rows["ru_cc0"].append(f"3199998\trus\tВымышленный пароль: ненастоящее слово\t{DATE}\n")
    rows["ru_base"].append("3199998\t0\n")
    rows["en_cc0"].append(f"3199999\teng\tInvented \"quotation marker\" only\t{DATE}\n")
    rows["en_base"].append("3199999\t0\n")
    return {role: bz2.compress("".join(text).encode("utf-8")) for role, text in rows.items()}


def generate(root, records=160, *, overrides=None):
    # Developer-only fixture writer. Overrides are for synthetic adversarial tests,
    # not a general import API; do not pass publisher downloads here.
    members = invented_members(records)
    for role, data in (overrides or {}).items():
        if role not in members or type(data) is not bytes:
            raise ValueError("unexpected synthetic fixture member")
        members[role] = data
    root = absolute(root)
    # Do not place fixture bodies in the repository or overwrite previous evidence.
    if root.is_relative_to(Path(__file__).resolve().parents[2]):
        raise ValueError("fixture output must be outside repository")
    with safe_directory(root.parent):
        root.mkdir(exist_ok=False, mode=0o700)
    prefix = f"sources/{PUBLISHER_SOURCE}/"
    artifacts = {role: member(root, prefix + filename, members[role])
                 for role, filename in PUBLISHER_FILES.items()}
    lic = member(root, prefix + "LICENSE.txt", FIXTURE_LICENSE)
    source = {"source_id": PUBLISHER_SOURCE, "adapter": "tatoeba_publisher_fixture",
              "version": FIXTURE_VERSION, "primary_url": "https://example.invalid/" + PUBLISHER_SOURCE,
              "license_expression": "LicenseRef-SyntheticOnly", "analog_license": "CC0-1.0",
              "license": lic, "artifacts": artifacts}
    snapshot = member(root, prefix + "snapshot.json", canonical({"schema_version": 1,
                                                                  "mode": "synthetic", **source}))
    source.update(snapshot=snapshot, revision=snapshot["sha256"])
    scope = member(root, "scope.json", canonical({"schema_version": 1, "mode": "synthetic",
                 "approval_kind": "fixture-only", "scopes": PUBLISHER_SCOPES,
                 "sources": [{"source_id": PUBLISHER_SOURCE, "revision": source["revision"],
                              "snapshot_sha256": snapshot["sha256"], "license_sha256": lic["sha256"]}]}))
    member(root, "manifest.json", canonical({"schema_version": 1, "mode": "synthetic",
                                             "scope": scope, "sources": [source]}))
    return root / "manifest.json"


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output", required=True)
    p.add_argument("--records", type=int, default=160)
    args = p.parse_args()
    generate(args.output, records=args.records)
    print("Invented four-member fixture generated; no real corpus or approval.")
