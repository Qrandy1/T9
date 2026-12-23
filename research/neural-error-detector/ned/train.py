"""Training, checkpointing, early stopping, evaluation and T9ED export."""

from __future__ import annotations

import copy
import json
import math
import os
import random
import time
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn

from .calibration import (
    calibration_report,
    evaluate_logits,
    sigmoid,
)
from .common import (
    PROTOCOL_VERSION,
    canonical_json,
    ensure_dir,
    read_json,
    set_global_seed,
    sha256_bytes,
    sha256_text,
    stable_uint64,
    write_json,
)
from .export import (
    export_charcnn_t9ed,
    export_hybrid_t9ed,
    make_probe_tokens,
    predict_logits,
)
from .features import (
    FEATURE_NAMES,
    FEATURE_NAMES_HASH,
    EngineFeatureExtractor,
    apply_standardizer,
    extract_matrix,
    feature_indices,
    feature_names_hash,
    fit_standardizer,
    resolve_feature_selection,
)
from .generator import generate_and_save
from .models import (
    ARCHITECTURES,
    FEATURE_ARCHS,
    HYBRID_ARCHS,
    build_model,
    count_parameters,
    estimate_int8_size_bytes,
    get_model_metadata,
)
from .splits import load_and_verify_dataset
from .vocab import PAD_ID, VOCAB_HASH, VOCAB_SIZE, encode

CHECKPOINT_VERSION = 3


def dataset_manifest_hash(manifest: dict[str, Any]) -> str:
    clean = {k: v for k, v in manifest.items() if not k.startswith("_")}
    return sha256_text(canonical_json(clean))


def model_state_hash(model: nn.Module) -> str:
    h = sha256_bytes(b"")
    import hashlib

    hasher = hashlib.sha256()
    sd = model.state_dict()
    for key in sorted(sd):
        arr = sd[key].detach().cpu().contiguous().numpy()
        hasher.update(key.encode("utf-8"))
        hasher.update(str(arr.dtype).encode("ascii"))
        hasher.update(str(tuple(arr.shape)).encode("ascii"))
        hasher.update(arr.tobytes())
    return hasher.hexdigest()


def _encode_records(records: list[dict[str, Any]], max_len: int) -> list[list[int]]:
    return [encode(r["token"], max_len=max_len) for r in records]


def _collate_char(encoded: list[list[int]], indices: np.ndarray) -> tuple[torch.Tensor, torch.Tensor]:
    seqs = [encoded[int(i)] for i in indices]
    t = max(len(s) for s in seqs)
    ids = torch.zeros((len(seqs), t), dtype=torch.long)
    for i, s in enumerate(seqs):
        ids[i, : len(s)] = torch.tensor(s, dtype=torch.long)
    return ids


def _labels_tensor(records: list[dict[str, Any]], indices: np.ndarray) -> torch.Tensor:
    return torch.tensor([float(records[int(i)]["label"]) for i in indices], dtype=torch.float32)


def _prepare_feature_matrices(
    splits: dict[str, list[dict[str, Any]]],
    extractor: EngineFeatureExtractor,
    feature_names: list[str] | None = None,
) -> tuple[dict[str, torch.Tensor], dict[str, Any]]:
    selected = list(feature_names or FEATURE_NAMES)
    cols = feature_indices(selected)
    raw: dict[str, list[list[float]]] = {}
    cache: dict[str, list[float]] = {}
    for split in ("train", "val", "test"):
        rows: list[list[float]] = []
        for rec in splits[split]:
            tok = rec["token"]
            f = cache.get(tok)
            if f is None:
                full = extractor.extract(tok)
                f = [full[j] for j in cols]
                cache[tok] = f
            rows.append(f)
        raw[split] = rows
    means, stds = fit_standardizer(raw["train"])
    tensors: dict[str, torch.Tensor] = {}
    for split in ("train", "val", "test"):
        scaled = apply_standardizer(raw[split], means, stds)
        tensors[split] = torch.tensor(scaled, dtype=torch.float32)
    standardizer = {"feature_names": selected, "means": means, "stds": stds}
    return tensors, standardizer


