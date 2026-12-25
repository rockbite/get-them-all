import type { LteRun } from '../lteAnalytics';
import { compareLte, unknown, type Comparison } from '../lteComparison';
import { html, page } from './html';
import { lteCharts, stagePlot } from './lteCharts';

const region = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (code: string) => code === unknown ? 'Unknown' : region.of(code) ?? code;

// Compact filters in the page header. Selections apply as soon as a menu closes.
function filters(report: Comparison) {
  const { versions, countries, selectedVersions, selectedGeos, elapsed, hours, live, longest } = report;
  const options = (available: Set<string>, selected: Set<string>, label: (value: string) => string) =>
    [...available].sort((a, b) => label(a).localeCompare(label(b), 'en', { numeric: true }))
      .map(value => html`<option value="${value}" ${selected.has(value) ? 'selected' : ''}>${label(value)}</option>`);
  const filtered = selectedVersions.size || selectedGeos.size || elapsed;
  return html`<form id="lte-filters" class="lte-filters" action="/admin/lte-analytics" method="get">
      <div class="lte-filter"><label for="lte-version">Version</label>
        <select multiple id="lte-version" name="version" data-placeholder="All" autocomplete="off">
          ${options(versions, selectedVersions, v => v === unknown ? 'Unknown' : v)}
        </select></div>
      <div class="lte-filter"><label for="lte-geo">Geo</label>
        <select multiple id="lte-geo" name="geo" data-placeholder="All" autocomplete="off">
          ${options(countries, selectedGeos, countryName)}
        </select></div>
      <div class="lte-modes" role="group" aria-label="Comparison window">
        <label><input type="radio" name="mode" value="full" ${elapsed ? '' : 'checked'}>Full event</label>
        <label><input type="radio" name="mode" value="elapsed" ${elapsed ? 'checked' : ''}>Same elapsed time</label>
      </div>
      ${elapsed && live && hours ? html`<strong class="lte-live">First ${hours} ${hours === 1 ? 'hour' : 'hours'} · ${live.title}</strong>` : ''}
      ${!live && longest ? html`<label class="lte-hours" ${elapsed ? '' : 'hidden'}>First
        <input type="number" name="hours" value="${hours}" min="1" max="${longest}" required> hours
      </label>` : ''}
      <noscript><button type="submit" class="primary small">Apply</button></noscript>
      ${filtered ? html`<a class="btn ghost small" href="/admin/lte-analytics">Reset</a>` : ''}
    </form>`;
}

function status(report: Comparison, now: number, canManageEvents: boolean) {
  const { pending, short, live, elapsed, hours, bars } = report;
  const coverage = bars.reduce((sum, row) => sum + row.participants - row.matched, 0);
  const alerts: string[] = [];
  if (pending) alerts.push(`${pending} ${pending === 1 ? 'event is' : 'events are'} awaiting data.`);
  if (short) alerts.push(`${short} ${short === 1 ? 'event ended' : 'events ended'} before the selected cutoff.`);
  if (elapsed && live?.checked && now - live.checked > 35 * 60000) alerts.push('Live update delayed.');
  if (coverage) alerts.push(`${coverage.toLocaleString('en-US')} unmatched ${coverage === 1 ? 'entry' : 'entries'}. All joins count, but viewer, payer and revenue figures may be incomplete.`);
  return html`${alerts.length ? html`<p class="lte-warning">${alerts.join(' ')}</p>` : ''}
    ${elapsed && live && !hours ? html`<p class="empty">Waiting for the first complete hour of ${live.title}.</p>`
    : !bars.length ? html`<p class="empty">No events have complete data for this window.</p>`
    : !bars.some(row => row.eligible) ? html`<p class="empty">No eligible players match these filters.</p>`
    : lteCharts(report, canManageEvents)}`;
}

export function lteAnalyticsPage(runs: LteRun[], now: Date, csrf: string, selection: URLSearchParams, canManageEvents: boolean) {
  const report = compareLte(runs, +now, selection);
  return page('LTE Analytics', html`
    <link rel="stylesheet" href="/admin/assets/statistics-filter.css">
    <link rel="stylesheet" href="/admin/assets/lte-analytics.css">
    <script src="/admin/assets/tom-select.js" defer></script>
    <script src="/admin/assets/lte-analytics.js" defer></script>
    <div class="lte-report">
      ${status(report, +now, canManageEvents)}
      ${report.stages.length ? html`<details class="lte-compare">
        <summary>Compare stage progression across events</summary>
        ${stagePlot(report.stages)}
      </details>` : ''}
      <details class="method">
        <summary>How these metrics are calculated</summary>
        <div class="method-body">
          <p>Participation divides unique players who joined by estimated eligible active players. Eligibility includes observed activity at campaign level 4 or above on a compatible client and everyone who joined. A player can become eligible during the event.</p>
          <p>Filters follow the first eligible client version and first known country. Unmatched participants stay in the totals. Select a column for that event’s details, or a bar for its breakdown by placement or price tier.</p>
          <p>Same elapsed time compares complete hours from each event’s start, including players who joined within that window. Stage progression always uses final scores for completed events.</p>
          <p>RV conversion and IAP conversion divide unique rewarded video viewers and unique LTE payers by participants. RV per viewer divides completed watches by viewers. ARPPU divides LTE purchase revenue by LTE payers. A player can appear in several placement or price-tier rows.</p>
          <p>Total LTE ARPU divides recorded rewarded video and verified LTE purchase revenue by all participants. Revenue is in USD before store fees. Shared shop items, banners, ad tickets, test purchases and refunds are excluded. Several offers can share a price tier.</p>
        </div>
      </details>
    </div>`, csrf, { actions: filters(report) });
}
