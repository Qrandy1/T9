#!/usr/bin/env python3
"""Synthetic only. No official API calls, live title data, or candidate generation."""
import contextlib, io, json, pathlib, tempfile, unittest, importlib.util
MODULE=pathlib.Path(__file__).with_name('collect_category_metadata_repro.py')
spec=importlib.util.spec_from_file_location('metadata_collector',MODULE);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
NOW='2026-01-01T00:00:00Z'
class CollectorTest(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.temp.name);self.c=m.Collector(self.root)
 def tearDown(self):self.temp.cleanup()
 def fake(self,responses):
  responses=iter(responses);calls=[]
  def get(label,params):
   calls.append((label,params));return next(responses),{'seq':len(calls),'apiTimestamp':NOW}
  self.c.get=get;return calls
 def test_scope_and_caps_are_explicit(self):
  s=self.c.scope;self.assertEqual(len(s['focusedCategories']),6);self.assertEqual(len(s['broadDiagnosticCategories']),2);self.assertEqual(s['caps']['totalPageMemberships'],2000);self.assertEqual(s['caps']['maxLogicalHttpRequests'],65)
 def test_direct_member_truncation_and_no_subcategory_recursion(self):
  cat=m.FOCUSED[0];page={'pageid':123,'ns':0,'title':'syntheticfixture'};calls=self.fake([{'query':{'categorymembers':[page]},'continue':{'cmcontinue':'stub','continue':'-||'}}]);self.c.collect_members(cat,1)
  self.assertEqual(len(calls),1);self.assertEqual(calls[0][1]['cmnamespace'],'0');self.assertEqual(calls[0][1]['cmprop'],'ids|title');self.assertTrue(self.c.categories[cat]['members']['truncated']);self.assertEqual(len(self.c.members),1)
 def test_namespace_rejection(self):
  self.fake([{'query':{'categorymembers':[{'pageid':123,'ns':14,'title':'Category:syntheticfixture'}]}}]);self.assertRaises(m.Stop,self.c.collect_members,m.FOCUSED[0],1)
 def test_revision_and_membership_consistency_and_no_stdout_title(self):
  cat=m.FOCUSED[0];self.c.members=[{'pageid':123,'ns':0,'title':'syntheticfixture','category':cat,'membershipObservedAt':NOW,'membershipRequestSeq':1}]
  calls=self.fake([{'query':{'pages':[{'pageid':123,'ns':0,'title':'syntheticfixture','revisions':[{'revid':456,'parentid':455,'timestamp':NOW}],'categories':[{'ns':14,'title':cat}]}]}}]);self.c.revisions();self.assertEqual(calls[0][1]['rvprop'],'ids|timestamp');self.assertEqual(calls[0][1]['clcategories'],'|'.join(m.ALL));self.assertNotIn('content',calls[0][1]['rvprop'])
  stdout=io.StringIO()
  with contextlib.redirect_stdout(stdout):self.c.finish()
  self.assertNotIn('syntheticfixture',stdout.getvalue());self.assertNotIn('123',stdout.getvalue());self.assertEqual(self.c.receipt['consistentFocusedMembershipRows'],1);self.assertTrue(self.c.receipt['noCandidateGenerated'])
  row=json.loads((self.root/'snapshot.jsonl').read_text());self.assertEqual(row['revid'],456);self.assertTrue(row['categoriesComplete']);self.assertTrue(row['titleMatchesRevisionObservation'])
 def test_missing_revision_is_not_consistent(self):
  cat=m.FOCUSED[0];self.c.members=[{'pageid':123,'ns':0,'title':'syntheticfixture','category':cat,'membershipObservedAt':NOW,'membershipRequestSeq':1}]
  with contextlib.redirect_stdout(io.StringIO()):self.c.finish()
  self.assertEqual(self.c.receipt['consistentFocusedMembershipRows'],0);self.assertEqual(self.c.receipt['missingOrIncompleteRevisionRows'],1)
 def test_revision_content_field_rejected(self):
  self.c.members=[{'pageid':123,'ns':0,'title':'syntheticfixture','category':m.FOCUSED[0],'membershipObservedAt':NOW,'membershipRequestSeq':1}]
  self.fake([{'query':{'pages':[{'pageid':123,'ns':0,'title':'syntheticfixture','revisions':[{'revid':456,'timestamp':NOW,'content':'dummy'}]}]}}]);self.assertRaises(m.Stop,self.c.revisions)
if __name__=='__main__':unittest.main()
