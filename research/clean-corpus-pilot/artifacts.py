"""G3 pilot: deterministic observed-form statistics, T9NG wire format and vocab order.

This is deliberately lexical-only. No production data paths, trainer import,
network, POS analyzer, old priors, checkpoint, packing or model execution.
The caller supplies the *train split only* and an unused staging directory.
"""

from collections import Counter, defaultdict
import gzip
import hashlib
import io
import json
import math
from pathlib import Path
import re
import struct
import unicodedata


SPECIAL_TOKENS = ("<pad>", "<unk>", "<bos>", "<comma>", "<num>")
LANGS = ("ru", "en")
RU_WORD = re.compile(r"[а-я]+(?:-[а-я]+)*\Z")
EN_WORD = re.compile(r"[a-z]+(?:[-'][a-z]+)*\Z")
SINGLE_ALLOWED = {"ru": set("авикосуя"), "en": {"a", "i"}}
DEFAULT_CONFIG = {
    "ru_vocab_cap": 38000,
    "en_vocab_cap": 21995,
    "ngram_max_next": 255,
}
MAGIC = b"T9NG"
VERSION = 2
HEADER = struct.Struct("<4sHH10ifI")
MAX_FREQ_LOG = math.log(15000.0)
MAX_NGRAM_GZIP_BYTES = 850 * 1024


class ArtifactError(ValueError):
    """Invalid G3 contract or unrepresentable output; fail before publication."""


def _check(condition, detail):
    if not condition:
        raise ArtifactError(detail)


def _sha(data):
    return hashlib.sha256(data).hexdigest()


def _json_bytes(obj):
    return (json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                       allow_nan=False) + "\n").encode("utf-8")


def _gzip_bytes(raw):
    # GzipFile, unlike the platform's gzip.compress fast path, supplies an empty
    # filename and a constant OS header byte. Same Python/zlib versions are
    # still required for a byte-for-byte reproduction across toolchains.
    buffer = io.BytesIO()
    with gzip.GzipFile(fileobj=buffer, filename="", mode="wb", mtime=0,
                       compresslevel=9) as f:
        f.write(raw)
    return buffer.getvalue()


def _lang(word):
    _check(type(word) is str and 0 < len(word) <= 28 and
           unicodedata.normalize("NFC", word) == word,
           "expected normalized bounded lexical word")
    if RU_WORD.fullmatch(word):
        return "ru"
    if EN_WORD.fullmatch(word):
        return "en"
    raise ArtifactError("unexpected lexical alphabet, unsupported special or non-normalized word")


def _lang_counts(counter):
    return {"ru": counter["ru"], "en": counter["en"],
            "total": counter["ru"] + counter["en"]}


def _validate_config(config):
    _check(type(config) is dict, "artifact config must be an object")
    _check(set(config) <= set(DEFAULT_CONFIG), "unexpected artifact config key; no fallback allowed")
    config = dict(DEFAULT_CONFIG, **config)
    for key, limit in DEFAULT_CONFIG.items():
        _check(type(config[key]) is int and 1 <= config[key] <= limit,
               "invalid artifact config bound: " + key)
    return config


def _validate_docs(train_docs):
    _check(type(train_docs) is list and bool(train_docs), "nonempty train split required")
    seen_ids, seen_records, shard_sources = set(), set(), {}
    for doc in train_docs:
        _check(type(doc) is dict and doc.get("split") == "train", "G3 accepts train-only documents")
        for key in ("source_id", "shard_id", "doc_id", "record_id", "family_id"):
            _check(type(doc.get(key)) is str and bool(doc[key]), "missing document lineage: " + key)
        shard_id = doc["shard_id"]
        source_id = doc["source_id"]
        _check(shard_sources.setdefault(shard_id, source_id) == source_id,
               "train shard identity belongs to multiple sources")
        identity = (source_id, shard_id, doc["doc_id"])
        record_identity = (source_id, shard_id, doc["record_id"])
        _check(identity not in seen_ids and record_identity not in seen_records,
               "duplicate train document identity")
        seen_ids.add(identity)
        seen_records.add(record_identity)
        _check(doc.get("lang") in LANGS, "unknown declared document language")
        tokens, sentences = doc.get("tokens"), doc.get("sentences")
        _check(type(tokens) is list and tokens and type(sentences) is list and sentences,
               "missing train-only tokens or clause boundaries")
        _check(all(type(run) is list and run for run in sentences), "empty or invalid lexical run")
        _check([word for run in sentences for word in run] == tokens,
               "clause and flattened token streams differ")
        actual = Counter(_lang(word) for word in tokens)
        expected = dict(_lang_counts(actual), other=0)
        _check(doc.get("token_counts") == expected, "train document token count mismatch")


