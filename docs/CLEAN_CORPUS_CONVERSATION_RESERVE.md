# Conversation-only G2 reserve (24.12.2026)

Separate diagnostic fallback, not an extension or completion of UNPC. Explicit owner approval on 24 Dec 2026 20:54 UTC for up to 1M train lexical tokens per language, using the previously screened exact Tatoeba CC0 + Common Voice RU pre-split G1, Tatoeba attributed originals, and OASST2 replay. No model training, derived production replacement, distribution, or old split reuse is authorized. UNPC is not read. No raw text, publisher usernames, attribution list, receipts or corpus files in Git.

`research/clean-corpus-native/conversation_reserve.py` accepts a distinct pinned canonical manifest and owner scope. Input receipt pins:
- prior combined a52de01bcadc425fb7527cdfe698f298641062c4da339de41712a2af084c4a1c
- Tatoeba attributed bb05c3bf76e54388ef990fa5b8d1a5b44f78541d843890f48a4b815b4ce0d26d (replay exact); full attribution preserved separately byte-only.
- OASST2 replay 6ffdfa67e044ee33513ce459df6d79a04d4e3366276c1226bdd7b0390730b50b.

All prior and OASST2 families, all RU attributed originals, deterministic 1/8 pre-split sample of EN attributed singleton families by fixed SHA-256 rank, prior exact source and row identities verified. G1 normalization and DEV/holdout 5gram/exact/short-run filters, native G2 full bounded near-join and family/exact union, fresh 25% validation split and train cap 1M per language without validation reassignment. Handoff uses existing strict mixed contract scanner; preserve OASST2's original 40-hex revision, artifact digests independent, actual global/per-source groups. Output source-evidence descriptors bind prior receipt and source license evidence; they are not legal rights certificates. Exact corpus quality and actual model training remain unverified.

Tests: 2 synthetic policy checks PASS. Actual run initiated after owner's diagnostic approval; results will be recorded separately, not inferred from code. No production changes.

## Actual private result (24 Dec 2026 20:59 UTC)

G1 selection: 478,816 pre-split records / 172,151,838 bytes. Both complete G2 stages succeeded. Exact train quota **1,000,000 RU + 1,000,000 EN lexical tokens**, 255,860 records / 252,106 distinct families; validation 939,504 lexical tokens (RU 452,265, EN 487,239), 118,766 records / 116,793 families. Exact duplicate rows 2,844, near-union edges 1,089, verified pairs 54,656. Independent strict handoff scanned both splits and verified zero cross-split family / declared family / scoped document / exact sequence overlap and zero checked DEV/development-holdout 5gram or short-example overlap.

| Source family | RU train | EN train |
|---|---:|---:|
| Common Voice RU | 210,977 | 0 |
| OASST2 | 21,582 | 120,028 |
| Tatoeba attributed originals | 674,213 | 617,116 |
| Tatoeba CC0 | 93,228 | 262,856 |
| Total | 1,000,000 | 1,000,000 |

Strict mixed G2 receipt SHA256 `e50fa3bbb535d1b606f58a34571f9d07a60b8f3f2d439afd7f8c096cfd6ab05a`; train SHA `506e555ef671ef33436aa68cb8a9bf33ffb13f7d523b45dd036835c1ff19a042`; validation SHA `df19c43c1569820026397d6f238683effc3d32e00c0461bd825bc708b6d84b8b`. Native G2 receipt SHA `663b516c72db7cd7115005e50f3d56d1168f8edd67ac60081e5196e5b26675de`. Manifest `9b0c98eee059da78773e73aaa9d4988904de326e8d9b78201c4bcb7c7d388c4a`, owner diagnostic scope `6bccb1e533fe161a4ad35a4b38fdcf3645717ea0892e3a7de15b9c849fc210a9`. Actual private handoff ZIP 34,489,292 B, SHA256 `bcbc922243b564a4610e3da1adaaaca3007036df257aeab3ea003c9cedb6733b`.

Both old CC0 and attributed licenses are tracked separately; full Tatoeba authorship sidecar retained privately for actual selected-source identity attribution. No training or G3/morphology, no publication, no production replacement. The 2M-token balanced conversation reserve is a small practical G4 smoke/quality pilot only, not a substitute for the ongoing larger UNPC mixed corpus, and must obtain its distinct model training authorization after exact G4 bridge/config review.
