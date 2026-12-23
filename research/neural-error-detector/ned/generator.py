"""Deterministic RU/EN synthetic training-data generator for error detection."""

from __future__ import annotations

import random
import re
from collections import Counter, defaultdict
from typing import Any

from .common import (
    FORBIDDEN_REFERENCE_PATHS,
    GENERATOR_VERSION,
    LEXICON_VERSION,
    PROTOCOL_VERSION,
    ensure_dir,
    set_global_seed,
    sha256_file,
    stable_hash_hex,
    stable_uint64,
)
from .keyboard import (
    EN_ALPHABET,
    RU_ALPHABET,
    alphabet_for_char,
    is_en_letter,
    is_ru_letter,
    layout_convert,
    neighbors_for_char,
)
from .contextual import (
    audit_contextual_records,
    generate_contextual_records,
)
from .lexicon import (
    LexiconEntry,
    _valid_token,
    build_lexicon,
    lexicon_hash,
)
from .splits import (
    audit_splits,
    resolve_cross_split_collisions,
    save_dataset,
    split_lexicon,
    weighted_quota,
)

ERROR_TYPES = (
    "key_neighbor",
    "deletion",
    "insertion",
    "transposition",
    "duplication",
    "wrong_layout",
    "multi_error",
    "fast_typing",
)

ERROR_WEIGHTS = {
    "key_neighbor": 0.19,
    "deletion": 0.13,
    "insertion": 0.12,
    "transposition": 0.12,
    "duplication": 0.08,
    "wrong_layout": 0.09,
    "multi_error": 0.12,
    "fast_typing": 0.15,
}

NEGATIVE_CATEGORY_WEIGHTS = {
    "common": 0.22,
    "colloquial": 0.10,
    "technical": 0.20,
    "brands": 0.14,
    "rare_valid": 0.14,
    "mixed": 0.20,
}

POSITIVE_CATEGORY_WEIGHTS = {
    "common": 0.20,
    "colloquial": 0.09,
    "technical": 0.22,
    "brands": 0.14,
    "rare_valid": 0.13,
    "mixed": 0.22,
}

SINGLE_ERROR_TYPES = ("key_neighbor", "deletion", "insertion", "transposition", "duplication", "wrong_layout")
MULTI_ERROR_TYPES = ("key_neighbor", "deletion", "insertion", "transposition", "duplication")
FAST_TYPING_OPS = ("key_neighbor", "deletion", "insertion", "transposition", "duplication")

_TOKEN_LEN_MIN = 2
_TOKEN_LEN_MAX = 32


def _alphabet_indices(chars: list[str]) -> list[int]:
    return [i for i, ch in enumerate(chars) if ch.isalpha()]


def _preserve_case(replacement: str, original: str) -> str:
    if original.isupper():
        return replacement.upper()
    if original.isupper() and len(original) > 1:
        return replacement.upper()
    if original[0].isupper() if original else False:
        return replacement[0].upper() + replacement[1:] if replacement else replacement
    return replacement


