import type { GameSession } from '../../game/GameSession';
import { analyticsLevel, analyticsLevelName } from '../../analytics/GameContext';
import type { AcquisitionEvents } from './AcquisitionEvents';

/** Observe the game's accepted, saved transitions, including a handoff interrupted by reload. */
export function bindGameMilestones(game: GameSession, events: AcquisitionEvents) {
  const completed = game.data.crankHintDone ? ['turn_wheel'] : [];
  const report = () => {
    try {
      // Turning the wheel is the whole introduction, so it also finishes the tutorial.
      events.initializeTutorial(completed, 'turn_wheel');
      // Finishing a level saves the next one as the current level.
      const level = analyticsLevel(game.data);
      if (level > 1) events.levelReached(level, analyticsLevelName(level));
      if (game.data.crankHintDone) events.tutorialAction('turn_wheel', game.data.analytics.tutorial.turn_wheel?.step, true);
    } catch (error) {
      console.warn('Milestone analytics capture failed; saved transitions will retry on binding.', error);
    }
  };
  game.onMilestone = report;
  report();
}