def _build_batches(n: int, batch_size: int, seed: int, epoch: int) -> list[np.ndarray]:
    rng = np.random.default_rng(stable_uint64(seed, "epoch-shuffle", epoch))
    perm = rng.permutation(n)
    return [perm[i : i + batch_size] for i in range(0, n, batch_size)]


def _evaluate_model(
    model: nn.Module,
    arch: str,
    records: list[dict[str, Any]],
    *,
    encoded: list[list[int]] | None = None,
    feature_x: torch.Tensor | None = None,
    batch_size: int = 512,
    device: torch.device | None = None,
) -> tuple[np.ndarray, float]:
    device = device or torch.device("cpu")
    model.eval()
    logits_out: list[np.ndarray] = []
    total_loss = 0.0
    total_n = 0
    criterion = nn.BCEWithLogitsLoss(reduction="sum")
    with torch.no_grad():
        for start in range(0, len(records), batch_size):
            batch_recs = records[start : start + batch_size]
            y = torch.tensor([float(r["label"]) for r in batch_recs], dtype=torch.float32).to(device)
            if arch in FEATURE_ARCHS:
                assert feature_x is not None
                x = feature_x[start : start + batch_size].to(device)
                logits = model(x)
            else:
                assert encoded is not None
                seqs = encoded[start : start + batch_size]
                t = max(len(s) for s in seqs)
                x = torch.zeros((len(seqs), t), dtype=torch.long)
                for i, s in enumerate(seqs):
                    x[i, : len(s)] = torch.tensor(s, dtype=torch.long)
                x = x.to(device)
                if arch in HYBRID_ARCHS:
                    assert feature_x is not None
                    logits = model(x, feature_x[start : start + batch_size].to(device))
                else:
                    logits = model(x)
            loss = criterion(logits, y)
            total_loss += float(loss.item())
            total_n += len(batch_recs)
            logits_out.append(logits.detach().cpu().numpy().astype(np.float64))
    logits_np = np.concatenate(logits_out) if logits_out else np.zeros((0,), dtype=np.float64)
    return logits_np, (total_loss / max(1, total_n))


def _rng_snapshot() -> dict[str, Any]:
    snap: dict[str, Any] = {
        "python": random.getstate(),
        "numpy": np.random.get_state(),
        "torch": torch.get_rng_state(),
    }
    if torch.cuda.is_available():
        snap["cuda"] = torch.cuda.get_rng_state_all()
    return snap


def _rng_restore(snap: dict[str, Any]) -> None:
    if not snap:
        return
    if "python" in snap:
        random.setstate(snap["python"])
    if "numpy" in snap:
        np.random.set_state(snap["numpy"])
    if "torch" in snap:
        torch.set_rng_state(snap["torch"])
    if torch.cuda.is_available() and "cuda" in snap:
        torch.cuda.set_rng_state_all(snap["cuda"])


def atomic_torch_save(obj: Any, dest_path: str | os.PathLike[str]) -> None:
    p = Path(dest_path)
    ensure_dir(p.parent)
    tmp = p.with_suffix(p.suffix + ".tmp")
    torch.save(obj, tmp)
    os.replace(tmp, p)


