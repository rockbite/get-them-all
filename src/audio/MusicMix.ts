import authored from './mix.json' with { type: 'json' };
import { readMusicSettings } from './MusicSettings';
export { musicParameters } from './MusicSettings';

let saved = readMusicSettings(authored.music);
export const musicMix = readMusicSettings(saved);
export function acceptMusicMix(value: unknown) { saved = readMusicSettings(value); }
export function resetMusicMix() { Object.assign(musicMix, readMusicSettings(saved)); }

if (import.meta.hot) import.meta.hot.accept('./mix.json', module => {
  if (!module) return;
  const clean = JSON.stringify(musicMix) === JSON.stringify(saved);
  acceptMusicMix(module.default.music);
  if (clean) resetMusicMix();
});
