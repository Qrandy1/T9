"""Offline metadata index. Never executes a producer or grants permission."""
import argparse
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import stat
import zipfile

HERE = Path(__file__).resolve().parent
P = json.loads((HERE / 'pins.json').read_bytes())
GRAPH = json.loads((HERE / 'graph.json').read_bytes())
MODE = 'mixed-approved-clean-corpus-v1'
VERSION = 't9-mixed-g2-v1'
FAMILIES = {
    'tatoeba-cc0-originals-ru-en': 'tatoeba_cc0',
    'common-voice-ru-sentence-collector': 'common_voice_ru',
    'opus-unpc-v1.0-en-ru-raw-xces': 'unpc',
    'tatoeba-2026-12-19-attributed-originals-ru-en': 'tatoeba_attributed_originals',
    'openassistant-oasst2-train-human-reviewed': 'oasst2',
}
POS = dict(id='pinned-opencorpora-ru-pos-v1', package='pymorphy3-dicts-ru',
           version='2.4.417150.4580142', data_license='CC BY-SA 3.0',
           data_manifest_sha256='5ae8f72ce43cec5f37754b96d2a8658f8aa2cdd040f679f6fa5c1f9e30481cf6',
           code_package='pymorphy3', code_version='2.0.6', code_license='MIT')
MAIN = 'mixed_unpc_conversation'
RESERVE = 'conversation_only_reserve_no_unpc'
FILES = 'native_dictionary launcher modern_counts manifest reviewed_code completion native_g2 admission g2 dictionary morphology g3 vo starters bridge training weights modern slang stage'.split()
SCOPES = GRAPH['scopes']
LIMIT = 4 << 20


def need(ok, label):
    if not ok:
        raise ValueError(label)


def canonical(obj):
    return (json.dumps(obj, sort_keys=True, ensure_ascii=False, allow_nan=False,
                       separators=(',', ':')) + '\n').encode()


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def digest(value):
    need(isinstance(value, str) and re.fullmatch('[a-f0-9]{64}', value)
         and value != '0'*64, 'invalid SHA-256')
    return value


def unique(pairs):
    need(all(len(p) == 2 for p in pairs), 'pair')
    result = dict(pairs)
    need(len(result) == len(pairs), 'duplicate key')
    return result


DOT3 = dict(completion='large_pilot_receipt.json', native_g2='g2/process_receipt.json',
            g3='g3/ngram_receipt.json', g2='mixed_g2_output/process_receipt.json',
            admission='mixed_admission_evidence/admission_receipt.json')


def read(root, dot3=None):
    if dot3:
        need(dot3.resolve(strict=True) == dot3 and dot3.is_dir(), 'physical Dot3 directory')
    need(root.resolve(strict=True) == root and root.is_dir(), 'use absolute physical metadata directory')
    data, refs = {}, {}
    for name in FILES + [k+'.scope' for k in SCOPES]:
        path = root / (name+'.json')
        if dot3 and name in DOT3:
            need(not path.exists(), 'duplicate metadata input')
            path = dot3 / DOT3[name]
        try:
            st = path.lstat()
        except FileNotFoundError:
            need(not dot3 or name not in DOT3, 'incomplete Dot3 run')
            continue
        need(stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and path.resolve() == path
             and 0 < st.st_size <= LIMIT, 'unsafe metadata file')
        with path.open('rb') as fp:
            raw = fp.read(LIMIT+1)
        obj = json.loads(raw.decode(), object_pairs_hook=unique)
        need(type(obj) is dict and len(raw) == st.st_size, 'invalid metadata')
        if name in ('g2', 'manifest', 'admission', 'bridge') or name.endswith('.scope'):
            need(raw == canonical(obj), 'noncanonical '+name)
        data[name] = obj
        refs[name] = dict(bytes=len(raw), sha256=sha(raw))
    return data, refs


def match(obj, **fields):
    need(all(k in obj and canonical(obj[k]) == canonical(v) for k, v in fields.items()),
         'contract or parent mismatch')


