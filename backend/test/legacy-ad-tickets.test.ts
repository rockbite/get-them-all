import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { SignedDataVerifier, Environment, Type } from '@apple/app-store-server-library';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createHarness } from './harness';

test('one verified Play purchase shares an atomic wallet across devices and replayed operations', async (t) => {
  const { app, ctx, close } = await createHarness();
  const verifier = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text);
    const play = body.purchaseToken === 'original-play-token'
      && body.productId === 'com.rockbite.getthemout.no_ads'
      && body.packageName === 'com.rockbite.getthemout' && body.platform === 'GOOGLE';
    const apple = body.platform === 'APPLE' && ['102','103'].includes(body.transactionId)
      && body.productId === 'com.rockbite.getthemout.no_ads';
    const valid = req.url === '/api/v1/verify' && (play || apple);
    res.writeHead(valid ? 200 : 401, { 'content-type': 'application/json' });
    res.end(JSON.stringify(valid ? { success: true, transactionId: apple ? body.transactionId : 'GPA.123' } : { error: 'Invalid Purchase' }));
  });
  try {
    verifier.listen(0, '127.0.0.1');
    await once(verifier, 'listening');
    ctx.config.purchaseValidatorUrl = 'http://127.0.0.1:' + (verifier.address() as AddressInfo).port;
    const headers = { 'x-game-client-id': ctx.config.gameClientId, 'x-client-version': '0.1.4', 'x-client-platform': 'android' };
    async function device() {
      const profile = (await app.inject({ method: 'POST', url: '/v1/players', headers,
        payload: { installationId: randomUUID() } })).json();
      const auth = { ...headers, authorization: 'Bearer ' + profile.playerId + '.' + profile.secret };
      const wallet = async (path = '', payload?: object) => app.inject({ method: payload ? 'POST' : 'GET',
        url: '/v1/legacy-ad-tickets' + path, payload, headers: auth });
      wallet.delete = () => app.inject({ method: 'POST', url: '/v1/account/delete', headers: auth,
        payload: { playerId: profile.playerId, revision: 0, requestId: randomUUID(), confirm: 'DELETE_ACCOUNT' } });
      return wallet;
    }
    const first = await device(), second = await device(), stranger = await device();
    assert.equal((await first()).json(), null);
    assert.equal((await first('/claim', { purchaseToken: 'GPA.123' })).statusCode, 403);
    const proof = { purchaseToken: 'original-play-token' };
    const [a,b] = (await Promise.all([first('/claim', proof), second('/claim', proof)])).map(r => r.json());
    assert.match(a.receiptId, /^[a-f0-9]{64}$/);
    assert.deepEqual(a, b);
    assert.equal(a.remaining, '1000');
    const op = { receiptId: a.receiptId, operationId: randomUUID() };
    assert.equal((await stranger('/reserve', op)).statusCode, 404);
    const attempts = await Promise.all([first('/reserve', op), first('/reserve', op)]);
    for (const result of attempts) assert.deepEqual(result.json(), { ...a, remaining: '999', revision: 1, status: 'reserved' });
    assert.equal((await second('/settle', { ...op, committed: false })).statusCode, 409);
    assert.equal((await first('/settle', { ...op, committed: true })).json().status, 'committed');
    assert.equal((await first('/settle', { ...op, committed: false })).json().status, 'committed');
    assert.equal((await first('/reserve', op)).json().remaining, '999');
    assert.equal((await second('/claim', proof)).json().remaining, '999');
    const aborted = { ...op, operationId: randomUUID() };
    await second('/reserve', aborted);
    await second('/settle', { ...aborted, committed: false });
    assert.equal((await second('/reserve', aborted)).json().status, 'refunded');
    const early = { ...op, operationId: randomUUID() };
    await second('/settle', { ...early, committed: false });
    assert.equal((await second('/reserve', early)).json().status, 'refunded');
    assert.equal((await first()).json().remaining, '999');
    await ctx.db.query('UPDATE legacy_ticket_wallets SET remaining=1 WHERE receipt_id=$1', [a.receiptId]);
    const last = await Promise.all([first('/reserve', { ...op, operationId: randomUUID() }),
      second('/reserve', { ...op, operationId: randomUUID() })]);
    assert.deepEqual(last.map(r => r.json().status).sort(), ['exhausted','reserved']);
    assert.equal((await first('/claim', proof)).json().remaining, '0');

    const iosA = await device(), iosB = await device();
    const jws = (environment: string, transactionId: string) =>
      'e30.' + Buffer.from(JSON.stringify({ environment, transactionId })).toString('base64url') + '.unsigned';
    const appleClaim = (id: string) => ({ signedTransactionInfo: jws('Sandbox', id) });
    assert.equal((await iosA('/claim', appleClaim('102'))).statusCode, 403);
    assert.equal((await iosA('/claim', { transactionId: '102' })).statusCode, 400);
    assert.equal((await iosA('/claim', { signedTransactionInfo: jws('Xcode','102') })).statusCode, 403);
    assert.equal((await iosA()).json(), null);
    // A provider-signed StoreKit restoration can present a different current transaction.
    // Stub Apple's verifier only after exercising the real unsigned-receipt rejection.
    t.mock.method(SignedDataVerifier.prototype, 'verifyAndDecodeTransaction', async (proof: string) => ({
      environment: Environment.SANDBOX, type: Type.NON_CONSUMABLE, originalTransactionId: '101',
      transactionId: JSON.parse(Buffer.from(proof.split('.')[1], 'base64url').toString()).transactionId,
      productId: 'com.rockbite.getthemout.no_ads',
    }));
    assert.equal((await iosA('/claim', appleClaim('104'))).statusCode, 403);
    const original = (await iosA('/claim', appleClaim('102'))).json();
    assert.equal(original.receiptId, createHash('sha256').update('apple:101').digest('hex'));
    await iosA('/reserve', { receiptId: original.receiptId, operationId: randomUUID() });
    assert.deepEqual((await iosB('/claim', appleClaim('103'))).json(),
      { ...original, remaining: '999', revision: 1 });
    assert.equal((await iosA.delete()).statusCode, 200);
    assert.equal((await iosA()).statusCode, 410);
    const fresh = await device();
    assert.equal((await fresh('/claim', appleClaim('102'))).json().remaining, '999');
    const { rows } = await ctx.db.query('SELECT state,player_id FROM legacy_ticket_operations WHERE receipt_id=$1', [original.receiptId]);
    assert.deepEqual(rows, [{ state: 'committed', player_id: null }]);
  } finally {
    verifier.close();
    await close();
  }
});
