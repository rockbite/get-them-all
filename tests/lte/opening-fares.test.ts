import assert from 'node:assert/strict';
import test from 'node:test';
import currentGodzilla from '../../backend/lte/balances/tpb-b3/2/balance.json';
import earlierGodzilla from '../../backend/lte/balances/tpb-b2/2/balance.json';
import godzilla from '../../backend/lte/skins/godzilla-evacuation/15/skin.json';
import flashFreeze from '../../backend/lte/skins/flash-freeze/2/skin.json';
import { BigNumber } from '../../src/game-data/BigNumber';
import { readSkin } from '../../src/lte/content/readSkin';
import type { EventContent } from '../../src/lte/content/types';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { Decimal, toGame } from '../../src/lte/economy/EventAmounts';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime';

for (const [raw, metroFares] of [
  [currentGodzilla, ['1', '3', '5', '5', '7']],
  [earlierGodzilla, ['2', '5', '8', '8', '10']],
] as const) {
  test(raw.id + ' Godzilla opening pays the displayed fares with campaign-sized loads', () => {
    const balance = loadLteBalance(raw);
    const stations = balance.businesses.filter(b => balance.season.activeBusinessIds.includes(b.active.id))
      .sort((a, b) => a.visualSlot - b.visualSlot)
      .map(b => ({ slot: b.visualSlot, businessId: b.id, stationId: '', type: '' }));
    const content = { balance, skin: readSkin(godzilla), venue: { layoutId: 'ferry-terminal', stations },
      managers: new Map(), stages: [] } as unknown as EventContent;
    let profit = 1;
    const deps = { commit() {}, profitMultiplier: () => profit, gems: { gems: new BigNumber(), onChange: () => () => {} } };
    const event = new EventEconomy({ ...deps, content });
    const standard = new EventEconomy({ ...deps, content: { ...content, skin: readSkin(flashFreeze) } });
    event.runtime.setCash('1e200');
    for (const [slot, {businessId: id}] of stations.entries()) {
      let previousFare = new BigNumber();
      for (let level = 1; level <= 5; level++) {
        assert.equal(event.buyStation(id, 1)?.level, level);
        standard.runtime.setBusinessLevel(id, level);
        const row = event.model.stations[slot];
        const base = standard.runtime.getBusinessStats(id).payout;
        const payout = event.runtime.getBusinessStats(id).payout;
        assert.equal(row.walkers, standard.walkers(slot));
        if (level === 2) assert.ok(payout.eq(base.times(16).div(15)));
        else if (level === 3) {
          const ceiling = base.times(4 * row.walkers).div(3 * row.nextWalkers);
          assert.ok(payout.eq(Decimal.minimum(base.times(6).div(5), ceiling)));
        } else assert.ok(payout.eq(base));
        assert.ok(row.ringsPerWalker.compareTo(previousFare) >= 0);
        previousFare.set(row.ringsPerWalker);
        if (slot === 0) assert.equal(row.ringsPerWalker.toIntegerString(), metroFares[level - 1]);

        // Unlock already supplied the first collection. Later levels need a complete trip.
        if (level > 1) {
          event.advanceLive(row.cycleSeconds);
        }
        const before = event.runtime.lifetimeCashEarned;
        assert.ok(event.sendManualTrip(slot));
        const first = event.transit.admit(slot, 1, new BigNumber());
        assert.equal(first.compareTo(row.ringsPerWalker), 0);
        event.transit.admit(slot, row.walkers - 1, new BigNumber());
        event.transit.flush();
        assert.ok(event.runtime.lifetimeCashEarned.minus(before).eq(payout));
      }
    }
    const metro = stations[0].businessId;
    event.runtime.setBusinessLevel(metro, 3);
    profit = 2;
    const doubled = event.runtime.getBusinessStats(metro).payout;
    assert.equal(event.model.stations[0].quote.compareTo(toGame(doubled, new BigNumber())), 0);
    profit = 1;
    assert.ok(doubled.minus(event.runtime.getBusinessStats(metro).payout.times(2)).abs().lte('1e-24'));
    event.dispose();
    standard.dispose();
  });
}
