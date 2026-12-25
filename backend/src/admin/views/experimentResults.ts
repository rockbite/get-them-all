import type { Experiment } from '../../experiments/model';
import { describe, dueAt, GRACE_HOURS, HOUR, LOOK_HOURS, PREVIEW_HOURS } from '../../experiments/results/goals';
import { binomialBounds } from '../../experiments/results/sparse';
import { compare, compareWithFactor, forecast, MAX_EXCLUDED_SHARE, mean, type Moment } from '../../experiments/results/statistics';
import { badge, html, shortTime } from './html';
import { families, goalForm, hourLabel, levelPlace, plural, type ResultPlan } from './experimentGoals';
import { method, type ResultsView, type ResultWindow } from './experimentReport';

type Markup = ReturnType<typeof html>;

type Verdict = 'up' | 'down' | 'flat' | 'check' | 'wait' | 'pending' | 'hint-up' | 'hint-down';
type Compared = Exclude<ReturnType<typeof compare>, { reason: string }>;
interface Cell {
  verdict: Verdict;
  m?: Moment;
  observed: number | null;
  delta: number | null;
  /** Difference, interval and point relative to the baseline value. */
  lift: number | null;
  low: number | null;
  high: number | null;
  result?: Compared;
  reason?: string;
  significance?: string;
  forecast?: Markup | string;
}
interface Row {
  key: string;
  label: string;
  unit: string;
  family: string;
  window: ResultWindow;
  windowName: string;
  cells: Cell[];
  next: number;
  overdue: boolean;
}
const familyNames: Record<string, string> = {
  retention: 'Retention',
  revenue: 'Revenue and purchases',
  rewarded: 'Rewarded video',
  interstitial: 'Interstitials',
  funnel: 'Level funnels',
};
function familyOf(key: string) {
  const plain = key.replace(/^install_/, '');
  if (plain.startsWith('level_')) return 'funnel';
  return families.find((f) => f.test(plain))?.id ?? 'revenue';
}
/** Measures that condition on an outcome the treatment can change. */
const subgroup = (key: string) => key === 'rppu' || key.endsWith('_frequency') || key.endsWith('_previous');
const shortReasons: Record<string, string> = {
  'Waiting for more independent players or outcomes': 'Needs more data',
  'Too few players account for most of the outcome': 'A few players dominate',
  'Too many conflicting installs': 'Too many excluded',
  'No measurable variation': 'No variation',
};

const probability = (x: number) => (x < 0.000001 ? '<0.000001' : x.toPrecision(3));
function value(x: number | null, unit: string, diff = false) {
  if (x === null) return '—';
  const sign = diff ? (x > 0 ? '+' : x < 0 ? '−' : '') : '';
  const a = diff ? Math.abs(x) : x;
  if (unit === 'rate') return sign + (100 * a).toFixed(2) + (diff ? ' pp' : '%');
  return sign + (unit === 'usd' ? '$' : '') + Number(a.toPrecision(4)).toLocaleString('en-US', { maximumFractionDigits: 8 });
}
function percent(x: number | null) {
  if (x === null) return '—';
  const a = Math.abs(100 * x);
  return (x > 0 ? '+' : x < 0 ? '−' : '') + (a < 10 ? a.toFixed(1) : a.toFixed(0)) + '%';
}
const wait = (ms: number) => (ms > 48 * HOUR ? plural(Math.round(ms / (24 * HOUR)), 'day') : plural(Math.ceil(ms / HOUR), 'hour'));
const windowName = (w: ResultWindow) => (w.from_hour ? describe(w.goals[0]).label + ' window' : 'First ' + w.to_hour + ' hours');

function nextPublication(e: Experiment, w: ResultWindow) {
  const start = +e.started_at!;
  const cadence = w.preliminary ? PREVIEW_HOURS : LOOK_HOURS;
  const cut = Math.max(start, Math.min(start + (w.look + 1) * cadence * HOUR,
    e.stopped_at ? +e.stopped_at - w.to_hour * HOUR : Infinity));
  const end = Math.min(cut + w.to_hour * HOUR, e.stopped_at ? +e.stopped_at : Infinity);
  // Each UTC hour of preview telemetry freezes one hour after the shard closes.
  return w.preliminary ? (Math.ceil(end / HOUR) + 1) * HOUR : end + GRACE_HOURS * HOUR;
}

/* p-values: a short label, a strength class and a plain-language tooltip. */
const STRONG = 0.01,
  SOME = 0.05;
