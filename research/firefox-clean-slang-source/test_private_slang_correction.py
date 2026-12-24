#!/usr/bin/env python3
"""Pure synthetic receipt checks; never opens a private stage or runs DEVs."""
import copy, unittest
import run_private_slang_correction as m

class TestReceipt(unittest.TestCase):
    def setUp(self):
        rows={n:{'sha256':h} for n,h in m.IDENTICAL.items()}
        rows[m.SLANG]={'sha256':'a'*64,'disposition':'replace-local-test-only','lineage':{'receiptType':'verified-lexical-json-v1'},'parser':{'topLevelKeys':1}}
        for n in m.DISPUTED:rows[n].update(disposition='retain-disputed-ab-only',rights='DISPUTED')
        rows['data/modern_dict.json']['lineage']={'kind':'empty-compatible-v1'}
        self.r={'status':'NO_GO_LOCAL_RESOURCE_STAGING_ONLY','manifestKind':'pinned-candidate-manifest-v2','manifestSha256':'b'*64,'notReleaseApproval':True,'runtimeFiles':26,'changedSource':list(m.REPLACEMENTS),'changedRuntime':list(m.REPLACEMENTS|{'background.js'}),'resources':rows}
    def test_exact_comparator(self):self.assertEqual(m.check_receipt(self.r,'b'*64),self.r['resources'])
    def test_change_bigram(self):
        self.r['resources']['data/bigrams.json']['sha256']='c'*64
        with self.assertRaises(ValueError):m.check_receipt(self.r,'b'*64)
    def test_change_modern(self):
        self.r['resources']['data/modern_dict.json']['sha256']='c'*64
        with self.assertRaises(ValueError):m.check_receipt(self.r,'b'*64)
    def test_no_slang_candidate(self):
        self.r['resources'][m.SLANG]['sha256']=m.IDENTICAL['data/modern_dict.json']
        with self.assertRaises(ValueError):m.check_receipt(self.r,'b'*64)
    def test_no_relabelled_comparator_rights(self):
        self.r['resources']['data/neural_lm.bin.gz']['rights']='approved'
        with self.assertRaises(ValueError):m.check_receipt(self.r,'b'*64)
    def test_wrong_manifest(self):
        with self.assertRaises(ValueError):m.check_receipt(self.r,'c'*64)
if __name__=='__main__':unittest.main()
