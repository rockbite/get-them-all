import { badge, html } from './html';
import { currencies } from '../../players/data/save';
import type { Side, prepareCopy } from '../../players/data/copy';

function benefits({ save, walletRevision }: Side) {
  const c = save?.campaign;
  return [walletRevision !== undefined && 'Legacy Remove Ads', c?.premiumStarterReceipt && 'Premium starter · Nasser, golden door, 2×',
    c?.permanentProfitReceipt && 'Permanent profit multiplier', c?.starterPackReceipt && 'Classic starter owned',
    c?.bannerExempt && 'Banner exemption'].filter(Boolean).join(' · ') || 'None recorded';
}

function summary(side: Side) {
  const { save, id, name, revision, savedAt } = side;
  const rows = new Map<string, string>();
  rows.set('Player', name);
  rows.set('Player ID', id);
  rows.set('Revision', String(revision));
  rows.set('Cloud save', savedAt?.toISOString() ?? 'No save');
  rows.set('Permanent benefits', benefits(side));
  if (!save) return rows;
  const c = save.campaign;
  rows.set('City', String(c.location + 1));
  rows.set('Venue', String(c.levelIndex + 1));
  for (const [key, label] of Object.entries(currencies)) rows.set(label, String(c[key]));
  rows.set('Station levels', c.run.stations.join(' · '));
  rows.set('Door', Object.entries(c.run.door).map(([k, v]) => k + ' ' + v).join(', '));
  rows.set('Upgrades', c.run.upgrades.join(', ') || 'None');
  rows.set('Vault', Object.entries(c.vaultRanks ?? {}).map(([key, rank]) => key + ' ' + rank).join(', ') || 'None');
  rows.set('Claimed venue quests', c.questsClaimed.join(', ') || 'None');
  rows.set('Daily quests', c.dailyQuests ? c.dailyQuests.quests.filter(q => q.claimedAt).length +
    ' of ' + c.dailyQuests.quests.length + ' claimed' : 'None');
  rows.set('Managers', String(Object.keys(c.managers).length));
  for (const [key, m] of Object.entries(c.managers))
    rows.set('Manager · ' + key, 'Level ' + m.level + ' · ' + m.cards + ' cards');
  const boxes = Array.isArray(c.managerGiftBoxes) ? c.managerGiftBoxes : [];
  rows.set('Unopened boxes', String(boxes.length));
  if (boxes.length) rows.set('Box contents', boxes.map(b => Array.isArray(b) ? b.join(', ') : 'Gift ' + b).join(' · '));
  rows.set('Event cards already claimed', String(c.managerEventCards ?? 0));
  for (const [key, value] of Object.entries(c.consumableStock ?? {})) rows.set('Inventory · ' + key, String(value));
  for (const [key, value] of Object.entries({ ...(c.consumableUntil as object), income: c.incomeBoostUntil }))
    if (typeof value === 'number' && value > 0 && value <= 8640000000000000)
      rows.set('Boost · ' + key, new Date(value).toISOString());
  rows.set('Events', String(save.events.length));
  for (const e of save.events) {
    const label = 'Event · ' + e.occurrenceId;
    rows.set(label, e.lifecycle + ' · score ' + (e.lifecycle === 'settled' ? e.final.acceptedScore : e.score.accepted));
    if (e.lifecycle === 'settled') continue;
    const r = e.economy.runner;
    rows.set(label + ' · content', e.content.skin.id + ' v' + e.content.skin.version + ' · ' +
      e.content.balance.id + ' v' + e.content.balance.version);
    rows.set(label + ' · balances', r.cash + ' rings · ' + r.softCurrency + ' blue cash');
    rows.set(label + ' · stations', r.businesses.map(b => b.level).join(' · '));
  }
  return rows;
}

export function copyComparison({ source, before, after, notes, warnings }: Awaited<ReturnType<typeof prepareCopy>>['comparison']) {
  const left = source && summary(source), old = summary(before), next = summary(after);
  next.set('Revision', String(before.revision + 1));
  next.set('Cloud save', after.save ? 'On confirmation' : 'No progress');
  const labels = new Set([...old.keys(), ...next.keys(), ...(left?.keys() ?? [])]);
  return html`<h2>${source ? source.name + ' → ' + before.name : 'Restore ' + before.name}</h2>
    <p>${badge('warn', 'Overwrite')} Highlighted destination values will be replaced.
      ${source ? 'Both accounts keep the copied balances and items. Balances are never added together. The source stays active.' : 'Later gameplay and consumable balances will be replaced.'}</p>
    <p>Each player keeps their identity, login, sessions, moderation, permanent benefits, purchases, claims and rankings.
      Native Remove Ads ownership is device-only and cannot be verified here. No grants will run.</p>
    ${warnings.map(warning => html`<p role="alert">${badge('warn', 'Event skipped')} ${warning}</p>`)}
    ${notes.length ? html`<ul>${notes.map(note => html`<li>${note}</li>`)}</ul>` : ''}
    <div class="data-table"><table class="copy-preview">
      <thead><tr><th>Field</th>${left ? html`<th>Source · unchanged</th>` : ''}<th>Destination · before</th><th>Destination · after</th></tr></thead>
      <tbody>${[...labels].map(label => {
        const changed = old.has(label) && old.get(label) !== next.get(label);
        return html`<tr><th>${label}</th>${left ? html`<td>${left.get(label) ?? '—'}</td>` : ''}
          <td class="${changed ? 'replaced' : ''}">${old.get(label) ?? '—'}</td><td>${next.get(label) ?? '—'}</td></tr>`;
      })}</tbody></table></div>`;
}
