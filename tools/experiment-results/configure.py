#!/usr/bin/env python3
"""Prepare the Mini 2 key and launchd manifest. The operator starts the service separately."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import secrets
import sys
from urllib.parse import urlsplit

parser = argparse.ArgumentParser()
parser.add_argument('dashboard', help='HTTPS origin of the dashboard backend')
publishers = parser.add_mutually_exclusive_group()
publishers.add_argument('--daily-statistics', action='store_true', help='Prepare the daily performance publisher')
publishers.add_argument('--statistics-filters', action='store_true', help='Process saved version filters from the local snapshot')
publishers.add_argument('--live-progress', action='store_true', help='Publish observed experiment level counts every minute')
publishers.add_argument('--event-sales', action='store_true', help='Prepare the five-minute event sales publisher')
publishers.add_argument('--lte-analytics', action='store_true', help='Prepare the LTE comparison publisher')
args = parser.parse_args()
origin = urlsplit(args.dashboard)
if (origin.scheme != 'https' or not origin.hostname or origin.username or origin.password
        or origin.path not in ('', '/') or origin.query or origin.fragment):
    parser.error('Supply the HTTPS origin of the backend')
os.umask(0o077)
home = Path.home()
folder = home / '.config/rockbite-experiment-results'
folder.mkdir(mode=0o700, parents=True, exist_ok=True)
config = folder / 'worker.json'
if config.exists():
    saved = json.loads(config.read_text())
    if saved['dashboard'] != args.dashboard.rstrip('/'):
        parser.error('Existing key belongs to another dashboard')
    key = saved['key']
else:
    connection = home / '.config/rockbite-launch-race/connection.json'
    if not connection.is_file():
        parser.error('Mini 2 ClickHouse connection file is missing')
    key = secrets.token_urlsafe(32)
    with config.open('x') as f:
        json.dump(dict(dashboard=args.dashboard.rstrip('/'), key=key,
                       connection=str(connection), cache=str(folder/'cache')), f)
if args.live_progress:
    job, label, schedule = 'live_progress.py', 'com.rockbite.experiment-live-progress', {'StartInterval': 60}
elif args.daily_statistics:
    job, label, schedule = 'daily_statistics.py', 'com.rockbite.daily-statistics', {'StartInterval': 900}
elif args.statistics_filters:
    job, label, schedule = 'daily_statistics.py', 'com.rockbite.statistics-filters', {'StartInterval': 10}
elif args.event_sales:
    job, label, schedule = 'event_sales.py', 'com.rockbite.event-sales', {'StartInterval': 300}
elif args.lte_analytics:
    job, label, schedule = 'lte_analytics.py', 'com.rockbite.lte-analytics', {'StartInterval': 900}
else:
    job, label, schedule = 'worker.py', 'com.rockbite.experiment-results', {'KeepAlive': True, 'ThrottleInterval': 60}
worker = Path(__file__).with_name(job).resolve()
log = 'statistics-filters.log' if args.statistics_filters else worker.stem.replace('_', '-') + '.log'
agent = home / 'Library/LaunchAgents' / (label + '.plist')
agent.parent.mkdir(parents=True, exist_ok=True)
agent.write_bytes(plistlib.dumps(dict(Label=label, ProgramArguments=[sys.executable,str(worker),'--config',str(config)] + (['--filters'] if args.statistics_filters else []),
                                      RunAtLoad=True, **schedule,
                                      StandardErrorPath=str(folder/log))))
print('EXPERIMENT_RESULTS_KEY_SHA256=' + hashlib.sha256(key.encode()).hexdigest())
print('Prepared', agent)
