import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

// A stand-in for Google's signing key. fetch serves its public half as Google's key set.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const kid = randomUUID();
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) =>
  String(url) === 'https://www.googleapis.com/oauth2/v3/certs'
    ? new Response(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' }] }), {
        headers: { 'cache-control': 'public, max-age=3600' },
      })
    : realFetch(url, init)) as typeof fetch;

export const testClientId = 'test-client.apps.googleusercontent.com';
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
export function googleIdToken(claims: Record<string, unknown>, now: Date) {
  const seconds = Math.floor(+now / 1000);
  const body =
    part({ alg: 'RS256', kid, typ: 'JWT' }) +
    '.' +
    part({ iss: 'https://accounts.google.com', aud: testClientId, iat: seconds, exp: seconds + 3600, email_verified: true, hd: 'rockbitegames.com', ...claims });
  return body + '.' + sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url');
}

/** Runs the Google sign-in round trip and returns the final response. */
export async function signInWithGoogle(
  app: FastifyInstance,
  cookies: Record<string, string>,
  now: Date,
  claims: Record<string, unknown> = {},
  next = '',
  inviteProof = ''
) {
  const start = await app.inject({ url: '/admin/auth/google' + next, cookies });
  assert.equal(start.statusCode, 302, start.body);
  for (const c of start.cookies) cookies[c.name] = c.value;
  const google = new URL(start.headers.location!);
  assert.equal(google.searchParams.has('hd'), false);
  assert.equal(google.searchParams.get('prompt'), 'select_account');
  assert.equal(google.searchParams.get('response_type'), 'id_token');
  const email = (claims.email as string) ?? 'tester@rockbitegames.com';
  const token = googleIdToken({ sub: 'sub-' + email.toLowerCase(), email, name: 'Test Operator', nonce: google.searchParams.get('nonce'), ...claims }, now);
  const res = await app.inject({
    method: 'POST',
    url: '/admin/auth/google/callback',
    cookies,
    payload: { id_token: token, state: google.searchParams.get('state')!, error: '', invite_proof: inviteProof },
  });
  for (const c of res.cookies) cookies[c.name] = c.value;
  return res;
}
