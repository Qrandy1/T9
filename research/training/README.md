# G4 — тренировочный мост G2 → чистая Neural V2 (T9NL v1)

**Ветка:** `feature/savant-clean-v2-training-bridge`
**База:** `origin/feature/clean-corpus-large-source-adapter` @ `8c1467cc4db3b36622128cb5ec7fe2d55fb3a4b9`
**Предыдущий коммит G4:** `6913a24`
**Зона изменений:** только `research/training/` (и уже внесённая отметка в `PLAN.md`). Production, `build.js`, `src/`, root bundles, `data/`, словари и веса не изменялись. Реальные корпуса не скачивались, реальные тренировки не запускались.

## 1. Что реализовано

1. **`g2_to_v2_adapter.py`** — воспроизводимый G2 → native training inputs для Neural V2.
   - Старый режим `real-unpc-large-pilot` / `synthetic-unpc-large-pilot` сохранён без переименования в новый.
   - Новый отдельный режим смешанного корпуса: `mixed-approved-clean-corpus-v1`, policy `t9-mixed-g2-v1`.
   - `revision` источника принимает точную 40-hex Git revision (для OASST2 — `179dd21fc55192153d94adb0e0ce8f69e222bf75` без подмены/дополнения) или 64-hex SHA-256; `artifact_sha256` остаётся отдельным 64-hex SHA-256 списком.
   - Проверяет точный receipt, SHA-256/размеры `train.jsonl`/`validation.jsonl`, canonical JSON, строки и `token_runs`, per-source counts и per-source family counts при глобальном dedup (семья может пересекать источники), источники каждого документа, разделение train/validation, DEV/holdout 5-граммы и точные короткие примеры.
   - Vocab и частоты строятся **только по train** (и только по выбранным train-семействам), validation в них не участвует.
   - Поддерживает детерминированную whole-family выборку при языковых лимитах (без квот по источникам и без переноса исключённых семейств в validation).
2. **`train_clean_v2.py`** — отдельный тренер без legacy-датасетов, скачиваний и старого кэша.
   - Для реальных/смешанных G2 (`real-unpc-large-pilot`, `mixed-approved-clean-corpus-v1`) все три режима `train`, `--resume`, `--export-only` требуют отдельную owner authorization с внешне закреплённым SHA-256.
   - Synthetic `synthetic-unpc-large-pilot` остаётся автономным: approval не нужен и лишний approval отвергается.
   - Чекпоинты нового прогона: `checkpoints/last_clean_v2.pt`, `checkpoints/best_clean_v2.pt`, с exact corpus/config identity; старые `last_ckpt.pt`/`best_model.pt` и чужой корпус/config при resume отвергаются.
3. **Конфигурации:**
   - `configs/pilot_5m.json` — исходный UNPC/prior-combined профиль, 5M RU + 5M EN, политика `refuse_if_exceeds`;
   - `configs/scale.json` — исходный масштабируемый профиль;
   - **`configs/mixed_pilot_balanced.json`** — первый сбалансированный пилот на смешанном G2: 5 000 000 RU + 5 000 000 EN train-токенов, cap 5M/язык, `deterministic_whole_family`, vocab caps 38 000 RU / 21 995 EN;
   - **`configs/mixed_scale.json`** — более крупный запуск: 20 000 000 RU + 20 000 000 EN train-токенов, cap 20M/язык, тот же T9NL v1-compatible словарь и архитектура;
   - `configs/smoke.json` — короткий синтетический CPU smoke.
4. **`G2_TO_G4_CONTRACT.md`** — машинный контракт для локального Дота (G2): точные поля mixed-receipt, source admissions, допустимые семейства, формат строк, что должно прийти в G4. Код Дота не изменялся.
5. **`colab_train_clean_v2.ipynb`** — единая последовательность: проверка точного входа → G4 adapter → проверка receipt/owner authorization → проверка GPU/диска → короткий CUDA smoke с VRAM/throughput → полный train с checkpoint/resume → экспорт → JS parity.
6. **`check_t9nl_parity.js`** — парсинг экспортированных байтов штатным `engine.js`/`parseNeuralLmBuffer` и сверка с Python-эталоном.
7. **`test_g4_training_bridge.py`** — **16** минимальных тестов на выдуманных синтетических данных (старый и смешанный режимы, отказы, authorization, resume identity, timing).

