import BigNumber from "./LteBigNumber";
import type { CrateRandom, CrateReward, CrateWorldState } from "./CrateRuntime";
import type { LteBalance, LteCrate, LteSourceCratePayload } from "./types";

type CardPayload = Exclude<LteSourceCratePayload, { type: "uc" | "item" }>;
type CardWorldState = Pick<CrateWorldState, "businesses" | "characters">;
interface Recipient {
  id: string;
  kind: "business" | "character" | "repeater";
  rarity: number;
  weight: number;
}
const RARITIES = ["common", "rare", "epic", "legendary"] as const;

/** Validates the optional source mode without changing recovered TPB crates. */
export function validateSourceCrateBalance(balance: LteBalance): void {
  const crateIds = new Set(balance.crates.map((crate) => crate.id));
  for (const business of balance.businesses) {
    const sequence = business.active.breakpointRewardCrateIds;
    if (sequence === undefined) continue;
    if (!Array.isArray(sequence) || sequence.length === 0 ||
        sequence.some((id) => !crateIds.has(id))) {
      throw new Error(`LTE business '${business.id}' has an invalid breakpoint reward sequence.`);
    }
  }
  const sourceCrates = balance.crates.filter((crate) =>
    crate.sourcePayloads !== undefined || crate.sourceCardDraws !== undefined);
  if (sourceCrates.length === 0) return;
  requireCount(balance.settings.sourceManagerCardDropOffset, "sourceManagerCardDropOffset");
  requireCount(balance.settings.sourceBusinessCardDropOffset, "sourceBusinessCardDropOffset");
  for (const character of balance.characters) {
    if (typeof character.sourceCardWeight !== "number" ||
        !Number.isFinite(character.sourceCardWeight) || character.sourceCardWeight < 0) {
      throw new Error(`LTE source manager '${character.id}' needs a non-negative card weight.`);
    }
  }
  for (const crate of sourceCrates) {
    if (!Array.isArray(crate.sourcePayloads) || crate.sourcePayloads.length === 0) {
      throw new Error(`LTE source crate '${crate.id}' must define payloads.`);
    }
    if (!Array.isArray(crate.contents) || crate.contents.length !== 0 ||
        crate.minimumIdleCurrencyReward !== null || crate.maximumIdleCurrencyReward !== null ||
        crate.numberOfGuaranteedRarityRewards !== 0) {
      throw new Error(`LTE source crate '${crate.id}' cannot also define TPB reward rules.`);
    }
    for (const [index, payload] of crate.sourcePayloads.entries()) {
      validatePayload(balance, payload, `${crate.id}.sourcePayloads[${index}]`);
    }
    if (crate.sourceCardDraws !== undefined) validateCardDraws(balance, crate);
  }
}

function validateCardDraws(balance: LteBalance, crate: LteCrate): void {
  const draws = crate.sourceCardDraws!;
  if (!draws || typeof draws !== "object") throw new Error(`LTE source crate '${crate.id}' has invalid card draws.`);
  requireCount(draws.count, `${crate.id}.sourceCardDraws.count`);
  if (draws.count === 0) throw new Error(`LTE source crate '${crate.id}' needs a positive card draw count.`);
  if (crate.sourcePayloads!.some(isCardPayload)) {
    throw new Error(`LTE source crate '${crate.id}' cannot mix fixed card draws with ordinary card payloads.`);
  }
  const source = balance.crates.find((candidate) => candidate.id === draws.weightSourceCrateId);
  if (!source?.sourcePayloads) {
    throw new Error(`LTE source crate '${crate.id}' references an unknown card weight source.`);
  }
  let totalWeight = 0;
  for (const payload of source.sourcePayloads) {
    if (isCardPayload(payload)) totalWeight += payload.probabilityPercent ?? 100;
  }
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    throw new Error(`LTE source crate '${crate.id}' needs positive card category weights.`);
  }
}

