#!/usr/bin/env python3
"""
Сборка бинарной корпусной языковой модели RU/EN (data/ngrams.bin.gz, формат T9NG v2):
  - Многодоменные современные корпуса RU + EN (диалоги, работа/деловая переписка, IT, новости, веб)
  - Жёсткая деконтаминация по >= 5-граммам против dev и holdout бенчмарков (KSR + Predict)
  - Квантованные Uint8 Kneser-Ney / PMI веса + отсев шумовых биграмм (вроде Tatoeba "new very")
  - Отдельная таблица Verb -> Object skip-биграмм (RU через pymorphy3, EN по синтаксическим рамкам)
  - Плоский бинарный CSR-формат (Int32Array/Uint16 wordId + Uint8Array веса), бюджет <= 850 КБ gz.

Запуск:
  py scripts/build_ngrams.py [--keep-temp]
"""

import argparse
import collections
import gzip
import hashlib
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMP_DIR = os.path.join(ROOT, 'temp')
PYDEPS_DIR = os.path.join(TEMP_DIR, 'pydeps')
if os.path.isdir(PYDEPS_DIR) and PYDEPS_DIR not in sys.path:
    sys.path.insert(0, PYDEPS_DIR)

import pyarrow.parquet as pq
import pymorphy3

DATA_DIR = os.path.join(ROOT, 'data')
CORPUS_DIR = os.path.join(TEMP_DIR, 'ngrams_corpora')
OUT_PATH = os.path.join(DATA_DIR, 'ngrams.bin.gz')

MAGIC = b'T9NG'
VERSION = 2
HEADER_SIZE = 56
MAX_GZ_BYTES = 850 * 1024  # 850 KB gz budget
TARGET_GZ_BYTES = 838 * 1024
MAX_FREQ_SCALE = 15_000.0
MAX_FREQ_LOG = math.log(MAX_FREQ_SCALE)
EQUIV_CORPUS_TOKENS = 2_200_000.0

RU_WORD_RE = re.compile(r'^[а-яё]+(?:-[а-яё]+)*$')
EN_WORD_RE = re.compile(r"^[a-z]+(?:[-'][a-z]+)*$")
CLAUSE_SPLIT_RE = re.compile(r'[.!?;:,\n\r—–()«»"\[\]{}…/\\|<>+=*`~#@]+')
RU_TOKEN_RE = re.compile(r'[а-яё]+(?:-[а-яё]+)*')
EN_TOKEN_RE = re.compile(r"[a-z]+(?:[-'][a-z]+)*")
BENCHMARK_WORD_RE = re.compile(r"[а-яА-ЯёЁ]+(?:-[а-яА-ЯёЁ]+)*|[a-zA-Z]+(?:[-'][a-zA-Z]+)*")
PERSON_TAG_RE = re.compile(r'#Person\d+#:\s*', re.IGNORECASE)
URL_RE = re.compile(r'https?://\S+|www\.\S+', re.IGNORECASE)

RU_SINGLE_ALLOWED = {'а', 'в', 'и', 'к', 'о', 'с', 'у', 'я'}
EN_SINGLE_ALLOWED = {'a', 'i'}

# Имена-паразиты и мета-маркеры корпусов, не должны попадать в подсказки по умолчанию
BANNED_RU_NEXT = {
    'том', 'тома', 'тому', 'томом', 'томе', 'мэри', 'мария', 'марии', 'марию',
    'джон', 'джона', 'джону', 'джоном', 'сами', 'лейла', 'лейлу', 'лейлы',
    'боб', 'боба', 'бобу', 'алиса', 'алису', 'алисы', 'джейн', 'джек', 'джека',
    'питер', 'питера', 'пол', 'пола', 'кевин', 'кевина', 'майк', 'майка',
    'татоэба', 'татоэбе', 'бостон', 'бостоне', 'бостона',
    # Веб-спам из C4
    'закладку', 'закладки', 'закладкой', 'закладок', 'казино', 'порно', 'виагра', 'виагру',
    'микрозайм', 'микрозаймы', 'букмекер', 'букмекера', 'букмекерской'
}
BANNED_RU_PREV = {
    'том', 'тома', 'тому', 'томом', 'томе', 'мэри', 'сами', 'лейла', 'лейлу', 'джон', 'татоэба'
}
BANNED_EN_NEXT = {
    'tom', "tom's", 'mary', "mary's", 'john', "john's", 'sami', "sami's",
    'layla', "layla's", 'bob', 'alice', 'jane', 'jack', 'peter', 'paul',
    'boston', 'tatoeba', 'dan', 'mike', 'kevin', 'ken', 'bill', 'jim'
}
BANNED_EN_PREV = {
    'tom', "tom's", 'mary', "mary's", 'sami', 'layla', 'john', 'tatoeba'
}

# Многодоменные открытые train-сплиты (без пересечения с validation/test holdout)
CORPUS_SOURCES = [
    {
        'name': 'ru_dialogues',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/Den4ikAI/russian_dialogues/parquet/default/train/0.parquet',
        'file': 'ru_dialogues_0.parquet',
        'kind': 'ru_dialogues',
        'token_budget': 4_500_000,
        'weight': 1.5,
    },
    {
        'name': 'ru_grandmaster',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/Vikhrmodels/GrandMaster-PRO-MAX/parquet/default/train/0.parquet',
        'file': 'ru_grandmaster_0.parquet',
        'kind': 'grandmaster',
        'token_budget': 5_000_000,
        'weight': 1.35,
    },
    {
        'name': 'ru_gazeta',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/IlyaGusev/gazeta/parquet/default/train/0.parquet',
        'file': 'ru_gazeta_0.parquet',
        'kind': 'gazeta',
        'token_budget': 3_500_000,
        'weight': 0.85,
    },
    {
        'name': 'ru_c4',
        'lang': 'ru',
        'url': 'https://huggingface.co/api/datasets/allenai/c4/parquet/ru/train/0.parquet',
        'file': 'ru_c4_0.parquet',
        'kind': 'c4',
        'token_budget': 4_500_000,
        'weight': 0.95,
    },
    {
        'name': 'oasst2',
        'lang': 'both',
        'url': 'https://huggingface.co/api/datasets/OpenAssistant/oasst2/parquet/default/train/0.parquet',
        'file': 'oasst2_0.parquet',
        'kind': 'oasst2',
        'token_budget': 4_500_000,
        'weight': 1.4,
    },
    {
        'name': 'en_dialogsum',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/knkarthick/dialogsum/parquet/default/train/0.parquet',
        'file': 'en_dialogsum_0.parquet',
        'kind': 'dialogsum',
        'token_budget': 3_500_000,
        'repeat': 3,
        'weight': 1.6,
    },
    {
        'name': 'en_ultrachat',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/HuggingFaceH4/ultrachat_200k/parquet/default/train_sft/0.parquet',
        'file': 'en_ultrachat_0.parquet',
        'kind': 'ultrachat',
        'token_budget': 5_500_000,
        'weight': 1.25,
    },
    {
        'name': 'en_c4',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/allenai/c4/parquet/en/train/0.parquet',
        'file': 'en_c4_0.parquet',
        'kind': 'c4',
        'token_budget': 5_000_000,
        'weight': 0.95,
    },
    {
        'name': 'en_openwebtext',
        'lang': 'en',
        'url': 'https://huggingface.co/api/datasets/Skylion007/openwebtext/parquet/plain_text/train/0.parquet',
        'file': 'en_openwebtext_0.parquet',
        'kind': 'openwebtext',
        'token_budget': 5_000_000,
        'weight': 1.0,
    },
]

