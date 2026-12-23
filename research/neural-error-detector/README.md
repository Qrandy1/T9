# Neural Error Detector — исследовательский прототип для T9 (v3)

Инфраструктура обучения компактной локальной нейросети, оценивающей вероятность ошибки в набранном RU/EN слове. Всё находится в `research/neural-error-detector/`; существующий движок T9, `PLAN.md`, `package.json`, словари и модели **не изменялись**.

- Подготовка к T4 и пошаговый запуск: [COLAB_READY.md](COLAB_READY.md)
- Результаты v3 (данные, ablation, устойчивость, JS, notebook): [EXPERIMENTS_V3.md](EXPERIMENTS_V3.md)
- Архивные результаты v2: [EXPERIMENTS.md](EXPERIMENTS.md)
- Архитектура, T9ED v2, M1–M3: [ARCHITECTURE.md](ARCHITECTURE.md)
- Происхождение данных и нерешённые лицензии словарей: [DATA_AND_LICENSES.md](DATA_AND_LICENSES.md)
- Colab notebook (UTF-8, восстановленные русские инструкции): [colab/colab_train_neural_error_detector.ipynb](colab/colab_train_neural_error_detector.ipynb)

## Что готово в v3

- **Notebook** полностью переписан в UTF-8 (13 ячеек, русские инструкции), с автоматической проверкой кодировки (`scripts/check_notebook_encoding.py`) и профилями `smoke`/`pilot`/`full`. Последовательное исполнение code-ячеек локально на CPU в `smoke` профиле: 11/11 успешно (`scripts/run_notebook_local.py`). Resume после отключения GPU поддержан через атомарные `last.pt`/`best.pt` на Google Drive.
- **Данные v3** (`ned-synth-v3`, `ned-lex-v3`, `PROTOCOL_VERSION=3`): 73 640 записей лексикона, 4 424 семейства; расширены RU/EN сленг, технические термины, AI-модели/бренды, названия, mixed compounds, правильные неизвестные слова; реалистичный `fast_typing` (кластеры быстрых смазов); контекстные реальные опечатки, совпадающие с другими словами, вынесены в отдельный аудированный срез `contextual_typos.jsonl` (78 записей, 39 пар) и не смешиваются с token-only сплитами. Генерация без повторов (capacity-aware выборка), дубликаты/конфликты/утечки проверяются аудитами.
- **Корреляция `known_whole` ослаблена без искусственной балансировки**: доля known negatives на test 0.386 (v2) → 0.306 (v3 pilot) → 0.207 (v3 full verify) при positives 0.009–0.012. Словарная группа всё ещё важна (см. ablation); OOV-срез считается отдельно.
- **Ablation v3** на одинаковых данных: `feature_mlp`, `hybrid_cnn_mlp`, `hybrid` без `known_whole`, `hybrid` без словарной группы (16 структурных признаков), простой `dictionary_logreg` baseline. Результаты и выводы — в `EXPERIMENTS_V3.md`.
- **Устойчивость обучения**: исследованы dropout (0.25/0.35), weight decay (0.01/0.05), cosine/plateau scheduler, уменьшение модели, ранняя остановка (patience 1/3) и расширение данных; 11 сопоставимых CPU-пилотов, результаты в `EXPERIMENTS_V3.md`.
- **Честная оценка**: `scripts/evaluate_runs_v3.py` считает при порогах, выбранных только на validation, фактические test FPR для целей 0.5/1/2/5%, P/R/F1, ROC-AUC/PR-AUC, ECE, OOV-only, срезы по категориям/ошибкам/языкам, размер модели, INT8/JS-деградацию и JS-латентность. Предыдущие результаты v2 сохранены.
- **GPU/T4**: поддержка CUDA в обучении (автовыбор устройства, перенос батчей/модели, RNG/checkpoint device guard); конфигурации `configs/t4_smoke.json`, `t4_pilot.json`, `t4_full.json`; full dataset (24 000/4 000/4 000) проверен локально по уникальности/аудитам.
- **JavaScript**: `js/error_detector.js` (T9ED v1/v2 INT8), `js/feature_extractor.js` (36 признаков), `js/test_parity.js`; исследовательский прототип адаптера `js/feature_index_adapter.js` (ленивый парсинг, переиспользование словарей T9, без дублирующего known Map, ленивый deletion index) + `js/bench_feature_index_adapter.js` (parity=0, замеры). Основной движок не изменялся.
- **Тесты**: `python tests/run_tests.py` — 18/18 PASS. `scripts/check_reproducibility.py` подтверждает детерминизм генерации/обучения и resume (включая cosine scheduler и несовместимый checkpoint guard).

