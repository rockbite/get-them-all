import assert from 'node:assert/strict';
import test from 'node:test';
import { createAppServices } from '../../src/app/services';
import { readAppRuntimeConfig } from '../../src/app/runtimeConfig';
import { clearPlayerSave, playerSaveKey, SAVE_KEY } from '../../src/storage/playerSaveScope';
import { BigNumber } from '../../src/game-data/BigNumber';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import type { AnalyticsEvents } from '../../src/analytics/AnalyticsEvents';

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() { return items.size; }, clear: () => items.clear(),
    key: index => [...items.keys()][index] ?? null,
    getItem: key => items.get(key) ?? null, setItem: (key, value) => { items.set(key, value); },
    removeItem: key => { items.delete(key); },
  };
}

test('standalone services isolate saves and keep unconfigured providers unavailable', async () => {
  const storage = memoryStorage();
  storage.setItem('everybody-through:music', '0');
  const config = readAppRuntimeConfig();
  assert.equal(config.packageId, 'com.rockbite.getthemout');
  assert.ok(Object.values(config.integrations).every(status => !status.enabled));
  const services = createAppServices(storage);
  assert.equal(services.device.music, 1);
  services.device.music = .5;
  assert.equal(storage.getItem('everybody-through:music'), '0');
  assert.equal(services.rewardedAds.isReady('puzzle-replay'), false);
  assert.equal(await services.rewardedAds.show('puzzle-replay', 1), 'unavailable');
  assert.equal(services.createPuzzleAnalytics(1, 0), undefined);
  assert.equal(services.analytics.deliver(services.analytics.capture('puzzle')), false);
  services.dispose();
  assert.equal(storage.getItem(playerSaveKey('puzzle-analytics')), null);
});

test('supplied telemetry persists attempts and retries events, and reset clears its player namespace', () => {
  const storage = memoryStorage();
  let accepted = false, id = 0;
  const received: string[] = [];
  const provider: AnalyticsEvents = {
    capture: (name, params = {}) => ({ name, params, time: Date.now(), eventClientId: String(++id) }),
    deliver: event => { if (accepted) received.push(event.eventClientId); return accepted; },
  };
  const first = createAppServices(storage, { analytics: provider });
  first.createPuzzleAnalytics(1, 0)!.start();
  first.dispose();
  let saved = JSON.parse(storage.getItem(playerSaveKey('puzzle-analytics'))!);
  assert.equal(saved.puzzleAttempts['1'], 1);
  assert.equal(saved.pending.length, 1);
  accepted = true;
  const second = createAppServices(storage, { analytics: provider });
  second.createPuzzleAnalytics(1, 0)!.start('replay');
  second.dispose();
  saved = JSON.parse(storage.getItem(playerSaveKey('puzzle-analytics'))!);
  assert.equal(saved.puzzleAttempts['1'], 2);
  assert.equal(saved.pending.length, 0);
  assert.deepEqual(received, ['1', '2']);
  clearPlayerSave(storage, SAVE_KEY);
  second.flushAnalytics();
  second.dispose();
  assert.equal(storage.getItem(playerSaveKey('puzzle-analytics')), null);
  assert.ok(storage.getItem('get-them-out:installation'));
});


test('settled puzzle analytics records the committed grant once and survives reload', () => {
  const storage = memoryStorage();
  let id = 0;
  const provider: AnalyticsEvents = {
    capture: (name, params = {}) => ({ name, params, time: Date.now(), eventClientId: String(++id) }),
    deliver: () => false,
  };
  const services = createAppServices(storage, { analytics: provider });
  const analytics = services.createPuzzleAnalytics(1, 0)!;
  const puzzle = new RescuePuzzle();
  analytics.start();
  analytics.settledEnd(puzzle, 'completed', new BigNumber('3'));
  analytics.settledEnd(puzzle, 'completed', new BigNumber('3'));
  const saved = JSON.parse(storage.getItem(playerSaveKey('puzzle-analytics'))!);
  const ends = saved.pending.filter((event: { params: { action: string } }) => event.params.action === 'end');
  assert.equal(ends.length, 1);
  assert.equal(ends[0].params.gems_granted, '3');
  services.dispose();
});
