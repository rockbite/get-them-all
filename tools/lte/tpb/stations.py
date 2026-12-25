"""Convert the ordered station, character, costume and economy lists in a TPB event."""


class EventAssets:
    def __init__(self, snapshot):
        self.objects = snapshot["objects"]
        self.paths = {
            path.casefold(): row
            for row in self.objects.values()
            for path in row.get("paths", [])
        }

    def reference(self, ref):
        if ref["m_FileID"] != 0:
            raise ValueError(f"Expected a local eventbalance reference, received {ref}")
        return self.objects[ref["m_PathID"]]

    def asset(self, ref):
        return self.paths[ref["_path"].casefold()]

    def optional_asset_id(self, ref):
        return self.asset(ref)["m_Name"] if ref["_path"] else None

    def equation(self, ref):
        equation = self.reference(ref)
        rawhide = self.reference(equation["_equation"])
        # The compiler can retain a previous version after a source edit.
        return rawhide["_compiledEquationSource"]

    def ordered_assets(self, ref):
        return [self.asset(item) for item in self.reference(ref)["_dataList"]]


def bonus_levels(source):
    keys = ("payoutMultiplier", "speedMultiplier", "discountMultiplier", "tapPowerMultiplier")
    return [
        {
            "level": level,
            **{key: str(row["_" + key]) if "_" + key in row else None for key in keys},
        }
        for level, row in enumerate(source["_upgradeBonuses"], 1)
    ]


def breakpoint(assets, source):
    modifiers = []
    for ref in source["_unlockActions"]:
        action = assets.reference(ref)
        modifier = assets.reference(action["_modifier"])
        modifiers.append({
            "target": assets.reference(modifier["_target"])["m_Name"],
            "expression": assets.equation(modifier["_transformationEquation"]),
            "displayType": modifier["_displayType"],
        })
    return {"id": source["_id"], "level": source["level"], "modifiers": modifiers}


def business(assets, row, active, slot):
    return {
        "id": row["m_Name"],
        "visualSlot": slot,
        "rarity": row["_businessRarity"],
        "topBusiness": bool(row["_isTopBusiness"]),
        "purchasedByDefault": bool(row["_isPurchasedByDefault"]),
        "buyingCost": str(row["_buyingCost"]),
        "baseUpgradeCost": str(row["_baseUpgradeCost"]),
        "rampingCoefficient": str(row["_rampingCoefficient"]),
        "basePayout": str(row["_basePayout"]),
        "baseTimerSeconds": row["_baseTimerDuration"],
        "economyVariables": {
            "payoutBonus": assets.reference(row["_basePayoutBonus"])["m_Name"],
            "timerReduction": assets.reference(row["_baseTimerReduction"])["m_Name"],
            "upgradeDiscount": assets.reference(row["_baseUpgradeDiscount"])["m_Name"],
        },
        "characterIds": [
            assets.asset(ref)["m_Name"]
            for ref in row["_associatedCharactersAssetReference"] if ref["_path"]
        ],
        "cardBonuses": bonus_levels(row),
        "collectionMode": row["collectionMode"],
        "active": {
            "id": active["m_Name"],
            "canAutoCollect": bool(active["_canAutoCollect"]),
            "autoCollectMinimumGoal": active["_autoCollectMinimumGoal"],
            "autoCollectCost": assets.equation(active["_autoCollectCost"]),
            "requiredBusinessLevel": active["_requiredBusinessLevel"],
            "requiredCharacterId": assets.optional_asset_id(active["_requiredCharacterAssetReference"]),
            "requiredCharacterLevel": active["_requiredCharacterLevel"],
            "breakpointCrateId": assets.optional_asset_id(active["_breakpointCrateDataAssetReference"]),
            "breakpoints": [breakpoint(assets, point) for point in active["_breakpoints"]],
        },
    }


def repeater(assets, row):
    timer = row["_baseCollectTime"]
    seconds = (
        timer["_days"] * 86400 + timer["_hours"] * 3600
        + timer["_minutes"] * 60 + timer["_seconds"]
    )
    rewards = []
    interval = seconds
    for level, bonus in enumerate(row["_upgradeBonuses"], 1):
        reward = assets.asset(bonus["_reward"])
        # Like other TPB card perks, speed multipliers compound through the owned level.
        interval /= bonus["_speedMultiplier"]
        rewards.append({
            "level": level,
            "intervalSeconds": interval,
            "itemId": reward["m_Name"],
            "itemType": reward["type"],
            "quantityMin": assets.equation(reward["_rewardQuantityMin"]),
            "quantityMax": assets.equation(reward["_rewardQuantityMax"]),
            "rarity": reward["_rarity"],
            **{key[1:]: bool(value) for key, value in reward.items() if key.startswith("_include")},
        })
    result = {"baseCollectSeconds": seconds, "repeaterRewards": rewards}
    if rewards and all(
        r["itemType"] == "SoftCurrencyCrateItemData" and r["quantityMin"] == r["quantityMax"]
        for r in rewards
    ):
        result["currencyCollector"] = {"levels": [
            {"level": r["level"], "amount": r["quantityMin"], "intervalSeconds": r["intervalSeconds"]}
            for r in rewards
        ]}
    return result


def character(assets, row, slot):
    is_repeater = row["type"] == "RepeaterData"
    return {
        "id": row["m_Name"],
        "visualSlot": slot,
        "kind": "repeater" if is_repeater else "character",
        "ownedByDefault": bool(row["_ownedByDefault"]),
        "rarity": row["_rarity"],
        "costumeIds": [assets.asset(ref)["m_Name"] for ref in row["_allCostumeData"]],
        "businessInfluence": 0 if is_repeater else row["_businessInfluence"],
        "upgradeBusinessId": (
            None if is_repeater else assets.optional_asset_id(row["_upgradeBusinessDataAssetReference"])
        ),
        "cardBonuses": bonus_levels(row),
        **(repeater(assets, row) if is_repeater else {}),
    }


def convert(capture):
    assets = EventAssets(capture["eventbalance"])
    event, = (row for row in assets.objects.values() if row["type"] == "EventBalanceData")
    season, = assets.ordered_assets(event["_seasons"])
    active_rows = [assets.asset(ref) for ref in season["_activeBusinessesAssetReference"]]
    active_by_business = {
        assets.asset(row["_businessDataAssetReference"])["m_Name"]: row for row in active_rows
    }
    economy = assets.reference(event["_economy"])
    variables = [
        assets.reference(ref) for ref in economy["_auxVariables"] + economy["_subscribedPropertyVariables"]
    ]
    return {
        "businesses": [
            business(assets, row, active_by_business[row["m_Name"]], slot)
            for slot, row in enumerate(assets.ordered_assets(event["_businesses"]))
        ],
        "characters": [
            character(assets, row, slot)
            for slot, row in enumerate(assets.ordered_assets(event["_characters"]))
        ],
        "costumes": [
            {
                "id": row["m_Name"],
                "visualSlot": slot,
                "rarity": row["_rarity"],
                "bonusIds": [assets.reference(ref)["m_Name"] for ref in row["_bonuses"]],
            }
            for slot, row in enumerate(assets.ordered_assets(event["_costumes"]))
        ],
        "economy": {
            "id": economy["m_Name"],
            "variables": [
                {"id": var["m_Name"], "defaultValue": str(var["_baseValue"]["_storedValue"])}
                for var in variables
            ],
        },
    }
