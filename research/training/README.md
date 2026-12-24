# G4 — тренировочный мост G2 → чистая Neural V2 (T9NL v1)

Ветка: `feature/savant-clean-v2-training-bridge`
База: `origin/feature/clean-corpus-large-source-adapter` @ `8c1467cc4db3b36622128cb5ec7fe2d55fb3a4b9`
Зона изменений: только `research/training/` и отметка в `PLAN.md`.
Production (`build.js`, `src/`, root bundles, `data/`) не изменялся. Реальные корпуса не скачивались, реальное обучение не запускалось.

## Что готово

1. **`g2_to_v2_adapter.py`** — отдельный воспроизводимый адаптер `G2 → native training inputs для Neural V2`.
2. **`train_clean_v2.py`** — отдельный тренер без legacy-датасетов/сетевых загрузок/старого кэша, с идентичностью чекпоинта, resume-only-по-совпадению и обязательной отдельной owner authorization для реального G2 (`real-unpc-large-pilot`).
3. **`configs/pilot_5m.json`** — первый пилот: 5 000 000 RU + 5 000 000 EN train-токенов (hard cap каждого 5 000 000), vocab caps 38 000 RU / 21 995 EN; legacy AMP fp16 на CUDA.
4. **`configs/pilot_5m_gtx1650_fp32.json`** — отдельный профиль для GTX 1650 4 ГБ: те же 5M+5M caps и T9NL v1, `batch_size=256`, явный `"amp": false` (FP32), EMA 0.999, QAT на последних 15%, тот же adapter config.
5. **`configs/scale.json`** — масштабируемый профиль: весь train-сплит G2, без лимита токенов, те же безопасные пределы словаря и архитектура.
6. **`configs/smoke.json`** + **`run_cpu_smoke.py`** — короткий синтетический CPU smoke: настоящие несколько optimizer-step, экспорт T9NL v1, парсинг production JS-парсером, parity.
7. **`colab_train_clean_v2.ipynb`** — Colab-ноутбук, который не скачивает корпуса и работает только с явно указанным проверенным G2-каталогом.
8. **`check_t9nl_parity.js`** — независимая проверка экспортированных байтов существующим `engine.js`/`parseNeuralLmBuffer` и сверка логитов с Python-эталоном.
9. **`test_g4_training_bridge.py`** — 12 минимальных тестов: только выдуманные синтетические G2-данные, включая отказ реального train/resume/export без approval и при изменении корпуса/конфига, а также проверку optional `training.amp` и его привязки к authorization/identity.

## Контракт входа G2

Адаптер принимает **ровно** три файла в каталоге G2 (никакого `vocab.json`, `corpus_packed.npz`, `last_ckpt.pt` и т.п.):

```text
train.jsonl
validation.jsonl
process_receipt.json
```

Проверяется:
- canonical JSON receipt и точный набор его полей; `schema_version=1`, `stage="G2"`;
- разрешённые режимы: `real-unpc-large-pilot` или `synthetic-unpc-large-pilot`; policy `g2-native-large-domain-v1`; `real_product_decontamination=false`; `pilot_admission_sha256 == scope_sha256`;
- точные SHA-256 и размеры `train.jsonl` и `validation.jsonl` из receipt, повторно до и после чтения; число строк, records, groups, лексические токены RU/EN и per-source counts;
- каждая строка — canonical JSON с точными полями G2, `split` соответствует файлу, `tokens` совпадает с развёрнутыми `token_runs`, все токены — нормализованные RU/EN-формы длиной ≤ 28;
- train/validation не пересекаются по `family_id`, `declared_family_id`, `(source_id, doc_id)` и хэшу точной последовательности токенов;
- DEV/holdout-деконтаминация переиспользует `train_neural_lm.load_benchmark_decontam_sets` и `compute_decontam_filter_hash`: проверяются 5-граммы и точные короткие примеры в обоих сплитах; любое совпадение — отказ;
- закрытый `RELEASE_TEST` не читается; пути с `release_test`, `neural_cache`, `neural_corpora` и т.п. отвергаются до чтения;
- вход и выход должны быть вне Git checkout и без path alias (8.3/short name, symlink и т.п.);
- выход — новый каталог, без перезаписи.

**Vocab и частоты строятся строго по train-сплиту.** Validation кодируется тем же train-vocab (OOV → `<unk>`) и сохраняется отдельно только для оценки; он не влияет на vocab и `token_freq`.

### Отдельная owner authorization для реального обучения

