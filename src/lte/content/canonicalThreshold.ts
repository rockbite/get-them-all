export function canonicalThreshold(text: string): string {
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) throw new Error('Invalid threshold: ' + text);
  const fraction = match[2] ?? '';
  const digits = match[1] + fraction;
  const shift = Number(match[3] ?? 0) - fraction.length;
  if (Math.abs(shift) > 10000 || (shift < 0 && /[1-9]/.test(digits.slice(shift))))
    throw new Error('Invalid whole threshold: ' + text);
  const result = (shift >= 0 ? digits + '0'.repeat(shift) : digits.slice(0, shift)).replace(/^0+/, '');
  if (!result) throw new Error('Threshold must be positive');
  return result;
}
export function compareCanonical(a: string, b: string) {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}
