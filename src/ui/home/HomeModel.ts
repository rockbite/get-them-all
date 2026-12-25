import type { BigNumber } from '../../game-data/BigNumber';
import type { BuildModel } from './BuildScreen';

export type RescueLevelStatus = 'locked' | 'available' | 'completed';

/** The home presentation reads progression without owning saves or gameplay. */
export interface HomeModel extends BuildModel {
  readonly gems: BigNumber;
  readonly completedCount: number;
  readonly revision: number;
  readonly profileName?: string;
  status(id: number): RescueLevelStatus;
  bestRescued(id: number): number | undefined;
}

export interface HomeCallbacks {
  openLevel(id: number): void;
  buildParkPart(id: number, part: string): boolean;
  grantParkHappiness(amount: BigNumber): void;
  setProfileName?(name: string): void;
}
