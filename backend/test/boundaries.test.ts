import { currentMonsterPin } from '../../src/lte/content/currentMonsterSkin';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from './harness';
import { createDraft, mutateOccurrence } from '../src/admin/occurrences';
import { sweep } from '../src/calendar/sweep';
test('catch up over a missed window and retry finalization after failure without duplicating boundary work', async () => {
  const { ctx, clock, close } = await createHarness();
  try {
    const id = await createDraft(
      ctx,
      {
        skin: currentMonsterPin,
        balance: 'tpb-b2@1',
        rewardPack: 'gems-and-boxes-a@1',
        startsAt: '2026-12-02T00:00:00.000Z',
        endsAt: '2026-12-03T00:00:00.000Z',
      },
      'tester'
    );
    await mutateOccurrence(ctx, id, 'schedule', { revision: '1' }, 'tester');
    clock.set(new Date('2026-12-04T00:00:00Z'));
    let calls = 0;
    ctx.calendar.onEnded('retry-test', async () => {
      if (++calls === 1) throw Error('Interrupted');
    });
    await sweep(ctx, ctx.calendar);
    assert.equal((await ctx.calendar.occurrence(id))?.state, 'ended');
    await sweep(ctx, ctx.calendar);
    assert.equal(calls, 1);
    clock.set(new Date('2026-12-04T00:00:05Z'));
    await Promise.all([sweep(ctx, ctx.calendar), sweep(ctx, ctx.calendar)]);
    assert.equal(calls, 2);
    assert.equal((await ctx.calendar.occurrence(id))?.state, 'finalized');
  } finally {
    await close();
  }
});
