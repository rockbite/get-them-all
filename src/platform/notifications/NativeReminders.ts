import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import type { PluginListenerHandle } from '@capacitor/core';
import { RockbiteNotifications } from './RockbiteNotificationsPlugin';
import type { NativeEventPush } from './NativeEventPush';
import type { PushConfig } from './pushConfig';
import { onLocaleChange, t } from '../../localization';
import { reminders, type Reminder } from './reminderPlan';

const channel = 'return_reminders';

export class NativeReminders {
  private readonly handles: Promise<PluginListenerHandle>[] = [];
  private token?: string;
  private stopLocale?: () => void;
  private syncDevice() {
    if (this.enabled && this.token) void this.events?.syncDevice(this.token).catch(() => {});
  }
  revokeDevice() { return this.events?.syncDevice(null) ?? Promise.resolve(); }
  private tokenListeners = new Set<(token: string | null) => void>();
  private disposed = false;
  constructor(
    private readonly platform: 'android' | 'ios',
    private readonly push: PushConfig,
    private events?: NativeEventPush
  ) {}
  readonly available = true;
  private enabled = false;
  onToken(listener: (token: string | null) => void) {
    this.tokenListeners.add(listener);
    if (this.token) listener(this.token);
    return () => this.tokenListeners.delete(listener);
  }
  private publish(token: string | null) {
    if (this.disposed || (token && !this.enabled) || token === this.token) return;
    this.token = token ?? undefined;
    this.syncDevice();
    for (const listener of this.tokenListeners) listener(token);
  }
  async start(open: (source: string, occurrence?:string) => void) {
    this.stopLocale = onLocaleChange(() => this.syncDevice());
    this.handles.push(
      LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
        const kind = Object.entries(reminders).find(([, item]) => item.id === e.notification.id)?.[0];
        if (kind) open(kind);
      })
    );
    if (this.push.enabled) {
      this.handles.push(
        PushNotifications.addListener('pushNotificationActionPerformed', (e) => {
          const data=e.notification.data;
          if (data?.reminder === 'sword' && typeof data.occurrence==='string' && /^occ-\d{4,}$/.test(data.occurrence))
            open('sword',data.occurrence);
          else open(data?.reminder === 'event' ? 'event' : 'push');
        })
      );
      if (this.platform === 'ios')
        this.handles.push(
          RockbiteNotifications.addListener('fcmToken', (e) => this.publish(e.token)),
          PushNotifications.addListener('registration', () => {
            if (!this.enabled || this.disposed || !this.push.firebaseIos) return;
            void RockbiteNotifications.fcmToken()
              .then((e) => this.publish(e.token))
              .catch(() => {});
          })
        );
      else this.handles.push(PushNotifications.addListener('registration', (e) => this.publish(e.value)));
    }
    await Promise.all(this.handles);
  }
  async register() {
    this.enabled = true;
    if (!this.push.enabled) return;
    this.syncDevice();
    if (this.platform === 'android') await LocalNotifications.createChannel({ id:channel, name:t('Game reminders'), importance:3 });
    await Promise.all([this.registerRemote(), this.events?.prepare()]).catch((error) =>
      console.warn('Remote notification registration unavailable.', error)
    );
  }
  private async registerRemote() {
    const status =
      this.platform === 'android'
        ? await RockbiteNotifications.status()
        : this.push.firebaseIos
          ? await RockbiteNotifications.configureFirebase(this.push.firebaseIos)
          : undefined;
    if (
      status?.firebaseConfigured &&
      this.enabled &&
      (await PushNotifications.checkPermissions()).receive === 'granted'
    )
      await PushNotifications.register();
  }

  async permission() {
    return (await LocalNotifications.checkPermissions()).display;
  }

  async request() {
    if ((await this.permission()) === 'denied') {
      await RockbiteNotifications.openSettings();
      return 'settings' as const;
    }
    return (await LocalNotifications.requestPermissions()).display === 'granted';
  }

  async disable() {
    this.enabled = false;
    this.publish(null);
    if (this.push.enabled) await PushNotifications.unregister().catch(() => {});
    await this.revokeDevice();
  }

  async replace(plan: Reminder[]) {
    await LocalNotifications.cancel({
      notifications: [{ id: 17001 }, ...Object.values(reminders).map(({ id }) => ({ id }))],
    });
    if (!plan.length || (await this.permission()) !== 'granted') {
      await this.events?.replace();
      return;
    }
    if (this.platform === 'android')
      await LocalNotifications.createChannel({ id: channel, name: t('Game reminders'), importance: 3 });
    const remote = plan.find((item) => this.events?.owns(item, this.token));
    const local = plan.filter((item) => item !== remote);
    const schedule = local.length
      ? LocalNotifications.schedule({
          notifications: local.map(({ kind, at }) => ({
            id: reminders[kind].id,
            channelId: channel,
            title: 'Get Them Out',
            body: t(reminders[kind].body),
            isExactNotification: false,
            schedule: { at: new Date(at) },
            extra: { kind },
          })),
        })
      : undefined;
    await Promise.all([schedule, this.events?.replace(remote, this.token)]);
  }
  dispose() {
    this.disposed = true;
    this.tokenListeners.clear();
    this.stopLocale?.();
    for (const handle of this.handles) void handle.then((h) => h.remove()).catch(() => {});
  }
}
