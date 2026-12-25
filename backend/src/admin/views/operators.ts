import { can, roleLabel, type Role } from '../permissions';
import { badge, hidden, html, icon, shortTime } from './html.js';

interface MailStatus {
  send_status: 'pending' | 'sending' | 'accepted' | 'delivered' | 'failed' | null;
  send_error_code: string | null;
}

export interface PendingInvitation extends MailStatus {
  email: string;
  role: Role;
  invited_by: string;
  invited_at: Date;
  send_attempt_id: string | null;
}

const activity = {
  bootstrap: 'Designated first Admin', invite: 'Invited', resend: 'Resent invitation', revoke: 'Revoked invitation',
  accept: 'Accepted invitation', change_role: 'Changed role', remove: 'Removed access', restore: 'Restored access',
  signout: 'Signed out devices',
};

export interface AccessEntry {
  actor: string;
  target: string;
  action: keyof typeof activity;
  previous_role: Role | null;
  new_role: Role | null;
  occurred_at: Date;
}

export interface Operator extends MailStatus {
  role: Role;
  access_revision: number;
  invited_by: string | null;
  username: string;
  email: string | null;
  display_name: string;
  picture_url: string;
  disabled: boolean;
  disabled_by: string | null;
  disabled_at: Date | null;
  created_at: Date;
  last_seen_at: Date | null;
  last_sign_in_at: Date | null;
  sign_ins: number;
  sessions: number;
  edits: number;
  last_edit_at: Date | null;
}

const onlineMs = 5 * 60_000;
const initials = (name: string) =>
  name.split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

/** A round portrait, or initials when Google supplied no photo. */
export const avatar = (o: { display_name: string; picture_url: string; username: string }, size = 28) =>
  o.picture_url
    ? html`<img class="avatar${size > 28 ? ' large' : ''}" src="${o.picture_url}" alt="" width="${size}" height="${size}" referrerpolicy="no-referrer" />`
    : html`<span class="avatar${size > 28 ? ' large' : ''}" aria-hidden="true">${initials(o.display_name || o.username)}</span>`;

/** The signed-in person, shown above Sign out in the sidebar. */
export function operatorChip(o: Pick<Operator, 'display_name' | 'picture_url' | 'username' | 'email'> & { role: Role }) {
  if (can(o.role, 'users.manage'))
    return html`<a class="operator" href="/admin/users">${avatar(o, 26)}<span><b>${o.display_name || o.username}</b><small>${o.email ?? o.username}</small></span></a>`;
  return html`<div class="operator">${avatar(o, 26)}<span><b>${o.display_name || o.username}</b><small>${o.role === 'viewer' ? 'Viewer · Read only' : 'Editor'}</small></span></div>`;
}