def _collect_dictionary(train_docs):
    forms = {lang: Counter() for lang in LANGS}
    doc_freq = {lang: Counter() for lang in LANGS}
    shard_counts = defaultdict(Counter)
    shard_docs = Counter()
    for doc in train_docs:
        key = (doc["source_id"], doc["shard_id"])
        shard_docs[key] += 1
        for word in doc["tokens"]:
            lang = _lang(word)
            forms[lang][word] += 1
            shard_counts[key][lang] += 1
        for word in set(doc["tokens"]):
            doc_freq[_lang(word)][word] += 1
    _check(all(forms[lang] for lang in LANGS), "both RU and EN must contribute observed train words")
    return forms, doc_freq, shard_counts, shard_docs


def _dict_bytes(counts):
    # T9 trainer and runtime dictionary text: UTF-8 'word frequency' per line.
    # Stable ties by Unicode code point (all permitted letters are BMP/ASCII).
    return "".join(f"{word} {count}\n" for word, count in sorted(counts.items(),
                    key=lambda item: (-item[1], item[0]))).encode("utf-8")


def read_dict_gz(blob, lang):
    """Reader for our exact normalized observed-form format, no implicit input."""
    _check(lang in LANGS, "unknown dictionary language")
    raw = gzip.decompress(blob)
    _check(raw.endswith(b"\n"), "dictionary missing final newline")
    counts = {}
    for row in raw.decode("utf-8").splitlines():
        parts = row.split(" ")
        _check(len(parts) == 2, "malformed dictionary row")
        word, count = parts
        _check(_lang(word) == lang and word not in counts and
               bool(re.fullmatch(r"[1-9][0-9]*", count)), "invalid dictionary row")
        counts[word] = int(count)
    _check(raw == _dict_bytes(counts), "dictionary order or encoding drift")
    return counts


def _collect_ngrams(train_docs, dictionaries, max_next):
    bi = {lang: Counter() for lang in LANGS}
    tri = {lang: Counter() for lang in LANGS}
    valid_total = Counter()
    lexical_total = Counter()
    # Each record is counted only here, in its actual stage loop, never inferred
    # from a source budget or a hypothetical admission. Occurrence counts include
    # repeated contiguous terms; no old blacklist/weights are imported.
    shards = defaultdict(lambda: {"train_documents": 0, "lexical": Counter(),
                                  "valid": Counter(), "ngram_contributing_documents": 0, "bi": 0, "tri": 0})
    exclusions = Counter({"unsupported_single_token": 0,
                          "cross_script_bigram_candidates": 0,
                          "cross_script_trigram_candidates": 0})
    for doc in train_docs:
        shard = shards[(doc["source_id"], doc["shard_id"])]
        shard["train_documents"] += 1
        doc_has_valid = False
        for run in doc["sentences"]:
            langs = [_lang(word) for word in run]
            valid = []
            for word, lang in zip(run, langs):
                lexical_total[lang] += 1
                shard["lexical"][lang] += 1
                _check(word in dictionaries[lang], "word absent from exact generated dictionary")
                ok = len(word) > 1 or word in SINGLE_ALLOWED[lang]
                valid.append(ok)
                if ok:
                    doc_has_valid = True
                    valid_total[lang] += 1
                    shard["valid"][lang] += 1
                else:
                    exclusions["unsupported_single_token"] += 1
            for width, table, count_key, cross in (
                (2, bi, "bi", "cross_script_bigram_candidates"),
                (3, tri, "tri", "cross_script_trigram_candidates"),
            ):
                for i in range(len(run) - width + 1):
                    if not all(valid[i:i + width]):
                        continue
                    lang = langs[i]
                    if any(other != lang for other in langs[i:i + width]):
                        exclusions[cross] += 1
                        continue
                    table[lang][tuple(run[i:i + width])] += 1
                    shard[count_key] += 1
        if doc_has_valid:
            shard["ngram_contributing_documents"] += 1
    _check(any(bi[lang] for lang in LANGS), "no representable N-gram; refusing fallback")
    counts = {
        "format": "t9-pilot-ngram-counts-v1",
        "emission_max_next": max_next,
        "ngram_valid_tokens": _lang_counts(valid_total),
        "excluded_candidates": dict(exclusions),
        "counts": {lang: {
            "bigrams": [[*key, count] for key, count in sorted(bi[lang].items())],
            "trigrams": [[*key, count] for key, count in sorted(tri[lang].items())],
        } for lang in LANGS},
    }
    shard_rows = []
    for (source_id, shard_id), info in sorted(shards.items()):
        lexical = _lang_counts(info["lexical"])
        shard_rows.append({"source_id": source_id, "shard_id": shard_id,
                           "train_documents": info["train_documents"],
                           "lexical_tokens": lexical,
                           "ngram_valid_tokens": _lang_counts(info["valid"]),
                           "ngram_contributing_documents": info["ngram_contributing_documents"],
                           "bigram_occurrences": info["bi"], "trigram_occurrences": info["tri"]})
    return counts, _lang_counts(lexical_total), shard_rows


