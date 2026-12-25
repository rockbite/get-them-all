import BigNumber from "./LteBigNumber";

const DIGITS_PER_LIMB = 7;
const LIMB_BASE = 10 ** DIGITS_PER_LIMB;

/** Exact decimal: signed base-10 coefficient (big-endian u32 limbs) × 10^exponent. */
export interface NativeDecimal {
  readonly negative: boolean;
  readonly exponent: number;
  readonly coefficient: readonly number[];
}

/** Callers must supply content-qualified bounds; this codec sets no gameplay cap. */
export interface NativeDecimalLimits {
  readonly maxSignificantDigits: number;
  readonly minExponent: number;
  readonly maxExponent: number;
}

/** Converts an arithmetic value to schema-defined numeric fields, without rounding. */
export function toNativeDecimal(value: BigNumber, limits: NativeDecimalLimits): NativeDecimal {
  validateLimits(limits);
  if (!value.isFinite()) throw new Error("Native decimal must be finite.");
  if (value.isZero()) return { negative: false, exponent: 0, coefficient: [0] };
  const digits = value.precision();
  if (digits > limits.maxSignificantDigits)
    throw new Error("Native decimal exceeds significant-digit bounds.");
  const exponent = value.e! - digits + 1;
  validateExponent(exponent, limits);
  // A bounded, transient arithmetic conversion; no text is stored in NativeDecimal.
  const significand = value.abs().toExponential().split("e")[0].replace(".", "");
  const coefficient: number[] = [];
  let width = significand.length % DIGITS_PER_LIMB || DIGITS_PER_LIMB;
  for (let offset = 0; offset < significand.length; offset += width, width = DIGITS_PER_LIMB) {
    coefficient.push(Number(significand.slice(offset, offset + width)));
  }
  return { negative: value.isNegative(), exponent, coefficient };
}

/** Validates native numeric fields before doing bounded exact arithmetic. */
export function fromNativeDecimal(value: NativeDecimal, limits: NativeDecimalLimits): BigNumber {
  validateLimits(limits);
  validateExponent(value.exponent, limits);
  const limbs = value.coefficient;
  if (typeof value.negative !== "boolean" || !Array.isArray(limbs) || limbs.length === 0 ||
      limbs.length > Math.ceil(limits.maxSignificantDigits / DIGITS_PER_LIMB))
    throw new Error("Invalid native decimal coefficient.");
  for (const limb of limbs) {
    if (!Number.isInteger(limb) || limb < 0 || limb >= LIMB_BASE)
      throw new Error("Native decimal coefficient must contain base-10000000 u32 limbs.");
  }
  if (limbs.length === 1 && limbs[0] === 0) {
    if (value.negative || value.exponent !== 0)
      throw new Error("Native decimal zero must use its canonical representation.");
    return new BigNumber(0);
  }
  if (limbs[0] === 0 || limbs[limbs.length - 1] % 10 === 0)
    throw new Error("Native decimal coefficient must be normalized.");
  const digits = String(limbs[0]).length + (limbs.length - 1) * DIGITS_PER_LIMB;
  if (digits > limits.maxSignificantDigits)
    throw new Error("Native decimal exceeds significant-digit bounds.");
  let result = new BigNumber(0);
  for (const limb of limbs) result = result.times(LIMB_BASE).plus(limb);
  result = result.shiftedBy(value.exponent);
  if (!result.isFinite() || result.isZero())
    throw new Error("Native decimal exceeds arithmetic exponent range.");
  return value.negative ? result.negated() : result;
}

function validateLimits(limits: NativeDecimalLimits): void {
  if (!Number.isSafeInteger(limits.maxSignificantDigits) || limits.maxSignificantDigits < 1 ||
      !Number.isSafeInteger(limits.minExponent) || !Number.isSafeInteger(limits.maxExponent) ||
      limits.minExponent < -2_147_483_648 || limits.maxExponent > 2_147_483_647 ||
      limits.minExponent > 0 || limits.maxExponent < 0)
    throw new Error("Invalid native decimal limits.");
}

function validateExponent(exponent: number, limits: NativeDecimalLimits): void {
  if (!Number.isInteger(exponent) || exponent < limits.minExponent || exponent > limits.maxExponent)
    throw new Error("Native decimal exceeds exponent bounds.");
}
