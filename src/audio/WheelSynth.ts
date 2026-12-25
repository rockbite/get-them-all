import mix from './mix.json' with { type: 'json' };
import { readWheelSynth, synthParameters, type WheelSynthSettings } from './WheelSynthSettings';
export { readWheelSynth, synthParameters, waveforms } from './WheelSynthSettings';

const authored = readWheelSynth(mix.wheelTick);
export const wheelSynth = { ...authored };
export function resetWheelSynth() { Object.assign(wheelSynth, authored); }
export function acceptWheelSynth(value: unknown) {
  const next = readWheelSynth(value);
  const clean = wheelSynth.waveform === authored.waveform
    && synthParameters.every(({ key }) => wheelSynth[key] === authored[key]);
  Object.assign(authored, next);
  if (clean) Object.assign(wheelSynth, next);
}

// Saving the mix updates the authored baseline without restarting the running game.
if (import.meta.hot) import.meta.hot.accept('./mix.json', module => {
  if (module) acceptWheelSynth(module.default.wheelTick);
});

/** The speed/accent offsets preserve the original wooden tick at the default mix. */
export function scheduleWheelTick(source: OscillatorNode, gain: GainNode, now: number,
  settings: WheelSynthSettings, speed: number, accent: boolean) {
  const pitch = Math.min(1, Math.max(0, speed)) * settings.speedPitch * 405
    + (accent ? settings.accentPitch * 108 : 0);
  const volume = settings.gain * (accent ? settings.accentGain : 1);
  source.type = settings.waveform;
  source.frequency.setValueAtTime(settings.startHz + pitch, now);
  source.frequency.exponentialRampToValueAtTime(settings.endHz + pitch * 5 / 9, now + settings.sweepMs / 1000);
  gain.gain.setValueAtTime(volume, now);
  // A zero-volume preset remains valid; exponential ramps require positive values.
  if (volume > 0) gain.gain.exponentialRampToValueAtTime(Math.min(.0005, volume), now + settings.decayMs / 1000);
  source.start(now);
  source.stop(now + Math.max(settings.sweepMs, settings.decayMs) / 1000 + .015);
}
