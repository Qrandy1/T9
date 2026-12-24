"""Actual-use receipts for the isolated, synthetic G1--G3 prepare transaction.

This is deliberately NOT a completed v1 release registry or an M2 neural-training
cache. It reuses the established registry's byte/path/rights/count primitives,
records the actual stage outputs, and binds a separately named prepare fingerprint.
No old benchmark/corpus/cache/model is consulted; the production trainer is never
imported. See the report for remaining G4--G7 evidence.
"""
from __future__ import annotations

import gzip
import hashlib
import importlib.util
import os
import platform
import stat
import tempfile
import unicodedata
import zlib
from pathlib import Path


_HERE = Path(__file__).resolve().parent
_REPO = _HERE.parent.parent
_REGISTRY_PATH = _HERE.parent / 'clean-corpus-registry' / 'validate_registry.py'
_spec = importlib.util.spec_from_file_location('clean_corpus_registry_v1', _REGISTRY_PATH)
if _spec is None or _spec.loader is None:
    raise RuntimeError('existing clean-corpus registry validator unavailable')
registry = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(registry)

BASE_COMMIT = '238bb550b74224400c3ff9ffb8433b5028cfbf1a'
RECEIPT_VERSION = 1
PHASE = 'g1-g3-synthetic-prepare-v1'
M2_PREPARE_PROTOCOL = 't9-clean-prepare-m2-projection-v1'
SPECIALS = ['<pad>', '<unk>', '<bos>', '<comma>', '<num>']
DICT_NAMES = ('ru_dict.txt.gz', 'en_dict.txt.gz', 'modern_dict.json',
              'slang_dict.json', 'bigrams.json', 'starter_trigrams.json')
ARTIFACT_NAMES = {'ru_dict.txt.gz', 'en_dict.txt.gz', 'word_forms.json',
                  'ngrams.bin.gz', 'ngram_counts.json', 'vocab_order.txt'}
ARTIFACT_ROLES = {
    'ru_dict.txt.gz': 'dictionary', 'en_dict.txt.gz': 'dictionary',
    'word_forms.json': 'dictionary', 'ngrams.bin.gz': 'ngram',
    'ngram_counts.json': 'ngram', 'vocab_order.txt': 'vocab_order',
}
REQUIRED_CODE_FILES = {
    'research/clean-corpus-pilot/' + p for p in
    ('run_pilot.py', 'intake.py', 'preprocess.py', 'artifacts.py', 'receipts.py')
} | {'research/clean-corpus-registry/validate_registry.py',
     'research/clean-corpus-registry/registry.schema.json',
     'scripts/train_neural_lm.py', 'scripts/TRAINING_PROTOCOL.md'}
ALLOWED_CODE_FILES = REQUIRED_CODE_FILES
META = {
    'manifest': 'evidence/input/manifest.json',
    'config': 'evidence/config.json',
    'code_manifest': 'evidence/code-manifest.json',
    'processed': 'evidence/processed.json',
    'train': 'evidence/train.json',
    'internal_val': 'evidence/internal-val.json',
    'artifact_summary': 'evidence/artifact-summary.json',
    'm2_prepare': 'evidence/m2-prepare.json',
}

ReceiptError = registry.RegistryError
require = registry.require
canonical = registry.canonical
sha256 = registry.sha256


def digest(value):
    return sha256(canonical(value))


def _json(reader, relative):
    data = _bytes(reader, relative)
    value = registry.strict_json(data, relative)
    require(canonical(value) == data, relative, 'expected canonical JSON bytes (not alterable formatting)')
    return value, data


def _bytes(reader, relative):
    # The current prototype is deliberately small/synthetic. Reject oversize
    # evidence instead of allocating arbitrary bytes or gzip bombs.
    with reader.open(relative) as fp:
        data = fp.read(registry.MAX_JSON + 1)
    require(len(data) <= registry.MAX_JSON, relative, 'prepare evidence exceeds bounded size')
    return data


def _root(path):
    path = Path(path).absolute()
    require(path.is_dir(), path, 'prepare output root missing/not directory')
    # v1 protects relative traversal. Additionally refuse any symlink/reparse
    # ancestors of this explicitly chosen snapshot root.
    for component in (path, *path.parents):
        info = component.lstat()
        require(not stat.S_ISLNK(info.st_mode) and not
                (getattr(info, 'st_file_attributes', 0) & 0x400), path,
                'symlink/reparse snapshot root forbidden')
    return path


