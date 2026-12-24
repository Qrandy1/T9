#!/usr/bin/env python3
"""Read-only comparison with the identified historical Colab input archive.

Not a model provenance attestation. Never extracts, executes or prints members.
"""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile


DEFAULT_LOCK = Path(__file__).resolve().parents[1] / 'docs' / 'RELEASE_TRAINING_BUNDLE_LOCK.json'


def sha256_stream(stream):
    digest = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b''):
        digest.update(chunk)
    return digest.hexdigest()


def verify(archive, lock):
    expected = lock['archive']
    if archive.stat().st_size != expected['bytes']:
        raise ValueError('archive byte count mismatch')
    with archive.open('rb') as f:
        if sha256_stream(f) != expected['sha256']:
            raise ValueError('archive SHA-256 mismatch')
    with zipfile.ZipFile(archive) as z:
        names = z.namelist()
        members = lock['members']
        if len(names) != len(set(names)) or set(names) != set(members):
            raise ValueError('archive membership mismatch or duplicate member')
        for name, metadata in members.items():
            info = z.getinfo(name)
            if info.is_dir() or info.file_size != metadata['bytes']:
                raise ValueError('member size/type mismatch: ' + name)
            with z.open(info) as member:
                if sha256_stream(member) != metadata['sha256']:
                    raise ValueError('member SHA-256 mismatch: ' + name)
    return len(members)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    args = parser.parse_args()
    try:
        lock = json.loads(DEFAULT_LOCK.read_text(encoding='utf-8'))
        count = verify(args.archive, lock)
    except (OSError, ValueError, zipfile.BadZipFile) as exc:
        parser.exit(1, f'[FAIL] {exc}\n')
    print(f'[OK] {count}/{count} historical archive members matched.')
    print('INPUT_ARCHIVE_ONLY: actual training shards, weights lineage and rights are not verified.')


if __name__ == '__main__':
    main()
