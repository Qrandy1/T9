# T9 — native clean-corpus pipeline: G1–G3 synthetic verification

Дата: 2026-12-24. Основание: `origin/feature/dot-clean-corpus-pilot` = `cc21dd431710d88f7ee03a94b672faf157e0eddc`. Отдельный worktree и ветка `feature/clean-corpus-native-pipeline`; проверенная кодовая вершина `e27be0cfbf1456c47609fe997c407de3442b53e2`.

Изучены [roadmap](CLEAN_CORPUS_ROADMAP.md), [исходный pilot](CLEAN_CORPUS_PILOT_REPORT.md), `research/clean-corpus-registry`, `research/clean-corpus-pilot`, исторические отчёты на `74bc999` и `e69dff5`. Закрытые оценочные данные, пользовательские переписки, другие исследовательские ветки, legacy resources, модели и реальные корпуса **не использовались**. G0 ведётся отдельно: никаких решений по реальным лицензиям и никаких загрузок до согласованного G0. Не закрывает P0-04, G0, G4–G7 или release NO-GO.

## 1. Результат

- G1: отдельный нативный intake, проверенный на Windows и Linux на трёх аналогах источников; реальный режим жёстко заблокирован. Не допускает произвольных paths, неизвестных источников или непроверенных bytes.
- G2: потоковая SQLite-обработка, нормализация, консервативный privacy filter, exact dedup, пороговый near-dedup через rare-first prefix index, транзитивные семейства и deterministic train/validation **до** частот. Не держит весь корпус в RAM.
- G3: train-only observed frequencies/forms, raw bi/tri counts и отдельный кандидат T9NG v2 с production KN/PMI/lift и квантованием, а не raw-count prototype. Независимый decoder и штатный JS parser проверены; VO/POS — явный blocked gate, без установки кандидата в runtime.
- Полный runner с actual-byte receipts G1→G2→G3, exact inventory, code/reference SHA, проверкой upstream lineage и fresh replay. Не native training cache, не доказательство прав, не поддельный registry-v1 release record.
- Фактически обработано до **100 000 синтетических документов / 3 200 000 принятых lexical tokens**, из них **2 400 000 train**. Никакой модели не обучали. Большая нагрузка шла на отдельном Linux, не на Windows-ПК с параллельными замерами.

Логические кодовые коммиты:
`3ea5add` G1 + fixture generator; `456e003` G2; `5506772` G3; `e27be0c` orchestration, replay, measurement. Существующий pilot и registry не заменены.

## 2. Архитектура и независимые входные ворота

`research/clean-corpus-native/`:

| Этап | Вход | Материализованный выход | Инвариант |
|---|---|---|---|
| `make_fixtures.py` | число записей, слов, профиль / deterministic seed | вымышленные source snapshots, scope, manifest, BZ2/TSV/JSONL | не читает реальный корпус; repeatable input identity |
| `intake.py` | точно scoped synthetic manifest + snapshot/license/rights fixture evidence | `g1/intake.jsonl`, `intake_receipt.json` | не открывать raw до metadata gates, exact artifact hash, count reconciliation |
| `process.py` | только проверенный G1 output | `g2/train.jsonl`, `validation.jsonl`, `process_receipt.json` | split connected family components; input hash/size/receipt identity; lexical counts |
| `ngrams.py` | только синтетический G2 receipt, exact train и validation bytes | `g3` dictionary/observed forms/raw counts/T9NG candidate/receipt | validation только хэшируется, не парсится и не влияет на артефакты; no legacy fallback |
| `run_native.py` | manifest, новый output | этапы + `pipeline_receipt.json` последним | exact file inventory/hash/size, stage links, code/reference bytes/toolchain, complete marker; fresh replay |
| `measure_native.py` | только generator settings | stage results и отдельный measurement JSON во временном каталоге | elapsed и peak RSS отдельно от детерминированного receipt |

[INTAKE.md](../research/clean-corpus-native/INTAKE.md), [PROCESS.md](../research/clean-corpus-native/PROCESS.md), [NGRAMS.md](../research/clean-corpus-native/NGRAMS.md) фиксируют точные структуры и ограничения.

