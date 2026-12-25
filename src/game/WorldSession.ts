import type { SuperDoorEffect } from './Gate';
import type { BigNumber } from '../game-data/BigNumber';
import type { SceneRun } from './economy/SceneRun';
import type { LevelRun } from './economy/LevelRun';
import type { Walker } from './crowd/DoorTraffic';
import type { PlazaSnapshot } from './stations/PlazaQueue';
import type { stationLayout } from './stations/StationLayout';

/**
 * Everything the world reads from the session or calls on it. GameSession provides it.
 * The seam is described in docs/eatventure-plan/architecture.md.
 */
interface SharedWorldSession {
  readonly activeSuperDoor?: Readonly<SuperDoorEffect>;
  readonly simulationPaused?: boolean;
  readonly drainingLevel?: boolean;
  /** `stationCredit` is the walkers each station starts out holding, one entry per station. */
  readonly data: { readonly stationCredit: readonly number[]; readonly plaza?: PlazaSnapshot };
  readonly away: { recordInput(): void };
  /** Undefined when no balloon offer is live. */
  readonly balloonOfferAmount: BigNumber | undefined;
  readonly balloonOfferUntil: number;
  /** Once per fixed step. */
  tick(dt: number): void;
}

export interface CampaignWorldSession extends SharedWorldSession {
  readonly ownsFares?: false;
  readonly landmarkCity?: number;
  readonly vault?: { effect(id: 'vip' | 'piggy'): number };
  /** Active multiplier sampled at the physical exit. Default is the ordinary fare. */
  readonly doorIncomeMultiplier?: number;
  readonly run: LevelRun;
  admit(x: number, z: number, fling: boolean, person: Walker, fare: BigNumber): void;
}

export interface EventWorldSession extends SharedWorldSession {
  readonly ownsFares: true;
  readonly economy: {
    manualTripProgress(slot: number): number | undefined;
    cycleSeconds(slot: number): number;
  };
  readonly run: SceneRun;
  readonly venue: Parameters<typeof stationLayout>[0];
  admit(x: number, z: number, fling: boolean, person: Walker): void;
}

export type WorldSession = CampaignWorldSession | EventWorldSession;
