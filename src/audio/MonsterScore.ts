import type { MusicNote, MusicPart } from './MusicScore';
import { musicBlockIds, musicBlockSteps, type MusicBlockId, type MusicLead, type MusicTrack } from './MusicBlocks';
import { readMusicSettings } from './MusicSettings';

// Bass and four pad voices, low to high. Keep the crunch above the pedal so the low end stays legible.
const harmony = {
  harbour: [38, 53, 56, 62, 69],  // D minor with the flattened fifth inside the voicing
  ash:     [32, 51, 55, 62, 68],  // A-flat major seventh, sharp eleven
  siren:   [39, 50, 55, 63, 69],  // E-flat major seventh, sharp eleven
  iron:    [35, 53, 57, 62, 68],  // B half-diminished with a high common A-flat
  tide:    [41, 51, 56, 60, 67],  // F minor ninth
  fault:   [30, 52, 57, 61, 68],  // F-sharp minor seventh over a wide bass
  siege:   [33, 49, 55, 58, 64],  // A dominant flat nine
  hollow:  [38, 50, 57, 64, 69],  // Let the fifth ring open after the dissonance
} as const;
type Change = keyof typeof harmony;
type Phrase = readonly (readonly [sixteenth: number, midi: number, beats: number])[];
type Pulse = 'march' | 'pursuit' | 'suspense';

function section(label: string, lead: MusicLead, pulse: Pulse, changes: readonly [Change, Change, Change, Change],
  call: Phrase, response: Phrase) {
  return { label, lead, patch: lead + ' synth', pulse, changes, call, response };
}

// Each pair of bars is a call and an answer. Block IDs also key saved orders and track mutes.
const blocks = {
  throughline: section('Harbour Alert', 'round', 'march', ['harbour','ash','siren','siege'],
    [[0,62,1.45],[6,68,.8],[10,67,1.4]], [[2,55,.7],[6,61,.7],[10,62,1.35]]),
  lantern: section('Footprints', 'wood', 'pursuit', ['iron','harbour','fault','siege'],
    [[0,47,.55],[3,47,.35],[6,53,1.2],[12,52,.7]], [[0,50,.65],[5,56,.5],[8,55,1.6]]),
  orbit: section('Black Water', 'glass', 'suspense', ['tide','ash','iron','harbour'],
    [[2,72,1.8],[11,66,1.1]], [[0,65,2.4],[12,62,.6],[15,63,.45]]),
  undertow: section('Fault Line', 'pluck', 'pursuit', ['fault','siren','harbour','siege'],
    [[0,54,.65],[4,60,.45],[7,61,.85],[13,60,.6]], [[0,56,1],[6,62,.55],[9,61,.55],[12,55,1]]),
  daybreak: section('Searchlights', 'round', 'suspense', ['ash','tide','siren','hollow'],
    [[0,68,2.2],[10,74,1.2]], [[1,75,1.3],[8,69,.8],[12,67,1]]),
  glasshouse: section('Aftershock', 'wood', 'march', ['siren','iron','tide','siege'],
    [[0,63,.7],[6,57,.9],[11,56,.7]], [[0,62,.55],[3,63,.45],[7,69,1],[13,68,.6]]),
  nightwalk: section('Heavy Weather', 'glass', 'pursuit', ['iron','fault','ash','siege'],
    [[0,71,.65],[3,77,.5],[6,76,.7],[12,74,.8]], [[2,68,.7],[5,67,.5],[8,61,1.6]]),
  homebound: section('Last Crossing', 'pluck', 'march', ['harbour','siren','siege','hollow'],
    [[0,74,1.6],[7,68,1.1],[12,67,.85]], [[0,65,1.25],[6,59,.8],[10,62,1.5]]),
} satisfies Record<MusicBlockId, ReturnType<typeof section>>;
export const monsterBlock = (id: MusicBlockId) => blocks[id];

const defaults = () => readMusicSettings({ gain:.43, startBpm:78, endBpm:116,
  order:musicBlockIds, mutedTracks:Object.fromEntries(musicBlockIds.map(id => [id, []])) });
export const monsterMusicMix = defaults();
const storageKey = 'get-them-out:monster-music-mix';
export function resetMonsterMusicMix() {
  Object.assign(monsterMusicMix, defaults());
  try {
    const saved = globalThis.localStorage?.getItem(storageKey);
    if (saved) Object.assign(monsterMusicMix, readMusicSettings(JSON.parse(saved)));
  } catch { /* Use authored defaults if local settings are unavailable. */ }
}
resetMonsterMusicMix();
export const saveMonsterMusicMix = () => localStorage.setItem(storageKey, JSON.stringify(monsterMusicMix));

const tracks: Record<MusicPart, MusicTrack> = {
  pad:'chords', bass:'bass', kick:'drums', rim:'drums', hat:'drums', answer:'counter',
  round:'melody', glass:'melody', wood:'melody', pluck:'melody',
};

function note(part: MusicPart, midi: number, beats: number, velocity: number, pan = 0): MusicNote {
  return { part, track: tracks[part], midi, beats, velocity, pan, delay: 0 };
}

const pulses = {
  march: [0, 6, 12],     // Three, three, two eighths
  pursuit: [0, 3, 6, 10, 12],
  suspense: [0, 10],
};
const blend = (energy: number, start: number, end: number) => Math.max(0, Math.min(1, (energy - start) / (end - start)));

