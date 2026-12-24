# Быстрый Colab T4 recipe: синтетический benchmark Neural V2

**Статус:** recipe подготовлен и проверен локально по коду/JSON, но **не запускался** в аккаунте пользователя. T4-числа отсутствуют и должны быть получены первым Colab smoke; не подставлять оценочные значения вместо измерений.

Тот же контракт, что в `REPORT.md`:
- реальная модель и loss из `scripts/train_neural_lm.py` (V2: 4×128, FFN 512, 4 головы, topic 128, vocab 60 000, seq 32);
- `K_GLOBAL=2048`, 32 hard-prefix negatives, label smoothing 0.01, EMA 0.999, AMP/GradScaler, AdamW, QAT int8-STE отдельным sweep;
- только синтетические тензоры: без старых весов, без реального корпуса, без чекпоинтов и без `--resume`; запись только в `research/.../measurements/` (и временный `/tmp` для checkpoint-overhead probe, удаляется скриптом).

## Вариант 1: notebook (рекомендуется)

Открыть `colab_t4_v2_bench.ipynb` в Colab, выбрать `Runtime → Change runtime type → T4 GPU`, выполнить ячейки сверху вниз. Notebook:
1. проверит T4 и `torch.cuda.is_available()`;
2. склонирует ветку `research/deepseek-v2-training-throughput` в `/content/t9-v2-throughput`;
3. запустит `verify_v2_throughput.py` и быстрый `bench_v2_throughput.py` (batch 64…2048, AMP и fp32, QAT AMP/fp32, OOM/headroom-safe);
4. выберет лучший безопасный normal-конфиг среди `meets_reserve=True`;
5. измерит loader/pinned prefetch, QAT e2e, validation/export/checkpoint overhead и посчитает T4 ETA.

## Вариант 2: команды вручную (тот же запуск)

```bash
!nvidia-smi
import torch; print(torch.__version__, torch.cuda.get_device_name(0))
!git clone --depth 1 --branch research/deepseek-v2-training-throughput \
  https://github.com/Qrandy1/T9.git /content/t9-v2-throughput
cd /content/t9-v2-throughput
export PYTHONPATH=/content/t9-v2-throughput/research/deepseek-v2-training-throughput

python -u research/deepseek-v2-training-throughput/verify_v2_throughput.py \
  --device cuda --json-out research/deepseek-v2-training-throughput/measurements/t4_verify.json

python -u research/deepseek-v2-training-throughput/bench_v2_throughput.py \
  --device cuda \
  --batch-sizes 64,128,256,512,768,1024,1536,2048 \
  --baseline-sizes 64,128,256,512 \
  --fp32-sizes 128,256,512,1024 \
  --qat-sizes 128,256,512,1024 \
  --qat-precisions amp,fp32 \
  --compare-sizes 256 \
  --steps 8 --warmup 2 \
  --qat-steps 6 --qat-warmup 2 \
  --compare-steps 6 --compare-warmup 2 \
  --reserve-mb 1000 \
  --json-out research/deepseek-v2-training-throughput/measurements/t4_bench.json
```

Далее выбрать `BEST SAFE NORMAL` из `t4_bench.json` (или из вывода notebook): учитывать `status=ok`, `meets_reserve=true`, `valid_targets_per_s`. Затем подставить `<B>` и флаг `--gpu-amp` (если лучшим оказался AMP; иначе без него) в:

```bash
python -u research/deepseek-v2-training-throughput/bench_v2_loader.py \
  --device cuda --batch-sizes 128,256,512 \
  --gpu-batch-size <B> --gpu-steps 8 --gpu-warmup 2 [--gpu-amp] \
  --json-out research/deepseek-v2-training-throughput/measurements/t4_loader.json

python -u research/deepseek-v2-training-throughput/bench_v2_loader.py \
  --device cuda --batch-sizes <B> --no-workers --gpu-qat \
  --gpu-batch-size <B> --gpu-steps 8 --gpu-warmup 2 [--gpu-amp] \
  --json-out research/deepseek-v2-training-throughput/measurements/t4_loader_qat.json

python -u research/deepseek-v2-training-throughput/bench_v2_overheads.py \
  --device cuda --batch-size <B> --val-steps 48 \
  --json-out research/deepseek-v2-training-throughput/measurements/t4_overheads.json
```

## Что вернуть в ветку

Скачать/перенести из `research/deepseek-v2-training-throughput/measurements/`:
`t4_verify.json`, `t4_bench.json`, `t4_loader.json`, `t4_loader_qat.json`,
`t4_overheads.json`, `t4_rates.json`, `t4_best_normal.json` (notebook создаёт
`t4_rates.json` и `t4_best_normal.json`; при ручном запуске достаточно первых
пяти, ставки/ETA считаются по ним).

После первого T4 smoke:
- заменить/дополнить T4-строки в `REPORT.md` фактическими числами (не смешивать с GTX1650);
- пересчитать ETA по формуле `T = epochs * N / rate` с фактическими T4 `valid_targets_per_s` обычной и QAT-фазы;
- проверить `meets_reserve` (на T4 зарезервировано 1000 MB) и при необходимости уменьшить batch/включить gradient accumulation;
- не коммитить веса/чекпоинты/реальные корпуса и не менять production-код в этой ветке.
