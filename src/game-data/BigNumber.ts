import {
  MathUtils,
  Pool,
  StringBuilder,
  type Comparable,
} from "./bignumberUtils";
export {
  MathUtils,
  Pool,
  StringBuilder,
  type Comparable,
  type Poolable,
} from "./bignumberUtils";

/**
 * Mantissa+exponent big-number ported faithfully from marble-master
 * (`client/src/game-data/bignumber.ts`). Values are stored as a normalized
 * `mantissa` in [1, 10) times `10^exponent`, so magnitudes far beyond the 2^53
 * (~9.0e15) double-integer ceiling stay precise. Every operation is
 * Infinity/NaN-safe and saturating — it NEVER throws — so the exponential
 * producer pricing (`cost_fun = BASE * (2.8^count)`) and deep idle balances can
 * be evaluated without overflow faults.
 *
 * Allocation model (owner requirement): instances are POOLED. Obtain a reused
 * scratch with {@link BigNumber.pool}, mutate it in place, then return it with
 * {@link BigNumber.free}. Hot paths (cost evaluation, the income tick) must use
 * caller-owned pooled scratch so steady-state allocation is zero after warmup.
 * {@link BigNumber.poolStats} exposes the pool's created/used/free counters for
 * the reuse assertions in the tests.
 */
export class BigNumber implements Comparable<BigNumber> {
  private static readonly MANTISSA_PRECISION = 0.0000000001;
  private static readonly notations = BigNumber.createNotations();
  private static readonly poolObject = new Pool<BigNumber>(
    () => new BigNumber("0"),
  );
  private static readonly temp = new StringBuilder();
  private static readonly temp2 = new StringBuilder();

  // compile must be initialized before ZERO: the constructor runs setString,
  // which reads BigNumber.compile (a later static would still be undefined,
  // leaving ZERO with a NaN mantissa).
  static readonly compile = /([0-9\\.]*)([a-zA-Z]*)/;
  static readonly ZERO = new BigNumber("0");

  private mantissa = 0.0;
  private exponent = 0;

  constructor(encodedString = "0") {
    this.setString(encodedString);
  }

  static poolStats(): { created: number; used: number; free: number } {
    return {
      created: BigNumber.poolObject.getCreatedCount(),
      used: BigNumber.poolObject.getUsedCount(),
      free: BigNumber.poolObject.getFreeCount(),
    };
  }

  static fromLog10(log10Value: number): BigNumber {
    return BigNumber.pool().setLog10(log10Value);
  }

  reset(): void {
    this.mantissa = 0.0;
    this.exponent = 0;
  }

  setString(encodedString = "0"): BigNumber {
    const match = encodedString.match(BigNumber.compile);

    if (match) {
      this.mantissa = Number.parseFloat(match[1] ?? "");

      const notation = match[2] ?? "";

      if (!notation) {
        this.exponent = 0;
      } else {
        const notationIndex = BigNumber.notations.indexOf(notation) + 1;
        this.exponent = notationIndex * 3;
      }
    }

    this.calculate();

    return this;
  }

  static make(value = "0"): BigNumber {
    return BigNumber.pool(value);
  }

  static pool(value?: BigNumber | number | string): BigNumber {
    const item = BigNumber.poolObject.obtain();

    if (value !== undefined) {
      if (typeof value === "string") {
        return item.setString(value);
      }

      return item.set(value);
    }

    return item;
  }

  static asObject(other: BigNumber | number): BigNumber {
    if (typeof other === "number") {
      return BigNumber.poolObject.obtain().set(other);
    }

    return other;
  }

  private static createNotations(): string[] {
    const notations = ["k", "m", "b", "t"];

    for (let first = 0; first < 26; first += 1) {
      for (let second = 0; second < 26; second += 1) {
        notations.push(
          `${String.fromCharCode(97 + first)}${String.fromCharCode(97 + second)}`,
        );
      }
    }

    return notations;
  }

  private static releaseObject(
    other: BigNumber,
    source: BigNumber | number,
  ): void {
    if (typeof source === "number") {
      other.free();
    }
  }

  free(): void {
    BigNumber.poolObject.free(this);
  }

  set(other: BigNumber | number): BigNumber {
    if (other instanceof BigNumber) {
      this.mantissa = other.mantissa;
      this.exponent = other.exponent;
    } else {
      this.mantissa = other;
      this.exponent = 0;
    }

    this.calculate();

    return this;
  }

  setLog10(log10Value: number): BigNumber {
    if (!Number.isFinite(log10Value)) {
      this.mantissa = log10Value > 0 ? Number.POSITIVE_INFINITY : 0;
      this.exponent = 0;
      return this;
    }

    if (log10Value < 0) {
      this.mantissa = Math.pow(10, log10Value);
      this.exponent = 0;
      this.calculate();
      return this;
    }

    this.exponent = Math.floor(log10Value);
    this.mantissa = Math.pow(10, log10Value - this.exponent);
    this.calculate();

    return this;
  }

