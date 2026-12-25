import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { canonicalThreshold } from '../../src/lte/content/canonicalThreshold';
import { exclusiveRotation } from '../../src/lte/content/exclusiveRotation';
import { parseAwardList } from '../../src/lte/contract/awards';
import { parseCalendar } from '../../src/lte/contract/calendar';
import { createDraft, mutateOccurrence } from '../src/admin/occurrences';
import { sweep } from '../src/calendar/sweep';
import { createHarness } from './harness';

test('calendar and standings vest independent final-stage and top-three levels in all nine themed runs', async () => {
  const { app, ctx, clock, close } = await createHarness();
  try {
    const base = { 'x-game-client-id': ctx.config.gameClientId, 'x-client-platform': 'web', 'x-client-version': '1.0.0' };
    // Each test player reports at most four scores in this fast simulated rotation.
    const entrants = await Promise.all(Array.from({ length: 12 }, async () => {
      const guest = await app.inject({ method: 'POST', url: '/v1/players', headers: base, payload: { installationId: randomUUID() } });
      assert.equal(guest.statusCode, 201, guest.body);
      const { playerId, secret } = guest.json();
      return { ...base, authorization: 'Bearer ' + playerId + '.' + secret };
    }));
    // A second Flash Freeze gives fourth place a full clear. In the first nine runs
    // third place finishes below the last milestone so its rank-only award is observable.
    const runs = [...exclusiveRotation, exclusiveRotation[0]];
    for (const [index, event] of runs.entries()) {
      const group = (index % 3) * 4;
      const players = entrants.slice(group, group + 4);
      const everyoneClears = index === exclusiveRotation.length;
      const start = new Date(+clock.now() + 60_000), end = new Date(+start + 3_600_000);
      const id = await createDraft(ctx, {
        skin: event.skin + '@' + event.skinVersion, balance: event.balance, rewardPack: event.pack + '@' + event.packVersion,
        startsAt: start.toISOString(), endsAt: end.toISOString(),
      }, 'test');
      await mutateOccurrence(ctx, id, 'schedule', { revision: '1' }, 'test');
      clock.set(start);
      const calendar = parseCalendar((await app.inject({ url: '/v1/calendar', headers: players[0] })).json());
      assert.equal(calendar.active?.occurrence.rewardPack.id, event.pack);
      assert.equal(calendar.active.occurrence.rewardPack.version, event.packVersion);
      const ref = calendar.active.occurrence.balance;
      const balance = await app.inject({ url: '/v1/content/balance/' + ref.id + '/' + ref.version, headers: players[0] });
      assert.equal(balance.statusCode, 200, balance.body);
      const thresholds: string[] = balance.json().settings.milestoneThresholds.map(canonicalThreshold);
      const scores = everyoneClears ? Array(4).fill(thresholds.at(-1))
        : [thresholds.at(-1), thresholds.at(-1), thresholds.at(-2), thresholds.at(-3)];
      for (const [rank, headers] of players.entries()) {
        const url = '/v1/occurrences/' + id;
        const join = await app.inject({ method: 'POST', url: url + '/join', headers });
        assert.ok(join.statusCode < 300, join.body);
        const score = await app.inject({ method: 'PUT', url: url + '/score', headers, payload: { score: scores[rank] } });
        assert.equal(score.statusCode, 200, score.body);
      }
      clock.set(end);
      await sweep(ctx, ctx.calendar);
      clock.set(new Date(+end + ctx.config.finalizeGraceS * 1000));
      await sweep(ctx, ctx.calendar);
      for (const [rank, headers] of players.entries()) {
        const list = await app.inject({ url: '/v1/awards', headers });
        assert.equal(list.statusCode, 200, list.body);
        const awards = parseAwardList(list.json()).awards.filter(a => a.occurrenceId === id);
        assert.equal(awards.find(a => a.kind === 'rank')?.place, rank + 1);
        if (event.skin === 'zombie-outbreak') {
          const prizeStages = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 18, 22, 25, 28, 32, 35, 40, 45, 50];
          const vested = awards.flatMap(award => award.kind === 'stage' ? [award.stage!] : []);
          assert.deepEqual(vested.sort((a, b) => a - b), prizeStages.filter(stage => stage < 50 || rank < 2));
        }
        const exclusive = awards.filter(a => a.items.some(i => i.kind === 'event-manager-level' && i.managerId === event.manager));
        assert.deepEqual(exclusive.filter(a => a.kind === 'stage').map(a => a.stage),
          (everyoneClears || rank < 2) ? [thresholds.length] : [], event.manager);
        assert.deepEqual(exclusive.filter(a => a.kind === 'rank').map(a => a.place), rank < 3 ? [rank + 1] : [], event.manager);
      }
    }
  } finally {
    await close();
  }
});
