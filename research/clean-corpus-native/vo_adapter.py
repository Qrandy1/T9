#!/usr/bin/env python3
"""Clean train-only Russian Verb -> Object POS adapter for T9NG v2.

Only verified G2 *train* rows are consumed.  The adapter uses the pinned
pymorphy3 parser (2.0.6, MIT code) with the pinned pymorphy3-dicts-ru
2.4.417150.4580142 OpenCorpora dictionary (data CC BY-SA 3.0).  It never reads
legacy binaries, weights, dictionaries, caches, corpora, validation rows or the
old builder module.  English Verb -> Object has no approved POS dependency and
stays explicitly empty.

Counts are kept as integer occurrences by distance and exact rational weight
units (1/420), so SQLite accumulation is deterministic and bounded in RAM.
The extraction/classification/scoring formulas mirror the existing T9NG v2
policy in scripts/build_ngrams.py (reference code only, never imported).
"""
from __future__ import annotations

import collections
import hashlib
import heapq
import importlib.metadata as importlib_metadata
import itertools
import math
from pathlib import Path
import re
import unicodedata

# Pinned toolchain / dictionary.  Version pins are checked before importing
# the analyzer; data files are additionally checked byte-for-byte.
PINNED_CODE_PACKAGE = "pymorphy3"
PINNED_CODE_VERSION = "2.0.6"
PINNED_CODE_LICENSE = "MIT"
PINNED_DATA_PACKAGE = "pymorphy3-dicts-ru"
PINNED_DATA_VERSION = "2.4.417150.4580142"
PINNED_DATA_LICENSE = "CC BY-SA 3.0"
PINNED_DATA_ATTRIBUTION = (
    "OpenCorpora Russian morphological dictionary, distributed by "
    "pymorphy3-dicts-ru; data licence CC BY-SA 3.0"
)

# Direct contents of pymorphy3-dicts-ru 2.4.417150.4580142's data directory.
# (name, bytes, sha256)
DATA_FILE_MANIFEST = (
    ("grammemes.json", 9911, "0c2dae69cf15c3cdd9b92c7bce2273b2f1ca0f806228a01de0fe3f24145337fb"),
    ("gramtab-opencorpora-ext.json", 313196, "07ba6280d93ade73563289edac1a8fff4ce2388a813d0f47d32431cfaae84d90"),
    ("gramtab-opencorpora-int.json", 222157, "1a72703ac84c16572deee6a92779a322b59763cbc336021433d52c33160fa05b"),
    ("meta.json", 1268, "0c16fa06946dbda7db6df209128004f5edb36f9d8bdf48e5efff6045ec21a2fd"),
    ("p_t_given_w.intdawg", 2886152, "000a4d34ff42c44c65aca33ebcae689c77455a9a244145881b28fd8b8b7ea21e"),
    ("paradigms.array", 856862, "dfc465558f1a2760bbde6fa89f0447a5c93896da429efe658fe2f0638954758b"),
    ("prediction-suffixes-0.dawg", 4002824, "85f38ab5a14566b7b22b8bfb5a63118992013f45757bf60ef1e5e937a92f1aae"),
    ("prediction-suffixes-1.dawg", 41480, "31ddaef03712c6168488241be17ce59afa0f4c465e1ba7bf3a5bf095f2053b5f"),
    ("prediction-suffixes-2.dawg", 1544, "4e6d6e687031b89e5e7035647570f69d28528e7df123210cc994b8aea36c85fd"),
    ("suffixes.json", 322769, "c827ccc32b85e42c3edab8ac235bf91fdbc392e94455ad139da06fb1babcdb74"),
    ("words.dawg", 7360520, "ae4381a9d6e4e636309ac1a242e480a9470a05723f6673d5fcc3fcf293aa8a9e"),
)
EXPECTED_DICTIONARY_META = {
    "language_code": "ru",
    "format_version": "2.4",
    "source": "opencorpora.org",
    "source_version": "0.92",
    "source_revision": "417150",
    "corpus_revision": "4580142",
}

