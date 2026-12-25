import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, Sprite, Texture } from 'pixi.js';
import { GameMarkerManager, type GameMarkerProvider } from '../../src/game-markers/GameMarkerManager';
import { registerMarker } from '../../src/game-markers/GameMarkerWidget';
import { upgradeMarkerProviders, doorMarker, generalMarker, rowMarker, shopUpgrades, stationMarker } from '../../src/game-markers/upgradeMarkers';
import { levels, preCampaignLevels } from '../../src/game/economy/Balance';
import { Wallet } from '../../src/game/economy/Wallet';
import { LevelRun } from '../../src/game/economy/LevelRun';
import type { HudKit } from '../../src/ui/HudKit';

const provider = (id: string, ...children: string[]): GameMarkerProvider => ({ id, children, evaluate: () => ({ count: 0 }) });

test('invalid marker forests fail at registration', () => {
  assert.throws(() => new GameMarkerManager([provider('a'), provider('a')]), /Duplicate/);
  assert.throws(() => new GameMarkerManager([provider('a', 'b')]), /Missing child/);
  assert.throws(() => new GameMarkerManager([provider('a', 'b'), provider('b', 'a')]), /cycle/);
  assert.throws(() => new GameMarkerManager([provider('a', 'c'), provider('b', 'c'), provider('c')]), /Repeated child/);
});

test('parent counts and recheck times propagate, with one evaluation per refresh', async () => {
  let calls = 0;
  const deadline = Date.now() + 60_000;
  const markers = new GameMarkerManager([
    { id: 'page', children: ['leaf'], evaluate: () => ({ count: 1, nextRecheckAtMs: deadline + 1000 }) },
    { id: 'leaf', evaluate: ({ flags }) => { calls++; return { count: flags.has('open') ? 2.7 : -1, nextRecheckAtMs: deadline }; } },
  ]);
  try {
    assert.throws(() => markers.subscribe('missing', () => {}), /Unknown/);
    assert.equal(markers.state('page').count, 1);
    markers.setFlag('open', true);
    markers.requestRefresh();
    await Promise.resolve();
    assert.equal(calls, 2);
    assert.deepEqual(markers.state('page'), { selfCount: 1, count: 3, nextRecheckAtMs: deadline });
  } finally { markers.dispose(); }
});

test('a destroyed button or a redrawn badge releases its registration', () => {
  const markers = new GameMarkerManager([provider('a')]);
  const kit = { icon: (parent: Container) => parent.addChild(new Sprite(Texture.EMPTY)) } as HudKit;
  const button = new Container();
  const badge = registerMarker(markers, 'a', kit, button, 0, 0);
  assert.equal(badge.visible, false);
  assert.equal(markers.inspect('a')[0].registrations, 1);
  badge.destroy();
  assert.equal(markers.inspect('a')[0].registrations, 0);
  registerMarker(markers, 'a', kit, button, 0, 0);
  button.destroy({ children: true });
  assert.equal(markers.inspect('a')[0].registrations, 0);
  markers.dispose();
});

test('only reachable upgrades count, and spending clears every affected surface', async () => {
  const run = new LevelRun(levels[1]), wallet = new Wallet('1e9');
  const game = { run, wallet, levelFinished: false }, markers = new GameMarkerManager(upgradeMarkerProviders(game));
  const count = (id: string) => markers.state(id).count;
  const affordableOffers = () => run.nextUpgrades(50).filter(u => wallet.canAfford(run.upgradePrice(u.id))).length;
  assert.equal(count(generalMarker), 0);
  assert.equal(count(stationMarker(1)), 1); // affordable unlock
  markers.setFlag('general-upgrades', true);
  markers.setFlag('upgrade-dock', true);
  await Promise.resolve();
  assert(affordableOffers() > 5);
  assert.equal(count(generalMarker), affordableOffers());
  assert.equal(count(doorMarker('motor')), 0);
  run.upgradeDoor('gear');
  const [first] = run.nextUpgrades(1);
  run.buyUpgrade(first.id);
  while (run.upgradeStation(1)) { /* reach the cap */ }
  markers.requestRefresh();
  await Promise.resolve();
  assert.equal(count(stationMarker(1)), 0);
  assert.equal(count(doorMarker('motor')), 1);
  assert.equal(count(rowMarker(first.id)), 0);
  assert.equal(count(generalMarker), affordableOffers());
  wallet.spend(wallet.rings);
  markers.requestRefresh();
  await Promise.resolve();
  assert.equal(count(stationMarker(0)), 0);
  assert.equal(count(doorMarker('gear')), 0);
  assert.equal(count(generalMarker), 0);
  markers.dispose();
});

test('the campaign catalog offers up to fifty upgrades while standalone level shops keep their five offers', () => {
  const campaign = new LevelRun(levels[6]), standalone = new LevelRun(preCampaignLevels[6]);
  assert.equal(shopUpgrades(campaign).length, 50);
  assert(standalone.nextUpgrades(50).length > 5);
  assert.equal(shopUpgrades(standalone).length, 5);
});
