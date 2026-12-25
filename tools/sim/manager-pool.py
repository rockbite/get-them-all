#!/usr/bin/env python3
"""Campaign-only manager model for docs/eatventure-plan/managers.md.

Simulates accounts that finish every quest, open every venue box, spend their gems on big
boxes and level managers whenever cards and cash allow. Prints the circle bonus an account
starts each city with, next to the Eatventure gear curve recovered in city-progression.html.

Usage: python3 tools/sim/manager-pool.py [accounts] [cash per post-intro cash quest] [days per city] [events: 0 or 1]

Days per city turns on cash for time away. Events adds the cash an event player's cards cost
beyond what the events pay.
"""
import json
import subprocess
import re
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BALANCE = json.loads((ROOT / 'src/game/data/managers.json').read_text())
ACCOUNTS = int(sys.argv[1]) if len(sys.argv) > 1 else 1500
CASH_PER_QUEST = sys.argv[2] if len(sys.argv) > 2 else 'default'
DAYS_PER_CITY = float(sys.argv[3]) if len(sys.argv) > 3 else 0
PLAYS_EVENTS = len(sys.argv) > 4 and sys.argv[4] == '1'
LADDER = BALANCE['ladder']
RARITY = list(BALANCE['rarities'])
VENUE_SECONDS = [112.51, 639.58, 2221.44, 6313.47, 8920.39, 20862.54, 27150.61]
CITIES = 161


def accounts():
    args = ['node', '--import', 'tsx', 'tools/sim/manager-pool.ts', str(ACCOUNTS),
            CASH_PER_QUEST, str(DAYS_PER_CITY), str(int(PLAYS_EVENTS))]
    with subprocess.Popen(args, cwd=ROOT, stdout=subprocess.PIPE, text=True) as runner:
        results = [json.loads(row) for row in runner.stdout]
        if runner.wait():
            raise RuntimeError('Manager economy simulation failed')
        return results


def price(city):
    return 1 + 0.1 * (city - 1) if city <= 22 else city - 19


def eatventure_gear():
    """Median gear multiplier without the x2 ad, from the plotted model."""
    page = (Path(__file__).resolve().parents[2] / 'docs/eatventure-plan/city-progression.html').read_text()
    relative_sales = [row['median'] for row in json.loads(re.search(r'const model=(\[.*?\]);', page, re.S).group(1))]
    scale = 13.26 * relative_sales[21] / price(22)
    return lambda city: scale * price(city) / relative_sales[city - 1] / 2


# Events: one every 3 days, nine themes in turn, so a theme returns every 27 days.
EVENT_DAYS, EVENT_CARDS_PER_RUN = 3, BALANCE['eventReward']['cards']
# This historical model covers the original small card grants, not full-level exclusive awards.
THEMES = [m for m in BALANCE['roster'] if m['scope'] == 'event' and not m.get('eventExclusive')]
EVENT_THEMES = len(THEMES)
HIGH_MANAGERS = sum(m['ability'] == 'highValueChance' for m in THEMES)
HIGH_CHANCE_PER_LEVEL = BALANCE['eventChancePerLevel']['highValueChance']
TOP_MANAGERS = EVENT_THEMES - HIGH_MANAGERS
TOP_CHANCE_PER_LEVEL = BALANCE['eventChancePerLevel']['highestValueChance']


def value_multiplier(high, top, high_bonus=0.0, top_bonus=0.0):
    return 26 * (1 + top_bonus) * top + (1 - top) * (6 * (1 + high_bonus) * high + 1 - high)


def event_level(cards):
    level = 0
    while level < 10 and cards >= sum(LADDER[:level + 1]):
        level += 1
    return level


