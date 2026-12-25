import { BigNumber } from '../../src/game-data/BigNumber';
import { steadyFlow, type Flow } from '../../src/game/economy/Flow';
import { LevelRun } from '../../src/game/economy/LevelRun';
import type { LevelDef } from '../../src/game/economy/types';
import { Wallet } from '../../src/game/economy/Wallet';
import { config, type Player } from './config';
import { duration } from './format';
import { Hands } from './Hands';
import { choose } from './policy';
import { buy, describe, leftUnbought, priceOf, type BeatSize } from './purchases';

/** What the level is doing between two purchases. */
export interface Moment {
  /** Income, with the boost. */
  ringsPerSecond: BigNumber;
  /** Walkers per second the stations send. */
  sent: number;
  /** Walkers per second that get through the door. */
  passed: number;
  /** Wheel slots per second the door can pass, by motor or by hand, whichever the player is using. */
  doorCapacity: number;
  doorLimited: boolean;
  cranking: boolean;
  /** People per second the stations send: each walker counts for its station's group. */
  people: number;
  /** People the plaza can hold: the level's crowdSeconds of what the stations send. */
  crowdCapacity: number;
  /** Steady-state on-route figures throughout the venue. Queued inventory has separate capacity. */
  crowd: number;
}

/** One purchase, and the level as it runs from then until the next. */
export interface Bought extends Moment {
  /** Seconds since the level started. */
  time: number;
  /** Seconds since the purchase before it. */
  waited: number;
  label: string;
  beat: BeatSize;
  price: BigNumber;
}

/** One player's run through one level. */
export interface Played {
  /** Counted from 1. */
  level: number;
  def: LevelDef;
  player: Player;
  start: Moment;
  bought: Bought[];
  finished: boolean;
  /** When the level was finished, or when the simulation stopped. */
  seconds: number;
  /** Why the level was not finished. */
  stopped?: string;
  doorLimitedSeconds: number;
  crankingSeconds: number;
  /** Walkers the stations sent, and those of them the door let through. */
  walkersSent: number;
  walkersPassed: number;
  /** The most people alive for any stretch of the level. */
  largestCrowd: number;
  /** What was still on sale at the end. */
  unbought: string[];
}

/**
 * Plays one level from the game's rule classes. Income is steady between purchases, so time
 * jumps from one purchase to the next: the wait is the shortfall divided by the income.
 * Each level starts with an empty wallet.
 */
export function playLevel(def: LevelDef, level: number, player: Player): Played {
  const run = new LevelRun(def), wallet = new Wallet(), hands = new Hands(player);
  const ads = level >= config.adsFromLevel, balloons = ads && player.balloons;
  const boost = ads && player.boost ? config.boostMultiplier : 1;
  const flow: Flow = { admitted: [], walkers: 0, doorLimited: false };
  const plannedFlow: Flow = { admitted: [], walkers: 0, doorLimited: false };
  const amount = new BigNumber(), price = new BigNumber(), remaining = new BigNumber();

  function moment(): Moment {
    const doorCapacity = hands.capacity(run), ringsPerSecond = new BigNumber();
    steadyFlow(run, doorCapacity, flow, ringsPerSecond);
    ringsPerSecond.mul(boost);
    let people = 0;
    for (let station = 0; station < run.stationLevels.length; station++) people += run.peoplePerSecond(station);
    const crowdCapacity = run.crowdCapacity;
    // The campaign uses measured lifetimes for each route and walking pace.
    // If the door limits flow, this estimates the moving traffic it can sustain.
    // Riders waiting in an actual pileup require a World replay.
    const visible = BigNumber.pool();
    const contribution = BigNumber.pool();
    if (def.campaign) {
      for (let i = 0; i < flow.admitted.length; i++) {
        visible.add(contribution.set(flow.admitted[i]).mul(run.walkerLifetime(i)));
      }
    }
    const crowd = def.campaign ? visible.round().toNativeInt()
      : flow.doorLimited ? crowdCapacity : config.secondsOnTheWay * people;
    visible.free();
    contribution.free();
    return {
      ringsPerSecond, sent: run.totalWalkersPerSecond, passed: flow.walkers, doorCapacity, doorLimited: flow.doorLimited, cranking: hands.cranking,
      people, crowdCapacity, crowd,
    };
  }
  function planned(state: LevelRun, out: BigNumber) {
    steadyFlow(state, hands.planned(state), plannedFlow, out);
    return out.mul(boost);
  }

  const played: Played = {
    level, def, player, start: moment(), bought: [], finished: false, seconds: 0,
    doorLimitedSeconds: 0, crankingSeconds: 0, walkersSent: 0, walkersPassed: 0, largestCrowd: 0, unbought: [],
  };
  let now = played.start, lastBuy = 0, nextBalloon = config.balloonEvery;

  // Credit the elapsed interval directly. At high income a purchase can take
  // less time than the precision of the accumulated level clock.
  function runFor(seconds: number, earned?: BigNumber) {
    wallet.earn(earned ?? amount.set(now.ringsPerSecond).mul(seconds));
    if (now.doorLimited) played.doorLimitedSeconds += seconds;
    if (now.cranking) played.crankingSeconds += seconds;
    played.walkersSent += now.sent * seconds;
    played.walkersPassed += now.passed * seconds;
    // A crowd that lasted no time, between two purchases made in the same instant, was never sustained.
    if (seconds > 0) played.largestCrowd = Math.max(played.largestCrowd, now.crowd);
    played.seconds += seconds;
  }
  function stop(why?: string) {
    played.finished = why === undefined;
    played.stopped = why;
    played.unbought = leftUnbought(run);
    return played;
  }

  for (;;) {
    const purchase = choose(run, planned, wallet.rings);
    const { label, beat } = describe(run, purchase);
    price.set(priceOf(run, purchase));

    while (!wallet.canAfford(price)) {
      const earning = now.ringsPerSecond.compareToNumber(0) > 0;
      if (!earning && !balloons) return stop(`Nothing gets through the door, so "${label}" can never be paid for.`);
      // At a purchase event the earned amount is already known. Keep that amount
      // exact instead of converting a sub-nanosecond wait back into currency.
      remaining.set(price).sub(wallet.balance(amount)).div(1);
      const wait = earning ? amount.set(remaining).div(now.ringsPerSecond).toNativeFloat() : Infinity;
      const balloon = balloons && played.seconds + wait >= nextBalloon;
      const until = balloon ? nextBalloon : played.seconds + wait;
      if (!(until <= config.giveUpAfter)) {
        runFor(config.giveUpAfter - played.seconds);
        return stop(`Still saving for "${label}" after ${duration(config.giveUpAfter)}.`);
      }
      runFor(balloon ? nextBalloon - played.seconds : wait, balloon ? undefined : remaining);
      if (balloon) {
        wallet.earn(run.productionPerSecond(amount).mul(config.balloonSeconds * boost));
        nextBalloon += config.balloonEvery;
      } else if (!wallet.canAfford(price)) {
        throw new Error(`${def.id}: the wallet cannot pay for "${label}" after waiting for it`);
      }
    }

    if (purchase.kind === 'finish') price.set(0);
    if (!wallet.spend(price)) throw new Error(`${def.id}: the wallet refused to pay for "${label}"`);
    buy(run, purchase);
    now = moment();
    played.bought.push({ ...now, time: played.seconds, waited: played.seconds - lastBuy, label, beat, price: new BigNumber().set(price) });
    lastBuy = played.seconds;
    if (purchase.kind === 'finish') return stop();
  }
}
