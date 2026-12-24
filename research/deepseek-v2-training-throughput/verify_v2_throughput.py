#!/usr/bin/env python3
"""Numerical/contract verification for the experimental V2 throughput helpers.

Checks (no old weights, no real corpus, no checkpoints):
  1. compute_dual_loss_lean vs production compute_dual_loss: loss and gradient
     closeness with identical sampled negatives (fp32; optional CUDA AMP run).
  2. One/two full optimizer steps: production loss vs lean loss from the same
     initialization/RNG; weights, EMA shadow and AdamW state stay close, all
     parameters change/finite (correct optimizer step).
  3. PinnedPrefetchLoader: batches are bit-identical to the reference
     DocumentChunkSampler.make_batch sequence, dtypes/devices correct.
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import os
import sys
import time

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import experimental_v2_throughput as ex  # noqa: E402

prod = ex.bind_production_constants()


def tensor_diff(a: torch.Tensor, b: torch.Tensor) -> dict:
    a = a.detach().float()
    b = b.detach().float()
    diff = (a - b).abs()
    max_abs = float(diff.max().item()) if a.numel() else 0.0
    denom = max(float(a.abs().max().item()), float(b.abs().max().item()), 1e-12)
    rel_max = max_abs / denom
    cos = float(torch.nn.functional.cosine_similarity(
        a.reshape(1, -1), b.reshape(1, -1), dim=1, eps=1e-12
    ).item()) if a.numel() else 1.0
    rel_l2 = float((a - b).norm().item() / max(float(a.norm().item()), float(b.norm().item()), 1e-12))
    return {
        'max_abs': max_abs,
        'rel_max': rel_max,
        'rel_l2': rel_l2,
        'cosine': cos,
        'allclose_1e-4': bool(torch.allclose(a, b, rtol=1e-4, atol=1e-4)),
        'allclose_1e-3': bool(torch.allclose(a, b, rtol=1e-3, atol=1e-3)),
    }


def make_loss_setup(device, seed=20261224, batch_size=8):
    torch.manual_seed(seed)
    np.random.seed(seed)
    model = prod.T9NeuralReranker(
        vocab_size=prod.TOTAL_VOCAB,
        dim=prod.DIM,
        ffn_dim=prod.FFN_DIM,
        num_layers=prod.NUM_LAYERS,
        num_heads=prod.NUM_HEADS,
        topic_hidden_dim=prod.TOPIC_HIDDEN_DIM,
    ).to(device)
    tables = ex.build_synthetic_tables(prod.TOTAL_VOCAB, seed=seed + 7, device=device)
    batch_np = ex.make_synthetic_batch_np(
        batch_size, prod.SEQ_LEN, prod.TOTAL_VOCAB, max_topic=8, seed=seed + 11
    )
    x, y, t, tm = ex.move_batch_to_device(batch_np, device)
    cos, sin = prod.precompute_rope(prod.SEQ_LEN, prod.HEAD_DIM, device)
    mask = prod.build_banded_causal_mask(prod.SEQ_LEN, prod.MAX_ATTN_WINDOW, device)
    return model, tables, (x, y, t, tm), cos, sin, mask


def check_loss_equivalence(device, amp=False):
    model, tables, (x, y, t, tm), cos, sin, mask = make_loss_setup(device)
    model.eval()
    with torch.no_grad(), torch.amp.autocast('cuda', dtype=torch.float16,
                                             enabled=(device.type == 'cuda' and amp)):
        q = model.forward_queries(x, t, tm, cos, sin, mask)
    q = q.detach().reshape(-1, model.dim)
    y_flat = y.reshape(-1)
    vmask = (y_flat != prod.TOKEN_PAD) & (y_flat != prod.TOKEN_UNK) & (y_flat != prod.TOKEN_BOS)

    def run(fn):
        model.zero_grad(set_to_none=True)
        q_in = q.clone().requires_grad_(True)
        gen = torch.Generator(device=device)
        gen.manual_seed(777)
        # Use autocast manually only for cuda AMP; fp32 exact reference uses no autocast.
        with torch.amp.autocast('cuda', dtype=torch.float16,
                                enabled=(device.type == 'cuda' and amp)):
            total, lg, lp = fn(
                model, q_in, y_flat, vmask,
                tables['proposal_cdf'], tables['log_q_prob'],
                tables['p1'], tables['p2'], tables['p3'], tables['p4'],
                k_global=2048, generator=gen,
            )
        total.backward()
        grads = {
            'q': q_in.grad.detach().clone(),
            'emb': model.emb.weight.grad.detach().clone(),
            'vocab_bias': model.vocab_bias.grad.detach().clone(),
        }
        return {
            'total': float(total.detach().item()),
            'global': float(lg.detach().item()),
            'prefix': float(lp.detach().item()),
            'grads': grads,
        }

    ref = run(prod.compute_dual_loss)
    lean = run(ex.compute_dual_loss_lean)
    out = {
        'device': str(device),
        'amp': bool(amp and device.type == 'cuda'),
        'loss_ref': {k: ref[k] for k in ('total', 'global', 'prefix')},
        'loss_lean': {k: lean[k] for k in ('total', 'global', 'prefix')},
        'loss_diff': {
            k: {
                'abs': abs(ref[k] - lean[k]),
                'rel': abs(ref[k] - lean[k]) / max(1e-12, abs(ref[k])),
            }
            for k in ('total', 'global', 'prefix')
        },
        'grad_diff': {k: tensor_diff(ref['grads'][k], lean['grads'][k]) for k in ref['grads']},
    }
    tol = 3e-3 if out['amp'] else 2e-5
    out['pass'] = bool(
        out['loss_diff']['total']['abs'] <= tol
        and all(v['max_abs'] <= (2e-2 if out['amp'] else 2e-5) for v in out['grad_diff'].values())
    )
    return out


def full_step(model, optimizer, scaler, ema, batch, tables, cos, sin, masks,
              loss_fn, device, step, amp, qat):
    x, y, t, tm = batch
    attn_mask = masks[0] if step % 4 != 0 else masks[1 + (step // 4) % 4]
    optimizer.zero_grad(set_to_none=True)
    with torch.amp.autocast('cuda', dtype=torch.float16,
                            enabled=(device.type == 'cuda' and amp)):
        q = model.forward_queries(x, t, tm, cos, sin, attn_mask)
        q_flat = q.reshape(-1, model.dim)
        y_flat = y.reshape(-1)
        vmask = (y_flat != prod.TOKEN_PAD) & (y_flat != prod.TOKEN_UNK) & (y_flat != prod.TOKEN_BOS)
        loss, lg, lp = loss_fn(
            model, q_flat, y_flat, vmask,
            tables['proposal_cdf'], tables['log_q_prob'],
            tables['p1'], tables['p2'], tables['p3'], tables['p4'],
            k_global=2048,
        )
    if scaler is not None:
        scaler.scale(loss).backward()
        scaler.unscale_(optimizer)
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.5)
        scaler.step(optimizer)
        scaler.update()
    else:
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.5)
        optimizer.step()
    if ema is not None:
        ema.update(model, step)
    return float(loss.detach().item()), float(lg.detach().item()), float(lp.detach().item())


def check_optimizer_step(device, amp=False, qat=False, steps=2, batch_size=8):
    model_ref, tables, batch, cos, sin, mask_full = make_loss_setup(device, seed=30303, batch_size=batch_size)
    model_exp = copy.deepcopy(model_ref)
    masks = [mask_full] + [prod.build_banded_causal_mask(prod.SEQ_LEN, w, device) for w in (2, 3, 4, 5)]
    for m in (model_ref, model_exp):
        m.train()
        m.set_qat(bool(qat))
    opt_ref = ex.make_optimizer(model_ref)
    opt_exp = ex.make_optimizer(model_exp)
    ema_ref = ex.make_ema(model_ref, 0.999)
    ema_exp = ex.make_ema(model_exp, 0.999)
    scaler_ref = torch.amp.GradScaler('cuda', enabled=(device.type == 'cuda' and amp))
    scaler_exp = torch.amp.GradScaler('cuda', enabled=(device.type == 'cuda' and amp))
    init_ref = {k: v.detach().clone() for k, v in model_ref.state_dict().items()}
    losses = []
    for i in range(steps):
        seed = 424242 + i
        torch.manual_seed(seed)
        if device.type == 'cuda':
            torch.cuda.manual_seed_all(seed)
        lr_ref = full_step(model_ref, opt_ref, scaler_ref, ema_ref, batch, tables, cos, sin, masks,
                           prod.compute_dual_loss, device, i + 1, amp, qat)
        torch.manual_seed(seed)
        if device.type == 'cuda':
            torch.cuda.manual_seed_all(seed)
        lr_exp = full_step(model_exp, opt_exp, scaler_exp, ema_exp, batch, tables, cos, sin, masks,
                           ex.compute_dual_loss_lean, device, i + 1, amp, qat)
        losses.append({'step': i + 1, 'ref': lr_ref, 'lean': lr_exp})

    param_diffs = {}
    changed = 0
    total = 0
    finite = True
    for name, p_ref in model_ref.named_parameters():
        p_exp = dict(model_exp.named_parameters())[name]
        if not torch.isfinite(p_exp).all():
            finite = False
        if not torch.equal(p_ref.detach(), init_ref[name]):
            changed += 1
        total += 1
        d = tensor_diff(p_ref, p_exp)
        param_diffs[name] = d['max_abs']
    ema_diffs = {}
    if ema_ref is not None:
        for name in ema_ref.shadow:
            ema_diffs[name] = float((ema_ref.shadow[name] - ema_exp.shadow[name]).abs().max().item())
    opt_state_diff = {}
    for name, p_ref in model_ref.named_parameters():
        st_ref = opt_ref.state.get(p_ref, {})
        p_exp = dict(model_exp.named_parameters())[name]
        st_exp = opt_exp.state.get(p_exp, {})
        if 'exp_avg' in st_ref and 'exp_avg' in st_exp:
            opt_state_diff[name] = float((st_ref['exp_avg'] - st_exp['exp_avg']).abs().max().item())
    max_param_diff = max(param_diffs.values()) if param_diffs else 0.0
    max_ema_diff = max(ema_diffs.values()) if ema_diffs else 0.0
    max_opt_diff = max(opt_state_diff.values()) if opt_state_diff else 0.0
    tol = 2e-2 if (amp and device.type == 'cuda') else (5e-3 if qat else 5e-5)
    out = {
        'device': str(device),
        'amp': bool(amp and device.type == 'cuda'),
        'qat': bool(qat),
        'steps': steps,
        'batch_size': batch_size,
        'losses': losses,
        'params_total': total,
        'params_changed': changed,
        'all_params_finite': finite,
        'max_param_abs_diff': max_param_diff,
        'max_ema_abs_diff': max_ema_diff,
        'max_optimizer_exp_avg_diff': max_opt_diff,
        'worst_param': max(param_diffs.items(), key=lambda kv: kv[1])[0] if param_diffs else None,
        'tolerance': tol,
        'pass': bool(
            finite and changed == total
            and max_param_diff <= tol
            and max_ema_diff <= max(tol, 5e-5)
            and max_opt_diff <= max(tol, 5e-5)
            and abs(losses[-1]['ref'][0] - losses[-1]['lean'][0]) <= tol * 100
        ),
    }
    return out


def check_prefetch_equivalence():
    device = torch.device('cpu')
    corpus = ex.make_synthetic_sampler_corpus(prod.TOTAL_VOCAB, n_docs=80, doc_len=90, seed=555)
    sampler = prod.DocumentChunkSampler(
        corpus['tokens'], corpus['doc_starts'], corpus['doc_langs'], corpus['content_mask'],
        seq_len=prod.SEQ_LEN,
    )
    perm = np.asarray(np.random.default_rng(77).permutation(sampler.num_chunks)[:32 * 6], dtype=np.int64)
    batch_size = 32
    n_batches = len(perm) // batch_size
    expected = []
    for i in range(n_batches):
        bseed = prod.derive_batch_seed(1000, 1, i)
        x_np, y_np, t_np, tm_np = sampler.make_batch(
            perm[i * batch_size:(i + 1) * batch_size],
            topic_keep_prob=0.55, topic_mode='causal_left', batch_seed=bseed,
        )
        expected.append((x_np, y_np, t_np, tm_np))
    loader = ex.PinnedPrefetchLoader(
        sampler, perm, batch_size, device=device, topic_keep_prob=0.55,
        topic_mode='causal_left', epoch=1, skip_steps=0, base_seed=1000,
        num_slots=3,
    )
    got = []
    checks = []
    # Yielded tensors are deliberately reusable slot buffers; clone them when
    # retaining across iterations (real trainer consumes each batch immediately).
    for gx, gy, gt, gtm in loader:
        got.append((gx.clone(), gy.clone(), gt.clone(), gtm.clone()))
    ok = len(got) == n_batches
    for i, (gx, gy, gt, gtm) in enumerate(got):
        ex_np = expected[i]
        equal = (
            np.array_equal(gx.numpy(), ex_np[0])
            and np.array_equal(gy.numpy(), ex_np[1])
            and np.array_equal(gt.numpy(), ex_np[2])
            and np.array_equal(gtm.numpy(), ex_np[3])
        )
        checks.append({'batch': i, 'bit_equal': bool(equal),
                       'dtypes': [str(gx.dtype), str(gy.dtype), str(gt.dtype), str(gtm.dtype)]})
        ok = ok and equal
    return {
        'device': str(device),
        'batches': n_batches,
        'n_batches_match': len(got) == n_batches,
        'checks': checks,
        'pass': bool(ok),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--device', default='auto', choices=['auto', 'cpu', 'cuda'])
    ap.add_argument('--json-out', default='')
    args = ap.parse_args()
    if args.device == 'auto':
        device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    else:
        device = torch.device(args.device)
    if device.type == 'cuda' and not torch.cuda.is_available():
        raise SystemExit('CUDA requested but not available in this torch build')

    t0 = time.time()
    results = {
        'device': str(device),
        'torch': torch.__version__,
        'cuda': torch.version.cuda,
        'gpu': torch.cuda.get_device_name(0) if device.type == 'cuda' else None,
        'checks': {},
    }
    results['checks']['loss_fp32'] = check_loss_equivalence(device, amp=False)
    print('loss_fp32:', 'PASS' if results['checks']['loss_fp32']['pass'] else 'FAIL',
          'total_diff=', results['checks']['loss_fp32']['loss_diff']['total'])
    if device.type == 'cuda':
        results['checks']['loss_amp_fp16'] = check_loss_equivalence(device, amp=True)
        print('loss_amp_fp16:', 'PASS' if results['checks']['loss_amp_fp16']['pass'] else 'FAIL',
              'total_diff=', results['checks']['loss_amp_fp16']['loss_diff']['total'])
    results['checks']['optimizer_step_fp32'] = check_optimizer_step(device, amp=False, qat=False, steps=2)
    print('optimizer_step_fp32:', 'PASS' if results['checks']['optimizer_step_fp32']['pass'] else 'FAIL',
          'max_param_diff=', results['checks']['optimizer_step_fp32']['max_param_abs_diff'])
    if device.type == 'cuda':
        results['checks']['optimizer_step_amp'] = check_optimizer_step(device, amp=True, qat=False, steps=2)
        print('optimizer_step_amp:', 'PASS' if results['checks']['optimizer_step_amp']['pass'] else 'FAIL',
              'max_param_diff=', results['checks']['optimizer_step_amp']['max_param_abs_diff'])
        results['checks']['optimizer_step_amp_qat'] = check_optimizer_step(device, amp=True, qat=True, steps=1)
        print('optimizer_step_amp_qat:', 'PASS' if results['checks']['optimizer_step_amp_qat']['pass'] else 'FAIL',
              'max_param_diff=', results['checks']['optimizer_step_amp_qat']['max_param_abs_diff'])
    results['checks']['prefetch_equivalence'] = check_prefetch_equivalence()
    print('prefetch_equivalence:', 'PASS' if results['checks']['prefetch_equivalence']['pass'] else 'FAIL')
    results['all_pass'] = all(v['pass'] for v in results['checks'].values())
    results['elapsed_s'] = round(time.time() - t0, 3)
    print(f"ALL: {'PASS' if results['all_pass'] else 'FAIL'} ({results['elapsed_s']}s)")
    if args.json_out:
        os.makedirs(os.path.dirname(os.path.abspath(args.json_out)), exist_ok=True)
        with open(args.json_out, 'w', encoding='utf-8') as f:
            json.dump(results, f, ensure_ascii=False, indent=2)
    raise SystemExit(0 if results['all_pass'] else 1)


if __name__ == '__main__':
    main()
