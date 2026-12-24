#!/usr/bin/env python3
"""Synthetic regressions; no corpora or historical dictionary files."""
import gzip
import hashlib
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import build_train_only_dictionaries as b


def sha(raw): return hashlib.sha256(raw).hexdigest()


class TestTrainingCounts(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        self.rows=[
            {"source_id":"fixture-a","revision":"a"*64,"doc_id":"a","family_id":"family-a",
             "declared_family_id":"a","lang":"ru","source_sha256":"a"*64,
             "tokens":["слово","слово","текст"],"token_runs":[["слово","слово","текст"]],"split":"train"},
            {"source_id":"fixture-b","revision":"b"*64,"doc_id":"b","family_id":"family-b",
             "declared_family_id":"b","lang":"en","source_sha256":"b"*64,
             "tokens":["text","word","text"],"token_runs":[["text","word","text"]],"split":"train"}]
    def make(self):
        train=b"".join(b.canonical(r) for r in self.rows)
        (self.root/"train.jsonl").write_bytes(train)
        # Deliberately invalid/unreadable content; must never be read for counts.
        (self.root/"validation.jsonl").write_bytes(b"not valid data")
        rec={"schema_version":1,"stage":"G2","mode":"synthetic-unpc-large-pilot",
             "policy":{"real_product_decontamination":False},"manifest_sha256":"f"*64,
             "scope_sha256":"e"*64,"train_sha256":sha(train),"train_bytes":len(train),
             "validation_sha256":"c"*64,
             "counts":{"train":{"records":2,"groups":2,"lexical_tokens":{"ru":3,"en":3,"total":6}}},
             "sources":[{"source_id":"fixture-a","revision":"a"*64,"artifact_sha256":["a"*64],
                         "train":{"records":1,"groups":1,"lexical_tokens":{"ru":3,"en":0,"total":3}}},
                        {"source_id":"fixture-b","revision":"b"*64,"artifact_sha256":["b"*64],
                         "train":{"records":1,"groups":1,"lexical_tokens":{"ru":0,"en":3,"total":3}}}]}
        (self.root/"process_receipt.json").write_bytes(b.canonical(rec))
        return rec,sha(b.canonical(rec))
    def test_reads_train_counts_not_validation(self):
        _,pin=self.make()
        _,c,t=b.read_train(self.root,pin)
        self.assertEqual(t,{"ru":3,"en":3})
        self.assertEqual(c["ru"]["слово"],2)
        self.assertEqual(c["en"]["text"],2)
    def test_rejects_hash_tamper(self):
        _,pin=self.make()
        (self.root/"train.jsonl").write_bytes(b" ")
        with self.assertRaises(ValueError): b.read_train(self.root,pin)
    def test_rejects_validation_row(self):
        self.rows[0]["split"]="validation"
        _,pin=self.make()
        with self.assertRaises(ValueError): b.read_train(self.root,pin)
    def test_rejects_source_mismatch(self):
        self.rows[0]["source_sha256"]="c"*64
        _,pin=self.make()
        with self.assertRaisesRegex(ValueError,"unadmitted artifact"): b.read_train(self.root,pin)
    def test_rejects_run_mismatch(self):
        self.rows[0]["token_runs"]=[["текст"]]
        _,pin=self.make()
        with self.assertRaisesRegex(ValueError,"token run"): b.read_train(self.root,pin)
    def test_frequency_units(self):
        self.assertEqual(b.weight(100,5_000_000),2000)
        self.assertEqual(b.weight(1000,50_000_000),2000)
        self.assertEqual(b.weight(1,10),100)
        self.assertEqual(b.weight(0,5_000_000),1)
    def test_licensed_membership_caps_and_yo(self):
        rows,s=b.select_words(["ёж","еж","кот","очки","неологизм"],{"еж":2,"кот":10,"ошибка":10000},5_000_000,4,b.ru_valid,{"неологизм"},folded_ru=True)
        self.assertEqual(dict(rows),{"кот":200,"еж":40,"очки":1,"ёж":1})
        self.assertEqual(s["observed_selected"],2)
        self.assertNotIn("ошибка",dict(rows))
    def test_reproducible_gzip(self):
        rows=[("example",100),("sample",1)]
        x=b.write_dict(self.root/"x.gz",rows)
        y=b.write_dict(self.root/"y.gz",rows)
        self.assertEqual(x,y)
        self.assertEqual(gzip.decompress((self.root/"x.gz").read_bytes()),b"example 100\nsample 1\n")
    def test_scope_does_not_authorize_production(self):
        rec,pin=self.make()
        config={"example":1}
        scope={"schema_version":1,"scope":"private-train-only-dictionary-diagnostic","g2_receipt_sha256":pin,
               "train_sha256":rec["train_sha256"],"manifest_sha256":rec["manifest_sha256"],
               "g2_scope_sha256":rec["scope_sha256"],"lexical_inputs":b.PINS,"frequency_policy":config,
               "dictionary_training_diagnostic_allowed":True,"production_replacement_allowed":False,
               "distribution_allowed":False,"model_training_allowed":False}
        b.verify_scope(rec,pin,scope,config)
        scope["distribution_allowed"]=True
        with self.assertRaises(ValueError): b.verify_scope(rec,pin,scope,config)
if __name__=="__main__": unittest.main()
