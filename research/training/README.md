# G4 — тренировочный мост G2 → чистая Neural V2 (T9NL v1)

**Ветка:** `feature/savant-clean-v2-training-bridge`
**База:** `origin/feature/clean-corpus-large-source-adapter` @ `8c1467cc4db3b36622128cb5ec7fe2d55fb3a4b9`
**Предыдущий коммит:** `f1097f5fbb4480aab87ddbefb8bafa559aadaa98`
**Зона изменений:** `research/training/` и `PLAN.md`. Production (`build.js`, `src/`, root bundles, `data/`), словари и веса не изменялись. Реальные корпуса не скачивались, реальные тренировки не запускались.

## 1. Что реализовано

1. **`g2_to_v2_adapter.py`** — воспроизводимый адаптер G2 → native training inputs для Neural V2.
   - Старый режим `real-unpc-large-pilot` / `synthetic-unpc-large-pilot` сохранён и не переименован.
   - Новый отдельный режим смешанного корпуса: `mixed-approved-clean-corpus-v1`, policy `t9-mixed-g2-v1`.
   - `revision` источника принимает точную 40-hex Git revision (включая OASST2 `179dd21fc55192153d94adb0e0ce8f69e222bf75`) или 64-hex SHA-256; `artifact_sha256` остаётся отдельным 64-hex SHA-256 списком.
   - Vocab и частоты строятся строго по train (и по выбранным train-семействам); validation не влияет на vocab/частоты.
   - После кодирования train-only vocab из validation детерминированно исключаются только подтверждённые OOV-induced encoded collisions с train (validation-документ содержит `<unk>`, raw-последовательность не совпадает с train). Train и vocab при этом не меняются; encoded-совпадения без `<unk>`, raw/lexical и family/source-doc leakage остаются fatal.
   - Per-source family counts считаются по глобальным `family_id` на источник; семья, объединённая между источниками, учитывается в каждом, и сумма per-source groups может превышать глобальное число семейств.
2. **`train_clean_v2.py`** — отдельный тренер без legacy-датасетов, сетевых загрузок и старого кэша.
   - Реальные/смешанные `train`, `--resume`, `--export-only` требуют отдельную owner authorization с внешне закреплённым SHA-256.
   - Synthetic `synthetic-unpc-large-pilot` остаётся автономным; лишний approval в synthetic отвергается.
   - Чекпоинты нового прогона: `checkpoints/last_clean_v2.pt`, `checkpoints/best_clean_v2.pt`, с exact corpus/config identity; старые `last_ckpt.pt`/`best_model.pt` и чужие identity отвергаются.
   - Поддержан optional `training.amp`: отсутствие = прежнее CUDA AMP-поведение; `"amp": false` = FP32 без autocast/GradScaler.
   - Исправлен CUDA AMP backward: `scaler.scale(loss / grad_accum).backward()` (ранее `(loss / grad_accum).backward()` падал на `scaler.unscale_` при включённом AMP).
3. **Конфигурации:**
   - `configs/pilot_5m.json`, `configs/scale.json` — прежние профили UNPC/prior-combined;
   - `configs/mixed_pilot_balanced.json` — смешанный пилот 5M RU + 5M EN;
   - **`configs/mixed_pilot_balanced_gtx1650_fp32.json`** — смешанный пилот для GTX 1650: 5M RU + 5M EN, `batch_size=256`, `grad_accum_steps=1`, `amp=false` (FP32), `qat_start_fraction=0.85` (последние 15%), `ema_decay=0.999`, `k_global=2048`, T9NL v1 без изменений;
   - `configs/mixed_scale.json` — более крупный смешанный запуск 20M RU + 20M EN;
   - `configs/smoke.json` — синтетический CPU smoke.
