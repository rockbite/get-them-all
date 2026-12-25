"""Exercise the actual SQL with synthetic deliveries in an isolated ClickHouse Local."""
import json
import shutil
import subprocess
import unittest

import lte_analytics as lte


def table(name, columns):
    return f"""
        CREATE TABLE source.{name} (
            app_id String DEFAULT 'com.rockbite.getthemout', env String DEFAULT 'prod',
            user_id String DEFAULT 'a', client_version String DEFAULT '0.1.10', geo String DEFAULT 'gb',
            time DateTime64(3), server_time DateTime64(3) DEFAULT time, params String, {columns}
        ) ENGINE=MergeTree ORDER BY time;
    """


FIXTURE = """
    CREATE DATABASE source;
""" + table('event_proto', "event_name String, session_number Int16 DEFAULT 1, session_id String DEFAULT 's'") + """
    INSERT INTO source.event_proto(time,event_name,params) VALUES
        (1.1,'level_start','{"level":3}'),
        (2.0,'ad_watch','{"goal":"event_old","ad_revenue":1}'),
        (2.1,'purchase','{"order_id":"refunded","sku":"com.rockbite.getthemout.lte_offer_499",
            "purchase_time":2100,"test":false,"value_usd":4.99}');
""" + table('et_events', "level Int16, event_name String, session_number Int16 DEFAULT 1, session_id String DEFAULT 's'") + """
    INSERT INTO source.et_events(time,level,event_name) VALUES (1.5,4,'upgrade'),(5.0,5,'upgrade');
""" + table('int_session_start', "level Int16, n_session Int16 DEFAULT 1") + """
    INSERT INTO source.int_session_start(user_id,time,level,params) VALUES ( 'b',1.2,5,'{"session_id":"s"}' );
""" + table('ad_watch', "level Int16, n_session Int16 DEFAULT 1, goal String, ad_revenue Float32") + """
    INSERT INTO source.ad_watch(time,server_time,goal,ad_revenue,params) VALUES
        (2.0,2.5,'event_new',0.25,'{}'),
        (2.2,2.3,'event_ad',0,'{"failed:ad_revenue":"unknown"}'),
        (2.3,2.4,'interstitial',1,'{"placement":"event_inter"}'),
        (2.4,2.5,'event_banner',1,'{"is_banner":true}'),
        (2.5,6.1,'event_late',1,'{}'), (5.0,5.1,'event_end',1,'{}');
""" + table('purchase', """order_id String, sku String DEFAULT 'com.rockbite.getthemout.lte_offer_499',
                          value_usd Float32, test Bool, is_refunded Bool""") + """
    INSERT INTO source.purchase(time,order_id,value_usd,test,is_refunded,params) VALUES
        (3.0,'refunded',5,0,1,'{"purchase_time":2100}'),
        (3.1,'test',5,1,0,'{"purchase_time":3100}'),
        (3.2,'paid',5,0,0,'{"purchase_time":"2600"}'),
        (3.3,'paid',0,0,0,'{"purchase_time":"2600","failed:value_usd":"unknown"}'),
        (3.4,'unpriced',0,0,0,'{"purchase_time":3300,"failed:value_usd":"unknown"}');
"""


@unittest.skipUnless(shutil.which('clickhouse-local'), 'requires clickhouse-local')
class LteQueries(unittest.TestCase):
    def test_mixed_and_retried_deliveries(self):
        sql = FIXTURE + ';\n'.join([lte.ACTIVITY, lte.WATCHES, lte.PURCHASES])
        result = subprocess.run([
            'clickhouse-local', '--multiquery', '--format', 'JSONEachRow', '--output_format_json_quote_64bit_integers=0',
            '--param_start=1000', '--param_cut=5000', '--param_scanEnd=6000', '--param_lo=0', '--param_hi=6000',
        ], input=sql, text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        rows = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertCountEqual([(r['first'], r['eligible']) for r in rows if 'first' in r],
                              [(1100, 1500), (1200, 1200)])
        self.assertCountEqual([(r['item'], r['usd']) for r in rows if 'item' in r and 'txn' not in r],
                              [('event_new', .25), ('event_ad', None)])
        receipts = [r for r in rows if 'txn' in r]
        self.assertEqual(len(receipts), 6)
        paid = lte.paid_receipts(receipts, 1000, 5000)
        self.assertCountEqual([(r['ms'], r['usd']) for r in paid], [(2600, 5), (3300, None)])
