import { defaultProfile } from '../../../../src/lte/contract/publicProfile';
import { validProfileFlag, worldFlags } from '../../../../src/shared/countries';
import type { Matches, PreviousName, Profile, Result } from '../playerLookup';
import { badge, html, shortTime, time } from './html';
import { managerPortrait } from './rewards';

export function lookupForm(term: string, enabled: boolean) {
  return html`<form class="inline-form" action="/admin/players">
    <label>${enabled ? 'Player ID or nickname' : 'Player ID'}
      <input type="search" name="q" data-player-search value="${term}" autocomplete="off"
        placeholder="${enabled ? 'Current or previous name, or exact ID' : 'Paste a player ID'}" />
    </label><button class="primary">Search</button>
  </form>${enabled ? html`<p class="muted">Partial names need three consecutive letters or digits. Shorter names match exactly.</p>` : ''}`;
}

function progress(player: Profile | Result) {
  if (!player.backup_time) return 'No cloud save';
  if (player.location === null || player.level === null) return 'Progress unavailable';
  return 'City ' + (Number(player.location) + 1) + ' · Venue ' + (Number(player.level) + 1);
}

export function resultsView(term: string, { players, previous, next, pages, message }: Matches) {
  const empty = term ? 'No players found for “' + term + '”.' : 'No players to show.';
  const notice = message ?? (players.length ? '' : empty);
  const pageUrl = (cursor: string) => '/admin/players?' + new URLSearchParams(term ? { q: term, cursor } : { cursor });
  return html`${notice ? html`<p class="empty">${notice}</p>` : ''}
    ${players.length ? html`<section class="player-results">
      <div class="table-wrap"><table><thead><tr>
        <th>Nickname</th><th>Player ID</th><th>Last saved progress</th><th>Platform</th>
        ${term ? html`<th>Registered</th>` : html`<th aria-sort="descending">Registered · newest first</th>`}
      </tr></thead><tbody>${players.map(p => html`<tr>
        <td><a class="player-name" href="/admin/players?id=${p.id}">${p.name}</a>
          ${p.former ? html`<small>Previously <span class="player-name">${p.former}</span></small>` : ''}</td>
        <td><a class="id mono" href="/admin/players?id=${p.id}">${p.id}</a></td>
        <td>${progress(p)}</td><td>${p.platform}</td><td>${shortTime(p.created_at)}</td>
      </tr>`)}</tbody></table></div>
      ${pages || previous || next ? html`<nav aria-label="Player pages">
        ${pages ? html`<span aria-current="page">Page ${pages.current.toLocaleString('en-US')} of ${pages.total.toLocaleString('en-US')}</span>` : ''}
        ${previous ? html`<a class="btn" rel="prev" href="${pageUrl(previous)}">Previous page</a>` : ''}
        ${next ? html`<a class="btn" rel="next" href="${pageUrl(next)}">Next page</a>` : ''}
      </nav>` : ''}
    </section>` : ''}`;
}

function identifier(label: string, value: string) {
  return html`<dt>${label}</dt><dd><span class="mono">${value}</span>
    <button class="small" type="button" data-copy-id="${value}" aria-label="Copy ${label}" aria-live="polite">Copy</button></dd>`;
}

function flag(code?: string) {
  if (!validProfileFlag(code)) return 'None selected';
  const label = Object.hasOwn(worldFlags, code) ? worldFlags[code as keyof typeof worldFlags] : code;
  return html`<img src="/admin/players/flag/${code}" alt="" width="24"> ${label}`;
}

function names(history: PreviousName[] | null) {
  if (!history) return 'History unavailable';
  if (!history.length) return 'None recorded';
  return html`<details><summary>Previous names (${history.length})</summary>
    <ul>${history.map(row => html`<li><b class="player-name">${row.nickname}</b>
      · ${row.valid_from ? time(row.valid_from) : 'Unknown start'} – ${time(row.valid_to)}</li>`)}</ul>
  </details>`;
}

export function playerView(p: Profile, history: PreviousName[] | null, status: ReturnType<typeof badge> | null) {
  const profile = p.public_profile ?? defaultProfile(p.installation_id);
  const providers = p.firebase_methods.length ? p.firebase_methods : p.firebase_method ? [p.firebase_method] : [];
  return html`<section class="player-profile">
    <div class="panel-head">
      <h2>${managerPortrait(profile.avatar, 52)}<span class="player-name">${profile.name}</span>
        ${status ?? (p.blocked ? badge('failed', 'Blocked') : badge('live', 'Active'))}</h2>
    </div>
    <dl class="facts">
      <dt>Selected flag</dt><dd>${flag(profile.country)}</dd>
      <dt>Nickname history</dt><dd>${names(history)}</dd>
      ${identifier('Player ID', p.id)}${identifier('Installation ID', p.installation_id)}
      <dt>Platform</dt><dd>${p.platform}</dd>
      <dt>Client version</dt><dd class="mono">${p.client_version}</dd>
      <dt>Registered</dt><dd>${time(p.created_at)}</dd>
      <dt>Linked accounts</dt><dd>${providers.map(s => s[0].toUpperCase() + s.slice(1)).join(', ') || 'Guest'}</dd>
      <dt>Cloud save</dt><dd>${progress(p)}${p.backup_time ? html` · ${time(p.backup_time)}` : ''}</dd>
    </dl>
  </section>`;
}
