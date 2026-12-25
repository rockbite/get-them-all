"""Read checksummed native assets independently of the production catalogue generator."""
import csv
import gzip
import hashlib
import json
import sys
from decimal import Decimal
from pathlib import Path

root = Path(sys.argv[1])
manifest = dict(line.split('  ', 1)[::-1] for line in (root / 'SHA256SUMS.txt').read_text().splitlines())


def verified(name):
    path = root / name
    if hashlib.sha256(path.read_bytes()).hexdigest() != manifest[name]:
        raise ValueError('Source checksum mismatch: ' + name)
    return path


def assets(name, key):
    return {row[key]: row['data'] for row in json.loads(verified(f'assets/{name}.json').read_bytes(), parse_float=str)}


def saved_price(value):
    digits, exponent = format(Decimal(value).normalize(), 'e').split('e')
    return digits + 'e' + str(int(exponent))


with verified('tables/world-progression.csv').open(newline='') as stream:
    visits = list(csv.DictReader(stream))
shops = assets('RestaurantUpgradeConfig', 'name')
stations = assets('StationUpgradesConfig', 'file')
layouts = assets('RestaurantLayoutConfig', 'name')
tiers = json.loads(verified('formulas/tier-tables.json').read_bytes())['Balancing']
# All midgame stores use the ordinary growth curve. The large venue contains every
# relevant internal rank and station on that curve. The first and second roles have
# distinct growth on every city's first and second visit, respectively (2108.c).
ceilings = {}
first_ranks = {}
with gzip.open(verified('tables/station-level-curves.csv.gz'), 'rt') as stream:
    for row in csv.DictReader(stream):
        if row['mode'] == 'Balancing' and row['stage_group'] == 'SanFransico' and row['restaurant'] in ('LemonadeStand', 'FoodStand', 'FineDining'):
            rank = int(row['internal_level']) + 1
            if rank == 1:
                first_ranks[(row['restaurant'], int(row['station_index']))] = {field: saved_price(row[field]) for field in ('base_upgrade_price', 'base_open_price', 'base_item_value')}
            if rank in (25, 50, 75, 150, 250):
                ceilings[(row['restaurant'], int(row['station_index']), rank)] = saved_price(row['base_upgrade_price'])

# Creation feature 4521.c. Determine each payload from the raw object's fields.
fields = [('CarCountUpgrades', 'cars', 'Count'), ('TableCountUpgradeData', 'tableSeats', 'CustomerCount'),
          ('WorkerCountUpgrades', 'crew', 'Count'), ('WorkerSpeedUpgrades', 'walkSpeedIncrease', 'SpeedIncrease'),
          ('CustomerCountUpgrades', 'customers', 'Count'), ('AllItemProfitUpgrades', 'value', 'Multiplier')]
station_fields = [('StationProfitUpgrades', 'value', 'Multiplier'), ('StationCookSpeedUpgrades', 'cookSpeedIncrease', 'IncreaseFactor')]
venues = {}
visits_out = []
for visit in visits:
    asset = visit['restaurant_asset']
    role = int(visit['restaurant_number'])
    visits_out.append(dict(city=int(visit['city_number']), stop=role, restaurant=asset, renovation=saved_price(visit['base_renovation_price'])))
    if asset in venues:
        continue
    shop = shops[visit['upgrade_config']]
    source = stations[shop['StationUpgrades']['file']]
    count = int(visit['station_count'])
    cap = int(visit['max_station_level'])
    layout = layouts[visit['layout']]
    areas = layout['AreaData']
    positions = [(area['Idx'], slot) for area in areas for slot in sorted(area['Stations'], key=lambda station: station['Idx'])]
    if len(positions) != count:
        raise ValueError(f'{asset} source station count differs from layout')
    service = dict(restaurant=asset, workerAreas=[a['Idx'] for a in areas if a['WorkerData']],
                   stationAreas=[area for area, _ in positions], stationSlots=[len(s['StationSlots']) for _, s in positions],
                   customerSlots=sum(len(a['Slots']) for a in areas), driveThru=any(a['CarPathData']['CarPath'] for a in areas))
    last_slot = max(service['stationSlots'])
    service['slotUnlockRanks'] = [max(1, tiers['tier_thresholds'][tier]) for tier in tiers['slot_unlock_tiers'][:last_slot]]
    rows = []
    def add(item, kind, field, station=None):
        row = dict(price=saved_price(item['Price']), kind=kind, effect=float(item[field]))
        if 'AreaIdx' in item:
            row['workerArea'] = item['AreaIdx']
        if station is not None:
            row['station'] = chr(97 + station)
        rows.append(row)
    unsupported = [key for key, value in shop.items() if isinstance(value, list) and value and key not in {f[0] for f in fields}]
    if unsupported:
        raise ValueError(f'{asset} contains unsupported perk types {unsupported}')
    for category, kind, field in fields:
        for item in shop[category]:
            add(item, kind, field)
    for category, kind, field in station_fields:
        for station, group in enumerate(source[category][:count]):
            for row in group['Values']:
                add(row, kind, field, station)
    curve = ['LemonadeStand', 'FoodStand'][role - 1] if role <= 2 else 'FineDining'
    venues[asset] = dict(count=count, cap=cap, config=visit['upgrade_config'], service=service, rows=rows,
                         first=[first_ranks[(curve, i)] for i in range(count)],
                         ceilings=[ceilings[(curve, i, cap)] for i in range(count)])
print(json.dumps(dict(venues=venues, visits=visits_out, tiers=tiers), separators=(',', ':')))
