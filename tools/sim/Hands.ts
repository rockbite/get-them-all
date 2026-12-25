import { campaignSuppliedWheelCapacity } from './supplied-wheel';
import { sparseWheelCapacity } from '../../src/game/economy/DoorCapacity';
import type { LevelRun } from '../../src/game/economy/LevelRun';
import { config, type Player } from './config';

export function serviceCapacity(run: LevelRun, handTurnsPerSecond = 0) {
  return run.def.campaign
    ? campaignSuppliedWheelCapacity(run.door, handTurnsPerSecond, run.motorMultiplier, run.walkSpeed, run.wheelParts)
    : sparseWheelCapacity(run.def, run.door, handTurnsPerSecond, run.motorMultiplier);
}

/** When one player cranks the door, and what the door passes for them. */
export class Hands {
  /** The player is cranking now. Set by `capacity`. */
  cranking = false;
  /** A player who lets the motor take over never cranks again. */
  private retired = false;

  constructor(private readonly player: Player) {}

  /**
   * Walkers per second the door passes right now. Call it at the start of the level and after
   * every purchase: this is also where a player decides to stop cranking.
   */
  capacity(run: LevelRun): number {
    const motor = serviceCapacity(run), hand = serviceCapacity(run, config.handTurnsPerSecond);
    if (this.player.alwaysCranks) {
      this.cranking = hand > motor;
    } else {
      if (motor >= Math.min(run.totalSlotsPerSecond, hand)) this.retired = true;
      this.cranking = !this.retired;
    }
    return this.cranking ? hand : motor;
  }

  /**
   * Walkers per second the player counts on when judging what a purchase is worth. A player who
   * means to stop cranking judges by the motor alone, even while still cranking: that is what
   * makes them buy the motor that lets them stop.
   */
  planned(run: LevelRun): number {
    const motor = serviceCapacity(run);
    return this.player.alwaysCranks ? Math.max(motor, serviceCapacity(run, config.handTurnsPerSecond)) : motor;
  }
}
