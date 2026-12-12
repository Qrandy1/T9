#!/usr/bin/env python3
"""
Оффлайн-генератор компактных int8-эмбеддингов (data/embeddings.bin.gz) для RU и EN.
Использует предобученные векторы Navec (RU, 300d) и FastText wiki-news-300d-1M (EN, 300d, фоллбэк GloVe 6B 300d),
пересекает с топ-словами словарей (data/ru_dict.txt.gz, data/en_dict.txt.gz, data/modern_dict.json),
выполняет раздельное PCA-сжатие до dim=32, L2-нормировку и квантование в int8.

Запуск:
  python scripts/build_embeddings.py [--keep-temp]
"""

import argparse
import gzip
import io
import json
import os
import re
import shutil
import struct
import subprocess
import time
import zipfile

import numpy as np
from navec import Navec

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMP_DIR = os.path.join(ROOT, 'temp')
DATA_DIR = os.path.join(ROOT, 'data')
OUT_PATH = os.path.join(DATA_DIR, 'embeddings.bin.gz')

MAGIC = b'T9EB'
VERSION = 1
TARGET_DIM = 32
TARGET_RU_MAX = 20000
TARGET_EN_MAX = 10000
MAX_GZ_BYTES = 700 * 1024
SAFE_GZ_BYTES = 695 * 1024
MAX_RAW_BYTES = int(1.5 * 1024 * 1024)

NAVEC_URL = 'https://storage.yandexcloud.net/natasha-navec/packs/navec_hudlit_v1_12B_500K_300d_100q.tar'
NAVEC_FILE = os.path.join(TEMP_DIR, 'navec_hudlit_v1_12B_500K_300d_100q.tar')
NAVEC_NEWS_URL = 'https://storage.yandexcloud.net/natasha-navec/packs/navec_news_v1_1B_250K_300d_100q.tar'
NAVEC_NEWS_FILE = os.path.join(TEMP_DIR, 'navec_news_v1_1B_250K_300d_100q.tar')

FASTTEXT_ZIP_URL = 'https://dl.fbaipublicfiles.com/fasttext/vectors-english/wiki-news-300d-1M.vec.zip'
FASTTEXT_ZIP_FILE = os.path.join(TEMP_DIR, 'wiki-news-300d-1M.vec.zip')
GLOVE_ZIP_URL = 'https://downloads.cs.stanford.edu/nlp/data/glove.6B.zip'
GLOVE_ZIP_FILE = os.path.join(TEMP_DIR, 'glove.6B.zip')

RU_WORD_RE = re.compile(r'^[а-яё]+(?:-[а-яё]+)*$')
EN_WORD_RE = re.compile(r'^[a-z]+(?:-[a-z]+)*$')
STRETCHED_CHAR_RE = re.compile(r'(.)\1{2,}')

DOMAIN_BOOST_WORDS = {
    'ru': {
        'батарея', 'батарейка', 'аккумулятор', 'зарядка', 'заряд', 'розетка', 'экран',
        'клавиатура', 'мышка', 'принтер', 'роутер', 'кабель', 'адаптер', 'наушники',
        'ноутбук', 'смартфон', 'телефон', 'компьютер', 'сервер', 'браузер', 'программа',
        'ошибка', 'база', 'тарелка', 'чашка', 'кастрюля', 'сковорода', 'завтрак', 'обед',
        'ужин', 'кофе', 'билет', 'билеты', 'аэропорт', 'чемодан', 'паспорт', 'отель', 'поезд',
        'самолет', 'маршрут', 'такси', 'метро', 'вокзал', 'хлеб', 'продукты', 'чай',
        'ресторан', 'фильм', 'сайт', 'проект', 'пароль', 'договор', 'отчет', 'встреча',
        'врач', 'лекарство', 'температура', 'машина', 'бензин', 'книга', 'экзамен', 'дождь',
        'гитара', 'рейс', 'встречу', 'картой', 'карта', 'кадр', 'качество',
    },
    'en': {
        'laptop', 'battery', 'charger', 'adapter', 'keyboard', 'mouse', 'screen',
        'monitor', 'printer', 'router', 'cable', 'headphones', 'server', 'deploy',
        'database', 'software', 'network', 'cloud', 'code', 'backup', 'browser',
        'coffee', 'breakfast', 'kitchen', 'recipe', 'dinner', 'plate', 'cup',
        'airport', 'flight', 'ticket', 'luggage', 'passport', 'hotel', 'train',
        'station', 'subway', 'bug', 'invoice', 'doctor', 'hospital', 'medicine',
        'engine', 'weather', 'meeting', 'report', 'contract', 'project', 'version',
        'feature', 'tea', 'bread', 'power', 'window', 'page', 'door', 'problem',
        'issue', 'email', 'bag', 'charge', 'charging', 'display', 'connection',
        'update', 'error', 'function', 'milk', 'toast', 'sugar', 'cooking', 'salad',
        'restaurant', 'vacation', 'office', 'team', 'calendar', 'manager', 'deadline',
        'client', 'company', 'agreement', 'bank', 'payment', 'account', 'fever',
        'nurse', 'emergency', 'ambulance', 'pharmacy', 'car', 'driving', 'road',
        'fuel', 'rain', 'forecast',
    },
}

