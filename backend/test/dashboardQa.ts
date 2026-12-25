import type { FastifyInstance } from 'fastify';
import type { ServiceContext } from '../src/module';
import type { DailyStatistics } from '../src/admin/dailyStatistics';
import { access } from '../src/admin/permissions';
import { registerAdminSessions, session } from '../src/admin/sessions';
import { hidden, html, page, sidebar } from '../src/admin/views/html';
import { operatorChip } from '../src/admin/views/operators';
import { empty } from '../src/experiments/results/statistics';
import { z } from 'zod';

const key = 'qa_access_check';
const path = '/admin/qa';

async function seed(ctx: ServiceContext, admin: string) {
  const { db, redis, config } = ctx;
  const editor = 'qa-editor@' + config.googleDomain;
  if (!z.email().safeParse(admin).success || !admin.endsWith('@' + config.googleDomain) || admin === editor)
    throw Error('Pass a designated company email to admin:qa.');

  // The named Admin still needs a verified Workspace login. No password or
  // session is issued by the fixture, including for the synthetic Editor.
  await db.query(`INSERT INTO admin_users(username,disabled,created_at) VALUES ('qa_seed',true,now())`);
  await db.query(`INSERT INTO admin_users(username,email,google_sub,display_name,created_at,role)
    VALUES ($1,$1,'qa-editor','Sample Editor',now()-interval '10 days','editor')`, [editor]);
  await db.query(`INSERT INTO admin_invitations(email,role,invited_by) VALUES ($1,'admin','qa_seed')`, [admin]);
  await db.query(`INSERT INTO admin_access_log(actor,target,action,new_role) VALUES ('qa_seed',$1,'invite','admin')`, [admin]);

  const checked = Date.now();
  const stats: DailyStatistics = {
    checked, versions: ['0.1.4'], excluded: [],
    days: Array.from({ length: 14 }, (_, i) => ({
      day: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Yerevan' }).format(checked - (13 - i) * 86400000),
      revenue: 120 + 9 * i + (i % 3) * 7, installs: 60 + 3 * i, dau: 860 + 22 * i,
      lifetime: { revenue: 6000 + 180 * i, users: 4200 + 66 * i },
    })),
    forecast: { revenue: 320, installs: 120, dau: 1220, lifetime: { revenue: 8500, users: 5200 } },
  };
  for (const suffix of ['', ':selection:']) {
    const cache = config.redisPrefix + 'admin:daily-statistics' + suffix;
    await redis.multi().hset(cache, 'snapshot', JSON.stringify(stats)).expire(cache, 86400).exec();
  }

  const groups = [{ name: 'Control', percent: 50, overrides: {} },
    { name: 'Variant', percent: 50, overrides: { [key]: 20 } }];
  const legacyGroups = groups.map(({ name, percent }, i) => ({ name, percent, value: 10 + i * 10 }));
  const { rows: [, legacy] } = await db.query(
    `INSERT INTO remote_config(key,kind,value,groups,test,description) VALUES
      ($1,'number','10','[]',0,'Disposable access check'),
      ('qa_legacy','number','10',$2,nextval('remote_config_test_seq'),'Sample legacy test') RETURNING test`,
    [key, JSON.stringify(legacyGroups)]);
  await db.query(`INSERT INTO remote_config_history(key,actor,changed_at,snapshot)
    SELECT key,$1,now()-interval '4 days',to_jsonb(r) FROM remote_config r WHERE key='qa_legacy'`, [editor]);
  const { rows: [report, draft] } = await db.query(
    `INSERT INTO config_experiments(name,new_players_only,groups,actor,started_at,stopped_at) VALUES
      ('QA conversion report',false,$1,$2,now()-interval '4 days',now()-interval '1 day'),
      ('QA editable draft',false,$1,$2,NULL,NULL) RETURNING id`, [JSON.stringify(groups), editor]);
  const binary = (x: number) => [{ ...empty(), assigned: 1000, n: 1000, x, y: 1000, xx: x, yy: 1000,
    xy: x, positive: x, negative: 1000 - x }];
  for (const id of [report.id, -legacy.test]) {
    await db.query(`INSERT INTO experiment_result_plans(experiment_id,revision,goals,hours,configured_at,actor)
      VALUES ($1,1,'{iap_conversion}',24,now()-interval '4 days',$2)`, [id, editor]);
    await db.query(`INSERT INTO experiment_result_windows(experiment_id,from_hour,to_hour,goals,look,
      covered_until,last_batch,published,published_at,finished)
      VALUES ($1,0,24,'{iap_conversion}',8,now()-interval '2 days',$2,$2,now()-interval '1 day',true)`,
      [id, JSON.stringify([binary(100), binary(id > 0 ? 132 : 115)])]);
  }
  return { report: report.id, draft: draft.id, legacy: legacy.test };
}

