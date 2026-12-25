import type { MusicLead } from './MusicBlocks';
import type { MusicNote } from './MusicScore';

/** The original short fanfare, voiced entirely from the theme's A/C/D/E/G pentatonic notes. */
export function musicFinale(chord: number, lead: MusicLead): MusicNote[] {
  const notes: MusicNote[] = [];
  const add = (part: MusicNote['part'], track: MusicNote['track'], midi: number, delay: number,
    beats: number, velocity: number, pan = 0) => notes.push({ part, track, midi, delay, beats, velocity, pan });
  const pickup = chord < 2 ? 76 : 79;
  for (const [midi, at, length, velocity] of [
    [pickup, 0, .22, .78], [79, .25, .22, .8], [81, .5, .4, .88],
    [84, 1, .62, 1], [81, 1.75, .2, .72], [79, 2, .2, .76],
    [81, 2.25, .2, .84], [86, 2.5, .2, .88], [84, 2.75, 2.05, 1],
  ]) add(lead, 'melody', midi, at, length, velocity, -.08);
  for (const [midi, at, length, velocity] of [[[45, 45, 36, 43][chord], 0, .65, .5],
    [45, .75, .85, .55], [43, 1.75, .85, .6], [36, 2.75, 2.1, .8], [48, 2.75, 1.4, .28]])
    add('bass', 'bass', midi, at, length, velocity);
  const harmonies = [
    { at: .75, notes: [57, 60, 64, 67], length: .85, velocity: .28 },
    { at: 1.75, notes: [55, 57, 62, 64], length: .85, velocity: .3 },
    { at: 2.75, notes: [60, 64, 67, 69, 74], length: 2.1, velocity: .34 },
  ];
  for (const harmony of harmonies) for (const [i, midi] of harmony.notes.entries())
    add('round', 'chords', midi, harmony.at + i * .025, harmony.length, harmony.velocity, (i - (harmony.notes.length - 1) / 2) * .16);
  // Small stereo bell answers decorate the held notes, leaving the main hook clear.
  for (const [i, [midi, at]] of [[84, 1.25], [88, 1.5], [79, 3.25], [84, 3.5], [88, 3.75]].entries())
    add('glass', 'counter', midi, at, .75, .32, i % 2 ? -.35 : .35);
  add('kick', 'drums', 48, .75, .25, .2);
  add('kick', 'drums', 48, 2.75, .32, .32);
  return notes.sort((a, b) => a.delay - b.delay);
}
