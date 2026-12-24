#!/usr/bin/env python3
"""
Обучение и экспорт локального нейронного реранкера RU/EN T9 (data/neural_lm.bin.gz, формат T9NL v1).

Архитектура (Neural v2 по умолчанию, 100% совместима с T9NL v1):
  - 4-layer Causal Self-Attention Micro-Transformer с RoPE (base=1000.0), RMSNorm, SiLU FFN
  - Dim = 128, Heads = 4 (head_dim = 32), FFN = 512, Topic bottleneck = 128
  - Словарь ~60 000 слов (~38k RU + ~22k EN) + 5 спецтокенов (<pad>, <unk>, <bos>, <comma>, <num>)
  - Раздельные входная (W_in) и выходная (W_out) проекции + ветка тематического контекста документа с вентилем (gate)
  - Скрипто-ориентированная RU+EN токенизация (code-switching без затирания второго языка в <unk>)
  - Обучение на расширенном многодоменном открытом корпусе RU + EN (~115–135M токенов при scale=1.0)
  - Двойная функция потерь:
      1) Unbiased Log-Q Sampled Softmax по всему словарю (k_global=2048 по умолчанию)
      2) Hard Prefix + Morph Negative Cross-Entropy (32 конкурента из p1/p2/p3/p4-p5)
  - Симметричная пер-строчная int8-квантизация + QAT (STE на эмбеддингах и всех nn.Linear) + EMA + сжатие gzip -> data/neural_lm.bin.gz

Запуск:
  python scripts/train_neural_lm.py [--epochs 4] [--batch-size 256] [--k-global 2048] [--resume]
  python scripts/train_neural_lm.py --prepare-only [--cache-dir ...]
  python scripts/train_neural_lm.py --resume --export-only [--ckpt-dir ...] [--out ...]
"""

import argparse
import collections
import gzip
import hashlib
import json
import math
import os
import queue
import random
import re
import shutil
import struct
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

import numpy as np
try:
    import pyarrow.parquet as pq
except ImportError:
    pq = None

try:
    import torch
    import torch.nn as nn
    import torch.nn.functional as F
    from torch.utils.data import DataLoader, Dataset
    HAS_TORCH = True
except ImportError:
    HAS_TORCH = False

    class _DummyTorch:
        @staticmethod
        def no_grad():
            return lambda fn: fn

    class _DummyNN:
        Module = object
        Linear = object

    torch = _DummyTorch()
    nn = _DummyNN()
    F = None
    DataLoader = None
    Dataset = object

PROTOCOL_VERSION = 2
NORMALIZATION_VERSION = 'fold_ru_v1_token_scan_v2'

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, 'data')
TEMP_DIR = os.path.join(ROOT, 'temp')
CORPUS_DIR = os.path.join(TEMP_DIR, 'neural_corpora')
CACHE_DIR = os.path.join(TEMP_DIR, 'neural_cache')
OUT_PATH = os.path.join(DATA_DIR, 'neural_lm.bin.gz')

MAGIC = b'T9NL'
VERSION = 1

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
SPECIAL_TOKENS = ['<pad>', '<unk>', '<bos>', '<comma>', '<num>']
SPECIAL_COUNT = len(SPECIAL_TOKENS)

TARGET_RU_VOCAB = 38000
TARGET_EN_VOCAB = 21995
TOTAL_VOCAB = SPECIAL_COUNT + TARGET_RU_VOCAB + TARGET_EN_VOCAB  # 60000

RU_WORD_RE = re.compile(r'^[а-яё]+(?:-[а-яё]+)*$')
EN_WORD_RE = re.compile(r"^[a-z]+(?:[-'][a-z]+)*$")
TOKEN_SCAN_RE = re.compile(
    r"[а-яА-ЯёЁ]+(?:-[а-яА-ЯёЁ]+)*|[a-zA-Z]+(?:[-'][a-zA-Z]+)*|\d+(?:[.,:/-]\d+)*|[,]|[.;:!?\n\r]+"
)
PERSON_TAG_RE = re.compile(r'#Person\d+#:\s*', re.IGNORECASE)
URL_RE = re.compile(r'https?://\S+|www\.\S+', re.IGNORECASE)

# Стоп-слова для фильтрации тематического мешка документа (совпадают с 04c_neural_reranker.js)
TOPIC_STOPWORDS = {
    'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а', 'то', 'все', 'всё',
    'она', 'так', 'его', 'но', 'да', 'ты', 'к', 'ко', 'у', 'же', 'вы', 'за', 'бы', 'по',
    'только', 'ее', 'её', 'мне', 'было', 'вот', 'от', 'меня', 'еще', 'ещё', 'нет', 'о', 'об',
    'из', 'ему', 'теперь', 'когда', 'даже', 'ну', 'вдруг', 'ли', 'если', 'уже', 'или', 'ни',
    'быть', 'был', 'него', 'до', 'вас', 'нибудь', 'опять', 'уж', 'вам', 'ведь', 'там', 'потом',
    'себя', 'ничего', 'ей', 'может', 'они', 'тут', 'где', 'есть', 'надо', 'ней', 'для', 'мы',
    'тебя', 'их', 'чем', 'была', 'сам', 'чтоб', 'без', 'будто', 'чего', 'раз', 'тоже', 'себе',
    'под', 'будет', 'ж', 'тогда', 'кто', 'этот', 'того', 'потому', 'этого', 'какой', 'совсем',
    'ним', 'здесь', 'этом', 'один', 'почти', 'мой', 'тем', 'чтобы', 'нее', 'неё', 'сейчас',
    'были', 'куда', 'зачем', 'всех', 'никогда', 'можно', 'при', 'наконец', 'два', 'другой',
    'хоть', 'после', 'над', 'больше', 'тот', 'через', 'эти', 'нас', 'про', 'всего', 'них',
    'какая', 'много', 'разве', 'три', 'эту', 'моя', 'впрочем', 'хорошо', 'свою', 'этой',
    'перед', 'иногда', 'лучше', 'чуть', 'том', 'нельзя', 'такой', 'им', 'более', 'всегда',
    'конечно', 'всю', 'между', 'это', 'очень', 'просто', 'нужно', 'буду', 'будем', 'будешь',
    'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for', 'not', 'on',
    'with', 'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we',
    'say', 'her', 'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their',
    'what', 'so', 'up', 'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when',
    'make', 'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take', 'into', 'your',
    'good', 'some', 'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look', 'only',
    'come', 'its', 'over', 'think', 'also', 'back', 'after', 'use', 'two', 'how', 'our',
    'well', 'way', 'even', 'new', 'want', 'because', 'any', 'these', 'give', 'most', 'us',
    'is', 'are', 'was', 'were', 'been', 'being', 'has', 'had', 'did', 'does', 'very', 'really',
    'much', 'more', 'too', 'here', 'should', 'may', 'might', 'must', 'am', 'still', 'such',
}

# Расширенные многодоменные открытые источники (Parquet на HuggingFace, без авторизации)
# ~115–135M токенов при corpus_scale=1.0 (~55% RU / 45% EN)
CORPUS_SOURCES = [
    # --- RUSSIAN ---
    {
        'name': 'ru_dialogues_0',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/Den4ikAI/russian_dialogues/parquet/default/train/0.parquet',
        'file': 'ru_dialogues_0.parquet',
        'kind': 'ru_dialogues',
        'token_budget': 10_000_000,
    },
    {
        'name': 'ru_dialogues_1',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/Den4ikAI/russian_dialogues/parquet/default/train/1.parquet',
        'file': 'ru_dialogues_1.parquet',
        'kind': 'ru_dialogues',
        'token_budget': 6_000_000,
        'optional': True,
    },
    {
        'name': 'ru_grandmaster_0',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/Vikhrmodels/GrandMaster-PRO-MAX/parquet/default/train/0.parquet',
        'file': 'ru_grandmaster_0.parquet',
        'kind': 'grandmaster',
        'token_budget': 12_000_000,
    },
    {
        'name': 'ru_grandmaster_1',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/Vikhrmodels/GrandMaster-PRO-MAX/parquet/default/train/1.parquet',
        'file': 'ru_grandmaster_1.parquet',
        'kind': 'grandmaster',
        'token_budget': 8_000_000,
        'optional': True,
    },
    {
        'name': 'ru_gazeta_0',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/IlyaGusev/gazeta/parquet/default/train/0.parquet',
        'file': 'ru_gazeta_0.parquet',
        'kind': 'gazeta',
        'token_budget': 10_000_000,
    },
    {
        'name': 'ru_c4_0',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/allenai/c4/parquet/ru/train/0.parquet',
        'file': 'ru_c4_0.parquet',
        'kind': 'c4',
        'token_budget': 10_000_000,
    },
    {
        'name': 'ru_c4_1',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/allenai/c4/parquet/ru/train/1.parquet',
        'file': 'ru_c4_1.parquet',
        'kind': 'c4',
        'token_budget': 10_000_000,
        'optional': True,
    },
    {
        'name': 'ru_samsum',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/d0rj/samsum-ru/parquet/default/train/0.parquet',
        'file': 'ru_samsum_0.parquet',
        'kind': 'samsum_ru',
        'token_budget': 2_500_000,
        'repeat': 2,
        'optional': True,
    },
    {
        'name': 'ru_dialogsum',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/d0rj/dialogsum-ru/parquet/default/train/0.parquet',
        'file': 'ru_dialogsum_0.parquet',
        'kind': 'dialogsum',
        'token_budget': 2_500_000,
        'repeat': 2,
        'optional': True,
    },
    # --- MULTILINGUAL RU + EN ---
    {
        'name': 'oasst2_0',
        'lang': 'both',
        'url': 'https://huggingface.co/api/datasets/OpenAssistant/oasst2/parquet/default/train/0.parquet',
        'file': 'oasst2_0.parquet',
        'kind': 'oasst2',
        'token_budget': 7_000_000,
    },
    # --- ENGLISH ---
    {
        'name': 'en_dialogsum_0',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/knkarthick/dialogsum/parquet/default/train/0.parquet',
        'file': 'en_dialogsum_0.parquet',
        'kind': 'dialogsum',
        'token_budget': 3_000_000,
        'repeat': 2,
    },
    {
        'name': 'en_samsum_0',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/knkarthick/samsum/parquet/default/train/0.parquet',
        'file': 'en_samsum_0.parquet',
        'kind': 'samsum_en',
        'token_budget': 3_000_000,
        'repeat': 2,
        'optional': True,
    },
    {
        'name': 'en_ultrachat_0',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/HuggingFaceH4/ultrachat_200k/parquet/default/train_sft/0.parquet',
        'file': 'en_ultrachat_0.parquet',
        'kind': 'ultrachat',
        'token_budget': 10_000_000,
    },
    {
        'name': 'en_ultrachat_1',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/HuggingFaceH4/ultrachat_200k/parquet/default/train_sft/1.parquet',
        'file': 'en_ultrachat_1.parquet',
        'kind': 'ultrachat',
        'token_budget': 10_000_000,
        'optional': True,
    },
    {
        'name': 'en_c4_0',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/allenai/c4/parquet/en/train/0.parquet',
        'file': 'en_c4_0.parquet',
        'kind': 'c4',
        'token_budget': 10_000_000,
    },
    {
        'name': 'en_c4_1',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/allenai/c4/parquet/en/train/1.parquet',
        'file': 'en_c4_1.parquet',
        'kind': 'c4',
        'token_budget': 10_000_000,
        'optional': True,
    },
    {
        'name': 'en_openwebtext_0',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/Skylion007/openwebtext/parquet/plain_text/train/0.parquet',
        'file': 'en_openwebtext_0.parquet',
        'kind': 'openwebtext',
        'token_budget': 10_000_000,
    },
    {
        'name': 'en_openwebtext_1',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/Skylion007/openwebtext/parquet/plain_text/train/1.parquet',
        'file': 'en_openwebtext_1.parquet',
        'kind': 'openwebtext',
        'token_budget': 6_000_000,
        'optional': True,
    },
]


def _download_with_urllib(url, tmp_path, timeout=900):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (compatible; T9NeuralTrainer/2.0)'})
    with urllib.request.urlopen(req, timeout=timeout) as resp, open(tmp_path, 'wb') as out:
        while True:
            chunk = resp.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)


def download_file(url, dest, min_bytes=100_000, optional=False):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest) and os.path.getsize(dest) >= min_bytes:
        print(f'  [cache] {os.path.basename(dest)} ({os.path.getsize(dest) / 1e6:.1f} MB)', flush=True)
        return True
    print(f'  [download] {os.path.basename(dest)} <- {url}', flush=True)
    tmp = dest + '.part'
    if os.path.exists(tmp):
        os.remove(tmp)

    ok = False
    curl_bin = shutil.which('curl') or shutil.which('curl.exe')
    if curl_bin:
        for cmd in (
            [curl_bin, '--noproxy', '*', '-sSL', '--fail', '--retry', '3', '--max-time', '900', '-o', tmp, url],
            [curl_bin, '-sSL', '--fail', '--retry', '2', '--max-time', '900', '-o', tmp, url],
        ):
            res = subprocess.run(cmd, check=False)
            if res.returncode == 0 and os.path.exists(tmp) and os.path.getsize(tmp) >= min_bytes:
                ok = True
                break
            if os.path.exists(tmp):
                os.remove(tmp)

    if not ok:
        try:
            _download_with_urllib(url, tmp, timeout=900)
            if os.path.exists(tmp) and os.path.getsize(tmp) >= min_bytes:
                ok = True
        except Exception as exc:
            if os.path.exists(tmp):
                os.remove(tmp)
            tag = '[SKIP optional]' if optional else '[WARN]'
            print(f'  {tag} urllib failed for {url}: {exc}', flush=True)

    if not ok:
        if os.path.exists(tmp):
            os.remove(tmp)
        tag = '[SKIP optional]' if optional else '[WARN]'
        print(f'  {tag} Failed to download {url}', flush=True)
        return False

    os.replace(tmp, dest)
    print(f'  [ok] {os.path.basename(dest)} ({os.path.getsize(dest) / 1e6:.1f} MB)', flush=True)
    return True


def fold_ru(w):
    return w.replace('ё', 'е')


def select_ngram_priority_input(data_dir=DATA_DIR):
    """Select the exact N-gram input used for vocabulary priority (binary wins)."""
    for fname in ('ngrams.bin.gz', 'ngrams.txt.gz'):
        if os.path.exists(os.path.join(data_dir, fname)):
            return fname
    return None


