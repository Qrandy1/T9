# Протокол обучения и оценки Neural Reranker (Этап 16.7 · M1–M3)

> **Статус для релиза v1.0:** Для выпуска v1.0 с текущими замороженными весами `data/neural_lm.bin.gz` (SHA-256 контрольного снимка `9938bb1b6dd7310014f7c2961844bf2c909b82708f912b9545db089a565cf886`) **новое обучение не требуется**. Данный протокол и встроенные проверки в `scripts/train_neural_lm.py`, `scripts/build_ngrams.py`, `scripts/pack_colab_bundle.py` и `scripts/colab_train_neural_lm.ipynb` обязательны перед любым следующим циклом обучения.

## 1. Разделение наборов данных

| Сплит | Файлы | Назначение | Вход в Colab / обучение |
|---|---|---|---|
| **DEV** | `scripts/benchmark_predict.js`, `scripts/benchmark_ksr.js`, `scripts/benchmark.js`, `scripts/benchmark_hard.js` | Отладка и локальные регрессии | Только в фильтр деконтаминации (5-граммы) |
| **VALIDATION** | `scripts/holdout/predict.json`, `scripts/holdout/ksr.json` (`split: "validation"`) | Выбор правил, весов и сравнение чекпоинтов | Только в фильтр деконтаминации (5-граммы) |
| **RELEASE_TEST** | `scripts/release_test/predict.json`, `scripts/release_test/ksr.json` (`split: "release_test"`) | Только финальная приёмка релиза v1.0 (агрегаты) | **ЗАПРЕЩЕНО** включать в `t9_colab_bundle.zip` и использовать для подбора весов |

- Пересечения по 5-граммам, точным предложениям, уникальным Predict-входам и коротким контекстам (`< 5` слов) пересчитываются независимо командой `node scripts/audit_dataset_splits.js`.
- Короткие примеры (`< 5` слов) отслеживаются отдельно от 5-граммного фильтра, чтобы не искажать естественные частые биграммы и триграммы корпуса.

## 2. Изоляция документов и причинность тем (M1)

1. `DocumentChunkSampler.split_train_val()` делит корпус строго по **уникальным документам** (с группировкой точных дублей по хэшу префикса документа) **до** раздачи окон в `train` и `val`.
2. После разбиения обязательно выполняется `verify_split_isolation(sampler, train_chunks, val_chunks)`:
   - `len(train_chunks) > 0` и `len(val_chunks) > 0` (включая малые корпуса, например 100 документов);
   - строго `0` общих документов между `train` и `val`.
3. В причинном режиме (`topic_mode='causal_left'`, обязательном для валидации продолжения и по умолчанию для обучения) тематические слова документа извлекаются **строго левее** текущего окна `[max(ds, pos - 96), pos)`. Режим `bidirectional` выделен отдельно исключительно для сценария редактирования в середине текста.

## 3. Манифесты входов, порядок ID словаря и защита кэша / resume (M2)

1. `compute_training_inputs_manifest()` фиксирует `protocol_version = 2`, `normalization_version`, `corpus_scale`, список и бюджеты `CORPUS_SOURCES`, SHA-256 всех словарей и `decontam_filter_hash` (SHA-256 всех DEV + VALIDATION файлов).
2. `compute_vocab_order_hash(words)` вычисляет SHA-256 по строгому порядку слов в словаре (контролирует соответствие каждого ID, а не только размер словаря).
3. `validate_cache_metadata()` и ячейки 3–4 `scripts/colab_train_neural_lm.ipynb` **отклоняют** кэш при любом несовпадении `protocol_version`, `inputs_manifest_hash`, `corpus_scale` или `vocab_order_sha256` (смена любого бенчмарка автоматически инвалидирует кэш корпуса).
4. `validate_checkpoint_manifest()` **отклоняет** `--resume` и `--export-only` при несовпадении архитектуры, `protocol_version`, `inputs_manifest_hash` или `vocab_order_sha256`.
5. `derive_batch_seed(base_seed, epoch, global_batch_idx)` вычисляет seed каждого батча от абсолютного индекса батча (`skip_steps + local_idx`), обеспечивая побитовую тождественность батчей и тем между непрерывным запуском и возобновлением (`--resume`).
6. Ячейка 6 `colab_train_neural_lm.ipynb` проверяет `neural_lm.bin.gz.manifest.json` и время изменения `best_model.pt`, исключая пропуск экспорта при существующем устаревшем артефакте.
7. `scripts/pack_colab_bundle.py` программно запрещает включение файлов `release_test` и записывает `bundle_manifest.json` с SHA-256 каждого упакованного файла.

## 4. Детерминированный выбор чекпоинта raw vs EMA и группы p2 (M3)

1. `build_fixed_val_batches()` заранее формирует фиксированный набор причинных (`causal_left`) валидационных батчей с фиксированными темами.
2. `evaluate_model()` использует одинаковые `fixed_val_batches` и фиксированный `torch.Generator(seed=202601)` для обеих моделей (`raw` и `EMA`), полностью устраняя шум сравнения.
3. `build_hard_prefix_tables()` возвращает `p2_exact_counts`, а `evaluate_model()` раздельно отчитывается по:
   - `val_p2_top1` (общий),
   - `val_p2_exact_top1` (слова с `>= 12` точными конкурентами на 2-буквенный префикс),
   - `val_p2_fallback_top1` и `val_p2_fallback_ratio` (доля резервных групп `< 12`).
4. Окончательное решение о принятии новой модели принимается только после полного прогона `benchmark_predict.js --validation --channels`, `benchmark_ksr.js --validation --channels`, `benchmark.js`, `benchmark_hard.js`, а для релиза v1.0 — однократной приёмки на `release_test`.
