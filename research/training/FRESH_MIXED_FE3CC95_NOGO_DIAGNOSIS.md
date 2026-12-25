# T9 G4: разбор NO-GO свежего mixed-кандидата `fe3cc95` (G2 `030e3300…`)

**Дата:** 2026-12-25
**Ветка:** `feature/savant-clean-v2-training-bridge`
**Кандидат:** `fe3cc95ff34c1abdd86c0144ba33c6c950712026` (tree `c543efec2a0f8a06883a07e4d969823d77371f91`)
**G2 receipt:** `030e330095cd10ed3ca98e2e40eb9146303c49a91f9e66445c01772d949229db`
**G4 profile:** `mixed_scalable_gtx1650_fp32`, FP32 (`amp=false`)
**Экспортированная модель:** `neural_lm.bin.gz`, 7 917 846 B, SHA-256 `4f1db363ccbf2e9d3a05057dc488f2adf166c4090fe922bff45717e8926fe3df`
**Что не делалось:** не запускалось обучение, не скачивались корпуса, не читались individual DEV/holdout примеры, не возвращались старые ресурсы, не изменялись production/thresholds.

## 0. Итог: три приоритизированные причины

**NO_GO_FAILED_QUALITY** подтверждён одним сохранённым DEV-прогоном (`FINAL_DEV_AGGREGATES.json`, SHA-256 `322dabd7c17411beb01c20e71a6ed7f2d5eec4390a7f163ce8c5175756eced0b`, 11 051 B). Причины по приоритету:

1. **P0 — обучающий корпус всё ещё слишком мал и сильно перекошен по языку/источнику.** G4 обучил Neural V2 на **6 360 114** lexical-токенах (`RU 1 360 114` / `EN 5 000 000`), а не на сбалансированных 10M: RU-дефицит **3 639 886** токенов, UNPC в train только **41 016** токенов (0.64%), тогда как в validation ушло **12 276 190** UNPC-токенов. Это 13.4% от 47.5M токенов прежней Neural v2 и 56.5% числа optimizer-шагов прежней модели. Predict: база **33.5%** → с neural/semantic **47.4%** при прежнем **80.9%**.
2. **P1 — слишком разреженный T9NG: генерация кандидатов и prefix/next-word fallback часто не срабатывают.** Fresh T9NG имеет 14 050 слов, 11 004 bigram-ключа / 35 005 записей, 35 261 trigram-ключ / 59 403 записи, 499 VO-ключей / 750 записей. На первых 5 000 train-документах (43 467 токенов) только **71.0%** токенов есть в T9NG-vocab, **20.3%** bigram-вхождений и **8.2%** trigram-вхождений дают hit в выбранном бинарном T9NG. На синтетическом запросе next-word без neural-модели получено `[]`, с neural — 5 кандидатов.
3. **P1 — train-only словарь с 75.8% никогда не наблюдавшихся слов (частота ровно 1) и сжатые overlays ухудшают защиту автокоррекции.** В `ru_dict.txt.gz` / `en_dict.txt.gz`: **356 289 RU + 68 535 EN = 424 824 слова (75.77%)** имеют частоту `1`; наблюдаемая часть — 135 817 слов (24.23%). Basic correction **106/112**, Hard correction **115/121**, Hard FP **17/184 (9.2%)**, всего 221/233. Это доказанное состояние ресурсов и вероятный механизм FP; причинная доля относительно neural/NG в combined nine-resource прогоне не изолирована (см. §5).

## 1. Агрегатные результаты единственного DEV-прогона

Источник: `FINAL_DEV_AGGREGATES.json`, `FINAL_REPORT.md` (SHA `ecd9498e0b25621fc400afd7afffd39a29d8166a5ef7ff01f9d5ace152beb14f`), `STAGE.json` (SHA `55a66548b8268deb87cf0c94f23202e97d03066dcd549c0fa1ea516b233c556a`).

