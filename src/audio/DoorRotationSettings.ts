export interface DoorRotationSettings {
  gain: number; noiseMix: number; toneHz: number; toneRiseHz: number;
  noiseHz: number; noiseRiseHz: number; fullSpeed: number; responseMs: number;
}
export const rotationParameters: readonly {
  key: keyof DoorRotationSettings; label: string; min: number; max: number; step: number; unit: string;
}[] = [
  { key: 'gain', label: 'Volume', min: 0, max: .1, step: .001, unit: '' },
  { key: 'noiseMix', label: 'Noise / tone blend', min: 0, max: 1, step: .025, unit: '' },
  { key: 'toneHz', label: 'Low-speed tone', min: 40, max: 500, step: 5, unit: ' Hz' },
  { key: 'toneRiseHz', label: 'Tone rise with speed', min: 0, max: 1000, step: 10, unit: ' Hz' },
  { key: 'noiseHz', label: 'Low-speed noise filter', min: 100, max: 4000, step: 25, unit: ' Hz' },
  { key: 'noiseRiseHz', label: 'Noise rise with speed', min: 0, max: 8000, step: 50, unit: ' Hz' },
  { key: 'fullSpeed', label: 'Full sound at speed', min: .25, max: 20, step: .25, unit: ' rad/s' },
  { key: 'responseMs', label: 'Response / softness', min: 20, max: 500, step: 10, unit: ' ms' },
];

export function readDoorRotation(value: unknown): DoorRotationSettings {
  if (!value || typeof value !== 'object') throw Error('Expected door rotation settings.');
  const row = value as Record<string, unknown>, result = {} as DoorRotationSettings;
  for (const { key, min, max } of rotationParameters) {
    const number = row[key];
    if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max)
      throw Error(key + ' must be between ' + min + ' and ' + max + '.');
    result[key] = number;
  }
  return result;
}
