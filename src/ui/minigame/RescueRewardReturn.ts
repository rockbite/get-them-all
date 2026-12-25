import { Container, Rectangle } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import type { RingFlyout } from '../RingFlyout';

/** Keep credited puzzle gems until the campaign HUD has returned from its venue transition. */
export class RescueRewardReturn {
  readonly root = new Container({ label: 'Puzzle reward origin', eventMode: 'none', boundsArea: new Rectangle(-1, -1, 2, 2) });
  private readonly amount = new BigNumber();

  constructor(private readonly flight: Pick<RingFlyout, 'play'>) {}

  queue(amount: BigNumber) { this.amount.add(amount); }

  update(ready: boolean, height: number, top: number, bottom: number) {
    if (!ready || this.amount.compareTo(BigNumber.ZERO) <= 0) return;
    this.root.position.set(195, top + (height - top - bottom) / 2);
    this.flight.play(this.root, this.amount);
    this.amount.set(0);
  }
}