def validate_checkpoint(
    ckpt: dict[str, Any],
    *,
    arch: str,
    model_cfg: dict[str, Any],
    manifest_hash: str,
) -> None:
    if int(ckpt.get("checkpoint_version", -1)) != CHECKPOINT_VERSION:
        raise RuntimeError(
            f"Incompatible checkpoint_version={ckpt.get('checkpoint_version')} (expected {CHECKPOINT_VERSION})"
        )
    if int(ckpt.get("protocol_version", -1)) != PROTOCOL_VERSION:
        raise RuntimeError(
            f"Incompatible checkpoint protocol_version={ckpt.get('protocol_version')} (expected {PROTOCOL_VERSION})"
        )
    if ckpt.get("arch") != arch:
        raise RuntimeError(f"Checkpoint arch mismatch: saved={ckpt.get('arch')!r}, requested={arch!r}")
    saved_cfg = ckpt.get("model_cfg") or {}
    if canonical_json(saved_cfg) != canonical_json(model_cfg):
        raise RuntimeError(
            "Checkpoint model_cfg mismatch: "
            f"saved={canonical_json(saved_cfg)} requested={canonical_json(model_cfg)}"
        )
    if ckpt.get("dataset_manifest_hash") != manifest_hash:
        raise RuntimeError(
            "Checkpoint dataset manifest mismatch: "
            f"saved={ckpt.get('dataset_manifest_hash')!r}, current={manifest_hash!r}"
        )
    if ckpt.get("vocab_order_sha256") != VOCAB_HASH:
        raise RuntimeError(
            f"Checkpoint vocab order hash mismatch: saved={ckpt.get('vocab_order_sha256')!r}, current={VOCAB_HASH!r}"
        )
    if arch in FEATURE_ARCHS or arch in HYBRID_ARCHS:
        selection = saved_cfg.get("feature_selection", "all")
        expected_names = resolve_feature_selection(selection)
        expected_hash = feature_names_hash(expected_names)
        if ckpt.get("feature_order_sha256") != expected_hash:
            raise RuntimeError(
                "Checkpoint feature order hash mismatch: "
                f"saved={ckpt.get('feature_order_sha256')!r}, current={expected_hash!r}"
            )
        saved_names = ckpt.get("feature_names")
        if saved_names is not None and list(saved_names) != expected_names:
            raise RuntimeError(
                f"Checkpoint feature names mismatch: saved={saved_names!r}, expected={expected_names!r}"
            )
        std = ckpt.get("feature_standardizer")
        if not isinstance(std, dict) or not std.get("means") or not std.get("stds"):
            raise RuntimeError("Checkpoint is missing feature_standardizer")
        if len(std["means"]) != len(expected_names) or len(std["stds"]) != len(expected_names):
            raise RuntimeError("Checkpoint feature_standardizer dimension mismatch")
        if std.get("feature_names") is not None and list(std["feature_names"]) != expected_names:
            raise RuntimeError("Checkpoint feature_standardizer feature_names mismatch")


def slice_metrics(
    records: list[dict[str, Any]],
    logits: np.ndarray,
    temperature: float,
    threshold: float,
) -> dict[str, Any]:
    probs = sigmoid(np.asarray(logits, dtype=np.float64) / max(1e-6, float(temperature)))
    pred = (probs >= threshold).astype(np.int64)
    labels = np.asarray([int(r["label"]) for r in records], dtype=np.int64)

    def recall_by(key: str) -> dict[str, Any]:
        out: dict[str, Any] = {}
        vals = sorted({str(r.get(key, "")) for r, y in zip(records, labels) if y == 1})
        for v in vals:
            mask = np.array([y == 1 and str(r.get(key, "")) == v for r, y in zip(records, labels)])
            n = int(mask.sum())
            hit = int(pred[mask].sum()) if n else 0
            out[v] = {"n": n, "detected": hit, "recall": hit / n if n else 0.0}
        return out

    def fpr_by(key: str) -> dict[str, Any]:
        out: dict[str, Any] = {}
        vals = sorted({str(r.get(key, "")) for r, y in zip(records, labels) if y == 0})
        for v in vals:
            mask = np.array([y == 0 and str(r.get(key, "")) == v for r, y in zip(records, labels)])
            n = int(mask.sum())
            fp = int(pred[mask].sum()) if n else 0
            out[v] = {"n": n, "false_positives": fp, "fpr": fp / n if n else 0.0}
        return out

    return {
        "recall_by_error_type": recall_by("error_type"),
        "recall_by_positive_category": recall_by("category"),
        "recall_by_language": recall_by("language"),
        "fpr_by_negative_category": fpr_by("category"),
        "fpr_by_negative_subcategory": fpr_by("subcategory"),
        "fpr_by_negative_language": fpr_by("language"),
    }


