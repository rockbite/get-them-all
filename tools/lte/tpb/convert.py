"""Build versioned Get Them Out event economies from the archived TPB snapshots."""
import argparse
from datetime import date
from decimal import Decimal
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[3]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "docs/lte/tpb-balances"))
from read import CATALOG, materialize
import commerce
import quests
import stations


# The original four IDs predate the capture catalog. Published versions are immutable.
LEGACY = {"lotsofgens": "tpb-b1", "mini-seesaw": "tpb-b2", "daycare": "tpb-b3", "collectier": "tpb-b4"}


def variants():
    seen = set()
    versions = {"tpb-b3": 1, "tpb-b4": 1}  # Reimport their legacy v1 documents with the verified source fixes.
    for key, entry in sorted(CATALOG["captures"].items(), key=lambda pair: pair[1]["date"]):
        snapshot = entry["snapshots"]["eventbalance"]
        if snapshot in seen:
            continue
        seen.add(snapshot)
        family = entry["family"]
        balance_id = LEGACY.get(family, "tpb-" + family.replace(" ", "-"))
        version = versions.get(balance_id, 0) + 1
        versions[balance_id] = version
        yield key, entry, balance_id, version


def names(refs):
    return [Path(ref["_path"]).stem for ref in refs if ref["_path"]]


def ranked_rewards(capture, capture_date, balance):
    """Find the dated reward table linked by the captured schedule and balance asset."""
    common = capture["eventcommon"]["objects"]
    candidates = []
    for row in common.values():
        if row["type"] != "ScheduledEventData" or row["_balance"]["_path"].lower() not in balance["paths"]:
            continue
        dated = re.search(r"20\d\d-\d\d-\d\d", row["m_Name"])
        if dated and 0 <= (date.fromisoformat(capture_date) - date.fromisoformat(dated[0])).days <= 4:
            candidates.append(row)
    scheduled, = candidates
    settings = common[scheduled["_rewards"]["m_PathID"]]
    weekly = capture["dataweekly"]["objects"]
    tier_path = settings["_leaderboardRewards"]["_path"].lower()
    tiers, = (r for r in weekly.values() if r["type"] == "RewardsTiersData" and tier_path in r.get("paths", []))

    def rewards(tier):
        return [weekly[r["_rewardItem"]["m_PathID"]]["m_Name"] for r in tier["_rewards"] if r["_rewardItem"]["m_PathID"] != "0"]

    return {
        "id": settings["m_Name"],
        "rewards": None,  # The pinned campaign reward pack fulfils these milestones.
        "leaderboard": {
            "id": tiers["m_Name"],
            "sourceMilestoneListId": Path(settings["_milestones"]["_path"]).stem,
            "firstPlaceTierEnabled": bool(tiers["_useFirstPlaceTier"]),
            "firstPlace": {"rewardIds": rewards(tiers["_firstPlaceTierData"])},
            "rankTiers": [{"threshold": r["_threshold"], "rewardIds": rewards(r)} for r in tiers["_thresholdRewardData"]],
        },
    }


def duration(value):
    return value["_seconds"] + 60 * (value["_minutes"] + 60 * (value["_hours"] + 24 * value["_days"]))


def amount(value):
    return str(Decimal(str(value))).removesuffix(".0")


def convert(key, entry, balance_id):
    capture = {group: materialize(digest, {}) for group, digest in entry["snapshots"].items()}
    objects = capture["eventbalance"]["objects"]
    season, = (r for r in objects.values() if r["type"] == "SeasonData")
    event, = (r for r in objects.values() if r["type"] == "EventBalanceData")
    shop = commerce.convert(capture)
    settings = {
        "upsellDialogSeason": int(event["_upsellDialogSeasonActivate"]),
        "softCurrencyConversionRate": amount(event["_softCurrencyConversionRate"]),
        "softCurrencyConversionMax": amount(event["_softCurrencyConversionMax"]),
        "timerTrunkIntervalSeconds": int(event["_timerTrunkIntervalSeconds"]),
        "cardResetIntervalSeconds": int(event["_cardResetIntervalSeconds"]),
        "cardShop": commerce.card_shop(capture),
        "softCurrencyVideoAdReward": amount(event["_softCurrencyVideoAdReward"]),
        "milestoneThresholds": [amount(n) for n in event["_milestoneThresholds"]],
    }
    for key_prefix in ("softCurrencyVideoAd", "alternateSoftCurrencyVideoAd"):
        settings[key_prefix + "IntervalSeconds"] = {
            side.lower(): duration(event["_" + key_prefix + side + "Interval"]) for side in ("Min", "Max")
        }
    lanes = {lane: names(season["_" + lane + "GoalsAssetReference"]) for lane in ("easy", "medium", "hard")}
    balance = {
        "format": "rockbite.lte-balance", "schemaVersion": 4, "id": balance_id, "requiresCatalog": 7,
        "sourceCapture": key, "sourceSnapshots": entry["snapshots"],
        "expressionLanguage": "rawhide-v1",
        "evacuation": json.loads((ROOT / "src/game/data/event-evacuation.json").read_text()),
        "settings": settings,
        "season": {
            "id": season["m_Name"], "startingIdleCurrency": amount(season["_startingIdleCurrency"]),
            "activeBusinessIds": names(season["_activeBusinessesAssetReference"]),
            "tradePool": names(season["_availableTradeDataAssetReference"]),
            "dynamicTradePool": names(season["_availableDynamicTradeDataAssetReference"]),
            "staticTradePool": names(season["_availableStaticTradeDataAssetReference"]),
            "tradeSpawnIntervalMinSeconds": int(season["_tradeSpawnIntervalMin"]),
            "tradeSpawnIntervalMaxSeconds": int(season["_tradeSpawnIntervalMax"]),
            "storeCardIds": names(season["_storeAssetReferences"]),
            "storeTrunkCrateIds": names([r["_crateDataAssetReference"] for r in season["_storeTrunkCrates"]]),
            "seasonCrateIds": [r["id"] for r in shop["storeCrates"]],
            "timeSkipIds": [r["id"] for r in shop["timeSkips"]],
            "filterEpicCardsFromStore": bool(season["_shouldFilterEpicsOutFromStore"]),
            "maxSimultaneousGoals": season["_maxSimultaneousGoals"], "goalPools": lanes,
            "goalsUntilComplete": season["_goalsUntilComplete"],
        },
        **stations.convert(capture), **quests.convert(capture), **shop,
        "milestones": ranked_rewards(capture, entry["date"], event),
    }
    commerce.cap_manager_levels(balance)
    return balance


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Destination balance directory")
    parser.add_argument("--family", help="Only convert this balance ID")
    args = parser.parse_args()
    for key, entry, balance_id, version in variants():
        if balance_id in LEGACY.values() and version == 1:
            continue
        if args.family and balance_id != args.family:
            continue
        doc = convert(key, entry, balance_id)
        target = args.output / balance_id / str(version) / "balance.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        data = json.dumps(doc, indent=2, ensure_ascii=False, allow_nan=False) + "\n"
        if target.exists() and target.read_text() != data:
            raise ValueError(f"Refusing to overwrite a different balance at {target}")
        target.write_text(data)
        print(f"{balance_id}@{version}  {key}", flush=True)


if __name__ == "__main__":
    main()
