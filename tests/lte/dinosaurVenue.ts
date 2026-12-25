import assert from 'node:assert/strict';
import rawBalance from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import published from '../../backend/lte/published.json';
import rawRewards from '../../backend/lte/reward-packs/dinosaur-breakout-managers/4/pack.json';
import rawSkin from '../../backend/lte/skins/dinosaur-breakout/36/skin.json';
import { BigNumber } from '../../src/game-data/BigNumber';
import { World } from '../../src/game/World';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import { EventSession } from '../../src/lte/EventSession';
import { clientCatalog } from '../../src/lte/content/clientCatalog';
import { applyEventSceneLayout } from '../../src/lte/content/eventSceneLayout';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { readSkin } from '../../src/lte/content/readSkin';
import { resolveEventContent } from '../../src/lte/content/resolveEventContent';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import type { EventEconomySave } from '../../src/lte/economy/EventEconomyState';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime/balance';

function pin(id: string, version: number) {
  const ref = published.entries.find(row => row.id === id && row.version === version);
  assert.ok(ref, `Missing published ${id}@${version}`);
  return ref;
}
const content = applyEventSceneLayout(resolveEventContent({
  skin: pin(rawSkin.id, rawSkin.version), balance: pin(rawBalance.id, 2), rewardPack: pin(rawRewards.id, 4),
}, readSkin(rawSkin), loadLteBalance(rawBalance), readRewardPack(rawRewards), () => clientCatalog, 200));

export function openDinosaurVenue(saved?: EventEconomySave) {
  const economy = new EventEconomy({ content, saved, gems: { gems: new BigNumber(), onChange: () => () => {} },
    random: () => .5, commit() {} });
  const world = new World(readSettings(preferred));
  const session = new EventSession({ content, economy, scene: world,
    timekeeper: { simulationPaused: false, step: () => 1/60, away: { recordInput() {} } } });
  world.startRun(session);
  const scene = world.eventScene();
  function dispose() { scene.release(); session.dispose(); economy.dispose(); world.dispose(); }
  return { world, scene, economy, session, dispose };
}

export { rawSkin };
