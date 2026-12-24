import copy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import handoff as h


def pin(label):
    return h.sha(label.encode())


def ref(obj):
    buf = h.canonical(obj)
    return dict(sha256=h.sha(buf), bytes=len(buf))


def counts(n):
    return dict(records=n, groups=n, lexical_tokens=dict(ru=n, en=n, total=2*n))


def fixture():
    sources = [dict(source_id=k, source_family=v, revision=pin(k), train=counts(1),
                    validation=counts(1), license_evidence_sha256=pin('license'+k),
                    admission_receipt_sha256=pin('admit'+k), artifact_sha256=[pin('artifact'+k)])
               for k, v in sorted(h.FAMILIES.items())]
    next(s for s in sources if s['source_family']=='oasst2')['revision'] = h.P['oasst2_revision']
    return dict(schema_version=1, mode=h.MODE, stage='G2', manifest_sha256=pin('mix'),
                scope_sha256=pin('scope'), admission_receipt_sha256=pin('admission'),
                train_bytes=123, validation_bytes=456, train_sha256=pin('train'),
                validation_sha256=pin('validation'), counts=dict(train=counts(5),validation=counts(5)),
                dedup_work=dict(native_g2_receipt_sha256=pin('native'), cross_split_overlap=0,
                                dev_holdout_overlap_both_splits=0),
                policy=dict(version=h.VERSION, boundary='token_runs_preserve_gap',
                            normalization='NFC_lowercase_fold_yo', real_product_decontamination=False),
                config=dict(seed=202601, validation_percent=25, train_cap_per_language=dict(ru=5000000,en=5000000)),
                sources=sources)


def run_meta(data, pins=None):
    return h.summarize(data, {k:ref(v) for k,v in data.items()}, pins or {})


