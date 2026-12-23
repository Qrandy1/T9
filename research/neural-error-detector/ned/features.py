"""Engine-inspired hand-crafted features for the simple baseline classifier.

The baseline intentionally mirrors signals available to the existing T9 engine:
dictionary/frequency lookup, wrong-layout conversion, SymSpell-style one-edit
candidates, keyboard-neighbour edits, transpositions, doubled characters and
mixed-script/identifier structure.  It reads existing extension dictionaries
read-only; the neural models never use these features or dictionaries.

This module is optional at runtime: if the extension data files are absent,
constructing `EngineFeatureExtractor` raises a clear error and feature-model
training is skipped in favour of the neural architectures.
"""

from __future__ import annotations

import gzip
import json
import math
import re
from collections import defaultdict
from pathlib import Path
from typing import Any

from .common import DATA_DIR, sha256_text
from .keyboard import (
    EN_ALPHABET,
    RU_ALPHABET,
    alphabet_for_char,
    is_en_letter,
    is_ru_letter,
    layout_convert,
    neighbors_for_char,
)

FEATURE_NAMES = [
    "length",
    "script_ru_ratio",
    "script_en_ratio",
    "is_mixed_script",
    "has_digit",
    "has_upper",
    "has_internal_upper",
    "is_titlecase",
    "is_all_upper",
    "has_hyphen",
    "has_other_sep",
    "vowel_ratio",
    "max_char_run",
    "has_double_char",
    "has_triple_char",
    "known_whole",
    "known_ratio_segments",
    "segment_count",
    "unknown_segment_count",
    "in_ru_dict",
    "in_en_dict",
    "in_modern_or_slang",
    "whole_freq_log",
    "max_seg_freq_log",
    "layout_fix_valid",
    "layout_fix_best_freq_log",
    "edit1_possible",
    "edit1_best_freq_log",
    "edit1_candidate_count_log",
    "deletion_fix_valid",
    "deletion_fix_best_freq_log",
    "transposition_fix_valid",
    "transposition_fix_best_freq_log",
    "neighbor_fix_valid",
    "neighbor_fix_best_freq_log",
    "neighbor_fix_count_log",
]

FEATURES_VERSION = "ned-features-v1"
FEATURE_NAMES_HASH = sha256_text("\n".join([FEATURES_VERSION] + FEATURE_NAMES))

# Features that depend on the engine dictionaries / edit-distance dictionary
# lookup.  Used for the v3 ablation «hybrid without dictionary group» and the
# simple dictionary-only baseline.  Features 0-14, 17 are purely structural
# (length/script/casing/separators/vowel/run/segment count) and stay in the
# no-dictionary ablation.
DICTIONARY_FEATURES = [
    "known_whole",
    "known_ratio_segments",
    "unknown_segment_count",
    "in_ru_dict",
    "in_en_dict",
    "in_modern_or_slang",
    "whole_freq_log",
    "max_seg_freq_log",
    "layout_fix_valid",
    "layout_fix_best_freq_log",
    "edit1_possible",
    "edit1_best_freq_log",
    "edit1_candidate_count_log",
    "deletion_fix_valid",
    "deletion_fix_best_freq_log",
    "transposition_fix_valid",
    "transposition_fix_best_freq_log",
    "neighbor_fix_valid",
    "neighbor_fix_best_freq_log",
    "neighbor_fix_count_log",
]
STRUCTURAL_FEATURES = [name for name in FEATURE_NAMES if name not in set(DICTIONARY_FEATURES)]

FEATURE_SELECTIONS: dict[str, list[str]] = {
    "all": list(FEATURE_NAMES),
    "no_known_whole": [name for name in FEATURE_NAMES if name != "known_whole"],
    "no_dictionary": list(STRUCTURAL_FEATURES),
    "dictionary_only": list(DICTIONARY_FEATURES),
}


def resolve_feature_selection(selection: str | list[str] | None) -> list[str]:
    """Resolve a named feature selection or explicit list preserving canonical order."""
    if selection is None or selection == "all":
        return list(FEATURE_NAMES)
    if isinstance(selection, str):
        if selection not in FEATURE_SELECTIONS:
            raise ValueError(
                f"unknown feature selection {selection!r}; choose from {sorted(FEATURE_SELECTIONS)}"
            )
        return list(FEATURE_SELECTIONS[selection])
    if isinstance(selection, (list, tuple)):
        wanted = set(str(x) for x in selection)
        unknown = wanted - set(FEATURE_NAMES)
        if unknown:
            raise ValueError(f"unknown feature names in selection: {sorted(unknown)}")
        if not wanted:
            raise ValueError("feature selection must not be empty")
        return [name for name in FEATURE_NAMES if name in wanted]
    raise TypeError(f"invalid feature selection: {selection!r}")