def _inventory(root):
    result, observed_dirs = set(), set()
    for parent, directories, filenames in os.walk(root, followlinks=False):
        for name in directories:
            p = Path(parent) / name
            info = p.lstat()
            require(stat.S_ISDIR(info.st_mode) and not stat.S_ISLNK(info.st_mode) and not
                    (getattr(info, 'st_file_attributes', 0) & 0x400), p,
                    'unsafe output directory')
            observed_dirs.add(p.relative_to(root).as_posix())
        for name in filenames:
            p = Path(parent) / name
            info = p.lstat()
            require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and not
                    (getattr(info, 'st_file_attributes', 0) & 0x400), p,
                    'unsafe output file')
            rel = p.relative_to(root).as_posix()
            registry.relative_path(rel, 'output inventory')
            result.add(rel)
    registry.distinct([x.casefold() for x in result | observed_dirs], 'output path aliases')
    expected_dirs = {part.as_posix() for path in result for part in Path(path).parents if part != Path('.')}
    require(observed_dirs == expected_dirs, 'receipt inventory', 'unexpected empty/undeclared directory')
    return result


def _identity(info):
    # atime is intentionally omitted: our own reads may update it.
    return (info.st_dev, info.st_ino, info.st_mode, info.st_nlink, info.st_size,
            info.st_mtime_ns, info.st_ctime_ns)


def _identity_snapshot(root):
    """Metadata only; never open a regular file before G1 rights preflight.

    Capture the root, directories and files through no-follow stat where the
    platform permits. This is a consistency check for a trusted private,
    immutable snapshot, not an adversarial filesystem locking protocol.
    """
    files = _inventory(root)
    directories = {part.as_posix() for path in files for part in Path(path).parents
                   if part != Path('.')}
    expected = files | directories
    identities = {}
    def checked(info, path, directory):
        require((stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)) and
                (directory or info.st_nlink == 1) and not
                (getattr(info, 'st_file_attributes', 0) & 0x400), path,
                'unsafe or replaced snapshot entry')
        return _identity(info)
    if (os.open in os.supports_dir_fd and os.stat in os.supports_dir_fd and
            hasattr(os, 'O_NOFOLLOW')):
        flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
        root_fd = os.open(root, flags)
        try:
            identities['.'] = checked(os.fstat(root_fd), '.', True)
            for path in sorted(expected):
                parts = path.split('/')
                fd, opened = root_fd, []
                try:
                    for part in parts[:-1]:
                        fd = os.open(part, flags, dir_fd=fd)
                        opened.append(fd)
                    info = os.stat(parts[-1], dir_fd=fd, follow_symlinks=False)
                    identities[path] = checked(info, path, path in directories)
                finally:
                    for handle in reversed(opened):
                        os.close(handle)
        finally:
            os.close(root_fd)
    else:
        # v1 fallback also requires a trusted, nonconcurrently writable snapshot.
        identities['.'] = checked(root.lstat(), '.', True)
        for path in sorted(expected, key=lambda x: (x.count('/'), x)):
            identities[path] = checked((root / path).lstat(), path, path in directories)
    return files, identities


def _final_byte_pass(root, reader, entries, receipt_bytes, initial):
    """Rebind all final paths to the identities and digests actually observed.

    Detect replacement/changes after initial reads, including same-name rename
    during replay or final inventory. Re-open with registry EvidenceRoot and
    compare the FD's identity BEFORE reading. A hostile same-UID writer could
    still mutate after the last check; operator must keep the snapshot private.
    """
    expected = dict(entries)
    expected['receipts.json'] = _entry('receipts.json', 'receipt', receipt_bytes)
    files, identities = _identity_snapshot(root)
    require(files == set(expected), 'receipt',
            'unexpected/missing output file (including legacy fallback or partially written result)')
    require((files, identities) == initial, 'receipt', 'snapshot identity changed during verification')
    for path in sorted(expected):
        row = expected[path]
        observed, nbytes = hashlib.sha256(), 0
        with reader.open(path) as fp:
            require(_identity(os.fstat(fp.fileno())) == identities[path], path,
                    'snapshot entry changed before final byte pass')
            while True:
                block = fp.read(1024 * 1024)
                if not block:
                    break
                nbytes += len(block)
                require(nbytes <= row['bytes'], path, 'changed byte length during final pass')
                observed.update(block)
            require(_identity(os.fstat(fp.fileno())) == identities[path], path,
                    'snapshot entry changed during final byte pass')
        require(nbytes == row['bytes'] and observed.hexdigest() == row['sha256'], path,
                'final byte pass SHA-256 mismatch')
    require(_identity_snapshot(root) == initial, 'receipt', 'snapshot identity changed after final byte pass')


