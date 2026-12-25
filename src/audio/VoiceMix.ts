import authored from './mix.json' with { type: 'json' };
import { readVoiceMix } from './VoiceSettings';
export { voiceIds, voiceParameters } from './VoiceSettings';

let saved = readVoiceMix(authored.voices);
export const voiceMix = readVoiceMix(saved);
export function acceptVoiceMix(value: unknown) { saved = readVoiceMix(value); }
export function resetVoiceMix() { Object.assign(voiceMix, readVoiceMix(saved)); }

if (import.meta.hot) import.meta.hot.accept('./mix.json', module => {
  if (!module) return;
  const clean = JSON.stringify(voiceMix) === JSON.stringify(saved);
  acceptVoiceMix(module.default.voices);
  if (clean) resetVoiceMix();
});
