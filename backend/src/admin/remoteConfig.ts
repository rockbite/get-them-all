import { configReport, kindLabel, type ReportSetting } from './views/configReport';
import { access, can } from './permissions';
import { session } from './sessions';
import { campaignTabOrderKey, parseCampaignTabs } from '../../../src/shared/campaignLeaderboard';
import { mutationKey, readMutationSelection } from '../../../src/game-data/balance/contracts';
import { mutationConflicts } from '../mutations/plans';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { premiumStarterPackKey, premiumStarterPackJsonSchema } from '../../../src/lte/contract/premiumStarterPack';
import type { ServiceContext } from '../module';
import { transaction } from '../platform/db';
import { incomeBoostDocked, incomeBoostDockedKey, incomeBoostDockedJsonSchema } from '../experiments/incomeBoostDocked';
import { AdminError, type Form } from './occurrences';
import { saveStoreMinimums, storeMinimumsForm } from './storeMinimums';
import { storeMinimums } from '../storeMinimums';
import { badge, html, hidden, icon, page } from './views/html';
import { formatPath, schemaProblem, validate, type JsonSchema } from './jsonSchema';
import {
  REMOTE_CONFIG_KEY,
  REMOTE_CONFIG_MAX_ENTRIES,
  remoteConfigProblem,
  type RemoteConfigEntry,
  type RemoteConfigKind,
} from '../../../src/lte/contract/remoteConfig';

export type ConfigFormat = 'text' | 'json';
/** A stored key. Description, format and schema are dashboard documentation; config delivery never sends them. */
export type ConfigRow = RemoteConfigEntry & {
  revision: number;
  description: string;
  format: ConfigFormat;
  schema: JsonSchema | null;
};
const path = '/admin/remote-config';

/** True when the dashboard edits this key's values as JSON. */
export const isJson = (row: Pick<ConfigRow, 'kind' | 'format'>) =>
  row.kind === 'object' || (row.kind === 'string' && row.format === 'json');

function value(kind: RemoteConfigKind, input: string) {
  if (kind === 'string') return input ?? '';
  if (kind === 'flag' && ['true', 'false'].includes(input)) return input === 'true';
  if (kind === 'number' && input?.trim() && Number.isFinite(Number(input))) return Number(input);
  if (kind === 'object') {
    try {
      return JSON.parse(input);
    } catch {
      throw new AdminError('Enter a valid JSON object.');
    }
  }
  throw new AdminError('Enter true or false for a flag, or a finite number for a number.');
}
/**
 * Why the dashboard refuses `v` for this key, or null. JSON text must parse (blank is allowed and means
 * "game defaults"), and a JSON value must match the key's schema when it has one.
 */
export function documentedValueProblem(row: Pick<ConfigRow, 'key' | 'kind' | 'format' | 'schema'>, v: unknown) {
  if (row.key === campaignTabOrderKey && (row.kind !== 'string' || !parseCampaignTabs(v)))
    return 'List the visible tabs in order, separated by commas. Use location, join or global, each at most once.';
  if (row.key === incomeBoostDockedKey && (row.kind !== 'flag' || !incomeBoostDocked.safeParse(v).success))
    return 'The campaign boost layout must be a boolean flag.';
  if (!isJson(row)) return null;
  let parsed = v;
  if (row.kind === 'string') {
    if (typeof v !== 'string' || !v.trim()) return null;
    try {
      parsed = JSON.parse(v);
    } catch {
      return 'This key holds JSON text: enter valid JSON or leave it blank.';
    }
  }
  const problems = row.schema ? validate(row.schema, parsed) : [];
  return problems.length
    ? 'The value does not match the schema: ' +
        problems.map((p) => `${formatPath(p.path)}: ${p.message}`).join(' ')
    : null;
}
export function displayValue(v: RemoteConfigEntry['value']) {
  return typeof v === 'string' ? v : JSON.stringify(v);
}
const schemaText = (schema: JsonSchema | null) => (schema ? JSON.stringify(schema) : '');

