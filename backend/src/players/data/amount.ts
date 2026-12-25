import { BigNumber } from '../../../../src/game-data/BigNumber';
import { AdminError } from '../../admin/occurrences';

// Move the decimal point in text. Passing the coefficient through Number first
// would silently change amounts that the game's mantissa cannot represent.
export function amount(input: string, whole = false) {
  const parts = /^(\d+)(?:\.(\d+))?(?:[Ee]([+-]?\d{1,9}))?$/.exec(input);
  if (!parts || input.length > 512) throw new AdminError('Enter a nonnegative decimal or scientific amount.');
  const digits = parts[1] + (parts[2] ?? '');
  const first = digits.search(/[1-9]/);
  if (first < 0) return new BigNumber();
  const significant = digits.slice(first).replace(/0+$/, '');
  const exponent = parts[1].length - first - 1 + Number(parts[3] ?? 0);
  if (whole && exponent < significant.length - 1) throw new AdminError('This balance requires whole units.');
  if (exponent > 999999999 || exponent < -323) throw new AdminError('Amount exceeds the save format.');
  const coefficient = significant.length > 1 ? significant[0] + '.' + significant.slice(1) : significant;
  const text = coefficient + 'e' + exponent;
  const value = BigNumber.fromSaveString(text);
  if (value.toSaveString() !== text) throw new AdminError('The game cannot store this many significant digits exactly.');
  return value;
}

// Event runners use plain decimal strings. Keep their released wire format.
export function eventAmount(input: string) {
  const text = amount(input).toSaveString();
  if (text === '0') return text;
  const [mantissa, power] = text.split('e');
  const point = Number(power) + 1;
  if (point > 512) throw new AdminError('Event balance exceeds 512 digits.');
  const digits = mantissa.replace('.', '');
  if (point <= 0) return '0.' + '0'.repeat(-point) + digits;
  if (point >= digits.length) return digits.padEnd(point, '0');
  return digits.slice(0, point) + '.' + digits.slice(point);
}