RU_STOP_WORDS = {
    'а', 'без', 'более', 'больше', 'будем', 'будет', 'будете', 'будешь', 'будто', 'буду', 'будут',
    'бы', 'был', 'была', 'были', 'было', 'быть', 'в', 'вам', 'вами', 'вас', 'ваш', 'ваша', 'ваше',
    'ваши', 'вдоль', 'ведь', 'везде', 'весь', 'вместо', 'вне', 'вниз', 'внизу', 'во', 'вокруг',
    'вот', 'впрочем', 'все', 'всё', 'всегда', 'всего', 'всем', 'всеми', 'всех', 'всю', 'вся',
    'всякий', 'вы', 'где', 'да', 'давай', 'давайте', 'даже', 'для', 'до', 'другой', 'его', 'ее',
    'её', 'ей', 'ему', 'если', 'есть', 'еще', 'ещё', 'же', 'за', 'затем', 'зачем', 'здесь', 'и',
    'из', 'из-за', 'или', 'им', 'ими', 'имхо', 'иной', 'иногда', 'их', 'к', 'каждый', 'как',
    'какая', 'какие', 'какого', 'какой', 'каком', 'какую', 'кем', 'ко', 'когда', 'кого', 'ком',
    'кому', 'конечно', 'которая', 'которого', 'которое', 'которой', 'котором', 'которую', 'которые',
    'который', 'которым', 'которыми', 'которых', 'кроме', 'кто', 'куда', 'ли', 'либо', 'лишь',
    'любой', 'между', 'менее', 'меня', 'мне', 'мной', 'мною', 'мог', 'могла', 'могли', 'могло',
    'могут', 'мое', 'моё', 'моего', 'моей', 'моем', 'моём', 'моему', 'мои', 'моим', 'моих', 'мой',
    'мочь', 'мою', 'моя', 'мы', 'на', 'над', 'надо', 'наконец', 'нам', 'нами', 'нас', 'наш',
    'наша', 'наше', 'наши', 'не', 'него', 'нее', 'неё', 'ней', 'нельзя', 'нем', 'нём', 'нему',
    'нет', 'ни', 'нибудь', 'никогда', 'никто', 'ним', 'ними', 'них', 'ничего', 'но', 'ну', 'о',
    'об', 'обо', 'один', 'одна', 'одни', 'одно', 'одного', 'одной', 'одном', 'одному', 'около',
    'он', 'она', 'они', 'оно', 'от', 'очень', 'перед', 'по', 'под', 'пока', 'после', 'потому',
    'почти', 'поэтому', 'при', 'про', 'просто', 'против', 'раз', 'разве', 'сам', 'сама', 'сами',
    'само', 'самого', 'самой', 'самом', 'самому', 'саму', 'свое', 'своё', 'своего', 'своей',
    'своем', 'своём', 'своему', 'свои', 'своим', 'своими', 'своих', 'свой', 'свою', 'своя', 'себе',
    'себя', 'сейчас', 'сказал', 'сказала', 'сказать', 'со', 'собой', 'собою', 'совсем', 'так',
    'такая', 'такие', 'такого', 'такой', 'таком', 'такую', 'там', 'те', 'тебе', 'тебя', 'тем',
    'теми', 'теперь', 'тех', 'то', 'тобой', 'тобою', 'тогда', 'того', 'тоже', 'только', 'том',
    'тому', 'тот', 'ту', 'туда', 'тут', 'ты', 'у', 'уж', 'уже', 'хотя', 'чего', 'чем', 'чём',
    'чему', 'через', 'что', 'чтоб', 'чтобы', 'чуть', 'эта', 'эти', 'этим', 'этими', 'этих', 'это',
    'этого', 'этой', 'этом', 'этому', 'этот', 'эту', 'я',
    # Частые имена-паразиты корпуса Tatoeba
    'том', 'тома', 'тому', 'томом', 'томе', 'мэри', 'мария', 'марии', 'марию',
    'джон', 'джона', 'джону', 'джоном', 'сами', 'лейла', 'лейлу', 'лейлы',
    'татоэба', 'татоэбе', 'татоэбу',
}

