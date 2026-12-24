# Reserve G2 dictionary diagnostic — 25 Dec 2026 MSK

Actual private train-only build from [reserve G2](https://github.com/Qrandy1/T9/commit/9d3faae6a375ee487de2b5c81d8d3f277d004b0c). Owner authorized private dictionaries and T9RM diagnostic, not model training or release. No raw corpus, words, or private scope files in Git.

| Artifact / input | SHA-256 | Result |
|---|---|---|
| G2 receipt | e50fa3bbb535d1b606f58a34571f9d07a60b8f3f2d439afd7f8c096cfd6ab05a | mixed-approved-clean-corpus-v1 |
| train.jsonl | 506e555ef671ef33436aa68cb8a9bf33ffb13f7d523b45dd036835c1ff19a042 | 1M RU + 1M EN lexical tokens |
| dictionary receipt | dee70aac69683d4cbf148b9754ab34093f160d65fc37baf2bbebbdd0f9f8638b | diagnostic_only_not_release |
| ru_dict.txt.gz | 0bd9c2ff63b16b2b74dc46e467feb442fa31206760c84a0b08d974cee2c4ac2d | 450000 forms, 80646 observed; 1927069 B |
| en_dict.txt.gz | c35cfd92b2c3eb0c826227847074648a5dddb2cc92e9bc35a1ac598ab2eb185e | 110641 forms, 30276 observed; 354633 B |

Builder and lexical pins unchanged from train-only dictionary builder. Validation not read; no FrequencyWords, legacy dictionaries, positive legacy overlays. Per 100M lexical token count normalization, minimum denominator 1M. Unobserved lexical members retain minimum frequency. Coverage does not establish correction quality.

Private candidate files, receipt and scoped morphology handoff saved offline from Git; archive SHA-256 `ac8dc49f38f2b5f954a709c47a95d8f01b8b5434e7d4ea9fc27c194731c20720`. Exact wrapper validates dictionary receipt and bound scope. Morphology remains pending: cloud network timed out on two pinned wheels (pymorphy3 2.0.6 and setuptools 84.2.1); no substitute or fabricated test. Local worker can use exact cached wheels and run wrapper + JS parser. Perform one unchanged correction/FP diagnostic on exact staged runtime when built. No production replacement/distribution authorized.
