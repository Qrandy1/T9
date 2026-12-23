# COLAB_READY — NED v3: готовность к обучению на Google Colab T4

Дата: 23.12.2026. Ветка: `research/neural-error-detector`. Ноутбук: `colab/colab_train_neural_error_detector.ipynb`.

## 1. Что уже готово (проверено локально)

- **Notebook исправлен**: валидный UTF-8, все русские инструкции/сообщения восстановлены, 13 ячеек. `scripts/check_notebook_encoding.py` проверяет UTF-8/JSON/компиляцию/отсутствие `U+FFFD` и серий `?`; ячейка 3 вызывает эту проверку сама. Статус: `ok=true`, 13/13 ячеек с русским текстом.
- **Последовательное исполнение ячеек** проверено локально без GPU в профиле `smoke` (`NED_PROFILE=smoke`, `NED_ALLOW_CPU=1`) через `scripts/run_notebook_local.py --profile smoke --clean`: **11/11 code-ячеек успешно, 39.86 с**, включая генерацию/аудит данных, обучение 2 эпох, INT8 экспорт, JS parity, адаптер индекса, архив и M1–M3 (log: `artifacts/_notebook_local_run_smoke.log`). Повторный запуск без `--clean` прошёл с `RESUME=True`, сохранённым `model_state_sha256` и `progress.json` (`resumed=true`).
- **Данные v3**: генератор `ned-synth-v3`, лексикон `ned-lex-v3` — 73 640 записей, 4 424 семейств, расширены unknown/technical/slang/AI/names/mixed, реалистичный `fast_typing`, отдельный контекстный срез `contextual_typos.jsonl` (78 записей, 39 пар). Нет повторов при генерации (capacity-aware выборка), проверены дубликаты/конфликты меток/утечки.
- **Полный датасет `t4_full` проверен локально**: `configs/t4_full.json` = 24 000 / 4 000 / 4 000; фактически 23 997 / 4 000 / 4 000, все токены уникальны, `leakage_free=true`, `tokenization_ok=true`, 0 ошибок генерации, генерация 6.9 с на CPU; на тесте full `known_whole` neg 0.207 vs pos 0.009 (снижено с v2 0.386).
- **Конфигурации T4**:
  - `configs/t4_smoke.json` — 800 / 200 / 200, 2 эпохи, маленькая hybrid-модель; быстрая проверка пайплайна.
  - `configs/t4_pilot.json` — 16 000 / 3 000 / 3 000, 6 эпох; сравнение архитектур (`compare_architectures.py`).
  - `configs/t4_full.json` — 24 000 / 4 000 / 4 000, до 12 эпох, hybrid 112 929 параметров (~117 КБ INT8 оценка), dropout 0.15, weight_decay 0.01, lr 0.0015, batch 256, early stopping patience 3, target FPR 1% (пороги также для 0.5/2/5%).
- **Поддержка GPU в обучении**: `ned/train.py` автоматически выбирает CUDA при наличии, переносит модель/батчи на устройство, сохраняет/восстанавливает CUDA RNG и проверяет совместимость `device_type` при resume. CPU-путь и детерминизм сохранены.
- **Честная оценка**: калибровка температуры и пороги выбираются только на validation; test оценивается после выбора; `scripts/evaluate_runs_v3.py` считает P/R/F1, фактический test FPR, ROC-AUC, PR-AUC, ECE, OOV-only срез, срезы по категориям/ошибкам/языкам, размер модели, INT8-деградацию и JS-латентность. Предыдущие результаты v2 сохранены в `EXPERIMENTS.md`; v3 — в `EXPERIMENTS_V3.md`.
- **Ablation / устойчивость / JS** выполнены на CPU: ablation (feature_mlp, hybrid, hybrid без known_whole, hybrid без словарной группы, dictionary baseline), 11 stability-пилотов, прототип адаптера `js/feature_index_adapter.js` с parity=0 и бенчмарком (создание <1 мс, без дублирующего known Map).
- **M1–M3**: `protocol_version=3`, `checkpoint_version=3`, manifest/SHA-256/лексикон/feature hash/standardizer/scheduler/RNG проверяются; `check_reproducibility.py --arch hybrid_cnn_mlp --scheduler cosine` подтвердил data/fresh/resume identical и отказ несовместимого resume; `python tests/run_tests.py` — **18/18 PASS**.
- **Возобновление после отключения GPU**: `last.pt`/`best.pt` атомарно сохраняются на Google Drive после каждой эпохи; при повторном `Run all` автоматически включается `RESUME`, данные с актуальным manifest переиспользуются. Для сброса — `FRESH_START = True` в ячейке обучения.

