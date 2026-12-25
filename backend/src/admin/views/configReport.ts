import type { ConfigRow } from '../remoteConfig';
import { badge, html } from './html';

export type ReportSetting = Pick<ConfigRow, 'key' | 'kind' | 'format' | 'value'> & { experiment_id: number | null; legacy: number | null };
export const kindLabel = (row: Pick<ConfigRow, 'kind' | 'format'>) =>
  row.kind === 'string' && row.format === 'json' ? 'string · JSON' : row.kind === 'object' ? 'object · JSON' : row.kind;

export function configReport(minimums: { android: string | null; ios: string | null }, rows: ReportSetting[]) {
  return html`<section>
    <div class="panel-head"><h2>Minimum app versions</h2></div>
    <p>Android <code>${minimums.android ?? 'Disabled'}</code> · iOS <code>${minimums.ios ?? 'Disabled'}</code></p>
  </section>
  <section>
    <div class="panel-head"><h2>Base values <span class="count">${rows.length}</span></h2></div>
    ${rows.length ? html`<ul class="config-list">${rows.map(row => {
      const experiment = row.legacy ? 'legacy/' + row.key + '/' + row.legacy : row.experiment_id;
      return html`<li class="config-row">
        <div class="config-key"><div class="config-name"><b>${row.key}</b>${badge('muted', kindLabel(row))}</div></div>
        <code>${JSON.stringify(row.value)}</code>
        ${experiment ? html`<a href="/admin/experiments/${experiment}/results">Experiment results</a>` : ''}
      </li>`;
    })}</ul>` : html`<p class="empty">No remote config values yet.</p>`}
  </section>`;
}
