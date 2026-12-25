import { isRecordedEvent } from '../analytics/GameAnalyticsState';
import type { CloudBackup } from '../accounts/PlayerBackup';
import type { RecordedAnalyticsEvent } from '../analytics/RockbiteAnalytics';
import { credentialKey } from '../lte/net/PlayerCredential';
import { playerSaveKey, SAVE_KEY } from './playerSaveScope';

export const pendingAnalyticsKey = (playerId: string) => playerSaveKey('pending-analytics:' + playerId);

function mergePending(first: RecordedAnalyticsEvent[], second: RecordedAnalyticsEvent[]) {
  const merged = new Map<string, RecordedAnalyticsEvent>();
  for (const event of [...first, ...second]) {
    if (!merged.has(event.eventClientId)) merged.set(event.eventClientId, event);
  }
  return [...merged.values()];
}

// A confirmed restore replaces the whole campaign. Park its unsent telemetry on this device
// so the originating account can resume delivery, even when the user switches accounts.
export function outgoingCampaignAnalytics(storage: Storage, restoringPlayerId: string) {
  const raw = storage.getItem(SAVE_KEY);
  if (!raw) return;
  let stored: unknown;
  try { stored = JSON.parse(raw)?.analytics?.pending; } catch { return; }
  if (!Array.isArray(stored)) return;
  const pending = stored.filter(isRecordedEvent);
  if (!pending.length) return;
  // A guest who never registered has no prior server account to return to. Keep the
  // original captured identities when resuming its telemetry after the first restore.
  const key = pendingAnalyticsKey(currentPlayerId(storage) ?? restoringPlayerId);
  return { key, value: JSON.stringify(mergePending(JSON.parse(storage.getItem(key) ?? '[]'), pending)) };
}

function currentPlayerId(storage: Storage): string | undefined {
  try { return JSON.parse(storage.getItem(credentialKey) ?? 'null')?.playerId; }
  catch { return undefined; }
}

// Capture before writing, then remove only after the campaign write succeeds. Stable IDs
// make an interrupted handover or a legacy cloud backup containing the same event replayable.
export function readParkedAnalytics(storage: Storage, pending: RecordedAnalyticsEvent[]) {
  const owner = currentPlayerId(storage);
  if (!owner) return;
  const key = pendingAnalyticsKey(owner);
  const raw = storage.getItem(key);
  if (raw) return { pending: mergePending(JSON.parse(raw), pending), key };
}

// Web Storage writes are atomic. Only a quota refusal makes telemetry optional.
export function isStorageQuotaError(error: unknown) {
  const name = (error as { name?: string } | null)?.name;
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

export function tryWriteTelemetry(storage: Storage, key: string, value: string) {
  try { storage.setItem(key, value); return true; }
  catch (error) {
    if (!isStorageQuotaError(error)) throw error;
    return false;
  }
}

// Only reached after a quota error. Gameplay, receipts and the confirmed restore journal
// stay durable. Temporarily hold telemetry in memory while the required data takes its place.
export async function withRestoreSpace(
  storage: Storage, backup: CloudBackup, outgoing: ReturnType<typeof outgoingCampaignAnalytics>,
  write: (backup: CloudBackup) => void | Promise<void>,
) {
  const targetKey = pendingAnalyticsKey(backup.playerId);
  const queues = new Map<string, string>();
  for (const key of [pendingAnalyticsKey(currentPlayerId(storage) ?? backup.playerId), targetKey]) {
    const value = storage.getItem(key);
    if (value) queues.set(key, value);
  }
  if (outgoing) queues.set(outgoing.key, outgoing.value);

  const { campaign } = backup.snapshot;
  const analytics = campaign.analytics;
  if (analytics?.pending.length) {
    queues.set(targetKey, JSON.stringify(mergePending(JSON.parse(queues.get(targetKey) ?? '[]'), analytics.pending)));
    backup = { ...backup, snapshot: { ...backup.snapshot, campaign: { ...campaign, analytics: { ...analytics, pending: [] } } } };
  }
  try {
    for (const key of queues.keys()) storage.removeItem(key);
    const raw = storage.getItem(SAVE_KEY);
    let local;
    try { local = raw && JSON.parse(raw); } catch { /* An unreadable old save can still be replaced. */ }
    if (Array.isArray(local?.analytics?.pending) && local.analytics.pending.length) {
      local.analytics.pending = [];
      storage.setItem(SAVE_KEY, JSON.stringify(local));
    }
    await write(backup);
  } finally {
    for (const [key, value] of queues) {
      if (!tryWriteTelemetry(storage, key, value)) console.warn('Local storage could not retain pending analytics during restore.');
    }
  }
}
