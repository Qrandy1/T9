# G4 local Windows launcher (`research/deepseek-g4-local-launcher`)

> **v2 parity update:** `run_parity` now requires the nested v2 result fields
> `quantized_python_vs_js` (strict tolerance `1e-4`) and
> `fp32_to_quantized_fidelity` (strict tolerance `0.25`, FP32 reference preserved).
> Legacy flat `max_abs_diff` results are refused. The `export-only` command
> re-exports from a pinned saved `best_clean_v2.pt` via standard
> `train_clean_v2.py --export-only` into a new private output (no retrain,
> original output untouched) and writes a corrected manifest binding both the
> original training receipt/metrics and the new export receipt/probe/parity.
> See `--help` and `test_parity_v2_validation.py`.
>
> **Scalable next-run profile (v2.1):** `profiles/mixed_scalable_gtx1650_fp32.json`
> (SHA-256 `d341aef57841b87752cdf3cf175b28f0f1bb7b6237e3a1a3f61684eacc59050b`)
> uses all admitted train tokens from exact mixed G2 (no token caps) with B256,
> FP32, full K=2048, EMA 0.999, QAT 15%, eval 500/save 250. It is pinned as an
> external launcher profile against clean Savant
> `2e38a63299d093d0ecad02c83b00bd85a21782b9` (`CleanDocumentChunkSampler`,
> `sampler_version=clean-short-doc-sampler-v1` in identity/pins/checkpoint;
> fresh parity requires probe schema v2 and refuses old v1 probes).
> `g4_scale_plan.py` provides synthetic 2/5/10/20M lexical schedule/ETA/memory/disk
> planning with the Clean sampler; `g4_next_pipeline.py bridge|run|package`
> prepares bridge/owner bindings, runs the pinned train/export/two parity gates,
> and builds the single private handoff ZIP. Full commands: `NEXT_RUN.md`;
> evidence: `measurements/scalable_profile_synthetic_dry_run.json`,
> `measurements/scalable_scale_eta.json`.

Ветка `research/deepseek-g4-local-launcher` от `8e25ce2f0478de786bc4afeddeb99b8afb13ee49`. Файлы Savant (`research/training/` и его ветка) не изменялись. Launcher запускает **уже согласованный** профиль `mixed_pilot_balanced_gtx1650_fp32.json` из точного checkout свежего mixed G4 (проверено на commit `f1097f5fbb4480aab87ddbefb8bafa559aadaa98`, config SHA `2add3659867b743517f8c3312d02515b44e9ad18b5e6712694e49ad884ea82e6`).

## Файлы
- `Launch-G4Local.ps1` — PowerShell-обёртка (ASCII, сама находит рабочий Python, минуя нерабочий WindowsApps alias; `-Python` или `T9_G4_PYTHON`).
- `run-g4-local.cmd` — cmd-обёртка для PowerShell-скрипта.
- `g4_local_launcher.py` — сам launcher (`bridge`, `preflight`, `run`).
- `default_timings.json` — измеренные ранее тайминги GTX 1650 B256 FP32 для стартовой ETA (обновляются live по `g4-step`/`g4-val`).
- `test_dry_run_launcher.py` — сухой синтетический прогон (старый контракт G4, tiny fixture): bridge → negative gates → train → kill после checkpoint → resume → export/parity → manifest → idempotent rerun.
- `test_mixed_g4_smoke.py` — короткий synthetic GPU smoke на свежем mixed G4 (commit `f1097f5`) с точным согласованным профилем.
- `measurements/` — JSON/логи/манифесты этих проверок.

## Что проверяет launcher
- **Exact checkout:** `--repo` должен быть Git-корнем; `HEAD == --expected-commit`; только `__pycache__/.pyc` могут быть untracked; tracked diff пуст.
- **Exact config:** только путь `research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json`, файл tracked в checkout, SHA-256 совпадает с `--config-sha256`; профиль `mixed_pilot_balanced_gtx1650_fp32`, `training.amp=false`, `batch_size=256`, `grad_accum_steps=1`, EMA/QAT/K заданы.
- **Exact bridge:** ровно 4 файла, проверка собственным `train_clean_v2.load_bridge`, `g2_mode` только real/mixed (synthetic запрещён), SHA-256 `bridge_receipt.json` совпадает с `--bridge-sha256` (обязателен для `run/preflight`); при заданном `--g2-dir` сверяются SHA/bytes G2 с bridge receipt.
- **Exact owner authorization:** обязательны `--owner-authorization` и `--owner-authorization-sha256`; SHA файла совпадает с внешним пином; каноничность/scope/bindings проверяет сам checkout-тренер (`load_owner_authorization`). Launcher **никогда не создаёт и не меняет** authorization.
- **System preflight:** CUDA-torch (`torch.cuda.is_available()`, CUDA version, allocation test), GPU содержит `GTX 1650` (настраивается), эффективный свободный VRAM ≥2000 MiB (минимум из torch/nvidia-smi; настраивается), свободная RAM ≥1024 MiB (предупреждение ниже 4096 MiB; настраивается), свободный диск ≥2048 MiB, все рабочие каталоги вне Git checkout и без запрещённых маркеров/симлинков.
- **Sequence:** `bridge` (локальный adapter, без сети) → `ETA` по реальному числу chunks (schedule G4: `steps_per_epoch=(chunks//B)//accum`, eval/save/end-epoch/QAT 85%) → `run` (train с periodic checkpoints) → export (встроенный в `train_clean_v2.py`) → `node check_t9nl_parity.js` → `final_manifest` с SHA-256.
- **Resume:** новый output или только identity-matched resume: state-манифест с точными пинами; чекпоинт валидируется `validate_checkpoint_payload` до запуска; чужой output/несовпавшие пины → отказ; если прервано до первого чекпоинта — удаляется только пустой/частичный каталог, созданный этим launcher; повтор той же команды продолжает с `last_clean_v2.pt`; после завершения повтор идемпотентно проверяет parity/manifest.
- **Логи:** `progress.log` (короткие строки: bridge/ETA/preflight/start/step/val/qat/checkpoint/parity/done), `trainer_stdout.log`, `trainer_stderr.log`, `adapter.log`, `parity.log`, `parity_result.json`, `authorization_bindings.json`, `bridge_manifest.json`, `launch_state.json`, `final_manifest.json` в state-каталоге; `local_launch_manifest.json` дублируется в output.

