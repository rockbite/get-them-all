import { onInputInterrupted } from '#rules/GameActivity';

// Repopulation and Dinosaur Keepers use this cubic 100–30 ms ramp over 60 purchases.
// Here an upgrade has 4–15 levels, so the ramp reaches full speed after six purchases.
const firstIntervalMs = 100;
const fastestIntervalMs = 30;
const purchasesToFullSpeed = 6;

export class UpgradeHold {
  private purchase?: () => boolean;
  private purchases = 0;
  private elapsedMs = 0;

  get held() { return !!this.purchase; }
  /** Zero for a tap or the first purchase of a hold. */
  get repeatIndex() { return Math.max(0, this.purchases - 1); }

  constructor(signal: AbortSignal) {
    onInputInterrupted(() => this.cancel(), signal);
    signal.addEventListener('abort', () => this.cancel(), { once: true });
  }

  start(purchase: () => boolean) {
    this.purchase = purchase;
    this.purchases = this.elapsedMs = 0;
  }

  release() {
    const tap = this.purchases === 0 ? this.purchase : undefined;
    this.cancel();
    tap?.();
  }

  update(dt: number) {
    if (!this.purchase) return;
    this.elapsedMs += dt * 1000;
    const progress = Math.min(1, this.purchases / purchasesToFullSpeed);
    const interval = firstIntervalMs + (fastestIntervalMs - firstIntervalMs) * progress ** 3;
    if (this.elapsedMs < interval) return;
    this.elapsedMs = 0;
    this.purchases++;
    if (!this.purchase()) this.cancel();
  }

  cancel() { this.purchase = undefined; }
}
