# T9 — точный Tatoeba CC0 adapter и подготовка первого пилота G1–G3 (24.12.2026)

**Статус: SYNTHETIC VERIFIED, REAL INTAKE NOT AUTHORIZED / NOT EXECUTED.** Отдельная ветка `feature/clean-corpus-tatoeba-adapter` от `fddb5838b50336ae38fb08ba83fc6c5b9f7736de`. Код и тесты, проверенные на обеих платформах: `75601d0027c435826c05cafa13804e0f7a2f4ecf` (Linux scratch commit `779c6464585976f76ad0b064ea12df40b5dc893a` имеет побайтово совпадающий адаптер и тест; сравнение code map подтвердило все 13 идентичностей). G0: [CLEAN_CORPUS_G0_FIRST_SOURCE_PACKET.md @ 306672d](https://github.com/Qrandy1/T9/blob/306672d0b8dd4139207ccb7037d3dd131e8629c7/docs/CLEAN_CORPUS_G0_FIRST_SOURCE_PACKET.md).

Владелец согласовал только четыре кандидата из G0, с получением реальных архивов после независимой приёмки точного адаптера. В этой работе получено **0 реальных архивов**, обработано **0 реальных записей**, не выдано ни одного operational approval/review receipt. Metadata-contract positive test использует только объекты под mock в памяти, без записи разрешения и без чтения corpus bytes. Реальные хэши, actual acceptance, качество, права и пригодность для релиза неизвестны. Исторические данные, production assets, модели, runtime, пороги, DeepSeek, RELEASE_TEST, research/neural-error-detector и другие ветки не изменялись/не использовались. Никакой публикации сырого или производного корпуса.

## 1. G1 — официальный контракт, provenance и безопасный допуск

Проверено по [официальной странице форматов](https://tatoeba.org/en/downloads), [CC0 contributions](https://en.wiki.tatoeba.org/articles/show/cc0-contributions) и [G0 packet](https://github.com/Qrandy1/T9/blob/306672d0b8dd4139207ccb7037d3dd131e8629c7/docs/CLEAN_CORPUS_G0_FIRST_SOURCE_PACKET.md). CC0 text: четыре TSV-поля `id, lang, text, last_modified`; base: два поля `id, base`. Base `0` original, canonical positive ID translation, literal `\N` unknown. Только UTF-8, LF (CRLF допускается shared decoder), strict BZ2 (один целый member, без trailing garbage / multistream), дата календарно валидная в формате `YYYY-MM-DD HH:MM:SS`. Timestamp shape проверен fixture, а не фактическими байтами publisher; при неожиданной actual схеме — STOP и review, не угадывать. В real timestamp не позднее дня generation; в synthetic только искусственные ID >= 900000000000000000 и дата 2000-01-01.

| Роль | Exact relative path / URL suffix | Index timestamp | Bytes G0 |
|---|---|---:|---:|
| ru_cc0 | rus/rus_sentences_CC0.tsv.bz2 | 2026-12-19 06:35 | 518547 |
| en_cc0 | eng/eng_sentences_CC0.tsv.bz2 | 2026-12-19 06:35 | 1288887 |
| ru_base | rus/rus_sentences_base.tsv.bz2 | 2026-12-19 06:53 | 6823416 |
| en_base | eng/eng_sentences_base.tsv.bz2 | 2026-12-19 06:53 | 6813047 |

Base URL `https://downloads.tatoeba.org/exports/per_language/`. 15 443 897 compressed bytes по G0 metadata, не фактически получено. Другие URL, member, generation, origin, CC BY, archive общего языка, translation links, user profiles — запрещены. При смене weekly snapshot нужна новая согласованная G0; нельзя подставить свежий dump с похожим именем. URL сам по себе не immutable; revision = SHA-256 canonical manifest с exact compressed/decompressed bytes+SHA, before/after index metadata, UTC, optional HTTP Last-Modified/ETag, license evidence fingerprint. Если HTTP Last-Modified указан, требуется та же дата/минута. Лицензия принятого источника заявляется CC0-1.0 только в real mode, не на все записи Tatoeba; [terms](https://tatoeba.org/en/terms_of_use), [CC0 legal code](https://creativecommons.org/publicdomain/zero/1.0/legalcode.en).

`tatoeba_pilot.py` — отдельный entry point. `intake.py`, `process.py`, `ngrams.py` и обычный `run_native.py` CLI остаются synthetic-only; обычный G2/G3 не принимает publisher-pilot receipt. Internal calls требуют конкретного admission object. Для нового режима `real-tatoeba-pilot` предшествуют две независимые квитанции: review of exact adapter code before acquisition и owner actual-byte authorization после acquisition/capture, соответственно pinned review SHA и pinned authorization SHA от доверенных людей вне этой программы. Ни один флаг не включает реальный доступ. Нет issuance/generation approval command, загрузчика, сети, fallback, old legacy data. `--mode synthetic` требует только fixture license, invalid example URL, exact fixture date/ID; настоящие строки нельзя просто переложить в synthetic. Scope: text_use, dataset_assembly, cache_storage, dictionary_derivation, ngram_derivation — только локально. Model training, morphology derivation, distribution всех видов запрещены.

**Fail closed:** глобальная disk-backed SQLite PK для base ID (две раздельные языковые таблицы входные, один global identity check); duplicate даже identical, conflicting ID, same ID in both language members, CC0 duplicate, wrong language/base language, self-base, некорректная дата/колонки/encoding, drift snapshot — весь run отказан. Missing base, unknown base, перевод — отдельные счетчики, текст не попадает в intake. Unmatched base metadata допустима (не-CC0 IDs), base bytes не участвуют в лексических счетах. На принятой строке сохраняются original ID, ISO3 member language (нормализовано ru/en), last_modified, base=0, text member SHA, base member SHA и manifest revision; downstream сохраняет scoped ID/семейство и text SHA. G1/quality receipts не содержат rejected text/ID списков. В G1 до записи применяется консервативная санитарная проверка цитат/персональных фраз, identifiers/links, скриптов и коротких строк; G2 повторно нормализует, исключает known DEV. Это эвристика, **не** доказательство отсутствия PII/чужого текста. G0 human rights/privacy sampling остаётся необходимым.

Использованы прежние Linux dirfd O_NOFOLLOW/O_NONBLOCK/no-replace rename и Windows handle-based no-reparse/fixed drive/non-hardlink/no-replace. Любой output/input только в приватной замороженной папке вне checkout. Empty sandbox guard .git не считается репозиторием; настоящие gitfile, symlink/reparse, непустой .git запрещены. Отсутствие platform primitives останавливает запуск. Trust boundary: оператор контролирует filesystem, immutable quarantine и внешние pins; receipt SHA не является цифровой подписью уполномоченного лица. Не защищает от произвольного выполнения/переписывания Python тем же UID. В реальном режиме не подставлять локально сгенерированные одобрения.

## 2. G2 — Q0/Q1, границы квоты и decontamination

После G1: G2 exact/near dedup (глобальные declared family/source+document identities, token hash с byte comparison, disk prefix-join exact trigram-set Jaccard >= 4/5). Family groups назначаются deterministically SHA rank, val 25%, до статистик. Quota применяется *после* семейного split: whole train components в стабильном порядке; если любой language lexical count пересечёт cap 250000, весь компонент исключается в quota_excluded; не переносится в val, не дробится, не дополняется копиями. Проверка cap по actual token scripts, не по языку строки; отдельный recount train/val на SQLite проверяет family/declared-family/scoped ID/exact token overlap = 0, DEV 5gram и exact sequence = 0, rows/lexical counts, shortfall. Сводка Q0 содержит publisher per-language rows/accepted/rejected reasons, eligible token counts, distinct observed-before-dedup, length histogram/median, G2 dedup/stat accounting, decoded member hashes; Q1 — recount, groups, quota exclusions, hash disjointness. Q0 stats не являются inputs G3.

Два неизменённых DEV script-literals (только `scripts/benchmark_predict.js` array CASES и `scripts/benchmark_ksr.js` array SENTENCES) прочитаны как данные в isolated VM, не выполняются benchmark scripts, не загружаются shipped data. Только 575 5gram digests и 326 whole normalized/exact sequences используются до split для исключения, не для улучшения counts. Синтетический probe подтвердил исключение known 5gram/exact; independent audit zero overlap. Это не semantic decontamination, не гарантия против парафразов/коротких частичных совпадений. Закрытый RELEASE_TEST не читался. Historical holdout / продвинутая cross-corpus decontamination остаются gate перед более широкой приёмкой.

## 3. G3 — Q2 train-only и DEV diagnostic

G3 считает observed forms, raw contiguous bigrams/trigrams только выбранного train, byte-verifies validation (не использует для counts). Производственные smoothing, quantization и limits не изменены; pure parity tests из native baseline также проходят. Candidate T9NG v2 проверен независимым decoder и штатным `engine.js::parseCorpusNgramsBuffer`. VO=0, clean POS/morphology запрещён до отдельного gate. Если не хватает допустимых N-gram candidates или gzip budget — диагностическое состояние blocked, exit 2, без бинарника и без claims production readiness. Q2 по DEV оценивает **только** coverage observed forms / NG vocab, next-word top3, Predict target coverage/rank/MRR на candidate-only quantized bi/tri followers; не полный production Predict/KSR: no legacy fallback, no history/ranker/embeddings, no production corpus/baseline loaded. Синтетика искусственных слогов ожидаемо даёт ноль hits, не дефект её механики и не реальное качество.

## 4. Проверки и observed synthetic evidence

| Проверка | Windows | Linux (отдельный cloud CPU) |
|---|---|---|
| Toolchain | Python 3.14.3, Unicode 16.0, SQLite 3.50.4, zlib-ng 1.3.1, Node 26.13.1 | Python 3.12.16, Unicode 15.0, SQLite 3.55.0, zlib 1.4, Node 24.24.0 |
| Full native suite | 73 tests, 70 PASS, 3 skip (symlink privilege; junction/reparse PASS), 36.508s | 73 tests, 72 PASS, 1 skip (Windows-only junction), 4.026s |
| Small exact publisher fixture | 128 good-generated records/language + controls; 276 CC0 rows; 260 accepted, 16 rejected; 4 dedup drops; train 192 docs/6144 lexical tokens; val 64 docs/2048 tokens | identical data and Q0/Q1/Q2 hash |
| Small replay seeds 11,22 | byte-identical complete receipt | same; elapsed 0.561s / replay 0.592s, peak child 42 700 / 42 296 KiB |
| Large fixture | не запускался на ПК владельца | 24 020 text rows, 24 004 admitted, 768 128 eligible tokens before dedup; 19.601s, peak child RSS 41 716 KiB; replay 20.475s, 42 676 KiB |
| SIGKILL | controlled exception after G2, no COMPLETE and successful fresh retry covered suite | killed -9 after G1, verify refused exit 1, new-output retry (seed 33) same complete receipt |

Linux peak is max child RSS from resource.getrusage(RUSAGE_CHILDREN), not summed concurrent process memory. 30 new tests (31 including empty sandbox guard) cover malformed data, unknown/missing base, duplicates, ID conflicts across files, dates, synthetic/real separation, unused scope, stale receipt/review time, pre-read capture refusal, SHA drift, wrong URLs/index, DEV exclusion, quota, tampered/partial output. Initial Linux test caught empty protected .git guard false positive; fixed fail-closed checkout detection and added regression test. No heavy test on user PC.

**Large Q0:** each language 12 010 CC0 lines; 12 002 admitted, 8 rejected (missing base 1, unknown 1, translated 1, suspected quote/personal 2, identifier 1, short 1, unsupported script 1). 384 064 eligible tokens and 1025 distinct eligible forms per declared language; median 32. Exact dup 2, near union edges 2, 4 dedup drops /128 tokens. 24 000 groups.

**Large Q1:** train 15 624 documents/groups, RU 249 984 and EN 249 984 (16 below cap each); validation 6000 groups, RU 98 144 / EN 93 856 lexical tokens; quota excluded 2 376 groups / 76 032 tokens (RU 35 872, EN 40 160). No reassignment to validation. Family, declared_family, source+doc, normalized exact cross-split counts all 0; DEV exact and 5gram overlap train 0; kept-split distinct forms RU 1024 / EN 1024.

**Large Q2:** T9NG v2 u16, 40 NG vocab (20+20), 31 bi edges/11 keys, 14 tri edges/8 keys, 0 VO, 672 raw bytes/402 gzip bytes. Native JS parser and independent decoder agree. Predict diagnostic 215 DEV cases, 0 target NG hits, MRR 0; KSR coverage diagnostic 93 sentences, 927 lexical tokens, 834 next-token contexts, 0 hits/top3; intentionally invented words. No production comparison or release score claimed.

### SHA-256 (synthetic only)

| Evidence | SHA-256 |
|---|---|
| Small fixture canonical manifest | ad46c613e16c10f343c25723ac17a175135a9ef8ba03054390a874b0baa450af |
| Windows small complete receipt, both seeds | 1e19d775b19a817d9b3d07a2e4085ddeaa4072716effe11d9d8e6b5dd9d1c40f |
| Linux small complete receipt, both seeds | 9d4702a71376781b01463d11312ad5bf1526cd2ac78e33c5ea4f57c203419d5f |
| Small Q0/Q1/Q2 receipt (Windows = Linux) | 9caaf46b306c9def1e9de11eb196ee9e312310678c71455a3cc8222162a93727 |
| Small train / val | 0801b3d6d8c43f05d99dd6330d19bc6c3a44b830a5b2056f151f8187679523fd / ac58bd5f3dad56c6c4ae71dc6fcaae18c302624cdcc11c2dfc3640be4ef961cb |
| Small binary gzip | 705c51457de3177b10df64372f4d9330b74b65d0af297d34fdb994972bb26b62 |
| Large manifest | 2450182231205d99a9df345c0ad8e6c108054a36b721392051ea9f3a272aa87a |
| Large complete receipt (seeds 11,22,33 crash retry) | 61a65eed73a36b7fa11c0e23ef8eb2fd617bbb46da458ecfa2b500515c4d8e64 |
| Large Q0/Q1/Q2 receipt | 486a0237b60fdc1d3ab88f43ae718ad44ddd1deceb09ef66d1df0ea88adaca7d |
| Large train | b6616d785f3126a1b76a3581931e1b0105f6f8bfd3327c3a60542aee40d82ab5 |
| Large validation | d4cc6b9ba2e68b3b88854c543427b20ca27e0715e80732b7a387843164e2920a |
| Large G3 observed forms | 3c421da02930d22520c1f9ec14227e58e13a05fe91840294824cbc02ceaddc8d |
| Large G3 raw bi / tri | b6111f4b05520ef09a07e22624833d4e7365e077626f90699020801424d5ac52 / 919a29b85717db11570b0db4107e056178e0c8d976a36de097ea59677fcbc1ad |
| Large G3 binary gzip | fb929f32ba23220f5203cb776e8e7c0b20850c6648748abbea84cfb125f323af |
| Final adapter source | 9cbb42f556b1ee086dc76e64083f62d6d2712af924f91c0d452c8c0fd9771675 |
| Final tests source | 8d16a5f3fde6898a2c85916c7b710057d74c35dcda70e029a87c3bc98b233189 |
| Private Linux receipts archive (verified copy local, 84 312 bytes) | e043cca9433eacc2e7763810e11eea854808a7c1bf5818af14472465eb44101d |

All 13 code digests Windows/Linux exactly agree. 11 of 13 small output files are identical bytes (all data files, G1/quality receipts); G2 receipt records Unicode database differences and G3 chains G2 receipt hash. Complete receipts bind toolchain, hence not expected cross-platform equal. Verification on each same toolchain compares full receipts and all exact files; no reuse of partial. The Linux evidence archive contains 13 verified file digests + SHA256.json, private local file `%TEMP%/T9_TATOEBA_SYNTHETIC_LINUX_EVIDENCE_e043cca9.tar.gz`; only synthetic aggregate receipts/manifests/verification metadata, no texts/binaries. Raw synthetic outputs stayed in temporary directories.

## 5. Runbook (reviewer first; no real commands executed here)

Run from `research/clean-corpus-native`, Python 3.12+ and Node on PATH. Use private ordinary local non-reparse temp paths outside any actual git worktree. Paths below illustrative. Existing output root is refused; choose fresh output.

**Linux synthetic reproduction:**

```bash
d=$(mktemp -d)
python -B -m unittest discover -v
python -B tatoeba_fixture.py --root "$d/fixture" --per-language 128
PYTHONHASHSEED=11 python -B tatoeba_pilot.py run --mode synthetic --manifest "$d/fixture/manifest.json" --output "$d/run"
PYTHONHASHSEED=22 python -B tatoeba_pilot.py verify --mode synthetic --manifest "$d/fixture/manifest.json" --run "$d/run" --replay-output "$d/replay"
# Larger quota proof; on separate Linux only, not during benchmarks on Windows:
python -B tatoeba_fixture.py --root "$d/large-fixture" --per-language 12000
PYTHONHASHSEED=11 python -B tatoeba_pilot.py run --mode synthetic --manifest "$d/large-fixture/manifest.json" --output "$d/large"
PYTHONHASHSEED=22 python -B tatoeba_pilot.py verify --mode synthetic --manifest "$d/large-fixture/manifest.json" --run "$d/large" --replay-output "$d/large-replay"
```

**Windows PowerShell:**

```powershell
$d = Join-Path $env:TEMP ('T9-tatoeba-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $d | Out-Null
python -B -m unittest discover -v
python -B tatoeba_fixture.py --root "$d\fixture" --per-language 128
$env:PYTHONHASHSEED='11'
python -B tatoeba_pilot.py run --mode synthetic --manifest "$d\fixture\manifest.json" --output "$d\run"
$env:PYTHONHASHSEED='22'
python -B tatoeba_pilot.py verify --mode synthetic --manifest "$d\fixture\manifest.json" --run "$d\run" --replay-output "$d\replay"
```

**Real - only AFTER independent acceptance of exact reviewed code. No download/capture executed.**

1. Curator/reviewer rerun tests, hash checks, inspect gate/failure behavior and exact code at the final branch SHA from handoff. `python -B -c "import tatoeba_pilot as p; print(p.i.canonical(p.official_code()).decode(),end='')"` yields 13-file code map, not a permission. Independently issue private canonical `review-receipt.json` if accepted (not produced by this work). Require schema_version integer 1, decision exactly `adapter-accepted-synthetic-only-before-acquisition`, g0_packet full SHA above, review_commit full reviewed Git SHA, reviewed_code exact map, reviewed_at_utc ISO `YYYY-MM-DDTHH:MM:SSZ`. Reviewer sends its SHA-256 via trusted separate channel. Do not self-create review. Compare curator hash by `Get-FileHash` (Windows) or `sha256sum` (Linux). Any code change invalidates review.
2. Only under that review + owner original scope, separately acquire the four official files in an immutable private quarantine outside repo. **No downloader in this tool.** Verify official index pre/post for exact date/time/size, enforce HTTPS allowlist and no unrelated redirects, byte/time limits; do not acquire if snapshot changed. Keep raw bytes, license evidence, optional HTTP headers privately. `license-evidence.txt` actual archived applicable evidence (not fixture marker). `acquisition.json` canonical UTF-8 sorted compact JSON plus LF, schema_version 1, g0_packet exact SHA, generation 2026-12-19, members exactly 4 named roles from table. Each member has precisely `path, bytes, url, index_last_modified, index_before, index_after, retrieved_at_utc, http_last_modified, etag`; `index_before`/after each `{"bytes": <actual exact G0 integer>, "last_modified": "<G0 time>"}`; retrieved_at_utc actual after review; HTTP header value string or null if absent. Archive index/evidence privately, never invent. If actual issuer file format or metadata differs, STOP and new reviewed adapter/G0. No fallback.
3. Capture exact compressed/decompressed SHA locally; no permission issued at this step. With externally supplied trusted REVIEW pin, review receipt path and quarantine path (same CLI on both platforms):

```text
python -B tatoeba_pilot.py capture-real-manifest --quarantine <private-quarantine> --review <review-receipt.json> --review-sha256 <trusted-review-sha256>
```

Capture verifies code and review chronology before member reads, exact roles/source/sizes/index, license evidence, secure streaming decompression and same-descriptor rehash. Writes only new immutable `manifest.json` and produces manifest SHA. Does not train or build anything. Capture itself never downloads. Re-evaluate actual evidence, review the manifest and privacy plan. Owner/reviewer must issue a *separate* canonical actual-byte authorization file; no template with valid approval is shipped. Exact fields: schema_version (1), mode (`real-tatoeba-pilot`), decision (`owner-approved-after-independent-adapter-review`), review_commit, reviewed_code, review_receipt_sha256, g0_packet, manifest_sha256, scope, denied_scope, train_token_cap_per_language (250000), approved_at_utc (actual UTC >= all acquisition timestamps). scope exactly ALLOWED, denied_scope exactly DENIED as source constants, no additions/reorder; independent `review-receipt.json` must be co-located with authorization file. Obtain its SHA-256 separately from trusted owner/reviewer. Hash pins are approval bindings for a trusted operator, not authentication of identity by themselves.

4. Preflight, local isolated run and deterministic replay (replace placeholders with actual local paths / genuine external pin; current request does not authorize running these now):

```text
python -B tatoeba_pilot.py preflight --mode real-tatoeba-pilot --manifest <quarantine/manifest.json> --authorization <authorization.json> --authorization-sha256 <trusted-authorization-sha256>
python -B tatoeba_pilot.py run --mode real-tatoeba-pilot --manifest <quarantine/manifest.json> --authorization <authorization.json> --authorization-sha256 <trusted-authorization-sha256> --output <new-private-output>
python -B tatoeba_pilot.py verify --mode real-tatoeba-pilot --manifest <quarantine/manifest.json> --authorization <authorization.json> --authorization-sha256 <trusted-authorization-sha256> --run <private-output> --replay-output <new-private-replay>
```

Preflight validates permission and metadata only; actual corpus checks occur on run, before each exact member parse and after. No real bytes read by legacy synthetic entry point. Always use private stable paths, never copy outputs to production. Review Q0/Q1/Q2: actual count reconciliation, rejected reasons, privacy/rights screening, exact/shard provenance, cap and split zero overlap, parser status, actual DEV coverage and shortfall. Stop on any metadata ambiguity, invalid/corrupted file, count/digest mismatch, shortfall making diagnostic meaningless, or blocked/no candidate. Do not increase cap/allowed domains automatically. First pilot does **not** authorize model training, POS, distribution, production replacement, G4, or closure P0-04. Q3/domain expansion only independently reviewed. The curator should explicitly accept/reject the adapter before real acquisition; handoff is not acceptance.
