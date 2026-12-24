# G4 native GPU smoke — новый G4-тренер на GTX 1650 (синтетический полный словарь)

**Ветка:** `research/deepseek-g4-native-gpu-smoke` от `c7f5d058fe914a9bf552a91d7bdcae68a171ee0e` (G4 bridge Savant).  
**Дата:** 24.12.2026 UTC.  
**Границы:** реальный корпус не скачивался и не читался, старые веса/кэш/чекпоинты не использовались, реальное обучение не запускалось, production-код (`scripts/`, `src/`, `data/`) не менялся. Ветка Savant не изменялась: минимальный патч для G4 вынесен отдельно в **`g4_fp32_profile.patch`** (только `research/training/{g4_config.py,train_clean_v2.py,test_g4_training_bridge.py,README.md,configs/pilot_5m_gtx1650_fp32.json}`; проверен `git apply --check --reverse` на текущем дереве).

## 1. Минимальный патч G4 для B256 + FP32 и привязка к authorization

Патч минимален (5 файлов) и не меняет T9NL/словарь/сэмплирование/loss:
1. `g4_config.py`: в `training` разрешено **опциональное boolean `amp`**; отсутствие = прежнее CUDA AMP-поведение (старые `pilot_5m.json`, `scale.json`, `smoke.json` и их SHA не меняются), `"amp": false` = FP32 без autocast/GradScaler.
2. `train_clean_v2.py`: `resolve_amp_enabled(training_cfg, device_type)` (`False` на CPU всегда; на CUDA по `amp`), используется для `GradScaler` и `torch.amp.autocast`; `amp_enabled`/`precision` пишутся в `training_metrics` и `environment` receipt.
3. **Исправлен критический баг c7f5d05 в AMP-пути:** `(loss / grad_accum).backward()` заменён на `scaler.scale(loss / grad_accum).backward()`. Без этого штатный CUDA AMP падал на `scaler.unscale_(optimizer)` с `AssertionError: _scale is None` (CPU smoke этого не видел, потому что scaler был disabled). После исправления штатный B128 AMP проходит полностью.
4. `configs/pilot_5m_gtx1650_fp32.json`: отдельный профиль `pilot_5m_gtx1650_fp32` — тот же adapter config 5M+5M и T9NL v1 (38 000 RU + 21 995 EN + 5 special), но `batch_size=256`, `"amp": false`, EMA 0.999, QAT 85%, `K_GLOBAL=2048`, `eval_every_steps=250`, `save_every_steps=100`, `eval_validation_max_steps=16`.
5. `test_g4_training_bridge.py`: 12-й тест проверяет профиль, отказ не-bool/лишних полей, `resolve_amp_enabled`, adapter/bridge для нового профиля, привязку `training_config_sha256`/`identity_sha256` к `amp` и отказ owner authorization при подмене `amp`; зелёный прогон **12/12 PASS** (`16.39 s`, Windows, CPU torch).

**Проверяемая привязка к authorization:** схема owner authorization не расширялась. Существующие поля `config_sha256` и `training_config_sha256` уже хэшируют `cfg["training"]`, включая `amp` и `batch_size`; `profile`, `architecture_sha256`, `identity_sha256` чекпоинта и проверка `payload["training"] == cfg["training"]` наследуют это. В smoke-проверке синтетическая real-labeled копия bridge (только для проверки гейта, без реального обучения/данных): authorization для `pilot_5m_gtx1650_fp32` загружается; подмена `amp: false -> true` меняет `training_config_sha256` и `identity_sha256` и отклоняется (`binding mismatch: training_config_sha256`). `amp_flip_changes_training_config_sha256=true`, `amp_flip_changes_identity_sha256=true`, `authorization_probe_amp_flip_rejected=true`. Lean loss **не включён** в первый запуск: используется production `t9.compute_dual_loss` (опциональный lean-патч остаётся отдельной темой после отдельной эквивалентности).

## 2. Изолированный синтетический G2→G4 прогон (без корпуса)

`make_synthetic_g2_fullvocab.py` создаёт вне Git выдуманный G2 (`train.jsonl`, `validation.jsonl`, `process_receipt.json`) с **полным production-словарём 60 000**: 5 special + 38 000 RU + 21 995 EN; не-RU/EN токенов нет; словари строятся adapter только по train, validation содержит 100 OOV (→ `<unk>`). Полные метрики — `measurements/synthetic_g2_fullvocab_summary.json`:

- train: 10 016 записей / 420 000 lexical токенов (210 000 RU + 210 000 EN), 42 769 token_runs/BOS, 462 769 encoded токенов, 2 505 family groups; `train.jsonl` 16 659 713 B;
- validation: 3 806 записей / 160 000 lexical токенов (80 000 + 80 000), 16 363 runs, 176 363 encoded, 952 groups, `unk_tokens=100`; `validation.jsonl` 6 424 014 B;
- generation 2.385 s; `g2_to_v2_adapter.py`: **14.69 s** для нового профиля, **15.92 s** для `pilot_5m`; `bridge_receipt.json`/vocab/npz — полный 60k vocab; DEV/holdout 5-gram/коротких совпадений 0 (adapter не отказал);
- `DocumentChunkSampler`: 17 724 train chunks, 6 760 validation chunks; production `build_hard_prefix_tables` строит полные `p1/p2/p3/p4` (60 000 × 32/32/16/16), полностью заполненные синтетическими частотами.

Окружение: Windows 11, Python 3.14.3, NVIDIA GTX 1650 4 095.7 MiB (cc 7.5, общий рабочий стол занимал ~1.5–1.6 GiB VRAM; `nvidia-smi` driver 621.24), CUDA 13.0, torch `2.14.1+cu130` (изолированный target в `%TEMP%\opencode\t9_torch_cu130`), 8 CPU потоков. Время на общем GPU/хосте имеет заметный разброс (наблюдалось ±20–30% между прогонами); ниже — консервативный автоматический прогон.

## 3. Скорость, loss-bearing targets, VRAM, RAM (G4 `train_clean_v2.py`)

Оба профиля: 30 optimizer steps (`--max-steps 30`, fresh output), 24 ordinary + 6 QAT (QAT включается на шаге 25), EMA 0.999, production loss `K_GLOBAL=2048` + 32 hard negatives, `seq_len=32`, полный vocab 60 000, архитектура 4×128/FFN512/topic128, без `--resume` старых чекпоинтов. Полные receipt — `measurements/receipts/b256_fp32_fresh_training_receipt.json` и `b128_amp_fresh_training_receipt.json`; сводка — `measurements/g4_native_gpu_smoke_summary.json`.

| Метрика (fresh, 30 шагов) | **B256 FP32 (`pilot_5m_gtx1650_fp32`, `amp=false`)** | **B128 AMP (`pilot_5m`, legacy default)** | Отношение / вывод |
|---|---:|---:|---|
| Режим / batch | fp32, B256 | amp_fp16, B128 | оба ответвились корректно |
| Nominal tokens/step | 8 192 | 4 096 | 2× |
| **Реальные loss-bearing targets** всего / шаг | **180 783 / 6 026 avg** (первый 5 963) | **90 332 / 3 011 avg** (первый 3 010) | доля от nominal `0.7356` / `0.7351`; исключены pad/unk/bos |
| Ordinary steady step (без первого startup) | 0.1995 s (24 шага: 6.423 s всего, первый 1.835 s) | 0.1699 s (24 шага: 5.100 s, первый 1.193 s) | шаг B256 в 1.17× дольше, но 2× токенов |
| QAT steady step | 0.1162 s (6 шагов: 0.697 s) | 0.1827 s (6 шагов: 1.096 s) | QAT-фаза B256 быстрее |
| **Steady loss-bearing targets/s** | **33 070.9** | **17 453.2** | **1.895×** в пользу B256 FP32 |
| Steady nominal tokens/s | 44 941.0 | 23 741.6 | 1.893× |
| Step-only raw (включая startup) loss-bearing/s | 25 387.6 | 14 578.2 | консервативно, startup размазан на 30 шагов |
| Training wall (steps+validation+checkpoint) | 13.679 s | 10.934 s | оба 30 шагов |
| Setup (model/tables/sampler/val batches; без импорта) | 8.898 s (холодный worker; варьирует ~4.5–9 s) | 4.478 s | one-time, зависит от кэша/нагрузки хоста |
| Export (`_finish_export`) | 1.183 s | 1.829 s | свежий экспорт; см. §5 |
| **Peak VRAM allocated** | **925.45 MiB** (970 409 472 B) | 484.14 MiB | +441 MiB |
| **Peak VRAM reserved** | **1436.0 MiB** (1 505 755 136 B) | 706.0 MiB | +730 MiB; free после шага 1833 MiB |
| **Peak host RSS** | **1746.2 MiB** (1.83 GB) | 1740.1 MiB | практически одинаково |
| Validation raw+EMA event (16 batches, k=1024, production AMP eval) | **3.756 s** | 2.111 s | B256 eval дольше |
| Checkpoint: 2 сохранения (`best`+`last`, каждое 138.16 MB) | 2.778 s (0.950 + 1.826 s) | 2.614 s (0.827 + 1.786 s) | оба файла содержат полный payload ~131.8 MiB |

