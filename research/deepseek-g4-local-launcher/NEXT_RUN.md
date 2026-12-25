# G4 следующий запуск из larger mixed G2 — runbook

## Зафиксированные компоненты

- Launcher: `research/deepseek-g4-local-launcher` (ветка `research/deepseek-g4-local-launcher`, база v2 `f288379`, обновление v2.1 с поддержкой pinned launcher profile).
- Код G4: Savant `feature/savant-clean-v2-training-bridge` @ `2e38a63299d093d0ecad02c83b00bd85a21782b9` (включает `CleanDocumentChunkSampler`; `sampler_version = clean-short-doc-sampler-v1` входит в `identity_sha256` и payload checkpoint).
- **Новый профиль:** `research/deepseek-g4-local-launcher/profiles/mixed_scalable_gtx1650_fp32.json`
  - SHA-256: `d341aef57841b87752cdf3cf175b28f0f1bb7b6237e3a1a3f61684eacc59050b`
  - `train_token_target_per_language = null`, `train_token_hard_cap_per_language = null` — используются **все** допущенные train-токены exact G2; масштаб задаётся G2, source-квоты не выдумываются.
  - GTX 1650: `batch_size=256`, `grad_accum_steps=1`, `amp=false` (FP32), `epochs=4`, полный `k_global=2048`, EMA `0.999`, QAT `qat_start_fraction=0.85`, `eval_every_steps=500`, `save_every_steps=250`, `eval_validation_max_steps=16`.
  - Прежний `mixed_pilot_balanced_gtx1650_fp32` и уже доказанный reserve export не изменяются.
- Скрипты:
  - `g4_local_launcher.py` — launcher v2.1 (внешний pinned profile разрешён только из `research/.../profiles/<profile>.json`; SHA-пин обязателен; `k_global=2048` проверяется; расписание/ETA считаются `CleanDocumentChunkSampler`, `sampler_version` пишется/проверяется в pins, checkpoint payload и final manifest; fresh parity принимает только probe v2 и отвергает старую v1-пробу).
  - `g4_next_pipeline.py` — `bridge` (exact G2 → bridge + plan/ETA + authorization bindings), `run` (owner auth → train/export/two parity gates), `package` (единый приватный handoff ZIP).
  - `g4_scale_plan.py` — синтетический расчёт расписания/ETA/памяти/диска на 2/5/10/20M lexical.

Перед запуском Savant checkout должен быть **чистым** на точном commit `2e38a632...`. Если его worktree содержит чужие/рабочие изменения, не чистить их: использовать отдельный чистый pinned clone/worktree на том же commit. Старый reserve (`bb190b1`/старый sampler identity) не изменяется и не переиспользуется для нового mixed: его checkpoint identity не содержит нового `sampler_version`, поэтому resume/export-only по нему отвергается.

## Переменные PowerShell

```powershell
$LauncherDir = "C:\Users\Aynar\OneDrive\Рабочий стол\t9\research\deepseek-g4-local-launcher"
$Py          = "C:\Users\Aynar\AppData\Local\Python\bin\python.exe"
$TorchSite   = "C:\Users\Aynar\AppData\Local\Temp\opencode\t9_torch_cu130"
$Savant      = "C:\Users\Aynar\t9-savant-clean-v2-training-bridge"
$Commit      = "2e38a63299d093d0ecad02c83b00bd85a21782b9"
$Profile     = "$LauncherDir\profiles\mixed_scalable_gtx1650_fp32.json"
$ConfigSha   = "d341aef57841b87752cdf3cf175b28f0f1bb7b6237e3a1a3f61684eacc59050b"

# Точный G2, полученный под отдельным допуском (вне Git). В каталоге ровно:
# train.jsonl, validation.jsonl, process_receipt.json
$G2 = "C:\Users\Aynar\T9-private-corpus\<EXACT_G2_DIR>"
# Новый пустой приватный корень запуска (вне Git)
$Work = "C:\Users\Aynar\T9-private-corpus\G4_scalable_<SIZE>_<receipt_prefix>"

# 0. Проверка пинов/чистоты
(Get-FileHash -Algorithm SHA256 $Profile).Hash.ToLower()   # == $ConfigSha
git -C $Savant rev-parse HEAD                               # == $Commit
git -C $Savant status --porcelain                           # должно быть пусто
```

## 1. Exact G2 → bridge + owner bindings + план

Одна команда (локальный adapter, без сети и без обучения):

```powershell
& $Py -B "$LauncherDir\g4_next_pipeline.py" bridge `
  --repo $Savant `
  --expected-commit $Commit `
  --profile $Profile `
  --g2-dir $G2 `
  --work-root $Work `
  --torch-site $TorchSite `
  --python $Py
