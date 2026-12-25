import { experimentList } from './views/experimentList';
import { access, can } from './permissions';
import { session } from './sessions';
import { registerExperimentResults } from './experimentResults';
import { experimentTabs } from './views/experimentReport';
import { Readable } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Queryable, ServiceContext } from '../module';
import { clientVersionPattern } from '../platform/clientVersion';
import { transaction } from '../platform/db';
import { keysFor, validateGroups, type Experiment } from '../experiments/model';
import { hidden, html, page } from './views/html';
import { confirmAction, experimentActions, learningNote, renameForm } from './views/experimentManagement';
import { experimentName, manageExperiment, managementActions } from './experimentManagement';
import { detail, experimentForm, experimentMeta } from './views/experiments';
import { AdminError, type Form } from './occurrences';
import type { ConfigRow } from './remoteConfig';
import { compileGroupPlans, experimentOwnedKeys } from '../mutations/plans';
import { balanceBaseHash } from '../../../src/game-data/balance/patch';
import type { MutationOption } from './views/experiments';
import { mutationDiff } from './mutations';
import type { BalanceArtifact } from '../../../src/game-data/balance/contracts';

const path = '/admin/experiments';
const catalog = async (db: Queryable) =>
  (await db.query<ConfigRow>('SELECT * FROM remote_config ORDER BY key')).rows;
const mutationOptions = async (db: Queryable) => (await db.query<MutationOption>(
  'SELECT id,metadata FROM balance_mutation_versions WHERE base_hash=$1 ORDER BY published_at DESC', [await balanceBaseHash()])).rows;
const lockKeys = (db: Queryable) => db.query('LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE');
async function current(db: Queryable, req: FastifyRequest, lock = false) {
  const { id } = req.params as Form;
  if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) throw new AdminError('Unknown experiment.', 404);
  const exp = (
    await db.query<Experiment>('SELECT * FROM config_experiments WHERE id=$1' + (lock ? ' FOR UPDATE' : ''), [
      id,
    ])
  ).rows[0];
  if (!exp) throw new AdminError('Unknown experiment.', 404);
  return exp;
}
function checkRevision(e: Experiment, f: Form) {
  if (String(e.revision) !== f.revision)
    throw new AdminError('This experiment changed. Reload before editing.', 409);
}
function draft(f: Form, rows: ConfigRow[], previousMinimum: string | null = null) {
  const minimum = f.minClientVersion === undefined ? previousMinimum : f.minClientVersion.trim() || null;
  if (minimum && !clientVersionPattern.test(minimum))
    throw new AdminError('Enter a minimum client version in major.minor.patch format.');
  const name = experimentName(f.name);
  if (!['all', 'new'].includes(f.audience))
    throw new AdminError('Choose an audience.');
  let raw;
  try {
    raw = JSON.parse(f.groups);
  } catch {
    throw new AdminError('Invalid experiment groups.');
  }
  return [name, f.audience === 'new', JSON.stringify(validateGroups(raw, rows)), minimum];
}