- **Реальный `G2→G4` адаптер может готовить данные** без неё (он только создаёт private bridge output).
- **Все три реальных режима** `train`, `--resume` и `--export-only` для bridge с `input.g2_mode == "real-unpc-large-pilot"` требуют одновременно `--owner-authorization <path>` и `--owner-authorization-sha256 <externally pinned sha>`. Без любого из них или при несовпадении SHA тренер отказывает до создания output/загрузки чекпоинта.
- **Synthetic smoke автономен:** для `synthetic-unpc-large-pilot` approval не нужен; передача approval в synthetic-режиме намеренно отвергается, чтобы не смешивать реальный допуск и smoke.
- Owner authorization — canonical JSON вне Git checkout, с точными полями:
  `schema_version=1`, `authorization_kind="owner-model-training-authorization"`, `decision="owner-approved-clean-neural-v2-training"`, `scope=["model_training"]`, `model_training_allowed=true`, `production_replacement_allowed=false`, `distribution_allowed=false`, `dataset_distribution_allowed=false`, `weights_distribution_allowed=false`, `approved_at_utc` в формате `YYYY-MM-DDTHH:MM:SSZ`, `profile`, `bridge_receipt_sha256`, `g2_receipt_sha256`, `g2_manifest_sha256`, `g2_scope_sha256`, `g2_pilot_admission_sha256`, `corpus_identity_sha256`, `vocab_order_sha256`, `config_sha256`, `architecture_sha256`, `training_config_sha256`, `sources_sha256`, `source_identities` (`[{"source_id": ..., "revision": ...}]` в отсортированном порядке), `g2_train_sha256`, `g2_validation_sha256`.
- Эти значения вычисляются из точного `bridge_receipt.json`, `config/config_sha256`, `sources` и версии `G4_BRIDGE_VERSION`; при изменении корпуса, bridge receipt, конфига, архитектуры, training-параметров или списка источников старая авторизация перестаёт подходить.
- `training_config_sha256` включает опциональное поле `training.amp` и `training.batch_size`; поэтому authorization, `identity_sha256` чекпоинта и `config_sha256` bridge автоматически связывают выбранный профиль `pilot_5m_gtx1650_fp32` (B256, `amp=false`) с точными байтами конфига. Старые профили без поля `amp` сохраняют прежний CUDA AMP-режим и прежние hashes.
- `bridge_receipt_sha256`, `config_sha256` и остальные поля проверяются по значению; разрешение `production_replacement` и `distribution` явно запрещены и не принимаются.
- В Colab-ноутбуке есть отдельная ячейка ввода `OWNER_AUTHORIZATION_PATH` / `OWNER_AUTHORIZATION_SHA256` и проверки до запуска обучения; для synthetic она печатает, что approval не требуется.

### Формат выхода адаптера

Новый каталог вне Git содержит ровно четыре файла:
- `vocab.json` — `special_tokens` (5), `ru_count`, `en_count`, `words` (сначала все RU ID, затем все EN ID), `train_token_id_counts`, `vocab_order_sha256`, `train_only=true`;
- `train.npz` — `tokens` (int32; перед каждым `token_run` вставлен `<bos>`), `doc_starts` (int64), `doc_langs` (uint8; 0=ru, 1=en);
- `validation.npz` — та же схема отдельно;
- `bridge_receipt.json` — полные source/token receipts, upstream G2 hashes, vocab, train/validation counts, DEV decontamination counts, gates и SHA-256 выходных файлов.

## Команды

Требования: Python 3.10+ с `numpy` и `torch` (для обучения; адаптер работает и без torch), Node для `check_t9nl_parity.js`. Запускать из корня checkout. Все `--output`/`--bridge-dir`/`--output-dir` должны быть вне репозитория; родительский каталог должен существовать.

### 1. Адаптер G2 → V2 inputs

```bash
python -B research/training/g2_to_v2_adapter.py \
  --g2-dir <private>/g2_output \
  --output <private>/g4_pilot_5m \
  --config research/training/configs/pilot_5m.json
```

Для масштабируемого варианта замените конфиг на `research/training/configs/scale.json`.

