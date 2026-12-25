import { clientVersionPattern } from '../../platform/clientVersion';
import { badge, hidden, html, icon, time } from './html';
import { groupFor, keysFor, type Experiment, type Group } from '../../experiments/model';
import { type ConfigRow, displayValue, isJson, jsonField } from '../remoteConfig';
import { kindLabel } from './configReport';
import { maxMutationSources, mutationKey, readMutationSelection } from '../../../../src/game-data/balance/contracts';

const path = '/admin/experiments';
export const status = (e: Experiment) => (e.stopped_at ? 'Ended' : e.paused_at ? 'Paused' : e.started_at ? 'Running' : 'Draft');
export const statusBadge = (e: Experiment) =>
  badge(e.stopped_at ? 'muted' : e.paused_at ? 'warn' : e.started_at ? 'live' : 'draft', status(e));
const sep = html`<span class="sep">·</span>`;
/** Status, audience and run dates shown under the experiment's title. */
export const experimentMeta = (e: Experiment) =>
  html`${statusBadge(e)}${e.new_players_only ? 'New players only' : 'Everyone'}
  ${e.min_client_version ? html`${sep}Client ${e.min_client_version} or later` : ''}
  ${e.started_at ? html`${sep}Started ${time(e.started_at)}` : ''}
  ${e.paused_at ? html`${sep}Paused ${time(e.paused_at)}` : ''}
  ${e.stopped_at ? html`${sep}Ended ${time(e.stopped_at)}` : ''}`;
