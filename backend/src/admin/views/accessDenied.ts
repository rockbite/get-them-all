import { dashboardHome, roleLabel, type Role } from '../permissions';
import { html, icon, page } from './html';

type Denial = 'page' | 'action';
export const deniedHome = (role: Role, reason: Denial) => dashboardHome(role) + '?denied=' + reason;

function message(role: Role, reason: Denial) {
  return reason === 'page'
    ? { title: 'Page unavailable', detail: `Your ${roleLabel[role]} role doesn’t include this page. Ask a dashboard Admin for access.` }
    : { title: 'Action blocked', detail: `Your ${roleLabel[role]} role doesn’t allow this action. Nothing was changed.` };
}

// Keep the HTTP 403. Browsers replace this page with the dashboard home,
// and the link still works if the dashboard script cannot load.
export function accessDeniedPage(role: Role, reason: Denial) {
  const { title, detail } = message(role, reason);
  return page(title, html`<p class="auth-error" role="alert">${detail}</p>
    <a class="btn primary" data-access-home href="${deniedHome(role, reason)}">Go to dashboard</a>`);
}

export function accessNotice(role: Role, url: string) {
  const reason = (['page', 'action'] as const).find(value => url === deniedHome(role, value));
  if (!reason) return '';
  const { title, detail } = message(role, reason);
  return html`<div class="access-notice" data-access-notice>
    ${icon('lock')}
    <div role="alert"><strong>${title}</strong>${detail}</div>
    <button class="ghost" type="button" aria-label="Dismiss message">${icon('x')}</button>
  </div>`.value;
}