### G1 — форматы и admission

Manifest имеет строгий schema/mode, immutable SHA-256 source snapshot/revision, точные member path/size/SHA-256, license evidence SHA и отдельный scope evidence SHA, связанный с конкретными источниками/ревизиями и семью use scopes. Синтетический license marker/approval fixture **не** является правом на реальные данные, даже при согласованных внутренних hashes. Используются фиксированные fixture identities и `example.invalid`; non-synthetic mode, arbitrary sources и неизвестные fields отвергаются. Нет downloader, real-data switch или permissive fallback.

| Адаптер | Синтетический контракт проверенного формата | Отклонение |
|---|---|---|
| Tatoeba CC0 analogue | отдельные rus/eng CC0 TSV.bz2 (ID, lang, text) + matched sentences_base TSV.bz2 (ID, base); SQL join по ID; unique original base=0 | missing base / translated base>0: reject row + counter; unknown/invalid base, duplicate/conflicting IDs, cross-language duplicate, mismatch snapshot/lang/member: fail-closed; обычный CC-BY dump не принимается |
| UN v1.0 analogue | lossless staged TSV pair_id, RU text, EN text; одна глобальная family на пару | duplicate/malformed pair: отказ; **не доказан canonical UN release wire format**, G0 должен закрепить distribution/revision/alignment и при необходимости отдельно проверить extraction |
| Project-authored analogue | exact local JSONL doc_id, family_id, lang, text, explicit synthetic license evidence | unknown/duplicate/ambiguous source or row, unpinned license/scopes: отказ |

G1 потоково декодирует BZ2; требует один полный stream, отклоняет усечение/trailing/concatenated streams. Для join — SQLite, не RAM map всех ID. В выходной строке source_id/revision/doc_id/family_id/lang/text/source_sha256: последняя относится к фактическим исходным (включая compression) bytes. Счётчики input=accepted+rejected по source; base metadata не является текстовой записью, UN pair = 2 records. Rejection не логирует raw text. G1 caps (2 MiB metadata, 2 GiB raw member, 8 GiB decoded member, 1 MiB line, 10M records) — implementation envelope, не право на такой объём.

Native filesystem gate:
- Linux descriptor-relative `O_NOFOLLOW/O_DIRECTORY`, `O_NONBLOCK`, regular/single-link check; `renameat2(RENAME_NOREPLACE)`.
- Windows fixed local drives, `CreateFileW(OPEN_REPARSE_POINT)` + handle info, ancestor handles deny delete sharing; input file denies write/delete sharing, rejects reparse/hardlink/non-disk; atomic new-directory `MoveFileExW` without replace. UNC/device/ADS and unsafe components rejected.
- Unsupported platform/primitive => reject, not weaker fallback. Operator-controlled private stable parent and frozen snapshots required; not a guarantee against arbitrary hostile same-user concurrent modification or unauthorized corpus relabelling. Raw corpus hashes prove bytes, not privacy/rights.

### G2 — scalable normalization, dedup, split

NFC/lowercase/ё→е, restricted apostrophe/hyphen folding; reject unsupported script/control, suspicious URL, email/handle, markup, phone/long identifiers, labelled identifiers. Drops and language balance measured per source/revision. Keep token runs (boundaries preserved), ≥3 tokens/sentence, ≥2 declared-language tokens and ≥50% declared-language share. Heuristic PII filter is **not** certificate that real text is nonpersonal; unknown actual source denied at G1, actual privacy review and benchmark decontamination remain independent gates.

SQLite stores canonical docs/indexes, exact-token hash+byte check, global family IDs, source/doc identity across revision/language, two on-disk union forests, distinct trigrams and rare-first prefix postings. Near-dedup Jaccard threshold ≥4/5 checked with integer arithmetic, not sampling: sort grams by global rarity with lexical tie; prefix length n−ceil(4n/5)+1, necessary common-prefix overlap and size bound; verify full intersection for candidate pairs. 4096 posting visits/doc default; over-budget => reject run, no silent truncation. This removes unbounded all-pairs scans, but high-skew corpora can fail closed; worst-case cost/caps are not a universal near-duplicate recall guarantee outside the chosen metric. Exact duplicates and near edges connect duplicate and family components, same source/document ID joins across versions including relabelled family, parallel translations share family. Retain lexically least duplicate representative. SHA-rank deterministic 75:25 family groups (seed 202601), floor ≥1 per language each split (configurable), stop on quota shortfall, no backfill or reordering across components. Split is family-based, not guaranteed 75:25 exact record ratio for arbitrary corpora.