4. **`G2_TO_G4_CONTRACT.md`** — машинный контракт для G2: exact receipt/source/row fields, source families, 40/64-hex revision, artifact SHA, per-source family counts.
5. **`colab_train_clean_v2.ipynb`** — проверка G2, adapter, owner authorization, GPU/диска, ETA через `g4_eta.py`, короткий CUDA smoke, полный train/resume, экспорт и JS parity. По умолчанию использует `configs/mixed_pilot_balanced_gtx1650_fp32.json`.
6. **`check_t9nl_parity.js`** — разбор экспортированных байтов штатным `engine.js`/`parseNeuralLmBuffer` и сверка с Python-эталоном.
7. **`g4_eta.py`** + **`measurements/g4_gtx1650_timings.json`** — schedule-aware ETA, перенесённый из DeepSeek GPU smoke `8e25ce2` (не мой GPU-прогон).
8. **`run_cpu_smoke.py`** и **`run_mixed_fp32_cpu_smoke.py`** — автономные синтетические CPU smoke.
9. **`test_g4_training_bridge.py`** — 23 минимальных теста на выдуманных данных.

## 2. Смешанный G2-контракт (кратко)

Полные поля и handoff — в [`G2_TO_G4_CONTRACT.md`](G2_TO_G4_CONTRACT.md).

- `mode = "mixed-approved-clean-corpus-v1"`, `policy.version = "t9-mixed-g2-v1"`.
- Каталог G2 содержит ровно: `train.jsonl`, `validation.jsonl`, `process_receipt.json`.
- Receipt: `schema_version=1`, `stage="G2"`, `manifest_sha256`, `scope_sha256`, `admission_receipt_sha256`, `train_sha256/bytes`, `validation_sha256/bytes`, `counts` (train/validation, RU/EN/total), `sources`, `config`, `policy`, `dedup_work`.
- Каждый источник: `source_id`, `revision` (40 или 64 lowercase hex), `source_family` из `tatoeba_cc0`, `tatoeba_attributed_originals`, `common_voice_ru`, `oasst2`, `unpc`, `admission_receipt_sha256`, `license_evidence_sha256`, `artifact_sha256` (64-hex SHA-256), train/validation counts incl. groups.
- Каждый документ: `source_id`, `revision`, `doc_id`, `declared_family_id`, `family_id`, `lang`, `source_sha256` (входит в `artifact_sha256` источника), `tokens`, `token_runs`, `split`.
- Минимум 2 источника и 2 разных `source_family`. Название семейства не является разрешением; требуются admission/license evidence и owner authorization.
- Train/validation разделены по `family_id`, `declared_family_id`, `(source_id, doc_id)` и точной последовательности токенов; DEV/holdout 5-граммы и точные короткие примеры проверяются в обоих сплитах. Закрытый `RELEASE_TEST` не читается.
- Фактическое соотношение источников/языков приходит из G2; G4 не придумывает квоты по источникам.

### Per-source groups при глобальном dedup

`groups` в `sources[].train`/`sources[].validation` — число различных глобальных `family_id` в keep-строках этого источника. Если семья объединяет документы нескольких источников, она считается один раз в каждом таком источнике. Поэтому:

- `counts.<split>.groups` = число различных глобальных `family_id`;
- `sum(sources[].<split>.groups)` может быть **больше** `counts.<split>.groups`;
- G4 отдельно сверяет оба числа и пишет `family_reconciliation` в `bridge_receipt.json`.

### OOV-induced validation collisions

После кодирования train-only vocab адаптер сравнивает encoded-последовательности train и validation. Исключается из validation только документ, для которого одновременно:
1. его encoded SHA-256 совпадает с encoded-последовательностью train-документа;
2. документ содержит `<unk>` (OOV→`<unk>`);
3. его raw-последовательность отличается от всех train raw-последовательностей.

В `bridge_receipt.json` пишутся `validation_exclusions`: причина, `before`/`after` (records, lexical_tokens, encoded_tokens, unk_tokens), число исключённых записей и токенов, разбивка по языкам/источникам, `exclusion_set_sha256`, SHA исходного G2 receipt и validation-файла, флаги `train_changed=false`, `vocab_changed=false`. Encoded-совпадение **без** `<unk>`, raw-совпадение или family/source-doc leakage не исключаются, а завершают адаптер ошибкой.

## 3. Owner authorization и привязка precision/batch

