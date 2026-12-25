# Firefox: T9RM handoff from clean G2 train-only dictionary

24.12.2026 • private diagnostic only. The previous morphology candidate was rebuilt without weights/embeddings but its selected lemmas and frequencies still depended on the provisional FrequencyWords-based RU dictionary. The new `scripts/build_ru_morphology_from_clean_dictionary.py` binds the exact receipt and actual bytes of the clean dictionary builder [01d0874](FIREFOX_TRAIN_ONLY_DICTIONARIES.md). It refuses the historical dictionary hash, any legacy/validation/frequencywords/positive-overlay usage, mismatched source pins, or real input without separate morphology diagnostic admission.

The pinned `scripts/build_ru_morph.py` (re-pinned 25.12 after the adjective flag-derivation fix; see `PLAN.md`) runs offline with the exact five prior tool pins (builder, pymorphy3, data wheel, DAWG2-Python and setuptools), freshly staged RU dictionary only, and PYTHONHASHSEED=0. No old modern/slang, weights, embeddings, existing T9RM, validation or corpus text included. Canonical gzip mtime=0, T9RM v1 header/sections and unchanged 245 KiB compressed budget. Separate receipt binds G2 train, dictionary, source/tool hashes, scope and output counts. This doesn't approve source rights or production distribution.

## Command once actual diagnostic dictionary is ready

```text
python -B scripts/build_ru_morphology_from_clean_dictionary.py --dictionary-dir <external clean dictionary output> --dictionary-receipt-sha256 <exact pin> --builder scripts/build_ru_morph.py --pymorphy <pinned wheel> --dict-wheel <pinned wheel> --dawg <pinned wheel> --setuptools <pinned wheel> --scope <separate owner canonical morphology-only diagnostic receipt> --scope-sha256 <pin> --out <new private directory>
```

Scope fields are defined by `scope_expected()`: schema_version 1, scope "private-clean-ru-morphology-diagnostic", exact dictionary_receipt_sha256, ru_dictionary_sha256, g2_receipt_sha256, train_sha256, dictionary_scope_sha256, pinned_morphology_inputs, morphology_diagnostic_allowed true, model_training_allowed false, production_replacement_allowed false, distribution_allowed false. This is a contract, not an actual authorization. Synthetic mode consumes no real scope. All outputs outside Git.

## Actual smoke, not real linguistic quality

6/6 synthetic gate/structure tests PASS. Reproduced the exact full-size earlier synthetic dictionary output (450000 RU / 110641 EN form memberships, only six invented train tokens); dictionary receipt `25aacf368792e94e125a83c150fe911e1006df121c41c3dce7970784d2efb5be`, RU bytes `cdf040a40fcb3f40af6a69473db6b1b1ec8f9cbee504098c4db1a208cf1293f4`. All five upstream morphology pins matched. Isolated builder took 22.34s, parsed 38,793 noun, 29,768 adjective and 20,821 verb candidates from 449,909 folded forms; no embeddings. Output 233,985 bytes gz (under 245 KiB) / 1,059,079 raw, 264 paradigms, 27,840 nouns, 10,000 adjectives, 3,452 verb stems, 3,269 exact verbs. Actual existing JS parser `parseRuMorphBuffer` PASS.

Gzip SHA `97dc3fa63eb02b612129b64b80a8ca4b1e0f6abe02b9285d3cf566caa40a7001`, raw `d09e29f4b313bd74a8ffaf6cd0b373235e237d843791a18ff1c7e33532baed40`, morphology receipt `0f21aba6a44d63d5e890c8b18c7dfe398c1810fc161fc72c745567e72c689f9b`. This is a format/lineage smoke only; no quality gate, no real frequency training, no distribution, no production replacement. Use final real clean dictionary and separate morphology scope; then run the unchanged morphology and correction quality checks once on the final candidate.
