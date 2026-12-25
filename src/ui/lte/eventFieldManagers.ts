import type { World } from '../../game/World';
import { StationManagers, type ManagerHit } from '../../game/managers/StationManagers';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { EventStationView } from '../../lte/economy/EventReadModel';

export function eventFieldManagers(world: World, economy: EventEconomy) {
  const { content } = economy;
  return new StationManagers({
    world,
    splitWallManagers: content.venue.sceneLayoutId === 'area-51',
    stations: () => economy.model.stations.flatMap(station => {
      const { managerId, managerLevel, state } = station.automation;
      const binding = managerId && content.managers.get(managerId);
      return managerLevel > 0 && state !== 'unavailable' && binding
        ? [{ id: station.id, index: station.slot, art: binding.art }] : [];
    }),
    wallManagers: () => economy.model.managers.flatMap(manager => {
      const binding = content.managers.get(manager.id);
      return manager.owned && binding && (binding.role === 'global' || binding.role === 'collector')
        ? [{ id: manager.id, art: binding.art }] : [];
    }),
  });
}

export function eventManagerDialog(hit: ManagerHit, stations: readonly EventStationView[]) {
  if (hit.location === 'wall') return { page: 'manager', id: hit.id } as const;
  const station = stations.find(s => s.id === hit.id);
  if (!station?.automation.managerId || (station.state === 'locked' && !station.automation.managerLevel)) return;
  return station.automation.state === 'automated'
    ? { page: 'manager', id: station.automation.managerId } as const
    : { page: 'automation', id: station.id } as const;
}
