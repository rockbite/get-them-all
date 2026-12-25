import { musicBlock, musicBlockIds, musicBlockSteps, type MusicBlock, type MusicBlockId, type MusicLead, type MusicTrack } from './MusicBlocks';
export { musicCycleSteps } from './MusicBlocks';

export type MusicPart = MusicLead | 'bass' | 'pad' | 'kick' | 'hat' | 'rim' | 'answer';
export interface MusicNote {
  part: MusicPart;
  track: MusicTrack;
  midi: number;
  beats: number;
  velocity: number;
  pan: number;
  delay: number;
}

const roots = [45, 41, 36, 43];
const chords = [[57, 60, 64, 71], [57, 60, 64, 67], [55, 59, 62, 64], [55, 59, 62, 69]];
const answers = new Map([[2, 81], [7, 79], [11, 76], [15, 79]]);
const fade = (value: number, from: number, to: number) => Math.max(0, Math.min(1, (value - from) / (to - from)));

/** Progress within this venue, independent of currencies, crowd size and city number. */
export function levelMusicProgress(levels: readonly number[], maxLevel: number) {
  if (!levels.length || maxLevel <= 0) return 0;
  const total = levels.reduce((sum, level) => sum + Math.max(0, Math.min(maxLevel, level)), 0);
  return Math.max(0, Math.min(1, (total - 1) / Math.max(1, levels.length * maxLevel - 1)));
}

/** Each eight-bar block keeps its own hook. Throughline restores the original score;
 * the other blocks change the melody and patch over the same quiet harmony. */
export function musicStep(absoluteStep: number, progress: number, order: readonly MusicBlockId[] = musicBlockIds): MusicNote[] {
  const block = musicBlock(order[Math.floor(absoluteStep / musicBlockSteps) % order.length]);
  return scoreBlock(absoluteStep, progress, block);
}

export function scoreBlock(absoluteStep: number, progress: number, block: MusicBlock,
  bassRoots = roots, harmony = chords, countermelody = answers): MusicNote[] {
  const step = absoluteStep % 16, bar = Math.floor(absoluteStep / 16) % 8;
  const energy = Math.sqrt(Math.max(0, Math.min(1, progress)));
  const chord = Math.floor(bar / 2), notes: MusicNote[] = [];
  const add = (part: MusicPart, midi: number, beats: number, velocity = 1, pan = 0, delay = 0) => {
    const track: MusicTrack = part === 'bass' ? 'bass' : part === 'pad' ? 'chords' : part === 'answer' ? 'counter'
      : part === 'kick' || part === 'hat' || part === 'rim' ? 'drums' : 'melody';
    if (velocity > .001) notes.push({ part, track, midi, beats, velocity, pan, delay });
  };
  const pad = fade(energy, .12, .4), pulse = fade(energy, .22, .52);
  const hats = fade(energy, .45, .75), lift = fade(energy, .72, 1);
  const half = block.groove === 'half', sync = block.groove === 'syncopated';

  if (step === 0 || step === 8) add('bass', bassRoots[chord], step ? .7 : 1.25, step ? .72 : 1);
  if (step === 6 || step === (sync ? 11 : 14))
    add('bass', bassRoots[chord] + (step === 6 ? 7 : 12), .45, .48 * pulse);
  for (let i = 0; i < block.melody.length; i++) {
    const [at, pitch, beats] = block.melody[i];
    if (at !== step) continue;
    const midi = bar === 7 && i === block.melody.length - 1 ? block.cadence : pitch;
    const velocity = step === 0 ? 1 : .72;
    add(block.lead, midi, beats, velocity, -.18);
    add(block.lead, midi, Math.min(beats, .65), velocity * .24, .3, .75);
  }
  if (step === 0 && bar % 2 === 0)
    harmony[chord].forEach((midi, i) => add('pad', midi, 7.75, pad, (i - 1.5) * .2));
  if (step === 0 || step === 8) add('kick', 48, .38, pulse * (half ? .7 : 1));
  if (step === 4 || step === 12) {
    if (!half) add('kick', 48, .32, .7 * lift);
    add('rim', 79, .08, hats * (half ? .55 : 1), .13);
  }
  if (step % 4 === 2) add('hat', 103, .065, hats * (step === 14 ? .65 : 1), -.25);
  const answer = countermelody.get(step);
  if (bar % 2 === 1 && answer !== undefined) add('answer', answer, .55, lift * (half ? .65 : 1), .25);
  return notes;
}
