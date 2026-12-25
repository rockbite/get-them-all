#!/usr/bin/env python3
"""Publish per-event purchase and ad totals using the existing Mini 2 analytics connection."""
import argparse
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from urllib import parse

from worker import dashboard, post

SALES = Path(__file__).with_name('event-sales.sql').read_bytes()
ADS = Path(__file__).with_name('event-ads.sql').read_bytes()
PERIODS = Path(__file__).with_name('event-ad-periods.sql').read_bytes()
AD_QUERY_VERSION = hashlib.sha256(ADS + PERIODS).hexdigest()[:12]
HOUR = 3_600_000
DAY = 24 * HOUR


def query(source, job, sql, start=None, end=None):
    url = parse.urlsplit(source['url'])
    bounds = {k: job[k] for k in ('start', 'end', 'checked')}
    bounds['scanEnd'] = min(job['checked'], job['end'] + DAY)
    if start is not None:
        bounds['start'] = start
    if end is not None:
        bounds['end'] = end
    params = parse.parse_qsl(url.query) + [('param_' + k, v) for k, v in bounds.items()]
    params.append(('wait_end_of_query', '1'))
    target = parse.urlunsplit(url._replace(query=parse.urlencode(params)))
    headers = {'X-ClickHouse-User': source['user'], 'X-ClickHouse-Key': source['password']}
    with post(target, sql, headers, 40) as response:
        return [json.loads(line) for line in response]


def event_ads(source, job, directory):
    directory.mkdir(mode=0o700, exist_ok=True, parents=True)
    path = directory / (job['id'] + '.json')
    key = [AD_QUERY_VERSION, job['start'], job['end']]
    try:
        saved = json.loads(path.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        saved = {}
    previous = saved.get('hours', {}) if saved.get('key') == key else {}
    hours, totals = {}, {}
    # Bound each source query even for a long occurrence. Only refreshed aggregates
    # leave Mini 2. The published total covers the complete occurrence every time.
    for day in range(job['start'] // DAY * DAY, min(job['end'], job['checked'] + 1), DAY):
        for period in query(source, job, PERIODS, max(day, job['start']), min(day + DAY, job['end'])):
            hour = period['hour']
            mark = [period['rows'], period['latest']]
            cached = previous.get(str(hour))
            if cached and cached['mark'] == mark:
                rows = cached['ads']
            else:
                rows = query(source, job, ADS, max(hour, job['start']), min(hour + HOUR, job['end']))
            hours[str(hour)] = {'mark': mark, 'ads': rows}
            for row in rows:
                identity = (row['placement'], row['format'])
                total = totals.setdefault(identity, dict(placement=identity[0], format=identity[1], watches=0, usd=0, unpriced=0))
                for field in ('watches', 'usd', 'unpriced'):
                    total[field] += row[field]
    with tempfile.NamedTemporaryFile(mode='w', dir=directory, delete=False) as tmp:
        json.dump(dict(key=key, hours=hours), tmp)
    Path(tmp.name).replace(path)
    return sorted(totals.values(), key=lambda a: (-a['usd'], a['placement'], a['format']))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', type=Path, required=True)
    path = parser.parse_args().config
    if path.stat().st_mode & 0o077:
        parser.error('Worker config must have mode 0600')
    config = json.loads(path.read_text())
    source = json.loads(Path(config['connection']).expanduser().read_text())
    failed = False
    for job in dashboard(config, 'event-windows', {}):
        try:
            products = query(source, job, SALES)
            ads = event_ads(source, job, Path(config['cache']).expanduser() / 'event-ads')
            dashboard(config, 'event-sales', dict(job, products=products, ads=ads))
        except Exception as exc:
            print('Event sales refresh failed', job['id'], type(exc).__name__, getattr(exc, 'code', ''), file=sys.stderr)
            failed = True
    return int(failed)


if __name__ == '__main__':
    sys.exit(main())