EN_STOP_WORDS = {
    'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any', 'are',
    "aren't", 'as', 'at', 'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both',
    'but', 'by', 'can', "can't", 'cannot', 'could', "couldn't", 'did', "didn't", 'do', 'does',
    "doesn't", 'doing', 'don', "don't", 'down', 'during', 'each', 'few', 'for', 'from', 'further',
    'had', "hadn't", 'has', "hasn't", 'have', "haven't", 'having', 'he', "he'd", "he'll", "he's",
    'her', 'here', "here's", 'hers', 'herself', 'him', 'himself', 'his', 'how', "how's", 'i',
    "i'd", "i'll", "i'm", "i've", 'if', 'in', 'into', 'is', "isn't", 'it', "it's", 'its',
    'itself', 'just', "let's", 'll', 'me', 'more', 'most', "mustn't", 'my', 'myself', 'no', 'nor',
    'not', 'now', 'of', 'off', 'on', 'once', 'only', 'or', 'other', 'ought', 'our', 'ours',
    'ourselves', 'out', 'over', 'own', 're', 'same', "shan't", 'she', "she'd", "she'll", "she's",
    'should', "shouldn't", 'so', 'some', 'such', 'than', 'that', "that's", 'the', 'their',
    'theirs', 'them', 'themselves', 'then', 'there', "there's", 'these', 'they', "they'd",
    "they'll", "they're", "they've", 'this', 'those', 'through', 'to', 'too', 'under', 'until',
    'up', 've', 'very', 'was', "wasn't", 'we', "we'd", "we'll", "we're", "we've", 'were',
    "weren't", 'what', "what's", 'when', "when's", 'where', "where's", 'which', 'while', 'who',
    "who's", 'whom', 'why', "why's", 'will', 'with', "won't", 'would', "wouldn't", 'you', "you'd",
    "you'll", "you're", "you've", 'your', 'yours', 'yourself', 'yourselves',
    'tom', "tom's", 'mary', "mary's", 'sami', 'layla', 'tatoeba',
}


def download_file(url, dest, min_bytes=100_000):
    if os.path.exists(dest) and os.path.getsize(dest) >= min_bytes:
        print(f'  -> Using cached {os.path.basename(dest)} ({os.path.getsize(dest):,} bytes)')
        return True
    print(f'  -> Downloading {os.path.basename(dest)} from {url}...')
    tmp_dest = dest + '.part'
    if os.path.exists(tmp_dest):
        os.remove(tmp_dest)
    res = subprocess.run(
        ['curl.exe', '--noproxy', '*', '-sSL', '--fail', '--retry', '3', '--max-time', '600', '-o', tmp_dest, url],
        check=False,
    )
    if res.returncode != 0 or not os.path.exists(tmp_dest) or os.path.getsize(tmp_dest) < min_bytes:
        if os.path.exists(tmp_dest):
            os.remove(tmp_dest)
        res = subprocess.run(
            ['curl.exe', '-sSL', '--fail', '--retry', '2', '--max-time', '600', '-o', tmp_dest, url],
            check=False,
        )
    if res.returncode != 0 or not os.path.exists(tmp_dest) or os.path.getsize(tmp_dest) < min_bytes:
        if os.path.exists(tmp_dest):
            os.remove(tmp_dest)
        return False
    os.replace(tmp_dest, dest)
    print(f'  -> Downloaded {os.path.basename(dest)} ({os.path.getsize(dest):,} bytes)')
    return True


