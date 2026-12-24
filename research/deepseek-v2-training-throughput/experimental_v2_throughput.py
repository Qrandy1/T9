"""Experimental throughput helpers for the clean-corpus Neural V2 trainer.

Research-only module. It does not modify ``scripts/train_neural_lm.py`` and
does not read the legacy model, real corpora, caches or checkpoints.

The module imports the production model/loss definitions by file path and adds
only changes which are checked in ``verify_v2_throughput.py``:

* ``compute_dual_loss_lean``: same sampled-softmax math, with in-place logit
  construction and ``logaddexp`` CE instead of materialising the
  ``[N, 1 + k_global]`` concatenated tensor.  Keeps ``k_global=2048``,
  full 60k vocab, hard-prefix negatives and fp32 CE.
* ``PinnedPrefetchLoader``: worker-thread batch construction into reusable
  pinned buffers, double/triple buffered device slots and a separate CUDA copy
  stream so H2D copies can overlap with the previous optimizer step.
* synthetic-state helpers used by the standalone GTX1650/T4 benchmark.
"""

from __future__ import annotations

import ctypes
import gc
import importlib.util
import math
import os
import queue
import sys
import threading
import time
from dataclasses import dataclass
from typing import Any, Iterator, Optional, Sequence

import numpy as np
import torch
import torch.nn.functional as F

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
PRODUCTION_TRAINER = os.path.join(ROOT, 'scripts', 'train_neural_lm.py')

_PROD = None


def load_production_module():
    """Import scripts/train_neural_lm.py without invoking main()."""
    global _PROD
    if _PROD is not None:
        return _PROD
    spec = importlib.util.spec_from_file_location('t9_train_neural_lm_prod', PRODUCTION_TRAINER)
    if spec is None or spec.loader is None:
        raise RuntimeError(f'Cannot load production trainer from {PRODUCTION_TRAINER}')
    mod = importlib.util.module_from_spec(spec)
    # Register before exec in case the module inspects sys.modules.
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    _PROD = mod
    return mod


def get_process_memory_mb() -> dict:
    """Best-effort current/peak process RSS (MB), cross-platform, no psutil."""
    out = {'rss_mb': None, 'peak_rss_mb': None}
    try:
        if os.name == 'nt':
            class PROCESS_MEMORY_COUNTERS_EX(ctypes.Structure):
                _fields_ = [
                    ('cb', ctypes.c_ulong),
                    ('PageFaultCount', ctypes.c_ulong),
                    ('PeakWorkingSetSize', ctypes.c_size_t),
                    ('WorkingSetSize', ctypes.c_size_t),
                    ('QuotaPeakPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaPeakNonPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaNonPagedPoolUsage', ctypes.c_size_t),
                    ('PagefileUsage', ctypes.c_size_t),
                    ('PeakPagefileUsage', ctypes.c_size_t),
                    ('PrivateUsage', ctypes.c_size_t),
                ]

            counters = PROCESS_MEMORY_COUNTERS_EX()
            counters.cb = ctypes.sizeof(counters)
            kernel32 = ctypes.WinDLL('kernel32')
            psapi = ctypes.WinDLL('psapi')
            kernel32.GetCurrentProcess.restype = ctypes.c_void_p
            psapi.GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong]
            psapi.GetProcessMemoryInfo.restype = ctypes.c_int
            handle = kernel32.GetCurrentProcess()
            if psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
                out['rss_mb'] = round(counters.WorkingSetSize / (1024.0 * 1024.0), 3)
                out['peak_rss_mb'] = round(counters.PeakWorkingSetSize / (1024.0 * 1024.0), 3)
        elif os.path.exists('/proc/self/status'):
            with open('/proc/self/status', 'r', encoding='ascii', errors='ignore') as f:
                vals = {}
                for line in f:
                    if line.startswith(('VmRSS:', 'VmHWM:')):
                        k, v = line.split(':', 1)
                        vals[k] = float(v.strip().split()[0]) / 1024.0
            out['rss_mb'] = round(vals.get('VmRSS'), 3) if 'VmRSS' in vals else None
            out['peak_rss_mb'] = round(vals.get('VmHWM'), 3) if 'VmHWM' in vals else None
        else:
            import resource

            rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
            # macOS reports bytes, Linux kilobytes.
            factor = 1024.0 * 1024.0 if sys.platform == 'darwin' else 1024.0
            out['peak_rss_mb'] = round(rss / factor, 3)
    except Exception:
        pass
    return out