Для `real-unpc-large-pilot` и `mixed-approved-clean-corpus-v1` команды train, resume и export-only требуют:

```bash
--owner-authorization <private>/owner_model_training_authorization.json \
--owner-authorization-sha256 <externally-pinned-sha256>
```

Canonical JSON authorization вне Git с точными полями:
`schema_version=1`, `authorization_kind="owner-model-training-authorization"`, `decision="owner-approved-clean-neural-v2-training"`,
`scope=["model_training"]`, `model_training_allowed=true`,
`production_replacement_allowed=false`, `distribution_allowed=false`, `dataset_distribution_allowed=false`, `weights_distribution_allowed=false`,
`approved_at_utc` (`YYYY-MM-DDTHH:MM:SSZ`),
`profile`, `bridge_receipt_sha256`, `g2_receipt_sha256`, `g2_contract_version`,
`g2_manifest_sha256`, `g2_scope_sha256`, `g2_pilot_admission_sha256`, `g2_admission_receipt_sha256`,
`corpus_identity_sha256`, `validation_exclusions_sha256`, `vocab_order_sha256`, `config_sha256`, `architecture_sha256`,
`training_config_sha256`, `sources_sha256`, `source_identities`, `g2_train_sha256`, `g2_validation_sha256`.

- `training_config_sha256` хэширует весь `training`-блок, включая `batch_size`, `grad_accum_steps`, `amp`, `qat_start_fraction`, `ema_decay`, `k_global`, поэтому precision/batch нельзя подменить без изменения authorization и `identity_sha256` чекпоинта.
- Отсутствие `amp` в старых конфигах сохраняет прежнее CUDA AMP-поведение; `amp=false` включает FP32.
- `resolve_amp_enabled(training_cfg, device_type)` возвращает `False` на CPU всегда; на CUDA — по `training.amp` (по умолчанию `True` для старых профилей).
- Authorization разрешает только `model_training` и запрещает production replacement/distribution.

## 4. Готовые команды

Требования: Python 3.10+ с `numpy` и `torch`, Node для parity. Все приватные пути — вне Git checkout; родительские каталоги должны существовать.

### 4.1. Адаптер G2 → G4

```bash
python -B research/training/g2_to_v2_adapter.py \
  --g2-dir <private>/mixed_g2_output \
  --output <private>/g4_mixed_pilot_gtx1650 \
  --config research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json
```

Для профиля 5M/5M без GTX-настроек — `configs/mixed_pilot_balanced.json`; для 20M/20M — `configs/mixed_scale.json`; для старого synthetic smoke — `configs/smoke.json`.

### 4.2. Local train (CUDA, GTX 1650 FP32 профиль)

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_mixed_pilot_gtx1650 \
  --output-dir <private>/train_mixed_pilot_gtx1650 \
  --config research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json \
  --device cuda \
  --owner-authorization <private>/owner_model_training_authorization.json \
  --owner-authorization-sha256 <externally-pinned-sha256>
```

### 4.3. Resume после обрыва

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_mixed_pilot_gtx1650 \
  --output-dir <private>/train_mixed_pilot_gtx1650 \
  --config research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json \
  --device cuda --resume \
  --owner-authorization <private>/owner_model_training_authorization.json \
  --owner-authorization-sha256 <externally-pinned-sha256>
```

Resume возможен только при совпадении корпуса, config, authorization и family/identity чекпоинта; старый `last_ckpt.pt`/`best_model.pt` не принимается.

### 4.4. Export-only и JS parity

```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <private>/g4_mixed_pilot_gtx1650 \
  --output-dir <private>/train_mixed_pilot_gtx1650 \
  --config research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json \
  --device cuda --export-only \
  --owner-authorization <private>/owner_model_training_authorization.json \
  --owner-authorization-sha256 <externally-pinned-sha256>

node research/training/check_t9nl_parity.js \
  <private>/train_mixed_pilot_gtx1650/neural_lm.bin.gz \
  <private>/train_mixed_pilot_gtx1650/parity_probe.json <path-to-repo>
```

### 4.5. ETA по `g4_eta.py` (DeepSeek timings)

