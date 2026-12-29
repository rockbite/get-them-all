import { RescuePuzzle } from '../../../src/game/minigame/RescuePuzzle';
import type { RescueLayout } from '../../../src/game/minigame/RescueLayout';
import type { HandCrankSettings } from '../../../src/game/gate/HandCrankDrive';

export type CounterPair = readonly [number, number];

/** Review-only opposite transmission. Both drives advance on the original physics clock. */
export class CoupledPuzzle extends RescuePuzzle {
  readonly partners: Int8Array;
  private selected = -1;

  constructor(layout: RescueLayout, readonly pairs: readonly CounterPair[], crank?: HandCrankSettings,
    wingThickness?: number, wallThickness?: number) {
    super(layout, crank, wingThickness, wallThickness);
    this.partners = new Int8Array(this.wheels.length).fill(-1);
    for (const pair of pairs) {
      const [a, b] = pair;
      if (pair.length !== 2 || ![a, b].every(i => Number.isInteger(i) && i >= 0 && i < this.wheels.length)
        || a === b || this.partners[a] !== -1 || this.partners[b] !== -1)
        throw Error('Counter-rotation pairs must contain distinct, unused wheel indices.');
      this.partners[a] = b; this.partners[b] = a;
    }
  }

  get selectedWheel() { return this.selected; }

  override beginDrag(wheel: number) {
    const accepted = super.beginDrag(wheel);
    if (accepted) this.selected = wheel;
    return accepted;
  }

  override drag(radians: number, seconds: number) {
    super.drag(radians, seconds);
    if (this.selected < 0 || this.finished || !Number.isFinite(radians) || !Number.isFinite(seconds)) return;
    const partner = this.partners[this.selected];
    if (partner >= 0) this.wheels[partner].drive.crank(-radians, seconds, this.crank.gearRatio);
  }

  override endDrag() {
    super.endDrag();
    if (this.selected >= 0) {
      const partner = this.partners[this.selected];
      if (partner >= 0) {
        this.wheels[partner].drive.reset();
        this.wheels[partner].angularSpeed = 0;
      }
    }
    this.selected = -1;
  }
}
