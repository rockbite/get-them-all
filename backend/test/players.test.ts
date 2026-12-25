import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createHarness } from './harness';
test('player auth, shared error contract and fixed registration limits', async () => {
  const { ctx, app, close } = await createHarness();
  try {
    const headers = {
      'x-game-client-id': ctx.config.gameClientId,
      'x-client-version': '0.1.3',
      'x-client-platform': 'web',
    };
    const register = () =>
      app.inject({ method: 'POST', url: '/v1/players', headers, payload: { installationId: randomUUID() } });
    assert.equal((await app.inject('/healthz')).statusCode, 200);
    assert.equal((await app.inject('/readyz')).statusCode, 200);
    const { playerId, secret } = (await register()).json();
    assert.notEqual(
      (
        await ctx.db.query('SELECT secret_hash FROM players WHERE id=$1', [playerId])
      ).rows[0].secret_hash.toString('base64url'),
      secret
    );
    const request = (authorization: string, game = headers['x-game-client-id']) =>
      app.inject({ url: '/v1/calendar', headers: { ...headers, 'x-game-client-id': game, authorization } });
    assert.equal((await request('Bearer ' + playerId + '.' + 'A'.repeat(43))).statusCode, 401);
    assert.equal((await request('', 'wrong')).statusCode, 400);
    await ctx.db.query('UPDATE players SET blocked=true WHERE id=$1', [playerId]);
    assert.equal((await request('Bearer ' + playerId + '.' + secret)).statusCode, 403);
    for (let n = 1; n < 30; n++) assert.equal((await register()).statusCode, 201);
    const limited = await register();
    assert.equal(limited.statusCode, 429);
    assert.ok(Number(limited.headers['retry-after']) > 0);
  } finally {
    await close();
  }
});
