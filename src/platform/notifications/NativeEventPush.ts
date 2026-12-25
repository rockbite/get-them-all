import type { LteHttp } from '../../lte/net/LteHttp';
import { currentLocale } from '../../localization';
import { nextReminderRevision } from './remoteRevision';
import type { Reminder } from './reminderPlan';
import { ACCOUNT_PREFIX } from '../../shared/constants';

const scheduled = ACCOUNT_PREFIX + ':remote-event-plan';

/** Reserve only calendar announcements for FCM. Other native reminders work offline. */
export class NativeEventPush {
  private supported = false;
  private writes = Promise.resolve();
  private binding = '';
  private readonly bindingKey = ACCOUNT_PREFIX + ':sword-push-bound';

  syncDevice(token: string | null) {
    const locale = currentLocale();
    const write = this.writes.then(async () => {
      const signature = JSON.stringify([this.http.currentPlayerId, token, locale]);
      if (token ? signature === this.binding : !localStorage.getItem(this.bindingKey)) return;
      if (token) localStorage.setItem(this.bindingKey, 'true');
      await this.http.request('PUT','/v1/reminders/sword-device',{device:this.device,token,locale});
      this.binding = token ? signature : '';
      if (!token) localStorage.removeItem(this.bindingKey);
    });
    this.writes = write.catch(() => {});
    return write;
  }
  constructor(
    private http: LteHttp,
    private device: string
  ) {}
  async prepare() {
    this.supported = (await this.http.request<{ enabled: boolean }>('GET', '/v1/reminders/native')).enabled;
  }
  owns(event: Reminder, token?: string) {
    return this.supported && !!token && navigator.onLine && event.kind === 'event' && !!event.occurrence;
  }
  async replace(event?: Reminder, token?: string) {
    if (!event && !localStorage.getItem(scheduled)) return;
    const revision = nextReminderRevision();
    if (event) localStorage.setItem(scheduled, 'true');
    await this.http.request('PUT', '/v1/reminders/plan', {
      device: this.device,
      revision,
      subscription: event ? { token, locale: currentLocale() } : null,
      jobs: event ? [event] : [],
    });
    if (!event) localStorage.removeItem(scheduled);
  }
}
