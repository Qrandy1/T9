# Neural Error Detector — исследовательский прототип для T9

Инфраструктура обучения компактной локальной нейросети, оценивающей вероятность ошибки в набранном RU/EN слове. Всё находится в `research/neural-error-detector/`; существующий движок, `PLAN.md`, `package.json`, словари и модели **не изменялись**. Интеграция в расширение на этом этапе не выполнялась — подготовлены формат INT8, Vanilla JS рантайм и план интеграции.

- Архитектура и обоснование выбора: [ARCHITECTURE.md](ARCHITECTURE.md)
- Фактические результаты пилота и проверок: [EXPERIMENTS.md](EXPERIMENTS.md)
- Происхождение данных и лицензии: [DATA_AND_LICENSES.md](DATA_AND_LICENSES.md)
- Colab для NVIDIA T4: [colab/colab_train_neural_error_detector.ipynb](colab/colab_train_neural_error_detector.ipynb)

## Что уже готово

- Детерминированный генератор синтетических данных RU/EN: соседние клавиши, удаления, вставки, перестановки, удвоения, неверная раскладка, разговорная речь, техническая лексика, бренды/неизвестные слова, редкие корректные словоформы, смешанный RU/EN ввод.
- Разделение train/validation/test по лексическим семьям до аугментации, защита от пересечений и от чтения `scripts/holdout`, `scripts/release_test`, DEV-бенчмарков и `tests/`; аудит утечек.
- PyTorch-модели: `char_cnn` (выбранный автономный нейродетектор), `char_bigru`, `char_transformer`, `feature_logreg`, `feature_mlp` (baseline на 36 признаках существующего движка).
- Обучение с checkpoint (`last.pt`/`best.pt`), `--resume`, early stopping по validation loss, детерминированными seed/RNG.
- Калибровка температуры, ECE/reliability bins, выбор консервативного порога по validation при целевом FPR, метрики Precision/Recall/F1/FPR/AUC/NLL/Brier и срезы по категориям/типам ошибок.
- INT8 per-row экспорт CharCNN в самодостаточный бинарный формат **T9ED v1**, probe для parity, Vanilla JS рантайм `js/error_detector.js` и тест `js/test_parity.js`.
- Готовый Google Colab notebook для T4 (генерирует данные, обучает, экспортирует, проверяет parity).
- Unit-тесты, скрипт проверки воспроизводимости и resume-эквивалентности.

## Требования

- Python 3.10+ (проверено на Python 3.14.3).
- PyTorch 2.2+ (проверено на `2.16.0+cpu`; в Colab — GPU-сборка).
- NumPy (устанавливается вместе с PyTorch).
- Node.js 22+ — только для проверки Vanilla JS parity/латентности (проверено на Node 26.13.1).

Установка CPU-зависимостей (пример для Windows/Linux/macOS):

```bash
python -m pip install --index-url https://download.pytorch.org/whl/cpu torch
python -m pip install -r requirements.txt
```

Для GPU/Colab достаточно `pip install -r requirements.txt` (PyTorch уже есть в Colab).

## Быстрый старт (CPU, smoke)

Все команды ниже выполняются из каталога `research/neural-error-detector` (либо укажите полные пути от корня репозитория).

```bash
cd research/neural-error-detector

# 1. Сгенерировать данные (по умолчанию smoke: 8000/2000/2000)
python scripts/generate_data.py --config configs/smoke_cpu.json --out-dir artifacts/data/smoke_cpu

# 2. Проверить отсутствие утечек и посмотреть состав сплитов
python scripts/audit_splits.py --data-dir artifacts/data/smoke_cpu

# 3. Обучить CharCNN (early stopping, best.pt/last.pt, metrics.json) и экспортировать INT8 T9ED
python scripts/train.py --config configs/smoke_cpu.json --arch char_cnn \
  --data-dir artifacts/data/smoke_cpu --out-dir artifacts/runs/smoke_cpu/char_cnn --export

# 4. (Опционально) повторно экспортировать из best.pt и оценить квантованную модель
python scripts/export_int8.py --run-dir artifacts/runs/smoke_cpu/char_cnn \
  --data-dir artifacts/data/smoke_cpu

# 5. Проверить совпадение Vanilla JS рантайма с Python и измерить задержку
node js/test_parity.js \
  --model artifacts/runs/smoke_cpu/char_cnn/model.t9ed \
  --probe artifacts/runs/smoke_cpu/char_cnn/model.t9ed.probe.json \
  --out artifacts/runs/smoke_cpu/char_cnn/js_parity.json
```

