import progression from '../../src/game/data/progression.json';

/** Every number the scripted players use. Change them here: nothing else in the simulation holds one. */
export const config = {
  /** How fast a cranking player circles the door, in pointer turns per second. */
  handTurnsPerSecond: 1.5,
  /** The level, counted from 1, on which ads start: the income boost and the balloon. Levels before it show none. */
  adsFromLevel: 2,
  /** The boost multiplies all ring income by this. */
  boostMultiplier: 2,
  /** A balloon pays this many seconds of what the stations produce. */
  balloonSeconds: progression.balloonIdleIncomeSeconds * progression.balloonIdleIncomeFraction,
  /** Seconds from one balloon to the next. */
  balloonEvery: progression.balloonSpawnSeconds,
  /**
   * Legacy fixture journey time. Campaign levels read the measured station and pace exposures.
   */
  secondsOnTheWay: 8,
  /** A level still unfinished after this many simulated seconds is reported as not finished. */
  giveUpAfter: 14 * 24 * 3600,
  /**
   * True: while saving for the best-value purchase, a player also buys anything that pays for
   * itself before that purchase would be reached. False: the bare rule, where the player buys
   * nothing until the best-value purchase is affordable, however long that takes.
   */
  buysOnTheWay: true,
  /** pacing.md's starting targets: the longest a player should go without a beat of at least this size, in seconds. */
  beatTargets: { small: 60, medium: 180, large: 360 },
};

export interface Player {
  id: 'free' | 'boost' | 'engaged';
  name: string;
  about: string;
  /** Has the income boost running whenever ads are on. */
  boost: boolean;
  /** Collects every balloon whenever ads are on. */
  balloons: boolean;
  /**
   * True: cranks whenever the hand passes more than the motor.
   * False: cranks only until the motor alone passes what the stations send, or what the hand
   * could pass, and then never again.
   */
  alwaysCranks: boolean;
}

/** The three players. They buy by the same rule and differ only in these switches. */
export const players: readonly Player[] = [
  { id: 'free', name: 'No ads', about: 'Watches no ads. Cranks by hand until the motor takes over, then leaves the door alone.',
    boost: false, balloons: false, alwaysCranks: false },
  { id: 'boost', name: 'Boost', about: 'As No ads, with the income boost always running once ads start.',
    boost: true, balloons: false, alwaysCranks: false },
  { id: 'engaged', name: 'Engaged', about: 'As Boost, and also cranks whenever the hand beats the motor and collects every balloon.',
    boost: true, balloons: true, alwaysCranks: true },
];
