#!/usr/bin/env python3
"""Publish worldwide daily operating metrics, using ClickHouse receipt time in Yerevan."""
import argparse
from bisect import bisect_right
from itertools import accumulate
from datetime import date, datetime, timedelta, timezone
import json
import re
from pathlib import Path
from statistics import median
import tempfile
import time
from urllib import error, parse

from worker import dashboard, post

LAUNCH = date(2026, 11, 24)
ZONE = 'Asia/Yerevan'
SOURCE = """ FROM source.event_proto FINAL WHERE app_id='com.rockbite.getthemout'
    AND env IN ('prod','production') AND server_time < fromUnixTimestamp64Milli({cut:Int64}) """
VERSION = " AND client_version!='' "
DEFAULT_EXCLUDED = ['0.1.3']
CLIENT_VERSION = re.compile(r'[0-9]{1,9}\.[0-9]{1,3}\.[0-9]{1,3}')
PLAYER = " AND user_id!='' AND user_id NOT ILIKE '%preloaded%' "
ACTIVE = "session_number>0 AND session_id!='' AND event_name!='purchase'" + PLAYER
SETTINGS = """ SETTINGS max_threads=1,priority=10,max_execution_time=40,max_memory_usage=402653184,
    max_bytes_to_read=1073741824,max_result_rows=50000 FORMAT JSONEachRow"""


def only_event(source, name):
    # Prune by keys before loading receipt payloads in the replacing-merge scan.
    return source.replace("FINAL WHERE app_id=", f"FINAL PREWHERE event_name='{name}' AND app_id=", 1).replace(
        " AND env IN", " WHERE env IN", 1)


def group_day(timestamp):
    return f"""toDate({timestamp},'{ZONE}') AS day,
        dateDiff('second',toStartOfDay({timestamp},'{ZONE}'),{timestamp}) < {{elapsed:UInt32}} AS beforeCut"""


def query(source, sql, parameters):
    url = parse.urlsplit(source['url'])
    params = parse.parse_qsl(url.query) + [('wait_end_of_query', '1')]
    params.extend(('param_' + k, v) for k, v in parameters.items())
    url = parse.urlunsplit(url._replace(query=parse.urlencode(params)))
    headers = {'X-ClickHouse-User': source['user'], 'X-ClickHouse-Key': source['password']}
    with post(url, (sql + SETTINGS).encode(), headers, 60) as response:
        return [json.loads(line) for line in response]


def save_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, delete=False) as f:
        json.dump(value, f)
    Path(f.name).replace(path)


def receipt_shards(source, params, cache, scope, sql, compact):
    periods = query(source, """SELECT intDiv(toUnixTimestamp64Milli(time),21600000)*21600000 AS shard,
        count() AS n,max(toUnixTimestamp64Milli(server_time)) AS latest""" + scope + " GROUP BY shard", params)
    def fetch(lo, hi):
        try:
            return query(source, sql, dict(params, lo=lo, hi=hi))
        except error.HTTPError as exc:
            if exc.headers.get('X-ClickHouse-Exception-Code') not in ('307','396','241','158') or hi-lo <= 60000:
                raise
            exc.close()
            mid = (lo + hi) // 2
            return fetch(lo, mid) + fetch(mid, hi)

    for period in periods:
        lo = int(period['shard'])
        mark = [period['n'], period['latest']]
        path = cache / (str(lo) + '.json') if cache else None
        saved = json.loads(path.read_text()) if path and path.exists() else {}
        if saved.get('mark') != mark:
            saved = dict(mark=mark, **compact(fetch(lo, lo + 21600000)))
            if path:
                save_json(path, saved)
        yield saved


