#!/usr/bin/env python3
"""Synthetic-only staging refusal/format tests; no private archive in repo."""
from __future__ import annotations

import copy
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import stage_firefox_resources as S


class StageTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='t9-stage-unit-')
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        self.orig={p:('base:'+p).encode() for p in S.RESOURCES}
        self.base={'commit':'a'*40,'tree':'b'*40}
        self.changed='data/ru_dict.txt.gz'
        self.payload=b'new synthetic resource bytes'
        self.manifest={'schemaVersion':1,'scope':'LOCAL_STAGING_NO_GO','base':self.base,'resources':{}}
        for p,b in self.orig.items():
            self.manifest['resources'][p]={**S.row_for(b),'disposition':'retain-disputed-ab-only' if p in S.DISPUTED else 'retain-unreviewed-ab-only','rights':'DISPUTED' if p in S.DISPUTED else 'UNREVIEWED'}
        self.manifest['resources'][self.changed]={**S.row_for(self.payload),'disposition':'replace-local-test-only','rights':'OPERATOR_APPROVED_LOCAL_TEST_ONLY'}

    def plan(self,manifest=None):
        return S.approved_plan(self.manifest if manifest is None else manifest,self.base,self.orig)

    def write(self,rel,b):
        file=self.root/rel;file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(b);return file

    def test_exact_generic_dispositions_and_retained_old_models(self):
        plan,members,mode=self.plan()
        self.assertEqual(set(plan),set(S.RESOURCES));self.assertEqual(set(members),{self.changed})
        self.assertEqual(mode,'pinned-candidate-manifest-v1')
        for p in S.DISPUTED:
            self.assertEqual(plan[p]['rights'],'DISPUTED')
            self.assertNotIn('source',plan[p])

    def test_unknown_missing_alias_and_traversal_resources_refused(self):
        for bad in ['data/RU_dict.txt.gz','data/../secret','scripts/model.bin','../data/ru_dict.txt.gz','/data/ru_dict.txt.gz']:
            m=copy.deepcopy(self.manifest);m['resources'][bad]=m['resources'].pop(self.changed)
            with self.assertRaises(ValueError):self.plan(m)
        m=copy.deepcopy(self.manifest);del m['resources']['data/slang_dict.json']
        with self.assertRaises(ValueError):self.plan(m)

    def test_wrong_base_scope_and_asserted_release_rights_refused(self):
        for change in [{'scope':'GO_FOR_AMO'},{'base':{'commit':'c'*40,'tree':'b'*40}},{'schemaVersion':True}]:
            with self.assertRaises(ValueError):self.plan({**self.manifest,**change})
        m=copy.deepcopy(self.manifest);m['resources'][self.changed]['rights']='RELEASE_APPROVED'
        with self.assertRaises(ValueError):self.plan(m)
        m=copy.deepcopy(self.manifest);m['resources']['data/neural_lm.bin.gz'].update(disposition='retain-reviewed-ab-only',rights='OPERATOR_REVIEWED_LOCAL_TEST_ONLY')
        with self.assertRaises(ValueError):self.plan(m)

    def test_wrong_hash_size_retain_and_noop_replacement_refused(self):
        for change in [{'sha256':'bad'},{'bytes':True},{'bytes':0},{'bytes':S.MAX_FILE+1}]:
            m=copy.deepcopy(self.manifest);m['resources'][self.changed].update(change)
            with self.assertRaises(ValueError):self.plan(m)
        m=copy.deepcopy(self.manifest);m['resources'][self.changed].update(S.row_for(self.orig[self.changed]))
        with self.assertRaises(ValueError):self.plan(m)
        m=copy.deepcopy(self.manifest);m['resources']['data/ngrams.bin.gz'].update(S.row_for(b'wrong'))
        with self.assertRaises(ValueError):self.plan(m)

    def test_private_archive_adapter_exact_six_members_and_ab_status(self):
        members={p:S.row_for(p.encode()) for p in S.PRIVATE_MEMBERS}
        m={'status':'PRIVATE_RESEARCH_NOT_APPROVED_FOR_RELEASE','engine_fix_commit':'synthetic','morph_builder_commit':'synthetic','quality':{},'source_decisions':{},'members':members,'no_legacy_model_included':True,'no_training_corpus_included':True}
        plan,verified,mode=self.plan(m)
        self.assertEqual(mode,'private-research-archive');self.assertEqual(verified,members)
        self.assertEqual({p for p,r in plan.items() if 'source' in r},set(S.PRIVATE_REPLACEMENTS))
        self.assertEqual({p for p,r in plan.items() if r['rights']=='DISPUTED'},S.DISPUTED)
        for changed in [{'no_legacy_model_included':False},{'no_training_corpus_included':False},{'status':'APPROVED_FOR_RELEASE'},{'members':{**members,'candidates/data/neural_lm.bin.gz':S.row_for(b'bad')}}]:
            with self.assertRaises(ValueError):self.plan({**m,**changed})

    def test_duplicate_json_and_nonfinite_constants_refused(self):
        for raw in [b'{"a":1,"a":2}',b'{"a":NaN}',b'{"a":Infinity}',b'[1,2]',b'{"x":"\xff"}']:
            with self.assertRaises(ValueError):S.strict_json(raw)

    def test_external_tree_exact_and_hash_mismatch(self):
        _,members,mode=self.plan();m=self.write('manifest.json',b'{}')
        self.write(self.changed,self.payload)
        S.verify_member_tree(self.root,members,m,mode)
        self.assertEqual(S.read_verified_members(self.root,members),{self.changed:self.payload})
        self.write(self.changed,b'same-name wrong bytes')
        with self.assertRaisesRegex(ValueError,'SHA-256 mismatch'):S.read_verified_members(self.root,members)
        self.write('extra-private-name',b'ignored')
        with self.assertRaisesRegex(ValueError,'exact approved names'):S.verify_member_tree(self.root,members,m,mode)

    def test_symlink_leaf_parent_and_traversal_rejected(self):
        p=self.write('target',self.payload);data=self.root/'data';data.mkdir();link=data/'ru_dict.txt.gz';link.symlink_to(p)
        with self.assertRaises(OSError):S.safe_read(self.root,'data/ru_dict.txt.gz')
        with self.assertRaises(ValueError):S.require_external(link,directory=False)
        with self.assertRaises(ValueError):S.safe_read(self.root,'../target')
        link.unlink();data.rmdir();data.symlink_to(self.root,target_is_directory=True)
        with self.assertRaises(OSError):S.safe_read(self.root,'data/target')
        with self.assertRaises(ValueError):S.require_external(data)

    def test_git_ancestor_refused(self):
        (self.root/'.git').mkdir();folder=self.root/'inputs';folder.mkdir()
        with self.assertRaisesRegex(ValueError,'outside every Git'):S.require_external(folder)

    def test_manifest_digest_checked_before_any_candidate_reads(self):
        m=self.write('manifest.json',json.dumps(self.manifest).encode())
        with patch.object(S,'require_identity',return_value=self.base), patch.object(S,'committed') as read_source:
            with self.assertRaisesRegex(ValueError,'manifest SHA-256 mismatch'):
                S.stage(ROOT,self.root,m,'0'*64,self.base['commit'],self.base['tree'],self.root/'output')
            read_source.assert_not_called();self.assertFalse((self.root/'output').exists())

    def test_runtime_parsers_accept_synthetic_formats_and_reject_bad_model(self):
        # Prior public synthetic fixture generator only. In sparse checkouts
        # materialize the one exact tracked code blob, not research datasets.
        fixture_rel='research/firefox-v1-resource-ready/generate_resource_fixture.js'
        fixture=ROOT/fixture_rel
        generator=self.root/'fixture.js'
        if fixture.is_file():shutil.copyfile(fixture,generator)
        else:generator.write_bytes(S.git_output(ROOT,'cat-file','blob','HEAD:'+fixture_rel))
        for name in ('engine.js','languages.js'):shutil.copyfile(ROOT/name,self.root/name)
        subprocess.run(['node',str(generator),str(self.root/'data'),'1'],check=True,capture_output=True)
        evidence=S.strict_json(S.run(self.root,'node','-e',S.VALIDATE_RUNTIME))
        self.assertEqual(set(evidence),set(S.RESOURCES))
        self.assertEqual([evidence[p]['format'] for p in S.BINARY],['T9NL','T9NG','T9RM'])
        self.write('data/neural_lm.bin.gz',b'not compressed model bytes')
        with self.assertRaisesRegex(ValueError,'stage failed'):S.run(self.root,'node','-e',S.VALIDATE_RUNTIME)

if __name__=='__main__':unittest.main(verbosity=2)
