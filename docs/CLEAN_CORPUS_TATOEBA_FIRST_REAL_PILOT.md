# Первый реальный Tatoeba Q0–Q2 пилот — 24.12.2026 UTC

**Результат: реальный изолированный пилот COMPLETE; НЕ замена production, НЕ обучение, НЕ разрешение дистрибуции/публикации, НЕ закрытие P0-04.** Выбран более полный native adapter локального агента: [177cdf20373a5223d34ecadee6aa4d33d5bafc30](https://github.com/Qrandy1/T9/commit/177cdf20373a5223d34ecadee6aa4d33d5bafc30), [отчёт](CLEAN_CORPUS_TATOEBA_ADAPTER_REPORT.md). Независимая ограниченная приёмка exact clone: 72 PASS / 1 platform skip (73 tests); 13 code digests checked, отдельная независимая review receipt до получения реальных файлов. Альтернативный root adapter 9aa4a2f оставлен в резерве, не смешивается с выбранной реализацией; Savant [50d6a35](https://github.com/Qrandy1/T9/commit/50d6a355bd779a273aab1c0719407348782b3cc6) подтвердил P1 Windows short-name alias именно в резервной реализации 8fab030; этот вариант не использовать в real mode. Реальный пилот на Linux в отдельном приватном каталоге вне Git.

## Фактическое получение и допуск

Scope [G0](https://github.com/Qrandy1/T9/blob/306672d0b8dd4139207ccb7037d3dd131e8629c7/docs/CLEAN_CORPUS_G0_FIRST_SOURCE_PACKET.md): четыре точных official RU/EN CC0 и base members. Получены в приватный quarantine после независимой review, index до/после совпали с 19-Dec-2026. Только официальные HTTPS URLs, без redirect, точный суммарный compressed размер 15 443 897 B; actual captured compressed/decompressed SHA/size. Applicable public license evidence сохранено отдельно. Владелец явно подтвердил обработку фактически полученного манифеста после capture (24.12.2026 18:24 UTC), только локальные Q0/Q1/Q2 и до 250k train lexical tokens/язык, без обучения/дистрибуции/production. Private receipts/evidence не опубликованы. Хэши связывают байты, не являются сертификатом права на каждую строку.

| Member | Bytes compressed/decoded | Compressed SHA-256 | Decoded SHA-256 |
|---|---:|---|---|
| ru_cc0 | 518547 / 3029949 | `4ad09c5a2e111966483264a45a9f674bb04a652e887a5fc2c1dfe03ce2f22f56` | `f41af8358802df6c3a46276e55351ab95c749267ae8ef801a75feb136c725146` |
| en_cc0 | 1288887 / 4736291 | `5f618742ccf2485934b2f56573d6b4f61bc7a6ccc6e87e0c12ddb6a47f554cfa` | `da8dfb7921eb811424bbc4d28d2caf91d1a3858d7a80ee19522f36e90ccb0134` |
| ru_base | 6823416 / 18855738 | `42212758288d197af1fac059059da3c5a746e5f2de9fc95c73bf8d9085fff514` | `b207c752d647604764b0a690fbe0595fab14dd1ba991a5b5fe5d64c831d86d01` |
| en_base | 6813047 / 23852607 | `0083fd07369b6040d252da49821ed8171e5d4577291cc9b72e3ada4b78d2a953` | `4250d022680f9b8f47dfc8437b74326ace1eb5985616f891156c8921e9f87602` |

Review SHA `c95cf0108b7fda86084143c21246cbc4dfb5612a9dd551cc3a53f5760df35da6`; actual manifest SHA `7268442f653c70de4a84f7d6f8871f823dcc01e640ec981af529cef3aca17d10`; actual authorization SHA `b97a438d176dd1fcbcba2c5d3aa547feae2815873bcd25f3c0982f8247aa2676`; complete receipt `822472c06afa725d200466a686656fca07f24106113fbaf047b7827b2f05a789`; quality receipt `bc191c689f509cc5b0ef50c7b11429877a8f51078c6261bc8e2f7ab93bd77797`. CPython 3.12.16 Linux x86_64, SQLite 3.55.0, Unicode 15.0.0, zlib 1.4. One actual approved run; no unnecessary second real replay. Receipts and artifacts privately preserved.

## Q0: observed source and filtering

| | RU | EN | Total |
|---|---:|---:|---:|
| Actual text rows | 23,152 | 41,516 | 64,668 |
| Admitted originals after conservative filters | 20,976 | 39,045 | 60,021 |
| Rejected | 2,176 | 2,471 | 4,647 |
| Eligible lexical tokens before dedup/split | 170,006 | 514,794 | 684,800 |
| Distinct eligible observed forms by declared language | 27,418 | 39,315 | not additive |
| Median eligible tokens/row | 6 | 8 | — |

Reasons: RU 922 short, 1214 suspect quotation/personal text, 32 suspicious identifiers/markup, 6 unsupported script, 2 declared-language mismatch; EN 369 short, 2009 suspect quotation/personal text, 10 suspicious identifiers/markup, 1 unsupported control, 82 unsupported script. No missing/unknown/translation rejections observed in this particular exported CC0 input. Conservative screening does not establish absence of personal data or third-party rights; private output not distributed.

## Q1: split and quota

Train 34,537 rows, **RU 124,644** and **EN 250,000** lexical tokens (374,644 total). RU shortfall 125,356 relative to 250k target. Validation 14,949 rows, RU 42,005 / EN 128,411; quota excluded 10,313 groups, RU 1,505 / EN 136,441; no moving to validation. Exact duplicate rows 101, near union edges 120; verified pairs 1052. Observed cross-split family / declared family / scoped document / normalized exact = 0. DEV whole normalized exact and 5-gram overlaps in train = 0 on checked lists (not semantic leakage guarantee). Train SHA `312eaa8e536ad9880ea00ef58b08d3398fd57cba5769faff00a95a4516c6a349`; validation SHA `d44a41e375108a59a0a6f3f8fbb477c86a492fc485271fa08824281b12b9f76a`.

## Q2: actual diagnostic, not final quality

Candidate T9NG v2 gzip **25,214 B** / raw 44,100; vocab RU 832 EN 1061 (1893), 3420 bigram entries, 1711 trigrams, 0 VO (separate POS/morph gate). Native JS parser and independent decoder agree. Gzip SHA `30a05537dff83bb199cb314121633de74ef45c56ac42124230dd30b2f163e8a1`. Isolated candidate-only DEV Predict: 215 cases, target in vocab 50, top-1 12, top-3 13, top-5 14, MRR .06066; KSR coverage-only: 817/927 observed form hits, 473 NG vocab hits, 54/834 next-token top3. **Not full engine quality and not comparable to shipped Predict/KSR.** No production resources loaded in diagnostic, no old fallback. G1 receipt SHA `77e5de05409324e0c8c77a317977f0d5ddf16c96cb0f9e7e61e033a196a4fdb3`; G2 `7b14d64d30e62d5c9e80ee987b64f9c7e36b5b1a4ad9f99019744b0bc2e343f6`; G3 `24eedfde426a27a50fded8f303bb107d366bceda568ddf6a531f3ee0337dfb85`.

## Decision

Real provenance-first pipeline works and provides actual measured inputs/outputs; this small source alone is insufficient to replace old shipped N-grams, particularly RU. Complete receipt means Q0–Q2 experiment finished, not production quality, training or distribution rights. Next: targeted source expansion with separately scoped permission if the old resource lineage cannot be recovered; reuse this verified path, do not repeat broad audits. The owner selected **Firefox/AMO-first** and is simultaneously pursuing targeted final V2 provenance recovery. No Chromium publication gate for first release. No training or production replacement without separate decision. No raw text, sample rows, model/dictionary/N-gram artifacts, ID lists, private paths or chats committed.
