"""INT8 per-row quantization and T9ED binary export for Vanilla JS inference."""

from __future__ import annotations

import copy
import hashlib
import json
import math
import os
import struct
from pathlib import Path
from typing import Any

import numpy as np
import torch

from .calibration import sigmoid
from .common import sha256_file, write_json
from .models import CharCNN
from .vocab import TOKENS, encode

T9ED_MAGIC = b"T9ED"
T9ED_VERSION = 1
MAX_PROBE_TOKENS = 128


def quantize_per_row(arr: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Symmetric int8 per-row quantization: q = clip(round(x / scale), -127, 127)."""
    a = np.asarray(arr, dtype=np.float32)
    if a.ndim == 1:
        a = a.reshape(1, -1)
    assert a.ndim == 2
    max_abs = np.max(np.abs(a), axis=1)
    scales = np.where(max_abs > 1e-8, max_abs / 127.0, 1e-8).astype(np.float32)
    q = np.clip(np.rint(a / scales[:, None]), -127, 127).astype(np.int8)
    return q, scales


def dequantize_per_row(q: np.ndarray, scales: np.ndarray) -> np.ndarray:
    return q.astype(np.float32) * scales.astype(np.float32)[:, None]


def _dequant_model_charcnn(model: CharCNN) -> tuple[CharCNN, dict[str, bytes]]:
    """Create a dequantized copy matching the exported int8 weights exactly."""
    deq = copy.deepcopy(model)
    deq.eval()
    blobs: dict[str, bytes] = {}

    def put_matrix(tag: str, w: torch.Tensor) -> torch.Tensor:
        arr = w.detach().cpu().float().numpy()
        orig_ndim = arr.ndim
        if orig_ndim == 3:
            out_c, in_c, k = arr.shape
            mat = arr.reshape(out_c, in_c * k)
        else:
            mat = arr.reshape(arr.shape[0], -1)
        q, scales = quantize_per_row(mat)
        blobs[f"{tag}_weights"] = q.tobytes()
        blobs[f"{tag}_scales"] = scales.astype("<f4").tobytes()
        rec = dequantize_per_row(q, scales).reshape(arr.shape)
        return torch.from_numpy(rec)

    with torch.no_grad():
        emb_w = model.emb.weight
        emb_arr = emb_w.detach().cpu().float().numpy()
        emb_q, emb_scales = quantize_per_row(emb_arr)
        blobs["emb_weights"] = emb_q.tobytes()
        blobs["emb_scales"] = emb_scales.astype("<f4").tobytes()
        deq.emb.weight.copy_(torch.from_numpy(dequantize_per_row(emb_q, emb_scales).reshape(emb_arr.shape)))

        for i, conv in enumerate(model.convs):
            # Conv1d weight is [out_channels, in_channels, kernel]
            rec_w = put_matrix(f"conv{i}", conv.weight)
            deq.convs[i].weight.copy_(rec_w)
            b = conv.bias.detach().cpu().float().numpy().astype("<f4")
            blobs[f"conv{i}_bias"] = b.tobytes()
            deq.convs[i].bias.copy_(torch.from_numpy(b.astype(np.float32)))

        rec_fc1 = put_matrix("fc1", model.fc1.weight)
        deq.fc1.weight.copy_(rec_fc1)
        b1 = model.fc1.bias.detach().cpu().float().numpy().astype("<f4")
        blobs["fc1_bias"] = b1.tobytes()
        deq.fc1.bias.copy_(torch.from_numpy(b1.astype(np.float32)))

        rec_fc2 = put_matrix("fc2", model.fc2.weight)
        deq.fc2.weight.copy_(rec_fc2)
        b2 = model.fc2.bias.detach().cpu().float().numpy().astype("<f4")
        blobs["fc2_bias"] = b2.tobytes()
        deq.fc2.bias.copy_(torch.from_numpy(b2.astype(np.float32)))
    return deq, blobs


def _encode_batch(tokens: list[str], max_len: int = 36) -> tuple[torch.Tensor, torch.Tensor]:
    seqs = [encode(t, max_len=max_len) for t in tokens]
    length = max(1, max(len(s) for s in seqs))
    ids = torch.zeros((len(seqs), length), dtype=torch.long)
    for i, s in enumerate(seqs):
        ids[i, : len(s)] = torch.tensor(s, dtype=torch.long)
    return ids, torch.tensor([len(s) for s in seqs], dtype=torch.long)


@torch.no_grad()
def predict_logits(model: torch.nn.Module, tokens: list[str], max_len: int = 36, batch_size: int = 256) -> np.ndarray:
    model.eval()
    out: list[np.ndarray] = []
    for i in range(0, len(tokens), batch_size):
        batch = tokens[i : i + batch_size]
        ids, _lengths = _encode_batch(batch, max_len=max_len)
        logits = model(ids).detach().cpu().numpy().astype(np.float64)
        out.append(logits)
    return np.concatenate(out) if out else np.zeros((0,), dtype=np.float64)


def export_charcnn_t9ed(
    model: CharCNN,
    out_path: str | os.PathLike[str],
    *,
    calibration: dict[str, Any] | None = None,
    probe_tokens: list[str] | None = None,
    max_len: int = 36,
    metadata: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Quantize a CharCNN to INT8 per-row and write a self-contained T9ED file."""
    if not isinstance(model, CharCNN):
        raise TypeError(f"T9ED export implemented for CharCNN, got {type(model).__name__}")
    model = model.eval()
    deq_model, blobs = _dequant_model_charcnn(model)

    cal = dict(calibration or {})
    temperature = float(cal.get("temperature", 1.0))
    threshold = float(cal.get("threshold", 0.5))
    target_fpr = cal.get("target_fpr")

    header = {
        "format": "T9ED",
        "version": T9ED_VERSION,
        "arch": "char_cnn",
        "vocab": list(TOKENS),
        "vocab_size": len(TOKENS),
        "max_len": int(max_len),
        "emb_dim": int(model.emb_dim),
        "convs": [
            {"in": int(model.emb_dim), "out": int(c), "kernel": int(k)}
            for c, k in zip(model.channels, model.kernels)
        ],
        "pooling": "max_avg",
        "activation": "gelu_exact",
        "hidden_dim": int(model.hidden_dim),
        "dropout": float(model.dropout),
        "calibration": {
            "temperature": temperature,
            "threshold": threshold,
            "target_fpr": target_fpr,
        },
        "metadata": metadata or {},
    }
    header_bytes = json.dumps(header, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")

    # Canonical payload order: embedding, then each conv (weights, scales, bias), fc1, fc2.
    order: list[str] = ["emb_weights", "emb_scales"]
    for i in range(len(model.convs)):
        order.extend([f"conv{i}_weights", f"conv{i}_scales", f"conv{i}_bias"])
    order.extend(["fc1_weights", "fc1_scales", "fc1_bias", "fc2_weights", "fc2_scales", "fc2_bias"])
    payload = b"".join(blobs[name] for name in order)

    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(out.suffix + ".tmp")
    with open(tmp, "wb") as f:
        f.write(T9ED_MAGIC)
        f.write(struct.pack("<HI", T9ED_VERSION, len(header_bytes)))
        f.write(header_bytes)
        f.write(payload)
    os.replace(tmp, out)

    # Quantization error and probe parity data use the dequantized model, which
    # is bit-exact with what the JS runtime computes from the int8 payload.
    probe_list = list(probe_tokens or [])
    if not probe_list:
        probe_list = ["привет", "првиет", "hello", "hlelo", "API-ключ", "ghbdtn", "Zylora", "Docker"]
    probe_list = probe_list[:MAX_PROBE_TOKENS]
    q_logits = predict_logits(deq_model, probe_list, max_len=max_len)
    fp_logits = predict_logits(model, probe_list, max_len=max_len)
    q_probs = sigmoid(q_logits / max(1e-6, temperature))
    diff = np.abs(q_logits - fp_logits) if len(probe_list) else np.zeros(1)
    probe = {
        "format": "T9ED-probe-v1",
        "model_sha256": sha256_file(out),
        "model_bytes": out.stat().st_size,
        "temperature": temperature,
        "threshold": threshold,
        "tokens": probe_list,
        "expected_logits": [float(x) for x in q_logits],
        "expected_probs": [float(x) for x in q_probs],
        "fp32_logits": [float(x) for x in fp_logits],
        "max_abs_logit_diff_fp32_vs_int8": float(np.max(diff)) if len(probe_list) else 0.0,
        "mean_abs_logit_diff_fp32_vs_int8": float(np.mean(diff)) if len(probe_list) else 0.0,
    }
    probe_path = out.with_suffix(out.suffix + ".probe.json")
    write_json(probe_path, probe)
    report = {
        "model_path": str(out),
        "model_bytes": out.stat().st_size,
        "model_sha256": probe["model_sha256"],
        "probe_path": str(probe_path),
        "header_bytes": len(header_bytes),
        "payload_bytes": len(payload),
        "max_abs_logit_diff_fp32_vs_int8": probe["max_abs_logit_diff_fp32_vs_int8"],
        "mean_abs_logit_diff_fp32_vs_int8": probe["mean_abs_logit_diff_fp32_vs_int8"],
        "dequantized_model": deq_model,
    }
    return report


def make_probe_tokens(splits: dict[str, list[dict[str, Any]]], limit: int = 72) -> list[str]:
    """Deterministic probe sample covering clean/error, categories and scripts."""
    tokens: list[str] = []
    seen: set[str] = set()
    for split in ("test", "val", "train"):
        recs = splits.get(split, [])
        if not recs:
            continue
        for rec in recs:
            tok = rec["token"]
            if tok in seen:
                continue
            seen.add(tok)
            tokens.append(tok)
            if len(tokens) >= limit:
                return tokens
    return tokens
