import { validateLegacyOutbreak } from './legacyOutbreak';
import { rewardPackIssues } from './rewards';
import { evacuationTuning } from './evacuationTuning';
import type { LteBalance } from '../../../vendor/lte-runner/src/runtime/types';
import { goalRequirementType } from '../../../vendor/lte-runner/src/runtime/GoalRuntime';
import { stationRoles } from './bindRoles';
import { canonicalThreshold, compareCanonical } from './canonicalThreshold';
import type {
  SkinDoc,
  RewardPackDoc,
  CatalogLookup,
  ContentIssue,
  ContentKind,
  ClientCatalog,
} from './types';
export type { ContentIssue, CatalogLookup } from './types';

export function validateSkin(skin: SkinDoc, catalog?: ClientCatalog) {
  const issues: ContentIssue[] = [];
  const issue = (rule: string, path: string, message: string) =>
    issues.push({ rule, part: 'skin', path, message });
  if (!catalog) {
    issue('S1', 'requiresCatalog', 'Unknown catalog');
    return issues;
  }
  if (skin.scene.sleepingHumanColor && skin.requiresCatalog < 9)
    issue('S10', 'requiresCatalog', 'Sleeping walker colors require catalog 9');
  if (skin.scene.restingSpacing !== undefined && skin.requiresCatalog < 18)
    issue('S10', 'scene.restingSpacing', 'Authored resting spacing requires catalog 18');
  if (skin.assets['action-icon'] && skin.requiresCatalog < 20)
    issue('S8', 'requiresCatalog', 'A separate action icon requires catalog 20');
  if (skin.behaviorConfig !== undefined && (!skin.assets.behavior || skin.requiresCatalog < 18))
    issue('S8', 'behaviorConfig', 'Behavior settings require a packaged behavior and catalog 18');
  validateLegacyOutbreak(skin, issue);
  const counts = new Set<number>();
  for (const venue of skin.venues) {
    const layout = catalog.layouts[venue.layoutId];
    if (
      !layout ||
      counts.has(venue.stations) ||
      layout.levelIds.length !== 1 ||
      Object.keys(layout.stations).length !== venue.stations ||
      venue.stationIds.length !== venue.stations ||
      new Set(venue.stationIds).size !== venue.stations ||
      !venue.stationIds.every((id) => Object.hasOwn(layout.stations, id))
    ) {
      issue('S5', 'venues', 'Invalid venue ' + venue.layoutId);
    }
    counts.add(venue.stations);
    for (const type of Object.values(layout?.stations ?? {}))
      if (!skin.cast.leads[type]) issue('S6', 'cast.leads', 'Missing lead for ' + type);
  }
  const art = new Set<string>();
  for (const member of [
    ...Object.values(skin.cast.leads),
    ...skin.cast.support,
    ...skin.cast.globals,
    ...skin.cast.collectors,
  ]) {
    if (art.has(member.art) || !catalog.managerArt.includes(member.art))
      issue('S7', 'cast', 'Unknown or repeated art ' + member.art);
    art.add(member.art);
  }
  if (skin.translations) {
    if (skin.requiresCatalog < 7) issue('S9', 'requiresCatalog', 'Skin translations require catalog 7');
    if (skin.requiresCatalog < 17 && Object.values(skin.translations).some(copy => copy.plurals))
      issue('S9', 'requiresCatalog', 'Packaged plural forms require catalog 17');
    for (const [locale, copy] of Object.entries(skin.translations))
      for (const key of Object.keys(copy.cast ?? {}))
        if (!art.has(key)) issue('S9', 'translations.' + locale + '.cast.' + key, 'Unknown cast member');
  }
  const classKey = skin.assets.behavior ? 'package-v1' : skin.eventClass;
  if (skin.assets.behavior && (skin.requiresCatalog < 2 || skin.eventClass === 'none'))
    issue('S8', 'eventClass', 'Packaged behavior requires catalog 2 and a named factory');
  if (classKey === 'package-v1' && !skin.assets.behavior || !catalog.eventClasses.includes(classKey)) issue('S8', 'eventClass', 'Unknown event class');
  return issues;
}
export function validateEventContent(
  skin: SkinDoc,
  balance: LteBalance,
  pack: RewardPackDoc,
  catalogFor: CatalogLookup,
  capacity: number
) {
  const issues = validateSkin(skin, catalogFor(skin.requiresCatalog));
  const issue = (rule: string, part: ContentKind, path: string, message: string) =>
    issues.push({ rule, part, path, message });
  const packCatalog = catalogFor(pack.requiresCatalog);
  if (!packCatalog) issue('R1', 'reward-pack', 'requiresCatalog', 'Unknown catalog');
  if (packCatalog) for (const problem of rewardPackIssues(pack, packCatalog, skin.id))
    issue('R4', 'reward-pack', 'items', problem);
  const { stations, roles, support, globals, collectors } = stationRoles(balance);
  try {
    const { wheel, walkers, policy } = evacuationTuning(balance);
    if (policy?.openingLoad && policy.openingLoad.slot >= stations.length)
      throw Error('Opening passenger load refers to an unknown station slot');
    if (walkers.seats && walkers.seats.length !== stations.length) throw Error('Seat count differs from station count');
    for (const k of Object.keys(wheel.start) as (keyof typeof wheel.start)[])
      if (wheel.start[k] > wheel.prices[k].length) throw Error('Starting wheel rank exceeds price table');
  } catch (error) { issue('B8', 'balance', 'evacuation', String(error)); }
  if (!stations.length || stations.some((s, i) => s.visualSlot !== i))
    issue('B2', 'balance', 'businesses', 'Non-contiguous slots');
  if (roles.length !== balance.characters.length) issue('B3', 'balance', 'characters', 'Unbound character');
  try {
    balance.settings.milestoneThresholds.forEach(canonicalThreshold);
  } catch {
    issue('B4', 'balance', 'settings.milestoneThresholds', 'Invalid threshold');
  }
  if (!stations.some((s) => s.purchasedByDefault)) {
    let affordable = false;
    try {
      affordable = stations.some(
        (s) =>
          compareCanonical(
            canonicalThreshold(balance.season.startingIdleCurrency),
            canonicalThreshold(s.buyingCost)
          ) >= 0
      );
    } catch {
      /* invalid price */
    }
    if (!affordable) issue('B5', 'balance', 'season.startingIdleCurrency', 'Cannot open a station');
  }
  for (const id of ['AdBonusMultiplier', 'AdBonusDuration'])
    if (!balance.economy.variables.some((v) => v.id === id))
      issue('B6', 'balance', 'economy.variables', 'Missing ' + id);
  const catalog = catalogFor(Math.max(skin.requiresCatalog, pack.requiresCatalog));
  const goals = new Set(Object.values(balance.season.goalPools).flat());
  const types = new Set<string>();
  let blocked = 0;
  const pooled = balance.goals.filter((g) => goals.has(g.id));
  for (const goal of pooled) {
    const type = goalRequirementType(goal);
    types.add(type);
    if (type === 'collect-from-repeater') {
      const candidates = balance.characters.filter(
        (c) =>
          c.kind === 'repeater' &&
          (!goal.requirements.repeaterToCollectId || c.id === goal.requirements.repeaterToCollectId)
      );
      if (!candidates.length || candidates.some((c) => !c.currencyCollector)) blocked++;
    }
  }
  if (blocked) issue('B7', 'balance', 'season.goalPools', blocked + ' quests lack a collector');
  if (!skin.venues.some((v) => v.stations === stations.length))
    issue('C1', 'skin', 'venues', 'No venue for ' + stations.length + ' stations');
  for (const [key, need] of Object.entries({ support, globals, collectors }) as [
    'support' | 'globals' | 'collectors',
    number
  ][]) {
    if (skin.cast[key].length < need) issue('C2', 'skin', 'cast.' + key, 'Needs ' + need);
  }
  if (pack.stages.length !== balance.settings.milestoneThresholds.length)
    issue('C3', 'reward-pack', 'stages', 'Stage count differs from balance');
  if (pack.ranks.at(-1)?.to !== capacity) issue('C4', 'reward-pack', 'ranks', 'Bands must cover bucket');
  for (const type of types)
    if (!catalog?.questTypes.includes(type))
      issue('C6', 'balance', 'season.goalPools', 'No quest copy for ' + type);
  const reachable = new Set([
    ...pooled.map((g) => g.reward.crateId),
    ...stations.flatMap((s) => [s.active.breakpointCrateId, ...(s.active.breakpointRewardCrateIds ?? [])]),
    ...balance.storeCrates.filter((c) => balance.season.seasonCrateIds.includes(c.id)).map((c) => c.crateId),
    ...balance.season.storeTrunkCrateIds,
  ]);
  for (const crate of balance.crates.filter((c) => reachable.has(c.id))) {
    const key = crate.displayType === 'None' ? 'None:' + crate.crateType : crate.displayType;
    if (!catalog?.crateDisplayTypes.includes(key)) issue('C7', 'balance', 'crates', 'No art for ' + key);
  }
  return issues;
}
