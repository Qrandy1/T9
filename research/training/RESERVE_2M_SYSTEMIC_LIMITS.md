# T9 G4: системные ограничения reserve-корпуса 2M и план следующего mixed G2

**Дата:** 2026-12-25
**Ветка:** `feature/savant-clean-v2-training-bridge`
**Последний коммит перед отчётом:** `bb190b103cd4894d3e6100cd0566845b56928090`
**Что НЕ делалось:** реальный корпус не скачивался, реальное обучение не запускалось, individual DEV/holdout случаи не читались, production-код/веса/словари не менялись.

## 0. Короткий вывод

Reserve 2M **технически доведён до конца**: G2→G4 adapter, 2040/2040 шагов обучения, T9NL export и исправленный parity прошли; nine-resource candidate собирается и его парсеры работают.
Но по качеству это **NO_GO_FAILED_QUALITY**:
- Predict DEV Overall Top-1: **41.4%** против прежних **80.9%** (**−39.5 п.п.**).
- KSR DEV fixed-context Top-1: **21.7%** против **30.9%** (**−9.2 п.п.**); Top-3 **31.0%** против **38.9%** (**−7.9 п.п.**).
- Basic autocorrect: **105/112** против **112/112**; Hard: **116/121** против **121/121**, Hard FP **18/184 (9.8%)** против **0**.

Главные системные причины — не один сломанный парсер, а **дефицит объёма и покрытия**:
1. Это **2 000 000** train-токенов (1M RU + 1M EN) против **47.5M** токенов у прежней Neural v2 (**4.2%** объёма) и против ~**41M** токенов у прежних T9NG.
2. **50.4% train-документов** (129 040 из 255 860) и **30.1% lexical-токенов** (602 726 из 2 000 000) имели длину 4–7 encoded-токенов и **не попадали в обучение** из-за жёсткого порога `DocumentChunkSampler` (`dlen < 8`). Это общий кодовый барьер; в ветке добавлен отдельный патч `CleanDocumentChunkSampler`.
3. **Train-only vocab** заполнил 60 000 мест, но 122 545 уникальных train-форм → 59 995 лексических мест в vocab; 62 550 типов (51.0%) и 67 091 вхождений (3.35%) ушли в `<unk>`; в validation после OOV-induced исключений всё ещё **47 904 `<unk>` из 935 393** (5.12%).
4. **T9NG sparse**: 7 693 слова, 5 785 bigram-ключей / 15 303 записи, 10 625 trigram-ключей / 16 075 записей, 319 VO-ключей / 428 записей — это 16–31% ключей/слов от прежнего T9NG и 2.6–14% записей. Runtime thresholds, рассчитанные на большой корпус, часто не срабатывают.
5. **Короткие документы и фрагментация**: средняя длина train-документа 9.24 encoded-токена (7.82 lexical), 1.43 run/документ, 5.47 токена/run; 92.4% документов короче 16 токенов. Короткие контексты не дают модели/NG достаточно истории; при этом 67.8% nominal-позиций шага (`8192 − 2637.5`) не являются loss-bearing targets.
6. Прежние N-граммы и словари были построены на существенно большем объёме и более широком домене (включая формальные данные); в reserve **нет UNPC вообще** (0 токенов), а 64.6% train-токенов — Tatoeba attributed originals.

**План:** следующий чистый mixed G2 должен дать минимум **10M lexical train (5M RU + 5M EN)** с прохождением нового G4 adapter и **100% коротких документов** через исправленный sampler; целевой масштаб — **20M+20M (40M total)**. Фактическое соотношение источников задаёт G2; G4 не придумывает source-квоты. После получения корпуса повторить adapter → G4 → JS parity → девять ресурсов → неизменённые DEV gates.

## 1. Источники фактов (только aggregate receipts)

Ниже использованы только агрегатные файлы; individual DEV/holdout примеры не открывались.

