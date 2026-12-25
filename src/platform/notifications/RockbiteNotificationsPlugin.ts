import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { FirebaseIosOptions } from './pushConfig';

/** Native side: app/native-plugins/rockbite-notifications (Android + iOS). */
export interface RockbiteNotificationsPlugin {
  /** Reports whether the native build has a default Firebase registration. */
  status(): Promise<{ firebaseConfigured: boolean }>;
  /** iOS only (Android resolves with its status): configures Firebase from public client options. */
  configureFirebase(options: FirebaseIosOptions): Promise<{ firebaseConfigured: boolean }>;
  /** iOS only: the FCM registration token once APNs registration has completed. */
  fcmToken(): Promise<{ token: string }>;
  /** Opens this app's notification settings (Android) or the app's Settings page (iOS). */
  openSettings(): Promise<void>;
  /** iOS: FCM issued or rotated the registration token. */
  addListener(eventName: 'fcmToken', listener: (event: { token: string }) => void): Promise<PluginListenerHandle>;
}

export const RockbiteNotifications = registerPlugin<RockbiteNotificationsPlugin>('RockbiteNotifications');
