import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createECDH, randomBytes } from 'node:crypto';
import { createHarness } from './harness';
import { sendDueReminders } from '../src/notifications/reminders';

test('persistent web schedule rejects stale writes, skips expired pushes, retries and cancels', async () => {
  const { ctx, app, clock, close } = await createHarness();
  try {
    const headers = {
      'x-game-client-id': ctx.config.gameClientId,
      'x-client-version': '0.1.3',
      'x-client-platform': 'web',
    };
    const device = randomUUID();
    const { playerId, secret } = (
      await app.inject({ method: 'POST', url: '/v1/players', headers, payload: { installationId: device } })
    ).json();
    const auth = { ...headers, authorization: 'Bearer ' + playerId + '.' + secret };
    const key = async () => (await app.inject({ url: '/v1/reminders/key', headers: auth })).json().key;
    assert.match(await key(), /^[\w-]{87}$/);
    assert.equal(await key(), await key());
    const now = +clock.now(),
      at = now + 3600000;
    const endpoint = 'https://fcm.googleapis.com/fcm/send/test';
    const subscription = {
      endpoint,
      keys: {
        p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      },
    };
    const jobs = [{ kind: 'earnings', at, expires: at + 10000 }];
    const put = (revision: number, planned = jobs, url = endpoint) =>
      app.inject({
        method: 'PUT',
        url: '/v1/reminders/plan',
        headers: auth,
        payload: {
          revision,
          device,
          subscription: planned.length ? { ...subscription, endpoint: url } : null,
          jobs: planned,
        },
      });
    assert.equal((await put(1, jobs, 'https://localhost/')).statusCode, 400);
    assert.equal((await put(2)).statusCode, 200);
    assert.equal((await put(1, [])).statusCode, 200);
    const row = async () =>
      (await ctx.db.query('SELECT * FROM reminder_devices WHERE device=$1', [device])).rows[0];
    assert.equal((await row()).jobs.length, 1);
    clock.set(new Date(at));
    let attempts = 0;
    const transient = async () => {
      attempts++;
      throw Object.assign(Error(), { statusCode: 503 });
    };
    await sendDueReminders(ctx, transient);
    assert.equal(attempts, 1);
    assert.ok(+(await row()).wake_at > at);
    clock.set(new Date(at + 300000));
    await sendDueReminders(ctx, transient);
    assert.equal(attempts, 1);
    assert.equal((await row()).wake_at, null);
    clock.set(new Date(now));
    await put(3);
    clock.set(new Date(at));
    await sendDueReminders(ctx, async (_sub, payload, options) => {
      assert.equal(JSON.parse(String(payload)).kind, 'earnings');
      assert.equal(options?.TTL, 10);
      attempts++;
    });
    assert.equal(attempts, 2);
    assert.equal((await row()).jobs.length, 0);
    clock.set(new Date(now));
    await put(4);
    await put(5, []);
    assert.equal((await row()).subscription, null);
    const cancelled = [{ kind: 'crate', at, expires: at + 10000, occurrence: 'occ-999999' }];
    assert.equal((await put(6, cancelled)).statusCode, 200);
    clock.set(new Date(at));
    await sendDueReminders(ctx, async () => {
      throw new Error('Closed event must never dispatch');
    });
    assert.equal((await row()).wake_at, null);
  } finally {
    await close();
  }
});
