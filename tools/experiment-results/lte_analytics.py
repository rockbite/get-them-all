#!/usr/bin/env python3
"""Publish aggregate LTE comparisons over the authenticated Mini 2 bridge."""
import argparse
from bisect import bisect_right
from collections import defaultdict
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import sys

from daily_statistics import CLIENT_VERSION, DAY, PLAYER, player_countries, receipt_shards
from worker import dashboard, HOUR


WINDOW = """app_id='com.rockbite.getthemout'
    AND time >= fromUnixTimestamp64Milli({start:Int64}) AND time < fromUnixTimestamp64Milli({cut:Int64})"""
SHARD = """ AND time >= fromUnixTimestamp64Milli({lo:Int64}) AND time < fromUnixTimestamp64Milli({hi:Int64})"""
FILTERS = """ WHERE env IN ('prod','production')
    AND server_time <= fromUnixTimestamp64Milli({scanEnd:Int64})""" + PLAYER


def load_sql(name):
    sql = Path(__file__).with_name('lte-' + name + '.sql').read_text()
    # Keep both time bounds in PREWHERE so halving an oversized shard cuts the scan.
    return sql.replace('$window', WINDOW + SHARD + FILTERS)


ACTIVITY = load_sql('activity')
WATCHES = load_sql('watches')
PURCHASES = load_sql('purchases')


def marker_scope(sql):
    # Count deliveries in all contributing tables, including late retries. The
    # markers can include extra rows to avoid reading params just to check a cache.
    if sql == PURCHASES:
        feeds = [('event_proto', "event_name='purchase'"), ('purchase', '1')]
    elif sql == WATCHES:
        feeds = [('event_proto', "event_name='ad_watch'"), ('ad_watch', '1')]
    else:
        active = "event_name!='purchase' AND session_number>0 AND session_id!=''"
        feeds = [('event_proto', active), ('et_events', active),
                 ('int_session_start', 'n_session>0'), ('ad_watch', 'n_session>0')]
    selects = [f"SELECT time,server_time FROM source.{table} PREWHERE {WINDOW}{FILTERS} AND {condition}"
               for table, condition in feeds]
    return " FROM (" + " UNION ALL ".join(selects) + ")"