# RU глаголы-связки/служебные, которые не являются содержательными переходными глаголами для Verb->Object
RU_VO_STOP_VERBS = {
    'быть', 'есть', 'нет', 'был', 'была', 'было', 'были', 'будет', 'будут', 'буду', 'будем', 'будешь',
    'стать', 'стал', 'стала', 'стало', 'стали', 'станет', 'станут',
    'мочь', 'могу', 'может', 'можем', 'можете', 'могут', 'мог', 'могла', 'могли',
    'хотеть', 'хочу', 'хочет', 'хотим', 'хотите', 'хотят', 'хотел', 'хотела', 'хотели',
    'являться', 'является', 'являются', 'являлся', 'являлась',
    'иметься', 'имеется', 'имеются', 'оказаться', 'оказался', 'оказалась', 'оказалось',
    'казаться', 'кажется', 'казалось', 'надо', 'нужно', 'можно', 'нельзя', 'стоит', 'следует',
    'сказал', 'сказала', 'сказали', 'говорит', 'говорят', 'говорил', 'говорила', 'думаю', 'думает', 'знаю', 'знает'
}
RU_VO_STOP_OBJS = {
    'раз', 'раза', 'день', 'дня', 'дней', 'год', 'года', 'лет', 'время', 'времени', 'дело', 'дела',
    'человек', 'человека', 'людей', 'люди', 'место', 'места', 'случай', 'случае', 'вид', 'виде',
    'часть', 'части', 'сторона', 'стороны', 'момент', 'поводу', 'счёт', 'счет', 'образ', 'образом',
    'конец', 'конца', 'начало', 'начала', 'число', 'числе', 'слово', 'слова', 'слов', 'вопрос',
    'ответ', 'жизнь', 'жизни', 'вещь', 'вещи', 'пример', 'примеру', 'результат', 'результате',
    'очередь', 'течение', 'течении', 'рамках', 'основе', 'уровне', 'силу', 'целом', 'итоге', 'ходе'
}

# EN пропускаемые модификаторы между глаголом и дополнением
EN_SKIP_MODIFIERS = {
    'the', 'a', 'an', 'my', 'your', 'our', 'their', 'his', 'her', 'its', 'this', 'that', 'these', 'those',
    'some', 'any', 'all', 'every', 'each', 'another', 'other', 'such', 'many', 'more', 'most', 'few', 'several',
    'me', 'us', 'him', 'them', 'you', 'to', 'for', 'on', 'in', 'at', 'with', 'from', 'by', 'of', 'into', 'about',
    'through', 'over', 'under', 'up', 'down', 'out', 'off', 'back', 'away',
    'new', 'old', 'good', 'great', 'best', 'better', 'bad', 'big', 'small', 'large', 'short', 'long', 'full',
    'next', 'last', 'first', 'second', 'final', 'latest', 'recent', 'current', 'main', 'local', 'remote',
    'right', 'wrong', 'true', 'real', 'free', 'open', 'high', 'low', 'quick', 'fast', 'easy', 'simple',
    'detailed', 'updated', 'broken', 'working', 'existing', 'original', 'default', 'custom', 'extra',
    'important', 'specific', 'whole', 'entire', 'complete', 'different', 'same', 'own', 'public', 'private',
    'very', 'really', 'just', 'only', 'also', 'already', 'still', 'always', 'immediately', 'directly', 'quickly',
    'please', 'properly', 'correctly', 'safely', 'manually', 'automatically', 'online', 'monthly', 'weekly', 'daily',
    'production', 'staging', 'testing', 'development', 'financial', 'technical', 'personal', 'business', 'official',
    'digital', 'electronic', 'mobile', 'web', 'cloud', 'remote', 'internal', 'external', 'active', 'pending'
}

EN_STOP_WORDS = {
    'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for', 'not', 'on', 'with', 'he',
    'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we', 'say', 'her', 'she', 'or', 'an',
    'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what', 'so', 'up', 'out', 'if', 'about', 'who',
    'get', 'which', 'go', 'me', 'when', 'make', 'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take',
    'into', 'your', 'good', 'some', 'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look', 'only',
    'come', 'its', 'over', 'think', 'also', 'back', 'after', 'use', 'two', 'how', 'our', 'well', 'way', 'even',
    'new', 'want', 'because', 'any', 'these', 'give', 'most', 'us', 'is', 'are', 'was', 'were', 'been', 'being',
    'has', 'had', 'did', 'does', 'very', 'really', 'much', 'more', 'too', 'here', 'should', 'may', 'might',
    'must', 'am', 'still', 'such', 'where', 'why', 'while', 'before', 'between', 'under', 'through', 'during',
    'without', 'within', 'against', 'around', 'among', 'however', 'therefore', 'although', 'though', 'whether',
    'something', 'anything', 'nothing', 'everything', 'someone', 'anyone', 'everyone', 'thing', 'things', 'stuff',
    'lot', 'lots', 'bit', 'kind', 'sort', 'part', 'place', 'point', 'case', 'fact', 'day', 'days', 'year', 'years',
    'week', 'weeks', 'month', 'months', 'today', 'tomorrow', 'yesterday', 'tonight', 'people', 'person', 'man',
    'woman', 'life', 'world', 'hand', 'side', 'end', 'number', 'yes', 'yeah', 'okay', 'ok', 'hey', 'hi', 'hello',
    'sure', 'right', 'fine', 'sorry', 'thanks', 'thank', 'please', 'actually', 'probably', 'maybe', 'almost',
    'already', 'always', 'never', 'often', 'sometimes', 'usually', 'soon', 'later', 'again', 'enough', 'quite',
    'rather', 'either', 'neither', 'both', 'each', 'every', 'same', 'different', 'first', 'second', 'third',
    'last', 'next', 'own', 'able', 'done', 'made', 'going', 'doing', 'getting', 'having', 'being', 'saying'
}