**Практический вывод:** выбранный профиль B256 FP32 обрабатывает ~**33.1k реальных loss-bearing targets/s** (консервативно, с учётом нагрузки общего GPU) против ~17.5k у штатного B128 AMP — почти **2×** при peak reserved ~1.4 GiB, peak allocated ~0.93 GiB и свободном VRAM после шага ~1.8 GiB (резерв ≥500 MB соблюдён; остальное занимает рабочий стол). `K_GLOBAL=2048`, vocab 60k, hard negatives, архитектура, EMA и QAT не урезались. Абсолютные секунды на GTX 1650 в общем рабочем столе плавают между запусками; отношение ~1.9× воспроизводится (ручной контрольный прогон дал те же ~2× при меньших абсолютных временах: 0.1517 vs 0.1576 s/ordinary step).

## 4. Checkpoint / resume / export / JS parity именно выбранного профиля

- **Resume:** `pilot_5m_gtx1650_fp32`, fresh 30 → `--resume --max-steps 45`; `resumed_from_checkpoint="last_clean_v2.pt"`, `global_step=45`, `identity_sha256` совпал с fresh; 15 QAT-шагов (QAT-флаг корректно восстановлен из чекпоинта; в реальном пилоте `max_steps=0` и расписание QAT фиксировано конфигом); validation 3.915 s; 2 сохранения (0.884 + 2.099 s); receipt — `measurements/receipts/b256_fp32_resume_training_receipt.json`.
- **Export-only:** `--export-only` на том же output: `status=training-export-complete`, `mode=export-only`, identity совпал, `model_sha256` совпал с resume-моделью (`f292e783…`); wall `14.32 s` холодного процесса (включая загрузку 132 MB чекпоинта и первый CUDA-вызов parity; сама `_finish_export` 9.61 s против 1.18–1.50 s в уже прогретом процессе — на общем хосте/холодном CUDA; на реальном пилоте это разовый export, не training overhead).
- **JS parity (production `engine.js`/`parseNeuralLmBuffer`)** — все **PASS**: fresh FP32 `max_abs_diff=0.005352`, resume/export-only `0.006345`, AMP B128 `0.008334` (допуск 0.25), vocab `60000` (RU 38000, EN 21995), 2 пробы RU/EN, 8 кандидатов. JSON — `measurements/parity_*.json`.
- Все проверки в `g4_native_gpu_smoke_summary.json`: `all_checks_pass=true` (12/12 checks, включая schedule simulation match).

## 5. ETA: фактическое расписание G4, а не старого тренера

Встроенный `g4-step.eta_seconds` в `train_clean_v2.py` — это `remaining_steps * mean_step` (включает первый шаг и **не** учитывает будущие validation/checkpoint события и фазу QAT). Для планирования добавлен отдельный `g4_eta.py`, который:
1. читает реальный bridge/config и считает `num_chunks` через production `DocumentChunkSampler`;
2. применяет точное G4 расписание: `steps_per_epoch=(num_chunks//batch_size)//grad_accum_steps`, `total_steps=epochs*steps_per_epoch` (или лимит), `qat_start=int(total_steps*qat_start_fraction)`, оценка на `eval_every_steps` и `total_steps` плюс конец эпохи, `last` каждые `save_every_steps` (<total) плюс конец эпохи, `best` worst-case на каждое evaluation-событие;
3. подставляет измеренные G4 timings (`g4_gtx1650_timings.json`) и выдаёт ETA + разбивку setup/steps/validation/checkpoint/export.

**Проверка расписания на фактическом прогоне:** симуляция для свежего 30-шагового прогона предсказала ровно `total=30, ordinary=24, qat=6, evaluation_events=1, last_saves=1, best_saves=1` — совпало с receipt (`schedule_simulation_matches_actual_short_run=true`).

Результаты `g4_eta.py`:
- на синтетическом full-60k bridge `pilot_5m_gtx1650_fp32` (17 724 chunks, 4 эпохи, 276 шагов, 5 eval, 6 last-save, 5 best worst-case): **97.68 s** (`0.0271 ч`) при консервативных timings, из них steps 53.1 s, validation 18.8 s, checkpoint 15.7 s, setup 8.9 s, export 1.2 s (`measurements/g4_eta_synthetic_full.json`);
- **иллюстративно** для целевых 10M lexical (5M RU + 5M EN) при допущении такого же `chunks/lexical=17724/420000` (422 000 chunks, 1648 steps/epoch, 6592 шага за 4 эпохи, 30 eval, 69 last, 30 best worst): **~1511.6 s ≈ 25.2 мин** (`0.4199 ч`), из них steps 1234 s, validation 112.7 s, checkpoint 154.5 s worst-case, setup 8.9 s, export 1.2 s (`measurements/eta_illustrative_5m_pilot.json`). Это **не измерение реального G2**: точный ETA для полученного корпуса даёт `g4_eta.py --bridge-dir <real_bridge> --config ... --timings ...`; подготовка/адаптер, реальная доля BOS/padding и Google Drive скорость чекпоинтов сюда не входят. Checkpoint worst-case завышен (best сохраняется только при улучшении val), на локальном SSD один `last_clean_v2.pt` ~1.8 s и ~132 MiB.

