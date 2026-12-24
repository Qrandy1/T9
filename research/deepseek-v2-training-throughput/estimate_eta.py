#!/usr/bin/env python3
"""Compute GTX1650 ETA estimates from measured synthetic throughput.

Primary table uses conservative end-to-end valid-target rates:
  normal = min(standalone fp32 B256, e2e baseline_pageable fp32 B256)
  qat    = min(standalone QAT fp32 B256, e2e QAT B256)
Training ETA = epochs * N_valid * (0.85/r_normal + 0.15/r_qat) / 3600 hours.
Validation/checkpoint overheads come from measured synthetic overheads and the
production eval/save schedule (eval_every=2000, save_every=1000, end epoch).
T4 rates are intentionally not estimated (pending first Colab smoke).
"""

from __future__ import annotations

import argparse
import json
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))


def load(name):
    with open(os.path.join(HERE, 'measurements', name), encoding='utf-8') as f:
        return json.load(f)


def find_label(entries, label):
    for r in entries:
        if r.get('label') == label:
            return r
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--bench', default='gtx1650_bench.json')
    ap.add_argument('--loader', default='gtx1650_loader.json')
    ap.add_argument('--loader-qat', default='gtx1650_loader_qat.json')
    ap.add_argument('--overheads', default='gtx1650_overheads.json')
    ap.add_argument('--out', default='eta_gtx1650_estimates.json')
    args = ap.parse_args()
    bench = load(args.bench)
    loader = load(args.loader)
    loader_qat = load(args.loader_qat)
    overheads = load(args.overheads)

    r_fp32 = find_label(bench['results']['fp32_sweep'], 'fp32_b256')
    r_qat_fp32 = find_label(bench['results']['qat_sweep'], 'qat_fp32_b256')
    e2e_norm = loader['gpu_e2e']['baseline_pageable']
    e2e_qat = loader_qat['gpu_e2e']['baseline_pageable']
    r_normal_standalone = float(r_fp32['valid_targets_per_s'])
    r_qat_standalone = float(r_qat_fp32['valid_targets_per_s'])
    r_normal_e2e = float(e2e_norm['valid_targets_per_s'])
    r_qat_e2e = float(e2e_qat['valid_targets_per_s'])
    r_normal = min(r_normal_standalone, r_normal_e2e)
    r_qat = min(r_qat_standalone, r_qat_e2e)
    r_eff = 1.0 / (0.85 / r_normal + 0.15 / r_qat)
    valid_per_step = int(r_fp32['valid_targets_per_step'])
    eval_s = float(overheads['validation']['production_eval_event_raw_plus_ema_s'])
    last_save_s = float(overheads['checkpoint']['last_save_s'])
    best_save_s = float(overheads['checkpoint']['best_save_s'])
    export_s = float(overheads['export']['export_s'])
    notes = [
        'N is the number of optimizer non-padding valid target tokens per epoch; real corpus packed/lexical ratio must be measured in G2/G3/first smoke.',
        'Rates are conservative measured GTX1650 wall throughput (min of standalone and end-to-end for each phase).',
        'QAT is enabled for the final 15% of steps as in production train_neural_lm.py.',
        'Validation event time is measured at B=256 (48 fixed batches, k_global=1024, production autocast fp16 eval, raw+EMA).',
        'Checkpoint time uses local temp SSD measured last_ckpt (131.8 MB) and worst-case best_model save on every eval event; Google Drive may be slower.',
        'Preparation time is NOT measured (depends on G2 bridge / real corpus; Dot3 download ongoing); T4 throughput is NOT measured (pending first Colab smoke).',
        'Export measured 0.55 s on CPU for synthetic 60k vocab; real export size differs by words.',
    ]
    rows = []
    for n_m in (10, 30, 50, 100):
        n_tokens = n_m * 1_000_000
        steps_per_epoch = math.ceil(n_tokens / valid_per_step)
        for epochs in (1, 2, 3, 4):
            total_steps = steps_per_epoch * epochs
            eval_events = 0
            last_saves = 0
            step = 0
            for ep in range(1, epochs + 1):
                for _ in range(steps_per_epoch):
                    step += 1
                    if step % 2000 == 0 or step == total_steps:
                        eval_events += 1
                    if step % 1000 == 0 and step < total_steps:
                        last_saves += 1
                if step > 0 and step % 2000 != 0 and step != total_steps:
                    eval_events += 1
                last_saves += 1
            train_h = epochs * n_tokens / r_eff / 3600.0
            eval_h = eval_events * eval_s / 3600.0
            ckpt_h = (last_saves * last_save_s + eval_events * best_save_s) / 3600.0
            export_h = export_s / 3600.0
            total_h = train_h + eval_h + ckpt_h + export_h
            rows.append({
                'train_tokens_m': n_m,
                'epochs': epochs,
                'steps_per_epoch': steps_per_epoch,
                'total_steps': total_steps,
                'train_h': round(train_h, 4),
                'validation_events': eval_events,
                'validation_h': round(eval_h, 4),
                'last_ckpt_saves': last_saves,
                'checkpoint_h': round(ckpt_h, 4),
                'export_s': round(export_s, 3),
                'export_h': round(export_h, 5),
                'total_without_prep_h': round(total_h, 4),
                'prep_h': None,
                't4_h': None,
            })
    out = {
        'schema': 't9.v2-gtx1650-eta.v1',
        'source_measurements': [args.bench, args.loader, args.loader_qat, args.overheads],
        'recommended': {
            'device': 'GTX1650 4GB (current shared desktop)',
            'batch_size': 256,
            'grad_accum_steps': 1,
            'effective_batch': 256,
            'precision': 'fp32 (AMP off; measured 3.26x faster than fp16 autocast on this GTX1650)',
            'loss': 'experimental lean loss',
            'workers': 0,
            'prefetch': 'production iter_prefetched thread (CPU builder 2.2ms << GPU 102ms)',
            'vram_reserve_mb': 500,
            'peak_reserved_mb': r_fp32['peak_reserved_mb'],
            'free_after_mb': r_fp32['free_vram_after_mb'],
            'qat_peak_reserved_mb': r_qat_fp32['peak_reserved_mb'],
            'qat_free_after_mb': r_qat_fp32['free_vram_after_mb'],
            'normal_valid_targets_per_s': r_normal,
            'qat_valid_targets_per_s': r_qat,
            'effective_valid_targets_per_s': round(r_eff, 1),
            'standalone_fp32_b256_valid_per_s': r_normal_standalone,
            'e2e_fp32_b256_valid_per_s': r_normal_e2e,
            'standalone_qat_fp32_b256_valid_per_s': r_qat_standalone,
            'e2e_qat_fp32_b256_valid_per_s': r_qat_e2e,
        },
        'formula': 'T_train_h = epochs * N_valid * (0.85/r_normal + 0.15/r_qat) / 3600; validation/checkpoint schedule simulated as production',
        'overheads': {
            'eval_event_s': eval_s,
            'last_ckpt_save_s': last_save_s,
            'last_ckpt_bytes': overheads['checkpoint']['last_ckpt_bytes'],
            'best_model_save_s': best_save_s,
            'best_model_bytes': overheads['checkpoint']['best_model_bytes'],
            'export_s': export_s,
            'prep_s': None,
            't4_measured': False,
        },
        'rows': rows,
        'notes': notes,
    }
    p = os.path.join(HERE, 'measurements', args.out)
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
    print(json.dumps(out['recommended'], indent=2))
    print(f"r_eff={r_eff:.1f} valid targets/s; wrote {p}")
    print('| N M | ep | steps/ep | train h | val events | val h | ckpt saves | ckpt h | export s | total h (no prep) |')
    print('|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
    for r in rows:
        print(f"| {r['train_tokens_m']} | {r['epochs']} | {r['steps_per_epoch']} | {r['train_h']:.3f} | "
              f"{r['validation_events']} | {r['validation_h']:.3f} | {r['last_ckpt_saves']} | "
              f"{r['checkpoint_h']:.3f} | {r['export_s']:.2f} | {r['total_without_prep_h']:.3f} |")


if __name__ == '__main__':
    main()
