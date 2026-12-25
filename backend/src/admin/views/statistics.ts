import type { DailyStatistics, StatisticsFilter } from '../dailyStatistics';
import { countries } from '../../../../src/shared/countries';
import { hidden, html, page } from './html';

type Metric = 'arpu' | 'arpdau' | 'revenue' | 'installs' | 'dau';
type Values = DailyStatistics['forecast'];
const metrics: [Metric, string][] = [['arpu', 'Lifetime ARPU'], ['arpdau', 'ARPDAU'], ['revenue', 'Revenue'], ['installs', 'New installs'], ['dau', 'Daily active users']];
const asOf = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Yerevan', dateStyle: 'medium', timeStyle: 'short' });
const shortDay = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const count = new Intl.NumberFormat('en-US');
function value(row: Values, metric: Metric) {
  if (metric === 'arpu') {
    const lifetime = row.lifetime;
    return lifetime?.users && lifetime.revenue !== null ? lifetime.revenue / lifetime.users : null;
  }
  return metric === 'arpdau' ? (row.dau && row.revenue !== null ? row.revenue / row.dau : null) : row[metric];
}
type PlotMetric = Metric | 'retention';
function format(v: number | null, metric: PlotMetric) {
  if (v === null) return '—';
  if (metric === 'retention') return (100 * v).toFixed(1) + '%';
  if (metric === 'arpdau' || metric === 'arpu') return '$' + v.toFixed(3);
  if (metric === 'revenue') return '$' + v.toFixed(2);
  return count.format(v);
}

interface PlotPoint { label: string; tick: string; value: number | null; cohort?: number; retained?: number }
function plot(points: PlotPoint[], metric: PlotMetric, title: string, forecast?: number | null, ticks?: number[]) {
  const last = points.length - 1, values = points.map(p => p.value);
  const max = metric === 'retention' ? 1 : Math.max(...values.map(v => v ?? 0), forecast ?? 0) || 1;
  const left = 65, right = 489, top = 15, bottom = 158;
  const x = (i: number) => last ? left + i / last * (right - left) : right;
  const y = (v: number) => bottom - (v / max) * (bottom - top);
  // Missing ARPDAU on a zero-player day breaks the recorded line.
  const line = values.map((v, i) => v === null ? '' :
    (i === 0 || values[i - 1] === null ? 'M' : 'L') + x(i) + ' ' + y(v)).join(' ');
  const previous = values[last - 1];
  const labels = ticks ?? [...new Set(Array.from({ length: 4 }, (_, i) => Math.round(i * last / 3)))];
  const grid = [0, max / 2, max].filter(v => (metric !== 'installs' && metric !== 'dau') || Number.isInteger(v));
  return html`<div class="statistics-plot"><svg tabindex="0" viewBox="0 0 524 189" role="img" aria-label="${title}">
    ${grid.map(v => html`<line class="stats-grid" x1="${left}" x2="${right}" y1="${y(v)}" y2="${y(v)}"/>
      <text x="${left - 7}" y="${y(v) + 4}" text-anchor="end">${format(v, metric)}</text>`)}
    <path class="stats-line" d="${line}"/>
    ${previous != null && forecast != null ? html`<line class="stats-projection" x1="${x(last - 1)}" y1="${y(previous)}" x2="${x(last)}" y2="${y(forecast)}"/>` : ''}
    <line class="stats-guide" y1="${top}" y2="${bottom}" hidden/>
    ${values.map((v, i) => html`<g data-stats-day="${points[i]!.label}" data-retained="${points[i]!.retained === undefined ? '' : count.format(points[i]!.retained)}" data-cohort="${points[i]!.cohort === undefined ? '' : count.format(points[i]!.cohort)}" data-x="${x(i)}" data-value="${format(v, metric)}">
      ${v === null ? '' : html`<circle class="stats-point" cx="${x(i)}" cy="${y(v)}" r="${i === last ? 4 : 2.5}"/>`}</g>`)}
    ${forecast != null ? html`<circle class="stats-estimate" cx="${x(last)}" cy="${y(forecast)}" r="4"/>` : ''}
    ${labels.map(i => html`<text x="${x(i)}" y="181" text-anchor="middle">${points[i]!.tick}</text>`)}
    </svg><div class="stats-tooltip" role="status" hidden><strong></strong>
    <div class="stats-tooltip-row"><span>${metric === 'retention' ? 'Retention' : forecast === undefined ? 'LTV' : 'Recorded'}</span><b data-recorded></b></div>
    ${metric === 'retention' ? html`<div class="stats-tooltip-row"><span>Active players</span><b data-retained-count></b></div>` : ''}
    ${forecast === undefined ? html`<div class="stats-tooltip-row"><span>Eligible installs</span><b data-cohort-count></b></div>`
      : html`<div class="stats-tooltip-row" data-estimate-row><span>End-of-day estimate</span><b>${format(forecast, metric)}</b></div>`}
    </div></div>`;
}

