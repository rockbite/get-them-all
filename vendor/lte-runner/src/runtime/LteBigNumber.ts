import LibraryBigNumber from "bignumber.js";

/** LTE arithmetic must not depend on another consumer's global number settings. */
export const BigNumber = LibraryBigNumber.clone({
  DECIMAL_PLACES: 24,
  POW_PRECISION: 24,
  ROUNDING_MODE: LibraryBigNumber.ROUND_HALF_UP,
});
export type BigNumber = LibraryBigNumber;
// eslint-disable-next-line @typescript-eslint/no-namespace -- Retain the existing BigNumber.Value API on the isolated constructor.
export declare namespace BigNumber {
  type Value = LibraryBigNumber.Value;
}
export default BigNumber;