## 2. Что остаётся проверить (не заявлено как проверенное)

1. **Реальный запуск на NVIDIA T4 и Google Drive** — не выполнялся в этой работе (GPU/платные ресурсы не использовались). Локально проверены только CPU smoke и full-генерация/аудит данных.
2. **Фактическое качество full-модели** (24k) — не обучено; ожидания основаны на pilot v3 (8k) и не являются гарантией.
3. **Лицензии/происхождение словарей T9** (`data/ru_dict.txt.gz`, `data/en_dict.txt.gz`, `data/modern_dict.json`, `data/slang_dict.json`) — не подтверждены; feature-ветка/hybrid/JS extractor зависят от них. Не выпускать в продукт до юридической проверки.
4. **Браузерная интеграция и замер латентности в расширении** — Node-замеры и прототип адаптера готовы, но в основной движок ничего не интегрировалось.
5. **Реальный пользовательский трафик** — не использовался; `scripts/holdout` и `scripts/release_test` не читались. Абсолютные метрики синтетики нельзя переносить на продукт.
6. **Контекстные опечатки** — 78 записей выделены в отдельный срез; token-модель их не оценивает (нужен контекстный классификатор).

## 3. Пошаговый запуск для пользователя

1. Откройте `colab/colab_train_neural_error_detector.ipynb` в Google Colab (ветка `research/neural-error-detector` уже содержит актуальные файлы; ноутбук сам клонирует/обновит ветку).
2. `Runtime -> Change runtime type -> T4 GPU`.
3. (Опционально для быстрой проверки) в ячейке 1 задайте `os.environ['NED_PROFILE'] = 'smoke'` до вычисления `PROFILE` или установите `NED_PROFILE=pilot` для пилота. По умолчанию — `full`.
4. `Runtime -> Run all`.
5. Ноутбук: проверит GPU, смонтирует Drive (`MyDrive/t9_neural_error_detector/`), скачает/обновит ветку, проверит кодировку UTF-8, подготовит/проверит данные с SHA-256 и аудитами, обучит `hybrid_cnn_mlp` с early stopping и live-графиком, сохранит чекпоинты, экспортирует `model.t9ed`, проверит JS parity, запустит адаптер, посчитает метрики/OOV/категории и сохранит архив.
6. Если сессия прервалась — снова откройте ноутбук и `Run all`: увидите `RESUME = True`, обучение продолжится с сохранённой эпохи. Если нужно начать заново — поставьте `FRESH_START = True` в ячейке обучения.
7. Для сравнения архитектур на T4 установите `RUN_COMPARISON = True` в ячейке 10 (использует `configs/t4_full.json` и тот же seed/split/бюджет).

## 4. Ориентировочные ресурсы

- **Данные full**: ~8.5 МБ JSONL на Drive (train 6.4 МБ + val/test по 1.05 МБ + contextual 0.03 МБ + manifest/audit); генерация на CPU ~7 с локально (на Colab CPU может занять ~10–30 с).
- **Извлечение 36 признаков** из словарей T9 для ~32 тыс. токенов: ~секунды–десятки секунд CPU, память ~150–250 МБ (raw Python extractor).
- **Модель hybrid full**: 112 929 параметров; FP32 ~0.45 МБ; INT8 T9ED v2 ~117 КБ (payload+header; ориентир, точный размер после экспорта); чекпоинты `best.pt`/`last.pt` с AdamW state — ориентировочно несколько МБ каждый.
- **Обучение**: 24 000 train, batch 256, до 12 эпох + early stopping. На T4 ожидаемо несколько минут на весь notebook (точное время не измерялось; лимит Colab T4 обычно достаточен). VRAM для модели такого размера — существенно меньше 2 ГБ (batch 256, max_len 36); overhead CUDA/PyTorch ~1–2 ГБ. Диск/Drive: < 100 МБ на прогон с данными, чекпоинтами и архивом.
- **Платные API/внешние корпуса**: не используются.

## 5. Критерии успешного обучения

Технические (обязательные):
- Все ячейки `Run all` завершились без ошибок; `M1: leakage_free=True`, `forbidden_sources_used=False`, `tokenization_ok=True`, manifest/файлы прошли SHA-256.
- `M2 checkpoint verified`; `model_state_sha256 reproduced=True`; M1–M3 проверки в ячейке 11 прошли.
- Калибровка/порог только на validation (`calibration.json`), test оценён после выбора; фактические test FPR по целям 0.5/1/2/5% сохранены в `evaluation.json`.
- INT8 `model.t9ed` создан; FP32→INT8 деградация logits умеренная; JS parity: `mismatches_over_1e-3=0`, `feature_mismatches_over_1e-4=0`, `max_abs_logit_diff_js_vs_python < 1e-3`, `max_abs_feature_diff_js_vs_python < 1e-4`.
- Resume проверен на практике (повторный `Run all` после отключения продолжает с `last.pt`; несовместимый checkpoint отклоняется).