function validatePayload(balance: LteBalance, payload: LteSourceCratePayload, label: string): void {
  if (!payload || typeof payload !== "object") throw new Error(`Invalid LTE source payload '${label}'.`);
  if (payload.type === "uc") {
    const quantity = new BigNumber(payload.amount);
    if (typeof payload.amount !== "string" || !quantity.isFinite() || quantity.isNegative()) {
      throw new Error(`LTE source payload '${label}' has an invalid currency amount.`);
    }
    return;
  }
  if (!["mcard", "card", "rcard", "item"].includes(payload.type)) {
    throw new Error(`LTE source payload '${label}' has an unsupported type.`);
  }
  requireCount(payload.count?.min, `${label}.count.min`);
  requireCount(payload.count?.max, `${label}.count.max`);
  if (payload.count.max < payload.count.min) throw new Error(`LTE source payload '${label}' has reversed bounds.`);
  const probability = payload.probabilityPercent ?? 100;
  if (typeof probability !== "number" || !Number.isFinite(probability) || probability < 0 || probability > 100) {
    throw new Error(`LTE source payload '${label}' has invalid probability.`);
  }
  if (payload.type === "item") {
    if (payload.item !== "sp") throw new Error(`LTE source payload '${label}' has an unsupported item.`);
    return;
  }
  if (payload.rarity !== undefined && !RARITIES.includes(payload.rarity)) {
    throw new Error(`LTE source payload '${label}' has invalid rarity.`);
  }
  if (payload.rarityUpTo !== undefined && typeof payload.rarityUpTo !== "boolean") {
    throw new Error(`LTE source payload '${label}' has invalid rarityUpTo.`);
  }
  if (payload.target !== undefined) {
    if (typeof payload.target !== "string" || !payload.target ||
        (payload.type === "rcard"
          ? !balance.businesses.some((business) => String(business.visualSlot + 1) === payload.target)
          : !balance.characters.some((character) => character.id === payload.target))) {
      throw new Error(`LTE source payload '${label}' references an unknown card target.`);
    }
  }
}

/** All payloads roll; probability applies to each extra fragment above the minimum. */
export function generateSourceCrateRewards(
  balance: LteBalance,
  crate: LteCrate,
  world: CrateWorldState,
  random: CrateRandom,
): CrateReward[] {
  const rewards: CrateReward[] = [];
  const lockedIds = new Set<string>();
  for (const character of world.characters) {
    if (!character.owned) lockedIds.add(character.id);
  }
  for (const [index, payload] of (crate.sourcePayloads ?? []).entries()) {
    const sourceItemId = `${crate.id}:source:${index}`;
    if (payload.type === "uc") {
      const quantity = new BigNumber(payload.amount);
      if (quantity.isGreaterThan(0)) rewards.push({ kind: "soft-currency", quantity, sourceItemIds: [sourceItemId] });
      continue;
    }
    let count = payload.count.min;
    const probability = (payload.probabilityPercent ?? 100) / 100;
    for (let extra = payload.count.min; extra < payload.count.max; extra += 1) {
      if (random() < probability) count += 1;
    }
    if (count === 0) continue;
    if (payload.type === "item") {
      rewards.push({ kind: "soft-currency", quantity: new BigNumber(count), sourceItemIds: [sourceItemId] });
      continue;
    }
    appendCardRewards(balance, payload, count, world, random, sourceItemId, lockedIds, rewards);
  }
  if (crate.sourceCardDraws) appendFixedCardDraws(balance, crate, world, random, lockedIds, rewards);
  return rewards;
}

/** The unrestricted chest card pool, without renovation or currency payloads. */
export function generateSourceManagerCardRewards(
  balance: LteBalance, count: number, world: CardWorldState, random: CrateRandom, sourceItemId: string,
): CrateReward[] {
  requireCount(count, "manager card count");
  requireCount(balance.settings.sourceManagerCardDropOffset, "sourceManagerCardDropOffset");
  if (count === 0) return [];
  const rewards: CrateReward[] = [];
  const lockedIds = new Set(world.characters.filter(character => !character.owned).map(character => character.id));
  appendCardRewards(balance, { type: "card", count: { min: count, max: count } },
    count, world, random, sourceItemId, lockedIds, rewards);
  return rewards;
}

function appendFixedCardDraws(
  balance: LteBalance, crate: LteCrate, world: CrateWorldState, random: CrateRandom,
  lockedIds: Set<string>, rewards: CrateReward[],
): void {
  const draws = crate.sourceCardDraws!;
  const source = balance.crates.find((candidate) => candidate.id === draws.weightSourceCrateId)!;
  const categories = source.sourcePayloads!.filter(isCardPayload);
  let totalWeight = 0;
  for (const payload of categories) totalWeight += payload.probabilityPercent ?? 100;
  for (let draw = 0; draw < draws.count; draw += 1) {
    const threshold = random() * totalWeight;
    let cursor = 0;
    let selected: CardPayload | undefined;
    for (const payload of categories) {
      cursor += payload.probabilityPercent ?? 100;
      if (threshold < cursor) { selected = payload; break; }
    }
    if (!selected) throw new Error("LTE source card category selection exceeded its weights.");
    appendCardRewards(balance, selected, 1, world, random, `${crate.id}:draw:${draw}`, lockedIds, rewards);
  }
}

