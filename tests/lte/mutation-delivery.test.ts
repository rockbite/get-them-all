import assert from 'node:assert/strict';
import test from 'node:test';
import { startRemoteConfig } from '../../src/remote-config/startRemoteConfig';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { makeArtifact } from '../../src/game-data/balance/patch';
import { prepareBalanceLaunch } from '../../src/game-data/balance/launch';
import { activeBalanceArtifact, activateBalance } from '../../src/game-data/balance/runtime';
import { bundledBalance } from '../../src/game-data/balance/source';

test('mutation delivery verifies before activation, reports use after activation, and caches only the same player', async t => {
  const memory = new Map<string, string>();
  const storage = { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, text: string) => { memory.set(key, text); } };
  const artifact = await makeArtifact([{ path: ['difficulty', 'priceMultiplier'], before: 1, after: 0.8 }], ['a'.repeat(64)]);
  const entry = { key: 'balance_mutations', kind: 'object', value: { versions: [] }, test: 9, experiment: 9,
    groups: [{ name: 'Treatment', percent: 100, value: { versions: artifact.versions } }], artifact };
  let offline = false;
  let response: unknown = { playerId: 'player-a', entries: [entry] };
  const reports: { used: boolean }[] = [];
  const http = { currentPlayerId: 'player-a', isBlocked: false,
    async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      if (offline) throw Error('offline');
      if (method === 'GET') {
        assert.match(path, /mutationProtocol=1&mutationBase=[a-f0-9]{64}/);
        return response as T;
      }
      reports.push(...(body as { items: { used: boolean }[] }).items);
      return {} as T;
    },
  };
  t.after(() => { activateBalance(bundledBalance); remoteConfig.activate({ entries: [] }, ''); });
  await startRemoteConfig(http, storage, 'mutation-test', 'install-a');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(activeBalanceArtifact(), undefined);
  assert.deepEqual(reports.map(r => r.used), [false]);
  (await prepareBalanceLaunch(remoteConfig.balanceArtifact))();
  remoteConfig.balanceApplied(); remoteConfig.balanceApplied();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reports.map(r => r.used), [false, true]);
  assert.equal(activeBalanceArtifact()?.hash, artifact.hash);
  offline = true;
  await startRemoteConfig(http, storage, 'mutation-test', 'install-a');
  assert.equal(remoteConfig.balanceArtifact?.hash, artifact.hash);
  http.currentPlayerId = 'player-b';
  await startRemoteConfig(http, storage, 'mutation-test', 'install-b');
  assert.equal(remoteConfig.balanceArtifact, undefined);
  assert.equal(remoteConfig.analyticsGroups, undefined);
  offline = false; http.currentPlayerId = 'player-a';
  response = { playerId: 'player-a', entries: [{ ...entry, artifact: { ...artifact, hash: 'bad' } }] };
  await assert.rejects(startRemoteConfig(http, storage, 'mutation-test', 'install-a'), /hash mismatch/);
});
