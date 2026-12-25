export interface MasterSettings { driveDb: number; ceilingDb: number; releaseMs: number }
export const masterParameters: readonly {
  key: keyof MasterSettings; label: string; min: number; max: number; step: number; unit: string;
}[] = [
  { key: 'driveDb', label: 'Master drive', min: -12, max: 24, step: .5, unit: ' dB' },
  { key: 'ceilingDb', label: 'Output ceiling', min: -12, max: -.1, step: .1, unit: ' dBFS' },
  { key: 'releaseMs', label: 'Limiter release', min: 20, max: 500, step: 5, unit: ' ms' },
];
export function readMasterSettings(value: unknown): MasterSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected master audio settings.');
  const rows = value as Record<string, unknown>, result = {} as MasterSettings;
  if (Object.keys(rows).length !== masterParameters.length) throw Error('Expected the complete master settings.');
  for (const { key, min, max } of masterParameters) {
    const number = rows[key];
    if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max)
      throw Error('Invalid master ' + key);
    result[key] = number;
  }
  return result;
}
