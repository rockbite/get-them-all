import { balance } from '#rules/UpgradeCatalog';

export const maxExtraFraction = .40;
export const normalCrankSpeed = (bladeRating: number, gear: number) => bladeRating * (1 + gear * balance.handTopPerGear);

/** Excess crank speed has diminishing returns above the normal hand + motor rating. */
export function extraHandTarget(input: number, handRoom: number, rating: number) {
  const excess = Math.max(0, input - handRoom);
  return rating * maxExtraFraction * (excess / (2 * rating + excess));
}

function approach(current: number, target: number, dt: number, buildup: number, coast: number) {
  if (current < target) return current + (target - current) * -Math.expm1(-dt / buildup);
  // Flywheel drag is proportional to speed, plus a small constant friction.
  return Math.max(target, current + (current + .03 * coast) * Math.expm1(-dt / coast));
}

/** Both contributions carry through release. A slower hand can maintain speed as the wheel winds down. */
export class FlywheelDrive {
  private normal = 0;
  private extra = 0;

  reset() { this.normal = this.extra = 0; }

  step(dt: number, input: number, motor: number, rating: number, coast: number) {
    const handRoom = Math.max(0, rating - motor);
    this.normal = approach(this.normal, Math.min(input, handRoom), dt, .45, coast);
    this.extra = approach(this.extra, extraHandTarget(input, handRoom, rating), dt, 2.5, Math.min(4, coast));
    return this.normal + this.extra;
  }
}
