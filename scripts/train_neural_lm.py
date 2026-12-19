#!/usr/bin/env python3
"""
Обучение и экспорт локального нейронного реранкера RU/EN T9 (data/neural_lm.bin.gz, формат T9NL v1).

Архитектура:
  - 2-layer Causal Self-Attention Micro-Transformer с RoPE (base=1000.0), RMSNorm, SiLU FFN
  - Dim = 128, Heads = 4 (head_dim = 32), FFN = 256, Topic bottleneck = 64
  - Словарь ~60 000 слов (~38k RU + ~22k EN) + 5 спецтокенов (<pad>, <unk>, <bos>, <comma>, <num>)
  - Раздельные входная (W_in) и выходная (W_out) проекции + ветка тематического контекста документа с вентилем (gate)
  - Обучение на многодоменном открытом корпусе RU + EN (диалоги, работа/IT, статьи, веб)
  - Двойная функция потерь:
      1) Unbiased Log-Q Sampled Softmax по всему словарю (калиброванный Next-Word LM)
      2) Hard Prefix Negative Cross-Entropy (жёсткие конкуренты на те же 1–3 первые буквы для Т9)
  - Симметричная пер-строчная int8-квантизация + QAT (STE) + сжатие gzip -> data/neural_lm.bin.gz (~6-9.5 МБ)

Запуск:
  temp\\venv\\Scripts\\python.exe scripts/train_neural_lm.py [--epochs 3] [--max-steps 0] [--keep-temp]
"""

import argparse
import collections
import gzip
import json
import math
import os
import queue
import random
import re
import struct
import subprocess
import sys
import threading
import time

import numpy as np
import pyarrow.parquet as pq
import torch
import torch.nn as nn
import torch.nn.functional as F

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, 'data')
TEMP_DIR = os.path.join(ROOT, 'temp')
CORPUS_DIR = os.path.join(TEMP_DIR, 'neural_corpora')
CACHE_DIR = os.path.join(TEMP_DIR, 'neural_cache')
OUT_PATH = os.path.join(DATA_DIR, 'neural_lm.bin.gz')

MAGIC = b'T9NL'
VERSION = 1

DIM = 128
FFN_DIM = 256
NUM_LAYERS = 2
NUM_HEADS = 4
HEAD_DIM = DIM // NUM_HEADS
TOPIC_HIDDEN_DIM = 64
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

# Многодоменные открытые источники (Parquet на HuggingFace, без авторизации)
CORPUS_SOURCES = [
    # --- RUSSIAN ---
    {
        'name': 'ru_dialogues',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/Den4ikAI/russian_dialogues/parquet/default/train/0.parquet',
        'file': 'ru_dialogues_0.parquet',
        'kind': 'ru_dialogues',
        'token_budget': 5_500_000,
    },
    {
        'name': 'ru_grandmaster',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/Vikhrmodels/GrandMaster-PRO-MAX/parquet/default/train/0.parquet',
        'file': 'ru_grandmaster_0.parquet',
        'kind': 'grandmaster',
        'token_budget': 5_500_000,
    },
    {
        'name': 'ru_gazeta',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/IlyaGusev/gazeta/parquet/default/train/0.parquet',
        'file': 'ru_gazeta_0.parquet',
        'kind': 'gazeta',
        'token_budget': 5_000_000,
    },
    {
        'name': 'ru_c4',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/allenai/c4/parquet/ru/train/0.parquet',
        'file': 'ru_c4_0.parquet',
        'kind': 'c4',
        'token_budget': 5_500_000,
    },
    # --- MULTILINGUAL RU + EN ---
    {
        'name': 'oasst2',
        'lang': 'both',
        'url': 'https://huggingface.co/api/datasets/OpenAssistant/oasst2/parquet/default/train/0.parquet',
        'file': 'oasst2_0.parquet',
        'kind': 'oasst2',
        'token_budget': 4_000_000,
    },
    # --- ENGLISH ---
    {
        'name': 'en_dialogsum',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/knkarthick/dialogsum/parquet/default/train/0.parquet',
        'file': 'en_dialogsum_0.parquet',
        'kind': 'dialogsum',
        'token_budget': 2_500_000,  # repeat x2 for strong everyday conversational signal
        'repeat': 2,
    },
    {
        'name': 'en_ultrachat',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/HuggingFaceH4/ultrachat_200k/parquet/default/train_sft/0.parquet',
        'file': 'en_ultrachat_0.parquet',
        'kind': 'ultrachat',
        'token_budget': 6_500_000,
    },
    {
        'name': 'en_c4',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/allenai/c4/parquet/en/train/0.parquet',
        'file': 'en_c4_0.parquet',
        'kind': 'c4',
        'token_budget': 6_500_000,
    },
    {
        'name': 'en_openwebtext',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/Skylion007/openwebtext/parquet/plain_text/train/0.parquet',
        'file': 'en_openwebtext_0.parquet',
        'kind': 'openwebtext',
        'token_budget': 6_500_000,
    },
]


