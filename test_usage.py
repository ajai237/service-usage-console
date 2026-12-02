import unittest

from server import load_usage


class OctoberUsageTests(unittest.TestCase):
    def test_import_totals(self):
        rows, issues = load_usage()
        self.assertEqual(issues['duplicate_rows'], 1)
        self.assertEqual(len(rows), 240)
        self.assertEqual(len({row['service'] for row in rows}), 8)
        self.assertEqual(sum(row['requests'] for row in rows), 44817354)
        self.assertEqual(sum(row['errors'] for row in rows), 168255)
        cents = sum(round(row['cost_usd'] * 100) for row in rows if row['cost_usd'] is not None)
        self.assertEqual(cents, 1686028)

    def test_incomplete_measurements(self):
        rows, _ = load_usage()
        self.assertEqual(sum(row['p95_ms'] is None for row in rows), 2)
        credits = [row for row in rows if 'negative_cost' in row['quality']]
        self.assertEqual(len(credits), 1)
        self.assertIsNone(credits[0]['cost_usd'])
        self.assertEqual(credits[0]['source_cost_usd'], -130.28)
