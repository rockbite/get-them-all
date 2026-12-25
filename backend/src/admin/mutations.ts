import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ServiceContext } from '../module';
import { AdminError, type Form } from './occurrences';
import { access } from './permissions';
import { session } from './sessions';
import { html, hidden, page } from './views/html';
import { compileMutations } from '../mutations/compiler';
import { balanceBaseHash, materializeArtifact } from '../../../src/game-data/balance/patch';
import { balanceManifest, bundledBalance } from '../../../src/game-data/balance/source';
import type { BalanceArtifact, MutationMetadata } from '../../../src/game-data/balance/contracts';

interface Version { id: string; source: string; metadata: MutationMetadata; artifact: BalanceArtifact; base_hash: string }
const path = '/admin/mutations';
export function mutationDiff(artifact: BalanceArtifact) {
  return html`<table><thead><tr><th>Balance field</th><th>Before</th><th>After</th></tr></thead><tbody>
    ${artifact.changes.map(row => html`<tr><td><code>${row.path.join('.')}</code></td>
      <td><code>${JSON.stringify(row.before)}</code></td><td><code>${JSON.stringify(row.after)}</code></td></tr>`)}
    </tbody></table>`;
}
const example = `export const metadata = {
  apiVersion: 1, key: 'easier-start', name: 'Easier start',
  description: 'Lower campaign prices and wait longer between interstitials.',
};
export default function mutate(data, context) {
  data.difficulty.priceMultiplier = 0.8;
  data.ads.cooldowns.afterInterstitialSeconds = 300;
}`;
export function registerMutationAdmin(admin: FastifyInstance, ctx: ServiceContext,
  body: (req: FastifyRequest) => Form) {
  admin.get(path, access('experiments.manage'), async (req, reply) => {
    const { rows } = await ctx.db.query<Version>('SELECT * FROM balance_mutation_versions ORDER BY published_at DESC');
    const base = await balanceBaseHash();
    return reply.type('text/html').send(page('Balance mutations', html`
      <section><h2>Published versions</h2><p>Publishing adds a reusable version. Choose it in an experiment to change players on their next launch.</p>
      <table><tr><th>Name</th><th>Version</th><th>Compatibility</th></tr>${rows.map(row => html`<tr>
        <td><a href="${path}/${row.id}">${row.metadata.name}</a></td><td><code>${row.id.slice(0, 12)}</code></td>
        <td>${row.base_hash === base ? 'Current build' : 'Older balance build'}</td></tr>`)}</table></section>
      <section><h2>Create mutation</h2><p>Paste a self-contained Repop-style script. Use <code>context.amount(text)</code> for currency arithmetic and <code>.toSaveString()</code> for its result.</p>
      <p><a href="${path}/base.json">Download the current balance data</a> · Base <code>${base}</code></p>
      <form method="post" action="${path}/validate">${hidden('csrf', session(req).csrf_token)}
        <label>Upload a .mutation.js file<input type="file" accept=".js" data-mutation-upload /></label>
        <label>Source<textarea name="source" data-mutation-source rows="16" maxlength="65536" required spellcheck="false">${example}</textarea></label>
        <button class="primary">Validate & preview changes</button></form>
      <details><summary>Balance domains</summary><pre>${JSON.stringify(balanceManifest, null, 2)}</pre></details></section>`, session(req).csrf_token));
  });
  admin.get(path + '/base.json', access('experiments.manage'), async (_req, reply) => reply.send({ baseHash: await balanceBaseHash(), data: bundledBalance }));
  admin.post(path + '/validate', access('experiments.manage'), async (req, reply) => {
    let result;
    try { result = await compileMutations([body(req).source]); }
    catch (error) { throw new AdminError(error instanceof Error ? error.message : 'Mutation compilation failed.'); }
    const id = result.versions[0];
    await ctx.db.query(`INSERT INTO balance_mutation_reviews(id,source,metadata,artifact,actor) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(id) DO NOTHING`, [id, result.sources[0].source, JSON.stringify(result.metadata[0]), JSON.stringify(result.artifact), session(req).username]);
    return reply.type('text/html').send(page('Review mutation', html`<section><h2>${result.metadata[0].name}</h2>
      <p>${result.metadata[0].description}</p>${mutationDiff(result.artifact)}
      <details><summary>Exact source</summary><pre>${result.sources[0].source}</pre></details>
      <form method="post" action="${path}/publish">${hidden('csrf', session(req).csrf_token)}${hidden('id', id)}
        ${hidden('hash', result.artifact.hash)}<button class="primary">Publish reusable version</button></form></section>`, session(req).csrf_token));
  });
  admin.post(path + '/publish', access('experiments.manage'), async (req, reply) => {
    const f = body(req);
    const { rows: [review] } = await ctx.db.query<Version>('SELECT * FROM balance_mutation_reviews WHERE id=$1', [f.id]);
    if (!review || review.artifact.hash !== f.hash || review.artifact.baseHash !== await balanceBaseHash())
      throw new AdminError('The reviewed mutation no longer matches this build. Validate it again.', 409);
    await materializeArtifact(review.artifact);
    await ctx.db.query(`INSERT INTO balance_mutation_versions(id,base_hash,source,metadata,artifact,actor)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, [review.id, review.artifact.baseHash, review.source,
      JSON.stringify(review.metadata), JSON.stringify(review.artifact), session(req).username]);
    return reply.code(303).redirect(path + '/' + review.id);
  });
  admin.get(path + '/:id', access('experiments.manage'), async (req, reply) => {
    const { rows: [version] } = await ctx.db.query<Version>('SELECT * FROM balance_mutation_versions WHERE id=$1', [(req.params as Form).id]);
    if (!version) throw new AdminError('Unknown mutation version.', 404);
    return reply.type('text/html').send(page(version.metadata.name, html`<section><p>${version.metadata.description}</p>
      <p>Immutable version <code>${version.id}</code></p><p>Base <code>${version.base_hash}</code></p>
      ${mutationDiff(version.artifact)}<details><summary>Source</summary><pre>${version.source}</pre></details>
      <a class="btn primary" href="/admin/experiments/new">Create experiment</a></section>`, session(req).csrf_token));
  });
}