## 2. Контракт смешанного G2 (кратко)

Полные детали и точные JSON-поля — в [`G2_TO_G4_CONTRACT.md`](G2_TO_G4_CONTRACT.md).

Новый режим **не подделывает** `real-unpc-large-pilot`:

- `mode = "mixed-approved-clean-corpus-v1"`, `policy.version = "t9-mixed-g2-v1"`;
- ровно три файла: `train.jsonl`, `validation.jsonl`, `process_receipt.json`;
- receipt связывает `manifest_sha256`, `scope_sha256`, `admission_receipt_sha256`, точные `train_sha256`/`train_bytes` и `validation_sha256`/`validation_bytes`, `counts` по языкам, `sources` и `config`;
- каждый источник имеет точную `revision` (40-hex Git revision или 64-hex SHA-256; OASST2 — ровно `179dd21fc55192153d94adb0e0ce8f69e222bf75`), `source_family` из таксономии `tatoeba_cc0`, `tatoeba_attributed_originals`, `common_voice_ru`, `oasst2`, `unpc`, собственные `admission_receipt_sha256`, `license_evidence_sha256`, `artifact_sha256` (только 64-hex SHA-256 артефактов), а также train/validation counts и groups;
- `groups` в каждом `sources[].train`/`validation` — число различных глобальных `family_id` в keep-строках источника. При глобальном dedup одна семья может объединять документы нескольких источников и учитываться в каждом из них; поэтому сумма per-source groups может быть больше `counts.<split>.groups`, и оба значения проверяются отдельно;
- каждый документ содержит `source_id`, `revision`, `source_sha256` (обязан входить в `artifact_sha256` этого источника), `doc_id`, `declared_family_id`, `family_id`, `lang`, `tokens`, `token_runs`, `split`;
- минимум два источника и минимум две разные `source_family`; фактическое соотношение источников и языков приходит из G2, G4 не придумывает квоты по источникам;
- таксономия названий источников **не является разрешением**: нужны отдельные admission/license evidence и owner authorization для обучения.

## 3. Owner authorization (реальный и смешанный режимы)

Для `real-unpc-large-pilot` и `mixed-approved-clean-corpus-v1` команды `train`, `--resume` и `--export-only` требуют оба аргумента:

```bash
--owner-authorization <private>/owner_model_training_authorization.json \
--owner-authorization-sha256 <externally-pinned-sha256>
```

Authorization — canonical JSON вне Git checkout, с точными полями:
`schema_version=1`, `authorization_kind="owner-model-training-authorization"`, `decision="owner-approved-clean-neural-v2-training"`,
`scope=["model_training"]`, `model_training_allowed=true`,
`production_replacement_allowed=false`, `distribution_allowed=false`, `dataset_distribution_allowed=false`, `weights_distribution_allowed=false`,
`approved_at_utc` (`YYYY-MM-DDTHH:MM:SSZ`),
`profile`, `bridge_receipt_sha256`, `g2_receipt_sha256`, `g2_contract_version`,
`g2_manifest_sha256`, `g2_scope_sha256`, `g2_pilot_admission_sha256`, `g2_admission_receipt_sha256`,
`corpus_identity_sha256`, `vocab_order_sha256`, `config_sha256`, `architecture_sha256`,
`training_config_sha256`, `sources_sha256`, `source_identities`, `g2_train_sha256`, `g2_validation_sha256`.

Отказ гарантирован при отсутствии файла/аргумента, неверном SHA, не-canonical JSON, неверном scope/булевых флагах, изменении корпуса/bridge receipt/manifest/config/архитектуры/sources, а также при попытке передать approval в synthetic smoke.

## 4. Команды

Требования: Python 3.10+ с `numpy` и `torch` (для обучения), Node для JS parity. Запуск из корня checkout. Все приватные пути должны быть вне Git checkout; родительские каталоги выходов должны существовать.

### 4.1. G2 → G4 adapter (смешанный корпус)

