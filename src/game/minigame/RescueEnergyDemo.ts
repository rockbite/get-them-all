import type { SceneArt } from '../batch/SceneArt';
import type { SceneSettings } from '../settings';
import { RescueEnergy } from './RescueEnergy';
import { RescueTurnDemo, turnDemoStage, type TurnBeats } from './RescueTurnDemo';

/** Two quarter turns. The first moves both groups; the second only has to finish the job. */
export const energyBeats: TurnBeats = { turns: [1.3, 3.5], turnTime: .9, walkTime: .85, cheer: 5.45, end: 6.4,
  stills: [{ from: 0, show: 0 }, { from: 1.3, show: 2.3 }, { from: 3.5, show: 4.5 }, { from: 5.4, show: 6.4 }] };
/** The charge the lesson starts with: enough for its two turns and one to spare. */
export const energyDemoCharge = 3;

/** One door carries two groups to the exit while the battery pays for each quarter turn. */
export class RescueEnergyDemo extends RescueTurnDemo {
  constructor() { super(energyBeats); }
  /** Charge left after the turning shown so far. */
  get remaining() {
    const energy = new RescueEnergy(energyDemoCharge);
    energy.spend(this.angle);
    return energy.remaining;
  }
}

export const energyDemoStage = (art: SceneArt, settings: SceneSettings, demo: RescueEnergyDemo) => turnDemoStage(art, settings, demo);
