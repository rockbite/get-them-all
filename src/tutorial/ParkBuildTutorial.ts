import { BigNumber } from '../game-data/BigNumber';
import { parkAttractions } from '../game/park/ParkCatalog';

export type ParkBuildTutorialStep = 'waiting' | 'arriving' | 'ready' | 'complete';
export type ParkBuildTutorialTarget = 'marker' | 'purchase' | null;

interface ParkBuildProgress {
  readonly parkBuildTutorial: ParkBuildTutorialStep;
  readonly gems: BigNumber;
  parkParts(id: number): number;
}

/** One saved milestone, with the visible step following the actual construction dialog. */
export class ParkBuildTutorial {
  static readonly attraction = parkAttractions[0];

  constructor(private readonly progress: ParkBuildProgress) {}

  static read(value: unknown, firstPartBuilt: boolean): ParkBuildTutorialStep {
    if (value !== undefined && value !== 'waiting' && value !== 'arriving' && value !== 'ready' && value !== 'complete')
      throw Error('Invalid saved park build tutorial');
    // Older saves with a purchased part have already learned this action.
    return firstPartBuilt ? 'complete' : value ?? 'waiting';
  }

  static afterRescue(step: ParkBuildTutorialStep, gems: BigNumber): ParkBuildTutorialStep {
    return step === 'waiting' && this.affordable(gems) ? 'arriving' : step;
  }

  private static affordable(gems: BigNumber) {
    const balance = BigNumber.pool(gems), price = BigNumber.pool(this.attraction.parts[0].cost);
    try { return balance.compareTo(price) >= 0; }
    finally { balance.free(); price.free(); }
  }

  private get pending() {
    return this.progress.parkBuildTutorial !== 'complete' && this.progress.parkParts(ParkBuildTutorial.attraction.id) === 0;
  }

  get returnPage(): 'build' | 'rescue' {
    return this.pending && !ParkBuildTutorial.affordable(this.progress.gems) ? 'rescue' : 'build';
  }

  target(dialogOpen: boolean): ParkBuildTutorialTarget {
    if (!this.pending || this.progress.parkBuildTutorial !== 'ready' || !ParkBuildTutorial.affordable(this.progress.gems)) return null;
    return dialogOpen ? 'purchase' : 'marker';
  }
}
