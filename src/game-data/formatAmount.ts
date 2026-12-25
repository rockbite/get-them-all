import { currentLocale, onLocaleChange } from '../localization';
import type { BigNumber } from './BigNumber';

// The game uses these suffixes for progression across all languages. Only the decimal mark varies.
function activeDecimalMark() {
  return new Intl.NumberFormat(currentLocale()).formatToParts(1.5)
    .find(part => part.type === 'decimal')?.value ?? '.';
}
let decimalMark = activeDecimalMark();
onLocaleChange(() => { decimalMark = activeDecimalMark(); });

const named = ['', 'K', 'M', 'B', 'T'];

/** The suffix for 1000^group: K M B T, then aa, ab ... zz. */
function suffix(group: number) {
  if (group < named.length) return named[group];
  const pair = group - named.length;
  if (pair >= 26 * 26) throw new Error('formatAmount: the amount is too large to name');
  return String.fromCharCode(97 + Math.floor(pair / 26), 97 + pair % 26);
}

function format(amount: BigNumber, up: boolean, halfRings = false) {
  const save = amount.toSaveString();
  if (save === '0') return '0';
  const split = save.indexOf('e');
  // A BigNumber keeps fewer than twelve digits once it is large. Rounding the
  // mantissa to twelve drops float noise, so 6.570000000000001e9 reads as 6.57e9.
  let digits = Math.round(Number(save.slice(0, split)) * 1e11);
  let exponent = Number(save.slice(split + 1));
  if (digits < 0) throw new Error('formatAmount: the amount is negative');
  if (digits === 1e12) {
    digits = 1e11;
    exponent += 1;
  }
  if (halfRings && exponent === -1 && digits >= 5e11) return '0' + decimalMark + '5';
  if (exponent < 0) return up ? '1' : '0';

  // Whole numbers below 1,000 and three significant digits from there on.
  const kept = Math.min(3, exponent + 1), unit = 10 ** (12 - kept);
  let shown = Math.floor(digits / unit);
  if (up && shown * unit < digits) shown += 1;
  if (shown === 10 ** kept) {
    exponent += 1;
    if (exponent >= 3) shown = 100;
  }
  if (exponent < 3) return halfRings && digits % unit >= unit / 2 ? shown + decimalMark + '5' : String(shown);
  const lead = exponent % 3;
  const compact = String(shown / 10 ** (2 - lead));
  return (decimalMark === '.' ? compact : compact.replace('.', decimalMark)) + suffix((exponent - lead) / 3);
}

/** A balance, rounded down: it never shows more than the player has. */
export const formatRings = (amount: BigNumber) => format(amount, false);

/** The welcome-back payout can include a half ring. */
export const formatAwayRings = (amount: BigNumber) => format(amount, false, true);

/** A price, rounded up: it never shows less than the player must pay. */
export const formatPrice = (amount: BigNumber) => format(amount, true);
