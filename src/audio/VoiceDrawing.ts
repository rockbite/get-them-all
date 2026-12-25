export const vowelIds = ['a', 'e', 'i', 'o', 'u'] as const;
export type Vowel = typeof vowelIds[number];
export const pitchSamples = 65, minVoiceHz = 60, maxVoiceHz = 1200, maxDrawnVoices = 48;
export interface DrawnVoice {
  id: number; name: string; pitch: number[]; pitchSemitones: number; durationMs: number;
  startVowel: Vowel; endVowel: Vowel; transition: number; formant: number; roughness: number; randomizer: number;
  /** Fractions of the full voice duration. */
  fadeIn: number; fadeOut: number;
}
export interface VoiceLibrary { voices: DrawnVoice[] }

export const vowelFormants: Record<Vowel, readonly [number, number, number]> = {
  a: [760, 1200, 2500], e: [530, 1850, 2700], i: [280, 2450, 3100],
  o: [460, 850, 2400], u: [320, 650, 2200],
};

export function newDrawnVoice(id: number): DrawnVoice {
  return { id, name: 'Voice ' + id, pitch: Array(pitchSamples).fill(425), pitchSemitones: 0, durationMs: 700,
    startVowel: 'o', endVowel: 'i', transition: .5, formant: 1, roughness: .1, randomizer: .25, fadeIn: .06, fadeOut: .2 };
}

export function readDrawnVoice(value: unknown): DrawnVoice {
  if (!value || typeof value !== 'object') throw Error('Expected a drawn voice.');
  const voice = value as DrawnVoice;
  if (!Number.isSafeInteger(voice.id) || voice.id < 1) throw Error('Expected a positive voice ID.');
  if (typeof voice.name !== 'string' || !voice.name.trim() || voice.name.trim().length > 32)
    throw Error('Name the voice (1–32 characters).');
  if (!Array.isArray(voice.pitch) || voice.pitch.length !== pitchSamples
    || !voice.pitch.every(hz => Number.isFinite(hz) && hz >= minVoiceHz && hz <= maxVoiceHz))
    throw Error('Expected 65 pitch samples between 60 and 1200 Hz.');
  if (!vowelIds.includes(voice.startVowel) || !vowelIds.includes(voice.endVowel)) throw Error('Unknown vowel.');
  for (const [key, min, max] of [['durationMs', 100, 2000], ['transition', .05, .95], ['formant', .6, 1.8], ['roughness', 0, 1]] as const)
    if (!Number.isFinite(voice[key]) || voice[key] < min || voice[key] > max) throw Error('Invalid voice ' + key + '.');
  // Library entries authored before the randomizer control migrate to a subtle 25% range.
  const randomizer = voice.randomizer === undefined ? .25 : voice.randomizer;
  if (!Number.isFinite(randomizer) || randomizer < 0 || randomizer > 1) throw Error('Invalid voice randomizer.');
  // Existing voices retain their authored pitch when loading the new transpose control.
  const pitchSemitones = voice.pitchSemitones === undefined ? 0 : voice.pitchSemitones;
  if (!Number.isFinite(pitchSemitones) || pitchSemitones < -24 || pitchSemitones > 24) throw Error('Invalid voice pitch.');
  // Older library entries keep the original synth's attack and release timing.
  const fadeIn = voice.fadeIn === undefined ? .06 : voice.fadeIn, fadeOut = voice.fadeOut === undefined ? .2 : voice.fadeOut;
  if (![fadeIn, fadeOut].every(fade => Number.isFinite(fade) && fade >= 0 && fade <= 1) || fadeIn + fadeOut > 1 + 1e-9)
    throw Error('Invalid voice fades: fade-in and fade-out must fit inside the voice.');
  return { id: voice.id, name: voice.name.trim(), pitch: [...voice.pitch], pitchSemitones, durationMs: voice.durationMs,
    startVowel: voice.startVowel, endVowel: voice.endVowel, transition: voice.transition, formant: voice.formant, roughness: voice.roughness, randomizer,
    fadeIn, fadeOut };
}

export function readVoiceLibrary(value: unknown): VoiceLibrary {
  if (!value || typeof value !== 'object' || !Array.isArray((value as VoiceLibrary).voices)) throw Error('Expected a voice library.');
  const voices = (value as VoiceLibrary).voices.map(readDrawnVoice);
  if (voices.length > maxDrawnVoices || new Set(voices.map(voice => voice.id)).size !== voices.length)
    throw Error('Use at most 48 voices with unique IDs.');
  return { voices };
}

/** The marker is the equal-vowel crossover, with a short smooth blend around it. */
export function vowelBlendAt(time: number, transition: number) {
  const half = Math.min(.08, transition, 1 - transition);
  const t = Math.max(0, Math.min(1, (time - transition + half) / (2 * half)));
  return t * t * (3 - 2 * t);
}

export const pitchAtHeight = (height: number) => minVoiceHz * (maxVoiceHz / minVoiceHz) ** (1 - Math.max(0, Math.min(1, height)));
export const heightAtPitch = (hz: number) => 1 - Math.log(hz / minVoiceHz) / Math.log(maxVoiceHz / minVoiceHz);

/** One gentle binomial pass in semitone space, preserving the drawn start and end pitch. */
export function smoothPitchCurve(pitch: number[]) {
  const source = pitch.map(hz => Math.log(hz));
  for (let i = 1; i < pitch.length - 1; i++) {
    let sum = 0, weight = 0;
    for (let offset = -2; offset <= 2; offset++) {
      const at = Math.max(0, Math.min(pitch.length - 1, i + offset));
      const w = offset === 0 ? 6 : Math.abs(offset) === 1 ? 4 : 1;
      sum += source[at] * w; weight += w;
    }
    pitch[i] = Math.round(Math.exp(sum / weight) * 10) / 10;
  }
}

/** Fill skipped columns in log-pitch space, including a right-to-left drawing stroke. */
export function drawPitchStroke(pitch: number[], fromTime: number, fromHz: number, toTime: number, toHz: number) {
  const last = pitch.length - 1;
  const from = Math.round(Math.max(0, Math.min(1, fromTime)) * last), to = Math.round(Math.max(0, Math.min(1, toTime)) * last);
  const a = Math.max(minVoiceHz, Math.min(maxVoiceHz, fromHz)), b = Math.max(minVoiceHz, Math.min(maxVoiceHz, toHz));
  if (from === to) { pitch[to] = Math.round(b * 10) / 10; return; }
  const direction = to > from ? 1 : -1;
  for (let i = from; ; i += direction) {
    pitch[i] = Math.round(a * (b / a) ** ((i - from) / (to - from)) * 10) / 10;
    if (i === to) break;
  }
}
