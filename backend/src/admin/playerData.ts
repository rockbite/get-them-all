import { copyComparison } from './views/playerCopy';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ServiceContext } from '../module';
import { AdminError, type Form } from './occurrences';
import { access } from './permissions';
import { session } from './sessions';
import { badge, hidden, html, page, time } from './views/html';
import { confirm, history, playerRow, preview, resetUnavailable, retentionMs } from '../players/data/actions';
import { editor, type Field } from '../players/data/editor';
import { readSave } from '../players/data/save';
import { levels } from '../../../src/game/economy/Balance';

export const canManage = (ctx: ServiceContext, actor: string) => ctx.config.playerDataOperators.includes(actor);
const route = '/admin/players/:player/data';
const url = (player: string) => '/admin/players/' + encodeURIComponent(player) + '/data';
const reason = html`<label>Reason<input name="reason" maxlength="500" required placeholder="Reason for this action" /></label>`;

function control(f: Field) {
  if (f.options) return html`<label>${f.label}<select name="${f.key}">${f.options.map(value => value === f.value
    ? html`<option selected>${value}</option>` : html`<option>${value}</option>`)}</select></label>`;
  if (f.min === undefined) return html`<label>${f.label}<input name="${f.key}" required value="${f.value}" autocomplete="off" /></label>`;
  return html`<label>${f.label}${f.max === Number.MAX_SAFE_INTEGER ? '' : ' · max ' + f.max}
    <input type="number" name="${f.key}" required min="${f.min}" max="${f.max}" value="${f.value}" /></label>`;
}

function heading(player: string, revision: number, savedAt: Date | null, nickname?: string | null) {
  return html`<span class="mono">${player}</span> ${nickname ? '· ' + nickname : ''} · Revision ${revision} · Last cloud save ${savedAt ? time(savedAt) : 'unavailable'}`;
}

const resetText = html`<p>Start again at <strong>City 1, Venue 1</strong>. Reset stations, door upgrades, rings, cash,
  quests, tutorials, campaign statistics and ordinary managers. Keep the account, profile, sign-in links, gems, ad tickets,
  paid benefits, consumables, purchase and reward receipts, and all event progress and inventory.</p>
  <p>Undo from History for <strong>90 days</strong>. Later purchases or claims can prevent a safe restore.
  Unsynced device progress cannot be backed up remotely. Ask the player to sync first.</p>`;
const deleteText = html`<p>Remove the account, profile, sign-in links, recovery key, cloud save, balances, inventory,
  event entries, awards and rankings. End every session and purge every support backup and pending preview.</p>
  <p><strong>No backup. No undo.</strong> Only a deletion marker, purchase replay safeguards and a scrubbed audit record remain.
  Store purchases are not refunded.</p>`;

function accountPanel(row: Awaited<ReturnType<typeof playerRow>>, player: string, csrf: string) {
  let problem = resetUnavailable(row);
  if (!problem) {
    try { readSave(row.backup, player); }
    catch (err) {
      if (!(err instanceof AdminError)) throw err;
      problem = err.message;
    }
  }
  const fields = html`${hidden('csrf', csrf)}${hidden('revision', row.revision)}${reason}`;
  return html`<div class="account-actions">
    <section><h2>Reset campaign progress</h2>${resetText}
      ${problem ? html`<p>${badge('warn', 'Reset unavailable')} ${problem}</p>` :
        html`<form method="post" class="data-submit" action="${url(player)}/reset/preview">
          ${fields}<button>Preview reset</button></form>`}
    </section>
    <section class="account-delete"><h2>Permanently delete account</h2>${deleteText}
      <form method="post" class="data-submit" action="${url(player)}/delete/preview">
        ${fields}<button class="danger">Preview deletion</button></form>
    </section></div>`;
}

function editPanel(row: Awaited<ReturnType<typeof playerRow>>, player: string, query: Form, csrf: string, now: Date) {
  const save = readSave(row.backup, player);
  const c = save.campaign;
  const city = query.city ?? String(c.location + 1), venue = query.venue ?? String(c.levelIndex + 1);
  const { groups } = editor(save, { city, venue }, +now);
  const moving = city !== String(c.location + 1) || venue !== String(c.levelIndex + 1);
  return html`<section>
    <h2>${row.nickname ?? save.profile.name} · City ${c.location + 1}, Venue ${c.levelIndex + 1}</h2>
    <p>Only synced progress is visible. Unsynced device progress may be lost when loading a correction.</p>
    ${!c.venueLayout ? html`<p>Pre-itinerary save. Only balances can be safely corrected with this catalog.</p>` : html`<form class="inline-form">
      <label>City<input name="city" type="number" min="1" max="1000000000" value="${city}" required /></label>
      <label>Venue<input name="venue" type="number" min="1" max="${levels.length}" value="${venue}" required /></label>
      <button>Load venue fields</button>
    </form>`}
  </section>
  <section><h2>Edit City ${city}, Venue ${venue}</h2>
    ${moving ? html`<p>${badge('warn','Venue change')} Showing entry values. Review station, door, ring and quest resets before confirming.</p>` : ''}
    <p>Enter exact amounts in decimal or scientific notation. Server wallets and paid entitlements are protected.</p>
    <form method="post" class="data-edit" action="${url(player)}/preview">
      ${hidden('csrf', csrf)}${hidden('revision', row.revision)}${hidden('city', city)}${hidden('venue', venue)}
      ${groups.map(group => html`<details ${group.title === 'Campaign balances' ? 'open' : ''}>
        <summary>${group.title}</summary>
        <div class="data-fields">${group.fields.map(control)}</div>
      </details>`)}
      <div class="data-submit">${reason}<button class="primary">Preview changes</button></div>
    </form></section>`;
}

