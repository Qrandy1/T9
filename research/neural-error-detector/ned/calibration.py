"""Metrics, confidence calibration and conservative threshold selection."""

from __future__ import annotations

import math
from typing import Any

import numpy as np


def sigmoid(x: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=np.float64)
    out = np.empty_like(x)
    pos = x >= 0
    out[pos] = 1.0 / (1.0 + np.exp(-x[pos]))
    ex = np.exp(x[~pos])
    out[~pos] = ex / (1.0 + ex)
    return out


def binary_metrics(labels: np.ndarray, probs: np.ndarray, threshold: float) -> dict[str, Any]:
    y = np.asarray(labels, dtype=np.int64)
    p = np.asarray(probs, dtype=np.float64)
    pred = (p >= threshold).astype(np.int64)
    tp = int(np.sum((pred == 1) & (y == 1)))
    fp = int(np.sum((pred == 1) & (y == 0)))
    tn = int(np.sum((pred == 0) & (y == 0)))
    fn = int(np.sum((pred == 0) & (y == 1)))
    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    fpr = fp / (fp + tn) if (fp + tn) > 0 else 0.0
    tpr = recall
    accuracy = (tp + tn) / max(1, len(y))
    specificity = tn / (tn + fp) if (tn + fp) > 0 else 0.0
    balanced_acc = 0.5 * (tpr + specificity)
    return {
        "threshold": float(threshold),
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "fpr": fpr,
        "tpr": tpr,
        "specificity": specificity,
        "accuracy": accuracy,
        "balanced_accuracy": balanced_acc,
        "support": int(len(y)),
        "positives": int(np.sum(y == 1)),
        "negatives": int(np.sum(y == 0)),
    }


def roc_auc(labels: np.ndarray, scores: np.ndarray) -> float:
    y = np.asarray(labels, dtype=np.int64)
    s = np.asarray(scores, dtype=np.float64)
    n_pos = int(np.sum(y == 1))
    n_neg = int(np.sum(y == 0))
    if n_pos == 0 or n_neg == 0:
        return 0.0
    order = np.argsort(s, kind="mergesort")
    ranks = np.empty(len(s), dtype=np.float64)
    sorted_s = s[order]
    i = 0
    while i < len(s):
        j = i + 1
        while j < len(s) and sorted_s[j] == sorted_s[i]:
            j += 1
        avg_rank = 0.5 * (i + 1 + j)
        ranks[order[i:j]] = avg_rank
        i = j
    sum_pos_ranks = float(np.sum(ranks[y == 1]))
    return (sum_pos_ranks - n_pos * (n_pos + 1) / 2.0) / (n_pos * n_neg)


def average_precision(labels: np.ndarray, scores: np.ndarray) -> float:
    y = np.asarray(labels, dtype=np.int64)
    s = np.asarray(scores, dtype=np.float64)
    n_pos = int(np.sum(y == 1))
    if n_pos == 0:
        return 0.0
    order = np.argsort(-s, kind="mergesort")
    y_sorted = y[order]
    tp_cum = np.cumsum(y_sorted)
    precisions = tp_cum / np.arange(1, len(y) + 1)
    return float(np.sum(precisions * y_sorted) / n_pos)


def nll(labels: np.ndarray, probs: np.ndarray) -> float:
    y = np.asarray(labels, dtype=np.float64)
    p = np.clip(np.asarray(probs, dtype=np.float64), 1e-12, 1.0 - 1e-12)
    return float(-np.mean(y * np.log(p) + (1.0 - y) * np.log(1.0 - p)))


def brier_score(labels: np.ndarray, probs: np.ndarray) -> float:
    y = np.asarray(labels, dtype=np.float64)
    p = np.asarray(probs, dtype=np.float64)
    return float(np.mean((p - y) ** 2))


