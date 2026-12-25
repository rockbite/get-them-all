import { currentMonsterPin } from '../../src/lte/content/currentMonsterSkin';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { createHarness } from './harness';
import { parseCalendar } from '../../src/lte/contract/calendar';
import { createDraft, mutateOccurrence } from '../src/admin/occurrences';
import { sweep } from '../src/calendar/sweep';
test('published content, scheduling, joins, finalization and early stop across two player calendars', async () => {
  const { ctx, app, clock, close } = await createHarness();
  try {
    const headers = {
      'x-game-client-id': ctx.config.gameClientId,
      'x-client-version': '0.1.3',
      'x-client-platform': 'web',
    };
    const register = async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/players',
        headers,
        payload: { installationId: randomUUID() },
      });
      assert.equal(res.statusCode, 201, res.body);
      const { playerId, secret } = res.json();
      return { ...headers, authorization: 'Bearer ' + playerId + '.' + secret };
    };
    const ani = await register(),
      bor = await register();
    const calendar = async (h: typeof ani) => {
      const res = await app.inject({ url: '/v1/calendar', headers: h });
      assert.equal(res.statusCode, 200, res.body);
      return parseCalendar(res.json());
    };
    const draft = async (start: string, end: string) => {
      const id = await createDraft(
        ctx,
        {
          skin: currentMonsterPin,
          balance: 'tpb-b2@1',
          rewardPack: 'gems-and-boxes-a@1',
          startsAt: start,
          endsAt: end,
        },
        'operator'
      );
      await mutateOccurrence(ctx, id, 'schedule', { revision: '1' }, 'operator');
      return id;
    };
    const first = await draft('2026-12-04T10:00:00.000Z', '2026-12-07T10:00:00.000Z');
    const skinPath = '/v1/content/skin/' + currentMonsterPin.replace('@', '/');
    const skin = await app.inject({ url: skinPath, headers: ani });
    const asset = skin.json().assets.monster;
    const model = await app.inject({ url: skinPath + '/assets/' + asset.file, headers: ani });
    assert.equal(model.statusCode, 200);
    assert.equal(model.headers['content-type'], 'model/gltf-binary');
    assert.equal(model.rawPayload.length, asset.bytes);
    assert.equal(createHash('sha256').update(model.rawPayload).digest('hex'), asset.sha256);
    const range = await app.inject({url: skinPath + '/assets/' + asset.file,
      headers: {...ani, range: 'bytes=32-47', 'accept-encoding':'gzip'}});
    assert.equal(range.statusCode, 206);
    assert.equal(range.headers['content-range'], 'bytes 32-47/' + asset.bytes);
    assert.deepEqual(range.rawPayload, model.rawPayload.subarray(32,48));
    const outside = await app.inject({url:skinPath + '/assets/' + asset.file,
      headers:{...ani, range:'bytes=' + asset.bytes + '-' + asset.bytes}});
    assert.equal(outside.statusCode,416);
    const second = await draft('2026-12-10T10:00:00.000Z', '2026-12-13T10:00:00.000Z');
    const advertised = (await calendar(ani)).next?.occurrence;
    assert.equal(advertised?.id, first);
    assert.equal(advertised?.heading?.name, skin.json().name);
    assert.equal(advertised?.heading?.description, skin.json().description);
    const raw = await app.inject({
      url: '/v1/content/balance/tpb-b2/1',
      headers: { ...ani, 'accept-encoding': 'gzip' },
    });
    assert.equal(raw.statusCode, 200);
    assert.equal(
      createHash('sha256').update(gunzipSync(raw.rawPayload)).digest('hex'),
      (await calendar(ani)).next!.occurrence.balance.sha256
    );
    assert.equal((await app.inject({ url: '/v1/content/balance/tpb-b1/1', headers: ani })).statusCode, 404);
    clock.set(new Date('2026-12-04T10:00:00Z'));
    assert.equal((await calendar(ani)).active?.joined, false);
    const join = async (id: string, h: typeof ani) =>
      app.inject({ method: 'POST', url: '/v1/occurrences/' + id + '/join', headers: h });
    assert.ok((await join(first, ani)).statusCode < 300);
    assert.ok((await join(first, bor)).statusCode < 300);
    assert.equal((await calendar(ani)).active?.joined, true);
    const score = await app.inject({ method: 'PUT', url: '/v1/occurrences/' + first + '/score',
      headers: ani, payload: { score: '1000000000000' } });
    assert.equal(score.statusCode, 200, score.body);
    assert.ok((await calendar(ani)).awards.outstanding > 0);
    assert.deepEqual((await calendar(ani)).awards.finished, []);
    clock.set(new Date('2026-12-07T10:00:00Z'));
    const ended = await calendar(ani);
    assert.equal(ended.active, null);
    assert.equal(ended.previous?.finalized, false);
    await sweep(ctx, ctx.calendar);
    clock.set(new Date('2026-12-07T10:00:10Z'));
    await sweep(ctx, ctx.calendar);
    const final = await calendar(ani);
    assert.equal(final.previous?.finalized, true);
    const gifts = final.awards.finished!;
    assert.ok(gifts.some(a => a.id.endsWith('.rank')));
    assert.equal(gifts.length, final.awards.outstanding);
    assert.deepEqual((await calendar(bor)).awards.finished, []);
    await mutateOccurrence(
      ctx,
      second,
      'edit',
      { revision: '2', startsAt: '2026-12-11T10:00:00.000Z', endsAt: '2026-12-14T10:00:00.000Z' },
      'operator'
    );
    assert.equal((await calendar(bor)).next?.occurrence.revision, 3);
    clock.set(new Date('2026-12-11T11:00:00Z'));
    assert.ok((await join(second, ani)).statusCode < 300);
    await mutateOccurrence(ctx, second, 'stop', { revision: '3', confirm: second }, 'operator');
    assert.equal((await join(second, bor)).json().error.code, 'occurrence_closed');
    assert.equal((await calendar(ani)).previous?.occurrence.id, second);
    assert.equal((await calendar(bor)).previous?.occurrence.id, first);
    assert.deepEqual((await calendar(ani)).awards.finished, gifts);
    const ack = await app.inject({ method: 'POST', url: '/v1/awards/' + gifts[0].id + '/ack', headers: ani });
    assert.equal(ack.statusCode, 200, ack.body);
    assert.deepEqual((await calendar(ani)).awards.finished, gifts.slice(1));
    clock.set(new Date(gifts[0].expiresAt));
    assert.deepEqual((await calendar(ani)).awards.finished, []);
  } finally {
    await close();
  }
});
