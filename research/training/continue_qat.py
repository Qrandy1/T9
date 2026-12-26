#!/usr/bin/env python3
"""Bounded QAT continuation for a frozen G4 Neural V2 checkpoint.

The continuation is a separate run with its own explicit owner authorization and
receipt. It never modifies the source checkpoint, source output directory,
config, bridge or runtime. It validates the exact source checkpoint/bridge/
config/identity through the trainer code from the pinned checkout, continues
QAT from step 1, and exports a control model every --control-every steps.

The trainer code (including T9NL import/export, loss, model, authorization
bindings and parity-probe writer) is loaded from --trainer-repo at the exact
--expected-trainer-commit. No production runtime files are touched.
"""
from __future__ import annotations

import argparse
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import time
import zipfile

EXPECTED_TRAINER_COMMIT = "ae5a86d94b141b5f1b81ff4428c0c699e5784af3"
EXPECTED_BRIDGE_SHA = "19a88e080fe0aeae7f5286de1af99db0a80d2823a13277b9a6d6b08e9c4b3cb0"
EXPECTED_CONFIG_SHA = "f954635d3320420e192a12bd33f3dfd7a29246ae11a10945c91c2b5128481a0c"
EXPECTED_SOURCE_CKPT_SHA = "93c171dd9842eb1d5f53519a0f6b363a9785741026b8ab246748c4ca0c1c7ddd"
EXPECTED_IDENTITY = "1e289eb1a59aec4e8880b5abe3c3588a96f1b3c5d38c213e98ab58e89b630691"
EXPECTED_SOURCE_STEP = 17264
MAX_OPTIMIZER_STEPS = 2000
CONTINUATION_LR = 1e-4
PARITY_FP32_TOL = 0.25
PARITY_QUANT_TOL = 1e-4
VALIDATION_P2_MIN = 68.0
DIAG_SEED = 2026122601
DIAG_SAMPLES = 150
DIAG_P95_MAX = 0.20
DIAG_GT_TOL_MAX_FRACTION = 0.02

OWNER_AUTH_FIELDS = {
    "schema_version", "authorization_kind", "decision", "owner_statement",
    "approved_at_utc", "scope", "model_training_allowed",
    "production_replacement_allowed", "distribution_allowed",
    "max_optimizer_steps", "lr", "qat_from_first_step", "batch_size",
    "grad_accum_steps", "amp", "checkpoint_every_steps", "control_every_steps",
    "trainer_commit", "bridge_receipt_sha256", "config_sha256",
    "source_checkpoint_sha256", "source_checkpoint_basename",
    "checkpoint_identity_sha256", "parity_fp32_to_quantized_tolerance",
    "parity_quantized_to_js_tolerance", "validation_p2_min_percent",
    "diagnostic_sample_seed", "diagnostic_sample_size",
    "diagnostic_p95_max", "diagnostic_gt_tolerance_max_fraction",
}
UTC_RE = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\Z")


def _sha(data):
    return hashlib.sha256(data).hexdigest()


def _file_sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _canon(obj):
    return (
        json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
        + "\n"
    ).encode("utf-8")


def _strict_json(data, where):
    def pairs(items):
        out = {}
        for k, v in items:
            if k in out:
                raise ValueError("duplicate JSON key in " + where)
            out[k] = v
        return out

    def bad(_v):
        raise ValueError("nonfinite JSON in " + where)

    try:
        return json.loads(data.decode("utf-8", errors="strict"),
                          object_pairs_hook=pairs, parse_constant=bad)
    except (UnicodeError, json.JSONDecodeError, RecursionError) as exc:
        raise ValueError("invalid JSON in " + where) from exc


def _check(condition, message):
    if not condition:
        raise ValueError(message)


def _probe_spec(probe):
    return [
        (
            p["lang"],
            list(p["ctx_ids"]),
            list(p.get("topic_ids") or []),
            [(int(c["id"]), c["word"]) for c in p["cands"]],
        )
        for p in probe["probes"]
    ]


def _load_trainer(trainer_repo, torch_site, expected_commit):
    repo = Path(trainer_repo).resolve(strict=True)
    head = subprocess.check_output(
        ["git", "-C", str(repo), "rev-parse", "HEAD"], text=True
    ).strip()
    _check(head == expected_commit, f"trainer repo commit mismatch: {head}")
    dirty = subprocess.check_output(
        ["git", "-C", str(repo), "status", "--porcelain"], text=True
    ).strip()
    _check(not dirty, "trainer repo must be clean")
    if torch_site:
        ts = str(Path(torch_site).resolve(strict=True))
        if ts in sys.path:
            sys.path.remove(ts)
        sys.path.insert(0, ts)
    here = str(Path(__file__).resolve().parent)
    sys.path[:] = [p for p in sys.path if p and p != here]
    tr_dir = str(repo / "research" / "training")
    if tr_dir in sys.path:
        sys.path.remove(tr_dir)
    sys.path.insert(0, tr_dir)
    import train_clean_v2 as trainer  # noqa: F401
    actual = Path(trainer.__file__).resolve().parent
    _check(actual == Path(tr_dir).resolve(), "wrong trainer module imported")
    return repo, trainer