def reserve_zip(path, data, refs):
    """Only four named JSON members and the eight source descriptors. No archive extraction."""
    need(path.is_file() and not path.is_symlink(), 'reserve archive')
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        need(len(names) == len(set(names)), 'duplicate ZIP member')

        def member(name, expected):
            info = archive.getinfo(name)
            need(0 < info.file_size <= LIMIT and info.compress_size <= LIMIT, 'metadata size')
            with archive.open(info) as stream:
                raw = stream.read(LIMIT+1)
            need(len(raw) == info.file_size and sha(raw) == expected, 'reserve metadata digest')
            obj = json.loads(raw.decode(), object_pairs_hook=unique)
            need(canonical(obj) == raw, 'noncanonical reserve JSON')
            return obj, dict(bytes=len(raw), sha256=expected)

        for key, name, pin in [('g2', DOT3['g2'], P['reserve']['g2']),
                               ('admission', DOT3['admission'], None),
                               ('manifest','reserve-manifest.json',P['reserve']['manifest']),
                               ('reserve.scope','reserve-owner.json',P['reserve']['scope'])]:
            need(key not in data, 'ambiguous reserve input')
            data[key], refs[key] = member(name, pin or data['g2']['admission_receipt_sha256'])
        for src in data['g2']['sources']:
            for suffix, key in [('license','license_evidence_sha256'),('admission','admission_receipt_sha256')]:
                name = 'mixed_admission_evidence/' + src['source_family'] + '.' + suffix + '.json'
                _, refs[name] = member(name, src[key])


def reserve_packet(path, data, refs):
    """Reuse only the two linked, exact receipts. Never import decisions from a packet."""
    need(path.resolve(strict=True) == path and path.is_dir(), 'physical packet directory')
    for key, filename in [('g2','strict-receipt.json'),('admission','admission-receipt.json')]:
        need(key not in data, 'duplicate receipt')
        source = path / filename
        need(source.is_file() and source.resolve() == source and 0 < source.stat().st_size <= LIMIT,
             'unsafe packet entry')
        with source.open('rb') as fp:
            raw = fp.read(LIMIT+1)
        expected = P['reserve']['g2'] if key == 'g2' else data['g2']['admission_receipt_sha256']
        need(sha(raw) == expected, 'wrong packet receipt')
        data[key] = json.loads(raw.decode(), object_pairs_hook=unique)
        refs[key] = dict(bytes=len(raw), sha256=expected)


def check_g2(g, scenario=MAIN):
    need(scenario in GRAPH['scenarios'], 'scenario')
    cap = GRAPH['scenarios'][scenario]['cap']
    families = {k:v for k,v in FAMILIES.items() if scenario == MAIN or v != 'unpc'}
    need(set(g) == set(('schema_version stage mode manifest_sha256 scope_sha256 admission_receipt_sha256 '
                        'train_sha256 validation_sha256 train_bytes validation_bytes counts sources '
                        'config policy dedup_work').split()), 'mixed G2 fields')
    need(g['train_sha256'] != g['validation_sha256'], 'identical splits')
    match(g, schema_version=1, mode=MODE, stage='G2',
          config=dict(train_cap_per_language=dict(ru=cap, en=cap),
                      seed=202601, validation_percent=25),
          policy=dict(version=VERSION, boundary='token_runs_preserve_gap',
                      normalization='NFC_lowercase_fold_yo', real_product_decontamination=False))
    for k in ('manifest', 'scope', 'admission_receipt', 'train', 'validation'):
        digest(g[k+'_sha256'])
    native = digest(g['dedup_work']['native_g2_receipt_sha256'])
    match(g['dedup_work'], cross_split_overlap=0, dev_holdout_overlap_both_splits=0)
    sources = g['sources']
    need(len(sources) == len(families) and {s['source_id']: s['source_family'] for s in sources} == families,
         'wrong scenario source families')
    for s in sources:
        need(set(s) == set(('source_id revision source_family admission_receipt_sha256 '
                            'license_evidence_sha256 artifact_sha256 train validation').split()), 'source fields')
        need(type(s['artifact_sha256']) is list, 'artifact list')
        if s['source_family'] == 'oasst2':
            need(s['revision'] == P['oasst2_revision'], 'original OASST2 revision required')
        else:
            need(isinstance(s['revision'], str) and re.fullmatch('[a-f0-9]{40}|[a-f0-9]{64}', s['revision'])
                 and int(s['revision'],16), 'source revision')
        for key in ('license_evidence_sha256', 'admission_receipt_sha256'):
            digest(s[key])
        need(len(set(s['artifact_sha256'])) == len(s['artifact_sha256']), 'duplicate artifact')
        need(s['artifact_sha256'] and all(map(digest, s['artifact_sha256'])), 'artifacts')
    for split in ('train', 'validation'):
        size = g[split+'_bytes']
        need(type(size) is int and size > 0, 'split bytes')
        for row in [g['counts'], *sources]:
            count = row[split]
            need(set(count) == {'records','groups','lexical_tokens'} and
                 all(type(count[k]) is int for k in ('records','groups')) and
                 0 <= count['groups'] <= count['records'] and
                 set(count['lexical_tokens']) == {'ru','en','total'}, 'split count fields')
        need(g['counts'][split]['records'] == sum(s[split]['records'] for s in sources),
             'source record totals')
        counts = [x[split]['lexical_tokens'] for x in [g['counts'], *sources]]
        for row in counts:
            need(all(type(row[k]) is int and row[k] >= 0 for k in ('ru','en','total'))
                 and row['ru']+row['en'] == row['total'], 'invalid token counts')
        for lang in ('ru', 'en'):
            n = counts[0][lang]
            need(n == sum(x[lang] for x in counts[1:]) and n > 0
                 and (split != 'train' or n <= cap), 'split totals')
    return native


