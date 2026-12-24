# Mixed diagnostic corpus adapter (private only)

Branch base `457902a1ef04e059e7e9315939cec1d4624d003f`. This is a new scope, **not** an extension of the original UNPC consent. The original parser, actual-format gate, G1/G2/G3 and existing receipts remain unmodified. No actual mixed run or model training has been executed. This adapter is not approval for distribution, weights, derived production resources, VO or G4.

## Exact admitted pre-split inputs and blockers

| Input | Basis | State |
|---|---|---|
| UNPC actual-format G1, including prior Tatoeba CC0 originals + Common Voice RU sentence collector | Original completed private UNPC pilot receipt, same original manifest, post-acquisition review, structural evidence and owner format consent; exact prior receipt `a52de01bcadc425fb7527cdfe698f298641062c4da339de41712a2af084c4a1c`. | Must wait for completed post-review run and exact external pins. Original G1 metadata and prior source/role identities checked; no old train/validation read or copied. |
| Tatoeba attributed original sentences | Source diagnostic commit `5240cb3718efc352c39ae5a2c67a42e7434cb43a`; composite revision `cabf192be43f7c4407a6b88280a85a9e95cfb86e6001e2201596e8c3aa1eee8d`, declaration CC BY 2.0 FR. Six publisher inputs exact, diagnostic receipt `bb05c3bf76e54388ef990fa5b8d1a5b44f78541d843890f48a4b815b4ce0d26d`; intake SHA `a957971e4563fb5b1a1e4475e9bc358dd0d226d98d2594f77d3c7a2725377ff4`, attribution sidecar SHA `5ba390b2a94f33e188235da4d5032a398ad06ca91acae0bb2b04e28f1a46dce2`. | Owner's Windows replay matched all three outputs byte-for-byte (reported by parent). RU 199,919 accepted records / 1,230,860 lexical tokens, EN 1,314,848 / 9,653,042. These are **pre-split** counts, not model tokens. |
| OASST2 reviewed human train messages | Diagnostic commit `c904e1dcd55c4e5c53cd56f130a5c7b0eff46ff6`, dataset revision `179dd21fc55192153d94adb0e0ce8f69e222bf75`, exact train parquet SHA `9638227b41b0a4fb69afa5d5c4b52e3fb6abfd56c9870d81bae32c9981e769b1`, declaration Apache-2.0. Owner diagnostic scope `130337f5ad1c181b56100786740ff8aceed3631cbdb57564b0aa2e698e23f5d0`, original diagnostic receipt `8d8575c66f263c209a0900e5834c2629ce83135bd2a1dc915cfd5ae90ea2bcc6`; exact replay receipt `6ffdfa67e044ee33513ce459df6d79a04d4e3366276c1226bdd7b0390730b50b`, replay scope `61fae5907c67b288a945562ad5ff27084d669332cef71ab1480b19f929b1a937` (binds original scope), pre-split intake `34292a43f85e992c3afd08bc3f34a907125a246a8bc36f6668f89e3d0577e87b`. | Exact local replay output and its scope verified by metadata only; intake SHA independently verified by parent, no text opened by mixer. No raw Parquet opened. |

Tatoeba attribution is a full private, exact byte-verified sidecar; do not move/delete it. Selected rows retain source and sentence identity for lookup. No author, contributor username, URL, user ID, or raw OASST2 message/tree UUID is copied into G1/G2 training side; attribution bytes are only hashed. The OASST2 prior diagnostic read-column allowlist excludes user_id; message and tree IDs are opaque SHA-256 from the source adapter. Prior screening is heuristic, **not** a universal privacy or rights determination. The Tatoeba source receipt and canonical declaration binding are not a hash of publisher license text. OASST2's source license evidence reference is the pinned dataset README. Nothing here permits distribution.

## Separate canonical manifest and owner consent

The new manifest must be canonical JSON (UTF-8, sorted keys, compact separators, LF). Exact fields:

- `schema_version:1`, `mode:"mixed-approved-clean-corpus-v1"`
- `config`: exact `mixed_pilot.CONFIG`
- `unpc_completion_sha256`: completed UNPC `large_pilot_receipt.json` SHA
- `unpc_manifest_sha256`, `unpc_format_consent_sha256`: exact preexisting pinned inputs
- `attributed_receipt_sha256`, `oasst_receipt_sha256`, `oasst_owner_scope_sha256`: exact current replay constants above
- `primary_license_evidence`: exact `mixed_pilot.PRIMARY_LICENSE` file-ref map

Canonical separate owner scope has exact fields:

- `schema_version:1`, `decision:"owner-approved-exact-private-mixed-pre-split-diagnostic"`, same `mode`, `manifest_sha256`
- `reviewed_code`: exact `mixed_pilot.code_map()` (existing reviewed code map + actual format code map + three mix source files + exact DEV/holdout reference code/files; each value contains bytes and SHA).
- `allowed_scope`: exact `mixed_pilot.ALLOWED`; `denied_scope`: exact `mixed_pilot.DENIED`, including no model training, distribution, production replacement, morphology, G4, neural training, publication, user identifier import or old split reuse.
- `approved_at_utc`: UTC timestamp no earlier than the UNPC actual-format consent.

No manifest or permission issuer is included. Independent human/Dot reviewer must review final code and user must separately approve the exact new owner scope; never reuse/relabel old consent. If the reviewed UNPC actual parser/orchestrator changes after this branch base, incorporate the exact reviewed code on this branch before issuing new scope or the old ActualAdmission gate will reject. A failed/partial/blocked UNPC run is not enough.

Inspect config and exact code hashes without data:

```
python -B -c "import sys,json;sys.path.insert(0,'research/clean-corpus-native');import mixed_pilot as m;print(json.dumps({'config':m.CONFIG,'allowed_scope':m.ALLOWED,'denied_scope':m.DENIED,'code':m.code_map()},sort_keys=True))"
```

Metadata-only preflight command (replace placeholders, all inputs private outside any Git checkout):

```
python -B research/clean-corpus-native/mixed_pilot.py preflight --manifest <mix.json> --manifest-sha <sha> --owner <mix-owner.json> --owner-sha <sha> --unpc-run <completed-unpc> --prior <prior-cc0-cv> --tat <attributed-diagnostic> --oas <oasst-diagnostic> --oas-scope <replay-scope.json> --license-root <private-primary-license-files> --unpc-manifest <original-unpc-manifest> --review <original-review> --review-sha <sha> --acquisition <original-acquisition-consent> --acquisition-sha <sha> --authorization <original-actual-byte-consent> --authorization-sha <sha> --schema-review <actual-schema-review> --schema-review-sha <sha> --schema-evidence <actual-schema-evidence> --schema-evidence-sha <sha> --format-consent <actual-format-consent> --format-consent-sha <sha>
```

After independent approval and preflight, replace preflight with run and add `--output <new-private-directory>`. Do not run before all currently missing evidence and approvals arrive. Existing/partial output cannot be reused. The original UNPC run marker filename is intentionally reused for exact output-inventory verification; new mode and scope are distinct and reject accidental old-pilot reuse. A successful candidate is still private diagnostic only.

## Global processing policy

Every exact admitted pre-split G1 row of each source is copied once, verifying counts and bytes. Do not append to old train or validation. G2 reuses original normalization, blocked DEV 5-grams/exact sequence, source/document/family union, exact and exhaustive bounded Jaccard near-dedup, canonical duplicate representative and fresh SHA-ranked 25% family validation split. Only the final train quota scheduler differs: determine the scarce conversational language from already-kept eligible train components (RU on tie); reserve capacity in the abundant language by considering all scarce-bearing components first, pure conversation then mixed then formal. Consider abundant-language-only components afterward, pure conversation then mixed then formal. Within every class retain original deterministic rank. Both RU/EN train counts must remain at or below 5,000,000; no former 250k conversational ceiling, no rebalance by leaking validation, no family truncation, no relaxation of filters. The scheduler is a deterministic greedy priority, not an optimal two-dimensional knapsack or guarantee of hitting **both** caps; family coupling and greedy order can still leave a language underfilled. Scarce-first avoids the predictable naive EN saturation which would otherwise exclude bilingual RU formal families. Report actual deficit and per-domain spend. A different balancing objective requires separate reviewed policy and scope. G3 consumes only verified train; existing gates, production parser diagnostic and no VO remain.