| Источник | SHA-256 / размер | Что берём |
|---|---|---|
| `T9_reserve_nine_resource_FINAL_DIAGNOSTIC_private_NO_GO.zip` → `FINAL_DEV_AGGREGATES.json` | `647109c32dc0d48c2f4507a99147b1937287a7b9f2a13705448a16f86cb1fc60`, 12 527 B | Predict/KSR/basic/hard/morph/browser aggregate lines, historical comparison |
| `FINAL_REPORT.md` | `90fe4e36791b9dc3beaf43f040360e56a5ad07dc326933a14f7e72caeae2ad5f`, 18 211 B | Nine-resource intake, stage, quality decision, rights/stage status |
| `input/receipts/g2.json` | `e50fa3bbb535d1b606f58a34571f9d07a60b8f3f2d439afd7f8c096cfd6ab05a`, 4 535 B | Reserve G2 train/validation counts and source identities |
| `input/receipts/g4_original_training.json` | `c77a7b90b1ea7a9c04192380c4de7f8c6a84331236101cb87b875b03adc95bb8`, 19 006 B | G4 2040-step training metrics and timing |
| `input/receipts/g4_corrected_receipt.json` | `7faf78a341aee8cb9e1d66c5278ad927843042627cef556ceeefe83bbaa33bf4` (внутренний `adapter_receipt_sha256`: `8e5e6d7a1515e73316385b76c38f097bfc27ce900db05eb0442c5cc38020c03e`) | Bridge vocab/OOV/encoded summary |
| `input/receipts/g4_vocab.json` | `e30c07ab...` | Exact train token ID counts (60 000) |
| `input/receipts/dictionary.json` | `dee70aac...` | Train-only dictionary counts/policy |
| `input/receipts/vo_profile.json` (with_vo) | `3f3a8004...` ngram gzip SHA | T9NG with-VO counts; without_vo — `29686cec...` |
| `input/receipts/morphology.json` | `bc412188...` gzip SHA | T9RM counts |
| `input/receipts/starter.json` | outputs `e9838c48...`, `231e7637...` | Starter bigram/trigram counts |
| `input/receipts/g4_producer_js.json` | `a139cb1c...` | Producer JS parity aggregate |
| `G4_reserve_pilot.../output/parity_result.json` / corrected `g4_corrected_receipt.json` | model `349f4002...` | Parity/quantization evidence (not repeated as a task) |

## 2. Агрегатные результаты nine-resource candidate

Из `FINAL_DEV_AGGREGATES.json` / `FINAL_REPORT.md`:
- `allNineExact = true`, `diagnosticOutcome = "NO_GO_FAILED_QUALITY"`, package check `26/26 files`, `13 388 441` bytes, inventory SHA `05979ebb11ed607fd13e403dc3b72ab32aeaccf4ecc5ee79355fa2d87fa7bbb5`, parser checks pass.
- Browser native smoke: **BLOCKED** (Firefox startup timeout before BiDi; no functional browser scenario executed).
- Strict rights baseline: exit 1, `integrityIssues=0`, `rightsOpen=17` (not a quality result, but release remains blocked).

| Проверка | Candidate | Gate / прежнее | Результат |
|---|---:|---:|---|
| Predict DEV Overall Top-1 | **41.4%** | 80.9% | −39.5 п.п. |
| Predict DEV Overall MRR | 0.509 | — | — |
| Predict DEV base (semantic/neural off) → full | 31.2% → 41.4% | — | +10.2 п.п. от нейро+семантики |
| Predict latency avg / p95 | 2.604 / 6.364 ms | avg ≤5 ms | PASS |
| KSR DEV fixed-context Top-1 / Top-3 | **21.7% / 31.0%** | 30.9% / 38.9% | −9.2 / −7.9 п.п. |
| KSR realistic-input Top-1 / Top-3 | 32.7% / 43.7% | 43.6% (Top-1) | −10.9 п.п. Top-1 |
| KSR avg step | 1.426 ms | harness | exit 0 |
| Basic autocorrect | 105/112 (93.8%) | 112/112 | FAIL |
| Hard autocorrect | 116/121 (95.9%) | 121/121 | FAIL |
| Basic FP words/pairs/sentences | 0/40, 0/16, 0/53 | 0 | PASS |
| Hard FP | **18/184 (9.8%)** | 0 | FAIL |
| Personal difficult | 1/2 | 2/2 | not full pass |
| Morphology | adjective assertion failure before E2E | full test | FAIL |
| Protective-only no-promotion | 3/3 | exact guard | PASS |

## 3. G4 training metrics (reserve 2M)

