import { managerRarities, type ManagerRarity } from './ManagerRarity';
import { managers as config, bindBalance } from '../../game-data/balance/runtime';
import { balanceAmount } from '../../game-data/balance/amount';
import { upgradeCashQuote } from '../economy/upgradeCashQuote';
import { BigNumber } from '../../game-data/BigNumber';

export { cashPacks, cashPackIds, type CashPack } from '../economy/upgradeCashQuote';

export type { ManagerRarity } from './ManagerRarity';
type OrdinaryAbility = keyof typeof config.abilities | 'highestValueChance';
type ExclusiveAbility = 'highValueChance' | 'highValueBonus' | 'highestValueChance' | 'highestValueBonus'
  | 'outbreakBonus' | 'fourthTripFareBonus' | 'deepLevelDiscount' | 'postUpgradeFareBonus' | 'expressTripTimeReduction' | 'expressTripFareBonus';
export type ManagerAbility = OrdinaryAbility | ExclusiveAbility;
export interface ManagerDef {
  id: string;
  name: string;
  rarity: ManagerRarity;
  scope: 'station' | 'group' | 'global' | 'event';
  transports: readonly string[];
  assignment: string;
  ability: ManagerAbility;
  event?: string;
  eventExclusive?: boolean;
  premiumExclusive?: boolean;
  powers?: readonly { ability: ExclusiveAbility; unlock: number; perLevel: number }[];
}
export const tutorialBoxCards: readonly (readonly string[])[] = config.venues.tutorialBoxes;
export const firstManagerId = tutorialBoxCards[0][0];
const tutorialManagers = new Set(tutorialBoxCards.flat());
export const managerRoster: readonly ManagerDef[] = config.roster as ManagerDef[];
for (const manager of managerRoster) {
  if (!managerRarities.includes(manager.rarity)) throw new Error('Invalid rarity for manager ' + manager.id);
}
const byId = new Map(managerRoster.map(manager => [manager.id, manager]));
export function managerDef(id: string) {
  const manager = byId.get(id);
  if (!manager) throw new RangeError('Unknown manager ' + id);
  return manager;
}

export type ManagerProgress = Record<string, { level: number; cards: number }>;
export interface ManagerAccount { managers: ManagerProgress; cash: BigNumber; legacyManagerBalance?: boolean }
export type ManagerBox = keyof typeof config.boxes;
const money = (text: string) => balanceAmount(text);
export const managerBoxPrices = {
  small: money(config.boxes.small.gems), big: money(config.boxes.big.gems), event: money(config.boxes.event.gems),
};
export const ordinaryQuestCash = money(config.questCash);
export const managerEventReward = { cash: money(config.eventReward.cash), cards: config.eventReward.cards };
/** The shop's daily manager cash: one free claim, then one more for a rewarded ad. */
export const dailyCashRewards = { free: money(config.dailyCash.free), ad: money(config.dailyCash.ad) };
export let awayHoursCap = config.away.capHours;
export let secondsPerAwayCash = config.away.secondsPerCash;

export function cardsForLevel(level: number) {
  const { ladder, laterCardsPerLevel } = config;
  return ladder[level - 1] ?? ladder[ladder.length - 1] + (level - ladder.length) * laterCardsPerLevel;
}

/** Event rewards retain their own upgrade costs, level cap and payout curve across rarities. */
function managerProgression(manager: ManagerDef) {
  return manager.scope === 'event' ? config.eventProgression : config.rarities[manager.rarity];
}

function levelBonus(manager: ManagerDef, level: number, legacy: boolean) {
  if (!level || manager.eventExclusive) return 0;
  let spent = 0;
  for (let i = 1; i <= level; i++) spent += cardsForLevel(i);
  const perCard = managerProgression(manager).bonusPerCard;
  // These four recruits stack permanently. Together they match the first equipped head and body.
  if (!legacy && tutorialManagers.has(manager.id)) return config.venues.tutorialManagerStartingProfit + (spent - 1) * perCard;
  return spent * perCard + (manager.scope === 'event' ? 0 : config.unlockBonus);
}