Ориентиры качества (не подгонять, смотреть на OOV и категории):
- На pilot v3 (8k) hybrid: ROC-AUC 0.8539, PR-AUC 0.8588, ECE 0.0236, OOV AUC 0.7996, F1 0.4634 @ val-FPR≤2% (фактический test FPR 0.008). Для full 24k разумный ориентир — не хуже pilot по ROC-AUC/OOV AUC и стабильная калибровка; сравнить с `feature_mlp` (на pilot выше F1/recall, ниже AUC/OOV AUC, выше test FPR). Если full hybrid внезапно покажет AUC < ~0.80 или OOV AUC < ~0.75, это повод разбираться (данные/скорость обучения), а не принимать результат.
- Модель < 3–5 МБ (фактически ~0.1 МБ), JS p50 в Node ~1 мс (в браузере измерить отдельно).

## 6. Какие файлы скачать после завершения

Скачать из `MyDrive/t9_neural_error_detector/` (или кнопкой `files.download` в ячейке 9):
- `runs/t4_full/hybrid_cnn_mlp/model.t9ed` — INT8 T9ED v2 модель;
- `runs/t4_full/hybrid_cnn_mlp/model.t9ed.probe.json` — probe для parity;
- `runs/t4_full/hybrid_cnn_mlp/metrics.json`, `calibration.json`, `export_report.json`, `js_parity.json`, `feature_index_adapter.json`, `progress.json`;
- `runs/t4_full/evaluation.json` и `evaluation.md` — честная оценка (test FPR, OOV, категории, JS latency);
- `t9_ned_browser_bundle.zip` — архив с моделью, JS-рантаймом (`error_detector.js`, `feature_extractor.js`, `feature_index_adapter.js`), `ARCHITECTURE.md`, `COLAB_READY.md`, `DATA_AND_LICENSES.md`, manifest;
- `runs/t4_full/hybrid_cnn_mlp/best.pt`/`last.pt` — если нужно дообучение/аудит;
- `data/t4_full/manifest.json`, `data/t4_full/data_quality.json`, `data/t4_full/data_distributions.json` — происхождение и аудит данных;
- при включённом `RUN_COMPARISON`: `runs/t4_full/comparison/comparison.json`, `comparison.md`.

## 7. Обоснованная рекомендация по архитектуре

**Рекомендуемая основа для T4 full: `hybrid_cnn_mlp` с полными 36 признаками**, компактная конфигурация из `configs/t4_full.json` (112 929 параметров, ~117 КБ INT8, dropout 0.15, weight_decay 0.01, early stopping, scheduler none), target FPR по умолчанию 1% с отчётом для 0.5/1/2/5%.

Почему:
- На pilot v3 hybrid — лучший по ROC-AUC (0.8539), PR-AUC (0.8588), ECE (0.0236) и OOV ROC-AUC (0.7996), существенно лучше простого словарного baseline (AUC 0.7602) и hybrid без словарной группы (0.7312), а также лучше feature_mlp по AUC/ECE/OOV AUC и фактическому test FPR (0.8% против 3.1% при цели 2%).
- Только hybrid экспортируется в автономный INT8 T9ED v2 + Vanilla JS и даёт приемлемую задержку (~0.8 мс p50 в Node на 36 признаках без учёта ленивой сборки индекса; прототип адаптера устраняет 1.5-секундную сборку индекса при переиспользовании словарей движка).
- Weight decay 0.01 немного улучшает AUC/PR-AUC/OOV AUC и уменьшает переобучение; уменьшение модели ниже 38k параметров ухудшает качество; cosine на pilot ухудшил AUC/ECE; dropout >0.25 снижает gap, но ухудшает калибровку. Поэтому full-конфиг умеренный, без агрессивной регуляризации/планировщика; early stopping обязателен.

Оговорка: если по бизнес-приоритету важнее максимальный recall/F1 при допустимом чуть большем FPR, `feature_mlp` на pilot выигрывает по F1 (0.554 vs 0.463) и OOV recall (0.399 vs 0.308). Поэтому после full-прогона hybrid рекомендуется также запустить `RUN_COMPARISON = True` (или отдельно `feature_mlp`) и сравнить на одинаковых validation-порогах, фактическом test FPR и OOV-срезе; решение о продуктовой архитектуре принимать по этим результатам и после подтверждения лицензий словарей.