def download_file(url, dest, min_bytes=100_000):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest) and os.path.getsize(dest) >= min_bytes:
        print(f'  [cache] {os.path.basename(dest)} ({os.path.getsize(dest) / 1e6:.1f} MB)', flush=True)
        return True
    print(f'  [download] {os.path.basename(dest)} <- {url}', flush=True)
    tmp = dest + '.part'
    if os.path.exists(tmp):
        os.remove(tmp)
    cmd = ['curl.exe', '--noproxy', '*', '-sSL', '--fail', '--retry', '3', '--max-time', '900', '-o', tmp, url]
    res = subprocess.run(cmd, check=False)
    if res.returncode != 0 or not os.path.exists(tmp) or os.path.getsize(tmp) < min_bytes:
        if os.path.exists(tmp):
            os.remove(tmp)
        cmd2 = ['curl.exe', '-sSL', '--fail', '--retry', '2', '--max-time', '900', '-o', tmp, url]
        res = subprocess.run(cmd2, check=False)
    if res.returncode != 0 or not os.path.exists(tmp) or os.path.getsize(tmp) < min_bytes:
        if os.path.exists(tmp):
            os.remove(tmp)
        print(f'  [WARN] Failed to download {url}', flush=True)
        return False
    os.replace(tmp, dest)
    print(f'  [ok] {os.path.basename(dest)} ({os.path.getsize(dest) / 1e6:.1f} MB)', flush=True)
    return True


def fold_ru(w):
    return w.replace('ё', 'е')


def load_reference_dictionaries():
    """Загружает чистые словари расширения (ru_dict, en_dict, modern_dict, slang, ngrams/bigrams)."""
    ru_dict = {}
    en_dict = {}
    priority_ru = set()
    priority_en = set()

    with gzip.open(os.path.join(DATA_DIR, 'ru_dict.txt.gz'), 'rt', encoding='utf-8') as f:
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

    with gzip.open(os.path.join(DATA_DIR, 'en_dict.txt.gz'), 'rt', encoding='utf-8') as f:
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

    modern_path = os.path.join(DATA_DIR, 'modern_dict.json')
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

    slang_path = os.path.join(DATA_DIR, 'slang_dict.json')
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
        p = os.path.join(DATA_DIR, json_name)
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

    ngrams_bin_path = os.path.join(DATA_DIR, 'ngrams.bin.gz')
    if os.path.exists(ngrams_bin_path):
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
    else:
        ngrams_path = os.path.join(DATA_DIR, 'ngrams.txt.gz')
        if os.path.exists(ngrams_path):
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


def iter_source_documents(src):
    """Потоково извлекает пары (lang, text) документов из одного Parquet-источника."""
    path = os.path.join(CORPUS_DIR, src['file'])
    if not os.path.exists(path):
        return
    pf = pq.ParquetFile(path)
    kind = src['kind']
    repeat = int(src.get('repeat', 1))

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

        elif kind == 'dialogsum':
            for batch in pf.iter_batches(batch_size=1024, columns=['dialogue', 'summary']):
                dials = batch.column(0).to_pylist()
                sums = batch.column(1).to_pylist()
                for d, s in zip(dials, sums):
                    if not isinstance(d, str):
                        continue
                    clean_d = PERSON_TAG_RE.sub('', d)
                    doc = f'{clean_d}\n{s}' if isinstance(s, str) and s else clean_d
                    if len(doc) >= 40:
                        yield 'en', doc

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


def extract_clean_sentences(text, lang):
    """Разбивает документ на чистые списки токенов предложений (совпадает с JS-токенизатором)."""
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
    target_lang_words = 0

    for tok in raw_tokens:
        c0 = tok[0]
        if c0 in '.;:!?\n\r':
            if word_count >= 3 and target_lang_words >= max(2, int(word_count * 0.7)):
                sentences.append(cur)
            cur = []
            word_count = 0
            target_lang_words = 0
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
            if lang == 'ru':
                target_lang_words += 1
        elif 'a' <= low[0] <= 'z':
            cur.append(low)
            word_count += 1
            if lang == 'en':
                target_lang_words += 1

    if word_count >= 3 and target_lang_words >= max(2, int(word_count * 0.7)):
        sentences.append(cur)

    return sentences


BENCHMARK_WORD_RE = re.compile(r"[а-яА-ЯёЁ]+(?:-[а-яА-ЯёЁ]+)*|[a-zA-Z]+(?:[-'][a-zA-Z]+)*")


def _extract_word_5grams(words):
    grams = []
    norm = [fold_ru(w.lower()) for w in words if w and w not in (',', '<num>')]
    for i in range(len(norm) - 4):
        grams.append((norm[i], norm[i + 1], norm[i + 2], norm[i + 3], norm[i + 4]))
    return grams