Primary SQLite cap default 8 GiB, 8 MiB page-cache target, per-document and posting bounds; journal, sort scratch and final outputs need separate disk capacity. System is streaming/disk-backed, not tested on 10M records. Optional synthetic blocked-fivegram SHA filter is not the closed product test; future real decontamination must be separately scoped and reviewed.

### G3 — clean count source, observed forms and production adapter

G3 validates G2 canonical receipt, exact byte hashes/counts, identity including language, per-source actual train use and token runs. Validation bytes are only integrity-hashed. G3 never imports/executes trainer or old builder's download path, never reads legacy dictionary, FrequencyWords, old cache, embeddings, N-grams or model. Dictionary input = train observed forms; 450k RU/120k EN caps, allowed selected single-character forms only, raw occurrence counts, deterministic count-descending / lexical tie, no forced unknown words. `observed_forms.tsv` surface forms, not morphology or lemmata; domain weighting = explicit unit weight for synthetic only.

`raw_bigrams.tsv`/`raw_trigrams.tsv` count every contiguous same-script run occurrence including repeats; zero cross-document, punctuation/drop or script transition. This is auditable raw input and **not** the T9NG payload. Candidate-compatible counts filter to selected dictionary and production repeat/noise role rules. The separate candidate uses production deterministic Kneser–Ney continuation / PMI and trigram conditional lift with 2.2M-equivalent token normalization, original candidate thresholds/row/key limits and byte weight quantization, budget retry/scale policy; lexical tie-breaking explicitly defined. Verified pure production scoring/packing parity on control samples, not a claim that every real input yields the same production scores if input vocabulary, domain weights, filters or tie order differ.

T9NG v2 little endian CSR, u16 IDs at ≤65535 vocabulary, i32 otherwise, u8 row length and weight, 4-byte padding. Maximum gzip 850 KiB, target 838 KiB. Independent decoder checks section sizes, IDs and exact raw bytes; actual unchanged assembled `engine.js` parser accepts candidate. The Linux test checkout only materialized isolated new source, current builder source and parser/assembled JS (no legacy assets or real corpora). Production JS parser smoke uses only new bytes, not engine data initialization.

**Verb→Object remains explicitly blocked:** zero VO keys/entries; no approved scoped POS/morph dependency, no fake morphology, old pymorphy data, legacy heuristic or substitute runtime resource. This is structurally parser-compatible, not full semantic/release equivalence. Empty/over-budget candidate => no T9NG binary, status blocked/exit 2 (raw outputs retained separately), no successful pipeline receipt. No model fitting or production install.

## 3. Test evidence (actual)

Window host: CPython 3.14.3, Unicode 16.0.0, SQLite 3.50.4, zlib 1.3.1.zlib-ng, Node 26.13.1. Linux separate host: CPython 3.12.16, Unicode 15.0.0, SQLite 3.55.0, zlib 1.4, Node 24.24.0. Windows suite ran before final nonfunctional EOF cleanup; Linux ran exact code commit `e27be0c`.

| Suite | Windows | Linux |
|---|---:|---:|
| G1 | 26 pass, 2 skip (OS symlink creation privilege) | 27 pass, 1 skip (Windows-only junction) |
| G2 | 6 pass | 6 pass |
| G3 | 5 pass | 5 pass |
| Runner | 3 pass | 3 pass |
| **Total** | **40 pass / 2 platform skip; 42 discovered; 17.8s** | **41 pass / 1 platform skip; 42 discovered; 2.479s** |