  calculate(): void {
    // Saturate degenerate non-finite inputs instead of throwing or spinning the
    // `while (mantissa >= 10)` normalization loop forever (NaN -> 0; ±Infinity is
    // left as a saturated magnitude). Real arithmetic keeps the mantissa
    // normalized in [1, 10), so this only guards against a directly-ingested
    // non-finite value and never changes behaviour for finite magnitudes.
    if (!Number.isFinite(this.mantissa)) {
      if (Number.isNaN(this.mantissa)) {
        this.mantissa = 0;
        this.exponent = 0;
      }
      return;
    }

    // Normalize on the magnitude and reapply the sign at the end:
    // Math.log10 of a negative mantissa is NaN and the >= 10 loop never
    // fires for values <= -10, so negatives would stay denormalized.
    const negative = this.mantissa < 0;

    if (negative) {
      this.mantissa = -this.mantissa;
    }

    // Fractions at exponent zero already use their stored scale.
    if (this.mantissa >= 10.0 || (this.mantissa < 1.0 && this.exponent !== 0)) {
      const diff = Math.floor(Math.log10(this.mantissa));

      if (diff > -10 && diff < 248) {
        const div = Math.pow(10, diff);

        if (div > BigNumber.MANTISSA_PRECISION) {
          this.mantissa /= div;
          this.exponent += diff;
        }
      }
    }

    while (this.exponent < 0) {
      this.mantissa *= 0.1;
      this.exponent += 1;
    }

    while (this.mantissa >= 10.0) {
      this.mantissa *= 0.1;
      this.exponent += 1;
    }

    if (this.mantissa === 0) {
      this.mantissa = 0.0;
      this.exponent = 0;
    }

    this.mantissa = this.snap(this.mantissa, BigNumber.MANTISSA_PRECISION);

    if (negative) {
      this.mantissa = -this.mantissa;
    }
  }

  snap(value: number, step: number): number {
    if (this.exponent < 8) {
      return value;
    }

    return Math.round(value / step) * step;
  }

  add(value: BigNumber | number): BigNumber {
    if (typeof value === "number") {
      this.mantissa += value * Math.pow(10, -this.exponent);
      this.calculate();
      return this;
    }

    const other = BigNumber.asObject(value);
    const expDiff = other.exponent - this.exponent;

    if (expDiff < 248) {
      const scaledMantissa = other.mantissa * Math.pow(10, expDiff);
      this.mantissa += scaledMantissa;
    } else if (this.lessThen(other)) {
      this.mantissa = other.mantissa;
      this.exponent = other.exponent;
    }

    this.calculate();
    BigNumber.releaseObject(other, value);

    return this;
  }

  sub(value: BigNumber | number): BigNumber {
    if (typeof value === "number") {
      this.mantissa -= value * Math.pow(10, -this.exponent);
      this.calculate();
      return this;
    }

    const other = BigNumber.asObject(value);
    const expDiff = other.exponent - this.exponent;

    if (expDiff < 248) {
      const scaledMantissa = other.mantissa * Math.pow(10, expDiff);
      this.mantissa -= scaledMantissa;
    } else if (this.lessThen(other)) {
      this.mantissa = -other.mantissa;
      this.exponent = other.exponent;
    }

    this.calculate();
    BigNumber.releaseObject(other, value);

    return this;
  }

  compareToNumber(value: number): number {
    if (!Number.isFinite(value)) {
      return value > 0 ? -1 : 1;
    }

    if (value === 0) {
      if (this.mantissa === 0) return 0;
      return this.mantissa < 0 ? -1 : 1;
    }

    if (this.exponent > 0) {
      if (Math.abs(value) < 10) return this.mantissa < 0 ? -1 : 1;
      value /= 10 ** this.exponent;
    }
    if (this.mantissa === value) return 0;
    return this.mantissa < value ? -1 : 1;
  }

  div(value: BigNumber | number): BigNumber {
    const other = BigNumber.asObject(value);

    if (other.mantissa === 0) {
      BigNumber.releaseObject(other, value);
      return this;
    }

    let newExponent = this.exponent - other.exponent;
    let newMantissa = this.mantissa / other.mantissa;

    while (newMantissa < 1.0 && newMantissa > 0) {
      newMantissa *= 10.0;
      newExponent -= 1;
    }

    this.exponent = newExponent;
    this.mantissa = newMantissa;
    this.calculate();
    BigNumber.releaseObject(other, value);

    return this;
  }