def _write(root, relative, data):
    # G1 already implements descriptor-relative exclusive creation under a
    # pinned directory, including mkdir/open with O_NOFOLLOW. Do not call
    # Path.mkdir(parents=True) before checking symlinks: that could create
    # directories outside the staging root even if subsequent checks reject.
    from intake import _Root, IntakeError
    registry.relative_path(relative, 'receipt write path')
    require(type(data) is bytes and bool(data), relative, 'expected observed receipt bytes')
    try:
        with _Root(root) as writer:
            writer.write_new(relative, data)
    except IntakeError as exc:
        raise ReceiptError(f'{relative}: secure receipt creation refused ({exc})') from None
    return data


def _entry(relative, role, data):
    registry.relative_path(relative, 'receipt file path')
    require(type(data) is bytes and len(data) > 0, relative, 'expected observed nonempty bytes')
    return {'path': relative, 'role': role, 'classification': 'synthetic',
            'bytes': len(data), 'sha256': sha256(data)}


def _code_and_config(config, code_manifest, check_current=True):
    registry.obj(config, ('preprocess', 'artifacts'), 'config')
    require(type(config['preprocess']) is dict and type(config['artifacts']) is dict,
            'config', 'expected preprocess/artifacts objects')
    registry.obj(code_manifest, ('base_commit', 'files', 'python'), 'code_manifest')
    require(code_manifest['base_commit'] == BASE_COMMIT, 'code_manifest', 'incorrect pinned pilot base')
    files = code_manifest['files']
    require(type(files) is dict and REQUIRED_CODE_FILES <= files.keys() <= ALLOWED_CODE_FILES,
            'code_manifest.files', 'incomplete or unexpected code dependency')
    python = registry.obj(code_manifest['python'], ('implementation', 'version', 'unicode', 'zlib'),
                          'code_manifest.python')
    for k in python:
        registry.string(python[k], 'code_manifest.python.' + k)
    for relative, expected in files.items():
        registry.relative_path(relative, 'code_manifest path')
        registry.match(expected, registry.HASH, 'code_manifest SHA-256')
        if check_current:
            # Paths are fixed by the code-level allowlist above, never taken
            # unchecked from receipts. Only source code is read, not trainer data.
            reader = registry.EvidenceRoot(_REPO)
            observed = _bytes(reader, relative)
            require(sha256(observed) == expected, relative, 'current code bytes differ from receipt')
    if check_current:
        require(python == python_context(), 'code_manifest.python', 'toolchain differs from receipt')


def python_context():
    return {'implementation': platform.python_implementation(), 'version': platform.python_version(),
            'unicode': unicodedata.unidata_version, 'zlib': zlib.ZLIB_RUNTIME_VERSION}


def _check_snapshot(snapshot):
    require(type(snapshot) is dict, 'intake', 'missing observed snapshot')
    manifest = snapshot['manifest']
    require(manifest['purpose'] == 'synthetic', 'intake', 'real inputs not permitted in this prepare prototype')
    require(snapshot['manifest_sha256'] == digest(manifest), 'intake', 'manifest digest mismatch')
    # Reuse G1 pure admission before consuming the snapshot. The runner has
    # already observed the bytes; this additionally fails closed if a direct
    # helper caller altered metadata after G1. It does NOT prove IO external
    # to these in-memory observations or constitute legal approval.
    from intake import validate_manifest, expected_snapshot, FIXTURE_LICENSE, parse_docs, IntakeError
    try:
        files, sources, admitted = validate_manifest(manifest, allow_synthetic=True)
    except IntakeError as exc:
        raise ReceiptError(f'G1 manifest preflight refused ({exc})') from None
    observed = snapshot['verified_bytes']
    require(set(observed) == set(files) and snapshot['validated_files'] == files,
            'intake', 'verified bytes do not exactly cover declared file entries')
    for fid, f in files.items():
        relative = registry.relative_path(f['path'], fid)
        require(relative != 'manifest.json', fid, 'raw manifest path collision')
        data = observed[fid]
        require(type(data) is bytes and len(data) == f['bytes'] and sha256(data) == f['sha256'],
                fid, 'materialized intake bytes differ from observed file entry')
        require(f['classification'] == 'synthetic', fid, 'non-synthetic intake evidence')
    # Genuine registry v1 source/license/decision binding semantics, not an
    # invented completed-release record. G1 already checked scope before reads.
    for source in sources.values():
        pin_fid = source['snapshot_file']
        pin = registry.strict_json(observed[pin_fid], pin_fid)
        require(canonical(pin) == canonical(expected_snapshot(source, list(admitted.values()), files)),
                pin_fid, 'source snapshot does not bind admitted shard members')
        for evidence in source['license']['primary_evidence']:
            require(observed[evidence['file']] == FIXTURE_LICENSE, evidence['file'],
                    'synthetic license evidence marker mismatch')
        fid = source['rights']['decision_file']
        decision = registry.strict_json(observed[fid], fid)
        require(canonical(decision) == canonical(registry.expected_decision(source, files)), fid,
                'rights decision sidecar fails existing registry binding')
    observes = snapshot['shard_observations']
    require(set(observes) == set(admitted), 'intake', 'actual shard observations incomplete or unexpected')
    for sid, row in observes.items():
        f = files[admitted[sid]['file']]
        require(row['sha256'] == f['sha256'] and row['bytes'] == f['bytes'], sid,
                'observed raw digest/bytes mismatch')
        registry.integer(row['records_seen'], sid + '.records_seen')
        try:
            actual_records = parse_docs(observed[admitted[sid]['file']], admitted[sid]['source'], sid)
        except IntakeError as exc:
            raise ReceiptError(f'{sid}: recorded shard no longer parses ({exc})') from None
        require(row['records_seen'] == len(actual_records), sid, 'observed raw record count mismatch')
    return files, admitted


