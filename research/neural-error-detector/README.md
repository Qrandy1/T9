# Neural Error Detector — исследовательский прототип для T9

Инфраструктура обучения компактной локальной нейросети, оценивающей вероятность ошибки в набранном RU/EN слове. Всё находится в `research/neural-error-detector/`; существующий движок, `PLAN.md`, `package.json`, словари и модели **не изменялись**. Интеграция в расширение на этом этапе не выполнялась — подготовлены формат INT8 T9ED v1/v2, Vanilla JS рантайм и план интеграции.

- Архитектура, T9ED v2 и соответствие M1–M3: [ARCHITECTURE.md](ARCHITECTURE.md)
- Фактические результаты пилотов, разбор низкого recall и ограничения: [EXPERIMENTS.md](EXPERIMENTS.md)
- Происхождение данных и **нерешённые лицензии словарей**: [DATA_AND_LICENSES.md](DATA_AND_LICENSES.md)
- Colab для NVIDIA T4: [colab/colab_train_neural_error_detector.ipynb](colab/colab_train_neural_error_detector.ipynb)

## Что готово

- Детерминированный генератор данных **v2** (`ned-synth-v2`, `ned-lex-v2`): 8 типов ошибок, включая `fast_typing` и `multi_error` (2–3 одновременные опечатки), соседние клавиши, удаления/вставки/перестановки/удвоения, неверная раскладка, разговорная речь, технические термины, бренды, **неизвестные корректные слова** (`unknown_word`), смешанный RU/EN ввод; баланс категорий pos/neg в каждом сплите.
- Разделение train/validation/test по лексическим семьям до аугментации; `audit_splits.py` (утечки) и `audit_data_quality.py` (баланс, токенизация, дубли, feature-shortcut/OOV-срез).
- PyTorch-модели: `char_cnn`, `char_bigru`, `char_transformer`, `feature_logreg`, `feature_mlp` и новая компактная **`hybrid_cnn_mlp`** (CharCNN-ветка + MLP на 36 признаках движка, ~38k параметров в пилоте).
- Обучение с checkpoint v2 (`last.pt`/`best.pt`), `--resume`, early stopping, детерминизмом seed/RNG; epoch-callback для live-графика в Colab.
- Калибровка температуры, ECE/reliability bins, выбор порога **только на validation** для FPR 0.5%/1%/2%/5%; метрики и срезы по ошибкам/категориям/языкам; `scripts/analyze_runs.py` считает recall при FPR 0.5/1/2% и OOV-only срез.
- **INT8 экспорт T9ED v1/v2**: `char_cnn` (v1) и `hybrid_cnn_mlp` (v2, с `feature_names`/`feature_standardizer`, без словарей внутри); probe с ожидаемыми признаками/logits/probs.
- **Vanilla JS без Python**: `js/error_detector.js` (T9ED v1/v2, INT8, GELU, fusion) и `js/feature_extractor.js` (чистый JS-порт всех 36 признаков; индекс строится из локальных файлов T9). Parity проверяется `js/test_parity.js`: признаки ~1e-15, logits ~1e-6.
- Полностью переписанный Google Colab notebook для T4: GPU-check, Drive, resume после отключения, live-график обучения, метрики, экспорт/скачивание, parity, проверка M1–M3.
- 15 unit-тестов, скрипт проверки воспроизводимости/resume (включая hybrid).

## Требования

- Python 3.10+ (проверено на Python 3.14.3).
- PyTorch 2.2+ (проверено на `2.16.0+cpu`; в Colab — GPU-сборка).
- NumPy (устанавливается с PyTorch), matplotlib желателен для графиков в Colab.
- Node.js 22+ (проверено на 26.13.1) — для JS parity/латентности; для обучения не нужен.

Установка CPU-зависимостей:

```bash
python -m pip install --index-url https://download.pytorch.org/whl/cpu torch
python -m pip install -r requirements.txt
```

## Быстрый старт (CPU, smoke)

Команды выполняются из `research/neural-error-detector` (или с полными путями от корня репозитория).

```bash
cd research/neural-error-detector

# 1. Сгенерировать данные (по умолчанию smoke: 8000/2000/2000)
python scripts/generate_data.py --config configs/smoke_cpu.json --out-dir artifacts/data/smoke_cpu

# 2. Аудит утечек и качества/коротких путей
python scripts/audit_splits.py --data-dir artifacts/data/smoke_cpu
python scripts/audit_data_quality.py --data-dir artifacts/data/smoke_cpu --out artifacts/data/smoke_cpu/data_quality.json

# 3. Обучить Hybrid CNN+MLP, экспортировать INT8 T9ED v2, проверить JS parity
python scripts/train.py --config configs/smoke_cpu.json --arch hybrid_cnn_mlp \
  --data-dir artifacts/data/smoke_cpu --out-dir artifacts/runs/smoke_cpu/hybrid_cnn_mlp --export
node js/test_parity.js \
  --model artifacts/runs/smoke_cpu/hybrid_cnn_mlp/model.t9ed \
  --probe artifacts/runs/smoke_cpu/hybrid_cnn_mlp/model.t9ed.probe.json \
  --out artifacts/runs/smoke_cpu/hybrid_cnn_mlp/js_parity.json

# 4. (Опционально) CharCNN v1 и повторный standalone-экспорт из best.pt
python scripts/train.py --config configs/smoke_cpu.json --arch char_cnn \
  --data-dir artifacts/data/smoke_cpu --out-dir artifacts/runs/smoke_cpu/char_cnn --export
python scripts/export_int8.py --run-dir artifacts/runs/smoke_cpu/char_cnn --data-dir artifacts/data/smoke_cpu
```

