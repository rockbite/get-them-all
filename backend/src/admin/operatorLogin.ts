import type { Pool } from 'pg';
import { transaction } from '../platform/db';
import { digest, newToken } from './auth';
import { GoogleSignInError, type GoogleProfile } from './google';
import type { Role } from './permissions';

const denied = 'This account does not have dashboard access. Choose the invited Google account or contact a dashboard Admin.';

export async function startOperatorSession(
  db: Pool, domain: string, profile: GoogleProfile, proof: string | undefined, now: Date,
) {
  const { email, sub, hostedDomain } = profile;
  const company = email.endsWith('@' + domain);
  if (company && hostedDomain !== domain)
    throw new GoogleSignInError('Choose your company Google Workspace account.');

  return transaction(db, async tx => {
    // A first company sign-in and an invitation can race before either row exists.
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [email]);
    // Serialize first sign-ins with resends and revocations. Never copy an
    // already accepted invitation's original role back onto the account.
    const { rows: [invite] } = await tx.query<{ role: Role; pending: boolean; proof_matches: boolean }>(
      `SELECT role,accepted_at IS NULL AS pending,
              coalesce($2::bytea IN (email_proof_hash,sending_proof_hash),false) AS proof_matches
       FROM admin_invitations WHERE email=$1 AND revoked_at IS NULL FOR UPDATE`,
      [email, proof ? digest(proof) : null]
    );
    if (!company && !invite) throw new GoogleSignInError(denied);
    // A third-party Google account can retain email_verified after mailbox ownership changes.
    if (invite?.pending && !hostedDomain && !email.endsWith('@gmail.com') && !invite.proof_matches)
      throw new GoogleSignInError('Open the latest invitation email and sign in from its dashboard link.');

    if (invite?.pending || (company && !invite)) {
      const inserted = await tx.query(
        `INSERT INTO admin_users(username,email,google_sub,role,created_at)
         VALUES ($1,$1,$2,$3,$4) ON CONFLICT DO NOTHING`,
        [email, sub, invite?.role ?? 'editor', now]
      );
      if (invite?.pending) {
        if (!inserted.rowCount) throw new GoogleSignInError(denied);
        await tx.query(
          'UPDATE admin_invitations SET accepted_at=$2,email_proof_hash=NULL,sending_proof_hash=NULL WHERE email=$1',
          [email, now]);
        await tx.query(
          `INSERT INTO admin_access_log(actor,target,action,new_role,occurred_at)
           VALUES ($1,$1,'accept',$2,$3)`, [email, invite.role, now]
        );
      }
    }

    // This row lock also orders session creation against removing access.
    // Neither an email reassignment nor a different email on the same Google
    // account may transfer an existing dashboard identity.
    const { rows: [user] } = await tx.query<{ role: Role }>(
      `UPDATE admin_users SET display_name=$3,picture_url=$4,sign_ins=sign_ins+1,
         last_sign_in_at=$5,last_seen_at=$5
       WHERE username=$1 AND email=$1 AND google_sub=$2 AND NOT disabled RETURNING role`,
      [email, sub, profile.name, profile.picture, now]
    );
    if (!user) throw new GoogleSignInError(denied);
    const token = newToken();
    await tx.query(
      "INSERT INTO admin_sessions(token_hash,username,csrf_token,created_at,expires_at) VALUES ($1,$2,$3,$4,'infinity')",
      [digest(token), email, newToken(), now]
    );
    return { token, role: user.role };
  });
}
