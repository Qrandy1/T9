#!/usr/bin/env python3
"""Synthetic-only, offline G1–G3 preparation. No trainer/runtime execution."""
from __future__ import annotations

import argparse
import ctypes
import errno
import hashlib
import json
import os
import platform
import shutil
import stat
import sys
import tempfile
import unicodedata
import zlib
from copy import deepcopy
from pathlib import Path

from intake import intake, load_manifest, make_synthetic_manifest
from preprocess import preprocess
from artifacts import build_artifacts
from receipts import write_receipts, validate_receipts

BASE = "238bb550b74224400c3ff9ffb8433b5028cfbf1a"
REPO = Path(__file__).resolve().parents[2]
PILOT = "research/clean-corpus-pilot"
CODE_FILES = tuple(f"{PILOT}/{name}" for name in (
    "run_pilot.py", "intake.py", "preprocess.py", "artifacts.py", "receipts.py",
)) + (
    "research/clean-corpus-registry/validate_registry.py",
    "research/clean-corpus-registry/registry.schema.json",
    "scripts/train_neural_lm.py",
    "scripts/TRAINING_PROTOCOL.md",
)


class PilotError(ValueError):
    """The synthetic run was not admissible or could not be published."""


def canonical_json(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(",", ":"), allow_nan=False).encode("utf-8")


def digest(value):
    return hashlib.sha256(canonical_json(value)).hexdigest()


def default_config():
    """Only pipeline parameters, not input sources or paths."""
    return {
        "preprocess": {
            "seed": 202601,
            "validation_percent": 35,
            "quotas": {
                "train": {lang: {"min": 60, "max": 180} for lang in ("ru", "en")},
                "internal_val": {lang: {"min": 20, "max": 120} for lang in ("ru", "en")},
            },
            "blocked_5grams": [],
        },
        "artifacts": {"ru_vocab_cap": 38000, "en_vocab_cap": 21995, "ngram_max_next": 255},
    }


def _config(config):
    value = default_config() if config is None else deepcopy(config)
    if not isinstance(value, dict) or set(value) != {"preprocess", "artifacts"}:
        raise PilotError("expected exactly preprocess/artifacts configuration")
    pre = value["preprocess"]
    art = value["artifacts"]
    if not isinstance(pre, dict) or set(pre) != set(default_config()["preprocess"]):
        raise PilotError("preprocess parameters must be fully explicit")
    if not isinstance(art, dict) or set(art) != set(default_config()["artifacts"]):
        raise PilotError("artifacts parameters must be fully explicit")
    # Stage implementations validate values; canonicalization fails closed on NaN etc.
    canonical_json(value)
    return value


def code_manifest():
    """Observed byte digests of the fixed code/protocol allowlist (no trainer import)."""
    files = {}
    for name in CODE_FILES:
        path = REPO / name
        if path.is_symlink() or not path.is_file() or path.resolve() != path:
            raise PilotError(f"missing or unsafe code dependency {name}")
        with path.open("rb") as stream:
            h = hashlib.sha256()
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                h.update(block)
            files[name] = h.hexdigest()
    return {
        "base_commit": BASE,
        "files": files,
        "python": {
            "implementation": platform.python_implementation(),
            "version": platform.python_version(),
            "unicode": unicodedata.unidata_version,
            "zlib": zlib.ZLIB_RUNTIME_VERSION,
        },
    }


def _checked_path(path, *, missing_leaf=False):
    """Resolve no symlinks, no dotdot, and require a trusted existing parent."""
    raw = Path(path).expanduser()
    if ".." in raw.parts:
        raise PilotError("parent traversal is not a valid pilot root")
    path = raw.absolute()
    if path == Path(path.anchor):
        raise PilotError("filesystem root is not a pilot workspace")
    cur = Path(path.anchor)
    for i, part in enumerate(path.parts[1:], start=1):
        cur /= part
        try:
            info = os.lstat(cur)
        except FileNotFoundError:
            if missing_leaf and i == len(path.parts) - 1:
                break
            raise PilotError("pilot parent directory must already exist") from None
        if stat.S_ISLNK(info.st_mode) or not stat.S_ISDIR(info.st_mode):
            raise PilotError("pilot root or ancestor is not a real directory")
    if path == REPO or REPO in path.parents or path in REPO.parents:
        raise PilotError("pilot roots must be external to the repository (no legacy tree access)")
    return path


def _disjoint(a, b):
    if a == b or a in b.parents or b in a.parents:
        raise PilotError("input and output roots must be disjoint")


def _exists(path):
    # Unlike Path.exists(), a dangling symlink is considered an occupied target.
    return os.path.lexists(path)