The Windows directory-junction reparse rejection passed. On Linux both native symlink tests passed. Other negative cases: fake approval/real mode, modified artifact/scope/license, mismatched revision/role/filename, malformed/duplicate/unknown-base data, BZ2 truncation/concat/trailing, hardlinks, traversal, occupied/no-replace race, changed receipt/split, unrecognized source, exact/near/family union and tiny exhaustive oracle, overposting and insufficient language quota, invalid T9NG bytes / width boundary, train-only validation independence, forged/partial result and retry. G3 control test matches pure production scoring/packing and actual Node parser.

Fresh end-to-end replay under different PYTHONHASHSEED exactly matches pipeline receipts on same code/toolchain. On Linux a deliberate SIGKILL of an isolated synthetic 10k run during G2 left no complete marker, `verify` refused, fresh-path retry completed with receipt byte-equal to earlier 10k run. Existing completed output is not overwritten or accepted as a cache hit. An abandoned partial folder may remain for investigation; never auto-refresh it or reuse its files.

## 4. Benchmarks and exact observed counts

All fixtures are deterministic invented syllable-based text, nonpersonal, with 5 common anchor tokens/language and 27 sampled synthetic tokens/doc (32 total); 160 local records + 48 Tatoeba rows + 24 UN pairs for all-adapter fixture. Two Tatoeba rows rejected (translated, missing base). Large profile local only to test scale, not a real-world linguistic quality or skew/yield test. Very similar/adversarial documents are tested separately by unit oracle, not represented by the diverse large fixture; large posting visits/candidate pairs = 0, no claim that real skew is fast.

Per-stage elapsed seconds and peak resident/working set **bytes, decimal MB below**: Windows GetProcessMemoryInfo PeakWorkingSetSize sampled 20ms, Linux exact child wait4.ru_maxrss. Stages run sequentially, not whole-system RAM. Output/scratch, disk page cache and other processes are not included in RSS. Windows only modest runs; all larger workloads on separate Linux.

| Synthetic run | Accepted docs / lexical tokens | Train / validation tokens | G1 s / MB | G2 s / MB | G3 s / MB |
|---|---:|---:|---:|---:|---:|
| Windows all adapters | 254 / 8 128 | 6 112 / 2 016 | 0.545 / 31.12 | 0.569 / 36.99 | 0.733 / 46.20 |
| Linux all adapters | 254 / 8 128 | 6 112 / 2 016 | 0.055 / 16.24 | 0.219 / 19.03 | 0.208 / 20.00 |
| Linux local 10k | 10 000 / 320 000 | 240 000 / 80 000 | 0.467 / 20.72 | 3.364 / 36.46 | 3.671 / 29.18 |
| Linux local 100k | 100 000 / 3 200 000 | 2 400 000 / 800 000 | 4.339 / 22.33 | 38.163 / 36.88 | 66.835 / 36.45 |

Fixture generation 0.041/0.007/0.147/1.731 s respectively. Large stage sum 109.337 s; ~915 accepted docs/s, ~29k lexical tokens/s end-to-end stage time (generator and runner extra inventory checks excluded). G2 observed peak remains near 37 MB across 10x records; G3 more distinct combinations increases time, peak ~36 MB. This is bounded empirical synthetic evidence, not million-document run or performance guarantee at maximum caps. At final 100k: train 75k docs/37.5k families, val 25k/12.5k families; RU/EN each 1.2M train, each 400k val; 0 exact/near duplicate and 0 privacy exclusions on this intentionally diverse input. Separately independently streamed both split files through a fresh SQLite key-mask table (family, declared family, normalized exact-token hash, stable source/doc identity); no cross-split overlap. Independently summed train token runs and all raw TSV counts:

| Metric | RU | EN |
|---|---:|---:|
| observed forms occurrences / types | 1 200 000 / 1 024 | 1 200 000 / 1 024 |
| raw bigram occurrences / types | 1 162 500 / 632 936 | 1 162 500 / 633 687 |
| raw trigram occurrences / types | 1 125 000 / 974 977 | 1 125 000 / 974 938 |