def _load_owner_authorization(path, pinned_sha, expected):
    _check(path and pinned_sha, "owner continuation authorization required")
    _check(re.fullmatch(r"[0-9a-f]{64}", pinned_sha) and pinned_sha != "0" * 64,
           "invalid owner authorization SHA-256 pin")
    p = Path(path)
    _check(p.is_file(), "owner continuation authorization file not found")
    raw = p.read_bytes()
    _check(_sha(raw) == pinned_sha,
           "owner continuation authorization SHA-256 does not match externally pinned SHA")
    obj = _strict_json(raw, "owner continuation authorization")
    _check(_canon(obj) == raw, "owner continuation authorization must be canonical JSON")
    _check(set(obj) == OWNER_AUTH_FIELDS,
           "owner continuation authorization fields mismatch")
    _check(type(obj["schema_version"]) is int and obj["schema_version"] == 1,
           "owner continuation authorization schema_version")
    _check(obj["authorization_kind"] == "owner-g4-qat-continuation-authorization"
           and obj["decision"] == "owner-approved-bounded-g4-qat-continuation",
           "owner continuation authorization kind/decision mismatch")
    _check(isinstance(obj["owner_statement"], str) and obj["owner_statement"].strip(),
           "owner continuation statement missing")
    _check(isinstance(obj["approved_at_utc"], str)
           and UTC_RE.fullmatch(obj["approved_at_utc"]) is not None,
           "owner continuation approved_at_utc invalid")
    try:
        datetime.strptime(obj["approved_at_utc"], "%Y-%m-%dT%H:%M:%SZ")
    except ValueError as exc:
        raise ValueError("owner continuation approved_at_utc invalid") from exc
    _check(obj["scope"] == ["model_training"]
           and obj["model_training_allowed"] is True
           and obj["production_replacement_allowed"] is False
           and obj["distribution_allowed"] is False,
           "owner continuation scope/boolean permissions invalid")
    _check(obj["qat_from_first_step"] is True and obj["amp"] is False,
           "owner continuation must require QAT from step 1 and FP32 amp=false")
    for key, value in expected.items():
        _check(obj[key] == value,
               f"owner continuation authorization binding mismatch: {key}")
    return {"sha256": pinned_sha, "authorization": obj, "file_name": p.name}


