# G2 native processing (synthetic-only)

## Contract and entry point

Accepts only the two-file canonical G1 directory (intake.jsonl and intake_receipt.json), never direct source data or legacy resources. G1 performs streaming decompression; G2 consumes its JSONL one record at a time. G2 cannot switch to real data with a flag. An actual G1 run in the controlled synthetic workspace is required: a receipt alone is not a signed attestation of authorship. No real-data approval is implemented.

From the worktree root:

    python -B research/clean-corpus-native/process.py --input <G1-output-dir> --output <new-temp-dir>
    python -B research/clean-corpus-native/test_process.py -v
    python -B research/clean-corpus-native/test_process.py --scale 100

Use the installed Python interpreter; no third-party packages. Linux uses python3 and the identical interface. The final small runs were tested on Windows Python 3.14; G2 imports G1's native Linux/Windows safe-directory, safe-file and atomic no-replace helpers without permissive fallback. Linux was subsequently confirmed (all six G2 tests and large synthetic run); see [native pipeline report](../../docs/CLEAN_CORPUS_NATIVE_PIPELINE_REPORT.md). Unsupported platform primitives cause failure rather than unsafe fallback.

The output contains exactly train.jsonl, validation.jsonl, process_receipt.json (canonical sorted-key UTF-8, LF terminated). Rows carry source_id, revision, doc_id, declared_family_id, family_id, lang, source_sha256, tokens, token_runs, split. Scoped identity is (source_id, revision, doc_id, lang); translations can share source/doc/revision, not language. family_id is a SHA-256 connected-component ID. tokens are flattened lexical forms; token_runs preserves punctuation/dropped-token gaps. Consumers must not count N-grams across run or language boundaries. No raw text is published.

## Strict intake and normalization

The native G1 synthetic receipt must have exact schema/stage, manifest/scope/stream SHA-256, bytes, counts and source/revision entries. Source IDs/adapter roles are restricted to known G1 synthetic fixture specs; the license fingerprint is G1's synthetic license marker; revision equals snapshot SHA-256. Each row has exactly the seven G1 fields, with source hash matching its actual artifact role for the declared language. G2 verifies whole-stream bytes/hash/count, inherited source rejection accounting, input accepted count per source/revision, unique scoped identities including excluded records. Duplicate JSON keys, nonfinite values, noncanonical record/receipt, unexpected files, missing/unknown sources, hardlinks or symlink/reparse paths fail closed. Inputs and output parent are explicit, native safe I/O validates handles. A final pass rechecks input bytes/receipt before publication.

Normalization: NFC then lowercase, ё→е, restricted apostrophe/hyphen folding, lexical RU/EN only (≤28 characters/token). Sentence requires ≥3 words, ≥2 declared-language words, and ≥50% in declared language. Punctuation, numeric drops and unsupported forms break runs. Unsupported alphabets/combining marks and controls reject the whole document. Suspicious markup, URLs, handles, emails, phone/long digit spans and certain labelled identifiers reject whole documents, not reconstruct potentially personal spans. This heuristic cannot certify PII absence. Counts report actual lexical tokens by script, separate dropped spans and token counters and exclusion reasons per source/revision. G1 rejects are separate. Optional --blocked-5gram-sha256 HEX allows bounded explicit synthetic digests (SHA-256 of five normalized tokens separated by U+001F), not corpus/test files. Real DEV/VALIDATION decontamination and rights/privacy validation remain gates.

## Disk-streamed exact and near dedup, then split

SQLite holds canonical lexical rows; exact-token hash index with byte check on collision; global declared families; cross-revision scoped document identities; exact trigram sets and prefix postings; two union-by-size/path-compressed forests. Exact duplicate edges union duplicate and family components. Same source/document ID (ignoring language/revision) independently links variants even if declared family changes. Global declared family IDs link translations/versions across sources; near-duplicate edges also union families. Ordinary versions stay unless duplicate; each duplicate component retains the lexically least canonical record identity. All family unions complete before split.

