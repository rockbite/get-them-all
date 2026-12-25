import { campaignRankLimit } from '../../../src/shared/campaignLeaderboard';
import type { ServiceContext } from '../module';
import { transaction } from '../platform/db';
import { weeklyPositions, type WeeklyTab } from './weeklyRankIndex';

export async function weeklyCampaignRanks(ctx: ServiceContext, player: string, tab: WeeklyTab) {
  async function fetch(useIndex: boolean) {
    return transaction(ctx.db, async tx => {
      // Membership, SQL generation, baseline and final must describe the same point in time.
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const { rows: [board] } = await tx.query(`
        WITH period AS MATERIALIZED (
          SELECT day AS sealed,campaign_league_day() AS today FROM campaign_league_calendar
        ), board AS (
          SELECT *,campaign_league_week(today) AS monday,
            (SELECT cohort FROM campaign_league_groups WHERE id=$1 AND tab=$2) AS cohort FROM period
        )
        SELECT today::text AS day,monday::text AS week,sealed>=monday AS sealed_week,cohort,
          (SELECT place::int FROM campaign_league_snapshots WHERE day=monday AND final AND tab=$2 AND id=$1) AS final_rank,
          campaign_league_final_pending(monday,$2,$1) AS final_pending,
          cohort IS NOT NULL AND (sealed<today OR
            EXISTS(SELECT 1 FROM campaign_league_jobs j WHERE j.day=today AND NOT j.prepared) OR
            EXISTS(SELECT 1 FROM campaign_league_group_jobs g
              WHERE g.day=today AND NOT g.final AND g.tab=$2 AND g.cohort=board.cohort)
          ) AS baseline_pending
        FROM board`, [player,tab]);
      // While midnight is sealing, an old writer can still commit. Publish the new
      // week's Redis keys only after that fence; ordinary readers take no calendar lock.
      const positions = board.cohort == null ? [] : await weeklyPositions(ctx,tx,{
        week:board.week,tab,cohort:board.cohort,
      },player,useIndex && board.sealed_week);
      const {rows: profiles} = await tx.query(`SELECT p.id,p.public_profile,p.detected_country,s.place::int AS baseline
        FROM players p LEFT JOIN campaign_league_snapshots s ON s.day=$1 AND NOT s.final AND s.campaign_score IS NOT NULL AND s.tab=$2 AND s.id=p.id
        WHERE p.id=ANY($3::text[])`,[board.day,tab,positions.map(p=>p.id)]);
      const byId = new Map(profiles.map(p=>[p.id,p]));
      const entries = positions.map(p=>{
        const profile = byId.get(p.id)!;
        return { ...p,
          movement:profile.baseline == null ? undefined : profile.baseline-p.place,
          name:profile.public_profile.name,avatar:profile.public_profile.avatar,
          country:profile.public_profile.country ?? profile.detected_country };
      });
      const pending = board.final_rank == null && board.final_pending;
      const midnight = Date.parse(board.day+'T00:00:00Z')+86_400_000;
      return { entries:entries.filter(p=>p.place<=campaignRankLimit),self:entries.find(p=>p.id===player),
        finalRank:board.final_rank ?? undefined,finalPending:pending || undefined,
        next:null,snapshot:board.day,
        refreshAfterMs:pending || board.baseline_pending ? 5000 : Math.max(1000,midnight-ctx.clock.now().getTime()) };
    }, 'league_read');
  }
  try {
    return await fetch(true);
  } catch (err) {
    // Redis loss, or a conflicting generation publication, never prevents a SQL read.
    ctx.log.warn({err},'Weekly rank index unavailable');
    return fetch(false);
  }
}
