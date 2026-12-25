import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levelForCity, levels, preCampaignLevels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { upgradeRow } from '../../src/ui/GeneralUpgradesDialog';

test('the native shop clips each station at its own rank cap and retains every saved purchase id', () => {
  const expectedStationCounts = [1, 2, 3, 6, 6, 6, 9];
  levels.forEach((level, i) => {
    const ids = new Set(level.upgrades.map(u => u.id));
    assert.equal(ids.size, level.upgrades.length);
    const restorable = new Set([...ids, ...(level.retiredUpgrades ?? []).map(u => u.id)]);
    for (const previous of preCampaignLevels[i].upgrades) assert(restorable.has(previous.id), previous.id);
    for (const station of level.stations) {
      assert.equal(level.upgrades.filter(u => u.station === station.id && !u.arrivalParty).length, expectedStationCounts[i]);
    }
  });
});

test('every city-one venue opens on the cheapest real entry and historic plaza/tips still restore', () => {
  for (const [i, def] of levels.entries()) {
    const run = new LevelRun(def);
    const first = run.nextUpgrades(1)[0];
    assert.equal(first.id, def.upgrades[0].id);
    if (i === 5) assert.equal(first.crew, 1);
    else assert.equal(first.customers, 1);
    assert(run.buyUpgrade(first.id));
    if (!i) continue;
    const saved = run.snapshot();
    saved.upgrades = ['plaza-1', 'tip-1'];
    const existing = new LevelRun(def, saved);
    assert.equal(existing.flingPay, 1.5);
    assert.equal(existing.crowdSeconds, def.crowdSeconds * 1.25);
    assert.deepEqual(existing.snapshot().upgrades, saved.upgrades);
    assert(!def.upgrades.some(u => u.crowd || u.fling));
  }
});

test('the last outlet uses exact shop prices, one Overdrive and all six native value multipliers', () => {
  const final = levels[6].upgrades;
  const values = final.filter(u => u.station === 'j' && u.value).map(u => u.value);
  assert.deepEqual(values, [3, 5, 10, 20, 50, 500]);
  assert.deepEqual(final.filter(u => !u.station && u.value).map(u => u.value), [10]);
  const late = final.find(u => u.id === 'j-profit-6')!;
  assert(late.price instanceof BigNumber);
  assert.equal(late.price.toSaveString(), '1.5390625e33');
  const scaled = levelForCity(6, 23).upgrades.find(u => u.id === late.id)!;
  assert(scaled.price instanceof BigNumber);
  assert.equal(scaled.price.toSaveString(), '6.15625e33');
});

test('native cook increases add and shorten each trip once, including after reload', () => {
  const run = new LevelRun(levels[6]), station = 9;
  run.upgradeStation(station);
  const initial = run.referenceSalesPerSecond(station), interval = run.outingSeconds(station);
  const prep = levels[6].upgrades.find(u => u.id === 'j-prep-3')!;
  const preview = upgradeRow(prep, levels[6].stations, levels[6], run);
  assert.equal(preview.detail, 'Base trip speed +200%');
  assert.equal(preview.badge, 'tag-time');
  assert(run.buyUpgrade(prep.id));
  assert.equal(run.outingSeconds(station), interval / 3);
  assert.equal(run.referenceSalesPerSecond(station), 3 * initial);
  assert(run.buyUpgrade('j-walkers-2-2'));
  assert(run.buyUpgrade('j-walkers-2-0'));
  assert.equal(run.referenceSalesPerSecond(station), 6 * initial);
  assert.equal(run.outingSeconds(station), interval / 6);
  const reverse = new LevelRun(levels[6]);
  reverse.upgradeStation(station);
  assert(reverse.buyUpgrade('j-walkers-2-0'));
  assert.equal(reverse.outingSeconds(station), interval / 2);
  assert(reverse.buyUpgrade('j-walkers-2-2'));
  assert.deepEqual(upgradeRow(prep, levels[6].stations, levels[6], reverse), preview);
  assert(reverse.buyUpgrade(prep.id));
  assert.equal(reverse.outingSeconds(station), run.outingSeconds(station));
  const restored = new LevelRun(levels[6], run.snapshot());
  assert.equal(restored.referenceSalesPerSecond(station), 6 * initial);
  assert.equal(restored.outingSeconds(station), interval / 6);
});