def _validate_processed(snapshot, processed):
    require(processed['quota_ok'] is True, 'G2', 'language quota shortfall: no completed prepare receipt')
    dg = processed['digests']
    for key in ('train', 'internal_val', 'decisions', 'policy'):
        require(dg[key + '_sha256'] == digest(processed[key]), 'G2', key + ' digest mismatch')
    train, val = processed['train'], processed['internal_val']
    require(bool(train) and bool(val), 'G2', 'empty train/internal_val')
    for key in ('family_id', 'component_id'):
        require(not {d[key] for d in train} & {d[key] for d in val}, 'G2', key + ' overlap across split')
    require(not {digest(d['tokens']) for d in train} & {digest(d['tokens']) for d in val},
            'G2', 'exact normalized duplicate across split')
    seen = []
    for split_rows in (train, val):
        for row in split_rows:
            require(row['tokens'] == [w for sentence in row['sentences'] for w in sentence],
                    'G2', 'sentence and flattened token streams differ')
            token_counts = row['token_counts']
            require(token_counts['total'] == len(row['tokens']) ==
                    sum(token_counts[x] for x in registry.LANGS), 'G2', 'actual token count mismatch')
            seen.append((row['shard_id'], row['record_id'], row['ordinal']))
    registry.distinct(seen, 'G2 selected record identities')
    observations = snapshot['shard_observations']
    admitted = {s['id']: s for s in snapshot['manifest']['shards'] if s['disposition'] == 'admitted'}
    require(set(processed['shard_counts']) == set(observations), 'G2', 'unexpected/missing shard counts')
    for sid, obs in observations.items():
        counts = processed['shard_counts'][sid]
        require(counts['records_seen'] == obs['records_seen'], sid, 'G1/G2 record totals differ')
        decisions = [row for row in processed['decisions'] if row['shard_id'] == sid]
        require(len(decisions) == obs['records_seen'], sid, 'missing G2 decision rows')
        for split, rows in (('train', train), ('internal_val', val)):
            actual = [r for r in rows if r['shard_id'] == sid]
            total = {k: sum(r['token_counts'][k] for r in actual) for k in (*registry.LANGS, 'total')}
            require(counts[split]['records'] == len(actual) and counts[split]['lexical_tokens'] == total,
                    sid, 'G2 accepted split counters differ from rows')
        neural = admitted[sid]['neural_input']
        if neural is not None:
            actual = counts['train']['lexical_tokens']['total'] + counts['internal_val']['lexical_tokens']['total']
            require(actual <= neural['token_budget'], sid, 'accepted lexical tokens exceed approved shard budget')


