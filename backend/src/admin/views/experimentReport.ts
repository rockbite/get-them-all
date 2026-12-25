import type { LiveProgress } from '../../experiments/results/liveProgress';
import type { Experiment } from '../../experiments/model';
import type { Summary } from '../../experiments/results/statistics';
import type { ResultPlan } from './experimentGoals';
import type { PlanDisplay } from './samplePlan';
import { html, shortTime } from './html';

export type ResultWindow = {
  preliminary: boolean;
  from_hour: number;
  to_hour: number;
  goals: string[];
  look: number;
  covered_until: Date | null;
  published_at: string | null;
  published: Summary;
  last_batch: Summary;
  finished: boolean;
};

export interface ResultsView {
  sizing?: PlanDisplay;
  e: Experiment;
  plan: (ResultPlan & { windows: ResultWindow[] }) | undefined;
  editToken?: string;
  now: number;
  workerReady: boolean;
  enrollment?: Record<string, number> | null;
}

export const method = (e: Experiment) => html`<details class="method">
  <summary>How these results are calculated</summary>
  <div class="method-body">
    <p>
      Groups are compared with the first configured group, ${e.groups[0].name}. Each enrolled install counts even if it
      sends no outcome. Installs belonging to one randomized player stay together for uncertainty estimates. The
      registration install is used when there is no device report.
    </p>
    <p>
      New-install retention uses first open as its clock. It includes installs with a recorded first session and first
      open within one hour of assignment. D1 counts a session start 24–48 hours after first open.
    </p>
    <p>
      With the enrollment clock, D1 counts a session start between 24 and 48 hours after assignment. Other retention days
      use the same rolling 24-hour definition. For existing players this measures return after assignment. Every included
      install finishes its full window before the experiment ends.
    </p>
    <p>
      Total RPU combines tracked rewarded, interstitial and real IAP USD. RPPU uses IAP revenue and paying installs.
      Sandbox purchases and refunds observed within the measurement window are excluded. Per-watcher, per-payer and
      previous-step results describe selected subgroups whose composition can change with treatment.
    </p>
    <p>
      Comparisons use a two-sided large-sample test with player-clustered ratio variance. The adjusted p-value and
      simultaneous 95% interval account for every selected goal, treatment and scheduled six-hour look. Sparse
      independent binary outcomes use Fisher’s exact test with conservative binomial bounds. Forecasts require enough
      independent observations to estimate variance. Goals chosen after launch are exploratory.
    </p>
    <p>
      The bars show the difference relative to the baseline value, with the simultaneous 95% interval. Goals in one family
      share a scale; an interval wider than the scale runs to the edge.
    </p>
    <p>
      The 80% power date estimates when a future look would have 80% power if the observed difference, variability and
      latest six-hour enrollment rates persist. A smaller effect or slower enrollment moves the date. Late telemetry is
      accepted for one hour after the event.
    </p>
  </div>
</details>`;

/** Tabs shared by an experiment's overview and results pages. */
export function experimentTabs(id: number, current: 'overview' | 'results') {
  const base = '/admin/experiments/' + id;
  return html`<nav class="tabs" aria-label="Experiment views">
    <a href="${base}" ${current === 'overview' ? html`aria-current="page"` : ''}>Overview</a>
    <a href="${base}/results" ${current === 'results' ? html`aria-current="page"` : ''}>Results</a>
  </nav>`;
}

export function liveProgressPanel(id: number, data: LiveProgress | null, now: number) {
  const delayed = data && now - data.checked > 3 * 60_000;
  return html`<section data-live-progress="/admin/experiments/${id}/results/live-progress">
    <div class="panel-head"><h2>Level progress so far</h2>
      <span class="hint">${data ? html`${delayed ? 'Update delayed · Last checked' : 'Updated'} ${shortTime(new Date(data.checked))}` : 'Waiting for first update'}</span></div>
    ${data ? html`<table><thead><tr><th scope="col">Group</th><th scope="col" class="num">Enrolled</th>
      <th scope="col" class="num">Started level 1</th><th scope="col" class="num">Reached level 2</th></tr></thead>
      <tbody>${data.groups.map(g => html`<tr><th scope="row">${g.name}</th><td class="num">${g.enrolled}</td>
        <td class="num">${g.started}</td><td class="num">${g.reached}</td></tr>`)}</tbody></table>` : ''}
    <p class="hint">Counts each player once per level when their level-start event arrives after enrollment. Includes players still in their first hour. Updates about once a minute.</p>
  </section>`;
}