`train.py` сам генерирует датасет, если нет `artifacts/data/<config>/manifest.json` (`--no-auto-data` отключает). `--export` работает для `char_cnn` (T9ED v1) и `hybrid_cnn_mlp` (T9ED v2).

## Сравнение архитектур (CPU-пилот v2)

```bash
python scripts/compare_architectures.py --config configs/pilot_hybrid_cpu.json
python scripts/analyze_runs.py \
  --runs-root artifacts/runs/pilot_hybrid_cpu \
  --data-dir artifacts/data/pilot_hybrid_cpu \
  --out artifacts/runs/pilot_hybrid_cpu/analysis.json
```

`pilot_hybrid_cpu`: 8000/2000/2000, 8 эпох, seed 1337, target FPR 2%, target_fprs `[0.005, 0.01, 0.02, 0.05]`. Обучает все 6 архитектур на одном split/seed/бюджете, экспортирует `char_cnn` и `hybrid_cnn_mlp`, пишет `comparison.json`/`comparison.md`; `analyze_runs.py` добавляет recall при FPR 0.5/1/2/5% и OOV-only срез. Фактические числа и честные ограничения — в [EXPERIMENTS.md](EXPERIMENTS.md).

Замер латентности Python-чекпоинтов (1 поток CPU):

```bash
python scripts/benchmark_latency.py \
  --runs-root artifacts/runs/pilot_hybrid_cpu \
  --data-dir artifacts/data/pilot_hybrid_cpu \
  --iters 100 --threads 1 \
  --out artifacts/runs/pilot_hybrid_cpu/latency_py.json
```

## Проверка воспроизводимости, resume и unit-тестов

```bash
# Детерминизм данных/двух обучений и эквивалентность "1 эпоха + --resume" == "2 эпохи";
python scripts/check_reproducibility.py --arch hybrid_cnn_mlp
python scripts/check_reproducibility.py --arch char_cnn

# Unit-тесты (stdlib unittest, без pytest; включают hybrid export и JS parity)
python tests/run_tests.py
```

`check_reproducibility.py` проверяет: одинаковые SHA-256 датасета; одинаковые `model_state_sha256`/метрики двух запусков; совпадение непрерывных 2 эпох и `1 эпоха + --resume`; отказ `--resume` при несовпадении `model_cfg`/manifest/vocab/feature order.

## Checkpoint, resume, калибровка и пороги

- `last.pt`/`best.pt` сохраняются атомарно после каждой эпохи в `--out-dir`.
- Checkpoint v2: веса, оптимизатор, эпоха, `best_val_loss`, early-stopping state, история, RNG, `dataset_manifest_hash`, `vocab_order_sha256`, `feature_order_sha256`, `feature_standardizer` (feature/hybrid), `model_cfg`, protocol version.
- Продолжение после разрыва:

```bash
python scripts/train.py --config configs/smoke_cpu.json --arch hybrid_cnn_mlp \
  --data-dir artifacts/data/smoke_cpu --out-dir artifacts/runs/smoke_cpu/hybrid_cnn_mlp \
  --resume --export
```

- Несовместимый resume/чекпоинт завершается ошибкой с объяснением (M2).
- Температура (NLL) и порог (максимальный recall при `FPR≤target`, при равенстве — более высокий порог) выбираются **только на validation**; test оценивается один раз. В `calibration.json` и `metrics.json` сохраняются `temperature`, `threshold`, `thresholds_by_target_fpr` для 0.5/1/2/5%.

## Экспорт INT8 и Vanilla JS

`scripts/train.py --arch hybrid_cnn_mlp --export` или `scripts/export_int8.py` создают:
- `model.t9ed` — T9ED v2: INT8 per-row веса CharCNN + feature MLP + fusion, header с vocab, `feature_names`, `feature_standardizer`, `calibration`;
- `model.t9ed.probe.json` — токены, `features_raw`/`features_std`, ожидаемые logits/probs, FP32 vs INT8 разница;
- `export_report.json`/`metrics.json` — размер, SHA-256, деградация FP32→INT8, метрики quantized test.

Пример гибридного инференса в JS (браузер/Node, без Python; словари T9 нужны для 36 признаков):