```bash
python -B research/training/g4_eta.py \
  --bridge-dir <private>/g4_mixed_pilot_gtx1650 \
  --config research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json \
  --timings research/training/measurements/g4_gtx1650_timings.json \
  --json-out <private>/g4_eta_gtx1650.json
```

### 4.6. Синтетические CPU smoke и тесты

```bash
python -B research/training/run_cpu_smoke.py --work-dir <fresh-dir-outside-git>
python -B research/training/run_mixed_fp32_cpu_smoke.py --work-dir <fresh-dir-outside-git>
python -B -m unittest research/training/test_g4_training_bridge.py -v
```

## 5. Фактические результаты

### 5.1. Unit-тесты

Команда: `python -B -m unittest research/training/test_g4_training_bridge.py -v`

Факт: **23 теста, все PASS**, `Ran 23 tests in 20.972s` (Windows, Python 3.14.3, torch 2.16.0+cpu).

Покрыто, в том числе:
- все 20 прежних регрессий сохранены (старый и смешанный G2, OASST2 40-hex, per-source family counts, authorization, resume identity, tamper/mode confusion, optional `amp`, CUDA AMP regression);
- **OOV-induced validation collision:** синтетический validation-документ, отличающийся от train только OOV→`<unk>`, исключается из validation; `train.npz` и `vocab.json` остаются байт-в-байт теми же, `validation_exclusions` содержит причину, before/after, числа записей/токенов и SHA; `trainer.load_bridge` после этого проходит strict overlap-проверку;
- **non-OOV collision и raw collision остаются fatal:** encoded-совпадение без `<unk>` и raw-совпадение отвергаются;
- **family/raw leakage остаются fatal:** подмена `family_id` и точной последовательности validation на train-данные отвергаются;
- refresh: `validation_exclusions_sha256` входит в owner authorization bindings; подмена exclusion set ломает approval.

### 5.2. Старый синтетический CPU smoke (synthetic-unpc-large-pilot)

Команда:

```powershell
python -B research/training/run_cpu_smoke.py --work-dir %TEMP%\t9-g4-cpu-smoke-run6
```

Выход вне Git: `C:\Users\Aynar\AppData\Local\Temp\t9-g4-cpu-smoke-run6`.

- synthetic G2 mode: `synthetic-unpc-large-pilot`; owner authorization не требуется (`owner_model_training_authorization_required=false`);
- adapter profile `smoke`: vocab `1 029` (5 + 512 RU + 512 EN), train 106 records / 3 392 lexical tokens (RU 1 632, EN 1 760), validation 201 records / 6 432 lexical tokens (RU 3 328, EN 3 104);
- `validation_exclusions.applied=false`, `excluded_records=0` (в этом fixture OOV-коллизий нет);
- 3 optimizer step, loss `5.241122 → 4.852091`;
- nominal `128` токенов/шаг; loss-bearing targets: шаг 1 = `110`, всего `324/384`;
- первый шаг: ordinary, `0.06822900008410215 с`, `1876.04 nominal ток/с`, `1612.22 loss-bearing целей/с`;
- ordinary 1 шаг `0.068229 с`; QAT 2 шага `0.133162 с`; validation `0.02061 с`; checkpoint 4 сохранения `0.143801 с`; training wall `0.371823 с`;
- peak RSS `369 270 784` байт;
- precision `fp32`, `amp_enabled=false` (на CPU всегда FP32);
- JS parser PASS; parity 2 пробы / 8 кандидатов, `max_abs_diff=0.014721` (допуск `0.25`);
- `quality_claim=false`, `production_replacement_allowed=false`, `distribution_allowed=false`.

