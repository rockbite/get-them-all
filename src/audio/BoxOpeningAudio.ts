import type { Cue } from './CueCatalog';
import { playSound } from './GameSound';

// The shared carton GLBs compress first, open their flaps in sequence, then settle at .93 s.
const revealSteps = [0, 2, 4, 7, 9, 12, 14, 16];
const marks: readonly (readonly [number, Cue])[] = [
  [.06, 'boxRustle'], [.20, 'boxFlap'], [.93, 'boxSettle'],
];

/** Animation-time events only: idle bobbing, layout and locale refresh never replay a movement. */
export class BoxOpeningAudio {
  private elapsed = 0;
  private revealed = 0;
  constructor(private readonly reduced: boolean, private readonly emit: (cue: Cue, semitones?: number) => void =
    (cue, semitones) => playSound(cue, undefined, semitones)) {}

  advance(elapsed: number) {
    const previous = this.elapsed;
    if (elapsed <= previous) return;
    this.elapsed = elapsed;
    if (this.reduced) return;
    const skipped = elapsed - previous > .15;
    for (const [at, cue] of marks)
      if (previous < at && elapsed >= at && (!skipped || elapsed - at < .085)) this.emit(cue);
  }

  lift() {
    const step = revealSteps[Math.min(this.revealed++, revealSteps.length - 1)];
    this.emit('rewardLift', step);
  }
}