def cuda_mem_info_mb(device: torch.device) -> dict:
    if device.type != 'cuda':
        return {'total_mb': None, 'free_mb': None, 'used_mb': None}
    free, total = torch.cuda.mem_get_info(device)
    return {
        'total_mb': round(total / (1024.0 * 1024.0), 1),
        'free_mb': round(free / (1024.0 * 1024.0), 1),
        'used_mb': round((total - free) / (1024.0 * 1024.0), 1),
    }


def compute_dual_loss_lean(model, q_flat, y_flat, valid_mask, proposal_cdf, log_q_prob,
                           p1_gpu, p2_gpu, p3_gpu, p4_gpu, k_global=2048, generator=None):
    """Allocation-lean equivalent of production ``compute_dual_loss``.

    Differences from production (verified numerically in verify_v2_throughput):
      * builds ``gneg_logits`` once in fp32 and applies bias/log-q/mask in-place;
      * replaces ``cat([pos, gneg]) + cross_entropy`` with
        ``logaddexp(pos, logsumexp(gneg)) - pos`` (mathematically identical CE
        for target 0), avoiding the ``[N, K+1]`` output/softmax buffers;
      * leaves the hard-prefix part and its label smoothing untouched.
    """
    q = q_flat[valid_mask]  # [N, D]
    y = y_flat[valid_mask]  # [N]
    N = q.shape[0]
    if N == 0:
        zero = q_flat.sum() * 0.0
        return zero, zero, zero

    emb_w = model.get_emb_weight().to(q.dtype)
    bias = model.vocab_bias.float()

    e_pos = F.embedding(y, emb_w)
    pos_logits = (q * e_pos).sum(dim=-1, dtype=torch.float32) + bias[y]

    # --- 1. Unbiased Global Sampled Softmax (same draws/order as production) ---
    u = torch.rand(k_global, device=q.device, generator=generator)
    neg_ids = torch.searchsorted(proposal_cdf, u).clamp(SPECIAL_COUNT_LITERAL, model.vocab_size - 1)
    e_gneg = F.embedding(neg_ids, emb_w)
    gneg_logits = torch.matmul(q, e_gneg.t()).float()
    gneg_logits.add_(bias[neg_ids].unsqueeze(0))
    gneg_logits.sub_((log_q_prob[neg_ids] + math.log(k_global)).unsqueeze(0))
    same_mask = neg_ids.unsqueeze(0) == y.unsqueeze(1)
    gneg_logits.masked_fill_(same_mask, -1e9)

    # CE([pos, gneg], target=0) == logaddexp(pos, logsumexp(gneg)) - pos
    log_denom = torch.logaddexp(pos_logits, torch.logsumexp(gneg_logits, dim=1))
    loss_global = (log_denom - pos_logits).mean()

    # --- 2. Hard Prefix + Morph Contrastive CE (unchanged semantics) ---
    word_mask = y >= SPECIAL_COUNT_LITERAL
    if word_mask.any():
        qw = q[word_mask]
        yw = y[word_mask]
        pos_w = pos_logits[word_mask]
        Nw = yw.shape[0]

        r1 = torch.randint(0, 32, (Nw, 6), device=q.device, generator=generator)
        r2 = torch.randint(0, 32, (Nw, 10), device=q.device, generator=generator)
        r3 = torch.randint(0, 16, (Nw, 8), device=q.device, generator=generator)
        r4 = torch.randint(0, 16, (Nw, 8), device=q.device, generator=generator)
        n1 = torch.gather(p1_gpu[yw], 1, r1)
        n2 = torch.gather(p2_gpu[yw], 1, r2)
        n3 = torch.gather(p3_gpu[yw], 1, r3)
        n4 = torch.gather(p4_gpu[yw], 1, r4)
        pneg_ids = torch.cat([n1, n2, n3, n4], dim=1)

        e_pneg = F.embedding(pneg_ids, emb_w)
        pneg_logits = torch.bmm(e_pneg, qw.unsqueeze(-1)).squeeze(-1).float() + bias[pneg_ids]
        pneg_logits = pneg_logits.masked_fill(pneg_ids == yw.unsqueeze(1), -1e9)

        prefix_all = torch.cat([pos_w.unsqueeze(1), pneg_logits], dim=1)
        loss_prefix = F.cross_entropy(
            prefix_all, torch.zeros(Nw, dtype=torch.long, device=q.device), label_smoothing=0.01
        )
    else:
        loss_prefix = loss_global.detach() * 0.0

    total = 0.55 * loss_global + 0.45 * loss_prefix
    return total, loss_global, loss_prefix