def open_en_vector_source():
    if download_file(FASTTEXT_ZIP_URL, FASTTEXT_ZIP_FILE, min_bytes=500_000_000):
        return 'FastText 300d', FASTTEXT_ZIP_FILE, 'wiki-news-300d-1M.vec', True
    print('  -> FastText 300d download failed, falling back to glove.6B.zip (300d)...')
    if not download_file(GLOVE_ZIP_URL, GLOVE_ZIP_FILE, min_bytes=700_000_000):
        raise RuntimeError('Failed to download EN 300d vectors from both FastText and GloVe 6B')
    return 'GloVe 6B 300d', GLOVE_ZIP_FILE, 'glove.6B.300d.txt', False


def load_ngram_priority_words(lang_id, ngrams_gz_path, bigrams_json_path):
    words = set()
    if os.path.exists(ngrams_gz_path):
        with gzip.open(ngrams_gz_path, 'rt', encoding='utf-8') as f:
            for line in f:
                parts = line.strip().split('\t')
                if len(parts) < 4 or parts[1] != lang_id:
                    continue
                words.add(parts[2].strip().lower())
                if parts[0] == 'T' and len(parts) >= 5:
                    words.add(parts[3].strip().lower())
                for item in parts[-1].split(','):
                    w = item.split(':', 1)[0].strip().lower()
                    if w:
                        words.add(w)
    if os.path.exists(bigrams_json_path):
        with open(bigrams_json_path, 'r', encoding='utf-8') as f:
            bi = json.load(f)
        if isinstance(bi, dict):
            for prev_w, next_list in bi.items():
                words.add(str(prev_w).strip().lower())
                if isinstance(next_list, list):
                    for nw in next_list:
                        words.add(str(nw).strip().lower())
    return words


def load_ranked_vocab(lang_id, dict_gz_path, modern_json_path, ngrams_gz_path, bigrams_json_path):
    word_re = RU_WORD_RE if lang_id == 'ru' else EN_WORD_RE
    stop_words = RU_STOP_WORDS if lang_id == 'ru' else EN_STOP_WORDS
    freq_map = {}

    def is_valid_token(w):
        return len(w) >= 3 and bool(word_re.match(w)) and not STRETCHED_CHAR_RE.search(w) and w not in stop_words

    with gzip.open(dict_gz_path, 'rt', encoding='utf-8') as f:
        for line in f:
            sp = line.rfind(' ')
            if sp <= 0:
                continue
            w = line[:sp].strip().lower()
            if not is_valid_token(w):
                continue
            try:
                freq = int(line[sp + 1:].strip())
            except ValueError:
                continue
            key = w.replace('ё', 'е') if lang_id == 'ru' else w
            if key in stop_words:
                continue
            if freq > freq_map.get(key, 0):
                freq_map[key] = freq

    if os.path.exists(modern_json_path):
        with open(modern_json_path, 'r', encoding='utf-8') as f:
            modern = json.load(f)
        overlay = modern.get(lang_id, {}) if isinstance(modern, dict) else {}
        if isinstance(overlay, dict):
            for raw_w, raw_f in overlay.items():
                w = str(raw_w).strip().lower()
                if not is_valid_token(w):
                    continue
                key = w.replace('ё', 'е') if lang_id == 'ru' else w
                if key in stop_words:
                    continue
                freq = int(raw_f)
                if freq > freq_map.get(key, 0):
                    freq_map[key] = freq

    ngram_words = load_ngram_priority_words(lang_id, ngrams_gz_path, bigrams_json_path)
    for raw_w in ngram_words:
        key = raw_w.replace('ё', 'е') if lang_id == 'ru' else raw_w
        if key in freq_map and freq_map[key] < 1500:
            freq_map[key] = 1500

    domain_floor = 7000 if lang_id == 'ru' else 25000
    for raw_w in DOMAIN_BOOST_WORDS.get(lang_id, ()):
        key = raw_w.replace('ё', 'е') if lang_id == 'ru' else raw_w
        if key in freq_map and freq_map[key] < domain_floor:
            freq_map[key] = domain_floor

    ranked = sorted(freq_map.items(), key=lambda kv: (-kv[1], kv[0]))
    return [w for w, _ in ranked]


