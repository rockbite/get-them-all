import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServiceContext } from '../module';

const product = z.object({
  sku: z.string().regex(/^com\.rockbite\.getthemout\.lte_offer_[0-9]{1,8}$/),
  purchases: z.int().positive(),
  usd: z.number().nonnegative(),
  unpriced: z.int().nonnegative(),
}).strict().refine(p => p.unpriced <= p.purchases);
export type EventProduct = z.infer<typeof product>;
const placement = z.object({
  placement: z.string().regex(/^event_[a-z0-9_]{1,64}$/),
  format: z.enum(['rewarded', 'interstitial']),
  watches: z.int().positive(),
  usd: z.number().nonnegative(),
  unpriced: z.int().nonnegative(),
}).strict().refine(a => a.unpriced <= a.watches);
export type EventAd = z.infer<typeof placement>;

const snapshot = z.object({
  id: z.string().regex(/^occ-[0-9]+$/),
  start: z.int(), end: z.int(), checked: z.int(),
  products: z.array(product).max(256),
  ads: z.array(placement).max(256).optional(),
}).strict();

// Mounted inside the authenticated, outbound analytics worker bridge.
export function registerEventSales(bridge: FastifyInstance, ctx: ServiceContext) {
  bridge.post('/event-windows', async () => {
    const now = ctx.clock.now();
    const { rows } = await ctx.db.query(
      `SELECT o.id, o.starts_at, o.ends_at FROM occurrences o
       LEFT JOIN event_sales s ON s.occurrence_id=o.id
         AND (s.starts_at,s.ends_at)=(o.starts_at,o.ends_at)
       WHERE o.state IN ('scheduled','active','ended','finalized') AND o.starts_at <= $1
         AND (s.ads IS NULL OR (s.checked_at < o.ends_at + interval '1 day'
           AND s.checked_at <= $1::timestamptz - interval '4 minutes'))
       ORDER BY o.ends_at DESC LIMIT 8`, [now]);
    return rows.map(r => ({ id: r.id, start: +r.starts_at, end: +r.ends_at, checked: +now }));
  });
  bridge.post('/event-sales', async (req, reply) => {
    const parsed = snapshot.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid sales snapshot' });
    const { id, start, end, checked, products, ads } = parsed.data;
    if (checked < start || checked > +ctx.clock.now() || new Set(products.map(p => p.sku)).size !== products.length
        || (ads && new Set(ads.map(a => a.format + '/' + a.placement)).size !== ads.length))
      return reply.code(400).send({ error: 'Invalid sales snapshot' });
    // Ignore an obsolete job after a calendar edit, or a slow worker after a newer publish.
    await ctx.db.query(
      `INSERT INTO event_sales (occurrence_id,starts_at,ends_at,checked_at,products,ads)
       SELECT id, starts_at, ends_at, $4, $5, $6 FROM occurrences
       WHERE id=$1 AND starts_at=$2 AND ends_at=$3 AND state IN ('scheduled','active','ended','finalized')
       ON CONFLICT (occurrence_id) DO UPDATE SET starts_at=excluded.starts_at,ends_at=excluded.ends_at,
         checked_at=excluded.checked_at,products=excluded.products,ads=excluded.ads
       WHERE event_sales.checked_at < excluded.checked_at
         AND (excluded.ads IS NOT NULL OR event_sales.ads IS NULL OR
           (event_sales.starts_at,event_sales.ends_at)<>(excluded.starts_at,excluded.ends_at))`,
      [id, new Date(start), new Date(end), new Date(checked), JSON.stringify(products), ads ? JSON.stringify(ads) : null]);
    return reply.code(204).send();
  });
}
