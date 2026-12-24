"""Offline regression: N-gram vocabulary priority is a training-cache input."""
import gzip
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import train_neural_lm as trainer


class NgramManifestTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.data = self.root / 'data'
        self.data.mkdir()
        self.cache = self.root / 'cache'
        for name, words in [('ru_dict.txt.gz', 'синтез 1\nмакет 1\n'),
                            ('en_dict.txt.gz', 'widget 1\nfixture 1\n')]:
            (self.data / name).write_bytes(gzip.compress(words.encode(), mtime=0))
        self.bin = self.data / 'ngrams.bin.gz'
        self.txt = self.data / 'ngrams.txt.gz'

    def write_bin(self, ru='синтез', en='widget'):
        raw_words = (ru + '\n' + en).encode()
        header = bytearray(56)
        header[:4] = b'T9NG'
        struct.pack_into('<iii', header, 8, 1, 1, len(raw_words))
        self.bin.write_bytes(gzip.compress(bytes(header) + raw_words, mtime=0))

    def write_txt(self, ru='синтез', en='widget'):
        self.txt.write_bytes(gzip.compress(
            f'B\tru\t{ru}\t{ru}:1\nB\ten\t{en}\t{en}:1\n'.encode(), mtime=0))

    def manifest(self):
        return trainer.compute_training_inputs_manifest(root_dir=self.root, data_dir=self.data)

    def inputs(self):
        return trainer.load_reference_dictionaries(data_dir=self.data)

    def prepare(self):
        return trainer.build_vocab_and_corpus(
            *self.inputs(), root_dir=self.root, data_dir=self.data,
            corpus_dir=self.root / 'corpus', cache_dir=self.cache,
        )

    def save_cache(self, digest):
        self.cache.mkdir()
        words = trainer.SPECIAL_TOKENS + ['синтез', 'widget']
        vmeta = {
            'protocol_version': trainer.PROTOCOL_VERSION,
            'corpus_scale': 1.0,
            'inputs_manifest_hash': digest,
            'vocab_order_sha256': trainer.compute_vocab_order_hash(words),
            'words': words, 'ru_count': 1, 'en_count': 1,
            'counts': [1] * len(words),
        }
        (self.cache / 'vocab.json').write_text(json.dumps(vmeta), encoding='utf-8')
        np.savez(self.cache / 'corpus_packed.npz', tokens=np.array([5, 6]),
                 doc_starts=np.array([0, 1, 2]), doc_langs=np.array([0, 1]))
        return vmeta

    def test_binary_priority_changes_reject_stale_cache_and_checkpoint(self):
        self.write_bin()
        before = self.inputs()
        manifest, digest = self.manifest()
        vmeta = self.save_cache(digest)
        arch = {'vocab_size': len(vmeta['words'])}
        ckpt = dict(vmeta, arch=arch)
        # Same input is accepted both by the normal prepare path and checkpoint check.
        self.assertEqual(self.prepare()[0], vmeta['words'])
        trainer.validate_checkpoint_manifest(ckpt, arch, digest, vmeta['vocab_order_sha256'])
        self.write_bin('макет', 'fixture')
        after = self.inputs()
        self.assertIn('синтез', before[2])
        self.assertNotIn('синтез', after[2])
        self.assertIn('макет', after[2])
        self.assertIn('fixture', after[3])
        self.assertNotIn('widget', after[3])
        _, changed = self.manifest()
        # Stale cache must fail before any corpus download or training.
        with patch.object(trainer, 'download_file', side_effect=AssertionError('network forbidden')):
            with self.assertRaisesRegex(RuntimeError, 'inputs_manifest_hash'):
                self.prepare()
        self.assertNotEqual(digest, changed)
        with self.assertRaisesRegex(RuntimeError, 'inputs_manifest_hash'):
            trainer.validate_checkpoint_manifest(ckpt, arch, changed, vmeta['vocab_order_sha256'])

    def test_text_fallback_changes(self):
        self.write_txt()
        before = self.manifest()[1]
        self.assertIn('синтез', self.inputs()[2])
        self.write_txt('макет', 'fixture')
        self.assertIn('макет', self.inputs()[2])
        self.assertNotEqual(before, self.manifest()[1])

    def test_binary_precedence_and_presence_switch(self):
        missing = self.manifest()[1]
        self.write_txt()
        text = self.manifest()[1]
        self.write_bin()
        bin_hash = self.manifest()[1]
        self.assertEqual(len({missing, text, bin_hash}), 3)
        self.write_txt('макет', 'fixture')
        self.assertEqual(bin_hash, self.manifest()[1])
        self.assertIn('синтез', self.inputs()[2])
        self.bin.unlink()
        self.assertIn('макет', self.inputs()[2])
        self.assertNotEqual(bin_hash, self.manifest()[1])
        self.txt.unlink()
        self.assertEqual(missing, self.manifest()[1])

    def test_fresh_preparation_changes_actual_vocab(self):
        # Exercise the actual vocabulary builder on in-memory synthetic documents.
        # Neither the network nor a real corpus nor PyTorch training is needed.
        sources = [
            {'name': lang, 'lang': lang, 'url': 'synthetic:' + lang,
             'kind': 'synthetic', 'file': lang + '.parquet', 'token_budget': 100}
            for lang in ('ru', 'en')
        ]
        docs = {'ru': 'и в к с у о и а я в с к.',
                'en': 'i a i a i a i a i a i a.'}
        def synthetic_docs(src, corpus_dir):
            yield src['lang'], docs[src['lang']]
        with patch.object(trainer, 'CORPUS_SOURCES', sources), \
                patch.object(trainer, 'pq', object()), \
                patch.object(trainer, 'download_file', return_value=True), \
                patch.object(trainer, 'iter_source_documents', side_effect=synthetic_docs):
            self.write_bin()
            first = self.prepare()[0]
            old_hash = self.manifest()[1]
            self.write_bin('макет', 'fixture')
            with self.assertRaisesRegex(RuntimeError, 'inputs_manifest_hash'):
                self.prepare()
            second = trainer.build_vocab_and_corpus(
                *self.inputs(), root_dir=self.root, data_dir=self.data,
                corpus_dir=self.root / 'corpus', cache_dir=self.cache,
                rebuild_cache=True)[0]
            self.assertIn('синтез', first)
            self.assertIn('widget', first)
            self.assertNotIn('макет', first)
            self.assertIn('макет', second)
            self.assertIn('fixture', second)
            self.assertNotIn('синтез', second)
            self.assertNotEqual(first, second)
            self.assertNotEqual(old_hash, self.manifest()[1])
            self.assertEqual(self.prepare()[0], second)

    def test_previous_manifest_without_ngram_is_rejected(self):
        # Compute pre-fix v2 digest from the known original shape.
        import hashlib
        self.write_bin()
        manifest, digest = self.manifest()
        manifest.pop('ngram_priority_input', None)
        canon = json.dumps(manifest, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
        old = hashlib.sha256(canon.encode()).hexdigest()
        self.save_cache(old)
        with self.assertRaisesRegex(RuntimeError, 'inputs_manifest_hash'):
            self.prepare()


if __name__ == '__main__':
    unittest.main()
