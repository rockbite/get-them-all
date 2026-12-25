import BigNumber from "./LteBigNumber";
import { combineCrateRewards } from "./CrateRewardCombiner";
import { generateSourceCrateRewards, validateSourceCrateBalance } from "./SourceCrateRewards";
import { LteBalanceExpressions } from "./balanceExpressions";
import { decimal, nonNegativeDecimal } from "./runtimeValues";
import type { LteBalance, LteCrate, LteCrateContent } from "./types";

export type CrateRandom = () => number;

export interface CrateRuntimeSnapshot {
  version: 1;
  pendingCrateIds: string[];
  timedCrateSecondsRemaining: number;
}

export interface CrateRuntimeSnapshotSource {
  snapshot(): CrateRuntimeSnapshot;
}

export type CrateCardKind =
  | "business"
  | "character"
  | "repeater"
  | "character-costume"
  | "repeater-costume";

export interface CrateBusinessState {
  id: string;
  level: number;
}

export interface CrateCharacterState {
  id: string;
  owned: boolean;
}

export interface CrateWorldState {
  cashPerSecond: BigNumber.Value;
  businesses: readonly CrateBusinessState[];
  characters: readonly CrateCharacterState[];
}

interface CrateRewardBase {
  quantity: BigNumber;
  sourceItemIds: readonly string[];
}

export type CrateReward =
  | (CrateRewardBase & { kind: "idle-currency" })
  | (CrateRewardBase & { kind: "soft-currency" })
  | (CrateRewardBase & { kind: "hard-currency" })
  | (CrateRewardBase & {
      kind: "card";
      assetId: string;
      cardKind: CrateCardKind;
      rarity: number;
    })
  | (CrateRewardBase & {
      kind: "character";
      characterId: string;
      rarity: number;
    });

export interface CrateOpenResult {
  crateId: string;
  crateType: number;
  displayType: string;
  rewards: readonly CrateReward[];
}

interface CardCandidate {
  assetId: string;
  kind: CrateCardKind;
  rarity: number;
}

interface PreparedContent {
  content: LteCrateContent;
  weight: BigNumber;
  rarity: number | null;
  randomCards: readonly CardCandidate[] | null;
}

interface OpenWorld {
  cashPerSecond: BigNumber;
  businessById: ReadonlyMap<string, CrateBusinessState>;
  characterById: ReadonlyMap<string, CrateCharacterState>;
}

const ZERO = new BigNumber(0);
const ONE = new BigNumber(1);
const SUPPORTED_CONTENT_KINDS = new Set([
  "CardCrateItemData",
  "CharacterCrateItemData",
  "HardCurrencyCrateItemData",
  "IdleCurrencyCrateItemData",
  "RandomCardCrateItemData",
  "SoftCurrencyCrateItemData",
  "SoftCurrencyTimedCrateItemData",
]);

/**
 * Game-independent crate roller. It owns the pending queue and balance-driven
 * timed crate source; the host applies rewards to its own progression state.
 */
export class CrateRuntime {
  private readonly crateById = new Map<string, LteCrate>();
  private readonly businessById = new Map<string, LteBalance["businesses"][number]>();
  private readonly characterById = new Map<string, LteBalance["characters"][number]>();
  private readonly costumeById = new Map<string, LteBalance["costumes"][number]>();
  private readonly costumeOwners = new Map<string, LteBalance["characters"][number][]>();
  private readonly expressions: LteBalanceExpressions;
  private readonly equationDefaults: Record<string, BigNumber> = {};
  private readonly pendingCrateIds: string[] = [];
  private readonly timedCrate: LteCrate | null;
  private readonly timedIntervalSeconds: number;
  private timedRemainingSeconds = 0;
  private pendingIndex = 0;