Из `g4_original_training.json` и G2/bridge receipts:
- Профиль: `mixed_pilot_balanced_gtx1650_fp32`; precision `fp32`, `amp_enabled=false`, device `cuda`; T9NL v1 4 layers/dim128/heads4/FFN512/topic128.
- G2 train: `2 000 000` lexical tokens = RU `1 000 000` + EN `1 000 000`; records `255 860`; families `252 106`; runs/BOS `365 518`; encoded tokens `2 365 518`.
- G2 validation: before OOV-induced exclusion records `118 766`, lexical `939 504` (RU `452 265`, EN `487 239`), families `116 793`; OOV-induced exclusions `1 099` records / `4 111` lexical tokens / `5 358` encoded tokens / `1 274` `<unk>`; after: `117 667` records, `935 393` lexical, `115 702` families.
- Excluded validation collisions verified independently from the saved bridge: 1 099 validation docs (705 unique encoded sequences) matched 1 326 train docs only because both had `<unk>`; all 1 099 excluded docs contained `<unk>`.
- G4 train vocab: `60 000` = 5 special + `38 000` RU + `21 995` EN; `train_token_id_counts`: `<bos> 365 518`, `<unk> 67 091`, lexical in vocab `1 932 909`.
  - Train OOV = `67 091 / 2 000 000 = 3.35%`.
  - Validation OOV after exclusion = `47 904 / 935 393 = 5.12%` (before exclusion `49 178 / 939 504 = 5.23%`).
- Training: `2 040` optimizer steps = 4 epochs × 510 steps; `batch_size=256`, `grad_accum=1`, `seq_len=32`; nominal tokens `2 040 × 8 192 = 16 711 680`; actual loss-bearing targets `5 380 434` (**32.2%** of nominal); ordinary steps `1 733` (loss-bearing `4 570 162`), QAT steps `307` (loss-bearing `810 272`).
  - first step `1.5729 s`, mean step `0.09786 s`, last step `0.09519 s`, total training wall `311.28 s`;
  - validation: `12` events, `35.155 s` total, last `2.887 s`;
  - checkpoints: `36` saves, `76.301 s` total;
  - peak CUDA allocated `795 863 040 B` (~759 MiB); peak host RSS `1 849 585 664 B` (~1.72 GiB);
  - final validation diagnostic: `val_p2_top1=60.90%`, `val_p2_exact_top1=56.93%`, `val_p2_fallback_ratio=14.34%`, `val_global=6.3809`, `val_prefix=1.9992` (это внутренняя диагностика модели, не продуктовая DEV-оценка).
- `quality_claim=false`; 9-resource candidate later reports `t9nl-js-parity-ok` with `quantized_python_vs_js=2.146e-6` and `fp32_to_quantized=0.050526` on corrected probe (see `ENGINE_PARSER_EVIDENCE.json` / `g4_producer_js.json`).

## 4. Systemic limitations

### 4.1 Train-only vocab coverage и OOV

- Train has `122 545` unique lexical forms (`85 169` RU + `37 376` EN); train-only vocab caps (`38 000` + `21 995` lexical + 5 special) produce `59 995` lexical entries.
- `62 550` train types (51.0%) lie outside vocab; they account for `67 091` occurrences (3.35% of train tokens). Validation has `82 818` unique forms; `39 649` are OOV, `49 178` occurrences before exclusion; `25 191` validation types were never seen in train.
- Per source/language OOV rates (train → validation, before OOV exclusions):

| Family / lang | Train tokens | Train OOV | Val tokens | Val OOV |
|---|---:|---:|---:|---:|
| common_voice_ru / ru | 210 977 | 13 966 (6.62%) | 95 986 | 9 226 (9.61%) |
| oasst2 / ru | 21 686 | 1 782 (8.22%) | 13 022 | 1 696 (13.02%) |
| oasst2 / en | 119 924 | 1 803 (1.50%) | 61 970 | 2 011 (3.25%) |
| tatoeba_attributed_originals / ru | 674 213 | 30 295 (4.49%) | 301 411 | 20 361 (6.76%) |
| tatoeba_attributed_originals / en | 617 116 | 4 153 (0.67%) | 296 198 | 3 964 (1.34%) |
| tatoeba_cc0 / ru | 93 486 | 5 714 (6.11%) | 42 049 | 3 831 (9.11%) |
| tatoeba_cc0 / en | 262 598 | 9 378 (3.57%) | 128 868 | 8 089 (6.28%) |
| **Итого** | **2 000 000** | **67 091 (3.35%)** | **939 504** | **49 178 (5.23%)** |

Вывод: проблема не в том, что vocab «не заполнился» (он заполнен ровно до cap 60 000), а в том, что 2M токенов дают слишком длинный хвост уникальных форм. `<unk>` получает один общий embedding, поэтому редкие RU/EN формы теряют различие; в runtime `lookupNeuralWordId` для слова-кандидата вне vocab возвращает `null`, и `scoreNeuralWordWithQuery` возвращает `NaN` — такой кандидат не получает neural-score и остаётся на базовом ранжировании.

