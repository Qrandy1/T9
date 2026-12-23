"""Fixed character vocabulary shared by Python training and the JS runtime."""

from __future__ import annotations

from .common import sha256_text

PAD_ID = 0
UNK_ID = 1
BOS_ID = 2
EOS_ID = 3

CYR_LOWER = "абвгдеёжзийклмнопрстуфхцчшщъыьэюя"
CYR_UPPER = "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ"
LAT_LOWER = "abcdefghijklmnopqrstuvwxyz"
LAT_UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
DIGITS = "0123456789"
SYMBOLS = "-_./@+#:'%"

TOKENS = ["<pad>", "<unk>", "<bos>", "<eos>"] + list(CYR_LOWER + CYR_UPPER + LAT_LOWER + LAT_UPPER + DIGITS + SYMBOLS)
CHAR_TO_ID = {ch: i for i, ch in enumerate(TOKENS)}
VOCAB_SIZE = len(TOKENS)
TOKENS_JSON = "".join(TOKENS)
VOCAB_HASH = sha256_text("\n".join(TOKENS))

# Sanity: no duplicate entries
assert len(CHAR_TO_ID) == VOCAB_SIZE


def encode(token: str, max_len: int = 36, add_bos_eos: bool = True) -> list[int]:
    ids = [CHAR_TO_ID.get(ch, UNK_ID) for ch in token]
    if add_bos_eos:
        ids = [BOS_ID] + ids + [EOS_ID]
    if len(ids) > max_len:
        ids = ids[: max_len - 1] + [EOS_ID]
    return ids


def decode(ids: list[int]) -> str:
    return "".join(TOKENS[i] if 0 <= i < len(TOKENS) and i >= 4 else "" for i in ids)


def token_to_id(ch: str) -> int:
    return CHAR_TO_ID.get(ch, UNK_ID)
