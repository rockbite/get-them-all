"""Provision the repository dashboards plus a focused view of the performance test."""
import copy
import json
from pathlib import Path

root = Path(__file__).resolve().parents[3]
source = root / 'monitoring/grafana/dashboards'
dest = Path.home() / '.local/share/et-perf-monitor/dashboards'
dest.mkdir(parents=True, exist_ok=True)
for file in source.glob('*.json'):
    (dest / file.name).write_text(file.read_text().replace(r'datname=\"lte\"', r'datname=\"lte_perf\"'))

dashboard = json.loads((source / 'et-api.json').read_text())
template = dashboard['panels'][3]
dashboard.update(uid='et-perf-capacity', title='Performance · LTE capacity', panels=[], links=[],
                 description='Performance API snapshots every 15 seconds. Database and Redis samples every three seconds.')
definitions = [
    ('PostgreSQL connection pool', 'connections', [('et_db_pool_connections','{{state}}')]),
    ('Gameplay HTTP latency · p95', 's', [('histogram_quantile(0.95, sum by (le, route) (rate(et_http_request_duration_seconds_bucket{route=~"/v1/.*"}[45s])))','{{route}}')]),
    ('PostgreSQL active sessions by wait event', 'short', [('et_perf_pg_active_sessions','{{event}}')]),
    ('Redis and API CPU', 'cores', [('rate(redis_cpu_user_seconds_total[30s])+rate(redis_cpu_sys_seconds_total[30s])','Redis'),('rate(process_cpu_seconds_total{job="api"}[45s])','API')]),
    ('PostgreSQL commits per second', 'ops', [('rate(pg_stat_database_xact_commit[30s])','Committed')]),
    ('Redis pressure', 'short', [('redis_blocked_clients','Blocked clients'),('increase(redis_evicted_keys_total[45s])','Evictions / 45 s')]),
    ('Gameplay requests per second', 'reqps', [('sum by (route) (rate(et_http_requests_total{route=~"/v1/.*"}[45s]))','{{route}}')]),
    ('API requests in flight', 'short', [('et_http_in_flight','In flight')]),
]
for i, (title, unit, queries) in enumerate(definitions):
    panel = copy.deepcopy(template)
    panel.update(id=i+1,title=title,description='',gridPos={'w':12,'h':8,'x':i%2*12,'y':i//2*8})
    panel['fieldConfig']['defaults']['unit'] = unit
    panel['targets'] = [dict(expr=q,legendFormat=label,refId=chr(65+j),datasource=panel['datasource']) for j,(q,label) in enumerate(queries)]
    dashboard['panels'].append(panel)
(dest / 'et-perf-capacity.json').write_text(json.dumps(dashboard))
