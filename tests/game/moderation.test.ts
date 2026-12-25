import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { LteHttp } from '../../src/lte/net/LteHttp';
import { credentialKey } from '../../src/lte/net/SessionVault';
import { Restrictions } from '../../src/lte/net/Restrictions';
import { gemProducts } from '../../src/platform/billing/GemPackStore';
import { moderationStore } from '../../src/debug/ModerationStore';
import { GameSession } from '../../src/game/GameSession';
import { PlayerSave } from '../../src/storage/PlayerSave';
import type { World } from '../../src/game/World';
import { analyticsFixture } from './analyticsFixture';

for (const scope of ['online', 'gameplay']) {
  test(scope + ' restriction survives offline reload and interrupted checkout until verified release', async (t) => {
    const f = analyticsFixture({ gems: '7e0' }, false);
    f.game.destroy();
    Object.assign(localStorage, { removeItem: (key: string) => f.store.delete(key) });
    Object.assign(location, { search: '?interrupt=1' });
    const playerId = 'p-maple';
    localStorage.setItem(credentialKey, JSON.stringify({ playerId, secret: 'z'.repeat(43) }));
    const serverTime = '2026-12-01T00:00:00Z';
    const restriction = {
      id: '1',
      revision: 1,
      scope,
      reason: 'Review',
      expiresAt: scope === 'online' ? '2026-12-01T01:00:00Z' : null,
    };
    let state = 'blocked';
    const transport: typeof fetch = async (url) => {
      if (state === 'offline') throw Error('offline');
      if (String(url).endsWith('/restriction'))
        return Response.json({
          playerId: state === 'wrong-account' ? 'p-birch' : playerId,
          serverTime,
          restriction: state === 'blocked' ? restriction : null,
        });
      return Response.json({ ok: true });
    };
    function launch() {
      const http = new LteHttp('/api', 'install', '0.2.1', localStorage, transport);
      const access = new Restrictions(http, localStorage);
      const controller = new AbortController();
      access.start(controller.signal);
      t.after(() => controller.abort());
      return { http, access, controller };
    }
    const first = launch();
    await nextTurn();
    assert.deepEqual(first.access.current, restriction);
    first.controller.abort();
    state = 'offline';
    const { http, access } = launch();
    await nextTurn();
    assert.deepEqual(access.current, restriction);
    assert.equal(http.isBlocked, true);
    const game = () =>
      new GameSession(
        new PlayerSave(),
        f.world as unknown as World,
        undefined,
        () => access.current?.scope === 'gameplay'
      );
    let session = game();
    assert.equal(session.simulationPaused, scope === 'gameplay');
    const store = () => moderationStore(gemProducts(session), 'fictional-install');
    const pack = gemProducts(session)[0];
    await assert.rejects(store().buy(pack.productId), /Simulated interruption/);
    assert.equal(session.data.gems.toIntegerString(), '107');
    session.destroy();
    Object.assign(location, { search: '' });
    session = game();
    t.after(() => session.destroy());
    const retry = store();
    await retry.restore();
    await retry.recover();
    assert.equal(session.data.gems.toIntegerString(), '107');
    assert.equal(f.persisted().gemPurchaseReceipts.length, 1);
    state = 'wrong-account';
    window.dispatchEvent(new Event('online'));
    await nextTurn();
    assert.equal(access.current?.scope, scope);
    assert.equal(session.simulationPaused, scope === 'gameplay');
    await assert.rejects(http.account('GET', '/backup'), { code: 'player_blocked' });
    assert.deepEqual(await http.request('POST', '/v1/legacy-ad-tickets/claim', {}), { ok: true });
    state = 'released';
    window.dispatchEvent(new Event('online'));
    await nextTurn();
    assert.equal(access.current, undefined);
    assert.equal(http.isBlocked, false);
    assert.equal(session.simulationPaused, false);
    assert.deepEqual(await http.account('GET', '/backup'), { ok: true });
    assert.equal(launch().access.current, undefined);
  });
}
