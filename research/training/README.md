# G4 — тренировочный мост G2 → чистая Neural V2 (T9NL v1)

Ветка: `feature/savant-clean-v2-training-bridge`
База: `origin/feature/clean-corpus-large-source-adapter` @ `8c1467cc4db3b36622128cb5ec7fe2d55fb3a4b9`
Зона изменений: только `research/training/` и отметка в `PLAN.md`.
Production (`build.js`, `src/`, root bundles, `data/`) не изменялся. Реальные корпуса не скачивались, реальное обучение не запускалось.

## Что готово

1. **`g2_to_v2_adapter.py`** — отдельный воспроизводимый адаптер `G2 → native training inputs для Neural V2`.
2. **`train_clean_v2.py`** — отдельный тренер без legacy-датасетов/сетевых загрузок/старого кэша, с идентичностью чекпоинта и resume-only-по-совпадению.
3. **`configs/pilot_5m.json`** — первый пилот: 5 000 000 RU + 5 000 000 EN train-токенов (hard cap каждого 5 000 000), vocab caps 38 000 RU / 21 995 EN.
4. **`configs/scale.json`** — масштабируемый профиль: весь train-сплит G2, без лимита токенов, те же безопасные пределы словаря и архитектура.
5. **`configs/smoke.json`** + **`run_cpu_smoke.py`** — короткий синтетический CPU smoke: настоящие несколько optimizer-step, экспорт T9NL v1, парсинг production JS-парсером, parity.
6. **`colab_train_clean_v2.ipynb`** — Colab-ноутбук, который не скачивает корпуса и работает только с явно указанным проверенным G2-каталогом.
7. **`check_t9nl_parity.js`** — независимая проверка экспортированных байтов существующим `engine.js`/`parseNeuralLmBuffer` и сверка логитов с Python-эталоном.
8. **`test_g4_training_bridge.py`** — 8 минимальных тестов: только выдуманные синтетические G2-данные.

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

### 2. Обучение (GPU/Colab)

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_pilot_5m \
  --output-dir <private>/train_pilot_5m \
  --config research/training/configs/pilot_5m.json \
  --device cuda
```

Возобновление **только** с тем же корпусом и конфигурацией:

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_pilot_5m \
  --output-dir <private>/train_pilot_5m \
  --config research/training/configs/pilot_5m.json \
  --device cuda --resume
```

`--resume` отвергнет старый `last_ckpt.pt`/`best_model.pt`, чекпоинт другой модели, другого корпуса, другого vocab или другой конфигурации: в чекпоинте хранятся `checkpoint_family="t9-clean-v2-g4"`, `bridge_version`, `adapter_receipt_sha256`, `corpus_identity_sha256`, `vocab_order_sha256`, `config_sha256`, `identity_sha256` и точный dict `training`. Каталог чекпоинтов: `checkpoints/last_clean_v2.pt`, `checkpoints/best_clean_v2.pt`.

