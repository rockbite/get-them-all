import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { z } from 'zod';
import { ApiError } from '../platform/errors';

export const firebaseMethods = ['google', 'apple', 'facebook'] as const;
export type FirebaseMethod = typeof firebaseMethods[number];
const providerId = { google: 'google.com', apple: 'apple.com', facebook: 'facebook.com' };
export const invalidIdentity = () => new ApiError(403, 'invalid_identity', 'Sign in with your provider again.');
export const providerUnavailable = () => new ApiError(503, 'provider_unavailable', 'Provider unavailable.');
const invalidCodes = new Set(['auth/argument-error', 'auth/invalid-argument', 'auth/id-token-expired',
  'auth/id-token-revoked', 'auth/user-disabled', 'auth/user-not-found']);

const lookupUser = z.object({
  localId: z.string().min(1),
  // Identity Toolkit encodes this int64 as a string of Unix seconds.
  validSince: z.string().regex(/^\d{1,12}$/),
  disabled: z.boolean().default(false),
  providerUserInfo: z.array(z.object({ providerId: z.string() })),
});
const lookupResponse = z.object({ users: z.array(lookupUser).length(1) });
const rejection = z.object({ error: z.object({ message: z.string() }) });
const tokenErrors = new Set(['INVALID_ID_TOKEN', 'INVALID_USER_TOKEN', 'TOKEN_EXPIRED', 'USER_DISABLED',
  'USER_NOT_FOUND', 'CREDENTIAL_TOO_OLD_LOGIN_AGAIN']);
export function tokenUserLookup(apiKey: string, request: typeof fetch = fetch) {
  const endpoint = new URL('https://identitytoolkit.googleapis.com/v1/accounts:lookup');
  endpoint.searchParams.set('key', apiKey);
  return async (uid: string, token: string, authTime: number) => {
    try {
      const response = await request(endpoint, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: token }),
        redirect: 'error', signal: AbortSignal.timeout(4000),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const error = rejection.safeParse(data);
        if (response.status === 400 && error.success && tokenErrors.has(error.data.error.message.split(' : ')[0]))
          throw invalidIdentity();
        throw providerUnavailable();
      }
      const result = lookupResponse.safeParse(data);
      if (!result.success) throw providerUnavailable();
      const user = result.data.users[0];
      // Match the Admin SDK's revocation comparison against auth_time, including the exact boundary.
      if (user.localId !== uid || user.disabled || authTime < Number(user.validSince)) throw invalidIdentity();
      return { disabled: user.disabled, providerData: user.providerUserInfo };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      // Network and parsing errors can include credential details. Expose only the game-owned error.
      throw providerUnavailable();
    }
  };
}

interface FirebaseAuth {
  verifyIdToken(token: string): Promise<DecodedIdToken>;
  getUser(uid: string, token: string, authTime: number): Promise<{ disabled: boolean; providerData: { providerId: string }[] }>;
}

export class FirebaseVerifier {
  constructor(private readonly project: string, readonly availableMethods: FirebaseMethod[], private readonly auth: FirebaseAuth) {}
  async verify(method: FirebaseMethod, token: string) {
    if (process.env.FIREBASE_AUTH_EMULATOR_HOST || !this.availableMethods.includes(method)) throw providerUnavailable();
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) || token.length > 16384) throw invalidIdentity();
    try {
      const claims = await this.auth.verifyIdToken(token);
      const now = Math.floor(Date.now() / 1000);
      const signedInWith = this.availableMethods.find(m => providerId[m] === claims.firebase?.sign_in_provider);
      if (!signedInWith || claims.firebase.tenant || !claims.uid || claims.uid.length > 128 || claims.uid !== claims.sub ||
        claims.aud !== this.project || claims.iss !== 'https://securetoken.google.com/' + this.project ||
        !Number.isInteger(claims.iat) || claims.iat > now || !Number.isInteger(claims.exp) || claims.exp <= now ||
        !Number.isInteger(claims.auth_time) || claims.auth_time > claims.iat) throw invalidIdentity();
      // Linking another credential may leave sign_in_provider unchanged. Read current linked methods from Firebase.
      const user = await this.auth.getUser(claims.uid, token, claims.auth_time);
      const linkedMethods = firebaseMethods.filter(m => user.providerData.some(p => p.providerId === providerId[m]));
      if (user.disabled || !linkedMethods.includes(signedInWith) || !linkedMethods.includes(method)) throw invalidIdentity();
      return { subject: this.project + ':' + claims.uid, signedInWith, linkedMethods, issuedAt: claims.iat, expiresAt: claims.exp };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (invalidCodes.has((err as { code?: string })?.code ?? '')) throw invalidIdentity();
      // Never log SDK errors or the token.
      throw providerUnavailable();
    }
  }
}
export type FirebaseProof = Awaited<ReturnType<FirebaseVerifier['verify']>>;

export function firebaseIdentity(env = process.env) {
  const project = env.FIREBASE_AUTH_PROJECT_ID;
  const apiKey = env.FIREBASE_AUTH_API_KEY;
  const credential = env.FIREBASE_AUTH_SERVICE_ACCOUNT_JSON;
  const enabled = env.FIREBASE_AUTH_WEB_METHODS?.split(',').map(value => value.trim());
  if (!project || (!credential && !apiKey) || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) ||
    env.FIREBASE_AUTH_EMULATOR_HOST || !enabled?.length || enabled.some(m => !firebaseMethods.includes(m as FirebaseMethod))) return;
  try {
    const methods = firebaseMethods.filter(m => enabled.includes(m));
    if (apiKey !== undefined) {
      if (!/^AIza[A-Za-z0-9_-]{35}$/.test(apiKey)) return;
      const name = 'get-them-out-token-lookup:' + project;
      const app = getApps().find(a => a.name === name) ?? initializeApp({ projectId: project }, name);
      return new FirebaseVerifier(project, methods, {
        // Signature, audience and expiry use Google's public keys. The scoped lookup enforces revocation.
        verifyIdToken: token => getAuth(app).verifyIdToken(token, false),
        getUser: tokenUserLookup(apiKey),
      });
    }
    if (!credential) return;
    const service = JSON.parse(credential);
    if (service.type !== 'service_account' || service.project_id !== project) return;
    const credentials = cert(service);
    const name = 'get-them-out-accounts:' + project;
    const app = getApps().find(a => a.name === name) ?? initializeApp({ projectId: project, credential: credentials }, name);
    const auth = getAuth(app);
    return new FirebaseVerifier(project, methods, {
      verifyIdToken: token => auth.verifyIdToken(token, true),
      getUser: uid => auth.getUser(uid),
    });
  } catch {
    return;
  }
}
