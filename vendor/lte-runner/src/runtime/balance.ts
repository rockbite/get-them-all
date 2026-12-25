import BigNumber from "./LteBigNumber";
import { validateBusinessUpgradeCosts } from "./businessUpgradeValidation";
import { validateBusinessUpgradeCostFormula, validateCharacterUpgradeCosts } from "./sourceCostValidation";
import { validateSourceCrateBalance } from "./SourceCrateRewards";
import type { LteBalance, LteBusiness, LteCharacter } from "./types";

type JsonObject = Record<string, unknown>;

export function loadLteBalance(input: unknown): LteBalance {
  const root = objectAt(input, "balance");
  equal(root.format, "rockbite.lte-balance", "balance.format");
  equal(root.expressionLanguage, "rawhide-v1", "balance.expressionLanguage");
  equal(root.schemaVersion, 4, "balance.schemaVersion");
  stringAt(root.id, "balance.id");
  if (root.provenance !== undefined) validateProvenance(root.provenance);

  const settings = objectAt(root.settings, "balance.settings");
  positiveNumberAt(settings.timerTrunkIntervalSeconds, "settings.timerTrunkIntervalSeconds");
  positiveNumberAt(settings.cardResetIntervalSeconds, "settings.cardResetIntervalSeconds");
  validateIntervalRange(
    settings.softCurrencyVideoAdIntervalSeconds,
    "settings.softCurrencyVideoAdIntervalSeconds",
    1,
  );
  validateIntervalRange(
    settings.alternateSoftCurrencyVideoAdIntervalSeconds,
    "settings.alternateSoftCurrencyVideoAdIntervalSeconds",
    0,
  );
  positiveIntegerAmountAt(
    settings.softCurrencyVideoAdReward,
    "settings.softCurrencyVideoAdReward",
  );
  const cardShop = objectAt(settings.cardShop, "settings.cardShop");
  integerAt(cardShop.offerSlots, "settings.cardShop.offerSlots", 1);
  if (cardShop.managerCards !== undefined) {
    const prices = objectAt(cardShop.managerCards, "settings.cardShop.managerCards");
    stringAt(prices.globalOrAutomation, "settings.cardShop.managerCards.globalOrAutomation");
    stringAt(prices.other, "settings.cardShop.managerCards.other");
  }
  if (cardShop.renovationCards !== undefined) {
    stringAt(cardShop.renovationCards, "settings.cardShop.renovationCards");
    if (cardShop.managerCards === undefined) fail("Renovation card shop requires manager card prices.");
  }
  const cardShopCosts = arrayAt(cardShop.costs, "settings.cardShop.costs");
  const cardShopRarities = new Set<number>();
  for (let index = 0; index < cardShopCosts.length; index += 1) {
    const label = `settings.cardShop.costs[${index}]`;
    const cost = objectAt(cardShopCosts[index], label);
    const rarity = integerAt(cost.rarity, `${label}.rarity`, 0);
    if (cardShopRarities.has(rarity)) fail(`Duplicate card shop rarity '${rarity}'.`);
    cardShopRarities.add(rarity);
    if (cost.currency !== "soft" && cost.currency !== "hard") {
      fail(`${label}.currency must be 'soft' or 'hard'.`);
    }
    stringAt(cost.expression, `${label}.expression`);
  }
  const milestoneThresholds = arrayAt(
    settings.milestoneThresholds,
    "settings.milestoneThresholds",
  );
  let previousMilestoneThreshold = new BigNumber(0);
  for (let index = 0; index < milestoneThresholds.length; index += 1) {
    const label = `settings.milestoneThresholds[${index}]`;
    const threshold = new BigNumber(positiveIntegerAmountAt(
      milestoneThresholds[index],
      label,
    ));
    if (threshold.isLessThanOrEqualTo(previousMilestoneThreshold)) {
      fail("settings.milestoneThresholds must be strictly ascending.");
    }
    previousMilestoneThreshold = threshold;
  }
  validateMilestones(root.milestones, milestoneThresholds.length);

  const economy = objectAt(root.economy, "balance.economy");
  const variables = arrayAt(economy.variables, "balance.economy.variables");
  const variableIds = uniqueIds(variables, "economy variables");
  for (let index = 0; index < variables.length; index += 1) {
    const variable = objectAt(variables[index], `economy.variables[${index}]`);
    amountAt(variable.defaultValue, `economy.variables[${index}].defaultValue`);
  }

  const businessesRaw = arrayAt(root.businesses, "balance.businesses");
  const charactersRaw = arrayAt(root.characters, "balance.characters");
  const costumesRaw = arrayAt(root.costumes, "balance.costumes");
  const goalsRaw = arrayAt(root.goals, "balance.goals");
  const cratesRaw = arrayAt(root.crates, "balance.crates");
  const storeCratesRaw = arrayAt(root.storeCrates, "balance.storeCrates");
  const timeSkipsRaw = arrayAt(root.timeSkips, "balance.timeSkips");
  const softCurrencyPacksRaw = arrayAt(
    root.softCurrencyPacks,
    "balance.softCurrencyPacks",
  );
  const tradesRaw = arrayAt(root.trades, "balance.trades");

  const businessIds = uniqueIds(businessesRaw, "businesses");
  if (settings.softCurrencyVideoAdProgression !== undefined) {
    const path = "settings.softCurrencyVideoAdProgression";
    const progression = objectAt(settings.softCurrencyVideoAdProgression, path);
    refAt(progression.requiredBusinessId, path + ".requiredBusinessId", businessIds);
    integerAt(progression.requiredBusinessLevel, path + ".requiredBusinessLevel", 1);
    integerAt(progression.claimsPerLevel, path + ".claimsPerLevel", 1);
    integerAt(progression.levelCooldownSeconds, path + ".levelCooldownSeconds", 1);
    const rewards = arrayAt(progression.subsequentRewards, path + ".subsequentRewards");
    if (!rewards.length) fail(path + ".subsequentRewards needs at least one reward.");
    rewards.forEach((amount, index) => positiveIntegerAmountAt(amount, path + ".subsequentRewards[" + index + "]"));
  }
  const characterIds = uniqueIds(charactersRaw, "characters");
  const costumeIds = uniqueIds(costumesRaw, "costumes");
  const goalIds = uniqueIds(goalsRaw, "goals");
  const crateIds = uniqueIds(cratesRaw, "crates");
  const storeCrateIds = uniqueIds(storeCratesRaw, "store crates");
  const timeSkipIds = uniqueIds(timeSkipsRaw, "time skips");
  uniqueIds(softCurrencyPacksRaw, "soft currency packs");
  uniqueIds(tradesRaw, "trades");
  const enabledTradeIds = new Set<string>();
  const activeBusinessIds = new Set<string>();

  for (let index = 0; index < storeCratesRaw.length; index += 1) {
    const label = `storeCrates[${index}]`;
    const storeCrate = objectAt(storeCratesRaw[index], label);
    if (storeCrate.displayName !== undefined) stringAt(storeCrate.displayName, `${label}.displayName`);
    refAt(storeCrate.crateId, `${label}.crateId`, crateIds);
    integerAt(storeCrate.purchaseCurrencyType, `${label}.purchaseCurrencyType`, -1);
    nonNegativeAmountAt(storeCrate.purchasePrice, `${label}.purchasePrice`);
  }

  for (let index = 0; index < timeSkipsRaw.length; index += 1) {
    const label = `timeSkips[${index}]`;
    const timeSkip = objectAt(timeSkipsRaw[index], label);
    equal(timeSkip.purchaseCurrencyType, 1, `${label}.purchaseCurrencyType`);
    positiveIntegerAmountAt(timeSkip.purchasePrice, `${label}.purchasePrice`);
    integerAt(timeSkip.skipSeconds, `${label}.skipSeconds`, 1);
  }

  for (let index = 0; index < softCurrencyPacksRaw.length; index += 1) {
    const label = `softCurrencyPacks[${index}]`;
    const pack = objectAt(softCurrencyPacksRaw[index], label);
    stringAt(pack.displayName, `${label}.displayName`);
    equal(pack.purchaseCurrencyType, 1, `${label}.purchaseCurrencyType`);
    positiveIntegerAmountAt(pack.purchasePrice, `${label}.purchasePrice`);
    positiveIntegerAmountAt(pack.rewardQuantity, `${label}.rewardQuantity`);
  }

  for (let index = 0; index < businessesRaw.length; index += 1) {
    validateBusiness(
      objectAt(businessesRaw[index], `businesses[${index}]`),
      index,
      businessIds,
      characterIds,
      crateIds,
      variableIds,
      activeBusinessIds,
    );
  }

  for (let index = 0; index < charactersRaw.length; index += 1) {
    validateCharacter(
      objectAt(charactersRaw[index], `characters[${index}]`),
      index,
      businessIds,
      costumeIds,
    );
  }
  const cardIds = union(businessIds, characterIds, costumeIds);
  for (let index = 0; index < tradesRaw.length; index += 1) {
    const trade = objectAt(tradesRaw[index], `trades[${index}]`);
    validateTrade(
      trade,
      index,
      characterIds,
      cardIds,
    );
    if (trade.enabled !== false) {
      enabledTradeIds.add(stringAt(trade.id, `trades[${index}].id`));
    }
  }
  validateManagerUpgradeCosts(root.managerUpgrades, charactersRaw);
  validateBusinessUpgradeCosts(root.businessUpgrades, businessesRaw);

  const season = objectAt(root.season, "balance.season");
  if (season.skipSatisfiedGoals !== undefined && typeof season.skipSatisfiedGoals !== "boolean") {
    fail("season.skipSatisfiedGoals must be a boolean.");
  }
  amountAt(season.startingIdleCurrency, "season.startingIdleCurrency");
  refsAt(season.activeBusinessIds, "season.activeBusinessIds", activeBusinessIds);
  refsAt(season.tradePool, "season.tradePool", enabledTradeIds);
  refsAt(season.dynamicTradePool, "season.dynamicTradePool", enabledTradeIds);
  refsAt(season.staticTradePool, "season.staticTradePool", enabledTradeIds);
  const tradeSpawnMinimum = positiveNumberAt(
    season.tradeSpawnIntervalMinSeconds,
    "season.tradeSpawnIntervalMinSeconds",
  );
  const tradeSpawnMaximum = positiveNumberAt(
    season.tradeSpawnIntervalMaxSeconds,
    "season.tradeSpawnIntervalMaxSeconds",
  );
  if (tradeSpawnMaximum < tradeSpawnMinimum) {
    fail("season trade spawn maximum must be greater than or equal to its minimum.");
  }
  refsAt(season.storeCardIds, "season.storeCardIds", cardIds);
  const storeCardIds = stringArrayAt(season.storeCardIds, "season.storeCardIds");
  if (cardShop.managerCards !== undefined) {
    const eligible = new Set(charactersRaw.map(row => objectAt(row, "character").id));
    if (cardShop.renovationCards !== undefined) {
      for (const row of businessesRaw) eligible.add(objectAt(row, "business").id);
    }
    if (storeCardIds.length !== eligible.size || storeCardIds.some(id => !eligible.has(id))) {
      fail("Manager card shop must list every eligible manager and renovation card exactly once, with no other cards.");
    }
    if (cardShopCosts.length > 0 || season.filterEpicCardsFromStore !== false) {
      fail("Manager card shop cannot use rarity prices or rarity exclusions.");
    }
  }
  const seenStoreCardIds = new Set<string>();
  for (const assetId of storeCardIds) {
    if (seenStoreCardIds.has(assetId)) fail(`Duplicate store card '${assetId}'.`);
    seenStoreCardIds.add(assetId);
    const source = businessesRaw.find((row) => objectAt(row, "business").id === assetId)
      ?? charactersRaw.find((row) => objectAt(row, "character").id === assetId)
      ?? costumesRaw.find((row) => objectAt(row, "costume").id === assetId);
    const rarity = integerAt(objectAt(source, `store card '${assetId}'`).rarity, `store card '${assetId}'.rarity`, 0);
    if (cardShop.managerCards === undefined && !cardShopRarities.has(rarity))
      fail(`Store card '${assetId}' is missing rarity ${rarity} shop cost.`);
  }
  refsAt(season.storeTrunkCrateIds, "season.storeTrunkCrateIds", crateIds);
  refsAt(season.seasonCrateIds, "season.seasonCrateIds", storeCrateIds);
  refsAt(season.timeSkipIds, "season.timeSkipIds", timeSkipIds);
  const pools = objectAt(season.goalPools, "season.goalPools");
  refsAt(pools.easy, "season.goalPools.easy", goalIds);
  refsAt(pools.medium, "season.goalPools.medium", goalIds);
  refsAt(pools.hard, "season.goalPools.hard", goalIds);

  const monetization = objectAt(root.monetization, "balance.monetization");
  if (monetization.bestDeal !== undefined) {
    const bestDeal = objectAt(monetization.bestDeal, "monetization.bestDeal");
    stringAt(bestDeal.storeProductName, "monetization.bestDeal.storeProductName");
    refAt(bestDeal.crateId, "monetization.bestDeal.crateId", crateIds);
    positiveNumberAt(bestDeal.priceUsd, "monetization.bestDeal.priceUsd");
  }
  const adBonus = objectAt(monetization.adBonus, "monetization.adBonus");
  refAt(adBonus.variableId, "monetization.adBonus.variableId", variableIds);
  const adModifier = objectAt(adBonus.modifier, "monetization.adBonus.modifier");
  refAt(adModifier.target, "monetization.adBonus.modifier.target", variableIds);
  stringAt(adModifier.expression, "monetization.adBonus.modifier.expression");
  validatePromos(
    monetization.promos,
    businessIds,
    goalIds,
    crateIds,
  );

  validateSourceCrateBalance(input as LteBalance);
  return input as LteBalance;
}

