"""Compare every playable campaign rank and venue to a local Eatventure 1.55.5 recovery."""
import argparse
import csv
import json
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('recovery', type=Path, help='recovered build folder containing formulas/ and tables/')
source = parser.parse_args().recovery.resolve()
if not (source / 'formulas' / 'curves.py').is_file() or not (source / 'tables' / 'world-progression.csv').is_file():
    parser.error('The recovered build must contain formulas/curves.py and tables/world-progression.csv')
sys.path.insert(0, str(source / 'formulas'))
from curves import curve

root = Path(__file__).resolve().parents[2]
cities = [*range(1, 61), 61, 121, 161]
# Game emits BigNumber save strings. Compare unrounded currency in Decimal.
game = """
import { levels, levelForCity } from './src/game/economy/Balance.ts';
import { referenceRankPrice, referenceDishValue, referencePrepSeconds } from './src/game/economy/EconomicReference.ts';
import { BigNumber } from './src/game-data/BigNumber.ts';
const out = new BigNumber();
for (const city of JSON.parse(process.argv[1])) {
  for (let slot = 0; slot < levels.length; slot++) {
    const def = levelForCity(slot, city);
    console.log(['venue',city,slot,def.referenceService.restaurant,def.stations.length,
      def.maxStationLevel,def.finishPrice.toSaveString()].join(','));
    for (let s = 0; s < def.stations.length; s++) {
      const unlock = referenceRankPrice(slot, s, 0, city, out).toSaveString();
      for (let rank = 1; rank <= def.maxStationLevel; rank++) {
        console.log([city,slot,s,rank,unlock,referenceRankPrice(slot,s,rank,city,out).toSaveString(),
          referenceDishValue(slot,s,rank,out).toSaveString(),referencePrepSeconds(s)].join(','));
      }
    }
  }
}
"""
with (source / 'tables' / 'world-progression.csv').open() as table:
    originals = {(int(r['city_number']), int(r['restaurant_number']) - 1): r for r in csv.DictReader(table)}
donors = {2: 1, 17: 19, 32: 31, 47: 49}
expected = {}
for city in cities:
    map_city = (city - 1) % 60 + 1
    for slot in range(7):
        donor = donors.get(map_city)
        native_slot = slot - 1 if donor and slot == 6 else slot
        native_city = donor if donor and slot == 5 else map_city
        expected[city, slot] = originals[native_city, native_slot], native_slot

errors = [Decimal(0)] * 5
ranks = venues = 0

def compare(i, actual, expected_amount):
    amount = Decimal(str(expected_amount))
    errors[i] = max(errors[i], abs(Decimal(actual) - amount) / amount)

with subprocess.Popen(['node', '--import', 'tsx', '--input-type=module', '-e', game, json.dumps(cities)],
                      cwd=root, text=True, stdout=subprocess.PIPE) as proc:
    for row in csv.reader(proc.stdout):
        if row[0] == 'venue':
            city, slot = int(row[1]), int(row[2])
            native, native_slot = expected[city, slot]
            count, cap = int(native['station_count']), int(native['max_station_level'])
            if row[3:6] != [native['restaurant_asset'], str(count), str(cap)]:
                sys.exit(f'Venue mismatch at city {city} stop {slot + 1}: {row[3:6]}')
            compare(4, row[6], 1.1 * curve('Balancing', count - 1, cap - 1, city - 1, native_slot)[1])
            venues += 1
        else:
            city, slot, station, rank = map(int, row[:4])
            native_slot = expected[city, slot][1]
            values = curve('Balancing', station, rank - 1, city - 1, native_slot)[:4]
            for i, (actual, amount) in enumerate(zip(row[4:], values, strict=True)):
                compare(i, actual, amount)
            ranks += 1
    if proc.wait():
        sys.exit('Game-side export failed')
expected_ranks = sum(int(n['station_count']) * int(n['max_station_level']) for n, _ in expected.values())
if ranks != expected_ranks or venues != len(expected) or max(errors) > Decimal('1e-8'):
    sys.exit(f'Eatventure comparison failed: {venues} venues, {ranks} rank states, errors {errors}')
print(json.dumps({'venues': venues, 'rankStates': ranks, 'comparisons': 4 * ranks + venues,
                  'maximumRelativeError': {label: str(error) for label, error in
                      zip(('unlock', 'rank', 'dish', 'prep', 'renovation'), errors)}}))
