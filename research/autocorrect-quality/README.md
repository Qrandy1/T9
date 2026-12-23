# Независимый аудит качества автокоррекции T9

Отдельный исследовательский пакет в ветке `research/autocorrect-quality`.
Не изменяет движок, словари, модели, `PLAN.md`, `package.json` и существующие тесты.

## Состав

- `data/research_cases.json` — валидированный основной набор (17.7-A): **1567 строгих** однозначных примеров (700 позитивов / 867 негативов, 55.3% проверок на отсутствие ложной замены) + **71 неоднозначный/спорный** пример в массиве `ambiguousCases` (исключены из строгих метрик). Исходный набор из 1580 примеров сохранён в `data/research_cases_original.json`; подробности — в `VALIDATION_17_7_A.md`.
- `data/holdout_cases.json` — **закрытый holdout из 300 новых примеров** (129 позитивов / 171 негатив, 57.0% негативов). Сформирован и заморожен до запуска; использован только для однократной финальной агрегатной проверки. Не использовать для подбора параметров/правил.
- `benchmark.js` — запускаемый бенчмарк через production `engine.js` + `background.js` в изолированной VM-песочнице.
- `tools/dataset_lib.js` — загрузка словарей и сбор существующих контрольных множеств.
- `tools/build_datasets.js` — детерминированная генерация наборов из открытых словарей проекта и независимых лингвистических списков (не из ответов движка).
- `tools/audit_datasets.js` — проверка объёмов, долей негативов, уникальности, схемы и пересечений с существующими контролями.
- `tools/analyze_results.js`, `tools/pattern_stats.js`, `tools/failure_causes.js` — анализ ошибок и причин.
- `results/` — сохранённые результаты прогонов и аудита.
- `REPORT.md` — итоговый отчёт с выводами, причинами ошибок, приоритетами и рекомендациями.
- `REPORT_17_7.md` — итоговый отчёт этапа 17.7: метрики до/после, этапы A–G, контрольные наборы, ресурсы и остаточные ошибки; финальные прогоны — `results/final_17_7_*.json`, однократный holdout — `results/holdout_results_17_7.json`.

## Быстрый запуск

```powershell
node research/autocorrect-quality/tools/audit_datasets.js
node research/autocorrect-quality/benchmark.js --json research/autocorrect-quality/results/research_results_normal.json
node research/autocorrect-quality/benchmark.js --mode soft --json research/autocorrect-quality/results/research_results_soft.json
node research/autocorrect-quality/benchmark.js --mode strict --json research/autocorrect-quality/results/research_results_strict.json
node research/autocorrect-quality/tools/analyze_results.js research/autocorrect-quality/results/research_results_normal.json research/autocorrect-quality/results/analysis_normal.txt
node research/autocorrect-quality/tools/pattern_stats.js
```

Holdout (только для финальной однократной валидации замороженного кандидата; в JSON не сохраняются отдельные ошибки):

```powershell
node research/autocorrect-quality/benchmark.js --holdout --json research/autocorrect-quality/results/holdout_results.json
```

## Методика

- Проверяется API `T9_AUTOCORRECT` (слово + левый контекст `prevWord`/`prev2Word`, как при постановке пробела/пунктуации).
- Режим по умолчанию: `aggressiveness=normal`, `yoMode=force`, `protectSlang=true`, `adaptiveAutocorrect=true`, `ignoreUppercase=true`, `hyphenSupport=true`, `keyboardProximity=true`, `learningEnabled=false` (чистый профиль без пользовательских данных).
- Сравнение ответов: без учёта регистра и с нормализацией `ё → е`, так как `yoMode=force` намеренно вставляет `ё` и это не должно считаться ошибкой слова.
- Позитив засчитывается как TP только при точном попадании в ожидаемую цель (для склейки/объединения — по всему диапазону `prevWord + word`). Неверная замена на позитиве считается одновременно промахом (FN_wrong) и ложным вмешательством в precision.
- Негатив — любой случай, когда движок изменил вход (включая замену предыдущего слова). FPR = FP / все негативные примеры.
- Формулы:
  - `Precision = TP / (TP + FP_neg + FN_wrong)`
  - `Recall = TP / (TP + FN_miss + FN_wrong)`
  - `F1 = 2PR/(P+R)`
  - `FPR = FP_neg / (FP_neg + TN)`
- Латентность: `engineMs` из ответа движка (`tookMs`) и wall-time вокруг сообщения; прогревочные запросы исключены, время загрузки словарей/SymSpell не входит (в current прогоне SymSpell CPU ~1.4 с, wall ~1.7 с).
- Неоднозначные примеры (ё/е без контекста, минимальные пары с потребностью в правом контексте, равноправные варианты написания, имена/бренды в разном регистре, спорный сленг) исключены из строгих метрик и анализируются отдельно.

## Проверка пересечений

`tools/audit_datasets.js` собирает 10 618 уникальных токенов и 6 007 ключей сценариев из существующих контрольных наборов (`scripts/benchmark.js`, `scripts/benchmark_hard.js`, `scripts/benchmark_ksr.js`, `scripts/benchmark_predict.js`, `scripts/punctuation_control_set.js`, `scripts/holdout/*`, `scripts/release_test/*`, литералы тестов `tests/**`).

Результат: **0 пересечений** по входным словам и ключам сценариев для research strict, holdout и ambiguous-набора; research и holdout не пересекаются по входным словам. Пересечение ожидаемых целевых токенов с существующей лексикой составляет 50/705 и относится только к общим служебным словам внутри целевых фраз (`русская морфология`, `склейки`, `контекстные пары`), а не к дублированию тестовых примеров.

Хэши наборов (SHA-256):

- `research_cases_original.json`: `19a0aa8a4b418f411da6a8a7f30e5dd6f52392f445743974befb456752c51d9c`
- `research_cases.json` (после 17.7-A): `8ffda1effc01e4be7a97c48f449b01c69d16c0d51f90305d73240fb61786f1f7`
- `holdout_cases.json`: `607f0bdacd1fe3f514952df0b1747fa02a5535ced45c889511e229ac510f2085`