| Проверка | Fresh candidate | Gate / historical | Результат |
|---|---:|---:|---|
| Predict DEV Overall Top-1 | **47.4%** | old combined **80.9%** | **−33.5 п.п.** |
| Predict DEV Overall base → neural+semantic | **33.5% → 47.4%** | — | neural/semantic +14.0 п.п. |
| Predict DEV MRR | **0.553** | — | — |
| Predict latency avg / p95 | 2.123 / 4.025 ms | avg ≤5 ms | PASS harness |
| KSR DEV fixed-context Top-1/Top-3 | **22.5% / 31.5%** | old **30.9% / 38.9%** | −8.4 / −7.4 п.п. |
| KSR realistic Top-1/Top-3 | 33.4% / 44.3% | диагностический режим | — |
| Basic correction | 106/112 (94.6%), ordinary FP 1/40 | 112/112, 0/40 | FAIL |
| Hard correction | 115/121 (95.0%), hard FP 17/184 (9.2%) | 121/121, 0/184 | FAIL |
| Personal hard | 1/2 | 2/2 | FAIL |
| Total correction | 221/233 | 233/233 | FAIL |
| Morphology | adjective/subject-predicate units pass; E2E `T9_QUERY expected Top-K` assertion @532 | full test | FAIL |
| Protective-only | 3/3 | exact guard | PASS |
| Firefox functional smoke | BLOCKED_OR_FAILED_FUNCTIONAL_SMOKE (first-run disclosure timed out; BiDi unsupported op) | actual functional scenarios | not PASS |
| Package / parsers / fingerprint | 26/26 files, 12 891 602 B; T9NL/T9NG/T9RM parsers PASS | exact checks | PASS |
| Strict rights baseline | integrityIssues=0, rightsOpen=17 | expected NO-GO | not quality result |

Parity этого кандидата **уже пройден** и в выводах не пересматривается: `g4_jsparity.json` — `quantized_python_vs_js.max_abs_diff=6.199e-06` (tol `1e-4`), `fp32_to_quantized_fidelity.max_abs_diff=0.231249809` (tol `0.25`), 2 пробы / 8 кандидатов. Это не доказывает качество модели/корпуса.

## 2. Что реально попало в G4

Из `stage/receipts/g2.json`, `g4_training.json`, `g4_vocab.json`:

- **G2 train:** 853 993 records / 848 516 families / 1 050 458 runs-BOS / **6 360 114 lexical tokens**:
  - RU **1 360 114 (21.39%)**, EN **5 000 000 (78.61%)**;
  - `config.train_cap_per_language = {ru: 5 000 000, en: 5 000 000}` — RU cap недобран на **3 639 886**;
  - `dedup_work.shortfall_per_language = {ru: 3 639 886, en: 0}`; `scarce_language = "ru"`.
- **Фактические источники train:**

| Source family / id | Train tokens | Доля train | RU / EN |
|---|---:|---:|---:|
| tatoeba_attributed_originals / `tatoeba-2026-12-19-attributed-originals-ru-en` | 5 522 184 | 86.8% | 905 255 / 4 616 929 |
| tatoeba_cc0 / `tatoeba-cc0-originals-ru-en` | 374 056 | 5.9% | 125 457 / 248 599 |
| common_voice_ru / `common-voice-ru-sentence-collector` | 280 164 | 4.4% | 280 164 / 0 |
| oasst2 / `openassistant-oasst2-train-human-reviewed` | 142 694 | 2.2% | 30 789 / 111 905 |
| unpc / `opus-unpc-v1.0-en-ru-raw-xces` | **41 016** | **0.6%** | 18 449 / 22 567 |
| **Итого** | **6 360 114** | 100% | **1 360 114 / 5 000 000** |