  mul(other: BigNumber | number): BigNumber {
    if (typeof other === "number") {
      this.mantissa *= other;
      this.calculate();

      return this;
    }

    let newExponent = this.exponent + other.exponent;
    let newMantissa = this.mantissa * other.mantissa;

    while (newMantissa >= 10) {
      newMantissa /= 10.0;
      newExponent += 1;
    }

    this.mantissa = newMantissa;
    this.exponent = newExponent;
    this.calculate();

    return this;
  }

  pow(other: number): BigNumber {
    if (other < 0) {
      return this;
    }

    if (!Number.isInteger(other)) {
      if (this.mantissa <= 0) {
        this.reset();
        return this;
      }

      return this.setLog10((Math.log10(this.mantissa) + this.exponent) * other);
    }

    if (other === 0) {
      this.mantissa = 1;
      this.exponent = 0;

      return this;
    }

    let yMantissa = 1;
    let yExponent = 0;
    let power = other;

    while (power > 1) {
      this.calculate();

      if (power % 2 === 0) {
        this.exponent += this.exponent;
        this.mantissa *= this.mantissa;
        power /= 2;
      } else {
        yMantissa = this.mantissa * yMantissa;
        yExponent = this.exponent + yExponent;
        this.exponent += this.exponent;
        this.mantissa *= this.mantissa;
        power = (power - 1) / 2;
      }
    }

    this.exponent = yExponent + this.exponent;
    this.mantissa = yMantissa * this.mantissa;
    this.calculate();

    return this;
  }

  equals(other: BigNumber): boolean {
    if (this === other) {
      return true;
    }

    if (this.exponent === other.exponent) {
      return MathUtils.isEqual(this.mantissa, other.mantissa);
    }

    return false;
  }

  lessThen(other: BigNumber): boolean {
    this.calculate();
    other.calculate();

    const thisSign = Math.sign(this.mantissa);
    const otherSign = Math.sign(other.mantissa);

    if (thisSign !== otherSign) {
      return thisSign < otherSign;
    }

    if (this.exponent === other.exponent) {
      return this.mantissa < other.mantissa;
    }

    // Same sign, different exponents: for negatives the exponent ordering
    // inverts (a larger exponent means a more negative value).
    return thisSign >= 0
      ? this.exponent < other.exponent
      : this.exponent > other.exponent;
  }

  compareTo(other: BigNumber): number {
    if (this.equals(other)) {
      return 0;
    }

    if (this.lessThen(other)) {
      return -1;
    }

    return 1;
  }

  negate(): BigNumber {
    this.mul(-1);

    return this;
  }

  abs(): BigNumber {
    if (this.mantissa < 0) {
      this.negate();
    }

    return this;
  }

  round(): BigNumber {
    if (this.exponent === 0) {
      this.mantissa = Math.round(this.mantissa);
      this.calculate();
      return this;
    }

    // The ten decimal places of a snapped mantissa can still hold fractions at exponents 8 and 9.
    if (this.exponent < 10) {
      const workingValue = Math.round(
        Math.pow(10, this.exponent) * this.mantissa,
      );

      this.mantissa = workingValue;
      this.exponent = 0;
      this.calculate();
      return this;
    }

    return this;
  }

  /** Full digits for an already rounded gameplay amount, including large fares. */
  toIntegerString(): string {
    const decimals = Math.min(this.exponent, 10);
    return this.mantissa.toFixed(decimals).replace(".", "") + "0".repeat(this.exponent - decimals);
  }

  toNativeInt(): number {
    return Math.floor(this.mantissa * Math.pow(10, this.exponent));
  }

  toNativeFloat(): number {
    return this.mantissa * Math.pow(10, this.exponent);
  }

  /**
   * Full-precision text for saves: `0`, or scientific notation with a mantissa
   * in [1, 10), such as `7.5e-1` or `1.2345e18`. Read it back with
   * {@link BigNumber.fromSaveString}.
   */
  toSaveString(): string {
    if (!Number.isFinite(this.mantissa)) {
      throw new Error("BigNumber: a non-finite amount cannot be saved");
    }

    if (this.mantissa === 0) {
      return "0";
    }

    const [digits, shift] = this.mantissa.toExponential().split("e");

    return `${digits}e${Number(shift) + this.exponent}`;
  }

  /**
   * Reads {@link toSaveString} text into a new instance that the caller owns.
   * It is not pooled. Throws on any other text.
   */
  static fromSaveString(text: string): BigNumber {
    const value = new BigNumber();

    if (text === "0") {
      return value;
    }

    const match = /^(-?[1-9](?:\.\d+)?)e(-?\d{1,9})$/.exec(text);

    if (!match) {
      throw new Error(`BigNumber: "${text}" is not a saved amount`);
    }

    const exponent = Number(match[2]);

    // Amounts below 1 are held as a mantissa below 1 with exponent 0.
    if (exponent < 0) {
      value.mantissa = Number(text);
    } else {
      value.mantissa = Number(match[1]);
      value.exponent = exponent;
    }

    return value;
  }

