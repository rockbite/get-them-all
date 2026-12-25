"""Bake the offline country and representative point of IANA zones from a system tzdata directory."""
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

tz = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('/usr/share/zoneinfo')
zones = {}
points = {}
# Only these multi-city markets use regional hints. Others use one national favorite.
def degrees(s, width):
    digits = s[1:]
    value = int(digits[:width]) + int(digits[width:width+2]) / 60 + int(digits[width+2:] or 0) / 3600
    return round(value if s[0] == '+' else -value, 3)

for row in (tz / 'zone.tab').read_text().splitlines():
    if not row or row.startswith('#'):
        continue
    country, coord, zone, *_ = row.split('\t')
    zones[zone] = country
    if country in {'US', 'CA', 'AU'}:
        lat, lon = re.findall(r'[+-]\d+', coord)
        points[zone] = [degrees(lat, 2), degrees(lon, 3)]

for row in (tz / 'tzdata.zi').read_text().splitlines():
    if row.startswith(('L ', 'Link ')):
        _, target, alias = row.split()[:3]
        if alias not in zones and target in zones and '/' in alias:
            zones[alias] = zones[target]
            if target in points:
                points[alias] = points[target]

by_country = defaultdict(list)
for zone, country in sorted(zones.items()):
    by_country[country].append(zone)
data = {'countries': {cc: ' '.join(names) for cc, names in sorted(by_country.items())}, 'points': points}
out = Path(__file__).resolve().parents[1] / 'src/game/data/hometown-zones.json'
out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