class TestHandoff(unittest.TestCase):
    def test_missing_and_reader(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            (root/'train.jsonl').mkdir()
            self.assertEqual(h.read(root), ({}, {}))
            report, drafts = run_meta({})
            self.assertEqual(drafts, {})
            self.assertIn('g2', report['missing'])
            (root/'g2.json').write_bytes(b'{"a":1,"a":2}\n')
            with self.assertRaises(ValueError):
                h.read(root)

    def test_dot3_receipts_only(self):
        g = fixture()
        native = dict(mode=h.MODE, manifest_sha256=g['manifest_sha256'],scope_sha256=g['scope_sha256'],
                      train_sha256=pin('train-native'),validation_sha256=pin('validation-native'))
        g['dedup_work']['native_g2_receipt_sha256'] = ref(native)['sha256']
        admission = dict(mode=h.MODE, stage='G2-admission-evidence', sources=g['sources'],
                         manifest_sha256=g['manifest_sha256'], scope_sha256=g['scope_sha256'],
                         native_g2_receipt=ref(native))
        g['admission_receipt_sha256'] = ref(admission)['sha256']
        g3 = dict(**native, stage='G3', process_receipt_sha256=ref(native)['sha256'],
                  status='complete', training_allowed=False, production_replacement_allowed=False,
                  artifacts={'ngrams.bin.gz':dict(sha256=pin('ngrams'))})
        files = dict(g2=g, native_g2=native, admission=admission, g3=g3)
        files['completion'] = dict(mode=h.MODE, state='complete', handoff_receipt_sha256=ref(g)['sha256'],
            manifest_sha256=g['manifest_sha256'], scope_sha256=g['scope_sha256'],
            training_allowed=False, production_replacement_allowed=False,
            outputs={h.DOT3[k]:ref(v) for k,v in files.items()})
        with TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            meta = root/'meta'
            meta.mkdir()
            for key, obj in files.items():
                path = root/h.DOT3[key]
                path.parent.mkdir(exist_ok=True)
                path.write_bytes(h.canonical(obj))
            report, _ = h.summarize(*h.read(meta,root), {})
            self.assertEqual(report['outputs']['native/ngrams.bin.gz'],pin('ngrams'))
            self.assertNotEqual(report['train_sha256'], report['native_splits']['train_sha256'])
            g3['process_receipt_sha256'] = ref(g)['sha256']
            with self.assertRaises(ValueError):
                run_meta(dict(g2=g,g3=g3))

    def test_partial(self):
        g = fixture()
        report, drafts = run_meta({'g2':g})
        self.assertEqual(set(drafts), {'vo','dictionary'})
        self.assertIsNone(drafts['vo']['decision'])
        self.assertIsNone(drafts['dictionary']['dictionary_training_diagnostic_allowed'])
        self.assertEqual(drafts['vo']['sources_sha256'], ref(g['sources'])['sha256'])
        self.assertFalse(report['authorized_by_tool'])
        with self.assertRaises(ValueError):
            run_meta({'g2':g, 'vo.scope':drafts['vo']})
        with self.assertRaises(ValueError):
            run_meta({'g2':g, 'native_g2':g})
        g['counts']['train']['lexical_tokens']['total'] += 1
        with self.assertRaises(ValueError):
            run_meta({'g2':g})

    def test_pinned_dictionary(self):
        data = {'g2':fixture()}
        scope = run_meta(data)[1]['dictionary']
        # In-memory test only, never serialized to an authorization file.
        scope['dictionary_training_diagnostic_allowed'] = True
        data['dictionary.scope'] = scope
        self.assertEqual(run_meta(data)[0]['externally_matched_scopes'], [])
        pins = {'dictionary':ref(scope)['sha256']}
        self.assertEqual(run_meta(data,pins)[0]['externally_matched_scopes'], ['dictionary'])
        with self.assertRaises(ValueError):
            run_meta(data, {'dictionary':pin('other')})
        data['g2']['train_bytes'] += 1
        with self.assertRaises(ValueError):
            run_meta(data, pins)

    def test_t9rm(self):
        g = fixture()
        rec = dict(status='diagnostic_only_not_release', mode=h.MODE, g2_receipt_sha256=ref(g)['sha256'],
                   g2_scope_sha256=g['scope_sha256'], g2_manifest_sha256=g['manifest_sha256'],
                   dictionary_scope_sha256=pin('dictionary scope'), train_sha256=g['train_sha256'],
                   outputs={lang:dict(sha256=pin(lang)) for lang in ('ru','en')},
                   policy=h.P['frequency_policy'], lexical_inputs=h.P['lexical'],
                   builder_sha256='982f43436876c7babb6157dae88b49ebb28c0b9d9b6cc22067b9da832a41f7da',
                   production_replacement_allowed=False, model_training_allowed=False, distribution_allowed=False,
                   validation_read=False, legacy_dictionary_used=False, frequencywords_used=False,
                   positive_legacy_overlays_used=False)
        report, drafts = run_meta(dict(g2=g,dictionary=rec))
        self.assertNotIn('dictionary', drafts)
        self.assertEqual(drafts['morphology']['ru_dictionary_sha256'], pin('ru'))
        self.assertIsNone(drafts['morphology']['morphology_diagnostic_allowed'])
        rec['frequencywords_used'] = True
        with self.assertRaises(ValueError):
            run_meta(dict(g2=g,dictionary=rec))

    def test_reserve_shape(self):
        g = fixture()
        g['sources'] = [s for s in g['sources'] if s['source_family'] != 'unpc']
        g['counts'] = dict(train=counts(4), validation=counts(4))
        g['config']['train_cap_per_language'] = dict(ru=1000000, en=1000000)
        h.check_g2(g, h.RESERVE)
        with self.assertRaises(ValueError):
            h.check_g2(g, h.MAIN)
        with self.assertRaises(ValueError):
            h.check_reserve({'g2':g,'completion':{}},{})
        next(s for s in g['sources'] if s['source_family']=='oasst2')['revision'] = pin('remapped')
        with self.assertRaises(ValueError):
            h.check_g2(g, h.RESERVE)

    def test_strict_reserve_packet(self):
        g = fixture()
        g['sources'] = [s for s in g['sources'] if s['source_family']!='unpc']
        g['counts'] = dict(train=counts(4),validation=counts(4))
        g['config']['train_cap_per_language'] = dict(ru=1000000,en=1000000)
        m = dict(pilot=h.RESERVE, mode=h.MODE, allowed_scope=[], denied_scope=[], source_receipts={})
        g['manifest_sha256'] = ref(m)['sha256']
        owner = dict(manifest_sha256=g['manifest_sha256'], mode=h.MODE, allowed_scope=[],
                     denied_scope=[],decision='owner-approved-private-conversation-reserve-g2')
        g['scope_sha256'] = ref(owner)['sha256']
        adm = dict(pilot=h.RESERVE, mode=h.MODE, sources=g['sources'], manifest_sha256=g['manifest_sha256'],
                   scope_sha256=g['scope_sha256'], native_g2_receipt_sha256=pin('native'),source_receipts={},
                   training_allowed=False, production_replacement_allowed=False, distribution_allowed=False)
        g['admission_receipt_sha256'] = ref(adm)['sha256']
        data = {'g2':g,'manifest':m,'reserve.scope':owner,'admission':adm}
        refs = {k:ref(v) for k,v in data.items()}
        with self.assertRaises(ValueError):
            h.summarize(data, refs, {}, h.RESERVE)
        synthetic = dict(g2=ref(g)['sha256'], manifest=ref(m)['sha256'], scope=ref(owner)['sha256'],
                         native=pin('native'),train=pin('train'),validation=pin('validation'))
        with patch.dict(h.P, reserve=synthetic):
            report, drafts = h.summarize(data, refs, {}, h.RESERVE)
            self.assertEqual(set(drafts), {'dictionary','vo'})
            self.assertNotIn('unpc', drafts['vo']['source_families'])
            self.assertFalse({'completion','g3','native_g2'} & set(report['missing']))
            self.assertNotIn('mix', report['actions'])
            adm['scope_sha256'] = pin('other')
            with self.assertRaises(ValueError):
                h.summarize(data, refs, {}, h.RESERVE)

    def test_fp32(self):
        g = fixture()
        inp = dict(g2_receipt_sha256=ref(g)['sha256'], g2_mode=h.MODE, g2_contract_version=h.VERSION,
                   g2_policy_version=h.VERSION, g2_counts=g['counts'],
                   g2_pilot_admission_sha256=g['admission_receipt_sha256'])
        for k in ('manifest_sha256','scope_sha256','admission_receipt_sha256',
                  'train_bytes','validation_bytes','train_sha256','validation_sha256'):
            inp['g2_'+k] = g[k]
        b = dict(schema_version=1, stage='G4', input=inp, bridge_version='g4-clean-v2-bridge-v3',
                 status='adapter_complete_not_trained', sources=copy.deepcopy(g['sources']),
                 vocab=dict(vocab_order_sha256=pin('vocab')), corpus_identity_sha256=pin('corpus'),
                 **{k:h.P[k] for k in ('profile','architecture','config_sha256')})
        report, drafts = run_meta({'g2':g,'bridge':b})
        self.assertIn('expected_checkpoint_identity', report)
        self.assertNotIn('checkpoint_file_sha256', report)
        self.assertIsNone(drafts['training']['model_training_allowed'])
        self.assertIsNone(drafts['training']['decision'])
        b['config_sha256'] = pin('changed')
        with self.assertRaises(ValueError):
            run_meta({'g2':g,'bridge':b})


if __name__ == '__main__':
    unittest.main()
