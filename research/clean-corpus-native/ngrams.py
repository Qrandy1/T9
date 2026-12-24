#!/usr/bin/env python3
"""G3 native clean-corpus research adapter. Synthetic G2 receipts only.

No corpus loading beyond admitted train JSONL. Validation is only byte-verified;
never parsed or used for statistics. SQLite keeps unbounded occurrence tables on
disk. Production selection/quantization are used on separate compatible counts,
not by importing the old data loader or using its dictionaries/overlays.
"""
from __future__ import annotations

import argparse
import collections
import gzip
import hashlib
import heapq
import io
import itertools
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import struct
import tempfile
import unicodedata

from intake import (IntakeError, absolute, file_digest, publish_output, safe_directory,
                    safe_input, safe_read)
import vo_adapter as vo

LANGS = ("ru", "en")
WORD_RE = {
    "ru": re.compile(r"[а-яё]+(?:-[а-яё]+)*"),
    "en": re.compile(r"[a-z]+(?:[-'][a-z]+)*"),
}
SINGLE_ALLOWED = {"ru": frozenset("авикосуя"), "en": frozenset("ai")}
DICT_CAP = {"ru": 450_000, "en": 120_000}
# Code-level production noise exclusion policy, not imported counts or overlays.
BANNED_PREV = {
    "ru": frozenset("том тома тому томом томе мэри сами лейла лейлу джон татоэба".split()),
    "en": frozenset("tom tom's mary mary's sami layla john tatoeba".split()),
}
BANNED_NEXT = {
    "ru": frozenset((
        "том тома тому томом томе мэри мария марии марию джон джона джону джоном "
        "сами лейла лейлу лейлы боб боба бобу алиса алису алисы джейн джек джека "
        "питер питера пол пола кевин кевина майк майка татоэба татоэбе "
        "бостон бостоне бостона закладку закладки закладкой закладок казино "
        "порно виагра виагру микрозайм микрозаймы букмекер букмекера букмекерской"
    ).split()),
    "en": frozenset((
        "tom tom's mary mary's john john's sami sami's layla layla's bob alice "
        "jane jack peter paul boston tatoeba dan mike kevin ken bill jim"
    ).split()),
}
MAGIC, VERSION, HEADER_SIZE = b"T9NG", 2, 56
MAX_GZ_BYTES, TARGET_GZ_BYTES = 850 * 1024, 838 * 1024
MAX_FREQ_SCALE = 15_000.0
MAX_FREQ_LOG = math.log(MAX_FREQ_SCALE)
EQUIV_CORPUS_TOKENS = 2_200_000.0
D = 0.75
BASE_LIMITS = {
    "ru": dict(min_bi=5.0, max_bi_keys=15500, top_bi_keys=3500,
               max_bi_next_top=10, max_bi_next=6, min_tri=4.0,
               max_tri_keys=25000, max_tri_next=4, min_vo=3.0,
               max_vo_keys=3000, max_vo_next=10),
    "en": dict(min_bi=6.0, max_bi_keys=12500, top_bi_keys=3000,
               max_bi_next_top=12, max_bi_next=6, min_tri=5.0,
               max_tri_keys=23000, max_tri_next=4, min_vo=3.5,
               max_vo_keys=1800, max_vo_next=10),
}
MAX_LINE = 16 * 1024 * 1024
INT32_MAX = 2**31 - 1
SHA_RE = re.compile(r"[0-9a-f]{64}")
HEADER = struct.Struct("<4sHH10ifI")
VO_ADAPTERS = ("disabled", "pinned-opencorpora")
VO_GATE = {
    "status": "blocked_no_approved_pos_dependency",
    "entries": 0,
    "enabled": False,
    "reason": "No clean, scoped and verified morphology/POS analyzer is admitted by this synthetic stage; pass --vo-adapter pinned-opencorpora to enable only the verified train-only RU adapter (EN remains blocked).",
}


class GateError(ValueError):
    """A fail-closed admission or artifact integrity gate."""


def require(condition, detail):
    if not condition:
        raise GateError(detail)


def no_duplicate_keys(pairs):
    out = {}
    for k, v in pairs:
        require(k not in out, "duplicate key in input JSON")
        out[k] = v
    return out


def strict_json(data):
    def reject_constant(_):
        raise GateError("invalid nonfinite JSON number")
    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=no_duplicate_keys,
                          parse_constant=reject_constant)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise GateError("invalid UTF-8 JSON") from exc


