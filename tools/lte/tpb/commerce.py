"""Convert a dated TPB capture's shop, promos, ad bonus and upgrade prices."""
from decimal import Decimal
from pathlib import PurePosixPath
import re


RARITIES = ("common", "rare", "epic", "legendary")


def _amount(value):
    text = str(Decimal(str(value)))
    return text.removesuffix(".0")


def _one(snapshot, type_name):
    row, = (obj for obj in snapshot["objects"].values() if obj["type"] == type_name)
    return row


def _local(snapshot, ref):
    if ref["m_FileID"] != 0:
        raise ValueError(f"Expected a local object reference, got {ref}")
    return snapshot["objects"][ref["m_PathID"]]


def _resolve(capture, snapshot, ref):
    file_id = ref["m_FileID"]
    if file_id:
        filename = PurePosixPath(snapshot["externals"][file_id - 1]).name
        snapshot, = (doc for doc in capture.values() if doc["serializedFile"] == filename)
    return snapshot["objects"][ref["m_PathID"]]


def _assets(snapshot):
    return {path.casefold(): obj for obj in snapshot["objects"].values() for path in obj.get("paths", [])}


def _asset(assets, ref):
    return assets[ref["_path"].casefold()]


def _ref_name(snapshot, ref):
    return _local(snapshot, ref)["m_Name"] if ref["m_PathID"] != "0" else None


def _equation(snapshot, ref):
    equation = _local(snapshot, ref)
    return _local(snapshot, equation["_equation"])["_compiledEquationSource"]


def card_shop(capture):
    weekly = capture["dataweekly"]
    settings = _one(weekly, "StoreConfigurationData")
    # The runner presents three sale slots independently of the rarity price rules.
    return {
        "offerSlots": 3,
        "costs": [{
            "rarity": index,
            "currency": {1: "hard", 3: "soft"}[settings[f"_{rarity}CardCurrency"]],
            "expression": _equation(weekly, settings[f"_{rarity}CardCost"]),
        } for index, rarity in enumerate(RARITIES)],
    }


def _cost_tables(assets, roster, settings):
    max_levels = {}
    for ref in roster["_dataList"]:
        card = _asset(assets, ref)
        kind = card["type"].removesuffix("Data")
        rarity = card["_businessRarity"] if kind == "Business" else card["_rarity"]
        key = kind, rarity
        max_levels[key] = max(max_levels.get(key, 0), len(card["_upgradeBonuses"]))

    tables = []
    for (kind, rarity), max_level in sorted(max_levels.items()):
        rows = settings[f"_{RARITIES[rarity]}{kind}UpgradeCosts"]
        levels = []
        for level, price in enumerate(rows[:max(0, max_level - 1)], start=2):
            if price["_idleCurrency"]:
                raise ValueError(f"Unsupported idle-currency upgrade cost for {kind} level {level}")
            levels.append({
                "level": level,
                "cards": _amount(price["_cards"]),
                "softCurrency": _amount(price["_softCurrency"]),
            })
        table = {"rarity": rarity, "levels": levels}
        if kind != "Business":
            table["kind"] = kind.lower()
        tables.append(table)
    return {"costs": tables}


def cap_manager_levels(balance):
    """Keep playable levels within the prices supplied by this event's cost table."""
    costs = {(row["kind"], row["rarity"]): row["levels"] for row in balance["managerUpgrades"]["costs"]}
    for character in balance["characters"]:
        if "upgradeCosts" not in character:
            last_level = 1 + len(costs[(character["kind"], character["rarity"])])
            del character["cardBonuses"][last_level:]


def _seconds(duration):
    return duration["_seconds"] + 60 * duration["_minutes"] + 3600 * duration["_hours"] + 86400 * duration["_days"]