# RU policy lists copied from the existing T9NG v2 formula
# (scripts/build_ngrams.py).  These are policy constants, not corpus data.
RU_VO_STOP_VERBS = frozenset((
    "быть", "есть", "нет", "был", "была", "было", "были", "будет", "будут",
    "буду", "будем", "будешь", "стать", "стал", "стала", "стало", "стали",
    "станет", "станут", "мочь", "могу", "может", "можем", "можете", "могут",
    "мог", "могла", "могли", "хотеть", "хочу", "хочет", "хотим", "хотите",
    "хотят", "хотел", "хотела", "хотели", "являться", "является", "являются",
    "являлся", "являлась", "иметься", "имеется", "имеются", "оказаться",
    "оказался", "оказалась", "оказалось", "казаться", "кажется", "казалось",
    "надо", "нужно", "можно", "нельзя", "стоит", "следует", "сказал",
    "сказала", "сказали", "говорит", "говорят", "говорил", "говорила",
    "думаю", "думает", "знаю", "знает",
))
RU_VO_STOP_OBJS = frozenset((
    "раз", "раза", "день", "дня", "дней", "год", "года", "лет", "время",
    "времени", "дело", "дела", "человек", "человека", "людей", "люди", "место",
    "места", "случай", "случае", "вид", "виде", "часть", "части", "сторона",
    "стороны", "момент", "поводу", "счёт", "счет", "образ", "образом", "конец",
    "конца", "начало", "начала", "число", "числе", "слово", "слова", "слов",
    "вопрос", "ответ", "жизнь", "жизни", "вещь", "вещи", "пример", "примеру",
    "результат", "результате", "очередь", "течение", "течении", "рамках",
    "основе", "уровне", "силу", "целом", "итоге", "ходе",
))
BANNED_RU_PREV = frozenset((
    "том", "тома", "тому", "томом", "томе", "мэри", "сами", "лейла", "лейлу",
    "джон", "татоэба",
))
BANNED_RU_NEXT = frozenset((
    "том", "тома", "тому", "томом", "томе", "мэри", "мария", "марии", "марию",
    "джон", "джона", "джону", "джоном", "сами", "лейла", "лейлу", "лейлы",
    "боб", "боба", "бобу", "алиса", "алису", "алисы", "джейн", "джек", "джека",
    "питер", "питера", "пол", "пола", "кевин", "кевина", "майк", "майка",
    "татоэба", "татоэбе", "бостон", "бостоне", "бостона", "закладку",
    "закладки", "закладкой", "закладок", "казино", "порно", "виагра", "виагру",
    "микрозайм", "микрозаймы", "букмекер", "букмекера", "букмекерской",
))

# Exact distance weights from the formula:
#   dist 0 -> 0.45 = 189/420
#   dist 1 -> 1/1.25 = 336/420
#   dist 2 -> 1/1.5 = 280/420
#   dist 3 -> 1/1.75 = 240/420
VO_WEIGHT_DENOMINATOR = 420
VO_DISTANCE_UNITS = (189, 336, 280, 240)
VO_PMI_MIN = 1.35
VO_STRENGTH_POWER = 0.55

_RU_WORD_RE = re.compile(r"[а-яё]+(?:-[а-яё]+)*")
_EN_WORD_RE = re.compile(r"[a-z]+(?:[-'][a-z]+)*")

class AdapterError(ValueError):
    """Fail-closed admission or dependency integrity error."""


def require(condition, detail):
    if not condition:
        raise AdapterError(detail)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def _data_manifest_digest(manifest):
    payload = "".join(
        f"{name}\t{size}\t{digest}\n" for name, size, digest in manifest
    ).encode("ascii")
    return sha256(payload)


def _verify_data_dir(root, manifest):
    root = Path(root)
    require(root.is_dir() and not root.is_symlink(), "pymorphy3 dictionary data directory missing/unsafe")
    expected = {name: (size, digest) for name, size, digest in manifest}
    actual = sorted(entry.name for entry in root.iterdir())
    require(actual == sorted(expected), "pymorphy3 dictionary data file inventory mismatch")
    for name, (size, digest) in expected.items():
        entry = root / name
        require(entry.is_file() and not entry.is_symlink(), "pymorphy3 dictionary data member unsafe")
        require(entry.stat().st_size == size, "pymorphy3 dictionary data size mismatch: " + name)
        file_hash = hashlib.sha256()
        with entry.open("rb") as handle:
            for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                file_hash.update(chunk)
        require(file_hash.hexdigest() == digest, "pymorphy3 dictionary data digest mismatch: " + name)


