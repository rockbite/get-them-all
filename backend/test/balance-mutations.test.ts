import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createHarness } from './harness';
import { signInWithGoogle, testClientId } from './googleOperator';
import { balanceBaseHash } from '../../src/game-data/balance/patch';
import { mutationKey } from '../../src/game-data/balance/contracts';

test('reviewed publication, compatible enrollment, single experiment locking, pause and rollback', async t => {
  const h = await createHarness(); t.after(h.close);
  const cookies: Record<string, string> = {};
  h.ctx.config.googleClientId = testClientId;
  await signInWithGoogle(h.app, cookies, h.clock.now());
  const csrf = (await h.app.inject({ url: '/admin', cookies })).body.match(/name="csrf" value="([^"]+)"/)![1];
  async function post(url: string, data: Record<string, string>, status = 303) {
    const r = await h.app.inject({ method: 'POST', url, cookies, payload: { csrf, ...data } });
    assert.equal(r.statusCode, status, r.body); return r;
  }
  const source = `export const metadata={apiVersion:1,key:'test-easier',name:'Easier test',description:'Integration fixture'};
    export default function mutate(data){data.difficulty.priceMultiplier=0.8;data.ads.cooldowns.afterInterstitialSeconds=300;}`;
  const review = await post('/admin/mutations/validate', { source }, 200);
  assert.match(review.body, /difficulty.priceMultiplier/);
  assert.equal((await h.ctx.db.query('SELECT * FROM balance_mutation_versions')).rowCount, 0);
  const row = (await h.ctx.db.query('SELECT * FROM balance_mutation_reviews')).rows[0];
  await post('/admin/mutations/publish', { id: row.id, hash: 'wrong' }, 409);
  await post('/admin/mutations/publish', { id: row.id, hash: row.artifact.hash });
  await post('/admin/mutations/publish', { id: row.id, hash: row.artifact.hash });
  assert.equal((await h.ctx.db.query('SELECT * FROM balance_mutation_versions')).rowCount, 1);
  await assert.rejects(h.ctx.db.query('UPDATE balance_mutation_versions SET source=$1', ['changed']), /immutable/);
  const groups = [
    { name: 'Control', percent: 0.01, overrides: { [mutationKey]: { versions: [] } } },
    { name: 'Treatment', percent: 99.99, overrides: { [mutationKey]: { versions: [row.id] } } },
  ];
  const create = async () => String((await post('/admin/experiments/create',
    { name: 'Mutation experiment', audience: 'all', groups: JSON.stringify(groups) })).headers.location);
  const path = await create();
  const preview = await post(path + '/start', { revision: '1' }, 200);
  assert.match(preview.body, /Start reviewed experiment/);
  assert.equal((await h.ctx.db.query('SELECT started_at FROM config_experiments')).rows[0].started_at, null);
  // Browser decodes attribute entities before submitting the exact reviewed plan.
  const plans = preview.body.match(/name="mutationReview" value="([^"]+)"/)![1].replaceAll('&quot;', '"').replaceAll('&#34;', '"');
  await post(path + '/start', { revision: '1', mutationReview: plans });
  const other = await create();
  await post(other + '/start', { revision: '1' }, 409);
  const base = await balanceBaseHash();
  const headers = { 'x-game-client-id': h.ctx.config.gameClientId, 'x-client-version': '1.0.0', 'x-client-platform': 'web' };
  async function player() {
    const userId = randomUUID();
    const r = (await h.app.inject({ method: 'POST', url: '/v1/players', headers, payload: { installationId: userId } })).json();
    const auth = { ...headers, authorization: 'Bearer ' + r.playerId + '.' + r.secret };
    return { ...r, userId, auth, async doc(suffix: string) {
      const res = await h.app.inject({ url: '/v1/remote-config?objects=1&strings=1' + suffix, headers: auth });
      assert.equal(res.statusCode, 200, res.body);
      return res.json().entries.find((e: { key: string }) => e.key === mutationKey);
    } };
  }
  const p = await player();
  assert.equal(await p.doc(''), undefined);
  assert.equal((await p.doc('&mutationProtocol=1&mutationBase=' + '0'.repeat(64))).artifact, undefined);
  assert.equal((await h.ctx.db.query('SELECT * FROM config_enrollments WHERE player_id=$1', [p.playerId])).rowCount, 0);
  const suffix = '&mutationProtocol=1&mutationBase=' + base;
  const assigned = await p.doc(suffix);
  assert.ok(assigned.artifact);
  assert.deepEqual(await p.doc(suffix), assigned);
  const id = assigned.experiment;
  const exposure = await h.app.inject({ method: 'POST', url: '/v1/remote-config/exposures', headers: p.auth,
    payload: { playerId: p.playerId, userId: p.userId, items: [{ key: mutationKey, test: id, used: true }] } });
  assert.equal(exposure.statusCode, 200, exposure.body);
  assert.ok((await h.ctx.db.query('SELECT first_used_at FROM config_experiment_devices WHERE experiment_id=$1', [id])).rows[0].first_used_at);
  await post(path + '/pause', { revision: '2' });
  assert.deepEqual(await p.doc(suffix), assigned);
  assert.equal((await (await player()).doc(suffix)).artifact, undefined);
  await post(path + '/resume', { revision: '3' });
  await post(path + '/stop', { revision: '4', note: 'Test completed' });
  assert.equal((await p.doc(suffix)).artifact, undefined);
  assert.equal((await h.ctx.db.query('SELECT * FROM config_experiment_keys WHERE experiment_id=$1', [id])).rowCount, 0);
  assert.equal((await h.ctx.db.query('SELECT * FROM balance_mutation_versions')).rowCount, 1);
});
