export interface Credential {
  playerId: string;
  secret: string;
}
export function parseCredential(value: unknown): Credential {
  const v = value as Partial<Credential> | null;
  if (
    typeof v?.playerId !== 'string' ||
    !/^p-[a-z0-9]{3,32}$/.test(v.playerId) ||
    typeof v.secret !== 'string' ||
    !/^[-\w]{43}$/.test(v.secret)
  )
    throw Error('Invalid LTE credential');
  return { playerId: v.playerId, secret: v.secret };
}