def verify_dependency():
    """Verify exact pinned package versions and dictionary data bytes."""
    versions = {}
    for package, expected in ((PINNED_CODE_PACKAGE, PINNED_CODE_VERSION),
                              (PINNED_DATA_PACKAGE, PINNED_DATA_VERSION)):
        try:
            found = importlib_metadata.version(package)
        except importlib_metadata.PackageNotFoundError as exc:
            raise AdapterError("required pinned package is not installed: " + package) from exc
        require(found == expected,
                f"pinned dependency mismatch for {package}: expected {expected}, found {found}")
        versions[package] = found

    try:
        import pymorphy3_dicts_ru
    except ImportError as exc:
        raise AdapterError("pymorphy3_dicts_ru cannot be imported") from exc
    module_version = getattr(pymorphy3_dicts_ru, "__version__", None)
    require(module_version == PINNED_DATA_VERSION,
            "pymorphy3_dicts_ru module version mismatch")
    data_root = Path(pymorphy3_dicts_ru.get_path())
    _verify_data_dir(data_root, DATA_FILE_MANIFEST)
    return {
        "id": "pinned-opencorpora-ru-pos-v1",
        "package": PINNED_DATA_PACKAGE,
        "version": PINNED_DATA_VERSION,
        "data_license": PINNED_DATA_LICENSE,
        "attribution": PINNED_DATA_ATTRIBUTION,
        "code_package": PINNED_CODE_PACKAGE,
        "code_version": PINNED_CODE_VERSION,
        "code_license": PINNED_CODE_LICENSE,
        "data_manifest": [
            {"name": name, "bytes": size, "sha256": digest}
            for name, size, digest in DATA_FILE_MANIFEST
        ],
        "data_manifest_sha256": _data_manifest_digest(DATA_FILE_MANIFEST),
        "scope": {
            "language": "ru",
            "direction": "Verb->Object",
            "train_only": True,
            "synthetic_only": True,
            "validation_parsed": False,
            "legacy_assets_used": False,
            "english_vo": "blocked_no_approved_en_pos_dependency",
        },
    }


def token_language(word):
    require(isinstance(word, str) and 1 <= len(word) <= 28 and
            unicodedata.normalize("NFC", word) == word,
            "invalid lexical token shape")
    if _RU_WORD_RE.fullmatch(word):
        return "ru"
    if _EN_WORD_RE.fullmatch(word):
        return "en"
    raise AdapterError("invalid lexical token script")


class RuPosClassifier:
    """Exact RU POS policy of scripts/build_ngrams.py::RuPosCache."""

    # code: 0 = other, 1 = action verb, 2 = object noun, 3 = skip modifier
    def __init__(self, morph):
        self.morph = morph
        self.cache = {}

    def classify(self, word):
        code = self.cache.get(word)
        if code is not None:
            return code
        if len(word) < 2:
            code = 3 if word in ("в", "к", "с", "у", "о") else 0
            self.cache[word] = code
            return code
        parses = self.morph.parse(word)
        if not parses:
            self.cache[word] = 0
            return 0
        top = parses[0]
        pos = top.tag.POS
        if pos in ("VERB", "INFN"):
            if word in RU_VO_STOP_VERBS or len(word) < 4:
                code = 0
            else:
                code = 1
        elif pos in ("ADJF", "ADJS", "PRTF", "PREP", "ADVB", "NPRO", "NUMR", "PRCL"):
            code = 3
        elif pos == "NOUN":
            if (
                len(word) < 3
                or word in RU_VO_STOP_OBJS
                or word in BANNED_RU_NEXT
                or "Name" in top.tag
                or "Surn" in top.tag
                or "Patr" in top.tag
                or "Geox" in top.tag
            ):
                code = 0
            else:
                code = 2
        else:
            code = 0
        self.cache[word] = code
        return code


