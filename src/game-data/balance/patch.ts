import { BigNumber } from '../BigNumber';
import { balanceAmount } from './amount';
import { canonical, sha256 } from './canonical';
import { bundledBalance, type BalanceData } from './source';
import { maxArtifactBytes, maxReplacements, mutationProtocol, type BalanceArtifact, type Replacement, type BalanceValue, type Scalar } from './contracts';
import { readCampaignMutationUpgrades } from './campaignUpgrades';
import { readCampaignLevelBalances } from './campaignLevels';

const unsafe = new Set(['__proto__', 'prototype', 'constructor']);
const identities = new Set(['id', 'key', 'name', 'title', 'description', 'kind', 'type', 'scope', 'rarity', 'ability',
  'restaurant', 'requires', 'station', 'assignment', 'event', 'icon', 'transports', 'maxLevel', 'cap', 'level',
  'stationSlots', 'tierLevels', 'cities', 'widthPurchases', 'tutorialBoxes', 'ladder', 'service', 'workerArea', 'draws']);
const progressionFields = new Set(['balloonGemReward', 'balloonSpawnSeconds', 'balloonVisitSeconds', 'balloonIdleIncomeSeconds',
  'balloonIdleIncomeFraction', 'incomeBoostSeconds', 'immediateUpgrade', 'miniOffers', 'ringShop', 'awayReportSeconds',
  'offlineMinimumSeconds', 'offlineCapSeconds', 'offlineProductionFraction', 'awayAdMultiplier']);
// These values describe existing entitlements, historical data or event authority; scalar shape alone cannot make them safe.
const protectedRoots: Record<string, readonly string[]> = {
  progression: ['consumables', 'prices', 'ticketFees', 'riderTipFees', 'fanFee', 'worldPopulation', 'routes', 'busLoad', 'venueWheelParts'],
  managers: ['roster', 'eventReward', 'eventProgression', 'eventChancePerLevel', 'venues', 'ladder', 'laterCardsPerLevel', 'abilitySteps'],
};
const decimal = /^(?:0|[1-9]\d*)(?:\.\d+)?(?:e-?\d{1,6})?$/;

function compatible(path: (string | number)[], before: BalanceValue, after: BalanceValue) {
  const address = path.join('.'), domain = String(path[0]);
  if (domain === 'campaignLevels') {
    if (path.length !== 1) throw Error('Campaign level balances must be replaced as one validated list.');
    readCampaignLevelBalances(before);
    readCampaignLevelBalances(after);
    return;
  }
  if (domain === 'campaignUpgrades') {
    if (path.length !== 1) throw Error('Campaign mutation upgrades must be replaced as one validated list.');
    readCampaignMutationUpgrades(before);
    readCampaignMutationUpgrades(after);
    return;
  }
  if (path.some(part => typeof part === 'string' && (unsafe.has(part) || identities.has(part) || /(?:asset|texture|productId|sku|url)/i.test(part))) ||
    protectedRoots[domain]?.includes(String(path[1])) || (domain === 'progression' && !progressionFields.has(String(path[1]))))
    throw Error(`${address} is a protected identity, structure or existing entitlement.`);
  if (typeof before !== typeof after || before === null || after === null) throw Error(`${address} must retain its scalar type.`);
  if (typeof after === 'string') {
    if (!decimal.test(String(before)) || !decimal.test(after)) throw Error(`${address} must be a decimal balance amount.`);
    const old = balanceAmount(String(before)), next = balanceAmount(after);
    if (next.compareTo(BigNumber.ZERO) < 0 || (old.compareTo(BigNumber.ZERO) > 0 && next.compareTo(BigNumber.ZERO) <= 0))
      throw Error(`${address} must remain positive.`);
  }
  if (typeof after === 'number') {
    if (!Number.isFinite(after) || after < 0 || after > 1e9 || (Number(before) > 0 && after === 0))
      throw Error(`${address} is outside its supported numeric range.`);
    if (/(?:Venue|Ranks|City|Level|Limit|Hour|cards|customers|crew|cars|tableSeats)$/.test(String(path.at(-1))) && !Number.isSafeInteger(after))
      throw Error(`${address} must be an integer.`);
  }
}