def _read_artifacts(reader, summary):
    require(type(summary) is dict and set(summary['artifacts']) == ARTIFACT_NAMES,
            'G3', 'unexpected/missing artifact filenames (no legacy fallback)')
    files = {}
    for name in sorted(ARTIFACT_NAMES):
        recorded = summary['artifacts'][name]
        require(recorded['role'] == ARTIFACT_ROLES[name], name, 'unexpected artifact role')
        relative = 'artifacts/' + name
        data = _bytes(reader, relative)
        require(recorded['sha256'] == sha256(data) and recorded['bytes'] == len(data), name,
                'actual generated bytes do not match stage observation')
        if 'raw_sha256' in recorded:
            require(name.endswith('.gz'), name, 'raw hash only valid for gzip artifact')
            # Generated gzip outputs are tiny; guard expansion during inspection.
            import io
            with gzip.GzipFile(fileobj=io.BytesIO(data), mode='rb') as gz:
                raw = gz.read(registry.MAX_JSON + 1)
            require(len(raw) <= registry.MAX_JSON and sha256(raw) == recorded['raw_sha256'], name,
                    'decompressed artifact digest mismatch')
        files[relative] = _entry(relative, recorded['role'], data)
    vocab = _bytes(reader, 'artifacts/vocab_order.txt').decode('utf-8', errors='strict')
    require(vocab.endswith('\n'), 'vocab_order', 'LF-terminated ordered vocabulary required')
    words = vocab[:-1].split('\n')
    require(words[:len(SPECIALS)] == SPECIALS and all(w and '\r' not in w for w in words),
            'vocab_order', 'special token or word order malformed')
    registry.distinct(words, 'vocab order words')
    require(summary['counts']['vocab_order_sha256'] == sha256(vocab.encode('utf-8')) and
            summary['counts']['vocab_size'] == len(words), 'vocab_order', 'actual vocabulary bytes/count mismatch')
    return files


def _use_rows(summary, processed):
    """Use v1 actual-count units and aggregate checks on observed G3 rows.

    records_seen here counts train documents actually passed to G3, not all
    raw docs read by G1/G2; denominator/source decisions are preserved separately.
    """
    rows, seen = [], set()
    expected_shards = {sid: value for sid, value in processed['shard_counts'].items()
                       if value['train']['records'] > 0}
    for shard in summary['shards']:
        sid = shard['shard_id']
        require(sid in expected_shards and sid not in seen, 'G3', 'unknown or duplicate consumed train shard')
        seen.add(sid)
        expected = expected_shards[sid]
        count = expected['train']['lexical_tokens']
        require(shard['source_id'] == expected['source_id'] and shard['train_documents'] == expected['train']['records'] and
                shard['lexical_tokens'] == {key: count[key] for key in ('ru', 'en', 'total')} and count['other'] == 0,
                sid, 'G3 lexical data differs from actual G2 selected train rows')
        for unit, field, contributed in (
                ('lexical_tokens', 'lexical_tokens', 'train_documents'),
                ('ngram_valid_tokens', 'ngram_valid_tokens', 'ngram_contributing_documents'),
                ('vocab_scan_tokens', 'vocab_scan_tokens', 'vocab_contributing_documents')):
            counts = shard[field]
            by_language = {lang: counts.get(lang, 0) for lang in registry.LANGS}
            row = {'source': shard['source_id'], 'shard': shard['shard_id'],
                   'unit': unit, 'measurement': 'actual', 'repeat': 1,
                   'records_seen': shard['train_documents'],
                   'unique_records_seen': shard['train_documents'],
                   'records_contributing': shard[contributed],
                   'tokens_by_language': by_language, 'total_tokens': counts['total']}
            registry.counts(row, 'G3 stage actual-use row')
            require(all(by_language[lang] <= count[lang] for lang in registry.LANGS),
                    sid, 'G3 stage token count exceeds one-pass train lexical count')
            rows.append(row)
    require(seen == set(expected_shards), 'G3', 'missing consumed train shard')
    totals = registry.aggregate(rows)
    require(summary['counts']['train_documents'] == len(processed['train']),
            'G3', 'actual train document total mismatch')
    for unit, observed in totals.items():
        require(summary['counts'][unit] == {**{lang: observed['tokens_by_language'][lang]
                                                       for lang in ('ru', 'en')},
                                            'total': observed['total_tokens']},
                unit, 'global artifact counter differs from per-shard actual-use aggregate')
    return rows, totals


