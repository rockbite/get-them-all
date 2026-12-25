import type { LteRun } from './lteAnalytics';

const hourMs = 3_600_000;
export const unknown = 'unknown';

type Segment = LteRun['segments'][number];
type Hour = Segment['hours'][number];
export type Breakdown = Hour['ads'][number];
export interface ComparisonRow extends Omit<LteRun, 'segments'>, Omit<Hour, 'hour'> {
  through: number;
  reach: number[];
}

function addBreakdown(target: Map<string, Breakdown>, rows: Breakdown[]) {
  for (const row of rows) {
    const total = target.get(row.key);
    if (!total) {
      target.set(row.key, { ...row });
      continue;
    }
    total.users += row.users;
    total.count += row.count;
    total.usd += row.usd;
    total.unpriced += row.unpriced;
  }
}

// Each participant belongs to one version/country pair. A unique viewer or buyer
// contributes to the hour of their first watch/purchase, even across placements.
function collect(run: LteRun, selected: Segment[], throughHour: number): ComparisonRow {
  const { id, title, start, end, checked, finalized } = run;
  const ads = new Map<string, Breakdown>(), iap = new Map<string, Breakdown>();
  const reach: number[] = [];
  let eligible = 0, participants = 0, matched = 0, viewers = 0, payers = 0;
  for (const segment of selected) {
    for (const bucket of segment.hours) {
      if (bucket.hour > throughHour) continue;
      eligible += bucket.eligible;
      participants += bucket.participants;
      matched += bucket.matched;
      viewers += bucket.viewers;
      payers += bucket.payers;
      addBreakdown(ads, bucket.ads);
      addBreakdown(iap, bucket.iap);
    }
    if (throughHour !== Infinity) continue;
    // Highest final stage is a histogram. Sum right-to-left to get reach,
    // retaining entrants who never crossed stage 1 in the baseline.
    let reached = 0;
    for (let i = segment.stages.length - 1; i >= 0; i--) {
      reached += segment.stages[i];
      reach[i] = (reach[i] ?? 0) + reached;
    }
  }
  return { id, title, start, end, through: Math.min(end, start + throughHour * hourMs),
    checked, finalized, eligible, participants, matched, viewers, payers,
    ads: [...ads.values()], iap: [...iap.values()], reach };
}

export function compareLte(runs: LteRun[], now: number, query: URLSearchParams) {
  const versions = new Set<string>(), countries = new Set<string>();
  const selectedVersions = new Set(query.getAll('version'));
  const selectedGeos = new Set(query.getAll('geo'));
  const elapsed = query.get('mode') === 'elapsed';
  const live = runs.find(run => run.start <= now && now < run.end);
  const complete = runs.filter(run => run.finalized && run.end <= now && run.checked >= run.end);
  const longest = Math.max(0, ...complete.map(run => Math.floor((run.end - run.start) / hourMs)));
  const manual = Number(query.get('hours'));
  const hours = live ? Math.max(0, Math.floor((Math.min(now, live.checked) - live.start) / hourMs))
    : Number.isInteger(manual) && manual > 0 ? Math.min(manual, longest) : Math.min(12, longest);
  const bars: ComparisonRow[] = [], stages: ComparisonRow[] = [];
  let pending = 0, short = 0;
  for (const run of [...runs].sort((a, b) => a.start - b.start)) {
    const segments = run.segments.filter(s => {
      const version = s.version || unknown, geo = s.geo || unknown;
      versions.add(version);
      countries.add(geo);
      return (!selectedVersions.size || selectedVersions.has(version)) && (!selectedGeos.size || selectedGeos.has(geo));
    });
    const finished = run.finalized && run.end <= now && run.checked >= run.end;
    if (finished) {
      const full = collect(run, segments, Infinity);
      if (full.reach[0]) stages.push(full);
      if (!elapsed) bars.push(full);
    } else if (run !== live || !run.checked) pending++;
    if (!elapsed || !hours) continue;
    const cutoff = run.start + hours * hourMs;
    if (cutoff > run.end) short++;
    else if (run.checked >= cutoff) bars.push(collect(run, segments, hours));
  }
  return { versions, countries, selectedVersions, selectedGeos, live, longest, elapsed, hours, bars, stages,
    pending, short, rvMetric: query.get('rv'), iapMetric: query.get('iap') };
}
export type Comparison = ReturnType<typeof compareLte>;
