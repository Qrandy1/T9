#!/usr/bin/env python3
"""Synthetic data-loader / pinned-prefetch benchmark for Neural V2.

Measures:
  * CPU cost of production DocumentChunkSampler.make_batch / iter_prefetched
    and ChunkBatchDataset + DataLoader(num_workers=2) on a RAM-only synthetic
    document corpus (no disk corpus, no real text);
  * pageable vs pinned H2D transfer cost for the real batch shapes;
  * end-to-end GPU step throughput using the production path (numpy +
    torch.from_numpy(...).to(device, non_blocking=True)) vs the experimental
    PinnedPrefetchLoader (worker thread + pinned buffers + copy stream).
"""

from __future__ import annotations

import argparse
import gc
import json
import os
import statistics
import sys
import time

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import experimental_v2_throughput as ex  # noqa: E402
import bench_v2_throughput as bench  # noqa: E402

prod = ex.bind_production_constants()


def parse_sizes(s):
    return [int(x.strip()) for x in str(s).split(',') if x.strip()]


def timed_consume(fn, warm, count):
    for _ in range(warm):
        fn()
    times = []
    for _ in range(count):
        t0 = time.perf_counter()
        fn()
        times.append((time.perf_counter() - t0) * 1000.0)
    return times


def make_loader_corpus(vocab_size, n_docs=2500, doc_len=180, seed=991):
    c = ex.make_synthetic_sampler_corpus(vocab_size, n_docs=n_docs, doc_len=doc_len, seed=seed)
    return c


def loader_cpu_benchmark(device, batch_sizes, warm=2, count=8, include_workers=True,
                         n_docs=2500):
    corpus = make_loader_corpus(prod.TOTAL_VOCAB, n_docs=n_docs)
    sampler = prod.DocumentChunkSampler(
        corpus['tokens'], corpus['doc_starts'], corpus['doc_langs'], corpus['content_mask'],
        seq_len=prod.SEQ_LEN,
    )
    perm = np.random.default_rng(123).permutation(sampler.num_chunks).astype(np.int64)
    out = {
        'corpus': {
            'tokens': int(len(corpus['tokens'])),
            'docs': int(len(corpus['doc_langs'])),
            'chunks': int(sampler.num_chunks),
            'ram_only': True,
        },
        'cpu_batch_ms': {},
        'h2d': {},
    }
    for B in batch_sizes:
        nb = len(perm) // B
        if nb < warm + count:
            continue
        seam = prod.DeriveBatchSeed if hasattr(prod, 'DeriveBatchSeed') else None
        def mk_seq(i):
            bseed = prod.derive_batch_seed(1000, 1, i)
            return sampler.make_batch(
                perm[i * B:(i + 1) * B], topic_keep_prob=0.55,
                topic_mode='causal_left', batch_seed=bseed,
            )
        counter = {'i': 0}
        def seq_one():
            mk_seq(counter['i'] % nb)
            counter['i'] += 1
        seq_ms = timed_consume(seq_one, warm, count)

        # Production num_workers=0 path: background thread in iter_prefetched.
        def run_prefetched_iter():
            it = sampler.iter_prefetched(
                perm, B, topic_keep_prob=0.55, topic_mode='causal_left',
                epoch=1, skip_steps=0, base_seed=1000,
            )
            try:
                for _ in range(warm + count):
                    next(it)
            finally:
                it.close()
        t0 = time.perf_counter()
        run_prefetched_iter()
        prefetched_ms_per_batch = (time.perf_counter() - t0) * 1000.0 / (warm + count)

        rec = {
            'sequential_batch_ms': round(statistics.fmean(seq_ms), 3),
            'sequential_median_ms': round(statistics.median(seq_ms), 3),
            'iter_prefetched_avg_ms': round(prefetched_ms_per_batch, 3),
            'nominal_tokens_per_s_builder': round(B * prod.SEQ_LEN * 1000.0 / statistics.median(seq_ms), 1),
        }

        if include_workers:
            try:
                from torch.utils.data import DataLoader
                ds = prod.ChunkBatchDataset(
                    corpus['tokens'], corpus['doc_starts'], corpus['doc_langs'],
                    corpus['content_mask'], perm, B, seq_len=prod.SEQ_LEN,
                    topic_keep_prob=0.55, topic_mode='causal_left', epoch=1,
                    skip_steps=0, seed=1000,
                )
                dl = DataLoader(ds, batch_size=None, num_workers=2, pin_memory=False,
                                prefetch_factor=2, persistent_workers=False)
                it = iter(dl)
                # First batch includes worker spawn/import (warmup).
                for _ in range(warm):
                    next(it)
                ts = []
                for _ in range(count):
                    t0 = time.perf_counter()
                    next(it)
                    ts.append((time.perf_counter() - t0) * 1000.0)
                # DataLoader workers may prefetch in background; download total
                # elapsed is dominated by consumption after warmup.
                rec['dataloader_workers2_ms'] = round(statistics.fmean(ts), 3)
                rec['dataloader_workers2_median_ms'] = round(statistics.median(ts), 3)
                del it, dl, ds
            except Exception as exc:
                rec['dataloader_workers2_error'] = f'{type(exc).__name__}: {exc}'
        out['cpu_batch_ms'][str(B)] = rec

    return out, corpus, sampler, perm