# Индикаторы глагольной позиции в EN (для надёжного распознавания Verb -> Object без POS-теггера)
EN_VERB_LEFT_TRIGGERS = {
    'to', 'will', 'would', 'can', 'could', 'should', 'must', 'may', 'might', 'please', 'let', "let's",
    "don't", "didn't", "won't", "can't", "couldn't", "shouldn't", 'never', 'always', 'just', 'help', 'try', 'need'
}
EN_CURATED_ACTION_VERBS = {
    'send', 'sent', 'sending', 'check', 'checked', 'checking', 'fix', 'fixed', 'fixing',
    'deploy', 'deployed', 'deploying', 'build', 'built', 'building', 'run', 'running',
    'open', 'opened', 'opening', 'close', 'closed', 'closing', 'write', 'wrote', 'written', 'writing',
    'read', 'reading', 'buy', 'bought', 'buying', 'pay', 'paid', 'paying', 'book', 'booked', 'booking',
    'order', 'ordered', 'ordering', 'schedule', 'scheduled', 'scheduling', 'review', 'reviewed', 'reviewing',
    'update', 'updated', 'updating', 'install', 'installed', 'installing', 'download', 'downloaded', 'downloading',
    'upload', 'uploaded', 'uploading', 'create', 'created', 'creating', 'delete', 'deleted', 'deleting',
    'save', 'saved', 'saving', 'share', 'shared', 'sharing', 'find', 'found', 'finding',
    'watch', 'watched', 'watching', 'play', 'played', 'playing', 'call', 'called', 'calling',
    'meet', 'met', 'meeting', 'start', 'started', 'starting', 'stop', 'stopped', 'stopping',
    'finish', 'finished', 'finishing', 'complete', 'completed', 'completing', 'submit', 'submitted', 'submitting',
    'sign', 'signed', 'signing', 'approve', 'approved', 'approving', 'test', 'tested', 'testing',
    'debug', 'debugging', 'merge', 'merged', 'merging', 'push', 'pushed', 'pushing', 'pull', 'pulled', 'pulling',
    'clone', 'cloned', 'configure', 'configured', 'configuring', 'restart', 'restarted', 'restarting',
    'monitor', 'monitoring', 'track', 'tracking', 'analyze', 'analyzed', 'analyzing', 'generate', 'generated',
    'export', 'exported', 'import', 'imported', 'copy', 'copied', 'paste', 'move', 'moved', 'rename', 'renamed',
    'search', 'filter', 'sort', 'join', 'joined', 'leave', 'left', 'cancel', 'canceled', 'cancelled',
    'confirm', 'confirmed', 'change', 'changed', 'edit', 'edited', 'add', 'added', 'adding',
    'remove', 'removed', 'removing', 'replace', 'replaced', 'reset', 'clean', 'clear', 'cleared',
    'print', 'scan', 'charge', 'connect', 'connected', 'disconnect', 'upgrade', 'upgraded', 'migrate', 'migrated',
    'backup', 'restore', 'restored', 'verify', 'verified', 'validate', 'prepare', 'prepared', 'preparing',
    'plan', 'planned', 'organize', 'arrange', 'discuss', 'discussed', 'explain', 'explained',
    'describe', 'show', 'showed', 'shown', 'tell', 'told', 'ask', 'asked', 'answer', 'answered',
    'receive', 'received', 'accept', 'accepted', 'reject', 'rejected', 'decline', 'declined',
    'deliver', 'delivered', 'ship', 'shipped', 'pack', 'packed', 'cook', 'cooked', 'eat', 'ate', 'drink', 'drank',
    'wear', 'wore', 'wash', 'drive', 'drove', 'ride', 'visit', 'visited', 'attend', 'attended',
    'enter', 'entered', 'reach', 'reached', 'follow', 'followed', 'choose', 'chose', 'chosen', 'pick', 'picked',
    'select', 'selected', 'prefer', 'keep', 'kept', 'hold', 'held', 'bring', 'brought', 'carry', 'carried',
    'put', 'set', 'turn', 'switch', 'press', 'click', 'tap', 'type', 'typed', 'enter',
    'manage', 'managed', 'handle', 'handled', 'solve', 'solved', 'resolve', 'resolved', 'reduce', 'reduced',
    'increase', 'increased', 'improve', 'improved', 'optimize', 'optimized', 'protect', 'protected',
    'secure', 'encrypt', 'store', 'stored', 'load', 'loaded', 'fetch', 'fetched', 'parse', 'parsed',
    'render', 'compile', 'compiled', 'execute', 'executed', 'launch', 'launched', 'publish', 'published',
    'release', 'released', 'support', 'supported', 'maintain', 'maintained', 'develop', 'developed',
    'design', 'designed', 'implement', 'implemented', 'integrate', 'integrated', 'enable', 'enabled',
    'disable', 'disabled', 'apply', 'applied', 'attach', 'attached', 'forward', 'forwarded', 'reply', 'replied',
    'make', 'made', 'take', 'took', 'taken', 'give', 'gave', 'given', 'spend', 'spent', 'earn', 'earned',
    'borrow', 'lend', 'rent', 'rented', 'sell', 'sold', 'offer', 'offered', 'provide', 'provided',
    'require', 'required', 'include', 'included', 'contain', 'avoid', 'prevent', 'report', 'reported',
    'record', 'recorded', 'measure', 'measured', 'calculate', 'estimate', 'compare', 'compare', 'evaluate',
    'inspect', 'investigate', 'explore', 'discover', 'learn', 'learned', 'study', 'studied', 'teach', 'taught',
    'train', 'trained', 'practice', 'enjoy', 'enjoyed', 'celebrate', 'invite', 'invited', 'welcome', 'thank',
    'apologize', 'promise', 'recommend', 'recommended', 'suggest', 'suggested', 'propose', 'proposed',
    'request', 'requested', 'demand', 'expect', 'expected', 'remember', 'forgot', 'forget', 'understand',
    'notice', 'noticed', 'recognize', 'realize', 'ignore', 'ignored', 'miss', 'missed', 'lose', 'lost', 'win', 'won',
    'catch', 'caught', 'throw', 'break', 'broke', 'broken', 'repair', 'repaired', 'paint', 'cut', 'draw', 'drew',
    'grab', 'drop', 'dropped', 'lift', 'wear', 'fill', 'filled', 'empty', 'lock', 'locked', 'unlock', 'unlocked'
}
EN_NON_OBJ_SUFFIXES = ('ly',)
EN_NON_OBJ_WORDS = EN_STOP_WORDS | EN_SKIP_MODIFIERS | EN_VERB_LEFT_TRIGGERS | {
    'is', 'are', 'was', 'were', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'can', 'could',
    'should', 'must', 'may', 'might', 'get', 'got', 'go', 'went', 'gone', 'come', 'came', 'see', 'saw', 'seen',
    'know', 'knew', 'known', 'think', 'thought', 'want', 'wanted', 'need', 'needed', 'feel', 'felt', 'try', 'tried',
    'ask', 'tell', 'told', 'say', 'said', 'speak', 'spoke', 'talk', 'talked', 'work', 'worked', 'seem', 'seemed',
    'become', 'became', 'leave', 'left', 'keep', 'kept', 'let', 'begin', 'began', 'help', 'helped', 'show',
    'hear', 'heard', 'play', 'run', 'ran', 'move', 'live', 'lived', 'believe', 'bring', 'happen', 'happened',
    'write', 'wrote', 'provide', 'sit', 'sat', 'stand', 'stood', 'lose', 'lost', 'pay', 'paid', 'meet', 'met',
    'include', 'continue', 'set', 'learn', 'change', 'lead', 'led', 'understand', 'watch', 'follow', 'stop',
    'create', 'speak', 'read', 'allow', 'add', 'spend', 'grow', 'open', 'walk', 'win', 'offer', 'remember',
    'love', 'consider', 'appear', 'buy', 'wait', 'serve', 'die', 'send', 'expect', 'build', 'stay', 'fall',
    'cut', 'reach', 'kill', 'remain', 'suggest', 'raise', 'pass', 'sell', 'require', 'report', 'decide', 'pull',
    'able', 'unable', 'ready', 'happy', 'glad', 'sorry', 'sure', 'true', 'false', 'wrong', 'right', 'easy',
    'hard', 'difficult', 'possible', 'impossible', 'important', 'necessary', 'available', 'useful', 'helpful',
    'interesting', 'nice', 'great', 'awesome', 'amazing', 'wonderful', 'terrible', 'horrible', 'bad', 'worse',
    'worst', 'better', 'best', 'faster', 'slower', 'bigger', 'smaller', 'older', 'newer', 'higher', 'lower'
}