/** A qualifying finish activates every listed power. Repeat finishes strengthen each one. */
export function exclusivePowerAt(id: string, level: number): Partial<Record<ExclusiveAbility, number>> {
  const manager = managerDef(id);
  const result: Partial<Record<ExclusiveAbility, number>> = {};
  if (!manager.powers || level < 1) return result;
  const upgrades = Math.min(level, managerProgression(manager).cap) - 1;
  for (const power of manager.powers) result[power.ability] = power.unlock + upgrades * power.perLevel;
  return result;
}

function abilityAt(manager: ManagerDef, level: number, legacy: boolean) {
  if (!level) return 0;
  if (manager.eventExclusive) return exclusivePowerAt(manager.id, level)[manager.ability as ExclusiveAbility]!;
  if (!legacy && level === 1 && manager.rarity === 'common' && tutorialManagers.has(manager.id)) return 0;
  if (manager.scope === 'event') {
    return level * config.eventChancePerLevel[manager.ability as keyof typeof config.eventChancePerLevel];
  }
  const step = config.abilitySteps.filter(min => min <= level).length - 1;
  return config.abilities[manager.ability as keyof typeof config.abilities][step];
}

export function nextGroupChance(level: number) {
  const step = config.abilitySteps.findIndex(min => min > Math.max(1, level));
  if (step >= 0) return { level: config.abilitySteps[step], chance: config.abilities.instantArrival[step] };
}

export function managerCard(account: ManagerAccount, id: string) {
  const manager = managerDef(id);
  const { level, cards } = account.managers[id] ?? { level: 0, cards: 0 };
  const rules = managerProgression(manager), maxLevel = rules.cap;
  const next = Math.min(maxLevel, level + 1), requiredCards = level < maxLevel ? cardsForLevel(next) : 0;
  const cashCost = level > 0 ? money(rules.cashPerCard).mul(requiredCards).round() : new BigNumber();
  const legacy = !!account.legacyManagerBalance;
  return { level, cards, maxLevel, requiredCards, cashCost,
    canUpgrade: !manager.eventExclusive && level > 0 && level < maxLevel && cards >= requiredCards && !account.cash.lessThen(cashCost),
    circleBonus: levelBonus(manager, level, legacy), nextCircleBonus: levelBonus(manager, next, legacy),
    abilityValue: abilityAt(manager, level, legacy), nextAbilityValue: abilityAt(manager, next, legacy) };
}

export function managerUpgradeOffer(account: ManagerAccount, id: string) {
  if (managerDef(id).eventExclusive) return;
  const card = managerCard(account, id);
  if (!card.level || card.level === card.maxLevel || card.canUpgrade) return;
  const missingCards = Math.max(0, card.requiredCards - card.cards);
  const missingCash = account.cash.lessThen(card.cashCost)
    ? new BigNumber().set(card.cashCost).sub(account.cash).round() : new BigNumber();
  const fill = upgradeCashQuote(missingCash);
  const surplusCash = new BigNumber().set(fill.cash).sub(missingCash).round();
  const cardFees = money(managerProgression(managerDef(id)).gemsPerMissingCard).mul(new BigNumber().set(missingCards));
  return { id, level: card.level, missingCards, missingCash, cashGranted: fill.cash, surplusCash,
    gems: fill.gems.add(cardFees).round() };
}

export type ManagerUpgradeOffer = NonNullable<ReturnType<typeof managerUpgradeOffer>>;

export function cappedCardCash(id: string, count: number) {
  return money(managerProgression(managerDef(id)).cashPerCard).mul(count).round();
}

/** Only verified premium fulfillment can recruit this manager. A restore preserves later upgrades. */
export function grantPremiumManager(account: ManagerAccount, id: string) {
  if (!managerDef(id).premiumExclusive) throw new RangeError('Not a premium manager: ' + id);
  account.managers[id] ??= { level: 1, cards: 0 };
}