class PinnedRuVoAdapter:
    """Pinned train-only RU Verb -> Object extractor and selector."""

    def __init__(self, dependency=None):
        self.dependency = verify_dependency() if dependency is None else dependency
        try:
            import pymorphy3
            import pymorphy3_dicts_ru
        except ImportError as exc:
            raise AdapterError("pinned pymorphy3 runtime unavailable") from exc
        self._morph = pymorphy3.MorphAnalyzer()
        dictionary_path = Path(getattr(self._morph.dictionary, "path", ""))
        expected_path = Path(pymorphy3_dicts_ru.get_path())
        try:
            same_dictionary = dictionary_path.resolve() == expected_path.resolve()
        except OSError:
            same_dictionary = False
        require(same_dictionary, "MorphAnalyzer did not load the verified pinned dictionary")
        meta = dict(self._morph.dictionary.meta)
        for key, expected in EXPECTED_DICTIONARY_META.items():
            require(str(meta.get(key)) == expected,
                    "pinned dictionary metadata mismatch: " + key)
        self.dictionary_meta = {key: meta.get(key) for key in sorted(EXPECTED_DICTIONARY_META)}
        self.classifier = RuPosClassifier(self._morph)

    def iter_pair_observations(self, words, ru_vocab):
        """Yield (verb, object, distance) within one contiguous RU script run."""
        n = len(words)
        for i in range(n - 1):
            verb = words[i]
            if verb not in ru_vocab:
                continue
            if verb in BANNED_RU_PREV:
                continue
            if self.classifier.classify(verb) != 1:
                continue
            max_j = min(n, i + 5)
            for j in range(i + 1, max_j):
                candidate = words[j]
                if candidate not in ru_vocab:
                    break
                code = self.classifier.classify(candidate)
                if code == 2:
                    if candidate != verb:
                        yield verb, candidate, j - i - 1
                    break
                if code == 3:
                    continue
                break

    @staticmethod
    def _create_tables(con):
        for table in ("vo_dist", "vo", "vo_verb_tot", "vo_obj_tot", "vo_summary"):
            con.execute(f"DROP TABLE IF EXISTS {table}")
        con.execute(
            "CREATE TABLE vo_dist(lang TEXT NOT NULL, verb TEXT NOT NULL, obj TEXT NOT NULL, "
            "dist INTEGER NOT NULL CHECK(dist BETWEEN 0 AND 3), n INTEGER NOT NULL CHECK(n>0), "
            "PRIMARY KEY(lang, verb, obj, dist)) WITHOUT ROWID")
        con.execute(
            "CREATE TABLE vo(lang TEXT NOT NULL, verb TEXT NOT NULL, obj TEXT NOT NULL, "
            "units INTEGER NOT NULL CHECK(units>0), PRIMARY KEY(lang, verb, obj)) WITHOUT ROWID")
        con.execute(
            "CREATE TABLE vo_verb_tot(lang TEXT NOT NULL, verb TEXT NOT NULL, units INTEGER NOT NULL, "
            "PRIMARY KEY(lang, verb)) WITHOUT ROWID")
        con.execute(
            "CREATE TABLE vo_obj_tot(lang TEXT NOT NULL, obj TEXT NOT NULL, units INTEGER NOT NULL, "
            "PRIMARY KEY(lang, obj)) WITHOUT ROWID")
        con.execute(
            "CREATE TABLE vo_summary(lang TEXT PRIMARY KEY, pair_types INTEGER NOT NULL, "
            "observations INTEGER NOT NULL, units INTEGER NOT NULL) WITHOUT ROWID")

    def collect_compatible(self, con, rows, ru_vocab):
        """Stream validated G2 train rows into bounded SQLite VO tables."""
        self._create_tables(con)
        pending = collections.Counter()
        observations = 0
        row_count = 0

        def flush():
            if pending:
                con.executemany(
                    "INSERT INTO vo_dist(lang, verb, obj, dist, n) VALUES(?,?,?,?,?) "
                    "ON CONFLICT(lang, verb, obj, dist) DO UPDATE SET n=n+excluded.n",
                    (("ru", verb, obj, dist, count)
                     for (verb, obj, dist), count in pending.items()))
                pending.clear()

        for doc in rows:
            row_count += 1
            runs = doc.get("token_runs")
            require(type(runs) is list and bool(runs), "missing train token_runs")
            for run in runs:
                require(type(run) is list and bool(run), "invalid train token run")
                tagged = [(token_language(token), token) for token in run]
                for script, group in itertools.groupby(tagged, key=lambda item: item[0]):
                    if script != "ru":
                        continue
                    words = [word for _, word in group]
                    for verb, obj, dist in self.iter_pair_observations(words, ru_vocab):
                        pending[(verb, obj, dist)] += 1
                        observations += 1
                        if len(pending) >= 4096:
                            flush()
            if row_count % 128 == 0:
                flush()
                con.commit()
        flush()
        con.commit()

        # Deterministic exact weighted counts: integer units / 420.
        insert_vo = con.cursor()
        select_dist = con.execute(
            "SELECT verb, obj, dist, n FROM vo_dist WHERE lang='ru' "
            "ORDER BY verb, obj, dist")
        current = None
        units = 0
        batch = []

        def emit(key, value):
            if key is not None:
                batch.append(("ru", key[0], key[1], value))
                if len(batch) >= 4096:
                    insert_vo.executemany("INSERT INTO vo VALUES(?,?,?,?)", batch)
                    batch.clear()

        for verb, obj, dist, count in select_dist:
            key = (verb, obj)
            if key != current:
                if current is not None:
                    emit(current, units)
                current = key
                units = 0
            units += count * VO_DISTANCE_UNITS[dist]
        emit(current, units)
        if batch:
            insert_vo.executemany("INSERT INTO vo VALUES(?,?,?,?)", batch)
        insert_vo.close()
        select_dist.close()

        con.execute(
            "INSERT INTO vo_verb_tot SELECT lang, verb, SUM(units) FROM vo GROUP BY lang, verb")
        con.execute(
            "INSERT INTO vo_obj_tot SELECT lang, obj, SUM(units) FROM vo GROUP BY lang, obj")
        con.executemany(
            "INSERT INTO vo_summary VALUES(?,?,?,?)",
            (
                (lang, pair_types, obs, unit_total)
                for lang, pair_types, obs, unit_total in (
                    ("ru",
                     con.execute("SELECT COUNT(*) FROM vo WHERE lang='ru'").fetchone()[0],
                     con.execute("SELECT COALESCE(SUM(n),0) FROM vo_dist WHERE lang='ru'").fetchone()[0],
                     con.execute("SELECT COALESCE(SUM(units),0) FROM vo WHERE lang='ru'").fetchone()[0]),
                    ("en", 0, 0, 0),
                )
            ))
        con.commit()

        rows_seen = row_count
        ru = con.execute(
            "SELECT pair_types, observations, units FROM vo_summary WHERE lang='ru'").fetchone()
        return {
            "rows_seen": rows_seen,
            "ru": {
                "status": "enabled_pinned_opencorpora_train_only",
                "pair_types": ru[0],
                "observations": ru[1],
                "weighted_units": ru[2],
                "weighted_count": ru[2] / VO_WEIGHT_DENOMINATOR,
                "weight_denominator": VO_WEIGHT_DENOMINATOR,
                "selected_keys": 0,
                "selected_entries": 0,
            },
            "en": {
                "status": "blocked_no_approved_en_pos_dependency",
                "pair_types": 0,
                "observations": 0,
                "weighted_units": 0,
                "weighted_count": 0.0,
                "weight_denominator": VO_WEIGHT_DENOMINATOR,
                "selected_keys": 0,
                "selected_entries": 0,
            },
        }

    def select(self, con, lang, limits):
        return select_vo(con, lang, limits)


