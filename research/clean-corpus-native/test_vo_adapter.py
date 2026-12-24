"""Positive/negative tests for the pinned clean G3 RU Verb->Object adapter."""
from __future__ import annotations

import ast
import collections
import copy
import gzip
import hashlib
import json
import math
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import time
import unittest
from unittest import mock

import ngrams as g
import vo_adapter as vo

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]


def make_doc(i, lang, runs, family=None, identity=None):
    return dict(
        source_id="synthetic-vo-test",
        revision="v1",
        doc_id=identity or str(i),
        declared_family_id=str(i),
        family_id=g.sha(str(family if family is not None else i).encode()),
        lang=lang,
        source_sha256=g.sha(b"synthetic-source"),
        tokens=[w for run in runs for w in run],
        token_runs=runs,
        split="train",
    )


def fixture(root, rows, val=b"not parsed, only hashed\n"):
    root.mkdir()
    data = b"".join(g.canonical_json(row) for row in rows)
    (root / "train.jsonl").write_bytes(data)
    (root / "validation.jsonl").write_bytes(val)
    counts = collections.Counter(g.word_lang(w) for row in rows for w in row["tokens"])
    first = {
        "schema_version": 1,
        "stage": "G2",
        "mode": "synthetic",
        "train_sha256": g.sha(data),
        "validation_sha256": g.sha(val),
        "train_bytes": len(data),
        "validation_bytes": len(val),
        "counts": {
            "train": {
                "records": len(rows),
                "groups": len({r["family_id"] for r in rows}),
                "lexical_tokens": dict(ru=counts["ru"], en=counts["en"], total=sum(counts.values())),
            },
            "validation": {"records": 0, "groups": 0, "lexical_tokens": {"ru": 0, "en": 0, "total": 0}},
        },
    }
    for key in ("intake_sha256", "intake_receipt_sha256", "manifest_sha256", "scope_sha256"):
        first[key] = g.sha(key.encode())
    (root / "process_receipt.json").write_bytes(g.canonical_json(first))
    return first


def positive_rows():
    rows = []
    next_id = 0

    def add(runs, count):
        nonlocal next_id
        for _ in range(count):
            rows.append(make_doc(next_id, "ru", runs))
            next_id += 1

    # Target verb: 12 adjacent (dist 0) + 12 through a skipped adjective (dist 1).
    add([["отправить", "письмо", "сегодня"]], 12)
    add([["отправить", "новое", "письмо", "сегодня"]], 12)
    # Three distinct background verb->object pairs raise vo_total for PMI.
    add([["проверить", "файл", "сегодня"]], 20)
    add([["создать", "задачу", "сегодня"]], 20)
    add([["открыть", "отчет", "сегодня"]], 20)
    return rows


def bounded_rows():
    rows = []
    next_id = 0

    def add(runs, count=8):
        nonlocal next_id
        for _ in range(count):
            rows.append(make_doc(next_id, "ru", runs))
            next_id += 1

    # Every serviceable pair below is separated by a real boundary or policy.
    add([["отправить"], ["письмо", "сегодня"]])                     # gap/punctuation
    add([["отправить", "сегодня"], ["письмо", "сегодня"]])          # two runs
    add([["отправить", "hello", "письмо", "сегодня"]])              # script switch
    add([["быть", "письмо", "сегодня"]])                            # stop verb
    add([["отправить", "время", "сегодня"]])                        # stop object
    add([["отправить", "казино", "сегодня"]])                       # banned object
    add([["отправить", "москва", "сегодня"]])                       # Geox name
    add([["дал", "письмо", "сегодня"]])                             # short verb
    # Explicit document boundary: verb-only rows then object-only rows.
    for _ in range(8):
        rows.append(make_doc(next_id, "ru", [["отправить", "сегодня"]]))
        next_id += 1
        rows.append(make_doc(next_id, "ru", [["письмо", "сегодня"]]))
        next_id += 1
    return rows