def revenue_events(source, params, cache):
    # Daily financial reporting uses receipt time even when device clocks drift.
    scope = SOURCE + VERSION + " AND event_name IN ('purchase','ad_watch')"
    sql = """SELECT toUnixTimestamp64Milli(server_time) AS received,event_name,client_version AS version,hex(SHA256(user_id)) AS player,
        if(event_name='purchase',hex(SHA256(JSONExtractString(params,'transaction_id'))),'') AS tx,
        if(event_name='purchase',JSONExtractFloat(params,'value_usd'),JSONExtractFloat(params,'ad_revenue')) AS usd,
        event_name='purchase' AND JSONExtractRaw(params,'is_refunded')!='false' AS refunded""" + scope + """
        AND time>=fromUnixTimestamp64Milli({lo:Int64}) AND time<fromUnixTimestamp64Milli({hi:Int64})
        AND (event_name='ad_watch' OR (JSONExtractRaw(params,'test')='false' AND JSONExtractString(params,'transaction_id')!=''))"""
    def compact(rows):
        ads, paid = [], []
        for row in rows:
            ms = int(row['received'])
            if row['event_name'] == 'ad_watch':
                if row['usd']:
                    ads.append([row['player'], ms, row['usd'], row['version']])
            else:
                paid.append([row['tx'], row['player'], ms, row['usd'], bool(row['refunded']), row['version']])
        return dict(ads=ads, paid=paid)

    purchases = {}
    for saved in receipt_shards(source, params, cache, scope, sql, compact):
        yield from saved['ads']
        for tx, player, ms, usd, refunded, version in saved['paid']:
            previous = purchases.get(tx)
            if previous:
                owner, first, latest, price, was_refunded, original_version = previous
                purchases[tx] = (owner if first <= ms else player, min(first, ms), max(latest, ms),
                                 usd if ms >= latest else price, refunded or was_refunded, original_version if first <= ms else version)
            else:
                purchases[tx] = (player, ms, ms, usd, refunded, version)
    for player, first, _, usd, refunded, version in purchases.values():
        if not refunded:
            yield player, first, usd, version


DAY = 86400000
LTV_MIN = 140


def ltv_events(source, params, cache, openings):
    # Receipt-time reports have different validity and attribution rules. For
    # seniority keep event time and include events with no reported client build.
    scope = SOURCE + " AND event_name IN ('ad_watch','purchase') AND time >= fromUnixTimestamp64Milli({launch:Int64}) AND time < fromUnixTimestamp64Milli({cut:Int64})"
    sql = """SELECT hex(SHA256(user_id)) AS player, toUnixTimestamp64Milli(time) AS ms,
        if(event_name='purchase',hex(SHA256(coalesce(nullIf(JSONExtractString(params,'transaction_id'),''),
            nullIf(JSONExtractString(params,'order_id'),''),concat(toString(time),':',params)))),'') AS tx,
        toFloat64OrZero(trim(BOTH '"' FROM JSONExtractRaw(params,if(event_name='purchase','value_usd','ad_revenue')))) AS usd,
        lower(trim(BOTH '"' FROM JSONExtractRaw(params,'test'))) IN ('false','0') AND
        lower(trim(BOTH '"' FROM JSONExtractRaw(params,'is_refunded'))) NOT IN ('true','1') AND
        lower(trim(BOTH '"' FROM JSONExtractRaw(params,'is_renewed'))) NOT IN ('true','1') AS valid""" + scope + """
        AND time>=fromUnixTimestamp64Milli({lo:Int64}) AND time<fromUnixTimestamp64Milli({hi:Int64})
        AND (event_name='purchase' OR (
            lower(trim(BOTH '"' FROM JSONExtractRaw(params,'is_interstitial'))) IN ('true','1','false','0')
            AND lower(trim(BOTH '"' FROM JSONExtractRaw(params,'is_banner'))) NOT IN ('true','1')))"""
    def compact(rows):
        return dict(events=[[r['player'], int(r['ms']), r['tx'], r['usd'], bool(r['valid'])] for r in rows])

    purchases = {}
    for shard in receipt_shards(source, params, cache, scope, sql, compact):
        for player, ms, tx, usd, valid in shard['events']:
            opened = openings.get(player)
            if opened is None or not opened <= ms < params['cut']:
                continue
            if not tx:
                yield player, ms, usd
                continue
            key = (player, tx)
            first, amount, approved = purchases.get(key, (ms, usd, True))
            if ms < first:
                first, amount = ms, usd
            purchases[key] = (first, amount, approved and valid)
    for (player, _), (first, usd, valid) in purchases.items():
        if valid:
            yield player, first, usd