def load_reference_dictionaries(data_dir=DATA_DIR):
    """Загружает чистые словари расширения (ru_dict, en_dict, modern_dict, slang, ngrams/bigrams)."""
    ru_dict = {}
    en_dict = {}
    priority_ru = set()
    priority_en = set()

    with gzip.open(os.path.join(data_dir, 'ru_dict.txt.gz'), 'rt', encoding='utf-8') as f:
        for line in f:
            sp = line.rfind(' ')
            if sp <= 0:
                continue
            w = fold_ru(line[:sp].strip().lower())
            if not w or len(w) > 28 or not RU_WORD_RE.match(w):
                continue
            try:
                freq = int(line[sp + 1:].strip())
            except ValueError:
                continue
            if freq > ru_dict.get(w, 0):
                ru_dict[w] = freq

    with gzip.open(os.path.join(data_dir, 'en_dict.txt.gz'), 'rt', encoding='utf-8') as f:
        for line in f:
            sp = line.rfind(' ')
            if sp <= 0:
                continue
            w = line[:sp].strip().lower()
            if not w or len(w) > 28 or not EN_WORD_RE.match(w):
                continue
            try:
                freq = int(line[sp + 1:].strip())
            except ValueError:
                continue
            if freq > en_dict.get(w, 0):
                en_dict[w] = freq

    # Гарантируем базовые 1-буквенные слова и частые английские контракции
    for w in ('в', 'к', 'с', 'у', 'о', 'и', 'а', 'я'):
        ru_dict[w] = max(ru_dict.get(w, 0), 10_000_000)
        priority_ru.add(w)
    for w in ('i', 'a', "don't", "can't", "won't", "didn't", "doesn't", "isn't", "aren't",
              "i'm", "i've", "i'll", "i'd", "it's", "that's", "there's", "you're", "we're", "they're"):
        en_dict[w] = max(en_dict.get(w, 0), 5_000_000)
        priority_en.add(w)

    modern_path = os.path.join(data_dir, 'modern_dict.json')
    if os.path.exists(modern_path):
        with open(modern_path, 'r', encoding='utf-8') as f:
            mod = json.load(f)
        for raw_w, raw_f in mod.get('ru', {}).items():
            w = fold_ru(str(raw_w).strip().lower())
            if w and RU_WORD_RE.match(w):
                ru_dict[w] = max(ru_dict.get(w, 0), int(raw_f))
                priority_ru.add(w)
        for raw_w, raw_f in mod.get('en', {}).items():
            w = str(raw_w).strip().lower()
            if w and EN_WORD_RE.match(w):
                en_dict[w] = max(en_dict.get(w, 0), int(raw_f))
                priority_en.add(w)

    slang_path = os.path.join(data_dir, 'slang_dict.json')
    if os.path.exists(slang_path):
        with open(slang_path, 'r', encoding='utf-8') as f:
            sl = json.load(f)
        for raw_w in sl.get('ru', []):
            w = fold_ru(str(raw_w).strip().lower())
            if w and RU_WORD_RE.match(w):
                ru_dict[w] = max(ru_dict.get(w, 0), 3000)
        for raw_w in sl.get('en', []):
            w = str(raw_w).strip().lower()
            if w and EN_WORD_RE.match(w):
                en_dict[w] = max(en_dict.get(w, 0), 3000)

    for json_name in ('bigrams.json', 'starter_trigrams.json'):
        p = os.path.join(data_dir, json_name)
        if not os.path.exists(p):
            continue
        with open(p, 'r', encoding='utf-8') as f:
            obj = json.load(f)
        for k, vals in obj.items():
            parts = k.split('\t') + (vals if isinstance(vals, list) else [])
            for raw_w in parts:
                w = str(raw_w).strip().lower()
                if RU_WORD_RE.match(w):
                    fw = fold_ru(w)
                    if fw in ru_dict:
                        priority_ru.add(fw)
                elif EN_WORD_RE.match(w):
                    if w in en_dict:
                        priority_en.add(w)

    ngram_input = select_ngram_priority_input(data_dir)
    if ngram_input == 'ngrams.bin.gz':
        ngrams_bin_path = os.path.join(data_dir, ngram_input)
        with gzip.open(ngrams_bin_path, 'rb') as f:
            raw = f.read()
        if len(raw) >= 56 and raw[:4] == b'T9NG':
            ru_wc, en_wc, words_blen = struct.unpack_from('<iii', raw, 8)
            words = raw[56:56 + words_blen].decode('utf-8').split('\n')
            for raw_w in words[:ru_wc]:
                w = raw_w.strip().lower()
                if RU_WORD_RE.match(w):
                    fw = fold_ru(w)
                    if fw in ru_dict:
                        priority_ru.add(fw)
            for raw_w in words[ru_wc:ru_wc + en_wc]:
                w = raw_w.strip().lower()
                if EN_WORD_RE.match(w) and w in en_dict:
                    priority_en.add(w)
    elif ngram_input == 'ngrams.txt.gz':
        ngrams_path = os.path.join(data_dir, ngram_input)
        with gzip.open(ngrams_path, 'rt', encoding='utf-8') as f:
            for line in f:
                parts = line.strip().split('\t')
                if len(parts) < 4:
                    continue
                lang = parts[1]
                cand_words = [parts[2]] + ([parts[3]] if parts[0] == 'T' and len(parts) >= 5 else [])
                for item in parts[-1].split(','):
                    w = item.split(':', 1)[0].strip()
                    if w:
                        cand_words.append(w)
                for raw_w in cand_words:
                    w = raw_w.strip().lower()
                    if lang == 'ru' and RU_WORD_RE.match(w):
                        fw = fold_ru(w)
                        if fw in ru_dict:
                            priority_ru.add(fw)
                    elif lang == 'en' and EN_WORD_RE.match(w):
                        if w in en_dict:
                            priority_en.add(w)

    print(
        f'[dict] RU valid={len(ru_dict):,} (prio={len(priority_ru):,}), '
        f'EN valid={len(en_dict):,} (prio={len(priority_en):,})',
        flush=True,
    )
    return ru_dict, en_dict, priority_ru, priority_en


def iter_source_documents(src, corpus_dir=CORPUS_DIR):
    """Потоково извлекает пары (lang, text) документов из одного Parquet-источника."""
    path = os.path.join(corpus_dir, src['file'])
    if not os.path.exists(path):
        return
    try:
        pf = pq.ParquetFile(path)
        schema_names = set(pf.schema.names)
    except Exception as exc:
        print(f'  [WARN] Cannot open parquet {src["file"]}: {exc}', flush=True)
        return
    kind = src['kind']
    repeat = int(src.get('repeat', 1))

    try:
        for _rep in range(repeat):
            if kind == 'ru_dialogues':
                for batch in pf.iter_batches(batch_size=4096, columns=['question', 'answer', 'relevance']):
                    qs = batch.column(0).to_pylist()
                    ans = batch.column(1).to_pylist()
                    rels = batch.column(2).to_pylist()
                    # Группируем по 4 релевантные пары в один мини-документ
                    buf = []
                    for q, a, r in zip(qs, ans, rels):
                        if not q or not a:
                            continue
                        try:
                            if float(r) < 0.5:
                                continue
                        except (TypeError, ValueError):
                            continue
                        buf.append(f'{q}\n{a}')
                        if len(buf) >= 4:
                            yield 'ru', '\n'.join(buf)
                            buf = []
                    if buf:
                        yield 'ru', '\n'.join(buf)

            elif kind == 'grandmaster':
                cols = ['conversation', 'prompt_lang', 'answer_lang']
                for batch in pf.iter_batches(batch_size=1024, columns=cols):
                    convs = batch.column(0).to_pylist()
                    plangs = batch.column(1).to_pylist()
                    alangs = batch.column(2).to_pylist()
                    for conv, pl, al in zip(convs, plangs, alangs):
                        if pl != 'ru' and al != 'ru':
                            continue
                        if not isinstance(conv, list):
                            continue
                        parts = []
                        for turn in conv:
                            if isinstance(turn, dict):
                                txt = turn.get('content')
                                if isinstance(txt, str) and txt.strip():
                                    parts.append(txt.strip())
                        if parts:
                            yield 'ru', '\n'.join(parts)

            elif kind == 'gazeta':
                for batch in pf.iter_batches(batch_size=1024, columns=['title', 'summary', 'text']):
                    titles = batch.column(0).to_pylist()
                    sums = batch.column(1).to_pylist()
                    texts = batch.column(2).to_pylist()
                    for ti, su, tx in zip(titles, sums, texts):
                        doc = '\n'.join(x for x in (ti, su, tx) if isinstance(x, str) and x.strip())
                        if len(doc) >= 80:
                            yield 'ru', doc

            elif kind == 'c4':
                lang = src['lang']
                for batch in pf.iter_batches(batch_size=2048, columns=['text']):
                    for tx in batch.column(0).to_pylist():
                        if not isinstance(tx, str) or len(tx) < 120 or len(tx) > 15000:
                            continue
                        yield lang, tx

            elif kind == 'openwebtext':
                for batch in pf.iter_batches(batch_size=2048, columns=['text']):
                    for tx in batch.column(0).to_pylist():
                        if not isinstance(tx, str) or len(tx) < 120 or len(tx) > 15000:
                            continue
                        yield 'en', tx

            elif kind in ('dialogsum', 'samsum_ru', 'samsum_en'):
                lang = src.get('lang', 'ru' if kind == 'samsum_ru' else 'en')
                d_col = None
                for cand in ('dialogue', 'dialog', 'text'):
                    if cand in schema_names:
                        d_col = cand
                        break
                if d_col is None:
                    print(f'  [WARN] {src["file"]}: no dialogue/dialog/text column in {sorted(schema_names)}', flush=True)
                    return
                cols = [d_col] + (['summary'] if 'summary' in schema_names else [])
                for batch in pf.iter_batches(batch_size=1024, columns=cols):
                    dials = batch.column(0).to_pylist()
                    sums = batch.column(1).to_pylist() if len(cols) > 1 else [None] * len(dials)
                    for d, s in zip(dials, sums):
                        if not isinstance(d, str):
                            continue
                        clean_d = PERSON_TAG_RE.sub('', d)
                        doc = f'{clean_d}\n{s}' if isinstance(s, str) and s else clean_d
                        if len(doc) >= 40:
                            yield lang, doc

            elif kind == 'ultrachat':
                for batch in pf.iter_batches(batch_size=1024, columns=['messages']):
                    for msgs in batch.column(0).to_pylist():
                        if not isinstance(msgs, list):
                            continue
                        parts = []
                        for m in msgs:
                            if isinstance(m, dict):
                                txt = m.get('content')
                                if isinstance(txt, str) and txt.strip():
                                    parts.append(txt.strip())
                        if parts:
                            yield 'en', '\n'.join(parts)

            elif kind == 'oasst2':
                trees_ru = collections.defaultdict(list)
                trees_en = collections.defaultdict(list)
                cols = ['text', 'lang', 'deleted', 'message_tree_id']
                for batch in pf.iter_batches(batch_size=4096, columns=cols):
                    for tx, lg, dl, tid in zip(
                        batch.column(0).to_pylist(),
                        batch.column(1).to_pylist(),
                        batch.column(2).to_pylist(),
                        batch.column(3).to_pylist(),
                    ):
                        if dl or not isinstance(tx, str) or len(tx) < 20:
                            continue
                        if lg == 'ru':
                            trees_ru[tid].append(tx)
                        elif lg == 'en':
                            trees_en[tid].append(tx)
                for parts in trees_ru.values():
                    yield 'ru', '\n'.join(parts)
                for parts in trees_en.values():
                    yield 'en', '\n'.join(parts)
    except Exception as exc:
        print(f'  [WARN] Error while reading {src["file"]}: {exc}', flush=True)


def _sentence_lang_ok(lang, word_count, ru_words, en_words):
    if word_count < 3:
        return False
    target_lang_words = ru_words if lang == 'ru' else en_words
    if target_lang_words >= max(2, int(word_count * 0.5)):
        return True
    if lang == 'ru' and ru_words >= 2 and en_words >= 1:
        return True
    if lang == 'en' and en_words >= 2 and ru_words >= 1:
        return True
    return False


def extract_clean_sentences(text, lang):
    """Разбивает документ на чистые списки токенов предложений с поддержкой RU+EN code-switching."""
    text = URL_RE.sub(' ', text)
    # Отбрасываем блоки кода в markdown (```...```)
    if '```' in text:
        parts = text.split('```')
        text = '\n'.join(parts[0::2])

    raw_tokens = TOKEN_SCAN_RE.findall(text)
    if not raw_tokens:
        return []

    sentences = []
    cur = []
    word_count = 0
    ru_words = 0
    en_words = 0

    for tok in raw_tokens:
        c0 = tok[0]
        if c0 in '.;:!?\n\r':
            if _sentence_lang_ok(lang, word_count, ru_words, en_words):
                sentences.append(cur)
            cur = []
            word_count = 0
            ru_words = 0
            en_words = 0
            continue
        if tok == ',':
            if cur and cur[-1] != ',':
                cur.append(',')
            continue
        if c0.isdigit():
            cur.append('<num>')
            continue

        low = tok.lower()
        if len(low) > 28:
            continue
        if 'а' <= low[0] <= 'я' or low[0] == 'ё':
            fw = fold_ru(low)
            cur.append(fw)
            word_count += 1
            ru_words += 1
        elif 'a' <= low[0] <= 'z':
            cur.append(low)
            word_count += 1
            en_words += 1

    if _sentence_lang_ok(lang, word_count, ru_words, en_words):
        sentences.append(cur)

    return sentences


BENCHMARK_WORD_RE = re.compile(r"[а-яА-ЯёЁ]+(?:-[а-яА-ЯёЁ]+)*|[a-zA-Z]+(?:[-'][a-zA-Z]+)*")


def _extract_word_5grams(words):
    grams = []
    norm = [fold_ru(w.lower()) for w in words if w and w not in (',', '<num>')]
    for i in range(len(norm) - 4):
        grams.append((norm[i], norm[i + 1], norm[i + 2], norm[i + 3], norm[i + 4]))
    return grams


def _sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def compute_vocab_order_hash(words):
    """SHA-256 по строгому порядку слов в словаре (гарантирует тождественность ID, а не только длину)."""
    h = hashlib.sha256()
    for w in words:
        h.update(str(w).encode('utf-8'))
        h.update(b'\n')
    return h.hexdigest()


def compute_decontam_filter_hash(root_dir=ROOT):
    """Отпечаток всех входных файлов деконтаминации (dev + validation); смена любого файла инвалидирует кэш."""
    h = hashlib.sha256()
    rel_files = (
        os.path.join('scripts', 'benchmark_ksr.js'),
        os.path.join('scripts', 'benchmark_predict.js'),
        os.path.join('scripts', 'holdout', 'ksr.json'),
        os.path.join('scripts', 'holdout', 'predict.json'),
    )
    for rel in rel_files:
        h.update(rel.replace('\\', '/').encode('utf-8') + b'\n')
        abs_p = os.path.join(root_dir, rel)
        if os.path.exists(abs_p):
            h.update(_sha256_file(abs_p).encode('ascii'))
        else:
            h.update(b'<missing>')
        h.update(b'\n')
    return h.hexdigest()


