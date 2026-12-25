import { PlayerSave } from '../storage/PlayerSave';
import { levelForCity } from '../game/economy/Balance';
import { LevelRun } from '../game/economy/LevelRun';
import { tutorialFeatures } from '../tutorial/FirstVisitTutorial';

/** A separate review slot lets designers spend cards and return to the venue in the actual game. */
export function managerPreviewSave(kind: 'managers' | 'boxes' | 'starter' | 'premium' = 'managers') {
  const key = kind === 'premium' ? 'get-them-out:premium-starter-preview' : kind === 'starter' ? 'get-them-out:starter-preview' : kind === 'boxes' ? 'get-them-out:box-preview' : 'get-them-out:manager-preview';
  const url = new URL(location.href);
  if (kind === 'premium' && url.searchParams.has('replayPurchase')) {
    sessionStorage.removeItem(key);
    url.searchParams.delete('replayPurchase');
    history.replaceState(history.state, '', url);
  }
  const save = new PlayerSave(sessionStorage, key);
  if (sessionStorage.getItem(key)) return save;
  const data = save.load();
  data.levelIndex = 1;
  data.run = new LevelRun(levelForCity(1, 1)).snapshot();
  data.stationCredit = data.run.stations.map(() => 0);
  data.managers = {
    'rail-conductor': { level: 4, cards: 5 }, 'transit-driver': { level: 2, cards: 1 },
    medic: { level: 1, cards: 0 }, 'transit-vest': { level: 1, cards: 0 },
    'ferry-captain': { level: 1, cards: 0 }, dispatcher: { level: 2, cards: 2 },
  };
  if (kind === 'starter' || kind === 'premium') {
    data.levelIndex = 2;
    const run = new LevelRun(levelForCity(2, 1));
    for (const [station, level] of [28,12,1].entries()) {
      while (run.stationLevels[station] < level) run.upgradeStation(station);
    }
    data.run = run.snapshot();
    data.stationCredit = data.run.stations.map(() => 0);
    data.managers = { 'rail-conductor': {level: 1, cards: 0} };
    data.gems.setString('42');
  }
  data.cash.setString('190');
  if (kind === 'boxes') data.gems.setString('450');
  data.rings = '2e2';
  data.tutorials = { revealed: [...tutorialFeatures], dismissed: ['station-hint'] };
  data.crankHintDone = true;
  save.write(data);
  return save;
}
