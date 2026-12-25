import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import level1 from '../../src/game/data/levels/level-1.json';
import level2 from '../../src/game/data/levels/level-2.json';
import level3 from '../../src/game/data/levels/level-3.json';
import level4 from '../../src/game/data/levels/level-4.json';
import level5 from '../../src/game/data/levels/level-5.json';
import level6 from '../../src/game/data/levels/level-6.json';
import level7 from '../../src/game/data/levels/level-7.json';
import { levels, preCampaignLevels } from '../../src/game/economy/Balance';
import { finalGroupSize, readLevel, walkerCrowd } from '../../src/game/economy/LevelDef';
import { doorUpgradeIds } from '../../src/game/economy/types';

// A level file as it comes off disk, before anything is known about it.
type Raw = Record<string, any>;

/** Breaks a copy of level 3 and expects the error to name the file and the field. */
function refuses(change: (level: Raw) => void, field: string) {
  const level: Raw = structuredClone(level3);
  change(level);
  assert.throws(() => readLevel(level, 'broken.json'), (error: Error) => {
    assert(error.message.startsWith(`broken.json: ${field} `), `"${error.message}" does not name ${field}`);
    return true;
  });
}

test('the authored templates preserve legacy prices and the campaign reuses their layouts in play order', () => {
  const files = [level1, level2, level3, level4, level5, level6, level7];
  const parsed = files.map((file, i) => readLevel(file, `level-${i + 1}.json`));
  // Restore the file representation of currency before comparing every authored field.
  const serialized = JSON.stringify(parsed, (_, value) => value instanceof BigNumber ? value.toSaveString() : value);
  assert.deepEqual(JSON.parse(serialized), files);
  assert.deepEqual(preCampaignLevels, parsed);
  for (const [i, level] of levels.entries()) {
    assert.deepEqual(level.campaign, { levelIndex: i, displayedCity: 1 });
    assert.equal(level.layoutId, parsed[i].layoutId);
    assert.deepEqual(level.stations.map(s => s.id), parsed[i].stations.map(s => s.id));
    assert.ok(level.finishPrice instanceof BigNumber);
    assert.ok(level.upgrades.every(upgrade => upgrade.price instanceof BigNumber));
    assert.ok(doorUpgradeIds.every(id => level.door[id].every(price => price instanceof BigNumber)));
  }
  assert.deepEqual(levels.map(level => level.stations.length), [1,2,3,4,5,7,10]);
  assert.deepEqual(levels.map(level => level.maxStationLevel), [25,50,75,150,150,150,250]);
});

test('a missing or non-finite number is refused', () => {
  refuses(level => delete level.maxStationLevel, 'maxStationLevel');
  refuses(level => level.maxStationLevel = 74.5, 'maxStationLevel');
  refuses(level => level.outingScale = { throughRank: 75, initial: .3, final: .8 }, 'outingScale.throughRank');
  refuses(level => level.outingScale = { throughRank: 60, initial: .8, final: .3 }, 'outingScale.final');
  refuses(level => level.crowdSeconds = NaN, 'crowdSeconds');
  refuses(level => delete level.crowdTarget, 'crowdTarget');
  refuses(level => level.crowdTarget = Infinity, 'crowdTarget');
  refuses(level => level.finishPrice = Infinity, 'finishPrice');
  refuses(level => delete level.stations[1].firstCost, 'stations[1].firstCost');
  refuses(level => level.stations[2].value = '3200', 'stations[2].value');
  refuses(level => level.stations[0].interval = 0, 'stations[0].interval');
  refuses(level => level.upgrades[3].price = null, 'upgrades[3].price');
  refuses(level => level.upgrades[0].crowd = -2, 'upgrades[0].crowd');
  refuses(level => level.door.motor[2] = undefined, 'door.motor[2]');
});

test('a missing part is refused', () => {
  refuses(level => delete level.id, 'id');
  refuses(level => level.stations = [], 'stations');
  refuses(level => delete level.upgrades, 'upgrades');
  refuses(level => delete level.door, 'door');
  refuses(level => delete level.door.flywheel, 'door.flywheel');
  refuses(level => level.stations[1] = 'b', 'stations[1]');
  assert.throws(() => readLevel(null, 'empty.json'), /^Error: empty\.json: level /);
});

