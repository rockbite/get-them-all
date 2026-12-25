export const clientVersionPattern = /^[0-9]{1,9}[.][0-9]{1,3}[.][0-9]{1,3}$/;

export function meetsMinimumVersion(version: string, minimum: string | null) {
  if (!minimum) return true;
  const actual = version.split('.').map(BigInt);
  const required = minimum.split('.').map(BigInt);
  for (let i = 0; i < required.length; i++) {
    if (actual[i] !== required[i]) return actual[i] > required[i];
  }
  return true;
}
