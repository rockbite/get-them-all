import type { Breakdown, Comparison, ComparisonRow } from '../lteComparison';
import { html } from './html';

type Markup = ReturnType<typeof html>;

const placementNames: Record<string, string> = {
  event_income_boost: 'Income boost (×2)', event_blue_cash: 'Blue cash', event_balloon: 'Balloon',
  event_mini_offer: 'Super Door', event_away_earnings: 'Away earnings', event_package_action: 'Special event action',
};
const integer = new Intl.NumberFormat('en-US');
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const count = (n: number) => integer.format(n);
const quantity = (n: number, singular: string, plural = singular + 's') =>
  count(n) + ' ' + (n === 1 ? singular : plural);
const money = (n: number) => '$' + n.toFixed(2);
const percentage = (n: number) => (100 * n).toFixed(1) + '%';
const perUser = (n: number) => '$' + n.toFixed(3);
const frequency = (n: number) => n.toFixed(2);
const divide = (n: number, d: number) => d ? n / d : null;
const sum = (items: Breakdown[], field: 'usd' | 'count' | 'unpriced') =>
  items.reduce((total, item) => total + item[field], 0);

type Format = (value: number) => string;
interface Detail {
  name: string;
  value: number | null;
  detail: string;
}
interface Observation {
  value: number | null;
  summary: string;
  details: Detail[];
  adShare?: number;
  missing?: number;
}
interface Metric {
  key: string;
  label: string;
  format: Format;
  measure: (row: ComparisonRow) => Observation;
}

const participation: Metric = {
  key: 'participation', label: 'Estimated participation', format: percentage,
  measure: row => ({
    value: divide(row.participants, row.eligible),
    summary: count(row.participants) + ' of ' + quantity(row.eligible, 'eligible active player') + ' joined',
    details: [
      { name: 'Joined', value: divide(row.participants, row.eligible), detail: count(row.participants) },
      { name: 'Didn’t join', value: divide(row.eligible - row.participants, row.eligible), detail: count(row.eligible - row.participants) },
    ],
  }),
};

const arpu: Metric = {
  key: 'total', label: 'Total LTE ARPU', format: perUser,
  measure: row => {
    const ad = sum(row.ads, 'usd'), sales = sum(row.iap, 'usd');
    const all = [...row.ads, ...row.iap], missing = sum(all, 'unpriced');
    const revenue = (rows: Breakdown[]) => rows.length && sum(rows, 'unpriced') === sum(rows, 'count')
      ? null : divide(sum(rows, 'usd'), row.participants);
    return {
      value: revenue(all), adShare: ad + sales ? ad / (ad + sales) : 0, missing,
      summary: money(ad + sales) + ' recorded across ' + quantity(row.participants, 'participant'),
      details: [
        { name: 'Rewarded video', value: revenue(row.ads), detail: money(ad) },
        { name: 'In-app purchases', value: revenue(row.iap), detail: money(sales) },
      ],
    };
  },
};

type Measure = 'perParticipant' | 'conversion' | 'perViewer' | 'arpu' | 'arppu';
function breakdownMetric(source: 'ads' | 'iap', kind: Measure, label: string, format: Format): Metric {
  const rv = source === 'ads';
  return { key: kind, label, format, measure(row) {
    const items = row[source];
    function value(records: Breakdown[], users: number) {
      const total = sum(records, 'count');
      if (kind === 'perParticipant') return divide(total, row.participants);
      if (kind === 'perViewer') return divide(total, users);
      if (kind === 'conversion') return divide(users, row.participants);
      if (total && sum(records, 'unpriced') === total) return null;
      return divide(sum(records, 'usd'), kind === 'arppu' ? users : row.participants);
    }
    const people = rv ? row.viewers : row.payers;
    function describe(users: number, records: Breakdown[]) {
      const n = sum(records, 'count');
      return quantity(users, rv ? 'viewer' : 'payer') + ' · ' +
        (rv ? quantity(n, 'watch', 'watches') : quantity(n, 'purchase')) + ' · ' + money(sum(records, 'usd'));
    }
    const details = items.map(item => ({
      name: rv ? placementNames[item.key] ?? item.key : money(Number(item.key.split('_').pop()) / 100) + ' tier',
      value: value([item], item.users), detail: describe(item.users, [item]),
    })).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
    return { value: value(items, people), missing: sum(items, 'unpriced'), summary: describe(people, items), details };
  } };
}

