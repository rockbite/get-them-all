"""Convert the captured season's goal lanes, weighted crates, and trades."""
from collections import Counter
from pathlib import PurePosixPath


AMOUNT_REQUIREMENTS = (
    "idleCurrencyRequired", "idleCurrencyCollectRequired", "softCurrencyCollectRequired",
    "prizeCurrencyCollectRequired", "spendSoftCurrencyRequired", "spendHardCurrencyRequired",
    "spendPrizeCurrencyRequired", "cardsCollectRequired",
)
COUNT_REQUIREMENTS = {
    "dynamicIdleCurrencyDurationFallback": "dynamicIdleCurrencyDurationFallback",
    "businessLevelToReach": "businessLevelToReach",
    "numberOfBusinessLevelToReach": "businessCountForLevelGoal",
    "characterCardLevelToReach": "characterCardLevelToReach",
    "numberOFCharactersToUpgrade": "charactersToUpgrade",
    "numberOfCharacterUpgradesRequired": "characterUpgradesRequired",
    "numberOfRepeaterCollects": "repeaterCollectsRequired",
    "businessCardLevelToReach": "businessCardLevelToReach",
    "numberOFBusinessesToUpgrade": "businessesToUpgrade",
    "numberOfBusinessUpgradesRequired": "businessUpgradesRequired",
    "numberOfCollect": "businessCollectsRequired",
    "totalCustomersRequired": "totalCustomersRequired",
    "customersToPurchase": "customersToPurchase",
    "crateTypeToOpen": "crateTypeToOpen",
    "numberOfCratesToOpen": "cratesToOpen",
    "numberOfTradesRequired": "tradesRequired",
}
ASSET_REQUIREMENTS = {
    "businessDataForLevelGoal": "businessForLevelGoalId",
    "characterToUpgrade": "characterToUpgradeId",
    "repeaterToCollectFrom": "repeaterToCollectId",
    "businessToUpgrade": "businessToUpgradeId",
    "businessToCollect": "businessToCollectId",
    "businessToOwn": "businessToOwnId",
    "businessToPurchaseAutoCollect": "businessToAutomateId",
}

# These source goals contain two populated conditions. The authored quest titles
# identify which one the runner should use. Keep both valid fields in the data.
NAMED_GOAL_CONDITIONS = {
    "Collectier - Open SVW": "own-business",
    "Triplets_goal_T2G43_collect_cards_105": "collect-cards",
    "Architect - T1G29 Dynamic Cash 8hrs": "collect-dynamic-idle-currency",
    "Architect - T3G16 Collect 1000 SoftCurr": "collect-soft-currency",
    "Architect - T3G12 Upgrade 3 Biz": "upgrade-businesses",
    "MINI-Wrestling - T2G35 - Collect Liquor": "collect-soft-currency",
    "MINI-Wrestling - T3G4 - Collect Liquor": "collect-soft-currency",
    "MINI-Wrestling - T3G11 - Collect Liquor": "collect-soft-currency",
}

# Unity display names vary by event. The client catalog has a single title
# and texture per box tier; the separate numeric crate type controls gameplay.
CRATE_DISPLAY_TYPES = {
    "EventTimer": "Timer",
    "EventLegendary": "StoreLegendary",
    "EventBronze": "GoalBronze",
    "EventSilver": "GoalSilver",
    "StoreBronze": "GoalBronze",
}


def asset_id(reference):
    path = reference["_path"]
    return PurePosixPath(path).stem if path else None


def display_type(row):
    value = row["_crateDisplayDataType"]["_crateDisplayType"]
    return CRATE_DISPLAY_TYPES.get(value, value)


class Records:
    def __init__(self, capture):
        self.files = {group["serializedFile"]: group for group in capture.values()}

    def resolve(self, source, reference):
        path_id = reference["m_PathID"]
        if path_id == "0":
            return source, None
        file_id = reference["m_FileID"]
        if file_id:
            filename = PurePosixPath(source["externals"][file_id - 1]).name
            source = self.files[filename]
        return source, source["objects"][path_id]

    def expression(self, source, reference):
        owner, equation = self.resolve(source, reference)
        if equation is None:
            return None
        _, rawhide = self.resolve(owner, equation["_equation"])
        return rawhide["_currentEquationSource"].strip()


def goal_record(source, records, row):
    requirements = {key: str(row["_" + key]) for key in AMOUNT_REQUIREMENTS if row["_" + key] > 0}
    for key, name in COUNT_REQUIREMENTS.items():
        if row["_" + key] > 0:
            requirements[name] = row["_" + key]
    for key, name in ASSET_REQUIREMENTS.items():
        target = asset_id(row["_" + key + "AssetReference"])
        if target is not None:
            requirements[name] = target
    if display_type(row):
        requirements["crateDisplayType"] = display_type(row)
    dynamic_target = records.expression(source, row["_dynamicIdleCurrencyCollectRequired"])
    if dynamic_target is not None:
        requirements["dynamicIdleCurrencyCollectRequired"] = dynamic_target

    # Wrestling's Dancer customer goals have a stale character level with
    # neither a character target nor a character count.
    if (row["m_Name"].startswith("MINI-Wrestling - ") and row["m_Name"].endswith("Get Dancer Customers")
            and "businessForLevelGoalId" in requirements and "characterToUpgradeId" not in requirements
            and "charactersToUpgrade" not in requirements):
        requirements.pop("characterCardLevelToReach", None)

    goal = {
        "id": row["m_Name"],
        "requirements": requirements,
        "reward": {
            "currencyType": row["_rewardCurrency"],
            "amount": records.expression(source, row["_rewardAmount"]),
            "assetId": asset_id(row["_rewardAssetReference"]),
            "crateId": asset_id(row["_rewardCrateAssetReference"]),
            "characterId": asset_id(row["_rewardCharacterAssetReference"]),
        },
    }
    if goal["id"] in NAMED_GOAL_CONDITIONS:
        goal["runtimeRequirementType"] = NAMED_GOAL_CONDITIONS[goal["id"]]
    return goal


