import type { GameMarkerProvider } from '../../game-markers/GameMarkerManager';
import { rescueLayouts } from '../../game/minigame/RescueLayout';
import type { HomeModel } from './HomeModel';
import { parkAttractions } from '../../game/park/ParkCatalog';

export const rescueMarker = 'home:rescue';
export const buildMarker = 'home:build';
export const levelMarker = (id: number) => `${rescueMarker}:${id}`;

/** The next playable board propagates attention from its widget to the Rescue map. */
export function homeMarkerProviders(model: HomeModel): GameMarkerProvider[] {
  return [
    { id: buildMarker, evaluate: () => ({ count: Number(buildActionAvailable(model)) }) },
    { id: rescueMarker, children: rescueLayouts.map(level => levelMarker(level.id)), evaluate: () => ({ count: 0 }) },
    ...rescueLayouts.map(level => ({
      id: levelMarker(level.id), evaluate: () => ({ count: Number(model.status(level.id) === 'available') }),
    })),
  ];
}

export function buildActionAvailable(model: HomeModel) {
  const next = parkAttractions.find(ride => !model.parkUnlocked.includes(ride.id));
  const part = next?.parts[model.parkParts(next.id)];
  return !!next && !!part && model.parkPopulation >= part.requiresPopulation
    && (next.currency === 'gems' ? model.gems : model.happiness).compareTo(part.cost) >= 0;
}
