#!/usr/bin/env python3
"""Build a pinned, unsigned Firefox-only package and independently rebuild its source ZIP.

Rehearsal is never upload-ready. Release packaging requires the existing strict
provenance gate, a separate owner approval record, and committed release notices.
No store calls/signing. The only installation is npm ci from the exact lockfile.
"""
from __future__ import annotations

import argparse
import json
import os
import platform
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
import zipfile

sys.dont_write_bytecode = True

from prepare_release_rehearsal import (
    GENERATED, RUNTIME, SOURCE, checkout_identity, entries, exact_tree, git_output,
    read_regular, require_dir, sha, verify_archive, write_archive,
)

ROOT = Path(__file__).resolve().parents[1]
VERSION = "1.0.0"
TESTED_FIREFOX_MINIMUM = "153.9.0"
GECKO_ID = "ru-t9@dev.local"
README = "docs/AMO_FIREFOX_SOURCE_BUILD.md"
PREFLIGHT = "scripts/check_release_preflight.js"
RIGHTS_CHECK = "scripts/check_release_provenance.js"
RIGHTS_LOCK = "docs/RELEASE_PROVENANCE_LOCK.json"
PACKAGER_CODE = "scripts/prepare_firefox_release.py"
ARCHIVE_HELPER = "scripts/prepare_release_rehearsal.py"
# The Chrome manifest is retained ONLY as a source version-consistency input.
# No Chrome build outputs, research files, raw corpora or test examples are archived.
SOURCE_FILES = tuple(sorted(set(SOURCE) | {PREFLIGHT}))
NOTICES = ("LICENSE", "NOTICE")
# Clean artwork from 2d601bc. Only the three build inputs are extra review
# files. Keep the runtime, staging SOURCE_FILES and rehearsal inventories fixed.
ARTWORK_SOURCES = {
    "artwork/firefox/mark.svg": "ffa7c3415837d545588e4f5adbefa3d61445de9179810d989e4e0fd68f3470f0",
    "artwork/firefox/words.txt": "154cb9ef1a47c32c70316537fe9c547da5aac523648ef633ab4eeec7a011d075",
    "artwork/firefox/build.py": "06c6ccda004cabb0b2e57b0666b135c2587ea481a6b4fd7316c366c7b442e697",
}
ARTWORK_OUTPUTS = {
    "emoji.js": "1f64f8d8da37fd2eee8f3274a9b05cee4d3fe966454f2b918357fb708f0a5cdc",
    "icons/icon-48.png": "ffe4d4220fcfa12fdeb72498fe74966c67baf8fcb9f9b72dd9126a79f477de03",
    "icons/icon-128.png": "7a052d7b3039bbfd1774a6eaa3bab2bbb1870bea4c1a186d3e009b1f255fa1dd",
}
HASH = re.compile(r"[0-9a-f]{40}|[0-9a-f]{64}")
REHEARSAL = "NO_GO_REHEARSAL_ONLY"
RELEASE = "OWNER_APPROVED_RIGHTS_GATE_PASS_UNSIGNED_SUBMISSION_CANDIDATE"


