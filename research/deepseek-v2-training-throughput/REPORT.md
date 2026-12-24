# T9 G4/E4 — Neural V2 training throughput (GTX 1650 4 GB / 16 GB RAM)

**Ветка:** `research/deepseek-v2-training-throughput` от `origin/feature/clean-corpus-large-source-adapter` (`8c1467c`).  
**Дата измерений:** 24.12.2026 UTC.  
**Границы задачи:** только синтетический стенд; реальный корпус, старые веса, старые чекпоинты, `--resume`, `data/`, production-код, `work`, `main` и файлы Savant (G2→trainer bridge / Colab notebook) не изменялись и не использовались. Изменения только в `research/deepseek-v2-training-throughput/` и краткая запись в `PLAN.md`.

> **Главный вывод для локального GTX 1650:** на этой карте (compute capability 7.5, без tensor cores, CUDA 13 / torch 2.14.1+cu130) **fp16 autocast в 2.4–3.3 раза медленнее fp32** на реальном шаге V2. Безопасный локальный оптимум при текущем занятом рабочем столе: **batch 256, gradient accumulation 1, fp32 (AMP off), lean loss, EMA on, QAT on последних 15%, workers 0, резерв VRAM ≥500 MB** — ~`63.0k` valid targets/s end-to-end, пик ~`890 MB` allocated / `1004 MB` reserved, что даёт **~1.86 ч на 100M токенов × 4 эпохи** без подготовки корпуса (см. §7). На T4 это **не переносится автоматически**: T4 не измерялась, recipe готов (§8).

## 1. Что именно измерялось

Импортировался production-модуль `scripts/train_neural_lm.py` без изменений:
`T9NeuralReranker(vocab_size=60000, dim=128, ffn_dim=512, num_layers=4, num_heads=4, topic_hidden_dim=128)`, `8 629 472` параметра;
`seq_len=32`, `MAX_ATTN_WINDOW=9`, `K_GLOBAL=2048`, 32 hard-prefix негативов, `label_smoothing=0.01`, `0.55/0.45` dual loss;
AMP `torch.amp.autocast('cuda', float16)` + `GradScaler`, `clip_grad_norm_(1.5)`, `AdamW(lr=3e-3, betas=(0.9,0.98), eps=1e-8, wd=0.015/0)`, `EMA(0.999)`, QAT int8-STE отдельным sweep.

Синтетический батч повторяет статистику паковки: ~90% полных строк по 32 цели, 10% укороченных/с pad, ~10% позиций `BOS` и ~1% `UNK` (маскируются loss), 55% строк с topic; измеренная доля valid targets `0.868–0.873`. Синтетические таблицы `p1/p2/p3/p4` имеют production-формы `(60000,32/32/16/16)`, proposal CDF и `log_q_prob` — синтетические; веса и vocab-строки реального корпуса не читались. Ошибок OOM в финальном прогоне нет: размеры >512 отсечены headroom-гейтом (`skipped_headroom`), см. §3.

Окружение: Windows 11, Python 3.14.3, Intel 8 потоков, GPU NVIDIA GeForce GTX 1650 4095.7 MB, driver 621.24, CUDA 13.0, torch `2.14.1+cu130`, cuDNN 92400. В системном Python стоял CPU-only torch; для локального GPU-замера использован изолированный cu130 wheel в `C:\Users\Aynar\AppData\Local\Temp\opencode\t9_torch_cu130` (в репозиторий не входит). Во время замеров рабочий стол занимал ~1.5–2.0 GiB VRAM; `torch.cuda.mem_get_info()` показывал ~3.17–3.30 GiB free, `nvidia-smi` — ~1.9–2.4 GiB free. На WDDM превышение dedicated VRAM уходит в shared memory без OOM, поэтому в финальном стенде действует резерв **500 MB** и консервативный headroom-гейт `1.5×` от предыдущего потребления; все замеры ниже сделаны после 2-секундного GPU warmup, шум общего GPU ±10–15%.

## 2. Обычный тренировочный шаг: production loss vs lean loss (AMP on, EMA on, QAT off)

