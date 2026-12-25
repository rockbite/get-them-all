import data from './rescue-regression-layouts.json';
import type { RescueLayout } from '../../../src/game/minigame/RescueLayout';

/** Retired boards remain only as collision/traffic regression fixtures, never playable content. */
export function regressionRescueLayout(id = 1) {
  const layout = (data.rescue as readonly RescueLayout[]).find(level => level.id === id);
  if (!layout) throw Error(`Unknown rescue puzzle: ${id}`);
  return layout;
}
