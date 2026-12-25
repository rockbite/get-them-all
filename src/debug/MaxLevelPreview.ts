import { levelForCity, levels } from '../game/economy/Balance';
import { crowdBalance } from '../game/economy/CrowdProgression';
import { LevelRun } from '../game/economy/LevelRun';
import { keepInstalledDoor } from '../game/economy/WheelSteps';
import { doorHardCaps } from '../game/economy/types';
import { beginVenue } from '../game/session/beginVenue';
import { PlayerSave } from '../storage/PlayerSave';
import { tutorialFeatures } from '../tutorial/FirstVisitTutorial';

/** Restage the authored peak in a separate review slot on each visit. */
export function maxLevelPreviewSave(storage: Storage = sessionStorage) {
  const save = new PlayerSave(storage, 'get-them-out:max-level-preview');
  const data = save.load();
  const levelIndex = levels.length - 1, location = crowdBalance.peakCity - 1;
  Object.assign(data, beginVenue(levelIndex, location));
  const level = levelForCity(levelIndex, location + 1);
  const snapshot = new LevelRun(level).snapshot();
  snapshot.stations.fill(level.maxStationLevel);
  snapshot.upgrades = level.upgrades.map(upgrade => upgrade.id);
  snapshot.door = { ...doorHardCaps };
  const run = new LevelRun(level, keepInstalledDoor(level, snapshot));
  data.run = run.snapshot();

  // The run exposes the finite scene population budget as a native count.
  // Seed the plaza proportionally to the actual routes' production rates.
  const rates = level.stations.map((_, i) => run.walkersPerSecond(i));
  const total = rates.reduce((sum, rate) => sum + rate, 0);
  let remaining = run.liveWalkerLimit;
  const queued = rates.map((rate, i) => {
    const count = i === rates.length - 1 ? remaining : Math.floor(run.liveWalkerLimit * rate / total);
    remaining -= count;
    return count;
  });
  data.stationCredit = queued.slice();
  data.plaza = { queued, slotRemainders: queued.map(() => 0) };
  data.crankHintDone = true;
  data.managerIntroPending = false;
  data.tutorials = { revealed: [...tutorialFeatures], dismissed: ['station-hint'] };
  save.write(data);
  return save;
}
