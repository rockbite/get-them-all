import { openingCampaign } from './openingCampaign';
import { currentBan } from './bans';
import { backupWriteQuery } from '../monitoring/backups';
import { backupWrite as write, backupHead as head, profileSchema } from './backupContract';
import { defaultProfile } from '../../../src/lte/contract/publicProfile';
import { displayedProfile } from './displayedProfile';
import { registerAccountActions } from './accountActions';
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Queryable, ServiceContext } from '../module';
import { ApiError } from '../platform/errors';
import { rateLimit } from '../platform/rateLimit';
import { firebaseMethods, invalidIdentity, providerUnavailable, type FirebaseVerifier, type FirebaseMethod, type FirebaseProof } from './firebase';
import { bindPreview, checkChallenge, consumeChallenge, issueChallenge } from './firebaseChallenges';
import { isUniqueViolation, transaction } from '../platform/db';

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest();
const provider = z.enum(firebaseMethods);
const proof = z.object({ method: provider, token: z.string().min(1).max(16384) });
const challenge = proof.extend({ challengeId: z.uuid() });
const linkProof = proof.extend({ playerId: z.string() });
const confirmedRevision = z.number().int().positive().optional();
const recovery = z.union([
  z.object({ key: z.string().min(1).max(100), confirmedRevision }),
  challenge.extend({ confirmedRevision }),
]);
function read<T>(schema: z.ZodType<T>, data: unknown): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ApiError(400, 'bad_request', 'Invalid account request.');
  return parsed.data;
}
// Empty-copy undo stores SQL NULL and retains a monotonic reset fence. Older
// clients can only acknowledge that fence by loading a valid v1 snapshot.
// Project a first-run campaign for that case alone, including during recovery.
const emptyRestore = 'backup IS NULL AND reset_revision > 0 AND deleted_at IS NULL';
// Pre-migration clients may have written a reset campaign without its catch-up decision.
const restorableSnapshot = `CASE WHEN reset_revision > 0
  THEN jsonb_set(backup, '{campaign,legacyGateMigration}', '1') ELSE backup END AS snapshot,
  CASE WHEN ${emptyRestore} THEN installation_id END AS empty_installation`;

function restoredRow({ empty_installation, ...row }: import('pg').QueryResultRow) {
  if (empty_installation) row.snapshot = {
    version: 1, profile: row.publicProfile ?? defaultProfile(empty_installation),
    campaign: openingCampaign(+row.savedAt), events: [],
  };
  return row;
}
async function identity(verifier: FirebaseVerifier | undefined, body: z.infer<typeof proof>) {
  if (!verifier) throw providerUnavailable();
  return verifier.verify(body.method, body.token);
}

async function storeFirebaseMethods(db: Queryable, playerId: string, proof: FirebaseProof, method: FirebaseMethod) {
  // Keep a valid primary method for clients that read the original single-method field.
  const result = await db.query(`UPDATE players SET firebase_subject=$2, firebase_methods=$3,
    firebase_method=CASE WHEN firebase_method=ANY($3) THEN firebase_method ELSE $4 END WHERE id=$1
    RETURNING firebase_method`, [playerId, proof.subject, proof.linkedMethods, method]);
  return result.rows[0].firebase_method;
}

function requirePlayer(supplied: string, authenticated: string) {
  if (supplied !== authenticated) throw new ApiError(409, 'account_changed', 'Reopen your profile to check your account.');
}

