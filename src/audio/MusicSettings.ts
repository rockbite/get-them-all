import { musicBlockIds, musicTracks, type MusicBlockId, type MusicTrack } from './MusicBlocks';

export interface MusicSettings {
  gain: number;
  startBpm: number;
  endBpm: number;
  order: MusicBlockId[];
  mutedTracks: Record<MusicBlockId, MusicTrack[]>;
}
export const musicParameters = [
  { key: 'gain', label: 'Music mix', min: 0, max: 1, step: .025, unit: 'x' },
  { key: 'startBpm', label: 'Start tempo', min: 60, max: 140, step: 1, unit: ' BPM' },
  { key: 'endBpm', label: 'Peak tempo', min: 60, max: 140, step: 1, unit: ' BPM' },
] as const;

export function readMusicSettings(value: unknown): MusicSettings {
  if (!value || typeof value !== 'object') throw Error('Expected music settings.');
  const row = value as Record<string, unknown>, settings = {} as MusicSettings;
  for (const { key, min, max } of musicParameters) {
    const number = row[key];
    if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max)
      throw Error(key + ' must be between ' + min + ' and ' + max + '.');
    settings[key] = number;
  }
  if (settings.endBpm < settings.startBpm) throw Error('Peak tempo must be at least the start tempo.');
  if (!Array.isArray(row.order) || row.order.length !== musicBlockIds.length || new Set(row.order).size !== musicBlockIds.length
    || !row.order.every(id => musicBlockIds.includes(id))) throw Error('Music order must contain each block exactly once.');
  settings.order = [...row.order];
  if (!row.mutedTracks || typeof row.mutedTracks !== 'object') throw Error('Expected muted tracks for every block.');
  const tracks = row.mutedTracks as Record<string, unknown>;
  if (Object.keys(tracks).length !== musicBlockIds.length) throw Error('Expected muted tracks for every block.');
  settings.mutedTracks = {} as MusicSettings['mutedTracks'];
  for (const id of musicBlockIds) {
    const muted = tracks[id];
    if (!Array.isArray(muted) || new Set(muted).size !== muted.length || !muted.every(track => musicTracks.includes(track)))
      throw Error('Invalid muted tracks for ' + id + '.');
    settings.mutedTracks[id] = [...muted];
  }
  return settings;
}

export function musicTempo(progress: number, settings: Pick<MusicSettings, 'startBpm' | 'endBpm'>) {
  return settings.startBpm + (settings.endBpm - settings.startBpm) * Math.max(0, Math.min(1, progress));
}
