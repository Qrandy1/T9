# G4 v2 step 2000 EMA: private diagnostic-only handoff

**Дата:** 2026-12-26
**Ветка:** `feature/savant-clean-v2-training-bridge`
**Статус:** `PRIVATE_DIAGNOSTIC_CANDIDATE_ONLY_NOT_RELEASE`
**Owner approval for private product diagnostic candidate use:** 2026-12-26 21:02:20 MSK (`2026-12-26T18:02:20Z`)

Это **не release GO** и **не общий fidelity PASS**. Пакет собран только для приватной продуктовой диагностики Dot 2. Никаких новых тренировок, DEV, staging, production или публикации не выполнялось.

## 1. Что упаковано

- **Package directory:** `C:\Users\Aynar\T9-private-corpus\G4_mixed_v2_mot_20261226\qat_continuation_ae5a86d_ee27951b_max2000\diagnostic_handoff_step2000_ema_PRIVATE`
- **ZIP:** `C:\Users\Aynar\T9-private-corpus\G4_mixed_v2_mot_20261226\qat_continuation_ae5a86d_ee27951b_max2000\T9_G4_v2_QAT_step2000_EMA_PRIVATE_DIAGNOSTIC_ONLY_ae5a86d.zip`
- **ZIP bytes:** `8 475 894`
- **ZIP SHA-256:** `ac6c1118ac072a7eae90891ae35c68effc6a59acbfcaf123e6afe6f21cbf470e`
- **SHA-256 sidecar:** `T9_G4_v2_QAT_step2000_EMA_PRIVATE_DIAGNOSTIC_ONLY_ae5a86d.zip.sha256`
- **Manifest:** `HANDOFF_MANIFEST.json`
- **Package receipt:** `DIAGNOSTIC_CANDIDATE_RECEIPT.json`
- **Owner authorization (diagnostic use):** `diagnostic_candidate_owner_authorization.json`
  SHA-256 `bfced10755144fc860f935e07f73e5fe217cb73e01350d6b9cdd7cbba436998e`
- **Owner authorization (continuation, 2000 steps):** `continuation_owner_authorization.json`
  SHA-256 `2f6c5e3ad186ea39262420916c765b6640246ac1926b49d37203acd4186fa334`

В ZIP включены:
- `neural_lm.bin.gz` и `neural_lm.bin.gz.manifest.json`;
- `parity_probe_fresh_v2.json` — свежие FP32 и quantized Python references из step 2000 EMA;
- `native_parity_v2.json` — production JS checker report;
- `diagnostic_sample_FAIL.json` — широкий FAIL sample без скрытия;
- `continuation_control_receipt.json`, `continuation_receipt.json` — полная continuation lineage;
- `continuation_checkpoint_lineage.json` — доказательство связи checkpoint EMA → существующий export: quantized `ema_state` посекционно равен `neural_lm.bin.gz`;
- `parent_bridge_receipt.json`, `parent_bridge_vocab.json`, `parent_config.json`, `parent_owner_model_training_authorization.json`, `parent_model_manifest.json`, `parent_fixed_parity_probe_v2.json`, `parent_native_parity_failure.json` (parent identity values зафиксированы в receipt/manifest);
- `DIAGNOSTIC_ONLY_README.md`, `DIAGNOSTIC_CANDIDATE_RECEIPT.json`, `HANDOFF_MANIFEST.json`, `SHA256SUMS.txt`.

Все 19 файлов, перечисленных в `HANDOFF_MANIFEST.json`, проверены на точное совпадение SHA-256 с `SHA256SUMS.txt` и фактическими bytes внутри ZIP.

## 2. Exact model/checkpoint identity

| Поле | Значение |
|---|---|
| Selected continuation | step 2000, EMA state, global step 19264 |
| Model file | `neural_lm.bin.gz`, `8 137 951` B |
| Model SHA-256 | `df93609a3e60459fcc4a1b417e2f81224970d7d7121e7935e0281a3fd735cb66` |
| Checkpoint | `checkpoints/cont_step_2000.pt`, `138 163 403` B |
| Checkpoint SHA-256 | `8fe2ffa2c0f04b2d558b1cfbb2f274c190949056c43857c3293d1eed7fa37195` |
| Source checkpoint | `last_clean_v2.pt`, global step 17264 |
| Source checkpoint SHA-256 | `93c171dd9842eb1d5f53519a0f6b363a9785741026b8ab246748c4ca0c1c7ddd` |
| Parent model SHA-256 | `11dc5c74b7daa07d89f3668fe8894739847d58b0d982f01be8e74e0487366331` |
| Parent bridge receipt SHA-256 | `19a88e080fe0aeae7f5286de1af99db0a80d2823a13277b9a6d6b08e9c4b3cb0` |
| Parent config SHA-256 | `f954635d3320420e192a12bd33f3dfd7a29246ae11a10945c91c2b5128481a0c` |
| Parent identity SHA-256 | `1e289eb1a59aec4e8880b5abe3c3588a96f1b3c5d38c213e98ab58e89b630691` |
| Continuation receipt SHA-256 | `97ebfc949e481d8f367445a8457249a11ee7377846b670299025dc9759dad4fa` |

`continuation_checkpoint_lineage.json` фиксирует: `state_dict` и `ema_state` в `cont_step_2000.pt` и `last_clean_v2.pt` совпадают, а точная per-section quantized dequantization `ema_state` из `cont_step_2000.pt` равна `neural_lm.bin.gz` (`checkpoint_ema_state_quantized_equals_export=true`, `mismatched_sections=[]`). Повторного export при упаковке не было.

## 3. BOTH results (не скрывая FAIL)

### 3.1. Native two-probe gates — PASS

- FP32→quantized: `max_abs_diff = 0.231253147 <= 0.25` — PASS (FP32 reference preserved)
- Quantized Python↔JS: `max_abs_diff = 8.583e-6 <= 1e-4` — PASS
- Validation p2 top-1: `68.29955790285732% >= 68%` — PASS
- `native_parity_v2.json` status: `t9nl-js-parity-ok` (это только двухпробный gate)

### 3.2. Fixed G2 diagnostic sample — FAIL

- 150 контекстов / 600 пар, seed `2026122601`;
- `p95_abs_diff = 0.295781368 > 0.20` — **FAIL**;
- доля пар `> 0.25 = 9.17% > 2%` — **FAIL**;
- `max_abs_diff = 0.455798030`.

**Overall fidelity: FAIL / нет общего fidelity PASS.** Пакет помечен как private diagnostic candidate only; `release_go=false`, `distribution_allowed=false`, `production_replacement_allowed=false`, `further_training_allowed=false`.
