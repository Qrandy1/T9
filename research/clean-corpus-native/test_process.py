#!/usr/bin/env python3
"""G2 adversarial synthetic tests and opt-in bounded scaling fixture.

Run: python -B test_process.py
Scale, explicitly: python -B test_process.py --scale 2000
No real corpora or product validation/test assets.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import random
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest

import process as g2
from intake import FIXTURE_LICENSE

SOURCES = {
    "synthetic-project-authored": ("project_local", "local_jsonl"),
    "synthetic-un-v1": ("un_parallel", "parallel_tsv"),
}
ALPHABETS = {
    "en": "abcdefghijklmnopqrstuvwxyz",
    "ru": "абвгдежзиклмнопрстуфхцчшщъыьэюя",
}


def words(lang, start, n=32):
    abc = ALPHABETS[lang]
    result = []
    for value in range(start, start + n):
        letters = []
        for _ in range(5):
            letters.append(abc[value % len(abc)])
            value //= len(abc)
        result.append("".join(letters))
    return result


def rev(label):
    return hashlib.sha256(label.encode()).hexdigest()


def record(source, revision, doc, family, lang, text):
    return {
        "source_id": source, "revision": revision, "doc_id": doc,
        "family_id": family, "lang": lang, "text": text,
        "source_sha256": rev("synthetic-artifact:" + source + ":" + revision),
    }


def make_bundle(path, rows):
    """Self-generated G1-shaped synthetic unit fixture (no intake source read).

    Integration against actual G1 adapter output is separate.
    """
    path.mkdir()
    counts = {}
    sha = hashlib.sha256()
    size = 0
    with (path / "intake.jsonl").open("xb") as out:
        for row in rows:
            key = row["source_id"], row["revision"]
            counts[key] = counts.get(key, 0) + 1
            raw = g2.newline(row)
            out.write(raw)
            sha.update(raw)
            size += len(raw)
    sources = []
    for (source, revision), n in sorted(counts.items()):
        adapter, role = SOURCES[source]
        sources.append({
            "source_id": source, "revision": revision, "snapshot_sha256": revision,
            "adapter": adapter, "license_sha256": g2.hexdigest(FIXTURE_LICENSE),
            "artifacts": [{"role": role, "sha256": rev("synthetic-artifact:" + source + ":" + revision),
                           "bytes": 100}],
            "input_records": n, "accepted_records": n, "rejected_records": 0, "rejections": {},
        })
    receipt = {
        "schema_version": 1, "stage": "G1", "mode": "synthetic",
        "manifest_sha256": rev("synthetic-manifest"), "scope_sha256": rev("synthetic-scope"),
        "intake_sha256": sha.hexdigest(), "intake_bytes": size, "sources": sources,
        "input_records": sum(counts.values()), "accepted_records": sum(counts.values()),
        "rejected_records": 0,
    }
    (path / "intake_receipt.json").write_bytes(g2.newline(receipt))
    return receipt


def paired_rows(groups=12):
    source = "synthetic-project-authored"
    for g in range(groups):
        for lang in ("ru", "en"):
            yield record(source, rev("project-first"), f"d{g}-{lang}", f"project:g{g}", lang,
                         " ".join(words(lang, 1000 * (g + 1))))


def read_rows(path, split):
    return [json.loads(line) for line in (path / (split + ".jsonl")).read_text(encoding="utf8").splitlines()]


def verify_no_cross_pair(train, validation):
    assert not {r["family_id"] for r in train} & {r["family_id"] for r in validation}
    assert not {r["declared_family_id"] for r in train} & {r["declared_family_id"] for r in validation}
    for a in train:
        for b in validation:
            assert a["tokens"] != b["tokens"]
            x, y = g2.trigram_set(a["tokens"]), g2.trigram_set(b["tokens"])
            if x or y:
                assert 5 * len(x & y) < 4 * len(x | y)


class ProcessingTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="t9-native-g2-test-")
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def run_bundle(self, rows, label="a", **config):
        inp, out = self.root / ("in-" + label), self.root / ("out-" + label)
        make_bundle(inp, rows)
        receipt = g2.run(inp, out, **config)
        return receipt, out

    def test_normalization_boundaries_and_filters(self):
        tokens, runs, reason, drops = g2.normalize("ЁЖ идёт домой, потом 12 Лес растёт. Два коротких!", "ru")
        self.assertIsNone(reason)
        self.assertEqual(tokens, ["еж", "идет", "домой", "потом", "лес", "растет"])
        self.assertEqual(runs, [["еж", "идет", "домой"], ["потом"], ["лес", "растет"]])
        self.assertEqual(drops["sentence_too_short"]["lexical_tokens"]["ru"], 2)
        self.assertEqual(drops["nonlexical_numeric_or_symbol"]["spans"], 1)
        self.assertEqual(g2.normalize("проектное слово sample words", "ru")[0],
                         ["проектное", "слово", "sample", "words"])
        for text in ("Запись email: example.invalid@example.invalid", "номер 000-000-0000 здесь",
                     "hello <unfinished markup", "one https://example.invalid two",
                     "one two abc\u200b", "one deux élève", "ip 192.0.2.1 placeholder",
                     "passport: invented", "token: fake dummy"):
            self.assertIsNotNone(g2.normalize(text, "en")[2], msg="should reject synthetic suspicious document")
        self.assertEqual(g2.normalize("one two. three four", "en")[2], "document_too_short")

    def test_family_exact_near_cross_source_revision_deterministic(self):
        rows = list(paired_rows())
        source_a, source_b = "synthetic-project-authored", "synthetic-un-v1"
        ru0 = rows[0]["text"]
        # Same lexical content across an unrelated source revision; bridge must
        # join the EN companion of both declared families before split.
        rows += [
            record(source_b, rev("un-first"), "exact-ru", "un-v1:extra", "ru", ru0.upper()),
            record(source_b, rev("un-first"), "extra-en", "un-v1:extra", "en",
                   " ".join(words("en", 555000))),
            record(source_a, rev("project-second"), "near-ru", "project:near", "ru",
                   ru0 + " " + words("ru", 987654, 1)[0]),
            record(source_a, rev("project-second"), "near-en", "project:near", "en",
                   " ".join(words("en", 666000))),
            # Version of existing family should remain, even if not similar.
            record(source_a, rev("project-second"), "version-ru", "project:g0", "ru",
                   " ".join(words("ru", 333000))),
            # Same source/document ID across revisions must not leak even if
            # upstream family label changes and lexical content differs.
            record(source_a, rev("project-second"), "d0-ru", "project:renamed", "ru",
                   " ".join(words("ru", 334000))),
            # Explicit synthetic PII sentinel, no output text or parsed personal content.
            record(source_a, rev("project-second"), "drop-en", "project:drop", "en",
                   "invented fixture email: test@example.invalid"),
        ]
        r1, p1 = self.run_bundle(rows)
        r2, p2 = self.run_bundle(rows, label="b")
        self.assertEqual(r1, r2)
        for name in ("train.jsonl", "validation.jsonl", "process_receipt.json"):
            self.assertEqual((p1 / name).read_bytes(), (p2 / name).read_bytes())
        shuffled = list(rows)
        random.Random(6).shuffle(shuffled)
        r3, p3 = self.run_bundle(shuffled, label="c")
        for split in ("train", "validation"):
            self.assertEqual((p1 / (split + ".jsonl")).read_bytes(), (p3 / (split + ".jsonl")).read_bytes())
        self.assertNotEqual(r1["intake_sha256"], r3["intake_sha256"])
        train, val = read_rows(p1, "train"), read_rows(p1, "validation")
        verify_no_cross_pair(train, val)
        all_rows = train + val
        linked = [r for r in all_rows if r["declared_family_id"] in
                  {"project:g0", "un-v1:extra", "project:near", "project:renamed"}]
        self.assertGreaterEqual(len(linked), 4)
        self.assertEqual(len({r["family_id"] for r in linked}), 1)
        self.assertEqual(r1["counts"]["rejected_records"], 1)
        self.assertEqual(r1["dedup_work"]["exact_duplicate_rows"], 1)
        self.assertGreaterEqual(r1["dedup_work"]["near_union_edges"], 1)
        self.assertEqual(r1["counts"]["dedup_dropped_records"], 2)
        for row in all_rows:
            self.assertNotIn("text", row)
            self.assertEqual(row["tokens"], [w for run in row["token_runs"] for w in run])
        self.assertEqual(set(x.name for x in p1.iterdir()),
                         {"train.jsonl", "validation.jsonl", "process_receipt.json"})

    def test_reject_tamper_unknown_source_duplicate_id_no_publish(self):
        rows = list(paired_rows())
        inp = self.root / "in"
        receipt = make_bundle(inp, rows)
        original = (inp / "intake.jsonl").read_bytes()
        (inp / "intake.jsonl").write_bytes(original.replace(b"synthetic-project-authored", b"synthetic-project-authorex", 1))
        with self.assertRaises(ValueError):
            g2.run(inp, self.root / "out")
        self.assertFalse((self.root / "out").exists())
        (inp / "intake.jsonl").write_bytes(original)
        bad_receipt = dict(receipt, mode="real")
        (inp / "intake_receipt.json").write_bytes(g2.newline(bad_receipt))
        with self.assertRaises(ValueError):
            g2.run(inp, self.root / "out")
        self.assertFalse((self.root / "out").exists())
        dupe_input = self.root / "dupe"
        make_bundle(dupe_input, rows + [rows[0]])
        with self.assertRaisesRegex(ValueError, "duplicate"):
            g2.run(dupe_input, self.root / "out")
        self.assertFalse((self.root / "out").exists())
        bad_input = self.root / "wrong-hash"
        changed = [dict(rows[0], source_sha256=rev("wrong"))] + rows[1:]
        make_bundle(bad_input, changed)
        with self.assertRaisesRegex(ValueError, "source"):
            g2.run(bad_input, self.root / "out")
        self.assertFalse((self.root / "out").exists())

    def test_hardlink_and_unexpected_input_and_existing_output(self):
        inp = self.root / "in"
        make_bundle(inp, paired_rows())
        extra = inp / "unexpected"
        extra.write_text("synthetic")
        with self.assertRaises(ValueError):
            g2.run(inp, self.root / "out")
        extra.unlink()
        target = self.root / "out"
        target.mkdir()
        with self.assertRaises(ValueError):
            g2.run(inp, target)
        self.assertEqual(list(target.iterdir()), [])
        extra = self.root / "linked"
        try:
            os.link(inp / "intake.jsonl", extra)
        except OSError:
            self.skipTest("hardlinks unsupported")
        with self.assertRaises((ValueError, OSError)):
            g2.run(inp, self.root / "out-two")
        self.assertFalse((self.root / "out-two").exists())

    def test_blocked_synthetic_5gram_and_unmet_language_quota(self):
        rows = list(paired_rows())
        blocked = g2.hexdigest("\x1f".join(rows[0]["text"].split()[:5]).encode())
        receipt, out = self.run_bundle(rows, blocked_5grams=[blocked])
        self.assertEqual(receipt["counts"]["exclusions"]["blocked_synthetic_5gram"], 1)
        self.assertFalse(any(row["doc_id"] == rows[0]["doc_id"] and row["lang"] == "ru"
                             for split in ("train", "validation") for row in read_rows(out, split)))
        inp = self.root / "single-lang"
        make_bundle(inp, [r for r in rows if r["lang"] == "en"])
        with self.assertRaisesRegex(ValueError, "language quota"):
            g2.run(inp, self.root / "shortfall")
        self.assertFalse((self.root / "shortfall").exists())

    def test_prefix_join_matches_reference_and_limit_fails_closed(self):
        rng = random.Random(511)
        # Independent all-pairs oracle on small sets, including exact 4/5.
        grams = [{"a", "b", "c", "d"}, {"a", "b", "c", "d", "e"}]
        for _ in range(25):
            base = set(rng.sample([f"g{i}" for i in range(80)], 12))
            grams.extend([base, set(list(sorted(base))[:-1] + [f"extra{_}"])])
        db = g2.setup_db(self.root / "oracle.sqlite", 16 * 1024**2)
        fam, dup = g2.Union(db, "family_union"), g2.Union(db, "duplicate_union")
        for doc, row in enumerate(grams, 1):
            fam.add(doc)
            dup.add(doc)
            db.execute("INSERT INTO gram_sets VALUES (?,?)", (doc, len(row)))
            db.executemany("INSERT INTO doc_grams VALUES (?,?)", ((doc, gram) for gram in row))
        # Brute force graph; O(n²) allowed only in tiny testing oracle.
        graph = {i: set() for i in range(len(grams))}
        for i, a in enumerate(grams):
            for j, b in enumerate(grams[:i]):
                if 5 * len(a & b) >= 4 * len(a | b):
                    graph[i].add(j)
                    graph[j].add(i)
        g2.near_join(db, fam, dup, 4096)
        for i in graph:
            stack, reached = [i], {i}
            while stack:
                for child in graph[stack.pop()] - reached:
                    reached.add(child)
                    stack.append(child)
            self.assertEqual({j for j in graph if dup.find(i + 1) == dup.find(j + 1)}, reached)
        self.assertEqual(dup.find(1), dup.find(2))
        db.close()
        # Multiple almost identical unique documents force posting-limit stop.
        rows = list(paired_rows())
        shared = rows[0]["text"]
        rows.extend(record("synthetic-project-authored", rev("adversarial"), f"bad-{i}",
                           f"project:bad-{i}", "ru", shared + " " + words("ru", 750000 + i, 1)[0])
                    for i in range(5))
        inp = self.root / "bounded"
        make_bundle(inp, rows)
        with self.assertRaisesRegex(ValueError, "posting budget exceeded"):
            g2.run(inp, self.root / "not-published", posting_limit=1)
        self.assertFalse((self.root / "not-published").exists())


def synthetic_scale_rows(groups):
    source = "synthetic-project-authored"
    revision = rev("synthetic-scale")
    vocabulary = {lang: words(lang, 1, 1019) for lang in ("ru", "en")}
    for i in range(groups):
        for lang in ("ru", "en"):
            rng = random.Random(202601 + i * 2 + (lang == "en"))
            tokens = vocabulary[lang][:5] + rng.sample(vocabulary[lang][5:], 27)
            yield record(source, revision, f"s{i}-{lang}", f"project:scale{i}", lang, " ".join(tokens))


def peak_rss():
    """Process peak working set bytes or Linux ru_maxrss bytes; measurement only."""
    if os.name == "nt":
        import ctypes
        class Counters(ctypes.Structure):
            _fields_ = [("cb", ctypes.c_ulong), ("PageFaultCount", ctypes.c_ulong),
                        *[(name, ctypes.c_size_t) for name in
                          ("PeakWorkingSetSize", "WorkingSetSize", "QuotaPeakPagedPoolUsage",
                           "QuotaPagedPoolUsage", "QuotaPeakNonPagedPoolUsage",
                           "QuotaNonPagedPoolUsage", "PagefileUsage", "PeakPagefileUsage")]]
        counters = Counters()
        counters.cb = ctypes.sizeof(counters)
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.GetCurrentProcess.restype = ctypes.c_void_p
        psapi = ctypes.WinDLL("psapi", use_last_error=True)
        psapi.GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.POINTER(Counters), ctypes.c_ulong]
        psapi.GetProcessMemoryInfo.restype = ctypes.c_int
        if psapi.GetProcessMemoryInfo(kernel.GetCurrentProcess(), ctypes.byref(counters), counters.cb):
            return counters.PeakWorkingSetSize
        return None
    if sys.platform.startswith("linux"):
        import resource
        return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024
    return None


def run_scale(groups):
    if not 10 <= groups <= 500_000:
        raise ValueError("scale groups must be in [10,500000]; explicit run only")
    with tempfile.TemporaryDirectory(prefix="t9-native-g2-scale-") as name:
        root = Path(name)
        inp = root / "input"
        make_bundle(inp, synthetic_scale_rows(groups))
        started = time.perf_counter()
        first = g2.run(inp, root / "run-a")
        elapsed = time.perf_counter() - started
        rss = peak_rss()
        started = time.perf_counter()
        second = g2.run(inp, root / "run-b")
        elapsed_b = time.perf_counter() - started
        if first != second:
            raise RuntimeError("repeat receipt differs")
        print(json.dumps({
            "synthetic_only": True, "groups": groups, "input_records": groups * 2,
            "elapsed_seconds": round(elapsed, 3), "repeat_seconds": round(elapsed_b, 3),
            "records_per_second": round(groups * 2 / elapsed, 1),
            "peak_process_rss_bytes": rss, "train_sha256": first["train_sha256"],
            "validation_sha256": first["validation_sha256"],
            "repeat_receipt_equal": True, "dedup_work": first["dedup_work"],
            "counts": first["counts"],
        }, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--scale":
        run_scale(int(sys.argv[2]))
    else:
        unittest.main()
