import { BigNumber } from '../../game-data/BigNumber';

/** Per-attempt receipt, retained after analytics consumes its own credited amount. */
export class RescueResultReward {
  readonly previous = new BigNumber();
  readonly added = new BigNumber();

  begin(paidBest: BigNumber) {
    this.previous.set(paidBest);
    this.added.set(0);
  }

  /** Call only after the wallet transaction succeeds, including background checkpoints. */
  credit(amount: BigNumber) { this.added.add(amount); }

  preview(current: BigNumber, buffered: BigNumber, paid: BigNumber, out: BigNumber) {
    out.set(current.compareTo(buffered) > 0 ? current : buffered);
    if (out.compareTo(paid) > 0) out.sub(paid);
    else out.set(0);
    return out.add(this.added);
  }
}