def h2d_benchmark(device, corpus, sampler, perm, batch_sizes):
    out = {}
    if device.type != 'cuda':
        return out
    for B in batch_sizes:
        if len(perm) < B:
            continue
        bseed = prod.derive_batch_seed(1000, 1, 0)
        x_np, y_np, t_np, tm_np = sampler.make_batch(
            perm[:B], topic_keep_prob=0.55, topic_mode='causal_left', batch_seed=bseed)
        x_cpu = torch.from_numpy(x_np); y_cpu = torch.from_numpy(y_np)
        t_cpu = torch.from_numpy(t_np); tm_cpu = torch.from_numpy(tm_np)
        x_pin = x_cpu.pin_memory(); y_pin = y_cpu.pin_memory()
        t_pin = t_cpu.pin_memory(); tm_pin = tm_cpu.pin_memory()
        xd = torch.empty_like(x_cpu, device=device); yd = torch.empty_like(y_cpu, device=device)
        td = torch.empty_like(t_cpu, device=device); tmd = torch.empty_like(tm_cpu, device=device)
        def pageable_copy():
            _ = x_cpu.to(device, non_blocking=True); _ = y_cpu.to(device, non_blocking=True)
            _ = t_cpu.to(device, non_blocking=True); _ = tm_cpu.to(device, non_blocking=True)
        def pinned_copy():
            xd.copy_(x_pin, non_blocking=True); yd.copy_(y_pin, non_blocking=True)
            td.copy_(t_pin, non_blocking=True); tmd.copy_(tm_pin, non_blocking=True)
        def measure(fn, iters=50, warm=5):
            for _ in range(warm):
                fn()
            torch.cuda.synchronize()
            t0 = time.perf_counter()
            for _ in range(iters):
                fn()
            torch.cuda.synchronize()
            return (time.perf_counter() - t0) * 1000.0 / iters
        out[str(B)] = {
            'pageable_h2d_ms': round(measure(pageable_copy), 4),
            'pinned_async_h2d_ms': round(measure(pinned_copy), 4),
            'bytes_per_batch': int(sum(t.numel() * t.element_size()
                                       for t in (x_cpu, y_cpu, t_cpu, tm_cpu))),
        }
    return out