def l2_normalize_rows(mat):
    norms = np.linalg.norm(mat, axis=1, keepdims=True)
    norms = np.where(norms > 1e-12, norms, 1.0)
    return mat / norms


def pca_quantize_int8(raw_mat, dim=TARGET_DIM):
    x = l2_normalize_rows(raw_mat.astype(np.float64, copy=False))
    mean = np.mean(x, axis=0, keepdims=True)
    xc = x - mean
    cov = (xc.T @ xc) / max(1, xc.shape[0])
    eigvals, eigvecs = np.linalg.eigh(cov)
    order = np.argsort(eigvals)[::-1][:dim]
    comps = eigvecs[:, order].copy()
    # Детерминированный знак каждой главной компоненты
    for j in range(comps.shape[1]):
        col = comps[:, j]
        max_idx = int(np.argmax(np.abs(col)))
        if col[max_idx] < 0:
            comps[:, j] = -col
    proj = xc @ comps
    proj_norm = l2_normalize_rows(proj)
    q = np.clip(np.rint(proj_norm * 127.0), -127, 127).astype(np.int8)
    return q


def build_ru_vectors(ranked_words, limit, ru_source='news'):
    navec_url = NAVEC_NEWS_URL if ru_source == 'news' else NAVEC_URL
    navec_file = NAVEC_NEWS_FILE if ru_source == 'news' else NAVEC_FILE
    src_label = 'Navec news' if ru_source == 'news' else 'Navec hudlit'
    if not download_file(navec_url, navec_file, min_bytes=20_000_000):
        if ru_source == 'news':
            print('  -> Navec news download failed, falling back to Navec hudlit...')
            navec_url = NAVEC_URL
            navec_file = NAVEC_FILE
            src_label = 'Navec hudlit'
            if not download_file(navec_url, navec_file, min_bytes=30_000_000):
                raise RuntimeError(f'Failed to download Navec pack from {navec_url}')
        else:
            raise RuntimeError(f'Failed to download Navec pack from {navec_url}')
    t0 = time.perf_counter()
    navec = Navec.load(navec_file)
    selected_words = []
    vecs = []
    for w in ranked_words:
        if w in navec:
            selected_words.append(w)
            vecs.append(navec[w])
            if len(selected_words) >= limit:
                break
    mat = np.vstack(vecs).astype(np.float32)
    print(f'[ru] Matched {len(selected_words):,} words in {src_label} ({mat.shape[1]}d) in {time.perf_counter() - t0:.1f}s')
    return selected_words, mat


def build_en_vectors(ranked_words, limit):
    src_name, zip_path, member_name, has_header = open_en_vector_source()
    t0 = time.perf_counter()
    needed = set(ranked_words[: max(limit * 2, 25000)])
    vec_map = {}
    with zipfile.ZipFile(zip_path, 'r') as zf:
        with zf.open(member_name, 'r') as raw_stream:
            text_stream = io.TextIOWrapper(raw_stream, encoding='utf-8', errors='ignore')
            if has_header:
                text_stream.readline()
            for line in text_stream:
                sp = line.find(' ')
                if sp <= 0:
                    continue
                w = line[:sp]
                if w in needed:
                    parts = line[sp + 1:].split()
                    if len(parts) == 300:
                        vec_map[w] = np.asarray(parts, dtype=np.float32)
                else:
                    w_low = w.lower()
                    if w_low in needed and w_low not in vec_map:
                        parts = line[sp + 1:].split()
                        if len(parts) == 300:
                            vec_map[w_low] = np.asarray(parts, dtype=np.float32)
    selected_words = []
    vecs = []
    for w in ranked_words:
        v = vec_map.get(w)
        if v is not None:
            selected_words.append(w)
            vecs.append(v)
            if len(selected_words) >= limit:
                break
    mat = np.vstack(vecs).astype(np.float32)
    print(f'[en] Matched {len(selected_words):,} words in {src_name} ({mat.shape[1]}d) in {time.perf_counter() - t0:.1f}s')
    return selected_words, mat