// Rounded down so a value just under a threshold never reads as the threshold itself.
function pShort(p: number) {
  if (p < 0.001) return '<0.001';
  const digits = p < 0.1 ? 3 : 2;
  return (Math.floor(p * 10 ** digits) / 10 ** digits).toFixed(digits);
}
const strength = (p: number) => (p < STRONG ? 'strong' : p <= SOME ? 'some' : 'none');
const strengthWords = { strong: 'strong evidence of a real difference', some: 'some evidence of a real difference', none: 'could easily be chance' };
function pChip(p: number, kind: 'p' | 'adj', quiet = false) {
  const s = strength(p);
  const what =
    kind === 'adj'
      ? 'Adjusted p, corrected for every goal and every look'
      : 'Nominal p for this one comparison, without correction';
  return html`<span class="p-chip ${quiet ? 'quiet' : s}" title="${what}: ${probability(p)} · ${strengthWords[s]}">${kind === 'adj' ? 'adj. p' : 'p'} ${pShort(p)}</span>`;
}
const reasonHelp: Record<string, string> = {
  'Too many conflicting installs': `More than ${MAX_EXCLUDED_SHARE * 100}% of a group's players have installs that do not match their account, so leaving them out could bias the result.`,
  'Waiting for more independent players or outcomes': 'Too few players or outcomes for a reliable test yet.',
  'Too few players account for most of the outcome': 'A handful of players drive most of this value, so the test would be unreliable.',
  'No measurable variation': 'Every player has the same value, so there is nothing to test.',
};
function reasonChip(reason: string) {
  return html`<span class="reason-chip ${reason === 'Too many conflicting installs' ? 'data' : ''}" title="${reasonHelp[reason] ?? reason}">${shortReasons[reason] ?? reason}</span>`;
}
function sampleNote(m?: Moment) {
  if (!m) return '';
  // A few excluded players do not change the result, so they stay in the tooltip.
  const excluded = m.ambiguous ? `${plural(m.ambiguous, 'player')} left out: installs do not match their account` : '';
  return html`<span class="n" title="${excluded}">${plural(m.n, 'player')}${m.missing ? html` · <span class="excluded" title="Revenue and lift use recorded USD amounts only. Events without a price are skipped, and their installs still count.">${m.missing} unpriced</span>` : ''}</span>`;
}

/** A short guide to the numbers, written for readers who do not use p-values every day. */
function pGuide(kind: 'scheduled' | 'preview') {
  return html`<div class="p-guide" role="note">
    <div class="p-scale" aria-label="How to read p">
      <span class="p-guide-title">${kind === 'scheduled' ? 'Reading adj. p' : 'Reading p'}</span>
      <span class="p-step"><span class="p-chip strong">&lt; 0.01</span>strong evidence</span>
      <span class="p-step"><span class="p-chip some">0.01–0.05</span>some evidence</span>
      <span class="p-step"><span class="p-chip none">&gt; 0.05</span>could be chance</span>
    </div>
    <p>${kind === 'scheduled'
      ? html`p is how often a gap this big would show up if the groups were really the same. <b>Adj. p</b> also accounts for checking many goals many times, so only <b>adj. p ≤ 0.05</b> counts as a result.`
      : html`Hourly and uncorrected: with many goals checked every hour, some low p-values will appear by pure chance. Treat them as early hints and <b>decide on scheduled results</b>.`}</p>
  </div>`;
}

function previewRows(e: Experiment, w: ResultWindow, now: number): Row[] {
  const next = nextPublication(e, w);
  return w.goals.map((key, j) => {
    const { label, unit } = describe(key);
    const row: Row = { key, label, unit, family: familyOf(key), window: w, windowName: windowName(w), cells: [], next, overdue: next < now };
    if (!w.look) return row;
    const ref = w.published[0][j];
    const baseline = mean(ref);
    row.cells = e.groups.map((_, i) => {
      const m = w.published[i][j];
      const observed = mean(m);
      const delta = baseline !== null && observed !== null ? observed - baseline : null;
      const relative = (x: number | null) => (baseline && x !== null ? x / baseline : null);
      const cell: Cell = { verdict: 'flat', m, observed, delta, lift: i ? relative(delta) : null, low: null, high: null };
      if (!i) return cell;
      const result = compareWithFactor(ref, m, unit === 'rate', 1);
      if ('reason' in result) return { ...cell, verdict: 'wait', reason: result.reason };
      return {
        ...cell,
        result,
        low: relative(result.low),
        high: relative(result.high),
        verdict: result.p <= SOME ? (result.delta > 0 ? 'hint-up' : 'hint-down') : 'flat',
      };
    });
    return row;
  });
}

