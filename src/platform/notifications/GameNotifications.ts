import { STORAGE_PREFIX } from '../../shared/constants';
import { reminderPlan, type Reminder, type ReminderState } from './reminderPlan';

export interface ReminderDelivery {
  readonly available: boolean;
  permission(): Promise<string>;
  request(): Promise<boolean | 'settings'>;
  start(open: (kind: string, occurrence?:string) => void): Promise<void>;
  register(): Promise<void>;
  revokeDevice?(): Promise<void>;
  disable(): Promise<void>;
  replace(plan: Reminder[]): Promise<void>;
  dispose(): void;
}

const preference = STORAGE_PREFIX + ':reminders'; // Existing installs already use this key.
const history = preference + ':schedule';
const offered = preference + ':offered';

export class GameNotifications {
  private allowed = false;
  private tail = Promise.resolve();
  private disposed = false;
  private lastDelivery = 0;
  private pending: Reminder[] = [];
  constructor(
    private delivery: ReminderDelivery,
    private snapshot: () => ReminderState,
    private storage: Storage = localStorage
  ) {
    try {
      const saved = JSON.parse(storage.getItem(history) ?? 'null');
      this.lastDelivery = Number(saved?.lastDelivery) || 0;
      if (Array.isArray(saved?.pending))
        this.pending = saved.pending.filter(
          (item: Reminder | null) => item && Number.isFinite(item.at) && Number.isFinite(item.expires)
        );
    } catch {
      /* A legacy install has no scheduler history. */
    }
  }
  get available() {
    return this.delivery.available;
  }
  get enabled() {
    return this.available && this.allowed && this.storage.getItem(preference) === 'true';
  }
  takeFirstOffer() {
    if (!this.available || this.storage.getItem(preference) !== null || this.storage.getItem(offered))
      return false;
    this.storage.setItem(offered, 'true');
    return true;
  }
  start(open: (kind: string, occurrence?:string) => void) {
    return this.delivery.start(open);
  }
  toggle() {
    if (!this.available) return Promise.resolve();
    this.storage.setItem(offered, 'true');
    if (!this.enabled) {
      // Browser permission must start inside the original tap, before an await.
      const request = this.delivery.request();
      return this.enqueue(async () => {
        const outcome = await request;
        if (outcome === 'settings') {
          this.storage.setItem(preference, 'settings');
          return;
        }
        this.allowed = outcome;
        if (this.allowed) {
          await this.delivery.register();
          this.storage.setItem(preference, 'true');
        }
      });
    }
    this.storage.setItem(preference, 'false');
    return this.enqueue(async () => {
      try {
        await this.clear();
      } finally {
        await this.delivery.disable();
      }
    });
  }
  foreground() {
    return this.enqueue(async () => {
      if (this.storage.getItem(preference) === null && !this.pending.length) return;
      this.allowed = (await this.delivery.permission()) === 'granted';
      if (this.allowed && this.storage.getItem(preference) === 'settings')
        this.storage.setItem(preference, 'true');
      try {
        await this.clear();
      } finally {
        if (this.enabled) await this.delivery.register();
        else await this.delivery.revokeDevice?.();
      }
    });
  }
  background() {
    if (this.storage.getItem(preference) !== 'true') return Promise.resolve();
    const now = Date.now(),
      state = this.snapshot();
    return this.enqueue(async () => {
      if (!this.enabled) return;
      const plan = reminderPlan(now, state, this.lastDelivery);
      await this.delivery.replace(plan);
      this.pending = plan;
      this.save();
    });
  }
  private async clear() {
    const now = Date.now();
    for (const item of this.pending)
      if (item.at <= now && item.expires > item.at) this.lastDelivery = Math.max(this.lastDelivery, item.at);
    await this.delivery.replace([]);
    this.pending = [];
    this.save();
  }
  private save() {
    this.storage.setItem(history, JSON.stringify({ lastDelivery: this.lastDelivery, pending: this.pending }));
  }
  private enqueue(work: () => Promise<void>) {
    const result = this.tail.then(() => {
      if (!this.disposed) return work();
    });
    this.tail = result.catch(() => {});
    return result;
  }
  dispose() {
    this.disposed = true;
    this.delivery.dispose();
  }
}