- **UNPC попал почти целиком в validation:** validation 15 284 639 токенов, из них UNPC **12 276 190 (80.3%)**, 510 847 records, всего 4 family groups; в train у UNPC 12 groups / 1 641 records / 41 016 токенов. Validation не используется для vocab/частот и не обучает модель.
- **Train-only vocab:** 60 000 слов = 5 special + 38 000 RU + 21 995 EN; train OOV **125 314 / 6 360 114 = 1.97%**, 95 355 OOV-типов из 155 350 уникальных train-форм. Validation после исключения 3 087 OOV-коллизий: **1 167 404 `<unk>` / 15 273 242 = 7.64%**. OOV-коллизии: исключено 3 087 validation records / 11 397 lexical tokens.
- **G4 training metrics:**
  - 13 460 optimizer steps = 4 epochs × 3 365 steps, `batch_size=256`, `grad_accum=1`, `seq_len=32`;
  - nominal tokens `13 460 × 8 192 = 110 264 320`; фактические loss-bearing targets **24 937 174 (22.6% nominal)**;
  - ordinary steps 11 440 / loss-bearing 21 190 636; QAT steps 2 020 / loss-bearing 3 746 538;
  - first step `1.6699 s`, mean step `0.09844 s`, training wall `1 538.24 s`;
  - validation 30 events / `88.28 s`; checkpoints 86 saves / `118.89 s`;
  - peak CUDA allocated `752 753 152 B` (~718 MiB); peak RSS `1 989 107 712 B` (~1.85 GiB);
  - `sampler_version = clean-short-doc-sampler-v1` — короткие документы уже включались в обучение.
- **Распределение длин train-документов:** 49.1% документов (419 042 из 853 993) всё ещё короче 8 encoded-токенов; 2 021 380 lexical-токенов (31.8%) лежат в этих коротких документах; средняя длина 7.45 lexical-токена на документ. Это объясняет низкую долю loss-bearing targets (22.6%) даже при включённом clean sampler.

## 3. Причина №1 (P0): масштаб и перекос корпуса

### Доказательства
- 6 360 114 train-токенов против **47.5M** токенов у прежней Neural v2 (PLAN:753) = **13.4%** (в 7.47 раз меньше). 13 460 шагов против 23 832 шагов прежнего обучения (PLAN:753) = 56.5%.
- RU-часть train — только **1.36M** (21.4%) при EN 5.0M (78.6%). В прежней конфигурации корпуса закладывалось примерно 55% RU / 45% EN (`scripts/train_neural_lm.py` комментарий к `CORPUS_SOURCES`); текущее соотношение радикально иное.
- UNPC в train — **0.64%**; модель фактически не видела формального домена, хотя UNPC-токены есть в validation.
- Сравнение с reserve 2M (G2 того же типа, нейросеть/словарь/NG из того же clean-подхода): train 2.0M → **6.36M** (×3.18), Predict 41.4% → **47.4%** (+6.0 п.п.), KSR Top-1 21.7% → **22.5%** (+0.8 п.п.). Рост есть, но 47.4% всё ещё на 33.5 п.п. ниже прежних 80.9%.
- Внутренняя G4-диагностика `val_p2_top1` максимум 60.13% на шаге 13 460; это не product DEV, но показывает, что даже при 4 эпохах модель далека от saturation.

### Почему это ведёт к NO-GO
Нейрореранкер и семантический слой дают прирост только **+14.0 п.п.** (33.5% → 47.4%). Base (без neural/semantic) равен 33.5% — то есть даже базовая генерация/ранжирование на новом словаре/NG теряет существенно относительно прежней системы; нейросеть не компенсирует дефицит корпуса. Predict/KSR падают прежде всего там, где нужен контекст следующего слова/фразы: модель видела 6.36M токенов, из них 1.36M RU и почти без UNPC.

