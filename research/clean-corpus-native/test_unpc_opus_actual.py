"""Synthetic-only regressions for the independently observed actual layout."""
import gzip
import io
from pathlib import Path
import tempfile
import unittest
import zipfile

import unpc_opus_actual as u


def fixture(lang, symbols, *, missing=False):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("INFO", "synthetic metadata")
        archive.writestr(f"UNPC/raw/{lang}/1990/.xml", "")
        for i, symbol in enumerate(symbols):
            if missing and i == 0:
                continue
            identity = "" if symbol is None else f'<idno type="symbol">{symbol}</idno>'
            archive.writestr(
                f"UNPC/raw/{lang}/1990/_invented/{i}.xml",
                '<TEI.2><teiHeader><fileDesc><publicationStmt>' + identity +
                '<idno type="jobno">synthetic</idno></publicationStmt></fileDesc>'
                f'<profileDesc><langUsage><language ident="{lang}"/></langUsage></profileDesc>'
                '</teiHeader><text><body><p id="p1">'
                f'<s id="s1" lang="{lang}">Invented synthetic sentence.</s>'
                '</p></body></text></TEI.2>')
    stream.seek(0)
    return stream


def alignment(n, *, bad_type=False):
    return io.BytesIO(gzip.compress(
        ('<!DOCTYPE cesAlign PUBLIC "-//CES//DTD XML cesAlign//EN" "">'
         '<cesAlign version="1.0">' + "".join(
             f'<linkGrp fromDoc="en/1990/_invented/{i}.xml.gz" '
             f'toDoc="ru/1990/_invented/{i}.xml.gz" score="0.5">'
             f'<link type="{"2-1" if bad_type else "1-1"}" score="1" xtargets="s1;s1"/>'
             '</linkGrp>' for i in range(n)) + '</cesAlign>').encode()))


class ActualAdapterTests(unittest.TestCase):
    def run_fixture(self, ru, en, *, bad_type=False, missing=False):
        with tempfile.TemporaryDirectory() as tmp:
            stats = {}
            rows = list(u.iter_records(fixture("ru", ru), fixture("en", en, missing=missing),
                        alignment(len(ru), bad_type=bad_type), Path(tmp)/"scratch.sqlite",
                        max_families=1, selection_seed=42, stats=stats))
            return rows, stats

    def test_metadata_first_whole_family(self):
        x = "A/RES/999999/1"
        rows, stats = self.run_fixture([x, x+"/Rev.1/Corr.2"], [x, x+"/Rev.1/Corr.2"])
        self.assertEqual(len(rows), 4)
        self.assertEqual({r["publisher_base_symbol"] for r in rows}, {x})
        self.assertEqual({r["publisher_symbol"] for r in rows}, {x, x+"/Rev.1/Corr.2"})
        self.assertEqual({r["family_id"] for r in rows}, {u.family_id(x)})
        self.assertEqual(stats["metadata_documents"], {"ru": 2, "en": 2})
        self.assertTrue(all(r["publisher_doc"].endswith(".xml") for r in rows))

    def test_unrecoverable_pair_excluded(self):
        x = "A/RES/999999/1"
        rows, stats = self.run_fixture([None, x], [x, x])
        self.assertEqual(len(rows), 2)
        self.assertEqual(stats["metadata_rejected_pairs_by_reason"]["missing_symbol"], 1)

    def test_mismatch_and_missing_fatal(self):
        with self.assertRaises(u.UnpcFormatError):
            self.run_fixture(["A/RES/999999/1"], ["A/RES/999999/2"])
        with self.assertRaises(u.UnpcFormatError):
            self.run_fixture(["A/RES/999999/1"], ["A/RES/999999/1"], missing=True)

    def test_exact_type_and_paths(self):
        with self.assertRaises(u.UnpcFormatError):
            self.run_fixture(["A/RES/999999/1"], ["A/RES/999999/1"], bad_type=True)
        self.assertEqual(u.ref_document("en/1990/_invented/.xml.gz","en"),
                         "UNPC/raw/en/1990/_invented/.xml")
        for bad in ("en/1990/../x.xml.gz","en/1990/x.xml", "ru/1990/x.xml.gz"):
            with self.assertRaises(u.UnpcFormatError):
                u.ref_document(bad, "en")

    def test_symbols(self):
        self.assertEqual(u.base_symbol("A/S-27/1999/1/Rev.2/Corr.1*"),
                         "A/S-27/1999/1")
        for bad in ("A/42/1 - S/42/1", "A/42/1/Rev", "A/42/1/Rev.1/X"):
            with self.assertRaises(u.UnpcFormatError):
                u.base_symbol(bad)


if __name__ == "__main__":
    unittest.main()
