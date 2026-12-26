# T9 G4 v2 (`ae5a86d`): диагностика parity FAIL 0.269070625

**Дата:** 2026-12-26  
**Ветка диагностики:** `feature/savant-clean-v2-training-bridge`  
**Диагностируемый commit:** `ae5a86d94b141b5f1b81ff4428c0c699e5784af3`  
**G4 profile:** `mixed_v2_5m_gtx1650_fp32` (FP32, `amp=false`)  
**Config SHA-256:** `f954635d3320420e192a12bd33f3dfd7a29246ae11a10945c91c2b5128481a0c`  
**Bridge receipt SHA-256:** `19a88e080fe0aeae7f5286de1af99db0a80d2823a13277b9a6d6b08e9c4b3cb0`  
**Checkpoint identity:** `1e289eb1a59aec4e8880b5abe3c3588a96f1b3c5d38c213e98ab58e89b630691`  
**Model:** `neural_lm.bin.gz`, 8 145 680 B, SHA-256 `11dc5c74b7daa07d89f3668fe8894739847d58b0d982f01be8e74e0487366331`  
**Diagnostic ZIP:** SHA-256 `81a389ad2479a66e65cf25163f9eb069cc6641c552316d27285597736adf576c`
**Последующий результат:** ограниченный QAT continuation на 2000 шагов выполнен 26.12.2026; полный критерий PASS не выполнен (двухпробный parity gate прошёл на шаге 2000, но фиксированный G2 diagnostic sample p95/share не прошёл). См. [`G4_V2_QAT_CONTINUATION_RESULT.md`](G4_V2_QAT_CONTINUATION_RESULT.md).

## 1. Вывод

**Конкретная причина максимального расхождения `0.269070625` на RU-кандидате «как» — реальная потеря fidelity при пер-строчной int8-квантизации весов T9NL v1 (`emb.weight` + все dense-матрицы), которую QAT за 2 591 шаг не свела к порогу `0.25`.**

Не причина:
- **не экспорт и не порядок секций**: деквантованный Python-парсер фактических байтов совпадает с форматом JS до `5.96e-6`, а сериализованные веса посекционно равны результату применения штатной формулы квантизации к checkpoint;
- **не ошибка quantization scale**: минимальный `max_abs` строки равен `0.146366` (нет нулевых/микроскопических scale), формула QAT и export совпадает, а поиск MSE-оптимального scale-множителя `0.55..1.0` выбрал `1.0` для всех 60 000 строк embedding и не улучшил ошибку;
- **не probe reference**: probe schema v2, topic-фильтр совпал с JS (`topic_filter_effect=0.0`), FP32 reference воспроизводится из `best_clean_v2.pt` с точностью ~`4e-6`;
- **не только EMA/best-selection**: best EMA на шаге 16 500 — `0.269070625`, last raw на шаге 17 264 — `0.296834946`, last EMA — `0.334837437`; все три FAIL.

Единственный минимальный путь без полного retrain — **короткий QAT continuation** (рецепт в §6).

## 2. Проверенные артефакты и промежуточные значения

Все значения получены из приватных файлов диагностического пакета и локальных checkpoint'ов без чтения DEV/holdout.

| Что | Значение |
|---|---|
| `native_js_parity_failure.json` | `status=t9nl-js-parity-fail`, probes=2, candidates=8 |
| Quantized Python ↔ JS | `max_abs_diff=0.00000596` ≤ `0.0001` — **PASS** |
| FP32 → quantized (best export) | `max_abs_diff=0.269070625` > `0.25` — **FAIL** |
| Topics | `topic_filter_mismatch_detected=false`, `topic_filter_effect.max_abs_diff=0.0` |
| RU probe candidates | `что` 0.142451286, `это` 0.172170639, **`как` 0.269070625**, `его` 0.009795189 |
| EN probe candidates | `tom` 0.153223515, `the` 0.122169018, `that` 0.208518982, `you` 0.176307201 |
| Best checkpoint | `best_clean_v2.pt`, step 16 500, `state_dict == ema_state`, SHA-256 `8da5164a252df956f5fd34352e3eaaeca5777339e1135847e0e06548d49405da` |
| Last checkpoint | `last_clean_v2.pt`, step 17 264, raw ≠ EMA, SHA-256 `93c171dd9842eb1d5f53519a0f6b363a9785741026b8ab246748c4ca0c1c7ddd` |
| Last raw export | `fp32_to_quantized_max_abs_diff=0.29683494567871094` — FAIL |
| Last EMA export | `fp32_to_quantized_max_abs_diff=0.3348374366760254` — FAIL |

### 2.1. Reference/probe проверены