def ltv_curve(installs, events, checked, selected):
    today = checked // DAY
    starts = {player: opened for player, opened, version in installs if selected(version) and opened // DAY < today}
    if len(starts) < LTV_MIN:
        return []
    # Everyone installed on or before the 140th-oldest install date has
    # completed the longest UTC horizon supported by the requested minimum.
    last_install_day = sorted(starts.values())[LTV_MIN - 1] // DAY
    horizon = today - last_install_day - 1
    eligible = {player: opened for player, opened in starts.items() if opened // DAY <= last_install_day}
    by_day = [0.] * (horizon + 1)
    for player, ms, usd in events:
        opened = eligible.get(player)
        if opened is None or ms < opened:
            continue
        age = ms // DAY - opened // DAY
        if age <= horizon:
            by_day[age] += usd
    return [dict(day=day, users=len(eligible), revenue=total) for day, total in enumerate(accumulate(by_day))]


def install_records(source, params, shard=0, parts=1):
    sql = """SELECT hex(SHA256(user_id)) AS player,toUnixTimestamp64Milli(min(server_time)) AS installed,
        argMin(upper(trimBoth(geo)),server_time) AS country,
        argMin(install_client_version,server_time) AS version""" + only_event(SOURCE, 'session_start') + PLAYER + """
        AND session_number=1 AND cityHash64(user_id) % {parts:UInt32} = {shard:UInt32}
        GROUP BY user_id HAVING version!=''"""
    try:
        rows = query(source, sql, dict(params, shard=shard, parts=parts))
    except error.HTTPError as exc:
        if exc.headers.get('X-ClickHouse-Exception-Code') != '396' or parts >= 256:
            raise
        exc.close()
        yield from install_records(source, params, shard, parts * 2)
        yield from install_records(source, params, shard + parts, parts * 2)
        return
    for row in rows:
        yield row['player'], int(row['installed']), row['country'], row['version']


def estimate(history, current, field):
    shares = [early[field] / total[field] for total, early in history if total[field] > 0]
    if len(shares) < 2 or median(shares) <= 0:
        return None
    projection = current[field] / median(shares)
    return projection if field == 'revenue' else round(projection)


def add_lifetime(days, forecast, new_users_forecast):
    previous_revenue, previous_users = 0., 0
    for day in days:
        # firstSeen is the number of distinct players first seen on an eligible version that day.
        new_users = day.pop('firstSeen')
        day['lifetime'] = dict(revenue=previous_revenue + day['revenue'], users=previous_users + new_users)
        if day is days[-1]:
            forecast['lifetime'] = dict(
                revenue=None if forecast['revenue'] is None else previous_revenue + forecast['revenue'],
                users=None if new_users_forecast is None else previous_users + new_users_forecast)
        previous_revenue, previous_users = day['lifetime']['revenue'], day['lifetime']['users']


def daily_activity(source, params, dates, cache):
    """Keep a player's first and last activity receipt per Yerevan date on Mini 2."""
    paths = {d: cache / (d + '.json') for d in dates} if cache else {}
    start = next(d for d in dates if d == dates[-1] or not cache or not paths[d].is_file())
    # The receipt date determines DAU. Device clocks can be far ahead or behind.
    # Discover candidate event-time ranges from narrow columns, then use the
    # table's (app_id, time) index for each deduplicated activity scan.
    receipt_window = " AND server_time>=toDateTime({start:Date},'Asia/Yerevan')"
    bounds = query(source, """SELECT intDiv(toUnixTimestamp64Milli(time),86400000) AS bucket,
        min(toUnixTimestamp64Milli(time)) AS lo, max(toUnixTimestamp64Milli(time)) AS hi
        FROM source.event_proto WHERE app_id='com.rockbite.getthemout'
        AND server_time < fromUnixTimestamp64Milli({cut:Int64})""" + receipt_window + " GROUP BY bucket",
        dict(params, start=start))
    sql = f"""SELECT toDate(server_time,'{ZONE}') AS day,hex(SHA256(user_id)) AS player,client_version AS version,
        toUnixTimestamp64Milli(min(server_time)) AS first,toUnixTimestamp64Milli(max(server_time)) AS last""" + SOURCE + VERSION + receipt_window + """
        AND time>=fromUnixTimestamp64Milli({lo:Int64}) AND time<fromUnixTimestamp64Milli({hi:Int64})
        AND """ + ACTIVE + " GROUP BY day,user_id,client_version"

    def read_range(lo, hi):
        try:
            rows = query(source, sql, dict(params, start=start, lo=lo, hi=hi))
        except error.HTTPError as exc:
            if exc.headers.get('X-ClickHouse-Exception-Code') not in ('307','396','241','158') or hi - lo <= 60000:
                raise
            exc.close()
            mid = (lo + hi) // 2
            yield from read_range(lo, mid)
            yield from read_range(mid, hi)
            return
        yield from rows

    spans = {d: {} for d in dates if d >= start}
    for bucket in bounds:
        for row in read_range(int(bucket['lo']), int(bucket['hi']) + 1):
            by_player = spans[row['day']]
            key = (row['player'], row['version'])
            first, last = int(row['first']), int(row['last'])
            if key in by_player:
                earlier, later = by_player[key]
                first, last = min(first, earlier), max(last, later)
            by_player[key] = (first, last)
    fresh = {d: [(p, first, last, v) for (p, v), (first, last) in by_player.items()]
             for d, by_player in spans.items()}
    for d in dates:
        if d in fresh:
            if cache and d != dates[-1]:
                save_json(paths[d], fresh[d])
            yield d, fresh.pop(d)
        else:
            yield d, json.loads(paths[d].read_text())


RETENTION_MIN = 120
MAX_RETENTION_DAY = 100


def seniority_records(source, params, shard=0, parts=1):
    # Match Analytics Hub's Prototype Explorer. Resolve install traits across
    # all events before filtering the cohort, including installs missing session 1.
    sql = f"""SELECT hex(SHA256(user_id)) AS player, upper(trimBoth(argMinIf(geo,time,geo!=''))) AS country,
        toUnixTimestamp64Milli(minIf(first_open, first_open > toDateTime(0))) AS opened,
        argMinIf(install_client_version,time,install_client_version!='') AS install_version,
        arrayFilter(day -> day > intDiv(opened,{DAY}) AND day <= intDiv(opened,{DAY})+{MAX_RETENTION_DAY},
            groupUniqArrayIf(intDiv(toUnixTimestamp64Milli(time),{DAY}),
                             event_name!='purchase')) AS returns
        FROM source.event_proto WHERE app_id='com.rockbite.getthemout'
        AND env IN ('prod','production') AND time < fromUnixTimestamp64Milli({{cut:Int64}})
        AND server_time < fromUnixTimestamp64Milli({{cut:Int64}})""" + PLAYER + """
        AND cityHash64(user_id) % {parts:UInt32} = {shard:UInt32}
        GROUP BY user_id HAVING opened >= {launch:Int64} AND opened < {cut:Int64}"""
    launch = int(datetime.combine(LAUNCH, datetime.min.time(), timezone.utc).timestamp()) * 1000
    try:
        rows = query(source, sql, dict(params, launch=launch, shard=shard, parts=parts))
    except error.HTTPError as exc:
        if exc.headers.get('X-ClickHouse-Exception-Code') != '396' or parts >= 256:
            raise
        exc.close()
        yield from seniority_records(source, params, shard, parts * 2)
        yield from seniority_records(source, params, shard + parts, parts * 2)
        return
    for row in rows:
        yield row['player'], int(row['opened']), row['install_version'], row['country'], row['returns']


def retention_curve(records, checked, selected):
    today = checked // DAY
    install_days, retained = [], [0] * (MAX_RETENTION_DAY + 1)
    for install_day, install_version, returns in records:
        if not selected(install_version) or install_day >= today:
            continue
        install_days.append(install_day)
        for day in returns:  # ClickHouse supplies distinct UTC dates per player across builds.
            day = int(day)
            if day < today:
                retained[day - install_day] += 1
    install_days.sort()
    points = []
    retained[0] = len(install_days)  # Every eligible install belongs to its D0 baseline.
    for age in range(MAX_RETENTION_DAY + 1):
        users = bisect_right(install_days, today - age - 1)
        if users < RETENTION_MIN:
            break
        points.append(dict(day=age, users=users, retained=retained[age]))
    return points


def snapshot_dates(local):
    return [(LAUNCH + timedelta(days=i)).isoformat() for i in range((local.date() - LAUNCH).days + 1)]


def load_inputs(source, checked, cache=None):
    local = datetime.fromtimestamp(checked / 1000, timezone(timedelta(hours=4)))
    params = dict(cut=checked)
    records = list(seniority_records(source, params))
    openings = {p: opened for p, opened, _, _, _ in records}
    launch = int(datetime.combine(LAUNCH, datetime.min.time(), timezone.utc).timestamp()) * 1000
    return dict(checked=checked, installs=list(install_records(source, params)),
                seniority=records,
                ltvEvents=list(ltv_events(source, dict(params, launch=launch), cache / 'ltv-receipts-v2' if cache else None, openings)),
                activity=list(daily_activity(source, params, snapshot_dates(local), cache / 'activity-by-version-v1' if cache else None)),
                revenue=list(revenue_events(source, params, cache / 'receipts-by-version-v1' if cache else None)))


def player_countries(inputs):
    # Prefer the earliest known country across builds, falling back to the first install session.
    result = {p: geo for p, _, geo, _ in inputs['installs']}
    result.update((p, geo) for p, _, _, geo, _ in inputs['seniority'] if geo)
    return result


def build_snapshot(inputs, excluded, countries=()):
    checked = inputs['checked']
    local = datetime.fromtimestamp(checked / 1000, timezone(timedelta(hours=4)))
    elapsed = local.hour * 3600 + local.minute * 60
    dates = snapshot_dates(local)
    available = set()
    blocked = set(excluded)
    def selected(version):
        if version not in available:
            if not CLIENT_VERSION.fullmatch(version):
                return False
            available.add(version)
        return version not in blocked

    region = set(countries)
    country_by_player = player_countries(inputs)
    records = inputs['seniority']
    def in_region(player):
        return not region or country_by_player.get(player) in region

    cohort = [(p, opened, version, returns) for p, opened, version, _, returns in records
              if selected(version) and in_region(p)]
    mature = sum(opened <= checked - DAY for _, opened, _, _ in cohort)
    totals, early = ({day: dict(revenue=0., installs=0, dau=0, firstSeen=0) for day in dates} for _ in range(2))
    installs = {}
    for player, installed, _, version in inputs['installs']:
        if not selected(version) or not in_region(player):
            continue
        installs[player] = installed

    seen_players = set()
    for d, spans in inputs['activity']:
        # A player can update on the same day. Union selected activity before
        # counting DAU and first-seen players.
        players = {}
        for player, first, _, version in spans:
            if not selected(version) or not in_region(player):
                continue
            players[player] = min(first, players.get(player, first))
        totals[d]['dau'] = len(players)
        midnight = int(datetime.fromisoformat(d).replace(tzinfo=local.tzinfo).timestamp()) * 1000
        for player, first in players.items():
            before_cut = first < midnight + elapsed * 1000
            early[d]['dau'] += int(before_cut)
            if player not in seen_players:
                totals[d]['firstSeen'] += 1
                early[d]['firstSeen'] += int(before_cut)
                seen_players.add(player)
    for installed in installs.values():
        at = datetime.fromtimestamp(installed / 1000, local.tzinfo)
        d = at.date().isoformat()
        totals[d]['installs'] += 1
        if at.hour * 3600 + at.minute * 60 < elapsed:
            early[d]['installs'] += 1

    for player, received, usd, version in inputs['revenue']:
        if not selected(version) or not in_region(player):
            continue
        at = datetime.fromtimestamp(received / 1000, local.tzinfo)
        d = at.date().isoformat()
        totals[d]['revenue'] += usd
        if at.hour * 3600 + at.minute * 60 < elapsed:
            early[d]['revenue'] += usd

    ltv = ltv_curve([(p, opened, v) for p, opened, v, _ in cohort], inputs['ltvEvents'], checked, selected)
    history = [(totals[d], early[d]) for d in dates[-4:-1]]
    forecast = {k: estimate(history, totals[dates[-1]], k) for k in ('revenue', 'installs', 'dau')}
    days = [dict(day=d, **totals[d]) for d in dates]
    add_lifetime(days, forecast, estimate(history, totals[dates[-1]], 'firstSeen'))
    return dict(checked=checked, days=days, forecast=forecast, ltvUtc=ltv, countries=sorted(region), matureUsers24h=mature,
                retentionUtc=retention_curve([(opened // DAY, v, returns) for _, opened, v, returns in cohort], checked, selected),
                versions=sorted(available, key=lambda v: tuple(int(p) for p in v.split('.'))), excluded=list(excluded))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', type=Path, required=True)
    parser.add_argument('--filters', action='store_true')
    args = parser.parse_args()
    config = json.loads(args.config.read_text())
    cache = Path(config['cache']).expanduser()
    path = cache / 'statistics-inputs-v4.json'
    if args.filters:
        jobs = dashboard(config, 'daily-statistics-filters', {'geo': True})
        if jobs and path.exists():
            inputs = json.loads(path.read_text())
            for job in jobs:
                excluded, countries = (job, []) if isinstance(job, list) else (job['excluded'], job['countries'])
                dashboard(config, 'daily-statistics', build_snapshot(inputs, excluded, countries))
    else:
        inputs = load_inputs(json.loads(Path(config['connection']).expanduser().read_text()), int(time.time() // 60) * 60000, cache)
        report = build_snapshot(inputs, DEFAULT_EXCLUDED)
        save_json(path, inputs)
        dashboard(config, 'daily-statistics', report)
