import type { LevelRun } from './LevelRun';

/** The physical station, plaza and gate simulation shared by campaign and events. */
export interface SceneRun extends Pick<LevelRun, 'def' | 'revision' | 'stationLevels' | 'door' | 'motorMultiplier' |
  'flingPay' | 'walkSpeed' | 'crowdSeconds' | 'transportKinds' | 'liveWalkerLimit' |
  'outingCount' | 'outingCapacity' | 'outingSeconds' | 'walkersPerSecond' | 'passengersPerSlot' | 'groupSize' |
  'denseTraffic' | 'effects'> {
  /** Local loading-area walking speeds. The shared entrance uses walkSpeed. */
  readonly wheelParts?: Readonly<LevelRun['wheelParts']>;
  readonly stationWalkSpeeds?: readonly number[];
  readonly restingLoads?: readonly number[];
  readonly dispatch: 'clock' | 'external';
}