Large T9NG independently loaded with actual Node parser: version 2, 1 666 words, 3 493 bigram entries/1 371 keys, 14 trigram entries/8 keys, 0 VO, 14 712 gzip bytes / 32 572 raw bytes. Sparse synthetic vocabulary and distribution intentionally do not imitate release richness, and no old resources filled it.

### Actual SHA-256, reproducibility

All-adapter fixture cross-platform identical G1 stream, train/validation and actual dictionary/raw-count/T9NG artifact bytes. Code/toolchain specific receipt metadata may differ across environments; same-platform fresh replay checks all complete receipts and outputs byte-for-byte.

| Observed artifact | All-adapter Windows/Linux | Linux 100k |
|---|---|---|
| G1 intake.jsonl | ea525476438faa49ed7f4063ffe114be090ee3f701e71e0adaad52d3da2744c5 | ae6e5cfb448beb2b268783025e91d1eec15787d04767581f5c2068c7a8da99ae |
| G2 train.jsonl | 859a818812c397fe6f02babb5bfbe05de00cce51324354545ec23870439543ec | e34b3c7404c7f8b3618b68b3387a57eded7f92420087fad065bf546312def0b5 |
| G2 validation.jsonl | 779237e9a049cdc806066168c36e57eed9c92b4f9135737a93c93c1844fd0820 | 22d49fff6931e037a6b101726f3ccd28bf62b5afff1b9342e74fd22aa157c4a3 |
| G3 observed_forms.tsv | 50adacefa51bbd0f3c1b8cb82fcb832f4e7b0665df1be57073ca2c9a7a0bb242 | a95674c96d9f13909dd72eaac0d579b4c5fca26e305594ecfd219227d2aec4ca |
| G3 ru_dict.txt.gz | 7707dbe4b79104208bde8e1fc02e1e8088ea8e69b88380aa880918a840f22243 | 03c8c3a06f0ac8ab56c7d094884056aefc690e6447168a873e077229a420f0a9 |
| G3 en_dict.txt.gz | 045d31b070236bb1cfcf8f03f12dacc859c6cb9c7ea3707e989f5db217e6e393 | 37fac46809602e3a7ee8214cfe349dcfc0ce4e54a6bae3d7815030dba99fd84c |
| G3 raw_bigrams.tsv | 0f6735d4dd220c96622865a61989b41fd1564d7401b4f7cd28f1a8a92ddad75a | bfd77b98c574e39d9cebfecde9d2ed3107fa1d42e93f27d00d08aac39423a5ec |
| G3 raw_trigrams.tsv | 90ad3e3181ea116ed8be4d603d3dacd83a249591f1e11ea50035b0502530e578 | 1cd7ef4419c07a84e12908da03333798985631a8d90001ae2e35e678cd8c773e |
| G3 ngrams.bin.gz | 705c51457de3177b10df64372f4d9330b74b65d0af297d34fdb994972bb26b62 | 4a2476360220765b784b97b29dab048771d1fcc34295e08b418ee8e14557c184 |
| G3 uncompressed T9NG | 4e913685f339859f37b6f8afd086795b20844db7eab932abf636fa0fb2a6fb0a | dd9811609af77a1c5965b9a80d4cd43522336f0ca68813cb9b28196877ef2ce2 |

### Observed raw synthetic source evidence

Source receipts identify exact raw-member bytes, source revision and synthetic license/scope evidence (not actual source permission). All-adapter fixture manifest `0e795f6224116d714125725bfac2aa6b22f406fcd87d697681cbff769f965e9c`, scope `aec35ab0700e1144de580e42463b407821a9bb2ea99c0a29a44164c1edc08545`; 100k manifest `909b495350c334a4f9844248742e57151fae289ddcf42f8893ccabc67b59a450`, scope `ecf7a411f947bc5b5b15222956ac1779700844e091df926142f4e6c2130a90c4`.