def _table_exists(con, name):
    return con.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)
    ).fetchone() is not None


def select_vo(con, lang, limits):
    """Production T9NG v2 VO formula with deterministic lexical tie-breaks."""
    if not _table_exists(con, "vo"):
        return []
    if lang != "ru":
        return []
    total_units = con.execute(
        "SELECT COALESCE(SUM(units),0) FROM vo WHERE lang=?", (lang,)).fetchone()[0]
    if not total_units:
        return []
    vo_total = max(1.0, total_units / VO_WEIGHT_DENOMINATOR)
    min_vo = float(limits["min_vo"])
    max_next = int(limits["max_vo_next"])
    max_keys = int(limits["max_vo_keys"])
    cursor = con.execute(
        "SELECT v.verb, v.obj, v.units, o.units, t.units "
        "FROM vo v "
        "JOIN vo_verb_tot t ON t.lang=v.lang AND t.verb=v.verb "
        "JOIN vo_obj_tot o ON o.lang=v.lang AND o.obj=v.obj "
        "WHERE v.lang=? ORDER BY v.verb, v.obj", (lang,))

    def verb_rows():
        for verb, group in itertools.groupby(cursor, key=lambda row: row[0]):
            first = next(group)
            v_units = first[4]
            v_tot = v_units / VO_WEIGHT_DENOMINATOR
            if v_tot < min_vo * 2:
                continue

            def candidates(group=itertools.chain((first,), group), v_tot=v_tot):
                for _, obj, units, obj_units, _ in group:
                    count = units / VO_WEIGHT_DENOMINATOR
                    if count < min_vo:
                        continue
                    obj_total = obj_units / VO_WEIGHT_DENOMINATOR
                    pmi = math.log2((count * vo_total) / (v_tot * obj_total))
                    if pmi < VO_PMI_MIN:
                        continue
                    strength = (count ** VO_STRENGTH_POWER) * max(0.5, pmi - 0.8)
                    yield strength, obj

            best = heapq.nsmallest(max_next, candidates(), key=lambda item: (-item[0], item[1]))
            if not best:
                continue
            yield v_tot, verb, [(obj, strength) for strength, obj in best]

    ranked = heapq.nsmallest(max_keys, verb_rows(), key=lambda row: (-row[0], row[1]))
    cursor.close()
    return [(verb, items) for _, verb, items in ranked]


def open_adapter(dependency=None):
    """Construct the verified adapter; raises AdapterError on any pin mismatch."""
    return PinnedRuVoAdapter(dependency=dependency)
