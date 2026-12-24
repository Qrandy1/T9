"""Synthetic-only regressions for the independently observed actual layout."""
import gzip
import io
from pathlib import Path
import tempfile
import unittest
import zipfile

import unpc_opus_actual as u


def fixture(lang, symbols, *, missing=False, header_langs=None, invalid_header=None, raw_langs=None, extra_sentence_attr=False):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("INFO", "synthetic metadata")
        archive.writestr(f"UNPC/raw/{lang}/1990/.xml", "")
        for i, symbol in enumerate(symbols):
            if missing and i == 0:
                continue
            identity = "" if symbol is None else f'<idno type="symbol">{symbol}</idno>'
            header_lang = lang if header_langs is None else header_langs[i]
            raw_lang = lang if raw_langs is None else raw_langs[i]
            extra = ' extra="unsupported"' if extra_sentence_attr else ''
            if invalid_header == i:
                identity += "&invalid "  # Expat invalid-token code, before header end
            archive.writestr(
                f"UNPC/raw/{lang}/1990/_invented/{i}.xml",
                '<TEI.2><teiHeader><fileDesc><publicationStmt>' + identity +
                '<idno type="jobno">synthetic</idno></publicationStmt></fileDesc>'
                f'<profileDesc><langUsage><language ident="{header_lang}"/></langUsage></profileDesc>'
                '</teiHeader><text><body><p id="p1">'
                f'<s id="s1" lang="{raw_lang}"{extra}>Invented synthetic sentence.</s>'
                '</p></body></text></TEI.2>')
    stream.seek(0)
    return stream


def alignment(n, *, bad_type=False, group_score="0.5", link_score="1"):
    group_attr = "" if group_score is None else f' score="{group_score}"'
    link_attr = "" if link_score is None else f' score="{link_score}"'
    return io.BytesIO(gzip.compress(
        ('<!DOCTYPE cesAlign PUBLIC "-//CES//DTD XML cesAlign//EN" "">'
         '<cesAlign version="1.0">' + "".join(
             f'<linkGrp fromDoc="en/1990/_invented/{i}.xml.gz" '
             f'toDoc="ru/1990/_invented/{i}.xml.gz"{group_attr}>'
             f'<link type="{"2-1" if bad_type else "1-1"}"{link_attr} xtargets="s1;s1"/>'
             '</linkGrp>' for i in range(n)) + '</cesAlign>').encode()))


