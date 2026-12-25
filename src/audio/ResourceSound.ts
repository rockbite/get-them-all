import type { Cue } from './CueCatalog';
import { playSound } from './GameSound';
import type { EventReward } from '../lte/economy/EventReadModel';

export type ResourceKind = 'rings' | 'cash' | 'gems' | 'blueCash' | 'managerCards' | 'stationCards' | 'boxes' | 'tickets';
export type ResourcePhase = 'drop' | 'collect';
export const resourceCues = {
  rings: { drop: 'ringFlyout', collect: 'coins' },
  cash: { drop: 'cashDrop', collect: 'cashCollect' },
  gems: { drop: 'gemDrop', collect: 'gemCollect' },
  blueCash: { drop: 'blueCashDrop', collect: 'blueCashCollect' },
  managerCards: { drop: 'managerCardDrop', collect: 'managerCardCollect' },
  stationCards: { drop: 'stationCardDrop', collect: 'stationCardCollect' },
  boxes: { drop: 'boxDrop', collect: 'boxCollect' },
  tickets: { drop: 'ticketDrop', collect: 'ticketCollect' },
} as const satisfies Record<ResourceKind, Record<ResourcePhase, Cue>>;

/** Use presentation events, never a wallet diff (which also changes on spending and loading saves). */
export function playResourceSound(kind: ResourceKind, phase: ResourcePhase) {
  playSound(resourceCues[kind][phase]);
}

export function eventResource(kind: EventReward['kind']): ResourceKind {
  switch (kind) {
    case 'event-rings': return 'rings';
    case 'blue-cash': return 'blueCash';
    case 'gems': return 'gems';
    case 'station-card': return 'stationCards';
    case 'manager': case 'manager-card': return 'managerCards';
  }
}