function preliminaryResults(e: Experiment, windows: ResultWindow[], now: number, enrollment?: Record<string, number> | null) {
  if (!windows.length) return '';
  const blocks: Block[] = windows.map((w) => {
    const next = nextPublication(e, w);
    return {
      title: w.from_hour ? describe(w.goals[0]).label + ' · first hour of the return day' : 'First hour after enrollment',
      meta: html`${w.published_at ? html`<span>Updated ${shortTime(new Date(w.published_at))}</span>` : ''}${w.finished
        ? html`<span>Final</span>`
        : html`<span class="${next < now ? 'late' : ''}">${next < now ? 'Awaiting worker since' : 'Next'} ${shortTime(new Date(next))}</span>`}`,
      due: w.finished ? '' : next,
      rows: previewRows(e, w, now),
      waiting: w.look ? undefined : 'Waiting for the first observed hour.',
    };
  });
  return html`<section class="scorecard preview">
    <div class="panel-head">
      <h2>Preliminary results ${badge('muted', 'Hourly')}</h2>
      <span class="hint">Each player's first hour, refreshed every hour</span>
    </div>
    ${pGuide('preview')}
    ${resultsTable(e, blocks, 'preview', enrollment)}
  </section>`;
}

const GOALS_GRACE_HOURS = 24;
/** Goals chosen after a day of data could have been picked to fit it; earlier choices count as planned. */
const configuredLate = (e: Experiment, plan: ResultPlan) =>
  e.id < 0 || Boolean(e.started_at && +plan.configured_at > +e.started_at + GOALS_GRACE_HOURS * HOUR);

function analyse(windows: ResultWindow[], e: Experiment, plan: ResultPlan, now: number) {
  const tests = plan.goals.length * (e.groups.length - 1);
  const rows: Row[] = [];
  const meta = windows.map((w) => {
    const historical =
      configuredLate(e, plan) ||
      Boolean(w.finished && w.covered_until && +w.covered_until !== +e.started_at! + w.look * LOOK_HOURS * HOUR);
    const start = +e.started_at!,
      covered = w.covered_until ? +w.covered_until : start;
    const due = dueAt(covered, w.to_hour);
    const next = nextPublication(e, w);
    const n = w.look ? w.published.reduce((sum, arm) => sum + arm[0].assigned, 0) : 0;
    const totalShare = e.groups.reduce((sum, g) => sum + g.percent, 0);
    const mismatch =
      n >= 50 &&
      totalShare > 0 &&
      e.groups.some((g, i) => {
        const [lo, hi] = binomialBounds(w.published[i][0].assigned, n, 0.001 / (e.groups.length * w.look * (w.look + 1)));
        return g.percent / totalShare < lo || g.percent / totalShare > hi;
      });
    w.goals.forEach((key, j) => {
      const { label, unit } = describe(key);
      const row: Row = {
        key,
        label,
        unit,
        family: familyOf(key),
        window: w,
        windowName: windowName(w),
        cells: [],
        next,
        overdue: next < now,
      };
      rows.push(row);
      if (!w.look) {
        row.cells = e.groups.map(() => ({ verdict: 'pending', observed: null, delta: null, lift: null, low: null, high: null }));
        return;
      }
      const ref = w.published[0][j];
      const baseline = mean(ref);
      row.cells = e.groups.map((_, i) => {
        const m = w.published[i][j];
        const observed = mean(m);
        const delta = baseline !== null && observed !== null ? observed - baseline : null;
        const relative = (x: number | null) => (baseline && x !== null ? x / baseline : null);
        const cell: Cell = { verdict: 'flat', m, observed, delta, lift: i ? relative(delta) : null, low: null, high: null };
        if (!i) return cell;
        const result = compare(ref, m, unit === 'rate', tests, w.look);
        if ('reason' in result) return { ...cell, verdict: 'wait', reason: result.reason };
        const significant = result.adjusted <= 0.05;
        const eta =
          e.stopped_at || mismatch
            ? undefined
            : forecast(result, tests, w.look, due, ref, m, w.last_batch[0][j], w.last_batch[i][j]);
        return {
          ...cell,
          result,
          low: relative(result.low),
          high: relative(result.high),
          verdict: significant ? (mismatch ? 'check' : result.delta > 0 ? 'up' : 'down') : 'flat',
          significance: significant
            ? mismatch
              ? 'Check allocation'
              : historical
                ? 'Exploratory threshold crossed'
                : 'Significant'
            : 'Not statistically significant',
          forecast: mismatch
            ? 'Check allocation'
            : significant
              ? 'Threshold reached at this look'
              : e.stopped_at
                ? 'Experiment ended'
                : result.sparse
                  ? 'Too few outcomes to forecast'
                  : eta
                    ? html`${shortTime(eta)} · ${+eta > now ? 'in ' + wait(+eta - now) : 'refresh overdue'}`
                    : 'No reliable date within one year',
        };
      });
    });
    return { w, next, mismatch, historical };
  });
  return { rows, meta };
}

