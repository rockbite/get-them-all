import type { Queryable } from '../../module';
import type { EventAd, EventProduct } from '../eventSales';
import { phase, type Occurrence } from '../occurrences';
import { badge, html, page, phaseBadge, shortTime } from './html';

export const statsPath = (id: string) => '/admin/occurrences/' + encodeURIComponent(id) + '/stats';
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const count = new Intl.NumberFormat('en-US');
interface Bucket { bucket_no: number; capacity: number; players: number; recent: number; created_at: Date }
interface Sales { checked_at: Date; products: EventProduct[]; ads: EventAd[] | null }

const placementNames: Record<string, string> = {
  event_income_boost: 'Income boost (×2)', event_balloon: 'Balloon', event_blue_cash: 'Blue cash',
  event_package_action: 'Special event action', event_away_earnings: 'Away earnings',
};

function adBreakdown(snapshot?: Sales) {
  const ads = snapshot?.ads;
  const missing = ads?.reduce((sum, a) => sum + a.unpriced, 0) ?? 0;
  return html`<section><div class="panel-head"><h2>Event ads</h2>
    ${ads && snapshot ? html`<small>Watches checked ${shortTime(snapshot.checked_at)}</small>` : ''}</div>
    ${!ads ? html`<p class="empty">Waiting for the first ad report.</p>`
    : !ads.length ? html`<p class="empty">No event ads watched in this run.</p>`
    : html`<div class="table-wrap"><table><thead><tr><th>Placement</th><th>Format</th>
      <th class="num">Watches</th><th class="num">Revenue (USD)</th></tr></thead>
      <tbody>${ads.map(a => html`<tr><th scope="row">${placementNames[a.placement] ?? a.placement}</th>
        <td>${a.format === 'rewarded' ? 'Rewarded video' : 'Interstitial'}</td>
        <td class="num">${count.format(a.watches)}</td>
        <td class="num">${a.unpriced === a.watches ? '—' : dollars.format(a.usd)}</td></tr>`)}</tbody></table></div>`}
    ${missing ? html`<p class="hint">Watches missing a USD value: ${missing}. Totals include recorded revenue only.</p>` : ''}
    <p class="hint">Counts completed watches at event placements. The game blocks campaign interstitials during event play.
      Shared banners have no event attribution. Ad tickets contribute no ad revenue.</p></section>`;
}

