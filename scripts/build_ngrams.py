#!/usr/bin/env python3
"""
Сборка компактной корпусной модели RU/EN биграмм и триграмм (data/ngrams.txt.gz)
из открытого корпуса живых предложений Tatoeba с фильтрацией по data/ru_dict.txt.gz
и data/en_dict.txt.gz и очисткой от частых имён-паразитов корпуса (Том/Мэри/Tom/Mary).
"""

import bz2
import collections
import gzip
import os
import re
import shutil
import subprocess
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMP_DIR = os.path.join(ROOT, 'temp')
DATA_DIR = os.path.join(ROOT, 'data')
OUT_PATH = os.path.join(DATA_DIR, 'ngrams.txt.gz')

SOURCES = {
    'ru': {
        'url': 'https://downloads.tatoeba.org/exports/per_language/rus/rus_sentences.tsv.bz2',
        'file': os.path.join(TEMP_DIR, 'rus_sentences.tsv.bz2'),
        'dict': os.path.join(DATA_DIR, 'ru_dict.txt.gz'),
        'clause_re': re.compile(r'[.!?;:,\n\r—–()«»"\[\]{}…/\\]+'),
        'word_re': re.compile(r"[а-яё]+(?:-[а-яё]+)*"),
        'max_bigram_keys': 9000,
        'top_bigram_keys': 2500,
        'max_bigram_next_top': 8,
        'max_bigram_next': 8,
        'min_bigram_freq': 5,
        'max_trigram_keys': 12000,
        'max_trigram_next': 6,
        'min_trigram_freq': 4,
        # Имена-паразиты Tatoeba, не должны всплывать в подсказках по умолчанию
        'banned_next': {
            'том', 'тома', 'тому', 'томом', 'томе', 'мэри', 'мария', 'марии', 'марию',
            'джон', 'джона', 'джону', 'джоном', 'сами', 'лейла', 'лейлу', 'лейлы',
            'боб', 'боба', 'бобу', 'алиса', 'алису', 'алисы', 'джейн', 'джек', 'джека',
            'питер', 'питера', 'пол', 'пола', 'кевин', 'кевина', 'майк', 'майка',
            'татоэба', 'татоэбе', 'бостон', 'бостоне', 'бостона'
        },
        'banned_prev': {
            'том', 'тома', 'тому', 'томом', 'томе', 'мэри', 'сами', 'лейла', 'лейлу', 'джон', 'татоэба'
        },
    },
    'en': {
        'url': 'https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences.tsv.bz2',
        'file': os.path.join(TEMP_DIR, 'eng_sentences.tsv.bz2'),
        'dict': os.path.join(DATA_DIR, 'en_dict.txt.gz'),
        'clause_re': re.compile(r'[.!?;:,\n\r—–()«»"\[\]{}…/\\]+'),
        'word_re': re.compile(r"[a-z]+(?:['-][a-z]+)*"),
        'max_bigram_keys': 7000,
        'top_bigram_keys': 2000,
        'max_bigram_next_top': 14,
        'max_bigram_next': 8,
        'min_bigram_freq': 6,
        'max_trigram_keys': 10000,
        'max_trigram_next': 6,
        'min_trigram_freq': 5,
        'banned_next': {
            'tom', "tom's", 'mary', "mary's", 'john', "john's", 'sami', "sami's",
            'layla', "layla's", 'bob', 'alice', 'jane', 'jack', 'peter', 'paul',
            'boston', 'tatoeba', 'dan', 'mike', 'kevin', 'ken', 'bill', 'jim'
        },
        'banned_prev': {
            'tom', "tom's", 'mary', "mary's", 'sami', 'layla', 'john', 'tatoeba'
        },
    },
}