/* Interval bars share one symmetric scale per goal family. */
function niceCeil(v: number) {
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  return ([1, 2, 2.5, 5, 10].find((s) => s * exp >= v - 1e-12) ?? 10) * exp;
}
function familyScale(rows: Row[]) {
  const points: number[] = [],
    extents: number[] = [];
  for (const r of rows)
    for (const c of r.cells.slice(1)) {
      if (c.lift !== null && c.verdict !== 'wait') points.push(Math.abs(c.lift));
      if (c.low !== null && c.high !== null) extents.push(Math.max(Math.abs(c.low), Math.abs(c.high)));
    }
  if (!points.length) return 0;
  extents.sort((a, b) => a - b);
  // A sparse interval can be very wide; keep the common case readable and let outliers run to the edge.
  const typical = extents.length ? extents[Math.floor(0.75 * (extents.length - 1))] : 0;
  return niceCeil(Math.max(Math.max(...points) * 1.25, typical, 0.001));
}
const position = (v: number, scale: number) => 50 + 50 * Math.max(-1, Math.min(1, v / scale));
function intervalBar(c: Cell, scale: number) {
  if (!scale || c.lift === null) return '';
  const x = position(c.lift, scale);
  const range =
    c.low !== null && c.high !== null
      ? (() => {
          const a = position(c.low, scale),
            b = position(c.high, scale);
          return html`<rect class="ci-range" x="${a.toFixed(2)}%" y="5" width="${Math.max(0.6, b - a).toFixed(2)}%" height="6" rx="3" />`;
        })()
      : '';
  return html`<svg class="ci" width="100%" height="16" aria-hidden="true">
    <line class="ci-track" x1="0" x2="100%" y1="8" y2="8" />
    <line class="ci-zero" x1="50%" x2="50%" y1="1" y2="15" />
    ${range}
    <circle class="ci-point" cx="${x.toFixed(2)}%" cy="8" r="4" />
  </svg>`;
}
const verdictWords: Record<Verdict, string> = {
  up: 'Significantly higher',
  down: 'Significantly lower',
  flat: 'Not statistically significant',
  check: 'Significant, but allocation needs checking',
  wait: 'Not enough data yet',
  pending: 'Waiting for the first snapshot',
  'hint-up': 'Higher at nominal p below 0.05, exploratory',
  'hint-down': 'Lower at nominal p below 0.05, exploratory',
};
function changeCell(r: Row, c: Cell, scale: number, mode: 'scheduled' | 'preview') {
  const tip =
    c.result && c.low !== null && c.high !== null
      ? `${percent(c.lift)} vs baseline (${value(c.delta, r.unit, true)}) · 95% interval ${percent(c.low)} to ${percent(c.high)}`
      : '';
  if (c.verdict === 'pending')
    return html`<td class="cell pending">
      <small class="cell-note">${r.overdue ? 'First snapshot overdue · awaiting worker' : html`First snapshot ${shortTime(new Date(r.next))}`}</small>
    </td>`;
  const arrow = { up: '▲', down: '▼', check: '!', 'hint-up': '△', 'hint-down': '▽' }[c.verdict as string];
  return html`<td class="cell ${c.verdict}" title="${tip}">
    <div class="cell-top">
      <span class="lift">${arrow ? html`<span class="arrow" aria-hidden="true">${arrow}</span>` : ''}${c.lift !== null ? percent(c.lift) : value(c.delta, r.unit, true)}</span>
      ${c.lift !== null && c.delta !== null ? html`<span class="obs">${value(c.delta, r.unit, true)}</span>` : ''}
    </div>
    ${c.verdict === 'wait' ? '' : intervalBar(c, scale)}
    <div class="cell-foot">
      ${c.result
        ? mode === 'scheduled'
          ? html`${pChip(c.result.adjusted, 'adj')}${pChip(c.result.p, 'p', true)}`
          : pChip(c.result.p, 'p')
        : c.reason
          ? reasonChip(c.reason)
          : ''}
    </div>
    <span class="sr-only">${c.significance ?? verdictWords[c.verdict]}</span>
  </td>`;
}
function statCard(e: Experiment, r: Row, i: number) {
  const c = r.cells[i],
    m = c.m;
  const pairs: [string, unknown][] = [];
  if (m) {
    pairs.push(['Observed', value(c.observed, r.unit)]);
    pairs.push(['Eligible installs', m.y.toLocaleString('en-US')]);
    pairs.push(['Players', plural(m.n, 'player')]);
    pairs.push(['Assigned', m.assigned.toLocaleString('en-US')]);
    if (m.ambiguous) pairs.push(['Left out', plural(m.ambiguous, 'player') + ', installs do not match account']);
    if (m.missing) pairs.push(['Missing prices', m.missing.toLocaleString('en-US')]);
  }
  if (i) {
    if (c.delta !== null) pairs.push(['Difference', value(c.delta, r.unit, true)]);
    if (c.lift !== null) pairs.push(['Relative lift', percent(c.lift)]);
    if (c.result) {
      pairs.push(['95% interval', `${value(c.result.low, r.unit, true)} to ${value(c.result.high, r.unit, true)}`]);
      pairs.push(['p / adjusted p', `${probability(c.result.p)} / ${probability(c.result.adjusted)}`]);
      pairs.push(['Test', c.result.sparse ? 'Fisher exact' : 'Large-sample, player-clustered']);
      pairs.push(['Result', c.significance]);
      pairs.push(['80% power', c.forecast]);
    } else if (c.reason) pairs.push(['Result', c.reason]);
  }
  return html`<div class="stat-card">
    <h4><span class="swatch g${Math.min(i, 7)}" aria-hidden="true"></span>${e.groups[i].name}${i ? '' : html`<small>Baseline</small>`}</h4>
    ${pairs.length ? html`<dl>${pairs.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>` : html`<p class="empty">No snapshot yet.</p>`}
  </div>`;
}
interface Block {
  title: string;
  meta?: Markup | string;
  due?: number | '';
  rows: Row[];
  waiting?: string;
}
const subgroupNote = html`<abbr title="Measured among players who already did something the treatment can change. Read it with the matching per-install goal.">subgroup</abbr>`;
/** Goal, one value column per group, then one change column per variant. */
function resultsTable(e: Experiment, blocks: Block[], mode: 'scheduled' | 'preview', enrollment?: Record<string, number> | null) {
  const base = e.groups[0].name;
  const variants = e.groups.slice(1);
  const columns = 1 + e.groups.length + variants.length;
  const swatch = (i: number) => html`<span class="swatch g${Math.min(i, 7)}" aria-hidden="true"></span>`;
  const enrolled = (name: string) => (enrollment ? plural(enrollment[name] ?? 0, 'player') + ' in' : '');
  let index = 0;
  return html`<div class="table-wrap">
    <table class="results-table">
      <colgroup><col class="goal-col" />${e.groups.map(() => html`<col class="value-col" />`)}${variants.map(() => html`<col class="change-col" />`)}</colgroup>
      <thead>
        <tr>
          <th scope="col">Goal</th>
          ${e.groups.map(
            (g, i) =>
              html`<th scope="col" class="num">${swatch(i)}${g.name}<small>${[i ? '' : 'Baseline', enrolled(g.name)].filter(Boolean).join(' · ') || 'Variant'}</small></th>`,
          )}
          ${variants.map(
            (g, k) =>
              html`<th scope="col" class="change-head">${variants.length > 1 ? html`${swatch(k + 1)}${g.name}` : 'Change'}<small>${variants.length > 1 ? 'vs ' + base : g.name + ' vs ' + base}</small></th>`,
          )}
        </tr>
      </thead>
      ${blocks.map((b) => {
        const scale = familyScale(b.rows);
        return html`<tbody data-results-due="${b.due ?? ''}">
          <tr class="family-row">
            <th scope="rowgroup" colspan="${1 + e.groups.length}">${b.title}${b.meta ? html`<small class="window-meta">${b.meta}</small>` : ''}</th>
            ${variants.map(() => html`<td>${scale && !b.waiting ? html`<div class="ci-axis" aria-hidden="true"><span>${percent(-scale)}</span><span>0</span><span>${percent(scale)}</span></div>` : ''}</td>`)}
          </tr>
          ${b.waiting
            ? html`<tr class="waiting-row"><td colspan="${columns}"><p class="empty">${b.waiting}</p></td></tr>`
            : b.rows.map((r) => {
                const id = mode + '-goal-' + index++;
                const city = r.family === 'funnel' ? levelPlace(Number(r.key.split('_')[1])).city : '';
                const values = r.cells.map((c) =>
                  c.verdict === 'pending'
                    ? html`<td class="num value"><span class="obs">—</span></td>`
                    : html`<td class="num value"><span class="obs-strong">${value(c.observed, r.unit)}</span>${sampleNote(c.m)}</td>`,
                );
                const changes = r.cells.slice(1).map((c) => changeCell(r, c, scale, mode));
                if (mode === 'preview')
                  return html`<tr class="goal-row static">
                    <th scope="row"><span class="goal-name">${r.label}</span>${city || subgroup(r.key)
                      ? html`<small>${city}${city && subgroup(r.key) ? ' · ' : ''}${subgroup(r.key) ? subgroupNote : ''}</small>`
                      : ''}</th>
                    ${values}${changes}
                  </tr>`;
                return html`<tr class="goal-row">
                    <th scope="row">
                      <button type="button" class="row-toggle" aria-expanded="false" aria-controls="${id}">
                        <span class="goal-name">${r.label}</span>
                        <small>${city ? city + ' · ' : ''}${r.window.look ? (r.family === 'retention' ? 'Look ' + r.window.look : r.windowName + ' · look ' + r.window.look) : r.windowName}${subgroup(r.key) ? html` · ${subgroupNote}` : ''}</small>
                      </button>
                    </th>
                    ${values}${changes}
                  </tr>
                  <tr class="detail-row" id="${id}" hidden>
                    <td colspan="${columns}">
                      <p class="detail-window">
                        ${r.windowName}${r.window.look ? html` · look ${r.window.look}` : ''}${r.window.covered_until
                          ? html` · players enrolled before ${shortTime(r.window.covered_until)}`
                          : ''}
                      </p>
                      <div class="stat-grid">${e.groups.map((_, i) => statCard(e, r, i))}</div>
                    </td>
                  </tr>`;
              })}
        </tbody>`;
      })}
    </table>
  </div>`;
}

function scorecard(e: Experiment, rows: Row[], now: number, enrollment?: Record<string, number> | null) {
  if (!rows.some((r) => r.window.look)) {
    const next = Math.min(...rows.map((r) => r.next));
    return html`<section class="scorecard pending-strip" data-results-due="${next}">
      <div class="panel-head">
        <h2>Scheduled results</h2>
        <span class="hint">${next < now ? 'First snapshot overdue · awaiting worker' : html`First snapshot ${shortTime(new Date(next))} · in ${wait(next - now)}`}</span>
      </div>
      <p class="section-lede">Corrected verdicts for ${plural(rows.length, 'goal')} appear here once players finish the observation window.</p>
    </section>`;
  }
  const order = ['retention', 'revenue', 'rewarded', 'interstitial', 'funnel'];
  const blocks: Block[] = order
    .map((family) => ({ title: familyNames[family], rows: rows.filter((r) => r.family === family) }))
    .filter((b) => b.rows.length);
  return html`<section class="scorecard">
    <div class="panel-head">
      <h2>Scheduled results <span class="count">${rows.length}</span></h2>
      <div class="scorecard-tools">
        <span class="legend"><span class="key up">▲ Higher</span><span class="key down">▼ Lower</span><span class="key flat">Not significant</span><span class="key range">95% interval</span></span>
        <button type="button" class="small ghost" data-expand-all aria-pressed="false">Expand all</button>
      </div>
    </div>
    ${pGuide('scheduled')}
    ${resultsTable(e, blocks, 'scheduled', enrollment)}
  </section>`;
}

function summary(e: Experiment, rows: Row[], meta: ReturnType<typeof analyse>['meta'], enrollment?: Record<string, number> | null) {
  const published = meta.filter((x) => x.w.look);
  const latest = published
    .map((x) => x.w.published_at)
    .filter(Boolean)
    .sort()
    .at(-1);
  // Enrollment comes from the window that has seen the most players.
  const widest = published.sort(
    (a, b) => b.w.published.reduce((s, arm) => s + arm[0].assigned, 0) - a.w.published.reduce((s, arm) => s + arm[0].assigned, 0),
  )[0];
  const live = e.id > 0 && !widest;
  const assigned = widest ? widest.w.published.map((arm) => arm[0].assigned) : e.groups.map(g => enrollment?.[g.name] ?? 0);
  const total = assigned.reduce((s, n) => s + n, 0);
  const share = e.groups.reduce((s, g) => s + g.percent, 0);
  const mismatch = meta.some((x) => x.mismatch);
  return html`<section class="results-summary">
    <div class="panel-head">
      <h2>Summary</h2>
      <span class="hint">${latest ? html`Scheduled results updated ${shortTime(new Date(latest))}` : 'Waiting for the first scheduled result'}</span>
    </div>
    <div class="summary-grid">
      ${e.groups.slice(1).map((g, k) => {
        const i = k + 1;
        const cells = rows.map((r) => ({ r, c: r.cells[i] }));
        const of = (v: Verdict[]) => cells.filter(({ c }) => v.includes(c.verdict));
        const up = of(['up']),
          down = of(['down']),
          check = of(['check']);
        return html`<article class="verdict-card">
          <h3><span class="swatch g${Math.min(i, 7)}" aria-hidden="true"></span>${g.name}<small>vs ${e.groups[0].name}</small></h3>
          <ul class="tally">
            <li class="up"><b>${up.length}</b> higher</li>
            <li class="down"><b>${down.length}</b> lower</li>
            <li class="flat"><b>${of(['flat']).length}</b> inconclusive</li>
            <li class="wait"><b>${of(['wait', 'pending']).length}</b> waiting</li>
            ${check.length ? html`<li class="check"><b>${check.length}</b> to check</li>` : ''}
          </ul>
          ${up.length || down.length
            ? html`<ul class="movers">
                ${[...up, ...down].map(
                  ({ r, c }) =>
                    html`<li class="${c.verdict}"><span>${r.label}</span><b>${c.lift !== null ? percent(c.lift) : value(c.delta, r.unit, true)}</b></li>`,
                )}
              </ul>`
            : html`<p class="empty">${published.length ? 'No goal has crossed the adjusted significance threshold.' : 'Waiting for complete observation windows.'}</p>`}
        </article>`;
      })}
      <article class="enrollment-card">
        <h3>${live ? 'Current enrollment' : 'Enrollment in published snapshot'}${mismatch ? badge('failed', 'Ratio mismatch') : total >= 50 && !live ? badge('live', 'Ratio OK') : ''}</h3>
        ${total
          ? html`<table class="mini">
              <thead><tr><th>Group</th><th class="num">Players</th><th class="num">Share</th><th class="num">Target</th></tr></thead>
              <tbody>
                ${e.groups.map(
                  (g, i) =>
                    html`<tr>
                      <th scope="row"><span class="swatch g${Math.min(i, 7)}" aria-hidden="true"></span>${g.name}</th>
                      <td class="num">${(assigned[i] ?? 0).toLocaleString('en-US')}</td>
                      <td class="num">${((100 * (assigned[i] ?? 0)) / total).toFixed(1)}%</td>
                      <td class="num">${share ? ((100 * g.percent) / share).toFixed(1) + '%' : '—'}</td>
                    </tr>`,
                )}
              </tbody>
            </table>`
          : html`<p class="empty">${live ? 'No players enrolled yet.' : 'Counts appear with the first snapshot.'}</p>`}
      </article>
    </div>
  </section>`;
}

function retentionCurve(e: Experiment, rows: Row[]) {
  const points = rows
    .filter((r) => r.family === 'retention' && r.window.look && r.cells.every((c) => c.observed !== null))
    .map((r) => ({ day: Number(/(\d+)$/.exec(r.key)![1]), row: r }))
    .sort((a, b) => a.day - b.day);
  if (points.length < 2) return '';
  const W = 720,
    H = 196,
    left = 46,
    right = 158,
    top = 14,
    bottom = 30;
  const days = points.map((p) => p.day);
  const lo = Math.log(days[0]),
    hi = Math.log(days.at(-1)!);
  const x = (d: number) => left + ((Math.log(d) - lo) / (hi - lo || 1)) * (W - left - right);
  const peak = Math.max(...points.flatMap((p) => p.row.cells.map((c) => c.observed!))) * 1.05;
  const magnitude = Math.pow(10, Math.floor(Math.log10(peak / 4)));
  const step = ([1, 2, 5, 10].find((s) => s * magnitude >= peak / 4) ?? 10) * magnitude;
  const max = Math.ceil(peak / step - 1e-9) * step;
  const y = (v: number) => top + (1 - v / max) * (H - top - bottom);
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, k) => k * step);
  // Direct labels at the line ends, nudged apart so they never overlap.
  const ends = e.groups
    .map((g, i) => ({ name: g.name, i, y: y(points.at(-1)!.row.cells[i].observed!) }))
    .sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) ends[k].y = Math.max(ends[k].y, ends[k - 1].y + 14);
  const label = e.groups.length <= 4;
  return html`<section class="retention-chart">
    <div class="panel-head">
      <h2>Retention curve</h2>
      <ul class="chart-legend">
        ${e.groups.map(
          (g, i) => html`<li><span class="swatch line g${Math.min(i, 7)}" aria-hidden="true"></span>${g.name}${i ? '' : html`<small>baseline</small>`}</li>`,
        )}
      </ul>
    </div>
    <svg class="curve" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Retention by day for each group. The goals table lists every value.">
      ${ticks.map(
        (t) =>
          html`<line class="grid" x1="${left}" x2="${W - right}" y1="${y(t)}" y2="${y(t)}" /><text class="tick" x="${left - 8}" y="${y(t) + 4}" text-anchor="end">${+(100 * t).toFixed(1)}%</text>`,
      )}
      ${points.map(
        (p) => html`<text class="tick" x="${x(p.day)}" y="${H - 8}" text-anchor="middle">D${p.day}</text>`,
      )}
      ${e.groups.map(
        (_, i) =>
          html`<polyline class="series g${Math.min(i, 7)} ${i ? '' : 'base'}" points="${points.map((p) => `${x(p.day).toFixed(1)},${y(p.row.cells[i].observed!).toFixed(1)}`).join(' ')}" />`,
      )}
      ${e.groups.map((g, i) =>
        points.map(
          (p) =>
            html`<g class="dot g${Math.min(i, 7)}"><circle class="hit" cx="${x(p.day)}" cy="${y(p.row.cells[i].observed!)}" r="11" /><circle class="mark" cx="${x(p.day)}" cy="${y(p.row.cells[i].observed!)}" r="4" /><title>${g.name} · D${p.day}: ${value(p.row.cells[i].observed, 'rate')}${i && p.row.cells[i].lift !== null ? ' (' + percent(p.row.cells[i].lift) + ' vs ' + e.groups[0].name + ')' : ''}</title></g>`,
        ),
      )}
      ${label
        ? ends.map(
            (end) =>
              html`<text class="end-label" x="${x(points.at(-1)!.day) + 10}" y="${end.y + 4}">${end.name} ${value(points.at(-1)!.row.cells[end.i].observed, 'rate')}</text>`,
          )
        : ''}
    </svg>
  </section>`;
}