const MILESTONE_REWARD_CURRENCIES = new Set([
  "gems",
  "super_clickers",
  "ad_skippers",
  "tile_swaps",
  "restoration_strength",
]);

function validateProvenance(value: unknown): void {
  const provenance = objectAt(value, "balance.provenance");
  for (const field of [
    "captureId",
    "capturedAt",
    "gameVersion",
    "playerTitle",
    "scheduledContentId",
    "contentSkin",
    "balanceRoot",
    "economy",
    "sourceManifestSha256",
    "identityMappingSha256",
  ]) {
    stringAt(provenance[field], `balance.provenance.${field}`);
  }
  integerAt(provenance.gameVersionCode, "balance.provenance.gameVersionCode", 1);
  integerAt(provenance.story, "balance.provenance.story", 0);
}

function validateMilestones(value: unknown, thresholdCount: number): void {
  if (value === null) {
    if (thresholdCount > 0) {
      fail("milestones must exist when milestone thresholds are authored.");
    }
    return;
  }
  const milestones = objectAt(value, "milestones");
  stringAt(milestones.id, "milestones.id");
  objectAt(milestones.leaderboard, "milestones.leaderboard");
  if (milestones.rewards === null) return;
  const rewards = arrayAt(milestones.rewards, "milestones.rewards");
  if (rewards.length !== thresholdCount) {
    fail("milestones.rewards must match settings.milestoneThresholds length.");
  }
  for (let index = 0; index < rewards.length; index += 1) {
    const label = `milestones.rewards[${index}]`;
    const reward = objectAt(rewards[index], label);
    const currencyId = stringAt(reward.currencyId, `${label}.currencyId`);
    if (!MILESTONE_REWARD_CURRENCIES.has(currencyId)) {
      fail(`${label}.currencyId '${currencyId}' is not supported.`);
    }
    positiveIntegerAmountAt(reward.amount, `${label}.amount`);
  }
}

