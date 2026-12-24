#!/usr/bin/env python3
"""Offline, unsigned release rehearsal. Never uploads, signs or changes versions."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import stat
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
# Explicit audit allowlist; extras are not inferred from directory contents.
RUNTIME = (
    "background.js", "content.js", "emoji.js", "engine.js", "languages.js",
    "options.css", "options.html", "options.js", "popup.css", "popup.html",
    "popup.js", "settings.js", "privacy-display.html", "privacy-display.js",
    "manifest.json", "data/bigrams.json", "data/en_dict.txt.gz",
    "data/modern_dict.json", "data/neural_lm.bin.gz", "data/ngrams.bin.gz",
    "data/ru_dict.txt.gz", "data/ru_morph.bin.gz", "data/slang_dict.json",
    "data/starter_trigrams.json", "icons/icon-128.png", "icons/icon-48.png",
)
GENERATED = {"background.js", "content.js", "engine.js", "options.js"}
MODULES = (
    "src/background/01_state_and_caches.js",
    "src/background/02_typing_stats.js",
    "src/background/03_adaptive_and_storage.js",
    "src/background/04_dictionaries_and_idb.js",
    "src/background/05_queries_and_learning.js",
    "src/background/05b_disclosure.js",
    "src/background/06_message_handlers.js",
    "src/content/01_config_and_state.js",
    "src/content/02_dom_and_tokens.js",
    "src/content/03_inline_calc.js",
    "src/content/04_caret_and_editing.js",
    "src/content/05_popup_ui.js",
    "src/content/06_selection_toolbar.js",
    "src/content/06b_typing_speed.js",
    "src/content/07_suggestions_and_actions.js",
    "src/content/08_autocorrect_and_events.js",
    "src/engine/01_constants_and_utils.js",
    "src/engine/01b_weights.js",
    "src/engine/02_index_and_symspell.js",
    "src/engine/03_cache_and_distance.js",
    "src/engine/04_grammar_and_phrases.js",
    "src/engine/04b_ru_morphology.js",
    "src/engine/04c_neural_reranker.js",
    "src/engine/04d_scoring_pipeline.js",
    "src/engine/04e_binary_ngrams.js",
    "src/engine/05_prefix_and_fuzzy.js",
    "src/engine/05b_fuzzy_layout.js",
    "src/engine/06_query_and_autocorrect.js",
    "src/engine/07_translit_and_exports.js",
    "src/options/01_dom_and_state.js",
    "src/options/01b_disclosure.js",
    "src/options/02_render_settings_and_lists.js",
    "src/options/03_diagnostics_and_stats.js",
    "src/options/04_backup_and_init.js",
    "src/options/05_event_bindings.js",
    "src/shared/01_contextual_punctuation.js",
)
SOURCE = tuple(sorted(set(RUNTIME) - GENERATED | set(MODULES) | {
    "manifest.chrome.json", "build.js", "package.json", "package-lock.json",
    "scripts/check_release_package.js",
}))
MAX_BYTES = 200_000_000  # conservative decimal AMO submission limit
FIXED_TIME = (1980, 1, 1, 0, 0, 0)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def safe_parts(name: str) -> tuple[str, ...]:
    p = PurePosixPath(name)
    if p.is_absolute() or "\\" in name or not p.parts or name != p.as_posix() or any(
        part in {".", ".."} or ":" in part for part in p.parts
    ):
        raise ValueError(f"unsafe archive name: {name!r}")
    return p.parts


def require_dir(p: Path) -> None:
    if not stat.S_ISDIR(p.lstat().st_mode):
        raise ValueError(f"not a regular directory: {p}")


def read_regular(root: Path, rel: str) -> bytes:
    parts = safe_parts(rel)
    require_dir(root)
    file = root
    for part in parts[:-1]:
        file = file / part
        require_dir(file)
    file = file / parts[-1]
    info = file.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_BYTES:
        raise ValueError(f"not an approved regular file: {rel}")
    fd = os.open(file, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    with os.fdopen(fd, "rb") as stream:
        opened = os.fstat(stream.fileno())
        if not stat.S_ISREG(opened.st_mode) or (opened.st_dev, opened.st_ino) != (info.st_dev, info.st_ino):
            raise ValueError(f"file changed while reading: {rel}")
        data = stream.read(MAX_BYTES + 1)
    if len(data) != info.st_size:
        raise ValueError(f"file size changed or exceeds limit: {rel}")
    return data


def exact_tree(root: Path, allowed: set[str], prefix: str = "") -> None:
    """Reject unexpected paths without reading or descending into them."""
    directory = root / prefix if prefix else root
    require_dir(directory)
    expected = {}
    for rel in allowed:
        if prefix and not rel.startswith(prefix + "/"):
            continue
        suffix = rel[len(prefix) + 1:] if prefix else rel
        head, sep, _ = suffix.partition("/")
        expected[head] = bool(sep)
    actual = {p.name for p in directory.iterdir()}
    if actual != set(expected):
        raise ValueError(f"{prefix or '.'}: missing={sorted(set(expected)-actual)}, unexpected={sorted(actual-set(expected))}")
    for name, is_dir in expected.items():
        relative = f"{prefix}/{name}" if prefix else name
        node = root / relative
        if is_dir:
            exact_tree(root, allowed, relative)
        elif not stat.S_ISREG(node.lstat().st_mode):
            raise ValueError(f"non-regular approved path: {relative}")


def entries(root: Path, allowed: tuple[str, ...]) -> dict[str, bytes]:
    result = {}
    total = 0
    for name in sorted(allowed):
        data = read_regular(root, name)
        total += len(data)
        if total > MAX_BYTES:
            raise ValueError("uncompressed payload exceeds rehearsal size bound")
        result[name] = data
    return result


def write_archive(file: Path, members: dict[str, bytes]) -> None:
    # Stored ZIP: byte-identical across invocations without depending on zlib.
    with zipfile.ZipFile(file, "x", compression=zipfile.ZIP_STORED, allowZip64=False) as archive:
        for name, data in sorted(members.items()):
            safe_parts(name)
            item = zipfile.ZipInfo(name, FIXED_TIME)
            item.create_system = 3
            item.external_attr = (stat.S_IFREG | 0o644) << 16
            item.compress_type = zipfile.ZIP_STORED
            archive.writestr(item, data)
    verify_archive(file, members)


def verify_archive(file: Path, members: dict[str, bytes]) -> None:
    if file.stat().st_size > MAX_BYTES:
        raise ValueError(f"archive too large for rehearsal: {file.name}")
    with zipfile.ZipFile(file, "r") as archive:
        infos = archive.infolist()
        names = [entry.filename for entry in infos]
        if names != sorted(members) or len(names) != len(set(names)):
            raise ValueError(f"archive inventory differs: {file.name}")
        for item in infos:
            safe_parts(item.filename)
            if item.is_dir() or stat.S_IFMT(item.external_attr >> 16) != stat.S_IFREG:
                raise ValueError(f"unexpected archive entry type: {item.filename}")
            if item.file_size != len(members[item.filename]) or archive.read(item) != members[item.filename]:
                raise ValueError(f"archive payload differs: {item.filename}")
        if archive.testzip() is not None:
            raise ValueError(f"CRC mismatch: {file.name}")


def snapshot(root: Path) -> dict[str, dict[str, bytes]]:
    # These directories are recursive build inputs; forbid extras before
    # reading approved entries. Do not traverse unrelated repo folders.
    for prefix in ("src", "data", "icons"):
        exact_tree(root, set(SOURCE), prefix)
    result = {}
    for target in ("firefox", "chrome"):
        directory = root / "dist" / target
        require_dir(root / "dist")
        exact_tree(directory, set(RUNTIME))
        result[target] = entries(directory, RUNTIME)
    result["source"] = entries(root, SOURCE)
    result["source"]["README.md"] = read_regular(root, "docs/AMO_SOURCE_BUILD.md")
    return result


def git_output(root: Path, *args: str) -> bytes:
    return subprocess.check_output(
        ["git", "-C", str(root), *args],
        stderr=subprocess.DEVNULL,
        env={**os.environ, "GIT_OPTIONAL_LOCKS": "0"},
    )


def checkout_identity(root: Path) -> dict[str, str]:
    """Require a clean checkout at its Git root, without disclosing dirty paths."""
    try:
        top = Path(os.fsdecode(git_output(root, "rev-parse", "--show-toplevel").strip())).resolve()
        if top != root:
            raise ValueError("candidate root is not the Git checkout root")
        if git_output(root, "status", "--porcelain", "--untracked-files=normal"):
            raise ValueError("candidate checkout is dirty; commit changes before rehearsal")
        commit = git_output(root, "rev-parse", "HEAD^{commit}").decode("ascii").strip()
        tree = git_output(root, "rev-parse", "HEAD^{tree}").decode("ascii").strip()
    except (OSError, subprocess.CalledProcessError) as exc:
        raise ValueError("candidate rehearsal requires a valid Git checkout") from exc
    return {"commit": commit, "tree": tree}


def verify_git_snapshot(root: Path, identity: dict[str, str], data: dict[str, dict[str, bytes]]) -> None:
    """Bind the allowlisted inputs to committed bytes, not just git status."""
    files = {("docs/AMO_SOURCE_BUILD.md" if name == "README.md" else name): blob
             for name, blob in data["source"].items()}
    files.update({rel: read_regular(root, rel) for rel in GENERATED})
    for rel, blob in files.items():
        try:
            committed = git_output(root, "cat-file", "blob", identity["commit"] + ":" + rel)
        except subprocess.CalledProcessError as exc:
            raise ValueError(f"candidate input is not a committed Git blob: {rel}") from exc
        if committed != blob:
            raise ValueError(f"candidate input differs from committed bytes: {rel}")
    if checkout_identity(root) != identity:
        raise ValueError("candidate checkout changed during verification")


def prepare(root: Path, output: Path, *, require_git: bool = False) -> dict:
    root = root.resolve(strict=True)
    if output.exists() or output.is_symlink():
        raise ValueError("output must be a new directory; existing files are never replaced")
    parent = output.parent.resolve(strict=True)
    if parent == root or root in parent.parents:
        raise ValueError("output must be outside the source checkout")
    output = parent / output.name
    identity = checkout_identity(root) if require_git else None
    # Validate all approved input types before invoking the repository checkers.
    # This rejects symlinked modules/resources without reading their targets.
    data = snapshot(root)
    for bundle in GENERATED:
        read_regular(root, bundle)
    # Independent existing checker verifies exact bytes, manifest variants,
    # stale packages and unknown runtime source inputs.
    subprocess.run(["node", "build.js", "check"], cwd=root, check=True)
    subprocess.run(["node", "scripts/check_release_package.js"], cwd=root, check=True)
    if snapshot(root) != data:
        raise ValueError("input changed during verification; rerun from a frozen checkout")
    if identity is not None:
        verify_git_snapshot(root, identity, data)
    version = json.loads(data["firefox"]["manifest.json"])["version"]
    if version != json.loads(data["chrome"]["manifest.json"])["version"] or not isinstance(version, str) or not version or not all(c in "0123456789." for c in version):
        raise ValueError("runtime manifest versions differ or are invalid")
    names = {
        "firefox": f"t9-{version}-firefox-UNSIGNED-REHEARSAL.xpi",
        "chrome": f"t9-{version}-chrome-UNSIGNED-REHEARSAL.zip",
        "source": f"t9-{version}-amo-source-REHEARSAL.zip",
    }
    # Assemble in a temporary directory, then deliver only complete archives.
    with tempfile.TemporaryDirectory(prefix=".t9-rehearsal-", dir=parent) as temp:
        stage = Path(temp) / "complete"
        stage.mkdir()
        summary = {"status": "NO_GO_REHEARSAL_ONLY", "version": version, "checkout": identity, "archives": {}}
        for target, name in names.items():
            dest = stage / name
            write_archive(dest, data[target])
            payload = dest.read_bytes()
            summary["archives"][target] = {
                "file": name, "bytes": len(payload), "sha256": sha(payload),
                "entries": {rel: {"bytes": len(blob), "sha256": sha(blob)} for rel, blob in sorted(data[target].items())},
            }
        (stage / "REHEARSAL.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        (stage / "SHA256SUMS").write_text("".join(f"{row['sha256']}  {row['file']}\n" for row in sorted(summary["archives"].values(), key=lambda row: row["file"])), encoding="utf-8")
        if identity is not None and checkout_identity(root) != identity:
            raise ValueError("candidate checkout changed during archive writing")
        output.mkdir()  # exclusive; never replace even an empty directory
        for file in sorted(stage.iterdir()):
            file.rename(output / file.name)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--output", type=Path, required=True, help="new directory outside checkout")
    parser.add_argument("--rehearsal", action="store_true", required=True, help="acknowledge unsigned NO-GO rehearsal only")
    parser.add_argument("--require-git", action="store_true", help="bind rehearsal receipt to clean exact Git commit/tree")
    args = parser.parse_args()
    try:
        summary = prepare(args.root, args.output, require_git=args.require_git)
        for target, row in summary["archives"].items():
            print(f"{target}: {row['file']} ({len(row['entries'])} files, {row['bytes']} bytes) sha256={row['sha256']}")
        if summary["checkout"] is not None:
            print(f'checkout: commit={summary["checkout"]["commit"]} tree={summary["checkout"]["tree"]}')
        print("NO GO: local unsigned rehearsal only; rights, versions, consent and store acceptance are separate gates.")
    except (OSError, ValueError, subprocess.CalledProcessError, zipfile.BadZipFile) as exc:
        parser.exit(1, f"FAIL: {exc}\n")


if __name__ == "__main__":
    main()
