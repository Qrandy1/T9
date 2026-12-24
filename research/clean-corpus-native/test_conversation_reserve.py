"""Small synthetic checks for reserve policy only."""
import unittest
import conversation_reserve as R


class ReserveTests(unittest.TestCase):
    def test_scope_and_sources(self):
        manifest=R.manifest()
        self.assertEqual(manifest["pilot"],"conversation_only_reserve_no_unpc")
        self.assertEqual(manifest["config"]["cap"],1_000_000)
        self.assertEqual(set(manifest["source_receipts"]),{"prior","attributed","oasst2","oasst2_scope"})
        self.assertIn("model_training",manifest["denied_scope"])
        self.assertIn("production_replacement",manifest["denied_scope"])
        self.assertIn("unpc_processing",manifest["denied_scope"])
        self.assertEqual(R.owner_binding("1"*64,"2026-12-24T00:00:00Z")["manifest_sha256"],"1"*64)

    def test_selection_whole_family_only_en_attributed(self):
        rows=[{"source_id":R.M.TAT,"lang":"en","family_id":f"tatoeba:{i}"} for i in range(1000)]
        a=[R.valid_selection(row) for row in rows]
        self.assertEqual(a,[R.valid_selection(row) for row in rows])
        self.assertTrue(70<sum(a)<180)
        for row in rows:
            self.assertTrue(R.valid_selection({**row,"lang":"ru"}))
            self.assertTrue(R.valid_selection({**row,"source_id":R.M.OAS}))
            self.assertTrue(R.valid_selection({**row,"source_id":R.L.CV_SOURCE}))

if __name__=="__main__":unittest.main()
