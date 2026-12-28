import { BigNumber } from '../../game-data/BigNumber';
import type { RescueVipRewardLayout } from './RescueLayout';

/** What one red-hat person is worth now. It drops one step at a time from the start of the timers. */
export class RescueVipReward {
  readonly amount = new BigNumber();
  private readonly most: BigNumber;
  private readonly least: BigNumber;
  private readonly step: BigNumber;
  private readonly steps: number;
  private taken = 0;
  age = 0;

  constructor(private readonly settings: RescueVipRewardLayout) {
    this.most = new BigNumber(settings.most);
    this.least = new BigNumber(settings.least);
    this.step = new BigNumber(settings.step);
    const range = new BigNumber().set(this.most).sub(this.least);
    this.steps = Math.ceil(range.div(this.step).toNativeInt());
    this.amount.set(this.most);
  }

  /** Time left at the current amount, from 1 to 0. The lowest amount never runs out. */
  get fill() { return this.taken >= this.steps ? 0 : 1 - (this.age / this.settings.seconds - this.taken); }

  advance(dt: number) {
    if (this.taken >= this.steps) return;
    this.age += dt;
    // Repeated sixtieths and hundred-twentieths must reach the same authored second.
    while (this.taken < this.steps && this.age >= (this.taken + 1) * this.settings.seconds - 1e-6) {
      this.taken++;
      this.amount.sub(this.step);
      if (this.taken >= this.steps || this.amount.compareTo(this.least) < 0) this.amount.set(this.least);
    }
  }
}
