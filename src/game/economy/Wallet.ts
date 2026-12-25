import { BigNumber } from '../../game-data/BigNumber';

/**
 * BigNumber arithmetic leaves float noise: 10 - 4 is held as 5.999999999999999.
 * Amounts this close, as a share of the price, count as the same amount. It is
 * the difference formatAmount's twelve digits cannot show, so a balance that
 * prints at or above a price can always pay it.
 */
const noise = 1e-11;

/**
 * A BigNumber of 1e8 or more keeps eleven digits. A walker's payment below the
 * balance's eleventh digit would be rounded to nothing or rounded up, on every
 * walker. So income waits beside the balance until it is this share of it, and
 * is then added in one step. The step rounds too, by less than one part in
 * 20,000 of what it adds.
 */
const addedFrom = 1e-6;

/** The player's rings. */
export class Wallet {
  /**
   * Live. Read it freely; only the wallet changes it. It is never more than
   * the player has, and trails it by the income still waiting to be added:
   * less than a millionth of the balance. `canAfford` and `toSave` count that too.
   */
  readonly rings: BigNumber;
  /** Income not yet added to `rings`. */
  private readonly waiting = new BigNumber();

  /** `saved` is the text from `toSave`. Without it the wallet starts empty. */
  constructor(saved?: string) {
    this.rings = saved === undefined ? new BigNumber() : BigNumber.fromSaveString(saved);
    if (this.rings.compareToNumber(0) < 0) throw new Error(`A saved balance cannot be below zero: "${saved}"`);
  }

  canAfford(price: BigNumber | undefined) {
    if (price === undefined) return false;
    const least = BigNumber.pool(price).mul(1 - noise), all = BigNumber.pool(this.rings).add(this.waiting);
    const enough = !all.lessThen(least);
    least.free();
    all.free();
    return enough;
  }

  /** Pays the price, or returns false and takes nothing when the wallet is short. */
  spend(price: BigNumber) {
    if (!this.canAfford(price)) return false;
    this.addWaiting();
    // sub leaves a remainder far smaller than the balance denormalized, and it then compares as if
    // it were large. Dividing renormalizes it. A remainder of noise below zero is zero.
    this.rings.sub(price).div(1);
    if (this.rings.compareToNumber(0) < 0) this.rings.set(0);
    return true;
  }

  earn(amount: BigNumber) {
    this.waiting.add(amount);
    const least = BigNumber.pool(this.rings).mul(addedFrom);
    if (!this.waiting.lessThen(least)) this.addWaiting();
    least.free();
  }

  setBalance(amount: BigNumber) {
    this.rings.set(amount);
    this.waiting.set(0);
  }

  balance(out: BigNumber) {
    return out.set(this.rings).add(this.waiting);
  }

  toSave() {
    const all = this.balance(BigNumber.pool()), text = all.toSaveString();
    all.free();
    return text;
  }

  private addWaiting() {
    this.rings.add(this.waiting);
    this.waiting.set(0);
  }
}