def _pad4(blob):
    return blob + b"\x00" * ((-len(blob)) % 4)


def _quantized(count):
    # Format-compatible logarithmic quantization. These raw observed counts are
    # NOT the weighted/KN-PMI estimator used by build_ngrams.py.
    return min(255, max(1, round(math.log(count + 1.0) / MAX_FREQ_LOG * 255.0)))


def _pack_ngrams(exact_counts):
    """T9NG v2 header and CSR arrays, only contiguous same-script bi/tri rows."""
    grouped = {2: defaultdict(list), 3: defaultdict(list)}
    max_next = exact_counts["emission_max_next"]
    for lang in LANGS:
        for width, name in ((2, "bigrams"), (3, "trigrams")):
            for row in exact_counts["counts"][lang][name]:
                key, word, count = tuple(row[:width - 1]), row[width - 1], row[-1]
                _check(type(count) is int and count > 0 and all(_lang(w) == lang for w in (*key, word)),
                       "malformed exact N-gram observation")
                grouped[width][key].append((word, count))
    # Per row select by actual observed count descending, then lexical tie.
    words_by_lang = {lang: set() for lang in LANGS}
    for width in (2, 3):
        for key, items in grouped[width].items():
            chosen = sorted(items, key=lambda x: (-x[1], x[0]))[:max_next]
            grouped[width][key] = chosen
            for word in key:
                words_by_lang[_lang(word)].add(word)
            for word, _ in chosen:
                words_by_lang[_lang(word)].add(word)
    ru_words, en_words = [sorted(words_by_lang[lang]) for lang in LANGS]
    words = ru_words + en_words
    _check(words and len(words) <= 2**31 - 1, "unrepresentable T9NG word list")
    word_id = {word: i for i, word in enumerate(words)}
    flags = 0 if len(words) <= 65535 else 1
    code = "H" if flags == 0 else "i"

    def ids(values):
        return _pad4(struct.pack(f"<{len(values)}{code}", *values))

    chunks, stats = [], {}
    for width, prefix in ((2, "bi"), (3, "tri")):
        key_columns = [[] for _ in range(width - 1)]
        counts, next_ids, weights = [], [], []
        ordered = sorted(grouped[width].items(), key=lambda item: tuple(word_id[word] for word in item[0]))
        for key, items in ordered:
            for col, word in zip(key_columns, key):
                col.append(word_id[word])
            counts.append(len(items))
            for word, count in items:
                next_ids.append(word_id[word])
                weights.append(_quantized(count))
        chunks += [*(ids(column) for column in key_columns), _pad4(bytes(counts)),
                   ids(next_ids), _pad4(bytes(weights))]
        stats[prefix + "_keys"] = len(counts)
        stats[prefix + "_entries"] = len(next_ids)
    # No Verb->Object generation: no approved POS/morphological input.
    word_bytes = "\n".join(words).encode("utf-8")
    padded_words = _pad4(word_bytes)
    header = HEADER.pack(MAGIC, VERSION, flags, len(ru_words), len(en_words),
                         len(word_bytes), len(padded_words), stats["bi_keys"], stats["bi_entries"],
                         stats["tri_keys"], stats["tri_entries"], 0, 0, MAX_FREQ_LOG, 0)
    raw = header + padded_words + b"".join(chunks)
    return raw