### 4.2 Короткие контексты и потеря 30% train-токенов

Средняя длина train-документа: `2 365 518 / 255 860 = 9.24` encoded-токена (7.82 lexical), `1.43` run/документ, `5.47` токена/run; `23 515` runs состоят из одного токена.

| Encoded length документа | Документов | Доля документов |
|---|---:|---:|
| 4–7 (`<8`) | **129 040** | **50.43%** |
| 8–15 | 107 329 | 41.95% |
| 16–31 | 14 670 | 5.73% |
| 32–63 | 4 021 | 1.57% |
| ≥64 | 800 | 0.31% |

**Доказанный общий кодовый барьер:** в `scripts/train_neural_lm.py:1655` стоит `if dlen < 8: continue`, а в `:1659` — `while pos + 6 <= de:`. Все 129 040 пропущенных train-документов имеют длину 4–7 и содержат `602 726` lexical-токенов (**30.14%** от 2M) / `743 246` encoded-позиций. Они не попадают ни в один batch ни в одну эпоху. В результате реально обучались только на `1 397 274` уникальных lexical-токенах (69.86% корпуса), а 92.4% документов короче 16 токенов.

Это не порог качества и не подгонка под тест: документ длиной 4 токена уже даёт 3 корректных input/target пары (BOS + 3 слова). В ветке добавлен отдельный патч `research/training/clean_sampler.py::CleanDocumentChunkSampler` (min doc 2 tokens, min window 2 tokens, seq_len/stride/causal-left темы наследуются). Он подключён в `train_clean_v2.py` и `g4_eta.py`; версия sampler входит в `identity_sha256` и проверку resume. На реальном reserve bridge:
- chunks/epoch: **130 743 → 260 879** (`+99.5%`), т.е. в 4 эпохи `2 040 → 4 076` шагов;
- lexical train exposure/epoch: **1 397 274 → 2 000 000** (`+43.1%`), и все 255 860 документов получают шанс попасть в обучение;
- `g4_eta.py` с DeepSeek timings на этом bridge даёт `num_train_chunks=260 879`, `total_steps=4 076`, `ordinary_steps=3 463`, `qat_steps=613`, `eta_seconds=948.325` (~15.8 мин) — это оценка по расписанию/чужим timings, не реальный запуск;
- synthetic regression `test_clean_sampler_includes_short_documents_and_keeps_legacy_long_path` подтверждает: 6 документов длиной 4–33 → старый sampler `2` chunks (только длины ≥8), новый `6` chunks, короткие batch корректны; итого **25/25 тестов PASS** (`Ran 25 tests in 22.578s`).

### 4.3 Плотность N-грамм

Сравнение с прежним production T9NG из `PLAN.md:869` (построен из 9 открытых корпусов, ~41M токенов) и reserve `with_vo` (`input/receipts/vo_profile.json` / `ngram_receipt.json`):

| Ресурс T9NG | Reserve with_vo | Прежний production | Доля |
|---|---:|---:|---:|
| vocab words | 7 693 (4 978 RU / 2 715 EN) | 31 328 (20 180 RU / 11 148 EN) | 24.6% |
| bigram keys | 5 785 | 20 079 | 28.8% |
| bigram entries | 15 303 | 130 752 | 11.7% |
| trigram keys | 10 625 | 34 422 | 30.9% |
| trigram entries | 16 075 | 115 159 | 14.0% |
| Verb→Object keys | 319 | 2 582 | 12.4% |
| Verb→Object entries | 428 | 16 202 | 2.6% |
| gzip bytes | 136 958 | 813.4 KiB | ~16.4% |

- `alternative/without_vo/ngrams.bin.gz` имеет те же bigram/trigram counts, `vocab_size=7 614` (4 899 RU / 2 715 EN), `VO=0`; он сохранён как alternative и не был выбран в runtime (`FINAL_REPORT.md`: without_vo never staged). По агрегату нельзя изолировать вклад VO; это отдельная гипотеза, а не доказанный вывод.
- Причина разреженности: при лимитах G3 даже 4-я попытка масштабирования (`scale=1.4884`) дала только `136 958 B` gzip против `target_gzip_bytes=858 112`, т.е.
  данных не хватает, а не упаковка/бюджет.
  Production-пороги `min_bi=5/6`, `min_tri=4/5` и абсолютные частотные пороги ранжирования рассчитаны на больший корпус.
