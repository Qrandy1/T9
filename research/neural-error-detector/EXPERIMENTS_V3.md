# Отчёт о работах NED v3 (подготовка к T4)

Дата: 23.12.2026. Все числа ниже получены фактическими локальными запусками в этой рабочей копии; GPU/Colab-прогон **не выполнялся**. Предыдущие результаты v2 сохранены без изменений в [EXPERIMENTS.md](EXPERIMENTS.md). Платные ресурсы, персональные данные, `scripts/holdout` и `scripts/release_test` не использовались.

## 1. Исправление Colab notebook

- `colab/colab_train_neural_error_detector.ipynb` перезаписан в UTF-8: 13 ячеек (2 markdown + 11 code), все русские инструкции и сообщения восстановлены, проверено отсутствие `U+FFFD` и серий `??`.
- Добавлен `scripts/check_notebook_encoding.py`: строгий UTF-8, JSON-разбор, компиляция каждой code-ячейки, проверка отсутствия маркеров потери кодировки, наличие русских маркеров. Скрипт вызывается из ячейки 3 самого notebook и отдельно в unit-тестах. Проверка на текущем notebook: `ok=true`, 13/13 ячеек с кириллицей.
- Добавлен `scripts/run_notebook_local.py` — последовательное исполнение всех code-ячеек в локальном окружении (без Colab/GPU), с профилем `smoke` (`configs/t4_smoke.json`) и `NED_ALLOW_CPU=1`.
- Фактический локальный прогон: **11/11 code-ячеек успешно, 39.86 с** (log: `artifacts/_notebook_local_run_smoke.log`). Повторный запуск без `--clean` подтвердил resume: `RESUME` найден, `progress.json` содержит `resumed=true`, `model_state_sha256` совпал. Проверены generated data/audit, обучение 2 эпох, INT8 export, JS parity, прототип адаптера, bundle zip, M1–M3.
- Возобновление: `last.pt`/`best.pt` сохраняются атомарно после каждой эпохи на Google Drive; при повторном `Run all` включается `RESUME`, проверяются manifest/model_cfg/vocab/feature/standardizer/scheduler/device; после отключения GPU обучение продолжается со следующей эпохи. Для локальной проверки resume notebook можно запустить повторно без `--clean`.
- Реальные ограничения Colab/Drive отмечены в самом notebook и в [COLAB_READY.md](COLAB_READY.md): GPU-прогон не выполнялся, Drive-запись медленнее локальной, T4-сессия может быть отключена по лимиту.

## 2. Данные v3

Изменения (`ned-synth-v3`, `ned-lex-v3`, `PROTOCOL_VERSION=3`):

| Компонент | v2 | v3 |
|---|---:|---:|
| Записей лексикона | 33 758 | **73 640** |
| Семейств | 2 347 | **4 424** |
| `rare_valid` (включая unknown words) | 4 200 unknown words | 32 561 (EN 21 000 + RU 11 000 target) |
| `technical` | расширен в v2 | 11 197 (AI/ML/модели/термины + 8 000 детерминированных invented tech names) |
| `colloquial` | расширен в v2 | 3 289 (дополнительно ~700 RU/EN сленговых форм) |
| `mixed` | базовый набор v2 | 14 028 (AI/LLM/prompt/gpu/Drive/T9 mixed compounds) |
| `brands` | 9 000 invented | 9 182 (добавлены AI-бренды/модели и RU/EN сервисы) |