### Минимальное исправление и ожидаемый эффект
- Для следующего G2 установить **минимум 10M train lexical = 5M RU + 5M EN** (в 1.57 раза больше текущего), целевой масштаб — **40M total = 20M RU + 20M EN** (`mixed_scale.json`). Не менять архитектуру/QAT/loss/thresholds.
- На уровне G2 не допускать, чтобы один split/источник забирал почти весь объём: при whole-family split нужен явный guard/отчёт по train vs validation для каждого source family и языка; validation не должен забирать 12.27M UNPC при train 41k. Это должно быть в новом G2 receipt до G4.
- Ожидаемый эффект: направление доказано двумя точками 2M → 6.36M (+6.0 п.п. Predict), но для достижения 80.9% нужен возврат к порядку 47.5M токенов/широкому домену; 10M — минимальный проверяемый шаг, 40M — ближайший к прежнему объёму.

## 4. Причина №2 (P1): разреженность T9NG и неработающий контекстный fallback

### Доказательства
Сравнение fresh T9NG (`stage/receipts/vo-profile.json`, `data/ngrams.bin.gz` SHA `3408c2c4…`, 348 120 B) с прежним production T9NG из `PLAN.md:869`:

| T9NG | Fresh with_vo | Прежний production | Доля fresh/old |
|---|---:|---:|---:|
| vocab words | 14 050 (7 004 RU / 7 046 EN) | 31 328 (20 180 RU / 11 148 EN) | 44.85% |
| bigram keys | 11 004 | 20 079 | 54.80% |
| bigram entries | 35 005 | 130 752 | 26.77% |
| trigram keys | 35 261 | 34 422 | 102.44% |
| trigram entries | 59 403 | 115 159 | 51.58% |
| VO keys | 499 | 2 582 | 19.33% |
| VO entries | 750 | 16 202 | 4.63% |
| gzip bytes | 348 120 | 813.4 KiB | 41.8% |

- Среднее число продолжений на ключ: bigram **3.18** против 6.51, trigram **1.685** против 3.346, VO **1.503** против 6.275.
- **Независимая проверка покрытия на первых 5 000 train-документах** (43 467 lexical-токенов, 34 888 соседних биграмм, 27 198 триграмм; только train G2, не DEV):
  - токен присутствует в T9NG vocab: **30 859 / 43 467 = 71.0%**;
  - bigram hit в выбранном T9NG: **7 083 / 34 888 = 20.3%**;
  - trigram hit: **2 233 / 27 198 = 8.2%**.
- На синтетическом запросе `T9_NEXT_WORD` (контекст — обычный глагол + тематическое слово, не DEV):
  - `semanticRerank=false, neuralRerank=false` → `suggestions=[]`;
  - `semanticRerank=true, neuralRerank=true` → 5 кандидатов, все с источником `neural`.
  То есть базовая генерация next-word на этом контексте вообще не дала кандидатов, и всё держится на neural injection.
- Код, который это усиливает:
  - next-word base: `src/background/05_queries_and_learning.js:1423-1490` (corpus tri/bi через `forEachCorpusTrigram/Bigram`);
  - динамическая фразовая сцепка: `src/engine/04_grammar_and_phrases.js:1166-1168` требует `bestFreq >= 20/35` и долю `0.38/0.55`;
  - prefix context/skip-governor: `src/engine/05_prefix_and_fuzzy.js:235-290,1058-1116`; при отсутствии ключей boost просто не добавляется;
  - если base candidate set пуст и neural injection не дал кандидатов, `queryNextWordSuggestions` возвращает `[]` (`src/background/05_queries_and_learning.js:2501-2502`);
  - OOV-кандидат не получает neural score: `lookupNeuralWordId` → `null`, `scoreNeuralWordWithQuery` → `NaN` (`src/engine/04c_neural_reranker.js:590-706,999-1023`), а `computeNeuralRerankMultipliers` оставляет non-finite с множителем 1.0 (`:1193-1239`).
- Runtime-парсеры при этом исправны: fresh runtime в Node-пробе загрузил 562 644 слова, 14 050 T9NG-слов, 60 000 neural-слов, 59 995 semantic-векторов, 27 820 nouns; `parseCorpusNgramsBuffer` и `parseNeuralLmBuffer` работают, исключений нет. Ошибка не в парсере.

