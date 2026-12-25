import { BigNumber } from '../../game-data/BigNumber';
import { remoteConfig } from '../../remote-config/RemoteConfig';
import type { BalloonHost } from '../../game/session/BalloonOffer';
import type { PlayerData } from '../../storage/PlayerSave';

export const haykBalloonKey = 'hayk_balloon_enabled';
export const haykBalloonVisitSeconds = 30;
const minimumReward = new BigNumber('1');

export interface HaykBalloonArrival {
  location: number;
  levelIndex: number;
  remainingSeconds: number;
  shown: boolean;
  /** Identifies the first flight so its bonus survives requotes and reloads. */
  firstOfferUntil?: number;
}

/** The control remains the default. A saved console override is only for local QA. */
export function haykBalloonEnabled(data: Pick<PlayerData, 'haykBalloonTestMode' | 'earlyGameEnabled'>) {
  // The combined campaign keeps Hayk even when the standalone experiment ends.
  if (data.earlyGameEnabled) return true;
  return data.haykBalloonTestMode ? data.haykBalloonTestMode === 'on' : remoteConfig.flag(haykBalloonKey, false);
}

export function readHaykBalloonArrival(raw: unknown): HaykBalloonArrival | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { location, levelIndex, remainingSeconds, shown, firstOfferUntil } = raw as Record<string, unknown>;
  if (location !== 0 || (levelIndex !== 1 && levelIndex !== 2) || typeof shown !== 'boolean'
    || typeof remainingSeconds !== 'number' || !Number.isFinite(remainingSeconds)
    || remainingSeconds < 0 || remainingSeconds > 30) return;
  if (firstOfferUntil !== undefined && (!shown || typeof firstOfferUntil !== 'number'
    || !Number.isFinite(firstOfferUntil) || firstOfferUntil <= 0)) return;
  return { location, levelIndex, remainingSeconds, shown, ...(firstOfferUntil !== undefined && { firstOfferUntil }) };
}

/** All treatment economy and first-arrival rules live here, away from the control. */
export class HaykBalloonExperiment {
  constructor(private readonly host: BalloonHost) {}

  get revealed() {
    const { location, levelIndex } = this.host.data;
    return location > 0 || levelIndex >= 1;
  }

  quote(out: BigNumber, launching = false) {
    const { data } = this.host;
    const arrival = this.currentArrival;
    let incomeSeconds = 150;
    if (data.location === 0 && (data.levelIndex === 1 || data.levelIndex === 2)) {
      const first = launching ? !arrival?.shown
        : arrival?.firstOfferUntil !== undefined && arrival.firstOfferUntil === data.balloonOffer?.until;
      if (first) incomeSeconds = data.levelIndex === 1 ? 200 : 220;
    }
    this.host.scheduledProduction(out);
    const factor = BigNumber.pool(incomeSeconds);
    out.mul(factor).mul(factor.set(this.host.incomeMultiplier)).mul(factor.set(this.host.cargoMultiplier)).round();
    factor.free();
    return out.compareTo(minimumReward) < 0 ? out.set(minimumReward) : out;
  }

  private get currentArrival() {
    const { data } = this.host;
    const arrival = data.haykBalloonArrival;
    return arrival?.location === data.location && arrival.levelIndex === data.levelIndex ? arrival : undefined;
  }

  /** undefined: ordinary cooldown; true: still waiting; false: first offer is due. */
  waitForFirst(dt: number): boolean | undefined {
    const { data } = this.host;
    if (data.location !== 0 || (data.levelIndex !== 1 && data.levelIndex !== 2)) return;
    let arrival = data.haykBalloonArrival;
    if (!arrival || arrival.location !== data.location || arrival.levelIndex !== data.levelIndex) {
      arrival = data.haykBalloonArrival = {
        location: data.location, levelIndex: data.levelIndex, remainingSeconds: 30, shown: false,
      };
      this.host.saveSoon();
    }
    if (arrival.shown) return;
    // This is the level-progress counter: exclude the first station's free rank.
    let steps = -1;
    for (const rank of data.run.stations) steps += rank;
    if (steps < (data.levelIndex === 1 ? 50 : 10)) return true;
    if (arrival.remainingSeconds > 0) {
      arrival.remainingSeconds = Math.max(0, arrival.remainingSeconds - dt);
      this.host.saveSoon();
    }
    return arrival.remainingSeconds > 1e-8;
  }

  /** Included in the same save as launch; BalloonOffer restores it if saving fails. */
  launched() {
    const { data } = this.host;
    if (data.location === 0 && (data.levelIndex === 1 || data.levelIndex === 2)) {
      const firstOfferUntil = !this.currentArrival?.shown ? data.balloonOffer?.until : undefined;
      data.haykBalloonArrival = {
        location: data.location, levelIndex: data.levelIndex, remainingSeconds: 0, shown: true,
        ...(firstOfferUntil !== undefined && { firstOfferUntil }),
      };
    }
  }
}