  constructor(
    private readonly balance: LteBalance,
    private readonly random: CrateRandom = Math.random,
    private readonly onChanged: () => void = () => {},
  ) {
    validateSourceCrateBalance(balance);
    this.expressions = new LteBalanceExpressions(balance);
    for (const variable of balance.economy.variables) {
      this.equationDefaults[variable.id] = decimal(
        variable.defaultValue,
        `economy variable '${variable.id}'`,
      );
    }
    for (const crate of balance.crates) {
      validateCrateShape(crate);
      this.crateById.set(crate.id, crate);
    }
    for (const business of balance.businesses) this.businessById.set(business.id, business);
    for (const character of balance.characters) {
      this.characterById.set(character.id, character);
      for (const costumeId of character.costumeIds) {
        const owners = this.costumeOwners.get(costumeId) ?? [];
        owners.push(character);
        this.costumeOwners.set(costumeId, owners);
      }
    }
    for (const costume of balance.costumes) this.costumeById.set(costume.id, costume);

    const activeStoreCrates = new Set(balance.season.seasonCrateIds);
    const timedProducts = balance.storeCrates.filter((product) => (
      activeStoreCrates.has(product.id) &&
      product.purchaseCurrencyType === -1 &&
      new BigNumber(product.purchasePrice).isZero() &&
      this.requiredCrate(product.crateId).displayType === "Timer"
    ));
    if (timedProducts.length > 1) {
      throw new Error("LTE balance has more than one active free timed crate.");
    }
    this.timedCrate = timedProducts[0]
      ? this.requiredCrate(timedProducts[0].crateId)
      : null;
    this.timedIntervalSeconds = balance.settings.timerTrunkIntervalSeconds;
  }

  get pendingCount(): number {
    return this.pendingCrateIds.length - this.pendingIndex;
  }

  get timedCrateDefinition(): LteCrate | null {
    return this.timedCrate;
  }

  get timedCrateIntervalSeconds(): number {
    return this.timedIntervalSeconds;
  }

  get timedCrateSecondsRemaining(): number {
    return this.timedRemainingSeconds;
  }

  get isTimedCrateReady(): boolean {
    return this.timedCrate !== null && this.timedRemainingSeconds === 0;
  }

  enqueue(crateId: string): void {
    this.requiredCrate(crateId);
    this.pendingCrateIds.push(crateId);
    this.onChanged();
  }

  peekPending(): LteCrate | null {
    const crateId = this.pendingCrateIds[this.pendingIndex];
    return crateId === undefined ? null : this.requiredCrate(crateId);
  }

  reset(): void {
    this.pendingCrateIds.length = 0;
    this.pendingIndex = 0;
    this.timedRemainingSeconds = 0;
  }

  snapshot(): CrateRuntimeSnapshot {
    return {
      version: 1,
      pendingCrateIds: this.pendingCrateIds.slice(this.pendingIndex),
      timedCrateSecondsRemaining: this.timedRemainingSeconds,
    };
  }

  restore(snapshot: unknown, elapsedEventSeconds = 0): void {
    if (typeof snapshot !== "object" || snapshot === null || Array.isArray(snapshot)) {
      throw new Error("LTE crate save must be an object.");
    }
    const saved = snapshot as Partial<CrateRuntimeSnapshot>;
    if (saved.version !== 1) throw new Error("LTE crate save has an unsupported version.");
    if (!Array.isArray(saved.pendingCrateIds)) throw new Error("LTE crate save queue must be an array.");
    if (!Number.isFinite(elapsedEventSeconds) || elapsedEventSeconds < 0) {
      throw new Error("LTE crate save elapsed time must be finite and non-negative.");
    }

    const pendingCrateIds: string[] = [];
    for (const crateId of saved.pendingCrateIds) {
      if (typeof crateId !== "string") throw new Error("LTE crate save queue contains an invalid id.");
      this.requiredCrate(crateId);
      pendingCrateIds.push(crateId);
    }
    const remaining = saved.timedCrateSecondsRemaining;
    if (!Number.isFinite(remaining) || (remaining as number) < 0) {
      throw new Error("LTE crate save has an invalid timed chest cooldown.");
    }
    if ((!this.timedCrate && remaining !== 0) || (remaining as number) > this.timedIntervalSeconds) {
      throw new Error("LTE crate save timed chest cooldown does not match the balance.");
    }

    this.pendingCrateIds.length = 0;
    this.pendingCrateIds.push(...pendingCrateIds);
    this.pendingIndex = 0;
    this.timedRemainingSeconds = Math.max(0, (remaining as number) - elapsedEventSeconds);
  }

