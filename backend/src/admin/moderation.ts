import { access } from './permissions';
import { session } from './sessions';
import { rewardWidgets } from './views/rewards';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ServiceContext } from '../module';
import { ApiError } from '../platform/errors';
import { currentBan, moderate, type Proposal } from '../players/bans';
import { AdminError, type Form } from './occurrences';
import { badge, hidden, html, page, time } from './views/html';

type Session = { username: string; csrf_token: string };
const allowed = (ctx: ServiceContext, s: Session) => ctx.config.moderators.includes(s.username.toLowerCase());
const profile = (id: string) => '/admin/players?id=' + encodeURIComponent(id);
const lengths = new Map([['1h',1],['24h',24],['3d',72],['7d',168],['30d',720]]);
const label = (scope: string) => scope === 'gameplay' ? 'Ban gameplay' : 'Ban online play';
const deadline = (date: Date | null) => date ? time(date) : 'Permanent';
const change = (state: {scope: string; expires_at: string | null; ended_at: string | null} | null) =>
  state && !state.ended_at ? html`${state.scope} · ${deadline(state.expires_at ? new Date(state.expires_at) : null)}` : 'Active access';

export async function moderationPanel(ctx: ServiceContext, id: string, s: Session, query: Form) {
  if (!allowed(ctx,s)) return { status: null, content: html`<p class="hint">Moderator permission required to manage access.</p>` };
  const { ban, now } = await currentBan(ctx,id);
  const cursor = query.before;
  if (cursor && !/^\d{1,18}$/.test(cursor)) throw new AdminError('Invalid history cursor.');
  const { rows } = await ctx.db.query(`SELECT * FROM player_moderation_actions WHERE player_id=$1
    ${cursor ? 'AND (at,id)<(SELECT at,id FROM player_moderation_actions WHERE id=$2 AND player_id=$1)' : ''}
    ORDER BY at DESC,id DESC LIMIT 11`,cursor ? [id,cursor] : [id]);
  const remaining = ban?.expires_at && Math.ceil((ban.expires_at.getTime()-now.getTime())/1000);
  const status = ban ? badge('failed', ban.scope === 'online' ? 'Online play banned' : 'Gameplay banned') : badge('live','Active');
  return { status, content: html`<section>
    <div class="panel-head"><h2>Moderation</h2>${status}</div>
    ${query.changed === '1' ? html`<p class="hint">Access changed since the preview. Review the current status before acting again.</p>` : ''}
    ${ban ? html`<dl class="facts"><dt>Operator</dt><dd>${ban.operator}</dd><dt>Reason</dt><dd class="ban-reason">${ban.reason}</dd>
      <dt>Started</dt><dd>${time(ban.started_at)}</dd><dt>Expires</dt><dd>${deadline(ban.expires_at)}</dd>
      ${remaining ? html`<dt>Remaining</dt><dd data-ban-seconds="${remaining}">${remaining} seconds</dd>` : ''}
      </dl>` : ''}
    <p>Both bans stop events, online play, score submissions and cloud saves. Gameplay bans also stop the offline campaign. Store access stays open.</p>
    <form method="post" action="/admin/players/moderation" class="moderation">
    ${hidden('id',id)}${hidden('csrf',s.csrf_token)}${hidden('request',randomUUID())}
    ${ban ? html`${hidden('scope',ban.scope)}${hidden('target',ban.id + ':' + ban.revision)}<label>Action<select name="action"><option value="adjust">Change duration</option>
      <option value="release">Unban now</option></select></label>` :
      html`${hidden('action','ban')}<label>Scope<select name="scope"><option value="online">Ban online play</option>
      <option value="gameplay">Ban gameplay</option></select></label>`}
    <label>Duration from now<select name="duration">${[...lengths.keys(),'Permanent','Custom'].map(v=>html`<option>${v}</option>`)}</select></label>
    <label>Custom deadline (UTC)<input type="datetime-local" name="custom"></label>
    <label class="wide">Reason · Visible to the player<textarea name="reason" rows="3" required maxlength="500"></textarea></label>
    <button class="primary">Preview action</button></form></section>
    <section><div class="panel-head"><h2>Ban history</h2>${cursor ? html`<a href="${profile(id)}">Latest</a>` : ''}</div>
    ${rows.length ? html`<div class="table-wrap"><table><thead><tr><th>When</th><th>Action / operator</th><th>Before</th><th>After</th><th>Reason and impact</th></tr></thead>
      <tbody>${rows.slice(0,10).map(r=>html`<tr><td>${time(r.at)}</td><td>${r.action}<br>${r.actor}</td>
        <td>${change(r.before_state)}</td><td>${change(r.after_state)}</td><td class="ban-reason">${r.reason}
        ${r.affected.campaign?.length ? html`<div>Campaign · ${r.affected.campaign.join(', ')}</div>` : ''}
        ${r.affected.events?.map((e: {bucket:string})=>html`<div>${e.bucket}</div>`)}
        ${r.affected.rewards?.map((a: {id:string})=>html`<div>Cancelled ${a.id}</div>`)}</td></tr>`)}</tbody></table></div>
      ${rows.length>10 ? html`<a class="btn" href="${profile(id)}&before=${rows[9].id}">Older actions</a>` : ''}` : 'No moderation actions.'}</section>` };
}