/** Scalar changes plus the explicitly validated campaign catalogs. */
export function diffBalance(base: BalanceData, next: unknown): Replacement[] {
  const changes: Replacement[] = [];
  function visit(a: unknown, b: unknown, path: (string | number)[]) {
    if (path.length > 24) throw Error('Balance path is too deep.');
    if (path.length === 1 && (path[0] === 'campaignUpgrades' || path[0] === 'campaignLevels')) {
      const before = a as BalanceValue, after = b as BalanceValue;
      compatible(path, before, after);
      if (canonical(before) !== canonical(after)) changes.push({ path, before, after });
      return;
    }
    if (a && typeof a === 'object') {
      if (!b || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) throw Error(`Structural change at ${path.join('.')}.`);
      const ak = Object.keys(a), bk = Object.keys(b);
      if (ak.length !== bk.length || ak.some(k => !Object.hasOwn(b, k))) throw Error(`Keys or array length changed at ${path.join('.')}.`);
      if (Array.isArray(a) && a.length !== (b as unknown[]).length) throw Error('Array length changed.');
      for (const k of ak) {
        if (unsafe.has(k)) throw Error('Unsafe balance key.');
        visit((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], [...path, Array.isArray(a) ? Number(k) : k]);
      }
    } else if (a !== b) {
      compatible(path, a as Scalar, b as Scalar);
      changes.push({ path, before: a as Scalar, after: b as Scalar });
      if (changes.length > maxReplacements) throw Error('Too many balance replacements.');
    }
  }
  visit(base, next, []);
  if (changes.length > maxReplacements) throw Error('Too many balance replacements.');
  const data = next as BalanceData;
  const productionIds = new Set(data.campaignLevels.flatMap(level => level.productionUpgrades.map(row => row.id)));
  if (data.campaignUpgrades.some(row => productionIds.has(row.id))) throw Error('Campaign mutation upgrade IDs must be unique.');
  if (data.ads.start.stationProgressPercent > 100 || data.ads.start.campaignVenue < 1 ||
    data.ads.cooldowns.afterPurchaseDays > 365 || data.ads.sessionGrace.activeSeconds > 86400)
    throw Error('Invalid interstitial policy.');
  const e = data.economy;
  if (e.latePriceOffset >= e.lastEarlyCity + 1 || e.standRankGrowth <= 1 || e.rankGrowth <= 1 ||
    e.dishGrowth < 1 || e.earlyDishGrowth < 1 || e.tierValueFactor < 1 || data.difficulty.priceMultiplier <= 0)
    throw Error('Economy growth and city prices must stay positive and increasing.');
  if (data.progression.awayAdMultiplier < 1 || data.progression.immediateUpgrade.rewardedPercent > 100 ||
    data.progression.immediateUpgrade.resetHour > 23 || data.progression.offlineCapSeconds > 365 * 86400)
    throw Error('Invalid reward or offline policy.');
  const mini = data.progression.miniOffers;
  for (const duration of [mini.doorSeconds, mini.incomeSeconds])
    if (!Number.isSafeInteger(duration) || duration < 1 || duration > 7200) throw Error('Mini-offer durations must be whole seconds from 1 to 7200.');
  const gems = balanceAmount(mini.gems);
  if (new BigNumber().set(gems).round().compareTo(gems) !== 0) throw Error('Mini-offer gems must be a whole amount.');
  if (Math.fround(e.rankGrowth) <= 1 || Math.fround(e.standRankGrowth) <= 1)
    throw Error('Rank growth must remain above one at runtime precision.');
  for (const box of Object.values(data.managers.boxes))
    if (Math.abs(Object.values(box.odds).reduce((sum, value) => sum + value, 0) - 100) > 1e-8)
      throw Error('Manager box odds must add up to 100.');
  for (const ability of ['doubleGroup', 'instantArrival', 'highValueChance'] as const)
    if (data.managers.abilities[ability].some(chance => chance > 1)) throw Error('Manager probabilities must be between zero and one.');
  for (const shop of data.shops) for (const upgrade of shop.upgrades)
    for (const field of ['customers', 'crew', 'cars', 'tableSeats'] as const)
      if (field in upgrade && Number(upgrade[field]) > 100) throw Error('Shop capacity increments cannot exceed 100.');
  return changes;
}

export function applyChanges(base: BalanceData, changes: Replacement[]): BalanceData {
  if (!Array.isArray(changes) || changes.length > maxReplacements) throw Error('Invalid balance replacement list.');
  const next = structuredClone(base);
  const seen = new Set<string>();
  for (const row of changes) {
    if (!row || !Array.isArray(row.path) || !row.path.length || row.path.length > 24) throw Error('Invalid balance path.');
    const key = canonical(row.path);
    if (seen.has(key)) throw Error('Duplicate balance path.');
    seen.add(key);
    let parent: unknown = next;
    for (const [index, part] of row.path.entries()) {
      if ((typeof part !== 'string' && typeof part !== 'number') || unsafe.has(String(part)) ||
        !parent || typeof parent !== 'object' || !Object.hasOwn(parent, part) ||
        (Array.isArray(parent) ? !Number.isSafeInteger(part) : typeof part !== 'string')) throw Error('Balance path does not exist.');
      const object = parent as Record<string | number, unknown>;
      if (index === row.path.length - 1) {
        if (canonical(object[part]) !== canonical(row.before) || canonical(row.before) === canonical(row.after))
          throw Error('Balance replacement does not match its exact base.');
        compatible(row.path, row.before, row.after);
        object[part] = structuredClone(row.after);
      } else parent = object[part];
    }
  }
  diffBalance(base, next);
  return next;
}
const baseIdentity = { protocol: mutationProtocol, consumer: 5, data: bundledBalance };
let hash: Promise<string> | undefined;
export const balanceBaseHash = () => hash ??= sha256(baseIdentity);
export async function makeArtifact(changes: Replacement[], versions: string[]): Promise<BalanceArtifact> {
  const payload = { protocol: mutationProtocol, baseHash: await balanceBaseHash(), versions, changes } as const;
  return { ...payload, hash: await sha256(payload) };
}
export async function materializeArtifact(value: unknown): Promise<{ artifact: BalanceArtifact; data: BalanceData }> {
  const a = value as BalanceArtifact;
  if (!a || a.protocol !== mutationProtocol || a.baseHash !== await balanceBaseHash() || !Array.isArray(a.versions) ||
    a.versions.length > 8 || a.versions.some(id => !/^[a-f0-9]{64}$/.test(id)) || new Set(a.versions).size !== a.versions.length ||
    new TextEncoder().encode(canonical(a)).length > maxArtifactBytes) throw Error('Incompatible balance artifact.');
  const { protocol, baseHash, versions, changes } = a;
  if (a.hash !== await sha256({ protocol, baseHash, versions, changes })) throw Error('Balance artifact hash mismatch.');
  return { artifact: a, data: applyChanges(bundledBalance, changes) };
}
