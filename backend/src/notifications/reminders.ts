import { registerSwordPush } from './swordPush';
import * as webpush from 'web-push';
import { nativeSender, sendEventPush } from './eventPush';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { ServiceContext } from '../module';
import { transaction } from '../platform/db';
import { ApiError } from '../platform/errors';
import { rateLimit } from '../platform/rateLimit';

const providers = [
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
  'push.services.mozilla.com',
  'notify.windows.com',
];
function providerEndpoint(raw: string) {
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      providers.some((host) => u.hostname === host || u.hostname.endsWith('.' + host))
    );
  } catch {
    return false;
  }
}
const webSubscription = z.object({
  endpoint: z.string().max(2048).refine(providerEndpoint),
  keys: z.object({ p256dh: z.string().regex(/^[\w-]{87}=?$/), auth: z.string().regex(/^[\w-]{22}(==)?$/) }),
});
const subscription = z.union([
  webSubscription,
  z.object({
    token: z
      .string()
      .min(20)
      .max(4096)
      .regex(/^[\w:.-]+$/),
    locale: z.string().max(10),
  }),
]);
const job = z.object({
  kind: z.enum(['earnings', 'event', 'crate', 'quest', 'cards']),
  at: z.number().int(),
  expires: z.number().int(),
  occurrence: z
    .string()
    .regex(/^occ-\d{4,}$/)
    .optional(),
});
const request = z.object({
  device: z.uuid(),
  revision: z.number().int().positive(),
  subscription: subscription.nullable(),
  jobs: z.array(job).max(2),
});

async function identity(ctx: ServiceContext) {
  const read = () =>
    ctx.db.query<{ publicKey: string; privateKey: string }>(
      'SELECT public_key AS "publicKey", private_key AS "privateKey" FROM web_push_identity WHERE singleton'
    );
  const existing = (await read()).rows[0];
  if (existing) return existing;
  const keys = webpush.generateVAPIDKeys();
  await ctx.db.query('INSERT INTO web_push_identity VALUES (true,$1,$2) ON CONFLICT DO NOTHING', [
    keys.publicKey,
    keys.privateKey,
  ]);
  return (await read()).rows[0];
}

export function registerReminderRoutes(app: FastifyInstance, ctx: ServiceContext) {
  registerSwordPush(app,ctx);
  app.get('/reminders/native', async () => ({ enabled: !!nativeSender() }));
  app.get('/reminders/key', async () => ({ key: (await identity(ctx)).publicKey }));
  app.put('/reminders/plan', async (req) => {
    const parsed = request.safeParse(req.body),
      now = +ctx.clock.now();
    if (!parsed.success) throw new ApiError(400, 'invalid_plan', 'Invalid reminder plan.');
    const { device, revision, jobs, subscription } = parsed.data;
    const native = subscription && 'token' in subscription;
    if (
      native &&
      (req.headers['x-client-platform'] === 'web' ||
        jobs.some((j) => j.kind !== 'event' || !j.occurrence) ||
        !nativeSender())
    )
      throw new ApiError(400, 'invalid_plan', 'Native announcements unavailable.');
    if (
      (!subscription && jobs.length) ||
      jobs.some(
        (j, i) =>
          j.at <= now ||
          j.expires <= j.at ||
          (j.kind !== 'earnings' && !j.occurrence) ||
          j.expires > now + 8 * 86400000 ||
          (i && j.at - jobs[i - 1].at < 23 * 3600000)
      )
    )
      throw new ApiError(400, 'invalid_plan', 'Invalid reminder window.');
    await rateLimit(ctx, 'reminders:' + req.player.id, 120, 60);
    await ctx.db.query(
      `INSERT INTO reminder_devices(player_id,device,revision,subscription,jobs,wake_at)
      SELECT id,$2,$3,$4,$5,$6 FROM players WHERE id=$1 AND deleted_at IS NULL FOR KEY SHARE
      ON CONFLICT(player_id,device) DO UPDATE SET revision=excluded.revision,
      subscription=excluded.subscription,jobs=excluded.jobs,wake_at=excluded.wake_at
      WHERE reminder_devices.revision < excluded.revision`,
      [req.player.id, device, revision, subscription, JSON.stringify(jobs), jobs[0] ? new Date(jobs[0].at) : null]
    );
    return { ok: true };
  });
}

type Sender = (
  subscription: webpush.PushSubscription,
  payload: string,
  options: webpush.RequestOptions
) => Promise<unknown>;
type Job = z.infer<typeof job>;
type Device = {
  player_id: string;
  device: string;
  revision: string;
  jobs: Job[];
  subscription: z.infer<typeof subscription>;
  blocked: boolean;
  deleted_at: Date | null;
};

async function claim(ctx: ServiceContext, now: number) {
  return transaction(ctx.db, async (tx) => {
    const {
      rows: [row],
    } = await tx.query<Device>(
      `SELECT d.*, p.blocked, p.deleted_at FROM reminder_devices d
      JOIN players p ON p.id=d.player_id WHERE wake_at <= $1 ORDER BY wake_at LIMIT 1 FOR UPDATE OF d SKIP LOCKED`,
      [new Date(now)]
    );
    if (!row) return;
    // Recover after worker failure. Revisions protect a new foreground cancellation from an old send result.
    await tx.query('UPDATE reminder_devices SET wake_at=$3 WHERE player_id=$1 AND device=$2', [
      row.player_id,
      row.device,
      new Date(now + 300000),
    ]);
    return row;
  }, 'reminder');
}

export async function sendDueReminders(ctx: ServiceContext, send: Sender = webpush.sendNotification) {
  for (let count = 0; count < 20; count++) {
    const now = +ctx.clock.now();
    const row = await claim(ctx, now);
    if (!row) return;
    const jobs = row.blocked || row.deleted_at ? [] : row.jobs;
    const first = jobs[0];
    if (first && now < first.expires) {
      let expires = first.expires;
      if (first.occurrence) {
        const window = await ctx.calendar.occurrence(first.occurrence);
        expires =
          window && ['active', 'scheduled'].includes(window.state) && +window.startsAt <= now
            ? Math.min(expires, +window.endsAt)
            : 0;
      }
      if (now < expires) {
        try {
          if ('token' in row.subscription) {
            await sendEventPush(row.subscription.token, row.subscription.locale, expires, now);
          } else {
            await send(
              row.subscription,
              JSON.stringify({ kind: first.kind, revision: Number(row.revision), expires }),
              {
                TTL: Math.min(3600, Math.ceil((expires - now) / 1000)),
                timeout: 2200,
                topic: first.kind,
                vapidDetails: { subject: 'https://rockbitegames.com', ...(await identity(ctx)) },
              }
            );
          }
        } catch (error) {
          const { statusCode, code } = error as { statusCode?: number; code?: string };
          if (
            [400, 404, 410].includes(statusCode ?? 0) ||
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            jobs.length = 0;
          } else {
            ctx.log.warn({ statusCode, code }, 'Reminder delivery deferred');
            continue; // The lease doubles as a retry delay.
          }
        }
      }
    }
    jobs.shift();
    await ctx.db.query(
      `UPDATE reminder_devices SET jobs=$4, wake_at=$5,
      subscription=CASE WHEN $5::timestamptz IS NULL THEN NULL ELSE subscription END
      WHERE player_id=$1 AND device=$2 AND revision=$3`,
      [row.player_id, row.device, row.revision, JSON.stringify(jobs), jobs[0] ? new Date(jobs[0].at) : null]
    );
  }
}
