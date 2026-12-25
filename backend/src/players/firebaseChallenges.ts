import { createHash, randomUUID } from 'node:crypto';
import type { Queryable } from '../module';
import { ApiError } from '../platform/errors';
import type { FirebaseMethod, FirebaseProof } from './firebase';

const proofHash = (token: string) => createHash('sha256').update(token).digest();
const invalid = () => new ApiError(403, 'invalid_challenge', 'Sign in again to confirm this request.');

export async function issueChallenge(
  db: Queryable, playerId: string | null, method: FirebaseMethod, token: string, proof: FirebaseProof,
) {
  await db.query('DELETE FROM firebase_account_challenges WHERE proof_expires_at <= clock_timestamp()');
  // Reuse an outstanding link challenge after a lost response. Firebase may also return the same token
  // after linking a second provider. Only its established owner can renew it. Login proofs cannot renew.
  const result = await db.query(
    `INSERT INTO firebase_account_challenges AS existing (id, proof_hash, link_player, method, expires_at, proof_expires_at)
     SELECT $1,$2,$3,$4,LEAST(to_timestamp($5) + interval '5 minutes',to_timestamp($6)),to_timestamp($6)
     WHERE ($3::text IS NULL OR EXISTS (SELECT 1 FROM players WHERE id=$3 AND deleted_at IS NULL FOR KEY SHARE))
       AND to_timestamp($5) > clock_timestamp() - interval '5 minutes' AND to_timestamp($6) > clock_timestamp()
     ON CONFLICT (proof_hash) DO UPDATE SET
       id=CASE WHEN existing.consumed THEN EXCLUDED.id ELSE existing.id END,
       method=EXCLUDED.method, consumed=false
     WHERE existing.link_player=EXCLUDED.link_player AND existing.expires_at > clock_timestamp()
       AND ((NOT existing.consumed AND existing.method=EXCLUDED.method)
         OR (existing.consumed AND EXISTS (
           SELECT 1 FROM players WHERE id=existing.link_player AND firebase_subject=$7 AND NOT blocked AND deleted_at IS NULL
         )))
     RETURNING id`,
    [randomUUID(), proofHash(token), playerId, method, proof.issuedAt, proof.expiresAt, proof.subject]);
  if (!result.rowCount) throw invalid();
  return { challengeId: result.rows[0].id as string };
}

export interface ChallengeProof {
  token: string;
  method: FirebaseMethod;
  challengeId: string;
}
const unspent = `id=$1 AND proof_hash=$2 AND method=$3 AND link_player IS NOT DISTINCT FROM $4
  AND NOT consumed AND expires_at > clock_timestamp()`;
function binding(body: ChallengeProof, linkPlayer: string | null) {
  return [body.challengeId, proofHash(body.token), body.method, linkPlayer];
}

export async function checkChallenge(db: Queryable, body: ChallengeProof, linkPlayer: string | null) {
  if (!(await db.query('SELECT 1 FROM firebase_account_challenges WHERE ' + unspent, binding(body, linkPlayer))).rowCount)
    throw invalid();
}

export async function bindPreview(db: Queryable, body: ChallengeProof, player: string, revision: number) {
  const result = await db.query(`UPDATE firebase_account_challenges SET preview_player=$5, preview_revision=$6
    WHERE ${unspent} AND (preview_player IS NULL OR preview_player=$5)`,
    [...binding(body, null), player, revision]);
  if (!result.rowCount) throw invalid();
}

export async function consumeChallenge(db: Queryable, body: ChallengeProof, linkPlayer: string | null,
  preview?: { player: string; revision: number }) {
  const match = preview ? ' AND preview_player=$5 AND preview_revision=$6' : '';
  const args = binding(body, linkPlayer);
  const result = await db.query('UPDATE firebase_account_challenges SET consumed=true WHERE ' + unspent + match,
    preview ? [...args, preview.player, preview.revision] : args);
  if (!result.rowCount) throw invalid();
}