const rv = [
  breakdownMetric('ads', 'perParticipant', 'RV per participant', frequency),
  breakdownMetric('ads', 'conversion', 'RV conversion', percentage),
  breakdownMetric('ads', 'arpu', 'RV ARPU', perUser),
  breakdownMetric('ads', 'perViewer', 'RV per viewer', frequency),
];
const iap = [
  breakdownMetric('iap', 'conversion', 'IAP conversion', percentage),
  breakdownMetric('iap', 'arppu', 'ARPPU', money),
  breakdownMetric('iap', 'arpu', 'IAP ARPU', perUser),
];

// Events with a value: the highest is best and the lowest worst. None when all values tie.
function extremes(data: Observation[]) {
  let best = -1, worst = -1;
  data.forEach((obs, i) => {
    if (obs.value === null) return;
    if (best < 0 || obs.value > (data[best]?.value ?? 0)) best = i;
    if (worst < 0 || obs.value < (data[worst]?.value ?? 0)) worst = i;
  });
  return best < 0 || data[best]?.value === data[worst]?.value ? { best: -1, worst: -1 } : { best, worst };
}

function observe(rows: ComparisonRow[], metric: Metric): Observation[] {
  return rows.map(row => {
    if (metric === participation || row.matched) return metric.measure(row);
    const summary = row.participants ? 'No participants matched to analytics.' : 'No participants in this selection.';
    return { value: null, summary, details: [] };
  });
}

interface Series { metric: Metric; data: Observation[]; best: number; worst: number }
interface Group { key: string; title: string; metrics: Series[]; active: Series }

function series(rows: ComparisonRow[], metric: Metric): Series {
  const data = observe(rows, metric);
  return { metric, data, ...extremes(data) };
}

function group(rows: ComparisonRow[], key: string, title: string, metrics: Metric[], selected?: string | null): Group {
  const all = metrics.map(metric => series(rows, metric));
  return { key, title, metrics: all, active: all.find(s => s.metric.key === selected) ?? all[0]! };
}

const rankOf = (s: Series, i: number) => i === s.best ? 'best' : i === s.worst ? 'worst' : '';
const shown = (s: Series, i: number) => {
  const value = s.data[i]?.value;
  return value === null || value === undefined ? '—' : s.metric.format(value);
};

// The breakdown of one metric for one event, shown in the drilldown after selecting its bar.
// What the drilldown shows for one bar: its value, how it moved, and its parts.
function breakdown(rows: ComparisonRow[], s: Series, i: number, key: string) {
  const row = rows[i]!, obs = s.data[i]!, { metric } = s;
  const max = Math.max(0, ...obs.details.map(item => item.value ?? 0)) || 1;
  const rank = rankOf(s, i);
  const by = ({ rv: 'By placement', iap: 'By price tier', arpu: 'By source' } as Record<string, string>)[key] ?? '';
  return html`<template>
    <div class="lte-focus">
      <button type="button" class="lte-back" data-overview>← Event overview</button>
      <small class="lte-focus-label">${metric.label}</small>
      <div class="lte-focus-value"><strong>${shown(s, i)}</strong>${rank ? html`<span class="lte-${rank}">${rank === 'best' ? '▲ Best' : '▼ Worst'} in range</span>` : ''}</div>
      ${change(s, i, rows)}
      <p>${obs.summary}</p>
    </div>
    ${by && obs.details.length ? html`<h3 class="lte-group">${by}</h3>` : ''}
    ${obs.details.map(item => html`<div class="lte-breakdown">
      <div><span>${item.name}</span><small>${item.detail}</small></div>
      <progress aria-label="${item.name}" max="${max}" value="${item.value ?? 0}"></progress>
      <strong>${item.value === null ? '—' : metric.format(item.value)}</strong>
    </div>`)}
    ${row.matched && !obs.details.length && (key === 'rv' || key === 'iap')
      ? html`<p class="empty">No ${key === 'rv' ? 'rewarded video watches' : 'LTE purchases'} in this selection.</p>` : ''}
    ${obs.missing ? html`<small class="lte-warning">${quantity(obs.missing, 'record')} without a USD value. Revenue includes priced records only.</small>` : ''}
    </template>`;
}