function validateTrade(
  trade: JsonObject,
  index: number,
  characterIds: ReadonlySet<string>,
  cardIds: ReadonlySet<string>,
): void {
  const label = `trades[${index}]`;
  optionalRefAt(trade.tradeCharacterId, `${label}.tradeCharacterId`, characterIds);
  if (typeof trade.removeFromPoolWhenComplete !== "boolean") {
    fail(`${label}.removeFromPoolWhenComplete must be boolean.`);
  }
  if (trade.enabled !== undefined && typeof trade.enabled !== "boolean") {
    fail(`${label}.enabled must be boolean when present.`);
  }
  if (trade.enabled === false) {
    validateDisabledTradeSide(trade.takes, `${label}.takes`);
    validateDisabledTradeSide(trade.gives, `${label}.gives`);
    return;
  }
  validateTradeSide(trade.takes, `${label}.takes`, cardIds, "takes");
  validateTradeSide(trade.gives, `${label}.gives`, cardIds, "gives");
}

function validateDisabledTradeSide(value: unknown, label: string): void {
  const side = objectAt(value, label);
  equal(side.currencyType, -1, `${label}.currencyType`);
  equal(side.assetId, null, `${label}.assetId`);
  const quantity = nonNegativeAmountAt(side.quantity, `${label}.quantity`);
  if (!new BigNumber(quantity).isZero()) {
    fail(`${label}.quantity must be zero for a disabled trade.`);
  }
}