### Минимальное исправление и ожидаемый эффект
- Пересобрать G3/T9NG на следующем G2 объёмом ≥10M train (цель 20–40M), не меняя production `min_bi/min_tri` и runtime weights. При росте 2M → 6.36M:
  - bigram entries выросли 15 303 → 35 005 (×2.29),
  - trigram entries 16 075 → 59 403 (×3.70),
  - Predict +6.0 п.п.
  Это доказывает направление «больше данных → больше NG-покрытия → выше качество», но не гарантирует конкретную метрику.
- До одного финального DEV-прогона следующего кандидата зафиксировать в G3 receipt минимальные цели покрытия: `bigram_entries >= 15 000`, `trigram_entries >= 20 000` (текущие проходят, но мало) и, предпочтительно, приближение к прежним 130 752 / 115 159; проверить ту же train-выборку покрытия (сейчас 20.3% bi / 8.2% tri) и требовать существенного роста. Не снижать runtime thresholds и не подгонять их под DEV.
- Ожидаемый эффект: больше base next-word/prefix кандидатов, чаще срабатывают skip-governor и фразовые цепочки, меньше опоры на слабую neural injection.

## 5. Причина №3 (P1, механизм доказан в байтах; причинная доля требует изоляции): частотное покрытие train-only словаря и защита автокоррекции

### Доказательства
Из `stage/receipts/dictionary.json` и фактических runtime-словарей:
- RU словарь: 450 000 строк, из них **93 711 (20.8%) наблюдались** в train G2; **356 289 (79.2%) не наблюдались**.
- EN словарь: 110 641 строка, из них **42 106 (38.1%) наблюдались**; **68 535 (61.9%) не наблюдались**.
- Итого: **135 817 / 560 641 = 24.23%** наблюдались, **424 824 / 560 641 = 75.77%** имеют частоту ровно `1` (в файле: RU freq1 — 356 289, EN freq1 — 68 535). У наблюдаемых частота начинается с 74 (RU) и 20 (EN) и доходит до миллионов (RU max 3 358 616, EN max 3 790 400).
- Overlays fresh: `modern_dict.json` 31 107 B (RU 411 / EN 1 592), `slang_dict.json` 699 B (RU 29 / EN 33); прежние production-файлы 91 870 B / 161 621 B.
- T9RM fresh: 27 820 nouns / 10 000 adjectives / 3 934 verb stems / 4 021 exact verbs / 335 paradigms; adjunct/subject units проходят, но E2E падает на `T9_QUERY expected Top-K` assertion @532.
- Aggregate quality: basic 106/112, hard 115/121, hard FP **17/184**, personal 1/2, total correction **221/233**.

### Что доказано, а что гипотеза
- **Доказано:** 75.77% выбранных словарных слов получают минимальную частоту 1, при этом частотное ранжирование/автокоррекция используют эти частоты; fresh candidate одновременно показывает FP на hard 17/184 и пропуски 12 из 233 исправлений.
- **Не доказано этим прогоном:** какая именно доля Hard FP вызвана частотным floor словаря, а какая — neural/NG/morph. `FINAL_REPORT.md` прямо фиксирует: гетерогенная замена девяти ресурсов не идентифицирует единственный источник/дефект. Синтетическая выборка 150+150 валидных слов не показала массового FP на изолированных словах с freq=1; эффект, вероятно, контекстный/ранжировочный, и требует изолированного эксперимента.

