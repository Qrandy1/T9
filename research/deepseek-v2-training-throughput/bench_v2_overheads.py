#!/usr/bin/env python3
"""Synthetic measurements of validation, export and checkpoint overhead.

Uses the production functions (evaluate_model, _save_training_ckpt,
export_neural_lm) on synthetic state/batches/words; no real corpus, no old
weights, no checkpoint resume. All temporary files go to an OS temp directory
and are removed afterwards.
"""

from __future__ import annotations

import argparse
import gc
import json
import os
import shutil
import sys
import tempfile
import time

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import experimental_v2_throughput as ex  # noqa: E402
import bench_v2_throughput as bench  # noqa: E402

prod = ex.bind_production_constants()
MB = 1024.0 * 1024.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--device', default='auto', choices=['auto', 'cpu', 'cuda'])
    ap.add_argument('--batch-size', type=int, default=256)
    ap.add_argument('--val-steps', type=int, default=48)
    ap.add_argument('--json-out', default='')
    ap.add_argument('--temp-dir', default='C:/Users/Aynar/AppData/Local/Temp/opencode')
    args = ap.parse_args()
    if args.device == 'auto':
        device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    else:
        device = torch.device(args.device)
    seed = 1234
    tables = ex.build_synthetic_tables(prod.TOTAL_VOCAB, seed=seed, device=device)
    state = bench.build_state(
        args.batch_size, device, tables, qat=False, ema=True, amp=False,
        loss_name='lean', k_global=2048, ema_decay=0.999, seed=seed,
    )
    model = state['model']
    optimizer = state['optimizer']
    ema = state['ema']
    scaler = state['scaler']
    results = {
        'schema': 't9.v2-overheads.v1',
        'device': str(device),
        'torch': torch.__version__,
        'cuda': torch.version.cuda,
        'gpu': torch.cuda.get_device_name(0) if device.type == 'cuda' else None,
    }
    # Initialize optimizer state (as after one real step).
    bench.run_step(state, 0)
    if device.type == 'cuda':
        torch.cuda.synchronize()

    # --- validation (production evaluate_model: autocast fp16 on cuda, k=1024) ---
    val_batches = []
    rng = np.random.default_rng(202601)
    for i in range(args.val_steps):
        val_batches.append(ex.make_synthetic_batch_np(
            args.batch_size, prod.SEQ_LEN, prod.TOTAL_VOCAB, max_topic=8, seed=900000 + i))
    cos, sin = state['cos'], state['sin']
    mask_full = state['mask_full']
    p2_counts = tables['p2_exact_counts'].long().to(device)
    if device.type == 'cuda':
        torch.cuda.synchronize()
    t0 = time.perf_counter()
    ev = prod.evaluate_model(
        model, None, None, tables['proposal_cdf'], tables['log_q_prob'],
        tables['p1'], tables['p2'], tables['p3'], tables['p4'],
        cos, sin, mask_full, device, batch_size=args.batch_size,
        k_global=1024, fixed_val_batches=val_batches,
        p2_exact_counts_gpu=p2_counts,
    )
    if device.type == 'cuda':
        torch.cuda.synchronize()
    eval_s = time.perf_counter() - t0
    t0 = time.perf_counter()
    backup = ema.swap_in(model)
    if device.type == 'cuda':
        torch.cuda.synchronize()
    swap_in_s = time.perf_counter() - t0
    t0 = time.perf_counter()
    ema.restore(model, backup)
    if device.type == 'cuda':
        torch.cuda.synchronize()
    restore_s = time.perf_counter() - t0
    eval_event_s = eval_s * 2.0 + swap_in_s + restore_s
    results['validation'] = {
        'batches': len(val_batches),
        'batch_size': args.batch_size,
        'k_global_eval': 1024,
        'eval_one_model_s': round(eval_s, 4),
        'ema_swap_in_s': round(swap_in_s, 4),
        'ema_restore_s': round(restore_s, 4),
        'production_eval_event_raw_plus_ema_s': round(eval_event_s, 4),
        'summary': ev,
        'contains_fixed_val_batches_generation': False,
        'note': 'fixed_val_batches pre-built; production additionally runs raw+EMA per event',
    }
    print(f"validation: one_model={eval_s:.3f}s raw+EMA_event={eval_event_s:.3f}s", flush=True)

    # --- checkpoint save/load (production _save_training_ckpt payload) ---
    tmp_root = tempfile.mkdtemp(prefix='t9_v2_overhead_', dir=args.temp_dir if os.path.isdir(args.temp_dir) else None)
    try:
        arch_meta = {
            'vocab_size': prod.TOTAL_VOCAB, 'dim': prod.DIM, 'ffn_dim': prod.FFN_DIM,
            'num_layers': prod.NUM_LAYERS, 'num_heads': prod.NUM_HEADS,
            'topic_hidden_dim': prod.TOPIC_HIDDEN_DIM,
        }
        ckpt_dir = os.path.join(tmp_root, 'ckpt')
        os.makedirs(ckpt_dir, exist_ok=True)
        if device.type == 'cuda':
            torch.cuda.synchronize()
        t0 = time.perf_counter()
        prod._save_training_ckpt(
            ckpt_dir, model, ema, optimizer, scaler, epoch=1, epoch_step=1,
            global_step=1, qat_enabled=False, best_val_p2=-1.0, arch_meta=arch_meta,
            inputs_manifest_hash='synthetic', vocab_order_hash='synthetic',
        )
        if device.type == 'cuda':
            torch.cuda.synchronize()
        save_s = time.perf_counter() - t0
        last_path = os.path.join(ckpt_dir, 'last_ckpt.pt')
        last_bytes = os.path.getsize(last_path)
        t0 = time.perf_counter()
        loaded = torch.load(last_path, map_location='cpu', weights_only=False)
        load_cpu_s = time.perf_counter() - t0
        del loaded
        # best_model.pt shape: protocol fields + cpu state_dict + metrics
        best_payload = {
            'protocol_version': prod.PROTOCOL_VERSION,
            'inputs_manifest_hash': 'synthetic',
            'vocab_order_sha256': 'synthetic',
            'arch': arch_meta,
            'state_dict': {k: v.detach().cpu().clone() for k, v in model.state_dict().items()},
            'val_p2_top1': 0.0, 'val_p2_exact_top1': 0.0,
            'val_p2_fallback_ratio': 0.0, 'val_global': 0.0, 'val_prefix': 0.0,
            'source': 'synthetic', 'epoch': 1, 'step': 1,
        }
        best_path = os.path.join(ckpt_dir, 'best_model.pt')
        t0 = time.perf_counter()
        prod.atomic_torch_save(best_payload, best_path)
        best_save_s = time.perf_counter() - t0
        best_bytes = os.path.getsize(best_path)
        results['checkpoint'] = {
            'last_ckpt_bytes': last_bytes,
            'last_ckpt_mb': round(last_bytes / MB, 2),
            'last_save_s': round(save_s, 4),
            'last_load_cpu_s': round(load_cpu_s, 4),
            'best_model_bytes': best_bytes,
            'best_model_mb': round(best_bytes / MB, 2),
            'best_save_s': round(best_save_s, 4),
            'temp_fs': 'local_windows_temp',
            'note': 'Colab Google Drive writes are usually slower; measure on first T4 smoke',
        }
        print(f"checkpoint: last={last_bytes/MB:.1f}MB save={save_s:.3f}s load_cpu={load_cpu_s:.3f}s "
              f"best={best_bytes/MB:.1f}MB save={best_save_s:.3f}s", flush=True)

        # --- export (synthetic words; quantization/gzip CPU cost; size not real vocab) ---
        words = list(prod.SPECIAL_TOKENS) + [f'ru{i}' for i in range(38000)] + [f'en{i}' for i in range(21995)]
        assert len(words) == prod.TOTAL_VOCAB
        out_path = os.path.join(tmp_root, 'synthetic_neural_lm.bin.gz')
        model.set_qat(False)
        if device.type == 'cuda':
            torch.cuda.synchronize()
        t0 = time.perf_counter()
        prod.export_neural_lm(model, words, 38000, 21995, out_path, parity_out=None)
        if device.type == 'cuda':
            torch.cuda.synchronize()
        export_s = time.perf_counter() - t0
        gz_bytes = os.path.getsize(out_path)
        results['export'] = {
            'export_s': round(export_s, 4),
            'gzip_bytes_synthetic_words': gz_bytes,
            'gzip_mb_synthetic_words': round(gz_bytes / MB, 2),
            'note': 'synthetic word strings compress differently from the real 60k vocabulary; time is representative of quantization/gzip work, size is not a release-size claim',
        }
        print(f"export: {export_s:.3f}s gz={gz_bytes/MB:.2f}MB (synthetic words)", flush=True)
    finally:
        shutil.rmtree(tmp_root, ignore_errors=True)
    results['temp_cleaned'] = not os.path.exists(tmp_root)
    if args.json_out:
        p = os.path.abspath(args.json_out)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'w', encoding='utf-8') as f:
            json.dump(results, f, ensure_ascii=False, indent=2)
        print(f'Wrote {p}', flush=True)
    state = None
    gc.collect()
    if device.type == 'cuda':
        torch.cuda.empty_cache()


if __name__ == '__main__':
    main()
