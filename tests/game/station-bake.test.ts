import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levelForCity, levels } from '../../src/game/economy/Balance';
import { WalkerStations } from '../../src/game/stations/WalkerStations';
import { LevelRun } from '../../src/game/economy/LevelRun';

function opened(city: number, venue: number, allShop = false) {
  const def = levelForCity(venue, city), state = new LevelRun(def).snapshot();
  state.stations.fill(def.maxStationLevel);
  if (allShop) state.upgrades = def.upgrades.map(u => u.id);
  return new LevelRun(def, state);
}

test('Jumbo loads follow city demand and stop growing at the peak city', () => {
  for (const [city, walkers, seconds] of [[1, 1148, 50.625], [12, 2785, 360 / 7], [37, 6507, 45], [60, 9930, 112.5], [61, 9930, 50.625], [120, 9930, 112.5]]) {
    const airport = opened(city, 6);
    assert.equal(airport.outingCount(8), walkers);
    // Maxed stations receive the fully developed venue timetable independently of hardware purchases.
    assert.equal(airport.outingSeconds(8), seconds);
    const expected = airport.referenceIncomeAt(8, 250, new BigNumber())
      .mul(airport.outingSeconds(8)).div(airport.outingCount(8)).round();
    assert.equal(airport.stationValue(8).compareTo(expected), 0);
  }
});

test('ordinary ranks spread established batches across purchases in every campaign city', () => {
  for (let city = 1; city <= 61; city++) for (const [v] of levels.entries()) for (const shop of [false, true]) {
    const run = opened(city, v, shop);
    for (const [i] of run.def.stations.entries()) {
      let previous = run.outingCountAt(i, 1);
      for (let rank = 2; rank <= run.def.maxStationLevel; rank++) {
        const load = run.outingCountAt(i, rank);
        assert.ok(load >= previous && load - previous <= Math.max(1, Math.ceil(previous * .2)),
          'City ' + city + ' venue ' + (v + 1) + ' station ' + i + ' rank ' + rank + ' loads ' + previous + '/' + load);
        previous = load;
      }
    }
  }
});

test('sequential and preview quotes preserve whole fares and the campaign income budget', () => {
  for (const city of [1, 23, 60]) for (const [v] of levels.entries()) for (const shop of [false, true]) {
    const run = opened(city, v, shop);
    for (const [i] of run.def.stations.entries()) {
      const fares = [new BigNumber()];
      const ringStep = new BigNumber().set(1);
      if (shop) for (const upgrade of run.def.upgrades) {
        if (!upgrade.station || upgrade.station === run.def.stations[i].id) ringStep.mul(upgrade.value ?? 1);
      }
      let previousLoad = 0;
      for (let r = 1; r <= run.def.maxStationLevel; r++) {
        const load = run.outingCountAt(i, r), prev = fares[r - 1];
        const want = run.stationValueAt(i, r, new BigNumber());
        if (v) {
          const budget = run.referenceIncomeAt(i, r, new BigNumber()).mul(run.outingSeconds(i));
          const payout = new BigNumber().set(want).mul(load);
          const relativeError = new BigNumber().set(payout).div(budget).sub(1).abs();
          // Whole fares round before value upgrades multiply them. At capacity,
          // the cheapest visible rank increase can itself exceed the budget.
          const roundingShare = new BigNumber().set(ringStep).mul(load * .500001).div(budget);
          if (relativeError.compareToNumber(.0500001) > 0 && relativeError.compareTo(roundingShare) > 0) {
            assert.equal(load, run.outingCapacity(i), `city ${city} venue ${v+1}, station ${i+1}, rank ${r}`);
            assert.equal(load, previousLoad);
            assert.equal(want.compareTo(new BigNumber().set(prev).add(ringStep)), 0);
            assert.ok(payout.compareTo(budget) > 0);
          }
        }
        assert.ok(!want.lessThen(prev) && (load > previousLoad || prev.lessThen(want)));
        fares.push(want);
        previousLoad = load;
      }
      const preview = opened(city, v, shop);
      for (let r = run.def.maxStationLevel; r >= 1; r--) {
        const actual = preview.stationValueAt(i, r, new BigNumber());
        // Combining shop multipliers can differ by a single mantissa tick.
        const ratio = actual.div(fares[r]);
        assert.ok(ratio.compareToNumber(.99999999) >= 0 && ratio.compareToNumber(1.00000001) <= 0);
      }
    }
  }
});

test('Ambulance Bay keeps the opening batches and fares before the other two routes open', () => {
  const run = new LevelRun(levelForCity(2, 1));
  for (const [rank, walkers, rings] of [[1,6,1], [5,10,1], [9,14,1], [10,14,5], [16,20,5], [20,23,6], [25,25,16]]) {
    const quote = run.stationQuoteAt(0, rank);
    assert.equal(quote.walkers, walkers);
    assert.equal(quote.ringsPerWalker.compareToNumber(rings), 0);
    assert.equal(quote.seconds, 5);
  }
});

test('the late-city bus keeps its earned fare without overpaying a growing load', () => {
  const run = opened(60, 1);
  const quote = run.stationQuoteAt(1, 9);
  assert.equal(quote.walkers, 21);
  assert.equal(quote.ringsPerWalker.compareToNumber(7), 0);
  const target = run.referenceIncomeAt(1, 9, new BigNumber()).mul(quote.seconds);
  const difference = quote.ringsPerWalker.mul(quote.walkers).sub(target).abs();
  assert.ok(difference.compareToNumber(2) < 0);
});

test('Yerevan Ambulance Bay keeps its authored load across unlocks, pace purchases and doubled trips', () => {
  const def = levelForCity(2, 1), state = new LevelRun(def).snapshot();
  state.stations[0] = 75;
  const run = new LevelRun(def, state);
  const before = run.stationQuoteAt(0, 75);
  assert.deepEqual([before.walkers, before.seconds, run.liveWalkerLimit], [150, 5, 100]);
  run.effects.replaceSources([{ doubleGroup: 1 }]);
  run.refreshEffects();
  assert.equal(run.liveWalkerLimit, 100);
  assert.equal(run.walkersPerSecond(0), 150 / 5);
  assert.equal(run.stationValue(0).compareTo(before.ringsPerWalker.mul(2)), 0);
  const stations = new WalkerStations(run);
  stations.tick(5, () => 0, () => 0);
  assert.equal(stations.readyAt(0), 150);
  const price = run.stationValue(0).toSaveString();
  assert.ok(run.upgradeStation(1));
  for (const id of ['walk-1', 'walk-2']) {
    assert.ok(run.buyUpgrade(id));
    assert.equal(run.outingCount(0), 150);
    assert.equal(run.stationValue(0).toSaveString(), price);
  }
  assert.equal(run.liveWalkerLimit, 2697);
  const restored = new LevelRun(def, run.snapshot(), run.effects);
  assert.equal(restored.outingCount(0), 150);
  assert.equal(restored.stationValue(0).toSaveString(), price);
});