`lean_loss` — экспериментальная `compute_dual_loss_lean` (§5): те же розыгрыши негативов и K=2048, но fp32-логиты строятся in-place и CE считается через `logaddexp(pos, logsumexp(gneg)) - pos` без материализации `[N, K+1]` и softmax-буфера.

| Batch | Prod loss: wall ms | Prod valid/s | Lean loss: wall ms | Lean valid/s | Lean Δ wall | Peak alloc/res MB (prod → lean) |
|---:|---:|---:|---:|---:|---:|---:|
| 64 | 114.36 | 15 617 | 115.46 | 15 468 | +1.0% | 355.5/434 → 345.6/408 |
| 128 | 185.70 | 19 262 | 163.70 | 21 851 | **−11.8%** | 498.7/602 → 466.7/546 |
| 256 | 330.26 | 21 534 | 331.83 | 21 432 | +0.5% | 784.3/870 → 720.0/814 |
| 512 | 643.07 | 22 184 | 555.86 | 25 665 | **−13.6%** | 1359.1/1472 → 1229.3/1360 |

Lean loss стабильно снижает peak VRAM на `50–130 MB` (`–56/–112 MB` reserved на B256/B512) и на B≥128 даёт `−3…−14%` wall (median CUDA time: B128 172.3→160.3 мс, B256 308.3→298.7 мс, B512 613.3→525.5 мс; B64 в пределах шума). `B=768/1024` в lean AMP sweep: `skipped_headroom` (`predicted_need 2848/3798 MB + reserve 500 > free 3175 MB`), не запускались.

## 3. AMP vs fp32 на GTX 1650: главный источник ускорения

| Batch | AMP lean: wall ms | fp32 lean: wall ms | Ускорение fp32 | AMP valid/s | fp32 valid/s | fp32 peak alloc/res MB | fp32 free после шага |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 64 | 115.46 | 48.78 | 2.37× | 15 468 | 36 611 | 403.9 / 496 | 2773 MB |
| 128 | 163.70 | 62.09 | 2.64× | 21 851 | 57 610 | 553.5 / 652 | 2617 MB |
| 256 | 331.83 | **101.70** | **3.26×** | 21 432 | **69 931** | **889.6 / 1004** | **2265 MB** |
| 512 | 555.86 | 183.84 | 3.02× | 25 665 | 77 600 | 1580.9 / 1750 | **214 MB [LOW_HEADROOM]** |

Микробенч подтверждает причину: `matmul [3578,128]×[128,2048]` fp32 `2.72 ms` vs fp16 `8.98 ms`; `Linear(512,512) fwd+bwd` fp32 `5.99 ms` vs AMP `20.08 ms` (GTX 1650 — Turing TU117 cc 7.5 без tensor cores; на T4 с tensor cores ожидается обратная картина, но это **нужно измерить** recipe). fp32 требует на ~170–190 MB больше VRAM, но на B≤256 остаётся безопасным. `B=512 fp32` и `QAT fp32 B=512` помечаются `[LOW_HEADROOM]` (`free_after 214/145 MB < 500 MB`) и локально не рекомендуются при занятом рабочем столе.

EMA ablation (AMP, lean): B128 `163.70 → 148.17 ms` (`−9.5%`), B256 `331.83 → 278.61 ms` (`−16%`, но в первом прогоне разница была ~5% — шум общего GPU). EMA не отключается: качественный контракт M3/PLAN требует raw vs EMA, а выигрыш мал и нестабилен.

## 4. Финальный QAT шаг (последние 15% шагов)

Отдельный sweep с `model.set_qat(True)` (per-row int8 STE на embeddings и всех QATLinear), EMA on.

| Batch | QAT AMP: wall ms | QAT AMP valid/s | QAT fp32: wall ms | QAT fp32 valid/s | QAT fp32 peak alloc/res MB | fp32 free после |
|---:|---:|---:|---:|---:|---:|---:|
| 64 | 96.69 | 18 472 | 65.93 | 27 091 | 414.6 / 486 | 2783 MB |
| 128 | 150.70 | 23 736 | 85.96 | 41 611 | 557.8 / 588 | 2681 MB |
| 256 | 283.45 | 25 091 | **113.70** | **62 550** | **894.4 / 1016** | **2253 MB** |
| 512 | 514.86 | 27 708 | 192.60 | 74 071 | 1584.1 / 1820 | **145 MB [LOW_HEADROOM]** |

