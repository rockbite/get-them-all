import authored from './mix.json' with { type: 'json' };
import { readVoiceLibrary } from './VoiceDrawing';

let saved = readVoiceLibrary(authored.voiceLibrary);
export const voiceLibrary = readVoiceLibrary(saved);
export function acceptVoiceLibrary(value: unknown) { saved = readVoiceLibrary(value); }
export function resetVoiceLibrary() { Object.assign(voiceLibrary, readVoiceLibrary(saved)); }

if (import.meta.hot) import.meta.hot.accept('./mix.json', module => {
  if (!module) return;
  const clean = JSON.stringify(voiceLibrary) === JSON.stringify(saved);
  acceptVoiceLibrary(module.default.voiceLibrary);
  if (clean) resetVoiceLibrary();
});
