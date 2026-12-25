import type { BackupHead, Snapshot } from './PlayerBackup';
import { playerSaveKey } from '../storage/playerSaveScope';
import { LteError } from '../lte/net/LteHttp';

export const awardClaimKey = playerSaveKey('award-claim');
export interface BackupWrite { playerId: string; revision: number; sourceRevision: number; snapshot: Snapshot }
interface ClaimWrite extends BackupWrite { requestId: string; awardIds: string[] }
interface ClaimReply extends BackupHead { requestId: string; awardIds: string[] }
type Send = (request: ClaimWrite) => Promise<ClaimReply>;
const rejected = () => new LteError(409, 'claim_rejected', 'Check this backup again.');

/** Keep the exact snapshot and box results until both the server and local base confirm the commit. */
export class AwardClaimJournal {
  constructor(private storage: Storage, private send: Send) {}
  get pending() { return this.storage.getItem(awardClaimKey) !== null; }
  async recover(playerId: string): Promise<BackupHead | undefined> {
    const raw = this.storage.getItem(awardClaimKey);
    if (!raw) return;
    const { rejected: terminal, ...request } = JSON.parse(raw) as ClaimWrite & { rejected?: boolean };
    if (request.playerId !== playerId) throw Error('Your account changed. Reopen Profile.');
    if (terminal) throw rejected();
    let response: ClaimReply;
    try { response = await this.send(request); }
    catch (error) {
      if (error instanceof LteError && (error.status === 413 ||
        ['award_expired', 'award_not_found', 'claim_changed', 'bad_request'].includes(error.code))) {
        // Keep the rejected snapshot until a confirmed restore replaces its local grant.
        // Storage exhaustion must not hide the available cloud recovery action.
        try { this.storage.setItem(awardClaimKey, JSON.stringify({ ...request, rejected: true })); }
        catch { /* The original journal remains recoverable through the same restore flow. */ }
        throw rejected();
      }
      throw error;
    }
    if (response.playerId !== playerId || response.requestId !== request.requestId ||
      !Number.isSafeInteger(response.revision) || response.revision <= request.revision ||
      JSON.stringify(response.awardIds) !== JSON.stringify(request.awardIds))
      throw Error('Could not connect. Try again.');
    return response;
  }
  async write(body: BackupWrite): Promise<BackupHead | undefined> {
    const ids = (body.snapshot.campaign as { lteAwardsApplied?: string[] }).lteAwardsApplied ?? [];
    if (!ids.length) return;
    if (this.pending) throw Error('Try again.');
    const request: ClaimWrite = { ...body, requestId: crypto.randomUUID(), awardIds: [...new Set(ids)].sort() };
    this.storage.setItem(awardClaimKey, JSON.stringify(request));
    return this.recover(body.playerId);
  }
  complete() { this.storage.removeItem(awardClaimKey); }
}
