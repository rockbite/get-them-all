import { FlywheelDrive, maxExtraFraction } from './FlywheelDrive';

export interface HandCrankSettings { gearRatio: number; rating: number; }

/** Shared campaign crank sampling, shaft limit and flywheel response. Signed input supports puzzle doors. */
export class HandCrankDrive {
  private readonly momentum = new FlywheelDrive();
  private pending = 0;
  private seconds = 0;
  private direction = 1;
  speed = 0;
  travel = 0;
  meterRange = 0;

  reset() {
    this.momentum.reset();
    this.pending = this.seconds = this.speed = this.travel = this.meterRange = 0;
    this.direction = 1;
  }

  crank(delta: number, seconds: number, gearRatio: number) {
    if (!delta) return;
    const direction = Math.sign(delta);
    if (direction !== this.direction) { this.reset(); this.direction = direction; }
    this.pending += Math.abs(delta) / gearRatio;
    this.seconds = Math.min(.05, this.seconds + Math.max(0, seconds));
  }

  step(dt: number, motor: number, rating: number, coast: number, flywheel: boolean) {
    const hand = this.seconds > dt ? this.pending * dt / this.seconds : this.pending;
    this.seconds = Math.max(0, this.seconds - dt);
    this.pending -= hand;
    this.travel = hand * this.direction;
    const handRoom = Math.max(0, rating - motor);
    this.meterRange = handRoom + (flywheel ? rating * maxExtraFraction : 0);
    const speed = flywheel ? this.momentum.step(dt, hand / dt, motor, rating, coast)
      : Math.min(handRoom, Math.max(hand / dt, coast ? Math.abs(this.speed) * Math.exp(-dt / coast) : 0));
    this.speed = speed * this.direction;
    return this.speed;
  }
}
