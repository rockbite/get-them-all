import { nativeSecureStore as secureStore } from '../native/NativeSecureStore';
import { attributionDeadline } from './AttributionDeadline';
import { Capacitor } from '@capacitor/core';
import { sha256Bytes } from '../../live-ops/Sha256';
import type { PurchaseReport } from './AttributionPort';

export interface AttributionProofVault {
  save(id: string, report: PurchaseReport): Promise<void>;
  load(id: string): Promise<PurchaseReport>;
  remove(id: string): Promise<void>;
}
export const attributionHash = (value: string): string => Array.from(sha256Bytes(new TextEncoder().encode(value)),
  byte => byte.toString(16).padStart(2, '0')).join('');

/** Raw store proofs live only in Keychain/Keystore, never in the WebView event journal. */
export function nativeAttributionProofVault(): AttributionProofVault {
  const key = (id: string) => `get-them-out.af.proof.${attributionHash(id)}`;
  const requirePlugin = () => {
    if (!Capacitor.isPluginAvailable('RockbiteSecureStore')) throw new Error('Attribution receipt storage requires RockbiteSecureStore.');
  };
  return {
    async save(id, report) { requirePlugin(); await attributionDeadline(secureStore.set({ key: key(id), value: JSON.stringify(report) })); },
    async load(id) {
      requirePlugin();
      const value = (await attributionDeadline(secureStore.get({ key: key(id) }))).value;
      if (!value) throw new Error('The protected attribution receipt is unavailable; store recovery is required.');
      return JSON.parse(value) as PurchaseReport;
    },
    async remove(id) { requirePlugin(); await attributionDeadline(secureStore.remove({ key: key(id) })); },
  };
}
