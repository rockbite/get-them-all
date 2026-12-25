export const voiceIds = ['cheer', 'grunt'] as const;
export type VoiceId = typeof voiceIds[number];
export interface VoiceSettings {
  gain: number; pitchHz: number; sweep: number; durationMs: number; variation: number;
  formant: number; roughness: number; chance: number; intervalMs: number;
}
export type VoiceMix = Record<VoiceId, VoiceSettings>;
export const voiceParameters: readonly {
  key: keyof VoiceSettings; label: string; min: number; max: number; step: number; unit: string;
}[] = [
  { key: 'gain', label: 'Volume', min: 0, max: .4, step: .005, unit: '' },
  { key: 'pitchHz', label: 'Voice pitch', min: 60, max: 600, step: 5, unit: ' Hz' },
  { key: 'sweep', label: 'Pitch movement', min: -12, max: 12, step: .5, unit: ' st' },
  { key: 'durationMs', label: 'Duration', min: 80, max: 800, step: 10, unit: ' ms' },
  { key: 'variation', label: 'Random variation', min: 0, max: 12, step: .5, unit: ' st' },
  { key: 'formant', label: 'Mouth size / tone', min: .6, max: 1.8, step: .025, unit: 'x' },
  { key: 'roughness', label: 'Roughness', min: 0, max: 1, step: .025, unit: '' },
  { key: 'chance', label: 'Chance per person', min: 0, max: 1, step: .05, unit: '' },
  { key: 'intervalMs', label: 'Minimum gap', min: 80, max: 2000, step: 25, unit: ' ms' },
];

export function readVoiceMix(value: unknown): VoiceMix {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected crowd voice settings.');
  const rows = value as Record<string, unknown>;
  if (Object.keys(rows).length !== voiceIds.length) throw Error('Expected cheer and grunt settings.');
  return Object.fromEntries(voiceIds.map(id => {
    const row = rows[id] as Record<string, unknown> | undefined, clean = {} as VoiceSettings;
    for (const { key, min, max } of voiceParameters) {
      const number = row?.[key];
      if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max)
        throw Error(id + '.' + key + ' must be between ' + min + ' and ' + max + '.');
      clean[key] = number;
    }
    return [id, clean];
  })) as VoiceMix;
}
