import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from worker import HOUR, HourCache, aggregate


class Fixture(HourCache):
    def __init__(self, folder, rows):
        super().__init__(folder, {})
        self.rows = rows
        self.reads = 0

    def fetch(self, db, start, end):
        self.reads += 1
        with db:
            db.executemany('INSERT INTO event VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                           [r for r in self.rows if start <= r[2] < end])


def event(uid, kind, ms, level=0, inter=0, usd=None, txn=None, refunded=0, bought=None, opened=0, session_no=1):
    return (uid,kind,ms,level,inter,usd,txn,refunded,bought,opened,session_no)


class ResultsTest(unittest.TestCase):
    def test_metrics(self):
        at = HOUR//2
        members = [dict(arm=0,at=at,devices=['a','b'],ambiguous=False),
                   dict(arm=0,at=at,devices=['silent'],ambiguous=False),
                   dict(arm=1,at=at,devices=['c'],ambiguous=False)]
        rows = [
            event('a','ad_watch',at-1,usd=100), event('a','ad_watch',at,usd=.25),
            event('a','ad_watch',at+HOUR,usd=100), event('b','ad_watch',at+1,inter=1,usd=.5),
            event('b','ad_watch',at+2,inter=1,usd=.25),
            event('a','purchase',at+3,usd=2,txn='tx'),event('a','purchase',at+5,usd=2,txn='tx'),
            event('a','purchase',at+7,usd=3,txn='refund'),event('a','purchase',at+9,txn='refund',refunded=1),
            event('a','purchase',at+10,usd=500,txn='restored',bought=at-1),
            event('a','level_start',at+10,level=1),event('a','level_start',at+12,level=2),
            event('b','level_start',at+10,level=2),event('b','level_start',at+12,level=1),
            event('c','ad_watch',at+40,usd=None),
            event('a','session_start',at+24*HOUR-1), event('b','session_start',at+24*HOUR),
            event('c','session_start',at+48*HOUR),
        ]
        goals = ['rpu','iap_rpu','rppu','iap_conversion','rewarded_rpu','interstitial_rpu',
                 'rewarded_count','interstitial_count','rewarded_frequency','interstitial_frequency',
                 'rewarded_conversion','interstitial_conversion','level_2_install','level_2_previous']
        with tempfile.TemporaryDirectory() as folder:
            cache = Fixture(folder,rows)
            job = {'groups':2,'members':members,'goals':goals,'from':0,'to':1}
            arms = aggregate(job,cache)
            values = [(m['x'],m['y']) for m in arms[0]]
            self.assertEqual(values,[(3,3),(2,3),(2,1),(1,3),(.25,3),(.75,3),(1,3),(2,3),
                                     (1,1),(2,1),(1,3),(1,3),(2,3),(1,2)])
            self.assertEqual(arms[0][0]['n'],2)
            self.assertEqual(arms[0][0]['yy'],5)
            self.assertEqual(arms[1][0]['missing'],1)
            self.assertEqual(arms[1][5]['missing'],0)
            self.assertEqual(aggregate(job,cache),arms)
            self.assertEqual(cache.reads,2)
            retention = aggregate(dict(job,goals=['retention_1'], **{'from':24,'to':48}), cache)
            self.assertEqual((retention[0][0]['x'],retention[0][0]['y']), (1,3))
            self.assertEqual(retention[1][0]['x'],0)

    def test_install_clock_uses_a_first_session_and_closed_return_window(self):
        at = 2*HOUR
        rows = [event('fresh','session_start',at,opened=at-1000),
                event('absent','session_start',at,opened=at-1000),
                event('old','session_start',at,opened=0,session_no=45),
                event('fresh','session_start',at+24*HOUR-1000,opened=at-1000,session_no=2),
                event('absent','session_start',at+25*HOUR+500,opened=at-1000,session_no=2)]
        job = {'goals':['install_retention_1'],'groups':1,'from':23,'to':49,'members':[
            dict(arm=0,at=at,devices=[uid],ambiguous=False) for uid in ['fresh','absent','old','silent']]}
        with tempfile.TemporaryDirectory() as folder:
            m = aggregate(job, Fixture(folder,rows))[0][0]
            self.assertEqual((m['assigned'],m['x'],m['y']), (4,2,2))
            early = aggregate(dict(job, to=26), Fixture(folder,rows))[0][0]
            self.assertEqual((early['x'],early['y']), (1,2))

    def test_incomplete_hour_is_retried(self):
        with tempfile.TemporaryDirectory() as folder:
            cache = Fixture(folder,[])
            with patch.object(cache,'fetch',side_effect=TimeoutError), self.assertRaises(TimeoutError):
                cache.shard(0)
            self.assertEqual(list(Path(folder).iterdir()),[])
            cache.shard(0)
            self.assertEqual(cache.reads,1)


if __name__ == '__main__':
    unittest.main()
