# Отчёт: локальный Windows launcher для G4 mixed pilot на GTX 1650

> **Обновление v2 (parity remediation):** launcher проверяет раздельные nested-поля
> `quantized_python_vs_js` (1e-4) и `fp32_to_quantized_fidelity` (0.25, FP32 reference
> preserved); плоский `max_abs_diff` отвергается. Добавлена команда `export-only`:
> стандартный `train_clean_v2.py --export-only` из точного pinned best checkpoint в
> новый приватный output без retrain и без изменения original output; исправленный
> `final_manifest.json` связывает original training receipt/metrics и новый
> export receipt/probe/parity. Регрессионные проверки: `test_parity_v2_validation.py`.


**Ветка:** `research/deepseek-g4-local-launcher` от `8e25ce2f0478de786bc4afeddeb99b8afb13ee49`.
**Дата:** 24.12.2026 UTC.
**Границы:** production-код, `data/`, старые веса/чекпоинты, `work`/`main` и ветка Savant не изменялись. Реальные корпуса не скачивались и не читались; реальное обучение не запускалось. Launcher и синтетические проверки написаны только в `research/deepseek-g4-local-launcher/` + запись в `PLAN.md`.

## 1. Цель и итог

Подготовлен fail-closed локальный launcher (`g4_local_launcher.py` + Windows-обёртки `.ps1/.cmd`) для согласованного профиля `mixed_pilot_balanced_gtx1650_fp32.json` из свежего mixed G4 (`feature/savant-clean-v2-training-bridge` @ `f1097f5fbb4480aab87ddbefb8bafa559aadaa98`, config SHA `2add3659867b743517f8c3312d02515b44e9ad18b5e6712694e49ad884ea82e6`). Он проверяет exact checkout/config/bridge/owner-authorization SHA, CUDA-torch/GPU/RAM/VRAM/диск, готовит bridge (локальным adapter без сети), считает ETA по реальному числу chunks и фактическому расписанию G4, запускает train с periodic checkpoints, экспорт и JS parity, пишет короткие progress logs и итоговый manifest с хешами, автоматически возобновляет прерванный запуск только при совпадении всех пинов и identity чекпоинта. Чужие файлы, старые чекпоинты и подмена разрешений отвергаются.

Проверки:
1. **Сухой синтетический прогон** на tiny fixture (старый контракт G4, 512+512 vocab, 12 шагов, B256 FP32 EMA/QAT): **11/11 checks + 7/7 negative gates PASS**.
2. **Короткий synthetic GPU smoke** на реальном свежем mixed G4 commit `f1097f5` с **точным согласованным профилем/config**: **5/5 checks PASS**, `g2_mode=mixed-approved-clean-corpus-v1`, FP32 (`amp=false`), B256, 4 шага (2 ordinary + 2 QAT), export + JS parity PASS. Использованы только выдуманные синтетические данные; temp worktree/чекпоинты удалены.

## 2. Что именно проверяет launcher

| Группа | Проверка / поведение |
|---|---|
| Exact checkout | `--repo` = Git-корень; `HEAD == --expected-commit` (40-hex); tracked diff пуст; untracked разрешены только `__pycache__/*.pyc`. |
| Exact config | Только путь `research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json`, tracked в HEAD, SHA-256 файла == `--config-sha256`; `load_config` checkout-модуля; профиль == `mixed_pilot_balanced_gtx1650_fp32`; `training.amp is False`, `batch_size=256`, `grad_accum_steps=1`, EMA>0, QAT fraction валидна, `save_every_steps>=1`. |
| Exact bridge | Ровно 4 файла; `train_clean_v2.load_bridge`; `g2_mode` только `mixed-approved-clean-corpus-v1`/`real-unpc-large-pilot` (synthetic запрещён); SHA-256 `bridge_receipt.json` == `--bridge-sha256` (обязателен для `run/preflight`); при `--g2-dir` сверяются SHA/bytes `train.jsonl`/`validation.jsonl`/`process_receipt.json` с bridge input receipt. |
| Exact authorization | Обязательны `--owner-authorization` и `--owner-authorization-sha256`; SHA файла == пину; `train_clean_v2.load_owner_authorization` проверяет canonical JSON, scope `model_training`, запрет distribution/production replacement и все bindings. Launcher **не создаёт/не редактирует** authorization. |
| Bridge step | `bridge` (или `run` при отсутствующем bridge) запускает только локальный `g2_to_v2_adapter.py` без сети; пишет `authorization_bindings.json` и `bridge_manifest.json`; при `run` без готовой authorization выходит со статусом `authorization_required` (exit 3), не создавая output. |
| Preflight | CUDA-torch (`torch.cuda.is_available()`, версия CUDA, тестовая аллокация); GPU name содержит `GTX 1650` (настраиваемо); эффективный free VRAM = min(torch `mem_get_info`, nvidia-smi) ≥2000 MiB (настраиваемо); RAM available ≥1024 MiB (ниже 4096 — явное предупреждение); диск output-диска ≥2048 MiB; все пути вне checkout, без symlink/forbidden markers. |
| ETA | Перед train строится точное G4 расписание из реальных `DocumentChunkSampler` chunks: `steps_per_epoch=(chunks//B)//accum`, `total_steps`, `qat_start`, eval/save/end-epoch события; начальная ETA + live-пересчёт по `g4-step`/`g4-val` (`step_seconds`, `validation_seconds_total`, `checkpoint_seconds_total`), не наивный `g4-step.eta_seconds`. |
| Train/export | Запуск checkout-`train_clean_v2.py` с `--device cuda`, owner authorization и pinned SHA; профиль сам делает periodic `last_clean_v2.pt`/`best_clean_v2.pt` (save_every/eval_every) и авто-экспорт `neural_lm.bin.gz`+`parity_probe.json`; launcher мониторит checkpoint-файлы и пишет `[checkpoint]`/`[val]`/`[step]` строки. |
| Equality/resume | Новый output или existing output **только** при наличии `launch_state.json` с совпавшими `checkout_commit/config_sha/bridge_sha/owner_auth_sha/identity_sha/output_dir`; `validate_checkpoint_payload` до resume; чужой nonempty output без state или с другим пином отвергается, ничего не удаляется; прерванный до первого чекпоинта пустой partial output (созданный этим launcher) безопасно перезапускается; после завершения повтор идемпотентен (проверка manifest + parity без обучения). |
| Parity/manifest | `node research/training/check_t9nl_parity.js`; проверяется `status=t9nl-js-parity-ok`, `model_sha256` совпадает с receipt, `max_abs_diff<=tolerance`; итоговый `final_manifest.json` (в state) + `local_launch_manifest.json` (в output) содержит SHA-256 checkout/config/bridge-файлов/owner auth/identity/model/manifest/parity/training receipt/чекпоинтов, schedule, ETA, timing breakdown, preflight и gates. |

