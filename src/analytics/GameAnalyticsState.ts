import type { RecordedAnalyticsEvent } from './RockbiteAnalytics';
import { accessibleFeatures, type TutorialStep } from './GameAnalyticsRegistry';
import { analyticsLevel } from './GameContext';
import type { LevelRun } from '../game/economy/LevelRun';
import type { PlayerData } from '../storage/PlayerSave';

export interface TutorialReceipt { step: number; started: boolean; complete: boolean }
export interface GameAnalyticsState {
  version: 1;
  trackingStarted: boolean;
  features: string[];
  tutorial: Partial<Record<TutorialStep, TutorialReceipt>>;
  nextTutorialStep: number;
  /** Only new campaign saves have a fully observable opening funnel. */
  campaignFunnel?: true;
  pendingLevelStart?: true;
  highestLevel: number;
  /** Starts per puzzle, including interrupted attempts. Their sum is the campaign's run number. */
  puzzleAttempts?: Record<string, number>;
  pending: RecordedAnalyticsEvent[];
}

export function isRecordedEvent(value: unknown): value is RecordedAnalyticsEvent {
  const event = value as Partial<RecordedAnalyticsEvent> | null;
  return typeof event?.eventClientId === 'string' && typeof event.name === 'string' &&
    Number.isFinite(event.time) && !!event.params && typeof event.params === 'object';
}

type Progress = Pick<PlayerData, 'levelIndex' | 'location' | 'crankHintDone' | 'levelAdmitted'>;

/** `existing` is false for a new game, which reports its first steps as they happen. */
export function readGameAnalytics(value: unknown, data: Progress, run: LevelRun, existing: boolean): GameAnalyticsState {
  if (value !== undefined) {
    const state = value as GameAnalyticsState;
    if (!state || state.version !== 1 || !Array.isArray(state.features) || !state.features.every(id => typeof id === 'string') ||
      !state.tutorial || !Number.isSafeInteger(state.nextTutorialStep) || state.nextTutorialStep < 1 ||
      !Number.isSafeInteger(state.highestLevel) || state.highestLevel < 1 || !Array.isArray(state.pending) ||
      !state.pending.every(isRecordedEvent))
      throw new Error('Gameplay analytics receipts are unreadable; original save retained.');
    for (const step of Object.values(state.tutorial)) if (!step || !Number.isSafeInteger(step.step) || step.step < 1 ||
      typeof step.started !== 'boolean' || typeof step.complete !== 'boolean')
      throw new Error('Tutorial analytics receipts are unreadable; original save retained.');
    const attempts = state.puzzleAttempts;
    if (attempts !== undefined && (!attempts || typeof attempts !== 'object' || Array.isArray(attempts) ||
      Object.entries(attempts).some(([id, count]) => !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(count) || count < 1)))
      throw new Error('Puzzle analytics counters are unreadable; original save retained.');
    // A disabled integration can create a save and then accumulate progress before its first bind.
    if (!state.trackingStarted) {
      // Boot reads the save to recover transfers before GameSession reads it again.
      // Keep a fresh entry eligible across these reads until gameplay has actually advanced.
      const untouched = state.campaignFunnel && !data.location && !data.levelIndex && !data.levelAdmitted &&
        !data.crankHintDone && run.stationLevels[0] === 1 && run.door.gear === 0;
      return { ...baseline(data, run, !untouched), pending: state.pending };
    }
    // Old receipts counted only the seven layouts. Resume at the saved absolute level without replaying history.
    state.highestLevel = Math.max(state.highestLevel, analyticsLevel(data));
    return state;
  }
  return baseline(data, run, existing);
}

function baseline(data: Progress, run: LevelRun, existing: boolean): GameAnalyticsState {
  const state: GameAnalyticsState = { version: 1, trackingStarted: false, features: accessibleFeatures(run), tutorial: {},
    ...(existing ? {} : { campaignFunnel: true, pendingLevelStart: true }),
    nextTutorialStep: 1, highestLevel: analyticsLevel(data), pending: [] };
  // Existing players silently retain the active/completed first-experience step; no historical events.
  if (existing) state.tutorial.turn_wheel = { step: state.nextTutorialStep++, started: true, complete: data.crankHintDone };
  return state;
}
