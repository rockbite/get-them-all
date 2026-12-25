import { BigNumber } from '../../game-data/BigNumber';
import type { ContentRef } from './calendar';

export const EVENT_SAVE_VERSION = 1;
export interface EventAwayReport { id: string; seconds: number; rings: string; ended: boolean }
interface Final { localScore: string; acceptedScore: string }
interface Header { version: 1; playerId: string; occurrenceId: string; endsAtMs: number }
export interface SettledEventRecord extends Header {
  lifecycle: 'settled';
  final: Final;
}
type SavedRef = Pick<ContentRef, 'id' | 'version' | 'sha256'>;
export interface ActiveEventRecord extends Header {
  lifecycle: 'joined' | 'ended';
  content: { balance: SavedRef; skin: SavedRef; rewardPack: SavedRef };
  paidThroughMs: number;
  economy: { runner: { timeScale: number; paused: boolean; savedAtMs: number } };
  report?: EventAwayReport;
  score: { accepted: string; acceptedAtMs: number };
  final?: Final;
}

const stamp = (value: number) => Number.isFinite(value) && value >= 0;
const digits = (value: string) => typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value);
/** Validate without mutating the save. Only the game migrates legacy empty reports. */
export function validateEventSave(s: ActiveEventRecord | SettledEventRecord, playerId: string, occurrenceId: string) {
  const fail = () => { throw new Error('Invalid event save for ' + occurrenceId); };
  if (!s || s.version !== 1 || s.playerId !== playerId || s.occurrenceId !== occurrenceId || !stamp(s.endsAtMs)) fail();
  if (s.lifecycle !== 'joined' && (!s.final || !digits(s.final.localScore) || !digits(s.final.acceptedScore))) fail();
  if (s.lifecycle === 'settled') return;
  if (s.lifecycle !== 'ended' && s.lifecycle !== 'joined') fail();
  if (!stamp(s.paidThroughMs) || !stamp(s.score?.acceptedAtMs) || !digits(s.score?.accepted) ||
    s.economy?.runner?.timeScale !== 1 || s.economy.runner.paused !== false ||
    s.economy.runner.savedAtMs !== Math.floor(s.paidThroughMs)) fail();
  for (const ref of [s.content?.balance,s.content?.skin,s.content?.rewardPack]) {
    if (!ref?.id || !ref.sha256 || !Number.isInteger(ref.version) || ref.version < 1) fail();
  }
  if (s.report) {
    const earned = BigNumber.fromSaveString(s.report.rings).compareToNumber(0);
    if (!s.report.id || !stamp(s.report.seconds) || typeof s.report.ended !== 'boolean' || earned < 0) fail();
    if (earned === 0) return 'empty-report';
  }
}
