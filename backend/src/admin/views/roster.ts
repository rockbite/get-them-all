import type { ContentApi } from '../../content/repo';
import { phase, type Occurrence } from '../occurrences';
import { badge, html, link, phaseBadge, shortTime, time } from './html';
import { statsPath } from './eventStats';
import { rewardWidgets } from './rewards';

type Preview = Awaited<ReturnType<ContentApi['summarize']>>;
export interface CalendarEntry { row: Occurrence; preview?: Preview }

// Source season IDs from the recovered TPB balance catalog.
const balanceNames: Record<string, string> = {
  'ev-LG_season_001': 'Lots of Gens',
  'mi-SW_season_001': 'Mini Seesaw',
  'ev-DC_season_001': 'Daycare',
  'Collectier-Season 1D': 'Collectier',
  'Architect-Season 1D': 'Architect',
  'ev-DT_season_001': 'Double Trouble',
  'GenericParty-Season 1D': 'Generic Party',
  'mi-LD_season_001': 'Ladder',
  'MINI-FireSale-Season 1D': 'Mini Fire Sale',
  'MINI-LeftBehind-Season 1D': 'Mini Left Behind',
  'MINI-SebBach-Season 1D': 'Mini Seb Bach',
  'MINI-Wrestling-Season 1D': 'Mini Wrestling',
  'Triplets_season_001': 'Triplets',
  'ev-VC_season_001': 'Venture Capital',
  'mi-WB_season_001': 'Wobble',
};
const surfaces = { wallColor: 'Walls', floorColor: 'Floor', doorColor: 'Wheel', humanColor: 'Walkers', sleepingHumanColor: 'Sleeping walkers' } as const;

function palette(scene: Preview['scene']) {
  return html`<ul class="palette" aria-label="Scene colours">${Object.entries(surfaces).map(([key, name]) => {
    const color = scene[key as keyof typeof surfaces];
    return html`<li title="${name} · ${color ?? 'Inherited from venue'}"><svg width="12" height="12" aria-hidden="true">
      <rect x=".5" y=".5" rx="3" width="11" height="11" fill="${color ?? 'none'}"/></svg>
      ${name}<small>${color ?? 'Inherited'}</small></li>`;
  })}</ul>`;
}

function thumbnail(row: Occurrence, type: 'icon' | 'header') {
  return '/admin/content/skin/' + encodeURIComponent(row.skin_id) + '/' + row.skin_version + '/assets/' + type + '.webp';
}

function eventFacts(row: Occurrence, preview: Preview) {
  return html`<div class="balance-name"><b>${balanceNames[preview.season] ?? preview.season}</b>
    <code>${row.balance_id}@${row.balance_version}</code></div>
    <div class="venue">${preview.venue.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')} · ${preview.stations} stations · ${preview.stages.length} stages</div>
    ${palette(preview.scene)}`;
}

function prizeSummary(preview: Preview) {
  return html`<div class="prize-track"><h4>Full stage track</h4>${rewardWidgets(preview.stages.flatMap(s => s.items))}</div>
    <div class="prize-track"><h4>First place</h4>${rewardWidgets(preview.ranks[0]?.items ?? [])}</div>`;
}

export function occurrencePreview(row: Occurrence, preview: Preview) {
  const prizes = preview.stages.filter(stage => stage.items.length);
  return html`<section class="briefing">
    <img class="briefing-header" src="${thumbnail(row, 'header')}" alt="" />
    ${preview.description ? html`<p class="lede">${preview.description}</p>` : ''}
    <div class="briefing-facts"><div>${eventFacts(row, preview)}</div><div>${prizeSummary(preview)}</div></div>
    <div>
      <details class="payouts"><summary>Stage rewards <span class="count">${prizes.length}</span></summary>
        <ol>${prizes.map(stage => html`<li><span><b>Stage ${stage.stage}</b><small class="threshold">at ${stage.threshold} lifetime rings</small></span>${rewardWidgets(stage.items)}</li>`)}</ol>
      </details>
      <details class="payouts"><summary>Leaderboard reward bands <span class="count">${preview.ranks.length}</span></summary>
        <ol>${preview.ranks.map(band => html`<li><b>Place ${band.from}${band.from === band.to ? '' : '–' + band.to}</b>${rewardWidgets(band.items)}</li>`)}</ol>
      </details>
    </div>
    <small>Reward pack · <span class="mono">${row.reward_pack_id}@${row.reward_pack_version}</span></small>
  </section>`;
}

function calendarCard({ row, preview }: CalendarEntry, now: Date) {
  return html`<li class="calendar-event"><div class="event-identity"><img src="${thumbnail(row, 'icon')}" width="48" height="48" loading="lazy" alt="">
    <div><h3><a href="/admin/occurrences/${row.id}">${preview?.name ?? row.skin_id}</a></h3>
    <div class="event-window">${shortTime(row.starts_at)} – ${shortTime(row.ends_at)}</div>
    <div class="event-status">${phaseBadge(phase(row, now))}${link(row)}
      ${phase(row, now) === 'active' ? html`<a class="btn small" href="${statsPath(row.id)}">Event stats</a>` : ''}
      ${row.weekly_source ? html`<small>Weekly from ${link({ id: row.weekly_source })}</small>` : ''}
      ${row.rotation_id ? html`<small>Rotation <a class="id" href="/admin/rotations/${encodeURIComponent(row.rotation_id)}">${row.rotation_id}</a></small>` : ''}
      ${row.finalize_error ? badge('failed', row.finalize_error) : ''}</div>
    </div></div>
    ${preview ? html`<div class="event-balance">${eventFacts(row, preview)}</div>
      <div class="event-prizes">${prizeSummary(preview)}</div>`
      : html`<p class="empty">Content preview unavailable · <span class="mono">${row.balance_id}@${row.balance_version}</span></p>`}</li>`;
}

export function calendarView(entries: CalendarEntry[], now: Date) {
  // The database supplies ascending start time and occurrence ID. History is newest first.
  const groups = [
    { title: 'Live now', states: ['active'], empty: 'No event is running.' },
    { title: 'Upcoming', states: ['upcoming'], empty: 'Nothing is scheduled. Create an occurrence and schedule it to fill the calendar.' },
    { title: 'Drafts', states: ['draft'], empty: 'No drafts.' },
    { title: 'History', states: ['ended', 'finalized', 'cancelled'], empty: 'No past events.' },
  ];
  return html`${groups.map(({ title, states, empty }) => {
      const rows = entries.filter(({ row }) => states.includes(phase(row, now)));
      if (title === 'History') rows.reverse();
      const count = html`<span class="count">${rows.length}</span>`;
      const list = rows.length ? html`<ol class="calendar-list">${rows.map(item => calendarCard(item, now))}</ol>` : html`<p class="empty">${empty}</p>`;
      if (title === 'History' || title === 'Drafts')
        return html`<details class="calendar-archive" ${title === 'Drafts' && rows.length ? 'open' : ''}><summary>${title} ${count}</summary>${list}</details>`;
      return html`<section class="calendar-group"><header class="group-head"><h2>${title}</h2>${count}</header>${list}</section>`;
    })}
    <small class="server-time">Server time · ${time(now)}</small>`;
}

/** The calendar page's title-row controls: the operator's zone and the create action. */
export const calendarActions = html`<span class="calendar-toolbar">Times in <b data-calendar-zone>UTC</b></span>
  <a class="btn" href="/admin/rotations/new">Create rotation</a>
  <a class="btn primary" href="/admin/occurrences/new">Create occurrence</a>`;
