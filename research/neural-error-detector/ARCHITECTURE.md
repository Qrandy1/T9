# Архитектура Neural Error Detector (исследовательский этап)

## 1. Задача и границы

**Neural Error Detector (NED)** — локальный бинарный классификатор слова (токена без пробелов):

```
p_error = P(во введённом токене есть ошибка | token, [engine_features])
```

- `label = 1` — токен содержит опечатку/ошибку раскладки/искажение (одиночное, несколько одновременных или быструю серию смазов);
- `label = 0` — корректный токен, включая редкие словоформы, техническую лексику, бренды, разговорные формы, выдуманные/неизвестные слова (`unknown_word`) и смешанный RU/EN ввод.

Приоритет — **минимизация ложных вмешательств**: порог выбирается по validation так, чтобы FPR не превышал целевой (в Colab-конфиге 1%, в пилоте 2%; отдельно измеряются 0.5%/1%/2%), а при равном recall выбирается более высокий (консервативный) порог. Модель не заменяет существующий движок T9 и не встраивается в него на этом этапе: все файлы лежат в `research/neural-error-detector/`, существующие `src/`, `PLAN.md`, `package.json`, словари и модели не изменялись.

Ограничения соблюдены: 100% локальный инференс, без платных API, без персональных данных, без чтения `scripts/holdout`, `scripts/release_test` и исследовательских контрольных наборов.

## 0. Обновления v3 (подготовка к T4)

- `PROTOCOL_VERSION=3`, `GENERATOR_VERSION=ned-synth-v3`, `LEXICON_VERSION=ned-lex-v3`, `CHECKPOINT_VERSION=3`: лексикон 73 640 записей / 4 424 семейства (расширены unknown words, technical/AI/бренды/сленг/mixed), реалистичный кластерный `fast_typing`, capacity-aware выборка негативов без повторов.
- Контекстно-зависимые реальные опечатки (токен совпадает с другим существующим словом) хранятся отдельно в `contextual_typos.jsonl` (39 пар, 78 записей) с уникальными однозначными контекстами и не смешиваются с token-only сплитами.
- **Feature selections** для ablation: `all` (36), `no_known_whole` (35), `no_dictionary` (16 структурных), `dictionary_only` (20 словарных); `feature_order_sha256` и `feature_names` сохраняются в checkpoint; экспорт T9ED v2 разрешён только для полного набора 36 признаков.
- **Обучение**: поддержка CUDA (автовыбор устройства, перенос батчей/модели, checkpoint `device_type` guard), опциональные LR scheduler `cosine`/`plateau` с сохранением состояния в checkpoint, early stopping; CPU-детерминизм сохранён.
- **Оценка**: `scripts/evaluate_runs_v3.py` (validation-only пороги, фактические test FPR 0.5/1/2/5%, P/R/F1, ROC-AUC/PR-AUC, ECE, OOV, категории, размер, JS latency); результаты v3 — `EXPERIMENTS_V3.md`, запуск на T4 — `COLAB_READY.md`.
- **JS**: исследовательский адаптер `js/feature_index_adapter.js` (ленивый парсинг, переиспользование словарей T9, без дублирующего `known` Map, ленивый deletion index) + бенчмарк/parity `js/bench_feature_index_adapter.js`; основной движок не изменён.
- **Notebook**: восстановлен UTF-8 русский текст, автопроверка кодировки, профили `smoke`/`pilot`/`full`, локальная проверка последовательного исполнения; T4/Drive-прогон не выполнялся.

## 2. Соответствие требованиям M1–M3 протокола T9

В `scripts/TRAINING_PROTOCOL.md` проекта зафиксированы M1–M3 для Neural LM v2. Для word-level детектора они адаптированы так:

| Требование | Как выполнено в NED v2 |
|---|---|
| **M1. Изоляция документов/групп до нарезки, причинность, малые корпуса** | Сплит train/validation/test выполняется по **целым лексическим семьям** до генерации словоформ и искажений; все словоформы, регистровые варианты и будущие искажения семьи наследуют её split. Стратификация по категориям; позитивные и негативные категории зеркалируются внутри сплита (устранён дисбаланс, когда colloquial/rare_valid были в основном позитивами). Генератор v2 поддерживает малые объёмы (проверено на 500/120/120 и 8000/2000/2000). `audit_splits` проверяет пересечения по exact/casefold/family/base; `audit_data_quality` дополнительно проверяет дубли внутри сплита, конфликты меток, токенизацию, дисбаланс категорий и feature-короткие пути. Оговорка: данные синтетические, реальные документы/пользовательский ввод не использовались. |
| **M2. Манифесты входов, порядок словаря, защита кэша/resume** | `manifest.json` фиксирует `protocol_version=2`, `generator_version=ned-synth-v2`, `lexicon_version=ned-lex-v2`, `lexicon_hash`, seed, размеры, SHA-256 train/val/test, audit, веса сценариев/категорий и список запрещённых наборов. `VOCAB_HASH` — SHA-256 порядка char-vocab; `FEATURE_NAMES_HASH` — SHA-256 порядка 36 признаков. Checkpoint v2 содержит `checkpoint_version`, `protocol_version`, `arch`, `model_cfg`, `dataset_manifest_hash`, `vocab_order_sha256`, `feature_order_sha256` и `feature_standardizer` (для feature/hybrid). `--resume`, `evaluate.py`, `export_int8.py`, `analyze_runs.py` отклоняют несовместимый checkpoint с явной ошибкой. `generate_splits` детерминирован seed и версией лексикона. |
| **M3. Фиксированная валидация, детерминированное сравнение, честный отчёт** | Все архитектуры сравниваются на одном split/seed/бюджете; калибровка температуры (NLL) и выбор порога для FPR 0.5%/1%/2%/5% производятся только на validation; test оценивается один раз после этого. Финальная оценка детерминирована, сохранён `model_state_sha256`; `check_reproducibility.py` подтверждает побитовую воспроизводимость генерации/обучения и эквивалентность `1 эпоха + --resume` непрерывным 2 эпохам (включая hybrid). Отчёт фиксирует ухудшения и ограничения: низкий recall символьных моделей, feature-shortcut по словарной принадлежности, отсутствие GPU-прогона и нерешённые лицензии словарей. |

Отличие от LM v2: NED — не причинная языковая модель, а бинарный классификатор короткого токена; тематические бакеты, KV-cache и sampled softmax не нужны. Общие принципы (манифесты, hash-проверки, group split, фиксированная val, INT8 per-row экспорт) сохранены.

## 3. Генератор данных v2

Реализация: `ned/lexicon.py`, `ned/keyboard.py`, `ned/generator.py`, `ned/splits.py`.

### 3.1. Лексикон и сценарии

Лексикон полностью авторский (33 758 токенов, 2 347 семейств в v2) и не читает существующие словари T9 или внешние корпуса. Подробности происхождения — в `DATA_AND_LICENSES.md`.

| Категория | Примеры/состав |
|---|---|
| `common` | общеупотребительные RU/EN слова и словоформы |
| `colloquial` | разговорные формы, сокращения, современный сленг (расширено в v2) |
| `technical` | IT/техническая лексика, инструменты, идентификаторы (расширено в v2) |
| `brands` | реальные бренды/продукты (номинативно) + детерминированные выдуманные брендоподобные имена |
| `rare_valid` | длинные/редкие корректные словоформы + сгенерированные правдоподобные неизвестные слова/имена (`subcategory=unknown_word`, 4 200 токенов) |
| `mixed` | смешанный RU/EN ввод, файлы, CamelCase/snake_case, compounds, коды |

Типы ошибок:

| Тип | Операция |
|---|---|
| `key_neighbor` | замена символа на соседа по QWERTY/ЙЦУКЕН (ряды/смещения, пары `ё↔е`, `ъ↔ь`, `й↔и`, `щ↔ш`) |
| `deletion` | удаление случайного алфавитного символа |
| `insertion` | вставка символа (чаще соседа по клавише) |
| `transposition` | перестановка соседних символов |
| `duplication` | удвоение символа |
| `wrong_layout` | преобразование раскладки RU→EN / EN→RU |
| `multi_error` | 2–3 независимых изменения подряд (v2) |
| `fast_typing` | 2–3 быстрых смаза: соседняя перестановка/удвоение, соседняя клавиша, пропуск/лишний символ (v2) |