- `parity_probe.json` (SHA-256 `5e42fc0bee73cbf8ab9147f4a816f888f75ceb61889dc53309b22cb626a17dff`) имеет `schema_version=2`; `topic_ids` и `topic_words` согласованы, `parity_diagnostic.py` независимо подтвердил `topic_filter_mismatch_detected=false` и `topic_filter_effect=0.0`.
- Загрузка `best_clean_v2.pt` в `T9NeuralReranker` и прямой FP32 forward на тех же `ctx_ids/topic_ids` воспроизводит `fp32_logit` probe с максимальной разницей `4e-6` (вывод `fp32 checkpoint vs probe fp32`).
- Загрузка фактических байтов `neural_lm.bin.gz` через `t9nl_reference.py` (точная dequantization всех int8/int16 секций) воспроизводит `quantized_logit` probe с разницей `0.0` (в пределах печати 6 знаков); JS parity отдельно даёт `5.96e-6`.

### 2.2. Export равен квантизации checkpoint

Для каждого параметра `best_clean_v2.pt` была применена exact export-формула (`amax(row)/127`, `np.rint`, clamp `-127..127`) и сравнена с деквантованными весами, прочитанными из ZIP-модели: **`mismatched_sections_vs_export_dequant: []`**. Минимальный `max_abs` строки — `0.146366` (`emb.weight`), `logit_scale=1.0`, `vocab_bias` int16 ошибка `RMSE=0.000096`, `max=0.000167`. То есть экспорт не потерял и не перепутал ни одну секцию.

### 2.3. Где именно возникает ошибка

Относительная ошибка quantization по секциям (checkpoint FP32 vs фактические байты):
- `emb.weight`: relative RMSE `0.009733`, max abs error `0.004128`;
- `w_in.weight`: relative RMSE `0.006640`;
- `layers.*.wq/wk/wv/wo`: `0.0063–0.0067`;
- `layers.*.w1.weight`: `0.0063–0.0065`;
- `layers.*.w2.weight`: `0.0083–0.00928`;
- `wt1/wt2/wg/w_out`: `0.0057–0.0079`;
- `vocab_bias`: relative RMSE `7.4e-5`, max error `0.000167` (пренебрежимо).

Вклад секций в logit (восстановление одной группы из FP32 checkpoint в деквантованную модель):
- `emb.weight`: до `0.204163` (RU «его»), `0.189705` (EN «that»);
- `layers.1`: до `0.080875`;
- `layers.2`: до `0.067841`;
- `w_in`: до `0.051259`;
- `out` (`ln_seq/ln_out/w_out`): до `0.047365`;
- `layers.0`: до `0.044483`;
- `layers.3`: до `0.041916`;
- `topic` (`ln_topic/wt1/wt2/wg`): до `0.038441`;
- `vocab_bias`: `0.000136`.

Для конкретного «как» (`id=14`) вклад секций (FP32 − quantized, при восстановлении секции): `emb=-0.011694`, `w_in=-0.044521`, `layers.0=-0.035759`, `layers.1=-0.070820`, `layers.2=-0.067841`, `layers.3=-0.039944`, `topic=+0.034996`, `out=-0.034716`, `vocab_bias=+0.000102`; сумма ≈ `-0.270` совпадает с фактической ошибкой `0.269070625`. Это распределённая ошибка нескольких секций, а не один битый scale.

### 2.4. Это не выброс на двух словах

- **Случайные синтетические контексты из vocab** (120 проб, 480 пар логитов, seed `20261226`): max `0.618824`, p95 `0.351992`, mean `0.128682`, `61/480 (12.7%)` пар > `0.25`.
- **Внутренние контексты G2 validation** (150 контекстов × 4 кандидата = 600 пар, seed `2026122601`, без DEV/holdout): max `0.5938625`, p95 `0.2246082`, median `0.0521553`, mean `0.0798544`, `24/600 (4.0%)` пар > `0.25`.

Следовательно, `0.269070625` — не аномалия probe, а хвост систематической per-row int8 ошибки этой модели.

### 2.5. QAT/EMA

- QAT включён на шаге `14674` (`qat_start_fraction=0.85`), всего QAT-шагов `2 591` из `17 264`; mean QAT step `0.119752 s`, mean ordinary step `0.112538 s`.
- На шаге 16 500 (best, выбран EMA) QAT уже был активен 1 826 шагов, но ошибка `0.269070625` всё ещё выше `0.25`.
- Last raw (`0.296834946`) и last EMA (`0.334837437`) также FAIL, поэтому это не выбор best/EMA как таковой, а недостаточная QAT-устойчивость квантизации.

## 3. Export-only fix: не применим

Экспорт уже точен (см. §2.2), формат T9NL v1 и JS-парсер не менялись. Проверка вариантов per-row scale:
- сетка множителей `0.55..1.0` от `amax/127` для всех строк;
- для всех `60 000` embedding-строк MSE-оптимум выбирает множитель `1.0`;
- варианты `opt_emb`, `opt_dense`, `opt_all` дали те же `saved_max=0.269071` и `random_max=0.618824` / `61/480 >0.25`.

