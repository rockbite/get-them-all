import { createPublicKey, verify, type JsonWebKey, type KeyObject } from 'node:crypto';
import { operatorEmail } from './auth';

// Operators sign in with Google OpenID Connect. Google returns the ID token in the
// callback URL fragment, and the callback page posts it here. Its RS256 signature is
// checked against Google's published keys, so the dashboard needs only the public
// OAuth client ID and holds no client secret.
const authEndpoint = 'https://accounts.google.com/o/oauth2/v2/auth';
const keysEndpoint = 'https://www.googleapis.com/oauth2/v3/certs';
const issuers = ['https://accounts.google.com', 'accounts.google.com'];
const clockSkewS = 60;

export interface GoogleProfile {
  sub: string;
  email: string;
  hostedDomain?: string;
  name: string;
  picture: string;
}
export class GoogleSignInError extends Error {}

export function googleAuthUrl(o: { clientId: string; redirectUri: string; state: string; nonce: string }) {
  const url = new URL(authEndpoint);
  url.search = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    response_type: 'id_token',
    scope: 'openid email profile',
    state: o.state,
    nonce: o.nonce,
    prompt: 'select_account',
  }).toString();
  return url.href;
}

let cache: { keys: Map<string, KeyObject>; until: number } | undefined;
async function signingKey(kid: string, now: number) {
  if (!cache || cache.until < now || !cache.keys.has(kid)) {
    const res = await fetch(keysEndpoint);
    if (!res.ok) throw new Error('Google signing keys unavailable: ' + res.status);
    const body = (await res.json()) as { keys: (JsonWebKey & { kid: string })[] };
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600);
    cache = {
      keys: new Map(body.keys.map((k) => [k.kid, createPublicKey({ key: k, format: 'jwk' })])),
      until: now + Math.min(maxAge, 86400) * 1000,
    };
  }
  return cache.keys.get(kid);
}

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

export async function verifyGoogleIdToken(
  token: string,
  o: { clientId: string; nonce: string; now: Date }
): Promise<GoogleProfile> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new GoogleSignInError('Google returned an unreadable sign-in token.');
  let header, claims;
  try {
    header = decode(parts[0]!);
    claims = decode(parts[1]!);
  } catch {
    throw new GoogleSignInError('Google returned an unreadable sign-in token.');
  }
  const key = header?.alg === 'RS256' && typeof header.kid === 'string' && (await signingKey(header.kid, +o.now));
  if (!key || !verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2]!, 'base64url')))
    throw new GoogleSignInError('The Google sign-in token failed its signature check.');
  const seconds = +o.now / 1000;
  if (!issuers.includes(claims?.iss) || claims.aud !== o.clientId)
    throw new GoogleSignInError('The Google sign-in token was issued for another app.');
  if (!Number.isFinite(claims.exp) || !Number.isFinite(claims.iat) ||
      !(claims.exp + clockSkewS > seconds) || !(claims.iat - clockSkewS < seconds))
    throw new GoogleSignInError('The Google sign-in expired. Try again.');
  if (claims.nonce !== o.nonce) throw new GoogleSignInError('The Google sign-in did not match this browser. Try again.');
  if (typeof claims.sub !== 'string' || !/^[!-~]{1,255}$/.test(claims.sub))
    throw new GoogleSignInError('Google did not return a valid account ID.');
  const email = operatorEmail(claims.email);
  if (claims.email_verified !== true || !email)
    throw new GoogleSignInError('Choose a Google account with a verified email address.');
  return {
    sub: claims.sub,
    email,
    hostedDomain: typeof claims.hd === 'string' ? claims.hd.trim().toLowerCase() : undefined,
    name: String(claims.name ?? '') || email.split('@')[0]!,
    picture: /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//.test(String(claims.picture ?? '')) ? claims.picture : '',
  };
}
