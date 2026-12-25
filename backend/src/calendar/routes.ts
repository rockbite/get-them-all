import { offerPlayableSkins } from './playableSkins';
import { meetsMinimumVersion } from '../platform/clientVersion';
import type { FastifyInstance } from 'fastify';
import type { ServiceContext, MembershipReader, AwardsReader } from '../module';
import { descriptor, occurrenceSelect, type OccurrenceRow } from './window';
import type { Eligibility, CalendarSlot } from '../../../src/lte/contract/calendar';
export function eligibility(min: string | null, version: string): Eligibility {
  return meetsMinimumVersion(version, min)
    ? { eligible: true, reason: null }
    : { eligible: false, reason: 'client_update_required' };
}
export function selectSlots(rows: OccurrenceRow[], now: Date, joins: readonly string[], version: string) {
  const active = rows.find(
    (r) => (r.state === 'active' || r.state === 'scheduled') && r.startsAt <= now && now < r.endsAt
  );
  const next = rows.find((r) => (r.state === 'active' || r.state === 'scheduled') && now < r.startsAt);
  const previous = rows.filter((r) => r.endsAt <= now && joins.includes(r.id)).at(-1);
  const slot = (r: OccurrenceRow | undefined): CalendarSlot | null =>
    r
      ? {
          occurrence: descriptor(r),
          eligibility: eligibility(r.minClientVersion, version),
          joined: joins.includes(r.id),
        }
      : null;
  return {
    active: slot(active),
    next: slot(next),
    previous: previous
      ? { occurrence: descriptor(previous), finalized: previous.state === 'finalized' }
      : null,
  };
}
export function registerCalendarRoutes(
  api: FastifyInstance,
  ctx: ServiceContext,
  membership: MembershipReader,
  awards: AwardsReader
) {
  api.get<{Querystring:{catalogVersion?:string}}>('/calendar', async (req) => {
    const now = ctx.clock.now(),
      p = req.player.id;
    const [rows, joins] = await Promise.all([
      ctx.db.query<OccurrenceRow>(
        occurrenceSelect +
          " WHERE state NOT IN ('draft','cancelled') AND starts_at <= $1 AND ends_at >= $2 ORDER BY starts_at",
        [new Date(+now + ctx.config.nextLookaheadDays * 86400000), new Date(+now - 30 * 86400000)]
      ),
      membership.joinedOccurrenceIds(p, 3),
    ]);
    const slots = selectSlots(rows.rows, now, joins, String(req.headers['x-client-version']));
    if (slots.active && (await ctx.db.query(
      'SELECT 1 FROM support_disqualifications WHERE occurrence_id=$1 AND player_id=$2',
      [slots.active.occurrence.id,p])).rowCount) slots.active = null;
    // Read awards after the occurrence states. A finalized slot must include
    // every rank prize committed by the finalizer, even across the cutoff.
    const headings = Object.values(slots).map(async slot => {
      if (slot) slot.occurrence.heading = await ctx.content.heading(slot.occurrence.skin);
    });
    const advertised = [slots.active,slots.next].flatMap(slot=>slot?.eligibility.eligible ? [slot.occurrence] : []);
    const [summary] = await Promise.all([awards.summary(p, now),
      offerPlayableSkins(ctx.db, advertised, req.query.catalogVersion, p), ...headings]);
    return {
      serverTime: now.toISOString(),
      refreshAfterSeconds: ctx.config.calendarPollS,
      ...slots,
      awards: summary,
    };
  });
}
