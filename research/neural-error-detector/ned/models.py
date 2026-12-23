"""PyTorch architectures compared in the Neural Error Detector study."""

from __future__ import annotations

from typing import Any

import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.nn.utils.rnn import pack_padded_sequence

from .vocab import PAD_ID, VOCAB_SIZE

ARCHITECTURES = (
    "char_cnn",
    "char_bigru",
    "char_transformer",
    "feature_logreg",
    "feature_mlp",
    "hybrid_cnn_mlp",
)
FEATURE_ARCHS = ("feature_logreg", "feature_mlp")
HYBRID_ARCHS = ("hybrid_cnn_mlp",)


class CharCNN(nn.Module):
    """Multi-kernel character CNN (TextCNN-style) for short word tokens."""

    def __init__(
        self,
        vocab_size: int = VOCAB_SIZE,
        emb_dim: int = 32,
        channels: tuple[int, ...] | list[int] = (64, 64, 64),
        kernels: tuple[int, ...] | list[int] = (3, 5, 7),
        hidden_dim: int = 64,
        dropout: float = 0.1,
    ) -> None:
        super().__init__()
        assert len(channels) == len(kernels) and len(channels) >= 1
        assert all(int(k) % 2 == 1 for k in kernels), "kernels must be odd for same-length padding"
        self.arch = "char_cnn"
        self.emb = nn.Embedding(vocab_size, emb_dim, padding_idx=PAD_ID)
        self.convs = nn.ModuleList(
            [nn.Conv1d(emb_dim, int(c), int(k), padding=int(k) // 2) for c, k in zip(channels, kernels)]
        )
        self.channels = [int(c) for c in channels]
        self.kernels = [int(k) for k in kernels]
        pooled_dim = 2 * sum(self.channels)
        self.drop = nn.Dropout(dropout)
        self.fc1 = nn.Linear(pooled_dim, hidden_dim)
        self.fc2 = nn.Linear(hidden_dim, 1)
        self.emb_dim = int(emb_dim)
        self.hidden_dim = int(hidden_dim)
        self.dropout = float(dropout)

    def forward(self, ids: torch.Tensor) -> torch.Tensor:
        mask = ids.ne(PAD_ID).unsqueeze(1)  # [B, 1, T]
        x = self.emb(ids).transpose(1, 2)  # [B, E, T]
        x = x * mask.to(dtype=x.dtype)
        pooled: list[torch.Tensor] = []
        denom = mask.sum(dim=2).clamp(min=1).to(dtype=x.dtype)  # [B, 1]
        for conv in self.convs:
            y = F.gelu(conv(x))
            y = y * mask.to(dtype=y.dtype)
            y_max = y.masked_fill(~mask, -1e4).max(dim=2).values
            y_avg = y.sum(dim=2) / denom
            pooled.append(y_max)
            pooled.append(y_avg)
        h = torch.cat(pooled, dim=1)
        h = self.drop(h)
        h = F.gelu(self.fc1(h))
        h = self.drop(h)
        return self.fc2(h).squeeze(-1)


class CharBiGRU(nn.Module):
    """Bidirectional GRU over character embeddings."""

    def __init__(
        self,
        vocab_size: int = VOCAB_SIZE,
        emb_dim: int = 32,
        hidden_dim: int = 64,
        num_layers: int = 1,
        dense_dim: int = 64,
        dropout: float = 0.1,
    ) -> None:
        super().__init__()
        self.arch = "char_bigru"
        self.emb = nn.Embedding(vocab_size, emb_dim, padding_idx=PAD_ID)
        self.gru = nn.GRU(
            input_size=emb_dim,
            hidden_size=hidden_dim,
            num_layers=num_layers,
            batch_first=True,
            bidirectional=True,
            dropout=dropout if num_layers > 1 else 0.0,
        )
        self.emb_dim = int(emb_dim)
        self.hidden_dim = int(hidden_dim)
        self.num_layers = int(num_layers)
        self.dense_dim = int(dense_dim)
        self.dropout = float(dropout)
        self.drop = nn.Dropout(dropout)
        self.fc1 = nn.Linear(2 * hidden_dim, dense_dim)
        self.fc2 = nn.Linear(dense_dim, 1)

    def forward(self, ids: torch.Tensor) -> torch.Tensor:
        mask = ids.ne(PAD_ID)
        lengths = mask.sum(dim=1).clamp(min=1).cpu()
        x = self.emb(ids) * mask.unsqueeze(-1).to(dtype=torch.float32)
        x = self.drop(x)
        packed = pack_padded_sequence(x, lengths, batch_first=True, enforce_sorted=False)
        _, h_n = self.gru(packed)  # [layers*2, B, H]
        h = torch.cat([h_n[-2], h_n[-1]], dim=1)
        h = self.drop(h)
        h = F.gelu(self.fc1(h))
        h = self.drop(h)
        return self.fc2(h).squeeze(-1)


class CharTransformer(nn.Module):
    """Compact character-level Transformer encoder (BOS pooling)."""

    def __init__(
        self,
        vocab_size: int = VOCAB_SIZE,
        emb_dim: int = 48,
        num_heads: int = 4,
        num_layers: int = 2,
        ffn_dim: int = 96,
        dense_dim: int = 64,
        dropout: float = 0.1,
        max_len: int = 36,
    ) -> None:
        super().__init__()
        assert emb_dim % num_heads == 0, "emb_dim must be divisible by num_heads"
        self.arch = "char_transformer"
        self.emb_dim = int(emb_dim)
        self.num_heads = int(num_heads)
        self.num_layers = int(num_layers)
        self.ffn_dim = int(ffn_dim)
        self.dense_dim = int(dense_dim)
        self.max_len = int(max_len)
        self.dropout = float(dropout)
        self.emb = nn.Embedding(vocab_size, emb_dim, padding_idx=PAD_ID)
        self.pos = nn.Embedding(max_len, emb_dim)
        layer = nn.TransformerEncoderLayer(
            d_model=emb_dim,
            nhead=num_heads,
            dim_feedforward=ffn_dim,
            dropout=dropout,
            activation="gelu",
            batch_first=True,
            norm_first=True,
        )
        self.encoder = nn.TransformerEncoder(layer, num_layers=num_layers, enable_nested_tensor=False)
        self.norm = nn.LayerNorm(emb_dim)
        self.drop = nn.Dropout(dropout)
        self.fc1 = nn.Linear(emb_dim, dense_dim)
        self.fc2 = nn.Linear(dense_dim, 1)

    def forward(self, ids: torch.Tensor) -> torch.Tensor:
        b, t = ids.shape
        if t > self.max_len:
            ids = ids[:, : self.max_len]
            t = self.max_len
        pad_mask = ids.eq(PAD_ID)
        pos = torch.arange(t, device=ids.device).unsqueeze(0).expand(b, t)
        x = self.emb(ids) + self.pos(pos)
        x = self.drop(x)
        x = self.encoder(x, src_key_padding_mask=pad_mask)
        h = self.norm(x[:, 0, :])
        h = self.drop(h)
        h = F.gelu(self.fc1(h))
        h = self.drop(h)
        return self.fc2(h).squeeze(-1)


class HybridCNNMLP(nn.Module):
    """Compact hybrid: character CNN branch fused with engine-feature MLP branch.

    The char branch is a smaller TextCNN pooling representation; the feature
    branch is a single GELU projection of the 36 standardized engine features;
    both are concatenated into one linear logit.  All matrices are suitable
    for per-row INT8 export (T9ED v2) and pure-JS inference.
    """

    def __init__(
        self,
        vocab_size: int = VOCAB_SIZE,
        emb_dim: int = 24,
        channels: tuple[int, ...] | list[int] = (32, 48, 64),
        kernels: tuple[int, ...] | list[int] = (3, 5, 7),
        char_dim: int = 48,
        feat_dim: int = 48,
        feature_dim: int = 36,
        dropout: float = 0.1,
    ) -> None:
        super().__init__()
        assert len(channels) == len(kernels) and len(channels) >= 1
        assert all(int(k) % 2 == 1 for k in kernels), "kernels must be odd for same-length padding"
        if feature_dim <= 0:
            raise ValueError("feature_dim required for hybrid_cnn_mlp")
        self.arch = "hybrid_cnn_mlp"
        self.emb = nn.Embedding(vocab_size, emb_dim, padding_idx=PAD_ID)
        self.convs = nn.ModuleList(
            [nn.Conv1d(emb_dim, int(c), int(k), padding=int(k) // 2) for c, k in zip(channels, kernels)]
        )
        self.channels = [int(c) for c in channels]
        self.kernels = [int(k) for k in kernels]
        pooled_dim = 2 * sum(self.channels)
        self.emb_dim = int(emb_dim)
        self.char_dim = int(char_dim)
        self.feat_dim = int(feat_dim)
        self.feature_dim = int(feature_dim)
        self.dropout = float(dropout)
        self.char_proj = nn.Linear(pooled_dim, self.char_dim)
        self.feat_fc1 = nn.Linear(self.feature_dim, self.feat_dim)
        self.head = nn.Linear(self.char_dim + self.feat_dim, 1)
        self.drop = nn.Dropout(dropout)

    def _char_pooled(self, ids: torch.Tensor) -> torch.Tensor:
        mask = ids.ne(PAD_ID).unsqueeze(1)  # [B, 1, T]
        x = self.emb(ids).transpose(1, 2)  # [B, E, T]
        x = x * mask.to(dtype=x.dtype)
        pooled: list[torch.Tensor] = []
        denom = mask.sum(dim=2).clamp(min=1).to(dtype=x.dtype)
        for conv in self.convs:
            y = F.gelu(conv(x))
            y = y * mask.to(dtype=y.dtype)
            y_max = y.masked_fill(~mask, -1e4).max(dim=2).values
            y_avg = y.sum(dim=2) / denom
            pooled.append(y_max)
            pooled.append(y_avg)
        return torch.cat(pooled, dim=1)

    def forward(self, ids: torch.Tensor, features: torch.Tensor) -> torch.Tensor:
        pooled = self._char_pooled(ids)
        h_char = self.drop(F.gelu(self.char_proj(pooled)))
        h_feat = self.drop(F.gelu(self.feat_fc1(features)))
        fused = torch.cat([h_char, h_feat], dim=1)
        return self.head(fused).squeeze(-1)


class FeatureClassifier(nn.Module):
    """Logistic regression (hidden_dim=0) or small MLP on engine features."""

    def __init__(self, in_dim: int, hidden_dim: int = 0, dropout: float = 0.1) -> None:
        super().__init__()
        self.arch = "feature_logreg" if hidden_dim <= 0 else "feature_mlp"
        self.in_dim = int(in_dim)
        self.hidden_dim = int(hidden_dim)
        self.dropout = float(dropout)
        if hidden_dim > 0:
            self.fc1 = nn.Linear(in_dim, hidden_dim)
            self.drop = nn.Dropout(dropout)
            self.fc2 = nn.Linear(hidden_dim, 1)
        else:
            self.fc = nn.Linear(in_dim, 1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        if self.hidden_dim > 0:
            h = F.gelu(self.fc1(x))
            h = self.drop(h)
            return self.fc2(h).squeeze(-1)
        return self.fc(x).squeeze(-1)


def build_model(arch: str, model_cfg: dict[str, Any], feature_dim: int = 0, vocab_size: int = VOCAB_SIZE) -> nn.Module:
    if arch == "char_cnn":
        return CharCNN(
            vocab_size=vocab_size,
            emb_dim=int(model_cfg.get("emb_dim", 32)),
            channels=list(model_cfg.get("channels", [64, 64, 64])),
            kernels=list(model_cfg.get("kernels", [3, 5, 7])),
            hidden_dim=int(model_cfg.get("hidden_dim", 64)),
            dropout=float(model_cfg.get("dropout", 0.1)),
        )
    if arch == "char_bigru":
        return CharBiGRU(
            vocab_size=vocab_size,
            emb_dim=int(model_cfg.get("emb_dim", 32)),
            hidden_dim=int(model_cfg.get("hidden_dim", 64)),
            num_layers=int(model_cfg.get("num_layers", 1)),
            dense_dim=int(model_cfg.get("dense_dim", 64)),
            dropout=float(model_cfg.get("dropout", 0.1)),
        )
    if arch == "char_transformer":
        return CharTransformer(
            vocab_size=vocab_size,
            emb_dim=int(model_cfg.get("emb_dim", 48)),
            num_heads=int(model_cfg.get("num_heads", 4)),
            num_layers=int(model_cfg.get("num_layers", 2)),
            ffn_dim=int(model_cfg.get("ffn_dim", 96)),
            dense_dim=int(model_cfg.get("dense_dim", 64)),
            dropout=float(model_cfg.get("dropout", 0.1)),
            max_len=int(model_cfg.get("max_len", 36)),
        )
    if arch == "hybrid_cnn_mlp":
        if feature_dim <= 0:
            raise ValueError(f"feature_dim required for {arch}")
        return HybridCNNMLP(
            vocab_size=vocab_size,
            emb_dim=int(model_cfg.get("emb_dim", 24)),
            channels=list(model_cfg.get("channels", [32, 48, 64])),
            kernels=list(model_cfg.get("kernels", [3, 5, 7])),
            char_dim=int(model_cfg.get("char_dim", 48)),
            feat_dim=int(model_cfg.get("feat_dim", 48)),
            feature_dim=int(feature_dim),
            dropout=float(model_cfg.get("dropout", 0.1)),
        )
    if arch in ("feature_logreg", "feature_mlp"):
        if feature_dim <= 0:
            raise ValueError(f"feature_dim required for {arch}")
        hidden = int(model_cfg.get("hidden_dim", 0)) if arch == "feature_logreg" else int(model_cfg.get("hidden_dim", 64))
        if arch == "feature_logreg":
            hidden = 0
        return FeatureClassifier(feature_dim, hidden_dim=hidden, dropout=float(model_cfg.get("dropout", 0.1)))
    raise ValueError(f"unknown architecture: {arch}")


def count_parameters(model: nn.Module) -> int:
    return sum(p.numel() for p in model.parameters())


def estimate_int8_size_bytes(model: nn.Module) -> int:
    """Estimate exported size: int8 dense/embedding weights + fp32 biases/scales/vectors."""
    total = 0
    for name, p in model.named_parameters():
        n = p.numel()
        if p.ndim >= 2 and "norm" not in name.lower():
            # int8 matrix + fp32 per-row scale (rows along first dim)
            total += n + p.shape[0] * 4
        else:
            total += n * 4
    return total


def get_model_metadata(model: nn.Module) -> dict[str, Any]:
    meta: dict[str, Any] = {
        "arch": getattr(model, "arch", model.__class__.__name__),
        "parameter_count": count_parameters(model),
        "estimated_int8_bytes": estimate_int8_size_bytes(model),
    }
    for attr in (
        "emb_dim",
        "channels",
        "kernels",
        "hidden_dim",
        "num_layers",
        "dense_dim",
        "num_heads",
        "ffn_dim",
        "max_len",
        "in_dim",
        "feature_dim",
        "char_dim",
        "feat_dim",
        "dropout",
    ):
        if hasattr(model, attr):
            meta[attr] = getattr(model, attr)
    return meta
