import type { ServiceContext } from '../module';
import type { Calendar } from './window';
export async function sweep(ctx: ServiceContext, calendar: Calendar) {
  const now = ctx.clock.now();
  await ctx.db.query(
    "UPDATE occurrences SET state='active',activated_at=$1,updated_at=$1 WHERE state='scheduled' AND starts_at<=$1",
    [now]
  );
  await ctx.db.query(
    "UPDATE occurrences SET state='ended',ended_at=$1,updated_at=$1 WHERE state='active' AND ends_at<=$1",
    [now]
  );
  const cutoff = new Date(+now - ctx.config.finalizeGraceS * 1000);
  const { rows } = await ctx.db.query(
    "SELECT id FROM occurrences WHERE state='ended' AND ends_at<=$1 AND (finalize_retry_at IS NULL OR finalize_retry_at<=$2) ORDER BY ends_at",
    [cutoff, now]
  );
  for (const { id } of rows) {
    for (const worker of calendar.workers.values()) await worker(id);
    const conn = await ctx.db.connect();
    try {
      const lock = await conn.query('SELECT pg_try_advisory_lock(hashtext($1)) AS acquired', [id]);
      if (!lock.rows[0].acquired) continue;
      try {
        const row = await calendar.occurrence(id);
        if (!row || row.state !== 'ended') continue;
        if (!calendar.handlers.size) throw Error('Missing competition finalization handler');
        let complete = true;
        for (const handler of calendar.handlers.values()) {
          if (await handler(row) === false) { complete = false; break; }
        }
        if (!complete) continue;
        await conn.query(
          "UPDATE occurrences SET state='finalized',finalized_at=$2,updated_at=$2,finalize_error=NULL,finalize_retry_at=NULL WHERE id=$1",
          [id, ctx.clock.now()]
        );
      } catch (error) {
        ctx.log.error({ err: error, id }, 'Occurrence finalization failed');
        await conn.query(
          "UPDATE occurrences SET finalize_attempts=finalize_attempts+1,finalize_error=$2,finalize_retry_at=$3::timestamptz+least(power(2,least(6,finalize_attempts+1)),60)*interval '1 second' WHERE id=$1",
          [id, String(error), now]
        );
      } finally {
        await conn.query('SELECT pg_advisory_unlock(hashtext($1))', [id]);
      }
    } finally {
      conn.release();
    }
  }
}