async function historyPanel(ctx: ServiceContext, player: string, revision: number, cursor: string | undefined, csrf: string) {
  const result = await history(ctx.db, player, cursor);
  const now = ctx.clock.now();
  return html`<section id="history"><h2>History and backups</h2>
    ${result.rows.length ? result.rows.map(row => {
      const expiry = row.expires_at ?? new Date(+row.completed_at + retentionMs);
      const available = row.expires_at && expiry > now;
      return html`<article class="data-action">
        <div class="panel-head"><h3>#${row.id} · ${row.operation} ${row.source_id ? 'from #' + row.source_id : ''}
        · Revision ${row.before_revision} → ${row.after_revision}</h3>${time(row.completed_at)}</div>
        ${row.copy_from ? html`<p>Source ${row.copy_from} · Revision ${row.copy_revision} → Destination ${player}</p>` : ''}
        <p><strong>${row.actor}</strong> · ${row.reason}</p>
        ${badge(available ? 'live' : 'muted', available ? 'Expires' : 'Expired')} ${time(expiry)}
        ${available ? html`<form class="data-submit" method="post" action="${url(player)}/restore/preview">
          ${hidden('csrf', csrf)}${hidden('revision', revision)}${hidden('source', row.id)}${reason}
          <button><span>Preview restore</span>${row.operation === 'reset' ? ' · Undo reset' : ''}</button></form>` : ''}
      </article>`;
    }) : html`<p>No actions recorded.</p>`}
    ${result.cursor ? html`<a class="btn" href="${url(player)}/history?cursor=${result.cursor}">Older actions</a>` : ''}
  </section>`;
}

function previewPage(result: Awaited<ReturnType<typeof preview>>, csrf: string) {
  const { player, actor, operation, source } = result.request;
  const undo = !!source, deleting = operation === 'delete';
  const { rows, later, request } = result;
  const title = deleting ? 'Permanently delete account' : operation ? 'Reset campaign progress' :
    undo ? 'Restore from action #' + request.source : request.copyFrom ? 'Copy player data' : 'Proposed changes';
  const content = html`<section class="${deleting ? 'account-delete' : ''}"><h2>${title}</h2>
    <p>${actor} · ${request.reason}</p>
    ${deleting ? deleteText : operation ? resetText : ''}
    ${later ? html`<p>${badge('warn', 'Later progress at risk')} ${later} later cloud revisions. Check the current values below before replacing them.</p>` : ''}
    ${result.comparison ? copyComparison(result.comparison) : html`<div class="data-table"><table><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
    <tbody>${rows.map(r => html`<tr><th>${r.field}</th><td>${r.before}</td><td>${r.after}</td></tr>`)}</tbody></table></div>`}
    ${deleting ? '' : html`<p>Confirmation creates revision ${request.revision + 1} and backs up the current save for 90 days.
    The player must load the cloud save. Unsynced progress is invisible here.</p>`}
    <form method="post" action="${url(player)}${operation ? '/' + operation : ''}/confirm">
      ${hidden('csrf', csrf)}${hidden('id', result.id)}${hidden('requestHash', result.requestHash)}
      ${result.comparison ? html`<label>Type destination ID ${player}
        <input name="destination" autocomplete="off" required /></label>` : ''}
      ${deleting ? html`<div class="delete-check">
        <label>Re-enter the exact player ID <strong class="mono">${player}</strong>
          <input name="exactId" required autocomplete="off" spellcheck="false" /></label>
        <label><input type="checkbox" name="acknowledge" value="yes" required />
          I understand that all sessions and support backups will be lost and deletion cannot be undone.</label></div>` : ''}
      <div class="form-actions"><a class="btn" href="${url(player)}">Cancel</a>
        <button class="${deleting ? 'danger-solid' : 'primary'}" name="confirm" value="yes">${deleting ?
          'Permanently delete account' : operation ? 'Confirm campaign reset' : undo ? 'Confirm restore' : request.copyFrom ? 'Confirm copy' : 'Confirm changes'}</button>
      </div>
    </form></section>`;
  return page('Before and after', content, csrf, {
    meta: heading(player, request.revision, result.savedAt, result.nickname),
  });
}

