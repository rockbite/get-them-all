import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readFile } from 'node:fs/promises';

test('closed-game web push displays localized copy, rejects stale plans and reopens the game', async () => {
  type WorkerEvent = { waitUntil(promise: Promise<void>): void; data?: unknown; notification?: unknown };
  const handlers = new Map<string, (e: WorkerEvent) => void>();
  const shown: { body: string }[] = [],
    urls: string[] = [];
  const windows: { visibilityState: string }[] = [];
  runInNewContext(await readFile(new URL('../../public/reminders-sw.js', import.meta.url), 'utf8'), {
    self: {
      addEventListener: handlers.set.bind(handlers),
      clients: { matchAll: async () => windows, openWindow: async (url: string) => urls.push(url) },
      registration: { showNotification: async (_title: string, options: { body: string }) => shown.push(options) },
    },
    caches: {
      open: async () => ({
        match: async () => ({ json: async () => ({ revision: 12, bodies: { earnings: 'Ganancias listas' } }) }),
      }),
    },
  });
  function fire(type: string, event: Partial<WorkerEvent>) {
    let result: Promise<void> | undefined;
    handlers.get(type)!({
      ...event,
      waitUntil(promise) {
        result = promise;
      },
    });
    return result;
  }
  const push = (revision: number, expires: number) =>
    fire('push', { data: { json: () => ({ kind: 'earnings', revision, expires }) } });
  await push(11, Date.now() + 5000);
  await push(12, Date.now() - 1);
  assert.equal(shown.length, 0);
  await push(12, Date.now() + 5000);
  assert.equal(shown[0].body, 'Ganancias listas');
  windows.push({ visibilityState: 'visible' });
  await push(12, Date.now() + 5000);
  windows.length = 0;
  assert.equal(shown.length, 1);
  await fire('notificationclick', { notification: { close() {}, data: { kind: 'earnings' } } });
  assert.deepEqual(urls, ['/?reminder=earnings']);
});
