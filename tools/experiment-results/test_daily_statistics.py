import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import daily_statistics as stats


class DailyStatisticsTests(unittest.TestCase):
    def test_lifetime_uses_first_seen_players_and_projects_only_current_day(self):
        days = [dict(revenue=20, dau=10, firstSeen=10), dict(revenue=12, dau=6, firstSeen=2)]
        forecast = dict(revenue=18)
        stats.add_lifetime(days, forecast, 3)
        self.assertEqual(days[1]['lifetime'], dict(revenue=32, users=12))
        self.assertEqual(forecast['lifetime'], dict(revenue=38, users=13))

    def test_estimate_uses_median_completion_and_requires_two_usable_days(self):
        def day(actual, early):
            return dict(dau=actual), dict(dau=early)
        current = dict(dau=150)
        self.assertEqual(stats.estimate([day(100, 30), day(200, 100), day(100, 90)], current, 'dau'), 300)
        self.assertIsNone(stats.estimate([day(0, 0), day(100, 30)], current, 'dau'))
        self.assertIsNone(stats.estimate([day(30, 0), day(50, 0)], current, 'dau'))

    def test_activity_merges_ranges_by_receipt_day_player_and_version(self):
        days = ['2026-12-03', '2026-12-04']
        calls = []
        def fake(source, sql, params):
            if 'GROUP BY bucket' in sql:
                return [dict(lo=0, hi=120001), dict(lo=99999999, hi=99999999)]
            lo, hi = params['lo'], params['hi']
            calls.append((lo, hi))
            if (lo, hi) == (0, 120002):
                raise stats.error.HTTPError('', 500, 'read limit', {'X-ClickHouse-Exception-Code': '307'}, None)
            first = {0: 15, 60001: 10, 99999999: 21}[lo]
            rows = [dict(day=days[1], player='a', version='0.1.9', first=first, last=first+3)]
            if lo == 0:
                rows += [dict(day=days[1], player='a', version='0.1.10', first=5, last=6)]
            return rows
        with patch.object(stats, 'query', side_effect=fake):
            result = dict(stats.daily_activity({}, dict(cut=50), days, None))
        self.assertEqual(calls, [(0,120002), (0,60001), (60001,120002), (99999999,100000000)])
        self.assertEqual(result[days[0]], [])
        self.assertCountEqual(result[days[1]], [('a',10,24,'0.1.9'), ('a',5,6,'0.1.10')])

    def test_receipt_cache_deduplicates_purchase_and_applies_later_refund(self):
        changed = False
        reads = []
        def fake(source, sql, params):
            if ' AS shard' in sql:
                return [dict(shard=0, n=1, latest=1), dict(shard=21600000, n=2, latest=3 if changed else 2)]
            reads.append(params['lo'])
            data = dict(version='0.1.9',player='a', event_name='purchase', tx='sku-tx', received=60000, usd=2.99, refunded=False)
            if params['lo'] == 0:
                return [data]
            return [dict(data, received=120000, refunded=changed), dict(version='0.1.9',player='b', event_name='ad_watch', received=120000, usd=.08)]
        with tempfile.TemporaryDirectory() as folder, patch.object(stats, 'query', side_effect=fake):
            self.assertEqual(sorted(tuple(e) for e in stats.revenue_events({}, {}, Path(folder))), [('a', 60000, 2.99, '0.1.9'), ('b', 120000, .08, '0.1.9')])
            self.assertEqual(sorted(tuple(e) for e in stats.revenue_events({}, {}, Path(folder))), [('a', 60000, 2.99, '0.1.9'), ('b', 120000, .08, '0.1.9')])
            changed = True
            self.assertEqual(sorted(tuple(e) for e in stats.revenue_events({}, {}, Path(folder))), [('b', 120000, .08, '0.1.9')])
            self.assertEqual(reads, [0, 21600000, 21600000])

    def test_ltv_uses_one_mature_cohort_and_counts_revenue_by_utc_day(self):
        day = stats.DAY
        opened = day - 1
        installs = [(str(i), opened, '0.1.9') for i in range(140)]
        installs += [('newer', day, '0.1.9'), ('excluded', 0, '0.1.3')]
        events = [('0', opened, 2), ('0', day, 3), ('0', 3*day, 20),
                  ('0', opened-1, 10), ('newer', day, 10), ('excluded', day, 10)]
        selected = lambda v: v == '0.1.9'
        self.assertEqual(stats.ltv_curve(installs, events, 3*day, selected), [
            dict(day=0, users=140, revenue=2), dict(day=1, users=140, revenue=5),
            dict(day=2, users=140, revenue=5)])
        self.assertEqual(stats.ltv_curve(installs[:139], [], 3*day, selected), [])

    def test_utc_retention_pools_mature_install_dates_and_allows_skipped_days(self):
        # 120 older installs, one newer install, and one install still on D0.
        records = [(0, '0.1.9', [2]), (1, '0.1.9', [2, 3]), (3, '0.1.9', [])]
        records += [(0, '0.1.9', [])] * 119 + [(0, '0.1.3', [1])]
        selected = lambda version: version == '0.1.9'
        self.assertEqual(stats.retention_curve(records, 3*stats.DAY, selected), [
            dict(day=0, users=121, retained=121), dict(day=1, users=121, retained=1), dict(day=2, users=120, retained=1)])
        self.assertEqual(stats.retention_curve(records, 3*stats.DAY-1, selected), [
            dict(day=0, users=121, retained=121), dict(day=1, users=120, retained=0)])
        self.assertEqual(stats.retention_curve(records[:3], 3*stats.DAY, selected), [])

    def test_country_and_install_build_filter_exact_24_hour_boundary_and_retention(self):
        checked = 1796012345678
        opened = checked - stats.DAY
        d = stats.datetime.fromtimestamp(opened / 1000, stats.timezone(stats.timedelta(hours=4))).date().isoformat()
        records = [('a', opened, '1.0.0', 'US', []), ('b', opened+1, '1.0.0', 'CA', []),
                   ('c', opened-1, '0.1.3', 'US', []), ('d', opened-1, '1.0.0', '', [])]
        inputs = dict(checked=checked, seniority=records, ltvEvents=[],
                      installs=[(p,t,geo or 'CA',v) for p,t,v,geo,_ in records],
                      activity=[(d, [(p,t,t,v) for p,t,v,_,_ in records])],
                      revenue=[(p,t,1.,v) for p,t,v,_,_ in records])
        with patch.object(stats, 'RETENTION_MIN', 1):
            for geos, mature, total in [([],2,3), (['US'],1,1), (['CA'],1,2), (['US','CA'],2,3), (['GB'],0,0)]:
                report = stats.build_snapshot(inputs, ['0.1.3'], geos)
                self.assertEqual(report['matureUsers24h'], mature)
                self.assertEqual(sum(r['installs'] for r in report['days']), total)
                self.assertEqual(sum(r['dau'] for r in report['days']), total)
                self.assertEqual(sum(r['revenue'] for r in report['days']), total)
                self.assertEqual(next((p['users'] for p in report['retentionUtc'] if not p['day']), 0), total)

    def test_versions_union_players_and_filter_install_and_event_versions_independently(self):
        start = 1796000000000
        d = stats.datetime.fromtimestamp(start / 1000, stats.timezone(stats.timedelta(hours=4))).date().isoformat()
        activity = [('a', start, start, '0.1.9'), ('a', start+1, start+1, '0.1.12'),
                    ('b', start, start, '0.1.3')]
        inputs = dict(checked=start + 2*stats.DAY, installs=[('a', start, 'US', '0.1.9'), ('b', start, 'US', '0.1.3')],
                      activity=[(d, activity)], seniority=[], ltvEvents=[], revenue=[('a', start, .1, '0.1.9'), ('a', start+1, .5, '0.1.12')])
        report = stats.build_snapshot(inputs, ['0.1.3'])
        row = next(r for r in report['days'] if r['day'] == d)
        self.assertEqual((row['dau'], row['installs'], row['revenue'], row['lifetime']['users']), (1,1,.6,1))
        report = stats.build_snapshot(inputs, ['0.1.3','0.1.9'])
        row = next(r for r in report['days'] if r['day'] == d)
        self.assertEqual((row['dau'],row['installs'],row['revenue']), (1,0,.5))
        self.assertEqual(report['versions'], ['0.1.3','0.1.9','0.1.12'])
        self.assertEqual(sum(r['installs'] for r in stats.build_snapshot(inputs, [])['days']), 2)
