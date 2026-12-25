import { cueIds } from './CueCatalog';

/** The mixer includes sustained layers as well as finite one-shots. */
export const mixerIds = [...cueIds, 'balloonFan', 'managerCheer'] as const;

export type CueLevels = { gain: number; semitones: number };
export type CueMix = Record<typeof mixerIds[number], CueLevels>;

export function readCueMix(value: unknown): CueMix {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected cue mix.');
  const rows = value as Record<string, unknown>;
  if (Object.keys(rows).length !== mixerIds.length) throw Error('Expected exactly the registered cues.');
  return Object.fromEntries(mixerIds.map(id => {
    const row = rows[id] as Partial<CueLevels> | null;
    const gain = row?.gain, semitones = row?.semitones;
    if (typeof gain !== 'number' || !Number.isFinite(gain) || gain < 0 || gain > 4 ||
        typeof semitones !== 'number' || !Number.isFinite(semitones) || Math.abs(semitones) > 12)
      throw Error('Invalid mix values for ' + id);
    return [id, { gain, semitones }];
  })) as CueMix;
}

export function readMixer(value: unknown) {
  const data = value as { cues?: unknown; fullscreenCutoffHz?: unknown } | null;
  const hz = data?.fullscreenCutoffHz;
  if (typeof hz !== 'number' || !Number.isFinite(hz) || hz < 200 || hz > 18000)
    throw Error('Dialog cutoff must be between 200 and 18000 Hz.');
  return { cues: readCueMix(data?.cues), fullscreenCutoffHz: hz };
}
