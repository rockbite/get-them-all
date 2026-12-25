import { BigNumber } from '../BigNumber';
import { balanceAmount } from './amount';

/** Additional, venue-local gem purchases. Existing shop rows and their identities stay immutable. */
export interface CampaignMutationUpgrade {
  id: string;
  campaignLevel: number;
  position: number;
  gems: string;
  walkSpeed: number;
}

export function readCampaignMutationUpgrades(value: unknown): CampaignMutationUpgrade[] {
  if (!Array.isArray(value) || value.length > 32) throw Error('Campaign mutation upgrades must be a list of at most 32 entries.');
  const ids = new Set<string>(), positions = new Set<string>();
  return value.map(row => {
    if (!row || typeof row !== 'object' || Object.keys(row).sort().join() !== 'campaignLevel,gems,id,position,walkSpeed' ||
        typeof row.id !== 'string' || !/^mutation-[a-z0-9][a-z0-9-]{0,62}$/.test(row.id) || ids.has(row.id) ||
        !Number.isSafeInteger(row.campaignLevel) || row.campaignLevel < 1 || row.campaignLevel > 10000 ||
        !Number.isSafeInteger(row.position) || row.position < 1 || row.position > 50 ||
        typeof row.gems !== 'string' || typeof row.walkSpeed !== 'number' || !Number.isFinite(row.walkSpeed) ||
        row.walkSpeed <= 1 || row.walkSpeed > 10) throw Error('Invalid campaign mutation upgrade.');
    const gems = balanceAmount(row.gems);
    if (gems.compareTo(BigNumber.ZERO) <= 0 || new BigNumber().set(gems).round().compareTo(gems) !== 0)
      throw Error('Mutation upgrade prices must be positive whole gems.');
    const position = row.campaignLevel + '/' + row.position;
    if (positions.has(position)) throw Error('Mutation upgrades must use different positions in a level.');
    ids.add(row.id); positions.add(position);
    return { id: row.id, campaignLevel: row.campaignLevel, position: row.position, gems: gems.toSaveString(), walkSpeed: row.walkSpeed };
  });
}
