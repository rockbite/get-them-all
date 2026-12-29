import candidate from '../design-a/candidate.json';
import links from '../design-a/pairs.json';
import type { RescueLayout } from '../../../src/game/minigame/RescueLayout';
import type { CounterPair } from './CoupledPuzzle';

export const layout = candidate as RescueLayout;
export const pairs = links as unknown as CounterPair[];
