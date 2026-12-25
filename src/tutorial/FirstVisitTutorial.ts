import type { TutorialEvent } from './TutorialEvents';

export type TutorialFeature = 'upgrade-dock' | 'station-hint' | 'quests' | 'general-upgrades' | 'gems' | 'income-boost'
  | 'balloon-offer';

/** Saved as `tutorials`. A feature shows while it is revealed and not dismissed. */
export interface TutorialProgress {
  revealed: TutorialFeature[]; dismissed: TutorialFeature[]; eventStationWakes?: number; rescueIntroViews?: number;
}

export const eventStationWakeGoal = 10;

/** The live player data the conditions read. */
export interface TutorialPlayer { tutorials: TutorialProgress }

export interface RevealRule {
  feature: TutorialFeature;
  /** The session event that reveals the feature. */
  event: TutorialEvent;
  /** Must also hold when the event arrives. It sees the player as it is at that moment. */
  condition?: (player: TutorialPlayer) => boolean;
  /** The event that hides the feature for good, even when it arrives before the reveal. */
  dismissedBy?: TutorialEvent;
}

// The HUD starts with the ring counter, the door and the quest cards. Each row adds
// one part, in the order a new player reaches them. The session emits the events.
export const reveals: readonly RevealRule[] = [
  { feature: 'quests', event: 'level-started' },
  { feature: 'upgrade-dock', event: 'admission-quest-claimed' },
  { feature: 'station-hint', event: 'station-affordable', dismissedBy: 'station-upgraded' },
  { feature: 'gems', event: 'gem-earned' },
  { feature: 'general-upgrades', event: 'upgrade-affordable' },
  { feature: 'income-boost', event: 'income-boost-available' },
  { feature: 'balloon-offer', event: 'balloon-offer-available' },
];

export const tutorialFeatures: readonly TutorialFeature[] = reveals.map(rule => rule.feature);

const knownFeatures = (ids: unknown) => Array.isArray(ids) ? tutorialFeatures.filter(id => ids.includes(id)) : [];

/** A new game starts with nothing revealed. Feature ids this build does not know are dropped. */
export function readTutorialProgress(raw: unknown, existingPlayer: boolean, dockUnlocked?: boolean): TutorialProgress {
  const saved: Record<string, unknown> = existingPlayer && raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const revealed = knownFeatures(saved.revealed);
  // Campaign saves used to reveal the dock on admission. Its quest receipt now owns the unlock.
  if (dockUnlocked && !revealed.includes('upgrade-dock')) revealed.push('upgrade-dock');
  const wakes = saved.eventStationWakes;
  const rescueViews = saved.rescueIntroViews;
  return { ...(typeof wakes === 'number' && Number.isInteger(wakes) && wakes > 0
      ? { eventStationWakes: Math.min(wakes, eventStationWakeGoal) } : {}),
    ...(typeof rescueViews === 'number' && Number.isInteger(rescueViews) && rescueViews > 0
      ? { rescueIntroViews: Math.min(rescueViews, 2) } : {}),
    revealed: dockUnlocked === false ? revealed.filter(id => id !== 'upgrade-dock') : revealed,
    dismissed: knownFeatures(saved.dismissed) };
}
