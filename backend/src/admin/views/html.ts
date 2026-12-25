import { can, dashboardHome, type Role } from '../permissions';

class Markup {
  constructor(readonly value: string) {}
}
function render(value: unknown): string {
  if (value instanceof Markup) return value.value;
  if (Array.isArray(value)) return value.map(render).join('');
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!)
  );
}
export function html(strings: TemplateStringsArray, ...values: unknown[]) {
  return new Markup(
    strings.reduce((s, part, i) => s + part + (i < values.length ? render(values[i]) : ''), '')
  );
}
export const hidden = (name: string, value: string | number) =>
  html`<input type="hidden" name="${name}" value="${value}" />`;
/** A full local date and time; admin.js adds the operator's zone and the UTC instant. */
export const time = (d: Date) => html`<time datetime="${d.toISOString()}">${d.toISOString()}</time>`;
/** A compact local date and time for tables and lists, with the UTC instant on hover. */
export const shortTime = (d: Date) =>
  html`<time data-schedule-time datetime="${d.toISOString()}" title="${d.toISOString()}">${d.toISOString()}</time>`;
export const link = (row: { id: string }) =>
  html`<a class="id" href="/admin/occurrences/${encodeURIComponent(row.id)}">${row.id}</a>`;

// Outline icons on a 24-unit grid, drawn with the current text colour.
const icons = {
  bars: 'M3 3v17h18M7 16v-5h2v5zM12 16V5h2v11zM17 16V8h2v8z',
  chart: 'M3 3v17h18M6 15l5-6 4 3 6-8',
  calendar: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM16 3v4M8 3v4M4 11h16',
  repeat: 'M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3',
  gift: 'M3 8h18v4H3zM12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5',
  package: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5M16 5.25l-8 4.5',
  users: 'M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 3.13a4 4 0 0 1 0 7.75M21 21v-2a4 4 0 0 0-3-3.85',
  sliders: 'M4 6h8M16 6h4M14 4v4M4 12h2M10 12h10M8 10v4M4 18h11M19 18h1M17 16v4',
  flask: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.75 3h10.5A2 2 0 0 0 19 18l-5-9V3M7.5 15h9',
  logout: 'M14 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-2M9 12h12l-3-3M21 12l-3 3',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12l5 5L20 7',
  x: 'M18 6L6 18M6 6l12 12',
  lock: 'M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  download: 'M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 11l5 5 5-5M12 4v12',
  braces: 'M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5a2 2 0 0 0 2 2h1M16 3h1a2 2 0 0 1 2 2v5a2 2 0 0 0 2 2 2 2 0 0 0-2 2v5a2 2 0 0 1-2 2h-1',
  gate: 'M7 20V10a5 5 0 0 1 10 0v10M4 20h16',
  badge: 'M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6zM9.5 11a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M8 17.5a5 5 0 0 1 8 0',
} as const;
export const icon = (name: keyof typeof icons) =>
  html`<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}" /></svg>`;

type Tone = 'live' | 'scheduled' | 'draft' | 'muted' | 'warn' | 'failed';
export const badge = (tone: Tone, label: string) => html`<span class="badge ${tone}">${label}</span>`;
const phases: Record<string, [Tone, string]> = {
  active: ['live', 'Live'],
  upcoming: ['scheduled', 'Scheduled'],
  draft: ['draft', 'Draft'],
  ended: ['muted', 'Ended'],
  finalized: ['muted', 'Finalized'],
  cancelled: ['muted', 'Cancelled'],
};
/** The status of an occurrence phase from `phase()`. */
export const phaseBadge = (state: string) => badge(...(phases[state] ?? ['muted', state] as [Tone, string]));

const sections = [
  ['/admin', 'Calendar', 'calendar', 'events.manage'],
  ['/admin/rotations', 'Rotations', 'repeat', 'events.manage'],
  ['/admin/lte-analytics', 'LTE Analytics', 'bars', 'statistics.read'],
  ['/admin/statistics', 'Statistics', 'chart', 'statistics.read'],
  ['/admin/current-event', 'Current event', 'users', 'events.manage'],
  ['/admin/event-rewards', 'Event rewards', 'gift', 'events.manage'],
  ['/admin/content', 'Content', 'package', 'events.manage'],
  ['/admin/players', 'Players', 'users', 'players.manage'],
  ['/admin/remote-config', 'Remote config', 'sliders', 'config.read'],
  ['/admin/experiments', 'Experiments', 'flask', 'experiments.results.read'],
  ['/admin/mutations', 'Balance mutations', 'sliders', 'experiments.manage'],
  ['/admin/users', 'Users', 'badge', 'users.manage'],
] as const;
const brand = html`<span class="brand-mark">${icon('gate')}</span
  ><span class="brand-name"><b>Get Them Out</b><small>Live operations</small></span>`;

export function sidebar(role: Role, operator: Markup, csrf: string) {
  return html`<aside class="sidebar">
    <a class="brand" href="${dashboardHome(role)}">${brand}</a>
    <nav aria-label="Sections">
      ${sections.filter(([, , , permission]) => can(role, permission)).map(([href, label, glyph]) => html`<a href="${href}">${icon(glyph)}<span>${label}</span></a>`)}
    </nav>
    <div class="sidebar-foot">${operator}<form class="sign-out" method="post" action="/admin/logout">
      ${hidden('csrf', csrf)}<button class="ghost">${icon('logout')}<span>Sign out</span></button>
    </form></div>
  </aside>`;
}

export interface PageOptions {
  /** Shown under the title, such as an id, status and time window. */
  meta?: Markup;
  /** Buttons or links aligned with the title, such as the page's primary action. */
  actions?: Markup;
  /** Navigation between views of one record, shown under the title. */
  tabs?: Markup;
}
export function page(title: string, body: Markup, csrf?: string, options: PageOptions = {}) {
  const head = html`<header class="page-head">
    <div class="page-title"><h1>${title}</h1>${options.meta ? html`<div class="page-meta">${options.meta}</div>` : ''}</div>
    ${options.actions ? html`<div class="page-actions">${options.actions}</div>` : ''}
  </header>${options.tabs ?? ''}`;
  return html`<!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width" />
        <meta name="color-scheme" content="dark" />
        <title>${title} · Get Them Out</title>
        <link rel="stylesheet" href="/admin/assets/admin.css" />
        <script src="/admin/assets/admin.js" defer></script>
      </head>
      ${csrf
        ? html`<body class="app">
            <!--sidebar-->
            <main>${head}${body}</main>
          </body>`
        : html`<body class="auth">
            <main>
              <div class="brand">${brand}</div>
              ${head}${body}
            </main>
          </body>`}
    </html>`.value;
}