### Минимальное исправление и изолированный эксперимент
- В следующем чистом G2 сначала поднять объём train до ≥10M и пересобрать train-only словарь; до обучения проверить, что доля unobserved selected words существенно ниже текущих 75.77% (измерять тем же полем `stats.*.unobserved_selected`). Не возвращать старые словари и не подгонять пороги под DEV.
- Изолированный эксперимент без DEV/holdout: на одном фиксированном bridge и runtime сравнить только политику частот словаря (например, текущий floor=1 против сглаженного/наблюдаемого варианта) на синтетическом наборе контекстных пар, сгенерированном из train-only G2, а не из DEV. Если будет подтверждено, отдать изменение в G2/G3 dictionary builder; G4-код и quality gates не менять.
- Ожидаемый эффект: уменьшение ложных автозамен на валидных словах и восстановление basic/hard protection; конкретная величина должна быть измерена на новом кандидате после исправления корпуса.

## 6. Что уже исключено как причина

- **Export/parser/quantization parity:** fresh `g4_jsparity.json` PASS: quantized Python↔JS `6.199e-06` (tol `1e-4`), FP32→int8 `0.231249809` (tol `0.25`), 2 пробы / 8 кандидатов. Ошибка не в T9NL-парсере/скоринге.
- **T9NG parser:** runtime `parseCorpusNgramsBuffer` загрузил точные counts fresh T9NG (14 050 vocab, 11 004/35 005 bigrams, 35 261/59 403 trigrams, 499/750 VO); `STAGE`/parser checks PASS. Ошибка не в парсинге T9NG.
- **Упаковка/package:** 26/26 файлов, inventory SHA `9cee1206…`, fingerprint `b37a53c7…`, runtime unchanged; не причина качества.
- **Короткие документы из-за старого sampler:** fresh G4 уже использовал `clean-short-doc-sampler-v1`, поэтому прежний барьер `dlen < 8` в этом прогоне не действовал. Тем не менее средний документ остаётся коротким (7.45 lexical-токена), а 49.1% документов имеют <8 токенов; это ограничивает плотность контекста, но не является ошибкой свежего запуска.
- **Старые ресурсы/веса:** не использовались в fresh candidate; сравнение с 80.9% — только исторический aggregate baseline.

## 7. Кратчайший доказательный путь к релизу

1. **Подготовить новый clean mixed G2 с ≥10M train-токенов (5M RU + 5M EN) и без source-starving split:** каждый admitted source family должен иметь представительный train-объём; UNPC не должен почти целиком уходить в validation. Использовать `mixed_scalable_gtx1650_fp32`/`mixed_scale` без изменения архитектуры, loss, QAT и quality thresholds.
2. **Перегенерировать G3/T9NG из нового train** и проверить по receipt: языковый TSV `train.ru >= 5M`, `train.en >= 5M`, `bigram_entries`, `trigram_entries`, `vo_entries`; ориентир — приближение к прежним 130 752 / 115 159 / 16 202; минимум для продолжения — значимый рост от текущих 35 005 / 59 403 / 750 и train coverage probe.
3. **Пересобрать train-only dictionary** и проверить `unobserved_selected`: цель резко ниже 75.77%; сохранить отдельный отчёт по observed/unobserved и frequency floor. Без возврата старых ресурсов.
4. **Один раз прогнать frozen candidate через неизменённые basic/hard/Predict/KSR gates** (в отдельном допущенном окне) и сравнить с historical 80.9/30.9/38.9, 112/112, 121/121, 0/184 FP. До этого не менять пороги и не подгонять 2 слова.
5. **Если 10M всё ещё недостаточно:** не расширять vocabulary/architecture вслепую; перейти к следующему масштабу 20M+20M (40M total) по уже существующему `mixed_scale.json`, с тем же контрактом. Оценка по текущим данным: 2M → 6.36M дало +6.0 п.п. Predict; для возврата от 47.4% к 80.9% требуется существенно больший объём и более равномерный RU/EN/domain mix.

**Минимальный вывод для решения:** сейчас нет доказанной ошибки в runtime ranking/NG-интеграции или в экспорте; кратчайший путь — не новый аудит и не перетюнинг порогов, а следующий G2 с ≥10M сбалансированных train-токенов (5M RU + 5M EN), корректным source allocation и пересборкой T9NG/dictionary, затем один неизменённый aggregate прогон.