- `lexicon_hash` v3 (pilot/full): `12826aa9e266b3f9...` (полный в manifest).
- Улучшен `fast_typing`: 2–3 смаза кластеризуются вокруг одного окна набора (соседняя перестановка/удвоение, соседняя клавиша, пропуск/лишняя буква), а не независимые случайные позиции.
- Естественные опечатки, совпадающие с другими существующими словами: добавлен `ned/contextual.py` — 39 пар (78 записей RU/EN) с явными контекстами, однозначно задающими смысл (например, «лук» в «добавь в салат лук» vs опечатка в «открой лук в полу»). Они сохраняются в отдельном `contextual_typos.jsonl` (SHA-256 в manifest) и **не смешиваются** с token-only train/val/test, потому что одна и та же поверхностная форма имеет разные метки в разных контекстах; конфликтов внутри контекста нет, 38 токенов намеренно контекстно-неоднозначны. Аудит: `unique_contexts=78`, split 52/16/10.
- `_sample_negatives` больше не добивает датасет повторами: capacity-aware water-filling по категориям, при нехватке уникальных токенов генератор завершается ошибкой, а не искусственным дублированием. Полный набор `t4_full` (24 000/4 000/4 000) сгенерирован и проверен локально: 23 997 / 4 000 / 4 000, все токены уникальны в своих сплитах (3 кросс-сплитовых совпадения отброшены), 0 ошибок генерации, 6.9 с на CPU.
- Расширенный аудит `scripts/audit_data_quality.py`: длины по классам, скрипт/язык по классам, exact/casefold дубликаты и конфликты меток, контекстный срез. Добавлен `scripts/analyze_data_distributions.py`: распределения длин, частот (log bins), раскладок/скриптов, категорий, univariate AUC.

### 2.1. Влияние `known_whole` (честно)

| Набор / версия | pos known_whole | neg known_whole | AUC `known_whole` | AUC `unknown_segment_count` |
|---|---:|---:|---:|---:|
| v2 pilot test | 0.014 | 0.386 | 0.314 | 0.743 |
| v3 pilot test (8k) | 0.012 | **0.306** | 0.353 | 0.697 |
| v3 full verify test (24k) | 0.009 | **0.207** | 0.401 | 0.663 |

- Корреляция ослабла (не устранена полностью): на pilot относительное снижение доли known negatives 21%, на full — 46% (полный набор активнее использует расширенные OOV-категории из-за capacity-aware выборки). Искусственная балансировка классов/меток не применялась; расширены реальные по смыслу группы unknown/tech/slang/names, при этом `common` остаётся преимущественно словарным.
- Аудит v3 pilot всё ещё предупреждает о feature-shortcut (`known_whole` neg 0.306 vs pos 0.012), v3 full — уже нет жёсткого предупреждения (разница 0.198 < 0.25), но словарная группа всё равно остаётся сильным сигналом — это видно в ablation ниже.
- OOV-only test срез (pilot): n=1682 (988 pos / 694 neg); full verify: n=3568 (1982 pos / 1586 neg).

### 2.2. Распределения (v3 pilot test, class 0 / class 1)

| Признак | class 0 (clean) | class 1 (error) |
|---|---:|---:|
| Длина, mean / p50 / p90 | 9.10 / 9.0 / 12.0 | 9.37 / 9.0 / 13.0 |
| `known_whole=1` | 0.306 | 0.012 |
| Частота = 0 (OOV) | 0.694 | 0.988 |
| `edit1_possible` | 0.070 | 0.277 |
| `layout_fix_valid` | 0.000 | 0.043 |
| univariate AUC `length` | 0.524 | — |
| univariate AUC `is_mixed_script` | 0.493 | — |

Category balance сохранён (delta ≤ 2; pilot max category rate gap 0.0006, full 0.0003), дубликатов и конфликтов меток в token-only сплитах нет (`tokenization_ok=true`). Полный verify-набор показывает ту же картину (test: class 0 / class 1 `known_whole` 0.207 / 0.009; univariate AUC `edit1_possible` 0.588, `length` 0.518, `is_mixed_script` 0.495).

## 3. Ablation study (pilot v3 CPU, 8k train / 2k val / 2k test, seed 1337, 8 эпох, target FPR 2%)

Команда: `python scripts/run_ablation_v3.py --config configs/pilot_v3_cpu.json`, затем `python scripts/evaluate_runs_v3.py --runs-root artifacts/runs/pilot_v3_cpu/ablation --data-dir artifacts/data/pilot_v3_cpu --out ...`. Все строки — один и тот же split/seed/бюджет; температура и пороги выбраны только на validation; test оценён один раз. `dictionary_logreg` — простая линейная модель только на 20 словарных признаках; `hybrid_no_dictionary` — hybrid только на 16 структурных признаках; `hybrid_no_known_whole` — 35 признаков без `known_whole`.

