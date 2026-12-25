import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import lte_analytics as lte

HOUR = lte.HOUR
START = 12 * HOUR + 15 * 60000
END = START + 3 * HOUR + 60_000
RUN = dict(id='occ-0041', start=START, end=END, checked=END + HOUR,
           minVersion='0.1.10', thresholds=['100', '200', '1' + '0' * 100])
TIER = 'com.rockbite.getthemout.lte_offer_499'


def active(uid, first, level_open, version='0.1.10', geo='GB'):
    return dict(uid=uid, first=START + first, eligible=None if level_open is None else START + level_open,
                version=version, geo=geo)


def outcome(uid, offset, key='event_balloon', price=.001):
    return dict(uid=uid, ms=START + offset, item=key, usd=price)


class LteAnalyticsTest(unittest.TestCase):
    def test_new_feeds_invalidate_cached_shards(self):
        for sql, feeds in [
            (lte.ACTIVITY, ['et_events', 'int_session_start', 'ad_watch']),
            (lte.WATCHES, ['ad_watch']),
            (lte.PURCHASES, ['purchase']),
        ]:
            with self.subTest(feeds=feeds), tempfile.TemporaryDirectory() as tmp:
                reads = []
                deliveries = 1

                def query(source, statement, params):
                    for table in ['event_proto', *feeds]:
                        self.assertIn('FROM source.' + table, statement)
                    self.assertEqual(params['start'], START)
                    self.assertEqual(params['cut'], RUN['checked'] if sql == lte.PURCHASES else END)
                    self.assertEqual(params['scanEnd'], RUN['checked'])
                    if ' AS shard' in statement:
                        return [dict(shard=12 * HOUR, n=deliveries, latest=END)]
                    self.assertEqual((params['lo'], params['hi']), (12 * HOUR, 18 * HOUR))
                    reads.append(deliveries)
                    return [dict(count=deliveries)]

                with patch('daily_statistics.query', side_effect=query):
                    for deliveries in (1, 1, 2):
                        self.assertEqual(list(lte.records({}, RUN, sql, Path(tmp))), [dict(count=deliveries)])
                self.assertEqual(reads, [1, 2])

    def test_clock_starts_with_the_run_and_first_eligible_build_persists(self):
        roster = [dict(joined=START + HOUR, devices=['a', 'b'], score='200'),
                  dict(joined=START, devices=[], score='9' * 100)]
        events = [
            active('a', 0, 0, '0.1.9'),  # lower than the minimum
            active('a', 10, HOUR-1),
            active('b', HOUR, HOUR, '0.2.0'),
            active('c', 0, None),  # active, below unlock
            active('d', 0, 0, '0.1.9'),
            active('e', 0, 2*HOUR),  # eligible midway, never joined
            active('f', 0, END - START),  # exact end excluded
        ]
        watches = [
            outcome('a', HOUR-1),  # before joining
            outcome('b', 2*HOUR, price=None),  # same placement, new device
            outcome('b', 2*HOUR, 'event_income_boost'),
            outcome('a', HOUR), outcome('a', 3*HOUR),
            outcome('a', END - START), outcome('e', 2*HOUR),
        ]
        purchases = [outcome('a', HOUR, TIER, 4.99), outcome('b', 2*HOUR, TIER, 4.99)]
        segments = lte.segments(RUN, roster, events, watches, purchases, {'a': 'US'})
        self.assertEqual(len(segments), 3)
        unknown, nonparticipant, participant = segments
        self.assertEqual((unknown['version'], unknown['geo'], unknown['stages']), ('', '', [0, 0, 1, 0]))
        self.assertEqual(unknown['hours'][0]['matched'], 0)
        self.assertEqual(nonparticipant['hours'][0]['hour'], 3)
        self.assertEqual(nonparticipant['hours'][0]['eligible'], 1)
        self.assertEqual((participant['version'], participant['geo']), ('0.1.10', 'US'))
        self.assertEqual(participant['stages'], [0, 0, 1, 0])
        hours = participant['hours']
        self.assertEqual([h['hour'] for h in hours], [1, 2, 3, 4])
        self.assertEqual([h['eligible'] for h in hours], [1, 0, 0, 0])
        for name in ['participants', 'matched', 'viewers', 'payers']:
            self.assertEqual([h[name] for h in hours], [0, 1, 0, 0])
        self.assertEqual([item['users'] for item in hours[2]['ads']], [0, 1])
        self.assertEqual(hours[2]['ads'][0]['unpriced'], 1)
        self.assertEqual(hours[2]['iap'][0]['users'], 0)
        self.assertEqual(sum(r['count'] for h in hours for r in h['ads']), 4)

    def test_live_run_excludes_later_outcomes_and_has_no_stage_points(self):
        member = dict(joined=START, devices=['a'], score='100')
        run = dict(RUN, checked=START + HOUR)
        watches = [outcome('a', HOUR - 1), outcome('a', HOUR)]
        [segment] = lte.segments(run, [member], [], watches, [], {})
        self.assertEqual(segment['stages'], [])
        self.assertEqual(segment['hours'][0]['ads'][0]['count'], 1)
        self.assertEqual(segment['hours'][0]['matched'], 1)
        self.assertEqual(len(segment['hours']), 1)
        with self.assertRaises(ValueError):
            lte.segments(run, [member, member], [], [], [], {})

    def test_verified_revisions_use_original_time_and_rollback_refunds(self):
        raw = dict(outcome('a', HOUR, TIER, 4.99), txn='paid', test='false', refunded=0, received=END)
        rows = [
            raw, dict(raw, ms=START+2*HOUR, received=END+1, usd=None),
            dict(raw, txn='refunded'), dict(raw, txn='refunded', refunded=1, received=END+2),
            dict(raw, txn='test', test='true'), dict(raw, txn='unknown', test=''),
            dict(raw, txn='invalid', ms=None), dict(raw, txn='before', ms=START-1),
            dict(raw, txn='late', ms=END), dict(raw, txn='unpriced', ms=START, usd=None),
        ]
        payments = list(lte.paid_receipts(rows, START, END))
        self.assertEqual([(p['txn'], p['ms'], p['usd']) for p in payments],
                         [('paid', START + HOUR, 4.99), ('unpriced', START, None)])

    def test_multi_page_bridge_publishes_only_aggregates_after_all_queries_succeed(self):
        def roster(config, route, request):
            if route == 'lte-roster':
                if request.get('cursor'):
                    return dict(cursor=None, members=[dict(joined=START, devices=['b'], score='100')])
                return dict(cursor='p-next', members=[dict(joined=START, devices=['a'], score='0')])
            self.assertEqual(route, 'lte-analytics')
            self.assertEqual(set(request), {'id', 'start', 'end', 'checked', 'segments'})
            self.assertEqual(request['segments'][0]['stages'], [1, 1, 0, 0])
            self.assertNotIn('devices', json.dumps(request))
        with tempfile.TemporaryDirectory() as tmp, patch.object(lte, 'dashboard', side_effect=roster) as post:
            with patch.object(lte, 'records', return_value=[]):
                lte.publish(dict(cache=tmp), {}, RUN, {})
                self.assertEqual(post.call_count, 3)
            with patch.object(lte, 'records', side_effect=[[], [], RuntimeError()]):
                with self.assertRaises(RuntimeError):
                    lte.publish(dict(cache=tmp), {}, RUN, {})
                self.assertEqual(post.call_count, 5)

    def test_first_country_uses_statistics_and_falls_back_to_first_session(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'statistics-inputs-v4.json'
            stats = dict(installs=[['a', START, 'NZ', '0.1.9'], ['b', START, 'CA', '0.1.9']],
                         seniority=[['a', START, '0.1.9', 'GB', []], ['b', START, '0.1.9', '', []]])
            path.write_text(json.dumps(stats))
            self.assertEqual(lte.country_map(Path(tmp)), {'a': 'GB', 'b': 'CA'})
