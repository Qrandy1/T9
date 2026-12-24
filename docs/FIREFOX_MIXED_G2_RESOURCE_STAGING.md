# Firefox v1.0 — mixed G2 resource intake and one frozen local stage

**24.12.2026 · NO-GO, code and linked synthetic tests only.** Base [`f90d22b`](https://github.com/Qrandy1/T9/commit/f90d22b981f5322612c38120b41d259c6d617b82); branch `feature/dot-firefox-mixed-g2-resource-staging`. Runtime, E4/C1, protective-slang-only guard, cache fingerprint rules, manifest, version 1.0.0, all production resources/weights, training code, strict rights gate, closed tests and quality thresholds remain unchanged. No raw corpus, train/validation, private handoff, model or actual new resource bytes were supplied to this worktree. No corpus downloads, training, real staging, ablation rerun, benchmarks, browser run or release packaging. This is a practical intake path for the forthcoming independently supplied exact artifacts.

## Exact upstream evidence and scope

- [Conversation-only mixed G2 reserve `9d3faae6`](https://github.com/Qrandy1/T9/blob/9d3faae6a375ee487de2b5c81d8d3f277d004b0c/docs/CLEAN_CORPUS_CONVERSATION_RESERVE.md): published actual aggregate **1,000,000 RU +1,000,000 EN** train lexical tokens, 255,860 records /252,106 distinct global families; validation 939,504 lexical tokens /118,766 records /116,793 families. Source counts train: Common Voice RU210,977; OASST2 RU21,582 EN120,028; Tatoeba attributed RU674,213 EN617,116; CC0 RU93,228 EN262,856; UNPC not read. Report states exact/near family checks and zero checked cross-split/DEV-development holdout overlaps. Strict mixed receipt SHA `e50fa3bbb535d1b606f58a34571f9d07a60b8f3f2d439afd7f8c096cfd6ab05a`, train SHA `506e555ef671ef33436aa68cb8a9bf33ffb13f7d523b45dd036835c1ff19a042`, declared validation SHA `df19c43c1569820026397d6f238683effc3d32e00c0461bd825bc708b6d84b8b`, distinct underlying native G2 receipt `663b516c72db7cd7115005e50f3d56d1168f8edd67ac60081e5196e5b26675de`, manifest `9b0c98eee059da78773e73aaa9d4988904de326e8d9b78201c4bcb7c7d388c4a`, separate owner scope `6bccb1e533fe161a4ad35a4b38fdcf3645717ea0892e3a7de15b9c849fc210a9`. The private handoff archive is **not attached here**, its published SHA/size is not a substitute for receipt bytes. Savant independent validator PASS and curator actual dictionary counts RU450,000/EN110,641, observed RU80,646/EN30,276 are reported by owner, not independently rerun on this branch. T9RM and final evaluation pending; no invented `G3` receipt.
- [`01d08747` train-only dictionary builder](https://github.com/Qrandy1/T9/blob/01d08747c8e35773733216f6d53120091b0f005c/docs/FIREFOX_TRAIN_ONLY_DICTIONARIES.md) exact SCOWL/OpenCorpora/DAWG tool source pins, not FrequencyWords or legacy. [`7ec4994` T9RM from clean dictionary](https://github.com/Qrandy1/T9/blob/7ec4994bb756019f3516fb402a4271e85e400a9c/docs/FIREFOX_TRAIN_ONLY_MORPHOLOGY.md) exact linked actual dictionary receipt, source pins and separate morphology-only scope. Published earlier synthetic T9RM smoke is not actual reserve morphology quality.
- [`12e3631` post-G2 RU VO](https://github.com/Qrandy1/T9/blob/12e363179192b9dedc6a466e0a6efcc785ed799d/docs/CLEAN_CORPUS_POST_G2_VO_REAL_ADMISSION_REPORT.md): actual G2-compatible producer contract, separate specific train-only RU POS scope, shared bi/tri selection and paired `without_vo`, `with_vo` receipts; report synthetic integration only. G2 receipt plus source evidence is sufficient for direct starters/modern: **do not create a fake native G3 or require VO to be complete**. For a replacement T9NG, selected real profile receipt + actual post-G2 root and admission must be supplied; no old VO or language fallback.
- [`f1097f5` G4 bridge/export](https://github.com/Qrandy1/T9/blob/f1097f5fbb4480aab87ddbefb8bafa559aadaa98/research/training/G2_TO_G4_CONTRACT.md): separate actual adapter/training/owner auth and model export schema. The actual `training_receipt.json` has no checkpoint file SHA; it records checkpoint family verified and identity. The intake validates actual supplied output, full config/vocab/corpus/owner training-only binding, not a fictional checkpoint hash, numerical parity proof, publisher rights or actual training claim. No new resource approval inferred from the source code.

## Direct strict mixed G2 → starters and independent modern

`mixed_g2_lexical_contract.py` accepts exact 15-field canonical `mixed-approved-clean-corpus-v1`, `t9-mixed-g2-v1` policy; validates true distinct source/revision, 40 or64 lowercase hex without padding/remapping/artifact substitution, per-source admitted artifact SHA list, every source license/admission receipt separate. Global distinct family count is independently verified, may be lower than sum per source; separately match rows and RU/EN lexical counts and actual artifact usage while streaming only verified **train.jsonl**. Input bytes copied and hash/count checked, no validation or DEV/holdout reads; source metadata chain links declared independent external audit, not a re-execution of that audit. Reserve exact four source families no UNPC and exact admission root/sidecars; supported future generic `G2-admission-evidence` from `mixed_contract.py` only if original publisher revision is preserved exactly (older 40→64 mapping refused), actual per-family evidence and separate pins. Local derivative review is distinct from G2 admission; placeholder/real-vs-synthetic or rights escalation refused. Existing native G2/G3 route unchanged and still requires genuine G3 receipt.

Starter wrapper calls the same pre-existing ranking implementation (factored `build_verified_train`, no duplicate ranking or thresholds). `g3Required:false`, `splitEvidence:PINNED_MIXED_G2_ADMISSION_CHAIN_TRAIN_ONLY_NO_G3`, no `g3ReceiptSha256`; direct receipt binds actual source coverage/family reconciliation/admission and distinct review. Raw counts/independent family support for modern reuse exact verified train copy and actual curator train-only base receipt and separate dictionary diagnostic scope; absent-base only including RU fold, minimum3 global families, 10,000 cap per language, raw int32 counts, no FrequencyWords and no count-derived slang. Existing lexical builder excludes protective labels from modern additions. The recognized mixed producer layouts have one source entry per source family; other future multiple-same-family layouts fail closed pending support. Actual modern absent forms not generated here; no rerunning failed previous slang diagnostic (1/53+20/184 FP) or adding DEV terms.

Once exact approved handoff exists, the fixed reserve pins are known; `<REVIEWED_...>` below are required separately verified actual hashes supplied with evidence, **never replace a missing pin with zeros or guessed values**. `admission_receipt.json` + every actual `source_family.license.json` / `source_family.admission.json` in exact external evidence directory. `--mixed-review`/`--scope` canonical new derivative review with exact `purpose`, `policy`, G2 receipt/train/source/config/admission/owner scope and local-only flags per `verify_derivative_review`; do not pass G3 flags for this mixed route.

```bash
python -B scripts/build_verified_starter_json.py \
  --train /external/g2/train.jsonl --g2-receipt /external/g2/process_receipt.json \
  --g2-sha256 e50fa3bbb535d1b606f58a34571f9d07a60b8f3f2d439afd7f8c096cfd6ab05a \
  --mixed-evidence-dir /external/g2-evidence --mixed-admission-sha256 <REVIEWED_ADMISSION_SHA256> \
  --mixed-scope-sha256 6bccb1e533fe161a4ad35a4b38fdcf3645717ea0892e3a7de15b9c849fc210a9 \
  --mixed-review /external/starter-scope.json --mixed-review-sha256 <REVIEWED_STARTER_SCOPE_SHA256> \
  --out /external/new-starters

python -B scripts/compile_train_modern_counts.py \
  --train /external/g2/train.jsonl --g2-receipt /external/g2/process_receipt.json \
  --g2-sha256 e50fa3bbb535d1b606f58a34571f9d07a60b8f3f2d439afd7f8c096cfd6ab05a \
  --mixed-evidence-dir /external/g2-evidence --mixed-admission-sha256 <REVIEWED_ADMISSION_SHA256> \
  --mixed-scope-sha256 6bccb1e533fe161a4ad35a4b38fdcf3645717ea0892e3a7de15b9c849fc210a9 \
  --dictionary-receipt /external/dictionary/dictionary_receipt.json --dictionary-sha256 <REVIEWED_DICT_RECEIPT_SHA256> \
  --dictionary-scope /external/dictionary-scope.json --dictionary-scope-sha256 <REVIEWED_DICT_SCOPE_SHA256> \
  --base-ru /external/dictionary/ru_dict.txt.gz --base-en /external/dictionary/en_dict.txt.gz \
  --scope /external/modern-scope.json --scope-sha256 <REVIEWED_MODERN_SCOPE_SHA256> --out /external/new-modern-inputs
```

Modern compiler emits exact absent counts `sources/modern-*.jsonl`, source receipts and `COMPILER_RECEIPT.json`; feed actual descriptors into existing `build_clean_lexical_json.py` with exact two new dictionary input receipts and separately reviewed protective label receipt if used. Do not copy previous Git positive resources. Scope for actual dictionary, morphology, post-G2 VO and G4 is distinct; source declarations/NOTICE decisions remain open.

## One intake command for actual receipts (then separate pinned staging)

Maintain exact external directory with only `data/<replacement resource>` and canonical private JSON sidecar paths `receipts/<name>.json`. Put the reviewed nine-row v2 plan in a **separate** outside-Git directory, same exact `{schemaVersion:2,scope:"LOCAL_STAGING_NO_GO",base:{commit,tree},legalReleaseAuthority:"NONE",resources:{...}}` as previous stage. For each new resource `disposition:"replace-local-test-only"`, `rights:"OPERATOR_REVIEWED_REPLACEMENT_PREFLIGHT"` and lineage `{kind:"receipt-bound",receiptType,receiptPath,receipt:{bytes,sha256},evidence:{role:{path,bytes,sha256},...}}`. `evidence` carries actual independently supplied private files; all sizes/SHA verified and exact allowlist. Same JSON sidecar may be referenced by multiple rows only when byte identity matches. Retained old resource must be `retain-disputed-ab-only` / `DISPUTED`, exact base comparator lineage in mixed stage. No no-op replacement or relabelled old bytes. No legacy/hypothetical receipt type accepted for new mixed linked artifacts. Source-SHA/receipt acceptance alone is not model/quality/right authorization.

| Resource | `receiptType` and actual main receipt | Exact evidence roles (path names operator chooses, all canonical `receipts/*.json`) |
|---|---|---|
| `ru_dict.txt.gz`, `en_dict.txt.gz` | `train-only-dictionary-v1`: same curator `dictionary_receipt.json` for pair | `g2` actual canonical `process_receipt.json`, `scope` actual dictionary-specific admission (synthetic mode only `g2`). Exact four lexical pins, code/rule hashes, no FrequencyWords/legacy/validation, actual counts/caps. |
| `ru_morph.bin.gz` | `train-only-morphology-v1`: actual `morphology_receipt.json` from 7ec4994 | `scope` actual morphology admission (synthetic mode empty); must link to staged train-only RU dictionary receipt and exact bytes+same G2. Verify five tool pins, gzip/raw digest, T9RM header counts and actual runtime parser. |
| `bigrams.json`, `starter_trigrams.json` | `verified-starter-v1`: direct mixed actual wrapper `lineage.json` with `g3Required:false` | Same receipt both; `g2`, `review` exact starter scope, `admission` exact mixed admission root. Verify source/global family and actual artifact usage. |
| `modern_dict.json` | `verified-lexical-json-v1`: actual lexical builder `RECEIPT.json` | `g2`, `modernCompiler` actual direct mixed `COMPILER_RECEIPT.json`, `modernScope` exact independent review. Must bind same new dictionary pair and G2; actual count source descriptors exactly match lexical input hashes. Empty canonical `{}` only explicitly format-only, not quality accepted. |
| `slang_dict.json` | `verified-lexical-json-v1`: actual separately admitted protective labels via existing lexical producer | No mixed source sidecars; label provenance is independent, not inferred from frequencies. Previous approved diagnostic did not restore FP; do not claim accepted release or repeat ablation. |
| `ngrams.bin.gz` | `post-g2-vo-v1`: chosen actual `with_vo/ngram_receipt.json` or `without_vo/ngram_receipt.json` | `g2`, `postG2` actual paired root `post_g2_receipt.json`, `scope` exact independent RU POS/VO scope. Actual selected profile bytes/hash, matching root receipt and no old VO, shared bi/tri evidence and source counts plus actual T9NG parser counts. |
| `neural_lm.bin.gz` | `g4-training-export-v1`: actual `training_receipt.json` from G4 bridge `f1097f5`, not hypothetical hand-made `actual-model-export-v1` | `g2`, `config` actual raw config bytes, `vocab` actual bridge `vocab.json`, `manifest` actual `neural_lm.bin.gz.manifest.json`, `parity` actual `parity_probe.json`. Embedded bridge and owner auth canonical hashes, training-only scope, architecture/config/corpus/source IDs/actual selected counts, output files, raw T9NL header+ordered vocabulary SHA. Actual engine parser later; parity sidecar consistency is not execution of numerical parity. |

Every linked mixed replacement must bind **one exact G2 SHA and the same exact train/validation digests**. This links chosen VO/G3 and G4 via shared G2; their different vocabularies are intentional (N-gram vs neural), not fabricated as identical order; G4 independently verifies actual vocabulary order and actual export. No fake native G3 dependency in G4 or direct wrappers. Receipt-only G4 lacks a checkpoint file SHA; if a later gate needs checkpoint/export replay evidence it must be genuinely supplied, not inferred. Artifact acceptance here does not permit actual training or distribute weights. Retained disputed A/B resources can be used solely for diagnostic, never strict publication.

**One exact acceptance/preflight command** after filling actual plan/sidecars and independently pinning its SHA (acceptance creates a new external manifest, not an XPI):

```bash
python -B scripts/stage_firefox_resources.py manifest \
  --source /clean/t9 --input-dir /external/mixed-input \
  --plan /external/reviewed-nine-resource-plan.json --plan-sha256 <REVIEWED_PLAN_SHA256> \
  --commit <EXACT_CLEAN_COMMIT> --tree <EXACT_CLEAN_TREE> \
  --output /external/new-mixed-manifest.json
```

Expected status `NO_GO_MANIFEST_REVIEW_REQUIRED`, nine exact rows, new manifest SHA. It verifies actual external bytes and all producer evidence before any staging. **Only after independent verification/pin of that generated manifest**, use existing unchanged local stage gate:

```bash
python -B scripts/stage_firefox_resources.py \
  --source /clean/t9 --input-dir /external/mixed-input \
  --manifest /external/new-mixed-manifest.json --manifest-sha256 <SEPARATELY_REVIEWED_MANIFEST_SHA256> \
  --commit <EXACT_CLEAN_COMMIT> --tree <EXACT_CLEAN_TREE> --output /external/new-private-stage
```

Exact clean base, offline locked npm with lifecycle scripts disabled, build/resource fingerprint deterministic, engine parser and 26/26 exact package allowlist; output unpacked local stage only `NO_GO_LOCAL_RESOURCE_STAGING_ONLY`. Receipt sidecars never included in runtime/source package. Parser actual count checks follow the producer receipt, no rights or publisher bypass.

## Verified in this task and remaining

Direct mixed tests17/17 including reserve and generic strict source-revision-preserving fixtures, actual synthetic starter + modern compiler runs, exact family overlap/artifact counts, no fake native G3; native starter14/14 and modern8/8; prior unified manifest14/14 and stage11/11 regressions unchanged. Independent new stage tests32/32 including **all nine** synthetic replacement lineage from one exact mixed G2, actual synthetic lexical/starter output receipts, metadata-shaped synthetic VO/G4 envelope, negative source/scope/bytes/counts/owner/vocab-order/cross-resource cases. No parser-accepted actual model was manufactured; normal stage still requires actual dataset/model bytes and runtime parser. No raw private user/corpus/receipt copied. Existing strict rights gate remains NO-GO, unchanged. No actual reserve receipt, actual clean dictionary data or morphology/model export supplied here, so no attempt to stage actual candidate or evaluate quality.

When actual authorized G2 + exact new base and producer receipts arrive, generate independent starters/modern once, select actual VO/G4/morph artifacts with their separate scopes, prepare one frozen nine-resource candidate. Run the existing correction/FP, morphology, Predict/KSR, parity, parser, fingerprint, packaging/smoke gates **once** on that frozen candidate, no repeat isolated slang ablation, no failure tuning. P0-04/17 rights decisions, notices, actual clean resources, residual FP/latency/quality and AMO remain open.