function validateTradeSide(
  value: unknown,
  label: string,
  cardIds: ReadonlySet<string>,
  direction: "takes" | "gives",
): void {
  const side = objectAt(value, label);
  const currencyType = integerAt(side.currencyType, `${label}.currencyType`, -1);
  if (currencyType === -1) {
    refAt(side.assetId, `${label}.assetId`, cardIds);
  } else if (direction === "takes" && (currencyType === 1 || currencyType === 3)) {
    if (side.assetId !== null) {
      fail(`${label}.assetId must be null for a currency payment.`);
    }
  } else if (direction === "gives" && currencyType === 3) {
    if (side.assetId !== null) {
      fail(`${label}.assetId must be null for soft currency.`);
    }
  } else {
    fail(`${label}.currencyType '${currencyType}' is not supported.`);
  }
  positiveIntegerAmountAt(side.quantity, `${label}.quantity`);
}

function validatePromos(
  value: unknown,
  businessIds: ReadonlySet<string>,
  goalIds: ReadonlySet<string>,
  crateIds: ReadonlySet<string>,
): void {
  const promos = arrayAt(value, "monetization.promos");
  const promoIds = new Set<string>();
  const businessTriggers = new Set<string>();
  const trackPositions = new Set<string>();
  for (let index = 0; index < promos.length; index += 1) {
    const label = `monetization.promos[${index}]`;
    const promo = objectAt(promos[index], label);
    const id = stringAt(promo.id, `${label}.id`);
    if (promoIds.has(id)) fail(`Duplicate monetization promo id '${id}'.`);
    promoIds.add(id);
    stringAt(promo.referenceName, `${label}.referenceName`);
    optionalRefAt(promo.crateId, `${label}.crateId`, crateIds);
    integerAt(promo.purchaseCurrencyType, `${label}.purchaseCurrencyType`, -1);
    stringAt(promo.purchaseReferenceName, `${label}.purchaseReferenceName`);
    nonNegativeAmountAt(
      promo.purchaseValueMultiplier,
      `${label}.purchaseValueMultiplier`,
    );
    nonNegativeAmountAt(promo.currencyCost, `${label}.currencyCost`);
    nonNegativeAmountAt(promo.usdValue, `${label}.usdValue`);
    integerAt(promo.durationSeconds, `${label}.durationSeconds`, 1);
    integerAt(
      promo.reminderAfterSeconds,
      `${label}.reminderAfterSeconds`,
      0,
    );
    integerAt(promo.availableSeason, `${label}.availableSeason`, 0);
    optionalRefAt(promo.goalTriggerId, `${label}.goalTriggerId`, goalIds);
    optionalRefAt(
      promo.businessTriggerId,
      `${label}.businessTriggerId`,
      businessIds,
    );
    integerAt(
      promo.milestoneTriggerIndex,
      `${label}.milestoneTriggerIndex`,
      -1,
    );
    if (promo.trackIndex !== undefined || promo.trackOrder !== undefined) {
      integerAt(promo.trackIndex, `${label}.trackIndex`, 1);
      integerAt(promo.trackOrder, `${label}.trackOrder`, 1);
      const position = `${promo.trackIndex}:${promo.trackOrder}`;
      if (trackPositions.has(position)) fail(`Duplicate promo track position ${position}.`);
      trackPositions.add(position);
    }
    if (promo.businessTriggerLevel !== undefined) integerAt(promo.businessTriggerLevel, `${label}.businessTriggerLevel`, 0);
    if (promo.startImmediately !== undefined && typeof promo.startImmediately !== "boolean") fail(`${label}.startImmediately must be boolean.`);
    if (promo.endWindowSeconds !== undefined) integerAt(promo.endWindowSeconds, `${label}.endWindowSeconds`, 1);
    if (
      promo.externalActivation !== undefined &&
      typeof promo.externalActivation !== "boolean"
    ) {
      fail(`${label}.externalActivation must be boolean when present.`);
    }
    if (
      promo.goalTriggerId === null &&
      promo.businessTriggerId === null &&
      promo.milestoneTriggerIndex === -1 &&
      promo.externalActivation !== true && promo.trackIndex === undefined && promo.endWindowSeconds === undefined
    ) {
      fail(`${label} must define a local trigger or external activation.`);
    }
    if (typeof promo.businessTriggerId === "string") {
      if (businessTriggers.has(`${promo.businessTriggerId}:${promo.businessTriggerLevel ?? 0}`)) {
        fail(
          `Duplicate monetization promo business trigger '${promo.businessTriggerId}'.`,
        );
      }
      businessTriggers.add(`${promo.businessTriggerId}:${promo.businessTriggerLevel ?? 0}`);
    }
  }
}

