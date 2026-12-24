#!/usr/bin/env python3
"""Independent synthetic G2 regressions. Never reads the repo's data/benchmarks."""
import copy
import unittest

import preprocess as g2


def row(i, text, lang="en", family=None, shard="s1", source="fixture"):
    return {"source_id": source, "shard_id": shard, "doc_id": f"doc-{i}",
            "record_id": f"doc-{i}", "family_id": family or f"family-{i}",
            "lang": lang, "ordinal": i, "text": text}


def config(seed=42, val_percent=30, **overrides):
    cfg = {"seed": seed, "validation_percent": val_percent,
           "quotas": {split: {lang: {"min": 0, "max": 10_000}
                              for lang in ("ru", "en")}
                      for split in g2.SPLITS}}
    cfg.update(overrides)
    return cfg


def base_records():
    return [
        row(1, "alpha beta gamma delta epsilon"),
        row(2, "bright moon shines over waters"),
        row(3, "forest branches bend under snowfall"),
        row(4, "quiet fox crosses rocky valley"),
        row(5, "море шумит сегодня очень громко", "ru"),
        row(6, "кот гуляет около старого дома", "ru"),
        row(7, "птицы летят высоко над лесом", "ru"),
        row(8, "голубая чашка стоит возле книги", "ru"),
    ]


def all_docs(result):
    return result["train"] + result["internal_val"]


def decisions(result):
    return {(d["shard_id"], d["record_id"]): d for d in result["decisions"]}


class NormalizeTests(unittest.TestCase):
    def test_nfc_combining_yo_lower_and_mixed(self):
        tokens, runs, reason, drops = g2._normalize("Е\u0308Ж видит hello, world!", "ru")
        self.assertEqual(tokens, ["еж", "видит", "hello", "world"])
        self.assertEqual(runs, [["еж", "видит", "hello"], ["world"]])
        self.assertIsNone(reason)
        self.assertEqual(drops, {})
        self.assertEqual(g2.token_counts(tokens), {"ru": 2, "en": 2, "other": 0, "total": 4})

    def test_nonbreaking_hyphens_and_curly_apostrophes(self):
        tokens, runs, reason, _ = g2._normalize("Don't read me‑now or stop.", "en")
        self.assertEqual(tokens, ["don't", "read", "me-now", "or", "stop"])
        self.assertEqual(runs, [tokens])
        self.assertIsNone(reason)

    def test_punctuation_and_numeric_never_cross_ngram(self):
        tokens, runs, reason, drops = g2._normalize(
            "alpha beta gamma, delta epsilon 42 zeta eta; "
            "red blue green — yellow purple violet.", "en")
        self.assertEqual(tokens, "alpha beta gamma delta epsilon zeta eta red blue green yellow purple violet".split())
        self.assertEqual(runs, [s.split() for s in (
            "alpha beta gamma", "delta epsilon", "zeta eta", "red blue green", "yellow purple violet")])
        self.assertIsNone(reason)
        self.assertEqual(drops["nonlexical_numeric_or_symbol"]["spans"], 1)

    def test_mixed_script_word_not_salvaged(self):
        tokens, runs, reason, drops = g2._normalize("alpha pривет beta gamma", "en")
        self.assertEqual(tokens, ["alpha", "beta", "gamma"])
        self.assertEqual(runs, [["alpha"], ["beta", "gamma"]])
        self.assertIsNone(reason)
        self.assertEqual(drops["unsupported_word_form"]["spans"], 1)

    def test_language_hint_mismatch_and_short_sentence(self):
        tokens, _, reason, drops = g2._normalize("alpha beta gamma. один два.", "ru")
        self.assertEqual(tokens, [])
        self.assertEqual(reason, "document_declared_language_mismatch")
        self.assertEqual(drops["sentence_declared_language_mismatch"]["lexical_tokens"]["en"], 3)
        self.assertEqual(drops["sentence_too_short"]["lexical_tokens"]["ru"], 2)

    def test_partial_sentence_exclusions_are_counted(self):
        tokens, _, reason, drops = g2._normalize("one two. Рыба плывет далеко. alpha beta gamma.", "en")
        self.assertIsNone(reason)
        self.assertEqual(tokens, ["alpha", "beta", "gamma"])
        self.assertEqual(drops["sentence_too_short"]["lexical_tokens"]["en"], 2)
        self.assertEqual(drops["sentence_declared_language_mismatch"]["lexical_tokens"]["ru"], 3)

    def test_word_length_and_invalid_numeric_form(self):
        tokens, runs, reason, drops = g2._normalize(
            "alpha " + "x" * 29 + " beta v2 gamma.", "en")
        self.assertIsNone(reason)
        self.assertEqual(tokens, ["alpha", "beta", "gamma"])
        self.assertEqual(runs, [["alpha"], ["beta"], ["gamma"]])
        self.assertEqual(drops["word_too_long"]["lexical_tokens"]["en"], 1)
        self.assertEqual(drops["unsupported_word_form"]["spans"], 1)

    def test_suspicious_placeholder_control_and_script_reject(self):
        for text, expected in [
            ("synthetic test marker fixture@example.invalid alpha", "suspicious_identifier_or_markup"),
            ("alpha <b> beta gamma", "suspicious_identifier_or_markup"),
            ("alpha\u200b beta gamma", "unsupported_control"),
            ("alpha café beta gamma", "unsupported_script"),
            ("alpha e\u0301 beta gamma", "unsupported_script"),
        ]:
            with self.subTest(text=text):
                self.assertEqual(g2._normalize(text, "en")[2], expected)