function updatedPage(player: string, revision: number, csrf: string, reset = false) {
  return page(reset ? 'Campaign reset' : 'Cloud save updated', html`<section>
    <h2>${player} · Revision ${revision}</h2>
    <p>Ask the player to load the cloud save in Profile.</p>
    <a class="btn primary" href="${url(player)}#history">View history and backups</a>
    <a class="btn" href="${url(player)}">Return to player</a></section>`, csrf);
}

export function registerPlayerData(admin: FastifyInstance, ctx: ServiceContext,
  body: (req: FastifyRequest) => Form) {
  function playerAccess(req: FastifyRequest) {
    const { username: actor, csrf_token: csrf } = session(req);
    return requireOperator(req, actor, csrf);
  }
  function requireOperator(req: FastifyRequest, actor: string, csrf: string) {
    if (!canManage(ctx, actor)) throw new AdminError('Player data access required.', 403);
    const { player } = req.params as Form;
    return { actor, player, csrf };
  }
  for (const suffix of ['', '/history']) {
    admin.get(route + suffix, access('players.manage'), async (req, reply) => {
      const { player, csrf } = playerAccess(req);
      const query = req.query as Form;
      const row = await playerRow(ctx.db, player);
      let edit;
      if (!suffix) {
        try { edit = editPanel(row, player, query, csrf, ctx.clock.now()); }
        catch (error) {
          if (!(error instanceof AdminError)) throw error;
          edit = html`<section><h2>Editing unavailable</h2><p>${error.message}</p></section>`;
        }
      }
      const records = await historyPanel(ctx, player, row.revision, query.cursor, csrf);
      return reply.type('text/html').send(page('Data Management', html`
        ${suffix ? '' : html`<section id="copy"><h2>Copy player data</h2>
          <p>Destination <strong>${row.nickname}</strong> · <span class="mono">${player}</span>.
            To change destination, select another player in Player lookup.</p>
          <form class="data-submit" method="post" action="${url(player)}/copy/preview">
            ${hidden('csrf', csrf)}${hidden('revision', row.revision)}
            <label>Source player ID<input name="copyFrom" required autocomplete="off" placeholder="p-…" /></label>
            ${reason}<button>Preview copy</button>
          </form></section>`}
        ${suffix ? '' : accountPanel(row, player, csrf)}${edit}${records}`, csrf, {
        meta: heading(player, row.revision, row.saved_at, row.nickname),
        actions: suffix ? html`<a class="btn" href="${url(player)}">Back to editor</a>`
          : html`<a class="btn" href="/admin/players?id=${encodeURIComponent(player)}">Player lookup</a><a class="btn" href="#history">History</a>`,
      }));
    });
  }
  const options = { ...access('players.manage'), bodyLimit: 256 * 1024 };
  for (const mode of ['edit', 'restore', 'copy'] as const) {
    const path = mode === 'edit' ? '/preview' : '/' + mode + '/preview';
    admin.post(route + path, options, async (req, reply) => {
      const { player, actor, csrf } = playerAccess(req);
      const result = await preview(ctx, player, actor, body(req), mode);
      return reply.type('text/html').send(previewPage(result, csrf));
    });
  }
  admin.post(route + '/confirm', access('players.manage'), async (req, reply) => {
    const { player, actor, csrf } = playerAccess(req);
    const revision = await confirm(ctx, player, actor, body(req));
    return reply.type('text/html').send(updatedPage(player, revision, csrf));
  });

  for (const operation of ['reset', 'delete'] as const) {
    const path = route + '/' + operation;
    admin.post(path + '/preview', options, async (req, reply) => {
      const { username, csrf_token } = session(req);
      const { player, actor, csrf } = requireOperator(req, username, csrf_token);
      const result = await preview(ctx, player, actor, body(req), operation);
      return reply.type('text/html').send(previewPage(result, csrf));
    });
    admin.post(path + '/confirm', options, async (req, reply) => {
      const { username, csrf_token } = session(req);
      const { player, actor, csrf } = requireOperator(req, username, csrf_token);
      const revision = await confirm(ctx, player, actor, body(req), operation);
      if (operation === 'delete') return reply.type('text/html').send(page('Account permanently deleted', html`<section>
        <h2>${player}</h2><p>All sessions ended. Support backups and recovery links removed. No undo is available.</p>
        <a class="btn" href="/admin/players">Player lookup</a></section>`, csrf));
      return reply.type('text/html').send(updatedPage(player, revision, csrf, true));
    });
  }
}