def parse_t9ng(raw):
    """Independent strict reader of the subset we emit (zero VO, all pad bytes 0)."""
    _check(type(raw) is bytes and len(raw) >= HEADER.size, "truncated T9NG header")
    magic, version, flags, rc, ec, wlen, wpadded, bk, be, tk, te, vk, ve, maxlog, reserved = HEADER.unpack_from(raw)
    _check(magic == MAGIC and version == VERSION and flags in (0, 1) and reserved == 0,
           "invalid T9NG signature or flags")
    _check(min(rc, ec, bk, be, tk, te) >= 0 and rc + ec > 0 and wlen > 0 and
           wpadded == (wlen + 3) & ~3 and vk == 0 and ve == 0 and
           math.isclose(maxlog, MAX_FREQ_LOG, rel_tol=1e-6) and
           (flags == 1 or rc + ec <= 65535), "invalid T9NG dimensions or unsupported VO")
    off, fmt, id_bytes = HEADER.size, ("H" if flags == 0 else "i"), (2 if flags == 0 else 4)

    def take(n):
        nonlocal off
        padded = (n + 3) & ~3
        _check(off + padded <= len(raw), "truncated T9NG array")
        block = raw[off:off + n]
        _check(not any(raw[off + n:off + padded]), "nonzero T9NG padding")
        off += padded
        return block

    words = take(wlen).decode("utf-8").split("\n")
    _check(len(words) == rc + ec and len(set(words)) == len(words), "T9NG word count mismatch")
    for lang, ws in (("ru", words[:rc]), ("en", words[rc:])):
        _check(ws == sorted(ws) and all(_lang(w) == lang and
                   (len(w) > 1 or w in SINGLE_ALLOWED[lang]) for w in ws), "invalid T9NG word partition")

    def read_ids(n):
        result = struct.unpack(f"<{n}{fmt}", take(n * id_bytes))
        _check(all(0 <= i < len(words) for i in result), "T9NG word ID out of range")
        return result

    rows = {}
    for width, nkeys, nentries, name in ((2, bk, be, "bigrams"), (3, tk, te, "trigrams")):
        cols = [read_ids(nkeys) for _ in range(width - 1)]
        keys = list(zip(*cols))
        _check(keys == sorted(set(keys)), "T9NG CSR keys not unique/sorted")
        counts, next_ids, weights = take(nkeys), read_ids(nentries), take(nentries)
        _check(sum(counts) == nentries and all(counts) and all(weights), "T9NG CSR count or weight mismatch")
        result, offset = [], 0
        for key, n in zip(keys, counts):
            successors = next_ids[offset:offset + n]
            _check(len(set(successors)) == n, "duplicate T9NG successor")
            for word_id, q in zip(successors, weights[offset:offset + n]):
                spellings = [words[i] for i in (*key, word_id)]
                _check(len({_lang(w) for w in spellings}) == 1, "cross-script T9NG row")
                result.append((*spellings, q))
            offset += n
        rows[name] = result
    _check(off == len(raw), "unexpected trailing T9NG bytes")
    return {"words": words, "ru_count": rc, "en_count": ec, "bigrams": rows["bigrams"],
            "trigrams": rows["trigrams"], "bi_keys": bk, "tri_keys": tk,
            "bi_entries": be, "tri_entries": te, "vo_entries": 0}


def _build_vocab(train_docs, dictionaries, ngram_words, config):
    # This separate actual scan uses only the supplied train lexical records.
    # Same production score formula, with newly observed counts serving as both
    # cc and dictionary freq. N-gram priority is from the exact selected binary
    # table (not all raw N-gram candidates). No legacy absolute-frequency priors.
    observed = {lang: Counter() for lang in LANGS}
    shard_scan = defaultdict(Counter)
    contributing = Counter()
    for doc in train_docs:
        if doc["tokens"]:
            contributing[(doc["source_id"], doc["shard_id"])] += 1
        for word in doc["tokens"]:
            lang = _lang(word)
            observed[lang][word] += 1
            shard_scan[(doc["source_id"], doc["shard_id"])][lang] += 1
    _check(all(observed[lang] == dictionaries[lang] for lang in LANGS), "vocab scan differs from clean dictionary")
    priority = set(ngram_words)
    words = list(SPECIAL_TOKENS)
    occupancy = {}
    for lang in LANGS:
        scored = [(2.0 * cc + 1.2 * math.sqrt(dictionaries[lang][w]) + (250.0 if w in priority else 0.0), w)
                  for w, cc in observed[lang].items()]
        chosen = [w for _, w in sorted(scored, key=lambda item: (-item[0], item[1]))[:config[lang + "_vocab_cap"]]]
        words.extend(chosen)
        occupancy[lang] = len(chosen)
    return words, occupancy, shard_scan, contributing


