#!/usr/bin/env python3
"""Synthetic gates for clean dictionary -> T9RM handoff."""
import hashlib
from pathlib import Path
import struct
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import build_ru_morphology_from_clean_dictionary as m


class MorphologyHandoff(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.p=Path(self.temp.name)/"ru_dict.txt.gz";self.p.write_bytes(b"synthetic bytes")
        self.rec={"status":"diagnostic_only_not_release","mode":"synthetic-unpc-large-pilot",
                  "builder_sha256":m.FREQ_BUILDER_SHA,"lexical_inputs":m.LEXICAL_PINS,
                  "dictionary_scope_sha256":None,"g2_receipt_sha256":"a"*64,"train_sha256":"b"*64,
                  "outputs":{"ru":{"bytes":self.p.stat().st_size,"sha256":m.digest(self.p),"words":3}}}
        for field in ("frequencywords_used","legacy_dictionary_used","positive_legacy_overlays_used","validation_read",
                      "model_training_allowed","production_replacement_allowed","distribution_allowed"):
            self.rec[field]=False
    def test_exact_clean_dictionary(self):
        self.assertEqual(m.validate_dictionary(self.rec,self.p),self.rec["outputs"]["ru"])
    def test_reject_tamper(self):
        self.p.write_bytes(b"changed")
        with self.assertRaises(ValueError):m.validate_dictionary(self.rec,self.p)
    def test_reject_legacy_or_permission(self):
        for field in ("frequencywords_used","legacy_dictionary_used","validation_read","distribution_allowed"):
            self.rec[field]=True
            with self.assertRaises(ValueError):m.validate_dictionary(self.rec,self.p)
            self.rec[field]=False
    def test_reject_wrong_builder(self):
        self.rec["builder_sha256"]="f"*64
        with self.assertRaises(ValueError):m.validate_dictionary(self.rec,self.p)
    def test_real_scope_pin_required(self):
        self.rec["mode"]="mixed-approved-clean-corpus-v1"
        with self.assertRaises(ValueError):m.validate_dictionary(self.rec,self.p)
        self.rec["dictionary_scope_sha256"]="c"*64
        meta=m.validate_dictionary(self.rec,self.p)
        s=m.scope_expected(self.rec,"d"*64,meta)
        self.assertEqual(s["dictionary_scope_sha256"],"c"*64)
        self.assertFalse(s["model_training_allowed"])
        self.assertFalse(s["distribution_allowed"])
    def test_raw_structure(self):
        strings="a\x00b\x00c\x00d\x00e".encode()
        raw=struct.pack("<4sHHiiiiii",b"T9RM",1,1,1,1,1,1,len(strings),0)+strings+bytes(11)
        self.assertEqual(m.inspect_raw(raw),{"paradigms":1,"nouns":1,"adjectives":1,"verb_stems":1,"exact_verbs":1})
        with self.assertRaises(ValueError):m.inspect_raw(raw[:-1])
        with self.assertRaises(ValueError):m.inspect_raw(b"BAD!"+raw[4:])


class AdjectiveFlagDerivation(unittest.TestCase):
    def test_flags_from_chosen_parse_not_first_homonym(self):
        try:
            import pymorphy3
            import build_ru_morph as bm
        except ImportError as exc:
            self.skipTest(str(exc))
        morph=pymorphy3.MorphAnalyzer()
        cases={
            'мамин':8,'буйволов':8,'антонов':8,'абелев':8,'евстахиев':8,'ноев':8,
            'олений':10,'карий':2,'божий':12,'возничий':12,'третий':8,'господень':8,
            'пологий':4,'вездесущий':4,'соответствующий':4,'длинношеий':2,'орлий':2,
            'куцый':0,'некий':4,'свой':1,
        }
        for word,expected in cases.items():
            if word in ('вездесущий','соответствующий'):
                parse=next(p for p in morph.parse(word) if p.tag.POS=='ADJF' and p.normal_form==word)
            else:
                parse=bm.pick_best_parse_for_pos(morph.parse(word),{'ADJF','PRTF'},allow_proper=False)
            self.assertIsNotNone(parse,word)
            self.assertEqual(bm.derive_adj_flags(word,parse),expected,word)


if __name__=="__main__":unittest.main()