## Требования

- Python 3.10+ (проверено на Python 3.14.3).
- PyTorch 2.2+ (проверено на `2.16.0+cpu`; в Colab — GPU-сборка).
- NumPy (устанавливается с PyTorch), matplotlib опционален для графиков (в Colab устанавливается).
- Node.js 22+ (проверено на 26.13.1) — для JS parity/латентности; для обучения не нужен.

Установка CPU-зависимостей:

```bash
python -m pip install --index-url https://download.pytorch.org/whl/cpu torch
python -m pip install -r requirements.txt
```

## Быстрый старт (CPU, smoke v3)

Команды выполняются из `research/neural-error-detector`:

```bash
# 1. Сгенерировать данные v3 и проверить аудиты
python scripts/generate_data.py --config configs/pilot_v3_cpu.json --out-dir artifacts/data/pilot_v3_cpu
python scripts/audit_splits.py --data-dir artifacts/data/pilot_v3_cpu
python scripts/audit_data_quality.py --data-dir artifacts/data/pilot_v3_cpu --out artifacts/data/pilot_v3_cpu/data_quality.json
python scripts/analyze_data_distributions.py --data-dir artifacts/data/pilot_v3_cpu --out artifacts/data/pilot_v3_cpu/data_distributions.json

# 2. Обучение Hybrid CNN+MLP, INT8 T9ED v2 export, JS parity
python scripts/train.py --config configs/pilot_v3_cpu.json --arch hybrid_cnn_mlp \
  --data-dir artifacts/data/pilot_v3_cpu --out-dir artifacts/runs/pilot_v3_cpu/hybrid --export
node js/test_parity.js \
  --model artifacts/runs/pilot_v3_cpu/hybrid/model.t9ed \
  --probe artifacts/runs/pilot_v3_cpu/hybrid/model.t9ed.probe.json \
  --data-dir ../../data \
  --out artifacts/runs/pilot_v3_cpu/hybrid/js_parity.json
```

`train.py` сам генерирует датасет, если нет `artifacts/data/<config>/manifest.json` (`--no-auto-data` отключает).

## Ablation, устойчивость, честная оценка

```bash
python scripts/run_ablation_v3.py --config configs/pilot_v3_cpu.json \
  --data-dir artifacts/data/pilot_v3_cpu --out-root artifacts/runs/pilot_v3_cpu/ablation
python scripts/evaluate_runs_v3.py \
  --runs-root artifacts/runs/pilot_v3_cpu/ablation \
  --data-dir artifacts/data/pilot_v3_cpu \
  --out artifacts/runs/pilot_v3_cpu/ablation/evaluation.json

python scripts/run_stability_pilots.py --config configs/pilot_v3_cpu.json \
  --data-dir artifacts/data/pilot_v3_cpu --out-root artifacts/runs/pilot_v3_cpu/stability
python scripts/evaluate_runs_v3.py \
  --runs-root artifacts/runs/pilot_v3_cpu/stability \
  --data-dir artifacts/data/pilot_v3_cpu \
  --out artifacts/runs/pilot_v3_cpu/stability/evaluation.json
```

## Проверка воспроизводимости, resume и unit-тестов

