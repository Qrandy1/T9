#!/usr/bin/env python3
"""Independent black-box G1--G3 safety and repeatability checks, synthetic only.

No production data, trainers, benchmarks, network or closed test are used. The
CLI is launched from an unrelated temporary cwd (including deliberate decoy
legacy names). A valid runner needs only the supplied synthetic snapshot.
"""
from __future__ import annotations

from collections import Counter
import gzip
import hashlib
import json
import os
import re
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import intake
import run_pilot

HERE = Path(__file__).resolve().parent
CLI = HERE / 'run_pilot.py'


def canonical_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, sort_keys=True,
                               separators=(',', ':')) + '\n', encoding='utf-8')


def tree_hashes(root):
    results = {}
    for path in sorted(root.rglob('*')):
        if path.is_file():
            if path.is_symlink():
                raise AssertionError(f'Unexpected symlink in output: {path.name}')
            results[path.relative_to(root).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
    return results


class RunnerIntegration(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='t9-pilot-integration-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.input = self.root / 'input'
        self.output = self.root / 'output'
        self.cwd = self.root / 'isolated-cwd'
        self.cwd.mkdir()
        made = self.cli('make-synthetic', '--root', self.input)
        self.assertEqual(made.returncode, 0, self.diag(made))
        self.assertTrue((self.input / 'manifest.json').is_file())

    @staticmethod
    def diag(result):
        return f'exit={result.returncode}\nstdout:\n{result.stdout}\nstderr:\n{result.stderr}'

    def cli(self, *args, seed='123', hook=None, timeout=30):
        env = {**os.environ, 'PYTHONDONTWRITEBYTECODE': '1', 'PYTHONHASHSEED': seed}
        command = [sys.executable, '-B']
        if hook is None:
            command.append(str(CLI))
        else:
            command.extend(['-c', hook, str(CLI)])
        command.extend(map(str, args))
        return subprocess.run(command, cwd=self.cwd, env=env, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              timeout=timeout, check=False)

    def prep_cli(self, out=None, inp=None, allow=True, **kwargs):
        command = ['prepare', '--input', inp or self.input,
                   '--output', out or self.output]
        if allow:
            command.append('--allow-synthetic')
        return self.cli(*command, **kwargs)

    def verify_cli(self, output=None, allow=True, **kwargs):
        args = ['verify', '--output', output or self.output]
        if allow:
            args.append('--allow-synthetic')
        return self.cli(*args, **kwargs)

    def assert_rejected(self, result, *, no_output=True):
        self.assertNotEqual(result.returncode, 0, self.diag(result))
        if no_output:
            self.assertFalse(self.output.exists(), 'Rejected run published an output directory')

    def read_manifest(self):
        return json.loads((self.input / 'manifest.json').read_text(encoding='utf-8'))

    def write_manifest(self, data):
        canonical_json(self.input / 'manifest.json', data)

    @staticmethod
    def raw_files(manifest):
        files = {f['id']: f for f in manifest['files']}
        return [files[s['file']] for s in manifest['shards'] if s.get('file') is not None]

    def test_synthetic_prepare_requires_explicit_opt_in(self):
        self.assert_rejected(self.prep_cli(allow=False))

    def test_synthetic_verify_requires_explicit_opt_in(self):
        result = self.prep_cli()
        self.assertEqual(result.returncode, 0, self.diag(result))
        before = tree_hashes(self.output)
        self.assert_rejected(self.verify_cli(allow=False), no_output=False)
        self.assertEqual(tree_hashes(self.output), before)

    def test_global_rights_gate_precedes_read_of_any_raw_shard(self):
        manifest = self.read_manifest()
        self.assertGreaterEqual(len(manifest['sources']), 2)
        # Even the first already-approved source may not be read if a later
        # source is blocked. Trap opens for every raw payload, not the evidence.
        names = {Path(f['path']).name for f in self.raw_files(manifest)}
        self.assertTrue(names)
        manifest['sources'][-1]['rights']['scopes']['text_use'] = 'blocked'
        self.write_manifest(manifest)
        hook = f'''
import os, runpy, sys
forbidden = {names!r}
def check(event, args):
    if event == 'open' and args and isinstance(args[0], (str, bytes)):
        name = os.path.basename(os.fsdecode(args[0]))
        if name in forbidden:
            os.write(2, b'QA_PRE_RIGHTS_RAW_OPEN\\n')
            raise RuntimeError('raw open before global rights approval')
sys.addaudithook(check)
script = sys.argv.pop(1)
sys.argv[0] = script
sys.path.insert(0, os.path.dirname(script))
runpy.run_path(script, run_name='__main__')
'''
        result = self.prep_cli(hook=hook)
        self.assert_rejected(result)
        self.assertNotIn('QA_PRE_RIGHTS_RAW_OPEN', self.diag(result))
        self.assertRegex((result.stdout + result.stderr).lower(), r'right|scope|approve|block')

    def test_raw_hash_mismatch_refused_without_output(self):
        manifest = self.read_manifest()
        p = self.input / self.raw_files(manifest)[0]['path']
        original = p.read_bytes()
        self.assertTrue(original)
        p.write_bytes(bytes([original[0] ^ 1]) + original[1:])  # same size, changed bytes
        result = self.prep_cli()
        self.assert_rejected(result)
        self.assertRegex((result.stdout + result.stderr).lower(), r'hash|sha.?256|digest')

    def test_unknown_shard_refused(self):
        manifest = self.read_manifest()
        manifest['shards'][0]['source'] = 'qa-unknown-source'
        self.write_manifest(manifest)
        self.assert_rejected(self.prep_cli())

    def test_unmanifested_shard_is_not_implicitly_discovered(self):
        unknown = self.input / 'raw/unregistered-qa-shard.jsonl'
        self.assertTrue(unknown.parent.is_dir())
        unknown.write_text('{"text":"synthetic decoy only"}\n', encoding='utf-8')
        self.assert_rejected(self.prep_cli())

    def test_traversal_refused(self):
        manifest = self.read_manifest()
        raw = self.raw_files(manifest)[0]
        p = self.input / raw['path']
        outside = self.root / 'outside.jsonl'
        outside.write_bytes(p.read_bytes())
        raw['path'] = '../outside.jsonl'
        self.write_manifest(manifest)
        self.assert_rejected(self.prep_cli())

    @unittest.skipUnless(os.name == 'posix', 'POSIX symlink semantics')
    def test_raw_symlink_identical_bytes_refused(self):
        p = self.input / self.raw_files(self.read_manifest())[0]['path']
        target = self.root / 'same-bytes.jsonl'
        target.write_bytes(p.read_bytes())
        p.unlink()
        p.symlink_to(target)
        self.assert_rejected(self.prep_cli())

    @unittest.skipUnless(os.name == 'posix', 'POSIX hardlink semantics')
    def test_raw_hardlink_identical_bytes_refused(self):
        p = self.input / self.raw_files(self.read_manifest())[0]['path']
        target = self.root / 'same-bytes.jsonl'
        target.write_bytes(p.read_bytes())
        p.unlink()
        os.link(target, p)
        self.assert_rejected(self.prep_cli())

    def test_same_input_reproducibility_and_legacy_decoys(self):
        first = self.prep_cli(seed='1')
        self.assertEqual(first.returncode, 0, self.diag(first))
        v = self.verify_cli()
        self.assertEqual(v.returncode, 0, self.diag(v))
        # A poisoned unrelated cwd must not act as any implicit legacy source.
        # These are tiny invented strings, never copies of old resources.
        for name in ('data/ru_dict.txt.gz', 'data/en_dict.txt.gz',
                     'data/ngrams.bin.gz', 'data/neural_lm.bin.gz',
                     'ngrams.txt.gz', 'checkpoints/best_model.pt', 'cache/vocab.json',
                     'corpus_packed.npz', 'embeddings.bin.gz'):
            decoy = self.cwd / name
            decoy.parent.mkdir(parents=True, exist_ok=True)
            decoy.write_bytes(b'QA synthetic non-resource decoy')
        other = self.root / 'repeat'
        second = self.prep_cli(out=other, seed='2')
        self.assertEqual(second.returncode, 0, self.diag(second))
        a, b = tree_hashes(self.output), tree_hashes(other)
        self.assertTrue(a, 'Runner produced no files')
        self.assertEqual(a, b, 'Different hash seed/path or legacy decoy changed the output')
        snapshot = a.copy()
        reuse = self.prep_cli(seed='88')
        self.assertEqual(reuse.returncode, 0, self.diag(reuse))
        self.assertEqual(tree_hashes(self.output), snapshot, 'Reused output was modified')

    def test_valid_prepare_never_reads_legacy_paths_or_opens_network(self):
        checked_repo = HERE.parents[1]
        # Put known legacy-like names in the unrelated current directory merely
        # as poison sentinels. An audit hook rejects path access or sockets;
        # unlike a digest-only comparison, unused reads also fail the test.
        for name in ('data/ru_dict.txt.gz', 'data/ngrams.bin.gz', 'cache/vocab.json',
                     'ngrams.txt.gz', 'embeddings.bin.gz', 'neural_lm.bin.gz'):
            path = self.cwd / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b'QA synthetic decoy, not a resource')
        forbidden = [str(checked_repo / 'data'), str(checked_repo / 'scripts'),
                     str(checked_repo / 'research/neural-error-detector'),
                     str(checked_repo / 'research/DeepSeek'), str(self.cwd / 'data'),
                     str(self.cwd / 'cache'), str(self.cwd / 'ngrams.txt.gz'),
                     str(self.cwd / 'embeddings.bin.gz'), str(self.cwd / 'neural_lm.bin.gz')]
        permitted_source_metadata = [str(checked_repo / 'scripts/train_neural_lm.py'),
                                     str(checked_repo / 'scripts/TRAINING_PROTOCOL.md')]
        hook = f'''
import os, runpy, sys
forbidden = {forbidden!r}
permitted_source_metadata = {permitted_source_metadata!r}
def check(event, args):
    if event.startswith('socket.'):
        os.write(2, b'QA_NETWORK_ACCESS\\n')
        raise RuntimeError('No socket operation allowed in offline prepare')
    if event == 'open' and args and isinstance(args[0], (str, bytes)):
        path = os.path.abspath(os.fsdecode(args[0]))
        if path not in permitted_source_metadata and any(path == p or path.startswith(p + os.sep) for p in forbidden):
            os.write(2, b'QA_LEGACY_ACCESS\\n')
            raise RuntimeError('Legacy path must not be opened')
sys.addaudithook(check)
script = sys.argv.pop(1)
sys.argv[0] = script
sys.path.insert(0, os.path.dirname(script))
runpy.run_path(script, run_name='__main__')
'''
        result = self.prep_cli(hook=hook)
        self.assertEqual(result.returncode, 0, self.diag(result))
        self.assertNotIn('QA_NETWORK_ACCESS', self.diag(result))
        self.assertNotIn('QA_LEGACY_ACCESS', self.diag(result))

    def test_changed_approved_input_invalidates_reuse(self):
        first = run_pilot.prepare(self.input, self.output, allow_synthetic=True)
        self.assertEqual(first['status'], 'prepared')
        snapshot = tree_hashes(self.output)
        changed = self.root / 'changed-approved-input'
        specs = run_pilot.synthetic_shard_specs()
        # Add one synthetic token to a document; the helper makes fresh matching
        # hashes/evidence. This is authorized SYNTHETIC-only changed bytes, not a
        # merely corrupted file (covered separately).
        item = specs[0]['documents'][0]
        item['text'] += ' выдуманотокен' if item['lang'] == 'ru' else ' inventedtoken'
        intake.make_synthetic_manifest(changed, specs)
        result = self.prep_cli(inp=changed)
        self.assert_rejected(result, no_output=False)
        self.assertEqual(tree_hashes(self.output), snapshot)
        second_output = self.root / 'changed-output'
        second = self.prep_cli(inp=changed, out=second_output)
        self.assertEqual(second.returncode, 0, self.diag(second))
        second_summary = json.loads(second.stdout)
        self.assertNotEqual(second_summary['input_digest'], first['input_digest'])
        self.assertNotEqual(second_summary['cache_key'], first['cache_key'])
        self.assertNotEqual(tree_hashes(second_output), snapshot,
                            'Valid changed bytes failed to invalidate output receipt')

    def test_approved_shard_token_budget_is_enforced(self):
        root = self.root / 'under-budget-fixture'
        specs = run_pilot.synthetic_shard_specs()
        specs[0]['token_budget'] = 1
        intake.make_synthetic_manifest(root, specs)
        result = self.prep_cli(inp=root)
        self.assert_rejected(result)
        self.assertRegex((result.stdout + result.stderr).lower(), r'budget|quota')

    def test_val_only_input_change_changes_receipt_not_artifacts(self):
        first = self.prep_cli()
        self.assertEqual(first.returncode, 0, self.diag(first))
        first_summary = json.loads(first.stdout)
        original = json.loads((self.output / 'evidence/processed.json').read_text(encoding='utf-8'))
        specs = run_pilot.synthetic_shard_specs()
        # Prefer an accepted isolated validation-family record. Keep the family
        # and record identity so its split rank stays constant; alter only the
        # lexical content of that one validation record.
        decisions = original['decisions']
        candidate = next(d for d in original['internal_val'] if
                         sum(x['component_id'] == d['component_id'] for x in decisions) == 1)
        doc = next(d for spec in specs for d in spec['documents'] if d['doc_id'] == candidate['doc_id'])
        text = doc['text']
        self.assertTrue(text.endswith('.'))
        extra = ' неповторимотокен' if doc['lang'] == 'ru' else ' unmatchedvaltoken'
        doc['text'] = text[:-1] + extra + '.'
        mutated = self.root / 'validation-only-mutated-input'
        intake.make_synthetic_manifest(mutated, specs)
        other = self.root / 'validation-only-mutated-output'
        second = self.prep_cli(inp=mutated, out=other)
        self.assertEqual(second.returncode, 0, self.diag(second))
        second_summary = json.loads(second.stdout)
        changed = json.loads((other / 'evidence/processed.json').read_text(encoding='utf-8'))
        self.assertEqual(original['train'], changed['train'], 'Validation-only perturbation moved or changed train rows')
        self.assertNotEqual(original['internal_val'], changed['internal_val'])
        self.assertEqual(tree_hashes(self.output / 'artifacts'), tree_hashes(other / 'artifacts'),
                         'Validation-only tokens influenced G3 artifacts')
        self.assertEqual(first_summary['vocab_order_sha256'], second_summary['vocab_order_sha256'])
        self.assertNotEqual(first_summary['input_digest'], second_summary['input_digest'])
        self.assertNotEqual(first_summary['cache_key'], second_summary['cache_key'])
        self.assertNotEqual(first_summary['m2_prepare_digest'], second_summary['m2_prepare_digest'])

    def test_changed_config_invalidates_reuse(self):
        run_pilot.prepare(self.input, self.output, allow_synthetic=True)
        before = tree_hashes(self.output)
        config = run_pilot.default_config()
        config['preprocess']['seed'] += 1
        with self.assertRaises((ValueError, RuntimeError, OSError)):
            run_pilot.prepare(self.input, self.output, allow_synthetic=True, config=config)
        self.assertEqual(tree_hashes(self.output), before)

    def test_language_quota_shortfall_refuses_generation(self):
        config = run_pilot.default_config()
        config['preprocess']['quotas']['train']['ru'] = {'min': 10000, 'max': 20000}
        with self.assertRaises((ValueError, RuntimeError, OSError)) as caught:
            run_pilot.prepare(self.input, self.output, allow_synthetic=True, config=config)
        self.assertRegex(str(caught.exception).lower(), r'quota|shortfall')
        self.assertFalse(self.output.exists())

    def test_existing_empty_output_is_not_adopted(self):
        self.output.mkdir()
        result = self.prep_cli()
        self.assert_rejected(result, no_output=False)
        self.assertTrue(self.output.is_dir())
        self.assertEqual(list(self.output.iterdir()), [])

    @unittest.skipUnless(os.name == 'posix', 'POSIX symlink semantics')
    def test_output_symlink_is_not_traversed(self):
        target = self.root / 'not-an-output'
        target.mkdir()
        marker = target / 'sentinel'
        marker.write_text('synthetic marker')
        before = tree_hashes(target)
        self.output.symlink_to(target, target_is_directory=True)
        result = self.prep_cli()
        self.assert_rejected(result, no_output=False)
        self.assertTrue(self.output.is_symlink())
        self.assertEqual(tree_hashes(target), before)

    def test_input_and_output_roots_must_be_disjoint(self):
        before = tree_hashes(self.input)
        result = self.prep_cli(out=self.input / 'nested-out')
        self.assert_rejected(result)
        self.assertEqual(tree_hashes(self.input), before)
        result = self.prep_cli(out=self.input)
        self.assert_rejected(result)
        self.assertEqual(tree_hashes(self.input), before)

    def test_existing_unverified_output_never_overwritten(self):
        self.output.mkdir()
        marker = self.output / 'do-not-touch'
        marker.write_bytes(b'partial synthetic output')
        before = tree_hashes(self.output)
        result = self.prep_cli()
        self.assert_rejected(result, no_output=False)
        self.assertEqual(tree_hashes(self.output), before)

    def test_injected_stage_failure_never_commits_then_retry(self):
        before = {p.name for p in self.root.iterdir()}
        with mock.patch.object(run_pilot, 'write_receipts', side_effect=RuntimeError('synthetic QA stage failure')):
            with self.assertRaises((ValueError, RuntimeError, OSError)):
                run_pilot.prepare(self.input, self.output, allow_synthetic=True)
        self.assertFalse(self.output.exists(), 'Failed pipeline published output')
        after = {p.name for p in self.root.iterdir()}
        self.assertEqual(before, after, 'Failed pipeline left an incomplete staging directory')
        r = self.prep_cli()
        self.assertEqual(r.returncode, 0, self.diag(r))
        verify = self.verify_cli()
        self.assertEqual(verify.returncode, 0, self.diag(verify))

    def test_atomic_publish_does_not_replace_late_occupied_target(self):
        original_publish = run_pilot._publish_no_replace
        def competing_writer(stage, target, **identities):
            target.mkdir()
            (target / 'new-other-output').write_text('synthetic concurrent writer')
            return original_publish(stage, target, **identities)
        with mock.patch.object(run_pilot, '_publish_no_replace', side_effect=competing_writer):
            with self.assertRaises((ValueError, RuntimeError, OSError)):
                run_pilot.prepare(self.input, self.output, allow_synthetic=True)
        self.assertEqual((self.output / 'new-other-output').read_text(), 'synthetic concurrent writer')
        self.assertEqual([p.name for p in self.output.iterdir()], ['new-other-output'])
        self.assertFalse(any(p.name.startswith('.output.partial-') for p in self.root.iterdir()))

    def test_staging_identity_swap_is_detected_and_foreign_stage_is_preserved(self):
        original_publish = run_pilot._publish_no_replace
        saved = self.root / 'saved-validated-stage'
        changed_path = []
        def swap_before_publish(stage, target, **identity):
            stage.rename(saved)
            stage.mkdir()
            (stage / 'foreign-marker').write_text('QA foreign synthetic stage')
            changed_path.append(stage)
            return original_publish(stage, target, **identity)
        with mock.patch.object(run_pilot, '_publish_no_replace', side_effect=swap_before_publish):
            with self.assertRaises((ValueError, RuntimeError, OSError)) as caught:
                run_pilot.prepare(self.input, self.output, allow_synthetic=True)
        self.assertEqual(len(changed_path), 1, str(caught.exception))
        self.assertFalse(self.output.exists(), 'Swapped staging directory was incorrectly published')
        self.assertTrue(saved.exists() and (saved / 'receipts.json').is_file())
        self.assertTrue(changed_path[0].is_dir())
        self.assertEqual((changed_path[0] / 'foreign-marker').read_text(), 'QA foreign synthetic stage')

    def test_same_stage_inode_content_tamper_before_rename_never_returns_success(self):
        original_publish = run_pilot._publish_no_replace
        changed = []
        def tamper_before_publish(stage, target, **identity):
            victim = stage / 'artifacts/ngrams.bin.gz'
            victim.write_bytes(victim.read_bytes() + b'QA pre-rename synthetic corruption')
            changed.append(victim.relative_to(stage))
            return original_publish(stage, target, **identity)
        with mock.patch.object(run_pilot, '_publish_no_replace', side_effect=tamper_before_publish):
            with self.assertRaises((ValueError, RuntimeError, OSError)) as caught:
                run_pilot.prepare(self.input, self.output, allow_synthetic=True)
        self.assertEqual(len(changed), 1, str(caught.exception))
        # Identity check alone allows the same inode. The post-publication
        # verification must detect corrupted bytes and refuse success/reuse;
        # never silently delete a target now outside the staging identity.
        self.assertTrue(self.output.is_dir())
        victim = self.output / changed[0]
        self.assertTrue(victim.read_bytes().endswith(b'QA pre-rename synthetic corruption'))
        before = tree_hashes(self.output)
        self.assert_rejected(self.verify_cli(), no_output=False)
        self.assert_rejected(self.prep_cli(), no_output=False)
        self.assertEqual(tree_hashes(self.output), before)

    def test_mid_run_source_mutation_is_rejected_before_publication(self):
        original_writer = run_pilot.write_receipts
        raw = self.input / self.raw_files(self.read_manifest())[0]['path']
        original_bytes = raw.read_bytes()
        def mutate_after_receipts(*args, **kwargs):
            result = original_writer(*args, **kwargs)
            raw.write_bytes(bytes([original_bytes[0] ^ 1]) + original_bytes[1:])
            return result
        before = {p.name for p in self.root.iterdir()}
        with mock.patch.object(run_pilot, 'write_receipts', side_effect=mutate_after_receipts):
            with self.assertRaises((ValueError, RuntimeError, OSError)):
                run_pilot.prepare(self.input, self.output, allow_synthetic=True)
        self.assertFalse(self.output.exists())
        self.assertEqual({p.name for p in self.root.iterdir()}, before)
        raw.write_bytes(original_bytes)
        retried = self.prep_cli()
        self.assertEqual(retried.returncode, 0, self.diag(retried))

    def test_source_mutation_during_verified_reuse_is_rejected(self):
        first = self.prep_cli()
        self.assertEqual(first.returncode, 0, self.diag(first))
        before = tree_hashes(self.output)
        raw = self.input / self.raw_files(self.read_manifest())[0]['path']
        original_raw = raw.read_bytes()
        original_checker = run_pilot._check
        observed = []
        def mutate_after_check(output, *args, **kwargs):
            value = original_checker(output, *args, **kwargs)
            if Path(output) == self.output:
                observed.append('actual existing verification succeeded')
                raw.write_bytes(bytes([original_raw[0] ^ 1]) + original_raw[1:])
            return value
        try:
            with mock.patch.object(run_pilot, '_check', side_effect=mutate_after_check):
                with self.assertRaises((ValueError, RuntimeError, OSError)) as caught:
                    run_pilot.prepare(self.input, self.output, allow_synthetic=True)
            self.assertEqual(observed, ['actual existing verification succeeded'], str(caught.exception))
            self.assertEqual(tree_hashes(self.output), before)
        finally:
            raw.write_bytes(original_raw)
        self.assertEqual(run_pilot.prepare(self.input, self.output, allow_synthetic=True)['status'], 'reused')

    def test_source_mutation_after_valid_concurrent_winner_verify_is_rejected(self):
        winner = self.root / 'winner'
        made = self.prep_cli(out=winner)
        self.assertEqual(made.returncode, 0, self.diag(made))
        before = tree_hashes(winner)
        original_publish = run_pilot._publish_no_replace
        original_checker = run_pilot._check
        raw = self.input / self.raw_files(self.read_manifest())[0]['path']
        original_raw = raw.read_bytes()
        observed = []
        def competing_writer(stage, target, **identities):
            # Simulate another valid same-input completed writer landing first.
            # The real no-replace OS operation must not overwrite those bytes.
            shutil.copytree(winner, target)
            return original_publish(stage, target, **identities)
        def mutate_after_winner_check(output, *args, **kwargs):
            value = original_checker(output, *args, **kwargs)
            if Path(output) == self.output:
                observed.append('actual concurrent result verified')
                raw.write_bytes(bytes([original_raw[0] ^ 1]) + original_raw[1:])
            return value
        try:
            with mock.patch.object(run_pilot, '_publish_no_replace', side_effect=competing_writer), \
                    mock.patch.object(run_pilot, '_check', side_effect=mutate_after_winner_check):
                with self.assertRaises((ValueError, RuntimeError, OSError)) as caught:
                    run_pilot.prepare(self.input, self.output, allow_synthetic=True)
            self.assertEqual(observed, ['actual concurrent result verified'], str(caught.exception))
            self.assertEqual(tree_hashes(self.output), before)
            self.assertFalse(any(p.name.startswith('.output.partial-') for p in self.root.iterdir()))
        finally:
            raw.write_bytes(original_raw)
        self.assertEqual(run_pilot.prepare(self.input, self.output, allow_synthetic=True)['status'], 'reused')

    def test_materialized_splits_and_artifacts_reconcile_independently(self):
        result = self.prep_cli()
        self.assertEqual(result.returncode, 0, self.diag(result))
        processed = json.loads((self.output / 'evidence/processed.json').read_text(encoding='utf-8'))
        train, val = processed['train'], processed['internal_val']
        self.assertTrue(train and val)
        for field in ('family_id', 'component_id'):
            self.assertFalse({d[field] for d in train} & {d[field] for d in val}, field)
        self.assertTrue(all(d['split'] == 'train' for d in train))
        self.assertTrue(all(d['split'] == 'internal_val' for d in val))
        # Independent Jaccard implementation, not G2's helper. No accepted
        # exact or threshold-near duplicates in either split or across splits.
        all_docs = train + val
        trigrams = lambda words: set(zip(words, words[1:], words[2:]))
        for i, a in enumerate(all_docs):
            for b in all_docs[i + 1:]:
                self.assertNotEqual(a['tokens'], b['tokens'])
                x, y = trigrams(a['tokens']), trigrams(b['tokens'])
                if x and y:
                    self.assertLess(5 * len(x & y), 4 * len(x | y))
        # Author-supplied fixture includes true exact and near duplicate
        # records and unprocessable records; count every source row once.
        self.assertGreater(processed['exclusion_counts']['duplicate_exact']['records'], 0)
        self.assertGreater(processed['exclusion_counts']['duplicate_near']['records'], 0)
        observed_rows = sum(len(s['documents']) for s in run_pilot.synthetic_shard_specs())
        excluded_rows = sum(d['records'] for d in processed['exclusion_counts'].values())
        self.assertEqual(len(train) + len(val) + excluded_rows, observed_rows)
        self.assertEqual(len(processed['decisions']), observed_rows)
        # Independent train-only reconstruction of both dictionaries and raw
        # contiguous same-language N-gram counts from the materialized runs.
        lang = lambda word: ('ru' if re.fullmatch(r'[а-я]+(?:-[а-я]+)*', word) else 'en')
        words = {'ru': Counter(), 'en': Counter()}
        docfreq = {'ru': Counter(), 'en': Counter()}
        counts = {l: {k: Counter() for k in ('bigrams', 'trigrams')} for l in words}
        one_letter = {'ru': set('авикосуя'), 'en': {'a','i'}}
        for doc in train:
            tokens = [w for run in doc['sentences'] for w in run]
            self.assertEqual(tokens, doc['tokens'])
            for word in tokens:
                words[lang(word)][word] += 1
            for word in set(tokens):
                docfreq[lang(word)][word] += 1
            for run in doc['sentences']:
                for width, k in ((2, 'bigrams'), (3, 'trigrams')):
                    for i in range(len(run) - width + 1):
                        gram = tuple(run[i:i + width])
                        l = lang(gram[0])
                        if all(lang(w) == l and (len(w) > 1 or w in one_letter[l]) for w in gram):
                            counts[l][k][gram] += 1
        artifacts = self.output / 'artifacts'
        for l in words:
            raw = gzip.decompress((artifacts / (l + '_dict.txt.gz')).read_bytes()).decode('utf-8')
            reconstructed = ''.join(f'{word} {count}\n' for word, count in sorted(words[l].items(), key=lambda p: (-p[1], p[0])))
            self.assertEqual(raw, reconstructed)
        forms = json.loads((artifacts / 'word_forms.json').read_text(encoding='utf-8'))
        for l in words:
            self.assertEqual(forms['observed_forms'][l], [[w, words[l][w], docfreq[l][w]] for w in sorted(words[l])])
        ngram_rows = json.loads((artifacts / 'ngram_counts.json').read_text(encoding='utf-8'))['counts']
        for l in words:
            for k in ('bigrams','trigrams'):
                self.assertEqual(ngram_rows[l][k], [[*gram, n] for gram, n in sorted(counts[l][k].items())])
        train_words = set(words['ru']) | set(words['en'])
        val_words = {w for d in val for w in d['tokens']}
        self.assertTrue(val_words - train_words, 'Fixture must exercise val-only vocabulary')
        vocab = (artifacts / 'vocab_order.txt').read_text(encoding='utf-8').splitlines()
        self.assertEqual(vocab[:5], ['<pad>', '<unk>', '<bos>', '<comma>', '<num>'])
        self.assertEqual(len(vocab), len(set(vocab)))
        self.assertTrue(set(vocab[5:]) <= train_words)
        self.assertFalse(set(vocab[5:]) & (val_words - train_words))

    def test_receipt_graph_and_m2_hashes_match_actual_files(self):
        result = self.prep_cli()
        self.assertEqual(result.returncode, 0, self.diag(result))
        receipt = json.loads((self.output / 'receipts.json').read_text(encoding='utf-8'))
        m2 = json.loads((self.output / 'evidence/m2-prepare.json').read_text(encoding='utf-8'))
        files = tree_hashes(self.output)
        self.assertEqual(set(files), {r['path'] for r in receipt['files']} | {'receipts.json'})
        for row in receipt['files']:
            self.assertEqual(row['sha256'], files[row['path']])
            self.assertEqual(row['bytes'], (self.output / row['path']).stat().st_size)
        graph = {r['path']: r for r in receipt['graph']}
        self.assertEqual(set(graph), set(files) - {'receipts.json'})
        completed, stack = set(), set()
        def visit(path):
            self.assertNotIn(path, stack, 'Cycle in artifact graph')
            if path in completed:
                return
            stack.add(path)
            self.assertEqual(graph[path]['sha256'], files[path])
            for dep in graph[path]['dependencies']:
                name = dep['path']
                self.assertEqual(dep['sha256'], files[name])
                visit(name)
            stack.remove(path)
            completed.add(path)
        for path in graph:
            visit(path)
        for path in graph:
            if path.startswith('artifacts/'):
                self.assertNotIn('evidence/internal-val.json', {d['path'] for d in graph[path]['dependencies']})
        h = lambda x: hashlib.sha256(json.dumps(x, ensure_ascii=False, sort_keys=True,
                                                separators=(',', ':'), allow_nan=False).encode()).hexdigest()
        self.assertEqual(receipt['m2_prepare_digest'], h(m2))
        self.assertEqual(receipt['vocab_order_sha256'], files['artifacts/vocab_order.txt'])
        self.assertEqual(m2['ngram_priority_input']['sha256'], files['artifacts/ngrams.bin.gz'])
        self.assertEqual(m2['dict_hashes']['ru_dict.txt.gz'], files['artifacts/ru_dict.txt.gz'])
        self.assertEqual(m2['dict_hashes']['en_dict.txt.gz'], files['artifacts/en_dict.txt.gz'])
        self.assertFalse(receipt['production_cache_compatible'])
        self.assertFalse(receipt['completed_registry_v1'])
        self.assertIsNone(m2['production_m2_reference']['inputs_manifest_hash'])
        self.assertIsNone(m2['decontamination']['production_decontam_filter_hash'])
        self.assertFalse(m2['decontamination']['closed_release_test_accessed'])
        for row in m2['corpus_sources_actual']:
            raw = f"evidence/input/raw/{row['shard']}.jsonl"
            self.assertEqual(row['raw_sha256'], files[raw])
            self.assertEqual(row['raw_bytes'], (self.output / raw).stat().st_size)
            # Count actual raw synthetic JSONL rows, not a planned budget.
            self.assertEqual(row['records_seen'], len((self.output / raw).read_text(encoding='utf-8').splitlines()))
        expected_key = h({k: receipt[k] for k in ('phase', 'input_digest', 'config_digest',
                                                    'code_digest', 'm2_prepare_digest', 'graph')})
        self.assertEqual(expected_key, receipt['cache_key'])

    def test_verify_rechecks_rights_before_reading_any_corpus_evidence(self):
        result = self.prep_cli()
        self.assertEqual(result.returncode, 0, self.diag(result))
        copied = self.output / 'evidence/input/manifest.json'
        manifest = json.loads(copied.read_text(encoding='utf-8'))
        names = {Path(f['path']).name for f in self.raw_files(manifest)} | {'processed.json', 'train.json', 'internal-val.json'}
        manifest['sources'][-1]['rights']['scopes']['text_use'] = 'blocked'
        # Completed receipt metadata uses exact no-newline canonical JSON;
        # avoid exercising only formatting rejection rather than rights.
        copied.write_bytes(json.dumps(manifest, ensure_ascii=False, sort_keys=True,
                                       separators=(',', ':'), allow_nan=False).encode('utf-8'))
        hook = f'''
import os, runpy, sys
forbidden = {names!r}
def check(event, args):
    if event == 'open' and args and isinstance(args[0], (str, bytes)):
        name = os.path.basename(os.fsdecode(args[0]))
        if name in forbidden:
            os.write(2, b'QA_VERIFY_PRE_RIGHTS_CORPUS_OPEN\\n')
            raise RuntimeError('corpus evidence read before rights revalidation')
sys.addaudithook(check)
script = sys.argv.pop(1)
sys.argv[0] = script
sys.path.insert(0, os.path.dirname(script))
runpy.run_path(script, run_name='__main__')
'''
        result = self.verify_cli(hook=hook)
        self.assert_rejected(result, no_output=False)
        self.assertNotIn('QA_VERIFY_PRE_RIGHTS_CORPUS_OPEN', self.diag(result))
        self.assertRegex((result.stdout + result.stderr).lower(), r'right|scope|approve|block')

    def test_legacy_named_extra_empty_output_directory_is_rejected(self):
        result = self.prep_cli()
        self.assertEqual(result.returncode, 0, self.diag(result))
        empty_dir = self.output / 'legacy-cache'
        empty_dir.mkdir()
        self.assert_rejected(self.verify_cli(), no_output=False)
        self.assert_rejected(self.prep_cli(), no_output=False)
        self.assertTrue(empty_dir.is_dir())
        self.assertEqual(list(empty_dir.iterdir()), [])

    def test_tampered_output_refuses_verify_and_reuse(self):
        result = self.prep_cli()
        self.assertEqual(result.returncode, 0, self.diag(result))
        files = sorted(p for p in self.output.rglob('*') if p.is_file())
        self.assertTrue(files)
        # Change an actual output artifact, not a nonexistent path.
        target = next((p for p in files if p.suffix == '.gz'), files[0])
        target.write_bytes(target.read_bytes() + b'QA-tampered')
        snapshot = tree_hashes(self.output)
        self.assert_rejected(self.verify_cli(), no_output=False)
        self.assert_rejected(self.prep_cli(), no_output=False)
        self.assertEqual(tree_hashes(self.output), snapshot)


if __name__ == '__main__':
    unittest.main(verbosity=2)
