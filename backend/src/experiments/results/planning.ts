import { controlConfig, historicalBaseline, matchingControl, type PlanningBaseline } from './planningHistory';
import { AdminError, type Form } from '../../admin/occurrences';
import type { Queryable } from '../../module';
import type { Experiment, Group } from '../model';
import { describe, HOUR, LOOK_HOURS, windows } from './goals';
import { critical, MAX_EXCLUDED_SHARE, mean, multiplicity, variance, type Moment } from './statistics';

// Targets use the displayed unit: 43 means 43% conversion, 0.12 means $0.12 per install.
export type Targets = Record<string, number>;
export function readTargets(form: Form, goals: string[]) {
  const targets: Targets = {};
  for (const key of goals) {
    const input = form['target_' + key]?.trim();
    if (!input) continue;
    const value = Number(input);
    if (!Number.isFinite(value) || value < 0 || (describe(key).unit === 'rate' && value > 100))
      throw new AdminError('Enter a valid target for ' + describe(key).label + '.');
    targets[key] = value;
  }
  return targets;
}

function enoughOutcomes(m: Moment, rate: boolean) {
  return m.n >= 50 && m.positive >= 10 && (!rate || m.negative >= 10)
    && m.ambiguous <= MAX_EXCLUDED_SHARE * m.assigned && (rate || m.x * m.x >= 10 * m.xx);
}

export function requiredPlayers(m: Moment, rate: boolean, target: number, groups: Group[], tests: number, playersPerLook: number) {
  const base = mean(m);
  if (base === null || !enoughOutcomes(m, rate))
    return { reason: 'Waiting for more baseline outcomes.' };
  if (rate && (target === 0 || target === 1)) return { reason: 'Sizing requires a target between 0% and 100%.' };
  const difference = Math.abs(target - base);
  if (difference <= Number.EPSILON * Math.max(1, base, target)) return { reason: 'Choose a target different from baseline.' };
  const totalShare = groups.reduce((n, g) => n + g.percent, 0);
  if (!(playersPerLook > 0) || groups.some(g => !(g.percent > 0))) return { reason: 'Enrollment pace or group split unavailable.' };
  // Ratio variance is per eligible account. Converting to enrolled accounts also sizes conditional funnels.
  const baseVariance = variance(m) * m.assigned;
  if (!(baseVariance > 0)) return { reason: 'Baseline has no measurable variation.' };
  // For binary outcomes preserve the observed clustering and eligibility. For dollars/counts assume equal variance.
  const otherVariance = rate ? baseVariance * target * (1 - target) / (base * (1 - base)) : baseVariance;
  const baseShare = groups[0].percent / totalShare;
  const smallestVariant = Math.min(...groups.slice(1).map(g => g.percent / totalShare));
  const noise = baseVariance / baseShare + otherVariance / smallestVariant;
  // Beyond the sparse regime the scorecard requires 50 eligible players and ten contributing outcomes per arm.
  const minEligible = 50 * m.assigned / m.n;
  const minBaseline = Math.max(minEligible, 10 * m.assigned / m.positive, rate ? 10 * m.assigned / m.negative : 0);
  const minVariant = rate && m.y === m.n
    ? Math.max(minEligible, 10 * m.assigned / (m.n * target), 10 * m.assigned / (m.n * (1 - target)))
    : minBaseline;
  const minimum = Math.max(minBaseline / baseShare, minVariant / smallestVariant);
  // Solve for the sample size at the six-hour look at which this traffic would reach it.
  let players = Math.max(1, Math.ceil(minimum));
  for (;;) {
    const look = Math.max(1, Math.ceil(players / playersPerLook));
    const z = critical(0.05 / multiplicity(tests, look)) + 0.8416212335729143;
    const required = Math.ceil(noise * (z / difference) ** 2);
    if (!Number.isSafeInteger(required) || !Number.isSafeInteger(players))
      return { reason: 'Target is too close to baseline for a reliable estimate.' };
    if (required <= players) return { players };
    players = required;
  }
}

export async function samplePlan(db: Queryable, e: Experiment, goals: string[], hours: number, keys: string[], targets: Targets, now: Date): Promise<SamplePlan> {
  if (!keys.length) return [];
  const totalShare = e.groups.reduce((sum, group) => sum + group.percent, 0);
  // Each result is cumulative. Pick a single actual baseline per metric, never pool overlapping snapshots.
  const { rows } = await db.query<PlanningBaseline>(
    `SELECT g.goal, w.from_hour, w.to_hour, s.groups->0->>'name' AS baseline_group,
      coalesce(c.name, s.legacy_key) AS source, w.covered_until,
      w.published->0->(g.i::int-1) AS moment,
      (SELECT sum((arm->0->>'assigned')::float8) FROM jsonb_array_elements(w.published) arm)
        * $6::float8 / nullif((SELECT sum((grp->>'percent')::float8) FROM jsonb_array_elements(s.groups) grp),0)
        / nullif(extract(epoch FROM w.covered_until-s.started_at)/$8::float8,0) AS players_per_look
    FROM experiment_result_windows w JOIN experiment_result_sources s ON s.id=w.experiment_id
    LEFT JOIN config_experiments c ON c.id=s.id
    CROSS JOIN LATERAL unnest(w.goals) WITH ORDINALITY g(goal,i)
    WHERE NOT w.preliminary AND w.look>0 AND w.covered_until IS NOT NULL AND g.goal=ANY($2::text[])
      AND (s.id=$1 OR ($1>0 AND c.new_players_only=$3 AND c.min_client_version IS NOT DISTINCT FROM $4
        AND ${matchingControl}
        AND s.started_at >= $5::timestamptz - interval '28 days' AND w.covered_until <= $5))
    ORDER BY (s.id=$1) DESC, w.covered_until DESC, s.id DESC`,
    // The explicit interval in seconds keeps projected traffic consistent across partial final batches.
    [e.id, keys, e.new_players_only, e.min_client_version, e.started_at ?? now, totalShare,
      controlConfig(e), LOOK_HOURS * HOUR / 1000],
  );
  const measured = windows(keys, hours).filter(w => !w.preliminary);
  const result: SamplePlan = [];
  for (const key of keys) {
    const window = measured.find(w => w.goals.includes(key))!;
    const rate = describe(key).unit === 'rate';
    const matching = rows.filter(r => r.goal === key && r.from_hour === window.from && r.to_hour === window.to && r.moment.y > 0);
    let baseline: PlanningBaseline | undefined = matching.find(r => enoughOutcomes(r.moment, rate)) ?? matching[0];
    if (!baseline) {
      const history = await historicalBaseline(db, e, key, window.from, window.to, now);
      baseline = history.baseline;
      if (!baseline) {
        result.push({ key, pending: history.pending, reason: history.pending ? 'Measuring historical baseline…' : 'No matching control cohort yet.' });
        continue;
      }
    }
    const { moment } = baseline;
    if (!moment.y) {
      result.push({ key, reason: 'No eligible outcomes in the control cohort.' });
      continue;
    }
    const value = mean(moment)! * (rate ? 100 : 1);
    const target = targets[key];
    result.push({ key, value, source: baseline.source + ' · ' + baseline.baseline_group, eligible: moment.n,
      through: baseline.covered_until.toISOString().slice(0, 10),
      ...(target === undefined ? {} : requiredPlayers(moment, rate, target / (rate ? 100 : 1), e.groups,
        goals.length * (e.groups.length - 1), Number(baseline.players_per_look))) });
  }
  return result;
}

export type SamplePlan = {
  key: string; pending?: boolean; value?: number; source?: string; eligible?: number; through?: string; players?: number; reason?: string;
}[];