def _prepare_m2_projection(snapshot, processed, summary, config, code_manifest):
    """Canonical-hash binding analogous to M2, intentionally not native M2.

    The native protocol requires legacy normalization and production decontam
    inputs, plus different vocab-scan budgets and packed cache. None were run.
    Mark their absence instead of manufacturing a production digest/checkpoint.
    """
    manifest = snapshot['manifest']
    sources = {x['id']: x for x in manifest['sources']}
    files = snapshot['validated_files']
    source_rows = []
    for s in manifest['shards']:
        if s['disposition'] != 'admitted':
            continue
        sid = s['id']
        source = sources[s['source']]
        row = processed['shard_counts'][sid]
        source_rows.append({'source': s['source'], 'shard': sid, 'member': s['member'],
                            'revision': source['revision'],
                            'configured_neural_input': s['neural_input'],
                            'raw_sha256': snapshot['shard_observations'][sid]['sha256'],
                            'raw_bytes': snapshot['shard_observations'][sid]['bytes'],
                            'source_snapshot_sha256': files[source['snapshot_file']]['sha256'],
                            'rights_decision_sha256': files[source['rights']['decision_file']]['sha256'],
                            'records_seen': row['records_seen'],
                            'train': row['train'], 'internal_val': row['internal_val']})
    artifact_hashes = summary['artifacts']
    dict_hashes = {name: artifact_hashes[name]['sha256'] if name in artifact_hashes else '<missing>'
                   for name in DICT_NAMES}
    return {
        'protocol': M2_PREPARE_PROTOCOL,
        'production_m2_reference': {'protocol_version': 2,
                                    'normalization_version': 'fold_ru_v1_token_scan_v2',
                                    'inputs_manifest_hash': None,
                                    'reason': 'native trainer not run; production DEV/VALIDATION filter hashes not read'},
        'production_cache_compatible': False,
        'purpose': 'synthetic',
        'corpus_scale': None,  # no native trainer scaling, repeats, or packing
        'config_digest': digest(config), 'code_digest': digest(code_manifest),
        'input_digest': snapshot['manifest_sha256'],
        'corpus_sources_actual': source_rows,
        'normalization_policy_sha256': processed['digests']['policy_sha256'],
        'train_sha256': processed['digests']['train_sha256'],
        'internal_val_sha256': processed['digests']['internal_val_sha256'],
        'decisions_sha256': processed['digests']['decisions_sha256'],
        'decontamination': {'synthetic_filter_config_sha256': digest(config['preprocess']),
                             'production_decontam_filter_hash': None, 'closed_release_test_accessed': False},
        'dict_hashes': dict_hashes,
        'ngram_priority_input': {'file': 'ngrams.bin.gz', 'sha256': artifact_hashes['ngrams.bin.gz']['sha256']},
        'ngram_scope': 'actual generated binary only, no fallback',
        'special_tokens': SPECIALS,
        'target_ru_vocab': config['artifacts']['ru_vocab_cap'],
        'target_en_vocab': config['artifacts']['en_vocab_cap'],
        'vocab_order_sha256': artifact_hashes['vocab_order.txt']['sha256'],
        'vocab_partition': {'ru': summary['counts']['vocab_ru_count'],
                            'en': summary['counts']['vocab_en_count'],
                            'size': summary['counts']['vocab_size']},
        'cache_scope': 'prepared artifacts only, no packed neural cache, checkpoint, resume or export',
    }


def _stage_graph(snapshot, artifact_summary, entries):
    # Evidence paths are immutable roots. Edges expose actual consumption or
    # identity bindings separately from registry completed-training contracts.
    def path_for_input(fid):
        return 'evidence/input/' + snapshot['validated_files'][fid]['path']
    input_paths = sorted(path_for_input(fid) for fid in snapshot['validated_files'])
    raw_paths = [path_for_input(s['file']) for s in snapshot['manifest']['shards']
                 if s['disposition'] == 'admitted']
    graph = {path: [] for path in input_paths}
    graph[META['manifest']] = input_paths
    graph[META['config']] = []
    graph[META['code_manifest']] = []
    graph[META['processed']] = [META['manifest'], META['config'], META['code_manifest'], *raw_paths]
    graph[META['train']] = [META['processed']]
    graph[META['internal_val']] = [META['processed']]
    for name, row in artifact_summary['artifacts'].items():
        deps = row['dependencies']
        require(type(deps) is list and deps and len(deps) == len(set(deps)), name,
                'invalid or duplicate artifact dependencies')
        require(all(dep == 'train_docs' or dep in ARTIFACT_NAMES for dep in deps), name,
                'unknown/legacy artifact dependency')
        graph['artifacts/' + name] = [META['train'] if dep == 'train_docs' else 'artifacts/' + dep
                                     for dep in deps] + [META['config'], META['code_manifest']]
    graph[META['artifact_summary']] = [META['train'], *sorted('artifacts/' + n for n in ARTIFACT_NAMES)]
    graph[META['m2_prepare']] = [META['manifest'], META['config'], META['code_manifest'],
                                META['processed'], META['artifact_summary']]
    require(set(graph) == set(entries), 'graph', 'missing/undeclared artifact')
    visited, stack = set(), set()
    def dfs(path):
        require(path in graph, 'graph', 'unknown dependency')
        require(path not in stack, 'graph', 'cyclic artifact dependency')
        if path in visited:
            return
        stack.add(path)
        for dep in graph[path]:
            dfs(dep)
        stack.remove(path)
        visited.add(path)
    for path in graph:
        dfs(path)
    return [{'path': path, 'sha256': entries[path]['sha256'],
             'dependencies': [{'path': p, 'sha256': entries[p]['sha256']} for p in graph[path]]}
            for path in sorted(graph)]


