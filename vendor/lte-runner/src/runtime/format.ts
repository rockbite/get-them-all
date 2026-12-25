import BigNumber from "./LteBigNumber";

const MIN_FIXED_AMOUNT = new BigNumber("0.001");
const MIN_NOTATED_AMOUNT = new BigNumber(1_000);
const AMOUNT_SUFFIXES = createAmountSuffixes();

export function formatAmount(value: BigNumber): string {
  if (!value.isFinite()) return value.toString();
  if (value.isZero()) return "0";
  const absolute = value.absoluteValue();
  if (
    absolute.isLessThan(MIN_NOTATED_AMOUNT) &&
    absolute.isGreaterThanOrEqualTo(MIN_FIXED_AMOUNT)
  ) {
    return trimZeros(value.toFormat(2));
  }
  const exponent = absolute.e;
  if (exponent !== null && exponent >= 3) {
    const suffixIndex = Math.floor(exponent / 3) - 1;
    const suffix = AMOUNT_SUFFIXES[suffixIndex];
    if (suffix) {
      const groupExponent = (suffixIndex + 1) * 3;
      const decimalPlaces = Math.max(0, 2 - (exponent - groupExponent));
      const scaled = value.shiftedBy(-groupExponent);
      return `${trimZeros(
        scaled.toFormat(decimalPlaces, BigNumber.ROUND_DOWN),
      )}${suffix}`;
    }
  }
  return value.toExponential(3).replace("e+", "e");
}

export function formatDuration(seconds: number): string {
  if (seconds < 1) return `${Math.round(seconds * 1000)}ms`;
  if (seconds < 60) return `${trimZeros(seconds.toFixed(2))}s`;
  if (seconds < 3600) return `${trimZeros((seconds / 60).toFixed(2))}m`;
  return `${trimZeros((seconds / 3600).toFixed(2))}h`;
}

function trimZeros(value: string): string {
  return value.replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
}

function createAmountSuffixes(): readonly string[] {
  const suffixes = ["k", "m", "b", "t"];
  for (let first = 0; first < 26; first += 1) {
    for (let second = 0; second < 26; second += 1) {
      suffixes.push(
        `${String.fromCharCode(97 + first)}${String.fromCharCode(97 + second)}`,
      );
    }
  }
  return suffixes;
}