В записи сохраняются `error_ops` (список применённых операций) и `error_count`; это только метаданные разметки, модель их не получает. Позитивные примеры, совпавшие после `casefold` с корректным токеном лексикона, отбрасываются; кросс-сплитовые коллизии разрешаются в пользу test → val → train.

### 3.2. Разделение, защита от утечек и аудит качества

1. Семьи сортируются по `blake2b(seed, category, family)` и стратифицированно делятся на train/val/test.
2. Все искажения и словоформы семьи остаются в одном split; `resolve_cross_split_collisions` удаляет случайные совпадения surface-форм между сплитами.
3. `audit_splits` проверяет exact/casefold/family/base-пересечения (0 в пилоте); `load_and_verify_dataset` повторно проверяет SHA-256 файлов, protocol version, `forbidden_sources_used=false` и список исключённых reference-наборов.
4. `audit_data_quality.py` проверяет: баланс категорий pos/neg (в v2 расхождение ≤0.1% в пилоте), распределение `error_count`, дубли/конфликты меток внутри сплита, неизвестные символы и обрезку токенизации, а также **feature-shortcut**: AUC каждого из 36 признаков и долю `known_whole` по меткам/категориям. Он явно предупреждает, что словарная принадлежность на синтетике остаётся коротким путём, и выделяет OOV-only подмножество теста для честной интерпретации.
5. `is_forbidden_path` блокирует чтение `scripts/holdout`, `scripts/release_test`, `tests`, `scripts/benchmark*.js` на уровне I/O.

## 4. Архитектуры

Все символьные/гибридные модели получают токен-символы (фиксированный vocab 142 символа: `<pad>`, `<unk>`, `<bos>`, `<eos>`, кириллица/латиница в обоих регистрах, цифры, `-_./@+#:'%`), `BOS`/`EOS`, max_len=36. Feature-модели получают 36 стандартизованных признаков; гибрид получает оба входа. Признаки вдохновлены существующим движком (словарь/частота, конвертация раскладки, SymSpell-подобный edit-1, соседние клавиши, дубли, смешанный скрипт).

| Архитектура | Идея | Параметры/сложность | INT8/JS |
|---|---|---|---|
| `char_cnn` | embedding → параллельные Conv1d (k=3,5,7) → GELU → max+avg → MLP | компактная, O(L) | T9ED v1, Vanilla JS |
| `char_bigru` | embedding → BiGRU → MLP | последовательная, медленнее | нет экспорта |
| `char_transformer` | char+pos → 2 слоя encoder → BOS pooling | квадратичное внимание, слабее на малом бюджете | нет экспорта |
| `feature_logreg` | 36 признаков → стандартизация → линейный слой | 37 параметров | только Python (нужен extractor) |
| `feature_mlp` | 36 признаков → 64 скрытых → GELU → 1 | ~2.4k параметров | только Python |
| **`hybrid_cnn_mlp`** | CharCNN-ветка (embedding→convs→pooling→`char_proj` GELU) + feature-ветка (36→`feat_fc1` GELU) → concat → linear head | компактная (~30–50k в пилоте, ~2.5 MB оценка/меньше в Colab), O(L) | **T9ED v2 INT8 + Vanilla JS + JS feature extractor** |

### 4.1. Почему гибрид

Пилот v1 и анализ данных показали:
- чисто символьные модели на family-disjoint сплите быстро переобучаются на train-семьи (train_loss падает, val_loss растёт уже к 4–5 эпохе) и на новых семьях дают низкий recall при консервативном пороге, кроме `wrong_layout`; словарная информация о том, является ли токен реальным словом, им недоступна;
- feature-модели сильно опираются на словарные признаки; на синтетике `known_whole`/`known_ratio_segments` почти разделяют классы, что даёт завышенные метрики относительно реального OOV-ввода;
- гибрид объединяет символьную устойчивость/обобщение на OOV и правописные признаки движка, при этом остаётся компактным и экспортируемым в INT8.