def _diagnostic_sample(trainer, t9, br, state, exported_path):
    """Fixed 150-context G2-validation sample, no DEV/holdout."""
    np = trainer.np
    torch = trainer.torch
    t9ref = trainer.t9ref
    meta, qstate = t9ref.load_t9nl_gz(exported_path)
    fp_model = t9.T9NeuralReranker(
        vocab_size=meta["vocab_size"], dim=meta["dim"], ffn_dim=meta["ffn_dim"],
        num_layers=meta["num_layers"], num_heads=meta["num_heads"],
        topic_hidden_dim=meta["topic_hidden_dim"],
    )
    fp_model.load_state_dict(state, strict=True)
    fp_model.eval()
    _t9q, q_model = t9ref.build_model(meta, qstate)
    tokens = br["validation"]["tokens"]
    starts = br["validation"]["doc_starts"]
    rng = np.random.default_rng(DIAG_SEED)
    valid_docs = np.where(np.diff(starts) >= 4)[0]
    samples = []
    for d in rng.choice(valid_docs, size=200, replace=False):
        a = int(starts[d])
        b = int(starts[d + 1])
        pos = int(rng.integers(a + 1, b))
        tid = int(tokens[pos])
        if tid < 5:
            continue
        ctx = [int(x) for x in tokens[max(a, pos - 5):pos]]
        samples.append((ctx, tid))
        if len(samples) >= DIAG_SAMPLES:
            break

    @torch.no_grad()
    def logits(model, ctx, cand_ids):
        x = torch.tensor([ctx], dtype=torch.long)
        seq = len(ctx)
        t = torch.zeros((1, 1), dtype=torch.long)
        tm = torch.tensor([False], dtype=torch.bool)
        cos, sin = t9.precompute_rope(seq, meta["dim"] // meta["num_heads"], torch.device("cpu"))
        mask = t9.build_banded_causal_mask(seq, 9, torch.device("cpu"))
        q = model.forward_queries(x, t, tm, cos, sin, mask)[0, -1]
        return [
            float(torch.dot(q, model.emb.weight[cid]).item() + model.vocab_bias[cid].item())
            for cid in cand_ids
        ]

    diffs = []
    special_plus_ru = meta["special_count"] + meta["ru_count"]
    for ctx, tid in samples:
        if tid < special_plus_ru:
            pool = list(range(meta["special_count"], special_plus_ru))
        else:
            pool = list(range(special_plus_ru, meta["vocab_size"]))
        cands = [tid] + [int(x) for x in rng.choice(pool, 3, replace=False)]
        f = logits(fp_model, ctx, cands)
        q = logits(q_model, ctx, cands)
        diffs.extend(abs(a - b) for a, b in zip(f, q))
    arr = np.asarray(diffs, dtype=np.float64)
    share = float((arr > PARITY_FP32_TOL).mean())
    result = {
        "seed": DIAG_SEED,
        "samples": len(samples),
        "pairs": int(len(arr)),
        "max_abs_diff": float(arr.max()),
        "p95_abs_diff": float(np.percentile(arr, 95)),
        "median_abs_diff": float(np.median(arr)),
        "mean_abs_diff": float(arr.mean()),
        "count_gt_025": int((arr > PARITY_FP32_TOL).sum()),
        "share_gt_025": share,
        "max_abs_diff_limit": None,
        "p95_limit": DIAG_P95_MAX,
        "share_gt_025_limit": DIAG_GT_TOL_MAX_FRACTION,
        "pass": bool(float(np.percentile(arr, 95)) <= DIAG_P95_MAX
                     and share <= DIAG_GT_TOL_MAX_FRACTION),
    }
    return result


def _pack_handoff(root, selected_dir, receipt, authorization_info, config_path,
                   source_probe_path, vocab_path):
    handoff_dir = root / "handoff"
    if handoff_dir.exists():
        shutil.rmtree(handoff_dir)
    handoff_dir.mkdir(mode=0o700)
    names = {}
    copies = {
        "neural_lm.bin.gz": selected_dir / "neural_lm.bin.gz",
        "neural_lm.bin.gz.manifest.json": selected_dir / "neural_lm.bin.gz.manifest.json",
        "parity_probe.json": selected_dir / "parity_probe.json",
        "native_parity_v2.json": selected_dir / "native_parity_v2.json",
        "diagnostic_sample.json": selected_dir / "diagnostic_sample.json",
        "continuation_control_receipt.json": selected_dir / "control_receipt.json",
    }
    for name, src in copies.items():
        data = src.read_bytes()
        (handoff_dir / name).write_bytes(data)
        names[name] = {"bytes": len(data), "sha256": _sha(data)}
    extra = {
        "training_receipt.json": _canon(receipt),
        "continuation_owner_authorization.json": _canon(authorization_info["authorization"]),
        "source_parity_probe.json": Path(source_probe_path).read_bytes(),
        "config.json": Path(config_path).read_bytes(),
        "vocab.json": Path(vocab_path).read_bytes(),
    }
    for name, data in extra.items():
        (handoff_dir / name).write_bytes(data)
        names[name] = {"bytes": len(data), "sha256": _sha(data)}
    manifest = {
        "schema_version": 1,
        "stage": "G4",
        "kind": "diagnostic-qat-continuation-handoff",
        "status": "QAT_CONTINUATION_PASS",
        "profile": receipt["profile"],
        "identity_sha256": receipt["identity_sha256"],
        "source_checkpoint_sha256": EXPECTED_SOURCE_CKPT_SHA,
        "source_checkpoint_global_step": EXPECTED_SOURCE_STEP,
        "continuation_steps": receipt["continuation"]["steps_completed"],
        "final_global_step": receipt["continuation"]["final_global_step"],
        "model_sha256": receipt["model_output"]["sha256"],
        "parity_status": receipt["parity"]["status"],
        "owner_authorization_sha256": authorization_info["sha256"],
        "files": names,
        "quality_claim": False,
        "production_replacement_allowed": False,
        "distribution_allowed": False,
        "original_checkpoint_and_output_preserved": True,
        "not_release_approval": True,
    }
    manifest_bytes = _canon(manifest)
    (handoff_dir / "HANDOFF_MANIFEST.json").write_bytes(manifest_bytes)
    names["HANDOFF_MANIFEST.json"] = {
        "bytes": len(manifest_bytes), "sha256": _sha(manifest_bytes)
    }
    sums = "".join(
        f"{names[name]['sha256']}  {name}\n" for name in sorted(names)
    ).encode("utf-8")
    (handoff_dir / "SHA256SUMS.txt").write_bytes(sums)
    zip_path = root / "T9_G4_v2_QAT_continuation_PASS_ae5a86d_handoff.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED,
                         compresslevel=9) as zf:
        for name in sorted(list(names) + ["SHA256SUMS.txt"]):
            zf.write(handoff_dir / name, arcname=name)
    zip_sha = _file_sha(zip_path)
    (root / (zip_path.name + ".sha256")).write_text(
        f"{zip_sha}  {zip_path.name}\n", encoding="utf-8"
    )
    return {
        "directory": str(handoff_dir),
        "zip": str(zip_path),
        "zip_bytes": zip_path.stat().st_size,
        "zip_sha256": zip_sha,
        "manifest_sha256": _sha(manifest_bytes),
        "files": names,
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--trainer-repo", required=True)
    ap.add_argument("--torch-site", default="")
    ap.add_argument("--bridge-dir", required=True)
    ap.add_argument("--config", required=True)
    ap.add_argument("--source-checkpoint", required=True)
    ap.add_argument("--output-dir", required=True)
    ap.add_argument("--owner-authorization", required=True)
    ap.add_argument("--owner-authorization-sha256", required=True)
    ap.add_argument("--fixed-probe", required=True,
                    help="frozen source parity_probe.json (fixed contexts/candidate IDs)")
    ap.add_argument("--max-steps", type=int, default=MAX_OPTIMIZER_STEPS)
    ap.add_argument("--lr", type=float, default=CONTINUATION_LR)
    ap.add_argument("--checkpoint-every", type=int, default=250)
    ap.add_argument("--control-every", type=int, default=500)
    ap.add_argument("--device", default="cuda", choices=("cuda",))
    args = ap.parse_args(argv)

    trainer_repo, trainer = _load_trainer(
        args.trainer_repo, args.torch_site, EXPECTED_TRAINER_COMMIT
    )
    torch = trainer.torch
    np = trainer.np
    t9 = trainer._load_train_module()

    _check(torch.cuda.is_available(), "CUDA is required")
    _check(args.max_steps == MAX_OPTIMIZER_STEPS,
           f"this continuation is bounded to exactly {MAX_OPTIMIZER_STEPS} optimizer steps")
    _check(abs(args.lr - CONTINUATION_LR) < 1e-12,
           f"continuation LR must be {CONTINUATION_LR}")
    _check(args.checkpoint_every == 250
           and args.control_every == 500
           and args.max_steps % args.checkpoint_every == 0
           and args.max_steps % args.control_every == 0,
           "checkpoint/control cadence mismatch")

    src = Path(args.source_checkpoint)
    _check(src.is_file(), "source checkpoint not found")
    source_sha = _file_sha(src)
    _check(source_sha == EXPECTED_SOURCE_CKPT_SHA,
           "source checkpoint SHA-256 mismatch")
    _check(Path(args.config).is_file(), "config not found")
    config_sha = _file_sha(args.config)
    _check(config_sha == EXPECTED_CONFIG_SHA, "config SHA-256 mismatch")
    _check(Path(args.bridge_dir).is_dir(), "bridge dir not found")
    config_obj = json.loads(Path(args.config).read_text(encoding="utf-8"))

    out = trainer.private_path_outside_repo(args.output_dir, role="QAT continuation output")
    _check(out.parent.is_dir(), "continuation output parent must exist")
    _check(not out.exists() and not out.is_symlink(),
           "continuation output must be a new directory")
    _check(not out.is_relative_to(trainer_repo),
           "continuation output must be outside trainer repo")
    orig_output = trainer.private_path_outside_repo(src.parent.parent, role="source output")
    original_hashes_before = {
        "best_clean_v2.pt": _file_sha(orig_output / "checkpoints" / "best_clean_v2.pt"),
        "last_clean_v2.pt": _file_sha(orig_output / "checkpoints" / "last_clean_v2.pt"),
        "neural_lm.bin.gz": _file_sha(orig_output / "neural_lm.bin.gz"),
        "parity_probe.json": _file_sha(orig_output / "parity_probe.json"),
        "training_receipt.json": _file_sha(orig_output / "training_receipt.json"),
    }

    br = trainer.load_bridge(args.bridge_dir, args.config)
    identity = trainer.expected_identity(br)
    _check(br["config_sha"] == EXPECTED_CONFIG_SHA, "bridge config SHA mismatch")
    _check(identity == EXPECTED_IDENTITY, "bridge identity mismatch")
    _check(br["receipt_sha"] == EXPECTED_BRIDGE_SHA, "bridge receipt SHA mismatch")
    _check(br["cfg"] == config_obj, "config differs from loaded bridge config")

    expected_auth = {
        "max_optimizer_steps": MAX_OPTIMIZER_STEPS,
        "lr": CONTINUATION_LR,
        "batch_size": int(br["cfg"]["training"]["batch_size"]),
        "grad_accum_steps": int(br["cfg"]["training"]["grad_accum_steps"]),
        "amp": bool(br["cfg"]["training"].get("amp", True)),
        "checkpoint_every_steps": 250,
        "control_every_steps": 500,
        "trainer_commit": EXPECTED_TRAINER_COMMIT,
        "bridge_receipt_sha256": EXPECTED_BRIDGE_SHA,
        "config_sha256": EXPECTED_CONFIG_SHA,
        "source_checkpoint_sha256": EXPECTED_SOURCE_CKPT_SHA,
        "source_checkpoint_basename": src.name,
        "checkpoint_identity_sha256": EXPECTED_IDENTITY,
        "parity_fp32_to_quantized_tolerance": PARITY_FP32_TOL,
        "parity_quantized_to_js_tolerance": PARITY_QUANT_TOL,
        "validation_p2_min_percent": VALIDATION_P2_MIN,
        "diagnostic_sample_seed": DIAG_SEED,
        "diagnostic_sample_size": DIAG_SAMPLES,
        "diagnostic_p95_max": DIAG_P95_MAX,
        "diagnostic_gt_tolerance_max_fraction": DIAG_GT_TOL_MAX_FRACTION,
    }
    authorization_info = _load_owner_authorization(
        args.owner_authorization, args.owner_authorization_sha256, expected_auth
    )
    _check(expected_auth["amp"] is False, "continuation requires amp=false FP32")

    source_probe = json.loads(Path(args.fixed_probe).read_text(encoding="utf-8"))
    _check(source_probe.get("schema_version") == 2
           and source_probe.get("vocab_size") == br["vocab"]["vocab_size"]
           and source_probe.get("ru_count") == br["ru_count"]
           and source_probe.get("en_count") == br["en_count"],
           "fixed probe metadata mismatch")

    payload = torch.load(src, map_location="cuda", weights_only=False)
    trainer.validate_checkpoint_payload(payload, br, identity)
    _check(int(payload["global_step"]) == EXPECTED_SOURCE_STEP,
           "source checkpoint global_step mismatch")
    _check(bool(payload.get("qat_active")) is True,
           "source checkpoint must have QAT active")

    # Create private output skeleton before training.
    out.mkdir(mode=0o700)
    ckpt_dir = out / "checkpoints"
    ctrl_dir = out / "controls"
    log_dir = out / "logs"
    for d in (ckpt_dir, ctrl_dir, log_dir):
        d.mkdir(mode=0o700)
    log_path = log_dir / "continuation.log"
    log_file = open(log_path, "a", encoding="utf-8")

    def log(event):
        line = json.dumps(event, ensure_ascii=False, sort_keys=True)
        print(line, flush=True)
        log_file.write(line + "\n")
        log_file.flush()

    cfg = br["cfg"]
    tr = cfg["training"]
    device = torch.device("cuda")
    model = t9.T9NeuralReranker(
        vocab_size=br["vocab"]["vocab_size"], dim=trainer.DIM,
        ffn_dim=trainer.FFN_DIM, num_layers=trainer.NUM_LAYERS,
        num_heads=trainer.NUM_HEADS,
        topic_hidden_dim=trainer.TOPIC_HIDDEN_DIM,
    ).to(device)
    with torch.no_grad():
        freq_prob = np.maximum(br["token_freq"], 1.0) / float(br["token_freq"].sum())
        init_bias = np.log(freq_prob).astype(np.float32)
        init_bias -= float(np.mean(init_bias[trainer.SPECIAL_COUNT:]))
        model.vocab_bias.copy_(torch.from_numpy(init_bias).to(device))
    ema = t9.ModelEMA(model, decay=tr["ema_decay"]) if tr["ema_decay"] > 0.0 else None
    _check(ema is not None, "continuation requires EMA")
    decay_params, nodecay_params = [], []
    for name, param in model.named_parameters():
        if not param.requires_grad:
            continue
        if param.ndim < 2 or "norm" in name or "ln" in name or "bias" in name:
            nodecay_params.append(param)
        else:
            decay_params.append(param)
    optimizer = torch.optim.AdamW(
        [
            {"params": decay_params, "weight_decay": tr["weight_decay"]},
            {"params": nodecay_params, "weight_decay": 0.0},
        ],
        lr=args.lr, betas=(0.9, 0.98), eps=1e-8,
    )
    scaler = torch.amp.GradScaler("cuda", enabled=False)
    model.load_state_dict(payload["state_dict"])
    if payload.get("ema_state") is not None:
        ema.load_state_dict(payload["ema_state"], device)
    optimizer.load_state_dict(payload["optimizer"])
    scaler.load_state_dict(payload["scaler"])
    if payload.get("torch_rng") is not None:
        torch.set_rng_state(payload["torch_rng"].cpu())
    if payload.get("cuda_rng") is not None:
        try:
            torch.cuda.set_rng_state_all([s.cpu() for s in payload["cuda_rng"]])
        except Exception:
            pass
    model.set_qat(True)
    model.train()

    words = br["words"]
    content_mask = t9.build_content_mask(words)
    sampler = trainer.CleanDocumentChunkSampler(
        br["train"]["tokens"], br["train"]["doc_starts"], br["train"]["doc_langs"],
        content_mask, seq_len=trainer.SEQ_LEN, seed=int(tr["seed"]),
    )
    batch_size = int(tr["batch_size"])
    grad_accum = int(tr["grad_accum_steps"])
    _check(grad_accum == 1 and batch_size == 256,
           "continuation expects B256 grad_accum=1")
    steps_per_epoch = (sampler.num_chunks // batch_size) // grad_accum
    _check(steps_per_epoch > 0, "no train chunks")
    train_chunks = np.arange(sampler.num_chunks, dtype=np.int64)

    p1_tab, p2_tab, p3_tab, p4_tab, p2_exact_counts = t9.build_hard_prefix_tables(
        words, br["ru_count"], br["token_freq"]
    )
    proposal = np.zeros(br["vocab"]["vocab_size"], dtype=np.float64)
    proposal[trainer.SPECIAL_COUNT:] = np.power(
        np.maximum(1.0, br["token_freq"][trainer.SPECIAL_COUNT:]), 0.75
    )
    proposal /= proposal.sum()
    proposal_cdf = torch.from_numpy(np.cumsum(proposal).astype(np.float32)).to(device)
    log_q_prob = torch.from_numpy(np.log(np.maximum(proposal, 1e-12)).astype(np.float32)).to(device)
    p1_gpu = torch.from_numpy(p1_tab).long().to(device)
    p2_gpu = torch.from_numpy(p2_tab).long().to(device)
    p3_gpu = torch.from_numpy(p3_tab).long().to(device)
    p4_gpu = torch.from_numpy(p4_tab).long().to(device)
    p2_exact_gpu = torch.from_numpy(p2_exact_counts).to(device)

    val_sampler = trainer.CleanDocumentChunkSampler(
        br["validation"]["tokens"], br["validation"]["doc_starts"],
        br["validation"]["doc_langs"], content_mask,
        seq_len=trainer.SEQ_LEN, seed=int(tr["seed"]),
    )
    val_chunks = np.arange(val_sampler.num_chunks, dtype=np.int64)
    fixed_val_batches = t9.build_fixed_val_batches(
        val_sampler, val_chunks, batch_size=batch_size,
        max_steps=int(tr["eval_validation_max_steps"]),
        topic_keep_prob=float(tr["topic_keep_prob"]),
        topic_mode=tr["topic_mode"], eval_seed=202601,
    )
    cos, sin = t9.precompute_rope(trainer.SEQ_LEN, trainer.HEAD_DIM, device)
    mask_full = t9.build_banded_causal_mask(trainer.SEQ_LEN, trainer.MAX_ATTN_WINDOW, device)
    short_masks = [
        t9.build_banded_causal_mask(trainer.SEQ_LEN, w, device) for w in (2, 3, 4, 5)
    ]

    global_step = int(payload["global_step"])
    epoch = int(payload["epoch"])
    step_in_epoch = int(payload["step_in_epoch"])
    if step_in_epoch >= steps_per_epoch:
        epoch += 1
        step_in_epoch = 0
    best_val_p2 = float(payload.get("best_val_p2", -1.0))
    perm = np.random.default_rng(123 + epoch).permutation(train_chunks)
    micro_offset = step_in_epoch * grad_accum
    micro_iter = sampler.iter_prefetched(
        perm[micro_offset * batch_size:], batch_size,
        topic_keep_prob=float(tr["topic_keep_prob"]),
        topic_mode=tr["topic_mode"], epoch=epoch,
        skip_steps=micro_offset, base_seed=1000,
    )

    log({
        "event": "continuation-start",
        "trainer_commit": EXPECTED_TRAINER_COMMIT,
        "profile": cfg["profile"],
        "identity_sha256": identity,
        "bridge_receipt_sha256": br["receipt_sha"],
        "config_sha256": br["config_sha"],
        "source_checkpoint_sha256": source_sha,
        "source_global_step": global_step,
        "source_epoch": payload["epoch"],
        "source_step_in_epoch": payload["step_in_epoch"],
        "start_epoch": epoch,
        "steps_per_epoch": int(steps_per_epoch),
        "sampler_version": trainer.CleanDocumentChunkSampler.sampler_version,
        "precision": "fp32",
        "amp_enabled": False,
        "lr": args.lr,
        "max_steps": args.max_steps,
        "owner_authorization_sha256": authorization_info["sha256"],
        "device": str(device),
        "gpu": torch.cuda.get_device_name(0),
    })

    def eval_state(state):
        model.load_state_dict(state)
        model.eval()
        ev = t9.evaluate_model(
            model, val_sampler, val_chunks, proposal_cdf, log_q_prob,
            p1_gpu, p2_gpu, p3_gpu, p4_gpu, cos, sin, mask_full, device,
            batch_size=batch_size, k_global=min(int(tr["k_global"]), 1024),
            fixed_val_batches=fixed_val_batches,
            p2_exact_counts_gpu=p2_exact_gpu,
        )
        return ev

    def export_control(state, tag, cont_step, val_ev):
        state_cpu = {k: v.detach().cpu().clone() for k, v in state.items()}
        cdir = ctrl_dir / f"step_{cont_step:04d}" / tag
        cdir.mkdir(parents=True, exist_ok=False)
        model.load_state_dict(state_cpu)
        model.eval()
        model.set_qat(False)
        model_path = cdir / "neural_lm.bin.gz"
        t9.export_neural_lm(model, words, br["ru_count"], br["en_count"],
                             str(model_path), parity_out=None)
        probe_path = cdir / "parity_probe.json"
        probe_info = trainer.write_parity_probe(
            model, words, br["ru_count"], probe_path,
            exported_model_path=model_path,
        )
        new_probe = json.loads(probe_path.read_text(encoding="utf-8"))
        _check(_probe_spec(new_probe) == _probe_spec(source_probe),
               "control probe contexts/candidate IDs differ from frozen source probe")
        js_proc = subprocess.run(
            ["node", str(trainer_repo / "research" / "training" / "check_t9nl_parity.js"),
             str(model_path), str(probe_path), str(trainer_repo)],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
            timeout=180,
        )
        if not js_proc.stdout.strip():
            raise RuntimeError("JS parity produced no JSON: " + js_proc.stderr)
        parity_report = json.loads(js_proc.stdout)
        (cdir / "native_parity_v2.json").write_text(
            js_proc.stdout, encoding="utf-8"
        )
        diag = _diagnostic_sample(trainer, t9, br, state_cpu, model_path)
        (cdir / "diagnostic_sample.json").write_bytes(_canon(diag))
        fp_ok = bool(parity_report.get("fp32_to_quantized_fidelity", {}).get("pass"))
        q_ok = bool(parity_report.get("quantized_python_vs_js", {}).get("pass"))
        all_ok = (
            parity_report.get("status") == "t9nl-js-parity-ok"
            and fp_ok and q_ok
            and float(val_ev["val_p2_top1"]) >= VALIDATION_P2_MIN
            and bool(diag["pass"])
        )
        ctrl_receipt = {
            "schema_version": 1,
            "stage": "G4",
            "kind": "g4-qat-continuation-control",
            "cont_step": cont_step,
            "global_step": global_step,
            "tag": tag,
            "model_path": model_path.name,
            "model_bytes": model_path.stat().st_size,
            "model_sha256": _file_sha(model_path),
            "probe_sha256": _file_sha(probe_path),
            "probe_info": probe_info,
            "fixed_probe_spec_matches_source": True,
            "validation": val_ev,
            "parity": parity_report,
            "diagnostic_sample": diag,
            "all_criteria_pass": bool(all_ok),
            "owner_authorization_sha256": authorization_info["sha256"],
        }
        (cdir / "control_receipt.json").write_bytes(_canon(ctrl_receipt))
        log({
            "event": "continuation-control",
            "cont_step": cont_step,
            "global_step": global_step,
            "tag": tag,
            "val_p2_top1": val_ev["val_p2_top1"],
            "model_sha256": ctrl_receipt["model_sha256"],
            "quantized_python_vs_js": parity_report.get("quantized_python_vs_js"),
            "fp32_to_quantized_fidelity": parity_report.get("fp32_to_quantized_fidelity"),
            "diagnostic_sample": {
                k: diag[k] for k in ("p95_abs_diff", "share_gt_025", "max_abs_diff", "pass")
            },
            "all_criteria_pass": bool(all_ok),
        })
        return ctrl_receipt

    def save_checkpoint(path, cont_step):
        payload_out = {
            "checkpoint_family": trainer.CHECKPOINT_FAMILY,
            "checkpoint_schema_version": trainer.CHECKPOINT_SCHEMA_VERSION,
            "bridge_version": trainer.BRIDGE_VERSION,
            "sampler_version": trainer.CleanDocumentChunkSampler.sampler_version,
            "identity_sha256": identity,
            "adapter_receipt_sha256": br["receipt_sha"],
            "corpus_identity_sha256": br["receipt"]["corpus_identity_sha256"],
            "vocab_order_sha256": br["vocab_order_sha"],
            "config_sha256": br["config_sha"],
            "profile": cfg["profile"],
            "architecture": cfg["architecture"],
            "training": cfg["training"],
            "state_dict": {k: v.detach().cpu().clone() for k, v in model.state_dict().items()},
            "ema_state": ema.state_dict() if ema is not None else None,
            "optimizer": optimizer.state_dict(),
            "scaler": scaler.state_dict(),
            "epoch": int(epoch),
            "step_in_epoch": int(step_in_epoch),
            "global_step": int(global_step),
            "qat_active": True,
            "best_val_p2": float(best_val_p2),
            "torch_rng": torch.get_rng_state(),
            "cuda_rng": torch.cuda.get_rng_state_all() if device.type == "cuda" else None,
            "continuation": {
                "schema_version": 1,
                "kind": "g4-qat-continuation",
                "sampler_version": trainer.CleanDocumentChunkSampler.sampler_version,
                "source_checkpoint_sha256": EXPECTED_SOURCE_CKPT_SHA,
                "source_global_step": EXPECTED_SOURCE_STEP,
                "cont_step": int(cont_step),
                "owner_authorization_sha256": authorization_info["sha256"],
            },
        }
        trainer.validate_checkpoint_payload(payload_out, br, identity)
        t9.atomic_torch_save(payload_out, str(path))

    step_times = []
    checkpoint_times = []
    validation_times = []
    controls = []
    selected = None
    first_step_seconds = None
    peak_cuda = 0
    start_wall = time.time()

    def control(cont_step):
        nonlocal best_val_p2, selected
        t_ctrl = time.perf_counter()
        raw_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        ema_backup = ema.swap_in(model)
        ema_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        ema.restore(model, ema_backup)
        t_eval = time.perf_counter()
        ev_raw = eval_state(raw_state)
        ev_ema = eval_state(ema_state)
        val_time = time.perf_counter() - t_eval
        validation_times.append(val_time)
        # Evaluate both states at every control; prefer higher val_p2 if both pass.
        order = ["raw", "ema"] if ev_raw["val_p2_top1"] > ev_ema["val_p2_top1"] else ["ema", "raw"]
        states = {"raw": (raw_state, ev_raw), "ema": (ema_state, ev_ema)}
        results = []
        for tag in order:
            state, ev = states[tag]
            if ev["val_p2_top1"] >= VALIDATION_P2_MIN:
                r = export_control(state, tag, cont_step, ev)
            else:
                r = {"tag": tag, "validation": ev, "all_criteria_pass": False,
                     "skipped_reason": "val_p2_top1_below_min"}
                log({"event": "continuation-control-skip", "cont_step": cont_step,
                     "tag": tag, "val_p2_top1": ev["val_p2_top1"],
                     "reason": "val_p2_top1_below_min"})
            results.append(r)
            if r.get("all_criteria_pass"):
                if selected is None or ev["val_p2_top1"] > selected["validation"]["val_p2_top1"]:
                    selected = r
        controls.append({
            "cont_step": cont_step,
            "global_step": global_step,
            "raw_validation": ev_raw,
            "ema_validation": ev_ema,
            "validation_seconds": val_time,
            "candidates": results,
            "selected_pass": selected is not None,
        })
        best_val_p2 = max(best_val_p2, float(ev_raw["val_p2_top1"]), float(ev_ema["val_p2_top1"]))
        # Restore live raw model and QAT/train mode.
        model.load_state_dict(raw_state)
        model.set_qat(True)
        model.train()
        log({"event": "continuation-control-time", "cont_step": cont_step,
             "seconds": round(time.perf_counter() - t_ctrl, 6)})
        return selected is not None

    try:
        for cont_step in range(1, args.max_steps + 1):
            if step_in_epoch >= steps_per_epoch:
                epoch += 1
                step_in_epoch = 0
                perm = np.random.default_rng(123 + epoch).permutation(train_chunks)
                micro_iter = sampler.iter_prefetched(
                    perm, batch_size,
                    topic_keep_prob=float(tr["topic_keep_prob"]),
                    topic_mode=tr["topic_mode"], epoch=epoch,
                    skip_steps=0, base_seed=1000,
                )
            t0 = time.perf_counter()
            optimizer.zero_grad(set_to_none=True)
            loss_sum = 0.0
            lg_sum = 0.0
            lp_sum = 0.0
            next_step = global_step + 1
            for param_group in optimizer.param_groups:
                param_group["lr"] = args.lr
            for _micro in range(grad_accum):
                x_np, y_np, t_np, tm_np = next(micro_iter)
                x = torch.from_numpy(x_np).to(device, non_blocking=True)
                y = torch.from_numpy(y_np).to(device, non_blocking=True)
                t = torch.from_numpy(t_np).to(device, non_blocking=True)
                tm = torch.from_numpy(tm_np).to(device, non_blocking=True)
                attn_mask = (
                    mask_full if (next_step % 4 != 0)
                    else short_masks[(next_step // 4) % len(short_masks)]
                )
                with torch.amp.autocast("cuda", dtype=torch.float16, enabled=False):
                    q = model.forward_queries(x, t, tm, cos, sin, attn_mask)
                    q_flat = q.reshape(-1, model.dim)
                    y_flat = y.reshape(-1)
                    vmask = ((y_flat != 0) & (y_flat != 1) & (y_flat != 2))
                    loss, lg, lp = t9.compute_dual_loss(
                        model, q_flat, y_flat, vmask, proposal_cdf, log_q_prob,
                        p1_gpu, p2_gpu, p3_gpu, p4_gpu,
                        k_global=int(tr["k_global"]),
                    )
                scaler.scale(loss / grad_accum).backward()
                loss_sum += float(loss.item())
                lg_sum += float(lg.item())
                lp_sum += float(lp.item())
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), float(tr["grad_clip_norm"]))
            scaler.step(optimizer)
            scaler.update()
            ema.update(model, next_step)
            global_step = next_step
            step_in_epoch += 1
            elapsed = time.perf_counter() - t0
            step_times.append(elapsed)
            if first_step_seconds is None:
                first_step_seconds = elapsed
            peak_cuda = max(peak_cuda, int(torch.cuda.max_memory_allocated()))
            if cont_step == 1 or cont_step % 100 == 0 or cont_step == args.max_steps:
                log({
                    "event": "continuation-step",
                    "cont_step": cont_step,
                    "global_step": global_step,
                    "epoch": epoch,
                    "step_in_epoch": step_in_epoch,
                    "loss": round(loss_sum / grad_accum, 6),
                    "loss_global": round(lg_sum / grad_accum, 6),
                    "loss_prefix": round(lp_sum / grad_accum, 6),
                    "lr": args.lr,
                    "step_seconds": round(elapsed, 6),
                    "qat_active": True,
                    "precision": "fp32",
                    "amp_enabled": False,
                })
            if cont_step % args.checkpoint_every == 0:
                t_ck = time.perf_counter()
                save_checkpoint(ckpt_dir / f"cont_step_{cont_step:04d}.pt", cont_step)
                save_checkpoint(ckpt_dir / "last_clean_v2.pt", cont_step)
                checkpoint_times.append(time.perf_counter() - t_ck)
            if cont_step % args.control_every == 0:
                if control(cont_step):
                    break
    finally:
        log_file.flush()
        log_file.close()

    # Verify original output was not modified.
    original_hashes_after = {
        "best_clean_v2.pt": _file_sha(orig_output / "checkpoints" / "best_clean_v2.pt"),
        "last_clean_v2.pt": _file_sha(orig_output / "checkpoints" / "last_clean_v2.pt"),
        "neural_lm.bin.gz": _file_sha(orig_output / "neural_lm.bin.gz"),
        "parity_probe.json": _file_sha(orig_output / "parity_probe.json"),
        "training_receipt.json": _file_sha(orig_output / "training_receipt.json"),
    }
    _check(original_hashes_before == original_hashes_after,
           "original output/checkpoint changed during continuation")

    passed = selected is not None
    if passed:
        sel_dir = Path(selected.get("_dir", "")) if selected.get("_dir") else None
    # Resolve selected directory from control records.
    selected_dir = None
    if passed:
        for c in controls:
            for r in c["candidates"]:
                if r.get("all_criteria_pass") and r.get("model_sha256") == selected.get("model_sha256"):
                    selected_dir = ctrl_dir / f"step_{c['cont_step']:04d}" / r["tag"]
                    break
            if selected_dir:
                break
    total_wall = time.time() - start_wall
    receipt = {
        "schema_version": 1,
        "stage": "G4",
        "kind": "g4-qat-continuation",
        "status": "qat-continuation-pass" if passed else "qat-continuation-fail-no-pass",
        "profile": cfg["profile"],
        "bridge_version": trainer.BRIDGE_VERSION,
        "identity_sha256": identity,
        "config_sha256": br["config_sha"],
        "adapter_receipt_sha256": br["receipt_sha"],
        "corpus_identity_sha256": br["receipt"]["corpus_identity_sha256"],
        "vocab_order_sha256": br["vocab_order_sha"],
        "architecture": cfg["architecture"],
        "training_config": cfg["training"],
        "trainer": {
            "repo_commit": EXPECTED_TRAINER_COMMIT,
            "module_path": str(Path(trainer.__file__).resolve()),
            "sampler_version": trainer.CleanDocumentChunkSampler.sampler_version,
        },
        "source": {
            "checkpoint_path": str(src),
            "checkpoint_sha256": source_sha,
            "global_step": EXPECTED_SOURCE_STEP,
            "original_output_dir": str(orig_output),
            "original_output_hashes_before": original_hashes_before,
            "original_output_hashes_after": original_hashes_after,
            "original_output_preserved": original_hashes_before == original_hashes_after,
            "fixed_probe_path": str(Path(args.fixed_probe)),
            "fixed_probe_sha256": _file_sha(args.fixed_probe),
        },
        "owner_authorization": {
            "required": True,
            "verified": True,
            "pinned_sha256": authorization_info["sha256"],
            "authorization": authorization_info["authorization"],
        },
        "continuation": {
            "policy": "qat-from-first-step",
            "steps_completed": len(step_times),
            "max_steps": args.max_steps,
            "final_global_step": global_step,
            "lr": args.lr,
            "lr_schedule": "constant",
            "batch_size": batch_size,
            "grad_accum_steps": grad_accum,
            "precision": "fp32",
            "amp_enabled": False,
            "k_global": int(tr["k_global"]),
            "ema_decay": float(tr["ema_decay"]),
            "checkpoint_every_steps": args.checkpoint_every,
            "control_every_steps": args.control_every,
            "first_step_seconds": first_step_seconds,
            "mean_step_seconds": (sum(step_times) / len(step_times)) if step_times else None,
            "last_step_seconds": step_times[-1] if step_times else None,
            "step_times_seconds": step_times,
            "validation_times_seconds": validation_times,
            "checkpoint_times_seconds": checkpoint_times,
            "total_wall_seconds": total_wall,
            "peak_cuda_memory_allocated_bytes": peak_cuda,
            "peak_rss_bytes": trainer._peak_rss_bytes(),
        },
        "controls": controls,
        "selected": selected,
        "selected_dir": str(selected_dir) if selected_dir else None,
        "gates": {
            "parity_fp32_to_quantized_tolerance_unchanged": PARITY_FP32_TOL,
            "parity_quantized_to_js_tolerance_unchanged": PARITY_QUANT_TOL,
            "validation_p2_min_percent": VALIDATION_P2_MIN,
            "diagnostic_p95_max": DIAG_P95_MAX,
            "diagnostic_gt_tolerance_max_fraction": DIAG_GT_TOL_MAX_FRACTION,
            "quality_claim": False,
            "production_replacement_allowed": False,
            "distribution_allowed": False,
            "no_dev_run": True,
            "original_checkpoint_unchanged": original_hashes_before == original_hashes_after,
        },
    }
    if passed and selected_dir is not None:
        model_path = selected_dir / "neural_lm.bin.gz"
        model_bytes = model_path.stat().st_size
        model_sha = _file_sha(model_path)
        manifest_path = Path(str(model_path) + ".manifest.json")
        probe_path = selected_dir / "parity_probe.json"
        parity_path = selected_dir / "native_parity_v2.json"
        diag_path = selected_dir / "diagnostic_sample.json"
        receipt["model_output"] = {
            "file": "neural_lm.bin.gz",
            "bytes": model_bytes,
            "sha256": model_sha,
            "manifest_file": manifest_path.name,
            "manifest_bytes": manifest_path.stat().st_size,
            "manifest_sha256": _file_sha(manifest_path),
            "parity_file": "parity_probe.json",
            "parity_bytes": probe_path.stat().st_size,
            "parity_sha256": _file_sha(probe_path),
            "parity_probes": selected.get("probe_info", {}).get("probe_count"),
            "native_parity_v2_file": "native_parity_v2.json",
            "native_parity_v2_sha256": _file_sha(parity_path),
            "diagnostic_sample_file": "diagnostic_sample.json",
            "diagnostic_sample_sha256": _file_sha(diag_path),
        }
        receipt["parity"] = {
            "status": selected["parity"]["status"],
            "quantized_python_vs_js": selected["parity"]["quantized_python_vs_js"],
            "fp32_to_quantized_fidelity": selected["parity"]["fp32_to_quantized_fidelity"],
            "diagnostic_sample": selected["diagnostic_sample"],
        }
        receipt["handoff"] = _pack_handoff(
            out, selected_dir, receipt, authorization_info,
            Path(args.config), Path(args.fixed_probe),
            Path(args.bridge_dir) / "vocab.json",
        )
    receipt_path = out / "continuation_receipt.json"
    receipt_path.write_bytes(_canon(receipt))
    (out / "continuation_authorization.json").write_bytes(_canon(authorization_info["authorization"]))
    print(json.dumps({
        "status": receipt["status"],
        "steps_completed": len(step_times),
        "final_global_step": global_step,
        "selected_model_sha256": receipt.get("model_output", {}).get("sha256"),
        "continuation_receipt": str(receipt_path),
        "continuation_receipt_sha256": _file_sha(receipt_path),
        "handoff": receipt.get("handoff"),
    }, ensure_ascii=False, sort_keys=True))
    return 0 if passed else 2


if __name__ == "__main__":
    raise SystemExit(main())