/** A value input with an Edit JSON button that opens the CodeMirror dialog (admin.js). */
export function jsonField(
  attrs: { name?: string; label: string; value: string; title?: string; kind?: string; description?: string;
    schema?: string; schemaFrom?: string; allowEmpty?: boolean; submit?: boolean; dataValue?: boolean },
) {
  return html`<div class="json-field" data-json-field data-title="${attrs.title}" data-kind="${attrs.kind}"
      data-description="${attrs.description}" data-schema="${attrs.schema}"
      ${attrs.schemaFrom ? html`data-schema-from="${attrs.schemaFrom}"` : ''}
      ${attrs.allowEmpty ? 'data-allow-empty' : ''} ${attrs.submit ? 'data-json-submit' : ''}>
    <input class="mono" ${attrs.name ? html`name="${attrs.name}"` : ''} ${attrs.dataValue ? 'data-value' : ''}
      data-json-input aria-label="${attrs.label}" value="${attrs.value}" spellcheck="false" autocomplete="off" />
    <button type="button" class="small" data-json-edit>${icon('braces')}Edit</button>
  </div>`;
}

function addForm(csrf: string) {
  return html`<form method="post" action="${path}/save" data-config-add>
    ${hidden('csrf', csrf)}${hidden('revision', 0)}
    <div class="form-grid">
      <label>Name<input required name="key" pattern="[a-z][a-z0-9_]{1,62}" placeholder="snake_case_name" autocomplete="off" /></label>
      <label
        >Type<select name="kind" data-config-type>
          ${[
            ['flag', 'flag'],
            ['number', 'number'],
            ['string', 'string · plain text'],
            ['string:json', 'string · JSON (sent as text)'],
            ['object', 'object · JSON (newer clients only)'],
          ].map(([v, label]) => html`<option value="${v}">${label}</option>`)}
        </select></label
      >
    </div>
    <label>Default value
      ${jsonField({ name: 'value', label: 'Default value', value: '', title: 'New key', schemaFrom: 'schema',
        allowEmpty: true })}
    </label>
    <label><span>Description <span class="optional">optional</span></span>
      <textarea name="description" rows="2" maxlength="2000"
        placeholder="What the key controls, what blank means, which clients read it"></textarea>
    </label>
    <div data-json-only>
      <label><span>JSON schema <span class="optional">optional</span></span>
        ${jsonField({ name: 'schema', label: 'JSON schema', value: '', title: 'Schema', allowEmpty: true })}
      </label>
      <p class="hint">A JSON Schema (for example from <code>z.toJSONSchema()</code>). Field descriptions show in the
        editor; values that break it are refused.</p>
    </div>
    <div class="form-actions"><button class="primary">Add value</button></div>
  </form>`;
}
function valueEditor(csrf: string, row: ConfigRow) {
  const current = displayValue(row.value);
  return html`<form class="config-edit" method="post" action="${path}/save">
    ${hidden('csrf', csrf)}${hidden('revision', row.revision)}${hidden('key', row.key)}${hidden('kind', row.kind)}
    ${row.kind === 'flag'
      ? html`<select name="value" aria-label="Default value of ${row.key}">
          ${['true', 'false'].map((v) => html`<option ${current === v ? 'selected' : ''}>${v}</option>`)}
        </select>`
      : isJson(row)
        ? jsonField({ name: 'value', label: 'Default value of ' + row.key, value: current, title: row.key,
            kind: kindLabel(row), description: row.description, schema: schemaText(row.schema),
            allowEmpty: row.kind === 'string', submit: true })
        : html`<input name="value" aria-label="Default value of ${row.key}" value="${current}"
            class="${row.kind === 'string' ? '' : 'mono'}" />`}
    <button>Save</button>
  </form>`;
}
/** Description, format and schema. Editable even while an experiment owns the key: clients never see them. */
function detailsDialog(csrf: string, row: ConfigRow) {
  const id = 'details-' + row.key;
  return html`<button type="button" class="small ghost" data-open-dialog="${id}">Details</button>
    <dialog class="details-dialog" id="${id}" aria-label="Details of ${row.key}">
      <form method="post" action="${path}/details">
        ${hidden('csrf', csrf)}${hidden('revision', row.revision)}${hidden('key', row.key)}
        <header class="json-head">
          <h2><code>${row.key}</code>${badge('muted', kindLabel(row))}</h2>
          <button type="button" class="ghost icon-only" data-close-dialog aria-label="Close">${icon('x')}</button>
        </header>
        <label>Description
          <textarea name="description" rows="4" maxlength="2000">${row.description}</textarea>
        </label>
        ${row.kind === 'string'
          ? html`<label>Format<select name="format">
              <option value="text">Plain text</option>
              <option value="json" ${row.format === 'json' ? 'selected' : ''}>JSON (edited with the JSON editor, sent as text)</option>
            </select></label>`
          : hidden('format', 'text')}
        ${row.kind === 'string' || row.kind === 'object'
          ? html`<label><span>JSON schema <span class="optional">optional</span></span>
                ${jsonField({ name: 'schema', label: 'JSON schema of ' + row.key, value: schemaText(row.schema),
                  title: row.key + ' · schema', allowEmpty: true })}
              </label>
              <p class="hint">Describes the JSON value: field types, limits and a <code>description</code> per field.
                Used for hints in the editor and checked on save. Only applies to JSON values.</p>`
          : row.schema
            ? html`<details><summary>Value schema</summary><pre>${JSON.stringify(row.schema, null, 2)}</pre></details>`
            : ''}
        <div class="form-actions">
          <button type="button" data-close-dialog>Cancel</button><button class="primary">Save details</button>
        </div>
      </form>
    </dialog>`;
}
function newDocs(kind: RemoteConfigKind, format: string | undefined, f: Form) {
  const description = (f.description ?? '').trim().replace(/\r\n/g, '\n');
  if (description.length > 2000) throw new AdminError('Keep the description under 2,000 characters.');
  let schema: JsonSchema | null = null;
  if (f.key === incomeBoostDockedKey && kind === 'flag')
    schema = incomeBoostDockedJsonSchema as JsonSchema;
  if (f.key === premiumStarterPackKey && kind === 'object')
    schema = premiumStarterPackJsonSchema() as JsonSchema;
  if ((kind === 'string' || kind === 'object') && f.schema?.trim()) {
    try {
      schema = JSON.parse(f.schema);
    } catch {
      throw new AdminError('The schema is not valid JSON.');
    }
    const problem = schemaProblem(schema);
    if (problem) throw new AdminError(problem);
  }
  return { description, format: (kind === 'string' && format === 'json' ? 'json' : 'text') as ConfigFormat, schema };
}
async function readConfigReport(ctx: ServiceContext) {
  const [minimums, { rows }] = await Promise.all([
    storeMinimums(ctx),
    ctx.db.query<ReportSetting>(
      `SELECT c.key,c.kind,c.format,c.value,k.experiment_id,CASE WHEN c.groups <> '[]' THEN c.test END AS legacy
       FROM remote_config c LEFT JOIN config_experiment_keys k USING(key) ORDER BY c.key`
    ),
  ]);
  return configReport(minimums, rows);
}