def check_reserve(data, refs):
    need(not {'native_g2','completion','mix.scope','reviewed_code','g3','starters','modern_counts','native_dictionary'} & data.keys(),
         'mixed-only input in reserve')
    g = data['g2']
    p = P['reserve']
    need(('manifest' in data) == ('reserve.scope' in data), 'partial reserve approval evidence')
    for key in ('g2','admission') + (('manifest','reserve.scope') if 'manifest' in data else ()):
        expected = {'g2':p['g2'], 'manifest':p['manifest'], 'reserve.scope':p['scope'],
                    'admission':g['admission_receipt_sha256']}[key]
        need(sha(canonical(data[key])) == refs[key]['sha256'] == expected, 'wrong reserve identity')
    match(g, manifest_sha256=p['manifest'], scope_sha256=p['scope'],
          train_sha256=p['train'], validation_sha256=p['validation'])
    match(g['dedup_work'], native_g2_receipt_sha256=p['native'])
    if 'manifest' in data:
        match(data['manifest'], pilot=RESERVE, mode=MODE)
        match(data['reserve.scope'], manifest_sha256=p['manifest'], mode=MODE,
              decision='owner-approved-private-conversation-reserve-g2',
              allowed_scope=data['manifest']['allowed_scope'], denied_scope=data['manifest']['denied_scope'])
        match(data['admission'], source_receipts=data['manifest']['source_receipts'])
    match(data['admission'], pilot=RESERVE, mode=MODE, sources=g['sources'],
          manifest_sha256=p['manifest'], scope_sha256=p['scope'], native_g2_receipt_sha256=p['native'],
          training_allowed=False,
          production_replacement_allowed=False, distribution_allowed=False)


