# UNPC v1.0 real acquisition and post-acquisition schema gate

2026-12-24 · base `8c1467cc4db3b36622128cb5ec7fe2d55fb3a4b9` · `feature/clean-corpus-large-source-adapter`

## Outcome (not a completed G1–G3 pilot)

The independently accepted original code (88 PASS, 1 platform skip reported by curator) and exact acquisition packet were validated against the private handoff. Only the three approved public OPUS UNPC v1.0 objects were acquired. HTTPS HEAD before/after, ETag, Last-Modified, byte count and whole-file SHA-256 matched; the unchanged original capture command produced a private canonical actual-byte manifest. The owner subsequently approved the exact manifest and reuse of the prior Tatoeba+CV G1 (103,727 accepted pre-split rows). The actual format **differs** from the original reviewed adapter, so acquisition and actual-byte consent are **not** permission to run the revised format. No real UNPC G1/G2/G3, G4, training, morphology, distribution, production replacement or RELEASE_TEST access occurred. No data or private receipts are in Git.

| Approved object | Bytes | SHA-256 of downloaded publisher artifact | ETag |
|---|---:|---|---|
| raw EN ZIP | 1,869,258,967 | `33aaf4f35ee3e600bff2172e4e9bda1665b95b8aad9e84dd3a485ac61aca9b85` | `2f7ed1f39933c7fd82964289bfa3061e` |
| raw RU ZIP | 2,154,666,538 | `1ed7e1d0e4a3b7bf9a3b1cca1893c6eff42d1da9829346ff2f11f123f277f991` | `8e1671b1e5fb18537007275387fc1806` |
| EN–RU XCES alignment gzip | 240,053,736 | `9d758f00c4a4fa86067ba616bc03b3da1c49c9fa7b4b0c7417565b388930e58c` | `6a69228c47fb0d0dec9d6836f637c24d` |
| **Total** | **4,263,979,241** | | |