```bash
python scripts/check_reproducibility.py --arch hybrid_cnn_mlp --out-dir artifacts/reproducibility_v3_hybrid
python scripts/check_reproducibility.py --arch hybrid_cnn_mlp --scheduler cosine --out-dir artifacts/reproducibility_v3_hybrid_cosine
python scripts/check_reproducibility.py --arch char_cnn --out-dir artifacts/reproducibility_v3_char
python tests/run_tests.py
```

`check_reproducibility.py` проверяет: одинаковые SHA-256 датасета; одинаковые `model_state_sha256`/метрики двух запусков; совпадение непрерывных 2 эпох и `1 эпоха + --resume`; отказ `--resume` при несовместимом `model_cfg`/manifest/vocab/feature order/scheduler/device.

## Notebook и локальная проверка

```bash
python scripts/check_notebook_encoding.py colab/colab_train_neural_error_detector.ipynb
python scripts/run_notebook_local.py --profile smoke --clean
```

Полный сценарий для Google Colab T4, ресурсы, критерии успеха, список файлов для скачивания и рекомендация по архитектуре — в [COLAB_READY.md](COLAB_READY.md).

## JavaScript adapter prototype

```bash
node js/bench_feature_index_adapter.js --data-dir ../../data --mode all --iters 200 \
  --out artifacts/research_v3/feature_index_adapter.json
```

Прототип не подключён к основному движку; parity с текущим `js/feature_extractor.js` подтверждён на 49 токенах (`max_abs_feature_diff=0`), замеры — в `EXPERIMENTS_V3.md`.

## Структура каталога

```
research/neural-error-detector/
├── README.md, ARCHITECTURE.md, EXPERIMENTS.md, EXPERIMENTS_V3.md, COLAB_READY.md, DATA_AND_LICENSES.md
├── requirements.txt, .gitignore
├── configs/                # smoke_cpu, pilot_cpu, pilot_hybrid_cpu, pilot_v3_cpu, t4_smoke, t4_pilot, t4_full
├── ned/                    # lexicon, contextual, generator, splits, vocab, features, models, calibration, export, train, keyboard, common
├── scripts/                # generate_data, audit_splits, audit_data_quality, analyze_data_distributions,
│                           # train, export_int8, evaluate, analyze_runs, compare_architectures,
│                           # evaluate_runs_v3, run_ablation_v3, run_stability_pilots,
│                           # benchmark_latency, check_reproducibility, check_notebook_encoding, run_notebook_local
├── js/                     # error_detector.js, feature_extractor.js, test_parity.js,
│                           # feature_index_adapter.js, bench_feature_index_adapter.js
├── colab/                  # colab_train_neural_error_detector.ipynb
├── tests/                  # test_pipeline.py, run_tests.py
└── artifacts/              # НЕ коммитится: датасеты, чекпоинты, модели, отчёты запусков
```

## Ограничения (важно)

- Данные синтетические; реальный пользовательский ввод, `scripts/holdout` и `scripts/release_test` не использовались. Абсолютные метрики нельзя переносить на реальный трафик.
- **Лицензии/происхождение словарей T9 для 36 признаков не подтверждены** (см. `DATA_AND_LICENSES.md`): feature-ветка, hybrid и JS feature extractor зависят от `data/ru_dict.txt.gz`, `data/en_dict.txt.gz`, `data/modern_dict.json`, `data/slang_dict.json`.
- Словарная группа признаков остаётся ключевой для hybrid (без неё ROC-AUC падает 0.854 → 0.731 на pilot); `known_whole` сам по себе — не единственный короткий путь. OOV-срез и ablation приведены честно.
- На pilot v3 hybrid лучше по AUC/AP/ECE/OOV AUC и фактическому test FPR, но `feature_mlp` лучше по F1/recall; итоговый выбор для продукта зависит от приоритета и проверяется на T4 full.
- Полноценное обучение на T4/GPU в этой работе **не запускалось**; локально проверены CPU smoke, полный датасет и пилоты.
- JS latency измерена в Node, не в браузере; адаптер — исследовательский прототип.
