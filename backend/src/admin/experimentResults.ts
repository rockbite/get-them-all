import { access, can } from './permissions';
import { session } from './sessions';
import { readTargets, samplePlan } from '../experiments/results/planning';
import { presentPlan } from './views/samplePlan';
import { readLiveProgress } from '../experiments/results/liveProgress';
import { legacyExperiment } from '../experiments/results/legacy';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Queryable, ServiceContext } from '../module';
import { transaction } from '../platform/db';
import type { Experiment } from '../experiments/model';
import { createPlanWindows } from '../experiments/results/planWindows';
import { readGoals } from '../experiments/results/goals';
import { experimentTabs, liveProgressPanel, type ResultWindow } from './views/experimentReport';
import type { ResultPlan } from './views/experimentGoals';
import { resultsBody } from './views/experimentResults';
import { learningNote } from './views/experimentManagement';
import { statusBadge } from './views/experiments';
import { AdminError, type Form } from './occurrences';
import { html, page } from './views/html';

const path = '/admin/experiments/:id/results';
const legacyPath = '/admin/experiments/legacy/:key/:id/results';
export function registerExperimentResults(
  admin: FastifyInstance,
  ctx: ServiceContext,
  body: (r: FastifyRequest) => Form,
  current: (db: Queryable, r: FastifyRequest, lock?: boolean) => Promise<Experiment>,
) {
  async function livePanel(e: Experiment) {
    if (e.id < 1 || !e.started_at || e.stopped_at) return '';
    const progress = await readLiveProgress(ctx, e.id).catch(error => {
      ctx.log.warn({ err: error }, 'Could not read live experiment levels');
      return null;
    });
    return liveProgressPanel(e.id, progress, +ctx.clock.now());
  }
  admin.get(path + '/live-progress', access('experiments.results.read'), async (req, reply) => {
    const panel = await livePanel(await current(ctx.db, req));
    return reply.type('text/html').send(panel && panel.value);
  });
  for (const route of [path, legacyPath]) {
    const source = route === path ? current : legacyExperiment;
    admin.post(route + '/sample-plan', access('experiments.manage'), async req => {
      const form = body(req);
      const { goals, hours } = readGoals(form);
      const targets = readTargets(form, goals);
      const keys = goals.filter(key => Object.hasOwn(form, 'target_' + key));
      return presentPlan(await samplePlan(ctx.db, await source(ctx.db, req), goals, hours, keys, targets, ctx.clock.now()), targets);
    });
    admin.get(route, access('experiments.results.read'), async (req, reply) => {
      // Read plan and snapshots in one statement, including during a concurrent goal edit.
      const e = await source(ctx.db, req),
        user = session(req);
      const {
        rows: [plan],
      } = await ctx.db.query<ResultPlan & { windows: ResultWindow[]; enrollment: Record<string, number> | null }>(
        `SELECT p.*,
      (SELECT jsonb_object_agg(group_name, enrolled) FROM (
        SELECT group_name,count(*) AS enrolled FROM config_enrollments
        WHERE experiment_id=p.experiment_id GROUP BY group_name) counts) AS enrollment,
      (SELECT jsonb_agg(jsonb_build_object('preliminary',preliminary,'from_hour',from_hour,'to_hour',to_hour,'goals',goals,
        'look',look,'covered_until',covered_until,'published',published,'last_batch',last_batch,
        'finished',finished,'published_at',published_at) ORDER BY from_hour) FROM experiment_result_windows w WHERE w.experiment_id=p.experiment_id) AS windows
      FROM experiment_result_plans p WHERE p.experiment_id=$1`,
        [e.id],
      );
      const manage = can(user.role, 'experiments.manage');
      const targets = manage ? plan?.targets ?? {} : {};
      const sizing = plan && Object.keys(targets).length
        ? presentPlan(await samplePlan(ctx.db, e, plan.goals, plan.hours, Object.keys(targets), targets, ctx.clock.now()), targets)
        : undefined;
      const tabs = manage && e.id > 0 ? experimentTabs(e.id, 'results') : undefined;
      const results = resultsBody({ e, plan, sizing, enrollment: plan?.enrollment,
        editToken: manage ? user.csrf_token : undefined, now: +ctx.clock.now(),
        workerReady: Boolean(ctx.config.experimentWorkerDigest) });
      return reply.type('text/html').send(
        page(
          e.name,
          html`${manage ? learningNote(e, user.csrf_token, 'results') : ''}
            ${e.paused_at ? html`<div class="callout">Enrollment is paused. Results continue to update for existing participants. Forecasts assume enrollment resumes.</div>` : ''}
            ${await livePanel(e)}${results}`,
          user.csrf_token,
          {
            meta: html`${statusBadge(e)}${e.groups.map((g) => g.name).join(' · ')}`,
            tabs,
            actions: !manage ? html`<a class="btn" href="/admin/experiments">All experiments</a>`
              : html`${plan ? html`<a class="btn" href="#goals" data-open-goals>Edit goals</a>` : ''}${e.id < 0
              ? html`<a class="btn" href="/admin/experiments/legacy/history">Legacy experiments</a>`
              : ''}`,
          },
        ),
      );
    });
    admin.post(route, access('experiments.manage'), async (req, reply) => {
      const f = body(req),
        selected = readGoals(f);
      await transaction(ctx.db, async (db) => {
        const e = await source(db, req, true);
        if (e.id < 0) {
          await db.query(
            `INSERT INTO experiment_result_legacy VALUES($1,$2,$3,$4,$5) ON CONFLICT(id)
          DO UPDATE SET stopped_at=excluded.stopped_at`,
            [e.id, (req.params as Form).key, JSON.stringify(e.groups), e.started_at, e.stopped_at],
          );
        }
        const {
          rows: [old],
        } = await db.query<ResultPlan>('SELECT * FROM experiment_result_plans WHERE experiment_id=$1', [e.id]);
        if (String(old?.revision ?? 0) !== f.revision)
          throw new AdminError('These goals changed. Reload before editing.', 409);
        const targets = readTargets(f, selected.goals);
        if (old && old.hours === selected.hours && JSON.stringify(old.goals) === JSON.stringify(selected.goals)) {
          if (selected.goals.some(key => old.targets?.[key] !== targets[key]))
            await db.query('UPDATE experiment_result_plans SET targets=$2, revision=revision+1 WHERE experiment_id=$1',
              [e.id, JSON.stringify(targets)]);
          return;
        }
        await db.query(
          `INSERT INTO experiment_result_plans(experiment_id,revision,goals,hours,configured_at,actor,targets) VALUES($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (experiment_id) DO UPDATE SET revision=excluded.revision,goals=excluded.goals,hours=excluded.hours,
        configured_at=excluded.configured_at,actor=excluded.actor,targets=excluded.targets`,
          [e.id, (old?.revision ?? 0) + 1, selected.goals, selected.hours, ctx.clock.now(), session(req).username, JSON.stringify(targets)],
        );
        await db.query('DELETE FROM experiment_result_windows WHERE experiment_id=$1', [e.id]);
        await createPlanWindows(db, e.id, selected.goals, selected.hours);
        return;
      });
      return reply.code(303).redirect(req.url.split('?')[0]);
    });
  }
}
