import type { PoolClient } from 'pg';
import type { ServiceContext } from '../module';
import { transaction } from '../platform/db';

type GroupJob = { day: string; tab: 'location' | 'join'; cohort: string; final: boolean };

/** Materialize the immutable cutoff once. Ordinary reads and accepted progress never lock these rows. */
async function prepareDay(tx: PoolClient, day: string) {
  await tx.query(`INSERT INTO campaign_league_cutoff_players
    SELECT $1,s.id,s.join_group,CASE WHEN s.week=w.week THEN s.week_city ELSE s.current_city END,
      s.current_city,CASE WHEN s.week=w.week THEN s.points ELSE 0 END,
      CASE WHEN s.week=w.week THEN s.reached_at ELSE w.week::timestamp AT TIME ZONE 'UTC' END,s.campaign_score
    FROM campaign_league_cutoff_state($1) s
    CROSS JOIN (SELECT campaign_league_week($1::date-1) AS week) w`,[day]);
  await tx.query(`INSERT INTO campaign_league_group_jobs(day,final,tab,cohort)
    SELECT DISTINCT p.day,f.final,g.tab,g.cohort FROM campaign_league_cutoff_players p
    CROSS JOIN (VALUES (true),(false)) f(final)
    CROSS JOIN LATERAL (VALUES ('join',p.join_group::text),('location',
      (CASE WHEN NOT f.final AND extract(isodow FROM p.day)=1 THEN p.current_city ELSE p.week_city END)::text)) g(tab,cohort)
    WHERE p.day=$1 AND g.cohort IS NOT NULL AND (NOT f.final OR extract(isodow FROM p.day)=1)`,[day]);
  await tx.query('UPDATE campaign_league_jobs SET prepared=true,retry_after=NULL WHERE day=$1',[day]);
}

async function buildGroup(tx: PoolClient, group: GroupJob) {
  const mondayBaseline = !group.final && new Date(group.day+'T00:00:00Z').getUTCDay()===1;
  const cohortColumn = group.tab==='join' ? 'join_group' : mondayBaseline ? 'current_city' : 'week_city';
  // A cutoff from before the progress migration still uses the old points tie-break.
  const legacyOrder = mondayBaseline ? 'id COLLATE "C"' : 'points DESC,reached_at,id COLLATE "C"';
  await tx.query(`INSERT INTO campaign_league_snapshots(day,final,tab,cohort,id,place,points,campaign_score)
    SELECT day,$2,$3,$4,id,row_number() OVER(ORDER BY campaign_score DESC NULLS LAST,
      CASE WHEN campaign_score IS NOT NULL THEN id END COLLATE "C" DESC, ${legacyOrder}),
      ${mondayBaseline ? '0' : 'points'},campaign_score
    FROM campaign_league_cutoff_players WHERE day=$1 AND ${cohortColumn}=$4::text::${group.tab==='join' ? 'date' : 'bigint'}`,
    [group.day,group.final,group.tab,group.cohort]);
  await tx.query('DELETE FROM campaign_league_group_jobs WHERE day=$1 AND final=$2 AND tab=$3 AND cohort=$4',
    [group.day,group.final,group.tab,group.cohort]);
}

/** Commit a single checkpoint; multiple replicas can work on disjoint groups. */
export async function processLeagueSnapshot(ctx: Pick<ServiceContext,'db'>): Promise<boolean> {
  let group: GroupJob | undefined;
  let day: string | undefined;
  try {
    return await transaction(ctx.db, async tx => {
      // Group sorting is background work and can legitimately exceed the interactive timeout.
      await tx.query("SET LOCAL statement_timeout='2min'");
      const groups = await tx.query<GroupJob>(`SELECT day::text,final,tab,cohort FROM campaign_league_group_jobs
        WHERE retry_after IS NULL OR retry_after<clock_timestamp()
        ORDER BY day,final DESC,tab,cohort LIMIT 1 FOR UPDATE SKIP LOCKED`);
      group = groups.rows[0];
      if (group) {
        await buildGroup(tx, group);
        return true;
      }
      const days = await tx.query(`SELECT day::text,prepared FROM campaign_league_jobs j
        WHERE (retry_after IS NULL OR retry_after<clock_timestamp()) AND
          (NOT prepared OR NOT EXISTS(SELECT 1 FROM campaign_league_group_jobs g WHERE g.day=j.day))
        ORDER BY day LIMIT 1 FOR UPDATE SKIP LOCKED`);
      if (!days.rowCount) return false;
      day = days.rows[0].day as string;
      if (days.rows[0].prepared) await tx.query('DELETE FROM campaign_league_jobs WHERE day=$1',[day]);
      else await prepareDay(tx,day);
      return true;
    }, 'league_snapshot');
  } catch (error) {
    // A bad group should not monopolize all replicas; rollback keeps its checkpoint intact.
    if (group) await ctx.db.query(`UPDATE campaign_league_group_jobs SET retry_after=clock_timestamp()+interval '15 seconds'
      WHERE day=$1 AND final=$2 AND tab=$3 AND cohort=$4`,[group.day,group.final,group.tab,group.cohort]);
    else if (day) await ctx.db.query("UPDATE campaign_league_jobs SET retry_after=clock_timestamp()+interval '15 seconds' WHERE day=$1",[day]);
    throw error;
  }
}

export async function pruneLeagueHistory(ctx: Pick<ServiceContext,'db'>) {
  // Limit individual DELETEs, including backlogs after downtime. Keep one week of
  // daily baselines and eight weeks of finals; never trim an unfinished cutoff's source.
  for (const [table,eligible] of [
    ['campaign_league_snapshots',"NOT final AND day <= (SELECT day-7 FROM campaign_league_calendar)"],
    ['campaign_league_snapshots',"final AND day <= (SELECT day-56 FROM campaign_league_calendar)"],
    ['campaign_league_cutoff_players', 'NOT EXISTS (SELECT 1 FROM campaign_league_jobs j WHERE j.day=campaign_league_cutoff_players.day)'],
    ...['campaign_league_weeks','campaign_league_day_history'].map(t =>
      [t, 'through_day < least((SELECT day-7 FROM campaign_league_calendar),(SELECT min(day) FROM campaign_league_jobs))']),
  ]) {
    await ctx.db.query(`DELETE FROM ${table} t USING
      (SELECT ctid FROM ${table} WHERE ${eligible} LIMIT 4096 FOR UPDATE SKIP LOCKED) old
      WHERE t.ctid=old.ctid`);
  }
}

export async function maintainWeeklyLeagues(ctx: Pick<ServiceContext,'db'>, target?: string) {
  await ctx.db.query("SELECT advance_campaign_league(coalesce($1::date,(clock_timestamp() AT TIME ZONE 'UTC')::date))",[target]);
  for (let i=0;i<12;i++) {
    if (!await processLeagueSnapshot(ctx)) break;
  }
  await pruneLeagueHistory(ctx);
}
