import assert from 'node:assert/strict';
import test from 'node:test';
import { LegacyTicketWallet, type LegacyTicketApi, type LegacyTicketOperation } from '../../src/app/LegacyTicketWallet';
import { ticketedRewardedAds } from '../../src/app/TicketedRewardedAds';
import { finishDeletion, stageDeletion } from '../../src/accounts/AccountActions';
import { credentialKey } from '../../src/lte/net/PlayerCredential';
import { accountEpochKey } from '../../src/storage/accountEpoch';
import { analyticsFixture, amount } from './analyticsFixture';

function ledger() {
  let remaining = amount(1000), revision = 0;
  const ops = new Map<string, LegacyTicketOperation['status']>();
  const controls = { offline: false, loseReserve: false, loseSettlement: false };
  const view = () => ({ receiptId: 'receipt', remaining: remaining.toSaveString(), revision });
  const api: LegacyTicketApi = {
    async read() { if (controls.offline) throw Error('offline'); return view(); },
    async reserve(_, id) {
      if (controls.offline) throw Error('offline');
      if (!ops.has(id)) {
        ops.set(id, remaining.compareToNumber(1) < 0 ? 'exhausted' : 'reserved');
        if (ops.get(id) === 'reserved') remaining.sub(1).round();
        revision++;
      }
      if (controls.loseReserve) throw Error('lost response');
      return { ...view(), status: ops.get(id)! };
    },
    async settle(_, id, committed) {
      if (controls.loseSettlement) throw Error('lost settlement');
      if (ops.get(id) === 'reserved' || !ops.has(id)) {
        if (!committed && ops.get(id) === 'reserved') remaining.add(1).round();
        ops.set(id, committed ? 'committed' : 'refunded');
        revision++;
      }
      return { ...view(), status: ops.get(id)! };
    },
  };
  return { api, ops, controls, view };
}

function device(service: LegacyTicketApi) {
  const f = analyticsFixture(undefined, false);
  const storage = { get length() { return f.store.size; }, key(i: number) { return [...f.store.keys()][i] ?? null; }, getItem: (k: string) => f.store.get(k) ?? null, setItem(k: string, v: string) { f.store.set(k, v); },
    removeItem(k: string) { f.store.delete(k); } } as Storage;
  storage.setItem(credentialKey, JSON.stringify({ playerId: 'account' }));
  function connect() {
    const wallet = new LegacyTicketWallet(f.game, storage, service);
    const ads = ticketedRewardedAds(f.game, () => ({ isReady: () => true, show: async () => 'rewarded' }), wallet);
    return { ads, wallet };
  }
  return { f, storage, connect, ...connect() };
}

test('server tickets combine with ordinary tickets and preserve spending across restart, stale backup and a second device', async () => {
  const server = ledger(), a = device(server.api);
  const before = a.f.persisted();
  await a.wallet.refresh();
  a.f.game.data.adTickets.set(1);
  assert.equal(a.ads.ticketBalance?.toIntegerString(), '1001');
  assert.equal(await a.ads.show('income-boost'), 'granted');
  assert.equal(server.ops.size, 0);
  server.controls.loseSettlement = true;
  assert.equal(await a.ads.show('income-boost'), 'granted');
  assert.equal(a.f.persisted().lastLegacyTicketGrant, [...server.ops.keys()][0]);
  server.controls.loseSettlement = false;
  a.storage.setItem('get-them-out:player', JSON.stringify(before));
  a.storage.setItem(accountEpochKey, 'new-epoch');
  a.f.reload(false);
  await a.connect().wallet.refresh();
  assert.deepEqual([...server.ops.values()], ['committed']);
  const b = device(server.api);
  await b.wallet.refresh();
  assert.equal(b.ads.ticketBalance?.toIntegerString(), '999');
  assert.equal(await b.ads.show('income-boost'), 'granted');
  assert.equal(server.view().remaining, '9.98e2');
});

test('lost reservation response refunds on restart and an ineligible placement spends nothing', async () => {
  const server = ledger(), d = device(server.api);
  await d.wallet.refresh();
  server.controls.loseReserve = true;
  assert.equal(await d.ads.show('income-boost'), 'unavailable');
  assert.equal(d.f.game.data.incomeBoostUntil, 0);
  assert.equal(await d.ads.show('income-boost'), 'rewarded');
  server.controls.loseReserve = false;
  d.f.reload(false);
  const { wallet, ads } = d.connect();
  await wallet.refresh();
  assert.equal(ads.ticketBalance?.toIntegerString(), '1000');
  assert.equal(await ads.show('away-earnings'), 'unavailable');
  assert.equal(await ads.show('event-blue-cash', 'missing-event'), 'unavailable');
  assert.equal(ads.ticketBalance?.toIntegerString(), '1000');
  assert.deepEqual([...server.ops.values()], ['refunded','refunded','refunded']);
});

test('account deletion clears the retired identity journal and a restored purchase keeps its server debit', async () => {
  const server = ledger(), d = device(server.api);
  await d.wallet.refresh();
  server.controls.loseSettlement = true;
  assert.equal(await d.ads.show('income-boost'), 'granted');
  assert.ok(stageDeletion(d.storage, 'account'));
  assert.ok(finishDeletion(d.storage));
  assert.equal([...d.f.store.keys()].some(k => k.includes('legacy-ticket-spend:account:')), false);
  assert.equal(d.storage.getItem(credentialKey), null);
  await assert.rejects(d.wallet.refresh(), /account has changed/);
  d.storage.setItem(credentialKey, JSON.stringify({ playerId: 'new-guest' }));
  server.controls.loseSettlement = false;
  d.f.reload(false);
  const linked = d.connect();
  await linked.wallet.refresh();
  assert.equal(linked.ads.ticketBalance?.toIntegerString(), '999');
});

test('a crash between saving the campaign reward and recording settlement resolves from its durable receipt', async () => {
  const server = ledger(), d = device(server.api);
  await d.wallet.refresh();
  const original = d.storage.setItem.bind(d.storage);
  d.storage.setItem = (key, value) => {
    if (key.includes('legacy-ticket-spend:') && JSON.parse(value).phase === 'committed') throw Error('interrupted');
    original(key, value);
  };
  assert.equal(await d.ads.show('income-boost'), 'unavailable');
  const until = d.f.persisted().incomeBoostUntil;
  assert.ok(until);
  d.storage.setItem = original;
  d.f.reload(false);
  const restarted = d.connect();
  await restarted.wallet.refresh();
  assert.deepEqual([...server.ops.values()], ['committed']);
  assert.equal(restarted.ads.ticketBalance?.toIntegerString(), '999');
  assert.equal(d.f.game.data.incomeBoostUntil, until);
});