То есть доступного export-only изменения масштабов/округления/порядка секций, которое снижает ошибку, нет; требуется QAT-континуация или изменение формата/рантайма (последнее вне scope и без согласования запрещено).

## 4. Минимальный путь: короткий QAT continuation

### Scope
- Новый код — только в `research/training/` (не менять `src/engine`, `background.js`, `data/`, `scripts/train_neural_lm.py`, `0.25` gate, probe candidates/topics).
- Читать `last_clean_v2.pt` только для инициализации; не изменять существующие `best_clean_v2.pt`, `last_clean_v2.pt`, `neural_lm.bin.gz`, `parity_probe.json`, `training_receipt.json`.
- Запуск — только после отдельного явного owner-согласования; в этой задаче не запускался.

### Почему стартовать с `last_clean_v2.pt`
`best_clean_v2.pt` содержит `state_dict = EMA` на шаге 16 500, но его `optimizer` относится к raw-весам (несовместимая пара). `last_clean_v2.pt` содержит согласованные raw weights + optimizer + scaler + RNG + `qat_active=true` и может быть продолжен корректно.

### Точный рецепт
1. Взять `last_clean_v2.pt` (SHA `93c171dd9842eb1d5f53519a0f6b363a9785741026b8ab246748c4ca0c1c7ddd`) и тот же frozen bridge `19a88e08…3cb0`, тот же `mixed_v2_5m_gtx1650_fp32` config `f954635d…a0c`.
2. Продолжить **только QAT**: `model.set_qat(True)` с первого шага, без ordinary-шагов и без изменения данных.
3. Гиперпараметры без изменений относительно текущего профиля:
   - `batch_size=256`, `grad_accum_steps=1`, `seq_len=32`, `amp=false` (FP32), `k_global=2048`, `ema_decay=0.999`, `grad_clip_norm=1.5`, `topic_keep_prob=0.55`, `topic_mode=causal_left`, `seed=42`, `CleanDocumentChunkSampler` (`clean-short-doc-sampler-v1`);
   - AdamW `betas=(0.9, 0.98)`, `eps=1e-8`, `weight_decay=0.015` (bias/norm без decay);
   - **дополнительно 2 000 optimizer steps**; постоянный `lr=1e-4` (вместо закончившегося cosine floor `1.5e-4`), без разогрева; QAT активен на всех шагах.
4. Сохранять новый output-каталог (не перезаписывать исходный), checkpoint каждые 250 шагов, validation каждые 500 шагов на тех же fixed val batches.
5. На каждом 500-шаговом checkpoint делать временный экспорт и запускать `node research/training/check_t9nl_parity.js <exported model> <frozen parity_probe.json> <repo>`.
6. Остановиться на первом checkpoint, прошедшем оба гейта; если 2 000 шагов не хватило, не продлевать вслепую.

### Время и память (оценка по этому прогону GTX 1650)
- QAT mean step `0.119752 s` × 2 000 = `239.5 s`;
- validation: 4 события × `3.101841 s` = `12.4 s`;
- checkpoint: 8 last-saves × `0.471263 s` ≈ `3.8 s` + до 4 best-saves ≈ `1.9 s`;
- экспорт и запуск: порядка `15–20 s`;
- **итого ≈ 4.5–5 минут** на GTX 1650 при том же хосте/нагрузке (2 000 QAT-шагов).
  Если достаточно 500 шагов, ~1.4 минуты.
- Пик CUDA allocated в этом прогоне: `752 753 152 B` (~718 MiB); пиковая host RSS `1 989 107 712 B` (~1.85 GiB).

### Проверяемый критерий допуска
Обязательно одновременно:
1. `status == "t9nl-js-parity-ok"`;
2. `fp32_to_quantized_fidelity.max_abs_diff <= 0.25` (порог **не менять**);
3. `quantized_python_vs_js.max_abs_diff <= 0.0001`;
4. внутренняя валидация G4: `val_p2_top1 >= 68.0%` (текущие best `68.3559%`, last raw `68.2996%`), без NaN/роста loss;
5. для защиты от подгонки под 2 слова на фиксированной выборке из 150 контекстов G2 validation (seed `2026122601`): `p95 <= 0.20` и доля пар `>0.25` не более `2%` (сейчас p95 `0.2246`, доля `4.0%`).

Если после 2 000 QAT-шагов критерии 1–3 не выполнены, дальнейшее продолжение QAT без нового анализа не обосновано: потребуется либо большее QAT-бюджет/данные, либо изменение формата квантизации, что требует отдельного согласования и не относится к export-only fix.