**SHA-256 smoke-артефактов (вне Git):**
- `bridge_receipt.json`: `5210747fb60e5d4832920505e5ce9989a32f1bc08740c21645efede9ecbd24a2`
- `training_receipt.json`: `119f7a8bc2c9c4d5bc15831f79132fe120c6ad1194bed46b344e70b5dfd7ac96`
- `neural_lm.bin.gz`: `cf8577d85e5bcbd4f9a597ee25cc54976979af08e62472ee7692be307ba0862a`
- `neural_lm.bin.gz.manifest.json`: `4666823b19a5e5c5a1bed9a6cccf3fb0ff9e79df8e71f2803e393aecbcb438f5`
- `parity_probe.json`: `ff763b0b80aa4cdccbfb402553909fce88a092f141c22d7710fc52af9d3d921c`
- `adapter/vocab.json`: `1a9f508ec34f9e91c9c2132b943f66b5cf61d7e70cd2e6a3ba74e3782bd8cca3`
- `adapter/train.npz`: `21ed42bef03d06a684217417a0f4c4e9692deff5137c3b783b029434c3e36040`
- `adapter/validation.npz`: `cd2cf20088ea677f0af42fe51166a2e7840131bded3f25819ccc33ce75dae588`
- `identity_sha256`: `4d0b55620cfb155aa66e6445a828a162e6727045e38071f9d78d26690bdb37fa`

### 5.3. Новый mixed FP32 CPU smoke (точный профиль GTX 1650)

Команда:

```powershell
python -B research/training/run_mixed_fp32_cpu_smoke.py --work-dir %TEMP%\t9-g4-mixed-fp32-cpu-smoke-run3
```

Выход вне Git: `C:\Users\Aynar\AppData\Local\Temp\t9-g4-mixed-fp32-cpu-smoke-run3`.
Это **выдуманный синтетический G2** и **временная test-only authorization**, созданная самим smoke-скриптом только для проверки гейта; это не настоящие данные и не настоящее одобрение.

- Конфиг: `mixed_pilot_balanced_gtx1650_fp32`, SHA-256 конфига `2add3659867b743517f8c3312d02515b44e9ad18b5e6712694e49ad884ea82e6`;
- mixed G2: 2+ источника/семейства; train 318 записей / 10 176 lexical tokens (RU 4 896, EN 5 280), validation 201 запись / 6 432 токена (RU 3 328, EN 3 104); vocab `1 554` (5 + 764 RU + 785 EN);
- `validation_exclusions.applied=false` на этом synthetic fixture (OOV-коллизий не возникло);
- adapter bridge receipt: `72b9cabcb54d7bfe429e2cd8d5e299ef540a161a58eb9616248af6e2da02aa3c`;
  corpus identity: `4a403976315497fc7630d99d421f0f49b411302dde4b2478378329e602173c79`;
- **fresh CPU (1 optimizer step, exact config batch=256):** `precision=fp32`, `amp_enabled=false`, `first_step_seconds=1.8825926999561489`, `first_step_kind=qat` (из-за `--max-steps 1` QAT-порог на этом синтетическом коротком расписании оказался равен 0), `first_step_loss_bearing_targets=8192`, `first_step_loss_bearing_targets_per_second=4351.445748297449`; model SHA-256 `ccc7c5afeb6592b951feb8e1efb1c2a607cdce7cf6aa9d1a3f781c8a393d54dd`;
- **resume (до шага 2):** `resumed_from_checkpoint="last_clean_v2.pt"`, `identity_sha256=6c17d581da8e7c9166e64f8a05216e9b0fc1232d9c807394a71a2d67db6cc319`, model SHA-256 `3530743f4f4d8f6174f40b2779080911d785668b67e0eeca3d3281e2335209a4`;
- **export-only:** `mode=export-only`, identity совпал, model SHA-256 `3530743f4f4d8f6174f40b2779080911d785668b67e0eeca3d3281e2335209a4`;
- **JS parity:** `t9nl-js-parity-ok`, 2 пробы RU/EN, 8 кандидатов, `max_abs_diff=0.007788` при допуске `0.25`;
- **подмена precision:** при конфиге с `training.amp=true` и старой авторизацией запуск отвергнут (`returncode=1`, `G4 training refused: G4 bridge receipt was made with a different config/profile`);
- **`g4_eta.py` на этом synthetic bridge:** `total_steps=4`, `ordinary_steps=2`, `qat_steps=2`, `evaluation_events=4`, `last_checkpoint_saves=4`, `best_checkpoint_saves_worst_case=4`, `eta_seconds=24.388` (оценка по DeepSeek GTX1650 timings; не результат обучения).

