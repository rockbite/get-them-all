import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { RescueSave, RESCUE_SAVE_KEY } from '../../src/storage/RescueSave';
import { rescueTicketIntervalMs } from '../../src/storage/rescueTickets';

function fixture() {
  const values = new Map<string, string>();
  const state = { now: 1_000_000, fail: false, writes: 0 };
  const storage: Storage = {
    get length() { return values.size; }, key: i => [...values.keys()][i] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem(key, value) { if (state.fail) throw Error('quota'); state.writes++; values.set(key, value); },
    removeItem: key => { values.delete(key); }, clear: () => values.clear(),
  };
  const clock = () => state.now;
  const save = new RescueSave(storage, clock);
  return { save, state, storage, reload: () => new RescueSave(storage, clock) };
}

test('every accepted entry spends one durable ticket, including replays, and zero blocks entry', () => {
  const { save, storage, state, reload } = fixture();
  assert.equal(save.tickets.toSaveString(), '5e0');
  assert.equal(state.writes, 0);
  assert.equal(save.consumeRescueTicket(2), false, 'locked puzzles cost nothing');
  assert.throws(() => save.consumeRescueTicket(999));
  for (let remaining = 4; remaining >= 0; remaining--) {
    assert.equal(save.consumeRescueTicket(1), true);
    assert.equal(save.tickets.compareTo(new BigNumber(String(remaining))), 0);
    assert.equal(reload().tickets.toSaveString(), save.tickets.toSaveString());
  }
  assert.equal(state.writes, 5);
  const before = storage.getItem(RESCUE_SAVE_KEY);
  assert.equal(save.consumeRescueTicket(1), false);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), before);
  assert.equal(save.ticketSeconds(), rescueTicketIntervalMs / 1000);
  save.settle(1, new BigNumber('12'), true);
  assert.equal(save.tickets.toSaveString(), '0', 'success does not refund the entry cost');
  assert.equal(save.consumeRescueTicket(1), false, 'completed replays also require a ticket');
});

test('regeneration keeps its cadence across spending, reloads, and offline intervals, capped at five', () => {
  const f = fixture(), interval = rescueTicketIntervalMs;
  f.save.consumeRescueTicket(1);
  f.state.now += interval / 2;
  f.save.consumeRescueTicket(1);
  assert.equal(f.save.ticketSeconds(), interval / 2000, 'spending below cap does not reset the timer');
  let save = f.reload();
  f.state.now += interval / 2 - 1;
  const writes = f.state.writes;
  save.refreshTickets();
  assert.equal(f.state.writes, writes);
  assert.equal(save.ticketSeconds(), 1);
  f.state.now++;
  save.refreshTickets();
  assert.equal(save.tickets.toSaveString(), '4e0');
  assert.equal(save.ticketSeconds(), interval / 1000);
  f.state.now += interval * 100;
  save = f.reload(); save.refreshTickets();
  assert.equal(save.tickets.toSaveString(), '5e0');
  assert.equal(save.ticketSeconds(), 0);
  f.state.now += interval;
  save.consumeRescueTicket(1);
  assert.equal(save.ticketSeconds(), interval / 1000, 'time at the cap is not banked');
});

test('entry combines due regeneration and debit in one write without requiring a prior UI refresh', () => {
  const f = fixture();
  for (let i = 0; i < 5; i++) f.save.consumeRescueTicket(1);
  const writes = f.state.writes;
  f.state.now += rescueTicketIntervalMs;
  assert.equal(f.save.consumeRescueTicket(1), true);
  assert.equal(f.state.writes, writes + 1);
  assert.equal(f.save.tickets.toSaveString(), '0');
  assert.equal(f.save.ticketSeconds(), rescueTicketIntervalMs / 1000);
});

test('failed entry and refill writes preserve the wallet, timer, revision and pooled scratch ownership', () => {
  const f = fixture(), used = BigNumber.poolStats().used;
  f.save.consumeRescueTicket(1);
  const raw = f.storage.getItem(RESCUE_SAVE_KEY), revision = f.save.revision;
  f.state.fail = true;
  assert.throws(() => f.save.consumeRescueTicket(1), /quota/);
  assert.equal(f.save.tickets.toSaveString(), '4e0');
  f.state.now += rescueTicketIntervalMs;
  assert.throws(() => f.save.refreshTickets(), /quota/);
  assert.throws(() => f.save.consumeRescueTicket(1), /quota/);
  assert.equal(f.storage.getItem(RESCUE_SAVE_KEY), raw);
  assert.equal(f.save.revision, revision);
  assert.equal(BigNumber.poolStats().used, used);
  f.state.fail = false;
  f.save.refreshTickets();
  assert.equal(f.save.tickets.toSaveString(), '5e0');
});

test('older saves gain tickets without changing gems, puzzle bests, tutorials, park or legacy train data', () => {
  const f = fixture();
  f.save.setProfileName('Captain');
  f.save.settle(1, new BigNumber('12'), true);
  f.save.recordRescueIntro();
  f.save.beginBuildQuest(1);
  const saved = JSON.parse(f.storage.getItem(RESCUE_SAVE_KEY)!);
  delete saved.data.tickets;
  const old = JSON.stringify(saved);
  f.storage.setItem(RESCUE_SAVE_KEY, old);
  const save = f.reload();
  assert.equal(f.storage.getItem(RESCUE_SAVE_KEY), old, 'loading does not rewrite progress');
  assert.equal(save.tickets.toSaveString(), '5e0');
  save.consumeRescueTicket(1);
  const migrated = JSON.parse(f.storage.getItem(RESCUE_SAVE_KEY)!).data;
  delete migrated.tickets;
  assert.deepEqual(migrated, saved.data);
});

test('malformed ticket balances and inconsistent timers are rejected without erasing saves', () => {
  const f = fixture();
  f.save.setProfileName('Captain');
  const valid = JSON.parse(f.storage.getItem(RESCUE_SAVE_KEY)!);
  for (const tickets of [null, [], { amount: '5', nextAtMs: 0 }, { amount: '-1e0', nextAtMs: 1 },
    { amount: '1.5e0', nextAtMs: 1 }, { amount: '6e0', nextAtMs: 0 }, { amount: '0', nextAtMs: 0 },
    { amount: '5e0', nextAtMs: 1 }, { amount: '4e0', nextAtMs: -1 }, { amount: '4e0', nextAtMs: 1.5 }]) {
    valid.data.tickets = tickets;
    const raw = JSON.stringify(valid);
    f.storage.setItem(RESCUE_SAVE_KEY, raw);
    assert.throws(f.reload);
    assert.equal(f.storage.getItem(RESCUE_SAVE_KEY), raw);
  }
});

test('stale windows, reset sessions and clock rollback cannot duplicate ticket grants or spending', () => {
  const f = fixture(), stale = f.reload();
  f.save.consumeRescueTicket(1);
  assert.throws(() => stale.consumeRescueTicket(1), /another window/);
  f.state.now += rescueTicketIntervalMs;
  f.save.refreshTickets();
  f.save.consumeRescueTicket(1);
  f.state.now -= rescueTicketIntervalMs;
  f.save.refreshTickets();
  assert.equal(f.save.tickets.toSaveString(), '4e0');
  assert.equal(f.save.ticketSeconds(), rescueTicketIntervalMs / 1000);
  const beforeReset = f.reload();
  f.save.reset();
  assert.equal(f.save.tickets.toSaveString(), '5e0');
  assert.equal(f.save.ticketSeconds(), 0);
  assert.throws(() => beforeReset.consumeRescueTicket(1), /account has changed/);
});
