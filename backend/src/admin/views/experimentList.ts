import type { Experiment } from '../../experiments/model';
import type { ConfigRow } from '../remoteConfig';
import { experimentRowMenu } from './experimentManagement';
import { statusBadge } from './experiments';
import { badge, hidden, html, page } from './html';

export function experimentList(rows: Experiment[], legacy: ConfigRow[], reports: { key: string; test: number }[],
  manage: boolean, csrf: string) {
  const path = '/admin/experiments';
  return page(
    'Experiments',
    html`<section>
        <div class="panel-head"><h2>Experiments <span class="count">${rows.length}</span></h2></div>
        ${rows.length
          ? html`<table>
              <thead><tr>
                <th>Experiment</th>
                <th>Status</th>
                <th>Audience</th>
                <th>Analytics</th>${manage ? html`<th><span class="sr-only">Actions</span></th>` : ''}
              </tr></thead>
              <tbody>${rows.map(
                (e) =>
                  html`<tr>
                    <td>${manage ? html`<a href="${path}/${e.id}">${e.name}</a>` : e.name}</td>
                    <td>${statusBadge(e)}</td>
                    <td>${e.new_players_only ? 'New players only' : 'Everyone'}
                      ${e.min_client_version ? html`<small>Client ${e.min_client_version} or later</small>` : ''}</td>
                    <td><a href="${path}/${e.id}/results">Results</a></td>
                    ${manage ? html`<td>${experimentRowMenu(e, csrf)}</td>` : ''}
                  </tr>`,
              )}</tbody>
            </table>`
          : html`<p class="empty">No experiments yet. An experiment splits players into groups that each get their own remote config values.</p>`}
      </section>
      ${legacy.map(
        (e) =>
          html`<section>
            <div class="panel-head">
              <h2><span class="mono">${e.key}#${e.test}</span>${badge('live', 'Running')}</h2>
              <a class="btn small" href="${path}/legacy/${e.key}/${e.test}/results">Results</a>
              <form method="post" action="${path}/legacy/stop">
                ${hidden('csrf', csrf)}${hidden('key', e.key)}${hidden('revision', e.revision)}
                <button class="danger">End legacy experiment</button>
              </form>
            </div>
            <p class="hint">Legacy single-key experiment · Everyone</p>
            <table>
              <thead><tr>
                <th>Group</th>
                <th>Traffic</th>
                <th>Value</th>
              </tr></thead>
              <tbody>${e.groups.map(
                (g) =>
                  html`<tr>
                    <td>${g.name}</td>
                    <td>${g.percent}%</td>
                    <td><code>${JSON.stringify(g.value)}</code></td>
                  </tr>`,
              )}</tbody>
            </table>
          </section>`,
      )}
      ${manage ? html`<p><a href="${path}/legacy/history">Legacy participant history</a></p>` : ''}
      ${reports.length ? html`<section><div class="panel-head"><h2>Legacy experiments</h2></div>
        <table><thead><tr><th>Experiment</th><th>Analytics</th></tr></thead>
          <tbody>${reports.map(r => html`<tr><td>${r.key}#${r.test}</td>
            <td><a href="${path}/legacy/${r.key}/${r.test}/results">Results</a></td></tr>`)}</tbody>
        </table></section>` : ''}`,
    csrf,
    { actions: manage ? html`<a class="btn primary" href="${path}/new">Create experiment</a>` : undefined },
  );
}
