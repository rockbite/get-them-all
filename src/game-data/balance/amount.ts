import { BigNumber } from '../BigNumber';
/** Authored decimal or lossless save notation, without passing the amount through a native number. */
export function balanceAmount(text: string): BigNumber {
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?(?:e(-?\d{1,6}))?$/.exec(text);
  if (!match || text.length > 4096) throw Error('Invalid balance amount.');
  const digits = match[1] + (match[2] ?? '');
  const first = digits.search(/[1-9]/);
  if (first < 0) return new BigNumber();
  const significant = digits.slice(first).replace(/0+$/, '');
  const exponent = Number(match[3] ?? 0) + match[1].length - first - 1;
  return BigNumber.fromSaveString(significant[0] + (significant.length > 1 ? '.' + significant.slice(1) : '') + 'e' + exponent);
}
