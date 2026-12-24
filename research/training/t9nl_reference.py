"""Independent Python dequantizer/reference for T9NL v1 bytes.

This module parses the actual exported bytes (all int8/int16 sections with
their scales) and reconstructs the exact quantized model used by the JS
parser. It does not read a training checkpoint and never substitutes an FP32
PyTorch model for the quantized reference.
"""
from __future__ import annotations

import gzip
import struct
from pathlib import Path

import numpy as np
import torch

HEADER = struct.Struct("<4sHHHHHHiiiiiiif")
SPECIAL_COUNT = 5


class T9NLReferenceError(ValueError):
    pass


def _check(condition, message):
    if not condition:
        raise T9NLReferenceError(message)


def load_t9nl_bytes(raw: bytes):
    """Parse all T9NL v1 sections and return exact dequantized tensors."""
    _check(type(raw) is bytes and len(raw) >= 48, "truncated T9NL bytes")
    (magic, version, dim, ffn_dim, num_layers, num_heads, topic_hidden_dim,
     vocab_size, special_count, ru_count, en_count, words_byte_len,
     words_padded_len, dense_byte_len, logit_scale) = HEADER.unpack_from(raw, 0)
    _check(magic == b"T9NL" and version == 1, "T9NL magic/version mismatch")
    _check(16 <= dim <= 512 and dim % 4 == 0, "invalid dim")
    _check(16 <= ffn_dim <= 2048 and ffn_dim % 4 == 0, "invalid ffn_dim")
    _check(1 <= num_layers <= 6, "invalid num_layers")
    _check(1 <= num_heads <= 16 and dim % num_heads == 0, "invalid num_heads")
    head_dim = dim // num_heads
    _check(head_dim % 2 == 0, "invalid head_dim")
    _check(8 <= topic_hidden_dim <= 512 and topic_hidden_dim % 4 == 0,
           "invalid topic_hidden_dim")
    _check(vocab_size > 0 and special_count >= 5 and ru_count >= 0 and en_count >= 0
           and special_count + ru_count + en_count == vocab_size, "invalid vocab counts")
    _check(words_byte_len >= 0 and words_padded_len >= words_byte_len,
           "invalid words lengths")
    _check(dense_byte_len > 0, "invalid dense byte length")
    _check(np.isfinite(logit_scale) and logit_scale > 0, "invalid logit scale")
    bias_aligned = (vocab_size * 2 + 3) & ~3
    expected_total = (
        48 + words_padded_len + vocab_size * 4 + 4 + bias_aligned
        + vocab_size * dim + dense_byte_len
    )
    _check(expected_total == len(raw), "T9NL total byte length mismatch")

    offset = 48
    words_bytes = raw[offset:offset + words_byte_len]
    try:
        words_text = words_bytes.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise T9NLReferenceError("invalid UTF-8 words section") from exc
    words = words_text.split("\n")
    _check(len(words) == vocab_size, "word count mismatch")
    _check(len(set(words)) == vocab_size, "duplicate words in T9NL vocab")
    offset += words_padded_len
    ru_map = {words[i]: i for i in range(special_count, special_count + ru_count)}
    en_map = {words[i]: i for i in range(special_count + ru_count, vocab_size)}

    emb_scales = np.frombuffer(raw, dtype="<f4", count=vocab_size, offset=offset).astype(
        np.float32, copy=True)
    offset += vocab_size * 4
    bias_scale = struct.unpack_from("<f", raw, offset)[0]
    offset += 4
    bias_q = np.frombuffer(raw, dtype="<i2", count=vocab_size, offset=offset).astype(
        np.float32, copy=True)
    offset += bias_aligned
    emb_q = np.frombuffer(raw, dtype=np.int8, count=vocab_size * dim, offset=offset).reshape(
        vocab_size, dim)
    emb = (emb_q.astype(np.float32) * emb_scales[:, None]).astype(np.float32)
    offset += vocab_size * dim

    def read_f32(count):
        nonlocal offset
        arr = np.frombuffer(raw, dtype="<f4", count=count, offset=offset).astype(
            np.float32, copy=True)
        offset += count * 4
        return arr

    def read_qmat(rows, cols):
        nonlocal offset
        scales = read_f32(rows)
        q = np.frombuffer(raw, dtype=np.int8, count=rows * cols, offset=offset).reshape(rows, cols)
        offset += ((rows * cols + 3) & ~3)
        return (q.astype(np.float32) * scales[:, None]).astype(np.float32)

    state = {
        "emb.weight": torch.from_numpy(emb),
        "vocab_bias": torch.from_numpy((bias_q * float(bias_scale)).astype(np.float32)),
    }
    state["w_in.weight"] = torch.from_numpy(read_qmat(dim, dim))
    state["w_in.bias"] = torch.from_numpy(read_f32(dim))
    state["norm_in.weight"] = torch.from_numpy(read_f32(dim))
    layers = []
    for _ in range(num_layers):
        layer = {}
        layer["ln1.weight"] = read_f32(dim)
        layer["wq.weight"] = read_qmat(dim, dim)
        layer["wk.weight"] = read_qmat(dim, dim)
        layer["wv.weight"] = read_qmat(dim, dim)
        layer["wo.weight"] = read_qmat(dim, dim)
        layer["ln2.weight"] = read_f32(dim)
        layer["w1.weight"] = read_qmat(ffn_dim, dim)
        layer["w1.bias"] = read_f32(ffn_dim)
        layer["w2.weight"] = read_qmat(dim, ffn_dim)
        layer["w2.bias"] = read_f32(dim)
        layers.append(layer)
    for idx, layer in enumerate(layers):
        for name, value in layer.items():
            state[f"layers.{idx}.{name}"] = torch.from_numpy(value)
    state["ln_seq.weight"] = torch.from_numpy(read_f32(dim))
    state["ln_topic.weight"] = torch.from_numpy(read_f32(dim))
    state["wt1.weight"] = torch.from_numpy(read_qmat(topic_hidden_dim, dim))
    state["wt1.bias"] = torch.from_numpy(read_f32(topic_hidden_dim))
    state["wt2.weight"] = torch.from_numpy(read_qmat(dim, topic_hidden_dim))
    state["wt2.bias"] = torch.from_numpy(read_f32(dim))
    state["wg.weight"] = torch.from_numpy(read_qmat(dim, dim * 2))
    state["wg.bias"] = torch.from_numpy(read_f32(dim))
    state["ln_out.weight"] = torch.from_numpy(read_f32(dim))
    state["w_out.weight"] = torch.from_numpy(read_qmat(dim, dim))
    state["w_out.bias"] = torch.from_numpy(read_f32(dim))

    _check(offset == len(raw), "T9NL trailing bytes after dense core")
    meta = {
        "version": version,
        "dim": dim,
        "ffn_dim": ffn_dim,
        "num_layers": num_layers,
        "num_heads": num_heads,
        "topic_hidden_dim": topic_hidden_dim,
        "vocab_size": vocab_size,
        "special_count": special_count,
        "ru_count": ru_count,
        "en_count": en_count,
        "words_byte_len": words_byte_len,
        "words_padded_len": words_padded_len,
        "dense_byte_len": dense_byte_len,
        "logit_scale": float(logit_scale),
        "words": words,
        "ru_map": ru_map,
        "en_map": en_map,
    }
    return meta, state