function plot(rows: ComparisonRow[], s: Series, g: Group) {
  const { metric, data } = s;
  const top = Math.max(0, ...data.map(p => p.value ?? 0));
  const ceiling = Math.max(top ? Number(top.toPrecision(2)) : 1, top);
  return html`<div class="lte-plot" data-plot="${metric.key}" ${s === g.active ? '' : 'hidden'}>
    ${rows.map((row, i) => {
      const obs = data[i]!, amount = shown(s, i);
      // A share of the plot box, as an SVG attribute: the admin CSP blocks inline styles.
      const height = obs.value ? Math.max(1, 100 * obs.value / ceiling) : 0;
      const rv = 100 * (obs.adShare ?? 1);
      const rank = rankOf(s, i);
      const label = row.title + ' · ' + date.format(row.start) + ' UTC · ' + metric.label + ' ' + amount +
        (rank ? ' · ' + rank + ' in range' : '') + ' · ' + obs.summary;
      return html`<div class="lte-cell" data-col="${row.id}">
        <button type="button" class="lte-bar" data-event="${row.id}" ${rank ? html`data-rank="${rank}"` : ''} aria-pressed="false"
          aria-controls="lte-drill" aria-label="${label}" title="${label}">
          <span class="lte-barbox"><strong>${rank === 'best' ? '▲ ' : rank === 'worst' ? '▼ ' : ''}${amount}</strong>
          <svg aria-hidden="true" height="${height.toFixed(1)}%" viewBox="0 0 48 100" preserveAspectRatio="none">
            <rect width="48" height="100"/>
            ${obs.adShare !== undefined ? html`<rect class="lte-rv-fill" width="48" y="${100 - rv}" height="${rv}"/>` : ''}
          </svg></span>
        </button>
        ${breakdown(rows, s, i, g.key)}
      </div>`;
    })}
  </div>`;
}

// The group title already names RV or IAP, so the chips drop that prefix.
const chip = (name: string) => name.replace(/^(RV|IAP) (.)/, (_, _group: string, first: string) => first.toUpperCase());

function label(g: Group) {
  return html`<div class="lte-label"><div class="lte-label-body">
    <h2>${g.title}</h2>
    ${g.metrics.length > 1 ? html`<div class="lte-chips" role="radiogroup" aria-label="${g.title} metric">
      ${g.metrics.map(s => html`<label><input type="radio" form="lte-filters" name="${g.key}" value="${s.metric.key}"
        ${s === g.active ? 'checked' : ''} data-metric>${chip(s.metric.label)}</label>`)}
    </div>` : ''}
  </div></div>`;
}

// Change from the previous event in the range, or nothing for the first event.
function change(s: Series, i: number, against?: ComparisonRow[]) {
  const now = s.data[i]?.value, before = s.data[i - 1]?.value;
  if (!i || now === null || now === undefined || before === null || before === undefined) return html`<small></small>`;
  const diff = now - before;
  const text = s.metric.format(Math.abs(diff));
  const amount = s.metric.format === percentage ? text.replace('%', ' pt') : text;
  return html`<small class="${diff > 0 ? 'lte-up' : diff < 0 ? 'lte-down' : ''}">${diff > 0 ? '▲' : diff < 0 ? '▼' : '='} ${amount}${against ? ' vs ' + against[i - 1]!.title : ''}</small>`;
}

function kpi(name: string, value: string, note: Markup) {
  return html`<div><dt title="${name}">${name}</dt><dd>${value}</dd>${note}</div>`;
}