| Вариант | Params | INT8 est./файл, байт | P | R | F1 | Test FPR (target 2%) | ROC-AUC | PR-AUC | ECE | OOV AUC | OOV R@2% | OOV FPR@2% |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `dictionary_logreg` | 21 | 28 | 0.9512 | 0.1560 | 0.2680 | 0.0080 | 0.7602 | 0.7607 | 0.0320 | 0.6612 | 0.1579 | 0.0115 |
| `feature_mlp` (all 36) | 2 433 | 2 888 | 0.9272 | 0.3950 | **0.5540** | 0.0310 | 0.8286 | 0.8363 | 0.0307 | 0.7629 | **0.3988** | 0.0418 |
| **`hybrid_cnn_mlp` (all 36)** | 38 113 | **44 262** (T9ED v2) | **0.9744** | 0.3040 | 0.4634 | **0.0080** | **0.8539** | **0.8588** | **0.0236** | **0.7996** | 0.3077 | **0.0115** |
| `hybrid_no_known_whole` (35) | 38 065 | 40 320 | 0.9410 | 0.3190 | 0.4765 | 0.0200 | 0.8512 | 0.8547 | 0.0430 | 0.7955 | 0.3229 | 0.0274 |
| `hybrid_no_dictionary` (16) | 37 153 | 39 408 | 0.9301 | 0.1730 | 0.2917 | 0.0130 | 0.7312 | 0.7560 | 0.0392 | 0.7339 | 0.1751 | 0.0115 |

Recall при одинаковых целевых FPR (порог выбран на validation, указан фактический test FPR):

| Вариант | R@valFPR0.5% (test FPR) | R@valFPR1% (test FPR) | R@valFPR2% (test FPR) | R@valFPR5% (test FPR) |
|---|---:|---:|---:|---:|
| `dictionary_logreg` | 0.0890 (0.0010) | 0.1420 (0.0060) | 0.1560 (0.0080) | 0.1750 (0.0120) |
| `feature_mlp` | 0.2430 (0.0150) | 0.2940 (0.0190) | 0.3950 (0.0310) | 0.4600 (0.0580) |
| `hybrid_cnn_mlp` | 0.2330 (0.0020) | 0.2640 (0.0050) | 0.3040 (0.0080) | 0.3980 (0.0360) |
| `hybrid_no_known_whole` | 0.2320 (0.0010) | 0.2570 (0.0030) | 0.3190 (0.0200) | 0.4030 (0.0460) |
| `hybrid_no_dictionary` | 0.1360 (0.0080) | 0.1520 (0.0110) | 0.1730 (0.0130) | 0.2590 (0.0370) |

Выводы:
- **Hybrid действительно использует и символьную, и словарную информацию**: удаление всей словарной группы (20 из 36 признаков) обрушивает ROC-AUC 0.8539 → 0.7312 (−0.123), PR-AUC 0.8588 → 0.7560, OOV AUC 0.7996 → 0.7339, F1 0.4634 → 0.2917. Одна char-ветка не различает новые корректные OOV-слова и искажения на family-disjoint сплите.
- **`known_whole` сам по себе не главный короткий путь**: без него AUC падает лишь на 0.0027, OOV AUC на 0.0041, но ECE ухудшается (0.0236 → 0.0430), а при 2% recall даже слегка выше (0.319 vs 0.304) — остальные словарные признаки (частота, edit1, раскладка, сегменты) и char-ветка компенсируют. При этом FPR на равном validation-пороге менее стабилен (0.020 vs 0.008 на test).
- **Простой словарный baseline слаб** (F1 0.268, OOV AUC 0.661): известной принадлежности/частоты/правок недостаточно для консервативного FPR и OOV.
- **Feature MLP лучше по F1/recall на pilot** (F1 0.554 vs 0.463; OOV recall 0.399 vs 0.308), но хуже по ROC-AUC/PR-AUC/ECE/OOV AUC и даёт более высокий фактический test FPR (3.1% при цели 2% против 0.8%); Hybrid — единственный, кто экспортируется в автономный INT8 T9ED v2 + Vanilla JS. Выбор зависит от приоритета: минимум ложных срабатываний/калибровка/OOV ранжирование/автономный JS → hybrid; максимум recall/F1 при риске немного большего FPR → feature_mlp. На T4 full это нужно перепроверить (см. рекомендованный план).

