import { registerModeration, moderationPanel } from './moderation';
import { access, can, type Role } from './permissions';
import { registerAdminSessions, session, sessionKey, sessionCookieSeconds } from './sessions';
import { canManage, registerPlayerData } from './playerData';
import { eventStats, statsPath } from './views/eventStats';
import { readLteAnalytics } from './lteAnalytics';
import { lteAnalyticsPage } from './views/lteAnalytics';
import { statisticsPage } from './views/statistics';
import { operatorStatistics, saveStatisticsFilter } from './dailyStatistics';
import { registerExperimentAdmin } from './experiments';
import { registerConfigAdmin } from './remoteConfig';
import { registerMutationAdmin } from './mutations';
import { calendarActions, calendarView, occurrencePreview, type CalendarEntry } from './views/roster';
import { registerRewardArt, rewardWidgets } from './views/rewards';
import { exclusiveRotation } from '../../../src/lte/content/exclusiveRotation';
import { weeklyPanel } from './weekly';
import { registerRotationAdmin, rotationsPanel, type EventRotation } from './rotations';
import { skinAssetMime } from '../../../src/lte/content/skinAssets';
import type {} from '@fastify/cookie';
import { readFile } from 'node:fs/promises';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ServiceContext, MembershipReader } from '../module.js';
import { digest, newToken } from './auth.js';
import { startOperatorSession } from './operatorLogin';
import { manageAccess } from './operatorAccess';
import { GoogleSignInError, googleAuthUrl, verifyGoogleIdToken } from './google.js';
import { callbackView, loginView, operatorChip, usersView, type Operator, type PendingInvitation, type AccessEntry } from './views/operators.js';
import {
  AdminError,
  address,
  checklist,
  contentChecks,
  createDraft,
  fields,
  mutateOccurrence,
  parts,
  phase,
  type Action,
  type Form,
  type Occurrence,
} from './occurrences.js';
import { html, hidden, link, page, phaseBadge, shortTime, sidebar } from './views/html.js';
import { accessNotice, deniedHome } from './views/accessDenied';
import { validProfileFlag } from '../../../src/shared/countries';
import { browsePlayers, previousNames, profileById, searchNames } from './playerLookup';
import { lookupForm, playerView, resultsView } from './views/players';
import {
  actions,
  checkView,
  contentTables,
  editor,
  pins,
  selects,
  versionCard,
  type Version,
} from './views/calendar.js';
const sep = html`<span class="sep">·</span>`;

const loginKey = 'lte_admin_login';
/** Return to a dashboard page after sign-in, never to another site. */
function safeNext(next: unknown) {
  if (typeof next !== 'string' || !next.startsWith('/admin/')) return '/admin';
  const { pathname, search } = new URL(next, 'https://dashboard.invalid');
  if (!pathname.startsWith('/admin/') || pathname.startsWith('/admin/auth') || pathname.startsWith('/admin/login'))
    return '/admin';
  return pathname + search;
}

