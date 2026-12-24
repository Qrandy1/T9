#!/usr/bin/env python3
"""Invented ZIP/XCES-only unit fixtures; no real OPUS artifacts or network."""
from __future__ import annotations

import gzip
import io
from pathlib import Path
import stat
import struct
import tempfile
import unittest
from unittest import mock
import warnings
import zipfile

import unpc_opus as unpc


def doc(lang, symbol, job="job-1", year=1990):
    return f"UNPC/raw/{lang}/{year}/{symbol}/{job}.xml.gz"


def ref(path):
    return path.removeprefix("UNPC/raw/")


def raw_xml(lang, items, doctype=""):
    sentences = "".join(f'<s id="{sid}">{text}</s>\n' for sid, text in items)
    return f'<?xml version="1.0" encoding="utf-8"?>\n{doctype}\n<doc lang="{lang}"><p id="p1">\n{sentences}</p></doc>\n'


def gzip_bytes(text):
    return gzip.compress(text.encode("utf-8"), mtime=0)


def archive(members):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_STORED) as z:
        for name, body in members:
            z.writestr(name, body)
    return out.getvalue()


def xces(groups, doctype=""):
    body = []
    for en, ru, links in groups:
        body.append(f'<linkGrp fromDoc="{en}" toDoc="{ru}" targType="s">\n')
        for i, xt in enumerate(links):
            body.append(f'<link id="L{i + 1}" xtargets="{xt}"/>\n')
        body.append("</linkGrp>\n")
    return gzip_bytes('<?xml version="1.0" encoding="UTF-8"?>\n' + doctype +
                      '\n<cesAlign version="1.0">\n' + "".join(body) + '</cesAlign>\n')


def fixture(symbol="A_RES_99999_SYNTH", job="job-1", year=1990):
    en = doc("en", symbol, job, year)
    ru = doc("ru", symbol, job, year)
    en_items = [("1.1", "Invented alpha sentence one"),
                ("1.2", "Invented alpha sentence two"),
                ("2", "Invented unaligned text"),
                ("3", "Invented second link text"),
                ("4", "Invented empty-counterpart text")]
    ru_items = [("1.1", "Выдуманная первая строка"),
                ("2", "Выдуманная ненужная строка"),
                ("3", "Выдуманный второй текст")]
    return (en, gzip_bytes(raw_xml("en", en_items))), (ru, gzip_bytes(raw_xml("ru", ru_items))), (
        ref(en), ru, ["1.1 1.2;1.1", "3;3", "4;"])


def as_zip64(small):
    # Synthetic single-disk ZIP64 trailer, same central contents and offsets.
    eocd_at = len(small) - 22
    sig, disk, cd_disk, n_disk, n, cbytes, coff, comment = struct.unpack_from("<4sHHHHIIH", small, eocd_at)
    assert sig == b"PK\x05\x06" and not comment
    zip64 = struct.pack("<4sQHHIIQQQQ", b"PK\x06\x06", 44, 45, 45,
                        0, 0, n_disk, n, cbytes, coff)
    locator = struct.pack("<4sIQI", b"PK\x06\x07", 0, eocd_at, 1)
    old = struct.pack("<4sHHHHIIH", b"PK\x05\x06", 0, 0, 0xFFFF, 0xFFFF,
                      0xFFFFFFFF, 0xFFFFFFFF, 0)
    return small[:eocd_at] + zip64 + locator + old


class ParserTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="t9-native-unpc-fixture-")
        self.root = Path(self.tmp.name)
        self.sequence = 0

    def tearDown(self):
        self.tmp.cleanup()

    def invoke(self, en, ru, xml, *, max_families=10, seed=202601,
               ready_archives=False, return_iterator=False):
        self.sequence += 1
        stats = {}
        en_bytes, ru_bytes = (en, ru) if ready_archives else (archive(en), archive(ru))
        result = unpc.iter_records(io.BytesIO(ru_bytes), io.BytesIO(en_bytes), io.BytesIO(xml),
                                   self.root / f"private-scratch-{self.sequence}.sqlite",
                                   max_families=max_families, selection_seed=seed, stats=stats)
        return (result if return_iterator else list(result)), stats

    def one(self):
        en, ru, group = fixture()
        return [en], [ru], [group]

    def test_selected_whole_families_deterministic_multilink(self):
        a = fixture("A_RES_99991_SYNTH")
        av = fixture("a_res_99991_synth", "job-2", 2014)
        b = fixture("A_RES_99992_SYNTH")
        # Two versions/jobs/years (even case variant) remain one family.
        rows, stats = self.invoke([a[0], av[0], b[0]], [a[1], av[1], b[1]],
                                  xces([a[2], av[2], b[2]]))
        self.assertEqual(stats["families_available"], 2)
        self.assertEqual(stats["families_selected"], 2)
        self.assertEqual(stats["selected_groups"], 3)
        self.assertEqual(stats["selected_documents"], {"ru": 3, "en": 3})
        self.assertEqual(stats["emitted_records"], {"ru": 6, "en": 9})
        self.assertEqual(stats["xces_links"], 9)
        self.assertEqual(stats["xces_empty_links"], 3)
        self.assertEqual(stats["selected_all_references"], 18)  # 5 aligned +1 unaligned / pair
        self.assertEqual(len(rows), 15)
        self.assertTrue(all(r["sentence_id"] not in {"2", "4"} for r in rows))
        first = [r for r in rows if r["publisher_symbol"] == "A_RES_99991_SYNTH"]
        self.assertEqual(len(first), 10)
        self.assertEqual(len({r["family_id"] for r in first}), 1)
        self.assertEqual(first[0]["family_id"], unpc.family_id("A_RES_99991_SYNTH"))
        self.assertTrue(all(r["publisher_doc"].startswith("UNPC/raw/" + r["lang"] + "/")
                            for r in rows))
        # SHA selection does not depend on original central directory/XCES order.
        one, first_stats = self.invoke([b[0], av[0], a[0]], [b[1], av[1], a[1]],
                                      xces([b[2], av[2], a[2]]), max_families=1)
        two, second_stats = self.invoke([a[0], av[0], b[0]], [a[1], av[1], b[1]],
                                       xces([a[2], av[2], b[2]]), max_families=1)
        self.assertEqual(one, two)
        self.assertEqual(first_stats, second_stats)
        self.assertIn(len(one), (5, 10))
        self.assertEqual(len({r["family_id"] for r in one}), 1)

    def test_unselected_members_not_read_and_no_partial_yield(self):
        symbols = ["A_RES_99991_SYNTH", "A_RES_99992_SYNTH"]
        symbols.sort(key=lambda s: unpc.sha(unpc.canonical_bytes(["unpc-v1-family-rank", 7, s])))
        selected, other = [fixture(s) for s in symbols]
        # Unknown raw XML in *unselected* member. Its central metadata is
        # checked, but do not read raw contents outside chosen families.
        bad_other_en = (other[0][0], gzip_bytes("<wrong/>"))
        rows, stats = self.invoke([selected[0], bad_other_en], [selected[1], other[1]],
                                  xces([other[2], selected[2]]), max_families=1, seed=7)
        self.assertEqual(len(rows), 5)
        self.assertEqual({r["publisher_symbol"] for r in rows}, {symbols[0]})
        self.assertEqual(stats["families_selected"], 1)
        # If both selected, error must occur before yielding even one valid row.
        iterator, unfinished_stats = self.invoke(
            [selected[0], bad_other_en], [selected[1], other[1]],
            xces([other[2], selected[2]]), max_families=2, seed=7, return_iterator=True)
        with self.assertRaises(unpc.UnpcFormatError):
            next(iterator)
        self.assertEqual(unfinished_stats, {})

    def test_unknown_layout_path_year_lang_symbol_or_missing_member(self):
        en, ru, groups = self.one()
        known = groups[0][0]
        for bad in ("en/1990/../job-1.xml.gz", "/en/1990/A_RES_99999_SYNTH/job-1.xml.gz",
                    "en/2015/A_RES_99999_SYNTH/job-1.xml.gz", "en/1990/OTHER/job-1.xml.gz",
                    "en/1990/A_RES_99999_SYNTH/job-1.xml", "ru/1990/A_RES_99999_SYNTH/job-1.xml.gz"):
            with self.subTest(bad=bad), self.assertRaises(unpc.UnpcFormatError):
                self.invoke(en, ru, xces([(bad, groups[0][1], groups[0][2])]))
        # Both well-formed docs exist, but publisher symbols differ.
        other = fixture("A_RES_99998_SYNTH")
        with self.assertRaises(unpc.UnpcFormatError):
            self.invoke(en, [other[1]], xces([(known, ref(other[1][0]), ["1.1;1.1"])]))
        with self.assertRaises(unpc.UnpcFormatError):
            self.invoke(en + [("../evil.xml.gz", b"fake")], ru, xces(groups))

    def test_duplicate_group_ref_raw_id_and_missing_or_empty_aligned_sentence(self):
        en, ru, groups = self.one()
        group = groups[0]
        examples = [
            [group, group],
            [(group[0], group[1], ["1.1;1.1", "1.1;3"])],
            [(group[0], group[1], ["1.1 1.1;1.1"])],
            [(group[0], group[1], ["missing;1.1"])],
            [(group[0], group[1], ["1.1;1.1;3"])],
            [(group[0], group[1], [";"])],
        ]
        for i, g in enumerate(examples):
            with self.subTest(example=i), self.assertRaises(unpc.UnpcFormatError):
                self.invoke(en, ru, xces(g))
        for bad_items in [
            [("1.1", "first"), ("1.2", "second"), ("3", "third"), ("4", "unused"),
             ("3", "duplicate")],
            [("1.1", "first"), ("1.2", "second"), ("3", "third")],  # missing unaligned ref 4
            [("1.1", ""), ("1.2", "second"), ("3", "third"), ("4", "unused")],
        ]:
            with self.assertRaises(unpc.UnpcFormatError):
                self.invoke([(en[0][0], gzip_bytes(raw_xml("en", bad_items)))], ru, xces(groups))

    def test_dtd_no_resolution_entity_nested_markup_and_bounds(self):
        en, ru, groups = self.one()
        # Known-root external declaration, nonexistent resource: never fetch.
        replacement = raw_xml("en", [("1.1", "first"), ("1.2", "second"),
                                     ("3", "third"), ("4", "unused")],
                              '<!DOCTYPE doc SYSTEM "never-resolve.invalid">')
        n, _ = self.invoke([(en[0][0], gzip_bytes(replacement))], ru, xces(
            groups, '<!DOCTYPE cesAlign PUBLIC "-//CES//DTD XML cesAlign//EN" "never-resolve.invalid">'))
        self.assertEqual(len(n), 5)
        malformed = [
            '<!DOCTYPE doc [<!ENTITY x SYSTEM "never-resolve.invalid">]><doc><s id="1.1">&x;</s></doc>',
            '<doc><s id="1.1"><w>tokenized not raw</w></s></doc>',
            '<doc><s id="1.1">&bogus;</s></doc>',
            '<doc><p><p><s id="1.1">bad</s></p></p></doc>',
            '<document lang="ru"><s id="1.1">wrong language</s></document>',
            '<!DOCTYPE document SYSTEM "never-resolve.invalid"><doc><s id="1.1">bad</s></doc>',
            '<doc><s id="1.1">one</s>',  # truncated XML
        ]
        for i, raw in enumerate(malformed):
            with self.subTest(example=i), self.assertRaises(unpc.UnpcFormatError):
                self.invoke([(en[0][0], gzip_bytes(raw))], ru, xces(groups))
        with mock.patch.object(unpc, "MAX_XML_LINE_BYTES", 80):
            with self.assertRaisesRegex(unpc.UnpcFormatError, "line byte"):
                self.invoke(en, ru, xces(groups))
        with mock.patch.object(unpc, "MAX_XCES_DECODED", 100):
            with self.assertRaisesRegex(unpc.UnpcFormatError, "byte budget"):
                self.invoke(en, ru, xces(groups))

    def test_zip64_preflight_duplicate_symlink_and_member_bounds(self):
        en, ru, groups = self.one()
        a, b = archive(en), archive(ru)
        rows, _ = self.invoke(as_zip64(a), as_zip64(b), xces(groups), ready_archives=True)
        self.assertEqual(len(rows), 5)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            repeated = archive(en + en)
        with self.assertRaises(unpc.UnpcFormatError):
            self.invoke(repeated, b, xces(groups), ready_archives=True)
        info = zipfile.ZipInfo(en[0][0])
        info.create_system = 3
        info.external_attr = (stat.S_IFLNK | 0o777) << 16
        with self.assertRaises(unpc.UnpcFormatError):
            self.invoke([(info, en[0][1])], ru, xces(groups))
        # False EOCD count: use real central directory with two records,
        # claim one entry. Preflight frame walk rejects before ZipFile loads.
        other = fixture("A_RES_99988_SYNTH")
        fake = bytearray(archive(en + [other[0]]))
        pos = len(fake) - 22
        struct.pack_into("<HH", fake, pos + 8, 1, 1)
        with self.assertRaises(unpc.UnpcFormatError):
            self.invoke(bytes(fake), b, xces(groups), ready_archives=True)
        with mock.patch.object(unpc, "MAX_OUTER_MEMBER_BYTES", 10):
            with self.assertRaisesRegex(unpc.UnpcFormatError, "oversized"):
                self.invoke(en, ru, xces(groups))
        with self.assertRaises(unpc.UnpcFormatError):
            self.invoke([(en[0][0], b"invalid gzip")], ru, xces(groups))

    def test_unaligned_only_group_and_missing_selected_ref(self):
        en, ru, groups = self.one()
        other = fixture("A_RES_99998_SYNTH")
        g = (other[2][0], other[2][1], ["1.1;"])
        rows, stats = self.invoke(en + [other[0]], ru + [other[1]],
                                  xces(groups + [g]))
        self.assertEqual(len(rows), 5)
        self.assertEqual(stats["xces_groups"], 2)
        self.assertEqual(stats["families_available"], 1)
        self.assertEqual(stats["selected_groups"], 1)
        self.assertEqual(stats["xces_empty_links"], 2)


if __name__ == "__main__":
    unittest.main()
