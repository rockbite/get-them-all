/** Follow the first-venue buyer in the real 60 Hz World and GameSession, spending only exit receipts. */
import assert from 'node:assert/strict';
import { World } from '../../src/game/World';
import { GameSession } from '../../src/game/GameSession';
import { PlayerSave } from '../../src/storage/PlayerSave';
import { readSettings } from '../../src/game/settings';
import preferred from '../../src/game/preferred.json';
import type { DoorUpgrade } from '../../src/game/economy/types';
import { replay } from './crowd-pacing-wheel';

const store = new Map<string,string>();
Object.assign(globalThis, {
  window: new EventTarget(), document: new EventTarget(),
  localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, val: string) => store.set(key,val) },
});
let rng = 1977;
Math.random = () => { rng = (Math.imul(1664525, rng) + 1013904223) >>> 0; return rng / 4294967296; };
let elapsed = 0;
Date.now = () => 1_800_000_000_000 + Math.round(elapsed * 1000);
const world = new World(readSettings(preferred));
world.resize(390, 844, 844);
const game = new GameSession(new PlayerSave(), world);
const mode = process.argv.includes('--hand') ? 'hand' : 'motor';
const reference = replay(1, mode, false, 1)[0].slice(1);
const log = (event: string, expected: number | null, cost: string | null, admitted = game.data.levelAdmitted) => console.log(JSON.stringify({
  seconds: Number(elapsed.toFixed(3)), expectedFluidSeconds: expected === null ? null : Number(expected.toFixed(3)),
  event, cost, admitted, wallet: game.wallet.rings.toSaveString(),
  rank: game.run.stationLevels[0], door: {...game.run.door},
}));
let next = 0, firstAdmission = false;
const tick = 1/60;
log('opening', 0, null);
try {
  for (let frame = 1; frame <= 20 * 60 * 60 && next < reference.length; frame++) {
    elapsed = frame * tick;
    if (mode === 'hand' || !game.run.door.motor) world.crank(tick * 2 * Math.PI * 1.5, tick);
    world.update(tick);
    if (!firstAdmission && game.data.levelAdmitted) { log('first paid exit', null, null); firstAdmission = true; }
    const quest = game.quests.active()[0];
    if (quest && game.claimQuest(quest)) log('claimed ' + quest.id, null, null);
    while (next < reference.length) {
      const target = reference[next];
      const [kind, id] = target.action.split('/');
      const admitted = game.data.levelAdmitted;
      let bought = false;
      if (kind === 'wheel' && game.tutorial.isRevealed('upgrade-dock')) bought = game.buyDoor(id as DoorUpgrade);
      if (kind === 'shop') bought = game.buyUpgrade(id);
      if (kind === 'rank') bought = game.buyStation(0);
      if (kind === 'renovate') bought = game.finishLevel();
      if (!bought) break;
      log(target.action, target.time, target.cost, admitted);
      next++;
    }
  }
  assert.equal(next, reference.length, 'Player has not finished after 20 game minutes, next action ' + reference[next]?.action);
} finally {
  game.destroy();
  world.dispose();
}