## 5. Обучение, чекпоинты, калибровка и честный отчёт

- Loss: `BCEWithLogitsLoss`; оптимизатор `AdamW`; gradient clipping; фиксированные seed, `torch.use_deterministic_algorithms(True)`, `cudnn.deterministic=True` на GPU.
- **Checkpoint v2 (`last.pt`, `best.pt`)**: weights, optimizer, epoch, global_step, best_val_loss/epoch, patience state, history, `dataset_manifest_hash`, `vocab_order_sha256`, `feature_order_sha256`, `feature_standardizer` (для feature/hybrid), RNG states, config. Атомарная запись `.tmp` + `os.replace`. `--resume` валидирует всё это и отклоняет несовместимые эксперименты.
- **Early stopping** по `val_loss` с patience/min_delta; лучший checkpoint восстанавливается после остановки.
- **Калибровка**: temperature scaling `p = sigmoid(logit / T)` по validation (LBFGS/NLL); отчёт ECE (15 бинов), reliability bins, Brier, NLL до/после.
- **Порог**: перебор на validation, максимизация recall при `FPR ≤ target_fpr`, при равенстве — более высокий порог. В отчёте и T9ED сохраняются `temperature`, `threshold`, `thresholds_by_target_fpr` (0.5%/1%/2%/5% в пилоте/Colab). Test оценивается только после выбора на validation.
- **Метрики**: Precision/Recall/F1/FPR/AUC/AP/NLL/Brier/ECE, recall по типам ошибок/категориям/языкам, FPR по негативным категориям/подкатегориям. `scripts/analyze_runs.py` дополнительно считает recall при FPR 0.5%/1%/2% и OOV-only срез (токены с `known_whole=0`).
- **Отчётность**: `EXPERIMENTS.md` фиксирует фактические числа, включая ухудшения после изменения генератора/данных и ограничения синтетики. Мы не заявляем о готовности полного/product-обучения, пока не решены лицензии словарей и нет оценки на реальном трафике.

## 6. INT8 T9ED v2 и Vanilla JS инференс без Python

### 6.1. Формат T9ED v1/v2

Файл (little-endian): `magic "T9ED" | version uint16 (1 или 2) | header_len uint32 | header_json UTF-8 | payload`.

- **v1 (`char_cnn`)**: прежний формат (embedding, convs, fc1, fc2), полностью обратно совместим.
- **v2 (`hybrid_cnn_mlp`)**:
  - header: `format, version=2, arch="hybrid_cnn_mlp", vocab[], vocab_size, max_len, emb_dim, convs[], pooling="max_avg", activation="gelu_exact", char_dim, feat_dim, feature_dim=36, feature_names[], feature_standardizer{means,stds}, calibration{temperature, threshold, target_fpr, thresholds_by_target_fpr}, metadata`;
  - payload: символьная часть (embedding + convs), затем `char_proj`, `feat_fc1`, `head` — каждая матрица int8 per-row + float32 scales/row + float32 bias; порядок фиксирован.
- Квантизация: симметричная per-row `q = clip(round(x/scale), -127, 127)`, `scale = max|x|/127`. Экспорт строит dequantized-копию, бит-в-бит совпадающую с JS-вычислениями; `.t9ed.probe.json` содержит токены, `features_raw/features_std`, ожидаемые logits/probs и FP32-разницу. T9ED v2 не содержит словарей и не требует Python.

### 6.2. Vanilla JS рантайм и JS-признаки