export function registerConfigAdmin(
  admin: FastifyInstance,
  ctx: ServiceContext,
  body: (req: FastifyRequest) => Form,
) {
  admin.post(path + '/store-minimums', access('config.write'), async (req, reply) => {
    await saveStoreMinimums(ctx, body(req), session(req).username);
    return reply.code(303).redirect(path);
  });
  admin.get(path, access('config.read'), async (req, reply) => {
    const { role, csrf_token: csrf } = session(req);
    if (!can(role, 'config.write'))
      return reply.type('text/html').send(page('Remote config', await readConfigReport(ctx), csrf));
    const { rows } = await ctx.db.query<ConfigRow & { experiment_id: number | null }>(
      'SELECT c.*,k.experiment_id FROM remote_config c LEFT JOIN config_experiment_keys k USING(key) ORDER BY key',
    );
    return reply.type('text/html').send(
      page(
        'Remote config',
        html`${await storeMinimumsForm(ctx, csrf)}
          <details class="add-panel" ${rows.length ? '' : 'open'}>
            <summary>Add value</summary>
            ${addForm(csrf)}
          </details>
          <section>
            <div class="panel-head"><h2>Values <span class="count">${rows.length}</span></h2></div>
            ${rows.length
              ? html`<ul class="config-list">
                  ${rows.map((row) => {
                    const locked = row.groups.length || row.experiment_id;
                    return html`<li class="config-row">
                      <div class="config-key">
                        <div class="config-name"><b>${row.key}</b>${badge('muted', kindLabel(row))}</div>
                        ${row.description
                          ? html`<p class="config-description">${row.description}</p>`
                          : html`<p class="config-description missing">No description</p>`}
                      </div>
                      ${locked
                        ? html`<div class="config-locked">
                            <code>${JSON.stringify(row.value)}</code>
                            ${badge('scheduled', 'In a running experiment')}
                            <a class="btn small" href="/admin/experiments${row.experiment_id ? '/' + row.experiment_id : ''}"
                              >Open experiment</a>
                          </div>`
                        : valueEditor(csrf, row)}
                      <div class="config-actions">
                        ${detailsDialog(csrf, row)}
                        ${locked
                          ? ''
                          : html`<details class="config-delete">
                              <summary>Delete</summary>
                              <form method="post" action="${path}/delete">
                                ${hidden('csrf', csrf)}${hidden('key', row.key)}${hidden('revision', row.revision)}
                                <button class="danger small">Delete ${row.key}</button>
                              </form>
                            </details>`}
                      </div>
                    </li>`;
                  })}
                </ul>`
              : html`<p class="empty">No remote config values yet. Add one above; clients read the defaults on their next config fetch.</p>`}
          </section>`,
        csrf,
      ),
    );
  });
  for (const action of ['save', 'delete'])
    admin.post(path + '/' + action, access('config.write'), async (req, reply) => {
      const f = body(req);
      if (f.key === mutationKey) {
        try {
          if (action === 'delete' || readMutationSelection(JSON.parse(f.value || '{}')).versions.length)
            throw Error('Select mutation versions through an experiment. The default remains the bundled balance.');
        } catch (error) { throw new AdminError(error instanceof Error ? error.message : 'Invalid mutation default.'); }
      }
      if (!REMOTE_CONFIG_KEY.test(f.key ?? '')) throw new AdminError('Enter a valid config name.');
      if (Object.keys(f).some((key) => /^(group|percent|value)\d+$/.test(key)))
        throw new AdminError('Create or edit test groups under Experiments.', 409);
      await transaction(ctx.db, async (db) => {
        await db.query('LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE');
        if (mutationConflicts.includes(f.key) && (await db.query('SELECT 1 FROM config_experiment_keys WHERE key=$1', [mutationKey])).rowCount)
          throw new AdminError('End the mutation experiment before changing this campaign balance setting.', 409);
        const previous = (await db.query<ConfigRow>('SELECT * FROM remote_config WHERE key=$1', [f.key]))
          .rows[0];
        if (String(previous?.revision ?? 0) !== f.revision || (!previous && action === 'delete'))
          throw new AdminError('This value changed. Reload before editing.', 409);
        if (
          previous?.groups.length ||
          (await db.query('SELECT 1 FROM config_experiment_keys WHERE key=$1', [f.key])).rowCount
        )
          throw new AdminError('End the running experiment before changing this key.', 409);
        let snapshot: ConfigRow | null = null;
        if (action === 'delete') await db.query('DELETE FROM remote_config WHERE key=$1', [f.key]);
        else {
          const [kind, chosenFormat] = (f.kind ?? '').split(':') as [RemoteConfigKind, string | undefined];
          if (previous && previous.kind !== kind) throw new AdminError('Invalid change of type.');
          const docs = previous ?? newDocs(kind, chosenFormat, f);
          const entry = {
            key: f.key,
            kind,
            value: value(kind, f.value),
            groups: [],
            test: previous?.test ?? 0,
          };
          const problem = remoteConfigProblem(entry) ?? documentedValueProblem({ ...docs, key: entry.key, kind }, entry.value);
          if (problem) throw new AdminError(problem);
          if (
            !previous &&
            Number((await db.query('SELECT count(*) FROM remote_config')).rows[0].count) >=
              REMOTE_CONFIG_MAX_ENTRIES
          )
            throw new AdminError('Remote config is full.');
          snapshot = (
            await db.query<ConfigRow>(
              `INSERT INTO remote_config(key,kind,value,groups,test,description,format,schema)
          VALUES ($1,$2,$3,'[]',0,$4,$5,$6) ON CONFLICT (key) DO UPDATE SET value=excluded.value,revision=excluded.revision RETURNING *`,
              [entry.key, kind, JSON.stringify(entry.value), docs.description, docs.format,
                docs.schema && JSON.stringify(docs.schema)],
            )
          ).rows[0];
        }
        await db.query('INSERT INTO remote_config_history(key,actor,snapshot) VALUES($1,$2,$3)', [
          f.key,
          session(req).username,
          snapshot,
        ]);
      });
      return reply.code(303).redirect(path);
    });
  admin.post(path + '/details', access('config.write'), async (req, reply) => {
    const f = body(req);
    if (!REMOTE_CONFIG_KEY.test(f.key ?? '')) throw new AdminError('Enter a valid config name.');
    await transaction(ctx.db, async (db) => {
      await db.query('LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE');
      const previous = (await db.query<ConfigRow>('SELECT * FROM remote_config WHERE key=$1', [f.key])).rows[0];
      if (!previous || String(previous.revision) !== f.revision)
        throw new AdminError('This value changed. Reload before editing.', 409);
      const docs = newDocs(previous.kind, f.format, f);
      // Documentation edits never touch values, so they stay open during experiments. Check the default only.
      const problem = documentedValueProblem({ ...previous, ...docs }, previous.value);
      if (problem) throw new AdminError(problem + ' Change the value first, or adjust the schema.');
      const snapshot = (
        await db.query<ConfigRow>(
          'UPDATE remote_config SET description=$2,format=$3,schema=$4,revision=DEFAULT WHERE key=$1 RETURNING *',
          [f.key, docs.description, docs.format, docs.schema && JSON.stringify(docs.schema)],
        )
      ).rows[0];
      await db.query('INSERT INTO remote_config_history(key,actor,snapshot) VALUES($1,$2,$3)', [
        f.key,
        session(req).username,
        snapshot,
      ]);
    });
    return reply.code(303).redirect(path);
  });
  admin.get(path + '/:key/:test/players.csv', access('players.export'), async (req, reply) => {
    const { key, test } = req.params as Form;
    if (!REMOTE_CONFIG_KEY.test(key) || !/^[1-9]\d{0,8}$/.test(test)) throw new AdminError('Invalid test.');
    const { rows } = await ctx.db.query(
      'SELECT * FROM remote_config_members WHERE key=$1 AND test=$2 ORDER BY first_seen_at,user_id',
      [key, test],
    );
    reply.header('Content-Disposition', `attachment; filename="${key}-${test}.csv"`);
    return reply
      .type('text/csv')
      .send(
        'user_id,player_id,group,first_seen_at,first_used_at\n' +
          rows
            .map(
              (r) =>
                [
                  r.user_id,
                  r.player_id,
                  r.group_name,
                  r.first_seen_at.toISOString(),
                  r.first_used_at?.toISOString() ?? '',
                ].join(',') + '\n',
            )
            .join(''),
      );
  });
}