export interface MutationOption { id: string; metadata: { name: string } }
export function experimentForm(csrf: string, rows: ConfigRow[], e?: Experiment, mutations: MutationOption[] = []) {
  const groups: Group[] = e?.groups ?? [
    { name: 'Control', percent: 50, overrides: {} },
    { name: 'Treatment', percent: 50, overrides: {} },
  ];
  function change(key = '', raw = '') {
    const chosen = rows.find((r) => r.key === key);
    return html`<div class="override" data-change>
      <label
        >Config key<select data-key required>
          <option value="">Choose key</option>
          ${rows.filter(r => r.key !== mutationKey).map(
            (r) =>
              html`<option value="${r.key}" data-kind="${r.kind}" data-json="${isJson(r) ? '1' : ''}"
                data-kind-label="${kindLabel(r)}" data-description="${r.description}"
                data-schema="${r.schema ? JSON.stringify(r.schema) : ''}" ${key === r.key ? 'selected' : ''}>
                ${r.key} · ${kindLabel(r)}
              </option>`,
          )}
        </select></label
      ><label>Value${jsonField({ label: 'Value', value: raw, dataValue: true })}</label>
      <button type="button" class="ghost" data-remove aria-label="Remove change">${icon('x')}</button>
      <p class="hint override-description" data-key-description>${chosen?.description ?? ''}</p>
    </div>`;
  }
  function mutation(selected = '', index = 0) {
    return html`<div class="actions" data-mutation-row>
      <label><span data-mutation-label>Mutation ${index + 1}</span><select data-mutation-version><option value="">None</option>
        ${mutations.map(m => html`<option value="${m.id}" ${m.id === selected ? 'selected' : ''}>${m.metadata.name} · ${m.id.slice(0, 12)}</option>`)}
        ${selected && !mutations.some(m => m.id === selected) ? html`<option selected value="${selected}">Incompatible version · ${selected.slice(0, 12)}</option>` : ''}
      </select></label>
      <button type="button" class="ghost" data-remove-mutation aria-label="Remove mutation ${index + 1}">${icon('x')}</button>
    </div>`;
  }
  function field(g: Group) {
    const versions = g.overrides[mutationKey] ? readMutationSelection(g.overrides[mutationKey]).versions : [];
    return html`<fieldset data-arm>
      <legend>Group</legend>
      <div class="actions">
        <label
          >Group name<input required pattern="[A-Za-z0-9][A-Za-z0-9_\\-]{0,23}" data-name value="${g.name}"
        /></label>
        <label
          >Share (%)<input
            required
            type="number"
            min="0.01"
            max="100"
            step=".01"
            data-share
            value="${g.percent}"
        /></label>
        <button type="button" class="ghost" data-remove>Remove group</button>
      </div>
      <div data-changes>${Object.entries(g.overrides).filter(([k]) => k !== mutationKey).map(([k, v]) => change(k, displayValue(v)))}</div>
      <button type="button" class="small" data-add-change>${icon('plus')}Add config change</button>
      <details data-mutations data-max-mutations="${maxMutationSources}" ${g.overrides[mutationKey] ? 'open' : ''}><summary>Balance mutations (in execution order)</summary>
        <p class="hint">Leave mutations set to None for control. One balance experiment can run at a time. <a href="/admin/mutations">Create a mutation</a>.</p>
        <div data-mutation-rows>${(versions.length ? versions : ['']).map((id, i) => mutation(id, i))}</div>
        <button type="button" class="small" data-add-mutation ${versions.length >= maxMutationSources ? 'disabled' : ''}>${icon('plus')}Add mutation</button>
      </details>
    </fieldset>`;
  }
  return html`<section>
    <form data-experiment method="post" action="${path}/${e ? e.id + '/save' : 'create'}">
      ${hidden('csrf', csrf)}${hidden('revision', e?.revision ?? 0)}${hidden('groups', '')}
      <div class="form-grid">
        <label>Experiment name<input name="name" required maxlength="100" value="${e?.name}" /></label>
        <label
          >Audience<select name="audience">
            <option value="all">Everyone</option>
            <option value="new" ${e?.new_players_only ? 'selected' : ''}>New players only</option>
          </select></label
        >
        <label>Minimum client version (optional)<input name="minClientVersion" pattern="${clientVersionPattern.source}"
          placeholder="e.g. 0.1.14" value="${e?.min_client_version ?? ''}" /></label>
      </div>
      <p class="hint">
        New players are accounts created at or after the experiment starts. Unallocated traffic receives the
        defaults. Leave the version blank to allow all versions. Older clients receive defaults until they update.
      </p>
      <div data-arms>${groups.map(field)}</div>
      <template data-arm-template>${field({ name: '', percent: 10, overrides: {} })}</template>
      <template data-change-template>${change()}</template>
      <template data-mutation-template>${mutation()}</template>
      <div class="form-actions">
        <button type="button" data-add-arm>${icon('plus')}Add group</button><button class="primary">Save draft</button>
      </div>
      <p role="alert" data-error></p>
    </form>
  </section>`;
}
export function detail(
  e: Experiment,
  rows: ConfigRow[],
  counts: { group_name: string; assigned: string; used: string }[],
  csrf: string,
  preview: { player?: string; age?: string; version?: string },
) {
  const keys = keysFor(e.groups);
  const defaults = e.started_at ? e.baseline : Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const share = e.groups.reduce((n, g) => n + Math.round(g.percent * 100), 0);
  const base = path + '/' + e.id;
  const start = e.started_at ?? new Date(0);
  const player = typeof preview.player === 'string' && preview.player.slice(0, 100);
  const older = preview.age === 'existing';
  const version = preview.version ?? e.min_client_version ?? '0.0.0';
  const validVersion = typeof version === 'string' && clientVersionPattern.test(version);
  const cohort = player && validVersion &&
    groupFor({ ...e, started_at: start }, player, new Date(start.getTime() - (older ? 1 : 0)), version);
  return html`${!e.stopped_at
      ? html`<div class="callout"><p>${e.paused_at ? 'Enrollment is paused. Existing participants keep their variants and continue contributing data.' : e.started_at
          ? 'Ending restores the defaults on the next successful config fetch.'
          : 'Starting freezes the groups, their shares, and the defaults for these keys.'}</p></div>`
      : ''}
    <section>
      <div class="panel-head">
        <h2>Group allocation</h2>
        ${e.started_at ? html`<a class="btn small" href="${base}/players.csv">${icon('download')}Participants CSV</a>` : ''}
      </div>
      <table>
        <thead>
          <tr>
            <th>Group</th>
            <th>Traffic</th>
            ${keys.map((k) => html`<th><code>${k}</code></th>`)}
            ${e.started_at
              ? html`<th>Assigned</th>
                  <th>Used any key</th>`
              : ''}
          </tr>
        </thead>
        <tbody>
          ${e.groups.map((g) => {
            const c = counts.find((row) => row.group_name === g.name);
            return html`<tr>
              <th>${g.name}</th>
              <td>${g.percent}%</td>
              ${keys.map(
                (k) =>
                  html`<td>
                    <code
                      >${JSON.stringify(
                        Object.hasOwn(g.overrides, k)
                          ? g.overrides[k]
                          : Object.hasOwn(defaults, k)
                            ? defaults[k]
                            : undefined,
                      ) ?? 'Missing key'}</code
                    >
                    ${Object.hasOwn(g.overrides, k) ? '' : html`<small>default</small>`}
                  </td>`,
              )}
              ${e.started_at
                ? html`<td>${c?.assigned ?? 0}</td>
                    <td>${c?.used ?? 0}</td>`
                : ''}
            </tr>`;
          })}
        </tbody>
      </table>
      <p class="hint table-note">
        ${(10000 - share) / 100}% outside the experiment. Each enrolled player receives one entire row.
        ${e.new_players_only ? 'Accounts created before launch keep the remote defaults.' : ''}
      </p>
    </section>
    <section>
      <details ${player ? 'open' : ''}>
        <summary>Preview a player assignment</summary>
        ${e.paused_at ? html`<p class="hint">This preview shows the allocation that would apply with enrollment open.</p>` : ''}
        <form class="inline-form" method="get">
          <label
            >Example player ID<input
              required
              name="player"
              maxlength="100"
              value="${player || 'sample-player-1'}"
          /></label>
          <label
            >Account created<select name="age">
              <option value="new">At or after launch</option>
              <option value="existing" ${older ? 'selected' : ''}>Before launch</option>
            </select></label
          >
          <label>Client version<input required name="version" pattern="${clientVersionPattern.source}" value="${version}" /></label>
          <button>Preview assignment</button>
        </form>
        ${player
          ? html`<p>
              <span class="mono">${player}</span> →
              ${!validVersion ? 'Enter a valid client version.' : cohort ? badge('scheduled', cohort.name) : badge('muted', 'Outside the experiment · remote defaults')}
            </p>`
          : ''}
      </details>
    </section>
`;
}
