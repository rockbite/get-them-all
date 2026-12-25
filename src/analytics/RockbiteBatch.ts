/** Only the JSON POST surface used by the analytics token and batch endpoints. */
export type AnalyticsFetch = (url: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'ok' | 'json'>>;

export type AnalyticsValue = string | number | boolean | null;
export type AnalyticsParams = Readonly<Record<string, AnalyticsValue>>;

export interface RecordedAnalyticsEvent {
  readonly eventClientId: string;
  readonly name: string;
  readonly params: AnalyticsParams;
  readonly time: number;
  readonly env?: string;
}

// Both the installation queue and the backend outbox use the same wire format and acknowledgement rules.
export async function requestRockbiteToken(http: AnalyticsFetch, baseUrl: string, clientSecret: string,
  userId: string, keepalive = false): Promise<string> {
  const response = await http(`${baseUrl}/token`, {
    method: 'POST', signal: AbortSignal.timeout(15_000), keepalive,
    headers: { 'content-type': 'application/json', 'x-client-secret': clientSecret },
    body: JSON.stringify({ userId }),
  });
  if (!response.ok) throw new Error(`Rockbite analytics token request failed with ${response.status}.`);
  const payload = await response.json() as { token?: unknown };
  if (typeof payload.token !== 'string' || !payload.token.trim()) throw new Error('Rockbite analytics token response has no token.');
  return payload.token;
}

export class RockbiteBatchError extends Error {
  constructor(readonly status: number) { super(`Rockbite analytics batch failed with ${status}.`); }
}

export async function sendRockbiteBatch(http: AnalyticsFetch, baseUrl: string, token: string, appId: string,
  env: string, batch: readonly RecordedAnalyticsEvent[], batchSendTime: number, keepalive = false): Promise<Set<string>> {
  const response = await http(`${baseUrl}/logEventsBatch`, {
    method: 'POST', signal: AbortSignal.timeout(15_000), keepalive,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      events: batch.map(({ eventClientId, name, params, time }) => ({ eventClientId, name, params, time })),
      batchSendTime, env, appId,
    }),
  });
  if (!response.ok) throw new RockbiteBatchError(response.status);
  const failed = failedEventIds(await response.json());
  for (const id of failed) {
    if (!batch.some(event => event.eventClientId === id)) throw new Error('Analytics acknowledgement contains unknown event identities.');
  }
  return failed;
}

function failedEventIds(response: { failedEvents?: unknown }): Set<string> {
  if (!response || !Array.isArray(response.failedEvents) || !response.failedEvents.every(id => typeof id === 'string'))
    throw new Error('Analytics acknowledgement is malformed; the batch remains queued.');
  return new Set(response.failedEvents);
}