QAT fp32 B256 примерно на `+12%` медленнее обычного fp32 B256 (`113.7` vs `101.7 ms`), память почти не растёт (`1016` vs `1004 MB` reserved). QAT AMP числа шумнее (на общем GPU QAT AMP местами выглядел быстрее non-QAT AMP — это артефакт фоновой нагрузки/частот, не реальное ускорение); для локального GTX 1650 рекомендуется QAT fp32 B256, для T4 — измерить AMP/fp32 в recipe.

## 5. Проверка корректности lean loss / prefetch / optimizer step

`verify_v2_throughput.py --device cuda` (`measurements/verify_gtx1650.json`, также CPU `verify_cpu.json`): **ALL PASS**.

- **Loss fp32:** `|Δtotal| = 9.54e-7` (rel `1.24e-7`), `|Δglobal|`/`|Δprefix|` ~1e-6; градиенты `q` max abs `2.3e-10`, `emb` `9.3e-10`, `vocab_bias` ~`1e-10`, cosine `1.0`.
- **Loss AMP fp16:** `|Δtotal| = 4.77e-7` (rel `6.18e-8`), `q` grad max abs `2.38e-7`, `emb` `1.19e-7`, cosine ~`1.0`.
- **Optimizer step (2 шага, полный V2, AdamW+scaler+EMA):** fp32 — все 56 параметров изменены и finite, max abs diff весов `3.37e-5`, EMA `3.22e-5`, `exp_avg` `8.2e-8`. AMP — max abs diff весов `5.96e-3` при `exp_avg` diff `3.28e-5`: это перевороты знака у около-нулевых градиентов из-за fp16-порядка операций при шаге AdamW `~3e-3`, не ошибка шага; loss diff при этом `4.8e-7`. AMP+QAT 1 шаг — max abs diff `5.86e-3`, `exp_avg` `6.1e-6`.
- **Prefetch equivalence:** все 6 синтетических батчей `PinnedPrefetchLoader` побитово равны `DocumentChunkSampler.make_batch` (x/y/topic/topic_mask, dtype/device проверены).
- Важно: `PinnedPrefetchLoader` переиспользует буферы слотов; потребитель обязан использовать батч до следующего `next()` (в тренировочном шаге это так; в тесте батчи клонируются).

## 6. Data-loader, pinned H2D, workers (GTX 1650)

Синтетический RAM-корпус (2500 документов, 560 131 токен, 18 305 чанков), `measurements/gtx1650_loader.json`: 

| Batch | `make_batch` seq median | `iter_prefetched` avg (production workers=0) | DataLoader workers=2 avg | pageable H2D | pinned async H2D |
|---:|---:|---:|---:|---:|---:|
| 64 | 0.54 ms | 2.04 ms | 0.60 ms | 0.135 ms | 0.053 ms |
| 128 | 1.98 ms | 2.86 ms | 2.71 ms | 0.094 ms | 0.048 ms |
| 256 | 2.18 ms | 4.69 ms | 2.87 ms | 0.131 ms | 0.054 ms |
| 512 | 8.90 ms | 8.56 ms | 5.09 ms | 0.157 ms | 0.073 ms |

GPU-шаг fp32 B256 — ~102 ms, то есть CPU-сборка батча (~2 ms) и H2D (<0.2 ms) — **не bottleneck**; production `iter_prefetched` уже перекрывает CPU-сборку фоновым потоком. E2E (синтетический sampler + полный шаг V2, fp32 B256, 8 шагов):
- `baseline_pageable`: `112.71 ms/шаг`, `63 099 valid/s`, `72 681 nom/s`, peak `889.5 MB` alloc / `1332 MB` res;
- `pinned_prefetch`: `115.53 ms/шаг`, `61 558 valid/s`, `70 906 nom/s`, peak `889.5 / 1336 MB`;
- QAT e2e (тот же контур, 8 шагов): baseline `105.69 ms/шаг`, `67 291 valid/s`, `77 510 nom/s`; pinned `105.79 ms`, `67 229 valid/s`, peak `893.8 / 1320 MB` (QAT оказался быстрее non-QAT в этом прогоне — шум общего GPU; для ETA берётся консервативный минимум, §7).