def canonical_json(obj):
    return (json.dumps(obj, ensure_ascii=False, sort_keys=True,
                       separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def valid_sha(value):
    return isinstance(value, str) and SHA_RE.fullmatch(value) is not None


def nonnegative_int(value):
    return type(value) is int and 0 <= value < 2**63


def hash_file(path):
    # Reuse G1's secure fixed-path, nofollow read/digest and byte bounds.
    size, digest = file_digest(path)
    return digest, size


def counts_obj(entry, name):
    require(type(entry) is dict and nonnegative_int(entry.get("records")) and
            nonnegative_int(entry.get("groups")), "invalid " + name + " counts")
    lexical = entry.get("lexical_tokens")
    require(type(lexical) is dict and all(nonnegative_int(lexical.get(k))
            for k in ("ru", "en", "total")) and
            lexical["ru"] + lexical["en"] == lexical["total"] and
            entry["groups"] <= entry["records"], "invalid " + name + " lexical counts")
    return {"records": entry["records"], "groups": entry["groups"],
            "lexical_tokens": {k: lexical[k] for k in ("ru", "en", "total")}}


def read_receipt(root, pilot=None):
    p = root / "process_receipt.json"
    before_sha, size = hash_file(p)
    require(size <= MAX_LINE, "G2 receipt too large")
    receipt_bytes = safe_read(p, MAX_LINE)
    require(sha(receipt_bytes) == before_sha and hash_file(p) == (before_sha, size),
            "G2 receipt changed while reading")
    r = strict_json(receipt_bytes)
    require(type(r) is dict and type(r.get("schema_version")) is int and
            r["schema_version"] == 1 and r.get("stage") == "G2" and
            r.get("mode") == ("synthetic" if pilot is None else pilot.mode), "requires admitted G2 v1 receipt")
    if pilot is not None:
        pilot.validate_g2(r)
    else:
        require("pilot_admission_sha256" not in r, "publisher pilot requires its authorized orchestrator")
    for key in ("train_sha256", "validation_sha256", "intake_sha256",
                "intake_receipt_sha256", "manifest_sha256", "scope_sha256"):
        require(valid_sha(r.get(key)), "missing/invalid G2 " + key)
    for key in ("train_bytes", "validation_bytes"):
        require(nonnegative_int(r.get(key)), "invalid " + key)
    require(type(r.get("counts")) is dict, "missing G2 counts")
    train = counts_obj(r["counts"].get("train"), "train")
    validation = counts_obj(r["counts"].get("validation"), "validation")
    require(train["records"] > 0 and train["lexical_tokens"]["total"] > 0,
            "empty G2 train")
    # Byte verification only for validation; no parse, no count derivation.
    for split in ("train", "validation"):
        require(hash_file(root / (split + ".jsonl")) ==
                (r[split + "_sha256"], r[split + "_bytes"]),
                "G2 " + split + " digest/byte mismatch")
    return r, before_sha, size, train, validation


def word_lang(word):
    require(isinstance(word, str) and 1 <= len(word) <= 28 and
            unicodedata.normalize("NFC", word) == word,
            "invalid normalized lexical token")
    for lang in LANGS:
        if WORD_RE[lang].fullmatch(word):
            return lang
    raise GateError("invalid token script or shape")


def raw_table(conn, name, columns):
    cols = ", ".join(f"{c} TEXT NOT NULL" for c in columns)
    keys = ",".join(columns)
    conn.execute(f"CREATE TABLE {name}({cols}, n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n>0), PRIMARY KEY({keys})) WITHOUT ROWID")


def upsert_counts(conn, table, keys, counts):
    if not counts:
        return
    fields = ",".join(keys)
    placeholders = ",".join("?" for _ in range(len(keys) + 1))
    conn.executemany(
        f"INSERT INTO {table}({fields},n) VALUES({placeholders}) "
        f"ON CONFLICT({fields}) DO UPDATE SET n=n+excluded.n",
        ((*key, n) for key, n in counts.items()))


def new_db(path):
    con = sqlite3.connect(path)
    con.execute("PRAGMA journal_mode=DELETE")
    con.execute("PRAGMA synchronous=NORMAL")
    con.execute("PRAGMA temp_store=FILE")
    con.execute("PRAGMA cache_size=-8192")
    con.execute("PRAGMA mmap_size=0")
    raw_table(con, "forms", ("lang", "w"))
    raw_table(con, "positions", ("lang", "w"))
    raw_table(con, "raw_bi", ("lang", "w1", "w2"))
    raw_table(con, "raw_tri", ("lang", "w1", "w2", "w3"))
    con.execute("CREATE TABLE docs(source TEXT, revision TEXT, doc TEXT, "
                "family TEXT NOT NULL, digest TEXT NOT NULL, lang TEXT NOT NULL, "
                "PRIMARY KEY(source, revision, doc, lang)) WITHOUT ROWID")
    con.execute("CREATE INDEX doc_family ON docs(family)")
    return con


def nonempty_text(value):
    return (type(value) is str and 0 < len(value) <= 4096 and
            not any(ord(c) < 32 or ord(c) == 127 for c in value))


def ingest_train(con, root, expected, expected_bytes, declared):
    p = root / "train.jsonl"
    h, byte_count, rows = hashlib.sha256(), 0, 0
    lexical = dict.fromkeys(LANGS, 0)
    source_usage = collections.defaultdict(lambda: {"records": 0, "ru": 0, "en": 0})
    batches = {k: collections.Counter() for k in ("forms", "positions", "raw_bi", "raw_tri")}
    keys = {"forms": ("lang", "w"), "positions": ("lang", "w"),
            "raw_bi": ("lang", "w1", "w2"), "raw_tri": ("lang", "w1", "w2", "w3")}

    def flush():
        for table, counts in batches.items():
            upsert_counts(con, table, keys[table], counts)
            counts.clear()
        con.commit()

    with safe_input(p) as f:
        while True:
            line = f.readline(MAX_LINE + 1)
            if not line:
                break
            require(len(line) <= MAX_LINE and line.endswith(b"\n"),
                    "oversize/non-LF train record")
            h.update(line)
            byte_count += len(line)
            require(byte_count <= expected_bytes, "train exceeds verified byte count")
            doc = strict_json(line)
            require(type(doc) is dict and doc.get("split") == "train" and
                    doc.get("lang") in LANGS, "G3 accepts only G2 train rows")
            for field in ("source_id", "revision", "doc_id", "declared_family_id"):
                require(nonempty_text(doc.get(field)), "missing/invalid train " + field)
            require(valid_sha(doc.get("family_id")) and valid_sha(doc.get("source_sha256")),
                    "invalid train family or upstream digest")
            tokens, runs = doc.get("tokens"), doc.get("token_runs")
            require(type(tokens) is list and bool(tokens) and type(runs) is list and bool(runs)
                    and all(type(run) is list and bool(run) for run in runs),
                    "missing nonempty token runs")
            require([token for run in runs for token in run] == tokens,
                    "flattened token_runs do not match tokens")
            try:
                con.execute("INSERT INTO docs VALUES(?,?,?,?,?,?)",
                            (doc["source_id"], doc["revision"], doc["doc_id"],
                             doc["family_id"], doc["source_sha256"], doc["lang"]))
            except sqlite3.IntegrityError as exc:
                raise GateError("duplicate train document identity") from exc
            source_key = (doc["source_id"], doc["revision"], doc["source_sha256"])
            source_usage[source_key]["records"] += 1
            rows += 1
            # Each token run is already a contiguous lexical span from G2.
            # Split further at script changes, never splice over a gap, punctuation,
            # rejected token, differently scripted word, or document boundary.
            for run in runs:
                tagged = [(word_lang(w), w) for w in run]
                for lang, group in itertools.groupby(tagged, key=lambda t: t[0]):
                    words = [word for _, word in group]
                    lexical[lang] += len(words)
                    source_usage[source_key][lang] += len(words)
                    batches["forms"].update((lang, w) for w in words)
                    if len(words) >= 2:
                        # Production N-gram denominator counts lexical positions
                        # in eligible multi-token clauses only.
                        batches["positions"].update((lang, w) for w in words)
                    batches["raw_bi"].update((lang, a, b) for a, b in zip(words, words[1:]))
                    batches["raw_tri"].update((lang, a, b, c) for a, b, c in
                                              zip(words, words[1:], words[2:]))
            if rows % 128 == 0:
                flush()
    require(h.hexdigest() == expected and byte_count == expected_bytes,
            "train digest changed during ingest")
    flush()
    groups = con.execute("SELECT COUNT(DISTINCT family) FROM docs").fetchone()[0]
    actual = {"records": rows, "groups": groups, "lexical_tokens":
              {**lexical, "total": sum(lexical.values())}}
    require(actual == declared, "train rows/groups/lexical counts do not match G2 receipt")
    sources = [{"source_id": source, "revision": revision, "source_sha256": digest,
                "records": u["records"], "lexical_tokens": {"ru": u["ru"], "en": u["en"],
                "total": u["ru"] + u["en"]}}
               for (source, revision, digest), u in sorted(source_usage.items())]
    return actual, sources


def iter_verified_train_rows(root, expected, expected_bytes):
    """Second bounded train-only pass for the external VO adapter.

    Re-verifies exact bytes/SHA-256 and the same G2 row/run contract before
    yielding rows.  Never reads validation.jsonl or any legacy resource.
    """
    p = root / "train.jsonl"
    h, byte_count = hashlib.sha256(), 0
    with safe_input(p) as f:
        while True:
            line = f.readline(MAX_LINE + 1)
            if not line:
                break
            require(len(line) <= MAX_LINE and line.endswith(b"\n"),
                    "oversize/non-LF train record")
            h.update(line)
            byte_count += len(line)
            require(byte_count <= expected_bytes, "train exceeds verified byte count")
            doc = strict_json(line)
            require(type(doc) is dict and doc.get("split") == "train" and
                    doc.get("lang") in LANGS, "G3 accepts only G2 train rows")
            tokens, runs = doc.get("tokens"), doc.get("token_runs")
            require(type(tokens) is list and bool(tokens) and type(runs) is list and bool(runs)
                    and all(type(run) is list and bool(run) for run in runs),
                    "missing nonempty token runs")
            require([token for run in runs for token in run] == tokens,
                    "flattened token_runs do not match tokens")
            for token in tokens:
                word_lang(token)
            yield doc
    require(h.hexdigest() == expected and byte_count == expected_bytes,
            "train digest changed during VO adapter pass")


def build_vocab_and_compatible_counts(con):
    con.execute("CREATE TABLE vocab(lang TEXT,w TEXT,n INTEGER,PRIMARY KEY(lang,w)) WITHOUT ROWID")
    for lang in LANGS:
        allowed = SINGLE_ALLOWED[lang]
        rows = con.execute("SELECT w,n FROM forms WHERE lang=? ORDER BY n DESC,w", (lang,))
        selected = itertools.islice(((lang, w, n) for w, n in rows
                                    if len(w) > 1 or w in allowed), DICT_CAP[lang])
        con.executemany("INSERT INTO vocab VALUES(?,?,?)", selected)
    # No old frequencies/whitelist fill, overlays or forced tokens.
    con.execute("CREATE TABLE ban_prev(lang TEXT,w TEXT,PRIMARY KEY(lang,w)) WITHOUT ROWID")
    con.execute("CREATE TABLE ban_next(lang TEXT,w TEXT,PRIMARY KEY(lang,w)) WITHOUT ROWID")
    for lang in LANGS:
        con.executemany("INSERT INTO ban_prev VALUES(?,?)", ((lang,w) for w in BANNED_PREV[lang]))
        con.executemany("INSERT INTO ban_next VALUES(?,?)", ((lang,w) for w in BANNED_NEXT[lang]))
    raw_table(con, "uni", ("lang", "w"))
    raw_table(con, "bi", ("lang", "w1", "w2"))
    raw_table(con, "tri", ("lang", "w1", "w2", "w3"))
    con.execute("INSERT INTO uni SELECT p.lang,p.w,p.n FROM positions p JOIN vocab v ON p.lang=v.lang AND p.w=v.w")
    # Candidate counts mimic the production occurrence filters: adjacent words
    # must be selected vocabulary, no consecutive repeated forms or banned roles.
    con.execute("""INSERT INTO bi
        SELECT r.lang,r.w1,r.w2,r.n FROM raw_bi r
        JOIN vocab a ON a.lang=r.lang AND a.w=r.w1
        JOIN vocab b ON b.lang=r.lang AND b.w=r.w2
        LEFT JOIN ban_prev p ON p.lang=r.lang AND p.w=r.w1
        LEFT JOIN ban_next q ON q.lang=r.lang AND q.w=r.w2
        WHERE r.w1<>r.w2 AND p.w IS NULL AND q.w IS NULL""")
    con.execute("""INSERT INTO tri
        SELECT r.lang,r.w1,r.w2,r.w3,r.n FROM raw_tri r
        JOIN vocab a ON a.lang=r.lang AND a.w=r.w1
        JOIN vocab b ON b.lang=r.lang AND b.w=r.w2
        JOIN vocab c ON c.lang=r.lang AND c.w=r.w3
        LEFT JOIN ban_prev p1 ON p1.lang=r.lang AND p1.w=r.w1
        LEFT JOIN ban_prev p2 ON p2.lang=r.lang AND p2.w=r.w2
        LEFT JOIN ban_next q1 ON q1.lang=r.lang AND q1.w=r.w2
        LEFT JOIN ban_next q2 ON q2.lang=r.lang AND q2.w=r.w3
        WHERE r.w1<>r.w2 AND r.w2<>r.w3 AND p1.w IS NULL AND p2.w IS NULL
          AND q1.w IS NULL AND q2.w IS NULL""")
    con.execute("CREATE TABLE bi_tot(lang TEXT,w1 TEXT,total INTEGER,uniq INTEGER, PRIMARY KEY(lang,w1)) WITHOUT ROWID")
    con.execute("INSERT INTO bi_tot SELECT lang,w1,SUM(n),MAX(1,SUM(CASE WHEN n>=2 THEN 1 ELSE 0 END)) FROM bi GROUP BY lang,w1")
    con.execute("CREATE TABLE continuation(lang TEXT,w TEXT,n INTEGER, PRIMARY KEY(lang,w)) WITHOUT ROWID")
    con.execute("INSERT INTO continuation SELECT lang,w2,COUNT(*) FROM bi WHERE n>=2 GROUP BY lang,w2")
    con.execute("CREATE TABLE tri_tot(lang TEXT,w1 TEXT,w2 TEXT,total INTEGER,PRIMARY KEY(lang,w1,w2)) WITHOUT ROWID")
    con.execute("INSERT INTO tri_tot SELECT lang,w1,w2,SUM(n) FROM tri GROUP BY lang,w1,w2")
    con.commit()


def clamp(value, lo, hi):
    return max(lo, min(hi, value))


def choose_language(con, lang, limits):
    """Production KN+PMI and conditional lift, unit domain weights.

    Keep occurrence counters, continuation and per-context probabilities on disk.
    Per-row and global top-k heaps are bounded by unchanged production limits.
    Explicit Unicode lexical tie order replaces implicit input-order ties.
    """
    total = max(1.0, float(con.execute(
        "SELECT COALESCE(SUM(n),0) FROM uni WHERE lang=?", (lang,)).fetchone()[0]))
    total_cont = max(1.0, float(con.execute(
        "SELECT COALESCE(SUM(n),0) FROM continuation WHERE lang=?", (lang,)).fetchone()[0]))
    norm = EQUIV_CORPUS_TOKENS / total
    con.execute("DROP TABLE IF EXISTS bi_prob")
    con.execute("CREATE TABLE bi_prob(w1 TEXT,w2 TEXT,p REAL,PRIMARY KEY(w1,w2)) WITHOUT ROWID")
    cursor = con.execute("""SELECT b.w1,b.w2,b.n,t.total,t.uniq,
        COALESCE(u1.n,1),COALESCE(u2.n,1),COALESCE(c.n,1)
        FROM bi b JOIN bi_tot t ON t.lang=b.lang AND t.w1=b.w1
        LEFT JOIN uni u1 ON u1.lang=b.lang AND u1.w=b.w1
        LEFT JOIN uni u2 ON u2.lang=b.lang AND u2.w=b.w2
        LEFT JOIN continuation c ON c.lang=b.lang AND c.w=b.w2
        WHERE b.lang=? AND t.total>=? AND COALESCE(u1.n,1)>=? AND b.n>=?
        ORDER BY b.w1,b.w2""",
        (lang, limits["min_bi"], limits["min_bi"], limits["min_bi"]))

    def bigram_rows():
        pending = []
        for w1, group in itertools.groupby(cursor, lambda r:r[0]):
            def candidates():
                for _, w2, c, c1, uniq1, u1, u2, cont in group:
                    p_cont = cont / total_cont
                    p_kn = max(c-D,0.0)/c1+(D*uniq1/c1)*p_cont
                    pmi = math.log2((c*total)/(u1*u2))
                    if (pmi < -0.55 and p_kn < 0.035) or (pmi < -1.2 and p_kn < 0.08):
                        continue
                    pmi_mult = 0.86 + 0.14 * clamp(pmi/4.0,-0.5,1.2)
                    eff = max(c-D,0.5)*norm*pmi_mult*(0.80+0.20*min(1.5,p_kn/max(p_cont,1e-7)/10.0))
                    yield (eff,w2,c/c1)
            cands = heapq.nsmallest(limits["max_bi_next_top"], candidates(),
                                     key=lambda t:(-t[0],t[1]))
            if not cands:
                continue
            pending.extend((w1,w2,p) for _,w2,p in cands)
            if len(pending)>=2048:
                con.executemany("INSERT INTO bi_prob VALUES(?,?,?)",pending)
                pending.clear()
            yield (sum(x[0] for x in cands),w1,[(w2,eff) for eff,w2,_ in cands])
        if pending:
            con.executemany("INSERT INTO bi_prob VALUES(?,?,?)",pending)

    ranked = heapq.nsmallest(limits["max_bi_keys"],bigram_rows(),key=lambda r:(-r[0],r[1]))
    bi_selected = [(w,items if i<limits["top_bi_keys"] else items[:limits["max_bi_next"]])
                   for i,(_,w,items) in enumerate(ranked)]
    cursor.close()
    cur = con.execute("""SELECT t.w1,t.w2,t.w3,t.n,r.total,COALESCE(u.n,1),COALESCE(p.p,0.0)
        FROM tri t JOIN tri_tot r ON r.lang=t.lang AND r.w1=t.w1 AND r.w2=t.w2
        LEFT JOIN uni u ON u.lang=t.lang AND u.w=t.w3
        LEFT JOIN bi_prob p ON p.w1=t.w2 AND p.w2=t.w3
        WHERE t.lang=? AND r.total>=? AND t.n>=? ORDER BY t.w1,t.w2,t.w3""",
        (lang,limits["min_tri"],limits["min_tri"]))

    def trigram_rows():
        for (w1,w2),group in itertools.groupby(cur,lambda r:(r[0],r[1])):
            def candidates():
                for _,_,w3,c3,c12,u3,p in group:
                    p_tri = c3/c12
                    lift = math.log2(p_tri/max(p,u3/total,1e-7))
                    if lift < -0.35 and p_tri < 0.08:
                        continue
                    eff=max(c3-D,0.5)*norm*clamp(1.0+0.14*lift,0.55,1.75)
                    yield eff,w3
            cands=heapq.nsmallest(limits["max_tri_next"],candidates(),key=lambda x:(-x[0],x[1]))
            if cands:
                yield sum(x[0] for x in cands),w1,w2,[(w3,eff) for eff,w3 in cands]
    ranked_tri=heapq.nsmallest(limits["max_tri_keys"],trigram_rows(),
                               key=lambda r:(-r[0],r[1],r[2]))
    cur.close()
    con.commit()
    vo_selected = vo.select_vo(con, lang, limits)
    return bi_selected,[(w1,w2,items) for _,w1,w2,items in ranked_tri],vo_selected


def scaled_limits(lang,scale):
    lim=dict(BASE_LIMITS[lang])
    for key,floor in (("max_bi_keys",6000),("top_bi_keys",1500),
                      ("max_tri_keys",9000),("max_vo_keys",800)):
        lim[key]=max(floor,int(round(lim[key]*scale)))
    return lim


def quantize_freq_u8(eff):
    return clamp(int(round(math.log(max(0.0,float(eff))+1.0)/MAX_FREQ_LOG*255.0)),1,255)


def quantize_vo_u8(strength, max_strength):
    norm = clamp(strength / max(1e-6, max_strength), 0.0, 1.0)
    q = int(round(norm * 255.0))
    return clamp(q, 1, 255)


def pad4(data):
    return data+b"\x00"*((-len(data))&3)


def pack_binary(ru_pack,en_pack):
    """Encode production T9NG v2 CSR including optional Verb->Object rows."""
    words_by_lang=[]
    for lang,pack in zip(LANGS,(ru_pack,en_pack)):
        bi,tri,vo=pack
        words=set()
        for key,*rest in itertools.chain(bi,tri):
            # bi: (w1,entries); tri: (w1,w2,entries)
            words.add(key)
            words.update(rest[:-1])
            words.update(x[0] for x in rest[-1])
        for verb,entries in vo:
            words.add(verb)
            words.update(obj for obj,_ in entries)
        require(all(word_lang(w)==lang for w in words),"cross-language selected row")
        words_by_lang.append(sorted(words))
    ru_words,en_words=words_by_lang
    words=ru_words+en_words
    require(words and len(words)<=INT32_MAX,"unrepresentable/empty T9NG vocabulary")
    word_to_id={w:i for i,w in enumerate(words)}
    width=2 if len(words)<=65535 else 4
    flags=0 if width==2 else 1
    code="H" if width==2 else "i"

    def ids(values):
        require(all(0<=x<len(words) for x in values),"bad selected word id")
        return pad4(struct.pack(f"<{len(values)}{code}",*values))

    def rows_pack(rows,order,quantize):
        keyed=[]
        for row in rows:
            key=tuple(word_to_id[x] for x in row[:-1])
            require(len(key)==order and 1<=len(row[-1])<=255,"invalid CSR row")
            entries=[(word_to_id[w],quantize(eff)) for w,eff in row[-1]]
            require(len({i for i,_ in entries})==len(entries),"duplicate CSR next id")
            keyed.append((key,entries))
        keyed.sort(key=lambda x:x[0])
        require(len({k for k,_ in keyed})==len(keyed),"duplicate CSR keys")
        cols=list(zip(*(k for k,_ in keyed))) if keyed else [()]*order
        counts=bytes(len(x) for _,x in keyed)
        next_ids=[i for _,x in keyed for i,_ in x]
        weights=bytes(q for _,x in keyed for _,q in x)
        require(len(keyed)<=INT32_MAX and len(next_ids)<=INT32_MAX,"CSR int32 overflow")
        return [*(ids(col) for col in cols),pad4(counts),ids(next_ids),pad4(weights)],len(keyed),len(next_ids)

    # VO strengths are normalized globally across both languages, with the
    # production 99.5th-percentile cap when there are more than 200 entries.
    all_vo_strengths=[s for _,items in ru_pack[2]+en_pack[2] for _,s in items]
    max_vo_strength=max(all_vo_strengths) if all_vo_strengths else 1.0
    if len(all_vo_strengths)>200:
        ordered_strengths=sorted(all_vo_strengths)
        max_vo_strength=ordered_strengths[int(len(ordered_strengths)*0.995)]
    bi_chunks,bk,be=rows_pack(ru_pack[0]+en_pack[0],1,quantize_freq_u8)
    tri_chunks,tk,te=rows_pack(ru_pack[1]+en_pack[1],2,quantize_freq_u8)
    vo_chunks,vk,ve=rows_pack(ru_pack[2]+en_pack[2],1,
                                lambda strength: quantize_vo_u8(strength,max_vo_strength))
    wb="\n".join(words).encode("utf-8")
    wp=pad4(wb)
    require(len(wp)<=INT32_MAX,"word bytes int32 overflow")
    header=HEADER.pack(MAGIC,VERSION,flags,len(ru_words),len(en_words),
                       len(wb),len(wp),bk,be,tk,te,vk,ve,MAX_FREQ_LOG,0)
    # Empty VO arrays contribute zero bytes.
    return b"".join([header,wp,*bi_chunks,*tri_chunks,*vo_chunks])


def decode_t9ng(raw):
    """Independent strict decoder of emitted bytes, not a reconstruction from counts."""
    require(type(raw) is bytes and len(raw)>=56,"truncated T9NG")
    magic,version,flags,ru,en,wb,wp,bk,be,tk,te,vk,ve,logf,reserved=struct.unpack_from("<4sHH10ifI",raw)
    vocab=ru+en
    require(magic==b"T9NG" and version==2 and flags in (0,1) and reserved==0,
            "T9NG header mismatch")
    require(ru>=0 and en>=0 and 0<vocab<=INT32_MAX and
            flags==(0 if vocab<=65535 else 1) and 0<wb<=wp and wp==(wb+3)//4*4 and
            all(0<=n<=INT32_MAX for n in (bk,be,tk,te,vk,ve)) and
            any((bk,be,tk,te,vk,ve)) and math.isfinite(logf) and
            abs(logf-math.log(15000.0))<1e-6,"T9NG dimensions or row tables invalid")
    offset=56
    def take(count):
        nonlocal offset
        padded=(count+3)//4*4
        require(offset+padded<=len(raw),"T9NG truncated section")
        require(not any(raw[offset+count:offset+padded]),"T9NG nonzero padding")
        out=raw[offset:offset+count]
        offset+=padded
        return out
    try:
        words=take(wb).decode("utf-8").split("\n")
    except UnicodeDecodeError as exc:
        raise GateError("T9NG invalid UTF-8 words") from exc
    require(len(words)==vocab and len(set(words))==vocab,"word count/duplicate")
    for lang,partition in (("ru",words[:ru]),("en",words[ru:])):
        require(partition==sorted(partition) and all(word_lang(w)==lang for w in partition),
                "word partition/order mismatch")
    unit=2 if flags==0 else 4
    def ids(n):
        arr=struct.unpack("<"+str(n)+("H" if unit==2 else "i"),take(n*unit))
        require(all(0<=x<vocab for x in arr),"T9NG id outside vocab")
        return arr
    def decode_rows(nkeys,nedges,order):
        cols=[ids(nkeys) for _ in range(order)]
        counts=take(nkeys)
        require(sum(counts)==nedges and all(c>0 for c in counts),"CSR row counts mismatch")
        nids=ids(nedges)
        ws=take(nedges)
        require(all(q>0 for q in ws),"zero quantized weight")
        keys=list(zip(*cols))
        require(keys==sorted(set(keys)),"unsorted/duplicate keys")
        rows=[]
        start=0
        for key,c in zip(keys,counts):
            nxt=nids[start:start+c]
            require(len(set(nxt))==len(nxt),"duplicate follower")
            require(all((x<ru)==(key[0]<ru) for x in (*key,*nxt)),"mixed-language CSR row")
            rows.append((tuple(words[x] for x in key),
                         [(words[x],q) for x,q in zip(nxt,ws[start:start+c])]))
            start+=c
        return rows
    br=decode_rows(bk,be,1)
    tr=decode_rows(tk,te,2)
    vr=decode_rows(vk,ve,1)
    require(offset==len(raw),"extra T9NG bytes")
    return {"words":words,"bi_rows":br,"tri_rows":tr,"vo_rows":vr,
            "meta":{"vocab_size":vocab,"ru_words":ru,"en_words":en,"use_u16":flags==0,
                    "bi_keys":bk,"bi_entries":be,"tri_keys":tk,"tri_entries":te,
                    "vo_keys":vk,"vo_entries":ve,"raw_bytes":len(raw)}}


def gzip_bytes(raw):
    buf=io.BytesIO()
    with gzip.GzipFile(fileobj=buf,filename="",mode="wb",mtime=0,compresslevel=9) as g:
        g.write(raw)
    return buf.getvalue()


def choose_binary(con):
    best=None
    attempts=[]
    scale=1.0
    for attempt in range(6):
        lim={lang:scaled_limits(lang,scale) for lang in LANGS}
        packs=[choose_language(con,lang,lim[lang]) for lang in LANGS]
        if not any(p[0] or p[1] or p[2] for p in packs):
            attempts.append({"attempt":attempt+1,"scale":scale,"limits":lim,
                             "outcome":"no_eligible_rows"})
            return None,attempts,"blocked_no_ngram_candidates"
        raw=pack_binary(*packs)
        meta=decode_t9ng(raw)["meta"]
        gz=gzip_bytes(raw)
        attempts.append({"attempt":attempt+1,"scale":scale,"limits":lim,
                         "gzip_bytes":len(gz),"meta":meta,
                         "outcome":"within_cap" if len(gz)<=MAX_GZ_BYTES else "oversize"})
        if len(gz)<=MAX_GZ_BYTES:
            best=(raw,gz,meta,attempt+1,lim)
            if len(gz)>=TARGET_GZ_BYTES-40*1024 or attempt>=3:
                break
            scale*=min(1.22,math.sqrt(TARGET_GZ_BYTES/max(1,len(gz))))
        else:
            scale*=(TARGET_GZ_BYTES/len(gz))*0.96
    return best,attempts,("complete" if best is not None else "blocked_gzip_budget")


def write_counts(con,out):
    # Historical vocab counts are never loaded. Unit weighting is explicit.
    table_stats={}
    for lang in LANGS:
        with (out/(lang+"_dict.txt.gz")).open("wb") as target:
            with gzip.GzipFile(fileobj=target,filename="",mode="wb",mtime=0,compresslevel=9) as g:
                for w,n in con.execute("SELECT w,n FROM vocab WHERE lang=? ORDER BY n DESC,w",(lang,)):
                    g.write(f"{w} {n}\n".encode("utf-8"))
    with (out/"observed_forms.tsv").open("w",encoding="utf-8",newline="\n") as f:
        f.write("lang\tform\traw_count\tdomain_weighted_count\tdictionary_selected\n")
        for lang,w,n,selected in con.execute("""SELECT f.lang,f.w,f.n,CASE WHEN v.w IS NULL THEN 0 ELSE 1 END
                FROM forms f LEFT JOIN vocab v ON v.lang=f.lang AND v.w=f.w ORDER BY f.lang,f.w"""):
            f.write(f"{lang}\t{w}\t{n}\t{n}\t{selected}\n")
    for path,table,fields in (("raw_bigrams.tsv","raw_bi",("lang","w1","w2")),
                              ("raw_trigrams.tsv","raw_tri",("lang","w1","w2","w3"))):
        cols=",".join(fields)
        with (out/path).open("w",encoding="utf-8",newline="\n") as f:
            f.write("\t".join((*fields,"raw_count","domain_weighted_count"))+"\n")
            for row in con.execute(f"SELECT {cols},n FROM {table} ORDER BY {cols}"):
                f.write("\t".join(str(x) for x in (*row,row[-1]))+"\n")
    for t in ("forms","vocab","positions","raw_bi","raw_tri","uni","bi","tri"):
        table_stats[t]={}
        for lang in LANGS:
            types,n=con.execute(f"SELECT COUNT(*),COALESCE(SUM(n),0) FROM {t} WHERE lang=?",(lang,)).fetchone()
            table_stats[t][lang]={"types":types,"raw_occurrences":n,"domain_weighted_occurrences":n}
    return table_stats


def file_records(out):
    records = {}
    names = {p.name for p in out.iterdir()}
    required = {"ru_dict.txt.gz","en_dict.txt.gz","observed_forms.tsv","raw_bigrams.tsv","raw_trigrams.tsv"}
    require(required <= names <= required | {"ngrams.bin.gz"}, "unexpected G3 output inventory")
    for name in sorted(names):
        p = out / name
        digest,size=hash_file(p)
        records[p.name]={"sha256":digest,"bytes":size}
        if p.name.endswith("_dict.txt.gz"):
            h=hashlib.sha256()
            n=0
            with safe_input(p) as compressed, gzip.GzipFile(fileobj=compressed,mode="rb") as f:
                for chunk in iter(lambda:f.read(1024*1024),b""):
                    h.update(chunk)
                    n+=len(chunk)
            records[p.name].update(raw_sha256=h.hexdigest(),raw_bytes=n)
    return records


def run(input_dir,output_dir, *, pilot=None, vo_adapter="disabled"):
    # Do not resolve symlinks first. G1 checks all ancestors and holds native
    # handles. Trust the operator-owned frozen parent, not a hostile same-UID race.
    require(vo_adapter in VO_ADAPTERS, "unknown VO adapter")
    require(vo_adapter=="disabled" or pilot is None,
            "clean VO adapter is admitted only for synthetic G2 without pilot/real scope")
    root=absolute(input_dir)
    out=absolute(output_dir)
    require(not out.is_relative_to(root),"G3 output may not be under input")
    with safe_directory(root), safe_directory(out.parent):
        require(not out.exists() and not out.is_symlink(),
                "output must be a new directory under an existing parent")
        return _run(root,out,pilot,vo_adapter=vo_adapter)


def _run(root,out,pilot=None,vo_adapter="disabled"):
    r,receipt_sha,receipt_size,declared_train,declared_val=read_receipt(root, pilot)
    vo_enabled=vo_adapter!="disabled"
    adapter=None
    vo_dependency_meta=None
    vo_dictionary_meta=None
    if vo_enabled:
        require(pilot is None and r.get("mode")=="synthetic",
                "clean VO adapter is admitted only for synthetic G2")
        dependency=vo.verify_dependency()
        adapter=vo.open_adapter(dependency=dependency)
    with tempfile.TemporaryDirectory(prefix=".g3-scratch-",dir=out.parent) as td, \
         tempfile.TemporaryDirectory(prefix=".g3-publish-",dir=out.parent) as staging:
        tmp=Path(td)
        target=Path(staging)
        with safe_directory(target):
            con=new_db(tmp/"counts.sqlite")
            try:
                actual,sources=ingest_train(con,root,r["train_sha256"],r["train_bytes"],declared_train)
                build_vocab_and_compatible_counts(con)
                vo_stats=None
                if adapter is not None:
                    ru_vocab={row[0] for row in con.execute("SELECT w FROM vocab WHERE lang='ru'")}
                    rows=iter_verified_train_rows(root,r["train_sha256"],r["train_bytes"])
                    vo_stats=adapter.collect_compatible(con,rows,ru_vocab)
                    vo_dependency_meta=adapter.dependency
                    vo_dictionary_meta=adapter.dictionary_meta
                    # Release the morphology analyzer/cache and vocab set before packing.
                    adapter=None
                    rows=None
                    ru_vocab=None
                else:
                    blocked={"status":"blocked_no_approved_pos_dependency","pair_types":0,
                             "observations":0,"weighted_units":0,"weighted_count":0.0,
                             "weight_denominator":vo.VO_WEIGHT_DENOMINATOR,
                             "selected_keys":0,"selected_entries":0}
                    vo_stats={"rows_seen":0,"ru":dict(blocked),"en":dict(blocked)}
                stats=write_counts(con,target)
                require(sum(stats["forms"][lang]["raw_occurrences"] for lang in LANGS)
                        ==actual["lexical_tokens"]["total"],"raw count reconciliation failed")
                pack,attempts,status=choose_binary(con)
            finally:
                con.close()
            binary=None
            if pack is not None:
                raw,gz,meta,attempt,lim=pack
                require(status=="complete" and len(gz)<=MAX_GZ_BYTES,"binary gate failure")
                if not vo_enabled:
                    require(meta["vo_keys"]==0 and meta["vo_entries"]==0,
                            "VO gate emitted rows while disabled")
                parsed_for_vo=decode_t9ng(raw)
                for key,entries in parsed_for_vo["vo_rows"]:
                    lang=word_lang(key[0])
                    vo_stats[lang]["selected_keys"]+=1
                    vo_stats[lang]["selected_entries"]+=len(entries)
                (target/"ngrams.bin.gz").write_bytes(gz)
                binary={**meta,"raw_sha256":sha(raw),"gzip_sha256":sha(gz),
                        "gzip_bytes":len(gz),"selected_attempt":attempt,"limits":lim}
            stats["vo"]={"rows_seen":vo_stats["rows_seen"],
                          **{lang:dict(vo_stats[lang]) for lang in LANGS}}
            # Check all input identities again before publishing the new output folder.
            require(hash_file(root/"process_receipt.json")== (receipt_sha,receipt_size),
                    "G2 receipt changed before output")
            for split in ("train","validation"):
                require(hash_file(root/(split+".jsonl"))==(r[split+"_sha256"],r[split+"_bytes"]),
                        "G2 input changed before output")
            repo=Path(__file__).resolve().parents[2]
            references={}
            for rel in ("scripts/build_ngrams.py","src/engine/04e_binary_ngrams.js"):
                b=safe_read(repo/rel)
                references[rel]={"sha256":sha(b),"bytes":len(b),"use":"reference_code_only"}
            adapter_path=Path(vo.__file__).resolve()
            adapter_bytes=safe_read(adapter_path)
            if not vo_enabled:
                vo_gate=dict(VO_GATE) if pilot is None else {
                    **VO_GATE, "reason": "No clean, scoped POS/morphology dependency is admitted; VO is disabled."
                }
            else:
                vo_gate={
                    "status":"enabled_pinned_opencorpora_train_only",
                    "entries":binary["vo_entries"] if binary is not None else 0,
                    "enabled":True,
                    "reason":("RU Verb->Object is computed train-only from verified G2 train rows "
                              "using pinned pymorphy3 2.0.6 and pymorphy3-dicts-ru 2.4.417150.4580142 "
                              "OpenCorpora dictionary data (CC BY-SA 3.0). English VO stays blocked "
                              "without an approved EN POS dependency; synthetic-only scope."),
                    "scope":{"train_only":True,"synthetic_only":True,"real_unpc_allowed":False,
                             "validation_parsed":False,"legacy_assets_used":False},
                    "languages":{
                        "ru":{**vo_stats["ru"],
                              "selected_keys":stats["vo"]["ru"]["selected_keys"],
                              "selected_entries":stats["vo"]["ru"]["selected_entries"]},
                        "en":{"status":"blocked_no_approved_en_pos_dependency","pair_types":0,
                              "observations":0,"weighted_units":0,"weighted_count":0.0,
                              "weight_denominator":vo.VO_WEIGHT_DENOMINATOR,
                              "selected_keys":0,"selected_entries":0},
                    },
                    "dependency":{**vo_dependency_meta,
                                  "loaded_dictionary_meta":vo_dictionary_meta},
                    "formula":{"reference":"scripts/build_ngrams.py",
                               "search_window_tokens":5,
                               "distance_weight_units_denominator":vo.VO_WEIGHT_DENOMINATOR,
                               "distance_weight_units":list(vo.VO_DISTANCE_UNITS),
                               "pmi_min":vo.VO_PMI_MIN,
                               "strength":"c**0.55 * max(0.5, pmi - 0.8)",
                               "document_run_script_gap_crossing":False,
                               "vocabulary":"selected_train_only",
                               "source_weight":"unit",
                               "tie_break":"score_desc_then_lexical_asc",
                               "packing":"global_both_languages_99.5pct_cap_over_200_then_u8_1..255"},
                }
            result={
                "schema_version":1,"stage":"G3","mode":r["mode"],"status":status,
                "production_replacement_allowed":False,"training_allowed":False,
                "train_sha256":r["train_sha256"],"validation_sha256":r["validation_sha256"],
                "process_receipt_sha256":receipt_sha,
                "manifest_sha256":r.get("manifest_sha256"),"scope_sha256":r.get("scope_sha256"),
                "input":{"g2_receipt_sha256":receipt_sha,"g2_receipt_bytes":receipt_size,
                         "intake_sha256":r["intake_sha256"],"intake_receipt_sha256":r["intake_receipt_sha256"],
                         "train_sha256":r["train_sha256"],"train_bytes":r["train_bytes"],
                         "validation_sha256":r["validation_sha256"],"validation_bytes":r["validation_bytes"],
                         "validation_role":"byte_integrity_only_not_parsed"},
                "train_counts":actual,"validation_counts_declared_by_g2_unparsed":declared_val,
                "actual_train_source_usage":sources,"counts":stats,"vo_gate":vo_gate,
                "dictionary_policy":{"caps":DICT_CAP,"order":"count_desc_then_lexical_asc",
                                     "frequency_kind":"raw_observed_lexical_tokens",
                                     "single_chars":"production_allowed_observed_only",
                                     "domain_weight_policy":"unit_for_all_admitted_train" if pilot is not None else "unit_for_all_admitted_synthetic_train",
                                     "no_legacy_fill":True},
                "ngram_policy":{"name":"t9ng-v2-native-kn-pmi-lift", "max_gzip_bytes":MAX_GZ_BYTES,
                                "target_gzip_bytes":TARGET_GZ_BYTES,"equivalent_tokens":EQUIV_CORPUS_TOKENS,
                                "discount":D,"max_freq_scale":MAX_FREQ_SCALE,
                                "raw_counts":"contiguous_same_script_runs_no_cross_boundary_including_repeats",
                                "compatible_counts":"observed_selected_vocab_and_production_repeat_and_noise_filters",
                                "tie_break":"score_desc_then_lexical_asc",
                                "no_legacy_frequencies_caches_or_overlays":True},
                "attempts":attempts,"t9ng":binary,"artifacts":file_records(target),
                "producer":{"sha256":sha(safe_read(Path(__file__))),
                            "vo_adapter":{"sha256":sha(adapter_bytes),"bytes":len(adapter_bytes)},
                            "references":references},
            }
            (target/"ngram_receipt.json").write_bytes(canonical_json(result))
        # Same-parent atomic no-replace publication from G1 (no POSIX overwrite race).
        publish_output(target,out)
    return result


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input",required=True,help="verified synthetic G2 output directory")
    parser.add_argument("--output",required=True,help="new G3 candidate directory")
    parser.add_argument("--vo-adapter",choices=VO_ADAPTERS,default="disabled",
                        help="disabled (default) or pinned-opencorpora train-only RU Verb->Object")
    args=parser.parse_args(argv)
    try:
        result=run(args.input,args.output,vo_adapter=args.vo_adapter)
    except (GateError,IntakeError,OSError,sqlite3.Error,vo.AdapterError) as exc:
        print("G3 rejected: "+str(exc))
        return 1
    print("G3 "+result["status"]+"; synthetic only; no training or production replacement")
    return 0 if result["status"]=="complete" else 2


if __name__ == "__main__":
    raise SystemExit(main())