function metric(label: string, value: string) {
  return html`<div><dt>${label}</dt><dd>${value}</dd></div>`;
}
export async function eventStats(db: Queryable, row: Occurrence, title: string, now: Date, csrf: string) {
  const [buckets, sales, deliveries] = await Promise.all([
    db.query<Bucket>(`SELECT b.bucket_no,b.capacity,b.created_at,count(m.slot_no)::int AS players,
        (count(m.slot_no) FILTER (WHERE m.joined_at >= $2::timestamptz - interval '1 hour'))::int AS recent
      FROM buckets b LEFT JOIN bucket_members m ON m.bucket_id=b.id
      WHERE b.occurrence_id=$1 GROUP BY b.id ORDER BY b.bucket_no`, [row.id, now]),
    db.query<Sales>('SELECT checked_at,products,ads FROM event_sales WHERE occurrence_id=$1 AND starts_at=$2 AND ends_at=$3',
      [row.id, row.starts_at, row.ends_at]),
    db.query<{ sent: string; cleaned: string }>(
      'SELECT sent, cleaned FROM sword_delivery_totals WHERE occurrence_id=$1', [row.id]),
  ]);
  const state = phase(row, now), live = state === 'active';
  const snapshot = sales.rows[0];
  const products = snapshot?.products ?? [];
  const purchases = products.reduce((sum, p) => sum + p.purchases, 0);
  const usd = products.reduce((sum, p) => sum + p.usd, 0);
  const unpriced = products.reduce((sum, p) => sum + p.unpriced, 0);
  const players = buckets.rows.reduce((sum, b) => sum + b.players, 0);
  const revenue = !snapshot || (purchases > 0 && purchases === unpriced) ? '—' : dollars.format(usd);
  const ads = snapshot?.ads;
  const adUsd = ads?.reduce((sum, a) => sum + a.usd, 0) ?? 0;
  const adPriceKnown = ads && (!ads.length || ads.some(a => a.watches > a.unpriced));
  const hasKnownRevenue = products.some(p => p.purchases > p.unpriced) || ads?.some(a => a.watches > a.unpriced);
  const totalKnown = ads && (hasKnownRevenue || (!products.length && !ads.length));
  return page(title, html`
    <dl class="event-metrics">
      ${metric('Tracked event revenue (USD)', totalKnown ? dollars.format(usd + adUsd) : '—')}
      ${metric('Ad revenue (USD)', adPriceKnown ? dollars.format(adUsd) : '—')}
      ${metric('Event sales (USD)', revenue)}
      ${metric('Players in buckets', count.format(players))}
      ${metric('Buckets', count.format(buckets.rows.length))}
      ${metric('Poops sent', count.format(BigInt(deliveries.rows[0]?.sent ?? 0)))}
      ${metric('Poops cleaned by players', count.format(BigInt(deliveries.rows[0]?.cleaned ?? 0)))}
      ${metric('Event purchases', snapshot ? count.format(purchases) : '—')}
    </dl>
    <section><div class="panel-head"><h2>Bucket fill</h2><small>Updated ${shortTime(now)}</small></div>
      ${buckets.rows.length ? html`<div class="table-wrap"><table><thead><tr><th>Bucket</th><th>Players / capacity</th>
        <th class="num">Joined in last hour</th><th>Opened</th></tr></thead><tbody>
        ${buckets.rows.map(b => html`<tr><th scope="row">#${b.bucket_no}</th>
          <td><span class="bucket-fill"><meter min="0" max="${b.capacity}" value="${b.players}" aria-label="Bucket ${b.bucket_no} occupancy"></meter>
          ${count.format(b.players)} / ${count.format(b.capacity)}</span></td>
          <td class="num">${count.format(b.recent)}</td><td>${shortTime(b.created_at)}</td></tr>`)}
      </tbody></table></div>` : html`<p class="empty">No players have joined this event yet.</p>`}
    </section>
    ${adBreakdown(snapshot)}
    <section><div class="panel-head"><h2>Event purchases</h2>
      ${snapshot ? html`<small>Receipts checked ${shortTime(snapshot.checked_at)}</small>` : ''}</div>
      ${!snapshot ? html`<p class="empty">Waiting for the first sales report.</p>` : html`
        ${live && (+now - +snapshot.checked_at) > 15 * 60_000 ? badge('warn', 'Revenue update delayed') : ''}
        ${products.length ? html`<div class="table-wrap"><table><thead><tr><th>Store product</th>
          <th class="num">Purchases</th><th class="num">Sales (USD)</th></tr></thead><tbody>
          ${products.map(p => html`<tr><td><strong>Event offer · ${dollars.format(Number(p.sku.split('_').pop()) / 100)} tier</strong>
            <small class="sku-code">${p.sku}</small></td><td class="num">${count.format(p.purchases)}</td>
            <td class="num">${p.unpriced === p.purchases ? '—' : dollars.format(p.usd)}</td></tr>`)}
          </tbody></table></div>` : html`<p class="empty">No verified event purchases in this run.</p>`}
        ${unpriced ? html`<p class="hint">Purchases missing a USD value: ${unpriced}. Sales include priced receipts only.</p>` : ''}`}
      <p class="hint">Verified event-only store purchases made during this run, grouped by price tier. Sales use recorded USD values before store fees. Test purchases, refunded receipts and general shop items are excluded.</p>
    </section>
    ${live ? html`<small class="server-time" data-refresh-event>Bucket and poop counts refresh every minute. Purchases and ad watches are checked every five minutes.</small>` : ''}`,
    csrf, { meta: html`${phaseBadge(state)}<span class="mono">${row.id}</span> ${shortTime(row.starts_at)} – ${shortTime(row.ends_at)}`,
      tabs: html`<nav class="tabs" aria-label="Event views"><a href="/admin/occurrences/${row.id}">Overview</a>
        <a href="${statsPath(row.id)}" aria-current="page">Event stats</a></nav>` });
}