def records(source, job, sql, cache):
    """Reuse unchanged six-hour shards. Event clock and delivery clock are distinct."""
    scan_end = min(job['checked'], job['end'] + DAY)
    cut = scan_end if sql == PURCHASES else min(job['end'], job['checked'])
    scope = marker_scope(sql)
    path = cache / hashlib.sha256((scope + sql).encode()).hexdigest()[:12] if cache else None
    for day in range(job['start'] // DAY * DAY, cut, DAY):
        params = dict(start=max(day, job['start']), cut=min(day + DAY, cut), scanEnd=scan_end)
        for shard in receipt_shards(source, params, path, scope, sql, lambda rows: dict(rows=rows)):
            yield from shard['rows']


def paid_receipts(rows, start, end):
    """Accept a transaction once at its store time, including later refund corrections."""
    transactions = defaultdict(list)
    for row in rows:
        transactions[row['txn']].append(row)
    for versions in transactions.values():
        if any(r['refunded'] or r['test'] in ('true', '1') for r in versions):
            continue
        if not any(r['test'] in ('false', '0') for r in versions):
            continue
        bought = min((int(r['ms']) for r in versions if r['ms'] is not None), default=None)
        if bought is None or not start <= bought < end:
            continue
        versions.sort(key=lambda r: int(r['received']), reverse=True)
        price = next((r['usd'] for r in versions if priced(r['usd'])), None)
        yield dict(versions[0], ms=bought, usd=price)


def priced(usd):
    return usd is not None and math.isfinite(usd) and usd >= 0


def score_key(digits):
    # Same exact ordering as compareCanonical in the game, including very large scores.
    return len(digits), digits


def version_key(version):
    return tuple(map(int, version.split('.'))) if CLIENT_VERSION.fullmatch(version) else ()


def country_map(cache):
    # Statistics assigns the first recorded country, falling back to the install session.
    # An install absent from that snapshot uses its earliest event-window observation.
    path = cache / 'statistics-inputs-v4.json'
    if not path.is_file():
        return {}
    return player_countries(json.loads(path.read_text()))


def add_revenue(rows, hour_at, field, unique):
    seen = set()
    for row in sorted(rows, key=lambda r: int(r['ms'])):
        hour = hour_at(int(row['ms']))
        key = row['item']
        item = hour[field].setdefault(key, dict(key=key, count=0, users=0, usd=0., unpriced=0))
        if not seen:
            hour[unique] += 1
        if key not in seen:
            item['users'] += 1
            seen.add(key)
        item['count'] += 1
        if priced(row['usd']):
            item['usd'] += row['usd']
        else:
            item['unpriced'] += 1


def match_players(members, activity, watches, purchases, cut):
    # The server omits ambiguous devices. Never map a shared device to two entrants.
    owners = {}
    for index, member in enumerate(members):
        for uid in member['devices']:
            if uid in owners:
                raise ValueError('Duplicate participant device')
            owners[uid] = index
    # Unlinked eligible installs contribute only to the estimated participation base.
    observed = defaultdict(list)
    for row in activity:
        uid = row['uid']
        observed[owners.get(uid, uid)].append(row)
    money = defaultdict(list)
    for kind, rows in [('ads', watches), ('iap', purchases)]:
        for row in rows:
            index = owners.get(row['uid'])
            if index is not None and members[index]['joined'] <= int(row['ms']) < cut:
                money[index, kind].append(row)

    return observed, money


def segments(job, members, activity, watches, purchases, countries):
    """Freeze each player in one segment and count each first action in its elapsed hour."""
    start = job['start']
    cut = min(job['end'], job['checked'])
    minimum = version_key(job['minVersion'] or '')
    thresholds = [score_key(t) for t in job['thresholds']]
    observed, money = match_players(members, activity, watches, purchases, cut)
    result = {}
    for identity in observed.keys() | set(range(len(members))):
        member = members[identity] if isinstance(identity, int) else None
        events = observed.get(identity, [])
        eligible = [(int(r['eligible']), r['version'], r['uid']) for r in events
                    if r['eligible'] is not None and version_key(r['version']) >= minimum
                    and start <= int(r['eligible']) < cut]
        if not member and not eligible:
            continue
        active = [(int(r['first']), r['version'], r['uid']) for r in events]
        earliest = min(eligible or active, default=None)
        version = earliest[1] if earliest and CLIENT_VERSION.fullmatch(earliest[1]) else ''
        geo = countries.get(earliest[2]) if earliest else None
        if not geo and member:
            geo = next((countries[uid] for uid in member['devices'] if countries.get(uid)), None)
        if not geo:
            geo = min(((int(r['first']), r['geo']) for r in events if r['geo']), default=(0, ''))[1]
        if not re.fullmatch('[A-Z]{2}', geo):
            geo = ''
        segment = result.setdefault((version, geo), dict(version=version, geo=geo, hours={}, stages=[]))

        def hour_at(ms):
            hour = (ms - start) // HOUR + 1
            return segment['hours'].setdefault(hour, dict(hour=hour, eligible=0, participants=0,
                matched=0, viewers=0, payers=0, ads={}, iap={}))

        # A server join is evidence of eligibility even if analytics was offline.
        at = earliest[0] if eligible else member['joined']
        if member:
            at = min(at, member['joined'])
        hour_at(at)['eligible'] += 1
        if not member:
            continue
        joined = member['joined']
        hour_at(joined)['participants'] += 1
        ads = money[identity, 'ads']
        iap = money[identity, 'iap']
        observed_at = [r[0] for r in active] + [int(r['ms']) for r in ads + iap]
        if observed_at:
            hour_at(max(joined, min(observed_at)))['matched'] += 1
        add_revenue(ads, hour_at, 'ads', 'viewers')
        add_revenue(iap, hour_at, 'iap', 'payers')
        if cut == job['end']:
            if not segment['stages']:
                segment['stages'] = [0] * (len(thresholds) + 1)
            stage = bisect_right(thresholds, score_key(member['score']))
            segment['stages'][stage] += 1

    for segment in result.values():
        segment['hours'] = sorted(segment['hours'].values(), key=lambda h: h['hour'])
        for hour in segment['hours']:
            for field in ('ads', 'iap'):
                hour[field] = sorted(hour[field].values(), key=lambda item: item['key'])
    return sorted(result.values(), key=lambda s: (s['version'], s['geo']))


def publish(config, source, job, countries):
    window = {key: job[key] for key in ('id', 'start', 'end', 'checked')}
    request = dict(window)
    members = []
    while True:
        page = dashboard(config, 'lte-roster', request)
        members.extend(page['members'])
        if page['cursor'] is None:
            break
        request['cursor'] = page['cursor']
    cache = Path(config['cache']).expanduser() / 'lte-analytics' / f"{job['start']:d}-{job['end']:d}"
    receipts = paid_receipts(records(source, job, PURCHASES, cache), job['start'], min(job['checked'], job['end']))
    snapshot = segments(job, members, records(source, job, ACTIVITY, cache),
                        records(source, job, WATCHES, cache), receipts, countries)
    dashboard(config, 'lte-analytics', dict(window, segments=snapshot))
    if job['checked'] >= job['end'] + DAY:
        # The backend has accepted the final aggregate. Discard private per-install shards.
        shutil.rmtree(cache, ignore_errors=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', type=Path, required=True)
    path = parser.parse_args().config
    if path.stat().st_mode & 0o077:
        parser.error('Worker config must have mode 0600')
    os.umask(0o077)
    config = json.loads(path.read_text())
    source = json.loads(Path(config['connection']).expanduser().read_text())
    jobs = dashboard(config, 'lte-windows', {})
    if not jobs:
        return 0
    countries = country_map(Path(config['cache']).expanduser())
    failed = False
    for job in jobs:
        try:
            publish(config, source, job, countries)
        except Exception as exc:
            print('LTE analytics refresh failed', job['id'], type(exc).__name__, getattr(exc, 'code', ''), file=sys.stderr)
            failed = True
    return int(failed)


if __name__ == '__main__':
    sys.exit(main())
