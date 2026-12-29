export const cueIds = ['button', 'tab', 'open', 'close', 'upgrade', 'maxUpgrade', 'managerUpgrade', 'slotReveal', 'slotReady', 'short', 'finish',
  'ringFlyout', 'coins', 'cashDrop', 'cashCollect', 'gemDrop', 'gemCollect', 'blueCashDrop', 'blueCashCollect',
  'managerCardDrop', 'managerCardCollect', 'stationCardDrop', 'stationCardCollect', 'boxDrop', 'boxCollect',
  'ticketDrop', 'ticketCollect', 'boxRustle', 'boxFlap', 'boxSettle', 'rewardLift', 'questClaim', 'confetti', 'completionConfetti', 'energyLow', 'energyOut',
  'rustTurn', 'rustJam', 'rustStuck'] as const;
export type Cue = typeof cueIds[number];

export interface SynthTone {
  waveform: 'sine' | 'triangle';
  fromHz: number; toHz: number; decayMs: number; gain: number; delayMs: number;
  /** Uses procedurally generated air instead of an oscillator; Hz controls its filter. */
  noise?: true;
  attackMs?: number;
  holdMs?: number;
  linearRelease?: boolean;
  sweep?: true | 'beam-low' | 'beam-high' | 'growl' | 'buzz' | 'whine';
  voicing?: 'throat' | 'brass';
  fuzz?: true;
  motion?: number;
  resonance?: number;
  fuzzAmount?: number;
}
export interface SynthCue {
  label: string;
  tones: readonly SynthTone[];
  /** Kept separate from the developer mix's base pitch. */
  variations?: readonly number[];
  /** Gameplay bursts can be clustered; explicit mixer auditions bypass this limit. */
  intervalMs?: number;
}

function tone(fromHz: number, toHz: number, decayMs: number, gain: number,
  delayMs = 0, waveform: SynthTone['waveform'] = 'sine'): SynthTone {
  return { waveform, fromHz, toHz, decayMs, gain, delayMs };
}
function air(fromHz: number, toHz: number, decayMs: number, gain: number, delayMs = 0): SynthTone {
  return { ...tone(fromHz, toHz, decayMs, gain, delayMs), noise: true };
}

/** A quiet palette of dry taps, soft glides and small consonant rewards.
 * Voices use oscillators or generated noise; there are no recorded audio assets. */
