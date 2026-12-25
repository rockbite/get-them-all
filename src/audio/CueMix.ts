import { mixerIds, readCueMix } from './CueMixSettings';
import authored from './mix.json' with { type: 'json' };

export { mixerIds } from './CueMixSettings';
export { readCueMix, type CueLevels, type CueMix } from './CueMixSettings';

let savedCutoff = authored.fullscreenCutoffHz ?? 1350;
export const worldMix = { fullscreenCutoffHz: savedCutoff };
let saved = readCueMix(authored.cues);
export const cueMix = readCueMix(saved);
export function acceptCueMix(value: unknown, cutoff = savedCutoff) { savedCutoff = cutoff; saved = readCueMix(value); }
export function resetCueMix() { worldMix.fullscreenCutoffHz = savedCutoff; Object.assign(cueMix, readCueMix(saved)); }

// Keep unsaved audition settings when the author saves or edits the mix file.
if (import.meta.hot) import.meta.hot.accept('./mix.json', module => {
  if (!module) return;
  const clean = worldMix.fullscreenCutoffHz === savedCutoff && mixerIds.every(id => cueMix[id].gain === saved[id].gain && cueMix[id].semitones === saved[id].semitones);
  acceptCueMix(module.default.cues, module.default.fullscreenCutoffHz ?? 1350);
  if (clean) resetCueMix();
});