## 4. Устойчивость обучения (pilot v3 CPU)

Матрица `python scripts/run_stability_pilots.py --config configs/pilot_v3_cpu.json`: тот же split/seed/бюджет 8 эпох, early stopping по `val_loss` (patience 3, кроме `patience_1`). `gap = val_loss - train_loss` на последней эпохе.

| Вариант | Params | Best epoch / done | Best val loss | gap final | ROC-AUC | PR-AUC | ECE | F1@2% | R@2% | Test FPR@2% | OOV AUC |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| baseline (dropout 0.1, wd 1e-4, no sched) | 38 113 | 2 / 6 | 0.4930 | 0.660 | 0.8539 | 0.8588 | 0.0236 | 0.4634 | 0.304 | 0.008 | 0.7996 |
| dropout 0.25 | 38 113 | 2 / 6 | 0.4952 | 0.570 | 0.8517 | 0.8544 | 0.0309 | 0.4633 | 0.306 | 0.015 | 0.7967 |
| dropout 0.35 | 38 113 | 2 / 6 | 0.5042 | 0.554 | 0.8513 | 0.8534 | 0.0517 | 0.4710 | 0.313 | 0.016 | 0.7956 |
| wd 0.01 | 38 113 | 2 / 6 | 0.4908 | 0.559 | **0.8549** | 0.8593 | 0.0295 | 0.4327 | 0.278 | 0.007 | 0.8013 |
| wd 0.05 | 38 113 | 2 / 6 | 0.4965 | 0.633 | **0.8552** | **0.8601** | 0.0334 | 0.4611 | 0.302 | 0.008 | **0.8016** |
| cosine | 38 113 | 1 / 5 | 0.5112 | 0.315 | 0.8433 | 0.8530 | 0.0652 | 0.4533 | 0.296 | 0.010 | 0.7838 |
| plateau | 38 113 | 2 / 6 | 0.4930 | 0.516 | 0.8539 | 0.8588 | 0.0236 | 0.4634 | 0.304 | 0.008 | 0.7996 |
| small model (14.5k) | 14 505 | 1 / 5 | 0.5483 | 0.201 | 0.8247 | 0.8286 | 0.0631 | 0.3183 | 0.190 | 0.004 | 0.7563 |
| dropout0.25 + wd0.01 + cosine | 38 113 | 1 / 5 | 0.5125 | 0.238 | 0.8394 | 0.8489 | 0.0591 | 0.4389 | 0.284 | 0.010 | 0.7782 |
| small + dropout0.25 + wd0.01 + cosine | 14 505 | 1 / 5 | 0.5491 | 0.232 | 0.8246 | 0.8281 | 0.0625 | 0.3083 | 0.183 | 0.004 | 0.7562 |
| patience 1 | 38 113 | 2 / 4 | 0.4930 | 0.207 | 0.8539 | 0.8588 | 0.0236 | 0.4634 | 0.304 | 0.008 | 0.7996 |