def train_from_config(
    config: dict[str, Any],
    *,
    arch: str,
    data_dir: str,
    out_dir: str,
    resume: bool = False,
    export: bool = False,
    epochs_override: int | None = None,
    seed_override: int | None = None,
    verbose: bool = True,
    epoch_callback: Any | None = None,
    device: str | None = None,
) -> dict[str, Any]:
    if arch not in ARCHITECTURES:
        raise ValueError(f"unknown architecture {arch}; choose from {ARCHITECTURES}")
    if device is None:
        device = config.get("device") or ("cuda" if torch.cuda.is_available() else "cpu")
    device_str = str(device).lower()
    if device_str.startswith("cuda") and not torch.cuda.is_available():
        raise RuntimeError(f"requested device {device_str!r} but CUDA is not available")
    torch_device = torch.device(device_str)
    seed = int(seed_override if seed_override is not None else config.get("seed", 1337))
    train_cfg = dict(config.get("training") or {})
    if epochs_override is not None:
        train_cfg["epochs"] = int(epochs_override)
    epochs = int(train_cfg.get("epochs", 3))
    batch_size = int(train_cfg.get("batch_size", 128))
    lr = float(train_cfg.get("lr", 2e-3))
    weight_decay = float(train_cfg.get("weight_decay", 1e-4))
    grad_clip = float(train_cfg.get("grad_clip", 1.0))
    patience = int(train_cfg.get("patience", 2))
    min_delta = float(train_cfg.get("min_delta", 0.0))
    target_fpr = float(train_cfg.get("target_fpr", 0.02))
    target_fprs = tuple(sorted(float(x) for x in train_cfg.get("target_fprs", [0.01, 0.02, 0.05])))
    max_len = int((config.get("export") or {}).get("max_len", 36))
    model_cfg = dict((config.get("models") or {}).get(arch) or {})
    if arch == "char_transformer":
        model_cfg.setdefault("max_len", max_len)
    needs_features = arch in FEATURE_ARCHS or arch in HYBRID_ARCHS
    selected_feature_names = list(FEATURE_NAMES)
    feature_order_hash: str | None = None
    if needs_features:
        raw_sel = (config.get("features") or {}).get(
            "selection", model_cfg.get("feature_selection", "all")
        )
        selected_feature_names = resolve_feature_selection(raw_sel)
        model_cfg["feature_selection"] = raw_sel if isinstance(raw_sel, str) else list(raw_sel)
        feature_order_hash = feature_names_hash(selected_feature_names)
    scheduler_name = str(train_cfg.get("scheduler", "none")).lower()
    if scheduler_name not in ("none", "cosine", "plateau"):
        raise ValueError(f"unknown scheduler {scheduler_name!r}; use none|cosine|plateau")
    scheduler_min_lr = float(
        train_cfg.get("min_lr", lr * 0.05 if scheduler_name == "cosine" else 0.0)
    )
    scheduler_factor = float(train_cfg.get("lr_factor", 0.5))
    scheduler_lr_patience = int(train_cfg.get("lr_patience", 1))
    scheduler_t_max = int(train_cfg.get("scheduler_t_max", epochs))

    set_global_seed(seed, deterministic=True)
    out = ensure_dir(out_dir)
    splits, manifest = load_and_verify_dataset(data_dir)
    manifest_hash = dataset_manifest_hash(manifest)
    if verbose:
        print(
            f"[data] dir={data_dir} hash={manifest_hash[:12]} sizes="
            f"{ {k: len(v) for k, v in splits.items()} } lexicon={manifest.get('lexicon_hash','')[:12]}",
            flush=True,
        )

    feature_dim = 0
    feature_tensors: dict[str, torch.Tensor] | None = None
    standardizer: dict[str, Any] | None = None
    extractor: EngineFeatureExtractor | None = None
    if needs_features:
        extractor = EngineFeatureExtractor()
        feature_tensors, standardizer = _prepare_feature_matrices(
            splits, extractor, feature_names=selected_feature_names
        )
        feature_dim = len(selected_feature_names)

    model = build_model(arch, model_cfg, feature_dim=feature_dim, vocab_size=VOCAB_SIZE).to(torch_device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=weight_decay)
    criterion = nn.BCEWithLogitsLoss()
    scheduler: Any | None = None
    if scheduler_name == "cosine":
        scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(
            optimizer, T_max=max(1, scheduler_t_max), eta_min=scheduler_min_lr
        )
    elif scheduler_name == "plateau":
        scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(
            optimizer,
            mode="min",
            factor=scheduler_factor,
            patience=scheduler_lr_patience,
            min_lr=scheduler_min_lr,
            threshold=0.0,
        )

    encoded: dict[str, list[list[int]]] = {}
    if arch not in FEATURE_ARCHS:
        for split in ("train", "val", "test"):
            encoded[split] = _encode_records(splits[split], max_len=max_len)

    labels_val = np.asarray([int(r["label"]) for r in splits["val"]], dtype=np.int64)
    labels_test = np.asarray([int(r["label"]) for r in splits["test"]], dtype=np.int64)

    last_path = out / "last.pt"
    best_path = out / "best.pt"
    start_epoch = 0
    global_step = 0
    best_val_loss = float("inf")
    best_epoch = -1
    epochs_without_improvement = 0
    history: list[dict[str, Any]] = []
    resumed = False

    if resume and last_path.exists():
        ckpt = torch.load(last_path, map_location=torch_device, weights_only=False)
        saved_device = str(ckpt.get("device_type", "cpu"))
        if saved_device != torch_device.type:
            raise RuntimeError(
                f"Checkpoint device mismatch: saved={saved_device!r}, requested={torch_device.type!r}; "
                "resume on the same device type to preserve reproducibility"
            )
        validate_checkpoint(ckpt, arch=arch, model_cfg=model_cfg, manifest_hash=manifest_hash)
        model.load_state_dict(ckpt["model_state"])
        optimizer.load_state_dict(ckpt["optimizer_state"])
        saved_scheduler = str(ckpt.get("scheduler_name", "none"))
        if saved_scheduler != scheduler_name:
            raise RuntimeError(
                f"Checkpoint scheduler mismatch: saved={saved_scheduler!r}, requested={scheduler_name!r}"
            )
        if scheduler is not None:
            saved_t_max = ckpt.get("scheduler_t_max")
            if scheduler_name == "cosine" and saved_t_max is not None and int(saved_t_max) != scheduler_t_max:
                raise RuntimeError(
                    f"Checkpoint scheduler_t_max mismatch: saved={saved_t_max}, requested={scheduler_t_max}"
                )
            if not ckpt.get("scheduler_state"):
                raise RuntimeError("Checkpoint is missing scheduler_state for requested scheduler")
            scheduler.load_state_dict(ckpt["scheduler_state"])
        start_epoch = int(ckpt["epoch"])
        global_step = int(ckpt.get("global_step", 0))
        best_val_loss = float(ckpt.get("best_val_loss", float("inf")))
        best_epoch = int(ckpt.get("best_epoch", -1))
        epochs_without_improvement = int(ckpt.get("epochs_without_improvement", 0))
        history = list(ckpt.get("history", []))
        _rng_restore(ckpt.get("rng_state") or {})
        resumed = True
        if verbose:
            print(
                f"[resume] {last_path} epoch={start_epoch} best_val_loss={best_val_loss:.5f} "
                f"best_epoch={best_epoch} patience={epochs_without_improvement}/{patience}",
                flush=True,
            )

    def _save_ckpt(path: Path, completed_epoch: int) -> None:
        payload = {
            "checkpoint_version": CHECKPOINT_VERSION,
            "protocol_version": PROTOCOL_VERSION,
            "arch": arch,
            "device_type": torch_device.type,
            "model_cfg": model_cfg,
            "model_state": model.state_dict(),
            "optimizer_state": optimizer.state_dict(),
            "scheduler_name": scheduler_name,
            "scheduler_t_max": scheduler_t_max,
            "scheduler_state": scheduler.state_dict() if scheduler is not None else None,
            "epoch": int(completed_epoch),
            "global_step": int(global_step),
            "best_val_loss": float(best_val_loss),
            "best_epoch": int(best_epoch),
            "epochs_without_improvement": int(epochs_without_improvement),
            "history": history,
            "dataset_manifest_hash": manifest_hash,
            "vocab_order_sha256": VOCAB_HASH,
            "seed": seed,
            "config": {
                "training": train_cfg,
                "model_cfg": model_cfg,
                "max_len": max_len,
            },
            "feature_selection": model_cfg.get("feature_selection", "all") if needs_features else None,
            "feature_names": selected_feature_names if needs_features else None,
            "feature_order_sha256": feature_order_hash,
            "feature_standardizer": standardizer if needs_features else None,
            "rng_state": _rng_snapshot(),
        }
        atomic_torch_save(payload, path)

    train_records = splits["train"]
    train_encoded = encoded.get("train")
    train_features = feature_tensors["train"] if feature_tensors is not None else None

    if epochs_without_improvement >= patience:
        # Matches the continuous run, which would have stopped at the end of
        # the previous epoch; increasing patience in config allows continuation.
        start_epoch = max(start_epoch, epochs)

    for epoch in range(start_epoch, epochs):
        t0 = time.time()
        model.train()
        batches = _build_batches(len(train_records), batch_size, seed=seed, epoch=epoch)
        total_loss = 0.0
        total_seen = 0
        for b_idx, idxs in enumerate(batches):
            optimizer.zero_grad(set_to_none=True)
            y = _labels_tensor(train_records, idxs).to(torch_device)
            if arch in FEATURE_ARCHS:
                assert train_features is not None
                x = train_features[torch.from_numpy(idxs)].to(torch_device)
                logits = model(x)
            else:
                assert train_encoded is not None
                x = _collate_char(train_encoded, idxs).to(torch_device)
                if arch in HYBRID_ARCHS:
                    assert train_features is not None
                    xf = train_features[torch.from_numpy(idxs)].to(torch_device)
                    logits = model(x, xf)
                else:
                    logits = model(x)
            loss = criterion(logits, y)
            loss.backward()
            if grad_clip > 0:
                torch.nn.utils.clip_grad_norm_(model.parameters(), grad_clip)
            optimizer.step()
            global_step += 1
            bs = len(idxs)
            total_loss += float(loss.item()) * bs
            total_seen += bs
        train_loss = total_loss / max(1, total_seen)
        val_logits, val_loss = _evaluate_model(
            model,
            arch,
            splits["val"],
            encoded=encoded.get("val"),
            feature_x=feature_tensors["val"] if feature_tensors is not None else None,
            device=torch_device,
        )
        probs_val = sigmoid(val_logits)
        val_acc = float(np.mean((probs_val >= 0.5).astype(np.int64) == labels_val)) if len(labels_val) else 0.0
        epoch_lr = float(optimizer.param_groups[0]["lr"])
        if scheduler is not None:
            if scheduler_name == "plateau":
                scheduler.step(val_loss)
            else:
                scheduler.step()
        next_lr = float(optimizer.param_groups[0]["lr"])
        elapsed = time.time() - t0

        improved = val_loss < best_val_loss - min_delta
        if improved:
            best_val_loss = val_loss
            best_epoch = epoch
            epochs_without_improvement = 0
        else:
            epochs_without_improvement += 1

        hist_entry = {
            "epoch": epoch,
            "train_loss": train_loss,
            "val_loss": val_loss,
            "val_accuracy_at_0.5": val_acc,
            "lr": epoch_lr,
            "next_lr": next_lr,
            "elapsed_sec": elapsed,
            "improved": improved,
            "global_step": global_step,
        }
        history.append(hist_entry)
        if verbose:
            print(
                f"[epoch {epoch + 1}/{epochs}] train_loss={train_loss:.4f} val_loss={val_loss:.4f} "
                f"val_acc@0.5={val_acc:.4f} improved={improved} time={elapsed:.1f}s",
                flush=True,
            )

        _save_ckpt(last_path, epoch + 1)
        if improved:
            _save_ckpt(best_path, epoch + 1)
        if epoch_callback is not None:
            epoch_callback(
                {
                    "epoch": epoch + 1,
                    "epochs": epochs,
                    "history": copy.deepcopy(history),
                    "train_loss": train_loss,
                    "val_loss": val_loss,
                    "best_val_loss": best_val_loss,
                    "best_epoch": best_epoch,
                    "improved": improved,
                }
            )
        if epochs_without_improvement >= patience:
            if verbose:
                print(f"[early-stop] no val_loss improvement for {patience} epoch(s)", flush=True)
            break

    if best_path.exists():
        best_ckpt = torch.load(best_path, map_location=torch_device, weights_only=False)
        validate_checkpoint(best_ckpt, arch=arch, model_cfg=model_cfg, manifest_hash=manifest_hash)
        model.load_state_dict(best_ckpt["model_state"])
        best_epoch = int(best_ckpt.get("best_epoch", best_epoch))
        best_val_loss = float(best_ckpt.get("best_val_loss", best_val_loss))
    else:
        # No epoch ran (e.g. zero epochs requested): still create a best ckpt.
        _save_ckpt(best_path, start_epoch)
        best_epoch = max(0, start_epoch - 1)

    # Final FP32 evaluation on best checkpoint.
    val_logits, val_loss = _evaluate_model(
        model,
        arch,
        splits["val"],
        encoded=encoded.get("val"),
        feature_x=feature_tensors["val"] if feature_tensors is not None else None,
        device=torch_device,
    )
    test_logits, test_loss = _evaluate_model(
        model,
        arch,
        splits["test"],
        encoded=encoded.get("test"),
        feature_x=feature_tensors["test"] if feature_tensors is not None else None,
        device=torch_device,
    )
    # Calibration, export and metadata operate on CPU copies for portability.
    if torch_device.type != "cpu":
        model.to("cpu")
    cal = calibration_report(
        val_logits,
        labels_val,
        test_logits,
        labels_test,
        target_fprs=target_fprs,
        primary_target_fpr=target_fpr,
    )
    temperature = float(cal["temperature"])
    primary_threshold = float(cal["primary_threshold"])
    slices_fp32 = slice_metrics(splits["test"], test_logits, temperature, primary_threshold)

    export_info: dict[str, Any] | None = None
    quantized_eval: dict[str, Any] | None = None
    if export:
        if arch not in ("char_cnn", "hybrid_cnn_mlp"):
            raise ValueError(
                "T9ED INT8 export is implemented for char_cnn and hybrid_cnn_mlp; got " + arch
            )
        if arch == "hybrid_cnn_mlp" and selected_feature_names != list(FEATURE_NAMES):
            raise ValueError(
                "T9ED v2 INT8 export requires the full 36-feature selection "
                f"(got {len(selected_feature_names)} features); ablation runs are not exported"
            )
        calibration_payload = {
            "temperature": temperature,
            "threshold": primary_threshold,
            "target_fpr": target_fpr,
            "thresholds_by_target_fpr": cal["thresholds_by_target_fpr"],
        }
        probe_tokens = make_probe_tokens(splits, limit=72)
        export_meta = {
            "seed": seed,
            "best_epoch": best_epoch,
            "dataset_manifest_hash": manifest_hash,
            "vocab_order_sha256": VOCAB_HASH,
            "parameter_count": count_parameters(model),
            "training_config": train_cfg,
        }
        if arch == "char_cnn":
            rep = export_charcnn_t9ed(
                model,
                out / "model.t9ed",
                calibration=calibration_payload,
                probe_tokens=probe_tokens,
                max_len=max_len,
                metadata=export_meta,
            )
        else:
            assert extractor is not None and standardizer is not None
            raw_probe = extract_matrix(probe_tokens, extractor)
            export_meta["feature_order_sha256"] = FEATURE_NAMES_HASH
            rep = export_hybrid_t9ed(
                model,
                out / "model.t9ed",
                standardizer=standardizer,
                calibration=calibration_payload,
                probe_tokens=probe_tokens,
                probe_raw_features=raw_probe,
                max_len=max_len,
                metadata=export_meta,
            )
        deq_model = rep.pop("dequantized_model")
        test_tokens = [r["token"] for r in splits["test"]]
        val_tokens = [r["token"] for r in splits["val"]]
        if arch == "hybrid_cnn_mlp":
            q_test_logits = predict_logits(
                deq_model, test_tokens, max_len=max_len, features=feature_tensors["test"]
            )
            q_val_logits = predict_logits(
                deq_model, val_tokens, max_len=max_len, features=feature_tensors["val"]
            )
        else:
            q_test_logits = predict_logits(deq_model, test_tokens, max_len=max_len)
            q_val_logits = predict_logits(deq_model, val_tokens, max_len=max_len)
        # Evaluate the exported quantized model with the same temperature and
        # threshold that are embedded in model.t9ed (selected on FP32 val).
        q_test_eval = evaluate_logits(
            q_test_logits, labels_test, temperature=temperature, threshold=primary_threshold
        )
        q_val_eval = evaluate_logits(
            q_val_logits, labels_val, temperature=temperature, threshold=primary_threshold
        )
        quantized_eval = {
            "export": rep,
            "test": q_test_eval,
            "validation": q_val_eval,
            "temperature_from_fp32": temperature,
            "threshold_from_fp32": primary_threshold,
            "max_abs_logit_diff_test": float(np.max(np.abs(q_test_logits - test_logits)))
            if len(test_logits)
            else 0.0,
            "mean_abs_logit_diff_test": float(np.mean(np.abs(q_test_logits - test_logits)))
            if len(test_logits)
            else 0.0,
            "slices": slice_metrics(splits["test"], q_test_logits, temperature, primary_threshold),
        }
        export_info = rep
        write_json(out / "calibration.json", calibration_payload)
        # Persist reconverted calibration inside metrics as well.

    metadata = get_model_metadata(model)
    metadata["parameter_count"] = count_parameters(model)
    metadata["estimated_int8_bytes"] = estimate_int8_size_bytes(model)

    metrics = {
        "protocol_version": PROTOCOL_VERSION,
        "config_name": config.get("name", ""),
        "arch": arch,
        "seed": seed,
        "device_type": torch_device.type,
        "model_cfg": model_cfg,
        "model_metadata": metadata,
        "dataset_manifest_hash": manifest_hash,
        "vocab_order_sha256": VOCAB_HASH,
        "vocab_size": VOCAB_SIZE,
        "feature_order_sha256": feature_order_hash,
        "feature_selection": (
            model_cfg.get("feature_selection", "all") if needs_features else None
        ),
        "feature_dim": feature_dim or None,
        "feature_names": list(selected_feature_names) if feature_dim else None,
        "dataset": {
            "sizes": {k: len(v) for k, v in splits.items()},
            "lexicon_hash": manifest.get("lexicon_hash"),
            "generator_version": manifest.get("generator_version"),
            "forbidden_sources_used": manifest.get("forbidden_sources_used"),
            "leakage_free": manifest.get("audit", {}).get("leakage_free"),
        },
        "config": {"training": train_cfg, "max_len": max_len},
        "training": {
            "completed_epochs": len(history),
            "epochs_requested": epochs,
            "resumed": resumed,
            "device": torch_device.type,
            "best_epoch": best_epoch,
            "best_val_loss": best_val_loss,
            "scheduler": scheduler_name,
            "final_train_loss": history[-1]["train_loss"] if history else None,
            "history": history,
            "model_state_sha256": model_state_hash(model),
        },
        "final_metrics": {
            "val_loss": val_loss,
            "test_loss": test_loss,
            "fp32": cal,
            "slices_fp32_at_primary_threshold": slices_fp32,
        },
        "calibration": {
            "temperature": temperature,
            "primary_target_fpr": target_fpr,
            "primary_threshold": primary_threshold,
            "thresholds_by_target_fpr": cal["thresholds_by_target_fpr"],
        },
        "export": export_info,
        "quantized": quantized_eval,
    }
    write_json(out / "metrics.json", metrics)
    write_json(out / "calibration.json", {
        "temperature": temperature,
        "threshold": primary_threshold,
        "target_fpr": target_fpr,
        "thresholds_by_target_fpr": cal["thresholds_by_target_fpr"],
        "seed": seed,
        "arch": arch,
        "dataset_manifest_hash": manifest_hash,
    })
    if verbose:
        m = cal["test"]["metrics"]
        print(
            f"[test] arch={arch} threshold={primary_threshold:.4f} T={temperature:.4f} "
            f"P={m['precision']:.4f} R={m['recall']:.4f} F1={m['f1']:.4f} FPR={m['fpr']:.4f} "
            f"AUC={cal['test']['roc_auc']:.4f} ECE={cal['test']['ece']:.4f}",
            flush=True,
        )
        if export_info:
            print(
                f"[export] {export_info['model_path']} bytes={export_info['model_bytes']} "
                f"sha256={export_info['model_sha256'][:12]}",
                flush=True,
            )
    return metrics