def pack_payload(ru_words, ru_raw, en_words, en_raw, ru_count, en_count):
    rw = ru_words[:ru_count]
    ew = en_words[:en_count]
    ru_q = pca_quantize_int8(ru_raw[:ru_count], TARGET_DIM)
    en_q = pca_quantize_int8(en_raw[:en_count], TARGET_DIM)

    words_bytes = '\n'.join(rw + ew).encode('utf-8')
    header = struct.pack('<4sHHiii', MAGIC, VERSION, TARGET_DIM, ru_count, en_count, len(words_bytes))
    vec_bytes = np.vstack([ru_q, en_q]).tobytes(order='C')
    payload = header + words_bytes + vec_bytes
    gz_bytes = gzip.compress(payload, compresslevel=9, mtime=0)
    return payload, gz_bytes


def parse_binary_payload(payload):
    magic, version, dim, ru_count, en_count, words_byte_len = struct.unpack_from('<4sHHiii', payload, 0)
    assert magic == MAGIC, f'Invalid magic: {magic!r}'
    assert version == VERSION, f'Invalid version: {version}'
    assert dim == TARGET_DIM, f'Invalid dim: {dim}'
    header_size = 20
    expected_len = header_size + words_byte_len + (ru_count + en_count) * dim
    assert len(payload) == expected_len, f'Length mismatch: {len(payload)} != {expected_len}'
    words_text = payload[header_size : header_size + words_byte_len].decode('utf-8')
    words = words_text.split('\n') if words_byte_len > 0 else []
    assert len(words) == ru_count + en_count, f'Word count mismatch: {len(words)} != {ru_count + en_count}'
    vecs = np.frombuffer(payload, dtype=np.int8, offset=header_size + words_byte_len).reshape((ru_count + en_count, dim))
    ru_map = {words[i]: i for i in range(ru_count)}
    en_map = {words[ru_count + i]: ru_count + i for i in range(en_count)}
    return ru_map, en_map, vecs


def cosine_sim_query(word_map, vecs, context_words, candidates):
    ctx = np.zeros(vecs.shape[1], dtype=np.float64)
    used = []
    for i, w in enumerate(context_words):
        key = w.lower().replace('ё', 'е')
        idx = word_map.get(key)
        if idx is None:
            idx = word_map.get(w.lower())
        if idx is not None:
            weight = 1.0 / (1.0 + i * 0.14)
            ctx += weight * vecs[idx].astype(np.float64)
            used.append(w)
    norm = np.linalg.norm(ctx)
    if norm <= 1e-12:
        return used, []
    ctx /= norm
    results = []
    for c in candidates:
        key = c.lower().replace('ё', 'е')
        idx = word_map.get(key)
        if idx is None:
            idx = word_map.get(c.lower())
        if idx is None:
            results.append((c, None))
        else:
            sim = float(np.dot(ctx, vecs[idx].astype(np.float64)) / 127.0)
            results.append((c, sim))
    return used, results


def run_sanity_checks(gz_path):
    with gzip.open(gz_path, 'rb') as f:
        payload = f.read()
    ru_map, en_map, vecs = parse_binary_payload(payload)
    gz_kb = os.path.getsize(gz_path) / 1024.0
    raw_kb = len(payload) / 1024.0
    print(f'\n[Sanity Check] {os.path.basename(gz_path)}: {gz_kb:.1f} KB gz, {raw_kb:.1f} KB RAM, RU={len(ru_map):,}, EN={len(en_map):,}, dim={vecs.shape[1]}')

    cases = [
        ('RU', ru_map, ['ноутбук', 'садится'], ['батарея', 'зарядка', 'аккумулятор', 'солнце', 'голос']),
        ('RU', ru_map, ['кофе', 'утром'], ['чашка', 'завтрак', 'молоко', 'самолёт', 'сервер']),
        ('RU', ru_map, ['сервер', 'код'], ['база', 'ошибка', 'программа', 'яблоко', 'диван']),
        ('EN', en_map, ['server', 'deploy'], ['docker', 'software', 'network', 'database', 'banana']),
        ('EN', en_map, ['laptop', 'battery'], ['power', 'screen', 'charger', 'banana', 'forest']),
        ('EN', en_map, ['coffee', 'morning'], ['breakfast', 'cup', 'tea', 'milk', 'server']),
    ]
    for lang, wmap, ctx_words, cands in cases:
        used, sims = cosine_sim_query(wmap, vecs, ctx_words, cands)
        formatted = ', '.join(f'{w}={s:.3f}' if s is not None else f'{w}=OOV' for w, s in sims)
        print(f'  [{lang}] {ctx_words} (used={used}) -> {formatted}')


