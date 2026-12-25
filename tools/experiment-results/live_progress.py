#!/usr/bin/env python3
"""Publish level starts observed since assignment. Keep the receipt cursor and events on Mini 2."""
import argparse
import json
import os
from pathlib import Path
import sqlite3
from urllib.error import HTTPError

from daily_statistics import query
from worker import dashboard, HOUR

LEVELS = """SELECT user_id,toUnixTimestamp64Milli(time) AS ms,JSONExtractInt(params,'level') AS level
    FROM source.event_proto PREWHERE app_id='com.rockbite.getthemout' AND event_name='level_start'
    AND server_time >= fromUnixTimestamp64Milli({lo:Int64}) AND server_time < fromUnixTimestamp64Milli({hi:Int64})
    WHERE env IN ('prod','production') AND user_id!='' AND user_id NOT ILIKE '%preloaded%' AND level IN (1,2)"""


def ingest(db, source, lo, hi):
    try:
        events = query(source, LEVELS, dict(lo=lo, hi=hi))
    except HTTPError as exc:
        if exc.headers.get('X-ClickHouse-Exception-Code') not in ('158', '159', '241', '307', '396') or hi-lo <= 1000:
            raise
        exc.close()
        mid = (lo+hi)//2
        ingest(db, source, lo, mid)
        ingest(db, source, mid, hi)
        return
    with db:
        db.executemany('INSERT OR IGNORE INTO event VALUES(?,?,?)',
                       ((r['user_id'], r['ms'], r['level']) for r in events))
        db.execute('UPDATE cursor SET through_ms=?', (hi,))


def sync_events(db, source, start, checked):
    db.execute('CREATE TABLE IF NOT EXISTS event(uid TEXT,ms INTEGER,level INTEGER,PRIMARY KEY(uid,ms,level)) WITHOUT ROWID')
    db.execute('CREATE TABLE IF NOT EXISTS cursor(start_ms INTEGER,through_ms INTEGER)')
    cursor = db.execute('SELECT start_ms,through_ms FROM cursor').fetchone()
    if cursor is None or start < cursor[0]:
        with db:
            db.execute('DELETE FROM cursor')
            db.execute('INSERT INTO cursor VALUES(?,?)', (start, start))
        lo = start
    else:
        # Replay two minutes of receipts so a just-inserted ClickHouse block can become visible.
        lo = max(start, cursor[1] - 120000)
        if start > cursor[0]:
            with db:
                db.execute('DELETE FROM event WHERE ms < ?', (start,))
                db.execute('UPDATE cursor SET start_ms=?', (start,))
    while lo < checked:
        hi = min(checked, lo + HOUR)
        ingest(db, source, lo, hi)
        lo = hi


def count_members(db, members, checked, groups):
    for member in members:
        totals = groups[member['group']]
        totals['enrolled'] += 1
        levels = set()
        for uid in member['devices']:
            levels.update(row[0] for row in db.execute(
                'SELECT DISTINCT level FROM event WHERE uid=? AND ms>=? AND ms<=?', (uid, member['at'], checked)))
        totals['started'] += 1 in levels
        totals['reached'] += 2 in levels


def publish(config, source, db):
    jobs = dashboard(config, 'live-experiments', {})
    if not jobs:
        return
    sync_events(db, source, min(j['start'] for j in jobs), jobs[0]['checked'])
    for job in jobs:
        totals = {g: dict(name=g, enrolled=0, started=0, reached=0) for g in job['groups']}
        cursor = ''
        while cursor is not None:
            page = dashboard(config, 'live-roster', dict(id=job['id'], checked=job['checked'], after=cursor))
            count_members(db, page['members'], job['checked'], totals)
            cursor = page['next']
        dashboard(config, 'live-progress', dict(id=job['id'], checked=job['checked'], groups=list(totals.values())))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', required=True, type=Path)
    path = parser.parse_args().config
    if path.stat().st_mode & 0o077:
        parser.error('Worker config must have mode 0600')
    os.umask(0o077)
    config = json.loads(path.read_text())
    cache = Path(config['cache']).expanduser()
    cache.mkdir(mode=0o700, parents=True, exist_ok=True)
    with sqlite3.connect(cache / 'live-levels.sqlite') as db:
        publish(config, json.loads(Path(config['connection']).expanduser().read_text()), db)
