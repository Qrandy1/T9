# Firefox: dictionary frequencies without FrequencyWords

24.12.2026 • private diagnostic builder; not release approval. The previous SCOWL/OpenCorpora + FrequencyWords candidates preserved correction quality, but the upstream OpenSubtitles count lineage is still unresolved. The small raw-count EN pilot failed 104/112 and 106/121 despite no false positives, and its own report identified very weak count magnitudes. This experiment separates independently sourced membership from future clean train statistics.

## Implementation

`scripts/build_train_only_dictionaries.py` accepts exact pinned SCOWL US/GB and OpenCorpora/DAWG wheel bytes (same four inputs as prior independent membership builders), externally pinned G2 receipt, and **only** `train.jsonl`. No historical dictionary, FrequencyWords, positive modern/slang overlay, validation corpus, or network is read. The G2 train file must match receipt byte count, SHA-256, canonical row format, split, source identity, token runs, counts per language, global families and per-source counts. Mixed mode also verifies artifact hash membership. Real G2 requires distinct exact dictionary-diagnostic consent; this pilot never authorizes model training, replacement or distribution.

Frequency normalization per language: each observed form's integer weight is round(count × 100,000,000 / max(actual train lexical tokens, 1,000,000)), bounded to a positive signed int32. Unseen membership gets weight 1. This is a fixed frequency-per-reference-volume hypothesis, not a reconstruction of FrequencyWords counts or a threshold change. The denominator floor prevents artificially boosting tiny samples. Membership is restricted to source lists with existing project negative spelling filters. No corpus OOV additions. RU 450k/EN 120k caps; observed words first (rank/lexical order), then deterministic ordinal spread among remaining licensed forms. G2 folds ё→е; ambiguous ё variants in membership retain weight 1 when the corresponding е form exists; do not claim independent ё counts. No manually curated old positive lists imported.

## Usage after real G2

```text
python -B scripts/build_train_only_dictionaries.py --g2 <private exact G2> --g2-receipt-sha256 <pin> --us <pinned en_US.txt> --gb <pinned en_GB-ise.txt> --dictionary-wheel <pinned OpenCorpora wheel> --reader-wheel <pinned DAWG wheel> --scope <separate owner dictionary diagnostic receipt> --scope-sha256 <pin> --out <new private directory>
```

Required scope (canonical JSON, exact values; illustrative and **not issued authorization**): schema_version 1, scope "private-train-only-dictionary-diagnostic", g2_receipt_sha256, train_sha256, manifest_sha256, g2_scope_sha256, lexical_inputs equal to the builder's PINS, frequency_policy equal to its config, dictionary_training_diagnostic_allowed true, model_training_allowed false, production_replacement_allowed false, distribution_allowed false. Synthetic mode permits no genuine owner receipt. Outputs: two gz candidates, aggregate dictionary_receipt.json; output outside the checkout only. Preserve source-specific attribution and license notices and review derived rights before any distribution.

## Regression evidence

9/9 synthetic tests: observed counts, validation deliberately invalid yet never read, tamper/split/source/run rejection, normalized units and low-volume guard, membership/cap/ё policy, deterministic gzip, exact scope and denial of distribution. No quality metrics or actual corpus frequency outputs yet. Run one targeted existing 233-case autocorrection + FP and Predict/KSR evaluation on future real candidate with otherwise identical Firefox-stage inputs. If quality fails, adjust the corpus mix or independently justified general frequency calibration, not benchmarks or thresholds. No committed data, no production changes; old FrequencyWords variants retained as private comparator only.

Full CLI smoke (exact four pinned real **lexical membership** files; only six synthetic train tokens, three per language): extracted 3,063,632 eligible RU and 110,641 EN members after negative filters; produced 450,000 RU rows (1,826,538 B, gzip SHA `cdf040a40fcb3f40af6a69473db6b1b1ec8f9cbee504098c4db1a208cf1293f4`) and 110,641 EN rows (296,831 B, SHA `7de4bfdf26af848a2b30c776076f6b3f11ac1bbfade3f28d3ae2207d4d6c3d67`). Two observed per language; all other selected entries weight 1. Receipt SHA `25aacf368792e94e125a83c150fe911e1006df121c41c3dce7970784d2efb5be`. Full command succeeded; this is only an end-to-end format/membership smoke, **not quality** or eligible production bytes.
