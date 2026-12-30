"""Exercise split isolation on small invented claims without fetching any data."""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "research"))
from adaptation import normalize, split


class AdaptationTests(unittest.TestCase):
    def test_groups_and_evidence_are_isolated(self):
        cases = [
            (
                i,
                f"Station {i:04} observed event {i * 401}",
                i % 3,
                [{"evidence": f"Instrument reading {i // 2}."}],
            )
            for i in range(150)
        ]
        cases[1] = (1, cases[0][1].upper() + "!", 1, cases[1][3])
        cases[5][3][0]["evidence"] = "INSTRUMENT  reading  2!"
        labels = np.asarray([r[2] for r in cases])
        groups, folds = split(cases, labels)
        self.assertEqual(groups[0], groups[1])
        self.assertEqual(len(folds), 5)
        self.assertEqual(
            sorted(i for _, test in folds for i in test), list(range(len(cases)))
        )
        evidence = [normalize(r[3][0]["evidence"]) for r in cases]
        total_excluded = 0
        for train, test in folds:
            self.assertTrue(set(groups[train]).isdisjoint(groups[test]))
            blocked = {evidence[i] for i in test}
            expected = {
                i
                for i, source in enumerate(evidence)
                if source not in blocked and i not in test
            }
            self.assertEqual(expected, set(train))
            total_excluded += len(cases) - len(train) - len(test)
        self.assertGreater(total_excluded, 0)