def gpu_e2e_benchmark(device, corpus, sampler, perm, batch_size, steps=8, warm=2,
                      amp=False, qat=False, seed=1234):
    out = {}
    nb = len(perm) // batch_size
    if nb < warm + 2:
        raise RuntimeError(f'Not enough synthetic chunks ({nb}) for batch {batch_size}')
    steps = min(steps, nb - warm)
    tables = ex.build_synthetic_tables(prod.TOTAL_VOCAB, seed=seed, device=device)

    for mode in ('baseline_pageable', 'pinned_prefetch'):
        torch.manual_seed(seed); np.random.seed(seed)
        if device.type == 'cuda':
            torch.cuda.manual_seed_all(seed)
            torch.cuda.empty_cache()
        state = bench.build_state(
            batch_size, device, tables, qat=qat, ema=True, amp=amp,
            loss_name='lean', k_global=2048, ema_decay=0.999, seed=seed,
        )
        mode_perm = perm[:nb * batch_size].copy()
        waits = []
        losses = []
        loader = None
        it = None
        try:
            if mode == 'baseline_pageable':
                it = sampler.iter_prefetched(
                    mode_perm, batch_size, topic_keep_prob=0.55, topic_mode='causal_left',
                    epoch=1, skip_steps=0, base_seed=1000,
                )
            else:
                loader = ex.PinnedPrefetchLoader(
                    sampler, mode_perm, batch_size, device=device,
                    topic_keep_prob=0.55, topic_mode='causal_left',
                    epoch=1, skip_steps=0, base_seed=1000, num_slots=3,
                )
                it = iter(loader)

            def fetch():
                t0 = time.perf_counter()
                b = next(it)
                w_ms = (time.perf_counter() - t0) * 1000.0
                if mode == 'baseline_pageable':
                    x_np, y_np, t_np, tm_np = b
                    b = (
                        torch.from_numpy(x_np).to(device, non_blocking=True),
                        torch.from_numpy(y_np).to(device, non_blocking=True),
                        torch.from_numpy(t_np).to(device, non_blocking=True),
                        torch.from_numpy(tm_np).to(device, non_blocking=True),
                    )
                return b, w_ms

            # Warmup consumes the same first batches from both iterators.
            for i in range(warm):
                b, _ = fetch()
                state['batch'] = b
                bench.run_step(state, i)
            if device.type == 'cuda':
                torch.cuda.synchronize()
            t0 = time.perf_counter()
            for i in range(steps):
                b, w = fetch()
                waits.append(w)
                state['batch'] = b
                loss = bench.run_step(state, warm + i)
                losses.append(loss[0])
            if device.type == 'cuda':
                torch.cuda.synchronize()
            wall = (time.perf_counter() - t0)
        finally:
            if it is not None:
                try:
                    it.close()
                except Exception:
                    pass
            if loader is not None:
                loader.close()
        total_valid = state['valid_per_step'] * steps
        out[mode] = {
            'batch_size': int(batch_size),
            'amp': bool(amp),
            'qat': bool(qat),
            'steps': int(steps),
            'warmup': int(warm),
            'batch_wait_ms_mean': round(statistics.fmean(waits), 4) if waits else None,
            'wall_ms_per_step_mean': round(wall * 1000.0 / steps, 3),
            'nominal_tokens_per_s': round(batch_size * prod.SEQ_LEN * steps / wall, 1),
            'valid_targets_per_s': round(total_valid / wall, 1),
            'peak_allocated_mb': (
                round(torch.cuda.max_memory_allocated(device) / (1024.0 * 1024.0), 2)
                if device.type == 'cuda' else None
            ),
            'peak_reserved_mb': (
                round(torch.cuda.max_memory_reserved(device) / (1024.0 * 1024.0), 2)
                if device.type == 'cuda' else None
            ),
            'loss_last': round(losses[-1], 5) if losses else None,
        }
        state = None
        gc.collect()
        if device.type == 'cuda':
            torch.cuda.empty_cache()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--device', default='auto', choices=['auto', 'cpu', 'cuda'])
    ap.add_argument('--batch-sizes', default='64,128,256,512')
    ap.add_argument('--cpu-only', action='store_true')
    ap.add_argument('--include-workers', action='store_true', default=True)
    ap.add_argument('--no-workers', dest='include_workers', action='store_false')
    ap.add_argument('--gpu-batch-size', type=int, default=256)
    ap.add_argument('--gpu-steps', type=int, default=8)
    ap.add_argument('--gpu-warmup', type=int, default=2)
    ap.add_argument('--gpu-amp', action='store_true', help='Use AMP for GPU e2e (default fp32 on GTX1650)')
    ap.add_argument('--gpu-qat', action='store_true', help='Enable QAT during GPU e2e step')
    ap.add_argument('--json-out', default='')
    args = ap.parse_args()
    if args.device == 'auto':
        device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    else:
        device = torch.device(args.device)
    batch_sizes = parse_sizes(args.batch_sizes)
    t0 = time.time()
    results = {
        'schema': 't9.v2-loader-bench.v1',
        'created_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'device': str(device),
        'torch': torch.__version__,
        'cpu_batch_ms': {},
        'h2d': {},
        'gpu_e2e': {},
    }
    cpu_res, corpus, sampler, perm = loader_cpu_benchmark(
        device, batch_sizes, include_workers=args.include_workers,
        n_docs=(2500 if args.gpu_batch_size <= 512 else 6000))
    results['cpu_batch_ms'] = cpu_res['cpu_batch_ms']
    results['corpus'] = cpu_res['corpus']
    print('=== CPU batch builder (synthetic RAM corpus) ===', flush=True)
    for B, rec in results['cpu_batch_ms'].items():
        print(f"  B={B}: seq={rec['sequential_median_ms']}ms "
              f"iter_prefetched={rec['iter_prefetched_avg_ms']}ms "
              f"builder={rec['nominal_tokens_per_s_builder']:,} tok/s "
              f"workers2={rec.get('dataloader_workers2_ms', rec.get('dataloader_workers2_error'))}",
              flush=True)
    if device.type == 'cuda' and not args.cpu_only:
        results['h2d'] = h2d_benchmark(device, corpus, sampler, perm, batch_sizes)
        print('=== H2D transfer ===', flush=True)
        for B, rec in results['h2d'].items():
            print(f"  B={B}: pageable={rec['pageable_h2d_ms']}ms "
                  f"pinned_async={rec['pinned_async_h2d_ms']}ms "
                  f"bytes={rec['bytes_per_batch']}", flush=True)
        print(f'=== GPU e2e batch={args.gpu_batch_size} amp={args.gpu_amp} qat={args.gpu_qat} ===', flush=True)
        results['gpu_e2e'] = gpu_e2e_benchmark(
            device, corpus, sampler, perm, args.gpu_batch_size,
            steps=args.gpu_steps, warm=args.gpu_warmup, amp=args.gpu_amp, qat=args.gpu_qat,
        )
        for mode, rec in results['gpu_e2e'].items():
            print(f"  {mode}: {json.dumps(rec)}", flush=True)
    results['elapsed_s'] = round(time.time() - t0, 2)
    print(f'Done in {results["elapsed_s"]}s', flush=True)
    if args.json_out:
        p = os.path.abspath(args.json_out)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'w', encoding='utf-8') as f:
            json.dump(results, f, ensure_ascii=False, indent=2)
        print(f'Wrote {p}', flush=True)


if __name__ == '__main__':
    main()