  asString(
    significantFigures: number,
    useNotation = true,
    useDecimals = false,
  ): string {
    BigNumber.temp.setLength(0);

    const castedMantissa = Math.floor(this.mantissa);
    let remainder = this.mantissa - castedMantissa;

    if (this.exponent < 8) {
      remainder =
        (Math.round(this.mantissa * 1e8) - Math.round(castedMantissa * 1e8)) /
        1e8;
    }

    const tempExponent = this.exponent;

    BigNumber.temp.append(castedMantissa);

    let sigFigsLeft = significantFigures - 1;

    BigNumber.temp2.setLength(0);
    BigNumber.temp2.append("00000000000000");
    BigNumber.temp2.setLength(0);
    BigNumber.temp2.append(remainder);

    let currentRemainderPosition = 2;

    if (this.exponent !== 0) {
      let extraExponents = this.exponent % 3;

      if (extraExponents < 0) {
        extraExponents += 3;
      }

      for (let index = 0; index < extraExponents; index += 1) {
        if (currentRemainderPosition >= BigNumber.temp2.getLength()) {
          BigNumber.temp.append("0");
        } else {
          BigNumber.temp.append(
            BigNumber.temp2.charAt(currentRemainderPosition),
          );
          currentRemainderPosition += 1;
        }

        sigFigsLeft -= 1;
      }
    }

    if (sigFigsLeft > 0 && (useDecimals || this.exponent >= 3)) {
      BigNumber.temp.append(".");

      while (sigFigsLeft > 0) {
        if (currentRemainderPosition >= BigNumber.temp2.getLength()) {
          BigNumber.temp.append("0");
        } else {
          BigNumber.temp.append(
            BigNumber.temp2.charAt(currentRemainderPosition),
          );
          currentRemainderPosition += 1;
        }

        sigFigsLeft -= 1;
      }
    }

    const outputLength = BigNumber.temp.getLength();
    let previousChar = "1";

    if (BigNumber.temp.contains(".")) {
      for (let index = outputLength - 1; index >= 0; index -= 1) {
        const charLookup = BigNumber.temp.charAt(index);

        if (charLookup === "0") {
          previousChar = "0";
          BigNumber.temp.setLength(BigNumber.temp.getLength() - 1);
        } else if (charLookup === ".") {
          if (previousChar === "0") {
            BigNumber.temp.setLength(BigNumber.temp.getLength() - 1);
          }

          break;
        } else {
          break;
        }
      }
    }

    if (useNotation) {
      this.getNotation(BigNumber.temp, tempExponent);
    }

    return BigNumber.temp.toString();
  }

  getNotation(temp: StringBuilder, exponentIn: number): void {
    const exponentIndex = Math.floor(exponentIn / 3);

    if (exponentIndex === 0) {
      return;
    }

    const notationSequence = BigNumber.notations[exponentIndex - 1];

    if (notationSequence) {
      temp.append(notationSequence);
    }
  }

  ceil(): BigNumber {
    if (this.exponent === 0) {
      this.mantissa = Math.ceil(this.mantissa);
    } else if (this.exponent < 8) {
      const workingValue = Math.ceil(
        Math.pow(10, this.exponent) * this.mantissa,
      );

      this.mantissa = workingValue;
      this.exponent = 0;
      this.calculate();

      return this;
    } else {
      let precision = 1.0;
      const min = Math.min(8, this.exponent);

      for (let index = 0; index < min; index += 1) {
        precision /= 10.0;
      }

      if (precision < BigNumber.MANTISSA_PRECISION) {
        precision = BigNumber.MANTISSA_PRECISION;
      }

      this.mantissa = this.snap(this.mantissa, precision);
      this.mantissa += precision;
    }

    this.calculate();

    return this;
  }

  floor(): BigNumber {
    if (this.exponent === 0) {
      this.mantissa = Math.floor(this.mantissa);
    } else if (this.exponent < 8) {
      const workingValue = Math.floor(
        Math.pow(10, this.exponent) * this.mantissa,
      );

      this.mantissa = workingValue;
      this.exponent = 0;
      this.calculate();

      return this;
    } else {
      let precision = 1.0;
      const min = Math.min(8, this.exponent);

      for (let index = 0; index < min; index += 1) {
        precision /= 10.0;
      }

      if (precision < BigNumber.MANTISSA_PRECISION) {
        precision = BigNumber.MANTISSA_PRECISION;
      }

      this.mantissa = this.snap(this.mantissa, precision);
      this.mantissa += precision;
    }

    this.calculate();

    return this;
  }
}