```bash
python -B research/training/g2_to_v2_adapter.py \
  --g2-dir <private>/mixed_g2_output \
  --output <private>/g4_mixed_pilot \
  --config research/training/configs/mixed_pilot_balanced.json
```

Для большего запуска — `configs/mixed_scale.json`. Для старого режима — `configs/pilot_5m.json` или `configs/smoke.json`.

### 4.2. Полный train (реальный/смешанный G2)

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_mixed_pilot \
  --output-dir <private>/train_mixed_pilot \
  --config research/training/configs/mixed_pilot_balanced.json \
  --device cuda \
  --owner-authorization <private>/owner_model_training_authorization.json \
  --owner-authorization-sha256 <externally-pinned-sha256>
```

Resume после обрыва:

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_mixed_pilot \
  --output-dir <private>/train_mixed_pilot \
  --config research/training/configs/mixed_pilot_balanced.json \
  --device cuda --resume \
  --owner-authorization <private>/owner_model_training_authorization.json \
  --owner-authorization-sha256 <externally-pinned-sha256>
```

Export-only:

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_mixed_pilot \
  --output-dir <private>/train_mixed_pilot \
  --config research/training/configs/mixed_pilot_balanced.json \
  --device cuda --export-only \
  --owner-authorization <private>/owner_model_training_authorization.json \
  --owner-authorization-sha256 <externally-pinned-sha256>
```

### 4.3. JS parity

```bash
node research/training/check_t9nl_parity.js \
  <private>/train_mixed_pilot/neural_lm.bin.gz \
  <private>/train_mixed_pilot/parity_probe.json \
  <path-to-repo>
