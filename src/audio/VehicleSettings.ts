export const vehicleKinds = ['bus', 'ambulance', 'train', 'ferry', 'helicopter', 'propeller', 'jet', 'zeppelin', 'starship'] as const;
export type VehicleKind = typeof vehicleKinds[number];
export const vehicleLabels: Record<VehicleKind, string> = {
  bus: 'Bus', ambulance: 'Ambulance', train: 'Train', ferry: 'Ferry', helicopter: 'Helicopter',
  propeller: 'Prop plane', jet: 'Jumbo jet', zeppelin: 'Zeppelin', starship: 'Starship',
};
export interface VehicleSettings {
  gain: number; pitchHz: number; noiseMix: number; modulationHz: number; modulationDepth: number;
  speedPitch: number; fullSpeed: number; doorGain: number; responseMs: number;
}
export type VehicleMix = Record<VehicleKind, VehicleSettings>;
export const vehicleParameters: readonly {
  key: keyof VehicleSettings; label: string; min: number; max: number; step: number; unit: string;
}[] = [
  { key: 'gain', label: 'Engine volume', min: 0, max: .06, step: .001, unit: '' },
  { key: 'pitchHz', label: 'Engine pitch', min: 30, max: 800, step: 5, unit: ' Hz' },
  { key: 'noiseMix', label: 'Noise / tone blend', min: 0, max: 1, step: .025, unit: '' },
  { key: 'modulationHz', label: 'Flutter / pulse rate', min: 0, max: 40, step: .25, unit: ' Hz' },
  { key: 'modulationDepth', label: 'Flutter / pulse depth', min: 0, max: 1, step: .025, unit: '' },
  { key: 'speedPitch', label: 'Pitch rise with speed', min: 0, max: 24, step: .5, unit: ' st' },
  { key: 'fullSpeed', label: 'Full sound at speed', min: 1, max: 60, step: 1, unit: ' m/s' },
  { key: 'doorGain', label: 'Doors / ramp volume', min: 0, max: .06, step: .001, unit: '' },
  { key: 'responseMs', label: 'Response / softness', min: 20, max: 500, step: 10, unit: ' ms' },
];

export function readVehicleMix(value: unknown): VehicleMix {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected vehicle sound settings.');
  const rows = value as Record<string, unknown>;
  if (Object.keys(rows).length !== vehicleKinds.length) throw Error('Expected every vehicle sound family.');
  return Object.fromEntries(vehicleKinds.map(id => {
    const row = rows[id] as Record<string, unknown> | undefined, clean = {} as VehicleSettings;
    for (const { key, min, max } of vehicleParameters) {
      const number = row?.[key];
      if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max)
        throw Error(id + '.' + key + ' must be between ' + min + ' and ' + max + '.');
      clean[key] = number;
    }
    return [id, clean];
  })) as VehicleMix;
}
