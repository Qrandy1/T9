#!/usr/bin/env python3
"""Synthetic G3 format/receipt invariants. No old data, network or trainer import."""

import copy
import gzip
import hashlib
import json
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import artifacts


def doc(identity, lang, sentences, *, source_id="synthetic", shard_id=None, split="train"):
    tokens = [word for run in sentences for word in run]
    # Fixture languages are deliberately mixed in some documents.
    rc = sum("а" <= word[0] <= "я" for word in tokens)
    ec = len(tokens) - rc
    return {"source_id": source_id, "shard_id": shard_id or lang, "doc_id": identity,
            "record_id": "record-" + identity, "family_id": "family-" + identity,
            "split": split, "lang": lang, "sentences": sentences, "tokens": tokens,
            "token_counts": {"ru": rc, "en": ec, "other": 0, "total": len(tokens)}}


def fixture():
    return [doc("r", "ru", [["мягкий", "лист", "падает"], ["лист", "лежит"]]),
            doc("e", "en", [["a", "little", "clock", "ticks"], ["tiny", "bell"], ["rings", "softly"]]),
            doc("m", "ru", [["лист", "x", "лежит", "clock", "ticks"]], shard_id="mixed")]


def checksum(data):
    return hashlib.sha256(data).hexdigest()


class ArtifactTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def build(self, docs=None, name="output", config=None):
        source = fixture() if docs is None else docs
        path = self.root / name
        result = artifacts.build_artifacts(source, path, {} if config is None else config)
        return path, result

    def test_exact_outputs_and_receipt_hashes(self):
        path, result = self.build()
        expected = {"ru_dict.txt.gz", "en_dict.txt.gz", "word_forms.json", "ngram_counts.json",
                    "ngrams.bin.gz", "vocab_order.txt"}
        self.assertEqual({p.name for p in path.iterdir()}, expected)
        self.assertEqual(set(result["artifacts"]), expected)
        for name, info in result["artifacts"].items():
            payload = (path / name).read_bytes()
            self.assertEqual(info["sha256"], checksum(payload))
            self.assertEqual(info["bytes"], len(payload))
            if name.endswith(".gz"):
                self.assertEqual(info["raw_sha256"], checksum(gzip.decompress(payload)))
                self.assertEqual(payload[4:8], b"\x00" * 4)  # mtime
                self.assertEqual(payload[3] & 8, 0)  # filename header absent
        self.assertEqual(result["counts"]["vocab_order_sha256"], checksum((path / "vocab_order.txt").read_bytes()))
        self.assertEqual(result["artifacts"]["ngram_counts.json"]["dependencies"],
                         ["train_docs", "ru_dict.txt.gz", "en_dict.txt.gz"])
        self.assertEqual(result["artifacts"]["vocab_order.txt"]["dependencies"],
                         ["train_docs", "ru_dict.txt.gz", "en_dict.txt.gz", "ngrams.bin.gz"])

    def test_same_input_reordered_is_byte_identical(self):
        first, a = self.build()
        second, b = self.build(list(reversed(fixture())), name="second")
        self.assertEqual(a, b)
        for p in first.iterdir():
            self.assertEqual(p.read_bytes(), (second / p.name).read_bytes())

    def test_exact_counts_wordforms_and_shards(self):
        path, result = self.build()
        counts = result["counts"]
        self.assertEqual(counts["lexical_tokens"], {"ru": 7, "en": 11, "total": 18})
        self.assertEqual(counts["ngram_valid_tokens"], {"ru": 7, "en": 10, "total": 17})
        self.assertEqual(counts["vocab_scan_tokens"], counts["lexical_tokens"])
        self.assertEqual(counts["train_documents"], 3)
        by_shard = {s["shard_id"]: s for s in result["shards"]}
        self.assertEqual(by_shard["mixed"]["lexical_tokens"], {"ru": 2, "en": 3, "total": 5})
        self.assertEqual(by_shard["mixed"]["ngram_valid_tokens"], {"ru": 2, "en": 2, "total": 4})
        self.assertEqual(by_shard["mixed"]["ngram_contributing_documents"], 1)
        self.assertEqual(by_shard["mixed"]["vocab_contributing_documents"], 1)
        self.assertEqual(by_shard["mixed"]["bigram_occurrences"], 1)
        self.assertEqual(by_shard["mixed"]["trigram_occurrences"], 0)
        actual = artifacts.read_dict_gz((path / "ru_dict.txt.gz").read_bytes(), "ru")
        self.assertEqual(actual, {"лист": 3, "лежит": 2, "мягкий": 1, "падает": 1})
        wordforms = json.loads((path / "word_forms.json").read_bytes())["observed_forms"]
        self.assertIn(["лист", 3, 2], wordforms["ru"])
        self.assertIn(["x", 1, 1], wordforms["en"])

    def test_zero_ngram_contributing_document_receipt(self):
        docs = fixture() + [doc("xx", "en", [["x", "q", "z"]], shard_id="singles")]
        _, result = self.build(docs)
        row = next(s for s in result["shards"] if s["shard_id"] == "singles")
        self.assertEqual(row["train_documents"], 1)
        self.assertEqual(row["ngram_valid_tokens"]["total"], 0)
        self.assertEqual(row["ngram_contributing_documents"], 0)
        self.assertEqual(row["vocab_contributing_documents"], 1)

    def test_no_cross_script_clause_or_unsupported_single_bridge(self):
        path, result = self.build()
        data = json.loads((path / "ngram_counts.json").read_bytes())
        ru = {tuple(row[:2]): row[-1] for row in data["counts"]["ru"]["bigrams"]}
        en = {tuple(row[:2]): row[-1] for row in data["counts"]["en"]["bigrams"]}
        self.assertEqual(ru, {("лист", "лежит"): 1, ("лист", "падает"): 1, ("мягкий", "лист"): 1})
        self.assertEqual(en[("clock", "ticks")], 2)
        self.assertNotIn(("bell", "rings"), en)  # separate lexical runs
        self.assertNotIn(("лежит", "clock"), ru)
        self.assertEqual(result["counts"]["ngram_exclusions"],
                         {"unsupported_single_token": 1, "cross_script_bigram_candidates": 1,
                          "cross_script_trigram_candidates": 1})
        raw = gzip.decompress((path / "ngrams.bin.gz").read_bytes())
        parsed = artifacts.parse_t9ng(raw)
        self.assertEqual(parsed["vo_entries"], 0)
        self.assertNotIn("x", parsed["words"])
        self.assertEqual(len(parsed["bigrams"]), 8)  # RU3 + EN5 unique
        self.assertEqual(len(parsed["trigrams"]), 3)
        for a, b, weight in parsed["bigrams"]:
            self.assertEqual(weight, artifacts._quantized((ru | en)[(a, b)]))

    def test_raw_counts_and_row_limit_stable_tie(self):
        r = doc("r", "ru", [["мягкий", "лист", "падает"]])
        e = doc("e", "en", [["turn", "bravo"], ["turn", "alpha"], ["turn", "delta"]])
        path, result = self.build([r, e], config={"ngram_max_next": 1})
        raw_counts = json.loads((path / "ngram_counts.json").read_bytes())
        self.assertEqual(raw_counts["counts"]["en"]["bigrams"],
                         [["turn", "alpha", 1], ["turn", "bravo", 1], ["turn", "delta", 1]])
        emitted = artifacts.parse_t9ng(gzip.decompress((path / "ngrams.bin.gz").read_bytes()))
        pairs = [(a, b) for a, b, _ in emitted["bigrams"]]
        self.assertIn(("turn", "alpha"), pairs)
        self.assertNotIn(("turn", "bravo"), pairs)
        self.assertNotIn("bravo", emitted["words"])
        self.assertEqual(result["counts"]["ngram_observed"]["bigrams"]["types"], 5)
        self.assertEqual(result["counts"]["ngram_emitted"]["bi_entries"], 3)

    def test_vocab_order_partition_caps_and_priority(self):
        r = doc("r", "ru", [["синий", "лист", "лежит"], ["архив"]])
        e = doc("e", "en", [["turn", "alpha"], ["turn", "bravo"], ["aardvark"]])
        path, result = self.build([r, e], config={"ngram_max_next": 1, "ru_vocab_cap": 2, "en_vocab_cap": 2})
        words = (path / "vocab_order.txt").read_text().splitlines()
        self.assertEqual(words, [*artifacts.SPECIAL_TOKENS, "лежит", "лист", "turn", "alpha"])
        self.assertEqual(result["counts"]["vocab_ru_count"], 2)
        self.assertEqual(result["counts"]["vocab_en_count"], 2)
        self.assertEqual(result["counts"]["vocab_size"], 9)
        self.assertNotIn("архив", words)  # not priority, all c=1
        self.assertNotIn("aardvark", words)

    def test_changed_input_changes_actual_counts_and_hashes(self):
        _, a = self.build()
        docs = fixture()
        docs[0] = doc("r", "ru", [["мягкий", "песок", "падает"], ["лист", "лежит"]])
        _, b = self.build(docs, name="changed")
        for filename in ("ru_dict.txt.gz", "word_forms.json", "ngrams.bin.gz", "ngram_counts.json", "vocab_order.txt"):
            self.assertNotEqual(a["artifacts"][filename]["sha256"], b["artifacts"][filename]["sha256"])
        self.assertEqual(a["artifacts"]["en_dict.txt.gz"], b["artifacts"]["en_dict.txt.gz"])
        self.assertNotEqual(a["counts"]["vocab_order_sha256"], b["counts"]["vocab_order_sha256"])

    def test_validation_split_rejected_before_output(self):
        docs = fixture()
        docs.append(doc("val", "en", [["never", "learn", "this"]], split="internal_val"))
        with self.assertRaisesRegex(artifacts.ArtifactError, "train-only"):
            self.build(docs)
        self.assertFalse((self.root / "output").exists())

    def test_duplicate_identity_rejected_before_output(self):
        docs = fixture()
        docs.append(copy.deepcopy(docs[0]))
        with self.assertRaisesRegex(artifacts.ArtifactError, "duplicate"):
            self.build(docs)
        self.assertFalse((self.root / "output").exists())

    def test_same_local_record_id_across_distinct_shards(self):
        # G1 preserves publisher-local identifiers: (shard, record_id) is the
        # unique record identity, while the same local ID in another shard is
        # legal and must not drop an unrelated source/document.
        r = doc("local-one", "ru", [["мягкий", "лист", "падает"]], source_id="source-r")
        e = doc("local-one", "en", [["tiny", "clock", "ticks"]], source_id="source-e")
        self.assertEqual(r["record_id"], e["record_id"])
        _, result = self.build([r, e])
        self.assertEqual(result["counts"]["train_documents"], 2)
        seen = {(s["source_id"], s["shard_id"]): s for s in result["shards"]}
        self.assertEqual(set(seen), {("source-r", "ru"), ("source-e", "en")})
        self.assertEqual(seen[("source-r", "ru")]["lexical_tokens"], {"ru": 3, "en": 0, "total": 3})
        self.assertEqual(seen[("source-e", "en")]["lexical_tokens"], {"ru": 0, "en": 3, "total": 3})
        # In contrast, the globally named shard cannot belong to two sources.
        e["shard_id"] = r["shard_id"]
        with self.assertRaisesRegex(artifacts.ArtifactError, "multiple sources"):
            self.build([r, e], name="ambiguous-shard")
        self.assertFalse((self.root / "ambiguous-shard").exists())

    def test_malformed_train_contract(self):
        for field, update in (("split", None), ("token_counts", {}), ("sentences", [["lost"]]),
                              ("record_id", ""), ("lang", "xx")):
            docs = fixture()
            docs[0][field] = update
            with self.subTest(field=field), self.assertRaises(artifacts.ArtifactError):
                self.build(docs)
        for bad in ("ёлка", "UPPER", "codeЖ", "<bos>", "\u0301"):
            docs = fixture()
            docs[0] = doc("r", "ru", [[bad, "лист", "лежит"]])
            with self.subTest(bad=bad), self.assertRaises(artifacts.ArtifactError):
                self.build(docs)
        self.assertFalse((self.root / "output").exists())

    def test_bad_config_and_legacy_fallback_rejected(self):
        for bad in ({"legacy_data_dir": str(self.root)}, {"ru_vocab_cap": 38001},
                    {"ngram_max_next": 256}, {"ngram_max_next": True}, {"en_vocab_cap": 0}):
            with self.subTest(bad=bad), self.assertRaises(artifacts.ArtifactError):
                self.build(config=bad)
        self.assertFalse((self.root / "output").exists())
        # Even if the caller points us at a pre-existing generated output dir,
        # there is no read/resume behavior; fail without touching the old bytes.
        existing = self.root / "output"
        existing.mkdir()
        marker = existing / "legacy-marker"
        marker.write_bytes(b"not an authorized input")
        with self.assertRaises(FileExistsError):
            self.build()
        self.assertEqual(marker.read_bytes(), b"not an authorized input")
        self.assertEqual({str(p.name) for p in existing.iterdir()}, {"legacy-marker"})

    def test_ngram_size_guard_precedes_output_creation(self):
        with patch.object(artifacts, "MAX_NGRAM_GZIP_BYTES", 1):
            with self.assertRaisesRegex(artifacts.ArtifactError, "gzip budget"):
                self.build()
        self.assertFalse((self.root / "output").exists())

    def test_no_both_languages_or_representable_ngrams_fails(self):
        with self.assertRaisesRegex(artifacts.ArtifactError, "RU and EN"):
            self.build([fixture()[0]])
        docs = [doc("r", "ru", [["лист"], ["лежит"]]), doc("e", "en", [["clock"], ["ticks"]])]
        with self.assertRaisesRegex(artifacts.ArtifactError, "no representable N-gram"):
            self.build(docs)
        self.assertFalse((self.root / "output").exists())

    def test_parse_rejects_bad_dimensions_or_trailing_bytes(self):
        path, _ = self.build()
        raw = gzip.decompress((path / "ngrams.bin.gz").read_bytes())
        altered = bytearray(raw)
        struct.pack_into("<i", altered, 40, 1)  # unexpected VO keys
        for bad in (raw[:-1], raw + b"\x00", bytes(altered), b"garbage" + raw[7:]):
            with self.assertRaises(artifacts.ArtifactError):
                artifacts.parse_t9ng(bad)

    @unittest.skipUnless(shutil.which("node"), "Node not installed; Python strict parser verified separately")
    def test_unchanged_runtime_parser_wire_compatibility(self):
        path, result = self.build()
        # Explicitly read just the pinned runtime source (not its bundled data)
        # as an independent parser. The two helpers are standalone byte/ё
        # decoding, no runtime state or legacy resources are loaded here.
        source = Path(__file__).resolve().parents[2] / "src/engine/04e_binary_ngrams.js"
        probe = r'''
const fs = require('node:fs');
const z = require('node:zlib');
const vm = require('node:vm');
const decodeMorphUtf8Bytes = bytes => new TextDecoder('utf-8', {fatal:true}).decode(bytes);
const foldRuYo = word => word.replace(/ё/g, 'е');
const ctx = { decodeMorphUtf8Bytes, foldRuYo };
const parser = fs.readFileSync(process.argv[1], 'utf8');
vm.runInNewContext(parser, ctx, {timeout: 2000});
const parsed = ctx.parseCorpusNgramsBuffer(z.gunzipSync(fs.readFileSync(process.argv[2])));
if (!parsed) throw new Error('T9 runtime parser rejected synthetic artifact');
console.log(JSON.stringify({version: parsed.version, bi: parsed.biEntryCount,
  tri: parsed.triEntryCount, vo: parsed.voEntryCount, words: parsed.words}));
'''
        observed = json.loads(subprocess.check_output(["node", "-e", probe, str(source), str(path / "ngrams.bin.gz")],
                                                     text=True, timeout=10))
        own = artifacts.parse_t9ng(gzip.decompress((path / "ngrams.bin.gz").read_bytes()))
        self.assertEqual(observed, {"version": 2, "bi": result["counts"]["ngram_emitted"]["bi_entries"],
                                    "tri": result["counts"]["ngram_emitted"]["tri_entries"],
                                    "vo": 0, "words": own["words"]})


if __name__ == "__main__":
    unittest.main(verbosity=2)
