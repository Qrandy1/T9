# Conversation-only G2 reserve (24.12.2026)

Separate diagnostic fallback, not an extension or completion of UNPC. Explicit owner approval on 24 Dec 2026 20:54 UTC for up to 1M train lexical tokens per language, using the previously screened exact Tatoeba CC0 + Common Voice RU pre-split G1, Tatoeba attributed originals, and OASST2 replay. No model training, derived production replacement, distribution, or old split reuse is authorized. UNPC is not read. No raw text, publisher usernames, attribution list, receipts or corpus files in Git.

`research/clean-corpus-native/conversation_reserve.py` accepts a distinct pinned canonical manifest and owner scope. Input receipt pins:
- prior combined a52de01bcadc425fb7527cdfe698f298641062c4da339de41712a2af084c4a1c
- Tatoeba attributed bb05c3bf76e54388ef990fa5b8d1a5b44f78541d843890f48a4b815b4ce0d26d (replay exact); full attribution preserved separately byte-only.
- OASST2 replay 6ffdfa67e044ee33513ce459df6d79a04d4e3366276c1226bdd7b0390730b50b.

All prior and OASST2 families, all RU attributed originals, deterministic 1/8 pre-split sample of EN attributed singleton families by fixed SHA-256 rank, prior exact source and row identities verified. G1 normalization and DEV/holdout 5gram/exact/short-run filters, native G2 full bounded near-join and family/exact union, fresh 25% validation split and train cap 1M per language without validation reassignment. Handoff uses existing strict mixed contract scanner; preserve OASST2's original 40-hex revision, artifact digests independent, actual global/per-source groups. Output source-evidence descriptors bind prior receipt and source license evidence; they are not legal rights certificates. Exact corpus quality and actual model training remain unverified.

Tests: 2 synthetic policy checks PASS. Actual run initiated after owner's diagnostic approval; results will be recorded separately, not inferred from code. No production changes.
