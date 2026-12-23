"""Context-dependent natural typos that happen to spell another valid word.

A token-only classifier cannot distinguish e.g. Russian «лук» in «добавь в
салат лук» (onion, correct) from «открой лук в полу» (typo for «люк»,
hatch).  Such cases are real, but they are *not* suitable for token-level
training because the same surface form has different labels depending on the
sentence.  We therefore keep them in a separate, audited contextual slice with
explicit disambiguating contexts.  They are never mixed into the main
token-level train/validation/test splits unless a future context-aware model is
built; this preserves clean, conflict-free token labels.
"""

from __future__ import annotations

from typing import Any

from .common import stable_hash_hex

# Each pair: the typo token is itself a valid word; the intended word is a
# near neighbour (keyboard/deletion/insertion/transposition).  The contexts are
# hand-authored to make the intended reading unambiguous.
REAL_WORD_TYPO_PAIRS: list[dict[str, str]] = [
    {
        "id": "ru:кот:кто",
        "language": "ru",
        "token": "кот",
        "intended": "кто",
        "error_context": "Сегодня кот из вас дежурит на ресепшене?",
        "clean_context": "Рыжий кот спит на подоконнике.",
        "edit": "transposition",
    },
    {
        "id": "ru:лук:люк",
        "language": "ru",
        "token": "лук",
        "intended": "люк",
        "error_context": "Открой лук в полу подвала, там проходит труба.",
        "clean_context": "Добавь в салат зелёный лук и огурец.",
        "edit": "substitution",
    },
    {
        "id": "ru:компания:кампания",
        "language": "ru",
        "token": "компания",
        "intended": "кампания",
        "error_context": "Перед выборами началась предвыборная компания кандидата.",
        "clean_context": "Наша компания арендует офис в центре города.",
        "edit": "substitution",
    },
    {
        "id": "ru:порок:порог",
        "language": "ru",
        "token": "порок",
        "intended": "порог",
        "error_context": "Он переступил порок родного дома и вошёл внутрь.",
        "clean_context": "Главный порок этого персонажа — гордость.",
        "edit": "key_neighbor",
    },
    {
        "id": "ru:плот:плод",
        "language": "ru",
        "token": "плот",
        "intended": "плод",
        "error_context": "Съешь спелый плот, он очень сладкий.",
        "clean_context": "Деревянный плот медленно плыл по реке.",
        "edit": "key_neighbor",
    },
    {
        "id": "ru:пруд:прут",
        "language": "ru",
        "token": "пруд",
        "intended": "прут",
        "error_context": "Согни железный пруд руками, если хватит сил.",
        "clean_context": "Пруд летом цветёт лилиями и зарастает камышом.",
        "edit": "key_neighbor",
    },
    {
        "id": "ru:кот:код",
        "language": "ru",
        "token": "кот",
        "intended": "код",
        "error_context": "Введите кот из SMS, чтобы подтвердить вход.",
        "clean_context": "Кот громко мяукает у двери.",
        "edit": "substitution",
    },
    {
        "id": "ru:сам:сом",
        "language": "ru",
        "token": "сам",
        "intended": "сом",
        "error_context": "В этой реке водится крупный сам.",
        "clean_context": "Я сам соберу этот шкаф.",
        "edit": "substitution",
    },
    {
        "id": "ru:бок:бак",
        "language": "ru",
        "token": "бок",
        "intended": "бак",
        "error_context": "Заправь бок машины бензином до полного.",
        "clean_context": "Левый бок болит после падения.",
        "edit": "substitution",
    },
    {
        "id": "ru:дочке:доске",
        "language": "ru",
        "token": "дочке",
        "intended": "доске",
        "error_context": "Учитель написал условие мелом на дочке.",
        "clean_context": "Я купил красивый подарок дочке на день рождения.",
        "edit": "substitution",
    },
    {
        "id": "ru:стену:сцену",
        "language": "ru",
        "token": "стену",
        "intended": "сцену",
        "error_context": "Актёр вышел на стену под аплодисменты зала.",
        "clean_context": "Повесь картину на стену рядом с окном.",
        "edit": "substitution",
    },
    {
        "id": "ru:дочку:точку",
        "language": "ru",
        "token": "дочку",
        "intended": "точку",
        "error_context": "Поставь дочку в конце предложения.",
        "clean_context": "Он отвёл дочку в детский сад.",
        "edit": "substitution",
    },
    {
        "id": "ru:том:дом",
        "language": "ru",
        "token": "том",
        "intended": "дом",
        "error_context": "Мы вернулись в наш родной том после отпуска.",
        "clean_context": "Этот том книги описывает войну.",
        "edit": "substitution",
    },
    {
        "id": "ru:лес:лез",
        "language": "ru",
        "token": "лес",
        "intended": "лез",
        "error_context": "Он лес на дерево, чтобы сорвать яблоко.",
        "clean_context": "За деревней шумит густой лес.",
        "edit": "substitution",
    },
    {
        "id": "ru:козу:косу",
        "language": "ru",
        "token": "козу",
        "intended": "косу",
        "error_context": "Она заплела козу и надела бант.",
        "clean_context": "Я видел козу на лугу у реки.",
        "edit": "substitution",
    },
    {
        "id": "ru:горе:гора",
        "language": "ru",
        "token": "горе",
        "intended": "гора",
        "error_context": "Высокое горе видно из окна нашей квартиры.",
        "clean_context": "Его постигло большое горе.",
        "edit": "substitution",
    },
    {
        "id": "ru:сор:сыр",
        "language": "ru",
        "token": "сор",
        "intended": "сыр",
        "error_context": "Купи в магазине сор с плесенью к ужину.",
        "clean_context": "После уборки в углу остался сор.",
        "edit": "substitution",
    },
    {
        "id": "ru:суд:суп",
        "language": "ru",
        "token": "суд",
        "intended": "суп",
        "error_context": "На обед подали горячий суд с хлебом.",
        "clean_context": "Суд вынес решение по делу.",
        "edit": "substitution",
    },
    {
        "id": "ru:рак:мак",
        "language": "ru",
        "token": "рак",
        "intended": "мак",
        "error_context": "В поле расцвёл красный рак.",
        "clean_context": "Рак живёт на дне моря.",
        "edit": "substitution",
    },
    {
        "id": "ru:кость:гость",
        "language": "ru",
        "token": "кость",
        "intended": "гость",
        "error_context": "К нам в дом пришёл дорогой кость.",
        "clean_context": "В супе попалась маленькая кость.",
        "edit": "key_neighbor",
    },
    {
        "id": "en:from:form",
        "language": "en",
        "token": "from",
        "intended": "form",
        "error_context": "Please fill out this from and sign at the bottom.",
        "clean_context": "I received a letter from the bank today.",
        "edit": "transposition",
    },
    {
        "id": "en:trail:trial",
        "language": "en",
        "token": "trail",
        "intended": "trial",
        "error_context": "Start your free 30-day trail and cancel anytime.",
        "clean_context": "We hiked along a narrow mountain trail.",
        "edit": "transposition",
    },
    {
        "id": "en:untied:united",
        "language": "en",
        "token": "untied",
        "intended": "united",
        "error_context": "The Untied States of America signed the treaty.",
        "clean_context": "His shoelaces came untied on the stairs.",
        "edit": "transposition",
    },
    {
        "id": "en:casual:causal",
        "language": "en",
        "token": "casual",
        "intended": "causal",
        "error_context": "The study found a casual relationship between smoking and cancer.",
        "clean_context": "The office allows casual clothes on Fridays.",
        "edit": "transposition",
    },
    {
        "id": "en:angel:angle",
        "language": "en",
        "token": "angel",
        "intended": "angle",
        "error_context": "A right angel measures exactly ninety degrees.",
        "clean_context": "The painting shows an angel with white wings.",
        "edit": "transposition",
    },
    {
        "id": "en:desert:dessert",
        "language": "en",
        "token": "desert",
        "intended": "dessert",
        "error_context": "We ordered chocolate desert after dinner.",
        "clean_context": "Few plants survive in the hot desert.",
        "edit": "deletion",
    },
    {
        "id": "en:quiet:quite",
        "language": "en",
        "token": "quiet",
        "intended": "quite",
        "error_context": "The lecture was quiet boring and I fell asleep.",
        "clean_context": "Please be quiet in the reading room.",
        "edit": "transposition",
    },
    {
        "id": "en:complement:compliment",
        "language": "en",
        "token": "complement",
        "intended": "compliment",
        "error_context": "He paid her a nice complement on her new dress.",
        "clean_context": "The wine is a perfect complement to the fish.",
        "edit": "substitution",
    },
    {
        "id": "en:stationary:stationery",
        "language": "en",
        "token": "stationary",
        "intended": "stationery",
        "error_context": "I bought pens and notebooks at the stationary shop.",
        "clean_context": "The exercise bike stays stationary in the corner.",
        "edit": "substitution",
    },
    {
        "id": "en:breathe:breath",
        "language": "en",
        "token": "breathe",
        "intended": "breath",
        "error_context": "Take a deep breathe before you start speaking.",
        "clean_context": "Breathe slowly through your nose.",
        "edit": "insertion",
    },
    {
        "id": "en:advise:advice",
        "language": "en",
        "token": "advise",
        "intended": "advice",
        "error_context": "She gave me useful advise about the new job.",
        "clean_context": "I advise you to read the contract carefully.",
        "edit": "substitution",
    },
    {
        "id": "en:coarse:course",
        "language": "en",
        "token": "coarse",
        "intended": "course",
        "error_context": "Of coarse you can borrow my umbrella.",
        "clean_context": "The beach is covered with coarse sand.",
        "edit": "substitution",
    },
    {
        "id": "en:hole:whole",
        "language": "en",
        "token": "hole",
        "intended": "whole",
        "error_context": "The hole family came to dinner on Sunday.",
        "clean_context": "He dug a deep hole in the garden.",
        "edit": "deletion",
    },
    {
        "id": "en:then:than",
        "language": "en",
        "token": "then",
        "intended": "than",
        "error_context": "My laptop is faster then yours.",
        "clean_context": "We ate dinner and then went for a walk.",
        "edit": "substitution",
    },
    {
        "id": "en:where:were",
        "language": "en",
        "token": "where",
        "intended": "were",
        "error_context": "We where late for the meeting yesterday.",
        "clean_context": "Do you know where the keys are?",
        "edit": "insertion",
    },
    {
        "id": "en:past:passed",
        "language": "en",
        "token": "past",
        "intended": "passed",
        "error_context": "The car past the red light without stopping.",
        "clean_context": "He walked past the bakery on his way home.",
        "edit": "deletion",
    },
    {
        "id": "en:manger:manager",
        "language": "en",
        "token": "manger",
        "intended": "manager",
        "error_context": "Please ask the manger to approve my vacation request.",
        "clean_context": "The cows ate hay from a wooden manger.",
        "edit": "deletion",
    },
    {
        "id": "en:except:accept",
        "language": "en",
        "token": "except",
        "intended": "accept",
        "error_context": "Please except my apology for the delay.",
        "clean_context": "Everyone came except Tom.",
        "edit": "substitution",
    },
    {
        "id": "en:loose:lose",
        "language": "en",
        "token": "loose",
        "intended": "lose",
        "error_context": "Do not loose your keys again.",
        "clean_context": "The screw is loose and needs tightening.",
        "edit": "insertion",
    },
]