def fold_ru(w):
    return w.replace('ё', 'е')


def clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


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


def _extract_word_5grams(words):
    grams = []
    norm = [fold_ru(w.lower()) for w in words if w]
    for i in range(len(norm) - 4):
        grams.append((norm[i], norm[i + 1], norm[i + 2], norm[i + 3], norm[i + 4]))
    return grams


def compute_decontam_filter_hash(root_dir=ROOT):
    h = hashlib.sha256()
    for rel in (
        os.path.join('scripts', 'benchmark_ksr.js'),
        os.path.join('scripts', 'benchmark_predict.js'),
        os.path.join('scripts', 'holdout', 'ksr.json'),
        os.path.join('scripts', 'holdout', 'predict.json'),
    ):
        h.update(rel.replace('\\', '/').encode('utf-8') + b'\n')
        p = os.path.join(root_dir, rel)
        if os.path.exists(p):
            with open(p, 'rb') as f:
                h.update(hashlib.sha256(f.read()).hexdigest().encode('ascii'))
        else:
            h.update(b'<missing>')
        h.update(b'\n')
    return h.hexdigest()


def load_benchmark_decontam_sets(root_dir=ROOT):
    """Раздельно собирает >=5-граммы для фильтра и короткие (<5 слов) примеры для отдельного аудита (M2)."""
    forbidden = set()
    short_examples = set()
    scripts_dir = os.path.join(root_dir, 'scripts')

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
                    full = seq + BENCHMARK_WORD_RE.findall(exp_m.group(1))
                    grams = _extract_word_5grams(full)
                    if grams:
                        forbidden.update(grams)
                    elif len(full) >= 2:
                        short_examples.add(' '.join(fold_ru(w.lower()) for w in full))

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
                full = seq + BENCHMARK_WORD_RE.findall(str(exp))
                grams = _extract_word_5grams(full)
                if grams:
                    forbidden.update(grams)
                elif len(full) >= 2:
                    short_examples.add(' '.join(fold_ru(w.lower()) for w in full))

    return forbidden, short_examples


def load_benchmark_5grams(root_dir=ROOT):
    """Собирает все 5-граммы из dev и validation бенчмарков (KSR + Predict) для строгой деконтаминации."""
    forbidden, _ = load_benchmark_decontam_sets(root_dir)
    return forbidden


def load_valid_vocabs():
    ru_vocab = set()
    en_vocab = set()

    with gzip.open(os.path.join(DATA_DIR, 'ru_dict.txt.gz'), 'rt', encoding='utf-8') as f:
        for line in f:
            sp = line.rfind(' ')
            if sp > 0:
                w = line[:sp].strip().lower()
                if w and len(w) <= 28 and RU_WORD_RE.match(w):
                    if len(w) > 1 or w in RU_SINGLE_ALLOWED:
                        ru_vocab.add(w)

    with gzip.open(os.path.join(DATA_DIR, 'en_dict.txt.gz'), 'rt', encoding='utf-8') as f:
        for line in f:
            sp = line.rfind(' ')
            if sp > 0:
                w = line[:sp].strip().lower()
                if w and len(w) <= 28 and EN_WORD_RE.match(w):
                    if len(w) > 1 or w in EN_SINGLE_ALLOWED:
                        en_vocab.add(w)

    ru_vocab.update(RU_SINGLE_ALLOWED)
    en_vocab.update(EN_SINGLE_ALLOWED)
    en_vocab.update({
        "don't", "can't", "won't", "didn't", "doesn't", "isn't", "aren't", "wasn't", "weren't",
        "haven't", "hasn't", "hadn't", "wouldn't", "couldn't", "shouldn't", "let's",
        "i'm", "i've", "i'll", "i'd", "it's", "that's", "there's", "here's", "what's", "who's",
        "you're", "you've", "you'll", "you'd", "we're", "we've", "we'll", "we'd",
        "they're", "they've", "they'll", "they'd", "he's", "she's"
    })

    modern_path = os.path.join(DATA_DIR, 'modern_dict.json')
    if os.path.exists(modern_path):
        with open(modern_path, 'r', encoding='utf-8') as f:
            mod = json.load(f)
        for raw_w in mod.get('ru', {}).keys():
            w = str(raw_w).strip().lower()
            if w and len(w) <= 28 and RU_WORD_RE.match(w):
                ru_vocab.add(w)
        for raw_w in mod.get('en', {}).keys():
            w = str(raw_w).strip().lower()
            if w and len(w) <= 28 and EN_WORD_RE.match(w):
                en_vocab.add(w)

    slang_path = os.path.join(DATA_DIR, 'slang_dict.json')
    if os.path.exists(slang_path):
        with open(slang_path, 'r', encoding='utf-8') as f:
            sl = json.load(f)
        for raw_w in sl.get('ru', []):
            w = str(raw_w).strip().lower()
            if w and len(w) <= 28 and RU_WORD_RE.match(w):
                ru_vocab.add(w)
        for raw_w in sl.get('en', []):
            w = str(raw_w).strip().lower()
            if w and len(w) <= 28 and EN_WORD_RE.match(w):
                en_vocab.add(w)

    print(f'[vocab] RU valid={len(ru_vocab):,}, EN valid={len(en_vocab):,}', flush=True)
    return ru_vocab, en_vocab


def iter_source_documents(src):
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
            cols = ['text', 'lang', 'deleted']
            for batch in pf.iter_batches(batch_size=4096, columns=cols):
                for tx, lg, dl in zip(
                    batch.column(0).to_pylist(),
                    batch.column(1).to_pylist(),
                    batch.column(2).to_pylist(),
                ):
                    if dl or not isinstance(tx, str) or len(tx) < 20:
                        continue
                    if lg == 'ru':
                        yield 'ru', tx
                    elif lg == 'en':
                        yield 'en', tx


