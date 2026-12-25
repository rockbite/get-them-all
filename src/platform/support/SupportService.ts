import type { PluginListenerHandle } from '@capacitor/core';
import { GameMarkerManager } from '../../game-markers/GameMarkerManager';

export interface SupportContext {
  platform: 'android' | 'ios';
  level: number;
  city: number;
  payer: boolean;
  appsFlyerId?: string;
}

export function issueConfig(playerId: string, context: SupportContext, chat: boolean) {
  const single = (value: string) => ({ type: 'singleline', value });
  return {
    cifs: {
      application: { type: 'dropdown', value: 'Get Them Out' },
      support_id: single(playerId),
      platforms: { type: 'dropdown', value: context.platform === 'ios' ? 'iOS' : 'Android' },
      ...(context.appsFlyerId ? { appsflyer_id: single(context.appsFlyerId) } : {}),
    },
    customMetadata: {
      level: String(context.level), location: String(context.city), is_payer: String(context.payer),
    },
    ...(chat ? { tags: ['rate_us'] } : {}),
  };
}

export function supportArticle(url: string) {
  return /^getthemout:\/\/support\/([1-9]\d*)\/?(?:[?#].*)?$/i.exec(url)?.[1];
}

export interface SupportPlugin {
  login(user: { userId: string; appVersion: string }): Promise<void>;
  logout(): Promise<void>;
  setLanguage(options: { language: string }): Promise<void>;
  requestUnreadCount(): Promise<void>;
  open(options: { destination: 'faq' | 'chat' | 'article'; faqId?: string; config: ReturnType<typeof issueConfig> }): Promise<void>;
  addListener(event: 'unread', callback: (data: { count: number }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'authenticationFailed', callback: () => void): Promise<PluginListenerHandle>;
}

export function emailSupport() {
  throw Error('Get Them Out support has not been configured.');
}

export class SupportService {
  private unread = 0;
  readonly markers = new GameMarkerManager([
    { id: 'support', evaluate: () => ({ count: this.unread }) },
    { id: 'settings', children: ['support'], evaluate: () => ({ count: 0 }) },
  ]);
  private active?: string;
  private requested?: string;
  private pending: Promise<void>;
  private readonly listeners: Promise<PluginListenerHandle>[];
  private disposed = false;

  constructor(private readonly plugin: SupportPlugin, private readonly version: string,
    private readonly player: () => string | undefined | null, private readonly context: () => SupportContext,
    private readonly language: () => string, private readonly fallback = emailSupport) {
    this.listeners = [
      plugin.addListener('unread', ({ count }) => {
        if (this.active && this.active === this.player()) this.setCount(count);
      }),
      plugin.addListener('authenticationFailed', () => {
        this.active = undefined;
        this.setCount(0);
      }),
    ];
    this.pending = Promise.allSettled(this.listeners).then(() => undefined);
    this.syncPlayer();
  }

  private setCount(count: number) {
    this.unread = count;
    this.markers.requestRefresh();
  }

  // The account can arrive after startup or change on recovery. Serialize native identity changes.
  syncPlayer() {
    const id = this.player() || undefined;
    if (this.disposed || this.requested === id) return;
    const previous = this.requested;
    this.requested = id;
    this.active = undefined;
    this.setCount(0);
    this.pending = this.pending.then(async () => {
      if (previous) await this.plugin.logout();
      if (!id || this.disposed || id !== this.requested) return;
      await this.plugin.login({ userId: id, appVersion: this.version });
      if (this.disposed || id !== this.requested) return;
      this.active = id;
      this.updateLanguage();
      this.refresh();
    }).catch(() => { /* Unconfigured or unavailable SDK. Taps will use email. */ });
  }

  updateLanguage() {
    if (this.active) void this.plugin.setLanguage({ language: this.language() }).catch(() => {});
  }

  refresh() {
    this.syncPlayer();
    if (this.active) void this.plugin.requestUnreadCount().catch(() => {});
  }

  async show(destination: 'faq' | 'chat' | 'article', faqId?: string) {
    this.syncPlayer();
    await this.pending;
    if (this.disposed) return;
    if (!this.active || this.active !== this.player()) return this.fallback();
    try {
      await this.plugin.open({ destination, faqId, config: issueConfig(this.active, this.context(), destination === 'chat') });
      this.setCount(0);
    } catch {
      this.fallback();
    }
  }

  dispose() {
    this.disposed = true;
    this.markers.dispose();
    for (const listener of this.listeners) void listener.then(handle => handle.remove()).catch(() => {});
  }
}