Итог: `PinnedPrefetchLoader` реализован, побитово корректен, но на GTX 1650 **не даёт выигрыша** (в пределах шума), потому что GPU-шаг доминирует; в локальную рекомендацию не входит, оставлен как опциональный кандидат для T4 smoke (там GPU быстрее и pinned/worker prefetch может проявиться). `workers=0`/`iter_prefetched` на Windows достаточно; на Linux/Colab production workers=2 работает и не мешает (2.9 ms/батч B256).

## 7. Overheads, рекомендация и ETA

### 7.1 Измеренные overheads (`measurements/gtx1650_overheads.json`)

- **Validation:** production `evaluate_model` (48 fixed batches B=256, `k_global=1024`, causal-left, production AMP fp16 eval): один проход `4.315 s`; `ema.swap_in` `0.0024 s`, `restore` `0.0009 s`; **событие raw+EMA = `8.634 s`**. Генерация `fixed_val_batches` в замер не входит (строится один раз, доли секунды).
- **Checkpoint:** `last_ckpt.pt` = `131.76 MB`, сохранение `0.806 s`, чтение на CPU `0.064 s`; `best_model.pt` = `32.94 MB`, сохранение `0.180 s` (локальный temp SSD; на Google Drive будет медленнее — измерить на T4 smoke). В ETA учтён худший случай сохранения `best_model` на каждом eval-событии.
- **Export:** `export_neural_lm` на синтетическом 60k словаре `0.549 s`; gzip синтетических слов `8.17 MB` (размер реального словаря не заявляется).
- **Подготовка корпуса/словаря:** **не измерялась** — зависит от G2→trainer bridge, реального clean-корпуса и загрузки Dot3; `--prepare-only` старого тренера не запускался. В ETA не входит и должна быть добавлена после первого реального smoke.

### 7.2 Рекомендуемая конфигурация

**GTX 1650 4 GB (текущий общий рабочий стол):**
- `batch_size=256`, `grad_accum=1` (effective 256), `loss=lean`, **AMP off / fp32**, `EMA=0.999`, `K_GLOBAL=2048`, QAT on последних 15% шагов (QAT fp32 B256).
- `num_workers=0` (Windows) / production `iter_prefetched`; pinned prefetch не обязателен.
- VRAM reserve **≥500 MB**: normal B256 peak `889.6 MB` alloc / `1004 MB` reserved, free после `2265 MB`; QAT B256 `894.4/1016 MB`, free `2253 MB`.
- B512 fp32 даёт +11% valid/s в compute-only, но free_after `214 MB < 500 MB` (`LOW_HEADROOM`) и QAT B512 `145 MB` — **не использовать без освобождения VRAM**; если нужно effective 512, использовать gradient accumulation `2 × micro 256` (K=2048 на каждый micro-batch, качество/сэмплирование не урезаются).
- Если production AMP нельзя отключить: лучший безопасный AMP-вариант `lean B512` (~`25.7k valid/s`, peak `1229/1360 MB`, free `1909 MB`), но он в ~2.5–2.7× медленнее fp32 B256.
- T4: **не измерялась**; recipe/notebook в `COLAB_T4_RECIPE.md` / `colab_t4_v2_bench.ipynb`, `measurements/t4_pending.json`; T4 batch/precision/reserve и ETA заполнить после первого Colab smoke (стартовый лимит reserve 1000 MB, batch 256/512/1024/2048, AMP и fp32).

### 7.3 ETA по измеренной скорости

Консервативные measured rates (минимум из standalone и end-to-end для каждой фазы): `r_normal = 63 099 valid targets/s` (e2e baseline_pageable fp32 B256), `r_qat = 62 550 valid targets/s` (standalone QAT fp32 B256; e2e QAT 67 291 не берём, чтобы не завышать). Формула:

```
r_eff = 1 / (0.85 / r_normal + 0.15 / r_qat) = 63 016 valid targets/s
T_train_h = epochs * N_valid * (0.85/r_normal + 0.15/r_qat) / 3600
```

`N_valid` — число не-pad/non-UNK/non-BOS целевых токенов за эпоху; если считать accepted lexical tokens, добавить измеренный на реальном корпусе коэффициент `packed_nominal/lexical` (BOS/пунктуация), здесь он неизвестен и не выдумывается. Validation/checkpoint в таблице — по точной симуляции production-расписания (`eval_every=2000`, `save_every=1000`, конец эпохи), export `0.55 s`, **без подготовки корпуса**.

| N, M valid tokens | Эпох | Шагов/эпоху | Train, ч | Val событий | Val, ч | last saves | Ckpt, ч | Export, с | Итого без prep, ч |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 | 1 | 1407 | 0.044 | 1 | 0.002 | 2 | 0.001 | 0.55 | **0.047** (~2.8 мин) |
| 10 | 2 | 1407 | 0.088 | 3 | 0.007 | 4 | 0.001 | 0.55 | 0.097 |
| 10 | 3 | 1407 | 0.132 | 5 | 0.012 | 7 | 0.002 | 0.55 | 0.146 |
| 10 | 4 | 1407 | 0.176 | 6 | 0.014 | 9 | 0.002 | 0.55 | 0.193 |
| 30 | 1 | 4219 | 0.132 | 3 | 0.007 | 5 | 0.001 | 0.55 | 0.141 |
| 30 | 2 | 4219 | 0.265 | 6 | 0.014 | 10 | 0.003 | 0.55 | 0.282 |
| 30 | 3 | 4219 | 0.397 | 9 | 0.022 | 15 | 0.004 | 0.55 | 0.422 |
| 30 | 4 | 4219 | 0.529 | 12 | 0.029 | 20 | 0.005 | 0.55 | 0.563 |
| 50 | 1 | 7031 | 0.220 | 4 | 0.010 | 8 | 0.002 | 0.55 | 0.232 |
| 50 | 2 | 7031 | 0.441 | 9 | 0.022 | 16 | 0.004 | 0.55 | 0.467 |
| 50 | 3 | 7031 | 0.661 | 13 | 0.031 | 24 | 0.006 | 0.55 | 0.699 |
| 50 | 4 | 7031 | 0.882 | 18 | 0.043 | 32 | 0.008 | 0.55 | 0.933 |
| 100 | 1 | 14061 | 0.441 | 8 | 0.019 | 15 | 0.004 | 0.55 | 0.464 |
| 100 | 2 | 14061 | 0.882 | 16 | 0.038 | 30 | 0.007 | 0.55 | 0.928 |
| 100 | 3 | 14061 | 1.322 | 24 | 0.058 | 45 | 0.011 | 0.55 | 1.391 |
| 100 | 4 | 14061 | 1.763 | 32 | 0.077 | 60 | 0.015 | 0.55 | **1.855** (~1 ч 51 мин) |

(Standalone compute-only оценка без loader overhead была бы ~`68 715 valid/s` → таблица чуть быстрее; в отчёте намеренно оставлена консервативная e2e/min-оценка. На реальном корпусе к train-времени добавить prep и возможную долю BOS/пунктуации; T4-колонка отсутствует до первого Colab smoke.)

## 8. Что реализовано и где

- `experimental_v2_throughput.py` — **только экспериментальный модуль** (production не редактировался):
  - `compute_dual_loss_lean` — доказанно численно близкая замена (in-place fp32 логиты, `logaddexp`+`logsumexp`, без `[N,K+1]` cat), с тем же контрактом K=2048 / 32 hard negatives / label smoothing / vocab / архитектурой;
  - `PinnedPrefetchLoader` — worker-thread prefetch + pinned CPU buffers + copy stream с lookahead; побитово корректен, локально не быстрее из-за GPU-bound (см. §6); оставлен для T4-проверки;
  - синтетические данные/таблицы и helpers.
