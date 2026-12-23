"""Shared utilities: paths, hashing, deterministic seeding and JSON helpers."""

from __future__ import annotations

import hashlib
import json
import os
import random
from pathlib import Path
from typing import Any

RESEARCH_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = RESEARCH_DIR.parents[1]
DATA_DIR = REPO_ROOT / "data"
DEFAULT_ARTIFACTS_DIR = RESEARCH_DIR / "artifacts"

PROTOCOL_VERSION = 1
GENERATOR_VERSION = "ned-synth-v1"
LEXICON_VERSION = "ned-lex-v1"

# Explicit list of repository reference sets that must never be read by this
# research pipeline.  They belong to the main T9 project and are intentionally
# kept out of training, validation, calibration and test.
FORBIDDEN_REFERENCE_PATHS = (
    "scripts/holdout",
    "scripts/release_test",
    "scripts/benchmark_predict.js",
    "scripts/benchmark_ksr.js",
    "scripts/benchmark.js",
    "scripts/benchmark_hard.js",
    "tests",
)


def canonical_json(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_text(text: str) -> str:
    return sha256_bytes(text.encode("utf-8"))


def sha256_file(path: str | os.PathLike[str]) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def stable_digest(*parts: Any, size: int = 16) -> bytes:
    h = hashlib.blake2b(digest_size=size)
    for part in parts:
        h.update(str(part).encode("utf-8"))
        h.update(b"\x00")
    return h.digest()


def stable_hash_hex(*parts: Any) -> str:
    return stable_digest(*parts).hex()


def stable_uint64(*parts: Any) -> int:
    return int.from_bytes(stable_digest(*parts, size=8), "little")


def ensure_dir(path: str | os.PathLike[str]) -> Path:
    p = Path(path)
    p.mkdir(parents=True, exist_ok=True)
    return p


def write_json(path: str | os.PathLike[str], obj: Any) -> None:
    p = Path(path)
    ensure_dir(p.parent)
    tmp = p.with_suffix(p.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2, sort_keys=True)
        f.write("\n")
    os.replace(tmp, p)


def read_json(path: str | os.PathLike[str]) -> Any:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def set_global_seed(seed: int, deterministic: bool = True) -> None:
    """Seed Python, NumPy and PyTorch (when installed) for reproducible runs."""
    seed = int(seed)
    random.seed(seed)
    os.environ["PYTHONHASHSEED"] = str(seed)
    try:
        import numpy as np

        np.random.seed(seed % (2**32 - 1))
    except Exception:
        np = None
    try:
        import torch

        torch.manual_seed(seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(seed)
        if deterministic:
            os.environ.setdefault("CUBLAS_WORKSPACE_CONFIG", ":4096:8")
            try:
                torch.use_deterministic_algorithms(True)
            except Exception:
                pass
            if hasattr(torch.backends, "cudnn"):
                torch.backends.cudnn.deterministic = True
                torch.backends.cudnn.benchmark = False
    except Exception:
        pass


def is_forbidden_path(path: str | os.PathLike[str]) -> bool:
    """Return True if a path points into a protected T9 benchmark/reference set."""
    try:
        resolved = Path(path).resolve()
        rel = resolved.relative_to(REPO_ROOT).as_posix()
    except Exception:
        rel = Path(path).as_posix()
    for forbidden in FORBIDDEN_REFERENCE_PATHS:
        if rel == forbidden or rel.startswith(forbidden.rstrip("/") + "/"):
            return True
    return False