def build_artifacts(train_docs, output_dir, config):
    """Build only from already admitted/normalized *train* documents.

    `output_dir` is a new directory within the caller's private staging root.
    This module creates no other files and reads no external data. The runner
    owns transaction cleanup and rights admission; this split label is a guard
    against accidentally passing internal_val records, not authorization.
    Summary hashes/digests describe the exact bytes emitted.
    """
    config = _validate_config(config)
    _validate_docs(train_docs)
    forms, doc_freq, dictionary_shards, dictionary_docs = _collect_dictionary(train_docs)
    payloads, artifacts = {}, {}

    def register(name, raw, role, dependencies, compressed=False):
        data = _gzip_bytes(raw) if compressed else raw
        payloads[name] = data
        info = {"sha256": _sha(data), "bytes": len(data), "role": role,
                "dependencies": dependencies}
        if compressed:
            info["raw_sha256"] = _sha(raw)
        artifacts[name] = info

    for lang in LANGS:
        register(lang + "_dict.txt.gz", _dict_bytes(forms[lang]), "dictionary", ["train_docs"], True)
    register("word_forms.json", _json_bytes({"format": "t9-pilot-observed-forms-v1", "normalization": "upstream-lexical",
             "observed_forms": {lang: [[word, forms[lang][word], doc_freq[lang][word]]
                                  for word in sorted(forms[lang])] for lang in LANGS},
             "columns": ["normalized_form", "occurrences", "document_frequency"]}),
             "dictionary", ["train_docs"])
    # Consume the exact freshly serialized dictionary bytes. Never search for
    # any path, companion file, pre-existing data or optional fallback.
    dictionaries = {lang: read_dict_gz(payloads[lang + "_dict.txt.gz"], lang) for lang in LANGS}
    raw_counts, lexical, shards = _collect_ngrams(train_docs, dictionaries, config["ngram_max_next"])
    register("ngram_counts.json", _json_bytes(raw_counts), "ngram",
             ["train_docs", "ru_dict.txt.gz", "en_dict.txt.gz"])
    raw_ngram = _pack_ngrams(json.loads(payloads["ngram_counts.json"]))
    register("ngrams.bin.gz", raw_ngram, "ngram", ["ngram_counts.json"], True)
    _check(len(payloads["ngrams.bin.gz"]) <= MAX_NGRAM_GZIP_BYTES, "pilot T9NG exceeds 850 KiB gzip budget")
    observed_ngram = parse_t9ng(gzip.decompress(payloads["ngrams.bin.gz"]))
    words, occupancy, shard_scan, contributing = _build_vocab(train_docs, dictionaries, observed_ngram["words"], config)
    register("vocab_order.txt", "".join(w + "\n" for w in words).encode("utf-8"), "vocab_order",
             ["train_docs", "ru_dict.txt.gz", "en_dict.txt.gz", "ngrams.bin.gz"])
    for row in shards:
        key = (row["source_id"], row["shard_id"])
        # Cross-check independently observed stage inputs; export dictionary
        # stage counts from its own loop, not an inferred later-stage count.
        dictionary_lexical = _lang_counts(dictionary_shards[key])
        _check(row["lexical_tokens"] == dictionary_lexical and
               row["train_documents"] == dictionary_docs[key],
               "dictionary/NG stage traversal differs")
        row["lexical_tokens"] = dictionary_lexical
        row["train_documents"] = dictionary_docs[key]
        row["vocab_scan_tokens"] = _lang_counts(shard_scan[key])
        row["vocab_contributing_documents"] = contributing[key]
    vocab_scan = Counter()
    for counts in shard_scan.values():
        vocab_scan.update(counts)
    counts = {
        "train_documents": len(train_docs), "lexical_tokens": lexical,
        "ngram_valid_tokens": raw_counts["ngram_valid_tokens"],
        "vocab_scan_tokens": _lang_counts(vocab_scan),
        "dictionary_forms": {lang: len(forms[lang]) for lang in LANGS},
        "ngram_observed": {name: {"types": sum(len(raw_counts["counts"][lang][name]) for lang in LANGS),
                                  "occurrences": sum(row[-1] for lang in LANGS for row in raw_counts["counts"][lang][name])}
                           for name in ("bigrams", "trigrams")},
        "ngram_emitted": {key: observed_ngram[key] for key in ("bi_keys", "bi_entries", "tri_keys", "tri_entries", "vo_entries")},
        "ngram_exclusions": raw_counts["excluded_candidates"],
        "vocab_ru_count": occupancy["ru"], "vocab_en_count": occupancy["en"], "vocab_size": len(words),
        "vocab_order_sha256": artifacts["vocab_order.txt"]["sha256"],
    }
    # Validate semantic/data constraints before making the fresh staging dir.
    out = Path(output_dir)
    out.mkdir(exist_ok=False)
    for name in sorted(payloads):
        with (out / name).open("xb") as f:
            written = f.write(payloads[name])
            _check(written == len(payloads[name]), "short artifact write")
    return {"artifacts": artifacts, "counts": counts, "shards": shards,
            "config": config, "format_scope": "observed-forms-raw-contiguous-ngram-t9ng-v2-lexical-vocab-only"}