function chart(report: DailyStatistics, metric: Metric, title: string) {
  const points = report.days.map(row => ({ label: row.day, tick: shortDay.format(Date.parse(row.day)), value: value(row, metric) }));
  const current = points.at(-1)!.value, forecast = value(report.forecast, metric);
  return html`<section class="statistics-card"><h2>${title}</h2>
    <dl><div><dt>Recorded</dt><dd>${format(current, metric)}</dd></div>
    <div><dt>End-of-day estimate</dt><dd>${format(forecast, metric)}</dd></div></dl>
    ${plot(points, metric, title + ' by day', forecast)}</section>`;
}

function seniorityChart(report: DailyStatistics) {
  const points = (report.ltvUtc ?? []).map(p => ({
    label: `Through D${p.day} UTC`, tick: `D${p.day}`, value: p.revenue / p.users, cohort: p.users,
  }));
  const labelEvery = Math.max(1, Math.ceil(points.length / 7));
  const ticks = points.flatMap((_, i) => i % labelEvery === 0 ? [i] : []);
  const milestones = points.slice(0, 2);
  return html`<section class="statistics-card"><h2>LTV by seniority</h2>
    <p class="hint">Cumulative ad and purchase revenue per eligible install. D0 ends at UTC midnight after first open. Each point follows the same players, including nonpayers and players who updated.</p>
    ${milestones.length ? html`<dl>${milestones.map(p => html`<div><dt>${p.tick} LTV</dt><dd>${format(p.value, 'arpu')}</dd></div>`)}</dl>` : ''}
    ${points.length ? plot(points, 'arpu', 'Lifetime value by UTC day since first open', undefined, ticks)
      : html`<p class="empty">${report.ltvUtc ? 'No completed UTC day has reached 140 eligible installs yet.' : 'Waiting for the first seniority report.'}</p>`}
    <small>Latest completed UTC day with at least 140 eligible installs${points.length ? ` · ${count.format(points[0]!.cohort)} installs through ${points.at(-1)!.tick}` : ''}</small></section>`;
}

function retentionChart(report: DailyStatistics) {
  const points = (report.retentionUtc ?? []).map(p => ({
    label: p.day === 0 ? 'D0 · install baseline' : `D${p.day} · UTC return day`, tick: `D${p.day}`,
    value: p.retained / p.users, retained: p.retained, cohort: p.users,
  }));
  const ticks = points.flatMap((_, i) => i % Math.max(1, Math.ceil(points.length / 7)) === 0 ? [i] : []);
  return html`<section class="statistics-card"><h2>Retention by day</h2>
    <p class="hint">D0 includes every eligible install and starts at 100%. D1 counts players with a non-purchase event on the UTC date after first open. From D1 onward, each point divides returns on that exact day by installs whose full UTC day has ended. The version filter uses the install build, so players who update still count.</p>
    ${points.length ? plot(points, 'retention', 'Player retention by day since install', undefined, ticks)
      : html`<p class="empty">${report.retentionUtc ? 'No completed UTC day has reached 120 eligible installs yet.' : 'Waiting for the first retention report.'}</p>`}
    <small>Completed UTC days only · Minimum 120 eligible players per point</small></section>`;
}

const names = new Intl.DisplayNames(['en'], { type: 'region' });
const countryOptions = countries.map(code => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, 'en'));

