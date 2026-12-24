# Conditional real G1 quarantine intake (Tatoeba only)

**24.12.2026 UTC. Base `49a4065f4ed6ff41d76702143f27be781e69c3b8`.** The previous exact publisher-shaped synthetic G1–G3 and cap rehearsal passed independently on Linux (62 PASS / one platform skip). This increment implements a distinct offline, conditionally executable G1 real-quarantine reader. No public raw output, no actual corpus transfer, no fabricated operational approval. No real G1 run was attempted. Existing synthetic runner/G2/G3 remain closed to real input. This is intentionally a small auditable step before the real G2–G3 bridge.

## Entry contract and trust boundary

`publisher_real_intake.py` requires an externally authenticated independent adapter-review receipt, retrieval receipt and expected SHA-256 references and exact reviewed Git commit/tree; the actual current clean checkout is matched twice. A digest only proves identity, not reviewer authenticity, authority, legal clearance, or actual personal-data absence; use only genuine owner scope and independent reviewer evidence after review. Exact G0 scope/catalog is in [G0 source packet](https://github.com/Qrandy1/T9/blob/306672d0b8dd4139207ccb7037d3dd131e8629c7/docs/CLEAN_CORPUS_G0_FIRST_SOURCE_PACKET.md). No downloader; if the weekly snapshot has changed, refuse and seek renewed scope decision. Require strict four-member inventory and a separate disjoint local evidence directory and fresh output outside the checkout. The six-file private evidence inventory:

- `review.json`, `retrieval.json` in exact canonical JSON (schema in `publisher_g0.py`);
- `reviewer-evidence.bin`, `owner-scope-evidence.bin`, `license-evidence.bin`, `catalog-evidence.bin` whose bytes match the corresponding detached hashes. These are private artifacts; do not commit them. No fake evidence generator is provided.

After independent review, after permitted acquisition and genuine metadata, invoke using an exact clean checkout. Use `-B` to prevent Python cache files:

```sh
python -B research/clean-corpus-native/publisher_real_intake.py \
  --quarantine /private/tatoeba-four-members \
  --evidence /private/tatoeba-scope-evidence \
  --output /private/new-real-g1 \
  --review-sha <independently-reviewed-receipt-sha> \
  --retrieval-sha <observed-retrieval-receipt-sha> \
  --expected-commit <reviewed-commit> --expected-tree <reviewed-tree>
```

This is a recipe, not evidence that the approval or acquisition occurred. Do not execute against any real input until independent review verifies the adapter and the exact still-approved four-member generation. `publisher_g0` verifies exact URL/catalog tuple, weekly snapshot, compressed and decoded hashes/sizes, narrow scopes, evidence identities and prevents implicit redirect/version substitution. The offline intake checks every compressed and decoded byte with the safe descriptor and bounded BZ2 decoder before emitting any text (decoded cap 256 MiB/member; report a legitimate size outside that bound rather than silently raising it). The parser re-verifies compressed hashes, joins the two exact language base files using a global disk-backed ID index, rejects missing/unknown/translation and suspicious marker/quote rows before text output, preserves accepted literal dates and refuses structural conflicts. G0 exact date wire formatting is still unverified on real bytes. Errors are sanitized and never log raw source rows or evidence. The two-file committed output is a private quarantined `intake.jsonl` and `intake_receipt.json`, mode `tatoeba-approved-pilot`, status `quarantined-heuristic-screen-only`. Its receipt explicitly sets `g2_allowed:false`, training/distribution/replacement false. The actual source identity is not part of synthetic allowlist. There is no implicit promotion to synthetic or production. Record-level privacy/rights screening is still necessary before derivation; marker filters cannot certify all personal text or quotes absent.

## Test evidence

Linux: 72 tests, 71 PASS and one inherited platform-specific skip. Nine added tests exercise exact six-file private evidence byte binding / extra member refusal, exact quarantine inventory, synthetic compressed/decompressed hash-size verification with truncation/trailing/concatenation rejection, clean commit/tree mismatch before evidence/member reads, fake evidence refusal before raw access, matching invented metadata with wrong raw bytes refused, disjoint paths and synthetic G2 real receipt refusal. All tests are invented fixtures or negative preflight tests, and existing 63-test synthetic suite remains intact. No positive run under fake real authorization and no real source bytes. Windows execution and independent review remain open.

## Next

Implement and independently verify explicit real G2/G3 bridge with separate screening receipt and exact upstream identities (including a deliberate reject on stale or mutated input). Keep real and synthetic output labels distinct throughout. Enforce per-language train cap and full family split/dedup, derived outputs remain local and unapproved for distribution. Q0/Q1/Q2 only, no G4/weights, training, production merge, or closed RELEASE_TEST.
