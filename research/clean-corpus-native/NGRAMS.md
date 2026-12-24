# G3 — synthetic train-only frequency and T9NG adapter

Run from the checkout root:

```text
python -B research/clean-corpus-native/ngrams.py --input <verified-G2-output> --output <new-output-directory>
python -B research/clean-corpus-native/test_ngrams.py -v
```

The input directory must contain fixed names `process_receipt.json`, `train.jsonl`, and `validation.jsonl`. This is a research candidate only: real input, model training, legacy data/cache, runtime replacement and unapproved POS are not supported. G3 verifies the G2 synthetic-mode receipt and exact input sizes and SHA-256 before and after processing. Validation bytes are hashed for integrity but never parsed. G3 reconciles train record counts, cluster groups and lexical token totals, validates contiguous token runs and rejects repeated (source, revision, document ID, language) records; bilingual rows with the same document ID remain separate. G3 does not authenticate the author of a receipt or independently establish upstream provenance; run the complete G1/G2/G3 pipeline for the chained admission check.

## Candidate files

* `observed_forms.tsv`: all observed lexical forms by script; raw count and explicit unit domain-weighted count, plus selected-dictionary flag. These are surface forms, not lemmatization, morphological analysis or inferred forms.
* `ru_dict.txt.gz`, `en_dict.txt.gz`: observed-only frequency dictionaries, deterministic count-descending then lexical-ascending order; caps 450,000/120,000 respectively, production allowed single-character subset; no forced legacy entries.
* `raw_bigrams.tsv`, `raw_trigrams.tsv`: factual counts within contiguous same-script lexical runs (including repeats), never spanning punctuation/dropped words, script changes or document boundaries. Domain weighted counts equal raw counts in this synthetic policy.
* `ngrams.bin.gz`: separate production-format candidate, not the raw counts. Compatibility counts use selected dictionary, production repeat and noise-role filtering, counts and candidate scoring with KN continuation, PMI, lift, 2.2M token normalization, thresholds and candidate limits from `scripts/build_ngrams.py`. Stable lexical tie-breaks make replay deterministic. Binary is exact T9NG v2 CSR, little endian; 16-bit IDs through 65,535 vocabulary words, otherwise signed 32-bit, u8 row lengths and weights, four-byte padding; 850 KiB compressed maximum and 838 KiB target. Explicit zero VO rows because no approved clean POS dependency is admitted; no heuristic fallback.
* `ngram_receipt.json`: status and upstream SHA-256, actual train source usage, raw and compatible counts, byte lengths/digests of all emitted artifacts, encoder/production-reference digests, limits/attempts, and blocked VO status.

Exit 0 only when a nonempty complete candidate fits budget. Exit 2 publishes explicit blocked status and raw artifacts but no candidate T9NG if thresholds produce no rows or budget cannot be met. Exit 1 rejects the input or operation without a success output. Publishing uses G1 nofollow input checks, hardened fixed-drive paths, and native atomic same-parent no-replace directory publication. Operator-owned frozen directories are required; this is not a defense against an actively hostile process running as the same user.

Counts and intermediate SQLite tables are on temporary disk, with bounded batch accumulation and row/key candidate heaps. Vocab and selected CSR rows must fit memory; this is not a full-corpus scale or throughput claim. G3 validates the emitted raw candidate independently; tests exercise byte-identical pure production score/pack functions (no builder import, data or network), actual assembled production JS parser, raw boundaries, deterministic validation independence, artifact tamper, symlink/junction and no-replace gates, and both ID widths. Synthetic success does not establish quality, domain weighting beyond the explicit unit policy, artifact license, clean POS/morphology, real data readiness, or production eligibility.