class RuPosCache:
    """Кэшированный классификатор RU слов для извлечения Verb -> Object (через pymorphy3)."""

    def __init__(self):
        self.morph = pymorphy3.MorphAnalyzer()
        # code: 0 = other, 1 = action_verb, 2 = obj_noun, 3 = skip_mod
        self.cache = {}

    def classify(self, w):
        code = self.cache.get(w)
        if code is not None:
            return code
        if len(w) < 2:
            code = 3 if w in ('в', 'к', 'с', 'у', 'о') else 0
            self.cache[w] = code
            return code
        parses = self.morph.parse(w)
        if not parses:
            self.cache[w] = 0
            return 0
        top = parses[0]
        pos = top.tag.POS
        if pos in ('VERB', 'INFN'):
            if w in RU_VO_STOP_VERBS or len(w) < 4:
                code = 0
            else:
                code = 1
        elif pos in ('ADJF', 'ADJS', 'PRTF', 'PREP', 'ADVB', 'NPRO', 'NUMR', 'PRCL'):
            code = 3
        elif pos == 'NOUN':
            # Не допускаем стоп-существительные и аббревиатуры/фамилии/топонимы
            if (
                len(w) < 3
                or w in RU_VO_STOP_OBJS
                or w in BANNED_RU_NEXT
                or 'Name' in top.tag
                or 'Surn' in top.tag
                or 'Patr' in top.tag
                or 'Geox' in top.tag
            ):
                code = 0
            else:
                code = 2
        else:
            code = 0
        self.cache[w] = code
        return code


def is_en_obj_candidate(w):
    if len(w) < 3 or "'" in w or w in EN_NON_OBJ_WORDS or w in BANNED_EN_NEXT:
        return False
    if w.endswith(EN_NON_OBJ_SUFFIXES) and len(w) >= 5:
        return False
    return True


def ingest_corpora(ru_vocab, en_vocab, forbidden_5grams):
    t0 = time.perf_counter()
    os.makedirs(CORPUS_DIR, exist_ok=True)
    active_sources = []
    for src in CORPUS_SOURCES:
        dest = os.path.join(CORPUS_DIR, src['file'])
        if download_file(src['url'], dest):
            active_sources.append(src)
    if not active_sources:
        raise RuntimeError('No corpus parquet files could be downloaded!')

    stats = {
        'ru': {
            'uni': collections.Counter(),
            'bi': collections.defaultdict(collections.Counter),
            'tri': collections.defaultdict(collections.Counter),
            'vo': collections.defaultdict(collections.Counter),
            'tokens': 0,
            'dropped_decontam': 0,
        },
        'en': {
            'uni': collections.Counter(),
            'bi': collections.defaultdict(collections.Counter),
            'tri': collections.defaultdict(collections.Counter),
            'vo': collections.defaultdict(collections.Counter),
            'tokens': 0,
            'dropped_decontam': 0,
        },
    }

    ru_pos = RuPosCache()
    sent_split_re = re.compile(r'[.!?\n\r]+')

    for src in active_sources:
        s_t0 = time.perf_counter()
        src_budget = int(src['token_budget'])
        src_weight = float(src.get('weight', 1.0))
        src_tokens = 0
        src_dropped = 0
        print(f'\n[ingest] {src["name"]} (budget={src_budget:,}, weight={src_weight})...', flush=True)

        for lang, raw_doc in iter_source_documents(src):
            if src_tokens >= src_budget:
                break
            if '```' in raw_doc:
                raw_doc = '\n'.join(raw_doc.split('```')[0::2])
            doc = URL_RE.sub(' ', raw_doc).replace('\u2019', "'").replace('\u2018', "'")

            st = stats[lang]
            vocab = ru_vocab if lang == 'ru' else en_vocab
            tok_re = RU_TOKEN_RE if lang == 'ru' else EN_TOKEN_RE
            banned_prev = BANNED_RU_PREV if lang == 'ru' else BANNED_EN_PREV
            banned_next = BANNED_RU_NEXT if lang == 'ru' else BANNED_EN_NEXT
            uni = st['uni']
            bi = st['bi']
            tri = st['tri']
            vo = st['vo']

            for sent in sent_split_re.split(doc):
                if not sent or len(sent) < 8:
                    continue
                low_sent = sent.lower()
                # Проверка деконтаминации по >= 5-граммам на уровне предложения
                if forbidden_5grams:
                    sent_words = BENCHMARK_WORD_RE.findall(low_sent)
                    if len(sent_words) >= 5:
                        grams = _extract_word_5grams(sent_words)
                        if any(g in forbidden_5grams for g in grams):
                            src_dropped += 1
                            st['dropped_decontam'] += 1
                            continue

                for clause in CLAUSE_SPLIT_RE.split(low_sent):
                    if not clause or len(clause) < 4:
                        continue
                    tokens = tok_re.findall(clause)
                    n = len(tokens)
                    if n < 2:
                        continue
                    valid = [t if t in vocab else '' for t in tokens]

                    # Учёт униграмм, биграмм и триграмм
                    for i in range(n):
                        w1 = valid[i]
                        if not w1:
                            continue
                        uni[w1] += src_weight
                        src_tokens += 1
                        st['tokens'] += 1
                        if i + 1 >= n:
                            continue
                        w2 = valid[i + 1]
                        if not w2 or w1 == w2 or w1 in banned_prev or w2 in banned_next:
                            continue
                        bi[w1][w2] += src_weight
                        if i + 2 < n:
                            w3 = valid[i + 2]
                            if w3 and w3 != w2 and w3 not in banned_next and w2 not in banned_prev:
                                tri[(w1, w2)][w3] += src_weight

                    # Извлечение Verb -> Object skip-биграмм внутри клаузы
                    if lang == 'ru':
                        for i in range(n - 1):
                            v = valid[i]
                            if not v or v in banned_prev:
                                continue
                            if ru_pos.classify(v) != 1:
                                continue
                            max_j = min(n, i + 5)
                            for j in range(i + 1, max_j):
                                wj = valid[j]
                                if not wj:
                                    break
                                cj = ru_pos.classify(wj)
                                if cj == 2:
                                    if wj != v:
                                        dist = j - i - 1
                                        wt = src_weight * (0.45 if dist == 0 else 1.0 / (1.0 + 0.25 * dist))
                                        vo[v][wj] += wt
                                    break
                                if cj == 3:
                                    continue
                                break
                    else:
                        for i in range(n - 1):
                            v = valid[i]
                            if not v or v not in EN_CURATED_ACTION_VERBS or v in banned_prev:
                                continue
                            # Доп. проверка для многозначных слов (call/plan/work/book/order/change/report/share/search):
                            # если слово не чистое -ing/-ed, убедимся что слева нет артикля/предлога существительного
                            if i > 0 and valid[i - 1] in ('a', 'an', 'the', 'my', 'your', 'our', 'their', 'his', 'her', 'its', 'this', 'that', 'of', 'in', 'on', 'at', 'with', 'for'):
                                continue
                            max_j = min(n, i + 5)
                            for j in range(i + 1, max_j):
                                wj = valid[j]
                                if not wj:
                                    break
                                if wj in EN_SKIP_MODIFIERS:
                                    continue
                                if is_en_obj_candidate(wj) and wj != v:
                                    dist = j - i - 1
                                    wt = src_weight * (0.45 if dist == 0 else 1.0 / (1.0 + 0.25 * dist))
                                    vo[v][wj] += wt
                                break

        dt = time.perf_counter() - s_t0
        print(
            f'  -> {src["name"]}: {src_tokens:,} tokens in {dt:.1f}s (decontam dropped {src_dropped:,} sents)',
            flush=True,
        )

        # Периодический прунинг редчайших триграмм (count < 1.5), чтобы не раздувать RAM Python
        for lg in ('ru', 'en'):
            tri_map = stats[lg]['tri']
            if len(tri_map) > 1_200_000:
                pruned = collections.defaultdict(collections.Counter)
                for k, ctr in tri_map.items():
                    kept = {w: c for w, c in ctr.items() if c >= 2.0}
                    if kept:
                        pruned[k] = collections.Counter(kept)
                stats[lg]['tri'] = pruned

    total_dt = time.perf_counter() - t0
    print(
        f'\n[ingest] Done in {total_dt:.1f}s: '
        f'RU={stats["ru"]["tokens"]:,} tok (dropped {stats["ru"]["dropped_decontam"]}), '
        f'EN={stats["en"]["tokens"]:,} tok (dropped {stats["en"]["dropped_decontam"]})',
        flush=True,
    )
    return stats


