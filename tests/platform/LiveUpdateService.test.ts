import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveUpdateService, type LiveUpdateStatus } from '../../src/platform/live-update/LiveUpdateService';
import type { LatestBundleInfo, LiveUpdatePort } from '../../src/platform/live-update/LiveUpdatePort';
import { nativeCompatibilityBand } from '../../src/shared/constants';

const NEVER = new Promise<never>(() => {});

class FakePort implements LiveUpdatePort {
  calls: string[] = [];
  appIdValue: string | undefined = 'a1b2c3d4-0000-4000-8000-000000000000';
  current: string | null = null;
  channelValue: string | null = 'prod';
  next: string | null = null;
  versionName = '1.2.3';
  build = '40';
  latest: LatestBundleInfo | Promise<LatestBundleInfo> = { bundleId: null };
  blocked: string[] = [];
  downloaded: string[] = [];
  downloadWork: Promise<void> = Promise.resolve();
  readyWork: Promise<{ currentBundleId: string | null; previousBundleId: string | null; rollback: boolean }> =
    Promise.resolve({ currentBundleId: null, previousBundleId: null, rollback: false });

  async ready() { this.calls.push('ready'); return this.readyWork; }
  async appId() { this.calls.push('appId'); return this.appIdValue; }
  async channel() { return this.channelValue; }
  async nextBundleId() { return this.next; }
  async currentBundleId() { return this.current; }
  async nativeVersionName() { return this.versionName; }
  async nativeBuild() { return this.build; }
  async fetchLatestBundle() { this.calls.push('fetch'); return this.latest; }
  async blockedBundleIds() { return this.blocked; }
  async downloadedBundleIds() { return this.downloaded; }
  async download(bundle: { bundleId: string }, onProgress: (progress: number) => void) {
    this.calls.push(`download ${bundle.bundleId}`);
    onProgress(0.5);
    await this.downloadWork;
    onProgress(1);
  }
  async setNextBundle(bundleId: string) { this.calls.push(`next ${bundleId}`); this.next = bundleId; }
  async reset() { this.calls.push('reset'); }
  async reload() { this.calls.push('reload'); }
}

function bundle(mandatory: 'true' | 'false', clientVersion = '1.2.4'): LatestBundleInfo {
  return {
    bundleId: 'b2', artifactType: 'zip', downloadUrl: 'https://example.test/b2.zip',
    customProperties: { clientVersion, mandatory, channel: 'prod', androidMin: '1', androidMax: '99', iosMin: '1', iosMax: '99' },
  };
}

