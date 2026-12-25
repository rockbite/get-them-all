import type { GameSession } from '../game/GameSession';
import type { GameMarkerProvider } from './GameMarkerManager';

export function dailyQuestMarkers(game: Pick<GameSession, 'dailyQuests'>): GameMarkerProvider[] {
  const daily = game.dailyQuests;
  return [
    { id: 'daily-quests', children: ['daily-quests:quests', 'daily-quests:bonus'], evaluate: () => ({ count: 0 }) },
    { id: 'daily-quests:quests', evaluate: () => ({ count: daily.active ? daily.claimable : 0,
      nextRecheckAtMs: daily.state?.nextResetAt }) },
    { id: 'daily-quests:bonus', evaluate: () => ({ count: Number(daily.active && daily.bonusReady),
      nextRecheckAtMs: daily.state?.nextResetAt }) },
  ];
}