async function* participantCsv(db: Queryable, id: number) {
  yield 'player_id,user_id,group,assigned_at,first_used_at\n';
  let after = '';
  for (;;) {
    const { rows } = await db.query(
      `WITH batch AS (
      SELECT * FROM config_enrollments WHERE experiment_id=$1 AND player_id>$2 ORDER BY player_id LIMIT 500
    ) SELECT m.*,d.user_id,d.first_used_at FROM batch m LEFT JOIN config_experiment_devices d
      USING(player_id,experiment_id) ORDER BY player_id,user_id`,
      [id, after],
    );
    if (!rows.length) return;
    for (const r of rows)
      yield [
        r.player_id,
        r.user_id,
        r.group_name,
        r.assigned_at.toISOString(),
        r.first_used_at?.toISOString(),
      ].join(',') + '\n';
    after = rows.at(-1)!.player_id;
  }
}
export function registerExperimentAdmin(
  admin: FastifyInstance,
  ctx: ServiceContext,
  body: (req: FastifyRequest) => Form,
) {
  registerExperimentResults(admin, ctx, body, current);
  admin.get(path, access('experiments.results.read'), async (req, reply) => {
    const { csrf_token: csrf, role } = session(req);
    const manage = can(role, 'experiments.manage');
    const { rows } = await ctx.db.query<Experiment>(
      'SELECT id,name,new_players_only,min_client_version,started_at,paused_at,stopped_at,revision FROM config_experiments ORDER BY id DESC',
    );
    const legacy = manage ? (await catalog(ctx.db)).filter((r) => r.groups.length) : [];
    const reports = manage ? [] : (await ctx.db.query<{ key: string; test: number }>(
      `SELECT key,test FROM remote_config WHERE groups <> '[]'
       UNION SELECT legacy_key,-id FROM experiment_result_legacy ORDER BY test DESC,key`
    )).rows;
    return reply.type('text/html').send(experimentList(rows, legacy, reports, manage, csrf));
  });
  admin.get(path + '/legacy/history', access('experiments.manage'), async (req, reply) => {
    const { rows } = await ctx.db.query(`SELECT key,test,group_name,count(DISTINCT player_id) AS assigned,
      count(DISTINCT player_id) FILTER (WHERE first_used_at IS NOT NULL) AS used
      FROM remote_config_members GROUP BY 1,2,3 ORDER BY 2 DESC,1,3`);
    return reply.type('text/html').send(
      page(
        'Legacy participant history',
        html`<table>
          <tr>
            <th>Test</th>
            <th>Group</th>
            <th>Assigned</th>
            <th>Used</th>
            <th>Participants</th>
          </tr>
          ${rows.map(
            (r) =>
              html`<tr>
                <td>${r.key}#${r.test}</td>
                <td>${r.group_name}</td>
                <td>${r.assigned}</td>
                <td>${r.used}</td>
                <td><a href="/admin/remote-config/${r.key}/${r.test}/players.csv">Players CSV</a> · <a href="${path}/legacy/${r.key}/${r.test}/results">Results</a></td>
              </tr>`,
          )}
        </table>`,
        session(req).csrf_token,
      ),
    );
  });
  admin.post(path + '/legacy/stop', access('experiments.manage'), async (req, reply) => {
    const f = body(req);
    await transaction(ctx.db, async (db) => {
      await lockKeys(db);
      const row = (
        await db.query(
          `UPDATE remote_config SET groups='[]',revision=DEFAULT
        WHERE key=$1 AND revision::text=$2 AND groups<>'[]' RETURNING *`,
          [f.key, f.revision],
        )
      ).rows[0];
      if (!row) throw new AdminError('This experiment changed. Reload the page.', 409);
      await db.query('UPDATE experiment_result_legacy SET stopped_at=now() WHERE id=$1 AND legacy_key=$2', [
        -row.test, row.key,
      ]);
      await db.query('INSERT INTO remote_config_history(key,actor,snapshot) VALUES($1,$2,$3)', [
        f.key,
        session(req).username,
        row,
      ]);
    });
    return reply.code(303).redirect(path);
  });
  admin.get(path + '/new', access('experiments.manage'), async (req, reply) => {
    const csrf = session(req).csrf_token;
    return reply
      .type('text/html')
      .send(page('Create experiment', experimentForm(csrf, await catalog(ctx.db), undefined, await mutationOptions(ctx.db)), csrf));
  });
  admin.get(path + '/:id/edit', access('experiments.manage'), async (req, reply) => {
    const e = await current(ctx.db, req);
    const csrf = session(req).csrf_token;
    if (e.started_at) return reply.type('text/html').send(page('Rename experiment', renameForm(e, csrf), csrf));
    return reply
      .type('text/html')
      .send(page('Edit experiment', experimentForm(csrf, await catalog(ctx.db), e, await mutationOptions(ctx.db)), csrf));
  });
  for (const action of ['delete', 'stop'] as const) {
    admin.get(path + '/:id/' + action, access('experiments.manage'), async (req, reply) => {
      const e = await current(ctx.db, req);
      if (action === 'stop' && (!e.started_at || e.stopped_at)) throw new AdminError('Experiment is not active.', 409);
      const csrf = session(req).csrf_token;
      return reply.type('text/html').send(page((action === 'delete' ? 'Delete ' : 'End ') + e.name,
        confirmAction(e, csrf, action), csrf));
    });
  }
  admin.get(path + '/:id', access('experiments.manage'), async (req, reply) => {
    const e = await current(ctx.db, req),
      csrf = session(req).csrf_token;
    const { rows } = await ctx.db.query(
      `SELECT group_name,count(*) AS assigned,count(*) FILTER (WHERE EXISTS
      (SELECT 1 FROM config_experiment_devices d WHERE d.experiment_id=m.experiment_id
       AND d.player_id=m.player_id AND d.first_used_at IS NOT NULL)) AS used
      FROM config_enrollments m WHERE experiment_id=$1 GROUP BY group_name`,
      [e.id],
    );
    return reply
      .type('text/html')
      .send(
        page(e.name, html`${learningNote(e, csrf)}${detail(e, await catalog(ctx.db), rows, csrf, req.query as Form)}`, csrf, {
          meta: experimentMeta(e),
          actions: experimentActions(e, csrf),
          tabs: experimentTabs(e.id, 'overview'),
        }),
      );
  });
  admin.get(path + '/:id/players.csv', access('players.export'), async (req, reply) => {
    const e = await current(ctx.db, req);
    reply.header('Content-Disposition', `attachment; filename="experiment-${e.id}.csv"`);
    return reply.type('text/csv').send(Readable.from(participantCsv(ctx.db, e.id)));
  });
  admin.post(path + '/create', access('experiments.manage'), async (req, reply) => {
    const values = draft(body(req), await catalog(ctx.db));
    const { rows } = await ctx.db.query(
      'INSERT INTO config_experiments(name,new_players_only,groups,min_client_version,actor) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [...values, session(req).username],
    );
    return reply.code(303).redirect(path + '/' + rows[0].id);
  });
  for (const action of managementActions) {
    admin.post(path + '/:id/' + action, access('experiments.manage'), async (req, reply) => {
      const f = body(req);
      const location = await transaction(ctx.db, async (db) => {
        const e = await current(db, req, true);
        checkRevision(e, f);
        return manageExperiment(db, e, action, f, session(req).username, ctx.clock.now());
      });
      return reply.code(303).redirect(location);
    });
  }
  for (const action of ['save', 'start'])
    admin.post(path + '/:id/' + action, access('experiments.manage'), async (req, reply) => {
      const f = body(req),
        actor = session(req).username;
      const id = await transaction(ctx.db, async (db) => {
        await lockKeys(db);
        const e = await current(db, req, true);
        checkRevision(e, f);
        if (e.started_at)
          throw new AdminError('This action is unavailable in the current state.', 409);
        const rows = await catalog(db);
        if (action === 'save') {
          await db.query(
            `UPDATE config_experiments SET name=$1,new_players_only=$2,groups=$3,min_client_version=$4,actor=$5,revision=revision+1 WHERE id=$6`,
            [...draft(f, rows, e.min_client_version), actor, e.id],
          );
        } else {
          validateGroups(e.groups, rows);
          const keys = keysFor(e.groups);
          const ownedKeys = experimentOwnedKeys(keys);
          const taken = await db.query(
            `SELECT c.key FROM remote_config c LEFT JOIN config_experiment_keys k USING(key)
          WHERE c.key=ANY($1) AND (c.groups<>'[]' OR k.key IS NOT NULL)`,
            [ownedKeys],
          );
          if (taken.rowCount)
            throw new AdminError(
              'Already in a running experiment: ' + taken.rows.map((r) => r.key).join(', '),
              409,
            );
          const baseline = Object.fromEntries(
            rows.filter((r) => keys.includes(r.key)).map((r) => [r.key, r.value]),
          );
          const mutationPlans = await compileGroupPlans(db, e.groups, baseline);
          if (Object.keys(mutationPlans).length && f.mutationReview !== JSON.stringify(mutationPlans)) {
            const { rows } = await db.query<{ hash: string; artifact: BalanceArtifact }>(
              'SELECT hash,artifact FROM balance_mutation_artifacts WHERE hash=ANY($1)', [Object.values(mutationPlans)]);
            return { id: e.id, revision: e.revision, plans: mutationPlans, rows };
          }
          await db.query(
            'INSERT INTO config_experiment_keys(key,experiment_id) SELECT unnest($1::text[]),$2',
            [ownedKeys.filter(key => rows.some(row => row.key === key)), e.id],
          );
          await db.query(
            'UPDATE config_experiments SET started_at=$2,baseline=$3,actor=$4,mutation_plans=$5,revision=revision+1 WHERE id=$1',
            [e.id, ctx.clock.now(), baseline, actor, mutationPlans],
          );
        }
        return e.id;
      });
      if (typeof id === 'object') return reply.type('text/html').send(page('Review mutation experiment', html`<section>
        <p>These exact group balances activate on the next launch. Control has no changes.</p>
        ${Object.entries(id.plans).map(([group, hash]) => html`<h2>${group}</h2><p><code>${hash}</code></p>
          ${mutationDiff(id.rows.find(row => row.hash === hash)!.artifact)}`)}
        <form method="post" action="${path}/${id.id}/start">${hidden('csrf', session(req).csrf_token)}
          ${hidden('revision', id.revision)}${hidden('mutationReview', JSON.stringify(id.plans))}
          <button class="primary">Start reviewed experiment</button></form></section>`, session(req).csrf_token));
      return reply.code(303).redirect(path + '/' + id);
    });
}