def _receipt(snapshot, processed, artifact_summary, config, code_manifest, entries, m2):
    use_rows, totals = _use_rows(artifact_summary, processed)
    graph = _stage_graph(snapshot, artifact_summary, entries)
    input_digest, config_digest, code_digest = (snapshot['manifest_sha256'], digest(config), digest(code_manifest))
    m2_digest = digest(m2)
    cache_key = digest({'phase': PHASE, 'input_digest': input_digest, 'config_digest': config_digest,
                        'code_digest': code_digest, 'm2_prepare_digest': m2_digest,
                        'graph': graph})
    return {
        'schema_version': RECEIPT_VERSION, 'phase': PHASE, 'purpose': 'synthetic', 'state': 'complete',
        'production_cache_compatible': False, 'completed_registry_v1': False,
        'registry_contract': {'validator_sha256': code_manifest['files']['research/clean-corpus-registry/validate_registry.py'],
                              'reused': ['EvidenceRoot', 'relative_path', 'strict_json', 'canonical',
                                         'expected_decision', 'counts', 'aggregate'],
                              'not_claimed': 'completed v1 structure or release evidence; production filters/training/export absent'},
        'input_digest': input_digest, 'config_digest': config_digest, 'code_digest': code_digest,
        'm2_prepare_digest': m2_digest, 'cache_key': cache_key,
        'vocab_order_sha256': m2['vocab_order_sha256'],
        'files': [entries[path] for path in sorted(entries)], 'graph': graph,
        'g1': {'actual_shard_observations': snapshot['shard_observations'],
               'dispositions': snapshot['manifest']['shards']},
        'g2': {'actual_shard_counts': processed['shard_counts'],
               'actual_source_counts': processed['source_counts'], 'exclusion_counts': processed['exclusion_counts'],
               'digests': processed['digests']},
        'g3': {'actual_use': use_rows, 'totals_by_unit': totals, 'observed_artifact_counts': artifact_summary['counts'],
               'admitted_shards_not_consumed_train_only': sorted(
                   set(snapshot['shard_observations']) - {r['shard'] for r in use_rows})},
    }


def write_receipts(output_root, snapshot, processed, artifact_summary, config, code_manifest):
    """Materialize receipts from actual in-process observations, in a fresh staging directory."""
    root = _root(output_root)
    require(_inventory(root) == {'artifacts/' + n for n in ARTIFACT_NAMES}, root,
            'expected exact freshly generated artifact inventory, no legacy files or previous receipts')
    _code_and_config(config, code_manifest)
    _check_snapshot(snapshot)
    _validate_processed(snapshot, processed)
    reader = registry.EvidenceRoot(root)
    entries = _read_artifacts(reader, artifact_summary)
    for fid, f in snapshot['validated_files'].items():
        rel = 'evidence/input/' + f['path']
        data = _write(root, rel, snapshot['verified_bytes'][fid])
        entries[rel] = _entry(rel, f['role'], data)
    m2 = _prepare_m2_projection(snapshot, processed, artifact_summary, config, code_manifest)
    for key, value in (('manifest', snapshot['manifest']), ('config', config), ('code_manifest', code_manifest),
                       ('processed', processed), ('train', processed['train']),
                       ('internal_val', processed['internal_val']),
                       ('artifact_summary', artifact_summary), ('m2_prepare', m2)):
        rel = META[key]
        data = _write(root, rel, canonical(value))
        entries[rel] = _entry(rel, key, data)
    result = _receipt(snapshot, processed, artifact_summary, config, code_manifest, entries, m2)
    _write(root, 'receipts.json', canonical(result))
    return result