function filters(filter: StatisticsFilter, csrf?: string) {
  if (!filter.versions.length) return '';
  // An empty version field distinguishes clearing every checkbox from opening the default report.
  const fields = csrf ? html`${hidden('csrf', csrf)}${hidden('versions', filter.versions.join(','))}` : hidden('version', '');
  return html`<link rel="stylesheet" href="/admin/assets/statistics-filter.css">
    <script defer src="/admin/assets/tom-select.js"></script>
    <form class="statistics-versions" method="${csrf ? 'post' : 'get'}" action="${csrf ? '/admin/statistics/versions' : '/admin/statistics'}">
    ${fields}
    <fieldset><legend>App versions</legend><div class="version-options">
    ${filter.versions.map(v => html`<label><input type="checkbox" ${csrf ? html`name="version_${v}"` : html`name="version" value="${v}"`} ${filter.excluded.includes(v) ? '' : 'checked'}><span>${v}</span></label>`)}
    </div></fieldset>
    <div class="geo-row"><label for="statistics-countries">Countries</label>
    <select id="statistics-countries" multiple autocomplete="off" data-placeholder="All countries">
      ${countryOptions.map(({code, name}) => html`<option value="${code}" ${filter.countries.includes(code) ? 'selected' : ''}>${name}</option>`)}
    </select>${hidden('countries', filter.countries.join(','))}
    <button type="submit" class="primary">Apply filters</button>
    ${csrf ? '' : html`<a href="/admin/statistics">Reset filters</a>`}</div></form>`;
}

export function statisticsPage(report: DailyStatistics | null, now: Date, csrf: string, filter: StatisticsFilter, persist: boolean) {
  const selector = filters(filter, persist ? csrf : undefined);
  const empty = filter.versions.length > 0 && filter.versions.every(v => filter.excluded.includes(v));
  const mature = empty ? 0 : report?.matureUsers24h;
  const cohort = html`<section class="statistics-cohort" aria-label="Selected cohort">
    <strong>${mature === undefined ? '—' : count.format(mature)}</strong>
    <div><h2>Users with 24h of data</h2><p class="hint">First opened at least 24 hours before the report cutoff, by install version and country.</p></div>
  </section>`;
  if (!report) {
    return page('Statistics', html`${selector}${cohort}${empty
      ? html`<p class="empty">Select an app version and apply the filter to see statistics.</p>`
      : html`<p class="empty" data-statistics-pending>Preparing statistics for the selected filters…</p>`}`, csrf);
  }
  const last = report.days.at(-1)!;
  const end = Date.parse(last.day + 'T00:00:00+04:00') + 86400000;
  const minutes = Math.ceil((end - report.checked) / 60000);
  return page('Statistics', html`
    ${selector}${cohort}<div class="statistics-status" data-refresh-event><span>Recorded through <strong>${asOf.format(report.checked)} Yerevan</strong> ·
    ${Math.floor(minutes / 60)}h ${minutes % 60}m remained at update</span>
    ${+now - report.checked > 35 * 60000 ? html`<span class="badge warn">Update delayed</span>` : ''}</div>
    <div class="statistics-key"><span>Recorded</span><span>End-of-day estimate</span></div>
    <div class="statistics-grid">${metrics.map(([m, title]) => chart(report, m, title))}${seniorityChart(report)}${retentionChart(report)}</div>
    <p class="hint">Estimates use the median share recorded by this time over the previous three days. At least two days with a measurable baseline are required. Lifetime ARPU divides revenue since launch by distinct players active on eligible versions through that date. ARPDAU divides that day’s revenue by that day’s active players.</p>
    <details><summary>Daily figures</summary><div class="table-wrap"><table><thead><tr><th>Yerevan date</th>
    ${metrics.map(([,title]) => html`<th class="num">${title}</th>`)}</tr></thead><tbody>
    ${[...report.days].reverse().map(row => html`<tr><th scope="row">${row.day}${row === last ? ' · partial' : ''}</th>
    ${metrics.map(([m]) => html`<td class="num">${format(value(row,m),m)}</td>`)}</tr>`)}
    </tbody></table></div></details>`, csrf, { meta: html`${filter.countries.length ? filter.countries.map(c => names.of(c)).join(', ') : 'All countries'} · USD before store fees` });
}
