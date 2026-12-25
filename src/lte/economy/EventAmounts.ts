import { BigNumber as Decimal } from '../../../vendor/lte-runner/src/runtime';
import { BigNumber } from '../../game-data/BigNumber';

export { Decimal };
export type Exact = InstanceType<typeof Decimal>;
export type Rounding = 'down' | 'up' | 'nearest';
export function exactToSave(value: Exact) {
  return value.toFixed();
}
export function exactFromSave(text: string) {
  if (!/^(0|[1-9]\d*)(\.\d+)?$/.test(text)) throw new Error('Invalid saved event amount');
  return new Decimal(text);
}
const scale = new BigNumber();
export function toGame(value: Exact, out: BigNumber, rounding: Rounding = 'down') {
  if (value.isZero()) return out.set(0);
  const mode = rounding === 'down' ? Decimal.ROUND_DOWN : rounding === 'up' ? Decimal.ROUND_UP : Decimal.ROUND_HALF_UP;
  const [digits, exponent] = value.toExponential(10, mode).split('e').map(Number);
  out.set(digits).mul(scale.setLog10(exponent));
  // The campaign snap uses a native mantissa. An exact grid point may land one
  // floating-point ULP past the quote; move one display unit toward the safe side.
  const represented = new Decimal(out.toSaveString());
  if ((rounding === 'down' && represented.gt(value)) || (rounding === 'up' && represented.lt(value))) {
    const step = 1e-10 * (rounding === 'down' ? -1 : 1);
    out.set(digits + step).mul(scale.setLog10(exponent));
  }
  return out;
}
function validGems(value: Exact) {
  if (!value.isInteger() || value.isNegative() || value.gte('1e10')) throw new Error('Invalid gem balance');
  return value;
}
export function gemsToExact(value: BigNumber) {
  const rounded = BigNumber.pool(value).round();
  try {
    if (rounded.toSaveString() !== value.toSaveString()) throw new Error('Invalid gem balance');
    return validGems(new Decimal(value.toIntegerString()));
  } finally {
    rounded.free();
  }
}
export function gemsToGame(value: Exact, out: BigNumber) {
  return out.set(validGems(value).toNumber());
}
export function fraction(part: Exact, whole: Exact) {
  return whole.lte(0) || part.gte(whole) ? 1 : Math.max(0, part.div(whole).toNumber());
}
