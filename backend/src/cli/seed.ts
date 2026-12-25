import { currentMonsterPin } from '../../../src/lte/content/currentMonsterSkin';
import { createContext } from '../context';
import { readConfig } from '../config';
import { createDraft, mutateOccurrence } from '../admin/occurrences';
const ctx = await createContext(readConfig(process.env));
try {
  if (ctx.config.env !== 'local') throw Error('Seed is local only');
  if (!(await ctx.db.query('SELECT 1 FROM occurrences LIMIT 1')).rowCount) {
    const now = +ctx.clock.now(),
      start = now + 60000;
    const id = await createDraft(
      ctx,
      {
        skin: currentMonsterPin,
        balance: 'tpb-b2@2',
        rewardPack: 'gems-and-boxes-a@1',
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(start + 3 * 86400000).toISOString(),
        note: 'Local development',
      },
      'seed'
    );
    await mutateOccurrence(ctx, id, 'schedule', { revision: '1' }, 'seed');
  }
} finally {
  await ctx.close();
}