function snapshots(meta: ReturnType<typeof analyse>['meta'], now: number) {
  return html`<section class="snapshots">
    <div class="panel-head"><h2>Snapshots</h2><span class="hint">The worker publishes each window every ${LOOK_HOURS} hours once players finish it.</span></div>
    <table>
      <thead>
        <tr><th>Window</th><th>Goals</th><th class="num">Look</th><th>Cohort</th><th>Published</th><th>Next</th><th>Status</th></tr>
      </thead>
      <tbody>
        ${meta.map(
          ({ w, next }) => html`<tr data-results-due="${w.finished ? '' : next}">
            <th scope="row">${windowName(w)}</th>
            <td>${w.goals.length}</td>
            <td class="num">${w.look}</td>
            <td>${w.covered_until ? html`Enrolled before ${shortTime(w.covered_until)}` : html`<span class="muted">Waiting for the first complete observation window</span>`}</td>
            <td>${w.published_at ? shortTime(new Date(w.published_at)) : '—'}</td>
            <td>${w.finished ? '—' : shortTime(new Date(next))}</td>
            <td>${w.finished ? badge('muted', 'Final') : next < now ? badge('warn', 'Awaiting worker') : badge('scheduled', 'Scheduled')}</td>
          </tr>`,
        )}
      </tbody>
    </table>
  </section>`;
}

