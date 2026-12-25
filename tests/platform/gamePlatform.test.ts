import assert from 'node:assert/strict';
import test from 'node:test';
import { balance } from '../../src/game/UpgradeCatalog';
import { amount, analyticsFixture, plain, ringsText } from '../game/analyticsFixture';
import { StoreBilling } from '../../src/platform/billing/StoreBilling';
import type { StoreAdapter, StorePurchase } from '../../src/platform/billing/StoreAdapter';
import { AcquisitionEvents } from '../../src/platform/attribution/AcquisitionEvents';
import { noopAttribution } from '../../src/platform/attribution/AttributionPort';

test('a recovered away grant commits rings and receipt together, even if the first write fails', () => {
  const f = analyticsFixture({ rings: ringsText(4) });
  f.controls.failingSave = true;
  const grant = () => f.game.grantAwayAd('ad-1', amount(8));
  assert.throws(grant); assert.equal(plain(f.game.wallet.rings), 4);
  f.controls.failingSave = false;
  assert.equal(grant(), true); assert.equal(grant(), true); assert.equal(plain(f.game.wallet.rings), 12);
  assert.equal(f.persisted().lastAdGrant, 'ad-1');
  f.game.destroy();
});

test('a rewarded income boost adds time once per receipt across save retries and relaunch', () => {
  const activeUntil = Date.now() + 60_000;
  const f = analyticsFixture({ incomeBoostUntil: activeUntil });
  f.controls.failingSave = true;
  assert.throws(() => f.game.grantIncomeBoostAd('first'));
  assert.equal(f.game.data.incomeBoostUntil, activeUntil);
  f.controls.failingSave = false;
  assert.ok(f.game.grantIncomeBoostAd('first'));
  f.game.destroy(); f.reload();
  assert.ok(f.game.grantIncomeBoostAd('first'));
  assert.equal(f.persisted().incomeBoostUntil, activeUntil + balance.incomeBoostSeconds * 1000);
  assert.ok(f.game.grantIncomeBoostAd('second'));
  assert.equal(f.persisted().incomeBoostUntil, activeUntil + balance.incomeBoostSeconds * 2000);
  f.game.destroy();
});

test('reward recovery and repeated launches preserve Repopulation UA thresholds', () => {
  const records = new Map<string, string>(), events = new Map<string, string>();
  const storage = { getItem: (k: string) => records.get(k) ?? null, setItem: (k: string, v: string) => records.set(k, v) } as Storage;
  let full = true;
  const eventsFor = () => new AcquisitionEvents('player', { ...noopAttribution, enqueueEvent(id, event) {
    if (event === 'rv_5' && full) return false;
    events.set(id, event); return true;
  } }, storage);
  for (let n = 1; n < 5; n++) assert.ok(eventsFor().reward(String(n), 'away_earnings'));
  assert.equal(eventsFor().reward('5', 'away_earnings'), false);
  full = false;
  for (let n = 5; n <= 10; n++) {
    assert.ok(eventsFor().reward(String(n), 'away_earnings')); assert.ok(eventsFor().reward(String(n), 'away_earnings'));
  }
  assert.deepEqual([...events.values()].filter(name => /^rv_\d+$/.test(name)), ['rv_5', 'rv_10']);
  eventsFor().levelReached(4, 'stage_4'); eventsFor().levelReached(3, 'stage_3');
  assert.deepEqual([...events.values()].filter(e => e.startsWith('prog')), ['progress', 'prog2', 'prog3', 'prog4']);
});

test('billing retries verification before granting, persists attribution before finishing, and ignores foreign/pending receipts', async () => {
  const purchase: StorePurchase = { platform: 'android', productId: 'fixture', accountToken: 'user', pending: false,
    proof: 'proof', receipt: 'receipt', orderId: 'order' };
  const calls: string[] = [];
  const store = { products: async () => [], unfinished: async () => [{ ...purchase, accountToken: 'other' }, { ...purchase, pending: true }, purchase],
    finish: async () => { calls.push('finish'); } } as unknown as StoreAdapter;
  let offline = true, captured = false;
  const service = new StoreBilling(store, { async validate() {
    calls.push('verify'); if (offline) throw Error('offline'); return { transactionId: 'verified', test: false };
  } }, 'user', { ...noopAttribution, async logPurchase() { calls.push('capture'); return captured; } }, [
    { productId: 'fixture', consumable: true, async grant(id) { calls.push(id); return { firstPayment: true }; } },
  ]);
  await assert.rejects(service.recover()); assert.deepEqual(calls.splice(0), ['verify']);
  offline = false; await assert.rejects(service.recover()); assert.deepEqual(calls.splice(0), ['verify', 'verified', 'capture']);
  captured = true; await service.recover(); assert.deepEqual(calls, ['verify', 'verified', 'capture', 'finish']);
});
