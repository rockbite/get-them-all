import type { LteHttp } from '../../lte/net/LteHttp';
import { nextReminderRevision } from './remoteRevision';
import { t } from '../../localization';
import { reminders, type Reminder } from './reminderPlan';

const cacheName = 'get-them-out-reminders';
const statePath = '/reminder-state';
const keyStorage = cacheName + ':public-key';

export class WebReminders {
  private registration?: ServiceWorkerRegistration;
  private publicKey?: string;
  private preparing?: Promise<void>;
  private subscription?: PushSubscription;
  private readonly abort = new AbortController();
  constructor(
    private http: LteHttp,
    private device: string
  ) {}
  get available() {
    return !!this.publicKey && !!this.registration;
  }
  async start(open: (kind: string) => void) {
    const url = new URL(location.href);
    const entry = url.searchParams.get('reminder');
    if (entry && Object.hasOwn(reminders, entry)) {
      open(entry);
      url.searchParams.delete('reminder');
      history.replaceState(history.state, '', url);
    }
    navigator.serviceWorker.addEventListener(
      'message',
      (event) => {
        if (event.source === this.registration?.active && Object.hasOwn(reminders, event.data?.reminder))
          open(event.data.reminder);
      },
      { signal: this.abort.signal }
    );
    const retry = () => {
      if (!document.hidden && !this.available) void this.prepare().catch(() => {});
    };
    window.addEventListener('online', retry, { signal: this.abort.signal });
    document.addEventListener('visibilitychange', retry, { signal: this.abort.signal });
    await this.prepare();
  }
  private prepare() {
    if (this.available) return Promise.resolve();
    return (this.preparing ??= Promise.all([
      navigator.serviceWorker
        .register('/reminders-sw.js')
        .catch(async (error) => {
          if (!(await navigator.serviceWorker.getRegistration('/'))) throw error;
        })
        .then(() => navigator.serviceWorker.ready),
      this.http.request<{ key: string }>('GET', '/v1/reminders/key').catch((error) => {
        const key = localStorage.getItem(keyStorage);
        if (!key) throw error;
        return { key };
      }),
    ])
      .then(([registration, { key }]) => {
        this.registration = registration;
        this.publicKey = key;
        localStorage.setItem(keyStorage, key);
      })
      .finally(() => {
        this.preparing = undefined;
      }));
  }
  async permission() {
    await this.prepare();
    return Notification.permission;
  }
  async request() {
    if (Notification.permission === 'denied') throw Error(t('Allow notifications in your device settings.'));
    return (await Notification.requestPermission()) === 'granted';
  }
  async register() {
    if (!this.registration || Notification.permission !== 'granted') return;
    this.subscription =
      (await this.registration.pushManager.getSubscription()) ??
      (await this.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: this.publicKey,
      }));
  }
  async disable() {
    const subscription = this.subscription ?? (await this.registration?.pushManager.getSubscription());
    await subscription?.unsubscribe();
    this.subscription = undefined;
  }
  async replace(plan: Reminder[]) {
    if (!this.available) return;
    const revision = nextReminderRevision();
    const bodies = Object.fromEntries(plan.map(({ kind }) => [kind, t(reminders[kind].body)]));
    const local = caches
      .open(cacheName)
      .then((cache) => cache.put(statePath, new Response(JSON.stringify({ revision, bodies }))));
    if (!plan.length)
      void this.registration
        ?.getNotifications()
        .then((items) => {
          for (const item of items) if (item.tag.startsWith('reminder-')) item.close();
        })
        .catch(() => {});
    await Promise.all([
      local,
      this.http.request('PUT', '/v1/reminders/plan', {
        device: this.device,
        revision,
        subscription: plan.length ? this.subscription?.toJSON() : null,
        jobs: plan,
      }),
    ]);
  }
  dispose() {
    this.abort.abort();
  }
}

export function supportsWebReminders() {
  return (
    window.isSecureContext &&
    window.top === window &&
    'Notification' in window &&
    'PushManager' in window &&
    'serviceWorker' in navigator &&
    'caches' in window
  );
}
