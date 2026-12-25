import type { Raycaster } from 'three/webgpu';
import type { DiversionEffects } from '../../game/crowd/CrowdDiversion';

export interface PackageAction {
  title: string;
  description: string;
  gemPrice?: string;
  /** Scope a purchase or rewarded receipt to this instance of the action. */
  instance?: number;
  header?: 'event';
  useActionArt?: boolean;
  count?: { singular: string; other: string; value(): number; color?: number; bold?: boolean };
  hourlyIncome?: boolean;
  bonusLabel?: string;
  videoDismissed?: string;
  hitTest?(raycaster: Raycaster): boolean;
  hitTestScreen?(x: number, y: number, viewHeight: number): boolean;
  /** Filled shapes in a 48 × 48 icon, back to front. */
  icon: readonly { color: number; points: readonly number[] }[];
}

/** Diverted passengers roam outside the door. Their trip, station and fare stay with them. */
export interface PackagePassengers {
  setEffects(effects: DiversionEffects): void;
  /** Return a tint to divert this new arrival or null to keep its usual route. */
  onArrival(handler: (() => number | null) | null): void;
  divertOne(color: number): boolean;
  divertNearby(radius: number, limit: number): number;
  /** Reserve saved riders by station. Returns the count supported by the restored trip ledger. */
  restore(count: number): number;
  restoreNext(color: number): boolean;
  readonly count: number;
  readonly available: number;
  hits(x: number, y: number, viewHeight: number): boolean;
  highlightRelease(): void;
  release(): void;
}

export interface PackageGameplay {
  /** Persistent numeric state owned by the installed behavior. */
  readonly state: Record<string, number>;
  readonly passengers: PackagePassengers;
  readonly harbor?: { readonly passengerCount: number; setSurface(geometry: import('three/webgpu').BufferGeometry): void; setTide(level: number, landingFreeboard?: number): void; tryDrown(): boolean };
  offer(action?: PackageAction): void;
  takeAction(): boolean;
  finishAction(x: number, z: number): void;
  spawnWalkers(slot: number, count: number, unitFare: string, x: number, z: number): number;
  targetWalker(out: { x: number; z: number }, nearest?: boolean, stationCrowds?: boolean): boolean;
  hitWalkers(ax: number, az: number, bx: number, bz: number, radius: number, limit: number, stationCrowds?: boolean): number;
}