def contextual_split(pair_id: str, seed: int) -> str:
    """Deterministic 70/15/15 split by pair family for the contextual slice."""
    h = stable_hash_hex(seed, "contextual-split", pair_id)
    bucket = int(h[:8], 16) / 0x100000000
    if bucket < 0.15:
        return "test"
    if bucket < 0.30:
        return "val"
    return "train"


def generate_contextual_records(seed: int = 1337) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    for idx, pair in enumerate(REAL_WORD_TYPO_PAIRS):
        split = contextual_split(pair["id"], seed)
        token = pair["token"]
        for is_error, context_key, sub in (
            (True, "error_context", "context_ambiguous_typo"),
            (False, "clean_context", "context_clean_valid_word"),
        ):
            context = pair[context_key]
            if token.casefold() not in context.casefold():
                raise ValueError(f"context for {pair['id']} must contain token {token!r}")
            rec = {
                "id": f"contextual-{idx:04d}-{1 if is_error else 0}",
                "split": split,
                "token": token,
                "context": context,
                "label": 1 if is_error else 0,
                "error_type": pair["edit"] if is_error else "clean",
                "category": "contextual_real_word",
                "language": pair["language"],
                "family": pair["id"],
                "subcategory": sub,
                "base": pair["intended"] if is_error else token,
                "intended": pair["intended"] if is_error else token,
                "context_requires_disambiguation": True,
            }
            records.append(rec)
    return records


def audit_contextual_records(records: list[dict[str, Any]]) -> dict[str, Any]:
    seen_context: dict[str, int] = {}
    conflicts = 0
    token_labels: dict[str, set[int]] = {}
    for r in records:
        if r["token"].casefold() not in r["context"].casefold():
            raise AssertionError("context must contain token")
        key = r["context"].casefold()
        if key in seen_context:
            raise AssertionError("duplicate context in contextual slice")
        seen_context[key] = 1
        token_labels.setdefault(r["token"].casefold(), set()).add(int(r["label"]))
    ambiguous_tokens = sorted(t for t, labels in token_labels.items() if len(labels) > 1)
    return {
        "records": len(records),
        "unique_contexts": len(seen_context),
        "ambiguous_tokens_by_design": len(ambiguous_tokens),
        "ambiguous_token_examples": ambiguous_tokens[:10],
        "conflicts_within_context": conflicts,
        "token_level_ambiguous_note": (
            "These records are intentionally not merged into token-only train/val/test: "
            "the same surface form has label 0 in one context and 1 in another."
        ),
        "split_counts": {
            s: sum(1 for r in records if r["split"] == s) for s in ("train", "val", "test")
        },
    }
