import type { BigNumber } from '../game-data/BigNumber';

function magnitude(amount: BigNumber) {
  const [mantissa, exponent] = amount.toSaveString().split('e');
  return Math.log10(Number(mantissa)) + Number(exponent ?? 0);
}

/** A display coordinate on the stage rail. Ordering and awards belong to the runner. */
export function stageFraction(score: BigNumber, from?: BigNumber, next?: BigNumber) {
  if (!next) return 1;
  const low = from ? magnitude(from) : 0,
    high = magnitude(next);
  if (high <= low) return magnitude(score) >= high ? 1 : 0;
  return Math.max(0, Math.min(1, (magnitude(score) - low) / (high - low)));
}