// Older clients publish their profile only as part of a backup. Import it until the new editor takes ownership.
function legacyCustomProfile(profile: z.infer<typeof profileSchema>) {
  if (profile.introduced !== undefined || (profile.name === 'Conductor' && profile.avatar === 'rail-conductor')) return null;
  return { ...profile, introduced: true };
}
export function registerAccounts(api: FastifyInstance, ctx: ServiceContext, verifier: FirebaseVerifier | undefined) {
  registerAccountActions(api, ctx);
  api.get('/account/restriction', async req => {
    const { ban, now } = await currentBan(ctx,req.player.id);
    return { playerId: req.player.id, serverTime: now.toISOString(), restriction: ban ? {
      id: ban.id, revision: ban.revision, scope: ban.scope, reason: ban.reason, expiresAt: ban.expires_at
    } : null };
  });
  api.get('/account', async (req) => {
    const { installation_id, public_profile, detected_country, firebase_methods, firebase_subject, ...account } = (await ctx.db.query(
      'SELECT ' + head + ',installation_id,public_profile,detected_country,firebase_subject,firebase_methods FROM players WHERE id=$1', [req.player.id])).rows[0];
    return {
      ...account, profile: displayedProfile({ public_profile, detected_country }, installation_id),
      // Pre-challenge clients can still use transfer keys and their existing sessions.
      providers: false, availableMethods: verifier?.availableMethods ?? [], linkedMethods: firebase_methods,
      firebaseUid: firebase_subject ? firebase_subject.slice(firebase_subject.indexOf(':') + 1) : null,
    };
  });
  api.put('/account/profile', async req => {
    const { importOnly, ...patch } = read(profileSchema.partial().extend({
      introduced: z.literal(true), importOnly: z.boolean().optional(),
    }).strict(), req.body);
    const id = req.player.id;
    const { installation_id } = (await ctx.db.query('SELECT installation_id FROM players WHERE id=$1', [id])).rows[0];
    const updated = await ctx.db.query(
      `UPDATE players SET public_profile=CASE WHEN $4 AND public_profile->>'introduced'='true'
         THEN public_profile ELSE COALESCE(public_profile,$2::jsonb) || $3::jsonb END
       WHERE id=$1 AND deleted_at IS NULL RETURNING public_profile, detected_country`,
      [id, defaultProfile(installation_id), patch, importOnly ?? false]);
    if (!updated.rowCount) throw new ApiError(410, 'account_deleted', 'This account was deleted.');
    return displayedProfile(updated.rows[0], installation_id);
  });
  api.get(
    '/account/backup',
    async (req) =>
      restoredRow((
        await ctx.db.query('SELECT ' + head + ', reward_revision AS "rewardRevision", public_profile AS "publicProfile", ' + restorableSnapshot + ' FROM players WHERE id=$1', [
          req.player.id,
        ])
      ).rows[0]),
  );
  api.put('/account/backup', { bodyLimit: 4 * 1024 * 1024 }, async (req) => {
    const body = read(write, req.body);
    if (body.playerId !== req.player.id || body.snapshot.events.some((e) => e.playerId !== req.player.id))
      throw new ApiError(409, 'account_changed', 'Reopen your profile to check your account.');
    const result = await backupWriteQuery(ctx.db, req,
      `UPDATE players SET backup=$1,backup_revision=backup_revision+1,backup_time=$2,
       public_profile = CASE WHEN $6::jsonb IS NOT NULL AND NOT COALESCE((public_profile->>'introduced')::boolean,false)
         THEN $6 ELSE public_profile END
       WHERE id=$3 AND backup_revision=$4 AND reset_revision <= $5 AND reward_revision <= $5 AND NOT blocked AND deleted_at IS NULL RETURNING ` + head,
      [body.snapshot, ctx.clock.now(), req.player.id, body.revision, body.sourceRevision ?? 0,
        legacyCustomProfile(body.snapshot.profile)],
    );
    if (!result.rowCount) {
      const state = (await ctx.db.query('SELECT reset_revision,reward_revision FROM players WHERE id=$1', [body.playerId]))
        .rows[0];
      if ((body.sourceRevision ?? 0) < state.reset_revision)
        throw new ApiError(409, 'progress_reset', 'Progress was restarted on another device.');
      if ((body.sourceRevision ?? 0) < state.reward_revision)
        // Keep the existing code so older clients open their cloud-restore dialog.
        throw new ApiError(409, 'save_conflict', 'Another device saved progress.');
      throw new ApiError(409, 'save_conflict', 'Another device saved progress.');
    }
    return result.rows[0];
  });
  api.post('/account/key', async (req) => {
    const { playerId } = read(z.object({ playerId: z.string() }), req.body);
    const key = Array.from(randomBytes(20), (b) => alphabet[b & 31]).join('');
    const update = await ctx.db.query(
      'UPDATE players SET recovery_hash=$1 WHERE id=$2 AND id=$3 AND deleted_at IS NULL AND backup_revision>0',
      [hash(key), req.player.id, playerId],
    );
    if (!update.rowCount) throw new ApiError(409, 'backup_required', 'Save a backup first.');
    return { key: key.match(/.{5}/g)!.join('-') };
  });
  api.post('/account/link-challenge', async req => {
    const body = read(linkProof, req.body);
    requirePlayer(body.playerId, req.player.id);
    return issueChallenge(ctx.db, req.player.id, body.method, body.token, await identity(verifier, body));
  });
  api.post('/account/link', async req => {
    const body = read(linkProof.extend({ challengeId: z.uuid() }), req.body);
    requirePlayer(body.playerId, req.player.id);
    await checkChallenge(ctx.db, body, req.player.id);
    const verified = await identity(verifier, body);
    try {
      return await transaction(ctx.db, async tx => {
        const row = (await tx.query(
          'SELECT firebase_subject,backup_revision FROM players WHERE id=$1 AND NOT blocked AND deleted_at IS NULL FOR UPDATE',
          [req.player.id])).rows[0];
        if (!row) throw new ApiError(403, 'player_blocked', 'Player access is blocked.');
        if (!row.backup_revision) throw new ApiError(409, 'backup_required', 'Save a backup first.');
        if (row.firebase_subject && row.firebase_subject !== verified.subject) throw alreadyLinked();
        if (!row.firebase_subject && body.method !== verified.signedInWith) throw invalidIdentity();
        await consumeChallenge(tx, body, req.player.id);
        await storeFirebaseMethods(tx, req.player.id, verified, body.method);
        return { method: body.method, linkedMethods: verified.linkedMethods };
      });
    } catch (error) {
      if (isUniqueViolation(error, 'players_firebase_subject_key')) throw alreadyLinked();
      throw error;
    }
  });
}