export function resultsBody({ e, plan, editToken, now, workerReady, enrollment, sizing }: ResultsView) {
  const late = plan && configuredLate(e, plan);
  const started = Boolean(plan && e.started_at);
  // The windows arrive as JSON, so their instants are strings until converted here.
  const windows = (plan?.windows ?? []).map((w) => ({ ...w, covered_until: w.covered_until && new Date(w.covered_until) }));
  const analysed = started ? analyse(windows.filter(w => !w.preliminary), e, plan!, now) : undefined;
  const hasResults = Boolean(analysed?.meta.some((x) => x.w.look));
  const previews = started ? preliminaryResults(e, windows.filter(w => w.preliminary), now, enrollment) : undefined;
  const mismatched = analysed?.meta.filter((x) => x.mismatch) ?? [];
  const editor = editToken && goalForm(plan, editToken, e.new_players_only, e.groups.length, hasResults, sizing);
  if (!plan && !editor) return html`<section><p class="empty">No results are available yet.</p></section>`;
  if (!plan)
    return html`<section class="goal-setup">
        <div class="panel-head"><h2>Set up results</h2></div>
        <p class="lede">Choose what to measure. Picking goals before enrollment opens keeps the results confirmatory; every extra goal asks a little more evidence of each comparison.</p>
        ${editor}
      </section>
      ${method(e)}`;
  return html`${e.id < 0 ? html`<div class="callout warn"><p><b>Exploratory results.</b> Goals for legacy experiments are chosen after the fact, so treat crossed thresholds as leads to confirm.</p></div>` : ''}
    ${editor && !workerReady ? html`<div class="callout"><p>The analytics worker key has not been configured on this dashboard, so no new snapshots will arrive.</p></div>` : ''}
    ${mismatched.length
      ? html`<div class="callout danger"><p><b>Sample ratio mismatch.</b> In ${mismatched.map((x) => windowName(x.w)).join(', ')}, the assigned player counts differ from the configured traffic shares. Investigate allocation before using these comparisons.</p></div>`
      : ''}
    ${analysed
      ? hasResults
        ? html`${summary(e, analysed.rows, analysed.meta, enrollment)}${retentionCurve(e, analysed.rows)}${scorecard(e, analysed.rows, now, enrollment)}${previews}${snapshots(analysed.meta, now)}`
        : html`${previews}${scorecard(e, analysed.rows, now, enrollment)}`
      : html`<section>
          <div class="panel-head"><h2>Selected goals</h2><span class="count">${plan.goals.length}</span></div>
          <ul class="goal-list">${plan.goals.map((k) => html`<li>${describe(k).label}</li>`)}</ul>
          <p class="hint">Results begin after enrollment opens and the first observation window completes.</p>
        </section>`}
    ${editor && sizing?.items.length ? html`<p class="saved-sample"><b>Sample plan</b> ${sizing.summary || 'Waiting for a usable estimate for every target.'} · <a href="#sample-plan" data-open-targets>View targets</a></p>` : ''}
    ${editor ? html`<details class="goal-editor" id="goals">
      <summary>Goals <span class="hint">${plural(plan.goals.length, 'goal')} · ${hourLabel(plan.hours)} window · set by ${plan.actor} ${shortTime(new Date(plan.configured_at))}${late ? ' · set after launch, so treat results as leads' : ''}</span></summary>
      ${editor}
    </details>` : html`<p class="hint">${plural(plan.goals.length, 'goal')} · ${hourLabel(plan.hours)} window${late ? ' · Exploratory results' : ''}</p>`}
    ${method(e)}`;
}
