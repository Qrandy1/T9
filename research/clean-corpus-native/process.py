#!/usr/bin/env python3
"""G2 synthetic-only, disk-streamed lexical processing and split.

Consumes only a verified G1 intake bundle. No legacy resource, network, training,
or product test input. See PROCESS.md for assumptions and exact near-dedup bounds.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import sys
import tempfile
import unicodedata
from collections import Counter

SCHEMA_VERSION = 1
VERSION = "g2-native-synthetic-v1"
SEED = 202601
MAX_TEXT_CHARS = 100_000
MAX_LINE_BYTES = 1_048_576
MAX_RECEIPT_BYTES = 4 * 1024 * 1024
MAX_INPUT_BYTES = 16 * 1024**3
MAX_RECORDS = 10_000_000
ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,255}\Z")
MAX_TOKEN_CHARS = 28
MIN_SENTENCE_WORDS = 3
NEAR_NUM = 4
NEAR_DEN = 5
DEFAULT_POSTING_LIMIT = 4096
DEFAULT_DB_BYTES = 8 * 1024**3
HEX64 = re.compile(r"[0-9a-f]{64}\Z")
RU_WORD = re.compile(r"[а-я]+(?:-[а-я]+)*\Z")
EN_WORD = re.compile(r"[a-z]+(?:[-'][a-z]+)*\Z")
WORD = re.compile(r"[\w]+(?:[-'][\w]+)*", re.UNICODE)
SENTENCE_BOUNDARY = re.compile(r"[.;:!?\n\r]+")
PLAIN_GAP = re.compile(r"\s*\Z")
# Reject whole document, not just the suspected span. A heuristic, not a
# certificate of non-personality. Keep numeric short quantities as drop gaps.
SUSPICIOUS = re.compile(
    r"(?:@|[a-z][a-z0-9+.-]*://|www\.|[a-z0-9-]+\.(?:com|org|net|edu|gov|ru|io|рф|info|biz|co|uk)\b"
    r"|(?:\d[ \-()+.]*){7,}|(?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]{32,}"
    r"|\x60|[<>]|(?:passport|паспорт|ssn|phone|телефон|address|адрес|email|e-mail|"
    r"api[-_ ]?key|secret|password|пароль|token|токен)\s*[:=])", re.I
)
INTAKE_FIELDS = {"source_id", "revision", "doc_id", "family_id", "lang", "text", "source_sha256"}
RECEIPT_FIELDS = {
    "schema_version", "stage", "mode", "manifest_sha256", "scope_sha256",
    "intake_sha256", "intake_bytes", "accepted_records", "sources",
    "rejected_records", "input_records",
}
SOURCE_FIELDS = {
    "source_id", "revision", "adapter", "snapshot_sha256", "license_sha256",
    "artifacts", "input_records", "accepted_records", "rejected_records", "rejections",
}
ARTIFACT_FIELDS = {"role", "sha256", "bytes"}


def jbytes(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(",", ":"), allow_nan=False).encode("utf-8")


def hexdigest(value):
    return hashlib.sha256(value).hexdigest()


def newline(value):
    return jbytes(value) + b"\n"


def strict_json(buf):
    def pairs(items):
        out = {}
        for k, v in items:
            if k in out:
                raise ValueError("duplicate JSON key")
            out[k] = v
        return out

    def invalid(_):
        raise ValueError("nonfinite JSON number")
    try:
        return json.loads(buf.decode("utf-8"), object_pairs_hook=pairs,
                          parse_constant=invalid)
    except (UnicodeError, json.JSONDecodeError, RecursionError) as exc:
        raise ValueError("invalid UTF-8 JSON") from exc


def fields(value, names, what):
    if type(value) is not dict or set(value) != names:
        raise ValueError(f"unexpected {what} fields")


def count(value, what, lower=0, upper=None):
    if type(value) is not int or value < lower or (upper is not None and value > upper):
        raise ValueError(f"invalid {what}")
    return value


def digest(value, what):
    if not isinstance(value, str) or not HEX64.fullmatch(value):
        raise ValueError(f"invalid {what} SHA-256")
    return value


def identifier(value, what):
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise ValueError(f"invalid {what} identifier")
    if any(unicodedata.category(c).startswith("C") for c in value):
        raise ValueError(f"invalid {what} identifier")
    return value


def validate_receipt(receipt, pilot=None):
    """Validate structure/lineage and construct small source inventory."""
    from intake import SPECS, FIXTURE_LICENSE
    if pilot is not None:
        return pilot.validate_g1(receipt)
    fields(receipt, RECEIPT_FIELDS, "G1 receipt")
    if type(receipt["schema_version"]) is not int or receipt["schema_version"] != 1 or \
            receipt["stage"] != "G1" or receipt["mode"] != "synthetic":
        raise ValueError("only native synthetic G1 receipts are accepted")
    for key in ("manifest_sha256", "scope_sha256", "intake_sha256"):
        digest(receipt[key], key)
    count(receipt["intake_bytes"], "intake_bytes", 1, MAX_INPUT_BYTES)
    for key in ("accepted_records", "rejected_records", "input_records"):
        count(receipt[key], key, 0, MAX_RECORDS)
    if receipt["input_records"] != receipt["accepted_records"] + receipt["rejected_records"]:
        raise ValueError("inconsistent G1 record totals")
    if not isinstance(receipt["sources"], list) or not receipt["sources"]:
        raise ValueError("missing G1 source inventory")
    index = {}
    totals = Counter()
    for entry in receipt["sources"]:
        fields(entry, SOURCE_FIELDS, "G1 source")
        key = (identifier(entry["source_id"], "source"),
               identifier(entry["revision"], "revision"))
        if key in index:
            raise ValueError("duplicate G1 source revision")
        if digest(entry["snapshot_sha256"], "snapshot") != key[1]:
            raise ValueError("G1 revision is not its snapshot digest")
        if digest(entry["license_sha256"], "license") != hexdigest(FIXTURE_LICENSE):
            raise ValueError("not the native synthetic license fixture")
        spec = SPECS.get(key[0])
        if spec is None or entry["adapter"] != spec[0]:
            raise ValueError("unknown synthetic G1 source or adapter")
        roles = {}
        if not isinstance(entry["artifacts"], list):
            raise ValueError("invalid artifact inventory")
        for artifact in entry["artifacts"]:
            fields(artifact, ARTIFACT_FIELDS, "G1 artifact")
            role = identifier(artifact["role"], "role")
            if role in roles:
                raise ValueError("duplicate G1 artifact role")
            roles[role] = digest(artifact["sha256"], "source")
            count(artifact["bytes"], "artifact bytes")
        if set(roles) != set(spec[2]):
            raise ValueError("G1 artifact roles disagree with synthetic adapter")
        # Bind inherited source hash to the exact artifact role for this language.
        if set(roles) == {"ru_cc0", "en_cc0", "sentences_base"}:
            permitted = {"ru": roles["ru_cc0"], "en": roles["en_cc0"]}
        elif set(roles) == {"parallel_tsv"}:
            permitted = dict.fromkeys(("ru", "en"), roles["parallel_tsv"])
        elif set(roles) == {"local_jsonl"}:
            permitted = dict.fromkeys(("ru", "en"), roles["local_jsonl"])
        else:
            raise ValueError("unknown source artifact roles")
        identifier(entry["adapter"], "adapter")
        for k in ("input_records", "accepted_records", "rejected_records"):
            totals[k] += count(entry[k], k)
        if entry["input_records"] != entry["accepted_records"] + entry["rejected_records"]:
            raise ValueError("inconsistent G1 source counts")
        if type(entry["rejections"]) is not dict or \
                any(not isinstance(k, str) or type(v) is not int or v < 0
                    for k, v in entry["rejections"].items()) or \
                sum(entry["rejections"].values()) != entry["rejected_records"]:
            raise ValueError("inconsistent G1 source exclusions")
        index[key] = (permitted, entry["accepted_records"])
    if any(totals[k] != receipt[k] for k in ("input_records", "accepted_records", "rejected_records")):
        raise ValueError("G1 inventory totals disagree")
    return index


def token_language(token):
    if RU_WORD.fullmatch(token):
        return "ru"
    if EN_WORD.fullmatch(token):
        return "en"
    return "other"


def lexical_counts(tokens):
    out = {"ru": 0, "en": 0, "total": 0}
    for token in tokens:
        lang = token_language(token)
        if lang in ("ru", "en"):
            out[lang] += 1
            out["total"] += 1
    return out


def add_lexical(dst, src):
    for k in ("ru", "en", "total"):
        dst[k] += src[k]


def add_drop(drops, reason, words=(), spans=1):
    row = drops.setdefault(reason, {"spans": 0, "lexical_tokens": lexical_counts(())})
    row["spans"] += spans
    add_lexical(row["lexical_tokens"], lexical_counts(words))


def normalize(text, lang, blocked=frozenset()):
    """NFC + RU/EN; preserve gaps as token run boundaries."""
    drops = {}
    if len(text) > MAX_TEXT_CHARS:
        return [], [], "document_too_long", drops
    text = unicodedata.normalize("NFC", text).replace("\r\n", "\n").replace("\r", "\n")
    text = text.translate(str.maketrans({"’": "'", "‐": "-", "‑": "-"})).lower()
    for c in text:
        category = unicodedata.category(c)
        if category.startswith("C") and c not in "\t\n":
            return [], [], "unsupported_control", drops
        if category.startswith("M") or (c.isalpha() and
                not ("a" <= c <= "z" or "а" <= c <= "я" or c == "ё")):
            return [], [], "unsupported_script", drops
    if SUSPICIOUS.search(text):
        return [], [], "suspicious_identifier_or_markup", drops
    text = text.replace("ё", "е")
    all_tokens, all_runs = [], []
    for sentence in SENTENCE_BOUNDARY.split(text):
        tokens, runs, run = [], [], []
        pos = 0

        def flush():
            if run:
                runs.append(list(run))
                run.clear()

        for hit in WORD.finditer(sentence):
            if not PLAIN_GAP.fullmatch(sentence[pos:hit.start()]):
                flush()
            pos = hit.end()
            word = hit.group()
            word_lang = token_language(word)
            if word_lang == "other":
                flush()
                add_drop(drops, "unsupported_word_form" if any(c.isalpha() for c in word)
                         else "nonlexical_numeric_or_symbol")
                continue
            if len(word) > MAX_TOKEN_CHARS:
                flush()
                add_drop(drops, "word_too_long", [word])
                continue
            tokens.append(word)
            run.append(word)
        flush()
        if not tokens:
            continue
        if len(tokens) < MIN_SENTENCE_WORDS:
            add_drop(drops, "sentence_too_short", tokens)
            continue
        target = lexical_counts(tokens)[lang]
        if target < 2 or target * 2 < len(tokens):
            add_drop(drops, "sentence_declared_language_mismatch", tokens)
            continue
        all_tokens.extend(tokens)
        all_runs.extend(runs)
    if not all_tokens:
        reason = ("document_declared_language_mismatch" if "sentence_declared_language_mismatch" in drops
                  else "document_too_short" if "sentence_too_short" in drops
                  else "document_no_lexical_tokens")
        return [], [], reason, drops
    if blocked and any(hexdigest("\x1f".join(all_tokens[i:i + 5]).encode("utf-8")) in blocked
                       for i in range(len(all_tokens) - 4)):
        return [], [], "blocked_synthetic_5gram", drops
    return all_tokens, all_runs, None, drops


SQL = """
CREATE TABLE identities(key TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE docs(
    id INTEGER PRIMARY KEY,
    record_key TEXT UNIQUE NOT NULL,
    source_id TEXT NOT NULL, revision TEXT NOT NULL, doc_id TEXT NOT NULL,
    declared_family TEXT NOT NULL, lang TEXT NOT NULL, source_sha256 TEXT NOT NULL,
    tokens BLOB NOT NULL, runs BLOB NOT NULL, ru_count INTEGER NOT NULL, en_count INTEGER NOT NULL,
    family_root INTEGER, dup_root INTEGER, keep INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE family_union(id INTEGER PRIMARY KEY, parent INTEGER NOT NULL, size INTEGER NOT NULL);
CREATE TABLE duplicate_union(id INTEGER PRIMARY KEY, parent INTEGER NOT NULL, size INTEGER NOT NULL);
CREATE TABLE families(family TEXT PRIMARY KEY, first_doc INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE source_documents(source_id TEXT NOT NULL, doc_id TEXT NOT NULL, first_doc INTEGER NOT NULL,
                              PRIMARY KEY(source_id,doc_id)) WITHOUT ROWID;
CREATE TABLE exact(word_hash TEXT PRIMARY KEY, doc INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE doc_grams(doc INTEGER NOT NULL, gram TEXT NOT NULL,
                       PRIMARY KEY(doc, gram)) WITHOUT ROWID;
CREATE TABLE gram_sets(doc INTEGER PRIMARY KEY, size INTEGER NOT NULL);
CREATE TABLE prefix_index(gram TEXT NOT NULL, size INTEGER NOT NULL, doc INTEGER NOT NULL,
                          PRIMARY KEY(gram, size, doc)) WITHOUT ROWID;
CREATE TABLE groups(root INTEGER PRIMARY KEY, component TEXT UNIQUE NOT NULL,
                    rank TEXT NOT NULL, split TEXT);
"""


class Union:
    """Disk union-by-size with path compression. A path is O(log n) RAM."""
    def __init__(self, db, table):
        if table not in {"family_union", "duplicate_union"}:
            raise ValueError("unknown union table")
        self.db, self.table = db, table

    def add(self, key):
        self.db.execute(f"INSERT INTO {self.table} VALUES (?, ?, 1)", (key, key))

    def find(self, key):
        path = []
        while True:
            row = self.db.execute(f"SELECT parent FROM {self.table} WHERE id=?", (key,)).fetchone()
            if row is None:
                raise RuntimeError("union identity absent")
            parent = row[0]
            if parent == key:
                break
            path.append(key)
            key = parent
        self.db.executemany(f"UPDATE {self.table} SET parent=? WHERE id=?",
                            ((key, child) for child in path))
        return key

    def join(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return False
        size_a = self.db.execute(f"SELECT size FROM {self.table} WHERE id=?", (ra,)).fetchone()[0]
        size_b = self.db.execute(f"SELECT size FROM {self.table} WHERE id=?", (rb,)).fetchone()[0]
        if (size_a, -ra) < (size_b, -rb):
            ra, rb, size_a, size_b = rb, ra, size_b, size_a
        self.db.execute(f"UPDATE {self.table} SET parent=? WHERE id=?", (ra, rb))
        self.db.execute(f"UPDATE {self.table} SET size=? WHERE id=?", (size_a + size_b, ra))
        return True


def trigram_set(tokens):
    # Exact strings, not lossy fingerprints. Unit separator cannot occur in tokens.
    return {"\x1f".join(tokens[i:i + 3]) for i in range(len(tokens) - 2)}


def ceil_div(a, b):
    return (a + b - 1) // b


def near_prefix_length(n):
    return n - ceil_div(NEAR_NUM * n, NEAR_DEN) + 1


def setup_db(path, max_bytes):
    db = sqlite3.connect(path)
    db.execute("PRAGMA journal_mode=DELETE")
    db.execute("PRAGMA synchronous=NORMAL")
    db.execute("PRAGMA cache_size=-8192")
    db.execute("PRAGMA temp_store=FILE")
    page = db.execute("PRAGMA page_size").fetchone()[0]
    db.execute(f"PRAGMA max_page_count={max_bytes // page}")
    db.executescript(SQL)
    return db


def group_stats():
    return {"records": 0, "groups": 0, "lexical_tokens": lexical_counts(())}


def scoped_stats():
    return {"input_records": 0, "normalized_records": 0, "rejected_records": 0,
            "dedup_dropped_records": 0, "normalized_lexical_tokens": lexical_counts(()),
            "dedup_dropped_lexical_tokens": lexical_counts(()), "train": group_stats(),
            "validation": group_stats(), "exclusions": {}, "normalization_drops": {}}


def merge_drops(dst, drops):
    for reason, row in drops.items():
        value = dst.setdefault(reason, {"spans": 0, "lexical_tokens": lexical_counts(())})
        value["spans"] += row["spans"]
        add_lexical(value["lexical_tokens"], row["lexical_tokens"])


def reject(stats, reason):
    stats["rejected_records"] += 1
    excl = stats["exclusions"]
    excl[reason] = excl.get(reason, 0) + 1


def intake_rows(db, stream, receipt, inventory, blocked, *, pilot=None):
    sha = hashlib.sha256()
    total_bytes, seen = 0, 0
    source_stats = {k: scoped_stats() for k in inventory}
    totals = scoped_stats()
    fam, dup = Union(db, "family_union"), Union(db, "duplicate_union")
    exact_matches = 0
    while True:
        raw = stream.readline(MAX_LINE_BYTES + 1)
        if not raw:
            break
        if len(raw) > MAX_LINE_BYTES or not raw.endswith(b"\n"):
            raise ValueError("oversized or incomplete G1 record")
        sha.update(raw)
        total_bytes += len(raw)
        seen += 1
        if total_bytes > receipt["intake_bytes"] or seen > receipt["accepted_records"]:
            raise ValueError("G1 stream exceeds receipt")
        row = strict_json(raw)
        if pilot is None:
            fields(row, INTAKE_FIELDS, "G1 row")
        else:
            pilot.validate_row(row, INTAKE_FIELDS)
        # Matching canonical serialization also denies trailing garbage/CRLF.
        if newline(row) != raw:
            raise ValueError("noncanonical G1 row")
        source_id = identifier(row["source_id"], "source")
        revision = identifier(row["revision"], "revision")
        doc_id = identifier(row["doc_id"], "document")
        declared_family = identifier(row["family_id"], "family")
        lang = row["lang"]
        if type(lang) is not str or lang not in ("ru", "en") or type(row["text"]) is not str:
            raise ValueError("invalid G1 language or text")
        key = (source_id, revision)
        if key not in inventory or digest(row["source_sha256"], "source") != inventory[key][0][lang]:
            raise ValueError("unknown source revision or source hash")
        record_key = jbytes([source_id, revision, doc_id, lang]).decode("utf-8")
        try:
            db.execute("INSERT INTO identities VALUES (?)", (record_key,))
        except sqlite3.IntegrityError as exc:
            raise ValueError("duplicate G1 record identity") from exc
        scoped = source_stats[key]
        scoped["input_records"] += 1
        totals["input_records"] += 1
        tokens, runs, reason, drops = normalize(row["text"], lang, blocked)
        if pilot is not None:
            if reason == "blocked_synthetic_5gram":
                reason = "blocked_dev_5gram"
            elif reason is None and hexdigest(jbytes(tokens)) in pilot.dev_exact:
                reason = "blocked_dev_exact_sequence"
        for stats in (scoped, totals):
            merge_drops(stats["normalization_drops"], drops)
        if reason:
            for stats in (scoped, totals):
                reject(stats, reason)
        else:
            token_data = jbytes(tokens)
            run_data = jbytes(runs)
            lc = lexical_counts(tokens)
            for stats in (scoped, totals):
                stats["normalized_records"] += 1
                add_lexical(stats["normalized_lexical_tokens"], lc)
            doc = db.execute(
                "INSERT INTO docs(record_key,source_id,revision,doc_id,declared_family,lang,source_sha256,"
                "tokens,runs,ru_count,en_count) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (record_key, source_id, revision, doc_id, declared_family, lang, row["source_sha256"],
                 token_data, run_data, lc["ru"], lc["en"])).lastrowid
            fam.add(doc)
            dup.add(doc)
            family_row = db.execute("SELECT first_doc FROM families WHERE family=?",
                                    (declared_family,)).fetchone()
            if family_row is None:
                db.execute("INSERT INTO families VALUES (?,?)", (declared_family, doc))
            else:
                fam.join(doc, family_row[0])
            # Scoped document identity is stable across source revisions and
            # translation languages even if a declared family label changes.
            prior_doc = db.execute("SELECT first_doc FROM source_documents WHERE source_id=? AND doc_id=?",
                                   (source_id, doc_id)).fetchone()
            if prior_doc is None:
                db.execute("INSERT INTO source_documents VALUES (?,?,?)", (source_id, doc_id, doc))
            else:
                fam.join(doc, prior_doc[0])
            token_hash = hexdigest(token_data)
            prior = db.execute("SELECT doc FROM exact WHERE word_hash=?", (token_hash,)).fetchone()
            if prior:
                if db.execute("SELECT tokens FROM docs WHERE id=?", (prior[0],)).fetchone()[0] != token_data:
                    raise RuntimeError("SHA-256 collision: exact dedup cannot proceed")
                dup.join(doc, prior[0])
                fam.join(doc, prior[0])
                exact_matches += 1
            else:
                db.execute("INSERT INTO exact VALUES (?,?)", (token_hash, doc))
                grams = trigram_set(tokens)
                if grams:
                    db.execute("INSERT INTO gram_sets VALUES (?,?)", (doc, len(grams)))
                    db.executemany("INSERT INTO doc_grams VALUES (?,?)",
                                   ((doc, gram) for gram in sorted(grams)))
        if seen % 2048 == 0:
            db.commit()
    if seen != receipt["accepted_records"] or total_bytes != receipt["intake_bytes"] or sha.hexdigest() != receipt["intake_sha256"]:
        raise ValueError("G1 stream bytes/hash/count disagree with receipt")
    if any(source_stats[k]["input_records"] != inventory[k][1] for k in inventory):
        raise ValueError("G1 per-source accepted counts disagree")
    db.commit()
    return fam, dup, totals, source_stats, exact_matches


def near_join(db, fam, dup, posting_limit):
    """
    Exact Jaccard join via global increasing frequency and lexicographic tie
    order. For J>=4/5, both prefix sets of length n-ceil(4n/5)+1 must share an
    item. The length filter is also necessary. All potential pairs are verified
    against full sets, never silently sampled or truncated. Bounded posting
    visits per document; adversarial degenerate input fails closed.
    """
    db.execute("CREATE TABLE gram_freq(gram TEXT PRIMARY KEY, freq INTEGER NOT NULL) WITHOUT ROWID")
    db.execute("INSERT INTO gram_freq SELECT gram,COUNT(*) FROM doc_grams GROUP BY gram")
    db.commit()
    visits = candidate_pairs = verified_pairs = joined = 0
    max_visits = 0
    n_docs = 0
    for doc, size in db.execute("SELECT doc,size FROM gram_sets ORDER BY doc"):
        n_docs += 1
        prefix = [r[0] for r in db.execute(
            "SELECT d.gram FROM doc_grams d JOIN gram_freq f ON f.gram=d.gram "
            "WHERE d.doc=? ORDER BY f.freq ASC,d.gram ASC LIMIT ?",
            (doc, near_prefix_length(size)))]
        lower, upper = ceil_div(NEAR_NUM * size, NEAR_DEN), NEAR_DEN * size // NEAR_NUM
        candidates = {}
        this_visits = 0
        for gram in prefix:
            # Limit before materialization; duplicates on multiple postings
            # consume the same bound. This prevents adversarial quadratic work.
            left = posting_limit - this_visits
            hits = db.execute(
                "SELECT doc,size FROM prefix_index WHERE gram=? AND size BETWEEN ? AND ? LIMIT ?",
                (gram, lower, upper, left + 1)).fetchall()
            if len(hits) > left:
                raise ValueError("near-dedup posting budget exceeded; no corpus published")
            this_visits += len(hits)
            candidates.update(hits)
        visits += this_visits
        max_visits = max(max_visits, this_visits)
        candidate_pairs += len(candidates)
        for other, other_size in sorted(candidates.items()):
            # Already-connected duplicate edges cannot change either union.
            if dup.find(doc) == dup.find(other):
                continue
            common = db.execute(
                "SELECT COUNT(*) FROM doc_grams a JOIN doc_grams b ON a.gram=b.gram "
                "WHERE a.doc=? AND b.doc=?", (doc, other)).fetchone()[0]
            verified_pairs += 1
            if NEAR_DEN * common >= NEAR_NUM * (size + other_size - common):
                joined += int(dup.join(doc, other))
                fam.join(doc, other)
        db.executemany("INSERT INTO prefix_index VALUES (?, ?, ?)",
                       ((gram, size, doc) for gram in prefix))
        if n_docs % 2048 == 0:
            db.commit()
    db.commit()
    return {"unique_exact_groups_indexed": n_docs, "posting_visits": visits,
            "max_posting_visits_per_document": max_visits, "candidate_pairs": candidate_pairs,
            "verified_pairs": verified_pairs, "near_union_edges": joined}


def finish_groups(db, fam, dup, seed, validation_percent):
    for (doc,) in db.execute("SELECT id FROM docs ORDER BY id"):
        db.execute("UPDATE docs SET family_root=?,dup_root=? WHERE id=?",
                   (fam.find(doc), dup.find(doc), doc))
    db.commit()
    # Representative is lexically ranked canonical record identity, not input
    # position. Preserve ordinary versions/translation records unless duplicate.
    db.execute("CREATE INDEX docs_dup_key ON docs(dup_root,record_key)")
    db.execute("UPDATE docs SET keep=1 WHERE record_key IN "
               "(SELECT MIN(record_key) FROM docs GROUP BY dup_root)")
    db.execute("CREATE INDEX docs_family ON docs(family_root,declared_family)")
    # Stream sorted unique declared family IDs per connected component. The
    # component ID depends on all declared families, including dedup-dropped.
    previous = None
    hasher = None

    def save(root, h):
        component = h.hexdigest()
        rank = hexdigest(jbytes(["g2-family-split-v1", seed, component]))
        db.execute("INSERT INTO groups VALUES (?, ?, ?, NULL)", (root, component, rank))

    for root, family in db.execute(
            "SELECT DISTINCT family_root,declared_family FROM docs ORDER BY family_root,declared_family"):
        if root != previous:
            if previous is not None:
                save(previous, hasher)
            previous, hasher = root, hashlib.sha256(b"g2-family-component-v1\n")
        hasher.update(newline(family))
    if previous is not None:
        save(previous, hasher)
    total_groups = db.execute("SELECT COUNT(*) FROM groups").fetchone()[0]
    if total_groups < 2:
        raise ValueError("not enough independent family groups for train and validation")
    validation_groups = max(1, min(total_groups - 1, total_groups * validation_percent // 100))
    db.execute("CREATE INDEX groups_rank ON groups(rank,component)")
    db.execute("UPDATE groups SET split='train'")
    db.execute("UPDATE groups SET split='validation' WHERE root IN "
               "(SELECT root FROM groups ORDER BY rank, component LIMIT ?)", (validation_groups,))
    db.commit()
    return total_groups, validation_groups


def cap_train_groups(db, cap):
    """Keep whole train components in stable hash rank, never relocate to validation."""
    selected = [0, 0]
    db.execute("CREATE TEMP TABLE quota_excluded(root INTEGER PRIMARY KEY)")
    for root, ru, en in db.execute(
            "SELECT g.root,SUM(d.ru_count),SUM(d.en_count) FROM groups g "
            "JOIN docs d ON d.family_root=g.root WHERE g.split='train' AND d.keep=1 "
            "GROUP BY g.root ORDER BY g.rank,g.component"):
        if selected[0] + ru > cap or selected[1] + en > cap:
            db.execute("INSERT INTO quota_excluded VALUES(?)", (root,))
        else:
            selected[0] += ru
            selected[1] += en
    db.execute("UPDATE groups SET split='quota_excluded' WHERE root IN (SELECT root FROM quota_excluded)")
    db.commit()


def cap_train_domains(db, cap, domain_caps, source_domains):
    """Deterministic whole-family budget across all sources, with domain ceilings.

    Only kept normalized members contribute lexical spend. Family components may
    contain duplicate/version/translation links across domains; exclude the
    entire train component if ANY affected domain or overall cap is exceeded.
    Validation assignment is never revisited. Uses bounded per-component state.
    """
    cap = count(cap, "global train quota", 1)
    if type(domain_caps) is not dict or not domain_caps or type(source_domains) is not dict:
        raise ValueError("invalid domain quota policy")
    for key, budget in domain_caps.items():
        identifier(key, "domain name")
        count(budget, "domain train quota", 1, cap)
    if sum(domain_caps.values()) > cap:
        raise ValueError("sum of domain ceilings exceeds global cap")
    if set(source_domains.values()) != set(domain_caps) or set(source_domains) != {
            r[0] for r in db.execute("SELECT DISTINCT source_id FROM docs")}:
        raise ValueError("domain policy must cover all normalized sources exactly")
    spend = {domain: [0, 0] for domain in domain_caps}
    selected = [0, 0]
    db.execute("CREATE TEMP TABLE quota_excluded(root INTEGER PRIMARY KEY)")
    component = None
    pending = {}
    def decide(root):
        if root is None:
            return
        total = [sum(x[j] for x in pending.values()) for j in (0,1)]
        exceeds = any(selected[j] + total[j] > cap for j in (0,1)) or any(
            spend[domain][j] + amount[j] > domain_caps[domain]
            for domain, amount in pending.items() for j in (0,1))
        if exceeds:
            db.execute("INSERT INTO quota_excluded VALUES(?)", (root,))
        else:
            for j in (0,1):
                selected[j] += total[j]
            for domain, amount in pending.items():
                for j in (0,1):
                    spend[domain][j] += amount[j]
    for root, source, ru, en in db.execute(
            "SELECT g.root,d.source_id,SUM(d.ru_count),SUM(d.en_count) FROM groups g "
            "JOIN docs d ON d.family_root=g.root WHERE g.split='train' AND d.keep=1 "
            "GROUP BY g.root,d.source_id ORDER BY g.rank,g.component,g.root,d.source_id"):
        if component != root:
            decide(component)
            component, pending = root, {}
        value = pending.setdefault(source_domains[source], [0, 0])
        value[0] += ru
        value[1] += en
    decide(component)
    db.execute("UPDATE groups SET split='quota_excluded' WHERE root IN (SELECT root FROM quota_excluded)")
    db.commit()
    return {domain: {"ru": amounts[0], "en": amounts[1], "total": sum(amounts)}
            for domain, amounts in sorted(spend.items())}


def collect_split_stats(db, totals, source_stats, min_lang_tokens, cap=None):
    if cap is not None:
        for stat in (totals, *source_stats.values()):
            stat["quota_excluded"] = group_stats()
    for source, rev, keep, split, n, ru, en in db.execute(
            "SELECT d.source_id,d.revision,d.keep,g.split,COUNT(*),SUM(d.ru_count),SUM(d.en_count) "
            "FROM docs d JOIN groups g ON g.root=d.family_root "
            "GROUP BY d.source_id,d.revision,d.keep,g.split ORDER BY d.source_id,d.revision,d.keep,g.split"):
        lc = {"ru": ru, "en": en, "total": ru + en}
        for stat in (totals, source_stats[(source, rev)]):
            if keep:
                stat[split]["records"] += n
                add_lexical(stat[split]["lexical_tokens"], lc)
            else:
                stat["dedup_dropped_records"] += n
                add_lexical(stat["dedup_dropped_lexical_tokens"], lc)
    for split, groups in db.execute("SELECT split,COUNT(*) FROM groups GROUP BY split"):
        totals[split]["groups"] = groups
    for source, rev, split, groups in db.execute(
            "SELECT d.source_id,d.revision,g.split,COUNT(DISTINCT g.root) FROM docs d "
            "JOIN groups g ON g.root=d.family_root WHERE d.keep=1 GROUP BY d.source_id,d.revision,g.split"):
        source_stats[(source, rev)][split]["groups"] = groups
    for stat in (totals, *source_stats.values()):
        if stat["normalized_records"] != stat["dedup_dropped_records"] + stat["train"]["records"] + stat["validation"]["records"] + stat.get("quota_excluded", {}).get("records", 0):
            raise RuntimeError("G2 record accounting inconsistent")
        if stat["input_records"] != stat["normalized_records"] + stat["rejected_records"]:
            raise RuntimeError("G2 intake accounting inconsistent")
        for field in ("ru", "en", "total"):
            if stat["normalized_lexical_tokens"][field] != (
                    stat["dedup_dropped_lexical_tokens"][field] +
                    stat["train"]["lexical_tokens"][field] + stat["validation"]["lexical_tokens"][field] +
                    stat.get("quota_excluded", {}).get("lexical_tokens", {}).get(field, 0)):
                raise RuntimeError("G2 lexical accounting inconsistent")
    for split in ("train", "validation"):
        if not totals[split]["records"]:
            raise ValueError("empty output split")
        if any(totals[split]["lexical_tokens"][lang] < min_lang_tokens for lang in ("ru", "en")):
            raise ValueError("deterministic whole-family split violates minimum language quota")


def write_split(db, path, split):
    sha, bytes_count, rows = hashlib.sha256(), 0, 0
    with path.open("xb") as out:
        for values in db.execute(
                "SELECT d.source_id,d.revision,d.doc_id,d.declared_family,g.component,d.lang,"
                "d.source_sha256,d.tokens,d.runs FROM docs d JOIN groups g ON g.root=d.family_root "
                "WHERE keep=1 AND g.split=? ORDER BY d.record_key", (split,)):
            source_id, revision, doc_id, declared_family, family, lang, source_sha, tokens, runs = values
            raw = newline({"source_id": source_id, "revision": revision, "doc_id": doc_id,
                           "declared_family_id": declared_family, "family_id": family, "lang": lang,
                           "source_sha256": source_sha, "tokens": strict_json(tokens),
                           "token_runs": strict_json(runs), "split": split})
            out.write(raw)
            sha.update(raw)
            bytes_count += len(raw)
            rows += 1
        out.flush()
        os.fsync(out.fileno())
    return sha.hexdigest(), bytes_count, rows


def run(input_dir, output_dir, *, seed=SEED, validation_percent=25,
        posting_limit=DEFAULT_POSTING_LIMIT, max_db_bytes=DEFAULT_DB_BYTES,
        min_lang_tokens=1, blocked_5grams=(), pilot=None):
    # Shared G1 layer provides no-follow, handle-based Windows/Linux intake
    # checks and atomic no-replace publication. No permissive fallback.
    from intake import safe_input, safe_read, file_digest, safe_directory, publish_output
    seed = count(seed, "seed", 0, (1 << 64) - 1)
    validation_percent = count(validation_percent, "validation_percent", 1, 99)
    posting_limit = count(posting_limit, "posting_limit", 1, 65_536)
    max_db_bytes = count(max_db_bytes, "max_db_bytes", 16 * 1024**2, 256 * 1024**3)
    min_lang_tokens = count(min_lang_tokens, "min_lang_tokens", 1)
    if len(blocked_5grams) > 10_000:
        raise ValueError("too many synthetic 5gram digests")
    blocked = frozenset(digest(s, "synthetic blocked 5gram") for s in blocked_5grams)
    if len(blocked) != len(blocked_5grams):
        raise ValueError("duplicate blocked 5gram")
    input_dir = Path(input_dir).absolute()
    output_dir = Path(output_dir).absolute()
    if output_dir.name in ("", ".", ".."):
        raise ValueError("invalid output path")
    # These contexts pin verified directory handles; platform without required
    # primitives must stop through the shared safe I/O helper.
    with safe_directory(input_dir) as source_root, safe_directory(output_dir.parent) as target_parent:
        source_root, target_parent = Path(source_root), Path(target_parent)
        target = target_parent / output_dir.name
        if os.path.lexists(target):
            raise ValueError("output must be a new directory")
        if set(os.listdir(source_root)) != {"intake.jsonl", "intake_receipt.json"}:
            raise ValueError("unexpected G1 directory inventory")
        receipt_bytes = safe_read(source_root / "intake_receipt.json", limit=MAX_RECEIPT_BYTES)
        rec = strict_json(receipt_bytes)
        if newline(rec) != receipt_bytes:
            raise ValueError("noncanonical G1 receipt")
        inventory = validate_receipt(rec, pilot)
        # Scratch is a private directory with random name, never reused. The
        # DB is kept separate from staged files so no partial publication has
        # data or stale receipt from a previous run.
        with tempfile.TemporaryDirectory(prefix=".g2-scratch-", dir=target_parent) as scratch:
            stage = Path(tempfile.mkdtemp(prefix=".g2-publish-", dir=target_parent))
            stage_identity = stage.stat()
            db = None
            try:
                db = setup_db(Path(scratch) / "working.sqlite", max_db_bytes)
                with safe_input(source_root / "intake.jsonl") as stream:
                    fam, dup, totals, source_stats, exact = intake_rows(
                        db, stream, rec, inventory, blocked, pilot=pilot)
                work = near_join(db, fam, dup, posting_limit)
                groups, val_groups = finish_groups(db, fam, dup, seed, validation_percent)
                cap = None if pilot is None else pilot.quota
                domain_caps = getattr(pilot, "domain_caps", None)
                domain_spend = None
                if cap is not None:
                    if domain_caps is None:
                        cap_train_groups(db, cap)
                    else:
                        domain_spend = cap_train_domains(db, cap, domain_caps, pilot.source_domains)
                collect_split_stats(db, totals, source_stats, min_lang_tokens, cap)
                if cap is not None and any(totals["train"]["lexical_tokens"][l] > cap for l in ("ru", "en")):
                    raise RuntimeError("train quota exceeded")
                train_sha, train_bytes, train_rows = write_split(db, stage / "train.jsonl", "train")
                val_sha, val_bytes, val_rows = write_split(db, stage / "validation.jsonl", "validation")
                if train_rows != totals["train"]["records"] or val_rows != totals["validation"]["records"]:
                    raise RuntimeError("G2 output count mismatch")
                # Re-read exact original paths and verify hashes before
                # publication, detecting mutation during the processing passes.
                if safe_read(source_root / "intake_receipt.json", limit=MAX_RECEIPT_BYTES) != receipt_bytes or \
                        file_digest(source_root / "intake.jsonl", limit=rec["intake_bytes"]) != (rec["intake_bytes"], rec["intake_sha256"]):
                    raise ValueError("G1 input changed before publication")
                if set(os.listdir(source_root)) != {"intake.jsonl", "intake_receipt.json"}:
                    raise ValueError("G1 directory inventory changed")
                counts = {
                    **totals, "total_family_groups": groups, "validation_family_groups": val_groups,
                    "g1_input_records": rec["input_records"],
                    "g1_rejected_records": rec["rejected_records"],
                }
                receipt = {
                    "schema_version": SCHEMA_VERSION, "stage": "G2", "mode": rec["mode"],
                    "intake_sha256": rec["intake_sha256"],
                    "intake_receipt_sha256": hexdigest(receipt_bytes),
                    "manifest_sha256": rec["manifest_sha256"], "scope_sha256": rec["scope_sha256"],
                    "train_sha256": train_sha, "validation_sha256": val_sha,
                    "train_bytes": train_bytes, "validation_bytes": val_bytes,
                    "counts": counts,
                    "sources": [{"source_id": key[0], "revision": key[1], **source_stats[key]}
                                for key in sorted(source_stats)],
                    "config": {"seed": seed, "validation_percent": validation_percent,
                               "posting_limit": posting_limit, "max_db_bytes": max_db_bytes,
                               "min_lang_tokens_per_split": min_lang_tokens,
                               "blocked_5grams": sorted(blocked)},
                    "policy": {"version": VERSION if pilot is None else "g2-native-tatoeba-pilot-v1", "normalization": "NFC_lowercase_fold_yo",
                               "unicode_database": unicodedata.unidata_version,
                               "boundary": "token_runs_preserve_gap",
                               "near": "exact_set_trigram_jaccard_4_of_5_prefix_join",
                               "split": "global_family_and_scoped_doc_identity_union_sha_ranked_whole_group",
                               "real_product_decontamination": False},
                    "dedup_work": {**work, "exact_duplicate_rows": exact},
                }
                if pilot is not None:
                    receipt["config"]["max_train_lexical_tokens_per_language"] = cap
                    receipt["config"]["blocked_dev_exact_sha256"] = sorted(pilot.dev_exact)
                    receipt["policy"]["quota"] = "deterministic_whole_train_component_no_reassignment"
                    receipt["pilot_admission_sha256"] = pilot.admission_sha256
                    if domain_spend is not None:
                        receipt["config"]["domain_caps"] = domain_caps
                        receipt["config"]["source_domains"] = pilot.source_domains
                        receipt["policy"]["version"] = "g2-native-large-domain-v1"
                        receipt["policy"]["quota"] = "whole_train_component_global_and_domain_caps_no_reassignment"
                        receipt["domain_train_lexical_tokens"] = domain_spend
                body = newline(receipt)
                if len(body) > MAX_RECEIPT_BYTES:
                    raise ValueError("G2 receipt exceeds metadata bound")
                with (stage / "process_receipt.json").open("xb") as out:
                    out.write(body)
                    out.flush()
                    os.fsync(out.fileno())
                if (file_digest(stage / "train.jsonl", limit=train_bytes) != (train_bytes, train_sha) or
                        file_digest(stage / "validation.jsonl", limit=val_bytes) != (val_bytes, val_sha) or
                        safe_read(stage / "process_receipt.json", limit=max(MAX_RECEIPT_BYTES, len(body))) != body):
                    raise RuntimeError("G2 staging data changed before publication")
                publish_output(stage, target)
                # No valid result is reported without verifying committed files.
                if (file_digest(target / "train.jsonl", limit=train_bytes) != (train_bytes, train_sha) or
                        file_digest(target / "validation.jsonl", limit=val_bytes) != (val_bytes, val_sha) or
                        safe_read(target / "process_receipt.json", limit=max(MAX_RECEIPT_BYTES, len(body))) != body):
                    raise RuntimeError("published G2 bytes failed verification")
                return receipt
            finally:
                if db is not None:
                    db.close()
                # This exact random directory is ours, and does not contain
                # a user target if publication succeeded (renamed).
                if os.path.lexists(stage):
                    current = stage.lstat()
                    if (stage.is_symlink() or getattr(current, "st_file_attributes", 0) & 0x400 or
                            (current.st_dev, current.st_ino) != (stage_identity.st_dev, stage_identity.st_ino) or
                            stage.resolve() != target_parent.resolve() / stage.name):
                        raise RuntimeError("refusing cleanup of substituted staging directory")
                    shutil.rmtree(stage)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--seed", type=int, default=SEED)
    parser.add_argument("--validation-percent", type=int, default=25)
    parser.add_argument("--posting-limit", type=int, default=DEFAULT_POSTING_LIMIT)
    parser.add_argument("--max-db-bytes", type=int, default=DEFAULT_DB_BYTES)
    parser.add_argument("--min-lang-tokens", type=int, default=1)
    parser.add_argument("--blocked-5gram-sha256", action="append", default=[])
    args = parser.parse_args(argv)
    try:
        receipt = run(args.input, args.output, seed=args.seed,
                      validation_percent=args.validation_percent,
                      posting_limit=args.posting_limit, max_db_bytes=args.max_db_bytes,
                      min_lang_tokens=args.min_lang_tokens,
                      blocked_5grams=args.blocked_5gram_sha256)
    except (ValueError, OSError, RuntimeError, sqlite3.Error, ImportError) as exc:
        # Do not include raw records or paths in error messages. Exception
        # classes still identify the failure domain for operators.
        message = str(exc) if type(exc) in (ValueError, RuntimeError) else type(exc).__name__
        print(f"G2 rejected: {message}", file=sys.stderr)
        return 2
    print(json.dumps({"status": "processed", "mode": receipt["mode"],
                      "train_records": receipt["counts"]["train"]["records"],
                      "validation_records": receipt["counts"]["validation"]["records"],
                      "train_sha256": receipt["train_sha256"],
                      "validation_sha256": receipt["validation_sha256"]},
                     sort_keys=True, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
