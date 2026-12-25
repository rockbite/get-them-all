import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PrivacyState } from '../privacy/PrivacyGate';
import { nativePlatform } from './NativePlatform';

export const methods = ['google', 'apple', 'facebook'] as const;
export type Method = (typeof methods)[number];
export type SignInRequest =
  | { method: Method; mode: 'login' | 'link' }
  | { method: Method; mode: 'add'; expectedFirebaseUid: string };
interface IdentityBridge {
  capabilities(): Promise<unknown>;
  proof(request: SignInRequest): Promise<unknown>;
}

const pluginName = 'RockbiteFirebaseIdentity';
export function createAccountLogin(privacyState: () => Promise<PrivacyState>) {
  if (nativePlatform.isNative && Capacitor.isPluginAvailable(pluginName))
    return new AccountLogin(registerPlugin<IdentityBridge>(pluginName), privacyState);
}

function validUid(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 128;
}

export class AccountLogin {
  constructor(private bridge: IdentityBridge, private privacyState: () => Promise<PrivacyState>) {}

  async available(): Promise<Method[]> {
    // Capabilities reads baked configuration without opening a Firebase session.
    const result = await this.bridge.capabilities().catch(() => null) as { methods?: unknown } | null;
    const reported = result?.methods;
    return Array.isArray(reported) ? methods.filter(method => reported.includes(method)) : [];
  }

  async proof(request: SignInRequest, checkScope: () => Promise<void>): Promise<string> {
    if (request.mode === 'add' && !validUid(request.expectedFirebaseUid))
      throw Error('Sign in again with a method already linked to this player.');
    const checkPrivacy = async () => {
      if (!(await this.privacyState()).flowCompleted) throw Error('Account provider unavailable.');
    };
    await checkPrivacy();
    await checkScope();
    const result = await this.bridge.proof(request).catch((error: unknown) => {
      // SDK errors may contain account details. Expose only game-owned, localized messages.
      switch ((error as { code?: unknown } | null)?.code) {
        case 'AUTH_CANCELLED': throw Error('');
        case 'AUTH_CONNECTION': throw Error('Could not connect. Try again.');
        case 'AUTH_CREDENTIAL_IN_USE': throw Error('This sign-in is linked to another player.');
        case 'AUTH_RECONNECT_REQUIRED': throw Error('Sign in again with a method already linked to this player.');
        case 'AUTH_UNAVAILABLE': throw Error('Account provider unavailable.');
        default: throw Error('Sign in with your provider again.');
      }
    });
    await checkPrivacy();
    await checkScope();
    const { idToken, firebaseUid, method, operation } = (result ?? {}) as Record<string, unknown>;
    if (!validUid(firebaseUid) || (request.mode === 'add' && firebaseUid !== request.expectedFirebaseUid) ||
      method !== request.method || operation !== (request.mode === 'add' ? 'link' : 'signIn') ||
      typeof idToken !== 'string' || idToken.length > 16_384 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(idToken))
      throw Error('Sign in with your provider again.');
    return idToken;
  }
}
