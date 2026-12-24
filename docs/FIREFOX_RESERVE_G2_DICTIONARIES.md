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

Private candidate files, receipt and scoped morphology handoff saved offline from Git; archive SHA-256 `ac8dc49f38f2b5f954a709c47a95d8f01b8b5434e7d4ea9fc27c194731c20720`. Exact wrapper validates dictionary receipt and bound scope. The cloud build was blocked by network timeouts on two pinned wheels. The local DeepSeek 2 worker subsequently reported successful completion with all four exact wheels and the 7ec4994 wrapper. Perform one unchanged correction/FP diagnostic on exact staged runtime. No production replacement/distribution authorized.

## Local T9RM handoff (reported by DeepSeek 2, 25 Dec 00:18 MSK)

- Private ZIP: 239552 B, SHA-256 `b624a36d52668fd5745f57c4f9841644f93e8409153eaaef9c4f3ad1e58c91b4`.
- ru_morph.bin.gz: 238321 B (below 245 KiB), SHA-256 `bc412188a960ae9e246f375bc2d757d6eab1d40f9f443da6e05bc150890c948b`.
- morphology_receipt.json: 1594 B, SHA-256 `f9319c914d372aba185b27b063eb2724b919aa4dcfab7b8aef01fdcb02e8fef9`.
- Raw T9RM 1038183 B, SHA-256 `0227bef15040a64998fbfff57939fd6e68518f4e0d99a01b4ad7f9a4840c1345`.
- Counts: 335 paradigms, 27830 nouns, 10000 adjectives, 3923 verb stems, 4034 exact verbs; reported stock JS parseRuMorphBuffer v1 PASS.
- Receipt bound to dictionary receipt above and scope `f430f6a05243fcd218d4ac8a006bca3062e68709180e8c95b3d4db3da50ab45d`.
- Status: local worker report, **not an independent byte replay**; private artifact handoff to staged diagnostics pending; no quality/release claim.