def summarize(data, refs, pins, scenario=MAIN):
    reserve = scenario == RESERVE
    scopes = dict(SCOPES)
    files = FILES
    if reserve:
        check_reserve(data, refs)
        scopes.pop('mix')
        scopes['reserve'] = 'private_conversation_only_g2_diagnostic'
        files = [k for k in FILES if k not in {'manifest','native_g2','completion','reviewed_code','g3','starters','modern_counts','native_dictionary'}]
    drafts, actions, outputs = {}, {}, {}
    report = dict(scenario=scenario, metadata=refs, actions=actions, outputs=outputs, missing=[k for k in files if k not in data],
                  required_scopes=scopes, blocked=GRAPH['blocked'], authorized_by_tool=False)
    if reserve:
        actions['reserve'] = ('matches_curator_diagnostic_only' if 'reserve.scope' in data
                              else 'curator_reference_only')
    def h(name):
        return refs[name]['sha256']

    def draft(key, obj, flag, decision=True):
        obj.update(schema_version=1)
        obj[flag] = None
        dated = 'approved_at_utc' in obj
        supplied = data.get(key+'.scope')
        if supplied is None:
            drafts[key] = obj
            actions[key] = 'await_owner'
            return
        if dated:
            stamp = supplied['approved_at_utc']
            need(isinstance(stamp, str) and datetime.strptime(stamp, '%Y-%m-%dT%H:%M:%SZ').strftime('%Y-%m-%dT%H:%M:%SZ') == stamp,
                 'invalid UTC')
        if key == 'training':
            obj['model_training_allowed'] = True
        need(canonical(supplied) == canonical(dict(obj, **{flag: decision},
             **({'approved_at_utc': stamp} if dated else {}))), 'scope mismatch '+key)
        actions[key] = 'matches_external_pin' if key in pins else 'unverified_no_external_pin'

    for k, val in pins.items():
        need(k in scopes and k+'.scope' in data and h(k+'.scope') == digest(val), 'external pin mismatch')
    if not reserve and 'manifest' in data:
        m = data['manifest']
        need(set(m) == set(P['mix']) | {'schema_version','mode','unpc_completion_sha256',
             'unpc_manifest_sha256','unpc_format_consent_sha256'}, 'manifest keys')
        match(m, schema_version=1, mode=MODE, **P['mix'])
        for key in ('unpc_completion_sha256','unpc_manifest_sha256','unpc_format_consent_sha256'):
            digest(m[key])
        report['manifest_sha256'] = h('manifest')
        code = data.get('reviewed_code', data.get('completion', {}).get('code'))
        if code:
            if 'reviewed_code' not in data and 'completion' in data:
                report['code_map_from'] = 'completion'
            if 'completion' in data:
                match(data['completion'], code=code)
            need({'mixed_contract.py','mixed_pilot.py','process_mix.py'} <= code.keys(), 'code map')
            for name, ref in code.items():
                need(re.fullmatch(r'[\w./-]+', name) and set(ref) == {'bytes','sha256'}
                     and type(ref['bytes']) is int and ref['bytes'] > 0, 'code map entry')
                digest(ref['sha256'])
            draft('mix', dict(mode=MODE, manifest_sha256=h('manifest'), reviewed_code=code,
                allowed_scope='text_use dataset_assembly cache_storage dictionary_derivation ngram_derivation private_attribution_retention'.split(),
                denied_scope=('model_training morphology_derivation distribution dataset_distribution dictionary_distribution '
                              'ngram_distribution weights_distribution production_replacement G4 neural_training '
                              'external_publication user_identifier_import reuse_existing_splits').split(),
                approved_at_utc=None), 'decision','owner-approved-exact-private-mixed-pre-split-diagnostic')

    for child, parent in [('completion','g2'),('dictionary','g2'),('morphology','dictionary'),
                          ('bridge','g2'),('training','bridge'),('vo','g2'),('g3','g2'),
                          ('launcher','training'),('weights','training'),('weights','g3')]:
        if child in data and parent not in data:
            report.setdefault('unlinked', []).append(child)
    if 'g2' in data:
        g = data['g2']
        native = check_g2(g, scenario)
        for key, field in [('mix.scope','scope'),('manifest','manifest'),('admission','admission_receipt')]:
            if key in data:
                need(h(key) == g[field+'_sha256'], 'G2 pin mismatch '+key)
        if 'native_g2' in data:
            need(h('native_g2') == native, 'native receipt mismatch')
            match(data['native_g2'], mode=MODE, manifest_sha256=g['manifest_sha256'], scope_sha256=g['scope_sha256'])
        if not reserve and 'admission' in data:
            match(data['admission'], mode=MODE, stage='G2-admission-evidence', sources=g['sources'],
                  manifest_sha256=g['manifest_sha256'], scope_sha256=g['scope_sha256'])
            match(data['admission']['native_g2_receipt'], sha256=native)
            if 'reviewed_code' in data:
                match(data['admission'], code=data['reviewed_code'])
        report['g2_config_sha256'] = sha(canonical(g['config']))
        report.update(mode=MODE, native_receipt_sha256=native, sources=[
            {k:s[k] for k in ('source_id','source_family','revision','artifact_sha256')}
            for s in g['sources']], tokens={k:g['counts'][k]['lexical_tokens'] for k in ('train','validation')})
        split = {k:g[k] for k in ('manifest_sha256','train_sha256','validation_sha256','train_bytes',
                                   'validation_bytes','admission_receipt_sha256')}
        report.update(split, g2_scope_sha256=g['scope_sha256'])
        report['bridge_input'] = dict(g2_receipt_sha256=h('g2'), admission_receipt_sha256=g['admission_receipt_sha256'],
            sources_sha256=sha(canonical(g['sources'])), config_sha256=P['config_sha256'],
            expected_receipt='bridge_receipt.json', training_authorized_by_packet=False)
        common = dict(g2_receipt_sha256=h('g2'), g2_scope_sha256=g['scope_sha256'])
        deny = dict(production_replacement_allowed=False, distribution_allowed=False)
        draft('dictionary', dict(**common, **deny, scope=SCOPES['dictionary'], train_sha256=g['train_sha256'],
              manifest_sha256=g['manifest_sha256'], lexical_inputs=P['lexical'], frequency_policy=P['frequency_policy'],
              model_training_allowed=False), 'dictionary_training_diagnostic_allowed')
        draft('vo', dict(**common, **split, admission_kind='real', mode=MODE, policy_version=VERSION,
              g2_receipt_bytes=refs['g2']['bytes'], sources_sha256=sha(canonical(g['sources'])),
              config_sha256=sha(canonical(g['config'])), source_ids=sorted(s['source_id'] for s in g['sources']),
              source_families=sorted(s['source_family'] for s in g['sources']), pos_dependency=POS,
              allowed_scope=[SCOPES['vo']], denied_scope=('distribution g4_training legacy_vo_reuse model_training '
              'morphology_export production_replacement validation_counts').split(), approved_at_utc=None),
              'decision','owner-approved-clean-ru-pos-vo-mixed-g2')

        if 'completion' in data:
            done = data['completion']
            match(done, mode=MODE, manifest_sha256=g['manifest_sha256'], scope_sha256=g['scope_sha256'],
                  handoff_receipt_sha256=h('g2'), training_allowed=False, production_replacement_allowed=False)
            for key, path in DOT3.items():
                if key != 'completion' and key in data:
                    match(done['outputs'][path], **refs[key])
            need(done['state'] in ('complete','diagnostic_blocked'), 'completion state')
            report['dot3_state'] = done['state']
        if 'dictionary' in data:
            rec = data['dictionary']
            match(rec, **common, **deny, mode=MODE, status='diagnostic_only_not_release',
                  train_sha256=g['train_sha256'], g2_manifest_sha256=g['manifest_sha256'],
                  policy=P['frequency_policy'], lexical_inputs=P['lexical'], validation_read=False,
                  legacy_dictionary_used=False, positive_legacy_overlays_used=False,
                  frequencywords_used=False, model_training_allowed=False,
                  builder_sha256='982f43436876c7babb6157dae88b49ebb28c0b9d9b6cc22067b9da832a41f7da')
            for lang in ('ru','en'):
                outputs[lang+'_dict.txt.gz'] = digest(rec['outputs'][lang]['sha256'])
            draft('morphology', dict(**deny, scope=SCOPES['morphology'], dictionary_receipt_sha256=h('dictionary'),
                  ru_dictionary_sha256=outputs['ru_dict.txt.gz'], g2_receipt_sha256=h('g2'),
                  train_sha256=g['train_sha256'], dictionary_scope_sha256=digest(rec['dictionary_scope_sha256']),
                  pinned_morphology_inputs=P['morphology'], model_training_allowed=False), 'morphology_diagnostic_allowed')
            if 'morphology' in data:
                m = data['morphology']
                match(m, **deny, mode=MODE, dictionary_receipt_sha256=h('dictionary'),
                      g2_receipt_sha256=h('g2'), train_sha256=g['train_sha256'], morphology_inputs=P['morphology'],
                      ru_dictionary_sha256=outputs['ru_dict.txt.gz'], status='diagnostic_only_not_release')
                outputs['ru_morph.bin.gz'] = digest(m['gzip_sha256'])
        if 'g3' in data:
            n = data['g3']
            match(n, stage='G3', mode=MODE, process_receipt_sha256=native, manifest_sha256=g['manifest_sha256'],
                  scope_sha256=g['scope_sha256'], training_allowed=False, production_replacement_allowed=False)
            report['native_splits'] = {k:digest(n[k]) for k in ('train_sha256','validation_sha256')}
            if 'native_g2' in data:
                for k in ('train_sha256','validation_sha256'):
                    need(digest(n[k]) == data['native_g2'][k], 'native split')
            if n['status'] == 'complete':
                outputs['native/ngrams.bin.gz'] = digest(n['artifacts']['ngrams.bin.gz']['sha256'])
        if 'native_dictionary' in data:
            nd = data['native_dictionary']
            match(nd, mode=MODE, status='diagnostic_only_not_release', g2_receipt_sha256=native,
                  train_sha256=data['native_g2']['train_sha256'], g2_scope_sha256=g['scope_sha256'],
                  g2_manifest_sha256=g['manifest_sha256'], frequencywords_used=False,
                  validation_read=False, model_training_allowed=False, **deny)
            for lang in ('ru','en'):
                outputs['native/'+lang+'_dict.txt.gz'] = digest(nd['outputs'][lang]['sha256'])
        if 'modern_counts' in data:
            mc = data['modern_counts']
            match(mc, status='RESEARCH_ONLY_NO_GO_MODERN_COUNTS', legalReleaseAuthority='NONE',
                  productionReplacementAllowed=False, g2ReceiptSha256=native, g3ReceiptSha256=h('g3'),
                  dictionaryReceiptSha256=h('native_dictionary'), g2ScopeSha256=g['scope_sha256'],
                  trainSha256=data['g3']['train_sha256'], frequencywordsUsed=False, legacyRead=False)
            for lang in ('ru','en'):
                name = 'sources/modern-'+lang+'.jsonl'
                outputs[name] = digest(mc['outputs'][name]['sha256'])
        if 'vo' in data:
            v = data['vo']
            match(v, mode=MODE, stage='post-G2-VO', admission_kind='real', real_admission=True,
                  synthetic_integration=False, training_allowed=False, **deny)
            match(v['g2'], receipt_sha256=h('g2'), **split, scope_sha256=g['scope_sha256'])
            if v['status'] == 'complete':
                for kind in ('without_vo','with_vo'):
                    outputs[kind+'/ngrams.bin.gz'] = digest(v['profiles'][kind]['artifacts']['ngrams.bin.gz']['sha256'])
        if 'bridge' in data:
            b = data['bridge']
            match(b, schema_version=1, stage='G4', status='adapter_complete_not_trained',
                  profile=P['profile'], config_sha256=P['config_sha256'], architecture=P['architecture'],
                  bridge_version='g4-clean-v2-bridge-v3')
            bound = dict(**common, g2_contract_version=VERSION, g2_manifest_sha256=g['manifest_sha256'],
                         g2_pilot_admission_sha256=g['admission_receipt_sha256'],
                         g2_admission_receipt_sha256=g['admission_receipt_sha256'],
                         g2_train_sha256=g['train_sha256'], g2_validation_sha256=g['validation_sha256'])
            match(b['input'], **bound, g2_mode=MODE, g2_policy_version=VERSION, g2_counts=g['counts'],
                  g2_train_bytes=g['train_bytes'], g2_validation_bytes=g['validation_bytes'])
            ids = sorted([dict(source_id=s['source_id'], revision=s['revision']) for s in g['sources']],
                         key=lambda s:s['source_id'])
            need(len(b['sources']) == len(ids), 'bridge source count')
            for src in b['sources']:
                original = next((s for s in g['sources'] if s['source_id'] == src['source_id']), None)
                need(original is not None, 'bridge source')
                match(src, **{k:original[k] for k in ('source_family','admission_receipt_sha256','license_evidence_sha256')})
                match(src, artifact_sha256=sorted(original['artifact_sha256']))
            for s, expected in zip(sorted(b['sources'], key=lambda s:s['source_id']), ids):
                match(s, **expected)
            identity = dict(profile=b['profile'], config_sha256=b['config_sha256'],
                            corpus_identity_sha256=digest(b['corpus_identity_sha256']),
                            vocab_order_sha256=digest(b['vocab']['vocab_order_sha256']))
            checkpoint = sha(canonical(dict(**identity, checkpoint_family='t9-clean-v2-g4',
                bridge_version=b['bridge_version'], adapter_receipt_sha256=h('bridge'),
                architecture=b['architecture'], training=P['training'])))
            report.update(identity, expected_checkpoint_identity=checkpoint)
            report['bridge_outputs'] = {k:digest(v['sha256']) for k,v in b.get('outputs', {}).items()
                                        if k in ('vocab.json','train.npz','validation.npz')}
            draft('training', dict(**bound, **deny, **identity, bridge_receipt_sha256=h('bridge'),
                  authorization_kind='owner-model-training-authorization', scope=['model_training'],
                  architecture_sha256=sha(canonical(b['architecture'])), training_config_sha256=sha(canonical(P['training'])),
                  sources_sha256=sha(canonical(b['sources'])), source_identities=ids,
                  dataset_distribution_allowed=False, weights_distribution_allowed=False,
                  approved_at_utc=None, model_training_allowed=None), 'decision','owner-approved-clean-neural-v2-training')
            if 'training' in data:
                t = data['training']
                match(t, **identity, stage='G4', status='training-export-complete', g2_mode=MODE,
                      adapter_receipt_sha256=h('bridge'), identity_sha256=checkpoint,
                      training_config=P['training'], architecture=b['architecture'])
                match(t['owner_model_training_authorization'], required=True, verified=True)
                outputs['neural_lm.bin.gz'] = digest(t['model_output']['sha256'])
                if 'launcher' in data:
                    final = data['launcher']
                    match(final, manifest_version=1, status='launcher_complete', g2_mode=MODE, **deny)
                    match(final['training_receipt'], sha256=h('training'), owner_model_training_authorization_verified=True)
                    match(final['exact_checks'], bridge_receipt_sha256=h('bridge'), config_sha256=P['config_sha256'],
                          identity_sha256=checkpoint, profile=P['profile'],
                          owner_authorization_sha256=t['owner_model_training_authorization']['pinned_sha256'])
                    match(final['model_output'], sha256=outputs['neural_lm.bin.gz'])
                    match(final['parity'], status='t9nl-js-parity-ok')
                    report['checkpoint_files'] = {name:digest(final['checkpoints'][name]['sha256'])
                        for name in ('best_clean_v2.pt','last_clean_v2.pt')}
                if 'weights' in data and 'g3' in data:
                    w = data['weights']
                    match(w, status='RESEARCH_ONLY_NO_GO_MODEL_EXPORT', legalReleaseAuthority='NONE')
                    for role, key in [('g2','g2'),('g3','g3'),('training','training')]:
                        match(w['inputs'][role+'-receipt'], **refs[key])
                    match(w['inputs']['config'], sha256=P['config_sha256'])
                    match(w['inputs']['vocab'], **b['outputs']['vocab.json'])
                    for role in ('vocab','checkpoint'):
                        report[role+'_file_sha256'] = digest(w['inputs'][role]['sha256'])
                    match(w['outputs']['neural_lm.bin.gz'], sha256=outputs['neural_lm.bin.gz'])

    if 'starters' in data:
        if 'g3' in data and 'g2' in data:
            match(data['starters'], g2ReceiptSha256=native, g3ReceiptSha256=h('g3'),
                  trainSha256=data['g3']['train_sha256'], validationSha256=data['g3']['validation_sha256'],
                  manifestSha256=g['manifest_sha256'], scopeSha256=g['scope_sha256'])
        else:
            report.setdefault('unlinked', []).append('starters')
    for key in ('modern','slang','starters'):
        if key in data:
            rec = data[key]
            match(rec, legalReleaseAuthority='NONE', productionReplacementAllowed=False,
                  status='RESEARCH_ONLY_NO_GO_'+('STARTER_JSON' if key=='starters' else 'LEXICAL_JSON'))
            for name in GRAPH['resources'][key]:
                outputs[name] = digest(rec['outputs'][name]['sha256'])
    if 'stage' in data:
        stage = data['stage']
        match(stage, notReleaseApproval=True)
        report['stage_manifest_sha256'] = digest(stage['manifestSha256'])
        report['stage_resources'] = {'data/'+k:digest(stage['resources']['data/'+k]['sha256'])
            for names in GRAPH['resources'].values() for k in names}
        report['stage_unmatched'] = [k for k,v in report['stage_resources'].items()
            if not any(name.split('/')[-1] == k[5:] and value == v for name,value in outputs.items())]

    for key in scopes:
        actions.setdefault(key, 'missing_inputs')
        if key+'.scope' in data:
            need(actions[key] != 'missing_inputs', 'cannot check orphan scope '+key)
    recorded = {}
    for key, path in {'dictionary':('dictionary_scope_sha256',), 'morphology':('morphology_scope_sha256',),
                      'vo':('owner_scope','sha256'), 'training':('owner_model_training_authorization','pinned_sha256')}.items():
        if key in data:
            ref = data[key]
            for part in path:
                ref = ref[part]
            recorded[key] = digest(ref)
            if key+'.scope' in data:
                need(ref == h(key+'.scope'), 'recorded scope mismatch '+key)
            elif key in drafts:
                del drafts[key]
                actions[key] = 'missing_existing_scope'
    if not reserve and 'g2' in data and 'mix.scope' not in data:
        drafts.pop('mix', None)
        actions['mix'] = 'missing_existing_scope'
    report['required_evidence'] = {
        k: [name for name in requirements if name not in data and not
            (name == 'reviewed_code' and 'code' in data.get('completion', {}))]
        for k, requirements in dict(mix=['manifest','reviewed_code'], dictionary=['g2'],
            morphology=['g2','dictionary'], vo=['g2'], training=['g2','bridge']).items()}
    report['recorded_scope_pins'] = recorded
    if 'g2' in data:
        if reserve:
            del report['required_evidence']['mix']
            report['required_evidence']['reserve'] = []
        report['recorded_scope_pins']['reserve' if reserve else 'mix'] = g['scope_sha256']
    report['config_profile_pin'] = {k:P[k] for k in ('profile','config_sha256')}
    report['externally_matched_scopes'] = [key for key, status in actions.items()
                                             if status == 'matches_external_pin']
    return report, drafts


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('metadata', type=Path)
    cli.add_argument('out', type=Path)
    group = cli.add_mutually_exclusive_group()
    group.add_argument('--dot3', type=Path)
    group.add_argument('--reserve-zip', type=Path)
    group.add_argument('--reserve-packet', type=Path)
    cli.add_argument('--pin', action='append', default=[], metavar='ACTION=SHA256')
    args = cli.parse_args()
    pins = unique([s.split('=',1) for s in args.pin])
    data, refs = read(args.metadata, args.dot3)
    if args.reserve_zip:
        reserve_zip(args.reserve_zip, data, refs)
    if args.reserve_packet:
        reserve_packet(args.reserve_packet, data, refs)
    scenario = RESERVE if args.reserve_zip or args.reserve_packet else MAIN
    report, drafts = summarize(data, refs, pins, scenario)
    out = args.out.absolute()
    need(out.parent.resolve(strict=True) == out.parent and not any((p/'.git').exists() for p in out.parents),
         'output must be outside Git')
    graph = {k:v for k,v in GRAPH.items() if k not in ('scenarios','scopes')}
    graph.update(scenario=report['scenario'], scopes=report['required_scopes'],
                 requires={**GRAPH['requires'], **GRAPH['scenarios'][report['scenario']]['requires']})
    if scenario == RESERVE:
        graph['one_of'] = {'ngram_choice':['vo']}
        graph['not_produced'] = GRAPH['scenarios'][RESERVE]['not_produced']
    payload = {'summary.json':report, 'graph.json':graph, **{k+'.draft.json':v for k,v in drafts.items()}}
    if scenario == RESERVE:
        # Exact, pinned metadata only. No raw owner file or arbitrary input passthrough.
        payload['strict-receipt.json'] = data['g2']
        payload['admission-receipt.json'] = data['admission']
    out.mkdir(mode=0o700)
    checks = []
    for name, obj in sorted(payload.items()):
        raw = canonical(obj)
        with (out/name).open('xb') as fp:
            fp.write(raw)
        checks.append(sha(raw)+'  '+name+'\n')
    (out/'SHA256SUMS').write_bytes(''.join(checks).encode())
    print(report['actions'])


if __name__ == '__main__':
    try:
        main()
    except (ValueError, TypeError, KeyError, AttributeError, OSError, RecursionError, zipfile.BadZipFile) as exc:
        raise SystemExit('Invalid metadata, pin or output directory: '+type(exc).__name__) from None