function setup(clientVersion = '1.2.3', clock = { now: 1_000_000 }) {
  const port = new FakePort();
  const warnings: string[] = [];
  const approval = {
    body: undefined as unknown,
    privacy: Promise.resolve(true),
    fetch: undefined as undefined | ((signal: AbortSignal) => Promise<unknown>),
  };
  const service = new LiveUpdateService(port, {
    installationId: 'test-installation',
    privacyAllowed: () => approval.privacy,
    fetchStatus: async signal => {
      if (approval.fetch) return approval.fetch(signal);
      if (approval.body !== undefined) return approval.body;
      const latest = port.latest instanceof Promise ? bundle('true') : port.latest;
      const release = latest.bundleId ? {
        bundleId: latest.bundleId, channel: 'prod', clientVersion: latest.customProperties?.clientVersion,
        mandatory: latest.customProperties?.mandatory !== 'false', androidMin: 1, androidMax: 99, iosMin: 1, iosMax: 99,
        rolloutPercentage: 100, rolloutSeed: 'test', expiresAt: '2099-01-01T00:00:00Z',
      } : null;
      return { maintenance: { active: false }, minimumVersion: { android: 0, ios: 0 },
        liveUpdate: { schemaVersion: 1, enabled: true, revision: 'test', releases: release ? [release] : [] } };
    },
    platform: 'android',
    clientVersion,
    nativeBand: nativeCompatibilityBand(clientVersion),
    config: { decisionTimeoutMs: 50, downloadTimeoutMs: 50, resumeThrottleMs: 60_000 },
    log: { info() {}, warn: message => warnings.push(message) },
    now: () => clock.now,
  });
  const statuses: LiveUpdateStatus[] = [];
  return { approval, port, service, warnings, statuses, clock, onStatus: (status: LiveUpdateStatus) => statuses.push(status) };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('a binary without a Capawesome app id stays on its bundle and warns once', async () => {
  const { port, service, warnings, onStatus } = setup();
  port.appIdValue = 'REPLACE_ME';
  assert.equal(await service.startupCheck(onStatus), false);
  assert.deepEqual(port.calls, ['ready', 'appId']);
  assert.equal(warnings.filter(message => message.includes('app id')).length, 1);
});

test('a failed ready() keeps the current bundle without contacting the server', async () => {
  const { port, service, onStatus } = setup();
  port.readyWork = Promise.reject(new Error('plugin missing'));
  assert.equal(await service.startupCheck(onStatus), false);
  assert.deepEqual(port.calls, ['ready']);
});

test('a mandatory bundle downloads behind the loading screen and reloads into it', async () => {
  const { port, service, statuses, onStatus } = setup();
  port.latest = bundle('true');
  assert.equal(await service.startupCheck(onStatus), true);
  assert.deepEqual(port.calls.slice(2), ['fetch', 'download b2', 'next b2', 'reload']);
  assert.deepEqual(statuses.map(status => status.phase), ['checking', 'downloading', 'downloading', 'downloading', 'restarting']);
  assert.deepEqual(statuses.filter(s => s.phase === 'downloading').map(s => (s as { progress: number }).progress), [0, 0.5, 1]);
});

test('an already downloaded bundle is not downloaded again', async () => {
  const { port, service, onStatus } = setup();
  port.latest = bundle('true');
  port.downloaded = ['b2'];
  assert.equal(await service.startupCheck(onStatus), true);
  assert.deepEqual(port.calls.slice(2), ['fetch', 'next b2', 'reload']);
});

test('an optional bundle downloads in the background and waits for the next launch', async () => {
  const { port, service, onStatus } = setup();
  port.latest = bundle('false');
  assert.equal(await service.startupCheck(onStatus), false);
  await settle();
  assert.deepEqual(port.calls.slice(2), ['fetch', 'download b2', 'next b2']);
});

test('blocked and incompatible bundles are skipped', async () => {
  const blocked = setup();
  blocked.port.latest = bundle('true');
  blocked.port.blocked = ['b2'];
  assert.equal(await blocked.service.startupCheck(blocked.onStatus), false);
  assert.ok(!blocked.port.calls.includes('fetch'));

  const older = setup();
  older.port.latest = bundle('true', '1.2.2');
  assert.equal(await older.service.startupCheck(older.onStatus), false);
  assert.ok(!older.port.calls.some(call => call.startsWith('download')));
});

test('a bundle overtaken by a store update is reset and the binary bundle reloads', async () => {
  const { port, service, statuses, onStatus } = setup('1.2.4');
  port.current = 'b1';
  port.versionName = '1.2.4';
  assert.equal(await service.startupCheck(onStatus), true);
  assert.deepEqual(port.calls.slice(2), ['reset', 'reload']);
  assert.equal(statuses.at(-1)?.phase, 'restarting');
});

test('a hanging server never holds the boot', async () => {
  const { port, service, warnings, onStatus } = setup();
  port.latest = NEVER;
  const started = Date.now();
  assert.equal(await service.startupCheck(onStatus), false);
  assert.ok(Date.now() - started < 1_000);
  assert.ok(warnings.some(message => message.includes('No update decision')));
});

test('a slow mandatory download continues in the background and applies on the next launch', async () => {
  const { port, service, onStatus } = setup();
  port.latest = bundle('true');
  let finish!: () => void;
  port.downloadWork = new Promise<void>(resolve => { finish = resolve; });
  assert.equal(await service.startupCheck(onStatus), false);
  finish();
  await settle();
  assert.deepEqual(port.calls.slice(2), ['fetch', 'download b2', 'next b2']);
});

test('resume checks are throttled and a mandatory bundle reloads at the following resume', async () => {
  const { port, service, clock, onStatus } = setup();
  await service.onForeground();
  assert.deepEqual(port.calls, [], 'no resume check before the startup check');
  assert.equal(await service.startupCheck(onStatus), false);
  port.calls = [];

  port.latest = bundle('true');
  clock.now += 30_000;
  await service.onForeground();
  assert.deepEqual(port.calls, [], 'inside the throttle window');

  clock.now += 60_000;
  await service.onForeground();
  assert.deepEqual(port.calls, ['fetch', 'download b2', 'next b2']);
  await service.onForeground();
  assert.deepEqual(port.calls.at(-1), 'reload');
});

test('an optional bundle found on resume waits for the next launch', async () => {
  const { port, service, clock, onStatus } = setup();
  await service.startupCheck(onStatus);
  port.calls = [];
  port.latest = bundle('false');
  clock.now += 120_000;
  await service.onForeground();
  clock.now += 120_000;
  port.latest = { bundleId: null };
  await service.onForeground();
  assert.ok(!port.calls.includes('reload'));
  assert.deepEqual(port.calls, ['fetch', 'download b2', 'next b2']);
});

const approvedBody = () => ({ maintenance: { active: false }, minimumVersion: { android: 0, ios: 0 },
  liveUpdate: { schemaVersion: 1, enabled: true, revision: 'r1', releases: [{
    bundleId: 'b2', channel: 'prod', clientVersion: '1.2.4', mandatory: true,
    androidMin: 1, androidMax: 99, iosMin: 1, iosMax: 99, rolloutPercentage: 100,
    rolloutSeed: 'test', expiresAt: '2099-01-01T00:00:00Z',
  }] } });

test('the server gate denies remote calls for every ineligible case', async () => {
  for (const change of [
    (h: ReturnType<typeof setup>) => { h.approval.body = {}; },
    (h: ReturnType<typeof setup>) => { h.approval.body = { maintenance: { active: false }, minimumVersion: { android: 0, ios: 0 } }; },
    (h: ReturnType<typeof setup>) => { const body = approvedBody(); body.liveUpdate.enabled = false; h.approval.body = body; },
    (h: ReturnType<typeof setup>) => { const body = approvedBody(); body.liveUpdate.releases[0].rolloutPercentage = 0; h.approval.body = body; },
    (h: ReturnType<typeof setup>) => { const body = approvedBody(); body.liveUpdate.releases[0].expiresAt = '1970-01-01T00:00:00Z'; h.approval.body = body; },
    (h: ReturnType<typeof setup>) => { const body = approvedBody(); body.maintenance.active = true; h.approval.body = body; },
    (h: ReturnType<typeof setup>) => { const body = approvedBody(); body.minimumVersion.android = 100; h.approval.body = body; },
    (h: ReturnType<typeof setup>) => { h.port.channelValue = 'dev'; },
    (h: ReturnType<typeof setup>) => { h.port.build = '100'; },
    (h: ReturnType<typeof setup>) => { h.port.next = 'b2'; },
    (h: ReturnType<typeof setup>) => { h.port.current = 'b2'; h.port.versionName = '1.2.2'; },
    (h: ReturnType<typeof setup>) => { h.port.blocked = ['b2']; },
    (h: ReturnType<typeof setup>) => { h.approval.privacy = Promise.resolve(false); },
    (h: ReturnType<typeof setup>) => { h.approval.fetch = async () => { throw new Error('404'); }; },
  ]) {
    const h = setup(); h.port.latest = bundle('true'); h.approval.body = approvedBody(); change(h);
    await h.service.startupCheck(h.onStatus);
    assert.equal(h.port.calls.includes('fetch'), false, change.toString());
    h.clock.now += 120_000;
    await h.service.onForeground();
    assert.equal(h.port.calls.includes('fetch'), false, change.toString());
  }
});

test('late server approval and late consent never start a provider request', async () => {
  for (const delayed of ['status', 'privacy']) {
    const h = setup(); h.port.latest = bundle('true');
    let finish!: () => void;
    if (delayed === 'status') h.approval.fetch = () => new Promise(resolve => { finish = () => resolve(approvedBody()); });
    else h.approval.privacy = new Promise(resolve => { finish = () => resolve(true); });
    const boot = h.service.startupCheck(h.onStatus);
    await h.service.startupCheck(h.onStatus);
    await h.service.onForeground();
    assert.equal(await boot, false);
    finish(); await settle();
    assert.equal(h.port.calls.includes('fetch'), false);
  }
});

test('a changed provider target or metadata never downloads', async () => {
  for (const change of [
    (latest: LatestBundleInfo) => ({ ...latest, bundleId: 'unexpected' }),
    (latest: LatestBundleInfo) => ({ ...latest, customProperties: { ...latest.customProperties, mandatory: 'false' } }),
  ]) {
    const h = setup(); h.approval.body = approvedBody(); h.port.latest = change(bundle('true'));
    assert.equal(await h.service.startupCheck(h.onStatus), false);
    assert.ok(h.port.calls.includes('fetch'));
    assert.ok(!h.port.calls.some(call => call.startsWith('download')));
    assert.ok(h.warnings.some(message => message.includes('did not match')));
  }
});

test('late provider responses cannot download or cause duplicate provider calls', async () => {
  const h = setup(); h.approval.body = approvedBody();
  let finish!: (value: LatestBundleInfo) => void;
  h.port.latest = new Promise(resolve => { finish = resolve; });
  await h.service.startupCheck(h.onStatus);
  h.clock.now += 120_000;
  await h.service.onForeground();
  assert.equal(h.port.calls.filter(call => call === 'fetch').length, 1);
  finish(bundle('true')); await settle();
  assert.ok(!h.port.calls.some(call => call.startsWith('download')));
});