def crate_contents(source, records, slots):
    contents = []
    for slot in slots:
        owner, item = records.resolve(source, slot["_item"])
        if item is None:
            # A deleted Unity reference has no reward to draw. Keep the source
            # count, so an incomplete offer cannot silently grant fewer items.
            continue
        content = {
            "id": item["m_Name"],
            "kind": item["type"],
            "quantityMin": records.expression(owner, item["_rewardQuantityMin"]),
            "quantityMax": records.expression(owner, item["_rewardQuantityMax"]),
            "weight": records.expression(source, slot["_weight"]),
        }
        for key in ("_dataAssetReference", "_characterAssetReference", "_repeaterAssetReference"):
            if key in item:
                content["assetId"] = asset_id(item[key])
        if "_rarity" in item:
            content["rarity"] = item["_rarity"]
        if "_displayedMax" in item:
            content["displayedMax"] = str(item["_displayedMax"])
        for flag in ("includeBusinessCards", "includeCharacterCards", "includeCharacterCostumeCards",
                     "includeRepeaterCards", "includeRepeaterCostumeCards"):
            if "_" + flag in item:
                content[flag] = bool(item["_" + flag])
        contents.append(content)
    return contents


def crate_record(source, records, row, duplicate):
    crate_id = row["m_Name"]
    # FireSale has unreferenced store-trunk copies alongside its live assets.
    # Preserve their identities without changing the ID of the referenced crate.
    if duplicate and "/store trunks/" in row["paths"][0]:
        crate_id = row["paths"][0]
    minimum_cash = records.expression(source, row["_minimumIdleCurrencyReward"])
    maximum_cash = records.expression(source, row["_maximumIdleCurrencyReward"])
    contents = crate_contents(source, records, row["_contents"])
    draws = row["_numberOfRewards"]
    # Two crates count their guaranteed cash payout in the reward total.
    # The runner grants it separately after drawing the weighted entries.
    if (minimum_cash is not None and maximum_cash is not None
            and len(contents) == len(row["_contents"]) and draws == len(contents) + 1):
        draws -= 1
    return {
        "id": crate_id,
        "crateType": row["_crateType"],
        "displayType": display_type(row),
        "numberOfRewards": draws,
        "guaranteedRarity": row["_guaranteedRarity"],
        "numberOfGuaranteedRarityRewards": row["_numberOfGuaranteedRarityRewards"],
        "minimumIdleCurrencyReward": minimum_cash,
        "maximumIdleCurrencyReward": maximum_cash,
        "contents": contents,
    }


def trade_record(row):
    trade = {
        "id": row["m_Name"],
        "tradeCharacterId": asset_id(row["_tradeCharacterAssetReference"]),
        "removeFromPoolWhenComplete": bool(row["_removeFromPoolWhenComplete"]),
    }
    for side in ("takes", "gives"):
        trade[side] = {
            "quantity": str(row["_" + side + "Quantity"]),
            "currencyType": row["_" + side + "Currency"],
            "assetId": asset_id(row["_" + side + "AssetReference"]),
        }
    return trade


def convert(capture):
    source = capture["eventbalance"]
    rows = source["objects"].values()
    records = Records(capture)
    season, = (row for row in rows if row["type"] == "SeasonData")
    goals = {row["m_Name"]: row for row in rows if row["type"] == "GoalTargetData"}
    # Only lane entries are playable. Unused assets include empty templates.
    goal_ids = dict.fromkeys(asset_id(ref) for lane in ("easy", "medium", "hard")
                             for ref in season["_" + lane + "GoalsAssetReference"])
    crates = sorted((r for r in rows if r["type"] == "CrateData"), key=lambda r: r["paths"][0])
    names = Counter(row["m_Name"] for row in crates)
    trades = {r["m_Name"]: r for r in rows if r["type"] == "TradeData"}
    # Editor leftovers can refer to removed stations. The three season pools
    # select playable trades; repetitions in those pools determine frequency.
    trade_ids = dict.fromkeys(asset_id(ref) for pool in ("", "Dynamic", "Static")
                              for ref in season["_available" + pool + "TradeDataAssetReference"])
    return {
        "goals": [goal_record(source, records, goals[name]) for name in goal_ids],
        "crates": [crate_record(source, records, row, names[row["m_Name"]] > 1) for row in crates],
        "trades": [trade_record(trades[name]) for name in trade_ids],
    }
