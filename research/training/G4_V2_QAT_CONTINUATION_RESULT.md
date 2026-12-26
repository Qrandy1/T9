# G4 v2 (`ae5a86d`): результат bounded QAT continuation

**Дата:** 2026-12-26
**Ветка:** `feature/savant-clean-v2-training-bridge`
**Source trainer commit:** `ae5a86d94b141b5f1b81ff4428c0c699e5784af3`
**Profile:** `mixed_v2_5m_gtx1650_fp32`
**Config SHA-256:** `f954635d3320420e192a12bd33f3dfd7a29246ae11a10945c91c2b5128481a0c`
**Bridge receipt SHA-256:** `19a88e080fe0aeae7f5286de1af99db0a80d2823a13277b9a6d6b08e9c4b3cb0`
**Identity SHA-256:** `1e289eb1a59aec4e8880b5abe3c3588a96f1b3c5d38c213e98ab58e89b630691`
**Source checkpoint:** `last_clean_v2.pt`, SHA-256 `93c171dd9842eb1d5f53519a0f6b363a9785741026b8ab246748c4ca0c1c7ddd`, global step `17264`
**Source model:** `neural_lm.bin.gz`, SHA-256 `11dc5c74b7daa07d89f3668fe8894739847d58b0d982f01be8e74e0487366331`

## 1. Итог

**STATUS: FAIL — `qat-continuation-fail-no-pass`.**

Выполнены все разрешённые **2000/2000 optimizer steps** (final global step `19264`).
Ни один контрольный checkpoint не удовлетворяет **полному** набору критериев, поэтому PASS не объявлен, G4 handoff для Dot 2 не упаковывался, новые шаги не запускались.

Важно разделить:
- На шаге 500 (EMA) и на шаге 2000 (EMA и raw) **двухпробный parity gate прошёл**: FP32→quantized `<= 0.25`, quantized Python↔JS `<= 1e-4`, validation `p2 >= 68%`.
- Но **фиксированный G2 diagnostic sample** (150 контекстов / 600 пар, seed `2026122601`) не прошёл критерий `p95 <= 0.20` и `share > 0.25 <= 2%` ни на одном контроле.
- Следовательно, по условию задачи общий критерий PASS не выполнен; это не разрешение на новые шаги.

## 2. Owner authorization

Отдельная canonical authorization для continuation создана вне Git:
`C:\Users\Aynar\T9-private-corpus\G4_mixed_v2_mot_20261226\qat_continuation_owner_authorization.json`
SHA-256: `2f6c5e3ad186ea39262420916c765b6640246ac1926b49d37203acd4186fa334`

Зафиксировано: `approved_at_utc=2026-12-26T17:43:45Z`, `scope=["model_training"]`, `model_training_allowed=true`, `production_replacement_allowed=false`, `distribution_allowed=false`, `max_optimizer_steps=2000`, `lr=0.0001`, `qat_from_first_step=true`, `batch_size=256`, `grad_accum_steps=1`, `amp=false`, `checkpoint_every_steps=250`, `control_every_steps=500`, плюс привязка к source checkpoint/bridge/config/identity и критериям приёмки.
Скрипт проверяет SHA-256 файла по переданному pin, canonical JSON, точный набор полей и все значения.

## 3. Scope выполнения

Добавлен отдельный скрипт `research/training/continue_qat.py` (только research/training; runtime/production не менялись).
Он:
- проверяет, что `--trainer-repo` находится ровно на `ae5a86d94b141b5f1b81ff4428c0c699e5784af3` и чист;
- загружает `train_clean_v2.py`, `g4_config.py`, `g2_to_v2_adapter.py` и модель/экспорт из этого pinned checkout;
- проверяет source checkpoint SHA, bridge SHA, config SHA, identity через штатный `trainer.load_bridge` и `trainer.validate_checkpoint_payload`;
- не изменяет source checkpoint, source output, config, bridge, runtime или `parity_probe.json`;
- стартует с `last_clean_v2.pt`, сохраняет `continuation_authorization.json`, `continuation_receipt.json`, `logs/continuation.log`;
- продолжает **только QAT** с первого шага, `lr=0.0001` constant, `batch_size=256`, `grad_accum_steps=1`, FP32, `amp=false`, `k_global=2048`, `ema_decay=0.999`, `clean-short-doc-sampler-v1`;
- сохраняет checkpoint каждые 250 continuation steps, делает контроль каждые 500;
- на каждом контроле пересчитывает **оба reference из нового checkpoint** на тех же фиксированных `ctx_ids/topic_ids/candidate IDs` исходного probe, запускает production JS checker (`check_t9nl_parity.js`) и сохраняет native parity v2 report.

Для защиты от подгонки под 2 слова диагностический G2 sample использует фиксированную выборку 150 контекстов / 600 пар из G2 validation (не DEV/holdout), seed `2026122601`; критерий `p95 <= 0.20` и доля пар `> 0.25` не более `2%`.
**DEV не запускался.** Production/публикация не изменялись.

## 4. Контрольные точки