## 3. Сухой синтетический прогон (tiny fixture, без реального корпуса)

`test_dry_run_launcher.py` создал временный чистый Git checkout с tiny fixture-профилем (то же имя профиля и B256 FP32 EMA/QAT для проверки launcher, но словарь 512+512, 12 шагов, `max_steps=12`, `save_every=1`, `eval_every=4`) и выдуманным G2; тестовая owner authorization сгенерирована только в temp для synthetic inputs (не является разрешением). Временный репозиторий/данные удалены. `measurements/dry_run_results.json`:

- **Checks (11/11 true):** `bridge_prepared_cleanly`, `interrupted_after_checkpoint`, `same_command_resume_completed`, `resume_used_checkpoint`, `no_foreign_resume_or_ack`, `final_manifest_complete`, `checkpoints_manifest_hashes_match`, `schedule_eta_real_chunks`, `progress_log_short_and_complete`, `idempotent_rerun_verified_complete`, `negative_gates_all_refused`.
- **Negative gates (7/7 refused with exit 2, output absent/foreign intact):** неверный owner auth SHA; tampered scope (`scope` escalation) с валидным SHA; неверный bridge SHA; неверный config SHA; недостаток диска (`--min-free-disk-mb` huge); неверная GPU substring; чужой nonempty output (файл `keep.txt` остался цел, launcher отказался резюмировать).
- **Bridge/ETA:** `bridge` за ~15–25 s (зависит от CPU-нагрузки хоста); реальные chunks 4451/888; `steps_per_epoch=17`, `total_steps=12` (max_steps fixture), 3 eval-события, 12 last-save (fixture `save_every=1`); schedule совпал с фактическими периодами `g4-train-start`.
- **Interrupt/resume:** после первого periodic checkpoint (`last_clean_v2.pt`, 16 445 675 B) процесс launcher/trainer убит (`taskkill /T /F`); повтор той же команды увидел `launch_state.json`, проверил `last_clean_v2.pt` identity и продолжил с `--resume`; итог `global_step=12` в одном прогоне; финальный output: `training-export-complete`, FP32 `amp_enabled=false`, parity `max_abs_diff=0.012433` (tolerance 0.25), `status=launcher_complete`.
- **Manifest:** все SHA-256 модели/parity/манифеста/receipt/`best_clean_v2.pt`/`last_clean_v2.pt` совпали с файлами; state и output manifest байт-в-байт равны. Повторный запуск: `returncode=0`, лог `final manifest already complete`, модель и mtime receipt не менялись. Temp удалён (`temp_cleaned=true`).
- **Progress log:** короткие строки `[start]`, `[eta]`, `[preflight]` (включая warning о низкой свободной RAM), `[step]`, `[val]`, `[qat]`, `[checkpoint]`, `[parity]`, `[done]`.

## 4. Короткий synthetic GPU smoke на свежем mixed G4 `f1097f5`