- `bench_v2_throughput.py` — реальный GPU sweep (batch 64…, AMP/fp32, QAT, EMA ablation, microbench, OOM/headroom, VRAM/RAM/tokens/s/CUDA time).
- `bench_v2_loader.py` — CPU builder, workers, pinned/pageable H2D, GPU e2e baseline vs pinned.
- `bench_v2_overheads.py` — validation, checkpoint, export замеры на production-функциях.
- `verify_v2_throughput.py` — loss/grad/optimizer-step/prefetch проверки (`verify_cpu.json`, `verify_gtx1650.json`).
- `estimate_eta.py` + `measurements/eta_gtx1650_estimates.json` — расчёт таблицы ETA.
- `measurements/gtx1650_bench.json`, `gtx1650_loader.json`, `gtx1650_loader_qat.json`, `gtx1650_overheads.json`, `gtx1650` verification JSON, `t4_pending.json`.
- `COLAB_T4_RECIPE.md`, `colab_t4_v2_bench.ipynb` — быстрый T4 recipe с тем же контрактом; **не запускался**.
- `README.md` — краткие команды.

## 9. Ограничения и честные пробелы

1. **T4 не измерена** — нет доступа/не запускалось в аккаунте; все T4 числа оставлены pending. AMP на T4 может быть быстрее fp32 (tensor cores), поэтому вывод об AMP сделан только для GTX 1650 cc 7.5 / текущего cu130 wheel.
2. **Shared GPU:** рабочий стол занимал 1.5–2 GiB VRAM, возможны фоновые колебания частот; поэтому в отчёте приведены median/mean, range и консервативный минимум, а B512 fp32/QAT помечены low headroom. OOM в финале не было; 768/1024 пропущены гейтом. В предварительном прогоне без гейта они исполнялись, но free VRAM падал до `92/0 MB` (WDDM shared memory) с падением throughput — поэтому в рекомендацию не входят и в финальный JSON не включены.
3. **Подготовка корпуса/словаря не измерялась**: реальный корпус не читался, Dot3 скачивание не трогали; `--prepare-only` старого тренера не запускался. Время подготовки нужно получить на G2/G3 bridge / первом Colab smoke.
4. **Валидация измерена с production AMP eval** (так зашито в `evaluate_model`), даже если локальный train будет fp32; при патче AMP-off для eval время может измениться — перемерить.
5. **Размер экспорта** с синтетическими словами не является релизным gzip-размером; время `0.55 s` отражает квантизацию/gzip-работу.
6. Никаких quality/sampling/vocab/architecture сокращений не делалось; `--resume` и старые чекпоинты не использовались. Реальный первый цикл должен применять lean loss/AMP-решение только после сверки с контрактом Savant bridge и T4 smoke.

## 10. Воспроизведение (кратко)

Нужен CUDA-PyTorch (локально использован изолированный cu130 target). Из корня репозитория:

```powershell
# пример для окружения, где CUDA-torch доступен в PYTHONPATH
python -B research/deepseek-v2-training-throughput/verify_v2_throughput.py --device cuda --json-out research/deepseek-v2-training-throughput/measurements/verify_gtx1650.json
python -B research/deepseek-v2-training-throughput/bench_v2_throughput.py --device cuda --json-out research/deepseek-v2-training-throughput/measurements/gtx1650_bench.json
python -B research/deepseek-v2-training-throughput/bench_v2_loader.py --device cuda --batch-sizes 64,128,256,512 --gpu-batch-size 256 --gpu-steps 8 --gpu-warmup 2 --json-out research/deepseek-v2-training-throughput/measurements/gtx1650_loader.json
python -B research/deepseek-v2-training-throughput/bench_v2_overheads.py --device cuda --batch-size 256 --val-steps 48 --json-out research/deepseek-v2-training-throughput/measurements/gtx1650_overheads.json
python -B research/deepseek-v2-training-throughput/estimate_eta.py
```

T4 — открыть `colab_t4_v2_bench.ipynb` (или команды из `COLAB_T4_RECIPE.md`); после smoke вернуть JSON и заполнить T4-строки отчёта.