Экспорт без обучения (только из совпадающего чекпоинта):

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_pilot_5m \
  --output-dir <private>/train_pilot_5m \
  --config research/training/configs/pilot_5m.json \
  --device cuda --export-only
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
python -B research/training/run_cpu_smoke.py --work-dir %TEMP%\t9-g4-cpu-smoke-run1
```

Выходные данные находятся вне Git: `C:\Users\Aynar\AppData\Local\Temp\t9-g4-cpu-smoke-run1`.
- synthetic G2 mode: `synthetic-unpc-large-pilot`;
- adapter profile: `smoke`, vocab `1 029` (5 special + 512 RU + 512 EN), train 106 records / 3 392 lexical tokens (RU 1 632, EN 1 760), validation 201 records / 6 432 lexical tokens (RU 3 328, EN 3 104);
- `validation_used_for_vocab_or_freq: false`, `network_used: false`, `old_cache_used: false`, DEV 5-gram hits `0/0`, short exact hits `0/0`;
- обучение: 3 optimizer step, `loss=5.241196 → 4.853243`;
  - **первый измеренный шаг:** `0.221076300018467 с`, `578.99 ток/с` при `effective_tokens_per_step=128`;
  - среднее по 3 шагам: `0.110469 с`, последний шаг `0.052997 с`;
  - **peak RSS:** `369 283 072` байт (~352 МиБ) — включает Python/PyTorch для tiny vocab/batch; это не GPU-замер;
- экспорт T9NL v1 прошёл: `vocab_size=1029`, `ru_count=512`, `en_count=512`, `dim=128`, `ffn_dim=512`, `num_layers=4`, `num_heads=4`, `topic_hidden_dim=128`;
- JS parser `parseNeuralLmBuffer` принял экспортированные байты; parity: `2` пробы (RU/EN), `8` кандидатов, `max_abs_diff=0.01488` при допуске `0.25`;
- `pageErrors/consoleErrors` в Node-контракте: `0`; gates `quality_claim=false`, `production_replacement_allowed=false`, `closed_release_test_read=false`.

**SHA-256 smoke-артефактов (вне Git):**
- `bridge_receipt.json`: `5bcad3c905d76f82e37dcc7d3d02b73128cfae7c2bd6633f723684f7e9ae867a`
- `training_receipt.json`: `ad5bbae4c9f119af58d57829f84c6a679c511d1a170100b6e7eec29107b8b99b`
- `neural_lm.bin.gz`: `ea5d22aab8ce5e6d4ecd92dcfdfed8a9016b5cc8a7ddc35244325601ea52c544`
- `neural_lm.bin.gz.manifest.json`: `07e7c694f9b0866c72428281efee076ef161403ece967a7313adb6bef98b0ca3`
- `parity_probe.json`: `c952237be3b72fc98a3ed43d6af3dca1bae15a863ca5674459f4204cb39c13c5`
- `adapter/vocab.json`: `2608c4c54a59b2be4b3c1b400411032039a0da508a900f5141a0f2fcf9428949`
- `adapter/train.npz`: `21ed42bef03d06a684217417a0f4c4e9692deff5137c3b783b029434c3e36040`
- `adapter/validation.npz`: `cd2cf20088ea677f0af42fe51166a2e7840131bded3f25819ccc33ce75dae588`

**SHA-256 файлов моста:**
- `g2_to_v2_adapter.py`: `f1466628de7ba00b06d99720fadf80b8045ec1e8944dda25aea38d5323e7a4bb`
- `train_clean_v2.py`: `e9eb9506d5a89a8290c94878a78e7b7b9acb43e26914a1ffe0633f1ccee5cf1c`
- `g4_config.py`: `0070347863d9481143de32e0b52131bcad58567c7be130b87d1717c557b71fa1`
- `check_t9nl_parity.js`: `579b171b66fcd371ff0f5bd1d4d6f188b47019e1322bfa40115754532c7dd31b`
- `run_cpu_smoke.py`: `122ca906804e52fc187e62c32736dc5187e3ecbf1628f34380166b054e8eb8b6`
- `configs/pilot_5m.json`: `6497f0b7ea97c281bbd3728a3c4c8ef4dbd47b0ff4a4d70a988372d2b6dc288c`
- `configs/scale.json`: `57153366d5e698c3ecfa8b570951b70f15da286809c911fe0b349dd9a805648b`
- `configs/smoke.json`: `2ed58bcdc8e658a4076d931a370e6adc387358ef56add02f408edff2a729225d`

### Минимальные тесты

```powershell
python -B -m unittest research/training/test_g4_training_bridge.py -v
```

Фактически: **8 тестов, все PASS** (`Ran 8 tests in 14.942s`, Windows, последний контрольный прогон). Покрыто: детерминированность адаптера, train-only vocab (validation-only слова отсутствуют в vocab), отказ при подмене train/validation/receipt/лишнем файле/legacy-пути/превышении hard cap, отказ при DEV 5-gram в train и validation, отказ `--resume` со старым чекпоинтом и чужим identity, экспорт+JS-совместимый чекпоинт и корректный повторный resume, статическая проверка отсутствия сетевых/legacy-загрузчиков.

## Ожидаемые RAM/VRAM и масштабирование batch

- Параметры модели при максимальном словаре 60 000: **8 629 472** параметра (~34.52 МБ fp32).
- Ожидаемая память обучения в fp32: веса `~34.5 МБ` + EMA `~34.5 МБ` + AdamW states `~69.0 МБ` + градиенты `~34.5 МБ` ≈ **173 МБ** только на параметры/оптимизатор; остальное — активации и PyTorch/CUDA-контекст.
- **VRAM (оценка, не измерено на GPU):** для конфигурации пилота `batch_size=128`, `seq_len=32`, `k_global=2048` ожидается порядка **1–2 ГБ** с CUDA-контекстом; для `batch_size=256` — порядка **2–4 ГБ**. Это ориентир для T4 16 ГБ, а не гарантия: фактический пик записывается в `training_receipt.json` → `training_metrics.cuda_max_memory_allocated_bytes` после запуска на целевой GPU. CPU smoke с batch=4 измерен отдельно (`peak_rss_bytes=369 283 072`), он не заменяет GPU-замер.
- **RAM на CPU/в хосте для 5M+5M токенов:** массивы train/validation (`int32`) ≈ 40–60 МБ, vocab и prefix-таблицы ~ несколько десятков МБ; основной вклад даёт PyTorch. Для пилота рекомендуется запас не менее 2–4 ГБ свободной RAM; это оценка, а не измеренный максимум для 5M токенов.
- **Время:** первый измеренный шаг CPU smoke — `0.221076 с`; это крошечный synthetic vocab=1029/batch=4/k=32, по нему нельзя обещать GPU-время пилота. На первом реальном шаге на целевой GPU смотрите `training_receipt.json` → `training_metrics.first_step_seconds` и лог `g4-step`.
- **Масштабирование batch:**
  - увеличить `training.batch_size` в конфиге (растёт память активаций на микро-батч);
  - или увеличить `training.grad_accum_steps` — эффективный батч = `batch_size * grad_accum_steps`, память активаций не растёт пропорционально (backward выполняется на каждом микро-батче), но шаг становится дольше;
  - эффективные токены на optimizer step = `batch_size * grad_accum_steps * seq_len` (`32`);
  - число optimizer-шагов на эпоху = `floor(num_chunks / batch_size / grad_accum_steps)`;
  - после изменения конфига нужен новый adapter output и новый training output: `config_sha256` и `identity_sha256` входят в строгую проверку, старый checkpoint не будет молча переиспользован.

## Ограничения и trade-off

- Это **исследовательский кандидат**, а не релизное качество: CPU smoke проверяет только исполняемость моста, экспорт, формат T9NL v1 и JS-parity.
- Без `neural_lm.bin.gz` теряются семантический канал, нейрореранкер, 2-словный Ghost Compose и адаптация стиля под сайт; точный список — в разделе зависимостей от нейромодели.
- N-граммы, словари, морфология и остальные ресурсы всё равно требуют отдельного подтверждения прав; G4 не меняет их права и не заявляет очистку.
- `RELEASE_TEST` не читается и не используется для выбора модель/гиперпараметров; DEV/holdout участвуют только как фильтр деконтаминации.
