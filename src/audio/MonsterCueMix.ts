import type { SynthTone } from './CueCatalog';

export const monsterCueLabels = {
  step: 'Footsteps', roar: 'Roar', charge: 'Plate charge', beam: 'Atomic beam',
  impact: 'Beam impact', jets: 'Fighter flyby', fanfare: 'Strike fanfare',
  bomb: 'Explosions', retreat: 'Retreat whine', shout: 'Fleeing shouts',
};
export type MonsterCue = keyof typeof monsterCueLabels;
type Previews = Readonly<Record<string, readonly SynthTone[]>>;
let previews: Previews | undefined;
export function setMonsterCuePreviews(bank: Previews | undefined) { previews = bank; }
export async function loadMonsterCuePreviews() {
  if (!previews && import.meta.env?.DEV) {
    const draft = await import('../lte/eventClass/godzilla-evacuation/MonsterPatches');
    previews ??= draft.monsterCuePreviews;
  }
  return previews;
}
const key = 'get-them-out:monster-cue-mix';
export const monsterCueDefaults = { gain: 1, pitch: 0, noise: 1, tone: 1, motion: 1, resonance: 1, fuzz: 1, random: 0 };
const ranges = { gain:[0,2], pitch:[-12,12], noise:[0,2], tone:[0,2],
  motion:[0,2], resonance:[.25,2], fuzz:[0,2], random:[0,1] };
type Control = keyof typeof monsterCueDefaults;
export const monsterCueMix = Object.fromEntries(Object.keys(monsterCueLabels).map(id =>
  [id, { ...monsterCueDefaults }])) as Record<MonsterCue, typeof monsterCueDefaults>;

try {
  const data = JSON.parse(globalThis.localStorage?.getItem(key) ?? '{}');
  for (const id of Object.keys(monsterCueMix) as MonsterCue[]) {
    for (const control of Object.keys(ranges) as Control[]) {
      const value = data?.[id]?.[control];
      const [min,max] = ranges[control];
      if (Number.isFinite(value) && value >= min && value <= max) monsterCueMix[id][control] = value;
    }
  }
} catch { /* Unavailable local storage leaves the authored mix in place. */ }

export function monsterCueVariation(cue: MonsterCue) {
  const settings = monsterCueMix[cue];
  const vary = (depth: number) => settings.random ? (Math.random() * 2 - 1) * settings.random * depth : 0;
  return { ...settings, gain: settings.gain * (1 + vary(.22)), pitch: settings.pitch + vary(3),
    noise: settings.noise * (1 + vary(.3)), motion: settings.motion * (1 + vary(.35)),
    resonance: settings.resonance * (1 + vary(.22)), fuzz: settings.fuzz * (1 + vary(.3)) };
}

export const saveMonsterCueMix = () => localStorage.setItem(key, JSON.stringify(monsterCueMix));

export function tuneMonsterCue(tones: readonly SynthTone[], cue?: string) {
  if (!cue || !Object.hasOwn(monsterCueMix, cue)) return tones;
  const { gain, pitch, noise, tone: tonal, motion, resonance, fuzz } = monsterCueVariation(cue as MonsterCue);
  const ratio = 2 ** (pitch / 12);
  return tones.map(tone => ({
    ...tone,
    fromHz: Math.max(20, Math.min(16000, tone.fromHz * ratio)),
    toHz: Math.max(20, Math.min(16000, tone.toHz * ratio)),
    gain: tone.gain * gain * (tone.noise ? noise : tonal),
    motion, resonance, fuzzAmount: fuzz,
  })).filter(tone => tone.gain > 0);
}