def _apply_single_error(token: str, error_type: str, rng: random.Random) -> str | None:
    chars = list(token)
    alpha_idx = _alphabet_indices(chars)
    if not alpha_idx:
        return None

    if error_type == "key_neighbor":
        i = rng.choice(alpha_idx)
        src = chars[i]
        neigh = neighbors_for_char(src)
        if not neigh:
            alphabet = alphabet_for_char(src)
            neigh = list(alphabet)
        repl = rng.choice(neigh)
        if src.isupper():
            repl = repl.upper()
        chars[i] = repl
        return "".join(chars)

    if error_type == "deletion":
        if len(chars) <= 1:
            return None
        i = rng.choice(alpha_idx)
        del chars[i]
        return "".join(chars)

    if error_type == "insertion":
        # Insert near an existing letter, biased towards its physical neighbour.
        pos = rng.randint(0, len(chars))
        anchor_idx = pos - 1 if pos > 0 else (0 if chars else None)
        if pos >= len(chars) and len(chars) > 0:
            anchor_idx = len(chars) - 1
        if anchor_idx is None:
            return None
        anchor = chars[anchor_idx]
        if not anchor.isalpha():
            alphabet_idx = _alphabet_indices(chars)
            if not alphabet_idx:
                return None
            anchor = chars[rng.choice(alphabet_idx)]
        alphabet = alphabet_for_char(anchor)
        if rng.random() < 0.8:
            neigh = neighbors_for_char(anchor)
            ins = rng.choice(neigh) if neigh else rng.choice(list(alphabet))
        else:
            ins = rng.choice(list(alphabet))
        if anchor.isupper():
            ins = ins.upper()
        chars.insert(pos, ins)
        return "".join(chars)

    if error_type == "transposition":
        pairs = []
        for i in range(len(chars) - 1):
            if chars[i] != chars[i + 1] and (chars[i].isalpha() or chars[i + 1].isalpha()):
                pairs.append(i)
        if not pairs:
            return None
        i = rng.choice(pairs)
        chars[i], chars[i + 1] = chars[i + 1], chars[i]
        return "".join(chars)

    if error_type == "duplication":
        i = rng.choice(alpha_idx)
        if rng.random() < 0.5:
            chars.insert(i, chars[i])
        else:
            chars.insert(i + 1, chars[i])
        return "".join(chars)

    if error_type == "wrong_layout":
        # Pure-script words are the realistic wrong-layout case; mixed words
        # are still mapped, which swaps their scripts as a physical keyboard does.
        if all(is_ru_letter(ch) or not ch.isalpha() for ch in token):
            # If there is at least one Cyrillic letter, a Russian user with EN
            # layout produces Latin gibberish.
            if any(is_ru_letter(ch) for ch in token) and not any(is_en_letter(ch) for ch in token):
                return layout_convert(token, "ru_to_en")
        if any(is_en_letter(ch) for ch in token) and not any(is_ru_letter(ch) for ch in token):
            return layout_convert(token, "en_to_ru")
        if any(is_ru_letter(ch) for ch in token) and any(is_en_letter(ch) for ch in token):
            return layout_convert(token, "ru_to_en")
        return None

    raise ValueError(f"unknown error type: {error_type}")


def _apply_error_once(token: str, ops: list[str], rng: random.Random) -> tuple[str | None, list[str]]:
    cur = token
    applied: list[str] = []
    for op in ops:
        nxt = _apply_single_error(cur, op, rng)
        if nxt is None or nxt == cur:
            return None, []
        cur = nxt
        applied.append(op)
    return cur, applied


def _near_alpha_index(chars: list[str], center: int, rng: random.Random) -> int | None:
    idxs = _alphabet_indices(chars)
    if not idxs:
        return None
    idxs_sorted = sorted(idxs, key=lambda i: (abs(i - center), i))
    window = idxs_sorted[: min(len(idxs_sorted), 4)]
    return rng.choice(window)