The source G1 SHA counts and all emitted private stage files are independently rehashed before final marker. Known DEV exclusion is not semantic or universal decontamination. G2 may refuse its existing posting/disk limits; no silent resampling or lowering thresholds. Host space and time must be assessed before a real run.

## Verification

Windows CLI `--help` and seven focused tests passed (`python -B research/clean-corpus-native/test_mixed_pilot.py -v`): two-dimensional scarce-first quota with balanced toy 5/5 and immutable family/validation, exact source identity/no author or user ID, owner scope denial before upstream data admission, attributed revision/diagnostic scope constants, actual mix intake short lexical run exclusion, and byte-generated synthetic exact Savant receipt/rows and per-source/global family counts validated by its independent actual validator. No large synthetic run, no real mixed data opened, no actual preflight claimed because upstream UNPC completion/new owner consent missing.

## Savant G2 → G4 strict handoff (contract at f1097f5)

A successful private diagnostic run also creates `mixed_g2_output/`: exactly `train.jsonl`, `validation.jsonl`, `process_receipt.json`; no other files. Its mode is `mixed-approved-clean-corpus-v1`, policy version `t9-mixed-g2-v1`, exactly 15 receipt fields, exactly 8 per source (all five documented source families), exactly 10 per row. This is a separate handoff of native G2, not old split reuse; native G2 and G3 use the original rich internal receipts. Strict handoff files are freshly emitted from native split bytes, independently recounted with disk-backed identities/families/cross-split checks and verified file digests. The current Savant contract at `f1097f5fbb4480aab87ddbefb8bafa559aadaa98` explicitly accepts original nonzero 40-hex Git revisions or 64-hex source SHA-256 revisions, strictly lowercase. OASST2 keeps publisher Git revision `179dd21fc55192153d94adb0e0ce8f69e222bf75` byte-for-byte in source metadata, every G2 row and sibling admission/license descriptors. No revision remapping or synthetic SHA; all artifact hashes still require nonzero 64-hex SHA-256. Native split and handoff bytes/digests must agree exactly. Global groups are distinct component family IDs; per-source counts are distinct family IDs within that source and can overlap across source families. Savant verifies unique counts per source and global separately, sums only source record/token counts, never falsify group counts. If an admitted source has zero emitted rows, strict handoff refuses rather than omit it or fabricate source counts.

The adjacent `mixed_admission_evidence/` directory contains one canonical global admission provenance record and separate canonical source admission/license evidence descriptors for each source. Descriptors bind explicit owner scope, source artifacts, prior receipt and original publisher revision, reviewed diagnostic report commits and recorded license declaration, not new license permission. For the earlier CC0/CV and UNPC, existing license evidence SHA remains bound to original source receipt. Tatoeba primary downloaded terms (SHA `58a0cd9fc83cec5bce76a6a5cd62e433ac005dde290eaf457ccdf6f80d9466ac`, 88,405 B) and download-format HTML (SHA `5684b088fc7f4713beb4b9f52285c412ceb66b95f9faedf2b8b7638cbf8b0624`, 316,939 B), and OASST publisher README (SHA `52bd472cf3cae04a4b21ecd5316f929741c47d991d4763b041c3a94de072dc31`, 10,606 B) must be present under the fixed names `tatoeba-terms.html`, `tatoeba-downloads.html`, `oasst2-publisher-readme.md` and are byte-verified before admission, rechecked before final commit. Retain originals privately. The source evidence descriptors explicitly reference these files; source receipt hash and license evidence hash in the strict G2 receipt identify the separate canonical provenance evidence files, not a claim of full rights.

