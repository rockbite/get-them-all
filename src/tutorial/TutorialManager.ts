import { eventStationWakeGoal, reveals, type RevealRule, type TutorialFeature, type TutorialPlayer } from './FirstVisitTutorial';
import { TutorialEvents } from './TutorialEvents';

export type { TutorialFeature } from './FirstVisitTutorial';
export type { TutorialEvent } from './TutorialEvents';

/** Owns which HUD parts the player has been shown. The session emits events, and
 * the rules in FirstVisitTutorial decide what each one reveals or dismisses. */
export class TutorialManager {
  readonly events = new TutorialEvents();
  revision = 0;

  constructor(private readonly player: TutorialPlayer, private readonly save: () => void) {
    // One listener per rule, made here, so emitting an event allocates nothing.
    for (const rule of reveals) {
      this.events.on(rule.event, () => this.revealBy(rule));
      if (rule.dismissedBy) this.events.on(rule.dismissedBy, () => this.dismiss(rule.feature));
    }
  }

  isRevealed(feature: TutorialFeature) {
    return this.player.tutorials.revealed.includes(feature);
  }

  get needsEventStationWakeHint() {
    return (this.player.tutorials.eventStationWakes ?? 0) < eventStationWakeGoal;
  }

  get needsRescueIntro() { return (this.player.tutorials.rescueIntroViews ?? 0) < 2; }

  recordRescueIntro() {
    if (!this.needsRescueIntro) return;
    const progress = this.player.tutorials, previous = progress.rescueIntroViews;
    progress.rescueIntroViews = (previous ?? 0) + 1;
    try { this.save(); }
    catch (error) { progress.rescueIntroViews = previous; throw error; }
  }

  recordEventStationWake() {
    if (!this.needsEventStationWakeHint) return;
    const progress = this.player.tutorials;
    progress.eventStationWakes = (progress.eventStationWakes ?? 0) + 1;
    this.save();
  }

  isShowing(feature: TutorialFeature) {
    return this.isRevealed(feature) && !this.player.tutorials.dismissed.includes(feature);
  }

  /** Reveals a feature without waiting for its event. A failed save leaves it hidden. */
  reveal(feature: TutorialFeature) {
    const { revealed } = this.player.tutorials;
    if (revealed.includes(feature)) return;
    revealed.push(feature);
    try { this.save(); }
    catch (error) {
      revealed.pop();
      throw error;
    }
    if (this.isShowing(feature)) this.revision++;
  }

  /** Hides everything again. Each part comes back when its event next arrives. */
  reset() {
    const { revealed, dismissed } = this.player.tutorials;
    if (!revealed.length && !dismissed.length && !this.player.tutorials.eventStationWakes && !this.player.tutorials.rescueIntroViews) return;
    if (revealed.some(feature => this.isShowing(feature))) this.revision++;
    revealed.length = dismissed.length = 0;
    delete this.player.tutorials.eventStationWakes;
    delete this.player.tutorials.rescueIntroViews;
    this.save();
  }

  private revealBy(rule: RevealRule) {
    const { revealed } = this.player.tutorials;
    if (revealed.includes(rule.feature) || (rule.condition && !rule.condition(this.player))) return;
    revealed.push(rule.feature);
    if (this.isShowing(rule.feature)) this.revision++;
    this.save();
  }

  private dismiss(feature: TutorialFeature) {
    const { dismissed } = this.player.tutorials;
    if (dismissed.includes(feature)) return;
    if (this.isShowing(feature)) this.revision++;
    dismissed.push(feature);
    this.save();
  }
}