function progression(stage: ComparisonRow | undefined) {
  if (!stage) return html`<p class="empty">Stage progression appears once the event is complete.</p>`;
  const { reach } = stage, last = reach.length - 1, entrants = reach[0] || 1;
  const share = (i: number) => (reach[i] ?? 0) / entrants;
  const half = Math.max(1, Math.round(last / 2));
  const early = last >= 20 ? 10 : Math.max(1, Math.round(last / 4));
  const points = reach.map((_, i) => (last ? 100 * i / last : 0).toFixed(2) + ',' + (100 - 98 * share(i)).toFixed(2)).join(' ');
  return html`<svg class="lte-reach" viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
      aria-label="${'Share of participants reaching each stage, from entry to stage ' + last}">
      <polygon points="0,100 ${points} 100,100"/><polyline points="${points}"/>
    </svg>
    <div class="lte-reach-axis"><span>Entry</span><span>Stage ${half}</span><span>Stage ${last}</span></div>
    <dl class="lte-milestones">
      <div><dt>Stage ${early}</dt><dd>${percentage(share(early))}</dd></div>
      <div><dt>Stage ${half}</dt><dd>${percentage(share(half))}</dd></div>
      <div><dt>Finished</dt><dd>${percentage(share(last))}</dd></div>
    </dl>`;
}

function drill(report: Comparison, groups: Group[], row: ComparisonRow, i: number, canManageEvents: boolean) {
  const [joined, revenue, rv, iap] = groups as [Group, Group, Group, Group];
  const arpu = revenue.active.data[i]!, rvShare = arpu.adShare ?? 0;
  const ad = sum(row.ads, 'usd'), sales = sum(row.iap, 'usd');
  const stage = report.stages.find(s => s.id === row.id);
  const window = report.elapsed ? 'First ' + quantity(report.hours, 'hour') : 'Full event';
  const first = (g: Group) => g.metrics[0]!;
  return html`<template data-drill="${row.id}">
    <div class="lte-drill-head">
      <div>
        <small class="lte-eyebrow">${window}</small>
        <h2>${row.title}</h2>
        <div class="lte-period">${date.formatRange(row.start, row.through)}${stage ? ' · ' + quantity(stage.reach.length - 1, 'stage') : ''}${row.id === report.live?.id ? html` · <b>Live</b>` : ''}</div>
      </div>
      <div class="lte-step">
        <button type="button" class="ghost small" data-step="-1" aria-label="Previous event">←</button>
        <button type="button" class="ghost small" data-step="1" aria-label="Next event">→</button>
      </div>
    </div>
    <div data-focus></div>
    <dl class="lte-kpis" data-show="overview">
      ${kpi('Participation', shown(joined.active, i), change(joined.active, i))}
      ${kpi('Joined', count(row.participants), html`<small>of ${count(row.eligible)} eligible</small>`)}
      ${kpi('Total LTE ARPU', shown(revenue.active, i), change(revenue.active, i))}
      ${kpi('Revenue', money(ad + sales), html`<small></small>`)}
      ${kpi(first(rv).metric.label, shown(first(rv), i), change(first(rv), i))}
      ${kpi(first(iap).metric.label, shown(first(iap), i), change(first(iap), i))}
    </dl>
    ${i ? html`<p class="lte-note" data-show="overview">Changes compare with ${report.bars[i - 1]!.title}.</p>` : ''}
    ${arpu.value ? html`<div data-show="overview"><h3 class="lte-group">Revenue split</h3>
      <svg class="lte-split" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
        <rect width="${100 * rvShare}" height="10"/><rect class="lte-iap-fill" x="${100 * rvShare}" width="${100 - 100 * rvShare}" height="10"/>
      </svg>
      <div class="lte-split-legend"><span><i class="lte-dot lte-dot-rv"></i>RV ${percentage(rvShare)} · ${money(ad)}</span><span><i class="lte-dot lte-dot-iap"></i>IAP ${percentage(1 - rvShare)} · ${money(sales)}</span></div></div>` : ''}
    <div data-show="overview participation"><h3 class="lte-group">Stage progression <small>Share of participants</small></h3>
    ${progression(stage)}</div>
    <div class="lte-drill-foot">
      ${canManageEvents ? html`<a href="/admin/occurrences/${row.id}">Open event report →</a>` : ''}
      <small>${quantity(row.participants, 'participant')} · ${count(row.matched)} matched to analytics</small>
    </div>
  </template>`;
}