class SplitAndDedupTests(unittest.TestCase):
    def test_two_splits_disjoint(self):
        result = g2.preprocess(base_records(), config())
        self.assertTrue(result["quota_ok"])
        self.assertTrue(g2.verify_split_isolation(result["train"], result["internal_val"]))
        self.assertEqual(len(all_docs(result)), 8)

    def test_exact_duplicates_across_shards_and_nfc(self):
        records = base_records() + [
            row(9, "МОРЕ шумит сегодня очень громко!", "ru", shard="s2", source="fixture-two"),
            row(10, "Е\u0308Ж любит тихую реку", "ru"),
            row(11, "еж любит тихую реку", "ru", shard="s2", source="fixture-two"),
        ]
        result = g2.preprocess(records, config())
        self.assertEqual(result["exclusion_counts"]["duplicate_exact"]["records"], 2)
        d = decisions(result)
        self.assertEqual(d[("s1", "doc-5")]["component_id"], d[("s2", "doc-9")]["component_id"])
        self.assertEqual(d[("s1", "doc-10")]["component_id"], d[("s2", "doc-11")]["component_id"])

    def test_duplicate_family_bridge_transitive(self):
        records = base_records() + [
            row(9, "alpha beta gamma delta epsilon", family="translated-work"),
            row(10, "ручей журчит рядом с дорогой", "ru", family="translated-work"),
        ]
        result = g2.preprocess(records, config())
        d = decisions(result)
        self.assertEqual(d[("s1","doc-9")]["reason"], "duplicate_exact")
        a, b = d[("s1","doc-1")], d[("s1","doc-10")]
        self.assertEqual(a["component_id"], b["component_id"])
        self.assertEqual(a["split"], b["split"])

    def test_near_duplicate_chain_conservative(self):
        a = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu"
        b = a.replace("alpha", "omega")
        c = b.replace("lambda mu", "lambda sigma")
        records = [
            row(1, a), row(2, b), row(3, c),
            row(4, "forest branches bend under snowfall"),
            row(5, "quiet fox crosses rocky valley"),
        ]
        self.assertTrue(g2._near(g2._trigrams(a.split()), g2._trigrams(b.split())))
        self.assertTrue(g2._near(g2._trigrams(b.split()), g2._trigrams(c.split())))
        self.assertFalse(g2._near(g2._trigrams(a.split()), g2._trigrams(c.split())))
        result = g2.preprocess(records, config())
        d = decisions(result)
        self.assertEqual(result["group_counts"]["near_edges"], 2)
        self.assertEqual(result["exclusion_counts"]["duplicate_near"]["records"], 2)
        ids = {d[("s1", "doc-" + str(i))]["component_id"] for i in [1, 2, 3]}
        self.assertEqual(len(ids), 1)
        self.assertEqual(d[("s1", "doc-1")]["status"], "accepted")

    def test_integer_jaccard_inclusive_exact_threshold(self):
        a = {("a", "b", str(i)) for i in range(5)}
        b = {("a", "b", str(i)) for i in range(4)}
        self.assertTrue(g2._near(a, b))  # 4/5 exactly
        self.assertFalse(g2._near(a, b - {("a", "b", "3")}))
        self.assertFalse(g2._near(set(), set()))

    def test_one_family_is_fail_closed(self):
        records = [row(1, "alpha beta gamma", family="one"),
                   row(2, "один два три", "ru", family="one")]
        result = g2.preprocess(records, config())
        self.assertFalse(result["quota_ok"])
        self.assertEqual(result["internal_val"], [])

    def test_reordering_input_does_not_change_results(self):
        records = base_records() + [row(9, "ALPHA beta gamma delta epsilon", shard="s2")]
        a = g2.preprocess(records, config())
        b = g2.preprocess(list(reversed(records)), config())
        self.assertEqual(g2.canonical_bytes(a), g2.canonical_bytes(b))

    def test_seed_reproducibility_and_affects_assignment(self):
        records = base_records()
        a = g2.preprocess(records, config(seed=42))
        b = g2.preprocess(records, config(seed=42))
        c = g2.preprocess(records, config(seed=1234))
        self.assertEqual(a["digests"], b["digests"])
        self.assertNotEqual(a["digests"]["policy_sha256"], c["digests"]["policy_sha256"])
        self.assertNotEqual(a["digests"]["train_sha256"], c["digests"]["train_sha256"])

    def test_split_verifier_negatives(self):
        result = g2.preprocess(base_records(), config())
        t = result["train"][0]
        v = result["internal_val"][0]
        for field in ("family_id", "component_id"):
            altered = dict(v, **{field: t[field]})
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, field):
                g2.verify_split_isolation([t], [altered])
        with self.assertRaisesRegex(ValueError, "record identity"):
            g2.verify_split_isolation([t], [dict(v, shard_id=t["shard_id"], record_id=t["record_id"])])
        with self.assertRaisesRegex(ValueError, "exact duplicate"):
            g2.verify_split_isolation([t], [dict(v, tokens=t["tokens"])])
        long = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu".split()
        with self.assertRaisesRegex(ValueError, "near duplicate"):
            g2.verify_split_isolation([dict(t, tokens=long)], [dict(v, tokens=long[:-1]+["sigma"])])

    def test_approx_boundary_nonmatch_may_separate(self):
        a = "alpha beta gamma delta".split()
        b = "alpha beta gamma epsilon".split()
        self.assertFalse(g2._near(g2._trigrams(a), g2._trigrams(b)))