def _promo(event, assets, active_businesses, source):
    crate = source["_crateData"]
    business = _ref_name(event, source["_businessBuildTrigger"])
    promo = {
        "id": source["m_Name"],
        "referenceName": source["_promoReferenceName"],
        "crateId": _asset(assets, crate)["m_Name"] if crate["_path"] else None,
        "purchaseCurrencyType": source["_purchaseCurrencyType"],
        "purchaseReferenceName": source["_purchaseReferenceName"],
        "purchaseValueMultiplier": _amount(source["_purchaseValueMultiplier"]),
        "currencyCost": _amount(source["_currencyCost"]),
        "usdValue": _amount(source["_usdValueAmount"]),
        "durationSeconds": _seconds(source["_duration"]),
        "reminderAfterSeconds": _seconds(source["_reminderNotificationTime"]),
        "availableSeason": source["_availableSeason"],
        "goalTriggerId": _ref_name(event, source["_goalActivationTrigger"]),
        "businessTriggerId": business,
        "milestoneTriggerIndex": source["_eventMilestoneIndexTrigger"],
    }
    if business is not None and business not in active_businesses:
        # Left Behind includes an offer for a station outside the playable roster.
        promo["sourceBusinessTriggerId"] = business
        promo["businessTriggerId"] = None
    if not promo["goalTriggerId"] and not promo["businessTriggerId"] and promo["milestoneTriggerIndex"] < 0:
        promo["externalActivation"] = True
    return promo


def _natural_name(obj):
    return [int(part) if part.isdigit() else part.casefold() for part in re.split(r"(\d+)", obj["m_Name"])]


def _monetization(event, assets, root, active_businesses):
    config = _local(event, root["_promoConfiguration"])
    pack = _asset(assets, config["_firstTimeBuyerPackData"])
    bonus = _local(event, root["_adBonusData"])
    modifier = _local(event, bonus["_adBonusModifier"])
    promos = sorted((row for row in event["objects"].values() if row["type"] == "SeasonalPromoData"), key=_natural_name)
    return {
        "promoConfiguration": {
            "id": config["m_Name"],
            "firstTimeBuyerSeason": config["_firstTimeBuyerPackSeason"],
            "firstTimeBuyerCompletedGoals": config["_firstTimeBuyerPackCompletedGoals"],
            "checkIntervalSeconds": _amount(config["_canShowPromoCheckIntervalSeconds"]),
            "firstTimeBuyerPack": {
                "id": pack["m_Name"],
                "referenceId": pack["_referenceId"]["_value"] or None,
                "storeProductName": pack["_storeProductName"] or None,
                "softCurrencyReward": _amount(pack["_liquorRewardQuantity"]),
            },
        },
        "adBonus": {
            "id": bonus["m_Name"],
            "variableId": _ref_name(event, bonus["_adBonus"]),
            "modifier": {
                "target": _ref_name(event, modifier["_target"]),
                "expression": _equation(event, modifier["_transformationEquation"]),
                "displayType": modifier["_displayType"],
            },
        },
        "promos": [_promo(event, assets, active_businesses, promo) for promo in promos],
    }


def _price(row):
    return {"id": row["m_Name"], "purchaseCurrencyType": row["_purchaseCurrency"], "purchasePrice": _amount(row["_purchasePrice"])}


def convert(capture):
    event = capture["eventbalance"]
    weekly = capture["dataweekly"]
    root = _one(event, "EventBalanceData")
    season = _one(event, "SeasonData")
    assets = _assets(event)
    business_list = _local(event, root["_businesses"])
    active_businesses = {_asset(assets, ref)["m_Name"] for ref in business_list["_dataList"]}
    costs_ref = root.get("_upgradeCostsConfigurationData")
    if costs_ref and costs_ref["m_PathID"] != "0":
        costs = _resolve(capture, event, costs_ref)
    else:
        costs = _one(weekly, "CoreConfigurationData")

    store_assets = _assets(capture["store"])
    packs = []
    for ref in _one(weekly, "StoreConfigurationData")["_softCurrencyCardList"]:
        row = _asset(store_assets, ref)
        size = row["m_Name"].removesuffix(" Liquor Card")
        packs.append({
            **_price(row), "displayName": f"{size} Training Points Pack",
            "rewardQuantity": _amount(row["_softCurrencyRewardQuantity"]),
        })
    crates = []
    for ref in season["_seasonCrates"]:
        row = _resolve(capture, event, ref)
        crates.append({**_price(row), "crateId": _asset(assets, row["_crateDataAssetReference"])["m_Name"]})
    skips = []
    for ref in season["_storeTimeSkips"]:
        if ref["m_PathID"] == "0":
            continue
        row = _resolve(capture, event, ref)
        skips.append({**_price(row), "skipSeconds": row["_timeSkipRewardLength"] * 3600})
    return {
        "managerUpgrades": _cost_tables(assets, _local(event, root["_characters"]), costs),
        "businessUpgrades": _cost_tables(assets, business_list, costs),
        "storeCrates": crates,
        "timeSkips": skips,
        "softCurrencyPacks": packs,
        "monetization": _monetization(event, assets, root, active_businesses),
    }