function validateBusiness(
  business: JsonObject,
  index: number,
  businessIds: ReadonlySet<string>,
  characterIds: ReadonlySet<string>,
  crateIds: ReadonlySet<string>,
  variableIds: ReadonlySet<string>,
  activeBusinessIds: Set<string>,
): void {
  const label = `businesses[${index}]`;
  integerAt(business.visualSlot, `${label}.visualSlot`, 0);
  amountAt(business.buyingCost, `${label}.buyingCost`);
  amountAt(business.baseUpgradeCost, `${label}.baseUpgradeCost`);
  amountAt(business.rampingCoefficient, `${label}.rampingCoefficient`);
  validateBusinessUpgradeCostFormula(
    business.upgradeCostFormula, business.rampingCoefficient, `${label}.upgradeCostFormula`,
  );
  amountAt(business.basePayout, `${label}.basePayout`);
  positiveNumberAt(business.baseTimerSeconds, `${label}.baseTimerSeconds`);
  refsAt(business.characterIds, `${label}.characterIds`, characterIds);
  validateBonusLevels(business.cardBonuses, `${label}.cardBonuses`);

  const variables = objectAt(business.economyVariables, `${label}.economyVariables`);
  refAt(variables.payoutBonus, `${label}.economyVariables.payoutBonus`, variableIds);
  refAt(variables.timerReduction, `${label}.economyVariables.timerReduction`, variableIds);
  refAt(variables.upgradeDiscount, `${label}.economyVariables.upgradeDiscount`, variableIds);

  const active = objectAt(business.active, `${label}.active`);
  const activeId = stringAt(active.id, `${label}.active.id`);
  if (activeBusinessIds.has(activeId)) fail(`Duplicate active business id '${activeId}'.`);
  activeBusinessIds.add(activeId);
  optionalRefAt(active.requiredCharacterId, `${label}.active.requiredCharacterId`, characterIds);
  optionalRefAt(active.breakpointCrateId, `${label}.active.breakpointCrateId`, crateIds);
  stringAt(active.autoCollectCost, `${label}.active.autoCollectCost`);

  const breakpoints = arrayAt(active.breakpoints, `${label}.active.breakpoints`);
  let previousLevel = -1;
  for (let breakpointIndex = 0; breakpointIndex < breakpoints.length; breakpointIndex += 1) {
    const breakpoint = objectAt(
      breakpoints[breakpointIndex],
      `${label}.active.breakpoints[${breakpointIndex}]`,
    );
    const level = integerAt(breakpoint.level, `${label}.active.breakpoints[${breakpointIndex}].level`, 1);
    if (level < previousLevel) fail(`${label} breakpoint levels must be nondecreasing.`);
    previousLevel = level;
    const modifiers = arrayAt(breakpoint.modifiers, `${label}.active.breakpoints[${breakpointIndex}].modifiers`);
    for (let modifierIndex = 0; modifierIndex < modifiers.length; modifierIndex += 1) {
      const modifier = objectAt(modifiers[modifierIndex], `${label}.active.breakpoints[${breakpointIndex}].modifiers[${modifierIndex}]`);
      refAt(modifier.target, `${label} modifier target`, variableIds);
      stringAt(modifier.expression, `${label} modifier expression`);
    }
  }

  optionalRefAt(business.id, `${label}.id`, businessIds);
}