class QuotaAndReceiptTests(unittest.TestCase):
    def test_script_quotas_count_actual_mixed_lexical(self):
        rec = base_records() + [row(9, "море blue небо green", "ru")]
        result = g2.preprocess(rec, config())
        d = next(doc for doc in all_docs(result) if doc["doc_id"] == "doc-9")
        self.assertEqual(d["token_counts"], {"ru": 2, "en": 2, "other": 0, "total": 4})
        sums = g2.token_counts([token for doc in all_docs(result) for token in doc["tokens"]])
        self.assertEqual(sums["total"], 44)
        self.assertEqual(sums["ru"], 22)
        self.assertEqual(sums["en"], 22)

    def test_whole_family_quota_never_partially_admits(self):
        records = base_records() + [
            row(9, "море blue небо green", "ru", family="work"),
            row(10, "alpha willow pine sunlight", "en", family="work"),
        ]
        cfg = config()
        for split in g2.SPLITS:
            cfg["quotas"][split]["ru"] = {"min": 0, "max": 1}
        result = g2.preprocess(records, cfg)
        d = decisions(result)
        self.assertEqual(d[("s1","doc-9")]["reason"], "quota_max_whole_component")
        self.assertEqual(d[("s1","doc-10")]["reason"], "quota_max_whole_component")
        self.assertEqual(d[("s1","doc-9")]["component_id"], d[("s1","doc-10")]["component_id"])
        self.assertTrue(all(doc["token_counts"]["ru"] == 0 for doc in all_docs(result)))

    def test_shortfall_without_repeat_or_regroup(self):
        cfg = config()
        cfg["quotas"]["train"]["ru"]["min"] = 100
        result = g2.preprocess(base_records(), cfg)
        self.assertFalse(result["quota_ok"])
        failure = next(f for f in result["quota_failures"] if f.get("language") == "ru")
        self.assertEqual(failure["reason"], "language_quota_shortfall")
        self.assertEqual(failure["minimum"], 100)
        self.assertEqual(len(all_docs(result)), len(base_records()))

    def test_synthetic_blocked_5gram(self):
        rec = base_records() + [row(9, "winter silver comet passes a quiet sky")]
        digest = g2.gram_sha256(["silver", "comet", "passes", "a", "quiet"])
        result = g2.preprocess(rec, config(blocked_5grams=[digest]))
        decision = decisions(result)[("s1","doc-9")]
        self.assertEqual(decision["reason"], "blocked_5gram_overlap")
        self.assertIsNotNone(decision["normalized_sha256"])
        self.assertEqual(result["exclusion_counts"]["blocked_5gram_overlap"]["lexical_tokens"]["en"], 7)
        self.assertFalse(result["policy"]["decontamination"]["closed_release_test_accessed"])
        self.assertFalse(result["policy"]["decontamination"]["real_product_dev_validation_integrated"])

    def test_per_shard_accounting_and_digests(self):
        rec = base_records() + [
            row(9, "alpha beta gamma delta epsilon", shard="s2"),
            row(10, "one two.", shard="s2"),
            row(11, "one two three! alpha beta gamma", shard="s2"),
        ]
        result = g2.preprocess(rec, config())
        shard = result["shard_counts"]["s2"]
        self.assertEqual(shard["records_seen"], 3)
        self.assertEqual(shard["unique_records_seen"], 3)
        self.assertEqual(shard["normalized"]["records"], 2)
        self.assertEqual(shard["normalized"]["lexical_tokens"]["en"], 11)
        self.assertEqual(shard["exclusions"]["duplicate_exact"]["records"], 1)
        self.assertEqual(shard["exclusions"]["document_too_short"]["records"], 1)
        self.assertEqual(shard["normalization_drops"]["sentence_too_short"]["lexical_tokens"]["en"], 2)
        for key in ("train", "internal_val", "decisions", "policy"):
            self.assertEqual(result["digests"][key + "_sha256"], g2.sha256(result[key]))
        self.assertNotIn('"text"', g2.canonical_bytes(result).decode("utf-8"))

    def test_source_aggregates_sum_shard_local_accounting(self):
        rec = base_records() + [
            row(9, "alpha beta gamma delta epsilon", shard="s2"),
            row(10, "one two.", shard="s3", source="fixture-other"),
        ]
        result = g2.preprocess(rec, config())
        source = result["source_counts"]["fixture"]
        self.assertEqual(source["records_seen"], 9)
        self.assertEqual(source["unique_records_seen"], 9)
        self.assertEqual(source["normalized"]["records"], 9)
        self.assertEqual(source["normalized"]["lexical_tokens"]["total"], 45)
        self.assertEqual(source["exclusions"]["duplicate_exact"]["records"], 1)
        self.assertEqual(source["train"]["records"] + source["internal_val"]["records"], 8)
        other = result["source_counts"]["fixture-other"]
        self.assertEqual(other["records_seen"], 1)
        self.assertEqual(other["exclusions"]["document_too_short"]["records"], 1)

    def test_no_model_placeholders_and_runs_flatten(self):
        for doc in all_docs(g2.preprocess(base_records(), config())):
            self.assertEqual(doc["tokens"], [t for run in doc["sentences"] for t in run])
            self.assertIn(doc["split"], g2.SPLITS)
            self.assertEqual(doc["token_counts"], g2.token_counts(doc["tokens"]))
            self.assertTrue(all(g2.token_language(t) in ("ru", "en") for t in doc["tokens"]))


