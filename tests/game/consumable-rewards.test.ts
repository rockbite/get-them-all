import assert from 'node:assert/strict';
import test from 'node:test';
import { Gate } from '../../src/game/Gate';
import { DoorTraffic, Walker } from '../../src/game/crowd/DoorTraffic';
import { ENTRY_ANGLE } from '../../src/game/gate/GateContact';
import preferred from '../../src/game/preferred.json';
import { consumables } from '../../src/game/rewards/Consumables';
import type { ConsumableReward } from '../../src/game/rewards/RewardItem';
import { applyAwardItems } from '../../src/lte/awards/applyAwardItems';
import { parseAwardItem } from '../../src/lte/contract/awards';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { analyticsFixture } from './analyticsFixture';

const store: ConsumableReward = { kind: 'consumable', id: 'superDoor', delivery: 'store', count: 2 };
const activate: ConsumableReward = { ...store, delivery: 'activate', count: 1 };
const position = { city: 1, clearedVenues: 0 };

test('stored and instant rewards share durable timers with shop purchases and survive a failed write or duplicate callback', t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const fixture = analyticsFixture({ levelIndex: 1, ringBoostUntil: { doubleIncome: now + 15_000 } }, false);
  let game = fixture.game;
  assert.equal(game.ringShop.remaining('doubleIncome'), 15);
  fixture.controls.failingSave = true;
  assert.throws(() => game.inventory.grantConsumable('ad:1', store), /quota/);
  assert.deepEqual(game.data.consumableStock, {});
  assert.deepEqual(game.data.consumableReceipts, []);
  fixture.controls.failingSave = false;
  game.inventory.grantConsumable('ad:1', store);
  assert.equal(game.inventory.activeSuperDoor, undefined);
  game.inventory.grantConsumable('ad:2', activate);
  const firstExpiry = now + consumables.superDoor.seconds * 1000;
  assert.equal(game.data.consumableUntil.superDoor, firstExpiry);
  fixture.controls.failingSave = true;
  assert.throws(() => game.inventory.useConsumable('superDoor'), /quota/);
  assert.equal(game.data.consumableUntil.superDoor, firstExpiry);
  assert.equal(game.data.consumableStock.superDoor?.toSaveString(), '2e0');
  fixture.controls.failingSave = false;
  game.destroy();
  game = fixture.reload(false);
  game.inventory.grantConsumable('ad:1', store);
  game.inventory.grantConsumable('ad:2', activate);
  assert.equal(game.data.consumableUntil.superDoor, firstExpiry);
  assert.ok(game.inventory.useConsumable('superDoor'));
  assert.equal(fixture.persisted().consumableStock.superDoor, '1e0');
  now = firstExpiry + consumables.superDoor.seconds * 1000;
  assert.equal(game.inventory.activeSuperDoor, undefined);
  assert.equal(game.doorIncomeMultiplier, 1);
  assert.ok(game.inventory.useConsumable('superDoor'));
  assert.equal(game.data.consumableUntil.superDoor, now + consumables.superDoor.seconds * 1000);
  assert.equal(game.inventory.useConsumable('superDoor'), false);
  game.destroy();
});

test('a capped timer leaves a stored charge available and an earned instant award receives its full time', t => {
  const now = Date.now(), full = now + 7_200_000;
  t.mock.method(Date, 'now', () => now);
  const fixture = analyticsFixture({ levelIndex: 1, gems: '1e2', ringBoostUntil: { doubleIncome: full } }, false);
  const game = fixture.game;
  const grants = [{ ...store, id: 'doubleIncome' }, { ...activate, id: 'doubleIncome' }, { ...activate, id: 'fivefoldIncome' }] as const;
  fixture.controls.failingSave = true;
  assert.throws(() => game.inventory.commitPermanent(data => applyAwardItems(data, grants, position)), /quota/);
  assert.deepEqual(game.data.consumableStock, {});
  assert.equal(game.data.consumableUntil.doubleIncome, full);
  fixture.controls.failingSave = false;
  game.inventory.commitPermanent(data => applyAwardItems(data, grants, position));
  assert.equal(game.doorIncomeMultiplier, 10);
  assert.equal(game.ringShop.buy('doubleIncome'), false);
  assert.equal(game.inventory.useConsumable('doubleIncome'), false);
  assert.equal(fixture.persisted().consumableStock.doubleIncome, '2e0');
  assert.equal(fixture.persisted().consumableUntil.doubleIncome, full + 1_200_000);
  assert.equal(fixture.persisted().gems, '1e2');
  game.destroy();
});

test('reward packs pin the delivery behavior and older or unknown payloads fail closed', () => {
  const pack = { format: 'get-them-out.lte-reward-pack', id: 'boosts', version: 1, schemaVersion: 1, requiresCatalog: 19,
    stages: [{ items: [store, activate] }], ranks: [{ from: 1, to: 1, items: [activate] }] };
  assert.deepEqual(readRewardPack(pack).stages[0].items, [store, activate]);
  assert.throws(() => readRewardPack({ ...pack, requiresCatalog: 18 }), /catalog 19/);
  assert.deepEqual(parseAwardItem(activate), activate);
  for (const item of [{ ...store, id: 'future' }, { ...store, delivery: 'future' }]) {
    assert.equal(parseAwardItem(item).kind, 'unsupported');
  }
  for (const count of [-1, .5, 0, 21]) assert.throws(() => parseAwardItem({ ...activate, count }));
});

test('Super Door scales the installed motor, crank and entrance steering and restores them at expiry', () => {
  const step = 1 / 60;
  const gate = new Gate();
  gate.apply(preferred);
  const door = { gear: 2, motor: 2, blade: 0, size: 0, flywheel: 0 };
  gate.setUpgrades(door, preferred, true);
  let active = false;
  gate.readSuperDoor = () => active ? consumables.superDoor : undefined;
  const advance = (crank = 0) => {
    gate.crank(crank, step);
    gate.update(step, 0);
    return gate.angularSpeed;
  };
  const entranceTravel = () => {
    const traffic = new DoorTraffic(), walker = new Walker(0, 1);
    const distance = gate.radius + 2;
    walker.x = Math.cos(ENTRY_ANGLE) * distance;
    walker.z = Math.sin(ENTRY_ANGLE) * distance;
    traffic.people.push(walker);
    traffic.step(gate, step, .5, gate.radius + 10);
    return distance - Math.hypot(walker.x, walker.z);
  };
  const motor = advance(), baselineGear = gate.gearRatio, pull = entranceTravel(), crank = advance(.002) - motor;
  assert.ok(pull > 0 && motor > 0 && crank > 0);
  active = true;
  assert.equal(advance(), motor * 2);
  assert.equal(gate.gearRatio, baselineGear / 1.5);
  assert.ok(Math.abs(advance(.002) - motor * 2 - crank * 1.5) < 1e-9);
  assert.equal(gate.entrancePull, 4);
  assert.ok(entranceTravel() > pull * 1.99);
  active = false;
  assert.equal(advance(), motor);
  assert.equal(gate.entrancePull, 1);
  assert.equal(gate.gearRatio, baselineGear);
  assert.ok(Math.abs(entranceTravel() - pull) < 1e-9);
  door.motor = 0;
  gate.setUpgrades(door, preferred, true);
  active = true;
  assert.equal(advance(), 0);
  assert.ok(advance(.002) > 0);
  gate.dispose();
});