def score_and_select_language(lang_id, st, limits):
    t0 = time.perf_counter()
    uni = st['uni']
    bi = st['bi']
    tri = st['tri']
    vo = st['vo']
    total_tokens = max(1.0, float(sum(uni.values())))

    min_bi = limits['min_bi']
    min_tri = limits['min_tri']
    min_vo = limits['min_vo']

    # 1. Вычисляем Kneser-Ney continuation counts для биграмм
    cont_bi = collections.Counter()
    bi_row_totals = {}
    bi_unique_next = {}
    for w1, ctr in bi.items():
        row_sum = 0.0
        uniq = 0
        for w2, c in ctr.items():
            row_sum += c
            if c >= 1.5:
                cont_bi[w2] += 1
                uniq += 1
        bi_row_totals[w1] = row_sum
        bi_unique_next[w1] = max(1, uniq)
    total_cont = max(1.0, float(sum(cont_bi.values())))

    # 2. Отбор биграмм с Kneser-Ney вероятностным скорингом + PMI-отсевом артефактов (вроде "new very")
    # Нормализуем эффективную частоту к шкале 2.2M токенов, чтобы веса были откалиброваны с T9_WEIGHTS
    D = 0.75
    norm_scale = EQUIV_CORPUS_TOKENS / total_tokens
    bi_scored = []
    bi_prob_lookup = {}
    for w1, ctr in bi.items():
        c1 = bi_row_totals.get(w1, 0.0)
        u1 = uni.get(w1, 1.0)
        if c1 < min_bi or u1 < min_bi:
            continue
        uniq1 = bi_unique_next.get(w1, 1)
        lambda1 = (D * uniq1) / c1
        cands = []
        for w2, c in ctr.items():
            if c < min_bi:
                continue
            u2 = uni.get(w2, 1.0)
            p_cont = cont_bi.get(w2, 1) / total_cont
            p_kn = max(c - D, 0.0) / c1 + lambda1 * p_cont
            pmi = math.log2((c * total_tokens) / (u1 * u2))
            # Отсев случайного шума с отрицательным PMI и низкой вероятностью (убирает "new very" и т.п.)
            if pmi < -0.55 and p_kn < 0.035:
                continue
            if pmi < -1.2 and p_kn < 0.08:
                continue
            # Мягкий PMI tie-break без инверсии частых разговорных связок (good morning > good luck)
            pmi_mult = 0.86 + 0.14 * clamp(pmi / 4.0, -0.5, 1.2)
            kn_eff = (max(c - D, 0.5) * norm_scale) * pmi_mult * (0.80 + 0.20 * min(1.5, p_kn / max(p_cont, 1e-7) / 10.0))
            cands.append((kn_eff, w2, c / c1))
        if not cands:
            continue
        cands.sort(key=lambda x: x[0], reverse=True)
        top_max = limits['max_bi_next_top']
        cands = cands[:top_max]
        total_eff = sum(x[0] for x in cands)
        bi_scored.append((total_eff, w1, [(w2, eff) for eff, w2, _ in cands]))
        bi_prob_lookup[w1] = {w2: p for _, w2, p in cands}

    bi_scored.sort(key=lambda x: x[0], reverse=True)
    top_bi_keys = limits['top_bi_keys']
    max_bi_next = limits['max_bi_next']
    bi_selected = []
    for idx, (total_eff, w1, items) in enumerate(bi_scored[: limits['max_bi_keys']]):
        trimmed = items if idx < top_bi_keys else items[:max_bi_next]
        bi_selected.append((w1, trimmed))

    # 3. Отбор триграмм с Kneser-Ney + conditional lift на нормализованной шкале
    tri_scored = []
    for (w1, w2), ctr in tri.items():
        c12 = sum(ctr.values())
        if c12 < min_tri:
            continue
        p_bi_w2 = bi_prob_lookup.get(w2)
        cands = []
        for w3, c3 in ctr.items():
            if c3 < min_tri:
                continue
            p_tri = c3 / c12
            p_u3 = uni.get(w3, 1.0) / total_tokens
            p_base = max(p_bi_w2.get(w3, 0.0) if p_bi_w2 else 0.0, p_u3, 1e-7)
            lift = math.log2(p_tri / p_base)
            if lift < -0.35 and p_tri < 0.08:
                continue
            eff = (max(c3 - D, 0.5) * norm_scale) * clamp(1.0 + 0.14 * lift, 0.55, 1.75)
            cands.append((eff, w3))
        if not cands:
            continue
        cands.sort(key=lambda x: x[0], reverse=True)
        cands = cands[: limits['max_tri_next']]
        total_eff = sum(x[0] for x in cands)
        tri_scored.append((total_eff, w1, w2, [(w3, eff) for eff, w3 in cands]))

    tri_scored.sort(key=lambda x: x[0], reverse=True)
    tri_selected = [(w1, w2, items) for _, w1, w2, items in tri_scored[: limits['max_tri_keys']]]

    # 4. Отбор Verb -> Object skip-биграмм по Salience = (c^0.55) * max(0.5, PMI - 0.8)
    vo_scored = []
    vo_total = max(1.0, sum(sum(c.values()) for c in vo.values()))
    vo_obj_totals = collections.Counter()
    for v, ctr in vo.items():
        for obj, c in ctr.items():
            vo_obj_totals[obj] += c
    for v, ctr in vo.items():
        v_tot = sum(ctr.values())
        if v_tot < min_vo * 2:
            continue
        cands = []
        for obj, c in ctr.items():
            if c < min_vo:
                continue
            o_tot = vo_obj_totals.get(obj, 1.0)
            pmi = math.log2((c * vo_total) / (v_tot * o_tot))
            if pmi < 1.35:
                continue
            strength = (c ** 0.55) * max(0.5, pmi - 0.8)
            cands.append((strength, obj))
        if not cands:
            continue
        cands.sort(key=lambda x: x[0], reverse=True)
        cands = cands[: limits['max_vo_next']]
        vo_scored.append((v_tot, v, [(obj, s) for s, obj in cands]))

    vo_scored.sort(key=lambda x: x[0], reverse=True)
    vo_selected = [(v, items) for _, v, items in vo_scored[: limits['max_vo_keys']]]

    dt = time.perf_counter() - t0
    print(
        f'[{lang_id}] Selected in {dt:.1f}s -> '
        f'bi: {len(bi_selected):,} keys ({sum(len(x[1]) for x in bi_selected):,} pairs), '
        f'tri: {len(tri_selected):,} keys ({sum(len(x[2]) for x in tri_selected):,} triples), '
        f'vo: {len(vo_selected):,} verbs ({sum(len(x[1]) for x in vo_selected):,} pairs)',
        flush=True,
    )
    return bi_selected, tri_selected, vo_selected


