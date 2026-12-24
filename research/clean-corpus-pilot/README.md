# G1–G3 clean-corpus pilot (synthetic only)

This isolated tool implements a **CPU-only prepare** prototype, not a released dataset, training adapter or model. It has no downloader and no approved-real-data mode. Do not use any existing T9 data, caches, personal or closed test text as an input. An `approved` string in synthetic metadata is a fixture simulation, not a permission from a rights holder. `--allow-synthetic` cannot authorize a real corpus.

## Reproduce from a checkout

Python 3.10+ standard library; tested on Linux (secure descriptor-relative `openat`/`O_NOFOLLOW` and atomic `renameat2` no-replace are required here). Node is optional for the separate T9NG wire-parser test. No Python packages, GPU, trainer imports or network are needed. All outputs go into new temporary directories **outside** the checkout, under a parent controlled by the operator; no symlink ancestors. Keep the immutable snapshot trusted during each run.

```sh
P=research/clean-corpus-pilot
TMP=$(mktemp -d)
python -B "$P/run_pilot.py" make-synthetic --root "$TMP/input"
python -B "$P/run_pilot.py" prepare --input "$TMP/input" --output "$TMP/one" --allow-synthetic
python -B "$P/run_pilot.py" verify --output "$TMP/one" --allow-synthetic
python -B "$P/run_pilot.py" prepare --input "$TMP/input" --output "$TMP/two" --allow-synthetic
diff -r "$TMP/one" "$TMP/two"
python -B "$P/run_pilot.py" prepare --input "$TMP/input" --output "$TMP/one" --allow-synthetic
python -B -m unittest discover -s "$P" -p 'test_*.py' -v
```

A successful first `prepare` returns `prepared` and six digest fields. `verify` replays G1–G3 and validates the whole receipt tree. A second `prepare` at an existing target returns `reused` only after a fresh complete input check and validation against the same input, configuration and observed code/toolchain digests. It is not a native trainer cache and not a way to skip the verifier. A changed input/config/code or corrupt/extraneous output is rejected; choose a fresh target and do not modify the old receipt. No partial stage is accepted as complete; exceptions remove the private staging directory, and an abrupt process termination may leave an uncommitted `.<target>.partial-*` sibling for manual inspection/removal. Existing target directories are never replaced. After atomic no-replace publish the validator replays the published target and compares its cache key and directory identity again. A foreign mutation detected there causes refusal and the suspicious target is retained for diagnosis (not silently deleted or refreshed). The verifier checks trusted, stable input/code/output roots and parent directories, not an actively hostile same-UID writable filesystem; changing data after the final check is outside the guarantee. The code manifest records actual on-disk bytes and Python/zlib versions, not an independent execution attestation. Launch from a frozen checkout and verify in a fresh process.

`prepare()` also has a programmatic `config=...` parameter (`default_config()` gives a fully explicit nested object), allowing synthetic quota/seed/cap/filter tests; no arbitrary source paths or legacy-fallback switches are accepted. `synthetic_shard_specs()` and `make_synthetic_manifest()` provide a test-only source builder. Only call them with authored, nonpersonal fictitious texts.

## Output contract

- `evidence/input/`: copied **observed** verified synthetic bytes, manifest, frozen member hashes and decision/evidence files. No data re-opened from an arbitrary path at G2/G3.
- `evidence/processed.json`, `train.json`, `internal-val.json`: selected normalized rows, decisions, exclusion aggregates, disjoint families, lexical counts and digests.
- `artifacts/{ru_dict.txt.gz,en_dict.txt.gz,word_forms.json,ngram_counts.json,ngrams.bin.gz,vocab_order.txt}`: freshly derived **train-only** files. `word_forms.json` is observed forms, not a T9RM morphological model. T9NG v2 wire output is a raw contiguous-count prototype (no production smoothing/POS/VO), not quality-equivalent to the release N-grams.
- `evidence/{config.json,code-manifest.json,artifact-summary.json,m2-prepare.json}` and `receipts.json`: actual-use counts, file hashes, stage dependency graph, prepare cache key, code/toolchain/config binding, and M2-compatible vocabulary-order hashing. The M2 **prepare projection is explicitly incompatible with native resume/export**, and the v1 release registry is not forged: no packed corpus, training/checkpoint/export nor production decontamination evidence exists yet. The receipt validator reuses v1 byte/path/rights/count primitives and adds phase-specific replay.

The pilot does not access RELEASE_TEST, historical closed examples, external corpora or any previous model/dictionary/cache. Separate package integrity checks hash the existing frozen package assets only for comparison; they are not inputs to preparation.

For rights gaps, next gates, measured results and limits see [CLEAN_CORPUS_PILOT_REPORT.md](../../docs/CLEAN_CORPUS_PILOT_REPORT.md), [roadmap](../../docs/CLEAN_CORPUS_ROADMAP.md) and [training protocol](../../scripts/TRAINING_PROTOCOL.md).