def download_if_needed(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 100_000:
        print(f'  -> Using cached {os.path.basename(dest)} ({os.path.getsize(dest):,} bytes)')
        return
    print(f'  -> Downloading {os.path.basename(dest)}...')
    tmp_dest = dest + '.part'
    if os.path.exists(tmp_dest):
        os.remove(tmp_dest)
    res = subprocess.run(
        ['curl.exe', '--noproxy', '*', '-sSL', '--fail', '--retry', '3', '--max-time', '240', '-o', tmp_dest, url],
        check=False,
    )
    if res.returncode != 0 or not os.path.exists(tmp_dest) or os.path.getsize(tmp_dest) <= 100_000:
        if os.path.exists(tmp_dest):
            os.remove(tmp_dest)
        res = subprocess.run(
            ['curl.exe', '-sSL', '--fail', '--retry', '2', '--max-time', '240', '-o', tmp_dest, url],
            check=False,
        )
    if res.returncode != 0 or not os.path.exists(tmp_dest) or os.path.getsize(tmp_dest) <= 100_000:
        if os.path.exists(tmp_dest):
            os.remove(tmp_dest)
        raise RuntimeError(f'curl failed for {url} (exit {res.returncode})')
    os.replace(tmp_dest, dest)


def load_dict(gz_path):
    words = set()
    with gzip.open(gz_path, 'rt', encoding='utf-8') as f:
        for line in f:
            sp = line.rfind(' ')
            if sp > 0:
                words.add(line[:sp].strip().lower())
    return words


def process_language(lang_id, cfg):
    t0 = time.perf_counter()
    download_if_needed(cfg['url'], cfg['file'])
    vocab = load_dict(cfg['dict'])
    print(f'[{lang_id}] Loaded vocab: {len(vocab):,} words')

    bi_counts = collections.defaultdict(collections.Counter)
    tri_counts = collections.defaultdict(collections.Counter)
    clause_re = cfg['clause_re']
    word_re = cfg['word_re']
    banned_next = cfg['banned_next']
    banned_prev = cfg['banned_prev']

    sent_count = 0
    with bz2.open(cfg['file'], 'rt', encoding='utf-8', errors='ignore') as f:
        for line in f:
            parts = line.split('\t', 2)
            if len(parts) < 3:
                continue
            text = parts[2].strip().lower().replace('\u2019', "'")
            if not text:
                continue
            sent_count += 1
            for clause in clause_re.split(text):
                if not clause:
                    continue
                tokens = word_re.findall(clause)
                n = len(tokens)
                if n < 2:
                    continue
                valid = [t if t in vocab else '' for t in tokens]
                for i in range(n - 1):
                    w1 = valid[i]
                    w2 = valid[i + 1]
                    if not w1 or not w2:
                        continue
                    if w1 in banned_prev or w2 in banned_next:
                        continue
                    if w1 == w2:
                        continue
                    bi_counts[w1][w2] += 1
                    if i + 2 < n:
                        w3 = valid[i + 2]
                        if w3 and w3 not in banned_next and w3 != w2 and w2 not in banned_prev:
                            tri_counts[(w1, w2)][w3] += 1

    bi_scored = []
    min_bi = cfg['min_bigram_freq']
    max_bi_next_top = cfg.get('max_bigram_next_top', cfg['max_bigram_next'])
    max_bi_next = cfg['max_bigram_next']
    top_bi_keys = cfg.get('top_bigram_keys', cfg['max_bigram_keys'])
    for w1, counter in bi_counts.items():
        top = [(w2, c) for w2, c in counter.most_common(max_bi_next_top) if c >= min_bi]
        if top:
            total_c = sum(c for _, c in top)
            bi_scored.append((total_c, w1, top))
    bi_scored.sort(key=lambda x: x[0], reverse=True)
    bi_selected = [
        (total_c, w1, top if idx < top_bi_keys else top[:max_bi_next])
        for idx, (total_c, w1, top) in enumerate(bi_scored[: cfg['max_bigram_keys']])
    ]

    tri_scored = []
    min_tri = cfg['min_trigram_freq']
    max_tri_next = cfg['max_trigram_next']
    for (w1, w2), counter in tri_counts.items():
        top = [(w3, c) for w3, c in counter.most_common(max_tri_next) if c >= min_tri]
        if top:
            total_c = sum(c for _, c in top)
            tri_scored.append((total_c, w1, w2, top))
    tri_scored.sort(key=lambda x: x[0], reverse=True)
    tri_selected = tri_scored[: cfg['max_trigram_keys']]

    elapsed = time.perf_counter() - t0
    bi_pairs = sum(len(x[2]) for x in bi_selected)
    tri_pairs = sum(len(x[3]) for x in tri_selected)
    print(
        f'[{lang_id}] Processed {sent_count:,} sentences in {elapsed:.1f}s -> '
        f'bigrams: {len(bi_selected):,} keys ({bi_pairs:,} pairs), '
        f'trigrams: {len(tri_selected):,} keys ({tri_pairs:,} triples)'
    )
    return bi_selected, tri_selected


def main():
    os.makedirs(TEMP_DIR, exist_ok=True)
    os.makedirs(DATA_DIR, exist_ok=True)

    lines = []
    total_bi_keys = 0
    total_bi_pairs = 0
    total_tri_keys = 0
    total_tri_pairs = 0

    for lang_id in ('ru', 'en'):
        bi_sel, tri_sel = process_language(lang_id, SOURCES[lang_id])
        for _, w1, top in bi_sel:
            items = ','.join(f'{w2}:{c}' for w2, c in top)
            lines.append(f'B\t{lang_id}\t{w1}\t{items}\n')
            total_bi_keys += 1
            total_bi_pairs += len(top)
        for _, w1, w2, top in tri_sel:
            items = ','.join(f'{w3}:{c}' for w3, c in top)
            lines.append(f'T\t{lang_id}\t{w1}\t{w2}\t{items}\n')
            total_tri_keys += 1
            total_tri_pairs += len(top)

    with gzip.open(OUT_PATH, 'wt', encoding='utf-8', compresslevel=9) as out:
        out.writelines(lines)

    gz_size = os.path.getsize(OUT_PATH)
    print(
        f'\n[build_ngrams] Saved {OUT_PATH} ({gz_size:,} bytes = {gz_size / 1024:.1f} KB)\n'
        f'  Total bigrams : {total_bi_keys:,} keys / {total_bi_pairs:,} pairs\n'
        f'  Total trigrams: {total_tri_keys:,} keys / {total_tri_pairs:,} triples'
    )

    shutil.rmtree(TEMP_DIR, ignore_errors=True)
    print('[build_ngrams] Cleaned up temp/')


if __name__ == '__main__':
    main()