// Registered by the isolated test harness only. The normal API never imports this module.
export function dashboardQa(admin: string) {
  return async (app: FastifyInstance, ctx: ServiceContext) => {
    const { config } = ctx;
    if (config.env !== 'local') throw Error('Dashboard QA is local only.');
    const sample = await seed(ctx, admin);
    const apiKey = config.resendApiKey;
    config.resendApiKey = undefined;
    let recipients: string[] = [];

    app.addHook('preValidation', async (req, reply) => {
      if (req.method !== 'POST' || req.routeOptions.url !== '/admin/users') return;
      const { action, username } = (req.body ?? {}) as Record<string, unknown>;
      if (action !== 'invite' && action !== 'resend') return;
      if (typeof username !== 'string' || !recipients.includes(username.trim().toLowerCase()))
        return reply.code(403).send('Choose a test recipient on /admin/qa first.');
    });

    app.register(async qa => {
      registerAdminSessions(qa, ctx);
      qa.post(path + '/mail', access('users.manage'), async (req, reply) => {
        const form = req.body as Record<string, string>;
        const emails = [form.first, form.second].map(v => typeof v === 'string' ? v.trim().toLowerCase() : '').filter(Boolean);
        if (!emails.length || emails[0] === emails[1] || emails.some(v => !z.email().safeParse(v).success || v.endsWith('@' + config.googleDomain)))
          return reply.code(400).send('Use one or two distinct external Google emails.');
        recipients = emails;
        config.resendApiKey = form.mode === 'live' ? apiKey : undefined;
        return reply.code(303).redirect(path);
      });
      qa.get(path, access('statistics.read'), async (req, reply) => {
        const user = session(req), csrf = user.csrf_token;
        const { rows: [row] } = await ctx.db.query('SELECT value,revision FROM remote_config WHERE key=$1', [key]);
        const body = html`<section><h2>Sample reports</h2>
          <p><a href="/admin/statistics">Statistics</a> · <a href="/admin/remote-config">Remote config</a>
          · <a href="/admin/experiments/${sample.report}/results">Experiment results</a>
          · <a href="/admin/experiments/legacy/qa_legacy/${sample.legacy}/results">Legacy results</a></p>
          <p>These links should return 403 for Viewers. Both CSVs contain only test data.</p>
          <p><a href="/admin/players">Players</a> · <a href="/admin/users">Users</a>
          · <a href="/admin/experiments/${sample.report}/players.csv">Participants CSV</a>
          · <a href="/admin/remote-config/qa_legacy/${sample.legacy}/players.csv">Legacy CSV</a>
          · <a href="/admin/experiments/${sample.draft}/edit">Edit draft</a></p></section>
          <section><h2>Disposable write test</h2>
          <p><code>${key}</code> is <b>${row.value}</b> (revision ${row.revision}). Viewers should get 403.
          Return here and reload to verify the value and revision. Editors can change it and restore 10.</p>
          <form method="post" action="/admin/remote-config/save">${hidden('csrf', csrf)}${hidden('key', key)}
            ${hidden('kind', 'number')}${hidden('revision', row.revision)}
            <button name="value" value="20">Try saving 20</button>
            <button name="value" value="10">Restore 10</button></form></section>
          ${user.role === 'admin' ? html`<section><h2>Test invitations</h2>
            <p>${config.resendApiKey ? 'Live delivery enabled for the saved addresses.' :
              apiKey ? 'Failure simulation enabled. No email will leave this server.' : 'No Resend key loaded. Only failed sends can be tested.'}</p>
            <p>Use only external accounts you control. Saving these settings sends nothing.
              Invite the first as Viewer in <a href="/admin/users">Users</a>. If available, try signing in with the other account first.</p>
            <form method="post" action="/admin/qa/mail">${hidden('csrf', csrf)}
              <label>Viewer email<input type="email" name="first" required value="${recipients[0]}" /></label>
              <label>Wrong account and retry test (optional)<input type="email" name="second" value="${recipients[1]}" /></label>
              <button name="mode" value="fail">Simulate failure</button>
              ${apiKey ? html`<button name="mode" value="live">Enable test delivery</button>` : ''}
            </form></section>` : ''}`;
        const output = page('Dashboard access QA', body, csrf, { meta: html`Local sample data · Signed in as ${user.role}` });
        return reply.type('text/html').send(output.replace('<!--sidebar-->', () =>
          sidebar(user.role, operatorChip(user), csrf).value));
      });
    });
  };
}