def load_benchmark_5grams(root_dir=ROOT):
    """Собирает все 5-граммы из dev и holdout бенчмарков (KSR + Predict) для деконтаминации корпуса."""
    forbidden = set()
    scripts_dir = os.path.join(root_dir, 'scripts')

    # 1. Dev KSR (scripts/benchmark_ksr.js)
    dev_ksr_path = os.path.join(scripts_dir, 'benchmark_ksr.js')
    if os.path.exists(dev_ksr_path):
        with open(dev_ksr_path, 'r', encoding='utf-8') as f:
            js_text = f.read()
        for m in re.finditer(r"text\s*:\s*'([^']+)'", js_text):
            words = BENCHMARK_WORD_RE.findall(m.group(1))
            forbidden.update(_extract_word_5grams(words))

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
                    forbidden.update(_extract_word_5grams(seq + exp_words))

    # 3. Holdout KSR (scripts/holdout/ksr.json)
    holdout_ksr_path = os.path.join(scripts_dir, 'holdout', 'ksr.json')
    if os.path.exists(holdout_ksr_path):
        with open(holdout_ksr_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        for item in data.get('sentences', []):
            words = BENCHMARK_WORD_RE.findall(str(item.get('text', '')))
            forbidden.update(_extract_word_5grams(words))

    # 4. Holdout Predict (scripts/holdout/predict.json)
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
                forbidden.update(_extract_word_5grams(seq + exp_words))

    return forbidden


def filter_benchmark_contaminated_sentences(sents, forbidden_5grams):
    """Отбрасывает предложения корпуса, разделяющие >=5-грамму с dev или holdout бенчмарком."""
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


def build_vocab_and_corpus(ru_dict, en_dict, priority_ru, priority_en, scale=1.0):
    """Скачивает корпуса, строит словарь 60k и упаковывает бинарный кэш токенов и документов."""
    os.makedirs(CORPUS_DIR, exist_ok=True)
    os.makedirs(CACHE_DIR, exist_ok=True)

    vocab_cache = os.path.join(CACHE_DIR, 'vocab.json')
    corpus_cache = os.path.join(CACHE_DIR, 'corpus_packed.npz')

    if os.path.exists(vocab_cache) and os.path.exists(corpus_cache):
        print('[cache] Loading cached vocabulary and tokenized corpus...', flush=True)
        with open(vocab_cache, 'r', encoding='utf-8') as f:
            vmeta = json.load(f)
        packed = np.load(corpus_cache)
        return (
            vmeta['words'],
            vmeta['ru_count'],
            vmeta['en_count'],
            np.array(vmeta['counts'], dtype=np.float64),
            packed['tokens'],
            packed['doc_starts'],
            packed['doc_langs'],
        )

    print('\n=== Шаг 1: Загрузка открытых многодоменных корпусов RU + EN ===', flush=True)
    active_sources = []
    for src in CORPUS_SOURCES:
        dest = os.path.join(CORPUS_DIR, src['file'])
        if download_file(src['url'], dest):
            active_sources.append(src)
    if not active_sources:
        raise RuntimeError('No corpus shards could be downloaded!')

    print('\n=== Шаг 2: Подсчёт частот и построение словаря (~60 000 слов) ===', flush=True)
    forbidden_5grams = load_benchmark_5grams(ROOT)
    print(f'  [decontam] Loaded {len(forbidden_5grams):,} benchmark 5-grams (dev + holdout) for filtering', flush=True)
    ru_counts = collections.Counter()
    en_counts = collections.Counter()

    # Быстрый проход по подвыборке каждого источника для точного ранжирования словаря
    vocab_dropped_total = 0
    for src in active_sources:
        budget = int(src['token_budget'] * scale * 0.45)
        seen = 0
        src_dropped = 0
        for lang, doc_text in iter_source_documents(src):
            sents = extract_clean_sentences(doc_text, lang)
            sents, n_drop = filter_benchmark_contaminated_sentences(sents, forbidden_5grams)
            src_dropped += n_drop
            for s in sents:
                for tok in s:
                    if tok == ',' or tok == '<num>':
                        continue
                    if lang == 'ru':
                        if tok in ru_dict:
                            ru_counts[tok] += 1
                    else:
                        if tok in en_dict:
                            en_counts[tok] += 1
                seen += len(s)
            if seen >= budget:
                break
        vocab_dropped_total += src_dropped
        print(
            f'  [vocab pass] {src["name"]:16s}: scanned {seen:>9,} tokens (dropped {src_dropped:,} benchmark-overlap sents)',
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

    print('\n=== Шаг 3: Токенизация многодоменного корпуса с границами документов ===', flush=True)
    all_token_chunks = []
    doc_starts = [0]
    doc_langs = []  # 0 = ru, 1 = en
    total_tok_len = 0
    token_freq = np.ones(vocab_size, dtype=np.float64)
    tok_dropped_total = 0

    for src in active_sources:
        budget = int(src['token_budget'] * scale)
        src_tokens = 0
        src_docs = 0
        src_dropped = 0
        t0 = time.time()
        for lang, doc_text in iter_source_documents(src):
            sents = extract_clean_sentences(doc_text, lang)
            sents, n_drop = filter_benchmark_contaminated_sentences(sents, forbidden_5grams)
            src_dropped += n_drop
            if not sents:
                continue
            wmap = ru_to_id if lang == 'ru' else en_to_id
            doc_ids = []
            for s in sents:
                doc_ids.append(TOKEN_BOS)
                for tok in s:
                    if tok == ',':
                        doc_ids.append(TOKEN_COMMA)
                    elif tok == '<num>':
                        doc_ids.append(TOKEN_NUM)
                    else:
                        tid = wmap.get(tok, TOKEN_UNK)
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
        dt = time.time() - t0
        print(
            f'  [tokenize] {src["name"]:16s}: {src_tokens:>9,} tokens in {src_docs:>6,} docs '
            f'(dropped {src_dropped:,} benchmark-overlap sents, {dt:.1f}s)',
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
        f'[corpus] Total={total_tok_len:,} tokens (RU={ru_toks:,}, EN={en_toks:,}), '
        f'docs={len(doc_langs_arr):,}, UNK={oov_rate:.2f}%',
        flush=True,
    )

    with open(vocab_cache, 'w', encoding='utf-8') as f:
        json.dump(
            {
                'words': words,
                'ru_count': ru_count,
                'en_count': en_count,
                'counts': token_freq.tolist(),
            },
            f,
            ensure_ascii=False,
        )
    np.savez(corpus_cache, tokens=tokens, doc_starts=doc_starts_arr, doc_langs=doc_langs_arr)
    return words, ru_count, en_count, token_freq, tokens, doc_starts_arr, doc_langs_arr


def build_hard_prefix_tables(words, ru_count, token_freq):
    """Строит таблицы жёстких префиксных негативов (1, 2 и 3 первые буквы) внутри каждого языка."""
    vocab_size = len(words)
    ru_start = SPECIAL_COUNT
    en_start = SPECIAL_COUNT + ru_count

    p1_groups = collections.defaultdict(list)
    p2_groups = collections.defaultdict(list)
    p3_groups = collections.defaultdict(list)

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

    # Сортируем каждую группу по убыванию частоты и храним до 64 топ-конкурентов
    for grp in (p1_groups, p2_groups, p3_groups):
        for k in list(grp.keys()):
            grp[k].sort(key=lambda x: -x[0])
            grp[k] = [vid for _, vid in grp[k][:64]]

    # Глобальные топ-слова языка для фоллбэка редких префиксов
    top_ru = sorted(range(ru_start, en_start), key=lambda i: -token_freq[i])[:64]
    top_en = sorted(range(en_start, vocab_size), key=lambda i: -token_freq[i])[:64]

    K1, K2, K3 = 32, 32, 16
    p1_tab = np.zeros((vocab_size, K1), dtype=np.int32)
    p2_tab = np.zeros((vocab_size, K2), dtype=np.int32)
    p3_tab = np.zeros((vocab_size, K3), dtype=np.int32)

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
        p1_tab[vid, :K1] = c1[:K1]

        c2 = [x for x in p2_groups.get((lang, w[:2]), ()) if x != vid] if len(w) >= 2 else []
        if len(c2) < K2:
            seen = set(c2)
            seen.add(vid)
            for x in c1:
                if x not in seen:
                    c2.append(x)
                    seen.add(x)
                    if len(c2) >= K2:
                        break
        p2_tab[vid, :K2] = c2[:K2]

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
        p3_tab[vid, :K3] = c3[:K3]

    print(f'[negatives] Built hard prefix tables: p1={p1_tab.shape}, p2={p2_tab.shape}, p3={p3_tab.shape}', flush=True)
    return p1_tab, p2_tab, p3_tab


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
        norm = torch.rsqrt(x.pow(2).mean(dim=-1, keepdim=True) + self.eps)
        return x * norm * self.weight


def precompute_rope(max_seq, head_dim, device):
    half = head_dim // 2
    inv_freq = ROPE_BASE ** (-2.0 * torch.arange(0, half, dtype=torch.float32, device=device) / head_dim)
    pos = torch.arange(0, max_seq, dtype=torch.float32, device=device)
    angles = torch.outer(pos, inv_freq)  # [max_seq, half]
    return torch.cos(angles), torch.sin(angles)


def apply_rope(x, cos, sin):
    # x: [B, H, T, head_dim], cos/sin: [T, head_dim//2]
    x0 = x[..., 0::2]
    x1 = x[..., 1::2]
    c = cos.unsqueeze(0).unsqueeze(0)
    s = sin.unsqueeze(0).unsqueeze(0)
    y0 = x0 * c - x1 * s
    y1 = x0 * s + x1 * c
    return torch.stack((y0, y1), dim=-1).flatten(-2)


def fake_quant_per_row_int8(w):
    """Straight-Through Estimator пер-строчной симметричной int8-квантизации для QAT."""
    scale = w.detach().abs().amax(dim=-1, keepdim=True).clamp(min=1e-6) / 127.0
    q = torch.round(w / scale).clamp(-127.0, 127.0) * scale
    return w + (q - w).detach()


class MicroTransformerBlock(nn.Module):
    def __init__(self, dim, num_heads, ffn_dim, dropout=0.05):
        super().__init__()
        self.dim = dim
        self.num_heads = num_heads
        self.head_dim = dim // num_heads
        self.ln1 = RMSNorm(dim)
        self.wq = nn.Linear(dim, dim, bias=False)
        self.wk = nn.Linear(dim, dim, bias=False)
        self.wv = nn.Linear(dim, dim, bias=False)
        self.wo = nn.Linear(dim, dim, bias=False)
        self.ln2 = RMSNorm(dim)
        self.w1 = nn.Linear(dim, ffn_dim, bias=True)
        self.w2 = nn.Linear(ffn_dim, dim, bias=True)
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
        probs = F.softmax(scores, dim=-1)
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

        self.w_in = nn.Linear(dim, dim, bias=True)
        self.norm_in = RMSNorm(dim)

        self.layers = nn.ModuleList([
            MicroTransformerBlock(dim, num_heads, ffn_dim, dropout=dropout)
            for _ in range(num_layers)
        ])
        self.ln_seq = RMSNorm(dim)

        # Ветка тематического контекста документа (с вентилем)
        self.ln_topic = RMSNorm(dim)
        self.wt1 = nn.Linear(dim, topic_hidden_dim, bias=True)
        self.wt2 = nn.Linear(topic_hidden_dim, dim, bias=True)
        self.wg = nn.Linear(dim * 2, dim, bias=True)

        # Раздельная выходная проекция
        self.ln_out = RMSNorm(dim)
        self.w_out = nn.Linear(dim, dim, bias=True)
        self.logit_scale = 1.0

        self._init_weights()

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
            t_mean = (e_t * valid_t.unsqueeze(-1)).sum(dim=1) / t_cnt  # [B, D]
            t_vec = self.wt2(F.silu(self.wt1(self.ln_topic(t_mean))))  # [B, D]
            t_vec_exp = t_vec.unsqueeze(1).expand_as(h)  # [B, T, D]
            gate_in = torch.cat([h, t_vec_exp], dim=-1)  # [B, T, 2D]
            gate = torch.sigmoid(self.wg(gate_in))  # [B, T, D]
            active = topic_mask.float().view(-1, 1, 1)
            h = h + active * (gate * t_vec_exp)

        q = self.w_out(self.ln_out(h)) * self.logit_scale
        return q


def build_banded_causal_mask(seq_len, window, device):
    idx = torch.arange(seq_len, device=device)
    diff = idx.unsqueeze(1) - idx.unsqueeze(0)  # [T, T], i - j
    # True = masked out
    mask = (diff < 0) | (diff >= window)
    return mask.unsqueeze(0).unsqueeze(0)


class DocumentChunkSampler:
    """Формирует батчи с окнами последовательности и непересекающимися тематическими словами того же документа."""

    def __init__(self, tokens, doc_starts, doc_langs, content_mask, seq_len=SEQ_LEN, max_topic=8, seed=42):
        self.tokens = tokens
        self.doc_starts = doc_starts
        self.doc_langs = doc_langs
        self.content_mask = content_mask
        self.seq_len = seq_len
        self.max_topic = max_topic
        self.rng = np.random.default_rng(seed)

        # Собираем индекс валидных чанков (doc_idx, start_pos, chunk_len)
        chunks_doc = []
        chunks_pos = []
        chunks_len = []
        n_docs = len(doc_langs)
        stride = seq_len  # без дублирования
        for d in range(n_docs):
            ds = int(doc_starts[d])
            de = int(doc_starts[d + 1])
            dlen = de - ds
            if dlen < 8:
                continue
            pos = ds
            while pos + 6 <= de:
                clen = min(seq_len + 1, de - pos)
                chunks_doc.append(d)
                chunks_pos.append(pos)
                chunks_len.append(clen)
                if pos + clen >= de:
                    break
                pos += stride

        self.chunks_doc = np.array(chunks_doc, dtype=np.int32)
        self.chunks_pos = np.array(chunks_pos, dtype=np.int64)
        self.chunks_len = np.array(chunks_len, dtype=np.int16)
        self.num_chunks = len(self.chunks_doc)

    def split_train_val(self, val_ratio=0.015):
        perm = self.rng.permutation(self.num_chunks)
        n_val = max(2048, min(12000, int(self.num_chunks * val_ratio)))
        return perm[n_val:], perm[:n_val]

    def iter_prefetched(self, perm, batch_size, topic_keep_prob=0.55):
        q = queue.Queue(maxsize=8)
        stop_evt = threading.Event()

        def producer():
            try:
                for start in range(0, len(perm) - batch_size + 1, batch_size):
                    if stop_evt.is_set():
                        break
                    batch = self.make_batch(perm[start:start + batch_size], topic_keep_prob=topic_keep_prob)
                    q.put(batch)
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

    def make_batch(self, chunk_indices, topic_keep_prob=0.55):
        B = len(chunk_indices)
        T = self.seq_len
        x_arr = np.zeros((B, T), dtype=np.int64)
        y_arr = np.zeros((B, T), dtype=np.int64)
        topic_arr = np.zeros((B, self.max_topic), dtype=np.int64)
        topic_mask = np.zeros(B, dtype=np.bool_)

        tokens = self.tokens
        doc_starts = self.doc_starts
        content_mask = self.content_mask
        rng = self.rng
        keep_draws = rng.random(B)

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
                # Предпочитаем слова того же документа ВНЕ текущего окна [pos..pos+clen] (без утечки таргета!)
                before_len = pos - ds
                after_len = de - (pos + clen)
                cands = []
                if before_len >= 6 or after_len >= 6:
                    # Берём до 48 токенов из соседних частей того же документа
                    if before_len > 0:
                        b0 = max(ds, pos - 96)
                        sub = tokens[b0:pos]
                        cm = sub[content_mask[sub]]
                        if len(cm) > 0:
                            cands.append(cm)
                    if after_len > 0:
                        a1 = min(de, pos + clen + 96)
                        sub = tokens[pos + clen:a1]
                        cm = sub[content_mask[sub]]
                        if len(cm) > 0:
                            cands.append(cm)
                if cands:
                    pool = np.concatenate(cands) if len(cands) > 1 else cands[0]
                    # Убираем пересечение с текущим окном для честной семантической генерализации
                    uniq = np.unique(pool)
                    if len(uniq) > self.max_topic:
                        picked = rng.choice(uniq, size=self.max_topic, replace=False)
                    else:
                        picked = uniq
                    if len(picked) >= 2:
                        topic_arr[bi, :len(picked)] = picked
                        topic_mask[bi] = True

        return x_arr, y_arr, topic_arr, topic_mask


def compute_dual_loss(model, q_flat, y_flat, valid_mask, proposal_cdf, log_q_prob,
                      p1_gpu, p2_gpu, p3_gpu, k_global=512):
    """
    Двойная функция потерь:
      1. Unbiased Log-Q Importance-Sampled Softmax по всему словарю 60k (Next-Word LM)
      2. Hard Prefix Contrastive CE по 28 конкурентам на те же 1–3 первые буквы (T9 Reranker)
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
    u = torch.rand(k_global, device=q.device)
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

    # --- 2. Hard Prefix Negative Cross-Entropy (только для реальных слов >= SPECIAL_COUNT) ---
    word_mask = y >= SPECIAL_COUNT
    if word_mask.any():
        qw = q[word_mask]  # [Nw, D]
        yw = y[word_mask]  # [Nw]
        pos_w = pos_logits[word_mask]  # [Nw]
        Nw = yw.shape[0]

        # Берём 8 из p1 (32), 12 из p2 (32), 8 из p3 (16) -> 28 жёстких префиксных конкурентов
        r1 = torch.randint(0, 32, (Nw, 8), device=q.device)
        r2 = torch.randint(0, 32, (Nw, 12), device=q.device)
        r3 = torch.randint(0, 16, (Nw, 8), device=q.device)
        n1 = torch.gather(p1_gpu[yw], 1, r1)
        n2 = torch.gather(p2_gpu[yw], 1, r2)
        n3 = torch.gather(p3_gpu[yw], 1, r3)
        pneg_ids = torch.cat([n1, n2, n3], dim=1)  # [Nw, 28]

        e_pneg = F.embedding(pneg_ids, emb_w)  # [Nw, 28, D]
        pneg_logits = torch.bmm(e_pneg, qw.unsqueeze(-1)).squeeze(-1).float() + bias[pneg_ids]  # [Nw, 28]
        pneg_logits = pneg_logits.masked_fill(pneg_ids == yw.unsqueeze(1), -1e9)

        prefix_all = torch.cat([pos_w.unsqueeze(1), pneg_logits], dim=1)  # [Nw, 29]
        loss_prefix = F.cross_entropy(
            prefix_all, torch.zeros(Nw, dtype=torch.long, device=q.device), label_smoothing=0.01
        )
    else:
        loss_prefix = loss_global.detach() * 0.0

    total = 0.55 * loss_global + 0.45 * loss_prefix
    return total, loss_global, loss_prefix


@torch.no_grad()
def evaluate_model(model, sampler, val_chunks, proposal_cdf, log_q_prob, p1_gpu, p2_gpu, p3_gpu,
                   cos, sin, full_mask, device, batch_size=128):
    model.eval()
    g_sum = 0.0
    p_sum = 0.0
    top1_p2_hits = 0
    top1_p2_total = 0
    steps = 0

    for start in range(0, len(val_chunks), batch_size):
        b_idx = val_chunks[start:start + batch_size]
        if len(b_idx) < 16:
            break
        x_np, y_np, t_np, tm_np = sampler.make_batch(b_idx, topic_keep_prob=0.55)
        x = torch.from_numpy(x_np).to(device, non_blocking=True)
        y = torch.from_numpy(y_np).to(device, non_blocking=True)
        t = torch.from_numpy(t_np).to(device, non_blocking=True)
        tm = torch.from_numpy(tm_np).to(device, non_blocking=True)

        with torch.amp.autocast('cuda', enabled=(device.type == 'cuda')):
            q = model.forward_queries(x, t, tm, cos, sin, full_mask)
            q_flat = q.reshape(-1, model.dim)
            y_flat = y.reshape(-1)
            vmask = (y_flat != TOKEN_PAD) & (y_flat != TOKEN_UNK) & (y_flat != TOKEN_BOS)
            _, lg, lp = compute_dual_loss(
                model, q_flat, y_flat, vmask, proposal_cdf, log_q_prob, p1_gpu, p2_gpu, p3_gpu, k_global=512
            )

            # Точность Top-1 среди топ-12 конкурентов на тот же 2-буквенный префикс!
            wmask = vmask & (y_flat >= SPECIAL_COUNT)
            if wmask.any():
                qw = q_flat[wmask]
                yw = y_flat[wmask]
                emb_w = model.get_emb_weight()
                pos_l = (qw * F.embedding(yw, emb_w)).sum(dim=-1) + model.vocab_bias[yw]
                cand_neg = p2_gpu[yw, :12]  # топ-12 конкурентов на те же 2 буквы
                neg_l = torch.bmm(F.embedding(cand_neg, emb_w), qw.unsqueeze(-1)).squeeze(-1) + model.vocab_bias[cand_neg]
                wins = (pos_l.unsqueeze(1) > neg_l).all(dim=1)
                top1_p2_hits += int(wins.sum().item())
                top1_p2_total += int(yw.shape[0])

        g_sum += float(lg.item())
        p_sum += float(lp.item())
        steps += 1
        if steps >= 48:
            break

    model.train()
    return {
        'val_global': g_sum / max(1, steps),
        'val_prefix': p_sum / max(1, steps),
        'val_p2_top1': 100.0 * top1_p2_hits / max(1, top1_p2_total),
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
    print(
        f'[export] Saved {out_path}: raw={len(raw_blob) / 1e6:.2f} MB, '
        f'gz={gz_size / 1e6:.2f} MB (dense={dense_byte_len / 1e3:.1f} KB, '
        f'vocab={vocab_size:,})',
        flush=True,
    )

    if parity_out:
        export_parity_probe(model, words, ru_count, parity_out)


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
    ]

    results = []
    for pr in probes:
        wmap = ru_map if pr['lang'] == 'ru' else en_map
        ids = [wmap.get(w, TOKEN_UNK) for w in pr['ctx']]
        x = torch.tensor([ids], dtype=torch.long, device=device)
        tids = [wmap[w] for w in pr['topic'] if w in wmap]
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

    with open(parity_out, 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False, indent=2)


def main():
    parser = argparse.ArgumentParser(description='Train and export RU/EN T9 Neural Reranker')
    parser.add_argument('--epochs', type=int, default=3, help='Number of training epochs (default: 3)')
    parser.add_argument('--batch-size', type=int, default=128, help='Batch size (default: 128)')
    parser.add_argument('--lr', type=float, default=3e-3, help='Peak learning rate (default: 3e-3)')
    parser.add_argument('--corpus-scale', type=float, default=1.0, help='Scale factor for corpus token budgets')
    parser.add_argument('--max-steps', type=int, default=0, help='Optional cap on optimizer steps (0 = full epochs)')
    parser.add_argument('--parity-out', type=str, default='', help='Optional JSON path for PyTorch/JS parity check')
    parser.add_argument('--out', type=str, default=OUT_PATH, help='Output .bin.gz path')
    args = parser.parse_args()

    t_start = time.time()
    torch.manual_seed(42)
    np.random.seed(42)
    random.seed(42)

    device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    if device.type == 'cuda':
        props = torch.cuda.get_device_properties(0)
        print(f'[GPU] Using {props.name} ({props.total_memory / 1e9:.2f} GB VRAM, CUDA {torch.version.cuda})', flush=True)
        torch.backends.cudnn.benchmark = True
    else:
        print('[WARN] CUDA not available, falling back to CPU!', flush=True)

    ru_dict, en_dict, priority_ru, priority_en = load_reference_dictionaries()
    words, ru_count, en_count, token_freq, tokens, doc_starts, doc_langs = build_vocab_and_corpus(
        ru_dict, en_dict, priority_ru, priority_en, scale=args.corpus_scale
    )
    vocab_size = len(words)

    p1_tab, p2_tab, p3_tab = build_hard_prefix_tables(words, ru_count, token_freq)
    content_mask = build_content_mask(words)

    sampler = DocumentChunkSampler(tokens, doc_starts, doc_langs, content_mask, seq_len=SEQ_LEN)
    train_chunks, val_chunks = sampler.split_train_val(val_ratio=0.015)
    print(f'[data] Chunks: train={len(train_chunks):,}, val={len(val_chunks):,}', flush=True)

    # Proposal distribution q(w) ~ freq(w)^0.75 для Unbiased Sampled Softmax
    prop = np.zeros(vocab_size, dtype=np.float64)
    prop[SPECIAL_COUNT:] = np.power(np.maximum(1.0, token_freq[SPECIAL_COUNT:]), 0.75)
    prop /= prop.sum()
    proposal_cdf = torch.from_numpy(np.cumsum(prop).astype(np.float32)).to(device)
    log_q_prob = torch.from_numpy(np.log(np.maximum(prop, 1e-12)).astype(np.float32)).to(device)

    p1_gpu = torch.from_numpy(p1_tab).long().to(device)
    p2_gpu = torch.from_numpy(p2_tab).long().to(device)
    p3_gpu = torch.from_numpy(p3_tab).long().to(device)

    model = T9NeuralReranker(vocab_size=vocab_size).to(device)
    # Инициализируем vocab_bias логарифмом частоты слова для мгновенной сходимости!
    with torch.no_grad():
        freq_prob = np.maximum(token_freq, 1.0) / float(token_freq.sum())
        init_bias = np.log(freq_prob).astype(np.float32)
        init_bias -= float(np.mean(init_bias[SPECIAL_COUNT:]))
        model.vocab_bias.copy_(torch.from_numpy(init_bias).to(device))

    n_params = sum(p.numel() for p in model.parameters())
    print(f'[model] T9NeuralReranker params={n_params:,} (dim={DIM}, layers={NUM_LAYERS}, heads={NUM_HEADS}, ffn={FFN_DIM})', flush=True)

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

    print(
        f'\n=== Шаг 4: Обучение на {device} ({args.epochs} эп., {total_steps:,} шагов, batch={args.batch_size}, QAT с шага {qat_start_step:,}) ===',
        flush=True,
    )

    cos, sin = precompute_rope(SEQ_LEN, HEAD_DIM, device)
    # Предвычисляем маски окон: 9 (основная) и короткие 2..5 (чтобы модель отлично работала и на 2-словном контексте)
    mask_full = build_banded_causal_mask(SEQ_LEN, MAX_ATTN_WINDOW, device)
    short_masks = [build_banded_causal_mask(SEQ_LEN, w, device) for w in (2, 3, 4, 5)]

    scaler = torch.amp.GradScaler('cuda', enabled=(device.type == 'cuda'))
    global_step = 0
    best_val_p2 = -1.0
    best_state = None
    t_train = time.time()
    rng = np.random.default_rng(123)

    for epoch in range(1, args.epochs + 1):
        perm = rng.permutation(train_chunks)
        running_loss = 0.0
        running_g = 0.0
        running_p = 0.0
        log_steps = 0
        t_log = time.time()

        for x_np, y_np, t_np, tm_np in sampler.iter_prefetched(perm, args.batch_size, topic_keep_prob=0.55):
            if global_step >= total_steps:
                break
            global_step += 1

            # Включаем QAT (STE int8 на эмбеддингах) на последних 15% шагов
            if global_step == qat_start_step:
                model.qat_enabled = True
                print(f'  [QAT] Enabled per-row int8 STE on embeddings at step {global_step:,}', flush=True)

            # Warmup + Cosine LR
            if global_step <= warmup_steps:
                lr_now = args.lr * (global_step / float(warmup_steps))
            else:
                prog = (global_step - warmup_steps) / float(max(1, total_steps - warmup_steps))
                lr_now = args.lr * (0.05 + 0.95 * 0.5 * (1.0 + math.cos(math.pi * prog)))
            for pg in optimizer.param_groups:
                pg['lr'] = lr_now

            x = torch.from_numpy(x_np).to(device, non_blocking=True)
            y = torch.from_numpy(y_np).to(device, non_blocking=True)
            t = torch.from_numpy(t_np).to(device, non_blocking=True)
            tm = torch.from_numpy(tm_np).to(device, non_blocking=True)

            # 75% полное окно (<= 9 токенов), 25% укороченный контекст (2..5 токенов)
            attn_mask = mask_full if (global_step % 4 != 0) else short_masks[(global_step // 4) % len(short_masks)]

            optimizer.zero_grad(set_to_none=True)
            with torch.amp.autocast('cuda', enabled=(device.type == 'cuda')):
                q = model.forward_queries(x, t, tm, cos, sin, attn_mask)
                q_flat = q.reshape(-1, model.dim)
                y_flat = y.reshape(-1)
                vmask = (y_flat != TOKEN_PAD) & (y_flat != TOKEN_UNK) & (y_flat != TOKEN_BOS)
                loss, lg, lp = compute_dual_loss(
                    model, q_flat, y_flat, vmask, proposal_cdf, log_q_prob, p1_gpu, p2_gpu, p3_gpu, k_global=512
                )

            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.5)
            scaler.step(optimizer)
            scaler.update()

            running_loss += float(loss.item())
            running_g += float(lg.item())
            running_p += float(lp.item())
            log_steps += 1

            if global_step % 500 == 0 or global_step == total_steps:
                dt = max(1e-3, time.time() - t_log)
                tok_s = (log_steps * args.batch_size * SEQ_LEN) / dt
                elapsed_m = (time.time() - t_train) / 60.0
                eta_m = elapsed_m * (total_steps - global_step) / max(1, global_step)
                print(
                    f'  ep {epoch} step {global_step:6d}/{total_steps} | '
                    f'loss={running_loss / log_steps:.4f} (glob={running_g / log_steps:.4f}, pref={running_p / log_steps:.4f}) | '
                    f'lr={lr_now:.5f} | {tok_s:,.0f} tok/s | {elapsed_m:.1f}m (ETA {eta_m:.1f}m)',
                    flush=True,
                )
                running_loss = running_g = running_p = 0.0
                log_steps = 0
                t_log = time.time()

            if global_step % 2500 == 0 or global_step == total_steps:
                ev = evaluate_model(
                    model, sampler, val_chunks, proposal_cdf, log_q_prob, p1_gpu, p2_gpu, p3_gpu,
                    cos, sin, mask_full, device, batch_size=args.batch_size
                )
                print(
                    f'  [VAL step {global_step}] global={ev["val_global"]:.4f} | '
                    f'prefix={ev["val_prefix"]:.4f} | 2-char prefix Top-1={ev["val_p2_top1"]:.2f}%',
                    flush=True,
                )
                if ev['val_p2_top1'] >= best_val_p2:
                    best_val_p2 = ev['val_p2_top1']
                    best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
                    ckpt_path = os.path.join(CACHE_DIR, 'best_model.pt')
                    torch.save({'state_dict': best_state, 'val_p2_top1': best_val_p2, 'step': global_step}, ckpt_path)

        if global_step >= total_steps:
            break

    if best_state is not None:
        model.load_state_dict(best_state)
        model.to(device)
        print(f'[train] Restored best checkpoint (val 2-char prefix Top-1={best_val_p2:.2f}%)', flush=True)

    print('\n=== Шаг 5: Квантизация int8 и экспорт data/neural_lm.bin.gz ===', flush=True)
    export_neural_lm(model, words, ru_count, en_count, args.out, parity_out=args.parity_out or None)
    print(f'[done] Total wall time: {(time.time() - t_start) / 60.0:.1f} min', flush=True)


if __name__ == '__main__':
    main()