```

### 4.4. CPU smoke и тесты

```bash
python -B research/training/run_cpu_smoke.py --work-dir <fresh-dir-outside-git>
python -B -m unittest research/training/test_g4_training_bridge.py -v
```

## 5. Фактические результаты

### 5.1. Синтетический CPU smoke (Windows, Python 3.14.3, torch 2.16.0+cpu, Node 26.13.1)

Команда:

```powershell
python -B research/training/run_cpu_smoke.py --work-dir %TEMP%\t9-g4-cpu-smoke-run4
```

Выход вне Git: `C:\Users\Aynar\AppData\Local\Temp\t9-g4-cpu-smoke-run4`.

- synthetic G2 mode: `synthetic-unpc-large-pilot`; owner authorization не требуется/не проверялась (`owner_model_training_authorization_required=false`);
- adapter profile `smoke`: vocab `1 029` (5 special + 512 RU + 512 EN), train 106 records / 3 392 lexical tokens (RU 1 632, EN 1 760), validation 201 records / 6 432 lexical tokens (RU 3 328, EN 3 104);
- `validation_used_for_vocab_or_freq: false`, `network_used: false`, `old_cache_used: false`, DEV 5-gram hits `0/0`, short exact hits `0/0`;
- 3 optimizer steps, loss `5.241122 → 4.852091`;
- nominal (`batch_size * grad_accum * seq_len`) = `4 * 1 * 32 = 128` токенов/шаг; **фактические loss-bearing targets**: шаг 1 = `110`, всего `324/384`;
- первый шаг: `step_kind=ordinary`, `0.6592371000442654 с`, `194.16 nominal ток/с`, `166.86 loss-bearing целей/с` (нагрузка CPU в этом прогоне была выше предыдущих; абсолютное время не является обещанием GPU-скорости);
- ordinary steps: `1` шаг, `0.659237 с`; QAT steps: `2` шага, `0.196587 с` (среднее `0.098293 с`);
- validation: `1` прогон, `0.046737 с`; checkpoint: `4` сохранения, `0.236882 с`; training wall `1.150128 с`;
- ETA логируется в `g4-step` по измеренным `loss_bearing_targets_per_second` (`eta_basis=measured_loss_bearing_targets_per_second`); первый шаг показывает `eta_expected_remaining_loss_bearing_targets=220.0`, `eta_seconds=1.318474`;
- peak RSS: `367 734 784` байт (~350.7 МиБ) — это CPU/PyTorch smoke с vocab=1029/batch=4, **не GPU-замер и не обещание скорости**;
- экспорт T9NL v1: `vocab_size=1029`, `ru_count=512`, `en_count=512`, `dim=128`, `ffn_dim=512`, `num_layers=4`, `num_heads=4`, `topic_hidden_dim=128`;
- production JS parser `parseNeuralLmBuffer` принял экспортированные байты; parity: `2` пробы (RU/EN), `8` кандидатов, `max_abs_diff=0.014721` при допуске `0.25`;
- gates: `quality_claim=false`, `production_replacement_allowed=false`, `distribution_allowed=false`, `closed_release_test_read=false`, `owner_model_training_authorization_required=false`, `owner_model_training_authorization_verified=false`.

**SHA-256 smoke-артефактов (вне Git):**
- `bridge_receipt.json`: `f41bbe2acdc5cfa9a92d81ee47af8e368d57d66edfb0a0e795c64ca5d5b496b2`
- `training_receipt.json`: `49f9830be0f22c401bd3524ca13196d20507144ee3918ee7889e1dcc070d9bad`
- `neural_lm.bin.gz`: `cf8577d85e5bcbd4f9a597ee25cc54976979af08e62472ee7692be307ba0862a`
- `neural_lm.bin.gz.manifest.json`: `4666823b19a5e5c5a1bed9a6cccf3fb0ff9e79df8e71f2803e393aecbcb438f5`
- `parity_probe.json`: `ff763b0b80aa4cdccbfb402553909fce88a092f141c22d7710fc52af9d3d921c`
- `adapter/vocab.json`: `78b38f2f82780753d6e3aca9427f6cf3912f670febc4a09ac61949c3d26e63f3`
- `adapter/train.npz`: `21ed42bef03d06a684217417a0f4c4e9692deff5137c3b783b029434c3e36040`
- `adapter/validation.npz`: `cd2cf20088ea677f0af42fe51166a2e7840131bded3f25819ccc33ce75dae588`
- `identity_sha256`: `34b62a03ed8b1e67ef537365b2d7d3b963cd1a1105bab16363470aac3ba3268b`

### 5.2. Тесты

```powershell
python -B -m unittest research/training/test_g4_training_bridge.py -v
```

Фактически: **18 тестов, все PASS** (`Ran 18 tests in 25.941s`, Windows, последний контрольный прогон). Проверяются:
- старый режим: детерминированность, train-only vocab (validation-only слова отсутствуют в vocab), подмена train/validation/receipt/лишний файл/legacy-путь/hard cap/DEV 5-gram, старый чекпоинт и чужой identity;
- новый смешанный режим: exact mixed receipt, source families/admission/license/artifact bindings, отсутствие source quotas, детерминированная whole-family выборка, подмена файла/receipt/source artifact, mode confusion (mixed ↔ real ↔ unknown), старый G2 с mixed-конфигом и mixed G2 со старым конфигом;
- **OASST2 revision regression:** исходная 40-hex revision `179dd21fc55192153d94adb0e0ce8f69e222bf75` сохраняется дословно, `artifact_sha256` остаётся отдельным 64-hex SHA-256 списком без подмены;
- **global-dedup family regression:** семья, объединяющая документы двух источников, считается в обоих per-source group counts, при этом `sum(source groups) > global groups`; оба значения сверяются с receipt;
- owner authorization: отказ real и mixed train/resume/export-only без approval; отказ при неверном SHA/scope/флагах/contract/admission/config/sources/corpus; synthetic smoke остаётся автономным; лишний approval в synthetic отвергается;
- неизвестный/подменённый режим в bridge receipt отвергается;
- экспорт T9NL v1 совместим с production JS-контрактом, resume с тем же identity работает.

### 5.3. SHA-256 файлов моста (текущий коммит)

- `g2_to_v2_adapter.py`: `1714dca3a545ce19df945edf826f63001203d635df0e453a3d8f61edce63cc42`
- `train_clean_v2.py`: `f0a37563484c7787e199b37686f62daf50f3daa9f9c559953c709a39aa75ea9a`
- `g4_config.py`: `0a79f1bf9138905eab8447ed485f418f02e358c817a0430b1eb94c45f57d667c`
- `check_t9nl_parity.js`: `579b171b66fcd371ff0f5bd1d4d6f188b47019e1322bfa40115754532c7dd31b`
- `run_cpu_smoke.py`: `122ca906804e52fc187e62c32736dc5187e3ecbf1628f34380166b054e8eb8b6`
- `configs/mixed_pilot_balanced.json`: `e48dc583d86b74b5082fb9e789bcda3489798b33dcb08e01af7b5f980a4e10fd`
- `configs/mixed_scale.json`: `73774c594acd0fcf1e318894348e08c6f8f3991b3472c62b1c6991c117dee990`
- `configs/pilot_5m.json`: `50605d11f8328d60b5607862fdd86b3778ccb920e23cd209f4e6592ad558da55`
- `configs/scale.json`: `4430abcc87557d3787bba78ff00420da97e1a70eddc5960c66c581dd04bdf529`
- `configs/smoke.json`: `4a114c6b6f130eb08767ae0bb3a3412068a7a595a52c1ed3d831a82f1dd2ab8e`
- `colab_train_clean_v2.ipynb`: `2dfff0e4fa12f00944ae24772c406b14f6c62706540948d322a0ba2602ce41e5`

## 6. Ожидаемые RAM/VRAM и масштабирование

- Модель при cap словаря 60 000: **8 629 472** параметра (~34.52 МБ fp32).
- Ожидаемая память обучения в fp32: веса `~34.5 МБ` + EMA `~34.5 МБ` + AdamW states `~69.0 МБ` + градиенты `~34.5 МБ` ≈ **173 МБ** только на параметры/оптимизатор; остальное — активации и CUDA-контекст.
- **VRAM (оценка, не измерено на GPU):** для конфигурации пилота `batch_size=128`, `seq_len=32`, `k_global=2048` ожидается порядка **1–2 ГБ** с CUDA-контекстом; для `batch_size=256` — порядка **2–4 ГБ**. Это ориентир для T4 16 ГБ, не гарантия. Фактический пик пишется в `training_receipt.json` → `training_metrics.cuda_max_memory_allocated_bytes`; короткий CUDA smoke в ноутбуке выводит его до полного запуска.
- **RAM на CPU/хосте для 5M+5M токенов:** массивы train/validation (`int32`) ≈ 40–60 МБ, vocab и prefix-таблицы — несколько десятков МБ; основной вклад даёт PyTorch. Рекомендуется запас не менее 2–4 ГБ RAM. CPU smoke — только проверка исполняемости и parity, не обещание GPU-скорости.
- **Время и ETA:** в `g4-step` и `training_receipt.json` раздельно хранятся:
  - nominal (`batch_size * grad_accum_steps * seq_len`) и фактические `loss_bearing_targets` (цели вне `<pad>/<unk>/<bos>`), соответствующие throughput-метрики;
  - `step_kind` (`ordinary`/`qat`) и время по каждому виду шагов;
  - время validation и checkpoint отдельно (`timing_breakdown_seconds`);
  - ETA считается по измеренным `loss_bearing_targets_per_second` (`eta_basis=measured_loss_bearing_targets_per_second`), а не только по nominal batch×32.
- **Масштабирование batch:**
  - увеличить `training.batch_size` — растёт память активаций микро-батча;
  - увеличить `training.grad_accum_steps` — эффективный батч `batch_size * grad_accum_steps`, память активаций не растёт пропорционально (backward выполняется на каждом микро-батче), шаг дольше;
  - число optimizer-шагов на эпоху = `floor(num_chunks / batch_size / grad_accum_steps)`;
  - после изменения конфига нужен новый adapter output и новый training output (`config_sha256` и `identity_sha256` входят в строгую проверку).

## 7. Ограничения и trade-off

- Это исследовательский мост, а не релизная модель: CPU smoke проверяет исполняемость, T9NL v1-совместимость, JS parsing и parity; качество новой модели не заявлено (`quality_claim=false`).
- G2-корпус и его права не сертифицируются G4: каждый источник должен иметь собственные admission/license evidence; N-граммы, словари, морфология и остальные ресурсы требуют отдельного подтверждения прав.
- Owner authorization разрешает только `model_training`; она не разрешает production replacement или distribution.
- Закрытый `RELEASE_TEST` не читается и не используется для выбора модели/гиперпараметров; DEV/holdout участвуют только как фильтр деконтаминации.