def _dir_identity(info):
    if not stat.S_ISDIR(info.st_mode) or stat.S_ISLNK(info.st_mode):
        raise PilotError("expected staging/parent directory identity")
    return info.st_dev, info.st_ino, stat.S_IFMT(info.st_mode)


def _publish_no_replace(stage, target, *, expected_stage, expected_parent):
    """Atomically publish elsewhere in the same parent without replacing any target.

    Linux renameat2(RENAME_NOREPLACE) and Windows rename are supported; no
    check-then-replace fallback. Bind the actual staging inode and parent before
    rename and recheck the published inode. Do not remove a foreign target.
    The parent and snapshot must remain controlled by the operator.
    """
    if stage.parent != target.parent:
        raise PilotError("staging and target must share the same parent")
    if _dir_identity(os.lstat(stage.parent)) != expected_parent or _dir_identity(os.lstat(stage)) != expected_stage:
        raise PilotError("staging or parent identity changed before publish")
    if os.name == "nt":
        os.rename(stage, target)  # On Windows, an existing target raises.
        if _dir_identity(os.lstat(target)) != expected_stage:
            raise PilotError("published target identity mismatch; refusing success")
        return
    if not sys.platform.startswith("linux"):
        raise PilotError("atomic no-replace directory publish is unavailable on this platform")
    libc = ctypes.CDLL(None, use_errno=True)
    try:
        rename = libc.renameat2
    except AttributeError as exc:
        raise PilotError("atomic no-replace directory publish requires renameat2") from exc
    rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    rename.restype = ctypes.c_int
    flags = os.O_RDONLY | os.O_DIRECTORY | getattr(os, "O_NOFOLLOW", 0)
    parent_fd = os.open(stage.parent, flags)
    try:
        if _dir_identity(os.fstat(parent_fd)) != expected_parent or _dir_identity(os.stat(stage.name, dir_fd=parent_fd, follow_symlinks=False)) != expected_stage:
            raise PilotError("staging or pinned parent identity changed before rename")
        if rename(parent_fd, os.fsencode(stage.name), parent_fd, os.fsencode(target.name), 1):
            code = ctypes.get_errno()
            if code in (errno.EEXIST, errno.ENOTEMPTY):
                raise FileExistsError(code, os.strerror(code), str(target))
            raise OSError(code, os.strerror(code))
        if _dir_identity(os.stat(target.name, dir_fd=parent_fd, follow_symlinks=False)) != expected_stage or _dir_identity(os.lstat(target.parent)) != expected_parent:
            raise PilotError("published target or parent identity mismatch; refusing success")
    finally:
        os.close(parent_fd)


def _summary(status, checked):
    fields = ("input_digest", "config_digest", "code_digest", "cache_key",
              "m2_prepare_digest", "vocab_order_sha256")
    return {"status": status, "synthetic_only": True,
            **{name: checked[name] for name in fields}}


def _check(output, expected=None):
    kwargs = {} if expected is None else expected
    return validate_receipts(output, **kwargs)


def _verify_unchanged(source, expected, code):
    # Check source bytes again after validating the output. This also applies
    # to cache hits: a source changing while a receipt is replayed cannot
    # silently return a stale reuse result. A trusted snapshot is still required.
    _, again = intake(source, load_manifest(source), allow_synthetic=True)
    if again["manifest_sha256"] != expected["expected_input_digest"]:
        raise PilotError("input manifest changed during preparation/verification")
    if code_manifest() != code:
        raise PilotError("pipeline code changed during preparation/verification")