def _apply_fast_typing(token: str, rng: random.Random) -> tuple[str | None, list[str]]:
    """Realistic rapid-typing burst: 2-3 nearby slips inside one burst window.

    Unlike independent random edits, the positions are clustered around one
    burst centre and operations model common fast-typing mistakes (adjacent
    transposition/double tap, neighbour key, dropped/extra key).
    """
    for _ in range(16):
        chars = list(token)
        if not chars:
            continue
        center = rng.randrange(len(chars))
        n_ops = 3 if rng.random() < 0.35 else 2
        ops: list[str] = []
        ok = True
        for _step in range(n_ops):
            alpha = _alphabet_indices(chars)
            if not alpha:
                ok = False
                break
            i = _near_alpha_index(chars, min(center, len(chars) - 1), rng)
            if i is None:
                ok = False
                break
            r = rng.random()
            if r < 0.30:
                # Adjacent transposition or double-tap near the burst.
                if i + 1 < len(chars) and chars[i] != chars[i + 1] and (chars[i].isalpha() or chars[i + 1].isalpha()):
                    chars[i], chars[i + 1] = chars[i + 1], chars[i]
                    ops.append("transposition")
                else:
                    pos = i if rng.random() < 0.5 else i + 1
                    chars.insert(pos, chars[i])
                    ops.append("duplication")
            elif r < 0.56:
                # Neighbouring key substitution.
                src = chars[i]
                neigh = neighbors_for_char(src)
                if neigh:
                    repl = rng.choice(neigh)
                else:
                    repl = rng.choice(list(alphabet_for_char(src)))
                if src.isupper():
                    repl = repl.upper()
                chars[i] = repl
                ops.append("key_neighbor")
            elif r < 0.78:
                # Dropped character in the burst.
                if len(chars) <= 2:
                    pos = i
                    src = chars[i]
                    neigh = neighbors_for_char(src) or list(alphabet_for_char(src))
                    ins = rng.choice(neigh)
                    if src.isupper():
                        ins = ins.upper()
                    chars.insert(pos, ins)
                    ops.append("insertion")
                else:
                    del chars[i]
                    ops.append("deletion")
            else:
                # Extra key next to the burst position.
                anchor = chars[i]
                neigh = neighbors_for_char(anchor) or list(alphabet_for_char(anchor))
                ins = rng.choice(neigh)
                if anchor.isupper():
                    ins = ins.upper()
                pos = i if rng.random() < 0.5 else i + 1
                chars.insert(pos, ins)
                ops.append("insertion")
            if len(chars) > _TOKEN_LEN_MAX:
                ok = False
                break
        if not ok:
            continue
        out = "".join(chars)
        if out == token or out.casefold() == token.casefold():
            continue
        if not (_TOKEN_LEN_MIN <= len(out) <= _TOKEN_LEN_MAX) or not _valid_token(out):
            continue
        if out.casefold() == token.casefold():
            continue
        return out, ops
    return None, []


def apply_error_with_ops(token: str, error_type: str, rng: random.Random) -> tuple[str | None, list[str]]:
    """Apply one synthetic error scenario; returns (token, applied operation list).

    ``multi_error`` combines 2-3 independent errors; ``fast_typing`` models a
    rapid burst of nearby slips (adjacent transposition/duplication, neighbour
    swaps, dropped or extra characters).  Retries keep outputs valid and
    non-trivial.
    """
    if error_type == "fast_typing":
        return _apply_fast_typing(token, rng)
    for _ in range(16):
        if error_type == "multi_error":
            n_ops = 3 if rng.random() < 0.35 else 2
            ops = [rng.choice(MULTI_ERROR_TYPES) for _ in range(n_ops)]
        elif error_type in SINGLE_ERROR_TYPES:
            ops = [error_type]
        else:
            raise ValueError(f"unknown error type: {error_type}")
        out, applied = _apply_error_once(token, ops, rng)
        if out is None:
            continue
        if out == token or out.casefold() == token.casefold():
            continue
        if not (_TOKEN_LEN_MIN <= len(out) <= _TOKEN_LEN_MAX):
            continue
        if not _valid_token(out):
            continue
        return out, applied
    return None, []


def apply_error(token: str, error_type: str, rng: random.Random) -> str | None:
    """Apply one synthetic error operation; returns None if not applicable."""
    out, _ops = apply_error_with_ops(token, error_type, rng)
    return out


def _entries_by_category(entries: list[LexiconEntry]) -> dict[str, list[LexiconEntry]]:
    out: dict[str, list[LexiconEntry]] = defaultdict(list)
    for e in entries:
        out[e.category].append(e)
    for cat in out:
        out[cat].sort(key=lambda e: (e.token, e.family))
    return out