def print_events(gap_by_city):
    print('\nEvents: every theme finished each time it runs')
    print('rotations day | cards level | 6x chance 26x chance | cover: events only, with box managers | holds city-22 pace to city')
    for rotations in [1, 2, 3, 5, 7, 10, 14, 19, 26]:
        cards = rotations * EVENT_CARDS_PER_RUN
        level = event_level(cards)
        high = HIGH_MANAGERS * HIGH_CHANCE_PER_LEVEL * level
        top = TOP_MANAGERS * TOP_CHANCE_PER_LEVEL * level
        alone = value_multiplier(high, top)
        # Typical box managers by then: epic at level 5 (+50%), legendary chance at level 1 (+8%).
        paired = value_multiplier(high + 0.08, top, 0.5)
        line = next((city for city, gap in enumerate(gap_by_city, 1) if gap > paired), len(gap_by_city))
        print(f'{rotations:5d} {rotations * EVENT_THEMES * EVENT_DAYS:5d} | {cards:4d} {level:4d} | {high:6.1%} {top:6.1%} |'
              f' {alone:5.2f} {paired:5.2f} | {line - 1}')


def print_city_one(first_city_bonus_by_venue):
    neutral = sum(VENUE_SECONDS) / 3600
    with_managers = sum(t / m for t, m in zip(VENUE_SECONDS, first_city_bonus_by_venue)) / 3600
    print(f'\nCity 1 on the reference buyer: {neutral:.1f} h with no bonus, {with_managers:.1f} h with managers arriving')
    print('bonus while playing each venue: ' + ' '.join(f'{m:.2f}' for m in first_city_bonus_by_venue))


def main():
    gear = eatventure_gear()
    played = accounts()
    runs = [rows for rows, _, _ in played]
    hold = price(22) / gear(22)
    print(f'{ACCOUNTS} accounts, {CASH_PER_QUEST} cash per cash quest, {DAYS_PER_CITY:g} days per city,'
          f' events {"on" if PLAYS_EVENTS else "off"}')
    print('city price | EV gear  ours p10/median/p90 | sales vs city 22: EV ours | short of cash | levels/city | mean level c/r/e/l')
    previous = (0, 0)
    for city in [1, 2, 3, 5, 10, 15, 22, 26, 30, 40, 50, 61, 80, 100, 121, 161]:
        at = [run[city - 1] for run in runs]
        bonus = sorted(1 + row['bonus'] for row in at)
        p10, median, p90 = bonus[ACCOUNTS // 10], bonus[ACCOUNTS // 2], bonus[9 * ACCOUNTS // 10]
        levels = statistics.mean(row['levels'] for row in at)
        pace = (levels - previous[1]) / (city - previous[0])
        previous = (city, levels)
        short = 100 * sum(row['short_of_cash'] for row in at) / ACCOUNTS
        mean = '/'.join(f"{statistics.mean(row['mean_level'][r] for row in at):.1f}" for r in RARITY)
        print(f'{city:4d} {price(city):5.1f} | {gear(city):6.2f}  {p10:6.2f} {median:6.2f} {p90:6.2f} |'
              f' {price(city) / gear(city) / hold:5.2f} {price(city) / median / hold:5.2f} | {short:4.0f}% | {pace:5.2f} | {mean}')

    samples = ACCOUNTS * 51
    print('\nInside a city, cities 10 to 60. Share of accounts that are:')
    print('venue                         ' + ' '.join(f'{v + 1:5d}' for v in range(7)))
    print('short of cash as it starts    ' + ' '.join(f'{100 * sum(r[v][0] for _, r, _ in played) / samples:4.0f}%' for v in range(7)))
    print('short of cards as it ends     ' + ' '.join(f'{100 * sum(r[v][1] for _, r, _ in played) / samples:4.0f}%' for v in range(7)))

    medians = [statistics.median(1 + run[c]['bonus'] for run in runs) for c in range(CITIES)]
    print_events([price(c + 1) / medians[c] / hold for c in range(CITIES)])
    print_city_one([statistics.median(first[v] for _, _, first in played) for v in range(len(VENUE_SECONDS))])


main()