**SHA-256 (вне Git):**
- `neural_lm.bin.gz`: `3530743f4f4d8f6174f40b2779080911d785668b67e0eeca3d3281e2335209a4`
- `training_receipt.json`: `6cd7841677cd9ab68c281ee340c0b9c9c2816fe21b0a55c4781c1766ce4d0379`
- `parity_probe.json`: `c40d17b24a76333b626ea09e2738284536c50c24b6e2462227b51cbff8cebd96`

### 5.4. GPU smoke DeepSeek — отдельные чужие измерения

Ниже приведены результаты из коммита DeepSeek `8e25ce2f0478de786bc4afeddeb99b8afb13ee49`, ветка `research/deepseek-g4-native-gpu-smoke` (от `c7f5d05`). **Я этот GPU-прогон не запускал и не заявляю, что смешанный корпус проверен на GPU.** Это данные DeepSeek для GTX 1650 4095.7 MiB, CUDA 13.0, torch 2.14.1+cu130, синтетический full-60k G2, 30 optimizer steps:

| Метрика | B256 FP32 (`pilot_5m_gtx1650_fp32`) | B128 AMP (`pilot_5m`) |
|---|---:|---:|
| Nominal tokens/step | 8 192 | 4 096 |
| Реальные loss-bearing targets (всего / среднее) | 180 783 / 6 026 | 90 332 / 3 011 |
| Ordinary steady step | 0.1995 s | 0.1699 s |
| QAT steady step | 0.1162 s | 0.1827 s |
| Steady loss-bearing targets/s | 33 070.9 | 17 453.2 |
| Peak VRAM allocated / reserved | 925.45 MiB / 1436.0 MiB | 484.14 MiB / 706.0 MiB |
| Peak host RSS | 1 746.2 MiB | 1 740.1 MiB |
| Validation event (16 batches, k=1024) | 3.756 s | 2.111 s |

Также в отчёте DeepSeek: fresh/resume/export-only parity PASS (`max_abs_diff=0.005352` / `0.006345` / `0.008334`), `g4_eta.py` на synthetic full-60k bridge — `97.68 s`, иллюстративно для 10M lexical — `~1511.6 s ≈ 25.2 мин` (не измерение реального G2). Полный текст — в коммите DeepSeek; наши `g4_eta.py` и `measurements/g4_gtx1650_timings.json` — копия его инструмента/таймингов для локального планирования.

## 6. RAM/VRAM, время и масштабирование batch

- Модель при cap 60 000: **8 629 472** параметра (~34.52 МБ fp32); веса + EMA + AdamW + градиенты ≈ **173 МБ**.
- **VRAM (измерено DeepSeek на GTX 1650, B256 FP32, полный vocab 60k):** peak allocated `925.45 MiB` (970 409 472 B), peak reserved `1436.0 MiB` (1 505 755 136 B); для B128 AMP — `484.14 MiB` allocated / `706.0 MiB` reserved. У нашей синтетической ветки иной vocab/размер, поэтому для оценки реального пилота используйте эти DeepSeek-значения как ориентир и обязательно смотрите `training_metrics.cuda_max_memory_allocated_bytes` после короткого CUDA smoke.
- **Время:** первый измеренный CPU-шаг smoke — `0.06822900008410215 с` (batch=4, vocab=1029, k=32); первый шаг mixed FP32 CPU smoke — `1.8825926999561489 с` (batch=256, vocab=1554). Это CPU, не обещание GPU-скорости. На GPU используйте `training_metrics.first_step_seconds` и `g4_eta.py`.
- **ETA:** встроенный `g4-step.eta_seconds` считает по среднему измеренному `loss_bearing_targets_per_second` (простое, не учитывает будущие validation/checkpoint/QAT-события); для планирования используйте `g4_eta.py`, который моделирует точное расписание G4 и раздельно оценивает `setup_s`, `training_steps_s`, `validation_s`, `checkpoint_s`, `export_s`.
- **Масштабирование batch:**
  - `training.batch_size` — растёт память активаций микро-батча;
  - `training.grad_accum_steps` — эффективный батч `batch_size * grad_accum_steps`, память активаций не растёт пропорционально (backward на каждом микро-батче), шаг дольше;
  - nominal токены/шаг = `batch_size * grad_accum_steps * 32`; фактические `loss_bearing_targets` = цели вне `<pad>/<unk>/<bos>` и логируются отдельно;
  - optimizer-шагов на эпоху = `floor(num_chunks / batch_size / grad_accum_steps)`;
  - изменение `amp`/`batch_size` меняет `config_sha256`, `training_config_sha256`, `identity_sha256` и требует новой authorization и нового adapter bridge output.

