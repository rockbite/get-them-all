import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import previous from '../../backend/lte/balances/idle-outpost-b3/1/balance.json';
import { BigNumber } from '../../src/game-data/BigNumber';
import { clientCatalog } from '../../src/lte/content/clientCatalog';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { readSkin } from '../../src/lte/content/readSkin';
import { resolveEventContent } from '../../src/lte/content/resolveEventContent';
import { validateSkin } from '../../src/lte/content/validate';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { BigNumber as Decimal, loadLteBalance } from '../../vendor/lte-runner/src/runtime';

function packageFile(id: string, version: number, folder: string, file: string) {
  const bytes = readFileSync(new URL(`../../backend/lte/${folder}/${id}/${version}/${file}.json`, import.meta.url));
  return {
    ref: { id, version, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') },
    data: JSON.parse(bytes.toString()),
  };
}

const source = packageFile('idle-outpost-b3', 2, 'balances', 'balance');
const balance = loadLteBalance(source.data);
const finalThreshold = new Decimal('2.2011707392e77');

test('older Zombie packages retain their authored outbreak tuning and generated icon', () => {
  const { data } = packageFile('zombie-outbreak', 9, 'skins', 'skin');
  const skin = readSkin(data);
  assert.deepEqual(skin.outbreak, {
    intervalSeconds: 180, maxIntervalSeconds: 240, biteIntervalSeconds: 2, biteRadius: 0.8, maxBitesPerTick: 4, infectedColor: '#83d668',
  });
  const monster = readSkin(packageFile('godzilla-evacuation', 23, 'skins', 'skin').data);
  assert.equal(skin.scene.sleepingHumanColor, monster.scene.sleepingHumanColor);
  assert.equal(skin.scene.sleepingHumanColor, '#a61927');
  const arrivalSkin = readSkin(packageFile('zombie-outbreak', 6, 'skins', 'skin').data);
  assert.equal(arrivalSkin.scene.sleepingHumanColor, '#b2c599');
  assert.deepEqual(arrivalSkin.outbreak, { ...skin.outbreak, infectedColor: '#54e637' });
  const videoOnlySkin = readSkin(packageFile('zombie-outbreak', 7, 'skins', 'skin').data);
  assert.deepEqual(arrivalSkin.assets.behavior, videoOnlySkin.assets.behavior);
  assert.equal(videoOnlySkin.requiresCatalog, 15);
  assert.equal(skin.requiresCatalog, 17);
  const firstPaidCure = readSkin(packageFile('zombie-outbreak', 8, 'skins', 'skin').data);
  assert.equal(firstPaidCure.requiresCatalog, 16);
  assert.notDeepEqual(firstPaidCure.assets.behavior, videoOnlySkin.assets.behavior);
  assert.notDeepEqual(skin.assets.behavior, firstPaidCure.assets.behavior);
  assert.ok(validateSkin({ ...skin, requiresCatalog: 16 }, clientCatalog).some(issue => issue.rule === 'S9'));
  const previousSkin = readSkin(packageFile('zombie-outbreak', 5, 'skins', 'skin').data);
  assert.equal(previousSkin.outbreak!.intervalSeconds, 180);
  assert.equal(previousSkin.outbreak!.maxIntervalSeconds, undefined);
  assert.deepEqual(validateSkin(previousSkin, clientCatalog), []);
  assert.deepEqual(skin.assets.icon, previousSkin.assets.icon);
  assert.deepEqual(validateSkin(skin, clientCatalog), []);
  assert.ok(validateSkin({ ...skin, outbreak: undefined }, clientCatalog).some(issue => issue.rule === 'S11'));
  assert.ok(validateSkin({ ...skin, requiresCatalog: 14 }, clientCatalog).some(issue => issue.rule === 'S11'));
  assert.throws(() => readSkin({ ...data, outbreak: { ...data.outbreak, maxIntervalSeconds: 179 } }));
  assert.throws(() => readSkin({ ...data, outbreak: { ...data.outbreak, biteIntervalSeconds: 0 } }));
});

test('catalog 18 skins carry JSON settings for their own behavior and can set passenger spacing', () => {
  const { data } = packageFile('zombie-outbreak', 10, 'skins', 'skin');
  const skin = readSkin(data);
  const previousSkin = readSkin(packageFile('zombie-outbreak', 9, 'skins', 'skin').data);
  assert.equal(skin.requiresCatalog, 18);
  assert.equal(skin.outbreak, undefined);
  assert.deepEqual(skin.behaviorConfig, previousSkin.outbreak);
  assert.equal(skin.scene.restingSpacing, 0.75);
  assert.deepEqual(skin.assets.icon, previousSkin.assets.icon);
  assert.deepEqual(skin.assets.header, previousSkin.assets.header);
  assert.deepEqual(validateSkin(skin, clientCatalog), []);

  const settings = { lanes: [{ name: 'north', open: true, stops: [2, null, 3] }] };
  const custom = readSkin({ ...data, id: 'new-event', eventClass: 'new-event', behaviorConfig: settings });
  assert.deepEqual(custom.behaviorConfig, settings);
  assert.deepEqual(validateSkin(custom, clientCatalog), []);
  const tooOld = validateSkin({ ...custom, requiresCatalog: 17 }, clientCatalog);
  assert.ok(tooOld.some(issue => issue.path === 'behaviorConfig'));
  assert.ok(tooOld.some(issue => issue.path === 'scene.restingSpacing'));
  const { header, icon } = custom.assets;
  assert.ok(validateSkin({ ...custom, assets: { header, icon }, eventClass: 'none' }, clientCatalog)
    .some(issue => issue.path === 'behaviorConfig'));
  for (const invalid of [undefined, NaN, Infinity, -Infinity])
    assert.throws(() => readSkin({ ...data, behaviorConfig: { nested: [invalid] } }));
  assert.throws(() => readSkin({ ...data, scene: { ...data.scene, restingSpacing: 0 } }));
});

test('the 21 authored Outpost milestones continue by doubling the last requirement through stage 50', () => {
  const thresholds = balance.settings.milestoneThresholds;
  assert.equal(thresholds.length, 50);
  assert.deepEqual(thresholds.slice(0, 21), previous.settings.milestoneThresholds);
  const lastAuthored = new Decimal('4.1e68');
  for (let stage = 21; stage <= 50; stage++) {
    const expected = lastAuthored.times(new Decimal(2).pow(stage - 21));
    assert.equal(thresholds[stage - 1], expected.toFixed(), `stage ${stage}`);
  }
  assert.equal(thresholds[49], finalThreshold.toFixed());
});

test('Zombie Outbreak shows 50 stages and reaches the last prize on the exact final ring', t => {
  const skin = packageFile('zombie-outbreak', 10, 'skins', 'skin');
  const pack = packageFile('zombie-outbreak-managers', 5, 'reward-packs', 'pack');
  const rewards = readRewardPack(pack.data);
  const content = resolveEventContent(
    { balance: source.ref, skin: skin.ref, rewardPack: pack.ref },
    readSkin(skin.data), balance, rewards, () => clientCatalog, rewards.ranks.at(-1)!.to,
  );
  assert.deepEqual(content.stages.filter(stage => stage.items.length).map(stage => stage.stage),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 18, 22, 25, 28, 32, 35, 40, 45, 50]);
  const economy = new EventEconomy({ content, gems: { gems: new BigNumber(), onChange: () => () => {} }, commit() {} });
  t.after(() => economy.dispose());
  const ring = new Decimal(1);
  economy.transit.collect(0, finalThreshold.minus(ring), ring);
  economy.transit.settleAll();
  assert.equal(economy.model.score.stageCount, 50);
  assert.equal(economy.model.score.stagesReached, 49);
  economy.transit.collect(0, ring, ring);
  economy.transit.settleAll();
  assert.equal(economy.score, finalThreshold.toFixed());
  assert.equal(economy.model.score.stagesReached, 50);
  assert.equal(economy.model.score.nextThreshold, undefined);
});
