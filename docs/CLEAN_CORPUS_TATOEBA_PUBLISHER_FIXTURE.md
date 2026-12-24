# T9 G0–G3: publisher-shaped Tatoeba fixture and quota rehearsal

**24.12.2026 UTC. Base `fddb5838b50336ae38fb08ba83fc6c5b9f7736de`.** Scope: code and wholly invented fixtures only; isolated research. The owner previously approved the specific four-member experiment conditional on independent adapter acceptance. **No real corpus acquired, no actual-use receipt, no model training, no distribution, no production replacement.** This is a prerequisite implementation and not an operational real-data mode.

## Findings and implementation

The publisher [downloads documentation](https://tatoeba.org/en/downloads), rechecked 24 December, distinguishes the ordinary 3-field export from the CC0 4-field export including modification date. Original/translation metadata has base=0, positive source ID, or `\N` unknown. The exact proposed per-language membership and catalog metadata are in the [G0 source packet](https://github.com/Qrandy1/T9/blob/306672d0b8dd4139207ccb7037d3dd131e8629c7/docs/CLEAN_CORPUS_G0_FIRST_SOURCE_PACKET.md). No source-text files were fetched.

- New *sole-source synthetic* identity `synthetic-tatoeba-publisher-cc0`; exact paths `rus/rus_sentences_CC0.tsv.bz2`, `eng/eng_sentences_CC0.tsv.bz2`, `rus/rus_sentences_base.tsv.bz2`, `eng/eng_sentences_base.tsv.bz2`. Original three-member synthetic adapter remains unchanged and supported. No mixed source inventory in new lane. Synthetic scope narrowed to text/dataset/cache/dictionary/N-gram only; no training or morph derivation scope.
- Strict verified descriptor read, SQLite global ID→language/base index, global duplicate detection even among rejected rows. Base unknown/missing/translated reject the record; cross-language conflict, invalid canonical ID/date/schema/compression or duplicate identity reject the snapshot. Accepted records retain literal `last_modified` in private G1 intake and are bound by intake hash; G2 validates it. The publisher docs specify the field but not exact timestamp grammar; the fixture accepts a strict valid calendar `YYYY-MM-DD HH:MM:SS` without inferring timezone. Confirm actual wire date format after permitted retrieval in quarantine; do not silently coerce.
- Conservative pre-emission marker screening plus unchanged G2 normalization. Explicitly not exhaustive PII/third-party quote detection. No rejected text in G1 results, only aggregate counts/reasons. Additional human/privacy/rights screening is still required for real material.
- G2 splits entire deduplicated families before deterministic rank-order whole-train-family cap; no moving excluded families into validation. Both languages ≤250k lexical tokens; quota exclusions separately reconciled in aggregate and source statistics. G3 validates source/cap config, declared tokens and recomputed actual counts before artifact publication. Old synthetic path and output accounting preserved.
- `publisher_g0.py` provides pure exact metadata validation for a hypothetical detached independent review and retrieval receipt (pinned hash/commit/tree, exact source URLs and catalog size/generation, no redirect, narrow scope, compressed+decoded hashes/sizes, timestamps, HTTP metadata). It reads no corpus and does not manufacture evidence, download, verify authority or claim legal clearance. Its tests use explicitly fabricated digest strings. `run_native.py` and `intake.py` still deny all real modes. Actual operational source/scope/receipt propagation through G1/G2/G3, byte/hash verification after acquisition, source-specific privacy/rights checks and independent reviewer approval remain open.

## Reproduction on Linux

```sh
python -B -m unittest discover -s research/clean-corpus-native -p 'test_*.py'
python -B research/clean-corpus-native/make_publisher_fixture.py --output /private/new/input --records 24000
PYTHONHASHSEED=19 python -B research/clean-corpus-native/run_native.py run --manifest /private/new/input/manifest.json --output /private/new/output
PYTHONHASHSEED=719 python -B research/clean-corpus-native/run_native.py run --manifest /private/new/input/manifest.json --output /private/new/replay
cmp /private/new/output/pipeline_receipt.json /private/new/replay/pipeline_receipt.json
```

63 tests: **62 PASS, one inherited platform-specific skip**. 21 added tests include publisher-format/lineage, unknown base, duplicates, malformed dates, language conflict, trailing compression bytes, scope escalation, real-mode refusal, quota group preservation, G0 metadata invalidation, end-to-end repeat and G3 forged quota refusal. Existing 41/42 synthetic tests remain PASS/skip. Windows not independently executed after these changes.

### 24,000 invented sentences + two deliberate marker examples

| Stage | Result |
|---|---:|
| G1 | 24,002 input / 23,997 accepted / 5 rejected (unknown, translation, missing, two markers) |
| G2 train | 15,624 docs; RU 249,984 / EN 249,984 lexical tokens |
| G2 validation | 5,999 docs; RU 97,248 / EN 94,720 |
| G2 quota-excluded | 2,374 whole groups; RU 36,704 / EN 39,264 |
| G3 | complete, actual train counts reconcile; T9NG gzip 407 B (small synthetic diagnostic, NOT quality evidence) |

Two full runs with different hash seeds gave byte-identical complete pipeline receipt and all bound outputs. Pipeline receipt SHA-256 `67a2a2e45b4a27f3e427bb2c43a6f4a2a044b98dc2ba71dbeca7e894a51b83ab`; G1 `03d9fa5a8f6b437d941006138790419f8880376f62088b267b6a41e4a3f6ec1b`; train `3499de1ff680995fb7512551abcf69531ca50fc79f5a65523660be4089b2a8a5`; validation `ed1ae32396e6fd41565787ff0216526d82a4ffc6c2fd6318c4bc590726ca41ec`; T9NG `78938aad45398c461fee4b6dc47d9c60196378f8769a717ee4ba37fc626667aa`. The synthetic fixture data and receipts remain outside git; hashes describe the observed run, not legal or DEV quality. G0 validator was added separately after these runs and is not part of the synthetic runner's code identity.

## Remaining gate

Independent cross-platform verification of the new publisher fixture and metadata contract, then separate operational real-mode orchestration with actual source/license/authorization receipts, fixed generation verified before and after transfer, decompressed hashes and strict actual-format validation. No real downloads before that gate; owner approved only the four files in G0. A changed weekly snapshot requires renewed review. No RELEASE_TEST access, neural training, production branch integration or model/resource replacement.
