import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import type { ServiceContext } from '../module';
import { transaction } from '../platform/db';
import { digest, newToken, operatorEmail } from './auth';
import { sendInvitation, type InvitationSend } from './invitationEmail';
import { AdminError, type Form } from './occurrences';
import type { Role } from './permissions';

const roles = z.enum(['viewer', 'editor', 'admin']);
const stale = () => new AdminError('Access has changed. Reload Users and try again.', 409);

function readRole(value: string) {
  const role = roles.safeParse(value);
  if (!role.success) throw new AdminError('Choose Viewer, Editor or Admin.');
  return role.data;
}

async function changeInvitation(
  tx: PoolClient, actor: string, email: string, form: Form, now: Date,
): Promise<InvitationSend | undefined> {
  const { rows: [invite] } = await tx.query<{ role: Role; send_attempt_id: string | null }>(
    `SELECT role,send_attempt_id FROM admin_invitations
     WHERE email=$1 AND accepted_at IS NULL AND revoked_at IS NULL FOR UPDATE`, [email]);
  if (form.action === 'invite' && invite)
    throw new AdminError('Already invited. Use Resend invitation on the pending entry.', 409);
  if (form.action !== 'invite' && (!invite || (invite.send_attempt_id ?? '') !== form.attempt)) throw stale();
  if (form.action === 'revoke') {
    await tx.query(
      'UPDATE admin_invitations SET revoked_at=$2,email_proof_hash=NULL,sending_proof_hash=NULL WHERE email=$1',
      [email, now]);
    await tx.query(
      `INSERT INTO admin_access_log(actor,target,action,previous_role,occurred_at) VALUES ($1,$2,'revoke',$3,$4)`,
      [actor, email, invite!.role, now]);
    return;
  }
  const role = invite?.role ?? readRole(form.role ?? 'viewer');
  const attempt = randomUUID(), proof = newToken();
  if (!invite) {
    // A revoked address can be invited again. The log retains its previous history.
    const created = await tx.query(
      `INSERT INTO admin_invitations(email,role,invited_by,invited_at) VALUES ($1,$2,$3,$4)
       ON CONFLICT (email) DO UPDATE SET role=$2,invited_by=$3,invited_at=$4,revoked_at=NULL
       WHERE admin_invitations.revoked_at IS NOT NULL`, [email, role, actor, now]);
    if (!created.rowCount) throw stale();
  }
  await tx.query(
    `UPDATE admin_invitations SET send_attempt_id=$2,sending_proof_hash=$3,send_status='sending',
       provider_message_id=NULL,send_error_code=NULL WHERE email=$1`, [email, attempt, digest(proof)]);
  await tx.query(
    'INSERT INTO admin_access_log(actor,target,action,new_role,occurred_at) VALUES ($1,$2,$3,$4,$5)',
    [actor, email, form.action, role, now]);
  return { email, role, attempt, proof };
}

export async function manageAccess(ctx: ServiceContext, actor: string, form: Form) {
  const email = operatorEmail(form.username?.trim());
  // Apply outbound mail validation only to new invitations. Existing accounts
  // must remain manageable even if their address would fail the stricter check.
  if (!email || (form.action === 'invite' && (email.length > 254 || !z.email().safeParse(email).success)))
    throw new AdminError('Enter a valid Google account email address.');
  if (email === actor) throw new AdminError('You cannot change your own access. Use Sign out for your own session.');

  const send = await transaction(ctx.db, async tx => {
    // Match first sign-in, even if there isn't an invitation or user to lock yet.
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [email]);
    // Lock both in a stable order. Two Admins cannot concurrently demote or
    // remove each other and leave the dashboard without an active Admin.
    const { rows } = await tx.query<{ username: string; role: Role; disabled: boolean; access_revision: number }>(
      `SELECT username,role,disabled,access_revision FROM admin_users WHERE username IN ($1,$2)
       AND email=username ORDER BY username FOR UPDATE`, [actor, email]);
    if (!rows.some(u => u.username === actor && u.role === 'admin' && !u.disabled))
      throw new AdminError('Access denied.', 403);
    const user = rows.find(u => u.username === email);
    const now = ctx.clock.now();
    if (['invite', 'resend', 'revoke'].includes(form.action)) {
      if (user) throw new AdminError('This account already exists. Manage its access in Team.', 409);
      return changeInvitation(tx, actor, email, form, now);
    }
    if (!user) throw new AdminError('User not found.', 404);
    if (form.revision !== String(user.access_revision)) throw stale();
    if (form.action === 'change_role') {
      const role = readRole(form.role);
      if (user.disabled) throw stale();
      if (role === user.role) return;
      await tx.query('UPDATE admin_users SET role=$2,access_revision=access_revision+1 WHERE username=$1', [email, role]);
      await tx.query(
        `INSERT INTO admin_access_log(actor,target,action,previous_role,new_role,occurred_at)
         VALUES ($1,$2,'change_role',$3,$4,$5)`, [actor, email, user.role, role, now]);
      return;
    }
    if (!['disable', 'enable', 'signout'].includes(form.action)) throw new AdminError('Unknown user action.');
    if (user.disabled !== (form.action === 'enable')) throw stale();
    const removing = form.action === 'disable';
    await tx.query(
      `UPDATE admin_users SET disabled=$2,disabled_by=$3,disabled_at=$4,access_revision=access_revision+1
       WHERE username=$1`, [email, removing, removing ? actor : null, removing ? now : null]);
    if (form.action !== 'enable') await tx.query('DELETE FROM admin_sessions WHERE username=$1', [email]);
    const action = form.action === 'disable' ? 'remove' : form.action === 'enable' ? 'restore' : 'signout';
    await tx.query('INSERT INTO admin_access_log(actor,target,action,occurred_at) VALUES ($1,$2,$3,$4)',
      [actor, email, action, now]);
  });
  if (!send) return;

  // The grant and audit entry are durable before contacting Resend. A slow
  // response cannot overwrite a more recent attempt or resurrect a revocation.
  // A timeout may still deliver the new email. Keep both proofs in that case.
  const result = await sendInvitation(ctx.config, send);
  await ctx.db.query(
    `UPDATE admin_invitations SET send_status=$3,provider_message_id=$4,send_error_code=$5,
       email_proof_hash=CASE WHEN $3='accepted' THEN sending_proof_hash ELSE email_proof_hash END,
       sending_proof_hash=CASE WHEN $5='unknown' THEN sending_proof_hash END
     WHERE email=$1 AND send_attempt_id=$2 AND revoked_at IS NULL`,
    [email, send.attempt, result.id ? 'accepted' : 'failed', result.id, result.error]);
}
