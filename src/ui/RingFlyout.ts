import { playResourceSound } from '../audio/ResourceSound';
import { Container, Point, type Sprite } from 'pixi.js';
import { BigNumber } from '../game-data/BigNumber';
import type { HudKit } from './HudKit';
import { RewardFlight } from './rewards/RewardFlight';
import { rewardPresented } from './rewards/rewardPresented';

const walletIcons = { rings: 'ring', gems: 'gem', cash: 'cash', tickets: 'ad-ticket' } as const;
const iconsPerClaim = 8;
const maxFlights = 64;

/** How many ring icons fly for an amount: one for each whole ring, and never more than eight. */
export function ringIcons(amount: BigNumber) {
  let icons = 0;
  const threshold = BigNumber.pool();
  try {
    // Reward deltas can carry subtraction noise; use the currency's equality tolerance.
    while (icons < iconsPerClaim && amount.compareTo(threshold.set(icons + 1)) >= 0) icons++;
    return icons;
  } finally { threshold.free(); }
}

export class RingFlyout {
  readonly root = new Container({ eventMode: 'none' });
  private readonly origin = new Point();
  private readonly destination = new Point();
  private readonly center = new Point();
  private readonly flights: RewardFlight[];
  private readonly iconScale: number;
  private readonly targetScale: number;
  private pulse = 0;
  private active = 0;

  constructor(private readonly kit: HudKit, private readonly target: Sprite, private readonly currency: keyof typeof walletIcons = 'rings') {
    this.flights = Array.from({ length: iconsPerClaim }, () => this.createFlight());
    this.iconScale = this.flights[0].sprite.scale.x;
    this.targetScale = target.scale.x;
  }

  private createFlight() {
    return new RewardFlight(this.kit.icon(this.root, walletIcons[this.currency], 0, 0, 20, 0xffffff));
  }

  /** The wallet already holds the reward. Only the claim position and icon count are retained. */
  play(source: Container, amount: BigNumber) {
    const count = ringIcons(amount);
    if (!count) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (rewardPresented(this.root)) playResourceSound(this.currency, 'collect');
      return;
    }
    const bounds = source.getLocalBounds();
    this.center.set((bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2);
    this.root.toLocal(this.center, source, this.origin);
    for (let i = 0; i < count && this.active < maxFlights; i++) {
      let flight = this.flights.find(item => !item.active);
      if (!flight) {
        flight = this.createFlight();
        this.flights.push(flight);
      }
      flight.start(this.origin.x, this.origin.y, i, count, this.iconScale, this.currency === 'rings', 0, this.currency);
      this.active++;
    }
  }

  clear() {
    for (const flight of this.flights) flight.clear();
    this.active = this.pulse = 0;
    this.target.scale.set(this.targetScale);
  }

  update(dt: number) {
    let arrived = false;
    if (this.active) {
      this.center.set(0, 0);
      this.root.toLocal(this.center, this.target, this.destination);
      for (const flight of this.flights) {
        if (flight.active && flight.update(dt, this.destination.x, this.destination.y)) {
          this.active--;
          arrived = true;
        }
      }
    }
    if (arrived || this.pulse > 0) {
      this.pulse = arrived ? 1 : Math.max(0, this.pulse - dt / .2);
      this.target.scale.set(this.targetScale * (1 + .18 * this.pulse ** 2));
    }
    return arrived;
  }
}