# Production constants are kept as module-level literals so the loss function
# above can be used without importing the production module at import time in
# small tooling contexts.  They are checked against the production module by
# load_production_module() callers / verification.
SPECIAL_COUNT_LITERAL = 5


def bind_production_constants():
    prod = load_production_module()
    global SPECIAL_COUNT_LITERAL
    SPECIAL_COUNT_LITERAL = int(prod.SPECIAL_COUNT)
    return prod


# ---------------------------------------------------------------------------
# Synthetic state (no real corpus / old weights)
# ---------------------------------------------------------------------------

def synthetic_token_stats(vocab_size: int, seed: int = 1234) -> np.ndarray:
    """Zipf-like positive token frequencies over the full 60k vocabulary."""
    ranks = np.arange(1, vocab_size + 1, dtype=np.float64)
    freq = 1.0 / np.power(ranks, 1.05)
    # Make specials plausible but not dominant; keep all values > 1.
    freq[:SPECIAL_COUNT_LITERAL] *= np.array([0.5, 0.2, 0.8, 2.0, 1.0])
    return np.maximum(freq, 1.0)


def build_synthetic_tables(vocab_size: int, seed: int = 1234,
                           device: Optional[torch.device] = None) -> dict:
    """Build synthetic proposal/log-q and prefix-negative tables with production shapes."""
    prod = bind_production_constants()
    rng = np.random.default_rng(seed + 1)
    token_freq = synthetic_token_stats(vocab_size, seed)
    prop = np.zeros(vocab_size, dtype=np.float64)
    prop[prod.SPECIAL_COUNT:] = np.power(np.maximum(1.0, token_freq[prod.SPECIAL_COUNT:]), 0.75)
    prop /= prop.sum()
    proposal_cdf = np.cumsum(prop).astype(np.float32)
    log_q_prob = np.log(np.maximum(prop, 1e-12)).astype(np.float32)

    # Same shapes/dtypes as build_hard_prefix_tables; uniform ids are enough for
    # throughput because gathers/matmuls are index-pattern independent.
    lo = prod.SPECIAL_COUNT
    p1 = rng.integers(lo, vocab_size, size=(vocab_size, 32), dtype=np.int32)
    p2 = rng.integers(lo, vocab_size, size=(vocab_size, 32), dtype=np.int32)
    p3 = rng.integers(lo, vocab_size, size=(vocab_size, 16), dtype=np.int32)
    p4 = rng.integers(lo, vocab_size, size=(vocab_size, 16), dtype=np.int32)
    p2_exact_counts = np.full(vocab_size, 12, dtype=np.int16)

    freq_prob = token_freq / float(token_freq.sum())
    init_bias = np.log(freq_prob).astype(np.float32)
    init_bias -= float(np.mean(init_bias[lo:]))

    d = {
        'token_freq': token_freq,
        'proposal_cdf': torch.from_numpy(proposal_cdf),
        'log_q_prob': torch.from_numpy(log_q_prob),
        'p1': torch.from_numpy(p1).long(),
        'p2': torch.from_numpy(p2).long(),
        'p3': torch.from_numpy(p3).long(),
        'p4': torch.from_numpy(p4).long(),
        'p2_exact_counts': torch.from_numpy(p2_exact_counts),
        'init_bias': torch.from_numpy(init_bias),
    }
    if device is not None:
        d = {k: (v.to(device) if isinstance(v, torch.Tensor) else v) for k, v in d.items()}
    return d


