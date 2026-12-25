import authored from './mix.json' with { type: 'json' };
import { readDoorRotation } from './DoorRotationSettings';

let saved = readDoorRotation(authored.doorRotation);
export const doorRotationMix = readDoorRotation(saved);
export function acceptDoorRotation(value: unknown) { saved = readDoorRotation(value); }
export function resetDoorRotation() { Object.assign(doorRotationMix, readDoorRotation(saved)); }

if (import.meta.hot) import.meta.hot.accept('./mix.json', module => {
  if (!module) return;
  const clean = JSON.stringify(doorRotationMix) === JSON.stringify(saved);
  acceptDoorRotation(module.default.doorRotation);
  if (clean) resetDoorRotation();
});
