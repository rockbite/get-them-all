import { describe } from '../../experiments/results/goals';
import type { SamplePlan, Targets } from '../../experiments/results/planning';
import { html } from './html';

const count = (n: number) => n.toLocaleString('en-US');
export function presentPlan(rows: SamplePlan, targets: Targets) {
  const items = rows.map(row => {
    const unit = describe(row.key).unit;
    const value = row.value?.toLocaleString('en-US', { maximumSignificantDigits: 5 });
    return { key: row.key,
      baseline: value === undefined ? '—' : unit === 'rate' ? value + '%' : unit === 'usd' ? '$' + value : value,
      source: row.source ? row.source + ' · ' + count(row.eligible!) + ' eligible · ' + row.through : '',
      estimate: row.players ? '≈ ' + count(row.players) + ' enrolled players' : row.reason ?? 'Enter a target to estimate players.',
    };
  });
  const planned = rows.filter(row => targets[row.key] !== undefined);
  const complete = planned.length && planned.every(row => row.players);
  const summary = complete ? '≈ ' + count(Math.max(...planned.map(row => row.players!))) + ' enrolled players' : '';
  return { items, summary, pending: rows.some(row => row.pending) };
}
export type PlanDisplay = ReturnType<typeof presentPlan>;

function targetRow(key = '', target?: number, item?: PlanDisplay['items'][number]) {
  const { label, unit } = key ? describe(key) : { label: '', unit: '' };
  return html`<div class="sample-row" data-target-row="${key}">
    <div class="sample-goal"><strong data-target-label>${label}</strong>
      <small>Baseline <b data-baseline>${item?.baseline ?? '—'}</b> <span data-baseline-source>${item?.source}</span></small></div>
    <label class="sample-input">Target <span><input type="number" inputmode="decimal" step="any" min="0"
      ${unit === 'rate' ? 'max=100' : ''} name="target_${key}" value="${target}" aria-label="Target for ${label}"/>
      <small data-unit>${unit === 'rate' ? '%' : unit === 'usd' ? 'USD' : ''}</small></span></label>
    <button type="button" class="sample-remove ghost" data-drop-target aria-label="Remove target for ${label}">×</button>
    <small class="sample-estimate" data-row-estimate aria-live="polite">${item?.estimate}</small>
  </div>`;
}

export function sampleEditor(targets: Targets, plan?: PlanDisplay) {
  const keys = Object.keys(targets);
  return html`<details class="sample-planner" id="sample-plan" data-sample-planner ${keys.length ? 'open' : ''}>
    <summary>Plan sample size <small>Optional</small></summary>
    <p class="hint">Choose the goals you want to size for and enter the value worth detecting.</p>
    <div data-target-rows>${keys.map(key => targetRow(key, targets[key], plan?.items.find(i => i.key === key)))}</div>
    <select data-add-target aria-label="Add a goal to size for" hidden></select>
    <div class="sample-total" data-total-wrap ${plan?.summary ? '' : 'hidden'}>
      <span>Estimated total</span><strong data-plan-total aria-live="polite">${plan?.summary}</strong></div>
    <small class="sample-method" data-plan-method ${keys.length ? '' : 'hidden'}>80% power per comparison at the configured traffic split. Includes all measured goals and scheduled checks.</small>
    <template data-target-template>${targetRow()}</template>
  </details>`;
}
