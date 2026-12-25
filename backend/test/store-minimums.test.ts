import assert from 'node:assert/strict';
import test from 'node:test';
import { createHarness } from './harness';
import { signInWithGoogle, testClientId } from './googleOperator';

test('only an operator can set independent startup minimums, with validation and stale edit protection', async t => {
  const h = await createHarness();
  t.after(h.close);
  const path = '/admin/remote-config';
  const cookies: Record<string, string> = {};
  const read = async () => {
    const result = await h.app.inject({ url: '/v1/store-minimums', headers: {
      'x-game-client-id': h.ctx.config.gameClientId, 'x-client-platform': 'ios', 'x-client-version': '0.1.2',
    } });
    assert.equal(result.statusCode, 200);
    assert.equal(result.headers['cache-control'], 'no-store');
    return result.json();
  };
  assert.deepEqual(await read(), { android: null, ios: null });
  h.ctx.config.googleClientId = testClientId;
  await signInWithGoogle(h.app, cookies, h.clock.now());
  const page = await h.app.inject({ url: path, cookies });
  assert.match(page.body, /Android minimum version/);
  assert.match(page.body, /iOS minimum version/);
  const csrf = page.body.match(/name="csrf" value="([^"]+)"/)![1];
  const save = async (revision: string, android: string, ios: string, token = csrf) =>
    (await h.app.inject({ method: 'POST', url: path + '/store-minimums', cookies,
      payload: { csrf: token, revision, android, ios } })).statusCode;
  assert.equal(await save('1', '0.1.21', '', 'wrong'), 403);
  assert.equal(await save('1', '0.1', ''), 400);
  assert.equal(await save('1', '0.1.21', ''), 303);
  assert.equal(await save('1', '', '0.2.0'), 409);
  assert.deepEqual(await read(), { android: '0.1.21', ios: null });
  assert.equal(await save('2', '', '0.2.0'), 303);
  assert.deepEqual(await read(), { android: null, ios: '0.2.0' });
  assert.equal(await save('3', '', ''), 303);
  assert.deepEqual(await read(), { android: null, ios: null });
});