| Continuation step | Global step | Состояние | Model SHA-256 | FP32→quantized max (≤0.25) | Quantized↔JS max (≤1e-4) | Val p2 % (≥68) | G2 sample p95 (≤0.20) | G2 sample >0.25 (≤2%) | Итог |
|---:|---:|---|---|---:|---:|---:|---:|---:|---|
| 500 | 17764 | EMA | `00aac96504c817bf3dcbe895ab44b1eb6f62c58b9885fc9b192d4d8b65acf36c` | 0.206323147 PASS | 1.0014e-5 PASS | 68.3767 | 0.236587 | 4.17% | FAIL |
| 500 | 17764 | raw | `9e16ae0737025c3af1336556e6dac2ece58d6e9e70b4a5457ba19e7e393f67ae` | 0.282395840 FAIL | 4.292e-6 PASS | 68.0978 | 0.327280 | 10.00% | FAIL |
| 1000 | 18264 | EMA | `1e3c30d39b5859a049233f8022c0e769dc20a023c92bd6c729d97e8a236e6eba` | 0.344663143 FAIL | 4.292e-6 PASS | 68.3411 | 0.262862 | 6.17% | FAIL |
| 1000 | 18264 | raw | `0c3ab45463ab0c17bf4adb48453c1166a14a0de57975224aa16c28f75029fa2f` | 0.265285015 FAIL | 8.374e-6 PASS | 68.1720 | 0.323510 | 12.17% | FAIL |
| 1500 | 18764 | EMA | `fab527c24cc233c942073bd0b44f9b779eed4cb756d63f1946489956ea553eff` | 0.554190159 FAIL | 4.292e-6 PASS | 68.3767 | 0.303800 | 9.00% | FAIL |
| 1500 | 18764 | raw | `7642bf518dc4e91b2a77eb5239cd7cf862b39d1ce2450f60f50991620bc3346d` | 0.403743744 FAIL | 1.2398e-5 PASS | 68.2432 | 0.296468 | 7.83% | FAIL |
| 2000 | 19264 | EMA | `df93609a3e60459fcc4a1b417e2f81224970d7d7121e7935e0281a3fd735cb66` | 0.231253147 PASS | 8.583e-6 PASS | 68.2996 | 0.295781 | 9.17% | FAIL |
| 2000 | 19264 | raw | `926d0a5280931927470a674d25b1223fd2c6cae3927c78c110899e4f46ce9cd8` | 0.185853004 PASS | 9.060e-6 PASS | 68.1334 | 0.304703 | 8.67% | FAIL |

Диагностический sample на шаге 2000: EMA `max_abs_diff=0.4558`, raw `max_abs_diff=0.7833` (лимит на max не задавался, но p95/share не проходят).
Это подтверждает, что два фиксированных probe-кандидата не описывают всю ошибку квантования: даже когда они прошли, на более широкой выборке G2 p95 остаётся `~0.30` и доля пар `>0.25` — `~9%`.

## 5. Фактические параметры продолжения

- continuation: 2000 steps, final global step 19264, `lr=1e-4` constant, `batch_size=256`, `grad_accum_steps=1`, FP32, `amp_enabled=false`, `k_global=2048`, `ema_decay=0.999`, `qat_from_first_step=true`;
- first step `0.9455715999938548 s`, mean step `0.11296068734966684 s`, total wall `285.56116914749146 s` (~4.76 мин);
- peak CUDA allocated `850 020 864 B` (~811 MiB); peak RSS `2 128 252 928 B` (~1.98 GiB);
- сохранены checkpoints: `checkpoints/cont_step_0250.pt` … `cont_step_2000.pt`, `checkpoints/last_clean_v2.pt`;
  контрольные каталоги: `controls/step_{0500,1000,1500,2000}/{raw,ema}/`;
- original output/checkpoint hashes before and after совпали (`original_output_preserved=true`):
  - `best_clean_v2.pt`: `8da5164a252df956f5fd34352e3eaaeca5777339e1135847e0e06548d49405da`
  - `last_clean_v2.pt`: `93c171dd9842eb1d5f53519a0f6b363a9785741026b8ab246748c4ca0c1c7ddd`
  - `neural_lm.bin.gz`: `11dc5c74b7daa07d89f3668fe8894739847d58b0d982f01be8e74e0487366331`
  - `parity_probe.json`: `5e42fc0bee73cbf8ab9147f4a816f888f75ceb61889dc53309b22cb626a17dff`;
- continuation receipt: `C:\Users\Aynar\T9-private-corpus\G4_mixed_v2_mot_20261226\qat_continuation_ae5a86d_ee27951b_max2000\continuation_receipt.json`
  SHA-256 `97ebfc949e481d8f367445a8457249a11ee7377846b670299025dc9759dad4fa`.

## 6. Вывод

Короткий QAT continuation в разрешённых 2000 шагах **не дал** устойчивого PASS по полному критерию: на шаге 2000 оба состояния прошли `<=0.25` на фиксированном 2-probe наборе и JS parity, но широкий фиксированный G2 sample остался существенно хуже требуемых `p95 <=0.20` и `>0.25 <=2%`.
Порог `0.25`, probe, checkpoint, runtime и production не менялись.
По инструкции владельца продолжение остановлено на 2000 шагах; новые шаги без нового согласования не запускать.