def make_synthetic_batch_np(batch_size: int, seq_len: int, vocab_size: int,
                            max_topic: int = 8, seed: int = 4321,
                            topic_keep_prob: float = 0.55) -> tuple:
    """Deterministic CPU batch approximating real chunk statistics.

    * ~90% rows full 32 targets, 10% shortened (tail = TOKEN_PAD)
    * ~10% targets are TOKEN_BOS (masked out by loss, as in real packing)
    * ~1.2% TOKEN_UNK (masked out), rest are ordinary ids in [5, vocab)
    * ~55% rows have topic ids (matching topic_keep_prob=0.55)
    """
    rng = np.random.default_rng(seed)
    lo = SPECIAL_COUNT_LITERAL
    x = rng.integers(lo, vocab_size, size=(batch_size, seq_len), dtype=np.int64)
    y = rng.integers(lo, vocab_size, size=(batch_size, seq_len), dtype=np.int64)
    lengths = np.full(batch_size, seq_len, dtype=np.int64)
    n_short = int(round(batch_size * 0.10))
    if n_short:
        lengths[:n_short] = rng.integers(max(8, seq_len // 2), seq_len, size=n_short)
    for bi in range(batch_size):
        L = int(lengths[bi])
        if L < seq_len:
            x[bi, L:] = 0
            y[bi, L:] = 0
        # BOS / UNK positions in targets; also put BOS-like ids in x at sentence starts.
        if L > 2:
            n_bos = max(1, int(round(L * 0.10)))
            bos_pos = rng.choice(L, size=min(L, n_bos), replace=False)
            y[bi, bos_pos] = 2  # TOKEN_BOS
            x[bi, bos_pos] = 2
            if rng.random() < 0.35:
                p = int(rng.integers(0, L))
                y[bi, p] = 1  # TOKEN_UNK
    topic = np.zeros((batch_size, max_topic), dtype=np.int64)
    topic_mask = np.zeros(batch_size, dtype=np.bool_)
    keep = rng.random(batch_size) < topic_keep_prob
    topic_mask[:] = keep
    if keep.any():
        topic[keep] = rng.integers(lo, vocab_size, size=(int(keep.sum()), max_topic), dtype=np.int64)
    return x, y, topic, topic_mask


def move_batch_to_device(batch_np: tuple, device: torch.device) -> tuple:
    x_np, y_np, t_np, tm_np = batch_np
    return (
        torch.from_numpy(x_np).to(device),
        torch.from_numpy(y_np).to(device),
        torch.from_numpy(t_np).to(device),
        torch.from_numpy(tm_np).to(device),
    )


def valid_target_indices(y: torch.Tensor) -> torch.Tensor:
    y_flat = y.reshape(-1)
    return (y_flat != 0) & (y_flat != 1) & (y_flat != 2)


# ---------------------------------------------------------------------------
# Optimizer / EMA helpers (identical hyperparameters to production main())
# ---------------------------------------------------------------------------

def make_optimizer(model, lr: float = 3e-3):
    decay_params = []
    nodecay_params = []
    for name, param in model.named_parameters():
        if not param.requires_grad:
            continue
        if param.ndim < 2 or 'norm' in name or 'ln' in name or 'bias' in name:
            nodecay_params.append(param)
        else:
            decay_params.append(param)
    return torch.optim.AdamW(
        [
            {'params': decay_params, 'weight_decay': 0.015},
            {'params': nodecay_params, 'weight_decay': 0.0},
        ],
        lr=lr,
        betas=(0.9, 0.98),
        eps=1e-8,
    )


def make_ema(model, decay: float = 0.999):
    prod = bind_production_constants()
    if decay <= 0.0:
        return None
    return prod.ModelEMA(model, decay=decay)


# ---------------------------------------------------------------------------
# Pinned worker-thread prefetch with separate H2D copy stream
# ---------------------------------------------------------------------------

@dataclass
class _PinnedSlot:
    cpu_x: torch.Tensor
    cpu_y: torch.Tensor
    cpu_t: torch.Tensor
    cpu_tm: torch.Tensor
    dev_x: torch.Tensor
    dev_y: torch.Tensor
    dev_t: torch.Tensor
    dev_tm: torch.Tensor
    copy_event: Optional[torch.cuda.Event] = None
    compute_event: Optional[torch.cuda.Event] = None


class PinnedPrefetchLoader:
    """Worker-thread batch builder + reusable pinned buffers + async H2D.

    Semantics match the production batch iterator:
      batch i uses ``derive_batch_seed(base_seed, epoch, skip_steps + i)`` and
      ``sampler.make_batch(perm[start:start+batch_size], ...)``.
    Device outputs are preallocated per slot; the producer thread fills pinned
    CPU slots, the consumer issues copies on a separate CUDA stream and waits
    on a CUDA event in the compute stream.  This overlaps:
      CPU sampler + Python loop  <->  GPU compute of the previous step
      pinned H2D copy            <->  GPU compute of the previous step
    """

    def __init__(self, sampler, perm, batch_size: int, device: torch.device,
                 topic_keep_prob: float = 0.55, topic_mode: str = 'causal_left',
                 epoch: int = 1, skip_steps: int = 0, base_seed: int = 1000,
                 num_slots: int = 3, queue_depth: int = 2, seq_len: Optional[int] = None,
                 max_topic: Optional[int] = None):
        prod = bind_production_constants()
        self.prod = prod
        self.sampler = sampler
        self.perm = perm
        self.batch_size = int(batch_size)
        self.device = torch.device(device)
        self.topic_keep_prob = float(topic_keep_prob)
        self.topic_mode = topic_mode
        self.epoch = int(epoch)
        self.skip_steps = int(skip_steps)
        self.base_seed = int(base_seed)
        self.seq_len = int(seq_len if seq_len is not None else prod.SEQ_LEN)
        self.max_topic = int(max_topic if max_topic is not None else sampler.max_topic)
        self.n_batches = max(0, (len(perm) - self.skip_steps * self.batch_size) // self.batch_size)
        # Production iter_prefetched uses range(0, len(perm)-B+1, B), equivalent
        # to len(perm)//B batches starting at 0.
        self.n_batches = len(perm) // self.batch_size
        self.num_slots = max(2, int(num_slots))
        self.queue_depth = max(1, int(queue_depth))

        self._stop = threading.Event()
        self._free_q: queue.Queue = queue.Queue()
        self._ready_q: queue.Queue = queue.Queue()
        self._slots: list[_PinnedSlot] = []
        self._thread: Optional[threading.Thread] = None
        self._error: Optional[BaseException] = None
        self._started = False
        self._copy_stream: Optional[torch.cuda.Stream] = None
        self._default_stream = None
        if self.device.type == 'cuda':
            self._copy_stream = torch.cuda.Stream(device=self.device)
            self._default_stream = torch.cuda.current_stream(self.device)

        for _ in range(self.num_slots):
            pin = self.device.type == 'cuda'
            cpu_x = torch.empty((self.batch_size, self.seq_len), dtype=torch.int64, pin_memory=pin)
            cpu_y = torch.empty((self.batch_size, self.seq_len), dtype=torch.int64, pin_memory=pin)
            cpu_t = torch.empty((self.batch_size, self.max_topic), dtype=torch.int64, pin_memory=pin)
            cpu_tm = torch.empty((self.batch_size,), dtype=torch.bool, pin_memory=pin)
            dev_x = torch.empty((self.batch_size, self.seq_len), dtype=torch.int64, device=self.device)
            dev_y = torch.empty((self.batch_size, self.seq_len), dtype=torch.int64, device=self.device)
            dev_t = torch.empty((self.batch_size, self.max_topic), dtype=torch.int64, device=self.device)
            dev_tm = torch.empty((self.batch_size,), dtype=torch.bool, device=self.device)
            self._slots.append(_PinnedSlot(cpu_x, cpu_y, cpu_t, cpu_tm, dev_x, dev_y, dev_t, dev_tm))

    def __len__(self) -> int:
        return self.n_batches

    def _producer(self):
        try:
            idx = 0
            while not self._stop.is_set():
                if idx >= self.n_batches:
                    break
                try:
                    slot_idx = self._free_q.get(timeout=0.05)
                except queue.Empty:
                    continue
                if self._stop.is_set():
                    break
                slot = self._slots[slot_idx]
                # Do not overwrite a pinned buffer while the previous H2D copy
                # from this slot is still in flight.
                if slot.copy_event is not None:
                    slot.copy_event.synchronize()
                bseed = self.prod.derive_batch_seed(self.base_seed, self.epoch, self.skip_steps + idx)
                start = idx * self.batch_size
                x_np, y_np, t_np, tm_np = self.sampler.make_batch(
                    self.perm[start:start + self.batch_size],
                    topic_keep_prob=self.topic_keep_prob,
                    topic_mode=self.topic_mode,
                    batch_seed=bseed,
                )
                np.copyto(slot.cpu_x.numpy(), x_np)
                np.copyto(slot.cpu_y.numpy(), y_np)
                np.copyto(slot.cpu_t.numpy(), t_np)
                np.copyto(slot.cpu_tm.numpy(), tm_np)
                while not self._stop.is_set():
                    try:
                        self._ready_q.put((slot_idx, idx), timeout=0.05)
                        break
                    except queue.Full:
                        continue
                idx += 1
        except BaseException as exc:  # surfaced to the consumer
            self._error = exc
            try:
                self._ready_q.put(None, timeout=0.1)
            except Exception:
                pass
        finally:
            try:
                self._ready_q.put(None, timeout=0.1)
            except Exception:
                pass

    def _start(self):
        if self._started:
            return
        for i in range(self.num_slots):
            self._free_q.put(i)
        self._thread = threading.Thread(target=self._producer, daemon=True)
        self._thread.start()
        self._started = True

    def close(self):
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None
        # Drain queues; slots remain alive in self.
        while True:
            try:
                self._ready_q.get_nowait()
            except queue.Empty:
                break

    def _issue_copy(self, item):
        """Start H2D for a ready slot (on copy_stream for CUDA) and return it."""
        slot_idx, idx = item
        slot = self._slots[slot_idx]
        if self.device.type == 'cuda':
            if slot.compute_event is not None:
                self._copy_stream.wait_event(slot.compute_event)
            with torch.cuda.stream(self._copy_stream):
                slot.dev_x.copy_(slot.cpu_x, non_blocking=True)
                slot.dev_y.copy_(slot.cpu_y, non_blocking=True)
                slot.dev_t.copy_(slot.cpu_t, non_blocking=True)
                slot.dev_tm.copy_(slot.cpu_tm, non_blocking=True)
                slot.copy_event = torch.cuda.Event()
                slot.copy_event.record(self._copy_stream)
            # Pinned buffer is safe to reuse once the copy completes; producer
            # waits on copy_event before overwriting it.
            self._free_q.put(slot_idx)
        else:
            slot.dev_x.copy_(slot.cpu_x)
            slot.dev_y.copy_(slot.cpu_y)
            slot.dev_t.copy_(slot.cpu_t)
            slot.dev_tm.copy_(slot.cpu_tm)
            self._free_q.put(slot_idx)
        return slot

    def __iter__(self) -> Iterator[tuple]:
        self._start()
        last_slot: Optional[_PinnedSlot] = None
        pending = None
        try:
            first = self._ready_q.get()
            if first is not None:
                pending = self._issue_copy(first)
            while pending is not None:
                if last_slot is not None and self.device.type == 'cuda':
                    # All kernels for the just-consumed batch have been enqueued
                    # on the compute stream by now; mark when its device slot
                    # can be reused by a future H2D copy.
                    if last_slot.compute_event is None:
                        last_slot.compute_event = torch.cuda.Event()
                    last_slot.compute_event.record(self._default_stream)
                cur = pending
                if self.device.type == 'cuda':
                    self._default_stream.wait_event(cur.copy_event)
                # Look ahead one batch before yielding cur so the next H2D copy
                # runs on copy_stream concurrently with the caller's step on cur.
                nxt = self._ready_q.get()
                if nxt is None:
                    if self._error is not None:
                        raise RuntimeError(f'prefetch producer failed: {self._error!r}') from self._error
                    pending = None
                else:
                    pending = self._issue_copy(nxt)
                last_slot = cur
                yield cur.dev_x, cur.dev_y, cur.dev_t, cur.dev_tm
        finally:
            self.close()


def make_synthetic_sampler_corpus(vocab_size: int, n_docs: int = 4000, doc_len: int = 180,
                                  seed: int = 777) -> dict:
    """Small synthetic document array for loader-only benchmarks (RAM only)."""
    prod = bind_production_constants()
    rng = np.random.default_rng(seed)
    lo = prod.SPECIAL_COUNT
    tokens_list = []
    doc_starts = [0]
    doc_langs = []
    for d in range(n_docs):
        L = int(rng.integers(max(24, doc_len // 2), doc_len * 2))
        arr = rng.integers(lo, vocab_size, size=L, dtype=np.uint16)
        # BOS every ~10 tokens, some UNK/commas; matches packed stream style.
        bos_idx = np.arange(0, L, 10)
        arr[bos_idx] = prod.TOKEN_BOS
        if L > 20:
            arr[rng.choice(L, size=max(1, L // 100), replace=False)] = prod.TOKEN_UNK
        tokens_list.append(arr)
        doc_starts.append(doc_starts[-1] + L)
        doc_langs.append(0 if d % 2 == 0 else 1)
    tokens = np.concatenate(tokens_list)
    content_mask = np.ones(vocab_size, dtype=np.bool_)
    content_mask[:prod.SPECIAL_COUNT] = False
    content_mask[rng.choice(vocab_size, size=vocab_size // 10, replace=False)] = False
    return {
        'tokens': tokens,
        'doc_starts': np.asarray(doc_starts, dtype=np.int64),
        'doc_langs': np.asarray(doc_langs, dtype=np.uint8),
        'content_mask': content_mask,
    }