def main():
    parser = argparse.ArgumentParser(description='Build compact int8 semantic embeddings for RU/EN T9.')
    parser.add_argument('--keep-temp', action='store_true', help='Keep downloaded raw vector files in temp/')
    parser.add_argument('--ru-source', choices=['news', 'hudlit'], default='hudlit', help='RU Navec pack source')
    args = parser.parse_args()

    os.makedirs(TEMP_DIR, exist_ok=True)
    os.makedirs(DATA_DIR, exist_ok=True)

    t_start = time.perf_counter()
    ru_ranked = load_ranked_vocab(
        'ru',
        os.path.join(DATA_DIR, 'ru_dict.txt.gz'),
        os.path.join(DATA_DIR, 'modern_dict.json'),
        os.path.join(DATA_DIR, 'ngrams.txt.gz'),
        os.path.join(DATA_DIR, 'bigrams.json'),
    )
    en_ranked = load_ranked_vocab(
        'en',
        os.path.join(DATA_DIR, 'en_dict.txt.gz'),
        os.path.join(DATA_DIR, 'modern_dict.json'),
        os.path.join(DATA_DIR, 'ngrams.txt.gz'),
        os.path.join(DATA_DIR, 'bigrams.json'),
    )
    print(f'Filtered vocabs -> RU: {len(ru_ranked):,}, EN: {len(en_ranked):,}')

    ru_words, ru_raw = build_ru_vectors(ru_ranked, TARGET_RU_MAX, args.ru_source)
    en_words, en_raw = build_en_vectors(en_ranked, TARGET_EN_MAX)

    ru_count = len(ru_words)
    en_count = len(en_words)
    payload, gz_bytes = pack_payload(ru_words, ru_raw, en_words, en_raw, ru_count, en_count)
    print(f'Initial pack ({ru_count:,} RU + {en_count:,} EN): raw={len(payload)/1024:.1f} KB, gz={len(gz_bytes)/1024:.1f} KB')

    # Автоподгонка под бюджет <= 700 KB на диске и <= 1.5 MB в RAM
    attempt = 0
    while (len(gz_bytes) > MAX_GZ_BYTES or len(payload) > MAX_RAW_BYTES) and attempt < 6:
        attempt += 1
        ratio_gz = SAFE_GZ_BYTES / max(1, len(gz_bytes))
        ratio_raw = (MAX_RAW_BYTES - 8192) / max(1, len(payload))
        scale = min(ratio_gz, ratio_raw, 0.96)
        next_ru = max(1000, int(ru_count * scale))
        next_en = max(500, int(en_count * scale))
        if next_ru == ru_count and next_en == en_count:
            next_ru = max(1000, ru_count - 500)
            next_en = max(500, en_count - 250)
        ru_count, en_count = next_ru, next_en
        payload, gz_bytes = pack_payload(ru_words, ru_raw, en_words, en_raw, ru_count, en_count)
        print(f'Budget fit #{attempt} ({ru_count:,} RU + {en_count:,} EN): raw={len(payload)/1024:.1f} KB, gz={len(gz_bytes)/1024:.1f} KB')

    if len(gz_bytes) > MAX_GZ_BYTES or len(payload) > MAX_RAW_BYTES:
        raise RuntimeError(f'Failed to fit budget: gz={len(gz_bytes)} bytes, raw={len(payload)} bytes')

    with open(OUT_PATH, 'wb') as out_f:
        out_f.write(gz_bytes)

    print(f'\n[build_embeddings] Saved {OUT_PATH} in {time.perf_counter() - t_start:.1f}s')
    run_sanity_checks(OUT_PATH)

    if not args.keep_temp:
        shutil.rmtree(TEMP_DIR, ignore_errors=True)
        print('[build_embeddings] Cleaned up temp/')


if __name__ == '__main__':
    main()