def _validate_receipts(output_root, expected_input_digest=None, expected_config_digest=None,
                       expected_code_digest=None, expected_cache_key=None):
    """Verify a frozen synthetic prepare snapshot; re-run G2/G3 from exact admitted bytes.

    Does not mutate the supplied snapshot. Temporary artifacts are recomputed
    independently and compared, then removed. Never loads existing neural cache.
    """
    from intake import load_manifest, intake
    from preprocess import preprocess
    from artifacts import build_artifacts

    root = _root(output_root)
    initial_identity = _identity_snapshot(root)
    reader = registry.EvidenceRoot(root)
    receipt, receipt_bytes = _json(reader, 'receipts.json')
    require(type(receipt) is dict and type(receipt.get('schema_version')) is int and
            receipt.get('schema_version') == RECEIPT_VERSION and receipt.get('phase') == PHASE and
            receipt.get('purpose') == 'synthetic' and receipt.get('state') == 'complete',
            'receipt', 'not a complete synthetic prepare receipt')
    for field, expectation in (('input_digest', expected_input_digest), ('config_digest', expected_config_digest),
                               ('code_digest', expected_code_digest), ('cache_key', expected_cache_key)):
        if expectation is not None:
            registry.match(expectation, registry.HASH, 'expected ' + field)
            require(receipt.get(field) == expectation, 'cache', field + ' mismatch; stale prepare output')
    entries = {}
    # Read only fixed metadata first. G1 verifies rights/source/shard metadata
    # before opening any raw bytes under evidence/input.
    values = {}
    for key in ('manifest', 'config', 'code_manifest'):
        path = META[key]
        values[key], data = _json(reader, path)
        entries[path] = _entry(path, key, data)
    config, code_manifest = values['config'], values['code_manifest']
    _code_and_config(config, code_manifest)
    input_root = root / 'evidence' / 'input'
    manifest = load_manifest(input_root)
    require(canonical(manifest) == canonical(values['manifest']), 'intake', 'copied manifest mismatch')
    # No user-controlled output file roles are trusted in this process.
    docs, snapshot = intake(input_root, manifest, allow_synthetic=True)
    _check_snapshot(snapshot)
    for fid, f in snapshot['validated_files'].items():
        rel = 'evidence/input/' + f['path']
        entries[rel] = _entry(rel, f['role'], snapshot['verified_bytes'][fid])
    # G1 has now verified every rights/evidence gate. Do not read any
    # normalized/materialized corpus evidence before this point.
    for key in ('processed', 'train', 'internal_val', 'artifact_summary', 'm2_prepare'):
        path = META[key]
        values[key], data = _json(reader, path)
        entries[path] = _entry(path, key, data)
    processed = preprocess(docs, config['preprocess'])
    _validate_processed(snapshot, processed)
    require(canonical(processed) == canonical(values['processed']), 'G2',
            'recomputed selection/split/counts differ from recorded actual-use evidence')
    for split in ('train', 'internal_val'):
        require(canonical(values[split]) == canonical(processed[split]), 'G2', 'materialized split bytes differ from selected rows')
    summary = values['artifact_summary']
    entries.update(_read_artifacts(reader, summary))
    # Rebuilding from frozen synthetic train rows validates not just the
    # recorded SHA but the semantics of output generation and dependencies.
    with tempfile.TemporaryDirectory(prefix='t9-prepare-verify-') as tmp:
        out = Path(tmp) / 'artifacts'
        replay_summary = build_artifacts(processed['train'], out, config['artifacts'])
        require(canonical(replay_summary) == canonical(summary), 'G3',
                'independent replay artifact bytes/actual counts differ')
        replay_entries = _read_artifacts(registry.EvidenceRoot(Path(tmp)), replay_summary)
        require(replay_entries == {p: f for p, f in entries.items() if p.startswith('artifacts/')},
                'G3', 'materialized output differs from replay')
    m2 = _prepare_m2_projection(snapshot, processed, summary, config, code_manifest)
    require(canonical(m2) == canonical(values['m2_prepare']), 'M2 prepare', 'actual dependency fingerprint mismatch')
    expected_receipt = _receipt(snapshot, processed, summary, config, code_manifest, entries, m2)
    require(canonical(receipt) == canonical(expected_receipt), 'receipt',
            'actual observations, file bytes, graph or fingerprint disagree')
    _final_byte_pass(root, reader, entries, receipt_bytes, initial_identity)
    return receipt


def validate_receipts(output_root, expected_input_digest=None, expected_config_digest=None,
                      expected_code_digest=None, expected_cache_key=None):
    """Public fail-closed verifier; reject malformed untrusted JSON/evidence gracefully."""
    try:
        return _validate_receipts(output_root, expected_input_digest, expected_config_digest,
                                  expected_code_digest, expected_cache_key)
    except (KeyError, TypeError, AttributeError, OverflowError, UnicodeError, RecursionError) as exc:
        raise ReceiptError(f"malformed prepare evidence ({type(exc).__name__})") from None
