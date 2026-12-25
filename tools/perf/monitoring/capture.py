"""Save Grafana datasource series and per-phase maxima for the specified archived runs."""
import json
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

archive = Path(__file__).resolve().parents[3] / 'docs/lte/performance/remote'
url = 'http://127.0.0.1:5310/api/datasources/proxy/uid/prometheus/api/v1/query_range?'
queries = {
    'snapshot': 'et_metrics_snapshot_timestamp_seconds',
    'pool_used': 'et_db_pool_connections{state="used"}',
    'pool_waiting': 'et_db_pool_connections{state="waiting"}',
    'pool_idle': 'et_db_pool_connections{state="idle"}',
    'inflight': 'et_http_in_flight',
    'pg_wal_waits': 'sum(et_perf_pg_active_sessions{event=~"WALWrite|WalSync|WALSync"})',
    'pg_row_waits': 'sum(et_perf_pg_active_sessions{event=~"transactionid|tuple"})',
    'redis_cpu_cores': 'rate(redis_cpu_user_seconds_total[30s])+rate(redis_cpu_sys_seconds_total[30s])',
    'redis_blocked': 'redis_blocked_clients',
    'redis_evictions': 'redis_evicted_keys_total',
    'api_cpu_cores': 'rate(process_cpu_seconds_total{job="api"}[45s])',
    'db_up': 'pg_up', 'redis_up': 'redis_up', 'targets_up': 'min(up)',
}
for run_id in sys.argv[1:]:
    folder = archive / run_id
    report = json.loads((folder / 'report.json').read_text())
    summary = []
    series = {}
    for phase in report['phases']:
        start,end = [int(datetime.fromisoformat(phase[k]).timestamp()) for k in ('startedAt','endedAt')]
        captured = {}
        row = {'rate':phase['rate'], 'scenario':report['options']['scenario'], 'passed':phase['passed']}
        for name,expr in queries.items():
            params = urlencode(dict(query=expr,start=start,end=end,step=3))
            result = json.load(urlopen(url+params,timeout=10))['data']['result']
            points = result[0]['values'] if result else []
            captured[name] = points
            # Exclude gauges last refreshed before this stage. Archive every raw point.
            refresh = dict(captured.get('snapshot', []))
            values = [float(v) for t,v in points if name not in ('pool_waiting','pool_used','pool_idle','inflight')
                      or float(refresh.get(t,0)) >= datetime.fromisoformat(phase['startedAt']).timestamp()]
            if values:
                row[name] = {'min':min(values),'max':max(values)}
        row['http'] = {'completedPerSecond':round(phase['operationsPerSecond'],1),'failed':phase['failures'],
                       'dropped':phase['dropped'],'routeP95Ms':{k:v['p95Ms'] for k,v in phase['routes'].items()}}
        series[str(phase['rate'])] = captured
        summary.append(row)
        print(run_id, row['rate'], 'passed', row['passed'], 'pool wait',row.get('pool_waiting'),
              'WAL',row.get('pg_wal_waits'),'Redis blocked',row.get('redis_blocked'), 'drops',phase['dropped'])
    (folder/'grafana-series.json').write_text(json.dumps({'queries':queries,'phases':series},separators=(',',':')))
    (folder/'grafana-summary.json').write_text(json.dumps(summary,indent=2))
