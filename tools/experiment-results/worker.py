#!/usr/bin/env python3
"""Outbound-only experiment worker. Python standard library, one job and one ClickHouse query at a time."""
import argparse
import collections
import contextlib
import hashlib
import json
import math
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import time
from urllib import error, parse, request

HOUR = 3600000
QUERY = Path(__file__).with_name('events.sql').read_text()
FIELDS = 'n x y xx yy xy positive negative missing ambiguous assigned'.split()


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def post(url, data, headers, timeout):
    return request.build_opener(NoRedirect).open(request.Request(url, data, headers), timeout=timeout)


class HourCache:
    """Disk-backed time shards. Commit a shard only after consuming a complete ClickHouse response."""
    def __init__(self, directory, source):
        self.directory, self.source = Path(directory), source
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.prefix = hashlib.sha256(QUERY.encode()).hexdigest()[:12]

    def fetch(self, db, start, end):
        url = parse.urlsplit(self.source['url'])
        params = parse.parse_qsl(url.query) + [('param_start', start), ('param_end', end),
                                               ('wait_end_of_query', '1')]
        target = parse.urlunsplit(url._replace(query=parse.urlencode(params)))
        headers = {'X-ClickHouse-User': self.source['user'], 'X-ClickHouse-Key': self.source['password']}
        try:
            with post(target, QUERY.encode(), headers, 40) as response:
                def rows():
                    for line in response:
                        r = json.loads(line)
                        yield tuple(r[k] for k in ('uid','kind','ms','level','inter','usd','txn','refunded','bought','opened','session_no'))
                with db:
                    db.executemany('INSERT INTO event VALUES(?,?,?,?,?,?,?,?,?,?,?)', rows())
        except error.HTTPError as exc:
            # Split only resource-limit failures, down to one minute. No incomplete shard is published.
            ch_code = exc.headers.get('X-ClickHouse-Exception-Code', '')
            exc.close()
            if ch_code not in ('158','159','241','307','396') or end - start <= 60000:
                raise
            mid = (start + end) // 2
            self.fetch(db, start, mid)
            self.fetch(db, mid, end)

    def shard(self, hour):
        path = self.directory / f'{self.prefix}-{hour}.sqlite'
        if path.exists():
            path.touch()
            return path
        # The oldest shards are cheap to reconstruct. Private files never leave Mini 2.
        for partial in self.directory.glob('.partial-*'):
            if time.time() - partial.stat().st_mtime > 86400:
                partial.unlink(missing_ok=True)
        used = 0
        for old in sorted(self.directory.glob('*.sqlite'), key=lambda f: f.stat().st_mtime, reverse=True):
            used += old.stat().st_size
            if used > 2 * 1024**3 or time.time() - old.stat().st_mtime > 7 * 86400:
                old.unlink()
        fd, tmp = tempfile.mkstemp(prefix='.partial-', dir=self.directory)
        os.close(fd)
        try:
            with contextlib.closing(sqlite3.connect(tmp)) as db:
                db.execute('CREATE TABLE event(uid TEXT,kind TEXT,ms INTEGER,level INTEGER,inter INTEGER,usd REAL,txn TEXT,refunded INTEGER,bought INTEGER,opened INTEGER,session_no INTEGER)')
                self.fetch(db, hour, hour + HOUR)
                db.execute('CREATE INDEX lookup ON event(uid,ms)')
            os.replace(tmp, path)
        finally:
            Path(tmp).unlink(missing_ok=True)
        return path

    def read(self, members, start, end, visit):
        devices = {uid: m for m in members if not m['ambiguous'] for uid in m['devices']}
        if not devices:
            return
        first = min(m['at'] for m in devices.values()) + start
        last = max(m['at'] for m in devices.values()) + end
        ids = list(devices)
        for hour in range(first // HOUR * HOUR, last, HOUR):
            with contextlib.closing(sqlite3.connect(self.shard(hour))) as db:
                db.row_factory = sqlite3.Row
                for offset in range(0, len(ids), 500):
                    group = ids[offset:offset + 500]
                    sql = 'SELECT * FROM event WHERE uid IN (' + ','.join('?' for _ in group) + ')'
                    for r in db.execute(sql, group):
                        at = devices[r['uid']]['at']
                        if at + start <= r['ms'] < at + end:
                            visit(r, at + start, at + end)


class Install:
    def __init__(self):
        self.returned = False
        self.opened = None
        self.levels = {}
        self.ads = [0, 0]
        self.revenue = [0., 0.]
        self.unpriced = [0, 0]
        self.transactions = {}

    def add(self, r, start, end):
        kind, ms = r['kind'], r['ms']
        if kind == 'session_start':
            self.returned = True
        elif kind == 'level_start':
            lo, hi = self.levels.get(r['level'], (ms, ms))
            self.levels[r['level']] = (min(ms, lo), max(ms, hi))
        elif kind == 'ad_watch':
            i = int(r['inter'])
            self.ads[i] += 1
            if r['usd'] is None or not math.isfinite(r['usd']) or r['usd'] < 0:
                self.unpriced[i] += 1
            else:
                self.revenue[i] += r['usd']
        elif kind == 'purchase':
            if not start <= (r['bought'] or ms) < end:
                return
            key = r['txn'] or str(ms)
            refunded, usd = self.transactions.get(key, (False, None))
            price = r['usd']
            if price is not None and math.isfinite(price) and price >= 0:
                usd = max(price, usd or 0)
            self.transactions[key] = (refunded or r['refunded'], usd)

    def value(self, goal):
        """Metric numerator, denominator, and missing price count for one install."""
        if goal.startswith('install_retention_'):
            return int(self.returned), int(self.opened is not None), 0
        if goal.startswith('retention_'):
            return int(self.returned), 1, 0
        if goal.startswith('level_'):
            _, level, basis = goal.split('_')
            target = self.levels.get(int(level))
            if basis == 'install':
                return int(bool(target)), 1, 0
            previous = self.levels.get(int(level) - 1)
            return int(bool(previous and target and previous[0] < target[1])), int(bool(previous)), 0
        if goal.startswith(('interstitial_', 'rewarded_')):
            fmt, metric = goal.split('_')
            i = int(fmt == 'interstitial')
            n = self.ads[i]
            if metric == 'rpu':
                return self.revenue[i], 1, self.unpriced[i]
            if metric == 'conversion':
                return int(n > 0), 1, 0
            return n, int(n > 0) if metric == 'frequency' else 1, 0
        prices = [usd for refunded, usd in self.transactions.values() if not refunded]
        paid = int(bool(prices))
        usd, missing = sum(p or 0 for p in prices), prices.count(None)
        if goal == 'iap_conversion':
            return paid, 1, 0
        if goal == 'rpu':
            return usd + sum(self.revenue), 1, missing + sum(self.unpriced)
        if goal in ('iap_rpu', 'rppu'):
            return usd, paid if goal == 'rppu' else 1, missing
        raise ValueError('Unknown goal')


def aggregate(job, cache):
    summary = [[dict.fromkeys(FIELDS, 0) for _ in job['goals']] for _ in range(job['groups'])]
    installs = collections.defaultdict(Install)
    if job['goals'][0].startswith('install_retention_'):
        # Establish eligibility from the first session alone, independently of a return.
        day = int(job['goals'][0].split('_')[-1])
        # Query bounds allow one hour of first-open skew on either side.
        return_hours = job['to'] - job['from'] - 2
        def first_session(row, start, end):
            at = start + HOUR
            if (row['kind'] == 'session_start' and row['session_no'] == 1
                    and abs(row['opened'] - at) <= HOUR
                    and row['opened'] <= row['ms'] < row['opened'] + HOUR):
                install = installs[row['uid']]
                install.opened = min(install.opened or row['opened'], row['opened'])
        cache.read(job['members'], -HOUR, 2 * HOUR, first_session)
        def returned(row, start, end):
            install = installs[row['uid']]
            if install.opened is not None and row['kind'] == 'session_start' and row['session_no'] > 1:
                age = row['ms'] - install.opened
                if day * 24 * HOUR <= age < (day * 24 + return_hours) * HOUR:
                    install.returned = True
        cache.read(job['members'], job['from'] * HOUR, job['to'] * HOUR, returned)
    else:
        cache.read(job['members'], job['from'] * HOUR, job['to'] * HOUR,
                   lambda row, start, end: installs[row['uid']].add(row, start, end))
    for m in job['members']:
        for j, goal in enumerate(job['goals']):
            stats = summary[m['arm']][j]
            stats['assigned'] += 1
            if m['ambiguous']:
                stats['ambiguous'] += 1
                continue
            x, y, missing = map(sum, zip(*(installs[uid].value(goal) for uid in m['devices'])))
            stats['missing'] += missing
            if y:
                increments = [1, x, y, x*x, y*y, x*y, int(x > 0), int(x < y)]
                for field, amount in zip(FIELDS, increments):
                    stats[field] += amount
    return summary


def dashboard(config, route, data):
    base = config['dashboard'].rstrip('/')
    origin = parse.urlsplit(base)
    if origin.scheme != 'https' and not (origin.scheme == 'http' and origin.hostname in ('127.0.0.1', 'localhost', '::1')):
        raise ValueError('Dashboard requires HTTPS')
    with post(base + '/internal/experiment-results/' + route, json.dumps(data, allow_nan=False).encode(),
              {'Authorization': 'Bearer ' + config['key'], 'Content-Type': 'application/json'}, 30) as response:
        return None if response.status == 204 else json.load(response)


def run(config, cache):
    job = dashboard(config, 'claim', {'hourlyPreviews': True})
    if not job:
        return False
    dashboard(config, 'commit', {'lease': job['lease'], 'summary': aggregate(job, cache)})
    return True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', type=Path, required=True)
    parser.add_argument('--once', action='store_true')
    args = parser.parse_args()
    os.umask(0o077)
    if args.config.stat().st_mode & 0o077:
        parser.error('Worker config must have mode 0600')
    config = json.loads(args.config.read_text())
    source = json.loads(Path(config['connection']).expanduser().read_text())
    cache = HourCache(Path(config['cache']).expanduser(), source)
    backoff = 5
    while True:
        try:
            worked = run(config, cache)
            if args.once:
                return
            backoff = 5
            time.sleep(0.25 if worked else 60)
        except Exception as exc:
            # Avoid logging bearer keys, query bodies or participant identifiers.
            print('Results refresh failed', type(exc).__name__, getattr(exc, 'code', ''), file=sys.stderr, flush=True)
            if args.once:
                sys.exit(1)
            time.sleep(backoff)
            backoff = min(300, 2 * backoff)


if __name__ == '__main__':
    main()