function alreadyLinked() {
  return new ApiError(409, 'already_linked', 'This identity or player already has a linked account.');
}

async function recoveryTarget(db: Queryable, verifier: FirebaseVerifier | undefined, body: z.infer<typeof recovery>) {
  if ('key' in body) {
    const key = body.key.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    return { column: 'recovery_hash', value: hash(key) };
  }
  await checkChallenge(db, body, null);
  const verified = await identity(verifier, body);
  if (body.method !== verified.signedInWith) throw invalidIdentity();
  return { column: 'firebase_subject', value: verified.subject, challenge: body, verified };
}

export function registerRecovery(api: FastifyInstance, ctx: ServiceContext, verifier: FirebaseVerifier | undefined) {
  api.get('/account/providers', async () => ({ availableMethods: verifier?.availableMethods ?? [] }));
  api.post('/account/recover-challenge', async req => {
    await rateLimit(ctx, 'recover-challenge:' + req.ip, 20, 300);
    const body = read(proof, req.body);
    const verified = await identity(verifier, body);
    if (body.method !== verified.signedInWith) throw invalidIdentity();
    return issueChallenge(ctx.db, null, body.method, body.token, verified);
  });
  api.post('/account/recover', async req => {
    await rateLimit(ctx, 'recover:' + req.ip, 20, 300);
    const body = read(recovery, req.body);
    const target = await recoveryTarget(ctx.db, verifier, body);
    const blocked = await ctx.db.query('SELECT id FROM players WHERE '+target.column+
      '=$1 AND blocked AND deleted_at IS NULL',[target.value]);
    if (blocked.rowCount) await currentBan(ctx,blocked.rows[0].id);
    const lookup = target.column + '=$1 AND NOT blocked AND deleted_at IS NULL AND backup_revision>0';
    return transaction(ctx.db, async tx => {
      if (!body.confirmedRevision) {
        const preview = (await tx.query('SELECT ' + head +
          `, COALESCE(public_profile,backup->'profile') AS profile, CASE WHEN ${emptyRestore} THEN installation_id END AS empty_installation,
          CASE WHEN ${emptyRestore} THEN '0'::jsonb ELSE backup->'campaign'->'location' END AS location, ` +
          `CASE WHEN ${emptyRestore} THEN '0'::jsonb ELSE backup->'campaign'->'levelIndex' END AS "levelIndex" FROM players WHERE ` + lookup + ' FOR SHARE', [target.value])).rows[0];
        if (!preview) throw new ApiError(403, 'invalid_recovery', 'No backup found for these sign-in details.');
        if (target.challenge) await bindPreview(tx, target.challenge, preview.playerId, preview.revision);
        const { empty_installation, ...response } = preview;
        if (empty_installation) response.profile ??= defaultProfile(empty_installation);
        return response;
      }
      const row = (await tx.query('SELECT ' + head + ',public_profile AS "publicProfile",' + restorableSnapshot +
        ' FROM players WHERE ' + lookup + ' AND backup_revision=$2 FOR UPDATE', [target.value, body.confirmedRevision])).rows[0];
      if (!row) throw new ApiError(409, 'backup_changed', 'The backup changed. Open it again.');
      if (target.challenge) {
        await consumeChallenge(tx, target.challenge, null, { player: row.playerId, revision: row.revision });
        row.method = await storeFirebaseMethods(tx, row.playerId, target.verified, target.challenge.method);
      }
      const secret = randomBytes(32);
      await tx.query('INSERT INTO player_sessions(player_id,secret_hash) VALUES ($1,$2)', [row.playerId, hash(secret)]);
      return { ...restoredRow(row), secret: secret.toString('base64url') };
    });
  });
}