def load_t9nl_gz(path):
    data = gzip.decompress(Path(path).read_bytes())
    return load_t9nl_bytes(data)


def build_model(meta, state):
    from g2_to_v2_adapter import _load_train_module
    t9 = _load_train_module()
    model = t9.T9NeuralReranker(
        vocab_size=meta["vocab_size"],
        dim=meta["dim"],
        ffn_dim=meta["ffn_dim"],
        num_layers=meta["num_layers"],
        num_heads=meta["num_heads"],
        topic_hidden_dim=meta["topic_hidden_dim"],
    )
    model.load_state_dict(state, strict=True)
    model.eval()
    return t9, model


def resolve_topic_ids(meta, topic_words, lang, t9):
    """Apply the same small topic-word filter as JS computeNeuralContextQuery."""
    out = []
    seen = set()
    stop = getattr(t9, "TOPIC_STOPWORDS", set())
    for raw in list(topic_words or [])[:20]:
        word = str(raw or "").strip().lower()
        if len(word) < 3:
            continue
        folded = word.replace("ё", "е")
        if word in stop or folded in stop:
            continue
        if lang == "ru":
            tid = meta["ru_map"].get(folded)
        else:
            tid = meta["en_map"].get(word)
        if tid is not None and tid >= meta["special_count"] and tid not in seen:
            seen.add(tid)
            out.append(tid)
            if len(out) >= 10:
                break
    return out


@torch.no_grad()
def score_probe(meta, state, probe, *, t9=None, model=None):
    """Exact quantized Python reference for one probe."""
    if t9 is None or model is None:
        t9, model = build_model(meta, state)
    ctx_ids = list(probe["ctx_ids"])
    check = len(ctx_ids) > 0
    if not check:
        raise T9NLReferenceError("probe has empty ctx_ids")
    lang = probe["lang"]
    if "topic_ids" in probe and probe["topic_ids"] is not None:
        topic_ids = [int(x) for x in probe["topic_ids"]]
    else:
        topic_ids = resolve_topic_ids(meta, probe.get("topic_words"), lang, t9)
    device = torch.device("cpu")
    x = torch.tensor([ctx_ids], dtype=torch.long, device=device)
    if topic_ids:
        t_tensor = torch.tensor([topic_ids], dtype=torch.long, device=device)
        tm = torch.tensor([True], dtype=torch.bool, device=device)
    else:
        t_tensor = torch.zeros((1, 1), dtype=torch.long, device=device)
        tm = torch.tensor([False], dtype=torch.bool, device=device)
    seq_len = min(len(ctx_ids), 9)
    x = x[:, :seq_len]
    # JS computeNeuralContextQuery clips context to NEURAL_MAX_SEQ_LEN=9.
    cos, sin = t9.precompute_rope(seq_len, meta["dim"] // meta["num_heads"], device)
    mask = t9.build_banded_causal_mask(seq_len, 9, device)
    q = model.forward_queries(x, t_tensor, tm, cos, sin, mask)[0, -1]
    scores = {}
    for cand in probe["cands"]:
        cid = int(cand["id"])
        if cid < 0 or cid >= meta["vocab_size"]:
            raise T9NLReferenceError("candidate id outside vocab")
        scores[cand["word"]] = float(
            torch.dot(q, model.emb.weight[cid]).item()
            + model.vocab_bias[cid].item()
        )
    return {
        "scores": scores,
        "topic_ids": topic_ids,
    }