function readProposal(f: Form, now: Date): Proposal {
  const { action,scope,reason,request } = f;
  if ((action !== 'ban' && action !== 'adjust' && action !== 'release') ||
      (scope !== 'gameplay' && scope !== 'online') || !request || !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(request))
    throw new AdminError('Invalid moderation action.');
  if (!reason?.trim() || reason.length > 500 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(reason)) throw new AdminError('Enter a reason of 1–500 characters.');
  let expires = null;
  if (action !== 'release' && f.duration !== 'Permanent') {
    const hours = lengths.get(f.duration!);
    expires = hours ? new Date(now.getTime()+hours*3600000) : new Date(f.custom + 'Z');
    if (!Number.isFinite(expires.getTime())) throw new AdminError('Choose a valid deadline in UTC.');
  }
  const target = action === 'ban' ? null : f.target;
  if (target === undefined || (target !== null && !/^\d+:\d+$/.test(target)))
    throw new AdminError('Refresh the player profile before changing access.',409);
  return { action,scope,reason:reason.replace(/\r\n?/g,'\n'),request,expires,target };
}

export function registerModeration(admin: FastifyInstance, ctx: ServiceContext,
  body: (r: FastifyRequest)=>Form) {
  admin.post('/admin/players', access('players.manage'), async req => {
    if (!allowed(ctx,session(req))) throw new AdminError('Moderator permission required.',403);
    throw new AdminError('This form is outdated. Refresh the player profile and preview the action in Moderation.',409);
  });
  admin.post('/admin/players/moderation', access('players.manage'), async (req,reply)=>{
    const s = session(req);
    if (!allowed(ctx,s)) throw new AdminError('Moderator permission required.',403);
    const f = body(req), id = f.id;
    if (!id) throw new AdminError('Invalid player action.');
    const p = readProposal(f,ctx.clock.now());
    const result = await moderate(ctx,id,s.username,p,f.token).catch(err=>{
      if (err instanceof ApiError) throw new AdminError(err.message,err.status);
      throw err;
    });
    if (result.done) return reply.code(303).redirect(profile(id));
    if (result.unchanged) throw new AdminError('Choose a different deadline.');
    if (result.invalid) throw new AdminError('Choose a future deadline.');
    if (result.changed) return reply.code(303).redirect(profile(id)+'&changed=1');
    const { impact,ban,token,stale } = result;
    return reply.code(stale ? 409 : 200).type('text/html').send(page('Confirm moderation',html`<section>
      ${stale ? html`<p class="warn">Access changed. Review the refreshed preview.</p>` : ''}
      <h2>${p.action === 'release' ? 'Unban' : p.action === 'adjust' ? 'Change duration' : label(p.scope)} · <code>${id}</code></h2>
      <dl class="facts"><dt>Scope</dt><dd>${p.scope === 'online' ? 'Online play only · offline campaign available' : 'Gameplay and online play'}</dd>
      ${ban ? html`<dt>Current deadline</dt><dd>${deadline(ban.expires_at)}</dd>` : ''}
      <dt>New deadline</dt><dd>${p.action === 'release' ? 'Lift immediately' : deadline(p.expires)}</dd>
      <dt>Visible to the player</dt><dd class="ban-reason">${p.reason}</dd></dl>
      ${impact ? html`<p class="hint">Standings and rewards are estimates. Confirmation uses the latest eligible entries and unclaimed rewards.</p>` : ''}
      <h3>Affected boards</h3>
      ${impact ? html`<p>Campaign · ${impact.campaign.join(', ') || 'No current ranking'}</p>
        ${impact.events.map(e=>html`<p>${e.bucket} · rank ${e.place} · ${e.promoted} move up</p>`)}` : 'No additional removals'}
      <h3>Unclaimed rewards to cancel</h3>${impact?.rewards.length ? impact.rewards.map(r=>html`<p class="mono">${r.id}</p>${rewardWidgets(r.items)}`) : 'None'}
      <p>Removed positions, event entries and cancelled rewards will stay removed.</p>
      <form method="post" action="/admin/players/moderation" class="inline-form">
      ${hidden('csrf',s.csrf_token)}${hidden('id',id)}${hidden('token',token)}${hidden('request',p.request)}
      ${p.target ? hidden('target',p.target) : ''}${hidden('action',p.action)}${hidden('scope',p.scope)}${hidden('duration',p.expires ? 'Custom' : 'Permanent')}
      ${hidden('custom',p.expires?.toISOString().slice(0,-1) ?? '')}${hidden('reason',p.reason)}
      <a class="btn" href="${profile(id)}">Cancel</a><button class="danger">Confirm</button></form>
      </section>`,s.csrf_token));
  });
}