Наблюдения:
- Переобучение после 2–3 эпох подтверждено: train_loss к 6-й эпохе падает до ~0.20, val_loss растёт с ~0.49 до ~0.86 при baseline; early stopping с patience 1 сокращает прогон до 4 эпох без потери лучшего результата (best checkpoint сохраняется отдельно).
- Weight decay 0.01–0.05 немного улучшает AUC/PR-AUC/OOV AUC и заметно уменьшает generalization gap (0.660 → 0.559/0.633), но не меняет dramatically метрики при выбранном пороге; dropout 0.25–0.35 уменьшает gap, но ухудшает калибровку/ECE.
- Cosine scheduler на малом бюджете ухудшил AUC/ECE и раньше остановился; plateau не дал отличий от baseline на 8k. Поэтому в full-конфиге scheduler отключён (none), рекомендуется включать только после проверки на достаточном объёме.
- Уменьшение модели (14.5k) заметно теряет качество (AUC 0.825, OOV AUC 0.756) — компактность ниже 38k на pilot не оправдана.
- Увеличение разнообразия данных (v2 → v3) расширило лексикон и OOV-негативы; абсолютные метрики v3 ниже v2 на pilot, что ожидаемо для более сложной и честной задачи (не прямое сравнение из-за другого набора).

## 5. Честная оценка и сохранение v2

Таблица v2 vs v3 (pilot 8k, CPU, seed 1337, target FPR 2%; v2 — старый генератор, v3 — новый):

| Метрика | v2 hybrid | v3 hybrid | v2 feature_mlp | v3 feature_mlp |
|---|---:|---:|---:|---:|
| Params | 38 113 | 38 113 | 2 433 | 2 433 |
| INT8 файл / оценка, байт | 44 221 | 44 262 | 2.8 KiB оценка | 2 888 |
| Precision @val FPR≤2% | 0.9615 | 0.9744 | 0.9371 | 0.9272 |
| Recall | 0.3750 | 0.3040 | 0.4170 | 0.3950 |
| F1 | 0.5396 | 0.4634 | 0.5772 | 0.5540 |
| Test FPR (target 2%) | 0.0150 | 0.0080 | 0.0280 | 0.0310 |
| ROC-AUC | 0.8832 | 0.8539 | 0.8770 | 0.8286 |
| PR-AUC (AP) | 0.8860 | 0.8588 | 0.8748 | 0.8363 |
| ECE (calibrated) | 0.0361 | 0.0236 | 0.0259 | 0.0307 |
| OOV ROC-AUC | 0.8186 | 0.7996 | 0.8076 | 0.7629 |
| OOV R@2% | 0.3803 | 0.3077 | 0.4189 | 0.3988 |
| `known_whole` neg / pos | 0.386 / 0.014 | 0.306 / 0.012 | — | — |
| Лексикон (записей / семейств) | 33 758 / 2 347 | 73 640 / 4 424 | — | — |
| Unit-тесты | 15/15 | 18/18 | — | — |

Метрики v2 сохранены в `EXPERIMENTS.md` и артефактах `artifacts/runs/pilot_hybrid_cpu`; v3 — в `artifacts/runs/pilot_v3_cpu/ablation/evaluation.{json,md}`. Порог и температура везде выбирались только на validation; фактический test FPR указан отдельно. Для v3 hybrid на pilot: ECE 0.0236, model 44 262 байта (T9ED v2), JS Node latency p50 0.819 мс / p95 1.413 мс (100–300 итераций, включая извлечение 36 признаков), FP32↔JS max |Δlogit| 9.54e-7, 0 mismatches >1e-3.

## 6. Производительность JavaScript (прототип)

Добавлен исследовательский адаптер `js/feature_index_adapter.js` (основной движок не изменён) и бенчмарк `js/bench_feature_index_adapter.js`. Адаптер:
- принимает уже загруженные словари T9 (`reuse: {ru, en, modern, slang, delIndex?}`) без копирования;
- при сырых текстах парсит словари лениво при первом обращении;
- не строит дублирующий merged `known` Map (в baseline 583 452 записи), а ищет по исходным словарям;
- deletion index строит лениво только при первом edit-1 запросе или переиспользует существующий;
- проверен parity с `js/feature_extractor.js` на 49 токенах: `max_abs_feature_diff = 0` для lazy_raw и reuse.

Замер Node 26.13.1 (`artifacts/research_v3/feature_index_adapter.json`, 200 итераций, heap — ориентир без принудительного GC):