class ValidationTests(unittest.TestCase):
    def test_invalid_config(self):
        for bad in [{"unexpected": 1}, {"seed": True}, {"validation_percent": 100},
                    {"quotas": {}}, {"blocked_5grams": ["not-hex"]},
                    {"blocked_5grams": ["1"*64, "1"*64]}]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                g2.preprocess(base_records(), bad)

    def test_duplicate_record_or_ordinal_rejected(self):
        rows = base_records()
        with self.assertRaisesRegex(ValueError, "duplicate"):
            g2.preprocess(rows+[copy.deepcopy(rows[0])], config())
        changed = dict(rows[0], record_id="new", doc_id="new")
        with self.assertRaisesRegex(ValueError, "duplicate"):
            g2.preprocess(rows+[changed], config())

    def test_unknown_row_field_and_invalid_identity(self):
        a = row(9, "alpha beta gamma")
        for changed in [dict(a, extra="unknown"), dict(a, doc_id="other"), dict(a, ordinal=0),
                        dict(a, lang="und"), dict(a, text=123), dict(a, source_id="")]:
            with self.subTest(changed=changed), self.assertRaises(ValueError):
                g2.preprocess([changed], config())

    def test_same_shard_multiple_sources_rejected(self):
        with self.assertRaisesRegex(ValueError, "multiple sources"):
            g2.preprocess([row(1, "alpha beta gamma"),
                           row(2, "one two three", source="other")], config())


if __name__ == "__main__":
    unittest.main(verbosity=2)
