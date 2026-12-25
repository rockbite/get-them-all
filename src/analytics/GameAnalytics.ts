import type { AnalyticsEvents } from './AnalyticsEvents';
import type { AnalyticsParams } from './RockbiteAnalytics';
import { accessibleFeatures, stationProgress, tutorialSteps, type TutorialStep } from './GameAnalyticsRegistry';
import { analyticsLevel, analyticsLevelName } from './GameContext';
import type { LevelRun } from '../game/economy/LevelRun';
import type { PlayerData } from '../storage/PlayerSave';
import { PuzzleAnalytics } from './PuzzleAnalytics';
import { captureGemMovement, type GemMovement } from './GemAnalytics';
import { withOriginMode } from './GameModeContext';

/** Gameplay-owned receipts are saved with the outcome before transport can acknowledge them. */
export class GameAnalytics {
  private events?: AnalyticsEvents;
  constructor(private readonly data: PlayerData) {}
  bind(events: AnalyticsEvents) {
    this.events = events;
    this.data.analytics.trackingStarted = true;
  }
  gems(trans_type: GemMovement['trans_type'], origin_type: GemMovement['origin_type'],
    origin: string, amount: GemMovement['amount'], context?: AnalyticsParams) {
    if (!this.events) return;
    try {
      const event = captureGemMovement(this.events, { trans_type, origin_type, origin, amount }, context, this.data.gems);
      if (event) this.data.analytics.pending.push(event);
    } catch (error) {
      console.warn('Could not record gem movement.', error);
    }
  }
  puzzleOffer(puzzleId: number, completedLevel: number, save: () => void) {
    if (this.events) return new PuzzleAnalytics(this.events, this.data.analytics, save, puzzleId, completedLevel);
  }
  record(name: string, params: AnalyticsParams, id?: string, origin?: AnalyticsParams) {
    if (!this.events) return;
    const event = this.events.capture(name, params, id);
    // Recovery belongs to the originating request; wallet, payer state and time describe the accepted grant.
    const { rings: _rings, balance: _balance, time: _time, local_time: _localTime, is_payer: _payer, ...source } = origin ?? {};
    this.data.analytics.pending.push(origin ? { ...event, params: { ...withOriginMode(event.params, origin), ...source, ...params } } : event);
  }
  tutorial(action: 'start' | 'complete', name: TutorialStep, params?: AnalyticsParams) {
    if (!this.events) return false;
    const state = this.data.analytics;
    if (name !== 'turn_wheel' && (!state.campaignFunnel || this.data.levelIndex !== 0 || this.data.location !== 0)) return false;
    const receipt = state.tutorial[name] ?? { step: tutorialSteps[name], started: false, complete: false };
    if (receipt.complete || (action === 'start' && receipt.started)) return false;
    state.tutorial[name] = { ...receipt, started: receipt.started || action === 'start', complete: action === 'complete' };
    state.nextTutorialStep = Math.max(state.nextTutorialStep, receipt.step + 1);
    this.record('tutorial', { action, step: receipt.step, step_name: name, ...params });
    return true;
  }
  /** Records what the run newly offers. True when something was recorded, which then needs saving. */
  features(run: LevelRun) {
    if (!this.events) return false;
    const known = this.data.analytics.features;
    let recorded = false;
    for (const feature_id of accessibleFeatures(run)) if (!known.includes(feature_id)) {
      known.push(feature_id);
      this.record('feature_unlock', { feature_id });
      recorded = true;
    }
    return recorded;
  }
  startLevel(run: LevelRun) {
    if (!this.events || !this.data.analytics.pendingLevelStart) return false;
    this.record('level_start', { ...stationProgress(run.stationLevels, run.def.maxStationLevel), venue_id: run.def.id,
      ...(this.data.location === 0 && this.data.levelIndex <= 2 && {
        early_wheel_profile: this.data.earlyGameEnabled ? 'combined' : this.data.earlyV9Wheel ? 'v9' : 'current',
      }) });
    delete this.data.analytics.pendingLevelStart;
    return true;
  }
  /** Records the save's level the first time the player reaches it. */
  level() {
    const level = analyticsLevel(this.data);
    if (!this.events || level <= this.data.analytics.highestLevel) return;
    this.data.analytics.highestLevel = level;
    this.data.analytics.pendingLevelStart = true;
    this.record('level', { level, level_name: analyticsLevelName(level) });
  }
  /** Called only after the containing player save was committed. Delivery itself is durable/deduplicated. */
  deliverSaved() {
    const pending = this.data.analytics.pending;
    if (!this.events || !pending.length) return false;
    let accepted = 0;
    while (accepted < pending.length && this.events.deliver(pending[accepted])) accepted++;
    if (!accepted) return false;
    pending.splice(0, accepted);
    return true;
  }
}
