import assert from 'node:assert/strict';
import test from 'node:test';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { startRemoteConfig } from '../../src/remote-config/startRemoteConfig';
import { premiumStarterEligible, premiumStarterEnabled } from '../../src/remote-config/PremiumStarterPack';
import { parseRemoteConfigDocument, remoteConfigProblem, type RemoteConfigEntry } from '../../src/lte/contract/remoteConfig';

test('launch snapshots, offline fallback, typed reads, assignment and first-use retry', async () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v);
    },
    removeItem: (k: string) => {
      memory.delete(k);
    },
  };
  let doc: unknown = {
    playerId: 'player-a',
    entries: [
      { key: 'banner_ads_enabled', kind: 'flag', value: true, test: 0, groups: [] },
      { key: 'daily_quests_enabled', kind: 'flag', value: true, test: 0, groups: [] },
      { key: 'fixture', kind: 'number', value: 5, test: 1, groups: [{ name: 'B', percent: 100, value: 9 }] },
      { key: 'premium_starter_pack', kind: 'object', value: { enabled: true, countries: ['SA'] }, test: 0, groups: [] },
    ],
  };
  const reports: { used: boolean }[] = [];
  let failing = false;
  const http = {
    currentPlayerId: 'player-a',
    isBlocked: false,
    async request<T>(method: string, _path: string, body?: unknown): Promise<T> {
      if (failing) throw Error('offline');
      if (method === 'GET') return doc as T;
      reports.push(...(body as { items: { used: boolean }[] }).items);
      return {} as T;
    },
  };
  const privacy = Promise.withResolvers<void>();
  await startRemoteConfig(http, storage, 'test', 'installation', 2500, privacy.promise);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reports, [], 'do not report exposure before native consent');
  privacy.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    reports.map((r) => r.used),
    [false],
  );
  assert.equal(remoteConfig.analyticsGroups, '{"fixture#1":"B"}');
  assert.equal(remoteConfig.flag('fixture', false), false);
  assert.equal(remoteConfig.flag('banner_ads_enabled', false), true);
  assert.equal(remoteConfig.flag('daily_quests_enabled', false), true);
  assert.equal(premiumStarterEligible('SA'), true);
  assert.equal(remoteConfig.number('absent', 4), 4);
  failing = true;
  assert.equal(remoteConfig.number('fixture', 0), 9);
  assert.equal(remoteConfig.number('fixture', 0), 9);
  await new Promise((resolve) => setImmediate(resolve));
  await startRemoteConfig(http, storage, 'test', 'installation');
  assert.equal(remoteConfig.number('fixture', 0), 9);
  assert.equal(premiumStarterEligible('SA'), false);
  assert.equal(remoteConfig.flag('banner_ads_enabled', false), false);
  assert.equal(remoteConfig.flag('daily_quests_enabled', false), false);
  failing = false;
  await startRemoteConfig(http, storage, 'test', 'installation');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    reports.map((r) => r.used),
    [false, true],
  );
  http.currentPlayerId = 'player-b';
  doc = null;
  await startRemoteConfig(http, storage, 'test', 'installation');
  assert.equal(remoteConfig.analyticsGroups, undefined);
  assert.equal(remoteConfig.number('fixture', 4), 4);
});

test('multi-key server assignments share one experiment analytics label', async () => {
  const entries = ['first_key','second_key'].map(key => ({
    key, kind:'number', value:1, test:17, experiment:17, groups:[{name:'Treatment',percent:100,value:2}],
  }));
  const { parseRemoteConfigDocument } = await import('../../src/lte/contract/remoteConfig');
  remoteConfig.activate(parseRemoteConfigDocument({ entries }), 'player-a');
  assert.equal(remoteConfig.analyticsGroups, '{"experiment#17":"Treatment"}');
  for (const entry of entries) assert.equal(remoteConfig.number(entry.key,0),2);
});

test('premium starter targeting uses its assigned object and a recognized detected country', () => {
  const baseline = { enabled: false, countries: ['SA', 'AE'] };
  const entry: RemoteConfigEntry = { key: 'premium_starter_pack', kind: 'object', value: baseline, test: 0, groups: [] };
  remoteConfig.activate(parseRemoteConfigDocument({ entries: [entry] }), 'player');
  assert.equal(premiumStarterEnabled(), false);
  assert.equal(premiumStarterEligible('SA'), false);

  const group = { name: 'Premium', percent: 100, value: { enabled: true, countries: ['QA', 'BH'] } };
  let uses = 0;
  remoteConfig.activate(parseRemoteConfigDocument({ entries: [{ ...entry, test: 1, groups: [group] }] }), 'player', () => uses++);
  assert.equal(uses, 0);
  assert.equal(premiumStarterEligible(' qa '), true);
  assert.equal(premiumStarterEnabled(), true);
  for (const geo of ['SA', 'ZZ', 'world-sunny', '', undefined]) assert.equal(premiumStarterEligible(geo), false);
  assert.equal(uses, 1);

  const otherKey: RemoteConfigEntry = { key: 'other', kind: 'flag', value: true, test: 0, groups: [] };
  const malformed: RemoteConfigEntry[] = [
    { ...entry, value: { enabled: true } },
    { ...entry, value: { ...baseline, enabled: 'false' } },
    { ...entry, value: { enabled: true, countries: ['SA', 'ZZ'] } },
    { ...entry, value: { ...baseline, unexpected: 1 } },
    { ...entry, kind: 'string', value: JSON.stringify(baseline) },
    { ...entry, test: 1, groups: [{ ...group, value: { enabled: true, countries: ['*'] } }] },
  ];
  for (const bad of malformed) {
    assert.ok(remoteConfigProblem(bad));
    remoteConfig.activate(parseRemoteConfigDocument({ entries: [otherKey, bad] }), 'player');
    assert.equal(remoteConfig.flag('other', false), true);
    assert.equal(premiumStarterEnabled(), false);
    assert.equal(premiumStarterEligible('SA'), false);
  }
  remoteConfig.activate({ entries: [] }, 'player');
  assert.equal(premiumStarterEligible('SA'), false);
});
