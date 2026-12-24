# Neural V2 training-throughput research (G4/E4)

Синтетический стенд реального шага `scripts/train_neural_lm.py` V2 (4×128, FFN 512, vocab 60k, seq 32, sampled softmax K=2048, QAT/EMA). Без старых весов, без реального корпуса, без `--resume`. Production-код не изменяется.

- `REPORT.md` — полный отчёт: измерения GTX 1650, AMP/fp32/QAT/EMA, lean loss, loader/pinned, проверки, overheads, рекомендации и ETA 10/30/50/100M × 1–4 эпохи.
- `COLAB_T4_RECIPE.md`, `colab_t4_v2_bench.ipynb` — быстрый T4 recipe (не запускался; T4 pending).
- `experimental_v2_throughput.py` — экспериментальный модуль: `compute_dual_loss_lean`, `PinnedPrefetchLoader`, синтетические данные/таблицы.
- `verify_v2_throughput.py` — численная близость loss/grad, optimizer step, побитовая эквивалентность prefetch.
- `bench_v2_throughput.py` — GPU sweep batch/AMP/fp32/QAT/EMA с OOM/headroom-учётом.
- `bench_v2_loader.py` — CPU builder/workers/H2D/e2e baseline vs pinned.
- `bench_v2_overheads.py` — validation/export/checkpoint overhead.
- `estimate_eta.py` — расчёт таблицы ETA из JSON (`measurements/eta_gtx1650_estimates.json`).
- `measurements/` — сырые JSON-измерения; `t4_pending.json` — честный статус T4.

## Локальная рекомендация (GTX 1650 4 GB, текущий рабочий стол)

`batch=256`, `grad_accum=1`, lean loss, **fp32 (AMP off)**, EMA on, QAT on последних 15% (fp32 B256), workers=0 / production `iter_prefetched`, резерв VRAM ≥500 MB. Ожидаемо ~`63k valid targets/s` e2e; см. §7 `REPORT.md`.

## Быстрый запуск (нужен CUDA-PyTorch)

```powershell
python -B research/deepseek-v2-training-throughput/verify_v2_throughput.py --device cuda --json-out research/deepseek-v2-training-throughput/measurements/verify_gtx1650.json
python -B research/deepseek-v2-training-throughput/bench_v2_throughput.py --device cuda --json-out research/deepseek-v2-training-throughput/measurements/gtx1650_bench.json
python -B research/deepseek-v2-training-throughput/bench_v2_loader.py --device cuda --batch-sizes 64,128,256,512 --gpu-batch-size 256 --gpu-steps 8 --gpu-warmup 2 --json-out research/deepseek-v2-training-throughput/measurements/gtx1650_loader.json
python -B research/deepseek-v2-training-throughput/bench_v2_overheads.py --device cuda --batch-size 256 --val-steps 48 --json-out research/deepseek-v2-training-throughput/measurements/gtx1650_overheads.json
python -B research/deepseek-v2-training-throughput/estimate_eta.py
```

Локально в этой задаче использовался изолированный cu130 torch в `%TEMP%\opencode\t9_torch_cu130` через `PYTHONPATH`; в репозиторий он не входит.