In addition to the original DEV exclusion, mix G2 applies Savant's exact benchmark extraction rules from only the four DEV/development holdout files: `benchmark_ksr.js`, `benchmark_predict.js`, `holdout/ksr.json`, `holdout/predict.json`. It extracts only three reviewed pure functions and the word regex from existing trainer source via AST (never imports or executes the trainer), matches the independent checkout function definitions, binds these code/files in owner-reviewed code map, and rejects matching 5grams/full short examples/short lexical runs **before** global family split. The extraction check returned 1,321 5grams and 535 short examples (counts only). Final handoff verifies both train AND validation against the same sets. No closed evaluation accessed. No G4 pack or training run; if user wants to proceed with actual G4, Savant must validate this separate directory and obtain a distinct model-training authorization for its exact bridge/config/source evidence.

## Upstream XCES score synchronization (pending independent review)

The two actual adapter/test files are byte-identical to the narrow UNPC score-only patch `473405fea9c54ef6a2be7c8f2e895ec33ade3bf7`. All other previously reviewed UNPC files remain unchanged; no other branch was merged. This does not authorize actual data processing. Mixed admission must bind the independently reviewed updated UNPC code, completed UNPC G1, updated schema evidence and post-review consent, followed by exact mixed owner scope.

The exact two independently reviewed UNPC parser/test file versions from `dbdfcfcce4871487cb62642d97a0afb3446141f6` are synchronized into this mix worktree; no other upstream branch changes. The real run remains pending exact UNPC completion and separate mixed owner scope.

## Reviewed body-language family quarantine synchronization

Two actual UNPC parser/test files now match `32ca5a4bec2193f60139c35906d1c42daacc9665` byte-for-byte. Independent review and separate owner format consent passed metadata preflight; actual UNPC run remains pending completion. Full exact selected metadata audit found 782 wrong-language families of 3,000; body prescreen quarantines those whole families without backfill, then unchanged strict actual raw parsing. Original OASST2 40-hex publisher revision remains exact under Savant f1097f5. No real mixed run or training; exact completed upstream receipt and separate mix scope gate remain.


## Upstream completion and exact mixed review packet (2026-12-25)

The independently reviewed UNPC actual-format run completed. All 13 pinned outputs independently rehashed, completion SHA-256 b65d1c9be51ded2a85a9682100d36a784c51fd07f52be208dda6e225416bc42d. The UNPC diagnostic selected only 268,555 RU / 272,567 EN train lexical tokens despite 666,299 accepted pre-split rows, with 540,343 whole-component quota exclusions. Known DEV and cross-split audit zero, G3 parser/decoder agreement. This is a scale shortfall, not a 10M-token corpus. Upstream aggregate report: bf2aa29281b632a3317b65066a09117d407e5b80.

Canonical private mixed manifest constructed from this exact completed run, prior Tatoeba CC0/CV, attributed originals and exact OASST2 replay:

- Manifest SHA-256 7b66b08cf53493a207316e055ae8c6dc95a7ed7d3deb40fd5093c35544692106 (1,309 bytes).
- Canonical reviewed-code-map candidate SHA-256 8617d091081bb5d6c42036b3efca2eaaa84ffeb51cc5d6702e12e2d4b0317768 (2,825 bytes), code at 8ba13732f74e52b541887e5d73ed69a2b5303c5e (documentation-only follow-up does not change that map).
- OASST2 publisher revision remains 179dd21fc55192153d94adb0e0ce8f69e222bf75.
- Independent review and exact owner scope still pending. No mixed preflight with fabricated receipt or real G2 execution. No new downloads, old split reuse, G4/weights, publication or production changes.