## 6. Минимальные команды реального пилота (НЕ запускать до точного G2 и owner authorization)

1) Адаптер с **новым профилем** (output — новый каталог вне Git):
```bash
python -B research/training/g2_to_v2_adapter.py \
  --g2-dir <approved_g2_dir> \
  --output <new_private_g4_gtx1650> \
  --config research/training/configs/pilot_5m_gtx1650_fp32.json
```
2) Обучение на GTX 1650 (нужен CUDA-torch; реальный `real-unpc-large-pilot` bridge требует отдельную canonical owner authorization с внешне закреплённым SHA; authorization должна быть выпущена на **этот** профиль/конфиг — `training_config_sha256` включает `batch_size=256` и `amp=false`):
```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <new_private_g4_gtx1650> \
  --output-dir <new_private_train_gtx1650> \
  --config research/training/configs/pilot_5m_gtx1650_fp32.json \
  --device cuda \
  --owner-authorization <owner_model_training_authorization.json> \
  --owner-authorization-sha256 <externally_pinned_sha256>
```
3) Resume (тот же bridge/config/authorization):
```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <new_private_g4_gtx1650> \
  --output-dir <new_private_train_gtx1650> \
  --config research/training/configs/pilot_5m_gtx1650_fp32.json \
  --device cuda --resume \
  --owner-authorization <owner_model_training_authorization.json> \
  --owner-authorization-sha256 <externally_pinned_sha256>
```
4) Export-only (тот же конфиг/authorization) и JS parity:
```bash
python -B research/training/train_clean_v2.py \
  --bridge-dir <new_private_g4_gtx1650> \
  --output-dir <new_private_train_gtx1650> \
  --config research/training/configs/pilot_5m_gtx1650_fp32.json \
  --device cuda --export-only \
  --owner-authorization <owner_model_training_authorization.json> \
  --owner-authorization-sha256 <externally_pinned_sha256>

node research/training/check_t9nl_parity.js \
  <new_private_train_gtx1650>/neural_lm.bin.gz \
  <new_private_train_gtx1650>/parity_probe.json <repo>
```
5) ETA по реальному bridge (после adapter, до/после обучения; authorization не нужна):
```bash
python -B research/deepseek-g4-native-gpu-smoke/g4_eta.py \
  --bridge-dir <new_private_g4_gtx1650> \
  --config research/training/configs/pilot_5m_gtx1650_fp32.json \
  --timings research/deepseek-g4-native-gpu-smoke/measurements/g4_gtx1650_timings.json \
  --json-out <private>/g4_eta_gtx1650.json
```
6) Повтор синтетического smoke (только temp/измерения, сам удаляет temp):
```bash
python -B research/deepseek-g4-native-gpu-smoke/run_g4_native_gpu_smoke.py --steps 30 --resume-extra-steps 15
```

## 7. Файлы и ограничения

- `g4_fp32_profile.patch` — отдельный минимальный патч для Savant (не применён к его ветке; на нашей ветке изменения уже в `research/training/`).
- `make_synthetic_g2_fullvocab.py`, `run_g4_native_gpu_smoke.py`, `g4_eta.py`.
- `measurements/`: `g4_native_gpu_smoke_summary.json`, `synthetic_g2_fullvocab_summary.json`, `g4_gtx1650_timings.json`, `g4_eta_synthetic_full.json`, `eta_illustrative_5m_pilot.json`, `parity_*.json`, `receipts/*.json`.
- Ограничения: синтетический выдуманный RU/EN и полный 60k словарь не являются качеством/реальным корпусом; `p2<12` fallback в синтетике 0% из-за плотных синтетических префиксов; общий рабочий стол/CPU создают разброс времени; validation `evaluate_model` — production-функция с жёстко зашитым AMP-eval на CUDA (поэтому validation event для FP32-профиля измерен в AMP-eval); реальный G2 и owner authorization ещё не получены — **реальное обучение не начиналось**; lean loss не обязателен и не включён.