| Profile / source | Revision SHA-256 | Artifact role / bytes / SHA-256 | Accepted / rejected records |
|---|---|---|---|
| all / `synthetic-tatoeba-cc0` | `f8736d96b949f011626e515310417f148e841206291760c28127bc17d1c506c0` | en_cc0: 1340 B, `c85e46aaa7e4cf32eb683888efc59244cab28d05980a16bd0faf5f86dbb4e849`; ru_cc0: 1358 B, `d6920c21c7b6cfd79c7e0d418000db18b9536b4c357807bb7ebb549c33fbc3d2`; sentences_base: 107 B, `a2b1a74ff9c931e4ec6e0927a9e4f5311ba2bd34295c27e1bcf5f18e4597cca6` | 46 / 2 |
| all / `synthetic-un-v1` | `c9acfaf8cd9e13081a2d9349d9a7c5ff45586332f4d4631581d955f4a0c172f9` | parallel_tsv: 15755 B, `6a2be06cd1a4d0e1072846637717c950a6ca442cb6927daab2a51b557af71f0b` | 48 / 0 |
| all / `synthetic-project-authored` | `ad2c5a04a8ab7a26cfffe131bb84c23e0d6b7dd24797b5ac9afc6e5ef4ee1694` | local_jsonl: 64608 B, `5538c307c4370bd4a1ea48beae2243a8eac7c43c7f2a8ce65aa75a9fc1540b8d` | 160 / 0 |
| 100k / `synthetic-project-authored` | `cfe56dd5301eb5d20c3f6d98979f9813da5fc4bcdcf43af4e5dbcc60a88a689e` | local_jsonl: 40384934 B, `e9b2a5ef666b2db0096c94fc16fdd53e3cb0c1bb267030064c44e95c1a87b8da` | 100000 / 0 |

Common synthetic license marker SHA-256 `7e2a5c3b2ee22b41fe722f1221762aff9443ea6e497b8c0cfe7c005cc4a6e5b1`; Tatoeba row exclusions missing_base=1, translation=1. Linux 100k G1 receipt SHA `650d2433a3854f07e3760ff4ac46302d85a5848915ff734445223d84eb8fd4b3`, G2 receipt `f47670b683be254dfbc09f2f79c1828f88b4aa095b2b8b73389e7554999e8958`, G3 receipt `b7388a295f4a978906eeb2cd9056abf5961f02856e3250c66c0cfc5026778149`, measured metrics JSON `3e586fdc2fad94d2fdcee93e5a141a03be39caffb61c544378af8ad1461737f1`. Combined final stage outputs and complete receipt were 286,777,966 bytes (exclusive of raw input, scratch DB and replay). Verified primary receipt bytes copied to the local Windows temporary evidence directory, not committed. No raw input or output binary/log is published.


Linux 100k replay: полный fresh replay при `PYTHONHASHSEED=842` после исходного `PYTHONHASHSEED=1` завершился `synthetic-verify-complete`; хэш обоих полных `pipeline_receipt.json` равен `0373267eb7bbbeb03568edd191ea813a007c90c011d6f4debf4104942956ff7a`. Все 12 stage-файлов и receipt byte-identical; сравнение выполнено по SHA-256 и повторной проверке exact inventory. No cache reuse.

## 5. Reproduce, synthetic only

From normal exact checkout, Python standard library and Node for production parser test. For Linux sparse test materialize only these modules, `scripts/build_ngrams.py`, `src/engine/04e_binary_ngrams.js`, `engine.js` (reference code, no data). Choose fresh private, local, non-reparse parent outside checkout; paths below are examples. No invocation of existing trainer/builder CLI.

Linux:
```sh
P=research/clean-corpus-native
T=$(mktemp -d)
python -B "$P/make_fixtures.py" --root "$T/input" --records 160 --profile all
PYTHONHASHSEED=1 python -B "$P/run_native.py" run --manifest "$T/input/manifest.json" --output "$T/run"
PYTHONHASHSEED=842 python -B "$P/run_native.py" verify --manifest "$T/input/manifest.json" --run "$T/run" --replay-output "$T/replay"
python -B -m unittest discover -s "$P" -p 'test_*.py' -v
# Use a fresh disk-backed private temp parent with sufficient free space:
python -B "$P/measure_native.py" --root "$T/bench10k" --records 10000 --words-per-record 32 --profile local
PYTHONHASHSEED=1 python -B "$P/measure_native.py" --root "$T/bench100k" --records 100000 --words-per-record 32 --profile local
PYTHONHASHSEED=842 python -B "$P/run_native.py" verify --manifest "$T/bench100k/input/manifest.json" --run "$T/bench100k/run" --replay-output "$T/bench100k/replay"
```

