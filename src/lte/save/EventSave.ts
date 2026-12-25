import type { EventEconomySave } from '../economy/EventEconomy';
import type { OccurrenceDescriptor } from '../contract/calendar';
import type { EventContentRefs } from '../content/types';
import { validateEventSave, type ActiveEventRecord, type SettledEventRecord } from '../contract/eventSave';
export { EVENT_SAVE_VERSION, type EventAwayReport } from '../contract/eventSave';

export interface SettledEventSave extends SettledEventRecord {
  balloonClaims?: import('../economy/EventBalloon').BalloonClaims;
  paidOffers?: { contextId: string; productId: string; transactionId: string; owner?: string }[];
}
export interface EventSave extends ActiveEventRecord {
  content: EventContentRefs;
  /** This save has entered an alternate package and resumes its exact behavior. */
  playableSkinPinned?: true;
  economy: EventEconomySave;
  lastGemTransferId?: string;
  resultsSeen?: boolean;
}
export function pinnedPlayableSkin(save: EventSave | SettledEventSave | undefined, occurrence: OccurrenceDescriptor) {
  if (!save || save.lifecycle === 'settled') return;
  // A package can own pending ad actions and unpaid passengers. Resume them with their original behavior.
  if (save.playableSkinPinned || (occurrence.playableSkin && save.economy.packageProgress)) return save.content.skin;
}
export function readEventSave(value: unknown, playerId: string, occurrenceId: string): EventSave | SettledEventSave {
  const s = value as EventSave | SettledEventSave;
  if (validateEventSave(s, playerId, occurrenceId) === 'empty-report' && s.lifecycle !== 'settled') delete s.report;
  return s;
}