def run(root: Path, *argv: str, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(argv, cwd=root, check=check)


def require_identity(root: Path, commit: str, tree: str) -> dict[str, str]:
    if not HASH.fullmatch(commit) or not HASH.fullmatch(tree) or len(commit) != len(tree):
        raise ValueError("supply exact full lowercase commit and tree IDs")
    expected = {"commit": commit, "tree": tree}
    if checkout_identity(root) != expected:
        raise ValueError("checkout identity mismatch; use the approved clean commit/tree")
    return expected


def committed(root: Path, identity: dict[str, str], files: tuple[str, ...]) -> dict[str, bytes]:
    """Never use ignored/stale local source files, even if Git reports clean."""
    result = entries(root, files)
    for name, blob in result.items():
        listing = git_output(root, "ls-tree", identity["commit"], "--", name)
        if not listing.startswith((b"100644 blob ", b"100755 blob ")):
            raise ValueError(f"approved input is not a committed regular file: {name}")
        if git_output(root, "cat-file", "blob", identity["commit"] + ":" + name) != blob:
            raise ValueError(f"approved input differs from committed bytes: {name}")
    return result


def validate_manifest(raw: bytes, release: bool) -> dict:
    m = json.loads(raw)
    if not isinstance(m, dict) or type(m.get("manifest_version")) is not int or m["manifest_version"] != 3:
        raise ValueError("expected Firefox manifest V3")
    for key in ("name", "description", "version"):
        if not isinstance(m.get(key), str) or not m[key].strip():
            raise ValueError(f"manifest missing required field: {key}")
    if m["version"] != VERSION:
        raise ValueError(f"expected version {VERSION}")
    gecko = m.get("browser_specific_settings", {}).get("gecko", {})
    if not isinstance(gecko, dict) or gecko.get("id") != GECKO_ID:
        raise ValueError("unexpected Firefox Gecko ID; preserve the update identity")
    minimum = gecko.get("strict_min_version")
    if minimum != TESTED_FIREFOX_MINIMUM:
        raise ValueError(f"expected tested Firefox strict_min_version {TESTED_FIREFOX_MINIMUM}; re-evaluate any changed minimum")
    # Keep permission/security changes subject to the proven manifest and explicit approval.
    if m.get("permissions") not in (["storage"], ["storage", "activeTab"]):
        raise ValueError("unexpected Firefox permission inventory; review instead of auto-accepting")
    if m.get("host_permissions") != ["<all_urls>"]:
        raise ValueError("unexpected Firefox host permission inventory; review explicitly")
    if any(key in m for key in ("optional_host_permissions", "optional_permissions", "externally_connectable", "update_url")):
        raise ValueError("unexpected Firefox permission/connection or update mechanism")
    declaration = gecko.get("data_collection_permissions")
    if declaration is not None and declaration not in ({"required": ["none"]}, {"required": ["none"], "optional": []}):
        raise ValueError("unreviewed Firefox data declaration; do not infer a compliant alternative")
    if release and declaration is None:
        raise ValueError("release packaging requires the separately confirmed AMO data declaration")
    return {"id": GECKO_ID, "minimum": minimum, "version": VERSION,
            "permissions": m["permissions"], "declaration": declaration,
            "manifestSha256": sha(raw)}


def verify_approval(path: Path | None, identity: dict, manifest: dict) -> str:
    """Check record consistency, not a signature, identity or legal determination."""
    if path is None:
        raise ValueError("release mode requires a separate owner approval JSON record")
    path = path.absolute()
    if path.is_symlink() or path.parent != path.parent.resolve(strict=True):
        raise ValueError("owner approval path must be regular, without symlinked parents")
    payload = read_regular(path.parent, path.name)
    record = json.loads(payload)
    expected = {"schemaVersion": 1, "target": "firefox", "status": "APPROVED_FOR_PACKAGING",
                "commit": identity["commit"], "tree": identity["tree"], "version": VERSION,
                "manifestSha256": manifest["manifestSha256"]}
    if not isinstance(record, dict) or any(record.get(k) != v for k, v in expected.items()):
        raise ValueError("owner approval mismatch for exact commit/tree/version/manifest")
    for key in ("rightsEvidence", "privacyAndDeclarationEvidence", "finalCandidateEvidence"):
        value = record.get(key)
        if not isinstance(value, str) or not value.strip() or re.search(r"\bTODO\b|\[PENDING", value, re.I):
            raise ValueError(f"owner approval requires non-placeholder evidence: {key}")
    return sha(payload)


def check_rights(root: Path, release: bool) -> dict:
    # Never substitute --inventory-only for a strict release check.
    strict = run(root, "node", RIGHTS_CHECK, check=False)
    if strict.returncode == 0:
        return {"strictExit": 0, "inventoryExit": 0, "status": "RIGHTS_RECORDS_COMPLETE"}
    if release:
        raise ValueError("strict release rights gate failed; no release artifacts created")
    # A rehearsal still rejects corrupt/extra runtime resources.
    if strict.returncode != 1:
        raise ValueError("strict rights gate could not be evaluated")
    inventory = run(root, "node", RIGHTS_CHECK, "--inventory-only", check=False)
    if inventory.returncode != 0:
        raise ValueError("resource integrity gate failed; no rehearsal artifacts created")
    return {"strictExit": strict.returncode, "inventoryExit": inventory.returncode,
            "status": "RIGHTS_NO_GO_REHEARSAL_ONLY"}


def materialize(root: Path, data: dict[str, bytes]) -> None:
    root.mkdir()
    from prepare_release_rehearsal import safe_parts
    for name, blob in sorted(data.items()):
        file = root.joinpath(*safe_parts(name))
        file.parent.mkdir(parents=True, exist_ok=True)
        with file.open("xb") as stream:
            stream.write(blob)


def build_firefox(root: Path, expected_runtime: dict[str, bytes]) -> dict[str, bytes]:
    # Fresh clean source-only tree; no reuse of caller's node_modules or dist.
    run(root, "npm", "ci", "--no-audit", "--no-fund")
    run(root, "node", "build.js", "firefox")
    run(root, "node", "build.js", "check")
    run(root, "node", PREFLIGHT)
    run(root, "node", "scripts/check_release_package.js", "--target", "firefox")
    exact_tree(root / "dist" / "firefox", set(RUNTIME))
    output = entries(root / "dist" / "firefox", RUNTIME)
    if output != expected_runtime:
        raise ValueError("built Firefox payload differs from the exact committed runtime")
    return output


def archive_row(file: Path, data: dict[str, bytes]) -> dict:
    return {"file": file.name, "bytes": file.stat().st_size, "sha256": sha(file.read_bytes()),
            "entries": {rel: {"bytes": len(blob), "sha256": sha(blob)} for rel, blob in sorted(data.items())}}


def publish_stage(stage: Path, output: Path) -> None:
    """Publish a complete directory, not a series of partially visible archives.

    On POSIX, reserve the exact destination with exclusive mkdir, then atomically
    replace that own empty directory. On Windows rename refuses any existing
    destination. A failed operation leaves no partial archive set. The caller
    controls the private parent; this is not protection against a hostile peer
    changing its filesystem after the final check.
    """
    if os.name == "nt":
        stage.rename(output)
        return
    output.mkdir()
    reservation = output.lstat()
    try:
        candidate = output.lstat()
        if (candidate.st_dev, candidate.st_ino) != (reservation.st_dev, reservation.st_ino) or not stat.S_ISDIR(candidate.st_mode):
            raise ValueError("output reservation changed during publish")
        os.replace(stage, output)
    except BaseException:
        try:
            candidate = output.lstat()
            if (candidate.st_dev, candidate.st_ino) == (reservation.st_dev, reservation.st_ino):
                output.rmdir()
        except OSError:
            pass
        raise


def prepare(root: Path, output: Path, *, commit: str, tree: str, release: bool = False,
            approval: Path | None = None) -> dict:
    root = root.resolve(strict=True)
    if output.exists() or output.is_symlink():
        raise ValueError("output must be a new directory; existing files are never replaced")
    parent = output.parent.absolute()
    if parent != parent.resolve(strict=True) or parent == root or root in parent.parents:
        raise ValueError("output must be outside the checkout, under a real existing directory without symlink parents")
    output = parent / output.name
    identity = require_identity(root, commit, tree)
    for prefix in ("src", "data", "icons"):
        exact_tree(root, set(SOURCE_FILES), prefix)
    source_files = set(SOURCE_FILES)
    if release:
        source_files.update(ARTWORK_SOURCES)
    fixed_files = tuple(sorted(source_files | GENERATED | {README, RIGHTS_CHECK, RIGHTS_LOCK, PACKAGER_CODE, ARCHIVE_HELPER}))
    frozen = committed(root, identity, fixed_files)
    # --root cannot silently combine a different packager/helper revision with
    # a pinned candidate checkout.
    for rel in (PACKAGER_CODE, ARCHIVE_HELPER):
        if read_regular(Path(__file__).resolve().parent, Path(rel).name) != frozen[rel]:
            raise ValueError(f"executing packager/helper differs from bound checkout: {rel}")
    manifest = validate_manifest(frozen["manifest.json"], False)
    # This gate executes before any archives/staging are created.
    rights = check_rights(root, release)
    if release:
        manifest = validate_manifest(frozen["manifest.json"], True)
    approval_sha = verify_approval(approval, identity, manifest) if release else None
    if not release and approval is not None:
        raise ValueError("owner approval is not used by rehearsal mode")
    notices = committed(root, identity, NOTICES) if release else {}
    if release and any(not data.strip() or b"TODO" in data or b"[PENDING" in data for data in notices.values()):
        raise ValueError("release requires complete committed LICENSE/NOTICE, not placeholders")
    if release:
        for name, digest in (ARTWORK_SOURCES | ARTWORK_OUTPUTS).items():
            if sha(frozen[name]) != digest:
                raise ValueError(f"Firefox artwork differs from reviewed source or output: {name}")
    source = {name: frozen[name] for name in source_files}
    mode = RELEASE if release else REHEARSAL
    instruction = frozen[README].decode("utf-8")
    if instruction.count("@PACKAGING_STATUS@") != 1:
        raise ValueError("source instructions require exactly one packaging status placeholder")
    source["README.md"] = instruction.replace("@PACKAGING_STATUS@", mode).encode("utf-8")
    source.update(notices)
    expected_runtime = {name: frozen[name] for name in RUNTIME}
    # Capture actual versions; successful byte equality does not imply other hosts
    # will reproduce the same payload.
    toolchain = {"node": subprocess.check_output(["node", "--version"], text=True).strip(),
                 "npm": subprocess.check_output(["npm", "--version"], text=True).strip(),
                 "python": platform.python_version(), "system": platform.system(),
                 "machine": platform.machine(),
                 "esbuildLocked": json.loads(frozen["package-lock.json"])["packages"]["node_modules/esbuild"]["version"]}
    names = {
        "firefox": f"t9-{VERSION}-firefox-UNSIGNED-{'SUBMISSION-CANDIDATE' if release else REHEARSAL}.xpi",
        "source": f"t9-{VERSION}-amo-source-{'SUBMISSION-CANDIDATE' if release else REHEARSAL}.zip",
    }

    with tempfile.TemporaryDirectory(prefix=".t9-firefox-release-", dir=parent) as temp:
        temp = Path(temp)
        stage = temp / "complete"
        stage.mkdir()
        a = temp / "fresh-source"
        materialize(a, source)
        runtime = build_firefox(a, expected_runtime)
        # Append only explicitly allowlisted, rights-gated committed notices.
        # The existing 26-file runtime gate above stays intact.
        runtime.update(notices)
        write_archive(stage / names["firefox"], runtime)
        write_archive(stage / names["source"], source)

        # Verify exact original bytes, then independently extract the actual ZIP
        # into a separate clean tree, not the first build directory.
        verify_archive(stage / names["source"], source)
        b = temp / "independent-source"
        with zipfile.ZipFile(stage / names["source"]) as z:
            extracted = {name: z.read(name) for name in sorted(source)}
        materialize(b, extracted)
        rebuilt = build_firefox(b, expected_runtime)
        rebuilt.update({name: extracted[name] for name in notices})
        verify_archive(stage / names["firefox"], rebuilt)

        if require_identity(root, commit, tree) != identity or committed(root, identity, fixed_files) != frozen:
            raise ValueError("checkout changed during Firefox packaging")
        if release:
            if committed(root, identity, NOTICES) != notices or verify_approval(approval, identity, manifest) != approval_sha:
                raise ValueError("approval or notices changed during packaging")
            check_rights(root, True)

        summary = {"schemaVersion": 1, "status": mode, "checkout": identity, "target": "firefox",
                   "version": VERSION, "manifest": manifest, "rightsGate": rights, "toolchain": toolchain,
                   "ownerApprovalSha256": approval_sha, "unsigned": True, "uploaded": False,
                   "packagingInputsSha256": {name: sha(frozen[name]) for name in
                                             (PACKAGER_CODE, ARCHIVE_HELPER, RIGHTS_CHECK, RIGHTS_LOCK, README)},
                   "verifiedIndependentSourceRebuild": True,
                   "archives": {target: archive_row(stage / name, runtime if target == "firefox" else source)
                                for target, name in sorted(names.items())}}
        (stage / "RECEIPT.json").write_text(json.dumps(summary, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        (stage / "README.txt").write_text(
            mode + "\nUnsigned local artifact; no store signing/upload has taken place.\n"
            + ("Never upload a rehearsal. Rights, consent, declarations and store acceptance remain separate gates.\n"
               if not release else "Separate authorization and owner/store review remain required for submission and publication.\n"),
            encoding="utf-8")
        (stage / "SHA256SUMS").write_text("".join(
            f"{row['sha256']}  {row['file']}\n" for row in sorted(summary["archives"].values(), key=lambda row: row["file"])),
            encoding="utf-8")

        publish_stage(stage, output)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--output", type=Path, required=True, help="new directory outside checkout")
    parser.add_argument("--commit", required=True, help="exact full approved test/release commit")
    parser.add_argument("--tree", required=True, help="exact full tree ID")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--rehearsal", action="store_true", help="unsigned NO-GO rehearsal only")
    mode.add_argument("--release", action="store_true", help="strict rights + owner approval; still unsigned")
    parser.add_argument("--approval", type=Path, help="separate owner approval record for strict release mode")
    args = parser.parse_args()
    try:
        summary = prepare(args.root, args.output, commit=args.commit, tree=args.tree,
                          release=args.release, approval=args.approval)
        print(summary["status"])
        for target, row in summary["archives"].items():
            print(f"{target}: {row['file']} ({len(row['entries'])} exact entries) SHA-256={row['sha256']}")
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError, zipfile.BadZipFile) as exc:
        parser.exit(1, f"FAIL: {exc}\n")


if __name__ == "__main__":
    main()