// Preserve report bookmarks after login. Direct requests still go through the
// normal route permission checks, including 403s for restricted pages.
function landingPage(role: Role, next: string) {
  const path = next.split('?')[0];
  if (can(role, 'events.manage'))
    return path === '/admin/users' && !can(role, 'users.manage') ? deniedHome(role, 'page') : next;
  if (['/admin/lte-analytics', '/admin/statistics', '/admin/remote-config', '/admin/experiments'].includes(path) ||
      /^\/admin\/experiments\/(?:legacy\/[\w-]+\/)?\d+\/results$/.test(path)) return next;
  return path === '/admin' ? '/admin/statistics' : deniedHome(role, 'page');
}
const body = (req: FastifyRequest): Form => {
  const data = req.body as Record<string, unknown> | undefined;
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.values(data).some((v) => typeof v !== 'string')
  )
    throw new AdminError('Invalid form.');
  return data as Form;
};
const params = (req: FastifyRequest) => req.params as Form;
function playerEffect(action: Action, row: Occurrence, form: Form, pollSeconds: number) {
  if (action === 'stop') return 'The event ends now. Accepted scores count and awards are granted.';
  if (action === 'cancel')
    return 'The event leaves the calendar on refresh. Downloaded content is discarded.';
  const effects = [];
  for (const [field, previous] of [
    ['startsAt', row.starts_at],
    ['endsAt', row.ends_at],
  ] as const) {
    if (!form[field]) continue;
    const delta = new Date(form[field]!).getTime() - previous.getTime();
    if (!Number.isFinite(delta) || delta === 0) continue;
    const units =
      Math.abs(delta) % 3600000 === 0 ? ([3600000, 'hours'] as const) : ([60000, 'minutes'] as const);
    effects.push(
      'The ' +
        (field === 'startsAt' ? 'start' : 'end') +
        ' moves ' +
        Number((Math.abs(delta) / units[0]).toFixed(2)) +
        ' ' +
        units[1] +
        ' ' +
        (delta > 0 ? 'later' : 'earlier') +
        '.'
    );
  }
  if (form.minClientVersion !== undefined && form.minClientVersion !== (row.min_client_version || ''))
    effects.push('Client eligibility changes.');
  if (!effects.length) return 'Players see no change to the event window or entry requirements.';
  return effects.join(' ') + ' Open clients update within ' + pollSeconds + ' seconds.';
}
export async function registerAdmin(app: FastifyInstance, ctx: ServiceContext, membership: MembershipReader) {
  // Encapsulate authentication, error pages and cache headers away from the player API.
  await app.register(async (admin) => {
    const options = registerAdminSessions(admin, ctx);
    const versions = async (): Promise<Version[]> =>
      (
        await ctx.db.query(
          'SELECT kind,id,version,sha256,bytes,published_at FROM content_versions ORDER BY kind,id,version DESC'
        )
      ).rows;
    const occurrence = async (id: string): Promise<Occurrence> => {
      const row = (await ctx.db.query('SELECT * FROM occurrences WHERE id=$1', [id])).rows[0];
      if (!row) throw new AdminError('Occurrence not found.', 404);
      return row;
    };
    admin.setErrorHandler((err, req, reply) => {
      const status = err instanceof AdminError ? err.statusCode : 500;
      const viewer = req.adminSession && !can(req.adminSession.role, 'events.manage');
      if (status === 500) {
        // PostgreSQL error details can include a failing row with a private save.
        if (req.routeOptions.url?.startsWith('/admin/players/:player/data')) req.log.error('Player data request failed');
        else req.log.error({ err }, 'Admin request failed');
      }
      return reply
        .code(status)
        .type('text/html')
        .send(
          page(
            'Request failed',
            html`<pre>${status === 500 ? 'An internal error occurred.' : (err as Error).message}</pre>
              <p>${req.routeOptions.url === '/admin/users' && req.adminSession?.role === 'admin'
                ? html`<a class="btn" href="/admin/users">Back to Users</a>`
                : viewer ? html`<a class="btn" href="/admin/statistics">Back to Statistics</a>`
                : html`<a class="btn" href="/admin">Back to calendar</a>`}</p>`,
            session(req)?.csrf_token
          )
        );
    });
    // Keep the cascade in order and serve one stylesheet.
    const styles = [
      'admin.css', 'controls.css', 'calendar.css', 'config.css', 'experiment-goals.css',
      'experiment-results.css', 'experiment-method.css', 'users.css', 'statistics.css', 'experiment-menu.css',
      'players.css', 'player-data.css',
    ];
    for (const [file, type, files] of [
      ['admin.css', 'text/css', styles],
      ['admin.js', 'text/javascript', ['admin.js', 'players.js']],
      ['lte-analytics.css', 'text/css', ['lte-analytics.css']],
      ['lte-analytics.js', 'text/javascript', ['lte-analytics.js']],
      ['editor.js', 'text/javascript', ['editor.js']],
    ] as const) {
      const asset = Buffer.concat(await Promise.all(files.map(name => readFile(new URL('./assets/' + name, import.meta.url)))));
      admin.get('/admin/assets/' + file, access('public'), async (_req, reply) => reply.type(type).send(asset));
    }
    const widget = (path: string) => readFile(new URL(import.meta.resolve('tom-select/dist/' + path)));
    const geoCss = Buffer.concat(await Promise.all([
      widget('css/tom-select.min.css'), readFile(new URL('./assets/statistics-filter.css', import.meta.url)),
    ]));
    const geoJs = await widget('js/tom-select.complete.min.js');
    admin.get('/admin/assets/statistics-filter.css', access('public'), async (_, reply) => reply.type('text/css').send(geoCss));
    admin.get('/admin/assets/tom-select.js', access('public'), async (_, reply) => reply.type('text/javascript').send(geoJs));
    const loginPage = (reply: FastifyReply, next: string, error?: string, status = 200) =>
      reply.code(status).type('text/html').send(page('Sign in', loginView({
        domain: ctx.config.googleDomain, configured: Boolean(ctx.config.googleClientId), next, error })));
    const callbackUrl = (req: FastifyRequest) => req.protocol + '://' + req.host + '/admin/auth/google/callback';
    // Only this browser can complete the attempt. Consume it once across API replicas.
    const attemptKey = (browser: string, state: string) =>
      ctx.config.redisPrefix + 'admin:google:' + digest(browser + ':' + state).toString('hex');
    admin.get('/admin/login', access('public'), async (req, reply) => loginPage(reply, safeNext((req.query as Form).next)));
    admin.get('/admin/auth/google', access('public'), async (req, reply) => {
      const clientId = ctx.config.googleClientId;
      if (!clientId) return reply.code(303).redirect('/admin/login');
      const browser = newToken(), state = newToken(), nonce = newToken();
      const next = safeNext((req.query as Form).next);
      await ctx.redis.set(attemptKey(browser, state), JSON.stringify({ nonce, next }), 'EX', 900);
      return reply
        .setCookie(loginKey, browser, { ...options, maxAge: 900 })
        .redirect(googleAuthUrl({ clientId, redirectUri: callbackUrl(req), state, nonce }));
    });
    admin.get('/admin/auth/google/callback', access('public'), async (_req, reply) =>
      reply.type('text/html').send(page('Signing in', callbackView())));
    admin.post('/admin/auth/google/callback', access('public'), async (req, reply) => {
      const f = body(req);
      const browser = req.cookies[loginKey];
      reply.clearCookie(loginKey, options);
      const clientId = ctx.config.googleClientId;
      const attempt = browser && f.state && await ctx.redis.getdel(attemptKey(browser, f.state));
      if (!clientId || !attempt) return loginPage(reply, '/admin', 'That sign-in attempt expired. Try again.', 401);
      const { nonce, next } = JSON.parse(attempt) as { nonce: string; next: string };
      if (f.error) return loginPage(reply, next, f.error === 'access_denied' ? 'Sign-in was cancelled.' : 'Google sign-in failed. Try again.', 401);
      try {
        const profile = await verifyGoogleIdToken(f.id_token || '', { clientId, nonce, now: ctx.clock.now() });
        const user = await startOperatorSession(ctx.db, ctx.config.googleDomain, profile, f.invite_proof, ctx.clock.now());
        req.log.info({ operator: profile.email }, 'Operator signed in');
        return reply
          .setCookie(sessionKey, user.token, { ...options, maxAge: sessionCookieSeconds })
          .code(303)
          .redirect(landingPage(user.role, next));
      } catch (error) {
        if (!(error instanceof GoogleSignInError)) throw error;
        req.log.warn({ reason: error.message }, 'Operator Google sign-in rejected');
        return loginPage(reply, next, error.message, 403);
      }
    });
    admin.post('/admin/logout', access('session.logout'), async (req, reply) => {
      await ctx.db.query('DELETE FROM admin_sessions WHERE token_hash=$1', [
        digest(req.cookies[sessionKey]!),
      ]);
      return reply.clearCookie(sessionKey, options).code(303).redirect('/admin/login');
    });
    // Resolve navigation for every page, including errors, from the authorized request.
    admin.addHook('onSend', async (req, reply, payload) => {
      const s = req.adminSession;
      if (!s || typeof payload !== 'string' || !String(reply.getHeader('content-type')).startsWith('text/html')) return payload;
      return payload.replace('<!--sidebar-->', () =>
        sidebar(s.role, operatorChip(s), s.csrf_token).value + accessNotice(s.role, req.url));
    });
    admin.get('/admin/users', access('users.manage'), async (req, reply) => {
      const { rows } = await ctx.db.query<Operator>(
        `SELECT u.*, i.invited_by,i.send_status,i.send_error_code,
          (SELECT count(*)::int FROM admin_sessions s WHERE s.username=u.username AND s.expires_at>$1) AS sessions,
          coalesce(o.n,0) + coalesce(c.n,0) AS edits, greatest(o.at, c.at) AS last_edit_at
        FROM admin_users u
        LEFT JOIN admin_invitations i ON i.email=u.email AND i.accepted_at IS NOT NULL
        LEFT JOIN (SELECT actor, count(*)::int n, max(created_at) at FROM occurrence_revisions GROUP BY actor) o ON o.actor=u.username
        LEFT JOIN (SELECT actor, count(*)::int n, max(changed_at) at FROM remote_config_history GROUP BY actor) c ON c.actor=u.username
        ORDER BY u.disabled, u.last_seen_at DESC NULLS LAST, u.created_at`, [ctx.clock.now()]);
      const pending = await ctx.db.query<PendingInvitation>(
        `SELECT email,role,invited_by,invited_at,send_attempt_id,send_status,send_error_code
         FROM admin_invitations WHERE accepted_at IS NULL AND revoked_at IS NULL ORDER BY invited_at DESC`);
      const history = await ctx.db.query<AccessEntry>(
        `SELECT actor,target,action,previous_role,new_role,occurred_at FROM admin_access_log ORDER BY id DESC LIMIT 50`);
      const csrf = session(req).csrf_token;
      return reply.type('text/html').send(page('Users',
        usersView(rows, pending.rows, history.rows, session(req).username, csrf, ctx.clock.now(), ctx.config.googleDomain), csrf,
        { meta: html`Only Admins can manage dashboard access.` }));
    });
    admin.post('/admin/users', access('users.manage'), async (req, reply) => {
      await manageAccess(ctx, session(req).username, body(req));
      return reply.code(303).redirect('/admin/users');
    });
    admin.get('/admin/lte-analytics', access('statistics.read'), async (req, reply) => {
      const operator = session(req);
      const runs = await readLteAnalytics(ctx);
      const query = new URL(req.url, 'http://localhost').searchParams;
      return reply.type('text/html').send(lteAnalyticsPage(
        runs, ctx.clock.now(), operator.csrf_token, query, can(operator.role, 'events.manage')
      ));
    });
    admin.get('/admin/statistics', access('statistics.read'), async (req, reply) => {
      const operator = session(req);
      const persist = can(operator.role, 'statistics.preferences');
      const query = new URL(req.url, 'http://localhost').searchParams;
      const { report, filter } = await operatorStatistics(ctx, persist ? operator.username : undefined, query);
      return reply.type('text/html').send(statisticsPage(report, ctx.clock.now(), operator.csrf_token, filter, persist));
    });
    admin.post('/admin/statistics/versions', access('statistics.preferences'), async (req, reply) => {
      await saveStatisticsFilter(ctx, session(req).username, body(req));
      return reply.code(303).redirect('/admin/statistics');
    });
    registerRewardArt(admin);
    registerConfigAdmin(admin, ctx, body);
    registerMutationAdmin(admin, ctx, body);
    registerExperimentAdmin(admin, ctx, body);
    registerRotationAdmin(admin, ctx, body, versions);
    admin.post('/admin/weekly/:id', access('events.manage'), async (req, reply) => {
      const f = body(req);
      if (!['pause','resume'].includes(f.action)) throw new AdminError('Unknown series action.');
      const updated = await ctx.db.query(
        "UPDATE weekly_series SET paused=$2,issue='',revision=revision+1 WHERE source_id=$1 AND revision::text=$3 AND paused<>$2",
        [params(req).id, f.action === 'pause', f.revision]);
      if (!updated.rowCount) throw new AdminError('This weekly schedule changed. Refresh and try again.', 409);
      return reply.code(303).redirect('/admin');
    });
    admin.get('/admin', access('events.manage'), async (req, reply) => {
      const rows = (await ctx.db.query<Occurrence>('SELECT * FROM occurrences ORDER BY starts_at,id')).rows;
      const entries: CalendarEntry[] = [];
      for (const row of rows) {
        try {
          entries.push({ row, preview: await ctx.content.summarize(...parts(fields(row))) });
        } catch (error) {
          req.log.warn({ err: error, occurrence: row.id }, 'Calendar preview unavailable');
          entries.push({ row });
        }
      }
      const [series, rotations] = await Promise.all([
        ctx.db.query('SELECT * FROM weekly_series ORDER BY next_start'),
        ctx.db.query<EventRotation>('SELECT * FROM event_rotations ORDER BY paused, next_start, id'),
      ]);
      const csrf = session(req).csrf_token;
      return reply.type('text/html').send(page('Event calendar',
        html`${calendarView(entries, ctx.clock.now())}${rotationsPanel(rotations.rows, csrf)}${weeklyPanel(series.rows, csrf)}`, csrf,
        { actions: calendarActions }));
    });
    admin.get('/admin/event-rewards', access('events.manage'), async (req, reply) => {
      const { rows: scheduled } = await ctx.db.query<{
        skin: string; skinVersion: number; balance: string; pack: string; packVersion: number;
      }>(
        `SELECT skin_id AS skin, skin_version AS "skinVersion", balance_id || '@' || balance_version AS balance,
                reward_pack_id AS pack, reward_pack_version AS "packVersion"
           FROM occurrences
          WHERE state IN ('scheduled','active') AND ends_at > $1 AND skin_id = ANY($2::text[])
          GROUP BY skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version
          ORDER BY min(starts_at), skin_id`, [ctx.clock.now(), exclusiveRotation.map(event => event.skin)]);
      const scheduledThemes = new Set(scheduled.map(event => event.skin));
      const events = [...scheduled, ...exclusiveRotation.filter(event => !scheduledThemes.has(event.skin))];
      const cards = await Promise.all(events.map(async event => {
        const preview = await ctx.content.summarize(
          { id: event.skin, version: event.skinVersion },
          address(event.balance),
          { id: event.pack, version: event.packVersion }
        );
        const final = preview.stages.at(-1)!;
        const bands = preview.ranks.filter(band => band.items.some(item => item.kind === 'event-manager-level'));
        return html`<section><h2>${preview.name}</h2>
          <h3>Final milestone · Stage ${final.stage}</h3>${rewardWidgets(final.items)}
          <details class="payouts"><summary>Leaderboard rewards <span class="count">${bands.length}</span></summary>
          ${bands.map(band => html`<h4>Place ${band.from === band.to ? band.from : band.from + '–' + band.to}</h4>${rewardWidgets(band.items)}`)}
          </details><p class="source">Reward pack · <a class="id" href="/admin/content/reward-pack/${event.pack}/${event.packVersion}">${event.pack}@${event.packVersion}</a></p></section>`;
      }));
      return reply.type('text/html').send(page('Event manager rewards',
        html`<p class="lede">The final milestone and a top-three finish each give one manager level. Earning both gives two.
          The <a href="/admin">calendar</a> shows which reward pack each scheduled event uses.</p><div class="reward-grid">${cards}</div>`, session(req).csrf_token));
    });
    admin.get('/admin/occurrences/new', access('events.manage'), async (req, reply) =>
      reply
        .type('text/html')
        .send(
          page(
            'Create a draft',
            html`<section>${editor(await versions(), session(req).csrf_token, ctx.clock.now())}</section>`,
            session(req).csrf_token
          )
        )
    );
    admin.post('/admin/occurrences', access('events.manage'), async (req, reply) => {
      const id = await createDraft(ctx, body(req), session(req).username);
      return reply.code(303).redirect('/admin/occurrences/' + id);
    });
    const statsPage = async (row: Occurrence, req: FastifyRequest, now: Date) => {
      const summary = await ctx.content.summarize(...parts(fields(row))).catch(error => {
        req.log.warn({ err: error, occurrence: row.id }, 'Event stats title unavailable');
      });
      return eventStats(ctx.db, row, summary?.name ?? row.skin_id, now, session(req).csrf_token);
    };
    admin.get('/admin/current-event', access('events.manage'), async (req, reply) => {
      const now = ctx.clock.now();
      const { rows } = await ctx.db.query<Occurrence>(
        "SELECT * FROM occurrences WHERE state IN ('active','scheduled') AND starts_at <= $1 AND ends_at > $1", [now]);
      return reply.type('text/html').send(rows[0] ? await statsPage(rows[0], req, now)
        : page('Current event', html`<p class="empty" data-refresh-event>No event is running.</p>
          <a href="/admin">Event calendar</a>`, session(req).csrf_token));
    });
    admin.get('/admin/occurrences/:id/stats', access('events.manage'), async (req, reply) => {
      const row = await occurrence(params(req).id!);
      return reply.type('text/html').send(await statsPage(row, req, ctx.clock.now()));
    });
    admin.get('/admin/occurrences/:id', access('events.manage'), async (req, reply) => {
      const row = await occurrence(params(req).id!);
      const f = fields(row),
        now = ctx.clock.now(),
        csrf = session(req).csrf_token;
      const [all, checks, history] = await Promise.all([
        versions(),
        checklist(ctx, ctx.db, f, row.id, now),
        ctx.db.query('SELECT * FROM occurrence_revisions WHERE occurrence_id=$1 ORDER BY revision DESC', [
          row.id,
        ]),
      ]);
      const summary = await ctx.content.summarize(...parts(f));
      const selected = pins.map(
        ([k, kind]) => all.find((v) => v.kind === kind && v.id + '@' + v.version === f[k])!
      );
      const descriptor = {
        id: row.id,
        revision: row.revision,
        startsAt: f.startsAt,
        endsAt: f.endsAt,
        ...Object.fromEntries(
          selected.map((v, i) => [
            pins[i]![0],
            { id: v.id, version: v.version, bytes: v.bytes, sha256: v.sha256 },
          ])
        ),
        minClientVersion: row.min_client_version,
      };
      return reply.type('text/html').send(
        page(
          summary.name,
          html`<div class="detail-grid">
            <div>
              ${occurrencePreview(row, summary)}
              <section>
                <h2>Scheduling checklist</h2>
                ${checkView(checks)}${actions(row, csrf, now, checks)}
              </section>
              <section>
                <h2>Edit occurrence</h2>
                ${editor(all, csrf, now, row)}
              </section>
            </div>
            <aside>
              <section>
                <h2>Published content versions</h2>
                <div class="version-cards">${selected.map(versionCard)}</div>
              </section>
              <details>
                <summary>Player descriptor</summary>
                <pre>${JSON.stringify(descriptor, null, 2)}</pre>
              </details>
              <section>
                <h2>Revision history <span class="count">${history.rows.length}</span></h2>
                <ol class="revisions">
                  ${history.rows.map(
                    (r) =>
                      html`<li><details>
                        <summary><b>Revision ${r.revision}</b> · ${r.kind} · ${r.actor} · ${shortTime(r.created_at)}</summary>
                        ${r.reason ? html`<p>${r.reason}</p>` : ''}
                        <pre>${JSON.stringify(r, null, 2)}</pre>
                      </details></li>`
                  )}
                </ol>
              </section>
            </aside>
          </div>`,
          csrf,
          {
            tabs: html`<nav class="tabs" aria-label="Event views"><a href="/admin/occurrences/${row.id}" aria-current="page">Overview</a>
              <a href="${statsPath(row.id)}">Event stats</a></nav>`,
            meta: html`${phaseBadge(phase(row, now))}${link(row)}${sep}Revision ${row.revision}${sep}${shortTime(
              row.starts_at
            )} – ${shortTime(row.ends_at)}`,
          }
        )
      );
    });
    for (const action of ['edit', 'schedule', 'stop', 'cancel', 'duplicate'] as Action[]) {
      admin.post('/admin/occurrences/:id/' + action, access('events.manage'), async (req, reply) => {
        const row = await occurrence(params(req).id!),
          f = body(req),
          csrf = session(req).csrf_token;
        const state = phase(row, ctx.clock.now());
        if (['active', 'upcoming'].includes(state) && action !== 'duplicate' && f.reviewed !== state) {
          const count = await membership.joinedCount(row.id);
          const effect = playerEffect(action, row, f, ctx.config.calendarPollS);
          return reply.type('text/html').send(
            page(
              'Confirm ' + action,
              html`<section>
                <div class="callout ${['stop', 'cancel'].includes(action) ? 'danger' : 'warn'}">
                  <p><b>${count} players joined.</b> ${effect}</p>
                </div>
                ${(() => {
                  const changes = Object.entries(fields(row)).filter(([k, v]) => f[k] !== undefined && f[k] !== v);
                  return changes.length
                    ? html`<div class="table-wrap diff"><table>
                        <thead><tr><th>Field</th><th>Current</th><th>New</th></tr></thead>
                        <tbody>${changes.map(([k, v]) => html`<tr><td class="mono">${k}</td><td class="mono">${v}</td><td class="mono">${f[k]}</td></tr>`)}</tbody>
                      </table></div>`
                    : '';
                })()}
                <form method="post">
                  ${Object.entries(f)
                    .filter(([k]) => !['reviewed', 'confirm'].includes(k))
                    .map(([k, v]) => hidden(k, v))}${hidden('reviewed', state)}${f.reason === undefined
                    ? html`<label>Reason<input name="reason" placeholder="Shown in the revision history" /></label>`
                    : ''}${action === 'stop'
                    ? html`<label>Type <code>${row.id}</code> to stop now<input required name="confirm" autocomplete="off" /></label>`
                    : ''}<div class="form-actions"><button class="${['stop', 'cancel'].includes(action) ? 'danger-solid' : 'primary'}">Confirm ${action}</button>
                  <a class="btn ghost" href="/admin/occurrences/${row.id}">Go back</a></div>
                </form>
              </section>`,
              csrf,
              { meta: html`${phaseBadge(state)}${link(row)}` }
            )
          );
        }
        const id = await mutateOccurrence(ctx, row.id, action, f, session(req).username);
        return reply.code(303).redirect('/admin/occurrences/' + id);
      });
    }
    admin.get('/admin/content', access('events.manage'), async (req, reply) => {
      const f = req.query as Form,
        all = await versions(),
        csrf = session(req).csrf_token;
      const rows: Occurrence[] = (await ctx.db.query('SELECT * FROM occurrences ORDER BY id')).rows;
      const checks = f.skin || f.balance || f.rewardPack ? await contentChecks(ctx, ctx.db, f) : null;
      return reply.type('text/html').send(
        page(
          'Published content',
          html`<section>
              <h2>Check a combination</h2>
              <form>${selects(all, f)}<div class="form-actions"><button class="primary">Check combination</button></div></form>
              ${checks ? html`<div class="checks-result">${checkView(checks)}</div>` : ''}
            </section>
            ${contentTables(all, rows)}`,
          csrf
        )
      );
    });
    admin.get('/admin/content/:kind/:id/:version', access('events.manage'), async (req, reply) => {
      const p = params(req);
      const row = (
        await ctx.db.query('SELECT body FROM content_versions WHERE kind=$1 AND id=$2 AND version::text=$3', [
          p.kind,
          p.id,
          p.version,
        ])
      ).rows[0];
      if (!row) throw new AdminError('Document not found.', 404);
      return reply.type('application/json').send(row.body);
    });
    admin.get('/admin/content/skin/:id/:version/assets/:file', access('events.manage'), async (req, reply) => {
      const p = params(req);
      const row = (
        await ctx.db.query(
          'SELECT body FROM content_assets WHERE skin_id=$1 AND skin_version::text=$2 AND file=$3',
          [p.id, p.version, p.file]
        )
      ).rows[0];
      if (!row) throw new AdminError('Asset not found.', 404);
      return reply.type(skinAssetMime(p.file)).send(row.body);
    });
    registerModeration(admin, ctx, body);
    registerPlayerData(admin, ctx, body);
    admin.get('/admin/players/flag/:code', access('players.manage'), async (req, reply) => {
      const code = params(req).code;
      if (!validProfileFlag(code)) throw new AdminError('Flag not found.', 404);
      const file = new URL('../../../assets/raw/hud/flag-' + code.toLowerCase() + '.png', import.meta.url);
      return reply.type('image/png').send(await readFile(file));
    });
    admin.get('/admin/players', access('players.manage'), async (req, reply) => {
      const { id, q, cursor = '' } = req.query as Form;
      const input = id ?? q ?? '';
      const term = typeof input === 'string' ? input.trim() : null;
      const cursorPattern = term ? /^-?[ep]:p-[a-z0-9]{3,32}$/ : /^-?b:p-[a-z0-9]{3,32}$/;
      if (term === null || term.length > 128 || term.includes('\0') ||
          typeof cursor !== 'string' || (cursor && !cursorPattern.test(cursor)))
        throw new AdminError('Check the search text or start a new search.');
      const csrf = session(req).csrf_token;
      const enabled = ctx.config.nicknameSearch;
      const send = (content: ReturnType<typeof html>) => reply.type('text/html').send(
        page('Player lookup', html`${lookupForm(term, enabled)}${content}`, csrf));
      if (!term) {
        const page = await browsePlayers(ctx.db, cursor);
        return send(resultsView('', page));
      }
      // Shared links keep referring to a specific ID even after account deletion.
      if (id !== undefined) {
        const player = await profileById(ctx.db, term);
        if (!player) return send(html`<p class="empty">Player not found.</p>`);
        const history = await previousNames(ctx.db, term).catch(error => {
          req.log.warn({ code: error.code }, 'Nickname history unavailable');
          return null;
        });
        const manage = canManage(ctx, session(req).username)
          ? html`<a class="btn primary" href="/admin/players/${encodeURIComponent(player.id)}/data">Data Management</a>` : '';
        const moderation = await moderationPanel(ctx, player.id, session(req), req.query as Form);
        return send(html`${playerView(player, history, moderation.status)}${manage}${moderation.content}`);
      }
      if (/^p-[a-z0-9]{3,32}$/.test(term) &&
          (await ctx.db.query('SELECT 1 FROM players WHERE id=$1 AND deleted_at IS NULL', [term])).rowCount)
        return reply.code(303).redirect('/admin/players?id=' + encodeURIComponent(term));
      if (!enabled) return send(html`<p class="empty">Nickname search is off. Enter an exact player ID.</p>`);
      const matches = await searchNames(ctx.db, term, cursor).catch(error => {
        req.log.error({ code: error.code }, 'Nickname search failed');
        return { players: [], message: 'Nickname search is unavailable. Try a player ID.' };
      });
      return send(resultsView(term, matches));
    });
  });
}