Для GTX 1650 4 ГБ используйте отдельный профиль `research/training/configs/pilot_5m_gtx1650_fp32.json` на **всех** трёх шагах (adapter → train → resume/export-only): профиль задаёт `batch_size=256`, `"amp": false` (FP32 без autocast/GradScaler), EMA 0.999 и QAT на последних 15% шагов. Смешивать bridge одного профиля с конфигом другого нельзя: `profile`, `config_sha256`, `training_config_sha256` и `identity_sha256` проверяются. Минимальные изменения: в `g4_config.py` разрешено только опциональное boolean `training.amp` (отсутствие = legacy AMP на CUDA; `false` = FP32); в `train_clean_v2.py` `resolve_amp_enabled()` управляет `GradScaler`/`autocast`, а backward исправлен на `scaler.scale(loss / grad_accum).backward()` (в исходном c7f5d05 AMP-путь падал на `scaler.unscale_`). `evaluate_model` остаётся production-функцией и на CUDA по-прежнему использует свой AMP-eval.

### 2. Обучение (GPU/Colab)

Реальный `real-unpc-large-pilot` bridge требует approval (см. раздел выше); для synthetic его не передавайте.

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_pilot_5m \
  --output-dir <private>/train_pilot_5m \
  --config research/training/configs/pilot_5m.json \
  --device cuda \
  --owner-authorization <private>/owner_model_training_authorization.json \
  --owner-authorization-sha256 <externally-pinned-sha256>
```

Возобновление **только** с тем же корпусом, конфигурацией и той же действующей authorization:

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_pilot_5m \
  --output-dir <private>/train_pilot_5m \
  --config research/training/configs/pilot_5m.json \
  --device cuda --resume \
  --owner-authorization <private>/owner_model_training_authorization.json \
  --owner-authorization-sha256 <externally-pinned-sha256>
```

`--resume` отвергнет старый `last_ckpt.pt`/`best_model.pt`, чекпоинт другой модели, другого корпуса, другого vocab или другой конфигурации: в чекпоинте хранятся `checkpoint_family="t9-clean-v2-g4"`, `bridge_version`, `adapter_receipt_sha256`, `corpus_identity_sha256`, `vocab_order_sha256`, `config_sha256`, `identity_sha256` и точный dict `training`. Каталог чекпоинтов: `checkpoints/last_clean_v2.pt`, `checkpoints/best_clean_v2.pt`.

Экспорт без обучения (только из совпадающего чекпоинта; для real тоже нужна authorization):

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_pilot_5m \
  --output-dir <private>/train_pilot_5m \
  --config research/training/configs/pilot_5m.json \
  --device cuda --export-only \
  --owner-authorization <private>/owner_model_training_authorization.json \
  --owner-authorization-sha256 <externally-pinned-sha256>
```

### 3. Проверка JS-парсером и parity

```bash
node research/training/check_t9nl_parity.js \
  <private>/train_pilot_5m/neural_lm.bin.gz \
  <private>/train_pilot_5m/parity_probe.json \
  <path-to-repo>
