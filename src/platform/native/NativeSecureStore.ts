import { registerPlugin } from '@capacitor/core';

interface SecureStorePlugin {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}

/** One registration shared by account credentials and protected attribution receipts. */
export const nativeSecureStore = registerPlugin<SecureStorePlugin>('RockbiteSecureStore');