  tick(deltaSeconds: number): void {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) {
      throw new Error("LTE crate tick delta must be a finite non-negative number.");
    }
    if (this.timedRemainingSeconds === 0 || deltaSeconds === 0) return;
    const wasRemaining = this.timedRemainingSeconds;
    this.timedRemainingSeconds = Math.max(0, wasRemaining - deltaSeconds);
    if (this.timedRemainingSeconds === 0) this.onChanged();
  }

  claimTimedCrate(): LteCrate | null {
    if (!this.isTimedCrateReady || !this.timedCrate) return null;
    this.timedRemainingSeconds = this.timedIntervalSeconds;
    this.enqueue(this.timedCrate.id);
    return this.timedCrate;
  }

  openNext(world: CrateWorldState): CrateOpenResult | null {
    const crate = this.peekPending();
    if (!crate) return null;
    const result = this.open(crate.id, world);
    this.pendingIndex += 1;
    this.compactPendingQueue();
    this.onChanged();
    return result;
  }

  open(crateId: string, world: CrateWorldState): CrateOpenResult {
    const crate = this.requiredCrate(crateId);
    const preparedWorld = this.prepareWorld(world);
    if (crate.sourcePayloads) {
      return {
        crateId: crate.id,
        crateType: crate.crateType,
        displayType: crate.displayType,
        rewards: combineCrateRewards(generateSourceCrateRewards(
          this.balance, crate, world, () => this.nextRandom(),
        )),
      };
    }
    const pool = this.prepareContents(crate, preparedWorld);
    if (pool.length < crate.numberOfRewards) {
      throw new Error(
        `LTE crate '${crate.id}' needs ${crate.numberOfRewards} valid contents, found ${pool.length}.`,
      );
    }

    const selected = this.selectContents(crate, pool);
    const rewards: CrateReward[] = [];
    const unlocked = new Set<string>();
    for (const entry of selected) {
      const reward = this.generateReward(entry, preparedWorld);
      if (reward.kind !== "character") {
        rewards.push(reward);
        continue;
      }
      // A character stack can contain several copies, or share its recipient with another draw.
      let copies = reward.quantity;
      if (!unlocked.has(reward.characterId)) {
        unlocked.add(reward.characterId);
        rewards.push({ ...reward, quantity: ONE });
        copies = copies.minus(1);
      }
      if (copies.gt(0)) rewards.push({
        kind: "card", assetId: reward.characterId, cardKind: this.characterById.get(reward.characterId)!.kind,
        rarity: reward.rarity, quantity: copies, sourceItemIds: reward.sourceItemIds,
      });
    }
    const idleReward = this.generateIdleCurrencyReward(crate, preparedWorld);
    if (idleReward) rewards.push(idleReward);
    return {
      crateId: crate.id,
      crateType: crate.crateType,
      displayType: crate.displayType,
      rewards: combineCrateRewards(rewards),
    };
  }

  private prepareWorld(world: CrateWorldState): OpenWorld {
    const cashPerSecond = nonNegativeDecimal(world.cashPerSecond, "crate world cash per second");
    const businessById = uniqueWorldRows(world.businesses, "businesses");
    const characterById = uniqueWorldRows(world.characters, "characters");
    for (const id of this.businessById.keys()) {
      const row = businessById.get(id);
      if (!row) throw new Error(`Crate world is missing business '${id}'.`);
      if (!Number.isSafeInteger(row.level) || row.level < 0) {
        throw new Error(`Crate world business '${id}' has invalid level '${row.level}'.`);
      }
    }
    for (const id of this.characterById.keys()) {
      const row = characterById.get(id);
      if (!row) throw new Error(`Crate world is missing character '${id}'.`);
      if (typeof row.owned !== "boolean") {
        throw new Error(`Crate world character '${id}' has invalid ownership state.`);
      }
    }
    return { cashPerSecond, businessById, characterById };
  }

  private prepareContents(crate: LteCrate, world: OpenWorld): PreparedContent[] {
    const out: PreparedContent[] = [];
    for (const content of crate.contents) {
      const prepared = this.prepareContent(crate, content, world);
      if (prepared) out.push(prepared);
    }
    return out;
  }

  private prepareContent(
    crate: LteCrate,
    content: LteCrateContent,
    world: OpenWorld,
  ): PreparedContent | null {
    if (!SUPPORTED_CONTENT_KINDS.has(content.kind)) {
      throw invalidContent(crate, content, `uses unsupported kind '${content.kind}'`);
    }
    const weight = content.weight === null
      ? ONE
      : this.evaluatePositive(content.weight, world, `${content.id}.weight`);

    if (content.kind === "RandomCardCrateItemData") {
      const candidates = this.randomCardCandidates(crate, content, world);
      if (candidates.length === 0) return null;
      return {
        content,
        weight,
        rarity: requiredRarity(crate, content),
        randomCards: candidates,
      };
    }

    if (content.kind === "CharacterCrateItemData") {
      const characterId = requiredAssetId(crate, content);
      const character = this.characterById.get(characterId);
      if (!character) throw invalidContent(crate, content, `references unknown character '${characterId}'`);
      if (world.characterById.get(characterId)?.owned) return null;
      return { content, weight, rarity: character.rarity, randomCards: null };
    }

    if (content.kind === "CardCrateItemData") {
      const card = this.requiredCardCandidate(crate, content);
      return { content, weight, rarity: card.rarity, randomCards: null };
    }

    return { content, weight, rarity: null, randomCards: null };
  }

  private selectContents(
    crate: LteCrate,
    contents: readonly PreparedContent[],
  ): PreparedContent[] {
    const pool = [...contents];
    const selected: PreparedContent[] = [];
    const guaranteedCount = crate.numberOfGuaranteedRarityRewards;
    for (let index = 0; index < guaranteedCount; index += 1) {
      const eligible = pool.filter(
        (entry) => entry.rarity !== null && entry.rarity >= crate.guaranteedRarity,
      );
      if (eligible.length === 0) {
        throw new Error(
          `LTE crate '${crate.id}' has no remaining reward of guaranteed rarity ${crate.guaranteedRarity} or better.`,
        );
      }
      const entry = this.takeWeighted(eligible);
      selected.push(entry);
      pool.splice(pool.indexOf(entry), 1);
    }
    while (selected.length < crate.numberOfRewards) {
      const entry = this.takeWeighted(pool);
      selected.push(entry);
      pool.splice(pool.indexOf(entry), 1);
    }
    return selected;
  }

  private takeWeighted(contents: readonly PreparedContent[]): PreparedContent {
    let total = ZERO;
    for (const entry of contents) total = total.plus(entry.weight);
    if (!total.isGreaterThan(0)) throw new Error("LTE crate reward weights must total more than zero.");
    const threshold = total.multipliedBy(this.nextRandom());
    let cursor = ZERO;
    for (const entry of contents) {
      cursor = cursor.plus(entry.weight);
      if (threshold.isLessThan(cursor)) return entry;
    }
    throw new Error("LTE crate weighted selection exceeded its validated range.");
  }

  private generateReward(entry: PreparedContent, world: OpenWorld): CrateReward {
    const { content } = entry;
    const quantity = this.rollQuantity(content.quantityMin, content.quantityMax, world, content.id);
    const base = { quantity, sourceItemIds: [content.id] };
    switch (content.kind) {
      case "IdleCurrencyCrateItemData": return { ...base, kind: "idle-currency" };
      case "SoftCurrencyCrateItemData": return { ...base, kind: "soft-currency" };
      case "SoftCurrencyTimedCrateItemData": return { ...base, kind: "soft-currency" };
      case "HardCurrencyCrateItemData": return { ...base, kind: "hard-currency" };
      case "CharacterCrateItemData": {
        const characterId = requiredAssetIdForReward(content);
        const character = this.characterById.get(characterId);
        if (!character) {
          throw new Error(`LTE character reward '${content.id}' references unknown character '${characterId}'.`);
        }
        return {
          ...base,
          kind: "character",
          characterId,
          rarity: character.rarity,
        };
      }
      case "CardCrateItemData": {
        const card = this.requiredCardCandidateForReward(content);
        return { ...base, kind: "card", assetId: card.assetId, cardKind: card.kind, rarity: card.rarity };
      }
      case "RandomCardCrateItemData": {
        const cards = entry.randomCards;
        if (!cards?.length) throw new Error(`LTE random card reward '${content.id}' has no candidates.`);
        const card = cards[Math.floor(this.nextRandom() * cards.length)];
        if (!card) throw new Error(`LTE random card reward '${content.id}' selected outside its candidate pool.`);
        return { ...base, kind: "card", assetId: card.assetId, cardKind: card.kind, rarity: card.rarity };
      }
      default:
        throw new Error(`LTE crate content '${content.id}' uses unsupported kind '${content.kind}'.`);
    }
  }

  private generateIdleCurrencyReward(
    crate: LteCrate,
    world: OpenWorld,
  ): CrateReward | null {
    const minimum = crate.minimumIdleCurrencyReward;
    const maximum = crate.maximumIdleCurrencyReward;
    if (minimum === null && maximum === null) return null;
    if (minimum === null || maximum === null) {
      throw new Error(`LTE crate '${crate.id}' must define both idle-currency bounds.`);
    }
    return {
      kind: "idle-currency",
      quantity: this.rollQuantity(minimum, maximum, world, `${crate.id}.idleCurrency`, false),
      sourceItemIds: [`${crate.id}:idle-currency`],
    };
  }

  private rollQuantity(
    minimumSource: string | null,
    maximumSource: string | null,
    world: OpenWorld,
    label: string,
    integerBounds = true,
  ): BigNumber {
    if (minimumSource === null || maximumSource === null) {
      throw new Error(`LTE crate reward '${label}' is missing quantity bounds.`);
    }
    const minimum = this.evaluatePositive(minimumSource, world, `${label}.quantityMin`);
    const maximum = this.evaluatePositive(maximumSource, world, `${label}.quantityMax`);
    if (integerBounds && (!minimum.isInteger() || !maximum.isInteger())) {
      throw new Error(`LTE crate reward '${label}' quantity bounds must evaluate to integers.`);
    }
    if (maximum.isLessThan(minimum)) {
      throw new Error(`LTE crate reward '${label}' maximum is below its minimum.`);
    }
    if (minimum.isEqualTo(maximum)) return minimum;
    if (!integerBounds) {
      return minimum.plus(maximum.minus(minimum).multipliedBy(this.nextRandom()));
    }
    const outcomeCount = maximum.minus(minimum).plus(1);
    return minimum.plus(outcomeCount.multipliedBy(this.nextRandom()).integerValue(BigNumber.ROUND_FLOOR));
  }

  private randomCardCandidates(
    crate: LteCrate,
    content: LteCrateContent,
    world: OpenWorld,
  ): CardCandidate[] {
    const rarity = requiredRarity(crate, content);
    const out = new Map<string, CardCandidate>();
    if (content.includeBusinessCards) {
      for (const business of this.balance.businesses) {
        if (business.rarity === rarity && (world.businessById.get(business.id)?.level ?? 0) > 0) {
          addCard(out, { assetId: business.id, kind: "business", rarity });
        }
      }
    }
    if (content.includeCharacterCards || content.includeRepeaterCards) {
      for (const character of this.balance.characters) {
        const included = character.kind === "character"
          ? content.includeCharacterCards
          : content.includeRepeaterCards;
        if (included && character.rarity === rarity && world.characterById.get(character.id)?.owned) {
          addCard(out, { assetId: character.id, kind: character.kind, rarity });
        }
      }
    }
    this.addCostumeCandidates(out, content, world, rarity);
    if (
      !content.includeBusinessCards &&
      !content.includeCharacterCards &&
      !content.includeCharacterCostumeCards &&
      !content.includeRepeaterCards &&
      !content.includeRepeaterCostumeCards
    ) {
      throw invalidContent(crate, content, "does not enable any random card type");
    }
    return [...out.values()];
  }

  private addCostumeCandidates(
    out: Map<string, CardCandidate>,
    content: LteCrateContent,
    world: OpenWorld,
    rarity: number,
  ): void {
    for (const costume of this.balance.costumes) {
      if (costume.rarity !== rarity) continue;
      for (const owner of this.costumeOwners.get(costume.id) ?? []) {
        if (!world.characterById.get(owner.id)?.owned) continue;
        const included = owner.kind === "character"
          ? content.includeCharacterCostumeCards
          : content.includeRepeaterCostumeCards;
        if (included) {
          addCard(out, {
            assetId: costume.id,
            kind: owner.kind === "character" ? "character-costume" : "repeater-costume",
            rarity,
          });
        }
      }
    }
  }

  private requiredCardCandidate(crate: LteCrate, content: LteCrateContent): CardCandidate {
    const assetId = requiredAssetId(crate, content);
    const card = this.cardCandidate(assetId);
    if (!card) throw invalidContent(crate, content, `references unknown card asset '${assetId}'`);
    return card;
  }

  private requiredCardCandidateForReward(content: LteCrateContent): CardCandidate {
    const assetId = requiredAssetIdForReward(content);
    const card = this.cardCandidate(assetId);
    if (!card) throw new Error(`LTE card reward '${content.id}' references unknown asset '${assetId}'.`);
    return card;
  }

  private cardCandidate(assetId: string): CardCandidate | null {
    const business = this.businessById.get(assetId);
    if (business) return { assetId, kind: "business", rarity: business.rarity };
    const character = this.characterById.get(assetId);
    if (character) return { assetId, kind: character.kind, rarity: character.rarity };
    const costume = this.costumeById.get(assetId);
    if (!costume) return null;
    const owner = this.costumeOwners.get(assetId)?.[0];
    if (!owner) return null;
    return {
      assetId,
      kind: owner.kind === "character" ? "character-costume" : "repeater-costume",
      rarity: costume.rarity,
    };
  }

  private evaluatePositive(source: string, world: OpenWorld, label: string): BigNumber {
    const value = this.expressions.evaluate(source, {
      ...this.equationDefaults,
      cashPerSecond: world.cashPerSecond,
    });
    if (!value.isFinite() || !value.isGreaterThan(0)) {
      throw new Error(`LTE crate '${label}' must evaluate to a positive finite value.`);
    }
    return value;
  }

  private nextRandom(): number {
    const value = this.random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) {
      throw new Error(`LTE crate random source must return a finite value in [0, 1), got '${value}'.`);
    }
    return value;
  }

  private compactPendingQueue(): void {
    if (this.pendingIndex < 32 || this.pendingIndex * 2 < this.pendingCrateIds.length) return;
    this.pendingCrateIds.splice(0, this.pendingIndex);
    this.pendingIndex = 0;
  }

  private requiredCrate(crateId: string): LteCrate {
    const crate = this.crateById.get(crateId);
    if (!crate) throw new Error(`Unknown LTE crate '${crateId}'.`);
    return crate;
  }
}

