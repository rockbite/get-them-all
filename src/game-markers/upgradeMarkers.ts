import type { GameSession } from '#rules/GameSession';
import { canAffordUpgrade } from '../game/session/upgradeAffordability';
import { doorUpgradeIds, type DoorUpgrade } from '#rules/economy/types';
import { type GameMarkerProvider } from './GameMarkerManager';

export const generalMarker = 'upgrades:general';
export const rowMarker = (id: string) => generalMarker + ':' + id;
export const stationMarker = (index: number) => 'upgrades:station:' + index;
export const doorMarker = (id: DoorUpgrade) => 'upgrades:door:' + id;
const standaloneOfferLimit = 5;

export function shopUpgrades(run: GameSession['run']) {
  return run.nextUpgrades(run.def.referenceService ? run.def.upgrades.length : standaloneOfferLimit);
}

/** Each marker represents a purchase the player can reach in the current level. */
export function upgradeMarkerProviders(game: Pick<GameSession, 'run' | 'wallet' | 'data' | 'levelFinished'>) {
  const { run, wallet } = game;
  const providers: GameMarkerProvider[] = [];
  for (const [i] of run.stationLevels.entries()) {
    providers.push({ id: stationMarker(i), evaluate: () => ({
      count: Number(!game.levelFinished && wallet.canAfford(run.stationCost(i))),
    }) });
  }
  for (const id of doorUpgradeIds) {
    providers.push({ id: doorMarker(id), evaluate: ({ flags }) => ({
      count: Number(!game.levelFinished && flags.has('upgrade-dock') && run.doorOffered(id) && wallet.canAfford(run.doorPrice(id))),
    }) });
  }

  // nextUpgrades returns a borrowed array. Keep the visible ids stable while only the wallet changes.
  const offered = new Set<string>();
  let revision = -1;
  function rowOffered(id: string) {
    if (revision !== run.revision) {
      revision = run.revision;
      offered.clear();
      for (const row of shopUpgrades(run)) offered.add(row.id);
    }
    return offered.has(id);
  }
  for (const { id } of run.def.upgrades) {
    providers.push({ id: rowMarker(id), evaluate: ({ flags }) => ({
      count: Number(!game.levelFinished && flags.has('general-upgrades') && rowOffered(id) && canAffordUpgrade(game, id)),
    }) });
  }
  providers.push({ id: generalMarker, children: run.def.upgrades.map(row => rowMarker(row.id)), evaluate: () => ({ count: 0 }) });
  return providers;
}