```js
const { T9ErrorDetector } = require('./js/error_detector.js');
const { T9FeatureExtractor, loadFeatureIndexFromUrls } = require('./js/feature_extractor.js');
const runtime = chrome.runtime; // в расширении: chrome.runtime / browser.runtime

// Индексируем локальные словари T9 (или адаптер к уже загруженным словарям движка)
const index = await loadFeatureIndexFromUrls({
  ru: runtime.getURL('data/ru_dict.txt.gz'),
  en: runtime.getURL('data/en_dict.txt.gz'),
  modern: runtime.getURL('data/modern_dict.json'),
  slang: runtime.getURL('data/slang_dict.json'),
});
const featureExtractor = new T9FeatureExtractor(index);
const buf = await (await fetch(runtime.getURL('model.t9ed'))).arrayBuffer();
const detector = new T9ErrorDetector(buf, { featureExtractor });
const res = detector.predict('првиет');
if (res.isError && res.probability >= res.threshold) {
  // кандидат на исправление; финальное решение остаётся за существующим движком
}
// Для v1 (char_cnn) достаточно: new T9ErrorDetector(buf).predict(token)
```

Подробности формата T9ED v1/v2 и план ленивой интеграции — в [ARCHITECTURE.md](ARCHITECTURE.md). Основной движок не изменялся.

## Google Colab (NVIDIA T4)

1. Откройте `colab/colab_train_neural_error_detector.ipynb` в Google Colab.
2. `Runtime -> Change runtime type -> T4 GPU`.
3. `Runtime -> Run all`. Ноутбук проверит GPU, склонирует ветку `research/neural-error-detector`, подготовит/проверит данные `colab_t4` (60 000/4 000/4 000), обучит `hybrid_cnn_mlp` с early stopping и live-графиком, сохранит чекпоинты в `MyDrive/t9_neural_error_detector/`, посчитает FP32/INT8 метрики и Recall при FPR 0.5/1/2%, построит графики, проверит JS parity (если есть `node`), сохранит/скачает `model.t9ed`, отчёты и браузерный zip.
4. После отключения снова запустите Run all: при наличии `last.pt` включится `RESUME`, данные с актуальным manifest переиспользуются, обучение продолжится с сохранённой эпохи.
5. Для сравнения всех архитектур на T4 установите `RUN_COMPARISON = True` в ячейке 9.

Ноутбук не использует платные API, не скачивает внешние корпуса и не обращается к `scripts/holdout`/`scripts/release_test`. **Полное обучение на T4 не запускалось** в этой работе; notebook проверен компиляцией ячеек и локальным CPU-пайплайном.

## Структура каталога

```
research/neural-error-detector/
├── README.md, ARCHITECTURE.md, EXPERIMENTS.md, DATA_AND_LICENSES.md
├── requirements.txt, .gitignore
├── configs/                # smoke_cpu, pilot_cpu, pilot_hybrid_cpu, colab_t4
├── ned/                    # lexicon, generator, splits, vocab, features, models, calibration, export, train, keyboard, common
├── scripts/                # generate_data, audit_splits, audit_data_quality, train, export_int8, evaluate,
│                           # compare_architectures, analyze_runs, benchmark_latency, check_reproducibility
├── js/                     # error_detector.js, feature_extractor.js, test_parity.js
├── colab/                  # colab_train_neural_error_detector.ipynb
├── tests/                  # test_pipeline.py, run_tests.py
└── artifacts/              # НЕ коммитится: датасеты, чекпоинты, модели, отчёты запусков
```

## Ограничения текущего этапа (важно)

- Данные синтетические; реальный пользовательский ввод, `scripts/holdout` и `scripts/release_test` не использовались. Абсолютные метрики нельзя переносить на реальный трафик.
- **Лицензии/происхождение существующих словарей T9 для 36 признаков (feature-ветка, hybrid, JS feature extractor) не подтверждены.** До этого нельзя заявлять о готовности продукта/полного обучения; подробности в [DATA_AND_LICENSES.md](DATA_AND_LICENSES.md).
- Словарные признаки на синтетике остаются коротким путём (`known_whole` negatives 0.386 vs positives 0.014); аудит предупреждает об этом, в отчёте приведён OOV-only срез. Категорийный дисбаланс исправлен.
- В пилоте 8k hybrid лучший по AUC/AP/NLL/OOV-AUC, но не по F1 (уступает `feature_mlp`) и быстро переобучается; результат на 60k/T4 не проверен.
- Символьные модели слабы при консервативном FPR (recall 0.10–0.18 при FPR≤2%); это family-disjoint задача + малый бюджет, а не ошибка токенизации.
- BiGRU/Transformer не экспортируются в INT8/JS; T9ED v1/v2 и JS реализованы для `char_cnn`/`hybrid_cnn_mlp`.
- Замер JS latency — в Node, не в браузере; сборка индекса признаков из словарей T9 в браузере требует отдельного замера/адаптера.