class ActualAdapterTests(unittest.TestCase):
    def run_fixture(self, ru, en, *, bad_type=False, missing=False, group_score="0.5", link_score="1",
                    ru_header_langs=None, ru_invalid_header=None, ru_raw_langs=None,
                    ru_extra_sentence_attr=False, max_families=1):
        with tempfile.TemporaryDirectory() as tmp:
            stats = {}
            rows = list(u.iter_records(fixture("ru", ru, header_langs=ru_header_langs,
                            invalid_header=ru_invalid_header, raw_langs=ru_raw_langs,
                            extra_sentence_attr=ru_extra_sentence_attr), fixture("en", en, missing=missing),
                        alignment(len(ru), bad_type=bad_type, group_score=group_score, link_score=link_score), Path(tmp)/"scratch.sqlite",
                        max_families=max_families, selection_seed=42, stats=stats))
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

    def test_observed_score_bounds_and_optional_group(self):
        x = "A/RES/999999/1"
        rows, _ = self.run_fixture([x], [x], group_score=None, link_score="1.00024")
        self.assertEqual(len(rows), 2)
        self.assertEqual({row["family_id"] for row in rows}, {u.family_id(x)})
        for invalid in (None, "1.00025", "1.00024000000000001", "-0.00001", "NaN", "Infinity"):
            with self.subTest(link_score=invalid), self.assertRaises(u.UnpcFormatError):
                self.run_fixture([x], [x], link_score=invalid)
        for invalid in ("1.00001", "NaN", "-0.1", ""):
            with self.subTest(group_score=invalid), self.assertRaises(u.UnpcFormatError):
                self.run_fixture([x], [x], group_score=invalid)

    def test_conflicting_or_invalid_tei_header_quarantines_entire_pair(self):
        x = "A/RES/999999/1"
        rows, stats = self.run_fixture([x, x, x], [x, x, x],
                                       ru_header_langs=["en", "ru", "ru"], ru_invalid_header=1)
        self.assertEqual(len(rows), 2)
        self.assertEqual({r["lang"] for r in rows}, {"ru", "en"})
        self.assertEqual({r["family_id"] for r in rows}, {u.family_id(x)})
        self.assertEqual(stats["metadata_rejected_pairs_total"], 2)
        self.assertEqual(stats["metadata_rejected_pairs_by_reason"]["header_language_mismatch"], 1)
        self.assertEqual(stats["metadata_rejected_pairs_by_reason"]["header_invalid_token"], 1)
        # The full body parser still uses the strict base validation.
        h = u.Header("ru")
        h.languages = {"en"}
        h.stack = ["teiHeader"]
        with self.assertRaisesRegex(u.UnpcFormatError, "language disagrees"):
            h.end("teiHeader")

    def test_other_header_structure_and_security_remain_fatal(self):
        for raw in (b"<!DOCTYPE TEI.2 [<!ENTITY x 'bad'>]><TEI.2><teiHeader/></TEI.2>",
                    b"<TEI.2><teiHeader><wrong></teiHeader></TEI.2>"):
            with self.subTest(raw=raw):
                stream = io.BytesIO()
                name = "UNPC/raw/ru/1990/_invented/0.xml"
                with zipfile.ZipFile(stream, "w") as archive:
                    archive.writestr(name, raw)
                with zipfile.ZipFile(stream, "r") as archive:
                    with self.assertRaises((u.UnpcFormatError, u.expat.ExpatError)):
                        u.read_raw_symbol(archive, name, "ru")

    def test_wrong_sentence_language_excludes_whole_family_without_backfill(self):
        x, y, z = sorted(("A/RES/999999/1", "A/RES/999999/2", "A/RES/999999/3"),
                         key=lambda base: u.sha(u.canonical_bytes(["unpc-v1-family-rank", 42, base])))
        rows, stats = self.run_fixture([x, x+"/Rev.1", y, z], [x, x+"/Rev.1", y, z],
                                       ru_raw_langs=["en", "ru", "ru", "ru"], max_families=2)
        self.assertEqual(len(rows), 2)
        self.assertEqual({r["publisher_base_symbol"] for r in rows}, {y})
        self.assertEqual({r["lang"] for r in rows}, {"en", "ru"})
        self.assertEqual(stats["families_available"], 3)
        self.assertEqual(stats["families_preselected"], 2)
        self.assertEqual(stats["families_selected"], 1)
        self.assertEqual(stats["body_language_rejected_families"], 1)
        self.assertEqual(stats["body_language_prescreen"]["ru"]["wrong_language_sentences"], 1)
        self.assertEqual(stats["body_language_prescreen"]["en"]["documents"], 3)
        with self.assertRaises(u.UnpcFormatError):
            self.run_fixture([y], [y], ru_extra_sentence_attr=True)
        with tempfile.TemporaryDirectory() as tmp:
            db = u.setup_db(Path(tmp)/"strict.sqlite")
            try:
                with self.assertRaises(u.UnpcFormatError):
                    u.RawDoc(db, "ru", 1).validate_sentence_attrs({"id":"s1","lang":"en"})
            finally:
                db.close()

    def test_symbols(self):
        self.assertEqual(u.base_symbol("A/S-27/1999/1/Rev.2/Corr.1*"),
                         "A/S-27/1999/1")
        for bad in ("A/42/1 - S/42/1", "A/42/1/Rev", "A/42/1/Rev.1/X"):
            with self.assertRaises(u.UnpcFormatError):
                u.base_symbol(bad)


if __name__ == "__main__":
    unittest.main()
