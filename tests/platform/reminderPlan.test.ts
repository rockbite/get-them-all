import test from 'node:test';
import assert from 'node:assert/strict';
import { reminderPlan } from '../../src/platform/notifications/reminderPlan';
import { GameNotifications, type ReminderDelivery } from '../../src/platform/notifications/GameNotifications';

const hour = 3600000;
test('quiet hours, event expiry, rolling cooldown and spacing apply before selecting reminders', () => {
  const now = +new Date(2026, 10, 28, 20, 45);
  const morning = +new Date(2026, 10, 29, 9);
  const candidates = {
    visit: { id: 'occ-1000', crateAt: now + hour, ends: morning, questReady: true },
    event: { id: 'occ-1001', starts: morning, ends: morning + hour },
    earningsIn: 3 * hour,
  };
  assert.deepEqual(
    reminderPlan(now, candidates).map((x) => [x.kind, x.at]),
    [['event', morning]]
  );
  const afterRecentSend = reminderPlan(now, candidates, now - hour);
  assert.deepEqual(afterRecentSend, []);
  const campaign = reminderPlan(now, { earningsIn: 3 * hour }, now - hour);
  assert.equal(campaign[0].kind, 'earnings');
  assert.ok(campaign[0].at >= now + 23 * hour);
  assert.deepEqual(
    reminderPlan(now, {}).map((x) => x.kind),
    []
  );
});

test('first offer, denial, manual enable, settings return and opt-out survive recreation', async () => {
  const kv = new Map<string, string>();
  const storage = {
    getItem: (k: string) => kv.get(k) ?? null,
    setItem: (k: string, v: string) => kv.set(k, v),
  } as Storage;
  let permission = 'prompt',
    requests = 0,
    registered = 0,
    scheduled = 0,
    disabled = 0;
  const port: ReminderDelivery = {
    available: true,
    start: async () => {},
    permission: async () => permission,
    request: async () => {
      requests++;
      return permission === 'denied' ? 'settings' : false;
    },
    register: async () => {
      registered++;
    },
    disable: async () => {
      disabled++;
    },
    replace: async (plan) => {
      scheduled = plan.length;
    },
    dispose() {},
  };
  const make = () => new GameNotifications(port, () => ({ earningsIn: 3600000 }), storage);
  const first = make();
  await first.foreground();
  assert.equal(first.takeFirstOffer(), true);
  await first.toggle();
  assert.equal(first.enabled, false);
  assert.equal(make().takeFirstOffer(), false);
  permission = 'denied';
  await first.toggle();
  permission = 'granted';
  const next = make();
  await next.foreground();
  assert.equal(next.enabled, true);
  assert.equal(registered, 1);
  await next.background();
  assert.equal(scheduled, 1);
  await next.toggle();
  await next.background();
  assert.equal(scheduled, 0);
  assert.equal(disabled, 1);
  await make().foreground();
  assert.equal(requests, 2);
});
