import type { BigNumber } from '../../src/game-data/BigNumber';
import { formatRings } from '../../src/game-data/formatAmount';

const pair = (big: number, bigUnit: string, small: number, smallUnit: string) =>
  small ? `${big} ${bigUnit} ${small} ${smallUnit}` : `${big} ${bigUnit}`;

/** A length of time in plain words: "4.2 s", "38 s", "12 min 30 s", "1 h 52 min", "3.5 days", "14 days". */
export function duration(seconds: number): string {
  if (seconds < 10) return `${Number(seconds.toFixed(1))} s`;
  const whole = Math.round(seconds);
  if (whole < 60) return `${whole} s`;
  if (whole < 3600) return pair(Math.floor(whole / 60), 'min', whole % 60, 's');
  const minutes = Math.round(seconds / 60);
  if (minutes < 48 * 60) return pair(Math.floor(minutes / 60), 'h', minutes % 60, 'min');
  return `${Number((seconds / 86400).toFixed(1))} days`;
}

/** A plain rate, such as walkers per second, to three digits. */
export const rate = (value: number) => String(Number(value.toPrecision(3)));

/** A number of people: whole, with thousands set apart, as "1,500". */
export const headcount = (value: number) => Math.round(value).toLocaleString('en-US');

/** A ring amount. The game's own format from 1,000 up; below that, three digits, because rates are often fractions. */
export function rings(amount: BigNumber): string {
  return amount.compareToNumber(1000) < 0 ? rate(amount.toNativeFloat()) : formatRings(amount);
}

export function share(part: number): string {
  if (part > 0 && part < .005) return 'under 1%';
  return `${Math.round(part * 100)}%`;
}

/** The power of ten of an amount, for a log axis. An amount of zero has none. */
export function log10Of(amount: BigNumber): number {
  const save = amount.toSaveString();
  if (save === '0') return -Infinity;
  const split = save.indexOf('e');
  return Math.log10(Number(save.slice(0, split))) + Number(save.slice(split + 1));
}

/** An amount as a plain number for a data file, to six digits. */
export function plainAmount(amount: BigNumber): string {
  const save = amount.toSaveString();
  if (save === '0') return '0';
  const split = save.indexOf('e'), exponent = Number(save.slice(split + 1));
  const text = `${Number(save.slice(0, split)).toPrecision(6)}e${exponent}`;
  // A double holds no more than about 1e308; beyond that the text itself is the number.
  return exponent > 300 ? text : String(Number(text));
}