```

### 4. CPU smoke и тесты

```bash
python -B research/training/run_cpu_smoke.py --work-dir <fresh-dir-outside-git>
python -B -m unittest research/training/test_g4_training_bridge.py -v
```

CPU smoke создаёт синтетический G2 существующей synthetic-only фикстурой `research/clean-corpus-native/large_fixture.py` + `large_pilot.py`, прогоняет G4-адаптер, 3 реальных optimizer-step на CPU, экспортирует `neural_lm.bin.gz` и проверяет JS-парсером/parity. Это **не модель качества и не production-вес**.

## Фактически полученные результаты

### CPU smoke (Windows, Python 3.14.3, torch 2.16.0+cpu, Node 26.13.1)

Команда:

```powershell
python -B research/training/run_cpu_smoke.py --work-dir %TEMP%\t9-g4-cpu-smoke-run2
```

Выходные данные находятся вне Git: `C:\Users\Aynar\AppData\Local\Temp\t9-g4-cpu-smoke-run2`.
- synthetic G2 mode: `synthetic-unpc-large-pilot` (owner authorization не требуется, `owner_model_training_authorization_required=false`);
- adapter profile: `smoke`, vocab `1 029` (5 special + 512 RU + 512 EN), train 106 records / 3 392 lexical tokens (RU 1 632, EN 1 760), validation 201 records / 6 432 lexical tokens (RU 3 328, EN 3 104);
- `validation_used_for_vocab_or_freq: false`, `network_used: false`, `old_cache_used: false`, DEV 5-gram hits `0/0`, short exact hits `0/0`;
- обучение: 3 optimizer step, `loss=5.241122 → 4.852091`;
  - **nominal tokens per step:** `batch_size * grad_accum_steps * seq_len = 4 * 1 * 32 = 128`;
  - **фактические loss-bearing targets:** первый шаг `110`, всего за 3 шага `324` из `384` nominal (исключены `<pad>/<unk>/<bos>` цели); это разные величины, а не одно и то же число;
  - **первый измеренный шаг (ordinary):** `0.5227119000628591 с`, `nominal=244.88 ток/с`, `loss-bearing=210.44 цел./с`;
  - **по видам шагов:** ordinary `1` шаг, `0.522712 с`; QAT `2` шага, суммарно `0.417161 с`, среднее `0.20858 с`;
  - **validation:** `1` прогон, `0.121771 с`; **checkpoint:** `4` сохранения, суммарно `0.251576 с`; training wall `1.335553 с`;
  - **ETA:** логируется в каждом `g4-step` как `eta_seconds` по среднему времени уже измеренных шагов; финальный `last_logged_eta_seconds=0.0`;
  - **peak RSS:** `367 734 784` байт (~350.7 МиБ) — включает Python/PyTorch для tiny vocab/batch; это не GPU-замер;
- экспорт T9NL v1 прошёл: `vocab_size=1029`, `ru_count=512`, `en_count=512`, `dim=128`, `ffn_dim=512`, `num_layers=4`, `num_heads=4`, `topic_hidden_dim=128`;
- JS parser `parseNeuralLmBuffer` принял экспортированные байты; parity: `2` пробы (RU/EN), `8` кандидатов, `max_abs_diff=0.014721` при допуске `0.25`;
- `consoleErrors: []`; gates `quality_claim=false`, `production_replacement_allowed=false`, `distribution_allowed=false`, `closed_release_test_read=false`, `owner_model_training_authorization_required=false`, `owner_model_training_authorization_verified=false`.

**SHA-256 smoke-артефактов (вне Git):**
- `bridge_receipt.json`: `af7f2309b61cc83ed9e89257411db94e83da7ceab54b878422db27a8e19134a5`
- `training_receipt.json`: `922133d7bad481b498e9020de84455c8362991b1b7321f44dc6c84cb2d6e226b`
- `neural_lm.bin.gz`: `cf8577d85e5bcbd4f9a597ee25cc54976979af08e62472ee7692be307ba0862a`
- `neural_lm.bin.gz.manifest.json`: `4666823b19a5e5c5a1bed9a6cccf3fb0ff9e79df8e71f2803e393aecbcb438f5`
- `parity_probe.json`: `ff763b0b80aa4cdccbfb402553909fce88a092f141c22d7710fc52af9d3d921c`
- `adapter/vocab.json`: `2608c4c54a59b2be4b3c1b400411032039a0da508a900f5141a0f2fcf9428949`
- `adapter/train.npz`: `21ed42bef03d06a684217417a0f4c4e9692deff5137c3b783b029434c3e36040`
- `adapter/validation.npz`: `cd2cf20088ea677f0af42fe51166a2e7840131bded3f25819ccc33ce75dae588`
- `identity_sha256`: `964c0b64211f93b4c745335453dba4ec9dc7e3e81a87041f69420823405c2113`

**SHA-256 файлов моста:**
- `g2_to_v2_adapter.py`: `367219cc6787998e2b9bf7604d225eeff0b1bb5f88b799ffcdf725e87d74b409`
- `train_clean_v2.py`: `2946e59800088e81a84248b95638490ee7bc483955b1d3feabbc6ab68d8c0c0d`
- `g4_config.py`: `0070347863d9481143de32e0b52131bcad58567c7be130b87d1717c557b71fa1`
- `check_t9nl_parity.js`: `579b171b66fcd371ff0f5bd1d4d6f188b47019e1322bfa40115754532c7dd31b`
- `run_cpu_smoke.py`: `122ca906804e52fc187e62c32736dc5187e3ecbf1628f34380166b054e8eb8b6`
- `configs/pilot_5m.json`: `6497f0b7ea97c281bbd3728a3c4c8ef4dbd47b0ff4a4d70a988372d2b6dc288c`
- `configs/scale.json`: `57153366d5e698c3ecfa8b570951b70f15da286809c911fe0b349dd9a805648b`
- `configs/smoke.json`: `1f5c19000e04bc5ff6fa32db89ac67f81db8bd4eb266895774839476ad5e3125`

### Минимальные тесты

```powershell
python -B -m unittest research/training/test_g4_training_bridge.py -v
```

Фактически: **11 тестов, все PASS** (`Ran 11 tests in 17.062s`, Windows, последний контрольный прогон). Покрыто: детерминированность адаптера, train-only vocab (validation-only слова отсутствуют в vocab), отказ при подмене train/validation/receipt/лишнем файле/legacy-пути/превышении hard cap, отказ при DEV 5-gram в train и validation, отказ `--resume` со старым чекпоинтом и чужим identity, реальные train/resume/export-only без approval отвергаются, owner authorization с неверным SHA/scope/флагами/привязкой к корпусу/config/источникам отвергается, synthetic smoke остаётся автономным и отвергает лишний approval, экспорт+JS-совместимый чекпоинт и корректный повторный resume, статическая проверка отсутствия сетевых/legacy-загрузчиков.

## Ожидаемые RAM/VRAM и масштабирование batch

- Параметры модели при максимальном словаре 60 000: **8 629 472** параметра (~34.52 МБ fp32).
- Ожидаемая память обучения в fp32: веса `~34.5 МБ` + EMA `~34.5 МБ` + AdamW states `~69.0 МБ` + градиенты `~34.5 МБ` ≈ **173 МБ** только на параметры/оптимизатор; остальное — активации и PyTorch/CUDA-контекст.
- **VRAM (оценка, не измерено на GPU):** для конфигурации пилота `batch_size=128`, `seq_len=32`, `k_global=2048` ожидается порядка **1–2 ГБ** с CUDA-контекстом; для `batch_size=256` — порядка **2–4 ГБ**. Это ориентир для T4 16 ГБ, а не гарантия: фактический пик записывается в `training_receipt.json` → `training_metrics.cuda_max_memory_allocated_bytes` после запуска на целевой GPU. CPU smoke с batch=4 измерен отдельно (`peak_rss_bytes=367 734 784`), он не заменяет GPU-замер.
- **RAM на CPU/в хосте для 5M+5M токенов:** массивы train/validation (`int32`) ≈ 40–60 МБ, vocab и prefix-таблицы ~ несколько десятков МБ; основной вклад даёт PyTorch. Для пилота рекомендуется запас не менее 2–4 ГБ свободной RAM; это оценка, а не измеренный максимум для 5M токенов.
- **Время, throughput и ETA:** первый измеренный CPU-шаг — `0.522712 с` (ordinary шаг; `nominal_tokens_per_step=128`, `loss_bearing_targets=110`); это крошечный synthetic vocab=1029/batch=4/k=32, по нему нельзя обещать GPU-время пилота. В `training_receipt.json` раздельно сохраняются `throughput.nominal_tokens_per_step` / `measured_nominal_tokens_total` и фактическое `first_step_loss_bearing_targets` / `measured_loss_bearing_targets_total`, а также `timing_breakdown_seconds` по `ordinary_steps`, `qat_steps`, `validation`, `checkpoint`, `training_wall`. ETA в логах `g4-step` считается по среднему времени уже измеренных шагов (`eta_seconds`), а точное оставшееся время зависит от batch и GPU.
- **Масштабирование batch:**
  - увеличить `training.batch_size` в конфиге (растёт память активаций на микро-батч);
  - или увеличить `training.grad_accum_steps` — эффективный батч = `batch_size * grad_accum_steps`, память активаций не растёт пропорционально (backward выполняется на каждом микро-батче), но шаг становится дольше;
  - nominal токены на optimizer step = `batch_size * grad_accum_steps * seq_len` (`32`); фактические loss-bearing targets меньше из-за `<pad>/<unk>/<bos>` и отдельно пишутся в `throughput`/`timing_breakdown_seconds`;
  - число optimizer-шагов на эпоху = `floor(num_chunks / batch_size / grad_accum_steps)`;
  - после изменения конфига нужен новый adapter output и новый training output: `config_sha256` и `identity_sha256` входят в строгую проверку, старый checkpoint не будет молча переиспользован.

## Ограничения и trade-off

- Это **исследовательский кандидат**, а не релизное качество: CPU smoke проверяет только исполняемость моста, экспорт, формат T9NL v1 и JS-parity.
- Реальная owner authorization — это явный внешний файл с внешне закреплённым SHA; она не заменяет проверку прав на корпус и не разрешает production replacement или distribution.
- Без `neural_lm.bin.gz` теряются семантический канал, нейрореранкер, 2-словный Ghost Compose и адаптация стиля под сайт; точный список — в разделе зависимостей от нейромодели.
- N-граммы, словари, морфология и остальные ресурсы всё равно требуют отдельного подтверждения прав; G4 не меняет их права и не заявляет очистку.
- `RELEASE_TEST` не читается и не используется для выбора модель/гиперпараметров; DEV/holdout участвуют только как фильтр деконтаминации.