## Одна команда обучения (после bridge и owner authorization)

Запускать из checkout этой ветки launcher-скрипта; `--repo` указывает на **чистый exact checkout свежего mixed G4** (например, `C:\...\t9-savant-clean-v2-training-bridge` на `f1097f5`), либо можно влить launcher в этот checkout и опустить `--repo`.

```powershell
.\research\deepseek-g4-local-launcher\Launch-G4Local.ps1 -Python <cuda_python.exe> run `
  --repo <exact_mixed_g4_checkout> `
  --expected-commit f1097f5fbb4480aab87ddbefb8bafa559aadaa98 `
  --config research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json `
  --config-sha256 2add3659867b743517f8c3312d02515b44e9ad18b5e6712694e49ad884ea82e6 `
  --bridge-dir <private_g4_bridge> `
  --bridge-sha256 <bridge_receipt_sha256> `
  --owner-authorization <owner_model_training_authorization.json> `
  --owner-authorization-sha256 <externally_pinned_sha256> `
  --output-dir <new_private_train_output> `
  [--torch-site <cuda_torch_site_if_needed>]
```

Если обучение прервано — повторяется **точно та же команда** (пины/пути менять нельзя); launcher сам проверит identity чекпоинта и продолжит. Для нового запуска нужен новый `--output-dir`.

### Подготовка bridge (один раз, до authorization)

```powershell
.\research\deepseek-g4-local-launcher\Launch-G4Local.ps1 -Python <python.exe> bridge `
  --repo <exact_mixed_g4_checkout> `
  --expected-commit f1097f5fbb4480aab87ddbefb8bafa559aadaa98 `
  --config research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json `
  --config-sha256 2add3659867b743517f8c3312d02515b44e9ad18b5e6712694e49ad884ea82e6 `
  --g2-dir <approved_g2_dir> `
  --bridge-dir <new_private_g4_bridge> `
  --state-dir <new_private_bridge_state> `
  [--torch-site <cuda_torch_site_if_needed>]
```

Команда локальная (никаких скачиваний), создаёт 4 файла bridge и `authorization_bindings.json`/`bridge_manifest.json`, печатает `bridge_receipt_sha256`. Owner выпускает canonical owner authorization внешне на этот exact bridge/config; launcher её не подменяет. После этого выполняется команда `run` выше. `preflight` можно запустить отдельно с теми же пинами для проверки GPU/RAM/VRAM/диска без обучения.

Для нашей машины, если системный Python без CUDA-torch, передавайте `-Python C:\Users\Aynar\AppData\Local\Python\bin\python.exe` и `--torch-site C:\Users\Aynar\AppData\Local\Temp\opencode\t9_torch_cu130` (изолированный cu130 target) либо установите CUDA-torch в рабочий Python.

## Результаты проверок
- **Сухой синтетический прогон** (`measurements/dry_run_results.json`, `dry_run_progress.txt`, `dry_run_final_manifest.json`): tiny fixture (512+512 vocab, 12 steps, B256 fp32 EMA/QAT) — **11/11 checks + 7/7 negative gates PASS**: bridge clean, неверные config/bridge/auth SHA, tampered scope, недостаток диска, неверная GPU, чужой output — отказ без создания/порчи output; прерывание после periodic checkpoint → resume той же командой → export/JS parity (`max_abs_diff=0.012433` при допуске 0.25) → manifest hashes → idempotent rerun. Temp удалён.
- **Короткий synthetic GPU smoke на свежем mixed G4 `f1097f5`** (`measurements/mixed_g4_gpu_smoke_results.json`, `mixed_g4_progress.txt`, `mixed_g4_final_manifest.json`): точный профиль/config из `f1097f5`, `mixed-approved-clean-corpus-v1`, B256 FP32 EMA/QAT, 4 шага (2 ordinary + 2 QAT), 4 eval/checkpoint события, JS parity `max_abs_diff=0.006683`, vocab 1554 (764 RU + 785 EN + 5), peak allocated 871 007 232 B (~831 MiB), peak RSS ~1.5 GiB, training wall 3.93 s (вся команда 27 s включая импорт/экспорт/parity), **5/5 checks PASS**, temp worktree/данные/чекпоинты удалены. Это синтетический smoke, не реальные данные/качество.
- Подробности и ограничения — `REPORT.md`; запись в `PLAN.md`.
