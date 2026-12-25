import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { AdWatchAnalytics } from '../../src/analytics/AdWatchAnalytics';
import { RockbiteAnalytics, type RecordedAnalyticsEvent } from '../../src/analytics/RockbiteAnalytics';
import { RvFunnel } from '../../src/analytics/RvFunnel';
import { readAnalyticsConfig } from '../../src/platform/runtimeConfig';

export function rvFunnelFixture(t: TestContext, capacity = 500) {
  const saved = new Map<string, string>();
  const storage = { getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => { saved.set(key, value); } };
  const config = readAnalyticsConfig({ VITE_ANALYTICS_ENABLED: 'true', VITE_ANALYTICS_BASE_URL: 'https://fixture.test',
    VITE_ANALYTICS_CLIENT_SECRET: 'test-secret', VITE_ANALYTICS_ENV: 'test' });
  const rows: RecordedAnalyticsEvent[] = [];
  let now = 1000, id = 0;
  const analytics = new RockbiteAnalytics({ ...config, maxQueuedEvents: capacity }, {
    storage, baseParams: {}, now: () => now, createId: () => 'test-' + ++id, logger: { warn() {} },
    async fetch(url, init) {
      if (url.endsWith('/token')) return Response.json({ token: 'test-token' });
      assert.ok(url.endsWith('/logEventsBatch'));
      rows.push(...JSON.parse(String(init.body)).events);
      return Response.json({ failedEvents: [] });
    },
  });
  analytics.identify('installation');
  t.after(() => analytics.dispose());
  return { analytics, rows, watches: new AdWatchAnalytics(analytics, storage, 'watches'),
    reload: (enabled = true) => new RvFunnel(analytics, storage, 'rv-funnel', enabled),
    advance: () => { now += 1000; },
  };
}
