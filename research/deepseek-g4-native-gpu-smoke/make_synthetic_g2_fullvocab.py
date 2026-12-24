#!/usr/bin/env python3
"""Generate an isolated invented G2 dataset with a full 60k Neural V2 vocabulary.

No real corpus, legacy cache, old model or network is used. Output is exactly
the three G2 files expected by research/training/g2_to_v2_adapter.py:
train.jsonl, validation.jsonl, process_receipt.json.

The synthetic words are deterministic nonce RU/EN forms with varied prefixes,
lengths and a few hyphen/apostrophe forms. Train contains all 38 000 RU and
21 995 EN forms so the adapter builds the full production vocabulary cap
(5 special + 38 000 + 21 995 = 60 000); validation contains a small OOV slice
mapped to <unk> by the train-only vocabulary. Rows preserve multiple token_runs
so <bos> and loss-bearing target counts remain realistic.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import random
import re
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
TRAINING_DIR = REPO / "research" / "training"
if str(TRAINING_DIR) not in sys.path:
    sys.path.insert(0, str(TRAINING_DIR))
from g4_config import canonical_bytes, sha256_bytes  # noqa: E402

RU_WORD_RE = re.compile(r"^[а-я]+(?:-[а-я]+)*$")
EN_WORD_RE = re.compile(r"^[a-z]+(?:[-'][a-z]+)*$")
RU_COUNT = 38000
EN_COUNT = 21995
MAX_TOKEN_CHARS = 28


def _ru_word(rng: random.Random) -> str:
    onsets = list("бвгджзклмнпрстфхцчшщ")
    clusters = ["бр", "вл", "гр", "др", "кл", "кр", "мр", "пл", "пр", "сн", "ст", "тр", "фр", "хл", "щр"]
    vowels = list("аеиоуыэюя")
    sylls = []
    for i in range(3):
        if i and rng.random() < 0.28:
            onset = rng.choice(clusters)
        else:
            onset = rng.choice(onsets)
        syl = onset + rng.choice(vowels)
        if rng.random() < 0.30:
            syl += rng.choice(["н", "р", "к", "л", "с", "т"])
        sylls.append(syl)
    word = "".join(sylls)
    if rng.random() < 0.025:
        first = rng.choice(onsets) + rng.choice(vowels)
        second = rng.choice(onsets) + rng.choice(vowels)
        word = first + "-" + second + rng.choice(["ка", "ра", "на", "та"])
    return word


def _en_word(rng: random.Random) -> str:
    onsets = ["b", "c", "d", "f", "g", "h", "j", "k", "l", "m", "n", "p", "r", "s", "t", "v", "w", "z",
              "br", "cl", "dr", "fl", "gr", "kl", "pl", "pr", "sk", "sn", "st", "tr", "vr"]
    vowels = ["a", "e", "i", "o", "u", "ai", "ea", "ee", "ia", "io", "ou"]
    codas = ["", "", "n", "r", "l", "s", "t", "m", "nd", "st", "rt"]
    parts = []
    for _ in range(rng.choice((2, 3))):
        parts.append(rng.choice(onsets) + rng.choice(vowels) + rng.choice(codas))
    word = "".join(parts)
    if rng.random() < 0.035:
        a = rng.choice(onsets) + rng.choice(vowels) + rng.choice(codas)
        b = rng.choice(onsets) + rng.choice(vowels) + rng.choice(codas)
        word = a + rng.choice(["-", "'"]) + b
    return word


def generate_words(lang: str, count: int, rng: random.Random, existing=None) -> list[str]:
    existing = existing or set()
    regex = RU_WORD_RE if lang == "ru" else EN_WORD_RE
    maker = _ru_word if lang == "ru" else _en_word
    out = []
    seen = set(existing)
    attempts = 0
    while len(out) < count:
        attempts += 1
        if attempts > count * 200:
            raise RuntimeError(f"cannot generate enough unique {lang} synthetic words")
        word = maker(rng)
        if not (4 <= len(word) <= MAX_TOKEN_CHARS):
            continue
        if word in seen or not regex.fullmatch(word):
            continue
        seen.add(word)
        out.append(word)
    return out


def _weights(n: int, rng: np.random.Generator) -> np.ndarray:
    ranks = np.arange(1, n + 1, dtype=np.float64)
    w = 1.0 / np.power(ranks, 1.05)
    return w / w.sum()


def _pool(train_vocab: list[str], target: int, rng: np.random.Generator,
          oov: list[str] | None = None) -> list[str]:
    """Every train-vocab token appears at least once; remaining sampled Zipf-like."""
    if target < len(train_vocab):
        raise ValueError("target tokens per language must be >= vocabulary size")
    probs = _weights(len(train_vocab), rng)
    remaining = target - len(train_vocab)
    sampled = rng.choice(np.asarray(train_vocab, dtype=object), size=remaining, p=probs).tolist()
    pool = list(train_vocab) + sampled
    if oov:
        # Preserve the requested per-language count while including OOV words.
        take = min(len(oov), max(0, len(pool)))
        replace_idx = rng.choice(len(pool), size=take, replace=False)
        for idx, word in zip(replace_idx.tolist(), oov):
            pool[idx] = word
    rng.shuffle(pool)
    return pool


def _rows_from_pool(pool: list[str], lang: str, split: str, start_row: int,
                    rng: random.Random, source_id: str, revision: str) -> list[dict]:
    rows = []
    i = 0
    row_no = start_row
    while i < len(pool):
        rem = len(pool) - i
        if rem <= 60:
            n = rem
        else:
            n = rng.randint(28, 56)
        toks = pool[i:i + n]
        i += n
        if len(toks) < 6:
            if rows:
                rows[-1]["tokens"].extend(toks)
                rows[-1]["token_runs"][-1].extend(toks)
                continue
        runs = []
        p = 0
        while p < len(toks):
            rem_t = len(toks) - p
            if rem_t <= 14:
                rlen = rem_t
            else:
                rlen = rng.randint(6, 14)
                if rem_t - rlen < 6:
                    rlen = rem_t - 6
            runs.append(toks[p:p + rlen])
            p += rlen
        flat = [t for run in runs for t in run]
        assert flat == toks
        doc_id = f"doc-{split}-{row_no:06d}"
        family_id = f"fam-{split}-{row_no // 4:06d}"
        declared = f"decl-{split}-{row_no // 6:06d}"
        rows.append({
            "source_id": source_id,
            "revision": revision,
            "doc_id": doc_id,
            "declared_family_id": declared,
            "family_id": family_id,
            "lang": lang,
            "source_sha256": sha256_bytes(f"{source_id}:{doc_id}".encode("utf-8")),
            "tokens": flat,
            "token_runs": runs,
            "split": split,
        })
        row_no += 1
    return rows


def _counts(rows: list[dict]) -> dict:
    ru = en = 0
    for row in rows:
        for tok in row["tokens"]:
            if RU_WORD_RE.fullmatch(tok):
                ru += 1
            elif EN_WORD_RE.fullmatch(tok):
                en += 1
            else:
                raise AssertionError("invalid synthetic token")
    return {
        "records": len(rows),
        "groups": len({r["family_id"] for r in rows}),
        "lexical_tokens": {"ru": ru, "en": en, "total": ru + en},
    }


def generate_g2(output_dir, *, seed=20261224, train_tokens_per_lang=210000,
                val_tokens_per_lang=80000, oov_per_lang=50):
    out = Path(output_dir).absolute()
    if out.exists():
        raise RuntimeError("synthetic G2 output directory must be new")
    out_parent = out.parent
    if not out_parent.is_dir():
        raise RuntimeError("synthetic G2 output parent must exist")
    resolved_repo = REPO.resolve()
    if out.resolve().is_relative_to(resolved_repo):
        raise RuntimeError("synthetic G2 output must be outside Git checkout")
    out.mkdir(parents=False, exist_ok=False)

    py_rng = random.Random(seed)
    np_rng = np.random.default_rng(seed + 17)
    ru_vocab = generate_words("ru", RU_COUNT, py_rng)
    en_vocab = generate_words("en", EN_COUNT, py_rng)
    assert len(set(ru_vocab)) == RU_COUNT and len(set(en_vocab)) == EN_COUNT
    assert not (set(ru_vocab) & set(en_vocab))
    ru_oov = generate_words("ru", oov_per_lang, py_rng, existing=set(ru_vocab))
    en_oov = generate_words("en", oov_per_lang, py_rng, existing=set(en_vocab))
    assert not (set(ru_oov) & (set(ru_vocab) | set(en_vocab)))
    assert not (set(en_oov) & (set(ru_vocab) | set(en_vocab)))

    source_id = "synthetic-fullvocab-source-v1"
    revision = sha256_bytes(b"t9-synthetic-fullvocab-source-v1")
    train_ru_pool = _pool(ru_vocab, train_tokens_per_lang, np_rng)
    train_en_pool = _pool(en_vocab, train_tokens_per_lang, np_rng)
    val_ru_pool = _pool(ru_vocab, val_tokens_per_lang, np_rng, oov=ru_oov)
    val_en_pool = _pool(en_vocab, val_tokens_per_lang, np_rng, oov=en_oov)

    train_rows = (
        _rows_from_pool(train_ru_pool, "ru", "train", 0, py_rng, source_id, revision)
        + _rows_from_pool(train_en_pool, "en", "train", 1_000_000, py_rng, source_id, revision)
    )
    val_rows = (
        _rows_from_pool(val_ru_pool, "ru", "validation", 2_000_000, py_rng, source_id, revision)
        + _rows_from_pool(val_en_pool, "en", "validation", 3_000_000, py_rng, source_id, revision)
    )
    py_rng.shuffle(train_rows)
    py_rng.shuffle(val_rows)

    train_counts = _counts(train_rows)
    val_counts = _counts(val_rows)
    # Disjointness required by the adapter.
    assert not ({r["family_id"] for r in train_rows} & {r["family_id"] for r in val_rows})
    assert not ({r["declared_family_id"] for r in train_rows} & {r["declared_family_id"] for r in val_rows})
    assert not ({(r["source_id"], r["doc_id"]) for r in train_rows}
                & {(r["source_id"], r["doc_id"]) for r in val_rows})

    def write_split(name, rows):
        path = out / name
        digest = hashlib.sha256()
        nbytes = 0
        with path.open("xb") as f:
            for row in rows:
                raw = canonical_bytes(row)
                f.write(raw)
                digest.update(raw)
                nbytes += len(raw)
            f.flush()
            os.fsync(f.fileno())
        return digest.hexdigest(), nbytes

    train_sha, train_bytes = write_split("train.jsonl", train_rows)
    val_sha, val_bytes = write_split("validation.jsonl", val_rows)
    scope = sha256_bytes(b"t9-synthetic-fullvocab-scope-v1")
    source_entry = {
        "source_id": source_id,
        "revision": revision,
        "train": train_counts,
        "validation": val_counts,
    }
    receipt = {
        "schema_version": 1,
        "stage": "G2",
        "mode": "synthetic-unpc-large-pilot",
        "intake_sha256": sha256_bytes(b"t9-synthetic-fullvocab-intake-v1"),
        "intake_receipt_sha256": sha256_bytes(b"t9-synthetic-fullvocab-intake-receipt-v1"),
        "manifest_sha256": sha256_bytes(b"t9-synthetic-fullvocab-manifest-v1"),
        "scope_sha256": scope,
        "train_sha256": train_sha,
        "validation_sha256": val_sha,
        "train_bytes": train_bytes,
        "validation_bytes": val_bytes,
        "counts": {"train": train_counts, "validation": val_counts},
        "sources": [source_entry],
        "config": {
            "max_train_lexical_tokens_per_language": 5_000_000,
            "blocked_5grams": [],
        },
        "policy": {
            "version": "g2-native-large-domain-v1",
            "real_product_decontamination": False,
            "boundary": "token_runs_preserve_gap",
        },
        "dedup_work": {"mode": "synthetic-fullvocab-no-real-data"},
        "pilot_admission_sha256": scope,
        "domain_train_lexical_tokens": {
            "synthetic": {
                "ru": train_counts["lexical_tokens"]["ru"],
                "en": train_counts["lexical_tokens"]["en"],
                "total": train_counts["lexical_tokens"]["total"],
            }
        },
    }
    raw = canonical_bytes(receipt)
    rec_path = out / "process_receipt.json"
    with rec_path.open("xb") as f:
        f.write(raw)
        f.flush()
        os.fsync(f.fileno())
    summary = {
        "output_dir": str(out),
        "seed": seed,
        "vocab_target": {"ru": RU_COUNT, "en": EN_COUNT, "special": 5, "total": 60000},
        "train": train_counts,
        "validation": val_counts,
        "oov_per_lang": oov_per_lang,
        "train_rows_with_runs": {"train": len(train_rows), "validation": len(val_rows)},
        "files": {
            "train.jsonl": {"bytes": train_bytes, "sha256": train_sha},
            "validation.jsonl": {"bytes": val_bytes, "sha256": val_sha},
            "process_receipt.json": {"bytes": len(raw), "sha256": sha256_bytes(raw)},
        },
    }
    print(json.dumps(summary, ensure_ascii=False, sort_keys=True))
    return summary


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--output-dir", required=True)
    ap.add_argument("--seed", type=int, default=20261224)
    ap.add_argument("--train-tokens-per-lang", type=int, default=210000)
    ap.add_argument("--val-tokens-per-lang", type=int, default=80000)
    ap.add_argument("--oov-per-lang", type=int, default=50)
    args = ap.parse_args()
    generate_g2(
        args.output_dir, seed=args.seed,
        train_tokens_per_lang=args.train_tokens_per_lang,
        val_tokens_per_lang=args.val_tokens_per_lang,
        oov_per_lang=args.oov_per_lang,
    )


if __name__ == "__main__":
    main()