/** Replace changed entries so transactions can roll back the previous roster by reference. */
export function grantCards(account: ManagerAccount, id: string, count: number) {
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('Invalid manager card grant');
  const manager = managerDef(id), rules = managerProgression(manager);
  if (manager.eventExclusive) throw new RangeError('This manager is awarded in full event levels');
  const current = account.managers[id];
  if (manager.premiumExclusive && !current) throw new RangeError('This manager requires the premium pack');
  if (current?.level === rules.cap) {
    const cash = cappedCardCash(id, count);
    account.cash.add(cash).round();
    return cash;
  }
  const cards = (current?.cards ?? -1) + count;
  if (!Number.isSafeInteger(cards)) throw new RangeError('Too many manager cards');
  account.managers[id] = { level: current?.level ?? 1, cards };
}

export function levelManager(account: ManagerAccount, id: string) {
  const card = managerCard(account, id);
  if (!card.canUpgrade) return false;
  const level = card.level + 1, cards = card.cards - card.requiredCards;
  account.cash.sub(card.cashCost).round();
  account.managers[id] = { level, cards: level === card.maxLevel ? 0 : cards };
  if (level === card.maxLevel && cards) grantCards(account, id, cards);
  return true;
}

export function readManagerProgress(raw: unknown, completedFirstCityVenues: number, legacy = false): ManagerProgress {
  const progress: ManagerProgress = {};
  if (raw === undefined) {
    for (let venue = 0; venue < completedFirstCityVenues; venue++) {
      const boxes = !legacy ? openingVenueBoxes[venue] : undefined;
      const cards = boxes?.flatMap(index => tutorialBoxCards[index]) ?? config.venues.firstCitySeeds[venue];
      for (const id of cards) {
        if (progress[id]) progress[id].cards++;
        else progress[id] = { level: 1, cards: 0 };
      }
    }
    return progress;
  }
  if (typeof raw !== 'object' || !raw || Array.isArray(raw)) throw new Error('Invalid saved manager roster');
  for (const [id, row] of Object.entries(raw)) {
    const cap = managerProgression(managerDef(id)).cap;
    if (!row || !Number.isSafeInteger(row.level) || row.level < 1 || row.level > cap ||
      !Number.isSafeInteger(row.cards) || row.cards < 0 || (row.level === cap && row.cards !== 0)) {
      throw new Error('Invalid saved manager progress for ' + id);
    }
    progress[id] = { level: row.level, cards: row.cards };
  }
  return progress;
}

export function managerBonuses(progress: ManagerProgress, legacy = false) {
  let circleBonus = 0, awayCapBonus = 0;
  const sources = [];
  for (const [id, row] of Object.entries(progress)) {
    const manager = managerDef(id);
    if (manager.eventExclusive) {
      sources.push(exclusivePowerAt(id, row.level));
      continue;
    }
    const amount = abilityAt(manager, row.level, legacy);
    circleBonus += levelBonus(manager, row.level, legacy);
    if (manager.ability === 'awayCapBonus') awayCapBonus += amount;
    else sources.push({ [manager.ability]: amount, transports: manager.transports });
  }
  return { circleBonus, awayCapBonus, sources };
}

const openingVenueBoxes: readonly (readonly number[])[] = [[], [0], [1, 2]];

export const firstManagerGiftVenue = openingVenueBoxes.findIndex(boxes => boxes.length > 0) + 1;
export const firstOrdinaryGiftVenue = openingVenueBoxes.length + 1;
export const firstLegacyGiftVenue = config.venues.boxes.findIndex(count => count > 0) + 1;
export const tutorialBoxVenue = tutorialBoxCards.map((_, id) => 1 + openingVenueBoxes.findIndex(boxes => boxes.includes(id)));

export function venueReward(city: number, index: number, legacy = false) {
  const tutorialBoxes = city === 1 && !legacy ? openingVenueBoxes[index] : undefined;
  return { boxes: tutorialBoxes?.length ?? config.venues.boxes[index], tutorialBoxes, cash: money(config.venues.cash[index]) };
}