Windows PowerShell (small only while machine is used):
```powershell
$P = 'research/clean-corpus-native'
$py = Join-Path $env:LOCALAPPDATA 'Python\pythoncore-3.14-64\python.exe'
# Otherwise choose the actual local CPython executable, not a nonworking Store alias
$T = Join-Path $env:TEMP ('t9-native-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $T | Out-Null
& $py -B "$P/make_fixtures.py" --root "$T/input" --records 160 --profile all
$env:PYTHONHASHSEED='1'
& $py -B "$P/run_native.py" run --manifest "$T/input/manifest.json" --output "$T/run"
$env:PYTHONHASHSEED='842'
& $py -B "$P/run_native.py" verify --manifest "$T/input/manifest.json" --run "$T/run" --replay-output "$T/replay"
& $py -B -m unittest discover -s $P -p 'test_*.py' -v
& $py -B "$P/measure_native.py" --root "$T/bench-small" --records 160 --profile all
```

Stage-by-stage commands (synthetic, with new dirs):
```text
python -B research/clean-corpus-native/intake.py --manifest <input>/manifest.json --output <new-g1-dir>
python -B research/clean-corpus-native/process.py --input <g1-dir> --output <new-g2-dir>
python -B research/clean-corpus-native/ngrams.py --input <g2-dir> --output <new-g3-dir>
```

## 6. Before real intake: concrete next gates, not an executable real command

This branch intentionally has zero real admission path; passing an approved flag/rewriting synthetic identities is not authorization. After the main Dot G0:
1. Freeze a separate versioned reviewer-approved allowlist/decision evidence mapped to existing `clean-corpus-registry` v1: primary publisher, immutable exact source revision/member inventory, hashes and sizes, item/language/license scope for text/dataset/cache/derive/dictionary/NG/morph/train/distribute separately, explicit exclusion and privacy requirements. Reject unknown/mixed sources and ambiguous Tatoeba CC0/base provenance, don't fetch unapproved corpora to filter them locally. The real UN release wire/alignment and rights must be pinned; project-authored source must have explicit author/license provenance.
2. Implement **separate reviewed real admission** using those exact G0 approvals and trusted policy rather than synthetic flags; verify gates before real artifact access; real input stays offline/read-only and only exact approved local shard paths/bytes are opened. If review does not resolve source/bytes/rights/privacy, exclude or block. Use scoped source and artifact registry binding, signed/independently verified human decision as appropriate; no auto-approval from metadata. No real operation today.
3. First real pilot in isolated fresh directory with explicit G0-approved quota (e.g. a reviewed target of hundreds of docs per language or <50k lexical tokens; actual quota/approved source subset determined by G0, not this example). Record attempted/accepted/rejected per source/member, measured token/lang balance, actual family grouping, approved decontamination and privacy review, output hashes. Check no source, rights or cache fallback; do not lower production threshold to force a binary. Independent verify and replay, manual review of observed output provenance, no runtime install.
4. Increase quota only after passing these real gates; preserve exact config and approval, no silent source substitution. 10k/100k synthetic measurements inform disk/CPU staging, not actual yield or quality. Run larger phases on idle/separate hardware, measure disk/journal/candidate caps and reject high-skew or quota shortfall safely. Reconcile actual dedup losses and per-source counts; use same filtered train-only lineage for dictionaries/NG/future G4.
5. Keep G3 VO/POS and morphology/overlays blocked until separately approved clean dependency with license and revision, native decontamination and registry closure verified. G4 training has its own gates; no historical resume/distillation and no production replacement or release claim from this branch.

**Status:** architectural and executable synthetic G1–G3 validated. Real intake and real G3 output, clean POS/VO, genuine registry release closure, model/benchmark/product acceptance remain unresolved until approved gates. No modification to runtime, production dictionaries/weights, versions, thresholds, other branches or restricted test inputs.