export function monsterMusicStep(step: number, intensity: number): MusicNote[] {
  const order = monsterMusicMix.order;
  const block = monsterBlock(order[Math.floor(step / musicBlockSteps) % order.length]);
  const bar = Math.floor(step / 16) % 8, at = step % 16;
  const chord = harmony[block.changes[Math.floor(bar / 2)]];
  const [root, low, middle, high, top] = chord;
  const reply = bar % 2 === 1;
  const energy = Math.sqrt(Math.max(0, Math.min(1, intensity)));
  const motor = blend(energy, .13, .67), lift = blend(energy, .52, 1);
  const notes: MusicNote[] = [];
  const add = (part: MusicPart, midi: number, beats: number, velocity: number, pan = 0) => {
    if (velocity > .001) notes.push(note(part, midi, beats, velocity, pan));
  };

  if (!reply && at === 0) {
    add('pad', low, 7.5, .81, -.3);
    add('pad', middle, 7.5, .62, .24);
    add('pad', high, 7.5, .35 + .43 * motor, -.1);
    add('pad', top, 7.5, .68 * lift, .36);
  }
  for (const [onset, pitch, beats] of reply ? block.response : block.call) {
    if (at !== onset) continue;
    add(block.lead, pitch, beats, beats >= 1 ? .95 : .77, -.12);
    // Double just the crest of the four-bar phrase, leaving space for the answer.
    if (bar % 4 === 2 && beats >= 1) add('round', pitch + 12, beats, .35 * lift, .21);
  }

  if (at === 0) {
    add('bass', root, block.pulse === 'suspense' ? 2.8 : 1.7, .95);
    add('kick', 43, .4, .48 + .38 * motor);
  } else if (pulses[block.pulse].includes(at)) {
    add('bass', at === 12 ? root + 12 : root, .56, .19 + .54 * motor);
    if (at === 6 || at === 10) add('kick', 43, .26, .6 * motor);
  }
  if (at === 8) add('rim', 72, .15, .3 + .53 * motor, .14);
  if (at % 4 === 2) add('hat', 94, .085, (at === 14 ? .69 : .39) * motor, -.26);

  // A lower answering voice comes in on the back half of each chord.
  if (!reply && block.pulse === 'pursuit' && (at === 2 || at === 5 || at === 9 || at === 14))
    add('answer', at === 5 || at === 14 ? middle : low, .38, .67 * lift, .24);
  if (reply && at === 4) add('answer', high, 1.35, .69 * motor, .28);
  if (reply && at === 12) add('answer', middle, .95, .76 * lift, .23);
  if (bar % 4 === 3 && at === 14) {
    const nextRoot = harmony[block.changes[(Math.floor(bar / 2) + 1) % 4]][0];
    add('bass', bar === 7 ? 37 : nextRoot - 1, .38, .58 * motor);
    add('rim', 84, .11, .64 * lift, -.15);
  }
  if (bar % 4 === 3 && at === 15) add('rim', 77, .085, .44 * lift, .16);
  return notes;
}

type IntroNote = readonly [step: number, part: MusicPart, midi: number, beats: number, velocity: number, pan?: number];
export const monsterIntroSixteenth = 1 / 6;
const opening: IntroNote[] = [
  // Two clipped D calls, then a held A-flat. The pad blooms behind the pluck as the roar enters.
  [0,'pluck',62,.38,1], [0,'wood',74,.31,.67,.12], [0,'round',50,.58,.85,-.1],
  [0,'bass',38,2,.86], [0,'kick',43,.36,.52], [0,'pad',53,3.6,.72,-.32],
  [2,'pluck',62,.2,.92], [2,'wood',74,.18,.57,.12],
  [3,'pluck',68,1.05,1], [3,'round',56,1.3,.88,-.1], [3,'glass',80,.67,.52,.15],
  [3,'pad',68,1.58,.96,.12], [6,'round',67,.85,.86], [6,'wood',55,.72,.62,-.18],
  // Answer a semitone higher over E-flat; the last sixteenth is clear for the roof hit.
  [8,'bass',39,1.25,.84], [8,'pad',55,1.8,.8,-.24], [8,'pad',61,1.8,.69,.24],
  [8,'pluck',63,.39,.94], [8,'wood',75,.3,.52,.12], [10,'pluck',63,.2,.82],
  [11,'round',57,.96,.84,-.1], [11,'pluck',69,.92,1], [11,'glass',81,.58,.48,.15],
  [12,'hat',94,.08,.46,-.3], [13,'answer',61,.35,.61,.25],
  [14,'wood',68,.23,.8], [14,'rim',82,.1,.54],
  // 16 / 6 = 2.667 s: land with the roof. Let the debris and fleeing shouts through the decay.
  [16,'kick',43,.55,1], [16,'bass',26,2.45,.96], [16,'round',50,1.65,.9],
  [16,'wood',56,1,.73,-.18], [16,'glass',74,1.45,.61,.21],
  [16,'pad',53,3.6,.95,-.34], [16,'pad',56,3.6,.82,.3], [16,'pad',64,3.6,.65,.1],
  // Recede over A-flat, then hold D and A across the tempo change into patrol.
  [22,'answer',67,1.4,.61,.29], [24,'bass',32,1.85,.83],
  [24,'pad',51,2,.75,-.3], [24,'pad',62,2,.74,.25], [26,'pluck',56,.65,.72,-.18],
  [29,'wood',55,.7,.71], [30,'rim',72,.14,.45],
  [32,'bass',33,1.1,.78], [32,'pad',57,2.4,.8,-.28], [32,'pad',62,2.4,.77,.25],
  [34,'round',61,.55,.64], [35,'hat',94,.08,.4,-.25],
];

export function monsterIntroStep(step: number): MusicNote[] {
  return opening.filter(([at]) => at === step).map(([, part, midi, beats, velocity, pan]) =>
    note(part, midi, beats, velocity, pan));
}