function drawCard(box: ManagerBox, pool: readonly ManagerDef[], random: () => number) {
  let roll = random() * 100;
  for (const [poolKey, chance] of Object.entries(config.boxes[box].odds)) {
    roll -= chance;
    if (roll < 0) {
      // The featured manager has a separate draw. Never mix it into ordinary Epic draws.
      const options = pool.filter(manager => (manager.scope === 'event' ? 'event' : manager.rarity) === poolKey);
      if (!options.length) throw new Error('No eligible ' + poolKey + ' manager');
      return options[Math.floor(random() * options.length)].id;
    }
  }
  throw new Error('Invalid manager box roll');
}

/** In city one a common card cannot introduce its transport ahead of the scripted venue. */
export function boxCards(box: ManagerBox, count: number, city: number, clearedVenues: number,
  eventId?: string, seeds: readonly string[] = [], random: () => number = Math.random) {
  if (box === 'event' && (!eventId || managerDef(eventId).scope !== 'event' || managerDef(eventId).eventExclusive)) {
    throw new Error('Missing eligible event box manager');
  }
  if (seeds.some(id => managerDef(id).premiumExclusive)) throw new RangeError('Premium managers cannot be seeded in boxes');
  const pool = campaignCardPool(city, clearedVenues, eventId);
  const cards = [...seeds];
  while (cards.length < config.boxes[box].draws * count) cards.push(drawCard(box, pool, random));
  return cards;
}

/** Boxes and daily grants share the same first-city recruitment restrictions. */
export function campaignCardPool(city: number, clearedVenues: number, eventId?: string) {
  const introduced = config.venues.firstCitySeeds.slice(0, clearedVenues).flat();
  return managerRoster.filter(m => !m.premiumExclusive && !m.eventExclusive && (m.scope !== 'event' || m.id === eventId) &&
    (city > 1 || m.scope !== 'station' || introduced.includes(m.id)));
}

export function venueCards(city: number, index: number, random: () => number = Math.random, legacy = false) {
  const { tutorialBoxes } = venueReward(city, index, legacy);
  if (tutorialBoxes) return tutorialBoxes.flatMap(box => tutorialBoxCards[box]);
  return boxCards('small', config.venues.boxes[index], city, index + 1, undefined,
    city === 1 ? config.venues.firstCitySeeds[index] : [], random);
}

/** Scripted boxes keep their original save IDs. Ordinary boxes store the draws from the venue that awarded them. */
export type VenueBox = number | string[];

export function giftBoxType(box: VenueBox | undefined): 'big' | 'small' {
  return Array.isArray(box) && box.length === config.boxes.big.draws ? 'big' : 'small';
}

export function readVenueBoxes(raw: unknown): VenueBox[] {
  if (!Array.isArray(raw)) return [];
  const scripted = tutorialBoxCards.map((_, index) => index).filter(index => raw.includes(index));
  const ordinary = raw.filter((box): box is string[] => Array.isArray(box) &&
    (box.length === config.boxes.small.draws || box.length === config.boxes.big.draws) && box.every(id => byId.has(id) && !byId.get(id)!.premiumExclusive));
  return [...scripted, ...ordinary];
}

export function earnedVenueBoxes(city: number, index: number, legacy: boolean): readonly VenueBox[] {
  const reward = venueReward(city, index, legacy);
  if (reward.tutorialBoxes) return reward.tutorialBoxes;
  const cards = venueCards(city, index, Math.random, legacy);
  const draws = config.boxes.small.draws;
  return Array.from({ length: reward.boxes }, (_, i) => cards.slice(i * draws, (i + 1) * draws));
}

bindBalance(() => {
  managerBoxPrices.small.set(money(config.boxes.small.gems));
  managerBoxPrices.big.set(money(config.boxes.big.gems));
  managerBoxPrices.event.set(money(config.boxes.event.gems));
  ordinaryQuestCash.set(money(config.questCash));
  dailyCashRewards.free.set(money(config.dailyCash.free)); dailyCashRewards.ad.set(money(config.dailyCash.ad));
  awayHoursCap = config.away.capHours; secondsPerAwayCash = config.away.secondsPerCash;
});
