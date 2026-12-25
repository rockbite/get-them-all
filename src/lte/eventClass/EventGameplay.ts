import { BigNumber } from '../../game-data/BigNumber';
import type { World } from '../../game/World';
import type { DivertedLoads } from '../../game/crowd/DiversionRestore';
import type { EventEconomy } from '../economy/EventEconomy';
import type { PackageGameplay } from './PackageGameplay';

export type { PackageAction } from './PackageGameplay';
export interface PackageProgress {
  started?: boolean;
  state: Record<string, number>;
  price?: string;
  /** Persisted instance key, including receipts from earlier clients. */
  rewardedRound?: number;
  granted?: boolean;
  quotedRings?: string;
  pendingRings?: string;
  divertedLoads?: DivertedLoads;
  /** On-disk name used on catalogs 14–17. */
  infectionLoads?: DivertedLoads;
}

export function savePackageProgress(progress: PackageProgress, readLoads?: () => DivertedLoads, catalog = 18) {
  const loads = readLoads ? readLoads() : progress.divertedLoads ?? progress.infectionLoads;
  const hasDiverted = loads && (loads.unpaid.some(Boolean) || loads.resting.some(Boolean));
  if (!hasDiverted && !progress.started && !Object.keys(progress.state).length
    && !progress.price && progress.rewardedRound === undefined && !progress.granted) return {};
  const saved = structuredClone(progress);
  delete saved.infectionLoads;
  delete saved.divertedLoads;
  if (hasDiverted) {
    // An older pinned package must still resume at the correct station after a client rollback.
    const key = catalog < 18 ? 'infectionLoads' : 'divertedLoads';
    saved[key] = structuredClone(loads);
  }
  return { packageProgress: saved };
}

export function eventGameplay(world: World, economy: EventEconomy): PackageGameplay {
  const gate = world.gate, pavement = world.plaza!.dense!;
  function readDivertedLoads() {
    const loads = pavement.divertedLoads();
    // A dispatch saves its fare ledger before the crowd receives its wake notification.
    for (let slot = 0; slot < loads.resting.length; slot++) {
      if (economy.restingLoads[slot] || !loads.resting[slot]) continue;
      loads.unpaid[slot] += loads.resting[slot];
      loads.resting[slot] = 0;
    }
    return loads;
  }
  function losePassenger(slot: number, resting: boolean) {
    if (resting) {
      economy.loseRestingWalker(slot);
      if (!economy.restingLoads[slot]) world.departManualTrip(slot);
    } else economy.transit.discard(slot, 1);
  }
  return {
    harbor: pavement?.harbor && {
      get passengerCount() { return pavement.people.length; },
      setSurface: geometry => world.setHarborSurface(geometry),
      setTide: (level, landingFreeboard) => world.setHarborTide(level, landingFreeboard),
      tryDrown: () => pavement.drownSample((slot,resting,x,z) => {
        losePassenger(slot,resting);
        economy.onDrowning?.(x+gate.offsetX,z+gate.offsetZ);
      }),
    },
    state: economy.packageProgress.state,
    passengers: {
      setEffects: style => pavement.setDiversionEffects(style),
      onArrival(handler) {
        if (handler) economy.readDivertedLoads = readDivertedLoads;
        pavement.setArrivalDiversion(handler);
      },
      divertOne(color) {
        economy.readDivertedLoads = readDivertedLoads;
        return pavement.divertOne(color);
      },
      divertNearby: (radius, limit) => pavement.divertNearby(radius, limit),
      restore(count) {
        economy.readDivertedLoads = readDivertedLoads;
        const progress = economy.packageProgress;
        const saved = progress.divertedLoads ?? progress.infectionLoads;
        const wanted = Number.isSafeInteger(count) && count > 0 ? count : 0;
        let left = wanted;
        function allocate(capacities: number[], previous?: number[]) {
          return capacities.map((capacity, slot) => {
            const requested = previous ? previous[slot] : left;
            const n = Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, capacity, left) : 0;
            left -= n;
            return n;
          });
        }
        const unpaid = allocate(economy.stationIds.map((_, i) => economy.transit.unpaid(i)), saved?.unpaid);
        const resting = allocate(economy.restingLoads, saved?.resting);
        pavement.restoreDiverted({ unpaid, resting });
        return wanted - left;
      },
      restoreNext: color => pavement.divertNextRestored(color),
      get count() { return pavement.divertedCount; },
      get available() {
        let count = 0;
        for (let slot = 0; slot < economy.stationCount; slot++)
          count += economy.transit.unpaid(slot) + economy.restingLoads[slot];
        return count;
      },
      hits: (x, y, height) => pavement.hitsDiverted(x, y, height, world.camera),
      highlightRelease: () => pavement.highlightRelease(),
      release: () => pavement.releaseDiverted(),
    },
    offer(action) {
      if (action) {
        const { gemPrice, instance } = action;
        if ((gemPrice === undefined ? instance === undefined : !/^[1-9]\d*$/.test(gemPrice)) ||
            (instance !== undefined && (!Number.isSafeInteger(instance) || instance < 1)))
          throw Error('Invalid package action price or instance');
      }
      economy.packageAction = action;
      if (!economy.packageProgress.granted) {
        economy.packageProgress.price = action?.gemPrice;
        economy.packageProgress.rewardedRound = action?.instance;
      }
    },
    takeAction() {
      if (!economy.packageProgress.granted) return false;
      delete economy.packageProgress.granted;
      return true;
    },
    finishAction(x: number, z: number) {
      const rings = economy.finishPackageIncome();
      if (rings) economy.onPackageIncome?.(x, z, rings);
    },
    spawnWalkers(slot: number, count: number, unitFare: string, x: number, z: number) {
      if (!/^(0|[1-9]\d*)$/.test(unitFare) || !Number.isFinite(x) || !Number.isFinite(z))
        throw Error('Invalid package walker fare or position');
      const fare = new BigNumber(unitFare);
      if (
        !Number.isSafeInteger(count) ||
        count < 1 ||
        fare.compareToNumber(0) < 0 ||
        !Number.isInteger(slot) ||
        slot < 0 ||
        slot >= economy.stationCount
      )
        throw Error('Invalid package walker release');
      const sent = pavement.unload(slot, count, false, { x: x - gate.offsetX, z: z - gate.offsetZ });
      economy.transit.addWalkers(slot, sent, fare);
      return sent;
    },
    targetWalker(out: { x: number; z: number }, nearest = false, stationCrowds = false) {
      out.x -= gate.offsetX;
      out.z -= gate.offsetZ;
      const found = pavement.target(out, nearest, stationCrowds);
      out.x += gate.offsetX;
      out.z += gate.offsetZ;
      return found;
    },
    hitWalkers(ax: number, az: number, bx: number, bz: number, radius: number, limit: number, stationCrowds = false) {
      return pavement.removeInBeam(
        ax - gate.offsetX,
        az - gate.offsetZ,
        bx - gate.offsetX,
        bz - gate.offsetZ,
        radius,
        limit,
        losePassenger,
        stationCrowds,
      );
    },
  };
}
