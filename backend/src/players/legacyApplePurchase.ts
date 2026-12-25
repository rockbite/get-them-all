import { readFileSync } from 'node:fs';
import { SignedDataVerifier, Environment, Type, VerificationException, VerificationStatus } from '@apple/app-store-server-library';
import { ApiError } from '../platform/errors';
import identity from '../../../config/app.json';

const appleRoot = readFileSync(new URL('./certs/AppleRootCA-G3.cer', import.meta.url));
const invalid = () => new ApiError(403, 'invalid_purchase', 'Invalid legacy App Store purchase.');

export async function verifyLegacyAppleSignature(jws: string, appAppleId?: number) {
  // This untrusted hint selects one of two verifying policies. Both require Apple's signature
  // and match the authenticated payload against the chosen environment and this game's bundle.
  let environment: Environment;
  try {
    environment = JSON.parse(Buffer.from(jws.split('.')[1], 'base64url').toString()).environment;
  } catch { throw invalid(); }
  if (environment !== Environment.PRODUCTION && environment !== Environment.SANDBOX) throw invalid();
  if (environment === Environment.PRODUCTION && !appAppleId)
    throw new ApiError(503, 'validator_unavailable', 'App Store verification needs configuration.');
  const verifier = new SignedDataVerifier([appleRoot], true, environment, identity.appId, appAppleId);
  const receipt = await verifier.verifyAndDecodeTransaction(jws).catch((error: unknown) => {
    if (error instanceof VerificationException && error.status === VerificationStatus.RETRYABLE_VERIFICATION_FAILURE)
      throw new ApiError(503, 'validator_unavailable', 'App Store verification unavailable.');
    throw invalid();
  });
  if (receipt.productId !== identity.appId + '.no_ads' || receipt.type !== Type.NON_CONSUMABLE ||
      receipt.revocationDate !== undefined || !receipt.originalTransactionId || !receipt.transactionId) throw invalid();
  return { original: receipt.originalTransactionId, current: receipt.transactionId };
}
