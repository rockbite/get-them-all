import { html, hidden, icon, link, shortTime } from './html.js';
import { weeklyIntervalMs, phase, fields, type Occurrence, type Form, type Check } from '../occurrences.js';

export interface Version {
  kind: string;
  id: string;
  version: number;
  sha256: string;
  bytes: number;
  published_at: Date;
}
export const pins = [
  ['skin', 'skin'],
  ['balance', 'balance'],
  ['rewardPack', 'reward-pack'],
] as const;
const kindNames: Record<string, [string, string]> = {
  skin: ['Skin', 'Skins'],
  balance: ['Balance', 'Balances'],
  'reward-pack': ['Reward pack', 'Reward packs'],
};
export function selects(versions: Version[], form: Form) {
  return html`<div class="form-grid">${pins.map(
    ([key, kind]) =>
      html`<label
        >${kindNames[kind]![0]}<select required name="${key}">
          <option value="">Choose a version</option>
          ${versions
            .filter((v) => v.kind === kind)
            .map((v) => {
              const value = v.id + '@' + v.version;
              return html`<option value="${value}" ${form[key] === value ? 'selected' : ''}>${value}</option>`;
            })}
        </select></label
      >`
  )}</div>`;
}
function dateField(key: string, title: string, value: string) {
  return html`<label
    >${title}<input type="datetime-local" required step="any" data-date="${key}" />${hidden(key, value)}<small
      data-utc
    ></small
  ></label>`;
}
export const checkView = (checks: Check[]) =>
  html`<ul class="checks">
    ${checks.map((c) => {
      const pass = !c.errors.length;
      return html`<li class="check ${pass ? 'pass' : 'fail'}">
        ${icon(pass ? 'check' : 'x')}
        <div>${c.label}${c.errors.map((e) => html`<p>${e}</p>`)}</div>
        <span class="check-state">${pass ? 'Pass' : 'Fail'}</span>
      </li>`;
    })}
  </ul>`;
export function editor(versions: Version[], csrf: string, now: Date, row?: Occurrence) {
  const f = row ? fields(row) : ({ startsAt: '', endsAt: '' } as Form);
  const state = row ? phase(row, now) : 'draft';
  const timing = [
    ['draft', 'upcoming'].includes(state) ? dateField('startsAt', 'Starts', f.startsAt!) : '',
    ['draft', 'upcoming', 'active'].includes(state) ? dateField('endsAt', 'Ends', f.endsAt!) : '',
    ['draft', 'upcoming'].includes(state)
      ? html`<label
          >Minimum client version<input
            name="minClientVersion"
            placeholder="major.minor.patch"
            value="${f.minClientVersion}"
        /></label>`
      : '',
  ];
  return html`<form
    method="post"
    action="${row ? '/admin/occurrences/' + row.id + '/edit' : '/admin/occurrences'}"
  >
    ${hidden('csrf', csrf)}${row ? hidden('revision', row.revision) : ''}
    ${state === 'draft' ? selects(versions, f) : ''}
    <p class="hint" data-zone></p>
    <div class="form-grid">${timing}</div>
    <label class="wide">Operator note<textarea name="note" rows="2">${f.note}</textarea></label>${row
      ? html`<label class="wide">Reason for the change<input name="reason" placeholder="Shown in the revision history" /></label>`
      : ''}
    <div class="form-actions"><button class="primary">${row ? 'Review edit' : 'Create draft'}</button></div>
  </form>`;
}
export function actions(row: Occurrence, csrf: string, now: Date, checks: Check[]) {
  const state = phase(row, now);
  const links: [string, string, string][] = [];
  if (state === 'draft') links.push(['schedule', 'Schedule', 'primary'], ['cancel', 'Discard draft', 'danger']);
  if (state === 'upcoming') links.push(['cancel', 'Cancel occurrence', 'danger']);
  if (state === 'active') links.push(['stop', 'Stop now', 'danger']);
  links.push(['duplicate', 'Duplicate', '']);
  const blocked = checks.some((c) => c.errors.length);
  return html`<div class="actions">
    ${links.map(
      ([action, title, tone]) =>
        html`<form method="post" action="/admin/occurrences/${row.id}/${action}">
          ${hidden('csrf', csrf)}${hidden('revision', row.revision)}
          ${action === 'schedule'
            ? html`<label class="option"><input type="checkbox" name="repeat" value="weekly" /> Repeat weekly (UTC)
                <small>Then ${shortTime(new Date(+row.starts_at + weeklyIntervalMs))} and ${shortTime(new Date(+row.starts_at + 2 * weeklyIntervalMs))}</small></label>`
            : ''}<button class="${tone}" ${action === 'schedule' && blocked ? 'disabled' : ''}>${title}</button>
        </form>`
    )}
  </div>
  ${state === 'draft' && blocked ? html`<p class="hint">Fix the failing checks to schedule this draft.</p>` : ''}`;
}
const size = (bytes: number) => (bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB');
const raw = (v: Version) => '/admin/content/' + v.kind + '/' + v.id + '/' + v.version;
export function versionCard(v: Version) {
  return html`<div class="version-card">
    <div><small>${kindNames[v.kind]?.[0] ?? v.kind}</small></div>
    <a class="id" href="${raw(v)}">${v.id}@${v.version}</a>
    <small>${size(v.bytes)} · Published ${shortTime(v.published_at)}</small>
    <span class="sha" title="SHA-256">${v.sha256}</span>
  </div>`;
}
/** Published content grouped by kind, with the occurrences that pin each version. */
export function contentTables(versions: Version[], rows: Occurrence[]) {
  return pins.map(([key, kind]) => {
    const list = versions.filter((v) => v.kind === kind);
    return html`<section>
      <div class="panel-head"><h2>${kindNames[kind]![1]} <span class="count">${list.length}</span></h2></div>
      <div class="table-wrap"><table class="kind-${kind}">
        <thead><tr>
          ${kind === 'skin' ? html`<th>Art</th>` : ''}<th>Version</th><th class="num">Size</th><th>Published</th><th>SHA-256</th><th>Pinned by</th>
        </tr></thead>
        <tbody>${list.map((v) => {
          const pinned = rows.filter((r) => fields(r)[key] === v.id + '@' + v.version);
          const art = '/admin/content/skin/' + encodeURIComponent(v.id) + '/' + v.version + '/assets/icon.webp';
          return html`<tr>
            ${kind === 'skin' ? html`<td><img src="${art}" width="28" height="28" loading="lazy" alt="" /></td>` : ''}
            <td><a class="id" href="${raw(v)}">${v.id}@${v.version}</a></td>
            <td class="num">${size(v.bytes)}</td>
            <td>${shortTime(v.published_at)}</td>
            <td><span class="mono truncate" title="${v.sha256}">${v.sha256.slice(0, 12)}</span></td>
            <td>${pinned.length ? html`<span class="pinned">${pinned.map(link)}</span>` : html`<small>Not pinned</small>`}</td>
          </tr>`;
        })}</tbody>
      </table></div>
    </section>`;
  });
}
