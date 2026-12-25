import type { DoorUpgrade } from '../game/economy/types';
import type { AnalyticsParams } from './RockbiteAnalytics';

/** Public names of the door upgrades match the player's controls, independently of saved internal IDs. */
export const upgradeTypes: Record<DoorUpgrade, string> = {
  gear: 'Gear', flywheel: 'Flywheel', motor: 'Motor', size: 'Door size', blade: 'Door blades',
};

/** Every id an event queued by an older build can carry, including upgrades the game no longer sells. */
const retainedUpgradeTypes: Record<string, string> = {
  ...upgradeTypes, promo: 'Walk-ins', guests: 'Guests', ticket: 'Ticket fee', group: 'Groups',
  regulars: 'Regulars', seats: 'Fleet partner', invites: 'Guest list',
};

/** Retained events use the current field names without changing their original wallet or time. */
export function upgradeAnalyticsParams(name: string, params: AnalyticsParams): AnalyticsParams {
  if (name !== 'upgrade' || params.upgrade === undefined) return params;
  const { upgrade, ...rest } = params;
  if (rest.upgrade_type !== undefined) return rest;
  if (typeof upgrade !== 'string' || !Object.hasOwn(retainedUpgradeTypes, upgrade))
    throw Error('Unknown analytics upgrade: ' + upgrade);
  return { ...rest, upgrade_type: retainedUpgradeTypes[upgrade] };
}