def reliability_bins(labels: np.ndarray, probs: np.ndarray, n_bins: int = 15) -> list[dict[str, Any]]:
    y = np.asarray(labels, dtype=np.float64)
    p = np.asarray(probs, dtype=np.float64)
    bins: list[dict[str, Any]] = []
    edges = np.linspace(0.0, 1.0, n_bins + 1)
    for i in range(n_bins):
        lo, hi = float(edges[i]), float(edges[i + 1])
        if i == n_bins - 1:
            mask = (p >= lo) & (p <= hi)
        else:
            mask = (p >= lo) & (p < hi)
        count = int(np.sum(mask))
        if count == 0:
            bins.append({"lo": lo, "hi": hi, "count": 0, "mean_conf": 0.0, "accuracy": 0.0, "gap": 0.0})
        else:
            mean_conf = float(np.mean(p[mask]))
            acc = float(np.mean(y[mask]))
            bins.append(
                {
                    "lo": lo,
                    "hi": hi,
                    "count": count,
                    "mean_conf": mean_conf,
                    "accuracy": acc,
                    "gap": abs(mean_conf - acc),
                }
            )
    return bins


def expected_calibration_error(labels: np.ndarray, probs: np.ndarray, n_bins: int = 15) -> float:
    bins = reliability_bins(labels, probs, n_bins=n_bins)
    total = max(1, len(labels))
    return float(sum((b["count"] / total) * b["gap"] for b in bins))


def fit_temperature(logits: np.ndarray, labels: np.ndarray) -> float:
    """Fit scalar temperature T>0 minimizing validation NLL (Platt-style scaling)."""
    logits_np = np.asarray(logits, dtype=np.float64)
    labels_np = np.asarray(labels, dtype=np.float64)
    if len(logits_np) == 0:
        return 1.0
    try:
        import torch

        logits_t = torch.tensor(logits_np, dtype=torch.float64)
        labels_t = torch.tensor(labels_np, dtype=torch.float64)
        # Parameterize T = exp(log_t) so it stays positive.
        log_t = torch.zeros((), dtype=torch.float64, requires_grad=True)
        opt = torch.optim.LBFGS([log_t], lr=0.2, max_iter=120, line_search_fn="strong_wolfe")

        def closure() -> torch.Tensor:
            opt.zero_grad()
            t = torch.exp(log_t).clamp(min=1e-3, max=1e3)
            loss = torch.nn.functional.binary_cross_entropy_with_logits(logits_t / t, labels_t)
            loss.backward()
            return loss

        opt.step(closure)
        t_val = float(torch.exp(log_t).clamp(min=0.05, max=20.0).item())
        if not math.isfinite(t_val):
            return 1.0
        return max(0.05, min(20.0, t_val))
    except Exception:
        # Deterministic grid fallback (no torch dependency)
        grid = np.exp(np.linspace(math.log(0.1), math.log(10.0), 121))
        best_t = 1.0
        best_loss = float("inf")
        for t in grid:
            loss = nll(labels_np, sigmoid(logits_np / t))
            if loss < best_loss:
                best_loss = loss
                best_t = float(t)
        return best_t


def threshold_for_target_fpr(
    labels: np.ndarray,
    probs: np.ndarray,
    target_fpr: float,
    tie_prefer_high_threshold: bool = True,
) -> float:
    """Highest recall threshold whose validation FPR does not exceed target_fpr.

    Ties in recall are resolved towards a higher threshold, i.e. fewer false
    interventions.  A threshold above 1.0 is always available (predict nothing).
    """
    y = np.asarray(labels, dtype=np.int64)
    p = np.asarray(probs, dtype=np.float64)
    candidates = np.unique(np.concatenate([p, np.array([0.0, 1.0, float(p.max()) + 1.0 if len(p) else 1.0])]))
    best_t = float(max(1.0, float(p.max()) + 1.0)) if len(p) else 1.0
    best_key = (-1.0, -best_t)  # (recall, threshold)
    for t in candidates:
        m = binary_metrics(y, p, float(t))
        if m["fpr"] <= float(target_fpr) + 1e-12:
            key = (m["recall"], float(t)) if tie_prefer_high_threshold else (m["recall"], -float(t))
            if key > best_key:
                best_key = key
                best_t = float(t)
    # Threshold 1.0+epsilon predicts all negatives; ensure it is returned if
    # no probabilistic threshold is safe enough for a target of exactly 0.
    if target_fpr <= 0.0:
        m_best = binary_metrics(y, p, best_t)
        if m_best["fpr"] > 0.0:
            return float(p.max()) + 1e-6 if len(p) else 1.0
    return best_t


