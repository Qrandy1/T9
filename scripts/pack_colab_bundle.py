#!/usr/bin/env python3
"""
Упаковывает минимальный входной архив (~4.4 МБ) для обучения Neural Reranker v2 в Google Colab T4.
Включает только скрипт обучения, словари, dev/validation для 5-грамм деконтаминации и bundle_manifest.json.
Закрытый релизный тест (scripts/release_test/) НИКОГДА не включается в архив (M2).
"""

import argparse
import hashlib
import json
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_OUT = os.path.join(ROOT, 't9_colab_bundle.zip')

BUNDLE_FILES = [
    'scripts/train_neural_lm.py',
    'data/ru_dict.txt.gz',
    'data/en_dict.txt.gz',
    'data/ngrams.bin.gz',
    'data/bigrams.json',
    'data/starter_trigrams.json',
    'data/modern_dict.json',
    'data/slang_dict.json',
    'scripts/benchmark_ksr.js',
    'scripts/benchmark_predict.js',
    'scripts/holdout/ksr.json',
    'scripts/holdout/predict.json',
]


def _sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def pack_bundle(out_path):
    # Жёсткий запрет на попадание закрытого релизного теста в архив Colab (M2)
    for rel in BUNDLE_FILES:
        norm_rel = rel.replace('\\', '/').lower()
        if 'release_test' in norm_rel:
            raise RuntimeError(f'Forbidden closed release test file in Colab bundle: {rel}')

    missing = [rel for rel in BUNDLE_FILES if not os.path.exists(os.path.join(ROOT, rel))]
    if missing:
        print('[ERROR] Missing required bundle files:', file=sys.stderr)
        for rel in missing:
            print(f'  - {rel}', file=sys.stderr)
        sys.exit(1)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    tmp_path = out_path + '.tmp'
    total_raw = 0
    manifest_files = {}
    with zipfile.ZipFile(tmp_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel in BUNDLE_FILES:
            abs_path = os.path.join(ROOT, rel)
            size = os.path.getsize(abs_path)
            digest = _sha256_file(abs_path)
            total_raw += size
            manifest_files[rel] = {'bytes': size, 'sha256': digest}
            zf.write(abs_path, arcname=rel)
            print(f'  + {rel:<32s} {size / 1024.0:8.1f} KB  sha256={digest[:12]}')

        manifest_payload = {
            'schemaVersion': 2,
            'excludesClosedReleaseTest': True,
            'files': manifest_files,
        }
        zf.writestr('bundle_manifest.json', json.dumps(manifest_payload, ensure_ascii=False, indent=2) + '\n')
    os.replace(tmp_path, out_path)
    zip_size = os.path.getsize(out_path)
    print(f'\n[ok] Packed {len(BUNDLE_FILES)} files + bundle_manifest.json ({total_raw / 1e6:.2f} MB raw) -> {out_path} ({zip_size / 1e6:.2f} MB zip)')


def main():
    parser = argparse.ArgumentParser(description='Pack minimal Colab input archive for T9 Neural Reranker v2')
    parser.add_argument('--out', type=str, default=DEFAULT_OUT, help='Output zip path (default: t9_colab_bundle.zip)')
    args = parser.parse_args()
    pack_bundle(args.out)


if __name__ == '__main__':
    main()
