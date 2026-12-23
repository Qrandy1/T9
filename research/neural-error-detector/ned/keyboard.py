"""Physical QWERTY / ЙЦУКЕН keyboard adjacency and layout conversion."""

from __future__ import annotations

import math

ROWS = [
    ("`1234567890-=", 0.0),
    ("qwertyuiop[]", 0.5),
    ("asdfghjkl;'", 0.75),
    ("zxcvbnm,./", 1.25),
]

QWERTY_TO_RU = {
    "`": "ё",
    "q": "й", "w": "ц", "e": "у", "r": "к", "t": "е", "y": "н", "u": "г",
    "i": "ш", "o": "щ", "p": "з", "[": "х", "]": "ъ",
    "a": "ф", "s": "ы", "d": "в", "f": "а", "g": "п", "h": "р", "j": "о",
    "k": "л", "l": "д", ";": "ж", "'": "э",
    "z": "я", "x": "ч", "c": "с", "v": "м", "b": "и", "n": "т", "m": "ь",
    ",": "б", ".": "ю", "/": ".",
}
RU_TO_QWERTY = {v: k for k, v in QWERTY_TO_RU.items()}

RU_ALPHABET = "абвгдеёжзийклмнопрстуфхцчшщъыьэюя"
EN_ALPHABET = "abcdefghijklmnopqrstuvwxyz"


def _build_positions() -> dict[str, tuple[float, float]]:
    pos: dict[str, tuple[float, float]] = {}
    for row_idx, (row, offset) in enumerate(ROWS):
        for col_idx, ch in enumerate(row):
            pos[ch] = (offset + float(col_idx), float(row_idx))
    return pos


_POS = _build_positions()


def _qwerty_neighbors() -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for ch, (x, y) in _POS.items():
        neigh: list[tuple[float, str]] = []
        for other, (ox, oy) in _POS.items():
            if other == ch:
                continue
            dist = math.hypot(ox - x, oy - y)
            if dist <= 1.2:
                neigh.append((dist, other))
        neigh.sort(key=lambda t: (t[0], t[1]))
        out[ch] = [c for _, c in neigh]
    return out


_QWERTY_NEIGHBORS = _qwerty_neighbors()

EN_NEIGHBORS: dict[str, list[str]] = {
    ch: [n for n in _QWERTY_NEIGHBORS.get(ch, []) if n in EN_ALPHABET]
    for ch in EN_ALPHABET
}

RU_NEIGHBORS: dict[str, list[str]] = {}
for _ru in RU_ALPHABET:
    _key = RU_TO_QWERTY.get(_ru)
    _neigh = []
    if _key:
        for q in _QWERTY_NEIGHBORS.get(_key, []):
            ru = QWERTY_TO_RU.get(q)
            if ru and ru in RU_ALPHABET and ru != _ru and ru not in _neigh:
                _neigh.append(ru)
    RU_NEIGHBORS[_ru] = _neigh
# Frequent confusions on ЙЦУКЕН that are not strict physical neighbours.
for _a, _b in (
    ("ё", "е"), ("е", "ё"), ("ё", "й"), ("й", "ё"), ("ё", "ъ"), ("ъ", "ё"),
    ("ъ", "ь"), ("ь", "ъ"), ("й", "и"), ("и", "й"), ("щ", "ш"), ("ш", "щ"),
):
    if _b not in RU_NEIGHBORS[_a]:
        RU_NEIGHBORS[_a].append(_b)


def is_ru_letter(ch: str) -> bool:
    return len(ch) == 1 and ("а" <= ch.lower() <= "я" or ch.lower() == "ё")


def is_en_letter(ch: str) -> bool:
    return len(ch) == 1 and "a" <= ch.lower() <= "z"


def neighbors_for_char(ch: str) -> list[str]:
    low = ch.lower()
    if low in RU_NEIGHBORS:
        res = RU_NEIGHBORS[low]
    elif low in EN_NEIGHBORS:
        res = EN_NEIGHBORS[low]
    else:
        return []
    if ch.isupper():
        return [c.upper() for c in res]
    return list(res)


def alphabet_for_char(ch: str) -> str:
    return RU_ALPHABET if is_ru_letter(ch) else EN_ALPHABET


def layout_convert(token: str, direction: str) -> str:
    """Convert a token typed with the wrong keyboard layout.

    direction == 'ru_to_en': Cyrillic letters are mapped to the QWERTY keys
    that produce them (e.g. «привет» -> 'ghbdtn').
    direction == 'en_to_ru': Latin letters are mapped to ЙЦУКЕН
    (e.g. 'hello' -> «руддщ»).
    """
    if direction == "ru_to_en":
        table = RU_TO_QWERTY
    elif direction == "en_to_ru":
        table = QWERTY_TO_RU
    else:
        raise ValueError(f"unknown layout direction: {direction}")
    out = []
    for ch in token:
        low = ch.lower()
        mapped = table.get(low)
        if mapped is None:
            out.append(ch)
        elif ch.isupper():
            out.append(mapped.upper())
        else:
            out.append(mapped)
    return "".join(out)


def char_key_distance(a: str, b: str) -> float:
    """Physical key distance for two characters on the same layout (or 3.0)."""
    a_low, b_low = a.lower(), b.lower()
    if a_low == b_low:
        return 0.0
    if is_ru_letter(a_low) and is_ru_letter(b_low):
        ka, kb = RU_TO_QWERTY.get(a_low), RU_TO_QWERTY.get(b_low)
    elif is_en_letter(a_low) and is_en_letter(b_low):
        ka, kb = a_low, b_low
    else:
        return 3.0
    if not ka or not kb or ka not in _POS or kb not in _POS:
        return 3.0
    xa, ya = _POS[ka]
    xb, yb = _POS[kb]
    return float(math.hypot(xa - xb, ya - yb))
