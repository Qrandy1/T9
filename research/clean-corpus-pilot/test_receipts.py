"""Synthetic-only receipt/M2 projection integrity tests, independent of trainer."""
from __future__ import annotations

import ast
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

import intake
import receipts
import run_pilot


class PrepareReceiptsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workspace = tempfile.TemporaryDirectory(prefix='t9-receipt-tests-')
        cls.root = Path(cls.workspace.name)
        cls.input = cls.root / 'input'
        cls.output = cls.root / 'output'
        run_pilot.make_synthetic(cls.input)
        cls.first = run_pilot.prepare(cls.input, cls.output, allow_synthetic=True)
        cls.original = json.loads((cls.output / 'receipts.json').read_bytes())

    @classmethod
    def tearDownClass(cls):
        cls.workspace.cleanup()

    def copy_output(self):
        temp = tempfile.TemporaryDirectory(prefix='mutated-', dir=self.root)
        self.addCleanup(temp.cleanup)
        output = Path(temp.name) / 'output'
        shutil.copytree(self.output, output)
        return output

    def mutate_json(self, root, name, mutate):
        path = root / name
        obj = json.loads(path.read_bytes())
        changed = mutate(obj)
        if changed is not None:
            obj = changed
        path.write_bytes(receipts.canonical(obj))
        return obj

    def test_exact_replay_and_identical_fresh_prepare(self):
        self.assertEqual(self.first['status'], 'prepared')
        verified = receipts.validate_receipts(self.output)
        self.assertEqual(verified, self.original)
        with tempfile.TemporaryDirectory(dir=self.root) as tmp:
            other = Path(tmp) / 'second'
            run_pilot.prepare(self.input, other, allow_synthetic=True)
            files = sorted(p.relative_to(self.output) for p in self.output.rglob('*') if p.is_file())
            self.assertEqual(files, sorted(p.relative_to(other) for p in other.rglob('*') if p.is_file()))
            self.assertTrue(all((self.output / p).read_bytes() == (other / p).read_bytes() for p in files))
            reused = run_pilot.prepare(self.input, other, allow_synthetic=True)
            self.assertEqual(reused['status'], 'reused')
            self.assertEqual(reused['cache_key'], self.first['cache_key'])

    def test_m2_projection_is_not_production_cache(self):
        m2 = json.loads((self.output / 'evidence/m2-prepare.json').read_bytes())
        self.assertFalse(m2['production_cache_compatible'])
        self.assertIsNone(m2['production_m2_reference']['inputs_manifest_hash'])
        self.assertIsNone(m2['decontamination']['production_decontam_filter_hash'])
        self.assertFalse(m2['decontamination']['closed_release_test_accessed'])
        self.assertEqual(m2['dict_hashes']['modern_dict.json'], '<missing>')
        self.assertEqual(m2['ngram_priority_input']['file'], 'ngrams.bin.gz')
        self.assertEqual(m2['ngram_priority_input']['sha256'], hashlib.sha256(
            (self.output / 'artifacts/ngrams.bin.gz').read_bytes()).hexdigest())
        self.assertEqual(receipts.digest(m2), self.original['m2_prepare_digest'])
        self.assertFalse(self.original['completed_registry_v1'])
        # Real existing strict v1 gate must not accept a prepare receipt as a
        # completed registry. Do not invent release outputs or decontam hashes.
        with self.assertRaises(receipts.ReceiptError):
            receipts.registry.validate_structure(self.original, allow_synthetic=True)

    def test_exact_production_vocab_hash_helper_only(self):
        # Read SOURCE code only, never import/execute the module, read data or
        # touch historical filters. Compile exactly the pure function body used
        # by production M2 to compute ordered IDs' SHA-256.
        source = receipts._REPO / 'scripts/train_neural_lm.py'
        tree = ast.parse(source.read_text(encoding='utf-8'), filename=str(source))
        matches = [node for node in tree.body if isinstance(node, ast.FunctionDef)
                   and node.name == 'compute_vocab_order_hash']
        self.assertEqual(len(matches), 1)
        ns = {'hashlib': hashlib}
        module = ast.Module(body=matches, type_ignores=[])
        exec(compile(module, str(source), 'exec'), ns)
        words = (self.output / 'artifacts/vocab_order.txt').read_text(encoding='utf-8').splitlines()
        self.assertEqual(ns['compute_vocab_order_hash'](words), self.original['vocab_order_sha256'])
        self.assertNotEqual(ns['compute_vocab_order_hash'](words[::-1]), self.original['vocab_order_sha256'])

    def test_train_and_sidecar_counts_reconcile(self):
        processed = json.loads((self.output / 'evidence/processed.json').read_bytes())
        g3 = self.original['g3']['totals_by_unit']['lexical_tokens']
        self.assertEqual(g3['total_tokens'], sum(len(row['tokens']) for row in processed['train']))
        self.assertEqual(g3['records_seen'], len(processed['train']))
        self.assertEqual(self.original['g2']['actual_source_counts'], processed['source_counts'])
        graph = {node['path']: {e['path']: e['sha256'] for e in node['dependencies']}
                 for node in self.original['graph']}
        self.assertIn('evidence/train.json', graph['artifacts/vocab_order.txt'])
        self.assertNotIn('evidence/internal-val.json', graph['artifacts/vocab_order.txt'])
        self.assertEqual(graph['artifacts/vocab_order.txt']['artifacts/ngrams.bin.gz'], hashlib.sha256(
            (self.output / 'artifacts/ngrams.bin.gz').read_bytes()).hexdigest())

    def test_changed_approved_shard_invalidates_existing_prepare(self):
        with tempfile.TemporaryDirectory(dir=self.root) as tmp:
            tmp = Path(tmp)
            specs = run_pilot.synthetic_shard_specs()
            specs[0]['documents'][0]['text'] += ' Вымышленная сфера тихо вращалась.'
            intake.make_synthetic_manifest(tmp / 'new-input', specs)
            original_receipt = (self.output / 'receipts.json').read_bytes()
            with self.assertRaisesRegex(receipts.ReceiptError, 'input_digest mismatch'):
                run_pilot.prepare(tmp / 'new-input', self.output, allow_synthetic=True)
            self.assertEqual((self.output / 'receipts.json').read_bytes(), original_receipt)
            alternative = run_pilot.prepare(tmp / 'new-input', tmp / 'new-output', allow_synthetic=True)
            self.assertNotEqual(alternative['cache_key'], self.first['cache_key'])
            self.assertNotEqual(alternative['m2_prepare_digest'], self.first['m2_prepare_digest'])

    def test_reject_stale_expected_config_code_cache(self):
        for field in ('expected_config_digest', 'expected_code_digest', 'expected_cache_key'):
            with self.subTest(field=field), self.assertRaisesRegex(receipts.ReceiptError, 'mismatch'):
                receipts.validate_receipts(self.output, **{field: '0' * 64})

    def test_failed_scope_preflight_never_reads_normalized_or_raw_content(self):
        out = self.copy_output()
        self.mutate_json(out, 'evidence/input/manifest.json', lambda m:
                         m['sources'][0]['rights']['scopes'].__setitem__('model_training', 'blocked'))
        original_bytes, original_read = receipts._bytes, intake._Root.read
        derived = {'evidence/processed.json', 'evidence/train.json', 'evidence/internal-val.json',
                   'evidence/artifact-summary.json', 'evidence/m2-prepare.json'}

        def no_derived(reader, relative):
            self.assertNotIn(relative, derived, 'derived corpus opened before rights refusal')
            self.assertFalse(relative.startswith('artifacts/'), 'artifact opened before rights refusal')
            return original_bytes(reader, relative)

        def no_raw(reader, relative, *args, **kwargs):
            self.assertFalse(relative.startswith('raw/'), 'raw corpus opened before rights refusal')
            return original_read(reader, relative, *args, **kwargs)

        with patch.object(receipts, '_bytes', no_derived), patch.object(intake._Root, 'read', no_raw):
            with self.assertRaisesRegex(ValueError, 'scope|rights|approved'):
                receipts.validate_receipts(out)

    def test_mutated_g2_counts_with_fresh_digest_still_rejected(self):
        out = self.copy_output()
        def change(p):
            p['train'][0]['tokens'][0] = 'invented'
            p['train'][0]['sentences'][0][0] = 'invented'
            p['digests']['train_sha256'] = receipts.digest(p['train'])
        modified = self.mutate_json(out, 'evidence/processed.json', change)
        (out / 'evidence/train.json').write_bytes(receipts.canonical(modified['train']))
        with self.assertRaisesRegex(receipts.ReceiptError, 'recomputed selection'):
            receipts.validate_receipts(out)

    def test_altered_artifact_with_rehashed_summary_rejected_by_replay(self):
        out = self.copy_output()
        path = out / 'artifacts/word_forms.json'
        forms = json.loads(path.read_bytes())
        forms['observed_forms']['en'][0][1] += 1
        data = receipts.canonical(forms) + b'\n'
        path.write_bytes(data)
        def update(s):
            s['artifacts']['word_forms.json']['sha256'] = hashlib.sha256(data).hexdigest()
            s['artifacts']['word_forms.json']['bytes'] = len(data)
        self.mutate_json(out, 'evidence/artifact-summary.json', update)
        with self.assertRaisesRegex(receipts.ReceiptError, 'independent replay'):
            receipts.validate_receipts(out)

    def test_rehashed_m2_projection_cannot_override_actual_ngram(self):
        out = self.copy_output()
        m2 = self.mutate_json(out, 'evidence/m2-prepare.json', lambda m:
                             m['ngram_priority_input'].__setitem__('sha256', '1' * 64))
        self.mutate_json(out, 'receipts.json', lambda r:
                         r.__setitem__('m2_prepare_digest', receipts.digest(m2)))
        with self.assertRaisesRegex(receipts.ReceiptError, 'M2 prepare'):
            receipts.validate_receipts(out)

    def test_tampered_receipt_counts_graph_rejected(self):
        out = self.copy_output()
        self.mutate_json(out, 'receipts.json', lambda r:
                         r['g3']['actual_use'][0].__setitem__('total_tokens', 999))
        with self.assertRaisesRegex(receipts.ReceiptError, 'actual observations'):
            receipts.validate_receipts(out)

    def test_legacy_file_and_empty_cache_dir_cannot_be_adopted(self):
        out = self.copy_output()
        path = out / 'artifacts/ngrams.txt.gz'
        path.write_bytes(b'old-fallback-from-synthetic-test')
        with self.assertRaisesRegex(receipts.ReceiptError, 'unexpected/missing output'):
            receipts.validate_receipts(out)
        path.unlink()
        (out / 'legacy-cache').mkdir()
        with self.assertRaisesRegex(receipts.ReceiptError, 'empty/undeclared directory'):
            receipts.validate_receipts(out)

    def test_code_manifest_path_injection_and_toolchain_mismatch(self):
        out = self.copy_output()
        self.mutate_json(out, 'evidence/code-manifest.json', lambda m:
                         m['files'].__setitem__('../not-an-input', '1' * 64))
        with self.assertRaisesRegex(receipts.ReceiptError, 'code dependency'):
            receipts.validate_receipts(out)
        other = self.copy_output()
        self.mutate_json(other, 'evidence/code-manifest.json', lambda m:
                         m['python'].__setitem__('zlib', 'wrong'))
        with self.assertRaisesRegex(receipts.ReceiptError, 'toolchain differs'):
            receipts.validate_receipts(other)

    def test_missing_receipt_and_malformed_json_root_refused(self):
        out = self.copy_output()
        (out / 'receipts.json').unlink()
        with self.assertRaises(receipts.ReceiptError):
            receipts.validate_receipts(out)
        (out / 'receipts.json').write_bytes(b'[]')
        with self.assertRaisesRegex(receipts.ReceiptError, 'complete synthetic prepare'):
            receipts.validate_receipts(out)

    def test_same_name_atomic_replacement_during_final_inventory_refused(self):
        out = self.copy_output()
        original_inventory = receipts._inventory
        calls = 0

        def replace_before_final_check(root):
            nonlocal calls
            calls += 1
            if calls == 2:
                path = Path(root) / 'artifacts/replacement'
                # Identical length and bytes intentionally NOT required; inode,
                # metadata and bytes are all bound to the initial snapshot.
                path.write_bytes(b'changed fictional output')
                path.replace(Path(root) / 'artifacts/ru_dict.txt.gz')
            return original_inventory(root)

        with patch.object(receipts, '_inventory', replace_before_final_check):
            with self.assertRaisesRegex(receipts.ReceiptError, 'snapshot identity changed'):
                receipts.validate_receipts(out)
        self.assertGreaterEqual(calls, 2)

    def test_same_bytes_inode_replacement_still_refused(self):
        out = self.copy_output()
        original_inventory = receipts._inventory
        calls = 0

        def replace_same_bytes(root):
            nonlocal calls
            calls += 1
            if calls == 2:
                victim = Path(root) / 'artifacts/ru_dict.txt.gz'
                temp = Path(root) / 'artifacts/replacement'
                temp.write_bytes(victim.read_bytes())
                temp.replace(victim)
            return original_inventory(root)

        with patch.object(receipts, '_inventory', replace_same_bytes):
            with self.assertRaisesRegex(receipts.ReceiptError, 'snapshot identity changed'):
                receipts.validate_receipts(out)

    def test_direct_write_refuses_rehashed_blocked_scope_before_artifact_read(self):
        _, snapshot = intake.intake(self.input, intake.load_manifest(self.input), allow_synthetic=True)
        manifest = snapshot['manifest']
        source = manifest['sources'][0]
        source['rights']['scopes']['model_training'] = 'blocked'
        fid = source['rights']['decision_file']
        files = snapshot['validated_files']
        decision = receipts.canonical(intake.expected_decision(source, files))
        snapshot['verified_bytes'][fid] = decision
        files[fid]['bytes'], files[fid]['sha256'] = len(decision), receipts.sha256(decision)
        # `validated_files` entries alias manifest entries after G1; explicitly
        # update both for robustness across implementations.
        for entry in manifest['files']:
            if entry['id'] == fid:
                entry.update(files[fid])
        snapshot['manifest_sha256'] = receipts.digest(manifest)
        processed = json.loads((self.output / 'evidence/processed.json').read_bytes())
        summary = json.loads((self.output / 'evidence/artifact-summary.json').read_bytes())
        config = json.loads((self.output / 'evidence/config.json').read_bytes())
        code = json.loads((self.output / 'evidence/code-manifest.json').read_bytes())
        with tempfile.TemporaryDirectory(dir=self.root) as tmp:
            stage = Path(tmp)
            shutil.copytree(self.output / 'artifacts', stage / 'artifacts')
            with patch.object(receipts, '_read_artifacts', side_effect=AssertionError('artifact read before blocked rights')):
                with self.assertRaisesRegex(receipts.ReceiptError, 'G1 manifest preflight refused.*scope'):
                    receipts.write_receipts(stage, snapshot, processed, summary, config, code)
            self.assertEqual(list(stage.iterdir()), [stage / 'artifacts'])

    def test_direct_snapshot_rejects_rehashed_wrong_license_marker(self):
        _, snapshot = intake.intake(self.input, intake.load_manifest(self.input), allow_synthetic=True)
        manifest, files = snapshot['manifest'], snapshot['validated_files']
        source = manifest['sources'][0]
        fid = source['license']['primary_evidence'][0]['file']
        bad = b'fictional but not the admitted license marker'
        snapshot['verified_bytes'][fid] = bad
        files[fid]['bytes'], files[fid]['sha256'] = len(bad), receipts.sha256(bad)
        decision_fid = source['rights']['decision_file']
        decision = receipts.canonical(intake.expected_decision(source, files))
        snapshot['verified_bytes'][decision_fid] = decision
        files[decision_fid]['bytes'], files[decision_fid]['sha256'] = len(decision), receipts.sha256(decision)
        for entry in manifest['files']:
            if entry['id'] in (fid, decision_fid):
                entry.update(files[entry['id']])
        snapshot['manifest_sha256'] = receipts.digest(manifest)
        with self.assertRaisesRegex(receipts.ReceiptError, 'license evidence marker mismatch'):
            receipts._check_snapshot(snapshot)

    def test_receipt_write_symlink_parent_has_no_outside_side_effect(self):
        with tempfile.TemporaryDirectory(dir=self.root) as tmp:
            root, outside = Path(tmp) / 'stage', Path(tmp) / 'outside'
            root.mkdir()
            outside.mkdir()
            try:
                (root / 'evidence').symlink_to(outside, target_is_directory=True)
            except (OSError, NotImplementedError):
                self.skipTest('filesystem does not support symlinks')
            with self.assertRaisesRegex(receipts.ReceiptError, 'secure receipt creation refused'):
                receipts._write(root, 'evidence/input/raw/fixture.jsonl', b'synthetic-only')
            self.assertEqual(list(outside.iterdir()), [], 'mkdir must not traverse symlink parent')
            self.assertEqual(list(root.iterdir()), [root / 'evidence'])

    def test_receipt_exclusive_write_never_overwrites(self):
        with tempfile.TemporaryDirectory(dir=self.root) as tmp:
            root = Path(tmp)
            path = root / 'evidence' / 'fixture.json'
            receipts._write(root, 'evidence/fixture.json', b'first synthetic fixture')
            with self.assertRaises(receipts.ReceiptError):
                receipts._write(root, 'evidence/fixture.json', b'replacement synthetic fixture')
            self.assertEqual(path.read_bytes(), b'first synthetic fixture')

    def test_symlink_output_artifact_refused(self):
        out = self.copy_output()
        victim = out / 'artifacts/vocab_order.txt'
        victim.unlink()
        try:
            victim.symlink_to(self.output / 'artifacts/vocab_order.txt')
        except (OSError, NotImplementedError):
            self.skipTest('filesystem does not support symlinks')
        with self.assertRaises(receipts.ReceiptError):
            receipts.validate_receipts(out)


if __name__ == '__main__':
    unittest.main(verbosity=2)
