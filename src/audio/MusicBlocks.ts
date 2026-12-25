export const musicBlockIds = ['throughline', 'lantern', 'orbit', 'undertow', 'daybreak', 'glasshouse', 'nightwalk', 'homebound'] as const;
export type MusicBlockId = typeof musicBlockIds[number];
export const musicTracks = ['melody', 'bass', 'chords', 'drums', 'counter'] as const;
export type MusicTrack = typeof musicTracks[number];
export type MusicLead = 'pluck' | 'round' | 'glass' | 'wood';
export interface MusicBlock {
  id: MusicBlockId;
  label: string;
  lead: MusicLead;
  patch: string;
  /** One stable bar, repeated through the block. Only the final note has a cadence. */
  melody: readonly (readonly [step: number, midi: number, beats: number])[];
  cadence: number;
  groove: 'steady' | 'half' | 'syncopated';
}

export const musicBlocks: readonly MusicBlock[] = [
  { id: 'throughline', label: 'Throughline', lead: 'pluck', patch: 'Original triangle bell', cadence: 69, groove: 'steady',
    melody: [[0, 76, .8], [3, 74, .8], [6, 69, .8], [10, 72, .8], [13, 74, .8]] },
  { id: 'lantern', label: 'Lantern', lead: 'round', patch: 'Soft sine keys', cadence: 69, groove: 'half',
    melody: [[0, 72, 1], [4, 76, .8], [7, 79, 1.1], [10, 76, .8], [14, 72, .7]] },
  { id: 'orbit', label: 'Orbit', lead: 'glass', patch: 'Glass harmonics', cadence: 69, groove: 'steady',
    melody: [[0, 79, .8], [3, 76, .8], [6, 74, .9], [10, 76, .8], [13, 72, .8]] },
  { id: 'undertow', label: 'Undertow', lead: 'wood', patch: 'Wooden sine pluck', cadence: 69, groove: 'syncopated',
    melody: [[0, 69, .7], [3, 72, .7], [7, 76, .85], [11, 72, .7], [14, 67, .6]] },
  { id: 'daybreak', label: 'Daybreak', lead: 'round', patch: 'Soft sine keys', cadence: 76, groove: 'steady',
    melody: [[0, 76, .9], [2, 79, .8], [6, 81, 1.1], [10, 79, .9], [14, 76, .7]] },
  { id: 'glasshouse', label: 'Glasshouse', lead: 'glass', patch: 'Glass harmonics', cadence: 71, groove: 'half',
    melody: [[1, 74, .9], [4, 79, 1], [8, 76, .9], [11, 74, .8], [14, 72, .7]] },
  { id: 'nightwalk', label: 'Nightwalk', lead: 'wood', patch: 'Wooden sine pluck', cadence: 69, groove: 'half',
    melody: [[0, 64, .9], [4, 69, 1], [7, 72, .9], [10, 71, .9], [14, 69, .8]] },
  { id: 'homebound', label: 'Homebound', lead: 'pluck', patch: 'Triangle bell', cadence: 69, groove: 'steady',
    melody: [[0, 72, .8], [3, 74, .8], [6, 76, 1], [10, 72, .8], [13, 69, 1]] },
];

export const musicBlockSteps = 8 * 16;
export const musicCycleSteps = musicBlocks.length * musicBlockSteps;
export function musicBlock(id: MusicBlockId) { return musicBlocks[musicBlockIds.indexOf(id)]; }

export function moveMusicBlock(order: MusicBlockId[], id: MusicBlockId, direction: -1 | 1) {
  const from = order.indexOf(id), to = from + direction;
  if (to < 0 || to >= order.length) return false;
  [order[from], order[to]] = [order[to], order[from]];
  return true;
}
