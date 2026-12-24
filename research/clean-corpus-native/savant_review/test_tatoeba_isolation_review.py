"""Independent adversarial review of Tatoeba real-G1 admission isolation.

Only invented paths and no corpus bytes or positive real-mode authorization
are used. These tests target the required invariant that private quarantine,
evidence and output paths are outside the reviewed repository.
"""
from __future__ import annotations

import ctypes
import os
from pathlib import Path
import sys
import unittest

HERE = Path(__file__).resolve().parent
MODULE_DIR = HERE.parent
if str(MODULE_DIR) not in sys.path:
    sys.path.insert(0, str(MODULE_DIR))

import intake as g1
import publisher_real_intake as real


def windows_short_path(path: Path) -> Path:
    """Return the existing NTFS 8.3 alias for path (Windows only)."""
    buf = ctypes.create_unicode_buffer(32768)
    needed = ctypes.windll.kernel32.GetShortPathNameW(str(path), buf, len(buf))
    if needed == 0 or needed >= len(buf):
        raise OSError("GetShortPathNameW failed")
    return Path(buf.value)


class RepoContainmentIsolationTests(unittest.TestCase):
    def test_ordinary_repo_paths_are_rejected(self):
        # Control: the same check refuses ordinary long paths inside the repo.
        with self.assertRaises(g1.IntakeError):
            real.disjoint_paths(real.REPO / "invented-quarantine",
                                 real.REPO / "invented-evidence",
                                 real.REPO / "invented-output")

    @unittest.skipUnless(os.name == "nt", "NTFS 8.3 aliases are Windows-specific")
    def test_windows_short_name_alias_to_repo_bypasses_containment(self):
        short = windows_short_path(real.REPO)
        if short == real.REPO:
            self.skipTest("NTFS 8.3 short names are disabled on this volume")
        self.assertTrue(os.path.samefile(short, real.REPO))
        # The native no-reparse directory guard accepts the 8.3 alias because
        # it is not a reparse point; it therefore gives access to the checkout.
        with g1.safe_directory(short):
            pass
        # This must be refused as a path inside the repository. Current code
        # compares unresolved strings, so it accepts the alias.
        with self.assertRaises(g1.IntakeError):
            real.disjoint_paths(short / "invented-quarantine",
                                 short / "invented-evidence",
                                 short / "invented-output")


if __name__ == "__main__":
    unittest.main()