```

Она создаёт только `$Work\bridge`, `$Work\bridge_state`, `$Work\next_run_plan.json` и печатает:

- `bridge_receipt_sha256`, `identity_sha256`, `config_sha256`, `schedule/ETA`, `recommended_min_free_disk_mb`;
- путь `$Work\bridge_state\authorization_bindings.json`;
- в `next_run_plan.json`: `owner_authorization_template_NOT_AN_AUTHORIZATION` с placeholder `approved_at_utc` (это **не** authorization).

Owner authorization выпускается владельцем отдельно, canonical JSON (UTF-8, `sort_keys`, separators `,`/`:`, завершающий `\n`) строго из:
фиксированных полей (`schema_version=1`, `authorization_kind=owner-model-training-authorization`,
`decision=owner-approved-clean-neural-v2-training`, `scope=["model_training"]`,
`model_training_allowed=true`, `production_replacement_allowed=false`, `distribution_allowed=false`,
`dataset_distribution_allowed=false`, `weights_distribution_allowed=false`, фактический `approved_at_utc`)
+ всех bindings из `authorization_bindings.json` (включая `validation_exclusions_sha256`, `bridge_receipt_sha256`, `config_sha256`, G2/SHA). Launcher/скрипты authorization не создают.

```powershell
$OwnerAuth    = "$Work\owner_model_training_authorization.json"
$OwnerAuthSha = (Get-FileHash -Algorithm SHA256 $OwnerAuth).Hash.ToLower()
```

## 2. Preflight (read-only, без обхода порогов)

```powershell
& $Py -B "$LauncherDir\g4_local_launcher.py" `
  --repo $Savant --expected-commit $Commit `
  --config $Profile --config-sha256 $ConfigSha --expected-profile mixed_scalable_gtx1650_fp32 `
  --torch-site $TorchSite --python $Py `
  --bridge-dir "$Work\bridge" --bridge-sha256 "<BRIDGE_RECEIPT_SHA_FROM_STEP_1>" `
  --owner-authorization $OwnerAuth --owner-authorization-sha256 $OwnerAuthSha `
  --output-dir "$Work\output" --state-dir "$Work\run_state" preflight
```

Пороги по умолчанию не снижаются: GPU `GTX 1650`, свободная VRAM ≥2000 MiB, RAM ≥1024 MiB (предупреждение ниже 4096 MiB), диск ≥2048 MiB (для 10M/20M поднять до 3072/4096 MiB; `g4_next_pipeline.py run` сам передаёт рекомендованный диск из плана).

## 3. Train → export → two JS parity gates

```powershell
& $Py -B "$LauncherDir\g4_next_pipeline.py" run `
  --work-root $Work `
  --owner-authorization $OwnerAuth `
  --owner-authorization-sha256 $OwnerAuthSha `
  --torch-site $TorchSite `
  --python $Py
```

`run` вызывает launcher v2.1 с точными пинами. Launcher выполняет preflight, обучение (4 эпохи, B256 FP32, K=2048, EMA/QAT) с `CleanDocumentChunkSampler` (`sampler_version=clean-short-doc-sampler-v1`), periodic `last_clean_v2.pt`/`best_clean_v2.pt`, штатный export, fresh `parity_probe.json` **schema v2** и **оба** gate:
`quantized_python_vs_js` ≤ `1e-4` и `fp32_to_quantized_fidelity` ≤ `0.25` (FP32 reference preserved). Старая v1-проба без `quantized_logit`/`topic_ids` отвергается до запуска JS; `sampler_version` проверяется в trainer start, checkpoint payload и pins. При прерывании повторяется **точно та же команда** — resume только по matching checkpoint identity (включая sampler_version). Никаких threshold bypass.

Если после успешного train/export неожиданно упал только parity probe (до отдельного решения), используйте штатный `export-only` в новый приватный каталог по сохранённому `best_clean_v2.pt`; не переобучать и не трогать оригинальный output.

## 4. Единый приватный handoff ZIP

```powershell
& $Py -B "$LauncherDir\g4_next_pipeline.py" package `
  --output-dir "$Work\output" `
  --state-dir "$Work\run_state" `
  --profile $Profile `
  --bridge-dir "$Work\bridge" `
  --owner-authorization $OwnerAuth `
  --zip-out "$Work\G4_scalable_private_handoff.zip"
```

`package` проверяет `final_manifest.json` = `local_launch_manifest.json`, SHA config/bridge/owner/model/probe/parity, оба nested PASS и создаёт один приватный ZIP:
`neural_lm.bin.gz`, `neural_lm.bin.gz.manifest.json`, `training_receipt.json`,
`bridge_receipt.json`, `<profile>.json`, `vocab.json`, `owner_model_training_authorization.json`,
`parity_probe.json`, `parity_result.json`, `final_manifest.json`, `handoff_manifest.json`.
Checkpoint-файлы остаются на ПК (их SHA — в `handoff_manifest.json`). Печатает ZIP bytes/SHA-256.