- `js/error_detector.js`: UMD, без зависимостей/eval/сети, поддерживает v1 и v2; `new T9ErrorDetector(buffer, {featureExtractor})`; для v2 `predict(token)` использует переданный экстрактор или `predict(token, rawFeatures36)`. Внутри — INT8-деквантование, точный GELU (erf A&S 7.1.26), свёртки, pooled max+avg, fusion-голова, `sigmoid(logit / T)` и сравнение с порогом.
- `js/feature_extractor.js`: чистый JS-порт всех 36 признаков `ned/features.py` (словарь/частоты, `ё`-фолдинг, modern/slang, edit-1 + deletion index по top-12000, раскладка QWERTY/ЙЦУКЕН, соседние клавиши, сегменты, смешанный скрипт). Индекс строится из тех же локальных файлов T9 (`data/ru_dict.txt.gz`, `data/en_dict.txt.gz`, `data/modern_dict.json`, `data/slang_dict.json`); в браузере доступна `loadFeatureIndexFromUrls(urls, fetch)`, в Node — сборка через `buildFeatureIndex` (parity-тест).
- `js/test_parity.js` проверяет для v2 совпадение 36 признаков JS vs Python (`max_abs_feature_diff`) и logits/probs/задержку; для v1 — только logits/probs. Фактические результаты — в `EXPERIMENTS.md`.

### 6.3. План интеграции в расширение (не выполнен на этом этапе)

1. Добавить `model.t9ed` (и индекс признаков/адаптер к существующим словарям движка) как отдельный ресурс расширения; не инлайнить в `content.js`, чтобы не расходовать лимит 320 КиБ.
2. В фоне держать один экземпляр `T9ErrorDetector`; вызывать `predict(currentToken)` только для неоднозначных случаев, с таймаутом/fallback на существующий движок.
3. Порог брать из `header.calibration.threshold`; при `probability < threshold` не вмешиваться. Никаких сетевых запросов.
4. Для гибрида в расширении переиспользовать уже загруженные словари движка через адаптер к 36 признакам (или локальный индекс), не дублируя данные; проверить лицензии/происхождение словарей до продукта.
5. Проверять интеграцию на отдельной ветке с E2E-тестами расширения и бюджетами; текущий research-код ничего в расширении не меняет.

## 7. Структура кода

| Файл | Назначение |
|---|---|
| `ned/common.py` | пути, хэши, seed, forbidden paths, версии protocol/generator/lexicon |
| `ned/keyboard.py` | QWERTY/ЙЦУКЕН соседи, раскладка, расстояния |
| `ned/lexicon.py` | авторский RU/EN лексикон v2, invented brands, unknown words |
| `ned/generator.py` | генерация ошибок (8 сценариев), баланс категорий, метаданные операций |
| `ned/splits.py` | family split, аудит утечек, верифицированный JSONL I/O |
| `ned/vocab.py` | фиксированный char-vocab и encoding |
| `ned/features.py` | 36 признаков движка, стандартизация, `FEATURE_NAMES_HASH` |
| `ned/models.py` | CharCNN, CharBiGRU, CharTransformer, FeatureClassifier, **HybridCNNMLP** |
| `ned/contextual.py` | 39 пар контекстно-разрешённых реальных опечаток и аудит отдельного среза |
| `js/feature_index_adapter.js`, `js/bench_feature_index_adapter.js` | прототип ленивого/переиспользующего словари индекса и его parity/benchmark |
| `EXPERIMENTS_V3.md`, `COLAB_READY.md` | фактические результаты v3, готовность и инструкция запуска T4 |
| `ned/calibration.py` | метрики, ECE, temperature scaling, выбор порога по validation |
| `ned/export.py` | INT8 per-row, T9ED v1/v2, probe, torch-инференс |
| `ned/train.py` | обучение, early stopping, checkpoint/resume v2, evaluation, export, epoch callback |
| `js/error_detector.js` | Vanilla JS рантайм T9ED v1/v2 (INT8, без зависимостей) |
| `js/feature_extractor.js` | Vanilla JS экстрактор 36 признаков из локальных словарей T9 |
| `js/test_parity.js` | parity признаков/логитов и латентность |
| `scripts/*.py` | данные, аудит утечек/качества, обучение, экспорт, оценка, сравнение, анализ прогонов, латентность, воспроизводимость |
| `colab/colab_train_neural_error_detector.ipynb` | Colab T4: GPU-check, Drive, resume, live-график, экспорт, parity, M1–M3 |
| `tests/test_pipeline.py` | unit-тесты пайплайна, включая гибрид и JS parity |
