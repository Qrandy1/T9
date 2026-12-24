#!/usr/bin/env python3
"""Synthetic throughput benchmark of the real Neural V2 training step.

No old weights, no real corpus, no checkpoints/resume. Imports the production
model/loss/EMA definitions and benchmarks real forward/backward/AdamW steps on
synthetic tensors shaped/coded exactly like the trainer:

  T9NeuralReranker(vocab=60000, dim=128, layers=4, heads=4, ffn=512,
                   topic_hidden=128), seq_len=32, k_global=2048,
  unbiased sampled softmax + 32 hard prefix negatives, fp16 AMP + GradScaler,
  clip_grad_norm 1.5, AdamW(lr=3e-3, betas=(0.9,0.98), wd=0.015/0),
  EMA(decay=0.999) when enabled, QAT int8-STE when enabled.

Records peak VRAM, wall/CUDA step times, nominal and valid-target tokens/s,
OOM/skipped statuses, and AMP/EMA/QAT ablations.
"""

from __future__ import annotations

import argparse
import gc
import json
import math
import os
import platform
import statistics
import subprocess
import sys
import time
import traceback

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import experimental_v2_throughput as ex  # noqa: E402

prod = ex.bind_production_constants()
MB = 1024.0 * 1024.0


def parse_sizes(s: str):
    return [int(x.strip()) for x in str(s).split(',') if x.strip()]


def pct(values, q):
    if not values:
        return None
    xs = sorted(values)
    idx = min(len(xs) - 1, max(0, int(round(q * (len(xs) - 1)))))
    return round(xs[idx], 4)


def summary_ms(values):
    if not values:
        return {}
    return {
        'mean': round(statistics.fmean(values), 4),
        'median': round(statistics.median(values), 4),
        'min': round(min(values), 4),
        'p90': pct(values, 0.90),
        'max': round(max(values), 4),
    }


def nvidia_smi_info():
    try:
        cp = subprocess.run(
            ['nvidia-smi', '--query-gpu=name,driver_version,memory.total,memory.used,memory.free',
             '--format=csv,noheader,nounits'],
            capture_output=True, text=True, timeout=10,
        )
        if cp.returncode == 0:
            return cp.stdout.strip().splitlines()
    except Exception:
        pass
    return []


def build_state(batch_size, device, tables, *, qat, ema, amp, loss_name,
                k_global, ema_decay, seed):
    torch.manual_seed(seed)
    np.random.seed(seed)
    if device.type == 'cuda':
        torch.cuda.manual_seed_all(seed)
    model = prod.T9NeuralReranker(
        vocab_size=prod.TOTAL_VOCAB,
        dim=prod.DIM,
        ffn_dim=prod.FFN_DIM,
        num_layers=prod.NUM_LAYERS,
        num_heads=prod.NUM_HEADS,
        topic_hidden_dim=prod.TOPIC_HIDDEN_DIM,
    ).to(device)
    with torch.no_grad():
        model.vocab_bias.copy_(tables['init_bias'])
    model.set_qat(bool(qat))
    model.train()
    optimizer = ex.make_optimizer(model, lr=3e-3)
    ema_obj = ex.make_ema(model, ema_decay) if ema else None
    scaler = torch.amp.GradScaler('cuda', enabled=(device.type == 'cuda' and amp))
    batch_seed = 50000 + batch_size * 7
    batch_np = ex.make_synthetic_batch_np(
        batch_size, prod.SEQ_LEN, prod.TOTAL_VOCAB, max_topic=8, seed=batch_seed
    )
    batch = ex.move_batch_to_device(batch_np, device)
    y_flat = batch[1].reshape(-1)
    vmask = (y_flat != prod.TOKEN_PAD) & (y_flat != prod.TOKEN_UNK) & (y_flat != prod.TOKEN_BOS)
    valid_per_step = int(vmask.sum().item())
    nominal_per_step = int(batch_size * prod.SEQ_LEN)
    cos, sin = prod.precompute_rope(prod.SEQ_LEN, prod.HEAD_DIM, device)
    mask_full = prod.build_banded_causal_mask(prod.SEQ_LEN, prod.MAX_ATTN_WINDOW, device)
    short_masks = [prod.build_banded_causal_mask(prod.SEQ_LEN, w, device) for w in (2, 3, 4, 5)]
    loss_fn = prod.compute_dual_loss if loss_name == 'prod' else ex.compute_dual_loss_lean
    return {
        'model': model, 'optimizer': optimizer, 'ema': ema_obj, 'scaler': scaler,
        'batch': batch, 'tables': tables, 'cos': cos, 'sin': sin,
        'mask_full': mask_full, 'short_masks': short_masks, 'loss_fn': loss_fn,
        'amp': bool(amp), 'qat': bool(qat), 'ema_enabled': bool(ema),
        'device': device, 'k_global': int(k_global),
        'valid_per_step': valid_per_step, 'nominal_per_step': nominal_per_step,
        'loss_name': loss_name,
    }


