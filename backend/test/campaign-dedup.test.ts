import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createHarness } from './harness';

async function setup() {
  const h = await createHarness(undefined, { metricsToken: 'campaign-reports-integration-token-0000' });
  const headers = { 'x-game-client-id': h.ctx.config.gameClientId, 'x-client-version': '0.1.11', 'x-client-platform': 'web' };
  const { playerId, secret } = (await h.app.inject({ method: 'POST', url: '/v1/players', headers,
    payload: { installationId: randomUUID() } })).json();
  const report = (level: number, country?: string, revision = 0) => h.app.inject({
    method: 'PUT', url: '/v1/account/campaign-progress',
    headers: { ...headers, authorization: 'Bearer ' + playerId + '.' + secret },
    payload: { location: 0, levelIndex: 0, stations: [level], country, revision },
  });
  const row = async () => (await h.ctx.db.query(
    'SELECT xmin::text, campaign_score, detected_country FROM players WHERE id=$1',[playerId])).rows[0];
  return { ...h, playerId, report, row };
}

test('campaign reports skip backup-covered progress without writing or losing first country',async()=>{
  const { ctx, playerId, report, row, close } = await setup();
  try {
    await ctx.db.query('UPDATE players SET backup=$2 WHERE id=$1',
      [playerId, {campaign:{location:0,levelIndex:0,run:{stations:[10]}}}]);
    const before = await row();
    assert.equal(before.campaign_score,'10010');
    assert.deepEqual((await report(10)).json(),{saved:true});
    assert.deepEqual(await row(),before);
    assert.equal((await report(9,'AM')).statusCode,200);
    const located = await row();
    assert.equal(located.detected_country,'AM');
    assert.equal(located.campaign_score,'10010');
    assert.equal((await report(9,'US',1)).statusCode,200);
    assert.deepEqual(await row(),located);
    assert.equal((await report(11)).statusCode,200);
    assert.equal((await row()).campaign_score,'10011');
    assert.equal((await report(26)).statusCode,409);
    await ctx.db.query('UPDATE players SET reset_revision=2 WHERE id=$1',[playerId]);
    assert.equal((await report(11)).statusCode,409);
    await ctx.metrics!.refresh();
    for (const result of ['skipped','updated','rejected'])
      assert.ok(ctx.metrics!.read().includes('et_campaign_reports_total{result="'+result+'"} 2'));
  } finally { await close(); }
});

test('a waiting report accepts concurrent higher progress but rejects a concurrent reset',async()=>{
  const { ctx, playerId, report, row, close } = await setup();
  const tx = await ctx.db.connect();
  try {
    for (const reset of [false,true]) {
      await tx.query('BEGIN');
      await tx.query('UPDATE players SET campaign_score=$2, reset_revision=$3 WHERE id=$1',
        [playerId,reset ? null : 10012,reset ? 1 : 0]);
      const response = Promise.resolve(report(reset ? 15 : 10));
      let blocked = false;
      for (let i=0;i<100 && !blocked;i++) {
        await delay(10);
        // pg_stat_activity can retain a snapshot from before the report connected.
        blocked = (await tx.query(`SELECT EXISTS (
          SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
        ) AS waiting`)).rows[0].waiting;
      }
      await tx.query('COMMIT');
      assert.equal((await response).statusCode,reset ? 409 : 200);
      assert.ok(blocked,'report reached the competing row lock');
      assert.equal((await row()).campaign_score,reset ? null : '10012');
    }
  } finally {
    await tx.query('ROLLBACK');
    tx.release();
    await close();
  }
});
