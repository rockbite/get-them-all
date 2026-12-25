import test from 'node:test';
import { eventStats } from '../src/admin/views/eventStats';
import { sendDueSwordPushes } from '../src/notifications/swordPush';
import type { Message } from 'firebase-admin/messaging';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { currentMonsterSkin } from '../../src/lte/content/currentMonsterSkin';
import { createHarness } from './harness';
import { joinOccurrence } from '../src/competition/joinOccurrence';
import { sendPoop, swordState } from '../src/competition/swordHolder';
import { reportScore } from '../src/competition/reportScore';
import { vestingHooks } from '../src/awards/vesting';
import { sweep } from '../src/calendar/sweep';

test('podium sends use current ranks, persist one cooldown, and expire with their event', async () => {
  const { ctx, clock, close, app } = await createHarness();
  try {
    const start = clock.now(),
      end = new Date(+start + 86400000),
      id = 'occ-0001';
    await ctx.db.query(
      `INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
      VALUES($1,'active',$2,$3,$4,$5,'tpb-b2',1,'gems-and-boxes-a',1,$2,$2)`,
      [id, start, end, currentMonsterSkin.id, currentMonsterSkin.version]
    );
    const headers = {
      'x-client-version': '0.1.20',
      'x-client-platform': 'web',
      'x-game-client-id': 'com.rockbite.getthemout',
    };
    const players: { playerId: string; secret: string }[] = [];
    for (let i = 0; i < 13; i++) {
      const r = await app.inject({
        method: 'POST',
        url: '/v1/players',
        headers,
        payload: { installationId: randomUUID() },
      });
      const p = r.json();
      assert.equal(r.statusCode, 201);
      await joinOccurrence(ctx, id, p.playerId);
      players.push(p);
    }
    const player = (n: number) => players[n - 1].playerId;
    const state = (n: number) => swordState(ctx, id, player(n));
    const send = (n: number, slot: number, request = randomUUID()) =>
      sendPoop(ctx, id, player(n), slot, request);
    const webOrigin = 'https://game.example';
    ctx.config.corsOrigins.push(webOrigin);
    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/v1/occurrences/' + id + '/sword/' + randomUUID(),
      headers: { origin: webOrigin, 'access-control-request-method': 'DELETE' },
    });
    assert.equal(preflight.statusCode, 204);
    assert.match(String(preflight.headers['access-control-allow-methods']), /\bDELETE\b/);
    const clean = (n: number, drop: string) =>
      app.inject({
        method: 'DELETE',
        url: '/v1/occurrences/' + id + '/sword/' + drop,
        headers: { ...headers, authorization: 'Bearer ' + player(n) + '.' + players[n - 1].secret },
      });
    assert.deepEqual(
      (await state(1)).targets.map((t) => t.place),
      Array.from({ length: 10 }, (_, i) => i + 2)
    );
    assert.deepEqual(
      (await state(2)).targets.map((t) => t.place),
      Array.from({ length: 10 }, (_, i) => i + 3)
    );
    await assert.rejects(send(2, 1), { code: 'target_ahead' });
    await assert.rejects(send(1, 12), { code: 'rank_changed' });
    await assert.rejects(send(4, 5), { code: 'rank_changed' });
    const device = randomUUID(),
      token = 'fake-fcm-device-token-1234567';
    const register = async (token: string | null) => {
      const r = await app.inject({
        method: 'PUT',
        url: '/v1/reminders/sword-device',
        headers: {
          ...headers,
          'x-client-platform': 'android',
          authorization: 'Bearer ' + player(4) + '.' + players[3].secret,
        },
        payload: { device, token, locale: 'es' },
      });
      assert.equal(r.statusCode, 200);
    };
    const pushed: Message[] = [];
    const dispatch = () =>
      sendDueSwordPushes(ctx, async (message) => {
        pushed.push(message);
      });
    await register(token);
    const request = randomUUID();
    const first = await Promise.all([send(1, 4, request), send(1, 4, request)]);
    assert.equal(first[0].readyAt, +start + 3600000);
    assert.deepEqual(first[0], first[1]);
    await dispatch();
    await dispatch();
    assert.equal(pushed.length, 1);
    assert.equal(pushed[0].notification?.title, 'Alguien te ha enviado una caca.');
    assert.equal(pushed[0].data?.occurrence, id);
    assert.equal(pushed[0].data?.delivery, (await state(4)).deliveries[0].id);
    const race = await Promise.allSettled([send(2, 4, request), send(2, 5)]);
    assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
    await send(3, 4, request);
    const inbox = (await state(4)).deliveries;
    const large = inbox.find((d) => d.rank === 1)!;
    assert.ok(large && inbox.some((d) => d.rank === 3));
    assert.equal(new Set(inbox.map((d) => d.id)).size, inbox.length);
    assert.equal((await clean(5, large.id)).statusCode, 200);
    assert.equal((await state(4)).deliveries.length, inbox.length);
    await Promise.all([clean(4, large.id), clean(4, large.id)]);
    const checkTotals = async (sent: number, cleaned: number) => {
      const { rows: [occurrence] } = await ctx.db.query('SELECT * FROM occurrences WHERE id=$1', [id]);
      const page = await eventStats(ctx.db, occurrence, 'Event stats', clock.now(), '');
      assert.ok(page.includes('<dt>Poops sent</dt><dd>' + sent + '</dd>'));
      assert.ok(page.includes('<dt>Poops cleaned by players</dt><dd>' + cleaned + '</dd>'));
    };
    await checkTotals(3, 1);
    assert.equal((await state(4)).deliveries.length, inbox.length - 1);
    await assert.rejects(send(1, 4), { code: 'sword_cooldown' });
    await register(null);
    await dispatch();
    assert.equal(pushed.length, 1, 'Opt-out cancels pending notifications');
    await ctx.db.query("UPDATE remote_config SET value='5' WHERE key='sword_holder_sender_ranks'");
    assert.equal((await state(5)).senderRanks, 5);
    await send(5, 6);
    assert.equal((await state(6)).deliveries[0].rank, 5);
    await assert.rejects(send(6, 7), { code: 'rank_changed' });
    await ctx.db.query("UPDATE remote_config SET value='3' WHERE key='sword_holder_sender_ranks'");
    clock.set(new Date(first[0].readyAt));
    await ctx.db.query(
      'UPDATE remote_config SET value=\'{"cooldownSeconds":30,"targetRange":1}\' WHERE key=\'sword_holder\''
    );
    assert.equal((await state(1)).targets.length, 1);
    await assert.rejects(send(1, 4), { code: 'rank_changed' });
    assert.equal((await send(1, 2)).readyAt, +clock.now() + 30000);
    const hooks = vestingHooks(30, ctx.content);
    // The player chooses a legal opponent, who jumps ahead before the POST reaches the bucket lock.
    await ctx.db.query("UPDATE remote_config SET value='{}' WHERE key='sword_holder'");
    assert.ok((await state(2)).targets.some((t) => t.slot === 6));
    const before = (await state(2)).readyAt;
    await reportScore(ctx, hooks, new Map(), id, player(6), '10');
    await assert.rejects(send(2, 6), { code: 'target_ahead' });
    assert.equal((await state(2)).readyAt, before);
    for (const n of [7, 8]) await reportScore(ctx, hooks, new Map(), id, player(n), '10');
    assert.equal((await state(1)).place, 4);
    await assert.rejects(send(1, 2), { code: 'rank_changed' });
    assert.equal((await state(2)).deliveries[0].rank, 1);
    clock.set(new Date(+end + (ctx.config.finalizeGraceS + 1) * 1000));
    await assert.rejects(send(6, 7), { code: 'occurrence_closed' });
    await sweep(ctx, ctx.calendar);
    assert.equal((await ctx.db.query('SELECT * FROM event_poops WHERE occurrence_id=$1', [id])).rowCount, 0);
    await checkTotals(5, 1);
  } finally {
    await close();
  }
});
