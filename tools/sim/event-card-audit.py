"""Regenerate the event-card campaign replay CSV from the repository root."""
from concurrent.futures import ThreadPoolExecutor
import csv
import io
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
DESTINATION = ROOT / 'docs/lte/event-card-city-times.csv'
FIVE = '1977,2026,43,80,119'
THREE = '1977,2026,43'


def scenarios():
    for level, wins in [(1, range(10)), (2, range(1, 10))]:
        yield 'rotation', ['--level', str(level), '--wins', ','.join(map(str, wins)), '--seeds', FIVE]
    for city in [30, 35, 40, 45, 50, 55, 60, 100, 161]:
        levels = [1, 2, 3, 4] if 30 < city < 60 else [1, 2, 3, 4, 5, 10]
        for level in levels:
            wins = '0,9' if level == 1 and city in [60, 100, 161] else '9'
            yield 'repeat', ['--city', str(city), '--level', str(level), '--wins', wins, '--seeds', THREE]
    for city in [30, 161]:
        yield 'outbreak-solo', ['--city', str(city), '--solo', '--wins', '2', '--seeds', FIVE]
        yield 'outbreak-last', ['--city', str(city), '--outbreak-last', '--wins', '8,9', '--seeds', FIVE]
    for level in [1, 2]:
        owned = ['--solo', '--wins', '0,8' if level == 1 else '8', '--level', str(level)]
        yield 'hand-assisted', owned + ['--always-crank', '--venues', '2', '--seeds', FIVE]
        yield 'airport-next-station', owned + ['--airport-opening', '--seeds', ','.join(str(43 + i * 29) for i in range(41))]
        yield 'airport-100-exits', owned + ['--physical', '--airport-100', '--venues', '1', '--seeds', FIVE]
        yield 'outbreak-100-exits', ['--solo', '--wins', '2', '--level', str(level),
                                     '--physical', '--airport-100', '--venues', '1', '--seeds', FIVE]
    yield 'physical-first-two', ['--physical', '--wins', '0,9', '--venues', '2', '--seeds', THREE]


def measure(scenario):
    name, options = scenario
    cmd = ['node', '--import', 'tsx', 'tools/sim/event-card-city.ts', *options]
    out = subprocess.run(cmd, cwd=ROOT, check=True, stdout=subprocess.PIPE, text=True)
    rows = []
    for line in out.stdout.splitlines():
        result = json.loads(line)
        durations = [v if isinstance(v, int) else v['seconds'] for v in result['venues']]
        columns = [''] * 7
        first = 6 if name in ['airport-next-station', 'airport-100-exits', 'outbreak-100-exits'] else 0
        columns[first:first + len(durations)] = durations
        rows.append([name, result['city'], result['seed'], result['wins'], result['cardLevel'],
                     result['seconds'], *columns, result.get('paidPassengers', '') if result.get('airport100') else '',
                     result.get('paidRings', '')])
    return rows


if __name__ == '__main__':
    output = io.StringIO()
    writer = csv.writer(output, lineterminator='\n')
    writer.writerow(['scenario', 'city', 'seed', 'wins_or_solo_card_number', 'owned_card_level',
                     'elapsed_seconds', *(f'venue_{i}_seconds' for i in range(1, 8)),
                     'physical_airport_paid_passengers', 'physical_airport_wallet_rings'])
    with ThreadPoolExecutor(max_workers=2) as pool:
        for rows in pool.map(measure, scenarios()):
            writer.writerows(rows)
    DESTINATION.write_text(output.getvalue())
    print(DESTINATION)
