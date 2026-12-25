import { createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { ServiceContext } from '../module';
import { transaction } from '../platform/db';
import { ApiError } from '../platform/errors';
import { inspectStandings, removeStandings } from './banStandings';

export interface Ban {
  id: string;
  player_id: string;
  scope: 'online' | 'gameplay';
  reason: string;
  operator: string;
  started_at: Date;
  expires_at: Date | null;
  ended_at: Date | null;
  revision: number;
  legacy: boolean;
  reconciled: boolean;
}
export interface Proposal {
  action: 'ban' | 'adjust' | 'release';
  scope: Ban['scope'];
  expires: Date | null;
  reason: string;
  request: string;
  target: string | null;
}

async function record(tx: PoolClient, before: Ban | null, after: Ban, actor: string,
  action: string, reason: string, at: Date, impact: object = {}, request?: string) {
  await tx.query(`INSERT INTO player_moderation_actions
    (player_id,ban_id,at,actor,action,reason,before_state,after_state,affected,request_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [after.player_id,after.id,at,actor,action,reason,before,after,impact,request]);
}

async function close(tx: PoolClient, ban: Ban, at: Date, actor: string, reason: string, request?: string) {
  const { rows: [ended] } = await tx.query<Ban>(
    'UPDATE player_bans SET ended_at=$2,revision=revision+1 WHERE id=$1 RETURNING *',[ban.id,at]);
  await tx.query('UPDATE players SET blocked=false WHERE id=$1 AND deleted_at IS NULL',[ban.player_id]);
  await record(tx,ban,ended!,actor,request ? 'release' : 'expiry',reason,at,{},request);
}

async function lock(tx: PoolClient, id: string, ctx: ServiceContext) {
  const { rows: [player] } = await tx.query(
    'SELECT blocked,deleted_at FROM players WHERE id=$1 FOR NO KEY UPDATE',[id]);
  if (!player) throw new ApiError(404,'not_found','Player not found.');
  if (player.deleted_at) throw new ApiError(410,'account_deleted','This account was deleted.');
  const now = ctx.clock.now();
  let ban: Ban | undefined = (await tx.query<Ban>(
    'SELECT * FROM player_bans WHERE player_id=$1 AND ended_at IS NULL',[id])).rows[0];
  if (!ban && player.blocked) {
    // Also catch blocks written during a rolling upgrade.
    ban = (await tx.query<Ban>(`INSERT INTO player_bans(player_id,scope,reason,operator,started_at,legacy,reconciled)
      VALUES($1,'online','Online access restricted. Please contact support.','legacy',$2,true,false) RETURNING *`,[id,now])).rows[0];
  }
  // Recheck the live flag under the player lock before any destructive work.
  // An import may have observed a block since lifted by an older server.
  if (ban?.legacy && ban.revision === 1 && !player.blocked) {
    const ended = await tx.query<Ban>(
      'UPDATE player_bans SET ended_at=$2,revision=revision+1 WHERE id=$1 RETURNING *',[ban.id,now]);
    await record(tx,ban,ended.rows[0]!,'legacy','legacy unblock','Access restored by an older server.',now);
    return { ban: undefined, now };
  }
  if (ban && !ban.reconciled) {
    const impact = await inspectStandings(tx,id);
    await removeStandings(tx,id,ban.id,now,impact);
    await tx.query('UPDATE player_bans SET reconciled=true WHERE id=$1',[ban.id]);
    ban.reconciled = true;
    await record(tx,null,ban,ban.operator,'legacy block',ban.reason,ban.started_at,impact);
  }
  if (ban?.expires_at && ban.expires_at <= now) {
    await close(tx,ban,now,'system','Temporary restriction expired.');
    ban = undefined;
  }
  return { ban, now };
}

export function currentBan(ctx: ServiceContext, id: string) {
  return transaction(ctx.db, tx => lock(tx,id,ctx));
}

export async function sweepBans(ctx: ServiceContext) {
  // One pinned connection elects the worker without borrowing another pool
  // slot. Each player commits separately, so a restart resumes the batch.
  const tx = await ctx.db.connect();
  let discard = true;
  try {
    const key = "5000194, 'player_bans'::regclass::int";
    const acquired = (await tx.query('SELECT pg_try_advisory_lock(' + key + ') AS held')).rows[0].held;
    if (acquired) {
      const due = await tx.query(`(SELECT player_id FROM player_bans WHERE ended_at IS NULL
        AND expires_at <= $1 ORDER BY expires_at,id LIMIT 100)
        UNION ALL (SELECT player_id FROM player_bans WHERE ended_at IS NULL AND NOT reconciled ORDER BY id LIMIT 50)`,
        [ctx.clock.now()]);
      for (const row of due.rows) {
        await tx.query('BEGIN');
        try {
          await lock(tx,row.player_id,ctx);
          await tx.query('COMMIT');
        } catch (error) {
          await tx.query('ROLLBACK');
          if (!(error instanceof ApiError && error.status === 410)) throw error;
        }
      }
      await tx.query('SELECT pg_advisory_unlock(' + key + ')');
    }
    discard = false;
  } finally {
    // A failed batch must never return a session holding the advisory lock.
    tx.release(discard);
  }
}

export function moderate(ctx: ServiceContext, id: string, actor: string, proposal: Proposal,
  confirmation?: string) {
  return transaction(ctx.db, async tx => {
    const { ban, now } = await lock(tx,id,ctx);
    const { action, reason, scope, expires, request } = proposal;
    if (confirmation) {
      const previous = (await tx.query('SELECT actor FROM player_moderation_actions WHERE player_id=$1 AND request_id=$2',
        [id,request])).rows[0];
      if (previous) return { done: true } as const;
    }
    const currentTarget = ban ? ban.id + ':' + ban.revision : null;
    if (proposal.target !== currentTarget || (ban ? action === 'ban' || scope !== ban.scope : action !== 'ban'))
      return { changed: true } as const;
    if (action === 'adjust' && ban && ban.expires_at?.getTime() === expires?.getTime())
      return { unchanged: true } as const;
    if (expires && expires <= now) return { invalid: true } as const;
    const impact = ban ? null : await inspectStandings(tx,id);
    // Sign the operator's decision and moderation version across replicas.
    // Standings and awards are informational and are read again under lock.
    const { rows: [state] } = await tx.query(`SELECT preview_key,
      (SELECT id FROM player_moderation_actions WHERE player_id=$1 ORDER BY at DESC,id DESC LIMIT 1) AS latest
      FROM campaign_moderation_epoch`,[id]);
    const token = createHmac('sha256',state.preview_key)
      .update(JSON.stringify([id,actor,proposal,state.latest])).digest('hex');
    if (token !== confirmation)
      return { preview: true, token, impact, ban, stale: confirmation !== undefined } as const;
    if (!ban && impact) {
      const { rows: [created] } = await tx.query<Ban>(`INSERT INTO player_bans
        (player_id,scope,reason,operator,started_at,expires_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
        [id,scope,reason,actor,now,expires]);
      await removeStandings(tx,id,created!.id,now,impact);
      await record(tx,null,created!,actor,'ban',reason,now,impact,request);
    } else if (ban && action === 'release') {
      await close(tx,ban,now,actor,reason,request);
    } else if (ban) {
      const { rows: [updated] } = await tx.query<Ban>(`UPDATE player_bans SET expires_at=$2,reason=$3,
        operator=$4,revision=revision+1 WHERE id=$1 RETURNING *`,[ban.id,expires,reason,actor]);
      const change = (expires?.getTime() ?? Infinity) > (ban.expires_at?.getTime() ?? Infinity)
        ? 'extend' : 'shorten';
      await record(tx,ban,updated!,actor,change,reason,now,{},request);
    }
    return { done: true } as const;
  });
}
