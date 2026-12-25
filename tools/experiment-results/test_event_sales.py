import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import event_sales as sales


class EventAdTotals(unittest.TestCase):
    def test_reuse_unchanged_hours_and_replace_late_watches(self):
        hour = sales.HOUR
        day = sales.DAY
        job = dict(id='occ-0029', start=day-hour//2, end=day+hour//2, checked=day+hour)
        price = [1.25, .5]
        calls = []

        def query(source, window, sql, start, end):
            self.assertEqual(window, job)
            self.assertIn((start, end), [(job['start'], day), (day, job['end'])])
            i = int(start == day)
            n = int(price[i] * 100)
            if sql == sales.PERIODS:
                return [dict(hour=day if i else day-hour, rows=n, latest=day)]
            calls.append(i)
            return [dict(placement='event_balloon', format='rewarded', watches=n, usd=price[i], unpriced=0)]

        with tempfile.TemporaryDirectory() as folder, patch.object(sales, 'query', side_effect=query):
            def report():
                return sales.event_ads({}, job, Path(folder))
            self.assertEqual(report()[0]['usd'], 1.75)
            self.assertEqual(report()[0]['watches'], 175)
            self.assertEqual(calls, [0, 1])
            price[0] += 1
            self.assertEqual(report()[0]['usd'], 2.75)
            self.assertEqual(calls, [0, 1, 0])
