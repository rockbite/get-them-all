import { ACCOUNT_PREFIX } from '../../shared/constants';
import { installAppLifecycle } from '../../platform/native/AppLifecycle';
import type { LteHttp } from './LteHttp';
import type { LteStorage } from './SessionVault';

export interface Restriction {
  id: string;
  scope: 'online' | 'gameplay';
  revision: number;
  reason: string;
  expiresAt: string | null;
}
interface Response {
  playerId: string;
  serverTime: string;
  restriction: Restriction | null;
}
function valid(r: Restriction) {
  return r && typeof r.id === 'string' && (r.scope === 'online' || r.scope === 'gameplay')
    && Number.isInteger(r.revision) && typeof r.reason === 'string'
    && (r.expiresAt === null || Number.isFinite(Date.parse(r.expiresAt)));
}

/** A local deadline only schedules a check. Only the authenticated server can release a ban. */
export class Restrictions {
  private deadline = Infinity;
  private pending?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private again = false;
  private player: string | null;
  current?: Restriction;
  onChange?: () => void;

  constructor(private http: LteHttp, private storage: LteStorage) {
    this.player = http.currentPlayerId;
    if (this.player) {
      try {
        const saved = JSON.parse(storage.getItem(this.key(this.player)) ?? 'null');
        if (valid(saved?.restriction)) {
          this.current = saved.restriction;
          http.setRestriction(true);
          this.deadline = saved.restriction.expiresAt ? performance.now() + saved.remaining - Math.max(0,Date.now()-saved.at) : Infinity;
        }
      } catch { /* Refresh a damaged cache online. */ }
    }
    http.onBlocked = this.refresh;
  }

  private key(id: string) { return ACCOUNT_PREFIX + ':restriction:' + id; }
  get seconds() { return Math.max(0,Math.ceil((this.deadline - performance.now())/1000)); }
  start(signal: AbortSignal) {
    signal.addEventListener('abort', () => {
      this.stopped = true;
      clearTimeout(this.timer);
      this.http.onBlocked = undefined;
    });
    window.addEventListener('online', this.refresh, {signal});
    installAppLifecycle({foreground:this.refresh,background() {}},signal);
    this.refresh();
  }
  readonly refresh = () => {
    if (this.stopped) return;
    if (this.pending) { this.again = true; return; }
    clearTimeout(this.timer);
    this.pending = this.check().catch(() => {}).finally(() => {
      this.pending = undefined;
      if (this.again) { this.again = false; this.refresh(); return; }
      const delay = this.current || this.http.isBlocked ? 15000 : 60000;
      if (!this.stopped) this.timer = setTimeout(this.refresh, Math.min(delay,this.seconds*1000 || delay));
    });
  };
  private async check() {
    const response = await this.http.account<Response>('GET','/restriction');
    if (this.stopped || !response || response.playerId !== this.http.currentPlayerId ||
      !Number.isFinite(Date.parse(response.serverTime))) return;
    const r = response.restriction;
    if (r !== null && !valid(r)) return;
    const changed = this.player !== response.playerId || this.current?.id !== r?.id ||
      this.current?.revision !== r?.revision || this.http.isBlocked !== !!r;
    this.player = response.playerId;
    const remaining = r?.expiresAt ? Date.parse(r.expiresAt) - Date.parse(response.serverTime) : Infinity;
    this.deadline = performance.now() + remaining;
    this.current = r ?? undefined;
    this.http.setRestriction(!!r);
    try {
      const key = this.key(response.playerId);
      if (r) this.storage.setItem(key,JSON.stringify({ restriction:r,remaining,at:Date.now() }));
      else this.storage.removeItem(key);
    } finally {
      if (changed) this.onChange?.();
    }
  }
}