def production_pack_functions():
    tree = ast.parse((REPO / "scripts/build_ngrams.py").read_text(encoding="utf-8"))
    names = {"clamp", "quantize_freq_u8", "quantize_vo_u8", "pad4",
             "pack_ids", "build_binary_payload"}
    module = ast.Module(body=[n for n in tree.body if isinstance(n, ast.FunctionDef)
                              and n.name in names], type_ignores=[])
    ns = dict(collections=collections, math=math, struct=__import__("struct"),
              EQUIV_CORPUS_TOKENS=g.EQUIV_CORPUS_TOKENS,
              MAX_FREQ_LOG=g.MAX_FREQ_LOG, MAGIC=g.MAGIC, VERSION=g.VERSION,
              HEADER_SIZE=g.HEADER_SIZE)
    exec(compile(module, "production-vo-pure-functions", "exec"), ns)
    return ns


def production_score_function():
    tree = ast.parse((REPO / "scripts/build_ngrams.py").read_text(encoding="utf-8"))
    names = {"clamp", "score_and_select_language"}
    module = ast.Module(body=[n for n in tree.body if isinstance(n, ast.FunctionDef)
                              and n.name in names], type_ignores=[])
    ns = dict(collections=collections, math=math, time=time, print=lambda *a, **k: None,
              EQUIV_CORPUS_TOKENS=g.EQUIV_CORPUS_TOKENS)
    exec(compile(module, "production-vo-scoring", "exec"), ns)
    return ns["score_and_select_language"]


def ru_word(n):
    letters = "абвгдежзийклмнопрстуфхцчшщъыьэюя"
    suffix = ""
    while n:
        n, rem = divmod(n, len(letters))
        suffix = letters[rem] + suffix
    return "слово" + suffix