- В runtime это напрямую уменьшает вклад NG:
  - next-word: базовые кандидаты в `src/background/05_queries_and_learning.js:1423-1490` (user tri/phrase/starter tri/corpus tri/user bi/phrase/starter bi/corpus bi); динамическая фразовая сцепка в `src/engine/04_grammar_and_phrases.js:1166-1168` требует `bestFreq >= 20/35` и долю `0.38/0.55`; при 2M-корпусе большинство таких ключей не проходит.
  - prefix: контекстные кандидаты и skip-governor в `src/engine/05_prefix_and_fuzzy.js:235-290,1058-1116`; `false`-ветки просто не добавляют boost, и подсказки падают на словарный/стартовый fallback.
  - neural fallback: `applyPrefixNeuralRerank` (`05_prefix_and_fuzzy.js:1656-1728`) и next-word neural rerank (`05_queries_and_learning.js:2074-2298`) не могут оценить OOV-кандидатов; `computeNeuralRerankMultipliers` (`04c_neural_reranker.js:1193-1239`) оставляет non-finite логиты с множителем `1.0`, а `buildNeuralContextIds` (`04c_neural_reranker.js:659-706`) даёт `<unk>` для незнакомого контекста и ограничивает контекст 9 токенами. Значит, при vocab 60k и 5% OOV часть контекста/кандидатов просто выпадает из нейро-сигнала.
  - Если next-word candidate set пуст и neural injection не дал кандидатов, `queryNextWordSuggestions` возвращает `suggestions: []` (`05_queries_and_learning.js:2501-2502`); в reserve это случается чаще из-за sparse T9NG.

### 4.4 Словари и другие ресурсы (контекст, не main-cause)

- Train-only dictionary: `450 000` RU + `110 641` EN = `560 641` слов; прежний словарь — `571 836` слов (571k).
  В новом словаре **449 719 слов (80.2%) не наблюдались в train** (369 354 RU + 80 365 EN); policy `membership_only=true`, `reference_tokens=100 000 000`, `minimum_denominator=1 000 000`, observed RU 80 646, EN 30 276 (`input/receipts/dictionary.json`).
  Это может ухудшать частотный контраст и FP автокоррекции, но механизм не изолирован агрегатным прогоном — это гипотеза, требующая отдельной проверки на следующем корпусе.
- Overlays: `modern_dict.json` 11 873 B (277 RU / 443 EN), `slang_dict.json` 699 B (29 RU / 33 EN) против старых 91 870 B / 161 621 B.
- Starter: new `bigrams.json` 1 000 ключей / 9 166 записей, `starter_trigrams.json` 220 / 2 048 (old 1 019/5 353 и 223/811).
- T9RM: new 27 830 nouns / 10 000 adjectives / 3 923 verb stems / 4 034 exact verbs / 335 paradigms; old 27 398 / 10 000 / 4 139 / 4 333 / 406.
  Aggregate test падает на adjective assertion до E2E.
  Это не основная причина Predict/KSR, но отдельный блокер nine-resource candidate.

### 4.5 Runtime ranking/NG integration: что проверено

- `FINAL_DEV_AGGREGATES.json` / `ENGINE_PARSER_EVIDENCE.json`: T9NG parser PASS для with_vo и without_vo, `biTriDecodedOrderedRowsEqual=true`, `weightLutEqual=true`, `withoutVoVocabularySubset=true`; T9NL parser/parity PASS.
  Явной ошибки парсинга/индексации T9NG в агрегатных данных нет.
- `src/engine/04e_binary_ngrams.js` корректно читает int16/int32 ID, offsets, weights и VO; `forEachCorpusBigram/Trigram/VerbObject` (`:313-452`) возвращают пустой результат только при отсутствии ключей/языка.
  Проблема — не отсутствие fallback, а слишком редкие ключи и абсолютные пороги, из-за которых fallback срабатывает почти всегда.
- В отличие от G4, runtime **не** использует `document_chunk_min_len`; он получает контекст максимум из 9 токенов (`NEURAL_MAX_SEQ_LEN=9`, `04c_neural_reranker.js:7`).
  Значит, короткие G2-документы не теряются в runtime по этому порогу, но модель обучалась на них хуже: 50.4% train-документов не попали в обучение, а mean doc length 9.24 encoded.
- Основной вывод: **доказанного отдельного бага в runtime ranking/NG integration нет**; есть доказанный общий кодовый барьер в train sampler (исправлен) и системные ограничения плотности/объёма данных.
  Изменение production-кода без нового корпуса не устраняет дефицит данных и может ухудшить неизменённые quality gates.

## 5. Количественный план следующего чистого mixed G2

