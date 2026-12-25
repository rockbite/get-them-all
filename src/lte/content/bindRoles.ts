import type { LteBalance } from '../../../vendor/lte-runner/src/runtime/types';
import type { EventManagerBinding } from './types';

export function stationRoles(balance: LteBalance) {
  const stations = balance.businesses
    .filter((b) => balance.season.activeBusinessIds.includes(b.active.id))
    .sort((a, b) => a.visualSlot - b.visualSlot);
  const characters = [...balance.characters].sort((a, b) => a.visualSlot - b.visualSlot);
  const roles: {
    characterId: string;
    role: EventManagerBinding['role'];
    stationSlot?: number;
    index: number;
  }[] = [];
  let support = 0,
    globals = 0,
    collectors = 0;
  for (const station of stations) {
    const assigned = characters
      .filter((c) => c.kind === 'character' && c.upgradeBusinessId === station.id)
      .sort(
        (a, b) =>
          Number(b.id === station.active.requiredCharacterId) -
          Number(a.id === station.active.requiredCharacterId)
      );
    assigned.forEach((c, i) =>
      roles.push({
        characterId: c.id,
        role: i ? 'support' : 'lead',
        stationSlot: station.visualSlot,
        index: i ? support++ : station.visualSlot,
      })
    );
  }
  for (const c of characters) {
    if (c.kind === 'repeater') roles.push({ characterId: c.id, role: 'collector', index: collectors++ });
    else if (c.upgradeBusinessId === null && c.businessInfluence === 2)
      roles.push({ characterId: c.id, role: 'global', index: globals++ });
  }
  return { stations, roles, support, globals, collectors };
}