def threshold_for_max_f1(labels: np.ndarray, probs: np.ndarray) -> float:
    y = np.asarray(labels, dtype=np.int64)
    p = np.asarray(probs, dtype=np.float64)
    candidates = np.unique(np.concatenate([p, np.array([0.5])]))
    best_t = 0.5
    best_key = (-1.0, -1.0)
    for t in candidates:
        m = binary_metrics(y, p, float(t))
        key = (m["f1"], m["recall"])
        if key > best_key:
            best_key = key
            best_t = float(t)
    return best_t


def evaluate_logits(
    logits: np.ndarray,
    labels: np.ndarray,
    temperature: float = 1.0,
    threshold: float = 0.5,
) -> dict[str, Any]:
    logits = np.asarray(logits, dtype=np.float64)
    labels = np.asarray(labels, dtype=np.int64)
    probs = sigmoid(logits / max(1e-6, float(temperature)))
    probs_raw = sigmoid(logits)
    metrics = binary_metrics(labels, probs, threshold)
    return {
        "threshold": float(threshold),
        "temperature": float(temperature),
        "metrics": metrics,
        "roc_auc": roc_auc(labels, probs),
        "average_precision": average_precision(labels, probs),
        "nll": nll(labels, probs),
        "nll_uncalibrated": nll(labels, probs_raw),
        "brier": brier_score(labels, probs),
        "ece": expected_calibration_error(labels, probs, n_bins=15),
        "ece_uncalibrated": expected_calibration_error(labels, probs_raw, n_bins=15),
        "reliability_bins": reliability_bins(labels, probs, n_bins=15),
        "positive_rate": float(np.mean(labels == 1)) if len(labels) else 0.0,
        "predicted_positive_rate": float(np.mean(probs >= threshold)) if len(probs) else 0.0,
    }


def _fpr_key(target_fpr: float) -> str:
    """Stable key preserving 0.005 vs 0.01 (unlike fixed 2-decimal rounding)."""
    return f"{float(target_fpr):g}"


def calibration_report(
    val_logits: np.ndarray,
    val_labels: np.ndarray,
    test_logits: np.ndarray,
    test_labels: np.ndarray,
    target_fprs: tuple[float, ...] = (0.01, 0.02, 0.05),
    primary_target_fpr: float = 0.02,
) -> dict[str, Any]:
    """Fit temperature + conservative threshold on validation, score the test split."""
    t_val = fit_temperature(val_logits, val_labels)
    val_probs = sigmoid(np.asarray(val_logits) / t_val)
    thresholds = {_fpr_key(tf): threshold_for_target_fpr(val_labels, val_probs, tf) for tf in target_fprs}
    primary_key = _fpr_key(primary_target_fpr)
    if primary_key not in thresholds:
        thresholds[primary_key] = threshold_for_target_fpr(val_labels, val_probs, primary_target_fpr)
    primary_t = thresholds[primary_key]
    return {
        "temperature": float(t_val),
        "primary_target_fpr": float(primary_target_fpr),
        "thresholds_by_target_fpr": thresholds,
        "primary_threshold": float(primary_t),
        "validation": evaluate_logits(val_logits, val_labels, temperature=t_val, threshold=primary_t),
        "validation_uncalibrated": evaluate_logits(val_logits, val_labels, temperature=1.0, threshold=primary_t),
        "test": evaluate_logits(test_logits, test_labels, temperature=t_val, threshold=primary_t),
        "test_at_0.5": evaluate_logits(test_logits, test_labels, temperature=t_val, threshold=0.5),
        "test_threshold_sweep": {
            name: evaluate_logits(test_logits, test_labels, temperature=t_val, threshold=t)
            for name, t in thresholds.items()
        },
    }