function validateCharacter(
  character: JsonObject,
  index: number,
  businessIds: ReadonlySet<string>,
  costumeIds: ReadonlySet<string>,
): void {
  const label = `characters[${index}]`;
  const kind = stringAt(character.kind, `${label}.kind`);
  if (kind !== "character" && kind !== "repeater") {
    fail(`${label}.kind must be 'character' or 'repeater'.`);
  }
  integerAt(character.rarity, `${label}.rarity`, 0);
  integerAt(character.visualSlot, `${label}.visualSlot`, 0);
  refsAt(character.costumeIds, `${label}.costumeIds`, costumeIds);
  optionalRefAt(character.upgradeBusinessId, `${label}.upgradeBusinessId`, businessIds);
  if (character.unlockOnFirstCard !== undefined && typeof character.unlockOnFirstCard !== "boolean") {
    fail(`${label}.unlockOnFirstCard must be a boolean.`);
  }
  validateBonusLevels(character.cardBonuses, `${label}.cardBonuses`);
}

function validateManagerUpgradeCosts(value: unknown, characters: readonly unknown[]): void {
  const managerUpgrades = objectAt(value, "balance.managerUpgrades");
  const tables = arrayAt(managerUpgrades.costs, "balance.managerUpgrades.costs");
  const levelsByTable = new Map<string, Set<number>>();

  for (let tableIndex = 0; tableIndex < tables.length; tableIndex += 1) {
    const label = `managerUpgrades.costs[${tableIndex}]`;
    const table = objectAt(tables[tableIndex], label);
    const kind = stringAt(table.kind, `${label}.kind`);
    if (kind !== "character" && kind !== "repeater") {
      fail(`${label}.kind must be 'character' or 'repeater'.`);
    }
    const rarity = integerAt(table.rarity, `${label}.rarity`, 0);
    const key = `${kind}:${rarity}`;
    if (levelsByTable.has(key)) fail(`Duplicate manager upgrade cost table '${key}'.`);

    const levels = arrayAt(table.levels, `${label}.levels`);
    const availableLevels = new Set<number>();
    let previousLevel = 1;
    for (let levelIndex = 0; levelIndex < levels.length; levelIndex += 1) {
      const rowLabel = `${label}.levels[${levelIndex}]`;
      const row = objectAt(levels[levelIndex], rowLabel);
      const level = integerAt(row.level, `${rowLabel}.level`, 2);
      if (level !== previousLevel + 1) {
        fail(`${label} levels must be consecutive from level 2.`);
      }
      previousLevel = level;
      availableLevels.add(level);
      positiveIntegerAmountAt(row.cards, `${rowLabel}.cards`);
      nonNegativeAmountAt(row.softCurrency, `${rowLabel}.softCurrency`);
    }
    levelsByTable.set(key, availableLevels);
  }

  for (let characterIndex = 0; characterIndex < characters.length; characterIndex += 1) {
    const label = `characters[${characterIndex}]`;
    const character = objectAt(characters[characterIndex], label);
    const id = stringAt(character.id, `${label}.id`);
    const kind = stringAt(character.kind, `${label}.kind`);
    const rarity = integerAt(character.rarity, `${label}.rarity`, 0);
    const bonusLevels = arrayAt(character.cardBonuses, `${label}.cardBonuses`);
    if (character.upgradeCosts !== undefined) {
      validateCharacterUpgradeCosts(character.upgradeCosts, bonusLevels.length, `${label}.upgradeCosts`);
      continue;
    }
    const availableLevels = levelsByTable.get(`${kind}:${rarity}`);
    for (let level = 2; level <= bonusLevels.length; level += 1) {
      if (!availableLevels?.has(level)) {
        fail(`Manager '${id}' is missing ${kind} rarity ${rarity} upgrade cost for level ${level}.`);
      }
    }
  }
}