function validateCrateShape(crate: LteCrate): void {
  if (!Number.isSafeInteger(crate.numberOfRewards) || crate.numberOfRewards <= 0) {
    throw new Error(`Invalid LTE crate '${crate.id}': numberOfRewards must be a positive safe integer.`);
  }
  if (!Number.isSafeInteger(crate.guaranteedRarity) || crate.guaranteedRarity < -1) {
    throw new Error(`Invalid LTE crate '${crate.id}': guaranteedRarity must be an integer >= -1.`);
  }
  const guaranteed = crate.numberOfGuaranteedRarityRewards;
  if (!Number.isSafeInteger(guaranteed) || guaranteed < 0 || guaranteed > crate.numberOfRewards) {
    throw new Error(`Invalid LTE crate '${crate.id}': guaranteed reward count is out of range.`);
  }
  if (guaranteed > 0 && crate.guaranteedRarity < 0) {
    throw new Error(`Invalid LTE crate '${crate.id}': guaranteed rewards require a rarity.`);
  }
  if (!Array.isArray(crate.contents) || (!crate.sourcePayloads && crate.contents.length === 0)) {
    throw new Error(`Invalid LTE crate '${crate.id}': contents must not be empty.`);
  }
}

function requiredRarity(crate: LteCrate, content: LteCrateContent): number {
  if (!Number.isSafeInteger(content.rarity) || (content.rarity ?? -1) < 0) {
    throw invalidContent(crate, content, "requires a non-negative integer rarity");
  }
  return content.rarity as number;
}