## 7. Ограничения и trade-off

- G4 — исследовательский мост; CPU smoke проверяет исполняемость, T9NL v1, JS parsing и parity, а не качество модели (`quality_claim=false`).
- Реальный/смешанный режим не запускается без owner authorization; authorization не заменяет права на корпус.
- N-граммы, словари, морфология и остальные ресурсы требуют отдельного подтверждения прав.
- `RELEASE_TEST` не читается и не используется для выбора модели/гиперпараметров; DEV/holdout участвуют только как фильтр деконтаминации.
- Lean loss не включён: используется production `compute_dual_loss` без изменений.
- `evaluate_model` из `scripts/train_neural_lm.py` оставлен production-функцией; на CUDA она по-прежнему использует свой AMP-eval (это отмечено в отчёте DeepSeek). На CPU FP32 оценки совпадают по режиму.

## 8. SHA-256 файлов `research/training`

- `g2_to_v2_adapter.py`: `f9a7c7e6388290b78fe2ad93ef10c646bf46e3defc0a4e05c1b951b7958fc84b`
- `train_clean_v2.py`: `1fc21ef7416e65d00f1ac4a16fcd60e8e06512d1018bc1606fbe9ef8d47211ba`
- `g4_config.py`: `0d200e3acbba571c41101f2150b86838ec4cb118fad234e33bbb26253710e96d`
- `g4_eta.py`: `45addefd37956f8050eee5c096a09ad939d41d2ef0794e9a80ccee9dbc420f7a`
- `check_t9nl_parity.js`: `579b171b66fcd371ff0f5bd1d4d6f188b47019e1322bfa40115754532c7dd31b`
- `run_cpu_smoke.py`: `122ca906804e52fc187e62c32736dc5187e3ecbf1628f34380166b054e8eb8b6`
- `run_mixed_fp32_cpu_smoke.py`: `caf98a4ff654f69b3425902e5c6de92800dd030f11dab82d2f6338d38ade9f1a`
- `test_g4_training_bridge.py`: `7c19dff51944bb5e8f7cb5238963435728ce3f81ec391de0ee38ae0d97223bab`
- `configs/mixed_pilot_balanced.json`: `e48dc583d86b74b5082fb9e789bcda3489798b33dcb08e01af7b5f980a4e10fd`
- `configs/mixed_pilot_balanced_gtx1650_fp32.json`: `2add3659867b743517f8c3312d02515b44e9ad18b5e6712694e49ad884ea82e6`
- `configs/mixed_scale.json`: `73774c594acd0fcf1e318894348e08c6f8f3991b3472c62b1c6991c117dee990`
- `configs/pilot_5m.json`: `50605d11f8328d60b5607862fdd86b3778ccb920e23cd209f4e6592ad558da55`
- `configs/scale.json`: `4430abcc87557d3787bba78ff00420da97e1a70eddc5960c66c581dd04bdf529`
- `configs/smoke.json`: `4a114c6b6f130eb08767ae0bb3a3412068a7a595a52c1ed3d831a82f1dd2ab8e`
- `colab_train_clean_v2.ipynb`: `3dd20ec0a14adb888736d812d6705bb8bc0e4ba420e971afe6b15970f213aaab`
- `measurements/g4_gtx1650_timings.json`: `798093a8e48debbeedc1f86bebc4df058ef2e8dfde0085da4008e5f89bffdd72`
