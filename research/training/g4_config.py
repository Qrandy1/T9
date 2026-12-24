"""Shared strict configuration/JSON helpers for the G4 clean Neural V2 bridge."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

BRIDGE_VERSION = "g4-clean-v2-bridge-v4"
ADAPTER_SCHEMA_VERSION = 1
CHECKPOINT_FAMILY = "t9-clean-v2-g4"
CHECKPOINT_SCHEMA_VERSION = 1

# Existing UNPC/prior-combined large-pilot modes stay exact and are never
# silently reinterpreted as the new mixed-corpus contract.
LEGACY_G2_MODES = ("real-unpc-large-pilot", "synthetic-unpc-large-pilot")
MIXED_G2_MODE = "mixed-approved-clean-corpus-v1"
MIXED_G2_POLICY_VERSION = "t9-mixed-g2-v1"
MIXED_G2_CONTRACT_VERSION = "t9-mixed-g2-v1"
LEGACY_G2_CONTRACT_VERSION = "t9-large-pilot-g2-v1"
REAL_TRAINING_MODES = ("real-unpc-large-pilot", MIXED_G2_MODE)
SYNTHETIC_TRAINING_MODES = ("synthetic-unpc-large-pilot",)
# Classification only: being in this tuple never grants rights or admission.
MIXED_SOURCE_FAMILIES = (
    "tatoeba_cc0",
    "tatoeba_attributed_originals",
    "common_voice_ru",
    "oasst2",
    "unpc",
)

MAGIC = b"T9NL"
FORMAT_VERSION = 1
DIM = 128
FFN_DIM = 512
NUM_LAYERS = 4
NUM_HEADS = 4
HEAD_DIM = DIM // NUM_HEADS
TOPIC_HIDDEN_DIM = 128
MAX_ATTN_WINDOW = 9
SEQ_LEN = 32
ROPE_BASE = 1000.0

TOKEN_PAD = 0
TOKEN_UNK = 1
TOKEN_BOS = 2
TOKEN_COMMA = 3
TOKEN_NUM = 4
SPECIAL_TOKENS = ["<pad>", "<unk>", "<bos>", "<comma>", "<num>"]
SPECIAL_COUNT = len(SPECIAL_TOKENS)

TARGET_RU_VOCAB = 38000
TARGET_EN_VOCAB = 21995
TOTAL_VOCAB = SPECIAL_COUNT + TARGET_RU_VOCAB + TARGET_EN_VOCAB  # 60000
# Preserve the original FP32->int8 quality gate; quantized Python<->JS numerical
# parity is a separate, much tighter check of the exported bytes.
PARITY_FP32_TO_QUANTIZED_TOLERANCE = 0.25
PARITY_QUANTIZED_TO_JS_TOLERANCE = 1e-4

RU_WORD = r"[а-я]+(?:-[а-я]+)*"
EN_WORD = r"[a-z]+(?:[-'][a-z]+)*"


class G4Error(ValueError):
    """Fail-closed G4 bridge error; messages never include raw corpus rows."""


def check(condition, message):
    if not condition:
        raise G4Error(message)


def strict_json(data, where="JSON"):
    """Reject duplicate keys, non-finite numbers and invalid UTF-8."""
    def pairs(items):
        out = {}
        for k, v in items:
            check(k not in out, f"{where}: duplicate JSON key")
            out[k] = v
        return out

    def bad_constant(_value):
        raise G4Error(f"{where}: nonfinite JSON number")

    try:
        return json.loads(
            data.decode("utf-8", errors="strict"),
            object_pairs_hook=pairs,
            parse_constant=bad_constant,
        )
    except G4Error:
        raise
    except (UnicodeError, json.JSONDecodeError, RecursionError) as exc:
        raise G4Error(f"{where}: invalid UTF-8/JSON") from exc


def canonical_bytes(obj):
    return (
        json.dumps(
            obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
        )
        + "\n"
    ).encode("utf-8")


def json_bytes(obj):
    return json.dumps(
        obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode("utf-8")


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def is_hex64(value):
    return (
        isinstance(value, str)
        and len(value) == 64
        and all(c in "0123456789abcdef" for c in value)
    )


def exact_fields(value, names, where):
    check(
        type(value) is dict and set(value) == set(names),
        f"{where}: unexpected or missing fields",
    )
    return value


def validate_config(obj):
    exact_fields(
        obj,
        ("schema_version", "profile", "description", "adapter", "architecture", "training"),
        "config",
    )
    check(type(obj["schema_version"]) is int and obj["schema_version"] == 1,
          "config: unsupported schema_version")
    check(type(obj["profile"]) is str and obj["profile"].strip() == obj["profile"]
          and 0 < len(obj["profile"]) <= 64, "config: invalid profile name")
    check(type(obj["description"]) is str and len(obj["description"]) <= 1000,
          "config: invalid description")

    arch = exact_fields(
        obj["architecture"],
        ("format", "format_version", "dim", "ffn_dim", "num_layers", "num_heads",
         "topic_hidden_dim", "max_attn_window", "seq_len", "rope_base",
         "special_tokens", "ru_vocab_cap", "en_vocab_cap"),
        "config.architecture",
    )
    check(arch["format"] == "T9NL" and arch["format_version"] == FORMAT_VERSION
          and arch["dim"] == DIM and arch["ffn_dim"] == FFN_DIM
          and arch["num_layers"] == NUM_LAYERS and arch["num_heads"] == NUM_HEADS
          and arch["topic_hidden_dim"] == TOPIC_HIDDEN_DIM
          and arch["max_attn_window"] == MAX_ATTN_WINDOW
          and arch["seq_len"] == SEQ_LEN and arch["rope_base"] == ROPE_BASE
          and arch["special_tokens"] == SPECIAL_TOKENS,
          "config: architecture must stay T9NL v1-compatible "
          "(4 layers, dim 128, heads 4, FFN 512, topic 128, seq 32)")

    adapter = exact_fields(
        obj["adapter"],
        ("allowed_g2_modes", "allowed_g2_policy_versions",
         "train_token_target_per_language", "train_token_hard_cap_per_language",
         "train_selection_policy", "vocab_caps", "require_dev_clean",
         "forbid_closed_sets", "max_g2_receipt_bytes"),
        "config.adapter",
    )
    check(adapter["train_selection_policy"] in
          ("refuse_if_exceeds", "deterministic_whole_family"),
          "config.adapter.train_selection_policy invalid")
    check(isinstance(adapter["allowed_g2_modes"], list)
          and len(adapter["allowed_g2_modes"]) > 0
          and all(isinstance(x, str) and x for x in adapter["allowed_g2_modes"])
          and len(set(adapter["allowed_g2_modes"])) == len(adapter["allowed_g2_modes"]),
          "config.adapter.allowed_g2_modes invalid")
    check(isinstance(adapter["allowed_g2_policy_versions"], list)
          and len(adapter["allowed_g2_policy_versions"]) > 0
          and all(isinstance(x, str) and x for x in adapter["allowed_g2_policy_versions"]),
          "config.adapter.allowed_g2_policy_versions invalid")
    for key in ("train_token_target_per_language", "train_token_hard_cap_per_language"):
        value = adapter[key]
        if value is not None:
            exact_fields(value, ("ru", "en"), "config.adapter." + key)
            for lang in ("ru", "en"):
                check(type(value[lang]) is int and value[lang] > 0,
                      f"config.adapter.{key}.{lang} must be a positive int")
    check(adapter["train_token_target_per_language"] is None
          or adapter["train_token_hard_cap_per_language"] is None
          or all(adapter["train_token_target_per_language"][l]
                 <= adapter["train_token_hard_cap_per_language"][l]
                 for l in ("ru", "en")),
          "config.adapter token target exceeds hard cap")
    vocab_caps = exact_fields(adapter["vocab_caps"], ("ru", "en"),
                              "config.adapter.vocab_caps")
    check(all(type(vocab_caps[l]) is int and 1 <= vocab_caps[l] <= 100000
               for l in ("ru", "en"))
          and arch["ru_vocab_cap"] == vocab_caps["ru"]
          and arch["en_vocab_cap"] == vocab_caps["en"],
          "config.adapter.vocab_caps invalid or differs from architecture caps")
    check(adapter["require_dev_clean"] is True,
          "config.adapter.require_dev_clean must be true")
    check(adapter["forbid_closed_sets"] is True,
          "config.adapter.forbid_closed_sets must be true")
    check(type(adapter["max_g2_receipt_bytes"]) is int
          and 1024 <= adapter["max_g2_receipt_bytes"] <= 32 * 1024 * 1024,
          "config.adapter.max_g2_receipt_bytes invalid")

    required_training_fields = (
        "epochs", "batch_size", "grad_accum_steps", "lr", "weight_decay",
        "ema_decay", "k_global", "warmup_fraction", "warmup_steps_min",
        "qat_start_fraction", "grad_clip_norm", "eval_every_steps",
        "save_every_steps", "eval_validation_max_steps", "topic_keep_prob",
        "topic_mode", "seed", "max_steps",
    )
    training = obj["training"]
    check(
        type(training) is dict
        and set(required_training_fields) <= set(training)
        and set(training) <= set(required_training_fields) | {"amp"},
        "config.training: unexpected or missing fields",
    )
    # Optional explicit precision switch: absence keeps legacy CUDA AMP
    # behavior; amp=false forces fp32 without autocast/GradScaler. The value is
    # included in config_sha256, training_config_sha256 and checkpoint identity.
    if "amp" in training:
        check(type(training["amp"]) is bool,
              "config.training.amp must be a boolean (true=AMP fp16, false=fp32)")
    check(type(training["epochs"]) is int and 1 <= training["epochs"] <= 100,
          "config.training.epochs invalid")
    check(type(training["batch_size"]) is int and 1 <= training["batch_size"] <= 4096,
          "config.training.batch_size invalid")
    check(type(training["grad_accum_steps"]) is int and 1 <= training["grad_accum_steps"] <= 1024,
          "config.training.grad_accum_steps invalid")
    check(type(training["lr"]) in (int, float) and 0 < training["lr"] <= 1.0,
          "config.training.lr invalid")
    check(type(training["weight_decay"]) in (int, float)
          and 0 <= training["weight_decay"] <= 1.0,
          "config.training.weight_decay invalid")
    check(type(training["ema_decay"]) in (int, float)
          and 0 <= training["ema_decay"] < 1.0,
          "config.training.ema_decay invalid")
    check(type(training["k_global"]) is int and 1 <= training["k_global"] <= 65536,
          "config.training.k_global invalid")
    check(type(training["warmup_fraction"]) in (int, float)
          and 0 <= training["warmup_fraction"] <= 1.0,
          "config.training.warmup_fraction invalid")
    check(type(training["warmup_steps_min"]) is int and training["warmup_steps_min"] >= 0,
          "config.training.warmup_steps_min invalid")
    check(type(training["qat_start_fraction"]) in (int, float)
          and 0 <= training["qat_start_fraction"] <= 1.0,
          "config.training.qat_start_fraction invalid")
    check(type(training["grad_clip_norm"]) in (int, float)
          and 0 < training["grad_clip_norm"] <= 100,
          "config.training.grad_clip_norm invalid")
    check(type(training["eval_every_steps"]) is int and training["eval_every_steps"] >= 1,
          "config.training.eval_every_steps invalid")
    check(type(training["save_every_steps"]) is int and training["save_every_steps"] >= 1,
          "config.training.save_every_steps invalid")
    check(type(training["eval_validation_max_steps"]) is int
          and training["eval_validation_max_steps"] >= 1,
          "config.training.eval_validation_max_steps invalid")
    check(type(training["topic_keep_prob"]) in (int, float)
          and 0 <= training["topic_keep_prob"] <= 1,
          "config.training.topic_keep_prob invalid")
    check(training["topic_mode"] in ("causal_left",),
          "config.training.topic_mode must be causal_left")
    check(type(training["seed"]) is int and training["seed"] >= 0,
          "config.training.seed invalid")
    check(type(training["max_steps"]) is int and training["max_steps"] >= 0,
          "config.training.max_steps invalid")
    return obj


def load_config(path):
    p = Path(path)
    check(p.is_file(), "config file not found")
    raw = p.read_bytes()
    check(len(raw) <= 2 * 1024 * 1024, "config exceeds 2 MiB")
    obj = strict_json(raw, "config")
    validate_config(obj)
    return obj, sha256_bytes(raw)