function appendCardRewards(
  balance: LteBalance, payload: CardPayload, count: number, world: CardWorldState,
  random: CrateRandom, sourceItemId: string, lockedIds: Set<string>, rewards: CrateReward[],
): void {
  const pool = recipients(balance, payload, world);
  if (pool.length === 0) throw new Error(`LTE source payload '${sourceItemId}' has no eligible recipients.`);
  let totalWeight = 0;
  for (const candidate of pool) totalWeight += candidate.weight;
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    throw new Error(`LTE source payload '${sourceItemId}' has no positive recipient weights.`);
  }
  const byRecipient = new Map<string, CrateReward>();
  for (let card = 0; card < count; card += 1) {
    const recipient = payload.target ? pool[0]! : pickRecipient(pool, totalWeight, random());
    const previous = byRecipient.get(recipient.id);
    if (previous) previous.quantity = previous.quantity.plus(1);
    else {
      if (lockedIds.delete(recipient.id) && unlocksOnFirstCard(balance, recipient.id)) {
        rewards.push({
          kind: "character", characterId: recipient.id, rarity: recipient.rarity,
          quantity: new BigNumber(1), sourceItemIds: [sourceItemId],
        });
      }
      byRecipient.set(recipient.id, {
        kind: "card", assetId: recipient.id, cardKind: recipient.kind, rarity: recipient.rarity,
        quantity: new BigNumber(1), sourceItemIds: [sourceItemId],
      });
    }
  }
  rewards.push(...byRecipient.values());
}

function isCardPayload(payload: LteSourceCratePayload): payload is CardPayload {
  return payload.type === "card" || payload.type === "mcard" || payload.type === "rcard";
}

function recipients(balance: LteBalance, payload: CardPayload, world: CardWorldState): Recipient[] {
  if (payload.type === "rcard") {
    const maxSlot = maximumDropSlot(balance, world, balance.settings.sourceBusinessCardDropOffset!);
    return balance.businesses.filter((business) => payload.target
      ? String(business.visualSlot + 1) === payload.target
      : business.visualSlot <= maxSlot).map((business) => ({
      id: business.id, kind: "business", rarity: business.rarity, weight: 1,
    }));
  }
  const maxSlot = maximumDropSlot(balance, world, balance.settings.sourceManagerCardDropOffset!);
  const rarity = payload.rarity === undefined ? null : RARITIES.indexOf(payload.rarity);
  const candidates: Recipient[] = [];
  for (const character of balance.characters) {
    if (payload.target) {
      if (character.id !== payload.target) continue;
    } else {
      if (rarity !== null && (payload.rarityUpTo ? character.rarity > rarity : character.rarity !== rarity)) continue;
      const station = balance.businesses.find((business) => business.id === character.upgradeBusinessId);
      if (station && station.visualSlot > maxSlot) continue;
      if (character.sourceCardWeight === 0) continue;
    }
    candidates.push({ id: character.id, kind: character.kind, rarity: character.rarity,
      weight: payload.target ? 1 : character.sourceCardWeight! });
  }
  return candidates;
}

function unlocksOnFirstCard(balance: LteBalance, id: string): boolean {
  return balance.characters.some((character) => character.id === id && character.unlockOnFirstCard === true);
}

function maximumDropSlot(balance: LteBalance, world: CardWorldState, offset: number): number {
  let unlockedCount = 0;
  for (const business of world.businesses) if (business.level > 0) unlockedCount += 1;
  return Math.min(Math.max(0, unlockedCount - 1) + offset, balance.businesses.length - 1);
}

function pickRecipient(pool: readonly Recipient[], total: number, roll: number): Recipient {
  if (!Number.isFinite(roll) || roll < 0 || roll >= 1) throw new Error("Invalid source card reward roll.");
  const threshold = roll * total;
  let cursor = 0;
  for (const recipient of pool) {
    cursor += recipient.weight;
    if (threshold < cursor) return recipient;
  }
  throw new Error("LTE source crate selection exceeded recipient weights.");
}

function requireCount(value: unknown, label: string): void {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new Error(`LTE source '${label}' must be a non-negative safe integer.`);
  }
}
