"""Short-document-aware chunk sampler for clean G4 Neural V2 training.

The production DocumentChunkSampler (scripts/train_neural_lm.py) has two
hard-coded eligibility limits:

    if dlen < 8: continue
    while pos + 6 <= de:

On the real 2M-token conversation reserve G2 this silently skipped 129,040 of
255,860 train records (50.4%) and 602,726 of 2,000,000 lexical tokens (30.1%);
all skipped documents had encoded length 4-7 (BOS + 3-6 lexical tokens).

This subclass changes only window eligibility: a document needs at least two
encoded tokens to produce one input/target pair, and chunks are emitted while
at least two tokens remain. Sequence length (32), stride, causal-left thematic
extraction, document split and all model/loss code are inherited unchanged.
"""
from __future__ import annotations

import numpy as np

from g2_to_v2_adapter import _load_train_module

_T9 = _load_train_module()


class CleanDocumentChunkSampler(_T9.DocumentChunkSampler):
    MIN_DOC_TOKENS = 2
    MIN_WINDOW_TOKENS = 2
    sampler_version = "clean-short-doc-sampler-v1"

    def __init__(self, tokens, doc_starts, doc_langs, content_mask,
                 seq_len=32, max_topic=8, seed=42):
        self.tokens = tokens
        self.doc_starts = doc_starts
        self.doc_langs = doc_langs
        self.content_mask = content_mask
        self.seq_len = seq_len
        self.max_topic = max_topic
        self.seed = int(seed)
        self.rng = np.random.default_rng(self.seed)

        chunks_doc = []
        chunks_pos = []
        chunks_len = []
        valid_docs = []
        n_docs = len(doc_langs)
        stride = seq_len
        for d in range(n_docs):
            ds = int(doc_starts[d])
            de = int(doc_starts[d + 1])
            dlen = de - ds
            if dlen < self.MIN_DOC_TOKENS:
                continue
            doc_had_chunk = False
            pos = ds
            while pos + self.MIN_WINDOW_TOKENS <= de:
                clen = min(seq_len + 1, de - pos)
                if clen < self.MIN_WINDOW_TOKENS:
                    break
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
