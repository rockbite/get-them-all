import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createContext } from '../context';
import { readConfig } from '../config';
import { vestingHooks } from '../awards/vesting';
import { joinOccurrence } from '../competition/joinOccurrence';
import { reportScore } from '../competition/reportScore';

const config = readConfig(process.env);
if (config.env !== 'local')
  throw new Error('Fake players are available only in the local development database.');
const occurrenceId = process.argv[2];
const count = Number(process.argv[3] ?? 199);
if (!/^occ-\d{4,}$/.test(occurrenceId ?? '') || !Number.isInteger(count) || count < 1 || count > 200)
  throw new Error('Usage: seed-bucket.ts occ-0001 [1..200]');
const ctx = await createContext(config);
try {
  const hooks = vestingHooks(config.awardRetentionDays, ctx.content);
  const ceilings = new Map<string, number>();
  for (let index = 1; index <= count; index++) {
    const playerId =
      'p-seed' +
      createHash('sha256')
        .update(occurrenceId + '/' + index)
        .digest('hex')
        .slice(0, 20);
    await ctx.db.query(
      `INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at)
      VALUES($1,$2,$3,'web','0.0.0',$4) ON CONFLICT(id) DO NOTHING`,
      [playerId, randomUUID(), randomBytes(32), ctx.clock.now()]
    );
    await joinOccurrence(ctx, occurrenceId, playerId);
    await reportScore(
      ctx,
      hooks,
      ceilings,
      occurrenceId,
      playerId,
      String(index) + '0'.repeat((index * 7) % 32)
    );
  }
  console.log('Seeded', count, 'development players in', occurrenceId);
} finally {
  await ctx.close();
}
