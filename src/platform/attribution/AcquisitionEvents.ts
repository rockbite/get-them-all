import { STORAGE_PREFIX } from '../../shared/constants';
import type { AttributionPort } from './AttributionPort';
import { PROG_LEVEL_THRESHOLDS, RV_COUNT_THRESHOLDS } from './uaThresholds';

interface AcquisitionState {
  count: number; last: string; level: number; tutorial: boolean;
  tutorialInitialized: boolean; tutorialSteps: Record<string, number>;
  tutorialFinishInitialized: boolean; tutorialPending: Record<string, number>;
  tutorialFinishPending?: { step: number; step_name: string };
}

/** The same provider event names and thresholds used by Repopulation. The native reward journal
 * allows only one outstanding grant, so the last counted reward is sufficient for recovery. */
export class AcquisitionEvents {
  private readonly key: string;
  constructor(userId: string, private readonly port: AttributionPort, private readonly storage: Storage) {
    this.key = STORAGE_PREFIX + ':ua:' + userId;
  }
  private state(): AcquisitionState {
    return { count: 0, last: '', level: 0, tutorial: false, tutorialInitialized: false, tutorialSteps: {},
      tutorialFinishInitialized: false, tutorialPending: {},
      ...JSON.parse(this.storage.getItem(this.key) || '{}') };
  }
  get hasRewardedGrant() { return this.state().count > 0; }
  rewardedViewed(id: string, placement: string): boolean {
    return this.port.enqueueEvent?.('rv_finish:' + id, 'rv_finish', { placement, placement_type: 'rewarded' }) !== false;
  }
  reward(id: string, placement: string) {
    const state = this.state();
    if (state.last === id) return true;
    const count = state.count + 1;
    if (!this.rewardedViewed(id, placement)) return false;
    if (RV_COUNT_THRESHOLDS.includes(count) && this.port.enqueueEvent?.('rv_' + count, 'rv_' + count, {}) === false) return false;
    this.storage.setItem(this.key, JSON.stringify({ ...state, count, last: id }));
    return true;
  }
  levelReached(level: number, name: string) {
    const state = this.state();
    if (!Number.isSafeInteger(level) || level <= state.level) return;
    const values = { level_number: level, level_name: name };
    const events = ['progress', 'af_level_achieved', ...PROG_LEVEL_THRESHOLDS.filter(n => state.level < n && n <= level).map(n => 'prog' + n)];
    for (const event of events) if (this.port.enqueueEvent?.(event + ':' + level, event, { ...values, af_level: level }) === false) return;
    this.storage.setItem(this.key, JSON.stringify({ ...state, level }));
  }
  tutorialStep(step: number, name: string, finishesTutorial = false) {
    const state = this.state();
    if (!Number.isSafeInteger(step) || step < 1 || !name.trim()) return false;
    if (state.tutorialSteps[name] === 0) return true;
    const ordinal = state.tutorialSteps[name] ?? state.tutorialPending[name] ?? step;
    let changed = false;
    if (!Object.hasOwn(state.tutorialSteps, name) && !Object.hasOwn(state.tutorialPending, name)) {
      state.tutorialPending[name] = ordinal;
      changed = true;
    }
    if (finishesTutorial && !state.tutorial && !state.tutorialFinishPending) {
      state.tutorialFinishPending = { step: ordinal, step_name: name };
      changed = true;
    }
    // The final pair is durable before either destination handoff can succeed independently.
    if (changed) this.storage.setItem(this.key, JSON.stringify(state));
    return this.deliverTutorial(state);
  }
  initializeTutorial(completed: readonly string[], finalStep: string) {
    const state = this.state();
    if (state.tutorialInitialized && state.tutorialFinishInitialized) return;
    if (!state.tutorialInitialized) {
      // Existing saves predate this caller. Zero marks an old action silently; it is never reported.
      for (const name of completed) state.tutorialSteps[name] ??= 0;
      state.tutorialInitialized = true;
    }
    if (!state.tutorialFinishInitialized) {
      if (completed.includes(finalStep) || Object.hasOwn(state.tutorialSteps, finalStep)) state.tutorial = true;
      state.tutorialFinishInitialized = true;
    }
    this.storage.setItem(this.key, JSON.stringify(state));
  }
  tutorialAction(name: string, step?: number, finishesTutorial = false) {
    const state = this.state();
    return this.tutorialStep(step ?? 1 + Math.max(0, ...Object.values(state.tutorialSteps), ...Object.values(state.tutorialPending)), name, finishesTutorial);
  }
  private deliverTutorial(state: AcquisitionState) {
    let changed = false, accepted = true;
    for (const [name, step] of Object.entries(state.tutorialPending)) {
      if (this.port.enqueueEvent?.('tutorial:' + name, 'tutorial', { step, step_name: name }) === false) { accepted = false; continue; }
      state.tutorialSteps[name] = step;
      delete state.tutorialPending[name];
      changed = true;
    }
    const finish = state.tutorialFinishPending;
    if (finish) {
      if (this.port.enqueueEvent?.('tutorial-finish', 'tutorial_finish', finish) === false) accepted = false;
      else { state.tutorial = true; delete state.tutorialFinishPending; changed = true; }
    }
    if (changed) this.storage.setItem(this.key, JSON.stringify(state));
    return accepted;
  }
}
