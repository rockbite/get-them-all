"""Export original Food Truck records, preserving every currency field as a decimal string."""
import csv
from decimal import Decimal
import gzip
import hashlib
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
easy = "--easy" in sys.argv[2:]
mode = "EasierRestaurantDifficultyExperimentBalancing" if easy else "Balancing"
manifest = dict(line.rstrip().split("  ", 1)[::-1] for line in (root / "SHA256SUMS.txt").read_text().splitlines())

def verified(name):
    path = root / name
    if hashlib.sha256(path.read_bytes()).hexdigest() != manifest[name]:
        raise ValueError(f"Recovery checksum mismatch for {name}")
    return path

def asset(kind, field, value):
    records = json.loads(verified(f"assets/{kind}.json").read_bytes(), parse_float=str)
    return next(row["data"] for row in records if row[field] == value)

with verified("tables/world-progression.csv").open() as stream:
    venue = next(r for r in csv.DictReader(stream) if r["city_number"] == "1" and r["restaurant_asset"] == "FoodTruck")
with gzip.open(verified("tables/station-level-curves.csv.gz"), "rt") as stream:
    ranks = [r for r in csv.DictReader(stream) if r["mode"] == mode and r["stage_group"] == "SanFransico" and r["restaurant"] == "FoodTruck"]
assert len(ranks) == 225 and venue["max_station_level"] == "75"

shop = asset("RestaurantUpgradeConfig", "name", venue["upgrade_config"])
local = asset("StationUpgradesConfig", "file", shop["StationUpgrades"]["file"])
perks = []
for category, field in [("WorkerCountUpgrades", "Count"), ("CustomerCountUpgrades", "Count"),
                        ("WorkerSpeedUpgrades", "SpeedIncrease"), ("AllItemProfitUpgrades", "Multiplier")]:
    for row in shop[category]:
        perks.append(dict(kind=category, station=-1, price=str(row["Price"]), effect=row[field]))
for category, field in [("StationProfitUpgrades", "Multiplier"), ("StationCookSpeedUpgrades", "IncreaseFactor")]:
    for station, upgrades in enumerate(local[category][:3]):
        for row in upgrades["Values"]:
            perks.append(dict(kind=category, station=station, price=str(row["Price"]), effect=row[field]))

layout = asset("RestaurantLayoutConfig", "name", venue["layout"])
customer_area, kitchen = layout["AreaData"]
# A worker stands on the kitchen side of each counter slot.
counters = [dict(x=c["Position"]["x"] + c["AttendDirection"]["x"], y=c["Position"]["y"] + c["AttendDirection"]["y"]) for c in customer_area["Slots"]]
slots = [s["StationSlots"] for s in kitchen["Stations"]]
tiers = json.loads(verified("formulas/tier-tables.json").read_bytes())["Balancing"]
gift = asset("ScriptableRewardedGiftConfig", "name", "RewardedGiftConfig")
idle = asset("ScriptableIdleConfig", "name", "IdleConfig")
boost = asset("ScriptableAdBoostConfig", "name", "AdBoostConfig")
def saved(text):
    digits, exponent = format(Decimal(text).normalize(), "e").split("e")
    return digits + "e" + str(int(exponent))
for row in ranks:
    for field in ("base_open_price", "base_upgrade_price", "base_item_value"):
        row[field] = saved(row[field])
for perk in perks:
    perk["price"] = saved(Decimal(perk["price"]) * (Decimal("0.6") if easy else 1))
print(json.dumps(dict(ranks=ranks, perks=perks, renovation=saved(Decimal(venue["base_renovation_price"]) * (Decimal("0.6") if easy else 1)), slots=slots, counters=counters, floor=kitchen["WalkableTiles"],
                      entry=[dict(x=float(point["x"]), y=float(point["y"])) for point in layout["PedestrianPathData"]["EntryPath"]],
                      outdoorCounters=[dict(x=c["Position"]["x"] + c["CustomerDirection"]["x"],
                                            y=c["Position"]["y"] + c["CustomerDirection"]["y"]) for c in customer_area["Slots"]],
                      spawns=kitchen["WorkerData"][0]["SpawnPositions"], tiers=tiers,
                      giftInterval=gift["_investorIntervalSeconds"], giftLifetime=gift["_secondsToDeSpawn"],
                      giftSeconds=gift["_idleCashSeconds"], idleFactor=idle["_idleMultiplier"],
                      boostDuration=boost["_boostDuration"], boost=boost["_multiplier"])))