## Dry/synthetic проверка нового профиля

- Синтетический invented mixed G2 (13 568 train lexical: RU 6 528 / EN 7 040; 201 val records) на Savant `2e38a632...`: bridge создан, `train_clean_v2.load_bridge` PASS; bridge receipt SHA `45e49dd6f141ea2c309997c96961d2bacdb0fdeeed89fe8c015a5182d446c26e` (adapter/bytes не менялись); **identity изменился на `9dc717adf6c960d2f907e6b961aab77269acc3ed11fcf85398124834caba0859`** из-за `sampler_version=clean-short-doc-sampler-v1` в identity; профиль принят; обучение не запускалось.
- Штатный preflight (temp test-only authorization, только synthetic, commit `2e38a632...`): GPU `GTX 1650`, CUDA 13.0, torch `2.14.1+cu130`, free VRAM `2497 MiB`, free RAM `2477.7 MiB` (warning <4096), free disk `94567 MiB` — PASS без снижения порогов.
- Fresh parity policy: launcher требует probe `schema_version=2` с `fp32_to_quantized` и `fp32_logit`+`quantized_logit`+`topic_ids`; старая v1-проба отвергается. `test_parity_v2_validation.py`: 13/13 PASS (включая v1-refusal).
- Полные evidence: `measurements/scalable_profile_synthetic_dry_run.json`, `measurements/scalable_scale_eta.json`.

## Синтетическая шкала 2/5/10/20M lexical (total RU+EN, per-language = half)

Синтетические документы откалиброваны по `CleanDocumentChunkSampler` Savant `2e38a632...` на завершённом 2M reserve: **260 879 train chunks / 2 000 000 lexical = 0.1304395**; старый `DocumentChunkSampler` давал 130 743 chunks (пропускал 50.4% коротких документов), поэтому старые ETA больше не применять. Реальный `CleanDocumentChunkSampler` прогнан на каждом масштабе; для 2M синтетика дала ровно `260 879` chunks / `4 076` steps. Точное расписание конкретного G2 считает `g4_next_pipeline.py bridge` по его реальному bridge.

| Total train lexical | per-lang | train chunks | steps/epoch | total steps | eval events | last saves | QAT start | ETA launcher default (conservative) | ETA calibrated by reserve run | Disk working est | Реком. free disk |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 2M | 1M | 260 879 | 1 019 | 4 076 | 12 | 20 | 3 464 | 866.9 s (14.45 min) | 510.5 s (8.51 min) | 0.53 GB | 2048 MiB |
| 5M | 2.5M | 652 198 | 2 547 | 10 188 | 24 | 44 | 8 659 | 2 110.2 s (35.17 min) | 1 215.6 s (20.26 min) | 0.88 GB | 2048 MiB |
| 10M | 5M | 1 304 395 | 5 095 | 20 380 | 44 | 85 | 17 323 | 4 185.4 s (69.76 min) | 2 393.4 s (39.89 min) | 1.47 GB | 3072 MiB |
| 20M | 10M | 2 608 790 | 10 190 | 40 760 | 85 | 167 | 34 646 | 8 339.5 s (138.99 min) | 4 753.8 s (79.23 min) | 2.65 GB | 4096 MiB |

- Ordinary/QAT split: 2M `3 463/613`, 5M `8 658/1 530`, 10M `17 322/3 058`, 20M `34 645/6 115`; QAT start steps `3 464 / 8 659 / 17 323 / 34 646`.
- ETA = launcher `eta_from_schedule` по умолчанию (`default_timings.json`, консервативно) и второй столбец — калибровка по фактическому timing breakdown завершённого reserve run (GPU/хост-зависимо). Adapter/bridge и внешние загрузки отдельно; live ETA обновляется во время run.
- Память от масштаба не растёт: измерено на reserve run peak CUDA allocated `795 863 040 B` (~759 MiB; reserved reference ~1.44 GiB), peak RSS `1 849 585 664 B` (~1.72 GiB). Требования preflight: VRAM ≥2000 MiB, RAM ≥1024 MiB (рекомендуется ≥4096 MiB свободной RAM; Dot3/desktop могут временно занимать память — проверять свежий preflight).
- Диск: оценки `G2 JSONL + bridge + 2 checkpoint (best/last) + export/handoff` по наблюдённым reserve-пропорциям; для 10M рекомендуется явно `--min-free-disk-mb 3072`, для 20M — `4096` (pipeline берёт `recommended_min_free_disk_mb` из `next_run_plan.json`). Sizes may vary with exact G2 source mix.