The immutable candidate packet and scope from the original branch remain unchanged. Primary UN terms and OPUS source/format metadata were captured privately; no new rights conclusion is implied. See [UN corpus](https://www.un.org/dgacm/content/uncorpus), [official research paper](https://aclanthology.org/L16-1561.pdf), and the original candidate packet/report. The raw-format transformation is documented by the [OPUS ingestion Makefile](https://github.com/Helsinki-NLP/OPUS-ingest/blob/6124c59651ab4f1d50ad7514d117f9a02c42c8ad/corpus/UNPC/src/Makefile) and [link-fix script](https://github.com/Helsinki-NLP/OPUS-ingest/blob/6124c59651ab4f1d50ad7514d117f9a02c42c8ad/corpus/UNPC/scripts/fix-doclinks.pl) at immutable revision `6124c59651ab4f1d50ad7514d117f9a02c42c8ad`.

## Why the old parser must not be used

The bounded verified XCES probe (90,112 decoded bytes, 8 groups / 1,500 links) found root `cesAlign` version 1.0, group attributes `fromDoc,toDoc,score`, link attributes `score,type,xtargets`; reference `lang/year/variable-hierarchy.xml.gz`. 0/8 sampled paths satisfy the old fixed path grammar. The two raw ZIPs contain direct `.xml`, not inner gzip; exact mapping adds `UNPC/raw/` and removes **only** the terminal `.gz`. No underscore, path, publication-year or job-number inference is accepted. The verified paired raw TEI header probe (2 pairs; 27,986 EN and 39,603 RU decoded bytes bounded) found `TEI.2/teiHeader/fileDesc/publicationStmt/idno[@type=symbol]` and separate `idno[@type=jobno]`; language metadata `profileDesc/langUsage/language[@ident]`; `text/body/p[@id]/s[@id,@lang]`. The two original symbols matched across EN/RU and both bases matched; folder hierarchy was not the literal bibliographic symbol. This is a bounded schema observation, not universal schema/rights/quality certification.

| ZIP central-only validation | EN | RU |
|---|---:|---:|
| Entries (including directories and sidecars) | 196,488 | 168,538 |
| Directory entries | 37,146 | 30,364 |
| XML members including empty basenames | 159,336 | 138,168 |
| Declared XML bytes | 6,943,725,489 | 9,871,506,953 |
| Total declared uncompressed bytes | 6,943,874,510 | 9,871,655,974 |
| Maximum member bytes | 2,591,979 | 4,635,490 |
| Zero-byte XML entries | 3 | 3 |

Both full central inventories passed the revised `index_zip` validation in 20.44 s on Windows (metadata only; no extraction). No exact/folded name or offsets duplicates, unexpected sidecar, nonregular type or unsupported compression detected. The exact six metadata sidecars per archive are ignored, not consumed as sentences. A referenced empty/invalid member fails closed. Per-language bounded declared XML size caps now 7 GiB EN and 10 GiB RU because the measured RU size exceeds the original 8 GiB cap. Combined ZIP bytes remain in private quarantine; no decompressed corpus is written for the probe.

## Separate adapter, scope and independent review

`unpc_opus_actual.py` uses bounded ZIP64 inspection, safe path grammar, two streaming XCES passes and SQLite scratch; validates header symbols of all referenced documents before ranking whole bibliographic families; preserves exact publisher symbol, derives only documented terminal edition modifiers, rejects unknown/noncanonical/multiple/missing symbols as paired exclusions, stops on mismatched paired base or structurally invalid/unresolved references. Selected XML bodies must revalidate metadata and aligned sentence IDs before emission. Source roots and exact bytes remain pinned. Selected-family restrictions and all existing G2/G3 gates are unchanged: shared dedup including prior, DEV exclusion, privacy filter, split before train-only counts, domain caps 250k conversational + 4.75M formal per language, explicit quota shortfalls and parser diagnostics. An unexpected full-stream schema variant may still stop the run; no fallback or guessed family. Real Q0/Q1/Q2 metrics are **unknown** until reviewed intake succeeds.

The new `large_pilot_actual.py` is additive; the 17 original reviewed code files and original admission/capture remain byte-identical. New gate requires all original private pins plus **independent** post-acquisition actual-layout review and a separate **post-review** owner format-processing consent. The review must bind canonical private schema evidence to exact captured manifest and all three artifact hashes, original and new code map, review commit, receipt hashes and chronology. Its decision must be `independently-reviewed-unpc-actual-schema-after-acquisition`. Owner format decision must be `owner-approved-unpc-actual-format-processing-after-review`, after review; no code issues either receipt. Both bind `opus-unpc-raw-xml-xces-actual-path-symbol-v2` and prohibit model training, morphology, distribution, production replacement, G4 and external publication. Exact schemas: `REVIEW_FIELDS`, `EVIDENCE_FIELDS`, `FORMAT_FIELDS` in the new wrapper. All receipts, schema evidence and manifests remain outside Git.

Windows focused regression: `python -B -m unittest -v test_unpc_opus_actual test_large_pilot_actual` 10 PASS, no skips (5 parser + 5 metadata-gate tests). This is targeted change verification, not a rerun of prior full synthetic audit. Original metadata-only admission verified with genuine owner actual-byte approval; no authorization for revised format inferred. New independent Linux/Windows review and real full-stream compatibility remain pending.

## Exact next step (private storage, after independent review)

From `research/clean-corpus-native`, with absolute private paths and genuine canonical SHA pins:

```text
python -B large_pilot_actual.py preflight --mode real-unpc-large-pilot --manifest MANIFEST --prior PRIOR --review ORIGINAL_REVIEW --review-sha PIN --acquisition ACQUISITION_CONSENT --acquisition-sha PIN --authorization OWNER_ACTUAL_BYTES --authorization-sha PIN --schema-review INDEPENDENT_POST_ACQUISITION_REVIEW --schema-review-sha PIN --schema-evidence METADATA_ONLY_SCHEMA_EVIDENCE --schema-evidence-sha PIN --format-consent OWNER_POST_REVIEW_CONSENT --format-consent-sha PIN
```

Only after successful metadata preflight, curator review and owner post-review approval, repeat the same args with `run` and `--output NEW_PRIVATE_OUTPUT` (fresh private sibling directory, no Git). Recheck free space, RAM/CPU and no concurrent heavy model runs. Completion requires receipt-chain integrity, actual shortfalls, split checks and T9NG parser result. A failure is not a partial reusable completed run. On success, prepare private compact train/validation and authorization-safe aggregate receipts for the G4 curator; **no training**. If any new schema mismatch is observed, stop and require a further reviewed change. No replacement, publication, source expansion or release decision is implied.


## Follow-up: full XCES score metadata and narrow validator fix (2026-12-24)

Independent reviewer subsequently reported 98 PASS / 1 platform skip and supplied the actual-schema review for `457902a`; owner separately approved actual-format processing, metadata preflight passed. The exact authorized run stopped fail-closed in G1 at `unknown XCES alignment link` (prior pre-split bytes copied, no complete G1 receipt; no reusable output). A controlled same-code retry confirmed the same reason. No G2/G3 result, model training, production replacement or redownload.

One complete bounded **metadata-only** scan of the existing verified XCES member (SHA-256 `9d758f00c4a4fa86067ba616bc03b3da1c49c9fa7b4b0c7417565b388930e58c`), 1,709,462,751 decoded bytes in 242.6 s:

| Observation | Value |
|---|---:|
| `linkGrp` | 135,690 |
| `link` | 28,697,018 |
| Link score min/max | 0 / 1.00024 |
| Link scores > 1 | 3,048 |
| Group score min/max (present) | 0 / 1 |
| Group score absent (exactly fromDoc,toDoc only) | 18 |
| Other unexpected link/group attribute sets | 0 |
| Negative/non-finite/nonnumeric scores | 0 |
| Invalid within-link separator/type/count/both-empty/duplicate/oversize | 0 |

Exact above-one link counts: `1.00001` 1691; `1.00002` 933; `1.00003` 290; `1.00006` 98; `1.00012` 30; `1.00024` 6. No document text or IDs emitted. This validates these metadata properties of the entire alignment only; raw TEI and cross-link references remain subject to the existing real intake checks.

Narrow change: link scores remain mandatory, numeric lexical grammar/length and exact finite nonnegative range now 0..1.00024 (Decimal comparison prevents rounding just-above-bound values into the admitted range); group score is optional exactly for `{fromDoc,toDoc}`, when present strictly 0..1. All other attributes, ID/reference checks, document family logic, selection, privacy, dedup and existing resource limits are unchanged. Scores are metadata validation only, not weights or filtering/ranking thresholds; no clamping or value rewriting.

Windows targeted tests: 11 PASS (new accepted max/absent group, rejected missing link score, just-over-max, nonfinite/negative and invalid group scores; prior ten tests unchanged). The new parser byte hash is `338adf3b818564e81480d9c3c531f584838c3afb6dae3a2fd39f437fbac85b69`. Updated canonical full-XCES evidence and existing manifest/authorization/review receipts are private. **A new independent review pin binding this code and new evidence, and separate owner post-review consent, are required before retrying G1**. No general audit or corpus re-download is needed. Keep all prior failed outputs private and never reuse them as completed G1.


## Follow-up: full paired TEI header metadata and conservative pair quarantine (2026-12-24)

The independent score review and separate owner consent for `473405f` passed preflight; first complete XCES pass validated all 135,690 links groups. G1 fail-closed on a later TEI header language disagreement; no complete G1, G2 or G3, no reusable intermediate output. Exact same downloaded archive hashes; no new acquisition.

A metadata-only scan of all 135,690 XCES-referenced pairs (271,380 headers) found:

| Observation | RU | EN |
|---|---:|---:|
| Header language conflict with archive | 1,606 | 175 |
| Canonical publication symbol | 127,140 | 127,140 |
| Noncanonical publication symbol | 8,548 | 8,548 |
| Malformed XML header | 2 | 2 |
| Other security/format exceptions | 0 | 0 |
| Bounded header read-ahead bytes | 4,737,361,746 | 3,790,572,717 |

All four malformed headers (two linked pairs) had Expat code 4 (invalid token), independently confirmed. No empty language sets; conflicting language sets are nonempty. Across pairs: 125,465 eligible matching canonical symbols; 10,225 rejected union, including 8,547 noncanonical symbol reason, 1,705 language disagreement reason and 2 invalid XML pairs (reasons overlap, do not sum). Zero contradictory canonical symbols among eligible pairs. This is header metadata only, not assurance of valid selected raw sentence bodies, language accuracy, rights or quality. No publisher IDs, source excerpts or private receipts in Git.

The narrow patch only quarantines a whole paired document **before** family selection when the header language metadata disagrees or the header-only XML parser encounters the specifically observed invalid-token code before header completion. The full selected raw parser retains strict header language and sentence ID/language/structure validation. Unknown XML errors, unsafe DTD/entity/processing instructions, ZIP/XCES structure/integrity/limits, mismatched authoritative base symbols and duplicate/unresolved IDs remain fatal. No wrong language, broken header or guessed family is admitted. A unique `metadata_rejected_pairs_total` supplements per-reason counts. Existing privacy, language normalization, dedup, DEV, split, family, score and token limits unchanged.

Windows: 13/13 targeted regressions PASS, including pair exclusions, still-fatal raw header mismatch, other XML syntax errors and internal DTD. Updated parser SHA-256 `f7de3d9a5a34edf83b7c7a7a39e3dfe882f1821356704bb9b2795848407f8b32`. New full-header canonical evidence and original exact manifest/authorization are private. Independent review and separate post-review owner format consent are required before retrying; no redownload, G4 or model training.


## Follow-up: selected-body language metadata and whole-family quarantine (2026-12-25)

Independent TEI review and separate owner format consent for `dbdfcfc` passed preflight. Both XCES passes, all 271,380 TEI headers and exact family ranking passed; 108,364 eligible families, 3,000 selected. Strict full text reader then refused G1 on `raw sentence needs exact publisher ID/language`. No complete G1, no G2/G3/quality result and no reusable partial output. Source artifacts and exact scope remain unchanged.

One targeted selected-body metadata-only scan reconstructed exact 3,000 ranked families / 3,458 linked groups / 6,916 documents, 1,276,482 sentence references (aligned EN 604,919, RU 595,830). It found **only** declared sentence language disagreements:

| Observation | RU | EN |
|---|---:|---:|
| Selected raw sentences | 648,295 | 628,187 |
| Sentence language conflicts | 15,172 | 189 |
| Documents with conflicting language | 856 | 21 |
| Empty sentences (unaligned) | 14 | 31 |

The first offending RU document had 18 sentences, four tagged EN. Every sentence had exactly `{id,lang}`, every paragraph exactly `{id}`; zero missing, invalid or duplicate IDs, unknown hierarchy/attributes, malformed XML, security/limit errors, unresolved XCES refs, or aligned empty sentences. Whole canonical family union requiring quarantine: **782**; retained preselected families: **2,218**. This does not measure final accepted lexical tokens or guarantee full G2/G3 feasibility. No sentence text, publisher IDs or private receipts in this report.

Narrow adaptation adds a metadata-only body prescreen of every original selected document, validating exactly the existing RawDoc hierarchy/ID/header/security/size checks and discarding all sentence characters without retaining them. A present-but-mismatching sentence language is recorded solely as a whole-family rejection. After both language prescreens, deselect that complete canonical family (all versions and both languages), with no backfill or rank changes. The original strict RawDoc materialization remains unchanged in semantics, including exact sentence ID/language, alignment reference and aligned nonempty checks. Missing/extra attributes, duplicate/unknown IDs, DTD/entities, malformed XML, unknown structure, limits and all other source/format errors remain fatal. Same archive and selection seed; original preselected and retained family counts reported separately, and raw language-prescreen counts recorded. No text or fallback output from a quarantined family. Candidate shortfalls remain explicit.

Windows 14/14 targeted tests PASS. New test verifies whole-family exclusion across language and edition variants, no replacement by a previously unselected family, strictly fatal unknown sentence attributes and unchanged actual RawDoc language gate. Parser SHA-256 `d905415b1e76f451f9b1df2e062bd5be7d00a3ed0b8dad93b10b17478031ee4b`. New evidence and original authorization are private; fresh independent review and post-review owner format consent required before retry. No download, training, publication or replacement.


## Completed real diagnostic (2026-12-25)

The exact already-acquired artifacts were processed under independently reviewed body parser commit `32ca5a4bec2193f60139c35906d1c42daacc9665` and separate owner processing consent. From 00:49 to 01:38 local (UTC+03), all G1/G2/G3 stages and the quality receipt completed on Windows CPython 3.14.3. The completion marker is state `complete`, SHA-256 `b65d1c9be51ded2a85a9682100d36a784c51fd07f52be208dda6e225416bc42d`. All 13 listed output artifacts independently rehashed with matching byte counts and SHA-256. No redownload, training or production replacement.

| Metric | Actual |
|---|---:|
| G1 total input / accepted / rejected | 830,793 / 666,299 / 164,494 |
| UNPC alone input / accepted / rejected | 720,034 / 562,572 / 157,462 |
| UNPC eligible lexical tokens pre-G2 RU / EN | 5,694,182 / 7,118,626 |
| Prior accepted CC0/CV rows reused | 103,727 |
| G2 normalized records | 666,000 |
| DEV 5-gram excluded records | 299 |
| Dedup dropped records / lexical tokens | 49,901 / 478,293 |
| Exact duplicate rows / near union edges | 45,583 / 4,318 |
| Whole-family groups / quota-excluded groups and records | 102,551 / 28,700 / 540,343 |
| Train records / components | 49,846 / 48,214 |
| Train RU / EN / total lexical tokens | 268,555 / 272,567 / 541,122 |
| Validation records / components | 25,910 / 25,637 |
| Validation RU / EN / total lexical tokens | 138,493 / 131,418 / 269,911 |
| Formal train RU / EN | 18,555 / 22,567 |
| Conversational train RU / EN | 250,000 / 250,000 |
| RU / EN shortfall to 5M | 4,731,445 / 4,727,433 |

**Not a successful scale target.** The pipeline completed, but whole-component quotas excluded 540,343 records / 12,580,174 lexical tokens. Only 12 UNPC components contributed train rows. The prior conversational domain cap was exactly filled, but the formal domain was severely underfilled. This is evidence of the impact of indivisible deduplicated components and the quota policy; the receipts alone do not quantify the largest component. Do not truncate families or weaken near dedup to manufacture quota fulfillment. The separately scoped mixed adapter will construct a new split from all admitted pre-split rows; no reuse of these diagnostic split files. It may also underfill, and must report its actual results.

Cross-split family, declared family, scoped document and normalized exact overlap all zero; known DEV exact and 5-gram train overlap zero. This is not semantic decontamination or comprehensive privacy/rights certification. G3 complete: 3,160 T9NG vocabulary words, 5,170 bigram entries, 2,631 trigram entries, zero VO entries (no approved POS dependency). Production JS parser and independent decoder agree; quality status diagnostic-only, no production baseline or quality claim.

Aggregate evidence pins (all private files outside Git):

| Receipt/artifact | SHA-256 |
|---|---|
| G1 receipt | ef617152f6522c9d1bedb4eed7e65f6904d0b6e57e076046761e199cbc1ae703 |
| G1 intake | 426ddfb4479f46a26095bd3796a240db62b65427841b243965f4d7b3fec72fa3 |
| G2 receipt | b6526377478c954378381b70251666522959f3bee6504ced72acdd14393e4791 |
| Train | dd31bad67860f3dfed8db92f460cd30a57ab10459bca6d2ad8a0ed2916d7763b |
| Validation | afdcb10b12042fe1772b7c549cae7a2dfb61f32a66ac58d1faa430a6293120fe |
| G3 receipt | 358333faa41d299a134d7859d5520173e61561dd97e07afe6c09482e9ee894ed |
| T9NG gzip | 38ca58753a4923000ad132aff95f4d484d4cdc781105ccf3821d02ab2d35842e |
| Q0/Q1/Q2 | 21aef0fb32d7426ff8c276b08e897197dd21c4c780277df8096c7c2943edcf99 |

Real private intake and diagnostic G2/G3 complete, but scale shortfall remains open. No G4, production, distribution, model training, morphology, or release decision.