def run_step(state, step_idx):
    device = state['device']
    model = state['model']
    optimizer = state['optimizer']
    scaler = state['scaler']
    x, y, t, tm = state['batch']
    # Same mask rotation as production trainer: 75% full window, 25% short 2..5.
    attn_mask = (state['mask_full'] if (step_idx % 4 != 0)
                 else state['short_masks'][(step_idx // 4) % len(state['short_masks'])])
    optimizer.zero_grad(set_to_none=True)
    with torch.amp.autocast('cuda', dtype=torch.float16,
                            enabled=(device.type == 'cuda' and state['amp'])):
        q = model.forward_queries(x, t, tm, state['cos'], state['sin'], attn_mask)
        q_flat = q.reshape(-1, model.dim)
        y_flat = y.reshape(-1)
        vmask = (y_flat != prod.TOKEN_PAD) & (y_flat != prod.TOKEN_UNK) & (y_flat != prod.TOKEN_BOS)
        tables = state['tables']
        loss, lg, lp = state['loss_fn'](
            model, q_flat, y_flat, vmask,
            tables['proposal_cdf'], tables['log_q_prob'],
            tables['p1'], tables['p2'], tables['p3'], tables['p4'],
            k_global=state['k_global'],
        )
    scaler.scale(loss).backward()
    scaler.unscale_(optimizer)
    torch.nn.utils.clip_grad_norm_(model.parameters(), 1.5)
    scaler.step(optimizer)
    scaler.update()
    if state['ema'] is not None:
        state['ema'].update(model, step_idx + 1)
    return float(loss.detach().item()), float(lg.detach().item()), float(lp.detach().item())


def gpu_warmup(device, seconds=2.0):
    """Ramp GPU clocks/power state before timing short synthetic steps."""
    if device.type != 'cuda':
        return 0.0
    t0 = time.perf_counter()
    a = torch.randn(3578, 128, device=device)
    b = torch.randn(2048, 128, device=device)
    lin = torch.nn.Linear(512, 512, device=device)
    x = torch.randn(4096, 512, device=device)
    y = torch.randn(4096, 512, device=device)
    with torch.no_grad():
        while time.perf_counter() - t0 < seconds:
            for _ in range(8):
                _ = torch.matmul(a, b.t())
                o = lin(x)
                _ = (o * y).sum()
            torch.cuda.synchronize()
    torch.cuda.synchronize()
    return round(time.perf_counter() - t0, 3)


def bench_one(*, label, batch_size, device, tables, loss_name, qat, ema, amp,
              steps, warmup, k_global, ema_decay, seed, reserve_mb=500.0):
    cuda = device.type == 'cuda'
    torch.cuda.empty_cache() if cuda else None
    gc.collect()
    mem_before = ex.cuda_mem_info_mb(device)
    rss_before = ex.get_process_memory_mb()
    stage = 'build'
    state = None
    result = {
        'label': label,
        'loss': loss_name,
        'batch_size': int(batch_size),
        'qat': bool(qat),
        'ema': bool(ema),
        'amp': bool(amp),
        'k_global': int(k_global),
        'warmup_steps': int(warmup),
        'timed_steps': int(steps),
        'free_vram_before_mb': mem_before['free_mb'],
        'rss_before_mb': rss_before['rss_mb'],
    }
    try:
        state = build_state(batch_size, device, tables, qat=qat, ema=ema, amp=amp,
                            loss_name=loss_name, k_global=k_global,
                            ema_decay=ema_decay, seed=seed)
        result['nominal_tokens_per_step'] = state['nominal_per_step']
        result['valid_targets_per_step'] = state['valid_per_step']
        result['valid_fraction'] = round(state['valid_per_step'] / state['nominal_per_step'], 5)
        stage = 'warmup'
        for i in range(warmup):
            run_step(state, i)
        if cuda:
            torch.cuda.synchronize()
        stage = 'timed'
        if cuda:
            torch.cuda.reset_peak_memory_stats(device)
            base_allocated = torch.cuda.memory_allocated(device)
        else:
            base_allocated = 0
        result['base_allocated_mb'] = round(base_allocated / MB, 2)
        events = []
        losses = []
        torch.cuda.synchronize() if cuda else None
        wall0 = time.perf_counter()
        for i in range(steps):
            ev_s = torch.cuda.Event(enable_timing=True) if cuda else None
            ev_e = torch.cuda.Event(enable_timing=True) if cuda else None
            if cuda:
                ev_s.record()
            out = run_step(state, warmup + i)
            if cuda:
                ev_e.record()
            losses.append(out)
            if cuda:
                events.append((ev_s, ev_e))
        if cuda:
            torch.cuda.synchronize()
        wall = max(1e-9, time.perf_counter() - wall0)
        event_ms = [s.elapsed_time(e) for s, e in events] if cuda else []
        wall_ms = wall * 1000.0 / max(1, steps)
        nominal = state['nominal_per_step']
        valid = state['valid_per_step']
        result.update({
            'status': 'ok',
            'nominal_tokens_per_s': round(nominal * steps / wall, 1),
            'valid_targets_per_s': round(valid * steps / wall, 1),
            'wall_step_ms': summary_ms([wall_ms] * steps) | {'mean': round(wall_ms, 4)},
            'cuda_event_ms': summary_ms(event_ms),
            'cuda_event_tokens_per_s': (
                round(nominal / (statistics.fmean(event_ms) / 1000.0), 1) if event_ms else None
            ),
            'cuda_event_median_tokens_per_s': (
                round(nominal / (statistics.median(event_ms) / 1000.0), 1) if event_ms else None
            ),
            'host_gap_ms': (round(wall_ms - statistics.fmean(event_ms), 4) if event_ms else None),
            'loss_finite': bool(all(math.isfinite(v[0]) and math.isfinite(v[1]) and math.isfinite(v[2])
                                    for v in losses)),
            'loss_last': [round(x, 6) for x in losses[-1]] if losses else None,
            'loss_first': [round(x, 6) for x in losses[0]] if losses else None,
            'peak_allocated_mb': round(torch.cuda.max_memory_allocated(device) / MB, 2) if cuda else None,
            'peak_reserved_mb': round(torch.cuda.max_memory_reserved(device) / MB, 2) if cuda else None,
            'free_vram_after_mb': ex.cuda_mem_info_mb(device)['free_mb'],
            'headroom_mb': (
                round(ex.cuda_mem_info_mb(device)['free_mb'], 1)
                if ex.cuda_mem_info_mb(device)['free_mb'] is not None else None
            ),
            'reserve_mb': float(reserve_mb),
            'meets_reserve': bool(
                ex.cuda_mem_info_mb(device)['free_mb'] is not None
                and ex.cuda_mem_info_mb(device)['free_mb'] >= float(reserve_mb)
            ),
            'rss_after_mb': ex.get_process_memory_mb()['rss_mb'],
            'process_peak_rss_mb': ex.get_process_memory_mb()['peak_rss_mb'],
        })
        # During-run free drop is a better safety signal than allocator-only
        # peak_reserved (driver/cuBLAS workspace is not counted by PyTorch).
        if result.get('free_vram_before_mb') is not None and result.get('free_vram_after_mb') is not None:
            result['observed_vram_consumption_mb'] = round(
                result['free_vram_before_mb'] - result['free_vram_after_mb'], 1
            )
    except BaseException as exc:
        is_oom = (
            isinstance(exc, getattr(torch.cuda, 'OutOfMemoryError', ()))
            or 'out of memory' in str(exc).lower()
        )
        result.update({
            'status': 'oom' if is_oom else 'error',
            'oom_stage': stage if is_oom else None,
            'error_type': type(exc).__name__,
            'error': str(exc).replace('\n', ' ')[:800],
            'free_vram_after_mb': ex.cuda_mem_info_mb(device)['free_mb'],
        })
    finally:
        state = None
        gc.collect()
        if cuda:
            try:
                torch.cuda.synchronize()
            except Exception:
                pass
            torch.cuda.empty_cache()
    result['free_vram_after_cleanup_mb'] = ex.cuda_mem_info_mb(device)['free_mb']
    return result


def run_sweep(name, sizes, *, device, tables, loss_name, qat, ema, amp,
              steps, warmup, k_global, ema_decay, seed, reserve_mb,
              only_after_success=True):
    results = []
    failed_oom_at = None
    prev = None  # previous ok result in this sweep (for headroom extrapolation)
    for batch_size in sizes:
        if failed_oom_at is not None:
            results.append({
                'label': f'{name}_b{batch_size}', 'loss': loss_name,
                'batch_size': int(batch_size), 'qat': bool(qat), 'ema': bool(ema),
                'amp': bool(amp), 'k_global': int(k_global),
                'status': 'skipped_after_oom',
                'reason': f'previous size {failed_oom_at} OOMed in this sweep',
            })
            continue
        if only_after_success and batch_size > 512 and prev is not None and device.type == 'cuda':
            mem_before = ex.cuda_mem_info_mb(device)
            prev_b = float(prev['batch_size'])
            prev_consumption = float(prev.get('observed_vram_consumption_mb') or
                                      (prev.get('peak_reserved_mb') or 0.0))
            # Activation/driver consumption grows with batch; use a 1.5x
            # safety factor and also respect the reserve below.  Exceeding
            # dedicated VRAM on WDDM silently falls into shared memory (slow)
            # instead of raising OOM, so we refuse optimistic extrapolation.
            pred_consumption = prev_consumption * (float(batch_size) / prev_b) * 1.5
            free_mb = float(mem_before['free_mb'])
            if pred_consumption + reserve_mb > free_mb:
                results.append({
                    'label': f'{name}_b{batch_size}', 'loss': loss_name,
                    'batch_size': int(batch_size), 'qat': bool(qat), 'ema': bool(ema),
                    'amp': bool(amp), 'k_global': int(k_global),
                    'status': 'skipped_headroom',
                    'reason': (
                        f'predicted_need_mb={pred_consumption:.1f} '
                        f'(prev observed={prev_consumption:.1f} at B={int(prev_b)}, safety=1.5x), '
                        f'free_mb={free_mb:.1f}, reserve_mb={reserve_mb}'
                    ),
                })
                print(f"  {name}_b{batch_size}: skipped_headroom "
                      f"(predicted {pred_consumption:.0f}MB + reserve {reserve_mb:.0f}MB > free {free_mb:.0f}MB)",
                      flush=True)
                continue
        r = bench_one(
            label=f'{name}_b{batch_size}', batch_size=batch_size, device=device,
            tables=tables, loss_name=loss_name, qat=qat, ema=ema, amp=amp,
            steps=steps, warmup=warmup, k_global=k_global, ema_decay=ema_decay, seed=seed,
            reserve_mb=reserve_mb,
        )
        results.append(r)
        print(format_line(r), flush=True)
        if r['status'] == 'ok':
            prev = r
        elif r['status'] == 'oom':
            failed_oom_at = batch_size
    return results


def format_line(r):
    if r['status'] != 'ok':
        return (f"  {r.get('label')}: {r['status']} "
                f"{r.get('reason') or r.get('error','')[:140]}")
    return (
        f"  {r['label']:24s} B={r['batch_size']:4d} {r['status']:3s} "
        f"valid={r['valid_targets_per_s']:9.0f} nom={r['nominal_tokens_per_s']:9.0f} tok/s "
        f"step={r['wall_step_ms']['mean']:7.2f}ms cuda_med={r['cuda_event_ms'].get('median', 0):7.2f}ms "
        f"peak={r['peak_allocated_mb']}MB(res {r['peak_reserved_mb']}MB) "
        f"free_after={r['free_vram_after_mb']}MB"
        + ('' if r.get('meets_reserve', True) else ' [LOW_HEADROOM]')
    )


def amp_microbench(device):
    """Small GEMM/linear sanity check for why AMP can be slower on some GPUs."""
    if device.type != 'cuda':
        return None
    def bench(fn, iters=20, warm=5):
        for _ in range(warm):
            fn()
        torch.cuda.synchronize()
        t0 = time.perf_counter()
        for _ in range(iters):
            fn()
        torch.cuda.synchronize()
        return round((time.perf_counter() - t0) * 1000.0 / iters, 4)
    N, D, K = 3578, 128, 2048
    q = torch.randn(N, D, device=device)
    e = torch.randn(K, D, device=device)
    qh, eh = q.half(), e.half()
    lin = torch.nn.Linear(512, 512, device=device)
    x = torch.randn(4096, 512, device=device)
    y = torch.randn(4096, 512, device=device)
    def linear_step(amp):
        lin.zero_grad(set_to_none=True)
        with torch.amp.autocast('cuda', dtype=torch.float16, enabled=amp):
            o = lin(x)
        (o * y).float().sum().backward()
    return {
        'matmul_q_e_fp32_ms': bench(lambda: torch.matmul(q, e.t())),
        'matmul_q_e_fp16_ms': bench(lambda: torch.matmul(qh, eh.t())),
        'matmul_q_e_fp16_to_fp32_ms': bench(lambda: torch.matmul(qh, eh.t()).float()),
        'linear_fwd_bwd_fp32_ms': bench(lambda: linear_step(False)),
        'linear_fwd_bwd_amp_ms': bench(lambda: linear_step(True)),
        'gpu_compute_capability': f'{torch.cuda.get_device_capability(device)[0]}.{torch.cuda.get_device_capability(device)[1]}',
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--device', default='auto', choices=['auto', 'cpu', 'cuda'])
    ap.add_argument('--batch-sizes', default='64,128,256,512,768,1024',
                    help='Lean-loss AMP sweep batch sizes (larger than 512 only if headroom)')
    ap.add_argument('--baseline-sizes', default='64,128,256,512',
                    help='Production-loss AMP sweep batch sizes')
    ap.add_argument('--fp32-sizes', default='64,128,256,512',
                    help='Lean-loss fp32 (amp off) sweep sizes; empty string disables')
    ap.add_argument('--qat-sizes', default='', help='QAT sweep sizes (default: successful lean <=512)')
    ap.add_argument('--qat-precisions', default='amp,fp32',
                    help='comma list of amp/fp32 precisions for QAT sweep')
    ap.add_argument('--compare-sizes', default='128,256', help='EMA ablation batch sizes')
    ap.add_argument('--steps', type=int, default=12)
    ap.add_argument('--warmup', type=int, default=3)
    ap.add_argument('--qat-steps', type=int, default=8)
    ap.add_argument('--qat-warmup', type=int, default=2)
    ap.add_argument('--compare-steps', type=int, default=8)
    ap.add_argument('--compare-warmup', type=int, default=2)
    ap.add_argument('--k-global', type=int, default=2048)
    ap.add_argument('--ema-decay', type=float, default=0.999)
    ap.add_argument('--reserve-mb', type=float, default=500.0)
    ap.add_argument('--seed', type=int, default=1234)
    ap.add_argument('--json-out', default='')
    args = ap.parse_args()
    if args.device == 'auto':
        device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    else:
        device = torch.device(args.device)
    if device.type == 'cuda' and not torch.cuda.is_available():
        raise SystemExit('CUDA requested but torch.cuda.is_available() is false (CPU-only torch wheel?)')

    t0 = time.time()
    mem_before_tables = ex.cuda_mem_info_mb(device)
    nvidia_before = nvidia_smi_info()
    tables = ex.build_synthetic_tables(prod.TOTAL_VOCAB, seed=args.seed, device=device)
    env = {
        'python': sys.version.split()[0],
        'platform': platform.platform(),
        'processor': platform.processor(),
        'cpu_count': os.cpu_count(),
        'torch': torch.__version__,
        'cuda_version': torch.version.cuda,
        'cudnn': torch.backends.cudnn.version() if torch.backends.cudnn.is_available() else None,
        'device': str(device),
        'nvidia_smi_before': nvidia_before,
        'vram_before_tables_mb': mem_before_tables,
        'mem_after_tables': ex.cuda_mem_info_mb(device),
        'rss_mb': ex.get_process_memory_mb(),
    }
    if device.type == 'cuda':
        props = torch.cuda.get_device_properties(device)
        env['gpu'] = {
            'name': props.name,
            'total_memory_mb': round(props.total_memory / MB, 1),
            'major': props.major,
            'minor': props.minor,
            'multiprocessor_count': props.multi_processor_count,
        }
    contract = {
        'protocol': 'T9 Neural V2 clean-corpus training throughput contract',
        'synthetic_only': True,
        'no_real_corpus': True,
        'no_old_weights': True,
        'no_resume': True,
        'vocab_size': prod.TOTAL_VOCAB,
        'dim': prod.DIM,
        'ffn_dim': prod.FFN_DIM,
        'num_layers': prod.NUM_LAYERS,
        'num_heads': prod.NUM_HEADS,
        'topic_hidden_dim': prod.TOPIC_HIDDEN_DIM,
        'seq_len': prod.SEQ_LEN,
        'max_attn_window': prod.MAX_ATTN_WINDOW,
        'k_global': args.k_global,
        'ema_decay': args.ema_decay,
        'optimizer': 'AdamW(lr=3e-3 fixed-at-peak, betas=(0.9,0.98), eps=1e-8, wd=0.015/0)',
        'amp': 'torch.amp.autocast(float16)+GradScaler when amp=true on CUDA',
        'qat': 'production QATLinear/fake_quant_per_row_int8 STE (separate sweep)',
        'loss': 'production compute_dual_loss vs verified allocation-lean compute_dual_loss_lean',
        'synthetic_batch': '~90% full rows, 10% short/padded; ~10% BOS, ~1% UNK targets; 55% topic rows',
        'steps': args.steps,
        'warmup': args.warmup,
        'reserve_mb': args.reserve_mb,
        'seed': args.seed,
    }
    results = {
        'schema': 't9.v2-training-throughput-bench.v1',
        'created_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'environment': env,
        'contract': contract,
        'results': {},
    }

    baseline_sizes = parse_sizes(args.baseline_sizes)
    lean_sizes = parse_sizes(args.batch_sizes)
    fp32_sizes = parse_sizes(args.fp32_sizes) if args.fp32_sizes else []
    compare_sizes = parse_sizes(args.compare_sizes)
    qat_sizes = parse_sizes(args.qat_sizes) if args.qat_sizes else None
    qat_precisions = [p.strip().lower() for p in args.qat_precisions.split(',') if p.strip()]

    print('=== GPU clock/power warmup ===', flush=True)
    results['environment']['gpu_warmup_s'] = gpu_warmup(device, seconds=2.0)
    print(f"  warmed for {results['environment']['gpu_warmup_s']}s", flush=True)
    print('=== AMP microbench (matmul/linear fp32 vs fp16 autocast) ===', flush=True)
    results['results']['amp_microbench'] = amp_microbench(device)
    print('  ' + json.dumps(results['results']['amp_microbench']), flush=True)

    print('=== Production loss sweep (EMA on, AMP on, QAT off) ===', flush=True)
    results['results']['prod_sweep'] = run_sweep(
        'prod', baseline_sizes, device=device, tables=tables, loss_name='prod',
        qat=False, ema=True, amp=True, steps=args.steps, warmup=args.warmup,
        k_global=args.k_global, ema_decay=args.ema_decay, seed=args.seed,
        reserve_mb=args.reserve_mb,
    )
    print('=== Lean loss sweep (EMA on, AMP on, QAT off) ===', flush=True)
    results['results']['lean_sweep'] = run_sweep(
        'lean', lean_sizes, device=device, tables=tables, loss_name='lean',
        qat=False, ema=True, amp=True, steps=args.steps, warmup=args.warmup,
        k_global=args.k_global, ema_decay=args.ema_decay, seed=args.seed,
        reserve_mb=args.reserve_mb,
    )
    results['results']['fp32_sweep'] = []
    if fp32_sizes:
        print('=== Lean loss fp32 sweep (EMA on, AMP off, QAT off) ===', flush=True)
        results['results']['fp32_sweep'] = run_sweep(
            'fp32', fp32_sizes, device=device, tables=tables, loss_name='lean',
            qat=False, ema=True, amp=False, steps=args.steps, warmup=args.warmup,
            k_global=args.k_global, ema_decay=args.ema_decay, seed=args.seed,
            reserve_mb=args.reserve_mb,
        )
    ok_lean = [r for r in results['results']['lean_sweep'] if r['status'] == 'ok']
    ok_fp32 = [r for r in results['results'].get('fp32_sweep', []) if r['status'] == 'ok']
    if qat_sizes is None:
        qat_sizes = [r['batch_size'] for r in ok_lean if r['batch_size'] <= 512]
    print('=== Final-QAT sweep (lean loss, EMA on, QAT on) ===', flush=True)
    results['results']['qat_sweep'] = []
    for precision in qat_precisions:
        if precision not in ('amp', 'fp32'):
            raise SystemExit(f'Unknown qat precision {precision!r}')
        is_amp = precision == 'amp'
        source = results['results']['lean_sweep'] if is_amp else results['results'].get('fp32_sweep', [])
        source_by_b = {r['batch_size']: r for r in source}
        for b in qat_sizes:
            src = source_by_b.get(b)
            if src is not None and src.get('status') == 'oom':
                results['results']['qat_sweep'].append({
                    'label': f'qat_{precision}_b{b}', 'loss': 'lean', 'batch_size': int(b),
                    'qat': True, 'ema': True, 'amp': is_amp, 'k_global': args.k_global,
                    'status': 'skipped_after_oom', 'reason': 'non-QAT sweep OOMed at this batch',
                })
                print(f'  qat_{precision}_b{b}: skipped_after_oom (non-QAT OOMed)', flush=True)
                continue
            r = bench_one(
                label=f'qat_{precision}_b{b}', batch_size=b, device=device, tables=tables,
                loss_name='lean', qat=True, ema=True, amp=is_amp, steps=args.qat_steps,
                warmup=args.qat_warmup, k_global=args.k_global,
                ema_decay=args.ema_decay, seed=args.seed, reserve_mb=args.reserve_mb,
            )
            results['results']['qat_sweep'].append(r)
            print(format_line(r), flush=True)

    print('=== EMA ablation (lean loss, AMP on, QAT off) ===', flush=True)
    results['results']['ablations'] = []
    c_sizes = compare_sizes if compare_sizes else []
    for b in c_sizes:
        r2 = bench_one(
            label=f'ema_off_b{b}', batch_size=b, device=device, tables=tables,
            loss_name='lean', qat=False, ema=False, amp=True, steps=args.compare_steps,
            warmup=args.compare_warmup, k_global=args.k_global,
            ema_decay=args.ema_decay, seed=args.seed, reserve_mb=args.reserve_mb,
        )
        results['results']['ablations'].append(r2)
        print(format_line(r2), flush=True)

    results['environment']['mem_final'] = ex.cuda_mem_info_mb(device)
    results['environment']['process_memory_final'] = ex.get_process_memory_mb()
    results['elapsed_s'] = round(time.time() - t0, 2)
    print(f'Done in {results["elapsed_s"]}s; device={device}', flush=True)
    if args.json_out:
        out_path = os.path.abspath(args.json_out)
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, 'w', encoding='utf-8') as f:
            json.dump(results, f, ensure_ascii=False, indent=2)
        print(f'Wrote {out_path}', flush=True)


if __name__ == '__main__':
    main()
