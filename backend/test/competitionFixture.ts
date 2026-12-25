import { createHarness } from './harness';
import { currentMonsterSkin } from '../../src/lte/content/currentMonsterSkin';
import { joinOccurrence } from '../src/competition/joinOccurrence';
export function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}
export async function competitionFixture() {
  const h = await createHarness(), now = h.clock.now();
  h.ctx.config.concurrentScores = true;
  await h.ctx.db.query(`INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
    VALUES('occ-0001','active',$1,$2,$3,$4,'tpb-b2',1,'gems-and-boxes-a',1,$1,$1)`,
    [now, new Date(+now + 3600000), currentMonsterSkin.id, currentMonsterSkin.version]);
  await h.ctx.db.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at)
    SELECT 'p-concurrent'||n,gen_random_uuid(),decode(repeat('01',32),'hex'),'web','0.1.10',$1 FROM generate_series(1,4) n`, [now]);
  for (let n = 1; n <= 4; n++) await joinOccurrence(h.ctx, 'occ-0001', 'p-concurrent' + n);
  return h;
}