def quantize_freq_u8(eff_freq):
    val = max(0.0, float(eff_freq))
    q = int(round((math.log(val + 1.0) / MAX_FREQ_LOG) * 255.0))
    return clamp(q, 1, 255)


def quantize_vo_u8(strength, max_strength):
    norm = clamp(strength / max(1e-6, max_strength), 0.0, 1.0)
    q = int(round(norm * 255.0))
    return clamp(q, 1, 255)


def pad4(b):
    rem = len(b) & 3
    return b if rem == 0 else b + (b'\x00' * (4 - rem))


def pack_ids(id_list, use_u16):
    fmt = f'<{len(id_list)}H' if use_u16 else f'<{len(id_list)}i'
    return pad4(struct.pack(fmt, *id_list))


def build_binary_payload(ru_pack, en_pack):
    ru_bi, ru_tri, ru_vo = ru_pack
    en_bi, en_tri, en_vo = en_pack

    ru_words_set = set()
    en_words_set = set()

    for w1, items in ru_bi:
        ru_words_set.add(w1)
        for w2, _ in items:
            ru_words_set.add(w2)
    for w1, w2, items in ru_tri:
        ru_words_set.add(w1)
        ru_words_set.add(w2)
        for w3, _ in items:
            ru_words_set.add(w3)
    for v, items in ru_vo:
        ru_words_set.add(v)
        for obj, _ in items:
            ru_words_set.add(obj)

    for w1, items in en_bi:
        en_words_set.add(w1)
        for w2, _ in items:
            en_words_set.add(w2)
    for w1, w2, items in en_tri:
        en_words_set.add(w1)
        en_words_set.add(w2)
        for w3, _ in items:
            en_words_set.add(w3)
    for v, items in en_vo:
        en_words_set.add(v)
        for obj, _ in items:
            en_words_set.add(obj)

    # Строгая сортировка по кодовым точкам Unicode (идентична UTF-16 `<` в JS для BMP)
    ru_words = sorted(ru_words_set)
    en_words = sorted(en_words_set)
    ru_word_count = len(ru_words)
    en_word_count = len(en_words)
    vocab_size = ru_word_count + en_word_count

    word_to_id = {}
    for idx, w in enumerate(ru_words):
        word_to_id[w] = idx
    for idx, w in enumerate(en_words):
        word_to_id[w] = ru_word_count + idx

    use_u16 = vocab_size <= 65535
    flags = 0 if use_u16 else 1

    # 1. Биграммы (сортировка ключей по wordId)
    bi_rows = []
    for w1, items in ru_bi + en_bi:
        wid1 = word_to_id[w1]
        entries = [(word_to_id[w2], quantize_freq_u8(eff)) for w2, eff in items]
        bi_rows.append((wid1, entries))
    bi_rows.sort(key=lambda x: x[0])

    bi_key_ids = []
    bi_counts = bytearray()
    bi_next_ids = []
    bi_weights = bytearray()
    for wid1, entries in bi_rows:
        bi_key_ids.append(wid1)
        bi_counts.append(len(entries))
        for wid2, q in entries:
            bi_next_ids.append(wid2)
            bi_weights.append(q)

    # 2. Триграммы (сортировка ключей по (w1Id, w2Id))
    tri_rows = []
    for w1, w2, items in ru_tri + en_tri:
        wid1 = word_to_id[w1]
        wid2 = word_to_id[w2]
        entries = [(word_to_id[w3], quantize_freq_u8(eff)) for w3, eff in items]
        tri_rows.append((wid1, wid2, entries))
    tri_rows.sort(key=lambda x: (x[0], x[1]))

    tri_key_w1 = []
    tri_key_w2 = []
    tri_counts = bytearray()
    tri_next_ids = []
    tri_weights = bytearray()
    for wid1, wid2, entries in tri_rows:
        tri_key_w1.append(wid1)
        tri_key_w2.append(wid2)
        tri_counts.append(len(entries))
        for wid3, q in entries:
            tri_next_ids.append(wid3)
            tri_weights.append(q)

    # 3. Verb -> Object skip-биграммы (сортировка ключей по verb wordId)
    all_vo = ru_vo + en_vo
    all_vo_strengths = [s for _, items in all_vo for _, s in items]
    max_vo_strength = max(all_vo_strengths) if all_vo_strengths else 1.0
    # 99.5-й перцентиль, чтобы единичные выбросы не сжимали шкалу
    if len(all_vo_strengths) > 200:
        all_vo_strengths.sort()
        max_vo_strength = all_vo_strengths[int(len(all_vo_strengths) * 0.995)]

    vo_rows = []
    for v, items in all_vo:
        vid = word_to_id[v]
        entries = [(word_to_id[obj], quantize_vo_u8(s, max_vo_strength)) for obj, s in items]
        vo_rows.append((vid, entries))
    vo_rows.sort(key=lambda x: x[0])

    vo_key_ids = []
    vo_counts = bytearray()
    vo_obj_ids = []
    vo_weights = bytearray()
    for vid, entries in vo_rows:
        vo_key_ids.append(vid)
        vo_counts.append(len(entries))
        for oid, q in entries:
            vo_obj_ids.append(oid)
            vo_weights.append(q)

    words_bytes = '\n'.join(ru_words + en_words).encode('utf-8')
    words_padded = pad4(words_bytes)

    header = struct.pack(
        '<4sHH10ifI',
        MAGIC,
        VERSION,
        flags,
        ru_word_count,
        en_word_count,
        len(words_bytes),
        len(words_padded),
        len(bi_key_ids),
        len(bi_next_ids),
        len(tri_key_w1),
        len(tri_next_ids),
        len(vo_key_ids),
        len(vo_obj_ids),
        MAX_FREQ_LOG,
        0,
    )
    assert len(header) == HEADER_SIZE

    raw = b''.join([
        header,
        words_padded,
        pack_ids(bi_key_ids, use_u16),
        pad4(bytes(bi_counts)),
        pack_ids(bi_next_ids, use_u16),
        pad4(bytes(bi_weights)),
        pack_ids(tri_key_w1, use_u16),
        pack_ids(tri_key_w2, use_u16),
        pad4(bytes(tri_counts)),
        pack_ids(tri_next_ids, use_u16),
        pad4(bytes(tri_weights)),
        pack_ids(vo_key_ids, use_u16),
        pad4(bytes(vo_counts)),
        pack_ids(vo_obj_ids, use_u16),
        pad4(bytes(vo_weights)),
    ])
    meta = {
        'vocab_size': vocab_size,
        'ru_words': ru_word_count,
        'en_words': en_word_count,
        'use_u16': use_u16,
        'bi_keys': len(bi_key_ids),
        'bi_entries': len(bi_next_ids),
        'tri_keys': len(tri_key_w1),
        'tri_entries': len(tri_next_ids),
        'vo_keys': len(vo_key_ids),
        'vo_entries': len(vo_obj_ids),
        'raw_bytes': len(raw),
    }
    return raw, meta


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--keep-temp', action='store_true', help='Не удалять temp/ngrams_corpora')
    args = parser.parse_args()

    t_start = time.perf_counter()
    os.makedirs(DATA_DIR, exist_ok=True)
    forbidden_5grams = load_benchmark_5grams(ROOT)
    print(f'[decontam] Loaded {len(forbidden_5grams):,} forbidden 5-grams (dev + holdout)', flush=True)

    ru_vocab, en_vocab = load_valid_vocabs()
    stats = ingest_corpora(ru_vocab, en_vocab, forbidden_5grams)

    # Автоподбор масштаба покрытия под жёсткий бюджет <= 850 КБ gz
    base_ru = {
        'min_bi': 5.0,
        'max_bi_keys': 15500,
        'top_bi_keys': 3500,
        'max_bi_next_top': 10,
        'max_bi_next': 6,
        'min_tri': 4.0,
        'max_tri_keys': 25000,
        'max_tri_next': 4,
        'min_vo': 3.0,
        'max_vo_keys': 3000,
        'max_vo_next': 10,
    }
    base_en = {
        'min_bi': 6.0,
        'max_bi_keys': 12500,
        'top_bi_keys': 3000,
        'max_bi_next_top': 12,
        'max_bi_next': 6,
        'min_tri': 5.0,
        'max_tri_keys': 23000,
        'max_tri_next': 4,
        'min_vo': 3.5,
        'max_vo_keys': 1800,
        'max_vo_next': 10,
    }

    best_gz = None
    best_meta = None
    best_packs = None
    scale = 1.0

    for attempt in range(6):
        lim_ru = dict(base_ru)
        lim_en = dict(base_en)
        for lim in (lim_ru, lim_en):
            lim['max_bi_keys'] = max(6000, int(round(lim['max_bi_keys'] * scale)))
            lim['top_bi_keys'] = max(1500, int(round(lim['top_bi_keys'] * scale)))
            lim['max_tri_keys'] = max(9000, int(round(lim['max_tri_keys'] * scale)))
            lim['max_vo_keys'] = max(800, int(round(lim['max_vo_keys'] * scale)))

        ru_pack = score_and_select_language('ru', stats['ru'], lim_ru)
        en_pack = score_and_select_language('en', stats['en'], lim_en)
        raw, meta = build_binary_payload(ru_pack, en_pack)
        gz = gzip.compress(raw, compresslevel=9)
        gz_kb = len(gz) / 1024.0
        print(
            f'[pack attempt {attempt + 1}] scale={scale:.3f} -> '
            f'raw={len(raw) / 1024:.1f} KB, gz={gz_kb:.1f} KB '
            f'(vocab={meta["vocab_size"]:,}, bi={meta["bi_keys"]:,}/{meta["bi_entries"]:,}, '
            f'tri={meta["tri_keys"]:,}/{meta["tri_entries"]:,}, vo={meta["vo_keys"]:,}/{meta["vo_entries"]:,})',
            flush=True,
        )

        if len(gz) <= MAX_GZ_BYTES:
            best_gz = gz
            best_meta = meta
            best_packs = (ru_pack, en_pack)
            if len(gz) >= TARGET_GZ_BYTES - 40 * 1024 or attempt >= 3:
                break
            # Есть заметный запас — аккуратно расширим покрытие ближе к 835 KB
            scale *= min(1.22, math.sqrt(TARGET_GZ_BYTES / max(1, len(gz))))
        else:
            scale *= (TARGET_GZ_BYTES / len(gz)) * 0.96

    if best_gz is None:
        raise RuntimeError('Failed to fit ngrams.bin.gz into 850 KB gz budget!')

    with open(OUT_PATH, 'wb') as out:
        out.write(best_gz)

    # Диагностическая печать примеров (контроль качества без Tatoeba-шума)
    ru_b, ru_t, ru_v = best_packs[0]
    en_b, en_t, en_v = best_packs[1]
    bi_dict = {w: [x[0] for x in items[:6]] for w, items in ru_b + en_b}
    tri_dict = {(w1, w2): [x[0] for x in items[:4]] for w1, w2, items in ru_t + en_t}
    vo_dict = {v: [x[0] for x in items[:6]] for v, items in ru_v + en_v}
    print('\n[quality samples]', flush=True)
    for k in ('new', 'the', 'good', 'доброе', 'доброго', 'спасибо', 'по'):
        print(f'  BI {k!r}: {bi_dict.get(k, [])}', flush=True)
    for k in (('на', 'самом'), ('в', 'новом'), ('looking', 'forward'), ('as', 'soon')):
        print(f'  TRI {k}: {tri_dict.get(k, [])}', flush=True)
    for k in ('отправить', 'оплатить', 'подготовить', 'купить', 'send', 'fix', 'deploy', 'schedule'):
        print(f'  VO {k!r}: {vo_dict.get(k, [])}', flush=True)

    total_edges = best_meta['bi_entries'] + best_meta['tri_entries'] + best_meta['vo_entries']
    print(
        f'\n[build_ngrams] Saved {OUT_PATH} ({len(best_gz):,} bytes = {len(best_gz) / 1024:.1f} KB gz, '
        f'{best_meta["raw_bytes"] / 1024:.1f} KB raw) in {time.perf_counter() - t_start:.1f}s\n'
        f'  Vocab         : {best_meta["vocab_size"]:,} (RU {best_meta["ru_words"]:,} / EN {best_meta["en_words"]:,}, u16={best_meta["use_u16"]})\n'
        f'  Bigrams       : {best_meta["bi_keys"]:,} keys / {best_meta["bi_entries"]:,} pairs\n'
        f'  Trigrams      : {best_meta["tri_keys"]:,} keys / {best_meta["tri_entries"]:,} triples\n'
        f'  Verb->Object  : {best_meta["vo_keys"]:,} verbs / {best_meta["vo_entries"]:,} pairs\n'
        f'  Total edges   : {total_edges:,}',
        flush=True,
    )

    if not args.keep_temp:
        shutil.rmtree(CORPUS_DIR, ignore_errors=True)
        print('[build_ngrams] Cleaned up temp/ngrams_corpora/', flush=True)


if __name__ == '__main__':
    main()