export function lteCharts(report: Comparison, canManageEvents: boolean) {
  const rows = report.bars, liveId = report.live?.id;
  const groups = [
    group(rows, 'participation', 'Participation', [participation]),
    group(rows, 'arpu', 'Total LTE ARPU', [arpu]),
    group(rows, 'rv', 'Rewarded video', rv, report.rvMetric),
    group(rows, 'iap', 'In-app purchases', iap, report.iapMetric),
  ];
  return html`<div class="lte-dashboard"><div class="lte-board">
    <div class="lte-caption">
      <div class="lte-key"><span>RV</span><span>IAP</span></div>
      <div class="lte-navigation">
        <button type="button" class="ghost small" data-earlier hidden>← Earlier</button>
        <small data-range></small>
        <button type="button" class="ghost small" data-later hidden>Later →</button>
      </div>
    </div>
    <div class="lte-chart lte-scroll">
      ${groups.map(g => html`<div class="lte-row lte-${g.key}" data-lte-row="${g.key}">
        ${label(g)}
        ${g.metrics.map(s => plot(rows, s, g))}
      </div>`)}
      <div class="lte-row lte-ticks">
        <div class="lte-label"></div>
        ${rows.map(row => html`<div class="lte-cell" data-col="${row.id}">
          <button type="button" class="lte-tick" data-event="${row.id}" aria-pressed="false" aria-controls="lte-drill">
            <strong>${row.title}</strong>
            <span>${date.format(row.start)}${row.id === liveId ? html` <b>Live</b>` : ''}</span>
          </button>
        </div>`)}
      </div>
    </div>
    <div class="lte-side"><aside class="lte-drill" id="lte-drill" aria-live="polite" aria-label="Event details"></aside></div>
    ${rows.map((row, i) => drill(report, groups, row, i, canManageEvents))}
  </div></div>`;
}

const lineColors = ['#75c9bc', '#f4af75', '#92b4ff', '#d3a2f6', '#f48696', '#ced986', '#70c3ed', '#f2ca96'];
export function stagePlot(rows: ComparisonRow[]) {
  const max = Math.max(1, ...rows.map(row => row.reach.length - 1));
  const x = (stage: number) => 52 + 920 * stage / max;
  const y = (fraction: number) => 225 - 206 * fraction;
  const ticks = Array.from({ length: Math.min(max, 10) + 1 }, (_, n) => Math.round(n * max / Math.min(max, 10)));
  const color = (index: number) => lineColors[index % lineColors.length];
  return html`<section class="lte-stages">
    <div class="panel-head"><h2>Stage progression</h2><span class="lte-mode-label">Full event</span></div>
    <p class="hint">Share of participants who reached each stage. Each line ends at that event’s last stage.</p>
    ${!rows.length ? html`<p class="empty">No completed events with participants in this selection.</p>` : html`
      <div class="lte-stage-scroll">
        <svg viewBox="0 0 1000 260" tabindex="0" role="img" aria-label="Percentage of participants reaching each stage. Use arrow keys to inspect stages." data-max="${max}">
          ${[0, 0.25, 0.5, 0.75, 1].map(n => html`<line x1="52" x2="972" y1="${y(n)}" y2="${y(n)}"/>
            <text text-anchor="end" x="42" y="${y(n) + 4}">${n * 100}%</text>`)}
          ${ticks.map(n => html`<text text-anchor="middle" x="${x(n)}" y="248">${n || 'Entry'}</text>`)}
          ${rows.map(({ id, reach }, i) => html`<polyline data-line="${id}" stroke="${color(i)}" fill="none"
            points="${reach.map((n, stage) => x(stage) + ',' + y(n / reach[0])).join(' ')}"/>`)}
          <line class="lte-guide" x1="52" x2="52" y1="19" y2="225"/>
        </svg>
      </div>
      <div class="lte-readout"><strong data-stage-label>Entry</strong><small>Reached / participants</small></div>
      <div class="lte-lines">${rows.map((row, i) => html`<button type="button" data-line-toggle="${row.id}"
        aria-pressed="true" data-reach="${row.reach.join(',')}"><svg width="16" height="10" aria-hidden="true"><rect y="3" width="16" height="4" rx="2" fill="${color(i)}"/></svg>
        <span>${row.title} · ${date.format(row.start)}</span>
        <small>${count(row.reach[0])} / ${count(row.reach[0])}</small><b>100%</b>
      </button>`)}</div>`}
    </section>`;
}
