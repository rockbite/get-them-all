export const waveforms = ['sine', 'triangle', 'square', 'sawtooth'] as const;
export type WheelSynthSettings = {
  waveform: typeof waveforms[number];
  startHz: number; endHz: number; sweepMs: number; decayMs: number; gain: number;
  speedPitch: number; accentPitch: number; accentGain: number;
};
export type SynthParameter = Exclude<keyof WheelSynthSettings, 'waveform'>;

export const synthParameters: readonly {
  key: SynthParameter; label: string; min: number; max: number; step: number; unit: string;
}[] = [
  { key: 'startHz', label: 'Start frequency', min: 50, max: 5000, step: 25, unit: ' Hz' },
  { key: 'endHz', label: 'End frequency', min: 50, max: 5000, step: 25, unit: ' Hz' },
  { key: 'sweepMs', label: 'Pitch sweep', min: 1, max: 250, step: 1, unit: ' ms' },
  { key: 'decayMs', label: 'Decay', min: 5, max: 500, step: 5, unit: ' ms' },
  { key: 'gain', label: 'Volume', min: 0, max: .25, step: .001, unit: '' },
  { key: 'speedPitch', label: 'Speed pitch amount', min: 0, max: 4, step: .1, unit: 'x' },
  { key: 'accentPitch', label: 'Accent pitch amount', min: 0, max: 4, step: .1, unit: 'x' },
  { key: 'accentGain', label: 'Accent volume', min: 0, max: 3, step: .05, unit: 'x' },
];

/** Validate the same complete preset at the runtime and local authoring boundary. */
export function readWheelSynth(value: unknown): WheelSynthSettings {
  if (!value || typeof value !== 'object') throw Error('Expected wheel tick settings.');
  const row = value as Record<string, unknown>;
  if (!waveforms.includes(row.waveform as WheelSynthSettings['waveform'])) throw Error('Invalid waveform.');
  const result = { waveform: row.waveform } as WheelSynthSettings;
  for (const { key, min, max } of synthParameters) {
    const number = row[key];
    if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max)
      throw Error(key + ' must be between ' + min + ' and ' + max + '.');
    result[key] = number;
  }
  return result;
}
