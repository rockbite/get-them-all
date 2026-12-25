"""Resolve the world itinerary and each referenced restaurant, upgrade set, and layout from Eatventure 1.55.5."""
import csv
import hashlib
import json
import sys
from decimal import Decimal
from pathlib import Path

root = Path(sys.argv[1])
manifest = dict(line.rstrip().split("  ", 1)[::-1] for line in (root / "SHA256SUMS.txt").read_text().splitlines())

def verified(name):
    raw = (root / name).read_bytes()
    if hashlib.sha256(raw).hexdigest() != manifest[name]:
        raise ValueError("Recovery checksum mismatch for " + name)
    return raw

def assets(kind):
    return {r["file"]: r for r in json.loads(verified(f"assets/{kind}.json"), parse_float=Decimal)}

def price(raw):
    digits, exponent = format(Decimal(raw).normalize(), "e").split("e")
    return digits + "e" + str(int(exponent))

def ref(asset):
    return asset.get("LazyReference", asset)["file"]

restaurants = assets("RestaurantConfig")
layouts = assets("RestaurantLayoutConfig")
shops = assets("RestaurantUpgradeConfig")
station_shops = assets("StationUpgradesConfig")
tiers = json.loads(verified("formulas/tier-tables.json"))["Balancing"]
world = list(csv.DictReader(verified("tables/world-progression.csv").decode().splitlines()))
restaurants_by_name = {r["name"]: r for r in restaurants.values()}
# Native 4521 creates categories in this order before applying the price sort.
columns = {
    "CarCountUpgrades": ("cars", "Count"),
    "TableCountUpgradeData": ("tableSeats", "CustomerCount"),
    "WorkerCountUpgrades": ("crew", "Count"),
    "WorkerSpeedUpgrades": ("walkSpeedIncrease", "SpeedIncrease"),
    "CustomerCountUpgrades": ("customers", "Count"),
    "AllItemProfitUpgrades": ("value", "Multiplier"),
}
itinerary = []
result = []
seen = set()
for r in world:
    city, venue = int(r["city_number"]), int(r["restaurant_number"])
    if city == len(itinerary) + 1:
        itinerary.append([])
    if city != len(itinerary) or venue != len(itinerary[-1]) + 1:
        raise ValueError("Unexpected city or venue sequence")
    asset = r["restaurant_asset"]
    itinerary[-1].append(asset)
    if asset in seen:
        continue
    seen.add(asset)
    restaurant = restaurants_by_name[r["restaurant_asset"]]["data"]
    layout = layouts[ref(restaurant["Layout"])]["data"]
    shop = shops[ref(restaurant["RestaurantUpgradeConfig"])]["data"]
    station_shop = station_shops[ref(shop["StationUpgrades"])]["data"]
    if shop["m_Name"] != r["upgrade_config"] or restaurant["MaxStationLevel"] != int(r["max_station_level"]):
        raise ValueError("Restaurant record and world itinerary disagree")
    unhandled = [k for k, v in shop.items() if isinstance(v, list) and v and k not in columns]
    if unhandled:
        raise ValueError(f"{r['restaurant_asset']} contains unhandled restaurant upgrades {unhandled}")
    areas = layout["AreaData"]
    # Station Idx is local to its area. Native station entities are created in area order.
    stations = [(a["Idx"], s) for a in areas for s in sorted(a["Stations"], key=lambda s: s["Idx"])]
    if len(stations) != len(restaurant["Items"]):
        raise ValueError(f"{r['restaurant_asset']} station layout does not match its dishes")
    capacity = max(len(s["StationSlots"]) for _, s in stations)
    thresholds = [max(1, tiers["tier_thresholds"][i]) for i in tiers["slot_unlock_tiers"][:capacity]]
    service = dict(restaurant=r["restaurant_asset"], workerAreas=[a["Idx"] for a in areas if a["WorkerData"]],
                   stationAreas=[i for i, _ in stations], stationSlots=[len(s["StationSlots"]) for _, s in stations],
                   slotUnlockRanks=thresholds, customerSlots=sum(len(a["Slots"]) for a in areas),
                   driveThru=any(a["CarPathData"]["CarPath"] for a in areas))
    records = []
    for category, (effect, field) in columns.items():
        for index, row in enumerate(shop[category]):
            record = dict(kind=effect, price=price(row["Price"]), effect=str(row[field]), index=index)
            if "AreaIdx" in row:
                record["workerArea"] = row["AreaIdx"]
            records.append(record)
    for category, effect, field in [
        ("StationProfitUpgrades", "value", "Multiplier"),
        ("StationCookSpeedUpgrades", "cookSpeedIncrease", "IncreaseFactor"),
    ]:
        for station, per_station in enumerate(station_shop[category][:len(stations)]):
            prices = [Decimal(entry["Price"]) for entry in per_station["Values"]]
            if prices != sorted(prices):
                raise ValueError(f"{asset} {category} station {station} has a nonascending list")
            for index, row in enumerate(per_station["Values"]):
                records.append(dict(kind=effect, price=price(row["Price"]), effect=str(row[field]),
                                    index=index, station=station))
    result.append(dict(restaurant=r["restaurant_asset"], upgradeConfig=shop["m_Name"],
                       stationConfig=station_shop["m_Name"], maxLevel=restaurant["MaxStationLevel"],
                       sourceLevelIndex=venue - 1, service=service, upgrades=records))
if len(itinerary) != 60 or len(world) != 416 or len(result) != 53:
    raise ValueError("Unexpected Eatventure 1.55.5 campaign dimensions")
print(json.dumps(dict(shops=result, itinerary=itinerary)))
