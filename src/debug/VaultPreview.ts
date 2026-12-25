import { levelForCity } from '../game/economy/Balance';
import { LevelRun } from '../game/economy/LevelRun';
import { beginVenue } from '../game/session/beginVenue';
import { PlayerSave } from '../storage/PlayerSave';
import { playerSaveKey } from '../storage/playerSaveScope';
import { tutorialFeatures } from '../tutorial/FirstVisitTutorial';

/** Both arms start at the same station. Purchases persist in their own tab's review slot. */
export function vaultPreviewSave(mode: 'on' | 'off', storage: Storage = sessionStorage) {
  const key = playerSaveKey('vault-preview-' + mode);
  const save = new PlayerSave(storage, key);
  if (storage.getItem(key)) return save;
  const data = save.load();
  Object.assign(data, beginVenue(3, 0));
  const run = new LevelRun(levelForCity(3, 1), data.run);
  run.upgradeStation(1);
  data.run = run.snapshot();
  data.vaultTestMode = mode;
  data.gems.setString('1500');
  data.rings = '2e2';
  data.tutorials = { revealed: [...tutorialFeatures], dismissed: ['station-hint'] };
  data.crankHintDone = true;
  save.write(data);
  return save;
}
