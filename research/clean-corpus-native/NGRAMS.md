# G3 - synthetic train-only frequency and T9NG adapter

Run from the checkout root:

```text
python -B research/clean-corpus-native/ngrams.py --input <verified-G2-output> --output <new-output-directory>
python -B research/clean-corpus-native/ngrams.py --input <verified-G2-output> --output <new-output-directory> --vo-adapter pinned-opencorpora
python -B research/clean-corpus-native/test_ngrams.py -v
python -B research/clean-corpus-native/test_vo_adapter.py -v
```

The first command keeps the historical default with VO explicitly disabled
(`vo_gate.enabled=false`, zero VO rows). The second enables the only admitted
clean train-only RU Verb -> Object adapter; it requires exact installed
`pymorphy3==2.0.6` (MIT code) and `pymorphy3-dicts-ru==2.4.417150.4580142`
(OpenCorpora dictionary data, CC BY-SA 3.0), verifies every dictionary data
file by size and SHA-256, and fails closed (exit 1, no output) on any mismatch.
It is admitted only for synthetic G2 receipts (`pilot is None`); pilot/real
receipts are refused, and real UNPC records must not be processed until a
separate scope decision.

The input directory must contain fixed names `process_receipt.json`, `train.jsonl`, and `validation.jsonl`. This is a research candidate only: real input, model training, legacy data/cache, runtime replacement and unapproved POS are not supported. G3 verifies the G2 synthetic-mode receipt and exact input sizes and SHA-256 before and after processing. Validation bytes are hashed for integrity but never parsed. G3 reconciles train record counts, cluster groups and lexical token totals, validates contiguous token runs and rejects repeated (source, revision, document ID, language) records; bilingual rows with the same document ID remain separate. G3 does not authenticate the author of a receipt or independently establish upstream provenance; run the complete G1/G2/G3 pipeline for the chained admission check.

## Candidate files

* `observed_forms.tsv`: all observed lexical forms by script; raw count and explicit unit domain-weighted count, plus selected-dictionary flag. These are surface forms, not lemmatization, morphological analysis or inferred forms.
* `ru_dict.txt.gz`, `en_dict.txt.gz`: observed-only frequency dictionaries, deterministic count-descending then lexical-ascending order; caps 450,000/120,000 respectively, production allowed single-character subset; no forced legacy entries.
* `raw_bigrams.tsv`, `raw_trigrams.tsv`: factual counts within contiguous same-script lexical runs (including repeats), never spanning punctuation/dropped words, script changes or document boundaries. Domain weighted counts equal raw counts in this synthetic policy.
* `ngrams.bin.gz`: separate production-format candidate, not the raw counts. Compatibility counts use selected dictionary, production repeat and noise-role filtering, counts and candidate scoring with KN continuation, PMI, lift, 2.2M token normalization, thresholds and candidate limits from `scripts/build_ngrams.py`. Stable lexical tie-breaks make replay deterministic. Binary is exact T9NG v2 CSR, little endian; 16-bit IDs through 65,535 vocabulary words, otherwise signed 32-bit, u8 row lengths and weights, four-byte padding; 850 KiB compressed maximum and 838 KiB target. With default disabled adapter VO is explicitly empty; with `--vo-adapter pinned-opencorpora` RU VO rows are emitted from train only, while EN remains explicitly empty (no approved clean EN POS dependency, no heuristic/curated fallback).
* `ngram_receipt.json`: status and upstream SHA-256, actual train source usage, raw and compatible counts, byte lengths/digests of all emitted artifacts, encoder/production-reference digests, limits/attempts, and detailed `vo_gate` / `counts.vo` status. Enabled VO receipts bind dependency versions, licence attribution, dictionary data manifest SHA-256, loaded dictionary metadata, formula constants, counts (pair types, observations, exact 1/420 weight units), selected keys/entries, and adapter/producer SHA-256.

## Clean RU Verb -> Object adapter

`vo_adapter.py` is a separate train-only adapter. It re-streams only the verified
`train.jsonl` bytes (second hash/size-checked pass, never validation), keeps each
G2 token run and script transition as a hard boundary, rejects document
crossings, applies the selected observed RU vocabulary and the existing
`scripts/build_ngrams.py` `RuPosCache` policy/formula copied into the adapter
(no builder import, no legacy binary/weights/dictionaries/cache/corpus). It
counts integer occurrences by distance (`vo_dist`) and exact rational weight
units (`1/420`; 189/336/280/240 for distances 0..3), stores scored rows on disk
in SQLite, and emits production-equivalent T9NG v2 VO CSR rows with the
production global 99.5th-percentile strength cap over 200 entries and u8
clamping 1..255. Selection uses the production min-count, PMI >= 1.35,
`c**0.55 * max(0.5, pmi - 0.8)` strength, row ranking and limits with explicit
lexical tie-breaks. The adapter is bounded-RAM: no full corpus/runs/edges are
held in memory; only selected vocabulary and bounded batching are in RAM.

Exit 0 only when a nonempty complete candidate fits budget. Exit 2 publishes explicit blocked status and raw artifacts but no candidate T9NG if thresholds produce no rows or budget cannot be met. Exit 1 rejects the input or operation without a success output. Publishing uses G1 nofollow input checks, hardened fixed-drive paths, and native atomic same-parent no-replace directory publication. Operator-owned frozen directories are required; this is not a defense against an actively hostile process running as the same user.

Counts and intermediate SQLite tables are on temporary disk, with bounded batch accumulation and row/key candidate heaps. Vocab and selected CSR rows must fit memory; this is not a full-corpus scale or throughput claim. G3 validates the emitted raw candidate independently; tests exercise byte-identical pure production score/pack functions (no builder import, data or network), actual assembled production JS parser and `forEachCorpusVerbObject`, raw/boundary/script/document isolation, deterministic validation independence, artifact tamper, symlink/junction and no-replace gates, both ID widths, pinned dependency metadata/integrity, and production VO quantization parity. Synthetic success does not establish quality, domain weighting beyond the explicit unit policy, artifact license, clean POS/morphology readiness, real data readiness, or production eligibility.
