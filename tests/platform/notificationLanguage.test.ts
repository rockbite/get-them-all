import assert from 'node:assert/strict';
import test from 'node:test';
import { setLocale } from '../../src/localization';

test('foreground clears the old reminder and the next scheduled notification uses the selected language', async () => {
  // Exercise the JS-to-native request, including Android's persistent channel ID.
  const names = ['checkPermissions', 'createChannel', 'schedule', 'cancel'];
  type Notification = { id: number; channelId: string; body: string };
  const scheduled: Notification[] = [];
  const cancelled: number[] = [];
  const channels: string[] = [];
  const data = new Map([['get-them-out:reminders', 'true']]);
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (k: string, v: string) => data.set(k,v) };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.assign(globalThis, {
    androidBridge: {},
    Capacitor: {
      PluginHeaders: [{ name: 'LocalNotifications', methods: names.map(name => ({ name, rtype: 'promise' })) }],
      nativePromise: async (_plugin: string, method: string, options: { notifications: Notification[]; name: string }) => {
        if (method === 'schedule') scheduled.push(...options.notifications);
        if (method === 'cancel') cancelled.push(...options.notifications.map(item => item.id));
        if (method === 'createChannel') channels.push(options.name);
        return method === 'checkPermissions' ? { display: 'granted' } : {};
      },
    },
  });
  const { GameNotifications } = await import('../../src/platform/notifications/GameNotifications');
  const { NativeReminders } = await import('../../src/platform/notifications/NativeReminders');
  const native = new NativeReminders('android', { enabled: false, disabledReason: null, firebaseIos: null });
  const reminders = new GameNotifications(native, () => ({earningsIn: 3600000}));
  try {
    await reminders.foreground();
    await reminders.background();
    await reminders.foreground();
    await setLocale('es');
    await reminders.background();
    await reminders.foreground();
    await setLocale('hy');
    await reminders.background();
    const [first, translated, armenian] = scheduled;
    assert.equal(first.body, 'Your offline earnings are ready to collect.');
    assert.equal(translated.body, 'Ya puedes recoger tus ganancias sin conexión.');
    const hy = (await import('../../src/localization/hy/player')).default;
    assert.equal(armenian.body, hy['Your offline earnings are ready to collect.']);
    assert.notEqual(armenian.body, first.body);
    assert.equal(armenian.id, first.id);
    assert.equal(translated.id, first.id);
    assert.equal(translated.channelId, first.channelId);
    assert.ok(cancelled.includes(first.id));
    assert.deepEqual([...new Set(cancelled)].sort(), [17001, 17002, 17004, 17005, 17006, 17007]);
    assert.deepEqual(channels, ['Game reminders', 'Recordatorios del juego', 'Խաղի հիշեցումներ']);
  } finally {
    reminders.dispose();
    await setLocale('en');
  }
});
