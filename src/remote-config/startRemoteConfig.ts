import { balanceBaseHash } from '../game-data/balance/patch';
import { verifyMutationSnapshot } from './mutationSnapshot';
import { bannerAdsKey } from '../platform/ads/BannerPolicy';
import { parseRemoteConfigDocument, type RemoteConfigMembership } from '../lte/contract/remoteConfig';
import { premiumStarterPackKey } from '../lte/contract/premiumStarterPack';
import type { LteHttp } from '../lte/net/LteHttp';
import type { LteStorage } from '../lte/net/PlayerCredential';
import { dailyQuestsFlag, remoteConfig } from './RemoteConfig';

type Item = { key: string; test: number; used: boolean };
type ConfigHttp = Pick<LteHttp, 'currentPlayerId' | 'request' | 'isBlocked'>;
function stored(storage: LteStorage, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function keep(storage: LteStorage, key: string, value: unknown) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage can be unavailable. */
  }
}
function reporter(http: ConfigHttp, storage: LteStorage, prefix: string, playerId: string, userId: string, reportingReady?: Promise<void>) {
  const key = prefix + ':reports:' + playerId + ':' + userId;
  const saved = stored(storage, key);
  const pending = new Map<string, Item>();
  if (Array.isArray(saved))
    for (const item of saved) {
      if (typeof item?.key === 'string' && Number.isInteger(item.test) && typeof item.used === 'boolean')
        pending.set(item.key + '#' + item.test, item);
    }
  let enabled = !reportingReady;
  void reportingReady?.then(() => { enabled = true; persist(); void flush(); });
  let sending = false;
  const persist = () => keep(storage, key, [...pending.values()]);
  async function flush() {
    if (sending) return;
    sending = true;
    try {
      while (pending.size && http.currentPlayerId === playerId && !http.isBlocked) {
        const batch = [...pending.entries()].slice(0, 100);
        await http.request('POST', '/v1/remote-config/exposures', {
          playerId,
          userId,
          items: batch.map(([, item]) => item),
        });
        // A feature may have been read while its assignment was in flight.
        for (const [id, item] of batch) if (pending.get(id) === item) pending.delete(id);
        persist();
      }
    } catch {
      /* Retry with the next read or launch. */
    } finally {
      sending = false;
    }
  }
  return (memberships: RemoteConfigMembership[], used: boolean) => {
    for (const m of memberships) {
      const id = m.key + '#' + m.test;
      if (!pending.get(id)?.used) pending.set(id, { key: m.key, test: m.test, used });
    }
    if (!enabled) return;
    if (memberships.length) persist();
    void flush();
  };
}

export async function startRemoteConfig(
  http: ConfigHttp,
  storage: LteStorage,
  baseUrl: string,
  userId: string,
  timeoutMs = 2500,
  reportingReady?: Promise<void>,
) {
  const prefix = 'get-them-out:remote-config:' + baseUrl;
  const cache = prefix + ':document';
  let timer: ReturnType<typeof setTimeout> | undefined;
  function snapshot(raw: unknown) {
    const id = (raw as { playerId?: unknown } | null)?.playerId;
    if (!id || id !== http.currentPlayerId || typeof id !== 'string' || http.isBlocked)
      throw Error('Config player changed');
    return { playerId: id, ...parseRemoteConfigDocument(raw) };
  }
  let doc;
  let raw: unknown;
  let fromCache = false;
  try {
    raw = await Promise.race([
      http.request('GET', '/v1/remote-config?objects=1&strings=1&mutationProtocol=1&mutationBase=' + await balanceBaseHash()),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('Config timeout')), timeoutMs);
      }),
    ]);

  } catch {
    try {
      const cached = snapshot(stored(storage, cache));
      // These rollouts require a fresh assignment on every launch.
      const freshOnly = [premiumStarterPackKey, bannerAdsKey, dailyQuestsFlag];
      raw = { ...cached, entries: cached.entries.filter(entry => !freshOnly.includes(entry.key)) };
      fromCache = true;
    } catch {
      /* A new or offline player uses game defaults. */
    }
  } finally {
    clearTimeout(timer);
  }
  if (raw) {
    const resolved = snapshot(raw);
    doc = { ...resolved, ...await verifyMutationSnapshot(resolved, fromCache) };
    if (!fromCache) keep(storage, cache, doc);
  }
  if (!doc) {
    remoteConfig.activate({ entries: [] }, '');
    return;
  }
  const report = reporter(http, storage, prefix, doc.playerId, userId, reportingReady);
  const assigned = remoteConfig.activate(doc, doc.playerId, (group) => report([group], true));
  report(assigned, false);
}