`train.py` при отсутствии `artifacts/data/<config>/manifest.json` сам сгенерирует датасет по размерам из конфига; `--no-auto-data` отключает это поведение. `--export` поддержан для выбранной архитектуры `char_cnn`.

### Запуск без ручной генерации (одной командой)

```bash
python scripts/train.py --config configs/smoke_cpu.json --arch char_cnn --export
```

## Сравнение архитектур (пилот на CPU)

```bash
python scripts/compare_architectures.py --config configs/pilot_cpu.json
```

Скрипт обучает все пять архитектур на одном split/seed/бюджете (`pilot_cpu`: 8000/2000/2000, 8 эпох, seed 1337, target FPR 2%) и пишет `comparison.json` / `comparison.md` в `artifacts/runs/pilot_cpu/`. Отдельные архитектуры: `--arches char_cnn feature_mlp`.

Замер латентности сохранённых чекпоинтов (Python, 1 поток CPU):

```bash
python scripts/benchmark_latency.py \
  --runs-root artifacts/runs/pilot_cpu \
  --data-dir artifacts/data/pilot_cpu \
  --iters 100 --threads 1 \
  --out artifacts/runs/pilot_cpu/latency_py.json
```

## Проверка воспроизводимости, resume и unit-тестов

```bash
# Детерминизм данных, двух обучений и эквивалентность "1 эпоха + --resume" == "2 эпохи";
# плюс отказ несовместимого resume
python scripts/check_reproducibility.py

# Unit-тесты (stdlib unittest, без pytest)
python tests/run_tests.py
```

В `check_reproducibility.py` проверяются:
1. одинаковые SHA-256 файлов датасета при повторной генерации;
2. одинаковые `model_state_sha256` и метрики при двух независимых запусках обучения;
3. совпадение весов/метрик для непрерывных 2 эпох и `1 эпоха + --resume`;
4. отказ `--resume` при несовпадении `model_cfg` (а также manifest hash / vocab hash / protocol).

## Checkpoint, resume и early stopping

- `best.pt` и `last.pt` сохраняются атомарно после каждой эпохи в `--out-dir`.
- В чекпоинте: веса, оптимизатор, эпоха, `best_val_loss`, `epochs_without_improvement`, история, RNG-состояния, `dataset_manifest_hash`, `vocab_order_sha256`, конфиг модели.
- Продолжение после разрыва:

```bash
python scripts/train.py --config configs/smoke_cpu.json --arch char_cnn \
  --data-dir artifacts/data/smoke_cpu --out-dir artifacts/runs/smoke_cpu/char_cnn \
  --resume --export
```

- При несовместимости конфига модели/датасета/словаря/протокола `--resume` завершится ошибкой с объяснением — это защита от смешивания экспериментов (M2).
- Early stopping останавливает обучение после `patience` эпох без улучшения `val_loss` более чем на `min_delta`.

## Калибровка, порог и метрики

- `calibration.json` и `metrics.json` в `--out-dir` содержат температуру, порог для целевого FPR, пороги для 1%/2%/5%, ECE/reliability bins, метрики на validation и test, а также срезы:
  - recall по типам ошибок, категориям и языкам;
  - FPR по негативным категориям/подкатегориям (включая редкие слова, бренды, смешанный ввод).
- Температура и порог подбираются **только на validation**; test оценивается после этого один раз. Для quantized-модели в отчёт попадает оценка с экспортированными temperature/threshold.
- Целевой FPR задаётся в конфиге (`training.target_fpr`); при равенстве recall выбирается более высокий порог.

## Экспорт INT8 и Vanilla JS

`scripts/train.py --arch char_cnn --export` или `scripts/export_int8.py` создают:

- `model.t9ed` — INT8 per-row CharCNN + header JSON с vocab, архитектурой и калибровкой;
- `model.t9ed.probe.json` — 72 probe-токена с ожидаемыми logits/probabilities;
- `export_report.json` — размер, SHA-256, деградация FP32→INT8, метрики quantized test.

Проверка JS рантайма:

```bash
node js/test_parity.js --model <path>/model.t9ed --probe <path>/model.t9ed.probe.json
```

Рантайм `js/error_detector.js` — чистый Vanilla JS без зависимостей (UMD, браузер и Node):

```js
// Пример для последующей интеграции (не подключено к расширению на этом этапе)
const buf = await (await fetch(browser.runtime.getURL('model.t9ed'))).arrayBuffer();
const detector = new T9ErrorDetector(buf);
const res = detector.predict('првиет');
if (res.isError && res.probability >= res.threshold) {
  // кандидат на исправление; финальное решение остаётся за существующим движком
}
```

Формат T9ED v1 и план ленивой загрузки в расширение описаны в [ARCHITECTURE.md](ARCHITECTURE.md).

## Google Colab (NVIDIA T4)

1. Откройте `colab/colab_train_neural_error_detector.ipynb` в Google Colab.
2. Выберите `Runtime -> Change runtime type -> T4 GPU`.
3. Запустите ячейки по порядку. Ноутбук клонирует ветку `research/neural-error-detector`, генерирует данные `colab_t4` (60 000 / 4 000 / 4 000), обучает `char_cnn` с early stopping, экспортирует INT8, проверяет JS parity (если есть `node`) и сохраняет артефакты в Google Drive (`MyDrive/t9_neural_error_detector/`).
4. После разрыва сессии установите `RESUME = True` и перезапустите ячейки 1–2 и обучения: `last.pt` продолжит с сохранённой эпохи/состояния.
5. Для сравнения архитектур на T4: `python scripts/compare_architectures.py --config configs/colab_t4.json`.

Ноутбук не использует платные API, не скачивает внешние корпуса и не обращается к `scripts/holdout`/`scripts/release_test`.

## Структура каталога

```
research/neural-error-detector/
├── README.md
├── ARCHITECTURE.md
├── EXPERIMENTS.md
├── DATA_AND_LICENSES.md
├── requirements.txt
├── .gitignore
├── configs/                # smoke_cpu.json, pilot_cpu.json, colab_t4.json
├── ned/                    # библиотека: lexicon, generator, splits, features, models, calibration, export, train, keyboard, vocab, common
├── scripts/                # generate_data, audit_splits, train, export_int8, evaluate, compare_architectures, benchmark_latency, check_reproducibility
├── js/                     # error_detector.js, test_parity.js
├── colab/                  # colab_train_neural_error_detector.ipynb
├── tests/                  # test_pipeline.py, run_tests.py
└── artifacts/              # НЕ коммитится: датасеты, чекпоинты, модели, отчёты запусков
```

## Что не коммитится

`artifacts/` (датасеты JSONL, `.pt`, `.t9ed`, probe, логи запусков), `__pycache__`, `.ipynb_checkpoints` исключены в `.gitignore`. В репозиторий попадают только код, конфиги, ноутбук и документация.

## Ограничения текущего этапа

- Пилотные метрики получены на небольшом синтетическом наборе (8000 train) и не являются оценкой на реальном пользовательском вводе; релизный тест существующего проекта не использовался.
- `char_cnn` в пилоте уступает feature-baseline по AUC/F1 и имеет повышенный FPR на редких корректных словах; рекомендуется гибрид CharCNN + признаки движка (см. ARCHITECTURE.md).
- Feature-baseline читает существующие словари T9 (`data/*.dict*`, `data/*_dict.json`); перед продуктовым использованием нужно подтвердить их лицензии/происхождение (см. DATA_AND_LICENSES.md).
- T9ED v1 и JS рантайм реализованы для выбранной архитектуры `char_cnn`; экспорт BiGRU/Transformer не реализован (они сравнивались в PyTorch).
- В Colab-конфиге полное обучение не запускалось в рамках этого этапа (ноутбук готов к запуску на T4).
