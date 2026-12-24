# Firefox v1.0 — clean slang source and independent modern augmentation

**24.12.2026 · NO-GO / source review and local synthetic preparation.** Base [`4dde88e`](https://github.com/Qrandy1/T9/commit/4dde88e04c5bb96fc1ec63686fbb4e52708f0624); branch `feature/dot-firefox-clean-slang-source`. Goal: restore protection against unintended replacements without copying disputed overlays, learning from DEV cases or adding suggested offensive words from a protection list. Data in Git, Firefox 1.0 manifest, thresholds, training/exporter and strict rights checker/lock remain unchanged. The previous empty-overlay ablation is not repeated; no real source-derived candidate or correction/FP benchmark before separate exact operator approval.

## Prior evidence and safety fix

[Previous measured private stage](FIREFOX_CLEAN_JSON_RESOURCES.md): empty modern alone preserved 121/121 hard corrections but produced 5/184 hard FP; empty modern+slang got 112/112 +121/121, but 1/53 sentence FP and 20/184 hard FP. This incremental effect is conditional on empty modern; native quality recovery needs both independent sources. Historical Predict latency gate remains open (5.043 ms > 5 ms). No lowering thresholds or per-example tuning.

`git grep` tracked exact/normalized slang sets through loading and consumers. Most paths veto inappropriate correction: fuzzy/query, morphology, layout and joins. One actual exception existed: `lookupRuTranslitCandidate` can give a slang-only RU form frequency 4000, and automatic `maybeAppendQueryTranslit` promoted it to suggestions. Reproduced on an entirely artificial index with a label absent from both lexical dictionaries: before patch it appeared in automatic transliteration suggestions. Narrow fix only automatic query call sets `protectSlang:false`, retaining explicit selected-text transliteration and all correction-veto logic. No changes to `05b_fuzzy_layout.js`, weights or data. Independent reviewer verified sole automatic translit caller, including recursion, and other slang-set references are guards; the claim is **no new recommendation solely from the protective list**, not a universal offensive-language filter for words already independently present in base/model/user resources.

Synthetic `node --test tests/test_protective_slang_no_promotion.js` 3/3 PASS: novel RU label absent auto candidates/correction outputs, synthetic nearby correction remains when label absent and vetoed when present, disabled protection with matching setting restores correction, explicit selected-text conversion preserved, common dictionary transliteration unaffected. `node build.js firefox`, `node build.js check` PASS; 26/26 exact package allowlist, inventory SHA `6332c3e33324494a5c3c382bd71d138f8a89ee7d6c96abe7e9033d9290dac027`, fingerprint `0d69ecb788b664d55be4655e7f1503ec1507c6ed39a47f69fc2fcce84703dd9f` (only code/header, no resource data changes). First offline npm ci failed cold cache, exact public lockfile dependencies installed with lifecycle scripts disabled, build/test actual PASS. Strict provenance integrity checked12/12 zero issues, rights17 open exit1.

## Official source scope

- English Wiktionary focused direct categories: Russian/English `internet slang`, `text messaging slang`, `internet laughter slang`, namespace 0 page members. Broad `Russian slang` / `English slang` category trees mix professions, groups, derogatory labels, historical and regional senses, phrases and homographs: diagnostic scope only. No recursive crawl, article texts, full dumps, definitions, examples, comments, usernames or IP addresses.
- [MediaWiki categorymembers API](https://www.mediawiki.org/wiki/API:Categorymembers), [revision metadata API](https://www.mediawiki.org/wiki/API:Revisions), [API etiquette](https://www.mediawiki.org/wiki/API:Etiquette). Category memberships are sense-level metadata and mutable associations, not proof every meaning of a title is slang or that a title is fit for a protection list. Page/revision identity and direct membership alone do not eliminate ambiguity or rights exceptions. Restrict local compiler to explicit separately reviewed exact page/revision/language decisions; exclude uncertain homographs, disambiguation/redirects, mixed script, multiword, unsupported categories and partial/inconsistent metadata. No label from frequencies.
- [Wikimedia Terms of Use §7](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use/en#7._Licensing_of_Content) and [Wiktionary:Copyrights](https://en.wiktionary.org/wiki/Wiktionary:Copyrights): ordinary contributions are CC BY-SA 4.0 with GFDL parallel licensing where applicable; imported materials and exceptions can differ. Proposed path only CC BY-SA 4.0 for applicable contributions; actual source/revision, attribution through page/history links, applicable license, modification notice and ShareAlike for adaptation; preserve copyright/other notices. Metadata/category label is **not** per-entry rights clearance. Need separate owner review of exact snapshot, its scope and terms before real candidate generation. Do not treat source admission as release approval.

## Curator dictionary frequency path

Exact source/test/report from [`01d08747`](https://github.com/Qrandy1/T9/commit/01d08747c8e35773733216f6d53120091b0f005c): [train-only dictionary builder](../scripts/build_train_only_dictionaries.py), [report](FIREFOX_TRAIN_ONLY_DICTIONARIES.md), tests 9/9 actual synthetic rerun. Pinned SCOWL/OpenCorpora/DAWG inputs and actual verified G2 train-only counts with specified normalization to 100M volume; caps RU450k/EN120k, no FrequencyWords, no disputed dictionary/overlay or validation/train leak, no threshold changes. Source-specific rights/NOTICE remain unresolved. No actual train-only dictionary generated here. Separate modern augmentation must accept only absent-base forms with exact observed counts and independent document-family support from approved G2 train, not inferred modern/slang labels or DEV-driven selected words.


## Actually observed bounded snapshot (not classified data)

Official API 2026-12-24 20:43–20:45 UTC; **38** serial HTTP 200 responses, raw and canonical SHA independently verified, 1.1s minimum delay, maxlag5, cap65 requests, exact scope and no redirects/retries or recursive expansion. 1044 category membership rows (844 focused +200 broad diagnostic), 980 unique page IDs and 980 current revision metadata records; 786 unique focused pages, 55 in multiple focused categories; no RU+EN overlap in the scoped categories, no observed title mismatch, incomplete revision/category, membership mismatch, redirect or disambiguation rows. These counts describe metadata consistency only. Category membership can change via templates independently of entry revision, and sorted first tranche is not statistically representative.

| Direct category | Collected / category page count | Status |
|---|---:|---|
| Russian internet slang | 178/178 | complete direct |
| Russian text messaging slang | 12/12 | complete direct |
| Russian internet laughter slang | 3/3 | complete direct |
| English internet slang | 300/3827 | truncated |
| English text messaging slang | 300/655 | truncated |
| English internet laughter slang | 51/51 | complete direct |
| Russian slang | 100/1060 +10/10 direct subcategory metadata | broad diagnostic excluded |
| English slang | 100/19869 +23/23 direct subcategory metadata | broad diagnostic excluded |

Exact SHA-256: scope `cfb0d2a3ff5178c2ef56b9d1bf2f8887d524bd8fa16982283f7f7a211dc663f8`; canonical source snapshot `196454227e30c19d0074fe875f37768d575a809f978593bc485f8a146bad2029`; direct subcategory metadata `c9ba44e1696bb30c69ce270ce89770eeef24a4ca4108cd0aa3ce8e19215ab447`; original private source receipt `e9a27bb9e1504b923347a42b5bfc67757ec2d168e79691926eaa519e68fb6d17`. [Public hash/count-only source receipt](../research/firefox-clean-slang-source/sanitized_source_receipt.json) SHA `c70e6907acfd69a4d5e77e909963644aeedf22c483605b4f722e98656a52f8a9` includes all 38 response raw/canonical hashes and times, not raw title/pageID list. Previous executed collector SHA `227ed93ab06bac1dfe5dd7617d71a47d15d584a901289dde615c516a8ebcfd8c`. [Reproduction script](../research/firefox-clean-slang-source/collect_category_metadata_repro.py) SHA `89fd0ba123e910a377ba7fc56fe4a2664ae0f78e28dd2657600c82f7bcd6333d` differs only in suppressing category page IDs from stdout; live snapshot is time-dependent, reproducibility means bounded acquisition and verifying contemporaneous recorded bytes, not a future live refetch matching old hashes. [Collector synthetic tests](../research/firefox-clean-slang-source/test_collect_category_metadata.py) 6/6 PASS; no second live fetch.

Scope approval requested separately for exact snapshot six narrow categories, private research only, no broad diagnostic terms, no whole article text, no distribution/training and no rights release. Do not treat 786 metadata-consistent pages as 786 accepted labels. Actual conservative decisions must be pinned for the page ID/revision/language and trace to attributable category metadata. If ambiguity cannot be resolved from the allowed evidence, exclude; missing labels/inflected forms and absence of independent modern augmentations can explain potential remaining FP, not grounds for case-specific additions.

## One fixed future correction run

After explicit source admission, derive protective-only labels with actual receipts outside Git, build lexical JSON with existing verified producer, use unified staging manifest v2. Freeze the same authorized prior B data (private RU/EN/T9RM, canonical empty modern, old bigrams/starter/NG/NL explicitly disputed A/B only); only slang replacement and the necessary automatic-translit safety code/header may differ. New train-only dictionaries/modern additions are separate future experiments and must not silently change this comparison. [One-shot correction harness](../research/firefox-clean-slang-source/run_private_slang_correction.py) requires separate pinned stage/manifest SHA, verified 26-file package and eight exact prior B resource hashes. Runs only unchanged basic112 and hard121 DEV correction suites, verifies runtime bytes unchanged, exports aggregate lines and exit status; raw logs remain private. Synthetic receipt test 6/6 PASS; **no actual correction run before separate approval**. No Predict/KSR, C2, Firefox/Chromium broad run or sealed test repeated. No false-positive gate changed.

```bash
python -B research/firefox-clean-slang-source/run_private_slang_correction.py \
  --stage /external/verified-v2-stage --stage-sha256 EXACT_REVIEWED_STAGE_SHA256 \
  --manifest-sha256 EXACT_REVIEWED_MANIFEST_SHA256 --output /external/new-diagnostic
```

## Offline source compilers (synthetic verification only)

### Protective labels from pinned metadata

[`compile_wiktionary_slang_labels.py`](../scripts/compile_wiktionary_slang_labels.py) requires independently pinned scope, original collector receipt and separate private exact review manifest. The receipt binds canonical snapshot bytes, the original request provenance, exact category/revision identities and observation times. Actual collector status may not be passed using a synthetic review flag. It rejects broad/redirect/disambiguation/missing/inconsistent/foreign or ambiguous scoped membership, normalized-title collisions and unsupported spellings; only single-script exact lowercase NFC letter-only 2–32 length (Russian `ё` explicitly excluded rather than risking folding ambiguity). A category is only an eligibility condition. The review must identify the exact page ID, revid, category, language, title and revision timestamp, with explicit `protect-only` or `reject` and genuine review evidence. Nonreviewed or ambiguous entries stay out, conflicting decisions fail closed. No frequencies, generated labels, old slang words or article text are read. Private outputs: `sources/slang-*.jsonl` with only `word` and `register:"slang"`, `receipts/slang-*.json` plus `DESCRIPTORS.json`, `COMPILER_RECEIPT.json` and `ATTRIBUTION.jsonl`. Attribution rows bind revision link, category and original title, observed timestamps and response hashes. Keep titles, source rows, raw responses, review/approval and attribution records outside Git for local diagnostic only; final rights/NOTICE review is separate.

```bash
# Once the exact snapshot and private per-page review are explicitly admitted:
python -B scripts/compile_wiktionary_slang_labels.py \
  --snapshot /external/snapshot.jsonl --scope /external/scope.json \
  --scope-sha256 EXACT_SCOPE_SHA256 --collector-receipt /external/receipt.json \
  --collector-sha256 EXACT_COLLECTOR_SHA256 --review /external/review.json \
  --review-sha256 EXACT_REVIEW_SHA256 --out /external/new-protective-inputs
```

The review contract (`POLICY` in the script is exact) is `{schemaVersion:1,scope:"OPERATOR_REVIEWED_LOCAL_TEST_ONLY",purpose:"WIKTIONARY_CATEGORY_PROTECT_ONLY",snapshotSha256,sourceScopeSha256,collectorReceiptSha256,policy,legalReleaseAuthority:"NONE",productionReplacementAllowed:false,distributionAllowed:false,source:{name,revision,license,reviewEvidence},decisions:[...]}`. `source.revision` is exact snapshot SHA; actual `source.name` must be `English Wiktionary` and declared `source.license` exactly `CC-BY-SA-4.0 (applicable contributions only; exceptions unresolved)`; source and per-page review evidence cannot be placeholders. No real decisions synthesized from the category list. Put only actual selected JSONL, corresponding source receipts and the separately pinned reviewed manifest into the existing [lexical builder](FIREFOX_CLEAN_JSON_RESOURCES.md#рабочие-offline-producer-paths), with exact two approved base inputs. Do not copy compiler's complete private artifact folder into Git. The generic lexical builder now excludes every protective label (RU `е/ё` folding equivalent included) from any simultaneous would-be modern additions; existing independently verified base words are preserved. Synthetic RU+EN engine test also proves positive protection but no new vocabulary/prefix suggestions. This guard does not independently remove existing model/dictionary content.

### Independent modern counts from future approved G2 train and new train-only dictionaries

[`compile_train_modern_counts.py`](../scripts/compile_train_modern_counts.py) binds exact G2 and G3 receipts, train SHA/counts/connected families, curator train-only dictionary receipt and its exact two output bytes, separate local modern scope and exact curator source/rules hashes. Reuses `validate_chain` and `observe_train` from verified starter wrapper; added known G2 mixed-approved mode is still subject to exact separate admission pin. Counts raw observed valid lexical occurrences of forms absent from the new dictionary, excluding exact/folded RU forms and unsupported runtime words; minimum three distinct connected document families, deterministic count descending/lexical ascending cap 10,000 per language, raw int32 counts, no extrapolated counts, no old resources/FrequencyWords/validation. Source receipt binds actual byte and independent family evidence; no invented register labels. New stage lineage type `train-only-dictionary-v1` requires actual output size/SHA/word count for both dictionaries, train receipt identities and all legacy/validation/FrequencyWords/release flags false. This is diagnostic metadata consistency only; no replacement permission.

```bash
python -B scripts/compile_train_modern_counts.py \
  --train /external/train.jsonl --g2-receipt /external/process_receipt.json \
  --g2-sha256 EXACT_G2_SHA256 --g3-receipt /external/ngram_receipt.json \
  --g3-sha256 EXACT_G3_SHA256 --dictionary-receipt /external/train_only_dictionary_receipt.json \
  --dictionary-sha256 EXACT_DICTIONARY_RECEIPT_SHA256 \
  --base-ru /external/ru_dict.txt.gz --base-en /external/en_dict.txt.gz \
  --scope /external/modern_scope.json --scope-sha256 EXACT_LOCAL_MODERN_SCOPE_SHA256 \
  --pilot-admission-sha256 EXACT_ADMISSION_SHA256 --out /external/new-modern-inputs
```

Separate modern scope binds purpose `private-train-only-modern-augmentation`, G2/G3/dictionary/train/scope/admission hashes, exact `POLICY`, source name/revision (G2 manifest SHA)/license/review evidence, no production replacement/model training/distribution. Compiler emits actual `sources/modern-*.jsonl` `{word,count}`, source receipts, private compiler receipt and descriptors for existing lexical builder. No actual admitted G2 train/dictionary receipts supplied for this task; no modern output generated. No FrequencyWords in this new path. Old prior B comparator private columns include previously admitted old candidate dictionaries only for the fixed new-slang comparison, not for new train-only dictionary generation.

### Verification and decision

Affected synthetic tests independently rerun: slang14/14 (no unreviewed admission, exact reviewed decisions, attribute traces, broad/ambiguous exclusion, actual/synthetic separation, exact declared license and placeholder refusal), modern8/8 (actual counts/families/digest/scope/base/legacy exclusion and producer lineage adapter), lexical12/12, verified starter14/14, unified lineage14/14, original staging11/11, engine safety4/4 (including two-language protection-only test). Collector6/6, one-shot receipt preflight6/6, original curator train-only frequency tests9/9. No actual source labels or new counts, no release package generated, no closed evaluation. Exact publication gate remains NO-GO.
