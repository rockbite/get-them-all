import { PACKAGE_ID } from '../../shared/constants';
import { checkRange, rangeHeader, type ByteRange } from '../content/PackageFiles';
import { CapacitorHttp } from '@capacitor/core';
import { nativePlatform } from '../../platform/native/NativePlatform';
import { PlayerCredential, type Credential, type LteStorage } from './PlayerCredential';
import type { SessionVault } from './SessionVault';
export class LteError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly serverTime: string | null = null,
    readonly retryAfter: number | null = null
  ) {
    super(message);
  }
}
export class LteHttp {
  private credentials: PlayerCredential;
  private analyticsEnv?: string;
  setAnalyticsEnvironment(env?: string) { this.analyticsEnv = env; }
  private deletionHandler?: (playerId: string) => void;
  set onAccountDeleted(handler: ((playerId: string) => void) | undefined) {
    this.deletionHandler = handler;
    // A launch check can finish before PlayerAccount is installed.
    if (this.deleted && this.currentPlayerId) handler?.(this.currentPlayerId);
  }
  private blocked = false;
  private deleted = false;
  onBlocked?: () => void;
  setRestriction(blocked: boolean) { if (!this.deleted) this.blocked = blocked; }
  private replaced = false;
  private listeners = new Set<() => void>();
  constructor(
    private baseUrl: string,
    private readonly installationId: string,
    private clientVersion: string,
    storage: LteStorage = localStorage,
    private transport?: typeof fetch,
    vault?: SessionVault,
  ) {
    this.credentials = new PlayerCredential(storage, () =>
      this.send('POST', '/v1/players', { installationId }, null, false), vault
    );
  }
  get currentPlayerId() {
    return this.credentials.playerId;
  }
  captureAccountScope() { return this.credentials.captureScope(); }
  get isBlocked() {
    return this.blocked;
  }
  onRejection(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  request<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    return this.authorized(method, path, body, false) as Promise<T>;
  }
  storeMinimums() {
    return this.send('GET', '/v1/store-minimums', undefined, null, false);
  }
  accountProviders(): Promise<{ availableMethods: string[] }> {
    return this.send('GET', '/v1/account/providers', undefined, null, false) as Promise<{ availableMethods: string[] }>;
  }
  recoverChallenge(body: { method: string; token: string }): Promise<{ challengeId: string }> {
    return this.send('POST', '/v1/account/recover-challenge', body, null, false) as Promise<{ challengeId: string }>;
  }
  recoverAccount<T>(body: unknown): Promise<T> {
    return this.send('POST','/v1/account/recover',body,null,false) as Promise<T>;
  }
  // Account requests must never replay a mutation under a replacement guest identity.
  async account<T>(method: string, path: string, body?: unknown, credential?: Credential): Promise<T> {
    if (this.blocked && !this.deleted && path !== '/restriction')
      throw new LteError(403, 'player_blocked', 'Player access is blocked.');
    return await this.send(method, '/v1/account' + path, body, credential ?? await this.credentials.ensure(), false) as T;
  }
  bytes(path: string, range?: ByteRange): Promise<Uint8Array> {
    return this.authorized('GET', path, undefined, true, range) as Promise<Uint8Array>;
  }
  private async authorized(method: string, path: string, body: unknown, binary: boolean, range?: ByteRange): Promise<unknown> {
    if (this.deleted) throw new LteError(410, 'account_deleted', 'This account was deleted.');
    if (this.blocked && !/^\/v1\/legacy-ad-tickets(?:\/|$)/.test(path)) throw new LteError(403, 'player_blocked', 'Player access is blocked.');
    const credential = await this.credentials.ensure();
    try {
      return await this.send(method, path, body, credential, binary, range);
    } catch (err) {
      if (err instanceof LteError && err.status === 401 && !this.blocked && !this.credentials.protected) {
        if (this.currentPlayerId === credential.playerId) {
          if (this.replaced) throw err;
          this.replaced = true;
          this.credentials.clear();
        }
        return this.send(method, path, body, await this.credentials.ensure(), binary, range);
      }
      throw err;
    }
  }
  private async send(method: string, path: string, body: unknown, cred: Credential | null, binary: boolean, range?: ByteRange) {
    if (!this.baseUrl) throw Error('LTE is disabled');
    if (!path.startsWith('/v1/')) throw Error('Invalid LTE path');
    const headers: Record<string, string> = {
      'x-client-version': this.clientVersion,
      'x-game-client-id': PACKAGE_ID,
      'x-client-platform': nativePlatform.platform,
    };
    // Capacitor parses application/json before honoring arraybuffer on Android.
    if (binary) headers.accept = 'application/octet-stream';
    if (range) headers.range = rangeHeader(range);
    if (cred) headers.authorization = 'Bearer ' + cred.playerId + '.' + cred.secret;
    // The server validates the installation against the authenticated player. Keep the
    // transport metadata outside the saved award request and its idempotency hash.
    if (this.analyticsEnv && cred && (
      (method === 'POST' && (path === '/v1/account/award-claims' || /^\/v1\/occurrences\/[^/]+\/join$/.test(path))) ||
      (method === 'PUT' && /^\/v1\/occurrences\/[^/]+\/score$/.test(path))
    )) {
      body = { ...body as object, lteAnalyticsId: this.installationId, lteAnalyticsEnv: this.analyticsEnv };
    }
    if (body !== undefined) headers['content-type'] = 'application/json';
    const url = this.baseUrl + path;
    let status: number,
      data: unknown,
      retry: number | null = null;
    if (nativePlatform.isNative && !this.transport) {
      const response = await CapacitorHttp.request({
        url,
        method,
        headers,
        data: body,
        connectTimeout: 10000,
        readTimeout: 10000,
        responseType: binary ? 'arraybuffer' : 'json',
      });
      status = response.status;
      checkRange(status, new Headers(response.headers).get('content-range'), range);
      data = response.data;
      retry = Number(response.headers['Retry-After'] ?? response.headers['retry-after']) || null;
      if (binary && status >= 200 && status < 300)
        return Uint8Array.from(atob(response.data), (c) => c.charCodeAt(0));
    } else {
      const response = await (this.transport ?? fetch)(url, {
        method,
        headers,
        credentials: 'omit',
        keepalive: path === '/v1/reminders/plan',
        cache: binary ? 'no-store' : 'default',
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      status = response.status;
      checkRange(status, response.headers.get('content-range'), range);
      retry = Number(response.headers.get('Retry-After')) || null;
      if (binary && response.ok) return new Uint8Array(await response.arrayBuffer());
      const text = await response.text();
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
    }
    if (status >= 200 && status < 300) return data;
    const error = (data as { error?: { code: string; message: string; serverTime: string } } | null)?.error;
    const code = error?.code ?? 'unavailable';
    if (code === 'account_deleted' && cred && cred.playerId === this.currentPlayerId) { this.deleted = true; this.blocked = true; this.deletionHandler?.(cred.playerId); }
    if (code === 'player_blocked' && cred?.playerId === this.currentPlayerId && !this.blocked) {
      this.blocked = true;
      this.onBlocked?.();
    }
    if (
      [
        'occurrence_closed',
        'occurrence_not_started',
        'occurrence_cancelled',
        'occurrence_not_found',
      ].includes(code)
    )
      for (const fn of this.listeners) fn();
    throw new LteError(
      status,
      code,
      error?.message ?? 'LTE request failed.',
      error?.serverTime ?? null,
      retry
    );
  }
}