def _balanced_category_quota(weights: dict[str, float], total: int, caps: dict[str, int]) -> dict[str, int]:
    """Weighted quota capped per category, water-filling leftover to categories with capacity."""
    if total <= 0 or not weights:
        return {}
    active = {k: float(v) for k, v in weights.items() if float(v) > 0.0 and caps.get(k, 0) > 0}
    if not active:
        return {}
    out: dict[str, int] = {k: 0 for k in active}
    remaining = int(total)
    while remaining > 0 and active:
        round_q = weighted_quota(active, remaining)
        progressed = 0
        for k in sorted(list(active)):
            want = int(round_q.get(k, 0))
            room = int(caps.get(k, 0)) - out[k]
            take = min(want, room)
            if take > 0:
                out[k] += take
                remaining -= take
                progressed += take
            if out[k] >= int(caps.get(k, 0)):
                active.pop(k, None)
        if progressed <= 0:
            # Cast one slot to the active category with the highest weight that has room.
            candidates = sorted(
                (k for k in active if out[k] < caps.get(k, 0)),
                key=lambda k: (-weights.get(k, 0.0), k),
            )
            if not candidates:
                break
            k = candidates[0]
            out[k] += 1
            remaining -= 1
            if out[k] >= caps.get(k, 0):
                active.pop(k, None)
    return out


def _sample_negatives(
    entries_split: list[LexiconEntry],
    n_neg: int,
    seed: int,
    split: str,
    rng: random.Random,
) -> list[LexiconEntry]:
    if n_neg <= 0:
        return []
    by_cat = _entries_by_category(entries_split)
    caps = {
        c: len({e.token.casefold() for e in by_cat[c]})
        for c in sorted(by_cat)
        if by_cat[c]
    }
    present = {c: NEGATIVE_CATEGORY_WEIGHTS.get(c, 0.1) for c in sorted(by_cat) if by_cat[c]}
    quota = _balanced_category_quota(present, n_neg, caps)
    selected: list[LexiconEntry] = []
    seen_tokens: set[str] = set()
    for cat in sorted(by_cat):
        q = quota.get(cat, 0)
        if q <= 0:
            continue
        pool = list(by_cat[cat])
        # deterministic shuffle by hash (independent of rng call order)
        pool.sort(key=lambda e: stable_hash_hex(seed, "neg-pool", split, e.family, e.token))
        taken = 0
        for e in pool:
            if taken >= q:
                break
            key = e.token.casefold()
            if key in seen_tokens:
                continue
            seen_tokens.add(key)
            selected.append(e)
            taken += 1
    if len(selected) < n_neg:
        # Top up from any still-unused unique clean tokens (no duplication); if
        # the split genuinely has too little lexical diversity, fail loudly
        # rather than silently repeating examples.
        pool = sorted(
            entries_split,
            key=lambda e: stable_hash_hex(seed, "neg-fill", split, e.family, e.token),
        )
        for e in pool:
            if len(selected) >= n_neg:
                break
            key = e.token.casefold()
            if key in seen_tokens:
                continue
            seen_tokens.add(key)
            selected.append(e)
    if len(selected) < n_neg:
        raise RuntimeError(
            f"not enough unique clean tokens for split={split}: requested {n_neg}, "
            f"available {len(seen_tokens)}; reduce requested dataset size or expand lexicon "
            f"(no artificial duplication is performed)"
        )
    return selected[:n_neg]