`test_mixed_g4_smoke.py` создал временный detached worktree на commit `f1097f5fbb4480aab87ddbefb8bafa559aadaa98` (ветка Savant не изменялась), собрал выдуманный mixed G2 через существующие synthetic-only `large_fixture`/`large_pilot` + `run_mixed_fp32_cpu_smoke.write_expanded_mixed_g2(repeats=4)` (маленький словарь 1554), выпустил временную test-only authorization, прогнал **точный** `mixed_pilot_balanced_gtx1650_fp32.json` (config SHA `2add3659…`) через launcher на GTX 1650. Результаты `measurements/mixed_g4_gpu_smoke_results.json`:

- bridge: `status=bridge_ready`, `g2_mode=mixed-approved-clean-corpus-v1`, config SHA совпал; реальные chunks: 424 train / 201 validation → `steps_per_epoch=1`, `total_steps=4` (4 эпохи), 2 ordinary + 2 QAT (QAT с шага 3), 4 eval/checkpoint события; `bridge` 13.25 s.
- training: `global_step=4`, FP32 `amp_enabled=false`, `precision=fp32`, `profile=mixed_pilot_balanced_gtx1650_fp32`, `total_training_seconds=3.93 s`; `cuda_max_memory_allocated_bytes=871 007 232` (~831 MiB), `peak_rss_bytes=1 609 396 224` (~1535 MiB); вся команда launcher `run` ≈27 s (импорт/подготовка/4 шага/4 val/4 checkpoint/export/parity).
- export: `neural_lm.bin.gz` 1 073 632 B, SHA-256 `6122bf99…`; JS parity `t9nl-js-parity-ok`, `max_abs_diff=0.006683` (tolerance 0.25), vocab 1554 (764 RU + 785 EN + 5), 2 пробы/8 кандидатов.
- checks **5/5 PASS**: bridge с exact mixed profile; mixed-profile CUDA FP32 training; export+JS parity; final manifest hashes (включая checkout commit `f1097f5`, config SHA, bridge SHA, test-only auth SHA, training receipt, model/parity/checkpoints); live progress log с `[eta]`/`[step]`/`[val]`/`[checkpoint]`/`[parity]`.
- Temp worktree, synthetic G2, bridge, output/checkpoints удалены; в git worktree список временный worktree не остался.

**Важно:** это синтетический smoke с маленьким fixture-словарём (1554), а не 60k реальный пилот; он проверяет контракт/профиль/пайплайн launcher на свежем mixed G4, но не качество модели и не реальные данные. Реальный пилот с полным 60k словарём и 5M+5M токенами должен запускаться только после получения точного G2 и отдельной owner authorization; для него launcher возьмёт реальные chunks/ETA и полный профиль без изменений.

## 5. Ограничения и замечания

- **Timings:** `default_timings.json` — консервативные измерения GTX 1650 B256 FP32 (full 60k) из предыдущего этапа; начальная ETA на крошечном fixture завышена (full-profile validation/checkpoint времена), но live-ETA пересчитывается по фактическим `g4-step`/`g4-val`/checkpoint totals. В `mixed_g4_progress.txt` видно `[eta]` 38.5 s → live `launcher_ETA=0.5 s` на последнем шаге; полный пилот получит обновления каждые ~100 шагов.
- **Host RAM:** во время проверок на машине было занято много RAM другими приложениями (available ~1–1.6 GiB); launcher по умолчанию требует ≥1024 MiB и предупреждает ниже 4096 MiB. Для реального полного 60k профиля (ранее измеренный peak RSS ~1.75 GiB для 30-шагового прогона) лучше закрыть лишние приложения/держать ≥2–4 GiB свободной RAM; порог можно явно переопределить `--min-free-ram-mb` осознанно.
- **VRAM:** порог по умолчанию требует ≥2000 MiB эффективно свободного VRAM (measured full-profile peak reserved ~1436 MiB + запас); при занятом рабочем столе launcher откажет с понятным сообщением, пока не освободите VRAM или не снизите порог.
- **GPU:** по умолчанию требуется `GTX 1650` в имени устройства; при запуске на другой карте задайте `--require-gpu-substring ""` (или подстроку) осознанно после проверки профиля.
- **CUDA torch:** системный Python на этой машине содержит CPU-only torch; использован изолированный `--torch-site %TEMP%\opencode\t9_torch_cu130`. Владельцу нужно либо указать `--torch-site` (или установить CUDA torch), иначе preflight откажет с понятной ошибкой.
- **Bridge/authorization:** launcher не создаёт разрешение; owner authorization должна быть выпущена на точный bridge SHA/config/profile/SHA. `bridge` command пишет `authorization_bindings.json` с точными полями для внешнего выпуска; любые изменения config/bridge/auth/checkout/output ломают resume и требуют нового output.
- **No downloads:** launcher/адаптер/тренер не вызывают сетевых загрузчиков; в child env выставлены offline-переменные; `g2_to_v2_adapter.py` читает только локальный G2.
- **One command:** при наличии bridge и owner authorization обучение запускается одной командой (см. `README.md`); при прерывании достаточно повторить ту же команду. Первичное создание bridge — отдельный локальный шаг до выпуска authorization (иначе authorization не может связать SHA ещё не созданного bridge).