Near dedup retains pilot threshold: exact Jaccard of distinct contiguous lexical trigrams in flattened tokens ≥4/5, using integer arithmetic. First global trigram document-frequency count defines rare-first order with string tie-break. Size n indexes only n-ceil(4n/5)+1 prefix trigrams. A qualifying pair must share an item in these prefixes: otherwise the set whose prefix ends earlier cannot have enough common elements. Only previous postings with compatible size ceil(4n/5) ≤ m ≤ floor(5n/4) are visited. Potential pairs are exactly checked against full sets; already-connected components need no extra union. Actual posting visits, candidate pairs, verified pairs and union edges are reported. Default max 4096 posting visits/doc (configurable up to 65536). Overflow rejects the whole run before publication. No silent truncation or claim of isolation for unverified candidates: degenerate data may fail rather than consume unbounded quadratic repeated comparisons.

Component SHA incrementally hashes sorted distinct declared family IDs. Split ranks SHA of seed=202601 and component ID. Validation group count floor(percent*N/100) clamped to 1..N−1 (default 25%). Whole groups only; no trimming, repeating, or backfill. Default ≥1 actual lexical token per language per split; --min-lang-tokens strengthens floor and shortfall stops. This measures language balance and minimum quotas, not automatic production mixture optimization. Record, lexical and source counters reconcile split survivors + dedup exclusions. A permutation produces equal split rows/bytes and family IDs, but changes original input SHA and potentially diagnostic work counters. Identical input bytes/config/toolchain yield same output and receipt bytes. Unicode DB version recorded.

## Scale envelope and recovery

No whole document/family/edge/gram corpus in RAM. SQLite on disk; 8 MiB page-cache target, file-backed sorting. RAM bounded by individual doc (100k chars, 1 MiB JSONL line), posting limit, metadata/source inventory (4 MiB receipt); union path logarithmic. Input bound 16 GiB/10M G1 rows; primary DB page-count cap 8 GiB by default (configurable up to 256 GiB). Journals/sort files/output also require disk; primary cap not total disk cap. Untested maximum is not promised.

Private randomized scratch DB and separate private staging directory are not valid corpus outputs. Verify digests/counts before final atomic no-replace publication and verify published bytes. Failure before publication leaves no final output; a crash may leave private scratch/stage, not a successful receipt at target. Retry fresh output; never manually merge failed folders or pass an unverified receipt to G3. Post-publication verification failure is an error, not permission to consume output. No automatic resume/fallback.

## Observed Windows synthetic verification

Final six unittest methods passed (1.790 s): normalization/PII/blocked fivegrams; exact/near/family union across sources/revisions and relabelled document; input-order invariance/repeated receipt; independent tiny exhaustive-pair oracle including threshold equality; posting-budget failure, language shortfall, integrity/tamper/duplicate/hardlink/input inventory/occupied output refusal.

Actual all-adapter G1 fixture: 254 accepted of 256 inputs, G2 accepted all 254, 150 family groups, 191/63 train/validation records, 6112/2016 lexical tokens. No G2 duplicates/exclusions in this fixture. SHA-256:

- train: 859a818812c397fe6f02babb5bfbe05de00cce51324354545ec23870439543ec
- validation: 779237e9a049cdc806066168c36e57eed9c92b4f9135737a93c93c1844fd0820
- receipt: 131e8142420e013360285cd14b784122db74331154b86e90d60ef74c4b3e7136

Small opt-in scale: 100 paired groups/200 docs; 32 invented lexical words/doc, 5 common anchor words/language +27 sampled from invented vocabulary. 6400 tokens accepted (3200 each script), 150/50 train/val rows (75/25 groups). Two runs 0.498/0.668 s, first 401.6 records/s, peak process working set 36,921,344 bytes via Windows PSAPI; repeat receipt byte-equal, zero candidate pairs (diverse strings; skew/near correctness tested separately).

- train: 090a11b849efdda9d5d112a3cbde9e6483aeddbeb124ea77807dfda84db8138a
- validation: 91f3bd6b4cfe880e1574fae321c03a36f4f20c83f14a24ed9fb1c873185a7e04

Modest run does not establish million-record timing, high-skew success or real-text PII efficacy. The explicit --scale generator accepts 10..500000 paired groups (up to 1M docs); use independent Linux or idle approved machine, not other performance measurement windows. Record RAM/time/disk and deterministic hashes honestly. Real G0, authentic source provenance, true product decontamination, real data yield/rights and G3 release remain pending.
