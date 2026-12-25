import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const newToken = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest();
export const matches = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/** Keep the same lowercase address as the database. Dots and plus tags are significant. */
export function operatorEmail(value: unknown) {
  const email = typeof value === 'string' ? value.toLowerCase() : '';
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]+$/.test(email) ? email : undefined;
}
