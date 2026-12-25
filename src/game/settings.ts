// Distances are in world units. Angles are in degrees, angular speed in radians/second.
export const FACADE_LENGTH = 900;
export const referenceSettings = {
  floorColor: '#f4e7d9',
  wallColor: '#f9eddf',
  doorColor: '#ff8520',
  humanColor: '#414142',
  sleepingHumanColor: '#b7bdc7',
  contrast: 1,
  roughness: 0.86,
  shadowStrength: 1,
  lightAngle: 18,
  radius: 3.6,
  wallHeight: 1.22,
  wallThickness: 0.23,
  wingThickness: 0.29,
  opening: 80,
  rotationSpeed: 0.40,
  wallLength: FACADE_LENGTH,
  wallAngle: 27,
  wallOffset: 0.54,
  offsetX: 0,
  offsetZ: 0,
  crowdCount: 5,
  headSize: 1,
  headWidth: 1,
  bodyHeight: 1,
  bodyWidth: 1,
  bodyDepth: 1,
  legLength: 1,
  legWidth: 1,
  legSpacing: 1,
  armLength: 1,
  armSpacing: 1,
};

export type SceneSettings = typeof referenceSettings;
export type NumericSetting = {
  [K in keyof SceneSettings]: SceneSettings[K] extends number ? K : never;
}[keyof SceneSettings];

export const limits: Record<NumericSetting, readonly [number, number, number]> = {
  contrast: [0.35, 1.65, 0.01],
  roughness: [0.3, 1, 0.01],
  shadowStrength: [0, 1.8, 0.01],
  lightAngle: [-180, 180, 1],
  radius: [1.6, 4.5, 0.01],
  wallHeight: [0.35, 1.9, 0.01],
  wallThickness: [0.12, 0.46, 0.01],
  wingThickness: [0.14, 0.5, 0.01],
  opening: [30, 98, 1],
  rotationSpeed: [-6, 6, 0.01],
  wallLength: [0.25, FACADE_LENGTH, 0.25],
  wallAngle: [-60, 60, 1],
  wallOffset: [-1.3, 1.3, 0.01],
  offsetX: [-2, 2, 0.01],
  offsetZ: [-2, 2, 0.01],
  crowdCount: [1, 1_000_000, 1],
  headSize: [0.65, 1.45, 0.01],
  headWidth: [0.65, 1.45, 0.01],
  bodyHeight: [0.65, 1.45, 0.01],
  bodyWidth: [0.65, 1.45, 0.01],
  bodyDepth: [0.65, 1.45, 0.01],
  legLength: [0.6, 1.6, 0.01],
  legWidth: [0.65, 1.45, 0.01],
  legSpacing: [0.65, 1.45, 0.01],
  armLength: [0.65, 1.45, 0.01],
  armSpacing: [0.65, 1.45, 0.01],
};

const colorFields = ['floorColor', 'wallColor', 'doorColor', 'humanColor', 'sleepingHumanColor'] as const;
export function readSettings(value: unknown): SceneSettings {
  const next = { ...referenceSettings };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return next;
  const fields = value as Record<string, unknown>;
  for (const key of Object.keys(limits) as NumericSetting[]) {
    const n = fields[key];
    if (typeof n !== 'number' || !Number.isFinite(n)) continue;
    const [min, max, step] = limits[key];
    next[key] = Math.max(min, Math.min(max, step === 1 ? Math.round(n) : n));
  }
  for (const key of colorFields) {
    const color = fields[key];
    if (typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color)) next[key] = color.toLowerCase();
  }
  return next;
}
