import type { SynthTone } from '../../../audio/CueCatalog';

function tone(fromHz: number, toHz: number, decayMs: number, gain: number, delayMs = 0,
  attackMs = 8, holdMs = 0): SynthTone {
  return { waveform: 'sine', fromHz, toHz, decayMs, gain, delayMs, attackMs, holdMs };
}
function grit(from: number, to: number, ms: number, gain: number, delay = 0, attack = 12, hold = 0): SynthTone {
  return { ...tone(from, to, ms, gain, delay, attack, hold), noise: true };
}
function triangle(from: number, to: number, ms: number, gain: number, delay = 0, attack = 8, hold = 0): SynthTone {
  return { ...tone(from, to, ms, gain, delay, attack, hold), waveform: 'triangle' };
}

// A D-minor bugle call. The long final D yields to the first bomb at 1.72 seconds.
const bugle: readonly [hz: number, onset: number, hold: number, gain: number, release?: number][] = [
  [293.66, 0, 48, .017], [440, 148, 54, .015], [587.33, 296, 100, .022],
  [698.46, 513, 96, .021], [587.33, 708, 35, .013], [440, 838, 58, .015],
  [587.33, 1020, 290, .024, 280],
];

export const monsterPatches = {
  // Heel, pavement contact, then weight settling. The knock reads above the score's bass.
  step: [
    tone(83, 40, 330, .019, 11, 19),
    triangle(217, 91, 123, .010, 0, 5),
    grit(980, 280, 150, .008, 4, 6),
    grit(430, 165, 190, .004, 66, 18),
  ],
  // One jaw opening and closing. Keep both pitched registers on the same envelope and trajectory.
  roar: [
    { ...tone(78, 59, 560, .035, 0, 94, 468), fuzz: true, sweep: 'growl', linearRelease: true },
    { ...tone(156, 118, 560, .033, 0, 94, 468), voicing: 'throat', sweep: 'growl', linearRelease: true },
    grit(560, 950, 470, .012, 48, 130, 135),
    grit(1320, 480, 540, .009, 294, 118, 95),
    triangle(103, 51, 280, .006, 818, 65),
  ],
  beam: [
    { ...grit(2570, 1060, 240, .015, 0, 26), sweep: 'beam-high' },
    { ...grit(940, 420, 240, .016, 0, 62), sweep: 'beam-low' },
    tone(89, 73.4, 240, .013, 0, 27),
    triangle(169, 146.8, 240, .009, 0, 36),
    // A close pair beats against itself while the independently swept air moves around it.
    { ...triangle(240, 219, 240, .014, 0, 40), fuzz: true, sweep: 'buzz' },
    { ...triangle(244, 222, 240, .009, 0, 56), fuzz: true, sweep: 'buzz' },
  ],
  impact: [
    grit(2150, 690, 125, .022, 0, 5),
    tone(110, 41, 390, .028, 7, 13),
    triangle(281, 94, 180, .012, 18, 9),
    grit(950, 370, 275, .013, 65, 15),
    grit(530, 180, 430, .009, 157, 35),
  ],
  // Crossfade the arriving turbine with the lower exhaust pitch at the nearest pass (~1.46 s).
  jets: [
    { ...grit(460, 2150, 240, .018, 0, 1240, 58), linearRelease: true },
    { ...triangle(169, 355, 210, .008, 0, 1210, 80), linearRelease: true },
    grit(1830, 390, 950, .019, 1260, 170, 70),
    triangle(252, 102, 940, .009, 1300, 155, 35),
  ],
  fanfare: [
    ...bugle.map(([hz, delay, held, gain, release = 110]): SynthTone => ({
      ...tone(hz * .991, hz, release, gain, delay, 19, held), voicing: 'brass',
    })),
    triangle(293.66, 293.66, 310, .009, 1031, 48, 240),
  ],
  bomb: [
    grit(3150, 800, 100, .026, 0, 3),
    { ...tone(111, 39, 405, .033, 5, 10), fuzz: true },
    triangle(192, 68, 240, .015, 12, 11),
    grit(1160, 280, 490, .022, 24, 18, 38),
    grit(590, 145, 720, .012, 107, 36),
  ],
  retreat: [
    { ...tone(347, 151, 1140, .018, 0, 85, 1740), sweep: 'whine', linearRelease: true },
    { ...tone(694, 302, 1140, .005, 0, 85, 1740), voicing: 'throat', sweep: 'whine', linearRelease: true },
  ],
} satisfies Record<string, readonly SynthTone[]>;

export function monsterCharge(hz: number): SynthTone[] {
  // Successive dorsal plates brighten and lean into the carrier at ignition.
  const intensity = Math.min(1, Math.max(0, (hz - 170) / 600));
  return [
    tone(hz * .88, hz * 1.03, 265, .004 + .004 * intensity, 0, 48, 26),
    triangle(hz * 1.77, hz * 2.06, 175, .0015 + .002 * intensity, 9, 67, 16),
    grit(hz + 460, hz + 990, 210, .0025, 0, 74),
  ];
}

export function monsterBeam(releaseMs: number, endMs: number): SynthTone[] {
  return monsterPatches.beam.map(layer => {
    const attackMs = Math.max(1, Math.min(layer.attackMs ?? 12, releaseMs || endMs));
    const holdMs = Math.max(0, releaseMs - attackMs);
    return { ...layer, attackMs, holdMs, decayMs: Math.max(1, endMs - attackMs - holdMs), linearRelease: true };
  });
}

export const monsterCuePreviews = { ...monsterPatches, charge: monsterCharge(650), beam: monsterBeam(1860, 2100) };
