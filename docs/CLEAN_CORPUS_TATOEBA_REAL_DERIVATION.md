# Real Q1/Q2 offline derivation bridge (implementation candidate)

**24.12.2026 UTC, base 8fab030925e8f21fa16b11a9a05058051dd23134.** Completes code path from separately reviewed real G1 quarantine receipt through G2 and G3 without converting real records to the synthetic lane. No real corpus download, G1 screening approval or real pipeline invocation occurred. Existing pure synthetic end-to-end remains tested; the actual real bridge requires independent acceptance and genuine evidence before any use. Do not claim real Q1/Q2 completion or release rights.

## Practical use after independent acceptance

1. On the exact final clean reviewed adapter commit and tree, obtain the approved four-file generation according to [G0](https://github.com/Qrandy1/T9/blob/306672d0b8dd4139207ccb7037d3dd131e8629c7/docs/CLEAN_CORPUS_G0_FIRST_SOURCE_PACKET.md). No substitute or newer snapshot without scope review. Record genuine pinned private review, authorization, publisher/licence and retrieval evidence, including actual compressed/decompressed SHA/size. No downloader or fake approval generator in the repository.
2. Use `publisher_real_intake.py` as documented in [G1](CLEAN_CORPUS_TATOEBA_REAL_G1.md) to create a private quarantine. G1 marks heuristic pre-screen only; resolve material privacy/rights concerns before Q1/Q2. The operator provides exactly `screening.json` and `screening-evidence.bin` privately, canonical screening fields defined by `publisher_real_gate.SCREEN_FIELDS`. Use a real review decision `local-q1-q2-screened` bound to G0, source, review/retrieval, G1 receipt and text digest, expected commit/tree and the five scoped permissions; no receipt is fabricated by this code. If screening rejects, stop rather than edit G1 text in place; a changed intake requires a new receipt/review.
3. Run only on the exact same reviewed code identity, outside checkout:

```sh
python -B research/clean-corpus-native/publisher_real_derive.py \
  --g1-dir /private/g1 --evidence /private/evidence --screening /private/screening \
  --output /private/new-q1-q2 --review-sha <verified-review-sha> \
  --retrieval-sha <verified-retrieval-sha> --g1-sha <observed-g1-receipt-sha> \
  --screening-sha <genuine-screening-receipt-sha> \
  --expected-commit <reviewed-commit> --expected-tree <reviewed-tree>
```

The bridge separately verifies source/review/screening and unchanged intake bytes before G2, before G3 and before final receipt. G2 validates real-mode source roles and date metadata, reuses the already tested normalization, family split, dedup and capped train selection (≤250k tokens per language). G3 receives the exact G2 receipt digest and gate binding, checks actual source/revision, train counts and resource cap, produces isolated frequency/N-gram diagnostics. G2/G3 receipts remain `tatoeba-approved-pilot`, not `synthetic`; the normal CLI path remains synthetic-only. Both derived stages deny training, distribution and replacement. G3 uses validation only as byte-bound evidence; no leakage from validation into counts. A missing complete `real_derivation_receipt.json` means uncommitted diagnostic; never reuse incomplete results. Real use still requires actual approved scope and verified privacy/rights review. DEV evaluation on derived resources and any production replacement remain separate; no RELEASE_TEST access.

## Test evidence and release relevance

75 tests: 74 PASS and one inherited platform-specific skip in Linux. Three narrowly targeted new tests cover real receipt vs synthetic mode boundaries, source/screening hash binding and refusal before output/stage work. Fabricated metadata is only in-memory validation/negative test evidence; no positive operational real-mode test has used fake authorization. Existing 24k publisher-shaped synthetic rehearsal already verified actual token caps and T9NG wire output deterministically. This branch is now ready for independent focused review and authorized real experiment only after approval gates. No more broad synthetic audit required unless a concrete blocker is found. Firefox-first release is the owner's chosen target; the data pipeline does not depend on browser vendor.