def compute_training_inputs_manifest(root_dir=ROOT, data_dir=DATA_DIR, corpus_scale=1.0):
    """Полный манифест входов обучения (источники, словари, нормализация, фильтр деконтаминации, scale)."""
    dict_files = (
        'ru_dict.txt.gz',
        'en_dict.txt.gz',
        'modern_dict.json',
        'slang_dict.json',
        'bigrams.json',
        'starter_trigrams.json',
    )
    dict_hashes = {}
    for fname in dict_files:
        p = os.path.join(data_dir, fname)
        dict_hashes[fname] = _sha256_file(p) if os.path.exists(p) else '<missing>'

    # Presence and exact input bytes are part of the cache/checkpoint identity.
    # An unselected legacy fallback is not used by load_reference_dictionaries.
    ngram_input = select_ngram_priority_input(data_dir)
    ngram_priority_input = {
        'file': ngram_input,
        'sha256': _sha256_file(os.path.join(data_dir, ngram_input)) if ngram_input else None,
    }

    manifest = {
        'protocol_version': PROTOCOL_VERSION,
        'normalization_version': NORMALIZATION_VERSION,
        'corpus_scale': round(float(corpus_scale), 6),
        'special_tokens': list(SPECIAL_TOKENS),
        'target_ru_vocab': TARGET_RU_VOCAB,
        'target_en_vocab': TARGET_EN_VOCAB,
        'corpus_sources': [
            {
                'name': s['name'],
                'url': s['url'],
                'kind': s['kind'],
                'token_budget': int(s['token_budget']),
                'repeat': int(s.get('repeat', 1)),
            }
            for s in CORPUS_SOURCES
        ],
        'dict_hashes': dict_hashes,
        'ngram_priority_input': ngram_priority_input,
        'decontam_filter_hash': compute_decontam_filter_hash(root_dir),
    }
    canon = json.dumps(manifest, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
    manifest_hash = hashlib.sha256(canon.encode('utf-8')).hexdigest()
    return manifest, manifest_hash


def validate_cache_metadata(vmeta, packed, expected_manifest_hash, expected_scale):
    """Отвергает устаревший, неполный или несовместимый кэш корпуса (M2)."""
    if not isinstance(vmeta, dict):
        raise RuntimeError('Incompatible corpus cache: vocab.json root must be a dict')
    if int(vmeta.get('protocol_version', 0)) != PROTOCOL_VERSION:
        raise RuntimeError(
            f'Incompatible corpus cache protocol_version={vmeta.get("protocol_version")} (expected {PROTOCOL_VERSION})'
        )
    saved_hash = vmeta.get('inputs_manifest_hash', '')
    if saved_hash != expected_manifest_hash:
        raise RuntimeError(
            f'Incompatible corpus cache inputs_manifest_hash: saved={saved_hash!r}, expected={expected_manifest_hash!r}'
        )
    saved_scale = float(vmeta.get('corpus_scale', -1.0))
    if abs(saved_scale - float(expected_scale)) > 1e-6:
        raise RuntimeError(
            f'Incompatible corpus cache corpus_scale: saved={saved_scale}, expected={expected_scale}'
        )
    words = vmeta.get('words')
    if not isinstance(words, list) or len(words) <= SPECIAL_COUNT:
        raise RuntimeError('Incompatible corpus cache: invalid words list')
    saved_vocab_hash = vmeta.get('vocab_order_sha256', '')
    actual_vocab_hash = compute_vocab_order_hash(words)
    if not saved_vocab_hash or saved_vocab_hash != actual_vocab_hash:
        raise RuntimeError(
            f'Incompatible corpus cache vocab_order_sha256 mismatch: saved={saved_vocab_hash!r}, actual={actual_vocab_hash!r}'
        )
    if 'tokens' not in packed or 'doc_starts' not in packed or 'doc_langs' not in packed:
        raise RuntimeError('Incompatible corpus cache: missing required arrays in corpus_packed.npz')
    if int(packed['tokens'].shape[0]) == 0 or int(packed['doc_langs'].shape[0]) < 2:
        raise RuntimeError('Incompatible corpus cache: empty tokens or insufficient documents')


def validate_checkpoint_manifest(ckpt, arch_meta, expected_manifest_hash, expected_vocab_hash):
    """Отвергает несовместимый чекпоинт при --resume и --export-only (M2)."""
    if not isinstance(ckpt, dict):
        raise RuntimeError('Invalid checkpoint payload')
    saved_arch = ckpt.get('arch', {})
    for k, v in arch_meta.items():
        if saved_arch.get(k) != v:
            raise RuntimeError(f'Checkpoint arch mismatch on {k}: saved={saved_arch.get(k)}, current={v}')
    if int(ckpt.get('protocol_version', 0)) != PROTOCOL_VERSION:
        raise RuntimeError(
            f'Checkpoint protocol_version mismatch: saved={ckpt.get("protocol_version")}, expected={PROTOCOL_VERSION}'
        )
    if ckpt.get('vocab_order_sha256') != expected_vocab_hash:
        raise RuntimeError(
            f'Checkpoint vocab_order_sha256 mismatch: saved={ckpt.get("vocab_order_sha256")!r}, current={expected_vocab_hash!r}'
        )
    if ckpt.get('inputs_manifest_hash') != expected_manifest_hash:
        raise RuntimeError(
            f'Checkpoint inputs_manifest_hash mismatch: saved={ckpt.get("inputs_manifest_hash")!r}, current={expected_manifest_hash!r}'
        )


def load_benchmark_decontam_sets(root_dir=ROOT):
    """
    Собирает раздельно:
      - forbidden_5grams: все >=5-граммы из dev и validation (KSR + Predict) для фильтра корпуса;
      - short_examples: точные нормализованные короткие примеры (<5 слов) для отдельного аудита,
        чтобы не вырезать частые короткие биграммы/триграммы из естественного языка (M2).
    """
    forbidden = set()
    short_examples = set()
    scripts_dir = os.path.join(root_dir, 'scripts')

    # 1. Dev KSR (scripts/benchmark_ksr.js)
    dev_ksr_path = os.path.join(scripts_dir, 'benchmark_ksr.js')
    if os.path.exists(dev_ksr_path):
        with open(dev_ksr_path, 'r', encoding='utf-8') as f:
            js_text = f.read()
        for m in re.finditer(r"text\s*:\s*'([^']+)'", js_text):
            words = BENCHMARK_WORD_RE.findall(m.group(1))
            grams = _extract_word_5grams(words)
            if grams:
                forbidden.update(grams)
            elif len(words) >= 2:
                short_examples.add(' '.join(fold_ru(w.lower()) for w in words))

    # 2. Dev Predict (scripts/benchmark_predict.js)
    dev_pred_path = os.path.join(scripts_dir, 'benchmark_predict.js')
    if os.path.exists(dev_pred_path):
        with open(dev_pred_path, 'r', encoding='utf-8') as f:
            js_text = f.read()
        for line in js_text.splitlines():
            if 'expected:' not in line or 'group:' not in line:
                continue
            seq = []
            for key in ('prev4Word', 'prev3Word', 'prev2Word', 'prevWord'):
                km = re.search(rf"{key}\s*:\s*'([^']*)'", line)
                if km and km.group(1):
                    seq.extend(BENCHMARK_WORD_RE.findall(km.group(1)))
            em = re.search(r"expected\s*:\s*\[([^\]]+)\]", line)
            if em:
                for exp_m in re.finditer(r"'([^']+)'", em.group(1)):
                    exp_words = BENCHMARK_WORD_RE.findall(exp_m.group(1))
                    full = seq + exp_words
                    grams = _extract_word_5grams(full)
                    if grams:
                        forbidden.update(grams)
                    elif len(full) >= 2:
                        short_examples.add(' '.join(fold_ru(w.lower()) for w in full))

    # 3. Validation KSR (scripts/holdout/ksr.json)
    holdout_ksr_path = os.path.join(scripts_dir, 'holdout', 'ksr.json')
    if os.path.exists(holdout_ksr_path):
        with open(holdout_ksr_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        for item in data.get('sentences', []):
            words = BENCHMARK_WORD_RE.findall(str(item.get('text', '')))
            grams = _extract_word_5grams(words)
            if grams:
                forbidden.update(grams)
            elif len(words) >= 2:
                short_examples.add(' '.join(fold_ru(w.lower()) for w in words))

    # 4. Validation Predict (scripts/holdout/predict.json)
    holdout_pred_path = os.path.join(scripts_dir, 'holdout', 'predict.json')
    if os.path.exists(holdout_pred_path):
        with open(holdout_pred_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        for item in data.get('cases', []):
            seq = []
            left_ctx = item.get('leftContext')
            if isinstance(left_ctx, list) and left_ctx:
                for w in left_ctx:
                    seq.extend(BENCHMARK_WORD_RE.findall(str(w)))
            else:
                for key in ('prev4Word', 'prev3Word', 'prev2Word', 'prevWord'):
                    val = item.get(key)
                    if val:
                        seq.extend(BENCHMARK_WORD_RE.findall(str(val)))
            for exp in item.get('expected', []):
                exp_words = BENCHMARK_WORD_RE.findall(str(exp))
                full = seq + exp_words
                grams = _extract_word_5grams(full)
                if grams:
                    forbidden.update(grams)
                elif len(full) >= 2:
                    short_examples.add(' '.join(fold_ru(w.lower()) for w in full))

    return forbidden, short_examples


def load_benchmark_5grams(root_dir=ROOT):
    """Собирает все 5-граммы из dev и validation бенчмарков (KSR + Predict) для деконтаминации корпуса."""
    forbidden, _ = load_benchmark_decontam_sets(root_dir)
    return forbidden


def filter_benchmark_contaminated_sentences(sents, forbidden_5grams):
    """Отбрасывает предложения корпуса, разделяющие >=5-грамму с dev или validation бенчмарком."""
    if not forbidden_5grams or not sents:
        return sents, 0
    kept = []
    dropped = 0
    for s in sents:
        grams = _extract_word_5grams(s)
        if any(g in forbidden_5grams for g in grams):
            dropped += 1
        else:
            kept.append(s)
    return kept, dropped


def build_vocab_and_corpus(ru_dict, en_dict, priority_ru, priority_en, scale=1.0,
                           root_dir=ROOT, data_dir=DATA_DIR, corpus_dir=CORPUS_DIR, cache_dir=CACHE_DIR,
                           rebuild_cache=False):
    """Скачивает корпуса, строит словарь 60k и упаковывает бинарный кэш с жёсткой проверкой манифеста входов (M2)."""
    os.makedirs(corpus_dir, exist_ok=True)
    os.makedirs(cache_dir, exist_ok=True)

    vocab_cache = os.path.join(cache_dir, 'vocab.json')
    corpus_cache = os.path.join(cache_dir, 'corpus_packed.npz')
    manifest_cache = os.path.join(cache_dir, 'cache_manifest.json')
    inputs_manifest, expected_manifest_hash = compute_training_inputs_manifest(
        root_dir=root_dir, data_dir=data_dir, corpus_scale=scale
    )

    if not rebuild_cache and os.path.exists(vocab_cache) and os.path.exists(corpus_cache):
        print(f'[cache] Validating cached vocabulary and tokenized corpus from {cache_dir}...', flush=True)
        with open(vocab_cache, 'r', encoding='utf-8') as f:
            vmeta = json.load(f)
        packed = np.load(corpus_cache)
        validate_cache_metadata(vmeta, packed, expected_manifest_hash, scale)
        print(
            f'[cache] Manifest verified (protocol=v{PROTOCOL_VERSION}, '
            f'inputs={expected_manifest_hash[:12]}, vocab={vmeta["vocab_order_sha256"][:12]})',
            flush=True,
        )
        return (
            vmeta['words'],
            vmeta['ru_count'],
            vmeta['en_count'],
            np.array(vmeta['counts'], dtype=np.float64),
            packed['tokens'],
            packed['doc_starts'],
            packed['doc_langs'],
        )

    if pq is None:
        raise RuntimeError('pyarrow is required to build corpus from parquet shards (install pyarrow or use a valid matching cache)')

    print('\n=== Шаг 1: Загрузка открытых многодоменных корпусов RU + EN ===', flush=True)
    active_sources = []
    for src in CORPUS_SOURCES:
        dest = os.path.join(corpus_dir, src['file'])
        if download_file(src['url'], dest, optional=bool(src.get('optional', False))):
            active_sources.append(src)
    if not active_sources:
        raise RuntimeError('No corpus shards could be downloaded!')

    print('\n=== Шаг 2: Подсчёт частот и построение словаря (~60 000 слов) ===', flush=True)
    forbidden_5grams, short_examples = load_benchmark_decontam_sets(root_dir)
    print(
        f'  [decontam] Loaded {len(forbidden_5grams):,} benchmark 5-grams (filter) and '
        f'{len(short_examples):,} short (<5w) examples (separate audit, filter_hash={inputs_manifest["decontam_filter_hash"][:12]})',
        flush=True,
    )
    ru_counts = collections.Counter()
    en_counts = collections.Counter()

    # Быстрый проход по подвыборке каждого источника для точного ранжирования словаря
    vocab_dropped_total = 0
    for src in active_sources:
        budget = int(src['token_budget'] * scale * 0.45)
        seen = 0
        src_dropped = 0
        for lang, doc_text in iter_source_documents(src, corpus_dir=corpus_dir):
            sents = extract_clean_sentences(doc_text, lang)
            sents, n_drop = filter_benchmark_contaminated_sentences(sents, forbidden_5grams)
            src_dropped += n_drop
            for s in sents:
                for tok in s:
                    if tok == ',' or tok == '<num>':
                        continue
                    c0 = tok[0]
                    if 'а' <= c0 <= 'я' or c0 == 'ё':
                        if tok in ru_dict:
                            ru_counts[tok] += 1
                    elif 'a' <= c0 <= 'z':
                        if tok in en_dict:
                            en_counts[tok] += 1
                seen += len(s)
            if seen >= budget:
                break
        vocab_dropped_total += src_dropped
        print(
            f'  [vocab pass] {src["name"]:18s}: scanned {seen:>10,} tokens (dropped {src_dropped:,} benchmark-overlap sents)',
            flush=True,
        )
    print(f'  [decontam] Vocab pass total dropped sentences: {vocab_dropped_total:,}', flush=True)

    # Ранжируем слова: корпус + словарь + приоритет modern_dict/ngrams/bigrams
    ru_scored = []
    for w, dfreq in ru_dict.items():
        cc = ru_counts.get(w, 0)
        prio_bonus = 250.0 if w in priority_ru else 0.0
        if cc == 0 and prio_bonus == 0.0 and dfreq < 80:
            continue
        score = cc * 2.0 + math.sqrt(max(1, dfreq)) * 1.2 + prio_bonus
        ru_scored.append((score, cc, w))
    ru_scored.sort(key=lambda x: (-x[0], x[2]))
    ru_vocab = [w for _, _, w in ru_scored[:TARGET_RU_VOCAB]]

    en_scored = []
    for w, dfreq in en_dict.items():
        cc = en_counts.get(w, 0)
        prio_bonus = 250.0 if w in priority_en else 0.0
        if cc == 0 and prio_bonus == 0.0 and dfreq < 60:
            continue
        score = cc * 2.0 + math.sqrt(max(1, dfreq)) * 1.2 + prio_bonus
        en_scored.append((score, cc, w))
    en_scored.sort(key=lambda x: (-x[0], x[2]))
    en_vocab = [w for _, _, w in en_scored[:TARGET_EN_VOCAB]]

    words = SPECIAL_TOKENS + ru_vocab + en_vocab
    ru_count = len(ru_vocab)
    en_count = len(en_vocab)
    vocab_size = len(words)
    ru_to_id = {w: SPECIAL_COUNT + i for i, w in enumerate(ru_vocab)}
    en_to_id = {w: SPECIAL_COUNT + ru_count + i for i, w in enumerate(en_vocab)}

    print(f'[vocab] Built total={vocab_size:,} (special={SPECIAL_COUNT}, RU={ru_count:,}, EN={en_count:,})', flush=True)

    print('\n=== Шаг 3: Токенизация многодоменного корпуса (RU+EN code-switching) ===', flush=True)
    all_token_chunks = []
    doc_starts = [0]
    doc_langs = []  # 0 = ru, 1 = en
    total_tok_len = 0
    cross_script_tokens = 0
    token_freq = np.ones(vocab_size, dtype=np.float64)
    tok_dropped_total = 0

    for src in active_sources:
        budget = int(src['token_budget'] * scale)
        src_tokens = 0
        src_docs = 0
        src_dropped = 0
        src_cross = 0
        t0 = time.time()
        for lang, doc_text in iter_source_documents(src, corpus_dir=corpus_dir):
            sents = extract_clean_sentences(doc_text, lang)
            sents, n_drop = filter_benchmark_contaminated_sentences(sents, forbidden_5grams)
            src_dropped += n_drop
            if not sents:
                continue
            doc_ids = []
            for s in sents:
                doc_ids.append(TOKEN_BOS)
                for tok in s:
                    if tok == ',':
                        doc_ids.append(TOKEN_COMMA)
                    elif tok == '<num>':
                        doc_ids.append(TOKEN_NUM)
                    else:
                        c0 = tok[0]
                        if 'а' <= c0 <= 'я' or c0 == 'ё':
                            tid = ru_to_id.get(tok, TOKEN_UNK)
                            if lang == 'en' and tid >= SPECIAL_COUNT:
                                src_cross += 1
                        elif 'a' <= c0 <= 'z':
                            tid = en_to_id.get(tok, TOKEN_UNK)
                            if lang == 'ru' and tid >= SPECIAL_COUNT:
                                src_cross += 1
                        else:
                            tid = TOKEN_UNK
                        doc_ids.append(tid)
            if len(doc_ids) < 10:
                continue
            arr = np.array(doc_ids, dtype=np.uint16)
            all_token_chunks.append(arr)
            # Подсчёт реальных частот для proposal-распределения Sampled Softmax
            np.add.at(token_freq, arr, 1.0)
            total_tok_len += len(arr)
            doc_starts.append(total_tok_len)
            doc_langs.append(0 if lang == 'ru' else 1)
            src_tokens += len(arr)
            src_docs += 1
            if src_tokens >= budget:
                break
        tok_dropped_total += src_dropped
        cross_script_tokens += src_cross
        dt = time.time() - t0
        print(
            f'  [tokenize] {src["name"]:18s}: {src_tokens:>10,} tokens in {src_docs:>6,} docs '
            f'(cross={src_cross:,}, dropped={src_dropped:,}, {dt:.1f}s)',
            flush=True,
        )
    print(f'[decontam] Tokenization pass total dropped sentences (dev+holdout >=5-gram): {tok_dropped_total:,}', flush=True)

    tokens = np.concatenate(all_token_chunks)
    doc_starts_arr = np.array(doc_starts, dtype=np.int64)
    doc_langs_arr = np.array(doc_langs, dtype=np.uint8)

    oov_rate = float(np.mean(tokens == TOKEN_UNK)) * 100.0
    ru_toks = int(sum(doc_starts_arr[i + 1] - doc_starts_arr[i] for i, lg in enumerate(doc_langs_arr) if lg == 0))
    en_toks = int(total_tok_len - ru_toks)
    print(
        f'[corpus] Total={total_tok_len:,} tokens (RU docs={ru_toks:,}, EN docs={en_toks:,}), '
        f'docs={len(doc_langs_arr):,}, cross_script={cross_script_tokens:,}, UNK={oov_rate:.2f}%',
        flush=True,
    )

    vocab_order_hash = compute_vocab_order_hash(words)
    tmp_vocab = vocab_cache + '.tmp'
    with open(tmp_vocab, 'w', encoding='utf-8') as f:
        json.dump(
            {
                'protocol_version': PROTOCOL_VERSION,
                'corpus_scale': round(float(scale), 6),
                'inputs_manifest_hash': expected_manifest_hash,
                'decontam_filter_hash': inputs_manifest['decontam_filter_hash'],
                'vocab_order_sha256': vocab_order_hash,
                'words': words,
                'ru_count': ru_count,
                'en_count': en_count,
                'counts': token_freq.tolist(),
            },
            f,
            ensure_ascii=False,
        )
    os.replace(tmp_vocab, vocab_cache)

    tmp_manifest = manifest_cache + '.tmp'
    with open(tmp_manifest, 'w', encoding='utf-8') as f:
        json.dump(
            {
                'inputs_manifest_hash': expected_manifest_hash,
                'vocab_order_sha256': vocab_order_hash,
                'manifest': inputs_manifest,
            },
            f,
            ensure_ascii=False,
            indent=2,
        )
    os.replace(tmp_manifest, manifest_cache)

    tmp_corpus = corpus_cache + '.tmp.npz'
    np.savez(tmp_corpus, tokens=tokens, doc_starts=doc_starts_arr, doc_langs=doc_langs_arr)
    os.replace(tmp_corpus, corpus_cache)
    return words, ru_count, en_count, token_freq, tokens, doc_starts_arr, doc_langs_arr


def build_hard_prefix_tables(words, ru_count, token_freq):
    """Строит таблицы жёстких префиксных и однокоренных негативов (1, 2, 3, 4–5 букв) внутри каждого языка."""
    vocab_size = len(words)
    ru_start = SPECIAL_COUNT
    en_start = SPECIAL_COUNT + ru_count

    p1_groups = collections.defaultdict(list)
    p2_groups = collections.defaultdict(list)
    p3_groups = collections.defaultdict(list)
    p4_groups = collections.defaultdict(list)
    p5_groups = collections.defaultdict(list)

    for vid in range(SPECIAL_COUNT, vocab_size):
        w = words[vid]
        if not w:
            continue
        lang = 'ru' if vid < en_start else 'en'
        f = float(token_freq[vid])
        p1_groups[(lang, w[0])].append((f, vid))
        if len(w) >= 2:
            p2_groups[(lang, w[:2])].append((f, vid))
        if len(w) >= 3:
            p3_groups[(lang, w[:3])].append((f, vid))
        if len(w) >= 4:
            p4_groups[(lang, w[:4])].append((f, vid))
        if len(w) >= 6:
            p5_groups[(lang, w[:5])].append((f, vid))

    # Сортируем каждую группу по убыванию частоты и храним до 64 топ-конкурентов
    for grp in (p1_groups, p2_groups, p3_groups, p4_groups, p5_groups):
        for k in list(grp.keys()):
            grp[k].sort(key=lambda x: -x[0])
            grp[k] = [vid for _, vid in grp[k][:64]]

    # Глобальные топ-слова языка для фоллбэка редких префиксов
    top_ru = sorted(range(ru_start, en_start), key=lambda i: -token_freq[i])[:64]
    top_en = sorted(range(en_start, vocab_size), key=lambda i: -token_freq[i])[:64]

    K1, K2, K3, K4 = 32, 32, 16, 16
    p1_tab = np.zeros((vocab_size, K1), dtype=np.int32)
    p2_tab = np.zeros((vocab_size, K2), dtype=np.int32)
    p3_tab = np.zeros((vocab_size, K3), dtype=np.int32)
    p4_tab = np.zeros((vocab_size, K4), dtype=np.int32)
    p2_exact_counts = np.zeros(vocab_size, dtype=np.int16)

    def _fill_row(tab, row_idx, items, k_cap):
        if not items:
            return
        n = len(items)
        if n >= k_cap:
            tab[row_idx, :k_cap] = items[:k_cap]
        else:
            tab[row_idx, :n] = items
            for j in range(n, k_cap):
                tab[row_idx, j] = items[j % n]

    for vid in range(SPECIAL_COUNT, vocab_size):
        w = words[vid]
        lang = 'ru' if vid < en_start else 'en'
        fb = top_ru if lang == 'ru' else top_en

        c1 = [x for x in p1_groups.get((lang, w[0]), ()) if x != vid]
        if len(c1) < K1:
            seen = set(c1)
            seen.add(vid)
            for x in fb:
                if x not in seen:
                    c1.append(x)
                    seen.add(x)
                    if len(c1) >= K1:
                        break
        _fill_row(p1_tab, vid, c1, K1)

        c2 = [x for x in p2_groups.get((lang, w[:2]), ()) if x != vid] if len(w) >= 2 else []
        p2_exact_counts[vid] = min(K2, len(c2))
        if len(c2) < K2:
            seen = set(c2)
            seen.add(vid)
            for x in c1:
                if x not in seen:
                    c2.append(x)
                    seen.add(x)
                    if len(c2) >= K2:
                        break
        _fill_row(p2_tab, vid, c2, K2)

        c3 = [x for x in p3_groups.get((lang, w[:3]), ()) if x != vid] if len(w) >= 3 else []
        if len(c3) < K3:
            seen = set(c3)
            seen.add(vid)
            for x in c2:
                if x not in seen:
                    c3.append(x)
                    seen.add(x)
                    if len(c3) >= K3:
                        break
        _fill_row(p3_tab, vid, c3, K3)

        # Однокоренные / падежные жёсткие негативы: приоритет p5 (len >= 6), затем p4 (len >= 4), fallback c3
        c4 = [x for x in p5_groups.get((lang, w[:5]), ()) if x != vid] if len(w) >= 6 else []
        if len(c4) < K4 and len(w) >= 4:
            seen = set(c4)
            seen.add(vid)
            for x in p4_groups.get((lang, w[:4]), ()):
                if x not in seen:
                    c4.append(x)
                    seen.add(x)
                    if len(c4) >= K4:
                        break
        if len(c4) < K4:
            seen = set(c4)
            seen.add(vid)
            for x in c3:
                if x not in seen:
                    c4.append(x)
                    seen.add(x)
                    if len(c4) >= K4:
                        break
        _fill_row(p4_tab, vid, c4, K4)

    n_words_regular = max(1, vocab_size - SPECIAL_COUNT)
    p2_fb_words = int(np.sum(p2_exact_counts[SPECIAL_COUNT:] < 12))
    print(
        f'[negatives] Built hard prefix/morph tables: p1={p1_tab.shape}, p2={p2_tab.shape}, '
        f'p3={p3_tab.shape}, p4={p4_tab.shape} | p2<12 exact fallback words={p2_fb_words}/{n_words_regular} '
        f'({100.0 * p2_fb_words / n_words_regular:.2f}%)',
        flush=True,
    )
    return p1_tab, p2_tab, p3_tab, p4_tab, p2_exact_counts


def build_content_mask(words):
    """Булева маска допустимых контентных слов для тематического мешка документа."""
    mask = np.zeros(len(words), dtype=np.bool_)
    for i in range(SPECIAL_COUNT, len(words)):
        w = words[i]
        if len(w) >= 3 and w not in TOPIC_STOPWORDS:
            mask[i] = True
    return mask


# ==============================================================================
# PyTorch-модель (математически 1-в-1 с src/engine/04c_neural_reranker.js)
# ==============================================================================

class RMSNorm(nn.Module):
    def __init__(self, dim, eps=1e-6):
        super().__init__()
        self.eps = eps
        self.weight = nn.Parameter(torch.ones(dim))

    def forward(self, x):
        # Редукция в float32 для численной стабильности под fp16 autocast на T4
        xf = x.float()
        norm = torch.rsqrt(xf.pow(2).mean(dim=-1, keepdim=True) + self.eps)
        return (xf * norm).to(x.dtype) * self.weight


def precompute_rope(max_seq, head_dim, device):
    half = head_dim // 2
    inv_freq = ROPE_BASE ** (-2.0 * torch.arange(0, half, dtype=torch.float32, device=device) / head_dim)
    pos = torch.arange(0, max_seq, dtype=torch.float32, device=device)
    angles = torch.outer(pos, inv_freq)  # [max_seq, half]
    return torch.cos(angles), torch.sin(angles)


def apply_rope(x, cos, sin):
    # x: [B, H, T, head_dim], cos/sin: [T, head_dim//2] (вращение в fp32 для fp16-стабильности)
    xf = x.float()
    x0 = xf[..., 0::2]
    x1 = xf[..., 1::2]
    c = cos.unsqueeze(0).unsqueeze(0).float()
    s = sin.unsqueeze(0).unsqueeze(0).float()
    y0 = x0 * c - x1 * s
    y1 = x0 * s + x1 * c
    return torch.stack((y0, y1), dim=-1).flatten(-2).to(x.dtype)


def fake_quant_per_row_int8(w):
    """Straight-Through Estimator пер-строчной симметричной int8-квантизации для QAT."""
    wf = w.float()
    scale = wf.detach().abs().amax(dim=-1, keepdim=True).clamp(min=1e-6) / 127.0
    q = (torch.round(wf / scale).clamp(-127.0, 127.0) * scale).to(w.dtype)
    return w + (q - w).detach()


class QATLinear(nn.Linear):
    """Линейный слой с опциональным QAT (пер-строчная симметричная int8 STE); ключи state_dict идентичны nn.Linear."""

    def __init__(self, in_features, out_features, bias=True):
        super().__init__(in_features, out_features, bias=bias)
        self.qat_enabled = False

    def forward(self, x):
        w = fake_quant_per_row_int8(self.weight) if self.qat_enabled else self.weight
        return F.linear(x, w, self.bias)


class MicroTransformerBlock(nn.Module):
    def __init__(self, dim, num_heads, ffn_dim, dropout=0.05):
        super().__init__()
        self.dim = dim
        self.num_heads = num_heads
        self.head_dim = dim // num_heads
        self.ln1 = RMSNorm(dim)
        self.wq = QATLinear(dim, dim, bias=False)
        self.wk = QATLinear(dim, dim, bias=False)
        self.wv = QATLinear(dim, dim, bias=False)
        self.wo = QATLinear(dim, dim, bias=False)
        self.ln2 = RMSNorm(dim)
        self.w1 = QATLinear(dim, ffn_dim, bias=True)
        self.w2 = QATLinear(ffn_dim, dim, bias=True)
        self.drop = nn.Dropout(dropout)

    def forward(self, x, cos, sin, attn_mask):
        B, T, D = x.shape
        u = self.ln1(x)
        q = self.wq(u).view(B, T, self.num_heads, self.head_dim).transpose(1, 2)
        k = self.wk(u).view(B, T, self.num_heads, self.head_dim).transpose(1, 2)
        v = self.wv(u).view(B, T, self.num_heads, self.head_dim).transpose(1, 2)
        q = apply_rope(q, cos, sin)
        k = apply_rope(k, cos, sin)

        scores = torch.matmul(q, k.transpose(-2, -1)) / math.sqrt(self.head_dim)
        scores = scores.masked_fill(attn_mask, float('-inf'))
        probs = F.softmax(scores.float(), dim=-1).to(q.dtype)
        probs = self.drop(probs)
        attn = torch.matmul(probs, v).transpose(1, 2).contiguous().view(B, T, D)
        x = x + self.drop(self.wo(attn))

        u2 = self.ln2(x)
        ffn = self.w2(F.silu(self.w1(u2)))
        x = x + self.drop(ffn)
        return x


class T9NeuralReranker(nn.Module):
    def __init__(self, vocab_size, dim=DIM, ffn_dim=FFN_DIM, num_layers=NUM_LAYERS,
                 num_heads=NUM_HEADS, topic_hidden_dim=TOPIC_HIDDEN_DIM, dropout=0.05):
        super().__init__()
        self.vocab_size = vocab_size
        self.dim = dim
        self.ffn_dim = ffn_dim
        self.num_layers = num_layers
        self.num_heads = num_heads
        self.topic_hidden_dim = topic_hidden_dim
        self.qat_enabled = False

        self.emb = nn.Embedding(vocab_size, dim)
        self.vocab_bias = nn.Parameter(torch.zeros(vocab_size))

        self.w_in = QATLinear(dim, dim, bias=True)
        self.norm_in = RMSNorm(dim)

        self.layers = nn.ModuleList([
            MicroTransformerBlock(dim, num_heads, ffn_dim, dropout=dropout)
            for _ in range(num_layers)
        ])
        self.ln_seq = RMSNorm(dim)

        # Ветка тематического контекста документа (с вентилем)
        self.ln_topic = RMSNorm(dim)
        self.wt1 = QATLinear(dim, topic_hidden_dim, bias=True)
        self.wt2 = QATLinear(topic_hidden_dim, dim, bias=True)
        self.wg = QATLinear(dim * 2, dim, bias=True)

        # Раздельная выходная проекция
        self.ln_out = RMSNorm(dim)
        self.w_out = QATLinear(dim, dim, bias=True)
        self.logit_scale = 1.0

        self._init_weights()

    def set_qat(self, enabled):
        flag = bool(enabled)
        self.qat_enabled = flag
        for m in self.modules():
            if isinstance(m, QATLinear):
                m.qat_enabled = flag

    def _init_weights(self):
        nn.init.normal_(self.emb.weight, mean=0.0, std=0.08)
        for m in self.modules():
            if isinstance(m, nn.Linear):
                nn.init.normal_(m.weight, mean=0.0, std=0.04)
                if m.bias is not None:
                    nn.init.zeros_(m.bias)
        # Изначально слегка приглушаем тематический вентиль, чтобы сеть сначала выучила синтаксис
        nn.init.constant_(self.wg.bias, -1.0)

    def get_emb_weight(self):
        if self.qat_enabled:
            return fake_quant_per_row_int8(self.emb.weight)
        return self.emb.weight

    def forward_queries(self, x_ids, topic_ids, topic_mask, cos, sin, attn_mask):
        """
        x_ids: [B, T] long
        topic_ids: [B, K_t] long (0 = pad)
        topic_mask: [B] bool (True если у батча есть тематический контекст)
        Возвращает query-векторы [B, T, D]
        """
        emb_w = self.get_emb_weight()
        e_seq = F.embedding(x_ids, emb_w)  # [B, T, D]
        h = self.norm_in(self.w_in(e_seq))
        for layer in self.layers:
            h = layer(h, cos, sin, attn_mask)
        h = self.ln_seq(h)

        # Тематическая ветка (применяется только к примерам с topic_mask == True)
        if topic_ids is not None and topic_mask is not None and topic_mask.any():
            valid_t = (topic_ids >= SPECIAL_COUNT).float()  # [B, K_t]
            t_cnt = valid_t.sum(dim=1, keepdim=True).clamp(min=1.0)  # [B, 1]
            e_t = F.embedding(topic_ids, emb_w)  # [B, K_t, D]
            t_mean = ((e_t.float() * valid_t.unsqueeze(-1)).sum(dim=1) / t_cnt).to(h.dtype)  # [B, D]
            t_vec = self.wt2(F.silu(self.wt1(self.ln_topic(t_mean))))  # [B, D]
            t_vec_exp = t_vec.unsqueeze(1).expand_as(h)  # [B, T, D]
            gate_in = torch.cat([h, t_vec_exp], dim=-1)  # [B, T, 2D]
            gate = torch.sigmoid(self.wg(gate_in).float()).to(h.dtype)  # [B, T, D]
            active = topic_mask.to(h.dtype).view(-1, 1, 1)
            h = h + active * (gate * t_vec_exp)

        q = self.w_out(self.ln_out(h)) * self.logit_scale
        return q


class ModelEMA:
    """Экспоненциальное скользящее среднее весов модели в fp32 для более стабильной генерализации."""

    def __init__(self, model, decay=0.999):
        self.decay = float(decay)
        self.shadow = {
            name: param.detach().float().clone()
            for name, param in model.named_parameters()
            if param.requires_grad
        }

    @torch.no_grad()
    def update(self, model, step):
        d = min(self.decay, (1.0 + step) / (10.0 + step))
        one_minus_d = 1.0 - d
        for name, param in model.named_parameters():
            if name in self.shadow:
                self.shadow[name].mul_(d).add_(param.detach().float(), alpha=one_minus_d)

    @torch.no_grad()
    def swap_in(self, model):
        backup = {}
        for name, param in model.named_parameters():
            if name in self.shadow:
                backup[name] = param.detach().clone()
                param.copy_(self.shadow[name].to(param.dtype))
        return backup

    @torch.no_grad()
    def restore(self, model, backup):
        for name, param in model.named_parameters():
            if name in backup:
                param.copy_(backup[name])

    def state_dict(self):
        return {
            'decay': self.decay,
            'shadow': {k: v.detach().cpu().clone() for k, v in self.shadow.items()},
        }

    def load_state_dict(self, state, device):
        if not state:
            return
        self.decay = float(state.get('decay', self.decay))
        src = state.get('shadow', {})
        for k, v in src.items():
            if k in self.shadow:
                self.shadow[k].copy_(v.to(device=device, dtype=torch.float32))


def build_banded_causal_mask(seq_len, window, device):
    idx = torch.arange(seq_len, device=device)
    diff = idx.unsqueeze(1) - idx.unsqueeze(0)  # [T, T], i - j
    # True = masked out
    mask = (diff < 0) | (diff >= window)
    return mask.unsqueeze(0).unsqueeze(0)


def derive_batch_seed(base_seed, epoch, global_batch_idx):
    """Детерминированный seed батча, инвариантный к skip_steps при --resume (M2)."""
    h = hashlib.blake2b(
        f'{int(base_seed)}:{int(epoch)}:{int(global_batch_idx)}'.encode('ascii'),
        digest_size=8,
    ).digest()
    return int.from_bytes(h, 'little')


class DocumentChunkSampler:
    """
    Формирует батчи с окнами последовательности и тематическими словами того же документа (M1–M3):
      - Разбиение train/val выполняется СТРОГО по целым документам (с группировкой дублей) ДО нарезки окон.
      - Поддерживает маленькие корпуса без пустого train/val split.
      - В причинном режиме (`topic_mode='causal_left'`) темы берутся ТОЛЬКО из левого (прошлого) контекста документа.
      - Поддерживает детерминированный `batch_seed` для точного воспроизведения при --resume и честного сравнения raw vs EMA.
    """

    def __init__(self, tokens, doc_starts, doc_langs, content_mask, seq_len=SEQ_LEN, max_topic=8, seed=42):
        self.tokens = tokens
        self.doc_starts = doc_starts
        self.doc_langs = doc_langs
        self.content_mask = content_mask
        self.seq_len = seq_len
        self.max_topic = max_topic
        self.seed = int(seed)
        self.rng = np.random.default_rng(self.seed)

        # Собираем индекс валидных чанков (doc_idx, start_pos, chunk_len) и список документов с >=1 чанком
        chunks_doc = []
        chunks_pos = []
        chunks_len = []
        valid_docs = []
        n_docs = len(doc_langs)
        stride = seq_len  # без дублирования
        for d in range(n_docs):
            ds = int(doc_starts[d])
            de = int(doc_starts[d + 1])
            dlen = de - ds
            if dlen < 8:
                continue
            doc_had_chunk = False
            pos = ds
            while pos + 6 <= de:
                clen = min(seq_len + 1, de - pos)
                chunks_doc.append(d)
                chunks_pos.append(pos)
                chunks_len.append(clen)
                doc_had_chunk = True
                if pos + clen >= de:
                    break
                pos += stride
            if doc_had_chunk:
                valid_docs.append(d)

        self.chunks_doc = np.array(chunks_doc, dtype=np.int32)
        self.chunks_pos = np.array(chunks_pos, dtype=np.int64)
        self.chunks_len = np.array(chunks_len, dtype=np.int16)
        self.valid_docs = np.array(valid_docs, dtype=np.int32)
        self.num_chunks = len(self.chunks_doc)

    def _doc_dedup_key(self, doc_idx):
        ds = int(self.doc_starts[doc_idx])
        de = int(self.doc_starts[doc_idx + 1])
        seg = np.asarray(self.tokens[ds:min(de, ds + 64)], dtype=np.int32)
        return hashlib.blake2b(seg.tobytes(), digest_size=8).digest()

    def split_train_val(self, val_ratio=0.015, max_val_chunks=12000, split_seed=None):
        """
        Разбиение на уровне уникальных документов (и групп точных дублей) ДО раздачи окон (M1).
        Гарантирует:
          1) 0 общих документов между train и val;
          2) непустые train и val даже на малых корпусах (>= 2 уникальных документа).
        """
        if len(self.valid_docs) < 2:
            raise ValueError(f'Need at least 2 valid documents for train/val split, got {len(self.valid_docs)}')

        # Группируем документы-дубликаты, чтобы идентичный документ не попал одновременно в train и val
        groups = collections.defaultdict(list)
        for d in self.valid_docs.tolist():
            groups[self._doc_dedup_key(d)].append(d)
        group_list = list(groups.values())
        if len(group_list) < 2:
            # Фоллбэк: если все документы идентичны, делим напрямую по ID документов
            group_list = [[d] for d in self.valid_docs.tolist()]

        s_rng = np.random.default_rng(self.seed if split_seed is None else int(split_seed))
        order = s_rng.permutation(len(group_list))
        n_groups = len(group_list)
        target_val_groups = max(1, min(n_groups - 1, int(round(n_groups * val_ratio))))
        # Для больших корпусов поддерживаем достаточно val-чанков, но никогда не отдаём в val > 25% групп
        max_val_groups = max(1, min(n_groups - 1, int(n_groups * 0.25)))
        if target_val_groups < max_val_groups and self.num_chunks >= 10000:
            avg_chunks_per_group = max(1.0, self.num_chunks / float(n_groups))
            desired_groups = int(math.ceil(min(max_val_chunks, max(2048, int(self.num_chunks * val_ratio))) / avg_chunks_per_group))
            target_val_groups = max(1, min(max_val_groups, desired_groups))

        val_doc_set = set()
        for gi in order[:target_val_groups]:
            for d in group_list[int(gi)]:
                val_doc_set.add(d)

        is_val = np.array([int(d) in val_doc_set for d in self.chunks_doc], dtype=np.bool_)
        val_chunks = np.nonzero(is_val)[0]
        train_chunks = np.nonzero(~is_val)[0]

        if len(val_chunks) == 0 or len(train_chunks) == 0:
            raise RuntimeError(
                f'Document-level split produced empty partition: train={len(train_chunks)}, val={len(val_chunks)}'
            )
        if max_val_chunks and len(val_chunks) > max_val_chunks:
            val_chunks = s_rng.permutation(val_chunks)[:max_val_chunks]

        verify_split_isolation(self, train_chunks, val_chunks)
        return train_chunks, val_chunks

    def iter_prefetched(self, perm, batch_size, topic_keep_prob=0.55, topic_mode='causal_left',
                        epoch=1, skip_steps=0, base_seed=1000):
        q = queue.Queue(maxsize=8)
        stop_evt = threading.Event()

        def producer():
            try:
                local_idx = 0
                for start in range(0, len(perm) - batch_size + 1, batch_size):
                    if stop_evt.is_set():
                        break
                    bseed = derive_batch_seed(base_seed, epoch, skip_steps + local_idx)
                    batch = self.make_batch(
                        perm[start:start + batch_size],
                        topic_keep_prob=topic_keep_prob,
                        topic_mode=topic_mode,
                        batch_seed=bseed,
                    )
                    q.put(batch)
                    local_idx += 1
            finally:
                q.put(None)

        th = threading.Thread(target=producer, daemon=True)
        th.start()
        try:
            while True:
                item = q.get()
                if item is None:
                    break
                yield item
        finally:
            stop_evt.set()
            while not q.empty():
                try:
                    q.get_nowait()
                except queue.Empty:
                    break
            th.join(timeout=2.0)

    def make_batch(self, chunk_indices, topic_keep_prob=0.55, topic_mode='causal_left', batch_seed=None):
        """
        topic_mode:
          - 'causal_left' (по умолчанию, M1): темы извлекаются ТОЛЬКО из прошлого документа [max(ds, pos-96), pos),
            без заглядывания в будущее!
          - 'bidirectional': допускает левый и правый контекст (для сценария редактирования в середине текста).
        """
        B = len(chunk_indices)
        T = self.seq_len
        x_arr = np.zeros((B, T), dtype=np.int64)
        y_arr = np.zeros((B, T), dtype=np.int64)
        topic_arr = np.zeros((B, self.max_topic), dtype=np.int64)
        topic_mask = np.zeros(B, dtype=np.bool_)

        tokens = self.tokens
        doc_starts = self.doc_starts
        content_mask = self.content_mask
        rng = np.random.default_rng(int(batch_seed)) if batch_seed is not None else self.rng
        keep_draws = rng.random(B)
        allow_right = (topic_mode == 'bidirectional')

        for bi, ci in enumerate(chunk_indices):
            d = int(self.chunks_doc[ci])
            pos = int(self.chunks_pos[ci])
            clen = int(self.chunks_len[ci])
            seg = tokens[pos:pos + clen]
            L = clen - 1
            x_arr[bi, :L] = seg[:L]
            y_arr[bi, :L] = seg[1:clen]

            if keep_draws[bi] < topic_keep_prob:
                ds = int(doc_starts[d])
                de = int(doc_starts[d + 1])
                before_len = pos - ds
                after_len = (de - (pos + clen)) if allow_right else 0
                if before_len >= 6 or (allow_right and after_len >= 6):
                    picked = []
                    seen = set()
                    max_t = self.max_topic
                    ranges = []
                    if before_len > 0:
                        ranges.append((max(ds, pos - 96), pos))
                    if allow_right and after_len > 0:
                        ranges.append((pos + clen, min(de, pos + clen + 96)))
                    if len(ranges) == 2 and rng.random() < 0.5:
                        ranges.reverse()
                    for r0, r1 in ranges:
                        span = r1 - r0
                        if span <= 0:
                            continue
                        offset = int(rng.integers(0, span))
                        for k in range(span):
                            idx_t = r0 + ((offset + k) % span)
                            tok_id = int(tokens[idx_t])
                            if content_mask[tok_id] and tok_id not in seen:
                                seen.add(tok_id)
                                picked.append(tok_id)
                                if len(picked) >= max_t:
                                    break
                        if len(picked) >= max_t:
                            break
                    if len(picked) >= 2:
                        topic_arr[bi, :len(picked)] = picked
                        topic_mask[bi] = True

        return x_arr, y_arr, topic_arr, topic_mask


def verify_split_isolation(sampler, train_chunks, val_chunks):
    """Явная проверка M1: непустые train/val и строго 0 общих документов."""
    if len(train_chunks) == 0 or len(val_chunks) == 0:
        raise AssertionError(f'Empty split detected: train={len(train_chunks)}, val={len(val_chunks)}')
    train_docs = set(int(d) for d in sampler.chunks_doc[train_chunks].tolist())
    val_docs = set(int(d) for d in sampler.chunks_doc[val_chunks].tolist())
    overlap = train_docs.intersection(val_docs)
    if overlap:
        raise AssertionError(f'Document leakage between train and val: {len(overlap)} shared docs')
    return {'train_docs': len(train_docs), 'val_docs': len(val_docs), 'doc_overlap': 0}


def build_fixed_val_batches(sampler, val_chunks, batch_size=128, max_steps=48,
                            topic_keep_prob=0.55, topic_mode='causal_left', eval_seed=202601):
    """
    Предвычисляет детерминированные валидационные батчи с фиксированными темами (M1 + M3),
    чтобы сравнение raw и EMA всегда шло на идентичных входах и без заглядывания в будущее.
    """
    batches = []
    step_idx = 0
    for start in range(0, len(val_chunks), batch_size):
        b_idx = val_chunks[start:start + batch_size]
        if len(b_idx) < 16 and len(batches) > 0:
            break
        bseed = derive_batch_seed(eval_seed, 0, step_idx)
        x_np, y_np, t_np, tm_np = sampler.make_batch(
            b_idx,
            topic_keep_prob=topic_keep_prob,
            topic_mode=topic_mode,
            batch_seed=bseed,
        )
        batches.append((x_np, y_np, t_np, tm_np))
        step_idx += 1
        if step_idx >= max_steps:
            break
    return batches


class ChunkBatchDataset(Dataset):
    """Dataset на уровне готовых батчей для multiprocessing DataLoader с детерминированным resume-seed (M2)."""

    def __init__(self, tokens, doc_starts, doc_langs, content_mask, perm, batch_size,
                 seq_len=SEQ_LEN, max_topic=8, topic_keep_prob=0.55, topic_mode='causal_left',
                 epoch=1, skip_steps=0, seed=1000):
        self.tokens = tokens
        self.doc_starts = doc_starts
        self.doc_langs = doc_langs
        self.content_mask = content_mask
        self.perm = perm
        self.batch_size = batch_size
        self.seq_len = seq_len
        self.max_topic = max_topic
        self.topic_keep_prob = topic_keep_prob
        self.topic_mode = topic_mode
        self.epoch = int(epoch)
        self.skip_steps = int(skip_steps)
        self.base_seed = int(seed)
        self.n_batches = len(perm) // batch_size
        self._sampler = None

    def _get_sampler(self):
        if self._sampler is None:
            self._sampler = DocumentChunkSampler(
                self.tokens, self.doc_starts, self.doc_langs, self.content_mask,
                seq_len=self.seq_len, max_topic=self.max_topic, seed=self.base_seed,
            )
        return self._sampler

    def __len__(self):
        return self.n_batches

    def __getitem__(self, batch_idx):
        s = self._get_sampler()
        start = batch_idx * self.batch_size
        global_batch_idx = self.skip_steps + int(batch_idx)
        bseed = derive_batch_seed(self.base_seed, self.epoch, global_batch_idx)
        x_np, y_np, t_np, tm_np = s.make_batch(
            self.perm[start:start + self.batch_size],
            topic_keep_prob=self.topic_keep_prob,
            topic_mode=self.topic_mode,
            batch_seed=bseed,
        )
        return (
            torch.from_numpy(x_np),
            torch.from_numpy(y_np),
            torch.from_numpy(t_np),
            torch.from_numpy(tm_np),
        )


def compute_dual_loss(model, q_flat, y_flat, valid_mask, proposal_cdf, log_q_prob,
                      p1_gpu, p2_gpu, p3_gpu, p4_gpu, k_global=2048, generator=None):
    """
    Двойная функция потерь:
      1. Unbiased Log-Q Importance-Sampled Softmax по всему словарю 60k (Next-Word LM)
      2. Hard Prefix + Morph Contrastive CE по 32 конкурентам (p1/p2/p3/p4-p5)
    """
    q = q_flat[valid_mask]  # [N, D] (fp16 under autocast)
    y = y_flat[valid_mask]  # [N]
    N = q.shape[0]
    if N == 0:
        zero = q_flat.sum() * 0.0
        return zero, zero, zero

    emb_w = model.get_emb_weight().to(q.dtype)
    bias = model.vocab_bias.float()

    # Позитивные логиты (dot в fp16 -> логит в fp32 для точного CE)
    e_pos = F.embedding(y, emb_w)  # [N, D]
    pos_logits = (q * e_pos).sum(dim=-1, dtype=torch.float32) + bias[y]  # [N]

    # --- 1. Unbiased Global Sampled Softmax ---
    u = torch.rand(k_global, device=q.device, generator=generator)
    neg_ids = torch.searchsorted(proposal_cdf, u).clamp(SPECIAL_COUNT, model.vocab_size - 1)  # [K]
    e_gneg = F.embedding(neg_ids, emb_w)  # [K, D]
    gneg_logits = torch.matmul(q, e_gneg.t()).float() + bias[neg_ids].unsqueeze(0)  # [N, K]
    # Log-Q коррекция: s(n_k) - log(K * q(n_k))
    gneg_adj = gneg_logits - (log_q_prob[neg_ids] + math.log(k_global)).unsqueeze(0)
    # Маскируем случайное совпадение негатива с правильным словом y
    same_mask = neg_ids.unsqueeze(0) == y.unsqueeze(1)
    gneg_adj = gneg_adj.masked_fill(same_mask, -1e9)

    global_all = torch.cat([pos_logits.unsqueeze(1), gneg_adj], dim=1)  # [N, 1 + K]
    loss_global = F.cross_entropy(global_all, torch.zeros(N, dtype=torch.long, device=q.device))

    # --- 2. Hard Prefix + Morph Negative Cross-Entropy (только для реальных слов >= SPECIAL_COUNT) ---
    word_mask = y >= SPECIAL_COUNT
    if word_mask.any():
        qw = q[word_mask]  # [Nw, D]
        yw = y[word_mask]  # [Nw]
        pos_w = pos_logits[word_mask]  # [Nw]
        Nw = yw.shape[0]

        # Берём 6 из p1 (32), 10 из p2 (32), 8 из p3 (16), 8 из p4/p5 (16) -> 32 жёстких конкурента
        r1 = torch.randint(0, 32, (Nw, 6), device=q.device, generator=generator)
        r2 = torch.randint(0, 32, (Nw, 10), device=q.device, generator=generator)
        r3 = torch.randint(0, 16, (Nw, 8), device=q.device, generator=generator)
        r4 = torch.randint(0, 16, (Nw, 8), device=q.device, generator=generator)
        n1 = torch.gather(p1_gpu[yw], 1, r1)
        n2 = torch.gather(p2_gpu[yw], 1, r2)
        n3 = torch.gather(p3_gpu[yw], 1, r3)
        n4 = torch.gather(p4_gpu[yw], 1, r4)
        pneg_ids = torch.cat([n1, n2, n3, n4], dim=1)  # [Nw, 32]

        e_pneg = F.embedding(pneg_ids, emb_w)  # [Nw, 32, D]
        pneg_logits = torch.bmm(e_pneg, qw.unsqueeze(-1)).squeeze(-1).float() + bias[pneg_ids]  # [Nw, 32]
        pneg_logits = pneg_logits.masked_fill(pneg_ids == yw.unsqueeze(1), -1e9)

        prefix_all = torch.cat([pos_w.unsqueeze(1), pneg_logits], dim=1)  # [Nw, 33]
        loss_prefix = F.cross_entropy(
            prefix_all, torch.zeros(Nw, dtype=torch.long, device=q.device), label_smoothing=0.01
        )
    else:
        loss_prefix = loss_global.detach() * 0.0

    total = 0.55 * loss_global + 0.45 * loss_prefix
    return total, loss_global, loss_prefix


@torch.no_grad()
def evaluate_model(model, sampler, val_chunks, proposal_cdf, log_q_prob, p1_gpu, p2_gpu, p3_gpu, p4_gpu,
                   cos, sin, full_mask, device, batch_size=128, k_global=512,
                   fixed_val_batches=None, p2_exact_counts_gpu=None, eval_seed=202601):
    """
    Детерминированная причинная оценка (M1 + M3):
      - использует фиксированные валидационные батчи (`fixed_val_batches`, causal_left) и фиксированный генератор негативов;
      - раздельно отчитывается по точным (>=12 конкурентов) и резервным (<12) группам p2.
    """
    model.eval()
    g_sum = 0.0
    p_sum = 0.0
    top1_p2_hits = 0
    top1_p2_total = 0
    exact_p2_hits = 0
    exact_p2_total = 0
    fb_p2_hits = 0
    fb_p2_total = 0
    steps = 0

    batches = fixed_val_batches if fixed_val_batches is not None else build_fixed_val_batches(
        sampler, val_chunks, batch_size=batch_size, max_steps=48, topic_mode='causal_left', eval_seed=eval_seed
    )
    eval_gen = torch.Generator(device=device)
    eval_gen.manual_seed(int(eval_seed))

    for x_np, y_np, t_np, tm_np in batches:
        x = torch.from_numpy(x_np).to(device, non_blocking=True)
        y = torch.from_numpy(y_np).to(device, non_blocking=True)
        t = torch.from_numpy(t_np).to(device, non_blocking=True)
        tm = torch.from_numpy(tm_np).to(device, non_blocking=True)

        with torch.amp.autocast('cuda', dtype=torch.float16, enabled=(device.type == 'cuda')):
            q = model.forward_queries(x, t, tm, cos, sin, full_mask)
            q_flat = q.reshape(-1, model.dim)
            y_flat = y.reshape(-1)
            vmask = (y_flat != TOKEN_PAD) & (y_flat != TOKEN_UNK) & (y_flat != TOKEN_BOS)
            _, lg, lp = compute_dual_loss(
                model, q_flat, y_flat, vmask, proposal_cdf, log_q_prob,
                p1_gpu, p2_gpu, p3_gpu, p4_gpu, k_global=k_global, generator=eval_gen
            )

            # Точность Top-1 среди топ-12 конкурентов на тот же 2-буквенный префикс (раздельно exact vs fallback)
            wmask = vmask & (y_flat >= SPECIAL_COUNT)
            if wmask.any():
                qw = q_flat[wmask]
                yw = y_flat[wmask]
                emb_w = model.get_emb_weight().to(qw.dtype)
                pos_l = (qw * F.embedding(yw, emb_w)).sum(dim=-1, dtype=torch.float32) + model.vocab_bias[yw].float()
                cand_neg = p2_gpu[yw, :12]  # топ-12 конкурентов на те же 2 буквы
                neg_l = torch.bmm(F.embedding(cand_neg, emb_w), qw.unsqueeze(-1)).squeeze(-1).float() + model.vocab_bias[cand_neg].float()
                wins = (pos_l.unsqueeze(1) > neg_l).all(dim=1)
                top1_p2_hits += int(wins.sum().item())
                top1_p2_total += int(yw.shape[0])
                if p2_exact_counts_gpu is not None:
                    is_exact = p2_exact_counts_gpu[yw] >= 12
                    is_fb = ~is_exact
                    exact_p2_hits += int((wins & is_exact).sum().item())
                    exact_p2_total += int(is_exact.sum().item())
                    fb_p2_hits += int((wins & is_fb).sum().item())
                    fb_p2_total += int(is_fb.sum().item())

        g_sum += float(lg.item())
        p_sum += float(lp.item())
        steps += 1

    model.train()
    return {
        'val_global': g_sum / max(1, steps),
        'val_prefix': p_sum / max(1, steps),
        'val_p2_top1': 100.0 * top1_p2_hits / max(1, top1_p2_total),
        'val_p2_exact_top1': 100.0 * exact_p2_hits / max(1, exact_p2_total) if exact_p2_total > 0 else 0.0,
        'val_p2_fallback_top1': 100.0 * fb_p2_hits / max(1, fb_p2_total) if fb_p2_total > 0 else 0.0,
        'val_p2_fallback_ratio': 100.0 * fb_p2_total / max(1, top1_p2_total),
        'val_causal_topic_only': True,
    }


# ==============================================================================
# Экспорт в бинарный формат T9NL v1 (data/neural_lm.bin.gz)
# ==============================================================================

def quantize_matrix_int8_per_row(tensor):
    arr = tensor.detach().cpu().float().numpy()
    assert arr.ndim == 2
    max_abs = np.max(np.abs(arr), axis=1)
    scales = np.where(max_abs > 1e-8, max_abs / 127.0, 1e-8).astype(np.float32)
    q = np.clip(np.rint(arr / scales[:, None]), -127, 127).astype(np.int8)
    raw = scales.tobytes() + q.tobytes()
    pad = (-len(q.tobytes())) & 3
    if pad:
        raw += b'\x00' * pad
    return raw


def pack_f32_vec(tensor):
    return tensor.detach().cpu().float().numpy().astype('<f4').tobytes()


def export_neural_lm(model, words, ru_count, en_count, out_path, parity_out=None):
    model.eval()
    vocab_size = len(words)
    assert vocab_size == model.vocab_size

    words_bytes = '\n'.join(words).encode('utf-8')
    words_byte_len = len(words_bytes)
    words_padded_len = (words_byte_len + 3) & ~3
    words_pad = b'\x00' * (words_padded_len - words_byte_len)

    # Эмбеддинги E (per-row int8)
    emb_np = model.emb.weight.detach().cpu().float().numpy()
    emb_max = np.max(np.abs(emb_np), axis=1)
    emb_scales = np.where(emb_max > 1e-8, emb_max / 127.0, 1e-8).astype('<f4')
    emb_q = np.clip(np.rint(emb_np / emb_scales[:, None]), -127, 127).astype(np.int8)

    # Проверка потерь от квантизации эмбеддингов
    emb_rec = emb_q.astype(np.float32) * emb_scales[:, None]
    sample_idx = np.linspace(SPECIAL_COUNT, vocab_size - 1, 2000, dtype=np.int64)
    a = emb_np[sample_idx]
    b = emb_rec[sample_idx]
    cos_sim = np.sum(a * b, axis=1) / (np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1) + 1e-12)
    print(f'[quant] Embedding fp32->int8 mean cosine={float(np.mean(cos_sim)):.6f} (min={float(np.min(cos_sim)):.5f})', flush=True)

    # Vocab bias (int16 + float32 scale)
    bias_np = model.vocab_bias.detach().cpu().float().numpy()
    bias_max = float(np.max(np.abs(bias_np)))
    bias_scale = max(1e-8, bias_max / 32767.0)
    bias_q = np.clip(np.rint(bias_np / bias_scale), -32767, 32767).astype('<i2')
    bias_bytes = struct.pack('<f', bias_scale) + bias_q.tobytes()
    bias_pad = (-len(bias_q.tobytes())) & 3
    if bias_pad:
        bias_bytes += b'\x00' * bias_pad

    # Плотное ядро Transformer + Topic branch (порядок строго соответствует 04c_neural_reranker.js!)
    dense_chunks = []
    dense_chunks.append(quantize_matrix_int8_per_row(model.w_in.weight))
    dense_chunks.append(pack_f32_vec(model.w_in.bias))
    dense_chunks.append(pack_f32_vec(model.norm_in.weight))

    for layer in model.layers:
        dense_chunks.append(pack_f32_vec(layer.ln1.weight))
        dense_chunks.append(quantize_matrix_int8_per_row(layer.wq.weight))
        dense_chunks.append(quantize_matrix_int8_per_row(layer.wk.weight))
        dense_chunks.append(quantize_matrix_int8_per_row(layer.wv.weight))
        dense_chunks.append(quantize_matrix_int8_per_row(layer.wo.weight))
        dense_chunks.append(pack_f32_vec(layer.ln2.weight))
        dense_chunks.append(quantize_matrix_int8_per_row(layer.w1.weight))
        dense_chunks.append(pack_f32_vec(layer.w1.bias))
        dense_chunks.append(quantize_matrix_int8_per_row(layer.w2.weight))
        dense_chunks.append(pack_f32_vec(layer.w2.bias))

    dense_chunks.append(pack_f32_vec(model.ln_seq.weight))
    dense_chunks.append(pack_f32_vec(model.ln_topic.weight))
    dense_chunks.append(quantize_matrix_int8_per_row(model.wt1.weight))
    dense_chunks.append(pack_f32_vec(model.wt1.bias))
    dense_chunks.append(quantize_matrix_int8_per_row(model.wt2.weight))
    dense_chunks.append(pack_f32_vec(model.wt2.bias))
    dense_chunks.append(quantize_matrix_int8_per_row(model.wg.weight))
    dense_chunks.append(pack_f32_vec(model.wg.bias))
    dense_chunks.append(pack_f32_vec(model.ln_out.weight))
    dense_chunks.append(quantize_matrix_int8_per_row(model.w_out.weight))
    dense_chunks.append(pack_f32_vec(model.w_out.bias))

    dense_bytes = b''.join(dense_chunks)
    dense_byte_len = len(dense_bytes)

    header = struct.pack(
        '<4sHHHHHHiiiiiiif',
        MAGIC,
        VERSION,
        model.dim,
        model.ffn_dim,
        model.num_layers,
        model.num_heads,
        model.topic_hidden_dim,
        vocab_size,
        SPECIAL_COUNT,
        ru_count,
        en_count,
        words_byte_len,
        words_padded_len,
        dense_byte_len,
        float(model.logit_scale),
    )
    assert len(header) == 48

    raw_blob = b''.join([
        header,
        words_bytes,
        words_pad,
        emb_scales.tobytes(),
        bias_bytes,
        emb_q.tobytes(),
        dense_bytes,
    ])

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    tmp_out = out_path + '.tmp'
    with gzip.GzipFile(tmp_out, 'wb', compresslevel=9, mtime=0) as gz:
        gz.write(raw_blob)
    os.replace(tmp_out, out_path)

    gz_size = os.path.getsize(out_path)
    out_sha256 = _sha256_file(out_path)
    manifest_out = out_path + '.manifest.json'
    with open(manifest_out + '.tmp', 'w', encoding='utf-8') as mf:
        json.dump(
            {
                'protocol_version': PROTOCOL_VERSION,
                'out_file': os.path.basename(out_path),
                'gz_bytes': gz_size,
                'raw_bytes': len(raw_blob),
                'gz_sha256': out_sha256,
                'vocab_size': vocab_size,
                'vocab_order_sha256': compute_vocab_order_hash(words),
                'ru_count': ru_count,
                'en_count': en_count,
                'dim': model.dim,
                'ffn_dim': model.ffn_dim,
                'num_layers': model.num_layers,
                'num_heads': model.num_heads,
                'topic_hidden_dim': model.topic_hidden_dim,
            },
            mf,
            ensure_ascii=False,
            indent=2,
        )
    os.replace(manifest_out + '.tmp', manifest_out)
    print(
        f'[export] Saved {out_path}: raw={len(raw_blob) / 1e6:.2f} MB, '
        f'gz={gz_size / 1e6:.2f} MB (dense={dense_byte_len / 1e3:.1f} KB, '
        f'vocab={vocab_size:,}, sha256={out_sha256[:12]})',
        flush=True,
    )

    if parity_out:
        export_parity_probe(model, words, ru_count, parity_out)


@torch.no_grad()
def atomic_torch_save(obj, dest_path):
    """Атомарное сохранение чекпоинта (безопасно для Google Drive FUSE)."""
    os.makedirs(os.path.dirname(os.path.abspath(dest_path)), exist_ok=True)
    tmp_path = dest_path + '.tmp'
    torch.save(obj, tmp_path)
    os.replace(tmp_path, dest_path)


def _lookup_probe_id(word, ru_map, en_map):
    if not word:
        return TOKEN_UNK
    c0 = word[0]
    if 'а' <= c0 <= 'я' or c0 == 'ё':
        return ru_map.get(fold_ru(word), TOKEN_UNK)
    if 'a' <= c0 <= 'z':
        return en_map.get(word, TOKEN_UNK)
    return TOKEN_UNK


@torch.no_grad()
def export_parity_probe(model, words, ru_count, parity_out):
    """Сохраняет эталонный fp32-вектор выходов PyTorch для сверки с JS 04c_neural_reranker.js."""
    device = next(model.parameters()).device
    ru_map = {words[i]: i for i in range(SPECIAL_COUNT, SPECIAL_COUNT + ru_count)}
    en_map = {words[i]: i for i in range(SPECIAL_COUNT + ru_count, len(words))}

    probes = [
        {
            'lang': 'ru',
            'ctx': ['отправить', 'подробный'],
            'topic': ['офис', 'проект', 'работа', 'задача'],
            'cands': ['отчет', 'отдел', 'ответ', 'открыть'],
        },
        {
            'lang': 'en',
            'ctx': ['pay', 'the'],
            'topic': ['bank', 'payment', 'client', 'account'],
            'cands': ['invoice', 'income', 'investment', 'information'],
        },
        {
            'lang': 'ru',
            'ctx': ['оплатить', 'новой', 'банковской'],
            'topic': [],
            'cands': ['картой', 'карта', 'каждый', 'кабинет'],
        },
        {
            'lang': 'ru',
            'ctx': ['настроил', 'docker', 'и', 'открыл'],
            'topic': ['сервер', 'проект', 'code', 'api'],
            'cands': ['проект', 'порт', 'привет', 'проблема'],
        },
    ]

    results = []
    for pr in probes:
        wmap = ru_map if pr['lang'] == 'ru' else en_map
        ids = [_lookup_probe_id(w, ru_map, en_map) for w in pr['ctx']]
        x = torch.tensor([ids], dtype=torch.long, device=device)
        tids = [
            tid for w in pr['topic']
            for tid in (_lookup_probe_id(w, ru_map, en_map),)
            if tid >= SPECIAL_COUNT
        ]
        if tids:
            t_tensor = torch.tensor([tids], dtype=torch.long, device=device)
            tm = torch.tensor([True], dtype=torch.bool, device=device)
        else:
            t_tensor = torch.zeros((1, 1), dtype=torch.long, device=device)
            tm = torch.tensor([False], dtype=torch.bool, device=device)

        T = len(ids)
        cos, sin = precompute_rope(T, HEAD_DIM, device)
        mask = build_banded_causal_mask(T, MAX_ATTN_WINDOW, device)
        q = model.forward_queries(x, t_tensor, tm, cos, sin, mask)[0, -1]  # [D]
        c_scores = {}
        for cw in pr['cands']:
            cid = wmap.get(cw)
            if cid is not None:
                sc = float(torch.dot(q, model.emb.weight[cid]).item() + model.vocab_bias[cid].item())
                c_scores[cw] = round(sc, 5)
        results.append({
            'lang': pr['lang'],
            'ctx': pr['ctx'],
            'topic': pr['topic'],
            'ids': ids,
            'scores': c_scores,
        })
        print(f'  [probe {pr["lang"]}] {pr["ctx"]} -> {c_scores}', flush=True)

    os.makedirs(os.path.dirname(os.path.abspath(parity_out)), exist_ok=True)
    with open(parity_out, 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False, indent=2)


def _save_training_ckpt(ckpt_dir, model, ema, optimizer, scaler, epoch, epoch_step, global_step,
                        qat_enabled, best_val_p2, arch_meta, inputs_manifest_hash='', vocab_order_hash=''):
    ckpt_path = os.path.join(ckpt_dir, 'last_ckpt.pt')
    payload = {
        'protocol_version': PROTOCOL_VERSION,
        'inputs_manifest_hash': inputs_manifest_hash,
        'vocab_order_sha256': vocab_order_hash,
        'arch': arch_meta,
        'state_dict': {k: v.detach().cpu().clone() for k, v in model.state_dict().items()},
        'ema_state': ema.state_dict() if ema is not None else None,
        'optimizer': optimizer.state_dict(),
        'scaler': scaler.state_dict(),
        'epoch': epoch,
        'epoch_step': epoch_step,
        'global_step': global_step,
        'qat_enabled': bool(qat_enabled),
        'best_val_p2': float(best_val_p2),
        'torch_rng': torch.get_rng_state(),
        'cuda_rng': torch.cuda.get_rng_state_all() if torch.cuda.is_available() else None,
    }
    atomic_torch_save(payload, ckpt_path)
    print(
        f'  [ckpt] Saved {ckpt_path} (ep={epoch}, ep_step={epoch_step}, step={global_step:,}, best={best_val_p2:.2f}%)',
        flush=True,
    )


def main():
    default_workers = 0 if os.name == 'nt' else 2
    parser = argparse.ArgumentParser(description='Train and export RU/EN T9 Neural Reranker v2 (T9NL v1)')
    parser.add_argument('--root-dir', type=str, default=ROOT, help='Project root containing scripts/ for decontam')
    parser.add_argument('--data-dir', type=str, default=DATA_DIR, help='Directory with dictionaries')
    parser.add_argument('--corpus-dir', type=str, default=CORPUS_DIR, help='Directory for downloaded parquet shards')
    parser.add_argument('--cache-dir', type=str, default=CACHE_DIR, help='Directory for vocab.json & corpus_packed.npz')
    parser.add_argument('--ckpt-dir', type=str, default='', help='Directory for last_ckpt.pt & best_model.pt (default: cache-dir)')
    parser.add_argument('--epochs', type=int, default=4, help='Number of training epochs (default: 4)')
    parser.add_argument('--batch-size', type=int, default=256, help='Batch size (default: 256)')
    parser.add_argument('--lr', type=float, default=3e-3, help='Peak learning rate (default: 3e-3)')
    parser.add_argument('--corpus-scale', type=float, default=1.0, help='Scale factor for corpus token budgets')
    parser.add_argument('--k-global', type=int, default=2048, help='Sampled Softmax global negatives (default: 2048)')
    parser.add_argument('--num-layers', type=int, default=NUM_LAYERS, help=f'Transformer layers (default: {NUM_LAYERS})')
    parser.add_argument('--ffn-dim', type=int, default=FFN_DIM, help=f'FFN hidden dim (default: {FFN_DIM})')
    parser.add_argument('--topic-hidden-dim', type=int, default=TOPIC_HIDDEN_DIM, help=f'Topic hidden dim (default: {TOPIC_HIDDEN_DIM})')
    parser.add_argument('--ema-decay', type=float, default=0.999, help='EMA decay (0 to disable, default: 0.999)')
    parser.add_argument('--num-workers', type=int, default=default_workers, help=f'DataLoader workers (default: {default_workers})')
    parser.add_argument('--save-every', type=int, default=1000, help='Save last_ckpt.pt every N steps (default: 1000)')
    parser.add_argument('--eval-every', type=int, default=2000, help='Evaluate on val every N steps (default: 2000)')
    parser.add_argument('--resume', action='store_true', help='Resume training from ckpt-dir/last_ckpt.pt')
    parser.add_argument('--rebuild-cache', action='store_true', help='Force rebuild corpus cache ignoring existing cache')
    parser.add_argument('--topic-mode', type=str, default='causal_left', choices=['causal_left', 'bidirectional'], help='Topic extraction mode during training (eval is always causal_left)')
    parser.add_argument('--prepare-only', action='store_true', help='Download/tokenize corpus and exit')
    parser.add_argument('--export-only', action='store_true', help='Export best_model.pt (or last_ckpt.pt) and exit')
    parser.add_argument('--max-steps', type=int, default=0, help='Optional cap on optimizer steps (0 = full epochs)')
    parser.add_argument('--parity-out', type=str, default='', help='Optional JSON path for PyTorch/JS parity check')
    parser.add_argument('--out', type=str, default=OUT_PATH, help='Output .bin.gz path')
    args = parser.parse_args()

    if not HAS_TORCH and not args.prepare_only:
        raise RuntimeError('PyTorch is required for training/export (only --prepare-only and protocol checks work without torch)')

    ckpt_dir = args.ckpt_dir or args.cache_dir
    os.makedirs(ckpt_dir, exist_ok=True)

    t_start = time.time()
    if HAS_TORCH:
        torch.manual_seed(42)
    np.random.seed(42)
    random.seed(42)

    device = torch.device('cuda' if torch.cuda.is_available() else 'cpu') if HAS_TORCH else None
    if HAS_TORCH and device.type == 'cuda':
        props = torch.cuda.get_device_properties(0)
        print(f'[GPU] Using {props.name} ({props.total_memory / 1e9:.2f} GB VRAM, CUDA {torch.version.cuda})', flush=True)
        torch.backends.cudnn.benchmark = True
    elif HAS_TORCH:
        print('[WARN] CUDA not available, falling back to CPU!', flush=True)

    _, expected_manifest_hash = compute_training_inputs_manifest(
        root_dir=args.root_dir, data_dir=args.data_dir, corpus_scale=args.corpus_scale
    )
    ru_dict, en_dict, priority_ru, priority_en = load_reference_dictionaries(data_dir=args.data_dir)
    words, ru_count, en_count, token_freq, tokens, doc_starts, doc_langs = build_vocab_and_corpus(
        ru_dict, en_dict, priority_ru, priority_en, scale=args.corpus_scale,
        root_dir=args.root_dir, data_dir=args.data_dir, corpus_dir=args.corpus_dir,
        cache_dir=args.cache_dir, rebuild_cache=args.rebuild_cache,
    )
    vocab_order_hash = compute_vocab_order_hash(words)
    if args.prepare_only:
        print(f'[done] Corpus preparation complete in {(time.time() - t_start) / 60.0:.1f} min -> {args.cache_dir}', flush=True)
        return

    vocab_size = len(words)
    arch_meta = {
        'vocab_size': vocab_size,
        'dim': DIM,
        'ffn_dim': args.ffn_dim,
        'num_layers': args.num_layers,
        'num_heads': NUM_HEADS,
        'topic_hidden_dim': args.topic_hidden_dim,
    }

    model = T9NeuralReranker(
        vocab_size=vocab_size,
        dim=DIM,
        ffn_dim=args.ffn_dim,
        num_layers=args.num_layers,
        num_heads=NUM_HEADS,
        topic_hidden_dim=args.topic_hidden_dim,
    ).to(device)

    best_ckpt_path = os.path.join(ckpt_dir, 'best_model.pt')
    last_ckpt_path = os.path.join(ckpt_dir, 'last_ckpt.pt')

    if args.export_only:
        src_ckpt = best_ckpt_path if os.path.exists(best_ckpt_path) else last_ckpt_path
        if not os.path.exists(src_ckpt):
            raise FileNotFoundError(f'No checkpoint found in {ckpt_dir} (expected best_model.pt or last_ckpt.pt)')
        print(f'[export-only] Loading checkpoint {src_ckpt}', flush=True)
        data = torch.load(src_ckpt, map_location=device, weights_only=False)
        validate_checkpoint_manifest(data, arch_meta, expected_manifest_hash, vocab_order_hash)
        model.load_state_dict(data['state_dict'])
        model.set_qat(False)
        export_neural_lm(model, words, ru_count, en_count, args.out, parity_out=args.parity_out or None)
        print(f'[done] Export-only finished in {(time.time() - t_start):.1f}s', flush=True)
        return

    p1_tab, p2_tab, p3_tab, p4_tab, p2_exact_counts = build_hard_prefix_tables(words, ru_count, token_freq)
    content_mask = build_content_mask(words)

    sampler = DocumentChunkSampler(tokens, doc_starts, doc_langs, content_mask, seq_len=SEQ_LEN)
    train_chunks, val_chunks = sampler.split_train_val(val_ratio=0.015)
    split_info = verify_split_isolation(sampler, train_chunks, val_chunks)
    fixed_val_batches = build_fixed_val_batches(
        sampler, val_chunks, batch_size=args.batch_size, max_steps=48, topic_mode='causal_left', eval_seed=202601
    )
    print(
        f'[data] Document-isolated split: train={len(train_chunks):,} chunks ({split_info["train_docs"]:,} docs), '
        f'val={len(val_chunks):,} chunks ({split_info["val_docs"]:,} docs), doc_overlap={split_info["doc_overlap"]}, '
        f'fixed_val_batches={len(fixed_val_batches)} (causal_left)',
        flush=True,
    )

    # Proposal distribution q(w) ~ freq(w)^0.75 для Unbiased Sampled Softmax
    prop = np.zeros(vocab_size, dtype=np.float64)
    prop[SPECIAL_COUNT:] = np.power(np.maximum(1.0, token_freq[SPECIAL_COUNT:]), 0.75)
    prop /= prop.sum()
    proposal_cdf = torch.from_numpy(np.cumsum(prop).astype(np.float32)).to(device)
    log_q_prob = torch.from_numpy(np.log(np.maximum(prop, 1e-12)).astype(np.float32)).to(device)

    p1_gpu = torch.from_numpy(p1_tab).long().to(device)
    p2_gpu = torch.from_numpy(p2_tab).long().to(device)
    p3_gpu = torch.from_numpy(p3_tab).long().to(device)
    p4_gpu = torch.from_numpy(p4_tab).long().to(device)
    p2_exact_counts_gpu = torch.from_numpy(p2_exact_counts).to(device)

    # Инициализируем vocab_bias логарифмом частоты слова для мгновенной сходимости!
    with torch.no_grad():
        freq_prob = np.maximum(token_freq, 1.0) / float(token_freq.sum())
        init_bias = np.log(freq_prob).astype(np.float32)
        init_bias -= float(np.mean(init_bias[SPECIAL_COUNT:]))
        model.vocab_bias.copy_(torch.from_numpy(init_bias).to(device))

    n_params = sum(p.numel() for p in model.parameters())
    print(
        f'[model] T9NeuralReranker params={n_params:,} '
        f'(dim={DIM}, layers={args.num_layers}, heads={NUM_HEADS}, ffn={args.ffn_dim}, topic={args.topic_hidden_dim})',
        flush=True,
    )

    ema = ModelEMA(model, decay=args.ema_decay) if args.ema_decay > 0.0 else None

    # Раздельные группы весов: без weight_decay на bias / RMSNorm
    decay_params = []
    nodecay_params = []
    for name, param in model.named_parameters():
        if not param.requires_grad:
            continue
        if param.ndim < 2 or 'norm' in name or 'ln' in name or 'bias' in name:
            nodecay_params.append(param)
        else:
            decay_params.append(param)

    optimizer = torch.optim.AdamW(
        [
            {'params': decay_params, 'weight_decay': 0.015},
            {'params': nodecay_params, 'weight_decay': 0.0},
        ],
        lr=args.lr,
        betas=(0.9, 0.98),
        eps=1e-8,
    )

    steps_per_epoch = max(1, len(train_chunks) // args.batch_size)
    total_steps = steps_per_epoch * args.epochs
    if args.max_steps > 0:
        total_steps = min(total_steps, args.max_steps)
    warmup_steps = max(100, int(total_steps * 0.04))
    qat_start_step = int(total_steps * 0.85)

    cos, sin = precompute_rope(SEQ_LEN, HEAD_DIM, device)
    # Предвычисляем маски окон: 9 (основная) и короткие 2..5 (чтобы модель отлично работала и на 2-словном контексте)
    mask_full = build_banded_causal_mask(SEQ_LEN, MAX_ATTN_WINDOW, device)
    short_masks = [build_banded_causal_mask(SEQ_LEN, w, device) for w in (2, 3, 4, 5)]

    scaler = torch.amp.GradScaler('cuda', enabled=(device.type == 'cuda'))
    start_epoch = 1
    start_epoch_step = 0
    global_step = 0
    best_val_p2 = -1.0
    best_state = None
    qat_active = False

    if args.resume and os.path.exists(last_ckpt_path):
        print(f'[resume] Loading {last_ckpt_path}...', flush=True)
        ckpt = torch.load(last_ckpt_path, map_location=device, weights_only=False)
        validate_checkpoint_manifest(ckpt, arch_meta, expected_manifest_hash, vocab_order_hash)
        model.load_state_dict(ckpt['state_dict'])
        if ema is not None and ckpt.get('ema_state') is not None:
            ema.load_state_dict(ckpt['ema_state'], device)
        optimizer.load_state_dict(ckpt['optimizer'])
        scaler.load_state_dict(ckpt['scaler'])
        start_epoch = int(ckpt.get('epoch', 1))
        start_epoch_step = int(ckpt.get('epoch_step', 0))
        global_step = int(ckpt.get('global_step', 0))
        qat_active = bool(ckpt.get('qat_enabled', False))
        model.set_qat(qat_active)
        best_val_p2 = float(ckpt.get('best_val_p2', -1.0))
        if 'torch_rng' in ckpt and ckpt['torch_rng'] is not None:
            torch.set_rng_state(ckpt['torch_rng'].cpu())
        if torch.cuda.is_available() and ckpt.get('cuda_rng') is not None:
            try:
                torch.cuda.set_rng_state_all([s.cpu() for s in ckpt['cuda_rng']])
            except Exception:
                pass
        if os.path.exists(best_ckpt_path):
            bckpt = torch.load(best_ckpt_path, map_location='cpu', weights_only=False)
            validate_checkpoint_manifest(bckpt, arch_meta, expected_manifest_hash, vocab_order_hash)
            best_state = bckpt.get('state_dict')
            best_val_p2 = max(best_val_p2, float(bckpt.get('val_p2_top1', -1.0)))
        print(
            f'[resume] Restored ep={start_epoch}, ep_step={start_epoch_step}, '
            f'global_step={global_step:,}/{total_steps:,}, qat={qat_active}, best={best_val_p2:.2f}%',
            flush=True,
        )

    print(
        f'\n=== Шаг 4: Обучение на {device} ({args.epochs} эп., {total_steps:,} шагов, '
        f'batch={args.batch_size}, k_global={args.k_global}, workers={args.num_workers}, '
        f'QAT с шага {qat_start_step:,}, EMA={args.ema_decay}) ===',
        flush=True,
    )

    t_train = time.time()
    val_k_global = min(args.k_global, 1024)

    def run_eval_and_save(epoch_num, ep_step_num):
        nonlocal best_val_p2, best_state
        ev_raw = evaluate_model(
            model, sampler, val_chunks, proposal_cdf, log_q_prob,
            p1_gpu, p2_gpu, p3_gpu, p4_gpu, cos, sin, mask_full, device,
            batch_size=args.batch_size, k_global=val_k_global,
            fixed_val_batches=fixed_val_batches, p2_exact_counts_gpu=p2_exact_counts_gpu,
        )
        chosen_tag = 'raw'
        chosen_ev = ev_raw
        chosen_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}

        if ema is not None:
            backup = ema.swap_in(model)
            ev_ema = evaluate_model(
                model, sampler, val_chunks, proposal_cdf, log_q_prob,
                p1_gpu, p2_gpu, p3_gpu, p4_gpu, cos, sin, mask_full, device,
                batch_size=args.batch_size, k_global=val_k_global,
                fixed_val_batches=fixed_val_batches, p2_exact_counts_gpu=p2_exact_counts_gpu,
            )
            if ev_ema['val_p2_top1'] >= ev_raw['val_p2_top1']:
                chosen_tag = 'ema'
                chosen_ev = ev_ema
                chosen_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
            ema.restore(model, backup)
            print(
                f'  [VAL step {global_step}] raw p2={ev_raw["val_p2_top1"]:.2f}% '
                f'(exact={ev_raw["val_p2_exact_top1"]:.2f}%, fb={ev_raw["val_p2_fallback_top1"]:.2f}% [{ev_raw["val_p2_fallback_ratio"]:.1f}%], '
                f'g={ev_raw["val_global"]:.4f}, p={ev_raw["val_prefix"]:.4f}) | '
                f'ema p2={ev_ema["val_p2_top1"]:.2f}% (exact={ev_ema["val_p2_exact_top1"]:.2f}%, '
                f'g={ev_ema["val_global"]:.4f}, p={ev_ema["val_prefix"]:.4f}) -> {chosen_tag}',
                flush=True,
            )
        else:
            print(
                f'  [VAL step {global_step}] global={ev_raw["val_global"]:.4f} | '
                f'prefix={ev_raw["val_prefix"]:.4f} | 2-char p2={ev_raw["val_p2_top1"]:.2f}% '
                f'(exact={ev_raw["val_p2_exact_top1"]:.2f}%, fb={ev_raw["val_p2_fallback_ratio"]:.1f}%)',
                flush=True,
            )

        if chosen_ev['val_p2_top1'] >= best_val_p2:
            best_val_p2 = chosen_ev['val_p2_top1']
            best_state = chosen_state
            atomic_torch_save(
                {
                    'protocol_version': PROTOCOL_VERSION,
                    'inputs_manifest_hash': expected_manifest_hash,
                    'vocab_order_sha256': vocab_order_hash,
                    'arch': arch_meta,
                    'state_dict': best_state,
                    'val_p2_top1': best_val_p2,
                    'val_p2_exact_top1': chosen_ev['val_p2_exact_top1'],
                    'val_p2_fallback_ratio': chosen_ev['val_p2_fallback_ratio'],
                    'val_global': chosen_ev['val_global'],
                    'val_prefix': chosen_ev['val_prefix'],
                    'source': chosen_tag,
                    'epoch': epoch_num,
                    'step': global_step,
                },
                best_ckpt_path,
            )
            print(f'  [BEST] Updated {best_ckpt_path} ({chosen_tag}, 2-char p2={best_val_p2:.2f}%)', flush=True)

    for epoch in range(start_epoch, args.epochs + 1):
        if global_step >= total_steps:
            break
        # Детерминированная перестановка по номеру эпохи для точного resume
        ep_rng = np.random.default_rng(123 + epoch)
        perm = ep_rng.permutation(train_chunks)
        skip_steps = start_epoch_step if epoch == start_epoch else 0
        if skip_steps > 0:
            skip_items = skip_steps * args.batch_size
            if skip_items >= len(perm):
                continue
            perm_remaining = perm[skip_items:]
            print(f'  [resume] Epoch {epoch}: skipping {skip_steps:,} completed batches', flush=True)
        else:
            perm_remaining = perm

        running_loss = 0.0
        running_g = 0.0
        running_p = 0.0
        log_steps = 0
        ep_step = skip_steps
        t_log = time.time()

        if args.num_workers > 0:
            ds = ChunkBatchDataset(
                tokens, doc_starts, doc_langs, content_mask,
                perm_remaining, args.batch_size,
                seq_len=SEQ_LEN, topic_keep_prob=0.55, topic_mode=args.topic_mode,
                epoch=epoch, skip_steps=skip_steps, seed=1000,
            )
            batch_iter = DataLoader(
                ds,
                batch_size=None,
                num_workers=args.num_workers,
                pin_memory=(device.type == 'cuda'),
                prefetch_factor=2,
                persistent_workers=False,
            )
        else:
            batch_iter = (
                (torch.from_numpy(x_np), torch.from_numpy(y_np), torch.from_numpy(t_np), torch.from_numpy(tm_np))
                for x_np, y_np, t_np, tm_np in sampler.iter_prefetched(
                    perm_remaining, args.batch_size, topic_keep_prob=0.55,
                    topic_mode=args.topic_mode, epoch=epoch, skip_steps=skip_steps, base_seed=1000,
                )
            )

        for x_cpu, y_cpu, t_cpu, tm_cpu in batch_iter:
            if global_step >= total_steps:
                break
            global_step += 1
            ep_step += 1

            # Включаем QAT (STE int8 на эмбеддингах и ВСЕХ nn.Linear) на последних 15% шагов
            if not qat_active and global_step >= qat_start_step:
                qat_active = True
                model.set_qat(True)
                print(f'  [QAT] Enabled per-row int8 STE on embeddings + all QATLinear layers at step {global_step:,}', flush=True)

            # Warmup + Cosine LR
            if global_step <= warmup_steps:
                lr_now = args.lr * (global_step / float(warmup_steps))
            else:
                prog = (global_step - warmup_steps) / float(max(1, total_steps - warmup_steps))
                lr_now = args.lr * (0.05 + 0.95 * 0.5 * (1.0 + math.cos(math.pi * prog)))
            for pg in optimizer.param_groups:
                pg['lr'] = lr_now

            x = x_cpu.to(device, non_blocking=True)
            y = y_cpu.to(device, non_blocking=True)
            t = t_cpu.to(device, non_blocking=True)
            tm = tm_cpu.to(device, non_blocking=True)

            # 75% полное окно (<= 9 токенов), 25% укороченный контекст (2..5 токенов)
            attn_mask = mask_full if (global_step % 4 != 0) else short_masks[(global_step // 4) % len(short_masks)]

            optimizer.zero_grad(set_to_none=True)
            with torch.amp.autocast('cuda', dtype=torch.float16, enabled=(device.type == 'cuda')):
                q = model.forward_queries(x, t, tm, cos, sin, attn_mask)
                q_flat = q.reshape(-1, model.dim)
                y_flat = y.reshape(-1)
                vmask = (y_flat != TOKEN_PAD) & (y_flat != TOKEN_UNK) & (y_flat != TOKEN_BOS)
                loss, lg, lp = compute_dual_loss(
                    model, q_flat, y_flat, vmask, proposal_cdf, log_q_prob,
                    p1_gpu, p2_gpu, p3_gpu, p4_gpu, k_global=args.k_global
                )

            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.5)
            scaler.step(optimizer)
            scaler.update()

            if ema is not None:
                ema.update(model, global_step)

            running_loss += float(loss.item())
            running_g += float(lg.item())
            running_p += float(lp.item())
            log_steps += 1

            if global_step % 500 == 0 or global_step == total_steps:
                dt = max(1e-3, time.time() - t_log)
                tok_s = (log_steps * args.batch_size * SEQ_LEN) / dt
                elapsed_m = (time.time() - t_train) / 60.0
                steps_done_session = max(1, global_step - (0 if not args.resume else 0))
                rem_steps = max(0, total_steps - global_step)
                eta_m = (rem_steps * args.batch_size * SEQ_LEN) / max(1.0, tok_s * 60.0)
                print(
                    f'  ep {epoch}/{args.epochs} step {global_step:6d}/{total_steps} | '
                    f'loss={running_loss / log_steps:.4f} (glob={running_g / log_steps:.4f}, pref={running_p / log_steps:.4f}) | '
                    f'lr={lr_now:.5f} | {tok_s:,.0f} tok/s | {elapsed_m:.1f}m (ETA {eta_m:.1f}m)',
                    flush=True,
                )
                running_loss = running_g = running_p = 0.0
                log_steps = 0
                t_log = time.time()

            if global_step % args.eval_every == 0 or global_step == total_steps:
                run_eval_and_save(epoch, ep_step)

            if args.save_every > 0 and global_step % args.save_every == 0 and global_step < total_steps:
                _save_training_ckpt(
                    ckpt_dir, model, ema, optimizer, scaler, epoch, ep_step,
                    global_step, qat_active, best_val_p2, arch_meta,
                    inputs_manifest_hash=expected_manifest_hash, vocab_order_hash=vocab_order_hash,
                )

        # Конец эпохи: всегда оцениваем (если не оценили прямо на последнем шаге) и сохраняем чекпоинт
        if global_step > 0 and global_step % args.eval_every != 0 and global_step != total_steps:
            run_eval_and_save(epoch, ep_step)
        next_epoch = epoch + 1
        _save_training_ckpt(
            ckpt_dir, model, ema, optimizer, scaler, next_epoch, 0,
            global_step, qat_active, best_val_p2, arch_meta,
            inputs_manifest_hash=expected_manifest_hash, vocab_order_hash=vocab_order_hash,
        )

    if best_state is not None:
        model.load_state_dict(best_state)
        model.to(device)
        model.set_qat(False)
        print(f'[train] Restored best checkpoint (val 2-char prefix Top-1={best_val_p2:.2f}%)', flush=True)

    print('\n=== Шаг 5: Квантизация int8 и экспорт data/neural_lm.bin.gz ===', flush=True)
    export_neural_lm(model, words, ru_count, en_count, args.out, parity_out=args.parity_out or None)
    print(f'[done] Total wall time: {(time.time() - t_start) / 60.0:.1f} min', flush=True)


if __name__ == '__main__':
    main()