class PinnedVoAdapter(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.dependency = vo.verify_dependency()
        except vo.AdapterError as exc:
            raise unittest.SkipTest(f"pinned morphology dependency unavailable: {exc}")

    def test_pin_metadata_and_classifier_policy(self):
        self.assertEqual(self.dependency["version"], "2.4.417150.4580142")
        self.assertEqual(self.dependency["data_license"], "CC BY-SA 3.0")
        self.assertEqual(self.dependency["code_version"], "2.0.6")
        self.assertEqual(self.dependency["code_license"], "MIT")
        self.assertEqual(len(self.dependency["data_manifest"]), 11)
        self.assertEqual(len(self.dependency["data_manifest_sha256"]), 64)
        adapter = vo.open_adapter(self.dependency)
        self.assertEqual(adapter.dictionary_meta["source"], "opencorpora.org")
        self.assertEqual(adapter.dictionary_meta["source_revision"], "417150")
        self.assertEqual(adapter.dictionary_meta["corpus_revision"], "4580142")
        expected = {
            "отправить": 1, "отправил": 1, "быть": 0, "дал": 0,
            "письмо": 2, "файл": 2, "доброе": 3, "новое": 3,
            "сегодня": 3, "в": 3, "к": 3, "у": 3, "время": 0,
            "казино": 0, "москва": 0, "анна": 0, "счет": 0,
        }
        for word, code in expected.items():
            self.assertEqual(adapter.classifier.classify(word), code, word)
            self.assertEqual(adapter.classifier.classify(word), code, word)

    def test_policy_lists_match_production_formula_reference(self):
        tree = ast.parse((REPO / "scripts/build_ngrams.py").read_text(encoding="utf-8"))
        wanted = {
            "RU_VO_STOP_VERBS": vo.RU_VO_STOP_VERBS,
            "RU_VO_STOP_OBJS": vo.RU_VO_STOP_OBJS,
            "BANNED_RU_PREV": vo.BANNED_RU_PREV,
            "BANNED_RU_NEXT": vo.BANNED_RU_NEXT,
        }
        found = {}
        for node in tree.body:
            if (isinstance(node, ast.Assign) and len(node.targets) == 1 and
                    isinstance(node.targets[0], ast.Name) and node.targets[0].id in wanted):
                found[node.targets[0].id] = frozenset(ast.literal_eval(node.value))
        self.assertEqual(set(found), set(wanted))
        for name, expected in wanted.items():
            self.assertEqual(found[name], expected, name)

    def test_extraction_boundaries_counts_and_weight_units(self):
        adapter = vo.open_adapter(self.dependency)
        documents = []
        documents += [[["отправить", "письмо", "сегодня"]]] * 10
        documents += [[["отправить", "новое", "письмо", "сегодня"]]] * 10
        documents += [[["отправить"], ["письмо", "сегодня"]]] * 5
        documents += [[["отправить", "hello", "письмо", "сегодня"]]] * 5
        documents += [[["отправить", "сегодня"], ["письмо", "сегодня"]]] * 5
        documents += [[["быть", "письмо", "сегодня"]]] * 5
        documents += [[["отправить", "время", "сегодня"]]] * 5
        documents += [[["отправить", "казино", "сегодня"]]] * 5
        documents += [[["отправить", "москва", "сегодня"]]] * 5
        documents += [[["дал", "письмо", "сегодня"]]] * 5
        rows = [{"token_runs": token_runs} for token_runs in documents]
        vocab = {"отправить", "письмо", "сегодня", "новое", "hello", "быть",
                 "время", "казино", "москва", "дал"}
        con = sqlite3.connect(":memory:")
        try:
            stats = adapter.collect_compatible(con, rows, vocab)
            self.assertEqual(stats["ru"]["pair_types"], 1)
            self.assertEqual(stats["ru"]["observations"], 20)
            # 10 * 0.45 + 10 * 0.8 = 12.5 = 5250 / 420
            self.assertEqual(stats["ru"]["weighted_units"], 5250)
            self.assertAlmostEqual(stats["ru"]["weighted_count"], 12.5)
            self.assertEqual(stats["en"]["observations"], 0)
            dist = list(con.execute(
                "SELECT verb,obj,dist,n FROM vo_dist ORDER BY verb,obj,dist"))
            self.assertEqual(dist, [("отправить", "письмо", 0, 10),
                                    ("отправить", "письмо", 1, 10)])
            self.assertEqual(list(con.execute("SELECT verb,obj,units FROM vo")),
                             [("отправить", "письмо", 5250)])
            # One pair alone has PMI=0, so selection must reject it.
            self.assertEqual(vo.select_vo(con, "ru", g.BASE_LIMITS["ru"]), [])
            self.assertEqual(vo.select_vo(con, "en", g.BASE_LIMITS["en"]), [])
        finally:
            con.close()

    def test_selected_vocab_breaks_like_production_valid_tokens(self):
        adapter = vo.open_adapter(self.dependency)
        rows = [{"token_runs": [["отправить", "новое", "письмо", "сегодня"]]}] * 4
        con = sqlite3.connect(":memory:")
        try:
            stats = adapter.collect_compatible(
                con, rows, {"отправить", "письмо", "сегодня"})
            self.assertEqual(stats["ru"]["observations"], 0)
            stats = adapter.collect_compatible(
                con, rows, {"отправить", "новое", "письмо", "сегодня"})
            self.assertEqual(stats["ru"]["observations"], 4)
            self.assertEqual(stats["ru"]["weighted_units"], 4 * 336)
        finally:
            con.close()

    def test_vo_selection_formula_matches_production_pure_scoring(self):
        with tempfile.TemporaryDirectory(prefix="t9-vo-score-") as td:
            root = Path(td)
            fixture(root / "inp", positive_rows())
            con = g.new_db(root / "counts.sqlite")
            try:
                r, *_ = g.read_receipt(root / "inp", None)
                g.ingest_train(con, root / "inp", r["train_sha256"], r["train_bytes"],
                               r["counts"]["train"])
                g.build_vocab_and_compatible_counts(con)
                ru_vocab = {row[0] for row in con.execute(
                    "SELECT w FROM vocab WHERE lang='ru'")}
                adapter = vo.open_adapter(self.dependency)
                adapter.collect_compatible(
                    con, g.iter_verified_train_rows(
                        root / "inp", r["train_sha256"], r["train_bytes"]), ru_vocab)
                clean_vo = vo.select_vo(con, "ru", g.BASE_LIMITS["ru"])
                score = production_score_function()
                uni = dict(con.execute("SELECT w,n FROM uni WHERE lang='ru'"))
                bi = collections.defaultdict(dict)
                tri = collections.defaultdict(dict)
                vo_counts = collections.defaultdict(dict)
                for a, b, n in con.execute("SELECT w1,w2,n FROM bi WHERE lang='ru'"):
                    bi[a][b] = n
                for a, b, c, n in con.execute("SELECT w1,w2,w3,n FROM tri WHERE lang='ru'"):
                    tri[(a, b)][c] = n
                for a, b, units in con.execute("SELECT verb,obj,units FROM vo WHERE lang='ru'"):
                    vo_counts[a][b] = units / vo.VO_WEIGHT_DENOMINATOR
                _, _, prod_vo = score(
                    "ru", dict(uni=uni, bi=bi, tri=tri, vo=vo_counts),
                    g.BASE_LIMITS["ru"])
                self.assertEqual([v for v, _ in clean_vo], [v for v, _ in prod_vo])
                for (verb, clean_items), (pverb, prod_items) in zip(clean_vo, prod_vo):
                    self.assertEqual(verb, pverb)
                    self.assertEqual([o for o, _ in clean_items], [o for o, _ in prod_items])
                    for (_, cs), (_, ps) in zip(clean_items, prod_items):
                        self.assertAlmostEqual(cs, ps, places=12)
            finally:
                con.close()

    def test_packing_quantization_parity_with_production_including_vo(self):
        ns = production_pack_functions()
        objects = [(ru_word(i), 0.5 + i * 0.01) for i in range(249)]
        objects.append((ru_word(999), 1000.0))  # outlier exercises 99.5% cap
        ru_pack = (
            [("отправить", [("письмо", 12.0)])],
            [],
            [("отправить", objects)],
        )
        en_pack = (
            [("send", [("mail", 9.0)])],
            [],
            [],
        )
        raw_group = g.pack_binary(ru_pack, en_pack)
        prod_raw, prod_meta = ns["build_binary_payload"](ru_pack, en_pack)
        self.assertEqual(raw_group, prod_raw)
        parsed = g.decode_t9ng(raw_group)
        self.assertEqual(parsed["meta"]["vo_keys"], 1)
        self.assertEqual(parsed["meta"]["vo_entries"], 250)
        for key in ("vocab_size", "ru_words", "en_words", "use_u16",
                    "bi_keys", "bi_entries", "tri_keys", "tri_entries",
                    "vo_keys", "vo_entries", "raw_bytes"):
            self.assertEqual(parsed["meta"][key], prod_meta[key], key)
        strengths = [s for _, s in objects]
        ordered = sorted(strengths)
        max_strength = ordered[int(len(ordered) * 0.995)]
        row = next(iter(parsed["vo_rows"]))[1]
        for (word, strength), (decoded_word, q) in zip(objects, row):
            self.assertEqual(word, decoded_word)
            expected_q = max(1, min(255, int(round(
                max(0.0, min(1.0, strength / max(1e-6, max_strength))) * 255.0))))
            self.assertEqual(q, expected_q, word)

    def test_end_to_end_fixture_receipts_decoder_and_js_parser(self):
        with tempfile.TemporaryDirectory(prefix="t9-vo-e2e-") as td:
            root = Path(td)
            fixture(root / "inp", positive_rows())
            with mock.patch("sys.stdout"):
                code = g.main(["--input", str(root / "inp"), "--output", str(root / "out1"),
                               "--vo-adapter", "pinned-opencorpora"])
            self.assertEqual(code, 0)
            first = json.loads((root / "out1" / "ngram_receipt.json").read_text(encoding="utf-8"))
            second = g.run(root / "inp", root / "out2", vo_adapter="pinned-opencorpora")
            self.assertEqual(first["status"], "complete")
            self.assertEqual(first["artifacts"], second["artifacts"])
            self.assertEqual((root / "out1" / "ngram_receipt.json").read_bytes(),
                             (root / "out2" / "ngram_receipt.json").read_bytes())
            gate = first["vo_gate"]
            self.assertTrue(gate["enabled"])
            self.assertEqual(gate["status"], "enabled_pinned_opencorpora_train_only")
            self.assertEqual(gate["entries"], 4)
            self.assertEqual(gate["dependency"]["version"], "2.4.417150.4580142")
            self.assertEqual(gate["dependency"]["data_license"], "CC BY-SA 3.0")
            self.assertEqual(gate["dependency"]["loaded_dictionary_meta"]["source_revision"], "417150")
            self.assertEqual(gate["languages"]["ru"]["pair_types"], 4)
            self.assertEqual(gate["languages"]["ru"]["observations"], 84)
            self.assertEqual(gate["languages"]["ru"]["weighted_units"], 17640)
            self.assertAlmostEqual(gate["languages"]["ru"]["weighted_count"], 42.0)
            self.assertEqual(gate["languages"]["ru"]["selected_keys"], 4)
            self.assertEqual(gate["languages"]["ru"]["selected_entries"], 4)
            self.assertEqual(gate["languages"]["en"]["status"],
                             "blocked_no_approved_en_pos_dependency")
            self.assertEqual(gate["languages"]["en"]["selected_entries"], 0)
            self.assertEqual(first["counts"]["vo"]["ru"]["weighted_units"], 17640)
            self.assertEqual(first["t9ng"]["vo_keys"], 4)
            self.assertEqual(first["t9ng"]["vo_entries"], 4)
            path = root / "out1" / "ngrams.bin.gz"
            raw = gzip.decompress(path.read_bytes())
            parsed = g.decode_t9ng(raw)
            self.assertEqual(parsed["meta"]["vo_keys"], 4)
            self.assertEqual(parsed["meta"]["vo_entries"], 4)
            vo_map = {key[0]: entries for key, entries in parsed["vo_rows"]}
            self.assertIn("отправить", vo_map)
            self.assertEqual([w for w, _ in vo_map["отправить"]], ["письмо"])
            target_q = vo_map["отправить"][0][1]
            strengths = {
                "отправить": (15.0 ** 0.55) * max(0.5, math.log2(15.0 * 42.0 / (15.0 * 15.0)) - 0.8),
                "проверить": (9.0 ** 0.55) * max(0.5, math.log2(9.0 * 42.0 / (9.0 * 9.0)) - 0.8),
                "создать": (9.0 ** 0.55) * max(0.5, math.log2(9.0 * 42.0 / (9.0 * 9.0)) - 0.8),
                "открыть": (9.0 ** 0.55) * max(0.5, math.log2(9.0 * 42.0 / (9.0 * 9.0)) - 0.8),
            }
            max_strength = max(strengths.values())
            self.assertEqual(target_q, g.quantize_vo_u8(strengths["отправить"], max_strength))
            # Weight tamper in the final VO weight byte must be rejected.
            with self.assertRaises(g.GateError):
                g.decode_t9ng(raw[:-1] + b"\x00")
            if not shutil.which("node"):
                self.skipTest("Node unavailable")
            verb_js = json.dumps("отправить")
            js = (
                "const fs=require('fs'), z=require('zlib'), e=require('./engine.js');"
                "const p=e.parseCorpusNgramsBuffer(z.gunzipSync(fs.readFileSync(process.argv[1])));"
                "if(!p) process.exit(3);"
                "const out=[]; e.forEachCorpusVerbObject(p," + verb_js + "," + verb_js +
                ",true,new Set(['ru']),(w,s,lang,q)=>out.push([w,Number(s),lang,q]));"
                "console.log(JSON.stringify({words:p.words.length,bi:p.biEntryCount,"
                "tri:p.triEntryCount,vo:p.voEntryCount,version:p.version,objs:out}));"
            )
            run = subprocess.run(["node", "-e", js, str(path)], cwd=REPO,
                                 capture_output=True, text=True, encoding="utf-8", timeout=30)
            self.assertEqual(run.returncode, 0, run.stderr)
            payload = json.loads(run.stdout)
            self.assertEqual(payload["version"], 2)
            self.assertEqual(payload["words"], len(parsed["words"]))
            self.assertEqual(payload["bi"], parsed["meta"]["bi_entries"])
            self.assertEqual(payload["tri"], parsed["meta"]["tri_entries"])
            self.assertEqual(payload["vo"], parsed["meta"]["vo_entries"])
            self.assertEqual(payload["objs"], [["письмо", target_q / 255.0, "ru", target_q]])

    def test_disabled_default_bounded_negative_and_scope_rejections(self):
        with tempfile.TemporaryDirectory(prefix="t9-vo-neg-") as td:
            root = Path(td)
            fixture(root / "inp", positive_rows())
            disabled = g.run(root / "inp", root / "disabled")
            self.assertEqual(disabled["status"], "complete")
            self.assertFalse(disabled["vo_gate"]["enabled"])
            self.assertEqual(disabled["vo_gate"]["entries"], 0)
            self.assertEqual(disabled["t9ng"]["vo_entries"], 0)
            self.assertEqual(disabled["counts"]["vo"]["ru"]["observations"], 0)
            parsed = g.decode_t9ng(gzip.decompress(
                (root / "disabled" / "ngrams.bin.gz").read_bytes()))
            self.assertEqual(parsed["vo_rows"], [])

            fixture(root / "bounds", bounded_rows())
            bounded = g.run(root / "bounds", root / "bounded",
                            vo_adapter="pinned-opencorpora")
            self.assertEqual(bounded["status"], "complete")
            self.assertTrue(bounded["vo_gate"]["enabled"])
            self.assertEqual(bounded["vo_gate"]["entries"], 0)
            self.assertEqual(bounded["t9ng"]["vo_entries"], 0)
            self.assertEqual(bounded["vo_gate"]["languages"]["ru"]["observations"], 0)
            decoded = g.decode_t9ng(gzip.decompress(
                (root / "bounded" / "ngrams.bin.gz").read_bytes()))
            self.assertEqual(decoded["vo_rows"], [])

            before = (root / "inp" / "train.jsonl").read_bytes()
            with self.assertRaises(g.GateError):
                g.run(root / "inp", root / "bad-name", vo_adapter="legacy")
            with self.assertRaises(g.GateError):
                g.run(root / "inp", root / "pilot-scope", pilot=object(),
                      vo_adapter="pinned-opencorpora")
            self.assertFalse((root / "bad-name").exists())
            self.assertFalse((root / "pilot-scope").exists())
            self.assertEqual((root / "inp" / "train.jsonl").read_bytes(), before)

            with mock.patch.object(vo, "verify_dependency",
                                   side_effect=vo.AdapterError("pin mismatch")):
                with self.assertRaises(vo.AdapterError):
                    g.run(root / "inp", root / "bad-pin",
                          vo_adapter="pinned-opencorpora")
                self.assertFalse((root / "bad-pin").exists())
                with mock.patch("sys.stdout"):
                    code = g.main(["--input", str(root / "inp"),
                                   "--output", str(root / "bad-pin-cli"),
                                   "--vo-adapter", "pinned-opencorpora"])
                self.assertEqual(code, 1)
                self.assertFalse((root / "bad-pin-cli").exists())

    def test_pin_helpers_fail_closed(self):
        with tempfile.TemporaryDirectory(prefix="t9-vo-pin-") as td:
            root = Path(td)
            data = b"abc"
            manifest = (("a.bin", 3, hashlib.sha256(data).hexdigest()),)
            good = root / "good"
            good.mkdir()
            (good / "a.bin").write_bytes(data)
            vo._verify_data_dir(good, manifest)
            bad_size = root / "bad-size"
            bad_size.mkdir()
            (bad_size / "a.bin").write_bytes(b"ab")
            with self.assertRaises(vo.AdapterError):
                vo._verify_data_dir(bad_size, manifest)
            bad_hash = root / "bad-hash"
            bad_hash.mkdir()
            (bad_hash / "a.bin").write_bytes(b"abd")
            with self.assertRaises(vo.AdapterError):
                vo._verify_data_dir(bad_hash, manifest)
            extra = root / "extra"
            extra.mkdir()
            (extra / "a.bin").write_bytes(data)
            (extra / "extra.bin").write_bytes(b"x")
            with self.assertRaises(vo.AdapterError):
                vo._verify_data_dir(extra, manifest)
            missing = root / "missing"
            missing.mkdir()
            with self.assertRaises(vo.AdapterError):
                vo._verify_data_dir(missing, manifest)

        real_version = vo.importlib_metadata.version
        def wrong_code(name):
            return "1.0.0" if name == vo.PINNED_CODE_PACKAGE else real_version(name)
        with mock.patch.object(vo.importlib_metadata, "version", side_effect=wrong_code):
            with self.assertRaises(vo.AdapterError):
                vo.verify_dependency()
        def wrong_data(name):
            return "0.0.0" if name == vo.PINNED_DATA_PACKAGE else real_version(name)
        with mock.patch.object(vo.importlib_metadata, "version", side_effect=wrong_data):
            with self.assertRaises(vo.AdapterError):
                vo.verify_dependency()
        def missing_package(_name):
            raise vo.importlib_metadata.PackageNotFoundError("missing")
        with mock.patch.object(vo.importlib_metadata, "version", side_effect=missing_package):
            with self.assertRaises(vo.AdapterError):
                vo.verify_dependency()

    def test_pack_rejects_cross_language_vo_row(self):
        with self.assertRaises(g.GateError):
            g.pack_binary(([("отправить", [("письмо", 5.0)])], [],
                           [("отправить", [("mail", 5.0)])]),
                          ([("send", [("mail", 5.0)])], [], []))


if __name__ == "__main__":
    unittest.main()