def feature_names_hash(feature_names: list[str]) -> str:
    return sha256_text("\n".join([FEATURES_VERSION] + list(feature_names)))


def feature_indices(feature_names: list[str]) -> list[int]:
    index = {name: i for i, name in enumerate(FEATURE_NAMES)}
    return [index[name] for name in feature_names]

_SEG_RE = re.compile(r"[A-Za-zА-Яа-яЁё]+")
_VOWELS = set("аеёиоуыэюяaeiouy")


def _fold_yo(text: str) -> str:
    return text.replace("ё", "е").replace("Ё", "Е")


def _script_stats(token: str) -> tuple[int, int, int]:
    n_ru = sum(1 for ch in token if is_ru_letter(ch))
    n_en = sum(1 for ch in token if is_en_letter(ch))
    n_alpha = n_ru + n_en
    return n_ru, n_en, n_alpha


def _max_char_run(token: str) -> int:
    if not token:
        return 0
    best = 1
    cur = 1
    for i in range(1, len(token)):
        if token[i].casefold() == token[i - 1].casefold():
            cur += 1
            if cur > best:
                best = cur
        else:
            cur = 1
    return best


class EngineFeatureExtractor:
    def __init__(self, data_dir: str | Path = DATA_DIR, top_edit_words: int = 12000) -> None:
        self.data_dir = Path(data_dir)
        self.top_edit_words = int(top_edit_words)
        self.known: dict[str, float] = {}
        self.ru_dict: dict[str, float] = {}
        self.en_dict: dict[str, float] = {}
        self.modern: dict[str, float] = {}
        self.slang: dict[str, float] = {}
        self._del_index: dict[str, tuple[float, int]] = {}
        self._load()

    def _load(self) -> None:
        ru_path = self.data_dir / "ru_dict.txt.gz"
        en_path = self.data_dir / "en_dict.txt.gz"
        modern_path = self.data_dir / "modern_dict.json"
        slang_path = self.data_dir / "slang_dict.json"
        if not ru_path.exists() or not en_path.exists():
            raise FileNotFoundError(
                f"engine dictionaries are required for the feature baseline: {ru_path}, {en_path}"
            )

        def load_gz(path: Path) -> dict[str, float]:
            out: dict[str, float] = {}
            with gzip.open(path, "rt", encoding="utf-8") as f:
                for line in f:
                    parts = line.rstrip("\n").rsplit(" ", 1)
                    if len(parts) != 2:
                        continue
                    word, freq_s = parts
                    try:
                        freq = float(freq_s)
                    except ValueError:
                        continue
                    w = word.strip().lower()
                    if not w:
                        continue
                    prev = out.get(w)
                    if prev is None or freq > prev:
                        out[w] = freq
                    if "ё" in w:
                        wf = _fold_yo(w)
                        prev_f = out.get(wf)
                        if prev_f is None or freq > prev_f:
                            out[wf] = freq
            return out

        self.ru_dict = load_gz(ru_path)
        self.en_dict = load_gz(en_path)

        if modern_path.exists():
            obj = json.loads(modern_path.read_text(encoding="utf-8"))
            for lang in ("ru", "en"):
                for w, freq in (obj.get(lang) or {}).items():
                    lw = w.strip().lower()
                    if lw:
                        self.modern[lw] = max(self.modern.get(lw, 0.0), float(freq))
                        if "ё" in lw:
                            self.modern[_fold_yo(lw)] = max(self.modern.get(_fold_yo(lw), 0.0), float(freq))
        if slang_path.exists():
            obj = json.loads(slang_path.read_text(encoding="utf-8"))
            for lang in ("ru", "en"):
                items = obj.get(lang) or []
                if isinstance(items, dict):
                    items = list(items.keys())
                for w in items:
                    lw = str(w).strip().lower()
                    if lw:
                        self.slang[lw] = max(self.slang.get(lw, 0.0), 3000.0)
                        if "ё" in lw:
                            self.slang[_fold_yo(lw)] = max(self.slang.get(_fold_yo(lw), 0.0), 3000.0)

        for d in (self.ru_dict, self.en_dict, self.modern, self.slang):
            for w, f in d.items():
                prev = self.known.get(w)
                if prev is None or f > prev:
                    self.known[w] = f

        # SymSpell-like deletion index over the most frequent words.
        for vocab in (self.ru_dict, self.en_dict):
            top = sorted(vocab.items(), key=lambda kv: (-kv[1], kv[0]))[: self.top_edit_words]
            for word, freq in top:
                if len(word) < 2 or len(word) > 32:
                    continue
                seen_del: set[str] = set()
                for i in range(len(word)):
                    d = word[:i] + word[i + 1 :]
                    if d in seen_del:
                        continue
                    seen_del.add(d)
                    prev = self._del_index.get(d)
                    if prev is None:
                        self._del_index[d] = (freq, 1)
                    else:
                        best_f, cnt = prev
                        self._del_index[d] = (max(best_f, freq), min(cnt + 1, 100000))

    def _known_freq(self, term: str) -> tuple[bool, float, bool, bool, bool]:
        low = term.lower()
        freq = self.known.get(low)
        if freq is None and "ё" in low:
            freq = self.known.get(_fold_yo(low))
        if freq is None:
            return False, 0.0, low in self.ru_dict, low in self.en_dict, (low in self.modern or low in self.slang)
        in_ru = low in self.ru_dict or _fold_yo(low) in self.ru_dict
        in_en = low in self.en_dict
        in_ms = low in self.modern or low in self.slang
        return True, float(freq), in_ru, in_en, in_ms

    def _edit1_info(self, term: str) -> tuple[bool, float, int]:
        best_freq = 0.0
        count = 0
        seen_words: set[str] = set()
        low = term.lower()
        if low in self._del_index:
            f, c = self._del_index[low]
            best_freq = max(best_freq, f)
            count += c
        n = len(low)
        for i in range(n + 1):
            # deletions of the query
            if i < n:
                d = low[:i] + low[i + 1 :]
                if d in self.known:
                    if d not in seen_words:
                        seen_words.add(d)
                        count += 1
                        best_freq = max(best_freq, self.known[d])
                info = self._del_index.get(d)
                if info is not None:
                    f, c = info
                    best_freq = max(best_freq, f)
                    count += min(c, 8)
        return best_freq > 0.0, best_freq, count

    def _direct_fix_info(self, term: str) -> dict[str, Any]:
        low = term.lower()
        n = len(low)
        del_best = 0.0
        trans_best = 0.0
        neigh_best = 0.0
        neigh_count = 0
        for i in range(n):
            cand = low[:i] + low[i + 1 :]
            if len(cand) >= 2 and cand in self.known:
                del_best = max(del_best, self.known[cand])
            if i + 1 < n and low[i] != low[i + 1]:
                cand = low[:i] + low[i + 1] + low[i] + low[i + 2 :]
                if cand in self.known:
                    trans_best = max(trans_best, self.known[cand])
            for nb in neighbors_for_char(low[i]):
                cand = low[:i] + nb + low[i + 1 :]
                if cand in self.known:
                    neigh_count += 1
                    neigh_best = max(neigh_best, self.known[cand])
        return {
            "del_best": del_best,
            "trans_best": trans_best,
            "neigh_best": neigh_best,
            "neigh_count": neigh_count,
        }

    def _layout_info(self, term: str) -> tuple[bool, float]:
        if not term:
            return False, 0.0
        best = 0.0
        found = False
        has_ru = any(is_ru_letter(ch) for ch in term)
        has_en = any(is_en_letter(ch) for ch in term)
        if has_ru and not has_en:
            conv = layout_convert(term, "ru_to_en")
            ok, freq, *_ = self._known_freq(conv)
            if ok:
                found = True
                best = max(best, freq)
        if has_en and not has_ru:
            conv = layout_convert(term, "en_to_ru")
            ok, freq, *_ = self._known_freq(conv)
            if ok:
                found = True
                best = max(best, freq)
        return found, best

    def extract(self, token: str) -> list[float]:
        length = len(token)
        n_ru, n_en, n_alpha = _script_stats(token)
        denom = max(1, n_alpha)
        mixed = 1.0 if (n_ru > 0 and n_en > 0) else 0.0
        has_digit = 1.0 if any(ch.isdigit() for ch in token) else 0.0
        has_upper = 1.0 if any(ch.isupper() for ch in token) else 0.0
        internal_upper = 1.0 if any(ch.isupper() for ch in token[1:]) else 0.0
        letters = [ch for ch in token if ch.isalpha()]
        is_title = 1.0 if token and token[0].isupper() and all(ch.islower() for ch in letters[1:]) else 0.0
        is_all_upper = 1.0 if letters and all(ch.isupper() for ch in letters) else 0.0
        has_hyphen = 1.0 if "-" in token else 0.0
        has_other_sep = 1.0 if any(ch in token for ch in "._/@+#:") else 0.0
        vowel_ratio = (sum(1 for ch in letters if ch.lower() in _VOWELS) / len(letters)) if letters else 0.0
        run_len = _max_char_run(token)
        has_double = 1.0 if run_len >= 2 else 0.0
        has_triple = 1.0 if run_len >= 3 else 0.0

        known_whole, whole_freq, in_ru, in_en, in_ms = self._known_freq(token)

        segments = _SEG_RE.findall(token)
        if not segments:
            segments = [token]
        seg_known = 0
        seg_unknown = 0
        max_seg_freq = 0.0
        layout_found, layout_freq = self._layout_info(token)
        edit_possible = False
        edit_best = 0.0
        edit_count = 0
        del_best = 0.0
        trans_best = 0.0
        neigh_best = 0.0
        neigh_count = 0

        for seg in segments:
            sk, sf, *_ = self._known_freq(seg)
            if sk:
                seg_known += 1
                max_seg_freq = max(max_seg_freq, sf)
            else:
                seg_unknown += 1
                lf, lfr = self._layout_info(seg)
                if lf:
                    layout_found = True
                    layout_freq = max(layout_freq, lfr)
                ep, eb, ec = self._edit1_info(seg)
                if ep:
                    edit_possible = True
                    edit_best = max(edit_best, eb)
                    edit_count += ec
                fix = self._direct_fix_info(seg)
                del_best = max(del_best, fix["del_best"])
                trans_best = max(trans_best, fix["trans_best"])
                neigh_best = max(neigh_best, fix["neigh_best"])
                neigh_count += int(fix["neigh_count"])

        # Also consider direct fixes on the whole token (hyphenated words etc.).
        whole_fix = self._direct_fix_info(token)
        del_best = max(del_best, whole_fix["del_best"])
        trans_best = max(trans_best, whole_fix["trans_best"])
        neigh_best = max(neigh_best, whole_fix["neigh_best"])
        if whole_fix["neigh_best"] > 0:
            neigh_count += int(whole_fix["neigh_count"])

        feats = [
            float(min(length, 32)),
            n_ru / denom,
            n_en / denom,
            mixed,
            has_digit,
            has_upper,
            internal_upper,
            is_title,
            is_all_upper,
            has_hyphen,
            has_other_sep,
            vowel_ratio,
            float(min(run_len, 8)),
            has_double,
            has_triple,
            1.0 if known_whole else 0.0,
            seg_known / max(1, len(segments)),
            float(len(segments)),
            float(seg_unknown),
            1.0 if in_ru else 0.0,
            1.0 if in_en else 0.0,
            1.0 if in_ms else 0.0,
            math.log10(whole_freq + 1.0),
            math.log10(max_seg_freq + 1.0),
            1.0 if layout_found else 0.0,
            math.log10(layout_freq + 1.0),
            1.0 if edit_possible else 0.0,
            math.log10(edit_best + 1.0),
            math.log10(edit_count + 1.0),
            1.0 if del_best > 0.0 else 0.0,
            math.log10(del_best + 1.0),
            1.0 if trans_best > 0.0 else 0.0,
            math.log10(trans_best + 1.0),
            1.0 if neigh_best > 0.0 else 0.0,
            math.log10(neigh_best + 1.0),
            math.log10(neigh_count + 1.0),
        ]
        assert len(feats) == len(FEATURE_NAMES)
        return feats


def extract_matrix(tokens: list[str], extractor: EngineFeatureExtractor) -> list[list[float]]:
    return [extractor.extract(t) for t in tokens]


def extract_selected_matrix(
    tokens: list[str],
    extractor: EngineFeatureExtractor,
    feature_names: list[str],
) -> list[list[float]]:
    cols = feature_indices(feature_names)
    return [[row[j] for j in cols] for row in extract_matrix(tokens, extractor)]


def fit_standardizer(features: list[list[float]]) -> tuple[list[float], list[float]]:
    n = len(features)
    if n == 0:
        d = len(FEATURE_NAMES)
        return [0.0] * d, [1.0] * d
    d = len(features[0])
    means = [0.0] * d
    for row in features:
        for j in range(d):
            means[j] += row[j]
    means = [m / n for m in means]
    vars_ = [0.0] * d
    for row in features:
        for j in range(d):
            diff = row[j] - means[j]
            vars_[j] += diff * diff
    stds = [math.sqrt(v / n) if v > 1e-12 else 1.0 for v in vars_]
    return means, stds


def apply_standardizer(features: list[list[float]], means: list[float], stds: list[float]) -> list[list[float]]:
    return [[(x - m) / s for x, m, s in zip(row, means, stds)] for row in features]
