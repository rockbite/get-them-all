import { eventCastMember } from './eventCastArt';
import type { LteBalance } from '../../../vendor/lte-runner/src/runtime/types';
import type {
  EventContentRefs,
  SkinDoc,
  RewardPackDoc,
  CatalogLookup,
  EventContent,
  EventManagerBinding,
  ContentIssue,
} from './types';
import { validateEventContent } from './validate';
import { stationRoles } from './bindRoles';
import { recoverPromoCards } from './recoverPromoCards';
import { canonicalThreshold } from './canonicalThreshold';
export class ContentError extends Error {
  constructor(readonly issues: ContentIssue[]) {
    super(issues.map((i) => i.rule + ' ' + i.path + ': ' + i.message).join('\n'));
  }
}
export function resolveEventContent(
  refs: EventContentRefs,
  skin: SkinDoc,
  balance: LteBalance,
  rewardPack: RewardPackDoc,
  catalogFor: CatalogLookup,
  capacity: number
): EventContent {
  balance = recoverPromoCards(refs.balance, balance);
  const issues = validateEventContent(skin, balance, rewardPack, catalogFor, capacity);
  if (issues.length) throw new ContentError(issues);
  const { stations, roles } = stationRoles(balance);
  const venue = skin.venues.find((v) => v.stations === stations.length)!;
  const layout = catalogFor(skin.requiresCatalog)!.layouts[venue.layoutId];
  const bound = stations.map((s, slot) => ({
    slot,
    businessId: s.id,
    stationId: venue.stationIds[slot],
    type: layout.stations[venue.stationIds[slot]],
  }));
  const managers = new Map<string, EventManagerBinding>();
  for (const { characterId, role, index, stationSlot } of roles) {
    const member =
      role === 'lead'
        ? skin.cast.leads[bound[index].type]
        : role === 'support'
        ? skin.cast.support[index]
        : role === 'global'
        ? skin.cast.globals[index]
        : skin.cast.collectors[index];
    managers.set(characterId, { characterId, role, stationSlot, ...eventCastMember(skin, member) });
  }
  const stages = balance.settings.milestoneThresholds.map((text, i) => ({
    stage: i + 1,
    threshold: canonicalThreshold(text),
    items: rewardPack.stages[i].items,
  }));
  return {
    refs,
    skin,
    balance,
    rewardPack,
    venue: { layoutId: venue.layoutId, stations: bound },
    managers,
    stages,
  };
}