def _build_records(
    split: str,
    entries_split: list[LexiconEntry],
    n_examples: int,
    seed: int,
    global_clean_casefold: set[str],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    if n_examples <= 0:
        return [], {"requested": 0, "generated": 0}
    rng = random.Random(stable_uint64(seed, "generate", split))
    n_pos = n_examples // 2
    n_neg = n_examples - n_pos

    neg_entries = _sample_negatives(entries_split, n_neg, seed, split, rng)
    used_cf: set[str] = {e.token.casefold() for e in neg_entries}

    by_cat = _entries_by_category(entries_split)
    # Positive categories mirror the actual negative category mix of this split.
    # The lexicon has limited unique colloquial/rare forms, so previously
    # positives were heavily skewed towards those categories and the model could
    # exploit category (script/structure) instead of the error pattern.
    base_categories = [e.category for e in neg_entries]
    while len(base_categories) > n_pos:
        # Drop an excess slot from the largest category (deterministic).
        counts = Counter(base_categories)
        drop_cat = sorted(counts, key=lambda c: (-counts[c], c))[0]
        base_categories.remove(drop_cat)
    while len(base_categories) < n_pos:
        base_categories.append(sorted(by_cat)[0])
    rng.shuffle(base_categories)

    err_quota = weighted_quota(ERROR_WEIGHTS, n_pos)
    error_types: list[str] = []
    for et in ERROR_TYPES:
        error_types.extend([et] * err_quota.get(et, 0))
    while len(error_types) < n_pos:
        error_types.append(ERROR_TYPES[len(error_types) % len(ERROR_TYPES)])
    rng.shuffle(error_types)

    positives: list[dict[str, Any]] = []
    failures = 0
    fallbacks = 0
    requested_counts: dict[str, int] = defaultdict(int)
    actual_counts: dict[str, int] = defaultdict(int)
    for idx in range(n_pos):
        cat = base_categories[idx]
        requested_et = error_types[idx]
        requested_counts[requested_et] += 1
        pool = by_cat.get(cat) or entries_split
        made: dict[str, Any] | None = None
        # Prefer the requested error scenario; fall back to any other scenario
        # if it is not applicable to a particular token.
        attempts = [(requested_et, 24)]
        for alt in ERROR_TYPES:
            if alt != requested_et:
                attempts.append((alt, 10))
        for try_et, max_tries in attempts:
            for _ in range(max_tries):
                base = rng.choice(pool)
                corrupted, ops = apply_error_with_ops(base.token, try_et, rng)
                if corrupted is None:
                    continue
                cf = corrupted.casefold()
                if cf == base.token.casefold():
                    continue
                if cf in global_clean_casefold or cf in used_cf:
                    continue
                used_cf.add(cf)
                if try_et != requested_et:
                    fallbacks += 1
                actual_counts[try_et] += 1
                made = {
                    "token": corrupted,
                    "label": 1,
                    "error_type": try_et,
                    "category": base.category,
                    "language": base.language,
                    "family": base.family,
                    "subcategory": base.subcategory,
                    "base": base.token,
                    "error_ops": list(ops),
                    "error_count": len(ops),
                }
                break
            if made is not None:
                break
        if made is None:
            failures += 1
            continue
        positives.append(made)

    records: list[dict[str, Any]] = []
    for e in neg_entries:
        records.append(
            {
                "token": e.token,
                "label": 0,
                "error_type": "clean",
                "category": e.category,
                "language": e.language,
                "family": e.family,
                "subcategory": e.subcategory,
                "base": e.token,
                "error_ops": [],
                "error_count": 0,
            }
        )
    records.extend(positives)
    rng.shuffle(records)
    for i, rec in enumerate(records):
        rec["id"] = f"{split}-{i:06d}"
    meta = {
        "requested": n_examples,
        "generated": len(records),
        "negatives": len(neg_entries),
        "positives": len(positives),
        "positive_generation_failures": failures,
        "error_type_fallbacks": fallbacks,
        "error_types_requested": dict(sorted(requested_counts.items())),
        "error_types_actual": dict(sorted(actual_counts.items())),
        "negative_category_counts": dict(sorted(Counter(e.category for e in neg_entries).items())),
        "positive_category_counts": dict(sorted(Counter(r["category"] for r in positives).items())),
    }
    return records, meta


def generate_splits(
    seed: int,
    train_size: int,
    val_size: int,
    test_size: int,
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, Any]]:
    set_global_seed(seed, deterministic=False)
    lexicon = build_lexicon()
    lex_hash = lexicon_hash(lexicon)
    global_clean_cf = {e.token.casefold() for e in lexicon}
    split_entries = split_lexicon(lexicon, seed=seed, val_ratio=val_ratio, test_ratio=test_ratio)
    sizes = {"train": int(train_size), "val": int(val_size), "test": int(test_size)}
    splits: dict[str, list[dict[str, Any]]] = {}
    gen_meta: dict[str, Any] = {}
    for split in ("train", "val", "test"):
        recs, meta = _build_records(
            split=split,
            entries_split=split_entries[split],
            n_examples=sizes[split],
            seed=seed,
            global_clean_casefold=global_clean_cf,
        )
        splits[split] = recs
        gen_meta[split] = meta
    splits, dropped = resolve_cross_split_collisions(splits)
    if dropped:
        gen_meta["cross_split_collisions_dropped"] = dropped
    for split in ("train", "val", "test"):
        # Reassign IDs after collision filtering so they remain contiguous.
        for i, rec in enumerate(splits[split]):
            rec["id"] = f"{split}-{i:06d}"
    audit = audit_splits(splits)
    contextual_records = generate_contextual_records(seed)
    contextual_audit = audit_contextual_records(contextual_records)
    manifest = {
        "protocol_version": PROTOCOL_VERSION,
        "generator_version": GENERATOR_VERSION,
        "lexicon_version": LEXICON_VERSION,
        "lexicon_hash": lex_hash,
        "lexicon_entries": len(lexicon),
        "lexicon_families": len({e.family for e in lexicon}),
        "seed": int(seed),
        "val_ratio": float(val_ratio),
        "test_ratio": float(test_ratio),
        "requested_sizes": sizes,
        "generation": gen_meta,
        "error_weights": dict(ERROR_WEIGHTS),
        "error_types": list(ERROR_TYPES),
        "negative_category_weights": dict(NEGATIVE_CATEGORY_WEIGHTS),
        "positive_category_weights": dict(POSITIVE_CATEGORY_WEIGHTS),
        "positive_category_policy": "mirrors actual negative category counts per split",
        "error_scenarios": {
            "multi_error": "2-3 independent character edits",
            "fast_typing": "2-3 nearby slips clustered around one burst centre (adjacent transposition/duplication, neighbour key, dropped/extra character)",
        },
        "contextual_typos": contextual_audit,
        "contextual_typos_policy": (
            "context-disambiguated real-word typos are stored separately in contextual_typos.jsonl; "
            "they are not mixed into token-only train/val/test because the same surface form is valid in another context"
        ),
        "data_origin": (
            "self-authored synthetic RU/EN lexicons (expanded v3), nominative brand/model names, "
            "deterministic invented names and a separate hand-contextualised real-word typo slice; "
            "no personal data, no external corpora"
        ),
        "excluded_reference_sets": list(FORBIDDEN_REFERENCE_PATHS),
        "forbidden_sources_used": False,
        "audit": audit,
        "_contextual_records": contextual_records,
    }
    return splits, manifest


def generate_and_save(
    out_dir: str,
    seed: int = 1337,
    train_size: int = 8000,
    val_size: int = 2000,
    test_size: int = 2000,
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
) -> dict[str, Any]:
    splits, manifest = generate_splits(
        seed=seed,
        train_size=train_size,
        val_size=val_size,
        test_size=test_size,
        val_ratio=val_ratio,
        test_ratio=test_ratio,
    )
    return save_dataset(ensure_dir(out_dir), splits, manifest)


if __name__ == "__main__":
    splits, manifest = generate_splits(seed=1337, train_size=400, val_size=80, test_size=80)
    print({k: len(v) for k, v in splits.items()})
    print(manifest["audit"]["leakage_free"])
    for split in ("train", "val", "test"):
        recs = splits[split]
        print(split, {r["error_type"] for r in recs if r["label"] == 1})
        print(" sample", recs[:5])