export const cues: Readonly<Record<Cue, SynthCue>> = {
  button: { label: 'Button tap', tones: [tone(960, 560, 24, .055, 0, 'triangle')] },
  tab: { label: 'Tab tap', tones: [tone(660, 880, 40, .045), tone(1320, 1760, 30, .009, 0, 'triangle')] },
  open: { label: 'Window open', tones: [tone(420, 840, 100, .038), tone(840, 1260, 90, .009, 15, 'triangle')] },
  close: { label: 'Window close', tones: [tone(660, 330, 85, .037)] },
  slotReveal: { label: 'Upgrade icon · reveal', intervalMs: 45, tones: [tone(360, 620, 55, .018, 0, 'triangle')] },
  slotReady: { label: 'Upgrade icon · ready', intervalMs: 240, tones: [
    tone(783.99, 783.99, 80, .018), tone(1046.5, 1046.5, 95, .014, 40, 'triangle'),
  ] },
  // Each 30 ms purchase has its own attack while the previous voices finish their soft tails.
  upgrade: { label: 'Upgrade pulse', tones: [tone(880, 830, 90, .033, 0, 'triangle'), tone(1320, 1480, 140, .018, 8)] },
  maxUpgrade: { label: 'Upgrade maximum', tones: [
    tone(880, 880, 75, .036, 0, 'triangle'), tone(1108.73, 1108.73, 110, .028, 25), tone(1760, 1760, 150, .025, 55),
  ] },
  managerUpgrade: { label: 'Character upgrade chime', tones: [
    tone(523.25, 523.25, 130, .036, 0, 'triangle'), tone(659.25, 659.25, 160, .028, 50),
    tone(783.99, 783.99, 210, .026, 105), tone(1046.5, 1046.5, 240, .019, 155),
  ] },
  short: { label: 'Not enough', tones: [tone(220, 165, 70, .038, 0, 'triangle'), tone(147, 110, 85, .024, 55)] },
  finish: { label: 'Finish button ready', tones: [
    // A recognizable call, a breath, then a brighter answer and a full-bodied landing.
    tone(783.99, 783.99, 110, .028, 0, 'triangle'), tone(1046.5, 1046.5, 170, .032, 110, 'triangle'),
    tone(1318.51, 1318.51, 140, .026, 330), tone(1567.98, 1567.98, 170, .03, 460),
    tone(1046.5, 1046.5, 300, .032, 640, 'triangle'), tone(523.25, 523.25, 280, .012, 640),
  ] },
  ringFlyout: { label: 'Rings · drop', intervalMs: 85, variations: [0, 2, 5, 7], tones: [
    tone(1046.5, 783.99, 42, .016, 0, 'triangle'), tone(2511.6, 1881.58, 65, .009),
  ] },
  questClaim: { label: 'Quest reward', tones: [tone(659.25, 659.25, 115, .035), tone(987.77, 987.77, 180, .035, 70)] },
  coins: { label: 'Rings · collect', intervalMs: 65, variations: [0, 2, 5, 7], tones: [
    tone(1174.66, 1318.51, 32, .027, 0, 'triangle'), tone(1760, 1568, 40, .009, 18),
  ] },
  cashDrop: { label: 'Cash · drop', intervalMs: 85, tones: [tone(392, 196, 45, .025, 0, 'triangle'), tone(784, 588, 28, .01, 0, 'triangle')] },
  cashCollect: { label: 'Cash · collect', intervalMs: 65, tones: [tone(392, 523.25, 70, .028, 0, 'triangle'), tone(784, 1046.5, 55, .012, 12, 'triangle')] },
  gemDrop: { label: 'Gems · drop', intervalMs: 85, tones: [tone(2093, 2093, 110, .022), tone(3386.47, 3386.47, 55, .009)] },
  gemCollect: { label: 'Gems · collect', intervalMs: 65, tones: [tone(2093, 2637.02, 150, .025), tone(3135.96, 3955.07, 115, .012, 18)] },
  blueCashDrop: { label: 'Blue cash · drop', intervalMs: 85, tones: [tone(261.63, 174.61, 55, .027), tone(698.46, 523.25, 25, .012, 0, 'triangle')] },
  blueCashCollect: { label: 'Blue cash · collect', intervalMs: 65, tones: [tone(349.23, 698.46, 85, .027), tone(1046.5, 1396.91, 50, .01, 14, 'triangle')] },
  managerCardDrop: { label: 'Manager cards · drop', intervalMs: 85, tones: [tone(1760, 440, 22, .023, 0, 'triangle'), tone(330, 330, 40, .014, 0, 'triangle')] },
  managerCardCollect: { label: 'Manager cards · collect', intervalMs: 65, tones: [tone(660, 880, 50, .027, 0, 'triangle'), tone(1320, 1320, 65, .012, 12)] },
  stationCardDrop: { label: 'Station cards · drop', intervalMs: 85, tones: [tone(1174.66, 293.66, 24, .023, 0, 'triangle'), tone(220, 220, 48, .014, 0, 'triangle')] },
  stationCardCollect: { label: 'Station cards · collect', intervalMs: 65, tones: [tone(440, 587.33, 55, .027, 0, 'triangle'), tone(880, 1174.66, 75, .012, 12)] },
  boxDrop: { label: 'Boxes · open / drop', intervalMs: 100, tones: [tone(196, 130.81, 65, .03, 0, 'triangle'), tone(523.25, 392, 40, .015)] },
  boxCollect: { label: 'Boxes · collect', intervalMs: 85, tones: [tone(261.63, 392, 90, .028, 0, 'triangle'), tone(523.25, 783.99, 80, .016, 18)] },
  ticketDrop: { label: 'Ad tickets · drop', intervalMs: 85, tones: [tone(1568, 784, 28, .023, 0, 'triangle')] },
  ticketCollect: { label: 'Ad tickets · collect', intervalMs: 65, tones: [tone(784, 1568, 90, .025, 0, 'triangle'), tone(2349.32, 2349.32, 60, .009, 15)] },
  boxRustle: { label: 'Box · carton rustle', intervalMs: 110, variations: [-1, 0, 1], tones: [
    air(1900, 650, 90, .055), air(1100, 2200, 45, .018, 25),
  ] },
  boxFlap: { label: 'Box · flap opening', tones: [air(940, 460, 85, .018)] },
  boxSettle: { label: 'Box · settle', tones: [tone(196, 130.81, 65, .019, 0, 'triangle'), air(850, 350, 50, .024)] },
  rewardLift: { label: 'Box · item reveal chime', tones: [
    tone(523.25, 523.25, 245, .024), tone(1046.5, 1046.5, 104, .007),
  ] },
  energyLow: { label: 'Door energy · low', intervalMs: 200, tones: [
    tone(740, 740, 70, .03, 0, 'triangle'), tone(587.33, 587.33, 110, .026, 95, 'triangle'),
  ] },
  energyOut: { label: 'Door energy · power down', tones: [
    tone(440, 82.41, 620, .042, 0, 'triangle'), tone(220, 55, 700, .026, 30), air(900, 180, 420, .012, 60),
  ] },
  rustTurn: { label: 'Rusty door · creak', intervalMs: 120, tones: [
    tone(310, 205, 190, .02, 0, 'triangle'), tone(233, 296, 150, .013, 90, 'triangle'), air(2600, 1300, 170, .02, 20),
  ] },
  rustJam: { label: 'Rusty door · jammed', tones: [
    tone(150, 58, 260, .06, 0, 'triangle'), tone(92, 48, 340, .04, 45), air(1700, 380, 150, .05), air(3100, 1500, 260, .014, 110),
  ] },
  rustStuck: { label: 'Rusty door · will not move', intervalMs: 180, tones: [
    tone(128, 92, 90, .04, 0, 'triangle'), tone(118, 84, 110, .032, 105, 'triangle'), air(1500, 700, 70, .02),
  ] },
  confetti: { label: 'Confetti sparkle', intervalMs: 240, tones: [
    air(4800, 1800, 95, .006, 80), air(2800, 900, 190, .004, 125),
    tone(1567.98, 1580, 95, .014), tone(2093, 2110, 85, .012, 35),
    tone(2637.02, 2670, 105, .01, 80, 'triangle'), tone(3135.96, 3100, 150, .008, 135),
  ] },
  completionConfetti: { label: 'Completion · confetti air', tones: [
    air(2400, 850, 115, .022, 150), air(6500, 3000, 55, .008, 230),
    air(3900, 1300, 180, .012, 360), air(5100, 2300, 80, .006, 480),
    air(2400, 650, 310, .007, 620),
  ] },
};