def prepare(input_root, output_root, *, allow_synthetic=False, config=None):
    """Verify/admit inputs anew. Publish only a validated complete receipt tree.

    A completed target is reusable only for the same actual input/config/code
    digests, and only if every materialized receipt/artifact verifies again.
    A failed or changed target is never refreshed in place.
    """
    if allow_synthetic is not True:
        raise PilotError("synthetic-only pilot requires explicit --allow-synthetic")
    src = _checked_path(input_root)
    dst = _checked_path(output_root, missing_leaf=True)
    _disjoint(src, dst)
    resolved_config = _config(config)
    manifest = load_manifest(src)
    docs, observation = intake(src, manifest, allow_synthetic=True)
    code = code_manifest()
    expectations = {
        "expected_input_digest": observation["manifest_sha256"],
        "expected_config_digest": digest(resolved_config),
        "expected_code_digest": digest(code),
    }
    if _exists(dst):
        checked = _check(dst, expectations)
        _verify_unchanged(src, expectations, code)
        return _summary("reused", checked)

    processed = preprocess(docs, resolved_config["preprocess"])
    if processed.get("quota_ok") is not True:
        raise PilotError("G2 quotas/split contract failed; no artifact generation: " +
                         canonical_json(processed.get("quota_failures", [])).decode("utf-8"))
    # Admission budgets are hard caps in this prototype: accepted train +
    # internal-val lexical tokens, not nominal configured/repeated model IDs.
    for admitted in observation["manifest"]["shards"]:
        row = processed["shard_counts"][admitted["id"]]
        actual = sum(row[split]["lexical_tokens"]["total"] for split in ("train", "internal_val"))
        if actual > admitted["neural_input"]["token_budget"]:
            raise PilotError(f"G2 accepted lexical token budget exceeded for {admitted['id']}")
    parent_identity = _dir_identity(os.lstat(dst.parent))
    stage = Path(tempfile.mkdtemp(prefix=f".{dst.name}.partial-", dir=dst.parent))
    original = os.lstat(stage)
    stage_identity = _dir_identity(original)
    try:
        # build_artifacts creates only its prescribed isolated children.
        artifact_dir = stage / "artifacts"
        artifacts = build_artifacts(processed["train"], artifact_dir, resolved_config["artifacts"])
        write_receipts(stage, observation, processed, artifacts, resolved_config, code)
        verified = _check(stage, expectations)
        # Reverify immutable admission bytes and toolchain before publication.
        _verify_unchanged(src, expectations, code)
        try:
            _publish_no_replace(stage, dst, expected_stage=stage_identity, expected_parent=parent_identity)
        except FileExistsError:
            # Concurrent trusted runner may have completed the identical request.
            # Verify that result; never overwrite it or adopt an incomplete target.
            _checked_path(dst)
            checked = _check(dst, expectations)
            _verify_unchanged(src, expectations, code)
            return _summary("reused", checked)
        # No claim of success based only on the private staging check: replay
        # the published inode and bind its key too. If a foreign mutation is
        # observed after rename, preserve the target for diagnosis, never erase
        # or treat it as reusable until a full verification succeeds.
        published = _check(dst, {**expectations, "expected_cache_key": verified["cache_key"]})
        if _dir_identity(os.lstat(dst)) != stage_identity or _dir_identity(os.lstat(dst.parent)) != parent_identity:
            raise PilotError("published target identity changed during final validation")
        _verify_unchanged(src, expectations, code)
        return _summary("prepared", published)
    finally:
        if _exists(stage):
            now = os.lstat(stage)
            # Never recursively remove a substituted path. A hard interruption
            # may leave a private partial sibling, but it is never a cache hit.
            if _dir_identity(now) != stage_identity or _dir_identity(os.lstat(stage.parent)) != parent_identity:
                raise PilotError("staging directory identity changed; refusing cleanup")
            shutil.rmtree(stage)


def verify(output_root, *, allow_synthetic=False):
    if allow_synthetic is not True:
        raise PilotError("synthetic-only pilot requires explicit --allow-synthetic")
    return _summary("verified", _check(_checked_path(output_root)))