function requiredAssetId(crate: LteCrate, content: LteCrateContent): string {
  if (!content.assetId) throw invalidContent(crate, content, "is missing assetId");
  return content.assetId;
}

function requiredAssetIdForReward(content: LteCrateContent): string {
  if (!content.assetId) throw new Error(`LTE crate reward '${content.id}' is missing assetId.`);
  return content.assetId;
}

function invalidContent(crate: LteCrate, content: LteCrateContent, message: string): Error {
  return new Error(`Invalid LTE crate '${crate.id}' content '${content.id}': ${message}.`);
}

function uniqueWorldRows<T extends { id: string }>(
  rows: readonly T[],
  label: string,
): Map<string, T> {
  if (!Array.isArray(rows)) throw new Error(`Crate world ${label} must be an array.`);
  const out = new Map<string, T>();
  for (const row of rows) {
    if (!row || typeof row.id !== "string" || !row.id) {
      throw new Error(`Crate world ${label} contains an invalid id.`);
    }
    if (out.has(row.id)) throw new Error(`Crate world ${label} contains duplicate id '${row.id}'.`);
    out.set(row.id, row);
  }
  return out;
}

function addCard(out: Map<string, CardCandidate>, card: CardCandidate): void {
  out.set(`${card.kind}:${card.assetId}`, card);
}