function validateBonusLevels(value: unknown, label: string): void {
  const rows = arrayAt(value, label);
  for (let index = 0; index < rows.length; index += 1) {
    const row = objectAt(rows[index], `${label}[${index}]`);
    const level = integerAt(row.level, `${label}[${index}].level`, 1);
    if (level !== index + 1) fail(`${label} levels must be consecutive from level 1.`);
    optionalAmountAt(row.payoutMultiplier, `${label}[${index}].payoutMultiplier`);
    optionalAmountAt(row.speedMultiplier, `${label}[${index}].speedMultiplier`);
    optionalAmountAt(row.discountMultiplier, `${label}[${index}].discountMultiplier`);
  }
}

function uniqueIds(rows: readonly unknown[], label: string): Set<string> {
  const out = new Set<string>();
  for (let index = 0; index < rows.length; index += 1) {
    const id = stringAt(objectAt(rows[index], `${label}[${index}]`).id, `${label}[${index}].id`);
    if (out.has(id)) fail(`Duplicate ${label} id '${id}'.`);
    out.add(id);
  }
  return out;
}

function refsAt(value: unknown, label: string, allowed: ReadonlySet<string>): void {
  const values = arrayAt(value, label);
  for (let index = 0; index < values.length; index += 1) {
    refAt(values[index], `${label}[${index}]`, allowed);
  }
}