### 5.1 Целевой объём и состав

Рекомендуемый приоритет:
1. **Минимальный следующий пилот:** `>= 10 000 000` lexical train = `5 000 000 RU + 5 000 000 EN` (в 5 раз больше текущего 2M).
2. **Целевой масштаб:** `>= 40 000 000` train = `20 000 000 RU + 20 000 000 EN` (20× текущего; близко к старому 47.5M).
   В репозитории для этого уже есть профиль `mixed_scale.json` (20M+20M).
3. **Соотношение источников задаёт G2** (не G4).
   На reserve было: Tatoeba attributed originals 64.57%, Tatoeba CC0 17.80%, Common Voice RU 10.55%, OASST2 7.08%, UNPC 0%.
   Следующий G2 должен включать все фактически одобренные источники, а G4 receipt должен показывать per-source tokens и groups; нельзя выводить доли из DEV-метрик.
   Для формального покрытия нужен отдельно допущенный UNPC в G2, а не ручная подмена весов в G4.
4. **Проверки перед обучением (на новом G2, без запуска реального обучения до допуска):**
   - `g2_to_v2_adapter.py` с новым G2 проходит без ошибок;
   - validation exclusion count/records/lexical tokens записаны в `validation_exclusions` (не скрывать);
   - train/validation OOV (`<unk>` occurrences / lexical tokens): цель train `<= 1.5%`, validation `<= 2.5%` (сейчас 3.35% / 5.12%);
     это ориентир качества данных, а не замена DEV gates;
   - T9NG (G3 receipt): минимум `>= 15 000` bigram entries и `>= 20 000` trigram entries (сейчас 15 303 / 16 075), целевое — приблизиться к прежним `130 752 / 115 159`;
   - все документы с encoded length >=2 допущены sampler; в receipt должно быть видно, что short-doc exclusion больше не действует (`sampler_version=clean-short-doc-sampler-v1`).
   - явно зафиксировать число loss-bearing targets; не считать nominal `batch×32` за обученные токены.

### 5.2 Минимальные меры улучшения качества (в порядке ожидаемого эффекта/риска)

1. **Увеличить train-корпус в 5× (до 10M) для пилота и в 20× (до 40M) для сравнения**; сохранять полный mixed G2 contract и фактические source ratios.
   Текущая модель видела 4.2% токенов прежней Neural v2 и получила Predict 41.4% vs 80.9%.
2. **Использовать `CleanDocumentChunkSampler`** (уже в ветке): возвращает в обучение 602 726 lexical-токенов (30.1%) и +99.5% chunks/epoch на reserve; не меняет архитектуру, loss, QAT, thresholds.
3. **Перегенерировать G3/T9NG на новом G2 с теми же production caps/thresholds**; не снижать `min_bi`/`min_tri` или `NEXT_*` пороги ради DEV.
   Сравнивать `bi_keys/bi_entries/tri_keys/tri_entries/vo_keys` в G3 receipt с предыдущими до запуска G4.
4. **Пересобрать train-only dictionary на большем объёме** и отдельно проверить долю unobserved selected words (сейчас 80.2%); не подставлять старые словари/частоты и не менять политику членства без отдельного решения.
5. **Запускать G4 только на новом bridge v4** с новой owner authorization на профиль `mixed_pilot_balanced_gtx1650_fp32`; parity проверять новым `parity_probe` v2 (topic_ids синхронизированы, quantized Python reference из фактических байтов), затем `g4_eta.py`.
6. **Не менять архитектуру/QAT/loss/thresholds для скорости**; после получения нового кандидата повторить неизменённые DEV gates (Predict/KSR/basic/hard/punctuation) и nine-resource stage.
   Если 10M-пилот всё ещё ниже 80.9/30.9, не делать выводов по отдельным словам; переходить к 40M-масштабу или отдельно обоснованному coverage-аудиту.

### 5.3 Ожидаемые признаки успеха

- Predict Overall Top-1 / KSR Top-1/Top-3 приближаются к historical comparator (80.9% / 30.9% / 38.9%) при неизменённых harness; если нет — NO_GO, не подгонять thresholds.
- Basic `112/112`, Hard `121/121`, hard FP `0/184`, punctuation gate остается.
- T9NG entry counts и G4 validation OOV заметно ближе к прежнему объёму; short-doc sampler включает все документы.
- `quality_claim=false` до отдельного owner/independent approval; генеральная правовая проверка ресурсов остаётся отдельно (strict rights baseline: 17 open rights decisions/resources).