const google = html`<svg class="google-mark" aria-hidden="true" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

export function loginView(o: { domain: string; configured: boolean; next: string; error?: string }) {
  return html`${o.error ? html`<p class="auth-error" role="alert">${o.error}</p>` : ''}
    ${o.configured
      ? html`<a class="btn google-button" href="/admin/auth/google${o.next !== '/admin' ? '?next=' + encodeURIComponent(o.next) : ''}"
          >${google}<span>Continue with Google</span></a>`
      : html`<p class="auth-error" role="alert">Google sign-in isn't set up on this server. Set <code>GOOGLE_CLIENT_ID</code> and restart it.</p>`}
    <p class="auth-note">Use your <b>@${o.domain}</b> Google Workspace account or sign in with the exact Google email address a dashboard Admin invited.</p>`;
}

/** Google returns the ID token in the URL fragment. admin.js posts it back with the state. */
export const callbackView = () =>
  html`<form method="post" action="/admin/auth/google/callback" data-google-callback>
      <input type="hidden" name="id_token" /><input type="hidden" name="state" /><input type="hidden" name="error" />
      <input type="hidden" name="invite_proof" />
    </form>
    <p class="auth-note" data-google-status>Finishing sign-in…</p>
    <noscript><p class="auth-error">Sign-in needs JavaScript. Turn it on and try again.</p></noscript>`;

const online = (o: Operator, now: Date) =>
  !o.disabled && o.sessions > 0 && o.last_seen_at && +now - +o.last_seen_at < onlineMs;
const ago = (d: Date | null) => d
  ? html`<time data-ago datetime="${d.toISOString()}" title="${d.toISOString()}">${d.toISOString()}</time>`
  : html`<span class="faint">Never</span>`;

function mailStatus(o: MailStatus) {
  switch (o.send_status) {
    case 'failed':
      return html`${badge('failed', 'Send failed')}<small class="why">${o.send_error_code === 'configuration'
        ? 'Check server mail settings' : o.send_error_code === 'unknown' ? 'No confirmation from Resend' : 'Resend rejected the request'}</small>`;
    case 'accepted': return html`${badge('scheduled', 'Accepted by Resend')}<small class="why">Delivery unconfirmed</small>`;
    case 'delivered': return badge('live', 'Delivered');
    case 'sending': return badge('draft', 'Sending');
    case 'pending': return badge('draft', 'Not sent');
    default: return html`<span class="faint">—</span>`;
  }
}

const roleSelect = (role: Role) => html`<select name="role">${Object.entries(roleLabel).map(([key, label]) =>
  html`<option value="${key}" ${role === key ? 'selected' : ''}>${label}</option>`)}</select>`;

function pendingRow(o: PendingInvitation, csrf: string) {
  return html`<tr>
    <td><b>${o.email}</b><small class="why">${shortTime(o.invited_at)}</small></td>
    <td>${roleLabel[o.role]}</td><td>${o.invited_by}</td><td>${mailStatus(o)}</td>
    <td><form class="row-actions" method="post" action="/admin/users">
      ${hidden('csrf', csrf)}${hidden('username', o.email)}${hidden('attempt', o.send_attempt_id ?? '')}
      <button class="small" name="action" value="resend">Resend invitation</button>
      <button class="small danger" name="action" value="revoke">Revoke</button>
    </form></td>
  </tr>`;
}

function manage(o: Operator, csrf: string) {
  const id = 'access-' + o.username;
  return html`<button class="small" data-open-dialog="${id}" aria-label="Manage access for ${o.username}">Manage</button>
    <dialog class="access-dialog" id="${id}" aria-label="Manage access for ${o.username}">
      <div class="json-head"><div><h2>Manage access</h2><p class="hint">${o.username}</p></div>
        <button class="ghost small" type="button" data-close-dialog>Close</button></div>
      <form method="post" action="/admin/users">
        ${hidden('csrf', csrf)}${hidden('username', o.username)}${hidden('revision', o.access_revision)}
        ${o.disabled
          ? html`<button name="action" value="enable">Restore access as ${roleLabel[o.role]}</button>`
          : html`<div class="access-role"><label>Role${roleSelect(o.role)}</label>
              <button name="action" value="change_role">Save role</button></div>
            <p>Removing access ends all sessions immediately and blocks future sign-ins.</p>
            <div class="row-actions">
              ${o.sessions ? html`<button name="action" value="signout">Sign out devices</button>` : ''}
              <button class="danger" name="action" value="disable">Remove access</button>
            </div>`}
      </form>
    </dialog>`;
}

function row(o: Operator, me: string, csrf: string, now: Date) {
  const self = o.username === me;
  return html`<tr class="${o.disabled ? 'is-off' : ''}">
    <td><div class="person">${avatar(o, 32)}<span><b>${o.display_name || o.username}${self ? html` <span class="you">You</span>` : ''}</b><small>${o.email ?? o.username}</small></span></div></td>
    <td>${o.email ? roleLabel[o.role] : '—'}</td>
    <td>${o.disabled ? badge('failed', 'Removed') : badge('live', 'Active')}
      <small class="why">${o.disabled ? o.disabled_by && 'by ' + o.disabled_by :
        online(o, now) ? 'Online now' : o.sessions ? o.sessions + (o.sessions === 1 ? ' device' : ' devices') : 'Signed out'}</small></td>
    <td>${o.invited_by ?? (o.email ? 'Workspace' : '—')}<small class="why">Joined ${shortTime(o.created_at)}</small></td>
    <td>${mailStatus(o)}</td><td>${ago(o.last_seen_at)}</td>
    <td class="num">${o.edits}${o.last_edit_at ? html`<small class="why">last ${ago(o.last_edit_at)}</small>` : ''}</td>
    <td>${self || !o.email ? '—' : manage(o, csrf)}</td>
  </tr>`;
}

export function usersView(users: Operator[], pending: PendingInvitation[], history: AccessEntry[],
  me: string, csrf: string, now: Date, domain: string) {
  const google = users.filter(u => u.email);
  const legacy = users.filter(u => !u.email);
  const team = (people: Operator[]) => html`<div class="table-wrap"><table class="users">
    <thead><tr><th>Person</th><th>Role</th><th>Access</th><th>Invited by</th><th>Invitation email</th>
      <th>Last active</th><th class="num">Edits</th><th></th></tr></thead>
    <tbody>${people.map(o => row(o, me, csrf, now))}</tbody></table></div>`;
  return html`<div class="stat-row">
      <div class="stat"><span>Active</span><b>${google.filter(u => !u.disabled).length}</b></div>
      <div class="stat"><span>Online now</span><b>${google.filter(u => online(u, now)).length}</b></div>
      <div class="stat"><span>Removed</span><b>${google.filter(u => u.disabled).length}</b></div>
    </div>
    <section>
      <div class="panel-head"><h2>${icon('users')} Invite a person</h2>
        <p class="hint">New @${domain} Workspace accounts join as Editors by default.</p></div>
      <form class="invite-person" method="post" action="/admin/users">
        ${hidden('csrf', csrf)}${hidden('action', 'invite')}
        <label>Google account email<input type="email" name="username" required maxlength="254" placeholder="name@example.com" /></label>
        <label>Role${roleSelect('viewer')}</label><button class="primary">Send invitation</button>
      </form>
      <p class="why">Viewers can read reports and Remote config. Editors can also make changes. Admins can manage access.</p>
    </section>
    ${pending.length ? html`<section>
      <div class="panel-head"><h2>Pending invitations <span class="count">${pending.length}</span></h2>
        <p class="hint">A failed email leaves the invitation active. Revoke it to cancel.</p></div>
      <div class="table-wrap"><table class="users"><thead><tr><th>Email</th><th>Role</th><th>Invited by</th>
        <th>Invitation email</th><th></th></tr></thead><tbody>${pending.map(o => pendingRow(o, csrf))}</tbody></table></div>
    </section>` : ''}
    <section><h2>Team <span class="count">${google.length}</span></h2>${team(google)}</section>
    <details class="legacy"><summary>Recent access activity</summary>
      <div class="table-wrap"><table class="users"><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Account</th><th>Role</th></tr></thead>
        <tbody>${history.map(e => html`<tr><td>${shortTime(e.occurred_at)}</td><td>${e.actor}</td>
          <td>${activity[e.action]}</td><td>${e.target}</td>
          <td>${[e.previous_role, e.new_role].map(r => r && roleLabel[r]).filter(Boolean).join(' → ') || '—'}</td></tr>`)}</tbody></table></div>
    </details>
    ${legacy.length ? html`<details class="legacy"><summary>Retired password accounts <span class="count">${legacy.length}</span></summary>
      <p class="empty">These accounts cannot sign in. Their usernames appear in revision history.</p>${team(legacy)}</details>` : ''}`;
}