test('duplicate ids are refused', () => {
  refuses(level => level.stations[2].id = 'a', 'stations[2].id');
  refuses(level => level.upgrades[4].id = level.upgrades[1].id, 'upgrades[4].id');
});

test('star levels must ascend and stay within the max station level', () => {
  refuses(level => level.starLevels[1] = level.starLevels[0], 'starLevels[1]');
  refuses(level => level.maxStationLevel = 60, 'starLevels[3]');
  refuses(level => level.starLevels[0] = 2.5, 'starLevels[0]');
});

test('each station needs one star for each star level', () => {
  refuses(level => level.stations[1].stars.pop(), 'stations[1].stars');
  refuses(level => level.stations[0].stars.push('walkers'), 'stations[0].stars');
  refuses(level => level.stations[2].stars[1] = 'gems', 'stations[2].stars[1]');
  // The old name for a walkers star.
  refuses(level => level.stations[2].stars[0] = 'people', 'stations[2].stars[0]');
});

test('an upgrade needs exactly one effect', () => {
  refuses(level => delete level.upgrades[0].crowd, 'upgrades[0]');
  refuses(level => level.upgrades[0].value = 2, 'upgrades[0]');
  refuses(level => level.upgrades[2].walkers = 2, 'upgrades[2]');
});

test('a crowd target is at least the crowd the walkers make at one person each, and the error names that crowd', () => {
  // Walkers per second with every station at max level and every walker upgrade bought, held for crowdSeconds.
  assert.ok(Math.abs(walkerCrowd(readLevel(level1, 'level-1.json')) - 12 * 33 / (1.67 * .8)) < 1e-8);
  // Include every purchased plaza expansion when measuring the end-of-level crowd.
  assert.equal(walkerCrowd(readLevel(level2, 'level-2.json')), 550.78125);
  assert.equal(walkerCrowd(readLevel(level3, 'level-3.json')), 832.03125);

  const target = (crowdTarget: number) => readLevel({ ...structuredClone(level3), crowdTarget }, 'crowd.json');
  assert.throws(() => target(832.03), /^Error: crowd\.json: crowdTarget must be at least 832\.03125, /);
  assert.throws(() => target(1), /^Error: crowd\.json: crowdTarget must be at least 832\.03125, /);
  // At the limit a walker is one person. Above it the final group grows in proportion.
  assert.equal(finalGroupSize(target(832.03125)), 1);
  assert.equal(finalGroupSize(target(1664.0625)), 2);
  assert.equal(finalGroupSize(readLevel({ ...structuredClone(level2), crowdTarget: 550.78125 }, 'crowd.json')), 1);

  // An upgrade that sends more walkers raises the limit: three times the walkers from every station.
  const busier: Raw = { ...structuredClone(level3), crowdTarget: 832.03125 };
  busier.upgrades.push({ id: 'all-walkers', price: 5, walkers: 3 });
  assert.throws(() => readLevel(busier, 'busier.json'), /^Error: busier\.json: crowdTarget must be at least 2496\.09375, /);
});

test('an upgrade may only name a station of its level', () => {
  refuses(level => level.upgrades[0].station = 'z', 'upgrades[0].station');
  refuses(level => level.upgrades[2].station = 'a', 'upgrades[2].station');
});

test('door price lists must ascend and stay within what the door can do', () => {
  refuses(level => level.door.gear[1] = level.door.gear[0], 'door.gear[1]');
  refuses(level => level.door.size = [4, 3], 'door.size[1]');
  // The door's limits, written out and not read from the code under test.
  const limits = { gear: 9, flywheel: 5, motor: 9, size: 12, blade: 5 };
  for (const id of doorUpgradeIds) {
    const prices = (length: number) => Array.from({ length }, (_, k) => k + 1);
    refuses(level => level.door[id] = prices(limits[id] + 1), `door.${id}`);
    const full: Raw = structuredClone(level3);
    full.door[id] = prices(limits[id]);
    assert.equal(readLevel(full, 'full.json').door[id].length, limits[id]);
  }
});