| Режим | Создание индекса | Первый extract | p50 extract | Heap delta |
|---|---:|---:|---:|---:|
| baseline eager build | 1562 мс | 5.8 мс | 0.070 мс | ~183 МБ |
| lazy_raw (raw text, no merged known) | **0.37 мс** | 1392 мс (parse 1002 + del 380) | 0.090 мс | ~132 МБ |
| reuse maps (lazy delIndex) | 0.52 мс | 575 мс (delIndex) | 0.118 мс | GC-шум (~0 новых merged known) |
| reuse maps + reuse delIndex | 0.36 мс | 13.1 мс | 0.080 мс | ~5 МБ (шум) |

Вывод: при интеграции с уже загруженными словарями движка удаётся убрать ~0.58 млн дублирующих записей `known` и убрать из критического пути построение индекса (создание адаптера <1 мс; при переиспользовании SymSpell-индекса движка первый extract ~13 мс вместо 1.5 с). В браузере/расширении замеры ещё не выполнялись; основной движок не изменялся.

## 7. Проверки воспроизводимости, resume, M1–M3

- `python tests/run_tests.py`: **18/18 PASS** (добавлены тесты контекстного среза, feature selections/checkpoint hash, целостности UTF-8 notebook и детектора повреждённых `?`-последовательностей).
- `python scripts/check_reproducibility.py --arch hybrid_cnn_mlp --scheduler cosine --out-dir artifacts/reproducibility_v3_hybrid_cosine`: data identical, fresh identical, resume identical, incompatible resume rejected; cosine scheduler state сохраняется/восстанавливается.
- `checkpoint_version=3`, `protocol_version=3`; checkpoint содержит `device_type`, `feature_names`, `feature_selection`, `feature_order_sha256`, `feature_standardizer`, `scheduler_name/t_max/state`, `rng_state`. Resume отклоняет несовпадение arch/model_cfg/manifest/vocab/feature selection/standardizer/scheduler/device.
- M1: `leakage_free=true`, `forbidden_sources_used=false`, family-disjoint splits, `tokenization_ok=true`, SHA-256 всех файлов и контекстного среза проверяются при загрузке.
- M2: manifest hash/vocab hash/feature hash в checkpoint и metrics; атомарная запись `.tmp`+`os.replace`.
- M3: калибровка/пороги только на validation, test после выбора; сохранены `model_state_sha256`, история обучения, `evaluation.json/md`.
- Полный T4/GPU прогон не запускался; локально проверены smoke notebook, full dataset generation/audit, ablation/stability на 8k.

## 8. Ограничения и честный итог

1. Данные синтетические; реальный пользовательский ввод, `holdout`/`release_test` не читались; абсолютные метрики не переносятся на продукт.
2. Лицензии/происхождение словарей T9 (`data/ru_dict.txt.gz`, `data/en_dict.txt.gz`, `data/modern_dict.json`, `data/slang_dict.json`) не подтверждены; feature-ветка, hybrid и JS feature extractor зависят от них. До подтверждения нельзя заявлять продуктовую готовность.
3. `known_whole` корреляция ослаблена (pilot 0.306 / full 0.207 против v2 0.386), но словарная группа остаётся ключевой для hybrid: без неё AUC падает до 0.731. Это осознанная зависимость от доступных движку сигналов, а не только synthetic label leakage; OOV-срез приведён отдельно.
4. Hybrid не превзошёл feature_mlp по F1 на pilot; выбор архитектуры для T4 обоснован в `COLAB_READY.md`.
5. Полноценное обучение на T4 не запускалось; локальный CPU smoke и full dataset generation/audit подтверждают готовность инфраструктуры, но не итоговое качество full-модели.
6. Контекстные реальные опечатки (78 записей) сознательно выделены в отдельный срез и не используются token-моделью; для их учёта нужен контекстный классификатор.
7. JS latency измерена в Node, не в браузере; адаптер — прототип, не интегрирован в основной движок.