function optionalRefAt(value: unknown, label: string, allowed: ReadonlySet<string>): void {
  if (value === null || value === undefined) return;
  refAt(value, label, allowed);
}

function refAt(value: unknown, label: string, allowed: ReadonlySet<string>): void {
  const id = stringAt(value, label);
  if (!allowed.has(id)) fail(`${label} references missing id '${id}'.`);
}

function objectAt(value: unknown, label: string): JsonObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${label} must be an object.`);
  return value as JsonObject;
}

function arrayAt(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) fail(`${label} must be an array.`);
  return value;
}

function stringArrayAt(value: unknown, label: string): string[] {
  return arrayAt(value, label).map((entry, index) => stringAt(entry, `${label}[${index}]`));
}

function stringAt(value: unknown, label: string): string {
  if (typeof value !== "string" || !value) fail(`${label} must be a non-empty string.`);
  return value;
}

function validateIntervalRange(
  value: unknown,
  label: string,
  minimumAllowed: number,
): void {
  const range = objectAt(value, label);
  const minimum = integerAt(range.min, `${label}.min`, minimumAllowed);
  const maximum = integerAt(range.max, `${label}.max`, minimumAllowed);
  if (maximum < minimum) fail(`${label}.max must be greater than or equal to min.`);
}

function integerAt(value: unknown, label: string, minimum: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum) fail(`${label} must be an integer >= ${minimum}.`);
  return value as number;
}

function positiveNumberAt(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) fail(`${label} must be positive.`);
  return value;
}

function optionalAmountAt(value: unknown, label: string): void {
  if (value === null || value === undefined) return;
  amountAt(value, label);
}

function amountAt(value: unknown, label: string): string {
  const raw = stringAt(value, label);
  const parsed = new BigNumber(raw);
  if (!parsed.isFinite() || parsed.isNaN()) fail(`${label} must be a finite decimal string.`);
  return raw;
}

function positiveIntegerAmountAt(value: unknown, label: string): string {
  const raw = amountAt(value, label);
  const parsed = new BigNumber(raw);
  if (!parsed.isInteger() || !parsed.isGreaterThan(0)) {
    fail(`${label} must be a positive integer decimal string.`);
  }
  return raw;
}

function nonNegativeAmountAt(value: unknown, label: string): string {
  const raw = amountAt(value, label);
  if (new BigNumber(raw).isNegative()) fail(`${label} cannot be negative.`);
  return raw;
}

function equal(actual: unknown, expected: unknown, label: string): void {
  if (actual !== expected) fail(`${label} must equal '${String(expected)}'.`);
}

function union(...sets: ReadonlySet<string>[]): Set<string> {
  const out = new Set<string>();
  for (const set of sets) for (const value of set) out.add(value);
  return out;
}

function fail(message: string): never {
  throw new Error(`Invalid LTE balance: ${message}`);
}

export type { LteBalance, LteBusiness, LteCharacter };