test('a ballast card shows the same share of the venue weight allowance after another purchase', () => {
  const def = levels[2], run = new LevelRun(def);
  const [first, second] = def.upgrades.filter(row => row.wheelPart?.stat === 'coast');
  const quote = () => upgradeRow(second, def.stations, def, run).detail;
  assert.equal(quote(), 'Weight +20%');
  assert(run.buyUpgrade(first.id));
  assert.equal(quote(), 'Weight +20%');
});

test('native station profit purchases affect only the named route and do not change its load or timetable', () => {
  const def = levels[6], state = new LevelRun(def).snapshot();
  state.stations.fill(def.maxStationLevel);
  const run = new LevelRun(def, state);
  for (const level of levels) assert(level.upgrades.every(row => row.extraWalkerPercent === undefined));
  const upgrade = def.upgrades.find(row => row.station === 'j' && row.value === 500)!;
  const i = def.stations.findIndex(station => station.id === upgrade.station);
  const value = run.referenceIncomeAt(i, def.maxStationLevel, new BigNumber());
  const other = run.referenceIncomeAt(0, def.maxStationLevel, new BigNumber());
  const count = run.outingCount(i), seconds = run.outingSeconds(i);
  assert(run.buyUpgrade(upgrade.id));
  assert.equal(run.outingCount(i), count);
  assert.equal(run.outingSeconds(i), seconds);
  assert.equal(run.referenceIncomeAt(i, def.maxStationLevel, new BigNumber()).compareTo(value.mul(500)), 0);
  assert.equal(run.referenceIncomeAt(0, def.maxStationLevel, new BigNumber()).compareTo(other), 0);
});

test('Food Truck exposes all 23 recovered perks, including shared customers and crew', () => {
  const def = levels[2], run = new LevelRun(def);
  const ordered = [...def.upgrades].sort((a, b) => run.upgradePrice(a.id).compareTo(run.upgradePrice(b.id)));
  assert.deepEqual(ordered.map(u => run.upgradePrice(u.id).toIntegerString()),
    ['13','18','300','1000','1500','2200','25000','30000','35000','50000','50000',
     '500000','800000','800000','1000000','1500000','2000000','2500000','4000000','15000000','40000000','75000000','2000000000']);
  assert.equal(ordered.filter(u => u.customers).length, 6);
  assert.equal(ordered.filter(u => u.crew).length, 5);
  assert.equal(ordered.filter(u => u.walkSpeedIncrease).length, 2);
  assert.equal(ordered.filter(u => u.value === 3).length, 3);
  assert.equal(ordered.filter(u => u.cookSpeedIncrease).length, 6);
  assert.equal(ordered.filter(u => u.value === 5).length, 1);
  assert(run.buyUpgrade('commuter-pairs'));
  assert(run.buyUpgrade('motor-tune-up'));
  while (run.stationLevels[0] < 9) run.upgradeStation(0);
  assert.equal(run.referenceSalesPerSecond(0), 1 / 5);
  run.upgradeStation(0);
  assert.equal(run.referenceSalesPerSecond(0), 2 / 5);
  run.upgradeStation(1);
  assert.equal(run.referenceSalesPerSecond(0), 2 / 5);
  assert.equal(run.referenceSalesPerSecond(1), 1 / 10);
  assert(run.buyUpgrade('crew-2'));
  assert(run.buyUpgrade('commuter-groups'));
  assert.equal(run.referenceSalesPerSecond(0), 2 / 5);
  assert.equal(run.referenceSalesPerSecond(1), 1 / 10);
  assert(run.buyUpgrade('walk-1'));
  assert(run.buyUpgrade('walk-2'));
  assert.equal(run.walkSpeed, 1.5);
  const saved = run.snapshot();
  saved.upgrades.push('walk-3');
  const restored = new LevelRun(def, saved);
  assert.equal(restored.walkSpeed, 1.5 * 1.15);
  assert.equal(restored.motorMultiplier, run.motorMultiplier);
  for (const row of ordered) assert.ok(upgradeRow(row, def.stations, def).detail);
});

test('every Overdrive shows the source profit multiplier and uses the exclusive icon', () => {
  for (let city = 1; city <= 60; city++) for (const i of levels.keys()) {
    const def = levelForCity(i, city);
    for (const upgrade of def.upgrades.filter(row => row.value !== undefined)) {
      const text = upgradeRow(upgrade, def.stations, def);
      if (upgrade.station) {
        assert.equal(text.detail, 'Profit x' + upgrade.value);
        assert.notEqual(text.icon, 'upgrade-overdrive');
      } else {
        assert.deepEqual(text, { title: 'Overdrive', detail: 'All profit x' + upgrade.value, icon: 'upgrade-overdrive' });
      }
    }
  }
});
