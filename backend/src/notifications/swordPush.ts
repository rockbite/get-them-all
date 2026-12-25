import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Message } from 'firebase-admin/messaging';
import { ApiError } from '../platform/errors';
import { transaction } from '../platform/db';
import type { ServiceContext } from '../module';
import { nativeSender, pushText } from './eventPush';

const registration = z.object({
  device: z.uuid(),
  token: z
    .string()
    .min(20)
    .max(4096)
    .regex(/^[\w:.-]+$/)
    .nullable(),
  locale: z.string().max(10),
});

export function registerSwordPush(api: FastifyInstance, ctx: ServiceContext) {
  api.put('/reminders/sword-device', async (req) => {
    const parsed = registration.safeParse(req.body);
    if (!parsed.success || !['android', 'ios'].includes(String(req.headers['x-client-platform'])))
      throw new ApiError(400, 'bad_request', 'Invalid native device.');
    const { device, token, locale } = parsed.data,
      owner = req.player.id;
    await transaction(ctx.db, async (tx) => {
      const player = await tx.query('SELECT id FROM players WHERE id=$1 AND deleted_at IS NULL FOR KEY SHARE', [owner]);
      if (!player.rowCount) throw new ApiError(410, 'account_deleted', 'This account was deleted.');
      if (!token) {
        await tx.query('DELETE FROM sword_push_devices WHERE player_id=$1 AND device=$2', [owner, device]);
        return;
      }
      // Reinstall, token rotation and account switching all retire queued notifications for the old binding.
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [token]);
      await tx.query(
        'DELETE FROM sword_push_devices WHERE (token=$1 AND device<>$2) OR (device=$2 AND player_id<>$3)',
        [token, device, owner]
      );
      await tx.query(
        `INSERT INTO sword_push_devices(device,player_id,token,locale) VALUES($1,$2,$3,$4)
        ON CONFLICT(device) DO UPDATE SET player_id=excluded.player_id,token=excluded.token,locale=excluded.locale`,
        [device, owner, token, locale]
      );
    }, 'sword_push');
    return { ok: true };
  });
}

export async function sendDueSwordPushes(ctx: ServiceContext, send?: (message: Message) => Promise<unknown>) {
  const sender = send ? null : nativeSender();
  if (!send && !sender) return;
  const deliver = send ?? ((message: Message) => sender!.send(message));
  for (let count = 0; count < 30; count++) {
    const now = ctx.clock.now();
    // A lease is reclaimed after a worker restart. The stable platform tag coalesces replayed deliveries.
    const job = await transaction(ctx.db, async (tx) => {
      const {
        rows: [j],
      } = await tx.query(
        `SELECT j.delivery_id,j.device,d.token,d.locale,e.occurrence_id,e.cleaned,
        (d.player_id=e.recipient AND NOT p.blocked AND p.deleted_at IS NULL) AS enabled,o.state,o.ends_at
        FROM sword_push_jobs j JOIN sword_push_devices d USING(device)
        JOIN event_poops e USING(delivery_id) JOIN players p ON p.id=d.player_id JOIN occurrences o ON o.id=e.occurrence_id
        WHERE j.due_at<=$1 ORDER BY j.due_at LIMIT 1 FOR UPDATE OF j SKIP LOCKED`,
        [now]
      );
      if (j)
        await tx.query(
          "UPDATE sword_push_jobs SET due_at=$3::timestamptz+interval '1 minute' WHERE delivery_id=$1 AND device=$2",
          [j.delivery_id, j.device, now]
        );
      return j;
    }, 'sword_push');
    if (!job) return;
    if (job.enabled && !job.cleaned && job.ends_at > now && ['active', 'scheduled'].includes(job.state)) {
      const ttl = Math.min(+job.ends_at - +now, 28 * 86400000);
      try {
        const [title, body] = await Promise.all([
          pushText(job.locale, 'Someone sent you a poop.'),
          pushText(job.locale, 'Clean it up, or climb the ranks and send one back.'),
        ]);
        await deliver({
          token: job.token,
          notification: { title, body },
          data: { reminder: 'sword', occurrence: job.occurrence_id, delivery: job.delivery_id },
          android: {
            ttl,
            collapseKey: job.delivery_id,
            notification: { tag: job.delivery_id, channelId: 'return_reminders' },
          },
          apns: {
            headers: {
              'apns-expiration': String(Math.floor((+now + ttl) / 1000)),
              'apns-collapse-id': job.delivery_id,
            },
          },
        });
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token'
        )
          await ctx.db.query('DELETE FROM sword_push_devices WHERE device=$1 AND token=$2', [
            job.device,
            job.token,
          ]);
        else ctx.log.warn({ code }, 'Sword delivery push deferred');
        continue;
      }
    }
    await ctx.db.query('DELETE FROM sword_push_jobs WHERE delivery_id=$1 AND device=$2', [
      job.delivery_id,
      job.device,
    ]);
  }
}