def synthetic_shard_specs():
    """Small authored RU/EN fantasy fixture; no real user, test row or source text."""
    # Varied lexical domains with independent document families. All names are
    # ordinary fictitious objects; no human identity or personal metadata.
    ru = [
        ("ru-orbit", "Плюшевая ракета кружила над бумажным кратером. Зелёные звёзды мерцали на выдуманной орбите."),
        ("ru-workshop", "В игрушечной мастерской механический пингвин сортировал стеклянные детали. Компас измерял направление причудливого ветра."),
        ("ru-library", "Сказочная библиотека хранила пустые карты и разноцветные словари. Читатель выбрал книгу о мраморном мосте."),
        ("ru-garden", "На картонной поляне выросла необычная мята. Синий автомат поливал сад и записывал температуру."),
        ("ru-harbor", "Фарфоровый кораблик причалил к тихому воображаемому маяку. Утром причудливые волны качали маленький плот."),
        ("ru-logic", "Учебный робот вычислил сумму воображаемых яблок. Затем алгоритм выбрал правильную ветку дерева."),
        ("ru-bread", "На сказочной кухне тесто поднялось над медной формой. Пекарь достал простой круглой хлеб из печи."),
        ("ru-mountain", "Глухой звон колокольчика разбудил игрушечный снегопад. На вершине стояла прозрачная палатка с узором."),
        ("ru-museum", "В нарисованном музее серебряный маятник отсчитывал минуты. Посетитель заметил редкий геометрический орнамент."),
        ("ru-river", "Воображаемая река меняла цвет на рассвете. Крохотные мельницы вращались вокруг круглого острова."),
        ("ru-puzzle", "Узорная мозаика складывалась из круглых деревянных фишек. Загадка требовала внимательного наблюдения и терпения."),
        ("ru-weather", "Сказочный барометр показал прозрачные облака и лёгкий холод. Макет леса укрылся бумажным инеем."),
    ]
    en = [
        ("en-orbit", "A woolen rocket circled above a paper crater. Jade lanterns twinkled along the fanciful orbit."),
        ("en-workshop", "Inside a toy workshop a brass penguin sorted glass gears. A compass measured the wandering breeze."),
        ("en-library", "An imaginary library stored blank charts and colorful volumes. The reader chose a tale about a marble bridge."),
        ("en-garden", "An unusual mint sprouted upon a cardboard meadow. A blue machine watered herbs and measured the warmth."),
        ("en-harbor", "A porcelain vessel reached the quiet fictional lighthouse. At dawn peculiar waves rocked a tiny raft."),
        ("en-logic", "A practice robot counted imaginary pears. The algorithm selected the correct branch of a wooden tree."),
        ("en-bread", "In a fable kitchen dough rose above a copper mold. The baker removed a round loaf from the oven."),
        ("en-mountain", "A muffled bell woke the miniature snowfall. A transparent tent with a painted pattern stood at the summit."),
        ("en-museum", "Within a painted museum a silver pendulum counted minutes. A visitor noticed an unusual geometric ornament."),
        ("en-river", "An imaginary river shifted hue at sunrise. Tiny watermills revolved around a round island."),
        ("en-puzzle", "A mosaic assembled from circular wooden counters. The riddle required careful observation and patient reasoning."),
        ("en-weather", "A fanciful barometer displayed clear clouds and gentle frost. A model forest gathered paper ice."),
    ]

    def doc(id_, lang, text, family=None):
        return {"doc_id": id_, "family_id": family or id_, "lang": lang, "text": text}

    def rows(pairs, lang):
        return [doc(id_, lang, text) for id_, text in pairs]

    ru_docs, en_docs = rows(ru, "ru"), rows(en, "en")
    # Exact/near duplicate edges deliberately cross shards and different declared
    # families. A non-duplicate revision deliberately shares a family.
    ru_extra = [doc("ru-exact", "ru", ru[0][1]),
                doc("ru-near", "ru", ru[1][1][:-1] + " снова."),
                doc("ru-version", "ru", "Другой выпуск описывал красную тетрадь и винтовое колесо. Пассажир зарисовал декоративный ключ.", "ru-library"),
                doc("ru-empty", "ru", "!!!")]
    en_extra = [doc("en-exact", "en", en[0][1]),
                doc("en-near", "en", en[1][1][:-1] + " again."),
                doc("en-version", "en", "Another edition described a red notebook and a spiral wheel. A traveler sketched an ornamental key.", "en-library"),
                doc("en-empty", "en", "!!!")]
    return [
        {"id": "ru-alpha", "source_id": "ru-fiction", "documents": ru_docs[:6]},
        {"id": "ru-beta", "source_id": "ru-fiction", "documents": ru_docs[6:] + ru_extra},
        {"id": "en-alpha", "source_id": "en-fiction", "documents": en_docs[:6]},
        {"id": "en-beta", "source_id": "en-fiction", "documents": en_docs[6:] + en_extra},
    ]


def make_synthetic(root):
    path = _checked_path(root, missing_leaf=True)
    if _exists(path):
        raise PilotError("synthetic input root must be a new directory")
    manifest = make_synthetic_manifest(path, synthetic_shard_specs())
    return {"status": "synthetic-input-created", "manifest_sha256": digest(manifest),
            "shards": len(manifest["shards"])}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="mode", required=True)
    make = sub.add_parser("make-synthetic", help="create a small authored synthetic input")
    make.add_argument("--root", required=True, type=Path)
    run = sub.add_parser("prepare", help="verify, prepare and publish a synthetic evidence tree")
    run.add_argument("--input", required=True, type=Path)
    run.add_argument("--output", required=True, type=Path)
    run.add_argument("--allow-synthetic", action="store_true")
    check = sub.add_parser("verify", help="verify a completed synthetic evidence tree")
    check.add_argument("--output", required=True, type=Path)
    check.add_argument("--allow-synthetic", action="store_true")
    args = parser.parse_args(argv)
    try:
        if args.mode == "make-synthetic":
            result = make_synthetic(args.root)
        elif args.mode == "prepare":
            result = prepare(args.input, args.output, allow_synthetic=args.allow_synthetic)
        else:
            result = verify(args.output, allow_synthetic=args.allow_synthetic)
    except (ValueError, OSError, RuntimeError) as exc:
        # No raw user records are reported; stages must emit identifiers/reason codes
        # only. A failed stage never yields a complete receipt tree.
        print(f"PILOT REJECTED: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, sort_keys=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
