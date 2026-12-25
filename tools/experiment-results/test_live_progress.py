import sqlite3
import unittest
from unittest.mock import patch
from live_progress import count_members, sync_events


class LiveProgressTest(unittest.TestCase):
    def test_retries_late_receipts_and_multiple_devices_count_each_account_once(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        events = [dict(user_id='a', ms=100, level=1), dict(user_id='b', ms=110, level=1),
                  dict(user_id='c', ms=90, level=1), dict(user_id='c', ms=200, level=2)]
        with patch('live_progress.query', return_value=events):
            sync_events(db, {}, 50, 250)
        with patch('live_progress.query', return_value=events + [dict(user_id='b', ms=150, level=2)]):
            sync_events(db, {}, 50, 300)
        groups = {'A': dict(enrolled=0, started=0, reached=0)}
        members = [dict(group='A', at=100, devices=ids) for ids in (['a', 'b'], ['c'], [])]
        count_members(db, members, 300, groups)
        self.assertEqual(groups['A'], dict(enrolled=3, started=1, reached=2))
