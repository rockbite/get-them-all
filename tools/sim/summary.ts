import type { BigNumber } from '../../src/game-data/BigNumber';
import { config, type Player } from './config';
import { duration, headcount, rate, rings, share } from './format';
import { beatSizes, type BeatSize } from './purchases';
import type { Moment, Played } from './simulate';

/** A stretch of the level, in seconds since it started. */
export interface Gap { seconds: number; from: number; to: number }

/** The beat sizes a longest gap is worked out for. For `tick` that is the longest wait between any two purchases. */
export const gapSizes = ['tick', 'small', 'medium', 'large'] as const;
export type GapSize = typeof gapSizes[number];

/** How one player's run through a level went. */
export interface Stats {
  played: Played;
  /** The level as it stood at the end. */
  end: Moment;
  doorLimitedShare: number;
  /** Share of the walkers the stations sent that the door did not let through. */
  heldBackShare: number;
  crankingShare: number;
  /** Undefined when the run bought nothing. */
  topPrice: BigNumber | undefined;
  peakRings: BigNumber;
  medianWait: number;
  /** The longest stretch with no beat of this size or bigger. */
  longestWithout: Record<GapSize, Gap>;
}

function longestWithout(played: Played, size: BeatSize): Gap {
  const least = beatSizes.indexOf(size), longest = { seconds: 0, from: 0, to: 0 };
  let from = 0;
  function close(to: number) {
    if (to - from > longest.seconds) Object.assign(longest, { seconds: to - from, from, to });
    from = to;
  }
  for (const bought of played.bought) if (beatSizes.indexOf(bought.beat) >= least) close(bought.time);
  // A level that was not finished ends in an open gap.
  close(played.seconds);
  return longest;
}

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function measure(played: Played): Stats {
  const { bought, start, seconds } = played;
  let topPrice: BigNumber | undefined, peakRings = start.ringsPerSecond;
  for (const step of bought) {
    if (!topPrice || topPrice.lessThen(step.price)) topPrice = step.price;
    if (peakRings.lessThen(step.ringsPerSecond)) peakRings = step.ringsPerSecond;
  }
  return {
    played,
    end: bought[bought.length - 1] ?? start,
    doorLimitedShare: seconds ? played.doorLimitedSeconds / seconds : 0,
    heldBackShare: played.walkersSent ? 1 - played.walkersPassed / played.walkersSent : 0,
    crankingShare: seconds ? played.crankingSeconds / seconds : 0,
    topPrice,
    peakRings,
    medianWait: median(bought.map(step => step.waited)),
    longestWithout: {
      tick: longestWithout(played, 'tick'), small: longestWithout(played, 'small'),
      medium: longestWithout(played, 'medium'), large: longestWithout(played, 'large'),
    },
  };
}

/** One line of the summary table: a measure, and its value for one player. */
export interface Row {
  name: string;
  /** `boost` is the Boost player's run of the same level, for comparison. */
  cell(stats: Stats, boost: Stats): string;
}

const withoutRow = (size: 'small' | 'medium' | 'large'): Row => ({
  name: `Longest wait for a ${size} beat or bigger (target about ${duration(config.beatTargets[size])})`,
  cell: stats => duration(stats.longestWithout[size].seconds),
});

export const rows: readonly Row[] = [
  { name: 'Time to finish', cell: ({ played }) => played.finished ? duration(played.seconds) : `not finished after ${duration(played.seconds)}` },
  { name: 'Time against Boost', cell: ({ played }, boost) => played.finished && boost.played.finished ? `x${(played.seconds / boost.played.seconds).toFixed(2)}` : '-' },
  { name: 'Door is the limit, share of the time', cell: stats => share(stats.doorLimitedShare) },
  { name: 'Walkers the door held back, share of all sent', cell: stats => share(stats.heldBackShare) },
  { name: 'Cranking by hand, share of the time', cell: stats => share(stats.crankingShare) },
  { name: 'Walkers per second the stations send at the end', cell: stats => rate(stats.end.sent) },
  { name: 'Wheel slots per second at the end', cell: stats => rate(stats.end.doorCapacity) },
  { name: 'Group size at the end, people per walker', cell: stats => rate(stats.end.people / stats.end.sent) },
  { name: 'Largest crowd on screen, people', cell: stats => headcount(stats.played.largestCrowd) },
  { name: 'Crowd target of the level, people', cell: stats => headcount(stats.played.def.crowdTarget) },
  { name: 'Largest price paid, rings', cell: stats => stats.topPrice ? rings(stats.topPrice) : '-' },
  { name: 'Most rings per second', cell: stats => rings(stats.peakRings) },
  { name: 'Purchases', cell: stats => String(stats.played.bought.length) },
  { name: 'Median wait between purchases', cell: stats => duration(stats.medianWait) },
  { name: 'Longest wait between purchases', cell: stats => duration(stats.longestWithout.tick.seconds) },
  withoutRow('small'), withoutRow('medium'), withoutRow('large'),
];

/** One player's run among those of a level. */
export function statsOf(level: readonly Stats[], id: Player['id']): Stats {
  const found = level.find(stats => stats.played.player.id === id);
  if (!found) throw new Error(`The level was not played by the "${id}" player`);
  return found;
}

export function levelTitle({ played }: Stats) {
  const { def } = played, count = def.stations.length;
  return `Level ${played.level}: ${count} station${count === 1 ? '' : 's'}, up to station level ${def.maxStationLevel}`;
}

/** The summary of every level as plain text, for the terminal. `levels[n]` holds one entry per player. */
export function summaryText(levels: readonly (readonly Stats[])[], players: readonly Player[]): string {
  const lines: string[] = [];
  const nameWidth = Math.max(...rows.map(row => row.name.length)) + 2;
  for (const level of levels) {
    const boost = statsOf(level, 'boost');
    const cells = rows.map(row => level.map(stats => row.cell(stats, boost)));
    const widths = players.map((player, k) => Math.max(player.name.length, ...cells.map(row => row[k].length)) + 2);
    lines.push(levelTitle(level[0]), ''.padEnd(nameWidth) + players.map((player, k) => player.name.padEnd(widths[k])).join('').trimEnd());
    rows.forEach((row, r) => lines.push(row.name.padEnd(nameWidth) + cells[r].map((cell, k) => cell.padEnd(widths[k])).join('').trimEnd()));
    for (const { played } of level) {
      if (played.stopped) lines.push(`${played.player.name} did not finish. ${played.stopped}`);
      lines.push(`${played.player.name} left unbought: ${played.unbought.join('; ') || 'nothing'}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
